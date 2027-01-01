import { icon } from '../icons.js';

// The same tabs serve pointer, keyboard and commands. An explicit request to
// reveal a section may unhide it, a data refresh must not reopen a closed dock.
function tabStrip(list, initial, changed) {
  const tabs = [...list.children];
  let current;
  function activate(tab) {
    if (tab.hidden || tab.disabled || current === tab) return;
    current = tab;
    for (const button of tabs) {
      const selected = button === tab;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
      list.ownerDocument.getElementById(button.getAttribute('aria-controls')).hidden = !selected;
    }
    changed?.(tab);
  }
  for (const tab of tabs) tab.onclick = () => activate(tab);
  list.onkeydown = (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    const visible = tabs.filter((button) => !button.hidden && !button.disabled);
    const i = visible.indexOf(current);
    const offset = event.key === 'ArrowLeft' ? -1 : 1;
    const next =
      event.key === 'Home'
        ? visible[0]
        : event.key === 'End'
          ? visible.at(-1)
          : visible[(i + offset + visible.length) % visible.length];
    event.preventDefault();
    event.stopPropagation();
    activate(next);
    next.focus({ preventScroll: true });
  };
  activate(initial);
  return activate;
}

export function attachDockSections(editor) {
  const { $, projects } = editor;
  const dock = $('projectDock');
  const layers = $('layersTab'),
    placed = $('placedTab');
  const expandLayers = $('expandLayers'),
    expandLibrary = $('expandLibrary');
  function expansion(button, open, label, shortcut = '') {
    button.setAttribute('aria-pressed', String(open));
    button.innerHTML = icon(open ? 'collapsePane' : 'expandPane');
    button.title = (open ? '还原' : '展开') + label + shortcut;
    button.setAttribute('aria-label', button.title);
  }
  function focusSection(section) {
    if (dock.dataset.focus === section) return;
    dock.dataset.focus = section;
    expansion(expandLayers, section === 'layers', '图层面板', ' (F7)');
    expansion(expandLibrary, section === 'library', '组件库');
  }
  focusSection('');
  const select = tabStrip($('outlineTabs'), layers, (tab) => {
    const isPlaced = tab === placed;
    $('layerTools').hidden = isPlaced;
    $('usedSpace').hidden = !isPlaced;
    if (isPlaced) focusSection('');
  });

  function reveal(section) {
    if (section === 'library') {
      if (dock.dataset.focus === 'layers') focusSection('');
      return;
    }
    if (dock.dataset.focus === 'library') focusSection('');
    select(section === 'placed' ? placed : layers);
  }
  expandLayers.onclick = () => {
    if (projects.blocked()) return;
    editor.showDock(true, 'layers');
    const open = dock.dataset.focus !== 'layers';
    focusSection(open ? 'layers' : '');
    if (open) editor.layers.reveal();
  };
  expandLibrary.onclick = () => {
    if (projects.blocked()) return;
    focusSection(dock.dataset.focus === 'library' ? '' : 'library');
  };
  return {
    reveal,
    instances(count) {
      if (!count) select(layers);
      placed.hidden = !count;
    },
  };
}

export function attachInspector(editor) {
  const { $, state } = editor;
  const edit = $('editTab'),
    view = $('viewTab');
  const select = tabStrip($('inspectorTabs'), edit);
  // Opening 3D starts in orbit. Follow explicit switches between browsing and
  // drawing, but leave a manually chosen tab alone during ordinary refreshes.
  let lastMode = '2d';
  let page2D = edit;
  function activate(page, reset = false) {
    select(page === 'view' ? view : edit);
    if (reset) $(page === 'view' ? 'canvasOptions' : 'construction').scrollTop = 0;
  }
  function syncView() {
    const mode = !state.in3D ? '2d' : state.review ? 'review' : state.orbit ? 'orbit' : 'draw';
    if (mode === lastMode) return;
    if (lastMode === '2d') page2D = $('construction').hidden ? view : edit;
    lastMode = mode;
    select(mode === '2d' ? page2D : mode === 'draw' ? edit : view);
  }
  return { activate, syncView };
}
