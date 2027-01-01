import { navGrid, layers } from './schema.js';
import { at, latticePoint, SurveyLimit, windowScan } from './lattice.js';
import { outlines } from './residences.js';
import { trimSurvey } from './trims.js';
import { sampleSupports } from './supports.js';
import { plantSurvey } from './vegetation.js';

const bank = 1 << layers.indexOf('RiverBank');
const height = (p) => (p?.y === undefined ? null : Math.round(p.y / navGrid.step));

// Two banks, a level strip between them and evidence of a drop at every
// interior centre. A missing flank can never count as a drop.
export function crossings(cells) {
  const bridges = [];
  for (const p of cells) {
    const h = height(p);
    if (!(p?.marks & bank) || h === null || h < 0 || h > 7) continue;
    for (const [dx, dz] of [
      [1, 0],
      [0, 1],
    ]) {
      const get = (n, t = 0) => at(cells, p.x + dx * n - dz * t, p.z + dz * n + dx * t);
      let distance = 1,
        paired = false;
      while (height(get(distance)) === h && !(get(distance).marks & bank)) {
        const flanks = [height(get(distance, 1)), height(get(distance, -1))];
        if (flanks.every((v) => v === null) || flanks.some((v) => v !== null && v >= h)) break;
        if (flanks.every((v) => v !== null)) paired = true;
        distance++;
      }
      const end = get(distance);
      if (!paired || !(end?.marks & bank) || height(end) !== h) continue;
      bridges.push({
        kind: 'bridge',
        x: (p.x + end.x) / 2,
        z: (p.z + end.z) / 2,
        axis: dx ? 'x' : 'z',
        span: distance - 1,
        level: h + 1,
      });
    }
  }
  return bridges;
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
  let trims;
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
    }
    limited(() => {
      if (!faces || vertices.length > 200000 || triangles.length > 100000) throw new SurveyLimit();
      if (side === 0) trims = trimSurvey(cells, result.supports);
      const points = vertices.map(latticePoint),
        scan = windowScan();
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
