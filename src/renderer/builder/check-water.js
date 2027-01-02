import { idx } from '../../core/island.js';
import { itemPosition } from '../../core/construction.js';
import { waterSurvey, waterBounds, waterChanges } from '../../core/builder/water.js';
import { compareTrials } from '../../core/builder/observations.js';
import { waterLayers } from '../../core/cache/schema.js';
import { checkRows, pointText } from './check-rows.js';
import { attachRecords } from './check-observations.js';

const palette = {
  pools: '#146eb5',
  changes: '#527282',
  banks: '#3b6f32',
  candidates: '#076c70',
  sightings: '#bf245f',
  records: '#7c318d',
  trials: '#5648a1',
  Fishing: '#a14d11',
  Cliff: '#54366b',
  RiverBank: '#0b665c',
  SeaCatchingArea: '#2161bb',
};
const names = {
  banks: '可能站立的岸边',
  candidates: '岸边候选水格',
  Fishing: '钓鱼区',
  RiverBank: '河岸',
  Cliff: '山崖',
  SeaCatchingArea: '赶海区',
};
const indexText = (ids) =>
  ids.length
    ? ids
        .slice(0, 6)
        .map((id) => '#' + id)
        .join('、') + (ids.length > 6 ? ' 等 ' + ids.length + ' 片' : '')
    : '无';
function poolText(pool) {
  const fishing = pool.fishing === null ? '钓鱼区待核' : '钓鱼区重合 ' + pool.fishing + ' 格';
  const flow = '上游 ' + indexText(pool.upstream) + ' · 下游 ' + indexText(pool.downstream);
  return [
    '岸线 ' + pool.shore + ' 边',
    '候选岸 ' + pool.banks.length + ' 格',
    flow,
    pool.drops && '临低地 ' + pool.drops + ' 边',
    fishing,
    pool.pending && '地形待核',
  ]
    .filter(Boolean)
    .join(' · ');
}
const poolTitle = (p) =>
  '水体 #' + p.id + ' · 第 ' + (p.height + 1) + ' 层 · ' + p.cells.length + ' 格';

function changeRows(views) {
  const rows = waterChanges(...views);
  const colors = new Map();
  for (const row of rows) {
    for (const i of row.added) colors.set(i, '#0367d3');
    for (const i of row.filled) colors.set(i, '#c45a0c');
    for (const i of row.levels) colors.set(i, '#8c37bc');
  }
  const heightText = (side) =>
    side.heights.length ? '第 ' + side.heights.map((h) => h + 1).join('、') + ' 层' : '无水面';
  return {
    rows,
    cells: rows.flatMap((r) => r.cells),
    colors,
    indices: (r) => r.cells,
    summary: '水体变化 · ' + rows.length + ' 组',
    basis: '按相同坐标对照实景与目标。蓝色新挖，橙色填水，紫色改高度。灰蓝色为保留的水面。',
    describe: ({ kind, cells, before: a, after: b, pending }) => [
      kind + ' · ' + a.pools + ' → ' + b.pools + ' 片',
      pointText(itemPosition(cells[0])),
      [
        '面积 ' + a.area + ' → ' + b.area + ' 格',
        '岸线 ' + a.shore + ' → ' + b.shore + ' 边',
        '候选岸 ' + a.banks + ' → ' + b.banks + ' 格',
        (a.drops || b.drops) && '临低地 ' + a.drops + ' → ' + b.drops + ' 边',
        heightText(a) + ' → ' + heightText(b),
        pending && '地形待核',
      ]
        .filter(Boolean)
        .join(' · '),
    ],
  };
}

function layerRows(view, key, records, entries) {
  const { visible, byIndex, markers } = view;
  if (key === 'pools') {
    const cells = visible.flatMap((p) => p.cells);
    return {
      cells,
      rows: visible,
      indices: (p) => p.cells,
      summary: visible.length + ' 片水体 · ' + cells.length + ' 格',
      basis:
        '同高四邻连通。岸线按临干地的格边数计，上下游按相邻水面落差推算。' +
        (markers.Fishing ? '' : '缺少可确认的钓鱼区标记。'),
      describe: (p) => [poolTitle(p), pointText(itemPosition(p.cells[0])), poolText(p)],
    };
  }
  if (key === 'records' || key === 'sightings') {
    const seen = key === 'sightings';
    const rows = seen ? entries.filter((r) => r.result === '观察到鱼') : entries;
    const cells = [...new Set(rows.map((r) => idx(r.x, r.z)))];
    return {
      cells,
      rows,
      indices: (r) => [idx(r.x, r.z)],
      summary: (seen ? '见鱼点 · ' + cells.length + ' 处 · ' : '实测记录 · ') + rows.length + ' 条',
      basis: seen
        ? '仅显示玩家记为「观察到鱼」的位置。反例和未见鱼记录可在全部实测中查看。'
        : '仅显示玩家填写的观察。读回的记录请核对岛屿。',
      describe: records.describe,
    };
  }
  if (key === 'trials') {
    const rows = compareTrials(entries);
    const stage = (name, s) =>
      s.count
        ? name +
          ' ' +
          Number(s.minutes.toFixed(2)) +
          ' 分钟，见鱼 ' +
          s.seen +
          ' 次，未见 ' +
          s.missed +
          ' 次，反例 ' +
          s.exceptions +
          ' 条'
        : name + '待记录';
    return {
      rows,
      cells: rows.flatMap((r) => r.positions),
      indices: (r) => r.positions,
      summary:
        '实测对照 · ' + rows.length + ' 组 · 已配对 ' + rows.filter((r) => r.paired).length + ' 组',
      basis: '按组名、版本、场景和变量匹配。次数按观察记录计。点选一组查看全部位置。',
      describe: (r) => [
        r.trial + ' · ' + r.variable,
        r.positions.length + ' 处',
        [
          r.rows.some(records.isOld) && '含旧记录，仅供对照',
          r.scenario,
          r.version,
          stage('改造前', r.before),
          stage('改造后', r.after),
        ]
          .filter(Boolean)
          .join(' · '),
      ],
    };
  }
  if (waterLayers.includes(key)) {
    const cells = markers[key] ?? [],
      box = waterBounds(cells);
    const extent = box
      ? 'X ' + box.x + '–' + (box.x + box.w - 1) + '，Z ' + (box.z - box.d + 1) + '–' + box.z + '。'
      : '';
    return {
      cells,
      rows: cells,
      indices: (i) => [i],
      summary: names[key] + ' · ' + (markers[key] ? cells.length + ' 个标记' : '缺少数据，待核'),
      basis: extent + '按缓存原始 X/Z 显示全图覆盖。标记不能证明刷鱼位置或人物可达。',
      describe: (i) => {
        const pool = byIndex.get(i);
        return [
          names[key],
          pointText(itemPosition(i)),
          key + ' · ' + (pool ? poolTitle(pool) : '同坐标未识别出水面'),
        ];
      },
    };
  }
  const owners = new Map();
  for (const p of visible) {
    for (const i of p[key]) {
      if (!owners.has(i)) owners.set(i, []);
      owners.get(i).push(p.id);
    }
  }
  const cells = [...owners.keys()];
  return {
    cells,
    rows: cells,
    indices: (i) => [i],
    summary: names[key] + ' · ' + cells.length + ' 格',
    basis:
      key === 'banks'
        ? '同高干岸，要能容下四角同高的地板格。实际通行和人物站位待核。'
        : '仅标出与候选干岸相邻的水格，供选点观察。未验证抛竿距离与刷鱼条件。',
    describe: (i) => [
      names[key],
      pointText(itemPosition(i)),
      '地形推算 · 水体 ' + indexText(owners.get(i)),
    ],
  };
}

export function attachWater(editor, map) {
  const { $ } = editor,
    layer = $('waterLayer');
  let source,
    snapshot,
    actual = true,
    views = [];
  const records = attachRecords(editor, () => render(true));
  layer.onchange = () => render(true);
  function render(fit = false) {
    if (!source) return;
    const read = (n) => (views[n] ??= waterSurvey(source, snapshot.markers, !!n));
    const view = read(Number(!actual));
    const entries = records.show(view, snapshot);
    const key = layer.value;
    const { rows, cells, indices, describe, basis, summary, colors } =
      key === 'changes' ? changeRows([read(0), read(1)]) : layerRows(view, key, records, entries);
    const lookup = new Map();
    for (const [j, row] of rows.entries()) {
      for (const i of indices(row)) if (!lookup.has(i)) lookup.set(i, j);
    }
    const scope = source.waterScope && ['pools', 'changes', 'banks', 'candidates'].includes(key);
    $('waterSummary').textContent = summary;
    const mode = actual ? '实景 · ' : '按目标改造 ' + view.changes + ' 格，结果待核。';
    $('waterBasis').textContent =
      mode +
      (view.historical ? '旧标记仅供对照，请重新读取。' : '') +
      (scope ? '统计与范围相交的完整水体。' : '') +
      basis;
    $('checkWalk').hidden = true;
    $('checkPoint').textContent = rows.length
      ? '点击地图或列表查看位置。切换「最新实景」和「改造后推算」对照变化。'
      : '当前没有可显示的位置。缺数据时仍可在最新实景上记录观察。';
    let highlighted;
    function focus(row, zoom, point) {
      const group = indices(row);
      highlighted = new Set(group);
      const [title, , text] = describe(row);
      const pos = itemPosition(point ?? group[0]);
      records.position(pos);
      $('checkPoint').textContent = pointText(pos) + ' · ' + title + '\n' + text;
      map.focus(pos, zoom ? waterBounds(group) : null);
    }
    let hit;
    const select = checkRows(editor, $('waterList'), rows, describe, (row, zoom) =>
      focus(row, zoom, hit),
    );
    const box = (scope && source.waterScope) || waterBounds(cells);
    function pick(i) {
      const pos = itemPosition(i);
      records.position(pos);
      if (lookup.has(i) && !records.editing()) {
        hit = i;
        select(lookup.get(i), false);
        hit = null;
      } else {
        const p = view.byIndex.get(i);
        $('checkPoint').textContent =
          pointText(pos) +
          ' · ' +
          (p ? poolTitle(p) : '此处未识别出水面') +
          (p ? '\n' + poolText(p) : '');
        map.focus(pos);
      }
    }
    map.layer(
      {
        island: view.island,
        box,
        switchBase(value) {
          if (actual === value) return;
          actual = value;
          render();
        },
        draw(c, X, Y, s) {
          const size = Math.max(2, s * (key === 'pools' ? 0.95 : 0.68)),
            gap = (s - size) / 2;
          c.fillStyle = palette[key];
          for (const i of cells) {
            const { x, z } = itemPosition(i);
            if (colors) c.fillStyle = colors.get(i) ?? palette[key];
            const selected = highlighted?.has(i);
            c.globalAlpha = selected ? 1 : highlighted ? 0.38 : 0.85;
            c.fillRect(X(x) + gap, Y(z) + gap, size, size);
            if (selected && s > 5) {
              c.strokeStyle = '#faffc4';
              c.lineWidth = Math.min(2, s / 6);
              c.strokeRect(X(x) + gap, Y(z) + gap, size, size);
            }
          }
          c.globalAlpha = 1;
        },
        pick,
        hover: (i) => (lookup.has(i) ? describe(rows[lookup.get(i)])[0] : ''),
      },
      actual,
    );
    if (fit) map.fit(box);
  }
  function hide() {
    source = snapshot = null;
    views = [];
    records.hide();
    $('waterList').replaceChildren();
  }
  return {
    show(report, active) {
      if (snapshot !== active) actual = true;
      snapshot = active;
      source = report;
      views = [];
      render(true);
    },
    hide,
    clear() {
      hide();
      records.clear();
      layer.value = 'pools';
      actual = true;
    },
  };
}
