const { writeFile } = require('node:fs/promises');
const { extname } = require('node:path');

const formats = {
  mopart: '蓝图组件',
  png: 'PNG 图片',
  json: 'Agent 任务',
};

// The renderer suggests a basename. Only the native dialog supplies a write path.
async function saveFile(dialog, parent, name, bytes) {
  if (
    typeof name !== 'string' ||
    name.length > 180 ||
    !/^莫建(?:-[^\\/:*?"<>|\p{Cc}]+)?\.(mopart|png|json)$/u.test(name) ||
    !(bytes instanceof ArrayBuffer) ||
    bytes.byteLength === 0 ||
    bytes.byteLength > 64 * 1024 * 1024
  ) {
    throw Error('文件名、格式或大小无效');
  }
  const extension = extname(name).slice(1);
  const format = name === '莫建-主题.json' ? '外观主题' : formats[extension];
  const { canceled, filePath } = await dialog.showSaveDialog(parent, {
    title: name.startsWith('莫建-物品库-') ? '导出物品库备份' : '保存' + format,
    defaultPath: name,
    filters: [{ name: format, extensions: [extension] }],
  });
  if (canceled || !filePath) return false;
  if (extname(filePath).toLowerCase() !== '.' + extension)
    throw Error('请保留 .' + extension + ' 扩展名');
  await writeFile(filePath, new Uint8Array(bytes));
  return true;
}

// File-system errors may contain both the source and destination paths.
// Pass only known error codes or the application's own validation messages to IPC.
async function fileOperation(action) {
  try {
    return await action();
  } catch (error) {
    if (!error.code && !error.path && !error.dest && /^\p{Script=Han}/u.test(error.message))
      throw error;
    const known = ['EACCES', 'EPERM', 'EROFS', 'ENOSPC', 'ENOENT', 'EBUSY', 'ENAMETOOLONG'];
    // eslint-disable-next-line preserve-caught-error
    throw Error(known.includes(error.code) ? error.code : '请检查文件和所在文件夹后重试。');
  }
}

module.exports = { saveFile, fileOperation };
