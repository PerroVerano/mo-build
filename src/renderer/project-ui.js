import { creditsOf } from '../core/credits.js';
import { boardTitle, creditTitle } from './credits.js';
import { attachBuilder } from './builder/index.js';
import { attachLayers } from './layers/index.js';
import { exampleProject } from '../core/example.js';
import { uniqueName, maxBoards } from '../core/project.js';
import { attachNewProject } from './new-project.js';
import { icon } from './icons.js';
import { attachRecentProjects } from './recent-projects.js';
import { control } from './controls.js';
import { attachPartUI } from './parts/index.js';

function dialogs(editor) {
  const { $, projects, reference } = editor;
  function accept(input, save) {
    input.oninput = () => input.setCustomValidity('');
    input.setCustomValidity('');
    const form = input.form;
    form.onsubmit = (e) => {
      e.preventDefault();
      const name = input.value.trim();
      try {
        if (!name) throw Error('请输入名称');
        if (save(name) === false) return;
        form.closest('dialog').close();
      } catch (err) {
        input.setCustomValidity(err.message);
        input.reportValidity();
      }
    };
    form.closest('dialog').showModal();
    input.select();
  }
  function nameFields(title, initial, button, exporting) {
    $('nameTitle').textContent = title;
    $('newName').value = initial.slice(0, 64);
    $('acceptName').textContent = button;
    const fields = $('creditFields');
    fields.disabled = fields.hidden = $('nameLabel').hidden = !exporting;
    for (const input of [$('creditAuthor'), $('creditSource')]) {
      input.value = '';
      input.setCustomValidity('');
      input.oninput = () => input.setCustomValidity('');
    }
  }

  editor.requestName = (title, initial, save, button = '重命名') => {
    if (projects.blocked()) return;
    nameFields(title, initial, button, false);
    accept($('newName'), save);
  };
  editor.requestPartExport = (part, save) => {
    if (projects.blocked()) return;
    nameFields('导出组件', part.name, '导出组件', true);
    const author = $('creditAuthor'),
      source = $('creditSource');
    accept($('newName'), (name) => {
      const credits = {};
      for (const [key, input] of [
        ['author', author],
        ['sourceUrl', source],
      ]) {
        try {
          Object.assign(credits, creditsOf({ [key]: input.value }));
        } catch (err) {
          input.setCustomValidity(err.message);
          input.reportValidity();
          return false;
        }
      }
      return save({ ...part, name, ...credits });
    });
  };
  editor.confirmRemoval = (title, info, action) => {
    if (projects.blocked()) return;
    $('removeTitle').textContent = title;
    $('removeInfo').textContent = info;
    $('confirmRemove').onclick = () => {
      $('removeDialog').close();
      action();
    };
    $('removeDialog').showModal();
  };
  $('exampleProject').onclick = () => {
    if (projects.blocked()) return;
    const doc = exampleProject(reference.shapes);
    doc.name = uniqueName(
      doc.name,
      projects.tabs.map((tab) => tab.data),
    );
    const tab = projects.add(doc);
    tab.status = '示例项目';
    projects.browser?.remember(tab);
    projects.notify();
  };
  const newProject = attachNewProject(editor, accept);
  for (const [key, target] of [
    ['menuNew', 'newProject'],
    ['menuOpen', 'openPlan'],
    ['menuSave', 'save'],
  ])
    $(key).onclick = () => $(target).click();
  attachRecentProjects(editor, newProject);
}

export function attachProjectUI(editor) {
  const { document, state, projects, $, mark } = editor;
  dialogs(editor);
  const { requestName, confirmRemoval } = editor;

  function newBoard(copy) {
    const boards = state.project.boards;
    const title = copy ? '复制蓝图' : '新建蓝图';
    const name = copy ? state.board.name.slice(0, 58) + ' 副本' : '整岛规划';
    requestName(
      title,
      uniqueName(name, boards),
      (name) => projects.addBoard(uniqueName(name, boards), copy),
      copy ? '复制' : '创建',
    );
  }
  $('newBoard').onclick = () => newBoard(false);
  $('duplicateBoard').onclick = () => newBoard(true);
  $('renameProject').onclick = () =>
    requestName('重命名项目', state.project.name, (name) => {
      if (name === state.project.name) return;
      state.project.name = name;
      mark();
    });
  $('renameBoard').onclick = () =>
    requestName('重命名蓝图', state.board.name, (name) => {
      if (name === state.board.name) return;
      state.board.name = uniqueName(name, state.project.boards);
      mark();
    });
  $('deleteBoard').onclick = () =>
    confirmRemoval(
      '删除「' + state.board.name + '」？',
      '删除后无法撤销。其他蓝图和组件库不受影响。',
      projects.deleteBoard,
    );
  const tabs = $('projectTabs');
  tabs.onwheel = (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      tabs.scrollLeft += e.deltaY;
    }
  };
  function renderTabs() {
    const list = [];
    for (const tab of projects.tabs) {
      const item = document.createElement('div');
      item.className = 'project-tab';
      const active = tab === state.tab;
      item.classList.toggle('current', active);
      item.classList.toggle('modified', tab.edited);
      const name = tab.data.name;
      const title = creditTitle(
        name +
          (tab.handle ? ' · ' + tab.handle.name : '') +
          (tab.edited ? (projects.browser?.saved(tab) ? ' · 草稿已保存' : ' · 未保存') : ''),
        tab.data,
      );
      const select = control(document, 'map', title, () => projects.switchTo(tab), name);
      select.setAttribute('aria-current', String(active));
      select.ondblclick = () => {
        projects.switchTo(tab);
        $('renameProject').click();
      };
      const close = control(document, 'close', '关闭 ' + name, () => projects.close(tab));
      close.disabled = tab.saving;
      item.append(select, close);
      item.onauxclick = (e) => {
        if (e.button === 1) projects.close(tab);
      };
      list.push(item);
    }
    tabs.replaceChildren(...list);
    tabs.querySelector('.current')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }
  function renderBoards() {
    const boards = state.project.boards;
    $('boardCount').textContent = boards.length;
    $('deleteBoard').disabled = boards.length === 1;
    $('newBoard').disabled = $('duplicateBoard').disabled = boards.length >= maxBoards;
    const list = boards.map(({ id, name }, i) => {
      const b = control(
        document,
        'sheet',
        boardTitle(boards[i]),
        () => projects.changeSheet(i),
        name,
      );
      b.dataset.board = id;
      b.classList.toggle('on', state.active === i);
      b.setAttribute('aria-current', String(state.active === i));
      b.ondblclick = () => $('renameBoard').click();
      if (i === state.active) b.insertAdjacentHTML('beforeend', icon('check'));
      return b;
    });
    $('boards').replaceChildren(...list);
    list[state.active]?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }
  editor.partUI = attachPartUI(editor);
  editor.layers = attachLayers(editor);
  attachBuilder(editor);
  let signature;
  editor.onProjectChange = () => {
    const key = JSON.stringify([
      projects.tabs.map((t) => [
        t.data.name,
        t.data.author,
        t.data.sourceUrl,
        t.handle?.id,
        t.edited,
        t.saving,
        projects.browser?.saved(t),
      ]),
      projects.tabs.indexOf(state.tab),
      state.active,
      state.project.boards.map((b) => [b.id, boardTitle(b)]),
    ]);
    if (signature !== key) {
      signature = key;
      renderTabs();
      renderBoards();
    }
    editor.partUI.render();
    editor.layers.render();
  };
  projects.notify();
}
