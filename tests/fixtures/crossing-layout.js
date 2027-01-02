import { terrainSnapshot } from '../../scripts/terrain.js';
import { createIsland, fresh } from '../../src/core/island.js';
import { createProject } from '../../src/core/project.js';
import { createAgent } from '../../src/core/agent.js';
import { appendStep, addLayer, newStack } from '../../src/core/layers.js';

// A reproducible display on the bundled terrain. These three neighbouring
// stairs are a manual comparison layout, not a claimed material inference.
export function crossingLayout() {
  const base = terrainSnapshot();
  const project = createProject(base, '广场与桥坡', 'import');
  project.settings.mode = 'items';
  let [board] = project.boards;
  board.name = '广场与河岸';
  const agent = createAgent(createIsland(base.shapes, base.sources));
  const place = (title, box, models, ground = []) => {
    const state = { page: board.id, plan: board.plan, ref: true, stack: board.stack };
    const task = agent.context(state, box);
    const { plan } = agent.check(
      state,
      { ...task.reply, title, ops: [...ground, ...models.map((structure) => ({ structure }))] },
      box,
    );
    board.stack = appendStep(board.stack, board.plan, plan, 'layout', title);
    board.plan = plan;
  };
  place(
    '中央广场南侧',
    [417, 201, 13, 7],
    [
      { kind: 'ramp', style: 'fluorite', x: 419, z: 203, w: 2, d: 3, turn: 0 },
      { kind: 'ramp', style: 'log', x: 422, z: 203, w: 1, d: 3, turn: 0 },
      { kind: 'ramp', style: 'grass', x: 425, z: 203, w: 2, d: 3, turn: 0 },
    ],
  );
  board.stack = addLayer(board.stack, '河岸');
  place(
    '两处简木板桥和一处石拱桥',
    [447, 214, 18, 20],
    [
      { kind: 'bridge', style: 'log', x: 449, z: 216, w: 1, d: 6, turn: 1 },
      { kind: 'bridge', style: 'log', x: 450, z: 230, w: 1, d: 4, turn: 1 },
      { kind: 'bridge', style: 'stone', x: 458, z: 230, w: 1, d: 4, turn: 1 },
    ],
  );
  // A dry ditch with two independent bridges. Keep the foundations and
  // approach explicit so turning the reference terrain off is safe.
  board = { id: 'plan-2', name: '干沟双桥', plan: fresh(), stack: newStack('土台与坡道') };
  project.boards.push(board);
  const box = [381, 251, 19, 12];
  place(
    '垫高两岸，接上台阶和木坡道',
    box,
    [
      { kind: 'ramp', style: 'stone', x: 384, z: 253, w: 2, d: 3, turn: 0 },
      { kind: 'ramp', style: 'wood', x: 395, z: 253, w: 2, d: 3, turn: 0 },
    ],
    [
      { rect: box, height: 2 },
      { rect: [381, 255, 7, 7], height: 3 },
      { rect: [393, 255, 7, 7], height: 3 },
      ...[
        [384, 256, 2, 4],
        [395, 256, 2, 4],
        [384, 258, 3, 2],
        [393, 258, 4, 2],
        [384, 252, 2, 1],
        [395, 252, 2, 1],
      ].map((rect) => ({ rect, ground: 'road' })),
    ],
  );
  for (const [z, style, name] of [
    [258, 'log', '简木板桥'],
    [259, 'stone', '石拱桥'],
  ]) {
    board.stack = addLayer(board.stack, name);
    place('跨干沟架设' + name, box, [{ kind: 'bridge', style, x: 387, z, w: 1, d: 6, turn: 1 }]);
  }
  // Rebuild the four-bridge comparison from the public V2 terrain only.
  // Level the east bank separately; the old river has a two-cell inlet.
  board = { id: 'plan-3', name: '友邻中心东河', plan: fresh(), stack: newStack('东岸') };
  project.boards.push(board);
  const east = [446, 207, 13, 15];
  place(
    '填平东岸缺口',
    east,
    [],
    [
      { rect: [455, 212, 1, 2], height: 1 },
      { rect: [455, 219, 1, 1], height: 1 },
    ],
  );
  for (const [z, name] of [
    [217.5, '庭院柚木桥'],
    [214, '简木板桥'],
    [211, '并排北桥'],
    [210, '并排南桥'],
  ]) {
    board.stack = addLayer(board.stack, name);
    const wide = z === 217.5;
    place(name, east, [
      { kind: 'bridge', style: wide ? 'teak' : 'log', x: 449, z, w: wide ? 2 : 1, d: 6, turn: 1 },
    ]);
  }
  return project;
}
