import { itemPosition } from '../../core/construction.js';
import { control } from '../controls.js';
import { creditTitle } from '../credits.js';
import { eachChange, stepObjects } from '../../core/steps.js';
import { W, H } from '../../core/island.js';

const symbols = {
  road: 'ground',
  stamp: 'brush',
  zone: 'rect',
  mountain: 'hill',
  river: 'river',
  item: 'cube',
  structure: 'build',
  label: 'text',
  part: 'part',
  detach: 'layers',
  agent: 'agent',
  layout: 'sheet',
  terrainImport: 'map',
};
const colors = ['#8ab8ff', '#6fe0bd', '#c3a7ff', '#f7c07a', '#f69ba8', '#83d9ec'];

// Thumbnails mark the actual painted squares against the same shoreline, so
// two groups on opposite sides of an island remain recognisable when folded.
export function createThumbnails({ document, island }) {
  const base = document.createElement('canvas');
  base.width = W;
  base.height = H;
  const c = base.getContext('2d');
  let source;
  const cache = new WeakMap();
  return function thumbnail(layer, steps, sites) {
    const old = cache.get(layer);
    if (old && old.steps.length === steps.length && old.steps.every((s, i) => s === steps[i]))
      return old.canvas;
    if (source !== island.shapes) {
      source = island.shapes;
      c.fillStyle = '#151d28';
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#455467';
      for (let i = 0; i < W * H; i++) if (source[3 * i]) c.fillRect(i % W, Math.floor(i / W), 1, 1);
    }
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d');
    ctx.drawImage(base, 0, 0);
    ctx.fillStyle = colors[(layer.id - 1) % colors.length];
    for (const s of steps) {
      const [x, x2, z, z2] = s.bounds;
      if (s.delta.instances) {
        for (const box of sites.get(s)) ctx.fillRect(box.x - 321, 310 - box.z, box.w, box.d);
      } else if (x2 - x < 9 && z2 - z < 9) ctx.fillRect(x - 325, 306 - z2, x2 - x + 9, z2 - z + 9);
      else
        eachChange(s.delta, (key, i) => {
          if (key === 'items' || key === 'structures') {
            const { x, z } = itemPosition(i);
            ctx.fillRect(x - 321, 310 - z, 8, 8);
            return;
          }
          const side = key === 'labels' ? 8 : 2;
          ctx.fillRect(i % W, Math.floor(i / W), side, side);
        });
    }
    cache.set(layer, { steps, canvas });
    return canvas;
  };
}

export function layerList(editor, actions) {
  const { document, state, $ } = editor;
  const thumbnail = createThumbnails(editor);
  const make = (tag, className) => {
    const el = document.createElement(tag);
    el.className = className;
    return el;
  };
  const btn = (name, title, action, text) => control(document, name, title, action, text);
  const root = $('layerList');
  let dragged;
  function highlightOnHover(el, steps) {
    el.onpointerenter = () => {
      if (!dragged) actions.highlight(steps);
    };
    el.onpointerleave = () => actions.highlight();
  }
  function enableDrag(el, data) {
    el.draggable = true;
    el.ondragstart = (e) => {
      if (editor.projects.blocked()) {
        e.preventDefault();
        return;
      }
      actions.highlight();
      dragged = data;
      e.dataTransfer.setData('application/x-mobuild-layer', String(data.id));
      e.dataTransfer.effectAllowed = 'move';
      el.classList.add('dragging');
    };
    el.ondragend = () => {
      dragged = null;
      el.classList.remove('dragging');
      for (const el of root.querySelectorAll('[data-drop]')) delete el.dataset.drop;
    };
  }
  function target(row, layer, index) {
    row.ondragover = (e) => {
      if (!dragged || (!dragged.step && dragged.id === layer.id)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const from = state.board.stack.layers.findIndex((l) => l.id === dragged.id);
      row.dataset.drop = dragged.step ? 'into' : from > index ? 'before' : 'after';
    };
    row.ondragleave = (e) => {
      if (!row.contains(e.relatedTarget)) delete row.dataset.drop;
    };
    row.ondrop = (e) => {
      if (!dragged) return;
      e.preventDefault();
      delete row.dataset.drop;
      const data = dragged;
      dragged = null;
      if (data.step) actions.dropSteps(data.id, layer.id);
      else actions.reorder(data.id, index);
    };
  }
  function stepRow(step, n, locked, review) {
    const row = make('div', 'step-row');
    row.dataset.step = step.id;
    const [x, a, z, b] = step.bounds;
    const coords = 'X ' + x + (x === a ? '' : '–' + a) + '　Z ' + z + (z === b ? '' : '–' + b);
    const name = btn(
      symbols[step.kind],
      step.title +
        '\n' +
        coords +
        (step.origin ? '\n' + creditTitle(step.origin.name, step.origin) : ''),
      (e) => actions.chooseStep(step, e),
      step.title,
    );
    name.className = 'choose-step';
    if (!review) highlightOnHover(name, [step]);
    if (!review && !locked) {
      enableDrag(name, { step: true, id: step.id });
      name.ondblclick = () => actions.renameEntry(step);
    }
    const clock = btn('clock', '回看到这一步', () => actions.timeline(n + 1));
    clock.classList.toggle('on', review?.at === n + 1);
    row.classList.toggle('later', review?.at != null && n >= review.at);
    row.append(name, clock);
    row.oncontextmenu = (e) => {
      e.preventDefault();
      if (!review) actions.stepMenu(step, e);
    };
    return row;
  }
  function build(expanded, limits) {
    const { stack } = state.board;
    const review = state.review?.layers;
    const sites = stepObjects(state.board.plan, stack.steps, 'instances');
    const groups = new Map(stack.layers.map((l) => [l.id, []]));
    const order = new Map();
    stack.steps.forEach((s, i) => {
      groups.get(s.layer).push(s);
      order.set(s, i);
    });
    const rows = [];
    stack.layers.forEach((layer, index) => {
      const { id, name, locked } = layer;
      const steps = groups.get(id);
      const opened = expanded.has(id),
        visible = !review?.hidden.has(id);
      const item = make('div', 'layer-item');
      const row = make('div', 'layer-row');
      row.dataset.layer = id;
      row.classList.toggle('muted', !visible);
      const eye = btn(
        visible ? 'eye' : 'hiddenEye',
        (visible ? '隐藏' : '显示') + '「' + name + '」',
        (e) => actions.eye(id, e.altKey),
      );
      eye.title += ' · Alt 单击只看此层';
      eye.className = 'layer-eye';
      eye.setAttribute('aria-pressed', String(visible));
      const arrow = btn(
        opened ? 'down' : 'right',
        (opened ? '收起' : '展开') + name + '的步骤',
        () => actions.expand(id),
      );
      arrow.className = 'layer-fold';
      arrow.setAttribute('aria-expanded', String(opened));
      arrow.disabled = !steps.length;
      const choose = btn(
        null,
        name + ' · ' + steps.length + ' 步',
        () => actions.activate(id),
        name,
      );
      choose.className = 'choose-layer';
      choose.prepend(thumbnail(layer, steps, sites));
      choose.ondblclick = () => actions.rename(id);
      const count = make('small', 'layer-size');
      count.textContent = steps.length;
      count.title = steps.length + ' 步';
      choose.append(count);
      const lock = btn(
        locked ? 'lock' : 'unlock',
        (locked ? '解锁' : '锁定') + '「' + name + '」',
        () => actions.lock(id),
      );
      lock.className = 'layer-lock';
      lock.setAttribute('aria-pressed', String(locked));
      lock.disabled = !!review;
      if (!review) {
        highlightOnHover(choose, steps);
        enableDrag(choose, { id });
        target(row, layer, index);
        row.oncontextmenu = (e) => {
          e.preventDefault();
          actions.menu(id, e);
        };
      }
      row.append(eye, arrow, choose, lock);
      item.append(row);
      if (opened && steps.length) {
        const list = make('div', 'step-list');
        const limit = limits.get(id) ?? 60;
        // Recent work is nearest the group header. Timeline still runs from
        // oldest to newest across all groups, even after a reorganisation.
        for (let i = steps.length - 1; i >= Math.max(steps.length - limit, 0); i--) {
          const s = steps[i];
          list.append(stepRow(s, order.get(s), locked, review));
        }
        if (steps.length > limit)
          list.append(
            btn(
              'down',
              '显示更早的步骤',
              () => actions.more(id, limit),
              '更早的步骤 (' + (steps.length - limit) + ')',
            ),
          );
        item.append(list);
      }
      rows.push(item);
    });
    root.replaceChildren(...rows);
  }
  return build;
}
