import { promisify } from 'node:util';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { watch } from 'node:fs';
import { join } from 'node:path';
import { buildWorkbench } from './build.js';
import { withElectron, withTempDir } from './electron.js';
import { root } from './paths.js';

const smoke = process.argv.includes('--smoke');
const execute = promisify(execFile);
// Don't retain an outdated stylesheet list or terrain reader in a long-lived
// dev window. Each rebuild runs the current build entry in a fresh process.
async function rebuild() {
  const { stdout } = await execute(process.execPath, [join(root, 'scripts/build.js')], {
    cwd: root,
  });
  process.stdout.write(stdout);
}
function watchSources() {
  let timer,
    build = Promise.resolve();
  const watchers = [
    'src',
    'data',
    'ver_img',
    'examples',
    'docs/agent.md',
    'scripts/build.js',
    'scripts/terrain.js',
    'scripts/paths.js',
  ].map((path) =>
    watch(join(root, path), { recursive: !path.includes('/') }, (_, file) => {
      if (path === 'src' && file?.startsWith('main')) {
        console.log('主进程或 preload 已修改，退出后重新运行 npm run dev。');
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => {
        build = build
          .then(rebuild)
          .then(() => console.log('请先保存项目，再按 Cmd/Ctrl + R 刷新。'))
          .catch(console.error);
      }, 360);
    }),
  );
  return () => {
    clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
  };
}

await buildWorkbench();
await withTempDir((work) =>
  withElectron(work, async (executable) => {
    const stop = process.argv.includes('--watch') ? watchSources() : () => {};
    const args = smoke
      ? [join(root, 'tests/electron.cjs'), '--user-data-dir=' + join(work, 'profile')]
      : [root];
    const child = spawn(executable, args, { cwd: root, stdio: 'inherit' });
    const quit = () => child.kill('SIGTERM');
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, quit);
    try {
      const [code, signal] = await once(child, 'exit');
      process.exitCode = code ?? (signal === 'SIGTERM' ? 0 : 1);
    } finally {
      stop();
      for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.off(signal, quit);
    }
  }),
);
