import { idx, N, W, worldBounds } from '../island.js';
import { corners } from '../corners.js';
import { at, inBounds, unit, SurveyLimit } from './lattice.js';
import { navGrid } from './schema.js';
import { regionTypes } from './supports.js';

const directions = corners.slice(1, 5);
const close = (a, b) => Math.abs(a - b) < 1e-6;
const fullSpan = 0.21 * unit;

function groundProblem(h, outside) {
  if (outside.some((p) => p.type === 1)) return '山角临水';
  if (outside.some((p) => p.type !== 0)) return '山脚缺少干地';
  if (outside.some((p) => p.h !== outside[0].h)) return '山脚高度不一致';
  return outside[0].h === h - 1 ? '' : '落差超过一层';
}

// An obstacle can cover the far tile (low for an outer cut, high for a
// notch). Only look inside it if the adjacent supports share a dry surface.
function missingCentre(supports, types, a, b) {
  if (!supports) return false;
  const { regions, levels } = supports;
  const i = idx(a.x, a.z),
    j = idx(b.x, b.z);
  return (
    !regions[idx(a.x, b.z)] &&
    types[regions[i]] === 1 &&
    regions[i] === regions[j] &&
    levels[i] === a.h &&
    levels[j] === b.h
  );
}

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
  return types;
}

function surveyCorners(floors, supports) {
  const cells = new Array(N),
    proposals = [],
    notches = [],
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
  const types = supports && addLandSamples(cells, supports);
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
      // Probe a notch from the low tile. The player clicks the opposite
      // high tile and the direction is reversed when reporting the cut.
      if (type === 0 && a?.type === 0 && b?.type === 0 && a.h === h + 1 && b.h === h + 1) {
        if (c ? c.type !== 0 || c.h !== h + 1 : !missingCentre(supports, types, a, b)) continue;
        if (proposals.length + notches.length >= 4096) throw new SurveyLimit();
        notches.push({
          x: x + dx,
          z: z + dz,
          dx,
          dz,
          h: h + 1,
          turn: ((turn + 2) % 4) + 1,
          inner: true,
          sampled: !c || [cell, a, b, c].some((p) => p.sampled),
          inset: !c,
          dry: true,
          x0: (x - 0.5) * unit,
          z0: (z + 0.5) * unit,
          edges: [[], []],
          faces: [[], []],
        });
        continue;
      }
      if (!outside(a) || !outside(b)) continue;
      const i = idx(x, z);
      if (!cell.sampled && !a.sampled && !b.sampled) outer.add(i);
      // A ridge only needs the two exposed sides. The opposite sides
      // may themselves face downhill, or lie outside the recorded blocks.
      // River cuts still require a continuous level body of water.
      const bank = type === 1;
      const backed = inside(here(-dx, 0)) && inside(here(0, -dz));
      const inset =
        !c && type === 0 && !groundProblem(h, [a, b]) && missingCentre(supports, types, a, b);
      if ((!inset && !outside(c)) || (bank && !backed)) continue;
      const sampled = inset || [cell, a, b, c].some((p) => p.sampled);
      const problem = bank || inset ? '' : groundProblem(h, [a, b, c]);
      const dry = !bank && !problem;
      if (sampled && !dry) continue;
      if (proposals.length + notches.length >= 4096) throw new SurveyLimit();
      const v = {
        x,
        z,
        h,
        dx,
        dz,
        turn: turn + 1,
        bank,
        inset,
        sampled,
        isolated: !sampled && backed,
        dry,
        problem,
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
  // Keep inner measurements independent of the number and isolation
  // of convex corners. Only the spatial query is shared.
  const probes = new Map(byCell);
  for (const n of notches) {
    const i = idx(n.x - n.dx, n.z - n.dz);
    probes.set(i, [...(probes.get(i) ?? []), n]);
  }
  return { proposals, byCell, notches, probes };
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

// Sample the outward bisector or a parallel line x - z = offset.
// Project both hits back onto the bisector so the three slices are comparable.
function profile(v, layer, offset = 0) {
  let near, far;
  const from = v.inner ? v.h - 1 : v.h,
    to = v.inner ? v.h : v.h - 1;
  // At 10/12 of a tile, even the two flanking samples are wholly
  // inside the diagonal tile. Its centre at 12/12 may be unwalkable.
  const probe = 10;
  const spans = v.inset ? [] : null;
  for (const { points, level, plain, flat } of v.faces[layer]) {
    const hits = [];
    for (const [j, [x, z]] of points.entries()) {
      const [u, w] = points.at(j - 1);
      const a = x - z - offset,
        b = u - w - offset;
      if (!a) hits.push(x);
      if (a * b < 0) hits.push(x + ((u - x) * a) / (a - b));
    }
    if (hits.length < 2) continue;
    const start = Math.min(...hits) - offset / 2,
      end = Math.max(...hits) - offset / 2;
    if (end < -3 || start > 11 || close(start, end)) continue;
    if (spans && start <= probe && end >= 0) spans.push({ start, end, dry: plain && level === to });
    if (level === to && end >= 0 && (!far || start < far.start)) far = { start, plain };
    if (level === from && start <= 3 && (!near || end > near.end)) near = { end, plain, flat };
  }
  if (!far?.plain || !near?.flat || near.end >= far.start) return null;
  if (spans) {
    // A single hit inside the far tile could be on a separate patch.
    // Walk the actual faces, including seams without an outline segment.
    let covered = far.start;
    for (const span of spans.sort((a, b) => a.start - b.start)) {
      if (span.end <= far.start) continue;
      if (!span.dry || span.start > covered + 1e-6) return null;
      covered = Math.max(covered, span.end);
    }
    if (covered < probe || far.start >= probe) return null;
  }
  // A non-plain polygon can terminate exactly at the vertex shared by
  // two plain faces. Both one-sided limits must give the same boundary.
  if (!near.plain) {
    if (offset || !close(near.end, 0)) return null;
    for (const shift of [-0.0001, 0.0001]) {
      const hit = profile(v, layer, shift);
      if (!hit || Math.abs(hit.near) > 0.001 || Math.abs(hit.far - far.start) > 0.001) return null;
    }
  }
  let end = -Infinity,
    start = Infinity;
  for (const [x, z, u, w] of v.edges[layer]) {
    const d = u - w - x + z;
    if (!d) continue;
    const f = (z - x + offset) / d;
    if (f < -1e-6 || f > 1.000001) continue;
    const t = x + f * (u - x) - offset / 2;
    if (v.inset && t > far.start + 1e-6 && t < probe) return null;
    if (t >= 3.5 && t <= 11) start = Math.min(start, t);
    if (Math.abs(t) < 3.5) end = Math.max(end, t);
  }
  return close(start, far.start) && close(end, near.end) ? { near: end, far: start } : null;
}

function mountainProfile(v, layer, offset = 0) {
  const hit = profile(v, layer, offset);
  return hit && { top: hit.near, foot: hit.far };
}

// Check the end of a straight lower edge and four probes on the low ground.
function endpoint(v, layer, wall, vertical) {
  const spans = [];
  const i = vertical ? 1 : 0,
    j = 1 - i;
  for (const edge of v.edges[layer]) {
    const x = edge[i],
      z = edge[j],
      u = edge[i + 2],
      w = edge[j + 2];
    if (z === wall && w === wall) spans.push([Math.min(x, u), Math.max(x, u)]);
  }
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
      for (const [k, point] of points.entries()) {
        const prev = points.at(k - 1);
        const x = point[i],
          z = point[j],
          a = prev[i],
          b = prev[j];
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

function commonTurn(v, vertical = false) {
  const ends = [];
  for (const wall of [9, 10]) {
    const end = endpoint(v, 0, wall, vertical);
    if (end !== null && end === endpoint(v, 1, wall + 1, vertical)) ends.push({ wall, end });
  }
  return ends.length === 1 ? ends[0] : null;
}

// The measured bevel between two perpendicular walls has offsets 4 and
// 5, in either order. A rounded foot can share both endpoints, but bends
// between them. Require the actual connecting edge in both meshes.
function joinedWalls(v) {
  const horizontal = commonTurn(v),
    vertical = commonTurn(v, true);
  if (!horizontal || !vertical) return false;
  const x = horizontal.end,
    z = vertical.end;
  if (Math.min(x, z) !== 4 || Math.max(x, z) !== 5) return false;
  return v.edges.every((edges, layer) => {
    const a = horizontal.wall + layer,
      b = vertical.wall + layer;
    return edges.some(
      ([p, q, r, s]) =>
        (p === x && q === a && r === b && s === z) || (r === x && s === a && p === b && q === z),
    );
  });
}

const straightFoot = (a, b) =>
  Math.abs(a.foot - 5.5) <= 0.500001 && Math.abs(b.foot - 6) <= 0.500001;

// A rounded bump on a diagonal run can have the same central readings as
// an isolated bevel. Require a directly measured parallel cut next to it.
// Never use refined cuts as evidence for further cuts.
function adjacentSlopes(v, byCell) {
  let count = 0;
  for (const step of [-1, 1]) {
    const x = v.x + step * v.dx,
      z = v.z - step * v.dz;
    if (!inBounds(x, z)) continue;
    const list = byCell.get(idx(x, z))?.filter((p) => !p.inset);
    if (list?.length !== 1) continue;
    const other = list[0];
    if (!other.dry || other.h !== v.h || other.turn !== v.turn || (other.sampled && !v.sampled))
      continue;
    const a = mountainProfile(other, 0),
      b = mountainProfile(other, 1);
    if (a && b && straightFoot(a, b) && other.edges.every((edges) => diagonal(edges, fullSpan)))
      count++;
  }
  return count;
}

// Simplified outlines can shift the foot at the ends of a run. Check the
// actual upper and lower polygons at all six probes for borderline readings.
function refine(v, a, b, slash, byCell) {
  if (a.foot < 5 || b.foot < 5.5 || a.foot > 7 || b.foot > 7.5) return null;
  const offset = fullSpan * Math.SQRT2;
  let straight = true,
    matched = true;
  for (const shift of [-offset, 0, offset]) {
    const first = shift ? mountainProfile(v, 0, shift) : a,
      second = shift ? mountainProfile(v, 1, shift) : b;
    if (!first || !second) return null;
    const gap = second.foot - first.foot;
    if (
      gap <= 0 ||
      gap > 1.5 ||
      Math.abs(first.foot - a.foot) > 1 ||
      Math.abs(second.foot - b.foot) > 1
    )
      return null;
    // One eighth of a tile per axis, including the two flanks.
    if (Math.abs(first.top) > 1.5 || Math.abs(second.top) > 1.5) straight = false;
    if (gap > 1) matched = false;
  }
  if (!straight) {
    if (
      !slash &&
      matched &&
      close(a.top, 2) &&
      b.top >= 0.5 &&
      b.top <= 1.5 &&
      a.foot > 6.5 &&
      b.foot > 7 &&
      adjacentSlopes(v, byCell)
    )
      return v.turn + 4;
    return null;
  }
  const near = a.foot <= 6.5 && b.foot <= 7;
  if (near && matched) return v.turn;
  // If one foot is unusually far out, require the two lower contours
  // to turn at the same point on a straight wall as well.
  if (!near && !(matched && slash && a.foot > 6.5 && a.foot < 7 && b.foot < 7.5)) return null;
  const ends = [commonTurn(v)?.end, commonTurn(v, true)?.end];
  if (ends.some((end) => [1, 2, 6, 7].includes(end))) return null;
  return ends.some((end) => end === 3 || end === 4) ? v.turn : null;
}

function mountain(v, slash, multiple, byCell) {
  if (!v.dry) return null;
  const a = mountainProfile(v, 0),
    b = mountainProfile(v, 1);
  if (!a || !b) {
    v.problem = '山顶或山脚缺少可靠轮廓';
    return null;
  }
  let shape = null;
  if (slash && straightFoot(a, b)) shape = v.turn;
  if (!slash && close(a.foot, 7) && close(b.foot, 7.5)) shape = v.turn + 4;
  if (!slash && close(a.foot, 8) && close(b.foot, 8.5)) shape = 0;
  if (v.inset) {
    if (!shape || multiple || adjacentSlopes(v, byCell) !== 2) return null;
    const span = fullSpan * Math.SQRT2;
    return [-span, span].every((shift) => profile(v, 0, shift) && profile(v, 1, shift))
      ? shape
      : null;
  }
  // Only isolated south-facing ledges have a standalone endpoint calibration.
  if (v.isolated && v.dz === -1) {
    const end = commonTurn(v)?.end;
    if ([6, 7].includes(end)) return shape === 0 ? 0 : null;
    if ([1, 2, 3, 4].includes(end)) {
      const measured = end <= 2 ? v.turn + 4 : v.turn;
      return shape !== null && shape !== measured ? null : measured;
    }
  }
  if (shape !== null || multiple) return shape;
  if (close(a.top, 2) && close(b.top, 1) && joinedWalls(v)) return v.turn;
  return refine(v, a, b, slash, byCell);
}

// For an inward bevel the foot passes the low cell centre and the
// summit starts about half a tile further in. Reject the longer runs
// around square recesses. An arc cannot yet be identified reliably.
function straightNotch(v) {
  for (const layer of [0, 1]) {
    const hits = [-2, 0, 2].map((offset) => profile(v, layer, offset));
    if (
      hits.some(
        (p) =>
          !p ||
          Math.abs(p.near) > 1.000001 ||
          p.far < 4.5 + layer / 2 - 1e-6 ||
          p.far > 6 + layer / 2 + 1e-6,
      )
    )
      return false;
    const tops = hits.map((p) => p.far);
    if (Math.max(...tops) - Math.min(...tops) > 1.000001) return false;
  }
  return true;
}

export function trimSurvey(cells, supports) {
  const { proposals, byCell, notches, probes } = surveyCorners(cells, supports);
  let budget = 150000;
  return {
    polygon(side, type, poly, scan) {
      if (!probes.size) return;
      scan(poly, unit, true, (i) => {
        const list = probes.get(i);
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
      if (!probes.size) return;
      scan([a, b], unit, true, (i) => {
        const list = probes.get(i);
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
        const multiple = list.filter((p) => !p.inset).length > 1;
        if (v.inset && list.length > 1) continue;
        // A provisional neighbour must never change a fully observed profile.
        const short =
          multiple && (v.sampled || list.some((other) => other !== v && !other.sampled));
        const span = fullSpan / (short ? 2 : 1);
        const slash = v.edges.every((edges) => diagonal(edges, span));
        if (v.bank && !slash) continue;
        const { x, z, turn, isolated } = v;
        const corner = v.bank ? turn : mountain(v, slash, multiple, byCell);
        if (v.inset && !corner) continue;
        trims.push({
          kind: v.bank ? 'bank' : 'ridge',
          x,
          z,
          turn,
          isolated,
          multiple,
          sampled: v.sampled,
          ...(v.inset && { inset: true }),
          ...(corner === null && { reason: v.problem || '轮廓不足以区分形状' }),
          corner,
          level: v.h + 1,
        });
      }
      const shoulders = new Set(
        trims
          .filter((p) => p.kind === 'ridge' && p.corner === p.turn && !p.inset)
          .map((p) => [p.x, p.z, p.turn, p.level].join('/')),
      );
      for (const v of notches) {
        if (!straightNotch(v)) continue;
        const { x, z, turn, sampled } = v;
        if (
          v.inset &&
          (!shoulders.has([x - v.dx, z, turn, v.h + 1].join('/')) ||
            !shoulders.has([x, z - v.dz, turn, v.h + 1].join('/')))
        )
          continue;
        trims.push({
          kind: 'notch',
          x,
          z,
          turn,
          corner: turn,
          level: v.h + 1,
          sampled,
          ...(v.inset && { inset: true }),
        });
      }
      return trims;
    },
  };
}
