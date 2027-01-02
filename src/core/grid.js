// V2 terrain cells are indexed from the north-west. X grows east, Z north.
// A floor cell occupies the four adjoining quarters of terrain cells. Its
// north-west corner is the centre of the terrain cell with the same index.
export const FLOOR_OFFSET = 0.5;
// Measured protection is independent of the visible paving. The two
// default lots share a terrain row, so these inset rectangles meet.
function innerFloor([x, z, w, d]) {
  if (w <= 1 || d <= 1) return [x, z, x + w, z + d];
  return [x + FLOOR_OFFSET, z + FLOOR_OFFSET, x + w - FLOOR_OFFSET, z + d - FLOOR_OFFSET];
}
export function civicPaving(lots) {
  return lots.map((lot, i) => {
    const box = innerFloor(lot);
    // Overhead reference: roughly 14 paved tiles across the 20-tile
    // centre. Do not extrapolate these wings to custom dimensions.
    if (i === 1 && lot[2] === 21 && lot[3] === 8) {
      box[0] += 3;
      box[2] -= 3;
    }
    return box;
  });
}
export function civicSurface(lots, [x, z]) {
  const inside = ([l, b, r, t]) => x >= l && x < r && z >= b && z < t;
  const paved = civicPaving(lots).findIndex(inside) + 1;
  const civicWing = !paved && !!lots[1] && inside(innerFloor(lots[1]));
  return { paved, civicWing, plazaRim: !paved && !civicWing };
}
export const gridNames = ['地形格', '地板格'];

export function constructionGrid(state) {
  if (state.draft || state.selecting || state.review || (!state.in3D && state.tool === 3))
    return 'range';
  if (state.mode === 'items' || state.mode === 'road' || state.action === 'move') return 'floor';
  return 'terrain';
}
export function usesFloor(state) {
  return constructionGrid(state) === 'floor';
}
export function gridShift(state) {
  return usesFloor(state) ? FLOOR_OFFSET : 0;
}

// World coordinates use (x,z) as the south-west corner of a terrain cell.
// Keep the upper/left edge inclusive, even when the camera is zoomed.
export function cellAt(x, z, shift = 0) {
  return { x: Math.floor(x - shift + 1e-9), z: Math.ceil(z + shift - 1e-9) - 1 };
}
export function cellCenter(x, z, shift = 0) {
  return [x + 0.5 + shift, z + 0.5 - shift];
}
// Only count whole squares inside the terrain frame. Keep the map extent
// fixed when switching tools so that its contents never move under the cursor.
export function gridBounds([left, right, bottom, top], shift) {
  return [left, right - 2 * shift, bottom + 2 * shift, top];
}
export function shiftedBounds([left, right, bottom, top], shift) {
  return [left + shift, right + shift, bottom - shift, top - shift];
}

// Coordinates of the south-west quarter of a floor footprint in the
// doubled terrain raster, counting from the south-west of the record.
export function halfCell(x, z) {
  return [(x + FLOOR_OFFSET - 321) * 2, (z - FLOOR_OFFSET - 132) * 2];
}
export const halfStep = (v) => Number.isFinite(v) && Number.isInteger(v * 2);
export const positioned = (item) => halfStep(item?.x) && halfStep(item?.z);

// Snap the centre of the first floor square. Keep the original world hit for
// picking and dragging, without changing the integer address of a road.
export function itemPointer(p) {
  return p.world ? { x: p.world[0] - 1, z: p.world[1] } : p;
}
export function itemAnchor(p, dx = 0, dz = 0) {
  const { x, z } = itemPointer(p);
  return { x: Math.round((x - dx) * 2) / 2, z: Math.round((z - dz) * 2) / 2 };
}

// Left and top edges belong to the item, like cellAt. For a narrow object
// the pointer and the selected half tile must agree even at an exact edge.
export function itemCell([x, z]) {
  return {
    x: Math.floor((x - FLOOR_OFFSET) * 2 + 1e-9) / 2,
    z: Math.ceil((z + FLOOR_OFFSET) * 2 - 1e-9) / 2 - 0.5,
  };
}

// A half-step aligns that axis with terrain edges. Exclude cells touched
// only along an edge, including at the boundary of a component.
export function supportBounds(x, z, w = 1, d = 1) {
  return [Math.ceil(x), Math.floor(x + w), Math.ceil(z - 1), Math.floor(z + d - 1)];
}
export function floorFits(x, z, writable) {
  return writable(x, z) && writable(x + 1, z) && writable(x, z - 1) && writable(x + 1, z - 1);
}
export function supportedHeight(x, z, w, d, read) {
  let h = 0;
  const [left, right, bottom, top] = supportBounds(x, z, w, d);
  for (let a = left; a <= right; a++)
    for (let b = bottom; b <= top; b++) h = Math.max(h, read(a, b));
  return h;
}
