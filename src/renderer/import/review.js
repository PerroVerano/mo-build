import { definitions } from '../../core/construction.js';
import { structureStyles, plazaLanding } from '../../core/structures.js';
import { createIsland, fresh } from '../../core/island.js';
import { isPlant } from '../../core/rules.js';
import { importTerrain } from '../../core/terrain.js';
import { defaultChoices, importFeatures, isPlantSite } from '../../core/import/features.js';
import { suggestedCrossing } from '../../core/import/crossings.js';
import { assessImport } from '../../core/import/layout.js';
import { compareSurveys } from '../../core/import/compare.js';
import { readCacheFiles } from '../terrain-files.js';
import { fileMessage } from '../files.js';
import { attachSurveyMap } from './map.js';
import { describePoint, layoutSummary, sections, selectable } from './groups.js';

const pageSize = 50;
const colors = [
  ['chosen', '已选'],
  ['available', '未选'],
  ['check', '需核对'],
  ['info', '仅查看'],
];
const diffColors = [
  ['added', '新增'],
  ['removed', '消失'],
  ['changed', '变化'],
];
const selected = (result) => new Map(result.accepted.map((p) => [p.key, p.symbol]));

function snapshot(island, table, terrain) {
  const { survey, houses } = table;
  const features = importFeatures(island, survey, houses, terrain.ignoredRoads);
  return { island, features, houses, survey };
}

export function attachLayoutReview(editor, redraw) {
  const { $, document, reference } = editor;
  const dialog = $('surveyDialog'),
    toggle = $('importLayout'),
    list = $('surveyList'),
    filter = $('surveyFilter'),
    tabs = $('surveyGroups'),
    previous = $('previousCache');
  const map = attachSurveyMap(editor, (i) => focus(i, false));
  const facilities = { bridge: [], ramp: [] };
  let current, saved, housePlan, ready, draft, result, group, comparison, plantMenu;
  let rows = [],
    groups = [],
    filters = [],
    active = -1,
    page = 0,
    ticket = 0;

  function resetView() {
    ticket++;
    map.clear();
    list.replaceChildren();
    tabs.replaceChildren();
    filter.replaceChildren();
    previous.value = '';
    $('compareCache').disabled = false;
    rows = [];
    groups = [];
    filters = [];
    active = -1;
    page = 0;
    group = comparison = draft = result = plantMenu = null;
  }
  function clear() {
    if (dialog.open) dialog.close();
    resetView();
    current = saved = housePlan = ready = null;
    toggle.checked = false;
    $('surveyChoice').hidden = true;
    $('surveySummary').textContent = '';
  }
  function assess(choice) {
    return assessImport(current.island, housePlan, current.features.entries, choice);
  }
  function show(island, table, terrain) {
    if (!table?.survey) return clear();
    current = snapshot(island, table, terrain);
    $('compareCache').hidden = !!table.survey.fromCsv;
    if (!saved) {
      saved = defaultChoices(current.features.entries);
      toggle.checked = saved.size > 0;
    }
    $('surveyChoice').hidden = false;
  }
  function refresh(items) {
    housePlan = { ...fresh(), items };
    if (!current) return housePlan;
    ready = assess(saved);
    toggle.disabled = !ready.accepted.length;
    if (toggle.disabled) toggle.checked = false;
    const n = current.features.entries.filter(isPlantSite).length;
    const text = layoutSummary(ready.accepted, n);
    const extra = saved.size - ready.accepted.length;
    const gaps = current.features.entries.filter(
      (p) =>
        p.kind === 'ramp' &&
        ready.manual.has(p.key) &&
        !saved.has(p.key) &&
        !ready.covered.has(p.key),
    ).length;
    $('surveySummary').textContent =
      (n || ready.accepted.length || extra ? text : gaps ? '' : '可与旧缓存对比') +
      (extra ? ' · 已跳过 ' + extra : '') +
      (gaps ? (n || ready.accepted.length || extra ? ' · ' : '') + '坡道待核 ' + gaps : '');
    return toggle.checked ? ready.plan : housePlan;
  }
  function notice(message = '', warning = false) {
    $('surveyNotice').textContent = message || '确认后返回预览，创建项目时分层写入。';
    $('surveyNotice').classList.toggle('warning', warning);
  }
  function updateTotals() {
    $('surveyTotal').textContent = '已选　' + layoutSummary(result.accepted);
  }
  function focus(i, locate) {
    if (!rows[i]) return;
    active = i;
    if (Math.floor(i / pageSize) !== page) {
      page = Math.floor(i / pageSize);
      renderPage();
    }
    for (const row of list.children)
      row.classList.toggle('focused', Number(row.dataset.index) === i);
    const child = list.children[i % pageSize];
    if (child && !locate) child.scrollIntoView({ block: 'nearest' });
    map.focus(i, locate);
  }
  function choose(p, value, i, focusControl = 'select,input') {
    const next = new Map(draft);
    if (value) next.set(p.key, value);
    else next.delete(p.key);
    const test = assess(next);
    const lost = test.accepted.length !== next.size;
    if (!lost) {
      draft = next;
      result = test;
    }
    const problem = lost && (test.problems.get(p.key) || '与先前选择的物品冲突，已保留原选择。');
    notice(problem, !!problem);
    active = i;
    renderList(true);
    const row = list.querySelector('[data-index="' + active + '"]');
    row?.querySelector(focusControl)?.focus({ preventScroll: true });
  }
  function control(p, i) {
    const label = describePoint(p)[0];
    const problem = result.problems.get(p.key);
    const options = result.choices.get(p.key);
    if (options) {
      const group = document.createElement('div');
      group.className = 'crossing-fields';
      const select = document.createElement('select');
      select.className = 'crossing-style';
      if (result.covered.has(p.key)) {
        select.disabled = true;
        select.setAttribute('aria-label', label + ' 已合并');
        const option = document.createElement('option');
        option.value = '';
        option.textContent = '已合并';
        select.append(option);
        group.append(select);
        return group;
      }
      const [code, id] = (draft.get(p.key) || '').split('|');
      const choices = [
        ['', '不导入'],
        ['mark', '仅标记'],
      ];
      for (const [style, name] of Object.entries(structureStyles[p.kind])) {
        if (options[style]) choices.push([style, name + ' · 宽 1 格']);
        if (options[style + '2']) choices.push([style + '2', name + ' · 宽 2 格']);
      }
      for (const [value, text] of choices) {
        const option = document.createElement('option');
        const issue = options[value]?.problem;
        option.value = value;
        option.textContent = text;
        option.disabled = !!issue;
        if (issue) option.title = issue;
        select.append(option);
      }
      select.value = code;
      select.title = select.selectedOptions[0]?.textContent ?? '';
      select.setAttribute('aria-label', label + ' 导入款式和宽度');
      select.classList.toggle('chosen', !!select.value);
      select.onchange = () =>
        choose(p, select.value + (id && options[select.value]?.model ? '|' + id : ''), i);
      group.append(select);
      // The model and the catalogue id are independent. Changing only the
      // finish or width must not silently discard a load-bearing binding.
      if (options[code]?.model && facilities[p.kind].length) {
        const binding = document.createElement('select');
        binding.className = 'crossing-id';
        binding.setAttribute('aria-label', label + ' 物品库型号');
        for (const spec of [null, ...facilities[p.kind]]) {
          const opt = document.createElement('option');
          opt.value = spec?.id ?? '';
          opt.textContent = spec?.name ?? '通用 · 未计负荷';
          binding.append(opt);
        }
        binding.value = id ?? '';
        binding.title = binding.selectedOptions[0].textContent;
        binding.classList.toggle('chosen', !!id);
        binding.onchange = () =>
          choose(p, code + (binding.value ? '|' + binding.value : ''), i, '.crossing-id');
        group.append(binding);
      }
      return group;
    }
    if (isPlantSite(p)) {
      const select = plantMenu.cloneNode(true);
      select.value = draft.get(p.key) || '';
      select.setAttribute('aria-label', label + ' 导入类型');
      select.classList.toggle('chosen', !!select.value);
      select.disabled = !!problem && !select.value;
      select.onchange = () => choose(p, select.value, i);
      return select;
    }
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = draft.has(p.key);
    box.setAttribute('aria-label', label);
    box.disabled = !!problem;
    box.onchange = () => choose(p, box.checked ? 'mark' : '', i);
    return box;
  }
  function renderPage(keep = false) {
    const start = page * pageSize,
      end = Math.min(rows.length, start + pageSize);
    const old = keep ? list.scrollTop : 0;
    const fragment = document.createDocumentFragment();
    for (let i = start; i < end; i++) {
      const p = rows[i],
        row = document.createElement('div'),
        button = document.createElement('button');
      row.dataset.index = String(i);
      row.classList.toggle('focused', active === i);
      const options = result.choices.get(p.key);
      const model = options?.[draft.get(p.key)]?.model;
      const [label, explanation] = describePoint(p, model);
      const problem = result.problems.get(p.key);
      const note = document.createElement('small');
      const covered = result.covered.has(p.key);
      note.textContent =
        problem || explanation + (result.tentative.has(p.key) ? ' · 支撑待定' : '');
      if (plazaLanding(model ?? options?.wood.model, current.island.lots))
        note.textContent += ' · 广场和友邻中心外沿搭半格';
      if (model?.id) {
        const spec = definitions.get(model.id);
        note.textContent += ' · ' + spec.name + ' · 负荷 ' + (spec.loadValue ?? '未计');
      }
      const unavailable = options?.[suggestedCrossing(p)].problem;
      if (!problem && unavailable && !model) note.textContent += ' · ' + unavailable;
      if (covered) note.textContent = '已由相邻宽坡覆盖，调整宽度后可单独选择';
      note.classList.toggle(
        'warning',
        !covered &&
          (!!problem ||
            (result.manual.has(p.key) && !draft.has(p.key)) ||
            !!(unavailable && !model)),
      );
      button.className = 'survey-point';
      button.title = '定位到地图 · ' + explanation;
      button.append(label, note);
      button.onclick = () => focus(i, true);
      row.append(button);
      if (selectable(p)) row.append(control(p, i));
      fragment.append(row);
    }
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.textContent = group.id === 'changes' ? '未发现可比位置上的差异' : '暂无符合条件的位置';
      fragment.append(empty);
    }
    list.replaceChildren(fragment);
    list.scrollTop = old;
    $('surveyPager').hidden = rows.length <= pageSize;
    $('surveyRange').textContent = start + 1 + '–' + end + ' / ' + rows.length;
    $('surveyPrev').disabled = !page;
    $('surveyNext').disabled = end >= rows.length;
  }
  function selectedPlot() {
    return group.plots?.[filter.selectedIndex - filters.length];
  }
  function recommended(p) {
    if (!selectable(p) || result.problems.has(p.key) || draft.has(p.key)) return '';
    if (p.kind === 'ramp' && result.manual.has(p.key)) return '';
    const symbol = suggestedCrossing(p);
    if (result.choices.get(p.key)?.[symbol].model) return symbol;
    if (!isPlantSite(p)) return 'mark';
    if (result.tentative.has(p.key) || p.kind === 'arc') return '';
    if (result.manual.has(p.key)) {
      if (!p.unverifiedFarm || p.plot !== 'bed' || !selectedPlot()) return '';
    }
    return p.suggestion || '';
  }
  function renderList(keep = false) {
    updateTotals();
    const focused = keep && rows[active];
    for (const [i, [name, match]] of filters.entries()) {
      const count = group.list.filter(match).length;
      filter.options[i].textContent = name + ' · ' + count;
      filter.options[i].disabled = !count;
    }
    const fn = filters[filter.selectedIndex]?.[1],
      plot = selectedPlot();
    rows = plot ? plot.sites : fn ? group.list.filter(fn) : group.list;
    active = focused ? rows.indexOf(focused) : -1;
    page = !keep
      ? 0
      : active >= 0
        ? Math.floor(active / pageSize)
        : Math.max(0, Math.min(page, Math.ceil(rows.length / pageSize) - 1));
    const canSelect = rows.some(selectable),
      comparing = group.id === 'changes' || group.id === 'open';
    const choose = $('surveyChoose');
    choose.hidden = $('surveyNone').hidden = !canSelect;
    choose.disabled = !rows.some(recommended);
    choose.textContent = group.confirmPlot
      ? '确认本块花位'
      : rows.some(isPlantSite)
        ? '选用建议'
        : '选择可用项';
    choose.title = group.confirmPlot
      ? '请先选择一块地，核对没有农田后，按重复排列加入本块花位'
      : '只增加本次筛选中通过检查的位置，保留已有选择';
    $('surveyNone').disabled = !rows.some((p) => draft.has(p.key));
    renderPage(keep);
    const points = rows.map((p) => ({
      point: result.choices.has(p.key)
        ? { ...p, model: result.choices.get(p.key)[draft.get(p.key)]?.model }
        : p,
      color:
        p.change ||
        (!selectable(p)
          ? 'info'
          : draft.has(p.key) || result.covered.has(p.key)
            ? 'chosen'
            : result.problems.has(p.key) || result.manual.has(p.key)
              ? 'check'
              : 'available'),
    }));
    map.set(
      points,
      plot ? [plot.frame] : group.frames,
      active,
      comparing ? diffColors : canSelect ? colors : [['info', '仅查看']],
    );
  }
  function openGroup(next) {
    group = next;
    for (const btn of tabs.children)
      btn.setAttribute('aria-pressed', String(btn.dataset.group === group.id));
    tabs
      .querySelector('[aria-pressed="true"]')
      .scrollIntoView({ block: 'nearest', inline: 'nearest' });
    $('surveyHint').textContent = group.hint;
    filters = group.id === 'trim' ? [...group.filters] : [['全部', () => true], ...group.filters];
    filters = filters.filter(([, fn]) => group.list.some(fn));
    if (!filters.length) filters = [['全部', () => true]];
    if (group.list.some(selectable)) {
      if (group.list.some(isPlantSite)) filters.push(['需核对', (p) => result.manual.has(p.key)]);
      filters.push(
        ['已选', (p) => draft.has(p.key)],
        ['无法放置', (p) => result.problems.has(p.key)],
      );
    }
    filter.replaceChildren(...filters.map(() => document.createElement('option')));
    if (group.plots) {
      const areas = document.createElement('optgroup');
      areas.label = '按地块查看 · 左上角坐标';
      for (const [i, plot] of group.plots.entries()) {
        const option = document.createElement('option');
        const { x, z } = plot.frame;
        option.textContent = '第 ' + (i + 1) + ' 块 (' + x + ', ' + z + ')';
        option.disabled = !plot.sites.length;
        areas.append(option);
      }
      filter.append(areas);
    }
    filter.selectedIndex = 0;
    filter.disabled = filter.options.length === 1;
    map.fit();
    renderList();
    notice(
      group.id === 'changes' || group.id === 'open'
        ? '对比结果仅供查看，不改变所选布局。'
        : group.list.some(isPlantSite)
          ? '选择种类即可加入。支撑待定的点请先在游戏里核实。'
          : '点坐标放大查看，拖动地图平移，滚轮缩放。',
    );
  }
  function renderTabs(compare = false) {
    groups = sections(current.features, comparison);
    if (!groups.length)
      groups = [
        {
          id: 'empty',
          label: '岛上布局',
          count: 0,
          filters: [],
          frames: [],
          list: [],
          hint: '没有识别到额外布局。可以选择同一座岛的旧缓存，查看住宅与原始地形的变化。',
        },
      ];
    tabs.replaceChildren(
      ...groups.map((g) => {
        const b = document.createElement('button'),
          count = document.createElement('small');
        b.dataset.group = g.id;
        count.textContent = String(g.count);
        b.append(g.label, count);
        b.onclick = () => openGroup(g);
        return b;
      }),
    );
    openGroup(compare ? groups.at(-1) : groups[0]);
  }
  function batch(add) {
    const next = new Map(draft);
    for (const p of rows) {
      if (!add) next.delete(p.key);
      else {
        const symbol = recommended(p);
        if (symbol) next.set(p.key, symbol);
      }
    }
    const test = assess(next);
    const choices = selected(test);
    if (add && [...draft.keys()].some((k) => !choices.has(k))) {
      notice('与先前选择冲突，已保留原选择。请逐项核对。', true);
      return;
    }
    const count = Math.abs(choices.size - draft.size),
      skipped = next.size - choices.size;
    draft = choices;
    result = skipped ? assess(draft) : test;
    renderList(true);
    notice(
      (add ? '已增加 ' : '已取消 ') +
        count +
        ' 处' +
        (skipped ? '，另有 ' + skipped + ' 处未通过检查。' : '。'),
      !!skipped,
    );
  }
  function open() {
    if (!current || dialog.open) return;
    resetView();
    draft = toggle.checked ? selected(ready) : new Map();
    result = assess(draft);
    plantMenu = document.createElement('select');
    facilities.bridge.length = facilities.ramp.length = 0;
    for (const spec of [null, ...definitions.values()]) {
      if (spec?.facilityKind) facilities[spec.facilityKind].push(spec);
      if (spec && (!isPlant(spec) || spec.restriction || spec.topOnly)) continue;
      const option = document.createElement('option');
      option.value = spec?.id || '';
      option.textContent = spec ? spec.name + ' ' + spec.w + '×' + spec.d : '不导入';
      plantMenu.append(option);
    }
    dialog.showModal();
    map.start(current.island, housePlan.items);
    renderTabs();
  }
  previous.onchange = async () => {
    const files = Array.from(previous.files);
    previous.value = '';
    if (!files.length || !current || !dialog.open) return;
    const job = ++ticket;
    const valid = () => ticket === job && dialog.open;
    $('compareCache').disabled = true;
    notice('正在比较同一座岛的两份缓存…');
    try {
      const table = await readCacheFiles(files);
      if (!valid()) return;
      const t = await importTerrain(table.csv, reference, table.survey);
      if (!valid()) return;
      const other = snapshot(createIsland(t.shapes, t.sources), table, t);
      const diff = compareSurveys(other, current);
      const a = table.survey,
        b = current.survey;
      if (
        !a.measured ||
        !b.measured ||
        a.limited ||
        b.limited ||
        !a.houseKnown ||
        !b.houseKnown ||
        a.bankKnown !== b.bankKnown
      )
        diff.warning = ' 部分数据缺失，仅比较双方共有的依据。';
      if (!a.farmKnown || !b.farmKnown)
        diff.warning = (diff.warning || '') + ' 农田数据不全，低矮标记可能包含农田。';
      comparison = diff;
      renderTabs(true);
    } catch (error) {
      if (valid()) {
        if (comparison) {
          comparison = null;
          renderTabs();
        }
        notice(fileMessage(error), true);
      }
    } finally {
      if (valid()) $('compareCache').disabled = false;
    }
  };
  $('surveyChoose').onclick = () => batch(true);
  $('surveyNone').onclick = () => batch(false);
  $('surveyPrev').onclick = () => {
    page--;
    renderPage();
  };
  $('surveyNext').onclick = () => {
    page++;
    renderPage();
  };
  filter.onchange = () => {
    renderList();
    if (group.plots) map.fit(selectedPlot()?.frame);
  };
  $('reviewLayout').onclick = open;
  $('compareCache').onclick = () => previous.click();
  toggle.onchange = redraw;
  $('confirmLayout').onclick = () => {
    saved = new Map(draft);
    toggle.checked = saved.size > 0;
    redraw();
    dialog.close();
  };
  dialog.onclose = () => {
    if (!dialog.open) resetView();
  };
  return { show, refresh, clear, choices: () => (toggle.checked && ready ? ready.accepted : []) };
}
