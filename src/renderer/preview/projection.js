import { worldBounds } from '../../core/island.js';
import { corners } from '../../core/corners.js';
import { nearPlane } from '../overlay.js';
import { riverDepth, surfaceLevel } from './water.js';

// 45° vertical field of view. Limit the horizontal angle on wide canvases.
// Orthographic projection is the same transform with no depth scaling.
function inverseFocal({ W, H, perspective }) {
  return perspective ? (2 * Math.tan(Math.PI / 8)) / Math.max(H, W * 0.64) : 0;
}

export function projection(view) {
  const { cam, W, H, gain } = view;
  const { a, p, s, x, z, h } = cam;
  const ca = Math.cos(a),
    sa = Math.sin(a),
    sp = Math.sin(p),
    cp = Math.cos(p);
  const inverseDistance = s * inverseFocal(view);
  const near = inverseDistance ? (nearPlane - 1) / inverseDistance : -Infinity;

  // Coordinates and scale are in CSS pixels even on a Retina display.
  // An item's local height is independent of the terrain exaggeration.
  function project(i, j, level, offset = 0) {
    const dx = i - x,
      dz = j - z;
    const right = ca * dx - sa * dz,
      forward = sa * dx + ca * dz;
    const y = (level - h) * gain + offset;
    const up = forward * sp + y * cp;
    const w = 1 + (forward * cp - y * sp) * inverseDistance;
    if (w < nearPlane) return [(W / 2) * w + s * right, (H / 2) * w - s * up, w];
    return [W / 2 + (s * right) / w, H / 2 - (s * up) / w, w];
  }

  // Parameter t is signed depth from the focus plane, increasing away
  // from the eye. All picking, including near-horizontal rays, uses it.
  function ray(u, v) {
    const right = (u - W / 2) / s,
      up = (H / 2 - v) / s;
    const dr = right * inverseDistance,
      df = cp + up * sp * inverseDistance;
    return {
      x: x + ca * right + sa * up * sp,
      z: z - sa * right + ca * up * sp,
      h: h + (up * cp) / gain,
      dx: ca * dr + sa * df,
      dz: -sa * dr + ca * df,
      dh: (up * cp * inverseDistance - sp) / gain,
      near,
    };
  }
  function plane(u, v, level) {
    const r = ray(u, v);
    if (Math.abs(r.dh) < 1e-9) return null;
    const t = (level - r.h) / r.dh;
    return t < near ? null : [r.x + t * r.dx, r.z + t * r.dz];
  }
  return { project, ray, plane, inverseDistance, angle: [ca, sa, sp, cp] };
}

// Preserve the original orthographic framing. In perspective the nearest
// corner may be the limiting one. Solve s*|x| <= margin*(1 + s*depth/f)
// for each of the eight corners, in both screen directions.
export function fitScale(view, { width, depth, low, high }) {
  const { cam, W, H, gain } = view;
  const ca = Math.cos(cam.a),
    sa = Math.sin(cam.a),
    sp = Math.sin(cam.p),
    cp = Math.cos(cam.p);
  const w = Math.max(1, W / 2 - 18),
    h = Math.max(1, H / 2 - 30);
  if (!view.perspective) {
    const a = Math.abs(ca),
      b = Math.abs(sa);
    return Math.max(
      0.4,
      Math.min(
        (2 * w) / (width * a + depth * b + 4),
        (2 * h) / ((width * b + depth * a) * sp + 12 * gain * cp + 3),
        65,
      ),
    );
  }
  const inv = inverseFocal(view);
  let limit = 1 / 65;
  for (const x of [-width / 2, width / 2])
    for (const z of [-depth / 2, depth / 2]) {
      const right = x * ca - z * sa,
        forward = x * sa + z * ca;
      for (const level of [low, high]) {
        const y = (level - cam.h) * gain;
        const up = forward * sp + y * cp;
        const d = (forward * cp - y * sp) * inv;
        limit = Math.max(
          limit,
          (Math.abs(right) + 2) / w - d,
          (Math.abs(up) + 1.5) / h - d,
          -d / (1 - nearPlane),
        );
      }
    }
  return 1 / limit;
}

export function rayRange(ray, left, right, bottom, top, low, high) {
  let start = ray.near,
    end = Infinity;
  function clip(value, speed, min, max) {
    if (Math.abs(speed) < 1e-10) return value >= min && value <= max;
    const a = (min - value) / speed,
      b = (max - value) / speed;
    start = Math.max(start, Math.min(a, b));
    end = Math.min(end, Math.max(a, b));
    return start <= end;
  }
  if (
    !clip(ray.x, ray.dx, left, right) ||
    !clip(ray.z, ray.dz, bottom, top) ||
    !clip(ray.h, ray.dh, low, high)
  )
    return null;
  return [start, end];
}

// Bound the walk to the island before stepping. A ray parallel to the
// ground can still hit a cliff, but must never march out into the sky.
export function terrainHit(ray, sample) {
  const [left, right, bottom, top] = worldBounds;
  const range = rayRange(ray, left, right + 1, bottom, top + 1, -riverDepth, 7);
  if (!range) return null;
  const { x, z, h, dx, dz, dh } = ray;
  const [start, end] = range;
  const step = (speed) => (Math.abs(speed) < 1e-10 ? Infinity : 1 / Math.abs(speed));
  function next(value, speed) {
    if (Math.abs(speed) < 1e-10) return Infinity;
    const pos = value + start * speed;
    const edge = speed > 0 ? Math.ceil(pos) : Math.floor(pos);
    return start + (edge - pos) / speed + 1e-7;
  }
  let tx = next(x, dx),
    tz = next(z, dz);
  const sx = step(dx),
    sz = step(dz);
  // Step to the actual surface in each cell, including fractional water
  // levels. Keep the integer construction height on the returned cell.
  for (let t = start; t <= end + 1e-9;) {
    // A grazing ray advances by less than cellAt's boundary tolerance.
    // Step inside the crossed edge in grid units, independent of its slope.
    const crossX = tx <= t + 1e-9,
      crossZ = tz <= t + 1e-9;
    const a = x + dx * t + (crossX ? Math.sign(dx) * 1e-8 : 0),
      b = z + dz * t + (crossZ ? Math.sign(dz) * 1e-8 : 0);
    const cell = sample(a, b);
    const level = cell && surfaceLevel(cell, a, b);
    if (cell && level >= h + dh * t - 1e-9) return { x: a, z: b, cell, level, t };
    let nextHit = cell && dh < -1e-10 ? (level - h) / dh : Infinity;
    if (cell?.bank) {
      // A ray can enter the dry half before reaching the water or pass
      // over it into the wet half. Visit the diagonal before either plane.
      const [u, v] = corners[cell.bank];
      const speed = u * dx + v * dz;
      if (Math.abs(speed) > 1e-10) {
        const edge = ((cell.x + 0.5 - x) * u + (cell.z + 0.5 - z) * v) / speed;
        if (edge >= t - 1e-9) nextHit = Math.min(nextHit, edge + 1e-7);
      }
    }
    if (crossX) tx += sx;
    if (crossZ) tz += sz;
    t = Math.min(tx, tz, nextHit, cell?.ridge || cell?.fill ? t + 0.06 : Infinity);
  }
  return null;
}
