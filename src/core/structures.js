import { facilityKind } from './item-data.js';
import { definitions, dimensions, itemKey } from './construction.js';
import { FLOOR_OFFSET, halfStep, itemPointer, supportBounds } from './grid.js';
import { N } from './island.js';

export const isStructure = (s) => s?.kind === 'bridge' || s?.kind === 'ramp';
export const structureName = (s) =>
  definitions.get(s.id)?.name ?? (s.kind === 'bridge' ? '木桥' : '木坡道');

// The middle of the footprint in floor coordinates. Only the long axis
// must align with a cliff face (ramp) or two half-tile landings (bridge).
export function structureCenter(s) {
  const [w, d] = dimensions(s);
  return { x: s.x + (w - 1) / 2, z: s.z + (d - 1) / 2 };
}
export function structureAnchor(s, point, dx = 0, dz = 0) {
  const { x, z } = itemPointer(point);
  const [w, d] = dimensions(s);
  const shift = s.kind === 'bridge' ? 0 : 0.5;
  const along = (v) => Math.round(v - shift) + shift;
  const across = (v) => Math.round(2 * v) / 2;
  return {
    x: (s.turn % 2 ? along : across)(x - dx - (w - 1) / 2),
    z: (s.turn % 2 ? across : along)(z - dz - (d - 1) / 2),
  };
}
export const structureBounds = (s) => supportBounds(s.x, s.z, ...dimensions(s));

// The planner's wood models. The length includes both landings. These are
// drawing dimensions, not claims about which spans the game will accept.
export function validStructure(s, local = false) {
  const axis = local ? 'y' : 'z';
  return (
    !!s &&
    typeof s === 'object' &&
    !Array.isArray(s) &&
    Object.keys(s).every((k) => ['kind', 'style', 'x', axis, 'w', 'd', 'turn', 'id'].includes(k)) &&
    (!Object.hasOwn(s, 'id') || facilityKind(definitions.get(s.id)) === s.kind) &&
    s.style === 'wood' &&
    halfStep(s.x) &&
    halfStep(s[axis]) &&
    Number.isInteger(s.turn) &&
    s.turn >= 0 &&
    s.turn <= 3 &&
    (s.w === 1 || s.w === 2) &&
    (s.kind === 'ramp'
      ? s.d === 3
      : s.kind === 'bridge' && Number.isInteger(s.d) && s.d >= 2 && s.d <= 32)
  );
}

export function validStructures(structures, items = []) {
  if (!Array.isArray(structures) || structures.length > N) return false;
  if (!structures.length) return true;
  const occupied = new Set();
  function clear(s, claim) {
    const [w, d] = dimensions(s);
    for (let x = s.x; x < s.x + w; x += 0.5)
      for (let z = s.z; z < s.z + d; z += 0.5) {
        const i = itemKey({ x, z });
        if (occupied.has(i)) return false;
        if (claim) occupied.add(i);
      }
    return true;
  }
  for (const s of structures) {
    if (!validStructure(s)) return false;
    const [a, b, l, u] = structureBounds(s);
    if (a < 321 || b > 514 || l < 132 || u > 310 || !clear(s, true)) return false;
  }
  return items.every((item) => clear(item, false));
}

// Local +t travels uphill (or along the bridge), +u points to the right.
// World coordinates are shared by support sampling, the mesh and 2D output.
export function structurePoint(s, u, t) {
  const [w, d] = dimensions(s);
  const a = [1, 0, -1, 0][s.turn],
    b = [0, 1, 0, -1][s.turn];
  const v = t - s.d / 2;
  return [s.x + FLOOR_OFFSET + w / 2 + a * u + b * v, s.z - FLOOR_OFFSET + d / 2 - b * u + a * v];
}

export function structureLevel(s, read) {
  const [x, z] = structurePoint(s, 0, 0.25);
  return read(Math.floor(x), Math.floor(z));
}
