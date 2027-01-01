import { definitions, dimensions } from '../../core/construction.js';
import { surfaceDelta, tableSurface } from '../../core/habitats/surface.js';
import { inFront, polygon, segment } from '../overlay.js';

// Project the same local cell boundaries into the floor plan and the 3D
// overlay. At island scale draw only an outline instead of a dense grid.
export function drawTableTarget(c, host, project, invalid) {
  const plane = tableSurface(definitions.get(host.id));
  const { width, height, excluded } = plane;
  const [w, d] = dimensions(host);
  function point(x, y) {
    const [dx, dy] = surfaceDelta(
      host.turn,
      (x / width - 0.5) * host.w,
      (y / height - 0.5) * host.d,
    );
    return project(host.x + w / 2 + dx, host.z + d / 2 - dy);
  }
  function rect(x, y, a, b) {
    polygon(c, [point(x, y), point(x + a, y), point(x + a, y + b), point(x, y + b)]);
  }
  c.save();
  c.beginPath();
  rect(0, 0, width, height);
  c.fillStyle = invalid ? '#fa62494d' : '#3df8ab3d';
  c.strokeStyle = invalid ? '#ec5940' : '#2dffb0';
  c.lineWidth = 2.5;
  c.fill();
  c.stroke();
  const grid = [point(0, 0), point(1, 0), point(0, 1)];
  const [[x, y], [a, b], [u, v]] = grid;
  if (grid.every(inFront) && Math.min(Math.hypot(a - x, b - y), Math.hypot(u - x, v - y)) >= 4) {
    c.beginPath();
    for (const [col, row] of excluded) rect(col, row, 1, 1);
    c.fillStyle = '#1520318c';
    c.fill();
    c.beginPath();
    for (let i = 1; i < width; i++) {
      segment(c, point(i, 0), point(i, height));
    }
    for (let j = 1; j < height; j++) {
      segment(c, point(0, j), point(width, j));
    }
    c.strokeStyle = '#ffffffa3';
    c.lineWidth = 1;
    c.stroke();
  }
  c.restore();
}
