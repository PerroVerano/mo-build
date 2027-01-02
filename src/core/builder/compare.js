import { heightMarker, heightSource, W, N } from '../island.js';
import { floorKind, heightAt, itemPosition, dimensions } from '../construction.js';
import { contains } from '../components.js';
import { floorFits, supportBounds } from '../grid.js';
import { checkIslandRange } from '../import/compare.js';
import { nearShore, onLand } from '../rules.js';
import { boundsOf } from './geometry.js';

// File times are a warning signal, never evidence that a cell was built.
// A ZIP may have been recompressed or copied long after the game saved it.
export function surveyTime(timing, last, now) {
  const { terrain, nav } = timing ?? {};
  const time = terrain ?? nav;
  if (!time) return { stale: false, warning: '无法确认缓存时间，请核实这是游戏保存后的最新数据。' };
  if (last && time < last)
    return { time, stale: true, warning: '这份缓存早于上次核对，可能已过期。请重新选择最新文件。' };
  if (terrain && nav - terrain > 60000)
    return {
      time,
      stale: true,
      warning: '场景角点比寻路文件早超过 1 分钟，可能尚未更新。请保存并退出建设模式后重读。',
    };
  const warning = now - time > 86400000 ? '文件距今超过 24 小时，请确认之后没有改建。' : '';
  return { time, warning, stale: false };
}

function difference(target, actual) {
  if (target.water !== actual.water) return target.water ? 'missingWater' : 'extraWater';
  if (target.height === actual.height) return 'matched';
  if (target.water) return 'waterLevel';
  return target.height > actual.height ? 'low' : 'high';
}

// Group only connected cells with the same observation and goal. A bounding
// box is for framing the view, never a prescription to edit every cell in it.
export function terrainGroups(cells) {
  const remaining = new Map(cells.map((c) => [c.i, c]));
  const groups = [];
  for (const start of cells) {
    if (!remaining.delete(start.i)) continue;
    const group = [start];
    for (const { i } of group) {
      for (const j of [i - 1, i + 1, i - W, i + W]) {
        const next = remaining.get(j);
        if (
          !next ||
          Math.abs((i % W) - (j % W)) > 1 ||
          next.kind !== start.kind ||
          next.target.height !== start.target.height ||
          next.target.water !== start.target.water ||
          heightMarker(next.target.source) !== heightMarker(start.target.source) ||
          heightMarker(next.actual?.source) !== heightMarker(start.actual?.source) ||
          next.actual?.height !== start.actual?.height ||
          next.actual?.water !== start.actual?.water
        )
          continue;
        remaining.delete(j);
        group.push(next);
      }
    }
    groups.push({ cells: group, box: boundsOf(group.map(({ x, z }) => ({ x, z, w: 1, d: 1 }))) });
  }
  return groups;
}

// A board guide owns an immutable design. A placed part also carries the
// neighbouring heights, solely to check foundations and waterfall landings.
export function compareTerrain(guide, terrain, { selection, previous, stale = false } = {}) {
  const { island, plan, box, ref } = guide;
  const overlap = checkIslandRange(island, terrain);
  const inside = (x, z) =>
    (!box || contains(box, x, z)) &&
    (!selection || contains(selection, x, z)) &&
    onLand(island, x, z);
  const counts = { matched: 0, different: 0, pending: 0, aligned: 0, rework: 0 };
  const manual = { roads: 0, items: 0, structures: 0, trims: 0 };
  function inScope(item) {
    const [left, right, bottom, top] = supportBounds(item.x, item.z, ...dimensions(item));
    for (let x = left; x <= right; x++)
      for (let z = bottom; z <= top; z++) if (!inside(x, z)) return false;
    return true;
  }
  for (const item of plan.items) if (inScope(item)) manual.items += 1 + (item.top?.length || 0);
  for (const structure of plan.structures) if (inScope(structure)) manual.structures++;
  const cells = [],
    byIndex = new Map();
  const prior =
    previous?.plan === plan && previous.island === island && previous.ref === ref
      ? previous.byIndex
      : null;
  for (let i = 0; i < N; i++) {
    const water = plan.ground[i] === 3;
    const goal = plan.h[i] || water || plan.ridge[i] || plan.notch[i];
    const road = floorKind(plan, i) === 1 || plan.stamp[i];
    if (!goal && !road) continue;
    const { x, z } = itemPosition(i);
    if (!inside(x, z)) continue;
    if (road && floorFits(x, z, inside)) {
      manual.roads++;
      if (water ? plan.coveredRoad[i] > 1 : plan.cut[i]) manual.trims++;
    }
    const j = i * 3;
    if (!goal || island.shapes[j] !== 3 || nearShore(island.shapes, i)) continue;
    if (plan.ridge[i] || plan.notch[i] || (water && plan.cut[i])) manual.trims++;
    const target = { height: heightAt(plan, island.shapes, ref, i), water };
    if (ref && !plan.h[i]) target.source = island.sources?.[i] || heightSource.uncovered;
    const actual =
      terrain.shapes[j] === 3 && terrain.sources?.[i]
        ? {
            height: terrain.shapes[j + 2],
            water: terrain.shapes[j + 1] === 3,
            source: terrain.sources[i],
          }
        : null;
    const kind =
      !stale && !heightMarker(target.source) && actual?.source === heightSource.corner
        ? difference(target, actual)
        : 'pending';
    const cell = { i, x, z, kind, target, actual };
    const old = prior?.get(i);
    if (
      old &&
      old.target.height === target.height &&
      old.target.water === water &&
      old.kind !== 'pending' &&
      kind !== 'pending' &&
      old.kind !== kind
    ) {
      if (old.kind === 'matched') cell.change = 'rework';
      if (kind === 'matched') cell.change = 'aligned';
      if (cell.change) counts[cell.change]++;
    }
    counts[kind === 'matched' || kind === 'pending' ? kind : 'different']++;
    cells.push(cell);
    byIndex.set(i, cell);
  }
  return {
    cells,
    counts,
    terrain,
    selection,
    waterScope: selection ?? (guide.instance ? box : null),
    stale,
    manual,
    overlap,
    groups: terrainGroups(cells),
    byIndex,
    plan,
    island,
    ref,
  };
}
