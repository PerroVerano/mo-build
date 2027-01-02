import test from 'node:test';
import assert from 'node:assert/strict';
import { terrain } from '../scripts/terrain.js';
import { createIsland, fresh, idx } from '../src/core/island.js';
import {
  structureAnchor,
  structurePoint,
  structureCenter,
  structureStyles,
  measuredWidth,
  plazaLanding,
} from '../src/core/structures.js';
import { structureProblem, itemProblem, inspectPlan } from '../src/core/rules.js';
import {
  createProject,
  writeProject,
  readProject,
  reservationConflict,
} from '../src/core/project.js';
import { createAgent } from '../src/core/agent.js';
import { appendStep, newStack } from '../src/core/layers.js';
import { pickupIssue } from '../src/core/furniture.js';
import { structureOutline, structureScene } from '../src/renderer/structure-model.js';

function pad(lots) {
  const island = createIsland(terrain());
  if (lots) island.lots = lots;
  for (let x = 383; x <= 440; x++)
    for (let z = 200; z <= 267; z++)
      island.shapes.set([3, 0, Number(!!island.fixedAt(x, z))], 3 * idx(x, z));
  return island;
}
const cell = (s, u, t) => structurePoint(s, u, t).map(Math.floor);
const testRamp = { kind: 'ramp', style: 'wood', w: 2, d: 3, x: 392, z: 250, turn: 0 };
test('普通地形五种坡道四向统一升一层，全长三格，坡顶只搭半格', () => {
  const island = pad();
  for (const style of Object.keys(structureStyles.ramp))
    for (const turn of [0, 1, 2, 3]) {
      const s = { ...testRamp, turn, style, w: measuredWidth(style) ?? 2 };
      const p = fresh();
      const axis = turn % 2 ? 'x' : 'z',
        sign = turn < 2 ? 1 : -1,
        center = structureCenter(s);
      assert.deepEqual(structureAnchor(s, center), { x: s.x, z: s.z });
      assert.deepEqual(structureAnchor(s, { ...center, [axis]: center[axis] + sign * 0.5 }), {
        x: s.x,
        z: s.z,
      });
      for (let u = -s.w / 2 + 0.25; u < s.w / 2; u += 0.5) p.h[idx(...cell(s, u, 2.75))] = 1;
      assert.equal(structureProblem(island, p, false, s), '', style + turn);
      assert.equal(plazaLanding(s, island.lots), false);
      assert.match(
        structureProblem(island, p, false, { ...s, [axis]: s[axis] + sign * 0.5 }),
        /半格/,
      );
      const lower = idx(...cell(s, 0, 0.25)),
        upper = idx(...cell(s, 0, 2.75));
      p.h[lower] = 1;
      assert.ok(structureProblem(island, p, false, s));
      p.h[lower] = 0;
      p.h[upper] = 2;
      assert.ok(structureProblem(island, p, false, s));
      p.h[upper] = 1;
      p.ground[upper] = 3;
      assert.ok(structureProblem(island, p, false, s));
    }
});

test('桥的放置面与等高岸平行，桥头各半格，允许同层水、落差水和干沟，拦截同高干地与抬高的水面', () => {
  const island = pad();
  for (const d of [4, 5, 6, 7])
    for (const style of Object.keys(structureStyles.bridge))
      for (const turn of [0, 1, 2, 3]) {
        const s = { ...testRamp, kind: 'bridge', w: measuredWidth(style) ?? 1, d, style, turn },
          p = fresh();
        for (let t = 0.25; t < d; t += 0.5) {
          for (let u = 0.25 - s.w / 2; u < s.w / 2; u += 0.5) {
            const i = idx(...cell(s, u, t));
            p.h[i] = 3;
            if (t > 0.5 && t < d - 0.5) p.ground[i] = 3;
          }
        }
        const lane = idx(...cell(s, -0.25, 0.75)),
          head = idx(...cell(s, 0.25, 0.25));
        assert.equal(structureProblem(island, p, false, s), '');
        p.ground[head] = 3;
        assert.ok(structureProblem(island, p, false, s));
        p.ground[head] = 0;
        for (const [level, ground, ok] of [
          [3, 0, false],
          [4, 3, false],
          [2, 0, true],
          [2, 3, true],
          [8, 3, true],
          [8, 0, true],
        ]) {
          p.h[lane] = level;
          p.ground[lane] = ground;
          assert.equal(!structureProblem(island, p, false, s), ok, [style, turn, d, level, ground]);
        }
        const outline = structureOutline(s);
        assert.equal(
          new Set(outline.map(([, , rise, lift]) => rise + lift)).size,
          1,
          '各款桥的占地选框应保持水平',
        );
      }
});

test('友邻中心与广场共用完整外缘，四向含侧翼可搭半格；内接缝、单格物品、越界提案仍受保护', () => {
  const island = pad();
  assert.equal(island.fixedCount(), 588);
  for (const [x, z, turn] of [
    [419, 203, 0],
    [411, 213, 1],
    [434, 213, 3],
    [411, 229, 1],
    [434, 229, 3],
    [419, 233, 2],
    [411, 225, 1],
    [434, 225, 3],
  ]) {
    const s = { ...testRamp, x, z, turn };
    assert.ok(plazaLanding(s, island.lots), [x, z, turn]);
    const [a, b] = cell(s, 0, 2.75);
    for (const ref of [true, false])
      assert.equal(structureProblem(island, fresh(), ref, s), '', [x, z, turn, ref]);
    assert.match(
      itemProblem(island, fresh(), true, { id: 'flower', w: 1, d: 1, turn: 0, x: a, z: b }),
      /固定/,
    );
    const project = createProject(island),
      board = project.boards[0];
    const state = { plan: board.plan, page: board.id, ref: true, stack: board.stack },
      agent = createAgent(island);
    const check = (box) =>
      agent.check(state, { ...agent.context(state, box).reply, ops: [{ structure: s }] }, box);
    const { plan } = check([408, 200, 32, 38]);
    assert.equal(reservationConflict(plan, island.lots), '');
    assert.deepEqual(inspectPlan(island, plan, true), []);
    board.stack = appendStep(newStack(), board.plan, plan, 'structure', '摆放坡道');
    board.plan = plan;
    assert.equal(pickupIssue(island, board, s), '');
    assert.deepEqual(readProject(writeProject(project), island.shapes).boards[0].plan.structures, [
      s,
    ]);
    if (turn === 2) assert.throws(() => check([x, 233, 4, 4]), /任务范围/);
  }
  for (const [z, turn] of [
    [223, 0],
    [226, 2],
    [204, 0],
  ]) {
    const s = { ...testRamp, x: 421, z, turn };
    assert.equal(plazaLanding(s, island.lots), false);
    assert.ok(structureProblem(island, fresh(), true, s));
  }
});

test('并排两座桥保持独立，移走一座后另一座和桥下地形原样保留', () => {
  const island = pad(),
    p = fresh(),
    agent = createAgent(island);
  const a = { ...testRamp, kind: 'bridge', w: 1, d: 4, style: 'log' },
    b = { ...a, x: a.x + 1 };
  for (const s of [a, b])
    for (let t = 0.75; t < 3.5; t += 0.5)
      for (const u of [-0.25, 0.25]) p.ground[idx(...cell(s, u, t))] = 3;
  const state = { page: 'main', plan: p, ref: false },
    box = [390, 248, 8, 8];
  const { plan } = agent.check(
    state,
    { ...agent.context(state, box).reply, ops: [{ structure: a }, { structure: b }] },
    box,
  );
  assert.deepEqual(structureScene(island, plan, false).models, [a, b]);
  assert.deepEqual(plan.ground, p.ground);
  plan.structures.splice(0, 1);
  assert.deepEqual(structureScene(island, plan, false).models, [b]);
  assert.deepEqual(plan.ground, p.ground);
});

test('干沟示例从空地施工，两座并排桥和两端普通台阶可独立回看、重开及关闭原地形', async () => {
  const { crossingLayout } = await import('./fixtures/crossing-layout.js');
  const { boardGuide, buildFrame } = await import('../src/core/builder/guide.js');
  const { planWithout } = await import('../src/core/project.js');
  const project = readProject(writeProject(crossingLayout()));
  const island = createIsland(project.terrain.shapes, project.terrain.sources);
  const [main, board] = project.boards;
  assert.equal(board?.name, '干沟双桥');
  assert.equal(main.plan.structures.length, 6);
  assert.equal(board.plan.ground.includes(3), false);
  const models = board.plan.structures;
  assert.deepEqual(
    models.map((s) => s.style),
    ['stone', 'wood', 'log', 'stone'],
  );
  for (const ref of [true, false]) {
    assert.deepEqual(inspectPlan(island, board.plan, ref), []);
    assert.deepEqual(structureScene(island, board.plan, ref).models, models);
    for (const [index, step] of board.stack.steps.slice(-2).entries()) {
      const after = planWithout(island, board, new Set([step.id]), ref);
      assert.deepEqual(
        after.structures,
        models.filter((_, i) => i !== index + 2),
      );
      assert.deepEqual(after.ground, board.plan.ground);
      assert.deepEqual(after.h, board.plan.h);
    }
  }
  const guide = boardGuide(project, board, project.terrain);
  assert.deepEqual(buildFrame(guide, guide.steps.length).structures, models);
});

test('旧项目保留原来搭高地一格的坡道，可从待修标记向坡脚移半格并撤销', async () => {
  const { destinationIssue } = await import('../src/core/furniture.js');
  const { subtractSteps } = await import('../src/core/layers.js');
  const island = pad(),
    project = createProject(island),
    [board] = project.boards;
  const old = { ...testRamp, z: testRamp.z + 0.5 };
  const plan = fresh();
  for (let x = 392; x <= 394; x++) plan.h[idx(x, 252)] = 1;
  plan.structures.push(old);
  board.stack = appendStep(board.stack, board.plan, plan, 'structure', '原坡道');
  board.plan = plan;
  const restored = readProject(writeProject(project), island.shapes);
  const [before] = restored.boards;
  assert.deepEqual(before.plan.structures, [old]);
  assert.deepEqual(structureScene(island, before.plan, false), { models: [], invalid: [old] });
  const issues = inspectPlan(island, before.plan, false);
  assert.ok(issues.length && issues.every(({ code }) => code === 'structure'));
  assert.match(issues[0].message, /半格/);
  assert.equal(pickupIssue(island, before, old), '');
  const moved = { ...old, ...structureAnchor(old, structureCenter(old)) };
  assert.deepEqual(moved, testRamp);
  assert.equal(destinationIssue(island, before, moved, false, null, 0), '');
  const after = structuredClone(before.plan);
  after.structures[0] = moved;
  assert.deepEqual(inspectPlan(island, after, false), []);
  assert.deepEqual(structureScene(island, after, false), { models: [moved], invalid: [] });
  const stack = appendStep(before.stack, before.plan, after, 'structure', '调整坡顶');
  restored.boards[0] = { ...before, stack, plan: after };
  const [saved] = readProject(writeProject(restored), island.shapes).boards;
  assert.deepEqual(saved.plan.structures, [moved]);
  assert.deepEqual(subtractSteps(saved, new Set([stack.steps.at(-1).id])), before.plan);
});

test('友邻中心东河按一宽、一窄、两座并排复现，四座桥都能独立移除且保留河床', async () => {
  const { crossingLayout } = await import('./fixtures/crossing-layout.js');
  const { boardGuide, buildFrame } = await import('../src/core/builder/guide.js');
  const { planWithout } = await import('../src/core/project.js');
  const project = readProject(writeProject(crossingLayout()));
  const island = createIsland(project.terrain.shapes, project.terrain.sources);
  const board = project.boards[2];
  assert.equal(board?.name, '友邻中心东河');
  const models = board.plan.structures;
  assert.deepEqual(
    models.map((s) => [s.x, s.z, s.style, s.w, s.d, s.turn]),
    [
      [449, 217.5, 'teak', 2, 6, 1],
      [449, 214, 'log', 1, 6, 1],
      [449, 211, 'log', 1, 6, 1],
      [449, 210, 'log', 1, 6, 1],
    ],
  );
  assert.deepEqual(inspectPlan(island, board.plan, true), []);
  assert.deepEqual(structureScene(island, board.plan, true).models, models);
  for (const [index, step] of board.stack.steps.slice(-4).entries()) {
    const after = planWithout(island, board, new Set([step.id]), true);
    assert.deepEqual(
      after.structures,
      models.filter((_, i) => index !== i),
    );
    assert.deepEqual(after.h, board.plan.h);
    assert.deepEqual(after.ground, board.plan.ground);
    assert.deepEqual(inspectPlan(island, after, true), []);
  }
  const guide = boardGuide(project, board, project.terrain);
  assert.deepEqual(buildFrame(guide, guide.steps.length).structures, models);
});
