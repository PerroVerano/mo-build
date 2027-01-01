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
export function ridgePath(path, code, left, top, s, sides) {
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
    if (cut) {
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
