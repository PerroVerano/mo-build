import assert from 'node:assert/strict';
import test from 'node:test';
import { terrain } from '../scripts/terrain.js';
import { createIsland, fresh } from '../src/core/island.js';
import { definitions, validItems } from '../src/core/construction.js';
import {
  createProject,
  readProject,
  writeProject,
  readPart,
  writePart,
  planWithout,
} from '../src/core/project.js';
import { prepareItems, ItemDatabaseRequired } from '../src/core/items.js';
import { addLayer, toggleLock, appendStep, assertEditable } from '../src/core/layers.js';
import {
  capturePart,
  transformPart,
  placePart,
  detachPart,
  removePart,
} from '../src/core/components.js';
import { createAgent } from '../src/core/agent.js';
import {
  copyTopSelection,
  transformTop,
  tableSurface,
  topCandidate,
  topPositions,
  topProblem,
  fitTop,
  surfaceRect,
} from '../src/core/habitats/surface.js';
import { partGuide, buildFrame } from '../src/core/builder/guide.js';
import { itemFaces, addItemMesh } from '../src/renderer/item-model.js';
import { reviewSites } from '../src/core/review.js';
import { createCanvas } from '@napi-rs/canvas';
import { drawTableTarget } from '../src/renderer/items/target.js';
import { testItems } from './fixtures/items.js';

prepareItems(testItems())();
const island = createIsland(terrain());
const table = { id: 'game:9:1515', w: 2, d: 2, x: 380, z: 249, turn: 0 };
const tea = { id: 'game:9:1550', x: 3, y: 3, turn: 0 };
const candle = { id: 'game:9:1291', x: 0, y: 4, turn: 1 };
const third = { id: 'game:9:2257', x: 3, y: 8, turn: 2 };
const decorated = { ...table, top: [tea, candle, third] };
const box = { x: 380, z: 250, w: 3, d: 3 };

test('台面 · 10×10 圆桌有 37 个茶壶落点，多件占用、禁放与越界共用同一组检查', () => {
  assert.equal(tableSurface(definitions.get(table.id)).excluded.length, 12);
  assert.equal(topPositions(table, definitions, 4, 4).length, 37);
  assert.ok(validItems([decorated], []));
  assert.equal(topProblem(decorated, definitions), '');
  for (const [w, d, child] of [
    [2, 2, candle],
    [4, 2, third],
    [2, 4, { ...third, turn: 1 }],
    [4, 4, tea],
  ]) {
    const anchors = topPositions(decorated, definitions, w, d);
    for (let y = 0; y < 10; y++)
      for (let x = 0; x < 10; x++) {
        const item = { ...table, top: [...decorated.top, { ...child, x, y }] };
        assert.equal(
          !topProblem(item, definitions),
          anchors.some((a) => a.x === x && a.y === y),
        );
      }
  }
  for (const [edit, reason] of [
    [{ x: 0, y: 0 }, /禁放/],
    [{ x: 9 }, /超出/],
    [{ x: 0 }, /重叠/],
    [{ x: 0.5 }, /无效/],
    [{ turn: 4 }, /无效/],
    [{ top: [tea] }, /无效/],
    [{ id: 'game:9:1776' }, /无效/],
  ]) {
    const item = { ...table, top: [{ ...tea, ...edit }, candle] };
    assert.match(topProblem(item, definitions), reason);
    assert.ok(!validItems([item], []));
  }
  assert.ok(topProblem({ id: 'game:35:80073', top: [{ ...candle, x: 0, y: 0 }] }, definitions));
  assert.ok(topProblem({ ...table, top: [] }, definitions));
});

test('台面 · 满格可用，换桌保留排序与数量，无法重排不改动原位', () => {
  const desk = { id: 'hab:1252', top: [] };
  for (let y = 0; y < 6; y += 2) for (let x = 0; x < 12; x += 2) desk.top.push({ ...candle, x, y });
  assert.equal(desk.top.length, 18);
  assert.equal(topProblem(desk, definitions), '');
  assert.deepEqual(topPositions(desk, definitions, 2, 2), []);
  const wide = definitions.get(third.id);
  assert.equal(topCandidate(desk, definitions, wide, 0), undefined);
  const gap = { ...desk, top: desk.top.filter((c) => c.x !== 4) };
  assert.deepEqual(topCandidate(gap, definitions, wide, 0), { id: third.id, x: 4, y: 1, turn: 1 });
  assert.deepEqual(topCandidate(gap, definitions, wide, 3), { id: third.id, x: 4, y: 1, turn: 3 });
  assert.deepEqual(topCandidate(table, definitions, definitions.get(tea.id), 0), tea);
  const smaller = { ...desk, id: 'hab:1516' };
  const before = structuredClone(smaller);
  assert.equal(fitTop(smaller, definitions), false);
  assert.deepEqual(smaller, before);
  const rearranged = { ...decorated, id: 'hab:1252' };
  assert.ok(fitTop(rearranged, definitions));
  assert.equal(topProblem(rearranged, definitions), '');
  assert.deepEqual(
    rearranged.top.map((t) => t.id),
    decorated.top.map((t) => t.id),
  );
  assert.equal(third.y, 8);
});

test('台面 · 多件随组件四向旋转，保存底稿、拆开、撤销和分步建设保留偏移', () => {
  const plan = fresh();
  plan.items = [decorated];
  const part = readPart(writePart(capturePart(plan, box, '茶桌')));
  assert.deepEqual(part.items[0].top, decorated.top);
  for (let turn = 0; turn < 4; turn++) {
    const rotated = transformPart(part, turn);
    const { plan: placed, instance } = placePart(island, plan, part, { ...box, turn, cover: true });
    const obj = placed.items[0];
    assert.deepEqual(obj.top, decorated.top);
    assert.notEqual(obj.top, part.items[0].top);
    assert.equal(surfaceRect(obj, third, definitions).turn, (turn + 2) % 4);
    assert.ok(itemFaces(obj).length > itemFaces(table).length);
    assert.ok(addItemMesh([obj], () => 0).every(Number.isFinite));
    assert.deepEqual(removePart(island, placed, instance.id).items, plan.items);
    assert.deepEqual(detachPart(placed, instance.id).items[0].top, decorated.top);
    const guide = partGuide(rotated, 'efficient');
    assert.match(guide.steps.find((step) => step.kind === 'item').detail, /橘子茶壶组（3, 3，朝/);
    assert.deepEqual(buildFrame(guide, guide.steps.length).items[0].top, decorated.top);
  }
  const missing = structuredClone(part);
  missing.items[0].top[2].id = 'game:9:999999';
  assert.throws(() => readPart(writePart(missing)), ItemDatabaseRequired);
});
test('台面 · 只改第三件摆件也受图层锁和跨选区底稿保护，项目重开可回退', () => {
  const project = createProject(island),
    board = project.boards[0];
  const first = fresh();
  first.items = [decorated];
  const next = structuredClone(first);
  next.items[0].top[2].turn = 0;
  board.stack = appendStep(board.stack, board.plan, first, 'item', '摆桌');
  assert.throws(
    () => assertEditable(addLayer(toggleLock(board.stack, 1), '调整'), first, next),
    /锁定/,
  );
  board.stack = appendStep(board.stack, first, next, 'item', '转动蜡烛');
  board.plan = next;
  const saved = readProject(writeProject(project), island.shapes).boards[0];
  assert.deepEqual(saved.plan, next);
  assert.deepEqual(planWithout(island, saved, new Set([2])), first);
  const agent = createAgent(island);
  const context = (plan) => agent.context({ page: 'main', plan, ref: false }, [380, 249, 1, 1]);
  const task = context(saved.plan);
  assert.notEqual(task.reply.base, context(first).reply.base);
  assert.deepEqual(task.state.items, [next.items[0]]);
  task.state.items[0].top[2].turn = 3;
  assert.equal(saved.plan.items[0].top[2].turn, 0);
});

test('台面 · 旋转后的长桌高亮和载物合计与实际占地相符', () => {
  const host = {
    id: 'hab:1252',
    w: 2,
    d: 1,
    x: 380,
    z: 249,
    turn: 1,
    top: [{ ...tea, x: 0, y: 0 }],
  };
  const plan = fresh();
  plan.items.push(host);
  assert.match(
    reviewSites(plan, island.shapes, false).find((v) => v.code === 'load').message,
    /2 件物品/,
  );
  const c = createCanvas(150, 240).getContext('2d');
  drawTableTarget(c, host, (x, z) => [(x - 380) * 100 + 20, (z - 249) * 100 + 20], false);
  const alpha = (x, y) => c.getImageData(x, y, 1, 1).data[3];
  assert.ok(alpha(50, 190) > 0);
  assert.equal(alpha(135, 40), 0);
  assert.equal(alpha(40, 235), 0);
});

test('台面多选 · 成组复制保留中间空位，局部编号与桌椅组独立，保存重开不串组', () => {
  const pair = [
    { ...candle, groupId: 1 },
    { ...candle, x: 8, groupId: 1 },
  ];
  const host = { ...table, groupId: 1, top: [tea, ...pair] };
  const other = { id: 'chair', w: 1, d: 1, x: 383, z: 249, turn: 0, groupId: 1 };
  const result = copyTopSelection(host, definitions, [1]);
  assert.deepEqual(result.selection, new Set([3, 4]));
  assert.deepEqual(result.top, [
    tea,
    ...pair,
    ...pair.map((child) => ({ ...child, y: 2, groupId: 2 })),
  ]);
  assert.equal(host.top.length, 3);
  const project = createProject(island);
  const board = project.boards[0];
  board.plan.items = [{ ...host, top: result.top }, other];
  const reopened = readProject(writeProject(project), island.shapes);
  assert.deepEqual(reopened.boards[0].plan.items, board.plan.items);
  const component = readPart(writePart(capturePart(board.plan, { ...box, w: 5 }, '台面编组')));
  assert.deepEqual(component.items[0].top, result.top);
  const turned = transformTop(result.top, definitions, 0, 0, 1);
  assert.equal(topProblem({ ...host, top: turned }, definitions), '');
  assert.deepEqual(transformTop(turned, definitions, 0, 0, 3), result.top);
  for (const groupId of [0, undefined, null, '1', -1, 0.5, 2]) {
    assert.ok(topProblem({ ...table, top: [{ ...pair[0], groupId }, pair[1]] }, definitions));
  }
  assert.equal(copyTopSelection(host, definitions, [0, 1, 2]), undefined);
});
test('台面多选 · 换桌保持组内朝向和距离，不能塞进小桌时不拆散摆件', () => {
  const row = [
    { ...candle, groupId: 1, x: 0, y: 8 },
    { ...candle, groupId: 1, x: 8, y: 8 },
  ];
  const smaller = { id: 'hab:1516', top: structuredClone(row) };
  assert.equal(fitTop(smaller, definitions), false);
  assert.deepEqual(smaller.top, row);
  const desk = { id: 'hab:1252', top: structuredClone(row) };
  assert.ok(fitTop(desk, definitions));
  assert.equal(topProblem(desk, definitions), '');
  assert.deepEqual(
    desk.top.map((t) => t.groupId),
    [1, 1],
  );
  assert.equal(desk.top[1].x - desk.top[0].x, 8);
  assert.equal(desk.top[1].y, desk.top[0].y);
  assert.equal(desk.top[1].turn, desk.top[0].turn);
  const mixed = [
    { ...third, x: 2, y: 0 },
    { ...candle, x: 0, y: 0 },
  ];
  let turned = mixed;
  for (let i = 0; i < 4; i++) turned = transformTop(turned, definitions, 0, 0, 1);
  assert.deepEqual(turned, mixed);
  assert.throws(() => transformTop(turned, definitions, 0.5, 0), /整小格/);
});
