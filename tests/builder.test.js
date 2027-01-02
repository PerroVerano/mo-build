import test from 'node:test';
import assert from 'node:assert/strict';
import { boardGuide, partGuide, buildFrame } from '../src/core/builder/guide.js';
import { cellStep } from '../src/core/builder/instructions.js';
import { address, runs } from '../src/core/builder/geometry.js';
import { capturePart, transformPart, placePart } from '../src/core/components.js';
import { cellFields, itemKey, heightAt } from '../src/core/construction.js';
import { createIsland, fresh, idx, W, heightSource, palette } from '../src/core/island.js';
import {
  createProject,
  readPart,
  readProject,
  writePart,
  writeProject,
} from '../src/core/project.js';
import { inspectPlan } from '../src/core/rules.js';
import { exampleProject } from '../src/core/example.js';
import { builtins } from '../src/core/library.js';
import { terrainSnapshot } from '../scripts/terrain.js';
const reference = terrainSnapshot();
const project = exampleProject(reference.shapes);
const [garden, park] = builtins(reference.shapes);
const blank = () => createProject(createIsland(reference.shapes, reference.sources));
import { terrace } from './fixtures/terrace.js';

function checkAll(guide) {
  assert.deepEqual(guide.issues, []);
  for (let j = 0; j < guide.steps.length; j++) {
    const frame = buildFrame(guide, j + 1);
    assert.deepEqual(inspectPlan(guide.island, frame, guide.ref), [], guide.steps[j].title);
  }
  const complete = buildFrame(guide, guide.steps.length);
  for (const key of cellFields) assert.deepEqual(complete[key], guide.plan[key], key);
  const sort = (items) => [...items].sort((a, b) => itemKey(a) - itemKey(b));
  assert.deepEqual(sort(complete.items), sort(guide.plan.items));
  assert.deepEqual(sort(complete.structures), sort(guide.plan.structures));
}

test('用地只作参考，逐类解释预留用途，施工和现场检查不混进提示', () => {
  const cells = [idx(360, 278)];
  for (const [value, purpose] of [
    [2, /空地/],
    [4, /草地/],
    [5, /种花/],
    [6, /作物/],
    [7, /种树/],
    [8, /房屋/],
    [9, /设施/],
    [10, /试放.*方向.*跨度.*两端/],
  ]) {
    const step = cellStep('zone', value, cells);
    assert.equal(step.phase, '用地参考');
    assert.ok(step.title.includes(palette[value][0]));
    assert.match(step.title, /可跳过/);
    assert.match(step.detail, purpose);
    assert.match(step.detail, /不用.*标记/);
    assert.match(step.detail, /红框/);
  }
  for (const mode of ['learn', 'efficient', 'area']) {
    const guide = partGuide(garden, mode);
    const forest = guide.steps.filter((s) => s.kind === 'zone' && s.value === 7);
    assert.equal(forest.flatMap((s) => s.cells).length, 64);
    assert.ok(forest.every((s) => s.title.includes('可跳过') && s.detail.includes('留空')));
    assert.ok(guide.steps.every((s) => s.title.includes('可跳过') === (s.kind === 'zone')));
  }
  for (const kind of ['estimate', 'wet', 'underlay', 'road', 'stamp', 'raise', 'water']) {
    const step = cellStep(kind, 1, cells);
    assert.doesNotMatch(step.title + step.detail, /可跳过|不用.*标记/);
  }
});

test('项目和蓝图选同一目标，忽略设计历史，隔离另一张蓝图和实例底稿', () => {
  const saved = writeProject(project);
  const reopened = readProject(saved, reference.shapes);
  const snapshot = writeProject(reopened);
  const [west, east] = reopened.boards;
  const selected = boardGuide(reopened, west, reference);
  const direct = boardGuide(project, project.boards[0], reference);
  assert.deepEqual(selected.steps, direct.steps);
  assert.equal(selected.count.water, 804);
  assert.equal(west.plan.ground[idx(367, 266)], 3);
  assert.equal(east.plan.ground[idx(446, 266)], 3);
  assert.notDeepEqual(boardGuide(reopened, east, reference).steps, selected.steps);
  assert.equal(writeProject(project), saved);
  assert.equal(writeProject(reopened), snapshot);
  west.stack.steps = [];
  west.plan.instances[0].under.terrain.fill(5);
  assert.deepEqual(boardGuide(reopened, west, reference).steps, direct.steps);
  for (const board of [west, east]) {
    const g = boardGuide(reopened, board, reference, false, board.plan.instances[0]);
    assert.equal(g.count.water, 392);
    assert.deepEqual(g.count, partGuide(garden).count);
    checkAll(g);
  }
});

test('无历史组件逐步回放，梯田四向旋转各有 3 个口，双面落水的两排都要核对', () => {
  const raw = writePart(terrace);
  for (let n = 0; n < 4; n++) {
    const g = partGuide(transformPart(readPart(raw), n));
    assert.equal(g.box.w, 42);
    assert.equal(g.count.water, 97);
    assert.equal(g.count.plants, 32);
    assert.equal(g.steps.filter((s) => s.kind === 'fall').length, 3);
    assert.equal(g.falls.filter((f) => f.sides.length === 2).length, 2);
    for (const { banks, lip, sides } of g.falls) {
      assert.equal(banks.length, 2);
      for (const { landing, low } of sides) {
        assert.equal(landing.length, lip.length + 2);
        assert.ok(landing.every((i) => g.plan.h[i] % 8 === low));
      }
    }
    const star = g.steps.find((s) => s.kind === 'stamp');
    assert.equal(star.value, 7);
    assert.equal(address(g, star.rects[0]), '列 21　行 21');
    assert.equal(g.steps.filter((s) => s.kind === 'plant').flatMap((s) => s.items).length, 32);
    checkAll(g);
  }
  assert.equal(raw, writePart(terrace));
  for (const part of [garden, park]) checkAll(partGuide(part));
});

test('已建平台跳过已知同高格，先复核推算和水面，再补齐四角、铺砖、印花', () => {
  const { shapes, sources } = structuredClone(reference);
  const i = idx(366, 270);
  for (const j of [i, i + 1, i + W, i + W + 1]) {
    shapes[3 * j + 2] = 2;
    shapes[3 * j + 1] = 0;
    sources[j] = heightSource.corner;
  }
  shapes[3 * (i + 1) + 2] = 1;
  sources[i + W] = heightSource.ambiguous;
  shapes[3 * (i + W + 1) + 1] = 3;
  const p = createProject({ shapes, sources }, '已建平台', 'import');
  const board = p.boards[0],
    plan = board.plan;
  for (const j of [i, i + 1, i + W, i + W + 1]) plan.h[j] = 2;
  plan.ground[i] = 1;
  plan.paving[i] = 5;
  plan.stamp[i] = 7;
  const g = boardGuide(p, board, reference);
  assert.equal(g.baseline, '导入地形');
  assert.equal(g.count.matched, 1);
  assert.equal(g.count.uncertain, 2);
  assert.deepEqual(
    g.steps.map((s) => s.kind),
    ['wet', 'estimate', 'raise', 'road', 'stamp'],
  );
  assert.deepEqual(g.steps[0].cells, [i + W + 1]);
  assert.deepEqual(g.steps[1].cells, [i + W]);
  assert.deepEqual(g.steps[2].cells, [i + 1]);
  const frame = buildFrame(g, 3);
  assert.equal(frame.ground[i], 0);
  for (const j of [i, i + 1, i + W, i + W + 1])
    assert.equal(heightAt(frame, g.island.shapes, true, j), 2);
  checkAll(g);
});

test('显式第 1 层从高处逐级削平，固定区不下发、空白方案无任务', () => {
  const p = blank(),
    board = p.boards[0],
    plan = board.plan;
  const i = idx(368, 265);
  assert.equal(boardGuide(p, board, reference).steps.length, 0);
  plan.h[i] = 8;
  plan.h[idx(420, 222)] = 2;
  const map = structuredClone(reference);
  map.shapes[i * 3 + 2] = 3;
  map.sources[i] = heightSource.corner;
  const g = boardGuide(p, board, map, true);
  assert.deepEqual(
    g.steps.map((s) => [s.kind, s.value, s.cells]),
    [
      ['lower', 2, [i]],
      ['lower', 1, [i]],
      ['lower', 0, [i]],
    ],
  );
  assert.equal(buildFrame(g, 3).h[i], 8);
  assert.equal(boardGuide(p, board, reference, false).steps.length, 0);
});

test('施工冲突只供定位，不生成缺地基或瀑布落点不平的步骤', () => {
  const p = blank(),
    board = p.boards[0];
  board.plan.h[idx(360, 278)] = 7;
  const bad = boardGuide(p, board, reference);
  assert.equal(bad.steps.length, 0);
  assert.equal(bad.issues[0].code, 'base');
  board.plan = placePart(createIsland(reference.shapes), fresh(), terrace, { x: 360, z: 278 }).plan;
  const g = boardGuide(p, board, reference, true);
  assert.ok(g.issues.some((s) => s.code === 'landing'));
  assert.equal(g.steps.length, 0);
});

test('带半格旋转物品、铺装底稿与河流的组件，先铺后挖，收尾不改变布局', () => {
  const plan = fresh(),
    i = idx(361, 278);
  plan.items.push({ id: 'custom', name: '小半格', x: 359.5, z: 277.5, w: 1, d: 0.5, turn: 1 });
  plan.ground[i] = 3;
  plan.paving[i] = 4;
  // The north-west diagonal needs paving to both the east and south.
  for (const j of [i + 1, i + W]) {
    plan.ground[j] = 1;
    plan.paving[j] = 4;
  }
  plan.coveredRoad[i] = 2;
  plan.stamp[i] = 2;
  plan.under[i] = 5;
  const box = { x: 360, z: 278, w: 4, d: 4 };
  const g = partGuide(readPart(writePart(capturePart(plan, box, '小块'))));
  assert.deepEqual(
    g.steps.map((s) => s.kind),
    ['underlay', 'road', 'roadCut', 'stamp', 'water', 'item'],
  );
  const r = g.steps.at(-1).rects[0];
  assert.equal(r.w, 0.5);
  assert.equal(r.d, 1);
  assert.equal(r.x, g.box.x - 0.5);
  checkAll(g);
});

test('逐行切段不包进空洞、不跨行、不漏格', () => {
  const cells = [W - 1, W, W + 2, W + 3, W * 2, W * 2 + 2, W * 2 + 3, W * 3 + 1];
  const ranges = runs(cells);
  const seen = [];
  for (const { x, z, w, d } of ranges)
    for (let a = x; a < x + w; a++) for (let b = z; b > z - d; b--) seen.push(idx(a, b));
  assert.deepEqual(
    seen.sort((a, b) => a - b),
    cells,
  );
  assert.equal(ranges.length, 4);
});

test('只有一个放置步骤的梯田蓝图按平台计算 42 格，落点在外侧仍保留', () => {
  const p = blank(),
    b = p.boards[0];
  b.plan = placePart(createIsland(reference.shapes), fresh(), terrace, { x: 360, z: 278 }).plan;
  const g = boardGuide(p, b, reference);
  assert.deepEqual(g.box, { x: 360, z: 278, w: 42, d: 42 });
  assert.equal(g.falls.length, 3);
  assert.ok(g.falls.some((f) => f.sides.some((s) => s.landing.includes(idx(370, 279)))));
  assert.equal(g.steps.filter((s) => s.kind === 'stamp')[0].cells[0], idx(380, 258));
  checkAll(g);
});

test('底图同材质同高的旧路跳过，分区与印花在同格时均可回放', () => {
  const p = blank(),
    b = p.boards[0],
    i = idx(380, 272),
    map = structuredClone(reference);
  for (const j of [i, i + 1, i + 2, i + W, i + W + 1, i + W + 2]) {
    map.shapes[j * 3 + 2] = 0;
    map.shapes[j * 3 + 1] = 0;
    map.sources[j] = heightSource.corner;
  }
  map.shapes[3 * i + 1] = 4;
  b.plan.ground[i] = 1;
  b.plan.paving[i] = 8;
  b.plan.ground[i + 1] = 5;
  b.plan.stamp[i + 1] = 1;
  const g = boardGuide(p, b, map, true);
  assert.deepEqual(
    g.steps.map((s) => s.kind),
    ['zone', 'stamp'],
  );
  checkAll(g);
});

test('单独施工时只保留关联冲突，独立组件的提示不泄露临时栅格地址', () => {
  const p = blank(),
    b = p.boards[0];
  const { plan, instance } = placePart(createIsland(reference.shapes), fresh(), park, {
    x: 360,
    z: 278,
  });
  b.plan = plan;
  const before = boardGuide(p, b, reference, false, instance).steps;
  const far = idx(395, 265);
  plan.h[far] = 7;
  assert.equal(boardGuide(p, b, reference).steps.length, 0);
  const g = boardGuide(p, b, reference, false, instance);
  assert.deepEqual(g.issues, []);
  assert.deepEqual(g.steps, before);
  const high = capturePart(plan, { x: 395, z: 265, w: 1, d: 1 }, '缺地基');
  const local = partGuide(high);
  assert.equal(local.steps.length, 0);
  assert.match(local.issues[0].message, /列 .*行 /);
  assert.doesNotMatch(local.issues[0].message, /X \d+/);
  plan.h[idx(359, 278)] = 7;
  assert.ok(boardGuide(p, b, reference, false, instance).issues.some((e) => e.code === 'base'));
});
