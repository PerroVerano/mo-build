import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cellAt,
  cellCenter,
  gridShift,
  FLOOR_OFFSET,
  supportBounds,
  shiftedBounds,
  supportedHeight,
} from '../src/core/grid.js';
import { occupiedCells, intersectsTerrain, dimensions } from '../src/core/construction.js';
import { idx } from '../src/core/island.js';
import { itemFaces } from '../src/renderer/item-model.js';

test('两套网格等距错开，格心与交点重合，左边和上边归入本格', () => {
  for (const mode of ['items', 'road', 'mountain', 'river']) {
    const state = { mode, action: 'draw' };
    const shift = gridShift(state);
    const floor = mode === 'items' || mode === 'road';
    assert.equal(shift, floor ? 0.5 : 0);
    const [x, z] = cellCenter(385, 253, shift);
    assert.deepEqual([x, z], floor ? [386, 253] : [385.5, 253.5]);
    assert.deepEqual(cellAt(x, z, shift), { x: 385, z: 253 });
    for (const delta of [0, 1e-12, -1e-12, 0.999999])
      assert.deepEqual(cellAt(x - 0.5 + delta, z + 0.5 - delta, shift), { x: 385, z: 253 });
    assert.deepEqual(cellAt(x + 0.5, z - 0.5, shift), { x: 386, z: 252 });
    assert.equal(gridShift({ ...state, action: 'move' }), 0.5);
    assert.equal(gridShift({ ...state, selecting: true }), 0);
    assert.equal(gridShift({ ...state, tool: 3 }), 0);
    assert.equal(gridShift({ ...state, in3D: true, tool: 3 }), shift);
  }
  // Four terrain quadrants have one shared floor address, and vice versa.
  for (const shift of [0, FLOOR_OFFSET]) {
    const [x, z] = cellCenter(385, 253, shift);
    const other = new Set();
    for (const dx of [-0.25, 0.25])
      for (const dz of [-0.25, 0.25]) {
        assert.deepEqual(cellAt(x + dx, z + dz, shift), { x: 385, z: 253 });
        other.add(JSON.stringify(cellAt(x + dx, z + dz, FLOOR_OFFSET - shift)));
      }
    assert.equal(other.size, 4);
  }
});

test('物品转向后重新计算支撑范围，实体、缩略图和视野框使用各自坐标', () => {
  const item = { id: 'swing', w: 2, d: 1, x: 380, z: 240, turn: 0 };
  for (const turn of [0, 1, 2, 3]) {
    item.turn = turn;
    const [w, d] = dimensions(item),
      taken = occupiedCells([item]);
    assert.equal(taken.size, 6);
    assert.deepEqual(supportBounds(380, 240, w, d), [380, 380 + w, 239, 239 + d]);
    assert.deepEqual(shiftedBounds([380, 379 + w, 240, 239 + d], FLOOR_OFFSET), [
      380.5,
      379.5 + w,
      239.5,
      238.5 + d,
    ]);
    assert.equal(
      supportedHeight(380, 240, w, d, (x, z) => (x === 380 + w && z === 239 ? 7 : 0)),
      7,
    );
    for (let x = 379; x <= 383; x++)
      for (let z = 238; z <= 242; z++) {
        const overlap = x >= 380 && x <= 380 + w && z >= 239 && z <= 239 + d;
        assert.equal(intersectsTerrain(item, x, z, 1, 1), overlap);
        assert.equal(taken.has(idx(x, z)), overlap);
      }
    const top = itemFaces(item),
      world = itemFaces(item, FLOOR_OFFSET);
    for (const [i, face] of top.entries())
      for (const [j, [x, z, h]] of face.points.entries()) {
        assert.deepEqual(world[i].points[j], [x + 0.5, z - 0.5, h]);
      }
  }
});
