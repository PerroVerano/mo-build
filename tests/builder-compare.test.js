import test from 'node:test';
import assert from 'node:assert/strict';
import { createIsland, fresh, heightSource, idx, N, W } from '../src/core/island.js';
import { checkIslandRange } from '../src/core/import/compare.js';
import { compareTerrain, surveyTime } from '../src/core/builder/compare.js';

function sample() {
  const shapes = new Uint8Array(N * 3);
  const sources = new Uint8Array(N);
  for (let x = 400; x < 410; x++)
    for (let z = 210; z < 220; z++) {
      const i = idx(x, z);
      shapes[3 * i] = 3;
      sources[i] = heightSource.corner;
    }
  const island = createIsland(shapes, sources);
  const plan = fresh();
  const guide = { island, plan, ref: false, box: { x: 400, z: 219, w: 10, d: 10 } };
  return { guide, plan, actual: { shapes: shapes.slice(), sources: sources.slice() } };
}

test('核对整座岛的内陆交并比，95% 允许继续，94% 和空范围停止', () => {
  const { guide, actual } = sample();
  const { island } = guide;
  for (let n = 0; n < 5; n++) actual.shapes[3 * idx(400 + n, 210)] = 2;
  assert.equal(checkIslandRange(island, actual), 0.95);
  actual.shapes[3 * idx(409, 210)] = 0;
  assert.throws(() => checkIslandRange(island, actual), /内陆范围/);
  assert.throws(() => checkIslandRange(actual, island), /内陆范围/);
  actual.shapes.fill(0);
  assert.throws(() => checkIslandRange(actual, actual), /内陆范围/);
});

function setCell(map, i, height, water = false, source = heightSource.corner) {
  map.shapes.set([3, water ? 3 : 0, height], i * 3);
  map.sources[i] = source;
}

test('5 × 5 中的 5 格山水全对仍会发现平地多水，缺测不算完成，未画不算目标', () => {
  const { guide, plan, actual } = sample();
  guide.box = { x: 402, z: 217, w: 5, d: 5 };
  const a = idx(402, 217),
    b = a + W;
  for (let n = 0; n < 5; n++) {
    if (n < 3) plan.h[a + n] = 2;
    else plan.ground[a + n] = 3;
    setCell(actual, a + n, n < 3 ? 2 : 0, n >= 3);
  }
  plan.h[b] = 8;
  setCell(actual, b, 0, true);
  const first = compareTerrain(guide, actual);
  assert.deepEqual(first.counts, { matched: 5, different: 1, pending: 0, aligned: 0, rework: 0 });
  assert.equal(first.cells.at(-1).kind, 'extraWater');
  setCell(actual, b, 0, false, heightSource.uncovered);
  const unknown = compareTerrain(guide, actual, { previous: first });
  assert.deepEqual(unknown.counts, { matched: 5, different: 0, pending: 1, aligned: 0, rework: 0 });
  setCell(actual, b, 0);
  const done = compareTerrain(guide, actual, { previous: first });
  assert.deepEqual(done.counts, { matched: 6, different: 0, pending: 0, aligned: 1, rework: 0 });
  assert.equal(done.cells.at(-1).change, 'aligned');
  setCell(actual, b, 1);
  assert.equal(compareTerrain(guide, actual, { previous: done }).counts.rework, 1);
  plan.h[b] = 0;
  assert.equal(compareTerrain(guide, actual, { previous: done }).cells.length, 5);
});

test('同一格水陆和层高都有差异时只计一次，保留实际高度、目标高度与坐标', () => {
  const { guide, plan, actual } = sample();
  const i = idx(402, 215);
  plan.h.set([2, 2, 3, 3, 8], i);
  plan.ground.set([0, 0, 3, 3, 0], i);
  setCell(actual, i, 0);
  setCell(actual, i + 1, 3);
  setCell(actual, i + 2, 1);
  setCell(actual, i + 3, 0, true);
  setCell(actual, i + 4, 1, true);
  const result = compareTerrain(guide, actual);
  assert.deepEqual(
    result.cells.map((c) => c.kind),
    ['low', 'high', 'missingWater', 'waterLevel', 'extraWater'],
  );
  assert.equal(result.counts.different, 5);
  const c = result.cells[2];
  assert.deepEqual(
    [c.x, c.z, c.target.height, c.actual.height, c.target.water, c.actual.water],
    [404, 215, 3, 1, true, false],
  );
});

test('只采信原始角点，原地形开关仅影响未指定高度，覆盖变化不算返工', () => {
  const { guide, plan, actual } = sample();
  const a = idx(402, 215);
  plan.ground[a] = 3;
  setCell(guide.island, a, 2);
  setCell(actual, a, 2, true);
  const flat = compareTerrain(guide, actual);
  assert.equal(flat.cells[0].kind, 'waterLevel');
  guide.ref = true;
  const same = compareTerrain(guide, actual, { previous: flat });
  assert.equal(same.cells[0].kind, 'matched');
  assert.equal(same.counts.aligned, 0);
  for (const source of [
    heightSource.navigation,
    heightSource.water,
    heightSource.ambiguous,
    heightSource.uncovered,
    0,
  ]) {
    setCell(actual, a, 2, true, source);
    const uncertain = compareTerrain(guide, actual, { previous: same });
    assert.equal(uncertain.counts.pending, 1);
    assert.equal(uncertain.counts.rework, 0);
  }
  setCell(actual, a, 2, true);
  setCell(guide.island, a, 2, false, heightSource.land);
  assert.equal(compareTerrain(guide, actual).counts.pending, 1);
  setCell(guide.island, a, 2, false, 0);
  assert.equal(compareTerrain(guide, actual).counts.pending, 1, '原地形缺测时不能用默认高度判定');
  setCell(guide.island, a, 2, false, heightSource.generated);
  assert.equal(compareTerrain(guide, actual).counts.matched, 1, '随机底图的高度由设计指定');
  plan.h[a] = 2;
  assert.equal(compareTerrain(guide, actual).counts.matched, 1);
  assert.equal(compareTerrain(guide, actual, { stale: true }).counts.pending, 1);
});

test('待核的推算和缺测即使数值相同也分开提示', () => {
  const { guide, plan, actual } = sample();
  const i = idx(402, 215);
  plan.h.set([1, 1, 1], i);
  setCell(actual, i, 1, false, heightSource.land);
  setCell(actual, i + 1, 1, false, heightSource.uncovered);
  setCell(actual, i + 2, 1, false, heightSource.uncovered);
  const report = compareTerrain(guide, actual);
  assert.equal(report.counts.pending, 3);
  assert.deepEqual(
    report.groups.map((g) => g.cells.length),
    [1, 2],
  );
});

test('仅核对放置范围内指定的地形，跨区支撑、固定区、装饰与用地提示不进入分母', () => {
  const { guide, plan, actual } = sample();
  const a = idx(402, 215);
  guide.box = { x: 402, z: 215, w: 5, d: 3 };
  guide.island.lots = [[404, 215, 1, 1]];
  plan.h.set([1, 1, 1, 1, 1, 1, 1], a - 1);
  plan.ground[a + W] = 7;
  plan.ground[a + W + 1] = 1;
  plan.cut[a + W + 1] = 1;
  plan.items.push({ id: 'tree', x: 405, z: 214, w: 1, d: 1, turn: 0 });
  const before = structuredClone(plan);
  const all = compareTerrain(guide, actual);
  assert.deepEqual(
    all.cells.map((c) => c.x),
    [402, 403, 405, 406],
  );
  assert.deepEqual([all.manual.roads, all.manual.trims, all.manual.items], [1, 1, 1]);
  const chosen = compareTerrain(guide, actual, { selection: { x: 403, z: 215, w: 2, d: 1 } });
  assert.deepEqual(
    chosen.cells.map((c) => c.x),
    [403],
  );
  assert.equal(chosen.manual.items, 0);
  assert.equal(chosen.manual.roads, 0);
  assert.deepEqual(plan, before);
  const none = compareTerrain(guide, actual, { selection: { x: 402, z: 214, w: 1, d: 1 } });
  assert.equal(none.cells.length, 0);
});

test('按四邻、差异种类及层高分组，对角和不同高程不混成一片', () => {
  const { guide, plan, actual } = sample();
  const a = idx(402, 215);
  plan.h.set([1, 1, 2], a);
  plan.h[a + 2 + W] = 1;
  plan.h[a + 2 + W * 2] = 1;
  const report = compareTerrain(guide, actual);
  assert.deepEqual(
    report.groups.map((g) => g.cells.map((c) => c.i)),
    [[a, a + 1], [a + 2], [a + 2 + W, a + 2 + 2 * W]],
  );
  assert.deepEqual(report.groups[0].box, { x: 402, z: 215, w: 2, d: 1 });
});

test('时间只用于提示和防止旧实景覆盖新进展，ZIP 打包时间不能证明游戏内容已更新', () => {
  const t = 1800000000000;
  const old = surveyTime({ terrain: t, nav: t + 1 }, t + 100000, t + 120000);
  assert.equal(old.stale, true);
  assert.match(old.warning, /上次/);
  assert.equal(surveyTime({ terrain: t, nav: t + 120000 }, null, t + 120000).stale, true);
  assert.equal(surveyTime({ terrain: t, nav: t + 1 }, null, t + 1000).stale, false);
  const unknown = surveyTime(undefined, t, t + 120000);
  assert.equal(unknown.stale, false);
  assert.match(unknown.warning, /无法确认/);
  assert.match(surveyTime({ terrain: t }, null, t + 86400001).warning, /24 小时/);
});

test('桥下水面照常核对，设施及水下路面仍需人工确认，边缘用地不增加施工目标', () => {
  const { guide, plan, actual } = sample();
  const a = idx(403, 215);
  plan.h[idx(400, 214)] = 8;
  plan.ground[a] = 3;
  plan.coveredRoad[a] = 2;
  plan.cut[a] = 1;
  plan.structures.push({ kind: 'bridge', style: 'wood', x: 403, z: 214, turn: 0, w: 1, d: 3 });
  setCell(actual, a, 0, true);
  const result = compareTerrain(guide, actual);
  assert.deepEqual(
    result.cells.map((c) => c.i),
    [a],
  );
  assert.deepEqual(result.manual, { items: 0, structures: 1, roads: 1, trims: 2 });
  assert.equal(result.counts.matched, 1);
  const partial = compareTerrain(guide, actual, { selection: { x: 403, z: 215, w: 1, d: 1 } });
  assert.deepEqual(partial.manual, { items: 0, structures: 0, roads: 0, trims: 1 });
});

test('已放置组件的行列和全岛坐标看同一个目标，切换项目和蓝图不沿用上一份达标状态', async () => {
  const { terrainSnapshot } = await import('../scripts/terrain.js');
  const { exampleProject } = await import('../src/core/example.js');
  const { boardGuide } = await import('../src/core/builder/guide.js');
  const { writeProject } = await import('../src/core/project.js');
  const { contains } = await import('../src/core/components.js');
  const reference = terrainSnapshot(),
    project = exampleProject(reference.shapes);
  const board = project.boards[0],
    instance = board.plan.instances[0];
  const original = writeProject(project);
  const guide = boardGuide(project, board, reference, false, instance);
  const world = compareTerrain(guide, reference);
  assert.ok(world.cells.length > 100);
  assert.ok(world.cells.every((c) => contains(instance, c.x, c.z)));
  const local = compareTerrain({ ...guide, local: true, instance: true }, reference, {
    previous: world,
  });
  assert.deepEqual(local.cells, world.cells);
  assert.equal(writeProject(project), original);

  const { guide: g, plan, actual } = sample();
  plan.h[idx(404, 215)] = 8;
  const done = compareTerrain(g, actual);
  setCell(actual, idx(404, 215), 1);
  const other = compareTerrain({ ...g, plan: structuredClone(plan) }, actual, { previous: done });
  assert.equal(other.counts.rework, 0);
  assert.equal(other.counts.different, 1);
});
