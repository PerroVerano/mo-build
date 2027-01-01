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

test('独立页面随附完整许可，不向外部链接发送来源地址', () => {
  const html = readFileSync(page, 'utf8');
  assert.ok(html.includes(readFileSync(join(root, 'LICENSE'), 'utf8')));
  assert.ok(html.includes('<meta name="referrer" content="no-referrer"'));
  assert.ok(html.includes('<meta name="mobuild-app" content="project"'));
  assert.ok(html.includes('莫建 MoBuild'));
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
