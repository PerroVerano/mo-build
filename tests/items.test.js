import { testItems } from './fixtures/items.js';
import { prepareItems, searchItems } from '../src/core/items.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createIsland, fresh, idx } from '../src/core/island.js';
import {
  definitions,
  validItems,
  itemKey,
  itemPosition,
  covers,
  dimensions,
} from '../src/core/construction.js';
import { terrain } from '../scripts/terrain.js';
import {
  createProject,
  readPart,
  writePart,
  readProject,
  writeProject,
  planWithout,
} from '../src/core/project.js';
import {
  capturePart,
  placePart,
  transformPart,
  removePart,
  detachPart,
} from '../src/core/components.js';
import { createAgent } from '../src/core/agent.js';
import { reviewSites } from '../src/core/review.js';
import { itemProblem } from '../src/core/rules.js';
import { appendStep, addLayer, toggleLock, assertEditable } from '../src/core/layers.js';
import { drawLayerHighlight, traceSteps } from '../src/renderer/layers/highlight.js';
import { createCanvas } from '@napi-rs/canvas';
import { itemFaces, addItemMesh } from '../src/renderer/item-model.js';

prepareItems(testItems())();

test('建筑按实体编号区分，住宅估算符号和有屋主的真实尺寸互不覆盖', () => {
  const home = definitions.get('game:35:80022');
  assert.ok(home, '应能按实体类型和编号找到云果的住房');
  assert.deepEqual(
    [home.name, home.owner, home.level, home.w, home.d],
    ['竹果丰年小屋', '云果', 2, 4, 5],
  );
  const player = definitions.get('game:35:80073');
  assert.deepEqual([player.w, player.d], [5, 5]);
  assert.equal(definitions.get('house').w, 6);
  assert.ok(!definitions.has('game:101:80022'));
  assert.equal(validItems([{ id: home.id, x: 380, z: 230, w: 4, d: 5, turn: 1 }], []), true);
  assert.equal(validItems([{ id: home.id, x: 380, z: 230, w: 5, d: 4, turn: 1 }], []), false);
});

test('数据库按屋主、名称、尺寸和精确编号查询，保留同名配置的独立平面', () => {
  const hits = searchItems('云果 4 x 5');
  assert.deepEqual(hits.map((a) => a.entityId).sort(), [80022, 80028]);
  assert.deepEqual(
    searchItems('施工 1＊0.5').map((a) => a.id),
    ['game:9:2353'],
  );
  assert.equal(
    searchItems('1×1').some((a) => a.d !== 1 || a.w !== 1),
    false,
  );
  assert.deepEqual(
    searchItems('#1516').map((a) => a.name),
    ['映央小圆桌'],
  );
  assert.equal(searchItems('game:9:1516')[0].name, '映央小圆桌');
  assert.equal(searchItems('151').length, 0);
  assert.deepEqual(
    searchItems('得闲茶几').map((a) => [a.entityId, a.planeId]),
    [
      [2286, 47],
      [152028, 7],
    ],
  );
  const table = searchItems('映央小圆桌')[0];
  assert.deepEqual([table.w, table.d], [1, 1]);
  const [top] = table.surfaces;
  assert.deepEqual([top.width, top.height, top.excluded.length], [6, 6, 12]);
  assert.ok(top.excluded.some(([x, y]) => x === 0 && y === 0));
  assert.equal(searchItems('查无此物').length, 0);
});

test('尺寸差异保留两份记录，特殊放置条件只供查询，不能由存档绕过', () => {
  const wheel = searchItems('1592')[0];
  assert.deepEqual([wheel.w, wheel.d, wheel.wiki, wheel.wikiMatch], [2, 3, '3×4', false]);
  for (const n of [80047, 80059, 80034, 80026, 140013, 2170, 1776, 1381, 152028]) {
    const spec = searchItems(String(n))[0];
    assert.ok(spec.restriction, spec.name);
    assert.equal(
      validItems([{ id: spec.id, x: 380, z: 230, w: spec.w, d: spec.d, turn: 0 }], []),
      false,
    );
  }
  assert.equal(searchItems('140013')[0].clientSize, true);
  assert.equal(searchItems('80039')[0].restriction, '');
  assert.equal(searchItems('1516')[0].restriction, '');
});

test('逐条核对唯一键、实体尺寸、占地冲突和所有附属平面的排除格', () => {
  const all = searchItems();
  const furniture = all.filter((a) => a.type !== 35 && !a.variantOf);
  assert.equal(new Set(all.map((a) => a.id)).size, all.length);
  assert.ok(furniture.length >= 975);
  assert.equal(new Set(furniture.map((a) => a.name)).size, furniture.length);
  assert.equal(furniture.filter((a) => a.wikiMatch).length, furniture.length - 5);
  assert.equal(all.filter((a) => a.variantOf).length, 6);
  assert.equal(all.filter((a) => a.type === 35).length, 35);
  for (const spec of all) {
    assert.ok(spec.name && spec.group);
    assert.deepEqual([spec.w * 2, spec.d * 2], spec.raw);
    for (const { width, height, excluded } of spec.surfaces || []) {
      assert.equal(new Set(excluded.map(String)).size, excluded.length);
      for (const [x, y] of excluded)
        assert.ok(x >= 0 && x < width && y >= 0 && y < height, spec.name);
    }
    const { id, w, d } = spec;
    for (let turn = 0; turn < 4; turn++) {
      const item = { id, w, d, x: 380, z: 230, turn };
      assert.equal(validItems([item], []), !spec.restriction, spec.name);
      assert.equal(validItems([item, { ...item }], []), false, spec.name);
    }
  }
});

const island = createIsland(terrain());
const fence = { id: 'game:9:2353', x: 379.5, z: 251, w: 1, d: 0.5, turn: 0 };
const box = { x: 380, z: 250, w: 1, d: 1 };

test('两条围栏能贴边放进单格组件，四向重开、覆盖、移走都不丢半格', () => {
  const plan = fresh();
  plan.items.push(fence, { ...fence, z: 250.5 });
  const part = readPart(writePart(capturePart(plan, box, '双围栏')));
  assert.deepEqual(
    part.items.map((a) => [a.x, a.y]),
    [
      [-0.5, -0.5],
      [-0.5, 0],
    ],
  );
  let turn = part;
  for (let i = 1; i <= 4; i++) turn = readPart(writePart(transformPart(turn, 1)));
  assert.deepEqual(turn, part);
  const doc = createProject(island);
  doc.library.push(part);
  const b = doc.boards[0];
  b.plan = placePart(island, plan, part, { ...box, turn: 1, cover: true }).plan;
  const saved = readProject(writeProject(doc), island.shapes).boards[0].plan;
  assert.deepEqual(
    detachPart(saved, 1).items.map((o) => [o.x, o.z, ...dimensions(o)]),
    [
      [380, 250.5, 0.5, 1],
      [379.5, 250.5, 0.5, 1],
    ],
  );
  assert.deepEqual(removePart(island, saved, 1, false), plan);
  const moved = placePart(island, saved, part, { x: 386, z: 250, move: 1 }).plan;
  assert.deepEqual(removePart(island, moved, 1, false), plan);
  assert.equal(moved.items.length, 4);
});

test('地图最北半行的物品锚点不借用相邻列、地形或其他半格的地址', () => {
  const keys = new Set();
  for (const x of [320.5, 321, 400, 513.5, 514])
    for (const z of [132.5, 133, 310, 310.5, 311]) {
      const key = itemKey({ x, z });
      assert.ok(!keys.has(key) && key >= 0);
      keys.add(key);
      assert.deepEqual(itemPosition(key), { x, z });
    }
  assert.equal(validItems([{ ...fence, z: 311 }], []), true);
  assert.equal(validItems([{ ...fence, z: 311.5 }], []), false);
});

test('锁定的半格围栏在组件顶边被原样覆盖也要拦截，图层轮廓只高亮半格', () => {
  const doc = createProject(island);
  const b = doc.boards[0];
  const plan = fresh();
  plan.items.push(fence);
  b.stack = addLayer(toggleLock(appendStep(b.stack, b.plan, plan, 'item', '施工围栏'), 1), '组件');
  b.plan = plan;
  const saved = readProject(writeProject(doc), island.shapes).boards[0];
  assert.deepEqual(planWithout(island, saved, new Set([1])).items, []);
  const part = capturePart(plan, box, '单格');
  const cover = placePart(island, plan, part, { ...box, cover: true }).plan;
  assert.throws(() => assertEditable(saved.stack, plan, cover), /锁定/);
  const context = createCanvas(80, 80).getContext('2d');
  drawLayerHighlight(context, traceSteps(saved, saved.stack.steps), (x, z) => [
    20 + (x - 380) * 40,
    20 + (251 - z) * 40,
  ]);
  const alpha = (x, y) => context.getImageData(x, y, 1, 1).data[3];
  assert.ok(alpha(40, 30) > 0);
  assert.equal(alpha(40, 10), 0);
  assert.equal(alpha(40, 50), 0);
});

test('跨选区精确保留实体尺寸，半格之外的疑似水面和动土不影响围栏', () => {
  const plan = fresh();
  plan.items.push(fence);
  const current = { page: 'main', plan, ref: false };
  const agent = createAgent(island);
  const scope = [380, 250, 4, 4];
  const task = agent.context(current, scope);
  assert.deepEqual(task.state.items, [fence]);
  // The Agent includes four extra rows of context beyond the selection.
  assert.equal(agent.context(current, [380, 255, 4, 4]).state.items, undefined);
  const patch = (z) =>
    agent.check(current, { ...task.reply, ops: [{ rect: [380, z, 1, 1], height: 1 }] }, scope);
  assert.throws(() => patch(250), /物品/);
  assert.equal(patch(251).plan.h[idx(380, 251)], 1);
  assert.ok(covers(fence, { world: [380.25, 250.75] }));
  assert.ok(!covers(fence, { world: [380.25, 250.5] }));
  const shapes = island.shapes.slice();
  shapes[3 * idx(380, 250) + 1] = 0;
  shapes[3 * idx(380, 251) + 1] = 3;
  const warnings = () => reviewSites(plan, shapes).filter((s) => s.code === 'reference');
  assert.equal(warnings().length, 0);
  shapes[3 * idx(380, 250) + 1] = 3;
  assert.equal(warnings().length, 1);
  plan.ground[idx(380, 251)] = 3;
  assert.equal(itemProblem(island, plan, false, fence), '');
  plan.ground[idx(380, 250)] = 3;
  assert.match(itemProblem(island, plan, false, fence), /河流/);
});

test('不同实体使用对应的规划图形，宽深跟随旋转，三维支撑不越过半格', () => {
  const seat = { id: 'game:9:2284', x: 380, z: 250, w: 1, d: 1, turn: 0 };
  const home = { ...seat, id: 'game:35:80022', w: 4, d: 5 };
  assert.deepEqual(itemFaces(home), itemFaces({ ...home, id: 'house' }));
  assert.deepEqual(itemFaces(seat), itemFaces({ ...seat, id: 'chair' }));
  assert.deepEqual(itemFaces(fence), itemFaces({ ...fence, id: 'fence' }));
  const footprint = new Set();
  const mesh = addItemMesh([fence], (x, z) => {
    footprint.add(x + '/' + z);
    return 0;
  });
  assert.ok(mesh.length && mesh.every(Number.isFinite));
  assert.deepEqual([...footprint], ['380/250']);
  for (const spec of definitions.values()) {
    if (!spec.entityId || spec.restriction) continue;
    for (let turn = 0; turn < 4; turn++) {
      const item = { ...spec, x: 0, z: 0, turn };
      const [w, d] = dimensions(item);
      for (const { points } of itemFaces(item))
        for (const [x, z, h] of points) {
          assert.ok(
            x >= -1e-6 && x <= w + 1e-6 && z >= -1e-6 && z <= d + 1e-6 && h >= 0,
            spec.name,
          );
        }
    }
  }
});
