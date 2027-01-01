import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { packager } from '@electron/packager';
import { build } from 'esbuild';
import { macArchive, version, withTempDir } from './electron.js';
import { buildWorkbench, checkItemExclusion } from './build.js';
import { page, root } from './paths.js';

if (process.platform !== 'darwin') throw Error('请在 macOS 上构建当前架构的 ZIP');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
await buildWorkbench();
await withTempDir(async (work) => {
  const dir = join(work, 'source');
  mkdirSync(join(dir, 'src/main'), { recursive: true });
  mkdirSync(join(dir, 'dist'));
  for (const file of ['index.cjs', 'preload.cjs']) {
    copyFileSync(join(root, 'src/main', file), join(dir, 'src/main', file));
  }
  // Bundle the main handlers, including the local cache reader, without any user data.
  const result = await build({
    metafile: true,
    entryPoints: [join(root, 'src/main/workbench.cjs')],
    outfile: join(dir, 'src/main/workbench.cjs'),
    bundle: true,
    platform: 'node',
    external: ['electron'],
    format: 'cjs',
    target: 'node22',
    charset: 'utf8',
  });
  checkItemExclusion(
    'workbench.cjs',
    readFileSync(join(dir, 'src/main/workbench.cjs'), 'utf8'),
    result.metafile,
  );
  copyFileSync(join(root, 'LICENSE'), join(dir, 'LICENSE'));
  copyFileSync(page, join(dir, 'dist/莫建.html'));
  const { name, productName, version: appVersion, main } = pkg;
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name, productName, version: appVersion, main }),
  );
  const [output] = await packager({
    dir,
    name: productName,
    platform: 'darwin',
    arch: process.arch,
    appBundleId: 'local.mobuild.desktop',
    appVersion,
    electronVersion: version,
    electronZipDir: dirname(await macArchive()),
    out: join(work, 'out'),
    tmpdir: join(work, 'tmp'),
    asar: true,
    prune: false,
  });
  const bundle = join(output, productName + '.app');
  // Local ad-hoc signature only. No certificates or notarization credentials required.
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', bundle]);
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle]);
  const target = join(
    root,
    'release',
    productName + '-' + appVersion + '-mac-' + process.arch + '.zip',
  );
  mkdirSync(dirname(target), { recursive: true });
  try {
    execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', bundle, target + '.tmp']);
    renameSync(target + '.tmp', target);
  } finally {
    rmSync(target + '.tmp', { force: true });
  }
  console.log('本机测试包已生成', target);
});
