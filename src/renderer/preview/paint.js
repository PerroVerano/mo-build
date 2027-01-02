import { positioned, gridShift, cellAt, cellCenter } from '../../core/grid.js';
import { idx } from '../../core/island.js';
import { circleAt } from '../../core/circle.js';
import { modes } from '../../core/construction.js';
import { pens, placementHint } from '../ui/tools.js';
import { startStroke, trimDirection } from '../stroke.js';
import { circlePen, circleHint, circleMetric } from '../circle/tool.js';
import { canvasGesture } from '../canvas-menu.js';
import { attachCompass, pointerTool } from './navigation.js';
import { gameLevel } from '../../core/rules.js';
import { clamp, rect, note } from '../map/index.js';
export function attachPaint(editor, view, controls) {
  const { document, state, $, select, buttons, flash, placement, multi, travel, switchMode } =
    editor;
  const { fixedAt } = editor.island;
  const { inside, writable } = editor.map;
  const { canvas, key, cells, dirty, cam } = view;
  const { blockId, get, ocean } = view.mesh;
  const {
    previewCell,
    hit,
    partPoint,
    plane,
    showPin,
    setStyle,
    draw,
    xy,
    zoom,
    pan,
    rotate,
    all,
  } = controls;
  // Action 0 orbits, 1 paints materials, 2 sculpts the height layer.
  // Each stroke picks against the surface seen at pointer-down, even if it
  // builds a cliff directly in front of the next cell.

  let start,
    heldItem,
    dragged = false,
    right = false,
    gesture = '';
  const pointers = new Map();
  const turn = (dx, dy) => rotate(dx * 0.007, dy * 0.005);
  const busy = () =>
    !!(pointers.size || view.job || state.placement?.pressed || state.batch?.gesture);
  const compass = attachCompass($('dial3'), busy, turn, () => rotate(-cam.a, 0));

  function flushMesh() {
    if (!dirty.size) return;
    view.render.update(dirty, view.coastDirty);
    dirty.clear();
    view.coastDirty = false;
  }
  function replaceCell(x, z) {
    updateCell(x, z);
    if (state.mode !== 'road') return;
    for (const [a, b] of [
      [x + 1, z],
      [x, z - 1],
      [x + 1, z - 1],
    ]) {
      if (inside(a, b, 3) && !editor.island.shapes[3 * idx(a, b)]) updateCell(a, b);
    }
  }
  function updatePart(box) {
    if (!box) return;
    for (let z = box.z; z > box.z - box.d; z--)
      for (let x = box.x; x < box.x + box.w; x++) updateCell(x, z);
  }
  function updateCell(x, z) {
    const id = key(x, z),
      q = previewCell(x, z, $('original').checked),
      old = cells.get(id);
    if (!!q !== !!old) view.coastDirty = true;
    if (q) cells.set(id, q);
    else cells.delete(id);
    dirty.add(blockId(x, z));
    if (
      old?.h[0] === q?.h[0] &&
      old?.cut === q?.cut &&
      old?.ridge === q?.ridge &&
      old?.notch === q?.notch &&
      old?.baseKind === q?.baseKind &&
      old?.kind === q?.kind
    )
      return;
    // Include neighbors whose cliff faces or ambient shade can change.
    for (const i of [x - 1, x + 7])
      for (const j of [z - 8, z + 1]) dirty.add(blockId(clamp(i, 321, 514), clamp(j, 132, 310)));
  }
  function pointAt(u, v, pickStructures) {
    const found = hit(u, v, view.job?.surface || cells, pickStructures);
    if (found) return found;
    const world = plane(u, v, ocean);
    if (!world) return null;
    const { x, z } = cellAt(...world, gridShift(state));
    if (inside(x, z, 3) && writable(x, z)) return { x, z, world, name: '海域', h: [0] };
    return null;
  }
  const screen = {
    world: (pt) => pointAt(...pt)?.world || plane(...pt, 0),
    plane: (pt, item) => plane(...pt, item ? controls.itemLevel(item) : 0),
    extent: controls.itemExtent,
  };
  function itemPoint(x, y) {
    const point = pointAt(x, y);
    if (!placement.holdingDecoration()) return point;
    const picked = controls.pickItem(x, y);
    return picked
      ? {
          ...(point || cellAt(...picked.world, gridShift(state))),
          itemIndex: picked.itemIndex,
          world: point?.world ?? picked.world,
        }
      : point;
  }
  function readCursor() {
    if (!view.cursor) {
      showPin();
      return;
    }
    const { x, z } = view.cursor,
      q = view.cursor.h ? view.cursor : get(x, z) || view.cursor;
    let t = q.h ? gameLevel(q.h[0]) + ' 层 · ' + q.name : '海域';
    const problem = state.placement
      ? state.placement.problem
      : editor.map.problem(x, z, view.pen === 3, view.cursor.world);
    if (view.pen === circlePen && view.action) {
      const circle = view.job?.circle ?? circleAt(view.cursor, state.circle);
      t = problem || circleMetric(circle);
    } else if (problem) t += ' · ' + problem;
    else if (state.placement?.table !== undefined) t += ' · ' + state.placement.tableHint;
    if (view.job && !view.job.circle) {
      const [a, b, l, u] = rect(view.job.first, view.cursor);
      t +=
        '　' +
        (view.job.pen === 2 ? b - a + 1 + ' × ' + (u - l + 1) + ' 格 · ' : '') +
        view.job.touched.size +
        ' 格改动';
    }
    $('xy').textContent = note(positioned(state.placement?.item) ? state.placement.item : q);
    $('read3').hidden = false;
    $('read3').textContent = t;
  }
  function showTools() {
    state.orbit = !view.action;
    $('hint3').textContent = state.draft
      ? placementHint
      : state.orbit
        ? '左键旋转　双击拉近　右键菜单'
        : ['拖动绘制', '拖出直线', '拖出矩形', '擦除当前工具对应的内容', circleHint][view.pen] +
          '　Esc 返回浏览';
    select('pens3', view.pen);
    canvas.classList.toggle('drawing', !!view.action);
    $('width3').hidden = view.pen === 2 || view.pen === circlePen;
    $('sizeText3').textContent = '笔宽 ' + $('size3').value + ' 格';
    $('bound3').textContent = $('limit').checked
      ? ['整岛', '内陆', '内陆矩形', '整张地图'][state.range]
      : '整张地图';
    editor.construction.render();
    editor.refresh();
  }
  function setAction(n) {
    if (state.review || view.job || (state.draft && n)) return;
    view.action = n;
    view.pin = view.cursor = null;
    if (n) {
      if (
        view.pen === 3 ||
        state.action === 'trim' ||
        state.action === 'move' ||
        state.mode === 'items'
      )
        view.pen = 0;
      state.layer = n - 1;
      state.measure = null;
      setStyle(0);
    } else placement.reset();
    showTools();
    showPin();
    draw();
  }
  buttons('quick3').forEach(
    (b, i) =>
      (b.onclick = () => {
        if (i) editor.construction.chooseMode(modes[i - 1]);
        else {
          setAction(0);
          editor.inspector?.activate('view');
        }
        if (i && !state.orbit) editor.showInspector(true, 'edit');
      }),
  );
  function setPen(n) {
    if (view.job || placement.active() || state.action === 'trim') return;
    view.pen = n;
    editor.inspector?.activate('edit');
    if (view.action === 1) setStyle(0);
    showTools();
    if (view.cursor) readCursor();
    draw();
  }
  buttons('pens3').forEach((b, i) => (b.onclick = () => setPen(i)));
  $('size3').oninput = () => {
    $('sizeText3').textContent = '笔宽 ' + $('size3').value + ' 格';
    draw();
  };
  $('overhead3').onclick = () => $('flat3').click();
  function beginStroke(p) {
    if (state.review || state.draft) return;
    if (!p || (view.pen !== circlePen && !writable(p.x, p.z))) {
      flash(p && fixedAt(p.x, p.z) ? '固定用地已锁定' : '超出绘制范围，可切回 2D 调整');
      return;
    }
    view.job = startStroke(editor, p, view.pen, +$('size3').value, replaceCell);
    view.job.surface = new Map(cells);
    view.pin = null;
    showPin();
    extendStroke(p);
  }
  function extendStroke(p) {
    const j = view.job;
    if (!j) return;
    if (!p) {
      if (j.pen === 0 || j.pen === 3) j.last = null;
      return;
    }
    j.extend(p);
    view.cursor = p;
    readCursor();
    draw();
  }
  function endStroke(accept) {
    const j = view.job;
    if (!j) return;
    view.job = null;
    view.cursor = null;
    view.pin = null;
    if (!accept) {
      state.board.plan = j.before;
      for (const { x, z } of j.touched.values()) replaceCell(x, z);
    } else if (!j.finish()) {
      showPin();
      draw();
      return;
    } else if (j.touched.size) {
      if (!j.commit()) return draw();
      state.history.recent = state.history.seen = j.bounds();
      $('latest3').disabled = false;
      if (j.last) {
        const world = j.last.world || cellCenter(j.last.x, j.last.z, gridShift(state));
        view.pin = controls.snapped(...world);
      }
    } else if (j.problem) flash(j.problem);
    else if (j.obstructed) flash('先移开或收回这里的物品');
    else if (state.action === 'trim') flash('请点可以修剪的边角');
    showPin();
    draw();
  }
  function grabPart(p, direct = false) {
    if (!p) return flash('请在地面上选择组件位置');
    const from = plane(...start, p.level);
    if (!from) return;
    // Keep the original grab plane. The moving component can itself change the terrain.
    state.drag = { direct, from, start: p, offset: editor.partUI.grab(p) };
  }
  function dragPart(e) {
    const d = state.drag;
    if (!d || !state.draft) return;
    const [u, v] = xy(e);
    if (u < 0 || v < 0 || u >= view.W || v >= view.H) return false;
    if (!dragged && pointer.nearStart(e)) return;
    dragged = true;
    const to = plane(u, v, d.start.level);
    if (!to) return false;
    const x = d.start.x + Math.round(to[0] - d.from[0]);
    const z = d.start.z + Math.round(to[1] - d.from[1]);
    if (!inside(x, z, 3)) return false;
    editor.partUI.drag({ x, z }, d.offset);
  }
  function cancelEdit() {
    endStroke(false);
    if (gesture === 'item') {
      if (heldItem && state.placement) {
        state.placement = heldItem;
        editor.tools();
        draw();
      } else placement.cancel();
      heldItem = null;
    }
    if (gesture === 'furniture') multi.cancelGesture();
    if (gesture === 'part' && state.drag) {
      editor.partUI.cancelGrab(state.drag.offset);
      state.drag = null;
    }
  }
  function cancel() {
    cancelEdit();
    compass.cancel();
    pointers.clear();
    view.cursor = null;
    gesture = '';
    dragged = false;
    canvas.classList.remove('orbit', 'pan');
    showPin();
    draw();
  }
  function menuAt(e) {
    const pt = xy(e);
    if (state.draft) return editor.cellMenu?.show(partPoint(...pt), e);
    // A right click targets visible models even while a left drag paints
    // the terrain beneath them.
    const pickModels = !state.placement && !state.review;
    const picked = pickModels && controls.pickItem(...pt);
    editor.cellMenu?.show(pointAt(...pt, pickModels && !picked), e, picked);
  }
  const pointer = canvasGesture(editor, canvas, menuAt);
  function strokePoint(e) {
    if (view.job?.circle && !dragged) {
      if (pointer.nearStart(e)) return view.job.first;
      dragged = true;
    }
    return pointAt(...xy(e));
  }
  canvas.onpointerdown = (e) => {
    if (compass.active()) return;
    if (e.button === 1) e.preventDefault?.();
    right = pointer.begin(e);
    if (document.querySelector(':popover-open')) return;
    if ($('drawer').classList.contains('open')) {
      $('drawer').classList.remove('open');
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    start = xy(e);
    pointers.set(e.pointerId, start);
    view.cursor = null;
    if (pointers.size > 1) {
      cancelEdit();
      gesture = 'pan';
      dragged = true;
      canvas.classList.remove('orbit');
      canvas.classList.toggle('pan', true);
      return;
    }
    gesture = pointerTool(e, right, state);
    dragged = !right && (gesture === 'pan' || e.button === 1 || e.altKey);
    if (gesture === 'part') return grabPart(partPoint(...start));
    if (gesture !== 'paint') {
      canvas.classList.toggle(gesture, true);
      return;
    }
    const picking = !state.placement && placement.active();
    const picked = picking && controls.pickItem(...start);
    const target = picking && !picked && pointAt(...start, true);
    if (
      placement.active() &&
      !state.placement &&
      !target?.structure &&
      multi.begin(e, start, picked?.itemIndex ?? placement.at(target), screen)
    ) {
      gesture = 'furniture';
      return;
    }
    if (!state.placement) {
      const p = target || pointAt(...start);
      if (p && view.pen !== circlePen && editor.partUI?.pick(p, false)) {
        gesture = 'component';
        return;
      }
    }
    if (placement.active()) {
      gesture = 'item';
      // A second touch can turn this press into navigation. Keep the
      // original preview separate from the coordinates changed by begin().
      heldItem = state.placement && structuredClone(state.placement);
      placement.begin(picked || target || itemPoint(...start));
    } else {
      const point = pointAt(...start);
      if (!point && view.perspective && !plane(...start, ocean)) flash('请在地面上绘制');
      else beginStroke(point);
    }
  };
  canvas.onpointermove = (e) => {
    if (editor.cellMenu?.open()) return;
    const prev = pointers.get(e.pointerId),
      [x, y] = xy(e);
    if (!prev) {
      if (pointers.size || compass.active() || state.space || e.altKey) return;
      if (state.draft) {
        if (e.buttons) return;
        const p = partPoint(x, y);
        $('xy').textContent = p ? note(p) : 'X —　 Z —';
        editor.partUI.hover(p);
        return;
      }
      if (!view.action) {
        const tile = hit(x, y);
        if (editor.loads.visible) {
          view.loadCursor = tile;
          draw();
        }
        $('xy').textContent = tile ? note(tile) : view.pin ? note(view.pin) : 'X —　 Z —';
        $('read3').hidden = !tile && !view.pin;
        const q = tile || view.pin;
        $('read3').textContent = q ? gameLevel(q.h[0]) + ' 层 · ' + q.name : '';
        return;
      }
      const p = itemPoint(x, y);
      if (state.batch) multi.aim([x, y], screen);
      if (placement.active()) placement.hover(p);
      if (
        state.placement ||
        p?.x !== view.cursor?.x ||
        p?.z !== view.cursor?.z ||
        trimDirection(state, p) !== trimDirection(state, view.cursor) ||
        p?.name !== view.cursor?.name ||
        p?.h[0] !== view.cursor?.h[0]
      ) {
        view.cursor = p;
        readCursor();
        draw();
      }
      return;
    }
    if (gesture !== 'pan' && gesture !== 'orbit') pointers.set(e.pointerId, [x, y]);
    if (gesture === 'part') return dragPart(e);
    if (gesture === 'component') {
      if (dragged || pointer.nearStart(e)) return;
      dragged = true;
      const p = partPoint(...start);
      if (!p) return;
      editor.partUI.moveSelected(p);
      if (!state.draft) return;
      gesture = 'part';
      grabPart(p, true);
      return dragPart(e);
    }
    if (gesture === 'furniture') return multi.dragTo([x, y]);
    if (gesture === 'item') {
      view.cursor = itemPoint(x, y);
      placement.hover(view.cursor);
      readCursor();
      return;
    }
    if (view.job) {
      const p = strokePoint(e);
      if (p?.x !== view.job.last?.x || p?.z !== view.job.last?.z) extendStroke(p);
      return;
    }
    if (gesture === 'paint') return;
    const dx = x - prev[0],
      dy = y - prev[1];
    if (!dragged && pointer.nearStart(e)) return;
    dragged = true;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()].find((q) => q !== prev);
      zoom(
        Math.hypot(x - a, y - b) / Math.max(1, Math.hypot(prev[0] - a, prev[1] - b)),
        (prev[0] + a) / 2,
        (prev[1] + b) / 2,
      );
      pan(dx / 2, dy / 2, (prev[0] + a) / 2, (prev[1] + b) / 2);
    } else if (gesture === 'pan') pan(dx, dy, ...prev);
    else turn(dx, dy);
    pointers.set(e.pointerId, [x, y]);
    draw();
  };
  canvas.onpointerup = (e) => {
    if (!pointers.delete(e.pointerId)) return;
    if (right && !dragged && gesture === 'pan') {
      if (pointer.nearStart(e)) menuAt(e);
    } else if (gesture === 'part') {
      if (dragPart(e) === false) cancelEdit();
      else if (state.drag) {
        const { direct } = state.drag;
        state.drag = null;
        if (!direct) editor.partUI.confirm();
      }
    } else if (gesture === 'component') {
      editor.partUI.revealSelection();
    } else if (gesture === 'furniture') {
      multi.end(xy(e));
    } else if (gesture === 'item') {
      heldItem = null;
      const [x, y] = xy(e);
      const draft = state.placement;
      const clicked = Math.hypot(x - start[0], y - start[1]) < 4;
      placement.end(clicked && draft?.picked ? draft.start : itemPoint(x, y));
    } else if (view.job) {
      const p = strokePoint(e);
      if (p) extendStroke(p);
      endStroke(!!p || view.pen !== circlePen);
    } else if (!dragged && gesture === 'orbit') {
      view.pin = hit(...xy(e));
      if (view.pin && !state.review) editor.partUI?.pick(view.pin);
      showPin();
      draw();
    }
    if (!pointers.size) {
      gesture = '';
      canvas.classList.remove('pan', 'orbit');
    }
  };
  canvas.onpointercancel = canvas.onlostpointercapture = (e) => {
    if (pointers.has(e.pointerId)) cancel();
  };
  canvas.onpointerleave = () => {
    view.loadCursor = null;
    if (editor.cellMenu?.open()) return;
    if (!pointers.size) {
      view.cursor = null;
      showPin();
      draw();
    }
  };
  function zoomAt(q) {
    if (q) {
      [cam.x, cam.z] = cellCenter(q.x, q.z, gridShift(state));
      cam.h = q.h[0];
      view.pin = q;
      showPin();
      zoom(1.6);
    }
  }
  canvas.ondblclick = (e) => {
    if (!view.action && !state.draft && !e.altKey && !state.space && !editor.cellMenu?.open())
      zoomAt(hit(...xy(e)));
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    if (editor.cellMenu?.open()) return editor.cellMenu.close();
    if (view.job || state.drag || state.batch?.gesture) return;
    view.cursor = null;
    showPin();
    zoom(
      Math.exp(-clamp(e.deltaY * (e.deltaMode ? 0.036 : e.ctrlKey ? 0.009 : 0.0017), -0.55, 0.55)),
      ...xy(e),
    );
  };
  function keydown(e) {
    if (e.altKey) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z' || k === 'y') {
        e.preventDefault();
        travel(k === 'z' && !e.shiftKey);
      }
      return;
    }
    if (k === 'escape') {
      e.preventDefault();
      if (pointers.size) cancel();
      else if (view.action) {
        setAction(0);
        editor.inspector?.activate('view');
      } else switchMode(false);
      return;
    }
    if (pointers.size || (e.target.type === 'range' && e.key.startsWith('Arrow'))) return;
    const tool = view.action && pens.find((tool) => tool.key === k.toUpperCase());
    if (tool) {
      setPen(tool.pen);
      return;
    }
    const op = {
      0: all,
      '+': () => zoom(1.25),
      '=': () => zoom(1.25),
      '-': () => zoom(0.8),
      ArrowUp: () => rotate(0, 0.09),
      ArrowDown: () => rotate(0, -0.09),
      ArrowRight: () => rotate(0.12, 0),
      ArrowLeft: () => rotate(-0.12, 0),
    }[e.key];
    if (op) {
      e.preventDefault();
      view.cursor = null;
      showPin();
      op();
    }
  }

  return {
    interacting: () => busy() || compass.active(),
    partPoint,
    updatePart,
    flushMesh,
    readCursor,
    showTools,
    zoomAt,
    keydown,
    cancel,
    beginStroke,
    extendStroke,
    endStroke,
    setAction,
    setPen,
  };
}
