import { isStructure } from '../../core/structures.js';
import { drawBlockedBridge, drawStructure } from './structures.js';
import { positioned } from '../../core/grid.js';
import { idx, levels, palette } from '../../core/island.js';
import { gameLevel } from '../../core/rules.js';
import {
  dimensions,
  definitions,
  floorKind,
  referenceFloor,
  referenceTerrain,
  touchesFloor,
  roadCorner,
  surfaces,
  visibleCorner,
  notchRelief,
  heightAt,
} from '../../core/construction.js';
import { drawTableTarget } from '../items/target.js';
import { itemFaces } from '../item-model.js';
import { corners, ridgeCuts } from '../../core/corners.js';
import { ridgePath, ridgeWedges, trimEdge, trimFace } from './trim.js';

function drawPrint(c, n) {
  const dot = (x, y, r, color) => {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, 2 * Math.PI);
    c.fill();
  };
  c.save();
  c.translate(0.5, 0.5);
  if (n === 1 || n === 2) {
    const petals = n === 1 ? 5 : 4;
    for (let i = 0; i < petals; i++) {
      dot(0, -0.21, 0.155, n === 1 ? '#e37391' : '#57ad5b');
      c.rotate((2 * Math.PI) / petals);
    }
    dot(0, 0, 0.115, n === 1 ? '#ffe393' : '#9cdb5d');
  } else if (n === 3 || n === 7) {
    c.fillStyle = n === 7 ? '#f9528a' : '#f8ca52';
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      // Keep one transform for the whole path in browser and native Canvas.
      const angle = (i * Math.PI) / 5;
      const radius = i % 2 ? 0.175 : 0.422;
      c.lineTo(radius * Math.sin(angle), -radius * Math.cos(angle));
    }
    c.closePath();
    if (n === 7) {
      c.lineJoin = 'round';
      c.strokeStyle = '#fff4ee';
      c.lineWidth = 0.1;
      c.stroke();
    }
    c.fill();
  } else if (n === 4) {
    dot(0, 0.15, 0.2, '#996848');
    for (const x of [-0.29, -0.1, 0.1, 0.29])
      dot(x, Math.abs(x) > 0.15 ? -0.09 : -0.26, 0.085, '#996848');
  } else if (n === 5) {
    dot(-0.15, -0.14, 0.17, '#83939c');
    dot(0.14, 0.11, 0.21, '#99a9b4');
    dot(-0.18, 0.19, 0.1, '#aab5bd');
  } else {
    c.fillStyle = '#db9251';
    c.beginPath();
    c.ellipse(0, 0, 0.42, 0.21, -Math.PI / 4, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#ffe29c';
    c.lineWidth = 0.04;
    c.beginPath();
    c.moveTo(-0.29, 0.29);
    c.lineTo(0.18, -0.18);
    c.stroke();
  }
  c.restore();
}
function texture(c, n) {
  c.strokeStyle = '#50302e50';
  c.lineWidth = 0.04;
  c.beginPath();
  if (n === 1 || n === 6) {
    c.moveTo(0.15, 0.2);
    c.lineTo(0.25, 0.2);
    c.moveTo(0.61, 0.7);
    c.lineTo(0.75, 0.7);
  } else if (n === 2 || n === 8) {
    c.moveTo(0, 0.5);
    c.lineTo(0.5, 0);
    c.lineTo(1, 0.5);
    c.lineTo(0.5, 1);
    c.closePath();
    c.fillStyle = n === 2 ? '#efd7b790' : '#fbf0ce66';
    c.fill();
  } else if (n === 7) {
    for (let k = 1; k <= 3; k++) {
      c.moveTo(k / 4, 0);
      c.lineTo(k / 4, 1);
    }
  } else if (n === 9) {
    c.moveTo(0.21, 0);
    c.lineTo(0.44, 0.39);
    c.lineTo(0.18, 1);
    c.moveTo(0.44, 0.39);
    c.lineTo(1, 0.66);
  } else {
    c.moveTo(0, 0.5);
    c.lineTo(1, 0.5);
    c.moveTo(0.5, 0);
    c.lineTo(0.5, n === 5 ? 1 : 0.5);
    if (n === 3) {
      c.fillStyle = '#d4e97c';
      c.fillRect(0.1, 0.72, 0.12, 0.12);
      c.fillRect(0.8, 0.14, 0.12, 0.12);
    }
  }
  c.stroke();
}
function square(c, color, x, y, s) {
  c.fillStyle = color;
  c.fillRect(
    Math.round(x),
    Math.round(y),
    Math.round(x + s) - Math.round(x),
    Math.round(y + s) - Math.round(y),
  );
}

export function drawFloor(c, page, shapes, ref, s, X, Y, bounds, baseColors) {
  const [xmin, xmax, zmin, zmax] = bounds;
  for (let z = zmin; z <= zmax; z++)
    for (let x = xmin; x <= xmax; x++) {
      const i = idx(x, z),
        kind = floorKind(page, i),
        stamp = page.stamp[i];
      if (baseColors) {
        const original = referenceFloor(page, shapes, i);
        if (original) square(c, baseColors[original], X(x), Y(z), s);
      }
      if (!kind && !stamp) continue;
      const finish = page.paving[i],
        corner = roadCorner(page, shapes, ref, i);
      const color = finish ? surfaces[finish][1] : palette[kind][1];
      const a = X(x),
        b = Y(z);
      if (kind === 10) {
        c.save();
        c.translate(a + s / 2, b + s / 2);
        c.rotate(Math.PI / 4);
        c.strokeStyle = '#a2661b';
        c.lineWidth = Math.max(1, s * 0.1);
        c.strokeRect(-s * 0.19, -s * 0.19, s * 0.38, s * 0.38);
        c.restore();
      } else if (!corner && kind) square(c, color, a, b, s);
      if (!corner && !stamp && (!finish || s < 10)) continue;
      c.save();
      if (corner) {
        // The two straight edges share the same rounded pixel coordinates
        // as adjacent square tiles, including at fractional zoom levels.
        const left = Math.round(a),
          top = Math.round(b);
        c.translate(left, top);
        c.scale(Math.round(a + s) - left, Math.round(b + s) - top);
        if (page.under[i] && page.under[i] !== 10) {
          c.fillStyle = palette[page.under[i]][1];
          c.fillRect(0, 0, 1, 1);
        }
        trimFace(c, corner);
        c.clip();
        c.fillStyle = color;
        c.fillRect(0, 0, 1, 1);
      } else {
        c.translate(a, b);
        c.scale(s, s);
      }
      if (finish && s >= 10) texture(c, finish);
      if (stamp) drawPrint(c, stamp);
      c.restore();
    }
}
// A one-cell crest can spill on both sides. Keep the main streaks facing
// the receiving pool and draw a second rim for the opposite drop.
function drawWater(c, page, island, ref, x, z, h, a, b, s, color) {
  const { shapes, fixedAt } = island;
  if (color) square(c, color, a, b, s);
  if (!h || s < 4) return;
  const adjacent = [
    [0, -1],
    [-1, 0],
    [0, 1],
    [1, 0],
  ];
  const drops = [];
  for (let j = 0; j < 4; j++) {
    const u = x + adjacent[j][0],
      v = z + adjacent[j][1];
    if (u < 321 || u > 514 || v < 132 || v > 310) continue;
    const i = idx(u, v);
    const fixed = fixedAt(u, v);
    if ((fixed ? shapes[3 * i + 2] : heightAt(page, shapes, ref, i)) >= h) continue;
    if (!fixed && (page.ground[i] === 3 || (ref && referenceTerrain(page, shapes, i) === 3)))
      drops.unshift(j);
    else drops.push(j);
  }
  for (const j of drops) {
    c.save();
    c.translate(a + s / 2, b + s / 2);
    c.rotate((j * Math.PI) / 2);
    c.scale(s, s);
    // Only paint a new background for hand-drawn water. Keep the distinct
    // reference colour on inferred crests and mark their exposed rims.
    if (color && j === drops[0]) {
      const flow = c.createLinearGradient(0, -0.5, 0, 0.5);
      flow.addColorStop(0, '#196c9b');
      flow.addColorStop(1, '#83dcef');
      c.fillStyle = flow;
      c.fillRect(-0.5, -0.5, 1, 1);
    }
    c.fillStyle = '#e8ffffcf';
    if (j === drops[0]) {
      c.fillRect(-0.32, -0.35, 0.09, 0.62);
      c.fillRect(0.14, -0.35, 0.09, 0.44);
    }
    c.fillRect(-0.5, 0.34, 1, 0.13);
    c.restore();
  }
}

export function drawTerrain(c, page, island, ref, layer, s, X, Y, bounds) {
  const { shapes } = island;
  const notches = layer && page.notch.some(Boolean);
  const [xmin, xmax, zmin, zmax] = bounds;
  for (let z = zmin; z <= zmax; z++)
    for (let x = xmin; x <= xmax; x++) {
      const i = idx(x, z);
      const fill = notches ? notchRelief(page, shapes, ref, i).fill : 0;
      if (layer && !page.ridge[i] && !fill) continue;
      if (!layer && page.ground[i] !== 3) {
        if (
          ref &&
          s >= 4 &&
          referenceTerrain(page, shapes, i) === 3 &&
          !island.fixedAt(x, z) &&
          !touchesFloor(page, i)
        )
          drawWater(c, page, island, ref, x, z, shapes[3 * i + 2], X(x), Y(z), s);
        continue;
      }
      const k = visibleCorner(page, shapes, ref, i, !!layer);
      const level = heightAt(page, shapes, ref, i);
      const water = gameLevel(level) >= 3 ? '#53c9bc' : palette[3][1];
      const a = X(x),
        b = Y(z);
      if (!k && !fill) {
        if (!layer) drawWater(c, page, island, ref, x, z, level, a, b, s, water);
        continue;
      }
      c.save();
      c.translate(a, b);
      c.scale(s, s);
      c.fillStyle = layer ? levels[Math.max(0, level - 1)] : water;
      c.strokeStyle = '#33555482';
      c.lineWidth = 1 / s;
      if (layer) {
        if (k) ridgeWedges(c, k, 0, 0, 1, true);
        if (fill) {
          c.fillStyle = levels[level + 1];
          ridgeWedges(c, fill, 0, 0, 1, true);
        }
      } else {
        trimFace(c, k);
        c.fill();
        c.beginPath();
        trimEdge(c, k);
        c.stroke();
      }
      c.restore();
    }
}

export function drawObjects(c, page, draft, s, X, Y, bounds, batch) {
  const [xmin, xmax, zmin, zmax] = bounds;
  function draw(item, ghost, selected = false) {
    const [w, d] = dimensions(item);
    if (
      !positioned(item) ||
      item.x > xmax ||
      item.z > zmax ||
      item.x + w <= xmin ||
      item.z + d <= zmin
    )
      return;
    const a = X(item.x),
      b = Y(item.z + d - 1);
    if (ghost && item.kind === 'bridge' && draft?.problem)
      return drawBlockedBridge(c, [
        [a, b],
        [a + w * s, b],
        [a + w * s, b + d * s],
        [a, b + d * s],
      ]);
    const plant =
      definitions.get(item.id)?.plant || ['sapling', 'bush', 'flower'].includes(item.id);
    c.save();
    const col = draft?.problem || batch?.preview?.problem ? '#e15048' : '#1cc88c';
    c.fillStyle = ghost ? col + '62' : '#34506626';
    if (!plant || ghost || selected) c.fillRect(a, b, w * s, d * s);
    c.strokeStyle = ghost ? col : '#16364cbd';
    c.lineWidth = ghost ? 2 : 1;
    if (!plant || ghost || selected) c.strokeRect(a, b, w * s, d * s);
    if (selected) c.globalAlpha = 0.3;
    if (ghost) c.globalAlpha = 0.78;
    if (isStructure(item)) {
      drawStructure(c, item, a, b, s);
      c.restore();
      return;
    }
    const faces = itemFaces(item).filter(
      (f) => f.points.length === 3 || f.points[0][2] === f.points[2][2],
    );
    faces.sort((p, q) => p.points[0][2] - q.points[0][2]);
    for (const face of faces) {
      c.fillStyle = face.color;
      c.beginPath();
      for (const [x, z] of face.points) c.lineTo(X(x), Y(z - 1));
      c.closePath();
      c.fill();
    }
    if (s >= 12 && !plant) {
      c.save();
      c.translate(a + (w * s) / 2, b + (d * s) / 2);
      c.rotate((item.turn * Math.PI) / 2);
      const tip = ((item.turn % 2 ? w : d) * s) / 2;
      c.fillStyle = '#16364c';
      c.beginPath();
      c.moveTo(-4, tip - 2);
      c.lineTo(4, tip - 2);
      c.lineTo(0, tip + 3);
      c.fill();
      c.restore();
    }
    if (!plant && Math.min(w, d) * s >= 30 && w * s >= 54) {
      const text =
        (item.name || definitions.get(item.id).name) + (item.top ? ' +' + item.top.length : '');
      c.font = '600 11px -apple-system, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineWidth = 3;
      c.strokeStyle = '#182936aa';
      c.fillStyle = 'white';
      c.strokeText(text, a + (w * s) / 2, b + (d * s) / 2, w * s - 6);
      c.fillText(text, a + (w * s) / 2, b + (d * s) / 2, w * s - 6);
    }
    c.restore();
  }
  const crossing = isStructure(draft?.item);
  for (const [i, structure] of page.structures.entries()) {
    if (crossing && draft.index === i) continue;
    const [w, d] = dimensions(structure);
    const { x, z } = structure;
    if (x > xmax || z > zmax || x + w <= xmin || z + d <= zmin) continue;
    drawStructure(c, structure, X(x), Y(z + d - 1), s);
  }
  const moving = batch?.preview?.operation === 'move';
  page.items.forEach((item, i) =>
    draw(item, false, (!crossing && draft?.index === i) || (moving && batch.selection.has(i))),
  );
  for (const item of batch?.preview?.items ?? []) draw(item, true);
  if (draft?.table !== undefined)
    drawTableTarget(c, page.items[draft.table], (x, z) => [X(x), Y(z - 1)], draft.problem);
  else if (draft) draw(draft.item, true);
}

// Relief stays visible beneath roads and objects. The printable ground map keeps
// its historical palette, while the height map carries exact numerical levels.
export function reliefPath(c, page, shapes, ref, s, X, Y, [xmin, xmax, zmin, zmax]) {
  const outline = new Path2D();
  const notches = page.notch.some(Boolean);
  const height = (x, z) =>
    x < 321 || x > 514 || z < 132 || z > 310 ? 0 : heightAt(page, shapes, ref, idx(x, z));
  const offsets = [
    [-1, 0],
    [0, 1],
    [1, 0],
    [0, -1],
  ];
  c.save();
  for (let z = zmin; z <= zmax; z++)
    for (let x = xmin; x <= xmax; x++) {
      const h = height(x, z);
      if (!h && !notches) continue;
      const i = idx(x, z);
      const left = X(x),
        top = Y(z);
      const relief = notches ? notchRelief(page, shapes, ref, i) : null;
      if (relief?.fill) {
        for (const k of ridgeCuts(relief.fill)) {
          const [dx, dz] = corners[k];
          trimEdge(outline, k, left + (dx > 0 ? s / 2 : 0), top + (dz < 0 ? s / 2 : 0), s / 2);
        }
        if (!ref) {
          c.fillStyle = levels[h + 1];
          c.globalAlpha = 0.28;
          ridgeWedges(c, relief.fill, left, top, s);
          c.globalAlpha = 1;
        }
      }
      if (!h) continue;
      const cut = visibleCorner(page, shapes, ref, i, true);
      if (!ref) {
        c.fillStyle = levels[h];
        c.globalAlpha = 0.28;
        if (cut) {
          c.beginPath();
          ridgePath(c, cut, left, top, s);
          c.fill();
        } else c.fillRect(left, top, s + 0.15, s + 0.15);
        c.globalAlpha = 1;
      }
      const sides = offsets.map(([dx, dz]) => height(x + dx, z + dz) < h);
      if (sides.some(Boolean)) ridgePath(outline, cut, left, top, s, sides, relief?.joined);
    }
  c.restore();
  return outline;
}
export function drawRelief(c, outline, s) {
  c.save();
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.lineWidth = s >= 10 ? 3 : 1.5;
  c.strokeStyle = '#fffdea9c';
  c.stroke(outline);
  c.lineWidth = s >= 10 ? 1.55 : 0.84;
  c.setLineDash(s >= 14 ? [5, 2] : []);
  c.strokeStyle = '#377d62d8';
  c.stroke(outline);
  c.restore();
}
