import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { page } from '../scripts/paths.js';
import { createIsland, idx, fresh, N } from '../src/core/island.js';
import {
  createProject,
  readMap,
  readProject,
  writeProject,
  planWithout,
  writePart,
  readPart,
} from '../src/core/project.js';
import {
  addLayer,
  appendStep,
  currentLayer,
  discardSteps,
  layerSteps,
  lastInstanceId,
  mergeDown,
  moveSteps,
  renameLayer,
  renameStep,
  assertEditable,
  reorderLayer,
  selectLayer,
  toggleLock,
  stepAt,
} from '../src/core/layers.js';
import { changes, restoreChanges } from '../src/core/steps.js';
import { inspectPlan } from '../src/core/rules.js';
import { editCell } from '../src/core/construction.js';
import { exampleProject } from '../src/core/example.js';
import { traceSteps } from '../src/renderer/layers/highlight.js';
import { capturePart, placePart, partOf, detachPart, removePart } from '../src/core/components.js';
import { builtins } from '../src/core/library.js';
import { createAgent } from '../src/core/agent.js';
const island = readMap(readFileSync(page, 'utf8'));
const i = idx(380, 250);
const ids = (...ns) => new Set(ns);
const reopen = (doc) => readProject(writeProject(doc), island.shapes);
const empty = () => createProject(island).boards[0];
function write(b, kind, title, edit) {
  const p = structuredClone(b.plan);
  const after = edit(p) ?? p;
  b.stack = appendStep(b.stack, b.plan, after, kind, title);
  b.plan = after;
}
function draw(b, mode, options = {}) {
  write(b, mode, '绘制' + mode, (p) => {
    editCell(p, b.plan, i, { mode, action: 'draw', ...options }, island.shapes, false);
  });
}
test('图层排序、分组与合并保留施工先后，步骤可以多选移动，锁定层不接受修改', () => {
  const b = empty();
  draw(b, 'road', { surface: 'road', paving: 4 });
  b.stack = addLayer(b.stack, '绿化');
  draw(b, 'road', { surface: 'stamp', pattern: 2 });
  draw(b, 'river');
  const original = structuredClone(b);
  let s = renameLayer(reorderLayer(b.stack, 1, 0), 1, '道路');
  assert.deepEqual(
    s.layers.map((l) => l.name),
    ['道路', '绿化'],
  );
  assert.deepEqual(s.steps, original.stack.steps);
  s = moveSteps(s, ids(2, 3), 1);
  assert.deepEqual(
    layerSteps(s, 1).map((step) => step.id),
    [1, 2, 3],
  );
  assert.equal(currentLayer(s).name, '道路');
  const old = s.steps[0];
  s = renameStep(s, 1, ' 北门入口 ');
  assert.deepEqual(s.steps[0], { ...old, title: '北门入口' });
  assert.throws(() => renameStep(s, 1, '  '), /步骤名称/);
  assert.throws(() => renameStep(s, 200, '入口'), /找不到步骤/);
  const locked = toggleLock(s, 1);
  assert.throws(() => renameStep(locked, 1, '改名'), /已锁定/);
  assert.throws(() => moveSteps(locked, ids(2), 2), /已锁定/);
  assert.throws(() => mergeDown(locked, 1), /已锁定/);
  assert.throws(() => discardSteps(locked, ids(2)), /已锁定/);
  assert.throws(() => selectLayer(s, 42), /找不到图层/);
  assert.throws(() => discardSteps(s, ids(1), 1), /其他步骤/);
  s = mergeDown(s, 1);
  assert.deepEqual(
    s.steps.map((v) => v.layer),
    [2, 2, 2],
  );
  assert.throws(() => discardSteps(s, ids(1, 2, 3), 2), /至少保留/);
  assert.deepEqual(b, original);
});
test('同一地址的印花、切角路面、河流、分区和显式第 1 层分别恢复，不覆盖别层', () => {
  const doc = createProject(island),
    b = doc.boards[0],
    original = structuredClone(b.plan);
  draw(b, 'road', { surface: 'zone', ground: 5 });
  write(b, 'road', '铺路', (p) => {
    for (const j of [i, i + 1])
      editCell(p, b.plan, j, { mode: 'road', action: 'draw', paving: 3 }, island.shapes, false);
  });
  draw(b, 'road', { action: 'trim' });
  assert.equal(b.plan.cut[i], 5);
  b.stack = addLayer(b.stack, '印花与水景');
  draw(b, 'road', { surface: 'stamp', pattern: 7 });
  draw(b, 'river');
  draw(b, 'mountain', { absolute: true, height: 0 });
  const saved = reopen(doc).boards[0];
  assert.deepEqual(saved, b);
  assert.equal(stepAt(saved.stack, 'road', i).id, 3);
  assert.equal(stepAt(saved.stack, 'water', i).id, 5);
  const dry = planWithout(island, saved, ids(5));
  assert.deepEqual(
    [dry.ground[i], dry.cut[i], dry.under[i], dry.paving[i], dry.stamp[i], dry.h[i]],
    [1, 5, 5, 3, 7, 8],
  );
  const wet = planWithout(island, saved, ids(2, 3));
  assert.deepEqual(
    [wet.ground[i], wet.coveredRoad[i], wet.under[i], wet.paving[i], wet.stamp[i]],
    [3, 0, 5, 0, 7],
  );
  const plain = planWithout(island, saved, ids(4));
  assert.equal(plain.stamp[i], 0);
  assert.equal(plain.coveredRoad[i], 6);
  assert.equal(plain.paving[i], 3);
  assert.throws(() => planWithout(island, saved, ids(2)), /也改了这里/);
  assert.deepEqual(planWithout(island, saved, ids(1, 2, 3, 4, 5, 6)), original);
  assert.deepEqual(saved, b);
});
test('两张示例蓝图逐层显隐和回看，预览不写项目、组件或下一步', () => {
  const doc = reopen(exampleProject(island.shapes));
  const original = writeProject(doc);
  for (const b of doc.boards) {
    assert.deepEqual(
      b.stack.layers.map((l) => l.name),
      ['山顶花园与喷泉', '蔷薇水庭', '南岸街区'],
    );
    assert.equal(b.stack.steps.length, 4);
    for (let mask = 0; mask < 8; mask++) {
      const hidden = new Set(
        b.stack.steps.filter((s) => (1 << (s.layer - 1)) & mask).map((s) => s.id),
      );
      const p = planWithout(island, b, hidden);
      assert.equal(p.items.length, mask & 4 ? 0 : 13);
      assert.equal(p.instances.length, (mask & 2 ? 0 : 1) + (mask & 4 ? 0 : 2));
      assert.deepEqual(inspectPlan(island, p, false), []);
      if (mask === 7) assert.deepEqual(p, fresh());
    }
    const p = planWithout(island, b, ids(4, 3));
    assert.equal(p.instances[0].name, '蔷薇水庭');
    assert.deepEqual(p.items.length, 0);
  }
  assert.equal(writeProject(doc), original);
});
test('删除地基、撤回物品下方的平整、恢复已调为固定用地的位置都受保护', () => {
  const b = empty();
  write(b, 'mountain', '周围八格地基', (p) => {
    for (let x = 379; x <= 381; x++)
      for (let z = 249; z <= 251; z++) if (x !== 380 || z !== 250) p.h[idx(x, z)] = 1;
  });
  b.stack = addLayer(b.stack, '高台');
  draw(b, 'mountain', { absolute: true, height: 4 });
  assert.deepEqual(inspectPlan(island, b.plan, false), []);
  assert.throws(() => planWithout(island, b, ids(1)), /地基/);
  assert.deepEqual(planWithout(island, b, ids(1, 2)), fresh());
  const other = empty();
  write(other, 'mountain', '整平', (p) => {
    p.h[i] = 1;
  });
  write(other, 'mountain', '补齐四角', (p) => {
    for (const [x, z] of [
      [381, 250],
      [380, 249],
      [381, 249],
    ])
      p.h[idx(x, z)] = 1;
  });
  write(other, 'item', '路灯', (p) => {
    p.items.push({ x: 380, z: 250, id: 'lamp', turn: 0, w: 1, d: 1 });
  });
  assert.throws(() => planWithout(island, other, ids(2)), /四格|高度/);
  const shifted = createIsland(island.shapes);
  shifted.lots = [[380, 250, 3, 1], island.lots[1]];
  assert.throws(() => planWithout(shifted, b, ids(1, 2)), /固定用地/);
});
test('压缩记录还原组件覆盖、移动、旋转、重命名、拆开和移除，独立组件不带图层', () => {
  const doc = createProject(island),
    b = doc.boards[0];
  const [garden] = builtins(island.shapes);
  write(b, 'road', '原址砖路', (p) => {
    p.ground[i] = 1;
    p.paving[i] = 1;
  });
  const targets = [fresh(), structuredClone(b.plan)];
  write(
    b,
    'part',
    '放水庭',
    (p) => placePart(island, p, garden, { x: 360, z: 278, cover: true }).plan,
  );
  targets.push(structuredClone(b.plan));
  b.stack = addLayer(b.stack, '调整位置');
  write(
    b,
    'part',
    '移动水庭',
    (p) =>
      placePart(island, p, partOf(p, p.instances[0]), { x: 434, z: 287, turn: 1, move: 1 }).plan,
  );
  targets.push(structuredClone(b.plan));
  write(b, 'part', '改名', (p) => {
    p.instances[0].name = '东岸水池';
  });
  targets.push(structuredClone(b.plan));
  assert.deepEqual(readPart(writePart(partOf(b.plan, b.plan.instances[0]))).author, 'MoBuild');
  assert.ok(!writePart(partOf(b.plan, b.plan.instances[0])).includes('"stack"'));
  for (const detach of [true, false]) {
    const copy = structuredClone(doc);
    write(copy.boards[0], 'part', '拆开或移除', (p) =>
      detach ? detachPart(p, 1) : removePart(island, p, 1, false),
    );
    const restored = reopen(copy).boards[0];
    for (const [j, expected] of targets.entries()) {
      const hidden = new Set(restored.stack.steps.slice(j).map((s) => s.id));
      assert.deepEqual(planWithout(island, restored, hidden), expected);
    }
  }
});
test('图层锁只保护写入的内容，AI 提案沿用锁定和底稿检查', () => {
  const b = empty();
  draw(b, 'road', { surface: 'road', paving: 1 });
  const agent = createAgent(island),
    scope = [379, 249, 4, 4];
  const env = () => ({ page: b.id, plan: b.plan, stack: b.stack, ref: false });
  const patch = () => ({
    ...agent.context(env(), scope).reply,
    ops: [{ rect: [380, 250, 1, 1], ground: 'lawn' }],
  });
  const previous = patch();
  b.stack = addLayer(toggleLock(b.stack, 1), '装饰');
  assert.throws(() => draw(b, 'road', { surface: 'road', paving: 4 }), /锁定/);
  assert.throws(() => agent.check(env(), previous), /不一致/);
  assert.deepEqual(agent.context(env(), scope).state.locked.road, [[380, 250, 1, 1]]);
  assert.throws(() => agent.check(env(), patch()), /锁定/);
  draw(b, 'road', { surface: 'stamp', pattern: 3 });
  assert.equal(b.plan.stamp[i], 3);
  assert.equal(b.plan.paving[i], 1);
  b.stack = selectLayer(b.stack, 1);
  assert.throws(() => agent.context(env(), scope), /锁定/);
});
test('相同铺装也受组件范围保护，拆开后的修改不会被重新并到组件里', () => {
  const b = empty();
  draw(b, 'road', { surface: 'road', paving: 2 });
  const box = { x: 379, z: 251, w: 3, d: 3 };
  const part = capturePart(b.plan, box, '小路');
  b.stack = addLayer(b.stack, '组合');
  const cover = (p) => placePart(island, p, part, { ...box, cover: true }).plan;
  const locked = toggleLock(b.stack, 1);
  assert.throws(() => assertEditable(locked, b.plan, cover(b.plan)), /锁定/);
  assert.throws(() => appendStep(locked, b.plan, cover(b.plan), 'part', '覆盖'), /锁定/);
  write(b, 'part', '覆盖', cover);
  assert.deepEqual(Object.keys(b.stack.steps.at(-1).delta), ['instances']);
  assert.throws(() => planWithout(island, b, ids(1)), /覆盖/);
  write(b, 'part', '拆开', (p) => detachPart(p, 1));
  draw(b, 'road', { surface: 'stamp', pattern: 2 });
  assert.throws(() => planWithout(island, b, ids(3)), /也改了这里/);
  const restored = planWithout(island, b, ids(3, 4));
  assert.equal(restored.instances[0].name, '小路');
  assert.equal(restored.stamp[i], 0);
  assert.equal(restored.paving[i], 2);
});
test('已移除组件的编号仍归原步骤，锁定记录不会误伤另一个位置的新组件', () => {
  const doc = createProject(island),
    b = doc.boards[0];
  const original = fresh();
  original.ground[i] = 1;
  const part = capturePart(original, { x: 379, z: 251, w: 3, d: 3 }, '石板路');
  write(b, 'part', '原址', (p) => placePart(island, p, part, { x: 379, z: 251 }).plan);
  write(b, 'part', '移除', (p) => removePart(island, p, 1, false));
  b.stack = addLayer(toggleLock(b.stack, 1), '新址');
  const saved = reopen(doc).boards[0];
  write(
    saved,
    'part',
    '另放',
    (p) =>
      placePart(island, p, part, { x: 391, z: 248, lastInstanceId: lastInstanceId(saved.stack) })
        .plan,
  );
  assert.deepEqual(
    saved.plan.instances.map((b) => b.id),
    [2],
  );
  assert.equal(stepAt(saved.stack, 'instances', 1).layer, 1);
  assert.equal(stepAt(saved.stack, 'instances', 2).layer, 2);
  assert.deepEqual(planWithout(island, saved, ids(1, 2)), saved.plan);
  const restored = planWithout(island, saved, ids(2));
  assert.deepEqual(
    restored.instances.map((b) => b.id),
    [1, 2],
  );
  saved.stack = toggleLock(saved.stack, 1);
  saved.plan = planWithout(island, saved, ids(1, 2));
  saved.stack = discardSteps(saved.stack, ids(1, 2), 1);
  write(saved, 'part', '拆开新路', (p) => detachPart(p, 2));
  assert.equal(saved.plan.instances.length, 0);
  assert.deepEqual(planWithout(island, saved, ids(3, 4)), fresh());
});
test('高亮按地板格和地形格区分，移动只标出两处占地，删除后仍能定位旧位置', () => {
  const b = empty();
  draw(b, 'road', { surface: 'road', paving: 2 });
  write(b, 'item', '长椅', (p) => {
    p.items.push({ x: 380, z: 250, id: 'lamp', turn: 1, w: 2, d: 1 });
  });
  write(b, 'item', '移除', (p) => {
    p.items = [];
  });
  const part = capturePart(b.plan, { x: 379, z: 251, w: 3, d: 3 }, '小路');
  write(b, 'part', '放置', (p) => placePart(island, p, part, { x: 379, z: 251, cover: true }).plan);
  write(b, 'part', '移动', (p) => placePart(island, p, part, { x: 397, z: 252, move: 1 }).plan);
  write(b, 'part', '移除', (p) => removePart(island, p, 1, false));
  const steps = b.stack.steps;
  assert.deepEqual(traceSteps(b, [steps[0]]), { terrain: ids(), floor: ids(i) });
  assert.deepEqual(traceSteps(b, [steps[1]]), { terrain: ids(), floor: ids(i, idx(380, 251)) });
  const move = traceSteps(b, [steps[4]]);
  assert.equal(move.terrain.size, 18);
  assert.ok(move.terrain.has(i) && move.terrain.has(idx(398, 251)));
  assert.equal(move.terrain.has(idx(390, 250)), false);
  assert.equal(move.floor.size, 0);
});
test('保存文件拒绝悬空图层、重复步骤、越界的差分和非法的历史对象', () => {
  const doc = createProject(island),
    b = doc.boards[0];
  draw(b, 'road', { surface: 'road', paving: 1 });
  const original = writeProject(doc);
  const invalid = (fn) => {
    const value = JSON.parse(original);
    fn(value.boards[0].stack);
    assert.throws(() => readProject(JSON.stringify(value), island.shapes), /图层|步骤/);
  };
  invalid((s) => s.layers.push(s.layers[0]));
  invalid((s) => (s.active = 2));
  invalid((s) => (s.layers[0].locked = 1));
  invalid((s) => s.steps.push(s.steps[0]));
  invalid((s) => (s.steps[0].layer = -1));
  invalid((s) => (s.steps[0].bounds[0] = -1));
  invalid((s) => (s.steps[0].delta.height = [N - 2, 5, 1]));
  invalid((s) => (s.steps[0].delta.road = [i, 0, 0]));
  invalid((s) => (s.steps[0].delta.road = [i, 1, 100]));
  invalid((s) => (s.steps[0].delta.zone = [i, 1, 3]));
  invalid((s) => (s.steps[0].delta.items = [[i, 0, { id: 'bad' }]]));
  invalid((s) => (s.steps[0].delta.labels = [[i, 0, { x: 380, z: 250, t: 15 }]]));
  invalid((s) => (s.steps[0].delta.custom = []));
});
test('差分只保存原来的连续区段，未修改格子不会随撤销消失', () => {
  const p = fresh(),
    q = fresh();
  q.ground.fill(1, i, i + 123);
  q.paving.fill(2, i, i + 123);
  const { delta } = changes(p, q);
  assert.deepEqual(delta, { road: [i, 123, 0] });
  q.stamp[i] = 2;
  restoreChanges(q, delta);
  assert.equal(q.stamp[i], 2);
  assert.deepEqual(q.ground, p.ground);
  assert.equal(changes(p, p), null);
});

test('半格物品的锚点、移动高亮与图层还原不和远处整格串位', () => {
  const doc = createProject(island);
  const b = doc.boards[0];
  // In the old linear terrain index a half-row aliases a column 97 cells away.
  const lamp = { id: 'lamp', turn: 0, w: 1, d: 1, x: 380, z: 250.5 };
  const other = { ...lamp, x: 477, z: 251 };
  write(b, 'item', '放置', (p) => {
    p.items.push(lamp, other);
  });
  write(b, 'item', '移动', (p) => {
    p.items[0].x += 0.5;
  });
  const saved = reopen(doc).boards[0];
  const [start, move] = saved.stack.steps;
  assert.equal(start.delta.items.length, 2);
  assert.deepEqual(move.bounds, [380, 381, 250, 250]);
  assert.equal(traceSteps(saved, [move]).floor.size, 2);
  assert.deepEqual(planWithout(island, saved, ids(2)).items, [lamp, other]);
  assert.deepEqual(planWithout(island, saved, ids(1, 2)), fresh());
});
