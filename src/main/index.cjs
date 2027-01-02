const { app, BrowserWindow, Menu } = require('electron');
const { installWorkbench, openWindow } = require('./workbench.cjs');

function action(label, command, accelerator) {
  return {
    label,
    accelerator,
    click: (_item, win) => win?.webContents.send('workbench:command', command),
  };
}

function desktopMenu() {
  const separator = { type: 'separator' };
  const mac = process.platform === 'darwin';
  return Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    {
      label: '文件',
      submenu: [
        action('新建项目…', 'newProject', 'CmdOrCtrl+N'),
        action('打开项目…', 'openPlan', 'CmdOrCtrl+O'),
        action('最近打开…', 'recentProjects'),
        action('打开林湾岛示例', 'exampleProject'),
        action('关闭项目', 'closeProject', 'CmdOrCtrl+W'),
        separator,
        action('保存项目', 'save', 'CmdOrCtrl+S'),
        action('另存为…', 'saveAs', 'CmdOrCtrl+Shift+S'),
        action('重命名项目…', 'renameProject'),
        separator,
        {
          label: '导入',
          submenu: [
            action('完整项目…', 'openPlan'),
            action('游戏地形…', 'importTerrain'),
            separator,
            action('谷地工坊地形…', 'importPetit'),
            action('组件…', 'importPart'),
            action('AI 方案…', 'importAgent'),
            action('水体实测…', 'importWater'),
            separator,
            action('物品库备份…', 'dbImport'),
            action('外观主题…', 'importTheme'),
          ],
        },
        action('导出 PNG…', 'png', 'CmdOrCtrl+E'),
        action('导出谷地工坊地形…', 'exportPetit'),
        separator,
        { role: 'close', accelerator: 'CmdOrCtrl+Shift+W' },
        ...(!mac ? [{ role: 'quit' }] : []),
      ],
    },
    {
      label: '编辑',
      submenu: [
        action('查找命令…', 'openCommands', 'CmdOrCtrl+K'),
        separator,
        action('撤销', 'undo', 'CmdOrCtrl+Z'),
        action('重做', 'redo', 'CmdOrCtrl+Shift+Z'),
        separator,
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        separator,
        action('AI 方案…', 'agentButton'),
      ],
    },
    {
      label: '蓝图',
      submenu: [
        action('新建蓝图…', 'newBoard'),
        action('复制蓝图…', 'duplicateBoard'),
        separator,
        action('新建图层…', 'newLayer', 'CmdOrCtrl+Shift+N'),
        action('展开或收起图层面板', 'expandLayers', 'F7'),
        separator,
        action('框选创建组件', 'capturePart', 'CmdOrCtrl+Shift+B'),
        action('项目、图层与组件库', 'toggleProjects', 'CmdOrCtrl+1'),
      ],
    },
    {
      label: '视图',
      submenu: [
        action('2D 蓝图', '2d'),
        action('3D 视图', '3d'),
        separator,
        action('适合窗口', 'fit', 'CmdOrCtrl+0'),
        action('按坐标定位…', 'goTo', 'CmdOrCtrl+J'),
        action('显示或隐藏网格', 'toggleGrid'),
        action('显示或隐藏属性面板', 'menu', 'CmdOrCtrl+\\'),
        separator,
        action('外观与主题…', 'appearance', 'CmdOrCtrl+,'),
        { role: 'togglefullscreen' },
        ...(!app.isPackaged ? [separator, { role: 'reload' }, { role: 'toggleDevTools' }] : []),
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(mac ? [separator, { role: 'front' }] : []),
      ],
    },
    { label: '帮助', submenu: [action('快捷键', 'shortcuts'), action('操作指南', 'help', 'F1')] },
  ]);
}

app.setName('MoBuild');
app
  .whenReady()
  .then(async () => {
    installWorkbench();
    Menu.setApplicationMenu(desktopMenu());
    await openWindow();
    app.on('activate', () => {
      if (!BrowserWindow.getAllWindows().length) openWindow().catch(console.error);
    });
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
