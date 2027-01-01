// Individual cuts are clockwise from NW. 1–4 are straight, 5–8 circular.
const directions = [
  [-1, 1],
  [1, 1],
  [1, -1],
  [-1, -1],
];
export const corners = [[0, 0], ...directions, ...directions];
export const isArc = (corner) => corner > 4;
export const cornerDirection = (corner) => (isArc(corner) ? corner - 4 : corner);
export const rotateCut = (c) => (c ? (isArc(c) ? 4 : 0) + (cornerDirection(c) % 4) + 1 : 0);

// A terrain byte represents one of 3⁴ outlines. Start with the square
// and eight single cuts, then append combinations in clockwise order.
const outlines = [[], [1], [2], [3], [4], [5], [6], [7], [8]];
for (let i = 1; i < outlines.length; i++) {
  const cuts = outlines[i];
  for (let d = cornerDirection(cuts.at(-1)) + 1; d <= 4; d++)
    outlines.push([...cuts, d], [...cuts, d + 4]);
}
const mask = (cuts) => cuts.reduce((bits, c) => bits | (1 << (c - 1)), 0);
const codes = new Map(outlines.map((cuts, i) => [mask(cuts), i]));
export const maxRidge = outlines.length - 1;
export const ridgeCuts = (code) => outlines[code];
export const ridgeCode = (cuts) => codes.get(mask(cuts));
export function setRidgeCorner(code, direction, next) {
  const cuts = ridgeCuts(code).filter((c) => cornerDirection(c) !== direction);
  if (next) cuts.push(next);
  return ridgeCode(cuts);
}

// Open sides are supplied by the plan, a component or the frozen 3D surface.
export function isExposed(corner, open) {
  if (!corner) return false;
  const [dx, dz] = corners[corner];
  return open(dx, 0) && open(0, dz);
}
export function exposedRidge(code, open) {
  if (code <= 8) return isExposed(code, open) ? code : 0;
  return ridgeCode(ridgeCuts(code).filter((c) => isExposed(c, open)));
}

// At a road end only one inward side continues. A straight cut needs both.
export function roadSides(corner, open) {
  if (!isExposed(corner, open)) return 0;
  const [dx, dz] = corners[corner];
  return Number(!open(-dx, 0)) + Number(!open(0, -dz));
}
export function exposedRoad(corner, open) {
  return roadSides(corner, open) >= (isArc(corner) ? 1 : 2) ? corner : 0;
}

// Coordinates are offsets from the cell centre. A road or river cut
// spans the tile. A mountain cut spans just one quadrant.
export function cutAway(corner, x, z) {
  if (!corner) return false;
  const [dx, dz] = corners[corner];
  const u = x * dx + 0.5,
    v = z * dz + 0.5;
  return isArc(corner) ? u * u + v * v > 1 : u + v > 1;
}
export function ridgeCutAway(code, x, z) {
  return ridgeCuts(code).some((c) => {
    const [dx, dz] = corners[c];
    if (x * dx <= 0 || z * dz <= 0) return false;
    return isArc(c) ? x * x + z * z > 0.25 : Math.abs(x) + Math.abs(z) > 0.5;
  });
}
