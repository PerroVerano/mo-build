import { W, idx } from '../island.js';
import { isPlant } from '../rules.js';
import { areaSchedule, districts } from './areas.js';
import { boundsOf, cellsIn, itemRect, runs } from './geometry.js';
import { cellStep, fallStep, objectStep, structureStep } from './instructions.js';
import { cost, itemRoute, shortRoute } from './route.js';
import { canSweep, sweeps } from './sweeps.js';

export const strategies = {
  learn: { name: '易学', hint: '逐层建造，按相同轮廓对照，挖完一处就核对瀑布。' },
  efficient: {
    name: '高效',
    hint: '按编号操作，减少折返和换料。使用游戏中的 1×1、2×2、3×3 方形笔刷。',
  },
  area: { name: '分区', hint: '按区域编号施工，跨区的水池和地板等邻区地基就绪再做。' },
};
const checks = ['wet', 'estimate', 'underlay'];
const order = [
  ...checks,
  'fill',
  'lower',
  'raise',
  'ridge',
  'notch',
  'zone',
  'road',
  'roadCut',
  'stamp',
  'water',
  'cut',
];

function groupBy(values, keyOf) {
  const groups = new Map();
  for (const value of values) {
    const key = keyOf(value);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(value);
  }
  return groups;
}

function* patches(cells) {
  const rest = new Set(cells);
  for (const i of rest) {
    const pool = [i];
    rest.delete(i);
    for (const j of pool)
      for (const k of [j - 1, j + 1, j - W, j + W])
        if (Math.abs((j % W) - (k % W)) <= 1 && rest.delete(k)) pool.push(k);
    yield pool.sort((a, b) => a - b);
  }
}

function* sections(cells) {
  let batch = [],
    row,
    n = 0;
  for (const i of cells) {
    const next = Math.floor(i / W);
    if (batch.length && next !== row && (batch.length >= 420 || n >= 16 || next - row > 6)) {
      yield batch;
      batch = [];
      n = 0;
    }
    if (i !== batch.at(-1) + 1 || row !== next) n++;
    row = next;
    batch.push(i);
  }
  if (batch.length) yield batch;
}

// Break at natural changes of brush width. Avoid both the first few
// one-cell passes getting lost beside a large fill and a lone last pass
// caused by slicing everything into fixed batches of eight.
function* pages(lines) {
  const best = [{ cost: 0 }];
  for (let end = 1; end <= lines.length; end++) {
    let change = 0;
    for (let start = end - 1; start >= Math.max(0, end - 8); start--) {
      if (start < end - 1)
        change += Math.abs(lines[start + 1].sweep.width - lines[start].sweep.width);
      const count = end - start;
      const cost = best[start].cost + 8 + (count - 5) ** 2 / 4 + change;
      if (!best[end] || cost < best[end].cost) best[end] = { cost, start };
    }
  }
  const stops = [];
  for (let end = lines.length; end > 0; end = best[end].start) stops.push(end);
  let from = 0;
  for (const to of stops.reverse()) {
    yield lines.slice(from, to);
    from = to;
  }
}

function* batches(kind, value, cells, mode, brush) {
  if (mode === 'efficient' && canSweep(kind)) {
    for (const rects of pages(sweeps(cells, brush))) {
      yield cellStep(kind, value, cellsIn(rects), rects);
    }
    return;
  }
  // Show separate walls and terraces whole. A speckled design still
  // needs manageable row groups rather than thousands of singleton steps.
  if (mode === 'learn' && ['raise', 'lower', 'road'].includes(kind)) {
    const groups = [...patches(cells)];
    if (groups.length <= 32 && groups.some((a) => a.length >= 3)) {
      for (const part of groups)
        for (const batch of sections(part)) yield cellStep(kind, value, batch);
      return;
    }
  }
  const compact = mode === 'area' && !checks.includes(kind) && runs(cells).length <= 16;
  for (const batch of kind === 'zone' || compact ? [cells] : sections(cells))
    yield cellStep(kind, value, batch);
}

function material({ id, name, w, d, turn, top }) {
  return JSON.stringify([id, name, w, d, turn, top]);
}

function* placements(items, mode) {
  const groups = [...groupBy(items, material).values()];
  const path = mode === 'learn' ? groups.flat() : itemRoute(groups);
  const limit = mode === 'learn' ? 8 : 16;
  for (let i = 0; i < path.length;) {
    const batch = [path[i++]];
    const key = material(batch[0]);
    while (i < path.length && batch.length < limit && material(path[i]) === key)
      batch.push(path[i++]);
    yield objectStep(batch);
  }
}

// Compare actual occupied squares, not just width and depth. A short
// waterfall and a longer one never share a template after rotation.
function repetitions(steps, box) {
  if (!box) return;
  const origin = idx(box.x, box.z);
  const seen = new Map();
  for (const [index, step] of steps.entries()) {
    if (!['raise', 'lower', 'water', 'road'].includes(step.kind) || step.cells.length < 3) continue;
    // Relative to the work's centre. Use the physical location to break
    // ties, e.g. a west pool is a left turn from its northern counterpart.
    const offset = step.floor ? 1 : 0.5;
    const source = step.cells.map((i) => [
      (i % W) - (origin % W) + offset - box.w / 2,
      Math.floor(i / W) - Math.floor(origin / W) + offset - box.d / 2,
    ]);
    let points = source;
    for (let turn = 0; turn < 6; turn++) {
      if (turn === 4) points = source.map(([a, b]) => [-a, b]);
      if (turn === 5) points = source.map(([a, b]) => [a, -b]);
      let x = Infinity,
        y = Infinity;
      for (const [a, b] of points) {
        x = Math.min(x, a);
        y = Math.min(y, b);
      }
      const shape = points.map(([a, b]) => (b - y) * W + a - x).sort((a, b) => a - b);
      const key = step.kind + '/' + step.value + '/' + shape;
      if (turn === 0 && seen.has(key)) {
        const { number, poses } = seen.get(key);
        const pose = poses.find((p) => p.x === x && p.y === y) ?? poses[0];
        step.repeat =
          pose.turn < 4
            ? { number, turn: pose.turn }
            : { number, mirror: pose.turn === 4 ? '左右' : '上下' };
        break;
      }
      if (!seen.has(key)) seen.set(key, { number: index + 1, poses: [] });
      if (seen.get(key).number === index + 1) seen.get(key).poses.push({ turn, x, y });
      if (turn < 3) points = points.map(([a, b]) => [-b, a]);
    }
  }
}

function visitOrder(pools) {
  const centres = pools.map((cells) => {
    const r = boundsOf(runs(cells));
    return { x: r.x + r.w / 2, z: r.z - r.d / 2, cells };
  });
  return shortRoute(centres).map((p) => p.cells);
}

export function sequence(guide, mode, brush) {
  const { tasks, plan, falls } = guide;
  const regions = mode === 'area' ? districts(guide) : [];
  const schedule = regions.length ? areaSchedule(guide, regions) : null;
  const steps = [];
  const lips = groupBy(guide.review ? [] : falls, (f) => f.lip[0]);
  const fallUnits = new Map(falls.map((fall, i) => [fall, i]));
  // Ordinals are assigned to source operations *before* any partition or
  // optimisation. Every strategy is a different partition of these units.
  let ordinal = falls.length;
  const add = (step, area, units) => steps.push({ ...step, area, units });
  for (const kind of order) {
    const groups = tasks.get(kind);
    if (!groups) continue;
    const keys = [...groups.keys()].sort((a, b) =>
      kind === 'lower' || kind === 'fill' ? b - a : a - b,
    );
    for (const value of keys) {
      const cells = [...groups.get(value)].sort((a, b) => a - b);
      const ids = new Map(cells.map((i) => [i, ordinal++]));
      if (kind === 'water') {
        const bodies = [...patches(cells)];
        for (const pool of mode === 'efficient' ? visitOrder(bodies) : bodies) {
          const area = schedule?.pool(pool);
          const step = cellStep(
            kind,
            value,
            pool,
            mode === 'efficient' ? sweeps(pool, brush) : runs(pool),
          );
          step.phase = '水域与瀑布';
          add(
            step,
            area,
            pool.map((i) => ids.get(i)),
          );
          for (const i of pool)
            for (const fall of lips.get(i) ?? []) {
              const check = fallStep(fall);
              check.phase = step.phase;
              add(check, area, [fallUnits.get(fall)]);
            }
        }
        continue;
      }
      const byArea = groupBy(cells, (i) =>
        checks.includes(kind) || kind === 'fill' ? -1 : schedule?.cell(i, kind, value),
      );
      for (const [area, list] of byArea) {
        for (const step of batches(kind, value, list, mode, brush)) {
          if (kind === 'cut') step.phase = '水域与瀑布';
          add(
            step,
            area,
            step.cells.map((i) => ids.get(i)),
          );
        }
      }
    }
  }
  // A partly built waterfall can span several disjoint gaps. Its first
  // lip may already be wet. Check both sides once all the gaps are closed.
  if (guide.review)
    for (const fall of falls) add(fallStep(fall), schedule?.pool(fall.lip), [fallUnits.get(fall)]);
  const placement = guide.work ?? plan;
  for (const s of placement.structures) add(structureStep(s), schedule?.item(s), [ordinal++]);
  const ordered = [...placement.items].sort((a, b) => b.z - a.z || a.x - b.x);
  const ids = new Map(ordered.map((item) => [item, ordinal++]));
  for (const plant of [false, true]) {
    const list = ordered.filter((item) => isPlant(item) === plant);
    for (const [area, items] of groupBy(list, (item) => schedule?.item(item)))
      for (const step of placements(items, mode))
        add(
          step,
          area,
          step.items.map((item) => ids.get(item)),
        );
  }
  const areas = [];
  if (schedule) {
    steps.sort((a, b) => a.area - b.area);
    for (const [id, group] of groupBy(steps, (s) => s.area)) {
      if (id < 0) continue;
      const number = areas.length + 1;
      const label = number + ' · ' + regions[id].name;
      for (const step of group) step.phase = label;
      areas.push({ ...regions[id], number, label, start: steps.indexOf(group[0]) });
    }
  }
  if (mode === 'learn') repetitions(steps, guide.box);
  const plants = steps.filter((s) => s.kind === 'plant').flatMap((s) => s.items);
  const travel = cost(plants);
  const changes = plants.slice(1).filter((plant, n) => plant.id !== plants[n].id).length;
  const strokes = steps.reduce((sum, s) => sum + (s.rects[0].sweep ? s.rects.length : 0), 0);
  return { mode, steps, areas, totalUnits: ordinal, travel, changes, strokes };
}

export function remaining(step, { mode, brush }, completed) {
  const pending = (_, n) => !completed(step.units[n]);
  const units = step.units.filter(pending);
  if (step.items) {
    const items = step.items.filter(pending);
    return { ...step, items, rects: items.map(itemRect), units };
  }
  const cells = step.cells.filter(pending);
  const rects = mode === 'efficient' && canSweep(step.kind) ? sweeps(cells, brush) : runs(cells);
  return { ...step, cells, rects, units, repeat: undefined };
}

// A route can visit rectangles in a different order from the source cells.
// Match by cell, including after a width change splits a partially built waterway.
// The lip and landing rows of one waterfall are a single check.
export function rangeUnits(step) {
  if (!step || step.fall || step.rects.length < 2) return [];
  if (step.items) return step.units.map((id) => [id]);
  const ids = new Map(step.cells.map((cell, i) => [cell, step.units[i]]));
  return step.rects.map((rect) => cellsIn([rect]).map((cell) => ids.get(cell)));
}
