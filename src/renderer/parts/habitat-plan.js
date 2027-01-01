import { definitions, dimensions } from '../../core/construction.js';
import { surfaceRect } from '../../core/habitats/surface.js';
import { habitats } from '../../core/habitats/catalog.js';
import { itemFaces } from '../item-model.js';

// Apply the same inset as the original planning symbols.
function topRect(host, child) {
  const rect = surfaceRect(host, child, definitions);
  if (!rect) return;
  const [w, d] = dimensions(host);
  const x = host.x + w / 2 + (rect.dx - rect.w / 2) * 0.86,
    y = host.y + d / 2 + (rect.dy - rect.d / 2) * 0.86;
  return { x, y, w: rect.w * 0.86, d: rect.d * 0.86 };
}

export function hitHabitat(part, x, y) {
  const hit = (r) => r && r.x <= x && r.y <= y && r.x + r.w > x && r.y + r.d > y;
  for (const [index, item] of part.items.entries()) {
    const [w, d] = dimensions(item);
    if (!hit({ ...item, w, d })) continue;
    const slot = item.top?.findIndex((child) => hit(topRect(item, child)));
    return { index, slot: slot >= 0 ? slot : undefined };
  }
}

// A floor-grid plan for cards, drag previews and the editable diagram.
// The drag preview alone includes the half-tile terrain border.
export function drawHabitat(
  canvas,
  part,
  { padding = 8, frame = false, selected, slot, conflicts } = {},
) {
  const c = canvas.getContext('2d');
  const { size, site } = habitats.get(part.habitat);
  const n = size + Number(frame);
  const s = Math.min(canvas.width - 2 * padding, canvas.height - 2 * padding) / n;
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.save();
  c.translate((canvas.width - size * s) / 2, (canvas.height - size * s) / 2);
  c.scale(s, s);
  if (frame) {
    c.fillStyle = '#d8e2bd7a';
    c.fillRect(-0.5, -0.5, n, n);
  }
  c.beginPath();
  c.roundRect(0, 0, size, size, Math.min(0.11, 12 / s));
  c.clip();
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const light = (x + y) % 2 === 0;
      const water =
        site === '临水' && [y === size - 1, x === 0, y === 0, x === size - 1][part.turn || 0];
      c.fillStyle = water
        ? light
          ? '#56b0c6'
          : '#60b9cf'
        : site === '沙滩'
          ? light
            ? '#f6dda5'
            : '#edcf91'
          : light
            ? '#d7e6bd'
            : '#c7dbb0';
      c.fillRect(x, y, 1 + 0.7 / s, 1 + 0.7 / s);
      if (water) {
        c.beginPath();
        c.moveTo(x + 0.18, y + 0.51);
        c.bezierCurveTo(x + 0.3, y + 0.36, x + 0.4, y + 0.7, x + 0.5, y + 0.51);
        c.bezierCurveTo(x + 0.6, y + 0.36, x + 0.7, y + 0.7, x + 0.82, y + 0.51);
        c.strokeStyle = '#dffaff';
        c.lineWidth = 0.055;
        c.stroke();
      }
      c.lineWidth = 1 / s;
      c.strokeStyle = '#576f6166';
      c.strokeRect(x, y, 1, 1);
    }
  const order = part.items
    .map((_, i) => i)
    .sort((a, b) => Number(a === selected) - Number(b === selected));
  for (const i of order) {
    const item = part.items[i],
      { x, y } = item;
    const [w, d] = dimensions(item);
    const active = i === selected;
    const bad = conflicts?.has(i);
    const spec = definitions.get(item.id);
    const edge = bad ? '#ab3526' : active ? '#164f70' : '#24443b80';
    c.save();
    c.beginPath();
    c.roundRect(x + 0.035, y + 0.035, w - 0.07, d - 0.07, 0.09);
    c.fillStyle = bad ? '#f9b49c' : active ? '#e1f5ff' : '#fbfff52b';
    c.fill();
    c.clip();
    const faces = itemFaces({ ...item, x: 0, z: 0 }).filter(
      (f) => f.points.length === 3 || f.points[0][2] === f.points[2][2],
    );
    for (const face of faces.sort((a, b) => a.points[0][2] - b.points[0][2])) {
      c.beginPath();
      for (const [a, b] of face.points)
        c.lineTo(x + w / 2 + (a - w / 2) * 0.86, y + d / 2 - (b - d / 2) * 0.86);
      c.closePath();
      c.fillStyle = face.color;
      c.fill();
      c.lineWidth = 0.012;
      c.strokeStyle = '#222e3626';
      c.stroke();
    }
    c.restore();
    c.beginPath();
    c.roundRect(x + 0.035, y + 0.035, w - 0.07, d - 0.07, 0.09);
    c.strokeStyle = edge;
    c.lineWidth = active || bad ? 0.069 : 0.02;
    c.stroke();
    if (!spec.plant) {
      c.save();
      c.translate(x + w / 2, y + d / 2);
      c.rotate((item.turn * Math.PI) / 2);
      const tip = (item.turn % 2 ? w : d) / 2 - 0.04;
      c.beginPath();
      c.moveTo(-0.11, tip - 0.132);
      c.lineTo(0.11, tip - 0.132);
      c.lineTo(0, tip);
      c.closePath();
      c.lineWidth = 0.025;
      c.strokeStyle = '#fff6df';
      c.stroke();
      c.fillStyle = '#203543';
      c.fill();
      c.restore();
    }
    if (selected !== undefined) {
      const r = Math.min(0.21, 18 / s),
        a = x + r + 0.044,
        b = y + r + 0.04;
      c.beginPath();
      c.arc(a, b, r, 0, Math.PI * 2);
      c.fillStyle = bad || active ? edge : '#25383cf0';
      c.fill();
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = 'bold ' + 1.24 * r + 'px sans-serif';
      c.fillStyle = 'white';
      c.fillText(String(i + 1), a, b + 0.012);
    }
    if (active && slot !== undefined) {
      const r = topRect(item, item.top[slot]);
      if (r) {
        c.lineWidth = 0.03;
        c.strokeStyle = bad ? '#b72723' : '#103f66';
        c.strokeRect(r.x, r.y, r.w, r.d);
      }
    }
    if (item.top && s >= 35) {
      const r = Math.min(0.15, 13 / s);
      c.beginPath();
      c.arc(x + w - r - 0.05, y + r + 0.05, r, 0, Math.PI * 2);
      c.fillStyle = '#865130';
      c.fill();
      c.font = 'bold ' + r + 'px sans-serif';
      c.fillStyle = 'white';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('+' + item.top.length, x + w - r - 0.05, y + r + 0.058);
    }
  }
  c.restore();
}
