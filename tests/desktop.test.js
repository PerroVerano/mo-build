import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { withTempDir } from '../scripts/electron.js';
import { saveFile, fileOperation } from '../src/main/save.cjs';

test('主进程只使用保存框确认的路径，拒绝目录穿越和更改后缀', async () => {
  await withTempDir(async (dir) => {
    let called = 0;
    const name = '莫建-庭院.mopart',
      data = new TextEncoder().encode('测试').buffer;
    const filePath = join(dir, '庭院.mopart');
    const dialog = {
      showSaveDialog: async () => {
        called++;
        return { filePath };
      },
    };
    await assert.rejects(saveFile(dialog, null, '../' + name, data), /文件名/);
    await assert.rejects(saveFile(dialog, null, name, new ArrayBuffer(0)), /大小/);
    assert.equal(called, 0);
    await assert.rejects(saveFile(dialog, null, '莫建-3D.png', data), /扩展名/);
    assert.equal(existsSync(filePath), false);
    assert.equal(await saveFile(dialog, null, name, data), true);
    assert.equal(readFileSync(filePath, 'utf8'), '测试');
  });
});

test('项目和导出文件的系统错误不把原始路径传给页面', async () => {
  for (const code of ['ENOENT', 'EIO']) {
    const original = Object.assign(Error('无法移动 /private/示例.mobuild'), {
      code,
      path: '/private/示例.mobuild',
      dest: '/private/临时文件',
    });
    await assert.rejects(
      fileOperation(() => Promise.reject(original)),
      (error) => {
        assert.equal(error.message, code === 'ENOENT' ? code : '请检查文件和所在文件夹后重试。');
        assert.equal(error.cause, undefined);
        assert.equal(error.path, undefined);
        assert.equal(error.dest, undefined);
        return true;
      },
    );
  }
  await assert.rejects(
    fileOperation(() => {
      throw Error('文件已在外部修改');
    }),
    /文件已在外部修改/,
  );
});

test('临时运行目录在失败后也会移除', async () => {
  let path;
  await assert.rejects(
    withTempDir(async (work) => {
      path = work;
      throw Error('模拟退出');
    }),
    /模拟退出/,
  );
  assert.match(path, /work\.noindex$/);
  assert.equal(existsSync(path), false);
});

test('清理脚本跳过个人文件，同名方案会阻止清理', async () => {
  await withTempDir(async (dir) => {
    const { mkdirSync, copyFileSync, writeFileSync } = await import('node:fs');
    const { spawnSync } = await import('node:child_process');
    const { root } = await import('../scripts/paths.js');
    const scripts = join(dir, 'scripts');
    const dist = join(dir, 'dist');
    mkdirSync(scripts);
    mkdirSync(dist);
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
    for (const name of ['clean.js', 'paths.js'])
      copyFileSync(join(root, 'scripts', name), join(scripts, name));
    const run = () =>
      spawnSync(process.execPath, [join(scripts, 'clean.js')], { encoding: 'utf8' });
    const target = join(dist, '莫建.html'),
      personal = join(dist, '个人方案.html');
    writeFileSync(target, '个人方案');
    writeFileSync(personal, 'original');
    assert.match(run().stderr, /个人方案/);
    assert.ok(existsSync(target));
    writeFileSync(target, '<meta name="mobuild-app" content="project">');
    assert.equal(run().status, 0);
    assert.equal(existsSync(target), false);
    assert.equal(readFileSync(personal, 'utf8'), 'original');
  });
});

test('桌面项目关联只来自系统对话框，保存、另存、最近记录、冲突检测和取消互相独立', async () => {
  const { projectFiles } = await import('../src/main/projects.cjs');
  const { writeFileSync } = await import('node:fs');
  await withTempDir(async (dir) => {
    let count = 0,
      cancel = true,
      path = join(dir, '海岛.mobuild');
    const native = {
      async showSaveDialog() {
        count++;
        return { canceled: cancel, filePath: path };
      },
      async showOpenDialog() {
        return { canceled: cancel, filePaths: [path] };
      },
    };
    const tabs = projectFiles(native, dir);
    const data = (n) =>
      new TextEncoder().encode(JSON.stringify({ format: 'mobuild.project/2', n })).buffer;
    assert.equal(await tabs.pick(null), null);
    assert.equal(await tabs.save(null, '我的岛', data(0), null, false), null);
    assert.deepEqual(await tabs.list(), []);
    cancel = false;
    await assert.rejects(tabs.save(null, '../出界', data(1), null, false), /无效/);
    await assert.rejects(tabs.save(null, '海岛', data(1), path, false), /失效/);
    await assert.rejects(tabs.pick(null, path), /重新选择/);
    const first = await tabs.save(null, '海岛', data(1), null, false);
    await tabs.save(null, '海岛', data(2), first.id, false);
    assert.equal(count, 2);
    assert.equal(JSON.parse(readFileSync(path, 'utf8')).n, 2);
    assert.deepEqual(await tabs.pick(null), { id: first.id });
    const original = path;
    path = join(dir, '另存.mobuild');
    await tabs.save(null, '我的岛', data(3), first.id, true);
    assert.equal(JSON.parse(readFileSync(original, 'utf8')).n, 2);
    assert.equal(JSON.parse(readFileSync(path, 'utf8')).n, 3);
    const recent = await tabs.list();
    assert.deepEqual(
      recent.map((v) => v.name),
      ['另存.mobuild', '海岛.mobuild'],
    );
    const second = await tabs.pick(null, recent[1].id);
    assert.equal(JSON.parse(second.text).n, 2);
    await assert.rejects(tabs.save(null, '海岛', data(4), second.id, true), /另一个项目/);
    writeFileSync(path, '外部内容');
    await assert.rejects(tabs.save(null, '海岛', data(5), first.id, false), /其他窗口/);
    assert.equal(readFileSync(path, 'utf8'), '外部内容');
    tabs.release(second.id);
    await assert.rejects(tabs.save(null, '海岛', data(5), second.id, false), /失效/);
    const reopen = projectFiles(native, dir);
    const rows = await reopen.list();
    assert.equal(rows.length, 2);
    const reopened = await reopen.pick(null, rows[1].id);
    assert.equal(JSON.parse(reopened.text).n, 2);
  });
});

test('谷地工坊地形只新建 JSON，取消和重名时原文件不变', async () => {
  await withTempDir(async (dir) => {
    const name = '莫建-PetitMaker-禾夏-庭院-蓝图.json';
    const filePath = join(dir, '已有存档.json');
    let canceled = true;
    const dialog = {
      async showSaveDialog(_parent, options) {
        assert.deepEqual(options, {
          title: '导出谷地工坊地形',
          defaultPath: name,
          filters: [{ name: '谷地工坊地形', extensions: ['json'] }],
        });
        return { canceled, filePath };
      },
    };
    const save = (text) =>
      fileOperation(() => saveFile(dialog, null, name, new TextEncoder().encode(text).buffer));
    assert.equal(await save('取消'), false);
    assert.ok(!existsSync(filePath));
    canceled = false;
    assert.equal(await save('原存档'), true);
    await assert.rejects(save('另一个岛'), { message: '同名文件已存在，请另选新文件名。' });
    assert.equal(readFileSync(filePath, 'utf8'), '原存档');
  });
});

test('导出水体实测仅经原有 JSON 对话框，取消不落盘', async () => {
  const name = '莫建-水体实测.json';
  const dialog = {
    async showSaveDialog(parent, options) {
      assert.equal(options.title, '导出水体实测');
      assert.deepEqual(options.filters, [{ name: '水体实测', extensions: ['json'] }]);
      return { canceled: true };
    },
  };
  assert.equal(await saveFile(dialog, null, name, new TextEncoder().encode('{}').buffer), false);
});
