import { fileMessage, readWithItems } from './files.js';
import { fresh } from '../core/island.js';
import { newStack } from '../core/layers.js';
import {
  createProject,
  filename,
  maxBoards,
  maxParts,
  readProject,
  writeProject,
} from '../core/project.js';

export function newTab(data, handle = null) {
  return {
    data,
    handle,
    edited: false,
    generation: 0,
    status: handle ? '已保存' : '新项目',
    saving: false,
  };
}

export function attachProjects(editor, restore) {
  const { state, island, reference, $, tools, flash, mark, window } = editor;
  const native = window.moDesktop?.projects;
  const tabs = [state.tab];
  const blocked = () =>
    !!(
      state.review ||
      state.selecting ||
      state.draft ||
      state.drag ||
      state.preview?.busy() ||
      state.placement?.pressed
    );
  function notify() {
    const backedUp = state.edited && editor.projects.browser?.saved(state.tab);
    $('state').textContent = !state.edited
      ? state.tab.status
      : backedUp
        ? '草稿已保存'
        : state.tab.local?.error
          ? '草稿保存失败'
          : '未保存';
    $('state').title = backedUp ? '草稿保存在此浏览器中。保存项目可下载 .mobuild 文件。' : '';
    $('viewName').textContent = state.board.name;
    editor.document.title =
      (state.edited ? '● ' : '') + state.project.name + ' — ' + state.board.name + ' · MoBuild';
    editor.lots.remaining();
    editor.onProjectChange?.();
    editor.refresh();
  }
  function capture() {
    const { mode, range } = state;
    state.project.lots = island.lots;
    state.project.settings = {
      mode,
      range,
      original: $('original').checked,
      outline: $('outline').checked,
      limit: $('limit').checked,
    };
  }
  function rememberView() {
    if (state.cw && state.ch)
      state.history.view = {
        scale: state.size / state.baseSize,
        x: (state.cw / 2 - state.left) / state.size,
        y: (state.ch / 2 - state.topY) / state.size,
      };
    if (state.in3D) state.history.camera = state.preview.camera();
  }
  function activate() {
    state.revision++;
    state.hover = state.measure = state.inspection = state.forecastIssue = null;
    state.selectedPart = null;
    editor.resetAgent?.();
    editor.placement.reset();
    $('construction').scrollTop = 0;
    $('canvasOptions').scrollTop = 0;
    $('msg').hidden = true;
    tools();
    editor.fit();
    const view = state.history.view;
    if (view) {
      state.size = view.scale * state.baseSize;
      state.left = state.cw / 2 - view.x * state.size;
      state.topY = state.ch / 2 - view.y * state.size;
    }
    if (state.in3D) state.preview.sync(false);
    notify();
  }
  function switchTo(tab) {
    if (blocked() || tab === state.tab || !tabs.includes(tab)) return;
    if (state.tab.local?.timer) editor.projects.browser.flush(state.tab);
    capture();
    rememberView();
    state.tab = tab;
    island.useTerrain(tab.data.terrain ?? reference, !!tab.data.terrain);
    island.lots = tab.data.lots;
    restore(tab.data.settings);
    editor.lots.fixedSummary();
    activate();
  }
  function add(data, handle, dirty = false) {
    if (blocked()) return;
    const tab = newTab(data, handle);
    const replace = tabs.length === 1 && state.tab.starter && !state.edited && !state.tab.saving;
    tabs.push(tab);
    switchTo(tab);
    if (replace) tabs.shift();
    if (dirty) mark();
    else notify();
    return tab;
  }
  function create(name, terrain, houses, selected) {
    return add(
      createProject(terrain ?? reference, name, terrain ? 'import' : 'blank', houses, selected),
      null,
      true,
    );
  }
  function changeSheet(index) {
    if (blocked() || !state.project.boards[index] || index === state.active) return;
    rememberView();
    state.active = index;
    activate();
  }
  function addBoard(name, copy = false) {
    if (blocked()) return;
    const boards = state.project.boards;
    if (boards.length >= maxBoards) throw Error('每个项目最多 ' + maxBoards + ' 张蓝图');
    let n = 2;
    while (boards.some((b) => b.id === 'plan-' + n)) n++;
    boards.push({
      id: 'plan-' + n,
      name,
      ...(copy && state.board.guide ? { guide: state.board.guide } : {}),
      plan: copy ? structuredClone(state.board.plan) : fresh(),
      stack: copy ? structuredClone(state.board.stack) : newStack(),
    });
    changeSheet(boards.length - 1);
    mark();
  }
  function deleteBoard() {
    const boards = state.project.boards;
    if (blocked() || boards.length === 1) return;
    boards.splice(state.active, 1);
    state.active = Math.min(state.active, boards.length - 1);
    activate();
    mark();
  }
  function keepPart(part) {
    if (blocked()) return;
    const library = state.project.library;
    if (library.length >= maxParts) throw Error('组件库已满。导出要保留的组件后，删除不用的组件');
    // Imported titles belong to the original design. Duplicates are distinct entries.
    const entry = { ...part };
    library.unshift(entry);
    mark();
    return entry;
  }
  async function save(as = false) {
    if (blocked() || state.tab.saving) return false;
    const tab = state.tab;
    tab.saving = true;
    const { generation } = tab;
    try {
      capture();
      const name = filename(tab.data.name);
      const text = writeProject(tab.data);
      if (native) {
        const saved = await native.save(
          name,
          new TextEncoder().encode(text).buffer,
          tab.handle?.id,
          as,
        );
        if (!saved) return false;
        tab.handle = saved;
      } else {
        const saved = await editor.download(
          new Blob([text], { type: 'application/json' }),
          name + '.mobuild',
        );
        if (!saved) return false;
        if (generation === tab.generation) await editor.projects.browser?.remember(tab, text);
      }
      tab.starter = false;
      tab.status = native ? '已保存' : '已开始下载';
      if (tab.generation !== generation) return false;
      tab.edited = false;
      if (state.tab === tab) flash(native ? '已保存 ' + tab.handle.name : '已开始下载项目文件');
      return true;
    } catch (err) {
      flash('无法保存项目。' + fileMessage(err));
      return false;
    } finally {
      tab.saving = false;
      notify();
    }
  }
  let opening = false;
  async function open(recentId) {
    if (blocked() || opening) return;
    if (!native) return $('planFile').click();
    opening = true;
    let result;
    try {
      result = await native.open(recentId);
      if (!result) return;
      const found = tabs.find((t) => t.handle?.id === result.id);
      if (found) {
        switchTo(found);
        return;
      }
      const doc = await readWithItems(editor, () => readProject(result.text, reference.shapes));
      if (!doc || blocked()) return;
      if (!add(doc, { id: result.id, name: result.name })) return;
      await native.remember(result.id);
    } catch (err) {
      flash('无法打开项目。' + fileMessage(err));
    } finally {
      if (result && !tabs.some((t) => t.handle?.id === result.id)) await native.release(result.id);
      opening = false;
    }
  }
  function close(tab = state.tab) {
    if (blocked() || tab.saving || !tabs.includes(tab)) return;
    if (tab.edited) {
      switchTo(tab);
      $('closeTitle').textContent = '保存对「' + tab.data.name + '」的修改？';
      const { browser } = editor.projects;
      const info = $('closeInfo');
      info.classList.remove('danger');
      info.textContent = browser?.enabled
        ? '保留草稿可在此浏览器继续编辑。选择「不保存」会丢弃本次修改和自动保存的草稿。'
        : '选择「不保存」会丢弃这个项目中对蓝图和组件的修改。';
      $('keepDraft').hidden = !browser?.enabled;
      $('saveClose').textContent = browser ? '下载并关闭' : '保存并关闭';
      $('keepDraft').onclick = async () => {
        const generation = tab.generation;
        if ((await browser.flush(tab, true)) && generation === tab.generation) {
          $('closeDialog').close();
          remove(tab);
        } else {
          info.classList.add('danger');
          info.textContent = tab.local?.error || '无法保留草稿，请下载项目文件。';
        }
      };
      $('saveClose').onclick = async () => {
        $('closeDialog').close();
        if (await save()) remove(tab);
      };
      $('discardClose').onclick = async () => {
        if (browser) {
          try {
            await browser.discard(tab);
          } catch (error) {
            info.classList.add('danger');
            info.textContent = '无法丢弃草稿。' + fileMessage(error);
            return;
          }
        }
        $('closeDialog').close();
        remove(tab);
      };
      $('closeDialog').showModal();
    } else remove(tab);
  }
  function remove(tab) {
    const index = tabs.indexOf(tab);
    if (index < 0 || blocked()) return;
    if (tabs.length === 1) {
      const blank = newTab(createProject(reference));
      blank.starter = true;
      tabs.push(blank);
    }
    if (state.tab === tab) switchTo(tabs[index + 1] || tabs[index - 1]);
    tabs.splice(index, 1);
    if (tab.handle) native?.release(tab.handle.id);
    notify();
  }
  $('openPlan').onclick = () => open();
  $('save').onclick = () => save();
  $('saveAs').onclick = () => save(true);
  $('closeProject').onclick = () => close();
  window.onbeforeunload = (e) => {
    if (tabs.some((t) => t.saving || (t.edited && !editor.projects.browser?.saved(t)))) {
      e.preventDefault();
      e.returnValue = true;
    }
  };
  return {
    tabs,
    capture,
    blocked,
    notify,
    open,
    create,
    add,
    switchTo,
    close,
    save,
    changeSheet,
    addBoard,
    deleteBoard,
    keepPart,
  };
}
