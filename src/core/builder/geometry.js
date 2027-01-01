import { W, idx } from '../island.js';
import { dimensions, itemPosition } from '../construction.js';
import { FLOOR_OFFSET, supportBounds } from '../grid.js';

// All rectangles use the top left address, including floors. An item's
// saved address is its bottom left, so convert only at this boundary.
export function itemRect(item) {
  const [w, d] = dimensions(item);
  return { x: item.x, z: item.z + d - 1, w, d };
}

// Merge adjacent identical runs on either axis. Avoid presenting a bounding
// rectangle as a painting instruction when the interior contains holes.
export function runs(cells, vertical = false) {
  const rects = [],
    tails = new Map();
  const order = [...cells].sort(vertical ? (a, b) => (a % W) - (b % W) || a - b : (a, b) => a - b);
  for (let j = 0; j < order.length;) {
    const i = order[j++];
    let length = 1;
    while (vertical ? order[j] === i + length * W : order[j] === i + length && (i + length) % W) {
      length++;
      j++;
    }
    const { x, z } = itemPosition(i);
    const key = (vertical ? z : x) * W + length;
    let last = tails.get(key);
    if (last && (vertical ? last.x + last.w === x : last.z - last.d === z)) {
      if (vertical) last.w++;
      else last.d++;
    } else {
      last = { x, z, w: vertical ? 1 : length, d: vertical ? length : 1 };
      rects.push(last);
      tails.set(key, last);
    }
  }
  return rects;
}

export function cellsIn(rects) {
  const cells = [];
  for (const { x, z, w, d } of rects)
    for (let row = 0; row < d; row++)
      for (let col = 0; col < w; col++) cells.push(idx(x + col, z - row));
  return cells;
}

export function startOf(step) {
  return step.items?.[0] ?? step.rects[0].sweep?.from ?? step.rects[0];
}

export function supports(rect, visit) {
  const { x, z, w, d } = rect;
  const [a, b, l, u] = supportBounds(x, z - d + 1, w, d);
  for (let v = u; v >= l; v--) for (let t = a; t <= b; t++) visit(idx(t, v));
}

export function boundsOf(rects, floor = false) {
  const offset = floor ? FLOOR_OFFSET : 0;
  let left = Infinity,
    top = -Infinity,
    right = -Infinity,
    bottom = Infinity;
  for (const { x, z, w, d } of rects) {
    left = Math.min(left, x + offset);
    top = Math.max(top, z - offset);
    right = Math.max(right, x + offset + w);
    bottom = Math.min(bottom, z - offset - d);
  }
  return { x: left, z: top, w: right - left, d: top - bottom };
}

// World and component charts both count in the displayed orientation.
// Row 1 is the northernmost cell, even for a rotated component.
export function axes(guide, { x, z, w = 1, d = 1 }) {
  const span = (start, size) => (size <= 1 ? start : start + '–' + (start + size - 1));
  if (guide.local)
    return ['列 ' + span(x - guide.box.x + 1, w), '行 ' + span(guide.box.z - z + 1, d)];
  return ['X ' + span(x, w), 'Z ' + span(z - d + 1, d)];
}

export function address(guide, rect) {
  return axes(guide, rect).join('　');
}

export function landingOf({ start, end, step, flow }) {
  const lip = [],
    landing = [];
  for (let i = start - step; i <= end + step; i += step) {
    if (i >= start && i <= end) lip.push(i);
    landing.push(i + flow);
  }
  return { lip, landing, banks: [start - step, end + step] };
}
