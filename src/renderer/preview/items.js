import { FLOOR_OFFSET } from '../../core/grid.js';
import { dimensions } from '../../core/construction.js';
import { structureLevel } from '../../core/structures.js';
import { structureTemplate } from '../structure-model.js';
import { itemFaces } from '../item-model.js';
import { clipPolygon } from '../overlay.js';
import { rayRange } from './projection.js';

export function itemBounds(item, base, project) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const { points } of itemFaces(item, FLOOR_OFFSET)) {
    const shape = points.map(([x, z, h]) => project(x, z, base, h));
    for (const [u, v] of clipPolygon(shape)) {
      left = Math.min(left, u);
      right = Math.max(right, u);
      top = Math.min(top, v);
      bottom = Math.max(bottom, v);
    }
  }
  return [left, top, right, bottom];
}

const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

// Intersect the same two-sided triangles as the WebGL mesh. Depth at
// the pointer decides which face wins, even when tall objects overlap.
function triangle(origin, direction, a, b, c) {
  const e = subtract(b, a),
    f = subtract(c, a);
  const p = cross(direction, f);
  const determinant = dot(e, p);
  if (Math.abs(determinant) < 1e-10) return Infinity;
  const toEye = subtract(origin, a);
  const u = dot(toEye, p) / determinant;
  if (u < 0 || u > 1) return Infinity;
  const q = cross(toEye, e);
  const v = dot(direction, q) / determinant;
  if (v < 0 || u + v > 1) return Infinity;
  return dot(f, q) / determinant;
}

export function firstItem(items, level, ray, gain) {
  const direction = [ray.dx, ray.dz, ray.dh * gain];
  let hit = null;
  for (const [itemIndex, item] of items.entries()) {
    const [w, d] = dimensions(item);
    const x = item.x + FLOOR_OFFSET + w / 2,
      z = item.z - FLOOR_OFFSET + d / 2;
    // Allow for overhangs. Reject distant footprints before building faces.
    if (!rayRange(ray, x - w, x + w, z - d, z + d, 0, Infinity)) continue;
    const base = level(item);
    const origin = [ray.x, ray.z, (ray.h - base) * gain];
    for (const { points } of itemFaces(item, FLOOR_OFFSET))
      for (let i = 2; i < points.length; i++) {
        const t = triangle(origin, direction, points[0], points[i - 1], points[i]);
        if (t >= ray.near && t < (hit?.t ?? Infinity)) hit = { t, itemIndex, base, x, z };
      }
  }
  return hit;
}

// Reject the whole footprint before testing the same packed triangles sent
// to WebGL. The hit may be on a handrail above an entirely different tile.
export function firstStructure(structures, height, ray, gain) {
  const direction = [ray.dx, ray.dz, ray.dh * gain];
  let hit = null;
  for (const structure of structures) {
    const { x, z } = structure,
      [w, d] = dimensions(structure);
    const left = x + FLOOR_OFFSET,
      bottom = z - FLOOR_OFFSET;
    const base = structureLevel(structure, height);
    const range = rayRange(
      ray,
      left,
      left + w,
      bottom,
      bottom + d,
      base - 0.2 / gain,
      base + 1 + 1.2 / gain,
    );
    if (!range || (hit && range[0] >= hit.t)) continue;
    const origin = [ray.x - x, ray.z - z, (ray.h - base) * gain];
    // The ends of a log bridge are bare bank between two posts. Keep
    // those half-tile landings selectable even without planks over them.
    if (structure.kind === 'bridge' && structure.style === 'log' && direction[2] < 0) {
      const t = (0.01 - origin[2]) / direction[2];
      const u = ray.x + ray.dx * t,
        v = ray.z + ray.dz * t;
      const along = structure.turn % 2 ? u - left : v - bottom;
      if (
        t >= ray.near &&
        t < (hit?.t ?? Infinity) &&
        u >= left &&
        u < left + w &&
        v >= bottom &&
        v < bottom + d &&
        Math.min(along, structure.d - along) <= FLOOR_OFFSET
      )
        hit = { structure, t, base, x: u, z: v };
    }
    const data = structureTemplate(structure);
    const point = (j) => [data[j], data[j + 2], data[j + 1] * gain + data[j + 3]];
    for (let j = 0; j < data.length; j += 24) {
      const t = triangle(origin, direction, point(j), point(j + 8), point(j + 16));
      if (t >= ray.near && t < (hit?.t ?? Infinity))
        hit = { structure, t, base, x: ray.x + ray.dx * t, z: ray.z + ray.dz * t };
    }
  }
  return hit;
}
