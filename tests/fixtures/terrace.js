import { fresh, idx } from '../../src/core/island.js';
import { capturePart } from '../../src/core/components.js';

// Independent stress case for the construction planner. The straight weirs
// test both directions of flow, with one landing outside the selection.
export function terracePlan() {
  const page = fresh();
  const cell = (col, row) => idx(360 + col, 278 - row);
  for (let row = 0; row < 42; row++) page.h.fill(1, cell(0, row), cell(0, row) + 42);
  for (const [start, end, height] of [[10, 15, 3], [20, 24, 1], [29, 36, 3]]) {
    page.h.fill(height, cell(start, 0), cell(end, 0) + 1);
    page.ground.fill(3, cell(start + 1, 0), cell(end, 0));
  }
  for (const [x, y, w, d] of [[5, 5, 3, 7], [30, 6, 7, 3], [5, 31, 7, 3], [35, 29, 3, 7]])
    for (let v = y; v < y + d; v++) page.ground.fill(3, cell(x, v), cell(x, v) + w);
  page.stamp[cell(20, 20)] = 7;
  for (let row = 0; row < 4; row++)
    for (let col = 0; col < 8; col++)
      page.items.push({
        id: ['bush', 'flower', 'sapling', 'bush'][row], x: 367 + col * 4, z: 264 - 4 * row, w: 1, d: 1, turn: 0,
      });
  return page;
}

export const terrace = capturePart(terracePlan(), {x: 360, z: 278, w: 42, d: 42}, '梯田试验区');
