import { floorFits, constructionGrid } from '../../core/grid.js';
import { idx, N, W } from '../../core/island.js';
import { nearShore } from '../../core/rules.js';

// The outline describes the site, independent of the current blueprint's
// heights, buildings and contents. Those still have their own placement checks.
export function createBoundary(island, state, $, inside) {
  let source, range;
  const cache = new Map();
  return () => {
    const limit = $('limit').checked ? state.range : 3;
    if (source !== island.shapes || range !== limit) {
      cache.clear();
      source = island.shapes;
      range = limit;
    }
    const kind = constructionGrid(state);
    if (cache.has(kind)) return cache.get(kind);
    const land = (x, z) => inside(x, z, limit) && source[3 * idx(x, z)] > 0;
    const cells = new Uint8Array(N);
    const edges = new Uint8Array(N);
    const [left, right, bottom, top] = island.bounds[limit];
    for (let z = bottom; z <= top; z++)
      for (let x = left; x <= right; x++) {
        const i = idx(x, z);
        cells[i] =
          kind === 'floor'
            ? floorFits(x, z, land)
            : kind === 'terrain'
              ? inside(x, z, limit) && source[3 * i] === 3 && !nearShore(source, i)
              : inside(x, z, limit);
      }
    // One byte per cell for both Canvas and the WebGL top-face shader.
    // West, east, north and south are bits 0, 1, 2 and 3 respectively.
    for (let i = 0; i < N; i++) {
      if (!cells[i]) continue;
      if (i % W === 0 || !cells[i - 1]) edges[i] |= 1;
      if (i % W === W - 1 || !cells[i + 1]) edges[i] |= 2;
      if (!cells[i - W]) edges[i] |= 4;
      if (!cells[i + W]) edges[i] |= 8;
    }
    cache.set(kind, edges);
    return edges;
  };
}

export function drawBoundary(c, edges, X, Y, s, [xmin, xmax, zmin, zmax]) {
  c.save();
  c.beginPath();
  for (let z = zmin; z <= zmax; z++)
    for (let x = xmin; x <= xmax; x++) {
      const mask = edges[idx(x, z)];
      if (!mask) continue;
      const u = X(x),
        v = Y(z);
      if (mask & 1) {
        c.moveTo(u, v);
        c.lineTo(u, v + s);
      }
      if (mask & 2) {
        c.moveTo(u + s, v);
        c.lineTo(u + s, v + s);
      }
      if (mask & 4) {
        c.moveTo(u, v);
        c.lineTo(u + s, v);
      }
      if (mask & 8) {
        c.moveTo(u, v + s);
        c.lineTo(u + s, v + s);
      }
    }
  // Anchor the dash pattern at grid intersections, including short steps.
  if (s >= 9) {
    const period = s / Math.max(1, Math.round(s / 28));
    c.setLineDash([period * 0.6, period * 0.4]);
    c.lineDashOffset = period * 0.3;
  }
  c.lineCap = 'round';
  const width = Math.min(4, Math.max(1.5, s * 0.06));
  c.lineWidth = width + 1.8;
  c.strokeStyle = '#59421cbd';
  c.stroke();
  c.lineWidth = width;
  c.strokeStyle = '#ffdb50';
  c.stroke();
  c.restore();
}
