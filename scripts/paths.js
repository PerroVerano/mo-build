import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const root = resolve(import.meta.dirname, '..');
export const dist = resolve(root, 'dist');
export const page = resolve(dist, '莫建.html');
export const kit = resolve(dist, '莫建Agent');
export const kitZip = resolve(dist, '莫建-Agent工具包.zip');
export const examples = ['任务-全岛.json', '任务-西北水庭.json', '示例-西北水庭.json'];
export const kitFiles = ['README.md', 'island.cjs', ...examples];
export const outputs = [
  page,
  kitZip,
  kitZip + '.tmp',
  ...kitFiles.map((name) => resolve(kit, name)),
];
export const web = resolve(dist, 'web');
export const webPage = resolve(web, 'index.html');
export const webLicense = resolve(web, 'LICENSE');

function checkPaths(paths) {
  for (const path of paths) {
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
      throw Error('构建目标不能是符号链接 ' + path);
  }
}

// Refuse to overwrite an exported plan even if it was saved under the build filename.
function checkPage(file) {
  if (
    existsSync(file) &&
    !readFileSync(file, 'utf8').includes('name="mobuild-app" content="project"')
  )
    throw Error(file + ' 可能是个人方案。请先移到其他位置，原文件已保留。');
}

export function checkOutputs() {
  checkPaths([dist, kit, ...outputs]);
  checkPage(page);
}

// Refuse to publish a directory containing an unrelated file, even a hidden one.
export function checkWebOutputs({ cleaning = false } = {}) {
  checkPaths([dist, web, webPage, webLicense]);
  if (!existsSync(web)) return;
  if (!cleaning && readdirSync(web).some((name) => !['index.html', 'LICENSE'].includes(name)))
    throw Error('dist/web 内有其他文件。请先移出，避免一并发布。');
  checkPage(webPage);
  if (
    existsSync(webLicense) &&
    !readFileSync(webLicense).equals(readFileSync(resolve(root, 'LICENSE')))
  )
    throw Error('dist/web/LICENSE 与项目许可不同，请先移出原文件。');
}
