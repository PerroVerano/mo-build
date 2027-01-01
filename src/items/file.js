import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { itemCacheName, itemLimit, parseItemData, checkItemUpdate } from '../core/item-data.js';

export async function readItemFile(file) {
  const stat = await lstat(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > itemLimit)
    throw Error('请选择不超过 1 MiB 的普通物品库 JSON 文件');
  return parseItemData(await readFile(file, 'utf8'));
}

// Shared by the CLI and desktop. The renderer cannot choose a path or pass a URL.
export function itemStore(home = homedir()) {
  const dir = join(home, '.mobuild');
  const file = join(dir, itemCacheName);
  async function checkDirectory() {
    if (!(await lstat(dir)).isDirectory()) throw Error('物品库目录不能是链接或其他文件');
  }
  async function read() {
    try {
      await checkDirectory();
      return await readItemFile(file);
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }
  async function write(text) {
    const data = parseItemData(text);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await checkDirectory();
    const tmp = join(dir, '.items-' + randomUUID() + '.tmp');
    try {
      await writeFile(tmp, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
      let existing;
      try {
        const stat = await lstat(file);
        if (!stat.isFile() || stat.nlink !== 1) throw Error('物品库不能是链接或特殊文件');
        if (stat.size <= itemLimit) existing = await readFile(file, 'utf8');
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
      if (existing) {
        let previous;
        try {
          previous = parseItemData(existing);
        } catch {
          // A malformed cache at this reserved location can be repaired by rebuilding.
        }
        if (previous) checkItemUpdate(previous.records, data.records, previous.planes, data.planes);
      }
      await rename(tmp, file);
    } finally {
      await unlink(tmp).catch(() => {});
    }
  }
  return { read, write, file };
}
