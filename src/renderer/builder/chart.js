import { idx, levels, palette, heightSourceNames, W, H } from '../../core/island.js';
import { FLOOR_OFFSET, cellAt } from '../../core/grid.js';
import {
  heightAt,
  referenceRoads,
  surfaces,
  itemPosition,
  floorKind,
  prints,
} from '../../core/construction.js';
import { gameLevel } from '../../core/rules.js';
import { address, boundsOf, runs, startOf } from '../../core/builder/geometry.js';
import { areaMarks, routeMarks } from './marks.js';
import { numberedStep, rangeLabel, stepLabels } from './ranges.js';
import { drawFloor, drawObjects, drawRelief, drawTerrain, reliefPath } from '../map/decorations.js';
import { renderFixed } from '../map/fixed.js';
import { clamp } from '../map/index.js';
import { drawOverview } from '../map/navigator.js';

const baseColors = ['', palette[6][1]];
for (const [n, { finish }] of Object.entries(referenceRoads)) baseColors[n] = surfaces[finish][1];
const left = 42,
  top = 26;
const highlight = '#c62455';
export function stepBounds(step) {
  return boundsOf(step.fall ? runs(step.cells) : step.rects, step.floor);
}

export function camera(box, width, height, maximum = 46) {
  const s = Math.min(maximum, (width - left) / (box.w + 4), (height - top) / (box.d + 4));
  return { s: Math.max(0.5, s), cx: box.x + box.w / 2, cz: box.z - box.d / 2 };
}

export function chartOffset(canvas, event) {
  return [
    event.offsetX - (canvas.clientWidth + left) / 2,
    event.offsetY - (canvas.clientHeight + top) / 2,
  ];
}

export function chart(c, width, height, view, { guide, page, step, focus, completed, overlay }) {
  const { local, box } = guide;
  const observed = guide.survey && page !== guide.plan;
  const island = observed ? guide.survey : guide.island;
  const ref = !observed && guide.ref;
  const { shapes } = island;
  const { s, cx, cz } = view;
  const X = (x) => (x - cx) * s + (width + left) / 2,
    Y = (z) => (cz - z) * s + (height + top) / 2;
  const fx = (x) => X(x + FLOOR_OFFSET),
    fy = (z) => Y(z - FLOOR_OFFSET);
  const horizontal = (width - left) / 2 / s,
    vertical = (height - top) / 2 / s;
  const a = Math.max(321, Math.floor(cx - horizontal) - 1),
    b = Math.min(514, Math.ceil(cx + horizontal) + 1),
    l = Math.max(132, Math.floor(cz - vertical) - 1),
    u = Math.min(310, Math.ceil(cz + vertical) + 1);
  const visible = [a, b, l, u];
  const offset = step?.floor ? FLOOR_OFFSET : 0;
  const gx = step?.floor ? fx : X,
    gy = step?.floor ? fy : Y;
  c.save();
  c.fillStyle = '#23495c';
  c.fillRect(0, 0, width, height);
  for (let z = l; z <= u; z++)
    for (let x = a; x <= b; x++) {
      const i = idx(x, z),
        type = shapes[3 * i];
      if (!type) continue;
      const h = heightAt(page, shapes, ref, i);
      c.fillStyle = type === 2 ? '#edce9c' : h ? levels[h] : type === 1 ? '#a2caba' : '#f6f3df';
      if (ref && !page.h[i] && shapes[3 * i + 1] === 3) c.fillStyle = '#afd5dc';
      c.fillRect(
        Math.round(X(x)),
        Math.round(Y(z)),
        Math.round(X(x + 1)) - Math.round(X(x)),
        Math.round(Y(z - 1)) - Math.round(Y(z)),
      );
    }
  const relief = reliefPath(c, page, shapes, ref, s, X, Y, visible);
  drawTerrain(c, page, island, ref, 1, s, X, Y, visible);
  drawFloor(c, page, shapes, ref, s, fx, fy, visible, ref ? baseColors : null);
  drawTerrain(c, page, island, ref, 0, s, X, Y, visible);
  drawRelief(c, relief, s);
  renderFixed(island, c, s, X, Y, false, 0, false);
  if (local || guide.instance) {
    c.fillStyle = '#29445386';
    c.beginPath();
    c.rect(0, 0, width, height);
    c.rect(X(box.x), Y(box.z), box.w * s, box.d * s);
    // Include the off-site landing in the readable part of the chart.
    if (step?.fall) {
      for (const { landing } of step.fall.sides)
        for (const i of landing) {
          const { x, z } = itemPosition(i);
          if (x < box.x || x >= box.x + box.w || z > box.z || z <= box.z - box.d)
            c.rect(X(x), Y(z), s, s);
        }
    }
    c.fill('evenodd');
    c.strokeStyle = '#f8feff';
    c.lineWidth = 1;
    c.strokeRect(X(box.x), Y(box.z), box.w * s, box.d * s);
  }
  // Light one-cell grid, darker five-cell ticks, on the active lattice only.
  const col = (x) => (local ? x - box.x + 1 : x),
    row = (z) => (local ? box.z - z + 1 : z);
  if (s >= 4) {
    for (const major of [false, true]) {
      c.beginPath();
      for (let x = a; x <= b + 1; x++)
        if (((col(x) - (local ? 1 : 0)) % 5 === 0) === major) {
          c.moveTo(gx(x), top);
          c.lineTo(gx(x), height);
        }
      for (let z = l - 1; z <= u; z++)
        if (((row(z) - (local ? 1 : 0)) % 5 === 0) === major) {
          c.moveTo(left, gy(z));
          c.lineTo(width, gy(z));
        }
      c.strokeStyle = major ? '#23405661' : '#2e4b5f31';
      c.lineWidth = major ? 1 : 0.75;
      c.stroke();
    }
  }
  if (step && !offset && s >= (step.rects[0].sweep ? 26 : 18)) {
    const swept = step.rects[0].sweep ? new Set(step.cells) : null;
    c.font = '600 ' + Math.min(14, s * 0.55) + 'px system-ui';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let z = l; z <= u; z++)
      for (let x = a; x <= b; x++) {
        const i = idx(x, z);
        if (!shapes[3 * i] || island.fixedAt(x, z)) continue;
        if (swept?.has(i)) continue;
        const h = heightAt(page, shapes, ref, i),
          wet = page.ground[i] === 3;
        c.fillStyle = wet ? '#083e5f' : h >= 5 ? '#faffff' : '#214635ab';
        c.fillText(gameLevel(h), X(x + 0.5), Y(z - 0.5));
      }
  }
  drawObjects(c, page, null, s, fx, fy, visible);
  function mark({ x, z, w, d }, color, fill = false) {
    const inset = step?.fall ? Math.min(3, s * 0.1) : 0;
    const tx = gx(x) + inset,
      ty = gy(z) + inset;
    const width = w * s - 2 * inset,
      height = d * s - 2 * inset;
    if (fill) {
      c.fillStyle = fill;
      c.fillRect(tx, ty, width, height);
    }
    c.lineWidth = s >= 8 ? 3.8 : 2.6;
    c.strokeStyle = '#ffffffc9';
    c.strokeRect(tx, ty, width, height);
    c.lineWidth = s >= 8 ? 2.25 : 1.5;
    c.strokeStyle = color;
    c.strokeRect(tx, ty, width, height);
  }
  if (step) {
    step.rects.forEach((r, i) =>
      completed?.has(i)
        ? mark(r, '#08715b', '#2cbf9120')
        : mark(r, step.fall && i ? '#075bce' : highlight, step.floor ? null : '#ff527512'),
    );
    if (step.fall)
      for (const i of step.fall.banks) mark({ ...itemPosition(i), w: 1, d: 1 }, '#743baa');
  }
  if (focus) mark(focus, '#112a43', '#ffbe4363');
  if (!step && guide.areas.length) areaMarks(c, guide.areas, X, Y, s, completed);
  if (numberedStep(guide, step))
    routeMarks(c, step, gx, gy, s, focus, { width, height, left, top }, completed);
  overlay?.(c, X, Y, s);
  c.fillStyle = '#233343';
  c.fillRect(0, 0, width, top);
  c.fillRect(0, 0, left, height);
  c.font = '500 11px system-ui';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#d6e6ec';
  const tick = s >= 30 ? 1 : s >= 14 ? 2 : s >= 6 ? 5 : 10;
  for (let x = a; x <= b; x++) {
    const at = gx(x + 0.5);
    if (
      at < left + 10 ||
      (col(x) % tick && tick > 1) ||
      (local && (col(x) < 1 || col(x) > box.w - 2 * offset))
    )
      continue;
    c.fillText(col(x), at, top / 2);
  }
  for (let z = l; z <= u; z++) {
    const at = gy(z - 0.5);
    if (
      at < top + 7 ||
      (row(z) % tick && tick > 1) ||
      (local && (row(z) < 1 || row(z) > box.d - 2 * offset))
    )
      continue;
    c.fillText(row(z), left / 2, at);
  }
  c.fillStyle = '#87efd6';
  c.fillText('↑ 北', left / 2, top / 2);
  c.restore();
}

export function attachChart({ $, window, document }, go) {
  const canvas = $('buildMap'),
    pointer = $('buildPointer');
  let scene, view, drag, frame;
  const size = () => [canvas.clientWidth, canvas.clientHeight];
  const thumb = $('buildThumb');
  const background = document.createElement('canvas');
  background.width = W * 2;
  background.height = H * 2;
  function locate(guide, step) {
    const { box } = guide;
    const c = thumb.getContext('2d');
    const s = Math.min((thumb.width - 12) / box.w, (thumb.height - 12) / box.d);
    const x = (thumb.width - box.w * s) / 2,
      y = (thumb.height - box.d * s) / 2;
    c.clearRect(0, 0, thumb.width, thumb.height);
    c.imageSmoothingEnabled = false;
    c.drawImage(
      background,
      2 * (box.x - 321),
      2 * (310 - box.z),
      box.w * 2,
      box.d * 2,
      x,
      y,
      box.w * s,
      box.d * s,
    );
    c.lineWidth = 3;
    c.strokeStyle = highlight;
    const r = stepBounds(step);
    const w = Math.max(10, r.w * s),
      h = Math.max(10, r.d * s);
    c.strokeRect(
      x + (r.x - box.x + r.w / 2) * s - w / 2,
      y + (box.z - r.z + r.d / 2) * s - h / 2,
      w,
      h,
    );
  }
  function render() {
    frame = null;
    if (!scene) return;
    const [w, h] = size(),
      ratio = window.devicePixelRatio;
    if (!w || !h) return;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    const c = canvas.getContext('2d');
    c.scale(ratio, ratio);
    chart(c, w, h, view, scene);
  }
  function queue() {
    if (!frame) frame = window.requestAnimationFrame(render);
  }
  function fit(rect) {
    if (!scene) return;
    scene.focus = rect || null;
    const target = rect
      ? boundsOf([rect], scene.step?.floor)
      : scene.step
        ? stepBounds(scene.step)
        : scene.guide.box;
    view = camera(target, ...size());
    pointer.textContent =
      !scene.step && scene.guide.areas.length
        ? '点选区域查看步骤'
        : numberedStep(scene.guide, scene.step) && scene.step.rects.length > 1
          ? '按 [ 或 ] 逐个定位'
          : '拖动平移，滚轮缩放';
    queue();
  }
  function show(guide, page, step, keep = false) {
    if (guide !== scene?.guide) {
      const bg = background.getContext('2d');
      bg.setTransform(2, 0, 0, 2, 0, 0);
      if (guide.survey) drawOverview(bg, guide.survey, guide.initial, 0, false);
      else drawOverview(bg, guide.island, guide.plan, 0, guide.ref);
    }
    $('buildLocator').hidden = !step;
    if (step) locate(guide, step);
    scene = {
      guide,
      page,
      step,
      focus: keep ? scene?.focus : null,
      completed: keep ? scene?.completed : undefined,
    };
    if (!keep) fit();
    else queue();
  }
  function limit() {
    const { x, z, w, d } = scene.guide.box;
    view.cx = clamp(view.cx, x - 2, x + w + 2);
    view.cz = clamp(view.cz, z - d - 2, z + 2);
    queue();
  }
  function zoom(factor, dx = 0, dy = 0) {
    if (!scene) return;
    const old = view.s;
    view.s = clamp(old * factor, Math.min(1, camera(scene.guide.box, ...size()).s), 78);
    view.cx += dx * (1 / old - 1 / view.s);
    view.cz -= dy * (1 / old - 1 / view.s);
    limit();
  }
  const delta = (e) => chartOffset(canvas, e);
  canvas.onwheel = (e) => {
    e.preventDefault();
    zoom(Math.exp(clamp(-e.deltaY, -100, 100) * 0.004), ...delta(e));
  };
  canvas.onpointerdown = (e) => {
    if (!scene) return;
    drag = { x: e.clientX, y: e.clientY, cx: view.cx, cz: view.cz };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onlostpointercapture = () => (drag = null);
  canvas.onpointerup = (e) => {
    if (!drag || e.button || scene.step || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4)
      return;
    const [dx, dy] = delta(e),
      x = view.cx + dx / view.s,
      z = view.cz - dy / view.s;
    const area = scene.guide.areas.find(
      (a) => x >= a.x && x < a.x + a.w && z <= a.z && z > a.z - a.d,
    );
    if (area) go(area.start);
  };
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onpointermove = (e) => {
    if (!scene) return;
    if (drag) {
      view.cx = drag.cx - (e.clientX - drag.x) / view.s;
      view.cz = drag.cz + (e.clientY - drag.y) / view.s;
      limit();
    }
    const [dx, dy] = delta(e),
      { guide, page, step } = scene;
    const { x, z } = cellAt(
      view.cx + dx / view.s,
      view.cz + 1 - dy / view.s,
      step?.floor ? FLOOR_OFFSET : 0,
    );
    if (x < 321 || x > 514 || z < 132 || z > 310) {
      pointer.textContent = '';
      return;
    }
    const observed = guide.survey && page !== guide.plan;
    const i = idx(x, z),
      { shapes, sources } = observed ? guide.survey : guide.island;
    const k = floorKind(page, i);
    const info = step?.floor
      ? [k === 1 ? surfaces[page.paving[i]][0] : k ? palette[k][0] : '', prints[page.stamp[i]]]
      : [
          '第 ' + gameLevel(heightAt(page, shapes, !observed && guide.ref, i)) + ' 层',
          page.ground[i] === 3 ? '水域' : '',
          (guide.ref || observed) && heightSourceNames[sources?.[i]],
        ];
    pointer.textContent = [address(guide, { x, z }), ...info].filter(Boolean).join(' · ');
  };
  $('buildIn').onclick = () => zoom(1.35);
  $('buildOut').onclick = () => zoom(1 / 1.35);
  $('buildLocate').onclick = () => fit();
  $('buildFit').onclick = () => {
    if (scene) {
      scene.focus = null;
      view = camera(scene.guide.box, ...size());
      queue();
    }
  };
  $('buildLocator').onclick = $('buildFit').onclick;
  new window.ResizeObserver(() => fit()).observe(canvas);
  function print(name, title, description, amount, page) {
    const { guide, step } = scene;
    const completed = step && scene.completed;
    const rect = step ? stepBounds(step) : guide.box;
    const width = Math.max(1080, Math.ceil((rect.w + 5) * 18 + left)),
      height = Math.max(550, Math.ceil((rect.d + 5) * 18 + top));
    const out = document.createElement('canvas');
    const numbered = numberedStep(guide, step);
    const columns = Math.floor(width / (step?.items ? 240 : 360));
    // Leave enough space for coordinates at full size. For an exceptionally
    // fragmented river keep the canvas bounded and refer to the live list.
    const count = numbered || step?.fall ? step.rects.length : 0;
    const limit = columns * 64;
    const footer = count ? 24 + Math.ceil(Math.min(count, limit) / columns) * 32 : 0;
    out.width = width;
    const c = out.getContext('2d');
    const textWidth = width - (step ? 186 : 48);
    // Wrap at sentence boundaries. For tabletop layouts, keep each
    // placement's name and offsets together on the same line.
    const lines = [''];
    c.font = '17px system-ui';
    const chunks = description.split(step?.items?.[0]?.top ? /(?<=[。、])/ : /(?<=。)/);
    for (const chunk of chunks) {
      if (lines.at(-1) && c.measureText(lines.at(-1) + chunk).width > textWidth) {
        if (lines.length === 64) {
          lines.push('其余摆件位置见分步建设器');
          break;
        }
        lines.push('');
      }
      lines[lines.length - 1] += chunk;
    }
    const header = 132 + (lines.length - 1) * 24;
    out.height = height + header + footer;
    c.fillStyle = '#1e232d';
    c.fillRect(0, 0, width, out.height);
    if (step) c.drawImage(thumb, width - 147, 10, 128, 108);
    c.fillStyle = '#86eacf';
    c.font = '500 18px system-ui';
    c.fillText('MoBuild    /    ' + name, 24, 30, textWidth);
    c.fillStyle = '#ffffff';
    c.font = '600 25px system-ui';
    const first = step && startOf(step);
    const start =
      first && step.kind !== 'zone'
        ? '    ' + address(guide, { x: first.x, z: first.z }) + ' 起'
        : '';
    const marks = completed?.size
      ? '    绿框' + stepLabels(step).status + ' ' + completed.size + ' / ' + step.rects.length
      : '';
    c.fillText(title + '    ' + amount + start + marks, 24, 68, textWidth);
    c.fillStyle = '#d7e2ed';
    c.font = '17px system-ui';
    lines.forEach((line, i) => c.fillText(line, 24, 103 + i * 24, textWidth));
    c.translate(0, header);
    c.save();
    c.beginPath();
    c.rect(0, 0, width, height);
    c.clip();
    chart(c, width, height, camera(rect, width, height, 68), { guide, step, page, completed });
    c.restore();
    const span = width / columns;
    c.font = '500 16px system-ui';
    for (let i = 0; i < Math.min(count, limit); i++) {
      const x = 22 + (i % columns) * span,
        y = height + 34 + Math.floor(i / columns) * 32;
      if (i === limit - 1 && count > limit) {
        c.fillText('其余坐标见建设器，共 ' + count + ' 段', x, y, span - 38);
        break;
      }
      if (numbered) {
        c.fillStyle = '#86eacf';
        c.fillText(i + 1, x, y);
      }
      const checked = completed?.has(i);
      c.fillStyle = checked ? '#86eacf' : '#edf1f7';
      c.fillText(
        (checked ? '✓ ' : '') + rangeLabel(guide, step, i),
        x + (numbered ? 36 : 0),
        y,
        span - (numbered ? 64 : 38),
      );
    }
    return out;
  }
  return {
    show,
    fit,
    print,
    completed(starts) {
      scene.completed = new Set(starts);
      queue();
    },
    clear() {
      scene = drag = null;
    },
  };
}
