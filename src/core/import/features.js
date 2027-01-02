import { heightSource, idx, W, H, fresh } from '../island.js';
import { corners } from '../corners.js';
import { flowerBeds } from '../cache/patterns.js';
import { inBounds } from '../cache/lattice.js';
import { isStructure, structureAnchor, structureBounds, structureLevel } from '../structures.js';
import { structureSupport } from '../rules.js';

export const isTree = ({ kind }) => kind === 'tree' || kind === 'arc';
export const isTrim = ({ kind }) => kind === 'ridge' || kind === 'notch' || kind === 'bank';
export const isPlantSite = (p) => isTree(p) || p.kind === 'low';
export const needsRampReview = (p) => p.kind === 'ramp' && !!(p.missing || p.neighbor);
export const featureKey = (p) =>
  [p.kind, p.x, p.z, isTrim(p) || p.kind === 'ramp' ? p.turn : p.axis].join('/');
const inland = (island, p) => {
  const x = Math.round(p.x),
    z = Math.round(p.z);
  return inBounds(x, z) && island.shapes[3 * idx(x, z)] === 3;
};

// A mountain profile uses the summit and the three outward supports.
// Recheck the resolved inland terrain, including after optional calibration.
export function ridgeGroundProblem(island, { kind, x, z, turn, level, sampled, inset }) {
  const [dx, dz] = corners[turn];
  const inner = kind === 'notch';
  for (const [u, v] of [
    [0, 0],
    [dx, 0],
    [0, dz],
    [dx, dz],
  ]) {
    const i = idx(x + u, z + v);
    const source = island.sources[i];
    // Probes from the low side meet the high notch owner. From a convex
    // summit they meet the low diagonal. Neither replaces a missing height.
    const measuredInside =
      inset && (inner ? !u && !v : u && v) && source === heightSource.uncovered;
    if (
      !inBounds(x + u, z + v) ||
      (source !== heightSource.corner &&
        !(sampled && (source === heightSource.land || measuredInside)))
    )
      return sampled ? '山角缺少可靠的干地支撑' : '缺少原始角点';
    const lower = inner ? u && v : u || v;
    const h = level - (lower ? 2 : 1);
    if (
      ((sampled || inner) && island.shapes[3 * i] !== 3) ||
      island.shapes[3 * i + 2] !== h ||
      [2, 3].includes(island.shapes[3 * i + 1])
    )
      return '山角周围的地基不符';
  }
  return '';
}

// Navigation reports the midpoint of the two inclined samples. The
// half-step tie in structureAnchor puts the last half tile on high ground.
export function crossingModel(p, w, d, offset) {
  const turn = p.kind === 'bridge' ? (p.axis === 'x' ? 1 : 0) : p.turn;
  const mid = { x: p.x + offset * [0, 1, 0, -1][turn], z: p.z + offset * [1, 0, -1, 0][turn] };
  if (p.kind === 'ramp' && w === 2 && Math.abs(p.neighbor?.offset) === 1)
    mid[turn % 2 ? 'z' : 'x'] += p.neighbor.offset / 2;
  const model = { kind: p.kind, style: 'wood', w, d, turn };
  return { ...model, ...structureAnchor(model, mid) };
}

// Test the dry, resolved footprint independently of the navigation trace.
// With incomplete traces the heights must not come from centre estimates.
export function rampGround(island, plan, p, w = 1) {
  const model = crossingModel(p, w, 3, 1);
  if (structureSupport(island, plan, true, model)) return false;
  const [l, r, b, t] = structureBounds(model);
  for (let x = l; x <= r; x++)
    for (let z = b; z <= t; z++) {
      const i = idx(x, z);
      if (island.shapes[3 * i] !== 3) return false;
      if (
        (p.missing || (w === 2 && p.neighbor?.missing)) &&
        ![heightSource.corner, heightSource.land, heightSource.fieldLand].includes(
          island.sources?.[i],
        )
      )
        return false;
    }
  return structureLevel(model, (x, z) => island.shapes[3 * idx(x, z) + 2]) + 1 === p.level;
}

// Parallel lanes can be a single wide stair or two narrow ramps. Let the
// user decide. At a run of three or more, show which neighbour a wide
// choice uses, preferring the next lane in increasing coordinate order.
function pairRamps(entries) {
  const lanes = new Map();
  for (const p of entries) if (p.kind === 'ramp') lanes.set(p.key, p);
  for (const p of lanes.values()) {
    const axis = p.turn % 2 ? 'z' : 'x';
    for (const offset of [1, -1]) {
      const other = lanes.get(featureKey({ ...p, [axis]: p[axis] + offset }));
      if (!other || other.level !== p.level || other.span !== p.span) continue;
      p.neighbor = { key: other.key, offset, missing: !!other.missing };
      break;
    }
  }
}

// Repeated flower beds only suggest a use for sites observed in the cache.
export function importFeatures(island, survey, houses = [], ignoredRoads = 0) {
  const marks = new Set();
  const plants = survey.plants.filter((p) => inland(island, p)).map((p) => ({ ...p }));
  const byCell = new Map();
  for (const p of plants) {
    const i = idx(p.x, p.z);
    byCell.set(i, p);
    if (isTree(p)) {
      p.suggestion = 'sapling';
    } else if (p.kind === 'low') {
      marks.add(i);
      p.unverifiedFarm = !survey.farmKnown;
    }
  }
  // Even if Farmland.bin is missing, paving and a repeated pattern are
  // observable. Keep unverifiedFarm on every site for explicit plot review.
  const beds = ignoredRoads ? [] : flowerBeds(island.shapes, marks);
  for (const bed of beds) {
    for (const i of bed.flowers)
      Object.assign(byCell.get(i), { plot: 'bed', suggestion: 'flower' });
    for (const i of bed.extra) byCell.get(i).plot = 'extra';
  }
  const obstacles = survey.obstacles.filter(
    (p) => inland(island, p) && !houses.some((h) => Math.hypot(h.x - p.x, h.z - p.z) < 0.25),
  );
  const trims = survey.trims.filter(
    (p) => (!p.sampled && p.kind !== 'notch') || !ridgeGroundProblem(island, p),
  );
  const shared = new Set(),
    seen = new Set();
  for (const p of trims) {
    const i = idx(p.x, p.z);
    if (seen.has(i)) shared.add(i);
    seen.add(i);
  }
  const ground = survey.ramps?.length ? fresh() : null;
  const ramps = (survey.ramps ?? []).filter((p) => rampGround(island, ground, p));
  const entries = [...trims, ...survey.bridges, ...ramps, ...plants, ...obstacles]
    .filter((p) => inland(island, p))
    .map((p) => ({
      ...p,
      ...(isTrim(p) && shared.has(idx(p.x, p.z)) && { multiple: true }),
      key: featureKey(p),
    }));
  pairRamps(entries);
  return { entries, beds, farmKnown: survey.farmKnown, bankKnown: survey.bankKnown };
}

export function defaultChoices(entries) {
  const result = new Map();
  for (const p of entries)
    if (isTrim(p) && p.corner) result.set(p.key, 'mark');
    else if (isStructure(p) && !needsRampReview(p)) result.set(p.key, 'auto');
  return result;
}

export function spanCells({ x, z, axis, span }) {
  if (
    !['x', 'z'].includes(axis) ||
    !Number.isInteger(span) ||
    span < 1 ||
    span > (axis === 'x' ? W : H)
  )
    return [];
  return Array.from({ length: span }, (_, i) => {
    const offset = i - (span - 1) / 2;
    return [x + (axis === 'x' ? offset : 0), z + (axis === 'z' ? offset : 0)];
  });
}
