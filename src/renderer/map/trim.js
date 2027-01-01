import { corners, isArc, cornerDirection, ridgeCuts } from '../../core/corners.js';

// The boundary joins the two neighbours of the exposed vertex. Both the
// visible face and its complement use the same arc or straight line.
export function trimEdge(path, k, left = 0, top = 0, s = 1) {
  const [dx, dz] = corners[k];
  const x = left + (dx > 0 ? s : 0),
    y = top + (dz < 0 ? s : 0);
  const cx = x - dx * s,
    cy = y + dz * s;
  path.moveTo(cx, y);
  if (isArc(k)) path.arcTo(x, y, x, cy, s);
  else path.lineTo(x, cy);
  return { x, y, cx, cy };
}

export function trimFace(c, k, removed = false, left = 0, top = 0, s = 1) {
  c.beginPath();
  const { x, y, cx, cy } = trimEdge(c, k, left, top, s);
  c.lineTo(removed ? x : cx, removed ? y : cy);
  c.closePath();
}

// Walk clockwise, one quadrant at a time. The clipped edge and the two
// straight half-edges have the same endpoints at the side midpoints.
export function ridgePath(path, code, left, top, s, sides, joined = 0) {
  const r = s / 2,
    cx = left + r,
    cy = top + r;
  const cuts = ridgeCuts(code);
  path.moveTo(left, cy);
  for (let j = 0; j < 4; j++) {
    const [dx, dz] = corners[j + 1];
    const x = cx + dx * r,
      y = cy - dz * r;
    const a = j % 2 ? x : cx,
      b = j % 2 ? cy : y;
    const cut = cuts.find((c) => cornerDirection(c) === j + 1);
    if (joined & (1 << (j + 1))) {
      // An adjoining inner cut replaces the cliff on this half-edge.
      path.moveTo(a, b);
    } else if (cut) {
      if (isArc(cut)) path.arcTo(x, y, a, b, r);
      else path.lineTo(a, b);
    } else {
      if (!sides || sides[j]) path.lineTo(x, y);
      else path.moveTo(x, y);
      if (!sides || sides[(j + 1) % 4]) path.lineTo(a, b);
      else path.moveTo(a, b);
    }
  }
  if (!sides) path.closePath();
}

// Use the same half-tile boundary to lower an outer corner or to raise
// the wedge across an inner corner. The centre of the tile stays put.
export function ridgeWedges(c, code, left, top, s, stroke = false) {
  for (const cut of ridgeCuts(code)) {
    const [dx, dz] = corners[cut];
    const x = left + (dx > 0 ? s / 2 : 0),
      y = top + (dz < 0 ? s / 2 : 0);
    trimFace(c, cut, true, x, y, s / 2);
    c.fill();
    if (stroke) {
      c.beginPath();
      trimEdge(c, cut, x, y, s / 2);
      c.stroke();
    }
  }
}
