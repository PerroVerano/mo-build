import { isArc } from './corners.js';
import { idx, N, W, palette } from './island.js';
import { itemKey, itemKeyLimit, dimensions, floorKind, detailLimits } from './construction.js';
import { boxOf } from './components.js';
import { supportBounds } from './grid.js';

// A cell address can hold a river, a road over a zone and a print at once.
// Record the parts of the cell that actually changed, not its packed bytes.
// Corners stay with their own surface. 0 = absent, even for a plain road.
const channels = ['height', 'water', 'zone', 'road', 'print'];
const objects = ['items', 'structures', 'labels', 'instances'];
const footprint = (key) => key === 'items' || key === 'structures';
export const stepKinds = [
  'road',
  'stamp',
  'zone',
  'mountain',
  'river',
  'item',
  'structure',
  'label',
  'part',
  'detach',
  'agent',
  'layout',
  'terrainImport',
];

// Keep the existing five codes per height/material for square and diagonal
// corners. Circular corners occupy a separate range of four codes per row.
const heights = 9; // 0 is unspecified, 8 is explicit ground level.
const outerStates = heights * (detailLimits.ridge + 1);
const finishes = detailLimits.paving + 1;
function packTrim(base, corner, rows) {
  if (corner > 8) return corner * rows + base;
  return isArc(corner) ? rows * 5 + base * 4 + corner - 5 : base * 5 + corner;
}
function unpackTrim(value, rows) {
  if (value >= rows * 9) return [value % rows, Math.floor(value / rows)];
  const arc = value - rows * 5;
  return arc >= 0 ? [Math.floor(arc / 4), 5 + (arc % 4)] : [Math.floor(value / 5), value % 5];
}
export function cellValue(page, key, i) {
  switch (key) {
    case 'height':
      return packTrim(page.h[i], page.ridge[i], heights) + outerStates * page.notch[i];
    case 'water':
      return page.ground[i] === 3 ? 1 + page.cut[i] : 0;
    case 'zone':
      return [1, 3].includes(page.ground[i]) ? page.under[i] : page.ground[i];
    case 'road':
      return floorKind(page, i) === 1
        ? 1 +
            packTrim(
              page.paving[i],
              page.ground[i] === 3 ? page.coveredRoad[i] - 1 : page.cut[i],
              finishes,
            )
        : 0;
    case 'print':
      return page.stamp[i];
  }
}
function restoreCell(page, key, i, value) {
  if (key === 'height') {
    [page.h[i], page.ridge[i]] = unpackTrim(value % outerStates, heights);
    page.notch[i] = Math.floor(value / outerStates);
  } else if (key === 'print') page.stamp[i] = value;
  else {
    const zone = key === 'zone' ? value : cellValue(page, 'zone', i);
    const river = key === 'water' ? value : cellValue(page, 'water', i);
    const road = key === 'road' ? value : cellValue(page, 'road', i);
    const [finish, corner] = road ? unpackTrim(road - 1, finishes) : [0, 0];
    page.ground[i] = river ? 3 : road ? 1 : zone;
    page.coveredRoad[i] = river && road ? corner + 1 : 0;
    page.paving[i] = finish;
    page.cut[i] = river ? river - 1 : corner;
    page.under[i] = river || road ? zone : 0;
  }
}
export function unionBounds(bounds) {
  if (!bounds.length) return null;
  let left = 515,
    right = 320,
    bottom = 311,
    top = 131;
  for (const [a, b, l, u] of bounds) {
    left = Math.min(left, a);
    right = Math.max(right, b);
    bottom = Math.min(bottom, l);
    top = Math.max(top, u);
  }
  return [left, right, bottom, top];
}
const objectKey = (key, obj) =>
  key === 'instances' ? obj.id : footprint(key) ? itemKey(obj) : idx(obj.x, obj.z);
function sameObject(a, b, key) {
  if (!a || !b) return false;
  if (key === 'labels') return a.t === b.t;
  if (
    a.x !== b.x ||
    a.z !== b.z ||
    a.w !== b.w ||
    a.d !== b.d ||
    a.name !== b.name ||
    a.turn !== b.turn ||
    a.id !== b.id
  )
    return false;
  if (key === 'structures') return a.kind === b.kind && a.style === b.style;
  if (key === 'items')
    return a.groupId === b.groupId && JSON.stringify(a.top) === JSON.stringify(b.top);
  // Instances with the same origin and orientation keep their underlay.
  return (
    key !== 'instances' ||
    (a.habitat === b.habitat &&
      a.creationId === b.creationId &&
      a.author === b.author &&
      a.sourceUrl === b.sourceUrl)
  );
}
function objectBounds(key, obj) {
  if (key === 'instances') return boxOf(obj);
  if (footprint(key)) return supportBounds(obj.x, obj.z, ...dimensions(obj));
  return [obj.x, obj.x, obj.z, obj.z];
}
// Delta from the acknowledged plan back to the pre-edit plan. Consecutive
// equal values use [start, length, old value]. Object order survives replay.
export function changes(before, after, indices) {
  const delta = {};
  const boxes = [];
  let a = 515,
    b = 320,
    l = 311,
    u = 131;
  const visit = (i) => {
    if (
      before.ground[i] === after.ground[i] &&
      before.h[i] === after.h[i] &&
      before.cut[i] === after.cut[i] &&
      before.ridge[i] === after.ridge[i] &&
      before.notch[i] === after.notch[i] &&
      before.under[i] === after.under[i] &&
      before.stamp[i] === after.stamp[i] &&
      before.coveredRoad[i] === after.coveredRoad[i] &&
      before.paving[i] === after.paving[i]
    )
      return;
    const x = 321 + (i % W),
      z = 310 - Math.floor(i / W);
    for (const key of channels) {
      const old = cellValue(before, key, i);
      if (old === cellValue(after, key, i)) continue;
      const runs = (delta[key] ??= []);
      const n = runs.length;
      if (n && runs[n - 3] + runs[n - 2] === i && runs[n - 1] === old) runs[n - 2]++;
      else runs.push(i, 1, old);
      const floor = key === 'road' || key === 'zone' || key === 'print';
      a = Math.min(a, x);
      b = Math.max(b, x + Number(floor));
      l = Math.min(l, z - Number(floor));
      u = Math.max(u, z);
    }
  };
  if (indices) {
    for (const i of [...indices].sort((a, b) => a - b)) visit(i);
  } else {
    for (let i = 0; i < N; i++) visit(i);
    for (const key of objects) {
      const prev = new Map(before[key].map((o, j) => [objectKey(key, o), j]));
      const next = new Map(after[key].map((o) => [objectKey(key, o), o]));
      for (const k of new Set([...prev.keys(), ...next.keys()])) {
        const j = prev.get(k),
          from = before[key][j],
          to = next.get(k);
        if (sameObject(from, to, key)) continue;
        (delta[key] ??= []).push([k, j ?? -1, from ? structuredClone(from) : null]);
        if (from) boxes.push(objectBounds(key, from));
        if (to) boxes.push(objectBounds(key, to));
      }
    }
  }
  if (a <= b) boxes.push([a, Math.min(514, b), Math.max(132, l), u]);
  return boxes.length ? { delta, bounds: unionBounds(boxes) } : null;
}

export function eachChange(delta, fn) {
  for (const key of channels) {
    const runs = delta[key];
    if (!runs) continue;
    for (let n = 0; n < runs.length; n += 3)
      for (let i = runs[n]; i < runs[n] + runs[n + 1]; i++) fn(key, i, runs[n + 2]);
  }
  for (const key of objects) if (delta[key]) for (const [id] of delta[key]) fn(key, id);
}

// Follow changed anchors backwards. A move must include both actual sites,
// even if the object has since been moved again or removed from the island.
export function stepObjects(plan, steps, key) {
  const at = new Map(plan[key].map((obj) => [objectKey(key, obj), obj]));
  const result = new Map();
  for (let n = steps.length - 1; n >= 0; n--) {
    const step = steps[n];
    const entries = step.delta[key];
    if (!entries) continue;
    const sites = [];
    for (const [id, , previous] of entries) {
      if (at.has(id)) sites.push(at.get(id));
      if (previous) {
        sites.push(previous);
        at.set(id, previous);
      } else at.delete(id);
    }
    result.set(step, sites);
  }
  return result;
}

// Placing a part claims its whole interior, even on an identical surface.
// Edge floors belong to neighbouring terrain and survive a move or removal.
export function eachClaim(delta, boxes, fn) {
  eachChange(delta, fn);
  if (!boxes) return;
  for (const { x, z, w, d } of boxes)
    for (let v = 0; v < d; v++)
      for (let u = 0; u < w; u++) {
        const i = idx(x + u, z - v);
        fn('height', i);
        fn('water', i);
        fn('labels', i);
        // Each quarter of this terrain cell can be the south-west corner
        // of an item, even on the outer row and column of a 1 × 1 part.
        for (const a of [x + u - 0.5, x + u])
          for (const b of [z - v + 0.5, z - v + 1]) {
            const anchor = itemKey({ x: a, z: b });
            fn('items', anchor);
            fn('structures', anchor);
          }
        if (u < w - 1 && v < d - 1) {
          fn('zone', i);
          fn('road', i);
          fn('print', i);
        }
      }
}

export function restoreChanges(plan, delta) {
  eachChange(delta, (key, i, value) => {
    if (value !== undefined) restoreCell(plan, key, i, value);
  });
  for (const key of objects) {
    const entries = delta[key];
    if (!entries) continue;
    const ids = new Set(entries.map(([id]) => id));
    const list = plan[key].filter((o) => !ids.has(objectKey(key, o)));
    for (const [, j, obj] of entries) if (obj) list.splice(j, 0, structuredClone(obj));
    plan[key] = list;
  }
}

// Empty arrays are omitted. Only instance underlays contain binary buffers.
export function encodeDelta(delta, pack) {
  if (!delta.instances) return delta;
  return {
    ...delta,
    instances: delta.instances.map(([id, j, b]) => [id, j, b && { ...b, under: pack(b.under) }]),
  };
}
const maxValues = {
  height: outerStates * (detailLimits.notch + 1) - 1,
  water: 5,
  zone: palette.length - 1,
  road: finishes * 9,
  print: detailLimits.stamp,
};
// Count expanded work, including historical component footprints. Use the
// same bound when writing and reading so cached records always reopen.
export function countDelta(delta) {
  let total = 0;
  for (const [key, arr] of Object.entries(delta)) {
    if (channels.includes(key)) {
      for (let j = 1; j < arr.length; j += 3) total += arr[j];
    } else {
      total += arr.length;
      if (key === 'instances') for (const [, , box] of arr) if (box) total += box.w * box.d;
    }
  }
  return total;
}
export function decodeDelta(data, readObject) {
  const invalid = () => {
    throw Error('图层中的编辑记录无效');
  };
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Object.keys(data).length)
    invalid();
  const delta = {};
  for (const [key, arr] of Object.entries(data)) {
    if (!Array.isArray(arr) || !arr.length) invalid();
    if (channels.includes(key)) {
      if (arr.length % 3 || arr.length > 3 * N) invalid();
      let end = 0;
      for (let j = 0; j < arr.length; j += 3) {
        const start = arr[j],
          n = arr[j + 1],
          v = arr[j + 2];
        if (
          !Number.isInteger(start) ||
          start < end ||
          !Number.isInteger(n) ||
          n <= 0 ||
          start + n > N ||
          !Number.isInteger(v) ||
          v < 0 ||
          v > maxValues[key] ||
          (key === 'zone' && (v === 1 || v === 3))
        )
          invalid();
        end = start + n;
      }
      delta[key] = arr;
    } else if (objects.includes(key)) {
      const capacity = key === 'items' ? 4 * N : N;
      if (arr.length > 2 * capacity) invalid();
      const seen = new Set();
      let last = -1;
      delta[key] = arr.map((entry) => {
        if (!Array.isArray(entry) || entry.length !== 3) invalid();
        const [id, j, raw] = entry;
        if (
          !Number.isSafeInteger(id) ||
          seen.has(id) ||
          (key === 'instances' ? id < 1 : id < 0 || id >= (footprint(key) ? itemKeyLimit : N)) ||
          !Number.isInteger(j) ||
          j < -1 ||
          j >= capacity ||
          (j === -1) !== (raw === null)
        )
          invalid();
        seen.add(id);
        if (raw === null) return entry;
        if (j <= last) invalid();
        last = j;
        const obj = readObject(key, raw);
        if (objectKey(key, obj) !== id) invalid();
        return [id, j, obj];
      });
    } else invalid();
  }
  return delta;
}
