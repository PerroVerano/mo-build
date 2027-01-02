import { control } from '../controls.js';

const pageSize = 36;
export const pointText = ({ x, z }) => 'X ' + x + '　Z ' + z;

// Bound the number of buttons even on a full, multi-level island. Picking
// a map cell also moves the list to the matching page.
export function checkRows({ document }, root, rows, describe, onPick) {
  const list = document.createElement('div'),
    pager = document.createElement('div');
  const count = document.createElement('small');
  list.className = 'check-items';
  pager.className = 'check-pager';
  const prev = control(document, null, '上一页', () => render(page - 1));
  const next = control(document, null, '下一页', () => render(page + 1));
  prev.textContent = '上一页';
  next.textContent = '下一页';
  pager.append(prev, count, next);
  root.replaceChildren(list, pager);
  let page,
    chosen = -1;
  function pick(n, zoom = true) {
    if (rows[n] === undefined) return;
    chosen = n;
    const p = Math.floor(n / pageSize);
    if (p !== page) render(p);
    for (const [k, node] of [...list.children].entries())
      node.setAttribute('aria-pressed', String(k === n % pageSize));
    if (!zoom) list.children[n % pageSize].scrollIntoView({ block: 'nearest' });
    onPick(rows[n], zoom);
  }
  function render(p) {
    page = p;
    const pages = Math.ceil(rows.length / pageSize);
    pager.hidden = pages <= 1;
    prev.disabled = !p;
    next.disabled = p + 1 >= pages;
    count.textContent = p + 1 + ' / ' + pages;
    list.replaceChildren();
    const offset = p * pageSize;
    for (const [k, row] of rows.slice(offset, offset + pageSize).entries()) {
      const [title, pos, detail] = describe(row);
      const button = control(document, null, [title, pos, detail].join('，'), () =>
        pick(offset + k),
      );
      const label = document.createElement('strong'),
        where = document.createElement('span'),
        info = document.createElement('small');
      label.textContent = title;
      where.textContent = pos;
      info.textContent = detail;
      button.append(label, where, info);
      button.setAttribute('aria-pressed', String(offset + k === chosen));
      list.append(button);
    }
    list.scrollTop = 0;
  }
  render(0);
  return pick;
}

const labels = { needs: '前置工作', marked: '已勾未达', unmarked: '未勾已达' };
const colors = { needs: '#a0530b', marked: '#b7264d', unmarked: '#08755e' };
export function showOperations(editor, map, { review }) {
  const { $, document } = editor;
  const filter = $('checkOperationKind');
  filter.replaceChildren();
  for (const [key, name] of Object.entries(labels)) {
    const item = document.createElement('option');
    item.value = key;
    item.textContent = name + ' · ' + review[key].length + ' 项';
    filter.append(item);
  }
  filter.value = Object.keys(labels).find((k) => review[k].length) ?? 'needs';
  function choose() {
    const key = filter.value,
      name = labels[key],
      rows = review[key];
    const lookup = new Map();
    for (const [n, row] of rows.entries()) if (!lookup.has(row.i)) lookup.set(row.i, n);
    $('checkOperationNote').textContent = rows.length
      ? key === 'needs'
        ? '先核实这里的支撑、岸边或跨界范围。'
        : '同一格的每次升降分开计算。'
      : '当前没有「' + name + '」记录。';
    const pick = checkRows(
      editor,
      $('checkOperationList'),
      rows,
      (r) => [name, pointText(r), r.reason],
      (row, zoom) => {
        $('checkPoint').textContent = pointText(row) + ' · ' + name + '\n' + row.reason;
        map.focus(row, zoom ? { ...row, w: 1, d: 1 } : null);
      },
    );
    $('checkWalk').hidden = true;
    $('checkPoint').textContent = rows.length
      ? '点击列表或地图上的标记，查看位置和原因。'
      : '该分类没有需要核对的位置。';
    map.layer({
      draw(c, X, Y, s) {
        c.fillStyle = colors[key];
        const span = Math.max(2, s * 0.75),
          gap = (s - span) / 2;
        for (const n of lookup.values()) {
          const { x, z } = rows[n];
          c.fillRect(X(x) + gap, Y(z) + gap, span, span);
        }
      },
      pick: (i) => pick(lookup.get(i), false),
      hover: (i) => (lookup.has(i) ? name : ''),
    });
  }
  filter.onchange = choose;
  choose();
}
