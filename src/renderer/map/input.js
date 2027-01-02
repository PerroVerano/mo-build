import { lockAt } from '../../core/layers.js';
import { idx } from '../../core/island.js';
import { ownerAt } from '../../core/components.js';
import { startStroke } from '../stroke.js';
import { mapTools } from '../ui/tools.js';
import { circleTool } from '../circle/tool.js';
import { canvasGesture } from '../canvas-menu.js';
import { surfaces, prints, dimensions } from '../../core/construction.js';
import { FLOOR_OFFSET } from '../../core/grid.js';
import { palette } from '../../core/island.js';
import { gameLevel } from '../../core/rules.js';
import { clamp, rect } from './index.js';

export function attachMapInput(editor, { canvas, changeTool, zoom }) {
  const { document, window, state, $, snapshot, commit, flash, refresh, travel } = editor;
  const { sheet, writable, rel } = editor.map;
  const { placement, multi } = editor;
  const screen = {
    world: (pt) => editor.map.worldAt(...pt),
    plane: (pt) => editor.map.worldAt(...pt),
    extent(item) {
      const [w, d] = dimensions(item);
      const x = state.left + (item.x + FLOOR_OFFSET - 321) * state.size;
      const y = state.topY + (311 - item.z + FLOOR_OFFSET - d) * state.size;
      return [x, y, x + w * state.size, y + d * state.size];
    },
  };
  const { fixedAt } = editor.island;
  const { endSelection, finishReview } = editor.agent;
  let labelAt;
  function labelIndex(p) {
    return sheet().labels.findIndex(
      (q) =>
        !fixedAt(q.x, q.z) &&
        !ownerAt(sheet(), q.x, q.z) &&
        Math.abs(q.x - p.x) * state.size <
          Math.max(state.size * 0.5, ((q.t.length + 1) * clamp(state.size * 1.6, 10, 17)) / 2) &&
        Math.abs(q.z - p.z) * state.size <
          Math.max(state.size * 0.5, clamp(state.size * 1.6, 10, 17) * 0.85),
    );
  }
  function editLabel({ x, z }) {
    const p = { x, z };
    if (ownerAt(sheet(), p.x, p.z)) {
      flash('先拆开组件，再编辑标注');
      return;
    }
    if (fixedAt(p.x, p.z)) {
      flash('固定用地不能添加标注');
      return;
    }
    const a = labelIndex(p);
    if (a < 0 && !writable(p.x, p.z)) {
      flash('超出绘制范围。可调整范围或关闭限制');
      return;
    }
    const target = sheet().labels[a] ?? p;
    const locked = lockAt(state.board.stack, 'labels', idx(target.x, target.z));
    if (locked) return flash(locked);
    labelAt = { p, a };
    $('title').value = sheet().labels[a]?.t || '';
    $('labelHeading').textContent = a < 0 ? '添加标注' : '编辑标注';
    $('saveLabel').textContent = a < 0 ? '添加' : '保存';
    $('removeLabel').hidden = a === -1;
    $('textDialog').showModal();
    $('title').focus();
  }
  $('cancel').onclick = () => $('textDialog').close();
  $('removeLabel').onclick = () => {
    let prev = snapshot();
    sheet().labels.splice(labelAt.a, 1);
    commit(prev, 'label', '删除标注 · ' + prev.labels[labelAt.a].t);
    $('textDialog').close();
  };
  $('form').onsubmit = (e) => {
    e.preventDefault();
    const t = $('title').value.trim();
    if (!t) return;
    const { p, a } = labelAt,
      prev = snapshot();
    if (a < 0) sheet().labels.push({ ...p, t });
    else sheet().labels[a].t = t;
    commit(prev, 'label', (a < 0 ? '添加标注 · ' : '修改标注 · ') + t);
    $('textDialog').close();
  };
  function sampleAt(p) {
    const { ti, lock, level, material, finish, stamp } = editor.map.surfaceAt(p);
    if (ti < 0 || lock) {
      flash('这里不能取样，换一块可编辑的地面');
      return;
    }
    const value = state.layer ? level : material;
    let label;
    placement.reset();
    state.action = 'draw';
    if (state.layer) {
      state.mode = 'mountain';
      state.absolute = true;
      state.colors[1] = value;
      label = gameLevel(value) + ' 层';
    } else if (value !== 3 && state.surface === 'stamp' && stamp) {
      state.mode = 'road';
      state.pattern = stamp;
      label = prints[state.pattern];
    } else if (value === 3) {
      state.mode = 'river';
      if (state.colors[0] === 3) state.colors[0] = 1;
      label = '河流';
    } else if (value === 1 && finish) {
      state.mode = 'road';
      state.surface = 'road';
      state.paving = finish;
      label = surfaces[state.paving][0];
    } else {
      state.mode = 'road';
      state.surface = 'zone';
      state.colors[0] = value;
      label = !value && $('original').checked ? '未绘制的地块' : palette[value][0];
    }
    changeTool(
      state.tool === 6
        ? (state.lastPaintTool ?? 0)
        : [0, 1, 7, circleTool].includes(state.tool)
          ? state.tool
          : 0,
    );
    if (state.in3D) state.preview.edit(true);
    flash('已选取' + label);
  }
  function extend(d, p, event) {
    if (d.type === circleTool && !d.moved) {
      // A small tremor at a tile boundary is still a click at the preset size.
      if (gesture.nearStart(event)) p = d.start;
      else d.moved = true;
    }
    if (d.type === 7 && event.shiftKey) {
      if (Math.abs(p.x - d.start.x) > Math.abs(p.z - d.start.z)) p.z = d.start.z;
      else p.x = d.start.x;
    }
    d.stroke.extend(p);
  }
  const fingers = new Map();
  function pos(e) {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  function menuAt(e) {
    const [x, y] = pos(e);
    if (x >= 31 && y >= 23) editor.cellMenu?.show(rel(x, y), e);
  }
  const gesture = canvasGesture(editor, canvas, menuAt);
  function cancelDrag() {
    if (state.drag?.stroke) state.board.plan = state.drag.stroke.before;
    if (state.drag?.type === 9) placement.cancel();
    if (state.drag?.type === 10) editor.partUI.cancelGrab(state.drag.offset);
    if (state.drag?.type === 'furniture') multi.cancelGesture();
    $('stage').classList.remove('panning');
    state.drag = null;
    state.measure = null;
    refresh();
  }
  canvas.onpointerdown = (e) => {
    const right = gesture.begin(e);
    if (document.querySelector(':popover-open')) return;
    if ($('drawer').classList.contains('open')) {
      $('drawer').classList.remove('open');
      return;
    }
    const pt = pos(e);
    if (pt[0] < 31 || pt[1] < 23) return;
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, pt);
    if (fingers.size > 1) {
      cancelDrag();
      return;
    }
    const p = rel(...pt),
      type =
        right || e.button !== 0 || state.space || state.review
          ? 5
          : state.selecting
            ? 'select'
            : state.draft
              ? 10
              : placement.active()
                ? 9
                : state.tool;
    if (type === 9 && placement.structureAt(p) < 0 && multi.begin(e, pt, placement.at(p), screen)) {
      state.drag = { type: 'furniture', start: p, last: p };
      state.hover = null;
      return;
    }
    if (
      ![4, 5, 6, 'select', circleTool, 10].includes(type) &&
      !state.placement &&
      // Opening a collapsed dock during pointerdown would move the canvas
      // underneath the pointer and turn a click into a component drag.
      editor.partUI?.pick(p, false)
    ) {
      state.drag = { type: 11, origin: pt, start: p, last: p };
      return;
    }
    if (type === 5) $('stage').classList.toggle('panning', true);
    state.hover = p;
    state.measure = null;
    state.drag = {
      start: p,
      last: p,
      type,
      right,
      origin: pt,
      stroke:
        mapTools[type]?.pen !== undefined
          ? startStroke(editor, p, mapTools[type].pen, +$('brush').value)
          : null,
    };
    if (state.drag.stroke) extend(state.drag, p, e);
    if (type === 10) state.drag.offset = editor.partUI.grab(p);
    if (type === 9) placement.begin(p);
    if (type === 4) state.measure = [p, p];
    refresh();
  };
  canvas.onpointermove = (e) => {
    if (editor.cellMenu?.open()) return;
    const pt = pos(e),
      prev = fingers.get(e.pointerId);
    if (prev) fingers.set(e.pointerId, pt);
    if (fingers.size === 2 && prev) {
      const q = [...fingers.values()].find((v) => v !== pt),
        d = (v) => Math.hypot(v[0] - q[0], v[1] - q[1]);
      zoom(d(pt) / Math.max(1, d(prev)), (prev[0] + q[0]) / 2, (prev[1] + q[1]) / 2);
      state.left += (pt[0] - prev[0]) / 2;
      state.topY += (pt[1] - prev[1]) / 2;
      return;
    }
    state.hover = !state.drag && (pt[0] < 31 || pt[1] < 23) ? null : rel(...pt);
    if (state.drag?.type === 'furniture' && prev) {
      multi.dragTo(pt);
      return;
    }
    if (!state.drag && state.hover && state.batch) multi.aim(pt, screen);
    if (!state.drag && state.draft && !fingers.size && !e.buttons) editor.partUI.hover(state.hover);
    if (!state.drag && placement.active()) placement.hover(state.hover);
    if (state.drag && prev) {
      if (state.drag.type === 5) {
        if (state.drag.right && !state.drag.moved && gesture.nearStart(e)) return;
        const from = state.drag.moved ? prev : state.drag.origin;
        state.drag.moved = true;
        state.left += pt[0] - from[0];
        state.topY += pt[1] - from[1];
        state.hover = null;
      } else {
        // Clicking a group selects it. Only start a move after an intentional drag.
        if (
          state.drag.type === 11 &&
          Math.hypot(pt[0] - state.drag.origin[0], pt[1] - state.drag.origin[1]) >= 5
        ) {
          const start = editor.map.surfaceAt(state.drag.start).terrain;
          state.drag = null;
          editor.partUI.moveSelected(start);
          if (!state.draft) return;
          state.drag = { type: 10, offset: editor.partUI.grab(start), direct: true };
          state.hover = rel(...pt);
        }
        if (state.drag.stroke) extend(state.drag, state.hover, e);
        if (state.drag.type === 10) editor.partUI.drag(state.hover, state.drag.offset);
        if (state.drag.type === 9) placement.hover(state.hover);
        if (state.drag.type === 4) state.measure[1] = state.hover;

        state.drag.last = state.hover;
      }
    }
    refresh();
  };
  canvas.onpointerup = (e) => {
    if (!fingers.delete(e.pointerId) || !state.drag) return;
    const d = state.drag,
      p = rel(...pos(e));
    $('stage').classList.remove('panning');
    state.drag = null;
    if (d.type === 5 && d.right && !d.moved && gesture.nearStart(e)) menuAt(e);
    if (d.type === 11) return editor.partUI.revealSelection();
    if (d.type === 'furniture') return multi.end(pos(e));
    if (d.type === 6) {
      sampleAt(p);
      return;
    }
    if (d.type === 'select') {
      endSelection(rect(d.start, p));
      return;
    }
    if (d.type === 10) {
      const [u, v] = pos(e);
      if (u < 31 || v < 23 || u >= state.cw || v >= state.ch)
        return editor.partUI.cancelGrab(d.offset);
      editor.partUI.drag(p, d.offset);
      if (!d.direct) editor.partUI.confirm();
      return;
    }
    if (d.type === 9) placement.end(p);
    if (d.stroke) {
      extend(d, p, e);
      if (d.type === circleTool) state.hover = null;
      if (!d.stroke.finish()) return refresh();
      const changed = d.stroke.bounds();
      if (changed) {
        if (!d.stroke.commit()) return refresh();
        state.history.recent = changed;
        if (d.type === 1) flash('已修改 ' + d.stroke.touched.size + ' 格');
      } else if (d.stroke.problem) flash(d.stroke.problem);
      else if (d.stroke.obstructed) flash('先移开或收回这里的物品');
      else if (fixedAt(p.x, p.z)) flash('固定用地已锁定');
      else if (state.action === 'trim') flash('请点可以修剪的边角');
      else if (!writable(p.x, p.z)) flash('超出绘制范围');
    } else if (d.type === 3) editLabel(p);
    else if (d.type === 4) state.measure[1] = p;
    refresh();
  };
  canvas.onpointercancel = canvas.onlostpointercapture = (e) => {
    if (fingers.delete(e.pointerId)) cancelDrag();
  };
  canvas.onpointerleave = () => {
    if (editor.cellMenu?.open()) return;
    if (!state.drag) state.hover = null;
    refresh();
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    if (editor.cellMenu?.open()) return editor.cellMenu.close();
    if (!state.drag) {
      zoom(
        Math.exp(-clamp(e.deltaY * (e.deltaMode ? 0.035 : e.ctrlKey ? 0.01 : 0.0017), -0.55, 0.55)),
        ...pos(e),
      );
      state.hover = rel(...pos(e));
    }
  };
  window.onkeydown = (e) => {
    if (
      document.querySelector('dialog[open]') ||
      e.target.matches?.(
        'select,textarea,[contenteditable],input:not([type=range],[type=checkbox])',
      ) ||
      (e.key === ' ' &&
        e.target.matches?.('input,summary,button:focus-visible,[role=button]:focus-visible'))
    )
      return;
    if (e.defaultPrevented || e.isComposing || document.querySelector(':popover-open')) return;
    if (state.selecting) {
      if (e.key === 'Escape') {
        cancelDrag();
        endSelection();
      }
      return;
    }
    if (state.review && e.key === 'Escape') {
      finishReview(false);
      return;
    }
    if (e.key === ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      state.space = true;
      $('stage').classList.toggle('hand', true);
      return;
    }
    if (state.draft) return;
    if (editor.multi.keydown(e)) {
      e.preventDefault();
      return;
    }
    if (placement.keydown(e)) return;
    if (!state.review && !e.ctrlKey && !e.metaKey && e.shiftKey && /^Digit[1-4]$/.test(e.code)) {
      e.preventDefault();
      editor.construction.chooseAction(editor.construction.commands[Number(e.code.at(-1)) - 1]);
      return;
    }
    if (state.in3D) {
      state.preview.keydown(e);
      return;
    }
    if (state.review) return;
    let k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z' || k === 'y') {
        e.preventDefault();
        travel(k === 'z' && !e.shiftKey);
      }
      return;
    }
    if (k === 'escape') {
      cancelDrag();
      if (state.selectedPart) editor.partUI?.clear();
      $('drawer').classList.remove('open');
    }
    if (!e.altKey && k.length === 1) {
      const index = mapTools.findIndex((tool) => tool.key === k.toUpperCase());
      if (index >= 0) changeTool(index);
    }
  };
  function releaseSpace() {
    state.space = false;
    $('stage').classList.remove('hand');
  }
  window.onkeyup = (e) => {
    if (e.key === ' ') releaseSpace();
  };
  window.onblur = () => {
    if (state.in3D) state.preview.cancel();
    releaseSpace();
    cancelDrag();
    fingers.clear();
  };

  return { editLabel, labelIndex, sampleAt };
}
