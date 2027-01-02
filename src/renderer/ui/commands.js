// Command IDs normally match the button they invoke. The same descriptions
// drive the command finder, menu hints and the shortcut reference.
export const commands = {
  openCommands: ['查找命令', '⌘K', '搜索 工具'],
  newProject: ['新建项目', '⌘N', '空白岛屿 随机地形'],
  importButton: ['打开导入菜单', '', '导入文件'],
  openPlan: ['打开项目', '⌘O', '导入完整项目 mobuild'],
  importTerrain: [
    '导入游戏地形',
    '',
    '新建项目 导入地形 地形导入 缓存 ZIP CSV V3 住宅 导入布局 缓存对比',
  ],
  recentProjects: ['最近打开的项目'],
  exampleProject: ['打开林湾岛示例', '', '蔷薇水庭 教程'],
  showWelcome: ['欢迎页', '', '启动页 版本'],
  save: ['保存项目', '⌘S'],
  saveAs: globalThis.moDesktop?.projects
    ? ['另存为', '⇧⌘S']
    : ['打开导出菜单', '⇧⌘S', '项目 mobuild 图片 PNG 组件 mopart 下载 另存为'],
  renameProject: ['重命名项目'],
  closeProject: ['关闭项目', '⌘W'],
  newBoard: ['新建蓝图'],
  duplicateBoard: ['复制蓝图'],
  renameBoard: ['重命名蓝图'],
  newLayer: ['新建图层', '⇧⌘N'],
  expandLibrary: ['展开或还原组件库', '', '组件面板 小栖地'],
  expandLayers: ['展开或还原图层面板', 'F7', '步骤'],
  activeLayer: ['定位当前图层', '', '图层与步骤'],
  placedTab: ['查看已放置组件', '', '定位 移动 复制 实例'],
  capturePart: ['框选创建组件', '⇧⌘B'],
  importPart: ['导入组件', '', 'mopart'],
  findPart: ['搜索组件库', '', '小栖地 蔷薇水庭 林间喷泉 作者'],
  undo: ['撤销', '⌘Z'],
  redo: ['重做', '⇧⌘Z'],
  '2d': ['2D 蓝图', '2', '二维 平面'],
  '3d': ['3D 视图', '3', '三维'],
  projection3: ['切换正交与透视（3D）', '5', '投影 视角 相机 近大远小'],
  goTo: ['按坐标定位', '⌘J', '跳转 X Z'],
  fit: ['适合窗口', '0', '全岛 复位'],
  toggleGrid: ['显示或隐藏网格', 'G', '格网'],
  extent: ['绘制范围', '', '画布 整张地图 内陆 沙滩'],
  editTab: ['显示岛建工具', '', '笔宽 材质 属性面板'],
  displayOptions: ['画布设置', '', '显示选项 视图 山体轮廓 地名 边界 网格 取景 高度比例'],
  baseTerrain: ['原地形与层高标记', '', '底图 使用原地形'],
  altitude: ['指定层高', '', '山体 高度 地基'],
  fixedButton: ['调整固定用地', '', '广场 锁定'],
  toggleProjects: ['显示或隐藏项目面板', '⌘1', '蓝图 组件库 图层'],
  menu: ['显示或隐藏属性面板', '⌘\\', '侧栏'],
  items: ['物品模式', '', '家具 摆放 建筑'],
  openItems: ['搜索家具和建筑', '', '物品库 家具库'],
  road: ['路面模式', '', '道路 铺路'],
  stamp: ['盖印花', '', '路面 印花'],
  zone: ['画分区', '', '路面 分区'],
  mountain: ['山体模式', '', '地形 层高 升高'],
  river: ['河流模式', '', '挖河 水域 瀑布'],
  multiTool: ['框选家具', 'V', '多选 编组'],
  trim: ['修边', 'Shift+3', '切角 圆弧 斜边'],
  inspect: ['查看施工检查', '', '冲突 地基 提醒'],
  toggleLoads: ['显示或隐藏区域负荷', '', '区块 上限'],
  buildGuide: ['分步建设', '', '施工 步骤 建设器'],
  agentButton: ['AI 方案', '', '任务 导入 导出 JSON'],
  png: ['导出 PNG', '⌘E', '图片 施工图'],
  exportPetit: ['导出谷地工坊地形', '', 'PetitMaker v3 禾夏 JSON BetterPP'],
  importPetit: ['导入谷地工坊地形', '', 'PetitMaker v3 禾夏 JSON BetterPP 新蓝图'],
  importAgent: ['导入 AI 方案', '', '导入方案 粘贴 JSON 预览'],
  importWater: ['导入水体实测', '', '水体生态 读回 记录 实景 JSON'],
  dbImport: ['导入物品库备份', '', '本地库 恢复 家具 JSON'],
  appearance: ['外观与主题', '⌘,', '设置 偏好 配色 深色 浅色 间距 导入 导出'],
  importTheme: ['导入主题', '', '外观主题 配色 JSON'],
  shortcuts: ['快捷键', '?', '键盘'],
  help: ['帮助', 'F1', '使用说明 操作指南'],
};

export function formatKeys(value, mac) {
  return mac
    ? value
    : value
        .replaceAll('⇧⌘', 'Ctrl+Shift+')
        .replace(/⌘(?=[A-Z0-9,\\])/gi, 'Ctrl+')
        .replaceAll('⌘', 'Ctrl')
        .replaceAll('⌥', 'Alt');
}

// The canvas, furniture and layer handlers own context-dependent keys.
const shortcuts = new Map(
  Object.entries(commands)
    .filter(([id, [, key]]) => key && !['undo', 'redo', 'multiTool', 'trim'].includes(id))
    .map(([id, [, key]]) => [key, id]),
);
shortcuts.set('⌘0', 'fit');

export function shortcutAction(event) {
  const modified = event.ctrlKey || event.metaKey;
  const prefix = modified ? (event.shiftKey ? '⇧⌘' : '⌘') : '';
  return shortcuts.get(prefix + event.key.normalize('NFKC').toUpperCase());
}
