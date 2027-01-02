import { corners, cornerDirection, ridgeCuts, setRidgeCorner } from '../corners.js';
import { createIsland, fresh, H, W, N, heightMarker } from '../island.js';
import { contains, partOf, stampPart } from '../components.js';
import {
  floorKind,
  heightAt,
  itemPosition,
  referenceRoads,
  roadCorner,
  visibleCorner,
  visibleNotch,
} from '../construction.js';
import { floorFits } from '../grid.js';
import { inspectPlan, isPlant, onLand, requiredBase } from '../rules.js';
import { address, itemRect, landingOf, supports, boundsOf } from './geometry.js';
import { sequence, strategies } from './sequence.js';
import { maxBrush } from './sweeps.js';

// Use a private island even for the active document. Inspecting another
// board must not activate it, switch terrain, or touch its undo history.
export function boardGuide(
  project,
  board,
  reference,
  original = project.settings.original,
  instance,
  mode = 'learn',
) {
  const map = project.terrain ?? reference;
  const island = createIsland(map.shapes, map.sources);
  island.lots = project.lots;
  const baseline = original ? (project.terrain ? '导入地形' : 'V2 原地形') : '第 1 层平地';
  if (!instance) return planGuide(mode, island, board.plan, original, baseline);
  const plan = fresh();
  stampPart(plan, partOf(board.plan, instance), instance.x, instance.z);
  // A neighbouring landing/footing is context, never work for this component.
  const initial = fresh();
  for (let i = 0; i < N; i++) {
    const { x, z } = itemPosition(i);
    if (!contains(instance, x, z)) initial.h[i] = plan.h[i] = board.plan.h[i];
  }
  return planGuide(mode, island, plan, original, baseline, instance, false, initial);
}

// .mopart has no site. Keep its two grids in the standard raster, with
// space for both banks and the landing. Never borrow the current island.
export function partGuide(part, mode = 'learn') {
  const { w, d } = part;
  if (w > W - 2 || d > H - 2) throw Error('组件过大，四周需要留出一格核对地基和落点。请缩小范围。');
  const box = {
    ...(part.habitat ? { habitat: part.habitat } : {}),
    x: 321 + Math.floor((W - w) / 2),
    z: 310 - Math.floor((H - d) / 2),
    w,
    d,
    turn: part.turn || 0,
  };
  const shapes = new Uint8Array(3 * N);
  for (let i = 0; i < N; i++) shapes[3 * i] = 3;
  const island = createIsland(shapes);
  island.lots = [];
  const plan = fresh();
  stampPart(plan, part, box.x, box.z);
  return planGuide(mode, island, plan, false, '局部平地', box, true);
}

function planGuide(mode, island, plan, ref, baseline, box, local = false, initial = fresh()) {
  const { shapes, sources } = island;
  const inside = (x, z) => !box || contains(box, x, z);
  const editable = (x, z) => inside(x, z) && onLand(island, x, z);
  // A ridge can spill on both sides. Count one physical mouth, but
  // preserve both checks, even when the two landing levels differ.
  const mouths = new Map();
  const conflicts = inspectPlan(island, plan, ref, {
    formatLocation: local ? (point) => address({ local, box }, point) : undefined,
    onFall(fall) {
      const { lip, landing, banks } = landingOf(fall);
      const key = fall.start + '/' + fall.step;
      if (!mouths.has(key)) mouths.set(key, { lip, banks, high: fall.high, sides: [] });
      mouths.get(key).sides.push({ landing, flow: fall.flow, low: fall.low });
    },
  });
  // Heights outside a placed component are needed for the neighbouring
  // supports. Unrelated work elsewhere must not block the local sequence.
  // All water in this private plan belongs to the selected component.
  const issues =
    !box || local
      ? conflicts
      : conflicts.filter(
          (issue) =>
            inside(issue.x, issue.z) ||
            issue.code === 'landing' ||
            (issue.target && inside(issue.target.x, issue.target.z)),
        );
  const falls = [...mouths.values()];
  const site = new Set(),
    touched = new Set(),
    dirty = new Set();
  const tasks = new Map();
  const count = {
    matched: 0,
    changed: 0,
    uncertain: 0,
    water: 0,
    roads: 0,
    prints: 0,
    plants: 0,
    objects: 0,
    bridges: 0,
    ramps: 0,
  };
  function add(kind, i, value = 0) {
    if (!tasks.has(kind)) tasks.set(kind, new Map());
    const group = tasks.get(kind);
    if (!group.has(value)) group.set(value, []);
    group.get(value).push(i);
  }
  const start = (i) => (ref ? shapes[i * 3 + 2] : 0);
  const level = (i) => heightAt(plan, shapes, ref, i);
  const check = (i) => site.add(i);
  const footprintCell = (i) => {
    check(i);
    touched.add(i);
  };
  // The footprint includes dry supports under half-cell objects, both
  // waterfall banks and the outside landing strip, not the entire import.
  for (const fall of falls) {
    for (const side of fall.sides) side.landing.forEach(check);
    fall.banks.forEach(check);
  }
  for (const s of plan.structures) {
    supports(itemRect(s), footprintCell);
    if (s.kind === 'bridge') count.bridges++;
    else count.ramps++;
  }
  for (const item of plan.items) {
    supports(itemRect(item), footprintCell);
    if (isPlant(item)) count.plants++;
    else count.objects += 1 + (item.top?.length || 0);
  }
  for (let i = 0; i < N; i++) {
    const { x, z } = itemPosition(i);
    if (!editable(x, z)) continue;
    const h = level(i),
      water = plan.ground[i] === 3;
    if (plan.h[i] || plan.ridge[i] || plan.notch[i] || water) {
      footprintCell(i);
      if (plan.h[i]) {
        const from = start(i);
        if (from === h) {
          if (!ref || shapes[3 * i + 1] !== 3) initial.h[i] = plan.h[i];
          if (ref && !heightMarker(sources?.[i]) && shapes[3 * i + 1] !== 3) count.matched++;
        } else {
          count.changed++;
          dirty.add(i);
          for (let k = from; k > h; k--) add('lower', i, k - 1);
          for (let k = from; k < h; k++) add('raise', i, k + 1);
        }
      }
      if (requiredBase(h))
        for (const step of [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1]) check(i + step);
      const ridge = visibleCorner(plan, shapes, ref, i, true);
      for (const cut of ridgeCuts(ridge)) add('ridge', i, cut);
      for (const cut of ridgeCuts(visibleNotch(plan, shapes, ref, i))) {
        const [dx, dz] = corners[cut];
        check(i + dx);
        check(i - dz * W);
        footprintCell(i + dx - dz * W);
        add('notch', i, cut);
      }
      if (water) {
        count.water++;
        add('water', i, h);
        const cut = visibleCorner(plan, shapes, ref, i, false);
        if (cut) add('cut', i, cut);
      }
    }
    const k = floorKind(plan, i);
    if ((k || plan.stamp[i]) && floorFits(x, z, editable)) {
      if (k === 1 || plan.stamp[i]) supports({ x, z, w: 1, d: 1 }, footprintCell);
      if (k && k !== 1) {
        add('zone', i, k);
        touched.add(i);
        touched.add(i + W + 1);
      }
    }
  }
  for (const i of site) {
    if (i < 0 || i >= N) continue;
    const { x, z } = itemPosition(i);
    if (!onLand(island, x, z)) continue;
    if (ref) {
      const wet = shapes[3 * i + 1] === 3;
      if (wet || heightMarker(sources?.[i])) {
        count.uncertain++;
        add(wet ? 'wet' : 'estimate', i, start(i));
      }
    }
  }
  for (let i = 0; i < N; i++) {
    const k = floorKind(plan, i);
    if (k !== 1 && !plan.stamp[i]) continue;
    const { x, z } = itemPosition(i);
    if (!floorFits(x, z, editable)) continue;
    const support = [i, i + 1, i + W, i + W + 1];
    const submerged = support.some((j) => plan.ground[j] === 3);
    if (submerged) add('underlay', i);
    if (k === 1) {
      count.roads++;
      const finish = plan.paving[i];
      const old = ref && referenceRoads[shapes[3 * i + 1]]?.finish;
      if (old === finish && !support.some((j) => dirty.has(j))) {
        initial.ground[i] = 1;
        initial.paving[i] = finish;
        initial.under[i] = plan.under[i];
      } else add('road', i, finish);
      const trim = roadCorner(plan, shapes, ref, i);
      if (trim) add('roadCut', i, trim);
    }
    if (plan.stamp[i]) {
      count.prints++;
      add('stamp', i, plan.stamp[i]);
    }
  }
  const footprint =
    box ??
    (touched.size
      ? boundsOf(Array.from(touched, (i) => ({ ...itemPosition(i), w: 1, d: 1 })))
      : null);
  const guide = {
    island,
    plan,
    initial,
    box: footprint,
    ref,
    local,
    baseline,
    falls,
    issues,
    count,
    tasks,
  };
  return arrange(guide, mode);
}

export function arrange(guide, mode, brush = guide.brush ?? maxBrush) {
  if (!Object.hasOwn(strategies, mode)) throw Error('请选择施工模式。');
  if (guide.issues.length) return { ...guide, mode, brush, steps: [], areas: [], totalUnits: 0 };
  return { ...guide, brush, ...sequence(guide, mode, brush) };
}

// A checked road may already be under water in a fresh survey. Restoring
// its manual details must leave the observed water and its cut untouched.
export function applyDetail(frame, plan, kind, i, value) {
  switch (kind) {
    case 'ridge':
    case 'notch':
      frame[kind][i] = setRidgeCorner(frame[kind][i], cornerDirection(value), value);
      break;
    case 'stamp':
    case 'cut':
      frame[kind][i] = value;
      break;
    case 'road':
      if (frame.ground[i] === 3) frame.coveredRoad[i] = 1;
      else frame.ground[i] = 1;
      frame.paving[i] = value;
      frame.under[i] = plan.under[i];
      break;
    case 'roadCut':
      if (frame.ground[i] === 3) frame.coveredRoad[i] = value + 1;
      else frame.cut[i] = value;
      break;
  }
}

// Reconstruct any checkpoint directly from sparse tasks. Neither an editor
// step nor a snapshot of the entire island is retained for each checkpoint.
export function buildFrame(guide, completed) {
  const frame = structuredClone(guide.initial);
  for (const step of guide.steps.slice(0, completed)) {
    const { kind, value, cells } = step;
    if (step.items) {
      if (kind === 'structure') frame.structures.push(...step.items);
      else frame.items.push(...step.items);
      continue;
    }
    for (const i of cells) {
      switch (kind) {
        case 'fill':
          frame.ground[i] = frame.coveredRoad[i] ? 1 : frame.under[i];
          frame.cut[i] = Math.max(0, frame.coveredRoad[i] - 1);
          frame.coveredRoad[i] = 0;
          if (frame.ground[i] !== 1) frame.under[i] = 0;
          break;
        case 'wet':
          // An inferred surface can hide a known, explicitly dry target.
          // Leave the estimate visible up to the field check.
          if (guide.plan.h[i] && guide.plan.h[i] % 8 === value) frame.h[i] = guide.plan.h[i];
          break;
        case 'lower':
        case 'raise':
          frame.h[i] = value || 8;
          break;
        case 'zone':
          frame.ground[i] = value;
          break;
        case 'water':
          frame.coveredRoad[i] = frame.ground[i] === 1 ? frame.cut[i] + 1 : 0;
          if (!frame.coveredRoad[i]) frame.under[i] = frame.ground[i];
          frame.ground[i] = 3;
          frame.cut[i] = 0;
          break;
        default:
          applyDetail(frame, guide.plan, kind, i, value);
      }
    }
  }
  return frame;
}
