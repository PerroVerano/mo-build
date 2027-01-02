import { RAMP_RUN } from '../../core/structures.js';
import { dimensions } from '../../core/construction.js';
import { polygon } from '../overlay.js';

// Use the same see-through warning in plan and perspective. Hatching is
// screen-sized so a foreshortened deck stays legible on a steep bank.
export function drawBlockedBridge(c, points) {
  c.beginPath();
  const path = polygon(c, points);
  if (!path.length) return;
  c.save();
  c.fillStyle = '#ff514d55';
  c.strokeStyle = '#dc4738';
  c.lineWidth = 2.5;
  c.fill();
  c.stroke();
  c.clip();
  c.beginPath();
  const sums = path.map(([x, y]) => x + y);
  const start = Math.max(0, Math.min(...sums));
  const end = Math.min(c.canvas.width + c.canvas.height, Math.max(...sums));
  for (let i = Math.floor(start / 11) * 11; i <= end; i += 11) {
    c.moveTo(i, 0);
    c.lineTo(0, i);
  }
  c.strokeStyle = '#dc473880';
  c.lineWidth = 3;
  c.stroke();
  c.restore();
}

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
  if (s.style === 'grass') lawn(c, half, start);
  else if (s.style === 'log') logs(c, half, start, s);
  else if (s.style === 'teak') teak(c, half, start);
  else if (s.style === 'stone' || s.style === 'fluorite') stone(c, half, start, s);
  else boards(c, half, start, s);
  if (s.kind === 'ramp') arrow(c);
  c.restore();
}

function boards(c, half, start, s) {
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
}
function teak(c, half, start) {
  c.fillStyle = '#743d25';
  c.fillRect(-half, start, half * 2, -start * 2);
  const board = (y, depth, color) => {
    c.fillStyle = color;
    c.fillRect(0.105 - half, y + 0.016, 2 * half - 0.21, depth - 0.032);
    c.fillStyle = '#ffcd83';
    c.fillRect(0.105 - half, y + 0.018, 2 * half - 0.21, 0.037);
  };
  for (let t = start + 1; t < -start - 1; t += 0.5)
    board(t, 0.5, Number.isInteger(t) ? '#ec9e4d' : '#f3b566');
  for (let i = 0; i < 3; i++) {
    board(start + i / 3, 1 / 3, '#ce793d');
    board(-start - (i + 1) / 3, 1 / 3, '#ce793d');
  }
  for (const x of [0.11 - half, half - 0.11]) {
    c.fillStyle = '#b35a2c';
    c.fillRect(x - 0.065, start, 0.13, -2 * start);
    for (const y of [start + 0.12, start + 1, -start - 1, -start - 0.12]) {
      c.fillStyle = '#71361f';
      c.fillRect(x - 0.11, y - 0.11, 0.22, 0.22);
      c.fillStyle = '#e58c4b';
      c.fillRect(x - 0.073, y - 0.073, 0.146, 0.146);
    }
  }
}
function logs(c, half, start, s) {
  const bridge = s.kind === 'bridge',
    pad = bridge ? 0.5 : 0,
    pitch = bridge ? 1 / 3 : 0.25;
  c.fillStyle = '#84522d';
  c.fillRect(-half, start + pad, 2 * half, s.d - 2 * pad);
  for (let n = 0; n < (bridge ? (s.d - 1) * 3 : s.d * 4); n++) {
    const i = start + pad + n * pitch;
    c.fillStyle = '#daa453';
    c.fillRect(-half, i + 0.01, 2 * half, pitch - 0.02);
    c.fillStyle = '#f9cf81';
    c.fillRect(-half, i + 0.04, 2 * half, 0.06);
    c.fillStyle = '#915e32';
    for (const u of [-half + 0.08, half - 0.145]) c.fillRect(u, i, 0.065, pitch);
  }
  if (bridge)
    for (const y of [start + 0.23, -start - 0.23]) {
      for (const u of [0.1 - half, half - 0.1]) {
        c.fillStyle = '#815022';
        c.fillRect(u - 0.095, y - 0.095, 0.19, 0.19);
        c.fillStyle = '#ffcf76';
        c.fillRect(u - 0.071, y - 0.071, 0.142, 0.142);
      }
    }
}
function stone(c, half, start, s) {
  const bridge = s.kind === 'bridge',
    fluorite = s.style === 'fluorite';
  const run = bridge ? s.d : RAMP_RUN;
  const landing = s.d - run;
  c.fillStyle = '#677e8b';
  c.fillRect(-half, start, 2 * half, -2 * start);
  const stones = fluorite ? ['#69ccbd', '#84dfcf', '#9ee9db'] : ['#cdd6d3', '#eee7d3', '#d8d9ce'];
  const top = start + landing;
  if (!bridge) {
    for (let i = 0; i < 3; i++) {
      c.fillStyle = stones[i];
      c.fillRect(
        -half + 0.03,
        start + (i * landing) / 3 + 0.017,
        2 * half - 0.06,
        landing / 3 - 0.032,
      );
    }
  }
  const steps = bridge ? s.d * 4 : fluorite ? 6 : 8,
    depth = run / steps;
  for (let i = 0; i < steps; i++) {
    const y = top + i * depth;
    c.fillStyle = stones[i % 3];
    c.fillRect(-half + 0.034, y + 0.02, 2 * half - 0.068, depth - 0.032);
    c.fillStyle = bridge ? '#95a8ab' : fluorite ? '#d4fff8' : '#fffae7';
    if (bridge) c.fillRect(i % 2 ? 0.09 : -0.11, y, 0.02, 0.25);
    else c.fillRect(-half + 0.034, y + depth - 0.055, 2 * half - 0.068, 0.044);
  }
  if (fluorite) return;
  for (const side of [-1, 1]) {
    const u = side * (half - 0.09);
    c.fillStyle = '#597180';
    c.fillRect(u - 0.083, start, 0.166, -2 * start);
    c.fillStyle = '#f1ebda';
    c.fillRect(u - 0.044, start, 0.088, -2 * start);
    if (!bridge) continue;
    for (const y of [start + 0.12, -start - 0.12]) {
      const post = side * (half - 0.12);
      c.fillStyle = '#3b5869';
      c.fillRect(post - 0.115, y - 0.115, 0.23, 0.23);
      c.fillStyle = '#ffce77';
      c.fillRect(post - 0.073, y - 0.073, 0.146, 0.146);
    }
  }
}
function lawn(c, half, start) {
  c.fillStyle = '#548046';
  c.fillRect(-half, start, 2 * half, 3);
  c.fillStyle = '#91c960';
  c.fillRect(-half + 0.04, start + 0.032, 2 * half - 0.08, 2.936);
  c.fillStyle = '#b9dc76';
  c.fillRect(-half * 0.45, start + 0.032, half * 0.9, 2.936);
  for (let i = 0; i < 9; i++) {
    const x = (i % 2 ? 1 : -1) * (half - 0.148),
      y = start + 0.15 + i * 0.33;
    c.fillStyle = i % 3 ? '#508c48' : '#e4ed8e';
    c.fillRect(x - 0.045, y, 0.085, 0.12);
    c.fillRect(x + 0.046, y - 0.062, 0.044, 0.094);
  }
}
function arrow(c) {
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
