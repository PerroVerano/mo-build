import { floorKind, intersects } from './construction.js';
import { floorFits } from './grid.js';
import { idx } from './island.js';
import { lockAt } from './layers.js';
import { structureProblem } from './rules.js';
import { structureAnchor } from './structures.js';

export function hasMarker(plan, x, z) {
  return x >= 321 && x < 514 && z > 132 && z <= 310 && floorKind(plan, idx(x, z)) === 10;
}

// A marker can be a branch in a larger planning area. Only convert the
// continuous row through the chosen cell, never the neighbouring branches.
function line(plan, p, alongX, inside = () => true) {
  const point = (n) => ({ x: p.x + (alongX ? n : 0), z: p.z + (alongX ? 0 : n) });
  const matches = (n) => {
    const { x, z } = point(n);
    return hasMarker(plan, x, z) && inside(x, z);
  };
  if (!matches(0)) return [];
  let a = 0,
    b = 0;
  while (a > -31 && matches(a - 1)) a--;
  while (b < 31 && matches(b + 1)) b++;
  return Array.from({ length: b - a + 1 }, (_, i) => point(a + i));
}

export function markerConversion(board, p, s, allowed) {
  const { plan, stack } = board;
  const cells = line(plan, p, s.turn % 2, (x, z) => intersects(s, x, z, 1, 1));
  if (!cells.length) return { problem: '预览须覆盖选中的桥坡标记' };
  const indices = [];
  for (const { x, z } of cells) {
    const i = idx(x, z);
    const lock = lockAt(stack, 'zone', i);
    if (lock) return { problem: lock };
    if (allowed && !floorFits(x, z, allowed)) return { problem: '标记超出绘制范围或进入组件' };
    indices.push(i);
  }
  return { indices };
}

export function clearMarkers(plan, indices) {
  for (const i of indices) {
    if (plan.ground[i] === 3) plan.under[i] = 0;
    else plan.ground[i] = 0;
  }
}

// Start with the longest row. Try either the marked span alone or the
// span plus two bank centres. A single location can also mark a wider river.
// Only a preview is returned, including when no safe match exists.
export function markerModel(island, plan, ref, p, kind) {
  const directions = [0, 1].map((axis) => ({ axis, cells: line(plan, p, axis) }));
  directions.sort((a, b) => b.cells.length - a.cells.length);
  let fallback;
  for (const { axis, cells } of directions) {
    if (!cells.length) continue;
    const mid = { x: (cells[0].x + cells.at(-1).x) / 2, z: (cells[0].z + cells.at(-1).z) / 2 };
    const bridge = kind === 'bridge';
    const sizes = bridge
      ? new Set([Math.min(32, cells.length + 2), Math.max(2, Math.min(32, cells.length))])
      : [3];
    const test = (turn, d, center) => {
      const item = { kind, style: 'wood', turn, d, w: 1 };
      Object.assign(item, structureAnchor(item, center));
      if (!intersects(item, p.x, p.z, 1, 1)) return;
      fallback ??= item;
      if (!structureProblem(island, plan, ref, item)) return item;
    };
    for (const turn of bridge ? [axis] : [axis, axis + 2]) {
      for (const d of sizes) {
        const item = test(turn, d, mid);
        if (item) return item;
      }
      // Keep the anchor on half cells for ramps and whole cells for bridges.
      const lengths = bridge ? Array.from({ length: 31 }, (_, i) => i + 2) : [3];
      for (const d of lengths)
        for (let k = 0; k < d + (bridge ? 0 : 1); k++) {
          const offset = k - (bridge ? d - 1 : d) / 2;
          const item = test(turn, d, {
            x: p.x + (axis ? offset : 0),
            z: p.z + (axis ? 0 : offset),
          });
          if (item) return item;
        }
    }
  }
  return fallback;
}
