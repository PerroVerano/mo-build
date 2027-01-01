import { definitions, dimensions } from '../core/construction.js';
import { cellCenter, FLOOR_OFFSET } from '../core/grid.js';
import { fresh, worldBounds } from '../core/island.js';
import { drawOverview } from './map/navigator.js';

const directions = ['南', '西', '北', '东'];
const [west, , , north] = worldBounds;

function center(item) {
  const [w, d] = dimensions(item);
  const [x, z] = cellCenter(item.x + (w - 1) / 2, item.z + (d - 1) / 2, FLOOR_OFFSET);
  return [x - west, north + 1 - z];
}

// Use the same map coordinates and clockwise turns as the main item view.
function drawMap(canvas, island, items, checked, focus) {
  const points = items.map(center);
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const l = Math.min(...xs),
    r = Math.max(...xs),
    t = Math.min(...ys),
    b = Math.max(...ys);
  const scale = Math.min(36, canvas.width / (r - l + 16), canvas.height / (b - t + 16));
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#244e65';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(
    scale,
    0,
    0,
    scale,
    (canvas.width - (l + r) * scale) / 2,
    (canvas.height - (t + b) * scale) / 2,
  );
  drawOverview(ctx, island, fresh(), 0, true);
  for (const [i, item] of items.entries()) {
    const active = focus === i;
    ctx.save();
    ctx.translate(...points[i]);
    ctx.rotate((item.turn * Math.PI) / 2);
    const w = item.w,
      d = item.d;
    ctx.fillStyle = checked[i] ? (active ? '#b94a20' : '#076358') : '#56637288';
    ctx.fillRect(-w / 2, -d / 2, w, d);
    ctx.strokeStyle = active ? '#fdac42' : '#f1fffc';
    ctx.lineWidth = (active ? 5 : 2) / scale;
    ctx.strokeRect(-w / 2, -d / 2, w, d);
    ctx.fillStyle = 'white';
    ctx.beginPath();
    ctx.moveTo(-0.95, d / 2 - 1.3);
    ctx.lineTo(0.95, d / 2 - 1.3);
    ctx.lineTo(0, d / 2 - 0.15);
    ctx.fill();
    ctx.rotate((-item.turn * Math.PI) / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold ' + Math.min(1.55, 28 / scale) + 'px sans-serif';
    if (scale >= 7) ctx.fillText(String(i + 1), 0, 0);
    ctx.restore();
  }
}

export function attachHousePreview({ $, document }, redraw) {
  const toggle = $('importHouses'),
    dialog = $('houseDialog'),
    list = $('houseList');
  const { w, d } = definitions.get('house');
  $('houseSize').textContent = w + ' × ' + d + ' 格估算';
  $('houseHint').textContent =
    '上方为北，白色箭头指向推测的正门。坐标为地板左下格，住宅按 ' +
    w +
    ' × ' +
    d +
    ' 格放置，创建后可移动或旋转。';
  const excluded = new Set();
  let layout, island;

  function selected() {
    return layout.accepted.filter((h) => !excluded.has(h));
  }
  function update() {
    const count = selected().length;
    const total = layout.accepted.length;
    $('houseChoice').hidden = !total;
    $('houseCount').textContent =
      '导入住宅 · ' + (count && count < total ? count + ' / ' : '') + total + ' 栋';
  }
  function clear() {
    if (dialog.open) dialog.close();
    $('confirmHouses').onclick = null;
    list.replaceChildren();
    excluded.clear();
    layout = island = null;
    toggle.checked = true;
    $('houseChoice').hidden = true;
  }
  toggle.onchange = () => {
    if (toggle.checked && !selected().length) excluded.clear();
    update();
    redraw();
  };
  $('reviewHouses').onclick = () => {
    const { plan, accepted } = layout;
    const checked = accepted.map((h) => toggle.checked && !excluded.has(h));
    let focus = -1;
    const render = () => {
      $('houseTotal').textContent =
        '已选 ' + checked.filter(Boolean).length + ' / ' + checked.length + ' 栋';
      drawMap($('houseMap'), island, plan.items, checked, focus);
    };
    list.replaceChildren();
    for (const [i, item] of plan.items.entries()) {
      const label = document.createElement('label'),
        input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = checked[i];
      const position = document.createElement('span');
      position.textContent = 'X ' + item.x + '　Z ' + item.z;
      const direction = document.createElement('strong');
      direction.textContent = '朝' + directions[item.turn];
      label.append(input, String(i + 1), position, direction);
      label.onmouseenter = input.onfocus = () => {
        focus = i;
        render();
      };
      input.onchange = () => {
        checked[i] = input.checked;
        render();
      };
      list.append(label);
    }
    $('confirmHouses').onclick = () => {
      excluded.clear();
      toggle.checked = checked.some(Boolean);
      if (toggle.checked)
        accepted.forEach((h, i) => {
          if (!checked[i]) excluded.add(h);
        });
      update();
      redraw();
      dialog.close();
    };
    render();
    dialog.showModal();
  };
  return {
    clear,
    show(map, result) {
      island = map;
      layout = result;
      if (toggle.checked && !selected().length && layout.accepted.length) toggle.checked = false;
      update();
    },
    candidates: () => (toggle.checked && layout ? selected() : []),
    items: () =>
      toggle.checked && layout
        ? layout.plan.items.filter((_, i) => !excluded.has(layout.accepted[i]))
        : [],
  };
}
