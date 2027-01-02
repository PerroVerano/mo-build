import { testItems } from './fixtures/items.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { newStack } from '../src/core/layers.js';
import test from 'node:test';
import { terrainFile } from './fixtures/terrain.js';
import { importTerrain } from '../src/core/terrain.js';
import { fresh, idx } from '../src/core/island.js';
import { createAgent } from '../src/core/agent.js';
import { circleAt, visitCircle } from '../src/core/circle.js';
import { readMap, createProject, readProject, writeProject } from '../src/core/project.js';
import { builtins } from '../src/core/library.js';
import { placePart } from '../src/core/components.js';
import { town } from '../src/core/town.js';
import { page, kit } from '../scripts/paths.js';

const html = fs.readFileSync(page, 'utf8');
const island = readMap(html);
const api = createAgent(island),
  sample = () => town(island),
  adjust = (value) => (island.lots = value);
const file = path.join(kit, '示例-西北水庭.json');
const demo = JSON.parse(fs.readFileSync(file, 'utf8'));
const state = { page: 'main', plan: fresh(), ref: false };
const local = [361, 237, 44, 36],
  ctx = (scope = local) => api.context(state, scope),
  check = (ops, scope = local) => api.check(state, { ...ctx(scope).reply, ops }, scope);
test('导入方案时区分空输入、无效 JSON、原任务文件和不支持的格式', () => {
  assert.throws(() => api.parse('  \n '), /请选择方案文件/);
  assert.throws(() => api.parse('{'), /引号和逗号/);
  assert.throws(() => api.check(state, ctx()), /导出的任务文件.*AI 返回的方案/);
  assert.throws(() => api.check(state, null), /无法识别方案格式/);
  assert.throws(() => api.check(state, { ...ctx().reply, extra: 1 }), /未知字段 extra/);
});
test('Agent 正方形 ellipse 与实心圆按相同格心落笔，越出选区时不留半个圆', () => {
  for (const diameter of [1, 2, 5, 13, 22, 32]) {
    const disk = circleAt({ x: 382, z: 254 }, { diameter, width: 0 });
    const expected = fresh();
    visitCircle(disk, (x, z, length) => expected.ground.fill(3, idx(x, z), idx(x, z) + length));
    const ellipse = [disk.left, disk.top - diameter + 1, diameter, diameter];
    const operation = { ellipse, ground: 'water' };
    assert.deepEqual(check([operation]).plan.ground, expected.ground);
    if (diameter > 1) {
      const smaller = ellipse.slice();
      smaller[2]--;
      assert.throws(() => check([operation], smaller), /超出任务范围/);
      assert.equal(state.plan.ground.some(Boolean), false);
    }
  }
});
test('提案范围、原子校验、底稿冲突与固定用地', () => {
  assert.equal(ctx('inland').state.editableCount, 16037);
  assert.equal(ctx('island').state.editableCount, 22345);
  assert.equal(ctx().state.editableCount, 1584);
  assert.throws(() => ctx([414, 205, 21, 28]), /没有/);
  assert.throws(
    () =>
      check([
        {
          path: [
            [361, 240],
            [404, 240],
          ],
          width: 2,
          ground: 'road',
        },
      ]),
    /405/,
  );
  assert.throws(
    () =>
      check(
        [
          { rect: [361, 240, 2, 2], height: 2 },
          { label: [434, 205], text: 'test' },
        ],
        'island',
      ),
    /第 2 项.*固定/,
  );
  assert.equal(state.plan.h[idx(361, 240)], 0);
  assert.throws(() => check([{ rect: [334, 133, 1, 1], ground: 'water' }], 'island'), /海域/);
  assert.throws(() => check([{ rect: [361, 237, 1, 1], ground: 'cottage' }]), /ground/);
  assert.throws(() => check([{ rect: [361, 237, 1, 1], height: 8 }]), /层高/);
  assert.throws(() => check([{ fill: true, unknown: 1, height: 0 }]), /未知字段/);
  assert.throws(
    () =>
      check([
        { fill: true, height: 0 },
        { label: [362, 238], text: 'z'.repeat(25) },
      ]),
    /标注/,
  );
  const mass = check([{ fill: true, height: 0, ground: 'forest' }], 'island');
  assert.equal(mass.stats.cells, 22345);
  assert.equal(mass.plan.h[idx(423, 218)], 0);
  assert.equal(mass.plan.h[idx(375, 251)], 8);
  assert.equal(mass.plan.h[idx(334, 133)], 0);

  assert.equal(api.check(state, demo, local).stats.cells, 1304);
  assert.throws(() => api.check(state, demo, 'island'), /范围/);
  assert.throws(() => api.check({ ...state, page: 'town' }, demo), /目标蓝图/);
  assert.throws(() => api.check({ ...state, ref: true }, demo), /蓝图与导出任务时不一致/);
  state.plan.labels.push({ x: 357, z: 240, t: '街口' });
  assert.throws(() => api.check(state, demo), /蓝图与导出任务时不一致/);
  state.plan.labels = [];
  state.plan.h[idx(357, 240)] = 1;
  assert.throws(() => api.check(state, demo), /蓝图与导出任务时不一致/);
  state.plan.h[idx(357, 240)] = 0;
  state.plan.h[idx(355, 240)] = 3;
  const patch = api.check(state, demo);
  assert.equal(patch.plan.h[idx(355, 240)], 3);
  state.plan = fresh();
  adjust([
    [414, 205, 21, 21],
    [414, 225, 21, 9],
  ]);
  assert.throws(() => api.check(state, demo), /蓝图与导出任务时不一致/);
  adjust([
    [414, 205, 21, 21],
    [414, 225, 21, 8],
  ]);
});
test('CLI 生成任务、校验、另存、重开、隔离不同蓝图与拒绝覆盖', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'island-agent-')),
    out = path.join(tmp, 'proposal.mobuild');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  function run(ok, ...args) {
    const r = spawnSync(process.execPath, [path.join(kit, 'island.cjs'), ...args], {
      encoding: 'utf8',
    });
    assert.equal(r.status, ok ? 0 : 1, r.stderr);
    return JSON.parse(ok ? r.stdout : r.stderr);
  }
  assert.deepEqual(run(true, 'task', '--scope', local.join(',')), ctx());
  assert.match(run(false, 'task', '--board', 'missing').error, /蓝图/);
  const stats = run(true, 'check', file);
  assert.equal(stats.cells, 1304);
  assert.equal(stats.reviewCount, 13);
  assert.equal(stats.structures, 12);
  assert.equal(stats.review.filter((v) => v.code === 'crossing').length, 12);
  assert.match(stats.review.find((v) => v.code === 'load').message, /件未计/);
  const unsafe = path.join(tmp, 'unsafe.json');
  fs.writeFileSync(
    unsafe,
    JSON.stringify({ ...ctx().reply, ops: [{ rect: [383, 250, 1, 1], height: 4 }] }),
  );
  assert.match(run(false, 'check', unsafe).error, /383.*250.*地基/);
  assert.match(run(false, 'apply', unsafe, '--out', out).error, /地基/);
  assert.equal(fs.existsSync(out), false);
  assert.match(run(false, 'check', file, '--scope', 'inland').error, /范围/);
  run(true, 'apply', file, '--scope', local.join(','), '--out', out);
  assert.match(run(false, 'apply', file, '--out', out).error, /EEXIST/);
  assert.match(run(false, 'check', file, '--project', out).error, /蓝图与导出任务时不一致/);
  const reread = run(true, 'task', '--project', out, '--scope', local.join(','));
  assert.deepEqual(reread, api.context({ ...state, plan: api.check(state, demo).plan }, local));
  const project = createProject(island, '西北岛');
  const park = {
    ...builtins(island.shapes)[1],
    author: '署名样本',
    sourceUrl: 'https://example.org/park',
  };
  const grouped = placePart(island, fresh(), park, { x: 360, z: 278 }).plan;
  project.library.push(park);
  project.boards.push(
    { id: 'plan-2', stack: newStack(), name: '备选', plan: sample() },
    { id: 'plan-3', stack: newStack(), name: '种植区', plan: grouped },
  );
  project.active = 2;
  const input = path.join(tmp, 'source.mobuild'),
    dest = path.join(tmp, 'result.mobuild');
  fs.writeFileSync(input, writeProject(project));
  const job = run(true, 'task', '--project', input);
  assert.equal(job.reply.page, 'plan-3');
  assert.equal(job.state.items.length, 13);
  assert.deepEqual(job.state.components, [{ name: '林间喷泉', rect: [360, 269, 14, 10] }]);
  assert.doesNotMatch(JSON.stringify(job), /署名样本|example\.org/);
  assert.deepEqual(
    run(true, 'task', '--project', input, '--board', 'plan-2'),
    api.context({ page: 'plan-2', plan: sample(), ref: false }, 'island'),
  );
  assert.match(run(false, 'check', file, '--project', input).error, /目标蓝图/);
  run(true, 'apply', file, '--project', input, '--board', 'main', '--out', dest);
  const updated = readProject(fs.readFileSync(dest, 'utf8'), island.shapes);
  assert.equal(updated.active, 0);
  assert.deepEqual(
    updated.boards[0].stack.steps.map(({ kind, layer }) => [kind, layer]),
    [['agent', 1]],
  );
  assert.deepEqual(updated.boards.slice(1), project.boards.slice(1));
  assert.deepEqual(updated.library, project.library);
  assert.equal(fs.readFileSync(input, 'utf8'), writeProject(project));
  assert.equal(fs.readFileSync(page, 'utf8'), html);
  const csv = await importTerrain(terrainFile(), island);
  const other = createProject(csv, '海风', 'import');
  const imported = path.join(tmp, 'import.mobuild'),
    patched = path.join(tmp, 'updated.mobuild');
  fs.writeFileSync(imported, writeProject(other));
  const task = run(true, 'task', '--project', imported);
  assert.equal(task.state.editableCount, 1412);
  assert.deepEqual(task.state.box, [400, 200, 50, 40]);
  fs.writeFileSync(
    unsafe,
    JSON.stringify({ ...task.reply, ops: [{ rect: [407, 229, 1, 1], height: 0 }] }),
  );
  run(true, 'apply', unsafe, '--project', imported, '--out', patched);
  const changed = readProject(fs.readFileSync(patched, 'utf8'), island.shapes);
  assert.deepEqual(changed.terrain, other.terrain);
  assert.equal(changed.boards[0].plan.h[idx(407, 229)], 8);
});

test('岛建细节参与提案底稿校验，已放物品受保护，地面最终未变时保留铺装', () => {
  const current = { page: 'main', plan: fresh(), ref: false };
  const { plan } = current,
    i = idx(380, 240);
  const task = () => api.context(current, local);
  const before = task().reply;
  plan.items.push({ id: 'swing', x: 380, z: 240, w: 2, d: 1, turn: 1 });
  const afterItem = task().reply;
  plan.ground[i] = 1;
  const afterRoad = task().reply;
  plan.paving[i] = 3;
  plan.stamp[i] = 4;
  const info = task(),
    op = { rect: [380, 241, 1, 1] };
  assert.notEqual(afterItem.base, before.base);
  assert.notEqual(info.reply.base, afterRoad.base);
  assert.deepEqual(info.state.items, plan.items);
  assert.deepEqual(info.state.paving, [[380, 240, 1, 1, 3]]);
  const apply = (ops) => api.check(current, { ...info.reply, ops }, local);
  for (const change of [{ height: 1 }, { ground: 'water' }]) {
    assert.throws(() => apply([{ ...op, ...change }]), /380.*241.*物品/);
    assert.throws(() => apply([{ rect: [381, 239, 1, 1], ...change }]), /381.*239.*物品/);
  }
  const patch = apply([
    { rect: [380, 240, 1, 1], ground: 'garden' },
    { rect: [380, 240, 1, 1], ground: 'road' },
    { ...op, ground: 'lawn' },
  ]);
  assert.deepEqual(patch.plan.items, plan.items);
  assert.equal(patch.plan.paving[i], 3);
  const override = apply([{ rect: [380, 240, 1, 1], ground: 'plaza' }]);
  assert.equal(override.plan.paving[i], 0);
  assert.equal(override.plan.stamp[i], 4);
  assert.equal(plan.paving[i], 3);
});

test('跨选区半格物品保留精确底稿，只保护有交集的地形，路面操作拒绝小数', () => {
  const current = { page: 'main', plan: fresh(), ref: false };
  current.plan.items.push({ id: 'bench', x: 379.5, z: 250.5, w: 2, d: 1, turn: 0 });
  const scope = [381, 249, 4, 4];
  const info = api.context(current, scope);
  assert.deepEqual(info.state.items, current.plan.items);
  const apply = (op) => api.check(current, { ...info.reply, ops: [op] }, scope);
  assert.throws(() => apply({ rect: [381, 250, 1, 1], height: 1 }), /物品/);
  assert.throws(() => apply({ rect: [381, 250, 1, 1], ground: 'water' }), /物品/);
  assert.throws(() => apply({ rect: [381.5, 250, 1, 1], ground: 'road' }));
  assert.equal(apply({ rect: [382, 250, 1, 1], height: 1 }).plan.h[idx(382, 250)], 1);
  current.plan.items[0].z -= 0.5;
  assert.notEqual(api.context(current, scope).reply.base, info.reply.base);
});

test('物品查询 CLI 可单文件离线运行，导出全库且拒绝覆盖', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'island-items-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const cli = path.join(tmp, 'island.cjs');
  fs.copyFileSync(path.join(kit, 'island.cjs'), cli);
  const local = path.join(tmp, '本地物品库.json');
  const cache = testItems();
  fs.writeFileSync(local, JSON.stringify(cache));
  const run = (...args) =>
    spawnSync(process.execPath, [cli, 'items', ...args, '--items-file', local], {
      encoding: 'utf8',
    });
  const found = run('云果 4×5');
  assert.equal(found.status, 0, found.stderr);
  assert.deepEqual(
    JSON.parse(found.stdout)
      .items.map((r) => r.entityId)
      .sort(),
    [80022, 80028],
  );
  const out = path.join(tmp, 'items.json');
  assert.equal(run('--out', out).status, 0);
  const data = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(data.items.length, cache.records.length);
  assert.equal(data.sources.revision, 1911420);
  assert.match(run('2353', '--out', out).stderr, /EEXIST/);
  assert.equal(run('--project', 'ghost.mobuild').status, 1);
});
