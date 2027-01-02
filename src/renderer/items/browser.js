import { canDecorate, tableSurface } from '../../core/habitats/surface.js';
import { attachItemSetup } from './setup.js';
import { planObjects } from '../../core/loads.js';
import { isStructure } from '../../core/structures.js';
import { facilityKind, itemSources, wikiRevision } from '../../core/item-data.js';
import { gameItems, searchItems } from '../../core/items.js';
import { definitions, dimensions } from '../../core/construction.js';
import { itemIcon } from '../item-model.js';
import { footprintDiagram, surfaceDiagram } from './diagram.js';

const pageSize = 30;
const filters = {
  plan: (r) => !r.restriction || !!facilityKind(r),
  reference: (r) => !!r.restriction && !facilityKind(r),
  half: (r) => !!(r.w % 1 || r.d % 1),
  table: tableSurface,
  decoration: canDecorate,
  surface: (r) => !!r.surfaces,
  mismatch: (r) => r.wikiMatch === false,
};
const overview = [80022, 1516, 2353, 80073, 2040, 80039, 140013, 2284, 1592];
const rank = (r) =>
  overview.includes(r.entityId) ? overview.indexOf(r.entityId) : overview.length;

function caption(r) {
  return [r.group, r.owner, r.level && r.level + ' 级', r.series, r.variantOf && '同名配置']
    .filter(Boolean)
    .join(' · ');
}

function note(r) {
  if (facilityKind(r)) return '放置时可选桥坡款式，按此型号计负荷。' + r.restriction;
  if (r.restriction) return r.restriction;
  if (r.type === 35) return '仅预留建筑本体，入口、广场和周边留空需另计。';
  if (r.wikiMatch === false) return '两处尺寸不同，蓝图按配置宽深预留。请在游戏中复核。';
  if (canDecorate(r))
    return '台面占 ' + r.fineRaw.join(' × ') + ' 小格。开始摆放后点桌子或柜子，进入台面。';
  if (tableSurface(r)) return '放置后右击家具选择「布置台面」，或从物品面板进入。';
  return '蓝图按矩形占地检查重叠和地形支撑。';
}

export function attachItemBrowser(editor, available) {
  const { $, document, placement, map } = editor;
  const dialog = $('itemBrowser'),
    list = $('dbList'),
    search = $('dbSearch');
  const group = $('dbGroup'),
    filter = $('dbFilter');
  let page = 0,
    matches = [],
    selected,
    turn = 0,
    plane = -1,
    replacing;
  const make = (tag, text) => {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    return el;
  };
  function sync(temporary) {
    $('dbTotal').textContent = gameItems.length ? gameItems.length + ' 条' : '待生成';
    $('dbSource').textContent = temporary
      ? '本次可用 · 请导出备份'
      : 'CozyGameData ' + itemSources.revision + ' · BWIKI ' + wikiRevision;
    const last = group.value;
    for (const option of group.querySelectorAll('[data-item-group]')) option.remove();
    for (const name of new Set(gameItems.map((r) => r.group))) {
      const option = make('option', name);
      option.value = name;
      option.setAttribute('data-item-group', '');
      group.append(option);
    }
    group.value = last;
    if (dialog.open) update();
  }
  editor.itemDatabase = attachItemSetup(editor, sync);
  $('dbManage').onclick = () => editor.itemDatabase.manage();

  function preview() {
    const surface = selected.surfaces?.[plane];
    const [w, d] = dimensions({ w: selected.w, d: selected.d, turn });
    const diagram = $('dbDiagram');
    diagram.innerHTML = surface ? surfaceDiagram(surface) : footprintDiagram(w, d, turn);
    $('dbLegend').textContent = surface
      ? surface.width +
        ' × ' +
        surface.height +
        ' 小格  ·  排除 ' +
        surface.excluded.length +
        ' 格  ·  独立于地面占地'
      : '实线 1 格  ·  虚线半格  ·  三角标示朝向';
    $('dbSize').textContent = w + ' × ' + d + ' 格';
    $('dbAngle').textContent = turn * 90 + '°';
    $('dbRotate').hidden = !!surface;
    for (const [i, id] of ['dbFootprint', 'dbSurface', 'dbSecondSurface'].entries()) {
      const button = $(id);
      button.hidden = i > 0 && !selected.surfaces?.[i - 1];
      button.classList.toggle('on', plane === i - 1);
      button.setAttribute('aria-pressed', String(plane === i - 1));
    }
    $('dbSurface').textContent = selected.surfaces?.length > 1 ? '附属 1' : '附属平面';
  }
  function detail(row, rotation = replacing?.turn ?? 0) {
    selected = row;
    turn = rotation;
    plane = -1;
    for (const el of list.children) {
      const active = el.dataset.id === selected?.id;
      el.setAttribute('aria-pressed', String(active));
    }
    $('dbDetail').hidden = !row;
    $('dbBlank').hidden = !!row;
    $('dbPlace').disabled = !row || (!!row.restriction && (!facilityKind(row) || !!replacing));
    if (!row) return;
    $('dbName').textContent = row.name;
    $('dbId').textContent = '#' + row.entityId;
    $('dbMeta').textContent = caption(row);
    $('dbLoad').textContent = '负荷 ' + (row.loadValue ?? '未收录');
    $('dbIcon').innerHTML = itemIcon(row);
    $('dbStatus').textContent = facilityKind(row)
      ? '桥坡示意'
      : row.restriction
        ? '仅查询'
        : '可规划';
    $('dbStatus').classList.toggle('reference', !!row.restriction && !facilityKind(row));
    const compare = $('dbComparison');
    compare.classList.toggle('different', row.wikiMatch === false);
    compare.textContent =
      '配置 ' +
      row.raw.join('×') +
      ' 半格（' +
      row.w +
      '×' +
      row.d +
      ' 格）' +
      (row.wiki
        ? '　BWIKI ' + row.wiki + (row.wikiMatch ? '　尺寸一致' : '　尺寸有差异')
        : '　建筑本体');
    $('dbNote').textContent = note(row);
    $('dbDetail').scrollTop = 0;
    preview();
  }

  function showPage(n, target) {
    page = n;
    const pages = Math.ceil(matches.length / pageSize);
    const rows = matches.slice(page * pageSize, (page + 1) * pageSize);
    list.replaceChildren();
    for (const r of rows) {
      const button = make('button');
      button.dataset.id = r.id;
      button.title = r.name + ' · #' + r.entityId;
      button.innerHTML = itemIcon(r);
      const name = make('span');
      name.append(make('b', r.name), make('small', caption(r)));
      const label = facilityKind(r)
        ? '桥坡示意'
        : r.restriction
          ? '仅查询'
          : r.wikiMatch === false
            ? '差异'
            : '';
      const badge = make('small', label);
      if (label === '差异') badge.className = 'different';
      button.append(name, badge, make('span', r.w + ' × ' + r.d));
      button.onclick = () => detail(r);
      list.append(button);
    }
    list.scrollTop = 0;
    $('dbEmpty').hidden = !!rows.length;
    list.hidden = !rows.length;
    $('dbPrevious').disabled = !page;
    $('dbNext').disabled = page + 1 >= pages;
    $('dbPage').textContent = pages ? page + 1 + ' / ' + pages : '0 / 0';
    $('dbCount').textContent = matches.length + ' 条记录';
    detail(rows[0], target?.turn);
  }
  function update(target) {
    matches = searchItems(search.value);
    const g = group.value;
    if (g)
      matches = matches.filter((r) =>
        g === 'building' ? r.type === 35 : g === 'furniture' ? r.type !== 35 : r.group === g,
      );
    if (filter.value) matches = matches.filter(filters[filter.value]);
    if (!g && !filter.value && !search.value.trim()) matches.sort((a, b) => rank(a) - rank(b));
    showPage(0, target);
  }

  function reset(item) {
    filter.value = group.value = '';
    search.value = item ? item.id : '';
    update(item);
  }
  async function open(item, source) {
    if (!available()) return;
    if (!gameItems.length && !(await editor.itemDatabase.ensure())) return;
    if (!available()) return;
    if (source && source !== map.sheet().items[editor.state.placement?.index]) return;
    const wasReplacing = !!replacing;
    replacing = source;
    if (item) reset(item);
    else if (replacing) {
      filter.value = search.value = '';
      group.value =
        source.id === 'house' || definitions.get(source.id).type === 35 ? 'building' : '';
      update();
    } else if (!selected || wasReplacing) reset();
    $('dbHint').textContent = replacing
      ? '替换「' +
        (source.name || definitions.get(source.id).name) +
        '」，按原中心对齐，确认后生效。'
      : '仅供静态规划。通行和净空需在游戏中确认。';
    $('dbPlaceLabel').textContent = replacing ? '预览替换' : '开始摆放';
    dialog.showModal();
    search.select();
  }
  $('openItems').onclick = () => open();
  $('dbReset').onclick = () => {
    reset();
    search.focus();
  };
  search.oninput = group.onchange = filter.onchange = () => update();
  $('dbPrevious').onclick = () => showPage(page - 1);
  $('dbNext').onclick = () => showPage(page + 1);
  $('dbFootprint').onclick = () => {
    plane = -1;
    preview();
  };
  $('dbSurface').onclick = () => {
    plane = 0;
    preview();
  };
  $('dbSecondSurface').onclick = () => {
    plane = 1;
    preview();
  };
  $('dbRotate').onclick = () => {
    turn = (turn + 1) % 4;
    preview();
  };
  $('dbPlace').onclick = () => {
    if (!available() || !selected || $('dbPlace').disabled) return;
    dialog.close();
    if (replacing) placement.replace(selected.id, turn);
    else placement.choose(selected.id, turn);
  };

  // Shortcuts are computed from the visible blueprint only. No global history
  // of another island's contents or extra fields in project files are needed.
  function render(draft, library) {
    const inspect = $('inspectItem');
    const source = draft && !isStructure(draft.item) && map.sheet().items[draft.index];
    $('replaceItem').hidden = !source;
    $('replaceItem').onclick = source ? () => open(null, source) : null;
    inspect.hidden = !definitions.get(draft?.item.id)?.entityId;
    inspect.onclick = inspect.hidden ? null : () => open(draft.item, source);
    if (!library) return;
    const shortcuts = $('dbShortcuts');
    const items = planObjects(map.sheet());
    const seen = new Set();
    shortcuts.replaceChildren();
    for (let i = items.length - 1; i >= 0 && seen.size < 3; i--) {
      const spec = definitions.get(items[i].id);
      if (!spec?.entityId || seen.has(spec.id)) continue;
      seen.add(spec.id);
      const button = make('button', spec.name);
      button.title = '再次摆放' + spec.name + ' · ' + spec.w + ' × ' + spec.d;
      const saved = items[i];
      button.onclick = () => {
        if (available()) {
          if (isStructure(saved)) placement.copy(saved);
          else placement.choose(spec.id);
        }
      };
      shortcuts.append(button);
    }
    $('dbRecent').hidden = !seen.size;
  }
  return { render };
}
