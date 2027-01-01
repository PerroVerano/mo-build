import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import {
  readFileSync,
  readdirSync,
  mkdirSync,
  writeFileSync,
  realpathSync,
  renameSync,
  symlinkSync,
  truncateSync,
} from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { withTempDir } from '../scripts/electron.js';
import { root, page } from '../scripts/paths.js';
import { installGameFixture } from './fixtures/game-root.js';
import { blockFile, gameFiles, navFile } from './fixtures/game.js';
import { cacheTable } from '../src/core/cache/read.js';
import { cacheLimits } from '../src/core/cache/schema.js';
import { createIsland } from '../src/core/island.js';
import { importTerrain } from '../src/core/terrain.js';
import { createProject, readProject, readMap, writeProject } from '../src/core/project.js';
import { readCacheFiles } from '../src/renderer/terrain-files.js';

const command = (platform) =>
  readFileSync(
    join(
      root,
      'src/renderer/cache-commands',
      platform === 'darwin' ? 'playcover.zsh' : 'windows.ps1',
    ),
    'utf8',
  ).trim();
test('提取命令内置在独立页面，并只使用系统自带的本地工具', () => {
  const html = readFileSync(page, 'utf8');
  assert.ok(html.includes('id="cacheGuide"'));
  assert.ok(html.includes('id="copyCacheCommand"'));
  for (const platform of ['darwin', 'win32']) {
    const code = command(platform);
    assert.match(code, /SceneUgcCache/);
    assert.match(code, /OpenArea/);
    assert.match(code, /Navmesh/);
    assert.match(code, /Desktop/);
    assert.doesNotMatch(
      code,
      /https?:|Invoke-WebRequest|Remove-Item|ExecutionPolicy|\b(?:curl|sudo|rm|mv|eval)\b|Uid_\d+/i,
    );
  }
});

async function fixture(platform, validate) {
  await withTempDir(async (work) => {
    const home = join(realpathSync(work), '使用者 [一] A'),
      desktop = join(home, 'Desktop');
    mkdirSync(desktop, { recursive: true });
    const original = gameFiles();
    const game = installGameFixture(home, platform, {
      ...original,
      'SceneCache/SceneUgcCache/1122334455667788.cache': blockFile(999),
      'SceneCache/SceneUgcCache/ffff111122223333.cache': Buffer.from('MISC unrelated data'),
      'SceneCache/SceneUgcCache/private.cache': blockFile(),
      'Navmesh/Uid_100/navmesh_2_30000001_100.nav': navFile(30000001),
      'Navmesh/Uid_100/other.nav': navFile(),
      'BlockTerrainInfo/Uid_100/2_10000030_Private.bin': Buffer.from('private'),
      'Accounts/other.json': Buffer.from('private'),
    });
    const run = () => {
      const env = {
        ...process.env,
        OS: 'MoBuildFixture',
        HOME: home,
        USERPROFILE: home,
        POWERSHELL_TELEMETRY_OPTOUT: '1',
        POWERSHELL_UPDATECHECK: 'Off',
        DOTNET_CLI_HOME: home,
        XDG_CACHE_HOME: join(home, 'cache'),
        XDG_CONFIG_HOME: join(home, 'config'),
        XDG_DATA_HOME: join(home, 'data'),
      };
      const shell = platform === 'darwin' ? '/bin/zsh' : process.env.MOBUILD_TEST_PWSH;
      const code = command(platform);
      const args =
        platform === 'darwin'
          ? ['-f', '-c', code]
          : ['-NoProfile', '-NoLogo', '-NonInteractive', '-Command', code];
      const r = spawnSync(shell, args, { env, encoding: 'utf8', cwd: home, timeout: 20000 });
      assert.ifError(r.error);
      if (r.status === 0) assert.equal(r.stderr, '');
      return { status: r.status, text: r.stdout + r.stderr };
    };
    const zips = () => readdirSync(desktop).filter((n) => n.endsWith('.zip'));
    await validate({ home, desktop, original, game, run, zips });
  });
}

for (const [platform, label] of [
  ['darwin', 'PlayCover zsh'],
  ['win32', 'PowerShell'],
]) {
  if (platform === 'darwin' ? process.platform !== 'darwin' : !process.env.MOBUILD_TEST_PWSH)
    continue;
  test(label + ' 提取命令只打包本岛，生成的 ZIP 能直接导入，重复运行保留上一份', async () => {
    await fixture(platform, async ({ desktop, original, game, run, zips }) => {
      const result = run();
      assert.equal(result.status, 0, result.text);
      assert.equal(zips().length, 1, result.text);
      const zip = zips()[0],
        file = join(desktop, zip);
      assert.match(zip, /^MoBuild-.*\.zip$/);
      const content = readFileSync(file);
      const unpacked = unzipSync(content);
      assert.deepEqual(
        Object.keys(unpacked).sort(),
        Object.keys(original)
          .map((p) => p.split('/').at(-1))
          .sort(),
      );
      const actual = await readCacheFiles([new File([content], zip)]);
      assert.deepEqual(actual, cacheTable(Object.values(original)));
      const reference = readMap(readFileSync(page, 'utf8'));
      const terrain = await importTerrain(actual.csv, reference);
      const project = createProject(
        createIsland(terrain.shapes, terrain.sources),
        '模拟岛屿',
        'import',
      );
      const saved = writeProject(project);
      assert.deepEqual(readProject(saved, reference.shapes), project);
      assert.doesNotMatch(saved, /Uid_|\.nav|\.cache|\.zip|Desktop|使用者/);
      for (const [name, bytes] of Object.entries(original))
        assert.deepEqual(readFileSync(join(game, name)), bytes);
      const again = run();
      assert.equal(again.status, 0, again.text);
      assert.equal(zips().length, 2);
      assert.deepEqual(readFileSync(file), content);
    });
  });
  test(label + ' 缺少场景角点仍可提取，导入时标记估算', async () => {
    await fixture(platform, async ({ desktop, game, run, zips }) => {
      const scene = join(game, 'SceneCache/SceneUgcCache/abcdef1234567890.cache');
      renameSync(scene, scene + '.old');
      const result = run();
      assert.equal(result.status, 0, result.text);
      const [zip] = zips();
      const actual = await readCacheFiles([new File([readFileSync(join(desktop, zip))], zip)]);
      assert.deepEqual(actual.warnings, ['缺少场景角点，层高仅为估算']);
    });
  });
  test(label + ' 遇到不同玩家目录或超大文件时停止提取', async () => {
    await fixture(platform, async ({ game, run, zips }) => {
      renameSync(join(game, 'Navmesh/Uid_100'), join(game, 'Navmesh/Uid_200'));
      const result = run();
      assert.notEqual(result.status, 0, result.text);
      assert.deepEqual(zips(), []);
    });
    await fixture(platform, async ({ game, run, zips }) => {
      truncateSync(
        join(game, 'BlockTerrainInfo/Uid_100/2_10000030_Beach.bin'),
        cacheLimits.file + 1,
      );
      const result = run();
      assert.notEqual(result.status, 0, result.text);
      assert.deepEqual(zips(), []);
    });
  });
  test(label + ' 不跟随地形目录中的链接', async () => {
    await fixture(platform, async ({ game, home, run, zips }) => {
      const nav = join(game, 'Navmesh'),
        destination = join(home, '其他数据');
      renameSync(nav, destination);
      symlinkSync(destination, nav, 'junction');
      const result = run();
      assert.notEqual(result.status, 0, result.text);
      assert.deepEqual(zips(), []);
    });
  });
  test(label + ' 在同一场景有两份缓存、混合角色或缺少必需数据时不生成 ZIP', async () => {
    await fixture(platform, async ({ game, run, zips }) => {
      writeFileSync(join(game, 'SceneCache/SceneUgcCache/6666666666666666.cache'), blockFile());
      const result = run();
      assert.notEqual(result.status, 0, result.text);
      assert.deepEqual(zips(), []);
    });
    await fixture(platform, async ({ home, run, zips }) => {
      installGameFixture(home, platform, {
        'Navmesh/Uid_200/navmesh_2_10000030_987.nav': navFile(),
      });
      const result = run();
      assert.notEqual(result.status, 0, result.text);
      assert.deepEqual(zips(), []);
    });
    await fixture(platform, async ({ game, run, zips }) => {
      const nav = join(game, 'Navmesh/Uid_100/navmesh_2_10000030_-333.nav');
      renameSync(nav, nav + '.old');
      const result = run();
      assert.notEqual(result.status, 0, result.text);
      assert.deepEqual(zips(), []);
    });
  });
}
