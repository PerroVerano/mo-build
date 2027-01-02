import { cellAt } from '../../core/grid.js';
import { wholeMap } from '../../core/petit-import.js';
import { camera, chart, chartOffset } from '../builder/chart.js';
import { clamp } from '../map/index.js';

const { x: west, z: north, w: width, d: height } = wholeMap;
const east = west + width - 1,
  south = north - height + 1;

export function attachImportMap({ $, window, island }, select, pick) {
  const canvas = $('piMap');
  let scene,
    focus,
    view,
    drag,
    frame,
    after = true,
    selecting = false;
  const size = () => [canvas.clientWidth, canvas.clientHeight];
  function draw() {
    frame = null;
    if (!scene || !$('petitImport').open) return;
    const [w, h] = size();
    if (!w || !h) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    const c = canvas.getContext('2d');
    c.scale(ratio, ratio);
    function overlay(c, X, Y, s) {
      c.save();
      const box = drag?.box ?? scene.box;
      if (box !== wholeMap) {
        const x = X(box.x),
          y = Y(box.z);
        c.fillStyle = '#192c4e6b';
        c.beginPath();
        c.rect(0, 0, w, h);
        c.rect(x, y, box.w * s, box.d * s);
        c.fill('evenodd');
        c.strokeStyle = '#244b49';
        c.lineWidth = 3;
        c.strokeRect(x, y, s * box.w, s * box.d);
        c.setLineDash([6, 4]);
        c.strokeStyle = '#fffcdd';
        c.lineWidth = 2;
        c.strokeRect(x, y, s * box.w, s * box.d);
      }
      if ($('piMarks').checked) {
        c.fillStyle = scene.color;
        const span = Math.max(2, Math.min(s * 0.72, 18)),
          gap = (s - span) / 2;
        for (const row of scene.rows) {
          if (row.x === undefined || row === focus) continue;
          const x = X(row.x),
            y = Y(row.z);
          if (x > w || y > h || x < -s || y < -s) continue;
          c.fillRect(x + gap, y + gap, span, span);
        }
      }
      c.restore();
    }
    chart(c, w, h, view, {
      guide: { island, ref: scene.original, areas: [], local: false },
      page: after ? scene.plan : scene.before,
      focus: focus?.x !== undefined ? { ...focus, w: 1, d: 1 } : null,
      overlay,
    });
  }
  function queue() {
    if (!frame) frame = window.requestAnimationFrame(draw);
  }
  function fit(box) {
    if (!scene) return;
    view = camera(box ?? scene.box, ...size());
    queue();
  }
  function position(e) {
    const [dx, dy] = chartOffset(canvas, e);
    return cellAt(view.cx + dx / view.s, view.cz + 1 - dy / view.s);
  }
  function limit() {
    view.cx = clamp(view.cx, west, east + 1);
    view.cz = clamp(view.cz, south - 1, north);
    queue();
  }
  function zoom(factor, dx = 0, dy = 0) {
    if (!scene || drag) return;
    const s = view.s;
    view.s = clamp(s * factor, camera(wholeMap, ...size()).s, 65);
    view.cx += dx * (1 / s - 1 / view.s);
    view.cz -= dy * (1 / s - 1 / view.s);
    limit();
  }
  function crop(e) {
    const a = drag.start,
      b = position(e);
    const x = Math.max(west, Math.min(a.x, b.x)),
      z = Math.min(north, Math.max(a.z, b.z));
    const w = Math.min(east, Math.max(a.x, b.x)) - x + 1,
      d = z - Math.max(south, Math.min(a.z, b.z)) + 1;
    return w > 0 && d > 0 ? { x, z, w, d } : null;
  }
  function choosing(value) {
    selecting = value;
    canvas.classList.toggle('selecting', value);
    $('piSelect').setAttribute('aria-pressed', String(value));
    drag = null;
    queue();
  }
  function change(value) {
    after = value;
    for (const [id, on] of [
      ['piAfter', value],
      ['piBefore', !value],
    ]) {
      $(id).classList.toggle('on', on);
      $(id).setAttribute('aria-pressed', String(on));
    }
    queue();
  }
  $('piBefore').onclick = () => change(false);
  $('piAfter').onclick = () => change(true);
  $('piSelect').onclick = () => choosing(!selecting);
  $('piAll').onclick = () => {
    choosing(false);
    select(wholeMap);
  };
  $('piFit').onclick = () => {
    focus = null;
    fit();
  };
  $('piOut').onclick = () => zoom(1 / 1.4);
  $('piIn').onclick = () => zoom(1.4);
  $('piMarks').onchange = queue;
  canvas.onwheel = (e) => {
    e.preventDefault();
    zoom(Math.exp(clamp(-e.deltaY, -100, 100) * 0.004), ...chartOffset(canvas, e));
  };
  canvas.onpointerdown = (e) => {
    if (!scene || drag || e.button) return;
    drag = {
      id: e.pointerId,
      start: position(e),
      x: e.clientX,
      y: e.clientY,
      cx: view.cx,
      cz: view.cz,
    };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (!scene || drag?.id !== e.pointerId) return;
    if (selecting) {
      drag.box = crop(e);
      $('piPoint').textContent = drag.box
        ? '框选 ' + drag.box.w + ' × ' + drag.box.d + ' 格'
        : '禾夏范围外';
      return queue();
    }
    view.cx = drag.cx - (e.clientX - drag.x) / view.s;
    view.cz = drag.cz + (e.clientY - drag.y) / view.s;
    limit();
  };
  canvas.onpointerup = (e) => {
    if (!scene || drag?.id !== e.pointerId) return;
    if (selecting) {
      const box = crop(e);
      choosing(false);
      if (box) select(box);
      else $('piPoint').textContent = '禾夏范围外，保留原选区。';
    } else if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) {
      const { x, z } = position(e);
      const hit = scene.rows.find(
        (row) => row.x !== undefined && Math.floor(row.x) === x && Math.ceil(row.z) === z,
      );
      if (hit) pick(hit);
      else $('piPoint').textContent = 'X ' + x + '　Z ' + z + ' · 当前分类没有标记';
    }
    drag = null;
  };
  canvas.onlostpointercapture = () => {
    drag = null;
    queue();
  };
  new window.ResizeObserver(() => {
    if (scene) fit();
  }).observe(canvas);
  return {
    show(page) {
      const reset = scene?.box !== page.box;
      scene = page;
      focus = null;
      if (reset) {
        choosing(false);
        change(true);
        fit();
      } else queue();
    },
    focus(row) {
      focus = row;
      if (row?.x !== undefined) fit({ ...row, w: 1, d: 1 });
      else queue();
    },
    clear() {
      scene = drag = focus = null;
      canvas.width = canvas.height = 0;
    },
  };
}
