import { idx } from './island.js';
import { hexia, hexiaLayout } from './petitmaker.js';
import { contains, ownerAt } from './components.js';
import { heightAt, referenceTerrain, editCell } from './construction.js';
import { inspectPlan, nearShore, describe, gameLevel } from './rules.js';
import { appendStep, cellLock } from './layers.js';
import { maxBoards, readProject, writeProject, uniqueName, nextBoardId } from './project.js';
export { parsePetitMap, petitLimit } from './petit-map.js';

const { west, north, width, height } = hexia;
export const wholeMap = { x: west, z: north, w: width, d: height };
function validateBox({ x, z, w, d }) {
  if (
    ![x, z, w, d].every(Number.isInteger) ||
    w <= 0 ||
    d <= 0 ||
    x < west ||
    x + w > west + width ||
    z > north ||
    z - d < north - height
  )
    throw Error('选择范围超出禾夏地图。请检查左上角坐标和宽高。');
}
const surface = (h, wet) => (wet ? '水面' : '干地') + '第 ' + gameLevel(h) + ' 层';

export function previewPetitImport({ island, reference, board, original }, design, box = wholeMap) {
  validateBox(box);
  const { grass, supports, fixed } = hexiaLayout(island, reference);
  if (design.zones?.some((value, n) => (value === 2) !== !!grass[n]))
    throw Error('内嵌地貌的草地轮廓与禾夏模板不符。');
  const { terrain, ignored } = design;
  const before = board.plan;
  const plan = structuredClone(before);
  const changes = [],
    conflicts = [];
  const skipped = design.skipped.filter((s) => s.x === undefined || contains(box, s.x, s.z));
  const counts = { flat: 0, mountain: 0, water: 0, matched: 0, protected: 0 };
  const { shapes } = island;
  for (let z = box.z; z > box.z - box.d; z--)
    for (let x = box.x; x < box.x + box.w; x++) {
      const i = idx(x, z);
      if (ignored[i]) continue;
      const level = terrain.h[i],
        water = terrain.ground[i] === 3;
      if (fixed[i] || !supports[i] || nearShore(shapes, i)) {
        counts.protected++;
        if (fixed[i]) {
          if (level > 1 || water)
            skipped.push({ x, z, kind: '固定用地', reason: '沿用当前广场与友邻中心地基。' });
        } else if (level || water)
          skipped.push({ x, z, kind: '海岸', reason: '位于草地外或两格环岛线内，保留本岛海岸。' });
        continue;
      }
      const from = heightAt(before, shapes, original, i);
      const wet = before.ground[i] === 3 || (original && referenceTerrain(before, shapes, i) === 3);
      if (level === from && wet === water) {
        counts.matched++;
        continue;
      }
      const owner = ownerAt(before, x, z);
      if (owner) {
        conflicts.push({ x, z, message: '与组件「' + owner.name + '」重叠，请避开或先拆开组件。' });
        continue;
      }
      // Write an explicit flat override when a river or a peak is removed.
      // The same river operation as a canvas stroke protects paved underlays.
      editCell(
        plan,
        before,
        i,
        { mode: 'mountain', absolute: true, height: level },
        shapes,
        original,
      );
      editCell(
        plan,
        before,
        i,
        { mode: 'river', action: water ? 'paint' : 'clear' },
        shapes,
        original,
      );
      const reason = cellLock(board.stack, before, plan, i);
      if (reason) conflicts.push({ x, z, message: reason });
      const kind = water ? 'water' : level ? 'mountain' : 'flat';
      counts[kind]++;
      changes.push({ x, z, kind, from: surface(from, wet), to: surface(level, water) });
    }
  if (changes.length) {
    // Compare by the same key and severity as normal edits, including
    // supports, clipped banks and structure footprints outside the crop.
    const existing = new Map(
      inspectPlan(island, before, original).map((issue) => [issue.key, issue.severity]),
    );
    for (const issue of inspectPlan(island, plan, original)) {
      if (issue.severity > (existing.get(issue.key) ?? 0)) conflicts.push(issue);
    }
  }
  return { counts, plan, changes, skipped, conflicts, box, origin: design.origin };
}

// Build a completely detached sheet. Exercise the real project codec and
// byte limit *before* exposing the new sheet, including for browser drafts.
export function preparePetitBoard(context, design, box) {
  const { project, reference, board } = context;
  if (project.boards.length >= maxBoards) throw Error('每个项目最多 ' + maxBoards + ' 张蓝图。');
  if (project.boards[project.active] !== board) throw Error('当前蓝图已变更，请重新选择文件。');
  const { plan, changes, conflicts, origin } = previewPetitImport(context, design, box);
  if (conflicts.length) throw Error(describe(conflicts[0]));
  if (!changes.length) throw Error('所选范围没有可以导入的地形差异。');
  const stack = appendStep(
    structuredClone(board.stack),
    board.plan,
    plan,
    'terrainImport',
    '导入谷地工坊 · ' + origin.name,
  );
  stack.steps.at(-1).origin = { ...origin };
  const name = uniqueName(origin.name, project.boards);
  const next = {
    id: nextBoardId(project.boards),
    name,
    ...(board.guide ? { guide: board.guide } : {}),
    plan,
    stack,
  };
  const copy = {
    ...project,
    lots: context.island.lots,
    settings: { ...project.settings, original: context.original },
    boards: [...project.boards, next],
    active: project.boards.length,
  };
  return readProject(writeProject(copy), reference.shapes).boards.at(-1);
}
