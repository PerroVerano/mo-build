import assert from 'node:assert/strict';
import test from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import {
  circleAt,
  circleRows,
  maxDiameter,
  maxRingWidth,
  traceCircle,
  visitCircle,
} from '../src/core/circle.js';
import { cellCenter, FLOOR_OFFSET } from '../src/core/grid.js';
import {
  drawDiagram,
  offsetText,
  rowAt,
  rowText,
  runAt,
  runText,
  startText,
} from '../src/renderer/circle/diagram.js';

const center = { x: 390, z: 250 };
const shape = (diameter, width = 0, connectivity = 4) =>
  circleAt(center, { diameter, width, connectivity });
function raster(circle) {
  const { diameter: d, left, top } = circle;
  const board = new Uint8Array(d * d);
  visitCircle(circle, (x, z, length) => {
    const first = (top - z) * d + x - left;
    board.fill(1, first, first + length);
  });
  assert.equal(
    board.reduce((a, b) => a + b),
    circle.count,
  );
  return board;
}

test('奇偶圆心按格网落位，拖动保留圆心和环宽，回缩与越界都有尺寸限制', () => {
  const pond = shape(13);
  const road = circleAt({ x: 389, z: 250 }, { diameter: 22, width: 2 });
  assert.deepEqual([pond.left, pond.top, pond.count], [384, 256, 137]);
  assert.deepEqual([road.left, road.top, road.count], [379, 261, 128]);
  assert.deepEqual(cellCenter(pond.x, pond.z), cellCenter(road.x, road.z, FLOOR_OFFSET));
  assert.deepEqual(circleAt(center, shape(15), { x: 393, z: 254 }), shape(11));
  assert.deepEqual(circleAt(center, shape(22, 2), { x: 385, z: 251 }), shape(12, 2));
  assert.deepEqual(circleAt(center, shape(22, 2), center), shape(6, 2));
  assert.deepEqual(circleAt(center, shape(15), center), shape(1));
  assert.deepEqual(circleAt(center, shape(15), { x: 3000, z: 250 }), shape(maxDiameter));
  assert.deepEqual(circleAt(center, shape(22), { x: 3000, z: 250 }), shape(maxDiameter - 1));
  assert.deepEqual(circleAt(center, shape(22, 2, 8), { x: 385, z: 251 }), shape(12, 2, 8));
  assert.deepEqual(shape(22, 0, 8), shape(22));
  assert.equal(shape(22, 1, 8).count, 60);
  assert.equal(shape(22, 2, 8).count, 116);
  assert.throws(() => circleRows(22, 1, 6), /连通/);
  for (const pair of [
    [0, 0],
    [1.5, 0],
    [maxDiameter + 1, 0],
    [4, 1],
    [6, 3],
    [7, -1],
    [11, 1.5],
    [25, 10],
  ]) {
    assert.throws(() => circleRows(...pair), /环宽/);
  }
});

test('全部尺寸的实心圆按格心取样，圆环转 90 度一致、留空且上下行有边相连', () => {
  for (let d = 1; d <= maxDiameter; d++) {
    const disk = raster(shape(d));
    for (let y = 0; y < d; y++)
      for (let x = 0; x < d; x++) {
        const inside = (2 * x + 1 - d) ** 2 + (2 * y + 1 - d) ** 2 <= d * d;
        if (inside !== !!disk[y * d + x]) assert.fail('格心取样错误 ' + d);
      }
    for (let w = 1; w <= maxRingWidth(d); w++) {
      const circle = shape(d, w);
      const board = raster(circle);
      assert.ok(circle.rows[Math.floor(d / 2)].gap > 0);
      for (let y = 0; y < d; y++) {
        if (y) {
          const a = circle.rows[y - 1],
            b = circle.rows[y];
          assert.ok(Math.max(a.inset, b.inset) < Math.min(a.inset + a.paint, b.inset + b.paint));
        }
        for (let x = 0; x < d; x++) {
          if (board[y * d + x] && (!disk[y * d + x] || !board[x * d + d - y - 1]))
            assert.fail('圆环不对称或越界 ' + [d, w]);
        }
      }
    }
  }
});

test('八连通逐层向内加宽，保持中心留空和四向对称，单层每格恰有两个邻居', () => {
  for (let d = 5; d <= maxDiameter; d++) {
    const outline = shape(d, 1, 8);
    const border = raster(outline);
    assert.ok(outline.count < shape(d, 1).count);
    for (let i = 0; i < border.length; i++) {
      if (!border[i]) continue;
      const x = i % d;
      let neighbours = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if ((dx || dy) && x + dx >= 0 && x + dx < d && border[i + dx + d * dy]) neighbours++;
      assert.equal(neighbours, 2, '直径 ' + d + '，格 ' + i);
    }
    // Independently peel one orthogonal boundary at a time.
    const inside = new Uint8Array(d * d);
    for (const [y, { inset }] of outline.rows.entries())
      inside.fill(1, y * d + inset, (y + 1) * d - inset);
    let rest = inside;
    for (let w = 1; w <= maxRingWidth(d); w++) {
      const circle = shape(d, w, 8);
      const board = raster(circle);
      assert.ok(circle.rows[Math.floor(d / 2)].gap > 0);
      const next = new Uint8Array(d * d);
      for (let y = 0; y < d; y++)
        for (let x = 0; x < d; x++) {
          const i = y * d + x;
          if (x && x < d - 1 && rest[i] && rest[i - 1] && rest[i + 1] && rest[i - d] && rest[i + d])
            next[i] = 1;
          if (board[i] !== inside[i] - next[i] || board[i] !== board[x * d + d - 1 - y])
            assert.fail('八连通环宽或旋转错误 ' + [d, w, x, y]);
        }
      rest = next;
    }
  }
});

test('只按四连通与八连通外圈文字顺时针走，每个转角画一次，全尺寸闭合且与一格环重合', () => {
  assert.deepEqual(traceCircle(shape(4)), []);
  const vectors = {
    右: [1, 0],
    下: [0, 1],
    左: [-1, 0],
    上: [0, -1],
    右下: [1, 1],
    左下: [-1, 1],
    左上: [-1, -1],
    右上: [1, -1],
  };
  for (const mode of [4, 8])
    for (let d = 5; d <= maxDiameter; d++) {
      const runs = traceCircle(shape(d, 1, mode));
      assert.deepEqual(runs, traceCircle(shape(d, maxRingWidth(d), mode)));
      if (mode === 4) assert.deepEqual(runs, traceCircle(shape(d)));
      const missing = raster(shape(d, 1, mode));
      const start = runs[0].col;
      let x = start - 1,
        y = 0;
      for (const [index, run] of runs.entries()) {
        const [, dir, n] = runText(run).match(/ ([右下左上]{1,2}) (\d+) 格/);
        const [dx, dy] = vectors[dir];
        if (mode === 4) assert.equal(Math.abs(dx) + Math.abs(dy), 1);
        for (let k = 0; k < Number(n); k++) {
          x += dx;
          y += dy;
          assert.equal(missing[y * d + x], 1);
          missing[y * d + x] = 0;
          if (d === 22) assert.equal(runAt(runs, x, y), index);
        }
      }
      assert.equal(Math.max(Math.abs(x - start), Math.abs(y)), 1);
      assert.equal(Math.abs(x - start) + Math.abs(y), mode === 8 ? 2 : 1);
      assert.equal(missing.some(Boolean), false);
    }
});

test('从北向南只按每行文字、相对起点和空格数手动复画，结果与实际笔画一致', () => {
  for (const circle of [
    shape(1),
    shape(13),
    shape(22, 2),
    shape(37, 1),
    shape(179, 9),
    shape(10, 1, 8),
    shape(22, 2, 8),
    shape(179, 9, 8),
  ]) {
    const { diameter: d, rows, left, top } = circle;
    const copy = new Uint8Array(d * d);
    let start = rows[0].inset;
    for (const [i, info] of rows.entries()) {
      assert.equal(rowAt(circle, 0.06 + (0.88 * (i + 0.5)) / d), i);
      const offset = offsetText(circle, i).match(/向(左|右)移 (\d+)/);
      if (offset) start += Number(offset[2]) * (offset[1] === '左' ? -1 : 1);
      assert.equal(startText(circle, i, true), '起笔 X ' + (left + start) + '　Z ' + (top - i));
      assert.equal(startText(circle, i, false), '从第 ' + (start + 1) + ' 列起笔');
      let x = 0;
      for (const [, action, value] of rowText(info).matchAll(/([空画留]) (\d+)/g)) {
        const count = Number(value);
        if (action === '画') copy.fill(1, i * d + x, i * d + x + count);
        x += count;
      }
      assert.equal(x + start, d);
    }
    assert.deepEqual(copy, raster(circle));
  }
});

test('斜向箭头只高亮走过的格子，点击斜线末端仍命中本段', () => {
  const circle = shape(22, 1, 8),
    runs = traceCircle(circle);
  assert.equal(runText(runs[3]), '↘ 右下 4 格');
  const c = createCanvas(1100, 1100).getContext('2d');
  drawDiagram(c, 1100, circle, 3, runs);
  for (let x = 0; x < 4; x++)
    for (let y = 0; y < 4; y++) {
      const col = 17 + x,
        row = 2 + y;
      // Sample near the upper-right corner, clear of the arrowhead.
      const rgb = [...c.getImageData(66 + 44 * col + 37, 66 + 44 * row + 6, 1, 1).data].slice(0, 3);
      if (x === y) {
        assert.equal(runAt(runs, col, row), 3);
        assert.deepEqual(rgb, [219, 110, 35]);
      } else assert.deepEqual(rgb, [255, 255, 255]);
    }
});
