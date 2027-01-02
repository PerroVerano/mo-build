import { drawStructure } from '../map/structures.js';
import { drawHabitat } from './habitat-plan.js';
import { FLOOR_OFFSET } from '../../core/grid.js';
import { palette } from '../../core/island.js';
import { dimensions, surfaces } from '../../core/construction.js';
import { exposedRidge, exposedRoad, isExposed, notchGeometry } from '../../core/corners.js';
import { ridgePath, ridgeWedges, trimFace } from '../map/trim.js';
import { inFront, polygon } from '../overlay.js';

const relief = [
  '#d7e9c8',
  '#badc9e',
  '#9bcc87',
  '#76b783',
  '#5fa88a',
  '#46968b',
  '#418189',
  '#426582',
];

// Generate previews directly from both grids, including imported parts.
export function partThumbnail(canvas, part, padding = 6) {
  if (part.habitat) return drawHabitat(canvas, part, { padding, frame: padding === 0 });
  const c = canvas.getContext('2d');
  const { w, d, terrain, floor } = part;
  const scale = Math.min((canvas.width - 2 * padding) / w, (canvas.height - 2 * padding) / d);
  c.save();
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.translate(
    Math.round((canvas.width - scale * w) / 2),
    Math.round((canvas.height - scale * d) / 2),
  );
  c.scale(scale, scale);
  const expand = 0.6 / scale;
  function neighbours(i, width, depth, read, outside = true) {
    return (dx, dz) => {
      const x = (i % width) + dx,
        y = Math.floor(i / width) - dz;
      return x < 0 || x >= width || y < 0 || y >= depth ? outside : read(x + y * width);
    };
  }
  function tile(x, y, corner = 0, under, hill = false) {
    if (!corner) return c.fillRect(x, y, 1 + expand, 1 + expand);
    if (under) {
      const face = c.fillStyle;
      c.fillStyle = under;
      c.fillRect(x, y, 1 + expand, 1 + expand);
      c.fillStyle = face;
    }
    if (hill) {
      c.beginPath();
      ridgePath(c, corner, x, y, 1);
    } else trimFace(c, corner, false, x, y);
    c.fill();
  }
  const notches = part.notch.some(Boolean);
  for (let i = 0; i < w * d; i++) {
    const h = terrain[i * 3] % 8,
      ridge = terrain[i * 3 + 1];
    const corner =
      h &&
      ridge &&
      exposedRidge(
        ridge,
        neighbours(i, w, d, (j) => terrain[j * 3] % 8 < h),
      );
    c.fillStyle = relief[h];
    tile(i % w, Math.floor(i / w), corner, relief[h - 1], true);
    if (notches) {
      const { fill } = notchGeometry(
        neighbours(i, w, d, (j) => terrain[j * 3] % 8, -1),
        neighbours(i, w, d, (j) => part.notch[j], 0),
      );
      if (fill) {
        c.fillStyle = relief[h + 1];
        ridgeWedges(c, fill, i % w, Math.floor(i / w), 1);
      }
    }
  }
  for (let i = 0; i < floor.length; i += 5) {
    const k = floor[i],
      p = floor[i + 1];
    const x = ((i / 5) % (w - 1)) + 0.5,
      y = Math.floor(i / 5 / (w - 1)) + 0.5;
    if (k) {
      const cut = floor[i + 3],
        under = floor[i + 4];
      const corner =
        cut &&
        exposedRoad(
          cut,
          neighbours(i / 5, w - 1, d - 1, (j) => floor[5 * j] !== 1),
        );
      c.fillStyle = p ? surfaces[p][1] : palette[k][1];
      tile(x, y, corner, under && palette[under][1]);
    }
    if (floor[i + 2]) {
      c.fillStyle = '#ed8eaa';
      c.fillRect(x - 0.14, y - 0.14, 1.28, 1.28);
    }
  }
  for (let i = 0; i < w * d; i++)
    if (terrain[3 * i + 2]) {
      c.fillStyle = ['#36a8c9', '#40bcda', '#45b1d7', '#2595b7'][terrain[3 * i] % 4];
      const bank = terrain[3 * i + 2] - 1;
      tile(
        i % w,
        Math.floor(i / w),
        bank &&
          isExposed(
            bank,
            neighbours(i, w, d, (j) => !terrain[3 * j + 2]),
          )
          ? bank
          : 0,
      );
    }
  for (const s of part.structures) drawStructure(c, s, s.x + FLOOR_OFFSET, s.y + FLOOR_OFFSET, 1);
  for (const item of part.items) {
    const [a, b] = dimensions(item);
    const x = item.x + 0.5 + a / 2,
      y = item.y + 0.5 + b / 2;
    c.beginPath();
    c.arc(x, y, Math.max(0.58, Math.min(a, b) / 2), 0, Math.PI * 2);
    c.fillStyle =
      item.id === 'flower'
        ? '#fae4ac'
        : item.id === 'fountain'
          ? '#4ab4cf'
          : item.id === 'bench'
            ? '#ad6749'
            : '#367455';
    c.fill();
    c.lineWidth = 0.12;
    c.strokeStyle = '#324a4780';
    c.stroke();
    if (item.id === 'fountain') {
      c.lineWidth = 0.25;
      c.strokeStyle = '#fff1d4';
      c.stroke();
      c.fillStyle = 'white';
      c.fillRect(x - 0.25, y - 0.25, 0.5, 0.5);
    }
  }
  c.restore();
}

export function drawPartFrame(ctx, state, project, three = false) {
  const box = state.draft || state.board.plan.instances.find((v) => v.id === state.selectedPart);
  if (!box) return;
  const { x, z, w, d } = box;
  const corners = [
    [x, z + 1],
    [x + w, z + 1],
    [x + w, z - d + 1],
    [x, z - d + 1],
  ].map(([a, b]) => project(a, b));
  if (!corners.some(inFront)) return;
  const c = ctx;
  const error = box.error;
  const color = error ? '#ff8471' : state.draft ? '#71ffdb' : '#c3b2ff';
  c.save();
  c.beginPath();
  polygon(c, corners);
  if (error) {
    c.fillStyle = '#ed56412e';
    c.fill();
    if (!three && box.image) {
      c.globalAlpha = 0.54;
      c.drawImage(
        box.image,
        ...corners[0],
        corners[2][0] - corners[0][0],
        corners[2][1] - corners[0][1],
      );
      c.globalAlpha = 1;
    }
  }
  c.lineWidth = 4;
  c.strokeStyle = '#122c3dcc';
  c.stroke();
  c.lineWidth = 2;
  if (state.draft) c.setLineDash([7, 4]);
  c.strokeStyle = color;
  c.stroke();
  c.setLineDash([]);
  for (const [a, b] of corners.filter(inFront)) {
    c.fillStyle = '#17283b';
    c.fillRect(a - 4, b - 4, 8, 8);
    c.fillStyle = color;
    c.fillRect(a - 3, b - 3, 6, 6);
  }
  const [a, b] = corners.find(inFront);
  const label = box.name.slice(0, 20) + '    ' + w + ' × ' + d;
  c.font = '600 12px -apple-system, "PingFang SC", sans-serif';
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  const width = c.measureText(label).width + 18;
  const y = b < 53 ? b + 8 : b - 29;
  const left = Math.max(three ? 6 : 32, Math.min(a, state.cw - width - 6));
  c.fillStyle = '#192635f5';
  c.beginPath();
  c.roundRect(left, y, width, 23, 4);
  c.fill();
  c.fillStyle = color;
  c.fillText(label, left + 9, y + 12);
  c.restore();
}
