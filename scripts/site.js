import { lstatSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { root } from './paths.js';

// The local server and the publisher share one allowlist. Never enumerate a source directory.
const assets = [
  'index.html',
  'home.css',
  'home.js',
  'mark.svg',
  'planning.svg',
  'island.svg',
  'share.png',
  'features.webp',
  'welcome.webp',
  'plan.webp',
  'garden.webp',
  'steps.webp',
];
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function asset(name) {
  const parts =
    name === 'welcome.webp' ? ['ver_img', 'Lets_plan_1p3_b.webp'] : ['src', 'home', name];
  let path = root;
  let stat;
  for (const part of parts) {
    path = join(path, part);
    stat = lstatSync(path);
    if (stat.isSymbolicLink()) throw Error('站点资源不能是符号链接 ' + path);
  }
  if (!stat.isFile()) throw Error('站点资源必须是普通文件 ' + path);
  return readFileSync(path);
}

export function sitePages({ html, license }) {
  const pages = new Map([
    ['/app/', { file: 'app/index.html', type: types['.html'], body: html }],
    ['/LICENSE', { file: 'LICENSE', type: 'text/plain; charset=utf-8', body: license }],
  ]);
  for (const file of assets) {
    pages.set(file === 'index.html' ? '/' : '/' + file, {
      file,
      type: types[extname(file)],
      // Keep preview refreshes live. The publisher takes a snapshot before uploading.
      get body() {
        return asset(file);
      },
    });
  }
  return pages;
}

export function siteSnapshot(workbench) {
  const pages = sitePages(workbench);
  const files = new Map();
  for (const [url, { file, type, body }] of pages) {
    if (!type || !body.length) throw Error('站点资源无效 ' + file);
    files.set(url, { file, type, body: Buffer.from(body) });
  }
  const app = files.get('/app/').body;
  const home = files.get('/').body;
  if (!app.includes('id="welcomeHome" href="../"') || !app.includes('?example=linwan'))
    throw Error('缺少配套工作台，请先运行 npm run web -- --home。');
  if (!app.includes(files.get('/LICENSE').body)) throw Error('工作台缺少完整许可。');
  if (!home.includes('href="app/"') || !home.includes('href="app/?example=linwan"'))
    throw Error('缺少工作台或示例入口。');
  return files;
}
