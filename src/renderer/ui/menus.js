import { clamp } from '../map/index.js';
import { formatKeys } from './commands.js';

export function placePopup(popup, x, y) {
  const view = popup.ownerDocument.defaultView;
  const rect = popup.getBoundingClientRect();
  popup.style.left = clamp(x, 6, view.innerWidth - rect.width - 6) + 'px';
  popup.style.top = clamp(y, 6, view.innerHeight - rect.height - 6) + 'px';
}

// Keep popovers anchored when either panel moves. The canvas context menu
// handles its own focus because it also supports opening at a selected cell.
export function attachMenus({ $, document, window, buttons, zoom, state }, mac) {
  for (const k of document.querySelectorAll('#pageMenu kbd, #exportMenu kbd, #openCommands kbd'))
    k.textContent = formatKeys(k.textContent, mac);
  const anchors = new Map();
  for (const button of document.querySelectorAll('button[popovertarget]')) {
    const popup = $(button.getAttribute('popovertarget'));
    anchors.set(popup, button);
    function position() {
      if (!popup.matches(':popover-open')) return;
      const r = button.getBoundingClientRect();
      const above = button.id === 'pct';
      placePopup(
        popup,
        r.left + (r.width - popup.offsetWidth) / 2,
        above ? r.top - popup.offsetHeight - 8 : r.bottom + 7,
      );
    }
    popup.addEventListener('toggle', position);
    window.addEventListener('resize', position);
  }
  for (const pop of document.querySelectorAll('.popup:not(#context)'))
    pop.addEventListener('click', (e) => {
      if (e.target.closest('button') && pop.matches(':popover-open')) pop.hidePopover();
    });
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End', 'Escape'].includes(e.key)) return;
      let pop = document.querySelector('.popup:not(#context):popover-open');
      if (!pop && e.key.startsWith('Arrow') && e.target.matches?.('button[popovertarget]')) {
        pop = $(e.target.getAttribute('popovertarget'));
        e.target.click();
      }
      if (!pop?.matches(':popover-open')) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        pop.hidePopover();
        anchors.get(pop)?.focus({ preventScroll: true });
        return;
      }
      const items = [...pop.querySelectorAll('button:enabled')].filter(
        (button) => button.offsetWidth,
      );
      if (!items.length) return;
      const current = items.indexOf(document.activeElement);
      const next =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? -1
            : e.key === 'ArrowDown'
              ? current + 1
              : Math.max(0, current) - 1;
      items[(next + items.length) % items.length].focus();
    },
    true,
  );
  for (const button of buttons('magnifications'))
    button.onclick = () =>
      zoom(((parseInt(button.textContent) / 100) * state.baseSize) / state.size);
}
