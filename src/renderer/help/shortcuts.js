import { commands } from '../ui/commands.js';
import { mapTools } from '../ui/tools.js';

const rows = (...ids) => ids.map((id) => commands[id].slice(0, 2));
function tool(icon) {
  const { label, key, pen } = mapTools.find((item) => item.icon === icon);
  return [pen === undefined ? label + '（2D）' : label, key];
}
export const shortcuts = [
  [
    '常用操作',
    'keyboard',
    [
      ...rows('openCommands', 'appearance', 'help', 'shortcuts', 'undo', 'redo', 'save', 'png'),
      ['取消当前操作', 'Esc'],
    ],
  ],
  [
    '项目与面板',
    'sheet',
    [
      ...rows('newProject', 'openPlan', 'save', 'saveAs', 'closeProject'),
      ['下一个项目', 'Ctrl+Tab'],
      ['上一个项目', 'Ctrl+Shift+Tab'],
      ...rows('toggleProjects', 'menu'),
      ['在画布上切换属性面板', 'Tab'],
    ],
  ],
  [
    '画布与视图',
    'move',
    [
      ...rows('2d', '3d', 'projection3', 'fit', 'goTo', 'toggleGrid'),
      ['缩小 / 放大', '−', '+'],
      ['画布快捷菜单', '右键单击'],
      ['平移', '右键拖动', '空格 + 左键拖动'],
      tool('hand'),
      ['3D 旋转视角', '中键拖动', '⌥ + 左键拖动'],
      ['3D 指南针', '拖动旋转', '单击回正'],
    ],
  ],
  [
    '绘图工具',
    'brush',
    [
      tool('brush'),
      tool('line'),
      ['水平或竖直线（2D）', 'Shift + 拖动'],
      tool('rect'),
      tool('circle'),
      ['调笔宽或圆的直径', '[', ']'],
      tool('eraser'),
      tool('dropper'),
      tool('text'),
      tool('ruler'),
      ['绘制 / 清除', 'Shift+1', 'Shift+2'],
      ...rows('trim'),
      ['移动物品', 'Shift+4'],
    ],
  ],
  [
    '物品与台面',
    'cube',
    [
      ['旋转', 'E'],
      ['放置或定位', 'F'],
      ['收回', 'R'],
      ...rows('multiTool'),
      ['增减选择', 'Shift + 单击或拖动'],
      ['全选', '⌘A'],
      ['复制选中物品', '⌘D'],
      ['编组', '⌘G'],
      ['取消编组', '⇧⌘G'],
      ['微调台面摆件', '方向键'],
    ],
  ],
  [
    '批量摆放家具',
    'marquee',
    [
      ['移动选中家具', 'M'],
      ['旋转', 'E'],
      ['移动半格', '方向键'],
      ['移动一格', 'Shift + 方向键'],
      ['确认摆放', 'Enter'],
      ['删除选中家具', 'Delete', '退格键'],
    ],
  ],
  [
    '图层与步骤',
    'layers',
    [
      ...rows('newLayer', 'expandLayers'),
      ['只看此层', '⌥ + 单击眼睛'],
      ['连选步骤', 'Shift + 单击'],
      ['多选步骤', '⌘ + 单击'],
      ['焦点在步骤时全选本层步骤', '⌘A'],
      ['重命名图层或步骤', 'F2'],
      ['删除所选步骤', 'Delete', '退格键'],
    ],
  ],
  [
    '组件预览',
    'part',
    [
      ...rows('capturePart'),
      ['复制选中的组件', '⌘D'],
      ['旋转组件', 'E', 'R'],
      ['移动一格', '方向键'],
      ['移动十格', 'Shift + 方向键'],
      ['放置组件和小栖地', 'F', 'Enter'],
      ['取消放置', 'Esc'],
    ],
  ],
  [
    '分步建设',
    'build',
    [
      ['上一步 / 下一步', '←', '→'],
      ['上一区段 / 下一区段', '[', ']'],
      ['缩小 / 放大', '−', '+'],
      ['定位当前步骤', '0'],
      ['返回工作台', 'Esc'],
    ],
  ],
];
