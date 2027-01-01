import { fixedNames, civicFloors, usesDefaultLots } from '../../core/island.js';
export function renderFixed({ lots }, c, s, X, Y, output, offset, marks) {
  c.save();
  const calibrated = usesDefaultLots(lots);
  const floor = offset && calibrated;
  if (floor) {
    // The protected half-cell rim remains visible outside the floor grid.
    c.fillStyle = '#bac8d7';
    for (const [a, b, w, d] of lots) c.fillRect(X(a), Y(b + d - 1), w * s, d * s);
  }
  const boxes = floor ? civicFloors : lots;
  const inset = floor ? offset * s : 0;
  for (let i = 0; i < boxes.length; i++) {
    const [a, b, w, d] = boxes[i],
      x = X(a) + inset,
      y = Y(b + d - 1) + inset,
      width = w * s,
      height = d * s;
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
    if (s >= 4) {
      c.beginPath();
      for (let j = 1; j < w; j++) {
        c.moveTo(x + j * s, y);
        c.lineTo(x + j * s, y + height);
      }
      for (let j = 1; j < d; j++) {
        c.moveTo(x, y + j * s);
        c.lineTo(x + width, y + j * s);
      }
      c.strokeStyle = '#43536833';
      c.lineWidth = output ? 1 : 0.55;
      c.stroke();
    }
    c.strokeStyle = '#465771';
    c.lineWidth = output ? 6 : 3;
    c.strokeRect(x, y, width, height);
    const wings = i === 1 && w === 20 && (d === 6 || d === 7);
    const north = wings && d === 7 ? s : 0;
    const bodyTop = y + north,
      bodyHeight = height - north;
    if (north) {
      c.fillStyle = '#586b8745';
      c.fillRect(x, y, width, north);
      c.strokeStyle = '#46577199';
      c.beginPath();
      c.moveTo(x, bodyTop);
      c.lineTo(x + width, bodyTop);
      c.stroke();
    }
    if (wings) {
      c.fillStyle = '#e1e5eb66';
      for (const offset of [0, 16]) c.fillRect(x + offset * s, bodyTop, 4 * s, bodyHeight);
      c.strokeStyle = '#46577199';
      c.lineWidth = output ? 2 : 1;
      c.beginPath();
      for (const offset of [4, 16]) {
        c.moveTo(x + offset * s, bodyTop);
        c.lineTo(x + offset * s, y + height);
      }
      c.stroke();
      if (s >= 12) {
        c.font =
          'bold ' +
          Math.min(19, s * 0.92) +
          'px IslandFont, "PingFang SC", "Microsoft YaHei", sans-serif';
        c.fillStyle = '#263d57';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        for (const offset of [2, 18]) c.fillText('4 × 6', x + offset * s, bodyTop + bodyHeight / 2);
      }
    }
    // Keep each label between rows of NW marks, including the shared rim.
    const fs = Math.min(
      output ? 31 : 17,
      (wings ? 12 * s : width) / 4.8,
      bodyHeight * 0.52,
      marks ? Math.max(7, s * 0.55) : Infinity,
    );
    if (fs >= 7) {
      c.fillStyle = '#263d57';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = 'bold ' + fs + 'px IslandFont, "PingFang SC", "Microsoft YaHei", sans-serif';
      const sub = bodyHeight > fs * 3.3 && width > fs * 5.1,
        cy = bodyTop + bodyHeight / 2,
        titleY = marks
          ? y + (Math.floor((d - (sub ? 2 : 1)) / 2) + 0.65) * s
          : cy - (sub ? fs * 0.58 : 0);
      c.fillText(fixedNames[i], x + width / 2, titleY);
      if (sub) {
        c.font =
          'bold ' + fs * 0.79 + 'px IslandFont, "PingFang SC", "Microsoft YaHei", sans-serif';
        c.fillText(
          (wings ? 12 : w) + ' × ' + (wings ? 6 : d) + (floor ? ' 地板格' : ' 地形格'),
          x + width / 2,
          marks ? titleY + s : cy + fs * 0.77,
        );
      }
    }
    c.restore();
  }
  if (calibrated && !floor && s >= 14) {
    const [x, z, width] = lots[1];
    c.fillStyle = '#465771';
    c.fillRect(X(x), Y(z), width * s, s);
    c.fillStyle = '#f7faff';
    c.font =
      Math.min(s * (marks ? 0.55 : 0.7), 16) +
      'px IslandFont, "PingFang SC", "Microsoft YaHei", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('两区共用一排支撑', X(x) + (width * s) / 2, Y(z) + s * (marks ? 0.65 : 0.5));
  }
  c.restore();
}
