import { fresh, idx, N } from './island.js';
import { hexia } from './petitmaker.js';
import { mapCredit, creditsOf } from './credits.js';
import { location } from './rules.js';

const { width, height, west, north } = hexia;
const total = width * height;
export const petitLimit = 56 * 1024 * 1024;
const corners = /^[SFET1-4]{4}$/;
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const point = (col, row) => ({ x: west + col, z: north - row });
const position = (n) => point(n % width, Math.floor(n / width));
const validCoord = (v, limit) =>
  typeof v === 'number' && Number.isInteger(v * 2) && v >= 0 && v < limit;
const validLabel = (value) =>
  typeof value === 'string' &&
  value.trim() &&
  value.length <= 256 &&
  !/[\p{Cc}\p{Bidi_Control}]/u.test(value);

// A bound is checked before expansion, including on the last run. Never
// allocate an array of the size supplied by the file.
function decodeRuns(text, read) {
  if (typeof text !== 'string' || !text || text.length > total * 128)
    throw Error('地图格子编码缺失或过长。');
  let cursor = 0,
    start = 0;
  while (start <= text.length) {
    const end = text.indexOf(',', start);
    const run = text.slice(start, end < 0 ? undefined : end);
    const split = run.indexOf('*'),
      count = split < 0 ? '1' : run.slice(0, split);
    if (!/^[1-9]\d{0,4}$/.test(count) || cursor + Number(count) > total)
      throw Error('连续格数量无效或超出禾夏地图的 ' + total + ' 格。');
    const token = run.slice(split + 1);
    if (!token || token.length > 120) throw Error('第 ' + (cursor + 1) + ' 格的编码无效。');
    const stop = cursor + Number(count);
    read(token, cursor, stop);
    cursor = stop;
    if (end < 0) break;
    start = end + 1;
  }
  if (cursor !== total) throw Error('禾夏地图应有 ' + total + ' 格，实际展开 ' + cursor + ' 格。');
}

function templateOf(raw) {
  const t = raw.template;
  if (raw.templateId !== 'hexia' || (t !== undefined && (!object(t) || t.id !== 'hexia')))
    throw Error('仅支持禾夏（hexia）内建模板，无法确定这份地图的坐标。');
  if (
    (raw.width !== undefined && raw.width !== width) ||
    (raw.height !== undefined && raw.height !== height) ||
    (t && (t.width !== width || t.height !== height))
  )
    throw Error('禾夏地图尺寸应为 169 × 140。');
  if (!t) return;
  if (t.landmarks !== undefined) {
    if (
      !Array.isArray(t.landmarks) ||
      t.landmarks.length > total ||
      t.landmarks.some(
        (l) =>
          !object(l) ||
          !validCoord(l.x, width) ||
          !validCoord(l.y, height) ||
          !Number.isInteger(l.width) ||
          l.width < 1 ||
          l.width > width ||
          !Number.isInteger(l.height) ||
          l.height < 1 ||
          l.height > height,
      )
    )
      throw Error('模板地标坐标或尺寸无效。');
  }
  if (t.cells !== undefined || t.terrain !== undefined || t.water !== undefined)
    throw Error('内嵌自定义底图无法与禾夏模板核对。');
  const zones = new Uint8Array(total);
  decodeRuns(t.zones, (token, start, end) => {
    if (!/^[012]$/.test(token)) throw Error('模板地貌编码无效。');
    zones.fill(Number(token), start, end);
  });
  return zones;
}

function attribution(raw, filename, skipped) {
  const notes = raw.notes ?? raw.imageAttribution?.notes;
  const meta = raw.metadata;
  const clean = (text) =>
    typeof text === 'string'
      ? text.replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, ' ').trim()
      : '';
  const name =
    clean(notes?.title) ||
    clean(meta?.title) ||
    clean(raw.template?.name) ||
    clean(
      filename
        ?.split(/[\\/]/)
        .at(-1)
        .replace(/\.json$/i, ''),
    ) ||
    '谷地工坊地形';
  const origin = { name: name.slice(0, 64) };
  const description = clean(notes?.description);
  if (description) origin.description = description.slice(0, 400);
  for (const key of ['author', 'sourceUrl']) {
    const value = meta?.[key] ?? raw[key] ?? notes?.[key];
    if (value === undefined) continue;
    try {
      Object.assign(origin, creditsOf({ [key]: value }));
    } catch {
      skipped.push({
        kind: '来源',
        reason: key === 'author' ? '作者名不符合单行署名格式。' : '来源地址无效或含有登录信息。',
      });
    }
  }
  return mapCredit(origin);
}
function parseObjects(objects, skipped) {
  if (!Array.isArray(objects) || objects.length > 8 * total) throw Error('物品清单缺失或过长。');
  for (const [k, item] of objects.entries()) {
    const error = '第 ' + (k + 1) + ' 件物品';
    if (!object(item) || !validLabel(item.catalogId) || !validLabel(item.id))
      throw Error(error + '的标识无效。');
    const { catalogId, x, y, elevation = 0, rotation, corners: cut, spanLength } = item;
    if (!validCoord(x, width) || !validCoord(y, height))
      throw Error(error + '的坐标越界或不在半格网格上。');
    if (![0, 90, 180, 270].includes(rotation)) throw Error(error + '的朝向无效。');
    if (!Number.isInteger(elevation) || elevation < 0 || elevation > 7)
      throw Error(error + '高度超出 0–7。');
    if (
      spanLength !== undefined &&
      (!Number.isInteger(spanLength) || spanLength <= 0 || spanLength > width)
    )
      throw Error(error + '的跨度无效。');
    if (cut !== undefined && (typeof cut !== 'string' || !corners.test(cut)))
      throw Error(error + '的切角无效。');
    const pos = point(x, y);
    skipped.push({
      ...pos,
      kind: catalogId.startsWith('path-') ? '路面' : '物品',
      reason: catalogId,
    });
    if (rotation)
      skipped.push({ ...pos, kind: '朝向', reason: catalogId + ' · ' + rotation + '°' });
    if (cut && cut !== 'SSSS')
      skipped.push({ ...pos, kind: '切角', reason: catalogId + ' · ' + cut });
  }
}

function terrainCell(token, start) {
  const at = location(position(start));
  let terrain;
  const extras = [];
  const attachments = new Set();
  for (const part of token.split('+')) {
    if (/^[rc][\w:.-]+$/u.test(part)) {
      if (attachments.has(part[0])) throw Error(at + ' 的路面或切角附加编码重复。');
      attachments.add(part[0]);
      extras.push({
        kind: part[0] === 'r' ? '路面' : '切角',
        reason: part + ' · 未转换的附加编码',
      });
      continue;
    }
    if (terrain) throw Error(at + ' 的地形编码重复。');
    if (part === '_') {
      terrain = { h: 0, water: false };
      continue;
    }
    // The encoder uses ::P for an empty corners field and :P when
    // corners are present or all four default to square.
    const match = /^t([012]):(\d)(?::([SFTE1-4]{4}))?(?:(::?P)(?::B(\d))?)?$/.exec(part);
    if (!match || (match[3] && match[4] === '::P')) throw Error(at + ' 的地形编码或高度无效。');
    const [, type, num, cut, patch, base] = match;
    if (+num > 7 || +base > 7 || (type === '0' && num !== '0') || (type === '1' && num === '0'))
      throw Error(at + ' 高度超出可转换的范围。莫建支持 0–7，对应第 1–8 层。');
    if (cut && cut !== 'SSSS') extras.push({ kind: '切角', reason: cut + ' · 只读取高度和水陆' });
    if (patch) extras.push({ kind: '补角', reason: '仅补角的地形片保留原格。' });
    terrain = { h: +num, water: type === '2', patch: !!patch };
  }
  return { terrain, extras };
}

export function parsePetitMap(text, filename) {
  if (
    typeof text !== 'string' ||
    text.length > petitLimit ||
    new TextEncoder().encode(text).length > petitLimit
  )
    throw Error('请选择 56 MiB 以内的谷地工坊地图。');
  let raw;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw Error('地图 JSON 损坏或未写完。', { cause: error });
  }
  if (!object(raw) || (raw.format !== undefined && raw.format !== 'petitmaker.map'))
    throw Error('请选择谷地工坊地图 JSON 格式。');
  if (raw.version !== 3) throw Error('仅支持谷地工坊地图版本 3。');
  const zones = templateOf(raw);
  const terrain = fresh(),
    ignored = new Uint8Array(N),
    skipped = [];
  const origin = attribution(raw, filename, skipped);
  decodeRuns(raw.cells, (token, start, end) => {
    if (token === '_') return;
    const { terrain: cell, extras } = terrainCell(token, start);
    for (let n = start; n < end; n++) {
      const pos = position(n),
        i = idx(pos.x, pos.z);
      if (!cell || cell.patch) ignored[i] = 1;
      else {
        terrain.h[i] = cell.h;
        terrain.ground[i] = cell.water ? 3 : 0;
      }
      for (const extra of extras) skipped.push({ ...pos, ...extra });
    }
  });
  parseObjects(raw.objects, skipped);
  return { terrain, ignored, skipped, zones, origin };
}
