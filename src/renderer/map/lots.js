import { initialLots, fixedNames, idx } from '../../core/island.js';
import { validLots, reservationConflict } from '../../core/project.js';
export function attachLots({ document, island, $, mark, flash, state }) {
  const { fixedCount } = island;
  function fixedSummary() {
    const [x, a, z, b] = island.bounds[1];
    for (const row of controls)
      row.forEach((input, k) => {
        input.min = [x, z, 1, 1][k];
        input.max = [a, b, a - x + 1, b - z + 1][k];
      });
    const n = fixedCount();
    $('fixedStats').textContent = '广场与友邻中心　' + n.toLocaleString() + ' 地形格';
    remaining(n);
    $('fixedButton').title = island.lots
      .map(
        ([x, z, w, d], i) =>
          fixedNames[i] +
          (i ? '（含两侧）' : '') +
          '　X ' +
          x +
          '–' +
          (x + w - 1) +
          '　Z ' +
          z +
          '–' +
          (z + d - 1),
      )
      .join('\n');
  }
  function remaining(n = fixedCount()) {
    let occupied = 0;
    for (const { x, z, w, d } of state.board.plan.instances)
      for (let a = x; a < x + w; a++)
        for (let b = z; b > z - d; b--) if (island.shapes[idx(a, b) * 3] === 3) occupied++;
    $('remaining').textContent =
      '内陆可编辑 ' + (island.inlandArea - n - occupied).toLocaleString() + ' 格';
    $('remaining').title =
      '按地形格统计，含已绘制的地块。扣除固定用地 ' + n + ' 格和已放置组件 ' + occupied + ' 格';
  }
  const controls = [];
  fixedNames.forEach((name) => {
    const row = document.createElement('div');
    row.className = 'coords';
    const title = document.createElement('strong');
    title.textContent = name;
    row.append(title);
    const inputs = ['左下 X', '左下 Z', '宽', '高'].map((label) => {
      const input = document.createElement('input');
      input.type = 'number';
      input.required = true;
      input.setAttribute('aria-label', name + label);
      input.oninput = checkLots;
      row.append(input);
      return input;
    });
    controls.push(inputs);
    $('fixedInputs').append(row);
  });
  function checkLots() {
    const a = controls.map((row) => row.map((v) => v.valueAsNumber));
    const ok = controls.flat().every((n) => n.validity.valid) && validLots(a, island.shapes);
    if (ok)
      for (const board of state.project.boards) {
        const problem = reservationConflict(board.plan, a);
        if (problem) {
          $('applyLots').disabled = true;
          $('fixedPreview').textContent =
            '「' + board.name + '」' + problem + '，请先移开再调整边界。';
          return null;
        }
      }
    $('applyLots').disabled = !ok;
    $('fixedPreview').textContent = ok
      ? '共锁定 ' + fixedCount(a) + ' 个地形格（重叠只算一次）'
      : '坐标和尺寸要填整数，两块用地都要在内陆。';
    return ok ? a : null;
  }
  function setInputs(arr) {
    controls.forEach((r, i) => r.forEach((v, k) => (v.value = arr[i][k])));
    checkLots();
  }
  $('fixedButton').onclick = () => {
    setInputs(island.lots);
    $('calibrate').showModal();
  };
  $('defaults').onclick = () => setInputs(initialLots);
  $('dismissLots').onclick = () => $('calibrate').close();
  $('lotForm').onsubmit = (e) => {
    e.preventDefault();
    let a = checkLots();
    if (!a) return;
    island.lots = state.project.lots = a;
    fixedSummary();
    mark();
    $('calibrate').close();
    $('drawer').classList.remove('open');
    flash('已更新所有蓝图的固定用地');
  };

  fixedSummary();
  return { controls, checkLots, fixedSummary, remaining };
}
