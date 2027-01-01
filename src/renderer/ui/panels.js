import { clamp } from '../map/index.js';
import { attachDockSections, attachInspector } from './panel-tabs.js';
import { getPreference, setPreference } from './preferences.js';

// Panel sizes are personal workspace preferences. Do not put them in the
// portable theme or the island, and never overwrite them with overlay widths.
export function attachPanels(editor) {
  const { document, window, projects, $ } = editor;
  const { body } = document;
  const narrow = window.matchMedia('(max-width:1090px)');
  const small = window.matchMedia('(max-width:760px)');
  const dock = $('projectDock'),
    drawer = $('drawer');
  const sections = (editor.dockSections = attachDockSections(editor));
  const inspector = (editor.inspector = attachInspector(editor));
  let dockVisible = true;
  function showDock(visible, section) {
    if (visible && section) sections.reveal(section);
    if (!narrow.matches) dockVisible = visible;
    if (visible && small.matches) drawer.classList.remove('open');
    body.classList.toggle('dock-closed', !visible);
    $('toggleProjects').classList.toggle('on', visible);
    $('toggleProjects').setAttribute('aria-expanded', String(visible));
  }
  function showInspector(visible, page, reset) {
    if (visible && page) inspector.activate(page, reset);
    if (small.matches) {
      if (visible) showDock(false);
      drawer.classList.toggle('open', visible);
    } else body.classList.toggle('collapsed', !visible);
    $('menu').setAttribute('aria-expanded', String(visible));
  }
  function hideOverlay() {
    if (narrow.matches) showDock(false);
  }
  editor.showDock = showDock;
  editor.showInspector = showInspector;
  editor.hideOverlay = hideOverlay;
  showDock(!narrow.matches);
  narrow.onchange = () => showDock(!narrow.matches && dockVisible);
  small.onchange = () => {
    drawer.classList.remove('open');
    if (small.matches) showDock(false);
  };
  $('toggleProjects').onclick = () => {
    if (!projects.blocked()) showDock(!dock.offsetWidth);
  };
  $('menu').onclick = () => {
    if (!projects.blocked()) showInspector(!drawer.offsetWidth);
  };
  const library = $('libraryContents'),
    list = $('libraryList');
  const libraryKey = 'mobuild.library-view';
  function listView(on) {
    library.classList.toggle('as-list', on);
    list.classList.toggle('on', on);
    list.setAttribute('aria-pressed', String(on));
    list.title = on ? '切换到缩略图' : '切换到列表';
    list.setAttribute('aria-label', '以列表显示组件');
  }
  listView(getPreference(window, libraryKey) === 'list');
  list.onclick = () => {
    const top = library.getBoundingClientRect().top;
    const anchor =
      library.scrollTop &&
      [...library.querySelectorAll('.part-tile')].find(
        (tile) => tile.offsetWidth && tile.getBoundingClientRect().bottom > top,
      );
    const next = !library.classList.contains('as-list');
    listView(next);
    setPreference(window, libraryKey, next ? 'list' : null);
    if (anchor) library.scrollTop += anchor.getBoundingClientRect().top - top;
  };
  document.addEventListener('keydown', (e) => {
    if (
      e.key !== 'Escape' ||
      e.defaultPrevented ||
      e.isComposing ||
      projects.blocked() ||
      document.querySelector('dialog[open], :popover-open') ||
      (e.target.matches('input[type=search]') && e.target.value)
    )
      return;
    if (narrow.matches && dock.offsetWidth) hideOverlay();
    else if (small.matches && drawer.classList.contains('open')) showInspector(false);
    else return;
    e.preventDefault();
    $('stage').focus({ preventScroll: true });
  });
  // The first outside click dismisses the panel instead of painting underneath.
  $('stage').addEventListener(
    'pointerdown',
    (e) => {
      if (narrow.matches && !body.classList.contains('dock-closed') && !projects.blocked()) {
        hideOverlay();
        e.stopPropagation();
        e.preventDefault();
      } else if (e.target.matches('#board,#scene')) {
        $('stage').focus({ preventScroll: true });
      }
    },
    true,
  );
  function splitter(handle, panel, property, ratio, side) {
    const key = 'mobuild.' + property;
    const min = Number(handle.getAttribute('aria-valuemin'));
    const limit = Number(handle.getAttribute('aria-valuemax'));
    const max = () => Math.max(min, Math.floor(Math.min(limit, window.innerWidth * ratio)));
    const name = '--' + property;
    const width = () => panel.offsetWidth;
    function reflect() {
      const size = width();
      handle.setAttribute('aria-valuemax', String(max()));
      if (size) handle.setAttribute('aria-valuenow', String(size));
      if (panel === drawer) {
        $('menu').setAttribute('aria-expanded', String(size > 0));
        $('menu').classList.toggle('on', size > 0);
      }
    }
    function adjust(value) {
      body.style.setProperty(name, clamp(value, min, max()) + 'px');
    }
    function save(reset = false) {
      if (reset) body.style.removeProperty(name);
      setPreference(window, key, reset ? null : String(width()));
    }
    const saved = Number(getPreference(window, key));
    if (Number.isInteger(saved) && saved >= min && saved <= limit)
      body.style.setProperty(name, saved + 'px');
    handle.onpointerdown = (e) => {
      if (e.button !== 0 || projects.blocked()) return;
      // As the dock grows, a draggable layer can move under the initial
      // press point. Keep the browser from initiating a native layer drag.
      e.preventDefault();
      handle.focus({ preventScroll: true });
      handle.setPointerCapture(e.pointerId);
    };
    handle.onpointermove = (e) => {
      if (handle.hasPointerCapture(e.pointerId))
        adjust(side === 1 ? e.clientX - dock.offsetLeft : window.innerWidth - e.clientX);
    };
    handle.onpointerup = (e) => {
      if (handle.hasPointerCapture(e.pointerId)) save();
    };
    handle.ondblclick = () => save(true);
    handle.onkeydown = (e) => {
      if (
        !['ArrowLeft', 'ArrowRight', 'Enter', 'Home', 'End'].includes(e.key) ||
        projects.blocked()
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Enter') return save(true);
      const next = width() + side * (e.key === 'ArrowRight' ? 12 : -12);
      adjust(e.key === 'Home' ? min : e.key === 'End' ? max() : next);
      save();
    };
    window.addEventListener('resize', reflect);
    new window.ResizeObserver(reflect).observe(panel);
    reflect();
  }
  splitter($('dockSplitter'), dock, 'dock-width', 0.3, 1);
  splitter($('splitter'), drawer, 'drawer-width', 0.36, -1);
}
