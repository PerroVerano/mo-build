import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { page } from '../scripts/paths.js';
import { createIsland, idx, N, heightSource } from '../src/core/island.js';
import { createAgent } from '../src/core/agent.js';
import { createProject, readMap, readProject, writeProject } from '../src/core/project.js';
import { importTerrain } from '../src/core/terrain.js';
import { terrainFile, header } from './fixtures/terrain.js';

const reference = readMap(readFileSync(page, 'utf8'));
const csv = readFileSync(new URL('../data/岛屿层高-V2.csv', import.meta.url), 'utf8');

function smallIsland() {
  const shapes = new Uint8Array(N * 3),
    sources = new Uint8Array(N);
  for (let x = 400; x <= 449; x++)
    for (let z = 200; z <= 239; z++) {
      const beach = z === 200 || (z === 239 && x === 449);
      const i = idx(x, z);
      shapes.set(beach ? [2, 2, 0] : [3, 0, 2], 3 * i);
      sources[i] = heightSource.navigation;
    }
  return createIsland(shapes, sources);
}

test('导入地形使用独立底图，开启参考层且不产生手绘或图层步骤', () => {
  const source = smallIsland();
  const doc = createProject(source, '海风', 'import');
  assert.equal(doc.settings.original, true);
  assert.ok(!doc.boards[0].plan.h.some(Boolean));
  assert.equal(doc.boards[0].stack.steps.length, 0);
  assert.deepEqual(doc.terrain.shapes, source.shapes);
  assert.notEqual(doc.terrain.shapes, source.shapes);
  assert.notEqual(doc.terrain.sources, source.sources);
  const saved = writeProject(doc);
  const reopened = readProject(saved, reference.shapes);
  assert.deepEqual(reopened, doc);
  assert.equal(writeProject(reopened), saved);
  reopened.settings.original = false;
  assert.deepEqual(readProject(writeProject(reopened), reference.shapes).terrain, doc.terrain);
  const blank = createProject(reference, '空白');
  assert.ok(!blank.terrain && !blank.settings.original);
  assert.throws(() => createProject(reference, '不支持', 'town'), /新建/);
});

test('导入项目重开时校验内嵌数据和本岛固定用地，不回退到内置岛', () => {
  const raw = JSON.parse(writeProject(createProject(smallIsland(), '海风', 'import')));
  assert.equal(typeof raw.map, 'object');
  const load = (map, lots = raw.lots) =>
    readProject(JSON.stringify({ ...raw, map, lots }), reference.shapes);
  assert.throws(() => load({ ...raw.map, sources: '' }), /长度/);
  assert.throws(() => load({ ...raw.map, shapes: null }), /长度/);
  for (const [key, i, value] of [
    ['shapes', 3 * idx(405, 226), 4],
    ['shapes', 3 * idx(405, 226) + 1, 12],
    ['shapes', 3 * idx(405, 226) + 2, 8],
    ['shapes', 3 * idx(405, 226), 1],
    ['shapes', 3 * idx(375, 226) + 1, 3],
    ['sources', idx(405, 226), 0],
    ['sources', idx(405, 226), 255],
  ]) {
    const bytes = Buffer.from(raw.map[key], 'base64');
    bytes[i] = value;
    assert.throws(
      () => load({ ...raw.map, [key]: bytes.toString('base64') }),
      /地形|底图|层高|内陆/,
    );
  }
  assert.throws(() => load(raw.map, [[360, 250, 1, 1], raw.lots[1]]), /固定用地/);
});

test('导入地形的轮廓、内陆矩形和 Agent 可编辑区来自当前岛', () => {
  const island = smallIsland();
  const doc = createProject(island, '海风', 'import');
  const agent = createAgent(island);
  const env = { page: 'main', plan: doc.boards[0].plan, ref: true };
  const task = agent.context(env, 'island');
  const whole = task.state;
  assert.match(
    task.instructions.find((s) => s.includes('referenceEstimate')),
    /寻路/,
  );
  const land = agent.context(env, 'inland').state;
  assert.deepEqual(whole.box, [400, 200, 50, 40]);
  assert.equal(whole.editableCount, 1412);
  assert.deepEqual(land.box, [400, 201, 50, 39]);
  assert.equal(land.editableCount, 1361);
  assert.deepEqual(island.bounds[2], [400, 448, 201, 239]);
  assert.equal(island.inlandArea, 1949);
  assert.ok(!agent.allowed('inland', land.box, 449, 239));
  assert.ok(agent.allowed('inland', land.box, 449, 238));
});

test('与随附 CSV 完全匹配才复用这座岛的校准，保持待定来源', async () => {
  const exact = await importTerrain('\uFEFF' + csv.replaceAll('\r\n', '\n'), reference);
  assert.ok(exact.calibrated);
  assert.deepEqual(exact.shapes, reference.shapes);
  assert.deepEqual(exact.sources, reference.sources);
  assert.equal(exact.sources[idx(452, 228)], heightSource.cellWater);
  assert.equal(exact.sources[idx(458, 240)], heightSource.uncovered);
});

test('海岸变化且原始内陆逐格相同时，可明确选择只沿用内陆校准，任一内陆高度变化均不可用', async () => {
  const { calibrateInterior } = await import('../src/core/terrain.js');
  const newer = csv.replace('491,296,nav,,,,,,,-0.3,0,', '491,296,nav,,,,,,,-0.6,-1,');
  const independent = await importTerrain(newer, reference);
  assert.equal(independent.calibrated, false);
  assert.equal(independent.inlandMatch, true);
  const water = idx(452, 228),
    shore = idx(491, 296);
  assert.equal(independent.sources[water], heightSource.navigation);
  assert.notEqual(independent.shapes[3 * shore], reference.shapes[3 * shore]);
  const calibrated = calibrateInterior(independent, reference);
  assert.equal(calibrated.sources[water], heightSource.cellWater);
  assert.equal(independent.sources[water], heightSource.navigation);
  assert.notEqual(calibrated.shapes, reference.shapes);
  for (let i = 0; i < N; i++) {
    const expected = independent.shapes[3 * i] === 3 ? reference : independent;
    assert.equal(calibrated.sources[i], expected.sources[i]);
    for (let j = 0; j < 3; j++)
      assert.equal(calibrated.shapes[3 * i + j], expected.shapes[3 * i + j]);
  }
  const changed = await importTerrain(
    newer.replace('425,216,nav,,,,,,,0.6,1,', '425,216,nav,,,,,,,1.2,2,'),
    reference,
  );
  assert.equal(changed.inlandMatch, false);
  assert.throws(() => calibrateInterior(changed, reference), /内陆/);
});

test('其他岛独立重建四角、海岸、内陆、补面和地板材质，不带入 V2 的瀑布', async () => {
  const data = await importTerrain(terrainFile(), reference);
  assert.ok(!data.calibrated);
  const { shapes, sources } = data;
  const at = (x, z) => Array.from(shapes.subarray(idx(x, z) * 3, idx(x, z) * 3 + 3));
  assert.deepEqual(at(425, 241), [0, 0, 0]);
  assert.deepEqual(at(425, 200), [2, 2, 0]);
  assert.deepEqual(at(409, 209), [3, 0, 2]);
  assert.equal(sources[idx(409, 209)], heightSource.uncovered);
  assert.deepEqual(at(401, 237), [3, 4, 2]);
  assert.deepEqual(at(402, 237), [3, 1, 2]);
  assert.deepEqual(at(439, 228), [3, 3, 0]);
  assert.deepEqual(at(440, 228), [3, 0, 1]);
  assert.deepEqual(at(439, 229), [3, 0, 2]);
  assert.deepEqual(at(440, 229), [3, 0, 3]);
  assert.equal(sources[idx(439, 228)], heightSource.corner);
  assert.deepEqual(at(452, 228), [0, 0, 0]);
  const different = csv.replace('425,216,nav,,,,,,,0.6,1,', '425,216,nav,,,,,,,1.2,2,');
  const generic = await importTerrain(different, reference);
  assert.ok(!generic.calibrated);
  assert.equal(generic.shapes[idx(425, 216) * 3 + 2], 2);
  assert.equal(generic.sources[idx(452, 228)], heightSource.navigation);
  assert.equal(generic.shapes[idx(452, 228) * 3 + 1], 0);
  assert.equal(generic.sources.filter((v) => v === heightSource.corner).length, 12107);
  for (let i = 0; i < N; i++) {
    assert.equal(generic.shapes[i * 3], reference.shapes[i * 3]);
    if (reference.sources[i] === heightSource.corner) {
      assert.equal(generic.shapes[i * 3 + 1], reference.shapes[i * 3 + 1]);
      assert.equal(generic.shapes[i * 3 + 2], reference.shapes[i * 3 + 2]);
    }
  }
});

test('未识别的铺装仅跳过该材质，保留地形和相邻农田', async () => {
  const other = terrainFile().replace(',12,0,0,0,0,0,0,1', ',999,0,0,0,0,0,0,1');
  const { shapes, ignoredRoads } = await importTerrain(other, reference);
  assert.equal(ignoredRoads, 1);
  const i = idx(401, 237) * 3;
  assert.deepEqual(Array.from(shapes.subarray(i, i + 6)), [3, 0, 2, 3, 1, 2]);
});

test('误选 CSV、越界、重复、共享角点冲突和不完整的岛都不能新建', async () => {
  const source = terrainFile();
  for (const [invalid, error] of [
    ['X,Z,高\n1,2,0', /表头|列/],
    [header + '\n0,1,nav', /列|行/],
    [source.replace('425,241', '515,241'), /坐标/],
    [source + '\n' + source.split('\n')[1], /重复/],
    [source.replace('edge,0,3,0,1,2,3', 'edge,0,3,0,1,2,8'), /角点|高度|层高/],
    [source.replace('402,237,flat,2,2,2,2,2,2', '402,237,flat,1,1,1,1,1,1'), /共享角点/],
    [source.split('\n').slice(0, 45).join('\n'), /固定用地|广场/],
    [source.replace('0.6,-1', '0.6,9'), /寻路/],
    [source.replace('439,229,edge', '439,229,other'), /来源/],
    [' '.repeat(4 * 1024 * 1024 + 1), /过大|超过/],
  ])
    await assert.rejects(importTerrain(invalid, reference), error);
});
