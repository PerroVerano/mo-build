import { fileMessage, readWithItems } from './files.js';
import { fresh } from '../core/island.js';
import { newStack } from '../core/layers.js';
import {
  createProject,
  filename,
  maxBoards,
  maxParts,
  nextBoardId,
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
    const error = state.tab.local?.error;
    const backedUp = state.edited && editor.projects.browser?.saved(state.tab);
    $('state').textContent = error
      ? '保存失败'
      : !state.edited
        ? state.tab.status
        : backedUp
          ? '草稿已保存'
          : '未保存';
    $('state').title =
      error || (backedUp ? '草稿保存在此浏览器中。用「导出」下载 .mobuild 项目文件。' : '');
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
    boards.push({
      id: nextBoardId(boards),
      name,
      ...(copy && state.board.guide ? { guide: state.board.guide } : {}),
      plan: copy ? structuredClone(state.board.plan) : fresh(),
      stack: copy ? structuredClone(state.board.stack) : newStack(),
    });
    changeSheet(boards.length - 1);
    mark();
  }
  function importBoard(board) {
    const { boards } = state.project;
    if (blocked() || boards.length >= maxBoards || board.id !== nextBoardId(boards))
      throw Error('项目已变化，请重新预览。');
    const before = structuredClone({ plan: state.board.plan, stack: state.board.stack });
    boards.push(board);
    changeSheet(boards.length - 1);
    state.history.past.push(before);
    state.history.recent = board.stack.steps.at(-1).bounds;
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
      if (native) {
        capture();
        const name = filename(tab.data.name);
        const text = writeProject(tab.data);
        const saved = await native.save(
          name,
          new TextEncoder().encode(text).buffer,
          tab.handle?.id,
          as,
        );
        if (!saved) return false;
        tab.handle = saved;
      } else if (!(await editor.projects.browser.save(tab))) return false;
      tab.starter = false;
      tab.status = native ? '已保存' : '已保存到浏览器';
      if (tab.generation !== generation) return false;
      tab.edited = false;
      if (native && state.tab === tab) flash('已保存 ' + tab.handle.name);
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
      info.textContent = browser
        ? '保存后可从此浏览器的「最近打开」继续编辑。选择「不保存」会丢弃本次修改和草稿。'
        : '选择「不保存」会丢弃这个项目中对蓝图和组件的修改。';
      $('keepDraft').hidden = !browser?.enabled;
      $('keepDraft').onclick = async () => {
        const generation = tab.generation;
        if ((await browser.flush(tab, true)) && generation === tab.generation) {
          $('closeDialog').close();
          remove(tab);
        } else {
          info.classList.add('danger');
          info.textContent = tab.local?.error || '无法保留草稿，请取消后用「导出」备份项目。';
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
  $('saveAs').onclick = () => {
    if (native) return save(true);
    $('exportButton').click();
    $('exportProject').focus();
  };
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
    importBoard,
    deleteBoard,
    keepPart,
  };
}
