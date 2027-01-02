import { idx, W, N } from '../island.js';
import { maxRise, requiredBase } from '../rules.js';
import { supports, itemRect } from './geometry.js';

// Keep the grid relative to the work, including when the component moves.
// Rounding shared boundaries avoids a thin leftover strip along either edge.
export function districts({ box, plan }) {
  if (!box) return [];
  const columns = Math.ceil(box.w / 24),
    rows = Math.ceil(box.d / 24);
  // Prefer a nearby dry seam to a cut through a continuous waterway.
  function edges(n, size, span, axis, other) {
    const origin = idx(box.x, box.z);
    return Array.from({ length: n + 1 }, (_, i) => {
      const ideal = Math.round((i * size) / n);
      if (!i || i === n) return ideal;
      let best = ideal,
        lowest = Infinity;
      const range = Math.min(4, Math.floor(size / n / 4));
      for (let cut = ideal - range; cut <= ideal + range; cut++) {
        let score = Math.abs(ideal - cut);
        for (let k = 0; k < span; k++) {
          const j = origin + cut * axis + k * other;
          if (plan.ground[j - axis] === 3 && plan.ground[j] === 3) score += 2;
        }
        if (score < lowest) {
          best = cut;
          lowest = score;
        }
      }
      return best;
    });
  }
  const xs = edges(columns, box.w, box.d, 1, W),
    zs = edges(rows, box.d, box.w, W, 1);
  const areas = [];
  for (let row = 0; row < rows; row++) {
    for (let k = 0; k < columns; k++) {
      const col = row % 2 ? columns - 1 - k : k;
      const ns = rows === 1 ? '' : row === 0 ? '北' : row === rows - 1 ? '南' : '';
      const ew = columns === 1 ? '' : col === 0 ? '西' : col === columns - 1 ? '东' : '';
      const name =
        columns > 3 || rows > 3
          ? '第 ' + (row + 1) + ' 行 ' + (col + 1) + ' 列'
          : (ew + ns || (columns * rows === 1 ? '全' : '中心')) + '区';
      areas.push({
        name,
        x: box.x + xs[col],
        z: box.z - zs[row],
        w: xs[col + 1] - xs[col],
        d: zs[row + 1] - zs[row],
      });
    }
  }
  return areas;
}

const around = [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1];
const sides = [-W, -1, 1, W];
const four = [0, 1, W, W + 1];

// The task order (lower from the top, raise from the bottom, then edges,
// floors, pools and objects) is a topological order. Propagate the latest
// prerequisite area along each edge of that DAG before grouping cells.
// A final stable sort by area keeps every parent before its dependants.
export function areaSchedule({ ref, island, plan, initial, review }, areas) {
  const home = new Uint8Array(N);
  for (const [order, area] of areas.entries()) {
    for (let row = 0; row < area.d; row++) {
      const start = idx(area.x, area.z - row);
      home.fill(order, start, start + area.w);
    }
  }
  // Prepare the dry rim of an earlier pool while working on its side.
  // Otherwise just one unraised bank defers the whole pool to a later area.
  const earthArea = home.slice();
  for (let i = 0; i < N; i++)
    if (plan.ground[i] === 3) {
      for (const d of around)
        if (plan.ground[i + d] !== 3 && home[i] < earthArea[i + d]) earthArea[i + d] = home[i];
    }
  const heights = new Uint8Array(N),
    terrain = new Uint8Array(N),
    floor = new Uint8Array(N);
  const road = new Uint8Array(N),
    water = new Uint8Array(N);
  const lower = [],
    raise = [];
  const original = (i) => (review ? initial.h[i] % 8 : ref ? island.shapes[i * 3 + 2] : 0);
  function earth(i, kind, value) {
    const levels = kind === 'raise' ? raise : lower;
    let area = Math.max(earthArea[i], heights[i]);
    if (kind === 'raise') {
      const base = levels[requiredBase(value)];
      if (base) for (const d of around) area = Math.max(area, base[i + d] || 0);
    } else {
      for (const d of around) {
        // An inherited cliff can keep its original drop. Don't deepen
        // that drop temporarily by lowering its foot first.
        const limit = value + Math.max(maxRise, original(i + d) - original(i));
        area = Math.max(area, levels[limit]?.[i + d] || 0);
      }
    }
    levels[value] ??= new Uint8Array(N);
    return (levels[value][i] = terrain[i] = heights[i] = area);
  }
  function cell(i, kind, value) {
    if (kind === 'lower' || kind === 'raise') return earth(i, kind, value);
    let area = home[i];
    if (kind === 'ridge' || kind === 'notch') {
      area = Math.max(area, heights[i]);
      for (const d of kind === 'notch' ? around : sides) area = Math.max(area, heights[i + d] || 0);
      return (terrain[i] = area);
    }
    if (kind === 'cut') {
      area = water[i];
      for (const d of sides) area = Math.max(area, water[i + d] || 0);
      return area;
    }
    for (const d of four) area = Math.max(area, terrain[i + d] || 0);
    if (kind === 'road') road[i] = area;
    if (kind === 'roadCut') for (const d of sides) area = Math.max(area, road[i + d] || 0);
    return (floor[i] = Math.max(area, floor[i]));
  }
  function pool(cells) {
    let area = 0;
    for (const i of cells) {
      area = Math.max(area, home[i], terrain[i]);
      // The adjacent ring includes both dry banks and full landing rows.
      for (const d of around) area = Math.max(area, terrain[i + d] || 0);
      for (const d of four) area = Math.max(area, floor[i - d] || 0);
      // Lower pools are already scheduled before their inlet.
      for (const d of sides) area = Math.max(area, water[i + d] || 0);
    }
    for (const i of cells) water[i] = area;
    return area;
  }
  function item(object) {
    let area = 0;
    supports(itemRect(object), (i) => {
      // A single channel can be held back until its last bank is ready.
      area = Math.max(area, home[i], terrain[i], water[i]);
      for (const d of four) area = Math.max(area, floor[i - d] || 0);
    });
    return area;
  }
  return { cell, pool, item };
}
