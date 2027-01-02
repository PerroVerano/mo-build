import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'csv-parse/sync';
import { fieldSurfaces, fieldWaterCells, terrainSnapshot } from '../scripts/terrain.js';
import { inspectionGroups, terrainReports } from '../scripts/terrain-report.js';
import {
  createIsland,
  fresh,
  idx,
  civicFloors,
  heightSource,
  heightMarker,
  heightSourceNames,
} from '../src/core/island.js';
import {
  referenceFloor,
  referenceNames,
  referenceRoads,
  surfaces,
} from '../src/core/construction.js';
import { reviewSites } from '../src/core/review.js';
import { supportBounds } from '../src/core/grid.js';
import { floorProblem, inspectPlan, firstConflict, nearShore } from '../src/core/rules.js';
import { createAgent } from '../src/core/agent.js';
import { validLots, createProject, readProject, writeProject } from '../src/core/project.js';

const { shapes, sources, survey } = terrainSnapshot();
const island = createIsland(shapes, sources);
const height = (x, z) => shapes[idx(x, z) * 3 + 2];
const inland = (x, z) => shapes[idx(x, z) * 3] === 3 && !island.fixedAt(x, z);

test('V2 山崖四角独立还原，保留北边相邻区块的共享采样', () => {
  // (434,264) SW, SE, NW, NE. A maximum would erase the step at the SW corner.
  assert.deepEqual(
    [height(434, 263), height(435, 263), height(434, 264), height(435, 264)],
    [4, 5, 5, 5],
  );
  assert.equal(height(435, 264), 5);
  assert.equal(height(436, 265), 7);
  assert.equal(height(433, 264), 2);
});

test('四种实测铺装及农田四角都在内陆且同高，广场下的底图保留但不能覆盖固定区', () => {
  const page = fresh(),
    counts = {},
    protectedCounts = {};
  const survey = createIsland(shapes);
  survey.lots = [];
  const land = (x, z) => shapes[idx(x, z) * 3] === 3;
  for (let z = 133; z <= 299; z++)
    for (let x = 334; x <= 505; x++) {
      const kind = shapes[idx(x, z) * 3 + 1];
      if (![1, 4, 5, 6, 7].includes(kind)) continue;
      counts[kind] = (counts[kind] ?? 0) + 1;
      assert.equal(floorProblem(survey, page, true, x, z, land), '');
      const problem = floorProblem(island, page, true, x, z, inland);
      if (problem) {
        assert.match(problem, /固定用地/);
        protectedCounts[kind] = (protectedCounts[kind] ?? 0) + 1;
      }
    }
  assert.deepEqual(counts, { 1: 90, 4: 279, 5: 1636, 6: 729, 7: 1 });
  assert.deepEqual(protectedCounts, { 5: 3, 6: 19, 7: 1 });
});

test('实机铺装按地板编号区分，Agent 底稿和拾取保留固定区下方的旧路面', () => {
  const page = fresh(),
    api = createAgent(island);
  const task = api.context({ page: 'main', plan: page, ref: true }, 'inland').state;
  for (const [x, z, field, finish, name] of [
    [432, 264, 12, 8, '暖黄石砖路'],
    [489, 264, 35, 3, '花径砖路'],
    [417, 230, 37, 4, '朴素砖路'],
    [426, 209, 5, 1, '原始沙土路'],
  ]) {
    const kind = referenceFloor(page, shapes, idx(x, z));
    assert.deepEqual(referenceRoads[kind], { field8: field, finish });
    assert.equal(surfaces[finish][0], name);
    assert.ok(referenceNames[kind].includes(name));
    const at = ([a, b, w, d]) => x >= a && x < a + w && z >= b && z < b + d;
    assert.equal(task.referenceGround.find(at)[4], 'road');
    assert.equal(task.referencePaving.find(at)[4], name);
    page.h[idx(x + 1, z - 1)] = 8;
    assert.equal(referenceFloor(page, shapes, idx(x, z)), 0);
    page.h[idx(x + 1, z - 1)] = 0;
  }
  assert.equal(page.paving.some(Boolean), false);
});

test('广场实测四边按地形格锁定，20×27 地板对应 21×28 支撑并集', () => {
  assert.deepEqual(civicFloors, [
    [414, 206, 20, 20],
    [414, 226, 20, 7],
  ]);
  assert.deepEqual(island.lots, [
    [414, 205, 21, 21],
    [414, 225, 21, 8],
  ]);
  assert.equal(island.fixedCount(), 588);
  for (const [x, z, dx, dz] of [
    [414, 212, -1, 0],
    [414, 218, -1, 0],
    [414, 229, -1, 0],
    [434, 216, 1, 0],
    [434, 205, 0, -1],
    [434, 232, 1, 0],
    [416, 232, 0, 1],
    [424, 232, 0, 1],
  ]) {
    assert.ok(island.fixedAt(x, z));
    assert.ok(!island.fixedAt(x + dx, z + dz));
  }
});

test('南、东、西北三处海岸限制地形，不妨碍铺路或显式零层', () => {
  const page = fresh();
  const shore = [
    [452, 169],
    [490, 263],
    [490, 264],
    [489, 263],
    [353, 288],
    [354, 288],
  ];
  const inside = [
    [452, 170],
    [489, 264],
    [488, 263],
    [355, 288],
  ];
  for (const [x, z] of shore) assert.ok(nearShore(shapes, idx(x, z)));
  for (const [x, z] of inside) assert.ok(!nearShore(shapes, idx(x, z)));
  for (const [x, z] of [
    [451, 170],
    [489, 264],
    [353, 288],
    [354, 288],
  ]) {
    assert.equal(floorProblem(island, page, true, x, z, inland), '');
    page.ground[idx(x, z)] = 1;
  }
  for (const [x, z] of [
    [451, 169],
    [450, 170],
    [490, 264],
    [352, 288],
  ])
    assert.ok(floorProblem(island, page, true, x, z, inland));
  page.h[idx(452, 169)] = 8;
  assert.deepEqual(reviewSites(page, shapes, false), []);
  assert.deepEqual(inspectPlan(island, page, false), []);
  const old = fresh();
  old.h[idx(489, 263)] = 1;
  old.ground[idx(354, 288)] = 3;
  for (const ref of [true, false]) {
    const sites = inspectPlan(island, old, ref);
    assert.deepEqual(reviewSites(old, shapes, ref), []);
    assert.deepEqual(
      sites.map((s) => [s.x, s.z]),
      [
        [354, 288],
        [489, 263],
      ],
    );
    const next = structuredClone(old);
    next.ground[idx(354, 288)] = 0;
    assert.equal(firstConflict(sites, inspectPlan(island, next, ref)), undefined);
    next.h[idx(489, 263)]++;
    assert.match(firstConflict(sites, inspectPlan(island, next, ref)).message, /黄虚线/);
    next.h[idx(489, 263)] = 0;
    next.ground[idx(489, 263)] = 3;
    assert.match(firstConflict(sites, inspectPlan(island, next, ref)).message, /黄虚线/);
  }
});

test('东河两处五格水面，缺角点的三格靠同片区水面推算，不扩张到两岸', () => {
  const water = (x, z) => shapes[idx(x, z) * 3 + 1] === 3;
  for (let x = 450; x <= 454; x++) assert.ok(water(x, 218));
  assert.ok(!water(455, 218));
  assert.ok(!water(450, 225) && !water(456, 225));
  for (let x = 451; x <= 455; x++) {
    assert.ok(water(x, 225));
    assert.equal(height(x, 225), 1);
  }
  for (const x of [453, 454, 455]) {
    assert.ok(sources[idx(x, 225)] > 1);
  }
  const api = createAgent(island);
  const draft = { page: 'main', plan: fresh(), ref: true };
  const scope = [449, 218, 9, 8];
  const task = api.context(draft, scope).state;
  const at = (rects, x) =>
    rects.find(([a, b, w, d]) => x >= a && x < a + w && 225 >= b && 225 < b + d)?.[4];
  assert.deepEqual(
    [452, 453, 454, 455, 456].map((x) => at(task.referenceEstimate, x)),
    [undefined, '推算·水面', '推算·水面', '推算·水面', '推算·实机对照干地'],
  );
  assert.equal(at(task.referenceHeight, 455), 1);
  assert.equal(at(task.referenceGround, 455), 'water?');
  assert.equal(at(task.referenceHeight, 456), 2);
  assert.equal(at(task.referenceGround, 456), undefined);
  assert.deepEqual(task.ground, []);
  assert.deepEqual(task.height, []);
  const blank = api.context({ ...draft, ref: false }, scope).state;
  assert.ok(!blank.referenceEstimate && !blank.referencePaving);
});

test('区分原始角点参照、实机对照与无寻路面，追溯每个参考高度', () => {
  const pending = survey.filter((r) => heightMarker(r.source) === 2);
  const applied = survey.filter((r) => heightMarker(r.source) === 1);
  assert.equal(pending.length, 272);
  assert.equal(applied.length, 5070);
  assert.equal(applied.filter((r) => r.previousSource === heightSource.fill).length, 737);
  assert.equal(applied.filter((r) => r.level !== r.previous).length, 417);
  assert.equal(
    applied.filter((r) => r.level !== r.previous && r.previousSource === heightSource.fill).length,
    178,
  );
  assert.equal(applied.filter((r) => r.coverage === 3).length, 5023);
  assert.equal(applied.filter((r) => r.coverage === 1).length, 19);
  assert.equal(applied.filter((r) => r.coverage === 2).length, 2);
  assert.equal(applied.filter((r) => r.coverage === 0).length, 26);
  assert.equal(
    applied.filter((r) => r.level !== r.previous && [1, 2].includes(r.coverage)).length,
    0,
  );
  assert.equal(
    applied.filter((r) => r.source === heightSource.water && r.level === r.previous).length,
    4,
  );
  assert.equal(
    applied.filter((r) => r.source === heightSource.fieldWater && r.level === r.previous).length,
    12,
  );
  const seen = new Set();
  for (const { x, z, level, previous, source, anchors, navLevel } of survey) {
    const i = idx(x, z);
    assert.equal(shapes[3 * i], 3);
    assert.equal(seen.has(i), false);
    seen.add(i);
    assert.equal(height(x, z), level);
    assert.equal(sources[i], source);
    const water = [heightSource.water, heightSource.fieldWater, heightSource.cellWater].includes(
      source,
    );
    assert.equal(shapes[3 * i + 1] === 3, water);
    if (source === heightSource.cellWater) {
      assert.equal(anchors, 0);
      assert.equal(navLevel, undefined);
    } else if (heightMarker(source) === 1) {
      assert.equal(anchors > 0, source === heightSource.land || source === heightSource.water);
      assert.equal(level, navLevel + Number(water));
    } else {
      assert.equal(anchors, 0);
      assert.equal(level, previous);
      assert.equal(navLevel, undefined);
      assert.equal(source, heightSource.uncovered);
    }
  }
  assert.equal(seen.size, 5342);
});

test('22 处实机对照只覆盖两份寻路数据一致的 560 格，水面止于湖岸与支流边界', () => {
  const visits = parse(readFileSync(new URL('../data/terrain-field-v2.csv', import.meta.url)), {
    columns: true,
  });
  const observed = survey.filter((r) => r.region && !r.anchors);
  const groups = Object.groupBy(observed, (r) => r.region);
  assert.equal(observed.length, 560);
  assert.equal(observed.filter((r) => r.previous !== r.level).length, 198);
  assert.equal(visits.length, 22);
  assert.equal(Object.keys(groups).length, visits.length);
  // Reference dot spacing in the fixed construction camera, from low to high.
  const dx = [0, 22.25, 23.75, 25.3, 27.3, 29.5, 32.1, 35.3, 39];
  const dz = [0, 20, 21.25, 22.8, 24.45, 26.5, 28.8, 31.6, 35];
  for (const row of visits) {
    const group = groups[row.Region],
      level = +row.GameLevel;
    const wet = [58, 77].includes(+row.Region);
    assert.equal(row.Surface, wet ? 'water' : 'land');
    assert.equal(group.length, +row.Count);
    assert.ok(row.Landmark);
    assert.ok(group.some((r) => r.x === +row.FocusX && r.z === +row.FocusZ));
    if (wet) {
      assert.equal(row.DotX + row.DotZ, '');
      // A full tile on the known second-level river spans about 43.1 px.
      // Scale it by the independent dry-land measurements at both levels.
      assert.ok(Math.abs(+row.Pitch - (43.1 * dx[level]) / dx[2]) < 0.5);
    } else {
      assert.equal(row.Pitch, '');
      assert.ok(Math.abs(+row.DotX - dx[level]) < 0.8);
      assert.ok(Math.abs(+row.DotZ - dz[level]) < 0.8);
    }
    for (const r of group) {
      assert.equal(r.source, wet ? heightSource.fieldWater : heightSource.fieldLand);
      assert.equal(r.coverage, 3);
      assert.equal(r.level, level - 1);
      assert.equal(island.fixedAt(r.x, r.z), 0);
    }
  }
  assert.deepEqual(
    [58, 77].map((id) => groups[id].length),
    [126, 19],
  );
});

test('瀑布的 26 个实机水格逐个对应四组缺口，桥下两排同高，收窄处保留岸地', () => {
  const readings = parse(readFileSync(new URL('../data/terrain-water-v2.csv', import.meta.url)), {
    columns: true,
  });
  const groups = inspectionGroups(island, survey);
  const measured = survey.filter((r) => r.source === heightSource.cellWater);
  assert.equal(measured.length, 26);
  assert.equal(measured.filter((r) => r.level !== r.previous).length, 18);
  assert.equal(readings.length, measured.length);
  for (const { X, Z, Group, GameLevel, DotX, Landmark } of readings) {
    const i = idx(+X, +Z);
    const row = measured.find((r) => r.x === +X && r.z === +Z);
    assert.deepEqual(
      [row.region, row.coverage, row.anchors, row.navLevel],
      [undefined, 0, 0, undefined],
    );
    assert.equal(row.level, +GameLevel - 1);
    assert.equal(island.fixedAt(+X, +Z), 0);
    assert.equal(groups.get(i).number, +Group);
    assert.equal(groups.get(i).kind, '邻接水面');
    assert.ok(Landmark);
    const expected = [0, 22.25, 23.75, 25.3, 27.3, 29.5, 32.1, 35.3, 39][+GameLevel];
    assert.ok(Math.abs(+DotX - expected) < 0.5);
  }
  // Read across each bank as well as down the cascades. A minus sign denotes
  // dry land, positive levels are water. The dry tile at (461,228) is crucial.
  for (const [x, z, levels] of [
    [449, 231, [-6, 6, 6]],
    [450, 230, [-6, 6, 6, 6, -6]],
    [450, 229, [-6, 6, 6, 6, -6]],
    [450, 228, [-4, 4, 4, 4, -4]],
    [451, 227, [2, 2, 2]],
    [458, 230, [-6, 6, 6, 6, -6]],
    [458, 229, [-6, 6, 6, 6, -6]],
    [458, 228, [-6, 6, 6, -6]],
    [458, 227, [-5, 5, 5, 5, -5]],
    [459, 226, [4, 4, 4]],
    [455, 223, [2, 3, 4, 4]],
    [455, 222, [2, 3, 4, 4]],
    [455, 221, [2, -3, 4, 4]],
    [455, 220, [2, -3, -4, -4]],
  ]) {
    assert.deepEqual(
      levels.map((_, j) => (height(x + j, z) + 1) * (shapes[3 * idx(x + j, z) + 1] === 3 ? 1 : -1)),
      levels,
      x + ',' + z,
    );
  }
  const task = createAgent(island).context(
    { page: 'main', plan: fresh(), ref: true },
    [449, 220, 14, 13],
  ).state;
  for (const { x, z, level } of measured) {
    const at = (rects) =>
      rects.find(([a, b, w, d]) => a <= x && x < a + w && b <= z && z < b + d)?.[4];
    assert.equal(at(task.referenceHeight), level);
    assert.equal(at(task.referenceGround), 'water?');
    assert.equal(at(task.referenceEstimate), '推算·实机逐格水面');
  }
  assert.deepEqual(task.ground, []);
  assert.deepEqual(task.height, []);
});

test('瀑布旁 17 个 V2 地板中心与水面低侧吻合，错开一格会破坏对应关系', () => {
  // Local cross-check only. Never turn a floor centre into a terrain sample.
  // Skip the four bridge centres on Z 230, where V2 records the deck.
  const rows = parse(readFileSync(new URL('../data/岛屿层高-V2.csv', import.meta.url)), {
    columns: true,
    bom: true,
  });
  const floors = new Map(rows.map((r) => [idx(+r.X, +r.Z), r]));
  const controls = [
    [232, [450]],
    [231, [451, 452, 459, 460]],
    [229, [451, 452, 459]],
    [228, [451, 452, 459]],
    [227, [459, 460]],
    [223, [455, 456, 457]],
    [222, [457]],
  ].flatMap(([z, xs]) =>
    xs.map((x) => {
      const row = floors.get(idx(x, z));
      assert.ok(row.nav_Y);
      return { x, z, level: Math.round(+row.nav_Y / 0.6) + 1 };
    }),
  );
  const covered = new Set();
  function matches(dx, dz) {
    return controls.filter(({ x, z, level }) => {
      const [w, e, s, n] = supportBounds(x + dx, z + dz);
      const ids = [idx(w, n), idx(e, n), idx(w, s), idx(e, s)];
      if (!dx && !dz) for (const i of ids) covered.add(i);
      return (
        ids.every((i) => shapes[3 * i + 1] === 3) &&
        Math.min(...ids.map((i) => shapes[3 * i + 2])) === level
      );
    }).length;
  }
  assert.equal(matches(0, 0), 17);
  const outside = survey.filter(
    (r) => r.source === heightSource.cellWater && !covered.has(idx(r.x, r.z)),
  );
  assert.deepEqual(
    outside.map(({ x, z }) => [x, z]),
    [[461, 229]],
  );
  for (const dx of [-1, 0, 1])
    for (const dz of [-1, 0, 1]) if (dx || dz) assert.ok(matches(dx, dz) <= 9);
});

test('逐格补水拒绝重复、越界、固定地块、铺装和已有角点或寻路采样', () => {
  const row = { X: '450', Z: '231', GameLevel: '6' };
  const copy = createIsland(Buffer.from(shapes), sources.slice());
  const i = idx(450, 231);
  copy.shapes[3 * i + 1] = 0;
  copy.sources[i] = heightSource.fill;
  const nav = new Map();
  const check = (changes) => fieldWaterCells(copy, nav, [{ ...row, ...changes }]);
  assert.deepEqual(check(), new Map([[i, 5]]));
  assert.throws(() => fieldWaterCells(copy, nav, [row, row]), /重复/);
  assert.throws(() => check({ X: '644', Z: '232' }), /坐标/);
  assert.throws(() => check({ GameLevel: '0' }), /层高/);
  assert.throws(() => check({ GameLevel: '9' }), /层高/);
  assert.throws(() => check({ X: '424', Z: '229' }), /未占用/);
  nav.set(i, {});
  assert.throws(() => check(), /寻路面/);
  nav.clear();
  copy.sources[i] = heightSource.corner;
  assert.throws(() => check(), /角点/);
  copy.sources[i] = heightSource.navigation;
  copy.shapes[3 * i + 1] = 5;
  assert.throws(() => check(), /未占用/);
});

test('实机分类遇到片区错位、重复、缺少第二份采样或原始角点时拒绝套用', () => {
  const row = {
    Region: '77',
    FocusX: '459',
    FocusZ: '224',
    Surface: 'water',
    Count: '2',
    GameLevel: '4',
  };
  const region = { id: 77, anchors: 0 };
  const first = { region, level: 2, coverage: 3 },
    second = { ...first };
  const nav = new Map([
    [idx(459, 224), first],
    [idx(460, 224), second],
  ]);
  const check = (changes) => fieldSurfaces(nav, [{ ...row, ...changes }]);
  assert.equal(fieldSurfaces(nav, []).size, 0);
  assert.equal(check().get(77).source, heightSource.fieldWater);
  assert.equal(region.anchors, 0);
  assert.throws(() => check({ FocusZ: '223' }), /定位偏离/);
  assert.throws(() => check({ Count: '3' }), /格数变化/);
  assert.throws(() => check({ Surface: 'lake' }), /字段无效/);
  assert.throws(() => check({ Surface: 'land' }), /层高不符/);
  assert.throws(() => fieldSurfaces(nav, [row, row]), /重复/);
  second.level = 1;
  assert.throws(() => check(), /层高不符/);
  second.level = 2;
  second.coverage = 2;
  assert.throws(() => check(), /双快照/);
  second.coverage = 3;
  region.anchors = 1;
  assert.throws(() => check(), /原始角点/);
});

test('逐格待定与差异清单可重建，行数、坐标、游戏层高和默认固定区均与底图一致', () => {
  const reports = terrainReports(island, survey);
  for (const [name, content] of Object.entries(reports)) {
    assert.equal(readFileSync(new URL('../docs/' + name, import.meta.url), 'utf8'), content);
    const rows = parse(content, { columns: true, bom: true });
    const pending = name === 'V2-层高待定.csv';
    assert.equal(rows.length, pending ? 272 : 441);
    assert.equal(new Set(rows.map((row) => idx(+row.X, +row.Z))).size, rows.length);
    for (const r of rows) {
      const x = +r.X,
        z = +r.Z,
        source = sources[idx(x, z)];
      assert.equal(heightMarker(source), pending ? 2 : 1);
      assert.equal(r.待定原因 ?? r.校准来源, heightSourceNames[source]);
      assert.equal(Number(r.底图保留层 ?? r.校准层高), height(x, z) + 1);
      if (pending) assert.equal(r.默认固定用地, island.fixedAt(x, z) ? '是' : '否');
      else {
        assert.ok(+r.层差 || island.shapes[3 * idx(x, z) + 1] === 3);
        if (source === heightSource.cellWater) {
          assert.deepEqual([r.寻路片区, r.同片区原始角点数, r.采样覆盖], ['', '', '无寻路面']);
          assert.ok(!r.复核提示.includes('旧值与水陆候选均不符'));
        } else {
          assert.equal(r.采样覆盖, '两份一致');
          assert.equal(
            +r.同片区原始角点数 === 0,
            [heightSource.fieldLand, heightSource.fieldWater].includes(source),
          );
        }
      }
    }
    if (!pending) {
      assert.equal(rows.filter((r) => r.复核提示.includes('旧值与水陆候选均不符')).length, 37);
      assert.equal(rows.filter((r) => r.复核提示.includes('高差至少两层')).length, 58);
      assert.equal(rows.filter((r) => r.复核提示 === '仅补水面').length, 24);
    } else {
      const groups = Object.groupBy(rows, (r) => r.复核组);
      assert.equal(Object.keys(groups).length, 59);
      for (const id of [30, 31, 32, 40]) assert.ok(!groups[id]);
      for (const group of Object.values(groups)) {
        assert.ok(
          group.every((r) => +r.组内格数 === group.length && r.复核步骤 === group[0].复核步骤),
        );
      }
      for (const [kind, count] of [
        ['固定用地', 51],
        ['邻接水面', 0],
        ['多层交界', 18],
        ['周边同层', 203],
      ]) {
        const subset = rows.filter((r) => r.复核分类 === kind);
        assert.equal(subset.length, count);
        assert.ok(subset.every((r) => (r.默认固定用地 === '是') === (kind === '固定用地')));
      }
    }
  }
});

test('推算水面保留为参考，手绘地板仍按四个支撑格提示，指定高度可以逐格解除', () => {
  const plan = fresh();
  plan.ground[idx(453, 225)] = 1;
  assert.equal(floorProblem(island, plan, true, 453, 225, inland), '');
  const hasWaterNote = (ref) => reviewSites(plan, shapes, ref).some((s) => s.code === 'reference');
  assert.ok(hasWaterNote(true));
  assert.ok(!hasWaterNote(false));
  for (const [x, z] of [
    [453, 225],
    [454, 225],
    [453, 224],
    [454, 224],
  ]) {
    assert.ok(hasWaterNote(true));
    plan.h[idx(x, z)] = 1;
  }
  assert.ok(!hasWaterNote(true));
  assert.equal(shapes[idx(454, 225) * 3 + 1], 3);
});

test('保存过的固定用地原样重开，恢复默认仅影响当前项目', () => {
  const shared = createIsland(shapes, sources);
  const old = createProject(shared);
  old.lots = [
    [414, 208, 20, 20],
    [414, 228, 20, 7],
  ];
  const saved = writeProject(old);
  const copy = readProject(saved, shapes);
  assert.deepEqual(copy.lots, old.lots);
  shared.lots = copy.lots;
  assert.equal(shared.fixedCount(), 540);
  const next = createProject(shared);
  assert.deepEqual(next.lots, island.lots);
  assert.equal(shared.fixedCount(next.lots), 588);
  assert.equal(writeProject(copy), saved);
});

test('Agent 选区边缘也按全岛海岸拒绝越线地形，不影响铺路和修复', () => {
  const api = createAgent(island),
    state = { page: 'main', plan: fresh(), ref: false };
  state.plan.h[idx(490, 264)] = 1;
  const scope = [353, 287, 4, 3],
    proposal = api.context(state, scope).reply;
  for (const op of [{ height: 1 }, { ground: 'water' }]) {
    const ops = [
      { rect: [355, 288, 1, 1], height: 1 },
      { rect: [354, 288, 1, 1], ...op },
    ];
    assert.throws(() => api.check(state, { ...proposal, ops }, scope), /354.*288.*黄虚线/);
    assert.equal(state.plan.h[idx(355, 288)], 0);
  }
  const result = api.check(
    state,
    { ...proposal, ops: [{ rect: [353, 288, 2, 1], ground: 'road' }] },
    scope,
  );
  assert.equal(result.plan.ground[idx(353, 288)], 1);
  assert.equal(result.plan.ground[idx(354, 288)], 1);
  const single = [354, 288, 1, 1];
  const local = api.context(state, single).reply;
  assert.throws(
    () => api.check(state, { ...local, ops: [{ fill: true, height: 2 }] }, single),
    /黄虚线/,
  );
  assert.equal(state.plan.h[idx(354, 288)], 0);
  const inlandTask = api.context(state, 'inland').reply;
  assert.throws(
    () => api.check(state, { ...inlandTask, ops: [{ rect: [434, 205, 1, 1], height: 1 }] }),
    /固定/,
  );
  assert.throws(
    () => api.check(state, { ...inlandTask, ops: [{ rect: [413, 212, 1, 1], ground: 'road' }] }),
    /固定/,
  );
});

test('V2 西北水岸按实际采样保留缺口和岸角', () => {
  for (const x of [373, 392]) {
    assert.notEqual(shapes[3 * idx(x, 283) + 1], 3);
    assert.equal(shapes[3 * idx(x, 282) + 1], 3);
  }
  for (const x of [357, 408]) for (const z of [284, 233]) assert.equal(height(x, z), 1);
});

test('内陆框覆盖全部支撑，Agent 能在东、南边界铺路，固定区校准仍排除沙滩', () => {
  assert.deepEqual(island.bounds[1], [348, 490, 169, 290]);
  assert.deepEqual(island.bounds[2], [353, 487, 173, 288]);
  const api = createAgent(island),
    state = { page: 'main', plan: fresh(), ref: true };
  const { reply, state: task } = api.context(state, 'inland');
  assert.deepEqual(task.box, [348, 169, 143, 122]);
  const edge = [];
  for (let x = 348; x <= 489; x++)
    for (let z = 170; z <= 290; z++) {
      if (shapes[idx(x, z) * 3 + 1] === 5 && (x === 489 || z === 170)) edge.push([x, z]);
    }
  assert.ok(edge.some(([x]) => x === 489) && edge.some(([, z]) => z === 170));
  const ops = edge.map(([x, z]) => ({ rect: [x, z, 1, 1], ground: 'road' }));
  const result = api.check(state, { ...reply, ops }, 'inland');
  for (const [x, z] of edge) {
    assert.equal(result.plan.ground[idx(x, z)], 1);
    assert.ok(validLots([[x + 1, z - 1, 1, 1], island.lots[1]], shapes));
  }
  assert.equal(validLots([[352, 288, 1, 1], island.lots[1]], shapes), false);
});

test('相邻区块的直接采样优先于寻路与补面，未覆盖位置保留估算来源', () => {
  const at = (x, z) => [sources[idx(x, z)], height(x, z)];
  assert.deepEqual(at(432, 273), [1, 3]);
  assert.deepEqual(at(432, 283), [1, 0]);
  assert.deepEqual(at(433, 272), [4, 5]);
  assert.deepEqual(at(433, 275), [4, 2]);
  assert.deepEqual(at(473, 241), [4, 2]);
  assert.deepEqual(at(473, 243), [4, 2]);
  assert.deepEqual(at(456, 225), [10, 2]);
  assert.deepEqual(at(452, 238), [11, 5]);
  assert.deepEqual(at(459, 224), [11, 3]);
  assert.deepEqual(at(451, 230), [12, 5]);
  assert.deepEqual(at(458, 240), [9, 5]);
  assert.deepEqual(at(424, 229), [9, 1]);
  const counts = new Array(heightSourceNames.length).fill(0);
  sources.forEach((source, i) => {
    if (shapes[3 * i] === 3) counts[source]++;
  });
  assert.deepEqual(counts, [0, 11283, 0, 0, 4392, 92, 0, 0, 0, 272, 415, 145, 26, 0, 0]);
});

test('V2 全部临海格禁止新增山体与河流，整条环岛花径保留四角支撑', () => {
  const mountains = fresh(),
    rivers = fresh(),
    roads = fresh();
  const edge = [];
  for (let z = 290; z >= 169; z--)
    for (let x = 348; x <= 490; x++) {
      const i = idx(x, z);
      if (nearShore(shapes, i)) {
        edge.push([x, z]);
        mountains.h[i] = 1;
        rivers.ground[i] = 3;
      }
      if (shapes[3 * i + 1] !== 5 || floorProblem(island, roads, false, x, z, inland)) continue;
      roads.ground[i] = 1;
      roads.paving[i] = 3;
    }
  assert.equal(edge.length, 568);
  for (const plan of [mountains, rivers]) {
    assert.deepEqual(
      inspectPlan(island, plan, false)
        .filter((q) => q.code === 'shore')
        .map((q) => [q.x, q.z]),
      edge,
    );
  }
  assert.equal(roads.paving.filter(Boolean).length, 1633);
  for (const ref of [false, true]) assert.deepEqual(inspectPlan(island, roads, ref), []);
  const high = fresh();
  high.h[idx(355, 288)] = 4;
  const support = inspectPlan(island, high, false).find((q) => q.message.includes('354  Z 288'));
  assert.match(support.message, /内陆边界/);
  assert.equal(support.target, undefined);
});
