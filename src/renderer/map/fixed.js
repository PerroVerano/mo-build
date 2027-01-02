import { fixedNames } from '../../core/island.js';
import { civicPaving } from '../../core/grid.js';

export function renderFixed({ lots }, c, s, X, Y, output, offset, marks) {
  if (!lots.length) return;
  c.save();
  const paving = civicPaving(lots);
  // Paint turf first, including both protected wings. Draw the two
  // pavements over it so neither cuts a grass strip into the shared row.
  c.fillStyle = '#a9d87d';
  for (const [a, b, w, d] of lots) c.fillRect(X(a), Y(b + d - 1), w * s, d * s);
  for (const [i, [l, b, r, t]] of paving.entries()) {
    const x = X(l),
      y = Y(t - 1),
      width = (r - l) * s,
      height = (t - b) * s;
    c.save();
    c.beginPath();
    c.rect(x, y, width, height);
    c.clip();
    c.fillStyle = i ? '#a9b5c6' : '#e1e5eb';
    c.fillRect(x, y, width, height);
    c.beginPath();
    const step = Math.max(7, s * 1.55);
    for (let u = -height; u <= width; u += step) {
      c.moveTo(x + u, y + height);
      c.lineTo(x + u + height, y);
    }
    c.strokeStyle = '#4a607733';
    c.lineWidth = output ? 2 : 1.2;
    c.stroke();
    c.strokeStyle = '#465771';
    c.lineWidth = output ? 4 : 2;
    c.strokeRect(x, y, width, height);
    c.restore();
  }
  for (const [i, [a, b, w, d]] of lots.entries()) {
    const [l, south, r, t] = paving[i];
    const x = X(a),
      y = Y(b + d - 1);
    // Retain the active grid throughout the protected area, including
    // the green wings and the shared support row.
    c.save();
    if (s >= 4) {
      c.beginPath();
      for (let j = offset || 1; j < w; j++) {
        c.moveTo(x + j * s, y);
        c.lineTo(x + j * s, y + d * s);
      }
      for (let j = offset || 1; j < d; j++) {
        c.moveTo(x, y + j * s);
        c.lineTo(x + w * s, y + j * s);
      }
      c.strokeStyle = '#43536833';
      c.lineWidth = output ? 1 : 0.55;
      c.stroke();
    }
    const mid = X((l + r) / 2),
      top = Y(t - 1),
      height = (t - south) * s,
      width = (r - l) * s;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const font = (size) =>
      'bold ' + size + 'px IslandFont, "PingFang SC", "Microsoft YaHei", sans-serif';
    if (i && l - a > 1 && s >= 12) {
      c.font = font(Math.min(15, s * 0.62));
      c.fillStyle = '#315739';
      for (const cx of [(a + l) / 2, (r + a + w) / 2])
        c.fillText('固定草皮', X(cx), top + height / 2);
    }
    const fs = Math.min(
      output ? 31 : 17,
      width / 4.8,
      height * 0.52,
      marks ? Math.max(7, s * 0.55) : Infinity,
    );
    if (fs >= 7) {
      c.fillStyle = '#263d57';
      c.font = font(fs);
      const sub = height > fs * 3.3 && width > fs * 7.5;
      const cy = top + height / 2;
      const titleY = marks
        ? y + (Math.floor((d - (sub ? 2 : 1)) / 2) + 0.65) * s
        : cy - (sub ? fs * 0.58 : 0);
      c.fillText(fixedNames[i], mid, titleY);
      if (sub) {
        c.font = font(fs * 0.79);
        const floor = offset && w > 1 && d > 1;
        const size = floor ? w - 1 + ' × ' + (d - 1) + ' 地板格' : w + ' × ' + d + ' 地形格';
        c.fillText('保护范围 ' + size, mid, marks ? titleY + s : cy + fs * 0.77);
      }
    }
    c.restore();
  }
  c.restore();
}
