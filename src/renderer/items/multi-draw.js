import { dimensions } from '../../core/construction.js';
import { polygon } from '../overlay.js';

// The individual outlines show what is actually occupied. The dashed frame
// is only a transform reference and never reserves the ground between items.
export function drawSelection(c, batch, project, modelBounds) {
  if (!batch) return;
  const { preview, marquee, selection, source } = batch;
  const selected = preview?.items || [...selection].map((i) => source[i]);
  const color = preview?.problem ? '#e15339' : '#087c69';
  const edge = preview?.problem ? '#ff8767' : '#52efc3';
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  c.save();
  c.lineJoin = 'round';
  c.beginPath();
  for (const item of selected) {
    const [w, d] = dimensions(item);
    const footprint = polygon(c, [
      project(item.x, item.z, item),
      project(item.x + w, item.z, item),
      project(item.x + w, item.z + d, item),
      project(item.x, item.z + d, item),
    ]);
    for (const [u, v] of footprint) {
      left = Math.min(left, u);
      right = Math.max(right, u);
      top = Math.min(top, v);
      bottom = Math.max(bottom, v);
    }
    // The floor indicates occupancy. Keep the frame above the full model
    // when the camera is tilted, including any objects on the table.
    if (modelBounds && !marquee) {
      const [x, y, r, b] = modelBounds(item);
      left = Math.min(left, x);
      right = Math.max(right, r);
      top = Math.min(top, y);
      bottom = Math.max(bottom, b);
    }
  }
  c.fillStyle = preview?.problem ? '#fa73543d' : '#26c9ae30';
  c.fill();
  c.strokeStyle = color;
  c.lineWidth = 3;
  c.stroke();
  c.strokeStyle = edge;
  c.lineWidth = 1.25;
  c.stroke();
  if (Number.isFinite(left) && !marquee) {
    const x = left - 5,
      y = top - 5,
      w = right - left + 10,
      h = bottom - top + 10;
    c.setLineDash([5, 4]);
    c.strokeStyle = color;
    c.strokeRect(x, y, w, h);
    c.setLineDash([]);
    c.fillStyle = '#f2fffc';
    for (const a of [x, x + w])
      for (const b of [y, y + h]) {
        c.fillRect(a - 2.5, b - 2.5, 5, 5);
        c.strokeRect(a - 2.5, b - 2.5, 5, 5);
      }
  }
  if (marquee) {
    const [x, y, r, b] = marquee;
    c.fillStyle = '#2394d026';
    c.fillRect(x, y, r - x, b - y);
    c.strokeStyle = '#125686';
    c.lineWidth = 2;
    c.strokeRect(x, y, r - x, b - y);
    c.strokeStyle = '#a7e8ff';
    c.setLineDash([5, 4]);
    c.lineWidth = 1;
    c.strokeRect(x, y, r - x, b - y);
  }
  c.restore();
}
