import test from 'node:test';
import assert from 'node:assert/strict';
import { terrain } from '../scripts/terrain.js';
import { createIsland, fresh, idx, W } from '../src/core/island.js';
import { floorKind } from '../src/core/construction.js';
import { builtins } from '../src/core/library.js';
import { createAgent } from '../src/core/agent.js';
import { inspectPlan, itemProblem } from '../src/core/rules.js';
import { reviewSites } from '../src/core/review.js';
import {
  capturePart,
  detachPart,
  partOf,
  placePart,
  removePart,
  transformPart,
} from '../src/core/components.js';
import {
  readPart,
  writePart,
  createProject,
  readProject,
  writeProject,
  planWithout,
} from '../src/core/project.js';
import { appendStep, newStack, addLayer, toggleLock } from '../src/core/layers.js';

const island = createIsland(terrain());
const [garden] = builtins(island.shapes);
const site = { x: 425, z: 276 };
const place = (p, options = {}) => placePart(island, p, garden, { ...site, ...options }).plan;
const ramp = { kind: 'ramp', style: 'wood', x: 372, z: 248.5, w: 2, d: 3, turn: 0 };
const bridge = { kind: 'bridge', style: 'wood', x: 372, z: 253, w: 2, d: 4, turn: 0 };
const base = [
  { rect: [372, 250, 3, 7], height: 1 },
  { rect: [372, 253, 3, 3], ground: 'water' },
];
const agent = createAgent(island);
const scope = [370, 248, 8, 10];
function check(ops, plan = fresh(), area = scope, stack) {
  const state = { page: 'main', plan, ref: false, stack };
  return agent.check(state, { ...agent.context(state, area).reply, ops }, area);
}
test('水庭四个入口落到平地，水面完整，内外坡道各向上一级', () => {
  const p = place(fresh());
  assert.equal(p.ground.includes(10), false);
  assert.equal(p.ground.filter((k) => k === 3).length, 392);
  assert.equal(p.h.filter((k) => k > 0 && k < 8).length, 1280);
  for (const [x, z] of [
    [446, 241],
    [446, 275],
    [425, 258],
    [467, 258],
  ])
    for (let a = x; a < x + 2; a++) for (let b = z; b < z + 2; b++) assert.equal(p.h[idx(a, b)], 8);
  assert.deepEqual(
    p.structures
      .filter((s) => s.kind === 'bridge')
      .map((s) => s.d)
      .sort(),
    [5, 5, 6, 6],
  );
  assert.deepEqual(
    p.structures
      .filter((s) => s.kind === 'ramp')
      .map((s) => s.turn)
      .sort(),
    [0, 0, 1, 1, 2, 2, 3, 3],
  );
  assert.equal(
    reviewSites(p, island.shapes, false).filter((s) => s.code === 'crossing').length,
    12,
  );
  assert.deepEqual(inspectPlan(island, p, false), []);
});
test('使用原地形时仍将外坡的全部支撑落在平地，保留外围地基检查', () => {
  const ref = placePart(island, fresh(), garden, { x: 380, z: 276 }, true).plan;
  assert.equal(ref.h.filter((h, i) => h === 8 && island.shapes[i * 3 + 2] !== 0).length, 24);
  assert.deepEqual(inspectPlan(island, ref, true), []);
  const issues = inspectPlan(island, place(fresh()), true);
  assert.ok(issues.length && issues.every((problem) => problem.code === 'base'));
  assert.throws(() => placePart(island, fresh(), garden, site, true), /缺地基/);
});

test('水庭的外环路闭合，四个坡口之间可沿相邻地板格通行', () => {
  const p = place(fresh());
  const road = (i) => floorKind(p, i) === 1;
  const walk = (start, allowed) => {
    const reached = new Set([start]);
    for (const i of reached)
      for (const j of [i - 1, i + 1, i - W, i + W])
        if (!reached.has(j) && allowed(j)) reached.add(j);
    return reached;
  };
  const ring = walk(idx(446, 244), road);
  for (const [x, z] of [
    [446, 274],
    [427, 258],
    [465, 258],
  ])
    assert.ok(ring.has(idx(x, z)), '环路未连到 ' + x + ',' + z);
  const outside = walk(idx(425, 240), (i) => i >= 0 && i < p.ground.length && !road(i));
  assert.ok(!outside.has(idx(447, 248)), '外环路有缺口');
});

test('水庭的地板不跨越崖壁，保留四角林地、环路与内圈', () => {
  const p = place(fresh());
  assert.equal(p.ground.filter((v) => v === 7).length, 64);
  assert.equal(p.ground.filter((v) => v === 1).length, 220);
  for (let x = 425; x < 470; x++)
    for (let z = 240; z <= 276; z++) {
      if (!floorKind(p, idx(x, z))) continue;
      const heights = [idx(x, z), idx(x + 1, z), idx(x, z - 1), idx(x + 1, z - 1)].map(
        (i) => p.h[i] % 8,
      );
      assert.equal(new Set(heights).size, 1, '崖脚有半格色带 ' + x + ',' + z);
    }
});
test('设施作为独立对象跨越水面或沟谷，检查两端、全宽、净空、坡顶和物品冲突', () => {
  const ops = [...base, { structure: ramp }, { structure: bridge }];
  const { plan, stats } = check(ops);
  assert.equal(stats.structures, 2);
  assert.deepEqual(plan.structures, [ramp, bridge]);
  assert.equal(plan.ground[idx(373, 254)], 3);
  assert.match(
    itemProblem(island, plan, false, { id: 'lamp', x: 372, z: 249, w: 1, d: 1, turn: 0 }),
    /木坡道/,
  );
  assert.throws(() => check([{ rect: [374, 253, 1, 1], ground: 'blank' }], plan), /木桥/);
  const valley = check([
    base[0],
    { rect: [372, 253, 3, 3], height: 0 },
    { structure: bridge },
  ]).plan;
  assert.throws(() => check([{ rect: [372, 256, 1, 1], height: 2 }], valley), /木桥/);
  assert.throws(() => check([{ rect: [372, 250, 1, 1], height: 2 }], plan), /木坡道/);
  assert.throws(() => check([{ rect: [374, 249, 1, 1], ground: 'water' }], plan), /木坡道/);
  assert.throws(() => check([{ structure: { ...bridge, x: 372.5 } }], plan), /重叠/);
  assert.throws(() => check([{ structure: ramp }], fresh(), [372, 248, 2, 3]), /超出任务范围/);
  assert.throws(() => check([{ structure: { ...ramp, turn: 4 } }]), /设施|桥|坡道/);
  assert.equal(valley.structures.length, 1);
  assert.deepEqual(
    agent.context({ page: 'main', plan, ref: false }, [374, 249, 1, 1]).state.structures,
    [ramp, bridge],
  );
  assert.equal(plan.structures.length, 2);
});
test('已有桥下冲突可以逐格修复，不能用修好的一格换掉另一格', () => {
  const p = check([base[1], { structure: bridge }]).plan;
  p.ground[idx(372, 253)] = p.ground[idx(372, 254)] = 0;
  const repair = { rect: [372, 253, 1, 1], ground: 'water' };
  assert.throws(() => check([repair, { rect: [374, 255, 1, 1], ground: 'blank' }], p), /木桥/);
  const half = check([repair], p).plan;
  const issues = inspectPlan(island, half, false);
  assert.deepEqual(
    issues.map(({ code, x, z }) => [code, x, z]),
    [['structure', 372, 254]],
  );
  assert.throws(() => check([{ rect: [372, 254, 1, 1], height: 3 }], half), /木桥/);
  const fixed = check([{ rect: [372, 254, 1, 1], ground: 'water' }], half).plan;
  assert.deepEqual(inspectPlan(island, fixed, false), []);
});
test('只有设施的 AI 操作也会校验支撑、边缘归属与底稿', () => {
  const p = check(base).plan;
  const added = check([{ structure: bridge }], p);
  assert.equal(added.stats.structures, 1);
  assert.equal(added.stats.ground, 0);
  assert.equal(added.stats.height, 0);
  assert.deepEqual(added.plan.structures, [bridge]);
  assert.deepEqual(p.structures, []);
  assert.throws(() => check([{ structure: bridge }], fresh()), /木桥/);
  const placed = place(fresh());
  const entry = { ...bridge, x: 423.5, z: 258 };
  assert.throws(() => check([{ structure: entry }], placed, [422, 255, 10, 10]), /组件内/);
  const state = { page: 'main', plan: p, ref: false };
  const reply = agent.context(state, scope).reply;
  assert.throws(
    () =>
      agent.check({ ...state, plan: added.plan }, { ...reply, ops: [{ structure: ramp }] }, scope),
    /蓝图与导出任务时不一致/,
  );
});
test('四向旋转和抬高后仍可放置，拆开、跨边界、覆盖、移动和移除保留底稿', () => {
  assert.equal(garden.structures?.length, 12);
  assert.deepEqual(readPart(writePart(garden)), garden);
  assert.deepEqual(transformPart(transformPart(garden, 3), 1), garden);
  for (let turn = 0; turn < 4; turn++) {
    const p = place(fresh(), { x: 360, z: 282, turn, offset: 1 });
    assert.equal(p.structures.length, 12);
    assert.deepEqual(inspectPlan(island, p, false), []);
    assert.deepEqual(partOf(p, p.instances[0]), transformPart(garden, turn, 1));
    assert.deepEqual(removePart(island, p, 1), fresh());
  }
  const original = place(fresh()),
    loose = detachPart(original, 1);
  assert.equal(loose.structures.length, 12);
  assert.throws(() => capturePart(loose, { x: 446, z: 247, w: 2, d: 2 }, '半座桥'), /跨界/);
  const covered = place(loose, { cover: true });
  const moved = placePart(island, covered, partOf(covered, covered.instances[0]), {
    move: 1,
    x: 360,
    z: 282,
    turn: 1,
  }).plan;
  assert.equal(moved.structures.length, 24);
  assert.deepEqual(removePart(island, moved, 1), loose);
});
test('项目和步骤重开后可还原设施，锁定图层保护底稿，损坏的设施不能导入', () => {
  const project = createProject(island, '山水'),
    board = project.boards[0];
  const p = check([...base, { structure: ramp }, { structure: bridge }]).plan;
  const stack = appendStep(newStack(), fresh(), p, 'agent', '搭桥');
  assert.equal(stack.steps[0].delta.structures.length, 2);
  const after = structuredClone(p);
  after.structures.splice(0, 1);
  board.plan = after;
  board.stack = appendStep(addLayer(stack, '收回'), p, after, 'structure', '收回木坡道');
  const saved = writeProject(project);
  const copy = readProject(saved, island.shapes).boards[0];
  assert.deepEqual(copy.plan, after);
  assert.deepEqual(planWithout(island, copy, new Set([copy.stack.steps.at(-1).id])), p);
  assert.throws(
    () => appendStep(addLayer(toggleLock(stack, 1), '其他'), p, after, 'structure', '误删'),
    /锁定/,
  );
  for (const edit of [{ d: -1 }, { turn: 8 }, { style: 'other' }, { x: 0.1 }, { kind: 'ship' }]) {
    const raw = JSON.parse(saved);
    Object.assign(raw.boards[0].plan.structures[0], edit);
    assert.throws(() => readProject(JSON.stringify(raw), island.shapes), /设施|桥|坡道/);
  }
  const raw = JSON.parse(writePart(garden));
  raw.structures.push(raw.structures[0]);
  assert.throws(() => readPart(JSON.stringify(raw)), /设施|桥|坡道/);
});

test('林湾岛两岸方案的运河桥保留水面，山顶花园两条路逐层登顶，没有跨层铺装', async () => {
  const { exampleProject } = await import('../src/core/example.js');
  const { town } = await import('../src/core/town.js');
  const { structureLevel, structureBounds, structurePoint } =
    await import('../src/core/structures.js');
  const { floorProblem } = await import('../src/core/rules.js');
  const project = readProject(writeProject(exampleProject(island.shapes)), island.shapes);
  for (const p of [town(island), ...project.boards.map((b) => b.plan)]) {
    assert.equal(p.ground.includes(10), false);
    assert.deepEqual(inspectPlan(island, p, false), []);
    for (let z = 207; z <= 210; z++)
      for (const x of [448, 449, 450, 451, 452, 474, 475, 476, 477])
        assert.equal(p.ground[idx(x, z)], 3);
    assert.deepEqual(
      p.structures.filter((s) => s.z < 225).map((s) => [s.kind, s.turn, s.d]),
      [
        ['bridge', 1, 6],
        ['bridge', 1, 5],
      ],
    );
    for (let i = 0; i < p.ground.length; i++)
      if (floorKind(p, i)) {
        const x = 321 + (i % W),
          z = 310 - Math.floor(i / W);
        // Flat garden zones may extend under water. Only dry tiles carry
        // paving and no floor or zone may paint across a cliff face.
        assert.equal(
          floorProblem(island, p, false, x, z, undefined, floorKind(p, i) !== 1),
          '',
          x + ',' + z,
        );
      }
    const hill = p.instances.find((b) => b.name === '山顶花园');
    if (!hill) continue;
    assert.deepEqual(
      inspectPlan(island, p, true)
        .map((o) => o.code)
        .slice(0, 4),
      [],
    );
    const steps = p.structures.filter(
      (s) => s.x >= hill.x - 0.5 && s.x < hill.x + hill.w && s.z > hill.z - hill.d,
    );
    assert.equal(steps.length, 6);
    for (const turn of [0, 1]) {
      const levels = steps
        .filter((s) => s.turn === turn)
        .map((s) => structureLevel(s, (x, z) => p.h[idx(x, z)] % 8));
      assert.deepEqual(levels, [0, 1, 2]);
    }
    for (const s of steps) {
      const [l, r, b, t] = structureBounds(s);
      assert.ok(l >= hill.x && r < hill.x + hill.w && b > hill.z - hill.d && t <= hill.z);
      for (const u of [-0.5, 0.5]) {
        const [x, z] = structurePoint(s, u, 1);
        assert.notEqual(floorKind(p, idx(x - 1, z)), 1, '坡面正下方留有断开的砖路 ' + [x - 1, z]);
      }
    }
    assert.equal(p.structures.length, 20);
    const removed = removePart(island, p, hill.id);
    assert.equal(removed.structures.length, 14);
    assert.deepEqual(inspectPlan(island, removed, false), []);
  }
});

test('独立桥坡沿长度吸附，保留半格侧移，按整块支撑、锁定和已有物品核查', async () => {
  const { structureAnchor, structureCenter } = await import('../src/core/structures.js');
  const { destinationIssue, pickupIssue } = await import('../src/core/furniture.js');
  const { plan } = check(base);
  const board = { plan, stack: newStack() };
  for (const s of [ramp, bridge]) {
    const center = structureCenter(s);
    assert.deepEqual(structureAnchor(s, center), { x: s.x, z: s.z });
    assert.deepEqual(structureAnchor(s, { x: center.x + 0.45, z: center.z + 0.38 }), {
      x: s.x + 0.5,
      z: s.z,
    });
    assert.equal(destinationIssue(island, board, s, false), '');
    assert.match(
      destinationIssue(island, board, s, false, (x) => x < 374),
      /绘制范围/,
    );
  }
  const before = structuredClone(plan);
  plan.structures.push(bridge);
  assert.match(destinationIssue(island, board, bridge, false), /重叠/);
  assert.equal(destinationIssue(island, board, bridge, false, null, 0), '');
  board.stack = appendStep(board.stack, before, plan, 'item', '木桥');
  board.stack = toggleLock(board.stack, board.stack.active);
  assert.match(pickupIssue(island, board, bridge), /锁定/);
  const placed = place(fresh());
  assert.match(
    pickupIssue(island, { plan: placed, stack: newStack() }, placed.structures[0]),
    /组件/,
  );
});

test('仅桥坡型号可绑定通用模型。已知负荷计入、通用设施列为未计，重开与捕获保留绑定', async () => {
  const { testItems } = await import('./fixtures/items.js');
  const { prepareItems } = await import('../src/core/items.js');
  const { areaLoads, planObjects } = await import('../src/core/loads.js');
  const { validStructure, structureName } = await import('../src/core/structures.js');
  const id = 'game:9:140013',
    named = { ...bridge, id };
  const project = createProject(island);
  const plan = (project.boards[0].plan = check(base).plan);
  plan.structures.push(ramp, named);
  const file = writeProject(project);
  assert.throws(() => readProject(file, island.shapes), /物品库/);
  prepareItems(testItems())();
  assert.equal(structureName(named), '复古街区拱桥');
  assert(validStructure(named));
  assert(!validStructure({ ...ramp, id }));
  assert(!validStructure({ ...bridge, id: 'tree' }));
  const loads = [...areaLoads(planObjects(plan)).values()];
  assert.equal(
    loads.reduce((n, v) => n + v.value, 0),
    100,
  );
  assert(loads.some((v) => v.unknown));
  const part = capturePart(plan, { x: 370, z: 257, w: 8, d: 10 }, '木桥');
  assert.equal(readPart(writePart(part)).structures.find((s) => s.kind === 'bridge').id, id);
  assert.deepEqual(readProject(file, island.shapes).boards[0].plan.structures, plan.structures);
});
