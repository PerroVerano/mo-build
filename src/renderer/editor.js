import { structureName } from '../core/structures.js';
import { appendStep, newStack } from '../core/layers.js';
import { circleAt } from '../core/circle.js';
import { positioned, usesFloor, gridBounds, gridShift, gridNames } from '../core/grid.js';
import { attachConstruction } from './construction.js';
import { attachCircle } from './circle/index.js';
import { circleTool, circleHint, circleMetric } from './circle/tool.js';
import { attachChecks } from './checks.js';
import { attachLoads } from './loads.js';
import { describe, gameLevel } from '../core/rules.js';
import { attachPlacement, handlingItems, itemTool } from './placement.js';
import { attachMulti } from './items/multi.js';
import {
  surfaces,
  definitions,
  covers,
  prints,
  referenceNames,
  modes,
  modeLabels,
} from '../core/construction.js';
import { mapTools, toolbar, placementHint } from './ui/tools.js';
import { attachMapInput } from './map/input.js';
import {
  createIsland,
  fresh,
  palette,
  fixedNames,
  civicFloors,
  usesDefaultLots,
} from '../core/island.js';
import { newTab, attachProjects } from './projects.js';
import { readMap, createProject, reservationConflict } from '../core/project.js';
import { createMap, clamp, note, rect } from './map/index.js';
import { attachLots } from './map/lots.js';
import { attachAgent } from './agent/index.js';
import { attachPreview } from './preview/index.js';
import { attachFiles, saveBlob } from './files.js';
import { createToast } from './controls.js';

export function createEditor(document, window, { graphics, download = saveBlob, project } = {}) {
  const reference = readMap(document.documentElement.outerHTML);
  const island = createIsland(reference.shapes, reference.sources);
  if (project?.terrain) island.useTerrain(project.terrain, true);
  const first = newTab(project ?? createProject(island));
  first.starter = !project;
  island.lots = first.data.lots;
  const histories = new WeakMap();
  const { reserveTag } = island;
  const $ = (id) => document.getElementById(id),
    canvas = $('board'),
    ctx = canvas.getContext('2d');

  const state = {
    review: null,
    selecting: false,
    tab: first,
    get project() {
      return this.tab.data;
    },
    get active() {
      return this.project.active;
    },
    set active(n) {
      this.project.active = n;
    },
    get board() {
      return this.project.boards[this.active];
    },
    get history() {
      const board = this.board;
      if (!histories.has(board)) histories.set(board, { past: [], future: [], recent: null });
      return histories.get(board);
    },
    get edited() {
      return this.tab.edited;
    },
    set edited(value) {
      this.tab.edited = value;
    },
    draft: null,
    selectedPart: null,
    layer: 0,
    tool: 0,
    circle: { diameter: 15, width: 0, connectivity: 4 },
    grid: true,
    referenceGrid: true,
    heightMarks: true,
    colors: [1, 2],
    mode: 'road',
    action: 'draw',
    surface: 'road',
    paving: 1,
    pattern: 1,
    absolute: false,
    placement: null,
    batch: null,
    orbit: true,
    range: 1,
    ratio: 1,
    size: 5,
    baseSize: 5,
    left: 0,
    topY: 0,
    cw: 0,
    ch: 0,
    hover: null,
    drag: null,
    measure: null,
    space: false,
    revision: 0,
    in3D: false,
    preview: null,
  };
  let raf;
  const flash = createToast(window, $('msg'));
  const buttons = (id) => [...$(id).querySelectorAll('button')];
  const map = createMap(
    island,
    state,
    $,
    (...args) => controller.checks.forecast(...args),
    (...args) => controller.loads.draw(...args),
  );
  const { sheet, inside, draw } = map;
  const controller = {
    document,
    window,
    state,
    island,
    reference,
    $,
    map,
    select,
    buttons,
    refresh,
    resize,
    tools,
    commit,
    editLayers,
    flash,
    download,
    snapshot,
    travel,
    mark,
    zoom,
    changeTool,
    changeSheet: (index) => controller.projects.changeSheet(index),
    fit,
    frame,
  };
  controller.loads = attachLoads(controller);
  controller.checks = attachChecks(controller);
  controller.placement = attachPlacement(controller);
  controller.multi = attachMulti(controller);
  controller.circle = attachCircle(controller);
  controller.construction = attachConstruction(controller);
  Object.assign(controller, attachPreview(controller, graphics));
  controller.agent = attachAgent(controller);
  const { areaText } = controller.agent;
  function restore(next) {
    const { mode, range, outline, original, limit } = next;
    Object.assign(state, {
      mode,
      range,
      action: 'draw',
      tool: 0,
      absolute: false,
      surface: 'road',
      placement: null,
      measure: null,
      hover: null,
    });
    state.layer = Number(state.mode === 'mountain');
    $('outline').checked = outline;
    $('original').checked = original;
    $('limit').checked = limit;
    $('extent').selectedIndex = range;
  }
  restore(first.data.settings);
  function mark() {
    state.revision++;
    state.edited = true;
    controller.checks.issues();
    state.tab.generation++;
    controller.projects.browser?.changed(state.tab);
    controller.projects.notify();
  }
  function snapshot() {
    return structuredClone(sheet());
  }
  function record(before, stack) {
    const a = state.history.past;
    a.push({ plan: before, stack: state.board.stack });
    if (a.length > 70) a.shift();
    state.history.future = [];
    state.board.stack = stack;
    mark();
  }
  function commit(before, kind = 'layout', name = '编辑蓝图', indices) {
    let stack;
    try {
      stack = appendStep(state.board.stack, before, state.board.plan, kind, name, indices);
    } catch (error) {
      state.board.plan = before;
      flash(error.message);
      if (state.in3D) state.preview.sync(false);
      refresh();
      return false;
    }
    if (stack === state.board.stack) return false;
    record(before, stack);
    return true;
  }
  function editLayers(stack, plan) {
    if (controller.projects.blocked() || (!plan && stack === state.board.stack)) return;
    const before = plan ? state.board.plan : snapshot();
    controller.placement.reset();
    if (plan) {
      state.board.plan = plan;
      state.selectedPart = state.measure = state.history.recent = null;
    }
    state.forecastIssue = state.hover = null;
    record(before, stack);
    tools();
    if (state.in3D && plan) state.preview.sync(false);
  }
  function travel(back) {
    if (controller.projects.blocked()) return;
    const { past, future } = state.history;
    const a = back ? past : future,
      b = back ? future : past;
    if (a.length) {
      const problem = reservationConflict(a.at(-1).plan, island.lots);
      if (problem) {
        flash(problem + '，请先调整固定用地再' + (back ? '撤销' : '重做'));
        return;
      }
      $('msg').hidden = true;
      controller.placement.reset();
      b.push({ plan: snapshot(), stack: state.board.stack });
      const entry = a.pop();
      state.board.plan = entry.plan;
      state.board.stack = entry.stack;
      state.history.recent = entry.stack.steps.at(-1)?.bounds ?? null;
      state.selectedPart = null;
      tools();
      mark();
      if (state.in3D) state.preview.sync(false);
    }
  }

  function currentTool() {
    if (state.draft) return state.draft.move ? '移动组件' : '放置组件';
    if (state.review) return state.review.layers ? '图层预览' : '方案预览';
    if (state.selecting) return '框选';
    if (state.in3D && state.orbit) return '浏览';
    if (state.action === 'trim' && (state.in3D || state.tool === 0)) return '修边';
    if (state.in3D) return state.preview.circle() ? '圆形' : modeLabels[modes.indexOf(state.mode)];
    return mapTools[state.tool].label;
  }
  function refresh() {
    if (!raf)
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        if (!state.in3D) {
          ctx.setTransform(state.ratio, 0, 0, state.ratio, 0, 0);
          draw(ctx, state.cw, state.ch, state.size, state.left, state.topY);
        }
        $('state').classList.toggle('dirty', state.edited);
        controller.updateNavigator?.();
        $('grid2').checked = state.grid;
        const grid = state.in3D ? $('grid').checked : state.grid;
        $('gridName').setAttribute('aria-pressed', String(grid && state.referenceGrid));
        $('toggleGrid').classList.toggle('on', grid);
        $('toggleGrid').setAttribute('aria-pressed', String(grid));
        if (handlingItems(state)) {
          const [name, hint] = itemTool(state);
          $('currentTool').textContent = name;
          $(state.in3D ? 'hint3' : 'hint').textContent = hint;
        } else $('currentTool').textContent = currentTool();
        if (!state.in3D) {
          $('xy').textContent =
            state.hover && inside(state.hover.x, state.hover.z, 3)
              ? note(positioned(state.placement?.item) ? state.placement.item : state.hover)
              : 'X —　 Z —';
        }
        $('pct').textContent = Math.round((100 * state.size) / state.baseSize) + '%';
        $('undo').disabled = !!state.draft || !state.history.past.length;
        $('redo').disabled = !!state.draft || !state.history.future.length;
        let t = '';
        const inspected = state.hover && !state.in3D ? map.surfaceAt(state.hover) : null;
        if (state.selecting && state.drag?.type === 'select') {
          const [a, b, l, u] = rect(state.drag.start, state.drag.last);
          t = areaText([a, l, b - a + 1, u - l + 1]);
        } else if (state.drag?.stroke?.circle) {
          t = circleMetric(state.drag.stroke.circle);
        } else if (state.drag?.type === 7) {
          const a = state.drag.start,
            b = state.drag.last;
          t =
            Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) +
            1 +
            ' 格路径　笔宽 ' +
            $('brush').value +
            ' 格';
        } else if (state.measure) {
          const [a, b] = state.measure,
            x = Math.abs(a.x - b.x),
            z = Math.abs(a.z - b.z);
          t = '横差 ' + x + '　纵差 ' + z + '　直线 ' + Math.hypot(x, z).toFixed(1) + ' 格';
        } else if (state.drag && state.drag.type === 1) {
          let q = rect(state.drag.start, state.drag.last);
          t =
            1 +
            q[1] -
            q[0] +
            ' × ' +
            (1 + q[3] - q[2]) +
            ' 格　可改 ' +
            state.drag.stroke.touched.size +
            ' 格';
        } else if (inspected && inspected.ti >= 0 && inside(state.hover.x, state.hover.z, 3)) {
          const { ti: i, material, finish, stamp, lock } = inspected;
          const k = inspected.reference;
          let name = fixedNames[lock - 1];
          if (lock === 2 && usesDefaultLots(island.lots)) {
            const [x, z, w, d] = civicFloors[1];
            const point = inspected.floor;
            if (point.z === z + d - 1) name = '北侧禁建带';
            else if (point.z >= z && (point.x < x + 4 || point.x >= x + w - 4)) name += '侧区';
          }
          if (lock) {
            t = name + ' · 固定用地（' + reserveTag() + '）' + (k ? ' · ' + referenceNames[k] : '');
          } else {
            const level = gameLevel(inspected.level) + ' 层';
            const ground =
              referenceNames[k] || ['海域', '外缘', '沙滩', '内陆'][island.shapes[3 * i]];
            const paint = stamp
              ? prints[stamp]
              : finish
                ? surfaces[finish][0]
                : palette[material][0];
            t =
              inspected.estimate && !stamp && !material && (!k || k === 3)
                ? '第 ' + level
                : ground + '　' + paint + ' · ' + level;
          }
        }
        if (
          state.hover &&
          !state.in3D &&
          !state.drag &&
          !state.selecting &&
          !state.review &&
          !state.draft
        ) {
          const obj = sheet().items.find((v) => covers(v, state.hover));
          if (obj) t = (obj.name || definitions.get(obj.id).name) + '  ·  ' + t;
          if (
            state.tool === circleTool ||
            ((!usesFloor(state) || !obj) && [0, 1, 2, 7].includes(state.tool))
          ) {
            const why = state.placement
              ? state.placement.problem
              : map.problem(state.hover.x, state.hover.z, state.tool === 2, state.hover.world);
            if (state.tool === circleTool) {
              t = why || circleMetric(circleAt(state.hover, state.circle));
            } else if (why && !(inspected.lock && inspected.reference)) {
              t =
                inspected.estimate && !inspected.lock
                  ? gameLevel(island.shapes[3 * inspected.ti + 2]) + ' 层 · ' + why
                  : why;
            } else if (inspected.shore) t += ' · 临海，位于黄虚线外';
          }
          const structure = sheet().structures.find((s) => covers(s, state.hover));
          if (structure) t = structureName(structure) + ' · ' + t;
          if (inspected.estimate) {
            const level = inspected.lock
              ? gameLevel(island.shapes[3 * inspected.ti + 2]) + ' 层 · '
              : '';
            t = inspected.estimate + ' · ' + level + t;
          }
        }
        if (state.draft) t = placementHint;
        if (!state.in3D && state.hover && state.placement?.table !== undefined) {
          const table = sheet().items[state.placement.table];
          t =
            state.placement.problem ||
            definitions.get(table.id).name + '　' + state.placement.tableHint;
        }
        const measurement = t;
        if (state.drag?.stroke?.conflict) t = describe(state.drag.stroke.conflict);
        if (state.review?.layers) t = '拖动平移　滚轮缩放　Esc 返回编辑';
        if (!t && state.review) t = '切换查看前后效果　Esc 取消';
        if (!t && state.selecting) t = 'Esc 取消';
        $('status').textContent = t;
        const metric = $('dragMetric');
        metric.hidden = state.in3D || ![1, 4, 7, 'select', circleTool].includes(state.drag?.type);
        if (!metric.hidden) {
          const p = state.drag.last;
          metric.textContent = measurement;
          metric.style.left =
            clamp(
              state.left + (p.x - 320 + gridShift(state)) * state.size + 14,
              36,
              state.cw - metric.offsetWidth - 10,
            ) + 'px';
          metric.style.top =
            clamp(
              state.topY + (310 - p.z + gridShift(state)) * state.size - 40,
              30,
              state.ch - 46,
            ) + 'px';
        }
      });
  }
  // At the overview scale retain the shoreline as a spatial reference for inland edits.
  const frameBounds = () => island.bounds[state.range === 1 ? 0 : state.range];
  function fittedScale(box = frameBounds()) {
    const [a, b, l, u] = box;
    return Math.max(0.5, Math.min((state.cw - 94) / (b - a + 1), (state.ch - 80) / (u - l + 1)));
  }
  function frame(box) {
    const [a, b, l, u] = box,
      nx = b - a + 1,
      nz = u - l + 1;
    state.size = Math.min(65, fittedScale(box));
    state.left = (state.cw - nx * state.size) / 2 + 12 - (a - 321) * state.size;
    state.topY = (state.ch - nz * state.size) / 2 + 11 - (310 - u) * state.size;
    state.hover = state.measure = null;
    refresh();
  }
  function fit() {
    state.baseSize = fittedScale();
    frame(frameBounds());
  }
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      r = Math.min(2, window.devicePixelRatio || 1);
    if (!w || !h || (w === state.cw && h === state.ch && r === state.ratio)) return;
    const dx = state.cw / 2 - state.left,
      dy = state.ch / 2 - state.topY,
      oldSize = state.size;
    const first = !state.cw || !state.ch;
    state.cw = w;
    state.ch = h;
    state.ratio = r;
    canvas.width = Math.round(state.cw * state.ratio);
    canvas.height = Math.round(state.ch * state.ratio);
    if (first) {
      fit();
      return;
    }
    const factor = state.size / state.baseSize;
    state.baseSize = fittedScale();
    state.size = clamp(
      factor * state.baseSize,
      state.baseSize * 0.6,
      Math.max(65, state.baseSize * 4),
    );
    state.left = state.cw / 2 - (dx * state.size) / oldSize;
    state.topY = state.ch / 2 - (dy * state.size) / oldSize;
    refresh();
  }
  function setRange() {
    state.range = $('extent').selectedIndex;
    rangeInfo();
    fit();
  }
  function rangeInfo() {
    const [a, b, l, u] = gridBounds(island.bounds[state.range], gridShift(state));
    $('dims').textContent = b - a + 1 + ' × ' + (u - l + 1) + ' 格';
    $('bounds').textContent =
      gridNames[+usesFloor(state)] + '　X ' + a + '–' + b + '　Z ' + l + '–' + u;
    $('dims').title = '外框尺寸包含海岸或固定用地，实际可用范围以画布为准';
  }
  function zoom(k, x = state.cw / 2, y = state.ch / 2) {
    const q =
      clamp(state.size * k, state.baseSize * 0.6, Math.max(65, state.baseSize * 4)) / state.size;
    state.left = x - (x - state.left) * q;
    state.topY = y - (y - state.topY) * q;
    state.size *= q;
    refresh();
  }
  function select(id, n) {
    buttons(id).forEach((b, i) => {
      b.classList.toggle('on', i === n);
      b.setAttribute('aria-pressed', String(i === n));
    });
  }
  function tools() {
    if (!state.draft && !state.review && !state.drag && !state.preview?.busy())
      controller.checks.issues();
    rangeInfo();

    select('toolbox', toolbar.indexOf(mapTools[state.tool]));
    $('sample').hidden = state.board.guide !== 'town' || !sheet().labels.length;
    $('brush').disabled = ![0, 2, 7].includes(state.tool);
    $('widthText').textContent = '笔宽 ' + $('brush').value + ' 格';
    $('hint').textContent = [
      '拖动绘制',
      '从一角拖到对角',
      state.mode === 'mountain' ? '擦除手绘层高，恢复原高度' : '擦除当前工具对应的内容',
      '单击添加标注，点已有标注可修改或删除',
      '拖动测量两格中心的距离',
      '拖动画布平移',
      '单击取样后继续绘制',
      '拖出直线　按住 Shift 限制为水平或竖直',
      circleHint,
    ][state.tool];
    canvas.style.cursor = state.tool === 5 ? 'grab' : state.tool === 3 ? 'text' : 'crosshair';
    controller.construction.render();
    if (handlingItems(state)) canvas.style.cursor = state.placement ? 'crosshair' : 'default';
    refresh();
  }
  function changeTool(n) {
    if (state.drag) return;
    if (state.review || state.selecting || state.draft) return;
    const drawing = [1, 2, 6, 7, circleTool].includes(n);
    if ((state.mode === 'items' || state.action === 'move') && drawing) return;
    if (n !== 0) controller.placement.reset();
    if (state.action === 'trim' && drawing) state.action = 'draw';
    if (n === 6 && [0, 1, 7, circleTool].includes(state.tool)) state.lastPaintTool = state.tool;
    state.tool = n;
    if (mapTools[n].pen !== undefined) controller.inspector?.activate('edit');
    state.measure = null;
    state.hover = null;
    tools();
  }
  buttons('toolbox').forEach(
    (b, i) => (b.onclick = () => changeTool(mapTools.indexOf(toolbar[i]))),
  );
  $('extent').onchange = setRange;
  $('brush').oninput = () => {
    $('widthText').textContent = '笔宽 ' + $('brush').value + ' 格';
    refresh();
  };
  for (let k of ['limit', 'outline']) $(k).onchange = refresh;
  $('original').onchange = tools;
  for (const id of ['heightMarks', 'heightMarks3']) {
    $(id).onchange = () => {
      state.heightMarks = $(id).checked;
      $('heightMarks').checked = $('heightMarks3').checked = state.heightMarks;
      if (state.in3D) state.preview.redraw();
      else refresh();
    };
  }
  $('plus').onclick = () => zoom(1.45);
  $('minus').onclick = () => zoom(1 / 1.45);
  $('fit').onclick = fit;
  $('undo').onclick = () => travel(true);
  $('redo').onclick = () => travel(false);
  $('delete').onclick = () => {
    if (controller.projects.blocked()) return;
    if (state.board.stack.layers.some((l) => l.locked))
      return flash('请先解锁全部图层，再清空蓝图');
    editLayers(newStack(), fresh());
    flash('已清空蓝图，可撤销');
  };

  Object.assign(controller, attachMapInput(controller, { canvas, changeTool, zoom }));
  controller.lots = attachLots(controller);
  controller.projects = attachProjects(controller, restore);
  attachFiles(controller);
  setRange();
  tools();
  resize();
  controller.projects.notify();
  new window.ResizeObserver(resize).observe($('stage'));
  return controller;
}
