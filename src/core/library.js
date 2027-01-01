import { createIsland, fresh, idx } from './island.js';
import { definitions } from './construction.js';
import { habitatId, habitats } from './habitats/catalog.js';
import { blankPart, capturePart } from './components.js';
import { gardenProposal } from './garden.js';
import { createAgent } from './agent.js';

function park() {
  const p = fresh();
  const at = (u, v) => idx(360 + u, 278 - v);
  for (let u = 0; u < 13; u++)
    for (let v = 0; v < 9; v++) {
      const i = at(u, v);
      const path = u === 6 || v === 4 || (u >= 4 && u <= 8 && v >= 2 && v <= 6);
      p.ground[i] = path ? 1 : 4;
      if (path) p.paving[i] = path && u >= 4 && u <= 8 && v >= 2 && v <= 6 ? 2 : 3;
    }
  const add = (id, u, v, w = 1, d = 1, turn = 0) =>
    p.items.push({ id, x: 360 + u, z: 278 - v, w, d, turn });
  add('fountain', 5, 5, 3, 3);
  for (const x of [1, 10]) {
    for (const y of [2, 7]) add('tree', x, y, 2, 2);
    add('bench', x, 3, 2, 1);
    add('bench', x, 5, 2, 1, 2);
  }
  for (const x of [4, 8]) for (const y of [2, 6]) add('lamp', x, y);
  return capturePart(p, { x: 360, z: 278, w: 14, d: 10 }, '林间喷泉');
}

export function habitatPart(number) {
  const design = habitats.get(number);
  if (!design) throw Error('未知小栖地');
  const width = design.size + 1;
  const part = blankPart(design.name, width, width);
  part.habitat = number;
  part.sourceUrl =
    'https://github.com/devilr33f/CozyGameData/tree/d11802025537918d6ecacc4cb06a8514e355919a/BinOutput/Json/Blueprint/Preview';
  if (design.site === '临水')
    for (let i = width * design.size; i < width * width; i++) part.terrain[i * 3 + 2] = 1;
  part.items = design.layout.map(([code, x, y, turn, children]) => {
    const { id, w, d } = definitions.get(habitatId(code));
    const item = { id, x, y, w, d, turn };
    if (children) item.top = children.map(([n, x, y, turn]) => ({ id: habitatId(n), x, y, turn }));
    return item;
  });
  return part;
}

export function builtins(shapes) {
  const agent = createAgent(createIsland(shapes));
  const state = { page: 'main', plan: fresh(), ref: false };
  const scope = [361, 237, 44, 36];
  const { plan } = agent.check(state, gardenProposal(agent.context(state, scope).reply), scope);
  return [
    { ...capturePart(plan, { x: 361, z: 272, w: 45, d: 37 }, '蔷薇水庭'), author: 'MoBuild' },
    { ...park(), author: 'MoBuild' },
    ...Array.from(habitats.keys(), habitatPart),
  ];
}
