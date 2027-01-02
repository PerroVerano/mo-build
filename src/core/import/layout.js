import { corners, cornerDirection, ridgeCuts, setRidgeCorner } from '../corners.js';
import { idx, W, heightMarker, heightSource } from '../island.js';
import { isStructure } from '../structures.js';
import { crossingChoices, suggestedCrossing } from './crossings.js';
import { halfCell, itemAnchor, supportBounds } from '../grid.js';
import {
  definitions,
  dimensions,
  occupiedCells,
  validItems,
  visibleCorner,
  visibleNotch,
  referenceRoads,
} from '../construction.js';
import { addLayer, appendStep, initialStack, newStack } from '../layers.js';
import {
  itemProblem,
  onLand,
  isPlant,
  plantable,
  inspectPlan,
  describe,
  nearShore,
  shoreProblem,
} from '../rules.js';
import { areaLoads, planObjects, projectLoads, changeProblem } from '../loads.js';
import {
  featureKey,
  isPlantSite,
  isTree,
  isTrim,
  needsRampReview,
  ridgeGroundProblem,
} from './features.js';

const integer = (x, z) => Number.isInteger(x) && Number.isInteger(z);
const land = (island, x, z) => onLand(island, x, z) && island.shapes[3 * idx(x, z)] === 3;

// A river cut is an explicit water edit. Only promote the observed corner
// with four level neighbours. Never dig connecting channels or a fall.
function trimProblem(island, plan, occupied, p) {
  const { x, z, corner, turn } = p;
  const i = idx(x, z),
    water = p.kind === 'bank';
  if (!integer(x, z) || !land(island, x, z) || occupied.has(i)) return '超出内陆或已被占用';
  if (
    !Number.isInteger(p.level) ||
    !Number.isInteger(turn) ||
    turn < 1 ||
    turn > 4 ||
    !(corner === turn || (!water && corner === turn + 4))
  )
    return '没有可导入的修边';
  if (nearShore(island.shapes, i)) return shoreProblem;
  if (plan.ground[i] || (water && (plan.ridge[i] || plan.notch[i]))) return '同格已有其他标记';
  if (!water) {
    if (ridgeCuts(plan[p.kind][i]).some((c) => cornerDirection(c) === turn))
      return '这个山角已有修边';
    if (p.kind === 'notch') {
      const [dx, dz] = corners[turn];
      for (const [a, b] of [
        [x + dx, z],
        [x, z + dz],
        [x + dx, z + dz],
      ]) {
        if (!land(island, a, b) || nearShore(island.shapes, idx(a, b)))
          return '山体内角碰到固定用地或内陆边界';
        if (plan.ground[idx(a, b)] === 3) return '山体内角与河流重叠';
      }
      if (occupied.has(idx(x + dx, z + dz))) return '山体内角占地已有物品';
    }
    return ridgeGroundProblem(island, p);
  }
  if (
    island.sources[i] !== heightSource.corner ||
    island.shapes[3 * i + 1] !== 3 ||
    island.shapes[3 * i + 2] + 1 !== p.level
  )
    return '原始角点与地形不符';
  const [u, v] = corners[corner];
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const j = idx(x + dx, z + dz);
    const outer = dx === u || dz === v;
    if (island.sources[j] !== heightSource.corner) return '相邻角点缺失';
    if (island.shapes[3 * j + 2] + 1 !== p.level || (island.shapes[3 * j + 1] === 3) === outer)
      return '河岸存在落差或水面不连续';
  }
  return '';
}

// Use the same half-cell lattice as validItems. A tree centre does not
// prescribe a footprint. A 2x2 tree and a 1x1 planting have different anchors.
function quarters(item) {
  const [x, z] = halfCell(item.x, item.z),
    [w, d] = dimensions(item);
  const keys = [];
  for (let a = x; a < x + 2 * w; a++) for (let b = z; b < z + 2 * d; b++) keys.push(a + 2 * W * b);
  return keys;
}

function planting(island, plan, taken, loads, p, symbol) {
  const spec = definitions.get(symbol);
  if (!integer(p.x, p.z) || !spec || !isPlant(spec) || spec.restriction || spec.topOnly)
    return { problem: '请选择可种植的物品' };
  const { id, w, d } = spec;
  const item = { id, w, d, turn: 0, ...itemAnchor(p, (w - 1) / 2, (d - 1) / 2) };
  if (!validItems([item], plan.ground)) return { problem: '占地超出地图或与河岸重叠' };
  const problem = itemProblem(island, plan, true, item);
  if (problem) return { problem };
  const [l, r, b, t] = supportBounds(item.x, item.z, w, d);
  let tentative = false;
  for (let x = l; x <= r; x++)
    for (let z = b; z <= t; z++) {
      const i = idx(x, z);
      if (island.shapes[3 * i + 1] === 3) return { problem: '下方可能有水面' };
      if (island.shapes[3 * i + 2] + 1 !== p.level) return { problem: '地基与推算层高不一致' };
      if (heightMarker(island.sources[i]) === 2) tentative = true;
    }
  for (let x = Math.floor(item.x); x < item.x + w; x++)
    for (let z = Math.floor(item.z); z < item.z + d; z++) {
      const i = idx(x, z),
        material = island.shapes[3 * i + 1];
      if (
        material === 1 ||
        (referenceRoads[material] && !plantable(referenceRoads[material].finish))
      )
        return { problem: '与原有农田或硬质路面重叠' };
      if (plan.ground[i] === 10) return { problem: '与桥位标记重叠' };
    }
  const keys = quarters(item);
  if (keys.some((k) => taken.has(k))) return { problem: '与已选住宅或植物重叠' };
  const changes = projectLoads(loads, [], [item]);
  const load = changeProblem(changes);
  if (load) return { problem: load };
  return { item, keys, changes, tentative };
}

const groups = [
  ['导入山角', (p) => p.kind === 'ridge' || p.kind === 'notch'],
  ['导入河岸', (p) => p.kind === 'bank'],
  ['导入桥位', (p) => p.kind === 'bridge'],
  ['导入坡道', (p) => p.kind === 'ramp'],
  ['导入树木', isTree],
  ['导入花与灌木', (p) => p.kind === 'low'],
];

// Preview and creation run the same validation. Inputs are never mutated.
// A skipped candidate consumes neither a footprint nor an area budget.
export function assessImport(island, houses, entries, selection, record = false) {
  const plan = structuredClone(houses);
  const occupied = occupiedCells(plan.items),
    loads = areaLoads(planObjects(plan));
  const taken = new Set(plan.items.flatMap(quarters));
  const accepted = [],
    problems = new Map(),
    choices = new Map(),
    covered = new Set(),
    manual = new Set(),
    tentative = new Set();
  const unselected = [];
  function applyLoads(changes) {
    for (const area of changes) {
      delete area.before;
      loads.set(area.id, area);
    }
  }
  function checkPlant(p, symbol) {
    const test = planting(island, plan, taken, loads, p, symbol || p.suggestion || 'flower');
    if (test.tentative) tentative.add(p.key);
    if (
      test.tentative ||
      p.unverifiedFarm ||
      p.kind === 'arc' ||
      p.plot === 'extra' ||
      !p.suggestion
    )
      manual.add(p.key);
    return test;
  }
  let stack = record && plan.items.length ? initialStack(plan, '导入住宅') : null;
  for (const [name, filter] of groups) {
    const before = record ? structuredClone(plan) : null;
    const start = accepted.length;
    for (const p of entries) {
      if (!filter(p) || (isTrim(p) && !p.corner)) continue;
      let symbol = selection.get(p.key);
      let problem;
      if (isTrim(p)) {
        problem = trimProblem(island, plan, occupied, p);
        if (!problem && symbol === 'mark') {
          const i = idx(p.x, p.z);
          if (p.kind !== 'bank') {
            const field = plan[p.kind];
            const previous = field[i];
            field[i] = setRidgeCorner(previous, p.turn, p.corner);
            const visible =
              p.kind === 'notch'
                ? visibleNotch(plan, island.shapes, true, i)
                : visibleCorner(plan, island.shapes, true, i, true);
            if (!ridgeCuts(visible).includes(p.corner)) {
              field[i] = previous;
              problem = '切角方向未露出';
            }
          } else {
            plan.ground[i] = 3;
            plan.cut[i] = p.corner;
            if (!visibleCorner(plan, island.shapes, true, i, false)) {
              plan.ground[i] = plan.cut[i] = 0;
              problem = '切角方向未露出';
            }
          }
        }
      } else if (isStructure(p)) {
        const options = crossingChoices(island, plan, occupied, p, symbol);
        choices.set(p.key, options);
        if (needsRampReview(p)) manual.add(p.key);
        const suggestion = suggestedCrossing(p);
        if (symbol === 'auto' && !record && !needsRampReview(p))
          symbol = options[suggestion].model ? suggestion : 'mark';
        const selected =
          typeof symbol === 'string' && Object.hasOwn(options, symbol) ? options[symbol] : null;
        if (!symbol) {
          if (!options[suggestion].model && options.mark.problem) problem = options.mark.problem;
        } else if (!selected) problem = '请选择可用款式或保留标记';
        else if (selected.problem) problem = selected.problem;
        else if (selected.model) {
          const changes = projectLoads(loads, [], [selected.model]);
          problem = changeProblem(changes);
          if (!problem) {
            applyLoads(changes);
            plan.structures.push(selected.model);
            if (p.neighbor && selected.model.w === 2 && !selection.get(p.neighbor.key))
              covered.add(p.neighbor.key);
          }
        } else for (const [x, z] of selected.cells) plan.ground[idx(x, z)] = 10;
      } else {
        if (!symbol) {
          unselected.push(p);
          continue;
        }
        const test = checkPlant(p, symbol);
        problem = test.problem;
        if (!problem) {
          plan.items.push(test.item);
          for (const k of test.keys) taken.add(k);
          applyLoads(test.changes);
        }
      }
      if (problem) problems.set(p.key, problem);
      else if (symbol && (isPlantSite(p) || isStructure(p) || symbol === 'mark'))
        accepted.push({ ...p, symbol });
    }
    if (record && accepted.length > start) {
      stack = stack ? addLayer(stack, name) : newStack(name);
      stack = appendStep(stack, before, plan, 'layout', name);
    }
  }
  // The row above a selected tree must reflect its footprint too. Evaluate
  // all other sites against the final occupancy and regional load.
  for (const p of unselected) {
    const { problem } = checkPlant(p);
    if (problem) problems.set(p.key, problem);
  }
  if (record) {
    const [issue] = inspectPlan(island, plan, true);
    if (issue) throw Error(describe(issue));
    stack = stack ? addLayer(stack, '图层 1') : newStack();
  }
  for (const key of covered) problems.delete(key);
  return { plan, accepted, manual, covered, tentative, problems, stack, choices };
}

export function importedBoard(island, houses, selected) {
  const choices = new Map(selected.map((p) => [featureKey(p), p.symbol]));
  const { plan, stack, accepted } = assessImport(island, houses, selected, choices, true);
  if (
    accepted.length !== selected.length ||
    choices.size !== selected.length ||
    selected.some((p) => p.key !== featureKey(p))
  )
    throw Error('导入项已变化，请重新核对位置与占地');
  return { plan, stack };
}
