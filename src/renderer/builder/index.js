import { boardTitle, creditTitle } from '../credits.js';
import { habitats } from '../../core/habitats/catalog.js';
import { arrange, boardGuide, partGuide, buildFrame } from '../../core/builder/guide.js';
import { strategies } from '../../core/builder/sequence.js';
import { maxBrush } from '../../core/builder/sweeps.js';
import { address, startOf } from '../../core/builder/geometry.js';
import { attachRanges, brushSize, stepLabels } from './ranges.js';
import { filename, readPart, readProject, partLimit, projectLimit } from '../../core/project.js';
import { gridNames } from '../../core/grid.js';
import { fileMessage, readWithItems, saveCanvas } from '../files.js';
import { icon } from '../icons.js';
import { control } from '../controls.js';
import { attachChart } from './chart.js';
import { attachTerrainCheck } from './check.js';
import { progressFor } from './progress.js';

function amount(step) {
  if (step.kind === 'structure') return step.items[0].kind === 'bridge' ? '1 座' : '1 条';
  if (step.items) return step.items.length + (step.kind === 'plant' ? ' 处' : ' 件');
  if (step.fall) return step.fall.sides.length + ' 排落点';
  return step.cells.length + ' 格';
}

function overviewAmount({ steps, strokes }, { done, partial }) {
  const notes = steps.filter((s) => s.kind === 'zone').length;
  const total = steps.length;
  if (notes === total) return '已读 ' + done.size + ' / ' + total + ' 条用地提示';
  if (done.size === total) {
    if (!notes) return '已完成全部 ' + total + ' 步';
    return '已完成 ' + (total - notes) + ' 步 · 已读 ' + notes + ' 条用地提示';
  }
  return [
    '共 ' + total + ' 步',
    notes && '含 ' + notes + ' 条可跳过的用地提示',
    partial.size && partial.size + ' 步部分完成',
    strokes && '直线笔 ' + strokes + ' 笔',
  ]
    .filter(Boolean)
    .join(' · ');
}

function stepLegend(guide, step) {
  if (!step) return '';
  if (step.fall) return '<span>▣ 瀑布口</span>　<span>▣ 河岸</span>　<span>▣ 落点</span>';
  if (step.kind === 'zone') return '跳过会记为已读，不会改动蓝图';
  if (step.rects[0].sweep) return '从编号处起笔 · 红框是整笔覆盖的范围';
  if (step.kind === 'structure')
    return step.items[0].kind === 'ramp' ? '箭头指向坡顶' : '两端接等高干岸';
  if (guide.mode !== 'learn' && step.items)
    return step.kind === 'plant' ? '按编号顺序种植' : '按编号顺序摆放';
  return '红框为本步范围';
}

function instruction(guide, step, partial) {
  const { repeat, rects } = step;
  const parts = [];
  if (partial)
    parts.push(step.kind === 'zone' ? '只显示还没看过的范围。' : '只显示本步剩余的位置。');
  if (repeat) {
    const rotate = repeat.mirror
      ? '，' + repeat.mirror + '翻转'
      : ['', '，顺时针转 90°', '，转 180°', '，逆时针转 90°'][repeat.turn];
    parts.push('参照第 ' + repeat.number + ' 步的形状' + rotate + '。');
  }
  if (rects[0].sweep) {
    const sizes = rects.map((r) => brushSize(r.sweep.width));
    const changes = [];
    for (let i = 1; i < sizes.length; i++)
      if (sizes[i] !== sizes[i - 1]) changes.push('第 ' + (i + 1) + ' 笔换 ' + sizes[i]);
    if (!changes.length) parts.push('使用 ' + sizes[0] + ' 笔刷，按编号操作。');
    else if (changes.length <= 2) parts.push('先用 ' + sizes[0] + '，' + changes.join('，') + '。');
    else if (sizes.length <= 8) parts.push('笔刷依次为 ' + sizes.join('、') + '。');
    else parts.push('按编号操作，每笔先核对下方标出的笔刷尺寸。');
  }
  if (guide.mode !== 'learn' && step.items?.length > 1) parts.push('按图中编号依次操作。');
  return parts.join('') + step.detail;
}

function summary(guide) {
  const { count: c, box, falls, issues, steps, local, ref } = guide;
  if (issues.length)
    return [
      '请先解决施工冲突',
      issues.length + ' 处',
      '点下方坐标查看冲突，修正蓝图后再生成步骤。',
    ];
  if (guide.review) {
    const { needs, pending } = guide.review;
    const waiting = needs.length || pending;
    const text = [
      c.matched && '实景吻合 ' + c.matched + ' 格',
      c.filled && '填水 ' + c.filled + ' 格',
      c.changed && '调高低 ' + c.changed + ' 格',
      c.water && '开挖 ' + c.water + ' 格',
    ]
      .filter(Boolean)
      .join(' · ');
    return [
      steps.length ? '从实景继续施工' : waiting ? '其余位置需要核对' : '范围内暂无剩余步骤',
      steps.length ? '共 ' + steps.length + ' 步' : '',
      (text ? text + '。' : '') +
        (waiting ? '待核格和缺少前置条件的位置已跳过，详见「核对实景」。' : '') +
        '路面、物品与修边按原计划的勾选保留。',
    ];
  }
  if (!steps.length)
    return [
      '暂无施工步骤',
      '',
      c.matched
        ? '蓝图中这 ' + c.matched + ' 格和底图一样高，不用调整地形。'
        : '选择有布局的蓝图或组件，也可直接读取 .mobuild 或 .mopart 文件。',
    ];
  if (steps.every((s) => s.kind === 'zone'))
    return [
      '只有用地参考，无需施工',
      '',
      '这些色块只表示蓝图为不同用途留出的位置。可以逐条查看，也可以直接关闭建设器。游戏里不用做标记或铺地。',
    ];
  const stats = [
    c.changed && c.changed + ' 格整地',
    c.water && c.water + ' 格水域',
    falls.length && falls.length + ' 段瀑布',
    c.roads && c.roads + ' 格路面',
    c.prints && c.prints + ' 枚印花',
    c.bridges && c.bridges + ' 座桥梁',
    c.ramps && c.ramps + ' 条坡道',
    c.objects && c.objects + ' 件物品',
    c.plants && c.plants + ' 个种植位',
  ].filter(Boolean);
  const design = habitats.get(box.habitat);
  if (design) stats.unshift(design.site + '布景 ' + design.size + '×' + design.size);
  const note = guide.instance
    ? '左上角 X ' + box.x + '、Z ' + box.z + '。可切换行列，从这里开始数格。'
    : local
      ? '从左上角第 1 列、第 1 行开始数。图外暂按第 1 层平地计算，选好位置后再检查周围的高差。'
      : ref
        ? (c.matched ? '有 ' + c.matched + ' 格和底图一样高，不用调整。' : '') +
          (c.uncertain ? '请在游戏里确认 ' + c.uncertain + ' 格的高度或水面。' : '')
        : '从第 1 层平地开始。已经建好的部分可以直接勾选。';
  return [
    box.w + ' × ' + box.d + ' 格施工范围',
    '共 ' + steps.length + ' 步',
    (stats.length ? stats.join(' · ') + '。' : '') + note + strategies[guide.mode].hint,
  ];
}

export function attachBuilder(editor) {
  const { document, window, $, state, projects, partUI, reference } = editor;
  const dialog = $('builder'),
    target = $('buildTarget'),
    source = $('buildSource'),
    file = $('buildFile');
  const chart = attachChart(editor, openGroup);
  let original, replay;
  const check = attachTerrainCheck(editor, resume, restore);
  $('buildCheck').onclick = () =>
    check.open(original?.guide ?? guide, original?.progress ?? progress);
  $('buildReturn').onclick = () => restore();
  const ranges = attachRanges(editor, chart, openGroup, (units) => toggle(index, units));
  const modes = [...$('buildModes').children];
  const modeButtons = [...$('buildStrategies').children];
  const brush = $('buildBrush');
  for (let i = 1; i <= maxBrush; i++) option(brush, '最大笔刷 ' + brushSize(i), i);
  let sources,
    choices,
    guide,
    progress,
    index,
    shown,
    refreshPieces,
    entries,
    groups,
    serial = 0;
  const display = (i) => progress.partial.get(i) ?? guide.steps[i];
  function setPlan(current, saved, anchor) {
    guide = current;
    progress = saved;
    $('buildCoordinates').hidden = !guide.instance;
    $('buildCoordinates').textContent = guide.local ? '切换到 X/Z' : '切换到行列';
    $('buildRemainder').hidden = !guide.review;
    if (guide.review) {
      const { needs, pending } = guide.review;
      $('buildRemainderInfo').textContent =
        '待核 ' + pending + ' 格 · 前置 ' + needs.length + ' 项 · 本次勾选单独保留';
    }
    message();
    present(progress.mode, progress.brush, anchor);
  }
  async function resume(next) {
    const ticket = ++serial;
    const saved = replay?.source === next ? replay.progress : await progressFor(window, null, next);
    if (ticket !== serial || !dialog.open) return;
    original ??= { guide, progress, anchor: guide.steps[index]?.units[0] };
    replay = { source: next, progress: saved };
    setPlan(next, saved);
  }
  function restore(invalidate = false) {
    if (invalidate) replay = null;
    if (!original) return;
    const prior = original;
    original = null;
    setPlan(prior.guide, prior.progress, prior.anchor);
    if (invalidate) message('实景或范围已变化，已返回原计划。可在核对实景中重新查看剩余施工。');
  }
  function openGroup(start) {
    const group = groups.find((g) => g.indices[0] === start);
    go(group?.indices.find((i) => !progress.done.has(i)) ?? start);
  }
  function present(mode, width = guide.brush, anchor) {
    if (guide.mode !== mode || guide.brush !== width) guide = arrange(guide, mode, width);
    brush.hidden = !guide.strokes;
    brush.value = width;
    progress.bind(guide);
    for (const button of modeButtons) {
      const active = button.dataset.mode === mode;
      button.classList.toggle('on', active);
      button.setAttribute('aria-pressed', String(active));
      button.disabled = !guide.steps.length;
    }
    directory();
    go(anchor === undefined ? -1 : guide.steps.findIndex((s) => s.units.includes(anchor)));
  }
  brush.onchange = () => {
    message();
    present('efficient', Number(brush.value), display(index)?.units[0]);
    progress.save();
    update();
  };
  for (const button of modeButtons) {
    const mode = button.dataset.mode;
    button.title = strategies[mode].hint + '三种模式共用进度。';
    button.onclick = () => {
      if (!guide || guide.mode === mode) return;
      message();
      present(mode);
      progress.save();
      update();
    };
  }
  const message = (text = '') => {
    $('buildMessage').textContent = text;
    $('buildMessage').hidden = !text;
  };
  function option(parent, label, value) {
    const node = document.createElement('option');
    node.textContent = label;
    node.value = value;
    parent.append(node);
  }
  function targets(selected) {
    const { project, part } = sources[source.selectedIndex];
    source.title = creditTitle((part ?? project).name, part ?? project);
    choices = [];
    target.replaceChildren();
    function group(name, items, kind) {
      if (!items.length) return;
      const list = document.createElement('optgroup');
      list.label = name;
      for (const value of items) {
        const label =
          kind === 'instance' ? value.name + ' (' + value.x + ', ' + value.z + ')' : value.name;
        option(list, label, choices.length);
        choices.push({ kind, value });
      }
      target.append(list);
    }
    if (part) group('组件文件', [part], 'part');
    else {
      const board = project.boards.includes(selected)
        ? selected
        : (project.boards.find((b) => b.plan.instances.includes(selected)) ??
          project.boards[project.active]);
      group('整岛蓝图', project.boards, 'board');
      group(board.name + ' · 已放置组件', board.plan.instances, 'instance');
      group('项目组件库', project.library, 'part');
      group(
        '内置组件',
        partUI.samples.filter((p) => !p.habitat),
        'part',
      );
      group(
        '小栖地',
        partUI.samples.filter((p) => p.habitat),
        'part',
      );
      selected ??= board;
    }
    target.selectedIndex = Math.max(
      0,
      choices.findIndex((c) => c.value === selected),
    );
    return generate();
  }
  async function generate() {
    const request = ++serial;
    check.reset();
    original = replay = null;
    $('buildRemainder').hidden = true;
    dialog.querySelector('.build-body').inert = true;
    for (const button of modeButtons) button.disabled = true;
    message();
    const { project } = sources[source.selectedIndex];
    const { kind, value } = choices[target.selectedIndex];
    target.title = kind === 'board' ? boardTitle(value, project) : creditTitle(value.name, value);
    const instance = kind === 'instance' ? value : null;
    const board = instance ? project.boards.find((b) => b.plan.instances.includes(value)) : value;
    dialog.classList.remove('directory');
    $('buildReset').textContent = '重置';
    try {
      const original =
        project === state.project ? $('original').checked : project?.settings.original;
      const current =
        kind === 'part'
          ? partGuide(value)
          : boardGuide(project, board, reference, original, instance);
      current.name =
        (kind === 'part' ? '' : project.name + ' / ' + board.name) +
        (instance ? ' / ' : '') +
        (kind === 'board' ? '' : value.name);
      const identity =
        kind === 'part' ? ['part', value.name] : [project.name, board.id, board.name, instance?.id];
      const saved = await progressFor(window, identity, current);
      if (!dialog.open || request !== serial) return;
      current.instance = !!instance;
      if (!current.box) {
        const [a, b, l, u] = current.island.bounds[1];
        current.box = { x: a, z: u, w: b - a + 1, d: u - l + 1 };
      }
      setPlan(current, saved);
      $('buildCheck').disabled = kind === 'part';
      $('buildCheck').title =
        kind === 'part' ? '独立组件没有岛上坐标，请先放到蓝图中' : '读取最新地形，核对本次施工范围';
    } catch (error) {
      if (request !== serial) return;
      guide = null;
      chart.clear();
      $('buildSteps').replaceChildren();
      message(fileMessage(error));
    }
    dialog.classList.toggle('build-error', !guide);
    dialog.querySelector('.build-body').inert = false;
    return !!guide;
  }
  function open(selected) {
    if (dialog.open) return;
    if (projects.blocked()) return editor.flash('请先结束预览或当前操作，再查看分步建设。');
    sources = projects.tabs.map((t) => ({ project: t.data }));
    source.replaceChildren();
    sources.forEach(({ project }, n) => option(source, project.name, n));
    source.selectedIndex = projects.tabs.indexOf(state.tab);
    dialog.showModal();
    return targets(selected);
  }
  $('buildGuide').onclick =
    $('buildProject').onclick =
    $('buildBoard').onclick =
      () => open(state.board);
  $('importWater').onclick = async () => {
    if (await open(state.board)) check.open(guide, progress, { importWater: true });
  };
  $('buildPart').onclick = () => open(partUI.menuPart());
  $('buildInstance').onclick = () => open(partUI.chosen());
  source.onchange = () => targets();
  target.onchange = () =>
    choices[target.selectedIndex].kind === 'board'
      ? targets(choices[target.selectedIndex].value)
      : generate();
  $('buildRead').onclick = () => file.click();
  file.onchange = async () => {
    const input = file.files[0];
    file.value = '';
    if (!input) return;
    const request = ++serial;
    try {
      const part = /\.mopart$/i.test(input.name);
      if (!part && !/\.mobuild$/i.test(input.name))
        throw Error('请选择 .mobuild 项目或 .mopart 组件');
      if (input.size > (part ? partLimit : projectLimit))
        throw Error(part ? '组件超过 4 MB' : '项目超过 32 MB');
      const text = await input.text();
      if (request !== serial || !dialog.open) return;
      const data = await readWithItems(editor, () =>
        part ? readPart(text) : readProject(text, reference.shapes),
      );
      if (!data || request !== serial || !dialog.open) return;
      const n = projects.tabs.length;
      sources[n] = part ? { part: data } : { project: data };
      if (source.options[n]) source.remove(n);
      option(source, '文件 · ' + input.name, n);
      source.selectedIndex = n;
      await targets();
    } catch (error) {
      if (request === serial) message(fileMessage(error));
    }
  };
  dialog.onclose = () => {
    if (dialog.open) return;
    check.reset();
    ++serial;
    chart.clear();
    original = replay = null;
    sources = choices = guide = progress = entries = groups = shown = refreshPieces = null;
    $('buildPiece').onclick = null;
    $('buildSteps').replaceChildren();
    $('buildRanges').replaceChildren();
    target.replaceChildren();
    source.replaceChildren();
  };
  function directory() {
    const root = $('buildSteps');
    root.replaceChildren();
    groups = [];
    entries = guide.steps.map((step, i) => {
      let section = groups.at(-1);
      if (section?.phase !== step.phase) {
        const group = document.createElement('details');
        const title = document.createElement('summary');
        title.textContent = step.phase;
        const count = document.createElement('small');
        title.append(count);
        group.append(title);
        root.append(group);
        section = { phase: step.phase, group, count, indices: [] };
        groups.push(section);
      }
      section.indices.push(i);
      const row = document.createElement('div');
      row.className = 'build-entry';
      const check = control(
        document,
        null,
        '将第 ' + (i + 1) + ' 步标为' + stepLabels(step).status,
        () => toggle(i),
      );
      const label = control(document, null, step.title, () => go(i));
      const name = document.createElement('b');
      name.textContent = step.title;
      const count = document.createElement('small');
      const description = document.createElement('span');
      const start = document.createElement('small');
      description.append(name, start);
      label.append(String(i + 1), description, count);
      row.append(check, label);
      section.group.append(row);
      return { row, check, label, start, count };
    });
    const pending = guide.steps.findIndex((s, i) => !progress.done.has(i));
    if (entries.length) entries[Math.max(0, pending)].row.parentElement.open = true;
    root.scrollTop = 0;
  }
  function completion(i) {
    const done = progress.partial.has(i) ? 'mixed' : String(progress.done.has(i));
    const b = entries[i].check;
    if (done !== 'mixed' && b.getAttribute('aria-pressed') === done) return;
    b.setAttribute('aria-pressed', done);
    b.innerHTML = done === 'true' ? icon('check') : '';
    const label = entries[i].label,
      step = display(i);
    const { x, z } = startOf(step);
    const where = address(guide, { x, z }) + (step.kind === 'zone' ? '' : ' 起');
    entries[i].start.textContent = where;
    entries[i].count.textContent = (done === 'mixed' ? '余 ' : '') + amount(step);
    label.title = '第 ' + (i + 1) + ' 步 · ' + step.title + ' · ' + where;
    label.setAttribute('aria-label', label.title);
  }
  function update() {
    const total = guide.steps.length,
      done = progress.done;
    $('buildProgress').textContent = done.size + ' / ' + total;
    $('buildMeter').max = Math.max(1, total);
    let filled = done.size;
    for (const [i, part] of progress.partial)
      filled += 1 - part.units.length / guide.steps[i].units.length;
    $('buildMeter').value = filled;
    $('buildStorage').textContent = progress.persistent
      ? '三种模式共用本机进度'
      : '仅本次查看保留进度';
    const started = done.size || progress.partial.size;
    $('buildReset').disabled = !started;
    entries.forEach((_, i) => completion(i));
    for (const section of groups) {
      const completed = section.indices.filter((i) => done.has(i)).length;
      section.count.textContent = completed + ' / ' + section.indices.length;
      section.finished = completed === section.indices.length;
    }
    if (index < 0 && guide.areas.length)
      chart.completed(groups.filter((s) => s.finished).map((s) => s.indices[0]));
    const button = $('buildDone');
    button.disabled = false;
    button.title =
      shown?.kind === 'zone' && !done.has(index)
        ? '这条提示会记为已读。继续建设时会略过它，蓝图和后面的步骤保持不变。'
        : '';
    if (index < 0) {
      if (total) $('buildAmount').textContent = overviewAmount(guide, progress);
      if (total === done.size) button.textContent = original ? '返回原计划' : '返回编辑器';
      else if (guide.steps.every((s) => s.kind === 'zone')) button.textContent = '查看提示';
      else button.textContent = started ? '继续建设' : '开始建设';
    } else if (done.has(index)) {
      button.textContent = total === done.size ? '返回总览' : '继续建设';
    } else {
      button.textContent =
        stepLabels(shown).advance || (done.size + 1 === total ? '完成建设' : '完成并继续');
    }
    refreshPieces();
  }
  function toggle(i, units) {
    const refresh = !units && i === index && shown !== guide.steps[i];
    progress.toggle(i, units);
    $('buildReset').textContent = '重置';
    if (refresh) go(i);
    else update();
  }
  function compare(next, keep = true) {
    const step = shown;
    const page = next === 2 ? overviewPage(step) : buildFrame(guide, index + next);
    modes.forEach((button, n) => {
      button.disabled = !step && n !== 2;
      button.classList.toggle('on', n === next);
      button.setAttribute('aria-pressed', String(n === next));
    });
    chart.show(guide, page, step, keep);
  }
  function overviewPage(step) {
    return !step && guide.review ? buildFrame(guide, guide.steps.length) : guide.plan;
  }
  function go(i) {
    if (!guide || i < -1 || i >= guide.steps.length) return;
    if (entries[index]) {
      entries[index].row.classList.remove('current');
      entries[index].label.removeAttribute('aria-current');
    }
    index = i;
    const step = display(i);
    const note = step?.kind === 'zone';
    shown = step;
    dialog.classList.remove('directory');
    $('buildReset').textContent = '重置';
    $('buildOverview').setAttribute('aria-current', String(!step));
    if (step) {
      const { row } = entries[i];
      row.parentElement.open = true;
      row.classList.add('current');
      row.scrollIntoView({ block: 'nearest' });
      entries[i].label.setAttribute('aria-current', 'step');
    }
    $('buildBack').disabled = !step;
    $('buildNext').disabled = i + 1 >= guide.steps.length;
    $('buildLocate').disabled = !step;
    $('buildExport').disabled = !guide.steps.length;
    modes[0].textContent = note ? '此前布局' : '施工前';
    modes[1].textContent = note ? '用地示意' : '本步完成';
    modes[2].textContent = !step && guide.review ? '预计完成' : '最终布局';
    const exportLabel = note ? '导出用地示意图 PNG' : step ? '导出本步完成图 PNG' : '导出总览 PNG';
    $('buildExport').title = exportLabel;
    $('buildExport').setAttribute('aria-label', exportLabel);
    $('buildExport').querySelector('span').textContent = step ? '导出本步' : '导出总览';
    $('buildNumber').textContent = step
      ? '第 ' + (i + 1) + ' / ' + guide.steps.length + ' 步'
      : '施工总览';
    const partial = progress.partial.has(i);
    const [title, count, detail] = step
      ? [step.title, (partial ? '剩余 ' : '') + amount(step), instruction(guide, step, partial)]
      : summary(guide);
    if (step && guide.mode === 'area' && step.area >= 0)
      $('buildNumber').textContent += '　' + step.phase;
    $('buildInstruction').textContent = title;
    $('buildAmount').textContent = note && !partial ? '预留面积 ' + count : count;
    if (step?.rects[0].sweep) $('buildAmount').textContent += ' · ' + step.rects.length + ' 笔';
    $('buildDetail').textContent = detail;
    $('buildBaseline').textContent = '起点 · ' + guide.baseline;
    $('buildGrid').textContent =
      gridNames[Number(!!step?.floor)] + ' · ' + (guide.local ? '列 / 行' : 'X / Z');
    const legend = $('buildLegend');
    legend.classList.toggle('metric', !step);
    legend.title = '';
    legend.innerHTML = stepLegend(guide, step);
    if (!step && guide.steps.length && guide.count.plants > 1) {
      legend.textContent = '种植点间 ' + guide.travel + ' 格 · 换种 ' + guide.changes + ' 次';
      legend.title = '按顺序累加相邻种植位的横向和纵向格差，不含起点路程、障碍或其他工序。';
    }
    refreshPieces = ranges(guide, step, groups, progress, i);
    compare(step ? 1 : 2, false);
    update();
    $('buildDetail').parentElement.scrollTop = 0;
  }
  modes.forEach((button, n) => (button.onclick = () => compare(n)));
  $('buildCoordinates').onclick = () => {
    guide.local = !guide.local;
    $('buildCoordinates').textContent = guide.local ? '切换到 X/Z' : '切换到行列';
    directory();
    go(index);
  };
  $('buildOverview').onclick = () => go(-1);
  $('buildBack').onclick = () => go(index - 1);
  $('buildNext').onclick = () => go(index + 1);
  $('buildDone').onclick = () => {
    if (index < 0 && progress.done.size === guide.steps.length)
      return original ? restore() : dialog.close();
    // The final individual mark may already have finished this step.
    // Continuing must never erase the work that was just ticked.
    if (index >= 0 && !progress.done.has(index)) toggle(index);
    let pending = guide.steps.findIndex((_, i) => i > index && !progress.done.has(i));
    if (pending < 0) pending = guide.steps.findIndex((_, i) => !progress.done.has(i));
    go(pending);
  };
  $('buildReset').onclick = () => {
    if ($('buildReset').textContent === '重置') {
      $('buildReset').textContent = '确认清空进度';
      return;
    }
    progress.reset();
    go(-1);
  };
  $('buildExport').onclick = async () => {
    const request = serial;
    const step = shown;
    const number = step ? '第 ' + (index + 1) + ' 步' : '总览';
    const strategy =
      strategies[guide.mode].name +
      (guide.strokes ? '（最大 ' + brushSize(guide.brush) + '）' : '');
    const name =
      guide.name +
      '    /    ' +
      strategy +
      ' · ' +
      number +
      '    /    ' +
      $('buildGrid').textContent;
    const out = chart.print(
      name,
      $('buildInstruction').textContent,
      $('buildDetail').textContent,
      $('buildAmount').textContent,
      step ? buildFrame(guide, index + 1) : overviewPage(step),
    );
    try {
      const saved = await saveCanvas(
        out,
        '莫建-' + filename(guide.name) + '-' + strategy + '-' + number + '.png',
        editor.download,
      );
      if (request === serial && saved) message('已导出' + number + '对照图');
    } catch (e) {
      if (request === serial) message(fileMessage(e));
    }
  };
  $('buildDirectory').onclick = () => {
    if (dialog.classList.toggle('directory'))
      entries[index]?.row.scrollIntoView({ block: 'center' });
  };
  dialog.querySelector('.build-reader').addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#buildDirectory')) dialog.classList.remove('directory');
  });
  dialog.onkeydown = (e) => {
    if (!guide || e.target.matches('select,input') || e.metaKey || e.ctrlKey || e.altKey) return;
    const cmd = {
      ArrowLeft: 'buildBack',
      ArrowRight: 'buildNext',
      '[': 'buildPrevRange',
      ']': 'buildNextRange',
      0: 'buildLocate',
      '-': 'buildOut',
      '+': 'buildIn',
      '=': 'buildIn',
    }[e.key];
    if (cmd) {
      e.preventDefault();
      $(cmd).click();
    }
  };
}
