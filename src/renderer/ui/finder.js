import { matchesWords, queryWords, appendMatches } from './search.js';
import { commands, formatKeys } from './commands.js';
import { icon } from '../icons.js';
import { modes } from '../../core/construction.js';
import { toolbar, pens } from './tools.js';

export function attachCommands(editor, mac) {
  const { $, document, window, state, projects, switchMode } = editor;
  const dialog = $('commandDialog'),
    query = $('commandQuery'),
    list = $('commandList');
  let results, index;
  const available = (id) => {
    if (id === 'openCommands' || $(id)?.disabled) return false;
    if (id === 'recentProjects' || id === 'placedTab') return !$(id).hidden;
    if (['extent', 'fixedButton'].includes(id)) return !state.in3D;
    if (id === 'projection3') return state.in3D;
    if (id === 'trim') return state.mode !== 'items' && !(state.in3D && state.orbit);
    return true;
  };
  function execute(id) {
    if (!Object.hasOwn(commands, id)) return;
    editor.cellMenu.close();
    if (
      document.activeElement.matches('input:not([type=checkbox],[type=range]),textarea') &&
      ['undo', 'redo'].includes(id)
    ) {
      document.execCommand(id);
      return;
    }
    if (document.querySelector('dialog[open]')) return;
    if (['help', 'shortcuts', 'png', 'appearance'].includes(id)) return $(id).click();
    if (id === '2d' || id === '3d') return switchMode(id === '3d');
    if (id === 'projection3') return state.preview?.toggleProjection();
    if (projects.blocked()) return;
    if (id === 'fit') return $(state.in3D ? 'home3' : 'fit').click();
    if (id === 'editTab') {
      editor.showInspector(true, 'edit', true);
      return $('editTab').focus({ preventScroll: true });
    }
    if (id === 'placedTab') {
      editor.showDock(true, 'placed');
      return $('placedTab').focus();
    }
    if (id === 'extent' || id === 'displayOptions' || id === 'baseTerrain') {
      editor.showInspector(true, 'view');
      const field = $(
        id === 'extent'
          ? 'extent'
          : id === 'baseTerrain'
            ? state.in3D
              ? 'base3'
              : 'original'
            : state.in3D
              ? 'gain'
              : 'grid2',
      );
      field.closest('section').scrollIntoView({ block: 'nearest' });
      field.focus({ preventScroll: true });
      return;
    }
    if (id === 'expandLibrary') {
      editor.showDock(true);
      return $('expandLibrary').click();
    }
    if (id === 'altitude') {
      editor.showInspector(true, 'edit');
      editor.construction.chooseMode('mountain');
      return $('altitude').click();
    }
    if (id === 'openItems') {
      editor.construction.chooseMode('items');
      return $('openItems').click();
    }
    if (modes.includes(id) || id === 'stamp' || id === 'zone') {
      editor.showInspector(true, 'edit');
      if (id === 'stamp' || id === 'zone') {
        editor.construction.chooseMode('road');
        return editor.buttons('surfaces')[id === 'stamp' ? 1 : 2].click();
      }
      editor.construction.chooseMode(id);
      if (id === 'road') editor.buttons('surfaces')[0].click();
      return;
    }
    if (id === 'trim') {
      editor.showInspector(true, 'edit', true);
      return editor.construction.chooseAction('trim');
    }
    if (id === 'inspect') {
      editor.showInspector(true);
      $('checks').open = true;
      $('checks').scrollIntoView({ block: 'nearest' });
      return;
    }
    if (id === 'findPart') {
      editor.showDock(true, 'library');
      $('findPart').focus();
      $('findPart').select();
      return;
    }
    $(id).click();
  }
  function choices() {
    const items = Object.entries(commands)
      .filter(([id]) => available(id))
      .map(([id, [label, shortcut = '', aliases = '']]) => ({
        label,
        shortcut: formatKeys(shortcut, mac),
        aliases,
        glyph:
          $(id)?.dataset.icon ||
          {
            '2d': 'plan',
            '3d': 'cube',
            projection3: 'orbit',
            fit: 'fit',
            items: 'cube',
            road: 'ground',
            mountain: 'hill',
            river: 'river',
            trim: 'trim',
            inspect: 'check',
            findPart: 'part',
            placedTab: 'part',
            extent: 'scope',
            displayOptions: 'eye',
            baseTerrain: 'map',
            stamp: 'ground',
            zone: 'ground',
          }[id] ||
          'right',
        run: () => execute(id),
      }));
    if (!state.in3D || !$('draw3').hidden) {
      editor.buttons(state.in3D ? 'pens3' : 'toolbox').forEach((button, i) => {
        if ((!state.in3D && !button.offsetWidth) || button.disabled) return;
        const tool = (state.in3D ? pens : toolbar)[i];
        items.push({
          label: button.getAttribute('aria-label') || tool.label,
          glyph: tool.icon,
          shortcut: tool.key,
          aliases: '绘图工具 ' + tool.aliases,
          run: () => {
            if (tool.icon === 'circle') editor.showInspector(true, 'edit');
            button.click();
          },
        });
      });
    }
    return items;
  }
  function highlight(next, scroll = true) {
    if (!results.length) return;
    list.children[index]?.setAttribute('aria-selected', 'false');
    index = (next + results.length) % results.length;
    const row = list.children[index];
    row.setAttribute('aria-selected', 'true');
    query.setAttribute('aria-activedescendant', row.id);
    if (scroll) row.scrollIntoView({ block: 'nearest' });
  }
  function choose(i) {
    if (!results[i]) return;
    dialog.close();
    if (!projects.blocked()) results[i].run();
  }
  function search(source) {
    const words = queryWords(query.value);
    const match = (text) => matchesWords(text, words);
    results = source.filter(({ label, shortcut, aliases }) =>
      match([label, shortcut, aliases].join(' ')),
    );
    if (words.length) {
      const score = (item) =>
        queryWords(item.shortcut).join('') === words.join('') ? 2 : Number(match(item.label));
      results.sort((a, b) => score(b) - score(a));
    }
    list.replaceChildren();
    query.removeAttribute('aria-activedescendant');
    $('commandEmpty').hidden = !!results.length;
    for (const [i, item] of results.entries()) {
      const row = document.createElement('div');
      row.id = 'commandOption' + i;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'false');
      row.innerHTML = icon(item.glyph);
      const title = document.createElement('span');
      appendMatches(title, item.label, words);
      row.append(title);
      if (item.shortcut) {
        const kbd = document.createElement('kbd');
        kbd.textContent = item.shortcut;
        row.append(kbd);
      }
      row.onpointermove = () => highlight(i, false);
      row.onclick = () => choose(i);
      list.append(row);
    }
    list.scrollTop = 0;
    highlight(0);
  }
  $('openCommands').onclick = () => {
    if (projects.blocked()) return;
    const source = choices();
    query.value = '';
    dialog.showModal();
    query.oninput = () => search(source);
    search(source);
    query.focus();
  };
  query.onkeydown = (e) => {
    if (e.isComposing || !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'Enter') {
      if (!e.repeat) choose(index);
    } else highlight(index + (e.key === 'ArrowDown' ? 1 : -1));
  };
  window.moDesktop?.onCommand?.(execute);
  return execute;
}
