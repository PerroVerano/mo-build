import { W, H } from '../core/island.js';
import { readProject, writeProject } from '../core/project.js';
import { browserStore, newId } from './browser-store.js';
import { fileMessage, readWithItems } from './files.js';
import { drawOverview } from './map/navigator.js';
import { getPreference, setPreference } from './ui/preferences.js';

const preference = 'mobuild.autosave';
const delay = 3000;

// A browser releases this page's lock if the renderer disappears. No heartbeat,
// project contents or filesystem paths need to cross between windows.
function trackWindow(view) {
  const name = 'mobuild.window.' + newId();
  function hold() {
    try {
      if (!view.navigator.locks) return;
      const closed = new Promise((resolve) =>
        view.addEventListener('pagehide', resolve, { once: true }),
      );
      view.navigator.locks.request(name, () => closed).catch(() => {});
    } catch {
      // Some file URLs have IndexedDB but no lock manager.
    }
  }
  view.addEventListener('pageshow', hold);
  return {
    name,
    async active() {
      try {
        const { held } = await view.navigator.locks.query();
        return new Set(held.map((lock) => lock.name).filter((key) => key !== name));
      } catch {
        return new Set();
      }
    },
  };
}

function describe(editor, data) {
  const canvas = editor.document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  drawOverview(
    canvas.getContext('2d'),
    { shapes: (data.terrain ?? editor.reference).shapes, lots: data.lots },
    data.boards[data.active].plan,
    0,
    data.settings.original,
  );
  return {
    name: data.name,
    count: data.boards.length,
    modified: Date.now(),
    image: canvas.toDataURL(),
  };
}

export function attachBrowserProjects(editor) {
  const { window, document, state, projects, reference, flash } = editor;
  const store = browserStore(window);
  const owner = trackWindow(window);
  // With autosave off, opened files stay in memory until the user saves.
  const session = new Map();
  const choice = getPreference(window, preference);
  let enabled = choice === 'on';
  let preferenceVersion = 0;
  const saved = (tab) => tab.local?.generation === tab.generation;
  const find = (id) => projects.tabs.find((t) => t.local?.ref?.id === id);
  function cancel(tab) {
    if (!tab.local) return;
    window.clearTimeout(tab.local.timer);
    tab.local.timer = null;
  }
  function changed(tab) {
    if (!enabled) return;
    const local = (tab.local ??= {});
    cancel(tab);
    local.error = null;
    local.since ??= Date.now();
    const timeout = Math.min(delay, Math.max(0, local.since + 15000 - Date.now()));
    local.timer = window.setTimeout(() => flush(tab), timeout);
  }
  function failure(tab, message) {
    if (tab.local) tab.local.error = message;
    flash(message);
  }
  function persist(tab, { manual = false, draft = false, recover = false } = {}) {
    cancel(tab);
    const local = (tab.local ??= {});
    const { generation } = tab;
    local.since = null;
    let summary, text;
    try {
      if (tab === state.tab) projects.capture();
      text = writeProject(tab.data);
      summary = describe(editor, tab.data);
    } catch (error) {
      failure(tab, '无法保存项目。' + fileMessage(error));
      projects.notify();
      return Promise.resolve(false);
    }
    if (!enabled && !manual) {
      const id = local.ref?.temporary ? local.ref.id : newId();
      local.ref = { id, temporary: true };
      local.draft = false;
      local.generation = undefined;
      session.delete(id);
      session.set(id, { id, temporary: true, saved: summary, text, used: summary.modified });
      if (session.size > 10) session.delete(session.keys().next().value);
      return Promise.resolve(true);
    }
    // Serialize writes per tab. The bytes and generation belong to the same edit,
    // even when the user changes tabs or starts another stroke during the write.
    local.writing = generation;
    const pending = (local.pending ?? Promise.resolve())
      .then(async () => {
        if ((!enabled && !manual) || local !== tab.local) return false;
        const old = local.ref;
        const initial = old?.temporary && session.get(old.id);
        const ref = await store.write(old, { summary, text, draft, recover, initial, manual });
        if (old?.temporary) session.delete(old.id);
        if (old && !old.temporary && old.id !== ref.id)
          flash('另一窗口已更新此项目，当前修改已另存为独立副本。');
        else if (manual && state.tab === tab && generation === tab.generation)
          flash('已保存到此浏览器，可从「最近打开」继续编辑');
        local.ref = ref;
        local.draft = draft;
        local.generation = generation;
        local.error = null;
        return true;
      })
      .catch((error) => {
        const reason =
          error?.name === 'QuotaExceededError' ? '浏览器存储空间不足' : '无法保存浏览器副本';
        failure(tab, reason + '，请用「导出」备份 .mobuild 项目文件。');
        return false;
      })
      .finally(() => {
        if (local.pending === pending) {
          local.pending = local.writing = null;
          if (!manual && state.tab === tab) projects.notify();
        }
      });
    local.pending = pending;
    return pending;
  }
  function flush(tab, keep = false) {
    const local = tab.local;
    if (!enabled || !tab.edited || !projects.tabs.includes(tab)) return;
    if (!keep && (saved(tab) || local?.writing === tab.generation)) return local?.pending;
    if (tab === state.tab && projects.blocked()) {
      // Never serialize an in-progress stroke or an unconfirmed preview.
      cancel(tab);
      local.timer = window.setTimeout(() => flush(tab), 1000);
      return;
    }
    return persist(tab, { draft: true, recover: keep ? null : owner.name });
  }
  function flushAll() {
    return Promise.all(
      projects.tabs.map((tab) => (tab.local?.timer ? flush(tab) : tab.local?.pending)),
    );
  }
  function toggle(on) {
    preferenceVersion++;
    enabled = on;
    for (const tab of projects.tabs) {
      if (!enabled) cancel(tab);
      else if (tab.edited && !saved(tab)) changed(tab);
    }
  }
  async function choose(on) {
    if (on) {
      // The user can decline here or in a different window while the browser
      // is still opening its database. A late success must not restore consent.
      const version = preferenceVersion;
      try {
        await store.list();
      } catch {
        if (version !== preferenceVersion) return null;
        toggle(false);
        flash('此浏览器无法自动保存，请用「导出」备份项目。');
        return false;
      }
      if (version !== preferenceVersion) return null;
    }
    if (!setPreference(window, preference, on ? 'on' : 'off')) {
      if (!on) setPreference(window, preference, null);
      flash('浏览器无法记住此选择，请用「导出」备份项目。');
    }
    toggle(on);
    return true;
  }
  async function list() {
    await flushAll();
    let entries;
    try {
      entries = await store.list();
      if (entries.some((item) => item.recover)) {
        const active = await owner.active();
        for (const item of entries) item.inUse = active.has(item.recover);
      }
    } catch {
      toggle(false);
      return { entries: [...session.values()].reverse(), unavailable: true };
    }
    return { entries: [...entries, ...session.values()].sort((a, b) => b.used - a.used) };
  }
  function touch(item) {
    if (item.temporary) {
      session.delete(item.id);
      item.used = Date.now();
      session.set(item.id, item);
    } else if (enabled || item.manual) {
      return store.touch(item, owner.name).catch(() => flash('已打开项目，未能更新最近记录。'));
    }
  }
  async function open(item) {
    const existing = find(item.id);
    if (existing && existing.local.ref.version === item.version) {
      projects.switchTo(existing);
      return touch(item);
    }
    try {
      const record = item.temporary ? session.get(item.id) : await store.read(item.id);
      const data = await readWithItems(editor, () => readProject(record.text, reference.shapes));
      if (!data || projects.blocked()) return;
      const tab = projects.add(data);
      if (!tab) return;
      if (item.inUse) {
        tab.status = '独立副本';
        projects.notify();
        flash('另一窗口正在编辑此项目，已打开独立副本。');
        return;
      }
      tab.local = { ref: { id: record.id, version: record.version, temporary: item.temporary } };
      if (record.draft) {
        tab.edited = true;
        tab.local.draft = true;
        tab.local.generation = tab.generation;
      }
      tab.status = item.temporary ? '本地副本' : '浏览器副本';
      projects.notify();
      await touch(record);
    } catch (error) {
      flash('无法打开项目。' + fileMessage(error));
    }
  }
  async function remove(item) {
    if (item.temporary) session.delete(item.id);
    else await store.update(item, 'remove');
    const tab = find(item.id);
    if (tab) {
      cancel(tab);
      delete tab.local;
      if (item.manual) tab.edited = true;
      projects.notify();
    }
  }
  async function discard(tab) {
    cancel(tab);
    const local = tab.local;
    await local?.pending;
    if (local?.draft) await store.update(local.ref, 'discard');
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushAll();
  });
  window.addEventListener('pagehide', flushAll);
  window.addEventListener('storage', (event) => {
    if (event.key === preference || event.key === null) toggle(event.newValue === 'on');
  });
  return {
    first: choice === null,
    get enabled() {
      return enabled;
    },
    choose,
    changed,
    flush,
    saved,
    list,
    open,
    remove,
    discard,
    remember: (tab) => persist(tab),
    save: (tab) => persist(tab, { manual: true }),
    dismiss: (item) => store.update(item, 'dismiss'),
  };
}
