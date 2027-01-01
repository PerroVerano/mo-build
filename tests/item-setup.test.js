import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  readdirSync,
  symlinkSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { itemResponses, itemInputs } from './fixtures/items.js';
import { buildItemData, itemTables } from '../src/core/item-source.js';
import { generateItems, itemEndpoints } from '../src/items/download.js';
import { itemStore } from '../src/items/file.js';
import { checkItemExclusion } from '../scripts/build.js';
import { kit, page } from '../scripts/paths.js';
import { definitions } from '../src/core/construction.js';
import { itemReport, prepareItems, ItemDatabaseRequired } from '../src/core/items.js';
import { itemCacheName, itemLimit, wikiRevision, parseItemData } from '../src/core/item-data.js';
import {
  readMap,
  readProject,
  writeProject,
  createProject,
  writePart,
  readPart,
} from '../src/core/project.js';
import { capturePart } from '../src/core/components.js';
import { appendStep } from '../src/core/layers.js';
import { fresh } from '../src/core/island.js';

const fromFixture = (n = 0) => {
  const { inputs, html } = itemInputs(n);
  return buildItemData(inputs, html, wikiRevision);
};
const html = readFileSync(page, 'utf8');
const cli = join(kit, 'island.cjs');
const fence = { id: 'game:9:2353', x: 380, z: 250, w: 1, d: 0.5, turn: 0 };
function home(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mobuild-cache-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('离线分发物不含实体表，网页只能连接指定两处的 9 个资源', () => {
  assert.equal(itemEndpoints.length, 9);
  const csp = html.match(/connect-src ([^;]+);/)[1].split(' ');
  assert.deepEqual(csp, itemEndpoints);
  assert.deepEqual(
    [...new Set(csp.map((url) => new URL(url).hostname))],
    ['raw.githubusercontent.com', 'wiki.biligame.com'],
  );
  // 映央小圆桌 is now named in a built-in habitat. Use fixture sentinels
  // outside the blueprints and keep the record/graph checks below.
  for (const data of [html, readFileSync(cli, 'utf8')]) {
    assert.doesNotMatch(
      data,
      /竹果丰年小屋|得闲茶几|田园木隔板|复古街区拱桥|data[/\\]items\.json|\bentityId["']?\s*:\s*\d/,
    );
    assert.doesNotThrow(() => checkItemExclusion('test', data));
  }
  for (const path of [
    'data/items.json',
    'data/' + itemCacheName,
    'data/莫建-物品库-1911420-v2.json',
    'BinOutput\\Json\\ArtAssetCostTiering.json',
    ...itemTables.filter((path) => path !== 'version').map((path) => path + '.json'),
  ])
    assert.throws(() => checkItemExclusion('test', '', { inputs: { [path]: {} } }), /引用/, path);
  assert.throws(() => checkItemExclusion('test', '{"entityId":145000}'), /数据库/);
  assert.throws(() => checkItemExclusion('test', '{ entityId: 145e3 }'), /数据库/);
  assert.throws(() => checkItemExclusion('items.sqlite', ''), /数据库/);
});

test('导入器只用固定 HTTPS、无凭据、无重定向，合并增量行并忽略不匹配的新材料', async (t) => {
  const replies = itemResponses(3),
    urls = [],
    steps = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const input = new URL(url);
    assert.ok(itemEndpoints.includes(input.origin + input.pathname));
    assert.equal(input.protocol, 'https:');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.referrerPolicy, 'no-referrer');
    if (input.hostname === 'wiki.biligame.com') {
      assert.equal(input.searchParams.get('oldid'), String(wikiRevision));
      assert.equal(input.searchParams.get('origin'), '*');
    }
    urls.push(input.pathname);
    return Response.json(replies[input.pathname.split('/').pop()]);
  });
  const data = await generateItems({ progress: (...p) => steps.push(p) });
  assert.equal(data.records.length, 1019);
  assert.equal(new Set(urls).size, 9);
  assert.ok(steps.some(([s, n]) => s === 'wiki' && n === 1));
  assert.ok(steps.some(([s, n]) => s === 'cozy' && n === 8));
  assert.equal(JSON.stringify(data), JSON.stringify(fromFixture(3)));
  assert.doesNotMatch(JSON.stringify(data), /未匹配的新材料|<tr/);
});

test('上游错误、过大响应、错误版本、截断、取消均不会生成部分库', async (t) => {
  const replies = itemResponses();
  const handler = t.mock.method(globalThis, 'fetch');
  for (const [response, reason] of [
    [() => new Response('', { status: 503 }), /503/],
    [() => new Response('<html>停机</html>'), /JSON/],
    [() => new Response('{}', { headers: { 'content-length': 99 * 1024 * 1024 } }), /超过大小/],
    [() => new Response(new Uint8Array(1024 * 1024 + 1)), /超过大小/],
    [() => Response.json({ ...replies['version.json'], dataRevision: 1 }), /版本/],
  ]) {
    handler.mock.mockImplementation(async (url) =>
      url.endsWith('version.json') ? response() : Response.json(replies['api.php']),
    );
    await assert.rejects(generateItems(), reason);
  }
  const { inputs, html } = itemInputs();
  assert.throws(() => buildItemData(inputs, html, 0), /版本/);
  assert.throws(() => buildItemData(inputs, html.slice(0, 1000), wikiRevision), /不完整/);
  handler.mock.mockImplementation(
    (url, { signal }) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
  );
  const cancel = new AbortController();
  const pending = generateItems({ signal: cancel.signal });
  cancel.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await assert.rejects(generateItems({ signal: cancel.signal }), { name: 'AbortError' });
});

test('负荷按实体类型和编号关联，检查配置缺项、重复和合并规则', () => {
  const { inputs, html } = itemInputs();
  const rows = inputs['BinOutput/Json/ArtAssetCostTiering'];
  const make = () => buildItemData(inputs, html, wikiRevision);
  const records = make().records;
  assert.equal(records.find((r) => r.entityId === 1550).loadValue, 150);
  assert.equal(records.find((r) => r.entityId === 1776).loadValue, null);
  const i = rows.findIndex((r) => r.type === 9 && r.id === 1550);
  rows[i].allowBatching = true;
  assert.throws(make, /合并计费/);
  rows[i].allowBatching = false;
  rows.push(rows[i]);
  assert.throws(make, /编号重复/);
  rows.pop();
  rows.splice(i, 1);
  assert.throws(make, /缺少有效区域负荷/);
});

test('校验导入文件、平面边界与重复编号，拒绝外部写入派生字段', () => {
  const sample = fromFixture();
  const edit = (fn) => {
    const data = structuredClone(sample);
    fn(data);
    assert.throws(() => parseItemData(JSON.stringify(data)));
  };
  edit((d) => d.sources.build++);
  edit((d) => delete d.records[0].loadValue);
  for (const invalid of [-1, 1.5, '100', null, 10001])
    edit((d) => (d.records[0].loadValue = invalid));
  edit((d) => d.records.pop());
  edit((d) => (d.records[0].id = 'house'));
  edit((d) => (d.records[0].raw[0] = 0));
  edit((d) => (d.records[0].raw[0] = 1.5));
  edit((d) => (d.records[0].name = '<svg>'));
  edit((d) => (d.records[0].planeId = 99999));
  edit((d) => (d.records[0].restriction = ''));
  edit((d) => (d.records[1] = d.records[0]));
  edit((d) => (d.planes[8][0].excluded[0] = [-1, 0]));
  edit((d) => (d.planes[8][0].width = 1e9));
  edit((d) => d.planes[8][0].excluded.push([0, 0]));
  assert.throws(() => parseItemData('a'.repeat(itemLimit + 1)), /超过/);
  assert.throws(() => parseItemData(JSON.stringify({ items: [] })), /版本/);
});

test('缓存写入失败保留上次有效库，坏库可修复，不跟随链接', async (t) => {
  const root = home(t),
    store = itemStore(root);
  assert.equal(await store.read(), null);
  const original = JSON.stringify(fromFixture());
  await store.write(original);
  assert.equal(JSON.stringify(await store.read()), original);
  const next = fromFixture(1);
  await store.write(JSON.stringify(next));
  await assert.rejects(store.write(original), /保留/);
  const broken = structuredClone(next);
  broken.records[1].raw[0] += 2;
  await assert.rejects(store.write(JSON.stringify(broken)), /保留/);
  const planeChange = structuredClone(next);
  planeChange.planes[8][0].width++;
  await assert.rejects(store.write(JSON.stringify(planeChange)), /保留/);
  await assert.rejects(store.write('bad'), /无法解析/);
  assert.equal(readFileSync(store.file, 'utf8'), JSON.stringify(next));
  assert.deepEqual(readdirSync(join(root, '.mobuild')), [itemCacheName]);
  writeFileSync(store.file, 'bad');
  await assert.rejects(store.read(), /无法解析/);
  await store.write(original);
  assert.equal((await store.read()).records.length, 1016);
  if (process.platform !== 'win32') {
    const other = home(t);
    symlinkSync(join(root, '.mobuild'), join(other, '.mobuild'), 'dir');
    await assert.rejects(itemStore(other).read(), /链接/);
    await assert.rejects(itemStore(other).write(JSON.stringify(next)), /链接/);
    assert.equal(readFileSync(store.file, 'utf8'), original);
  }
});

test('空库只拦截依赖实体的项目、底稿、步骤与组件，建库后可原样重开', () => {
  assert.equal(itemReport().ready, false);
  assert.deepEqual(itemReport().items, []);
  assert.ok(definitions.has('house'));
  assert.equal(definitions.has(fence.id), false);
  const island = readMap(html),
    doc = createProject(island);
  const read = (text) => readProject(text, island.shapes);
  assert.doesNotThrow(() => read(writeProject(doc)));
  const board = doc.boards[0];
  board.plan.items = [fence];
  const plan = writeProject(doc);
  const part = writePart(capturePart(board.plan, { x: 380, z: 250, w: 2, d: 2 }, '测试'));
  const cleared = fresh();
  board.stack = appendStep(board.stack, board.plan, cleared, 'item', '收回物品');
  board.plan = cleared;
  const undo = writeProject(doc);
  for (const text of [plan, undo]) assert.throws(() => read(text), ItemDatabaseRequired);
  assert.throws(() => readPart(part), ItemDatabaseRequired);
  const activate = prepareItems(fromFixture());
  assert.equal(definitions.has(fence.id), false);
  activate();
  assert.equal(itemReport().ready, true);
  assert.equal(readPart(part).items[0].id, fence.id);
  for (const text of [plan, undo])
    assert.deepEqual(JSON.parse(writeProject(read(text))), JSON.parse(text));
  const newer = JSON.parse(plan);
  newer.boards[0].plan.items[0] = { ...fence, id: 'game:9:300975', d: 1 };
  assert.throws(
    () => read(JSON.stringify(newer)),
    (e) =>
      e instanceof ItemDatabaseRequired && e.id === 'game:9:300975' && /未收录/.test(e.message),
  );
  prepareItems(fromFixture(1))();
  assert.equal(read(JSON.stringify(newer)).boards[0].plan.items[0].id, 'game:9:300975');
  assert.throws(() => read(plan.replace('game:9:2353', 'game:9:999999')), /物品/);
  const bad = fromFixture(1);
  bad.records.find((r) => r.entityId === 2353).raw = [5, 5];
  assert.throws(() => prepareItems(bad), /保留/);
  assert.equal(definitions.get(fence.id).w, 1);
});

test('CLI 没有本地库也能生成空岛任务，建库后可用默认缓存核对含家具的项目', async (t) => {
  const root = home(t),
    store = itemStore(root);
  const call = (...args) =>
    spawnSync(process.execPath, [cli, ...args], {
      encoding: 'utf8',
      env: { ...process.env, HOME: root, USERPROFILE: root },
    });
  assert.equal(call('task').status, 0);
  assert.match(call('items').stderr, /items-build/);
  const doc = createProject(readMap(html));
  doc.boards[0].plan.items = [fence];
  const project = join(root, '家具.mobuild');
  writeFileSync(project, writeProject(doc));
  assert.match(call('task', '--project', project).stderr, /items-build/);
  await store.write(JSON.stringify(fromFixture()));
  assert.equal(JSON.parse(call('items', '2353').stdout).items.length, 1);
  const task = call('task', '--project', project);
  assert.equal(task.status, 0, task.stderr);
  assert.deepEqual(JSON.parse(task.stdout).state.items, [fence]);
  assert.match(call('items-build', '--out', store.file).stderr, /已存在/);
});
