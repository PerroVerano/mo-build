import { corners, rotateCut, ridgeCuts, ridgeCode } from './corners.js';
import { partIdentity } from './credits.js';
import { habitats } from './habitats/catalog.js';
import { checkGroups, copyGroups, lastGroupId } from './item-groups.js';
import { requireHabitat } from './habitats/check.js';
import { supportBounds } from './grid.js';
import { idx, W, H } from './island.js';
import {
  dimensions,
  floorKind,
  heightAt,
  intersectsTerrain,
  validItems,
  visibleNotch,
} from './construction.js';
import { firstConflict, inspectPlan, describe, location, onLand } from './rules.js';

// Parts use a north-west origin, positive column/row offsets. An interior
// floor occupies the four adjacent quarters of a W × D terrain rectangle.
// Store the two lattices separately: equal array offsets are NOT equal points.
export function validSize(w, d) {
  return Number.isInteger(w) && Number.isInteger(d) && w >= 1 && d >= 1 && w <= W && d <= H;
}
export const boxOf = ({ x, z, w, d }) => [x, x + w - 1, z - d + 1, z];
export const rectOf = ({ x, z, w, d }) => [x, z - d + 1, w, d];
export const contains = (box, x, z) =>
  x >= box.x && x < box.x + box.w && z <= box.z && z > box.z - box.d;
export const overlaps = (a, b) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.z > b.z - b.d && b.z > a.z - a.d;
// A plan's group geometry changes only when a new plan is committed.
// Larger plans are queried for every terrain cell during Agent export.
const owners = new WeakMap();
export function ownerAt(page, x, z) {
  if (!page.instances.length || x < 321 || x > 514 || z < 132 || z > 310) return;
  if (page.instances.length < 8) return page.instances.find((box) => contains(box, x, z));
  let index = owners.get(page);
  if (!index || index.count !== page.instances.length) {
    const cells = new Uint16Array(W * H);
    page.instances.forEach(({ x, z, w, d }, n) => {
      for (let b = z; b > z - d; b--) cells.fill(n + 1, idx(x, b), idx(x, b) + w);
    });
    index = { cells, count: page.instances.length };
    owners.set(page, index);
  }
  return page.instances[index.cells[idx(x, z)] - 1];
}
export const touchesPart = (page, x, z) =>
  ownerAt(page, x, z) ||
  ownerAt(page, x + 1, z) ||
  ownerAt(page, x, z - 1) ||
  ownerAt(page, x + 1, z - 1);
export function checkBounds({ x, z, w, d }) {
  if (
    !validSize(w, d) ||
    !Number.isInteger(x) ||
    !Number.isInteger(z) ||
    x < 321 ||
    x + w > 515 ||
    z > 310 ||
    z - d < 131
  )
    throw Error('组件超出地图范围');
}

export function checkSite(island, box, allowed) {
  checkBounds(box);
  for (let a = box.x; a < box.x + box.w; a++)
    for (let b = box.z; b > box.z - box.d; b--) {
      if (!onLand(island, a, b))
        throw Error(
          location({ x: a, z: b }) +
            (island.fixedAt(a, b) ? ' · 碰到固定用地' : ' · 整个组件都要放在陆地上'),
        );
      if (allowed && !allowed(a, b)) throw Error(location({ x: a, z: b }) + ' · 超出绘制范围');
    }
}

export function blankPart(name, w, d) {
  return {
    name,
    w,
    d,
    terrain: new Uint8Array(3 * w * d),
    notch: new Uint8Array(w * d),
    floor: new Uint8Array(5 * (w - 1) * (d - 1)),
    items: [],
    structures: [],
    labels: [],
  };
}

// Crossing furniture would be split or silently taken from the neighbouring lot.
export function insideItem(box, item) {
  if (!intersectsTerrain(item, ...rectOf(box))) return false;
  const [left, right, bottom, top] = supportBounds(item.x, item.z, ...dimensions(item));
  if (!contains(box, left, top) || !contains(box, right, bottom))
    throw Error((item.kind ? '桥坡设施' : '物品') + '跨界。请选择完整占地和下方所有地形格');
  return true;
}

function readFloor(page, i) {
  const k = floorKind(page, i);
  const corner = k === 1 ? (page.ground[i] === 3 ? page.coveredRoad[i] - 1 : page.cut[i]) : 0;
  return [k, page.paving[i], page.stamp[i], corner, k === 1 ? page.under[i] : 0];
}
export function capturePart(page, box, name, reference) {
  checkBounds(box);
  const { w, d, x, z } = box;
  const part = blankPart(name, w, d);
  for (let v = 0; v < d; v++)
    for (let u = 0; u < w; u++) {
      const i = idx(x + u, z - v),
        t = (v * w + u) * 3;
      part.terrain[t] = reference ? heightAt(page, reference, true, i) || 8 : page.h[i];
      part.terrain[t + 1] = page.ridge[i];
      part.notch[v * w + u] = page.notch[i];
      part.terrain[t + 2] = page.ground[i] === 3 ? 1 + page.cut[i] : 0;
      if (u < w - 1 && v < d - 1) part.floor.set(readFloor(page, i), (v * (w - 1) + u) * 5);
    }
  // A saved copy or a covering component must contain the entire group.
  checkGroups(page.items, (item) => insideItem(box, item));
  for (const key of ['items', 'structures'])
    for (const item of page[key])
      if (insideItem(box, item)) {
        const { x: a, z: b, ...details } = item;
        part[key].push({
          ...structuredClone(details),
          x: a - x,
          y: z - b - dimensions(item)[1] + 1,
        });
      }
  for (const p of page.labels)
    if (contains(box, p.x, p.z)) part.labels.push({ x: p.x - x, y: z - p.z, t: p.t });
  if (box.habitat) part.habitat = box.habitat;
  Object.assign(part, partIdentity(box));
  if (box.turn) part.turn = box.turn;
  return part;
}
export const partOf = (page, instance) => capturePart(page, instance, instance.name);
export function hasContent(part) {
  return !!(
    part.items.length ||
    part.structures.length ||
    part.labels.length ||
    part.floor.some(Boolean) ||
    part.notch.some(Boolean) ||
    part.terrain.some(Boolean)
  );
}

function clockwise(part) {
  const { name, w, d, terrain, floor } = part;
  const out = blankPart(name, d, w);
  if (part.habitat) out.habitat = part.habitat;
  Object.assign(out, partIdentity(part));
  const turn = ((part.turn || 0) + 1) % 4;
  if (turn) out.turn = turn;
  for (let v = 0; v < d; v++)
    for (let u = 0; u < w; u++) {
      const t = 3 * (v * w + u),
        next = 3 * (u * d + d - 1 - v);
      out.terrain[next] = terrain[t];
      out.terrain[next + 1] = ridgeCode(ridgeCuts(terrain[t + 1]).map(rotateCut));
      out.notch[u * d + d - 1 - v] = ridgeCode(ridgeCuts(part.notch[v * w + u]).map(rotateCut));
      const water = terrain[t + 2];
      out.terrain[next + 2] = water ? 1 + rotateCut(water - 1) : 0;
      if (u === w - 1 || v === d - 1) continue;
      const f = 5 * (v * (w - 1) + u),
        dest = 5 * (u * (d - 1) + d - 2 - v);
      out.floor.set(floor.subarray(f, f + 5), dest);
      out.floor[dest + 3] = rotateCut(floor[f + 3]);
    }
  for (const key of ['items', 'structures'])
    out[key] = part[key].map((item) => ({
      ...structuredClone(item),
      x: d - 1 - item.y - dimensions(item)[1],
      y: item.x,
      turn: (item.turn + 1) % 4,
    }));
  out.labels = part.labels.map((p) => ({ x: d - 1 - p.y, y: p.x, t: p.t }));
  return out;
}

export function transformPart(part, turn = 0, offset = 0) {
  if (!Number.isInteger(turn) || turn < 0 || turn > 3 || !Number.isInteger(offset))
    throw Error('组件变换参数无效');
  let result = part;
  for (let n = 0; n < turn; n++) result = clockwise(result);
  if (!offset) return result;
  const terrain = result.terrain.slice();
  for (let i = 0; i < terrain.length; i += 3) {
    const h = (terrain[i] % 8) + offset;
    if (h < 0 || h > 7) throw Error('超出第 1–8 层，调整组件高度后再试');
    terrain[i] = h || 8;
  }
  return { ...result, terrain };
}

export function globalItems(part, x, z, key = 'items') {
  return part[key].map(({ x: u, y: v, ...item }) => ({
    ...structuredClone(item),
    x: x + u,
    z: z - v - dimensions(item)[1] + 1,
  }));
}

// Preserve floors straddling the east and south edges even if the water
// bit in their shared address changes. The surrounding plan is checked next.
export function stampPart(page, part, x, z) {
  const { w, d, terrain, floor } = part;
  const box = { x, z, w, d };
  for (let v = 0; v < d; v++)
    for (let u = 0; u < w; u++) {
      const i = idx(x + u, z - v),
        t = (v * w + u) * 3,
        f = (v * (w - 1) + u) * 5;
      const [k, paving, print, cut, under] =
        u < w - 1 && v < d - 1 ? floor.subarray(f, f + 5) : readFloor(page, i);
      const water = terrain[t + 2];
      page.h[i] = terrain[t];
      page.ridge[i] = terrain[t + 1];
      page.notch[i] = part.notch[v * w + u];
      page.ground[i] = water ? 3 : k;
      page.paving[i] = paving;
      page.stamp[i] = print;
      page.cut[i] = water ? water - 1 : cut;
      page.coveredRoad[i] = water && k === 1 ? cut + 1 : 0;
      page.under[i] = water && k !== 1 ? k : under;
    }
  for (const key of ['items', 'structures'])
    page[key] = page[key]
      .filter((item) => !insideItem(box, item))
      .concat(globalItems(part, x, z, key));
  page.labels = page.labels
    .filter((p) => !contains(box, p.x, p.z))
    .concat(part.labels.map((p) => ({ x: x + p.x, z: z - p.y, t: p.t })));
}

function lift(page, id, restore) {
  const i = page.instances.findIndex((instance) => instance.id === id);
  if (i < 0) throw Error('找不到已放置的组件');
  const [box] = page.instances.splice(i, 1);
  if (restore) stampPart(page, box.under, box.x, box.z);
  return box;
}
function verify(island, before, after, ref, existing) {
  const issues = inspectPlan(island, after, ref);
  const conflict = firstConflict(existing ?? inspectPlan(island, before, ref), issues);
  if (conflict) throw Error(describe(conflict));
}

export function removePart(island, page, id, ref) {
  const plan = structuredClone(page);
  lift(plan, id, true);
  verify(island, page, plan, ref);
  return plan;
}
export function detachPart(page, id) {
  const plan = structuredClone(page);
  lift(plan, id, false);
  return plan;
}

// A habitat on an existing level area can borrow its supports, paving and
// matching river bank. Clearing an object, road or channel needs explicit cover.
function onExistingSite(part, under) {
  if (under.items.length || under.structures.length || under.labels.length) return;
  if (under.notch.some((v, i) => v && v !== part.notch[i])) return;
  const terrain = part.terrain.slice();
  for (let i = 0; i < terrain.length; i += 3) {
    if (under.terrain[i + 2] && under.terrain[i + 2] !== terrain[i + 2]) return;
    if (under.terrain[i] && terrain[i] && under.terrain[i] !== terrain[i]) return;
    terrain[i] ||= under.terrain[i];
    if (under.terrain[i + 1] && terrain[i + 1] !== under.terrain[i + 1]) return;
  }
  const paved = part.floor.some(Boolean);
  if (paved && under.floor.some((v, i) => v && part.floor[i] !== v)) return;
  return { ...part, terrain, floor: paved ? part.floor : under.floor };
}

function levelSite(island, plan, box, ref) {
  const height = heightAt(plan, island.shapes, ref, idx(box.x, box.z));
  if (habitats.get(box.habitat).site === '沙滩' && height !== 0)
    throw Error('沙滩布景需要位于第 1 层');
  for (let i = 0; i < box.w; i++)
    for (let j = 0; j < box.d; j++)
      if (heightAt(plan, island.shapes, ref, idx(box.x + i, box.z - j)) !== height)
        throw Error('布景范围有高差，请选一块平地');
}

// Replace only the furnishings. Lifting and restamping would reorder the
// instance and unaffected objects, which are absent from an item-only delta.
export function redecorate(island, page, id, items, ref = false, existing) {
  const box = page.instances.find((b) => b.id === id);
  if (!box?.habitat) throw Error('请先选中小栖地');
  const part = partOf(page, box);
  part.items = items;
  checkSite(island, box);
  levelSite(island, page, box, ref);
  requireHabitat(part, { island, x: box.x, z: box.z });
  const next = globalItems(part, box.x, box.z);
  if (!validItems(next, page.ground) || next.some((item) => !insideItem(box, item)))
    throw Error('布景物品占地无效');
  const plan = structuredClone(page);
  let cursor = 0;
  plan.items = plan.items
    .flatMap((item) => {
      if (!insideItem(box, item)) return [item];
      return cursor < next.length ? [next[cursor++]] : [];
    })
    .concat(next.slice(cursor));
  verify(island, page, plan, ref, existing);
  return plan;
}

// A cropped component can keep the high square without the low one.
// Test the actual destination after rotation and after lifting the old site.
function checkNotchEdges(island, plan, part, box, ref, allowed) {
  const { x, z, w, d } = box;
  for (const [n, code] of part.notch.entries()) {
    if (!code) continue;
    const u = n % w,
      v = Math.floor(n / w);
    if (u && v && u < w - 1 && v < d - 1) continue;
    const i = idx(x + u, z - v);
    for (const cut of ridgeCuts(visibleNotch(plan, island.shapes, ref, i))) {
      const [dx, dz] = corners[cut];
      const a = x + u + dx,
        b = z - v + dz;
      if (contains(box, a, b)) continue;
      const owner = ownerAt(plan, a, b);
      if (owner) throw Error('山体内角伸入相邻组件「' + owner.name + '」');
      if (allowed && !allowed(a, b)) throw Error('山体内角超出绘制范围');
    }
  }
}

// Preview and commit share this pure operation. No in-place removal, even
// for partially overlapping moves. Restoring the source is part of the edit.
export function placePart(
  island,
  page,
  part,
  {
    x,
    z,
    turn = 0,
    offset = 0,
    move,
    cover = false,
    allowed,
    existing,
    lastInstanceId = 0,
    groupFloor = 0,
  },
  ref = false,
) {
  let a = transformPart(part, turn, offset);
  const box = { x, z, w: a.w, d: a.d };
  checkSite(island, box, allowed);
  if (a.habitat !== undefined) requireHabitat(a, { island, x, z });
  if (page.instances.some((other) => other.id !== move && overlaps(other, box)))
    throw Error('与其他组件重叠，换个位置再试');
  const plan = structuredClone(page);
  if (move) lift(plan, move, true);
  if (!move && a.items.some((item) => item.groupId)) {
    checkGroups(a.items);
    a = { ...a, items: copyGroups(a.items, Math.max(groupFloor, lastGroupId(page))) };
  }
  const under = capturePart(plan, box, '底稿');
  let covering = hasContent(under);
  if (a.habitat && covering && !cover) {
    const merged = onExistingSite(a, under);
    if (merged) {
      a = merged;
      covering = false;
    }
  }
  if (covering && !cover) throw Error('这里已有规划。换个位置或打开「覆盖已有规划」');
  // Removed instances can still be referenced by a saved layer or underlay.
  const id = move ?? plan.instances.reduce((n, b) => Math.max(n, b.id), lastInstanceId) + 1;
  if (!Number.isSafeInteger(id) || id >= Number.MAX_SAFE_INTEGER) throw Error('无法分配组件编号');
  const instance = { id, name: a.name, ...box, turn: a.turn || 0, under };
  if (a.habitat) instance.habitat = a.habitat;
  Object.assign(instance, partIdentity(a));
  stampPart(plan, a, x, z);
  checkNotchEdges(island, plan, a, box, ref, allowed);
  if (a.habitat) levelSite(island, plan, instance, ref);
  plan.instances.push(instance);
  verify(island, page, plan, ref, existing);
  return { plan, instance, covering };
}
