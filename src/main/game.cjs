const { constants } = require('node:fs');
const { lstat, open, readdir, realpath } = require('node:fs/promises');
const { join, relative } = require('node:path');
const { homedir } = require('node:os');

const locations = {
  darwin: 'Library/Containers/com.miHoYo.Planet/Data/Documents',
  win32: 'AppData/LocalLow/miHoYo/星布谷地',
};

async function directory(path) {
  try {
    const info = await lstat(path);
    if (info.isSymbolicLink() || relative(path, await realpath(path)))
      throw Error('请选择实际游戏目录，不支持符号链接');
    return info.isDirectory();
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return false;
    throw e;
  }
}

async function findFiles(root, gamePath) {
  const entries = [];
  for (const name of ['BlockTerrainInfo', 'Navmesh', 'SceneCache']) {
    const dir = join(root, name);
    if (!(await directory(dir))) continue;
    const subdirs =
      name === 'SceneCache'
        ? ['SceneUgcCache']
        : (await readdir(dir)).filter((n) => /^Uid_\d+$/i.test(n));
    if (subdirs.length > 32) throw Error('游戏目录内有多组缓存，请手动选择同一座岛的地形文件');
    for (const sub of subdirs) {
      const folder = join(dir, sub);
      if (!(await directory(folder))) continue;
      for (const file of await readdir(folder)) {
        const path = [name, sub, file].join('/');
        if (!gamePath(path)) continue;
        const full = join(folder, file);
        const stat = await lstat(full);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)
          throw Error('地形文件不支持链接或特殊文件');
        entries.push({ path, full, size: stat.size, stat, modified: Math.trunc(stat.mtimeMs) });
        if (entries.length > 32) throw Error('发现多组游戏缓存，请只选择同一座岛的地形文件');
      }
    }
  }
  return entries;
}

function unchanged(before, after) {
  if (
    !after.isFile() ||
    ['size', 'dev', 'ino', 'mtimeMs', 'ctimeMs'].some((key) => before[key] !== after[key])
  )
    throw Error('游戏正在更新地形缓存，请稍后重试');
}

async function readSnapshot(entries, islandHeader) {
  const data = [];
  for (const { full, size, stat, path } of entries) {
    if (relative(full, await realpath(full))) throw Error('地形目录发生变化，请重新读取');
    const handle = await open(full, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      unchanged(stat, await handle.stat());
      if (/[.]cache$/i.test(path)) {
        const header = Buffer.alloc(12);
        const { bytesRead } = await handle.read(header, 0, 12, 0);
        if (bytesRead < 12 || !islandHeader(header)) {
          data.push(header.subarray(0, bytesRead));
          continue;
        }
      }
      const bytes = Buffer.alloc(size);
      let pos = 0;
      while (pos < size) {
        const { bytesRead } = await handle.read(bytes, pos, size - pos, pos);
        if (!bytesRead) throw Error('地形缓存读取不完整，请稍后重试');
        pos += bytesRead;
      }
      data.push(bytes);
    } finally {
      await handle.close();
    }
  }
  for (const { full, stat } of entries) unchanged(stat, await lstat(full));
  return data;
}

// Filesystem exceptions (including their causes) may expose a full path
// with the local profile number. Keep those details out of IPC errors.
function publicError(error) {
  if (error.code === 'EACCES' || error.code === 'EPERM')
    return Error('无法访问游戏数据目录，请手动选择缓存文件或 ZIP');
  if (error.code === 'ENOENT' || error.code === 'EBUSY')
    return Error('缓存文件发生变化，请稍后重新读取');
  if (error.code || !/^\p{Script=Han}/u.test(error.message))
    return Error('未能读取游戏缓存，请手动选择地形文件或 ZIP');
  return error;
}

// Only the main process supplies this location. Neither the page nor an
// imported file can request arbitrary paths. No directory choice is retained.
async function readGameTerrain(
  dialog,
  parent,
  { platform = process.platform, home = homedir() } = {},
) {
  const { gamePath, checkSelection, islandHeader } = await import('../core/cache/schema.js');
  const { cacheTable } = await import('../core/cache/read.js');
  try {
    const path = locations[platform];
    const root = path && join(await realpath(home), path);
    let entries = root && (await directory(root)) ? await findFiles(root, gamePath) : [];
    if (!entries.length) {
      const selected = await dialog.showOpenDialog(parent, {
        title: '选择包含 SceneCache、BlockTerrainInfo、Navmesh 的游戏数据目录',
        buttonLabel: '读取地形',
        properties: ['openDirectory'],
      });
      if (selected.canceled || !selected.filePaths.length) return null;
      const choice = selected.filePaths[0];
      if (!(await directory(choice))) throw Error('未找到游戏数据目录');
      entries = await findFiles(choice, gamePath);
    }
    checkSelection(entries);
    return cacheTable(await readSnapshot(entries, islandHeader), entries);
  } catch (error) {
    throw publicError(error);
  }
}

module.exports = { readGameTerrain };
