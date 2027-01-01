import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gameFiles } from './game.js';

export function installGameFixture(home, platform = 'darwin', files = gameFiles()) {
  const root = join(
    home,
    platform === 'darwin'
      ? 'Library/Containers/com.miHoYo.Planet/Data/Documents'
      : 'AppData/LocalLow/miHoYo/星布谷地',
  );
  for (const [path, bytes] of Object.entries(files)) {
    const dest = join(root, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, bytes);
  }
  return root;
}
