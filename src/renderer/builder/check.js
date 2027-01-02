import { createIsland } from '../../core/island.js';
import { importTerrain } from '../../core/terrain.js';
import { checkIslandRange } from '../../core/import/compare.js';
import { compareTerrain, surveyTime } from '../../core/builder/compare.js';
import { address } from '../../core/builder/geometry.js';
import { fileMessage } from '../files.js';
import { readTerrainFiles } from '../terrain-files.js';
import { attachCheckMap } from './check-map.js';
import { attachCheckList, checkLabel } from './check-list.js';

function timeLabel(time) {
  return new Date(time).toLocaleString('zh-CN', { hour12: false });
}

export function attachTerrainCheck(editor) {
  const { $, window, reference } = editor;
  const dialog = $('checkDialog'),
    native = window.moDesktop?.readTerrain;
  const map = attachCheckMap(editor, { select, pick: (c) => list.pick(c), hover: checkLabel });
  const list = attachCheckList(editor, map);
  let guide,
    active,
    previous,
    candidate,
    selection,
    request = 0;
  if (!native) $('checkRead').querySelector('span').textContent = '选择游戏目录';
  $('checkHint').textContent = native
    ? '点「读取游戏地形」只读本机缓存。'
    : '选择同时包含 SceneCache、BlockTerrainInfo 和 Navmesh 的上级目录。';
  function notice(message = '', error = false) {
    $('checkNotice').hidden = !message;
    $('checkNotice').textContent = message;
    $('checkNotice').classList.toggle('error', error);
  }
  function select(box) {
    selection = box;
    render();
  }
  function render() {
    const view = candidate ?? active;
    const showing = !!active && !candidate;
    $('checkConfirm').hidden = !candidate;
    $('checkIntro').hidden = !!view;
    $('checkResults').hidden = !showing;
    $('checkTime').textContent = view
      ? view.source + ' · 读取于 ' + timeLabel(view.readAt)
      : '在本机只读核对';
    notice(view?.warnings);
    $('checkClear').hidden = !selection;
    $('checkScope').textContent = selection
      ? '选区 · ' + address({ local: false }, selection)
      : (guide.instance ? '已放置组件' : '整张蓝图') + ' · 地形格';
    let result;
    if (showing) {
      result = selection
        ? compareTerrain(guide, active.island, {
            selection,
            previous: previous?.full,
            stale: active.stale,
          })
        : active.full;
    }
    map.show(guide, view?.island, selection, result, !!candidate);
    if (showing) list.show(result, !!previous);
    else {
      list.clear();
      $('checkPoint').textContent =
        '施工起点 · ' +
        guide.baseline +
        '\n' +
        (candidate ? '请对照目标蓝图确认这次读取的岛屿。' : '可先框选需要核对的区域，再读取实景。');
    }
    if (candidate) {
      $('checkCoverage').textContent =
        '内陆范围重合 ' +
        (candidate.overlap * 100).toFixed(1) +
        '%。' +
        (candidate.time ? '缓存修改于 ' + timeLabel(candidate.time) + '。' : '') +
        (candidate.stale ? '这份实景将全部标为待核。' : '');
    }
  }
  async function stage(source, load) {
    const ticket = ++request;
    const current = () => ticket === request && dialog.open;
    candidate = null;
    render();
    notice('正在读取地形，核对场景和内陆范围…');
    try {
      const table = await load();
      if (!current()) return;
      if (!table) return render();
      const terrain = await importTerrain(table.csv, reference, table.survey);
      if (!current()) return;
      const overlap = checkIslandRange(guide.island, terrain);
      const island = createIsland(terrain.shapes, terrain.sources);
      island.lots = guide.island.lots;
      const readAt = Date.now();
      const last = active?.stale ? previous : active;
      const { time, stale, warning } = surveyTime(table.timing, last?.time, readAt);
      const warnings = [warning, ...table.warnings].filter(Boolean).join('　');
      candidate = { source, readAt, time, stale, warnings, island, overlap };
      render();
      $('checkAccept').focus();
    } catch (error) {
      if (!current()) return;
      render();
      const text =
        error instanceof DOMException ? '无法读取文件，请重新选择。' : fileMessage(error);
      notice(text + (active ? ' 仍显示上次核对结果。' : ''), true);
    }
  }
  $('checkRead').onclick = () => (native ? stage('本机地形', native) : $('checkFolder').click());
  $('checkPick').onclick = () => $('checkFiles').click();
  for (const input of [$('checkFolder'), $('checkFiles')]) {
    input.onchange = () => {
      const files = Array.from(input.files);
      input.value = '';
      if (!files.length || !dialog.open) return;
      const folder = input === $('checkFolder');
      const source = folder
        ? '游戏目录'
        : /\.zip$/i.test(files[0].name)
          ? '地形 ZIP'
          : /\.csv$/i.test(files[0].name)
            ? '层高 CSV'
            : '缓存文件';
      return stage(source, () => readTerrainFiles(files, folder));
    };
  }
  $('checkCancel').onclick = () => {
    candidate = null;
    render();
  };
  $('checkAccept').onclick = () => {
    if (!candidate) return;
    if (!active?.stale) previous = active;
    active = candidate;
    candidate = null;
    active.full = compareTerrain(guide, active.island, {
      previous: previous?.full,
      stale: active.stale,
    });
    render();
  };
  function close() {
    ++request;
    candidate = null;
    map.clear();
    list.clear();
  }
  dialog.onclose = () => {
    if (!dialog.open) close();
  };
  return {
    open(current, progress) {
      if (!current || dialog.open) return;
      // A dialog can be reopened before the previous close event fires.
      ++request;
      candidate = null;
      guide = current;
      $('checkTarget').textContent = guide.name;
      $('checkTarget').title = guide.name;
      $('checkManual').textContent =
        '手动勾选　' +
        progress.done.size +
        ' / ' +
        guide.steps.length +
        ' 步' +
        (progress.partial.size ? ' · ' + progress.partial.size + ' 步部分完成' : '');
      dialog.showModal();
      render();
    },
    reset() {
      if (dialog.open) dialog.close();
      close();
      guide = active = previous = selection = null;
      $('buildCheck').disabled = true;
    },
  };
}
