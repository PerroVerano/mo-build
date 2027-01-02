import {
  cornerDirection,
  isArc,
  maxRidge,
  ridgeCuts,
  setRidgeCorner,
  isExposed,
  exposedRidge,
  isNotch,
  notchGeometry,
  ridgeCode,
  roadSides,
  exposedRoad,
} from './corners.js';
import { validGroupId } from './item-groups.js';
import { habitatSymbols } from './habitats/catalog.js';
import { topProblem } from './habitats/surface.js';
import { halfCell, halfStep, itemCell, positioned, supportBounds } from './grid.js';
import { idx, W, N, palette } from './island.js';

export const modes = ['items', 'road', 'mountain', 'river'];
export const modeLabels = ['物品', '路面', '山体', '河流'];

// Zero is the legacy finish. Keep the public v1 ground codes for road (1) and water (3).
export const surfaces = [
  palette[1],
  ['原始沙土路', '#e4b389'],
  ['锦花砖路', '#b09a98'],
  ['花径砖路', '#ce8874'],
  ['朴素砖路', '#ce977f'],
  ['四方砖路', '#a4a9ae'],
  ['耕种土路', '#ad7854'],
  ['经典木纹砖路', '#d29a69'],
  ['暖黄石砖路', '#d7c9a2'],
  ['波纹红砖路', '#e4a38c'],
];
// Keyed by the compact reference material, independent of the editor's
// paving index. The older binary groups field8 values 5 and 37 together.
export const referenceRoads = {
  4: { field8: 12, finish: 8 },
  5: { field8: 35, finish: 3 },
  6: { field8: 37, finish: 4 },
  7: { field8: 5, finish: 1 },
};
export const referenceNames = ['', '原有农田', '沙滩', '疑似水面'];
for (const [kind, { finish }] of Object.entries(referenceRoads))
  referenceNames[kind] = '底图 · ' + surfaces[finish][0];
export const prints = ['', '小花', '四叶草', '星光', '足迹', '石子', '落叶', '粉星'];
export const detailLimits = {
  paving: surfaces.length - 1,
  stamp: prints.length - 1,
  cut: 8,
  ridge: maxRidge,
  notch: maxRidge,
  coveredRoad: 9,
  under: palette.length - 1,
};
export const cellFields = ['ground', 'h', ...Object.keys(detailLimits)];

// Dimensions are editable planning footprints, independent of any game inventory.
export const catalogue = [
  ['swing', '庭院秋千', '户外', 2, 1],
  ['bench', '长椅', '户外', 2, 1],
  ['lamp', '路灯', '设施', 1, 1],
  ['tree', '阔叶树', '植物', 2, 2],
  ['pine', '松树', '植物', 2, 2],
  ['flowers', '花箱', '绿植', 2, 1],
  ['fence', '木栅栏', '硬装', 2, 1],
  ['arch', '花拱门', '硬装', 3, 1],
  ['fountain', '喷泉', '设施', 3, 3],
  ['gazebo', '凉亭', '户外', 3, 3],
  ['shop', '小卖亭', '功能', 3, 2],
  ['house', '住宅', '建筑', 6, 5],
  ['table', '木桌', '基础家具', 2, 1],
  ['chair', '木椅', '基础家具', 1, 1],
  ['bed', '单人床', '基础家具', 1, 2],
  ['mail', '信箱', '功能', 1, 1],
  ['pot', '盆栽', '日用装饰', 1, 1],
  ['hedge', '绿篱', '绿植', 2, 1],
  ['stone', '景石', '其他', 2, 2],
  ['sapling', '小树', '植物', 1, 1],
  ['bush', '灌木', '植物', 1, 1, 75],
  ['flower', '花丛', '植物', 1, 1, 75],
  ['custom', '自定占地', '其他', 4, 3],
].map(([id, name, group, w, d, loadValue]) => ({ id, name, group, w, d, loadValue }));
export const definitions = new Map(
  [...catalogue, ...habitatSymbols].map((spec) => [spec.id, spec]),
);
export const itemSize = (v) => halfStep(v) && v >= 0.5 && v <= 32;
export function dimensions(item) {
  return item.turn % 2 ? [item.d, item.w] : [item.w, item.d];
}
// One plane per pair of half offsets. An extra row is needed for half-deep
// items flush with the north edge. Integer terrain keys are also used as
// locations for rules and reviews, so 132 cannot be reused for 311.
export const itemKeyLimit = 4 * N + 2 * W;
export function itemKey({ x, z }) {
  if (z === 311) return 4 * N + (x - 320.5) * 2;
  const west = Math.ceil(x),
    south = Math.floor(z);
  const plane = Number(x !== west) + 2 * Number(z !== south);
  return idx(west, south) + N * plane;
}
export function itemPosition(key) {
  if (key >= 4 * N) return { x: 320.5 + (key - 4 * N) / 2, z: 311 };
  const plane = Math.floor(key / N);
  return {
    x: 321 + (key % W) - (plane & 1) / 2,
    z: 310 - Math.floor((key % N) / W) + (plane >> 1) / 2,
  };
}
export function covers(item, { x, z, world }) {
  if (world) ({ x, z } = itemCell(world));
  const [w, d] = dimensions(item);
  return x >= item.x && x < item.x + w && z >= item.z && z < item.z + d;
}
export function intersects(item, x, z, w, d) {
  const [a, b] = dimensions(item);
  return item.x < x + w && x < item.x + a && item.z < z + d && z < item.z + b;
}
export function intersectsTerrain(item, x, z, w, d) {
  const [left, right, bottom, top] = supportBounds(item.x, item.z, ...dimensions(item));
  return left < x + w && right >= x && bottom < z + d && top >= z;
}
export function occupiedCells(items) {
  const occupied = new Set();
  for (const item of items) {
    const [a, b, l, u] = supportBounds(item.x, item.z, ...dimensions(item));
    for (let x = a; x <= b && x <= 514; x++)
      for (let z = Math.max(132, l); z <= u; z++) occupied.add(idx(x, z));
  }
  return occupied;
}
export function validItems(items, ground) {
  if (!Array.isArray(items) || items.length > 4 * N) return false;
  const taken = new Set();
  for (const item of items) {
    if (
      !item ||
      item.kind === 'bridge' ||
      item.kind === 'ramp' ||
      !definitions.has(item.id) ||
      !positioned(item) ||
      !itemSize(item.w) ||
      !itemSize(item.d) ||
      !validGroupId(item.groupId) ||
      !Number.isInteger(item.turn) ||
      item.turn < 0 ||
      item.turn > 3 ||
      (item.name !== undefined && (typeof item.name !== 'string' || item.name.length > 20))
    )
      return false;
    const spec = definitions.get(item.id);
    if (
      spec.restriction ||
      spec.topOnly ||
      ((spec.entityId || spec.number) && item.name !== undefined) ||
      topProblem(item, definitions)
    )
      return false;
    if (item.id !== 'custom' && (item.w !== spec.w || item.d !== spec.d)) return false;
    const [w, d] = dimensions(item);
    const [left, right, bottom, top] = supportBounds(item.x, item.z, w, d);
    if (left < 321 || bottom < 132 || right > 514 || top > 310) return false;
    for (let x = left; x <= right; x++)
      for (let z = bottom; z <= top; z++) if (ground[idx(x, z)] === 3) return false;
    // Two objects may share a floor tile, but never a quarter of it.
    const [col, row] = halfCell(item.x, item.z);
    for (let x = col; x < col + 2 * w; x++)
      for (let z = row; z < row + 2 * d; z++) {
        const i = x + z * 2 * W;
        if (taken.has(i)) return false;
        taken.add(i);
      }
  }
  return true;
}

// The reference byte carries either a terrain mark or a floor mark.
// A floor ceases to describe the snapshot if any of its supports was redrawn.
export function referenceFloor(page, shapes, i) {
  const kind = shapes[3 * i + 1];
  if (kind !== 1 && !referenceRoads[kind]) return 0;
  return page.h[i] || page.h[i + 1] || page.h[i + W] || page.h[i + W + 1] ? 0 : kind;
}
export function referenceTerrain(page, shapes, i) {
  const kind = shapes[3 * i + 1];
  return !page.h[i] && (kind === 2 || kind === 3) ? kind : 0;
}

export function heightAt(page, shapes, ref, i) {
  return page.h[i] ? page.h[i] % 8 : ref ? shapes[3 * i + 2] : 0;
}

function adjacent(i, dx, dz) {
  if ((dx < 0 && i % W === 0) || (dx > 0 && i % W === W - 1)) return -1;
  return i + dx - dz * W;
}
// v1 stores water as ground=3. Preserve the floor beneath that terrain cell
// without changing coordinates or invalidating v1 files. coveredRoad stores
// 1 + its corner (zero means no road), under still holds the original zone.
export function floorKind(page, i) {
  return page.ground[i] === 3 ? (page.coveredRoad[i] ? 1 : page.under[i]) : page.ground[i];
}
// With the drawing limit off, a floor may extend into the recorded sea.
// All four terrain faces supporting that floor need geometry in the 3D view.
export function touchesFloor(page, i) {
  const has = (j) => j >= 0 && j < N && !!(page.stamp[j] || floorKind(page, j));
  return has(i) || has(i - W) || (i % W !== 0 && (has(i - 1) || has(i - W - 1)));
}
function openSides(page, shapes, ref, i, mode) {
  const h = heightAt(page, shapes, ref, i);
  return (dx, dz) => {
    const j = adjacent(i, dx, dz);
    if (j < 0 || j >= N) return true;
    if (mode === 'mountain') return heightAt(page, shapes, ref, j) < h;
    return mode === 'road' ? floorKind(page, j) !== 1 : page.ground[j] !== 3;
  };
}
export function visibleCorner(page, shapes, ref, i, mountain) {
  const stored = mountain ? page.ridge[i] : page.cut[i];
  if (!stored) return 0;
  if (mountain)
    return heightAt(page, shapes, ref, i)
      ? exposedRidge(stored, openSides(page, shapes, ref, i, 'mountain'))
      : 0;
  if (page.ground[i] === 3)
    return isExposed(stored, openSides(page, shapes, ref, i, 'river')) ? stored : 0;
  return roadCorner(page, shapes, ref, i);
}

function nearbyHeight(page, shapes, ref, i) {
  return (dx, dz) => {
    const j = adjacent(i, dx, dz);
    return j < 0 || j >= N ? -1 : heightAt(page, shapes, ref, j);
  };
}
export function visibleNotch(page, shapes, ref, i) {
  const code = page.notch[i];
  if (!code) return 0;
  const height = nearbyHeight(page, shapes, ref, i);
  return ridgeCode(ridgeCuts(code).filter((c) => isNotch(c, height(0, 0), height)));
}
export function notchRelief(page, shapes, ref, i) {
  return notchGeometry(
    nearbyHeight(page, shapes, ref, i),
    (dx, dz) => page.notch[adjacent(i, dx, dz)],
  );
}

export function roadCorner(page, shapes, ref, i) {
  if (floorKind(page, i) !== 1) return 0;
  const n = page.ground[i] === 3 ? page.coveredRoad[i] - 1 : page.cut[i];
  return n ? exposedRoad(n, openSides(page, shapes, ref, i, 'road')) : 0;
}

function trimCorner(page, before, i, { mode, direction }, shapes, ref) {
  const mountain = mode === 'mountain',
    road = mode === 'road';
  const water = before.ground[i] === 3;
  if (road && floorKind(before, i) !== 1) return '先铺设路面';
  if (mountain && !heightAt(before, shapes, ref, i)) return '先升高山体';
  if (!road && !mountain && !water) return '先挖出河流';
  const open = openSides(before, shapes, ref, i, mode);
  const stored = road
    ? roadCorner(before, shapes, ref, i)
    : visibleCorner(before, shapes, ref, i, mountain);
  // A centre hit has no preferred quadrant. Keep the selected cut when
  // cycling from the centre, otherwise start at the first exposed vertex.
  const d =
    direction ||
    cornerDirection(ridgeCuts(stored)[0]) ||
    [1, 2, 3, 4].find((c) => isExposed(c, open));
  if (mountain) {
    const inner =
      direction &&
      isNotch(d, heightAt(before, shapes, ref, i), nearbyHeight(before, shapes, ref, i));
    if (!inner && !isExposed(d, open)) return '请点山体外角，或从高处点向内凹的角';
    const field = inner ? 'notch' : 'ridge';
    const code = before[field][i];
    const current = ridgeCuts(code).find((c) => cornerDirection(c) === d);
    page[field][i] = setRidgeCorner(code, d, !current ? d + 4 : isArc(current) ? d : 0);
    return;
  }
  if (!isExposed(d, open)) return '只能修剪向外凸出的角';
  if (road) {
    const sides = roadSides(d, open);
    if (!sides) return '单格路面不能修边，请先在旁边铺一格';
    const next = cornerDirection(stored) !== d ? d + 4 : isArc(stored) && sides === 2 ? d : 0;
    if (water) page.coveredRoad[i] = next + 1;
    else page.cut[i] = next;
  } else page.cut[i] = stored ? 0 : d;
}
export function replaceGround(page, i, value) {
  if (page.ground[i] === value) return;
  page.ground[i] = value;
  page.paving[i] = page.cut[i] = page.coveredRoad[i] = page.under[i] = 0;
}

// All calculations read the snapshot taken at pointer-down. Revisiting a cell in the
// same stroke never raises, lowers or trims it twice.
export function editCell(page, before, i, op, shapes, ref) {
  const { mode, action, surface, pattern, paving, absolute, ground, height, eraser } = op;
  if (mode === 'items' || action === 'move') return;
  const mountain = mode === 'mountain';
  const g = before.ground[i];
  const remove = action === 'clear' || eraser;
  if (action === 'trim' && !eraser) return trimCorner(page, before, i, op, shapes, ref);
  // A river and a floor square only share a quarter, so a terrain stroke
  // never deletes the paving, print or trim at that floor address.
  if (mode === 'river') {
    if (remove) {
      if (g !== 3) return;
      page.ground[i] = before.coveredRoad[i] ? 1 : before.under[i];
      page.cut[i] = before.coveredRoad[i] ? before.coveredRoad[i] - 1 : 0;
      if (!before.coveredRoad[i]) page.under[i] = 0;
      page.coveredRoad[i] = 0;
    } else if (g !== 3) {
      if (g === 1) page.coveredRoad[i] = 1 + before.cut[i];
      else page.under[i] = g;
      page.ground[i] = 3;
      page.cut[i] = 0;
    }
    return;
  }
  if (mode === 'road' && g === 3) {
    if (surface === 'stamp') page.stamp[i] = remove ? 0 : pattern;
    else if (remove || (surface === 'zone' && ground === 0)) {
      page.coveredRoad[i] = page.paving[i] = 0;
      if (surface === 'zone') page.under[i] = 0;
    } else if (surface === 'zone' && ground !== 1 && ground !== 3) {
      page.coveredRoad[i] = page.paving[i] = 0;
      page.under[i] = ground;
    }
    return;
  }
  if (mountain) {
    const from = heightAt(before, shapes, ref, i);
    const to =
      absolute && action !== 'clear'
        ? height
        : Math.max(0, Math.min(7, from + (action === 'clear' ? -1 : 1)));
    if (!eraser && (!absolute || action === 'clear') && from === to) return;
    page.h[i] = eraser ? 0 : to || 8;
    if (page.h[i] !== before.h[i]) page.ridge[i] = page.notch[i] = 0;
    return;
  }
  if (mode === 'road' && surface === 'stamp') {
    page.stamp[i] = remove ? 0 : pattern;
    return;
  }
  if (mode === 'road' && surface === 'zone') {
    replaceGround(page, i, remove ? 0 : ground);
    if (!remove && ground === 1) page.paving[i] = 0;
    return;
  }
  if (remove) {
    if (g === 1) replaceGround(page, i, before.under[i]);
    return;
  }
  if (g !== 1) {
    replaceGround(page, i, 1);
    page.under[i] = g;
  }
  page.paving[i] = paving;
}
