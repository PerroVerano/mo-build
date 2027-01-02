import {
  gridShift,
  constructionGrid,
  usesFloor,
  floorFits,
  cellAt,
  cellCenter,
  FLOOR_OFFSET,
  gridNames,
  gridBounds,
  civicSurface,
} from '../../core/grid.js';
import { footprint, trimDirection } from '../stroke.js';
import { circleAt } from '../../core/circle.js';
import { usesCircle } from '../circle/tool.js';
import { drawCircle } from '../circle/overlay.js';
import { ownerAt, touchesPart } from '../../core/components.js';
import { drawPartFrame } from '../parts/visual.js';
import { drawInspection } from '../checks.js';
import { drawLayerHighlight } from '../layers/highlight.js';
import {
  floorProblem as checkFloor,
  gameLevel,
  nearShore,
  shoreProblem,
} from '../../core/rules.js';
import {
  heightAt,
  surfaces,
  referenceRoads,
  referenceTerrain,
  referenceFloor,
  visibleCorner,
  notchRelief,
  floorKind,
  roadCorner,
  touchesFloor,
} from '../../core/construction.js';
import { corners, cutAway, ridgeCutAway } from '../../core/corners.js';
import { drawObjects, drawFloor, drawTerrain, reliefPath, drawRelief } from './decorations.js';
import { drawSelection } from '../items/multi-draw.js';
import { createBoundary, drawBoundary } from './boundary.js';
import { createChart } from './chart.js';
import { idx, levels, heightSourceNames, heightMarker } from '../../core/island.js';
import { drawHeightMark, markZoom } from '../height-marks.js';
import { renderFixed } from './fixed.js';

export const clamp = (v, m, n) => Math.max(m, Math.min(n, v));

export function rect(a, b) {
  return [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.z, b.z), Math.max(a.z, b.z)];
}

export function note(p) {
  return 'X ' + p.x + '　Z ' + p.z;
}

export function createMap(island, state, $, forecast, drawLoads) {
  const chrome = {};
  const chart = createChart(island, chrome);
  const boundary = createBoundary(island, state, $, inside);
  const { fixedAt, fixedCount, reserveTag } = island;
  const sheet = () =>
      state.draft?.result?.plan ?? (state.review?.after ? state.review.plan : state.board.plan),
    field = () => (state.layer ? 'h' : 'ground');
  // Height 8 encodes an explicit zero. Unpainted zero still inherits the optional base.
  const paintValue = () => (state.layer && state.colors[1] === 0 ? 8 : state.colors[state.layer]);
  const plannedHeight = (i, ref) => heightAt(sheet(), island.shapes, ref, i);

  function inside(x, z, n = state.range) {
    const [a, b, c, d] = island.bounds[n];
    if (x < a || x > b || z < c || z > d) return false;
    const t = island.shapes[idx(x, z) * 3];
    return n >= 2 || (n === 0 ? t > 0 : t === 3);
  }
  function writable(x, z) {
    return (
      !fixedAt(x, z) &&
      !ownerAt(state.board.plan, x, z) &&
      inside(x, z, $('limit').checked ? state.range : 3)
    );
  }

  // Inspect the actual point, not just its address. On a diagonal bank the
  // same terrain square can show water and two different paving materials.
  function surfaceAt(p) {
    const { shapes } = island;
    const page = sheet(),
      ref = $('original').checked;
    const terrain = p.world ? cellAt(...p.world) : p;
    const floor = p.world ? cellAt(...p.world, FLOOR_OFFSET) : p;
    const ti = inside(terrain.x, terrain.z, 3) ? idx(terrain.x, terrain.z) : -1;
    const fi = inside(floor.x, floor.z, 3) ? idx(floor.x, floor.z) : -1;
    const lock = fixedAt(terrain.x, terrain.z);
    const { paved, plazaRim, civicWing } =
      lock && p.world
        ? civicSurface(island.lots, p.world)
        : { paved: 0, plazaRim: false, civicWing: false };
    function clipped(point, shift, corner, test = cutAway) {
      if (!corner || !p.world) return false;
      const [a, b] = cellCenter(point.x, point.z, shift);
      return test(corner, p.world[0] - a, p.world[1] - b);
    }
    let level = ti < 0 ? 0 : lock ? shapes[3 * ti + 2] : heightAt(page, shapes, ref, ti);
    let material = 0,
      finish = 0,
      stamp = 0;
    if (!lock && ti >= 0) {
      if (clipped(terrain, 0, visibleCorner(page, shapes, ref, ti, true), ridgeCutAway)) level--;
      if (clipped(terrain, 0, notchRelief(page, shapes, ref, ti).fill, ridgeCutAway)) level++;
      if (
        page.ground[ti] === 3 &&
        !clipped(terrain, 0, visibleCorner(page, shapes, ref, ti, false))
      )
        material = 3;
      else if (fi >= 0) {
        if (clipped(floor, FLOOR_OFFSET, roadCorner(page, shapes, ref, fi)))
          material = page.under[fi];
        else {
          material = floorKind(page, fi);
          finish = page.paving[fi];
          stamp = page.stamp[fi];
        }
      }
    }
    const reference =
      ref && !material && ti >= 0
        ? referenceFloor(page, shapes, fi) || (!lock ? referenceTerrain(page, shapes, ti) : 0)
        : 0;
    const shore = !lock && constructionGrid(state) === 'terrain' && nearShore(shapes, ti);
    const source = ref && !page.h[ti] && island.sources?.[ti];
    const estimate = source > 1 ? heightSourceNames[source] : '';
    return {
      terrain,
      floor,
      ti,
      lock,
      paved,
      plazaRim,
      civicWing,
      level,
      material,
      finish,
      stamp,
      reference,
      shore,
      estimate,
    };
  }
  function floorProblem(x, z, checkLevel = true, allowed = writable) {
    if (checkLevel) return checkFloor(island, sheet(), $('original').checked, x, z, allowed);
    if (floorFits(x, z, allowed)) return '';
    return floorFits(x, z, (a, b) => !fixedAt(a, b))
      ? '地板格超出绘制范围'
      : '地板格占用了固定用地';
  }
  function targetProblem(x, z, eraser = false) {
    const instance = (usesFloor(state) ? touchesPart : ownerAt)(state.board.plan, x, z);
    if (instance) return '先拆开「' + instance.name + '」，再逐格编辑';
    if (!usesFloor(state)) {
      if (!writable(x, z)) return fixedAt(x, z) ? '固定用地已锁定' : '超出绘制范围';
      if (!eraser && state.action !== 'clear') {
        const i = idx(x, z);
        if (island.shapes[3 * i] !== 3) return '只能在内陆堆山或挖河';
        const flatten =
          state.mode === 'mountain' &&
          state.action === 'draw' &&
          state.absolute &&
          state.colors[1] === 0;
        if (!flatten && nearShore(island.shapes, i)) return shoreProblem;
      }
      return '';
    }
    const level =
      !eraser &&
      state.action === 'draw' &&
      (state.surface !== 'zone' || state.colors[0] === 1 || state.mode === 'items');
    return floorProblem(x, z, level);
  }
  function problem(x, z, eraser = false, world) {
    state.forecastIssue = null;
    if (state.draft) return '';
    // A ring may surround a protected centre without editing it.
    if (usesCircle(state)) return forecast?.(x, z, false) || '';
    return targetProblem(x, z, eraser) || forecast?.(x, z, eraser, world) || '';
  }
  function fillBox(s, b, val, apply = true) {
    const [x0, x1, z0, z1] = b;
    let n = 0;
    for (let z = Math.max(132, z0); z <= Math.min(310, z1); z++)
      for (let x = Math.max(321, x0); x <= Math.min(514, x1); x++) {
        if (writable(x, z)) {
          if (apply) s[idx(x, z)] = val;
          n++;
        }
      }
    return n;
  }

  const baseCols = ['#e5efe0', '#c09b74', '#f1d89d', '#99d4eb'];
  for (const [kind, { finish }] of Object.entries(referenceRoads))
    baseCols[kind] = surfaces[finish][1];
  const worldAt = (x, y) => [
    321 + (x - state.left) / state.size,
    311 - (y - state.topY) / state.size,
  ];
  function rel(x, y) {
    const world = worldAt(x, y);
    return { ...cellAt(...world, gridShift(state)), world };
  }
  function draw(c, w, h, s, ox, oy, output = false) {
    const { shapes, bounds } = island;
    const X = (x) => ox + (x - 321) * s,
      Y = (z) => oy + (310 - z) * s;
    const offset = gridShift(state);
    const floorX = (x) => X(x + FLOOR_OFFSET),
      floorY = (z) => Y(z - FLOOR_OFFSET);
    const gridX = offset ? floorX : X,
      gridY = offset ? floorY : Y;
    const [a, b, l, u] = bounds[state.range],
      p = sheet(),
      f = p[field()],
      ref = $('original').checked;
    const terrainTint = !!state.draft;
    const xmin = output ? a : clamp(320 + Math.floor(-ox / s), 321, 514),
      xmax = output ? b : clamp(322 + Math.floor((w - ox) / s), 321, 514);
    const zmin = output ? l : clamp(309 - Math.floor((h - oy) / s), 132, 310),
      zmax = output ? u : clamp(311 - Math.floor(-oy / s), 132, 310);
    if (output) {
      c.fillStyle = '#aedbe0';
      c.fillRect(0, 0, w, h);
    } else chart.sea(c, w, h, s, ox, oy);
    const land = output ? null : new Path2D();

    c.save();
    c.beginPath();
    c.rect(X(xmin), Y(zmax), (xmax - xmin + 1) * s, (zmax - zmin + 1) * s);
    c.clip();
    for (let z = zmin; z <= zmax; z++) {
      let last = '',
        start = xmin;
      for (let x = xmin; x <= xmax + 1; x++) {
        let col = '';
        if (x <= xmax) {
          let i = idx(x, z),
            t = shapes[i * 3],
            v = f[i];
          col = (
            output
              ? ['#aedbe0', '#deece3', '#f4e0b5', '#fffdf4']
              : ['', '#a0c9ba', '#eed6a4', '#f7f6ec']
          )[t];
          if (output && state.range === 3 && t === 0) col = '#daecee';
          if (ref && t && !p.h[i])
            col = state.layer
              ? levels[shapes[3 * i + 2]]
              : baseCols[referenceTerrain(p, shapes, i)];
          if (state.layer && v) col = levels[v % 8];
          else if (terrainTint && p.h[i]) col = levels[p.h[i] % 8];
          else if (!col && (p.ground[i] === 3 || p.h[i] || touchesFloor(p, i))) col = '#f7f6ec';
        }
        if (last !== col) {
          if (last) {
            if (land) land.rect(X(start), Y(z), X(x) - X(start), s + 0.03);
            c.fillStyle = last;
            c.fillRect(
              Math.floor(X(start)),
              Math.floor(Y(z)),
              Math.ceil(X(x)) - Math.floor(X(start)),
              Math.ceil(Y(z) + s) - Math.floor(Y(z)),
            );
          }
          last = col;
          start = x;
        }
      }
    }
    const visible = [xmin, xmax, zmin, zmax];
    // Tint the terrain before paving, then stroke its edges over both layers.
    const relief =
      !output && !state.layer && $('relief').checked
        ? reliefPath(c, p, shapes, ref, s, X, Y, visible)
        : null;
    if (state.layer || terrainTint) drawTerrain(c, p, island, ref, 1, s, X, Y, visible);
    if (!state.layer || (!output && !state.review)) {
      c.save();
      if (state.layer) c.globalAlpha = 0.35;
      drawFloor(
        c,
        p,
        shapes,
        ref,
        s,
        floorX,
        floorY,
        visible,
        ref && !state.layer ? baseCols : null,
      );
      if (state.layer) c.globalAlpha = 0.65;
      drawTerrain(c, p, island, ref, 0, s, X, Y, visible);
      c.restore();
    }
    if (relief) drawRelief(c, relief, s);
    c.save();
    if (land && state.range !== 3 && $('limit').checked) c.clip(land);
    if (output || state.grid) {
      if (!output && state.referenceGrid && s >= 16) {
        const guideX = offset ? X : floorX,
          guideY = offset ? Y : floorY;
        c.strokeStyle = '#385e6a2b';
        c.lineWidth = 0.8;
        if (!(offset && (state.mode === 'items' || state.action === 'move'))) c.setLineDash([2, 3]);
        c.beginPath();
        for (let x = xmin; x <= xmax + 1; x++) {
          c.moveTo(guideX(x), Y(zmax));
          c.lineTo(guideX(x), Y(zmin - 1));
        }
        for (let z = zmin - 1; z <= zmax; z++) {
          c.moveTo(X(xmin), guideY(z));
          c.lineTo(X(xmax + 1), guideY(z));
        }
        c.stroke();
        c.setLineDash([]);
      }
      for (let type of [0, 1]) {
        if (!type && s < 3) continue;
        c.lineWidth = type ? (output ? 1.6 : s >= 30 ? 1.35 : 1) : output || s >= 30 ? 1 : 0.65;
        c.strokeStyle = output
          ? type
            ? '#2a625680'
            : s < 6
              ? '#466d602f'
              : '#466d6040'
          : type
            ? '#456d7857'
            : s < 6
              ? '#60726d28'
              : '#52696840';
        c.beginPath();
        for (let x = xmin; x <= xmax + 1; x++)
          if (+(x % 10 === 0) === type) {
            let q = Math.floor(gridX(x)) + 0.5;
            c.moveTo(q, Y(zmax));
            c.lineTo(q, Y(zmin - 1));
          }
        for (let z = zmin; z <= zmax + 1; z++)
          if (+(z % 10 === 0) === type) {
            let q = Math.floor(gridY(z - 1)) + 0.5;
            c.moveTo(X(xmin), q);
            c.lineTo(X(xmax + 1), q);
          }
        c.stroke();
      }
      if (s >= 16 && !output) {
        c.fillStyle = '#234f5a66';
        const r = Math.min(2.1, s * 0.055);
        c.beginPath();
        for (let z = zmin; z <= zmax; z++)
          for (let x = xmin; x <= xmax; x++) {
            const a = gridX(x),
              b = gridY(z);
            c.moveTo(a + r, b);
            c.arc(a, b, r, 0, 2 * Math.PI);
          }
        c.fill();
      }
    }
    c.restore();
    if (s >= 16 && state.layer) {
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font =
        'bold ' +
        Math.min(17, s * 0.55) +
        'px IslandFont, "PingFang SC", "Microsoft YaHei", sans-serif';
      for (let z = zmin; z <= zmax; z++)
        for (let x = xmin; x <= xmax; x++) {
          const i = idx(x, z);
          if (f[i] || (ref && shapes[3 * i])) {
            const v = plannedHeight(i, ref);
            c.fillStyle = v >= 5 ? 'white' : '#27413d';
            c.fillText(gameLevel(v), X(x) + s / 2, Y(z) + s / 2);
          }
        }
    }
    drawBoundary(c, boundary(), gridX, gridY, s, visible);
    if ($('outline').checked) {
      c.lineWidth = output ? 3 : 1.6;
      c.strokeStyle = '#c56844';
      c.setLineDash([6, 5]);
      const [west, east, south, north] = bounds[2];
      c.strokeRect(X(west), Y(north), (east - west + 1) * s, (north - south + 1) * s);
      c.setLineDash([]);
    }
    const showMarks =
      state.layer && ref && island.sources && state.heightMarks !== false && s >= markZoom;
    renderFixed(island, c, s, X, Y, output, offset, showMarks);
    if (!state.layer || (!output && !state.review)) {
      c.save();
      if (state.layer) c.globalAlpha = 0.6;
      drawObjects(
        c,
        p,
        output || state.review ? null : state.placement,
        s,
        floorX,
        floorY,
        visible,
        output || state.review ? null : state.batch,
      );
      c.restore();
    }
    // The plaza mask hides the height numbers, but its supports still
    // affect construction next to it. Keep their source marks visible.
    if (showMarks) {
      c.save();
      for (let z = zmin; z <= zmax; z++)
        for (let x = xmin; x <= xmax; x++) {
          const i = idx(x, z);
          const mark = !p.h[i] && heightMarker(island.sources[i]);
          if (mark) drawHeightMark(c, mark, X(x) + s * 0.2, Y(z) + s * 0.2, s);
        }
      c.restore();
    }
    const badges = !output && drawLoads?.(c, (x, z) => [X(x), Y(z - 1)], w, h, s, state.hover);
    if (!output && !state.review && !state.selecting && !state.draft && !state.drag) {
      const project = (x, z) => [X(x), Y(z - 1)];
      drawLayerHighlight(c, state.layerHighlight, project);
      drawInspection(c, state.inspection, project);
    }
    if (!output && state.selecting && state.drag?.type === 'select') {
      const [a, b, l, u] = rect(state.drag.start, state.drag.last);
      c.fillStyle = '#0d8c7340';
      c.fillRect(X(a), Y(u), (b - a + 1) * s, (u - l + 1) * s);
      c.strokeStyle = '#006651';
      c.lineWidth = 2;
      c.strokeRect(X(a), Y(u), (b - a + 1) * s, (u - l + 1) * s);
    }
    if (
      !output &&
      !state.review &&
      !state.selecting &&
      !state.draft &&
      state.hover &&
      !state.placement &&
      !state.batch &&
      state.tool !== 5 &&
      (inside(state.hover.x, state.hover.z, 3) || state.drag?.stroke?.circle)
    ) {
      const clear = state.tool === 2 || state.action === 'clear';
      const valid = !problem(state.hover.x, state.hover.z, state.tool === 2, state.hover.world);
      if (usesCircle(state)) {
        const shape = state.drag?.stroke?.circle ?? circleAt(state.hover, state.circle);
        drawCircle(c, shape, offset, (x, z) => [X(x), Y(z - 1)], !valid, clear);
      } else {
        const q =
          state.drag && state.drag.type === 1
            ? rect(state.drag.start, state.hover)
            : brushBox(state.hover);
        const direction = state.tool === 0 && trimDirection(state, state.hover);
        const [dx, dz] = corners[direction || 0];
        const box = direction
          ? [gridX(q[0]) + (dx > 0 ? s / 2 : 0), gridY(q[3]) + (dz < 0 ? s / 2 : 0), s / 2, s / 2]
          : [gridX(q[0]), gridY(q[3]), (q[1] - q[0] + 1) * s, (q[3] - q[2] + 1) * s];
        if (!state.drag && [0, 2, 7].includes(state.tool)) {
          c.fillStyle = !valid ? '#e448343f' : clear ? '#ff872039' : '#0edbae35';
          c.fillRect(...box);
        }
        c.strokeStyle = !valid ? '#bd402e' : clear ? '#b75b21' : '#0c594b';
        c.lineWidth = 2;
        c.strokeRect(...box);
      }
      drawInspection(
        c,
        state.drag?.stroke?.conflict || state.forecastIssue,
        (x, z) => [X(x), Y(z - 1)],
        true,
      );
    }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    let fs = output ? 26 : clamp(s * 1.6, 10, 17);
    c.font = 'bold ' + fs + 'px IslandFont, "PingFang SC", "Microsoft YaHei", sans-serif';
    if (output || $('names2').checked)
      for (let t of p.labels) {
        if (fixedAt(t.x, t.z) || (output && !inside(t.x, t.z, 3))) continue;
        let x = X(t.x) + s / 2,
          y = Y(t.z) + s / 2,
          v = c.measureText(t.t).width + fs;
        if (
          badges &&
          badges.some(
            ([u, b, r]) => Math.abs(u - x) < (v + r) / 2 + 3 && Math.abs(b - y) < 12 + fs * 0.85,
          )
        )
          continue;
        c.fillStyle = '#164844ec';
        c.beginPath();
        c.roundRect(x - v / 2, y - fs * 0.85, v, fs * 1.7, fs * 0.55);
        c.fill();
        c.fillStyle = 'white';
        c.fillText(t.t, x, y);
      }
    if (!output && !state.review && !state.selecting)
      drawPartFrame(c, state, (x, z) => [X(x), Y(z - 1)]);
    if (!output && !state.review && !state.selecting && !state.draft)
      drawSelection(c, state.batch, (x, z) => [floorX(x), floorY(z - 1)]);
    if (state.measure && !output) {
      let [a, b] = state.measure;
      c.strokeStyle = '#b5422a';
      c.lineWidth = 2.5;
      c.beginPath();
      c.moveTo(gridX(a.x) + s / 2, gridY(a.z) + s / 2);
      c.lineTo(gridX(b.x) + s / 2, gridY(b.z) + s / 2);
      c.stroke();
      for (let p of [a, b]) {
        c.fillStyle = '#b5422a';
        c.beginPath();
        c.arc(gridX(p.x) + s / 2, gridY(p.z) + s / 2, 4, 0, 7);
        c.fill();
      }
    }
    c.restore();
    if (!output) {
      chart.rulers(c, w, h, s, gridX, gridY, state.hover);
      return;
    }
    const [left, right, bottom, top] = gridBounds(bounds[state.range], offset);
    const tx = X(a) - 9,
      ty = Y(u) - 12;
    c.font =
      'bold ' + (output ? 19 : 11) + 'px IslandFont, "PingFang SC", "Microsoft YaHei", sans-serif';
    c.textBaseline = 'middle';
    c.textAlign = 'center';
    const interval = s < 4 ? 20 : s >= 45 ? 1 : s >= 22 ? 5 : 10;
    function text(t, x, y) {
      c.lineWidth = output ? 5 : 3;
      c.strokeStyle = '#e2f3eef2';
      c.strokeText(t, x, y);
      c.fillStyle = '#194e49';
      c.fillText(t, x, y);
    }
    for (let x = left; x <= right; x++) if (x % interval === 0) text(x, gridX(x) + s / 2, ty);
    c.textAlign = 'right';
    for (let z = bottom; z <= top; z++) if (z % interval === 0) text(z, tx, gridY(z) + s / 2);
    if (output) {
      c.textAlign = 'left';
      c.font = 'bold 29px IslandFont, "PingFang SC", "Microsoft YaHei", sans-serif';
      text(
        '莫建 MoBuild' +
          (state.board ? '   ·   ' + state.board.name.slice(0, 34) : '') +
          '   ' +
          (right - left + 1) +
          ' × ' +
          (top - bottom + 1) +
          ' 格   ·   ' +
          (state.layer ? '层高' : '地面') +
          (state.mode ? '   ·   ' + gridNames[+!!offset] : ''),
        X(a),
        35,
      );
      if (showMarks) {
        c.font = 'bold 22px IslandFont, "PingFang SC", "Microsoft YaHei", sans-serif';
        for (const [mark, label, left] of [
          [1, '推算层高', w - 430],
          [2, '待定（暂用估值）', w - 270],
        ]) {
          drawHeightMark(c, mark, left, 35, 40);
          text(label, left + 16, 35);
        }
      }
      c.font = '21px IslandFont, "PingFang SC", "Microsoft YaHei", sans-serif';
      text(
        'X ' +
          left +
          ' – ' +
          right +
          '   /   Z ' +
          bottom +
          ' – ' +
          top +
          '      固定用地占 ' +
          fixedCount() +
          ' 地形格（' +
          reserveTag() +
          '）      每小格 1 格，粗线间隔 10 格      +Z ↑   +X →',
        X(a),
        h - 29,
      );
    }
  }

  function brushBox(p) {
    const n =
      !['trim', 'move'].includes(state.action) &&
      state.mode !== 'items' &&
      [0, 2, 7].includes(state.tool)
        ? +$('brush').value
        : 1;
    return footprint(p, n);
  }

  function printMap(c) {
    let [a, b, l, u] = island.bounds[state.range],
      s = 20;
    c.width = (b - a + 1) * s + 164;
    c.height = (u - l + 1) * s + 170;
    draw(c.getContext('2d'), c.width, c.height, s, 92 - (a - 321) * s, 102 - (310 - u) * s, true);
  }

  return {
    chrome,
    boundary,
    sheet,
    field,
    paintValue,
    plannedHeight,
    inside,
    writable,
    surfaceAt,
    floorProblem,
    targetProblem,
    problem,
    worldAt,
    fillBox,
    rel,
    draw,
    brushBox,
    printMap,
  };
}
