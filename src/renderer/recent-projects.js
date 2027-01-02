import { attachBrowserProjects } from './browser-projects.js';
import { control } from './controls.js';
import { fileMessage } from './files.js';
import { attachWelcome } from './welcome/index.js';

function browserRow(editor, item, onOpen, onRemove) {
  const { document } = editor;
  const summary = item.draft ?? item.saved;
  const row = document.createElement('div');
  row.className = 'recent-entry';
  const open = control(document, null, '打开「' + summary.name + '」', onOpen, summary.name);
  open.className = 'recent-open';
  const name = open.lastChild;
  name.className = 'recent-name';
  const info = document.createElement('span');
  const detail = document.createElement('small');
  const time = new Date(summary.modified).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  detail.textContent = summary.count + ' 张蓝图 · ' + time;
  info.append(name, detail);
  const image = document.createElement('img');
  image.alt = '';
  if (summary.image?.startsWith('data:image/png;base64,')) image.src = summary.image;
  open.append(image, info);
  if (item.draft) {
    const label = document.createElement('strong');
    label.textContent = item.inUse ? '编辑中' : '草稿';
    open.append(label);
    const title = item.inUse
      ? '另一窗口正在编辑，打开「' + summary.name + '」的独立副本'
      : '恢复「' + summary.name + '」的草稿';
    open.title = title;
    open.setAttribute('aria-label', title);
  }
  const remove = control(document, 'trash', '移除「' + summary.name + '」', onRemove);
  remove.disabled = !!item.inUse;
  remove.className = 'recent-remove';
  row.append(open, remove);
  return row;
}

export function attachRecentProjects(editor, newProject) {
  const { $, projects, window, document, flash } = editor;
  const native = window.moDesktop?.projects;
  const dialog = $('recentDialog');
  const root = $('recents');
  const toggle = $('browserAutosave');
  const prompt = $('autosaveDialog');
  const note = $('browserStorage');
  const browser = native ? null : (projects.browser = attachBrowserProjects(editor));
  const openRecent = (item) => (browser ? browser.open(item) : projects.open(item.id));
  const welcome = attachWelcome(editor, newProject, openRecent);
  let recovery = [];
  function settings(unavailable) {
    toggle.disabled = !!unavailable;
    toggle.checked = browser.enabled;
    note.textContent = unavailable
      ? '此浏览器无法保存项目，请用「导出」备份 .mobuild 文件。'
      : browser.enabled
        ? '项目和草稿只保存在此浏览器。重要项目请用「导出」备份 .mobuild 文件。'
        : '自动保存已关闭。手动保存的项目仍会保留在此浏览器中。';
  }
  function forget(item) {
    editor.confirmRemoval(
      '移除「' + (item.draft ?? item.saved).name + '」？',
      '将删除此处的项目副本和草稿，已下载的文件不受影响。',
      async () => {
        try {
          await browser.remove(item);
          if (dialog.open) await show();
        } catch (error) {
          note.textContent = '无法移除。' + fileMessage(error);
        }
      },
    );
  }

  function leaveStartup(action) {
    if (action) return action();
    // Another window may have opened or saved the draft while the welcome page was visible.
    if (browser.enabled) return show('recovery');
  }

  async function show(view = 'recent') {
    if (projects.blocked()) return;
    const openingWelcome = view === 'startup' || view === 'welcome';
    const recovering = view === 'recovery';
    const autosave = browser?.enabled;
    try {
      const { entries, unavailable } = native
        ? { entries: await native.list() }
        : await browser.list();
      if (projects.blocked() || document.querySelector('dialog[open]:not(#recentDialog)')) return;
      if (dialog.open && view !== 'recent') return;
      if (autosave && unavailable) flash('此浏览器无法自动保存，请用「导出」备份项目。');
      if (openingWelcome) {
        const checkDrafts = view === 'startup' && autosave && entries.some((item) => item.recover);
        return welcome(entries, { unavailable, onEnter: checkDrafts ? leaveStartup : undefined });
      }
      let items = entries;
      if (recovering) {
        if (!browser.enabled) return;
        items = entries.filter((item) => item.draft && item.recover && !item.inUse);
        if (!items.length) return;
        recovery = items;
      }
      $('recentTitle').textContent = recovering ? '恢复上次编辑' : '最近打开的项目';
      $('recoveryInfo').hidden = !recovering;
      if (browser) settings(unavailable);
      root.replaceChildren();
      if (!items.length) root.textContent = '暂无最近打开的项目';
      for (const item of items) {
        function open() {
          dialog.close();
          return openRecent(item);
        }
        if (browser) {
          root.append(browserRow(editor, item, open, () => forget(item)));
        } else {
          const action = control(document, 'file', item.name, open, item.name);
          const folder = document.createElement('small');
          folder.textContent = item.folder;
          action.lastChild.append(folder);
          root.append(action);
        }
      }
      if (!dialog.open) dialog.showModal();
    } catch (error) {
      flash('无法读取最近打开的项目。' + fileMessage(error));
      if (openingWelcome && !document.querySelector('dialog[open]'))
        welcome([], { unavailable: true });
    }
  }
  $('browseProjects').onclick = () => {
    dialog.close();
    projects.open();
  };
  $('recentProjects').onclick = () => show();
  $('showWelcome').onclick = () => show('welcome');
  if (!browser) return show('startup');
  $('browserSettings').hidden = note.hidden = false;
  $('filePrivacy').hidden = window.location.protocol !== 'file:';
  dialog.onclose = () => {
    for (const item of recovery) browser.dismiss(item).catch(() => {});
    recovery = [];
  };
  let pendingAction;
  async function choose(on) {
    const available = await browser.choose(on);
    if (available === null) return;
    prompt.close();
    settings(!available);
    if (dialog.open) return show();
    const action = pendingAction;
    pendingAction = null;
    return action?.();
  }
  $('skipAutosave').onclick = () => choose(false);
  $('enableAutosave').onclick = () => choose(true);
  prompt.oncancel = () => choose(false);
  toggle.onchange = () => {
    if (!toggle.checked) return choose(false);
    toggle.checked = false;
    prompt.showModal();
  };
  if (browser.first) {
    // Ask just once, between leaving the welcome page and starting work.
    welcome([], {
      onEnter(action) {
        pendingAction = action;
        prompt.showModal();
      },
    });
  } else show('startup');
}
