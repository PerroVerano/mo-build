import { fresh, N, W, heightSource, idx } from '../island.js';
import { contains } from '../components.js';
import {
  floorKind,
  heightAt,
  itemPosition,
  referenceRoads,
  roadCorner,
  visibleCorner,
  visibleNotch,
} from '../construction.js';
import { corners, ridgeCuts } from '../corners.js';
import {
  floorProblem,
  gameLevel,
  inspectPlan,
  itemProblem,
  maxRise,
  requiredBase,
  structureSupport,
} from '../rules.js';
import { itemRect, landingOf, supports } from './geometry.js';
import { applyDetail, arrange } from './guide.js';

const around = [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1];
const sides = [-W, -1, 1, W];
const four = [0, 1, W, W + 1];
const earth = new Set(['raise', 'lower', 'water']);
const label = (h) => '第 ' + gameLevel(h) + ' 层';

// An original unit is tied to a particular crossing of a height, not the
// rectangle, step number or brush width that happened to present it.
function audit(guide, report, covered) {
  const marked = [],
    unmarked = [];
  for (const { kind, value, cells, units } of guide.steps) {
    if (!earth.has(kind)) continue;
    for (const [n, i] of cells.entries()) {
      const c = report.byIndex.get(i);
      if (!c || c.kind === 'pending') continue;
      const { height, water } = c.actual;
      const reached =
        kind === 'raise'
          ? height >= value
          : kind === 'lower'
            ? height <= value
            : water && height === value;
      const checked = covered([units[n]]);
      if (checked === reached) continue;
      const operation =
        kind === 'water'
          ? label(value) + '挖河'
          : (kind === 'raise' ? '升到' : '降到') + label(value);
      (checked ? marked : unmarked).push({
        kind,
        value,
        i,
        x: c.x,
        z: c.z,
        reason: operation + ' · 实景' + label(height) + (water ? '水面' : '干地'),
      });
    }
  }
  return { marked, unmarked, needs: [], pending: report.counts.pending };
}

// Encode even the observed ground level explicitly. Playback must not pick
// up a mountain or an old river from the design's original reference.
function startOfSurvey({ shapes }) {
  const page = fresh();
  for (let i = 0; i < N; i++) {
    if (shapes[3 * i] !== 3) continue;
    page.h[i] = shapes[3 * i + 2] || 8;
    const surface = shapes[3 * i + 1];
    if (surface === 3) page.ground[i] = 3;
    else if (referenceRoads[surface]) {
      page.ground[i] = 1;
      page.paving[i] = referenceRoads[surface].finish;
    }
  }
  return page;
}

export function remainingGuide(guide, report, covered = () => false) {
  if (guide.plan !== report.plan || guide.island !== report.island || guide.ref !== report.ref)
    throw Error('目标已变更，请重新核对实景。');
  const { terrain, stale, selection, byIndex } = report;
  const review = audit(guide, report, covered);
  const initial = startOfSurvey(terrain),
    projected = structuredClone(initial);
  const tasks = new Map(),
    work = { items: [], structures: [] };
  const box = selection ?? guide.box;
  const count = {
    matched: report.counts.matched,
    changed: 0,
    water: 0,
    filled: 0,
    roads: 0,
    prints: 0,
    objects: 0,
    plants: 0,
    bridges: 0,
    ramps: 0,
  };
  const inside = (i) => {
    const { x, z } = itemPosition(i);
    return (!guide.box || contains(guide.box, x, z)) && (!selection || contains(selection, x, z));
  };
  const trusted = (i) =>
    !stale &&
    terrain.sources?.[i] === heightSource.corner &&
    byIndex.get(i)?.kind !== 'pending' &&
    terrain.shapes[3 * i] === 3;
  const height = (i) => projected.h[i] % 8;
  const wet = (i) => projected.ground[i] === 3;
  const active = new Set();
  const deferred = new Set();
  const notices = new Set();
  function need(i, reason) {
    const text = (!inside(i) ? '范围外 · ' : '') + reason;
    const key = i + '/' + text;
    if (notices.has(key)) return;
    notices.add(key);
    review.needs.push({ i, ...itemPosition(i), reason: text });
  }
  function add(kind, i, value) {
    if (!tasks.has(kind)) tasks.set(kind, new Map());
    const byValue = tasks.get(kind);
    if (!byValue.has(value)) byValue.set(value, []);
    byValue.get(value).push(i);
  }
  for (const c of report.cells) {
    if (c.kind === 'pending' || c.kind === 'matched') continue;
    active.add(c.i);
    projected.h[c.i] = c.target.height || 8;
    projected.ground[c.i] = c.target.water ? 3 : 0;
  }
  function defer(i) {
    if (!active.delete(i)) return false;
    deferred.add(i);
    projected.h[i] = initial.h[i];
    projected.ground[i] = initial.ground[i];
    return true;
  }
  function groundCheck(i) {
    const h = height(i),
      from = initial.h[i] % 8;
    // There is no automatic "remove paving" instruction. An existing
    // floor could lose support even if all four corners will end up level.
    if (h !== from) {
      const paved = four.find((d) => initial.ground[i - d] === 1);
      if (paved !== undefined) {
        need(i - paved, '检测到已有铺装，请先核实路面，清理后重读再整地。');
        return false;
      }
    }
    for (const d of around) {
      const j = i + d;
      if (h > maxRise && (!trusted(j) || height(j) < requiredBase(h))) {
        need(j, '地基需达到' + label(requiredBase(h)) + '，请先核实。');
        return false;
      }
      if (h < from && (!trusted(j) || height(j) > h + maxRise)) {
        need(j, '先核对相邻高台的地基，再降低这一格旁的地面。');
        return false;
      }
    }
    if (wet(i) && h && sides.some((d) => !trusted(i + d))) {
      need(i, '高地水相邻的河岸或落点待核。');
      return false;
    }
    return true;
  }
  // Reverting a deferred operation can remove a neighbour's foundation.
  // Visit only the affected neighbourhood again, never queue outside work.
  function settle(seeds) {
    const queue = new Set(seeds);
    for (const i of queue) {
      queue.delete(i);
      if (!active.has(i) || groundCheck(i)) continue;
      defer(i);
      for (const d of around) if (active.has(i + d)) queue.add(i + d);
    }
  }
  settle(active);
  const falls = checkWater({ guide, projected, active, initial, need, trusted, settle, defer });
  for (const i of active) {
    const c = byIndex.get(i);
    const from = c.actual.height,
      h = c.target.height;
    if (c.actual.water) {
      add('fill', i, from);
      count.filled++;
    }
    if (h !== from) count.changed++;
    for (let v = from; v > h; v--) add('lower', i, v - 1);
    for (let v = from; v < h; v++) add('raise', i, v + 1);
    if (c.target.water) {
      add('water', i, h);
      count.water++;
    }
    for (const d of four)
      if (initial.ground[i - d] === 1) need(i - d, '检测到已有铺装，整地前先核实路面。');
  }
  if (!stale)
    manualWork({
      guide,
      projected,
      initial,
      inside,
      active,
      deferred,
      add,
      need,
      trusted,
      count,
      work,
      covered,
    });
  return arrange(
    {
      ...guide,
      box,
      initial,
      tasks,
      falls,
      work,
      count,
      review,
      survey: terrain,
      local: false,
      instance: guide.instance && !selection,
      baseline: '核对实景',
      name: guide.name + ' · 剩余施工',
    },
    guide.mode,
    guide.brush,
  );
}

// A waterfall is a single check even when its lip pours in two directions.
// Include the ends of both landing rows; an out-of-scope end may hold up a
// mouth but can never become a new paint operation.
function checkWater({ guide, projected, active, initial, need, trusted, settle, defer }) {
  const h = (i) => projected.h[i] % 8;
  const water = (i) => projected.ground[i] === 3;
  const affected = (fall) => [...fall.lip, ...fall.banks, ...fall.sides.flatMap((s) => s.landing)];
  const changed = (i) => active.has(i) && (water(i) || initial.ground[i] === 3);
  if (
    !guide.falls.length &&
    ![...active].some((i) => changed(i) || around.some((d) => water(i + d)))
  )
    return [];
  const rejected = new Set();
  function inspect(fall) {
    const cells = affected(fall);
    if (!cells.some((i) => active.has(i))) return;
    const bank = fall.banks.find((i) => !trusted(i) || water(i) || h(i) !== fall.high);
    const lip = fall.lip.find((i) => !trusted(i) || !water(i) || h(i) !== fall.high);
    const landing = fall.sides.flatMap((s) =>
      s.landing.filter((i) => !trusted(i) || h(i) !== s.low),
    );
    if (bank === undefined && lip === undefined && !landing.length) return;
    if (bank !== undefined) need(bank, '先核实瀑布两端的等高干岸。');
    if (lip !== undefined) need(lip, '瀑布口尚未就绪，请核实水面和高度。');
    for (const j of landing) need(j, '瀑布落点待核，连同两岸下方要在同一层。');
    for (const j of cells) if (active.has(j)) rejected.add(j);
  }
  // A withheld fill can restore a long stretch of actual high water with
  // different banks. Rediscover those mouths after every rollback. Each
  // unsuccessful pass permanently removes at least one active operation.
  while (active.size) {
    rejected.clear();
    const planned = new Map(guide.falls.map((f) => [f.lip[0] + '/' + f.banks[0], f]));
    for (const f of guide.falls) inspect(f);
    inspectPlan(guide.island, projected, false, {
      onFall(f) {
        const { lip, banks, landing } = landingOf(f);
        const shape = { lip, banks, high: f.high, sides: [{ landing, low: f.low, flow: f.flow }] };
        if (!affected(shape).some((i) => active.has(i))) return;
        inspect(shape);
        const key = lip[0] + '/' + banks[0];
        const current = planned.get(key);
        if (!current) planned.set(key, shape);
        else if (!current.sides.some((s) => s.flow === f.flow))
          planned.set(key, { ...current, sides: [...current.sides, ...shape.sides] });
      },
    });
    if (!rejected.size)
      return [...planned.values()].filter((f) => affected(f).some((i) => active.has(i)));
    const nearby = new Set();
    for (const i of rejected) {
      defer(i);
      for (const d of around) if (active.has(i + d)) nearby.add(i + d);
    }
    settle(nearby);
  }
  return [];
}

// Roads, cuts and objects cannot be inferred complete from elevation. Retain
// their unchecked units only after validating their actual support footprint.
function manualWork({
  guide,
  projected,
  initial,
  inside,
  active,
  deferred,
  add,
  need,
  trusted,
  count,
  work,
  covered,
}) {
  const { island, plan } = guide;
  projected.ridge.set(plan.ridge);
  projected.notch.set(plan.notch);
  projected.cut.set(plan.cut);
  const skipped = new Set();
  const trims = new Map();
  if (guide.steps.some((s) => ['ridge', 'notch', 'cut'].includes(s.kind))) {
    for (const issue of inspectPlan(island, projected, false)) {
      if (issue.code === 'trim') trims.set(idx(issue.x, issue.z), issue.message);
    }
  }
  // Area mode can put one district's road cut before another district's
  // paving. Validate contacts only once all feasible roads are projected.
  const cuts = [];
  function ready(cells, name) {
    if (!cells.some(inside)) return false;
    const outside = cells.find((i) => !inside(i));
    if (outside !== undefined) {
      need(outside, name + '跨越选区，请扩大范围后核对。');
      return false;
    }
    const unknown = cells.find((i) => !trusted(i));
    if (unknown !== undefined) {
      need(unknown, name + '支撑待核。');
      return false;
    }
    const held = cells.find((i) => deferred.has(i));
    if (held !== undefined) {
      need(held, name + '支撑尚未达到目标高度或水陆状态。');
      return false;
    }
    return true;
  }
  for (const step of guide.steps) {
    const { kind, items, units, value } = step;
    if (earth.has(kind) || step.fall || ['zone', 'estimate', 'wet'].includes(kind)) continue;
    for (const [k, unit] of units.entries()) {
      const done = covered([unit]);
      if (items) {
        const item = items[k],
          area = [];
        supports(itemRect(item), (i) => area.push(i));
        const structure = kind === 'structure';
        if (!ready(area, structure ? '桥坡' : '物品')) continue;
        if (done && area.some((i) => active.has(i))) {
          need(
            area[0],
            '已勾的' + (structure ? '桥坡' : '物品') + '下方还要整地，请核对是否需要移动。',
          );
          continue;
        }
        const reason = structure
          ? structureSupport(island, projected, false, item)
          : itemProblem(island, projected, false, item);
        if (reason) {
          need(area[0], reason);
          continue;
        }
        if (done) {
          initial[structure ? 'structures' : 'items'].push(item);
          continue;
        }
        if (structure) {
          work.structures.push(item);
          count[item.kind === 'bridge' ? 'bridges' : 'ramps']++;
        } else {
          work.items.push(item);
          if (kind === 'plant') count.plants++;
          else count.objects += 1 + (item.top?.length ?? 0);
        }
        continue;
      }
      const i = step.cells[k];
      if (step.floor) {
        if (done && kind === 'underlay') continue;
        if (!done && skipped.has(i)) continue;
        const support = four.map((d) => i + d);
        const { x, z } = itemPosition(i);
        if (!ready(support, '地板')) {
          skipped.add(i);
          continue;
        }
        const stillWet = support.find((j) => initial.ground[j] === 3 && !active.has(j));
        const reason = floorProblem(island, projected, false, x, z, null, true);
        if (
          done &&
          support.some(
            (j) => active.has(j) && (initial.h[j] !== projected.h[j] || initial.ground[j] === 3),
          )
        ) {
          need(i, '已勾的铺装下方还要整地，请核对路面和印花。');
          skipped.add(i);
          continue;
        }
        if ((!done && stillWet !== undefined) || reason) {
          need(i, reason || '已有水面覆盖铺装，请人工核对水下路面。');
          skipped.add(i);
          continue;
        }
        if (kind === 'roadCut') {
          cuts.push({ i, value, done });
          continue;
        }
        if (kind === 'road') {
          if (!done) count.roads++;
          applyDetail(projected, plan, kind, i, value);
        }
        if (!done && kind === 'stamp') count.prints++;
      } else {
        if (!inside(i)) continue;
        if (kind === 'notch') {
          const [dx, dz] = corners[value];
          const square = [i, i + dx, i - dz * W, i + dx - dz * W];
          if (!ready(square, '山体内角')) continue;
        }
        if (trims.has(i)) {
          need(i, trims.get(i));
          continue;
        }
        if (done && active.has(i)) {
          need(i, '已勾的修边处还要整地或挖填水面，请核对边角。');
          continue;
        }
        const missing = (kind === 'notch' ? around : sides).some((d) => !trusted(i + d));
        const code =
          kind === 'notch'
            ? visibleNotch(projected, island.shapes, false, i)
            : visibleCorner(projected, island.shapes, false, i, kind === 'ridge');
        const shown = kind === 'cut' ? code === value : ridgeCuts(code).includes(value);
        if (
          !trusted(i) ||
          deferred.has(i) ||
          missing ||
          !shown ||
          (kind === 'cut' && projected.ground[i] !== 3) ||
          heightAt(plan, island.shapes, guide.ref, i) !== projected.h[i] % 8
        ) {
          need(i, '修边位置的高度、水陆或相邻支撑待核。');
          continue;
        }
      }
      if (done) applyDetail(initial, plan, kind, i, value);
      else add(kind, i, value);
    }
  }
  for (const { i, value, done } of cuts) {
    const page = done ? initial : projected;
    if (floorKind(page, i) !== 1 || sides.some((d) => !trusted(i + d))) {
      need(i, '路面修边还缺少可核实的铺装或相邻支撑。');
      continue;
    }
    const key = page.ground[i] === 3 ? 'coveredRoad' : 'cut';
    const before = page[key][i];
    applyDetail(page, plan, 'roadCut', i, value);
    if (roadCorner(page, island.shapes, false, i) !== value) {
      page[key][i] = before;
      need(i, '路面修边需要相邻路面接通并留出外角。');
    } else if (!done) add('roadCut', i, value);
  }
}
