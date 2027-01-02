import { dimensions } from '../../core/construction.js';

// North is up on all plans and construction charts. The caller supplies the
// upper-left corner after applying the floor offset exactly once.
export function drawStructure(c, s, x, y, scale) {
  const [w, d] = dimensions(s);
  c.save();
  c.translate(x + (w * scale) / 2, y + (d * scale) / 2);
  c.rotate((s.turn * Math.PI) / 2);
  c.scale(scale, scale);
  const half = s.w / 2,
    start = -s.d / 2;
  c.fillStyle = '#865137';
  c.fillRect(-half, start, s.w, s.d);
  for (let i = 0; i < s.d * 4; i++) {
    c.fillStyle = i % 2 ? '#efb975' : '#f6cb8b';
    c.fillRect(-half + 0.04, start + i / 4 + 0.022, s.w - 0.08, 0.215);
  }
  for (const side of [-1, 1]) {
    const u = side * (half - 0.11);
    c.fillStyle = '#246258';
    c.fillRect(u - 0.085, start, 0.17, s.d);
    for (const end of [start + 0.125, -start - 0.125]) {
      c.fillStyle = '#173f39';
      c.fillRect(u - 0.11, end - 0.12, 0.22, 0.24);
      c.fillStyle = '#ffdc86';
      c.fillRect(u - 0.078, end - 0.078, 0.156, 0.156);
    }
  }
  if (s.kind === 'ramp') {
    c.beginPath();
    for (const [a, b] of [
      [0, -0.77],
      [0.34, -0.06],
      [0.1, -0.06],
      [0.1, 0.61],
      [-0.1, 0.61],
      [-0.1, -0.06],
      [-0.34, -0.06],
    ])
      c.lineTo(a, b);
    c.closePath();
    c.lineWidth = 0.08;
    c.lineJoin = 'round';
    c.strokeStyle = '#fff5ce';
    c.stroke();
    c.fillStyle = '#184c49';
    c.fill();
  }
  c.restore();
}
