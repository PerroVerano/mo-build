import { traceCircle } from '../../core/circle.js';
import { gridNames } from '../../core/grid.js';
import { fileMessage, saveCanvas } from '../files.js';
import { circleName } from './tool.js';
import {
  drawDiagram,
  offsetText,
  printSheet,
  rowAt,
  rowText,
  runAt,
  runText,
  startText,
} from './diagram.js';

export function attachSheet({ $, document, download, buttons, select, state }) {
  const dialog = $('circleSheet'),
    list = $('circleList'),
    map = $('circleMap');
  const back = $('circlePrev'),
    next = $('circleNext'),
    result = $('circleResult');
  // A player can close the sheet to look at the board and come back to
  // the same turn. Keep a separate, temporary bookmark on each board.
  const bookmarks = { 4: new WeakMap(), 8: new WeakMap() };
  let shape, placed, grid, row, outline, runs, bookmark;
  function location({ row, col }) {
    return '第 ' + (row + 1) + ' 行第 ' + (col + 1) + ' 列';
  }
  function address(run) {
    return placed ? 'X ' + (shape.left + run.col) + '　Z ' + (shape.top - run.row) : location(run);
  }
  function move(to) {
    list.children[row]?.removeAttribute('aria-current');
    const count = list.children.length;
    row = Math.max(0, Math.min(count - 1, to));
    bookmark.positions[bookmark.method] = row;
    const item = list.children[row];
    item.setAttribute('aria-current', 'step');
    item.scrollIntoView({ block: 'nearest' });
    back.disabled = !row;
    next.disabled = row === count - 1;
    $('circlePosition').textContent = '第 ' + (row + 1) + ' / ' + count + (runs ? ' 段' : ' 行');
    $('circleInstruction').textContent = runs
      ? runText(runs[row])
      : rowText(shape.rows[row]) + ' 格';
    if (runs) {
      const run = runs[row];
      let hint = '从上段末格向前数，转角不重画';
      if (!row) hint = '含起笔格';
      else if (next.disabled)
        hint = shape.connectivity === 8 ? '与起笔格斜角相接，外圈闭合' : '与起笔格相邻，外圈闭合';
      else if (run.dx && run.dy) hint = '每步横竖各移一格，只画落点';
      $('circleOffset').textContent = hint + '　首格 ' + address(run);
    } else {
      $('circleOffset').textContent = offsetText(shape, row) + '　' + startText(shape, row, placed);
    }
    drawDiagram(map.getContext('2d'), map.width, shape, row, runs);
  }
  back.onclick = () => move(row - 1);
  next.onclick = () => move(row + 1);
  map.onclick = (e) => {
    const line = rowAt(shape, e.offsetY / map.clientHeight);
    move(runs ? runAt(runs, rowAt(shape, e.offsetX / map.clientWidth), line) : line);
  };
  dialog.onkeydown = (e) => {
    const target = {
      ArrowUp: row - 1,
      ArrowDown: row + 1,
      ArrowLeft: row - 1,
      ArrowRight: row + 1,
      Home: 0,
      End: list.children.length - 1,
    }[e.key];
    if (target === undefined || e.altKey || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    move(target);
    if (list.contains(e.target)) list.children[row].focus({ preventScroll: true });
  };
  $('circleExport').onclick = async () => {
    result.hidden = true;
    const source = shape,
      route = runs;
    try {
      const out = printSheet(
        document.createElement('canvas'),
        shape,
        $('circleCaption').textContent,
        runs,
      );
      const name =
        '莫建-画圆-' +
        shape.diameter +
        '格' +
        (shape.width ? '-环宽' + shape.width + '格' : '-实心') +
        (shape.connectivity === 8 ? '-八连通' : '') +
        (runs ? '-外圈' : '') +
        '.png';
      const saved = await saveCanvas(out, name, download);
      if (!saved || source !== shape || route !== runs) return;
      result.textContent = runs ? '已导出外圈走法和每段格数' : '已导出完整对照图和逐行格数';
    } catch (error) {
      if (source !== shape || route !== runs) return;
      result.textContent = fileMessage(error);
    }
    result.hidden = false;
  };
  function chooseMethod(index) {
    bookmark.method = index;
    runs = index ? outline : null;
    select('circleMethod', index);
    result.hidden = true;
    const unit = runs ? '段' : '行';
    back.textContent = '上一' + unit;
    next.textContent = '下一' + unit;
    back.title = back.textContent + ' (↑)';
    next.title = next.textContent + ' (↓)';
    $('circleOrder').textContent = runs ? '顺时针 · 上北下南' : '从北往南';
    $('circleRule').textContent = runs
      ? shape.connectivity === 8
        ? '斜走一步算一格'
        : '转角只画一次'
      : '每行从左往右';
    map.setAttribute(
      'aria-label',
      runs ? '顺时针画外圈，点击任意一段查看走法' : '从北往南数行，点击图中任一行查看画法',
    );
    const where = placed
      ? '圆心 X ' + shape.x + '  Z ' + shape.z + '　外框左上角 X ' + shape.left + '  Z ' + shape.top
      : '圆心在' + (shape.diameter % 2 ? '正中一格的格心' : '正中四格交点');
    $('circleCaption').textContent =
      grid +
      (runs
        ? ' · 仅画外圈 ' +
          runs.reduce((sum, s) => sum + s.count, 0) +
          ' 格　起笔 ' +
          location(runs[0]) +
          (placed ? '　' + address(runs[0]) : '')
        : ' · 共 ' + shape.count + ' 格　' + where);
    list.replaceChildren();
    list.setAttribute('aria-label', '每' + unit + '画法');
    for (const [n, info] of (runs ?? shape.rows).entries()) {
      const button = document.createElement('button');
      const label = document.createElement('b');
      label.textContent = n + 1;
      button.append(label, runs ? runText(info) : rowText(info));
      if (runs) {
        const note = document.createElement('small');
        note.textContent = location(info);
        button.append(note);
      }
      button.title =
        '第 ' + (n + 1) + unit + '，' + (runs ? address(info) : startText(shape, n, placed));
      button.onclick = () => move(n);
      list.append(button);
    }
    if (!dialog.open) dialog.showModal();
    move(bookmark.positions[index]);
  }
  buttons('circleMethod').forEach((button, i) => (button.onclick = () => chooseMethod(i)));
  return (plan, floor, located) => {
    shape = plan;
    placed = located;
    grid = gridNames[Number(floor)];
    outline = traceCircle(shape);
    const key = [floor, located, shape.x, shape.z, shape.diameter, shape.width].join('/');
    const saved = bookmarks[shape.connectivity];
    bookmark = saved.get(state.board);
    if (bookmark?.key !== key) {
      bookmark = { key, method: Number(shape.width === 1), positions: [0, 0] };
      saved.set(state.board, bookmark);
    }
    $('circleMethod').hidden = !outline.length;
    $('circleHeading').textContent = circleName(shape);
    map.width = map.height = Math.max(1080, shape.diameter * 10);
    chooseMethod(bookmark.method);
  };
}
