import {
  maxObservations,
  observationChoices,
  observationLimit,
  readObservations,
  recordObservation,
  saveObservations,
} from '../../core/builder/observations.js';
import { fileMessage } from '../files.js';
import { pointText } from './check-rows.js';

export function attachRecords(editor, refresh) {
  const { $, document, download } = editor,
    form = $('waterForm');
  let records = [],
    active,
    view,
    ticket = 0;
  const current = new Set();
  const isOld = (r) => !current.has(r) || view.planned || view.historical;
  const fields = {};
  for (const [key, options] of Object.entries(observationChoices)) {
    const field = $('water' + key[0].toUpperCase() + key.slice(1));
    fields[key] = field;
    for (const label of options) {
      const option = document.createElement('option');
      option.textContent = label;
      field.append(option);
    }
  }
  function message(text = '', failed = false) {
    $('waterStatus').hidden = !text;
    $('waterStatus').textContent = text;
    $('waterStatus').classList.toggle('error', failed);
  }
  function edit(on) {
    form.hidden = !on;
    for (const id of [
      'waterLayer',
      'waterSummary',
      'waterBasis',
      'waterList',
      'waterTools',
      'waterReminder',
    ])
      $(id).hidden = on;
    message();
    $('checkWater').scrollTop = 0;
    if (on) $('waterTrial').focus();
  }
  function position({ x, z }) {
    $('waterX').value = x;
    $('waterZ').value = z;
  }
  function update(rows, text) {
    records = rows;
    edit(false);
    $('waterLayer').value = 'records';
    refresh();
    message(text);
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!view || form.hidden) return;
    try {
      if (records.length >= maxObservations) throw Error('记录已满，请先导出实测。');
      const input = {
        trial: $('waterTrial').value,
        version: $('waterVersion').value,
        minutes: $('waterMinutes').valueAsNumber,
        note: $('waterNote').value,
        x: $('waterX').valueAsNumber,
        z: $('waterZ').valueAsNumber,
      };
      for (const [key, field] of Object.entries(fields)) input[key] = field.value;
      const row = recordObservation(input, view, active.readAt);
      current.add(row);
      $('waterNote').value = '';
      update([row, ...records], '已记入。换目标或退出建设器前请导出。');
    } catch (error) {
      message(fileMessage(error), true);
    }
  };
  $('waterCancel').onclick = () => edit(false);
  $('waterAdd').onclick = () => edit(true);
  $('waterImport').onclick = () => $('waterFile').click();
  $('waterFile').onchange = async () => {
    const file = $('waterFile').files[0];
    $('waterFile').value = '';
    if (!file || !view) return;
    const n = ++ticket;
    try {
      if (file.size > observationLimit) throw Error('实测文件不能超过 2 MiB。');
      const text = await file.text();
      if (n !== ticket || !view) return;
      const imported = readObservations(text);
      const seen = new Set(records.map((r) => JSON.stringify(r)));
      const added = imported.filter((r) => {
        const key = JSON.stringify(r);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (records.length + added.length > maxObservations)
        throw Error('合并后超过 ' + maxObservations + ' 条记录，保留原表。');
      update(
        [...records, ...added],
        '已读回 ' + added.length + ' 条，重复记录会略过。请确认来自同一座岛。',
      );
    } catch (error) {
      if (n === ticket) message(fileMessage(error), true);
    }
  };
  $('waterExport').onclick = async () => {
    const n = ++ticket;
    try {
      const blob = new Blob([saveObservations(records)], { type: 'application/json' });
      const saved = await download(blob, '莫建-水体实测.json');
      if (n === ticket && saved) message('已导出 ' + records.length + ' 条水体实测。');
    } catch (error) {
      if (n === ticket) message(fileMessage(error), true);
    }
  };
  function hide() {
    ++ticket;
    view = null;
    edit(false);
  }
  return {
    hide,
    clear() {
      hide();
      active = null;
      records = [];
      current.clear();
      form.reset();
    },
    show(result, snapshot) {
      if (active !== snapshot) {
        current.clear();
        $('waterX').value = $('waterZ').value = '';
      }
      active = snapshot;
      view = result;
      $('waterAdd').disabled = view.planned || view.historical;
      $('waterAdd').title = $('waterAdd').disabled
        ? '请切换到最新、未过期的实景'
        : '仅记录游戏内的实际观察';
      $('waterExport').disabled = !records.length;
      $('waterReminder').textContent = records.length
        ? '刷鱼条件待核。记录只在本次建设器内保留，换目标或退出前请导出。'
        : '刷鱼条件待核。缺标记或未观察到鱼，均不能判定鱼塘无效。';
      if (!form.hidden) edit(false);
      return records;
    },
    position,
    editing: () => !form.hidden,
    describe(r) {
      const old = isOld(r);
      const p = r.pool;
      const basis = p
        ? '当时第 ' +
          (p.height + 1) +
          ' 层 · ' +
          p.area +
          ' 格 · 岸线 ' +
          p.shore +
          ' 边 · 候选岸 ' +
          p.banks +
          ' 格' +
          ' · 上游 ' +
          p.upstream +
          ' / 下游 ' +
          p.downstream +
          (p.pending ? ' · 待核' : '')
        : '当时未识别出水体';
      const fishing =
        r.fishing === null ? '钓鱼区待核' : r.fishing ? '有钓鱼区标记' : '无同坐标标记';
      const line = [
        r.scenario,
        r.variable,
        r.phase,
        r.version,
        r.minutes + ' 分钟',
        basis,
        fishing,
        r.note,
        '读取于 ' + new Date(r.readAt).toLocaleString('zh-CN'),
      ]
        .filter(Boolean)
        .join(' · ');
      return [r.trial + ' · ' + r.result, pointText(r), (old ? '旧记录，仅供对照 · ' : '') + line];
    },
    isOld,
  };
}
