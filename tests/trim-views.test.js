import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { createIsland, fresh, idx, levels } from '../src/core/island.js';
import { terrain } from '../scripts/terrain.js';
import { drawFloor, drawTerrain, reliefPath } from '../src/renderer/map/decorations.js';
import { drawOverview } from '../src/renderer/map/navigator.js';
import {
  corners,
  cornerDirection,
  ridgeCode,
  ridgeCuts,
  isArc,
  ridgeCutAway,
} from '../src/core/corners.js';
import { createMesh } from '../src/renderer/preview/mesh.js';
import { blankPart, capturePart } from '../src/core/components.js';
import { partThumbnail } from '../src/renderer/parts/visual.js';

const island = createIsland(terrain());
const i = idx(380, 250),
  bounds = [380, 380, 250, 250],
  origin = () => 0;
const directions = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

test('地形导入缩略图与高度导航图都保留同一格的混合修边', () => {
  const plan = fresh(),
    shapes = island.shapes.slice();
  for (let x = 379; x <= 381; x++)
    for (let z = 249; z <= 251; z++)
      shapes.set([3, 0, x === 380 && z === 250 ? 2 : 1], 3 * idx(x, z));
  const reference = createIsland(shapes);
  const size = 80,
    ctx = createCanvas(size, size).getContext('2d');
  ctx.scale(size, size);
  ctx.translate(321 - 380, 250 - 310);
  plan.ridge[i] = ridgeCode([1, 6, 3]);
  for (const layer of [0, 1]) {
    drawOverview(ctx, reference, plan, layer, true);
    const red = (x, y) => ctx.getImageData(x, y, 1, 1).data[0];
    assert.equal(red(14, 14), 209);
    assert.equal(red(65, 14), 161);
    assert.equal(red(77, 2), 209);
    assert.equal(red(65, 65), 209);
    assert.equal(red(2, 77), 161);
    assert.equal(red(40, 40), 161);
  }
});

test('二维圆弧 · 路面和山体四角都露出弧外底色，弧内保留比斜边更宽的区域', () => {
  const p = fresh(),
    size = 160;
  p.ground[i] = 1;
  p.h[i] = 1;
  p.under[i] = 4;
  const ctx = createCanvas(size, size).getContext('2d');
  const rgb = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
  for (const [n, [a, b]] of directions.entries()) {
    p.ground.fill(0);
    p.ground[i] =
      p.ground[idx(380 + (a ? -1 : 1), 250)] =
      p.ground[idx(380, 250 + (b ? 1 : -1))] =
        1;
    const sample = (t) => rgb(a ? size - 1 - t : t, b ? size - 1 - t : t);
    for (const hill of [false, true]) {
      const draw = (corner) => {
        ctx.fillStyle = levels[1];
        ctx.fillRect(0, 0, size, size);
        if (hill) {
          p.ridge[i] = corner;
          drawTerrain(ctx, p, island, false, 1, size, origin, origin, bounds);
        } else {
          p.cut[i] = corner;
          drawFloor(ctx, p, island.shapes, false, size, origin, origin, bounds);
        }
      };
      const base = hill ? [243, 228, 182] : [171, 215, 132];
      const face = hill ? [209, 230, 162] : [219, 182, 135];
      draw(n + 5);
      assert.deepEqual(sample(8), base);
      assert.deepEqual(sample(hill ? 28 : 56), face);
      assert.deepEqual(sample(130), face);
      draw(n + 1);
      assert.deepEqual(sample(hill ? 28 : 56), base);
      assert.deepEqual(sample(130), face);
      draw(0);
      assert.deepEqual(sample(8), face);
    }
  }
});

test('非整数缩放时四块圆角路砖的内边与相邻路砖严密相接', () => {
  const p = fresh();
  for (let x = 380; x <= 382; x++) for (let z = 248; z <= 250; z++) p.ground[idx(x, z)] = 1;
  for (const [n, [a, b]] of directions.entries()) p.cut[idx(380 + 2 * a, 250 - 2 * b)] = 5 + n;
  for (const size of [12.42, 21.31, 48.3575]) {
    const c = createCanvas(160, 160).getContext('2d');
    const X = (x) => 0.63 + (x - 380) * size,
      Y = (z) => 0.46 + (250 - z) * size;
    drawFloor(c, p, island.shapes, false, size, X, Y, [380, 382, 248, 250]);
    for (const gap of [1, 2])
      for (const row of [0.5, 2.5]) {
        const x = Math.round(X(380 + gap)),
          y = Math.round(Y(250 - gap));
        for (const d of [0, -1]) {
          assert.equal(
            c.getImageData(x + d, Math.floor(Y(250 - row)), 1, 1).data[3],
            255,
            '竖向接缝 ' + size,
          );
          assert.equal(
            c.getImageData(Math.floor(X(380 + row)), y + d, 1, 1).data[3],
            255,
            '横向接缝 ' + size,
          );
        }
      }
  }
});

test('组件缩略图保留路面和山体的外角弧线及底色，补齐邻格后不显示内角', () => {
  const part = blankPart('圆角小路', 4, 2);
  part.terrain.set([1, 5, 0]);
  part.floor[0] = 1;
  part.floor.set([1, 0, 0, 6, 4], 5);
  const canvas = createCanvas(400, 200);
  const c = canvas.getContext('2d');
  const rgb = (x, y) => [...c.getImageData(x, y, 1, 1).data].slice(0, 3);
  partThumbnail(canvas, part, 0);
  assert.deepEqual(rgb(7, 7), rgb(360, 22));
  assert.deepEqual(rgb(36, 36), rgb(82, 36));
  assert.notDeepEqual(rgb(7, 7), rgb(36, 36));
  assert.deepEqual(rgb(242, 58), [171, 215, 132]);
  assert.deepEqual(rgb(214, 86), rgb(169, 134));
  part.floor[10] = 1;
  partThumbnail(canvas, part, 0);
  assert.deepEqual(rgb(242, 58), rgb(169, 134));
});

function meshFor(cellList) {
  const key = (x, z) => x * 512 + z;
  return createMesh(
    new Map(
      cellList.map(([x, z, h, ridge, notch]) => [
        key(x, z),
        { x, z, h: [h], ridge, notch, kind: 0, baseKind: 0 },
      ]),
    ),
    key,
    () => true,
  );
}

// Integrate the actual triangles sent to WebGL, including the vertical faces.
function areas(data) {
  let top = 0,
    wall = 0,
    low = 0;
  for (let j = 0; j < data.length; j += 24) {
    const [x, y, z] = data.subarray(j, j + 3);
    const u = data[j + 8] - x,
      v = data[j + 9] - y,
      w = data[j + 10] - z;
    const a = data[j + 16] - x,
      b = data[j + 17] - y,
      c = data[j + 18] - z;
    const area = Math.hypot(v * c - w * b, w * a - u * c, u * b - v * a) / 2;
    if (data[j + 5]) {
      if (data[j + 6] === 1) wall += area;
    } else if (y === 1) {
      top += area;
    } else low += area;
  }
  return { top, wall, low };
}

test('三维山体 · 四向圆弧的实心顶、下层补面和弯曲崖壁闭合，斜边只切去八分之一格', () => {
  for (const n of directions.keys()) {
    const cells = [
      [380, 249, 0],
      [380, 251, 0],
      [379, 250, 0],
      [381, 250, 0],
    ];
    for (const round of [true, false]) {
      const m = meshFor([...cells, [380, 250, 1, (round ? 5 : 1) + n]]);
      const { top, wall, low } = areas(m.meshBlock(m.blockId(380, 250)));
      assert.ok(Math.abs(top - (round ? 0.75 + Math.PI / 16 : 0.875)) < 0.002);
      assert.ok(Math.abs(top + low - 5) < 1e-5);
      assert.ok(Math.abs(wall - (3 + (round ? Math.PI / 4 : Math.SQRT2 / 2))) < 0.002);
    }
  }
});

test('内角的补面在对角低格，2D 高度、轮廓、缩略图和组件可区分直角、圆弧、斜边', (t) => {
  const prior = globalThis.Path2D;
  globalThis.Path2D = Path2D;
  t.after(() => {
    globalThis.Path2D = prior;
  });
  const p = fresh();
  p.h[i] = p.h[idx(381, 250)] = p.h[idx(380, 251)] = 1;
  p.h[idx(381, 251)] = 8;
  const size = 160,
    canvas = createCanvas(size * 2, size * 2),
    ctx = canvas.getContext('2d');
  const red = (x, y) => ctx.getImageData(x, y, 1, 1).data[0];
  const X = (x) => (x - 380) * size,
    Y = (z) => (251 - z) * size;
  const samples = () => [red(168, 152), red(188, 132), red(230, 90)];
  for (const [cut, expected] of [
    [0, [0, 0, 0]],
    [6, [1, 0, 0]],
    [2, [1, 1, 0]],
  ]) {
    p.notch[i] = cut;
    ctx.fillStyle = levels[0];
    ctx.fillRect(0, 0, 320, 320);
    drawTerrain(ctx, p, island, false, 1, size, X, Y, [380, 381, 250, 251]);
    assert.deepEqual(
      samples(),
      expected.map((h) => (h ? 209 : 243)),
    );
    ctx.save();
    ctx.scale(size, size);
    ctx.translate(321 - 380, 251 - 310);
    drawOverview(ctx, island, p, 1);
    ctx.restore();
    assert.deepEqual(
      samples(),
      expected.map((h) => (h ? 209 : 243)),
    );
    const part = capturePart(p, { x: 380, z: 251, w: 2, d: 2 }, '凹口');
    partThumbnail(canvas, part, 0);
    assert.deepEqual(
      samples(),
      expected.map((h) => (h ? 186 : 215)),
    );
    const path = reliefPath(ctx, p, island.shapes, false, size, X, Y, [380, 381, 250, 251]);
    ctx.clearRect(0, 0, 320, 320);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.stroke(path);
    assert.equal(!!red(160, 131), !cut);
    assert.equal(!!red(191, 160), !cut);
    assert.ok(red(160, 42));
    if (cut === 2) assert.ok(red(200, 120));
  }
});

test('实机阶梯山脊 · 三个斜外角和两个独立内角跨网格批次拼接，不留内部墙面', () => {
  for (const [x0, z0] of [
    [380, 249],
    [391, 252],
  ]) {
    for (const [left, right] of [
      [0, 0],
      [6, 2],
      [2, 2],
    ]) {
      const cells = [];
      for (let j = -1; j <= 4; j++)
        for (let k = -1; k <= 4; k++) {
          const h = +(j >= 0 && k >= 0 && j < 4 && k < 4 && k <= j + 1);
          const cut = h && k === j + 1 ? 2 : 0;
          const notch = j === k && j === 1 ? left : j === k && j === 2 ? right : 0;
          cells.push([x0 + k, z0 - j, h, cut, notch]);
        }
      const mesh = meshFor(cells);
      const blocks = new Set(cells.map(([x, z]) => mesh.blockId(x, z)));
      let total = 0,
        summit = 0,
        length = 0;
      for (const block of blocks) {
        const { top, wall, low } = areas(mesh.meshBlock(block));
        total += top + low;
        summit += top;
        length += wall;
      }
      const fill = (cut) => (cut === 6 ? 0.25 - Math.PI / 16 : cut ? 0.125 : 0);
      const shrink = (cut) => (cut === 6 ? 1 - Math.PI / 4 : cut ? 1 - Math.SQRT1_2 : 0);
      assert.ok(Math.abs(total - 36) < 1e-5);
      assert.ok(Math.abs(summit - (13 - 3 / 8 + fill(left) + fill(right))) < 0.002);
      assert.ok(Math.abs(length - (16 - 3 * shrink(2) - shrink(left) - shrink(right))) < 0.002);
    }
  }
});

test('四向圆弧与相邻崖壁、地面的接缝使用一致的明暗值', () => {
  for (let k = 5; k <= 8; k++) {
    const cells = [];
    for (let x = 379; x <= 381; x++)
      for (let z = 249; z <= 251; z++)
        cells.push([x, z, +(x === 380 && z === 250), x === 380 && z === 250 ? k : 0]);
    const m = meshFor(cells);
    const data = m.meshBlock(m.blockId(380, 250));
    const vertexLight = new Map();
    for (let j = 0; j < data.length; j += 8) {
      const [x, y, z, light, , side] = data.subarray(j, j + 6);
      const key = [x, y, z, !!side].join('/');
      if (vertexLight.has(key))
        assert.equal(light, vertexLight.get(key), '角 ' + k + ' 顶点 ' + key);
      else vertexLight.set(key, light);
    }
  }
});

test('连续圆弧山体 · 同一网格批次内密集修边不能截断末尾的地形', () => {
  const cells = [];
  for (let x = 369; x < 393; x++)
    for (let z = 228; z < 252; z++) cells.push([x, z, (x + z) % 2, ridgeCode([5, 6, 7, 8])]);
  const m = meshFor(cells),
    key = m.blockId(380, 250);
  for (let pass = 0; pass < 2; pass++) {
    const { top, low } = areas(m.meshBlock(key));
    assert.ok(Math.abs(top - (288 * Math.PI) / 4) < 0.6);
    assert.ok(Math.abs(top + low - 576) < 0.001);
  }
});

test('81 种山角组合的顶面与补面拼满整格，崖壁长度与轮廓相符', () => {
  for (let code = 0; code < 81; code++) {
    const cuts = ridgeCuts(code);
    assert.equal(ridgeCode(cuts), code);
    const m = meshFor([
      [380, 249, 0],
      [380, 251, 0],
      [379, 250, 0],
      [381, 250, 0],
      [380, 250, 1, code],
    ]);
    const { top, low, wall } = areas(m.meshBlock(m.blockId(380, 250)));
    const arcs = cuts.filter(isArc).length,
      straight = cuts.length - arcs;
    const face = 1 - straight / 8 - arcs * (0.25 - Math.PI / 16);
    const perimeter = 4 - cuts.length + straight * Math.SQRT1_2 + (arcs * Math.PI) / 4;
    assert.ok(Math.abs(top - face) < 0.002, '顶面 ' + code);
    assert.ok(Math.abs(top + low - 5) < 1e-5, '补面 ' + code);
    assert.ok(Math.abs(wall - perimeter) < 0.002, '崖壁 ' + code);
  }
});

test('低地四周的 81 种内角组合彼此独立，四面墙和补面没有重叠或空隙', () => {
  for (let code = 0; code < 81; code++) {
    const cuts = ridgeCuts(code);
    const cells = [];
    for (let x = -2; x <= 2; x++)
      for (let z = -2; z <= 2; z++) {
        const h = +(Math.max(Math.abs(x), Math.abs(z)) === 1);
        const owner = cuts.find((c) => corners[c][0] === x && corners[c][1] === z);
        const notch = owner && ((cornerDirection(owner) + 1) % 4) + 1 + (isArc(owner) ? 4 : 0);
        cells.push([380 + x, 244 + z, h, 0, notch]);
      }
    const mesh = meshFor(cells);
    const { top, low, wall } = areas(mesh.meshBlock(mesh.blockId(380, 244)));
    const arcs = cuts.filter(isArc).length,
      straight = cuts.length - arcs;
    const face = 8 + straight / 8 + arcs * (0.25 - Math.PI / 16);
    const perimeter = 16 - cuts.length + straight * Math.SQRT1_2 + (arcs * Math.PI) / 4;
    assert.ok(Math.abs(top - face) < 0.002, '顶面 ' + code);
    assert.ok(Math.abs(top + low - 25) < 1e-5, '补面 ' + code);
    assert.ok(Math.abs(wall - perimeter) < 0.002, '崖壁 ' + code);
  }
});

test('平面山体和组件图中的圆形、菱形与混合切角符合拾取轮廓', () => {
  const p = fresh(),
    size = 120,
    part = blankPart('单格山体', 1, 1);
  const canvas = createCanvas(size, size),
    ctx = canvas.getContext('2d');
  p.h[i] = part.terrain[0] = 1;
  for (const cuts of [
    [5, 6, 7, 8],
    [1, 2, 3, 4],
    [1, 6, 4],
    [7, 8],
  ]) {
    const code = ridgeCode(cuts);
    p.ridge[i] = part.terrain[1] = code;
    for (const thumbnail of [false, true]) {
      if (thumbnail) partThumbnail(canvas, part, 0);
      else {
        ctx.fillStyle = levels[1];
        ctx.fillRect(0, 0, size, size);
        drawTerrain(ctx, p, island, false, 1, size, origin, origin, bounds);
      }
      const red = (x, y) => ctx.getImageData(x, y, 1, 1).data[0];
      for (const [dx, dz] of [
        [-1, 1],
        [1, 1],
        [1, -1],
        [-1, -1],
      ])
        for (const d of [0.15, 0.3, 0.42]) {
          const low = ridgeCutAway(code, d * dx, d * dz);
          const expected = thumbnail ? (low ? 215 : 186) : low ? 243 : 209;
          assert.equal(red((0.5 + d * dx) * size, (0.5 - d * dz) * size), expected);
        }
    }
  }
});
