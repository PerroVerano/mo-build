import { W, N, heightSource, createIsland } from '../island.js';
import { contains } from '../components.js';
import { itemPosition } from '../construction.js';
import { boundsOf, itemRect, supports } from './geometry.js';

const sides = [-W, -1, 1, W];
const four = [0, 1, W, W + 1];
const square = (i) => ({ ...itemPosition(i), w: 1, d: 1 });
export const waterBounds = (cells) => (cells.length ? boundsOf(cells.map(square)) : null);
const adjacent = (i, j) => j >= 0 && j < N && Math.abs((i % W) - (j % W)) <= 1;

// Project only explicit terrain targets onto the observed island. Land or
// water outside those edits remains part of the same physical catchment.
function projected(report, planned) {
  const { terrain, plan, cells } = report;
  const changes = new Set(),
    blocked = new Set();
  const shapes = planned ? terrain.shapes.slice() : terrain.shapes;
  if (planned) {
    for (const { i, target } of cells) {
      const j = 3 * i;
      if (shapes[j] !== 3) continue;
      if (shapes[j + 2] !== target.height || (shapes[j + 1] === 3) !== target.water) changes.add(i);
      shapes[j + 2] = target.height;
      if (target.water) shapes[j + 1] = 3;
      else if (shapes[j + 1] === 3) shapes[j + 1] = 0;
      if (plan.ridge[i] || plan.notch[i] || plan.cut[i]) blocked.add(i);
    }
    for (const item of [...plan.items, ...plan.structures])
      supports(itemRect(item), (i) => blocked.add(i));
  }
  const island = planned ? createIsland(shapes, terrain.sources) : terrain;
  if (planned) island.lots = terrain.lots;
  return { island, blocked, changes };
}

// Flood-fill the whole island first. A scope filters the list, it never
// adds artificial banks along a rectangle or splits a connected water body.
export function waterSurvey(report, markers = {}, planned = false) {
  const { waterScope, stale } = report;
  const { island, blocked, changes } = projected(report, planned);
  const { shapes, sources } = island;
  const water = (i) => shapes[3 * i] === 3 && shapes[3 * i + 1] === 3;
  const level = (i) => shapes[3 * i + 2];
  const known = (i) => sources?.[i] === heightSource.corner;
  const inside = (i) => {
    if (!waterScope) return true;
    const { x, z } = itemPosition(i);
    return contains(waterScope, x, z);
  };
  const pools = [],
    byIndex = new Map();
  const fishing = markers.Fishing && new Set(markers.Fishing);
  for (let i = 0; i < N; i++) {
    if (!water(i) || byIndex.has(i)) continue;
    const cells = [i],
      height = level(i);
    const pool = {
      id: pools.length + 1,
      cells,
      height,
      shore: 0,
      drops: 0,
      banks: [],
      candidates: [],
      upstream: [],
      downstream: [],
      pending: !!stale,
      fishing: fishing ? 0 : null,
    };
    pools.push(pool);
    byIndex.set(i, pool);
    for (const j of cells) {
      if (!known(j)) pool.pending = true;
      if (fishing?.has(j)) pool.fishing++;
      for (const d of sides) {
        const k = j + d;
        if (!adjacent(j, k) || byIndex.has(k) || !water(k) || level(k) !== height) continue;
        cells.push(k);
        byIndex.set(k, pool);
      }
    }
    pool.box = waterBounds(cells);
  }

  // A candidate dry bank needs at least one complete level 1×1 floor
  // footprint touching that corner. Character reach and fish spawning are
  // unknown, even for an unbroken group of these positions.
  function dry(i, height) {
    if (shapes[i * 3] !== 3 || !known(i) || level(i) !== height || water(i) || blocked.has(i))
      return false;
    const { x, z } = itemPosition(i);
    return !island.fixedAt(x, z);
  }
  function platform(i, height) {
    return four.some((d) => {
      const j = i - d;
      return adjacent(i, j) && j % W < W - 1 && four.every((delta) => dry(j + delta, height));
    });
  }
  for (const pool of pools) {
    const up = new Set(),
      down = new Set(),
      banks = new Set();
    for (const i of pool.cells) {
      let candidate = false;
      for (const d of sides) {
        const j = i + d;
        if (!adjacent(i, j)) {
          pool.pending = true;
          continue;
        }
        const other = byIndex.get(j);
        if (other === pool) continue;
        if (!known(j)) pool.pending = true;
        if (other) {
          (other.height > pool.height ? up : down).add(other.id);
        } else {
          if (shapes[3 * j] === 3) pool.shore++;
          if (known(j) && level(j) < pool.height) pool.drops++;
          if (known(i) && dry(j, pool.height) && platform(j, pool.height)) {
            banks.add(j);
            candidate = true;
          }
        }
      }
      if (candidate) pool.candidates.push(i);
    }
    pool.upstream = [...up];
    pool.downstream = [...down];
    pool.banks = [...banks];
  }
  const visible = pools.filter((pool) => pool.cells.some(inside));
  const historical = !!stale || !!changes.size || (planned && blocked.size > 0);
  return { pools, visible, byIndex, island, markers, planned, changes: changes.size, historical };
}

// Pair whole pools through overlapping coordinates, in both directions.
// A newly dug connector can be the only selected cell while both original
// pools are outside the selection. Pool numbers need not stay the same.
export function waterChanges(actual, planned) {
  const visited = new Set(),
    rows = [];
  for (const start of [...actual.visible, ...planned.visible]) {
    if (visited.has(start)) continue;
    const old = [],
      next = [],
      cells = new Set(),
      queue = [start];
    visited.add(start);
    for (const p of queue) {
      const was = actual.byIndex.get(p.cells[0]) === p;
      (was ? old : next).push(p);
      const opposite = was ? planned : actual;
      for (const i of p.cells) {
        cells.add(i);
        const other = opposite.byIndex.get(i);
        if (other && !visited.has(other)) {
          visited.add(other);
          queue.push(other);
        }
      }
    }
    const added = [],
      filled = [],
      levels = [],
      kept = [];
    for (const i of cells) {
      const a = actual.byIndex.get(i),
        b = planned.byIndex.get(i);
      if (!a) added.push(i);
      else if (!b) filled.push(i);
      else if (a.height !== b.height) levels.push(i);
      else kept.push(i);
    }
    const banksA = new Set(old.flatMap((p) => p.banks)),
      banksB = new Set(next.flatMap((p) => p.banks));
    const before = waterStats(old, banksA),
      after = waterStats(next, banksB);
    let kind;
    if (!old.length) kind = '新挖';
    else if (!next.length) kind = '填平';
    else if (old.length > 1 && next.length > 1) kind = '重新连通';
    else if (old.length > 1) kind = '合并';
    else if (next.length > 1) kind = '分开';
    else if (added.length || filled.length) kind = '范围变化';
    else if (levels.length) kind = '水位变化';
    else if (
      before.shore !== after.shore ||
      before.drops !== after.drops ||
      banksA.size !== banksB.size ||
      [...banksA].some((i) => !banksB.has(i))
    )
      kind = '岸边变化';
    else continue;
    rows.push({
      kind,
      before,
      after,
      added,
      filled,
      levels,
      cells: [...added, ...filled, ...levels, ...kept],
      pending: queue.some((p) => p.pending),
    });
  }
  return rows;
}
function waterStats(pools, banks) {
  const sum = (measure) => pools.reduce((n, p) => n + measure(p), 0);
  return {
    pools: pools.length,
    area: sum((p) => p.cells.length),
    banks: banks.size,
    shore: sum((p) => p.shore),
    drops: sum((p) => p.drops),
    heights: [...new Set(pools.map((p) => p.height))].sort((a, b) => a - b),
  };
}
