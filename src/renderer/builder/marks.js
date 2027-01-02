import { brushSize } from './ranges.js';

const ink = '#112a43';

// Dark type plates remain readable on roads, grass and water. Keep
// numbered points outside the item artwork, with a leader to the anchor.
function badge(c, x, y, text, width = 19, h = 19, done = false) {
  c.beginPath();
  c.roundRect(x - width / 2, y - h / 2, width, h, h / 2);
  c.fillStyle = done ? '#11564e' : ink;
  c.fill();
  c.strokeStyle = '#ffffffea';
  c.lineWidth = 1.3;
  c.stroke();
  c.fillStyle = '#fff';
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  c.font = '600 11.5px system-ui';
  c.fillText(text, x, y + 0.5);
}

export function areaMarks(c, areas, x, y, s, completed) {
  c.save();
  for (const a of areas) {
    const l = x(a.x),
      t = y(a.z),
      w = a.w * s,
      h = a.d * s;
    c.setLineDash([6, 4]);
    c.strokeStyle = '#ffffffd9';
    c.lineWidth = 3;
    c.strokeRect(l, t, w, h);
    c.lineWidth = 1.5;
    c.strokeStyle = ink;
    c.strokeRect(l, t, w, h);
    c.setLineDash([]);
    const cy = t + Math.min(30, h * 0.28);
    const done = completed?.has(a.start);
    if (w >= 100 && h >= 65)
      badge(
        c,
        l + w / 2,
        cy,
        done ? '✓ ' + a.name : a.label,
        Math.min(w - 5, a.label.length * 10 + 16),
        25,
        done,
      );
    else if (w >= 20 && h >= 20)
      badge(c, l + w / 2, h < 44 ? t + h / 2 : cy, done ? '✓' : a.number, 19, 19, done);
  }
  c.restore();
}

function line(c, x1, y1, x2, y2, arrow) {
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (length < 6) return;
  c.save();
  c.translate(x1, y1);
  c.rotate(Math.atan2(y2 - y1, x2 - x1));
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(length, 0);
  if (arrow && length > 14) {
    c.moveTo(length - 6, -4);
    c.lineTo(length, 0);
    c.lineTo(length - 6, 4);
  }
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.lineWidth = arrow ? 4 : 3;
  c.strokeStyle = '#ffffffdc';
  c.stroke();
  c.lineWidth = arrow ? 2 : 1.25;
  c.strokeStyle = ink;
  c.stroke();
  c.restore();
}

// Reject a leader that would pass through a different planting position
// or an existing badge. Neighbouring half-grid anchors can be very close.
function clearance(point, x, y, a, b) {
  const dx = a - x,
    dy = b - y;
  const k = Math.min(
    1,
    Math.max(0, ((point.x - x) * dx + (point.y - y) * dy) / (dx * dx + dy * dy)),
  );
  return Math.hypot(x + k * dx - point.x, y + k * dy - point.y);
}

export function routeMarks(c, step, gx, gy, s, focus, viewport, completed) {
  const points = step.rects.map(({ x, z, w, d, sweep }, n) => ({
    x: gx(sweep ? sweep.from.x + 0.5 : x + w / 2),
    y: gy(sweep ? sweep.from.z - 0.5 : z - d / 2),
    sweep,
    n,
  }));
  const labels = [];
  const dense = points.length > 96;
  c.save();
  for (const p of points) {
    const { x, y, sweep, n } = p;
    if (focus && step.rects[n] !== focus) continue;
    if (sweep) {
      const endX = gx(sweep.to.x + 0.5),
        endY = gy(sweep.to.z - 0.5);
      line(c, x, y, endX, endY, true);
      // Keep the label inside the strip even when the 2×2 stroke follows
      // its lower or left edge. The actual start and end stay on the grid.
      const strip = sweep.width * s;
      const r = step.rects[n];
      if (strip > 26 && Math.abs(x - endX) > 84) {
        const cy = Math.min(y, gy(r.z - r.d) - 13);
        badge(c, (x + endX) / 2, cy, brushSize(sweep.width), 38, 20);
      } else if (strip > 44 && Math.abs(y - endY) > 68) {
        const cx = Math.max(x, gx(r.x) + 22);
        badge(c, cx, (y + endY) / 2, brushSize(sweep.width), 38, 20);
      }
    }
    if (x < viewport.left || x > viewport.width || y < viewport.top || y > viewport.height)
      continue;
    let bx = x,
      by = y;
    const free = (a, b) =>
      a >= viewport.left + 10 &&
      a <= viewport.width - 10 &&
      b >= viewport.top + 10 &&
      b <= viewport.height - 10 &&
      labels.every((q) => Math.hypot(a - q.x, b - q.y) > 20);
    if (dense && !focus && (!free(x, y) || labels.length >= 96)) continue;
    if (!sweep || !free(x, y)) {
      const margin = Math.min(28, Math.max(17, s * 0.55 + 11));
      find: for (const r of [margin, margin + 13, margin + 26]) {
        for (const k of [0, 4, 2, 6, 1, 7, 3, 5]) {
          const a = x + Math.sin((k * Math.PI) / 4) * r,
            b = y - Math.cos((k * Math.PI) / 4) * r;
          if (
            free(a, b) &&
            points.every(
              (q) => q === p || (Math.hypot(a - q.x, b - q.y) > 14 && clearance(q, x, y, a, b) > 5),
            ) &&
            labels.every((q) => clearance(q, x, y, a, b) > 10)
          ) {
            bx = a;
            by = b;
            break find;
          }
        }
      }
      line(c, x, y, bx, by, false);
    }
    labels.push({ x: bx, y: by, n });
  }
  for (const p of labels) badge(c, p.x, p.y, p.n + 1, 19, 19, completed?.has(p.n));
  c.restore();
}
