import { W, H, worldBounds, fresh } from '../../core/island.js';
import { corners } from '../../core/corners.js';
import { isTrim } from '../../core/import/features.js';
import { isStructure, structureCenter } from '../../core/structures.js';
import { dimensions } from '../../core/construction.js';
import { drawStructure } from '../map/structures.js';
import { drawOverview } from '../map/navigator.js';
import { ridgePath, trimFace } from '../map/trim.js';

const [west, , , north] = worldBounds;
const colors = {
  chosen: '#086258',
  available: '#395773',
  check: '#b05217',
  info: '#56528a',
  added: '#00785a',
  removed: '#ad3845',
  changed: '#99540c',
};
const clamp = (v, l, r) => Math.min(r, Math.max(l, v));

function position(p) {
  if (p.model) p = structureCenter(p.model);
  const shift = isTrim(p) || p.terrain ? 0.5 : 1;
  const [dx, dz] = corners[p.multiple ? p.turn : 0];
  return [p.x - west + shift + dx / 4, north - p.z + shift - dz / 4];
}

function symbol(ctx, p, x, y, size, key, active) {
  // Shared cells have a separate hit target and selection colour per quadrant.
  if (p.multiple) size /= 2;
  const outline = key === 'available' || key === 'check';
  const ink = colors[key];
  const r = clamp(size * 0.38, 3, 10);
  ctx.beginPath();
  if (p.kind === 'notch' && size > 5) {
    const [dx, dz] = corners[p.turn];
    ctx.moveTo(x - dx * r, y - dz * r);
    ctx.lineTo(x - dx * r * 0.35, y - dz * r);
    ctx.lineTo(x - dx * r * 0.35, y - dz * r * 0.2);
    ctx.lineTo(x + dx * r * 0.2, y + dz * r * 0.35);
    ctx.lineTo(x + dx * r, y + dz * r * 0.35);
    ctx.lineTo(x + dx * r, y + dz * r);
    ctx.lineTo(x - dx * r, y + dz * r);
    ctx.closePath();
  } else if (p.multiple && size > 5) {
    if (p.corner) trimFace(ctx, p.corner, false, x - size / 2, y - size / 2, size);
    else ctx.rect(x - size / 2, y - size / 2, size, size);
  } else if (p.kind === 'ridge' && p.corner && size > 9)
    ridgePath(ctx, p.corner, x - size / 2, y - size / 2, size);
  else if (isTrim(p) && p.corner && size > 9)
    trimFace(ctx, p.corner, false, x - size / 2, y - size / 2, size);
  else if (isStructure(p) || p.kind === 'obstacle') {
    const w = p.kind === 'obstacle' ? p.w / 12 : p.axis === 'x' ? p.span : 1;
    const d = p.kind === 'obstacle' ? p.d / 12 : p.axis === 'z' ? p.span : 1;
    const width = Math.max(2 * r, w * size),
      depth = Math.max(2 * r, d * size);
    ctx.rect(x - width / 2, y - depth / 2, width, depth);
  } else if (p.kind === 'farm' || p.terrain) ctx.rect(x - r, y - r, 2 * r, 2 * r);
  else ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = outline ? '#fffcf4' : ink;
  ctx.strokeStyle = outline ? ink : '#ffffff';
  ctx.lineWidth = outline ? 1.9 : 1.2;
  if (p.model && size >= 4) {
    const [w, d] = dimensions(p.model);
    drawStructure(ctx, p.model, x - (w * size) / 2, y - (d * size) / 2, size);
    ctx.strokeStyle = ink;
    ctx.strokeRect(x - (w * size) / 2, y - (d * size) / 2, w * size, d * size);
  } else {
    ctx.fill();
    ctx.stroke();
  }
  if (active) {
    ctx.beginPath();
    ctx.arc(x, y, Math.max(9, r + 5, size * 0.72), 0, 2 * Math.PI);
    ctx.strokeStyle = '#19334a';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffdc60';
    ctx.stroke();
  }
}

export function attachSurveyMap({ $, document, window }, pick) {
  const canvas = $('surveyMap'),
    ctx = canvas.getContext('2d');
  const terrain = document.createElement('canvas');
  terrain.width = W * 6;
  terrain.height = H * 6;
  let island,
    rows = [],
    active,
    drag,
    frames = [],
    width = 0,
    height = 0,
    cx,
    cy,
    zoom = 1;
  const scale = () => {
    const [x, r, z, t] = island.bounds[0];
    return zoom * Math.min(width / (r - x + 13), height / (t - z + 13));
  };
  function draw() {
    if (!island || !canvas.clientWidth || !canvas.clientHeight) return;
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (
      canvas.width !== Math.round(width * ratio) ||
      canvas.height !== Math.round(height * ratio)
    ) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    const s = scale(),
      left = width / 2 - s * cx,
      top = height / 2 - s * cy;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#244e65';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(terrain, left, top, W * s, H * s);
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#524382';
    for (const f of frames) {
      const shift = f.terrain ? 0 : 0.5;
      ctx.strokeRect(
        left + (f.x - west + shift) * s,
        top + (north - f.z + shift) * s,
        f.w * s,
        f.d * s,
      );
    }
    ctx.restore();
    for (const [i, row] of rows.entries()) {
      const [u, v] = position(row.point);
      row.x = left + u * s;
      row.y = top + v * s;
      if (
        i !== active &&
        row.x > -100 &&
        row.y > -100 &&
        row.x < width + 100 &&
        row.y < height + 100
      )
        symbol(ctx, row.point, row.x, row.y, s, row.color, false);
    }
    const selected = rows[active];
    if (selected) symbol(ctx, selected.point, selected.x, selected.y, s, selected.color, true);
    $('surveyIn').disabled = zoom >= 16;
    $('surveyOut').disabled = zoom <= 1;
  }
  function fit(frame) {
    if (!island) return;
    const [x, r, z, t] = island.bounds[0];
    cx = (x + r + 1) / 2 - west;
    cy = north + 1 - (z + t + 1) / 2;
    zoom = 1;
    if (frame && width && height) {
      cx = frame.x - west + (frame.w + 1) / 2;
      cy = north - frame.z + (frame.d + 1) / 2;
      const target = Math.min(width / (frame.w + 4), height / (frame.d + 4), 38);
      zoom = clamp(target / scale(), 1, 16);
    }
    draw();
  }
  function magnify(factor, x = width / 2, y = height / 2) {
    if (!island || !width || !height) return;
    const old = scale();
    zoom = clamp(zoom * factor, 1, 16);
    if (zoom === 1) return fit();
    const amount = 1 / old - 1 / scale();
    cx = clamp(cx + (x - width / 2) * amount, 0, W);
    cy = clamp(cy + (y - height / 2) * amount, 0, H);
    draw();
  }
  $('surveyIn').onclick = () => magnify(1.5);
  $('surveyOut').onclick = () => magnify(1 / 1.5);
  $('surveyFit').onclick = () => fit();
  canvas.onwheel = (e) => {
    e.preventDefault();
    magnify(Math.exp(-0.002 * e.deltaY), e.offsetX, e.offsetY);
  };
  canvas.onpointerdown = (e) => {
    if (!island || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.offsetX, y: e.offsetY, cx, cy };
  };
  canvas.onpointermove = (e) => {
    if (drag?.id !== e.pointerId) return;
    const dx = e.offsetX - drag.x,
      dy = e.offsetY - drag.y;
    if (Math.hypot(dx, dy) > 4) drag.moved = true;
    if (!drag.moved) return;
    cx = clamp(drag.cx - dx / scale(), 0, W);
    cy = clamp(drag.cy - dy / scale(), 0, H);
    draw();
  };
  canvas.onpointerup = (e) => {
    if (drag?.id !== e.pointerId) return;
    if (!drag.moved) {
      let best = Infinity,
        hit = -1;
      for (const [i, row] of rows.entries()) {
        const d = Math.hypot(row.x - e.offsetX, row.y - e.offsetY);
        if (d < best && d <= Math.max(10, scale() * 0.65)) {
          best = d;
          hit = i;
        }
      }
      if (hit >= 0) pick(hit);
    }
    drag = null;
  };
  canvas.onlostpointercapture = () => {
    drag = null;
  };
  new window.ResizeObserver(draw).observe(canvas);
  return {
    fit,
    start(base, items) {
      island = base;
      rows = [];
      active = -1;
      frames = [];
      const bg = terrain.getContext('2d');
      bg.setTransform(6, 0, 0, 6, 0, 0);
      drawOverview(bg, island, { ...fresh(), items }, 0, true);
      fit();
    },
    set(points, borders, index, legend) {
      rows = points;
      frames = borders;
      active = index;
      $('surveyLegend').replaceChildren(
        ...legend.map(([key, label]) => {
          const node = document.createElement('span'),
            dot = document.createElement('i');
          dot.style.setProperty('--point', colors[key]);
          if (['available', 'check'].includes(key)) dot.className = 'hollow';
          node.append(dot, label);
          return node;
        }),
      );
      draw();
    },
    focus(index, locate) {
      active = index;
      if (locate && rows[index]) {
        [cx, cy] = position(rows[index].point);
        const target = rows[index].point.multiple ? 32 : 16;
        zoom = clamp(Math.max(zoom, (zoom * target) / scale()), 1, 16);
      }
      draw();
    },
    clear() {
      rows = [];
      frames = [];
      island = drag = null;
      terrain.getContext('2d').clearRect(0, 0, W, H);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    },
  };
}
