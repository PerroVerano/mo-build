import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFileSync, readFileSync, realpathSync, symlinkSync, renameSync } from 'node:fs';
import { cacheTable } from '../src/core/cache/read.js';
import { gameFiles, residentialGameFiles } from './fixtures/game.js';
import { installGameFixture } from './fixtures/game-root.js';
import { withTempDir } from '../scripts/electron.js';

const never = { showOpenDialog: () => assert.fail('不应弹出目录选择框') };

test('只读查找 PlayCover 及 Windows 固定目录，只返回逐格地形、住宅、布局测量和提示', async () => {
  const { readGameTerrain } = await import('../src/main/game.cjs');
  await withTempDir(async (work) => {
    const home = realpathSync(work),
      files = residentialGameFiles();
    const expected = cacheTable(Object.values(files));
    for (const platform of ['darwin', 'win32']) {
      const root = installGameFixture(home, platform, files);
      writeFileSync(join(root, 'Navmesh/Uid_100/other.nav'), 'private');
      writeFileSync(join(root, 'SceneCache/SceneUgcCache/unknown.cache'), 'private');
      writeFileSync(
        join(root, 'SceneCache/SceneUgcCache/0011223344556677.cache'),
        'MISC unrelated data',
      );
      writeFileSync(join(root, 'BlockTerrainInfo/Uid_100/1_20000000_Beach.bin'), 'private');
      const { timing, ...result } = await readGameTerrain(never, null, { platform, home });
      assert.deepEqual(Object.keys(timing).sort(), ['nav', 'terrain']);
      assert.ok(timing.terrain > 0 && timing.nav > 0);
      assert.deepEqual(result, expected);
      assert.deepEqual(Object.keys(result).sort(), ['csv', 'houses', 'survey', 'warnings']);
      assert.deepEqual(Object.keys(result.survey).sort(), [
        'bankKnown',
        'bridges',
        'farmKnown',
        'houseKnown',
        'measured',
        'obstacles',
        'open',
        'plants',
        'supports',
        'trims',
        'waterLayers',
      ]);
      assert.deepEqual(result.survey.waterLayers, []);
      assert.deepEqual(Object.keys(result.survey.supports).sort(), ['levels', 'regions']);
      assert.deepEqual(result.houses, [{ x: 407.5, z: 220.5, turn: 1 }]);
      assert.doesNotMatch(
        JSON.stringify(result),
        /Uid_|private|SceneCache|\.cache|\.nav|vertices|triangles|polygons|NVDB|VAND|UBLK/,
      );
      for (const [key, value] of Object.entries(files))
        assert.deepEqual(readFileSync(join(root, key)), value);
    }
  });
});

test('未定位到游戏时由原生对话框选择上级目录，取消无副作用，有多套地形时不自动混合', async () => {
  const { readGameTerrain } = await import('../src/main/game.cjs');
  await withTempDir(async (work) => {
    const home = realpathSync(work),
      options = { platform: 'win32', home };
    const folder = installGameFixture(home);
    let next;
    const native = {
      showOpenDialog: async (_, config) => {
        assert.deepEqual(config.properties, ['openDirectory']);
        return { canceled: !next, filePaths: next ? [next] : [] };
      },
    };
    assert.equal(await readGameTerrain(native, null, options), null);
    next = folder;
    const { timing, ...snapshot } = await readGameTerrain(native, null, options);
    assert.ok(timing.terrain > 0);
    assert.deepEqual(snapshot, cacheTable(Object.values(gameFiles())));
    installGameFixture(home, 'darwin', {
      'Navmesh/Uid_200/navmesh_2_10000030_-333.nav': Buffer.alloc(0),
    });
    await assert.rejects(
      readGameTerrain(native, null, options),
      (e) => /多组|同一|不同/.test(e.message) && !e.message.includes('Uid_'),
    );
    next = home;
    await assert.rejects(
      readGameTerrain(native, null, options),
      (e) => /目录|未找到/.test(e.message) && !e.message.includes(home),
    );
  });
});

test('不跟随地形目录或文件的符号链接，避免把其他位置的文件当作游戏缓存', async () => {
  const { readGameTerrain } = await import('../src/main/game.cjs');
  await withTempDir(async (work) => {
    const home = realpathSync(work),
      platform = 'darwin',
      root = installGameFixture(home);
    const file = join(root, 'Navmesh/Uid_100/navmesh_2_10000030_-333.nav');
    const relocated = join(home, 'elsewhere.nav');
    renameSync(file, relocated);
    symlinkSync(relocated, file, 'file');
    await assert.rejects(readGameTerrain(never, null, { platform, home }), /链接|寻路|未找到/);
    const folder = join(root, 'BlockTerrainInfo');
    renameSync(folder, join(home, 'other'));
    symlinkSync(join(home, 'other'), folder, 'dir');
    await assert.rejects(readGameTerrain(never, null, { platform, home }), /链接|目录|未找到/);
  });
});
