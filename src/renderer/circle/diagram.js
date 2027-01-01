import { circleName } from './tool.js';

const margin = 0.06;
const font = ' system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';

export function rowAt(shape, ratio) {
  return Math.max(
    0,
    Math.min(
      shape.diameter - 1,
      Math.floor(((ratio - margin) * shape.diameter) / (1 - margin * 2)),
    ),
  );
}

export function runAt(runs, col, row) {
  let best = Infinity,
    index = 0;
  // Also allow tapping slightly inside or outside a narrow outline.
  for (const [i, run] of runs.entries()) {
    const { dx, dy, count } = run;
    const x = col - run.col,
      y = row - run.row;
    const along = Math.round((x * dx + y * dy) / (dx * dx + dy * dy));
    const t = Math.min(count - 1, Math.max(0, along));
    const distance = (x - t * dx) ** 2 + (y - t * dy) ** 2;
    if (distance < best) {
      best = distance;
      index = i;
    }
  }
  return index;
}

export function runText({ dx, dy, count }) {
  const direction = directions[dy + 1][dx + 1];
  return direction + ' ' + count + ' 格';
}

const directions = [
  ['↖ 左上', '↑ 上', '↗ 右上'],
  ['← 左', '', '→ 右'],
  ['↙ 左下', '↓ 下', '↘ 右下'],
];

export function rowText({ inset, paint, gap }) {
  const chunks = [];
  if (inset) chunks.push('空 ' + inset);
  chunks.push('画 ' + paint);
  if (gap) chunks.push('留 ' + gap, '画 ' + paint);
  return chunks.join('　');
}

export function offsetText({ rows }, n) {
  if (!n) return '从外框左上角起数';
  const move = rows[n].inset - rows[n - 1].inset;
  return move
    ? '比上一行起点向' + (move < 0 ? '左' : '右') + '移 ' + Math.abs(move) + ' 格'
    : '与上一行起点对齐';
}

export function startText(shape, n, placed) {
  const column = shape.rows[n].inset;
  return placed
    ? '起笔 X ' + (shape.left + column) + '　Z ' + (shape.top - n)
    : '从第 ' + (column + 1) + ' 列起笔';
}

// The sheet and portable chart use exactly the same rows as the paint tool.
// Bounds and row positions are relative to the north-west corner.
export function drawDiagram(c, size, shape, current = -1, runs = null) {
  const { diameter: d, rows } = shape;
  const edge = size * margin,
    length = size - edge * 2,
    step = length / d;
  const pos = (k) => edge + step * k;
  c.save();
  c.fillStyle = '#eef4f2';
  c.fillRect(0, 0, size, size);
  c.fillStyle = '#ffffff';
  c.fillRect(edge, edge, length, length);
  if (!runs && current >= 0) {
    c.fillStyle = '#ffebbb';
    c.fillRect(edge, pos(current), length, step);
  }
  for (const [n, { inset, gap, paint }] of rows.entries()) {
    c.fillStyle = runs ? '#dbe9e6' : n === current ? '#db6e23' : '#198576';
    c.fillRect(pos(inset), pos(n), paint * step, step);
    if (gap) c.fillRect(pos(d - inset - paint), pos(n), paint * step, step);
  }
  if (runs) {
    for (const [i, { col, row, dx, dy, count }] of runs.entries()) {
      c.fillStyle = i === Math.max(0, current) ? '#db6e23' : i < current ? '#198576' : '#88beb7';
      for (let k = 0; k < count; k++) c.fillRect(pos(col + k * dx), pos(row + k * dy), step, step);
    }
  }
  for (const major of [false, true]) {
    c.beginPath();
    for (let i = 0; i <= d; i++) {
      if ((i === 0 || i === d || i % 5 === 0) !== major) continue;
      c.moveTo(pos(i), edge);
      c.lineTo(pos(i), size - edge);
      c.moveTo(edge, pos(i));
      c.lineTo(size - edge, pos(i));
    }
    c.lineWidth = size * (major ? 0.0016 : 0.001);
    c.strokeStyle = major ? '#193b4b65' : '#264a5733';
    c.stroke();
  }
  c.beginPath();
  c.moveTo(size / 2, edge);
  c.lineTo(size / 2, size - edge);
  c.moveTo(edge, size / 2);
  c.lineTo(size - edge, size / 2);
  c.setLineDash([size / 120, size / 150]);
  c.strokeStyle = '#10384aaa';
  c.lineWidth = size / 500;
  c.stroke();
  c.setLineDash([]);
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  c.font = '600 ' + size * 0.023 + 'px' + font;
  c.fillStyle = '#305064';
  c.fillText('北', edge / 2, edge / 2);
  const tick = d <= 24 ? 1 : d <= 50 ? 2 : d <= 110 ? 5 : 10;
  for (let i = 0; i < d; i++) {
    if ((i + 1) % tick) continue;
    for (const a of [edge / 2, size - edge / 2]) {
      c.fillText(i + 1, pos(i + 0.5), a);
      c.fillText(i + 1, a, pos(i + 0.5));
    }
  }
  if (runs) {
    const { col, row, dx, dy, count } = runs[Math.max(0, current)];
    const cx = pos(col + 0.5),
      cy = pos(row + 0.5);
    const tailX = cx - step * dx * 0.37,
      tailY = cy - step * dy * 0.37;
    const length = (count - 0.26) * step * Math.hypot(dx, dy);
    const tip = Math.min(length * 0.38, size * 0.018);
    c.save();
    c.translate(tailX, tailY);
    c.rotate(Math.atan2(dy, dx));
    c.lineCap = c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(length, 0);
    c.moveTo(length - tip, -tip * 0.75);
    c.lineTo(length, 0);
    c.lineTo(length - tip, tip * 0.75);
    c.strokeStyle = '#ffffff';
    c.lineWidth = Math.min(step * 0.27, size * 0.009);
    c.stroke();
    c.strokeStyle = '#963907';
    c.lineWidth *= 0.55;
    c.stroke();
    c.restore();
  } else if (current >= 0) {
    const cy = pos(current + 0.5);
    c.lineWidth = Math.min(size / 330, step / 3);
    c.strokeStyle = '#ae480f';
    c.strokeRect(edge, pos(current), length, step);
    for (const a of [edge / 2, size - edge / 2]) {
      c.fillStyle = '#eef4f2';
      c.fillRect(a - edge / 2, cy - size * 0.032, edge, size * 0.064);
      c.fillStyle = '#993c09';
      c.beginPath();
      c.roundRect(a - edge * 0.45, cy - edge * 0.3, edge * 0.9, edge * 0.6, edge * 0.2);
      c.fill();
      c.fillStyle = '#ffffff';
      c.fillText(current + 1, a, cy);
    }
  }
  c.beginPath();
  c.arc(size / 2, size / 2, Math.min(size * 0.009, step * 0.25), 0, 2 * Math.PI);
  c.fillStyle = '#c62567';
  c.fill();
  c.lineWidth = size / 350;
  c.strokeStyle = '#ffffff';
  c.stroke();
  c.restore();
}

export function printSheet(canvas, shape, caption, runs = null) {
  const { diameter: d, rows } = shape;
  const n = runs ? Math.ceil(runs.length / 4) : Math.ceil(d / 2);
  const width = Math.max(1080, d * 11);
  const rowHeight = Math.round(width * 0.044);
  const header = Math.round(width * 0.13);
  const inset = Math.round(width * 0.04);
  const square = width - 2 * inset;
  const top = header + square + rowHeight;
  canvas.width = width;
  canvas.height = top + (n + 2) * rowHeight + inset;
  const c = canvas.getContext('2d');
  c.fillStyle = '#1e232d';
  c.fillRect(0, 0, width, canvas.height);
  c.textBaseline = 'middle';
  c.font = 'bold ' + width * 0.033 + 'px' + font;
  c.fillStyle = '#f6f8ff';
  c.fillText(circleName(shape) + (runs ? ' · 沿外圈' : ''), inset, header * 0.36);
  c.textAlign = 'right';
  c.fillStyle = '#80e4c8';
  c.fillText('MoBuild', width - inset, header * 0.36);
  c.textAlign = 'left';
  c.font = '500 ' + width * 0.021 + 'px' + font;
  c.fillStyle = '#cfdae6';
  c.fillText(caption, inset, header * 0.76, width - 2 * inset);
  c.save();
  c.translate(inset, header);
  drawDiagram(c, square, shape, -1, runs);
  c.restore();
  if (runs) {
    c.fillText(
      shape.connectivity === 8
        ? '从橙色段最左格起笔，含首格。斜走一格时横竖各移一格，只画落点。'
        : '从橙色段最左格开始，顺时针画。第 1 段含起笔格，转角不重复画。',
      inset,
      top - rowHeight * 0.45,
      square,
    );
    c.fillStyle = '#80e4c8';
    c.fillText(
      '按编号从左到右读。图上北下南，向右 X 增大，向下 Z 减小。',
      inset,
      top + rowHeight * 0.5,
      square,
    );
    runs.forEach((run, i) => {
      const x = inset + ((i % 4) * square) / 4;
      const y = top + (1 + Math.floor(i / 4)) * rowHeight;
      c.fillStyle = Math.floor(i / 4) % 2 ? '#283341' : '#24303b';
      c.fillRect(x, y, square / 4, rowHeight);
      c.fillStyle = '#aebfce';
      c.fillText(i + 1, x + square * 0.015, y + rowHeight * 0.5);
      c.fillStyle = '#edf1f7';
      c.fillText(runText(run), x + square * 0.075, y + rowHeight * 0.5);
    });
    c.fillStyle = '#aebfce';
    c.fillText(
      (shape.connectivity === 8
        ? '末格与起笔格斜角相接，外圈闭合。'
        : '最后一段紧邻起笔格，外圈闭合。') +
        (shape.width === 1 ? '' : '浅色内部另按逐行图补齐，已画的外圈跳过。'),
      inset,
      top + (n + 1.65) * rowHeight,
      square,
    );
    return canvas;
  }
  c.fillText(
    '从北往南数行，左右对称。空格从外框左边数，留格从第一段末尾数。',
    inset,
    top - rowHeight * 0.45,
    width - 2 * inset,
  );
  function row(i, values) {
    c.fillStyle = i % 2 ? '#283341' : '#24303b';
    c.fillRect(inset, top + rowHeight * i, square, rowHeight);
    c.fillStyle = i ? '#edf1f7' : '#80e4c8';
    const columns = [0.02, 0.24, 0.45, 0.68];
    for (const [j, value] of values.entries())
      c.fillText(value, inset + columns[j] * square, top + rowHeight * (i + 0.5));
  }
  row(0, ['行号（上下对称）', '从第几列起笔', '每侧先空（格）', '画法（格）']);
  for (let i = 0; i < n; i++) {
    const { inset: skip, paint, gap } = rows[i];
    const numbers = i + 1 === d - i ? String(i + 1) : i + 1 + ' / ' + (d - i);
    row(i + 1, [numbers, String(skip + 1), String(skip), rowText({ inset: 0, paint, gap })]);
  }
  c.fillStyle = '#aebfce';
  c.fillText('粉点标记圆心。画完一行，下移一格再对照下一行。', inset, top + (n + 1.65) * rowHeight);
  return canvas;
}
