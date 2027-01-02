import { createIsland } from '../../core/island.js';
import { FLOOR_OFFSET } from '../../core/grid.js';
import { hexia } from '../../core/petitmaker.js';
import { camera, chart, chartOffset } from '../builder/chart.js';

const box = { x: hexia.west, z: hexia.north, w: hexia.width, d: hexia.height };
const offset = (row) => (row.floor ? FLOOR_OFFSET : 0);

// The map reads the stripped terrain, never the editor's live layers or selection.
export function attachMap({ $, reference, window }, select) {
  const canvas = $('pmMap');
  const guide = {
    island: createIsland(reference.shapes, reference.sources),
    ref: false,
    local: false,
    areas: [],
  };
  let scene, view;
  function draw() {
    if (!scene) return;
    const { terrain, rows, selected, category } = scene;
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      ratio = window.devicePixelRatio;
    if (!w || !h) return;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    const c = canvas.getContext('2d');
    c.scale(ratio, ratio);
    const focus = selected && {
      x: selected.x + offset(selected),
      z: selected.z - offset(selected),
      w: 1,
      d: 1,
    };
    view = camera(focus || box, w, h, 27);
    function overlay(c, X, Y, s) {
      if (category === 'exact' || !$('pmMarks').checked) return;
      const size = Math.max(s, 2);
      for (const row of rows) {
        if (row === selected) continue;
        const x = X(row.x + offset(row) + 0.5),
          y = Y(row.z - offset(row) - 0.5);
        if (x < -size || y < -size || x > w + size || y > h + size) continue;
        c.fillStyle = row.risky ? '#ff3850' : category === 'skipped' ? '#7554b6ac' : '#e78519bc';
        c.fillRect(x - size / 2, y - size / 2, size, size);
      }
    }
    chart(c, w, h, view, { guide, page: terrain, focus, overlay });
  }
  new window.ResizeObserver(draw).observe(canvas);
  $('pmMarks').onchange = draw;
  canvas.onclick = (event) => {
    if (!scene || !view) return;
    const [dx, dy] = chartOffset(canvas, event);
    const x = view.cx + dx / view.s,
      z = view.cz - dy / view.s;
    let best = Math.max(5 / view.s, 0.72),
      hit;
    for (const row of scene.rows) {
      const d = Math.hypot(row.x + 0.5 + offset(row) - x, row.z - 0.5 - offset(row) - z);
      if (d < best) {
        best = d;
        hit = row;
      }
    }
    if (hit) select(hit);
  };
  return {
    show(terrain, rows, selected, category) {
      scene = { terrain, rows, selected, category };
      draw();
    },
    clear() {
      scene = view = null;
    },
  };
}
