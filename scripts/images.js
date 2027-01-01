import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import {
  createIsland,
  fresh,
  idx,
  inlandBounds,
  heightSource,
  heightSourceNames,
} from '../src/core/island.js';
import { town } from '../src/core/town.js';
import { createMap } from '../src/renderer/map/index.js';
import { root } from './paths.js';
import { terrainSnapshot } from './terrain.js';
import { calibrationChart, riverChart } from './calibration-chart.js';
import { gridChart } from './grid-chart.js';
import { terrainReports } from './terrain-report.js';

const out = join(root, 'docs/images'),
  thumbs = join(out, '缩略图');
mkdirSync(thumbs, { recursive: true });
const font = process.env.ISLAND_FONT || '/System/Library/Fonts/STHeiti Medium.ttc';
if (existsSync(font)) GlobalFonts.registerFromPath(font, 'IslandFont');
const { shapes, sources, survey } = terrainSnapshot();
const island = createIsland(shapes, sources);
for (const [name, csv] of Object.entries(terrainReports(island, survey))) {
  writeFileSync(join(root, 'docs', name), csv);
  console.log(name);
}
const boards = [
  { name: '整岛规划', plan: fresh() },
  { name: '欧式小镇', plan: town(island) },
];
function save(canvas, name) {
  writeFileSync(join(out, name + '.png'), canvas.toBuffer('image/png'));
  const prev = createCanvas(850, Math.round((850 * canvas.height) / canvas.width));
  prev.getContext('2d').drawImage(canvas, 0, 0, prev.width, prev.height);
  writeFileSync(join(thumbs, name + '.png'), prev.toBuffer('image/png'));
  console.log(name, canvas.width, canvas.height);
}
for (const [range, board, name, mode, original = false, layer = 0] of [
  [1, boards[0], '空白蓝图-内陆143x122', 'river'],
  [0, boards[0], '空白蓝图-整岛172x167', 'river'],
  [1, boards[1], '欧式小镇-规划示例', 'road'],
  [1, { name: 'V2 校准 · 参考地面', plan: fresh() }, 'V2-参考地面', 'road', true],
  [1, { name: 'V2 校准 · 参考层高', plan: fresh() }, 'V2-参考层高', 'mountain', true, 1],
]) {
  const map = createMap(island, { range, board, mode, layer }, (id) => ({
    checked: id === 'limit' || (original && id === 'original'),
  }));
  const canvas = createCanvas(1, 1);
  map.printMap(canvas);
  save(canvas, name);
}

// Match the NW origin of the printed terrain grid. Include protected areas
// because these heights also affect the support checks next to the plaza.
function coverageChart() {
  const [west, east, south, north] = inlandBounds;
  const size = 12,
    left = 84,
    top = 208;
  const X = (x) => left + (x - west) * size,
    Y = (z) => top + (north - z) * size;
  const right = X(east + 1),
    bottom = Y(south - 1);
  const canvas = createCanvas(right + left, bottom + 72);
  const c = canvas.getContext('2d');
  c.fillStyle = '#f9faf6';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = '#153d43';
  c.font = 'bold 40px IslandFont, sans-serif';
  c.fillText('V2 校准 · 内陆层高来源', left, 62);
  c.font = '24px IslandFont, sans-serif';
  c.fillText(
    '地形格   X ' +
      west +
      '–' +
      east +
      '   /   Z ' +
      south +
      '–' +
      north +
      '     ·     +Z ↑   +X →',
    right - 590,
    58,
  );
  const colors = {
    0: '#e8edeb',
    [heightSource.corner]: '#569486',
    [heightSource.land]: '#70a8de',
    [heightSource.water]: '#174c97',
    [heightSource.fieldLand]: '#98cfad',
    [heightSource.fieldWater]: '#166c84',
    [heightSource.cellWater]: '#643fa0',
    [heightSource.landHint]: '#efc661',
    [heightSource.fishingHint]: '#da893c',
    [heightSource.ambiguous]: '#9b5689',
    [heightSource.uncovered]: '#ad4435',
  };
  const counts = new Array(heightSourceNames.length).fill(0);
  for (let x = west; x <= east; x++)
    for (let z = south; z <= north; z++) {
      const i = idx(x, z),
        source = shapes[i * 3] === 3 ? sources[i] : 0;
      counts[source]++;
      c.fillStyle = colors[source];
      c.fillRect(X(x), Y(z), size, size);
    }

  c.textAlign = 'center';
  c.font = '20px IslandFont, sans-serif';
  c.fillStyle = '#385450';
  for (let x = west; x <= east; x++) {
    if (x % 10 === 0) {
      c.fillText(x, X(x) + size / 2, top - 10);
      c.fillText(x, X(x) + size / 2, bottom + 30);
    }
    c.globalAlpha = x % 10 === 0 ? 0.6 : 0.16;
    c.fillRect(X(x), top, 1, bottom - top);
    c.globalAlpha = 1;
  }
  for (let z = south; z <= north; z++) {
    if (z % 10 === 0) {
      c.fillText(z, left - 35, Y(z) + size);
      c.fillText(z, right + 35, Y(z) + size);
    }
    c.globalAlpha = z % 10 === 0 ? 0.6 : 0.16;
    c.fillRect(left, Y(z), right - left, 1);
    c.globalAlpha = 1;
  }
  c.textAlign = 'left';
  c.font = '25px IslandFont, sans-serif';
  const legend = [
    heightSource.corner,
    heightSource.land,
    heightSource.water,
    0,
    heightSource.fieldLand,
    heightSource.fieldWater,
    heightSource.cellWater,
    heightSource.uncovered,
    heightSource.landHint,
    heightSource.fishingHint,
    heightSource.ambiguous,
  ].filter((k) => counts[k]);
  for (const [index, k] of legend.entries()) {
    const x = left + (index % 4) * 430;
    const y = 89 + Math.floor(index / 4) * 45;
    c.fillStyle = colors[k];
    c.fillRect(x, y, 27, 27);
    c.fillStyle = '#153d43';
    c.fillText(
      k ? heightSourceNames[k] + '   ' + counts[k].toLocaleString('en-US') + ' 格' : '内陆以外',
      x + 40,
      y + 23,
    );
  }
  return canvas;
}
save(coverageChart(), 'V2-层高来源');
save(calibrationChart({ shapes, sources }), 'V2-实测对照');
save(riverChart(island, survey), 'V2-东河复核');
writeFileSync(join(out, '岛建格网对照.png'), gridChart(island).toBuffer('image/png'));
