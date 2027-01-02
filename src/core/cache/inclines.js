import { navGrid } from './schema.js';
import { N } from '../island.js';
import { at, inBounds, unit, windowScan, SurveyLimit } from './lattice.js';

const directions = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
];
const profile = [0, 0.25, 0.75, 1];
const tolerance = [0.12, 0.15, 0.15, 0.12];

// Anchor at the first interior floor centre. A missing endpoint must not
// move the footprint, reverse the incline, or change its inferred level.
function readRamp(cells, x, z, turn, h, probe = false) {
  const [dx, dz] = directions[turn];
  if (h < 0 || h > 6 || !inBounds(x - dx, z - dz) || !inBounds(x + 2 * dx, z + 2 * dz)) return;
  const missing = [];
  let prev = -Infinity,
    maxError = 0;
  for (let i = 0; i < 4; i++) {
    const y = at(cells, x + (i - 1) * dx, z + (i - 1) * dz)?.y;
    if (y === undefined) {
      missing.push(i);
      continue;
    }
    const value = y / navGrid.step - h,
      error = Math.abs(value - profile[i]);
    if (!Number.isFinite(value) || error > tolerance[i] || value - prev < 0.075) return;
    maxError = Math.max(maxError, error);
    prev = value;
  }
  // With one gap demand closer agreement. Never substitute side samples
  // for a contradictory centre or replace a complete centre trace.
  if (!probe && (missing.length > 1 || (missing.length && maxError > 0.08))) return;
  if (probe && !missing.length) return;
  return {
    kind: 'ramp',
    x: x + 0.5 * dx,
    z: z + 0.5 * dz,
    turn,
    axis: dx ? 'x' : 'z',
    span: 2,
    level: h + 1,
    ...(missing.length && { missing }),
    ...(probe && { probe: true }),
  };
}

export function inclines(cells, probes) {
  const ramps = new Map();
  function add(x, z, turn, h, probe) {
    const ramp = readRamp(cells, x, z, turn, h, probe);
    if (ramp) ramps.set([x, z, turn, h].join('/'), ramp);
  }
  for (const p of cells) {
    if (!Number.isFinite(p?.y)) continue;
    const value = p.y / navGrid.step,
      h = Math.floor(value),
      fraction = value - h;
    if (h < 0 || h > 6 || fraction < 0.14 || fraction > 0.86) continue;
    const second = fraction > 0.5;
    if (Math.abs(fraction - (second ? 0.75 : 0.25)) > 0.15) continue;
    for (const [turn, [dx, dz]] of directions.entries()) {
      if (second && at(cells, p.x - dx, p.z - dz)?.y !== undefined) continue;
      add(second ? p.x - dx : p.x, second ? p.z - dz : p.z, turn, h, false);
    }
  }
  for (const { x, z, turn, h } of probes ?? []) add(x, z, turn, h, true);
  return [...ramps.values()];
}

// Sample a quarter tile to either side of the centre line. Both navigation
// surfaces must show the same five ascending points on the same side.
// Only inclined triangles can contribute. Two disconnected flat ledges
// cannot manufacture the two intermediate heights of a ramp.
export function slopeTraces(points, triangles, first) {
  const scan = windowScan();
  const traces = new Map();
  for (const [i, j, k] of triangles) {
    const [x0, z0, y0] = points[i],
      [x1, z1, y1] = points[j],
      [x2, z2, y2] = points[k];
    if (y0 === y1 && y0 === y2) continue;
    const a = x1 - x0,
      b = z1 - z0,
      c = x2 - x0,
      d = z2 - z0;
    const det = a * d - b * c;
    if (!det) continue;
    const scale = unit / (navGrid.step * det);
    const gx = ((y1 - y0) * d - (y2 - y0) * b) * scale;
    const gz = ((y2 - y0) * a - (y1 - y0) * c) * scale;
    const turn = Math.abs(gx) > Math.abs(gz) ? (gx > 0 ? 1 : 3) : gz > 0 ? 0 : 2;
    const [dx, dz] = directions[turn];
    if (Math.abs(dx * gx + dz * gz - 0.5) > 0.15 || Math.abs(dx * gz - dz * gx) > 0.08) continue;
    scan([points[i], points[j], points[k]], unit, false, (index, x, z) => {
      for (const side of [-1, 1])
        for (let n = 0; n <= 4; n++) {
          const u = unit * (x + (dx * n - dz * side) / 4) - x0;
          const v = unit * (z + (dz * n + dx * side) / 4) - z0;
          const s = (u * d - v * c) / det,
            t = (a * v - b * u) / det;
          if (s < 0 || t < 0 || s + t > 1 + 1e-8) continue;
          const base = y0 / navGrid.step + (gx * u + gz * v) / unit - 0.25 - n / 8;
          const h = Math.round(base);
          if (h < 0 || h > 6 || Math.abs(base - h) > 0.07) continue;
          const key = ((index * 4 + turn) * 7 + h) * 2 + Number(side > 0);
          if (first && !first.has(key)) continue;
          const trace = traces.get(key) ?? { x, z, turn, h, mask: 0 };
          trace.mask |= 1 << n;
          traces.set(key, trace);
          // Two side lanes per map cell already exceed a fully sloped
          // island. Cap memory even on many overlapping mesh layers.
          if (traces.size > N * 2) throw new SurveyLimit();
        }
    });
  }
  for (const [key, trace] of traces) if (trace.mask !== 31) traces.delete(key);
  return traces;
}
