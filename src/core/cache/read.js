import { worldBounds, idx, N } from '../island.js';
import { columns, layers, waterLayers, scene, group, checkSizes, islandHeader } from './schema.js';
import { navigation } from './navigation.js';
import { blocks } from './blocks.js';
import { startSurvey } from './survey.js';

const types = [1, 4, 100, 3, 0, 5, 6];
function check(ok) {
  if (!ok) throw Error('地块范围文件损坏或版本不支持，请核对 .bin 文件');
}

function readGrid(bytes, seen, cell) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u = (i) => view.getUint32(i, true),
    h = (i) => view.getUint16(i, true);
  check(bytes.length >= 24 && u(4) === 2);
  if (u(8) !== group || u(12) !== scene) throw Error('地块文件的场景不匹配，请选择同一座岛');
  const count = u(20);
  if (!count) {
    check(bytes.length === 24);
    return;
  }
  check(count <= N && bytes.length >= 48);
  const type = h(26),
    index = types.indexOf(type);
  check(index >= 0);
  if (seen.has(type)) throw Error('同一地貌有多份缓存，请只保留一组地块文件');
  seen.add(type);
  let pos = 24,
    total = 0;
  for (let i = 0; i < count; i++) {
    check(pos + 24 <= bytes.length && h(pos + 2) === type);
    const x = h(pos + 4),
      z = h(pos + 6),
      width = h(pos + 8),
      depth = h(pos + 10),
      size = u(pos + 20);
    pos += 24;
    total += size;
    check(total <= N * 4 && size <= width * depth && pos + size * 4 <= bytes.length);
    for (let n = 0; n < size; n++, pos += 4) {
      const X = h(pos),
        Z = h(pos + 2);
      check(X >= x && X < x + width && Z >= z && Z < z + depth);
      cell(X, Z).marks |= 1 << index;
    }
  }
  check(pos === bytes.length);
}

const empty = [null, null, null, null];
function row({ x, z, y, heights, flags, pattern, marks }) {
  const low = heights ? Math.min(...heights) : null,
    high = heights ? Math.max(...heights) : null;
  const level = y === undefined ? null : Math.round(y * 1000) / 1000;
  const source = heights ? (low === high ? 'flat' : 'edge') : level === null ? 'none' : 'nav';
  return [
    x,
    z,
    source,
    low,
    high,
    ...(heights ?? empty),
    level,
    level === null ? null : Math.round(level / 0.6),
    ...(flags ?? empty),
    pattern,
    ...layers.map((_, i) => (marks >> i) & 1),
  ].join(',');
}

// The desktop bridge returns a table, grid measurements, candidates and diagnostics.
// No raw buffer, account identifier, input path or cache name leaves the reader.
export function cacheTable(buffers, entries) {
  checkSizes(buffers.map((b) => b.byteLength));
  const cells = new Array(N),
    seen = new Set(),
    timing = {},
    warnings = [];
  const [west, east, south, north] = worldBounds;
  function cell(x, z) {
    if (x < west || x > east || z < south || z > north)
      throw Error('地形坐标越界，请检查岛屿场景和游戏版本');
    return (cells[idx(x, z)] ??= { x, z, marks: 0 });
  }
  let nav,
    terrain,
    other = false;
  for (const [i, bytes] of buffers.entries()) {
    if (entries && /[.]cache$/i.test(entries[i].path) && !islandHeader(bytes)) {
      other = true;
      continue;
    }
    if (!(bytes instanceof Uint8Array) || bytes.length < 4) throw Error('地形缓存文件不完整');
    const magic = String.fromCharCode(...bytes.subarray(0, 4));
    // Only the two files that actually supplied this snapshot. A ZIP's
    // last-modified time says nothing about the age of the records inside.
    const modified = entries?.[i].modified;
    if (magic === 'BTID') readGrid(bytes, seen, cell);
    else if (magic === 'NVDB') {
      if (nav) throw Error('有多份寻路文件，请只选择同一时间的一份 .nav');
      nav = bytes;
      if (modified > 0) timing.nav = modified;
    } else if (magic === 'UBLK') {
      if (bytes.length < 40) throw Error('地块缓存文件不完整');
      if (!islandHeader(bytes)) {
        other = true;
        continue;
      }
      if (terrain) throw Error('同一场景有多份地块缓存，请只保留一份 .cache');
      terrain = bytes;
      if (modified > 0) timing.terrain = modified;
    } else throw Error('无法识别地形缓存格式，请检查文件或游戏版本');
  }
  if (!nav || !seen.has(6)) throw Error('缺少同一座岛的 OpenArea.bin 或寻路文件 .nav');
  if (other && !terrain) throw Error('场景缓存与岛屿不匹配，请核对 .cache 文件');
  const measured = terrain && blocks(terrain, cell);
  const { surface, result: survey } = startSurvey(cells, seen, warnings);
  // The CSV has a zero for both absent and empty layers. Keep the names
  // actually identified by their BTID records, never paths or profile IDs.
  survey.waterLayers = waterLayers.filter((key) => seen.has(types[layers.indexOf(key)]));
  const houses = navigation(nav, scene, cell, surface);
  survey.measured = !!measured;
  survey.houseKnown = !!houses;
  survey.open = [];
  const open = 1 << layers.indexOf('OpenArea');
  for (const [i, p] of cells.entries()) if (p?.marks & open) survey.open.push(i);
  if (!houses) warnings.push('寻路轮廓过于复杂，已跳过住宅识别');
  if (!measured) warnings.push('缺少场景角点，层高仅为估算');
  if (!seen.has(1)) warnings.push('缺少沙滩数据，请复核海岸');
  // idx is north-to-south, then west-to-east, matching the V2 export order.
  const csv = [columns.join(','), ...cells.filter(Boolean).map(row)].join('\n');
  // A closed boundary can also surround a separate walkable patch.
  const blocked = ({ x, z }) => cells[idx(Math.round(x), Math.round(z))]?.y === undefined;
  const table = { csv, warnings, houses: houses?.filter(blocked) ?? [], survey };
  if (timing.nav || timing.terrain) table.timing = timing;
  return table;
}
