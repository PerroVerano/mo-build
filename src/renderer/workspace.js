import { gridShift, gridBounds, gridNames, cellCenter } from '../core/grid.js';
import { attachCanvasMenu } from './canvas-menu.js';
import { attachNavigator } from './map/navigator.js';
import { attachProjectUI } from './project-ui.js';
import { icon } from './icons.js';
import { clamp } from './map/index.js';

import { attachMenus } from './ui/menus.js';
import { attachPanels } from './ui/panels.js';
import { attachHelp } from './help/index.js';
import { attachCommands } from './ui/finder.js';
import { formatKeys, shortcutAction } from './ui/commands.js';

function attachNotice({ $, window }) {
  const viewport = $('noticeViewport');
  const line = viewport.firstElementChild;
  if (!window.moDesktop)
    line.append(' 清除浏览器数据可能导致存档丢失，重要项目请定期导出 .mobuild 备份。');
  // The second copy keeps the loop seamless without repeating the notice to screen readers.
  const repeat = line.cloneNode(true);
  repeat.setAttribute('aria-hidden', 'true');
  // Layout widths stay exact even while the animation translates text by fractional pixels.
  const widths = new Map();
  const observer = new window.ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) widths.set(target, contentRect.width);
    const overflow = widths.get(line) > widths.get(viewport);
    if (overflow === repeat.isConnected) return;
    if (overflow) {
      viewport.append(repeat);
      viewport.tabIndex = 0;
    } else {
      repeat.remove();
      viewport.removeAttribute('tabindex');
    }
  });
  observer.observe(viewport);
  observer.observe(line);
}

export function attachWorkspace(editor) {
  const { state, $, window, document, zoom, changeTool, map, switchMode, refresh } = editor;
  const { body } = document;
  editor.updateNavigator = attachNavigator(editor);
  const mac = window.navigator.platform.includes('Mac');
  $('cameraModifier3').textContent = formatKeys('或 ⌥ + 左键', mac);
  body.classList.toggle('mac', mac && !!window.moDesktop);
  if (!window.moDesktop?.projects) {
    $('save').title = '保存到此浏览器 (⌘S)';
    $('menuSave').title = '保存到此浏览器';
    $('saveAs').dataset.icon = 'export';
    $('saveAs').querySelector('span').textContent = '导出…';
    $('exportButton').title = '导出 (⇧⌘S)';
  }
  for (const el of document.querySelectorAll('[data-icon]')) {
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
    if (el.title) {
      if (!el.hasAttribute('aria-label') && !el.closest('#importMenu'))
        el.setAttribute('aria-label', el.title.split(' (')[0]);
      el.title = formatKeys(el.title, mac);
    }
  }
  for (const el of document.querySelectorAll('[data-dismiss]'))
    el.onclick = () => el.closest('dialog').close();
  const { blocked } = editor.projects;
  attachNotice(editor);
  attachPanels(editor);
  attachProjectUI(editor);
  attachHelp(editor, mac);
  function rangeFill(input) {
    input.style.setProperty(
      '--value',
      (100 * (input.value - input.min)) / (input.max - input.min) + '%',
    );
  }
  // Pair quick 1–3 tile picks with the precision slider. Keep one width across views.
  const widths = [...document.querySelectorAll('.brush-widths')];
  function syncWidth(value) {
    for (const group of widths) {
      const input = $(group.dataset.input);
      input.value = value;
      rangeFill(input);
      for (const [index, b] of [...group.children].entries()) {
        b.classList.toggle('on', index + 1 === +value);
        b.setAttribute('aria-pressed', String(index + 1 === +value));
        b.setAttribute('aria-label', index + 1 + ' 格');
      }
    }
    $('widthText').textContent = $('sizeText3').textContent = '笔宽 ' + value + ' 格';
  }
  for (const group of widths) {
    const input = $(group.dataset.input);
    input.addEventListener('input', () => syncWidth(input.value));
    [...group.children].forEach(
      (button, i) =>
        (button.onclick = () => {
          if (input.disabled) return;
          input.value = i + 1;
          input.dispatchEvent(new Event('input'));
        }),
    );
  }
  syncWidth($('brush').value);
  for (const input of document.querySelectorAll('input[type=range]')) {
    rangeFill(input);
    input.addEventListener('input', () => rangeFill(input));
  }
  $('toggleGrid').onclick = () => {
    if (state.in3D) $('grid').click();
    else {
      $('grid').checked = state.grid = !state.grid;
      refresh();
    }
  };
  $('grid2').onchange = () => {
    $('grid').checked = state.grid = $('grid2').checked;
    refresh();
  };
  $('footTool').onclick = () => {
    if (!blocked()) editor.showInspector(true, state.in3D && state.orbit ? 'view' : 'edit', true);
  };
  $('names2').onchange = refresh;
  $('relief').onchange = refresh;
  attachMenus(editor, mac);
  function center({ x, z }, enlarge) {
    if (blocked()) return;
    if (state.in3D) switchMode(false);
    if (enlarge) state.size = Math.max(23, state.size);
    const [u, v] = cellCenter(x, z, gridShift(state));
    state.left = (state.cw + 30) / 2 - (u - 321) * state.size;
    state.topY = (state.ch + 22) / 2 - (311 - v) * state.size;
    state.hover = { x, z };
    state.measure = null;
    refresh();
  }
  editor.center = center;
  $('coords').onclick = $('goTo').onclick = () => {
    if (blocked()) return;
    const here = state.hover || map.rel((state.cw + 30) / 2, (state.ch + 22) / 2);
    const shift = gridShift(state),
      [a, b, l, u] = gridBounds(editor.island.bounds[3], shift);
    $('jumpX').max = b;
    $('jumpZ').min = l;
    $('jumpRange').textContent = gridNames[+!!shift] + '　X ' + a + '–' + b + '　Z ' + l + '–' + u;
    $('jumpX').value = clamp(here.x, a, b);
    $('jumpZ').value = clamp(here.z, l, u);
    $('jump').showModal();
    $('jumpX').select();
  };
  $('jumpForm').onsubmit = (e) => {
    e.preventDefault();
    $('jump').close();
    center({ x: $('jumpX').valueAsNumber, z: $('jumpZ').valueAsNumber }, true);
  };
  editor.cellMenu = attachCanvasMenu(editor);
  const command = attachCommands(editor, mac);

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.isComposing || e.altKey || e.defaultPrevented) return;
      const k = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      const saving = editor.projects.browser && mod && k === 's';
      if (document.querySelector('dialog[open]')) {
        if (saving) e.preventDefault();
        return;
      }
      const popup = document.querySelector(':popover-open');
      if (popup) {
        const menuKey =
          mod &&
          !e.shiftKey &&
          ((popup.id === 'exportMenu' && k === 'e') || (popup.id === 'importMenu' && k === 'o'));
        if (!saving && !menuKey) return;
        popup.hidePopover();
      }
      if (state.draft && editor.partUI.keydown(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (e.ctrlKey && k === 'tab' && !blocked()) {
        const { tabs, switchTo } = editor.projects;
        switchTo(
          tabs[(tabs.indexOf(state.tab) + tabs.length + (e.shiftKey ? -1 : 1)) % tabs.length],
        );
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (
        !mod &&
        e.target.matches?.(
          'input:not([type="range"],[type="checkbox"]),textarea,select,[contenteditable]',
        )
      )
        return;
      if (
        mod &&
        !e.shiftKey &&
        k === 'd' &&
        state.selectedPart &&
        !blocked() &&
        !e.target.closest?.('input,textarea,select,[contenteditable]')
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) $('copyPart').click();
        return;
      }
      if (e.shiftKey && !mod && /^Digit[1-4]$/.test(e.code)) return;
      const cmd = shortcutAction(e);
      if (cmd === 'projection3' && !state.in3D) return;
      if (cmd) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) command(cmd);
        return;
      }
      if (blocked() || mod) return;
      if (k === 'tab' && !e.shiftKey && e.target.matches?.('#stage,#board,#scene')) {
        e.preventDefault();
        if (!e.repeat) command('menu');
        return;
      }
      if (['[', ']'].includes(k)) {
        if (!$('circlePanel').hidden) {
          editor.circle.resize(k === '[' ? -1 : 1);
          e.preventDefault();
          return;
        }
        if (state.in3D ? $('draw3').hidden || $('width3').hidden : $('widthRow').hidden) return;
        const brush = $(state.in3D ? 'size3' : 'brush');
        if (!state.in3D && ![0, 2, 7].includes(state.tool)) changeTool(0);
        brush.value = clamp(+brush.value + (k === '[' ? -1 : 1), 1, 9);
        brush.dispatchEvent(new Event('input'));
        e.preventDefault();
      }
      if (state.in3D) return;
      if (['-', '=', '+'].includes(k)) {
        zoom(k === '-' ? 0.8 : 1.25);
        e.preventDefault();
      }
    },
    true,
  );
  refresh();
}
