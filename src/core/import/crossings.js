import { heightMarker, idx } from '../island.js';
import { floorFits } from '../grid.js';
import { definitions, covers, heightAt } from '../construction.js';
import { structureBounds, structureLevel, structureAnchor } from '../structures.js';
import { onLand, structureProblem } from '../rules.js';
import { spanCells } from './features.js';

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
  // dry top of a ramp extends one cell beyond the two intermediate samples.
  const attempts = bridge
    ? [
        [p.span + 2, 0],
        [p.span + 1, -0.5],
        [p.span + 1, 0.5],
        [p.span, 0],
      ]
    : [[3, 1]];
  const results = attempts
    .filter(([d]) => d >= 2 && d <= 32)
    .map(([d, offset]) => {
      const mid = { x: p.x + offset * [0, 1, 0, -1][turn], z: p.z + offset * [1, 0, -1, 0][turn] };
      const model = { kind: p.kind, style: 'wood', w, d, turn };
      Object.assign(model, structureAnchor(model, mid));
      return assessModel(island, plan, p, model);
    });
  const fits = results.filter((r) => r.model);
  if (fits.length > 1) return { problem: '桥头存在多个可用位置，请手动核对' };
  return fits[0] ?? results[0] ?? { problem: '超过木桥可绘制的长度' };
}

function assessModel(island, plan, p, model) {
  const problem = structureProblem(island, plan, true, model);
  if (problem) return { problem };
  const [l, r, b, t] = structureBounds(model);
  for (let x = l; x <= r; x++)
    for (let z = b; z <= t; z++) {
      const i = idx(x, z);
      if (
        island.shapes[3 * i] !== 3 ||
        !island.sources?.[i] ||
        heightMarker(island.sources[i]) === 2
      )
        return { problem: '支撑位置或层高待定' };
      if (plan.ground[i] === 10) return { problem: '已有桥坡标记' };
    }
  const level = structureLevel(model, (x, z) => heightAt(plan, island.shapes, true, idx(x, z)));
  if (level + 1 !== p.level) return { problem: '寻路层高和岸边或坡脚不符' };
  return { model };
}

// Never trust a model supplied by a caller. Derive both widths from the
// samples again at confirmation. Only the initial suggestion can fall back.
export function crossingChoices(island, plan, occupied, p, symbol) {
  const cells = spanCells(p);
  const options = {
    mark: { cells, problem: markerProblem(island, plan, occupied, cells) },
    wood: candidate(island, plan, p, 1, cells),
    wood2: candidate(island, plan, p, 2, cells),
  };
  // A catalogue binding only changes the identity and load. Its default
  // rectangle must not override the landings measured on this island.
  if (typeof symbol === 'string') {
    const [width, id, ...extra] = symbol.split('|');
    if (
      (width === 'wood' || width === 'wood2') &&
      !extra.length &&
      definitions.get(id)?.facilityKind === p.kind
    ) {
      const fit = options[width];
      options[symbol] = fit.model ? { model: { ...fit.model, id } } : fit;
    }
  }
  return options;
}
