import assert from 'node:assert/strict';
import test from 'node:test';
import { arrange, boardGuide, buildFrame, partGuide } from '../src/core/builder/guide.js';
import { rangeUnits, strategies } from '../src/core/builder/sequence.js';
import { cellsIn, address } from '../src/core/builder/geometry.js';
import { sweeps } from '../src/core/builder/sweeps.js';
import { capturePart, transformPart } from '../src/core/components.js';
import { cellFields, itemKey } from '../src/core/construction.js';
import { idx, W, fresh } from '../src/core/island.js';
import { inspectPlan } from '../src/core/rules.js';
import { builtins } from '../src/core/library.js';
import { exampleProject } from '../src/core/example.js';
import { createProject } from '../src/core/project.js';
import { terrainSnapshot } from '../scripts/terrain.js';
import { footprint } from '../src/renderer/stroke.js';
import { progressFor } from '../src/renderer/builder/progress.js';
import { terrace } from './fixtures/terrace.js';

const reference = terrainSnapshot();
const [garden, park] = builtins(reference.shapes);
const sort = (a) => [...a].sort((x, y) => x - y);

function operations(guide) {
  const result = new Array(guide.totalUnits);
  for (const step of guide.steps) {
    const { units, items, fall, kind, value, cells, rects } = step;
    const payload = items ?? (fall ? [fall] : cells);
    assert.equal(units.length, payload.length);
    const ranges = rangeUnits(step);
    if (fall || rects.length < 2) assert.deepEqual(ranges, []);
    else {
      assert.deepEqual(sort(ranges.flat()), sort(units));
      const byUnit = new Map(units.map((id, i) => [id, payload[i]]));
      for (const [n, ids] of ranges.entries()) {
        if (items)
          assert.deepEqual(
            ids.map((id) => byUnit.get(id)),
            [items[n]],
          );
        else
          assert.deepEqual(
            ids.map((id) => byUnit.get(id)),
            cellsIn([rects[n]]),
          );
      }
    }
    if (!items && !fall) assert.deepEqual(sort(cellsIn(rects)), sort(cells));
    for (const [i, id] of units.entries()) {
      assert.ok(Number.isInteger(id) && id >= 0 && id < result.length);
      assert.equal(result[id], undefined);
      result[id] = [kind, value, payload[i]];
    }
  }
  assert.ok(!result.includes(undefined));
  return result;
}

function replay(guide) {
  assert.deepEqual(guide.issues, []);
  for (const [i, step] of guide.steps.entries()) {
    const frame = buildFrame(guide, i + 1);
    assert.deepEqual(
      inspectPlan(guide.island, frame, guide.ref),
      [],
      guide.mode + ' / ' + (i + 1) + ' ' + step.title,
    );
    if (step.fall) {
      assert.ok(step.fall.lip.every((j) => frame.ground[j] === 3));
      assert.ok(step.fall.banks.every((j) => frame.ground[j] !== 3));
    }
  }
  const end = buildFrame(guide, guide.steps.length);
  for (const key of cellFields) assert.deepEqual(end[key], guide.plan[key], key);
  const byAnchor = (a) => [...a].sort((x, y) => itemKey(x) - itemKey(y));
  assert.deepEqual(byAnchor(end.items), byAnchor(guide.plan.items));
  assert.deepEqual(byAnchor(end.structures), byAnchor(guide.plan.structures));
}

test('梯田四向三种模式逐步施工，无漏项或重复，操作与进度编号一一对应', () => {
  for (let t = 0; t < 4; t++) {
    const first = partGuide(transformPart(terrace, t));
    const tasks = operations(first);
    for (const mode of Object.keys(strategies)) {
      const g = arrange(first, mode);
      assert.deepEqual(operations(g), tasks);
      assert.equal(g.steps.filter((s) => s.fall).length, 3);
      assert.equal(g.falls.flatMap((f) => f.sides).length, 5);
      assert.equal(g.steps.filter((s) => s.kind === 'plant').flatMap((s) => s.items).length, 32);
      assert.equal(g.steps.filter((s) => s.kind === 'water').flatMap((s) => s.cells).length, 97);
      assert.equal(address(g, g.steps.find((s) => s.kind === 'stamp').rects[0]), '列 21　行 21');
      replay(g);
    }
  }
});

test('易学保留完整的短墙，匹配旋转轮廓，不混淆长短瀑布口', () => {
  const g = partGuide(terrace);
  const walls = g.steps.filter((s) => s.kind === 'raise' && s.value === 3);
  assert.deepEqual(sort(walls.map((s) => s.cells.length)), [6, 8]);
  const pools = g.steps.filter((s) => s.kind === 'water' && s.cells.length === 21);
  assert.deepEqual(sort(pools.map((s) => s.repeat?.turn ?? 0)), [0, 0, 1, 1]);
  for (const [i, s] of g.steps.entries()) {
    if (s.repeat) {
      const template = g.steps[s.repeat.number - 1];
      assert.ok(s.repeat.number <= i);
      assert.equal(s.kind, template.kind);
      assert.equal(s.value, template.value);
      assert.equal(s.cells.length, template.cells.length);
    }
    if (s.fall) assert.deepEqual(sort(g.steps[i - 1].cells), sort(s.fall.lip));
  }
});

test('高效优化种植路线、合并操作，四种朝向均减少折返且不增加换种', () => {
  for (let t = 0; t < 4; t++) {
    const learn = partGuide(transformPart(terrace, t));
    const fast = arrange(learn, 'efficient');
    assert.ok(fast.steps.length < learn.steps.length);
    assert.ok(fast.travel < learn.travel);
    assert.equal(fast.changes, 2);
    assert.deepEqual(arrange(learn, 'efficient').steps, fast.steps);
    const plants = fast.steps.filter((s) => s.kind === 'plant').flatMap((s) => s.items);
    const travel = plants
      .slice(1)
      .reduce((sum, p, i) => sum + Math.abs(p.x - plants[i].x) + Math.abs(p.z - plants[i].z), 0);
    assert.equal(fast.travel, travel);
  }
});

function drag({ from, to, width }) {
  assert.ok(from.x === to.x || from.z === to.z);
  assert.ok([1, 2, 3].includes(width));
  const touched = new Set();
  for (let x = Math.min(from.x, to.x); x <= Math.max(from.x, to.x); x++)
    for (let z = Math.min(from.z, to.z); z <= Math.max(from.z, to.z); z++) {
      const [a, b, l, u] = footprint({ x, z }, width);
      for (let j = a; j <= b; j++) for (let k = l; k <= u; k++) touched.add(idx(j, k));
    }
  return sort(touched);
}

test('用工作台的方形笔刷核对每个起止点，偶数笔宽、窄条、空洞与跨行不多刷一格', () => {
  const sets = [[W - 1, W, W + 2, W + 3, W * 2 + 2, W * 2 + 3]];
  for (let n = 1; n <= 11; n++)
    for (const [w, d] of [
      [n, 28],
      [38, n],
    ])
      sets.push(cellsIn([{ x: 360, z: 282, w, d }]));
  for (const cells of sets)
    assert.deepEqual(sort(sweeps(cells).flatMap((r) => drag(r.sweep))), sort(cells));
  for (const part of [terrace, garden, park]) {
    const g = partGuide(part, 'efficient');
    for (const step of g.steps) {
      if (!step.rects[0].sweep) continue;
      for (const r of step.rects) assert.deepEqual(drag(r.sweep), sort(cellsIn([r])));
    }
  }
});

test('分区围绕完整水池施工，每区连续，两处双面瀑布和单面落水各自完整', () => {
  const g = partGuide(terrace, 'area');
  assert.equal(g.areas.length, 4);
  for (const [n, area] of g.areas.entries()) {
    const group = g.steps.slice(area.start, g.areas[n + 1]?.start);
    assert.ok(group.every((s) => s.phase === area.label));
    assert.equal(group.filter((s) => s.fall).length, [1, 2, 0, 0][n]);
    assert.equal(group.filter((s) => s.kind === 'water' && s.cells.length === 21).length, 1);
  }
});

test('高效模式只用 1×1、2×2、3×3 方形笔刷，所有起止点精确覆盖，逐笔满足施工检查', () => {
  const base = partGuide(terrace);
  const original = operations(base);
  const totals = [];
  for (const width of [1, 2, 3]) {
    const square = cellsIn([{ x: 360, z: 270, w: width, d: width }]);
    const stamps = sweeps(square);
    assert.equal(stamps.length, 1);
    assert.equal(stamps[0].sweep.width, width);
    assert.deepEqual(stamps[0].sweep.from, stamps[0].sweep.to);
    assert.deepEqual(drag(stamps[0].sweep), sort(square));
    const view = arrange(base, 'efficient', width);
    assert.deepEqual(operations(view), original);
    const lines = view.steps.flatMap((step) => step.rects.filter((r) => r.sweep));
    totals.push(lines.length);
    assert.equal(lines.length, view.strokes);
    for (const r of lines) {
      assert.ok(r.sweep.width <= width);
      assert.deepEqual(drag(r.sweep), sort(cellsIn([r])));
    }
    const steps = view.steps.flatMap((s) =>
      s.rects[0].sweep ? s.rects.map((r) => ({ ...s, cells: drag(r.sweep), rects: [r] })) : [s],
    );
    replay({ ...view, steps });
  }
  assert.ok(totals[2] < totals[1] && totals[1] < totals[0]);
  for (const width of [0, 1.5, 4, 6, 9]) assert.throws(() => sweeps([0], width), /笔宽/);
});

test('蔷薇水庭的 1268 格地基按游戏笔宽拆成 15 笔，覆盖完整且互不重叠', () => {
  const guide = partGuide(garden, 'efficient');
  assert.equal(guide.brush, 3);
  const foundation = guide.steps.filter((step) => step.kind === 'raise' && step.value === 1);
  const strokes = foundation.flatMap((step) => step.rects.map((r) => r.sweep));
  assert.equal(strokes.length, 15);
  const covered = strokes.flatMap(drag);
  assert.equal(covered.length, 1268);
  assert.equal(new Set(covered).size, 1268);
  assert.deepEqual(sort(covered), sort(guide.tasks.get('raise').get(1)));
});

test('分区等邻区第 5 层地基、地板四角和跨界物品支撑就绪，水下路在挖河前完成', () => {
  const p = fresh();
  const box = { x: 360, z: 275, w: 40, d: 16 };
  for (let dx = -2; dx <= 2; dx++)
    for (let dz = -2; dz <= 2; dz++) {
      const ring = Math.max(Math.abs(dx), Math.abs(dz));
      p.h[idx(379 + dx, 270 + dz)] = 7 - 3 * ring;
    }
  const road = idx(379, 266);
  p.ground[road] = 3;
  p.paving[road] = 4;
  p.coveredRoad[road] = 1;
  p.stamp[road] = 7;
  p.items.push({ id: 'custom', name: '跨线', w: 2, d: 1.5, x: 378.5, z: 263, turn: 1 });
  for (let i = 0; i < 3; i++) for (let j = -1; j <= 1; j++) p.h[idx(379 + j, 264 - i)] = 1;
  const g = partGuide(capturePart(p, box, '高台'), 'area');
  replay(g);
  const at = (kind) => g.steps.findIndex((s) => s.kind === kind);
  assert.ok(at('road') >= 0 && at('road') < at('stamp') && at('stamp') < at('water'));
  assert.equal(g.steps.find((s) => s.value === 7 && s.kind === 'raise').area, 1);
  assert.equal(g.steps[at('item')].area, 1);
});

test('原地形跨分区削山先处理高处，已存在的陡坎不因先降低山脚而加重', () => {
  const map = structuredClone(reference);
  const p = createProject(map, '跨区削山', 'import');
  const b = p.boards[0];
  // The left edge of the second half starts with a seven-level peak.
  for (let x = 360; x < 400; x++)
    for (let z = 260; z < 267; z++) {
      const i = idx(x, z);
      map.shapes[i * 3 + 2] = x === 380 && z === 263 ? 7 : 2;
      map.shapes[i * 3 + 1] = 0;
      map.sources[i] = 1;
      b.plan.h[i] = 8;
    }
  p.terrain = map;
  const g = boardGuide(p, b, reference, true, null, 'area');
  assert.equal(g.areas.length, 2);
  replay(g);
});

test('整岛和两种内置组件进入三种模式，执行完全相同的一组操作', () => {
  const project = exampleProject(reference.shapes);
  const targets = [
    partGuide(garden),
    partGuide(park),
    ...project.boards.map((b) => boardGuide(project, b, reference)),
  ];
  for (const base of targets) {
    const expected = operations(base);
    for (const m of ['area', 'efficient']) {
      const g = arrange(base, m);
      assert.deepEqual(operations(g), expected);
      for (const [n, step] of g.steps.entries())
        assert.deepEqual(inspectPlan(g.island, buildFrame(g, n + 1), g.ref), [], step.title);
    }
  }
});

function storage() {
  const store = new Map();
  const win = {
    crypto: globalThis.crypto,
    btoa,
    atob,
    localStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, data) => store.set(k, data),
    },
  };
  return { win, store };
}

test('单笔和单株可分别取消，重开并换笔宽只补剩余格，整步完成后仍可单独取消一笔', async () => {
  const { win } = storage();
  const g = partGuide(terrace, 'efficient');
  const p = await progressFor(win, terrace.name, g);
  p.bind(g);
  const fill = g.steps.findIndex((s) => s.kind === 'raise' && s.value === 1);
  const plants = g.steps.findIndex((s) => s.items?.length === 16);
  const lines = rangeUnits(g.steps[fill]);
  const shrubs = rangeUnits(g.steps[plants]);
  assert.equal(lines.length, 7);
  p.toggle(fill, lines[2]);
  p.toggle(plants, shrubs[9]);
  assert.ok(p.covered(lines[2]));
  assert.equal(p.partial.get(fill).cells.length, 42 * 3 * 6);
  assert.equal(p.partial.get(plants).items.length, 15);
  assert.ok(!p.partial.get(plants).items.includes(g.steps[plants].items[9]));
  p.toggle(fill, lines[2]);
  assert.ok(!p.partial.has(fill));
  p.toggle(fill);
  p.toggle(fill, lines.at(-1));
  assert.deepEqual(sort(p.partial.get(fill).units), sort(lines.at(-1)));
  const saved = new Set([...lines.slice(0, -1).flat(), ...shrubs[9]]);
  const next = await progressFor(win, terrace.name, partGuide(terrace));
  for (const mode of ['efficient', 'area', 'learn']) {
    const view = arrange(g, mode, 2);
    next.bind(view);
    const outstanding = view.steps.flatMap((s, i) =>
      next.done.has(i) ? [] : (next.partial.get(i) ?? s).units,
    );
    assert.equal(outstanding.length, g.totalUnits - saved.size);
    assert.ok(outstanding.every((id) => !saved.has(id)));
  }
});

test('本机记录超出游戏笔宽时用 3 格续建，保留已施工格和有效的较小笔宽', async () => {
  const { win, store } = storage();
  const base = partGuide(terrace);
  const guide = arrange(base, 'efficient', 1);
  const progress = await progressFor(win, terrace.name, guide);
  progress.bind(guide);
  const row = rangeUnits(guide.steps[0])[0];
  progress.toggle(0, row);
  const [[key, data]] = store;
  for (const brush of [1, 2, 3, 4, 6, 9]) {
    store.set(key, JSON.stringify({ ...JSON.parse(data), brush }));
    const restored = await progressFor(win, terrace.name, base);
    assert.equal(restored.mode, 'efficient');
    assert.equal(restored.brush, Math.min(brush, 3));
    const current = arrange(base, restored.mode, restored.brush);
    restored.bind(current);
    assert.ok(restored.covered(row));
    const rest = restored.partial.get(0);
    assert.deepEqual(sort(rest.rects.flatMap((r) => drag(r.sweep))), sort(rest.cells));
    assert.ok(rest.units.every((id) => !row.includes(id)));
    assert.equal(rest.units.length, current.steps[0].units.length - row.length);
  }
});

test('切换和重开模式按操作共享进度，部分完成的直线重算且不重复升高', async () => {
  const { win, store } = storage();
  const g = partGuide(terrace),
    fast = arrange(g, 'efficient', 3),
    area = arrange(g, 'area');
  const progress = await progressFor(win, ['组件', terrace.name], g);
  progress.bind(g);
  progress.toggle(0);
  progress.toggle(g.steps.findIndex((s) => s.kind === 'plant'));
  progress.toggle(g.steps.findIndex((s) => s.kind === 'fall'));
  assert.ok(progress.persistent);
  const doneUnits = new Set([...progress.done].flatMap((n) => g.steps[n].units));
  assert.equal(store.size, 1);
  assert.doesNotMatch([...store][0].join(''), /梯田|植物|种植|整地/);
  for (const view of [area, fast]) {
    progress.bind(view);
    assert.ok(progress.partial.size > 0);
    const unfinished = view.steps.flatMap((s, i) =>
      progress.done.has(i) ? [] : (progress.partial.get(i) ?? s).units,
    );
    assert.equal(unfinished.length, g.totalUnits - doneUnits.size);
    assert.ok(unfinished.every((n) => !doneUnits.has(n)));
    for (const [n, left] of progress.partial) {
      if (left.rects[0].sweep)
        assert.deepEqual(sort(left.rects.flatMap((r) => drag(r.sweep))), sort(left.cells));
      assert.ok(left.units.length < view.steps[n].units.length);
      assert.equal(left.units.length, left.items?.length ?? left.cells.length);
    }
    progress.save();
  }
  const restored = await progressFor(win, ['组件', terrace.name], g);
  assert.equal(restored.mode, 'efficient');
  assert.equal(restored.brush, 3);
  restored.bind(fast);
  assert.deepEqual(restored.partial, progress.partial);
  const index = [...restored.partial.keys()][0];
  restored.toggle(index);
  assert.ok(restored.done.has(index));
  restored.toggle(index);
  assert.ok(!restored.done.has(index) && !restored.partial.has(index));
  const fresh = await progressFor(win, ['另一个蓝图'], g);
  fresh.bind(g);
  assert.equal(fresh.done.size + fresh.partial.size, 0);
  restored.reset();
  restored.bind(area);
  assert.equal(restored.done.size + restored.partial.size, 0);
});

test('水庭三种模式按支撑和水面顺序架桥、接坡，四个方向重放均无悬空', () => {
  for (let turn = 0; turn < 4; turn++) {
    const g = partGuide(transformPart(garden, turn));
    const tasks = operations(g);
    for (const mode of Object.keys(strategies)) {
      const view = arrange(g, mode);
      const crossings = view.steps.filter((s) => s.kind === 'structure');
      assert.equal(crossings.length, 12);
      assert.equal(crossings.filter((s) => s.title.includes('木桥')).length, 4);
      assert.equal(crossings.filter((s) => s.title.includes('木坡道')).length, 8);
      assert.deepEqual(operations(view), tasks);
      replay(view);
    }
  }
});

test('林湾岛两岸方案在 V2 原地形上依次建 6 座桥和 14 条坡道，三种模式均无悬空中间步骤', () => {
  const project = exampleProject(reference.shapes);
  for (const board of project.boards)
    for (const mode of ['learn', 'efficient', 'area']) {
      const g = boardGuide(project, board, reference, true, null, mode);
      assert.deepEqual(g.issues, []);
      assert.equal(g.count.bridges, 6);
      assert.equal(g.count.ramps, 14);
      for (const [n, step] of g.steps.entries()) {
        const frame = buildFrame(g, n + 1);
        assert.deepEqual(
          inspectPlan(g.island, frame, true),
          [],
          board.name + ' ' + mode + ' ' + step.title,
        );
      }
      assert.equal(buildFrame(g, g.steps.length).structures.length, 20);
    }
});
