import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { terrain } from '../scripts/terrain.js';
import {
  areaSize,
  areaLoads,
  changeProblem,
  confirmedLoad,
  itemLoad,
  loadLimit,
  loadProblem,
  loadSummary,
  projectLoads,
  regionAt,
  regionContents,
  regions,
  selectionLoad,
  shares,
  showLoad,
} from '../src/core/loads.js';
import { definitions, dimensions } from '../src/core/construction.js';
import { habitatSymbols } from '../src/core/habitats/catalog.js';
import { createIsland, civicFloors, fresh, idx } from '../src/core/island.js';
import {
  createProject,
  planWithout,
  readPart,
  readProject,
  writePart,
  writeProject,
} from '../src/core/project.js';
import { capturePart, placePart, removePart } from '../src/core/components.js';
import { firstConflict, inspectPlan } from '../src/core/rules.js';
import { reviewSites } from '../src/core/review.js';
import { createAgent } from '../src/core/agent.js';
import { editFurniture } from '../src/core/furniture.js';
import { appendStep, initialStack } from '../src/core/layers.js';
import { testItems } from './fixtures/items.js';
import { prepareItems, gameItems } from '../src/core/items.js';

const shapes = terrain(),
  island = createIsland(shapes);
prepareItems(testItems())();
function piece(id, x, z, turn = 0) {
  const { w, d } = definitions.get(id);
  return { id, x, z, w, d, turn };
}
const flowers = (n) =>
  Array.from({ length: n }, (_, i) => piece('flower', 368 + (i % 16), 256 + Math.floor(i / 16)));
const board = (items) => {
  const p = createProject(island).boards[0];
  p.plan.items = items;
  p.stack = initialStack(p.plan, '测试布置');
  return p;
};
const scan = (items) => inspectPlan(island, { ...fresh(), items }, false);
const tea = { id: 'hab:1550', x: 3, y: 3, turn: 0 };

test('负荷区 · 13 列 12 行使用地板格，边线两侧半格各自归区，友邻中心对齐参考网格', () => {
  assert.equal(regions.length, 156);
  assert.equal(areaSize, 16);
  assert.equal(loadLimit, 10000);
  assert.equal(regionAt(320, 319).id, 'A1');
  assert.equal(regionAt(527.5, 128).id, 'L13');
  for (const area of regions) {
    for (const dx of [0, 0.5, 15, 15.5])
      for (const dz of [0, 0.5, 15, 15.5]) {
        assert.equal(regionAt(area.x + dx, area.z + dz), area);
        const part = shares({ x: area.x + dx, z: area.z + dz, w: 0.5, d: 0.5, turn: 0 });
        assert.equal(part.length, 1);
        assert.equal(part[0].area, area);
        assert.equal(part[0].fraction, 1);
      }
  }
  for (const [x, z] of [
    [319.5, 319],
    [320, 320],
    [528, 128],
    [320, 127.5],
  ])
    assert.equal(regionAt(x, z), undefined);
  const [x, z] = civicFloors[0];
  assert.deepEqual([x - regions[0].x, regions[0].z + 15 - (z + 26)], [94, 87]);
  assert.equal(regionAt(x, z + 26).id, 'F6');
});

test('负荷表 · 只给有出处的物品赋值，家具、建筑、植株和小栖地均可离线复算', () => {
  assert.equal(habitatSymbols.length, 159);
  assert.ok(habitatSymbols.every((r) => Number.isInteger(r.loadValue) && r.loadValue >= 0));
  assert.ok(gameItems.filter((r) => !r.restriction).every((r) => Number.isInteger(r.loadValue)));
  for (const [id, expected] of [
    ['game:9:1550', 150],
    ['game:9:1515', 100],
    ['game:35:80022', 600],
    ['hab:50165', 200],
    ['hab:50193', 375],
    ['hab:50295', 400],
    ['flower', 75],
    ['bush', 75],
  ])
    assert.equal(itemLoad({ id }).value, expected);
  const unknown = piece('house', 369, 257);
  const area = areaLoads([unknown, ...flowers(1)]).get('D4');
  assert.equal(area.unknown, 1);
  assert.equal(area.value, 75);
  assert.match(loadSummary(area), /已知 75.*1 件未计/);
  assert.match(selectionLoad([unknown]), /未计/);
  assert.match(loadSummary(areaLoads([unknown]).get('D4')), /待核对/);
  const p = fresh();
  p.ground[idx(370, 258)] = 6;
  p.labels.push({ x: 380, z: 263, t: '花田' });
  assert.equal(areaLoads(p.items).size, 0);
  assert.equal(areaLoads([{ id: 'flower', w: 1, d: 1, turn: 0 }]).size, 0);
});

test('跨区分摊 · 分别比较半格栅格暴力计数和矩形交集，旋转不丢负荷', () => {
  for (const w of [0.5, 1, 1.5, 3, 6, 16, 32])
    for (const d of [0.5, 1, 2.5, 7, 32]) {
      for (const turn of [0, 1, 2, 3]) {
        const item = { x: 383.5, z: 255.5, w, d, turn };
        const [width, depth] = dimensions(item),
          units = {};
        for (let x = 0; x < 2 * width; x++)
          for (let z = 0; z < 2 * depth; z++) {
            const key = regionAt(item.x + x / 2, item.z + z / 2).id;
            units[key] = (units[key] ?? 0) + 1;
          }
        const ratios = shares(item);
        assert.equal(ratios.length, Object.keys(units).length);
        for (const { area, fraction } of ratios)
          assert.equal(fraction, units[area.id] / (w * d * 4));
        assert.ok(Math.abs(ratios.reduce((v, p) => v + p.fraction, 0) - 1) < 1e-12);
      }
    }
  const four = areaLoads([piece('flower', 383.5, 255.5)]);
  for (const id of ['D4', 'D5', 'E4', 'E5']) assert.equal(four.get(id).value, 18.75);
  assert.equal(showLoad(100 / 3), '33.33');
});

test('区域上限 · 133 朵花 9975，134 朵超 50，50 株番茄恰好 10000', () => {
  const plants = flowers(133);
  assert.equal(areaLoads(plants).get('D4').value, 9975);
  assert.deepEqual(scan(plants), []);
  assert.match(scan(flowers(134))[0].message, /D4.*10050.*超出 50/);
  const fifty = flowers(50).map((i) => ({ ...i, id: 'hab:50165' }));
  assert.equal(areaLoads(fifty).get('D4').value, 10000);
  assert.deepEqual(scan(fifty), []);
  const other = fifty.map((i) => ({ ...i, x: i.x + 16 }));
  assert.deepEqual(scan(fifty.concat(other)), []);
  const info = reviewSites({ ...fresh(), items: fifty.concat(other) }, shapes, false);
  assert.match(info.at(-1).message, /D4.*10000.*50 件物品/);
});

test('施工检查 · 按实际负荷找最高区，多个超限区逐一列出并可单独修复', () => {
  const tomato = piece('hab:50165', 386, 260);
  const items = [...flowers(2), tomato];
  const review = (list) =>
    reviewSites({ ...fresh(), items: list }, shapes, false).filter((s) => s.code === 'load');
  assert.match(review(items)[0].message, /D5.*200.*1 件物品/);
  const both = [...flowers(134), ...flowers(135).map((o) => ({ ...o, x: o.x + 16 }))];
  assert.deepEqual(
    scan(both).map((s) => s.key),
    ['load/D4', 'load/D5'],
  );
  assert.deepEqual(review(both), []);
  const fewer = both.slice(0, -1);
  assert.equal(firstConflict(scan(both), scan(fewer)), undefined);
  const shifted = [...flowers(135), ...flowers(134).map((o) => ({ ...o, x: o.x + 16 }))];
  assert.equal(firstConflict(scan(both), scan(shifted)).key, 'load/D4');
});

test('台面 · 落地与台面转移按净变化，跨区承载面上的摆件只作分摊估计', () => {
  const host = piece('hab:1515', 378, 268),
    teapot = piece('hab:1550', 389, 262);
  const filled = { ...host, top: [tea] };
  const current = areaLoads([host, teapot]);
  const moved = projectLoads(current, [host, teapot], [filled]);
  assert.deepEqual(
    moved.map((a) => [a.id, a.value, a.count]),
    [
      ['D4', 250, 2],
      ['D5', 0, 0],
    ],
  );
  assert.equal(current.get('D4').value, 100);
  assert.equal(itemLoad(filled).onTop, 150);
  const split = { ...filled, x: 383 };
  const areas = areaLoads([...flowers(132), split]);
  assert.equal(areas.get('D4').value, 10025);
  assert.equal(areas.get('D4').estimated, 75);
  assert.equal(confirmedLoad(areas.get('D4')), 9950);
  assert.equal(loadProblem(areas.get('D4')), '');
  assert.match(loadSummary(areas.get('D5')), /估算/);
  const rows = regionContents([...flowers(132), split], 'D4');
  assert.equal(
    rows.reduce((sum, row) => sum + row.value, 0),
    areas.get('D4').value,
  );
  assert.deepEqual(
    rows.find((r) => r.onTop),
    { name: '橘子茶壶组', onTop: true, split: true, count: 1, unit: 150, value: 75 },
  );
  assert.match(
    changeProblem(projectLoads(areaLoads([...flowers(132), host]), [host], [filled])),
    /超出 150/,
  );
});

test('批量预览与提交 · 跨区复制整组超限不改底稿，移动先扣原位，已有超限可减负', () => {
  const other = [piece('flower', 385, 265), piece('flower', 386, 265)];
  const before = board([...flowers(132), ...other]);
  for (const previewOnly of [true, false]) {
    const copy = editFurniture(island, before, [132, 133], 'copy', { dx: -16, dz: 0, previewOnly });
    assert.match(copy.problem, /D4.*超出 50/);
    assert.equal(copy.items, undefined);
    assert.equal(before.plan.items.length, 134);
  }
  const move = editFurniture(island, before, [132, 133], 'move', { dx: -16, dz: -16 });
  assert.equal(areaLoads(move.items).get('E4').value, 150);
  assert.equal(areaLoads(move.items).has('D5'), false);
  const overloaded = board(flowers(136));
  const previous = scan(overloaded.plan.items);
  const reduce = editFurniture(island, overloaded, [0], 'move', { dx: 16, dz: 0 });
  assert.equal(firstConflict(previous, scan(reduce.items)), undefined);
  const unchanged = editFurniture(island, overloaded, [0], 'move', { dx: 5, dz: 12 });
  assert.equal(firstConflict(previous, scan(unchanged.items)), undefined);
  assert.match(editFurniture(island, overloaded, [0], 'copy', { dx: 5, dz: 12 }).problem, /超出/);
  assert.ok(firstConflict(previous, scan(flowers(137))));
});

test('组件 · 旋转放置按落地位置计费，拒绝跨区超限，移除恢复区内额度', () => {
  const source = fresh();
  source.items.push(piece('flower', 376, 246));
  const part = readPart(writePart(capturePart(source, { x: 375, z: 247, w: 4, d: 4 }, '单株')));
  const p = { ...fresh(), items: flowers(133) };
  assert.throws(() => placePart(island, p, part, { x: 375, z: 270, turn: 1 }), /D4.*超出/);
  assert.equal(p.items.length, 133);
  const next = placePart(island, p, part, { x: 390, z: 270, turn: 1 });
  assert.equal(areaLoads(next.plan.items).get('D5').value, 75);
  const cleared = removePart(island, next.plan, next.instance.id, false);
  assert.deepEqual(areaLoads(cleared.items), areaLoads(p.items));
});

test('示例项目 · 负荷不写回存档，重开、图层隐藏和同项目蓝图可独立还原', () => {
  const source = readFileSync(new URL('../examples/区域负荷.mobuild', import.meta.url), 'utf8');
  const p = readProject(source, shapes);
  const b = p.boards[0];
  assert.deepEqual(scan(b.plan.items), []);
  const totals = areaLoads(b.plan.items);
  assert.deepEqual(
    [...totals.values()].map((a) => [a.id, a.value]),
    [
      ['D4', 9975],
      ['D5', 10000],
      ['E4', 7975],
      ['E5', 3750],
    ],
  );
  const hidden = planWithout(island, b, new Set([b.stack.steps[0].id]));
  assert.equal(areaLoads(hidden.items).has('D4'), false);
  const saved = writeProject(p);
  assert.doesNotMatch(saved, /loadValue|areaLoad|estimated/);
  assert.deepEqual(areaLoads(readProject(saved, shapes).boards[0].plan.items), totals);
});

test('图层 · 可重开已超限蓝图，隐藏减负步骤会恢复超限时拒绝并保留底稿', () => {
  const p = createProject(island);
  p.boards[0] = board(flowers(134));
  const restored = readProject(writeProject(p), shapes).boards[0];
  assert.match(scan(restored.plan.items)[0].message, /D4.*超出 50/);
  const after = { ...restored.plan, items: restored.plan.items.slice(0, -1) };
  restored.stack = appendStep(restored.stack, restored.plan, after, 'item', '收回一株花');
  restored.plan = after;
  const snapshot = structuredClone(restored);
  const undoStep = new Set([restored.stack.steps.at(-1).id]);
  assert.throws(() => planWithout(island, restored, undoStep), /D4.*超出 50/);
  assert.deepEqual(restored, snapshot);
  assert.equal(
    planWithout(island, restored, new Set(restored.stack.steps.map((s) => s.id))).items.length,
    0,
  );
});

test('Agent · 局部任务读取完整区块负荷，选区外不泄露物品明细，不受相邻区影响', () => {
  const agent = createAgent(island);
  const p = fresh(),
    state = { plan: p, ref: false, page: 'main' };
  const task = () => agent.context(state, [369, 259, 1, 1]);
  const empty = task();
  p.items.push(piece('flower', 381, 268));
  const filled = task();
  assert.equal(filled.state.items, undefined);
  assert.equal(filled.state.areaLoad.regions.length, 1);
  assert.equal(filled.state.areaLoad.regions[0].value, 75);
  assert.notEqual(filled.reply.base, empty.reply.base);
  p.items.push(piece('flower', 400, 260));
  assert.equal(task().reply.base, filled.reply.base);
});
