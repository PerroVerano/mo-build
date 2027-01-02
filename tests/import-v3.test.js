import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { plantedGameFiles } from './fixtures/game.js';
import { gardenFiles } from './fixtures/garden.js';
import { cacheTable } from '../src/core/cache/read.js';
import { importTerrain, interiorBytes, calibrateInterior } from '../src/core/terrain.js';
import { createIsland, idx, fresh, heightSource } from '../src/core/island.js';
import {
  isPlantSite,
  spanCells,
  importFeatures,
  featureKey,
  defaultChoices,
} from '../src/core/import/features.js';
import { assessImport } from '../src/core/import/layout.js';
import { compareSurveys } from '../src/core/import/compare.js';
import {
  createProject,
  writeProject,
  readProject,
  planWithout,
  residentialLayout,
  writePart,
  readPart,
} from '../src/core/project.js';
import { inspectPlan } from '../src/core/rules.js';
import { areaLoads } from '../src/core/loads.js';
import { createAgent } from '../src/core/agent.js';
import { capturePart, transformPart, globalItems } from '../src/core/components.js';
import { visibleCorner, validItems } from '../src/core/construction.js';
import { ridgeCuts } from '../src/core/corners.js';

async function snapshot(setup = {}) {
  const { survey, houses, csv } = cacheTable(Object.values(plantedGameFiles(setup)));
  const terrain = await importTerrain(csv, null, survey);
  const island = createIsland(terrain.shapes, terrain.sources);
  const features = importFeatures(island, survey, houses);
  const base = residentialLayout(island, houses).plan;
  return { survey, houses, csv, terrain, island, features, base };
}

test('V3 从缓存读取成片植物，排除农田，不改动 CSV 及 V2 内陆匹配和校准', async () => {
  const { survey, csv, terrain, island, features, base } = await snapshot();
  const { entries } = features;
  assert.equal(survey.measured, true);
  assert.equal(survey.farmKnown, true);
  assert.deepEqual(
    entries.map((p) => [p.kind, p.x, p.z, p.level]),
    [
      ['farm', 405, 225, 3],
      ['low', 406, 225, 3],
      ['low', 407, 225, 3],
    ],
  );
  assert.equal(base.items.length, 1);
  assert.equal(defaultChoices(entries).size, 0);
  const first = assessImport(island, base, entries, defaultChoices(entries));
  assert.deepEqual(first.plan, base);
  assert.equal(first.manual.size, 2);
  const raw = await importTerrain(csv);
  assert.ok(raw.sources.includes(heightSource.navigation));
  assert.equal(
    terrain.sources.some(
      (source, i) => terrain.shapes[3 * i] === 3 && source === heightSource.navigation,
    ),
    false,
  );
  assert.ok(terrain.sources.includes(heightSource.land));
  for (const [i, source] of raw.sources.entries())
    if (source === heightSource.corner) {
      assert.equal(terrain.sources[i], heightSource.corner);
      assert.deepEqual(terrain.shapes.slice(i * 3, i * 3 + 3), raw.shapes.slice(i * 3, i * 3 + 3));
    }
  const inlandDigest = createHash('sha256')
    .update(interiorBytes(raw.shapes, raw.sources))
    .digest('hex');
  const ref = { ...raw, inlandDigest };
  const match = await importTerrain(csv, ref, survey);
  assert.equal(match.inlandMatch, true);
  assert.equal(match.calibrated, false);
  assert.deepEqual(match.sources, terrain.sources);
  assert.deepEqual(calibrateInterior(match, ref).sources, raw.sources);
  assert.deepEqual(match.sources, terrain.sources);
  assert.deepEqual(await importTerrain(csv), raw);
});

test('缺农田文件且没有重复排列时只提示未分区位置，手动选择可按占地校验', async () => {
  const { island, features, base } = await snapshot({ farm: false });
  assert.equal(features.farmKnown, false);
  assert.equal(features.beds.length, 0);
  assert.equal(features.entries.length, 3);
  assert.ok(features.entries.every((p) => p.kind === 'low' && p.unverifiedFarm && !p.suggestion));
  const manual = new Map([[features.entries[1].key, 'flower']]);
  const result = assessImport(island, base, features.entries, manual);
  assert.equal(result.manual.size, 3);
  assert.equal(result.plan.items.length, 2);
  assert.equal(base.items.length, 1);
  assert.equal(result.plan.items[1].id, 'flower');
});

test('缺农田文件时保留重复花田的候选范围，全部标为需核对，不默认种植', async () => {
  const files = Object.entries(gardenFiles()).filter(([path]) => !path.endsWith('Farmland.bin'));
  const { survey, houses, csv } = cacheTable(files.map(([, bytes]) => bytes));
  const terrain = await importTerrain(csv, null, survey);
  const island = createIsland(terrain.shapes, terrain.sources);
  const { beds, entries, farmKnown } = importFeatures(island, survey, houses);
  assert.equal(farmKnown, false);
  assert.equal(beds.length, 4);
  assert.ok(beds.every((b) => b.flowers.length === 8));
  const ready = assessImport(island, fresh(), entries, defaultChoices(entries));
  const low = entries.filter((p) => p.kind === 'low');
  assert.equal(low.length, 33);
  assert.ok(low.every((p) => p.unverifiedFarm && ready.manual.has(p.key)));
  assert.equal(low.filter((p) => p.suggestion === 'flower').length, 32);
  assert.equal(low.filter((p) => p.plot === 'extra' && !p.suggestion).length, 1);
  assert.equal(ready.plan.items.length, 0);
  assert.equal(importFeatures(island, survey, houses, 1).beds.length, 0);
});

const feature = (kind, x, z, extra = {}) => {
  const p = { kind, x, z, level: 3, ...extra };
  return { ...p, key: featureKey(p) };
};
const cell = (map, x, z, material = 0, h = 2, src = heightSource.corner) => {
  const i = idx(x, z);
  map.shapes.set([3, material, h], i * 3);
  map.sources[i] = src;
};

async function layout() {
  const data = await snapshot();
  // Reference heights are 2 across this unreserved strip of the island.
  const { island, features } = data;
  for (let x = 401; x <= 411; x++) for (let z = 208; z <= 218; z++) cell(island, x, z);
  for (const dx of [0, 1])
    for (const dz of [0, 1]) {
      cell(island, 403 + dx, 214 + dz, 0, 3);
      cell(island, 408 + dx, 214 + dz, 3);
    }
  const rows = [
    feature('ridge', 403, 215, { turn: 1, corner: 5, level: 4 }),
    feature('bank', 409, 215, { turn: 2, corner: 2 }),
    feature('bridge', 405.5, 211, { axis: 'x', span: 2 }),
    feature('tree', 410, 211, { suggestion: 'sapling' }),
    ...features.entries,
  ];
  const selected = defaultChoices(rows);
  return { ...data, rows, selected };
}

test('只默认写入可复核修边与桥位，住宅、树木、低矮植物按来源分层，项目重开与 Agent 同步', async () => {
  const { island, terrain, houses, base, rows, selected } = await layout();
  assert.equal(selected.size, 3);
  assert.deepEqual(spanCells(rows[2]), [
    [405, 211],
    [406, 211],
  ]);
  const suggested = assessImport(island, base, rows, selected);
  assert.deepEqual([...suggested.problems], []);
  assert.equal(suggested.accepted.length, 3);
  assert.deepEqual(suggested.plan.items, base.items);
  assert.equal(suggested.plan.ground[idx(405, 211)], 10);
  assert.equal(suggested.plan.ground[idx(406, 211)], 10);
  assert.equal(suggested.plan.ground[idx(404, 211)], 0);
  assert.equal(visibleCorner(suggested.plan, island.shapes, true, idx(403, 215), true), 5);
  assert.equal(visibleCorner(suggested.plan, island.shapes, true, idx(409, 215), false), 2);
  assert.equal(suggested.plan.ground[idx(409, 215)], 3);
  for (const p of rows)
    if (isPlantSite(p)) selected.set(p.key, p.kind === 'tree' ? 'tree' : 'flower');
  const preview = assessImport(island, base, rows, selected);
  assert.equal(preview.accepted.length, 6);
  assert.equal(base.items.length, 1);
  assert.equal(preview.plan.items.length, 4);
  assert.deepEqual(preview.plan.items[1], { id: 'tree', w: 2, d: 2, x: 409.5, z: 210.5, turn: 0 });
  assert.deepEqual(inspectPlan(island, preview.plan, true), []);
  const doc = createProject(terrain, '河岸', 'import', houses, preview.accepted);
  const saved = writeProject(doc);
  assert.doesNotMatch(saved, /\.nav|\.zip|OpenArea|regions|survey|suggestion|unverifiedFarm|NVDB/);
  const restored = readProject(saved);
  assert.deepEqual(restored, doc);
  const [board] = restored.boards;
  assert.deepEqual(board.plan, preview.plan);
  const steps = board.stack.steps;
  assert.deepEqual(
    steps.map((s) => s.title),
    ['导入住宅', '导入山角', '导入河岸', '导入桥位', '导入树木', '导入花与灌木'],
  );
  assert.ok(steps.every((s) => s.layer !== board.stack.active));
  assert.deepEqual(planWithout(island, board, new Set(steps.map((s) => s.id)), true), fresh());
  const noBridge = planWithout(island, board, new Set([steps[3].id]), true);
  assert.equal(noBridge.ground[idx(405, 211)], 0);
  assert.deepEqual(noBridge.items, board.plan.items);
  const task = createAgent(island).context(
    { page: board.id, plan: board.plan, ref: true },
    'island',
  );
  assert.deepEqual(task.state.items, board.plan.items);
  const box = { x: 409, z: 212, w: 3, d: 3 };
  const part = readPart(writePart(capturePart(board.plan, box, '树木')));
  assert.deepEqual(globalItems(part, box.x, box.z), [board.plan.items[1]]);
  assert.deepEqual(transformPart(transformPart(part, 1), 3), part);
  assert.deepEqual(
    createProject(terrain, '空白', 'blank', houses, preview.accepted).boards[0].plan,
    fresh(),
  );
  assert.deepEqual(base.items, [board.plan.items[0]]);
});

test('固定区、住宅、跨层、水面、农田、路面和半格重叠逐项拦截，无法从障碍轮廓造出家具', async () => {
  const { island, base, terrain, houses } = await snapshot();
  cell(island, 404, 211, 3);
  cell(island, 408, 211, 4);
  cell(island, 403, 213, 0, 3);
  const bad = [
    feature('low', 415, 218),
    feature('low', 441, 222),
    feature('tree', 403, 213),
    feature('low', 404, 212),
    feature('low', 405, 225),
    feature('low', 408, 211),
    feature('tree', 405, 218, { level: 2 }),
    feature('low', 514, 140),
    feature('bridge', 418, 220, { span: 2, axis: 'z' }),
    feature('bridge', 442, 222, { span: 3, axis: 'x' }),
    feature('bridge', 403, 220, { span: -1, axis: 'x' }),
  ];
  const wrong = feature('low', 405, 219),
    good = feature('tree', 409, 219),
    blocked = feature('low', 410, 219);
  const obstacle = feature('obstacle', 407, 222);
  const all = [...bad, wrong, obstacle, good, blocked];
  const choices = new Map(all.map((p) => [p.key, p.kind === 'bridge' ? 'mark' : 'flower']));
  choices.set(wrong.key, 'chair');
  choices.set(good.key, 'tree');
  const result = assessImport(island, base, all, choices);
  assert.equal(result.problems.size, bad.length + 2);
  assert.match(result.problems.get(bad[0].key), /固定/);
  assert.match(result.problems.get(wrong.key), /种植/);
  assert.match(result.problems.get(blocked.key), /重叠/);
  assert.deepEqual(result.accepted, [{ ...good, symbol: 'tree' }]);
  assert.equal(result.plan.items.length, 2);
  assert.ok(validItems(result.plan.items, result.plan.ground));
  const pending = feature('tree', 410, 219);
  const reverse = assessImport(island, base, [pending, good], new Map([[good.key, 'tree']]));
  assert.match(reverse.problems.get(pending.key), /重叠/, '先显示的树位也要检查后面已选的占地');
  const write = (rows) => createProject(terrain, '无效', 'import', houses, rows);
  assert.throws(() => write([{ ...obstacle, symbol: 'chair' }]), /重新核对/);
  assert.throws(() => write([...result.accepted, ...result.accepted]), /重新核对/);
  assert.throws(() => write([{ ...result.accepted[0], key: 'unrelated' }]), /重新核对/);
  cell(island, 409, 219, 3);
  assert.throws(() => write(result.accepted), /重新核对/);
  assert.equal(base.items.length, 1);
});

test('修边必须有原始角点和正确的外侧高度，桥位与植株不占同一格', async () => {
  const { rows, selected, base, island } = await layout();
  const [ridge, bank, bridge] = rows;
  const a = feature('low', 405, 211);
  selected.set(a.key, 'flower');
  const test = () => assessImport(island, base, [ridge, bank, bridge, a], selected);
  assert.match(test().problems.get(a.key), /桥位/);
  selected.delete(bridge.key);
  assert.equal(test().accepted.at(-1).kind, 'low');
  island.sources[idx(403, 215)] = heightSource.land;
  cell(island, 410, 215, 3);
  const r = test();
  assert.equal(r.accepted.length, 1);
  assert.match(r.problems.get(ridge.key), /原始角点/);
  assert.match(r.problems.get(bank.key), /河岸/);
  assert.equal(r.plan.ground[idx(409, 215)], 0);
  assert.equal(r.plan.ridge[idx(403, 215)], 0);
});

test('两张寻路网格分别核对孤柱四角，选择、比较、保存和移除步骤都保留方向', async () => {
  const i = idx(409, 218);
  const snapshots = [];
  for (const pillar of ['slant', 'arc']) {
    const { survey, csv, houses } = cacheTable(Object.values(gardenFiles({ pillar })));
    const terrain = await importTerrain(csv, null, survey);
    const island = createIsland(terrain.shapes, terrain.sources);
    const features = importFeatures(island, survey, houses);
    snapshots.push({ island, features, survey, houses });
    const points = features.entries.filter((p) => p.kind === 'ridge' && idx(p.x, p.z) === i);
    const expected = pillar === 'arc' ? [5, 6, 7, 8] : [1, 2, 3, 4];
    assert.deepEqual(
      points.map((p) => p.corner),
      expected,
    );
    assert.ok(points.every((p) => !p.isolated));
    const choices = defaultChoices(points);
    assert.equal(choices.size, 4);
    const result = assessImport(island, fresh(), points.toReversed(), choices);
    assert.equal(result.accepted.length, 4);
    assert.deepEqual(ridgeCuts(visibleCorner(result.plan, island.shapes, true, i, true)), expected);
    const doc = createProject(terrain, '孤柱', 'import', houses, result.accepted);
    const [board] = readProject(writeProject(doc)).boards;
    assert.deepEqual(board.plan, result.plan);
    assert.deepEqual(
      board.stack.steps.map((s) => s.title),
      ['导入山角'],
    );
    assert.deepEqual(planWithout(island, board, new Set([board.stack.steps[0].id]), true), fresh());
    choices.delete(points[1].key);
    const partial = assessImport(island, fresh(), points, choices);
    assert.deepEqual(ridgeCuts(partial.plan.ridge[i]), [expected[0], expected[2], expected[3]]);
    assert.equal(partial.problems.size, 0);
  }
  const { changes } = compareSurveys(...snapshots);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].type, '山角');
  for (const side of ['西北', '东北', '东南', '西南']) {
    assert.ok(changes[0].before.includes(side + '斜边'));
    assert.ok(changes[0].after.includes(side + '圆弧'));
  }
  const nw = snapshots.map(({ features }) =>
    features.entries.find((p) => p.kind === 'ridge' && idx(p.x, p.z) === i && p.turn === 1),
  );
  nw[0].corner = null;
  nw[1].corner = 0;
  const [known] = compareSurveys(...snapshots).changes;
  assert.doesNotMatch(known.before + known.after, /西北/);
  assert.match(known.before, /东北斜边/);
  assert.match(known.after, /东北圆弧/);
});

test('从模拟缓存导入阶梯形内角，缺一张寻路面的山顶时不补角', async () => {
  for (const notch of [true, 'partial']) {
    const { survey, csv, houses } = cacheTable(Object.values(gardenFiles({ notch })));
    const terrain = await importTerrain(csv, null, survey);
    const island = createIsland(terrain.shapes, terrain.sources);
    const { entries } = importFeatures(island, survey, houses);
    const points = entries.filter((p) => p.kind === 'notch');
    const expected = notch === true ? [[404, 216, 2]] : [];
    assert.deepEqual(
      points.map((p) => [p.x, p.z, p.corner]),
      expected,
    );
    const result = assessImport(island, fresh(), entries, defaultChoices(entries));
    assert.equal(result.plan.notch[idx(404, 216)], notch === true ? 2 : 0);
    assert.equal(result.plan.h[idx(405, 217)], 0);
  }
});

test('山角只要求对应的外侧有实测低地，另一角缺失、重复或被遮挡时不影响已选角', async () => {
  const { island, base } = await layout();
  const x = 403,
    z = 215,
    i = idx(x, z);
  const nw = feature('ridge', x, z, { turn: 1, corner: 1, level: 4 });
  const ne = feature('ridge', x, z, { turn: 2, corner: 6, level: 4 });
  const check = (rows = [nw, ne]) => assessImport(island, base, rows, defaultChoices(rows));
  cell(island, x + 1, z);
  cell(island, x, z - 1, 0, 3, heightSource.land);
  assert.deepEqual(ridgeCuts(check().plan.ridge[i]), [1, 6]);
  for (const [dx, dz] of [
    [1, 0],
    [1, 1],
  ]) {
    for (const [material, h, source] of [
      [0, 2, heightSource.land],
      [3, 2],
      [0, 3],
      [0, 1],
    ]) {
      cell(island, x + dx, z + dz, material, h, source);
      const result = check();
      assert.ok(result.problems.has(ne.key));
      assert.deepEqual(result.accepted, [{ ...nw, symbol: 'mark' }]);
      assert.equal(result.plan.ridge[i], 1);
    }
    cell(island, x + dx, z + dz);
  }
  const duplicate = check([nw, { ...nw, corner: 5 }]);
  assert.equal(duplicate.accepted.length, 1);
  assert.equal(duplicate.plan.ridge[i], 1);
  base.h[idx(x + 1, z)] = 3;
  const hidden = check();
  assert.equal(hidden.plan.ridge[i], 1);
  assert.match(hidden.problems.get(ne.key), /未露出/);
  assert.equal(base.ridge[i], 0);
});

test('批量选用沿用区域负荷限制，未选、超限或支撑待定的位置不悄悄计入', async () => {
  const { island } = await snapshot();
  const entries = [];
  for (let x = 401; x <= 412; x++)
    for (let z = 209; z <= 221; z++) {
      cell(island, x, z);
      entries.push(feature('low', x, z, { suggestion: 'flower' }));
    }
  const untouched = assessImport(island, fresh(), entries, new Map());
  assert.equal(areaLoads(untouched.plan.items).size, 0);
  const choices = new Map(entries.map((p) => [p.key, 'flower']));
  const all = assessImport(island, fresh(), entries, choices);
  assert.equal(all.accepted.length, 133);
  assert.equal([...areaLoads(all.plan.items).values()][0].value, 9975);
  assert.equal(all.problems.size, 23);
  assert.ok([...all.problems.values()].every((msg) => msg.includes('区域负荷')));
  assert.deepEqual(inspectPlan(island, all.plan, true), []);
  island.sources[idx(401, 209)] = heightSource.uncovered;
  const tentative = assessImport(island, fresh(), entries, new Map());
  assert.ok(tentative.tentative.has(entries[0].key));
  assert.ok(tentative.manual.has(entries[0].key));
  assert.equal(tentative.plan.items.length, 0);
});

test('按支撑点测得的山角在校准、对比和创建时重查地基，待定与缺失不会造成假变化', async () => {
  const a = await layout();
  const point = { ...a.rows[0], sampled: true };
  a.survey.trims = [point];
  const i = idx(point.x, point.z);
  const j = idx(point.x - 1, point.z);
  a.island.sources[i] = a.island.sources[j] = heightSource.land;
  a.features = importFeatures(a.island, a.survey);
  const chosen = defaultChoices(a.features.entries);
  const result = assessImport(a.island, a.base, a.features.entries, chosen);
  assert.deepEqual(result.accepted, [{ ...point, symbol: 'mark' }]);
  const create = () => createProject(a.terrain, '山脊', 'import', a.houses, result.accepted);
  assert.equal(readProject(writeProject(create())).boards[0].plan.ridge[i], point.corner);
  const before = { ...a, island: createIsland(a.island.shapes.slice(), a.island.sources.slice()) };
  for (const source of [
    heightSource.water,
    heightSource.ambiguous,
    heightSource.uncovered,
    heightSource.navigation,
    heightSource.fill,
  ]) {
    a.island.sources[j] = source;
    a.features = importFeatures(a.island, a.survey);
    assert.equal(defaultChoices(a.features.entries).size, 0);
    assert.throws(create, /重新核对/);
    assert.deepEqual(compareSurveys(before, a).changes, []);
  }
  a.island.sources[j] = heightSource.land;
  a.island.shapes[j * 3 + 2]++;
  assert.equal(defaultChoices(importFeatures(a.island, a.survey).entries).size, 0);
  assert.throws(create, /重新核对/);
});

test('格内山脚只补对角格心的缺测，创建与比较不能忽略水面、高度或两侧支撑变化', async () => {
  const a = await layout();
  const p = { ...a.rows[0], sampled: true, inset: true };
  const i = idx(p.x, p.z);
  const diagonal = idx(p.x - 1, p.z + 1);
  a.island.sources[diagonal] = heightSource.uncovered;
  const review = (point) => importFeatures(a.island, { ...a.survey, trims: [point] });
  assert.deepEqual(
    review({ ...p, inset: false }).entries.filter((q) => q.kind === 'ridge'),
    [],
  );
  const features = review(p);
  const result = assessImport(a.island, a.base, features.entries, defaultChoices(features.entries));
  assert.equal(result.plan.ridge[i], 5);
  const create = () => createProject(a.terrain, '树旁山角', 'import', a.houses, result.accepted);
  const saved = readProject(writeProject(create()));
  assert.equal(saved.boards[0].plan.ridge[i], 5);
  assert.equal(saved.terrain.sources[diagonal], heightSource.uncovered);
  assert.deepEqual(
    compareSurveys({ ...a, features }, { ...a, features: review({ ...p, inset: false }) }).changes,
    [],
  );
  for (const source of [heightSource.ambiguous, heightSource.water]) {
    a.island.sources[diagonal] = source;
    assert.throws(create, /重新核对/);
  }
  a.island.sources[diagonal] = heightSource.uncovered;
  a.island.shapes[diagonal * 3 + 2]++;
  assert.throws(create, /重新核对/);
  a.island.shapes[diagonal * 3 + 2]--;
  a.island.sources[idx(p.x - 1, p.z)] = heightSource.uncovered;
  assert.throws(create, /重新核对/);
});

test('内角与外角按高处格分别勾选、复核、重开和移除，不把对角低地升高', async () => {
  const a = await layout();
  const { island, terrain, base, houses } = a;
  const point = feature('notch', 404, 214, { turn: 2, corner: 2, level: 4 });
  cell(island, 405, 214, 0, 3);
  const rows = [a.rows[0], point],
    choice = defaultChoices(rows);
  assert.equal(choice.size, 2);
  const result = assessImport(island, base, rows, choice);
  assert.deepEqual([...result.problems], []);
  assert.equal(result.plan.notch[idx(404, 214)], 2);
  assert.equal(result.plan.ridge[idx(403, 215)], 5);
  assert.deepEqual(result.plan.h, base.h);
  const create = () => createProject(terrain, '内角试摆', 'import', houses, result.accepted);
  const [b] = readProject(writeProject(create())).boards;
  assert.deepEqual(b.plan, result.plan);
  assert.deepEqual(planWithout(island, b, new Set([b.stack.steps.at(-1).id]), true), base);
  choice.delete(point.key);
  assert.deepEqual(assessImport(island, base, rows, choice).plan.notch, base.notch);
  for (const config of [
    [3, 2],
    [0, 3],
    [0, 2, heightSource.ambiguous],
  ]) {
    cell(island, 405, 215, ...config);
    assert.throws(create, /重新核对/);
  }
});

test('格内补测的内角只允许高处格心缺测，底图保留待定且对比不报假变化', async () => {
  const a = await layout();
  const { island, base, terrain, houses } = a;
  cell(island, 405, 214, 0, 3);
  const high = idx(404, 214),
    low = idx(405, 215);
  const p = feature('notch', 404, 214, {
    turn: 2,
    corner: 2,
    level: 4,
    sampled: true,
    inset: true,
  });
  const review = (trims) => ({
    ...a,
    features: importFeatures(island, { ...a.survey, trims }, houses),
  });
  const standard = { ...p, inset: false, sampled: false };
  const empty = review([]);
  const [change] = compareSurveys(empty, review([standard])).changes;
  assert.deepEqual([change.type, change.after], ['山体内角', '东北斜边']);
  island.sources[high] = heightSource.uncovered;
  assert.deepEqual(compareSurveys(empty, review([p])).changes, []);
  const rows = review([p]).features.entries;
  assert.ok(rows.some((row) => row.key === p.key));
  const result = assessImport(island, base, rows, defaultChoices(rows));
  assert.equal(result.plan.notch[high], 2);
  assert.equal(result.plan.h[low], 0);
  const create = () => createProject(terrain, '树旁内角', 'import', houses, result.accepted);
  const doc = readProject(writeProject(create()));
  assert.equal(doc.terrain.sources[high], heightSource.uncovered);
  assert.equal(doc.boards[0].plan.notch[high], 2);
  for (const source of [heightSource.ambiguous, heightSource.water]) {
    island.sources[high] = source;
    assert.throws(create, /重新核对/);
  }
  island.sources[high] = heightSource.corner;
  for (const i of [low, idx(405, 214), idx(404, 215)]) {
    island.sources[i] = heightSource.uncovered;
    assert.throws(create, /重新核对/);
    island.sources[i] = heightSource.corner;
  }
});

test('前后布局对比区分植物、住宅门向与障碍外框旋转，开放区滞后单列，测量缺失不制造假差异', async () => {
  const a = await snapshot(),
    b = await snapshot({ width: 4 });
  const old = feature('obstacle', 401.5, 215, {
    w: 31,
    d: 17,
    w2: 33,
    d2: 19,
    turns: 8,
    turns2: 8,
  });
  a.features.entries.push(old);
  b.features.entries.push({ ...old, w: 17, d: 31, w2: 19, d2: 33 });
  b.houses[0].turn = 0;
  b.survey.open.push(idx(409, 225), idx(403, 232));
  const diff = compareSurveys(a, b);
  assert.deepEqual(
    diff.changes.map((p) => [p.type, p.change, p.swap]),
    [
      ['住宅', 'changed', false],
      ['障碍轮廓', 'changed', true],
      ['低矮植物', 'added', false],
    ],
  );
  assert.equal(diff.markers.length, 2);
  assert.equal(diff.unmatched, 1);
  assert.deepEqual(compareSurveys(b, b), { changes: [], markers: [], unmatched: 0 });
  assert.equal(compareSurveys(b, a).changes.find((p) => p.type === '低矮植物').change, 'removed');
  const missing = await snapshot({ farm: false }),
    same = await snapshot();
  assert.deepEqual(compareSurveys(same, missing).changes, []);
  same.survey.open.push(idx(405, 225));
  const lag = compareSurveys(missing, same);
  assert.equal(lag.unmatched, 1);
  assert.deepEqual(lag.changes, []);
  b.survey.limited = true;
  b.survey.houseKnown = false;
  assert.deepEqual(compareSurveys(a, b).changes, []);
  b.terrain.shapes.fill(0);
  assert.throws(() => compareSurveys(a, b), /内陆范围/);
});

test('角点覆盖不对称时不报告山角增减，恢复完整覆盖后可区分修边和地形变化', async () => {
  const a = await layout(),
    b = await layout();
  const ridge = b.rows[0];
  b.features.entries.push(ridge);
  a.island.sources[idx(ridge.x - 1, ridge.z + 1)] = heightSource.land;
  assert.deepEqual(compareSurveys(a, b).changes, []);
  assert.deepEqual(compareSurveys(b, a).changes, []);
  a.island.sources[idx(ridge.x - 1, ridge.z + 1)] = heightSource.corner;
  assert.equal(compareSurveys(a, b).changes[0].change, 'added');
  a.features.entries.push({ ...ridge, corner: 1 });
  cell(a.island, 401, 210, 0, 1);
  assert.deepEqual(
    compareSurveys(a, b).changes.map((p) => [p.type, p.before, p.after]),
    [
      ['山角', '西北斜边', '西北圆弧'],
      ['原始地形', '干地 · 第 2 层', '干地 · 第 3 层'],
    ],
  );
});

test('V2 原始 CSV 三个等高段按实际河宽跨河，保留水面与高度，中央广场入口接上真实坡顶', async () => {
  const { terrainSnapshot } = await import('../scripts/terrain.js');
  const { readFileSync } = await import('node:fs');
  const { importSnapshot } = await import('../src/core/terrain.js');
  const csv = readFileSync(new URL('../data/岛屿层高-V2.csv', import.meta.url), 'utf8');
  const { terrain, survey } = await importSnapshot({ csv }, terrainSnapshot());
  const island = createIsland(terrain.shapes, terrain.sources);
  const { entries } = importFeatures(island, survey);
  assert.equal(survey.bridges.length, 3);
  assert.equal(survey.ramps.length, 1);
  const preview = assessImport(island, fresh(), entries, defaultChoices(entries));
  const { plan } = preview;
  assert.deepEqual(
    plan.structures.map((s) => [s.x, s.z, s.w, s.d, s.turn]),
    [
      [450, 230, 1, 4, 1],
      [458, 230, 1, 4, 1],
      [449, 216, 1, 6, 1],
      [425, 203, 1, 3, 0],
    ],
  );
  assert.equal(plan.ground.includes(10), false);
  assert.equal(plan.ground.filter((k) => k === 3).length, 0);
  assert.equal(plan.h.some(Boolean), false);
  assert.equal(terrain.shapes[3 * idx(451, 230) + 1], 3);
  assert.deepEqual(inspectPlan(island, plan, true), []);
  assert.equal(
    new Set(
      inspectPlan(island, plan, false)
        .filter((p) => p.code === 'structure')
        .map((p) => p.group),
    ).size,
    3,
  );
  const project = createProject(terrain, '导入', 'import', [], preview.accepted);
  const [board] = readProject(writeProject(project)).boards;
  assert.deepEqual(board.plan, plan);
  assert.equal(board.stack.steps[0].title, '导入桥位');
  const off = planWithout(island, board, new Set([board.stack.steps[0].id]), true);
  assert.deepEqual(off.structures, [plan.structures[3]]);
  assert.deepEqual(
    planWithout(island, board, new Set([board.stack.steps[1].id]), true).structures,
    plan.structures.slice(0, 3),
  );
});

test('桥头、桥宽和来源逐一复核，不可信只留标记，指定模型不能在重验时降级', async () => {
  const { island, base, rows } = await layout(),
    p = rows[2];
  for (const x of [405, 406, 407]) for (const z of [210, 211]) cell(island, x, z, 3);
  const check = (s) => assessImport(island, base, [p], new Map([[p.key, s]]));
  assert.equal(check('auto').accepted[0].symbol, 'wood');
  base.items.push({ id: 'custom', name: '岸边摆件', w: 1, d: 0.5, x: 404, z: 210.5, turn: 0 });
  assert.equal(check('wood2').accepted.length, 0);
  assert.equal(check('mark').plan.ground[idx(405, 211)], 10);
  assert(!check('wood').plan.ground.includes(10));
  base.items.pop();
  assert.equal(check('wood2').plan.structures[0].w, 2);
  island.sources[idx(405, 210)] = heightSource.uncovered;
  assert.equal(check('auto').accepted[0].symbol, 'mark');
  assert.match(check('wood').problems.get(p.key), /待定/);
  // An uncovered deck can carry a placeholder at bank height. Only a
  // measured dry tile is reason to advise the player to lower the bed.
  for (const source of [heightSource.uncovered, heightSource.ambiguous]) {
    cell(island, 405, 210, 0, 2, source);
    const fallback = check('auto');
    assert.equal(fallback.accepted[0].symbol, 'mark');
    assert.match(fallback.choices.get(p.key).wood.problem, /待定/);
    assert.match(check('wood').problems.get(p.key), /待定/);
  }
  cell(island, 405, 210, 0, 2);
  assert.match(check('wood').problems.get(p.key), /桥下干地/);
  const { importedBoard } = await import('../src/core/import/layout.js');
  assert.throws(() => importedBoard(island, base, [{ ...p, symbol: 'wood' }]), /重新核对/);
  assert.equal(check('fake').accepted.length, 0);
  cell(island, 405, 210, 3);
  cell(island, 404, 210, 0, 3);
  assert.equal(check('auto').accepted[0].symbol, 'mark');
  assert.equal(check('wood').plan.structures.length, 0);
});

test('四向坡道须有连续上升的寻路样本和低处 2.5 格、高处半格的完整支撑，普通断崖不推算', async () => {
  const { inclines } = await import('../src/core/cache/survey.js');
  const { island } = await layout();
  for (const [turn, [dx, dz]] of [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ].entries()) {
    const cells = [];
    for (const [i, h] of [0, 0.25, 0.75, 1].entries()) {
      const x = 405 + i * dx,
        z = 213 + i * dz;
      cells[idx(x, z)] = { x, z, y: (2 + h) * 0.6, marks: 0 };
    }
    const [p] = inclines(cells);
    assert.equal(p.turn, turn);
    for (let x = 400; x <= 410; x++)
      for (let z = 208; z <= 218; z++) {
        const t = dx * (x + 0.5 - 406) + dz * (z + 0.5 - 213);
        cell(island, x, z, 0, t >= 3 ? 3 : 2);
      }
    p.key = featureKey(p);
    const check = () => assessImport(island, fresh(), [p], defaultChoices([p]));
    const s = check().plan.structures[0];
    assert.equal(s.kind, 'ramp');
    assert.equal(s.turn, turn);
    assert.deepEqual(inspectPlan(island, check().plan, true), []);
    cells[idx(405 + dx, 213 + dz)].y = 1.2;
    assert.deepEqual(inclines(cells), []);
  }
});

test('模拟缓存的桥位中心可能偏半格，依据两侧支撑确定实际桥长，不占岸上砖路', async () => {
  const table = cacheTable(Object.values(gardenFiles()));
  const terrain = await importTerrain(table.csv, null, table.survey);
  const island = createIsland(terrain.shapes, terrain.sources);
  const { entries } = importFeatures(island, table.survey);
  const preview = assessImport(island, fresh(), entries, defaultChoices(entries));
  assert.deepEqual(preview.plan.structures, [
    { kind: 'bridge', style: 'wood', x: 437, z: 211, w: 1, d: 5, turn: 1 },
  ]);
  assert.equal(preview.plan.ground.includes(10), false);
  assert.deepEqual(inspectPlan(island, preview.plan, true), []);
  assert.equal(island.shapes[3 * idx(442, 211) + 1], 4);
});

test('导入桥坡可指定物品库型号，保留通用外观和实际桥宽并按型号核算负荷', async () => {
  const { testItems } = await import('./fixtures/items.js');
  const { prepareItems, itemReport } = await import('../src/core/items.js');
  const { importedBoard } = await import('../src/core/import/layout.js');
  const { island, base, rows, terrain, houses } = await layout();
  const p = rows[2],
    id = 'game:9:140013',
    symbol = 'wood2|' + id;
  const attempt = (choice) => assessImport(island, base, [p], new Map([[p.key, choice]]));
  for (const x of [405, 406, 407]) for (const z of [210, 211]) cell(island, x, z, 3);
  assert.equal(attempt(symbol).accepted.length, 0);
  const data = testItems();
  data.records.find((r) => r.entityId === 2284).loadValue = 10000;
  const rampId = 'game:9:2257';
  Object.assign(
    data.records.find((r) => r.entityId === 2257),
    { name: '测试木坡道', group: '户外布设 · 建筑设施' },
  );
  prepareItems(data)();
  const preview = attempt(symbol);
  assert.deepEqual(preview.accepted, [{ ...p, symbol }]);
  const [bridge] = preview.plan.structures;
  assert.equal(bridge.id, id);
  assert.equal(bridge.w, 2);
  assert.equal(bridge.style, 'wood');
  const stone = attempt('stone2|' + id);
  assert.deepEqual(stone.plan.structures, [{ ...bridge, style: 'stone' }]);
  assert.deepEqual(importedBoard(island, base, stone.accepted).plan, stone.plan);
  assert.equal(preview.choices.get(p.key).wood2.model.id, undefined);
  assert.equal(itemReport(id).items[0].facilityKind, 'bridge');
  assert.equal(itemReport(rampId).items[0].facilityKind, 'ramp');
  assert.equal(attempt('wood|' + rampId).accepted.length, 0);
  const slope = feature('ramp', 403, 212.5, { turn: 0, axis: 'z', span: 2 });
  const pick = (id) => assessImport(island, fresh(), [slope], new Map([[slope.key, 'wood|' + id]]));
  assert.equal(pick(rampId).plan.structures[0]?.id, rampId);
  assert.equal(pick(id).accepted.length, 0);
  assert.equal(
    [...areaLoads([bridge]).values()].reduce((total, a) => total + a.value, 0),
    100,
  );
  const project = createProject(terrain, '设施型号', 'import', houses, preview.accepted);
  assert.deepEqual(readProject(writeProject(project)).boards[0].plan.structures, [bridge]);
  for (const bad of [
    'wood|game:9:1767',
    'mark|' + id,
    'wood|',
    'wood|' + id + '|',
    'wood|unknown',
    'constructor',
    'auto',
  ]) {
    assert.throws(() => importedBoard(island, base, [{ ...p, symbol: bad }]), /重新核对/);
  }
  base.items.push({ id: 'game:9:2284', x: 401, z: 209, w: 1, d: 1, turn: 0 });
  assert.match(attempt(symbol).problems.get(p.key), /负荷/);
  assert.equal(attempt('wood2').accepted.length, 1);
});

test('解析模拟寻路网格与地块缓存后，北向坡道单独分层，不改底图或相邻桥位', async () => {
  const { importSnapshot } = await import('../src/core/terrain.js');
  async function read(incline) {
    const table = cacheTable(Object.values(gardenFiles({ incline })));
    const { terrain, survey } = await importSnapshot(table);
    const island = createIsland(terrain.shapes, terrain.sources);
    const features = importFeatures(island, survey, table.houses);
    return { island, terrain, survey, features, houses: table.houses };
  }
  const before = await read(false),
    next = await read(true);
  assert.deepEqual(next.terrain.shapes, before.terrain.shapes);
  const diff = compareSurveys(before, next);
  assert.deepEqual(
    diff.changes.map((p) => [p.x, p.z, p.type, p.change]),
    [[405, 220.5, '坡道', 'added']],
  );
  const { entries } = next.features;
  const { plan, accepted } = assessImport(next.island, fresh(), entries, defaultChoices(entries));
  assert.deepEqual(
    plan.structures.map((s) => [s.kind, s.x, s.z, s.turn]),
    [
      ['bridge', 437, 211, 1],
      ['ramp', 405, 220, 0],
    ],
  );
  const project = createProject(next.terrain, '桥坡缓存', 'import', [], accepted);
  const [board] = readProject(writeProject(project)).boards;
  const step = board.stack.steps.find((s) => s.title === '导入坡道');
  const off = planWithout(next.island, board, new Set([step.id]), true);
  assert.deepEqual(off.structures, [plan.structures[0]]);
  assert.deepEqual(off.h, plan.h);
  assert.deepEqual(off.ground, plan.ground);
  assert.deepEqual(inspectPlan(next.island, off, true), []);
});

test('导入可独立选择宽度和款式，重验同一落点，拒绝跨类、伪造与已失去支撑的设施', async () => {
  const { importedBoard } = await import('../src/core/import/layout.js');
  const { island, base, rows } = await layout();
  for (const x of [405, 406, 407]) for (const z of [210, 211]) cell(island, x, z, 3);
  const bridge = rows[2],
    ramp = feature('ramp', 403, 212.5, { turn: 0, axis: 'z', span: 2 });
  const preview = (p, s) => assessImport(island, base, [p], new Map([[p.key, s]]));
  const one = preview(bridge, 'stone');
  assert.equal(one.accepted.length, 1);
  const wooden = preview(bridge, 'wood').plan.structures[0];
  assert.deepEqual(one.plan.structures, [{ ...wooden, style: 'stone' }]);
  assert.equal(preview(bridge, 'grass').accepted.length, 0);
  assert.equal(preview(bridge, 'stone3').accepted.length, 0);
  assert.equal(preview(bridge, 'mark|game:9:140013').accepted.length, 0);
  assert.equal(preview(bridge, 'toString|game:9:140013').accepted.length, 0);
  assert.equal(preview(bridge, 'stone2|game:9:140013|').accepted.length, 0);
  const models = (p, code) => preview(p, code).plan.structures;
  const [model] = models(ramp, 'wood');
  assert.equal(model.kind, 'ramp');
  assert.equal(preview(ramp, 'grass').accepted.length, 0);
  assert.equal(preview(ramp, 'log2').accepted.length, 0);
  assert.equal(preview(bridge, 'log2').accepted.length, 0);
  for (const [style, w] of [
    ['grass', 2],
    ['fluorite', 2],
    ['log', 1],
    ['stone', 1],
  ]) {
    const result = preview(ramp, w === 2 ? style + '2' : style);
    const source = w === 2 ? models(ramp, 'wood2')[0] : model;
    assert.ok(source);
    assert.deepEqual(result.plan.structures, [{ ...source, style }]);
    assert.deepEqual(importedBoard(island, base, result.accepted).plan, result.plan);
    assert.deepEqual(inspectPlan(island, result.plan, true), []);
  }
  cell(island, 406, 211, 0);
  assert.equal(preview(bridge, 'stone2').accepted.length, 0);
  assert.throws(() => importedBoard(island, base, one.accepted), /重新核对/);
});

test('等高干岸之间可跨干沟或水面导入并排双桥，换款和单独取消互不影响', async () => {
  const { crossings } = await import('../src/core/cache/survey.js');
  const { island } = await layout();
  const nav = [];
  for (const z of [211, 212])
    for (let x = 404; x <= 407; x++)
      nav[idx(x, z)] = { x, z, y: 1.2, marks: x === 404 || x === 407 ? 4 : 0 };
  for (const z of [210, 213])
    for (const x of [405, 406]) nav[idx(x, z)] = { x, z, y: 0.6, marks: 0 };
  const survey = { bridges: crossings(nav), trims: [], plants: [], obstacles: [] };
  const { entries } = importFeatures(island, survey);
  assert.equal(entries.length, 2);
  for (const [kind, h] of [
    [0, 1],
    [0, 0],
    [3, 2],
    [3, 0],
  ]) {
    for (let x = 405; x <= 407; x++) for (let z = 210; z <= 212; z++) cell(island, x, z, kind, h);
    const initial = island.shapes.slice();
    const choices = defaultChoices(entries);
    const preview = () => assessImport(island, fresh(), entries, choices);
    const { plan } = preview();
    assert.equal(plan.structures.length, 2);
    assert.deepEqual(plan.structures.map((s) => s.z).sort(), [211, 212]);
    assert(plan.structures.every((s) => s.x === 404 && s.d === 4 && s.w === 1 && s.turn === 1));
    assert.deepEqual(inspectPlan(island, plan, true), []);
    choices.set(entries[0].key, 'stone');
    choices.set(entries[1].key, 'log');
    const result = preview();
    assert.deepEqual(
      result.plan.structures.map((s) => s.style),
      ['stone', 'log'],
    );
    assert.equal(result.covered.size, 0);
    choices.delete(entries[0].key);
    assert.deepEqual(preview().plan.structures, result.plan.structures.slice(1));
    assert.deepEqual(island.shapes, initial);
  }
});

test('中段抬高的桥从岸高量总长，默认用两格宽示意，不猜物品型号，也不退成窄桥', async () => {
  const { island, terrain, base } = await layout();
  const p = feature('bridge', 405.5, 211, { axis: 'x', span: 4, raised: true });
  for (let x = 404; x <= 408; x++) for (const z of [210, 211]) cell(island, x, z, 3);
  const review = (symbol = 'auto') => assessImport(island, base, [p], new Map([[p.key, symbol]]));
  const initial = review();
  assert.equal(initial.accepted[0]?.symbol, 'teak2');
  assert.deepEqual(initial.plan.structures, [
    { kind: 'bridge', style: 'teak', w: 2, d: 6, turn: 1, x: 403, z: 210.5 },
  ]);
  assert.deepEqual(inspectPlan(island, initial.plan, true), []);
  const project = createProject(terrain, '抬高的桥面', 'import', [], initial.accepted);
  assert.deepEqual(
    readProject(writeProject(project)).boards[0].plan.structures,
    initial.plan.structures,
  );
  assert.equal(review('wood2').plan.structures[0].style, 'wood');
  cell(island, 404, 210, 0);
  cell(island, 404, 211, 0);
  assert.equal(review().accepted[0].symbol, 'mark');
  assert.equal(review('teak2').accepted.length, 0);
  cell(island, 404, 210, 3);
  cell(island, 404, 211, 3);
  base.items.push({ id: 'custom', name: '护岸', w: 1, d: 0.5, x: 403, z: 210.5, turn: 0 });
  assert.equal(review().accepted[0].symbol, 'mark');
  assert.equal(review('wood').plan.structures[0].w, 1);
});

function parallelRiver(island, vertical = false) {
  const { corner, uncovered, water, land } = heightSource;
  const supports = { regions: [], levels: [] };
  const positions = (n, row) => (vertical ? [404 + row, 209 + n] : [404 + n, 209 + row]);
  const at = (n, row) => idx(...positions(n, row));
  const set = (n, row, m, h = 2, src = corner) => cell(island, ...positions(n, row), m, h, src);
  for (let r = -1; r <= 2; r++) {
    for (let n = 0; n <= 6; n++) {
      const bank = n === 0 || n === 6;
      const gap = (r === 0 || r === 1) && n >= 4 && !bank;
      set(
        n,
        r,
        bank || gap ? 0 : 3,
        gap ? r : 2,
        bank ? land : gap ? uncovered : r === -1 ? water : corner,
      );
      const i = at(n, r);
      supports.regions[i] = bank ? 1 : gap ? 0 : 2;
      supports.levels[i] = bank ? 2 : gap ? 0 : 1;
    }
  }
  const bridges = [0, 1].map((r) =>
    feature('bridge', vertical ? 404 + r : 406.5, vertical ? 212.5 : 210 + r, {
      axis: vertical ? 'z' : 'x',
      span: 4,
    }),
  );
  return { set, at, survey: { measured: true, bankKnown: true, supports, bridges } };
}

test('两座并排平桥下的四格缺测由两侧同层水面推算，保留来源、独立桥位和原角点', async () => {
  const { resolveBridgeWater } = await import('../src/core/import/bridge-water.js');
  for (const vertical of [false, true]) {
    const { island, terrain } = await layout();
    const { at, survey } = parallelRiver(island, vertical);
    const before = island.shapes.slice(),
      sources = island.sources.slice();
    const expected = [at(4, 0), at(4, 1), at(5, 0), at(5, 1)];
    resolveBridgeWater(island, survey);
    assert.equal(island.sources.filter((v) => v === heightSource.bridgeWater).length, 4);
    for (const i of expected) {
      assert.equal(island.sources[i], heightSource.bridgeWater);
      assert.equal(island.shapes[3 * i + 1], 3);
      assert.equal(island.shapes[3 * i + 2], 2);
      before.set([3, 3, 2], 3 * i);
      sources[i] = heightSource.bridgeWater;
    }
    assert.deepEqual(island.shapes, before);
    assert.deepEqual(island.sources, sources);
    const { bridges } = survey;
    const result = assessImport(island, fresh(), bridges, defaultChoices(bridges));
    assert.equal(result.plan.structures.length, 2);
    assert.deepEqual(inspectPlan(island, result.plan, true), []);
    const project = readProject(
      writeProject(createProject(terrain, '桥下水面', 'import', [], result.accepted)),
    );
    assert.deepEqual(project.boards[0].plan, result.plan);
    assert.equal(project.terrain.sources[expected[0]], heightSource.bridgeWater);
  }
});

test('岸高矛盾、缺少岸线、多层落水、干沟、路面或缺少双侧水面时不拿桥面补水', async () => {
  const { resolveBridgeWater } = await import('../src/core/import/bridge-water.js');
  const { island } = await layout();
  const { land, uncovered, ambiguous } = heightSource;
  for (const change of [
    ({ survey }) => (survey.measured = false),
    ({ survey }) => (survey.bankKnown = false),
    ({ survey }) => (survey.supports = null),
    ({ survey }) => (survey.bridges = []),
    ({ survey }) => survey.bridges.forEach((p) => (p.raised = true)),
    ({ survey, at }) => (survey.supports.levels[at(6, 1)] = 3),
    ({ survey, at }) => (survey.supports.regions[at(6, 1)] = 2),
    ({ set }) => set(0, 1, 0, 3),
    ({ set }) => set(6, 1, 3),
    ({ set }) => set(4, 2, 3, 1),
    ({ set }) => set(4, -1, 0, 0, uncovered),
    ({ set }) => set(4, 0, 0, 0, land),
    ({ set }) => set(4, 0, 0, 0, ambiguous),
    ({ set }) => set(4, 0, 4, 2, uncovered),
    ({ set }) => {
      for (let n = 1; n <= 3; n++) for (let r = 0; r <= 2; r++) set(n, r, 0, 0);
    },
  ]) {
    const data = parallelRiver(island);
    change(data);
    const i = data.at(4, 0);
    const before = Array.from(island.shapes.slice(3 * i, 3 * i + 3));
    const source = island.sources[i];
    resolveBridgeWater(island, data.survey);
    assert.equal(island.sources[i], source, String(change));
    assert.deepEqual(Array.from(island.shapes.slice(3 * i, 3 * i + 3)), before);
  }
});
