import assert from 'node:assert/strict';
import test from 'node:test';
import { terrain } from '../scripts/terrain.js';
import { createAgent } from '../src/core/agent.js';
import {
  capturePart,
  detachPart,
  partOf,
  placePart,
  transformPart,
} from '../src/core/components.js';
import { checkNewPart } from '../src/core/part-capture.js';
import { creditsOf } from '../src/core/credits.js';
import { createIsland, fresh, idx } from '../src/core/island.js';
import { appendStep } from '../src/core/layers.js';
import { builtins } from '../src/core/library.js';
import {
  createProject,
  planWithout,
  readPart,
  readProject,
  writePart,
  writeProject,
} from '../src/core/project.js';
import { creditTitle, localCreations } from '../src/renderer/credits.js';

const island = createIsland(terrain());
const parts = builtins(island.shapes);
const park = parts.find((p) => p.name === '林间喷泉');
const byline = { author: '青屿', sourceUrl: 'https://example.org/作品?item=1&v=2#平面' };
const site = { x: 360, z: 278 };

test('组件库只收录两款通用组件和 36 张小栖地图纸，图纸标明资料来源', () => {
  assert.deepEqual(
    parts.filter((p) => !p.habitat).map((p) => p.name),
    ['蔷薇水庭', '林间喷泉'],
  );
  const designs = parts.filter((p) => p.habitat);
  assert.equal(designs.length, 36);
  for (const design of designs) {
    const copy = readPart(writePart(design));
    assert.match(copy.sourceUrl, /^https:\/\/github\.com\/devilr33f\/CozyGameData\//);
    assert.equal(copy.author, undefined);
  }
});

test('组件可以只留作者或来源，空字段省略，悬浮文字不拼接空行', () => {
  const plain = structuredClone(park);
  delete plain.author;
  const read = (details) => readPart(writePart({ ...plain, ...details }));
  assert.deepEqual(read({ author: '  ', sourceUrl: '' }), plain);
  assert.equal(creditTitle(plain.name, plain), plain.name);
  const signed = read({ author: '  <青 & 屿>  ' });
  assert.equal(creditTitle(plain.name, signed), plain.name + '\n作者　<青 & 屿>');
  const linked = read({ sourceUrl: '  http://example.org/a?q=2  ' });
  assert.equal(creditTitle(plain.name, linked), plain.name + '\n来源　http://example.org/a?q=2');
  assert.deepEqual(creditsOf(read(byline)), byline);
});

test('文件中的换行、方向控制符、非网页地址和带账号的网址不能进入署名', () => {
  const raw = JSON.parse(writePart(park));
  const read = (details) => readPart(JSON.stringify({ ...raw, ...details }));
  for (const author of [
    false,
    {},
    null,
    '甲\n乙',
    '甲\u202e乙',
    '\t名字',
    '甲\u2028乙',
    '名'.repeat(65),
  ])
    assert.throws(() => read({ author }), /作者/);
  for (const sourceUrl of [
    23,
    [],
    null,
    'file:///tmp/map',
    'data:text/plain,work',
    'javascript:alert(1)',
    '//example.org',
    'https://',
    'https:///test',
    'http://[',
    'https://example.org\\a',
    'https://user@example.org/',
    'https://:secret@example.org',
    'https://example.org/\u2067path',
    'https://example.org/\nname',
    'https://example.org/a b',
    'https://example.org/' + 'b'.repeat(2048),
  ])
    assert.throws(() => read({ sourceUrl }), /来源/);
});

test('旋转、移动再另存时保留署名，不改写原件、不污染被覆盖的底稿或 AI 任务', () => {
  const local = readPart(writePart({ ...park, ...byline }));
  const rotated = transformPart(local, 1);
  assert.deepEqual(creditsOf(rotated), byline);
  const a = placePart(island, fresh(), rotated, site);
  const b = placePart(island, a.plan, partOf(a.plan, a.instance), {
    ...site,
    x: 365,
    turn: 1,
    move: a.instance.id,
  });
  assert.deepEqual(creditsOf(b.instance), byline);
  assert.deepEqual(creditsOf(b.instance.under), {});
  assert.deepEqual(creditsOf(readPart(writePart(partOf(b.plan, b.instance)))), byline);
  assert.deepEqual(creditsOf(local), byline);
  const task = createAgent(island).context(
    { page: 'main', plan: b.plan, ref: false },
    [360, 260, 25, 20],
  );
  assert.equal(task.state.components[0].name, local.name);
  assert.doesNotMatch(JSON.stringify(task), /青屿|example\.org/);
});

function withHistory() {
  const project = createProject(island, '松林');
  project.author = '岛主';
  project.library.push({ ...park, ...byline });
  const board = project.boards[0];
  function commit(plan) {
    board.stack = appendStep(board.stack, board.plan, plan, 'part', '喷泉');
    board.plan = plan;
  }
  commit(placePart(island, board.plan, project.library[0], site).plan);
  const original = board.plan.instances[0];
  commit(
    placePart(island, board.plan, partOf(board.plan, original), {
      x: 380,
      z: 275,
      move: original.id,
      turn: 1,
    }).plan,
  );
  return project;
}

test('项目、库条目、移动后的实例及其历史记录保留原始署名', () => {
  const project = withHistory();
  const saved = readProject(writeProject(project), island.shapes);
  assert.deepEqual(creditsOf(saved), { author: '岛主' });
  assert.deepEqual(creditsOf(saved.library[0]), byline);
  const board = saved.boards[0];
  assert.equal(board.stack.steps.length, 2);
  assert.deepEqual(creditsOf(board.plan.instances[0]), byline);
  const initial = planWithout(island, board, new Set([2]));
  assert.equal(initial.instances[0].x, site.x);
  assert.deepEqual(creditsOf(initial.instances[0]), byline);
  assert.deepEqual(saved, project);
});

test('导入项目时也检查库条目、实例、底稿和历史步骤里的来源', () => {
  const raw = JSON.parse(writeProject(withHistory()));
  const board = raw.boards[0],
    instance = board.plan.instances[0];
  const old = board.stack.steps[1].delta.instances[0][2];
  for (const entry of [raw, raw.library[0], instance, instance.under, old, old.under]) {
    const original = entry.sourceUrl;
    entry.sourceUrl = 'file:///tmp/secret';
    assert.throws(() => readProject(JSON.stringify(raw), island.shapes), /来源/);
    entry.sourceUrl = original;
  }
  assert.deepEqual(creditsOf(readProject(JSON.stringify(raw), island.shapes)), { author: '岛主' });
});

function profile() {
  const prefs = new Map();
  return {
    localStorage: { setItem: (k, v) => prefs.set(k, v), getItem: (k) => prefs.get(k) ?? null },
  };
}
function pathPart() {
  const p = fresh();
  p.ground[idx(site.x, site.z)] = 1;
  return capturePart(p, { ...site, w: 3, d: 3 }, '石板路');
}

test('创建记录只在原来的浏览器中有效，跨蓝图放置、旋转、重开和回看可以辨认自己的组件', () => {
  const view = profile();
  const author = localCreations(view);
  const part = pathPart();
  assert.equal(author.register(part), true);
  const project = createProject(island, '小路');
  project.library.push(part);
  const board = project.boards[0];
  const placed = placePart(island, board.plan, part, { ...site, turn: 1 });
  board.stack = appendStep(board.stack, board.plan, placed.plan, 'part', '放置');
  const copy = partOf(placed.plan, placed.instance);
  const moved = placePart(island, placed.plan, copy, { x: 375, z: 278, move: placed.instance.id });
  board.stack = appendStep(board.stack, placed.plan, moved.plan, 'part', '移动');
  board.plan = moved.plan;
  const reopened = readProject(writeProject(project), island.shapes);
  const saved = reopened.boards[0];
  const initial = planWithout(island, saved, new Set([2]));
  const here = localCreations(view);
  const elsewhere = localCreations(profile());
  for (const entry of [reopened.library[0], saved.plan.instances[0], initial.instances[0], copy]) {
    assert.equal(here.owns(entry), true);
    assert.equal(elsewhere.owns(entry), false);
  }
  const task = createAgent(island).context(
    { page: 'main', plan: board.plan, ref: false },
    [370, 260, 20, 20],
  );
  assert.ok(!JSON.stringify(task).includes(part.creationId));
});

test('原作者重新导入自己的文件也不能改名，署名与否均不接受文件指定的本地身份', () => {
  const author = localCreations(profile());
  const part = pathPart();
  author.register(part);
  for (const info of [{}, byline, { sourceUrl: byline.sourceUrl }]) {
    const text = writePart({ ...part, ...info });
    const raw = JSON.parse(text);
    assert.equal(Object.hasOwn(raw, 'creationId'), false);
    const imported = readPart(JSON.stringify({ ...raw, creationId: part.creationId }));
    assert.equal(imported.creationId, undefined);
    assert.equal(author.owns(imported), false);
    assert.deepEqual(creditsOf(imported), info);
    assert.equal(imported.name, part.name);
    assert.deepEqual(JSON.parse(writePart(imported)), raw);
  }
  assert.equal(author.owns(part), true);
  assert.deepEqual(creditsOf(part), {});
  for (const builtin of parts)
    assert.equal(author.owns({ ...builtin, creationId: part.creationId }), false);
  assert.equal(author.owns(pathPart()), false);
  const bad = JSON.parse(writeProject({ ...createProject(island), library: [part] }));
  bad.library[0].creationId = {};
  assert.throws(() => readProject(JSON.stringify(bad), island.shapes), /组件创建编号/);
});

test('禁用本地存储时，自己创建的组件只在本次编辑中可署名', () => {
  const author = localCreations({});
  const part = pathPart();
  assert.equal(author.register(part), false);
  assert.ok(author.owns(structuredClone(part)));
  assert.equal(localCreations({}).owns(part), false);
});

test('框选不能绕过组件署名保护，拆开、保存、重开后仍检查保留内容，清除后可以在原址新建', () => {
  const project = createProject(island);
  const board = project.boards[0];
  const { owns } = localCreations(profile());
  const area = { x: 359, z: 279, w: 5, d: 5 };
  const sub = { ...site, w: 2, d: 2 };
  function commit(plan, kind) {
    board.stack = appendStep(board.stack, board.plan, plan, kind, '编辑');
    board.plan = plan;
  }
  const placed = placePart(island, board.plan, readPart(writePart(pathPart())), site);
  commit(placed.plan, 'part');
  for (const box of [area, sub]) assert.throws(() => checkNewPart(board, box, owns), /导入或内置/);
  commit(detachPart(board.plan, placed.instance.id), 'detach');
  for (const box of [area, sub]) assert.throws(() => checkNewPart(board, box, owns), /拆出/);
  const unrelated = structuredClone(board.plan);
  unrelated.ground[idx(361, 277)] = 1;
  commit(unrelated, 'road');
  assert.doesNotThrow(() => checkNewPart(board, { x: 361, z: 277, w: 2, d: 2 }, owns));
  const saved = readProject(writeProject(project), island.shapes).boards[0];
  assert.throws(() => checkNewPart(saved, area, owns), /拆出/);
  const erased = structuredClone(board.plan);
  erased.ground[idx(site.x, site.z)] = 0;
  commit(erased, 'road');
  assert.doesNotThrow(() => checkNewPart(board, area, owns));
  commit(unrelated, 'road');
  assert.doesNotThrow(() => checkNewPart(board, area, owns));
});
