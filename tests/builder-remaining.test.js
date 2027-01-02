import assert from 'node:assert/strict';
import test from 'node:test';
import { createIsland, fresh, heightSource, idx, W, N } from '../src/core/island.js';
import { boardGuide, buildFrame, arrange } from '../src/core/builder/guide.js';
import { compareTerrain } from '../src/core/builder/compare.js';
import { remainingGuide } from '../src/core/builder/remaining.js';
import { cellsIn } from '../src/core/builder/geometry.js';
import { floorKind, heightAt } from '../src/core/construction.js';
import { capturePart, placePart } from '../src/core/components.js';
import { progressFor } from '../src/renderer/builder/progress.js';
import { inspectPlan } from '../src/core/rules.js';
import { exampleProject } from '../src/core/example.js';
import { terrainSnapshot } from '../scripts/terrain.js';

const a = idx(400, 240);
function site() {
  const shapes = new Uint8Array(3 * N);
  const sources = new Uint8Array(N);
  for (let z = 200; z < 275; z++)
    for (let x = 350; x < 460; x++) {
      const i = idx(x, z);
      shapes[i * 3] = 3;
      sources[i] = heightSource.corner;
    }
  const terrain = { shapes, sources };
  const live = createIsland(shapes.slice(), sources.slice());
  const plan = fresh();
  const original = (ref = false, instance) =>
    boardGuide({ lots: live.lots, terrain }, { plan }, terrain, ref, instance);
  const set = (i, h, wet = false, source = heightSource.corner) => {
    live.shapes.set([3, wet ? 3 : 0, h], 3 * i);
    live.sources[i] = source;
  };
  const build = (guide = original(), options = {}, checked = () => false) =>
    remainingGuide(guide, compareTerrain(guide, live, options), checked);
  return { live, terrain, plan, set, original, build };
}
const actions = (guide) => guide.steps.map((s) => [s.kind, s.value]);
const final = (guide) => buildFrame(guide, guide.steps.length);

test('剩余按每次升降对照手动勾选，进度可逆且重读同一快照不累加', async () => {
  const { plan, original, build, set, live } = site();
  plan.h[a] = 3;
  set(a, 2);
  const guide = original(),
    manual = await progressFor({}, ['样例'], guide);
  manual.bind(guide);
  manual.toggle(0);
  manual.toggle(2);
  const changes = () => build(guide, {}, manual.covered);
  const left = changes();
  assert.deepEqual(actions(left), [['raise', 3]]);
  assert.equal(left.initial.h[a], 2);
  assert.equal(final(left).h[a], 3);
  assert.deepEqual(
    left.review.marked.map((r) => [r.kind, r.i, r.value]),
    [['raise', a, 3]],
  );
  assert.deepEqual(
    left.review.unmarked.map((r) => [r.kind, r.i, r.value]),
    [['raise', a, 2]],
  );
  assert.deepEqual(actions(changes()), actions(left));
  set(a, 4);
  const high = changes();
  assert.deepEqual(actions(high), [['lower', 3]]);
  assert.equal(high.initial.h[a], 4);
  assert.equal(live.shapes[3 * a + 2], 4);
  assert.equal(left.initial.h[a], 2);
  assert.deepEqual([...manual.done], [0, 2]);
  assert.equal(guide.plan, plan);
  set(a, 3);
  assert.equal(changes().steps.length, 0);
});

test('高地水先填后调高度再挖，平地多水只填一次。过期、推算或缺测不排操作', () => {
  const { plan, build, set } = site();
  plan.h[a] = 8;
  set(a, 0, true);
  plan.ground[a + 3] = 3;
  set(a + 3, 1, true);
  plan.h[a + 7] = 2;
  set(a + 7, 4, true, heightSource.navigation);
  const result = build();
  assert.deepEqual(actions(result), [
    ['fill', 1],
    ['fill', 0],
    ['lower', 0],
    ['water', 0],
  ]);
  assert.equal(result.initial.ground[a + 3], 3);
  assert.equal(buildFrame(result, 1).ground[a + 3], 0);
  assert.equal(final(result).ground[a], 0);
  assert.equal(final(result).ground[a + 3], 3);
  assert.equal(result.review.pending, 1);
  assert.equal(build(undefined, { stale: true }).totalUnits, 0);
  assert.equal(
    result.steps.some((s) => s.cells.includes(a + 7)),
    false,
  );
  set(a + 4, 4, true, heightSource.navigation);
  const held = build();
  assert.equal(
    held.steps.some((s) => s.cells.includes(a + 3)),
    false,
  );
  assert.ok(held.review.needs.some((row) => row.i === a + 4));
  set(a, 4, true, heightSource.uncovered);
  assert.equal(
    build().steps.some((s) => s.cells.includes(a)),
    false,
  );
});

test('同一笔做了一半后，三种编排及其不同笔宽都恰好覆盖实景缺口', () => {
  const { plan, build, set } = site();
  const expected = [];
  for (let r = 0; r < 8; r++)
    for (let c = 0; c < 9; c++) {
      const i = a + r * W + c;
      plan.h[i] = 1;
      if ((c < 4 || r === 3) && c !== 2) set(i, 1);
      else expected.push(i);
    }
  const left = build();
  for (const mode of ['area', 'learn', 'efficient'])
    for (const width of [1, 2, 3]) {
      const arranged = arrange(left, mode, width);
      const ids = new Map();
      for (const step of arranged.steps) {
        assert.equal(step.kind, 'raise');
        assert.deepEqual(cellsIn(step.rects).sort(), step.cells.slice().sort());
        step.units.forEach((unit, k) => ids.set(unit, step.cells[k]));
        if (mode === 'efficient') for (const r of step.rects) assert.ok(r.sweep.width <= width);
      }
      assert.deepEqual(
        Array.from({ length: arranged.totalUnits }, (_, i) => ids.get(i)),
        expected,
      );
    }
});

test('框外地基不足只列前置，跨区地板要等四角就绪，待核支撑不铺路', () => {
  const { plan, build, set } = site();
  const selection = { x: 400, z: 240, w: 1, d: 1 };
  for (const d of [-1, 0, 1]) for (const e of [-W, 0, W]) plan.h[a + d + e] = 1;
  plan.h[a] = 4;
  const partial = build(undefined, { selection });
  assert.equal(partial.steps.length, 0);
  assert.ok(partial.review.needs.some((r) => r.i !== a && /地基/.test(r.reason)));
  for (const d of [-1, 0, 1]) for (const e of [-W, 0, W]) if (d || e) set(a + d + e, 1);
  assert.deepEqual(actions(build(undefined, { selection })), [
    ['raise', 1],
    ['raise', 2],
    ['raise', 3],
    ['raise', 4],
  ]);
  plan.h.fill(0);
  plan.ground[a] = 1;
  plan.paving[a] = 3;
  for (const j of [a, a + 1, a + W, a + W + 1]) plan.h[j] = 2;
  const clipped = build(undefined, { selection });
  assert.equal(
    clipped.steps.some((s) => s.kind === 'road'),
    false,
  );
  assert.ok(clipped.review.needs.some((r) => /地板/.test(r.reason)));
  const ready = arrange(build(), 'area');
  assert.equal(ready.steps.at(-1).kind, 'road');
  const dry = buildFrame(ready, ready.steps.length - 1);
  for (const i of [a, a + 1, a + W, a + W + 1])
    assert.equal(heightAt(dry, ready.island.shapes, ready.ref, i), 2);
  set(a + W, 2, false, heightSource.landHint);
  assert.ok(!build().steps.some((s) => s.kind === 'road'));
});

test('岸下铺装先于开挖，水面已经吻合时仅提示人工复核，不把水填掉重铺', () => {
  const { plan, set, build } = site();
  plan.ground[a] = 3;
  plan.coveredRoad[a] = 1;
  plan.paving[a] = 2;
  const guide = build();
  assert.deepEqual(
    guide.steps.map((s) => s.kind),
    ['underlay', 'road', 'water'],
  );
  assert.equal(floorKind(final(guide), a), 1);
  set(a, 0, true);
  const done = build();
  assert.ok(done.review.needs.some((r) => /水下|铺装/.test(r.reason)));
  assert.equal(done.steps.length, 0);
});

test('瀑布口只补缺口，双向核对仍覆盖两岸。组件外落点不平或缺测时先标出坐标', () => {
  const { plan, set, build, original } = site();
  for (let n = 0; n < 5; n++) {
    plan.h[a + n] = 2;
    if (n && n < 4) plan.ground[a + n] = 3;
    set(a + n, 2, n === 1 || n === 3);
  }
  const box = { x: 400, z: 240, w: 5, d: 1 };
  const guide = original();
  const result = build(guide, { selection: box });
  assert.deepEqual(
    result.steps.map((s) => s.kind),
    ['water', 'fall'],
  );
  assert.deepEqual(result.steps[0].cells, [a + 2]);
  assert.equal(result.steps[1].fall.sides.length, 2);
  set(a + W + 4, 1);
  const bad = build(guide, { selection: box });
  assert.ok(bad.review.needs.some((c) => c.i === a + W + 4 && /落点/.test(c.reason)));
  assert.equal(bad.steps.length, 0);
  set(a + W + 4, 0, false, heightSource.navigation);
  assert.equal(build(guide, { selection: box }).steps.length, 0);
});

test('实景只提供地形，已勾的路面、印花、物品和修边保留在起点，未勾的仍排入原有顺序', () => {
  const { plan, build, original, set } = site();
  for (const i of [a, a + 1, a + W]) {
    plan.ground[i] = 1;
    plan.paving[i] = 4;
  }
  plan.cut[a] = 1;
  plan.stamp[a] = 2;
  plan.items.push({ id: 'custom', name: '长椅', x: 405, z: 237, w: 1, d: 1, turn: 0 });
  const guide = original();
  assert.deepEqual(
    guide.steps.map((s) => s.kind),
    ['road', 'roadCut', 'stamp', 'item'],
  );
  const checked = new Set(guide.steps.filter((s) => s.kind !== 'roadCut').flatMap((s) => s.units));
  const left = build(guide, {}, ([unit]) => checked.has(unit));
  assert.deepEqual(actions(left), [['roadCut', 1]]);
  assert.equal(left.initial.paving[a], 4);
  assert.equal(floorKind(left.initial, a), 1);
  assert.equal(left.initial.stamp[a], 2);
  assert.equal(left.initial.cut[a], 0);
  assert.deepEqual(left.initial.items, plan.items);
  assert.equal(final(left).cut[a], 1);
  const done = build(guide, {}, () => true);
  assert.equal(done.initial.cut[a], 1);
  assert.equal(done.steps.length, 0);
  set(a + 1 + 1, 1);
  const blocked = build(guide);
  assert.equal(
    blocked.steps.some((s) => s.kind === 'roadCut'),
    false,
  );
  assert.ok(blocked.review.needs.some((n) => n.i === a && /修边/.test(n.reason)));
  assert.equal(plan.cut[a], 1);
});

test('已经勾过的水下铺装保持水陆证据，支撑将被重做时提醒复查已勾手工项', () => {
  const { plan, build, original, set } = site();
  plan.ground[a] = 3;
  plan.coveredRoad[a] = 1;
  plan.paving[a] = 2;
  set(a, 0, true);
  const checked = build(original(), {}, () => true);
  assert.equal(checked.initial.ground[a], 3);
  assert.equal(checked.initial.coveredRoad[a], 1);
  assert.equal(checked.initial.paving[a], 2);
  assert.equal(checked.steps.length, 0);
  plan.items.push({ id: 'custom', name: '长椅', x: 405, z: 237, w: 1, d: 1, turn: 0 });
  for (const i of [a + 5 + 4 * W, a + 6 + 4 * W, a + 5 + 3 * W, a + 6 + 3 * W]) plan.h[i] = 1;
  const changed = build(original(), {}, () => true);
  assert.equal(changed.initial.items.length, 0);
  assert.ok(changed.review.needs.some((n) => /已勾/.test(n.reason)));
});

test('放在岛上的组件只补自己的瀑布，组件外的落点只参与检查', () => {
  const { plan, terrain, live, set, build } = site();
  for (let n = 0; n < 5; n++) {
    plan.h[a + n] = 2;
    if (n && n < 4) plan.ground[a + n] = 3;
    set(a + n, 2, n === 1 || n === 3);
  }
  const part = capturePart(plan, { x: 400, z: 240, w: 5, d: 1 }, '薄瀑');
  const placed = placePart(createIsland(terrain.shapes), fresh(), part, { x: 400, z: 240 });
  assert.ok(placed.instance, placed.error);
  placed.plan.h[a + 11] = 2;
  const g = boardGuide({ lots: live.lots, terrain }, placed, terrain, false, placed.instance);
  const result = build(g);
  assert.deepEqual(
    result.steps.map((s) => s.kind),
    ['water', 'fall'],
  );
  assert.deepEqual(result.steps[0].cells, [a + 2]);
  assert.equal(result.steps[1].fall.sides.length, 2);
  set(a - W + 4, 1);
  const held = build(g);
  assert.equal(held.steps.length, 0);
  assert.ok(held.review.needs.some((n) => n.i === a - W + 4 && /范围外/.test(n.reason)));
});

test('实景中已有的地板横跨施工格时，先核实铺装再整地，旁边可独立动工', () => {
  const { plan, live, build } = site();
  live.shapes[a * 3 + 1] = 5;
  plan.h[a + 1 + W] = 1;
  plan.h[a + 9] = 2;
  const left = build();
  assert.ok(left.review.needs.some((n) => n.i === a && /铺装/.test(n.reason)));
  assert.deepEqual(
    left.steps.map((s) => s.cells),
    [[a + 9], [a + 9]],
  );
  assert.equal(final(left).h[a + 1 + W], 8);
});

test('林湾岛两张整图对照 V2，暂缓一处后连带检查瀑布与铺装，三种模式均不新增施工冲突', () => {
  const ref = terrainSnapshot();
  const island = createIsland(ref.shapes, ref.sources),
    project = exampleProject(ref.shapes);
  for (const b of project.boards) {
    const g = boardGuide(project, b, ref);
    const left = remainingGuide(g, compareTerrain(g, island));
    assert.ok(left.totalUnits > 1000 && left.review.needs.length);
    const existing = new Map(
      inspectPlan(island, left.initial, false).map((p) => [p.key, p.severity]),
    );
    const after = final(left);
    const issues = inspectPlan(island, after, false).filter(
      (p) => p.severity > (existing.get(p.key) ?? 0),
    );
    assert.deepEqual(issues.slice(0, 2), [], b.name + ' 新增冲突 ' + issues.length);
    for (const mode of ['area', 'efficient']) {
      const other = arrange(left, mode, 3);
      assert.equal(other.totalUnits, left.totalUnits);
      const frame = final(other);
      for (const key of [
        'h',
        'ground',
        'cut',
        'coveredRoad',
        'ridge',
        'notch',
        'stamp',
        'paving',
        'under',
      ])
        assert.ok(
          after[key].every((v, i) => v === frame[key][i]),
          b.name + ' ' + key,
        );
    }
  }
});

test('暂缓整地的四角恰好同高，仍不能在错误楼层铺路、印花或摆放物品', () => {
  const { plan, live, build } = site();
  live.shapes[a * 3 + 1] = 5;
  for (const d of [0, 1, W, W + 1]) plan.h[a + d] = 2;
  plan.ground[a] = 1;
  plan.paving[a] = 4;
  plan.stamp[a] = 1;
  plan.items.push({ id: 'custom', name: '临时长椅', x: 400, z: 240, w: 1, d: 1, turn: 0 });
  const left = build();
  assert.deepEqual(left.issues, []);
  assert.deepEqual(actions(left), []);
  assert.ok(left.review.needs.some((n) => /尚未达到目标/.test(n.reason)));
});

test('选区外的低格、淹水的低格均不可自动补内角，保留其他独立操作', () => {
  const { plan, set, build } = site();
  for (const i of [a, a - 1, a - W]) {
    plan.h[i] = 1;
    set(i, 1);
  }
  plan.notch[a] = 1;
  assert.deepEqual(actions(build()), [['notch', 1]]);
  const part = build(undefined, { selection: { x: 400, z: 240, w: 1, d: 1 } });
  assert.deepEqual(actions(part), []);
  assert.ok(part.review.needs.some((n) => /范围外/.test(n.reason)));
  set(a - W - 1, 0, true);
  plan.h[a + 6] = 1;
  const stillWet = build();
  assert.deepEqual(actions(stillWet), [['raise', 1]]);
  assert.ok(stillWet.review.needs.some((n) => /内角/.test(n.reason)));
});
