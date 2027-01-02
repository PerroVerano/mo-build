import { corners, cutAway, isExposed } from '../../core/corners.js';

// Visual offset in terrain levels. Keep even level-zero rivers above the sea.
export const riverDepth = 0.18;
// Keep the lowest bed above the ocean (-0.46), even with the bank offset.
export const waterThickness = 0.22;
export const waterTransparency = 0.8;
export const bedMaterial = 30;
export const waterMaterial = 32;
export const isWater = (cell) => cell.kind === 9 || cell.baseKind === 3;
export function surfaceLevel(cell, x, z) {
  if (!isWater(cell)) return cell.h[0];
  if (cell.bank && cutAway(cell.bank, x - cell.x - 0.5, z - cell.z - 0.5)) return cell.h[0];
  return cell.h[0] - riverDepth;
}

// Only planned rivers own a bank cut. Other cuts can belong to the floor.
export function bankCut(cell, read) {
  if (cell.kind !== 9 || !cell.cut) return 0;
  return isExposed(cell.cut, (dx, dz) => read(cell.x + dx, cell.z + dz)?.kind !== 9) ? cell.cut : 0;
}

// The two edges meeting at the removed corner are dry along their full length.
export function dryEdge(cut, dx, dz) {
  const [x, z] = corners[cut];
  return x * dx + z * dz > 0;
}
