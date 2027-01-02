import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { cacheTable } from '../src/core/cache/read.js';
import { importCheckTerrain } from '../src/core/terrain.js';
import { createIsland, fresh, heightSource, idx, W, N } from '../src/core/island.js';
import { itemPosition } from '../src/core/construction.js';
import { compareTerrain } from '../src/core/builder/compare.js';
import { waterChanges, waterSurvey } from '../src/core/builder/water.js';
import { gridFile, residentialGameFiles } from './fixtures/game.js';

const a = idx(399, 244);
function site() {
  const shapes = new Uint8Array(3 * N),
    sources = new Uint8Array(N);
  for (let x = 360; x <= 455; x++)
    for (let z = 195; z < 267; z++) {
      const i = idx(x, z);
      shapes[i * 3] = 3;
      sources[i] = heightSource.corner;
    }
  const terrain = createIsland(shapes, sources);
  const guide = { plan: fresh(), island: terrain, ref: false };
  const water = (i, h = 0, source = heightSource.corner) => {
    shapes.set([3, 3, h], 3 * i);
    sources[i] = source;
  };
  function get(planned = false, options = {}, markers = {}) {
    return waterSurvey(compareTerrain(guide, terrain, options), markers, planned);
  }
  return { terrain, plan: guide.plan, water, get };
}
test('缓存按原始 X/Z 落点读取四层，缺少文件与已知空层分开，CSV 全零仅作待核', async () => {
  const files = Object.values(residentialGameFiles());
  const point = idx(405, 225);
  const input = cacheTable([
    ...files,
    gridFile(3, [
      [405, 225],
      [404, 225],
    ]),
    gridFile(4, []),
    gridFile(0, [[401, 201]]),
  ]);
  const { markers } = await importCheckTerrain(input);
  assert.deepEqual(markers, {
    Fishing: [point - 1, point],
    Cliff: [],
    RiverBank: null,
    SeaCatchingArea: [idx(401, 201)],
  });
  const csv = await importCheckTerrain({ csv: input.csv });
  assert.deepEqual(csv.markers, { ...markers, Cliff: null });
  const bad = input.csv.replace(/^(405,225,[^\n]+),1,0,(\d),(\d)$/m, '$1,7,0,$2,$3');
  assert.notEqual(bad, input.csv);
  assert.equal((await importCheckTerrain({ csv: bad })).markers.Fishing, null);
});
test('随仓 V2 地块坐标范围覆盖海区。原始钓鱼区同坐标有水面证据的只有 139 个', async () => {
  const csv = readFileSync('data/岛屿层高-V2.csv', 'utf8');
  const { markers, terrain } = await importCheckTerrain({ csv });
  const ranges = {};
  for (const [key, values] of Object.entries(markers)) {
    const xs = values.map((i) => itemPosition(i).x),
      zs = values.map((i) => itemPosition(i).z);
    ranges[key] = [
      values.length,
      Math.min(...xs),
      Math.max(...xs),
      Math.min(...zs),
      Math.max(...zs),
    ];
  }
  assert.deepEqual(ranges, {
    Fishing: [192, 360, 456, 200, 281],
    RiverBank: [2086, 354, 464, 191, 287],
    Cliff: [371, 355, 483, 184, 286],
    SeaCatchingArea: [4616, 321, 514, 132, 310],
  });
  assert.equal(
    markers.Fishing.filter(
      (i) => terrain.sources[i] === heightSource.corner && terrain.shapes[3 * i + 1] === 3,
    ).length,
    139,
  );
});
test('同层四邻成池。对角不连，挖开再填回时按新水面分组，未改造部分沿用实景', () => {
  const { water, get, terrain, plan } = site();
  water(a);
  water(a + 2);
  water(a + 3 + W);
  const markers = { Fishing: [a, a + 2] };
  const snapshot = get(false, {}, markers);
  assert.equal(snapshot.pools.length, 3);
  assert.equal(snapshot.pools[0].shore, 4);
  assert.equal(snapshot.pools[0].banks.length, 3);
  assert.ok(
    !snapshot.pools[0].banks.includes(a + 1),
    '相邻两池间仅一格宽，放不下四角等高的完整地板格',
  );
  assert.deepEqual(snapshot.pools[0].candidates, [a]);
  assert.equal(snapshot.historical, false);
  plan.ground[a + 1] = 3;
  const linked = get(true, {}, markers);
  assert.deepEqual(
    linked.pools.map((p) => p.cells.length),
    [3, 1],
  );
  assert.equal(linked.pools[0].shore, 8);
  assert.equal(linked.historical, true);
  assert.equal(linked.changes, 1);
  assert.equal(linked.pools[0].fishing, 2);
  assert.equal(terrain.shapes[3 * (a + 1) + 1], 0);
  water(a + 1);
  plan.ground[a + 1] = 0;
  plan.h[a + 1] = 8;
  assert.deepEqual(
    get().pools.map((p) => p.cells.length),
    [3, 1],
  );
  assert.deepEqual(
    get(true).pools.map((p) => p.cells.length),
    [1, 1, 1],
  );
  assert.equal(snapshot.pools.length, 3);
});
test('同一瀑布的上下游分层记录，保留两侧方向，框选只过滤列表不切断岸线', () => {
  const { water, get, plan } = site();
  for (const i of [a, a + 1, a + 2]) {
    water(i, 2);
    water(i - W);
    water(i + W, 1);
  }
  const view = get(false, { selection: { ...itemPosition(a), w: 1, d: 1 } });
  const high = view.byIndex.get(a);
  assert.equal(high.height, 2);
  assert.equal(high.cells.length, 3);
  assert.equal(view.visible.length, 1);
  assert.equal(view.visible[0], high);
  assert.equal(high.downstream.length, 2);
  assert.deepEqual(high.downstream.map((n) => view.pools[n - 1].height).sort(), [0, 1]);
  assert.deepEqual(view.byIndex.get(a - W).upstream, [high.id]);
  assert.equal(view.byIndex.get(a - W).downstream.length, 0);
  for (const i of [a, a + 1, a + 2]) {
    plan.ground[i] = 3;
    plan.h[i] = 1;
  }
  const changed = get(true);
  assert.equal(changed.pools.length, 2);
  assert.equal(changed.byIndex.get(a).cells.length, 6);
  assert.equal(changed.historical, true);
});
test('缺钓鱼区文件、推算水面、实景过期、岸边空间不足均保持待核。落在水格上的标记也不产生实测点', () => {
  const { water, get, plan, terrain } = site();
  water(a);
  const empty = get();
  assert.equal(empty.pools[0].fishing, null);
  assert.equal(empty.pools[0].pending, false);
  for (const i of [a - 1, a + 1, a - W, a + W]) terrain.sources[i] = heightSource.navigation;
  const uncertain = get(false, {}, { Fishing: [a] });
  assert.deepEqual(uncertain.pools[0].banks, []);
  assert.deepEqual(uncertain.pools[0].candidates, []);
  assert.equal(uncertain.pools[0].pending, true);
  assert.equal(uncertain.pools[0].fishing, 1);
  assert.equal(get(false, { stale: true }).historical, true);
  water(a, 0, heightSource.water);
  plan.h[a] = 1;
  assert.equal(get(true).historical, true);
  assert.equal(get(false).pools[0].pending, true);
});
test('平地池、高地池、瀑布下游和相邻独立池的岸边空间与落差可逐项回看', () => {
  const { water, get, terrain, plan } = site();
  water(a);
  const side = a + 1;
  assert.ok(get().pools[0].banks.includes(side));
  plan.h[side] = 1;
  assert.equal(get(true).pools[0].banks.includes(side), false);
  assert.equal(get(false).pools[0].banks.includes(side), true);
  plan.h[side] = 0;
  for (let z = -3; z <= 3; z++)
    for (let x = -3; x <= 3; x++) terrain.shapes[(a + x + z * W) * 3 + 2] = 2;
  const raised = get().pools[0];
  assert.equal(raised.height, 2);
  assert.equal(raised.banks.length, 4);
  water(a + W, 1);
  water(a + 2 * W + 1, 1);
  const { pools, byIndex } = get();
  assert.equal(pools.length, 3);
  assert.equal(byIndex.get(a + W).upstream.length, 1);
  assert.equal(byIndex.get(a + 2 * W + 1).upstream.length, 0);
});

test('只选两池之间一格，按重叠水面识别合并与分开，不能用重排后的水体编号配对', () => {
  const { water, plan, get } = site();
  water(a);
  water(a + 2);
  water(a + 15);
  const opt = { selection: { ...itemPosition(a + 1), w: 1, d: 1 } };
  plan.ground[a + 1] = 3;
  const before = get(false, opt),
    after = get(true, opt);
  assert.equal(before.visible.length, 0);
  const joined = waterChanges(before, after);
  assert.equal(joined.length, 1);
  assert.equal(joined[0].kind, '合并');
  assert.deepEqual([joined[0].before.pools, joined[0].after.pools], [2, 1]);
  assert.deepEqual([joined[0].before.area, joined[0].after.area], [2, 3]);
  assert.deepEqual(joined[0].added, [a + 1]);
  assert.equal(joined[0].cells[0], a + 1);
  water(a + 1);
  plan.ground[a + 1] = 0;
  plan.h[a + 1] = 8;
  const [split] = waterChanges(get(false, opt), get(true, opt));
  assert.equal(split.kind, '分开');
  assert.deepEqual(split.filled, [a + 1]);
  assert.deepEqual([split.before.area, split.after.area], [3, 2]);
  assert.equal(waterChanges(get(false), get(true)).length, 1);
});
test('水面完全消失、新挖、水位变化和仅挤占岸边空间可分别追溯，未变的池子不列入', () => {
  const { water, plan, get } = site();
  water(a);
  water(a + 8, 1);
  water(a + 16);
  water(a + 30);
  assert.deepEqual(waterChanges(get(), get(true)), []);
  plan.h[a] = 8;
  plan.ground[a + 8] = 3;
  plan.h[a + 8] = 2;
  plan.h[a + 17] = 1;
  plan.ground[a + 24] = 3;
  const rows = waterChanges(get(), get(true));
  assert.equal(rows.length, 4);
  const take = (kind) => rows.find((r) => r.kind === kind);
  assert.deepEqual(take('填平').filled, [a]);
  assert.deepEqual(take('新挖').added, [a + 24]);
  assert.deepEqual(take('水位变化').levels, [a + 8]);
  assert.deepEqual(take('水位变化').before.heights, [1]);
  assert.deepEqual(take('水位变化').after.heights, [2]);
  const banks = take('岸边变化');
  assert.equal(banks.before.area, banks.after.area);
  assert.ok(banks.before.banks > banks.after.banks);
});
