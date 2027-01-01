import { H, W } from './island.js';

export const maxDiameter = Math.min(W, H);
export const maxRingWidth = (diameter) =>
  diameter < 5 ? 0 : Math.min(9, Math.floor((diameter - 1) / 2));
export const minDiameter = (width) => (width ? Math.max(5, 2 * width + 1) : 1);

// All distances here are in half-cells. Test the centre of a cell against
// the exact disk, keeping both axes symmetric for even and odd diameters.
function span(diameter, dy) {
  if (dy >= diameter) return 0;
  const half = Math.sqrt(diameter ** 2 - dy ** 2);
  return diameter - 2 * Math.ceil((diameter - 1 - half) / 2);
}

// An outward right angle would give two consecutive cells a third
// neighbour. Connect the cells on either side of the corner diagonally.
function diagonalSpan(diameter, dy) {
  const outer = span(diameter, dy);
  const overhang = outer - span(diameter, dy + 2);
  return overhang > 2 && outer === span(diameter, Math.abs(dy - 2)) ? outer - 2 : outer;
}

export function circleRows(diameter, width = 0, connectivity = 4) {
  if (connectivity !== 4 && connectivity !== 8) throw Error('圆环只支持四连通或八连通');
  if (
    !Number.isInteger(width) ||
    width < 0 ||
    width > 9 ||
    !Number.isInteger(diameter) ||
    diameter < minDiameter(width) ||
    diameter > maxDiameter
  )
    throw Error('圆形直径或环宽超出范围');
  const rows = [];
  const diagonal = width > 0 && connectivity === 8;
  for (let n = 0; n < diameter; n++) {
    const dy = Math.abs(2 * n + 1 - diameter);
    const outer = diagonal ? diagonalSpan(diameter, dy) : span(diameter, dy);
    let gap = 0;
    if (diagonal) {
      // Peel one outline per unit of width. A cell stays in the hole if
      // it has support at that distance in all four cardinal directions.
      gap = Math.max(0, Math.min(outer - 2 * width, diagonalSpan(diameter, dy + 2 * width)));
    } else if (width) {
      // Leave a bridge on the inside of every turn for a shared edge.
      const inner = span(diameter - 2 * width, dy);
      gap = Math.min(inner, Math.max(0, span(diameter, dy + 2) - 2));
    }
    const inset = (diameter - outer) / 2;
    const paint = gap ? (outer - gap) / 2 : outer;
    rows.push({ inset, paint, gap });
  }
  return rows;
}

export function circleAt(anchor, { diameter, width = 0, connectivity = 4 }, edge) {
  // The same +X/+Z tie break as the square brush. Keep the centre fixed
  // throughout a drag, even when the pointer crosses it or reverses.
  const even = diameter % 2 === 0;
  const x = anchor.x + (even ? 0.5 : 0);
  const z = anchor.z + (even ? 0.5 : 0);
  if (edge) {
    const radius = Math.hypot(edge.x - x, edge.z - z);
    const size = even ? 2 * Math.ceil(radius) : 2 * Math.round(radius) + 1;
    const min = minDiameter(width);
    diameter = Math.max(min + Number(even), Math.min(maxDiameter - Number(even), size));
  }
  const offset = (diameter - 1) / 2;
  if (!width) connectivity = 4;
  const rows = circleRows(diameter, width, connectivity);
  const count = rows.reduce((sum, row) => sum + row.paint * (row.gap ? 2 : 1), 0);
  return { x, z, left: x - offset, top: z + offset, diameter, width, connectivity, count, rows };
}

export function visitCircle({ rows, left, top, diameter }, visit) {
  for (const [n, { inset, gap, paint }] of rows.entries()) {
    visit(left + inset, top - n, paint);
    if (gap) visit(left + diameter - inset - paint, top - n, paint);
  }
}

// Trace the northern arc from the first filled square to just before the
// eastern arc. Each turn includes its new cells only, even at the seam.
export function traceCircle({ rows, diameter, connectivity }) {
  if (diameter < minDiameter(1)) return [];
  const start = rows[0].inset;
  let arc = [];
  for (let row = 0, col = start; row <= start; row++) {
    const end = diameter - 1 - rows[row].inset;
    const diagonal = connectivity === 8 && row > 0 && end > col;
    for (let x = col + Number(diagonal); x <= end; x++) arc.push([x, row]);
    col = end;
  }
  arc.pop();
  const runs = [];
  let x = start - 1,
    y = 0;
  for (let side = 0; side < 4; side++) {
    for (const [col, row] of arc) {
      const dx = col - x,
        dy = row - y;
      const prev = runs.at(-1);
      if (prev && prev.dx === dx && prev.dy === dy) prev.count++;
      else runs.push({ col, row, dx, dy, count: 1 });
      x = col;
      y = row;
    }
    arc = arc.map(([a, b]) => [diameter - 1 - b, a]);
  }
  return runs;
}
