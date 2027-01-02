import { heightSource, idx, W } from '../island.js';
import { nearShore, onLand } from '../rules.js';
import { bridgeLengths, structureBounds } from '../structures.js';
import { crossingModel } from './features.js';

// A deck can hide the underlying surface. Its own navigation height says
// nothing about water. Collect only holes in an otherwise measured channel
// between dry, connected banks. Never replace a measured support or road.
function gaps(island, supports, p) {
  const d = p.span + 2;
  const h = p.level - 1;
  if (p.raised || !bridgeLengths.includes(d) || !Number.isInteger(h) || h < 0 || h > 7) return;
  const { shapes, sources } = island;
  const { regions, levels } = supports;
  const [l, r, b, t] = structureBounds(crossingModel(p, 1, d, 0));
  const east = p.axis === 'x';
  const region = regions[idx(l, b)];
  if (!region) return;
  const holes = [];
  for (let row = 0; row < 2; row++) {
    let observed = 0;
    for (let n = 0; n <= d; n++) {
      const x = east ? l + n : l + row,
        z = east ? b + row : b + n;
      const i = idx(x, z);
      if (x > r || z > t || !onLand(island, x, z) || shapes[3 * i] !== 3 || nearShore(shapes, i))
        return;
      const material = shapes[3 * i + 1];
      if (n === 0 || n === d) {
        if (
          ![heightSource.corner, heightSource.land].includes(sources[i]) ||
          material === 3 ||
          shapes[3 * i + 2] !== h ||
          levels[i] !== h ||
          regions[i] !== region
        )
          return;
      } else if (knownWater(island, i, h)) {
        observed++;
      } else if (sources[i] === heightSource.uncovered && !material && !regions[i]) {
        holes.push(i);
      } else return;
    }
    if (observed * 2 < d - 1) return;
  }
  return holes;
}

function knownWater({ shapes, sources }, i, h) {
  return (
    (sources[i] === heightSource.corner || sources[i] === heightSource.water) &&
    shapes[3 * i] === 3 &&
    shapes[3 * i + 1] === 3 &&
    shapes[3 * i + 2] === h
  );
}

// Require same-level water on both sides of a one- or two-cell gap,
// including an original corner. Do not chain inferred water along a river.
export function resolveBridgeWater(island, survey) {
  if (!survey?.measured || !survey.bankKnown || !survey.supports) return;
  const { shapes, sources } = island;
  const candidates = new Map();
  for (const p of survey.bridges ?? []) {
    for (const i of gaps(island, survey.supports, p) ?? []) {
      const step = p.axis === 'x' ? W : 1;
      candidates.set(i, { step, h: p.level - 1 });
    }
  }
  for (const [i, { step, h }] of candidates) {
    const edge = (delta) => {
      const next = candidates.get(i + delta);
      return i + delta * (next?.step === step && next.h === h ? 2 : 1);
    };
    const a = edge(-step),
      b = edge(step);
    if (b - a > 3 * step || !knownWater(island, a, h) || !knownWater(island, b, h)) continue;
    if (sources[a] !== heightSource.corner && sources[b] !== heightSource.corner) continue;
    shapes[3 * i + 1] = 3;
    shapes[3 * i + 2] = h;
    sources[i] = heightSource.bridgeWater;
  }
}
