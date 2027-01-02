import { test } from 'node:test';
import assert from 'node:assert/strict';
import { idx, N, heightSource } from '../src/core/island.js';
import { sampleSupports, resolveSupports } from '../src/core/cache/supports.js';
import { crossings } from '../src/core/cache/survey.js';
import { plantSurvey } from '../src/core/cache/vegetation.js';
import { trimSurvey } from '../src/core/cache/trims.js';
import { windowScan, SurveyLimit, unit } from '../src/core/cache/lattice.js';
import { flowerBeds } from '../src/core/cache/patterns.js';
import { ledges } from './fixtures/ledges.js';

test('V3 支撑点按真实边连片，合并跨块重复顶点，不合并点接触和高度不同的重叠面', () => {
  const vertices = [],
    triangles = [];
  function square(x, z, h) {
    const i = vertices.length;
    for (const [u, v] of [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
    ])
      vertices.push([(x + u - 416) * 0.6, h * 0.6, (z + v - 207) * 0.6]);
    triangles.push([i, i + 1, i + 2], [i, i + 2, i + 3]);
  }
  square(400, 221, 0);
  square(402, 221, 0);
  square(404, 223, 0);
  square(400, 223, 5);
  const { regions, levels } = sampleSupports(vertices, triangles);
  const first = regions[idx(400, 221)];
  assert.ok(first);
  assert.equal(regions[idx(404, 222)], first);
  assert.notEqual(regions[idx(405, 224)], first);
  assert.notEqual(regions[idx(401, 223)], first);
  assert.equal(levels[idx(401, 223)], 5);
  assert.equal(levels[idx(401, 222)], 0);
  assert.equal(regions[idx(399, 222)], 0);
  assert.equal(sampleSupports([], new Array(100001)), null);
  assert.equal(sampleSupports(new Array(200001), []), null);
});

test('同层的共线接缝能接通长短边，不能独立提供高度或连通其他楼层', () => {
  const verts = [
    [0, 0, 0],
    [1.2, 0.025, 0],
    [2.4, 0, 0],
    [0, 0, 1.2],
    [0, 0, -1.2],
  ];
  const faces = [
      [0, 2, 3],
      [0, 1, 4],
    ],
    seam = [0, 1, 2];
  function connected(v, f) {
    const { regions } = sampleSupports(v, f);
    const top = regions[idx(417, 208)],
      bottom = regions[idx(416, 206)];
    assert.ok(top && bottom);
    return top === bottom;
  }
  assert.equal(connected(verts, faces), false);
  assert.equal(connected(verts, [...faces, seam]), true);
  assert.equal(connected(verts, [seam, ...faces]), true);
  assert.ok(sampleSupports(verts, [seam]).regions.every((r) => !r));
  const stepped = structuredClone(verts);
  stepped[1][1] = 0.6;
  assert.equal(connected(stepped, [...faces, seam]), false);
});

test('原始角点优先，干地取本层，水面加一，未覆盖、无样本、混合、铺装和越界高度不硬判', () => {
  const shapes = new Uint8Array(3 * N),
    sources = new Uint8Array(N);
  const regions = [],
    levels = [],
    inland = [];
  const add = (region, material, level, known = false) => {
    const i = regions.length;
    regions.push(region);
    levels.push(level);
    inland.push(i);
    sources[i] = known ? heightSource.corner : heightSource.navigation;
    shapes.set([3, material, 2], 3 * i);
  };
  add(1, 0, 1, true);
  add(1, 0, 0);
  add(2, 3, 1, true);
  add(2, 0, 5);
  add(2, 0, 7);
  add(2, 1, 1);
  add(3, 0, 1, true);
  add(3, 3, 2, true);
  add(3, 0, 1);
  add(4, 0, 2);
  add(0, 0, 2);
  add(1, 0, -1);
  resolveSupports({ shapes, sources, inland }, { regions, levels });
  const rows = inland.map((i) => [sources[i], shapes[3 * i + 1], shapes[3 * i + 2]]);
  const { corner, land, water, ambiguous, uncovered } = heightSource;
  assert.deepEqual(rows, [
    [corner, 0, 2],
    [land, 0, 0],
    [corner, 3, 2],
    [water, 3, 6],
    [ambiguous, 0, 2],
    [ambiguous, 1, 2],
    [corner, 0, 2],
    [corner, 3, 2],
    [ambiguous, 0, 2],
    [ambiguous, 0, 2],
    [uncovered, 0, 2],
    [ambiguous, 0, 2],
  ]);
});

function crossing(vertical = false) {
  const cells = new Array(N);
  const cell = (a, b, h, marks = 0) => {
    const x = 400 + (vertical ? b : a),
      z = 212 + (vertical ? a : b);
    return (cells[idx(x, z)] = { x, z, y: h * 0.6, marks });
  };
  cell(0, 0, 2, 4);
  cell(3, 0, 2, 4);
  cell(1, 0, 2);
  cell(2, 0, 2);
  cell(1, 1, 1);
  cell(2, 1, 1);
  cell(1, -1, 0);
  return { cells, cell };
}

test('桥位要求两岸、连续等高和至少一对两侧落差，区段不含桥头', () => {
  const { cells, cell } = crossing();
  assert.deepEqual(crossings(cells), [
    { kind: 'bridge', x: 401.5, z: 212, axis: 'x', span: 2, level: 3 },
  ]);
  assert.deepEqual(crossings(crossing(true).cells), [
    { kind: 'bridge', x: 400, z: 213.5, axis: 'z', span: 2, level: 3 },
  ]);
  cell(2, 1, 2);
  assert.deepEqual(crossings(cells), []);
  cell(2, 1, 1);
  delete cells[idx(401, 211)];
  assert.deepEqual(crossings(cells), []);
  cell(1, -1, 0);
  cell(3, 0, 2, 0);
  assert.deepEqual(crossings(cells), []);
  cell(3, 0, 1, 4);
  assert.deepEqual(crossings(cells), []);
});

const cx = 403,
  cz = 226;
const local = (x, z, y = 1.2) => [cx * unit + x, cz * unit + z, y];
const surround = () => {
  const cells = new Array(N);
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ])
    cells[idx(cx + dx, cz + dz)] = { y: 1.2 };
  return cells;
};
const octagon = (r, a) =>
  [
    [a, r],
    [-a, r],
    [-r, a],
    [-r, -a],
    [-a, -r],
    [a, -r],
    [r, -a],
    [r, a],
  ].map(([x, z]) => local(x, z));

function hole(cells, first, second) {
  const survey = plantSurvey(cells);
  survey.outlines(first);
  survey.outlines(second);
  return survey.results();
}

test('闭合树位必须两面一一对应、中心不可走、四侧同高。石头和矩形家具只留线索', () => {
  const cells = surround(),
    a = octagon(9, 4),
    b = octagon(10, 4);
  const tree = { kind: 'tree', x: cx, z: cz, level: 3 };
  assert.deepEqual(hole(cells, [a], [b]), { plants: [tree], obstacles: [] });
  assert.equal(hole(cells, [a], [b, b]).plants.length, 0);
  assert.equal(hole(cells, [a], []).plants.length, 0);
  const stone = hole(cells, [octagon(9, 7)], [octagon(10, 7)]);
  assert.equal(stone.plants.length, 0);
  assert.equal(stone.obstacles[0].hint, 'stone');
  const bench = hole(
    cells,
    [octagon(16, 8).map(([x, z]) => [x, cz * unit + (z - cz * unit) / 2])],
    [octagon(17, 8).map(([x, z]) => [x, cz * unit + ((z - cz * unit) * 9) / 17])],
  );
  assert.equal(bench.plants.length, 0);
  assert.equal(bench.obstacles[0].w, 32);
  assert.equal(bench.obstacles[0].hint, '');
  cells[idx(cx, cz)] = { y: 1.2 };
  assert.equal(hole(cells, [a], [b]).plants.length, 0);
  delete cells[idx(cx, cz)];
  cells[idx(cx + 1, cz)].y = 0.6;
  assert.equal(hole(cells, [a], [b]).plants.length, 0);
});

function arc(degrees, { closed = false, sides = 2 } = {}) {
  const cells = surround();
  delete cells[idx(cx + 1, cz)];
  const survey = plantSurvey(cells),
    scan = windowScan();
  for (let side = 0; side < 2; side++) {
    const point = (d) =>
      local((9 + side) * Math.cos((d * Math.PI) / 180), (9 + side) * Math.sin((d * Math.PI) / 180));
    if (side < sides)
      for (let d = 0; d < degrees; d += 10) survey.segment(side, point(d), point(d + 10), scan);
    survey.outlines(closed ? [octagon(9 + side, 7)] : []);
  }
  return survey.results().plants;
}

test('靠崖树位需要双面连续长弧，短弧、单面轮廓和已排除的闭环不能补成树', () => {
  assert.deepEqual(arc(270), [{ kind: 'arc', x: cx, z: cz, level: 3, angle: 270 }]);
  assert.deepEqual(arc(230), []);
  assert.deepEqual(arc(270, { sides: 1 }), []);
  assert.deepEqual(arc(270, { closed: true }), []);
});

test('低矮植物要求两面均覆盖格心、超过半格且层高一致，允许接缝、部分覆盖并单列农田', () => {
  const square = (l, r, y) => [local(l, -6, y), local(r, -6, y), local(r, 6, y), local(l, 6, y)];
  const marks = (a, b, farm = false) => {
    const cells = surround();
    cells[idx(cx, cz)] = { marks: farm ? 32 : 0, y: 1.2 };
    const v = plantSurvey(cells),
      scan = windowScan();
    for (const [side, list] of [a, b].entries()) {
      for (const poly of list) v.polygon(side, poly, scan);
      v.outlines([]);
    }
    return v.results().plants;
  };
  const l = square(-6, 0),
    r = square(0, 6),
    full = square(-6, 6);
  const low = { kind: 'low', x: cx, z: cz, level: 3, partial: false };
  assert.deepEqual(marks([l, r], [full]), [low]);
  assert.deepEqual(marks([full], [square(-4, 6)]), [{ ...low, partial: true }]);
  assert.deepEqual(marks([full], [full], true), [{ ...low, kind: 'farm' }]);
  assert.deepEqual(marks([full], [square(-6, 6, 1.8)]), []);
  const split = [square(-6, 0, 0.6), square(0, 6, 1.8)];
  assert.deepEqual(marks(split, split), [], '不能将高差两层的接缝平均为中间层');
  assert.deepEqual(marks([full], [l]), []);
  assert.deepEqual(marks([full], [square(-6, -1), square(1, 6)]), []);
  assert.deepEqual(marks([full, full], [full]), []);
  assert.deepEqual(marks([], [full]), []);
});

test('过度重叠的轮廓受工作量限制，防止异常输入反复扫描全岛', () => {
  const scan = windowScan();
  assert.throws(() => {
    for (let i = 0; i < 60; i++)
      scan(
        [
          [0, 0],
          [99999, 99999],
        ],
        0,
        false,
        () => {},
      );
  }, SurveyLimit);
});

// Remove local blocks and let only a distant block vote on water or land.
function sampledSupports(cells, votes) {
  const regions = new Uint16Array(N),
    levels = new Uint8Array(N);
  for (const floor of cells) {
    if (!floor) continue;
    for (const [j, h] of floor.heights.entries()) {
      const i = idx(floor.x + (j % 2), floor.z + (j >> 1) - 1);
      regions[i] = levels[i] = h;
    }
  }
  cells.fill(undefined);
  if (votes.length) {
    const x = cx + 12,
      z = cz + 12;
    cells[idx(x, z)] = { x, z, heights: [1, 1, 2, 2], flags: votes };
    for (const u of [x, x + 1]) {
      regions[idx(u, z - 1)] = 1;
      regions[idx(u, z)] = 2;
    }
  }
  return { regions, levels };
}

// A dry 90-degree ledge with two independently sampled diagonal profiles.
// Distances are measured in twelfths, with the terrain half-cell shift.
function cornerCase({
  dx = 1,
  dz = -1,
  bank = false,
  top = 0,
  foot = 5,
  second = foot + 0.5,
  plain = true,
  ends,
  supportVotes,
  notch = false,
  sharedVertex = false,
}) {
  const cells = new Array(N);
  for (const u of [-1, 0])
    for (const v of [-1, 0]) {
      const x = cx + u,
        z = cz + v + 1;
      const inside = [0, 1, 2, 3].map((j) => (u + (j % 2)) * dx <= 0 && (v + (j >> 1)) * dz <= 0);
      cells[idx(x, z)] = {
        x,
        z,
        heights: inside.map((on) => (bank || on !== notch ? 2 : 1)),
        flags: inside.map((on) => Number(bank && on)),
      };
    }
  const supports = supportVotes && sampledSupports(cells, supportVotes);
  const point = (a, b, h) => [(cx - 0.5) * unit + dx * a, (cz + 0.5) * unit + dz * b, h * 0.6];
  const survey = trimSurvey(cells, supports),
    scan = windowScan();
  for (const [side, l] of [foot, second].entries()) {
    const near = notch ? 1 : 2,
      far = notch ? 2 : 1;
    const a = point(-6, 2 * top + 6, near),
      b = point(2 * top + 6, -6, near);
    survey.segment(side, a, b, scan);
    if (side && sharedVertex) {
      const vertex = point(0, 0, near),
        west = point(-6, 0, near),
        south = point(0, -6, near);
      survey.polygon(side, 4, [vertex, west, point(-6, -6, near), south], scan);
      survey.polygon(side, 3, [vertex, west, a], scan);
      if (sharedVertex !== 'one') survey.polygon(side, 3, [vertex, south, b], scan);
    } else survey.polygon(side, 3, [point(-8, -8, near), b, a], scan);
    if (ends) {
      const end = ends[side],
        wall = 9 + side;
      const m = point(-12, wall, 1),
        n = point(end, wall, 1),
        o = point(end + 8, wall - 8, 1);
      survey.segment(side, m, n, scan);
      survey.segment(side, n, o, scan);
      survey.polygon(side, 3, [m, n, point(end, 20, 1), point(-12, 20, 1)], scan);
      survey.polygon(side, plain ? 3 : 4, [n, o, point(end + 8, 20, 1), point(end, 20, 1)], scan);
      continue;
    }
    const c = point(-6, 2 * l + 6, far),
      d = point(2 * l + 6, -6, far);
    survey.segment(side, c, d, scan);
    survey.polygon(side, plain ? 3 : 4, [c, d, point(24, 24, far)], scan);
  }
  return survey.results();
}
test('内角从低地反向测量，落笔标在对角高处，四向都需两张网格吻合', () => {
  for (const [n, [dx, dz]] of [
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1],
  ].entries()) {
    const read = (options = {}) =>
      cornerCase({ notch: true, dx, dz, ...options }).filter((p) => p.kind === 'notch');
    const [point] = read();
    const turn = ((n + 2) % 4) + 1;
    assert.deepEqual(
      [point?.x, point?.z, point?.turn, point?.corner, point?.level],
      [cx + dx, cz + dz, turn, turn, 3],
    );
    assert.equal(read({ supportVotes: [0, 0, 0, 0] })[0]?.sampled, true);
    for (const config of [
      { plain: false },
      { second: 8 },
      { top: 2, foot: 7 },
      { top: 3, foot: 8 },
      { supportVotes: [1, 0, 0, 0] },
    ])
      assert.deepEqual(read(config), []);
  }
});

test('剖面恰好经过特殊地面的顶点时，左右紧邻的普通平面都要连续', () => {
  for (const notch of [false, true]) {
    const read = (sharedVertex) =>
      cornerCase({ notch, sharedVertex }).find((p) => p.kind === (notch ? 'notch' : 'ridge'));
    assert.equal(read(true)?.corner, notch ? 1 : 3);
    assert.ok(!read('one')?.corner);
  }
});
test('山角剖面保留四种方向、直角与弧线，证据不齐不写修边，河岸只认斜切', () => {
  for (const [turn, [dx, dz]] of [
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1],
  ].entries()) {
    const [slash] = cornerCase({ dx, dz });
    assert.equal(slash.isolated, true);
    assert.deepEqual([slash.turn, slash.corner], [turn + 1, turn + 1]);
    assert.equal(cornerCase({ dx, dz, top: 3, foot: 7 })[0].corner, turn + 5);
    assert.equal(cornerCase({ dx, dz, top: 3, foot: 8 })[0].corner, 0);
    const [bank] = cornerCase({ dx, dz, bank: true });
    assert.equal(bank.kind, 'bank');
    assert.equal(bank.corner, turn + 1);
  }
  assert.equal(cornerCase({ foot: 5, second: 8 })[0].corner, null);
  assert.equal(cornerCase({ plain: false })[0].corner, null);
  assert.deepEqual(cornerCase({ bank: true, top: 3 }), []);
});

test('孤立的朝南山角用两面下沿端点补判。东西互换、北向和剖面矛盾分别核对', () => {
  for (const dx of [-1, 1]) {
    const turn = dx < 0 ? 4 : 3;
    const shape = (ends, params = {}) => cornerCase({ dx, top: 3, ends, ...params })[0].corner;
    assert.equal(shape([2, 2]), turn + 4);
    assert.equal(shape([3, 3]), turn);
    assert.equal(shape([2, 3]), null);
    assert.equal(shape([2, 2], { dz: 1 }), null);
    assert.equal(shape([2, 2], { plain: false }), null);
    assert.equal(shape([2, 2], { top: 0 }), null);
  }
});

test('缺地块时用同片区的干地支撑点补查山角，两张网格仍要吻合，不推断水岸', () => {
  const supportVotes = [0, 0, 0, 0];
  const sampled = (options) =>
    cornerCase({ supportVotes, ...options }).filter((p) => p.x === cx && p.z === cz);
  for (const dx of [-1, 1])
    for (const dz of [-1, 1]) {
      const [s] = sampled({ dx, dz });
      assert.equal(s.sampled, true);
      assert.equal(s.isolated, false);
      assert.equal(s.corner, s.turn);
      const [a] = sampled({ dx, dz, top: 3, foot: 7 });
      assert.equal(a.corner, a.turn + 4);
    }
  assert.equal(sampled({ second: 8 })[0].corner, null);
  assert.equal(sampled({ plain: false })[0].corner, null);
  assert.equal(sampled({ top: 3, ends: [2, 2] })[0].corner, null);
  assert.deepEqual(sampled({ supportVotes: [] }), []);
  assert.deepEqual(sampled({ supportVotes: [1, 1, 0, 0] }), []);
  assert.deepEqual(sampled({ supportVotes: [0, 0, 1, 0] }), []);
  assert.deepEqual(sampled({ bank: true }), []);
});

function ledgeCase(traces, options = {}) {
  const { dx = 1, dz = 1, neighbour = 0, partial = false, missing = false, depth = 6 } = options;
  const cells = new Array(N);
  for (let i = -2; i <= 1; i++)
    for (let j = -2; j <= 1; j++) {
      const x = cx + i,
        z = cz + j + 1;
      const heights = [0, 1, 2, 3].map((n) => {
        const u = (i + (n % 2)) * dx,
          v = (j + (n >> 1)) * dz;
        const next = (neighbour && u === 1 && v <= -1) || (missing && v === 1 && u <= -1);
        return (u <= 0 && v <= 0) || next ? 2 : 1;
      });
      cells[idx(x, z)] = { x, z, heights, flags: [0, 0, 0, 0] };
    }
  const supports = missing && sampledSupports(cells, [0, 0, 0, 0]);
  if (missing) {
    const { regions } = supports;
    regions[idx(cx + dx, cz + dz)] = 0;
    if (options.missingNext) regions[idx(cx + 2 * dx, cz)] = 0;
    if (options.split) regions[idx(cx + dx, cz)] = 3;
  }
  const survey = trimSurvey(cells, supports),
    scan = windowScan();
  for (const [side, [top, foot]] of traces.entries()) {
    // Extrude each short edge towards the inside of its walkable surface.
    const strip = (points, h, offset = 0, plain = true) => {
      const point = ([u, v], d = 0) => [
        (cx - 0.5) * unit + (u + offset + d) * dx,
        (cz + 0.5) * unit + (v - offset + d) * dz,
        h * 0.6,
      ];
      const d = h === 2 ? -6 : depth;
      for (let k = 1; k < points.length; k++) {
        const a = points[k - 1],
          b = points[k];
        survey.segment(side, point(a), point(b), scan);
        survey.polygon(side, plain ? 3 : 4, [point(a), point(b), point(b, d), point(a, d)], scan);
      }
    };
    strip(top, 2);
    strip(foot, 1, 0, !partial || !side);
    if (!neighbour) continue;
    for (const offset of missing ? [-unit, unit] : [unit]) {
      strip(
        [
          [-5, 5],
          [5, -5],
        ],
        2,
        offset,
      );
      const distance = neighbour + side;
      strip(
        [
          [0, distance],
          [distance, 0],
        ],
        1,
        offset,
      );
    }
  }
  return survey.results().find((p) => p.x === cx && p.z === cz);
}

test('连续山边两端的斜边由两张网格的山顶、山脚和两侧剖面共同确认', () => {
  for (const [dx, dz, turn] of [
    [-1, 1, 1],
    [1, 1, 2],
    [1, -1, 3],
    [-1, -1, 4],
  ]) {
    assert.equal(ledgeCase(ledges.rightPair, { dx, dz }).corner, turn);
    assert.equal(ledgeCase(ledges.leftEnd, { dx, dz }).corner, turn);
  }
  assert.equal(ledgeCase(ledges.rightPair, { partial: true }).corner, null);
  const gap = structuredClone(ledges.rightPair);
  gap[1][1].shift(); // The central reading survives, the left flank no longer does.
  assert.equal(ledgeCase(gap).corner, null);
});

test('连续山边中间和末端的小圆弧需要同层斜边作证，不能只靠中央读数', () => {
  for (const trace of [ledges.middleArc, ledges.endArc]) {
    assert.equal(ledgeCase(trace, { neighbour: 11 }).corner, 6);
    assert.equal(ledgeCase(trace, { neighbour: 11, dx: -1, dz: -1 }).corner, 8);
    assert.equal(ledgeCase(trace, { neighbour: 16 }).corner, null);
    assert.equal(ledgeCase(trace).corner, null);
    assert.equal(ledgeCase(trace, { neighbour: 11, partial: true }).corner, null);
  }
});

test('外侧格心被遮挡时，格内低地与两端实测斜边共同确认中间圆弧', () => {
  // The low surfaces extend into the diagonal tile, but stop short of its centre.
  const read = (opts = {}) =>
    ledgeCase(ledges.obstructedArc, { missing: true, neighbour: 11, depth: 4, ...opts });
  const point = read();
  assert.equal(point?.corner, 6);
  assert.equal(point.inset, true);
  assert.equal(point.sampled, true);
  assert.equal(read({ dx: -1 })?.corner, 5);
  for (const opts of [
    { depth: 2 },
    { neighbour: 16 },
    { partial: true },
    { split: true },
    { missingNext: true, depth: 6 },
  ])
    assert.equal(read(opts), undefined);
});

test('内角高处格心缺测，必须两侧外角实测为斜边且两张网格的山顶连续', () => {
  function trial({ shoulder = true, gap = false, split = false, short = false } = {}) {
    const cells = new Array(N);
    for (let u = -1; u <= 0; u++)
      for (let v = -1; v <= 0; v++) {
        const x = cx + u,
          z = cz + v + 1;
        const heights = [0, 1, 2, 3].map((j) => {
          const a = u + (j % 2),
            b = v + (j >> 1);
          return a >= 0 && b >= 0 && a + b > 0 ? 2 : 1;
        });
        cells[idx(x, z)] = { x, z, heights, flags: [0, 0, 0, 0] };
      }
    const supports = sampledSupports(cells, [0, 0, 0, 0]);
    supports.regions[idx(cx + 1, cz + 1)] = 0;
    if (split) supports.regions[idx(cx, cz + 1)] = 3;
    const survey = trimSurvey(cells, supports),
      scan = windowScan();
    for (const side of [0, 1]) {
      // Slice the ledge into strips parallel to its two outer corners.
      const point = (t, s, h) => [(cx - 0.5) * unit + t + s, (cz + 0.5) * unit + t - s, h * 0.6];
      function strip(h, start, end, outline = true) {
        const a = (t) => point(t, -13, h),
          b = (t) => point(t, shoulder ? 13 : 3, h);
        if (outline) survey.segment(side, a(start), b(start), scan);
        survey.polygon(side, 3, [a(start), b(start), b(end), a(end)], scan);
      }
      strip(1, 0, -6);
      strip(2, 6 + side / 2, 8);
      strip(2, gap && side ? 9 : 8, short ? 9.5 : 11, false);
    }
    return survey.results().find((p) => p.kind === 'notch');
  }
  const p = trial();
  assert.deepEqual([p?.x, p?.z, p?.corner, p?.sampled, p?.inset], [cx + 1, cz + 1, 4, true, true]);
  assert.equal(trial({ shoulder: false }), undefined);
  assert.equal(trial({ split: true }), undefined);
  assert.equal(trial({ short: true }), undefined);
  assert.equal(trial({ gap: true }), undefined);
});

test('山脚偏远时还需两张网格在同一条直边同时转折，横竖方向一致', () => {
  const traces = structuredClone(ledges.straightWall);
  assert.equal(ledgeCase(traces).corner, 2);
  const swap = traces.map((layers) => layers.map((line) => line.map(([x, z]) => [z, x])));
  assert.equal(ledgeCase(swap).corner, 2);
  traces[1][1][0][0] = -6;
  assert.equal(ledgeCase(traces).corner, null);
});

test('两直壁的转折之间须有连续斜边，端点相同的弯曲山脚不套用斜边判据', () => {
  const straight = ledges.pairedWalls;
  const mirror = straight.map((pair) => pair.map((line) => line.map(([x, z]) => [z, x])));
  for (const trace of [straight, mirror]) {
    assert.equal(ledgeCase(trace).corner, 2);
    assert.equal(ledgeCase(trace, { dx: -1 }).corner, 1);
    assert.equal(ledgeCase(trace, { partial: true }).corner, null);
  }
  const bent = structuredClone(straight);
  bent[0][1].splice(2, 0, [6, 8], [7, 7]);
  assert.equal(ledgeCase(bent).corner, null);
  bent[1][1].splice(2, 0, [6, 9], [7, 8], [8, 7]);
  assert.equal(ledgeCase(bent).corner, 6);
  const short = structuredClone(straight);
  short[1][1].at(-1)[1] = -5;
  assert.equal(ledgeCase(short).corner, null);
});

test('待核山角区分临水、落差过大、低地不齐和寻路面缺失', () => {
  function reason(heights, flags = [0, 0, 0, 0]) {
    const cells = new Array(N);
    const x = cx,
      z = cz + 1;
    cells[idx(x, z)] = { x, z, heights, flags };
    const [p] = trimSurvey(cells).results();
    assert.equal(p.corner, null);
    return p.reason;
  }
  assert.match(reason([3, 2, 2, 2], [0, 1, 0, 0]), /水/);
  assert.match(reason([3, 1, 1, 1]), /多层|超过一层/);
  assert.match(reason([3, 2, 1, 1]), /不齐|不一致/);
  assert.match(reason([3, 2, 2, 2]), /山顶|山脚/);
  assert.match(cornerCase({ foot: 5, second: 8 })[0].reason, /形状|区分/);
});

test('花田需至少四块同尺寸围合地，逐块排除自己投票，区分缺株、额外标记和常规格', () => {
  const shapes = new Uint8Array(3 * N),
    marks = new Set();
  function plot(x) {
    for (let u = -1; u <= 6; u++)
      for (let v = -1; v <= 6; v++) {
        const i = idx(x + u, 225 - v);
        const inner = u >= 0 && v >= 0 && u < 6 && v < 6;
        shapes[3 * i] = 3;
        shapes[3 * i + 1] = inner ? 0 : 4;
        if (inner && (u % 3 === 0 || u % 3 === 2 || v % 2 === 0)) marks.add(i);
      }
  }
  for (const x of [366, 375, 384]) plot(x);
  assert.deepEqual(flowerBeds(shapes, marks), []);
  plot(393);
  const extra = idx(367, 224),
    missing = idx(393, 225);
  marks.add(extra);
  marks.delete(missing);
  const beds = flowerBeds(shapes, marks);
  assert.equal(beds.length, 4);
  assert.deepEqual(
    beds.flatMap((b) => b.extra),
    [extra],
  );
  assert.deepEqual(
    beds.flatMap((b) => b.missing),
    [missing],
  );
  assert.equal(beds.flatMap((b) => b.flowers).length, 119);
  assert.deepEqual(
    beds.map((b) => [b.a, b.b]),
    Array(4).fill([3, 2]),
  );
  shapes[3 * idx(393, 226) + 1] = 0;
  assert.deepEqual(flowerBeds(shapes, marks), []);
});

test('并排桥逐列保留独立桥位，不能把无桥头的同高岸、断桥或缺测当成邻桥', () => {
  for (const vertical of [false, true])
    for (const count of [2, 3]) {
      const { cells, cell } = crossing(vertical);
      for (let lane = 1; lane < count; lane++) {
        for (let a = 0; a <= 3; a++) cell(a, lane, 2, a === 0 || a === 3 ? 4 : 0);
      }
      for (const a of [1, 2]) cell(a, count, 0);
      const found = crossings(cells);
      assert.equal(found.length, count);
      assert.deepEqual(
        found.map((p) => (vertical ? p.x : p.z)).sort((a, b) => a - b),
        Array.from({ length: count }, (_, n) => (vertical ? 400 : 212) + n),
      );
      for (const p of found)
        assert.deepEqual([p.axis, p.span, p.level], [vertical ? 'z' : 'x', 2, 3]);
      cell(3, 1, 2);
      assert.deepEqual(crossings(cells), []);
      cell(3, 1, 2, 4);
      cell(2, 1, 3);
      assert.deepEqual(crossings(cells), []);
      cell(2, 1, 2);
      cell(1, count, NaN);
      assert.deepEqual(crossings(cells), []);
    }
});

test('一条抬高的通行线来自一座宽桥，保留岸高、跨距和独立的单桥、并排双桥', () => {
  for (const vertical of [false, true]) {
    const { cells, cell } = crossing(vertical);
    cells.fill(undefined);
    const high = [0.4, 0.64, 0.63, 0.62, 0.61, 0.35];
    const trace = (lane, raised = false) => {
      for (const [i, v] of high.entries())
        cell(i, lane, 2 + (raised ? v : 0.04), i === 0 || i === 5 ? 4 : 0);
      cell(-1, lane, 2.03);
    };
    trace(0, true);
    trace(4);
    trace(7);
    trace(8);
    for (const lane of [-2, 2, 3, 5, 6, 9]) for (let i = 1; i < 5; i++) cell(i, lane, 1.02);
    const found = crossings(cells);
    assert.equal(found.length, 4);
    assert.deepEqual(found.map((p) => (vertical ? p.x - 400 : p.z - 212)).sort(), [0, 4, 7, 8]);
    const elevated = found.filter((p) => p.raised);
    assert.deepEqual(elevated, [
      {
        kind: 'bridge',
        x: vertical ? 400 : 402.5,
        z: vertical ? 214.5 : 212,
        axis: vertical ? 'z' : 'x',
        span: 4,
        level: 3,
        raised: true,
      },
    ]);
    for (const [i, t, h, marks] of [
      [1, 0, 3, 0],
      [2, 0, NaN, 0],
      [3, 0, 2, 0],
      [5, 0, 2.4, 0],
      [5, 0, 3, 4],
      [2, 1, 2, 0],
      [1, -2, 2, 0],
    ]) {
      const point = cell(i, t, h, marks);
      assert.ok(!crossings(cells).some((p) => p.raised), [vertical, i, t, h]);
      if (t === 1) delete cells[idx(point.x, point.z)];
      if (t === -2) cell(i, t, 1.02);
      trace(0, true);
    }
  }
});
test('抬高通行线要求两端接岸、外侧有落差，能识别四至七格的桥，拒绝抬高整层的高台', () => {
  for (const length of [4, 5, 6, 7]) {
    const { cells, cell } = crossing();
    cells.fill(undefined);
    for (let i = 0; i < length; i++) {
      const end = i === 0 || i === length - 1;
      cell(i, 0, end ? 1.32 : 1.55, end ? 4 : 0);
      if (!end) for (const lane of [-2, 2]) cell(i, lane, 0);
    }
    cell(length, 0, 1);
    assert.equal(crossings(cells)[0]?.span, length - 2);
    cell(length, 0, 1.9);
    assert.equal(crossings(cells).length, 0);
    cell(length, 0, 1);
    for (let i = 1; i < length - 1; i++) cell(i, 0, 2);
    assert.equal(crossings(cells).length, 0);
  }
});
