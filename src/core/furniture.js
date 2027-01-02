import { dimensions, definitions, intersectsTerrain, itemKey } from './construction.js';
import { halfCell, halfStep } from './grid.js';
import { rectOf } from './components.js';
import { lockAt } from './layers.js';
import { isStructure, plazaLanding } from './structures.js';
import { itemProblem, structureProblem } from './rules.js';
import { areaLoads, planObjects, projectLoads, changeProblem } from './loads.js';
import { assignGroup, copyGroups, expandGroups, lastGroupId, nextGroupId } from './item-groups.js';
import { W } from './island.js';
import { selectionBounds, transformSelection } from './item-transform.js';

export const furnitureBounds = (items) => selectionBounds(items, dimensions, 'z');

export function transformFurniture(items, dx = 0, dz = 0, turn = 0) {
  if (!halfStep(dx) || !halfStep(dz) || !Number.isInteger(turn))
    throw Error('移动距离应为半格的整数倍');
  return transformSelection(items, dimensions, 'z', 0.5, dx, dz, turn);
}

export function inComponent(plan, item) {
  return plan.instances.some((box) => intersectsTerrain(item, ...rectOf(box)));
}

export function pickupIssue(island, board, item) {
  const lock = lockAt(board.stack, isStructure(item) ? 'structures' : 'items', itemKey(item));
  if (lock) return lock;
  if (inComponent(board.plan, item)) return '先拆开组件，再移动里面的物品';
  if (
    !plazaLanding(item, island.lots) &&
    island.lots.some((box) => intersectsTerrain(item, ...box))
  )
    return '固定用地里的物品不能移动';
  return '';
}

export function destinationIssue(island, board, item, ref, allowed, ignore) {
  const lock = lockAt(board.stack, isStructure(item) ? 'structures' : 'items', itemKey(item));
  if (lock) return lock;
  if (inComponent(board.plan, item)) return '这里与组件重叠，换个位置';
  if (isStructure(item)) return structureProblem(island, board.plan, ref, item, allowed, ignore);
  return itemProblem(island, board.plan, ref, item, allowed);
}

// Occupy only the half-cells each object actually covers. A gap between two
// chairs stays available, even if a third object or a road runs through it.
function occupy(taken, item) {
  const [a, b] = halfCell(item.x, item.z);
  const [w, d] = dimensions(item);
  for (let x = a; x < a + w * 2; x++)
    for (let z = b; z < b + d * 2; z++) {
      const cell = x + z * 2 * W;
      if (taken.has(cell)) return false;
      taken.add(cell);
    }
  return true;
}

// Preview and commit use the same operation on the original list. Indices
// are local to this list, never persisted or used across undo/board changes.
export function editFurniture(island, board, selection, operation, options = {}) {
  const { plan, stack } = board;
  const indices = expandGroups(plan.items, selection);
  if (!indices.size) throw Error('请先选择家具');
  const originals = plan.items.filter((_, i) => indices.has(i));
  for (const item of originals) {
    const issue = pickupIssue(island, board, item);
    if (issue) throw Error(issue);
  }
  if (operation === 'delete')
    return { items: plan.items.filter((_, i) => !indices.has(i)), selection: new Set() };
  if (operation === 'group' || operation === 'ungroup') {
    const groupId = operation === 'group' ? nextGroupId(lastGroupId(plan, stack)) : undefined;
    const items = assignGroup(plan.items, indices, groupId);
    return { items, selection: indices };
  }
  const copy = operation === 'copy';
  if (!copy && operation !== 'move') throw Error('未知的家具操作');
  const { dx, dz, turn, ref = false, allowed } = options;
  let preview = transformFurniture(originals, dx, dz, turn);
  const taken = new Set();
  plan.items.forEach((item, i) => {
    if (copy || !indices.has(i)) occupy(taken, item);
  });
  for (const item of preview) {
    const problem =
      destinationIssue(island, board, item, ref, allowed) ||
      (!occupy(taken, item) && '这里与其他物品重叠');
    if (problem)
      return { preview, problem: (item.name || definitions.get(item.id).name) + ' · ' + problem };
  }
  const changes = projectLoads(
    options.loads ?? areaLoads(planObjects(plan)),
    copy ? [] : originals,
    preview,
  );
  const problem = changeProblem(changes);
  if (problem) return { preview, problem, changes };
  if (options.previewOnly) return { preview, changes };
  if (copy) {
    if (preview.some((item) => item.groupId))
      preview = copyGroups(preview, lastGroupId(plan, stack));
    return {
      items: plan.items.concat(structuredClone(preview)),
      selection: new Set(preview.map((_, i) => plan.items.length + i)),
      preview,
    };
  }
  let k = 0;
  return {
    items: plan.items.map((item, i) => (indices.has(i) ? preview[k++] : item)),
    selection: indices,
    preview,
  };
}
