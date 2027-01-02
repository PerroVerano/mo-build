import { placePopup } from '../ui/menus.js';
import {
  currentLayer,
  layerOf,
  layerSteps,
  selectLayer,
  addLayer,
  renameLayer,
  renameStep,
  toggleLock,
  reorderLayer,
  mergeDown,
  moveSteps,
  discardSteps,
  stepAt,
  maxLayers,
} from '../../core/layers.js';
import { unionBounds } from '../../core/steps.js';
import { planWithout } from '../../core/project.js';
import { covers, itemKey } from '../../core/construction.js';
import { idx } from '../../core/island.js';
import { ownerAt } from '../../core/components.js';
import { cellAt } from '../../core/grid.js';
import { control } from '../controls.js';
import { icon } from '../icons.js';
import { layerList } from './list.js';
import { layerPreview } from './preview.js';
import { traceSteps } from './highlight.js';

export function attachLayers(editor) {
  const { state, $, document, projects, flash, editLayers, requestName, confirmRemoval } = editor;
  const stack = () => state.board.stack;
  const list = $('layerList'),
    panel = $('layerPanel');
  const expanded = new Set(),
    limits = new Map();
  let selection = new Set(),
    anchor,
    previous,
    board;
  const { eye, timeline, exitPreview } = layerPreview(editor, render, { expanded, limits });
  const build = layerList(editor, {
    activate,
    rename,
    menu,
    lock,
    expand,
    chooseStep,
    stepMenu,
    renameEntry,
    highlight,
    dropSteps,
    reorder,
    eye,
    timeline,
    more(id, n) {
      (state.review?.layers?.limits ?? limits).set(id, n + 60);
      render(true);
    },
  });
  function highlight(steps) {
    if (steps?.length && !projects.blocked()) state.layerHighlight = traceSteps(state.board, steps);
    else if (state.layerHighlight) state.layerHighlight = null;
    else return;
    if (state.in3D) state.preview.redraw();
    else editor.refresh();
  }
  function jumpTo(selector) {
    const row = list.querySelector(selector);
    if (row) row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function syncSelection() {
    const layer = currentLayer(stack());
    const review = state.review?.layers;
    const playing = review?.at != null;
    const step = playing && stack().steps[review.at - 1];
    const active = $('activeLayer');
    active.querySelector('span').textContent = layer.name;
    active.title = '当前图层 · ' + layer.name + (layer.locked ? '（已锁定）' : '') + '　点击定位';
    active.setAttribute('aria-label', active.title);
    active.classList.toggle('locked', layer.locked);
    active.querySelector('.icon').outerHTML = icon(layer.locked ? 'lock' : 'layers');
    for (const row of list.querySelectorAll('.layer-row')) {
      const selected = Number(row.dataset.layer) === (playing ? step?.layer : layer.id);
      row.classList.toggle('current', selected);
      row.querySelector('.choose-layer').setAttribute('aria-pressed', String(selected));
    }
    for (const row of list.querySelectorAll('.step-row')) {
      const id = Number(row.dataset.step);
      const selected = review ? step?.id === id : selection.has(id);
      row.classList.toggle('current', selected);
      row.querySelector('.choose-step').setAttribute('aria-pressed', String(selected));
    }
    $('stepSelection').hidden = !selection.size || !!state.review;
    $('selectedStepCount').textContent = '已选 ' + selection.size + ' 步';
    $('deleteSelectedSteps').disabled = $('moveSelectedSteps').disabled = layer.locked;
  }
  function showStep(step, opened, pages) {
    const group = layerSteps(stack(), step.layer);
    opened.add(step.layer);
    pages.set(
      step.layer,
      Math.max(pages.get(step.layer) ?? 60, group.length - group.indexOf(step)),
    );
  }
  function render(force = false, follow) {
    const data = stack();
    if (!force && data === previous && state.board === board) return;
    highlight();
    if (board !== state.board) {
      expanded.clear();
      limits.clear();
      board = state.board;
      list.scrollTop = 0;
    }
    if (previous !== data) {
      selection.clear();
      anchor = null;
    }
    previous = data;
    $('layerCount').textContent = data.layers.length;
    $('newLayer').disabled = data.layers.length >= maxLayers;
    const top = list.scrollTop;
    const review = state.review?.layers;
    const opened = review?.expanded ?? expanded,
      pages = review?.limits ?? limits;
    if (follow) showStep(follow, opened, pages);
    build(opened, pages);
    list.scrollTop = top;
    syncSelection();
    if (follow) jumpTo('[data-step="' + follow.id + '"]');
  }
  function activate(id) {
    if (projects.blocked()) return;
    selection.clear();
    anchor = null;
    if (stack().active !== id) {
      state.board.stack = previous = selectLayer(stack(), id);
      state.revision++;
      state.forecastIssue = state.hover = null;
      editor.placement.reset();
      editor.tools();
      if (state.in3D) state.preview.redraw();
    }
    syncSelection();
  }
  function expand(id) {
    const opened = state.review?.layers?.expanded ?? expanded;
    if (opened.has(id)) {
      opened.delete(id);
      if (!state.review && id === stack().active) selection.clear();
    } else opened.add(id);
    render(true);
  }
  function change(fn) {
    if (projects.blocked()) return;
    try {
      const next = fn();
      editLayers(next);
      jumpTo('.layer-row.current');
    } catch (error) {
      flash(error.message);
    }
  }
  function create(ids) {
    if (projects.blocked()) return;
    editor.showDock(true, 'layers');
    const names = new Set(stack().layers.map((l) => l.name));
    let n = 1;
    while (names.has('图层 ' + n)) n++;
    requestName(
      '新建图层',
      '图层 ' + n,
      (name) => {
        let next = addLayer(stack(), name);
        if (ids) {
          next = moveSteps(next, ids, next.active);
          expanded.add(next.active);
        }
        editLayers(next);
        jumpTo('.layer-row.current');
      },
      '创建',
    );
  }
  function rename(id) {
    if (projects.blocked()) return;
    requestName('重命名图层', layerOf(stack(), id).name, (name) =>
      editLayers(renameLayer(stack(), id, name)),
    );
  }
  function lock(id) {
    change(() => toggleLock(stack(), id));
  }
  function reorder(id, index) {
    change(() => reorderLayer(stack(), id, index));
  }
  function locate(bounds) {
    if (!bounds || state.drag || state.preview?.busy()) return;
    if (!state.review) editor.hideOverlay();
    const [a, b, l, u] = bounds;
    const frame = [a - 3, b + 3, l - 3, u + 3];
    if (state.in3D) state.preview.frame(frame);
    else editor.frame(frame);
  }
  function chooseStep(step, e) {
    if (state.review?.layers) return locate(step.bounds);
    if (projects.blocked()) return;
    if (step.layer !== stack().active) activate(step.layer);
    if (e.shiftKey && anchor) {
      const steps = layerSteps(stack(), step.layer);
      const from = steps.findIndex((s) => s.id === anchor);
      const to = steps.indexOf(step);
      selection = new Set(steps.slice(Math.min(from, to), Math.max(from, to) + 1).map((s) => s.id));
    } else {
      if (e.ctrlKey || e.metaKey) {
        if (selection.has(step.id)) selection.delete(step.id);
        else selection.add(step.id);
      } else {
        selection = new Set([step.id]);
        locate(step.bounds);
      }
      anchor = step.id;
    }
    syncSelection();
  }
  function move(ids, destination) {
    change(() => {
      const next = moveSteps(stack(), ids, destination);
      expanded.add(destination);
      return next;
    });
  }
  function dropSteps(id, destination) {
    const ids = selection.has(id) ? selection : new Set([id]);
    move(ids, destination);
  }
  function destinations() {
    if (!selection.size || projects.blocked() || currentLayer(stack()).locked) return;
    $('moveStepsHeading').textContent = '移动 ' + selection.size + ' 个步骤';
    const choices = stack()
      .layers.filter((l) => l.id !== stack().active)
      .map((l) => {
        const btn = control(
          document,
          l.locked ? 'lock' : 'layers',
          l.name,
          () => {
            $('moveStepsDialog').close();
            move(selection, l.id);
          },
          l.name,
        );
        btn.disabled = l.locked;
        return btn;
      });
    $('layerDestinations').replaceChildren(...choices);
    $('stepsToNewLayer').disabled = stack().layers.length >= maxLayers;
    $('moveStepsDialog').showModal();
  }
  function selectedSteps() {
    return stack().steps.filter((s) => selection.has(s.id));
  }
  function renameEntry(step) {
    if (!step || projects.blocked() || layerOf(stack(), step.layer).locked) return;
    requestName('重命名步骤', step.title, (title) =>
      editLayers(renameStep(stack(), step.id, title)),
    );
  }
  function stepMenu(step, e) {
    if (projects.blocked()) return;
    if (!selection.has(step.id)) {
      activate(step.layer);
      selection.add(step.id);
      anchor = step.id;
      syncSelection();
    }
    const locked = currentLayer(stack()).locked;
    $('renameStep').disabled = locked || selection.size !== 1;
    $('reviewStep').disabled = selection.size !== 1;
    $('transferSteps').disabled = $('removeSteps').disabled = locked;
    showMenu($('stepMenu'), e);
  }
  function remove(ids, layer) {
    if (projects.blocked()) return;
    try {
      const next = discardSteps(stack(), ids, layer?.id);
      if (!ids.size) return editLayers(next);
      const plan = planWithout(editor.island, state.board, ids, $('original').checked);
      const title = layer
        ? '删除图层「' + layer.name + '」？'
        : '删除选中的 ' + ids.size + ' 个步骤？';
      confirmRemoval(title, '将一并撤掉这些步骤对蓝图的修改。删除后可撤销。', () =>
        editLayers(next, plan),
      );
    } catch (error) {
      flash('无法删除。' + error.message);
    }
  }
  function menu(id, e) {
    if (projects.blocked()) return;
    activate(id);
    const s = stack(),
      l = layerOf(s, id);
    const index = s.layers.indexOf(l),
      next = s.layers[index + 1];

    $('layerMenuName').textContent = l.name;
    $('locateLayer').disabled = !layerSteps(s, id).length;
    $('soloLayer').disabled = s.layers.length === 1;
    $('raiseLayer').disabled = index === 0;
    $('lowerLayer').disabled = !next;
    $('mergeLayer').disabled = !next || l.locked || next.locked;
    $('deleteLayer').disabled = s.layers.length === 1 || l.locked;
    showMenu($('layerMenu'), e);
  }
  function showMenu(pop, e) {
    const rect = $('layerOptions').getBoundingClientRect();
    pop.showPopover();
    placePopup(pop, e?.clientX ?? rect.right, e?.clientY ?? rect.bottom);
  }
  function reveal(step) {
    if (projects.blocked()) return;
    editor.showDock(true, 'layers');
    const active = step?.layer ?? stack().active;
    if (step) {
      activate(active);
      showStep(step, expanded, limits);
      anchor = step.id;
      selection.add(step.id);
    }
    if (layerSteps(stack(), active).length) expanded.add(active);
    render(true);
    jumpTo(step ? '[data-step="' + step.id + '"]' : '.layer-row.current');
  }
  function stepForCell(p) {
    const data = stack(),
      plan = state.board.plan;
    const terrain = p.world ? cellAt(...p.world) : p;
    const floor = p.world ? cellAt(...p.world, 0.5) : p;
    const box = ownerAt(plan, terrain.x, terrain.z);
    const crossing = plan.structures.find((s) => covers(s, p));
    const obj = plan.items.find((o) => covers(o, p));
    const at = (key, q) => stepAt(data, key, idx(q.x, q.z));
    const candidates = {
      part: box && stepAt(data, 'instances', box.id),
      item: crossing
        ? stepAt(data, 'structures', itemKey(crossing))
        : obj && stepAt(data, 'items', itemKey(obj)),
      label: at('labels', terrain),
      mountain: at('height', terrain),
      river: at('water', terrain),
      zone: at('zone', floor),
      road: at('road', floor),
      stamp: at('print', floor),
    };
    const key =
      state.tool === 3
        ? 'label'
        : state.mode === 'items' || state.action === 'move'
          ? 'item'
          : state.mode === 'road'
            ? state.surface
            : state.mode;
    return (
      candidates.part ||
      candidates[key] ||
      Object.values(candidates)
        .filter(Boolean)
        .sort((a, b) => b.id - a.id)[0]
    );
  }
  $('activeLayer').onclick = () => reveal();
  $('newLayer').onclick = () => create();
  $('layerOptions').onclick = () => menu(stack().active);
  $('renameLayer').onclick = () => rename(stack().active);
  $('locateLayer').onclick = () =>
    locate(unionBounds(layerSteps(stack(), stack().active).map((s) => s.bounds)));
  $('soloLayer').onclick = () => eye(stack().active, true);
  const index = () => stack().layers.indexOf(currentLayer(stack()));
  $('raiseLayer').onclick = () => reorder(stack().active, index() - 1);
  $('lowerLayer').onclick = () => reorder(stack().active, index() + 1);
  $('mergeLayer').onclick = () => change(() => mergeDown(stack(), stack().active));
  $('deleteLayer').onclick = () =>
    remove(new Set(layerSteps(stack(), stack().active).map((s) => s.id)), currentLayer(stack()));
  $('renameStep').onclick = () => renameEntry(selectedSteps()[0]);
  $('locateStep').onclick = () => locate(unionBounds(selectedSteps().map((s) => s.bounds)));
  $('reviewStep').onclick = () => timeline(stack().steps.indexOf(selectedSteps()[0]) + 1);
  $('transferSteps').onclick = destinations;
  $('removeSteps').onclick = $('deleteSelectedSteps').onclick = () => remove(new Set(selection));
  $('clearStepSelection').onclick = () => {
    selection.clear();
    anchor = null;
    syncSelection();
  };
  $('moveSelectedSteps').onclick = destinations;
  $('stepsToNewLayer').onclick = () => {
    $('moveStepsDialog').close();
    create(new Set(selection));
  };
  panel.onkeydown = (e) => {
    if (projects.blocked()) return;
    if (e.key === 'Escape' && selection.size) {
      e.stopPropagation();
      $('clearStepSelection').click();
    }
    if (e.target.closest('.choose-step')) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        e.stopPropagation();
        const id = Number(e.target.closest('.step-row').dataset.step);
        const step = stack().steps.find((s) => s.id === id);
        activate(step.layer);
        selection = new Set(layerSteps(stack(), step.layer).map((s) => s.id));
        anchor = id;
        syncSelection();
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && selection.size) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) $('deleteSelectedSteps').click();
      }
    }
    if (e.key === 'F2') {
      e.preventDefault();
      if (selection.size === 1) renameEntry(selectedSteps()[0]);
      else if (!selection.size) rename(stack().active);
    }
  };
  return { render, exitPreview, stepForCell, reveal };
}
