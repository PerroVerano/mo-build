import { navGrid, layers } from './schema.js';
import { at, latticePoint, SurveyLimit, windowScan } from './lattice.js';
import { outlines } from './residences.js';
import { trimSurvey } from './trims.js';
import { sampleSupports } from './supports.js';
import { plantSurvey } from './vegetation.js';
import { inclines, slopeTraces } from './inclines.js';
export { inclines };

const bank = 1 << layers.indexOf('RiverBank');
const height = (p) => (Number.isFinite(p?.y) ? Math.round(p.y / navGrid.step) : null);

// The measured wide deck has a single raised centre line between the rails.
// Sample relative to the banks. Rounding each step separately would turn
// the middle into a different terrain level and lose the crossing.
function raisedDistance(get, h) {
  const rise = (n) => get(n)?.y / navGrid.step - h;
  const landing = (v) => v >= 0.18 && v < 0.5;
  if (!landing(rise(0))) return;
  let low = Infinity,
    high = -Infinity,
    paired = 0;
  for (let n = 1; n <= 6; n++) {
    const y = rise(n);
    if (get(n)?.marks & bank) {
      if (n < 3 || !landing(y) || low < Math.max(rise(0), y) + 0.1 || !paired) return;
      const outside = [rise(-1), rise(n + 1)].filter(Number.isFinite);
      if (outside.length && outside.every((v) => Math.abs(v) <= 0.14)) return n;
      return;
    }
    if (!(y >= 0.48 && y <= 0.72) || height(get(n, -1)) !== null || height(get(n, 1)) !== null)
      return;
    low = Math.min(low, y);
    high = Math.max(high, y);
    const sides = [height(get(n, -2)), height(get(n, 2))].filter((v) => v !== null);
    if (high - low > 0.12 || sides.some((v) => v >= h)) return;
    if (sides.length === 2) paired++;
  }
}

// Keep each bank-to-bank strip independent. Adjacent strips can share
// evidence of a drop outside the decks, but never supply each other's banks.
export function crossings(cells) {
  const rows = [];
  const starts = [new Map(), new Map()];
  for (const p of cells) {
    const h = height(p);
    if (!(p?.marks & bank) || h === null || h < 0 || h > 7) continue;
    for (const [dx, dz] of [
      [1, 0],
      [0, 1],
    ]) {
      const get = (n, t = 0) => at(cells, p.x + dx * n - dz * t, p.z + dz * n + dx * t);
      const raised = raisedDistance(get, h);
      if (raised) {
        rows.push({ p, end: get(raised), dx, h, distance: raised, raised: true, confirmed: true });
        continue;
      }
      let distance = 1;
      while (height(get(distance)) === h && !(get(distance).marks & bank)) distance++;
      const end = get(distance);
      if (distance < 2 || !(end?.marks & bank) || height(end) !== h) continue;
      const row = { p, end, dx, h, distance, get };
      starts[dx].set(p, row);
      rows.push(row);
    }
  }
  for (const { dx, h, distance, get, raised } of rows) {
    if (raised) continue;
    const neighbor = (offset) => {
      const row = starts[dx].get(get(0, offset));
      return row?.h === h && row.distance === distance ? row : null;
    };
    if (neighbor(-1)) continue;
    let width = 1;
    while (neighbor(width)) width++;
    let paired = false;
    for (let n = 1; n < distance; n++) {
      const flanks = [height(get(n, -1)), height(get(n, width))];
      if (flanks.every((v) => v === null) || flanks.some((v) => v !== null && v >= h)) {
        paired = false;
        break;
      }
      if (flanks.every((v) => v !== null)) paired = true;
    }
    if (paired) for (let i = 0; i < width; i++) neighbor(i).confirmed = true;
  }
  return rows
    .filter((row) => row.confirmed)
    .map(({ p, end, dx, distance, h, raised }) => ({
      kind: 'bridge',
      x: (p.x + end.x) / 2,
      z: (p.z + end.z) / 2,
      axis: dx ? 'x' : 'z',
      span: distance - 1,
      level: h + 1,
      ...(raised && { raised }),
    }));
}

export function startSurvey(cells, seen, warnings) {
  const result = {
    farmKnown: seen.has(5),
    bankKnown: seen.has(100),
    bridges: [],
    trims: [],
    plants: [],
    obstacles: [],
  };
  let trims, slopes;
  const vegetation = plantSurvey(cells);
  function limited(fn) {
    if (result.limited) return;
    try {
      fn();
    } catch (error) {
      if (!(error instanceof SurveyLimit)) throw error;
      result.limited = true;
      warnings.push('寻路轮廓过于复杂，已跳过修边和植被分析');
    }
  }
  function surface(side, vertices, triangles, faces) {
    if (side === 0) {
      result.supports = sampleSupports(vertices, triangles);
      if (!result.supports) warnings.push('寻路网格过于复杂，已沿用格心估算');
      result.bridges = crossings(cells);
      const ramps = inclines(cells);
      if (ramps.length) result.ramps = ramps;
    }
    limited(() => {
      if (!faces || vertices.length > 200000 || triangles.length > 100000) throw new SurveyLimit();
      if (side === 0) trims = trimSurvey(cells, result.supports);
      const points = vertices.map(latticePoint),
        scan = windowScan();
      // This optional pass has its own budget. A crowded slope mesh must
      // not discard centre readings, trims, or vegetation.
      try {
        if (!side) slopes = slopeTraces(points, triangles);
        else if (slopes?.size) {
          const both = slopeTraces(points, triangles, slopes);
          if (both.size) result.ramps = inclines(cells, both.values());
        }
      } catch (error) {
        if (!(error instanceof SurveyLimit)) throw error;
        warnings.push('坡面过于复杂，仅使用格心识别坡道');
      }
      for (const { ids, type } of faces) {
        const poly = ids.map((i) => points[i]);
        trims.polygon(side, type, poly, scan);
        if (type === 4) vegetation.polygon(side, poly, scan);
      }
      const loops = outlines(
        vertices,
        faces.map((p) => p.ids),
        (a, b) => {
          trims.segment(side, a, b, scan);
          vegetation.segment(side, a, b, scan);
        },
      );
      if (!loops) throw new SurveyLimit();
      vegetation.outlines(loops);
      if (side === 1) {
        const plants = vegetation.results();
        result.trims = trims.results();
        Object.assign(result, plants);
      }
    });
  }
  return { surface, result };
}
