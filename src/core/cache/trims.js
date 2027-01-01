import { idx, N, W, worldBounds } from '../island.js';
import { corners } from '../corners.js';
import { at, inBounds, unit, SurveyLimit } from './lattice.js';
import { navGrid } from './schema.js';
import { regionTypes } from './supports.js';

const directions = corners.slice(1, 5);
const close = (a, b) => Math.abs(a - b) < 1e-6;

// Missing blocks can still have a direct height sample at each support.
// Only nominate dry regions with known land and no water votes. Never
// use interpolation, provisional heights or these samples for river cuts.
function addLandSamples(cells, { regions, levels }) {
  const types = regionTypes(regions, cells.keys(), (i) => {
    const t = cells[i]?.type;
    return t === 0 ? 1 : t === 1 ? 2 : 0;
  });
  for (const [i, region] of regions.entries()) {
    const h = levels[i];
    if (cells[i] || types[region] !== 1 || h < 0 || h > 7) continue;
    const x = worldBounds[0] + (i % W),
      z = worldBounds[3] - Math.floor(i / W);
    cells[i] = { x, z, h, type: 0, sampled: true };
  }
}

function exteriorCorners(floors, supports) {
  const cells = new Array(N),
    proposals = [],
    byCell = new Map(),
    outer = new Set();
  for (const floor of floors) {
    if (!floor?.heights) continue;
    for (let j = 0; j < 4; j++) {
      const x = floor.x + (j % 2),
        z = floor.z + (j >> 1) - 1;
      if (inBounds(x, z)) cells[idx(x, z)] = { x, z, h: floor.heights[j], type: floor.flags[j] };
    }
  }
  if (supports) addLandSamples(cells, supports);
  for (const cell of cells) {
    if (!cell || cell.type === 3) continue;
    const { x, z, h, type } = cell;
    const here = (u, v) => at(cells, x + u, z + v);
    const outside = (c) => c && (type === 1 ? !c.sampled && c.type === 0 && c.h === h : c.h < h);
    const inside = (c) => c?.type === type && !c.sampled && c.h === h;
    for (const [turn, [dx, dz]] of directions.entries()) {
      const a = here(dx, 0),
        b = here(0, dz),
        c = here(dx, dz);
      if (!outside(a) || !outside(b)) continue;
      const i = idx(x, z);
      if (!cell.sampled && !a.sampled && !b.sampled) outer.add(i);
      // A ridge only needs the two exposed sides. The opposite sides
      // may themselves face downhill, or lie outside the recorded blocks.
      // River cuts still require a continuous level body of water.
      const bank = type === 1;
      const backed = inside(here(-dx, 0)) && inside(here(0, -dz));
      if (!outside(c) || (bank && !backed)) continue;
      const sampled = [cell, a, b, c].some((p) => p.sampled);
      const dry = !bank && [a, b, c].every((p) => p.type === 0 && p.h === h - 1);
      if (sampled && !dry) continue;
      if (proposals.length >= 4096) throw new SurveyLimit();
      const v = {
        x,
        z,
        h,
        dx,
        dz,
        turn: turn + 1,
        bank,
        sampled,
        isolated: !sampled && backed,
        dry,
        x0: (x - 0.5) * unit,
        z0: (z + 0.5) * unit,
        edges: [[], []],
        faces: [[], []],
      };
      proposals.push(v);
      if (!byCell.has(i)) byCell.set(i, []);
      byCell.get(i).push(v);
    }
  }
  for (const v of proposals) {
    if (!v.isolated) continue;
    for (let u = -1; u <= 1; u++)
      for (let w = -1; w <= 1; w++) {
        if (!u && !w) continue;
        const p = at(cells, v.x + u, v.z + w);
        if (!p || p.sampled || outer.has(idx(p.x, p.z))) v.isolated = false;
      }
  }
  return { proposals, byCell };
}

// Coordinates below are in twelfths of a floor cell. Check three normal
// distances along the proposed diagonal, in each surface independently.
function diagonal(edges, span) {
  const positions = [-span, 0, span];
  return positions.every((p) =>
    edges.some(([x, z, u, v]) => {
      const start = (x - z) / Math.SQRT2,
        end = (u - v) / Math.SQRT2;
      if (start === end) return false;
      const f = (p - start) / (end - start);
      return (
        f >= -1e-7 && f <= 1.0000001 && Math.abs(x + z + f * (u + v - x - z)) / Math.SQRT2 <= 2
      );
    }),
  );
}

// Intersect a polygon with the outward bisector. Keep only intervals, not
// tangencies. The exposed top and the foot must agree with the outline.
function profile(v, layer) {
  let upper, lower;
  for (const { points, level, plain } of v.faces[layer]) {
    const hits = [];
    for (const [j, [x, z]] of points.entries()) {
      const [u, w] = points.at(j - 1);
      if (x === z) hits.push(x);
      if ((x - z) * (u - w) < 0) hits.push(x + ((u - x) * (x - z)) / (x - z - u + w));
    }
    if (hits.length < 2) continue;
    const start = Math.min(...hits),
      end = Math.max(...hits);
    if (end < -3 || start > 11 || close(start, end)) continue;
    if (level === v.h - 1 && end >= 0 && (!lower || start < lower.start)) lower = { start, plain };
    if (level === v.h && start <= 3 && (!upper || end > upper.end)) upper = { end, plain };
  }
  if (!lower?.plain || !upper?.plain || upper.end >= lower.start) return null;
  let foot = Infinity,
    top = -Infinity;
  for (const [x, z, u, w] of v.edges[layer]) {
    const d = u - w - x + z;
    if (!d) continue;
    const f = (z - x) / d;
    if (f < -1e-6 || f > 1.000001) continue;
    const t = x + f * (u - x);
    if (t >= 3.5 && t <= 11) foot = Math.min(foot, t);
    if (Math.abs(t) < 3.5) top = Math.max(top, t);
  }
  return close(foot, lower.start) && close(top, upper.end) ? foot : null;
}

// On a one-level, isolated south-facing ledge, check both the end of the
// lower horizontal edge and four probes directly on the lower polygons.
function endpoint(v, layer, wall) {
  const spans = [];
  for (const [x, z, u, w] of v.edges[layer])
    if (z === wall && w === wall) spans.push([Math.min(x, u), Math.max(x, u)]);
  const runs = [];
  for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
    const last = runs.at(-1);
    if (last && last[1] >= start) last[1] = Math.max(last[1], end);
    else runs.push([start, end]);
  }
  const match = runs.filter(([a, b]) => a <= -10 && b >= 0 && b <= 8);
  if (match.length !== 1) return null;
  const end = match[0][1];
  for (const u of [-9.5, 0.5, end - 0.25, end + 0.25]) {
    let first = Infinity,
      dry = false;
    for (const { points, flat, plain, level } of v.faces[layer]) {
      if (!flat || level !== v.h - 1) continue;
      const hits = [];
      for (const [j, [x, z]] of points.entries()) {
        const [a, b] = points.at(j - 1);
        if ((x - u) * (a - u) < 0) hits.push(z + ((u - x) * (b - z)) / (a - x));
      }
      if (hits.length < 2 || Math.max(...hits) <= 0) continue;
      const t = Math.min(...hits);
      if (t < first) {
        first = t;
        dry = plain;
      }
    }
    if (!dry || (u < end ? !close(first, wall) : first >= wall - 1e-7)) return null;
  }
  return end;
}

function mountain(v, slash) {
  if (!v.dry) return null;
  const a = profile(v, 0),
    b = profile(v, 1);
  if (a == null || b == null) return null;
  let shape = null;
  if (slash && Math.abs(a - 5.5) <= 0.500001 && Math.abs(b - 6) <= 0.500001) shape = v.turn;
  if (!slash && close(a, 7) && close(b, 7.5)) shape = v.turn + 4;
  if (!slash && close(a, 8) && close(b, 8.5)) shape = 0;
  if (!v.isolated || v.dz !== -1) return shape;
  const ends = [];
  for (const wall of [9, 10]) {
    const end = endpoint(v, 0, wall);
    if (end !== null && end === endpoint(v, 1, wall + 1)) ends.push(end);
  }
  if (ends.length !== 1) return shape;
  const [end] = ends;
  const measured = [1, 2].includes(end)
    ? v.turn + 4
    : [3, 4].includes(end)
      ? v.turn
      : [6, 7].includes(end)
        ? 0
        : null;
  if (measured === null) return shape;
  if (shape !== null && shape !== measured) return null;
  return measured === 0 ? shape : measured;
}

export function trimSurvey(cells, supports) {
  const { proposals, byCell } = exteriorCorners(cells, supports);
  let budget = 150000;
  return {
    polygon(side, type, poly, scan) {
      if (!proposals.length) return;
      scan(poly, unit, true, (i) => {
        const list = byCell.get(i);
        if (!list) return;
        const level = Math.round(poly[0][2] / navGrid.step);
        const flat = poly.every((p) => Math.abs(p[2] / navGrid.step - level) < 0.11);
        for (const v of list) {
          if (!v.dry) continue;
          if (--budget < 0) throw new SurveyLimit();
          const points = poly.map(([x, z]) => [(x - v.x0) * v.dx, (z - v.z0) * v.dz]);
          v.faces[side].push({ points, level, flat, plain: type === 3 && flat });
        }
      });
    },
    segment(side, a, b, scan) {
      if (!proposals.length) return;
      scan([a, b], unit, true, (i) => {
        const list = byCell.get(i);
        if (!list) return;
        for (const v of list) {
          if (!v.dry && !v.bank) continue;
          if (--budget < 0) throw new SurveyLimit();
          v.edges[side].push([
            (a[0] - v.x0) * v.dx,
            (a[1] - v.z0) * v.dz,
            (b[0] - v.x0) * v.dx,
            (b[1] - v.z0) * v.dz,
          ]);
        }
      });
    },
    results() {
      const trims = [];
      for (const v of proposals) {
        // At a narrow tip the neighbouring cut can end the walkable
        // summit early. Keep all three probes on the shorter span.
        const list = byCell.get(idx(v.x, v.z));
        const multiple = list.length > 1;
        // A provisional neighbour must never change a fully observed profile.
        const short =
          multiple && (v.sampled || list.some((other) => other !== v && !other.sampled));
        const span = (0.21 * unit) / (short ? 2 : 1);
        const slash = v.edges.every((edges) => diagonal(edges, span));
        if (v.bank && !slash) continue;
        const { x, z, turn, isolated } = v;
        const corner = v.bank ? turn : mountain(v, slash);
        trims.push({
          kind: v.bank ? 'bank' : 'ridge',
          x,
          z,
          turn,
          isolated,
          multiple,
          sampled: v.sampled,
          ...(corner === null && { reason: v.dry ? '轮廓不足以确认' : '临水或落差不符' }),
          corner,
          level: v.h + 1,
        });
      }
      return trims;
    },
  };
}
