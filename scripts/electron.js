import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { downloadArtifact } from '@electron/get';

const require = createRequire(import.meta.url);
export const version = require('electron/package.json').version;
export const checksums = require('electron/checksums.json');

export function macArchive() {
  return downloadArtifact({
    version,
    checksums,
    artifactName: 'electron',
    platform: 'darwin',
    arch: process.arch,
    cacheRoot: process.env.electron_config_cache,
  });
}

// macOS development must not leave discoverable app bundles in the repository.
// Only the verified ZIP is cached between launches.
export async function withTempDir(run) {
  const parent = mkdtempSync(join(tmpdir(), '.mobuild-'));
  const work = join(parent, 'work.noindex');
  try {
    mkdirSync(work);
    return await run(work);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
}

export async function withElectron(work, run) {
  if (process.platform !== 'darwin') return run(require('electron'));
  const archive = await macArchive();
  const bundle = join(work, 'Electron.app');
  execFileSync('/usr/bin/ditto', ['-x', '-k', archive, work]);
  try {
    return await run(join(bundle, 'Contents/MacOS/Electron'));
  } finally {
    // Only unregister this run's private copy. Never reset the user's Launch Services database.
    const tool =
      '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
    if (existsSync(tool)) spawnSync(tool, ['-u', bundle], { stdio: 'ignore' });
  }
}
