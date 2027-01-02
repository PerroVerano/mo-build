import { idx, W, N } from '../../core/island.js';
import { FLOOR_OFFSET } from '../../core/grid.js';
import { dimensions, itemKey, itemPosition } from '../../core/construction.js';
import { eachChange, stepObjects } from '../../core/steps.js';
import { polygon, segment } from '../overlay.js';

// An outline is a temporary canvas overlay. No guide pixels go into the
// plan, component thumbnails, PNGs, or the shared geometry of the 3D view.
export function traceSteps({ plan, stack }, steps) {
  const terrain = new Set(),
    floor = new Set();
  const trace = { terrain, floor };
  const boxes = steps.some((s) => s.delta.instances) && stepObjects(plan, stack.steps, 'instances');
  const items =
    steps.some((s) => !s.delta.instances && s.delta.items) &&
    stepObjects(plan, stack.steps, 'items');
  const structures =
    steps.some((s) => !s.delta.instances && s.delta.structures) &&
    stepObjects(plan, stack.steps, 'structures');
  for (const step of steps) {
    if (step.delta.instances) {
      for (const { x, z, w, d } of boxes.get(step))
        for (let v = 0; v < d; v++) for (let u = 0; u < w; u++) terrain.add(idx(x + u, z - v));
      continue;
    }
    for (const sites of [items, structures])
      for (const obj of (sites && sites.get(step)) || []) {
        const [w, d] = dimensions(obj);
        if (w % 1 || d % 1) {
          (trace.footprints ??= []).push({ x: obj.x, z: obj.z, w, d });
          continue;
        }
        for (let u = 0; u < w; u++)
          for (let v = 0; v < d; v++) floor.add(itemKey({ x: obj.x + u, z: obj.z + v }));
      }
    eachChange(step.delta, (key, i) => {
      if (key === 'items' || key === 'structures') return;
      (key === 'road' || key === 'zone' || key === 'print' ? floor : terrain).add(i);
    });
  }
  return trace;
}

export function drawLayerHighlight(c, trace, project) {
  if (!trace) return;
  c.save();
  c.lineJoin = c.lineCap = 'round';
  function outline(cells, shift, footprints = []) {
    if (!cells.size && !footprints.length) return;
    const edges = [];
    c.beginPath();
    function tile(cell, i) {
      const { w = 1, d: depth = 1 } = cell;
      const x = cell.x + shift,
        z = cell.z - shift;
      const a = project(x, z, cell, shift),
        b = project(x + w, z, cell, shift),
        d = project(x, z + depth, cell, shift),
        f = project(x + w, z + depth, cell, shift);
      polygon(c, [a, b, f, d]);
      if (i === undefined) {
        edges.push([a, b], [b, f], [f, d], [d, a]);
        return;
      }
      const col = i % W;
      if (i % N >= N - W || !cells.has(i + W)) edges.push([a, b]);
      if (col === W - 1 || !cells.has(i + 1)) edges.push([b, f]);
      if (i % N < W || !cells.has(i - W)) edges.push([f, d]);
      if (!col || !cells.has(i - 1)) edges.push([d, a]);
    }
    for (const i of cells) tile(itemPosition(i), i);
    for (const rect of footprints) tile(rect);
    c.fillStyle = '#52c3ff40';
    c.fill();
    c.beginPath();
    for (const [a, b] of edges) segment(c, a, b);
    c.lineWidth = 3.5;
    c.strokeStyle = '#133b5d';
    c.stroke();
    c.lineWidth = 1.5;
    c.strokeStyle = '#a9f5ff';
    c.stroke();
  }
  outline(trace.terrain, 0);
  outline(trace.floor, FLOOR_OFFSET, trace.footprints);
  c.restore();
}
