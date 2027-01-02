import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync } from 'fflate';
import { gameFiles } from './fixtures/game.js';
import { cacheTable } from '../src/core/cache/read.js';

const source = gameFiles();
const original = cacheTable(Object.values(source));
const zip = (data = source, options = {}) => new File([zipSync(data, options)], '地形.zip');
const asFiles = (directory = false) =>
  Object.entries(source).map(([key, value]) => {
    const f = new File([value], key.split('/').at(-1), { lastModified: 1700000000000 });
    if (directory) Object.defineProperty(f, 'webkitRelativePath', { value: 'Documents/' + key });
    return f;
  });

test('多选、目录、嵌套压缩包和未压缩 ZIP 与原文件生成同一张表，目录忽略非地形文件', async () => {
  const { readCacheFiles } = await import('../src/renderer/terrain-files.js');
  const timed = { ...original, timing: { terrain: 1700000000000, nav: 1700000000000 } };
  assert.deepEqual(await readCacheFiles(asFiles()), timed);
  const folder = asFiles(true);
  for (const path of [
    'Account/token.bin',
    'Other/2_10000030_Beach.bin',
    'Navmesh/Uid_100/other.nav',
    'SceneCache/SceneUgcCache/readme.cache',
    'BlockTerrainInfo/Uid_100/2_10000030_Other.bin',
  ]) {
    folder.push({
      webkitRelativePath: 'Documents/' + path,
      name: path.split('/').at(-1),
      size: 100000000,
      arrayBuffer() {
        assert.fail('读取了无关文件');
      },
    });
  }
  assert.deepEqual(await readCacheFiles(folder, true), timed);
  assert.deepEqual(await readCacheFiles([zip()]), original);
  const nested = Object.fromEntries(Object.entries(source).map(([p, b]) => ['个人岛屿/' + p, b]));
  nested['__MACOSX/._data.cache'] = Buffer.from('ignored');
  nested['个人岛屿/SceneCache/SceneUgcCache/0011223344556677.cache'] =
    Buffer.from('MISC unrelated data');
  nested['readme.txt'] = Buffer.from('ignored');
  assert.deepEqual(await readCacheFiles([zip(nested, { level: 0 })]), original);
  assert.deepEqual(
    await readCacheFiles([
      ...asFiles(),
      new File(['MISC unrelated data'], '0011223344556677.cache'),
    ]),
    timed,
  );
  assert.deepEqual(
    await readCacheFiles([
      zip(Object.fromEntries(Object.entries(source).map(([p, b]) => [p.split('/').at(-1), b]))),
    ]),
    original,
  );
});

test('禁止多份 ZIP、无关文件、混合来源、超限文件及跨目录混用，不把本机信息写进错误', async () => {
  const { readCacheFiles } = await import('../src/renderer/terrain-files.js');
  const mixed = Object.fromEntries(
    Object.entries(source).map(([p, b]) => [p.replace('Navmesh/Uid_100', 'Navmesh/Uid_456'), b]),
  );
  for (const [files, pattern] of [
    [[zip(), zip()], /单独|一份/],
    [[...asFiles(), zip()], /单独|一份/],
    [[...asFiles(), new File(['unknown'], 'account.bin')], /地形|缓存/],
    [[zip(mixed)], /多组|不同|同一/],
    [[zip({ '../unsafe.nav': Buffer.from('bad') })], /路径|ZIP/],
    [[zip({ '说明文档.txt': Buffer.from('...') })], /未找到|没有/],
    [[new File(['invalid'], 'test.zip')], /ZIP/],
    [[{ name: 'game.zip', size: 34 * 1024 * 1024 }], /过大|超过/],
    [[{ name: 'nav.nav', size: 25 * 1024 * 1024 }], /过大|超过/],
    [Array(33).fill(new File(['bad'], 'mesh.nav')), /过多|上限/],
  ]) {
    await assert.rejects(
      readCacheFiles(files),
      (e) => pattern.test(e.message) && !/Uid_|account|unsafe/.test(e.message),
    );
  }
  const corrupt = zipSync(source, { level: 0 });
  corrupt[Buffer.from(corrupt).indexOf('UBLK') + 20] ^= 1;
  await assert.rejects(readCacheFiles([new File([corrupt], '损坏.zip')]), /ZIP|校验/);
  const bomb = Buffer.from(zipSync(source));
  const pos = bomb.indexOf(Buffer.from('504b0102', 'hex'));
  bomb.writeUInt32LE(0x7fffffff, pos + 24);
  await assert.rejects(readCacheFiles([new File([bomb], '大.zip')]), /过大|超过|ZIP/);
  const locked = Buffer.from(zipSync(source));
  locked[pos + 8] |= 1;
  await assert.rejects(readCacheFiles([new File([locked], '上锁.zip')]), /加密|ZIP/);
});
