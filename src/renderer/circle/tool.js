export const circleTool = 8;
export const circlePen = 4;
export const circleHint = '单击放圆，按住圆心向外拖动调大小　[ ] 调直径';

export function usesCircle(state) {
  if (state.draft || state.review || state.selecting) return false;
  if (state.mode === 'items' || state.action === 'move' || state.action === 'trim') return false;
  return state.in3D ? !state.orbit && state.preview?.circle() : state.tool === circleTool;
}

export function circleType({ width, connectivity }) {
  if (!width) return '实心圆';
  return connectivity === 8 ? '八连通圆环' : '四连通圆环';
}

export function circleName(shape) {
  const { diameter, width } = shape;
  return (
    circleType(shape) + ' · 直径 ' + diameter + ' 格' + (width ? ' · 环宽 ' + width + ' 格' : '')
  );
}

export function circleMetric({ x, z, diameter, count }) {
  return '圆心 X ' + x + '  Z ' + z + '　直径 ' + diameter + ' 格　共 ' + count + ' 格';
}
