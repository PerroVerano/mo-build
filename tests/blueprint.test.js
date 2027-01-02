import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { page, kit, examples } from '../scripts/paths.js';
import { readMap, readProject, writeProject, createProject } from '../src/core/project.js';
import { initialLots, idx } from '../src/core/island.js';
import { createAgent } from '../src/core/agent.js';
import { town } from '../src/core/town.js';
import { initialStack } from '../src/core/layers.js';

const html = readFileSync(page, 'utf8');
const island = readMap(html);
test('空白项目与已保存的小镇蓝图独立，重开保留小镇的图层与标注', () => {
  const a = createProject(island, '青湾'),
    b = createProject(island, '蔷薇港');
  const plan = town(island);
  Object.assign(b.boards[0], { guide: 'town', plan, stack: initialStack(plan, '欧式小镇') });
  assert.deepEqual(a.lots, initialLots);
  assert.equal(a.boards.length, 1);
  assert.equal(a.boards[0].plan.ground.some(Boolean), false);
  assert.ok(b.boards[0].plan.labels.length > 0);
  for (const doc of [a, b]) {
    const text = writeProject(doc);
    assert.equal(JSON.parse(text).format, 'mobuild.project/2');
    assert.ok(!text.includes('<script'));
    assert.deepEqual(readProject(text, island.shapes), doc);
    assert.throws(
      () => readProject(text.replace('xingbugudi-v2', 'other-map'), island.shapes),
      /底图/,
    );
  }
  assert.throws(() => readProject(html, island.shapes), /解析/);
});

test('地图格数、内框和两格环岛线没有退化', () => {
  const plans = [createProject(island).boards[0].plan, town(island)];
  const { shapes } = island;
  assert.equal(shapes.filter((v, i) => i % 3 === 0 && v !== 0).length, 22933);
  assert.equal(shapes.filter((v, i) => i % 3 === 0 && v === 3).length, 16625);
  for (let z = 173; z <= 288; z++)
    for (let x = 353; x <= 487; x++) assert.equal(shapes[idx(x, z) * 3], 3);
  const paving = Array.from(plans[0].ground.keys()).filter((i) => shapes[i * 3 + 1] === 5);
  assert.ok(paving.length > 0);
  assert.ok(paving.every((i) => shapes[3 * i] === 3));
  assert.equal(plans[1].ground.filter((v) => v === 6).length, 90);
});

test('拒绝损坏图层、错误边界、异常标注和无效页码', () => {
  const config = createProject(island);
  const plans = config.boards.map((b) => b.plan);
  const load = () => readProject(writeProject(config), island.shapes);
  plans[0].h[0] = 9;
  assert.throws(load, /图层|不匹配/);
  plans[0].h[0] = 0;
  plans[0].labels.push({ x: 0, z: 0, t: '越界' });
  assert.throws(load, /标注/);
  plans[0].labels = [];
  config.active = plans.length;
  assert.throws(load, /项目/);
  config.active = 0;
  config.lots[0][2] = 1e10;
  assert.throws(load, /固定用地/);
});

test('模板完整，脚本摘要与 CSP 一致，构建产物包含匹配的 Agent 示例', () => {
  assert.doesNotMatch(html, /@@\w+@@/);
  const stamp = html.match(
    /id="buildInfo">\s*MoBuild - (1\.2-Beta) - Luzove &amp; Codex - \d{8} - ([0-9a-f]{10}|未知版本)\s*</,
  );
  assert.ok(stamp, '底栏应显示产品版本、作者、构建日期和 Git HEAD');
  assert.ok(html.includes('id="welcomeVersion">' + stamp[1] + ' · ' + stamp[2] + '<'));
  assert.equal(
    html.match(/<ul data-version="([^"]+)"/)?.[1],
    stamp[1],
    '最新更新日志与构建版本一致',
  );
  assert.equal(html.match(/<style>/g)?.length, 1);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.ok(html.includes("'sha256-" + createHash('sha256').update(script).digest('base64') + "'"));
  const blank = createProject(island).boards[0].plan;
  const agent = createAgent(island);
  for (const example of examples.slice(0, 2)) {
    const task = JSON.parse(readFileSync(join(kit, example), 'utf8'));
    const current = agent.context(
      { page: 'main', plan: blank, ref: false },
      task.reply.scope,
      task.brief,
    );
    assert.deepEqual(current, task);
  }
});

test('拒绝无效模式、图层和物品占地', () => {
  const project = createProject(island);
  const config = project.settings;
  const plan = project.boards[0].plan,
    i = idx(385, 248);
  const load = () => readProject(writeProject(project), island.shapes);
  assert.deepEqual(plan.items, []);
  assert.ok(
    ['paving', 'stamp', 'cut', 'under', 'ridge', 'coveredRoad'].every(
      (key) => !plan[key].some(Boolean),
    ),
  );
  config.mode = 'unknown';
  assert.throws(load, /设置/);
  config.mode = 'items';
  plan.ground[i] = 0;
  for (const [key, n] of [
    ['paving', 1],
    ['stamp', 8],
    ['coveredRoad', 1],
    ['coveredRoad', 10],
    ['ridge', 81],
    ['notch', 81],
    ['under', 1],
    ['cut', 3],
  ]) {
    plan[key][i] = n;
    assert.throws(load, /图层|不匹配/);
    plan[key][i] = 0;
  }
  plan.ground[i] = 3;
  plan.cut[i] = 5;
  assert.throws(load, /不匹配/);
  plan.cut[i] = 0;
  plan.coveredRoad[i] = 10;
  assert.throws(load, /图层/);
  plan.coveredRoad[i] = 0;
  plan.ground[i] = 1;
  plan.cut[i] = 9;
  assert.throws(load, /图层/);
  plan.ground[i] = plan.cut[i] = 0;
  const item = { id: 'swing', w: 2, d: 1, x: 385, z: 248, turn: 0 };
  for (const invalid of [
    { id: 'missing' },
    { turn: 4 },
    { turn: 0.5 },
    { w: 3 },
    { x: 514 },
    { x: 385.25 },
    { z: '248.5' },
    { z: 248.75 },
    { name: 'x'.repeat(21) },
  ]) {
    plan.items = [{ ...item, ...invalid }];
    assert.throws(load, /物品/);
  }
  plan.items = [item, { ...item, x: 386, turn: 1 }];
  assert.throws(load, /物品/);
  plan.items = [item];
  plan.ground[i] = 3;
  assert.throws(load, /物品/);
  plan.ground[i] = 1;
  plan.paving[i] = 9;
  assert.deepEqual(load().boards[0].plan, plan);
});
