import { heightMarker, idx } from '../island.js';
import { inBounds } from '../cache/lattice.js';
import { floorFits } from '../grid.js';
import { definitions, covers, heightAt } from '../construction.js';
import {
  structureBounds,
  structureLevel,
  bridgeLengths,
  measuredWidth,
  structureStyles,
} from '../structures.js';
import { onLand, structureProblem } from '../rules.js';
import { spanCells, crossingModel, rampGround } from './features.js';

function markerProblem(island, plan, occupied, cells) {
  if (!cells.length) return '缺少过河区段或上坡位置';
  for (const [x, z] of cells) {
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(z) ||
      !floorFits(x, z, (a, b) => onLand(island, a, b) && island.shapes[3 * idx(a, b)] === 3)
    )
      return '标记碰到固定区或内陆边界';
    const i = idx(x, z);
    if (
      occupied.has(i) ||
      plan.ground[i] ||
      [1, 4, 5, 6, 7].includes(island.shapes[3 * i + 1]) ||
      plan.structures.some((s) => covers(s, { x, z }))
    )
      return '此处已有标记或占地';
  }
  return '';
}

// One elevated line describes one wide drawing. It doesn't identify a
// catalogue item, and two parallel flat lines are still independent.
export const suggestedCrossing = (p) => (p.kind === 'bridge' && p.raised ? 'teak2' : 'wood');

function candidate(island, plan, p, w, cells) {
  const bridge = p.kind === 'bridge';
  const turn = bridge ? (p.axis === 'x' ? 1 : 0) : p.turn;
  if (
    !cells.length ||
    cells.some(([x, z]) => !Number.isInteger(x) || !Number.isInteger(z)) ||
    !Number.isInteger(p.level) ||
    p.level < 1 ||
    p.level > 8 ||
    (!bridge && (p.span !== 2 || ![0, 1, 2, 3].includes(turn) || p.axis !== (turn % 2 ? 'x' : 'z')))
  )
    return { problem: '轴向、层高或区段无效' };
  // A bank mark sits at a floor centre, on the boundary of two terrain
  // cells. Test both adjoining supports independently at each bank. The
  // last half tile of a ramp rests on the higher support.
  const attempts = bridge ? [[p.span + 2, 0]] : [[3, 1]];
  if (bridge && !p.raised) attempts.push([p.span + 1, -0.5], [p.span + 1, 0.5], [p.span, 0]);
  const results = attempts
    .filter(([d]) => !bridge || bridgeLengths.includes(d))
    .map(([d, offset]) => assessModel(island, plan, p, crossingModel(p, w, d, offset)));
  const fits = results.filter((r) => r.model);
  if (fits.length > 1) return { problem: '桥头存在多个可用位置，请手动核对' };
  return fits[0] ?? results[0] ?? { problem: '桥梁总长须为 4–7 格' };
}

function assessModel(island, plan, p, model) {
  // An unresolved cell has a placeholder height and material. Never use
  // these to diagnose a blocked span or suggest editing the riverbed.
  const [l, r, b, t] = structureBounds(model);
  if (!inBounds(l, b) || !inBounds(r, t)) return { problem: '桥坡占地超出地图范围' };
  for (let x = l; x <= r; x++)
    for (let z = b; z <= t; z++) {
      const i = idx(x, z);
      if (
        island.shapes[3 * i] !== 3 ||
        !island.sources?.[i] ||
        heightMarker(island.sources[i]) === 2
      )
        return { problem: '支撑位置或层高待定，请对照实景确认' };
      if (plan.ground[i] === 10) return { problem: '已有桥坡标记' };
    }
  const problem = structureProblem(island, plan, true, model);
  if (problem) return { problem };
  const level = structureLevel(model, (x, z) => heightAt(plan, island.shapes, true, idx(x, z)));
  if (level + 1 !== p.level) return { problem: '寻路层高和岸边或坡脚不符' };
  return { model };
}

// Never trust a model supplied by a caller. Derive both widths from the
// samples again at confirmation. Only the initial suggestion can fall back.
export function crossingChoices(island, plan, occupied, p, symbol) {
  const cells = spanCells(p);
  const options = { mark: { cells, problem: markerProblem(island, plan, occupied, cells) } };
  const supportProblem = '缺测坡道缺少可靠的地形支撑';
  // All finishes share the same footprint. Measure once per width.
  for (const w of [1, 2]) {
    const incomplete = p.kind === 'ramp' && (p.missing || (w === 2 && p.neighbor?.missing));
    const unsupported = incomplete && !rampGround(island, plan, p, w);
    if (unsupported && w === 1) options.mark.problem = supportProblem;
    const fit = unsupported ? { problem: supportProblem } : candidate(island, plan, p, w, cells);
    for (const style of Object.keys(structureStyles[p.kind])) {
      if (measuredWidth(style) && measuredWidth(style) !== w) continue;
      const key = w === 1 ? style : style + '2';
      options[key] = fit.model ? { model: { ...fit.model, style } } : fit;
    }
  }
  // A catalogue binding only changes the identity and load. Its default
  // rectangle must not override the landings measured on this island.
  if (typeof symbol === 'string' && symbol.includes('|')) {
    const [key, id, ...extra] = symbol.split('|');
    if (
      key !== 'mark' &&
      Object.hasOwn(options, key) &&
      !extra.length &&
      definitions.get(id)?.facilityKind === p.kind
    ) {
      const fit = options[key];
      options[symbol] = fit.model ? { model: { ...fit.model, id } } : fit;
    }
  }
  return options;
}
