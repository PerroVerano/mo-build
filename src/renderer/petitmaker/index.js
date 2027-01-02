import { idx } from '../../core/island.js';
import { gameLevel, location } from '../../core/rules.js';
import { petitMakerPreview, petitMakerFile } from '../../core/petitmaker.js';
import { filename } from '../../core/project.js';
import { attachMap } from './map.js';
import { attachPetitImport } from './import.js';

const pageSize = 48;
const tabs = { exact: 'pmExact', approximate: 'pmApproximate', skipped: 'pmSkipped' };
const total = (n) => n.toLocaleString('zh-CN');
// Even two long Unicode names must fit in a single 255-byte filename.
const shortName = (name) => Array.from(filename(name)).slice(0, 26).join('');

export function attachPetitMaker(editor) {
  attachPetitImport(editor);
  const { $, state, island, reference, flash, projects, document, download } = editor;
  const dialog = $('petitDialog'),
    list = $('pmRows'),
    filter = $('pmFilter'),
    save = $('pmSave');
  const map = attachMap(editor, select);
  let preview, name, category, rows, page, selected;
  function kind(row) {
    if (row.title) return row.title;
    const i = idx(row.x, row.z);
    return preview.terrain.ground[i] === 3 ? '水域' : preview.terrain.h[i] ? '山体' : '平地';
  }
  function describe(row) {
    if (row.title) return row.title;
    const level = gameLevel(preview.terrain.h[idx(row.x, row.z)]);
    return kind(row) + ' · 第 ' + level + ' 层';
  }
  function select(row) {
    if (row) {
      const next = Math.floor(rows.indexOf(row) / pageSize);
      if (next !== page) showPage(next);
    }
    selected?.setAttribute('aria-pressed', 'false');
    selected = null;
    if (row) {
      selected = list.children[rows.indexOf(row) % pageSize];
      selected.setAttribute('aria-pressed', 'true');
      selected.scrollIntoView({ block: 'nearest' });
    }
    const { mountain, water } = preview.counts;
    $('pmPoint').textContent = row
      ? location(row) + ' · ' + describe(row)
      : '山体 ' + total(mountain) + ' 格 · 水域 ' + total(water) + ' 格 · 点选明细定位';
    map.show(preview.terrain, rows, row, category);
  }
  function showPage(n) {
    page = n;
    const pages = Math.max(1, Math.ceil(rows.length / pageSize));
    $('pmPrev').disabled = page === 0;
    $('pmNext').disabled = page >= pages - 1;
    $('pmPage').textContent = page + 1 + ' / ' + pages;
    list.replaceChildren();
    for (const row of rows.slice(page * pageSize, (page + 1) * pageSize)) {
      const button = document.createElement('button');
      const at = document.createElement('span');
      at.textContent = location(row);
      const detail = document.createElement('strong');
      detail.textContent = describe(row);
      button.append(at, detail);
      if (row.reason) {
        const reason = document.createElement('small');
        reason.textContent = row.reason;
        button.append(reason);
      }
      if (row.risky) button.className = 'pm-risk';
      button.setAttribute('aria-pressed', 'false');
      button.onclick = () => select(row);
      list.append(button);
    }
    if (!rows.length)
      list.textContent = category === 'skipped' ? '没有需要跳过的内容' : '没有符合条件的地形';
    list.scrollTop = 0;
  }
  function applyFilter() {
    const value = filter.value;
    rows = preview[category].filter(
      (row) => !value || row.causes?.has(value) || kind(row) === value,
    );
    showPage(0);
    select(null);
  }
  function choose(key) {
    category = key;
    const options = new Map();
    $('pmLegend').hidden = key === 'exact' || !preview[key].length;
    $('pmLegend').querySelector('span').textContent =
      key === 'skipped' ? '紫色标出跳过项' : '橙色近似 · 红色风险';
    for (const [k, id] of Object.entries(tabs)) $(id).setAttribute('aria-pressed', k === key);
    for (const row of preview[key]) {
      for (const label of row.causes ?? [kind(row)]) {
        options.set(label, (options.get(label) ?? 0) + 1);
      }
    }
    filter.replaceChildren();
    function option(value, label) {
      const item = document.createElement('option');
      item.value = value;
      item.textContent = label;
      filter.append(item);
    }
    option('', '全部' + (key === 'skipped' ? '内容' : '地形'));
    for (const [label, n] of options) option(label, label + ' · ' + total(n));
    filter.disabled = !options.size;
    applyFilter();
  }
  for (const [key, id] of Object.entries(tabs)) $(id).onclick = () => choose(key);
  filter.onchange = applyFilter;
  $('pmFit').onclick = () => select(null);
  $('pmPrev').onclick = () => {
    showPage(page - 1);
    select(null);
  };
  $('pmNext').onclick = () => {
    showPage(page + 1);
    select(null);
  };
  $('exportPetit').onclick = () => {
    if (projects.blocked() || document.querySelector('dialog[open]')) return;
    const original = $('original').checked;
    try {
      preview = petitMakerPreview({ island, reference, plan: state.board.plan, original });
    } catch (error) {
      flash('无法导出谷地工坊地形。' + error.message);
      return;
    }
    const { counts } = preview;
    name =
      '莫建-PetitMaker-禾夏-' +
      shortName(state.project.name) +
      '-' +
      shortName(state.board.name) +
      '.json';
    $('pmMarks').checked = true;
    $('pmSource').textContent = state.project.name + ' / ' + state.board.name;
    $('pmOriginal').textContent = original ? '含原地形' : '原地形已关';
    $('pmFixed').textContent = '广场与友邻中心的 ' + counts.fixed + ' 格固定地基按第 2 层写入。';
    $('pmWarning').hidden = !counts.risky;
    $('pmWarning').textContent = counts.risky
      ? '谷地工坊载入时可能调整 ' +
        total(counts.risky) +
        ' 格地形。请核对标红项，文件将保留原高度。'
      : '';
    save.querySelector('span').textContent = counts.risky ? '按原高度导出' : '导出 JSON';
    save.disabled = false;
    for (const [key, id] of Object.entries(tabs))
      $(id).querySelector('b').textContent =
        total(counts[key]) + (key === 'skipped' ? ' 项' : ' 格');
    dialog.showModal();
    choose(counts.approximate ? 'approximate' : counts.skipped ? 'skipped' : 'exact');
  };
  dialog.onclose = () => {
    if (dialog.open) return;
    preview = rows = selected = null;
    list.replaceChildren();
    map.clear();
  };
  save.onclick = async () => {
    if (!dialog.open || !preview || save.disabled) return;
    const snapshot = preview;
    save.disabled = true;
    try {
      const blob = new Blob([JSON.stringify(petitMakerFile(snapshot))], {
        type: 'application/json',
      });
      if ((await download(blob, name)) && preview === snapshot && dialog.open) {
        dialog.close();
        flash(editor.window.moDesktop ? '已导出禾夏地形' : '已开始下载禾夏地形');
      }
    } catch (error) {
      flash('无法导出谷地工坊地形。' + error.message);
    } finally {
      if (preview === snapshot) save.disabled = false;
    }
  };
}
