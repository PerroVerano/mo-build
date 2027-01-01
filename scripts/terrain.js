import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'csv-parse/sync';
import { root } from './paths.js';
import {
  createIsland,
  idx,
  N,
  W,
  inlandArea,
  inlandBounds,
  heightSource,
} from '../src/core/island.js';
import { interiorBytes, normalizeTerrain, terrainFromRows } from '../src/core/terrain.js';

export function terrain() {
  return terrainSnapshot().shapes;
}

// Each run is sampled at terrain supports (the NW corner of the floor),
// not at the floor centres used by nav_estimate in the original CSV.
// Region denotes a connected mesh surface, not a 2D flood fill over cliffs.
function navigationSamples(grid, sources, fishing) {
  const rows = parse(readFileSync(resolve(root, 'data/terrain-nav-v2.csv')), {
    columns: true,
    skip_empty_lines: true,
  });
  const [west, east, south, north] = inlandBounds;
  const regions = new Map(),
    samples = new Map();
  for (const row of rows) {
    const { Region, X, Z, Count, NavLevel, LandHint, Coverage } = row;
    const values = [Region, X, Z, Count, NavLevel, LandHint, Coverage];
    assert.ok(
      values.every((v) => /^\d+$/.test(v)),
      '寻路采样字段无效',
    );
    const [id, x, z, n, level, hint, coverage] = values.map(Number);
    assert.ok(
      id > 0 && n > 0 && x >= west && x + n - 1 <= east && z >= south && z <= north,
      '寻路采样越界',
    );
    assert.ok(level <= 7 && hint <= 1 && coverage >= 1 && coverage <= 3, '寻路采样来源或高度无效');
    if (!regions.has(id))
      regions.set(id, { id, landHint: hint, fishing: false, water: null, anchors: 0 });
    const region = regions.get(id);
    assert.equal(region.landHint, hint, '同片区网格线索不一致');
    for (let a = x; a < x + n; a++) {
      const i = idx(a, z);
      assert.ok(grid[3 * i] === 3 && !samples.has(i), '寻路采样重复或不在内陆');
      samples.set(i, { region, level, coverage });
      if (fishing.has(i)) region.fishing = true;
      // A field observation never contributes to the V2 anchor count.
      if (sources[i] !== heightSource.corner) continue;
      const water = grid[3 * i + 1] === 3;
      assert.ok(region.water === null || region.water === water, '相连寻路面同时含有水陆角点');
      assert.equal(level + Number(water), grid[3 * i + 2], '寻路层高与原始角点不符 ' + a + ',' + z);
      region.water = water;
      region.anchors++;
    }
  }
  return samples;
}

// A field visit distinguishes land from water on one unanchored V2 surface.
// Focus coordinates locate that surface. They are not measured corner values.
export function fieldSurfaces(nav, rows) {
  const visits = new Map();
  const [west, east, south, north] = inlandBounds;
  for (const { Region, FocusX, FocusZ, Count, Surface, GameLevel } of rows) {
    const id = +Region;
    assert.ok(
      [Region, FocusX, FocusZ, Count].every((v) => /^[1-9]\d*$/.test(v)) &&
        +FocusX >= west &&
        +FocusX <= east &&
        +FocusZ >= south &&
        +FocusZ <= north &&
        /^[1-8]$/.test(GameLevel) &&
        (Surface === 'water' || Surface === 'land'),
      '实机对照字段无效',
    );
    assert.ok(!visits.has(id), '实机对照片区重复 ' + id);
    assert.equal(nav.get(idx(+FocusX, +FocusZ))?.region.id, id, '实机对照定位偏离片区 ' + id);
    const water = Surface === 'water';
    visits.set(id, {
      water,
      level: +GameLevel - 1,
      remaining: +Count,
      source: water ? heightSource.fieldWater : heightSource.fieldLand,
    });
  }
  for (const { region, level, coverage } of nav.values()) {
    const visit = visits.get(region.id);
    if (!visit) continue;
    assert.equal(region.anchors, 0, '实机对照不能覆盖有原始角点的片区 ' + region.id);
    assert.equal(coverage, 3, '实机对照缺少双快照采样 ' + region.id);
    assert.equal(level + Number(visit.water), visit.level, '实机对照与寻路层高不符 ' + region.id);
    visit.remaining--;
  }
  for (const [id, visit] of visits) assert.equal(visit.remaining, 0, '实机对照片区格数变化 ' + id);
  return visits;
}

// Unlike a surface visit, each entry describes just one visible water tile.
// GameLevel already measures the water surface. There is no NavLevel to offset.
export function fieldWaterCells(island, nav, rows) {
  const cells = new Map();
  const [west, east, south, north] = inlandBounds;
  for (const { X, Z, GameLevel } of rows) {
    const x = +X,
      z = +Z;
    assert.ok(
      [X, Z].every((v) => /^[1-9]\d*$/.test(v)) &&
        x >= west &&
        x <= east &&
        z >= south &&
        z <= north &&
        /^[1-8]$/.test(GameLevel),
      '逐格水面坐标或层高无效',
    );
    const i = idx(x, z);
    assert.ok(!cells.has(i), '逐格水面坐标重复 ' + x + ',' + z);
    assert.ok(
      island.shapes[3 * i] === 3 &&
        !island.shapes[3 * i + 1] &&
        !island.fixedAt(x, z) &&
        island.sources[i] !== heightSource.corner &&
        !nav.has(i),
      '逐格水面只能补无角点、无寻路面且未占用的内陆格 ' + x + ',' + z,
    );
    cells.set(i, +GameLevel - 1);
  }
  return cells;
}

function calibrateInland(grid, sources, inland, rows) {
  const fishing = new Set(rows.filter((r) => r.Fishing === '1').map((r) => idx(+r.X, +r.Z)));
  const nav = navigationSamples(grid, sources, fishing);
  const visits = fieldSurfaces(
    nav,
    parse(readFileSync(resolve(root, 'data/terrain-field-v2.csv')), {
      columns: true,
      skip_empty_lines: true,
    }),
  );
  const waterCells = fieldWaterCells(
    createIsland(grid, sources),
    nav,
    parse(readFileSync(resolve(root, 'data/terrain-water-v2.csv')), {
      columns: true,
      skip_empty_lines: true,
    }),
  );
  const survey = [];
  for (const i of inland) {
    const previousSource = sources[i];
    if (previousSource === heightSource.corner) continue;
    const offset = 3 * i,
      previous = grid[offset + 2],
      sample = nav.get(i);
    const region = sample?.region;
    const visit = visits.get(region?.id);
    if (waterCells.has(i)) {
      grid[offset + 1] = 3;
      grid[offset + 2] = waterCells.get(i);
      sources[i] = heightSource.cellWater;
    } else if (!region) sources[i] = heightSource.uncovered;
    else if (region.anchors || visit) {
      // Water in this snapshot is one level above the navigation surface.
      const water = region.water ?? visit.water;
      const level = sample.level + Number(water);
      assert.ok(level <= 7 && !grid[offset + 1], '推算超出层高或覆盖底图地板');
      grid[offset + 2] = level;
      if (water) grid[offset + 1] = 3;
      sources[i] = visit?.source ?? (water ? heightSource.water : heightSource.land);
    } else {
      // Indirect clues can guide a field visit, never a construction rule.
      sources[i] =
        region.landHint && !region.fishing
          ? heightSource.landHint
          : region.fishing && !region.landHint
            ? heightSource.fishingHint
            : heightSource.ambiguous;
    }
    survey.push({
      x: 321 + (i % W),
      z: 310 - Math.floor(i / W),
      previous,
      previousSource,
      source: sources[i],
      level: grid[offset + 2],
      navLevel: sample?.level,
      coverage: sample?.coverage ?? 0,
      region: region?.id,
      anchors: region?.anchors ?? 0,
    });
  }
  assert.equal(survey.length, 5342, 'V2 内陆缺角点数量异常');
  assert.equal(nav.size, 15913, 'V2 寻路校准覆盖异常');
  return survey;
}

// The calibration report and the workbench share the same provenance.
export function terrainSnapshot() {
  const csv = normalizeTerrain(readFileSync(resolve(root, 'data/岛屿层高-V2.csv'), 'utf8'));
  const csvDigest = createHash('sha256').update(csv).digest('hex');
  const rows = parse(csv, { columns: true, skip_empty_lines: true });
  const { shapes, sources, inland, ignoredRoads } = terrainFromRows(rows);
  assert.equal(ignoredRoads, 0, 'V2 未识别铺装');
  assert.equal(sources.filter((v) => v === heightSource.corner).length, 12107, 'V2 角点覆盖异常');
  assert.equal(inland.length, inlandArea, '内陆格数异常');

  // The independent 3D export remains a cross-check, never a fallback
  // for a missing region in another player's CSV.
  const raw = readFileSync(resolve(root, 'data/terrain-v2.bin'));
  assert.equal(raw.length, 22933 * 9);
  assert.equal(sources.filter(Boolean).length, raw.length / 9, 'V2 岛形格数异常');
  const seen = new Uint8Array(N);
  for (let offset = 0; offset < raw.length; offset += 9) {
    const [dx, dz, source, material, sw, se, nw, ne] = raw.subarray(offset, offset + 9);
    const x = dx + 300,
      z = dz + 100;
    assert.ok(x >= 334 && x <= 505 && z >= 133 && z <= 299, 'V2 岛形范围异常');
    const i = idx(x, z),
      floor = shapes[3 * i + 1];
    assert.ok(!seen[i] && sources[i], 'V2 地形坐标重复或不在轮廓内');
    seen[i] = 1;
    if (source === 1) assert.equal(sources[i], heightSource.corner, 'V2 角点缺失');
    else
      assert.ok(
        (source === 2 || source === 3) && sw === se && sw === nw && sw === ne,
        'V2 补面高度异常',
      );
    if (source === 1 || sources[i] !== heightSource.corner) {
      assert.equal(sources[i], source, 'V2 层高来源不符');
      assert.equal(shapes[3 * i + 2], nw, 'V2 层高与原记录不符');
    }
    assert.ok(material <= 6, 'V2 地貌异常');
    assert.equal(material === 1, floor === 1, 'V2 农田地址不一致');
    assert.equal(
      material >= 4 ? material : 0,
      floor === 7 ? 6 : floor >= 4 ? floor : 0,
      'V2 铺装地址不一致',
    );
  }
  const inlandDigest = createHash('sha256').update(interiorBytes(shapes, sources)).digest('hex');
  const survey = calibrateInland(shapes, sources, inland, rows);
  return { shapes: Buffer.from(shapes), sources, survey, csvDigest, inlandDigest };
}
