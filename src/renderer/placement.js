import {
  itemPointer,
  itemAnchor,
  itemCell,
  positioned,
  shiftedBounds,
  FLOOR_OFFSET,
} from '../core/grid.js';
import { definitions, dimensions, covers, intersects, itemSize } from '../core/construction.js';
import { attachTabletop } from './items/tabletop.js';
import {
  canDecorate,
  tableSurface,
  topCandidate,
  topProblem,
  fitTop,
} from '../core/habitats/surface.js';
import { destinationIssue, pickupIssue } from '../core/furniture.js';
import { lockAt } from '../core/layers.js';
import { markerModel, markerConversion, clearMarkers } from '../core/structure-markers.js';
import { facilityKind } from '../core/item-data.js';
import {
  isStructure,
  structureName,
  structureStyles,
  bridgeLength,
  fitBridge,
  measuredWidth,
  plazaLanding,
  styleName,
  suggestedStyle,
  structureCenter,
  structureAnchor,
} from '../core/structures.js';
import { itemProblem, structureSupport } from '../core/rules.js';
import { changeProblem, projectLoads } from '../core/loads.js';
import { placementHint } from './ui/tools.js';

export function handlingItems(state) {
  return (
    !state.draft &&
    !state.review &&
    !state.selecting &&
    (state.mode === 'items' || state.action === 'move') &&
    (state.in3D ? !state.orbit : state.tool === 0)
  );
}

// Use the same tool label and next action in both views, including the
// transition back to selection after placing one item.
export function itemTool({ batch, placement, action }) {
  if (batch?.preview) {
    const p = batch.preview;
    return [
      p.operation === 'copy' ? '复制家具' : p.turn ? '旋转家具' : '移动家具',
      batch.gesture?.kind === 'move'
        ? '松开放置'
        : p.follow
          ? '单击放置　Esc 取消'
          : '回车确认　Esc 取消',
    ];
  }
  if (batch) return ['框选家具', '拖动框选　Shift 增减选择'];
  if (isStructure(placement?.item))
    return [(placement.index < 0 ? '放置' : '调整') + structureName(placement.item), placementHint];
  if (placement)
    return [
      placement.replacing ? '替换物品' : placement.index < 0 ? '放置物品' : '移动物品',
      placementHint,
    ];
  return action === 'move'
    ? ['移动物品', '拖动物品　按半格吸附']
    : ['选择物品', '拖动物品　空白处框选'];
}

export function attachPlacement(editor) {
  const { state, map, $, snapshot, commit, refresh, flash } = editor;
  const tabletop = attachTabletop(editor);
  const active = () => handlingItems(state);
  const at = (p) => (p ? map.sheet().items.findIndex((item) => covers(item, p)) : -1);
  const listFor = (item, plan = map.sheet()) => (isStructure(item) ? plan.structures : plan.items);
  function structureAt(p) {
    if (!p) return -1;
    const structures = map.sheet().structures;
    return state.in3D ? structures.indexOf(p.structure) : structures.findIndex((s) => covers(s, p));
  }
  function paint() {
    refresh();
    if (state.in3D) state.preview?.redraw();
  }
  function reset(keepSelection = false) {
    state.placement = null;
    if (!keepSelection) editor.multi?.reset();
  }
  function cancel() {
    reset();
    editor.tools();
    paint();
  }
  function showSelection() {
    editor.inspector?.activate('edit', true);
    editor.tools();
    paint();
  }
  function choose(id, turn = 0) {
    const spec = definitions.get(id);
    if (!spec) return;
    const kind = facilityKind(spec);
    if (kind) return chooseStructure(kind, suggestedStyle(spec), turn, spec);
    if (spec.restriction) return flash(spec.restriction);
    const item = { id, w: spec.w, d: spec.d, turn };
    if (id === 'custom') {
      item.name = $('itemName').value.trim().slice(0, 20) || spec.name;
      item.w = +$('itemW').value;
      item.d = +$('itemD').value;
      if (![item.w, item.d].every(itemSize)) {
        flash('宽和深可填 0.5 到 32，每次增加半格');
        return;
      }
    }
    start(item);
  }
  function convert(kind, p) {
    if (!active()) return;
    const item = markerModel(editor.island, map.sheet(), $('original').checked, p, kind);
    if (!item) return flash('未找到可转换的桥坡标记');
    editor.multi?.reset();
    const draft = (state.placement = {
      index: -1,
      item,
      dx: 0,
      dz: 0,
      pinned: true,
      pressed: false,
      marker: { x: p.x, z: p.z },
      point: structureCenter(item),
    });
    draft.problem = reason(item, -1);
    showSelection();
  }
  function chooseStructure(kind, style, turn = 0, spec) {
    if (!spec && state.placement?.item.kind === kind) return resizeStructure({ style });
    const bridge = kind === 'bridge';
    const w = measuredWidth(style) ?? (spec && Math.min(spec.w, spec.d) <= 1 ? 1 : 2);
    const d = bridge ? bridgeLength(spec && style !== 'log' ? Math.max(spec.w, spec.d) : 4) : 3;
    start({ kind, style, w, d, turn, ...(spec && { id: spec.id }) });
  }
  function start(source) {
    const { id, name, w, d, turn, top } = source;
    editor.multi?.reset();
    const item = isStructure(source)
      ? { kind: source.kind, style: source.style, w, d, turn, ...(id && { id }) }
      : { id, w, d, turn };
    if (name) item.name = name;
    if (top) item.top = structuredClone(top);
    state.placement = { index: -1, item, dx: 0, dz: 0, pressed: false };
    if (item.kind === 'bridge') {
      state.placement.autoLength = true;
      // A copy or catalogue selection already has a chosen deck width.
      state.placement.autoWidth = !id && !positioned(source);
    }
    state.tool = 0;
    $('drawer').classList.remove('open');
    showSelection();
  }
  function supportProblem(item, allowed) {
    return itemProblem(editor.island, map.sheet(), $('original').checked, item, allowed);
  }
  function reviewItems() {
    // A smaller drawing scope should not flag valid items on the rest of the island.
    const issues = [];
    for (const item of map.sheet().items) {
      const problem = supportProblem(item);
      if (problem) issues.push({ item, problem });
    }
    for (const item of map.sheet().structures) {
      const problem = structureSupport(editor.island, map.sheet(), $('original').checked, item);
      if (problem) issues.push({ item, problem });
    }
    return issues;
  }
  function reason(item, ignore) {
    if (!positioned(item)) return '先在岛上选个位置';
    const [w, d] = dimensions(item);
    const problem = destinationIssue(
      editor.island,
      state.board,
      item,
      $('original').checked,
      plazaLanding(item, editor.island.lots)
        ? (x, z) => map.inside(x, z, $('limit').checked ? state.range : 3)
        : map.writable,
      ignore,
    );
    if (problem) return problem;
    if (
      !isStructure(item) &&
      map.sheet().items.some((other, i) => i !== ignore && intersects(other, item.x, item.z, w, d))
    )
      return '这里与其他物品重叠';
    const draft = state.placement;
    if (draft?.marker && item === draft.item) {
      const conversion = markerConversion(state.board, draft.marker, item, map.writable);
      if (conversion.problem) return conversion.problem;
    }
    const source = listFor(item)[ignore];
    return changeProblem(projectLoads(editor.loads.current(), source ? [source] : [], [item]));
  }
  // Edit a committed host in place. Never adopt the temporary position of
  // a picked-up table just because the pointer crossed the map to its panel.
  function editTable(index, pending) {
    const board = state.board,
      draft = state.placement;
    const source = board.plan.items[index];
    if (
      !source ||
      !tableSurface(definitions.get(source.id)) ||
      state.review ||
      state.draft ||
      state.selecting ||
      draft?.pressed
    )
      return;
    const moving = pending && draft.index >= 0 ? board.plan.items[draft.index] : null;
    const blocked = () =>
      pickupProblem(source) || reason(source, index) || (moving && pickupProblem(moving));
    const issue = blocked();
    if (issue) return flash(issue);
    // Drop the ground ghost before opening. The original stays on the island
    // until the specific transferred object survives an explicit save.
    if (draft && draft.index >= 0) cancel();
    const placement = state.placement;
    const forecast = (top, transferred) =>
      projectLoads(editor.loads.current(), moving && transferred ? [source, moving] : [source], [
        { ...source, top },
      ]);
    tabletop(
      source,
      (top, transferred) => {
        if (
          board !== state.board ||
          board.plan.items[index] !== source ||
          state.placement !== placement ||
          (moving && board.plan.items[draft.index] !== moving)
        )
          return '蓝图已变化，请重新打开台面';
        const next = { ...source };
        if (top.length) next.top = structuredClone(top);
        else delete next.top;
        const problem =
          blocked() || topProblem(next, definitions) || changeProblem(forecast(top, transferred));
        if (problem) return problem;
        if (!transferred && JSON.stringify(next.top) === JSON.stringify(source.top)) return;
        const before = snapshot();
        board.plan.items[index] = next;
        if (moving && transferred) board.plan.items.splice(draft.index, 1);
        const name = definitions.get(next.id).name;
        if (!commit(before, 'item', '布置台面 · ' + name))
          return '无法保存台面，请检查图层锁定和编辑范围';
        const [w, d] = dimensions(next);
        state.history.recent = shiftedBounds(
          [next.x, next.x + w - 1, next.z, next.z + d - 1],
          FLOOR_OFFSET,
        );
        reset();
        editor.tools();
        if (state.in3D) state.preview.sync(false);
        flash('已保存「' + name + '」的台面布置');
      },
      { pending, moving: !!moving, forecast },
    );
  }
  function editDraft() {
    const draft = state.placement;
    if (!active() || !draft || draft.pressed || isStructure(draft.item)) return;
    if (draft.index >= 0 && !draft.replacing) return editTable(draft.index);
    const board = state.board;
    const lock = lockAt(board.stack);
    if (lock) return flash(lock);
    tabletop(
      draft.item,
      (top) => {
        if (board !== state.board || draft !== state.placement) return '预览已变化，请重新选择家具';
        if (top.length) draft.item.top = structuredClone(top);
        else delete draft.item.top;
        if (positioned(draft.item)) draft.problem = reason(draft.item, draft.index);
        editor.tools();
        paint();
      },
      { preview: true },
    );
  }
  function holdingDecoration() {
    const draft = state.placement;
    return (
      !!draft &&
      !isStructure(draft.item) &&
      !draft.replacing &&
      !draft.item.top &&
      canDecorate(definitions.get(draft.item.id))
    );
  }
  function tableAt(p) {
    if (!holdingDecoration()) return;
    const i = p.itemIndex ?? at(p);
    if (i !== state.placement.index && tableSurface(definitions.get(map.sheet().items[i]?.id)))
      return i;
  }
  // Opening a picker can move the pointer far from a picked object. Start
  // from its committed centre and keep the replacement stationary until a click.
  function replace(id, turn, contents) {
    if (isStructure(state.placement?.item)) return;
    const index = state.placement?.index;
    const previous = map.sheet().items[index];
    const spec = definitions.get(id);
    if (!active() || !previous || previous.groupId || !spec?.entityId) return;
    if (spec.restriction) return flash(spec.restriction);
    const item = { id, w: spec.w, d: spec.d, turn: turn ?? previous.turn };
    const [w, d] = dimensions(item);
    const top = (contents ?? previous).top;
    if (top) {
      item.top = structuredClone(top);
      if (!fitTop(item, definitions))
        return flash('无法自动安放全部摆件，请换一件家具或先调整台面');
    }
    const [a, b] = dimensions(previous);
    const dx = (w - 1) / 2,
      dz = (d - 1) / 2;
    Object.assign(item, itemAnchor(previous, (w - a) / 2, (d - b) / 2));
    state.placement = {
      index,
      item,
      dx,
      dz,
      pressed: false,
      replacing: true,
      problem: reason(item, index),
    };
    showSelection();
  }
  function snap(draft, p) {
    if (isStructure(draft.item)) {
      if (draft.item.kind === 'bridge' && (draft.autoLength || draft.autoWidth)) {
        const plan = map.sheet(),
          ref = $('original').checked;
        // Picking a damaged bridge must not repair it behind the user's back.
        if (draft.picked) {
          const source = plan.structures[draft.index];
          const center = structureCenter(source);
          const target = itemAnchor(p, draft.dx, draft.dz);
          if (target.x === center.x && target.z === center.z && draft.item.turn === source.turn) {
            Object.assign(draft.item, source);
            return;
          }
        }
        const fit = fitBridge(
          draft.item,
          p,
          draft,
          (s) => !structureSupport(editor.island, plan, ref, s),
        );
        Object.assign(draft.item, fit);
        return;
      }
      Object.assign(draft.item, structureAnchor(draft.item, p, draft.dx, draft.dz));
      return;
    }
    const anchor = itemAnchor(p, draft.dx, draft.dz);
    if (draft.index < 0 && p.world) {
      const [w, d] = dimensions(draft.item);
      const half = itemCell(p.world);
      if (w < 1) anchor.x = half.x;
      if (d < 1) anchor.z = half.z;
    }
    Object.assign(draft.item, anchor);
  }
  function terrainChanged() {
    const draft = state.placement;
    if (!draft?.point || !isStructure(draft.item)) return;
    if (!draft.pinned) snap(draft, draft.point);
    draft.problem = reason(draft.item, draft.index);
  }
  function hover(p) {
    const draft = state.placement;
    if (!draft || !active() || !p || ((draft.replacing || draft.pinned) && !draft.pressed)) return;
    draft.point = p;
    snap(draft, p);
    const table = tableAt(p);
    const host = map.sheet().items[table];
    if (table !== draft.table) {
      draft.table = table;
      draft.tableHint = !host
        ? ''
        : topCandidate(host, definitions, definitions.get(draft.item.id), 0)
          ? '单击或按 F 进入台面'
          : '空位不足，单击调整台面';
    }
    draft.problem = host
      ? pickupProblem(host) || reason(host, table)
      : reason(draft.item, draft.index);
    if (isStructure(draft.item)) editor.construction.renderStructureGuide(draft);
    $('itemMessage').textContent = draft.problem || draft.tableHint || '';
    $('itemMessage').classList.toggle('error', !!draft.problem);
    paint();
  }
  function pickupProblem(item) {
    return pickupIssue(editor.island, state.board, item);
  }
  function pick(index, p, pinned = false, crossing = false) {
    const source = (crossing ? map.sheet().structures : map.sheet().items)[index];
    if (!active() || state.placement || !source) return;
    if (source.groupId) {
      editor.multi.select(index);
      return;
    }
    editor.multi?.reset();
    const problem = pickupProblem(source);
    if (problem) return flash(problem);
    const item = { ...source };
    const { x, z } = itemPointer(p);
    const center = crossing ? structureCenter(item) : item;
    state.placement = { index, item, dx: x - center.x, dz: z - center.z, pinned, pressed: false };
    if (crossing) {
      if (item.kind === 'bridge') state.placement.autoLength = true;
      state.placement.point = p;
      state.placement.problem = reason(item, index);
    }
    showSelection();
    return state.placement;
  }
  function begin(p) {
    if (!active() || !p) return;
    let draft = state.placement;
    const crossing = !draft && p.itemIndex === undefined ? structureAt(p) : -1;
    const index = crossing >= 0 ? crossing : (p.itemIndex ?? at(p));
    if (index >= 0 && !draft) {
      draft = pick(index, p, false, crossing >= 0);
      if (!draft) return;
      draft.picked = true;
    }
    if (!draft) {
      flash(state.mode === 'items' ? '先从物品库选择物品' : '选择要移动的物品');
      return;
    }
    draft.pressed = true;
    draft.start = p;
    hover(p);
  }
  function finish(remove = false) {
    const draft = state.placement;
    if (!draft || !active()) return;
    const { item, index } = draft;
    draft.pressed = false;
    if (remove && (index === -1 || draft.replacing)) {
      cancel();
      return;
    }
    if (!remove && draft.table !== undefined) return editTable(draft.table, item);
    if (!remove) {
      const message = reason(item, index);
      if (message) {
        flash(message);
        return;
      }
    }
    const list = listFor(item);
    const crossing = isStructure(item);
    if (index >= 0) {
      const msg = pickupProblem(list[index]);
      if (msg) return flash(msg);
    }
    const before = snapshot();
    if (draft.marker) {
      const conversion = markerConversion(state.board, draft.marker, item, map.writable);
      if (conversion.problem) return flash(conversion.problem);
      clearMarkers(map.sheet(), conversion.indices);
    }
    if (remove) list.splice(index, 1);
    else if (index < 0) list.push({ ...item });
    else {
      const old = list[index];
      if (
        old.id === item.id &&
        old.style === item.style &&
        old.w === item.w &&
        old.d === item.d &&
        old.x === item.x &&
        old.z === item.z &&
        old.turn === item.turn &&
        JSON.stringify(old.top) === JSON.stringify(item.top)
      ) {
        cancel();
        return;
      }
      list[index] = { ...item };
    }
    const at = remove ? listFor(item, before)[index] : item;
    const [w, d] = dimensions(at);
    state.history.recent = shiftedBounds([at.x, at.x + w - 1, at.z, at.z + d - 1], FLOOR_OFFSET);
    reset();
    const old = listFor(item, before)[index];
    const restyled = crossing && !remove && old && old.style !== item.style;
    const label = restyled
      ? styleName(item)
      : crossing
        ? structureName(item)
        : item.name || definitions.get(item.id).name;
    const operation = draft.marker
      ? '转换为'
      : remove
        ? '收回'
        : !old
          ? '放置'
          : restyled
            ? '款式改为'
            : old.id !== item.id
              ? '替换为'
              : crossing && (old.w !== item.w || old.d !== item.d)
                ? '调整'
                : crossing && old.turn !== item.turn
                  ? '旋转'
                  : old.x === item.x && old.z === item.z
                    ? old.turn === item.turn
                      ? '布置台面 · '
                      : '旋转'
                    : '移动';
    if (!commit(before, crossing ? 'structure' : 'item', operation + label)) return;
    editor.tools();
    if (state.in3D) state.preview.sync(false);
    flash('已' + operation + '「' + label + '」');
  }
  function end(p) {
    const draft = state.placement;
    if (!draft?.pressed) return;
    if (p) hover(p);
    draft.pressed = false;
    if (!p) return;
    const source = draft.picked && listFor(draft.item)[draft.index];
    if (
      source &&
      draft.item.x === source.x &&
      draft.item.z === source.z &&
      draft.item.d === source.d &&
      draft.item.w === source.w
    ) {
      draft.picked = false;
      if (isStructure(draft.item)) draft.pinned = true;
      return;
    }
    draft.picked = false;
    finish();
  }
  function resizeStructure(patch) {
    const draft = state.placement;
    if (!draft || !isStructure(draft.item)) return;
    const { item } = draft;
    if ('style' in patch && !Object.hasOwn(structureStyles[item.kind], patch.style)) return;
    // Always snap from the original pointer, including pinned context-menu
    // adjustments. A rounded half-tile on one turn must not affect the next.
    Object.assign(item, patch);
    item.w = measuredWidth(item.style) ?? item.w;
    if (!item.id) delete item.id;
    if (draft.point) {
      snap(draft, draft.point);
      draft.problem = reason(item, draft.index);
    }
    editor.tools();
    paint();
  }
  function rotate() {
    const draft = state.placement;
    if (!draft) return;
    const { item } = draft;
    if (isStructure(item)) return resizeStructure({ turn: (item.turn + 1) % 4 });
    if (draft.replacing && !draft.pressed) return replace(item.id, (item.turn + 1) % 4, item);
    item.turn = (item.turn + 1) % 4;
    if (draft.index < 0 && draft.point) snap(draft, draft.point);
    if (draft.table !== undefined) return hover(draft.point);
    draft.problem = positioned(item) ? reason(item, draft.index) : '';
    editor.construction.render();
    paint();
  }
  function keydown(e) {
    if (!active() || !state.placement || e.metaKey || e.ctrlKey || e.altKey || e.isComposing)
      return false;
    const key = e.key.toLowerCase();
    const fn = {
      e: rotate,
      r: () => finish(true),
      f: () => finish(),
      enter: () => finish(),
      escape: cancel,
      backspace: () => finish(true),
      delete: () => finish(true),
    }[key];
    if (!fn) return false;
    e.preventDefault();
    if (!e.repeat) fn();
    return true;
  }
  $('structureModel').onchange = () => resizeStructure({ id: $('structureModel').value });
  $('structureStyle').onchange = () => resizeStructure({ style: $('structureStyle').value });
  $('structureWidth').onchange = () => {
    const draft = state.placement;
    if (!isStructure(draft?.item)) return;
    const value = $('structureWidth').value;
    draft.autoWidth = draft.item.kind === 'bridge' && value === 'auto';
    resizeStructure({ w: value === '1' ? 1 : 2 });
  };
  $('structureLength').onchange = () => {
    const draft = state.placement;
    if (draft?.item.kind !== 'bridge') return;
    const value = $('structureLength').value;
    draft.autoLength = value === 'auto';
    resizeStructure(draft.autoLength ? {} : { d: bridgeLength(+value) });
  };
  $('editTable').onclick = editDraft;
  $('turnItem').onclick = rotate;
  $('placeItem').onclick = () => finish();
  $('collectItem').onclick = () => finish(true);
  $('cancelItem').onclick = cancel;
  $('customItem').onclick = () => choose('custom');
  return {
    active,
    reset,
    cancel,
    choose,
    chooseStructure,
    structureAt,
    convert,
    copy: start,
    pick,
    pickupProblem,
    editTable,
    holdingDecoration,
    replace,
    begin,
    end,
    hover,
    terrainChanged,
    at,
    rotate,
    finish,
    keydown,
    reviewItems,
  };
}
