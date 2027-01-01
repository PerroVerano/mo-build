import { createIsland, idx } from './island.js';
import { cellFields } from './construction.js';
import { capturePart, placePart } from './components.js';
import { builtins } from './library.js';
import { createProject } from './project.js';
import { town } from './town.js';
import { initialStack, addLayer, appendStep } from './layers.js';

// Both proposals keep the same southern neighbourhood and civic centre.
// The northern sites are ordinary editable instances, placed via the same
// validation path as the library, with space for the half-tile transitions.
export function exampleProject(shapes) {
  const island = createIsland(shapes);
  const project = createProject(island, '林湾岛');
  project.author = 'MoBuild';
  const [garden, park] = builtins(shapes);
  const base = town(island);
  const home = capturePart(base, { x: 355, z: 206, w: 11, d: 12 }, '花园小院');
  const farm = capturePart(base, { x: 426, z: 256, w: 20, d: 18 }, '三畦花田');
  const terrace = capturePart(base, { x: 452, z: 281, w: 33, d: 51 }, '山顶花园');
  for (const sample of [home, farm, terrace]) sample.author = project.author;
  project.library.push(home, farm);
  for (const key of cellFields) base[key].fill(0, 0, idx(321, 225));
  base.labels = base.labels.filter((v) => v.z <= 225);
  base.h.fill(0);

  function block(k, x, z, w, d, finish = 0) {
    for (let a = x; a < x + w; a++)
      for (let b = z; b < z + d; b++) {
        if (island.fixedAt(a, b)) continue;
        const i = idx(a, b);
        base.ground[i] = k;
        base.paving[i] = finish;
      }
  }
  // Two service lanes around the public lots meet at a tree-lined square.
  for (const x of [410, 435]) block(1, x, 225, 3, 12, 2);
  block(1, 410, 236, 25, 3, 2);
  block(2, 414, 241, 18, 12);
  block(1, 421, 239, 3, 18, 3);
  block(1, 421, 268, 3, 17, 3);
  for (const x of [415, 426]) for (const z of [242, 249]) block(5, x, z, 4, 3);
  for (const x of [414, 426]) block(7, x, 271, 5, 11);
  base.labels.push({ x: 422, z: 246, t: '林荫广场' });

  function layout(east) {
    let plan = base;
    let stack = initialStack(base, '南岸街区');
    function place(part, site) {
      const next = placePart(island, plan, part, site).plan;
      stack = appendStep(stack, plan, next, 'part', '放置' + part.name);
      plan = next;
    }
    stack = addLayer(stack, '蔷薇水庭');
    place(garden, east ? { x: 439, z: 282 } : { x: 360, z: 282 });
    stack = addLayer(stack, '山顶花园与喷泉');
    place(terrace, east ? { x: 365, z: 282 } : { x: 445, z: 282 });
    place(park, { x: 416, z: 266 });
    return { plan, stack };
  }
  project.boards = [
    { id: 'main', name: '西岸水庭', ...layout(false) },
    { id: 'plan-2', name: '东岸水庭', ...layout(true) },
  ];
  return project;
}
