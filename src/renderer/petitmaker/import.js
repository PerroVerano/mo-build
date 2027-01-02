import { maxBoards, uniqueName } from '../../core/project.js';
import {
  parsePetitMap,
  petitLimit,
  previewPetitImport,
  preparePetitBoard,
  wholeMap,
} from '../../core/petit-import.js';
import { creditTitle } from '../credits.js';
import { fileMessage } from '../files.js';
import { checkRows, pointText } from '../builder/check-rows.js';
import { attachImportMap } from './import-map.js';

const categories = {
  changes: ['piChanges', 'piCount', '地形变化', '#c65a1bbb'],
  skipped: ['piSkipped', 'piSkippedCount', '将跳过', '#6737acba'],
  conflicts: ['piConflicts', 'piConflictCount', '施工冲突', '#e62954'],
};
const changes = { flat: '平地', water: '水面', mountain: '山体' };
const kind = (r) => (r.message ? '施工冲突' : r.to ? changes[r.kind] : r.kind);
const detail = (r) => r.message ?? r.reason ?? r.from + ' → ' + r.to;
const describe = (r) => [kind(r), r.x === undefined ? '文件' : pointText(r), detail(r)];

export function attachPetitImport(editor) {
  const { $, state, projects, document, reference, island, flash } = editor;
  const file = $('piFile'),
    dialog = $('petitImport'),
    filter = $('piFilter'),
    form = $('piRange');
  const fields = Object.fromEntries(
    ['x', 'z', 'w', 'd'].map((k) => [k, $('pi' + k.toUpperCase())]),
  );
  let request = 0,
    picking,
    design,
    context,
    page,
    category,
    rows,
    locate;
  const map = attachImportMap(editor, apply, (r) => locate(rows.indexOf(r), false));
  function warning(text = '') {
    $('piWarning').hidden = !text;
    $('piWarning').textContent = text;
  }
  function list() {
    rows = page[category].filter((r) => !filter.value || kind(r) === filter.value);
    locate = checkRows(editor, $('piList'), rows, describe, (r) => {
      const [title, where, text] = describe(r);
      $('piPoint').textContent = where + ' · ' + title + ' · ' + text;
      map.focus(r);
    });
    map.show({
      ...page,
      rows,
      before: context.board.plan,
      original: context.original,
      color: categories[category][3],
    });
    $('piPoint').textContent = rows.length
      ? '点击标记或明细放大位置，滚轮缩放。'
      : '当前范围无此类记录。';
  }
  filter.onchange = list;
  function choose(k) {
    category = k;
    for (const [name, [button]] of Object.entries(categories))
      $(button).setAttribute('aria-pressed', String(name === k));
    filter.replaceChildren();
    const totals = new Map();
    for (const row of page[k]) totals.set(kind(row), (totals.get(kind(row)) ?? 0) + 1);
    const add = (value, text) => {
      const el = document.createElement('option');
      el.value = value;
      el.textContent = text;
      filter.append(el);
    };
    add('', '全部' + categories[k][2]);
    for (const [label, count] of totals) add(label, label + ' · ' + count);
    filter.disabled = !totals.size;
    list();
  }
  for (const [key, [id]] of Object.entries(categories)) $(id).onclick = () => choose(key);
  function refresh() {
    const { counts, changes, conflicts, skipped, box } = page;
    for (const [k, field] of Object.entries(fields)) field.value = box[k];
    for (const [name, [button, count]] of Object.entries(categories)) {
      $(count).textContent = page[name].length;
      $(button).disabled = !page[name].length;
    }
    $('piSummary').textContent =
      (box === wholeMap ? '整张设计' : '选区 ' + box.w + ' × ' + box.d) +
      ' · 山体 ' +
      counts.mountain +
      ' · 水面 ' +
      counts.water +
      ' · 平地 ' +
      counts.flat +
      ' · 吻合 ' +
      counts.matched +
      ' · 固定区与海岸保留 ' +
      counts.protected +
      ' 格';
    $('piImpact').textContent = counts.flat
      ? '新蓝图有 ' + counts.flat + ' 格山体或水面将变为平地。可框选缩小范围，原蓝图保留。'
      : '只导入所选范围内的山水，原蓝图保留。';
    $('piImpact').classList.toggle('flattening', !!counts.flat);
    const reason = conflicts.length
      ? '有 ' + conflicts.length + ' 处冲突。请缩小范围或先修改蓝图。'
      : !changes.length
        ? '所选范围没有可导入的地形差异。'
        : '';
    warning(reason);
    $('piConfirm').disabled = !!reason;
    choose(
      conflicts.length ? 'conflicts' : changes.length || !skipped.length ? 'changes' : 'skipped',
    );
  }
  function apply(box) {
    try {
      page = previewPetitImport(context, design, box);
      refresh();
    } catch (error) {
      warning(fileMessage(error));
      $('piConfirm').disabled = true;
    }
  }
  form.oninput = () => {
    warning('范围已修改。点「应用范围」重新核对后再生成。');
    $('piConfirm').disabled = true;
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    apply(Object.fromEntries(Object.entries(fields).map(([k, field]) => [k, field.valueAsNumber])));
  };
  function current(c) {
    return (
      c.board === state.board &&
      state.tab === c.tab &&
      state.tab.generation === c.generation &&
      c.original === $('original').checked &&
      !projects.blocked()
    );
  }
  function target() {
    return {
      island,
      reference,
      project: state.project,
      board: state.board,
      original: $('original').checked,
      tab: state.tab,
      generation: state.tab.generation,
    };
  }
  $('importPetit').onclick = () => {
    if (projects.blocked() || document.querySelector('dialog[open]')) return;
    if (state.project.boards.length >= maxBoards)
      return flash('每个项目最多 ' + maxBoards + ' 张蓝图。');
    ++request;
    picking = target();
    file.click();
  };
  file.oncancel = () => {
    picking = null;
  };
  file.onchange = async () => {
    const c = picking ?? target();
    picking = null;
    const input = file.files[0];
    file.value = '';
    if (!input || projects.blocked() || document.querySelector('dialog[open]')) return;
    const ticket = ++request;
    try {
      if (!current(c)) throw Error('当前项目或蓝图已变化，请重新选择文件。');
      if (!/\.json$/i.test(input.name) || input.size > petitLimit)
        throw Error('请选择不超过 56 MiB 的地图 JSON。');
      if (state.project.boards.length >= maxBoards)
        throw Error('每个项目最多 ' + maxBoards + ' 张蓝图。');
      const text = await input.text();
      if (request !== ticket || document.querySelector('dialog[open]')) return;
      if (!current(c)) throw Error('当前项目或蓝图已变化，请重新选择文件。');
      const source = parsePetitMap(text, input.name);
      const preview = previewPetitImport(c, source);
      context = c;
      design = source;
      page = preview;
      const { origin } = source;
      const name = uniqueName(origin.name, c.project.boards);
      $('piCredit').textContent =
        creditTitle('禾夏 · ' + origin.name, origin) +
        (origin.description ? '\n' + origin.description : '');
      $('piTarget').textContent =
        c.project.name +
        ' / ' +
        c.board.name +
        ' → ' +
        name +
        ' · ' +
        (c.original ? '含原地形' : '原地形已关');
      $('piTarget').title = $('piTarget').textContent;
      $('piMarks').checked = true;
      dialog.showModal();
      refresh();
    } catch (error) {
      if (ticket === request) flash('无法导入谷地工坊地形。' + fileMessage(error));
    }
  };
  $('piConfirm').onclick = () => {
    if (!dialog.open || !page || $('piConfirm').disabled) return;
    try {
      if (!current(context)) throw Error('当前蓝图已变化，请重新预览。');
      const board = preparePetitBoard(context, design, page.box);
      projects.importBoard(board);
      dialog.close();
      flash('已生成「' + board.name + '」，原蓝图已保留。');
    } catch (error) {
      warning(fileMessage(error));
    }
  };
  dialog.onclose = () => {
    if (dialog.open) return;
    ++request;
    design = context = page = category = rows = locate = null;
    $('piList').replaceChildren();
    $('piCredit').textContent = '';
    map.clear();
  };
}
