import test from 'node:test';
import assert from 'node:assert/strict';
import { terrain } from '../scripts/terrain.js';
import { createIsland, fresh, idx } from '../src/core/island.js';
import {
  createProject,
  readProject,
  writeProject,
  readPart,
  writePart,
  planWithout,
} from '../src/core/project.js';
import { habitatPart, builtins } from '../src/core/library.js';
import { definitions, validItems } from '../src/core/construction.js';
import { habitats, habitatId } from '../src/core/habitats/catalog.js';
import { checkHabitat, entries } from '../src/core/habitats/check.js';
import { alternatives, roleFor, replaceInHabitat } from '../src/core/habitats/edit.js';
import { hitHabitat } from '../src/renderer/parts/habitat-plan.js';
import { surfaceDelta, surfaceRect, topProblem } from '../src/core/habitats/surface.js';
import {
  transformPart,
  partOf,
  placePart,
  removePart,
  redecorate,
  detachPart,
} from '../src/core/components.js';
import { inspectPlan } from '../src/core/rules.js';
import { addLayer, appendStep, assertEditable, toggleLock } from '../src/core/layers.js';
import { createAgent } from '../src/core/agent.js';
import { partGuide, buildFrame } from '../src/core/builder/guide.js';
import { itemFaces } from '../src/renderer/item-model.js';
import { habitatSites } from '../src/renderer/parts/habitat-sites.js';
import { prepareItems, ItemDatabaseRequired } from '../src/core/items.js';
import { testItems } from './fixtures/items.js';

const island = createIsland(terrain());
const land = { x: 360, z: 278 },
  beach = { x: 335, z: 188 };
const designs = builtins(island.shapes).filter((p) => p.habitat);
const swap = (part, index, n, child) => replaceInHabitat(part, index, child, habitatId(n));
test('小栖地 · 36 张图纸、117 项清单、180 件物品，所有朝向均可在 V2 空岛放置并读回', () => {
  assert.equal(designs.length, 36);
  assert.equal(habitats.size, 36);
  const refs = designs.flatMap(entries);
  assert.equal(refs.length, 180);
  assert.equal(refs.filter((e) => e.parent).length, 18);
  const rules = [...habitats.values()].flatMap((d) => d.requirements);
  assert.equal(rules.length, 117);
  assert.equal(rules.filter((r) => typeof r.match === 'number').length, 50);
  for (const p of designs) {
    const design = habitats.get(p.habitat);
    assert.equal(p.w, design.size + 1);
    const pos = design.site === '沙滩' ? beach : land;
    for (let turn = 0; turn < 4; turn++) {
      const rotated = transformPart(p, turn);
      assert.deepEqual(readPart(writePart(rotated)), rotated);
      assert.deepEqual(transformPart(rotated, (4 - turn) % 4), p);
      const { plan, instance } = placePart(island, fresh(), p, { ...pos, turn, existing: [] });
      assert.deepEqual(inspectPlan(island, plan, false), [], p.name);
      assert.deepEqual(partOf(plan, instance), rotated);
      assert.ok(validItems(plan.items, plan.ground));
      for (const item of plan.items)
        assert.ok(itemFaces(item).every((f) => f.points.flat().every(Number.isFinite)));
    }
  }
});

test('小栖地 · 所有可替换位都有合规离线候选，指定款、错类和不合尺寸的桌椅不会放行', () => {
  let flexible = 0;
  for (const p of designs)
    for (const { index, slot, spec } of entries(p)) {
      const rule = roleFor(p, index, slot);
      const options = alternatives(p, index, slot);
      if (typeof rule.match === 'number') {
        assert.deepEqual(options, []);
        assert.throws(() => swap(p, index, 1128, slot), /指定/);
        continue;
      }
      flexible++;
      assert.ok(
        options.some(
          (other) =>
            other.id !== spec.id && checkHabitat(replaceInHabitat(p, index, slot, other.id)).ok,
        ),
        p.name + ' · ' + spec.name,
      );
    }
  assert.equal(flexible, 125);
  const p = habitatPart(5001);
  assert.throws(() => swap(p, 0, 1128), /同类/);
  assert.equal(checkHabitat(swap(p, 0, 1515)).ok, false);
  assert.throws(() => placePart(island, fresh(), swap(p, 1, 1142), land), /1×1/);
  assert.equal(p.items[0].id, 'hab:1516');
  const pair = habitatPart(1007);
  assert.equal(checkHabitat(pair).checks.find((c) => c.label === '座椅').count, '3 / 3');
  assert.ok(habitats.get(1007).note.includes('实测'));
});

test('小栖地 · 相邻需共边连通，靠水跟随转向，三色逐项计数，缺少指定物或无关类别会被识别', () => {
  const pair = habitatPart(5001);
  pair.items[0].y = 0;
  pair.items[1].y = 1;
  assert.match(checkHabitat(pair).issues[0], /共边/);
  pair.items[0].y = 0.5;
  assert.ok(checkHabitat(pair).ok);
  const flowers = habitatPart(1002);
  flowers.items[0].y = 1;
  assert.match(checkHabitat(flowers).issues[0], /重叠/);
  const water = habitatPart(2003);
  water.items[2].x = 0;
  water.items[2].y = 0;
  for (let turn = 0; turn < 4; turn++)
    assert.match(checkHabitat(transformPart(water, turn)).issues[0], /水域/);
  const stream = habitatPart(2004);
  stream.terrain.fill(0);
  assert.throws(() => readPart(writePart(stream)), /水域/);
  let colors = habitatPart(2005);
  for (const i of [0, 1, 2]) colors = swap(colors, i, 52003);
  assert.match(checkHabitat(colors).issues[0], /白色/);
  assert.ok(checkHabitat(swap(colors, 1, 50194)).ok);
  const fixed = habitatPart(1001);
  fixed.items[0].id = 'hab:1142';
  assert.match(checkHabitat(fixed).issues[0], /银杏叶长椅/);
});

test('小栖地 · 旋转后按图点取两杯饮品，微调始终沿屏幕方向', () => {
  for (let turn = 0; turn < 4; turn++) {
    const p = transformPart(habitatPart(5004), turn);
    const host = p.items[0];
    for (const [slot, child] of host.top.entries()) {
      const before = surfaceRect(host, child, definitions);
      const result = hitHabitat(
        p,
        host.x + (turn % 2 ? 0.5 : 1) + before.dx,
        host.y + (turn % 2 ? 1 : 0.5) + before.dy,
      );
      assert.deepEqual(result, { index: 0, slot });
      for (const [dx, dy] of [
        [1, 0],
        [0, -1],
        [-1, 0],
        [0, 1],
      ]) {
        const [x, y] = surfaceDelta(host.turn, dx, dy);
        const moved = surfaceRect(host, { ...child, x: child.x + x, y: child.y + y }, definitions);
        assert.equal(Math.sign(moved.dx - before.dx), dx);
        assert.equal(Math.sign(moved.dy - before.dy), dy);
      }
    }
  }
});

test('小栖地 · 桌面禁放格、越界、重叠和换桌后重新排放，两杯饮品不被删除', () => {
  const p = habitatPart(5004);
  const invalid = swap(p, 0, 1491);
  assert.match(checkHabitat(invalid).issues[0], /承载面/);
  assert.equal(invalid.items[0].top.length, 2);
  const valid = swap(invalid, 0, 1252);
  assert.ok(checkHabitat(valid).ok);
  assert.equal(valid.items[0].top.length, 2);
  valid.items[0].top[1].x = valid.items[0].top[0].x;
  assert.match(topProblem(valid.items[0], definitions), /重叠/);
  const vase = habitatPart(5002);
  const pot = vase.items[0].top[0];
  Object.assign(pot, { x: 0, y: 0 });
  assert.match(topProblem(vase.items[0], definitions), /禁放/);
  assert.throws(() => readPart(writePart(vase)), /占地/);
  pot.x = 10;
  assert.match(topProblem(vase.items[0], definitions), /超出/);
  for (const bad of [
    { ...pot, x: 0.5 },
    { ...pot, x: 3, y: 3, top: [] },
    { ...pot, id: 'custom' },
    null,
  ]) {
    vase.items[0].top = [bad];
    assert.throws(() => readPart(writePart(vase)));
  }
  const forged = JSON.parse(writePart(p));
  forged.habitat = 6000;
  assert.throws(() => readPart(JSON.stringify(forged)), /小栖地/);
  forged.habitat = 5001;
  assert.throws(() => readPart(JSON.stringify(forged)), /小栖地/);
});

test('小栖地 · 选址按当前岛形、绘制范围和整块地基，海滩与内陆互斥，临水优先沿用已有水域', () => {
  const sand = habitatPart(1008),
    bank = habitatPart(2001);
  const allowed = () => true;
  const picks = habitatSites(island, fresh(), sand, land, allowed, false);
  assert.ok(picks.length > 0);
  for (const { x, z } of picks)
    assert.doesNotThrow(() => placePart(island, fresh(), sand, { x, z }));
  assert.throws(() => placePart(island, fresh(), sand, land), /沙滩/);
  assert.throws(() => placePart(island, fresh(), bank, beach), /内陆/);
  assert.throws(() => placePart(island, fresh(), sand, { ...beach, allowed: () => false }), /范围/);
  assert.throws(() => placePart(island, fresh(), sand, { ...beach, offset: 1 }), /第 1 层/);
  const before = fresh();
  before.h[idx(land.x, land.z)] = 1;
  assert.throws(() => placePart(island, before, bank, land), /高差/);
  before.h.fill(0);
  for (let x = land.x; x < land.x + 5; x++) before.ground[idx(x, land.z - 4)] = 3;
  const { plan, instance, covering } = placePart(island, before, bank, land);
  assert.equal(covering, false);
  assert.deepEqual(plan.ground, before.ground);
  assert.deepEqual(removePart(island, plan, instance.id), before);
  const paved = fresh();
  paved.ground[idx(land.x, land.z)] = 1;
  paved.paving[idx(land.x, land.z)] = 3;
  assert.throws(() => placePart(island, paved, habitatPart(1002), land), /硬质路面/);
  const dry = placePart(island, paved, habitatPart(5001), land);
  assert.deepEqual(dry.plan.paving, paved.paving);
});

test('小栖地 · 覆盖、复制、旋转、移动、拆开和移除保留桌面副本和底稿', () => {
  const p = habitatPart(5004);
  const page = fresh();
  page.items.push({ id: 'chair', w: 1, d: 1, turn: 0, ...land });
  assert.throws(() => placePart(island, page, p, land), /覆盖/);
  const first = placePart(island, page, p, { ...land, cover: true });
  const duplicate = placePart(island, first.plan, p, { x: 380, z: 278 });
  const moved = placePart(island, duplicate.plan, partOf(duplicate.plan, first.instance), {
    move: first.instance.id,
    x: 390,
    z: 275,
    turn: 1,
  });
  assert.deepEqual(
    moved.plan.items.find((i) => i.id === 'chair'),
    page.items[0],
  );
  const hosts = moved.plan.items.filter((i) => i.top);
  hosts[0].top[0].id = 'hab:2010100';
  assert.equal(hosts[1].top[0].id, 'hab:2040010');
  assert.equal(p.items[0].top[0].id, 'hab:2040010');
  const loose = detachPart(moved.plan, moved.instance.id);
  assert.deepEqual(loose.items, moved.plan.items);
  assert.ok(validItems(loose.items, loose.ground));
  const cleared = removePart(
    island,
    removePart(island, moved.plan, moved.instance.id),
    duplicate.instance.id,
  );
  assert.deepEqual(cleared, page);
});

test('小栖地 · 多个组件原地调换摆件，回退后恢复原顺序和覆盖前的内容', () => {
  const project = createProject(island);
  const board = project.boards[0];
  const before = fresh();
  before.items.push({ id: 'chair', ...land, w: 1, d: 1, turn: 0 });
  const first = placePart(island, before, habitatPart(5004), { ...land, cover: true });
  const both = placePart(island, first.plan, habitatPart(1002), { ...land, x: 378 }).plan;
  const draft = swap(partOf(both, first.instance), 0, 2010100, 0);
  const edited = redecorate(island, both, first.instance.id, draft.items);
  assert.deepEqual(edited.instances, both.instances);
  assert.deepEqual(edited.items.slice(1), both.items.slice(1));
  board.plan = edited;
  board.stack = appendStep(board.stack, both, edited, 'part', '调整');
  assert.deepEqual(planWithout(island, board, new Set([1])), both);
  assert.deepEqual(removePart(island, edited, first.instance.id).items.at(-1), before.items[0]);
  draft.items[0].top[0].x = -1;
  assert.throws(() => redecorate(island, both, first.instance.id, draft.items), /超出/);
  assert.equal(edited.items[0].top[0].x, 6);
});

test('小栖地 · 仅换桌上物也计入撤销、图层锁、项目重开与 Agent 底稿', () => {
  const project = createProject(island);
  const board = project.boards[0];
  const first = placePart(island, board.plan, habitatPart(5004), land);
  board.stack = appendStep(board.stack, board.plan, first.plan, 'part', '布景');
  board.plan = first.plan;
  const edit = swap(partOf(board.plan, first.instance), 0, 2010100, 0);
  const second = redecorate(island, board.plan, first.instance.id, edit.items);
  const locked = addLayer(toggleLock(board.stack, 1), '调整');
  assert.throws(() => assertEditable(locked, first.plan, second), /锁定/);
  const agent = createAgent(island);
  const context = (plan) => agent.context({ page: 'main', plan, ref: false }, [359, 274, 6, 6]);
  const a = context(first.plan),
    b = context(second);
  assert.notEqual(a.reply.base, b.reply.base);
  assert.equal(b.state.components[0].habitat, 5004);
  assert.equal(b.state.items[0].top[0].id, 'hab:2010100');
  assert.throws(() =>
    agent.check(
      { page: 'main', plan: second, ref: false },
      { ...b.reply, ops: [{ rect: [360, 278, 1, 1], ground: 'road' }] },
      b.reply.scope,
    ),
  );
  board.stack = appendStep(board.stack, first.plan, second, 'part', '调整饮品');
  board.plan = second;
  project.library.push(edit);
  const saved = readProject(writeProject(project), island.shapes);
  assert.deepEqual(saved.library[0], edit);
  assert.deepEqual(saved.boards[0].plan, second);
  assert.deepEqual(planWithout(island, saved.boards[0], new Set([2])), first.plan);
  assert.throws(() => planWithout(island, saved.boards[0], new Set([1])), /也改了/);
  assert.deepEqual(planWithout(island, saved.boards[0], new Set([1, 2])), fresh());
});

test('小栖地 · 分步建设按承载面分组，三种路线均保留附属物及其名称', () => {
  const p = habitatPart(1006);
  const index = p.items.findIndex((i) => i.top);
  const varied = swap(p, index, 2010307, 0);
  for (const mode of ['learn', 'efficient', 'area']) {
    const guide = partGuide(varied, mode);
    assert.deepEqual(guide.issues, []);
    assert.ok(guide.steps.some((s) => s.detail.includes('海岸风情烤串')));
    assert.ok(guide.steps.some((s) => s.detail.includes('珍蟹腌笃鲜')));
    const plan = buildFrame(guide, guide.steps.length);
    assert.equal(plan.items.filter((o) => o.top).length, 2);
  }
});

test('小栖地 · 引用本地家具需加载物品库，同编号去重，禁放家具不可替换', () => {
  const p = habitatPart(5001);
  const instance = structuredClone(p);
  instance.items[1].id = 'game:9:2284';
  assert.throws(() => readPart(writePart(instance)), ItemDatabaseRequired);
  const top = habitatPart(5002);
  top.items[0].top[0].id = 'game:9:999999';
  assert.throws(() => readPart(writePart(top)), ItemDatabaseRequired);
  prepareItems(testItems())();
  const chairs = alternatives(p, 1);
  assert.ok(chairs.some((s) => s.id === 'game:9:2284'));
  assert.ok(chairs.every((s) => !s.restriction));
  assert.equal(alternatives(p, 0).filter((s) => (s.number ?? s.entityId) === 1516).length, 1);
  const changed = replaceInHabitat(p, 1, undefined, 'game:9:2284');
  assert.deepEqual(readPart(writePart(changed)), changed);
  assert.throws(() => replaceInHabitat(p, 0, undefined, 'game:9:1776'), /同类/);
  assert.throws(() => replaceInHabitat(p, 1, undefined, 'game:35:80022'), /同类/);
});
