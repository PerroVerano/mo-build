import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { page as file } from '../scripts/paths.js';
import { createIsland, fresh, idx } from '../src/core/island.js';
import { readMap } from '../src/core/project.js';
import { terracePlan } from './fixtures/terrace.js';
import { town } from '../src/core/town.js';
import { createAgent } from '../src/core/agent.js';
import { inspectPlan, firstConflict, itemProblem } from '../src/core/rules.js';
import { reviewSites } from '../src/core/review.js';
import { createMesh } from '../src/renderer/preview/mesh.js';

const island = readMap(readFileSync(file, 'utf8'));
const plans = [fresh(), town(island), terracePlan()];
const at = (x = 0, z = 0) => idx(380 + x, 250 + z);
const scan = (p) => inspectPlan(island, p, false);
const problems = (p) => scan(p).map((v) => v.code);
function plateau(p, half, height) {
  for (let x = -half; x <= half; x++) for (let z = -half; z <= half; z++) p.h[at(x, z)] = height;
}

test('连续三次抬高后，第四次要求完整的 3×3 底座，含四个对角', () => {
  const p = fresh();
  p.h[at()] = 3;
  assert.deepEqual(scan(p), []);
  p.h[at()] = 4;
  assert.ok(problems(p).includes('base'));
  for (const [x, z] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ]) {
    plateau(p, 1, 1);
    p.h[at()] = 4;
    assert.deepEqual(scan(p), []);
    const saved = scan(p);
    p.h[at(x, z)] = 8;
    const error = firstConflict(saved, scan(p));
    assert.equal(error.code, 'base');
    assert.deepEqual([error.x, error.z], [380, 250]);
    assert.match(error.message, /地基/);
  }
});

test('高台逐圈退格，水格按所在高度支撑，旧问题允许局部修复但不得扩大', () => {
  const p = fresh();
  plateau(p, 2, 1);
  plateau(p, 1, 4);
  p.h[at()] = 7;
  assert.deepEqual(scan(p), []);
  p.ground[at(1, 0)] = 3;
  assert.deepEqual(scan(p), []);
  p.h[at(-2, -2)] = 8;
  const old = scan(p);
  assert.ok(old.some((a) => a.code === 'base'));
  p.h[at(-1, -1)] = 5;
  assert.equal(firstConflict(old, scan(p)).code, 'base');
  p.h[at(-1, -1)] = 4;
  p.h[at(-2, -2)] = 1;
  assert.equal(firstConflict(old, scan(p)), undefined);
});

test('瀑布留两端同高实岸、落点齐平，检测远端拆岸、切角与转角', () => {
  for (const flip of [false, true]) {
    const cell = (a, b) => (flip ? at(b, a) : at(a, b));
    const p = fresh();
    for (let a = -5; a <= 5; a++) {
      p.h[cell(a, 0)] = 2;
      if (Math.abs(a) < 5) p.ground[cell(a, 0)] = 3;
    }
    assert.deepEqual(scan(p), []);
    p.h[cell(-5, 0)] = 3;
    assert.ok(problems(p).includes('bank'));
    p.h[cell(-5, 0)] = 2;
    p.h[cell(4, 1)] = 1;
    assert.ok(problems(p).includes('landing'));
    p.h[cell(4, 1)] = 0;
    p.ridge[cell(-5, 0)] = flip ? 4 : 1;
    assert.ok(problems(p).includes('trim'));
    p.ridge[cell(-5, 0)] = 0;
    p.ground[cell(-5, 0)] = 3;
    assert.ok(problems(p).includes('bank'));
  }
});

test('种植检查区分土路、硬质路和花箱，检查完整物品占地', () => {
  const p = fresh(),
    plant = { x: 380, z: 250, id: 'tree', w: 2, d: 2, turn: 0 };
  p.ground[at(1, 1)] = 1;
  for (const finish of [1, 6]) {
    p.paving[at(1, 1)] = finish;
    assert.equal(itemProblem(island, p, false, plant), '');
  }
  p.paving[at(1, 1)] = 3;
  assert.match(itemProblem(island, p, false, plant), /种植/);
  assert.equal(itemProblem(island, p, false, { ...plant, id: 'flowers' }), '');
  p.items.push(plant);
  assert.ok(problems(p).includes('item'));
});

test('提案按完整结果检查，不能拆掉选区外的山体支撑，也不能铺跨层或水上的路', () => {
  const p = fresh(),
    api = createAgent(island);
  const run = (ops, scope = [370, 240, 25, 25]) => {
    const state = { page: 'main', plan: p, ref: false };
    return api.check(state, { ...api.context(state, scope).reply, ops });
  };
  const top = { rect: [380, 250, 1, 1], height: 4 };
  assert.throws(() => run([top]), /380.*250.*地基/);
  const result = run([top, { rect: [379, 249, 3, 3], height: 1 }, top]);
  assert.equal(result.plan.h[at()], 4);
  assert.equal(p.h[at()], 0);
  p.h.set(result.plan.h);
  assert.throws(() => run([{ fill: true, height: 0 }], [381, 251, 1, 1]), /地基/);
  assert.throws(() => run([{ rect: [379, 250, 1, 1], ground: 'road' }]), /高度|平地/);
  assert.throws(
    () =>
      run([
        { rect: [385, 250, 1, 1], ground: 'road' },
        { rect: [386, 249, 1, 1], ground: 'water' },
      ]),
    /河流|水面/,
  );
  assert.throws(() => run([{ rect: [380, 250, 1, 1], ground: 'water' }]), /瀑布/);
  assert.equal(p.h[at(1, 1)], 1);
});

test('三个内置方案默认都没有施工冲突，现状底图本身不产生误报', () => {
  for (const p of plans) assert.deepEqual(scan(p).slice(0, 3), []);
  assert.deepEqual(inspectPlan(island, fresh(), true), []);
});

test('区域复核按相邻桥坡分组，负荷相同时优先提示件数多的区块，底图水域候选以手绘高度为准', () => {
  const p = fresh();
  for (const x of [0, 1, 2, 5]) p.ground[at(x)] = 10;
  p.items.push(
    ...[365, 391, 392, 393].map((x) => ({ id: 'lamp', x, z: 260, w: 1, d: 1, turn: 0 })),
  );
  const refs = island.shapes.slice();
  refs[3 * idx(365, 259) + 1] = 3;
  const sites = reviewSites(p, refs);
  assert.deepEqual(
    sites.map((v) => v.code),
    ['crossing', 'crossing', 'reference', 'load'],
  );
  assert.match(sites.at(-1).message, /3 件物品/);
  assert.deepEqual(scan(p), []);
  p.h[idx(365, 259)] = 8;
  assert.ok(!reviewSites(p, refs).some((v) => v.code === 'reference'));
});

test('三维水面两边都可以落水，只有低处对应的崖面标为瀑布', () => {
  const key = (x, z) => x * 512 + z,
    cells = new Map();
  const mesh = createMesh(cells, key, () => true);
  function put(x, z, h, water = false) {
    cells.set(key(x, z), { x, z, kind: water ? 9 : 0, baseKind: 0, h: [h] });
  }
  put(380, 250, 2, true);
  put(379, 250, 2);
  put(381, 250, 2);
  put(380, 249, 0);
  put(380, 251, 1);
  const faces = () => {
    const data = mesh.meshBlock(mesh.blockId(380, 250)),
      result = new Set();
    for (let n = 0; n < data.length; n += 8)
      if (data[n + 4] & 32 && data[n + 5] && data[n + 6] === 2) result.add(data[n + 5]);
    return [...result].sort();
  };
  assert.deepEqual(faces(), [1, 3]);
  put(380, 251, 2);
  assert.deepEqual(faces(), [1]);
  put(380, 249, 2, true);
  assert.deepEqual(faces().includes(3), false);
});

test('固定区按真实底座高度支撑，临海沙滩不能挖河或堆山，旧地块不能拿修复抵消新错误', () => {
  const p = fresh();
  for (let x = 412; x <= 413; x++) for (let z = 221; z <= 223; z++) p.h[idx(x, z)] = 1;
  p.h[idx(413, 222)] = 4;
  assert.deepEqual(scan(p), []);
  p.h[idx(413, 222)] = 5;
  const warnings = scan(p);
  assert.match(firstConflict([], warnings).message, /固定用地/, '先说明不能补建的地基');
  const fixed = warnings.filter((v) => v.message.includes('固定用地'));
  assert.equal(fixed.length, 3);
  for (const problem of fixed) {
    assert.match(problem.message, /414.*内移高台.*第 5 层/);
    assert.equal(problem.target, undefined, '不能建议在锁定范围内补地基');
  }
  const coast = island.shapes.findIndex((v, i) => i % 3 === 0 && v === 2) / 3;
  assert.ok(coast > 0);
  const q = fresh();
  q.ground[coast] = 3;
  assert.deepEqual(problems(q), ['coast']);
  q.ground[coast] = 0;
  q.h[coast] = 1;
  assert.deepEqual(problems(q), ['coast']);
  q.h[coast] = 0;
  assert.equal(firstConflict(scan(p), scan(q)), undefined);
  q.h[at()] = 4;
  const first = firstConflict(scan(p), scan(q));
  assert.equal(first.code, 'base');
  assert.equal(first.x, 380);
});

test('瀑布落点遇到固定用地，按不可动的高度建议调平，无法调平时提示改址', () => {
  const map = createIsland(island.shapes.slice());
  map.lots = [[378, 249, 1, 1]];
  const p = fresh();
  for (let x = -2; x <= 2; x++) {
    p.h[at(x)] = 3;
    if (Math.abs(x) < 2) p.ground[at(x)] = 3;
  }
  map.shapes[3 * at(-2, -1) + 2] = 1;
  const check = () => inspectPlan(map, p, false).filter((v) => v.code === 'landing');
  assert.deepEqual(
    check().map((v) => v.target?.x),
    [379, 380, 381, 382],
  );
  assert.ok(check().every((v) => v.target.height === 1));
  for (let x = -1; x <= 2; x++) p.h[at(x, -1)] = 1;
  assert.deepEqual(check(), []);
  map.lots.push([382, 249, 1, 1]);
  map.shapes[3 * at(2, -1) + 2] = 2;
  assert.match(check()[0].message, /内移瀑布口/);
  assert.ok(check().every((v) => !v.target));
});

test('底图已有的陡坎可以保留和削低，不能沿原有陡坎整体再升一层', () => {
  const map = createIsland(island.shapes.slice());
  const p = fresh();
  plateau(p, 1, 1);
  for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) map.shapes[3 * at(x, z) + 2] = 0;
  map.shapes[3 * at() + 2] = 5;
  const check = () => inspectPlan(map, p, true).filter((v) => v.x === 380 && v.z === 250);
  p.h[at()] = 4;
  assert.deepEqual(check(), []);
  p.h[at()] = 6;
  assert.equal(check().length, 8);
});

test('半格支撑按物品轮廓检查地形，植物同时检查跨过的整格路面', () => {
  const p = fresh();
  const item = { id: 'bush', w: 1, d: 1, turn: 0, x: 380.5, z: 250.5 };
  p.items.push(item);
  p.h[at(1, 0)] = 1;
  assert.equal(itemProblem(island, p, false, item), '');
  p.ridge[at(1, 0)] = 1;
  assert.match(itemProblem(island, p, false, item), /缺角/);
  p.ridge[at(1, 0)] = 0;
  p.h[at(1, 0)] = 0;
  for (const x of [0, 1])
    for (const z of [0, 1]) {
      p.ground[at(x, z)] = 1;
      p.paving[at(x, z)] = 4;
      assert.match(itemProblem(island, p, false, item), /种植/);
      const issue = scan(p).find((v) => v.code === 'item');
      assert.deepEqual([issue.x, issue.z], [item.x, item.z]);
      p.paving[at(x, z)] = 6;
      assert.equal(itemProblem(island, p, false, item), '');
    }
  assert.match(reviewSites(p, island.shapes, false).at(-1).message, /1 件物品/);
});
