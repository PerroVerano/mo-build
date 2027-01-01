import { areaSize, regions, confirmedLoad, loadLimit, showLoad } from '../core/loads.js';
import { FLOOR_OFFSET } from '../core/grid.js';
import { inFront, polygon } from './overlay.js';

const colors = {
  normal: ['#077966', '#0e514c', '#20c797'],
  high: ['#b26611', '#774310', '#f79b12'],
  full: ['#c1373a', '#942e35', '#f55959'],
  unknown: ['#546d95', '#394e6c', '#829cc6'],
};
export function loadTone(area) {
  if (!area?.count) return 'normal';
  if (confirmedLoad(area) >= loadLimit) return 'full';
  if (area.value >= loadLimit * 0.8) return 'high';
  return area.unknown && !area.value ? 'unknown' : 'normal';
}
export function loadLabel(area) {
  if (area.unknown && area.unknown === area.count) return '未计';
  return (area.estimated ? '≈' : '') + showLoad(area.value) + (area.unknown ? '+?' : '');
}

// Overlay only. Each view supplies its own world projection. A 3D
// border samples the same height on both sides of every shared edge.
export function drawLoadGrid(c, project, width, height, scale, three, areas, focus) {
  const step = three ? 1 : areaSize;
  const badges = [],
    labels = [];
  c.save();
  c.lineJoin = 'round';
  c.font = '600 12px system-ui, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (const area of regions) {
    const id = area.id,
      row = areas.get(id),
      active = focus === id;
    const west = area.x + FLOOR_OFFSET,
      south = area.z - FLOOR_OFFSET;
    const east = west + areaSize,
      north = south + areaSize;
    const center = project(west + areaSize / 2, south + areaSize / 2);
    const [cx, cy, weight = 1] = center;
    const span = inFront(center) ? (scale * areaSize) / weight : 0;
    const margin = three ? span * 2 : span / 2;
    if (
      weight >= 1 &&
      (cx < -margin || cy < -margin || cx > width + margin || cy > height + margin)
    )
      continue;
    const [stroke, bg, tint] = colors[loadTone(row)];
    c.beginPath();
    const points = [];
    for (let k = 0; k < areaSize; k += step) points.push(project(west + k, north));
    for (let k = 0; k < areaSize; k += step) points.push(project(east, north - k));
    for (let k = 0; k < areaSize; k += step) points.push(project(east - k, south));
    for (let k = 0; k < areaSize; k += step) points.push(project(west, south + k));
    polygon(c, points);
    if (row?.count || active) {
      c.globalAlpha = row?.count ? 0.1 + Math.min(1, row.value / loadLimit) * 0.21 : 0.06;
      c.fillStyle = tint;
      c.fill();
    }
    c.globalAlpha = active ? 1 : row?.count ? 0.9 : 0.55;
    c.lineWidth = active ? 3 : row?.count ? 1.65 : 1;
    c.strokeStyle = active || row?.count ? stroke : '#395970';
    c.stroke();
    if (span < 25 || (!row?.count && !active && span < 92)) continue;
    const reading = row?.count ? loadLabel(row) : '0';
    const full = id + ' · ' + reading;
    const label = (row?.count || active) && c.measureText(full).width + 18 < span ? full : id;
    const w = c.measureText(label).width + 13;
    if (w > span && !active) continue;
    let x = cx,
      y = cy;
    if (!three && span > 80) {
      // At close range keep the reading against a visible edge rather
      // than on top of the objects in the middle of the block.
      y = Math.max(cy - span / 2 + 17, 41);
      if (y > cy + span / 2 - 12 || y > height - 10) continue;
      x = Math.max(40 + w / 2, cx - span / 2 + w / 2 + 8);
      if (Math.abs(x - cx) + w / 2 > span / 2 - 3) continue;
    }
    if (row?.count || active) badges.push({ label, x, y, w, bg, active });
    else labels.push({ id, x, y });
  }
  c.globalAlpha = 1;
  for (const { id, x, y } of labels) {
    c.fillStyle = '#f6faf4ac';
    c.fillRect(x - 14, y - 9, 28, 18);
    c.fillStyle = '#3c5668';
    c.fillText(id, x, y + 0.5);
  }
  const used = [];
  for (const { label, x, y, w, bg, active } of badges.sort(
    (a, b) => Number(b.active) - Number(a.active),
  )) {
    if (used.some(([u, v, r]) => Math.abs(u - x) < (w + r) / 2 + 2 && Math.abs(v - y) < 23))
      continue;
    used.push([x, y, w]);
    c.beginPath();
    c.roundRect(x - w / 2, y - 10, w, 20, 5);
    c.fillStyle = bg;
    c.fill();
    c.lineWidth = active ? 2 : 1;
    c.strokeStyle = active ? '#fff' : '#ffffffad';
    c.stroke();
    c.fillStyle = '#fff';
    c.fillText(label, x, y + 0.5);
  }
  c.restore();
  return used;
}
