const { app, BrowserWindow, dialog, ipcMain, protocol, session, shell } = require('electron');
const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { saveFile, fileOperation } = require('./save.cjs');
const { projectFiles } = require('./projects.cjs');
const { readGameTerrain } = require('./game.cjs');

const entry = 'mobuild://app/index.html';
const repository = 'https://github.com/PerroVerano/mo-build';
const welcomeLinks = new Set([repository, repository + '/blob/main/LICENSE']);
protocol.registerSchemesAsPrivileged([
  { scheme: 'mobuild', privileges: { standard: true, secure: true } },
]);

function installWorkbench(nativeDialog = dialog, terrainLocation, itemHome) {
  protocol.handle('mobuild', async (request) => {
    if (request.url !== entry || request.method !== 'GET')
      return new Response(null, { status: 404 });
    const html = await readFile(resolve(__dirname, '../../dist/莫建.html'));
    return new Response(html, {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  });
  const browser = session.defaultSession;
  const allow = (contents, permission) =>
    permission === 'clipboard-sanitized-write' && contents?.getURL() === entry;
  browser.setPermissionRequestHandler((contents, permission, reply) =>
    reply(allow(contents, permission)),
  );
  browser.setPermissionCheckHandler(allow);
  browser.on('will-download', (event) => event.preventDefault());
  const windows = new WeakMap();
  function parentOf(event) {
    const parent = BrowserWindow.fromWebContents(event.sender);
    if (!parent || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== entry)
      throw Error('无效的文件请求');
    return parent;
  }
  ipcMain.handle('workbench:save', (event, name, bytes) =>
    fileOperation(() => saveFile(nativeDialog, parentOf(event), name, bytes)),
  );
  const store = import('../items/file.js').then(({ itemStore }) => itemStore(itemHome));
  let savingItems = false;
  // File errors must not disclose profile paths to the page.
  ipcMain.handle('items:read', async (event) => {
    parentOf(event);
    try {
      return await (await store).read();
    } catch {
      throw Error('本地物品库无法读取，请重新生成或导入');
    }
  });
  ipcMain.handle('items:write', async (event, text) => {
    parentOf(event);
    if (savingItems) throw Error('物品库正在保存，请稍后重试');
    savingItems = true;
    try {
      await (await store).write(text);
    } catch (e) {
      if (!e.code && /^新物品库/.test(e.message)) throw e;
      // Never forward a filesystem error (including its cause) across the bridge.
      // eslint-disable-next-line preserve-caught-error
      throw Error('未能保存物品库，请检查文件内容和本机写入权限');
    } finally {
      savingItems = false;
    }
  });
  const reading = new WeakSet();
  ipcMain.handle('terrain:read', async (event) => {
    const parent = parentOf(event);
    if (reading.has(parent)) throw Error('正在读取游戏地形，请稍后重试');
    reading.add(parent);
    try {
      return await readGameTerrain(nativeDialog, parent, terrainLocation);
    } finally {
      reading.delete(parent);
    }
  });
  function projectChannel(command, handle) {
    ipcMain.handle('project:' + command, (event, ...args) => {
      const parent = parentOf(event);
      if (!windows.has(parent)) {
        windows.set(parent, projectFiles(nativeDialog, app.getPath('userData')));
        event.sender.once('did-start-navigation', () => windows.delete(parent));
      }
      return fileOperation(() => handle(windows.get(parent), parent, ...args));
    });
  }
  projectChannel('open', (files, parent, id) => files.pick(parent, id));
  projectChannel('save', (files, parent, ...args) => files.save(parent, ...args));
  projectChannel('list', (files) => files.list());
  projectChannel('remember', (files, _parent, id) => files.remember(id));
  projectChannel('release', (files, _parent, id) => files.release(id));
}

async function openWindow({ show = true } = {}) {
  const win = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 800,
    minHeight: 560,
    show: false,
    backgroundColor: '#1e232d',
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 17, y: 5 } }
      : {}),
    webPreferences: {
      preload: resolve(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  });
  const contents = win.webContents;
  contents.setWindowOpenHandler(({ url }) => {
    if (contents.getURL() === entry && welcomeLinks.has(url)) {
      shell.openExternal(url).catch(() => {
        dialog.showErrorBox('无法打开浏览器', '请在浏览器中打开 ' + url);
      });
    }
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.on('will-prevent-unload', (event) => {
    const answer = dialog.showMessageBoxSync(win, {
      type: 'warning',
      message: '要放弃所有项目中未保存的修改吗？',
      detail: '选择「继续编辑」可返回工作台保存项目。',
      buttons: ['继续编辑', '放弃修改'],
      defaultId: 0,
      cancelId: 0,
    });
    if (answer === 1) event.preventDefault();
  });
  await win.loadURL(entry);
  if (show) win.show();
  return win;
}
module.exports = { installWorkbench, openWindow };
