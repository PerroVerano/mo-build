import { idx, worldBounds, N } from '../island.js';

export const observationLimit = 2 * 1024 * 1024;
export const maxObservations = 1000;
export const observationChoices = {
  scenario: ['平地池', '高地池', '瀑布下游', '相邻独立池'],
  variable: ['面积', '连通性', '落差', '岸边空间'],
  phase: ['改造前', '改造后'],
  result: ['观察到鱼', '未观察到', '反例'],
};
const [west, east, south, north] = worldBounds;
function integer(n, min, max) {
  if (!Number.isSafeInteger(n) || n < min || n > max) throw Error('实测坐标、层高或计数越界。');
  return n;
}
function content(s, limit, required = true) {
  if (typeof s !== 'string' || s.length > limit || /[\p{Cc}]/u.test(s) || (required && !s.trim()))
    throw Error('请填写组名、游戏版本和必要的反例说明。');
  return s.trim();
}
function verify(row) {
  if (!row || typeof row !== 'object') throw Error('水体实测记录不完整。');
  const { trial, minutes, version, x, z, note, result, fishing, pool, readAt } = row;
  if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 1440)
    throw Error('请填写 0 到 1440 之间的观察分钟数。');
  if (fishing !== null && typeof fishing !== 'boolean') throw Error('实测记录中的钓鱼区标记无效。');
  const value = {
    trial: content(trial, 36),
    version: content(version, 36),
    minutes,
    x: integer(x, west, east),
    z: integer(z, south, north),
    note: content(note, 160, result === '反例'),
    readAt: integer(readAt, 1, 8640000000000000),
    fishing,
    pool: null,
  };
  for (const [name, choices] of Object.entries(observationChoices)) {
    if (!choices.includes(row[name]))
      throw Error('每次只选择一个场景、一项变量、一个阶段和一种观察结果。');
    value[name] = row[name];
  }
  if (pool !== null) {
    if (!pool || typeof pool.pending !== 'boolean') throw Error('实测记录缺少水体依据。');
    value.pool = {
      height: integer(pool.height, 0, 7),
      area: integer(pool.area, 1, N),
      shore: integer(pool.shore, 0, 4 * N),
      banks: integer(pool.banks, 0, N),
      upstream: integer(pool.upstream, 0, N),
      downstream: integer(pool.downstream, 0, N),
      pending: pool.pending,
    };
  }
  return value;
}

export function recordObservation(input, view, readAt) {
  if (view.planned || view.historical) throw Error('请先切换到最新实景并确认缓存时间。');
  const i = idx(input.x, input.z),
    p = view.byIndex.get(i);
  return verify({
    ...input,
    readAt,
    fishing: view.markers.Fishing?.includes(i) ?? null,
    pool: p
      ? {
          height: p.height,
          area: p.cells.length,
          shore: p.shore,
          banks: p.banks.length,
          upstream: p.upstream.length,
          downstream: p.downstream.length,
          pending: p.pending,
        }
      : null,
  });
}
const format = 'mobuild.water-observations';
function records(rows) {
  if (!Array.isArray(rows) || rows.length > maxObservations)
    throw Error('每份文件最多保存 ' + maxObservations + ' 条水体实测。');
  return rows.map(verify);
}
export function saveObservations(rows) {
  return JSON.stringify({ format, version: 1, records: records(rows) });
}
export function readObservations(text) {
  if (
    typeof text !== 'string' ||
    text.length > observationLimit ||
    new TextEncoder().encode(text).length > observationLimit
  )
    throw Error('请读取 2 MiB 以内的水体实测。');
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw Error('水体实测 JSON 不完整。', { cause: error });
  }
  if (data?.format !== format || data.version !== 1) throw Error('请使用莫建导出的水体实测文件。');
  return records(data.records);
}

// Match only like-for-like experiments. Count observation logs, never
// distinct fish or a probability. Multiple notes can share one position.
export function compareTrials(entries) {
  const groups = new Map();
  const empty = () => ({ count: 0, seen: 0, missed: 0, exceptions: 0, minutes: 0 });
  for (const row of entries) {
    const { trial, scenario, variable, version, phase, result, minutes } = row;
    const key = JSON.stringify([trial, scenario, variable, version]);
    if (!groups.has(key))
      groups.set(key, {
        trial,
        scenario,
        variable,
        version,
        rows: [],
        before: empty(),
        after: empty(),
      });
    const group = groups.get(key);
    group.rows.push(row);
    const stage = phase === '改造前' ? group.before : group.after;
    stage.count++;
    stage.minutes += minutes;
    if (result === '观察到鱼') stage.seen++;
    else if (result === '未观察到') stage.missed++;
    else stage.exceptions++;
  }
  return [...groups.values()].map((group) => ({
    ...group,
    positions: [...new Set(group.rows.map((r) => idx(r.x, r.z)))],
    paired: !!(group.before.count && group.after.count),
  }));
}
