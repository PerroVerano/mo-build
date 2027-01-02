import { createIsland, fresh, heightMarker, idx, N, W } from './island.js';
import { floorFits } from './grid.js';
import {
  definitions,
  floorKind,
  itemPosition,
  heightAt,
  referenceFloor,
  referenceTerrain,
} from './construction.js';
import { inspectPlan, location, maxRise, nearShore } from './rules.js';
import { structureName } from './structures.js';

// Hexia's placement cell (col,row) lies over the four terrain cells whose
// north-west support has the same indices. Saved heights belong to those
// supports, not to the average (or maximum) of a floor's four corners.
export const hexia = { width: 169, height: 140, west: 335, north: 296 };
const { width, height, west, north } = hexia;
export function hexiaLayout(island, reference) {
  const grass = new Uint8Array(width * height),
    supports = new Uint8Array(N),
    fixed = new Uint8Array(N);
  const inland = (x, z) => reference.shapes[idx(x, z) * 3] === 3;
  function mark(mask, i) {
    mask[i] = mask[i + 1] = mask[i + W] = mask[i + W + 1] = 1;
  }
  for (let row = 0; row < height; row++)
    for (let col = 0; col < width; col++) {
      const x = west + col,
        z = north - row;
      if (!floorFits(x, z, inland)) continue;
      grass[row * width + col] = 1;
      const i = idx(x, z);
      mark(supports, i);
      if (col >= 79 && col < 99 && row >= 64 && row < 91) mark(fixed, i);
    }
  for (let i = 0; i < N; i++) {
    const { x, z } = itemPosition(i);
    if ((island.shapes[i * 3] === 3) !== !!supports[i])
      throw Error('内陆轮廓与禾夏模板不一致（' + location({ x, z }) + '）。只支持禾夏岛型。');
    if (!!island.fixedAt(x, z) !== !!fixed[i])
      throw Error(
        '固定用地与禾夏广场外框不一致（' + location({ x, z }) + '）。请先核实项目中的固定用地。',
      );
  }
  return { grass, supports, fixed };
}

// Inspect the stripped terrain as a new design. This also checks water and
// slopes inherited from the original island, which normal editing exempts.
function checkRelief(terrain, reference, fixed, note) {
  const falls = new Map();
  const errors = inspectPlan(createIsland(reference.shapes, reference.sources), terrain, false, {
    onFall({ start, end, step, flow }) {
      const dir = flow === 1 ? '东' : flow === -1 ? '西' : flow === W ? '南' : '北';
      for (let i = start; i <= end; i += step) {
        if (!falls.has(i)) falls.set(i, []);
        falls.get(i).push(dir);
      }
    },
  });
  const labels = { base: '高差缺少地基', bank: '瀑布缺少等高河岸', landing: '瀑布落点不平' };
  const risky = new Set();
  for (const issue of errors) {
    const i = idx(issue.x, issue.z);
    note(i, labels[issue.code] ?? issue.message, '载入风险');
    risky.add(i);
  }
  for (const [i, dirs] of falls)
    note(i, '瀑布向' + dirs.join('、') + '落水，方向由相邻高度还原', '瀑布');

  // A repair can expose another waterfall, change either bank or remove
  // support for the next tier. Bound the affected area conservatively without
  // running repairs on the plan or changing what will be written.
  const around = [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1];
  const wet = (i) => terrain.ground[i] === 3;
  for (const i of risky) {
    for (const delta of around) {
      const j = i + delta;
      if (risky.has(j) || fixed[j] || (!terrain.h[j] && !wet(j))) continue;
      if ((wet(i) && terrain.h[i]) || (wet(j) && terrain.h[j]))
        note(j, '相邻水岸修复可能改变这格地形', '载入风险');
      else if (terrain.h[i] && terrain.h[j] > maxRise)
        note(j, '相邻地基降低可能影响这处高台', '载入风险');
      else continue;
      risky.add(j);
    }
  }
}

function skippedObjects(plan, skip) {
  for (const item of plan.items) {
    skip(
      item,
      '物品',
      '物品「' + (definitions.get(item.id)?.name ?? '自定占地') + '」不写入纯地形',
    );
    for (const child of item.top ?? [])
      skip(
        item,
        '物品',
        '台面物品「' + (definitions.get(child.id)?.name ?? '摆件') + '」不写入，坐标为承载物锚点',
      );
  }
  for (const s of plan.structures) skip(s, '桥梁和坡道', structureName(s) + '不写入，保留下方地形');
  for (const label of plan.labels) skip(label, '标注', '标注文字仅保留在莫建项目中', false);
}

export function petitMakerPreview({ island, reference, plan, original }) {
  const { supports, fixed } = hexiaLayout(island, reference);
  const terrain = fresh();
  const counts = { fixed: 0, water: 0, mountain: 0, risky: 0 };
  const exact = [],
    approximate = [],
    skipped = [],
    notes = new Map();
  const skip = ({ x, z }, title, reason, floor = true) =>
    skipped.push({ x, z, title, reason, floor });
  function note(i, reason, cause) {
    const record = notes.get(i) ?? { reasons: new Set(), causes: new Set() };
    record.reasons.add(reason);
    record.causes.add(cause);
    notes.set(i, record);
  }
  for (let i = 0; i < N; i++) {
    const j = i * 3,
      pos = itemPosition(i);
    const inherited = original && !plan.h[i];
    const material = original ? referenceTerrain(plan, island.shapes, i) : 0;
    const level = heightAt(plan, island.shapes, original, i);
    const water = plan.ground[i] === 3 || material === 3;
    if (plan.h[i] > 8 || level > 7) throw Error(location(pos) + ' 的层高超出第 1–8 层。');
    const floor = floorKind(plan, i);
    if (floor === 1)
      skip(
        pos,
        '铺装',
        plan.coveredRoad[i] ? '水下路面不写入，保留水面' : '路面及其修边不写入纯地形',
      );
    else if (original && referenceFloor(plan, island.shapes, i))
      skip(pos, '铺装', '底图的路面或农田不写入纯地形');
    if (floor === 10) skip(pos, '桥坡预留', '桥坡预留标记不写入纯地形');
    else if (floor > 1) skip(pos, '分区', '分区是用地提示，不写入地形');
    if (plan.stamp[i]) skip(pos, '印花', '地板印花不写入纯地形');
    const designed = plan.h[i] || plan.ground[i] === 3 || plan.ridge[i] || plan.notch[i];
    if (!supports[i] || nearShore(island.shapes, i)) {
      if (designed || (supports[i] && (level || water)))
        skip(pos, '海岸', '海岸保护范围内的山水不写入，保留禾夏海岸', false);
      continue;
    }
    if (fixed[i]) {
      // Even an island started flat in PetitMaker has this fixed base.
      terrain.h[i] = 1;
      counts.fixed++;
      if (designed || island.shapes[j + 2] !== 1 || water)
        skip(pos, '固定用地', '广场与友邻中心使用禾夏固定的第 2 层地基', false);
      continue;
    }
    terrain.h[i] = level;
    if (water) {
      terrain.ground[i] = 3;
      counts.water++;
    } else if (level) counts.mountain++;
    if (inherited) {
      const source = island.sources?.[i];
      if (!source || heightMarker(source) === 2)
        note(i, '底图高度待核，沿用当前显示值', '待核高度');
      else if (heightMarker(source)) note(i, '底图层高由推算得出', '推算高度');
      if (material === 3 && plan.ground[i] !== 3) note(i, '底图疑似水面，按水域写入', '底图水面');
    }
    if (plan.ridge[i] || plan.notch[i]) note(i, '山角修边按直角写入', '山角修边');
    if (plan.ground[i] === 3 && plan.cut[i]) note(i, '岸角按直角写入', '岸角修边');
  }
  skippedObjects(plan, skip);
  checkRelief(terrain, reference, fixed, note);
  for (let i = 0; i < N; i++) {
    if (!supports[i] || fixed[i] || nearShore(island.shapes, i)) continue;
    const pos = itemPosition(i),
      record = notes.get(i);
    if (!record) {
      exact.push(pos);
      continue;
    }
    const risky = record.causes.has('载入风险');
    if (risky) counts.risky++;
    approximate.push({
      ...pos,
      risky,
      causes: record.causes,
      reason: [...record.reasons].join('。'),
    });
  }
  approximate.sort((a, b) => Number(b.risky) - Number(a.risky));
  counts.exact = exact.length;
  counts.approximate = approximate.length;
  counts.skipped = skipped.length;
  return { terrain, counts, exact, approximate, skipped };
}

export function petitMakerFile({ terrain }, savedAt = new Date().toISOString()) {
  const runs = [];
  for (let n = 0; n < width * height; n++) {
    const i = idx(west + (n % width), north - Math.floor(n / width));
    const h = terrain.h[i];
    const token = terrain.ground[i] === 3 ? 't2:' + h : h ? 't1:' + h : '_';
    const last = runs.at(-1);
    if (last?.token === token) last.length++;
    else runs.push({ token, length: 1 });
  }
  const cells = runs
    .map(({ token, length }) => (length === 1 ? token : length + '*' + token))
    .join(',');
  return {
    format: 'petitmaker.map',
    version: 3,
    templateId: 'hexia',
    cells,
    objects: [],
    metadata: { savedAt },
  };
}
