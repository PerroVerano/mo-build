import { fresh, idx, worldBounds } from '../../core/island.js';
import { cellAt } from '../../core/grid.js';
import { clamp } from '../map/index.js';
import { camera, chart, chartOffset } from './chart.js';

// Keep map marks on their own canvas. They must never appear on a printed
// construction sheet or in a frame used for step-by-step playback.
const symbols = {
  low: '↑',
  high: '↓',
  missingWater: '缺',
  extraWater: '多',
  waterLevel: '差',
  pending: '?',
  matched: '✓',
};
const colors = { matched: '#08755e', pending: '#995209', different: '#bd2b51' };
const [west, east, south, north] = worldBounds;

export function attachCheckMap({ $, window }, { pick, select, hover }) {
  const canvas = $('checkMap');
  const blank = fresh();
  let goal,
    live,
    view,
    drag,
    selection,
    report,
    layer,
    highlighted,
    islandBox,
    previewing = false,
    focus,
    frame,
    choosing = false,
    actual = false;
  const size = () => [canvas.clientWidth, canvas.clientHeight];
  function overlay(c, X, Y, s) {
    const [width, height] = size();
    c.save();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = 'bold ' + Math.min(16, s * 0.53) + 'px system-ui';
    if (layer) layer.draw(c, X, Y, s);
    for (const cell of layer ? [] : (report?.cells ?? [])) {
      const x = X(cell.x),
        y = Y(cell.z);
      if (x < -s || y < -s || x > width || y > height) continue;
      const color = colors[cell.kind] ?? colors.different;
      const mark = s >= 15;
      const muted = highlighted && !highlighted.has(cell);
      const span = mark ? Math.min(24, s * 0.78) : Math.max(2, s * 0.91);
      const gap = (s - span) / 2;
      c.fillStyle = color;
      c.globalAlpha = muted ? 0.16 : mark ? 0.94 : cell.kind === 'matched' ? 0.58 : 0.9;
      c.fillRect(x + gap, y + gap, span, span);
      c.globalAlpha = 1;
      if (mark && !muted) {
        c.fillStyle = '#ffffff';
        c.fillText(symbols[cell.kind], x + s / 2, y + s / 2);
      }
    }
    const box = drag?.box ?? selection;
    if (box) {
      const x = X(box.x),
        y = Y(box.z),
        w = s * box.w,
        d = s * box.d;
      c.fillStyle = '#182d4f60';
      c.beginPath();
      c.rect(0, 0, width, height);
      c.rect(x, y, w, d);
      c.fill('evenodd');
      c.strokeStyle = '#19334a';
      c.lineWidth = 3;
      c.strokeRect(x, y, w, d);
      c.strokeStyle = '#f5fbf9';
      c.setLineDash([6, 4]);
      c.lineWidth = 2;
      c.strokeRect(x, y, w, d);
    }
    c.restore();
  }
  function draw() {
    frame = null;
    if (!goal || !$('checkDialog').open) return;
    const [w, h] = size();
    if (!w || !h) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    const c = canvas.getContext('2d');
    c.scale(ratio, ratio);
    chart(c, w, h, view, {
      guide: layer?.island ? { ...goal, island: layer.island, ref: true } : actual ? live : goal,
      page: layer?.island || actual ? blank : goal.plan,
      focus,
      overlay,
    });
  }
  function queue() {
    if (!frame) frame = window.requestAnimationFrame(draw);
  }
  function fit(rect) {
    if (!goal) return;
    cursorHint();
    view = camera(rect ?? selection ?? layer?.box ?? goal.box, ...size());
    queue();
  }
  function limit() {
    const { x, z, w, d } = layer?.island
      ? { x: west, z: north, w: east - west + 1, d: north - south + 1 }
      : islandBox;
    view.cx = clamp(view.cx, x - 2, x + w + 2);
    view.cz = clamp(view.cz, z - d - 2, z + 2);
    queue();
  }
  function zoom(amount, dx = 0, dy = 0) {
    if (!goal) return;
    cursorHint();
    const old = view.s;
    view.s = clamp(old * amount, Math.min(1, camera(islandBox, ...size()).s), 78);
    view.cx += dx * (1 / old - 1 / view.s);
    view.cz -= dy * (1 / old - 1 / view.s);
    limit();
  }
  function point(e) {
    const [dx, dy] = chartOffset(canvas, e);
    return cellAt(view.cx + dx / view.s, view.cz + 1 - dy / view.s);
  }
  function cursorHint() {
    $('checkCursor').textContent = choosing ? '拖动框选地形格' : '拖动平移 · 滚轮缩放';
  }
  function choose(value) {
    choosing = value;
    $('checkSelect').setAttribute('aria-pressed', String(value));
    canvas.classList.toggle('selecting', value);
    cursorHint();
    drag = null;
    queue();
  }
  function changeBase(useActual) {
    actual = !!live && useActual;
    $('checkActual').disabled = !live;
    for (const [id, active] of [
      ['checkGoal', !actual],
      ['checkActual', actual],
    ]) {
      $(id).classList.toggle('on', active);
      $(id).setAttribute('aria-pressed', String(active));
    }
    queue();
  }
  const base = (value) => (layer?.switchBase ? layer.switchBase(value) : changeBase(value));
  $('checkGoal').onclick = () => base(false);
  $('checkActual').onclick = () => base(true);
  $('checkSelect').onclick = () => choose(!choosing);
  $('checkClear').onclick = () => {
    choose(false);
    select(null);
  };
  $('checkFit').onclick = () => fit();
  $('checkIsland').onclick = () => fit(islandBox);
  $('checkIn').onclick = () => zoom(1.4);
  $('checkOut').onclick = () => zoom(1 / 1.4);
  canvas.onwheel = (e) => {
    e.preventDefault();
    if (!drag) zoom(Math.exp(clamp(-e.deltaY, -100, 100) * 0.004), ...chartOffset(canvas, e));
  };
  canvas.onpointerdown = (e) => {
    if (!goal || e.button || drag) return;
    const start = point(e);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, cx: view.cx, cz: view.cz, start };
    canvas.setPointerCapture(e.pointerId);
  };
  function selectionBox(e) {
    const p = point(e),
      a = drag.start,
      box = goal.box;
    const x = Math.max(box.x, Math.min(a.x, p.x));
    const z = Math.min(box.z, Math.max(a.z, p.z));
    const w = Math.min(box.x + box.w, Math.max(a.x, p.x) + 1) - x;
    const d = z - Math.max(box.z - box.d, Math.min(a.z, p.z) - 1);
    return w > 0 && d > 0 ? { x, z, w, d } : null;
  }
  canvas.onpointermove = (e) => {
    if (!goal) return;
    if (drag?.id === e.pointerId) {
      if (choosing) {
        drag.box = selectionBox(e);
        $('checkCursor').textContent = drag.box
          ? drag.box.w + ' × ' + drag.box.d + ' 格'
          : '施工范围外';
        return queue();
      }
      view.cx = drag.cx - (e.clientX - drag.x) / view.s;
      view.cz = drag.cz + (e.clientY - drag.y) / view.s;
      limit();
    }
    const { x, z } = point(e);
    if (x < west || x > east || z < south || z > north) return cursorHint();
    const i = idx(x, z),
      item = report?.byIndex.get(i);
    const hint = layer ? layer.hover(i) : item && hover(item);
    $('checkCursor').textContent = 'X ' + x + '　Z ' + z + (hint ? ' · ' + hint : '');
  };
  canvas.onpointerleave = () => {
    if (!drag) cursorHint();
  };
  canvas.onpointerup = (e) => {
    if (!goal || drag?.id !== e.pointerId) return;
    if (choosing) {
      const box = selectionBox(e);
      choose(false);
      if (box) select(box);
      else $('checkCursor').textContent = '选区在施工范围外，保留原范围';
    } else if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) <= 4) {
      const { x, z } = point(e);
      if (x >= west && x <= east && z >= south && z <= north) {
        const i = idx(x, z),
          item = report?.byIndex.get(i);
        if (layer) layer.pick(i);
        else if (item) pick(item);
      }
    }
    drag = null;
  };
  canvas.onlostpointercapture = () => {
    drag = null;
    queue();
  };
  new window.ResizeObserver(() => {
    if (goal) fit(previewing ? islandBox : null);
  }).observe(canvas);
  return {
    show(guide, island, box, result, preview) {
      const reset = !goal || box !== selection || preview !== previewing;
      goal = { ...guide, local: false, areas: [] };
      live = island && { ...goal, island, ref: true };
      // Always use the same camera for both coastlines, including when
      // the current construction site occupies only a few terrain cells.
      const a = guide.island.bounds[0],
        b = island?.bounds[0] ?? a;
      const x = Math.min(a[0], b[0]),
        z = Math.max(a[3], b[3]);
      islandBox = { x, z, w: Math.max(a[1], b[1]) - x + 1, d: z - Math.min(a[2], b[2]) + 1 };
      previewing = preview;
      selection = box;
      report = result;
      layer = null;
      $('checkGoal').textContent = '目标蓝图';
      highlighted = null;
      focus = null;
      choose(false);
      changeBase(preview || actual);
      if (reset) fit(preview ? islandBox : null);
    },
    layer(next, useActual) {
      layer = next;
      $('checkGoal').textContent = layer?.island ? '改造后推算' : '目标蓝图';
      focus = highlighted = null;
      if (useActual !== undefined) changeBase(useActual);
      else queue();
    },
    fit,
    highlight(groups) {
      highlighted = groups && new Set(groups.flatMap((g) => g.cells));
      queue();
    },
    focus(cell, rect) {
      focus = cell && { x: cell.x, z: cell.z, w: 1, d: 1 };
      if (rect) fit(rect);
      else queue();
    },
    clear() {
      goal = live = report = layer = highlighted = focus = drag = selection = null;
      actual = previewing = false;
      canvas.width = canvas.height = 0;
    },
  };
}
