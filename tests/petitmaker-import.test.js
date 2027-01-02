import test from 'node:test';
import assert from 'node:assert/strict';
import { terrainSnapshot } from '../scripts/terrain.js';
import { createIsland, idx, W, fresh } from '../src/core/island.js';
import { createProject, writeProject, readProject, planWithout } from '../src/core/project.js';
import { hexiaLayout, petitMakerPreview, petitMakerFile } from '../src/core/petitmaker.js';
import { parsePetitMap, previewPetitImport, preparePetitBoard } from '../src/core/petit-import.js';
import { checkNewPart } from '../src/core/part-capture.js';
import { appendStep, toggleLock, addLayer } from '../src/core/layers.js';
import { capturePart, placePart } from '../src/core/components.js';
import { nearShore } from '../src/core/rules.js';
import { itemPosition } from '../src/core/construction.js';

const reference = terrainSnapshot();
const i = idx(390, 244);
const pos = { x: 390, z: 244, w: 1, d: 1 };
const n = (296 - 244) * 169 + 390 - 335;
const wire = (token = 't1:2', over = {}) =>
  JSON.stringify({
    format: 'petitmaker.map',
    templateId: 'hexia',
    version: 3,
    cells: n + '*_,' + token + ',' + (23659 - n) + '*_',
    objects: [],
    ...over,
  });
function context() {
  const island = createIsland(reference.shapes.slice(), reference.sources.slice());
  const project = createProject(island, '导入测试', 'blank');
  return { reference, island, project, board: project.boards[0], original: false };
}
const read = (token, options) => parsePetitMap(wire(token, options), '设计.json');
test('模板、版本、长度、展开上限、对象范围、朝向和切角先校验。超高格报出实际 X/Z', () => {
  assert.throws(() => parsePetitMap('{"broken":'), /JSON/);
  for (const [over, re] of [
    [{ version: 2 }, /版本/],
    [{ format: 'petitmaker.planet' }, /格式|地图/],
    [{ templateId: 'custom-invalid' }, /禾夏/],
    [{ template: { id: 'hexia', width: 168, height: 140 } }, /尺寸/],
    [{ width: 140, height: 169 }, /尺寸/],
    [{ cells: '23659*_' }, /23660|23,660/],
    [{ cells: '999999999999999999999999999*_' }, /连续|超出/],
    [{ cells: '0*_,23660*_' }, /连续/],
    [{ cells: '23659*_,foo' }, /编码|地形/],
    [{ cells: '1*t1:-1,23659*_' }, /层高|高度|编码/],
    [{ objects: {} }, /物品/],
    [{ template: { id: 'hexia', width: 169, height: 140, zones: '23661*2' } }, /格数|连续|超出/],
  ])
    assert.throws(() => read(undefined, over), re);
  for (const token of ['t1:8', 't2:9', 't1:1:SSSS:P:B8'])
    assert.throws(() => read(token), /390.*244.*高度|390.*244.*层高/);
  for (const token of [
    't1:2:QFFS',
    't1:2+t2:0',
    't0:6',
    't2:0:SSSS:B1',
    't1:2:SSSS::P',
    't1:1+r1+r2',
    '_+cSSSS+cSFSS',
  ])
    assert.throws(() => read(token));
  const o = { id: 'p', catalogId: 'path-ink', x: 55.5, y: 52, elevation: 0, rotation: 90 };
  for (const patch of [
    { x: 169 },
    { y: -1 },
    { x: 1.25 },
    { x: { toString: 0 } },
    { rotation: 1 },
    { elevation: 9 },
    { corners: 'NNN' },
    { spanLength: 200 },
  ]) {
    assert.throws(() => read('_', { objects: [{ ...o, ...patch }] }), /物品|坐标|朝向|切角|高度/);
  }
  assert.equal(context().board.plan.h[i], 0);
});
test('禾夏另存和 BetterPP 的无 format 文件只按已确认的模板读取，未知路面与物品逐类提示', () => {
  const ctx = context();
  const { grass } = hexiaLayout(ctx.island, reference);
  const template = {
    id: 'hexia',
    width: 169,
    height: 140,
    zones: Array.from(grass, (v) => (v ? 2 : 0)).join(','),
    landmarks: [],
  };
  const objects = [
    { id: 'r1', catalogId: 'path-unknown-road', x: 55, y: 52, rotation: 90, corners: 'FFSS' },
    { id: 'a', catalogId: '未知物件', x: 55.5, y: 52, rotation: 0, elevation: 2 },
  ];
  const data = read('t1:2:SSFS', {
    format: undefined,
    template,
    objects,
    notes: { title: '试验池' },
  });
  const p = previewPetitImport(ctx, data);
  assert.equal(p.plan.h[i], 2);
  assert.equal(p.plan.ground[i], 0);
  assert.equal(p.plan.ridge[i], 0);
  assert.deepEqual(p.plan.items, []);
  assert.deepEqual(
    [...new Set(p.skipped.map((s) => s.kind))].sort(),
    ['切角', '朝向', '物品', '路面'].sort(),
  );
  assert.match(JSON.stringify(p.skipped), /path-unknown-road/);
  template.zones = '23660*2';
  assert.throws(() => previewPetitImport(ctx, read('t1:2', { template })), /轮廓|模板/);
  for (const code of ['t1:2::P:B1', 't1:2:P', 't1:2:SSSF:P:B1']) {
    const patch = previewPetitImport(ctx, read(code));
    assert.equal(patch.plan.h[i], 0);
    assert.match(JSON.stringify(patch.skipped), /补角/);
  }
  const plus = previewPetitImport(ctx, read('t1:1+r77+cSSFS'));
  assert.equal(plus.plan.h[i], 1);
  assert.equal(plus.plan.paving[i], 0);
});
test('整张设计或范围内的平地显式削平。仅处理所选地形，水下路面、修边和分区可恢复', () => {
  const ctx = context(),
    before = ctx.board.plan;
  for (const d of [0, 1, W, W + 1]) before.h[i + d] = 3;
  before.ground[i] = 1;
  before.cut[i] = 3;
  before.paving[i] = 2;
  before.under[i] = 2;
  const water = read('t2:0');
  const snapshot = writeProject(ctx.project);
  const scoped = previewPetitImport(ctx, water, pos);
  assert.equal(scoped.changes.length, 1);
  assert.equal(scoped.plan.h[i + 1], 3);
  assert.equal(scoped.plan.ground[i], 3);
  assert.equal(scoped.plan.coveredRoad[i], 4);
  assert.equal(scoped.plan.paving[i], 2);
  assert.equal(scoped.plan.under[i], 2);
  assert.ok(scoped.conflicts.length, '选区外未整平的地板支撑仍须检查');
  const ready = preparePetitBoard(ctx, water);
  assert.equal(ready.plan.h[i + 1], 8);
  assert.equal(ready.plan.ground[i], 3);
  assert.equal(ready.stack.steps.at(-1).kind, 'terrainImport');
  assert.equal(writeProject(ctx.project), snapshot);
  const after = previewPetitImport({ ...ctx, board: ready }, read('_'));
  assert.deepEqual(
    [after.plan.ground[i], after.plan.paving[i], after.plan.cut[i], after.plan.under[i]],
    [1, 2, 3, 2],
  );
  assert.throws(() => previewPetitImport(ctx, water, { ...pos, x: 334 }), /范围/);
});
test('截取跨组件选区、活动层锁、旧层锁、孤立高台和跨界地板都阻止提交，失败原项目不变', () => {
  const ctx = context(),
    { board, island } = ctx;
  const data = read();
  const sample = fresh();
  sample.h[i] = 1;
  const part = capturePart(sample, { ...pos, w: 3, d: 3 }, '保留原件');
  board.plan = placePart(island, board.plan, part, pos).plan;
  const before = writeProject(ctx.project);
  assert.throws(() => preparePetitBoard(ctx, data, { ...pos, x: 389, w: 2 }), /组件/);
  assert.equal(writeProject(ctx.project), before);
  board.plan = fresh();
  board.stack = toggleLock(board.stack, 1);
  assert.throws(() => preparePetitBoard(ctx, data), /锁定/);
  board.plan.h[i] = 1;
  board.stack = addLayer(
    toggleLock(appendStep(toggleLock(board.stack, 1), fresh(), board.plan, 'mountain', '原山'), 1),
    '上层',
  );
  assert.throws(() => preparePetitBoard(ctx, data), /锁定/);
  const blank = context();
  assert.throws(() => preparePetitBoard(blank, read('t1:7')), /地基/);
  blank.board.plan.ground[i - W - 1] = 1;
  blank.board.plan.paving[i - W - 1] = 1;
  assert.throws(() => preparePetitBoard(blank, data, pos), /地板格/);
});

test('来源只保留有效署名，撤销、拆出、另存重开和跨蓝图编辑互不影响', () => {
  const ctx = context();
  const data = read('t1:3', {
    notes: { title: '河湾' },
    metadata: { author: '阿禾', sourceUrl: 'https://example.org/isle' },
  });
  const board = preparePetitBoard(ctx, data);
  const step = board.stack.steps.at(-1);
  assert.deepEqual(step.origin, {
    name: '河湾',
    author: '阿禾',
    sourceUrl: 'https://example.org/isle',
  });
  const title = checkNewPart(board, { ...pos, w: 2, d: 2 }, () => false);
  assert.deepEqual(title, step.origin);
  assert.equal(
    checkNewPart(board, { ...pos, x: 393, w: 2, d: 2 }, () => false),
    undefined,
  );
  const removed = planWithout(ctx.island, board, new Set([step.id]), false);
  assert.deepEqual(removed, ctx.board.plan);
  assert.equal(board.plan.h[i], 3);
  ctx.project.boards.push(board);
  const reopened = readProject(writeProject(ctx.project), reference.shapes);
  assert.deepEqual(reopened.boards[1].stack.steps.at(-1).origin, step.origin);
  assert.equal(reopened.author, undefined);
  reopened.boards[1].plan.h[i] = 2;
  assert.equal(reopened.boards[0].plan.h[i], 0);
  assert.equal(board.plan.h[i], 3);
  const unsafe = read('t1:2', {
    author: '河',
    sourceUrl: 'https://secret:not-allowed@example.org',
  });
  assert.deepEqual(unsafe.origin, { name: '设计', author: '河' });
  assert.ok(unsafe.skipped.some((s) => s.kind === '来源'));
  const bad = JSON.parse(writeProject(ctx.project));
  bad.boards[1].stack.steps.at(-1).origin.sourceUrl = 'javascript:alert(1)';
  assert.throws(() => readProject(JSON.stringify(bad), reference.shapes), /来源/);
});
test('禾夏固定区和临海格不改，原始水陆可在选择范围内显式盖掉。防止误写其他模板', () => {
  const ctx = context(),
    { island } = ctx;
  const { fixed, supports } = hexiaLayout(island, reference);
  const imported = read();
  const lot = fixed.indexOf(1),
    shore = supports.findIndex((v, j) => v && nearShore(island.shapes, j));
  imported.terrain.h[lot] = 3;
  imported.terrain.h[shore] = 3;
  const out = previewPetitImport(ctx, imported);
  assert.equal(out.plan.h[lot], 0);
  assert.equal(out.plan.h[shore], 0);
  assert.ok(out.skipped.some((s) => s.kind === '固定用地'));
  assert.ok(out.skipped.some((s) => s.kind === '海岸'));
  const j = supports.findIndex(
    (v, k) => v && !fixed[k] && !nearShore(island.shapes, k) && island.shapes[3 * k + 1] === 3,
  );
  const flat = previewPetitImport({ ...ctx, original: true }, read('_'), {
    ...itemPosition(j),
    w: 1,
    d: 1,
  });
  assert.equal(flat.plan.h[j], 8);
  assert.equal(flat.changes.length, 1);
  island.lots = [];
  assert.throws(() => previewPetitImport(ctx, imported), /固定用地/);
});
test('山体与高地水经莫建导出后重新生成蓝图，23660 格按行写回完全一致', () => {
  const ctx = context();
  const plan = fresh();
  for (const d of [0, -1, 1, W, -W, -1 + W, 1 + W, 1 - W, -1 - W]) plan.h[i + d] = 2;
  plan.ground[i] = 3;
  const wire = petitMakerFile(petitMakerPreview({ ...ctx, plan }));
  const board = preparePetitBoard(ctx, parsePetitMap(JSON.stringify(wire)));
  assert.equal(petitMakerFile(petitMakerPreview({ ...ctx, plan: board.plan })).cells, wire.cells);
  assert.equal(board.plan.h[i], 2);
  assert.equal(board.plan.ground[i], 3);
  assert.equal(board.plan.h.filter(Boolean).length, 9);
});
