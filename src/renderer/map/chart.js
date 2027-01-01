import { W, H } from '../../core/island.js';

const ocean = '#21465d';
const pad = 32,
  width = W + pad * 2,
  height = H + pad * 2;

// A cached distance field keeps bathymetric bands aligned with the current coast.
// The bands are decorative and never participate in hit-testing or exports.
function shoreline(shapes) {
  const field = new Float32Array(width * height).fill(50);
  for (let i = 0; i < W * H; i++)
    if (shapes[3 * i]) field[(Math.floor(i / W) + pad) * width + (i % W) + pad] = 0;
  for (const step of [1, -1]) {
    for (
      let i = step > 0 ? width + 1 : field.length - width - 2;
      i > width && i < field.length - width - 1;
      i += step
    ) {
      const up = i - step * width;
      field[i] = Math.min(
        field[i],
        field[i - step] + 1,
        field[up] + 1,
        field[up - 1] + 1.414,
        field[up + 1] + 1.414,
      );
    }
  }
  const scale = 6;
  const buffer = new OffscreenCanvas(width * scale, height * scale);
  const ctx = buffer.getContext('2d');
  const image = ctx.createImageData(buffer.width, buffer.height);
  const contours = [0.85, 2.45, 5.5, 10.5, 17, 25];
  const lerp = (a, b, t) => a + (b - a) * t;
  for (let y = 0; y < buffer.height; y++)
    for (let x = 0; x < buffer.width; x++) {
      const X = x / scale,
        Y = y / scale,
        i = Math.floor(Y) * width + Math.floor(X);
      const d = lerp(
        lerp(field[i], field[i + 1], X % 1),
        lerp(field[i + width], field[i + width + 1], X % 1),
        Y % 1,
      );
      if (d > 29 || !Number.isFinite(d)) continue;
      if (d === 0) continue;
      const wave = 0.26 * Math.sin(X * 0.6 + Y * 0.51) + 0.2 * Math.cos(Y * 0.75 - X * 0.25);
      const depth = Math.max(0, d + wave - 0.5);
      const shallow = Math.exp(-depth * 0.15);
      let nearest = 1;
      for (const contour of contours) nearest = Math.min(nearest, Math.abs(depth - contour));
      const band = Math.max(0, 1 - nearest * 5);
      const foam = (band * 0.45 + (depth < 0.3 ? 0.42 : 0)) * Math.exp(-depth * 0.093);
      const j = 4 * (y * buffer.width + x);
      image.data[j] = 33 + 35 * shallow + 175 * foam;
      image.data[j + 1] = 70 + 115 * shallow + 97 * foam;
      image.data[j + 2] = 93 + 95 * shallow + 89 * foam;
      image.data[j + 3] = 255 * Math.min(1, (29 - d) * 0.25);
    }
  ctx.putImageData(image, 0, 0);
  return buffer;
}

export function createChart(island, chrome) {
  let coast, source;
  function sea(c, w, h, s, x, y) {
    if (source !== island.shapes) {
      coast = shoreline(island.shapes);
      source = island.shapes;
    }
    c.fillStyle = ocean;
    c.fillRect(0, 0, w, h);
    c.drawImage(coast, x - pad * s, y - pad * s, width * s, height * s);
    // The ocean has a sparse dot grid. Land uses the editable cell grid instead.
    const unit = s < 2 ? 20 : s < 5 ? 10 : s < 10 ? 5 : s < 20 ? 2 : 1;
    const gap = unit * s;
    c.fillStyle = '#b2d7eb36';
    for (let u = (x - s) % gap; u < w; u += gap)
      for (let v = y % gap; v < h; v += gap) c.fillRect(u, v, 1.3, 1.3);
  }
  function rulers(c, w, h, s, X, Y, hover) {
    c.save();
    c.fillStyle = chrome.panel;
    c.fillRect(0, 0, w, 23);
    c.fillRect(0, 0, 31, h);
    c.strokeStyle = chrome.dim;
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(31.5, h);
    c.lineTo(31.5, 23.5);
    c.lineTo(w, 23.5);
    c.stroke();
    c.font = '10px -apple-system, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = chrome.dim;
    const interval = s < 3.7 ? 20 : s >= 43 ? 1 : s >= 9 ? 5 : 10;
    c.beginPath();
    for (let x = 321; x <= 514; x++) {
      const u = Math.floor(X(x) + s / 2) + 0.5;
      if (u < 32 || u > w) continue;
      const major = x % interval === 0;
      if (major && u > 41) c.fillText(x, u, 9);
      if (major || s >= 5 || x % 5 === 0) {
        c.moveTo(u, 23);
        c.lineTo(u, major ? 16 : 20);
      }
    }
    for (let z = 132; z <= 310; z++) {
      const v = Math.floor(Y(z) + s / 2) + 0.5;
      if (v < 24 || v > h) continue;
      const major = z % interval === 0;
      if (major && v > 30) c.fillText(z, 12, v);
      if (major || s >= 5 || z % 5 === 0) {
        c.moveTo(31, v);
        c.lineTo(major ? 23 : 28, v);
      }
    }
    c.stroke();
    c.fillStyle = chrome.accent;
    if (hover) {
      const u = X(hover.x) + s / 2,
        v = Y(hover.z) + s / 2;
      if (u > 31) c.fillRect(u - 1, 0, 2, 23);
      if (v > 23) c.fillRect(0, v - 1, 31, 2);
    }
    c.fillStyle = chrome.shell;
    c.fillRect(0, 0, 31, 23);
    c.fillStyle = chrome.ink;
    c.fillText('Z / X', 15, 12);
    c.restore();
  }
  return { sea, rulers };
}
