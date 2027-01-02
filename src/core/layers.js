import { fresh } from './island.js';
import { mapCredit } from './credits.js';
import {
  changes,
  eachChange,
  stepObjects,
  eachClaim,
  countDelta,
  restoreChanges,
  encodeDelta,
  decodeDelta,
  stepKinds,
  cellValue,
} from './steps.js';

// The list is presentation order. Only steps are chronological. Keep snapshots
// immutable so the 70 undo slots can share previous steps and their underlays.
export const maxLayers = 64;
export const currentLayer = (stack) => stack.layers.find((l) => l.id === stack.active);
export const layerOf = (stack, id) => stack.layers.find((l) => l.id === id);
export const layerSteps = (stack, id) => stack.steps.filter((s) => s.layer === id);
export function lastInstanceId(stack) {
  let last = 0;
  for (const s of stack.steps)
    if (s.delta.instances) for (const [id] of s.delta.instances) last = Math.max(id, last);
  return last;
}
export function newStack(name = '图层 1') {
  return { active: 1, layers: [{ id: 1, name, locked: false }], steps: [] };
}
export function initialStack(plan, name) {
  return appendStep(newStack(name), fresh(), plan, 'layout', name);
}
function checkName(name, label = '图层') {
  if (typeof name !== 'string' || !name.trim() || name.length > 64 || /[\p{Cc}]/u.test(name))
    throw Error(label + '名称应为 1 到 64 个字');
}
function available(stack, id) {
  const layer = layerOf(stack, id);
  if (!layer) throw Error('找不到图层');
  if (layer.locked) throw Error(lockMessage(layer));
  return layer;
}
export function selectLayer(stack, id) {
  if (!layerOf(stack, id)) throw Error('找不到图层');
  return stack.active === id ? stack : { ...stack, active: id };
}
export function addLayer(stack, name) {
  checkName(name);
  if (stack.layers.length >= maxLayers) throw Error('每张蓝图最多 ' + maxLayers + ' 个图层');
  const id = Math.max(...stack.layers.map((l) => l.id)) + 1;
  if (!validId(id)) throw Error('无法分配图层编号');
  const layers = stack.layers.slice();
  layers.splice(layers.indexOf(currentLayer(stack)), 0, { id, name: name.trim(), locked: false });
  return { ...stack, active: id, layers };
}
export function renameLayer(stack, id, name) {
  checkName(name);
  if (name.trim() === layerOf(stack, id)?.name) return stack;
  return {
    ...stack,
    layers: stack.layers.map((l) => (l.id === id ? { ...l, name: name.trim() } : l)),
  };
}
export function renameStep(stack, id, title) {
  const step = stack.steps.find((s) => s.id === id);
  if (!step) throw Error('找不到步骤');
  available(stack, step.layer);
  checkName(title, '步骤');
  if (step.title === title.trim()) return stack;
  return {
    ...stack,
    steps: stack.steps.map((s) => (s === step ? { ...s, title: title.trim() } : s)),
  };
}
export function toggleLock(stack, id) {
  return {
    ...stack,
    layers: stack.layers.map((l) => (l.id === id ? { ...l, locked: !l.locked } : l)),
  };
}
export function reorderLayer(stack, id, to) {
  const layers = stack.layers.slice(),
    from = layers.findIndex((l) => l.id === id);
  if (from < 0 || to === from || to < 0 || to >= layers.length) return stack;
  layers.splice(to, 0, ...layers.splice(from, 1));
  return { ...stack, layers };
}
export function moveSteps(stack, ids, destination) {
  available(stack, destination);
  let moved = false;
  const steps = stack.steps.map((s) => {
    if (!ids.has(s.id) || s.layer === destination) return s;
    available(stack, s.layer);
    moved = true;
    return { ...s, layer: destination };
  });
  return moved ? { ...stack, steps, active: destination } : stack;
}
function dropLayer(stack, id) {
  available(stack, id);
  if (stack.layers.length === 1) throw Error('至少保留一个图层');
  const i = stack.layers.findIndex((l) => l.id === id);
  const layers = stack.layers.filter((l) => l.id !== id);
  const active = stack.active === id ? (layers[i] ?? layers.at(-1)).id : stack.active;
  return { ...stack, active, layers };
}
export function mergeDown(stack, id) {
  const next = stack.layers[stack.layers.findIndex((l) => l.id === id) + 1];
  if (!next) throw Error('下方没有可合并的图层');
  available(stack, next.id);
  const ids = new Set(layerSteps(stack, id).map((s) => s.id));
  return dropLayer(moveSteps(stack, ids, next.id), id);
}
export function discardSteps(stack, ids, layerId) {
  if (layerId !== undefined) {
    if (stack.steps.some((s) => s.layer === layerId && !ids.has(s.id)))
      throw Error('图层内还有其他步骤');
    stack = dropLayer(stack, layerId);
  }
  const steps = stack.steps.filter((s) => {
    if (!ids.has(s.id)) return true;
    if (s.layer !== layerId) available(stack, s.layer);
    return false;
  });
  return { ...stack, steps };
}

// A lock belongs to the last step that changed that particular surface or
// object. A locked path can still have a print added from another layer.
let cache = new WeakMap();
function owners(stack) {
  if (cache.has(stack.steps)) return cache.get(stack.steps);
  const map = new Map();
  for (const s of stack.steps) eachChange(s.delta, (key, i) => map.set(key + '/' + i, s));
  // Only keep the current ownership map, never one per undo entry.
  cache = new WeakMap([[stack.steps, map]]);
  return map;
}
export function stepAt(stack, key, i) {
  return owners(stack).get(key + '/' + i);
}
const lockMessage = (l) => '图层「' + l.name + '」已锁定';
export function lockAt(stack, key, i) {
  if (!stack) return '';
  const layer = currentLayer(stack);
  if (layer.locked) return lockMessage(layer) + '，请解锁或切换图层';
  if (!stack.layers.some((l) => l.locked) || !key) return '';
  const owner = stepAt(stack, key, i);
  const locked = owner && layerOf(stack, owner.layer);
  return locked?.locked ? lockMessage(locked) : '';
}
export function cellLock(stack, before, after, i) {
  if (!stack || !stack.layers.some((l) => l.locked)) return '';
  for (const key of ['height', 'water', 'road', 'zone', 'print']) {
    if (cellValue(before, key, i) === cellValue(after, key, i)) continue;
    const reason = lockAt(stack, key, i);
    if (reason) return reason;
  }
  return '';
}
function checkLocks(stack, delta, after) {
  if (!stack.layers.some((l) => l.locked)) return;
  const active = lockAt(stack);
  if (active) throw Error(active);
  const locks = new Map(stack.layers.filter((l) => l.locked).map((l) => [l.id, l]));
  const records = owners(stack);
  const edit = { delta };
  const boxes = delta.instances && stepObjects(after, [edit], 'instances').get(edit);
  eachClaim(delta, boxes, (key, i) => {
    const layer = locks.get(records.get(key + '/' + i)?.layer);
    if (layer) throw Error(lockMessage(layer));
  });
}
export function assertEditable(stack, before, after) {
  if (!stack?.layers.some((l) => l.locked)) return;
  checkLocks(stack, changes(before, after)?.delta ?? {}, after);
}
export function appendStep(stack, before, after, kind, name, indices) {
  const change = changes(before, after, indices);
  if (!change) return stack;
  checkLocks(stack, change.delta, after);
  const cost = limitCost(historyCost(stack.steps) + countDelta(change.delta));
  const id = (stack.steps.at(-1)?.id ?? 0) + 1;
  if (!validId(id)) throw Error('无法分配步骤编号');
  const title =
    name
      .replace(/[\p{Cc}]/gu, ' ')
      .trim()
      .slice(0, 100) || '编辑';
  const steps = [...stack.steps, { id, layer: stack.active, kind, title, ...change }];
  costs.set(steps, cost);
  return { ...stack, steps };
}

// Reverse only the requested edits on a copy. Never undo a more recent step
// in another layer. Dependent steps can be moved together or merged first.
export function subtractSteps({ plan, stack }, removed) {
  const next = structuredClone(plan);
  if (!removed.size) return next;
  const boxes = stepObjects(plan, stack.steps, 'instances');
  const kept = new Map();
  let remaining = removed.size;
  for (let n = stack.steps.length - 1; n >= 0; n--) {
    const s = stack.steps[n];
    if (!removed.has(s.id)) {
      eachClaim(s.delta, boxes.get(s), (key, i) => kept.set(key + '/' + i, s));
      continue;
    }
    if (kept.size)
      eachClaim(s.delta, boxes.get(s), (key, i) => {
        const later = kept.get(key + '/' + i);
        if (later)
          throw Error(
            '「' +
              layerOf(stack, later.layer).name +
              '」中的「' +
              later.title +
              '」也改了这里，请先处理这一步',
          );
      });
    restoreChanges(next, s.delta);
    if (!--remaining) break;
  }
  return next;
}

const costs = new WeakMap();
function limitCost(cost) {
  if (cost > 32 * 1024 * 1024) throw Error('这张蓝图的步骤太多，请新建蓝图继续编辑');
  return cost;
}
function historyCost(steps) {
  if (costs.has(steps)) return costs.get(steps);
  const total = limitCost(steps.reduce((n, s) => n + countDelta(s.delta), 0));
  costs.set(steps, total);
  return total;
}
export function encodeStack(stack, pack) {
  historyCost(stack.steps);
  return { ...stack, steps: stack.steps.map((s) => ({ ...s, delta: encodeDelta(s.delta, pack) })) };
}
const validId = (n) => Number.isSafeInteger(n) && n > 0 && n < Number.MAX_SAFE_INTEGER;
export function decodeStack(raw, readObject) {
  const { layers, active, steps } = raw ?? {};
  if (
    !Array.isArray(layers) ||
    !layers.length ||
    layers.length > maxLayers ||
    !Array.isArray(steps)
  )
    throw Error('图层清单无效');
  const ids = new Set();
  const list = layers.map((l) => {
    if (!validId(l?.id) || ids.has(l.id) || typeof l.locked !== 'boolean')
      throw Error('图层编号或锁定状态无效');
    checkName(l.name);
    ids.add(l.id);
    return { id: l.id, name: l.name, locked: l.locked };
  });
  if (!ids.has(active)) throw Error('当前图层不存在');
  let cost = 0;
  let last = 0;
  const entries = steps.map((s) => {
    if (
      !validId(s?.id) ||
      s.id <= last ||
      !ids.has(s.layer) ||
      !stepKinds.includes(s.kind) ||
      typeof s.title !== 'string' ||
      !s.title.trim() ||
      s.title.length > 100 ||
      /[\p{Cc}]/u.test(s.title)
    )
      throw Error('图层步骤无效');
    last = s.id;
    if (!Array.isArray(s.bounds) || s.bounds.length !== 4 || !s.bounds.every(Number.isInteger))
      throw Error('步骤范围无效');
    const [a, b, l, u] = s.bounds;
    if (a < 321 || b > 514 || a > b || l < 132 || u > 310 || l > u) throw Error('步骤范围无效');
    const delta = decodeDelta(s.delta, readObject);
    cost = limitCost(cost + countDelta(delta));
    return {
      id: s.id,
      layer: s.layer,
      kind: s.kind,
      title: s.title,
      ...(s.kind === 'terrainImport' ? { origin: mapCredit(s.origin) } : {}),
      bounds: s.bounds,
      delta,
    };
  });
  costs.set(entries, cost);
  return { active, layers: list, steps: entries };
}
