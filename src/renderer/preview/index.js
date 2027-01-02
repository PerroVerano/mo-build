import {
  positioned,
  gridShift,
  cellCenter,
  cellAt,
  FLOOR_OFFSET,
  supportedHeight,
} from '../../core/grid.js';
import { idx, palette, fixedNames, levels, heightMarker } from '../../core/island.js';
import { gameLevel } from '../../core/rules.js';
import { clamp, note } from '../map/index.js';
import { createMesh } from './mesh.js';
import { bankCut, riverDepth, surfaceLevel } from './water.js';
import { initGL } from './graphics.js';
import { projection, fitScale, terrainHit } from './projection.js';
import { isStructure, structureName, structureLevel } from '../../core/structures.js';
import { structureOutline } from '../structure-model.js';
import { drawBlockedBridge } from '../map/structures.js';
import { itemBounds, firstItem, firstStructure } from './items.js';
import { inFront, polygon } from '../overlay.js';
import { attachPaint } from './paint.js';
import { footprint } from '../stroke.js';
import { circleAt } from '../../core/circle.js';
import { circlePen } from '../circle/tool.js';
import { drawCircle } from '../circle/overlay.js';
import { drawInspection } from '../checks.js';
import { drawLayerHighlight } from '../layers/highlight.js';
import {
  surfaces,
  referenceNames,
  dimensions,
  covers,
  referenceTerrain,
  heightAt,
  touchesFloor,
  prints,
} from '../../core/construction.js';
import { exposedRidge, ridgeCutAway, notchGeometry } from '../../core/corners.js';
import { drawPartFrame } from '../parts/visual.js';
import { boxOf } from '../../core/components.js';
import { drawTableTarget } from '../items/target.js';
import { drawSelection } from '../items/multi-draw.js';
import { itemFaces } from '../item-model.js';
import { saveCanvas, exportName } from '../files.js';
import { icon } from '../icons.js';

export function attachPreview(editor, graphics = initGL) {
  const {
    document,
    window,
    state,
    $,
    island,
    tools,
    select,
    buttons,
    resize,
    flash,
    refresh,
    download,
  } = editor;
  const { fixedAt } = island;
  const { worldAt, sheet, writable } = editor.map;
  function switchMode(next, point) {
    if (state.selecting || state.drag || state.batch?.gesture || next === state.in3D) return;
    editor.placement.reset(true);
    if (!next) state.preview?.cancel();
    $('drawer').classList.remove('open');
    $('msg').hidden = true;
    state.space = false;
    $('stage').classList.remove('hand');
    state.in3D = next;
    document.body.classList.toggle('in3d', next);
    select('modes', +next);
    if (next) {
      try {
        state.preview ??= createPreview();
        state.preview.sync(true);
        if (state.batch) state.preview.edit(true);
        if (state.review) {
          state.preview.material();
          editor.agent.frameReview();
        }
      } catch (e) {
        console.error(e);
        switchMode(false);
        flash(e.message);
        return;
      }
    } else {
      tools();
      if (point) {
        state.size = Math.max(20, state.size);
        const [u, v] = cellCenter(point.x, point.z, gridShift(state));
        state.left = (state.cw + 30) / 2 - (u - 321) * state.size;
        state.topY = (state.ch + 22) / 2 - (311 - v) * state.size;
        state.hover = { x: point.x, z: point.z };
        state.measure = null;
        flash(
          note(point) +
            (writable(point.x, point.z)
              ? ' · 已定位'
              : fixedAt(point.x, point.z)
                ? ' · 固定用地'
                : ' · 超出绘制范围'),
        );
      }
      if (state.review) {
        resize();
        editor.agent.frameReview();
      }
      refresh();
    }
  }
  buttons('modes').forEach((b, i) => (b.onclick = () => switchMode(!!i)));
  function previewCell(x, z, ref, page = sheet()) {
    const { shapes } = island;
    const i = idx(x, z),
      shape = shapes[3 * i],
      lock = fixedAt(x, z),
      g = page.ground[i];
    if (!shape && !lock && !g && !page.h[i] && !touchesFloor(page, i)) return null;
    const h = lock ? shapes[3 * i + 2] : heightAt(page, shapes, ref, i);
    const baseKind = lock
      ? 19 + lock
      : ref && !page.h[i]
        ? referenceTerrain(page, shapes, i)
        : shape === 2
          ? 2
          : 0;
    const kind = lock || !g ? baseKind : 6 + g;
    const name = lock
      ? fixedNames[lock - 1] + ' · 固定用地'
      : g
        ? g === 1 && page.paving[i]
          ? surfaces[page.paving[i]][0]
          : palette[g][0]
        : referenceNames[kind] || '留白';
    return {
      x,
      z,
      h: [h, h, h, h],
      kind,
      baseKind,
      name,
      heightMark: ref && !page.h[i] ? heightMarker(island.sources?.[i]) : 0,
      paving: lock ? 0 : page.paving[i],
      stamp: lock ? 0 : page.stamp[i],
      cut: lock ? 0 : page.cut[i],
      ridge: lock ? 0 : page.ridge[i],
      notch: lock ? 0 : page.notch[i],
      under: lock ? 0 : page.under[i],
    };
  }

  function createPreview() {
    const cells = new Map(),
      key = (x, z) => x * 512 + z,
      mesh = createMesh(cells, key, writable);
    const { get, height } = mesh;
    function displayHeight(x, z) {
      const cell = get(x, z);
      return cell ? surfaceLevel(cell) : 0;
    }
    const canvas = $('scene');
    $('grid').checked = state.grid;
    const PI = Math.PI,
      rad = PI / 180,
      cam = { a: -14 * rad, p: 48 * rad },
      tags = $('tags3'),
      c = tags.getContext('2d');

    const dirty = new Set();
    const view = {
      cells,
      key,
      mesh,
      canvas,
      cam,
      dirty,
      W: 0,
      H: 0,
      base: 0,
      pin: null,
      mode: 0,
      perspective: false,
      reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)'),
      gain: 2,
      cursor: null,
      job: null,
      action: 0,
      pen: 0,
      coastDirty: false,
    };
    const createRenderer = () =>
      graphics({
        canvas,
        view,
        mesh,
        cam,
        $,
        footprint,
        sheet,
        state,
        island,
        problem: editor.map.problem,
        boundary: editor.map.boundary,
      });
    let raf = 0;
    view.render = createRenderer();
    function resize3() {
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (!state.in3D || !w || !h || (w === view.W && h === view.H)) return;
      const old = view.base;
      view.W = w;
      view.H = h;
      view.base = Math.min(view.W / 216, view.H / 190);
      const r = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(6800000 / view.W / view.H));
      canvas.width = tags.width = Math.round(view.W * r);
      canvas.height = tags.height = Math.round(view.H * r);
      c.setTransform(tags.width / view.W, 0, 0, tags.height / view.H, 0, 0);
      if (cam.frame) cam.s = fitScale(view, cam.frame);
      else if (old) cam.s *= view.base / old;
      draw();
    }
    function focus(box, all = false) {
      const [a, b, l, u] = box;
      if (all) {
        cam.a = -14 * rad;
        cam.p = 48 * rad;
      }
      cam.x = (a + b + 1) / 2;
      cam.z = (l + u + 1) / 2;
      cam.h = all ? 1 : Math.max(0, height(cam.x, cam.z));
      let low = cam.h,
        high = cam.h;
      for (const cell of cells.values()) {
        const { x, z, h } = cell;
        if (x < a || x > b || z < l || z > u) continue;
        low = Math.min(low, surfaceLevel(cell));
        high = Math.max(high, h[0]);
      }
      cam.frame = { width: b - a + 1, depth: u - l + 1, low, high };
      cam.s = fitScale(view, cam.frame);
      view.pin = null;
      showPin();
      draw();
    }
    function all() {
      const box = island.bounds[0].slice();
      for (const { x, z } of cells.values()) {
        box[0] = Math.min(box[0], x);
        box[1] = Math.max(box[1], x);
        box[2] = Math.min(box[2], z);
        box[3] = Math.max(box[3], z);
      }
      focus(box, true);
    }
    function area() {
      const [x, z] = worldAt((state.cw + 30) / 2, (state.ch + 22) / 2);
      cam.x = clamp(x, 321, 515);
      cam.z = clamp(z, 132, 311);
      cam.h = Math.max(0, height(cam.x, cam.z));
      cam.frame = null;
      cam.s = state.size;
      view.pin = null;
      showPin();
      draw();
    }
    function latest() {
      const b = state.history.recent;
      if (!b) return;
      focus([b[0] - 6, b[1] + 6, b[2] - 6, b[3] + 6]);
    }
    let renderedDraft, renderedPart;
    function syncPart() {
      const d = state.draft;
      if (!d || renderedDraft !== d) return sync(false);
      const next = d.result?.instance;
      // A valid move restores the underlay at the source. An invalid move
      // shows the committed island, including the original instance.
      if (d.move && !!renderedPart !== !!next)
        paintControls.updatePart(state.board.plan.instances.find((p) => p.id === d.move));
      paintControls.updatePart(renderedPart);
      paintControls.updatePart(next);
      renderedPart = next;
      paint();
    }
    function sync(follow) {
      resize3();
      const changedSheet = view.active !== state.board;
      view.active = state.board;
      const ref = ($('base3').checked = $('original').checked);
      cells.clear();
      for (let z = 132; z <= 310; z++)
        for (let x = 321; x <= 514; x++) {
          const q = previewCell(x, z, ref);
          if (q) cells.set(key(x, z), q);
        }
      dirty.clear();
      view.coastDirty = false;
      view.render.update();
      renderedDraft = state.draft;
      renderedPart = renderedDraft?.result?.instance;
      view.cursor = null;
      if (follow || changedSheet) view.action = 0;
      else if (view.action) state.layer = view.action - 1;
      showTools();
      $('viewName').textContent = state.board.name;
      $('latest3').disabled = !state.history.recent;
      view.pin = null;
      if (follow && state.history.recent && state.history.recent !== state.history.seen) latest();
      else if (changedSheet || !cam.s) {
        if (state.history.camera) {
          Object.assign(cam, state.history.camera);
          if (cam.frame) cam.s = fitScale(view, cam.frame);
        } else if (state.size > state.baseSize * 1.4) area();
        else all();
      }
      if (follow && state.draft) focus(boxOf(state.draft));
      if (follow) state.history.seen = state.history.recent;
      showPin();
      paint();
    }
    function draw() {
      if (!raf)
        raf = window.requestAnimationFrame(() => {
          raf = 0;
          if (state.in3D) paint();
        });
    }
    function itemLevel(item) {
      if (isStructure(item)) return structureLevel(item, height);
      const [w, d] = dimensions(item);
      return supportedHeight(item.x, item.z, w, d, height);
    }
    function itemExtent(item) {
      return itemBounds(item, itemLevel(item), projection(view).project);
    }
    function pickItem(u, v) {
      const lens = projection(view);
      const ray = lens.ray(u, v);
      const picked = firstItem(sheet().items, itemLevel, ray, view.gain);
      if (!picked) return null;
      const terrain = terrainHit(ray, sample);
      if (terrain && terrain.t < picked.t - 1e-6) return null;
      if (
        firstStructure(view.crossings?.models ?? sheet().structures, height, ray, view.gain)?.t <
        picked.t
      )
        return null;
      return {
        itemIndex: picked.itemIndex,
        world: lens.plane(u, v, picked.base) ?? [picked.x, picked.z],
      };
    }
    function drawPlacement(project) {
      const draft = state.placement;
      if (!draft || view.exporting || !positioned(draft.item)) return;
      if (draft.table !== undefined) {
        const host = sheet().items[draft.table];
        const base = itemLevel(host);
        const level = Math.max(
          ...itemFaces({ ...host, top: undefined }).flatMap((f) => f.points.map((p) => p[2])),
        );
        return drawTableTarget(
          c,
          host,
          (x, z) => project(x + FLOOR_OFFSET, z - FLOOR_OFFSET, base, level),
          draft.problem,
        );
      }
      const { x, z } = draft.item,
        [w, d] = dimensions(draft.item);
      const h = itemLevel(draft.item);
      const s = draft.item;
      const points =
        isStructure(s) && !draft.problem
          ? structureOutline(s).map(([a, b, rise, lift]) => project(a, b, h + rise, lift))
          : [
              [x, z],
              [x + w, z],
              [x + w, z + d],
              [x, z + d],
            ].map(([a, b]) => project(a + FLOOR_OFFSET, b - FLOOR_OFFSET, h, 0.03));
      if (s.kind === 'bridge' && draft.problem) return drawBlockedBridge(c, points);
      c.save();
      c.beginPath();
      polygon(c, points);
      c.strokeStyle = draft.problem ? '#dc4738' : '#0b976e';
      c.fillStyle = draft.problem ? '#ff514d55' : '#36f1b035';
      c.lineWidth = 2.5;
      c.fill();
      c.stroke();
      c.restore();
    }
    function paint() {
      flushMesh();
      const lens = projection(view);
      const { project } = lens;
      view.render(lens);
      c.clearRect(0, 0, view.W, view.H);
      const badges =
        !view.exporting &&
        editor.loads.draw(
          c,
          (x, z) => project(x, z, displayHeight(x, z), 0.05),
          view.W,
          view.H,
          cam.s,
          view.action ? view.cursor : view.loadCursor,
          true,
        );
      if (!view.exporting && !state.review)
        drawPartFrame(c, state, (x, z) => project(x, z, 0, 0.08), true);
      if (!view.exporting && !state.review && !state.draft) {
        const cellPoint = (a, b, { x, z, w = 1, d = 1 }, floor) => {
          const h = floor ? supportedHeight(x, z, w, d, height) : displayHeight(x, z);
          return project(a, b, h, 0.04);
        };
        if (!view.job) {
          drawLayerHighlight(c, state.layerHighlight, cellPoint);
          drawInspection(c, state.inspection, cellPoint);
        }
        if (view.cursor && view.pen === circlePen && view.action) {
          const shape = view.job?.circle ?? circleAt(view.cursor, state.circle);
          const invalid = editor.map.problem(view.cursor.x, view.cursor.z);
          const shift = gridShift(state);
          drawCircle(
            c,
            shape,
            shift,
            (x, z, h) => project(x, z, h, 0.05),
            invalid,
            state.action === 'clear',
            (x, z) => (shift ? supportedHeight(x, z, 1, 1, height) : displayHeight(x, z)),
          );
        }
        if (view.cursor)
          drawInspection(c, view.job ? view.job.conflict : state.forecastIssue, cellPoint, true);
      }
      drawPlacement(project);
      if (!view.exporting && !state.review && !state.draft)
        drawSelection(
          c,
          state.batch,
          (x, z, item) => project(x + FLOOR_OFFSET, z - FLOOR_OFFSET, itemLevel(item), 0.04),
          (item) => itemBounds(item, itemLevel(item), project),
        );
      $('needle').setAttribute('transform', 'rotate(' + -cam.a / rad + ' 20 20)');
      if (!$('names3').checked) return;
      const boxes = badges ? badges.map(([x, y, w]) => [x, y + 18, w]) : [];
      c.font = 'bold 12px "PingFang SC","Microsoft YaHei",sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      function label(x, z, t, lock) {
        const point = project(x + 0.5, z + 0.5, displayHeight(x, z));
        if (!inFront(point)) return;
        const [u, v] = point;
        const w = c.measureText(t).width + 16;
        if (
          u < w / 2 ||
          v < 31 ||
          u > view.W - w / 2 ||
          v > view.H - 6 ||
          boxes.some(([px, py, pw]) => Math.abs(px - u) < (pw + w) / 2 + 4 && Math.abs(py - v) < 28)
        )
          return;
        boxes.push([u, v, w]);
        c.fillStyle = lock ? '#425771e8' : '#134c45ed';
        c.beginPath();
        c.roundRect(u - w / 2, v - 30, w, 22, 7);
        c.fill();
        c.beginPath();
        c.moveTo(u - 4, v - 9);
        c.lineTo(u, v - 3);
        c.lineTo(u + 4, v - 9);
        c.fill();
        c.fillStyle = '#fffef4';
        c.fillText(t, u, v - 18);
      }
      island.lots.forEach(([x, z, w, d], i) =>
        label(x + Math.floor(w / 2), z + Math.floor(d / 2), fixedNames[i], true),
      );
      for (const { x, z, t } of sheet().labels) if (!fixedAt(x, z)) label(x, z, t, false);
    }
    function plane(u, v, level) {
      return projection(view).plane(u, v, level);
    }
    function move(dx, dz) {
      cam.frame = null;
      cam.x = clamp(cam.x + dx, 301, 535);
      cam.z = clamp(cam.z + dz, 107, 339);
    }
    function terrainLevel(lens, u, v) {
      if (!view.perspective) return cam.h;
      const ray = lens.ray(u, v);
      const anchor = terrainHit(ray, sample);
      return anchor ? ray.h + ray.dh * anchor.t : null;
    }
    function pan(dx, dy, u, v) {
      const lens = projection(view);
      const level = terrainLevel(lens, u, v) ?? cam.h;
      const from = lens.plane(u, v, level),
        to = lens.plane(u + dx, v + dy, level);
      if (
        from &&
        to &&
        Math.hypot(from[0] - to[0], from[1] - to[1]) <= (10 * Math.hypot(dx, dy)) / cam.s
      )
        return move(from[0] - to[0], from[1] - to[1]);
      // At the horizon the drag plane is infinitely far away. Use the
      // centre's rate of travel instead of jumping to a map boundary.
      const [ca, sa, sp] = lens.angle;
      move((-dx * ca + (dy * sa) / sp) / cam.s, (dx * sa + (dy * ca) / sp) / cam.s);
    }
    // Pick the physical terrain first. Preserve the hit point within the face,
    // because each quarter can belong to a different paving or item cell.
    function snapped(u, v, q = sample(u, v)) {
      if (!q) return null;
      const p = cellAt(u, v, gridShift(state));
      const world = [u, v];
      const {
        lock,
        paved,
        plazaRim,
        civicWing,
        material,
        finish,
        stamp,
        reference,
        shore,
        estimate,
      } = editor.map.surfaceAt({
        world,
      });
      let name;
      if (lock)
        name =
          fixedNames[(paved || lock) - 1] +
          ' · 固定用地' +
          (plazaRim ? ' · 半格草皮' : civicWing ? ' · 侧边草皮' : '') +
          (reference ? ' · ' + referenceNames[reference] : '');
      else if (stamp) name = prints[stamp];
      else if (finish) name = surfaces[finish][0];
      else if (material) name = palette[material][0];
      else if (!estimate || (reference && reference !== 3))
        name = referenceNames[reference || q.baseKind] || '留白';
      const hint = [name, shore && !view.action && '临海', estimate].filter(Boolean).join(' · ');
      return { ...q, ...p, world, name: hint };
    }
    function sample(x, z, read = get, trim = false) {
      const p = cellAt(x, z);
      const q = read(p.x, p.z);
      if (!q) return q;
      // Match the mesh's exposed edge and the ground below it. Looking up
      // neighbours on the same frozen surface keeps a whole drag stable.
      const h = q.h[0];
      const nearby = (dx, dz) => read(p.x + dx, p.z + dz);
      const height = (dx, dz) => nearby(dx, dz)?.h[0] ?? -1;
      const code = h && q.ridge && exposedRidge(q.ridge, (dx, dz) => height(dx, dz) < h);
      const { fill } = notchGeometry(height, (dx, dz) => nearby(dx, dz)?.notch);
      if (trim || (!code && !fill)) {
        const bank = bankCut(q, read);
        return bank ? { ...q, bank } : q;
      }
      const u = x - p.x - 0.5,
        v = z - p.z - 0.5;
      // Mountain wedges have their own dry top even beside reference water.
      if (code && ridgeCutAway(code, u, v))
        return { ...q, kind: 0, baseKind: 0, h: Array(4).fill(h - 1) };
      if (!fill) return q;
      return ridgeCutAway(fill, u, v)
        ? { ...q, fill, kind: 0, baseKind: 0, h: Array(4).fill(h + 1) }
        : { ...q, fill };
    }
    function hit(u, v, source = cells, pickStructures = !view.action) {
      const ray = projection(view).ray(u, v);
      const read = (x, z) => source.get(key(x, z));
      // Keep the original top square pickable while trimming. Otherwise
      // a second click through a clipped far corner hits the valley behind it.
      const trim = view.action && state.mode === 'mountain' && state.action === 'trim';
      const found = terrainHit(ray, (x, z) => sample(x, z, read, trim));
      if (pickStructures && sheet().structures.length) {
        const picked = firstStructure(
          view.crossings?.models ?? sheet().structures,
          height,
          ray,
          view.gain,
        );
        if (
          picked &&
          (!found || picked.t < found.t) &&
          !(firstItem(sheet().items, itemLevel, ray, view.gain)?.t < picked.t)
        ) {
          const { structure, base, x, z } = picked;
          const [w, d] = dimensions(structure);
          // Keep clicks exactly on a fascia inside the owning component.
          const left = structure.x + FLOOR_OFFSET,
            bottom = structure.z - FLOOR_OFFSET;
          const u = clamp(x, left + 1e-5, left + w - 1e-5);
          const v = clamp(z, bottom + 1e-5, bottom + d - 1e-5);
          const tile = snapped(u, v);
          if (tile)
            return {
              ...tile,
              structure,
              h: [base],
              name:
                structureName(structure) +
                (structure.kind === 'ramp'
                  ? ' · 向' +
                    ['北', '东', '南', '西'][structure.turn] +
                    '上至第 ' +
                    gameLevel(base + 1) +
                    ' 层'
                  : ' · 长 ' +
                    structure.d +
                    ' 格' +
                    (structure.style === 'teak' ? ' · 宽 2 格，桥面中段高半格' : '')),
            };
        }
      }
      const tile = found && snapped(found.x, found.z, found.cell);
      if (pickStructures && tile && view.crossings?.invalid.length) {
        const structure = view.crossings.invalid.find((s) => covers(s, tile));
        if (structure)
          return { ...tile, structure, name: structureName(structure) + ' · 支撑待修复' };
      }
      return tile;
    }
    // Pick the committed terrain, never the moving preview. Otherwise an
    // elevated component can intercept its own ray and jump under the cursor.
    function partPoint(u, v) {
      const ref = $('original').checked;
      const read = (x, z) =>
        editor.map.inside(x, z, 3) ? previewCell(x, z, ref, state.board.plan) : null;
      const found = terrainHit(projection(view).ray(u, v), (x, z) => sample(x, z, read));
      const world = found ? [found.x, found.z] : plane(u, v, 0);
      if (!world) return null;
      const p = cellAt(...world);
      return editor.map.inside(p.x, p.z, 3) ? { ...p, level: found?.level ?? 0 } : null;
    }
    function zoom(f, u = view.W / 2, v = view.H / 2) {
      const lens = projection(view);
      const anchor = terrainLevel(lens, u, v);
      const level = anchor ?? cam.h;
      const before = lens.plane(u, v, level);
      const next = clamp(
        cam.s * f,
        Math.min(cam.s, view.base * 0.59),
        Math.max(95, view.base * 50),
      );
      if (next === cam.s) return;
      cam.frame = null;
      // Dolly toward the point under the pointer in all three axes. Keeping
      // a fixed orbit height here would let the eye pass under a high terrace.
      cam.h = clamp(level + ((cam.h - level) * cam.s) / next, -riverDepth, 7);
      cam.s = next;
      const after = plane(u, v, level);
      if (
        before &&
        after &&
        (anchor !== null || Math.hypot(before[0] - cam.x, before[1] - cam.z) < 250)
      )
        move(before[0] - after[0], before[1] - after[1]);
      draw();
    }
    function rotate(da, dp) {
      cam.frame = null;
      cam.a += da;
      cam.p = clamp(cam.p + dp, 12 * rad, PI / 2);
      draw();
    }
    function showPin() {
      const text = view.pin ? gameLevel(view.pin.h[0]) + ' 层 · ' + view.pin.name : '';
      $('xy').textContent = view.pin ? note(view.pin) : 'X —　 Z —';
      $('read3').hidden = !view.pin;
      $('read3').textContent = text;
      $('info3').textContent = view.pin ? note(view.pin) + '\n' + text : '单击地块查看详情';
      $('locate3').disabled = !view.pin;
    }
    const projectionButton = $('projection3');
    function syncProjectionButton() {
      projectionButton.innerHTML = icon(view.perspective ? 'perspective' : 'orthographic');
      projectionButton.setAttribute(
        'aria-label',
        view.perspective ? '当前透视，切换到正交 (5)' : '当前正交，切换到透视 (5)',
      );
    }
    function toggleProjection() {
      if (!state.in3D || paintControls.interacting()) return;
      view.perspective = !view.perspective;
      syncProjectionButton();
      if (cam.frame) cam.s = fitScale(view, cam.frame);
      else if (view.perspective) {
        // The centre ray is shared by both projections. A newly raised
        // terrace may lie behind the new near plane at close zoom. Move
        // the pivot along that ray without shifting the point on screen.
        const ray = projection(view).ray(view.W / 2, view.H / 2);
        const surface = terrainHit({ ...ray, near: -Infinity }, sample);
        if (surface && surface.t < ray.near) {
          cam.x = surface.x;
          cam.z = surface.z;
          cam.h = ray.h + surface.t * ray.dh;
        }
      }
      view.loadCursor = view.cursor = null;
      showPin();
      draw();
    }
    projectionButton.onclick = toggleProjection;
    syncProjectionButton();
    function setStyle(i) {
      view.mode = i;
      select('styles3', i);
      $('ramp3').innerHTML = i
        ? levels
            .map(
              (v, j) =>
                '<span style="color:' +
                (j > 4 ? 'white' : '#143937') +
                ';background:' +
                v +
                '">' +
                gameLevel(j) +
                '</span>',
            )
            .join('')
        : '';
      draw();
    }
    buttons('styles3').forEach((b, i) => (b.onclick = () => setStyle(i)));
    select('styles3', 0);
    $('gain').oninput = () => {
      view.gain = +$('gain').value;
      if (cam.frame) cam.s = fitScale(view, cam.frame);
      $('gainText').textContent = view.gain.toFixed(1) + '×';
      draw();
    };
    $('grid').onchange = $('names3').onchange = () => {
      state.grid = $('grid').checked;
      draw();
      refresh();
    };
    $('base3').onchange = () => {
      $('original').checked = $('base3').checked;
      editor.placement.terrainChanged();
      editor.checks.issues();
      sync(false);
    };
    $('locate3').onclick = () => {
      if (view.pin) switchMode(false, view.pin);
    };
    $('all3').onclick = all;
    $('home3').onclick = () => all();
    $('latest3').onclick = latest;
    $('area3').onclick = area;
    $('flat3').onclick = () => {
      cam.frame = null;
      cam.p = PI / 2;
      cam.a = 0;
      draw();
    };
    $('in3').onclick = () => zoom(1.4);
    $('out3').onclick = () => zoom(1 / 1.4);
    function png() {
      if (view.job) return;
      const prev = view.pin,
        oldCursor = view.cursor;
      view.cursor = view.pin = null;
      const result = document.createElement('canvas');
      try {
        view.exporting = true;
        paint();
        result.width = canvas.width;
        result.height = canvas.height;
        const g = result.getContext('2d');
        g.drawImage(canvas, 0, 0);
        g.drawImage(tags, 0, 0);
      } finally {
        view.exporting = false;
        view.pin = prev;
        view.cursor = oldCursor;
        draw();
      }
      const name = exportName(state) + '-3D.png';
      return saveCanvas(result, name, download);
    }
    const xy = (e) => {
      const r = canvas.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };

    const paintControls = attachPaint(editor, view, {
      previewCell,
      snapped,
      pickItem,
      itemLevel,
      itemExtent,
      partPoint,
      hit,
      plane,
      showPin,
      setStyle,
      draw,
      xy,
      zoom,
      pan,
      rotate,
      all,
    });
    const { flushMesh, showTools, keydown, cancel } = paintControls;
    new window.ResizeObserver(resize3).observe(canvas);
    view.reducedMotion?.addEventListener('change', draw);
    canvas.onwebglcontextlost = (e) => {
      e.preventDefault();
      if (state.in3D) {
        switchMode(false);
        flash('3D 显示中断，已切回 2D。蓝图已保留。');
      }
    };
    canvas.onwebglcontextrestored = () => {
      view.render = createRenderer();
      if (state.in3D) sync(false);
    };
    return {
      get,
      paintControls,
      sync,
      syncPart,
      finishPart(resumeEditing) {
        // Resume the previous pen and display style without reselecting its mode.
        view.action = resumeEditing ? state.layer + 1 : 0;
        sync(false);
      },
      png,
      keydown,
      cancel,
      frame: focus,
      toggleProjection,
      camera: () => ({ ...cam }),
      material: () => setStyle(0),
      edit: (on) => paintControls.setAction(on ? state.layer + 1 : 0),
      redraw: draw,
      busy: () => !!view.job || !!state.placement?.pressed || !!state.batch?.gesture,
      stroke: () => view.job,
      pen: () => view.pen,
      rectangle: () => view.pen === 2,
      circle: () => view.pen === circlePen,
    };
  }

  return { switchMode, previewCell, createPreview };
}
