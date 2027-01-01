import { heightSource, idx, N, worldBounds } from '../island.js';
import { navGrid } from './schema.js';

const { step, originX, originZ } = navGrid;
const ox = originX + 0.5,
  oz = originZ - 0.5;
const [west, east, south, north] = worldBounds;

// Work on the first validated detail surface. Duplicate vertices along tile
// seams are common. Sharing a point or an edge at a different height does
// not connect two regions. Keep the region numbers local to this import.
export function sampleSupports(vertices, triangles) {
  if (triangles.length > 100000 || vertices.length > 200000) return null;
  const ids = new Map();
  const points = vertices.map((v) => {
    const key = v.join(',');
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key);
  });
  const parent = new Int32Array(triangles.length),
    edges = new Map();
  function root(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  function connect(i, j, face) {
    const a = points[i],
      b = points[j];
    const key = Math.min(a, b) * ids.size + Math.max(a, b);
    const other = edges.get(key);
    if (other === undefined) edges.set(key, face);
    else parent[root(face)] = root(other);
  }
  const highest = new Float64Array(N).fill(-Infinity),
    faces = new Int32Array(N).fill(-1);
  let budget = 2000000;
  for (const [face, [i, j, k]] of triangles.entries()) {
    const [x, y, z] = vertices[i],
      [u, v, w] = vertices[j],
      [a, b, c] = vertices[k];
    const dx = u - x,
      dz = w - z,
      ex = a - x,
      ez = c - z;
    const det = dx * ez - dz * ex;
    const seam = Math.abs(det) < 1e-10;
    if (seam) {
      // A tile can meet two shorter edges through a collinear detail face.
      // It carries connectivity only. Reject vertical and cross-level joins.
      if ((x === u && z === w) || (x === a && z === c) || (u === a && w === c)) continue;
      const level = Math.round(y / step);
      if (Math.round(v / step) !== level || Math.round(b / step) !== level) continue;
    }
    parent[face] = face;
    connect(i, j, face);
    connect(j, k, face);
    connect(k, i, face);
    if (seam) continue;
    const left = Math.max(west, Math.ceil(Math.min(x, u, a) / step + ox - 1e-5)),
      right = Math.min(east, Math.floor(Math.max(x, u, a) / step + ox + 1e-5)),
      bottom = Math.max(south, Math.ceil(Math.min(z, w, c) / step + oz - 1e-5)),
      top = Math.min(north, Math.floor(Math.max(z, w, c) / step + oz + 1e-5));
    if (left > right || bottom > top) continue;
    budget -= (right - left + 1) * (top - bottom + 1);
    if (budget < 0) return null;
    for (let X = left; X <= right; X++)
      for (let Z = bottom; Z <= top; Z++) {
        const px = (X - ox) * step - x,
          pz = (Z - oz) * step - z;
        const s = (px * ez - pz * ex) / det,
          t = (dx * pz - dz * px) / det;
        if (s < -1e-7 || t < -1e-7 || s + t > 1.0000001) continue;
        const height = y + s * (v - y) + t * (b - y),
          at = idx(X, Z);
        if (height > highest[at]) {
          highest[at] = height;
          faces[at] = face;
        }
      }
  }
  // Only grid samples and their connectivity can cross the desktop bridge.
  const regions = Array(N).fill(0),
    levels = Array(N).fill(0),
    labels = new Map();
  for (const [i, face] of faces.entries()) {
    if (face < 0) continue;
    const id = root(face);
    if (!labels.has(id)) labels.set(id, labels.size + 1);
    regions[i] = labels.get(id);
    levels[i] = Math.round(highest[i] / step);
  }
  return { regions, levels };
}

// A region is dry (1) or wet (2) only when its observed corners agree.
// Both the preliminary outline survey and the final inland pass use this vote.
export function regionTypes(regions, indices, vote) {
  const types = new Uint8Array(N + 1);
  for (const i of indices) if (regions[i]) types[regions[i]] |= vote(i);
  return types;
}

// Apply after checking the unmodified V2 signature. Only original inland
// corners vote. Unknown and mixed regions retain a tentative display height.
export function resolveSupports({ shapes, sources, inland }, { regions, levels }) {
  const types = regionTypes(regions, inland, (i) => {
    if (sources[i] !== heightSource.corner) return 0;
    return shapes[3 * i + 1] === 3 ? 2 : 1;
  });
  for (const i of inland) {
    if (sources[i] === heightSource.corner) continue;
    const type = types[regions[i]],
      wet = type === 2;
    const h = levels[i] + Number(wet),
      j = 3 * i;
    if (!regions[i]) sources[i] = heightSource.uncovered;
    else if ((type !== 1 && !wet) || h < 0 || h > 7 || (wet && shapes[j + 1])) {
      sources[i] = heightSource.ambiguous;
    } else {
      if (wet) shapes[j + 1] = 3;
      shapes[j + 2] = h;
      sources[i] = wet ? heightSource.water : heightSource.land;
    }
  }
}
