const { readFile, writeFile, rename, unlink, lstat, realpath } = require('node:fs/promises');
const { join, dirname, basename, extname, isAbsolute } = require('node:path');
const { randomUUID } = require('node:crypto');

const filters = [{ name: 'MoBuild 岛建项目', extensions: ['mobuild'] }];
const limit = 32 * 1024 * 1024;
const projectPath = (p) =>
  typeof p === 'string' && isAbsolute(p) && extname(p).toLowerCase() === '.mobuild';
function checkSize(bytes) {
  if (!bytes || bytes > limit) throw Error('项目为空或超过 32 MB');
}
async function info(path) {
  let stat;
  try {
    stat = await lstat(path, { bigint: true });
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  if (!stat.isFile()) throw Error('请选择普通的 .mobuild 项目文件');
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/');
}
async function replace(path, bytes, expected) {
  const tmp = join(dirname(path), '.mobuild-' + randomUUID() + '.tmp');
  try {
    await writeFile(tmp, bytes, { flag: 'wx' });
    if (expected !== undefined && (await info(path)) !== expected)
      throw Error('项目已在其他窗口修改或移动，请另存为新文件');
    await rename(tmp, path);
  } finally {
    await unlink(tmp).catch(() => {});
  }
}

// Paths never cross the preload bridge. Handles are issued by the main
// process and live only as long as the document that acquired them.
function projectFiles(dialog, profile) {
  const open = new Map(),
    recent = new Map();
  const history = join(profile, 'projects.json');
  let ready;
  function load() {
    return (ready ??= readFile(history, 'utf8')
      .then((text) => {
        const paths = JSON.parse(text);
        if (Array.isArray(paths))
          for (const path of paths.slice(0, 10))
            if (projectPath(path)) recent.set(randomUUID(), path);
      })
      .catch(() => {}));
  }
  function remember(path) {
    const next = [path, ...new Set(recent.values())]
      .filter((p, i) => !i || p !== path)
      .slice(0, 10);
    recent.clear();
    for (const value of next) recent.set(randomUUID(), value);
    // Losing recent-file preferences must never turn a completed save into an error.
    ready = ready.then(() => replace(history, JSON.stringify(next))).catch(() => {});
    return ready;
  }
  function opened(path) {
    return [...open].find(([, entry]) => entry.path === path);
  }
  async function list() {
    await load();
    return [...recent].map(([id, p]) => ({ id, name: basename(p), folder: basename(dirname(p)) }));
  }
  async function pick(parent, recentId) {
    await load();
    let path;
    if (recentId !== undefined) {
      path = recent.get(recentId);
      if (!path) throw Error('最近项目已更新，请重新选择');
    } else {
      const result = await dialog.showOpenDialog(parent, {
        title: '打开岛建项目',
        filters,
        properties: ['openFile'],
      });
      if (result.canceled || !result.filePaths.length) return null;
      path = result.filePaths[0];
    }
    if (!projectPath(path)) throw Error('请选择 .mobuild 项目');
    const version = await info(path);
    if (!version) throw Error('找不到项目，可能已移动或删除');
    path = await realpath(path);
    const previous = opened(path);
    if (previous) return { id: previous[0] };
    checkSize((await lstat(path)).size);
    const text = await readFile(path, 'utf8');
    if (version !== (await info(path))) throw Error('文件在读取时发生变化，请重新打开');
    const id = randomUUID();
    open.set(id, { path, version });
    return { id, text, name: basename(path) };
  }
  async function save(parent, name, bytes, id, as) {
    await load();
    if (
      typeof name !== 'string' ||
      !name ||
      name.length > 72 ||
      /[\\/:*?"<>|\p{Cc}]/u.test(name) ||
      !(bytes instanceof ArrayBuffer) ||
      typeof as !== 'boolean'
    )
      throw Error('项目名称或数据无效');
    checkSize(bytes.byteLength);
    const data = Buffer.from(bytes);
    if (JSON.parse(data.toString('utf8'))?.format !== 'mobuild.project/2')
      throw Error('需要 MoBuild 项目数据');
    const old = open.get(id);
    if (id != null && !old) throw Error('项目文件关联已失效，请重新打开');
    let path = old?.path,
      version = old?.version;
    if (!old || as) {
      const result = await dialog.showSaveDialog(parent, {
        title: as ? '项目另存为' : '保存项目',
        defaultPath: name + '.mobuild',
        filters,
      });
      if (result.canceled || !result.filePath) return null;
      path = result.filePath;
      if (!projectPath(path)) throw Error('请保留 .mobuild 扩展名');
      path = join(await realpath(dirname(path)), basename(path));
      const conflict = opened(path);
      if (conflict && conflict[0] !== id) throw Error('此文件已在另一个项目标签中打开');
      version = await info(path);
      if (old?.path === path && old.version !== version)
        throw Error('文件已在外部修改，请换一个文件名');
    }
    await replace(path, data, version);
    const handle = id ?? randomUUID();
    open.set(handle, { path, version: await info(path) });
    await remember(path);
    return { id: handle, name: basename(path) };
  }
  return {
    pick,
    list,
    save,
    release: (id) => open.delete(id),
    remember: (id) => {
      const entry = open.get(id);
      return entry ? remember(entry.path) : false;
    },
  };
}
module.exports = { projectFiles };
