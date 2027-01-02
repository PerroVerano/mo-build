import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inclines } from '../src/core/cache/survey.js';
import { cacheTable } from '../src/core/cache/read.js';
import { createIsland, idx, fresh, heightSource } from '../src/core/island.js';
import { importSnapshot } from '../src/core/terrain.js';
import { importFeatures, defaultChoices } from '../src/core/import/features.js';
import { assessImport } from '../src/core/import/layout.js';
import { compareSurveys } from '../src/core/import/compare.js';
import { createProject, writeProject, readProject } from '../src/core/project.js';
import { gardenFiles } from './fixtures/garden.js';
import { terrainFile } from './fixtures/terrain.js';

function trace(samples, turn = 0, level = 0) {
  const cells = [];
  const dx = [0, 1, 0, -1][turn],
    dz = [1, 0, -1, 0][turn];
  for (const [i, value] of samples.entries()) {
    if (value === null) continue;
    const x = 405 + i * dx,
      z = 213 + i * dz;
    cells[idx(x, z)] = { x, z, y: (level + value) * 0.6, marks: 0 };
  }
  return inclines(cells);
}

test('四向七种高差位置逐点缺测，完整坡道保持原位，单点缺测只能列入核对', () => {
  const samples = [0, 0.25, 0.75, 1];
  for (let turn = 0; turn < 4; turn++)
    for (let h = 0; h < 7; h++) {
      const full = trace(samples, turn, h);
      assert.equal(full.length, 1);
      assert.equal(full[0].turn, turn);
      assert.equal(full[0].level, h + 1);
      assert.equal(full[0].missing, undefined);
      for (let i = 0; i < 4; i++) {
        assert.deepEqual(trace(samples.with(i, null), turn, h), [{ ...full[0], missing: [i] }]);
      }
    }
});

test('不把断崖、反向、平坡、单个平均高度、两点缺失、异常层差或矛盾实测当作坡道', () => {
  for (const samples of [
    [0, 0, 1, 1],
    [0, 0.75, 0.25, 1],
    [0, 0.25, 0.75, 0],
    [0, 0.5, null, 1],
    [0, 0.25, null, null],
    [null, 0.25, 0.75, null],
    [0, 0.25, 0.75, 2],
    [0.12, 0.14, 0.86, 0.88],
    [0, 0.25, 0.5, 1],
    [0, NaN, 0.75, 1],
    [0, 0.4, null, 1],
  ])
    assert.deepEqual(trace(samples), [], samples.join('/'));
  assert.deepEqual(trace([0, 0.25, 0.75, 1], 1, 7), []);
  assert.deepEqual(trace([0, 0.25, 0.75, 1], 2, -1), []);
});

async function snapshot(input) {
  const { terrain, survey } = await importSnapshot(input);
  const island = createIsland(terrain.shapes, terrain.sources);
  const houses = input.houses ?? [];
  const features = importFeatures(island, survey, houses);
  return { island, terrain, survey, houses, features };
}
const ramps = ({ entries }) => entries.filter((p) => p.kind === 'ramp');
const garden = (incline) => snapshot(cacheTable(Object.values(gardenFiles({ incline }))));

test('缺一点的 CSV 坡道须手选，款式和层高正常重开，固定、水面、待定和地形不符时不列候选', async () => {
  for (let missing = 0; missing < 4; missing++) {
    const data = await snapshot({ csv: terrainFile({ ramp: true, missing }) });
    const { island, features, terrain, survey } = data;
    const list = ramps(features);
    assert.equal(list.length, 1);
    const [p] = list;
    assert.deepEqual([p.x, p.z, p.turn, p.missing], [406.5, 213, 1, [missing]]);
    assert.equal(defaultChoices(list).size, 0);
    const choose = (symbol) => assessImport(island, fresh(), list, new Map([[p.key, symbol]]));
    assert.equal(choose('auto').accepted.length, 0);
    const ready = choose('');
    assert.ok(ready.manual.has(p.key));
    assert.equal(ready.plan.structures.length, 0);
    const { accepted, plan } = choose('stone2');
    assert.equal(accepted.length, 1);
    assert.equal(plan.structures[0].style, 'stone');
    assert.equal(plan.structures[0].w, 2);
    const project = createProject(terrain, '坡道核对', 'import', [], accepted);
    const [board] = readProject(writeProject(project)).boards;
    assert.deepEqual(board.plan.structures, plan.structures);
    assert.deepEqual(board.plan.h, fresh().h);
    assert.ok(!('missing' in board.plan.structures[0]));
    const i = idx(409, 213);
    for (const [field, index, value] of [
      [island.shapes, 3 * i, 1],
      [island.shapes, 3 * i + 1, 3],
      [island.shapes, 3 * i + 2, 2],
      [island.sources, i, heightSource.navigation],
      [island.sources, i, heightSource.ambiguous],
    ]) {
      const original = field[index];
      field[index] = value;
      assert.equal(ramps(importFeatures(island, survey)).length, 0);
      field[index] = original;
    }
  }
});

test('双寻路面侧向补查缺失的两格，单面或矛盾高度不补报，不把覆盖率变化算作设施增删', async () => {
  const manual = await garden('split');
  const list = ramps(manual.features);
  assert.equal(list.length, 1);
  const [p] = list;
  assert.deepEqual([p.x, p.z, p.turn, p.missing, p.probe], [405, 220.5, 0, [1, 2], true]);
  assert.equal(defaultChoices(list).size, 0);
  const chosen = assessImport(manual.island, fresh(), list, new Map([[p.key, 'grass2']]));
  assert.equal(chosen.plan.structures[0]?.style, 'grass');
  const full = await garden(true);
  assert.equal(ramps(full.features).length, 1);
  assert.equal(ramps(full.features)[0].missing, undefined);
  for (const [a, b] of [
    [full, manual],
    [manual, full],
    [await garden(false), manual],
  ])
    assert.deepEqual(
      compareSurveys(a, b).changes.filter((p) => p.type === '坡道'),
      [],
    );
  for (const incline of ['single', 'blocked'])
    assert.deepEqual(ramps((await garden(incline)).features), []);
});

test('CSV 里损坏的寻路数值不能当作空白补出坡道', async () => {
  const source = terrainFile({ ramp: true });
  for (const bad of ['NaN', '999.2', '0x1', '?']) {
    const csv = source
      .split('\n')
      .map((line) => {
        if (!line.startsWith('406,213,')) return line;
        const fields = line.split(',');
        fields[9] = bad;
        return fields.join(',');
      })
      .join('\n');
    const { survey } = await importSnapshot({ csv });
    assert.deepEqual(survey?.ramps ?? [], [], bad);
  }
});

test('完整直坡同样须由整块干地支撑，普通断崖不自动生成设施', async () => {
  const { island, survey } = await snapshot({ csv: terrainFile({ ramp: true }) });
  assert.equal(ramps(importFeatures(island, survey)).length, 1);
  for (const [x, z] of [
    [407, 212],
    [408, 213],
    [409, 212],
  ]) {
    for (const field of [0, 1, 2]) {
      const i = 3 * idx(x, z) + field,
        original = island.shapes[i];
      island.shapes[i] = [1, 3, 4][field];
      assert.equal(ramps(importFeatures(island, survey)).length, 0);
      island.shapes[i] = original;
    }
  }
});

test('并排同向的两列先核对宽度，可合为一座宽坡或分别确认两座窄坡', async () => {
  const data = await snapshot({ csv: terrainFile({ ramp: true, lanes: 2 }) });
  const { island, terrain, features, survey } = data;
  const list = ramps(features);
  assert.equal(list.length, 2);
  assert.equal(defaultChoices(list).size, 0);
  assert.equal(
    survey.ramps.some((p) => p.neighbor),
    false,
  );
  const [a, b] = list;
  const choose = (x, y) =>
    assessImport(
      island,
      fresh(),
      list,
      new Map([
        [a.key, x],
        [b.key, y],
      ]),
    );
  assert.equal(choose('auto', 'auto').accepted.length, 0);
  assert.deepEqual(choose().manual, new Set([a.key, b.key]));
  for (const [x, y, peer] of [
    ['grass2', undefined, b],
    [undefined, 'fluorite2', a],
  ]) {
    const { plan, accepted, covered, problems } = choose(x, y);
    assert.deepEqual(covered, new Set([peer.key]));
    assert.equal(problems.size, 0);
    assert.deepEqual(plan.structures, [
      { kind: 'ramp', style: x ? 'grass' : 'fluorite', turn: 1, w: 2, d: 3, x: 406, z: 213 },
    ]);
    const project = createProject(terrain, '并排坡道', 'import', [], accepted);
    assert.deepEqual(readProject(writeProject(project)).boards[0].plan.structures, plan.structures);
  }
  assert.deepEqual(
    choose('log', 'log')
      .plan.structures.map((s) => s.z)
      .sort(),
    [213, 214],
  );
  assert.equal(choose('log', 'grass2').accepted.length, 1);
  assert.equal(choose('grass2', 'mark').accepted.length, 1);
  const single = await snapshot({ csv: terrainFile({ ramp: true }) });
  assert.deepEqual(
    compareSurveys(single, data).changes.filter((p) => p.type === '坡道'),
    [],
  );
});

test('宽坡重查两列地基，缺测列不能借相邻完整列跳过支撑复核', async () => {
  const { island, features } = await snapshot({
    csv: terrainFile({ ramp: true, lanes: 2, missing: 1 }),
  });
  const list = ramps(features);
  const full = list.find((p) => !p.missing);
  assert.equal(full.neighbor.missing, true);
  const choose = (symbol) => assessImport(island, fresh(), list, new Map([[full.key, symbol]]));
  assert.equal(choose('grass2').accepted.length, 1);
  island.sources[idx(407, 212)] = heightSource.navigation;
  assert.equal(choose('log').accepted.length, 1);
  assert.equal(choose('grass2').accepted.length, 0);
  assert.match(choose('grass2').problems.get(full.key), /缺测/);
});

test('三列以上的并排候选可以分组，南北向的台阶沿 X 居中', async () => {
  const { island, features } = await snapshot({ csv: terrainFile({ ramp: true, lanes: 3 }) });
  const list = ramps(features);
  assert.equal(defaultChoices(list).size, 0);
  const selected = assessImport(
    island,
    fresh(),
    list,
    new Map(list.map((p) => [p.key, { 213: 'log', 214: 'stone2' }[p.z]])),
  );
  assert.deepEqual(selected.plan.structures.map((s) => [s.z, s.w]).sort(), [
    [213, 1],
    [214, 2],
  ]);
  const north = await garden(true);
  const [p] = north.survey.ramps;
  const both = ramps(
    importFeatures(north.island, { ...north.survey, ramps: [p, { ...p, x: p.x + 1 }] }),
  );
  assert.equal(both.length, 2);
  for (const entry of both) {
    const { plan } = assessImport(north.island, fresh(), both, new Map([[entry.key, 'fluorite2']]));
    assert.deepEqual([plan.structures[0].x, plan.structures[0].w], [p.x, 2]);
  }
});
