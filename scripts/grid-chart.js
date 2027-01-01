import { createCanvas } from '@napi-rs/canvas';
import { cellAt, FLOOR_OFFSET } from '../src/core/grid.js';
import { fresh, idx } from '../src/core/island.js';
import { drawFloor, drawObjects } from '../src/renderer/map/decorations.js';

// Use the editor's tile decorations, plant models and picking convention in both views.
function courtyard() {
  const plan = fresh();
  for (let x = 382; x <= 389; x++)
    for (let z = 251; z <= 256; z++) {
      const i = idx(x, z);
      plan.ground[i] = 1;
      plan.paving[i] = 3;
      if ([385, 386].includes(x) && [253, 254].includes(z)) plan.stamp[i] = 1;
    }
  return plan;
}

export function gridChart(island) {
  const plan = courtyard();
  const canvas = createCanvas(1360, 640);
  const c = canvas.getContext('2d');
  c.fillStyle = '#18212c';
  c.fillRect(0, 0, canvas.width, canvas.height);
  function label(text, x, y, size, color = '#f5f9fc') {
    c.fillStyle = color;
    c.font = 'bold ' + size + 'px IslandFont, sans-serif';
    c.fillText(text, x, y);
  }
  label('莫建 MoBuild', 28, 47, 26, '#81e0c8');
  label('同一座庭院，两套格网', 230, 47, 26);
  const width = 644;
  for (const shift of [FLOOR_OFFSET, 0]) {
    const left = shift ? 24 : 692;
    function panel(top, title, detail, cx, cz, size, height) {
      c.save();
      c.translate(left, top);
      c.fillStyle = '#2c394a';
      c.fillRect(0, 0, width, 56);
      label(title, 18, 36, 22);
      c.textAlign = 'right';
      label(detail, width - 18, 36, 19, '#c9e8ee');
      c.translate(0, 56);
      c.beginPath();
      c.rect(0, 0, width, height);
      c.clip();
      const X = (x) => width / 2 + (x - cx) * size;
      const Y = (z) => height / 2 + (cz - z - 1) * size;
      const floorX = (x) => X(x + FLOOR_OFFSET);
      const floorY = (z) => Y(z - FLOOR_OFFSET);
      const bounds = [378, 394, cz - 6, cz + 6].map(Math.floor);
      for (let x = bounds[0]; x <= bounds[1]; x++)
        for (let z = bounds[2]; z <= bounds[3]; z++) {
          c.fillStyle = ['#f3ecc9', '#e5eed4', '#cae4d7', '#b5d8cc'][plan.h[idx(x, z)]];
          c.fillRect(X(x), Y(z), size + 1, size + 1);
        }
      drawFloor(c, plan, island.shapes, false, size, floorX, floorY, bounds);
      for (const offset of [FLOOR_OFFSET - shift, shift]) {
        const active = offset === shift;
        c.beginPath();
        for (let n = -8; n <= 8; n++) {
          const x = X(Math.floor(cx) + n + offset);
          const y = Y(Math.floor(cz) + n - offset);
          c.moveTo(x, 0);
          c.lineTo(x, height);
          c.moveTo(0, y);
          c.lineTo(width, y);
        }
        c.setLineDash(active ? [] : [3, 4]);
        c.strokeStyle = active ? '#16414992' : '#16414940';
        c.lineWidth = active ? 1.6 : 1;
        c.stroke();
      }
      drawObjects(c, plan, null, size, floorX, floorY, bounds);
      const point = cellAt(cx + 0.08, cz + 0.08, shift);
      const x = X(point.x + shift);
      const y = Y(point.z - shift);
      c.fillStyle = '#25d7ad3b';
      c.fillRect(x, y, size, size);
      c.strokeStyle = '#086456';
      c.lineWidth = 3;
      c.strokeRect(x, y, size, size);
      c.restore();
    }
    const title = shift ? '物品、路面 · 地板格' : '山体、河流 · 地形格';
    panel(74, title, shift ? '每朵花在一格的中心' : '四朵花围成一个地形格', 386.5, 253.5, 116, 444);
  }
  label(
    '实线是当前格网，虚线是另一套格网。鼠标不动，切换工具后绿框横竖各偏半格。',
    28,
    canvas.height - 25,
    19,
    '#c6d6e5',
  );
  return canvas;
}
