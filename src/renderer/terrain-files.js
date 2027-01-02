import {
  cacheLimits,
  gamePath,
  checkSelection,
  isCacheName,
  islandHeader,
} from '../core/cache/schema.js';
import { cacheArchive } from '../core/cache/archive.js';
import { cacheTable } from '../core/cache/read.js';
import { terrainLimit } from '../core/terrain.js';

export async function readTerrainFiles(files, directory = false) {
  if (!directory && files.some((file) => /\.csv$/i.test(file.name))) {
    if (files.length !== 1) throw Error('请单独选择一份逐格层高 CSV 文件。');
    const [file] = files;
    if (file.size > terrainLimit) throw Error('地形 CSV 超过 4 MiB，请选择单座岛的导出文件');
    return { csv: await file.text(), warnings: [] };
  }
  return readCacheFiles(files, directory);
}

async function bytes(file) {
  const data = new Uint8Array(await file.arrayBuffer());
  if (data.length !== file.size) throw Error('缓存文件发生变化，请重新选择');
  return data;
}

export async function readCacheFiles(files, directory = false) {
  if (!directory && files.some((f) => /\.zip$/i.test(f.name))) {
    if (files.length !== 1) throw Error('请单独选择一份缓存 ZIP');
    if (files[0].size > cacheLimits.zip) throw Error('缓存 ZIP 超过 32 MiB，请只压缩地形文件');
    const { entries, buffers } = cacheArchive(await bytes(files[0]));
    return cacheTable(buffers, entries);
  }
  const entries = [];
  for (const file of files) {
    const path = directory ? file.webkitRelativePath.split('/').slice(1).join('/') : file.name;
    if (directory && !gamePath(path)) continue;
    if (!isCacheName(file.name)) throw Error('请选择地形缓存文件、ZIP 或逐格层高 CSV');
    entries.push({ path, size: file.size, file, modified: file.lastModified });
  }
  checkSelection(entries);
  const buffers = await Promise.all(
    entries.map(async ({ file }) => {
      if (/[.]cache$/i.test(file.name)) {
        const header = await bytes(file.slice(0, 12));
        if (!islandHeader(header)) return header;
      }
      return bytes(file);
    }),
  );
  return cacheTable(buffers, entries);
}
