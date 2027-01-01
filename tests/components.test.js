import { exampleProject } from '../src/core/example.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createIsland, idx, fresh } from '../src/core/island.js';
import { terrain } from '../scripts/terrain.js';
import { inspectPlan } from '../src/core/rules.js';
import { createAgent } from '../src/core/agent.js';
import {
  capturePart,
  transformPart,
  placePart,
  removePart,
  detachPart,
  ownerAt,
  partOf,
} from '../src/core/components.js';
import { builtins } from '../src/core/library.js';
import {
  createProject,
  readProject,
  writeProject,
  readPart,
  writePart,
} from '../src/core/project.js';
import { terrace } from './fixtures/terrace.js';

const island = createIsland(terrain());
const [garden, park] = builtins(island.shapes);
const site = { x: 360, z: 278 };
const add = (page, part, opts = {}, ref = false) =>
  placePart(island, page, part, { ...site, ...opts }, ref);

test('同一组件放置十二次，跨过索引缓存阈值仍可逐个定位、重开和移除', () => {
  const project = createProject(island, '喷泉广场');
  const board = project.boards[0];
  for (let n = 0; n < 12; n++) {
    const x = 351 + (n % 4) * 15;
    const z = 279 - 15 * Math.floor(n / 4);
    board.plan = add(board.plan, park, { x, z, turn: n % 4 }).plan;
    assert.equal(ownerAt(board.plan, x, z).turn, n % 4);
  }
  let page = readProject(writeProject(project), island.shapes).boards[0].plan;
  assert.deepEqual(page, board.plan);
  for (const box of board.plan.instances) {
    assert.equal(ownerAt(page, box.x, box.z).id, box.id);
    const part = readPart(writePart(partOf(page, box)));
    assert.deepEqual(part, transformPart(park, box.turn));
    page = removePart(island, page, box.id, false);
    assert.equal(ownerAt(page, box.x, box.z), undefined);
  }
  assert.deepEqual(page, fresh());
});

test('地形组件的任意长宽含单行和单列，四次旋转并存取后回到原图', () => {
  const plan = fresh();
  plan.h[idx(site.x, site.z)] = 1;
  for (let w = 1; w <= 13; w++) {
    for (let d = 1; d <= 11; d++) {
      const part = capturePart(plan, { ...site, w, d }, '边角');
      let current = part;
      for (let n = 0; n < 4; n++) current = readPart(writePart(transformPart(current, 1)));
      assert.deepEqual(current, part);
    }
  }
});

test('新项目单独建图，组件导入与预览不改底稿，已放置组件可整组迁移、另存、删除', () => {
  const project = createProject(island, '试验岛');
  assert.equal(project.boards.length, 1);
  const page = project.boards[0].plan;
  const source = structuredClone(page);
  const piece = readPart(writePart(terrace));
  assert.deepEqual(piece, terrace);
  assert.equal(piece.items.length, 32);
  const result = add(page, piece);
  assert.deepEqual(page, source);
  const p = result.plan;
  assert.equal(p.instances.length, 1);
  assert.equal(p.items.length, 32);
  assert.equal(p.stamp[idx(380, 258)], 7);
  assert.equal(p.ground.filter((v) => v === 3).length, 97);
  assert.deepEqual(inspectPlan(island, p, false), []);
  const own = partOf(p, p.instances[0]);
  assert.deepEqual(own, terrace);
  const to = { x: 434, z: 287, turn: 1, move: p.instances[0].id };
  const q = add(p, own, to).plan;
  assert.equal(q.instances.length, 1);
  assert.equal(q.items.length, 32);
  assert.equal(q.stamp[idx(454, 267)], 7);
  assert.equal(q.stamp[idx(380, 258)], 0);
  assert.equal(p.stamp[idx(380, 258)], 7);
  project.boards[0].plan = q;
  project.library.push({ ...piece, name: '我的梯田' });
  const restored = readProject(writeProject(project), island.shapes);
  assert.deepEqual(restored, project);
  assert.deepEqual(removePart(island, restored.boards[0].plan, q.instances[0].id, false), page);
  const copy = detachPart(q, q.instances[0].id);
  assert.equal(copy.instances.length, 0);
  assert.equal(copy.items.length, 32);
  assert.equal(q.instances.length, 1);
});
test('双网格共用旋转中心，非正方形和长物品、隐藏铺装、切角与标注旋转四次无损', () => {
  const p = fresh();
  const a = idx(360, 278);
  p.ground[a] = 3;
  p.cut[a] = 1;
  p.coveredRoad[a] = 4;
  p.under[a] = 4;
  p.paving[a] = 3;
  p.ridge[idx(367, 278)] = 2;
  p.stamp[idx(366, 274)] = 7;
  p.items.push({ id: 'bench', x: 363, z: 277, w: 2, d: 1, turn: 0 });
  p.labels.push({ x: 367, z: 273, t: '方向' });
  const part = capturePart(p, { ...site, w: 8, d: 6 }, '小院');
  const rotated = transformPart(part, 1);
  assert.deepEqual([rotated.w, rotated.d], [6, 8]);
  assert.equal(rotated.items[0].turn, 1);
  let q = rotated;
  for (let k = 0; k < 3; k++) q = transformPart(q, 1);
  assert.deepEqual(q, part);
  assert.deepEqual(readPart(writePart(q)), part);
  const result = add(fresh(), rotated).plan;
  assert.equal(result.ground[idx(365, 278)], 3);
  assert.equal(result.coveredRoad[idx(364, 278)], 0);
  assert.equal(result.ground[idx(364, 278)], 1);
  assert.equal(result.cut[idx(364, 278)], 4);
  assert.equal(result.stamp[idx(360, 272)], 7);
  assert.deepEqual(result.labels, [{ x: 360, z: 271, t: '方向' }]);
  assert.equal(result.ridge[idx(365, 271)], 3);
  assert.equal(result.cut[idx(365, 278)], 2);
  assert.deepEqual(result.items, [{ id: 'bench', x: 363, z: 274, w: 2, d: 1, turn: 1 }]);
});
test('不截断物品，不覆盖固定用地、海域、画布外或已有组件，不穿透保护区', () => {
  const p = add(fresh(), terrace).plan;
  assert.throws(() => add(p, park), /组件/);
  assert.throws(() => add(p, terrace, { x: 414, z: 234, cover: true }), /固定/);
  assert.throws(() => add(fresh(), park, { x: 321, z: 310 }), /陆地|内陆/);
  assert.throws(() => add(fresh(), terrace, { x: 498 }), /超出/);
  assert.throws(() => add(fresh(), terrace, {}, true), /瀑布/);
  assert.throws(() => add(fresh(), terrace, { offset: 6 }), /层/);
  const q = fresh();
  q.items.push({ x: 359, z: 271, id: 'bench', turn: 0, w: 2, d: 1 });
  assert.throws(() => add(q, terrace, { cover: true }), /完整|跨界/);
  assert.throws(() => capturePart(q, { ...site, w: 8, d: 9 }, '缺一角'), /完整|跨界/);
  const api = createAgent(island);
  const state = { page: 'main', plan: p, ref: false };
  assert.throws(() => api.context(state, [366, 240, 15, 18]), /没有/);
  const task = api.context(state, 'island');
  assert.throws(
    () => api.check(state, { ...task.reply, ops: [{ rect: [370, 250, 1, 1], height: 0 }] }),
    /组件|保护/,
  );
});
test('覆盖需显式允许，移走还原原图，落地前检查边缘旧路与地基', () => {
  const p = fresh();
  p.ground[idx(362, 270)] = 4;
  p.h[idx(370, 264)] = 3;
  p.labels.push({ x: 389, z: 248, t: '请保留' });
  p.items.push({ id: 'lamp', x: 391, z: 245, w: 1, d: 1, turn: 0 });
  const before = structuredClone(p);
  assert.throws(() => add(p, terrace), /已有/);
  const q = add(p, terrace, { cover: true }).plan;
  assert.deepEqual(p, before);
  assert.equal(q.items.length, 32);
  const original = removePart(island, q, q.instances[0].id, false);
  assert.deepEqual(original, p);
  const s = fresh();
  s.ground[idx(359, 258)] = 1;
  assert.throws(() => add(s, terrace), /高度|路面/);
  assert.equal(s.ground[idx(359, 258)], 1);
});
test('所有内置组件四种朝向可落在空地，跨项目的组件文件不携带整岛或文件路径', () => {
  for (const sample of [garden, park]) {
    const text = writePart(sample);
    assert.ok(!text.includes('boards') && !text.includes('lots'));
    for (let turn = 0; turn < 4; turn++) {
      const out = add(fresh(), sample, { turn }).plan;
      assert.deepEqual(inspectPlan(island, out, false), []);
      assert.deepEqual(partOf(out, out.instances[0]), transformPart(sample, turn));
    }
  }
});
test('文件格式、坐标、图层、物品、板号与组件元数据都必须先验证', () => {
  assert.throws(() => readPart('{}'), /组件/);
  assert.throws(() => readProject(writePart(terrace), island.shapes), /项目/);
  for (const update of [
    { w: 70000 },
    { items: [{ id: 'tree', x: 999, y: 0 }] },
    { terrain: 'A' },
    { name: '' },
  ]) {
    assert.throws(() => readPart(JSON.stringify({ ...JSON.parse(writePart(terrace)), ...update })));
  }
  const pr = createProject(island, '验证');
  pr.boards[0].plan = add(fresh(), terrace).plan;
  const raw = JSON.parse(writeProject(pr));
  const invalid = (change) => {
    const copy = structuredClone(raw);
    change(copy);
    assert.throws(() => readProject(JSON.stringify(copy), island.shapes));
  };
  invalid((v) => v.boards.push(v.boards[0]));
  invalid((v) => (v.boards[0].plan.instances[0].x = 486));
  invalid((v) => (v.boards[0].plan.instances[0].w = 1e8));
  invalid((v) => v.boards[0].plan.instances.push(v.boards[0].plan.instances[0]));
  invalid((v) => (v.boards[0].plan.instances[0].under.w = 1));
  invalid((v) => (v.active = -1));
  invalid((v) => v.library.push(v.boards[0].plan.instances[0].under));
});

test('林湾岛的两个布局都能独立编辑、通过施工检查，项目库组件能跨项目落地', () => {
  const doc = exampleProject(island.shapes);
  const restored = readProject(writeProject(doc), island.shapes);
  assert.deepEqual(restored, doc);
  for (const [n, { plan }] of restored.boards.entries()) {
    assert.equal(plan.instances.length, 3);
    assert.equal(plan.items.length, 13);
    assert.equal(plan.instances[0].name, '蔷薇水庭');
    assert.equal(plan.instances[0].x, n ? 439 : 360);
    assert.deepEqual(inspectPlan(island, plan, false), []);
    const moved = removePart(island, plan, 1, false);
    assert.equal(moved.items.length, 13);
    assert.deepEqual(inspectPlan(island, moved, false), []);
    assert.equal(plan.instances.length, 3);
  }
  for (const part of restored.library) {
    assert.deepEqual(inspectPlan(island, add(fresh(), readPart(writePart(part))).plan, false), []);
  }
});

test('Agent 写入地板格也要避开相邻组件的半格边缘', () => {
  const api = createAgent(island);
  const current = { page: 'main', plan: add(fresh(), park).plan, ref: false };
  const apply = (ops) => api.check(current, { ...api.context(current, 'island').reply, ops });
  assert.throws(() => apply([{ rect: [359, 275, 1, 1], ground: 'lawn' }]), /组件边界/);
  assert.throws(() => apply([{ rect: [361, 279, 1, 1], ground: 'road' }]), /组件边界/);
  assert.equal(apply([{ rect: [358, 275, 1, 1], ground: 'lawn' }]).stats.cells, 1);
});

test('贴地形边界的半格物品可独立框选、旋转、覆盖和恢复底稿', () => {
  const box = { ...site, w: 2, d: 1 };
  const bench = { id: 'bench', turn: 0, w: 2, d: 1, x: 359.5, z: 278.5 };
  const lamp = { ...bench, id: 'lamp', w: 1 };
  const src = fresh();
  src.items.push(bench);
  assert.throws(() => capturePart(src, { ...box, w: 1 }, '截断'), /跨界/);
  const part = readPart(writePart(capturePart(src, box, '长椅')));
  assert.deepEqual([part.items[0].x, part.items[0].y], [-0.5, -0.5]);
  assert.deepEqual(transformPart(transformPart(part, 1), 3), part);
  const base = fresh();
  base.items.push(lamp);
  const project = createProject(island);
  project.boards[0].plan = add(base, part, { cover: true }).plan;
  const saved = readProject(writeProject(project), island.shapes).boards[0].plan;
  assert.deepEqual(saved.items, [bench]);
  assert.deepEqual(detachPart(saved, 1).items, [bench]);
  assert.deepEqual(removePart(island, saved, 1, false), base);
  const moved = add(saved, part, { move: 1, turn: 1, x: 365 }).plan;
  assert.deepEqual(moved.items, [lamp, { ...bench, turn: 1, x: 364.5, z: 277.5 }]);
  assert.deepEqual(removePart(island, moved, 1, false), base);
});

test('组件边缘可借临海地形支撑路面，不能在此堆山、挖河或随移动越线', () => {
  const edge = { x: 354, z: 288 };
  const plan = fresh(),
    i = idx(site.x, site.z);
  const capture = () => capturePart(plan, { ...site, w: 2, d: 2 }, '岸边');
  plan.ground[i] = 1;
  plan.paving[i] = 3;
  const road = add(fresh(), capture(), edge);
  assert.equal(road.plan.paving[idx(edge.x, edge.z)], 3);
  assert.deepEqual(removePart(island, road.plan, road.instance.id, false), fresh());
  plan.ground[i] = plan.paving[i] = 0;
  for (const key of ['h', 'ground']) {
    plan[key][i] = key === 'h' ? 1 : 3;
    const part = capture();
    assert.throws(() => add(fresh(), part, edge), /黄虚线/);
    const legal = add(fresh(), part, { x: 355, z: 288 });
    const saved = structuredClone(legal.plan);
    assert.throws(
      () => add(legal.plan, part, { ...edge, move: legal.instance.id, cover: true }),
      /黄虚线/,
    );
    assert.deepEqual(legal.plan, saved);
    plan[key][i] = 0;
  }
});
