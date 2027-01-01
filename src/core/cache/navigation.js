import { matchResidences, residenceContours } from './residences.js';
import { navGrid } from './schema.js';

// NVDB has two navigation surfaces. V2 samples the topmost detail triangle
// on surface 0 at the pixel that contains each floor centre (20 pixels/unit).
// Sample those pixels directly instead of constructing an image of the mesh.
const { scale, step, originX, originZ } = navGrid;
function check(ok) {
  if (!ok) throw Error('寻路网格内容不完整或版本不支持，请重新选择 .nav');
}

function sample(vertices, triangles, cell) {
  let left = Infinity,
    top = -Infinity,
    right = -Infinity,
    bottom = Infinity;
  for (const [x, , z] of vertices) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.max(top, z);
    bottom = Math.min(bottom, z);
  }
  check((right - left + 10) * (top - bottom + 10) * scale * scale <= 13000000);
  left = Math.floor(left) - 4;
  top = Math.ceil(top) + 4;
  const pixels = vertices.map(([x, y, z]) => [
    (x - left) * scale - 0.5,
    y,
    (top - z) * scale - 0.5,
  ]);
  let budget = 8000000;
  for (const [i, j, k] of triangles) {
    const [x, y, z] = pixels[i],
      [bx, by, bz] = pixels[j],
      [cx, cy, cz] = pixels[k];
    const a = bx - x,
      b = bz - z,
      c = cx - x,
      d = cz - z,
      det = a * d - b * c;
    if (Math.abs(det) < 1e-8) continue;
    // Padding includes cells whose centre lies on a pixel boundary.
    const loX = Math.floor((Math.min(x, bx, cx) / scale + left) / step) + originX - 0.5;
    const hiX = Math.ceil((Math.max(x, bx, cx) / scale + left) / step) + originX + 0.5;
    const loZ = Math.floor((top - Math.max(z, bz, cz) / scale) / step) + originZ - 0.5;
    const hiZ = Math.ceil((top - Math.min(z, bz, cz) / scale) / step) + originZ + 0.5;
    budget -= (hiX - loX + 1) * (hiZ - loZ + 1);
    check(budget >= 0);
    for (let Z = loZ; Z <= hiZ; Z++) {
      const v = Math.floor((top - (Z - originZ) * step) * scale);
      if (v < Math.min(z, bz, cz) || v > Math.max(z, bz, cz)) continue;
      for (let X = loX; X <= hiX; X++) {
        const u = Math.floor(((X - originX) * step - left) * scale);
        if (u < Math.min(x, bx, cx) || u > Math.max(x, bx, cx)) continue;
        const s = ((u - x) * d - (v - z) * c) / det,
          t = ((v - z) * a - (u - x) * b) / det;
        if (s < -1e-7 || t < -1e-7 || s + t > 1.0000001) continue;
        const point = cell(X, Z),
          value = Math.fround(y + s * (by - y) + t * (cy - y));
        if (point.y === undefined || value > point.y) point.y = value;
      }
    }
  }
}

export function navigation(bytes, scene, cell, survey) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u = (i) => view.getUint32(i, true),
    h = (i) => view.getUint16(i, true);
  check(bytes.length >= 20 && u(16) === 2);
  if (u(4) !== scene) throw Error('寻路文件不属于已支持的岛屿场景');
  const coord = (i) => {
    const value = view.getFloat32(i, true);
    check(Math.abs(value) < 2048);
    return Math.round(value * 10000) / 10000;
  };
  let cursor = 20,
    budget = 750000;
  const contours = [];
  for (let layer = 0; layer < 2; layer++) {
    check(cursor + 28 <= bytes.length);
    const end = cursor + 4 + u(cursor);
    check(
      end <= bytes.length &&
        u(cursor + 4) === 16 &&
        new TextDecoder().decode(bytes.subarray(cursor + 8, cursor + 24)) ===
          'NavmeshSurface_' + layer,
    );
    const count = u(cursor + 24);
    check(count > 0 && count <= 8192);
    cursor += 28;
    const vertices = [],
      triangles = [];
    let facesByType = survey ? [] : null;
    function vertex(offset) {
      return vertices.push([coord(offset), coord(offset + 4), coord(offset + 8)]) - 1;
    }
    for (let tile = 0; tile < count; tile++) {
      check(cursor + 76 <= end);
      const len = u(cursor),
        start = cursor + 4;
      check(start + len + 16 <= end && u(start) === 0x444e4156 && u(start + 4) === 16);
      const polygons = u(start + 20),
        points = u(start + 24),
        detail = u(start + 28),
        extra = u(start + 32),
        faces = u(start + 36),
        bounds = u(start + 40);
      check(
        polygons === detail &&
          len ===
            72 + 12 * points + 32 * polygons + 12 * detail + 12 * extra + 8 * faces + 16 * bounds,
      );
      budget -= points + polygons;
      check(budget >= 0);
      const vp = start + 72,
        pp = vp + 12 * points,
        dp = pp + 32 * polygons,
        ep = dp + 12 * detail,
        fp = ep + 12 * extra;
      const base = vertices.length;
      for (let i = 0; i < points; i++) vertex(vp + i * 12);
      for (let i = 0; i < polygons; i++) {
        const p = pp + i * 32,
          desc = dp + i * 12,
          n = bytes[p + 28];
        const first = u(desc),
          face = u(desc + 4),
          more = h(desc + 8),
          size = h(desc + 10);
        budget -= more + size;
        check(budget >= 0 && first + more <= extra && face + size <= faces && n >= 3 && n <= 6);
        const ids = [];
        for (let local = 0; local < n; local++) {
          const index = h(p + 2 * local);
          check(index < points);
          ids.push(base + index);
        }
        if (facesByType?.length === 100000) facesByType = null;
        if (facesByType) {
          const flag = u(p + 24),
            area = bytes[p + 29];
          const type = h(p + 30) === 0 && flag === 2 ** area ? area : -1;
          facesByType.push({ ids: ids.slice(), type });
        }
        for (let j = 0; j < more; j++) ids.push(vertex(ep + (first + j) * 12));
        for (let j = 0; j < size; j++) {
          const pos = fp + (face + j) * 8;
          const tri = [ids[h(pos)], ids[h(pos + 2)], ids[h(pos + 4)]];
          check(tri.every(Number.isInteger));
          triangles.push(tri);
        }
      }
      cursor = start + len + 16;
    }
    check(cursor + 136 === end && vertices.length > 0 && triangles.length > 0);
    if (!layer) sample(vertices, triangles, cell);
    survey?.(layer, vertices, triangles, facesByType);
    contours.push(residenceContours(vertices, triangles));
    cursor = end;
  }
  check(cursor === bytes.length);
  return contours.includes(null) ? null : matchResidences(...contours);
}
