import { isStructure, structureName } from './structures.js';
import { definitions, dimensions } from './construction.js';
import { positioned } from './grid.js';

// Floor addresses, not terrain corners. A1's NW cell is (320,319).
// See docs/area-load.md for the plaza and V2 buildable-cell cross-check.
export const areaSize = 16;
export const loadLimit = 10000;
export const loadGrid = { west: 320, north: 319, columns: 13, rows: 12 };

function region(col, row) {
  return {
    id: String.fromCharCode(65 + row) + (col + 1),
    x: loadGrid.west + col * areaSize,
    z: loadGrid.north + 1 - (row + 1) * areaSize,
  };
}
export const regions = Array.from({ length: loadGrid.columns * loadGrid.rows }, (_, i) =>
  region(i % loadGrid.columns, Math.floor(i / loadGrid.columns)),
);

export function regionAt(x, z) {
  const col = Math.floor((x - loadGrid.west) / areaSize);
  const row = Math.ceil((loadGrid.north + 1 - z) / areaSize) - 1;
  if (col >= 0 && col < loadGrid.columns && row >= 0 && row < loadGrid.rows)
    return regions[row * loadGrid.columns + col];
}

// Rectangles use half-open floor edges. At a boundary, only positive area
// contributes, even for a rotated half-tile or a 32×32 custom footprint.
export function shares(item) {
  if (!positioned(item)) return [];
  const [w, d] = dimensions(item);
  const east = item.x + w,
    north = item.z + d;
  const parts = [];
  const west = Math.max(0, Math.floor((item.x - loadGrid.west) / areaSize));
  const top = Math.max(0, Math.floor((loadGrid.north + 1 - north) / areaSize));
  for (let row = top; row < loadGrid.rows; row++) {
    const bottom = regions[row * loadGrid.columns].z;
    if (bottom + areaSize <= item.z) break;
    const z = Math.max(item.z, bottom);
    for (let col = west; col < loadGrid.columns; col++) {
      const area = regions[row * loadGrid.columns + col];
      if (area.x >= east) break;
      const x = Math.max(item.x, area.x);
      const width = Math.min(east, area.x + areaSize) - x;
      const depth = Math.min(north, bottom + areaSize) - z;
      if (width > 0 && depth > 0) parts.push({ area, x, z, fraction: (width * depth) / (w * d) });
    }
  }
  return parts;
}

export const planObjects = (plan) =>
  plan.structures?.length ? plan.items.concat(plan.structures) : plan.items;

export function itemLoad(item) {
  const base = definitions.get(item.id)?.loadValue;
  let onTop = 0,
    unknown = Number(base == null);
  for (const child of item.top ?? []) {
    const cost = definitions.get(child.id)?.loadValue;
    if (cost == null) unknown++;
    else onTop += cost;
  }
  return { value: (base ?? 0) + onTop, onTop, unknown, count: 1 + (item.top?.length ?? 0) };
}

export function selectionLoad(items) {
  let value = 0,
    unknown = 0,
    count = 0;
  for (const item of items) {
    const cost = itemLoad(item);
    value += cost.value;
    count += cost.count;
    unknown += cost.unknown;
  }
  if (unknown === count) return '负荷未计 · 缺少具体型号';
  return (
    (unknown ? '已知负荷 ' : '负荷合计 ') +
    value +
    (unknown ? ' · ' + unknown + ' 件未计' : count > items.length ? ' · 含台面摆件' : '')
  );
}

// Only the expanded inspector needs names and per-model contributions.
// The plan may contain the same model both on a surface and on the ground.
export function regionContents(items, id) {
  const rows = new Map();
  for (const item of items) {
    const share = shares(item).find((p) => p.area.id === id);
    if (!share) continue;
    const add = (piece, onTop) => {
      const spec = definitions.get(piece.id);
      const name = isStructure(piece)
        ? structureName(piece)
        : (piece.name ?? spec?.name ?? piece.id);
      const split = share.fraction < 1;
      const key = [piece.id, onTop, split, name].join('/');
      let row = rows.get(key);
      if (!row) {
        row = { name, onTop, split, count: 0, unit: spec?.loadValue ?? null, value: 0 };
        rows.set(key, row);
      }
      row.count++;
      if (row.unit !== null) row.value += row.unit * share.fraction;
    };
    add(item, false);
    for (const child of item.top ?? []) add(child, true);
  }
  return [...rows.values()].sort((a, b) => b.value - a.value || b.count - a.count);
}

const empty = (area) => ({ ...area, value: 0, estimated: 0, unknown: 0, count: 0 });
const round = (v) => Math.round(v * 1e6) / 1e6;
export const showLoad = (v) => String(Math.round(v * 100) / 100);
export const confirmedLoad = (area) => round(area.value - area.estimated);

export function areaLoads(items) {
  const totals = new Map();
  for (const item of items) {
    const parts = shares(item);
    const cost = itemLoad(item);
    for (const { area, x, z, fraction } of parts) {
      let entry = totals.get(area.id);
      if (!entry) {
        entry = { ...empty(area), focus: { x, z } };
        totals.set(area.id, entry);
      }
      entry.value += cost.value * fraction;
      // A tabletop is local to its host. No public data establishes the
      // distribution of its contents when the host straddles the line.
      if (parts.length > 1) entry.estimated += cost.onTop * fraction;
      entry.count += cost.count;
      entry.unknown += cost.unknown;
    }
  }
  return totals;
}

// A move withdraws the original before charging its destination. Preview
// values use the same unrounded sums as validation, never the rounded label.
export function projectLoads(current, removed, added) {
  const minus = areaLoads(removed),
    plus = areaLoads(added);
  const changes = [];
  for (const id of new Set([...plus.keys(), ...minus.keys()])) {
    const out = minus.get(id),
      into = plus.get(id);
    const ref = into ?? out;
    const before = current.get(id) ?? empty({ id, x: ref.x, z: ref.z });
    const next = { ...before, focus: ref.focus, before };
    for (const key of ['value', 'estimated', 'count', 'unknown']) {
      const rest = before[key] - (out?.[key] ?? 0);
      next[key] = (Math.abs(rest) < 1e-9 ? 0 : rest) + (into?.[key] ?? 0);
    }
    changes.push(next);
  }
  return changes;
}

export function loadProblem(area) {
  const value = confirmedLoad(area);
  if (value <= loadLimit || (area.before && value <= confirmedLoad(area.before))) return '';
  return (
    area.id +
    ' 区域负荷 ' +
    showLoad(value) +
    ' / ' +
    loadLimit +
    '，超出 ' +
    showLoad(value - loadLimit) +
    '。请移到邻区或收回物品。'
  );
}

export function changeProblem(changes) {
  for (const area of changes) {
    const problem = loadProblem(area);
    if (problem) return problem;
  }
  return '';
}

export function byLoad(a, b) {
  return b.value - a.value || b.count - a.count || b.z - a.z || a.x - b.x;
}

export function loadSummary(area) {
  const notes = [];
  if (area.unknown) notes.push(area.unknown + ' 件未计');
  if (area.estimated) notes.push('含跨区台面估算');
  return [
    area.id +
      ' 区域负荷 ' +
      (area.count && area.count === area.unknown
        ? '待核对'
        : (area.unknown ? '已知 ' : '') + showLoad(area.value) + ' / ' + loadLimit),
    ...notes,
  ].join(' · ');
}
