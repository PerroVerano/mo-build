import { definitions } from '../../core/construction.js';
import { cellAt, FLOOR_OFFSET, halfStep, shiftedBounds } from '../../core/grid.js';
import { ownerAt } from '../../core/components.js';
import { selectionLoad } from '../../core/loads.js';
import { expandGroups, toggleGroups } from '../../core/item-groups.js';
import { editFurniture, furnitureBounds, inComponent } from '../../core/furniture.js';
import { itemIcon } from '../item-model.js';

const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
const operations = {
  move: '移动',
  copy: '复制',
  group: '编组',
  ungroup: '取消编组',
  delete: '删除',
};
const snap = (n) => Math.round(n * 2) / 2;
const bounds = ([a, b], [x, y]) => [Math.min(a, x), Math.min(b, y), Math.max(a, x), Math.max(b, y)];
const modifier = (e) => e.shiftKey || e.ctrlKey || e.metaKey;

// The rectangle is a screen-space gesture in either view. All committed
// changes are in floor coordinates and use the same checks as a single item.
export function attachMulti(editor) {
  const { $, state, document, island, placement, map, flash } = editor;
  const members = () => [...state.batch.selection].map((i) => state.batch.source[i]);
  const current = () => state.batch && state.batch.source === state.board.plan.items;
  const paint = () => {
    editor.refresh();
    if (state.in3D) state.preview?.redraw();
  };
  function reset() {
    if (!state.batch) return;
    state.batch = null;
    render();
  }
  function session(selection = new Set()) {
    if (state.selectedPart) editor.partUI?.clear();
    state.batch = { source: state.board.plan.items, selection };
    state.layerHighlight = state.inspection = state.forecastIssue = null;
    $('msg').hidden = true;
    return state.batch;
  }
  function start() {
    if (editor.projects.blocked()) return;
    editor.construction.chooseMode('items');
    session();
    $('drawer').classList.remove('open');
    render();
    $('stage').focus?.({ preventScroll: true });
  }
  function select(index) {
    if (!current()) start();
    if (!current()) return;
    const batch = state.batch;
    if (!batch.source[index] || inComponent(state.board.plan, batch.source[index])) return;
    batch.selection = expandGroups(batch.source, [index]);
    batch.preview = null;
    render();
  }
  function renderMembers(items) {
    const rows = new Map();
    for (const item of items) {
      const name = item.name || definitions.get(item.id).name;
      if (!rows.has(name)) rows.set(name, { item, count: 0 });
      rows.get(name).count++;
    }
    const list = $('batchMembers');
    list.replaceChildren();
    for (const [name, { item, count }] of rows) {
      const row = document.createElement('div');
      row.innerHTML = itemIcon(definitions.get(item.id));
      const label = document.createElement('span');
      label.textContent = label.title = name;
      const amount = document.createElement('small');
      amount.textContent = '× ' + count;
      row.append(label, amount);
      list.append(row);
    }
  }
  function render() {
    const b = state.batch;
    const size = b?.selection.size || 0;
    const preview = b?.preview;
    $('batchToolbar').hidden = !b;
    $('batchInfo').hidden = !size;
    document.body.classList.toggle('multiselect', !!b);
    document.body.classList.toggle('moving-items', !!preview);
    for (const id of ['multiTool', 'boxItems']) {
      $(id).setAttribute('aria-pressed', String(!!b));
      $(id).classList.toggle('on', !!b);
    }
    if (b) {
      const items = members();
      const grouped = items.filter((item) => item.groupId);
      const n = new Set(grouped.map((item) => item.groupId)).size;
      const oneGroup = n === 1 && grouped.length === size;
      const summary = (oneGroup ? '家具组 · ' : '已选 ') + size + ' 件';
      $('batchTitle').textContent = preview
        ? (preview.operation === 'copy' ? '复制' : preview.turn ? '旋转' : '移动') +
          ' ' +
          size +
          ' 件'
        : size
          ? summary
          : '框选家具';
      $('batchActions').hidden = !size;
      $('batchMove').hidden = $('batchCopy').hidden = $('batchDelete').hidden = !!preview;
      $('batchGroup').hidden = !!preview || size < 2 || oneGroup;
      $('batchUngroup').hidden = !!preview || !n;
      $('batchApply').hidden = !preview;
      $('batchApply').disabled = !!preview?.problem;
      const msg =
        preview?.problem ||
        (preview
          ? b.gesture?.kind === 'move'
            ? '松开鼠标放置'
            : preview.follow
              ? '单击放置 · E 旋转 · Esc 取消'
              : '方向键微调 · Enter 确认 · Esc 取消'
          : !size
            ? '拖出选框或点选家具，按住 Shift 增减选择'
            : b.gesture?.kind === 'box'
              ? '松开鼠标完成框选'
              : '');
      $('batchNote').textContent = msg;
      $('batchNote').classList.toggle('error', !!preview?.problem);
      if (size) {
        const box = furnitureBounds(preview?.items || items);
        $('batchStats').textContent = oneGroup
          ? '已编组 · ' + size + ' 件'
          : summary + (n ? ' · ' + n + ' 组' : '');
        $('batchSize').textContent = box.w + ' × ' + box.d + ' 格';
        $('batchLoad').textContent = selectionLoad(items);
        $('batchX').value = box.x;
        $('batchZ').value = box.z;
        $('batchHelp').textContent = preview
          ? '坐标为选区左下角。方向键每次移动半格。'
          : '拖动选中的家具即可移动。按住 Shift 点选或框选可增减选择。';
        if (b.list !== b.selection) {
          b.list = b.selection;
          renderMembers(items);
        }
      }
    }
    paint();
  }
  function trial(operation, opts = {}) {
    if (!current()) {
      reset();
      flash('蓝图已变化，请重新选择家具');
      return;
    }
    try {
      return editFurniture(island, state.board, state.batch.selection, operation, {
        ...opts,
        loads: opts.previewOnly ? editor.loads.current() : undefined,
        ref: $('original').checked,
        allowed: map.writable,
      });
    } catch (e) {
      flash(e.message);
    }
  }
  function preview(operation, dx, dz, turn, follow = false) {
    const result = trial(operation, { dx, dz, turn, previewOnly: true });
    if (!result) return;
    state.batch.preview = {
      operation,
      dx,
      dz,
      turn,
      follow,
      items: result.preview,
      changes: result.changes,
      problem: result.problem,
    };
    render();
  }
  function apply(operation) {
    const b = state.batch;
    if (!b || b.gesture || !b.selection.size) return;
    const draft = b.preview;
    operation ??= draft?.operation;
    if (!operation || (draft && operation !== draft.operation)) return;
    const result = trial(operation, draft);
    if (!result) return;
    if (result.problem) {
      if (draft) draft.problem = result.problem;
      render();
      return;
    }
    const before = editor.snapshot();
    const count = b.selection.size;
    const box = furnitureBounds(result.preview || members());
    const title =
      (operation === 'move' && draft?.turn ? '旋转' : operations[operation]) +
      '家具 · ' +
      count +
      ' 件';
    state.board.plan.items = result.items;
    if (!editor.commit(before, 'item', title)) {
      // The undo stack ignores a zero-distance move or a full revolution.
      if (state.board.plan.items === result.items) state.board.plan.items = b.source;
      else reset();
      b.preview = null;
      render();
      return;
    }
    state.history.recent = shiftedBounds(
      [box.x, box.x + box.w - 1, box.z, box.z + box.d - 1],
      FLOOR_OFFSET,
    );
    if (result.selection.size) session(result.selection);
    else reset();
    editor.tools();
    if (state.in3D) state.preview.sync(false);
    render();
    if (operation === 'delete') flash('已删除 ' + count + ' 件家具，可撤销');
    else if (operation === 'group' || operation === 'ungroup')
      flash('已' + operations[operation] + ' · ' + count + ' 件家具');
  }
  function move(copy = false) {
    if (!current() || state.batch.preview || !state.batch.selection.size) return;
    const box = furnitureBounds(members());
    preview(copy ? 'copy' : 'move', copy ? box.w + 0.5 : 0, 0, 0, true);
  }
  function rotate() {
    if (!current() || !state.batch.selection.size) return;
    const d = state.batch.preview;
    preview(d?.operation || 'move', d?.dx || 0, d?.dz || 0, ((d?.turn || 0) + 1) % 4, !!d?.follow);
  }
  function nudge(x, z) {
    const d = state.batch.preview;
    preview(d?.operation || 'move', (d?.dx || 0) + x, (d?.dz || 0) + z, d?.turn || 0);
    if (!d && state.batch?.preview) {
      const why = state.batch.preview.problem;
      if (!why) return apply();
      state.batch.preview = null;
      render();
      flash(why);
    }
  }
  function position() {
    if (!current() || !state.batch.selection.size) return;
    const x = $('batchX').valueAsNumber,
      z = $('batchZ').valueAsNumber;
    if (!halfStep(x) || !halfStep(z) || x < 320.5 || x > 514 || z < 132.5 || z > 311)
      return flash('请输入地图范围内的半格或整格坐标');
    const d = state.batch.preview;
    const box = furnitureBounds(d?.items || members());
    preview(
      d?.operation || 'move',
      (d?.dx || 0) + x - box.x,
      (d?.dz || 0) + z - box.z,
      d?.turn || 0,
    );
    $('stage').focus?.({ preventScroll: true });
  }
  // Leave ordinary single clicks and component picking with their existing tools.
  function begin(e, pt, i, screen) {
    if (!placement.active() || state.placement) return false;
    const extend = modifier(e);
    const item = state.board.plan.items[i];
    const protectedItem = item && inComponent(state.board.plan, item);
    if (!state.batch && !extend) {
      if (item && (!item.groupId || protectedItem)) return false;
      if (!item && state.board.plan.instances.length) {
        const world = screen.world(pt);
        if (world) {
          const p = cellAt(...world);
          if (ownerAt(state.board.plan, p.x, p.z)) return false;
        }
      }
    }
    const startedHere = !state.batch;
    const b = state.batch || session();
    const original = b.selection;
    const drag = { origin: pt, screen, original, extend, previous: b.preview, startedHere };
    if (b.preview) drag.kind = 'drop';
    else if (item && !protectedItem && !extend) {
      if (!original.has(i)) b.selection = expandGroups(b.source, [i]);
      drag.kind = 'move';
      drag.index = i;
    } else {
      drag.kind = 'box';
      drag.index = item && !protectedItem ? i : -1;
      if (!extend) b.selection = new Set();
    }
    b.gesture = drag;
    render();
    return true;
  }
  function aim(pt, screen) {
    const d = state.batch?.preview;
    if (!d?.follow) return;
    const world = screen.world(pt);
    if (!world) return false;
    const [x, z] = world;
    const box = furnitureBounds(d.items);
    const dx = snap(x - FLOOR_OFFSET - box.x - box.w / 2 + d.dx);
    const dz = snap(z + FLOOR_OFFSET - box.z - box.d / 2 + d.dz);
    if (dx !== d.dx || dz !== d.dz) preview(d.operation, dx, dz, d.turn, true);
  }
  function dragTo(pt) {
    const b = state.batch;
    const g = b?.gesture;
    if (!g) return;
    const { origin, screen, previous } = g;
    if (g.kind === 'drop' && previous.follow) return aim(pt, screen);
    if (!g.dragged && Math.hypot(pt[0] - origin[0], pt[1] - origin[1]) < 4) return;
    g.dragged = true;
    if (g.kind === 'box') {
      // Compute projected bounds once per gesture, independent of pointer rate.
      if (!g.extents)
        g.extents = b.source.map((item) =>
          inComponent(state.board.plan, item) ? null : screen.extent(item),
        );
      const [l, t, r, u] = (b.marquee = bounds(origin, pt));
      const hit = [];
      g.extents.forEach((a, i) => {
        if (a && a[0] < r && a[2] > l && a[1] < u && a[3] > t) hit.push(i);
      });
      const selected = toggleGroups(b.source, g.original, hit, g.extend);
      if (selected.size !== b.selection.size || [...selected].some((i) => !b.selection.has(i)))
        b.selection = selected;
      render();
      return;
    }
    const item = b.source[g.index];
    const to = screen.plane(pt, item),
      from = screen.plane(origin, item);
    if (!to || !from) return false;
    const [x, z] = to,
      [a, c] = from;
    const dx = snap(x - a) + (previous?.dx || 0),
      dz = snap(z - c) + (previous?.dz || 0);
    if (b.preview && b.preview.dx === dx && b.preview.dz === dz) return;
    preview(previous?.operation || 'move', dx, dz, previous?.turn || 0);
  }
  function end(pt) {
    const b = state.batch,
      g = b?.gesture;
    if (!g) return;
    // Releasing above the 3D horizon must not commit the last valid preview.
    if (dragTo(pt) === false) return cancelGesture();
    b.gesture = b.marquee = null;
    if (g.kind === 'box') {
      if (!g.dragged) {
        if (g.index >= 0) b.selection = toggleGroups(b.source, g.original, [g.index], g.extend);
        else if (!g.extend) return reset();
      }
      if (g.dragged && !b.selection.size && !g.extend)
        flash('没有选到独立家具，组件内的物品需先拆开');
    } else if (g.kind === 'move' && !g.dragged) {
      b.selection = expandGroups(b.source, [g.index]);
    } else if (b.preview) {
      if (!b.preview.problem) return apply();
      if (g.kind === 'move') {
        flash(b.preview.problem + '，已保留原位');
        b.preview = null;
      }
    }
    render();
  }
  function cancelGesture() {
    const b = state.batch;
    const g = b?.gesture;
    if (!g) return;
    if (g.startedHere) return reset();
    b.selection = g.original;
    b.preview = g.previous;
    b.gesture = b.marquee = null;
    render();
  }
  function cancel() {
    const b = state.batch;
    if (!b) return;
    if (b.gesture) return cancelGesture();
    if (!b.preview) return reset();
    b.preview = null;
    render();
  }
  function keydown(e) {
    if (
      e.altKey ||
      e.isComposing ||
      state.review ||
      state.draft ||
      state.selecting ||
      e.target?.closest?.('input,select,textarea,[contenteditable],#layerPanel,#layerTree')
    )
      return false;
    const key = e.key.toLowerCase(),
      mod = e.ctrlKey || e.metaKey;
    const b = state.batch;
    if (b?.gesture) {
      if (key === 'escape') cancelGesture();
      return true;
    }
    if (!mod && !e.shiftKey && key === 'v') {
      if (!e.repeat) $('multiTool').onclick();
      return true;
    }
    if (
      mod &&
      key === 'a' &&
      placement.active() &&
      !state.placement &&
      !b?.preview &&
      !e.target?.closest?.('#projectDock')
    ) {
      const indices = new Set();
      state.board.plan.items.forEach((item, i) => {
        if (!inComponent(state.board.plan, item)) indices.add(i);
      });
      session(indices);
      render();
      return true;
    }
    if (!b) return false;
    if (key === 'escape') {
      if (!e.repeat) cancel();
      return true;
    }
    if (!b.selection.size) return false;
    if (!mod && Object.hasOwn(arrows, e.key)) {
      const [x, z] = arrows[e.key];
      const step = e.shiftKey ? 1 : 0.5;
      nudge(x * step, z * step);
      return true;
    }
    if (mod && (key === 'd' || key === 'g')) {
      if (!e.repeat && !b.preview) {
        const id = key === 'd' ? 'batchCopy' : e.shiftKey ? 'batchUngroup' : 'batchGroup';
        if (!$(id).hidden) $(id).onclick();
      }
      return true;
    }
    if (mod) return false;
    const actions = {
      m: () => move(),
      e: rotate,
      f: () => apply(),
      enter: () => apply(),
      backspace: () => apply('delete'),
      delete: () => apply('delete'),
    };
    if (Object.hasOwn(actions, key)) {
      if (!e.repeat) actions[key]();
      return true;
    }
    return false;
  }
  $('multiTool').onclick = $('boxItems').onclick = () => (state.batch ? reset() : start());
  $('batchRotate').onclick = rotate;
  $('batchCopy').onclick = () => move(true);
  $('batchMove').onclick = () => move();
  $('batchApply').onclick = () => apply();
  $('batchCancel').onclick = cancel;
  $('batchLocate').onclick = position;
  for (const id of ['batchX', 'batchZ'])
    $(id).onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        position();
      }
      if (e.key === 'Escape') {
        render();
        $('stage').focus?.({ preventScroll: true });
      }
    };
  for (const op of ['Group', 'Ungroup', 'Delete'])
    $('batch' + op).onclick = () => apply(op.toLowerCase());
  return { reset, start, select, begin, aim, dragTo, end, cancelGesture, cancel, keydown, render };
}
