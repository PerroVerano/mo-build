import { createCanvas } from '@napi-rs/canvas';
import { idx, heightMarker, heightSource } from '../src/core/island.js';

const ink = '#173d44',
  muted = '#48626a',
  blue = '#166b95',
  rust = '#9a471f';

function chart(height) {
  const canvas = createCanvas(1700, height * 2);
  const c = canvas.getContext('2d');
  c.scale(2, 2);
  function label(str, x, y, size = 14, color = ink, align = 'left', bold = false) {
    c.font = (bold ? 'bold ' : '') + size + 'px IslandFont, sans-serif';
    c.fillStyle = color;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillText(str, x, y);
  }
  function fill(x, y, w, h, color) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  fill(0, 0, 850, height, '#f7f8f4');
  return { canvas, label, fill };
}

// The game rows are for comparison only. The map rows come from the build.
export function calibrationChart({ shapes, sources }) {
  const { canvas, label, fill } = chart(660);
  label('V2 校准底图与游戏实测', 30, 35, 25, ink, 'left', true);
  label('本岛  /  地形格     +X 向右   +Z 向上', 820, 37, 14, muted, 'right');
  fill(30, 63, 790, 1, '#bdd2ca');
  label('东河两处横断面', 30, 91, 18, ink, 'left', true);
  label('深蓝为推算水面，深绿为推算干地', 820, 91, 14, muted, 'right');
  const first = 450,
    left = 168,
    step = 78;
  for (let x = first; x <= 456; x++)
    label('X ' + x, left + step * (x - first + 0.5), 123, 13, muted, 'center');
  for (const [z, start, last, checked, y] of [
    [218, 450, 454, 455, 140],
    [225, 451, 455, 456, 236],
  ]) {
    label('Z ' + z, 30, y + 39, 16, ink, 'left', true);
    for (let row = 0; row < 2; row++) {
      const top = y + row * 40;
      label(row ? '游戏' : '底图', 130, top + 19, 14, muted, 'center');
      let count = 0;
      for (let x = first; x <= 456; x++) {
        const i = idx(x, z);
        const mark = row ? 0 : heightMarker(sources[i]);
        const unknown = row ? x > checked : mark === 2;
        const wet = row ? x >= start && x <= last : shapes[3 * i + 1] === 3;
        const text = unknown
          ? row
            ? '未测'
            : '待定'
          : (mark === 1 ? '推算' : '') + (wet ? '水面' : '干地');
        const a = left + step * (x - first);
        if (wet) count++;
        fill(
          a,
          top,
          step - 3,
          37,
          unknown
            ? row
              ? '#eeeeea'
              : '#ffe3c8'
            : mark === 1
              ? wet
                ? '#174c97'
                : '#187766'
              : wet
                ? '#c1e5f3'
                : '#daead8',
        );
        label(
          text,
          a + (step - 3) / 2,
          top + 19,
          14,
          unknown ? (row ? muted : rust) : mark === 1 ? '#ffffff' : wet ? blue : ink,
          'center',
        );
      }
      label(count + ' 格水面', 816, top + 19, 14, blue, 'right', true);
    }
  }
  label(
    'Z 225 的 X 453–455 按相连水面推算为第 2 层。X 456 为东岸窄台，按实机对照推算为第 3 层。',
    30,
    338,
    14,
    muted,
  );
  fill(30, 367, 790, 1, '#bdd2ca');
  label('海岸的直边和斜角', 30, 397, 18, ink, 'left', true);
  label('堆山和挖河均实测，路面另按四角支撑判断', 820, 397, 14, muted, 'right');
  for (const [cx, name, x, z, dx, dz] of [
    [153, '南侧路端', 452, 169, 0, 1],
    [425, '东岸转角', 489, 263, -1, 0],
    [697, '西北转角', 354, 288, 1, 0],
  ]) {
    label(name, cx, 434, 15, ink, 'center', true);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const u = cx + 38 * a,
          v = 509 - 38 * b;
        const sand = shapes[3 * idx(x + a, z + b)] === 2;
        const tested = a === 0 && b === 0,
          allowed = a === dx && b === dz;
        fill(
          u - 18,
          v - 18,
          36,
          36,
          sand ? '#f0d59d' : allowed ? '#187766' : tested ? '#b85239' : '#daead8',
        );
        if (tested || allowed || sand)
          label(
            sand ? '沙' : tested ? '禁' : '可',
            u,
            v,
            15,
            sand ? '#725627' : '#fff',
            'center',
            true,
          );
      }
    label('禁  (' + x + ', ' + z + ')', cx, 590, 14, rust, 'center');
    label('可  (' + (x + dx) + ', ' + (z + dz) + ')', cx, 614, 14, '#146858', 'center');
  }
  label(
    '浅绿为内陆。观察结果只代表标出的样点，其他岸段使用施工提醒。',
    425,
    643,
    13,
    muted,
    'center',
  );
  return canvas;
}

export function riverChart(island, survey) {
  const { canvas, label, fill } = chart(730);
  const checked = survey.filter((row) => row.source === heightSource.cellWater);
  const land = [
    '#ebf1d3',
    '#dfedd2',
    '#d2e7c8',
    '#bcdfba',
    '#a2d0ae',
    '#89bfaa',
    '#72b3a0',
    '#64a894',
  ];
  const wet = { 2: '#257e97', 3: '#136f92', 4: '#195e90', 5: '#204b83', 6: '#1b356c' };
  const outline = '#ffda70';
  const step = 24,
    left = 56,
    top = 108,
    side = 569;
  label('东河三处瀑布与桥下水面', 30, 37, 25, ink, 'left', true);
  label('本岛 V2  /  地形格     +X 向右   +Z 向上', 820, 38, 14, muted, 'right');
  fill(30, 66, 790, 1, '#bdd2ca');
  for (let z = 241; z >= 218; z--) {
    for (let x = 445; x <= 464; x++) {
      const i = idx(x, z),
        a = left + (x - 445) * step,
        b = top + (241 - z) * step;
      const measured = island.sources[i] === heightSource.cellWater,
        pending = heightMarker(island.sources[i]) === 2;
      const level = island.shapes[3 * i + 2] + 1,
        water = island.shapes[3 * i + 1] === 3;
      const background = pending ? '#f7d7ad' : water ? wet[level] : land[level - 1];
      const color = pending ? rust : water ? '#fff' : ink;
      if (z === 241) label(x, a + 11.5, top - 16, 11, muted, 'center');
      if (x === 445) label(z, left - 21, b + 12, 12, muted, 'center');
      fill(a, b, step - 1, step - 1, measured ? outline : background);
      if (measured) fill(a + 2, b + 2, step - 5, step - 5, background);
      label(pending ? '?' : level, a + 11.5, b + 12, pending ? 16 : 13, color, 'center', water);
    }
  }
  label('逐格核对的 ' + checked.length + ' 格水面', side, 116, 19, ink, 'left', true);
  for (const [j, [color, text]] of [
    [outline, '金框内为实机逐格推算'],
    [wet[6], '第 6 层   上游湖与桥下'],
    [wet[5], '第 5 层   东瀑台阶'],
    [wet[4], '第 4 层   东支流与西瀑台阶'],
    [wet[3], '第 3 层   侧瀑台阶'],
    [wet[2], '第 2 层   下游主河'],
    [land[4], '干地，数字为参考层'],
    ['#f7d7ad', '问号为待定格'],
  ].entries()) {
    const y = 151 + j * 29;
    fill(side, y - 9, 18, 18, color);
    if (color === outline) fill(side + 2, y - 7, 14, 14, wet[6]);
    label(text, side + 29, y, 15, muted);
  }
  fill(side, 380, 820 - side, 1, '#bdd2ca');
  label('沿水流读层高', side, 408, 19, ink, 'left', true);
  for (const [name, y, path] of [
    ['西瀑    X 452   ·   Z 230 → 227', 442, [230, 229, 228, 227].map((z) => [452, z])],
    ['东瀑    X 459   ·   Z 230 → 226', 525, [230, 229, 228, 227, 226].map((z) => [459, z])],
    ['侧瀑    Z 223   ·   X 458 → 455', 608, [458, 457, 456, 455].map((x) => [x, 223])],
  ]) {
    label(name, side, y, 15, muted);
    for (const [j, [x, z]] of path.entries()) {
      const i = idx(x, z),
        level = island.shapes[3 * i + 2] + 1,
        a = side + j * 50;
      if (j) label('→', a - 9, y + 34, 14, muted, 'center');
      fill(a, y + 17, 32, 34, island.sources[i] === heightSource.cellWater ? outline : wet[level]);
      fill(a + 2, y + 19, 28, 30, wet[level]);
      label(level, a + 16, y + 34, 16, '#fff', 'center', true);
    }
  }
  label(
    '两座桥各跨 Z 230、229 两排。图中显示桥下水面的参考层高，不生成桥梁或河流笔画。',
    left,
    708,
    13,
    muted,
  );
  return canvas;
}
