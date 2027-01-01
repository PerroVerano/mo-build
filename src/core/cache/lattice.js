import { idx, worldBounds } from '../island.js';
import { navGrid } from './schema.js';

export const unit = navGrid.scale * navGrid.step;
const [west, east, south, north] = worldBounds;
export const inBounds = (x, z) => x >= west && x <= east && z >= south && z <= north;
export const at = (cells, x, z) => (inBounds(x, z) ? cells[idx(x, z)] : undefined);

export function latticePoint([x, y, z]) {
  return [
    Math.round((x / navGrid.step + navGrid.originX) * unit),
    Math.round((z / navGrid.step + navGrid.originZ) * unit),
    y,
  ];
}

// The input size limit alone doesn't bound overlap (e.g. extremely long
// diagonal edges). Optional feature detection has its own work limits.
export class SurveyLimit extends Error {}

export function windowScan() {
  let budget = 2000000;
  return (points, margin, terrain, visit) => {
    const shift = terrain ? unit / 2 : 0;
    let x0 = Infinity,
      x1 = -Infinity,
      z0 = Infinity,
      z1 = -Infinity;
    for (const [x, z] of points) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    const left = Math.max(west, Math.ceil((x0 + shift - margin) / unit)),
      right = Math.min(east, Math.floor((x1 + shift + margin) / unit)),
      bottom = Math.max(south, Math.ceil((z0 - shift - margin) / unit)),
      top = Math.min(north, Math.floor((z1 - shift + margin) / unit));
    if (left > right || bottom > top) return;
    budget -= (right - left + 1) * (top - bottom + 1);
    if (budget < 0) throw new SurveyLimit();
    for (let x = left; x <= right; x++) for (let z = bottom; z <= top; z++) visit(idx(x, z), x, z);
  };
}
