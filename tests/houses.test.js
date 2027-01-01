import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cacheTable } from '../src/core/cache/read.js';
import { importTerrain } from '../src/core/terrain.js';
import {
  createProject,
  readPart,
  writePart,
  readProject,
  writeProject,
  planWithout,
} from '../src/core/project.js';
import { capturePart, globalItems, transformPart } from '../src/core/components.js';
import { createIsland, fresh, idx } from '../src/core/island.js';
import { createAgent } from '../src/core/agent.js';
import { inspectPlan } from '../src/core/rules.js';
import { itemFaces } from '../src/renderer/item-model.js';
import { gameFiles, neighborhoodGameFiles } from './fixtures/game.js';
import { matchResidences } from '../src/core/cache/residences.js';

function table(first, second = first) {
  return cacheTable(Object.values(gameFiles([first, second])));
}

test('相同的格心缺口能用原始三角形凹口区分南北和东西，穿过分块接缝也能闭合', () => {
  const south = table({ turn: 0 });
  const west = table({ turn: 1 });
  const north = table({ turn: 2 });
  const east = table({ turn: 3 });
  assert.equal(south.csv === north.csv, true);
  assert.equal(west.csv === east.csv, true);
  assert.deepEqual(south.houses, [{ x: 407.5, z: 220.5, turn: 0 }]);
  assert.deepEqual(west.houses, [{ x: 407.5, z: 220.5, turn: 1 }]);
  assert.deepEqual(north.houses, [{ x: 407.5, z: 220.5, turn: 2 }]);
  assert.deepEqual(east.houses, [{ x: 407.5, z: 220.5, turn: 3 }]);
});

test('两面须在同一位置出现，不用对称轮廓或相互矛盾的凹口猜朝向', () => {
  const plain = { turn: null };
  assert.deepEqual(table().houses, []);
  assert.deepEqual(table(plain).houses, []);
  assert.deepEqual(table({ turn: 0 }, null).houses, []);
  assert.deepEqual(table({ turn: 0 }, { turn: 2 }).houses, []);
  assert.deepEqual(table({ turn: 0 }, { turn: 0, x: 440 }).houses, []);
  assert.deepEqual(table({ turn: 2, x: 442 }, { turn: null, x: 442 }).houses, [
    { x: 442, z: 220.5, turn: 2 },
  ]);
});

test('排除中心可通行或两面无法一一对应的轮廓', () => {
  assert.deepEqual(table({ turn: 0, walkable: true }).houses, []);
  const left = { x: 403, z: 236, turn: 1 },
    right = { ...left, x: 403.25 };
  assert.deepEqual(matchResidences([left, right], [left]), []);
  assert.deepEqual(matchResidences([left], [left, right]), []);
});

test('按北到南、同排从西到东核对住宅，部分勾选不改变其他房屋的坐标', async () => {
  // Navigation centres in one row can differ slightly even on a straight street.
  const row = [
    { x: 406.5, z: 220.5, turn: 0 },
    { x: 414, z: 221.5, turn: 1 },
    { x: 422, z: 221, turn: 0 },
    { x: 406.5, z: 214, turn: 2 },
  ];
  assert.deepEqual(matchResidences(row, row.toReversed()), row);
  const { csv, houses } = cacheTable(Object.values(neighborhoodGameFiles()));
  const terrain = await importTerrain(csv);
  const all = createProject(terrain, '湖畔', 'import', houses).boards[0].plan.items;
  assert.deepEqual(all, [
    { id: 'house', x: 413, z: 234, w: 6, d: 5, turn: 0 },
    { id: 'house', x: 423, z: 234, w: 6, d: 5, turn: 0 },
    { id: 'house', x: 404.5, z: 220.5, w: 6, d: 5, turn: 1 },
    { id: 'house', x: 439, z: 219, w: 6, d: 5, turn: 3 },
  ]);
  const some = createProject(terrain, '半岛', 'import', houses.slice(1));
  assert.deepEqual(some.boards[0].plan.items, all.slice(1));
});

test('住宅按旋转后的实际宽深对齐半格，项目重开、隐藏和 Agent 共享同一组可编辑物品', async () => {
  const { csv, houses } = table({ turn: 1 });
  const terrain = await importTerrain(csv);
  const project = createProject(terrain, '湖畔', 'import', houses);
  const island = createIsland(terrain.shapes, terrain.sources);
  const expected = [{ id: 'house', x: 405.5, z: 218, w: 6, d: 5, turn: 1 }];
  assert.deepEqual(project.boards[0].plan.items, expected);
  const text = writeProject(project);
  assert.doesNotMatch(text, /Uid_|NVDB|\.nav|\.cache|OpenArea|vertices/);
  const saved = readProject(text);
  const [board] = saved.boards;
  assert.deepEqual(board.plan.items, expected);
  assert.deepEqual(inspectPlan(island, board.plan, true), []);
  const task = createAgent(island).context(
    { page: board.id, plan: board.plan, ref: true },
    'island',
  );
  assert.deepEqual(task.state.items, expected);
  const [step] = board.stack.steps;
  assert.notEqual(step.layer, board.stack.active);
  assert.deepEqual(planWithout(island, board, new Set([step.id]), true), fresh());
  assert.deepEqual(board.plan.items, expected);
  // The model's front door runs along Z for a west-facing house.
  const door = itemFaces(board.plan.items[0]).find((face) =>
    face.points.every(([, , height]) => height === 1.26),
  );
  assert.ok(door.points.every(([x, z]) => x < 406 && Math.abs(z - 221) < 0.55));
  assert.deepEqual(createProject(terrain, '空白', 'blank', houses).boards[0].plan.items, []);
  assert.deepEqual(createProject(terrain, '仅地形', 'import').boards[0].plan.items, []);
});

test('按最小支撑范围截取导入住宅，组件重开和旋转不丢失半格位置或门向', async () => {
  const { csv, houses } = table({ turn: 1 });
  const project = createProject(await importTerrain(csv), '街区', 'import', houses);
  const { plan } = project.boards[0];
  const box = { x: 406, z: 223, w: 5, d: 7 };
  assert.throws(() => capturePart(plan, { ...box, w: 4 }, '半栋'), /跨界/);
  const part = readPart(writePart(capturePart(plan, box, '西门')));
  assert.deepEqual(globalItems(part, box.x, box.z), plan.items);
  const rotated = transformPart(part, 1);
  assert.equal(rotated.items[0].turn, 2);
  assert.deepEqual(transformPart(rotated, 3), part);
});

test('导入时逐栋排除水域、地基高差、固定区、海岸和重叠，保留其他有效住宅', async () => {
  const terrain = await importTerrain(table().csv);
  const candidates = [
    { x: 407.5, z: 220.5, turn: 0 },
    { x: 408.5, z: 220.5, turn: 1 },
    { x: 412, z: 210, turn: 0 },
    { x: 401, z: 230, turn: 2 },
    { x: 441, z: 220, turn: 3 },
    { x: 441, z: 230, turn: 1 },
    { x: 443, z: 209, turn: 2 },
    { x: 480, z: 135, turn: 2 },
  ];
  terrain.shapes[3 * idx(439, 217) + 2] = 3;
  terrain.shapes[3 * idx(442, 230) + 1] = 3;
  const p = createProject(terrain, '双峰', 'import', candidates);
  assert.deepEqual(p.boards[0].plan.items, [
    { id: 'house', x: 405, z: 218.5, w: 6, d: 5, turn: 0 },
    { id: 'house', x: 440.5, z: 207, w: 6, d: 5, turn: 2 },
  ]);
  const noRoom = createProject(terrain, '仅地形', 'import', [candidates[2]]);
  assert.equal(noRoom.boards[0].stack.steps.length, 0);
  assert.equal(noRoom.boards[0].stack.layers.length, 1);
});
