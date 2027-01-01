import { definitions, dimensions } from '../construction.js';
import { halfStep } from '../grid.js';
import { idx } from '../island.js';
import { habitats, matches } from './catalog.js';
import { topProblem } from './surface.js';

export function entries(part) {
  return part.items.flatMap((item, index) => [
    { index, item, spec: definitions.get(item.id) },
    ...(item.top || []).map((child, slot) => ({
      index,
      slot,
      item: child,
      spec: definitions.get(child.id),
      parent: definitions.get(item.id),
    })),
  ]);
}

export function fitsSize(spec, size) {
  return (
    !size ||
    (spec.w === size[0] && spec.d === size[1]) ||
    (spec.w === size[1] && spec.d === size[0])
  );
}

function qualifies(entry, rule) {
  return (
    matches(entry.spec, rule.match) &&
    fitsSize(entry.spec, rule.size) &&
    (!rule.surface || matches(entry.parent, rule.surface))
  );
}

// Adjacency is a connected group of touching edges. A corner on its own
// is not enough. Geometry stays on the same half-cell lattice as the map.
function connected(rects) {
  if (!rects.length) return false;
  const seen = new Set([rects[0]]);
  for (const a of seen) {
    for (const b of rects) {
      const dx = Math.min(a.right, b.right) - Math.max(a.x, b.x);
      const dy = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
      if ((!dx && dy > 0) || (!dy && dx > 0)) seen.add(b);
    }
  }
  return seen.size === rects.length;
}

function toEdge(rect, size, turn) {
  return [size - rect.bottom, rect.x, rect.y, size - rect.right][turn];
}

export function siteProblem(island, { x, z, w, d, habitat }) {
  const beach = habitats.get(habitat)?.site === '沙滩';
  for (let u = 0; u < w; u++)
    for (let v = 0; v < d; v++) {
      if (island.shapes[3 * idx(x + u, z - v)] !== (beach ? 2 : 3))
        return beach ? '整个小栖地需要放在沙滩上' : '整个小栖地需要放在内陆';
    }
  return '';
}

export function checkHabitat(part, site) {
  const design = habitats.get(part.habitat);
  if (!design || part.w !== design.size + 1 || part.d !== part.w)
    throw Error('小栖地编号或布景范围无效');
  const { size } = design;
  const turn = part.turn || 0;
  const water = design.site === '临水';
  const list = entries(part);
  const checks = [],
    issues = [],
    conflicts = new Set();
  function check(label, ok, reason, count) {
    checks.push({ label, ok, count });
    if (!ok) issues.push(reason || label);
  }
  if (site) {
    const problem = siteProblem(site.island, { ...part, x: site.x, z: site.z });
    check(design.site === '沙滩' ? '整块位于沙滩' : '整块位于内陆', !problem, problem);
  }
  for (const rule of design.requirements) {
    const have = list.filter((e) => qualifies(e, rule)).length;
    const label = [rule.label, rule.size?.join('×'), rule.surface && '放在桌上']
      .filter(Boolean)
      .join(' · ');
    check(
      label,
      have >= rule.quantity,
      label + ' 还缺 ' + (rule.quantity - have) + ' 件',
      have + ' / ' + rule.quantity,
    );
  }
  if (design.id === 2005) {
    // Colour requirements are independent minima. Additional flowers of
    // other colours are allowed to occupy spare slots in the reference.
    for (const e of list) if (!matches(e.spec, '花株')) conflicts.add(e.index);
  } else {
    for (const e of list)
      if (!design.requirements.some((r) => matches(e.spec, r.match))) conflicts.add(e.index);
  }
  if (conflicts.size) check('物品类别', false, '有物品不属于这张图纸的布景类别');

  const rects = [];
  let geometry = '',
    surface = '';
  part.items.forEach((item, index) => {
    const spec = definitions.get(item.id);
    const [w, d] = dimensions(item);
    const { x, y } = item;
    const rect = { x, y, right: x + w, bottom: y + d, spec, index };
    const name = spec?.name || '物品';
    let problem;
    if (
      !spec ||
      spec.topOnly ||
      spec.restriction ||
      item.w !== spec.w ||
      item.d !== spec.d ||
      ![0, 1, 2, 3].includes(item.turn) ||
      !halfStep(x) ||
      !halfStep(y)
    )
      problem = name + ' 的占地或朝向无效';
    else if (x < 0 || y < 0 || rect.right > size || rect.bottom > size)
      problem = name + ' 超出布景范围';
    else if (water && toEdge(rect, size, turn) < 1) problem = name + ' 占用了临水预留格';
    for (const other of rects) {
      if (other.right > x && other.x < rect.right && other.bottom > y && other.y < rect.bottom) {
        problem ||= name + ' 与' + other.spec?.name + '重叠';
        conflicts.add(other.index);
      }
    }
    rects.push(rect);
    const top = topProblem(item, definitions);
    if (problem || top) conflicts.add(index);
    geometry ||= problem;
    if (top) surface ||= name + ' · ' + top;
  });
  check('占地、边界与重叠', !geometry, geometry);
  if (list.some((e) => e.parent)) check('承载面与摆件', !surface, surface);
  if (design.adjacent) check(design.adjacent, connected(rects), design.adjacent + '，需共边连通');
  if (!water && part.terrain.some((v, i) => i % 3 === 2 && v))
    check('场地保持干燥', false, '布景范围内不应有水域');
  if (water) {
    let aligned = true;
    for (let y = 0; y < part.d; y++)
      for (let x = 0; x < part.w; x++) {
        const wet = part.terrain[3 * (x + y * part.w) + 2];
        const edge = [y === size, x === 0, y === 0, x === size][turn];
        if (wet !== (edge ? 1 : 0)) aligned = false;
      }
    check(['南', '西', '北', '东'][turn] + '侧一排水域', aligned, '水域与图纸方向不符');
    if (design.near) {
      const group = rects.filter((r) => matches(r.spec, design.near));
      check(
        design.near + '靠近水域',
        group.length > 0 && group.every((r) => toEdge(r, size, turn) <= 2),
        design.near + '与水域之间最多留一格',
      );
    }
  }
  return { ok: !issues.length, checks, issues, conflicts };
}

export function requireHabitat(part, site) {
  const result = checkHabitat(part, site);
  if (!result.ok) throw Error('小栖地 · ' + result.issues[0]);
}
