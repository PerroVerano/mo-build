import { supportBounds } from './grid.js';

// All map coordinates below are inclusive. The camera places +Z at the top.
export const W = 194,
  H = 179,
  N = W * H;
export const idx = (x, z) => (310 - z) * W + x - 321;
export const worldBounds = [321, 514, 132, 310];

// Baseline for build-time checks of the bundled V2 snapshot.
export const inlandBounds = [348, 490, 169, 290];
export const inlandArea = 16625;

// Compute all three views from the selected island. For the largest solid
// rectangle, each column stores the length of its inland run ending here.
function measureIsland(shapes) {
  const whole = [515, 320, 311, 131],
    inland = whole.slice();
  const heights = new Uint16Array(W + 1);
  let area = 0,
    largest = 0,
    inner;
  for (let row = 0; row < H; row++) {
    const z = 310 - row,
      stack = [];
    for (let col = 0; col <= W; col++) {
      const kind = col === W ? 0 : shapes[3 * (row * W + col)];
      const x = 321 + col;
      if (kind) {
        for (const box of kind === 3 ? [whole, inland] : [whole]) {
          box[0] = Math.min(box[0], x);
          box[1] = Math.max(box[1], x);
          box[2] = z;
          box[3] = Math.max(box[3], z);
        }
      }
      if (kind === 3) area++;
      const height = (heights[col] = kind === 3 ? heights[col] + 1 : 0);
      let left = x;
      while (stack.length && stack.at(-1).height > height) {
        const run = stack.pop();
        left = run.left;
        const size = (x - left) * run.height;
        if (size > largest) {
          largest = size;
          inner = [left, x - 1, z, z + run.height - 1];
        }
      }
      if (height > (stack.at(-1)?.height ?? 0)) stack.push({ left, height });
    }
  }
  if (!area) throw Error('底图缺少内陆');
  return { bounds: [whole, inland, inner, worldBounds], area };
}

// Walk from the plaza without crossing beaches or wrapping a row.
export function inlandCells(shapes) {
  const seed = idx(425, 216);
  const land = (i) => shapes[3 * i] === 1 || shapes[3 * i] === 3;
  if (!land(seed)) throw Error('地形未覆盖广场，请确认导出范围和坐标');
  const cells = [seed],
    seen = new Uint8Array(N);
  seen[seed] = 1;
  for (const i of cells) {
    if (i % W === 0 || i % W === W - 1 || i < W || i >= N - W)
      throw Error('内陆延伸到坐标边界，请检查整岛导出范围');
    for (const j of [i - 1, i + 1, i - W, i + W]) {
      if (!seen[j] && land(j)) {
        seen[j] = 1;
        cells.push(j);
      }
    }
  }
  return cells;
}

export const palette = [
  ['留白', '#fffcf2'],
  ['石砖路', '#dbb687'],
  ['广场', '#efdbb7'],
  ['水域', '#5bb8df'],
  ['草坪', '#abd784'],
  ['花园', '#ec9bb9'],
  ['农田', '#b77d4e'],
  ['林地', '#4d9e75'],
  ['街区', '#db8968'],
  ['设施', '#a997cb'],
  ['桥 / 坡道', '#d39f40'],
];
export const levels = [
  '#f3e4b6',
  '#d1e6a2',
  '#a1d48d',
  '#6cc18b',
  '#49ab91',
  '#338b85',
  '#327277',
  '#245867',
];
export const fixedNames = ['中央广场', '友邻中心'];
// In-game mountain probes constrain the outer perimeter. The internal floor
// split remains an estimate. Both lots share one support row.
export const civicFloors = [
  [414, 206, 20, 20],
  [414, 226, 20, 7],
];
export const initialLots = civicFloors.map((floor) => {
  const [west, east, south, north] = supportBounds(...floor);
  return [west, south, east - west + 1, north - south + 1];
});
export const usesDefaultLots = (lots) =>
  lots.length === initialLots.length &&
  lots.every((area, i) => area.every((v, j) => v === initialLots[i][j]));
export function fresh() {
  return {
    ground: new Uint8Array(N),
    h: new Uint8Array(N),
    labels: [],
    paving: new Uint8Array(N),
    coveredRoad: new Uint8Array(N),
    stamp: new Uint8Array(N),
    cut: new Uint8Array(N),
    ridge: new Uint8Array(N),
    notch: new Uint8Array(N),
    under: new Uint8Array(N),
    items: [],
    structures: [],
    instances: [],
  };
}

// Provenance is a property of the shared reference, never a brush value.
// Imported islands can also have inland navigation estimates.
export const heightSource = {
  corner: 1,
  navigation: 2,
  fill: 3,
  land: 4,
  water: 5,
  landHint: 6,
  fishingHint: 7,
  ambiguous: 8,
  uncovered: 9,
  fieldLand: 10,
  fieldWater: 11,
  cellWater: 12,
  generated: 13,
  bridgeWater: 14,
};
export const heightSourceNames = [
  '',
  '原始角点',
  '寻路估算',
  '补面估算',
  '推算·干地',
  '推算·水面',
  '待定·网格线索',
  '待定·钓鱼区线索',
  '待定·水陆不明',
  '待定·无寻路面',
  '推算·实机对照干地',
  '推算·实机对照水面',
  '推算·实机逐格水面',
  '随机生成',
  '推算·桥下水面',
];

// 0 unmarked, 1 inferred, 2 unresolved. Explicit level 1 is encoded as 8.
export function heightMarker(source) {
  if (source === heightSource.generated) return 0;
  if (source >= heightSource.landHint && source <= heightSource.uncovered) return 2;
  return source > heightSource.corner ? 1 : 0;
}

export function createIsland(shapes, sources) {
  let lots = initialLots.map((a) => a.slice());
  let geometry, imported;
  function useTerrain(terrain, isImported = false) {
    if (terrain.shapes.length !== 3 * N) throw Error('地图尺寸不符');
    const next = terrain.sources;
    if (next && (next.length !== N || next.some((v) => v >= heightSourceNames.length)))
      throw Error('层高来源无效');
    if (shapes !== terrain.shapes) geometry = undefined;
    shapes = terrain.shapes;
    sources = next;
    imported = isImported;
  }
  useTerrain({ shapes, sources });
  function fixedAt(x, z, areas = lots) {
    for (let i = areas.length - 1; i >= 0; i--) {
      const [a, b, w, d] = areas[i];
      if (x >= a && x < a + w && z >= b && z < b + d) return i + 1;
    }
    return 0;
  }
  function fixedCount(areas = lots) {
    const seen = new Set();
    for (const [a, b, w, d] of areas)
      for (let x = a; x < a + w; x++) for (let z = b; z < b + d; z++) seen.add(idx(x, z));
    return seen.size;
  }
  function reserveTag() {
    return usesDefaultLots(lots) ? (imported ? '默认范围' : '外框实测') : '自定';
  }

  return {
    useTerrain,
    get shapes() {
      return shapes;
    },
    get sources() {
      return sources;
    },
    get bounds() {
      return (geometry ??= measureIsland(shapes)).bounds;
    },
    get inlandArea() {
      return (geometry ??= measureIsland(shapes)).area;
    },
    fixedAt,
    fixedCount,
    reserveTag,
    get lots() {
      return lots;
    },
    set lots(value) {
      lots = value;
    },
  };
}
