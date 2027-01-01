import { transformSelection } from '../item-transform.js';
import { checkGroups, validGroupId, copyGroups, expandGroups } from '../item-groups.js';

// Local tabletop offsets are integer cells. Rotation of the carrier does
// not modify them. Index 0 is the first plane, shared by all 18 examples.
export function topSize(spec, turn) {
  const [w, d] = spec.fineRaw;
  return turn % 2 ? [d, w] : [w, d];
}

// Building planes are for reference. Only furniture has a tabletop editor.
export function tableSurface(spec) {
  if (!spec || spec.type === 35 || spec.restriction) return;
  return spec.surfaces?.[0];
}

export function canDecorate(spec) {
  return !!spec?.fineRaw && !spec.restriction && spec.type !== 35;
}

export function topProblem(item, definitions) {
  if (item.top === undefined) return '';
  const plane = tableSurface(definitions.get(item.id));
  if (!plane) return '这件家具没有可用的承载面';
  if (!Array.isArray(item.top) || !item.top.length || item.top.length > plane.width * plane.height)
    return '承载面上的摆件数量无效';
  const taken = new Set();
  for (const child of item.top) {
    const spec = definitions.get(child?.id);
    if (
      !canDecorate(spec) ||
      Object.keys(child).some((k) => !['id', 'x', 'y', 'turn', 'groupId'].includes(k)) ||
      !validGroupId(child.groupId) ||
      ![child.x, child.y, child.turn].every(Number.isInteger) ||
      child.turn < 0 ||
      child.turn > 3
    )
      return '摆件或朝向无效';
    const [w, d] = topSize(spec, child.turn);
    if (child.x < 0 || child.y < 0 || child.x + w > plane.width || child.y + d > plane.height)
      return spec.name + ' 超出承载面';
    for (let x = child.x; x < child.x + w; x++)
      for (let y = child.y; y < child.y + d; y++) {
        const cell = y * plane.width + x;
        if (taken.has(cell)) return '同一承载面上的摆件重叠';
        taken.add(cell);
      }
  }
  if (item.top.some((child) => child.groupId)) {
    try {
      checkGroups(item.top);
    } catch (error) {
      return error.message;
    }
  }
  if (plane.excluded.some(([x, y]) => taken.has(y * plane.width + x)))
    return '摆件碰到承载面禁放格';
  return '';
}

// Enumerate legal lower-left corners for the next object.
// All candidates with the same dimensions share these anchors.
export function topPositions(host, definitions, w, d) {
  const plane = tableSurface(definitions.get(host.id));
  if (!plane || w > plane.width || d > plane.height) return [];
  const occupied = new Set(plane.excluded.map(([x, y]) => x + plane.width * y));
  for (const child of host.top ?? []) {
    const [a, b] = topSize(definitions.get(child.id), child.turn);
    for (let v = child.y; v < child.y + b; v++)
      for (let u = child.x; u < child.x + a; u++) occupied.add(u + plane.width * v);
  }
  const result = [];
  for (let y = 0; y <= plane.height - d; y++) {
    next: for (let x = 0; x <= plane.width - w; x++) {
      for (let v = y; v < y + d; v++)
        for (let u = x; u < x + w; u++) if (occupied.has(u + plane.width * v)) continue next;
      result.push({ x, y });
    }
  }
  return result;
}

// Use the requested orientation first. Only turn a preview when it cannot
// fit as-is, and start it at the legal position nearest the centre.
export function topCandidate(host, definitions, spec, turn) {
  const plane = tableSurface(definitions.get(host.id));
  if (!plane || !canDecorate(spec)) return;
  for (const angle of [turn, (turn + 1) % 4]) {
    const [w, d] = topSize(spec, angle);
    let best,
      distance = Infinity;
    for (const { x, y } of topPositions(host, definitions, w, d)) {
      const score = (2 * x + w - plane.width) ** 2 + (2 * y + d - plane.height) ** 2;
      if (score < distance) {
        best = { id: spec.id, x, y, turn: angle };
        distance = score;
      }
    }
    if (best || w === d) return best;
  }
}

// A carrier's local grid uses whole small cells, independently of the
// half-tile island. Preserve the relative positions of every selected piece.
export function transformTop(items, definitions, dx, dy, turn = 0) {
  if (![dx, dy, turn].every(Number.isInteger)) throw Error('摆件按整小格移动');
  const size = (child) => topSize(definitions.get(child.id), child.turn);
  return transformSelection(items, size, 'y', 1, dx, dy, turn);
}

// Try legal anchors of the leading piece. The space between two members
// may contain an unrelated piece or a blocked cell, so test the actual shape.
function* layouts(host, definitions, items, turns) {
  const first = items[0];
  const [w, d] = topSize(definitions.get(first.id), first.turn);
  for (let q = 0; q < turns; q++) {
    if (q && items.length === 1 && (q > 1 || w === d)) break;
    const turned = q ? transformTop(items, definitions, 0, 0, q) : items;
    const lead = turned[0];
    for (const { x, y } of topPositions(
      host,
      definitions,
      ...topSize(definitions.get(lead.id), lead.turn),
    )) {
      const shifted = turned.map((child) => ({
        ...child,
        x: child.x + x - lead.x,
        y: child.y + y - lead.y,
      }));
      if (shifted.length > 1 && topProblem({ ...host, top: host.top.concat(shifted) }, definitions))
        continue;
      yield {
        distance: Math.abs(first.x - x) + Math.abs(first.y - y) + (q ? 1 : 0),
        pieces: shifted,
      };
    }
  }
}

export function copyTopSelection(host, definitions, selection) {
  const indices = expandGroups(host.top, selection);
  if (!indices.size) return;
  const pieces = host.top.filter((_, i) => indices.has(i));
  const last = host.top.reduce((n, child) => Math.max(n, child.groupId || 0), 0);
  const copies = copyGroups(pieces, last);
  let best;
  for (const option of layouts(host, definitions, copies, 1))
    if (!best || option.distance < best.distance) best = option;
  if (!best) return;
  return {
    top: host.top.concat(best.pieces),
    selection: new Set(copies.map((_, i) => host.top.length + i)),
  };
}

// Keep every original anchor if possible. On a new table, pack a whole
// group as one rigid shape. Never silently split a group to make it fit.
export function fitTop(item, definitions) {
  if (!topProblem(item, definitions)) return true;
  const plane = tableSurface(definitions.get(item.id));
  if (!plane || !Array.isArray(item.top) || !item.top.length) return false;
  let free = plane.width * plane.height - plane.excluded.length;
  const groups = new Map();
  for (const [index, child] of item.top.entries()) {
    const spec = definitions.get(child?.id);
    if (!canDecorate(spec)) return false;
    const area = spec.fineRaw[0] * spec.fineRaw[1];
    free -= area;
    if (free < 0) return false;
    const key = child.groupId ?? -index;
    if (!groups.has(key)) groups.set(key, { indices: [], pieces: [], area: 0 });
    const group = groups.get(key);
    group.indices.push(index);
    group.pieces.push(child);
    group.area += area;
  }
  const order = [...groups.values()].sort((a, b) => b.area - a.area);
  const host = { id: item.id, top: [] };
  // Bound work for unusually large imported grids. A failed attempt leaves
  // the original arrangement intact, including the order of identical IDs.
  let budget = Math.max(64, Math.ceil(300000 / (plane.width * plane.height)));
  function arrange(i) {
    if (i === order.length) return !topProblem(host, definitions);
    if (--budget < 0) return false;
    const options = [...layouts(host, definitions, order[i].pieces, 4)];
    for (const option of options.sort((a, b) => a.distance - b.distance)) {
      host.top.push(...option.pieces);
      if (arrange(i + 1)) return true;
      host.top.length -= option.pieces.length;
      if (budget < 0) break;
    }
    return false;
  }
  if (!arrange(0)) return false;
  const result = [];
  let offset = 0;
  for (const { indices } of order) for (const i of indices) result[i] = host.top[offset++];
  item.top = result;
  return true;
}

// Convert offsets to a north-up view of the carrier. This is also the
// inverse map used by the four nudge buttons when the carrier is turned.
export function surfaceDelta(turn, dx, dy) {
  return [
    [dx, -dy],
    [dy, dx],
    [-dx, dy],
    [-dy, -dx],
  ][turn];
}
export function surfaceRect(host, child, definitions) {
  const plane = definitions.get(host.id).surfaces?.[0];
  if (!plane) return;
  const [fw, fd] = topSize(definitions.get(child.id), child.turn);
  const u = ((child.x + fw / 2) / plane.width - 0.5) * host.w;
  const v = ((child.y + fd / 2) / plane.height - 0.5) * host.d;
  const [dx, dy] = surfaceDelta(host.turn, u, v);
  const width = (fw / plane.width) * host.w;
  const depth = (fd / plane.height) * host.d;
  const [w, d] = host.turn % 2 ? [depth, width] : [width, depth];
  return { dx, dy, w, d, turn: (child.turn + host.turn) % 4 };
}
