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
const ramp = { kind: 'ramp', style: 'wood', x: 372, z: 248, w: 2, d: 3, turn: 0 };
const bridge = { kind: 'bridge', style: 'wood', x: 372, z: 253, w: 2, d: 4, turn: 0 };
const base = [
  { rect: [372, 250, 3, 7], height: 1 },
  { rect: [372, 253, 3, 3], ground: 'water' },
];
const agent = createAgent(island);
const scope = [370, 247, 8, 11];
test('石拱桥、石阶与自然草坡可经提案、图层回看、旋转组件和存档往返，拒绝不匹配的款式', async () => {
  const { structureName } = await import('../src/core/structures.js');
  const { structureStep } = await import('../src/core/builder/instructions.js');
  const arch = { ...bridge, style: 'stone' };
  const stairs = { ...ramp, style: 'stone' };
  const slope = { ...ramp, style: 'grass' };
  const p = check([...base, { structure: stairs }, { structure: arch }]).plan;
  assert.deepEqual(p.structures.map(structureName), ['石阶', '石拱桥']);
  assert.match(structureStep(arch).title, /石拱桥/);
  assert.match(structureStep(slope).title, /自然草坡.*北/);
  assert.throws(
    () => check([{ structure: { ...arch, style: 'grass' } }], check(base).plan),
    /设施/,
  );
  assert.throws(() => check([{ structure: { ...slope, style: '__proto__' } }]), /设施/);
  assert.throws(() => check([{ structure: { ...slope, style: ['stone'] } }]), /设施/);
  assert.throws(() => check([{ structure: slope }], check(base).plan, [372, 248, 2, 3]), /范围/);
  assert.throws(() => check([{ rect: [374, 249, 1, 1], ground: 'water' }], p), /石阶/);
  assert.throws(() => check([{ rect: [372, 254, 1, 1], ground: 'blank' }], p), /石拱桥/);

  const q = check([...base, { structure: slope }, { structure: arch }]).plan;
  const project = createProject(island),
    board = project.boards[0];
  board.plan = q;
  const stack = appendStep(newStack(), fresh(), p, 'agent', '石阶');
  board.stack = appendStep(addLayer(stack, '换款'), p, q, 'structure', '改草坡');
  const saved = readProject(writeProject(project), island.shapes).boards[0];
  assert.deepEqual(saved.plan, q);
  assert.deepEqual(planWithout(island, saved, new Set([saved.stack.steps.at(-1).id])), p);
  assert.throws(
    () => appendStep(addLayer(toggleLock(stack, 1), '换款'), p, q, 'structure', '草坡'),
    /锁定/,
  );
  const state = { page: 'main', plan: p, ref: false };
  const reply = agent.context(state, scope).reply;
  assert.throws(
    () =>
      agent.check(
        { ...state, plan: q },
        { ...reply, ops: [{ label: [370, 250], text: '新路' }] },
        scope,
      ),
    /不一致/,
  );
  const part = capturePart(q, { x: 370, z: 257, w: 8, d: 11 }, '石桥草坡');
  const copy = readPart(writePart(part));
  assert.deepEqual(copy.structures.map(structureName).sort(), ['石拱桥', '自然草坡'].sort());
  for (const turn of [0, 1, 2, 3]) {
    const placed = placePart(island, fresh(), copy, { x: 385, z: 271, turn, offset: 1 }).plan;
    assert.deepEqual(inspectPlan(island, placed, false), []);
    assert.deepEqual(partOf(placed, placed.instances[0]), transformPart(copy, turn, 1));
    assert.deepEqual(removePart(island, placed, 1), fresh());
  }
});
function check(ops, plan = fresh(), area = scope, stack) {
  const state = { page: 'main', plan, ref: false, stack };
  return agent.check(state, { ...agent.context(state, area).reply, ops }, area);
}
test('水庭四个入口落到平地，水面完整，内外坡道各向上一级', () => {
  const p = place(fresh());
  assert.equal(p.ground.includes(10), false);
  assert.equal(p.ground.filter((k) => k === 3).length, 392);
  assert.equal(p.h.filter((k) => k > 0 && k < 8).length, 1268);
  for (const [x, z] of [
    [446, 241],
    [446, 274],
    [425, 257],
    [466, 257],
  ])
    for (let a = x; a < x + 3; a++) for (let b = z; b < z + 3; b++) assert.equal(p.h[idx(a, b)], 8);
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
  assert.equal(ref.h.filter((h, i) => h === 8 && island.shapes[i * 3 + 2] !== 0).length, 36);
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
  const ring = walk(idx(446, 245), road);
  for (const [x, z] of [
    [446, 273],
    [428, 258],
    [464, 258],
  ])
    assert.ok(ring.has(idx(x, z)), '环路未连到 ' + x + ',' + z);
  const outside = walk(idx(425, 240), (i) => i >= 0 && i < p.ground.length && !road(i));
  assert.ok(!outside.has(idx(447, 248)), '外环路有缺口');
});

test('水庭的地板不跨越崖壁，保留四角林地、环路与内圈', () => {
  const p = place(fresh());
  assert.equal(p.ground.filter((v) => v === 7).length, 64);
  assert.equal(p.ground.filter((v) => v === 1).length, 204);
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
      for (const u of [-0.5, 0.5])
        for (const t of [0.5, 1.5, 2.5]) {
          const [x, z] = structurePoint(s, u, t);
          assert.ok(Number.isInteger(x) && Number.isInteger(z));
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
  const part = capturePart(plan, { x: 370, z: 257, w: 8, d: 11 }, '木桥');
  assert.equal(readPart(writePart(part)).structures.find((s) => s.kind === 'bridge').id, id);
  assert.deepEqual(readProject(file, island.shapes).boards[0].plan.structures, plan.structures);
});

test('只有建筑设施里的草坡和石阶能走坡道放置流程，物品名称不决定可否通行', async () => {
  const { facilityKind } = await import('../src/core/item-data.js');
  const { suggestedStyle } = await import('../src/core/structures.js');
  const row = { type: 9, entityId: 98001, group: '户外布设 · 建筑设施' };
  for (const [name, kind, style] of [
    ['庭院柚木桥', 'bridge', 'teak'],
    ['溪谷石拱桥', 'bridge', 'stone'],
    ['木桥', 'bridge', 'wood'],
    ['自然草坡', 'ramp', 'grass'],
    ['小径石阶', 'ramp', 'stone'],
    ['木楼梯', 'ramp', 'wood'],
  ]) {
    const spec = { ...row, name };
    assert.equal(facilityKind(spec), kind);
    assert.equal(suggestedStyle(spec), style);
    assert.equal(facilityKind({ ...spec, group: '庭院摆件' }), undefined);
    assert.equal(facilityKind({ ...spec, variantOf: 'other' }), undefined);
  }
});

test('中央广场允许完整坡顶只搭外沿半格草皮，方向、范围、固定高度、撤销和重开相互一致', async () => {
  const { structureProblem } = await import('../src/core/rules.js');
  const { reservationConflict } = await import('../src/core/project.js');
  const { pickupIssue } = await import('../src/core/furniture.js');
  const models = [
    { ...ramp, x: 419, z: 203, style: 'fluorite' },
    { ...ramp, x: 422, z: 203, style: 'log', w: 1 },
    { ...ramp, x: 425, z: 203, style: 'grass' },
  ];
  const area = [418, 201, 12, 6];
  for (const ref of [true, false]) {
    const state = { page: 'main', plan: fresh(), ref };
    const attempt = (ops, box = area) =>
      agent.check(state, { ...agent.context(state, box).reply, ops }, box);
    const ops = models.map((structure) => ({ structure }));
    const { plan } = attempt(ops);
    assert.deepEqual(plan.structures, models);
    assert.deepEqual(plan.h, fresh().h);
    assert.deepEqual(plan.ground, fresh().ground);
    assert.deepEqual(inspectPlan(island, plan, ref), []);
    assert.throws(() => attempt(ops, [418, 201, 12, 4]), /任务范围/);
    assert.throws(() => attempt([{ rect: [420, 205, 1, 1], height: 1 }]), /固定用地/);
    assert.throws(() => attempt([{ structure: { ...models[0], z: 204.5 } }]), /固定用地/);
    assert.match(
      itemProblem(island, fresh(), ref, { id: 'flower', w: 1, d: 1, x: 422, z: 205, turn: 0 }),
      /固定用地/,
    );
    const project = createProject(island, '广场边');
    const [board] = project.boards;
    board.stack = appendStep(board.stack, board.plan, plan, 'item', '三种坡道');
    board.plan = plan;
    assert.equal(reservationConflict(plan, island.lots), '');
    assert.match(reservationConflict(plan, [[414, 204, 21, 21], island.lots[1]]), /重叠/);
    assert.match(
      reservationConflict(plan, [
        [419, 205, 3, 4],
        [425, 205, 2, 4],
      ]),
      /重叠/,
    );
    for (const s of models) assert.equal(pickupIssue(island, board, s), '');
    const [copy] = readProject(writeProject(project), island.shapes).boards;
    assert.deepEqual(copy.plan, plan);
    assert.deepEqual(
      planWithout(island, copy, new Set([copy.stack.steps[0].id]), ref).structures,
      [],
    );
  }
  const s = { ...ramp, x: 425, z: 203, w: 1 };
  const { structurePoint, structureAnchor, structureBounds } =
    await import('../src/core/structures.js');
  assert.deepEqual(structurePoint(s, 0, 3), [426, 205.5]);
  assert.deepEqual(structureBounds(s), [425, 426, 202, 205]);
  for (const z of [204, 204.5])
    assert.deepEqual(structureAnchor(s, { x: 425, z }), { x: 425, z: 203 });
  for (const bad of [{ turn: 2 }, { x: 413 }, { x: 434 }, { z: 204.5 }, { z: 203.5 }, { z: 204 }])
    assert.ok(structureProblem(island, fresh(), true, { ...s, ...bad }), JSON.stringify(bad));
  const local = createIsland(terrain());
  local.lots = [
    [414, 230, 21, 3],
    [414, 205, 21, 3],
  ];
  assert.equal(structureProblem(local, fresh(), true, s), '');
  local.lots = island.lots;
  local.shapes[3 * idx(425, 205) + 2] = 2;
  assert.match(structureProblem(local, fresh(), false, s), /坡顶/);
  local.shapes[3 * idx(425, 205) + 2] = 1;
  local.shapes[3 * idx(425, 205) + 1] = 3;
  assert.ok(structureProblem(local, fresh(), false, s));
});

test('实测桥长按含桥头的总长 4–7 格，超界新建拒绝，旧方案还能读取和收回', async () => {
  const { structureProblem } = await import('../src/core/rules.js');
  for (const d of [2, 3, 4, 5, 6, 7, 8, 32]) {
    const s = { ...bridge, x: 380, z: 245, d, turn: 1 };
    const p = fresh();
    for (let x = 381; x < 380 + d; x++) for (let z = 244; z <= 246; z++) p.ground[idx(x, z)] = 3;
    const fits = d >= 4 && d <= 7;
    const issue = structureProblem(island, p, false, s);
    if (fits) assert.equal(issue, '');
    else {
      assert.match(issue, /4–7/);
      assert.throws(() => check([{ structure: s }], p, [377, 241, 36, 9]), /4–7|尺寸/);
      const project = createProject(island, '桥长待修');
      const [board] = project.boards;
      p.structures.push(s);
      board.stack = appendStep(board.stack, board.plan, p, 'item', '旧桥');
      board.plan = p;
      assert.deepEqual(
        readProject(writeProject(project), island.shapes).boards[0].plan.structures,
        [s],
      );
    }
  }
});

test('校准后的广场四边全宽搭半格，坡道只借草皮，普通地板格、桥头和伸入铺装的坡道不借用', async () => {
  const { structureProblem, floorProblem } = await import('../src/core/rules.js');
  const { structureAnchor, structureCenter, structurePoint, plazaLanding } =
    await import('../src/core/structures.js');
  const local = createIsland(terrain()),
    p = fresh();
  const lot = [396, 245, 8, 8];
  local.lots = [lot, [414, 226, 7, 7]];
  for (let x = 391; x <= 408; x++)
    for (let z = 240; z <= 258; z++)
      local.shapes.set([3, 0, Number(!!local.fixedAt(x, z))], 3 * idx(x, z));
  for (const [turn, [x, z, wx, wz]] of [
    [398, 243, 399.5, 245.5],
    [393, 248, 396.5, 248.5],
    [398, 253, 399.5, 252.5],
    [403, 248, 403.5, 248.5],
  ].entries()) {
    const s = { ...ramp, x, z, turn };
    assert.ok(plazaLanding(s, local.lots));
    assert.deepEqual(structureAnchor(s, structureCenter(s)), { x, z });
    assert.deepEqual(structurePoint(s, 0, 3), [wx, wz]);
    assert.equal(structureProblem(local, p, true, s), '');
    const [dx, dz] = [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
    ][turn];
    const deeper = { ...s, x: x + dx * 0.5, z: z + dz * 0.5 };
    assert.ok(structureProblem(local, p, true, deeper));
    assert.equal(plazaLanding(deeper, local.lots), false);
    assert.equal(plazaLanding({ ...s, kind: 'bridge', d: 4 }, local.lots), false);
  }
  assert.match(floorProblem(local, p, true, 398, 245), /固定用地/);
});

test('分步建设对广场草皮与普通土台采用相同的搭接深度，完整展示样例可重建', async () => {
  const { crossingLayout } = await import('./fixtures/crossing-layout.js');
  const { boardGuide, buildFrame } = await import('../src/core/builder/guide.js');
  const { structureStep } = await import('../src/core/builder/instructions.js');
  const p = readProject(writeProject(crossingLayout()));
  const [b] = p.boards;
  const guide = boardGuide(p, b, p.terrain);
  const stairs = guide.steps.filter((s) => s.kind === 'structure' && s.items[0].kind === 'ramp');
  assert.equal(stairs.length, 3);
  for (const step of [...stairs, structureStep(ramp)])
    assert.match(step.detail, /上升一层.*2\.5 格.*半格/);
  assert.deepEqual(buildFrame(guide, guide.steps.length).structures, b.plan.structures);
});

test('庭院柚木桥固定宽两格，桥下水面和岸高不变，提案、步骤、组件旋转和读档保留单座实体', async () => {
  const { measuredWidth, structureName } = await import('../src/core/structures.js');
  const { structureStep } = await import('../src/core/builder/instructions.js');
  const teak = { ...bridge, style: 'teak' };
  assert.equal(measuredWidth(teak.style), 2);
  const initial = check(base).plan;
  const { plan } = check([{ structure: teak }], initial);
  assert.deepEqual(plan.ground, initial.ground);
  assert.deepEqual(plan.h, initial.h);
  assert.equal(structureName(teak), '庭院柚木桥');
  assert.match(structureStep(teak).detail, /桥面.*半格/);
  assert.throws(() => check([{ structure: { ...teak, w: 1 } }], initial), /宽度/);
  assert.throws(() => check([{ structure: { ...ramp, style: 'teak' } }], initial), /设施/);
  assert.throws(() => check([{ structure: teak }], initial, [372, 252, 1, 5]), /范围/);
  const part = readPart(writePart(capturePart(plan, { x: 370, z: 257, w: 8, d: 11 }, '庭院桥')));
  for (const turn of [0, 1, 2, 3]) {
    const placed = placePart(island, fresh(), part, { x: 385, z: 271, turn, offset: 1 }).plan;
    assert.deepEqual(inspectPlan(island, placed, false), []);
    assert.equal(placed.structures.length, 1);
    assert.equal(placed.structures[0].style, 'teak');
    assert.equal(placed.structures[0].w, 2);
    assert.deepEqual(removePart(island, placed, placed.instances[0].id).structures, []);
  }
  const project = createProject(island);
  const board = project.boards[0];
  board.plan = plan;
  board.stack = appendStep(newStack(), fresh(), plan, 'agent', '庭院柚木桥');
  assert.deepEqual(readProject(writeProject(project), island.shapes).boards[0].plan.structures, [
    teak,
  ]);
});
