// A 2D screen point is always visible. 3D supplies the homogeneous weight
// as a third coordinate, so a path can cross the eye without flipping over.
// Behind the near plane x and y are kept in clip space until intersection.
export const nearPlane = 0.04;
export const inFront = (p) => p[2] === undefined || p[2] >= nearPlane;

function intersect(front, back) {
  const w = front[2];
  const t = (nearPlane - back[2]) / (w - back[2]);
  return [
    (t * front[0] * w + (1 - t) * back[0]) / nearPlane,
    (t * front[1] * w + (1 - t) * back[1]) / nearPlane,
    nearPlane,
  ];
}

export function clipPolygon(points) {
  if (points.every(inFront)) return points;
  const clipped = [];
  let prev = points.at(-1);
  for (const p of points) {
    if (inFront(p) !== inFront(prev))
      clipped.push(inFront(p) ? intersect(p, prev) : intersect(prev, p));
    if (inFront(p)) clipped.push(p);
    prev = p;
  }
  return clipped;
}

export function polygon(c, points) {
  const path = clipPolygon(points);
  if (!path.length) return path;
  c.moveTo(...path[0]);
  for (let i = 1; i < path.length; i++) c.lineTo(...path[i]);
  c.closePath();
  return path;
}

export function segment(c, a, b) {
  if (!inFront(a) && !inFront(b)) return;
  c.moveTo(...(inFront(a) ? a : intersect(b, a)));
  c.lineTo(...(inFront(b) ? b : intersect(a, b)));
}
