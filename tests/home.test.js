import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { previewPages } from '../scripts/preview.js';
import { siteSnapshot } from '../scripts/site.js';
import { page, root } from '../scripts/paths.js';

const site = await previewPages();
const home = site.get('/').body.toString();
const base = new URL('https://mobuild.app/');

test('预览首页无需运行脚本即可读到标题、关键功能、使用说明和工作台入口', () => {
  assert.match(home, /<title>[^<]*星布谷地岛屿规划器[^<]*MoBuild/);
  assert.match(home, /<meta\s+name="description"\s+content="[^"]*导入岛屿地形/);
  assert.ok(home.includes('<link rel="canonical" href="' + base.href + '"'));
  assert.equal(home.match(/<h1\b/g).length, 1);
  assert.match(home, /<h1\b[^>]*>[\s\S]*?星布谷地[\s\S]*?岛屿规划器[\s\S]*?<\/h1>/);
  for (const text of ['2D', '3D', '保真规划', '分步建设', '常见问题', '非官方', '本地保存'])
    assert.ok(home.includes(text), text);
  assert.ok(home.includes('href="app/"'));
  assert.ok(home.includes('href="app/?example=linwan"'));
  assert.match(home, /<img\s+class="world"\s+src="island\.svg"/);
  assert.equal(site.get('/island.svg').type, 'image/svg+xml');
  assert.doesNotMatch(site.get('/island.svg').body.toString(), /<image\b|data:image\/|<script\b/i);
  const data = JSON.parse(
    home.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1],
  );
  assert.equal(data.url, base.href);
  assert.equal(data['@type'], 'WebApplication');
  assert.equal(data.offers.price, '0');
  assert.doesNotMatch(home, /application\/octet-stream|id="welcomeDialog"|<canvas/);
});

test('本地预览按白名单提供资源，首页的锚点、视图选择和静态资源均有目标', () => {
  const ids = Array.from(home.matchAll(/\bid="([^"]+)"/g), ([, id]) => id);
  assert.equal(ids.length, new Set(ids).size);
  const paths = new Set(['/']);
  function check(ref) {
    const url = new URL(ref, base);
    if (url.origin !== base.origin) {
      assert.equal(url.origin, 'https://github.com');
      return;
    }
    if (url.hash) assert.ok(ids.includes(url.hash.slice(1)), ref);
    paths.add(url.pathname);
  }
  for (const [, ref] of home.matchAll(/(?:href|src)="([^"]+)"/g)) check(ref);
  check(home.match(/<meta property="og:image" content="([^"]+)"/)[1]);
  for (const [, target] of home.matchAll(/aria-controls="([^"]+)"/g))
    assert.ok(ids.includes(target), target);
  const css = site.get('/home.css').body.toString();
  for (const [, ref] of css.matchAll(/url\(['"]?([^'")]+)['"]?\)/g))
    if (!ref.startsWith('data:')) check(ref);
  assert.deepEqual(new Set(site.keys()), paths);
  for (const path of paths) {
    const entry = site.get(path);
    assert.ok(entry.type && entry.body.length, path);
  }
});

test('配套工作台提供返回首页的链接，离线版保留原入口', () => {
  const editor = site.get('/app/').body;
  const offline = readFileSync(page, 'utf8');
  assert.match(editor, /id="welcomeHome" href="\.\.\/" target="_blank" rel="noopener noreferrer"/);
  assert.match(editor, /\?example=linwan/);
  assert.doesNotMatch(offline, /welcomeHome|\?example=linwan/);
  assert.ok(offline.includes('<button type="button" role="link">宣传首页</button>'));
  assert.equal(site.get('/LICENSE').body, readFileSync(join(root, 'LICENSE'), 'utf8'));
});

test('正式站快照按预览中的公开路径发布，首页和工作台使用独立的目录入口', () => {
  const files = siteSnapshot({
    html: Buffer.from(site.get('/app/').body),
    license: Buffer.from(site.get('/LICENSE').body),
  });
  assert.deepEqual([...files.keys()], [...site.keys()]);
  assert.equal(files.get('/').file, 'index.html');
  assert.equal(files.get('/app/').file, 'app/index.html');
  assert.equal(new Set([...files.values()].map(({ file }) => file)).size, files.size);
  for (const [url, { file, type, body }] of files) {
    assert.equal('/' + file, url.endsWith('/') ? url + 'index.html' : url);
    assert.match(
      file,
      /^(?:app\/index\.html|index\.html|LICENSE|[a-z]+\.(?:svg|webp|png|css|js))$/,
    );
    assert.equal(type, site.get(url).type);
    assert.ok(Buffer.from(site.get(url).body).equals(body), url);
  }
});

test('正式发布拒绝缺少首页入口的独立版或缺少完整许可的工作台', () => {
  const license = site.get('/LICENSE').body;
  const html = site.get('/app/').body;
  assert.throws(() => siteSnapshot({ html: readFileSync(page), license }), /配套工作台/);
  assert.throws(() => siteSnapshot({ html: html.replace(license, ''), license }), /完整许可/);
});
