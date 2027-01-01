import { circlePen } from '../circle/tool.js';

export const placementHint = '单击放置　E 旋转　Esc 取消';

// The order matches state.tool. The pen field identifies the shared stroke
// used by both views. Other 2D tools have no 3D counterpart.
export const mapTools = [
  { label: '画笔', key: 'B', icon: 'brush', aliases: '自由绘制', pen: 0 },
  { label: '矩形', key: 'R', icon: 'rect', aliases: '长方形 方块', pen: 2 },
  { label: '橡皮', key: 'E', icon: 'eraser', aliases: '擦除 清除', pen: 3 },
  { label: '文字标注', key: 'T', icon: 'text', aliases: '添加文字 标签' },
  { label: '量距', key: 'M', icon: 'ruler', aliases: '测量 测距 尺子' },
  { label: '平移', key: 'H', icon: 'hand', aliases: '拖动画布 抓手' },
  { label: '吸管', key: 'I', icon: 'dropper', aliases: '取色 取样' },
  { label: '直线', key: 'L', icon: 'line', aliases: '画线', pen: 1 },
  { label: '圆形', key: 'C', icon: 'circle', aliases: '画圆 实心圆 圆环', pen: circlePen },
];
export const pens = mapTools.filter((tool) => tool.pen !== undefined).sort((a, b) => a.pen - b.pen);

// The editor keeps a stable tool index. The order in the DOM is the order
// a keyboard user encounters the controls, including the shape group.
export const toolbar = [
  'brush',
  'rect',
  'line',
  'circle',
  'eraser',
  'dropper',
  'text',
  'ruler',
  'hand',
].map((icon) => mapTools.find((tool) => tool.icon === icon));

export function mountTools(document) {
  for (const [id, tools] of [
    ['toolbox', toolbar],
    ['pens3', pens],
  ]) {
    const group = document.getElementById(id);
    for (const { label, key, icon } of tools) {
      const button = document.createElement('button');
      button.title = label + ' (' + key + ')';
      if (id === 'toolbox') button.dataset.icon = icon;
      else button.textContent = label;
      group.append(button);
    }
  }
}
