import { parse } from 'csv-parse/browser/esm/sync';
import { W, H, N, idx, initialLots, inlandCells, heightSource, createIsland } from './island.js';
import { supportBounds } from './grid.js';
import { referenceRoads } from './construction.js';
import { validLots } from './project.js';
import { crossings, inclines } from './cache/survey.js';
import { columns, layers, waterLayers } from './cache/schema.js';
import { resolveSupports } from './cache/supports.js';
import { resolveBridgeWater } from './import/bridge-water.js';

export const terrainLimit = 4 * 1024 * 1024;
const roads = new Map(Object.entries(referenceRoads).map(([k, v]) => [v.field8, +k]));
const corners = ['SW', 'SE', 'NW', 'NE'];
const directions = [-1, -W, 1, W];

export const normalizeTerrain = (text) =>
  text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trimEnd();

function readRows(text) {
  let count = 0;
  try {
    return parse(text, {
      skip_empty_lines: true,
      max_record_size: 512,
      columns(names) {
        if (names.length !== columns.length || !columns.every((k) => names.includes(k)))
          throw Error('请使用「岛屿层高-V2.csv」格式，所选文件的表头不匹配');
        return names;
      },
      on_record(row) {
        if (++count > N) throw Error('地形记录超过整张地图的格数');
        return row;
      },
    });
  } catch (e) {
    if (!e.code) throw e;
    throw Error('CSV 第 ' + (e.lines || count + 2) + ' 行格式或列数有误', { cause: e });
  }
}

// A CSV floor contributes four shared supports, including values of zero.
function sampleFloor(row, x, z, samples) {
  const [west, east, south, north] = supportBounds(x, z);
  if (east > 514 || south < 132) throw Error('地板的角点坐标越界 ' + x + ',' + z);
  const levels = corners.map((key, n) => {
    const a = n % 2 ? east : west,
      b = n < 2 ? south : north;
    const i = idx(a, b),
      height = row['H_' + key],
      flag = row['field7_' + key];
    if (!/^[0-7]$/.test(height) || !/^[013]$/.test(flag))
      throw Error('地形角点高度或地貌无效 ' + a + ',' + b);
    const prev = samples[i];
    if (prev && (prev.height !== +height || prev.flag !== +flag))
      throw Error('共享角点不一致 ' + a + ',' + b);
    samples[i] = { height: +height, flag: +flag };
    return +height;
  });
  if (
    row.cache_min !== String(Math.min(...levels)) ||
    row.cache_max !== String(Math.max(...levels)) ||
    (row.source === 'flat') !== (row.cache_min === row.cache_max)
  )
    throw Error('角点与地板层高范围不符 ' + x + ',' + z);
  return levels;
}

// A missing cell that can be reached from outside is sea. Only fill enclosed
// holes, one ring at a time. Each neighbour contributes its two facing corners.
function fillGaps(cells) {
  const sea = new Uint8Array(N),
    queue = [];
  function visit(i) {
    if (!sea[i] && !cells[i]) {
      queue.push(i);
      sea[i] = 1;
    }
  }
  for (let x = 0; x < W; x++) {
    visit(x);
    visit(N - W + x);
  }
  for (let y = 0; y < H; y++) {
    visit(y * W);
    visit(y * W + W - 1);
  }
  for (const i of queue) {
    if (i % W) visit(i - 1);
    if (i % W !== W - 1) visit(i + 1);
    if (i >= W) visit(i - W);
    if (i < N - W) visit(i + W);
  }
  const missing = new Set();
  for (let i = 0; i < N; i++) if (!cells[i] && !sea[i]) missing.add(i);
  const facing = [
    [1, 3],
    [0, 1],
    [0, 2],
    [2, 3],
  ];
  while (missing.size) {
    const ring = [];
    for (const i of missing) {
      const votes = new Map();
      for (let d = 0; d < 4; d++) {
        const other = cells[i + directions[d]];
        if (!other) continue;
        for (const n of facing[d]) {
          const h = other.levels[n];
          votes.set(h, (votes.get(h) ?? 0) + 1);
        }
      }
      if (!votes.size) continue;
      let height = 0,
        best = 0;
      for (const [h, n] of votes)
        if (n > best) {
          height = h;
          best = n;
        }
      ring.push([i, height]);
    }
    if (!ring.length) throw Error('无法确定岛屿内部的缺测范围');
    for (const [i, h] of ring) {
      cells[i] = { levels: [h, h, h, h], source: heightSource.fill };
      missing.delete(i);
    }
  }
}

// Shared by the V2 build and user imports. A new island has no calibrated
// navigation regions, measured surfaces or waterfall overrides.
export function terrainFromRows(rows) {
  const cells = new Array(N),
    samples = new Array(N),
    seen = new Uint8Array(N);
  const beach = new Uint8Array(N),
    floor = new Uint8Array(N);
  let ignoredRoads = 0;
  for (const row of rows) {
    const x = +row.X,
      z = +row.Z;
    if (!/^\d+$/.test(row.X) || !/^\d+$/.test(row.Z) || x < 321 || x > 514 || z < 132 || z > 310)
      throw Error('坐标超出地形范围（X 321–514，Z 132–310）');
    const i = idx(x, z);
    if (seen[i]) throw Error('地形坐标重复 ' + x + ',' + z);
    seen[i] = 1;
    if (!/^[01]$/.test(row.Beach) || !/^[01]$/.test(row.Farmland) || !/^\d*$/.test(row.field8))
      throw Error('地貌或铺装字段无效 ' + x + ',' + z);
    beach[i] = +row.Beach;
    const road = roads.get(+row.field8);
    if (+row.field8 && !road) ignoredRoads++;
    floor[i] = row.Farmland === '1' ? 1 : (road ?? 0);
    if (row.source === 'edge' || row.source === 'flat') {
      cells[i] = { levels: sampleFloor(row, x, z, samples), source: heightSource.corner };
    } else if (row.source === 'nav' || row.source === 'none') {
      if (corners.some((key) => row['H_' + key] || row['field7_' + key]))
        throw Error('非角点记录含有角点字段 ' + x + ',' + z);
      if (row.source === 'nav') {
        if (!/^(?:-1|[0-7])$/.test(row.nav_estimate)) throw Error('寻路层高无效 ' + x + ',' + z);
        const h = +row.nav_estimate;
        if (h >= 0) cells[i] = { levels: [h, h, h, h], source: heightSource.navigation };
      } else if (beach[i]) cells[i] = { levels: [0, 0, 0, 0], source: heightSource.fill };
    } else throw Error('无法识别的地形来源 ' + x + ',' + z);
  }
  fillGaps(cells);
  const shapes = new Uint8Array(3 * N),
    sources = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const cell = cells[i],
      sample = samples[i];
    if (!cell && !sample) continue;
    const sand = sample ? sample.flag === 3 : beach[i] === 1;
    const water = sample?.flag === 1;
    if (floor[i] && (sand || water)) throw Error('农田或路面与水域、沙滩重叠，请检查导出数据');
    sources[i] = sample ? heightSource.corner : cell.source;
    shapes.set(
      [sand ? 2 : 1, sand ? 2 : water ? 3 : floor[i], sample?.height ?? cell.levels[2]],
      3 * i,
    );
  }
  const inland = inlandCells(shapes);
  for (const i of inland) shapes[i * 3] = 3;
  if (!validLots(initialLots, shapes)) throw Error('地形未覆盖默认固定用地，请核对导出范围和坐标');
  return { shapes, sources, ignoredRoads, inland };
}

// Compare the decoded, uncalibrated inland grid and every original corner.
// Changing an ancillary marker or the outer sea must not replace the new coast.
export function interiorBytes(shapes, sources) {
  const bytes = new Uint8Array(3 * N);
  for (let i = 0; i < N; i++) {
    const j = i * 3,
      corner = sources[i] === heightSource.corner;
    if (shapes[j] !== 3 && !corner) continue;
    bytes[j] = shapes[j] | (corner ? 4 : 0);
    bytes[j + 1] = shapes[j + 1];
    bytes[j + 2] = shapes[j + 2];
  }
  return bytes;
}

export function calibrateInterior(terrain, reference) {
  if (!terrain.inlandMatch) throw Error('内陆地形与 V2 不一致');
  const shapes = terrain.shapes.slice(),
    sources = terrain.sources.slice();
  for (let i = 0; i < N; i++)
    if (shapes[3 * i] === 3 && sources[i] !== heightSource.corner) {
      shapes[3 * i + 1] = reference.shapes[3 * i + 1];
      shapes[3 * i + 2] = reference.shapes[3 * i + 2];
      sources[i] = reference.sources[i];
    }
  return { ...terrain, shapes, sources, calibrated: true };
}

async function matches(bytes, hex) {
  if (!hex || !globalThis.crypto?.subtle) return false;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return (
    Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('') === hex
  );
}

// Keep optional placement evidence out of the saved terrain. Cache imports
// already have a survey. A V2 table can independently supply river bank
// marks and unrounded navigation heights, including on an exact V2 match.
export async function importSnapshot({ csv, survey }, reference) {
  const { terrain, rows } = await decodeTerrain(csv, reference, survey);
  if (!survey) {
    const cells = new Array(N);
    const bank = 1 << layers.indexOf('RiverBank');
    for (const row of rows ?? readRows(normalizeTerrain(csv))) {
      if (!row.nav_Y) continue;
      const x = +row.X,
        z = +row.Z;
      // A malformed reading is not a gap that an incline may bridge.
      if (!/^-?\d+(?:\.\d+)?$/.test(row.nav_Y) || !Number.isFinite(+row.nav_Y)) {
        cells[idx(x, z)] = { x, z, y: NaN, marks: 0 };
        continue;
      }
      cells[idx(x, z)] = { x, z, y: +row.nav_Y, marks: row.RiverBank === '1' ? bank : 0 };
    }
    const bridges = crossings(cells),
      ramps = inclines(cells);
    if (bridges.length || ramps.length)
      survey = {
        bridges,
        ramps,
        plants: [],
        trims: [],
        obstacles: [],
        open: [],
        bankKnown: cells.some((p) => p?.marks),
        fromCsv: true,
      };
  }
  return { terrain, survey };
}

export async function importTerrain(text, reference, survey) {
  const { terrain } = await decodeTerrain(text, reference, survey);
  return terrain;
}

// Read the original layer coordinates, including off-shore rows that do
// not have a terrain height. Do not persist these in the project terrain.
export async function importCheckTerrain({ csv, survey }, reference) {
  const { terrain, rows } = await decodeTerrain(csv, reference, survey);
  const data = rows ?? readRows(normalizeTerrain(csv));
  const markers = {};
  for (const key of waterLayers) {
    const indices = [];
    let valid = true;
    for (const row of data) {
      if (row[key] === '1') indices.push(idx(+row.X, +row.Z));
      else if (row[key] !== '0') {
        valid = false;
        break;
      }
    }
    markers[key] = valid && (indices.length || survey?.waterLayers?.includes(key)) ? indices : null;
  }
  return { terrain, markers };
}

// Parsed rows are shared with the optional layout review only. Callers
// importing just the base map can skip parsing an exact V2 match.
async function decodeTerrain(text, reference, survey) {
  if (
    typeof text !== 'string' ||
    text.length > terrainLimit ||
    new TextEncoder().encode(text).length > terrainLimit
  )
    throw Error('地形 CSV 超过 4 MiB');
  const normalized = normalizeTerrain(text);
  if (!normalized) throw Error('地形 CSV 为空');
  // Only a content match may reuse field measurements specific to the bundled
  // island. Lack of Web Crypto falls back to the independent CSV conversion.
  if (await matches(new TextEncoder().encode(normalized), reference?.csvDigest)) {
    return {
      terrain: {
        shapes: reference.shapes.slice(),
        sources: reference.sources.slice(),
        calibrated: true,
        ignoredRoads: 0,
      },
    };
  }
  const rows = readRows(normalized);
  const { shapes, sources, ignoredRoads, inland } = terrainFromRows(rows);
  for (const i of inland) if (sources[i] === heightSource.fill) sources[i] = heightSource.uncovered;
  const inlandMatch =
    !ignoredRoads && (await matches(interiorBytes(shapes, sources), reference?.inlandDigest));
  if (survey?.supports) {
    resolveSupports({ shapes, sources, inland }, survey.supports);
    if (survey.bridges?.length) resolveBridgeWater(createIsland(shapes, sources), survey);
  }
  return { rows, terrain: { shapes, sources, ignoredRoads, calibrated: false, inlandMatch } };
}
