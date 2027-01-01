import { cellCenter, gridShift, shiftedBounds } from '../core/grid.js';
import { corners } from '../core/corners.js';
import { circleAt, visitCircle } from '../core/circle.js';
import { circleName, circlePen } from './circle/tool.js';
import { idx, palette } from '../core/island.js';
import { cellLock, lockAt } from '../core/layers.js';
import {
  cellFields,
  editCell,
  occupiedCells,
  heightAt,
  surfaces,
  prints,
} from '../core/construction.js';
import { inspectPlan, firstConflict, describe, withTargets, shoreProblem } from '../core/rules.js';

// Resolve a stroke once for both the inspector and the committed step.
export function strokeOperation(state, pen) {
  const { mode, action, surface, paving, pattern, absolute, colors } = state;
  return {
    mode,
    action,
    surface,
    paving,
    pattern,
    absolute,
    ground: colors[0],
    height: colors[1],
    eraser: pen === 3,
  };
}

export function strokeTitle(op) {
  const { mode, action, eraser, surface, ground, height, absolute, paving, pattern } = op;
  const clear = action === 'clear' || eraser;
  if (action === 'trim' && !eraser)
    return '修整' + { mountain: '山体', river: '河岸', road: '路面' }[mode] + '边角';
  if (mode === 'mountain')
    return eraser
      ? '擦除层高'
      : clear
        ? '降低一层'
        : absolute
          ? '设为第 ' + (height + 1) + ' 层'
          : '升高一层';
  if (mode === 'river') return clear ? '填河' : '挖河';
  if (surface === 'stamp') return clear ? '擦除印花' : '印花 · ' + prints[pattern];
  if (surface === 'zone') return clear || !ground ? '擦除分区' : '分区 · ' + palette[ground][0];
  return clear ? '擦除路面' : '铺设' + surfaces[paving][0];
}
// Use world-space quadrants so rotating the camera never swaps corners.
// Rivers retain their single automatic bank cut.
export function trimDirection(state, point) {
  if (state.action !== 'trim' || state.mode === 'river' || !point?.world) return 0;
  const [cx, cz] = cellCenter(point.x, point.z, gridShift(state));
  const dx = point.world[0] - cx,
    dz = point.world[1] - cz;
  if (Math.abs(dx) < 1e-8 && Math.abs(dz) < 1e-8) return 0;
  return dz >= 0 ? (dx > 0 ? 2 : 1) : dx > 0 ? 3 : 4;
}

export function footprint(p, width) {
  const r = Math.floor((width - 1) / 2);
  return [p.x - r, p.x - r + width - 1, p.z - r, p.z - r + width - 1];
}

// Both views pass the same grid coordinates. A stroke owns one immutable baseline;
// resizing a shape replaces the previous preview before committing.
export function startStroke(editor, first, pen, width, onChange = () => {}, preview = false) {
  const { state, map, $, snapshot, island } = editor;
  const page = preview ? snapshot() : map.sheet(),
    before = preview ? map.sheet() : snapshot(),
    ref = $('original').checked;
  const existing = editor.checks.issues();
  const op = strokeOperation(state, pen);
  const { mode, action, surface, absolute } = op;
  const shift = gridShift(state);
  const round = pen === circlePen;
  const settings = round && { ...state.circle };
  let resized = false,
    blocked;
  const stroke = {
    before,
    commit() {
      const title = strokeTitle(op);
      const saved = editor.commit(
        before,
        mode === 'road' && action !== 'trim' ? surface : mode,
        round ? title + ' · ' + circleName(stroke.circle) : title,
        stroke.touched.keys(),
      );
      if (saved && round) editor.circle.record(stroke.circle);
      return saved;
    },
    first,
    last: null,
    touched: new Map(),
    pen,
    width: action === 'trim' ? 1 : width,
    extend,
    finish,
    bounds,
  };
  const protect =
    mode === 'mountain' ||
    mode === 'river' ||
    (surface === 'zone' && op.ground === 3 && action === 'draw' && !op.eraser);
  const occupied = protect ? occupiedCells(before.items) : null;
  function extend(p) {
    if (round) {
      resized ||= p.x !== first.x || p.z !== first.z;
      const circle = circleAt(first, settings, resized ? p : null);
      if (stroke.circle?.diameter === circle.diameter) {
        stroke.last = p;
        return;
      }
      stroke.circle = circle;
    }
    const locked = lockAt(state.board.stack);
    if (locked) {
      stroke.problem = locked;
      if (round) stroke.locked = locked;
      return;
    }
    const elastic = pen === 1 || pen === 2 || round;
    const next = elastic ? new Map() : stroke.touched;
    // A freehand stroke remembers crossing the shoreline even after the
    // pointer returns inland. Elastic shapes only check their final footprint.
    function block(x, z, message) {
      if ((!round && message !== shoreProblem) || blocked) return;
      const point = { x, z, code: shift ? 'floor' : 'terrain' };
      blocked = { ...point, message, targets: [point] };
    }
    if (elastic) {
      blocked = undefined;
      stroke.obstructed = false;
      stroke.problem = stroke.locked = '';
    }
    function box([a, b, l, u]) {
      if (round && (a < 321 || b > 514 || l < 132 || u > 310))
        block(b > 514 ? b : a, l, '圆形超出地图边界');
      for (let z = Math.max(132, l); z <= Math.min(u, 310); z++)
        for (let x = Math.max(321, a); x <= Math.min(b, 514); x++) {
          const problem = map.targetProblem(x, z, op.eraser);
          if (problem) {
            block(x, z, problem);
            stroke.problem = problem;
            continue;
          }
          const i = idx(x, z);
          if (occupied?.has(i)) {
            block(x, z, '先移开或收回这里的物品');
            stroke.obstructed = true;
            continue;
          }
          if (next.has(i)) continue;
          if (!stroke.touched.has(i)) {
            if (
              mode === 'mountain' &&
              !op.eraser &&
              action !== 'trim' &&
              (!absolute || action === 'clear')
            ) {
              const h = heightAt(before, island.shapes, ref, i);
              if (action === 'clear' ? h === 0 : h === 7) {
                stroke.problem = action === 'clear' ? '已是平地（第 1 层）' : '已到第 8 层上限';
                block(x, z, stroke.problem);
                continue;
              }
            }
            if (action === 'trim') op.direction = trimDirection(state, p);
            const reason = editCell(page, before, i, op, island.shapes, ref);
            if (reason) {
              stroke.problem = reason;
              continue;
            }
            if (!cellFields.some((key) => before[key][i] !== page[key][i])) continue;
            let message = cellLock(state.board.stack, before, page, i);
            // The high square stores the cut, but the new face occupies
            // the opposite low square. Respect its component and layer too.
            if (!message && op.direction && !op.eraser && before.notch[i] !== page.notch[i]) {
              const [dx, dz] = corners[op.direction];
              message =
                map.targetProblem(x + dx, z + dz) ||
                lockAt(state.board.stack, 'height', idx(x + dx, z + dz));
            }
            if (message) {
              for (const key of cellFields) page[key][i] = before[key][i];
              stroke.problem = message;
              if (!round) stroke.locked = message;
              block(x, z, message);
              continue;
            }
            onChange(x, z);
          }
          next.set(i, { x, z });
        }
    }
    if (round) visitCircle(stroke.circle, (x, z, length) => box([x, x + length - 1, z, z]));
    else if (pen === 2)
      box([
        Math.min(first.x, p.x),
        Math.max(first.x, p.x),
        Math.min(first.z, p.z),
        Math.max(first.z, p.z),
      ]);
    else {
      const a = elastic ? first : stroke.last || p;
      const dx = p.x - a.x,
        dz = p.z - a.z,
        n = Math.max(1, Math.abs(dx), Math.abs(dz));
      for (let k = 0; k <= n; k++)
        box(
          footprint(
            { x: Math.round(a.x + (dx * k) / n), z: Math.round(a.z + (dz * k) / n) },
            stroke.width,
          ),
        );
    }
    if (elastic)
      for (const [i, point] of stroke.touched)
        if (!next.has(i)) {
          for (const key of cellFields) page[key][i] = before[key][i];
          onChange(point.x, point.z);
        }
    stroke.touched = next;
    stroke.last = p;
    // Judge the entire preview. A complete strip can be a valid waterfall
    // even when an intermediate point in the drag would be invalid.
    const issues = next.size && !blocked ? inspectPlan(island, page, ref) : [];
    stroke.conflict = blocked ?? withTargets(firstConflict(existing, issues), issues);
  }
  function finish() {
    if (!stroke.conflict && !stroke.locked) return true;
    for (const i of stroke.touched.keys())
      for (const field of cellFields) page[field][i] = before[field][i];
    for (const { x, z } of stroke.touched.values()) onChange(x, z);
    editor.flash((stroke.locked || describe(stroke.conflict)) + '。这笔已取消');
    return false;
  }
  function bounds() {
    if (!stroke.touched.size) return null;
    let a = 515,
      b = 320,
      l = 311,
      u = 131;
    for (const { x, z } of stroke.touched.values()) {
      a = Math.min(a, x);
      b = Math.max(b, x);
      l = Math.min(l, z);
      u = Math.max(u, z);
    }
    return shiftedBounds([a, b, l, u], shift);
  }
  return stroke;
}
