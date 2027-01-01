import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gameFiles, gridFile, blockFile, navFile } from './fixtures/game.js';
import { importTerrain } from '../src/core/terrain.js';
import { idx, heightSource, createIsland } from '../src/core/island.js';
import { createProject, readProject, writeProject } from '../src/core/project.js';
import { header } from './fixtures/terrain.js';

test('缓存按场景匹配，网格 A 的地板中心、共享角点、沙滩和地板材质进入同一份 V2 底图', async () => {
  const { cacheTable } = await import('../src/core/cache/read.js');
  const files = Object.values(gameFiles());
  const { csv, warnings } = cacheTable([blockFile(999), ...files].reverse());
  const rows = csv.trim().split(/\r?\n/);
  assert.equal(rows[0], header);
  assert.equal(rows.length, 2001);
  assert.ok(!warnings.length);
  assert.equal(rows[1], '400,239,nav,,,,,,,1.2,2,,,,,,0,0,0,0,0,0,0');
  assert.ok(rows.includes('404,224,flat,2,2,2,2,2,2,1.2,2,0,0,0,0,12,0,0,0,0,0,0,0'));
  assert.ok(rows.includes('409,210,nav,,,,,,,1.2,2,,,,,,0,0,0,0,0,1,1'));
  const t = await importTerrain(csv);
  const island = createIsland(t.shapes, t.sources);
  assert.deepEqual(island.bounds[0], [400, 449, 200, 239]);
  assert.equal(island.inlandArea, 1950);
  const at = (x, z) => Array.from(t.shapes.slice(idx(x, z) * 3, idx(x, z) * 3 + 3));
  assert.deepEqual(at(443, 216), [3, 0, 2]);
  assert.deepEqual(at(404, 224), [3, 4, 2]);
  assert.deepEqual(at(409, 210), [3, 1, 2]);
  assert.deepEqual(at(410, 200), [2, 2, 2]);
  assert.equal(t.sources.filter((v) => v === heightSource.corner).length, 25);
  const project = createProject(t, '风铃岛', 'import');
  const saved = writeProject(project);
  assert.doesNotMatch(saved, /Uid_|SceneCache|NVDB|UBLK|OpenArea|\.cache|\.nav/);
  assert.deepEqual(readProject(saved), project);
});

test('缺少角点或海岸时提示影响，场景错配、重复、区块冲突和损坏时拒绝导入', async () => {
  const { cacheTable } = await import('../src/core/cache/read.js');
  const [scene, nav, open, beach] = Object.values(gameFiles());
  assert.match(cacheTable([nav, open]).warnings.join(' '), /角点.*沙滩/);
  assert.throws(() => cacheTable([open]), /寻路|nav/i);
  assert.throws(() => cacheTable([nav]), /OpenArea/);
  assert.throws(() => cacheTable([nav, open, nav]), /多份|重复/);
  assert.throws(() => cacheTable([nav, open, scene, scene]), /多份|重复/);
  assert.throws(() => cacheTable([nav, open, beach, beach]), /多份|重复/);
  assert.throws(() => cacheTable([nav, open, blockFile(999)]), /场景/);
  assert.throws(() => cacheTable([nav, open, gridFile(1, [[405, 202]], 999)]), /场景/);
  assert.throws(() => cacheTable([navFile(999), open]), /场景/);
  for (const bytes of [scene, nav, open]) {
    for (const length of [0, 2, 19, bytes.length - 1]) {
      const damaged = bytes.subarray(0, length);
      assert.throws(
        () => cacheTable([scene, nav, open].map((b) => (b === bytes ? damaged : b))),
        /缓存|地块|寻路|格式|网格/,
      );
    }
  }
  const huge = navFile();
  huge.writeUInt32LE(0xffffffff, 44);
  assert.throws(() => cacheTable([huge, open]), /寻路/);
  const badSurface = navFile();
  badSurface.writeFloatLE(NaN, 48 + 76);
  assert.throws(() => cacheTable([badSurface, open]), /寻路/);
  const badBlock = blockFile();
  badBlock[50] = 9;
  assert.throws(() => cacheTable([nav, open, badBlock]), /高度|地块/);
  const wrong = gridFile(1, [[399, 200]]);
  assert.throws(() => cacheTable([nav, open, wrong]), /地块|坐标/);
});
