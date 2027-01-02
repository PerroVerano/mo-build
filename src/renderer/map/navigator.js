import { drawStructure } from './structures.js';
import { FLOOR_OFFSET, civicPaving } from '../../core/grid.js';
import { W, H, palette, levels } from '../../core/island.js';
import {
  dimensions,
  surfaces,
  floorKind,
  referenceFloor,
  referenceRoads,
  referenceTerrain,
  visibleCorner,
  notchRelief,
} from '../../core/construction.js';
import { clamp } from './index.js';
import { ridgePath, ridgeWedges } from './trim.js';

export function drawOverview(bg, island, page, layer = 0, original = false) {
  const notches = page.notch.some(Boolean);
  bg.fillStyle = '#244e65';
  bg.fillRect(0, 0, W, H);
  for (let i = 0; i < W * H; i++) {
    const ground = page.ground[i],
      height = page.h[i];
    const shape = island.shapes[i * 3];
    if (!ground && !height && !shape) continue;
    const base = ['#244e65', '#92cbba', '#e2c694', '#efeede'][shape];
    const terrain = original && shape ? referenceTerrain(page, island.shapes, i) : 0;
    const h = original && shape && !height ? island.shapes[i * 3 + 2] : height % 8;
    if (layer && (height || (original && shape))) bg.fillStyle = levels[h];
    else if (terrain === 3) bg.fillStyle = palette[3][1];
    else bg.fillStyle = !layer && original && !height && h && shape === 3 ? levels[h] : base;
    const x = i % W,
      y = Math.floor(i / W);
    const cut = page.ridge[i] && visibleCorner(page, island.shapes, original, i, true);
    if (cut && (layer || (original && !height && terrain !== 3))) {
      bg.fillStyle = layer || h > 1 ? levels[h - 1] : base;
      bg.fillRect(x, y, 1, 1);
      bg.beginPath();
      ridgePath(bg, cut, x, y, 1);
      bg.fillStyle = levels[h];
      bg.fill();
    } else bg.fillRect(x, y, 1, 1);
    if (notches) {
      const { fill } = notchRelief(page, island.shapes, original, i);
      if (fill) {
        bg.fillStyle = levels[h + 1];
        ridgeWedges(bg, fill, x, y, 1);
      }
    }
  }
  if (!layer) {
    for (let i = 0; i < W * H; i++) {
      const kind = floorKind(page, i);
      const floor = !kind && original ? referenceFloor(page, island.shapes, i) : 0;
      if (!kind && !floor) continue;
      const finish = floor ? referenceRoads[floor]?.finish : page.paving[i];
      bg.fillStyle = finish ? surfaces[finish][1] : palette[floor === 1 ? 6 : kind][1];
      bg.fillRect((i % W) + FLOOR_OFFSET, Math.floor(i / W) + FLOOR_OFFSET, 1, 1);
    }
    bg.fillStyle = palette[3][1];
    for (let i = 0; i < W * H; i++)
      if (page.ground[i] === 3) bg.fillRect(i % W, Math.floor(i / W), 1, 1);
  }
  bg.fillStyle = '#a9d87d';
  for (const [x, z, w, h] of island.lots) bg.fillRect(x - 321, 311 - z - h, w, h);
  bg.fillStyle = '#74829b';
  for (const [l, b, r, t] of civicPaving(island.lots)) bg.fillRect(l - 321, 311 - t, r - l, t - b);
  for (const s of page.structures) {
    const [, d] = dimensions(s);
    drawStructure(bg, s, s.x - 321 + FLOOR_OFFSET, 311 - s.z - d + FLOOR_OFFSET, 1);
  }
  bg.fillStyle = '#a8684b';
  for (const item of page.items) {
    const [w, d] = dimensions(item);
    bg.fillRect(item.x - 321 + FLOOR_OFFSET, 311 - item.z - d + FLOOR_OFFSET, w, d);
  }
}

// The overview is a two-pixel-per-cell copy. Panning only moves the viewport outline.
export function attachNavigator(editor) {
  const { $, state, map, island, refresh, document } = editor;
  const node = $('navigatorMap'),
    ctx = node.getContext('2d');
  const backing = document.createElement('canvas');
  backing.width = W * 2;
  backing.height = H * 2;
  const bg = backing.getContext('2d');
  let last,
    override = null,
    drag;
  function render() {
    const page = map.sheet();
    bg.setTransform(2, 0, 0, 2, 0, 0);
    drawOverview(bg, island, page, state.layer, $('original').checked);
  }
  // Use the space left by the zoom controls, even in a narrow split view.
  // Keep the length in map units exact instead of clipping the line.
  const ruler = $('mapScale');
  let lastSize,
    available = 0;
  function updateScale() {
    const size = state.size;
    if (!size || state.in3D || size === lastSize) return;
    lastSize = size;
    const units = [0.5, 1, 2, 5, 10, 20, 50, 100];
    const unit =
      units.filter((n) => n * size <= available).find((n) => n * size >= 48) ||
      units.findLast((n) => n * size <= available);
    ruler.hidden = !unit;
    if (unit) {
      ruler.textContent = unit + ' 格';
      ruler.style.setProperty('--length', unit * size + 'px');
    }
  }
  new editor.window.ResizeObserver(([entry]) => {
    available = entry.contentRect.width;
    lastSize = undefined;
    updateScale();
  }).observe(ruler.parentElement);
  function update() {
    updateScale();
    const visible =
      !state.in3D &&
      !state.review &&
      !state.selecting &&
      (override ?? (!state.draft && state.size / state.baseSize > 1.55 && state.cw > 580));
    $('navigator').hidden = !visible;
    $('showNavigator').classList.toggle('on', visible);
    $('showNavigator').setAttribute('aria-pressed', String(visible));
    if (!visible) return;
    const key = [state.revision, state.active, state.layer, $('original').checked].join('/');
    if (last !== key) {
      render();
      last = key;
    }
    const scale = node.width / W;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(backing, 0, 0, W, H);
    const x = (31 - state.left) / state.size,
      y = (23 - state.topY) / state.size;
    const w = (state.cw - 31) / state.size,
      h = (state.ch - 23) / state.size;
    ctx.fillStyle = '#10182475';
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.rect(x, y, w, h);
    ctx.fill('evenodd');
    ctx.strokeStyle = map.chrome['on-accent'];
    ctx.lineWidth = 4;
    ctx.strokeRect(x, y, w, h);
    ctx.strokeStyle = map.chrome.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
  }
  function locate(e) {
    const rect = node.getBoundingClientRect();
    const x = clamp(((e.clientX - rect.left) * W) / rect.width, 0, W);
    const y = clamp(((e.clientY - rect.top) * H) / rect.height, 0, H);
    state.left = (state.cw + 31) / 2 - state.size * x;
    state.topY = (state.ch + 23) / 2 - state.size * y;
    state.hover = state.measure = null;
    refresh();
  }
  node.onpointerdown = (e) => {
    if (state.drag || e.button !== 0) return;
    node.setPointerCapture(e.pointerId);
    drag = e.pointerId;
    locate(e);
  };
  node.onpointermove = (e) => {
    if (e.pointerId === drag) locate(e);
  };
  node.onlostpointercapture = () => {
    drag = null;
  };
  $('showNavigator').onclick = () => {
    override = $('navigator').hidden;
    update();
  };
  $('hideNavigator').onclick = () => {
    override = false;
    update();
  };
  return update;
}
