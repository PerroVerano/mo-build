import { visitCircle } from '../../core/circle.js';
import { inFront, polygon, segment } from '../overlay.js';

// Trace the actual outside and inside tile edges. Project each terrace at
// its own elevation so the same pattern follows both the map and the 3D view.
export function drawCircle(c, circle, shift, project, invalid, clear, height) {
  const { rows, top, left, diameter, x, z } = circle;
  const colour = invalid ? '#bc3029' : clear ? '#ba500b' : '#056251';
  const point = (a, b, h) => project(a + shift, b - shift, h);
  function contains(row, col) {
    if (!row || col < row.inset || col >= diameter - row.inset) return false;
    return !row.gap || col < row.inset + row.paint || col >= diameter - row.inset - row.paint;
  }
  const runs = [];
  visitCircle(circle, (a, b, length) => {
    const end = a + length;
    if (!height) return runs.push([a, end, b, 0]);
    while (a < end) {
      const start = a,
        h = height(a, b);
      do a++;
      while (a < end && height(a, b) === h);
      runs.push([start, a, b, h]);
    }
  });
  c.save();
  c.beginPath();
  for (const [a, end, b, h] of runs) {
    polygon(c, [point(a, b, h), point(end, b, h), point(end, b + 1, h), point(a, b + 1, h)]);
  }
  c.fillStyle = invalid ? '#fd57454d' : clear ? '#ff8c273a' : '#0bc3a43d';
  c.fill();
  c.beginPath();
  for (const [a, end, b, h] of runs) {
    const row = top - b;
    for (const e of [a, end]) {
      segment(c, point(e, b, h), point(e, b + 1, h));
    }
    for (const sign of [-1, 1]) {
      const next = rows[row + sign],
        v = sign < 0 ? b + 1 : b;
      let start;
      for (let i = a; i <= end; i++) {
        if (i < end && !contains(next, i - left)) start ??= i;
        else if (start !== undefined) {
          segment(c, point(start, v, h), point(i, v, h));
          start = undefined;
        }
      }
    }
  }
  const center = point(x + 0.5, z + 0.5, height?.(Math.floor(x), Math.floor(z)) ?? 0);
  if (inFront(center)) {
    const [cx, cy] = center;
    c.moveTo(cx - 8, cy);
    c.lineTo(cx + 8, cy);
    c.moveTo(cx, cy - 8);
    c.lineTo(cx, cy + 8);
  }
  c.lineCap = 'round';
  c.strokeStyle = '#ffffffe0';
  c.lineWidth = 3.8;
  c.stroke();
  c.strokeStyle = colour;
  c.lineWidth = 2;
  c.stroke();
  c.restore();
}
