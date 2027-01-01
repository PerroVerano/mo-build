import { control, createToast } from '../controls.js';

export function attachWelcome(editor, newProject, openRecent) {
  const { $, document, projects } = editor;
  const dialog = $('welcomeDialog');
  const recent = $('welcomeRecent');
  const last = $('welcomeLast');
  const toast = createToast(editor.window, $('welcomeToast'));
  let beforeEnter, pressedOutside;

  function enter(action) {
    dialog.close();
    const prompt = beforeEnter;
    beforeEnter = null;
    if (prompt) return prompt(action);
    return action?.();
  }
  editor.leaveWelcome = enter;
  // The sheet fills the dialog. A drag beginning on the artwork or text
  // must not dismiss it when the pointer is released over the backdrop.
  dialog.onpointerdown = (e) => {
    pressedOutside = e.target === dialog;
  };
  dialog.onclick = (e) => {
    if (pressedOutside && e.target === dialog) enter();
  };
  dialog.oncancel = (e) => {
    e.preventDefault();
    enter();
  };
  $('welcomeBlank').onclick = () => enter(() => newProject('blank'));
  $('welcomeRandom').onclick = () => enter(() => newProject('random'));
  $('welcomeImport').onclick = () => enter(() => newProject('import'));
  $('welcomeOpen').onclick = () => enter(() => projects.open());
  $('welcomeMore').onclick = () => enter(() => $('recentProjects').click());
  $('welcomeExample').onclick = () => enter(() => $('exampleProject').click());
  $('welcomeLinks').onclick = (e) => {
    if (e.target.closest('button')) toast('功能正在建设中，请等待后续更新');
    else if (e.target.closest('a')) toast('');
  };
  dialog.addEventListener('close', () => toast(''));

  return (entries, { firstUse, unavailable } = {}) => {
    beforeEnter = firstUse;
    pressedOutside = false;
    recent.replaceChildren();
    $('welcomeMore').hidden = entries.length <= 3;
    $('welcomeEmpty').hidden = !!entries.length;
    $('welcomeEmpty').querySelector('p').textContent = unavailable
      ? '暂时无法读取最近项目'
      : '还没有最近打开的项目';
    last.disabled = !entries.length;
    last.onclick = null;
    last.removeAttribute('title');
    for (const item of entries.slice(0, 3)) {
      const { name } = item.draft ?? item.saved ?? item;
      const status = item.inUse ? '编辑中' : item.draft ? '草稿' : '';
      const detail = item.inUse ? '另一窗口正在编辑，将打开独立副本' : status;
      const title = [name, item.folder, detail].filter(Boolean).join(' · ');
      const open = () => enter(() => openRecent(item));
      const button = control(document, 'sheet', title, open, name);
      if (status) {
        const badge = document.createElement('small');
        badge.textContent = status;
        button.append(badge);
      }
      if (!recent.childElementCount) {
        last.onclick = open;
        last.title = title;
      }
      recent.append(button);
    }
    dialog.showModal();
  };
}
