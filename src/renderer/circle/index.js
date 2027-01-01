import { circleAt, maxDiameter, minDiameter, maxRingWidth } from '../../core/circle.js';
import { usesFloor } from '../../core/grid.js';
import { circleType, usesCircle } from './tool.js';
import { attachSheet } from './sheet.js';

export function attachCircle(editor) {
  const { state, $, buttons, select, refresh, flash } = editor;
  const diameter = $('circleDiameter'),
    width = $('circleWidth');
  const show = attachSheet(editor);
  const locations = new WeakMap();
  let previousWidth = 1;
  function render() {
    const active = usesCircle(state);
    $('circlePanel').hidden = !active;
    if (!active) return;
    const { diameter: size, width: ring } = state.circle;
    select('circleMode', Number(!!ring));
    select('circleConnectivity', Number(state.circle.connectivity === 8));
    $('circleConnectivity').hidden = !ring;
    $('ringSize').hidden = !ring;
    diameter.min = ring ? 5 : 1;
    diameter.max = maxDiameter;
    diameter.value = size;
    width.min = 1;
    width.max = maxRingWidth(size);
    width.value = ring || 1;
    $('circleSmaller').disabled = size <= +diameter.min;
    $('circleLarger').disabled = size >= maxDiameter;
    $('circleThinner').disabled = ring <= 1;
    $('circleThicker').disabled = ring >= +width.max;
    const shape = circleAt({ x: 0, z: 0 }, state.circle);
    $('circleInfo').textContent = (size % 2 ? '格心' : '右上交点') + ' · ' + shape.count + ' 格';
    $('circleInfo').title =
      size % 2 ? '圆心在点击的格子中心' : '圆心在点击格的右上角，和偶数笔宽对齐';
  }
  function update(size, ring, connectivity = state.circle.connectivity) {
    if (state.drag || state.preview?.busy()) return render();
    const d = Math.min(maxDiameter, Math.max(minDiameter(ring ? 1 : 0), Math.round(size)));
    state.circle = { diameter: d, width: Math.min(maxRingWidth(d), ring), connectivity };
    if (ring) previousWidth = state.circle.width;
    render();
    if (state.in3D) {
      state.preview.paintControls.readCursor();
      state.preview.redraw();
    } else refresh();
  }
  function resize(delta) {
    update(state.circle.diameter + delta, state.circle.width);
  }
  function thicken(delta) {
    update(state.circle.diameter, Math.max(1, state.circle.width + delta));
  }
  buttons('circleMode').forEach((b, i) => {
    b.onclick = () => update(state.circle.diameter, i ? previousWidth : 0);
  });
  buttons('circleConnectivity').forEach((button) => {
    button.onclick = () => update(state.circle.diameter, state.circle.width, Number(button.value));
  });
  $('circleSmaller').onclick = () => resize(-1);
  $('circleLarger').onclick = () => resize(1);
  $('circleThinner').onclick = () => thicken(-1);
  $('circleThicker').onclick = () => thicken(1);
  for (const field of [diameter, width]) {
    field.onchange = () => {
      if (!Number.isFinite(field.valueAsNumber)) return render();
      const value = Math.max(1, Math.round(field.valueAsNumber));
      if (field === diameter) update(value, state.circle.width);
      else update(state.circle.diameter, value);
    };
    field.onkeydown = (e) => {
      if (e.key !== 'Escape' && e.key !== 'Enter') return;
      e.preventDefault();
      if (e.key === 'Escape') render();
      field.blur();
    };
  }
  $('circleGuide').onclick = () => {
    const floor = usesFloor(state);
    const last = locations.get(state.board.stack.steps.at(-1)?.delta);
    const placed =
      last &&
      last.floor === floor &&
      last.shape.diameter === state.circle.diameter &&
      last.shape.width === state.circle.width &&
      (!state.circle.width || last.shape.connectivity === state.circle.connectivity);
    show(placed ? last.shape : circleAt({ x: 0, z: 0 }, state.circle), floor, !!placed);
  };
  function record(shape) {
    const { diameter, width, x, z } = shape;
    state.circle = { ...state.circle, diameter, width };
    locations.set(state.board.stack.steps.at(-1).delta, { shape, floor: usesFloor(state) });
    render();
    flash('已画' + circleType(shape) + ' · 直径 ' + diameter + ' 格 · 圆心 X ' + x + '  Z ' + z);
  }
  return { render, resize, record };
}
