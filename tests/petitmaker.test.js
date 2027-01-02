import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { terrainSnapshot } from '../scripts/terrain.js';
import { compareTerrain } from '../src/core/builder/compare.js';
import { createIsland, fresh, heightSource, idx, N } from '../src/core/island.js';
import { hexia, hexiaLayout, petitMakerPreview, petitMakerFile } from '../src/core/petitmaker.js';

const reference = terrainSnapshot();
function sample() {
  const island = createIsland(Uint8Array.from(reference.shapes), reference.sources.slice());
  return { island, plan: fresh(), reference, original: false };
}
const sum = (values) => values.reduce((a, b) => a + b, 0);
const index = (x, z) => (296 - z) * 169 + x - 335;

// Independent wire reader. The 23,660-byte mask digest is from the
// published Hexia zones (2 => 1, otherwise 0), not from MoBuild's V2.
test('禾夏地板逐格吻合，展开四角后完整覆盖 V2 内陆与广场外框', () => {
  const { island } = sample();
  const { grass, supports, fixed } = hexiaLayout(island, reference);
  assert.deepEqual([hexia.width, hexia.height, hexia.west, hexia.north], [169, 140, 335, 296]);
  assert.equal(grass.length, 23660);
  assert.equal(sum(grass), 16340);
  assert.equal(
    createHash('sha256').update(grass).digest('hex'),
    '6100a0f30c7e7cbc560c966d72f693d83ff3f6e33836757e441446a5727b824b',
  );
  assert.equal(sum(supports), 16625);
  assert.equal(sum(fixed), 21 * 28);
  let floors = 0;
  for (let i = 0; i < N; i++) assert.equal(supports[i], Number(reference.shapes[3 * i] === 3));
  for (let row = 0; row < 140; row++)
    for (let col = 0; col < 169; col++) {
      const x = 335 + col,
        z = 296 - row;
      const plaza = col >= 79 && col <= 99 && row >= 64 && row <= 91;
      assert.equal(fixed[idx(x, z)], Number(plaza));
      if (col >= 79 && col < 99 && row >= 64 && row < 91) {
        floors++;
        assert.equal(grass[row * 169 + col], 1);
      }
    }
  assert.equal(floors, 20 * 27);
});

test('相同面积但轮廓错一格、校准后用地跨出禾夏广场时拒绝套用模板', () => {
  const a = sample();
  a.island.shapes[3 * idx(400, 230)] = 2;
  a.island.shapes[3 * idx(337, 295)] = 3;
  assert.throws(() => petitMakerPreview(a), /内陆.*禾夏|禾夏.*内陆/);
  const b = sample();
  b.island.lots[0][0]++;
  assert.throws(() => petitMakerPreview(b), /固定用地|广场/);
});

function unpack(file) {
  const cells = [];
  for (const run of file.cells.split(',')) {
    const [, count = '1', token] = /^(?:([1-9]\d*)\*)?(_|t1:[1-7]|t2:[0-7])$/.exec(run);
    assert.ok(count !== '1' || !run.includes('*'));
    assert.notEqual(cells.at(-1), token, '连续的相同格应合并');
    for (let i = 0; i < +count; i++) cells.push(token);
  }
  assert.equal(cells.length, 23660);
  return (x, z) => cells[index(x, z)];
}
test('空白岛按行写入内建 hexia，广场 588 格为第 2 层，其余全部平地', () => {
  const input = sample();
  const preview = petitMakerPreview(input);
  const time = '2027-01-02T05:00:00.000Z';
  const file = petitMakerFile(preview, time);
  assert.deepEqual(file, {
    format: 'petitmaker.map',
    version: 3,
    templateId: 'hexia',
    cells: file.cells,
    objects: [],
    metadata: { savedAt: time },
  });
  const read = unpack(file);
  for (let z = 296; z > 156; z--)
    for (let x = 335; x < 504; x++)
      assert.equal(read(x, z), input.island.fixedAt(x, z) ? 't1:1' : '_');
  assert.equal(preview.counts.fixed, 588);
  assert.equal(preview.counts.exact, 15469);
  assert.equal(preview.counts.approximate + preview.counts.skipped, 0);
});

test('干地和水面逐层对应 0–7，横纵相邻的地形格不会偏移或平均', () => {
  const input = sample();
  for (let h = 0; h <= 7; h++) {
    input.plan.h[idx(380 + h, 245)] = input.plan.h[idx(380 + h, 244)] = h || 8;
    input.plan.ground[idx(380 + h, 244)] = 3;
  }
  const read = unpack(petitMakerFile(petitMakerPreview(input)));
  for (let h = 0; h <= 7; h++) {
    assert.equal(read(380 + h, 245), h ? 't1:' + h : '_');
    assert.equal(read(380 + h, 244), 't2:' + h);
    assert.equal(read(380 + h, 246), '_');
    assert.equal(read(380 + h, 243), '_');
  }
});

test('开启原地形后保留山水和推算信息，显式削平及指定水域覆盖原底图', () => {
  const input = sample();
  const i = idx(390, 244);
  input.island.shapes.set([3, 3, 2, 3, 3, 3, 3, 0, 4, 3, 0, 1], 3 * i);
  input.island.sources.set([1, 1, 1, 4], i);
  input.plan.h[i + 1] = 8;
  input.plan.ground[i + 2] = 3;
  const flat = unpack(petitMakerFile(petitMakerPreview(input)));
  assert.deepEqual(
    [0, 1, 2, 3].map((x) => flat(390 + x, 244)),
    ['_', '_', 't2:0', '_'],
  );
  input.original = true;
  const preview = petitMakerPreview(input);
  const read = unpack(petitMakerFile(preview));
  assert.deepEqual(
    [0, 1, 2, 3].map((x) => read(390 + x, 244)),
    ['t2:2', '_', 't2:4', 't1:1'],
  );
  assert.ok(
    preview.approximate.some((c) => c.x === 393 && c.z === 244 && c.reason.includes('推算')),
  );
  assert.ok(
    !preview.approximate.some((c) => c.x === 391 && c.z === 244 && c.reason.includes('底图')),
  );
});

test('有地基的高地水与双向瀑布保留高度和落点，预览列出瀑布两面', () => {
  const input = sample();
  for (let x = 388; x <= 392; x++) {
    input.plan.h[idx(x, 244)] = 2;
    if (x > 388 && x < 392) input.plan.ground[idx(x, 244)] = 3;
  }
  for (let x = 396; x <= 398; x++) for (let z = 243; z <= 245; z++) input.plan.h[idx(x, z)] = 1;
  input.plan.ground[idx(397, 244)] = 3;
  const preview = petitMakerPreview(input),
    read = unpack(petitMakerFile(preview));
  assert.equal(read(388, 244), 't1:2');
  assert.equal(read(390, 244), 't2:2');
  assert.equal(read(390, 243), '_');
  assert.equal(read(390, 245), '_');
  assert.equal(read(397, 244), 't2:1');
  assert.equal(preview.counts.risky, 0);
  assert.equal(preview.counts.water, 4);
  assert.equal(preview.counts.approximate, 3);
  assert.match(preview.approximate.find((c) => c.x === 390).reason, /瀑布.*(两|双|北.*南|南.*北)/);
  assert.equal(preview.counts.approximate + preview.counts.exact, 15469);
});

test('未支撑的高山和高地水标为载入风险，文件保留原始高度，不自动削低或补岸', () => {
  const input = sample();
  input.plan.h[idx(390, 244)] = 7;
  input.plan.h[idx(395, 244)] = 2;
  input.plan.ground[idx(395, 244)] = 3;
  const preview = petitMakerPreview(input),
    read = unpack(petitMakerFile(preview));
  assert.equal(read(390, 244), 't1:7');
  assert.equal(read(395, 244), 't2:2');
  assert.equal(read(394, 244), '_');
  assert.equal(read(391, 244), '_');
  assert.equal(preview.approximate.filter((c) => c.x === 390 && c.z === 244).length, 1);
  assert.match(preview.approximate.find((c) => c.x === 390 && c.z === 244).reason, /地基/);
  assert.match(preview.approximate.find((c) => c.x === 395 && c.z === 244).reason, /河岸/);
  assert.ok(preview.counts.risky >= 2);
  assert.ok(preview.approximate.filter((c) => c.risky).every((c) => c.reason.length));
});

test('斜岸与山角只保留地形，沿海施工和铺装、家具、设施、标注及分区逐项列明', () => {
  const input = sample(),
    { plan } = input;
  const i = idx(390, 244);
  plan.ground[i] = 3;
  plan.cut[i] = 2;
  plan.coveredRoad[i] = 2;
  plan.h[i + 1] = 1;
  plan.ridge[i + 1] = 5;
  plan.notch[i + 1] = 1;
  plan.ground[i + 2] = 7;
  plan.ground[i + 3] = 1;
  plan.stamp[i + 3] = 2;
  plan.items.push({ id: 'tree', x: 396.5, z: 244, w: 1, d: 1, turn: 0 });
  plan.structures.push({ kind: 'bridge', style: 'wood', x: 400, z: 244, w: 1, d: 3, turn: 0 });
  plan.labels.push({ x: 399, z: 244, t: '仅自己可见' });
  plan.instances.push({ name: '不外传组件', author: '私有作者', source: '本地路径' });
  plan.h[idx(335, 296)] = 1;
  plan.ground[idx(414, 232)] = 3;
  const before = structuredClone(plan);
  const preview = petitMakerPreview(input);
  const result = petitMakerFile(preview),
    read = unpack(result);
  assert.equal(read(390, 244), 't2:0');
  assert.equal(read(391, 244), 't1:1');
  assert.equal(read(335, 296), '_');
  assert.equal(read(414, 232), 't1:1');
  assert.equal(preview.counts.approximate, 2);
  assert.ok(preview.approximate.every((c) => /修边|切角|山角|岸角/.test(c.reason)));
  for (const [x, pattern] of [
    [335, /海岸|沿海/],
    [414, /广场/],
    [390, /路面/],
    [392, /分区|用地/],
    [393, /印花/],
    [396.5, /物品|树/],
    [400, /桥/],
    [399, /标注/],
  ]) {
    assert.ok(
      preview.skipped.some((c) => c.x === x && pattern.test(c.reason)),
      String(x),
    );
  }
  assert.deepEqual(plan, before);
  assert.doesNotMatch(
    JSON.stringify(result),
    /私有作者|不外传组件|本地路径|仅自己可见|tree|bridge/,
  );
  assert.equal(preview.counts.skipped, preview.skipped.length);
  plan.h.fill(0);
  assert.equal(unpack(petitMakerFile(preview))(391, 244), 't1:1', '待确认的副本不能随项目变化');
});

test('越界层高拒绝导出，不能用取余把第 9 层静默变成第 2 层', () => {
  const input = sample();
  input.plan.h[idx(390, 244)] = 9;
  assert.throws(() => petitMakerPreview(input), /层高.*390.*244|390.*244.*层高/);
});

test('瀑布下游高度不一时两岸和整排落点都要提示，载入修复可能影响原先平齐的格子', () => {
  const input = sample();
  const { plan } = input;
  for (let x = 388; x <= 392; x++) {
    plan.h[idx(x, 244)] = 2;
    if (x > 388 && x < 392) plan.ground[idx(x, 244)] = 3;
    if (x !== 390) plan.h[idx(x, 243)] = 1;
  }
  const result = petitMakerPreview(input);
  for (const [x, z] of [
    [389, 243],
    [391, 243],
    [392, 244],
    [390, 244],
  ]) {
    const cell = result.approximate.find((c) => c.x === x && c.z === z);
    assert.ok(cell?.risky && cell.reason, x + '/' + z);
  }
  assert.equal(result.terrain.h[idx(389, 243)], 1);
  assert.ok(!result.approximate.some((c) => c.z === 242), '不向空白平地扩散');
});

test('缺岸水池和缺地基高台的修复会逐圈向内传递，风险只延伸到有关区域', () => {
  const input = sample();
  for (let z = 241; z <= 249; z++)
    for (let x = 387; x <= 396; x++) {
      const i = idx(x, z);
      input.plan.h[i] = 2;
      input.plan.ground[i] = 3;
      input.plan.h[idx(x - 17, z)] = 7;
    }
  input.plan.h[idx(400, 244)] = 3;
  const result = petitMakerPreview(input);
  const risk = (x, z) => result.approximate.some((c) => c.risky && c.x === x && c.z === z);
  assert.ok(risk(392, 244), '缺岸修复可波及湖心');
  assert.ok(risk(371, 243), '高台外圈降低可波及里层');
  assert.ok(!risk(400, 244));
  assert.equal(result.terrain.h[idx(371, 243)], 7);
  assert.equal(result.terrain.ground[idx(392, 244)], 3);
});

test('底图路面使用四角支撑，手绘层高覆盖任一角后不再重复计入，标注落在地形格', () => {
  const input = sample();
  input.original = true;
  const i = idx(390, 244);
  input.island.shapes[3 * i + 1] = 4;
  input.plan.labels.push({ x: 390, z: 244, t: '标注' });
  const details = () =>
    petitMakerPreview(input).skipped.filter((row) => row.x === 390 && row.z === 244);
  assert.deepEqual(
    details().map((row) => [row.title, row.floor]),
    [
      ['铺装', true],
      ['标注', false],
    ],
  );
  input.plan.h[idx(391, 243)] = 8;
  assert.deepEqual(
    details().map((row) => row.title),
    ['标注'],
  );
});

test('同一蓝图用于核对和导出，五类差异的坐标、水陆和目标层高一致，显式平地仍是目标', () => {
  const input = sample();
  const { island, plan } = input;
  const a = idx(402, 217);
  plan.h.set([2, 2, 3, 3, 8], a);
  plan.ground.set([0, 0, 3, 3, 0], a);
  const actual = sample().island;
  const water = [false, false, false, true, true];
  for (const [n, h] of [0, 3, 1, 0, 1].entries()) {
    actual.shapes.set([3, water[n] ? 3 : 0, h], 3 * (a + n));
    actual.sources[a + n] = heightSource.corner;
  }
  const read = unpack(petitMakerFile(petitMakerPreview(input)));
  const result = compareTerrain(
    { island, plan, ref: false, box: { x: 402, z: 217, w: 5, d: 5 } },
    actual,
  );
  assert.deepEqual(
    result.cells.map((c) => [c.x, c.z, c.kind, read(c.x, c.z)]),
    [
      [402, 217, 'low', 't1:2'],
      [403, 217, 'high', 't1:2'],
      [404, 217, 'missingWater', 't2:3'],
      [405, 217, 'waterLevel', 't2:3'],
      [406, 217, 'extraWater', '_'],
    ],
  );
  const excluded = 407;
  assert.equal(read(excluded, 217), '_');
  assert.equal(
    result.cells.some((c) => c.x === excluded),
    false,
    '未规划的平地在地图文件中为平地，但不计入核对目标',
  );
});
