import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { terrainSnapshot } from '../scripts/terrain.js';
import { createIsland, fresh, idx } from '../src/core/island.js';
import { ridgeCuts, ridgeCode, cornerDirection, rotateCut } from '../src/core/corners.js';
import {
  editCell,
  roadCorner,
  visibleCorner,
  notchRelief,
  visibleNotch,
} from '../src/core/construction.js';
import {
  capturePart,
  transformPart,
  placePart,
  removePart,
  detachPart,
} from '../src/core/components.js';
import {
  createProject,
  readPart,
  writePart,
  readProject,
  writeProject,
  planWithout,
} from '../src/core/project.js';
import { appendStep, initialStack } from '../src/core/layers.js';
import { boardGuide, buildFrame } from '../src/core/builder/guide.js';
import { createAgent } from '../src/core/agent.js';
import { inspectPlan, floorProblem, itemProblem } from '../src/core/rules.js';

const ref = terrainSnapshot();
const { shapes } = ref;
const island = createIsland(shapes, ref.sources);
const at = (dx = 0, dz = 0) => idx(380 + dx, 250 + dz);
const i = at();
function trim(p, mode, index = i, direction) {
  return editCell(p, structuredClone(p), index, { mode, action: 'trim', direction }, shapes, false);
}
const square = [at(), at(1), at(1, -1), at(0, -1)];
for (const [mode, label] of [
  ['road', '路面三态'],
  ['mountain', '山体三态'],
  ['river', '河岸两态'],
]) {
  test(label + '修边 · 外角按方向循环，内角不变', () => {
    const page = fresh();
    const hill = mode === 'mountain',
      road = mode === 'road';
    const layer = hill ? page.h : page.ground;
    for (const j of square) layer[j] = hill ? 2 : road ? 1 : 3;
    const read = (j) =>
      road ? roadCorner(page, shapes, false, j) : visibleCorner(page, shapes, false, j, hill);
    const base = structuredClone(page);
    const states =
      mode === 'river'
        ? [
            [1, 2, 3, 4],
            [0, 0, 0, 0],
          ]
        : [
            [5, 6, 7, 8],
            [1, 2, 3, 4],
            [0, 0, 0, 0],
          ];
    for (const expected of states) {
      for (const j of square) trim(page, mode, j);
      assert.deepEqual(square.map(read), expected);
    }
    assert.deepEqual(page, base);
    for (const j of [at(-1), at(0, 1)]) layer[j] = layer[i];
    trim(page, mode);
    assert.equal((hill ? page.ridge : page.cut)[i], 0);
  });
}

test('相邻格补齐后隐藏圆弧，重新露出仍是原方向，再点才切换成斜边', () => {
  const page = fresh();
  page.ground[i] = page.ground[at(1)] = page.ground[at(0, 1)] = 1;
  page.cut[i] = 8;
  page.ridge[i] = 6;
  page.h[i] = 2;
  page.ground[at(-1)] = 1;
  page.h[at(0, 1)] = 2;
  assert.equal(roadCorner(page, shapes, false, i), 0);
  assert.equal(visibleCorner(page, shapes, false, i, true), 0);
  page.ground[at(-1)] = page.h[at(0, 1)] = 0;
  assert.equal(roadCorner(page, shapes, false, i), 8);
  assert.equal(visibleCorner(page, shapes, false, i, true), 6);
  trim(page, 'mountain');
  trim(page, 'road');
  assert.deepEqual([page.ridge[i], page.cut[i]], [2, 4]);
});

test('在内角落笔不抹去被遮住的弧线，新露出的直角从圆弧开始', () => {
  const p = fresh();
  for (const j of [i, at(-1), at(1), at(0, -1), at(0, 1)]) p.ground[j] = p.h[j] = 1;
  p.cut[i] = p.ridge[i] = 8;
  trim(p, 'road');
  trim(p, 'mountain');
  assert.deepEqual([p.cut[i], p.ridge[i]], [8, 8]);
  for (const j of [at(1), at(0, 1)]) p.ground[j] = p.h[j] = 0;
  trim(p, 'road');
  trim(p, 'mountain');
  assert.equal(p.cut[i], 6);
  assert.deepEqual(ridgeCuts(p.ridge[i]), [6, 8]);
  assert.equal(visibleCorner(p, shapes, false, i, true), 6);
});

test('河流覆盖圆弧路，河岸、路面切换互相独立，填河恢复材质、印花与底色', () => {
  const p = fresh();
  p.ground[i] = p.ground[at(1)] = p.ground[at(0, 1)] = 1;
  p.paving[i] = 9;
  p.stamp[i] = 7;
  p.under[i] = 10;
  p.cut[i] = 8;
  const original = structuredClone(p);
  editCell(p, original, i, { mode: 'river', action: 'draw' }, shapes, false);
  trim(p, 'river');
  assert.deepEqual([p.coveredRoad[i], p.cut[i], roadCorner(p, shapes, false, i)], [9, 1, 8]);
  const saved = structuredClone(p);
  trim(p, 'road');
  assert.deepEqual([p.coveredRoad[i], p.cut[i]], [5, 1]);
  trim(p, 'road');
  assert.deepEqual([p.coveredRoad[i], p.cut[i]], [1, 1]);
  trim(p, 'road');
  assert.deepEqual([p.coveredRoad[i], p.cut[i]], [9, 1]);
  const dry = structuredClone(saved);
  editCell(dry, saved, i, { mode: 'river', action: 'clear' }, shapes, false);
  assert.deepEqual(dry, original);
});

test('组件圆弧 · 保存、旋转、放置和移除都保留形状与覆盖前底稿', () => {
  const p = fresh();
  p.ground[i] = 1;
  p.cut[i] = 8;
  p.h[at(3)] = 1;
  p.ridge[at(3)] = 5;
  const part = capturePart(p, { x: 380, z: 250, w: 4, d: 3 }, '街角');
  const copy = readPart(writePart(part));
  let rotated = copy;
  for (const [road, ridge] of [
    [5, 6],
    [6, 7],
    [7, 8],
    [8, 5],
  ]) {
    rotated = transformPart(rotated, 1);
    assert.deepEqual(
      [...rotated.floor].filter((v, k) => v && k % 5 === 3),
      [road],
    );
    assert.deepEqual(
      [...rotated.terrain].filter((v, k) => v && k % 3 === 1),
      [ridge],
    );
  }
  assert.deepEqual(rotated, part);
  const under = fresh();
  under.ground[i] = 1;
  under.cut[i] = 7;
  const placed = placePart(island, under, copy, { x: 380, z: 250, turn: 1, cover: true });
  assert.equal(placed.plan.cut[at(1)], 5);
  assert.equal(placed.plan.ridge[at(2, -3)], 6);
  assert.deepEqual(removePart(island, placed.plan, placed.instance.id, false), under);
});

test('图层回看 · 每一步分别保留圆弧、斜边和直角，最高层与末种路面不串值', () => {
  const doc = createProject(island),
    board = doc.boards[0],
    hill = at(6);
  for (let x = 4; x <= 8; x++)
    for (let z = -2; z <= 2; z++)
      board.plan.h[at(x, z)] = Math.max(Math.abs(x - 6), Math.abs(z)) === 2 ? 1 : 4;
  board.plan.h[hill] = 7;
  for (const j of square) board.plan.ground[j] = 1;
  board.plan.paving[i] = 9;
  board.stack = initialStack(board.plan, '路面和山体');
  for (let n = 0; n < 3; n++) {
    const after = structuredClone(board.plan);
    trim(after, 'road');
    trim(after, 'mountain', hill);
    board.stack = appendStep(board.stack, board.plan, after, 'layout', '修边');
    board.plan = after;
  }
  const saved = readProject(writeProject(doc), shapes).boards[0];
  assert.deepEqual(saved, board);
  assert.equal(saved.stack.steps.length, 4);
  for (const [removed, want] of [
    [[4], 1],
    [[3, 4], 5],
    [[2, 3, 4], 0],
  ]) {
    const p = planWithout(island, saved, new Set(removed));
    assert.deepEqual([p.cut[i], p.paving[i], p.ridge[hill], p.h[hill]], [want, 9, want, 7]);
  }
});

test('整岛底稿与建设步骤分别说明方向、圆弧与斜边，按步骤可还原', () => {
  const doc = createProject(island),
    b = doc.boards[0],
    p = b.plan;
  p.ground[i] = 1;
  p.cut[i] = 8;
  p.paving[i] = 1;
  p.ground[at(1)] = p.ground[at(3)] = p.ground[at(4)] = p.ground[at(3, 1)] = 1;
  p.cut[at(3)] = 4;
  p.paving[at(3)] = 1;
  p.h[at(6)] = 1;
  p.ridge[at(6)] = 6;
  p.h[at(8)] = 1;
  p.ridge[at(8)] = 2;
  const state = { page: 'main', plan: p, ref: false };
  const agent = createAgent(island),
    task = agent.context(state, 'island');
  assert.equal(task.state.cut[0][4], 8);
  assert.equal(task.state.ridge[0][4], 6);
  assert.match(task.instructions.join(' '), /cut.*ridge.*1–4.*斜边.*5–8.*圆弧/);
  const empty = agent.context({ ...state, plan: fresh() }, 'island');
  assert.doesNotMatch(empty.instructions.join(' '), /圆弧/);
  const guide = boardGuide(doc, b, ref);
  assert.deepEqual(guide.issues, []);
  const find = (kind, code) => {
    const step = guide.steps.find((s) => s.kind === kind && s.value === code);
    assert.ok(step, `${kind} 缺少切角 ${code} 的步骤`);
    return step;
  };
  for (const [kind, code, dir] of [
    ['ridge', 2, '右上'],
    ['roadCut', 4, '左下'],
  ]) {
    assert.ok(find(kind, code + 4).title.includes(dir));
    assert.match(find(kind, code + 4).title, /圆弧/);
    assert.match(find(kind, code).title, /斜边/);
    assert.match(find(kind, code + 4).detail, /一次/);
    assert.match(find(kind, code).detail, /两次/);
  }
  const built = buildFrame(guide, guide.steps.length);
  assert.deepEqual(built.cut, p.cut);
  assert.deepEqual(built.ridge, p.ridge);
  p.cut[i] = 4;
  assert.notEqual(agent.context(state, 'island').reply.base, task.reply.base);
});

test('三态修边示例 · 三种建设模式覆盖每个方向，逐步回放无冲突', () => {
  const doc = readProject(
    readFileSync(new URL('../examples/三态修边.mobuild', import.meta.url), 'utf8'),
    shapes,
  );
  const b = doc.boards[0];
  for (const mode of ['learn', 'efficient', 'area']) {
    const guide = boardGuide(doc, b, ref, false, undefined, mode);
    for (const kind of ['roadCut', 'ridge']) {
      const values = guide.steps.filter((s) => s.kind === kind).map((s) => s.value);
      assert.deepEqual([...new Set(values)].sort(), [1, 2, 3, 4, 5, 6, 7, 8]);
    }
    assert.deepEqual(
      guide.steps
        .filter((s) => s.kind === 'notch')
        .map((s) => s.value)
        .sort(),
      [2, 6],
    );
    for (const [n, step] of guide.steps.entries()) {
      const frame = buildFrame(guide, n + 1);
      assert.deepEqual(inspectPlan(guide.island, frame, guide.ref), [], mode + ' ' + step.title);
      if (n === guide.steps.length - 1) {
        assert.deepEqual(frame.cut, b.plan.cut);
        assert.deepEqual(frame.ridge, b.plan.ridge);
        assert.deepEqual(frame.notch, b.plan.notch);
      }
    }
  }
});

test('山体圆弧保留对角地板支撑，挡住挖河时提示恢复直角', () => {
  const p = fresh();
  for (const j of square) p.h[j] = 1;
  for (const [n, j] of square.entries()) p.ridge[j] = 5 + n;
  assert.equal(floorProblem(island, p, false, 380, 250), '');
  p.ground[i] = 3;
  assert.ok(inspectPlan(island, p, false).some((q) => q.code === 'trim'));
});

test('单格山体四角独立，临时补邻格只遮住相接的角', () => {
  const p = fresh();
  p.h[i] = 1;
  const read = () => ridgeCuts(visibleCorner(p, shapes, false, i, true));
  for (const d of [3, 1, 4, 2]) trim(p, 'mountain', i, d);
  assert.deepEqual(read(), [5, 6, 7, 8]);
  for (const d of [2, 4, 1, 3]) trim(p, 'mountain', i, d);
  assert.deepEqual(read(), [1, 2, 3, 4]);
  p.h[at(1)] = 1;
  assert.deepEqual(read(), [1, 4]);
  assert.match(trim(p, 'mountain', i, 2), /外/);
  trim(p, 'mountain', i, 1);
  trim(p, 'mountain', i, 4);
  trim(p, 'mountain', i, 4);
  assert.deepEqual(read(), [8]);
  p.h[at(1)] = 0;
  assert.deepEqual(read(), [2, 3, 8]);
});

// Player's 4×4 staircase. A2, B3, C4 are convex. B2 and C3 control the
// two intervening notches, with the added triangles in A3 and B4.
function staircase() {
  const p = fresh();
  for (const [row, width] of [2, 3, 4, 4].entries())
    for (let x = 0; x < width; x++) p.h[at(x, -row)] = 1;
  for (const j of [at(1), at(2, -1), at(3, -2)]) {
    trim(p, 'mountain', j, 2);
    trim(p, 'mountain', j, 2);
  }
  return p;
}

test('连续山边的凹口由高处格选中，两端外角和两个内角独立循环', () => {
  const p = staircase();
  const b2 = at(1, -1),
    c3 = at(2, -2),
    a3 = at(2),
    b4 = at(3, -1);
  const snapshot = structuredClone(p);
  const read = (j) => notchRelief(p, shapes, false, j).fill;
  assert.equal(trim(p, 'mountain', b2, 2), undefined);
  assert.equal(p.notch[b2], 6);
  assert.deepEqual([read(a3), read(b4)], [8, 0]);
  trim(p, 'mountain', c3, 2);
  trim(p, 'mountain', c3, 2);
  assert.deepEqual([read(a3), read(b4)], [8, 4]);
  assert.deepEqual(p.ridge, snapshot.ridge);
  assert.deepEqual(p.h, snapshot.h);
  assert.match(trim(p, 'mountain', a3, 4), /升高/);
  trim(p, 'mountain', b2, 2);
  assert.deepEqual([read(a3), read(b4)], [4, 4]);
  p.h[a3] = 1;
  assert.equal(read(a3), 0);
  assert.ok(trim(p, 'mountain', b2, 2));
  p.h[a3] = 8;
  assert.equal(read(a3), 4);
  p.h[a3] = 0;
  p.h[at(1)] = 0;
  assert.equal(read(a3), 0);
  p.h[at(1)] = 1;
  trim(p, 'mountain', b2, 2);
  trim(p, 'mountain', c3, 2);
  assert.deepEqual(p, snapshot);
});

test('一格可以控制四个内角，外角隐藏后不会自动补成内角', () => {
  const p = fresh();
  p.h[i] = 1;
  trim(p, 'mountain', i, 1);
  for (const j of [at(1), at(-1), at(0, 1), at(0, -1)]) p.h[j] = 1;
  const read = () => ridgeCuts(visibleNotch(p, shapes, false, i));
  assert.deepEqual(read(), []);
  for (let d = 1; d <= 4; d++) trim(p, 'mountain', i, d);
  trim(p, 'mountain', i, 2);
  assert.deepEqual(read(), [5, 2, 7, 8]);
  assert.deepEqual(inspectPlan(island, p, false), []);
  p.h[at(-1)] = p.h[at(0, 1)] = 0;
  assert.deepEqual(read(), [7]);
  assert.equal(visibleCorner(p, shapes, false, i, true), 5);
  editCell(p, structuredClone(p), i, { mode: 'mountain', action: 'clear' }, shapes, false);
  assert.equal(p.notch[i], 0);
});

test('内角随图层回看、项目重开、Agent 选区和分步建设保留在高处格', () => {
  const doc = createProject(island),
    b = doc.boards[0];
  b.plan = staircase();
  b.stack = initialStack(b.plan, '外角');
  const j = at(1, -1);
  for (let k = 0; k < 2; k++) {
    const next = structuredClone(b.plan);
    trim(next, 'mountain', j, 2);
    b.stack = appendStep(b.stack, b.plan, next, 'mountain', '修内角');
    b.plan = next;
  }
  const saved = readProject(writeProject(doc), shapes).boards[0];
  assert.deepEqual(saved, b);
  assert.equal(planWithout(island, saved, new Set([3])).notch[j], 6);
  const api = createAgent(island),
    state = { page: 'main', plan: b.plan, ref: false };
  const task = api.context(state, [382, 250, 1, 1]);
  assert.deepEqual(task.state.notch, [[381, 249, 1, 1, 2]]);
  const apply = (op) => api.check(state, { ...task.reply, ops: [op] }, task.reply.scope).plan;
  const low = [382, 250, 1, 1];
  const raised = apply({ rect: low, height: 1 });
  assert.deepEqual(raised.notch, b.plan.notch);
  assert.equal(visibleNotch(raised, shapes, false, j), 0);
  assert.equal(visibleNotch(b.plan, shapes, false, j), 2);
  assert.throws(() => apply({ rect: low, ground: 'water' }), /内角/);
  assert.throws(() => apply({ rect: [381, 249, 1, 1], height: 0 }), /范围/);
  const stale = structuredClone(state);
  stale.plan.notch[j] = 6;
  assert.throws(
    () => api.check(stale, { ...task.reply, ops: [{ rect: low, height: 1 }] }),
    /不一致/,
  );
  for (const mode of ['learn', 'efficient', 'area']) {
    const guide = boardGuide(doc, b, ref, false, undefined, mode);
    assert.deepEqual(guide.issues, []);
    const inner = guide.steps.find((s) => s.kind === 'notch');
    assert.match(inner.title, /内角/);
    assert.deepEqual(inner.cells, [j]);
    assert.deepEqual(buildFrame(guide, guide.steps.length).notch, b.plan.notch);
  }
});

test('内角组件旋转、移位、覆盖、拆开和移除，恢复每个高处格的原貌', () => {
  const p = staircase();
  trim(p, 'mountain', at(1, -1), 2);
  const part = readPart(writePart(capturePart(p, { x: 380, z: 250, w: 4, d: 4 }, '两处凹口')));
  assert.equal(part.notch[5], 6);
  const turned = transformPart(part, 1);
  assert.equal(turned.notch[6], 7);
  assert.deepEqual(transformPart(turned, 3), part);
  const base = staircase();
  trim(base, 'mountain', at(2, -2), 2);
  const { plan, instance } = placePart(island, base, part, { x: 380, z: 250, cover: true });
  assert.equal(plan.notch[at(1, -1)], 6);
  const moved = placePart(island, plan, part, {
    x: 381,
    z: 250,
    turn: 1,
    move: instance.id,
    cover: true,
  });
  assert.equal(detachPart(moved.plan, instance.id).notch[at(3, -1)], 7);
  assert.deepEqual(removePart(island, moved.plan, instance.id, false), base);
});

test('组件边缘的内角不能伸入受保护的对角格，缺少支撑时保持隐藏', () => {
  const p = staircase();
  trim(p, 'mountain', at(1, -1), 2);
  const part = capturePart(p, { x: 381, z: 249, w: 1, d: 1 }, '高地');
  const place = (base, allowed) =>
    placePart(island, base, part, { x: 381, z: 249, cover: true, allowed });
  const low = at(2);
  const empty = place(fresh()).plan;
  assert.equal(notchRelief(empty, shapes, false, low).fill, 0);
  assert.equal(notchRelief(place(staircase()).plan, shapes, false, low).fill, 8);
  const base = staircase();
  base.h[low] = 8;
  const protectedPart = capturePart(base, { x: 382, z: 250, w: 1, d: 1 }, '低地');
  const grouped = placePart(island, base, protectedPart, { x: 382, z: 250, cover: true }).plan;
  assert.throws(() => place(grouped), /低地|其他组件/);
  assert.throws(() => place(base, (x) => x < 382), /范围/);
  assert.equal(notchRelief(grouped, shapes, false, low).fill, 0);
});

test('凹口只影响低地对应的四分之一格，不能伸入河流、固定地或物品', () => {
  const p = staircase();
  trim(p, 'mountain', at(1, -1), 2);
  const item = { id: 'custom', w: 0.5, d: 0.5, x: 381.5, z: 250.5, turn: 0 };
  assert.match(itemProblem(island, p, false, item), /内角/);
  assert.equal(itemProblem(island, p, false, { ...item, x: 382 }), '');
  p.ground[at(2)] = 3;
  assert.ok(inspectPlan(island, p, false).some((q) => q.code === 'trim'));
  p.ground[at(2)] = 0;
  const locked = { ...island, fixedAt: (x, z) => +(x === 382 && z === 250) };
  assert.ok(inspectPlan(locked, p, false).some((q) => q.code === 'trim'));
});

test('地板必须共边，横竖单排的两端都能选圆弧方向，只有两边延伸的外角能切斜边', () => {
  for (const [end, dir, opposite, other] of [
    [at(1), 1, 3, 4],
    [at(0, -1), 1, 3, 2],
  ]) {
    const p = fresh();
    const click = (d) => trim(p, 'road', i, d);
    p.ground[i] = p.ground[at(1, -1)] = 1;
    for (let d = 1; d <= 4; d++) assert.match(click(d), /单格/);
    assert.equal(p.cut[i], 0);
    p.ground[at(1, -1)] = 0;
    p.ground[end] = 1;
    click(dir);
    trim(p, 'road', end, opposite);
    assert.deepEqual([p.cut[i], p.cut[end]], [dir + 4, opposite + 4]);
    click(other);
    assert.equal(p.cut[i], other + 4);
    click(other);
    assert.equal(p.cut[i], 0);
    p.ground[at(1)] = p.ground[at(0, -1)] = 1;
    click(dir);
    click(dir);
    assert.equal(roadCorner(p, shapes, false, i), dir);
    p.ground[end] = 0;
    assert.equal(roadCorner(p, shapes, false, i), 0);
    p.ground[end] = 1;
    assert.equal(roadCorner(p, shapes, false, i), dir);
  }
  const p = fresh();
  p.ground[i] = p.ground[at(1)] = p.ground[at(2)] = 1;
  trim(p, 'road', at(1), 2);
  assert.equal(p.cut[at(1)], 0);
  trim(p, 'road', i, 1);
  trim(p, 'road', i, 1);
  assert.equal(p.cut[i], 0);
});

test('多角组合随组件旋转，覆盖、移动、拆开和移除保留原址及相邻外角', () => {
  const p = fresh();
  p.h[i] = 1;
  p.ridge[i] = ridgeCode([5, 2, 7]);
  const part = readPart(writePart(capturePart(p, { x: 380, z: 250, w: 1, d: 1 }, '小山')));
  let rotated = part;
  for (let n = 0; n < 4; n++) {
    const cuts = ridgeCuts(rotated.terrain[1]);
    rotated = transformPart(rotated, 1);
    assert.deepEqual(
      ridgeCuts(rotated.terrain[1]),
      cuts.map(rotateCut).sort((a, b) => cornerDirection(a) - cornerDirection(b)),
    );
  }
  assert.deepEqual(rotated, part);
  const base = fresh();
  base.h[i] = base.h[at(2)] = 1;
  base.ridge[i] = ridgeCode([1, 2, 3, 4]);
  base.ridge[at(2)] = ridgeCode([5, 6, 7, 8]);
  const { plan, instance } = placePart(island, base, part, { x: 380, z: 250, cover: true });
  const moved = placePart(island, plan, part, { x: 381, z: 250, move: instance.id, turn: 1 });
  assert.equal(moved.plan.ridge[i], base.ridge[i]);
  assert.deepEqual(ridgeCuts(visibleCorner(moved.plan, shapes, false, at(2), true)), [6, 7]);
  assert.deepEqual(ridgeCuts(detachPart(moved.plan, instance.id).ridge[at(1)]), [6, 3, 8]);
  assert.deepEqual(removePart(island, moved.plan, instance.id, false), base);
});

test('同格混合修边随项目、步骤和三种分步建设逐角还原，Agent 在选区外读取四角', () => {
  const doc = createProject(island),
    b = doc.boards[0];
  b.plan.h[i] = 1;
  b.stack = initialStack(b.plan, '升高');
  const history = [];
  for (const d of [3, 1, 2, 1, 4, 3]) {
    const after = structuredClone(b.plan);
    trim(after, 'mountain', i, d);
    b.stack = appendStep(b.stack, b.plan, after, 'mountain', '修边');
    b.plan = after;
    history.push(after.ridge[i]);
  }
  const saved = readProject(writeProject(doc), shapes).boards[0];
  assert.deepEqual(saved, b);
  assert.equal(planWithout(island, saved, new Set([7])).ridge[i], history.at(-2));
  const cuts = [1, 6, 3, 8];
  for (const mode of ['learn', 'efficient', 'area']) {
    const g = boardGuide(doc, b, ref, false, undefined, mode);
    assert.deepEqual(
      g.steps
        .filter((s) => s.kind === 'ridge')
        .map((s) => s.value)
        .sort(),
      [1, 3, 6, 8],
    );
    assert.deepEqual(buildFrame(g, g.steps.length).ridge, b.plan.ridge);
  }
  const api = createAgent(island),
    state = { page: 'main', plan: b.plan, ref: false };
  const scope = [381, 250, 1, 1];
  const task = api.context(state, scope);
  assert.deepEqual(task.state.ridge, [[380, 250, 1, 1, cuts]]);
  const changed = api.check(
    state,
    { ...task.reply, ops: [{ rect: scope, height: 1 }] },
    scope,
  ).plan;
  assert.deepEqual(ridgeCuts(visibleCorner(changed, shapes, false, i, true)), [1, 8]);
  assert.equal(changed.ridge[i], b.plan.ridge[i]);
  assert.throws(
    () => api.check(state, { ...task.reply, ops: [{ rect: [380, 250, 1, 1], height: 0 }] }, scope),
    /范围/,
  );
});

test('半格物品只检查实际覆盖的山角，其他三个角可分别使用', () => {
  const p = fresh();
  p.h[i] = 1;
  for (const cut of [1, 2, 3, 4, 5, 6, 7, 8]) {
    p.ridge[i] = cut;
    for (const [n, [x, z]] of [
      [379.5, 251],
      [380, 251],
      [380, 250.5],
      [379.5, 250.5],
    ].entries()) {
      const message = itemProblem(island, p, false, {
        id: 'custom',
        x,
        z,
        w: 0.5,
        d: 0.5,
        turn: 0,
      });
      if (n + 1 === cornerDirection(cut)) assert.match(message, /缺角/);
      else assert.equal(message, '');
    }
  }
});
