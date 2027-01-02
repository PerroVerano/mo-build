import { facilityKind } from './item-data.js';
import { definitions, dimensions, itemKey } from './construction.js';
import { cellAt, FLOOR_OFFSET, halfStep, itemPointer, supportBounds } from './grid.js';
import { N } from './island.js';

export const isStructure = (s) => s?.kind === 'bridge' || s?.kind === 'ramp';
// A style describes the drawing. The optional catalogue id independently
// identifies the object used for name and load, including after a restyle.
export const structureStyles = {
  bridge: { wood: '木桥', log: '简木板桥', teak: '庭院柚木桥', stone: '石拱桥' },
  ramp: {
    wood: '木坡道',
    log: '简木斜坡',
    stone: '石阶',
    fluorite: '苍蓝萤石台阶',
    grass: '自然草坡',
  },
};
export const styleName = (s) => structureStyles[s.kind][s.style];
export const structureName = (s) => definitions.get(s.id)?.name ?? styleName(s);
// Suggest a finish only when the name gives a material clue. Neither the
// catalogue footprint nor a navigation trace establishes the actual style.
export function suggestedStyle(row) {
  if (row.name === '简木板桥' || row.name === '简木斜坡') return 'log';
  if (row.name === '庭院柚木桥') return 'teak';
  if (row.name === '苍蓝萤石台阶') return 'fluorite';
  if (facilityKind(row) === 'ramp' && /草坡|草皮|草地|草坪/.test(row.name)) return 'grass';
  return /石|砖/.test(row.name) ? 'stone' : 'wood';
}

// The middle of the footprint in floor coordinates. Only the long axis
// must align with a cliff face (ramp) or two half-tile landings (bridge).
export function structureCenter(s) {
  const [w, d] = dimensions(s);
  return { x: s.x + (w - 1) / 2, z: s.z + (d - 1) / 2 };
}
export function structureAnchor(s, point, dx = 0, dz = 0) {
  const { x, z } = itemPointer(point);
  const [w, d] = dimensions(s);
  // At a half-step tie, keep the ramp on the downhill side. This also
  // aligns navigation samples centred between the two inclined tiles.
  const along = (v) => (s.kind === 'ramp' && s.turn < 2 ? Math.ceil(v - 0.5) : Math.round(v));
  const across = (v) => Math.round(2 * v) / 2;
  const a = x - dx - (w - 1) / 2,
    b = z - dz - (d - 1) / 2;
  return { x: (s.turn % 2 ? along : across)(a), z: (s.turn % 2 ? across : along)(b) };
}
export const structureBounds = (s) => supportBounds(s.x, s.z, ...dimensions(s));

// Total length includes both bridgeheads. Only named, measured designs
// have a prescribed width. Generic drawings still support both widths.
export const bridgeLengths = [4, 5, 6, 7];
export const RAMP_RUN = 3 - FLOOR_OFFSET;
export const bridgeLength = (d) =>
  Math.max(bridgeLengths[0], Math.min(bridgeLengths.at(-1), Math.round(d)));
export function measuredWidth(style) {
  if (style === 'log') return 1;
  if (style === 'teak' || style === 'fluorite' || style === 'grass') return 2;
}

// Keep the chosen direction and half-tile lane. Only consider spans over
// the pointer, even when dragging by a bridgehead into a narrower channel.
// Terrain determines the span. Obstructions are checked at that exact site.
export function fitBridge(s, point, { dx = 0, dz = 0, autoLength, autoWidth }, supported) {
  const axis = s.turn % 2 ? 'x' : 'z';
  const cursor = itemPointer(point)[axis];
  const cell = point.world ? cellAt(...point.world, FLOOR_OFFSET)[axis] : Math.round(cursor);
  const target = cursor - (axis === 'x' ? dx : dz);
  const widths = autoWidth && !measuredWidth(s.style) ? [2, 1] : [s.w];
  const spans = [];
  for (const d of autoLength ? bridgeLengths : [s.d]) {
    for (let i = 0; i < d; i++) {
      const start = cell - i;
      spans.push({ d, start, distance: Math.abs(start + (d - 1) / 2 - target) });
    }
  }
  spans.sort((a, b) => a.distance - b.distance);
  for (const w of widths) {
    const trial = { ...s, w };
    Object.assign(trial, structureAnchor(trial, point, dx, dz));
    for (const { d, start } of spans) {
      trial.d = d;
      trial[axis] = start;
      if (supported(trial)) return trial;
    }
  }
  // Keep the red footprint under the pointer, even when the original
  // grip was more than half the length of this shorter preview away.
  const fallback = { ...s, w: widths[0], d: autoLength ? bridgeLengths[0] : s.d };
  return {
    ...fallback,
    ...structureAnchor(fallback, point, axis === 'x' ? 0 : dx, axis === 'z' ? 0 : dz),
  };
}

export function structureSizeProblem(s) {
  if (s.kind === 'bridge' && !bridgeLengths.includes(s.d))
    return '桥梁总长应为 4–7 格（含两端桥头）';
  if (s.kind === 'ramp' && !Number.isInteger(s.turn % 2 ? s.x : s.z))
    return '坡顶只搭高地半格，请向坡脚方向移动半格重新对齐';
  const w = measuredWidth(s.style);
  return w && s.w !== w ? '此款宽度应为 ' + w + ' 格' : '';
}

// Treat both protected lots as one footprint, even across a shared row.
// Every half tile of the landing must be inside and the entire run outside.
export function plazaLanding(s, lots) {
  if (s?.kind !== 'ramp' || s.d !== 3 || !lots?.length || !Number.isInteger(s.turn % 2 ? s.x : s.z))
    return false;
  for (let t = 0.25; t < s.d; t += 0.5)
    for (let u = 0.25 - s.w / 2; u < s.w / 2; u += 0.5) {
      const [x, z] = structurePoint(s, u, t);
      const fixed = lots.some(([l, b, w, d]) => x >= l && x < l + w && z >= b && z < b + d);
      if (fixed !== t > RAMP_RUN) return false;
    }
  return true;
}

// File validation retains the drawing envelope of saved blueprints so an
// out-of-range bridge can still be opened, moved into range or removed.
// New work and rendering must also pass structureSizeProblem.
export function validStructure(s, local = false) {
  const axis = local ? 'y' : 'z';
  return (
    !!s &&
    typeof s === 'object' &&
    !Array.isArray(s) &&
    Object.keys(s).every((k) => ['kind', 'style', 'x', axis, 'w', 'd', 'turn', 'id'].includes(k)) &&
    (!Object.hasOwn(s, 'id') || facilityKind(definitions.get(s.id)) === s.kind) &&
    isStructure(s) &&
    typeof s.style === 'string' &&
    Object.hasOwn(structureStyles[s.kind], s.style) &&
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
