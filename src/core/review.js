import { structureName } from './structures.js';
import { areaLoads, planObjects, byLoad, loadProblem, loadSummary } from './loads.js';
import { supportBounds } from './grid.js';
import { idx, W, N } from './island.js';
import { dimensions, floorKind, itemKey, itemPosition } from './construction.js';

// These locations call for an in-game preview. They are never passed to
// firstConflict: neither a coloured zone nor a furniture count is a structure.
function clusters(indices, code, message) {
  const sites = [];
  for (const first of indices) {
    const queue = [first];
    indices.delete(first);
    for (const i of queue) {
      for (const j of [i - W, i + W, i - 1, i + 1]) {
        if (
          Math.floor(i / N) !== Math.floor(j / N) ||
          Math.abs((i % W) - (j % W)) > 1 ||
          !indices.delete(j)
        )
          continue;
        queue.push(j);
      }
    }
    const i = queue[Math.floor(queue.length / 2)];
    sites.push({
      code,
      ...itemPosition(i),
      message: message(queue.length),
    });
  }
  return sites;
}

export function reviewSites(page, shapes, ref = true, loads = areaLoads(planObjects(page))) {
  const reference = ref && shapes;
  const bridges = new Set(),
    wetFloors = new Set(),
    uncertain = new Set();
  // V2 material 3 is only a candidate water surface. Report affected
  // footprints for inspection until the terrain is explicitly redrawn.
  const candidate = (i) =>
    reference && reference[3 * i + 1] === 3 && !page.h[i] && page.ground[i] !== 3;
  function checkFloor(i) {
    if (i % W === W - 1 || i >= N - W) return;
    const support = [i, i + 1, i + W, i + W + 1];
    if (support.some((j) => page.ground[j] === 3)) wetFloors.add(i);
    if (reference && support.some(candidate)) uncertain.add(i);
  }
  for (let i = 0; i < N; i++) {
    const kind = floorKind(page, i);
    if (kind === 10) bridges.add(i);
    if (kind === 1 || page.stamp[i]) checkFloor(i);
  }
  if (reference)
    for (const item of page.items) {
      const [w, d] = dimensions(item);
      for (let x = item.x; x < item.x + w; x++)
        for (let z = item.z; z < item.z + d; z++) {
          const [left, right, bottom, top] = supportBounds(
            x,
            z,
            Math.min(1, item.x + w - x),
            Math.min(1, item.z + d - z),
          );
          for (let a = left; a <= right; a++)
            for (let b = bottom; b <= top; b++)
              if (candidate(idx(a, b))) uncertain.add(itemKey({ x, z }));
        }
    }
  const sites = [
    ...page.structures.map((s) => {
      const [w, d] = dimensions(s);
      return {
        code: 'crossing',
        x: s.x + (w - 1) / 2,
        z: s.z + (d - 1) / 2,
        message:
          structureName(s) +
          ' · 请在游戏中试放，核对' +
          (s.kind === 'bridge' ? '两岸落点、跨度与通行净空。' : '上坡朝向、坡顶半格搭接和通行。'),
      };
    }),
    ...clusters(
      bridges,
      'crossing',
      () => '试放桥或坡道，检查跨度和朝向。桥两端要接等高干岸，坡顶要搭上高一层的干地半格。',
    ),
    ...clusters(
      wetFloors,
      'underlay',
      (n) => '河水遮住了 ' + n + ' 块路面或印花。试试先铺路再挖河，看路面能否保留。',
    ),
    ...clusters(
      uncertain,
      'reference',
      () => '原地形可能是水面。铺路或放置物品前，先确认这里已填平。',
    ),
  ];
  // The checks panel links to the busiest known region. Overloads are
  // already individual hard conflicts in inspectPlan.
  const areas = [...loads.values()];
  const peak = areas.sort(byLoad)[0];
  if (peak && !areas.some(loadProblem))
    sites.push({
      code: 'load',
      ...peak.focus,
      message:
        loadSummary(peak) +
        '，涉及 ' +
        peak.count +
        ' 件物品。请在游戏地图打开「显示区域负荷」复核。',
    });
  return sites;
}
