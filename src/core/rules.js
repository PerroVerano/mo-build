import { corners, ridgeCuts } from './corners.js';
import {
  structureBounds,
  plazaLanding,
  RAMP_RUN,
  structureSizeProblem,
  validStructure,
  structureLevel,
  structureName,
  structurePoint,
} from './structures.js';
import { topProblem } from './habitats/surface.js';
import { areaLoads, planObjects, confirmedLoad, loadProblem } from './loads.js';
import { idx, N, W } from './island.js';
import { FLOOR_OFFSET, positioned, supportBounds } from './grid.js';
import {
  dimensions,
  intersects,
  itemKey,
  itemPosition,
  referenceTerrain,
  floorKind,
  heightAt,
  visibleCorner,
  visibleNotch,
  notchRelief,
  definitions,
} from './construction.js';

// V2 and island.patch.v1 count raises above the beach. The game numbers the
// beach itself 1. Keep the byte 8 reserved for an explicit zero in a plan.
export const gameLevel = (height) => height + 1;
export const maxRise = 3;
export const requiredBase = (height) => Math.max(0, height - maxRise);
export const plantable = (finish) => finish === 1 || finish === 6;
const plants = new Set(['tree', 'pine', 'sapling', 'bush', 'flower']);

export const isPlant = (item) => plants.has(item.id) || !!definitions.get(item.id)?.plant;

const xAt = (i) => 321 + (i % W);
const zAt = (i) => 310 - Math.floor(i / W);
export const location = ({ x, z }) => 'X ' + x + '  Z ' + z;
export const describe = (issue) => location(issue) + ' · ' + issue.message;
const adjacent = [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1];

// The yellow line belongs to the island, not to a selection, lot or visible range.
// Even a single diagonal contact with sand excludes this terrain square.
export function nearShore(shapes, i) {
  return (
    shapes[3 * i] === 3 &&
    (i < W ||
      i >= N - W ||
      i % W === 0 ||
      i % W === W - 1 ||
      adjacent.some((d) => shapes[3 * (i + d)] !== 3))
  );
}
export const shoreProblem = '临海，山体和河流只能在黄虚线内施工';

// The drawing range is a view preference. Neither clearing it nor selecting
// the full record makes open sea a foundation.
export function onLand(island, x, z) {
  return (
    x >= 321 &&
    x <= 514 &&
    z >= 132 &&
    z <= 310 &&
    island.shapes[3 * idx(x, z)] > 0 &&
    !island.fixedAt(x, z)
  );
}

export function floorProblem(island, page, ref, x, z, allowed, covered = false) {
  return supportProblem(island, page, ref, x, z, 1, 1, allowed, covered);
}

function supportProblem(island, page, ref, x, z, w, d, allowed, covered, plant = false) {
  const { shapes } = island;
  const [left, right, bottom, top] = supportBounds(x, z, w, d);
  let h;
  for (let a = left; a <= right; a++)
    for (let b = top; b >= bottom; b--) {
      if (!onLand(island, a, b))
        return island.fixedAt(a, b) ? '地板格占用了固定用地' : '地板格超出陆地范围';
      if (allowed && !allowed(a, b)) return '地板格超出绘制范围';
      const i = idx(a, b);
      if (!covered && page.ground[i] === 3) return '地板格与河流重叠，请先填河';
      const level = heightAt(page, shapes, ref, i);
      h ??= level;
      if (level !== h) return '先把地板格下方的地形调到同一高度';
      const trim = trimProblem(page, shapes, ref, i, a, b, x, z, w, d);
      if (trim) return trim;
      if (plant && shapes[3 * i] !== 3) return '只能种在内陆草地或带嫩芽的土路上';
    }
  return '';
}

function trimProblem(page, shapes, ref, i, a, b, x, z, w, d) {
  // A half-grid footprint only loses support in the trimmed quadrant.
  const overlapsCorner = (cut) => {
    const [dx, dz] = corners[cut];
    return (dx < 0 ? x < a : x + w > a) && (dz < 0 ? z < b + 1 : z + d > b + 1);
  };
  if (ridgeCuts(visibleCorner(page, shapes, ref, i, true)).some(overlapsCorner))
    return '地板格下方缺角。先用「修边」还原山体直角';
  if (ridgeCuts(notchRelief(page, shapes, ref, i).fill).some(overlapsCorner))
    return '山体内角占用了这格。先用「修边」还原内角';

  return '';
}

// A quarter-cell sample covers every half-grid strip, including the outer
// edges of a two-tile deck. The ramp reaches full height at the cliff face.
function inspectStructure(island, page, ref, s, report) {
  const { shapes } = island;
  const read = (x, z) => heightAt(page, shapes, ref, idx(x, z));
  const base = structureLevel(s, read);
  const group = 'structure/' + s.kind + '/' + itemKey(s);
  // Show a single location per structure, but compare individual supports
  // when editing a plan that already contains a damaged crossing.
  const reported = new Set();
  function problem(i, message, severity = 1) {
    reported.add(i);
    const issue = report('structure', i, structureName(s) + ' · ' + message, group, severity);
    issue.group = group;
  }
  const size = structureSizeProblem(s);
  if (size) problem(idx(Math.floor(s.x), Math.floor(s.z)), size);
  const plaza = plazaLanding(s, island.lots);
  for (let t = 0.25; t < s.d; t += 0.5)
    for (let u = 0.25 - s.w / 2; u < s.w / 2; u += 0.5) {
      const [wx, wz] = structurePoint(s, u, t);
      const x = Math.floor(wx),
        z = Math.floor(wz),
        i = idx(x, z);
      if (reported.has(i)) continue;
      const landing = plaza && t > RAMP_RUN && shapes[3 * i] === 3;
      if (!landing && !onLand(island, x, z)) {
        problem(i, '占地超出陆地或进入固定用地');
        continue;
      }
      const h = landing ? shapes[3 * i + 2] : read(x, z),
        water =
          page.ground[i] === 3 ||
          (landing ? shapes[3 * i + 1] === 3 : ref && referenceTerrain(page, shapes, i) === 3);
      if (s.kind === 'bridge' && t > 0.5 && t < s.d - 0.5) {
        if (h > base || (h === base && !water)) {
          problem(
            i,
            water ? '桥下水面不能高于两岸' : '桥下干地须低于两岸，请挖低沟底或改选桥位',
            1 + h - base,
          );
          continue;
        }
        if (h === base && visibleCorner(page, shapes, ref, i, false)) {
          problem(i, '桥下水面不能切角');
          continue;
        }
      } else {
        const target = base + Number(s.kind === 'ramp' && t > RAMP_RUN);
        if (water || h !== target) {
          problem(
            i,
            s.kind === 'bridge'
              ? '两端各半格需要等高的干燥河岸或悬崖'
              : '坡脚需要 2.5 格平地，坡顶半格应搭在高一层的干地上',
            Math.abs(h - target) + Number(water),
          );
          continue;
        }
      }
      const trim = trimProblem(
        page,
        shapes,
        ref,
        i,
        x,
        z,
        wx - FLOOR_OFFSET - 0.25,
        wz + FLOOR_OFFSET - 0.25,
        0.5,
        0.5,
      );
      if (trim) problem(i, trim);
    }
}

export function structureSupport(island, page, ref, s) {
  if (!validStructure(s)) return '桥坡设施型号、尺寸或朝向无效';
  let issue = '';
  inspectStructure(island, page, ref, s, (_, i, message) => {
    if (!issue) issue = message;
    return {};
  });
  return issue;
}

export function structureProblem(island, page, ref, s, allowed, ignore = -1) {
  const problem = structureSupport(island, page, ref, s);
  if (problem) return problem;
  if (allowed) {
    const [a, b, l, u] = structureBounds(s);
    for (let x = a; x <= b; x++)
      for (let z = l; z <= u; z++) if (!allowed(x, z)) return '桥坡设施超出绘制范围';
  }
  const [w, d] = dimensions(s);
  const overlaps = (o) => intersects(o, s.x, s.z, w, d);
  if (page.items.some(overlaps)) return '与已有物品重叠';
  if (page.structures.some((o, i) => i !== ignore && overlaps(o))) return '与其他桥坡设施重叠';
  return '';
}

export function itemProblem(island, page, ref, item, allowed) {
  if (!positioned(item)) return '先在岛上选个位置';
  const spec = definitions.get(item.id);
  if (spec?.restriction) return spec.restriction;
  const surface = topProblem(item, definitions);
  if (surface) return surface;
  const [w, d] = dimensions(item);
  const crossing = page.structures.find((s) => intersects(s, item.x, item.z, w, d));
  if (crossing) return '与' + structureName(crossing) + '重叠';
  const plant = isPlant(item);
  const problem = supportProblem(island, page, ref, item.x, item.z, w, d, allowed, false, plant);
  if (problem || !plant) return problem;
  // A plant straddling a road edge must allow both finishes.
  for (let x = Math.floor(item.x); x < item.x + w; x++)
    for (let z = Math.floor(item.z); z < item.z + d; z++) {
      if (x < 321 || x > 514 || z < 132 || z > 310) continue;
      const i = idx(x, z);
      if (floorKind(page, i) === 1 && !plantable(page.paving[i]))
        return '硬质路面不能种植，换成带嫩芽的土路或移开植物';
    }
  return '';
}

// Examine each uninterrupted, level strip of water once per axis. A drop can
// face either side (even both). Include both banks in the landing check.
// A single edited bank can invalidate a waterfall many cells away.
function inspectFalls(
  page,
  shapes,
  ref,
  highWater,
  { height, wet, locked, report, onFall, formatLocation },
) {
  const clipped = (i, flow, mountain) => {
    const cut = visibleCorner(page, shapes, ref, i, mountain);
    if (!cut) return false;
    return ridgeCuts(cut).some((c) => {
      const [dx, dz] = corners[c];
      return flow === dx || flow === -dz * W;
    });
  };
  for (const start of highWater) {
    const h = height(start);
    for (const step of [1, W]) {
      const same = (i) => wet(i) && height(i) === h;
      if (same(start - step)) continue;
      let end = start;
      while (same(end + step)) end += step;
      const left = start - step,
        right = end + step;
      for (const flow of step === 1 ? [W, -W] : [1, -1]) {
        let lip = start;
        while (lip <= end && height(lip + flow) >= h) lip += step;
        if (lip > end) continue;
        onFall?.({ start, end, step, flow, high: h, low: height(lip + flow) });
        for (const bank of [left, right]) {
          if (!wet(bank) && height(bank) === h) continue;
          const at = formatLocation({ x: xAt(bank), z: zAt(bank) });
          report(
            'bank',
            lip,
            locked(bank)
              ? '瀑布边缘（' + at + '）不能垫高，请内移瀑布口'
              : '瀑布缺少河岸。在 ' + at + ' 留一格第 ' + gameLevel(h) + ' 层的岸',
            flow + '/' + bank,
          );
        }
        // Choose the most common downhill level so fixing the highlighted
        // cells needs as little earthwork as possible, even on a V2 hillside.
        const counts = new Map();
        let lower = height(lip + flow),
          required,
          blocked;
        for (let i = left; i <= right; i += step) {
          const at = i + flow,
            v = height(at);
          // An immutable cell sets the only possible landing level, even if
          // the rest of the row is at a different height.
          if (locked(at)) {
            if (v >= h || (required !== undefined && v !== required)) blocked = at;
            else required = v;
          }
          if (v >= h) continue;
          counts.set(v, (counts.get(v) || 0) + 1);
          if (counts.get(v) > (counts.get(lower) || 0)) lower = v;
        }
        const strip =
          step === 1
            ? 'X ' + xAt(left + flow) + '–' + xAt(right + flow) + '　Z ' + zAt(left + flow)
            : 'X ' + xAt(left + flow) + '　Z ' + zAt(right + flow) + '–' + zAt(left + flow);
        const group = 'landing/' + start + '/' + flow;
        if (blocked !== undefined) {
          const issue = report(
            'landing',
            blocked,
            '固定用地或内陆边界挡住了落点，请内移瀑布口',
            group,
          );
          issue.group = group;
          issue.strip = strip;
        }
        lower = required ?? lower;
        for (let i = left; i <= right; i += step) {
          if (blocked === undefined && height(i + flow) !== lower) {
            const at = i + flow;
            const issue = report(
              'landing',
              at,
              '瀑布下方一排不平，建议连同两端调到第 ' + gameLevel(lower) + ' 层',
              flow,
              Math.abs(height(at) - lower),
            );
            issue.group = group;
            issue.strip = strip;
            issue.target = { x: xAt(at), z: zAt(at), height: lower };
          }
          if (clipped(i, flow, true) || (i !== left && i !== right && clipped(i, flow, false))) {
            report('trim', i, '瀑布口和两端的崖边要保留直角', flow);
          }
        }
      }
    }
  }
}

// The V2 inland mask has a margin of sea on every side of the record. Only
// those interior cells enter the neighbour and waterfall scans below.
export function inspectPlan(island, page, ref, { onFall, formatLocation = location, loads } = {}) {
  const { shapes, fixedAt } = island;
  const issues = [],
    highWater = [];
  function report(code, i, message, detail = 0, severity = 1) {
    const issue = {
      code,
      ...itemPosition(i),
      message,
      key: [code, i, detail].join('/'),
      severity,
    };
    issues.push(issue);
    return issue;
  }
  const fixed = (i) => fixedAt(xAt(i), zAt(i));
  const locked = (i) => shapes[3 * i] !== 3 || fixed(i) || nearShore(shapes, i);
  const height = (i) => (fixed(i) ? shapes[3 * i + 2] : heightAt(page, shapes, ref, i));
  const wet = (i) => shapes[3 * i] === 3 && page.ground[i] === 3 && !fixed(i);
  for (let i = 0; i < N; i++) {
    const h = heightAt(page, shapes, ref, i);
    if (
      !page.h[i] &&
      !page.ridge[i] &&
      !page.notch[i] &&
      !page.ground[i] &&
      !page.stamp[i] &&
      h <= maxRise
    )
      continue;
    if (fixed(i)) continue;
    const water = page.ground[i] === 3;
    if (shapes[3 * i] !== 3) {
      if (water || (page.h[i] && h)) report('coast', i, '山体和河流只能在内陆改造');
    } else {
      // Keep reference terrain and explicit flat land. Different keys prevent
      // swapping one old violation for another while still allowing repairs.
      if ((water || page.h[i] || page.ridge[i] || page.notch[i]) && nearShore(shapes, i)) {
        if (water) report('shore', i, shoreProblem, 'water');
        const delta = h - (ref ? shapes[3 * i + 2] : 0);
        if (delta) report('shore', i, shoreProblem, delta > 0 ? 'raise' : 'lower', Math.abs(delta));
        if (page.ridge[i]) report('shore', i, shoreProblem, 'ridge');
        if (page.notch[i]) report('shore', i, shoreProblem, 'notch');
      }
      for (const cut of ridgeCuts(visibleNotch(page, shapes, ref, i))) {
        const [dx, dz] = corners[cut];
        const square = [i, i + dx, i - dz * W, i + dx - dz * W];
        if (square.some(locked))
          report('trim', i, '山体内角碰到固定用地或内陆边界', 'notch/' + cut);
        else if (square.some(wet))
          report('trim', i, '山体内角与河流重叠，先还原内角或填河', 'notch/' + cut);
      }
      if (h > maxRise) {
        const min = requiredBase(h),
          groupStart = issues.length;
        for (const delta of adjacent) {
          const j = i + delta,
            support = height(j);
          if (support >= min) continue;
          // V2 includes both original and inferred heights. Do not require
          // fixing a pre-existing step in the unedited reference.
          const original = shapes[3 * i + 2];
          if (ref && h <= original && h - support <= original - shapes[3 * j + 2]) continue;
          const at = formatLocation({ x: xAt(j), z: zAt(j) });
          if (locked(j)) {
            const issue = report(
              'base',
              i,
              '地基碰到' +
                (fixed(j) ? '固定用地' : '内陆边界') +
                '（' +
                at +
                '），请内移高台或降至第 ' +
                gameLevel(support + maxRise) +
                ' 层',
              j,
              min - support,
            );
            issue.group = 'base/' + i;
            // The inspector shows one recommendation per high point. Show
            // its tightest fixed constraint before suggesting any earthwork.
            const first = issues[groupStart];
            if (first.target || first.severity < issue.severity) {
              issues[groupStart] = issue;
              issues[issues.length - 1] = first;
            }
            continue;
          }
          const issue = report(
            'base',
            i,
            '第 ' + gameLevel(h) + ' 层缺地基。先把 ' + at + ' 垫到第 ' + gameLevel(min) + ' 层',
            j,
            min - support,
          );
          issue.group = 'base/' + i;
          issue.target = { x: xAt(j), z: zAt(j), height: min };
        }
      }
      if (water && h) {
        highWater.push(i);
        if (visibleCorner(page, shapes, ref, i, true))
          report('trim', i, '先用「修边」还原山体直角，再挖河');
      }
    }
    // Existing paving under a river is a reversible underlay, never a
    // buildable dry floor. Placing a new road still checks all four for water.
    if (floorKind(page, i) === 1 || page.stamp[i]) {
      const reason = floorProblem(island, page, ref, xAt(i), zAt(i), undefined, true);
      if (reason) report('floor', i, reason + '，先擦除路面或印花');
    }
  }
  inspectFalls(page, shapes, ref, highWater, {
    height,
    wet,
    locked,
    report,
    onFall,
    formatLocation,
  });
  for (const s of page.structures) inspectStructure(island, page, ref, s, report);
  for (const item of page.items) {
    const why = itemProblem(island, page, ref, item);
    if (why)
      report(
        'item',
        itemKey(item),
        (item.name || definitions.get(item.id).name) + ' · ' + why,
        item.id,
      );
  }
  // Key by region, not the first item in it. Removing or reordering that
  // item must not prevent a partial repair of an already overloaded plan.
  for (const area of (loads ?? areaLoads(planObjects(page))).values()) {
    const message = loadProblem(area);
    if (message)
      issues.push({
        code: 'load',
        ...area.focus,
        key: 'load/' + area.id,
        group: 'load/' + area.id,
        message,
        severity: confirmedLoad(area),
      });
  }
  return issues;
}

// Keep old copies editable. Compare individual support gaps, not a global
// count: repairing one side cannot buy a new violation somewhere else.
export function firstConflict(before, after) {
  if (!after.length || !before.length) return after[0];
  const previous = new Map(before.map((v) => [v.key, v.severity]));
  return after.find((v) => v.severity > (previous.get(v.key) || 0));
}

export function withTargets(issue, all) {
  if (!issue?.target) return issue;
  return {
    ...issue,
    targets: all.filter((v) => v.target && v.group === issue.group).map((v) => v.target),
  };
}
