import { tableSurface } from '../core/habitats/surface.js';
import { contains, ownerAt } from '../core/components.js';
import { hasMarker } from '../core/structure-markers.js';
import {
  isStructure,
  structureName,
  structureBounds,
  structureCenter,
} from '../core/structures.js';
import { covers, definitions, dimensions, itemKey } from '../core/construction.js';
import { cellAt, FLOOR_OFFSET, gridNames, gridShift, positioned, usesFloor } from '../core/grid.js';
import { idx } from '../core/island.js';
import { lockAt, stepAt } from '../core/layers.js';
import { control } from './controls.js';
import { icon } from './icons.js';
import { clamp, note } from './map/index.js';

// Native contextmenu can precede or follow pointerup. The canvas owns the
// gesture until release so a pan never opens a menu, even on returning to start.
export function canvasGesture(editor, canvas, show) {
  let handled = false,
    x,
    y;
  canvas.oncontextmenu = (e) => {
    e.preventDefault();
    if (!handled) show(e);
    handled = false;
  };
  function begin(e) {
    x = e.clientX;
    y = e.clientY;
    handled =
      e.button === 2 ||
      (e.button === 0 && e.ctrlKey && editor.window.navigator?.platform.includes('Mac'));
    if (handled) editor.cellMenu?.close();
    return handled;
  }
  const near = (e) => Math.hypot(e.clientX - x, e.clientY - y) < 4;
  // An out-and-back motion may arrive as one pointermove in a single frame.
  const nearStart = (e) => near(e) && (e.getCoalescedEvents?.() ?? []).every(near);
  return { begin, nearStart };
}

export function attachCanvasMenu(editor) {
  const { $, state, document, window, map, placement, partUI, layers, construction } = editor;
  const menu = $('context'),
    list = $('contextActions');
  const open = () => menu.matches(':popover-open');
  const close = () => {
    if (open()) menu.hidePopover();
  };
  const busy = () => state.drag || state.preview?.busy() || state.placement?.pressed;
  const separator = () => list.append(document.createElement('hr'));

  function title(symbol, name, detail = '', issue = '') {
    const head = $('cellTitle');
    head.innerHTML = icon(symbol);
    const label = document.createElement('span');
    label.textContent = label.title = name;
    head.append(label);
    if (detail) {
      const size = document.createElement('small');
      size.textContent = detail;
      head.append(size);
    }
    $('contextIssue').textContent = issue;
    $('contextIssue').hidden = !issue;
  }

  // Delegate to the same commands as the inspectors, including disabled states.
  function action(symbol, label, run, { key, disabled, id, tone } = {}) {
    const target = typeof run === 'string' ? $(run) : null;
    const button = control(
      document,
      symbol,
      label,
      () => {
        if (!open() || busy()) return;
        close();
        if (target) target.click();
        else run();
      },
      label,
    );
    button.removeAttribute('title');
    if (target?.type === 'checkbox') {
      button.setAttribute('role', 'menuitemcheckbox');
      button.setAttribute('aria-checked', String(target.checked));
      if (target.checked) button.insertAdjacentHTML('beforeend', icon('check'));
    } else button.setAttribute('role', 'menuitem');
    button.tabIndex = -1;
    button.disabled = !!(disabled || target?.disabled);
    if (id) button.id = id;
    if (tone) button.className = tone;
    if (key) {
      const kbd = document.createElement('kbd');
      kbd.textContent = key;
      button.append(kbd);
    }
    list.append(button);
  }
  function reveal(step) {
    action('layers', '在图层中显示', () => layers.reveal(step), {
      id: 'revealStep',
      disabled: !step,
    });
  }
  function draftMenu(d, p) {
    const invalid = $('confirmPart').disabled;
    title(
      'part',
      d.name,
      d.w + ' × ' + d.d,
      invalid || d.result?.covering ? $('partStatus').textContent : '',
    );
    if (p && !contains(d, p.x, p.z)) action('move', '将组件中心移到此处', () => partUI.aim(p));
    action('check', d.move ? '确认移动' : '放置组件', 'confirmPart', { key: 'F', tone: 'accept' });
    separator();
    if (d.part.habitat) action('grid', '调整布景与检查', 'adjustHabitat');
    action('rotate', '旋转 90°', 'rotatePart', { key: 'E' });
    action('plus', '整体升高一层', 'raisePart');
    action('minus', '整体降低一层', 'lowerPart');
    action('layers', '覆盖已有规划', 'partCover');
    action('locate', '定位组件', 'focusPart');
    separator();
    action('close', d.move ? '取消移动' : '取消放置', 'cancelPart');
  }
  function instanceMenu(box, p) {
    const lock = lockAt(state.board.stack, 'instances', box.id);
    title('part', box.name, box.w + ' × ' + box.d, lock);
    const select = (id) => () => {
      partUI.select(box, false);
      $(id).click();
    };
    if (box.habitat) action('grid', '调整布景与检查', select('editHabitat'));
    const move = select('movePart');
    action('move', '移动组件', move, { disabled: lock });
    action(
      'rotate',
      '旋转 90°',
      () => {
        move();
        if (state.draft) $('rotatePart').click();
      },
      { disabled: lock },
    );
    action('copy', '复制组件', select('copyPart'), { disabled: lockAt(state.board.stack) });
    action('save', '存入组件库…', select('keepInstance'));
    action('build', '分步建设此组件', select('buildInstance'));
    separator();
    reveal(stepAt(state.board.stack, 'instances', box.id));
    sample(p);
    action('locate', '定位组件', () => partUI.focus(box));
    if (state.in3D) locate2D(p);
    separator();
    action('trim', '拆开组件', select('detachPart'), { disabled: lock });
    action('trash', '移除并恢复原布局', select('removePart'), { disabled: lock, tone: 'danger' });
  }

  // Loose crossings can come from a detached part or an AI proposal.
  // Removing the model never fills the river or changes the cliff beneath it.
  function structureMenu(s, p) {
    const { plan, stack } = state.board;
    const id = itemKey(s),
      lock = lockAt(stack, 'structures', id),
      name = structureName(s);
    title('build', name, dimensions(s).join(' × '), lock);
    const activate = () => {
      if (state.selectedPart) partUI.clear();
      construction.chooseMode('items');
    };
    const adjust = (rotate) => () => {
      activate();
      if (placement.pick(plan.structures.indexOf(s), structureCenter(s), true, true) && rotate)
        placement.rotate();
    };
    action('move', '移动、换款或调整尺寸', adjust(false), { id: 'moveStructure', disabled: lock });
    action('rotate', '旋转 90°', adjust(true), { id: 'turnStructure', disabled: lock });
    action(
      'copy',
      '再摆一件',
      () => {
        activate();
        placement.copy(s);
      },
      { id: 'copyStructure', disabled: lockAt(stack) },
    );
    separator();
    reveal(stepAt(stack, 'structures', id));
    sample(p);
    if (state.in3D) locate2D(p);
    else editLabel(p);
    separator();
    action(
      'trash',
      '收回' + name,
      () => {
        if (editor.projects.blocked() || state.board.plan !== plan || !plan.structures.includes(s))
          return;
        const before = editor.snapshot();
        plan.structures = plan.structures.filter((other) => other !== s);
        if (!editor.commit(before, 'structure', '收回' + name)) return;
        state.history.recent = structureBounds(s);
        editor.tools();
        if (state.in3D) state.preview.sync(false);
        editor.flash('已收回' + name + '，保留下方地形');
      },
      { id: 'collectStructure', disabled: lock, tone: 'danger' },
    );
  }

  function itemTitle(item, issue) {
    title(
      'cube',
      isStructure(item) ? structureName(item) : item.name || definitions.get(item.id).name,
      dimensions(item).join(' × '),
      issue,
    );
  }
  function placementMenu(d, p) {
    if (p) placement.hover(p);
    itemTitle(d.item, d.problem);
    const label =
      d.table !== undefined
        ? '布置台面…'
        : d.replacing
          ? '确认替换'
          : d.index < 0
            ? '放置物品'
            : '确认调整';
    action('check', label, 'placeItem', {
      key: 'F',
      tone: 'accept',
      disabled: !positioned(d.item) || d.problem,
    });
    action('rotate', '旋转 90°', 'turnItem', { key: 'E' });
    if (tableSurface(definitions.get(d.item.id))) action('grid', '布置台面…', 'editTable');
    if (d.index >= 0 && !isStructure(d.item)) action('search', '从物品库替换…', 'replaceItem');
    if (!$('collectItem').disabled)
      action('trash', '收回物品', 'collectItem', { key: 'R', tone: 'danger' });
    separator();
    action('close', d.replacing ? '取消替换' : d.index < 0 ? '取消放置' : '取消调整', 'cancelItem');
  }
  function itemMenu(item, index, p, picked) {
    const lock = placement.pickupProblem(item);
    itemTitle(item, lock);
    const activate = () => {
      if (state.selectedPart) partUI.clear();
      construction.chooseMode('items');
    };
    const edit = (id) => () => {
      activate();
      if (placement.pick(index, picked || p, !!id) && id) $(id).click();
    };
    if (tableSurface(definitions.get(item.id)))
      action('grid', '布置台面…', () => placement.editTable(index), {
        disabled: lock,
        id: 'contextTable',
      });
    action('marquee', '选中并继续框选', () => editor.multi.select(index));
    action('move', '移动物品', edit(), { disabled: lock });
    action('rotate', '旋转 90°', edit('turnItem'), { disabled: lock });
    action(
      'copy',
      '再摆一件',
      () => {
        activate();
        placement.copy(item);
      },
      { disabled: lockAt(state.board.stack) },
    );
    action('search', '从物品库替换…', edit('replaceItem'), { disabled: lock });
    separator();
    reveal(stepAt(state.board.stack, 'items', itemKey(item)));
    sample(p);
    if (state.in3D) locate2D(p);
    else editLabel(p);
    separator();
    action('trash', '收回物品', edit('collectItem'), { disabled: lock, tone: 'danger' });
  }

  function batchMenu(index) {
    const { selection, preview, source } = state.batch;
    const issue = [...selection].map((i) => placement.pickupProblem(source[i])).find(Boolean);
    title(
      'marquee',
      $('batchTitle').textContent,
      $('batchSize').textContent,
      issue || preview?.problem,
    );
    if (preview) {
      action('check', '确认放置', 'batchApply', { key: '↵', tone: 'accept' });
      action('rotate', '旋转 90°', 'batchRotate', { key: 'E' });
      action('close', '取消调整', 'batchCancel');
      return;
    }
    if (selection.has(index) && tableSurface(definitions.get(source[index].id)))
      action('grid', '布置台面…', () => placement.editTable(index), {
        id: 'contextTable',
        disabled: issue,
      });
    action('move', '移动所选家具', 'batchMove', { key: 'M', disabled: issue });
    action('rotate', '旋转 90°', 'batchRotate', { key: 'E', disabled: issue });
    action('copy', '复制所选家具', 'batchCopy', { disabled: issue });
    if (!$('batchGroup').hidden) action('group', '编组', 'batchGroup', { disabled: issue });
    if (!$('batchUngroup').hidden)
      action('ungroup', '取消编组', 'batchUngroup', { disabled: issue });
    separator();
    action('trash', '删除所选家具', 'batchDelete', { tone: 'danger', disabled: issue });
    action('close', '取消选择', 'batchCancel');
  }

  function sample(p) {
    const { lock, ti } = map.surfaceAt(p);
    action('dropper', '从此处取样', () => editor.sampleAt(p), {
      id: 'sampleCell',
      disabled: lock || ti < 0,
    });
  }
  function editLabel(p) {
    const { terrain, lock } = map.surfaceAt(p);
    const writable = map.writable(terrain.x, terrain.z);
    const label = state.board.plan.labels[editor.labelIndex(terrain)];
    const { x, z } = label ?? terrain;
    action('text', label ? '编辑标注…' : '添加标注…', () => editor.editLabel(terrain), {
      id: 'labelCell',
      disabled: lock || (!label && !writable) || lockAt(state.board.stack, 'labels', idx(x, z)),
    });
  }
  function locate2D(p) {
    action('plan', '在 2D 中定位', () => editor.switchMode(false, p));
  }
  function groundMenu(p) {
    title('grid', gridNames[+usesFloor(state)], note(p));
    const floor = cellAt(...p.world, FLOOR_OFFSET);
    if (hasMarker(state.board.plan, floor.x, floor.z)) {
      const lock = lockAt(state.board.stack, 'zone', idx(floor.x, floor.z));
      for (const [kind, label] of [
        ['bridge', '桥梁'],
        ['ramp', '坡道'],
      ])
        action(
          'build',
          '预览转为' + label,
          () => {
            if (state.selectedPart) partUI.clear();
            construction.chooseMode('items');
            placement.convert(kind, floor);
          },
          { id: 'convert' + kind, disabled: lock },
        );
      separator();
    }
    sample(p);
    if (!state.in3D) editLabel(p);
    action('cube', '打开物品库…', () => {
      construction.chooseMode('items');
      $('openItems').click();
    });
    action('marquee', '框选家具', () => editor.multi.start(), { key: 'V' });
    action('rect', '框选创建组件', 'capturePart');
    reveal(layers.stepForCell(p));
    separator();
    if (state.in3D) {
      locate2D(p);
      action('compass', '拉近到此处', () => state.preview.paintControls.zoomAt(p));
    } else {
      action('locate', '居中显示', () => editor.center(p, false), { id: 'centerCell' });
      action('compass', '放大到此处', () => editor.center(p, true), { id: 'focusCell' });
    }
  }

  function populate(p, picked) {
    if (state.review || state.selecting) {
      title('scope', state.selecting ? '框选区域' : state.review.layers ? '图层预览' : '方案预览');
      if (state.selecting) action('close', '取消框选', 'stopSelect');
      else action('close', '退出预览', () => editor.agent.finishReview(false));
      return;
    }
    if (state.draft) return draftMenu(state.draft, p);
    if (state.placement) return placementMenu(state.placement, p);
    const plan = state.board.plan;
    const index = picked?.itemIndex ?? placement.at(p);
    const item = plan.items[index];
    if (
      state.batch?.preview ||
      (state.batch?.selection.size && (!item || state.batch.selection.has(index)))
    )
      return batchMenu(index);
    // A 3D face can project over a different group. Resolve its owner on
    // the ground from the item's actual footprint, not the tile behind it.
    if (picked) {
      const [w, d] = dimensions(item);
      const world = [item.x + FLOOR_OFFSET + w / 2, item.z - FLOOR_OFFSET + d / 2];
      p = { ...cellAt(...world, gridShift(state)), world };
    }
    const terrain = p && cellAt(...p.world);
    const box = terrain && ownerAt(plan, terrain.x, terrain.z);
    if (box) return instanceMenu(box, p);
    const structure = p && (state.in3D ? p.structure : plan.structures.find((s) => covers(s, p)));
    if (structure) return structureMenu(structure, p);
    if (item?.groupId) {
      editor.multi.select(index);
      if (state.batch?.selection.has(index)) return batchMenu(index);
    }
    if (item) return itemMenu(item, index, p, picked);
    if (p && map.inside(p.x, p.z, 3)) return groundMenu(p);
    title('map', state.board.name);
    action('fit', '查看全岛', state.in3D ? 'home3' : 'fit', { key: '0' });
    action('grid', '切换格网', 'toggleGrid', { key: 'G' });
    separator();
    action('undo', '撤销', 'undo');
    action('redo', '重做', 'redo');
  }

  function show(p, e, picked) {
    if (busy() || document.querySelector('dialog[open]')) return;
    close();
    list.replaceChildren();
    populate(p, picked);
    menu.showPopover();
    // Flip at the viewport edges so the pointer never starts over a command.
    const at = (pos, size, limit) =>
      clamp(pos + size + 10 <= limit ? pos + 4 : pos - size - 4, 6, limit - size - 6) + 'px';
    menu.style.left = at(e.clientX, menu.offsetWidth, window.innerWidth);
    menu.style.top = at(e.clientY, menu.offsetHeight, window.innerHeight);
    menu.scrollTop = 0;
    menu.focus({ preventScroll: true });
  }
  menu.oncontextmenu = (e) => e.preventDefault();
  menu.onkeydown = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
    const rows = [...list.querySelectorAll('button:enabled')];
    const i = rows.indexOf(document.activeElement);
    const key = e.key;
    if (key === 'Escape' || key === 'Tab') close();
    else if (key === 'ArrowDown' || key === 'Home')
      rows[key === 'Home' ? 0 : (i + 1) % rows.length]?.focus();
    else if (key === 'ArrowUp' || key === 'End')
      rows[i <= 0 || key === 'End' ? rows.length - 1 : i - 1]?.focus();
    else {
      if (e.repeat) return;
      const hotkey = key === 'Enter' ? '↵' : key.toUpperCase();
      const row =
        i >= 0 && (key === 'Enter' || key === ' ')
          ? rows[i]
          : rows.find((b) => b.querySelector('kbd')?.textContent === hotkey);
      if (!row) return;
      row.click();
    }
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener('resize', close);
  window.addEventListener('blur', close);
  return { show, close, open };
}
