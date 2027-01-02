import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withTempDir } from '../scripts/electron.js';
import { root, page } from '../scripts/paths.js';
import welcome from '../src/main/welcome.cjs';

test('独立页面随附完整许可，不向外部链接发送来源地址', () => {
  const html = readFileSync(page, 'utf8');
  assert.ok(html.includes(readFileSync(join(root, 'LICENSE'), 'utf8')));
  assert.ok(html.includes('<meta name="referrer" content="no-referrer"'));
  assert.ok(html.includes('<meta name="mobuild-app" content="project"'));
  assert.ok(html.includes('莫建 MoBuild'));
});

test('欢迎页内嵌 1.3-Beta 版本图，离线打开无需访问原稿', () => {
  const html = readFileSync(page, 'utf8');
  const art = readFileSync(join(root, 'ver_img/Lets_plan_1p3_b.webp'), 'base64');
  assert.ok(html.includes('src="data:image/webp;base64,' + art + '"'));
  assert.ok(!html.includes('Lets_plan_1p3_b.png'));
});

test('导入器反馈使用固定的 GitHub 草稿，带版本、区域定位和隐私提示', () => {
  const html = readFileSync(page, 'utf8');
  const issue = new URL(welcome.links.importFeedback);
  assert.equal(issue.origin + issue.pathname, 'https://github.com/PerroVerano/mo-build/issues/new');
  assert.deepEqual([...issue.searchParams.keys()], ['title', 'body']);
  assert.match(issue.searchParams.get('title'), /地形导入/);
  const body = issue.searchParams.get('body');
  assert.ok(body.includes('莫建 ' + welcome.version));
  assert.ok(body.includes('地形导入器 ' + welcome.importVersion));
  assert.match(body, /公开.*UID.*缓存.*导入包.*项目文件/);
  assert.match(body, /初始星系.*游戏版本.*导入方式.*ZIP.*CSV/s);
  assert.match(body, /问题区域坐标.*X \d+.*Z \d+/);
  assert.match(body, /导入结果.*报错.*复现步骤/s);
  assert.match(body, /局部截图.*莫建 2D.*莫建 3D.*游戏实景/s);
  assert.ok(issue.href.length < 2048, '控制外链长度，方便系统浏览器打开');
  assert.ok(html.includes('href="' + issue.href.replaceAll('&', '&amp;') + '"'));
});

test('网页发布目录拒绝额外文件、同名个人文件和符号链接，清理时保留其他内容', async () => {
  await withTempDir(async (dir) => {
    const scripts = join(dir, 'scripts');
    mkdirSync(scripts);
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
    for (const file of ['paths.js', 'clean.js'])
      copyFileSync(join(root, 'scripts', file), join(scripts, file));
    copyFileSync(join(root, 'LICENSE'), join(dir, 'LICENSE'));
    const { checkWebOutputs, web, webPage, webLicense } = await import(
      pathToFileURL(join(scripts, 'paths.js'))
    );
    checkWebOutputs();
    mkdirSync(web, { recursive: true });
    writeFileSync(webPage, '个人方案');
    assert.throws(() => checkWebOutputs(), /个人方案/);
    copyFileSync(page, webPage);
    writeFileSync(webLicense, '个人文件');
    assert.throws(() => checkWebOutputs(), /许可不同/);
    copyFileSync(join(root, 'LICENSE'), webLicense);
    checkWebOutputs();
    const extra = join(web, '我的岛.mobuild');
    writeFileSync(extra, '个人方案');
    assert.throws(() => checkWebOutputs(), /避免一并发布/);
    await import(pathToFileURL(join(scripts, 'clean.js')));
    assert.equal(readFileSync(extra, 'utf8'), '个人方案');
    assert.ok(!existsSync(webPage) && !existsSync(webLicense));
    if (process.platform !== 'win32') {
      symlinkSync(extra, webPage);
      assert.throws(() => checkWebOutputs({ cleaning: true }), /符号链接/);
    }
  });
});
