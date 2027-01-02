import { idx } from '../island.js';
import { boundsOf, cellsIn, runs } from './geometry.js';
import { distance, shortRoute } from './route.js';

// One square brush dragged horizontally or vertically, with the exact
// even-width anchor used by stroke.footprint. No two passes overlap.
// The game only offers 1×1, 2×2 and 3×3, even for plans drawn with wider tools.
export const maxBrush = 3;
export const validBrush = (width) => Number.isInteger(width) && width >= 1 && width <= maxBrush;
const changeWidth = 6;
const newStroke = 8;
const travel = (a, b) => distance(a, b) + (a.width === b.width ? 0 : changeWidth);

function strips(rectangles, maxWidth) {
  const list = [];
  for (const rect of rectangles) {
    const vertical = rect.d > rect.w;
    const span = vertical ? rect.w : rect.d;
    for (let offset = 0; offset < span; offset += maxWidth) {
      const width = Math.min(span - offset, maxWidth);
      const r = vertical
        ? { ...rect, x: rect.x + offset, w: width }
        : { ...rect, z: rect.z - offset, d: width };
      const p = Math.floor((width - 1) / 2);
      const from = { x: r.x + p, z: r.z - width + 1 + p };
      const to = { x: from.x + r.w - width, z: from.z - r.d + width };
      list.push({ rect: r, width, from, to, x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 });
    }
  }
  return list;
}

// For a fixed ordering, keep the cheapest arrival for each possible end
// of the current line. Adjacent parallel strips naturally form a snake.
function orient(lines) {
  let ends;
  for (const { rect, width, from, to } of lines) {
    const length = distance(from, to);
    ends = [
      [from, to],
      [to, from],
    ].map(([a, b]) => {
      let prev,
        cost = Infinity;
      for (const e of ends ?? []) {
        const next = e.cost + distance(e.to, a) + (width === e.width ? 0 : changeWidth);
        if (next < cost) {
          cost = next;
          prev = e;
        }
      }
      return {
        rect,
        width,
        from: a,
        to: b,
        prev,
        cost: (prev ? cost : 0) + newStroke + length / 4,
      };
    });
  }
  let end = ends[0].cost <= ends[1].cost ? ends[0] : ends[1];
  const cost = end.cost,
    rects = [];
  for (; end; end = end.prev) {
    const { rect, width, from, to } = end;
    rects.push({ ...rect, sweep: { width, from, to } });
  }
  return { cost, rects: rects.reverse() };
}

// Try a third cover on irregular shapes. A monotone histogram stack
// finds a large solid rectangle without ever bridging a hole. Limit the
// number of extractions and finish the small fragments with exact runs.
function blocks(cells, box) {
  const left = new Set(cells),
    rects = [];
  const heights = new Uint16Array(box.w + 1);
  for (let n = 0; n < 24 && left.size; n++) {
    heights.fill(0);
    let best,
      size = 0;
    for (let z = box.z; z > box.z - box.d; z--) {
      const stack = [];
      for (let col = 0; col <= box.w; col++) {
        const h = (heights[col] =
          col < box.w && left.has(idx(box.x + col, z)) ? heights[col] + 1 : 0);
        let start = col;
        while (stack.length && stack.at(-1).h > h) {
          const bar = stack.pop();
          start = bar.start;
          const area = (col - start) * bar.h;
          if (area > size) {
            size = area;
            best = { x: box.x + start, z: z + bar.h - 1, w: col - start, d: bar.h };
          }
        }
        if (h > (stack.at(-1)?.h ?? 0)) stack.push({ h, start });
      }
    }
    if (size < 4) break;
    rects.push(best);
    for (const i of cellsIn([best])) left.delete(i);
  }
  return rects.concat(runs(left));
}

export const canSweep = (kind) =>
  ['fill', 'raise', 'lower', 'water', 'road', 'stamp'].includes(kind);

export function sweeps(cells, brush = maxBrush) {
  if (!validBrush(brush)) throw Error('施工笔宽只能选 1、2 或 3 格。');
  const rows = runs(cells);
  if (!rows.length) return [];
  const candidates = [rows];
  if (rows.length > 1) candidates.push(runs(cells, true));
  if (rows.length > 2 && cells.length >= 16) {
    const box = boundsOf(rows);
    if (box.w * box.d <= cells.length * 8) candidates.push(blocks(cells, box));
  }
  let best;
  for (const cover of candidates) {
    const lines = strips(cover, brush);
    for (const route of new Set([lines, shortRoute(lines, travel)])) {
      const pass = orient(route);
      if (!best || pass.cost < best.cost) best = pass;
    }
  }
  return best.rects;
}
