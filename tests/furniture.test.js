import test from 'node:test';
import assert from 'node:assert/strict';
import { terrainSnapshot } from '../scripts/terrain.js';
import { createIsland, idx } from '../src/core/island.js';
import { validItems } from '../src/core/construction.js';
import {
  createProject,
  writeProject,
  readProject,
  planWithout,
  readPart,
  writePart,
} from '../src/core/project.js';
import { capturePart, placePart, detachPart, removePart, partOf } from '../src/core/components.js';
import {
  addLayer,
  initialStack,
  appendStep,
  toggleLock,
  assertEditable,
} from '../src/core/layers.js';
import { expandGroups, lastGroupId } from '../src/core/item-groups.js';
import { editFurniture, furnitureBounds, transformFurniture } from '../src/core/furniture.js';
import { createAgent } from '../src/core/agent.js';
import { boardGuide, buildFrame } from '../src/core/builder/guide.js';

const reference = terrainSnapshot();
const island = createIsland(reference.shapes, reference.sources);
const table = {
  id: 'hab:1515',
  x: 380,
  z: 248,
  w: 2,
  d: 2,
  turn: 0,
  top: [{ id: 'hab:1550', x: 3, y: 3, turn: 1 }],
};
const chair = { id: 'chair', x: 383, z: 249, w: 1, d: 1, turn: 1 };
const stool = { ...chair, x: 385.5, z: 247.5 };
const box = { x: 380, z: 250, w: 5, d: 4 };
function layout(items = [table, chair, stool]) {
  const project = createProject(island);
  const board = project.boards[0];
  board.plan.items = structuredClone(items);
  board.stack = initialStack(board.plan, '原始摆设');
  return { project, board };
}
function commit(board, indices, op, options) {
  const result = editFurniture(island, board, indices, op, options);
  assert.ok(!result.problem, result.problem);
  const plan = { ...board.plan, items: result.items };
  board.stack = appendStep(board.stack, board.plan, plan, 'item', op);
  board.plan = plan;
  return result.selection;
}

test('家具框选 · 不同宽深与半格偏移一起旋转，四次复位，无取整漂移', () => {
  for (let w = 0.5; w <= 4; w += 0.5)
    for (let d = 0.5; d <= 4; d += 0.5) {
      const source = [table, { id: 'custom', x: 383.5, z: 251, w, d, turn: 0 }];
      let turned = source;
      for (let n = 1; n <= 4; n++) {
        turned = transformFurniture(turned, 0, 0, 1);
        assert.deepEqual(turned, transformFurniture(source, 0, 0, n));
        assert.ok(validItems(turned, []));
        const cur = furnitureBounds(turned),
          before = furnitureBounds(source);
        assert.ok(Math.abs(cur.x + cur.w / 2 - before.x - before.w / 2) <= 0.25);
        assert.ok(Math.abs(cur.z + cur.d / 2 - before.z - before.d / 2) <= 0.25);
        assert.deepEqual(turned[0].top, table.top);
      }
      assert.deepEqual(turned, source);
    }
  assert.throws(() => transformFurniture([table], 0.25), /半格/);
});

test('家具框选 · 只移动选中物品，允许成员跨过彼此原址，保留间隙物品与地面', () => {
  const { board } = layout([chair, { ...chair, x: 384 }, { ...chair, x: 387 }]);
  const { plan } = board;
  plan.ground[idx(383, 249)] = 1;
  plan.paving[idx(383, 249)] = 4;
  const before = structuredClone(plan);
  const tryMove = (dx) => editFurniture(island, board, [0, 1], 'move', { dx });
  assert.deepEqual(
    tryMove(1).items.map((i) => i.x),
    [384, 385, 387],
  );
  assert.match(tryMove(2.5).problem, /重叠/);
  assert.match(editFurniture(island, board, [0, 1], 'copy', { dx: 1 }).problem, /重叠/);
  const separated = editFurniture(island, board, [2, 0], 'move', { dz: 0.5 });
  assert.equal(separated.items[1].x, 384);
  assert.deepEqual(plan, before);
  commit(board, [0, 1], 'delete');
  assert.equal(board.plan.items.length, 1);
  assert.deepEqual(board.plan.paving, before.paving);
  assert.deepEqual(board.plan.ground, before.ground);
});

test('家具框选 · 图层锁、固定区、高差、河流与允许范围对整批生效，其他冲突可单独修复', () => {
  const { board } = layout();
  const source = structuredClone(board.plan);
  const trial = (opts) => editFurniture(island, board, [0, 1], 'move', opts);
  assert.match(trial({ dx: 34, dz: -30 }).problem, /固定/);
  assert.match(trial({ dx: 1, allowed: (x) => x !== 385 }).problem, /范围/);
  board.plan.h[idx(385, 249)] = 1;
  assert.match(trial({ dx: 1 }).problem, /同一高度/);
  board.plan.h[idx(385, 249)] = 0;
  board.plan.ground[idx(385, 249)] = 3;
  assert.match(trial({ dx: 1 }).problem, /河流/);
  board.plan.ground[idx(385, 249)] = 0;
  assert.deepEqual(board.plan, source);
  board.plan.h[idx(386, 247)] = 2;
  assert.ok(trial({ dz: 2 }).items);
  board.stack = addLayer(toggleLock(board.stack, 1), '可编辑层');
  for (const op of ['move', 'copy', 'group', 'ungroup', 'delete'])
    assert.throws(() => editFurniture(island, board, [0, 1], op), /锁定/);
  assert.throws(
    () =>
      assertEditable(board.stack, board.plan, {
        ...board.plan,
        items: board.plan.items.map((it, i) => (i === 2 ? it : { ...it, groupId: 9 })),
      }),
    /锁定/,
  );
});

test('家具框选 · 编组、合组、复制、解组、删除和恢复在项目与步骤中保持独立', () => {
  const { board, project } = layout();
  const start = structuredClone(board.plan);
  const selected = commit(board, [1, 0], 'group');
  assert.deepEqual(expandGroups(board.plan.items, [0]), new Set([0, 1]));
  const grouped = structuredClone(board.plan);
  const clone = commit(board, [1], 'copy', { dx: 8.5 });
  assert.deepEqual(clone, new Set([3, 4]));
  assert.notEqual(board.plan.items[0].groupId, board.plan.items[3].groupId);
  assert.notEqual(board.plan.items[0].top, board.plan.items[3].top);
  commit(board, [3], 'move', { turn: 1, dz: 2 });
  assert.deepEqual(board.plan.items.slice(0, 3), grouped.items);
  const beforeMerge = structuredClone(board.plan);
  commit(board, [...selected, 4], 'group');
  const id = board.plan.items[0].groupId;
  assert.deepEqual(
    board.plan.items.map((a) => a.groupId),
    [id, id, undefined, id, id],
  );
  commit(board, [4], 'ungroup');
  assert.ok(board.plan.items.every((i) => !i.groupId));
  const reopened = readProject(writeProject(project), island.shapes).boards[0];
  assert.deepEqual(reopened.plan, board.plan);
  assert.deepEqual(planWithout(island, reopened, new Set([5, 6])), beforeMerge);
  assert.deepEqual(planWithout(island, reopened, new Set([3, 4, 5, 6])), grouped);
  assert.deepEqual(planWithout(island, reopened, new Set([2, 3, 4, 5, 6])), start);
  commit(board, [0, 1], 'group');
  assert.ok(board.plan.items[0].groupId > id);
  commit(board, [0], 'delete');
  assert.deepEqual(
    board.plan.items.map((o) => o.id),
    [stool.id, table.id, chair.id],
  );
});

test('家具框选 · 部分捕获或覆盖被拒绝，组件的副本、移动、拆开或还原不会串组', () => {
  const { board } = layout();
  commit(board, [0, 1], 'group');
  const part = readPart(writePart(capturePart(board.plan, box, '茶桌椅')));
  assert.throws(() => capturePart(board.plan, { ...box, w: 3 }, '半组'), /家具组/);
  const placed = placePart(island, board.plan, part, { x: 390, z: 250 });
  assert.deepEqual(
    placed.plan.items.map((i) => i.groupId),
    [1, 1, undefined, 2, 2],
  );
  assert.throws(
    () => editFurniture(island, { ...board, plan: placed.plan }, [0, 3], 'delete'),
    /组件/,
  );
  assert.match(
    editFurniture(island, { ...board, plan: placed.plan }, [0], 'move', { dx: 10 }).problem,
    /组件/,
  );
  const moving = partOf(placed.plan, placed.instance);
  const moved = placePart(island, placed.plan, moving, {
    x: 390,
    z: 257,
    turn: 1,
    move: placed.instance.id,
  });
  const detached = detachPart(moved.plan, moved.instance.id);
  assert.deepEqual(expandGroups(detached.items, [3]), new Set([3, 4]));
  const cover = placePart(island, board.plan, part, { ...box, cover: true });
  assert.equal(lastGroupId(cover.plan), 2);
  assert.deepEqual(
    removePart(island, cover.plan, cover.instance.id).items.filter((item) => item.groupId),
    board.plan.items.slice(0, 2),
  );
  assert.throws(
    () => placePart(island, board.plan, part, { x: 377, z: 250, cover: true }),
    /跨界|家具组/,
  );
});

test('家具框选 · Agent 跨区保护、存档校验和分步建设保留编组、台面与位置', () => {
  const { project, board } = layout();
  const agent = createAgent(island);
  const current = () => ({ page: 'main', plan: board.plan, ref: false });
  const scope = [380, 248, 1, 1];
  const before = agent.context(current(), scope);
  commit(board, [0, 1], 'group');
  const task = agent.context(current(), scope);
  assert.notEqual(task.reply.base, before.reply.base);
  assert.equal(task.state.items[0].groupId, 1);
  assert.throws(
    () => agent.check(current(), { ...task.reply, ops: [{ rect: scope, ground: 'water' }] }, scope),
    /物品/,
  );
  const guide = boardGuide(project, board, reference, false);
  const last = buildFrame(guide, guide.steps.length);
  assert.deepEqual(
    last.items.find((o) => o.id === table.id),
    board.plan.items[0],
  );
  const invalid = JSON.parse(writeProject(project));
  for (const value of [0, 1.25, '1', null, 2]) {
    invalid.boards[0].plan.items[0].groupId = value;
    assert.throws(() => readProject(JSON.stringify(invalid), island.shapes), /物品|家具组/);
  }
});

test('家具编组 · 组件底稿、可见组与旧步骤的编号互不占用', () => {
  const { project, board } = layout();
  commit(board, [0, 1], 'group');
  const part = capturePart(board.plan, box, '茶桌椅');
  const covered = placePart(island, board.plan, part, { ...box, cover: true });
  board.stack = appendStep(board.stack, board.plan, covered.plan, 'layout', '覆盖原有桌椅');
  board.plan = covered.plan;
  const data = writeProject(project);
  assert.deepEqual(readProject(data, island.shapes).boards[0].plan, board.plan);
  const conflict = JSON.parse(data);
  for (const item of conflict.boards[0].plan.instances[0].under.items) item.groupId = 2;
  assert.throws(() => readProject(JSON.stringify(conflict), island.shapes), /底稿.*编号重复/);
  const restored = removePart(island, board.plan, covered.instance.id);
  board.stack = appendStep(board.stack, board.plan, restored, 'layout', '取回原桌椅');
  board.plan = restored;
  const repeated = placePart(island, restored, part, {
    x: 390,
    z: 250,
    groupFloor: lastGroupId(restored, board.stack),
  });
  assert.equal(repeated.plan.items.at(-1).groupId, 3);
  const visible = planWithout(island, board, new Set([4]));
  assert.deepEqual(visible, covered.plan);
});
