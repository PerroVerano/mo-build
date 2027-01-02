import { heightMarker, heightSourceNames } from '../../core/island.js';
import { terrainGroups } from '../../core/builder/compare.js';
import { gameLevel } from '../../core/rules.js';
import { control } from '../controls.js';

const names = {
  high: '过高',
  low: '过低',
  missingWater: '缺水',
  extraWater: '多水',
  waterLevel: '水位不符',
  pending: '待核',
  matched: '吻合',
};
const pageSize = 40;
function surface(value) {
  if (!value || heightMarker(value.source) === 2) return '缺测';
  const prefix = heightMarker(value.source) === 1 ? '推算' : '';
  return prefix + (value.water ? '水面' : '干地') + '第 ' + gameLevel(value.height) + ' 层';
}
const category = ({ kind }) => (kind === 'pending' || kind === 'matched' ? kind : 'different');
const at = (c) => 'X ' + c.x + '　Z ' + c.z;
export const checkLabel = (c) =>
  names[c.kind] + (c.change === 'aligned' ? ' · 刚达标' : c.change === 'rework' ? ' · 需返工' : '');
function levels(c) {
  const delta = c.actual ? c.actual.height - c.target.height : 0;
  const difference =
    delta && c.kind !== 'pending'
      ? ' · ' + (delta > 0 ? '高 ' : '低 ') + Math.abs(delta) + ' 层'
      : '';
  return surface(c.actual) + ' → ' + surface(c.target) + difference;
}

export function attachCheckList({ $, document }, map) {
  const pane = $('checkResults'),
    list = $('checkGroups'),
    kind = $('checkKind');
  const filters = [...pane.querySelectorAll('[data-filter]')];
  let report, groups, filter, index, page, offset;
  function locate(n, k = 0, zoom = true) {
    const group = groups[n],
      cell = group.cells[k];
    index = n;
    offset = k;
    const start = Math.floor(index / pageSize);
    if (page !== start) renderPage(start);
    for (const [j, b] of [...list.children].entries()) {
      b.setAttribute('aria-pressed', String(j + page * pageSize === index));
    }
    const source = cell.actual ? heightSourceNames[cell.actual.source] : '无对应角点';
    $('checkPoint').textContent =
      at(cell) +
      ' · ' +
      checkLabel(cell) +
      '　' +
      source +
      (heightMarker(cell.target.source)
        ? ' · 目标底图' + heightSourceNames[cell.target.source]
        : '') +
      '\n实景 ' +
      levels(cell);
    $('checkWalk').hidden = group.cells.length <= 1;
    $('checkPosition').textContent = k + 1 + ' / ' + group.cells.length;
    $('checkPrev').disabled = k === 0;
    $('checkNext').disabled = k === group.cells.length - 1;
    map.focus(cell, zoom ? (k ? { ...cell, w: 1, d: 1 } : group.box) : null);
  }
  function renderPage(next) {
    page = next;
    list.replaceChildren();
    const start = pageSize * page,
      pages = Math.ceil(groups.length / pageSize);
    for (const [k, group] of groups.slice(start, start + pageSize).entries()) {
      const c = group.cells[0];
      const title = names[c.kind] + ' · ' + group.cells.length + ' 格';
      const node = control(document, null, title + '，定位到 ' + at(c), () => locate(start + k));
      const label = document.createElement('strong'),
        pos = document.createElement('span'),
        info = document.createElement('small');
      label.textContent = title;
      pos.textContent = at(c);
      info.textContent = levels(c);
      node.append(label, pos, info);
      node.setAttribute('aria-pressed', String(start + k === index));
      list.append(node);
    }
    list.scrollTop = 0;
    $('checkPages').hidden = pages <= 1;
    $('checkPrevPage').disabled = !page;
    $('checkNextPage').disabled = page + 1 >= pages;
    $('checkPage').textContent = page + 1 + ' / ' + pages;
  }
  function apply(name, reason = '') {
    filter = name;
    for (const b of filters) b.setAttribute('aria-pressed', String(b.dataset.filter === name));
    kind.hidden = name !== 'different';
    kind.value = reason;
    const recent = name === 'aligned' || name === 'rework';
    groups = recent
      ? terrainGroups(report.cells.filter((c) => c.change === name))
      : report.groups.filter(
          (g) => category(g.cells[0]) === name && (!reason || g.cells[0].kind === reason),
        );
    index = -1;
    $('checkTotal').textContent =
      groups.length + ' 片 · ' + groups.reduce((sum, g) => sum + g.cells.length, 0) + ' 格';
    renderPage(0);
    map.highlight(name === 'different' && !reason ? null : groups);
    map.focus(null);
    $('checkWalk').hidden = true;
    $('checkPoint').textContent = !report.cells.length
      ? '范围内没有指定要核对的山体或水域。'
      : report.counts.matched === report.cells.length
        ? '所选 ' + report.cells.length + ' 格地形全部吻合。其他项目仍需人工核对。'
        : '点选列表中的区域或地图上的标记，查看实景和目标层高。';
  }
  for (const b of filters) b.onclick = () => apply(b.dataset.filter);
  kind.onchange = () => apply(filter, kind.value);
  $('checkPrevPage').onclick = () => locate((page - 1) * pageSize);
  $('checkNextPage').onclick = () => locate((page + 1) * pageSize);
  $('checkPrev').onclick = () => locate(index, offset - 1);
  $('checkNext').onclick = () => locate(index, offset + 1);
  return {
    show(result, hasPrevious) {
      report = result;
      const { counts, manual } = result;
      for (const b of filters) {
        const value = counts[b.dataset.filter];
        b.lastElementChild.textContent = value;
        b.disabled = !value;
      }
      $('checkChanges').hidden = !hasPrevious;
      kind.replaceChildren();
      function option(value, label) {
        const el = document.createElement('option');
        el.value = value;
        el.textContent = label;
        kind.append(el);
      }
      option('', '全部差异');
      const byKind = new Map();
      for (const c of result.cells)
        if (category(c) === 'different') byKind.set(c.kind, (byKind.get(c.kind) ?? 0) + 1);
      for (const [k, n] of byKind) option(k, names[k] + ' · ' + n + ' 格');
      const extra = [
        manual.roads && '路面与印花 ' + manual.roads + ' 格',
        manual.items && '物品 ' + manual.items + ' 件',
        manual.structures && '桥梁与坡道 ' + manual.structures + ' 座',
        manual.trims && '修边 ' + manual.trims + ' 处',
      ].filter(Boolean);
      $('checkOther').textContent = extra.length
        ? '人工核对　' + extra.join(' · ')
        : '仅核对地形。路面、物品与修边请人工确认。';
      apply(counts.different ? 'different' : counts.pending ? 'pending' : 'matched');
    },
    pick(cell) {
      if (!report) return;
      const locateGroup = () => groups.findIndex((g) => g.cells.includes(cell));
      let i = locateGroup();
      if (i < 0) {
        apply(category(cell));
        i = locateGroup();
      }
      if (i < 0) return;
      locate(i, groups[i].cells.indexOf(cell), false);
      list.children[i % pageSize].scrollIntoView({ block: 'nearest' });
    },
    clear() {
      report = groups = null;
      list.replaceChildren();
      $('checkWalk').hidden = true;
    },
  };
}
