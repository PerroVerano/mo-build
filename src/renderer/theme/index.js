import { getPreference, setPreference } from '../ui/preferences.js';
import {
  accents,
  defaultTheme,
  readTheme,
  resolveAccent,
  resolveScheme,
  themeKey,
  themeLimit,
  validHex,
} from './model.js';

// Install before the editor measures either canvas. Switching mode never touches
// project state, the active brush, or the colours used by the PNG renderer.
export function installTheme(window) {
  const root = window.document.documentElement;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  let saved = defaultTheme,
    draft,
    syncCanvas;
  try {
    const text = getPreference(window, themeKey);
    if (text) saved = readTheme(text);
  } catch {
    // Damaged or unsupported settings must not prevent startup.
  }
  function paint() {
    const theme = draft ?? saved;
    const scheme = resolveScheme(theme, media.matches);
    root.dataset.scheme = scheme;
    root.dataset.tone = theme.tone;
    root.dataset.density = theme.density;
    root.style.setProperty('--accent', resolveAccent(theme.accent, scheme));
    syncCanvas?.();
  }
  media.addEventListener('change', paint);
  paint();
  return function attachTheme({ $, document, download, flash, map, refresh, projects }) {
    // Read the computed palette only on theme changes, never while panning.
    syncCanvas = () => {
      const style = window.getComputedStyle(root);
      for (const name of ['panel', 'shell', 'ink', 'dim', 'accent', 'on-accent'])
        map.chrome[name] = style.getPropertyValue('--' + name).trim();
      refresh();
    };
    syncCanvas();
    const dialog = $('themeDialog'),
      text = $('accentText'),
      picker = $('accentPicker');
    const enteredColor = () => text.value.trim().replace(/^#?/, '#');
    const choices = [...dialog.querySelectorAll('input[name=appearance]')];
    const groups = {
      tone: $('toneOptions'),
      density: $('densityOptions'),
      accent: $('accentOptions'),
    };
    const note = '仅保存在本机。强调色会随明暗调整，地图和导出图片保留原色。';
    let request = 0;
    function message(value = note, error = false) {
      $('themeMessage').textContent = value;
      $('themeMessage').classList.toggle('error', error);
    }
    function valid(ok) {
      text.setAttribute('aria-invalid', String(!ok));
      $('applyTheme').disabled = $('exportTheme').disabled = !ok;
    }
    function preview(next, keepInput = false) {
      request++;
      draft = next;
      paint();
      for (const input of choices) input.checked = input.value === draft.appearance;
      for (const [key, group] of Object.entries(groups)) {
        for (const button of group.children) {
          const selected = button.value === draft[key];
          button.classList.toggle('on', selected);
          button.setAttribute('aria-pressed', String(selected));
        }
      }
      if (!keepInput) text.value = draft.accent.toUpperCase();
      picker.value = draft.accent;
      if (keepInput && !validHex(enteredColor())) return;
      valid(true);
      message();
    }
    for (const [name, value] of accents) {
      const option = document.createElement('button');
      option.value = value;
      option.title = name;
      option.setAttribute('aria-label', name);
      option.style.setProperty('--sample', value);
      groups.accent.append(option);
    }
    for (const [key, group] of Object.entries(groups))
      for (const button of group.children)
        button.onclick = () => preview({ ...draft, [key]: button.value }, key !== 'accent');
    for (const input of choices)
      input.onchange = () => preview({ ...draft, appearance: input.value }, true);
    picker.oninput = () => preview({ ...draft, accent: picker.value });
    text.oninput = () => {
      const value = enteredColor();
      if (validHex(value)) preview({ ...draft, accent: value.toLowerCase() }, true);
      else {
        request++;
        valid(false);
        message('请输入 6 位十六进制色值，例如 #67D9BC。', true);
      }
    };
    text.onfocus = () => text.select();
    text.onchange = () => {
      if (!$('applyTheme').disabled) text.value = draft.accent.toUpperCase();
    };
    $('appearance').onclick = () => {
      preview(saved);
      dialog.showModal();
    };
    $('resetTheme').onclick = () => preview(defaultTheme);
    $('applyTheme').onclick = () => {
      saved = draft;
      if (!setPreference(window, themeKey, JSON.stringify(saved))) {
        flash('当前窗口已应用主题。本机无法保存偏好，可导出主题备用。');
      }
      dialog.close();
    };
    // Escape, the close button and Cancel share the same rollback path.
    dialog.onclose = () => {
      if (dialog.open) return;
      request++;
      draft = undefined;
      paint();
    };
    $('importTheme').onclick = () => $('themeFile').click();
    $('themeFile').onchange = async () => {
      const [file] = $('themeFile').files;
      $('themeFile').value = '';
      if (!file) return;
      const id = ++request;
      const editing = dialog.open;
      const current = () => id === request && dialog.open === editing;
      try {
        if (file.size > themeLimit) throw Error('主题文件不能超过 8 KB。');
        const theme = readTheme(await file.text());
        if (!current()) return;
        if (!editing) {
          if (projects.blocked() || document.querySelector('dialog[open]')) return;
          dialog.showModal();
        }
        preview(theme);
        message('正在预览导入的主题。点「应用」保留更改。');
      } catch (error) {
        if (!current()) return;
        const reason =
          error instanceof window.DOMException ? '无法读取文件，请重新选择。' : error.message;
        if (editing) message(reason, true);
        else flash(reason);
      }
    };
    $('exportTheme').onclick = async () => {
      const data = new Blob([JSON.stringify(draft, null, 2) + '\n'], { type: 'application/json' });
      const id = request;
      if ((await download(data, '莫建-主题.json')) && dialog.open && id === request)
        message('已导出当前预览的主题。');
    };
  };
}
