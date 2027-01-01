import { FLOOR_OFFSET } from '../../core/grid.js';
import { dimensions } from '../../core/construction.js';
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
