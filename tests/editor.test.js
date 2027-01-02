import { builtins } from '../src/core/library.js';
import { ridgeCuts, ridgeCode } from '../src/core/corners.js';
import { testItems } from './fixtures/items.js';
import { prepareItems } from '../src/core/items.js';
import assert from 'node:assert/strict';
import { newStack, addLayer, toggleLock, renameStep } from '../src/core/layers.js';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import { page } from '../scripts/paths.js';
import { terrainFile } from './fixtures/terrain.js';
import { residentialGameFiles } from './fixtures/game.js';
import { cacheTable } from '../src/core/cache/read.js';
import { importTerrain } from '../src/core/terrain.js';
import { fileMessage } from '../src/renderer/files.js';
import { createEditor } from '../src/renderer/editor.js';
import { projection } from '../src/renderer/preview/projection.js';
import { riverDepth } from '../src/renderer/preview/water.js';
import { canvasGesture } from '../src/renderer/canvas-menu.js';
import { idx, inlandBounds, heightSource } from '../src/core/island.js';
import { gameLevel } from '../src/core/rules.js';
import { gridShift } from '../src/core/grid.js';
import { boardGuide, buildFrame } from '../src/core/builder/guide.js';
import { circleTool, circlePen } from '../src/renderer/circle/tool.js';
import { floorKind, roadCorner } from '../src/core/construction.js';
import { readMap, readProject, createProject, writeProject } from '../src/core/project.js';
import { town } from '../src/core/town.js';
import { terrace } from './fixtures/terrace.js';
import { blankPart, placePart, detachPart } from '../src/core/components.js';
prepareItems(testItems())();
const file = readFileSync(page, 'utf8');
const island = readMap(file);
function exampleProject() {
  const p = createProject(island);
  const grouped = placePart(island, p.boards[0].plan, terrace, { x: 360, z: 278 }).plan;
  p.boards.push(
    { name: '欧式小镇', id: 'plan-2', stack: newStack(), guide: 'town', plan: town(island) },
    { name: '梯田试验区', id: 'plan-3', stack: newStack(), plan: grouped },
  );
  return p;
}

function setup(input = file, saveResult = true) {
  let elements = {},
    blob,
    downloadName;
  function stub() {
    return {
      value: '',
      clientWidth: 1000,
      clientHeight: 800,
      style: { setProperty() {} },
      classList: { toggle() {}, remove() {}, contains: () => false },
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      setPointerCapture() {},
      getContext() {
        return { setTransform() {}, clearRect() {} };
      },
      setAttribute() {},
      children: [],
      append(child) {
        this.children.push(child);
      },
      replaceChildren() {
        this.children = [];
      },
      querySelectorAll() {
        return [];
      },
      get valueAsNumber() {
        return Number(this.value);
      },
      get validity() {
        return { valid: this.value >= this.min && this.value <= this.max };
      },
      close() {},
      showModal() {},
    };
  }
  const document = {
    body: stub(),
    querySelector: () => null,
    documentElement: { outerHTML: file },
    getElementById: (k) => (elements[k] ??= stub()),
    createElement: stub,
  };
  document.getElementById('limit').checked = true;
  document.getElementById('brush').value = 1;
  document.getElementById('size3').value = 1;

  const window = {
    devicePixelRatio: 1,
    requestAnimationFrame: () => 1,
    setTimeout: () => 1,
    ResizeObserver: class {
      observe() {}
    },
    confirm: () => true,
  };
  const graphics = () => Object.assign(() => {}, { update() {} });
  const download = (b, name) => {
    blob = b;
    downloadName = name;
    return true;
  };
  const project = input === file ? exampleProject() : readProject(input, island.shapes);
  const editor = createEditor(document, window, { graphics, download, project });
  // The workspace normally attaches IndexedDB. Unit tests control the write result.
  editor.projects.browser = {
    save: () => saveResult,
    changed() {},
    saved: () => false,
    remember() {},
    discard() {},
  };
  const { state, $, map } = editor;
  return {
    ...editor,
    ...map,
    ...editor.island,
    ...editor.lots,
    idx,
    getDownloadName: () => downloadName,
    getBlob: () => blob,
    api: window.MoBuild,
    setHeight: (n) => {
      state.mode = 'mountain';
      state.absolute = true;
      state.layer = 1;
      state.colors[1] = n;
    },
    setActive: (n) => (state.active = n),
    setRange: (n) => (state.range = n),
    get sheets() {
      return state.project.boards.map((v) => v.plan);
    },
    openPreview() {
      editor.switchMode(true);
      const preview = state.preview;
      const { setPen, beginStroke } = preview.paintControls;
      return {
        ...preview,
        ...preview.paintControls,
        start(action, pen, col, delta, width, point) {
          editor.construction.chooseMode(action === 1 ? 'road' : 'mountain');
          if (action === 1) editor.construction.chooseSurface('zone');
          else if (delta) editor.construction.chooseAction(delta > 0 ? 'draw' : 'clear');
          else {
            state.absolute = true;
            editor.tools();
          }
          if (pen !== 3 && !delta) $('swatches').children[col].onclick();
          setPen(pen);
          $('size3').value = width;
          beginStroke(point);
        },
      };
    },
  };
}
function pointer(editor, type, x, z, options = {}) {
  const { state, $ } = editor;
  $('board')['onpointer' + type]({
    clientX: state.left + (x - 321 + 0.5 + gridShift(state)) * state.size,
    clientY: state.topY + (310 - z + 0.5 + gridShift(state)) * state.size,
    button: 0,
    pointerId: 1,
    ...options,
  });
}
test('画布右键识别触控板辅助点按和同帧往返，不重复响应原生菜单', () => {
  const canvas = {},
    navigator = { platform: 'MacIntel' };
  let opened = 0;
  const gesture = canvasGesture({ window: { navigator } }, canvas, () => opened++);
  const down = { button: 0, ctrlKey: true, clientX: 140, clientY: 250 };
  assert.ok(gesture.begin(down));
  assert.ok(gesture.nearStart({ clientX: 142, clientY: 252 }));
  assert.equal(
    gesture.nearStart({
      ...down,
      getCoalescedEvents: () => [{ clientX: 159, clientY: 250 }, down],
    }),
    false,
  );
  canvas.oncontextmenu({ preventDefault() {} });
  assert.equal(opened, 0);
  canvas.oncontextmenu({ preventDefault() {} });
  assert.equal(opened, 1);
  navigator.platform = 'Win32';
  assert.equal(gesture.begin(down), false);
  assert.ok(gesture.begin({ ...down, button: 2 }));
});
test('2D 直线预览可收回，Shift 锁轴，吸管回到原绘制工具，笔画按整笔撤销', () => {
  const ed = setup();
  ed.construction.chooseMode('river');
  ed.changeTool(7);
  pointer(ed, 'down', 370, 240);
  pointer(ed, 'move', 375, 245);
  assert.equal(ed.sheet().ground[idx(375, 245)], 3);
  pointer(ed, 'move', 376, 242, { shiftKey: true });
  assert.equal(ed.sheet().ground[idx(375, 245)], 0);
  pointer(ed, 'up', 376, 242, { shiftKey: true });
  assert.deepEqual([...ed.sheet().ground.slice(idx(370, 240), idx(377, 240))], Array(7).fill(3));
  assert.equal(ed.sheet().ground.filter(Boolean).length, 7);
  ed.construction.chooseMode('road');
  ed.changeTool(6);
  // The NW quarter of this road tile is in the river.
  pointer(ed, 'down', 371.75, 240.25);
  pointer(ed, 'up', 371.75, 240.25);
  assert.equal(ed.state.mode, 'river');
  assert.equal(gridShift(ed.state), 0);
  assert.equal(ed.state.tool, 7);
  assert.equal(ed.state.revision, 1);
  ed.travel(true);
  assert.equal(ed.sheet().ground.some(Boolean), false);
  ed.travel(false);
  const preview = ed.openPreview();
  assert.equal(preview.get(372, 240).kind, 9);
  ed.$('delete').onclick();
  assert.equal(preview.get(372, 240).kind, 0);
  ed.travel(true);
  assert.equal(preview.get(372, 240).kind, 9);
});
test('2D 高度直线尊重固定区，取样识别显式零层，取消及丢失指针捕获不写历史', () => {
  const ed = setup();
  ed.setHeight(0);
  ed.changeTool(7);
  pointer(ed, 'down', 413, 210);
  pointer(ed, 'up', 415, 230, { shiftKey: true });
  for (let z = 210; z <= 230; z++) {
    assert.equal(ed.sheet().h[idx(413, z)], 8);
    assert.equal(ed.sheet().h[idx(414, z)], 0);
  }
  ed.setHeight(4);
  ed.sampleAt({ x: 414, z: 210 });
  assert.equal(ed.state.colors[1], 4);
  ed.$('original').checked = true;
  ed.sampleAt({ x: 413, z: 210 });
  assert.equal(ed.state.colors[1], 0);
  ed.setHeight(3);
  pointer(ed, 'down', 411, 215);
  pointer(ed, 'up', 416, 215);
  assert.equal(ed.sheet().h[idx(413, 215)], 3);
  assert.equal(ed.sheet().h[idx(414, 215)], 0);
  for (const event of ['cancel', 'lostpointercapture']) {
    pointer(ed, 'down', 380, 236);
    pointer(ed, 'move', 385, 238);
    assert.equal(ed.sheet().h[idx(385, 238)], 3);
    ed.$('board')['on' + (event === 'cancel' ? 'pointercancel' : event)]({ pointerId: 1 });
    assert.equal(ed.sheet().h[idx(385, 238)], 0);
    assert.equal(ed.state.revision, 2);
    assert.equal(ed.state.drag, null);
  }
});
test('正交近景切换到透视时不会钻到刚筑好的高台下方', () => {
  const ed = setup();
  const preview = ed.openPreview();
  preview.frame([380, 400, 230, 250]);
  ed.$('flat3').onclick();
  for (let i = 0; i < 8; i++) ed.$('in3').onclick();
  const before = preview.camera();
  ed.sheet().h[idx(390, 240)] = 4;
  preview.sync(false);
  preview.toggleProjection();
  const cam = preview.camera();
  const lens = projection({ cam, W: 1000, H: 800, gain: 2, perspective: true });
  const [u, v, w] = lens.project(390.5, 240.5, 4);
  assert.ok(w > 0);
  assert.equal(u, 500);
  assert.equal(v, 400);
  assert.equal(cam.s, before.s);
  assert.equal(cam.p, before.p);
  preview.toggleProjection();
  assert.equal(preview.camera().s, before.s);
});

test('透视下滚轮拉近高台并拖动，指针始终对准同一处，不改蓝图和撤销记录', () => {
  const ed = setup();
  ed.sheet().h[idx(385, 242)] = 4;
  const preview = ed.openPreview();
  const scene = ed.$('scene');
  const revision = ed.state.revision;
  preview.toggleProjection();
  preview.frame([375, 407, 224, 256]);
  function monitor() {
    const { project } = projection({
      cam: preview.camera(),
      W: 1000,
      H: 800,
      gain: 2,
      perspective: true,
    });
    return project(385.5, 242.5, 4);
  }
  const [clientX, clientY] = monitor();
  const check = (u, v) => {
    const [x, y, w] = monitor();
    assert.ok(w > 0 && Math.hypot(x - u, y - v) < 1e-5, [x, y, w, u, v].join(' / '));
  };
  const start = { clientX, clientY, button: 2, pointerId: 1 };
  for (let i = 0; i < 6; i++) {
    scene.onwheel({ ...start, preventDefault() {}, deltaY: -275 });
    check(clientX, clientY);
  }
  scene.onpointerdown(start);
  const end = { ...start, clientX: clientX + 120, clientY: clientY + 86 };
  scene.onpointermove(end);
  scene.onpointerup(end);
  check(end.clientX, end.clientY);
  const cam = preview.camera();
  preview.toggleProjection();
  preview.toggleProjection();
  assert.deepEqual(preview.camera(), cam);
  check(end.clientX, end.clientY);
  assert.equal(ed.state.revision, revision);
});

test('正交和透视拾取组件落点时忽略待放组件的高台，保留蓝图本身的地形', () => {
  const ed = setup();
  const { state } = ed;
  ed.$('tags3').getContext = () => createCanvas(1000, 800).getContext('2d');
  const preview = ed.openPreview();
  const result = placePart(island, state.board.plan, terrace, { x: 360, z: 278 });
  preview.frame([368, 402, 236, 270]);
  for (const perspective of [false, true]) {
    if (perspective) preview.toggleProjection();
    const { project } = projection({
      cam: preview.camera(),
      W: 1000,
      H: 800,
      gain: 2,
      perspective,
    });
    const [u, v] = project(385.5, 253.5, 0);
    const target = { x: 385, z: 253, level: 0 };
    assert.deepEqual(preview.partPoint(u, v), target);
    state.draft = { ...result.instance, part: terrace, result };
    preview.syncPart();
    assert.ok(preview.get(385, 253).h[0] > 0);
    assert.deepEqual(preview.partPoint(u, v), target);
    state.draft = null;
    preview.sync(false);
  }
  state.board.plan = result.plan;
  preview.sync(false);
  const { project } = projection({
    cam: preview.camera(),
    W: 1000,
    H: 800,
    gain: 2,
    perspective: true,
  });
  const height = preview.get(385, 253).h[0];
  const [u, v] = project(385.5, 253.5, height);
  assert.deepEqual(preview.partPoint(u, v), { x: 385, z: 253, level: height });
});

test('3D 中键和 Alt 左键始终旋转，右键平移，放置物品和框选后仍可调整视角', () => {
  const ed = setup();
  const { $, state } = ed;
  const preview = ed.openPreview();
  const scene = $('scene');
  function drag(button, options = {}, dx = 60, dy = 20) {
    const start = { button, pointerId: 1, clientX: 500, clientY: 400, ...options };
    const end = { ...start, clientX: 500 + dx, clientY: 400 + dy };
    scene.onpointerdown(start);
    scene.onpointermove(end);
    scene.onpointerup(end);
    assert.equal(preview.interacting(), false);
  }
  function navigate() {
    const before = preview.camera();
    const { placement, batch, revision } = state;
    const item = placement && { ...placement.item };
    const selection = batch && new Set(batch.selection);
    drag(1);
    const after = preview.camera();
    assert.notEqual(after.a, before.a);
    assert.notEqual(after.p, before.p);
    assert.equal(after.x, before.x);
    assert.equal(after.z, before.z);
    drag(0, { altKey: true }, -60, -20);
    assert.ok(Math.abs(preview.camera().a - before.a) < 1e-8);
    assert.ok(Math.abs(preview.camera().p - before.p) < 1e-8);
    drag(2);
    const panned = preview.camera();
    assert.notEqual(panned.x, before.x);
    assert.ok(Math.abs(panned.a - before.a) < 1e-8);
    assert.equal(state.placement, placement);
    if (placement) assert.deepEqual(placement.item, item);
    assert.equal(state.batch, batch);
    if (batch) assert.deepEqual(batch.selection, selection);
    assert.equal(state.revision, revision);
    assert.equal(preview.stroke(), null);
  }
  for (const perspective of [false, true]) {
    if (perspective) preview.toggleProjection();
    preview.edit(false);
    navigate();
    for (const mode of ['mountain', 'river', 'road', 'items']) {
      ed.construction.chooseMode(mode);
      navigate();
    }
    ed.placement.choose('chair');
    ed.placement.hover({ x: 390, z: 248 });
    navigate();
    preview.frame([380, 400, 238, 258]);
    drag(0, {}, 0, 0);
    assert.equal(state.placement, null);
    assert.equal(ed.sheet().items.length, 1);
    const saved = writeProject(state.project);
    navigate();
    const camera = preview.camera();
    drag(0, {}, 200, 160);
    assert.ok(state.batch);
    assert.deepEqual(preview.camera(), camera);
    navigate();
    assert.equal(writeProject(state.project), saved);
    ed.multi.reset();
    $('undo').onclick();
    assert.equal(ed.sheet().items.length, 0);
  }
});

test('3D 从单指切换到双指导航时恢复待放物品，不遗留选框或笔画', () => {
  const ed = setup();
  const { state, placement } = ed;
  const preview = ed.openPreview();
  preview.frame([380, 400, 238, 258]);
  const scene = ed.$('scene');
  const original = writeProject(state.project);
  const first = { pointerId: 1, pointerType: 'touch', button: 0, clientX: 470, clientY: 400 };
  const second = { ...first, pointerId: 2, clientX: 550 };
  function pinch() {
    const scale = preview.camera().s;
    scene.onpointerdown(first);
    scene.onpointermove({ ...first, clientX: 450 });
    scene.onpointerdown(second);
    scene.onpointermove({ ...second, clientX: 575 });
    scene.onpointerup(second);
    scene.onpointerup(first);
    assert.ok(preview.camera().s > scale);
    assert.equal(preview.interacting(), false);
    assert.equal(writeProject(state.project), original);
  }
  ed.construction.chooseMode('items');
  placement.choose('chair');
  placement.hover({ x: 387, z: 251 });
  const before = structuredClone(state.placement);
  pinch();
  assert.deepEqual(state.placement, before);
  placement.cancel();
  pinch();
  assert.equal(state.batch, null);
  ed.construction.chooseMode('mountain');
  pinch();
  assert.equal(preview.stroke(), null);
  assert.equal(state.history.past.length, 0);
});

test('3D 笔画、撤回、相对升降、锁定与副本还原', async () => {
  // Exercise the actual preview controller and mesh in Node, omitting the GPU call.
  const a3 = setup(file, true),
    p = a3.openPreview();
  assert.equal(typeof a3.api.task, 'function');
  assert.equal(a3.api.task().reply.page, 'main');
  const point = (x, z) => ({ x, z });
  p.start(2, 2, 2, 0, 1, point(375, 230));
  p.extendStroke(point(403, 245));
  p.extendStroke(point(389, 240));
  assert.equal(p.get(403, 245).h[0], 0); // changing a dragged rectangle restores its former edge
  p.endStroke(true);
  assert.equal(p.get(389, 240).h[0], 2);
  p.start(1, 1, 1, 0, 3, point(360, 235));
  p.extendStroke(point(455, 235));
  p.endStroke(true);
  p.start(1, 1, 1, 0, 3, point(405, 233));
  p.extendStroke(point(455, 233));
  p.endStroke(true);
  for (let x = 360; x <= 455; x++)
    for (let z = x >= 404 ? 232 : 234; z <= 236; z++) {
      // Don't pave the tile straddling either cliff edge or a quarter of the locked strip.
      const edge = x === 374 || x === 389 || (x >= 413 && x <= 434 && z <= 233);
      assert.equal(p.get(x, z).kind, a3.fixedAt(x, z) ? 21 : edge ? 0 : 7, x + ',' + z);
      assert.equal(p.get(x, z).h[0], a3.fixedAt(x, z) ? 1 : x >= 375 && x <= 389 ? 2 : 0);
    }
  a3.travel(true); // Leave the western support clear for the high-ground checks below.
  assert.equal(p.get(412, 233).kind, 0);
  assert.equal(p.get(412, 234).kind, 7);
  const before = a3.snapshot(),
    revision = a3.state.revision;
  p.start(2, 0, 0, 1, 3, point(376, 235));
  p.extendStroke(point(385, 235));
  p.extendStroke(point(376, 235));
  p.endStroke(true);
  assert.match(a3.$('msg').textContent, /地板格/);
  assert.deepEqual(a3.sheet(), before);
  assert.equal(a3.state.revision, revision);
  assert.equal(p.get(380, 235).h[0], 2);
  p.start(2, 0, 0, 1, 3, point(376, 239));
  p.extendStroke(point(385, 239));
  p.extendStroke(point(376, 239));
  p.endStroke(true);
  assert.equal(p.get(380, 239).h[0], 3);
  p.start(2, 0, 0, -1, 1, point(380, 239));
  assert.equal(p.get(380, 239).h[0], 2);
  p.cancel();
  assert.equal(p.get(380, 239).h[0], 3);
  p.start(1, 3, 0, 0, 1, point(380, 235));
  p.endStroke(true);
  assert.equal(p.get(380, 235).kind, 0);
  assert.equal(p.get(380, 235).h[0], 2);
  a3.travel(true);
  assert.equal(p.get(380, 235).kind, 7);
  a3.travel(false);
  assert.equal(p.get(380, 235).kind, 0);
  a3.travel(true);
  p.start(2, 0, 0, 0, 1, point(390, 235));
  p.endStroke(true);
  p.start(2, 0, 7, 0, 1, point(413, 232));
  p.endStroke(true);
  assert.match(a3.$('msg').textContent, /地基/);
  assert.equal(p.get(413, 232).h[0], 0);
  p.start(2, 0, 7, 1, 1, point(413, 232));
  p.endStroke(true);
  assert.equal(p.get(413, 232).h[0], 1);
  p.start(2, 0, 7, 0, 9, point(414, 232));
  assert(!p.busy());
  assert.equal(p.get(414, 232).h[0], 1);
  p.start(2, 0, 0, 0, 9, point(413, 232));
  p.endStroke(true);
  assert.equal(p.get(414, 232).h[0], 1);
  assert.equal(p.get(413, 232).h[0], 0);
  await a3.$('exportProject').onclick();
  assert.equal(a3.getDownloadName(), '未命名岛屿.mobuild');
  const reopened = setup(await a3.getBlob().text(), true),
    p2 = reopened.openPreview();
  assert.equal(p2.get(380, 235).kind, 7);
  assert.equal(p2.get(380, 235).h[0], 2);
  assert.equal(p2.get(380, 239).h[0], 3);
  assert.equal(reopened.previewCell(390, 235, true).h[0], 0);
  assert.equal(p2.get(414, 232).kind, 21);
});
test('3D 材质覆盖、底图、显式零层、两页独立', async () => {
  const model = setup(file);
  const { previewCell: tile } = model;
  assert.equal(tile(321, 310, false), null);
  for (let z = 205; z <= 232; z++)
    for (let x = 414; x <= 434; x++) {
      const q = tile(x, z, false);
      assert.equal(q.kind, z < 225 ? 20 : 21);
      assert.equal(q.h[0], 1);
    }
  const i = model.idx(383, 260);
  model.sheet().ground[i] = 1;
  const prior = model.snapshot();
  model.sheet().h[i] = 4;
  model.commit(prior);
  for (let ref of [false, true]) {
    assert.equal(tile(383, 260, ref).name, '石砖路');
    assert.deepEqual(tile(383, 260, ref).h, [4, 4, 4, 4]);
  }
  model.travel(true);
  assert.equal(tile(383, 260, false).h[0], 0);
  assert.equal(tile(383, 260, false).kind, 7);
  model.travel(false);
  assert.equal(tile(383, 260, false).h[0], 4);
  model.setHeight(0);
  assert.equal(tile(413, 210, true).h[0], 1);
  model.sheet().h[model.idx(413, 210)] = model.paintValue();
  assert.equal(tile(413, 210, true).h[0], 0);
  await model.$('exportProject').onclick();
  const copy = setup(await model.getBlob().text());
  assert.equal(copy.previewCell(413, 210, true).h[0], 0);
  copy.sheet().h[copy.idx(413, 210)] = 0;
  assert.equal(copy.previewCell(413, 210, true).h[0], 1);
  assert.equal(copy.previewCell(383, 260, false).h[0], 4);
  assert.equal(copy.previewCell(383, 260, false).kind, 7);
  copy.setActive(1);
  assert.equal(copy.previewCell(468, 262, false).h[0], 4);
  assert.equal(copy.previewCell(468, 262, false).name, '设施');
  const materials = new Set();
  let count = 0;
  for (let x = 321; x <= 514; x++)
    for (let z = 132; z <= 310; z++) {
      const q = copy.previewCell(x, z, false);
      if (!q) continue;
      count++;
      materials.add(q.kind);
      assert(q.h.every((v) => v >= 0 && v <= 7));
    }
  assert.equal(count, 22933);
  for (let k = 7; k < 16; k++) assert(materials.has(k));
  assert(!materials.has(16));
  assert.equal(copy.sheet().structures.length, 10);
  copy.sheet().ground[copy.idx(383, 260)] = 10;
  assert.equal(copy.previewCell(383, 260, false).kind, 16);
});
test('固定区和校准、道路、标注、可写范围与保存', async () => {
  const a = setup(file);
  assert.equal(a.fixedCount(), 588);
  for (let x = 413; x <= 435; x++)
    for (let z = 204; z <= 233; z++) {
      const expected = x >= 414 && x <= 434 && z >= 205 && z <= 232;
      assert.equal(!!a.fixedAt(x, z), expected);
      assert.equal(a.writable(x, z), !expected);
    }
  for (const page of a.sheets) {
    for (let x = 348; x <= 490; x++)
      for (let z = 169; z <= 290; z++)
        if (a.fixedAt(x, z)) {
          assert.equal(page.ground[a.idx(x, z)], 0);
          assert.equal(page.h[a.idx(x, z)], 0);
        }
    assert(page.labels.every((p) => !a.fixedAt(p.x, p.z)));
  }
  for (let x of [410, 411, 412, 435, 436, 437])
    for (let z = 205; z <= 238; z++) assert.equal(a.sheets[1].ground[a.idx(x, z)], 1);
  assert.equal(a.fillBox(null, [348, 490, 169, 290], 9, false), 16037);
  for (let x = 410; x <= 437; x++)
    for (let z = 236; z <= 238; z++) assert.equal(a.sheets[1].ground[a.idx(x, z)], 1);
  assert.notEqual(a.sheets[1].ground[a.idx(413, 225)], 1);
  assert.notEqual(a.sheets[1].ground[a.idx(420, 235)], 1);
  for (let r = 0; r <= 3; r++) {
    a.setRange(r);
    for (let f of [true, false]) {
      a.$('limit').checked = f;
      for (let k of ['h', 'ground']) {
        const field = a.sheet()[k];
        assert.equal(a.fillBox(field, [413, 435, 204, 233], 3), 23 * 30 - 588);
        assert.equal(field[a.idx(423, 229)], 0);
        assert.equal(field[a.idx(414, 208)], 0);
        assert.equal(field[a.idx(413, 210)], 3);
        for (let x = 414; x <= 434; x++) {
          assert.equal(field[a.idx(x, 232)], 0);
          assert.equal(field[a.idx(x, 233)], 3);
        }
      }
    }
  }
  a.editLabel({ x: 422, z: 218 });
  assert(a.$('msg').textContent.includes('固定用地'));
  a.$('fixedButton').onclick();
  a.controls[0][0].value = 348;
  a.controls[0][1].value = 170;
  assert.equal(a.checkLots(), null);
  a.$('defaults').onclick();
  a.controls[0][0].value = 413;
  a.controls[0][2].value = 23;
  a.controls[1][1].value = 224;
  a.$('lotForm').onsubmit({ preventDefault() {} });
  assert.equal(a.fixedCount(), 609);
  assert(!a.writable(413, 210));
  await a.$('exportProject').onclick();
  const saved = await a.getBlob().text();
  const b = setup(saved);
  assert.equal(b.fixedCount(), 609);
  assert(!b.writable(413, 210));
  b.$('defaults').onclick();
  b.$('lotForm').onsubmit({ preventDefault() {} });
  assert(b.writable(413, 210));
  assert.equal(b.sheet().h[b.idx(413, 210)], 3);
  assert.equal(b.fixedCount(), 588);
});

test('文件错误显示具体原因和解决办法，隐藏 Electron 通道和本地路径', () => {
  const native = (message) =>
    new Error("Error invoking remote method 'project:open': Error: " + message);
  assert.equal(
    fileMessage(native('文件已在外部修改，请换一个文件名')),
    '文件已在外部修改，请换一个文件名',
  );
  assert.match(fileMessage(native('EACCES: permission denied')), /权限/);
  assert.match(fileMessage(native('ENOSPC: no space left on device')), /空间不足/);
  const missing = fileMessage(
    native("ENOENT: no such file or directory, open '/private/示例.mobuild'"),
  );
  assert.match(missing, /找不到文件.*重新选择/);
  assert.doesNotMatch(missing, /project:open|private|ENOENT/);
  const unknown = fileMessage(native("EIO: input/output error, read '/private/示例.mobuild'"));
  assert.doesNotMatch(unknown, /project:open|private|示例|EIO/);
});

test('取消保存或保存期间又编辑，不清除未保存标记', async () => {
  const editor = setup(file, false);
  editor.mark();
  await editor.$('save').onclick();
  assert.equal(editor.state.edited, true);
  let finish;
  const next = setup(
    file,
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  next.mark();
  const pending = next.$('save').onclick();
  next.mark();
  finish(true);
  await pending;
  assert.equal(next.state.edited, true);
});

test('项目标签独立保留蓝图、撤销、未保存标记与固定区，拒绝损坏项目', async () => {
  const editor = setup();
  const { state, $, projects } = editor;
  const input = $('planFile');
  const open = async (text) => {
    input.files = [new Blob([text])];
    await input.onchange();
  };
  const before = editor.snapshot();
  const first = state.tab;
  editor.sheet().ground[idx(361, 240)] = 1;
  editor.commit(before);
  await open('<html></html>');
  assert.match($('msg').textContent, /无法打开/);
  assert.equal(projects.tabs.length, 1);
  assert.equal(state.edited, true);
  await open(writeProject(createProject(island, '新岛')));
  assert.equal(state.edited, false);
  assert.equal(state.project.boards.length, 1);
  assert.equal(editor.sheet().ground[idx(361, 240)], 0);
  const second = state.tab;
  projects.addBoard('试验区');
  editor.island.lots[0][0] = 416;
  projects.keepPart(terrace);
  projects.switchTo(first);
  assert.equal(state.edited, true);
  assert.equal(editor.island.lots[0][0], 414);
  assert.equal(editor.sheet().ground[idx(361, 240)], 1);
  assert.equal(state.project.library.length, 0);
  editor.travel(true);
  assert.equal(editor.sheet().ground[idx(361, 240)], 0);
  projects.switchTo(second);
  assert.equal(editor.island.lots[0][0], 416);
  assert.equal(state.active, 1);
  assert.equal(state.project.library[0].items.length, 32);
  await projects.save();
  assert.equal(state.edited, false);
  projects.close();
  assert.equal(state.tab, first);
  editor.travel(false);
  assert.equal(editor.sheet().ground[idx(361, 240)], 1);
  projects.close();
  assert.equal(projects.tabs.length, 1);
  await $('discardClose').onclick();
  assert.equal(state.edited, false);
  assert.equal(state.project.name, '未命名岛屿');
});

function drawStroke(ed, points) {
  const [x, z] = points[0];
  pointer(ed, 'down', x, z);
  for (const [a, b] of points.slice(1)) pointer(ed, 'move', a, b);
  const [endX, endZ] = points.at(-1);
  pointer(ed, 'up', endX, endZ);
}
test('圆形半径跟随拖动收放，松开才记一步，2D、3D、取消和重开结果一致', () => {
  const ed = setup(),
    { state } = ed;
  const empty = ed.snapshot();
  ed.construction.chooseMode('mountain');
  ed.changeTool(circleTool);
  ed.$('brush').value = 9;
  assert.equal(ed.problem(390, 250), '');
  assert.deepEqual(ed.sheet(), empty);
  pointer(ed, 'down', 390, 250);
  assert.equal(ed.sheet().h.filter(Boolean).length, 177);
  pointer(ed, 'move', 399, 250);
  assert.equal(ed.sheet().h[idx(399, 250)], 1);
  pointer(ed, 'move', 396, 250);
  assert.equal(ed.sheet().h[idx(399, 250)], 0);
  assert.equal(state.drag.stroke.circle.diameter, 13);
  pointer(ed, 'cancel', 396, 250);
  assert.deepEqual(ed.sheet(), empty);
  assert.equal(state.board.stack.steps.length, 0);
  assert.equal(state.circle.diameter, 15);
  drawStroke(ed, [
    [390, 250],
    [399, 250],
    [396, 250],
  ]);
  const painted = ed.snapshot();
  assert.equal(painted.h.filter((h) => h === 1).length, 137);
  assert.equal(state.hover, null);
  assert.equal(state.board.stack.steps.length, 1);
  assert.match(state.board.stack.steps[0].title, /升高一层.*实心圆.*13/);
  const saved = readProject(writeProject(state.project), island.shapes);
  assert.deepEqual(saved.boards[0], state.board);
  ed.travel(true);
  assert.deepEqual(ed.sheet(), empty);
  const p = ed.openPreview();
  for (const accept of [false, true]) {
    p.start(2, circlePen, 0, 1, 9, { x: 390, z: 250 });
    p.extendStroke({ x: 399, z: 250 });
    assert.equal(p.get(399, 250).h[0], 1);
    p.extendStroke({ x: 396, z: 250 });
    assert.equal(p.get(399, 250).h[0], 0);
    p.endStroke(accept);
    assert.deepEqual(ed.sheet(), accept ? painted : empty);
  }
  ed.travel(true);
  assert.deepEqual(ed.sheet(), empty);
  ed.travel(false);
  assert.deepEqual(ed.sheet(), painted);
});
test('八连通跳过四连通的转角补格，切换后重新检查图层，2D、3D 与重开结果相同', () => {
  const ed = setup(),
    { state } = ed;
  ed.construction.chooseMode('mountain');
  drawStroke(ed, [[392, 256]]);
  ed.editLayers(toggleLock(state.board.stack, 1));
  ed.editLayers(addLayer(state.board.stack, '环形山'));
  ed.changeTool(circleTool);
  state.circle = { diameter: 15, width: 1, connectivity: 4 };
  const before = ed.snapshot(),
    steps = state.board.stack.steps.length;
  assert.match(ed.problem(390, 250), /392.*256.*锁定/);
  state.circle.connectivity = 8;
  assert.equal(ed.problem(390, 250), '');
  state.circle.connectivity = 4;
  assert.match(ed.problem(390, 250), /锁定/);
  state.circle.connectivity = 8;
  // Moving the centre one cell west puts a real outline cell on the lock.
  assert.match(ed.problem(389, 250), /392.*256.*锁定/);
  drawStroke(ed, [[389, 250]]);
  assert.deepEqual(ed.sheet(), before);
  assert.equal(state.board.stack.steps.length, steps);
  drawStroke(ed, [
    [390, 250],
    [399, 250],
    [397, 250],
  ]);
  const saved = ed.snapshot();
  assert.equal(saved.h.filter(Boolean).length, 41);
  assert.equal(saved.h[idx(392, 256)], 1);
  assert.equal(saved.h[idx(393, 256)], 1);
  assert.match(state.board.stack.steps.at(-1).title, /八连通圆环.*15 格/);
  assert.equal(state.circle.connectivity, 8);
  assert.deepEqual(readProject(writeProject(state.project), island.shapes).boards[0], state.board);
  ed.travel(true);
  assert.deepEqual(ed.sheet(), before);
  const p = ed.openPreview();
  p.start(2, circlePen, 0, 1, 1, { x: 389, z: 250 });
  p.endStroke(true);
  assert.deepEqual(ed.sheet(), before);
  p.start(2, circlePen, 0, 1, 1, { x: 390, z: 250 });
  p.endStroke(true);
  assert.deepEqual(ed.sheet(), saved);
  ed.travel(true);
  ed.travel(false);
  assert.deepEqual(ed.sheet(), saved);
});
for (const [connectivity, total] of [
  [4, 128],
  [8, 116],
])
  test(
    '圆池与' + connectivity + '连通地板环路同心，四角支撑失败整笔回滚，三种施工模式都能复现',
    () => {
      const ed = setup(),
        { state } = ed;
      ed.construction.chooseMode('river');
      ed.changeTool(circleTool);
      state.circle = { diameter: 13, width: 0 };
      drawStroke(ed, [[390, 250]]);
      const pond = ed.snapshot();
      ed.construction.chooseMode('road');
      assert.equal(state.tool, circleTool);
      state.circle = { diameter: 16, width: 2, connectivity };
      assert.match(ed.problem(389, 250), /水域|河流/);
      assert.equal(state.forecastIssue.code, 'floor');
      drawStroke(ed, [[389, 250]]);
      assert.deepEqual(ed.sheet(), pond);
      state.circle = { diameter: 22, width: 2, connectivity };
      assert.equal(ed.problem(389, 250), '');
      drawStroke(ed, [[389, 250]]);
      const full = ed.snapshot();
      assert.equal(full.ground.filter((v) => v === 3).length, 137);
      assert.equal(full.paving.filter(Boolean).length, total);
      assert.deepEqual(state.history.recent, [379.5, 400.5, 239.5, 260.5]);
      assert.equal(state.board.stack.steps.length, 2);
      assert.match(state.board.stack.steps.at(-1).title, /圆环.*22.*环宽 2/);
      assert.deepEqual(ed.checks.issues(), []);
      for (const mode of ['learn', 'efficient', 'area']) {
        const guide = boardGuide(state.project, state.board, island, false, undefined, mode);
        assert.deepEqual(guide.issues, []);
        const rebuilt = buildFrame(guide, guide.steps.length);
        assert.deepEqual(rebuilt.ground, full.ground);
        assert.deepEqual(rebuilt.paving, full.paving);
      }
      ed.construction.chooseAction('clear');
      drawStroke(ed, [[389, 250]]);
      assert.deepEqual(ed.sheet(), pond);
      ed.travel(true);
      assert.deepEqual(ed.sheet(), full);
    },
  );
test('圆形悬停、提交都检查整圈，避开空心里的物品与已锁定的地形', () => {
  const ed = setup(),
    { state } = ed;
  ed.construction.chooseMode('items');
  ed.placement.choose('chair');
  drawStroke(ed, [[390.5, 250.5]]);
  ed.construction.chooseMode('mountain');
  drawStroke(ed, [[394, 250]]);
  ed.editLayers(toggleLock(state.board.stack, 1));
  ed.changeTool(circleTool);
  assert.match(ed.problem(390, 250), /锁定/);
  ed.editLayers(addLayer(state.board.stack, '环形山'));
  const before = ed.snapshot(),
    count = state.history.past.length;
  function blocked(x, z, reason) {
    assert.match(ed.problem(x, z), reason);
    drawStroke(ed, [[x, z]]);
    assert.match(ed.$('msg').textContent, reason);
    assert.deepEqual(ed.sheet(), before);
    assert.equal(state.history.past.length, count);
  }
  state.circle = { diameter: 7, width: 0 };
  blocked(390, 250, /物品/);
  state.circle = { diameter: 9, width: 1 };
  blocked(390, 250, /锁定/);
  blocked(411, 220, /固定用地/);
  state.circle = { diameter: 13, width: 1 };
  assert.equal(ed.problem(390, 250), '');
  drawStroke(ed, [[390, 250]]);
  assert.equal(ed.sheet().h.filter(Boolean).length, 49);
  assert.deepEqual(ed.sheet().items, before.items);
  ed.travel(true);
  const p = ed.openPreview();
  p.start(2, circlePen, 0, 1, 1, { x: 390, z: 250 });
  p.extendStroke({ x: 394, z: 250 });
  p.endStroke(true);
  assert.deepEqual(ed.sheet(), before);
  assert.equal(p.get(384, 250).h[0], 0);
});
test('圆形可从受阻预览收回至合法范围，拒绝越界和组件边缘，已有冲突可局部修复', () => {
  const ed = setup(),
    { state } = ed;
  ed.construction.chooseMode('mountain');
  ed.changeTool(circleTool);
  assert.match(ed.problem(321, 310), /地图边界/);
  pointer(ed, 'down', 409, 220);
  assert.match(state.drag.stroke.conflict.message, /固定用地/);
  pointer(ed, 'move', 411, 220);
  assert.ok(!state.drag.stroke.conflict);
  pointer(ed, 'up', 411, 220);
  assert.equal(ed.sheet().h.filter(Boolean).length, 21);
  ed.travel(true);
  ed.setHeight(4);
  assert.match(ed.problem(390, 250), /地基/);
  drawStroke(ed, [[390, 250]]);
  assert.equal(ed.sheet().h.some(Boolean), false);
  ed.changeSheet(2);
  ed.construction.chooseMode('river');
  ed.changeTool(circleTool);
  const before = ed.snapshot();
  assert.match(ed.problem(359, 250), /梯田试验区/);
  drawStroke(ed, [[359, 250]]);
  assert.deepEqual(ed.sheet(), before);

  const base = setup();
  base.sheet().h[idx(380, 250)] = base.sheet().h[idx(390, 250)] = 4;
  const conflict = setup(writeProject(base.state.project));
  conflict.setHeight(1);
  conflict.changeTool(circleTool);
  conflict.state.circle = { diameter: 5, width: 0 };
  assert.equal(conflict.checks.issues().length, 16);
  assert.equal(conflict.problem(380, 250), '');
  drawStroke(conflict, [[380, 250]]);
  assert.equal(conflict.checks.issues().length, 8);
  conflict.travel(true);
  assert.equal(conflict.checks.issues().length, 16);
});
test('2D 和 3D 按步骤记入当前图层，跨锁定位置的整笔回滚，复制蓝图独立编辑', () => {
  const ed = setup();
  const { state } = ed;
  const stack = () => state.board.stack;
  ed.construction.chooseMode('mountain');
  drawStroke(ed, [[380, 250]]);
  ed.editLayers(toggleLock(stack(), 1));
  ed.editLayers(addLayer(stack(), '水景'));
  assert.equal(stack().active, 2);
  const original = ed.snapshot(),
    total = state.history.past.length;
  assert.match(ed.problem(380, 250), /锁定/);
  drawStroke(ed, [
    [378, 250],
    [381, 250],
  ]);
  assert.deepEqual(ed.sheet(), original);
  assert.equal(state.history.past.length, total);
  const preview = ed.openPreview();
  const at = (x) => ({ x, z: 250 });
  preview.start(2, 0, 0, 1, 1, at(378));
  preview.extendStroke(at(381));
  preview.endStroke(true);
  assert.deepEqual(ed.sheet(), original);
  assert.equal(state.history.past.length, total);
  preview.start(2, 0, 0, 1, 1, at(385));
  preview.endStroke(false);
  assert.deepEqual(ed.sheet(), original);
  preview.start(2, 0, 0, 1, 1, at(385));
  preview.extendStroke(at(387));
  preview.endStroke(true);
  assert.deepEqual(
    stack().steps.map((s) => [s.kind, s.layer]),
    [
      ['mountain', 1],
      ['mountain', 2],
    ],
  );
  assert.equal(ed.sheet().h[idx(386, 250)], 1);
  ed.travel(true);
  assert.deepEqual(ed.sheet(), original);
  assert.equal(stack().steps.length, 1);
  ed.travel(true);
  assert.equal(stack().layers.length, 1);
  ed.travel(false);
  ed.travel(false);
  assert.equal(stack().steps.length, 2);
  ed.switchMode(false);
  const saved = structuredClone(state.board);
  ed.projects.addBoard('副本', true);
  assert.deepEqual(stack(), saved.stack);
  assert.notEqual(stack(), state.project.boards[0].stack);
  ed.editLayers(renameStep(stack(), 2, '北岸土堤'));
  assert.equal(stack().steps.at(-1).title, '北岸土堤');
  assert.deepEqual(state.project.boards[0], saved);
  ed.projects.addBoard('空白');
  assert.deepEqual(stack(), newStack());
  const restored = readProject(writeProject(state.project), island.shapes);
  assert.deepEqual(restored.boards[0], saved);
  assert.equal(restored.boards.at(-2).stack.steps.at(-1).title, '北岸土堤');
});
test('超过 70 步后图层记录仍可保存并重新打开，撤销栈单独限长', () => {
  const ed = setup();
  ed.construction.chooseMode('mountain');
  for (let n = 0; n < 72; n++) drawStroke(ed, [[370 + (n % 12), 240 + Math.floor(n / 12)]]);
  assert.equal(ed.state.history.past.length, 70);
  const reopened = readProject(writeProject(ed.state.project), island.shapes);
  assert.equal(reopened.boards[0].stack.steps.length, 72);
  assert.deepEqual(reopened.boards[0].stack, ed.state.board.stack);
});
test('悬停、画笔和撤销共用地基要求，不能擦掉对角支撑，整块削平仍可提交', () => {
  const ed = setup();
  const point = [380, 250],
    i = idx(...point);
  ed.construction.chooseMode('mountain');
  for (let step = 1; step <= 3; step++) {
    drawStroke(ed, [point]);
    assert.equal(ed.sheet().h[i], step);
  }
  const initial = ed.snapshot();
  assert.match(ed.problem(...point), /地基.*第 2 层/);
  assert.equal(ed.state.forecastIssue.targets.length, 8);
  assert.deepEqual(ed.sheet(), initial);
  drawStroke(ed, [point]);
  assert.equal(ed.state.revision, 3);
  assert.deepEqual(ed.sheet(), initial);
  ed.setHeight(1);
  ed.$('brush').value = 3;
  assert.equal(ed.problem(...point), '');
  drawStroke(ed, [point]);
  ed.setHeight(4);
  ed.$('brush').value = 1;
  assert.equal(ed.problem(...point), '');
  drawStroke(ed, [point]);
  assert.equal(ed.sheet().h[i], 4);
  const valid = ed.snapshot();
  ed.changeTool(2);
  assert.match(ed.problem(379, 249, true), /地基.*379.*249/);
  assert.deepEqual(ed.state.forecastIssue.targets, [{ x: 379, z: 249, height: 1 }]);
  drawStroke(ed, [[379, 249]]);
  assert.deepEqual(ed.sheet(), valid);
  assert.equal(ed.state.revision, 5);
  ed.changeTool(1);
  ed.setHeight(0);
  pointer(ed, 'down', 379, 249);
  assert.equal(ed.state.drag.stroke.conflict.code, 'base');
  pointer(ed, 'up', 381, 251);
  assert.equal(ed.state.revision, 6);
  assert.equal(ed.sheet().h[i], 8);
  assert.deepEqual(ed.checks.issues(), []);
  ed.travel(true);
  assert.deepEqual(ed.sheet(), valid);
  ed.travel(true);
  assert.equal(ed.sheet().h[i], 1);
});

test('有冲突的蓝图不自动改写，逐处定位、切换建议层、补地基及撤销', async () => {
  const original = setup();
  original.sheet().h[idx(380, 250)] = 4;
  original.sheet().h[idx(390, 250)] = 4;
  await original.$('exportProject').onclick();
  const ed = setup(await original.getBlob().text());
  assert.equal(ed.$('checkCount').textContent, '2 处冲突');
  assert.equal(ed.$('checks').open, true);
  assert.equal(ed.checks.issues().length, 16);
  ed.$('locateIssue').onclick();
  assert.equal(ed.state.inspection.x, 380);
  ed.$('nextIssue').onclick();
  assert.equal(ed.state.inspection.x, 390);
  ed.$('suggestHeight').onclick();
  assert.equal(ed.state.mode, 'mountain');
  assert.equal(ed.state.absolute, true);
  assert.equal(ed.state.colors[1], 1);
  assert.equal(ed.state.inspection.targets.length, 8);
  assert.equal(ed.state.edited, false);
  assert.deepEqual(ed.sheet(), original.sheet());
  for (const { x, z } of ed.state.inspection.targets) drawStroke(ed, [[x, z]]);
  assert.equal(ed.$('checkCount').textContent, '1 处冲突');
  assert.equal(ed.state.inspection, null);
  ed.$('fit').onclick();
  drawStroke(ed, [[370, 250]]);
  assert.equal(ed.sheet().h[idx(370, 250)], 1);
  ed.setHeight(5);
  drawStroke(ed, [[380, 250]]);
  assert.equal(ed.sheet().h[idx(380, 250)], 4);
  assert.match(ed.$('msg').textContent, /地基/);
  const p = ed.openPreview();
  ed.$('suggestHeight').onclick();
  assert.equal(ed.state.inspection.x, 380);
  assert.equal(ed.state.colors[1], 1);
  assert.equal(p.busy(), false);
  p.start(2, 0, 3, 0, 1, { x: 380, z: 250 });
  p.endStroke(true);
  assert.equal(ed.$('checkCount').textContent, '未发现冲突');
  ed.travel(true);
  assert.equal(ed.$('checkCount').textContent, '1 处冲突');
});
test('第 8 层的双圈地基和相对上限，参考水域在明确改地后隐藏', () => {
  const ed = setup(),
    target = [380, 250];
  ed.construction.chooseMode('mountain');
  for (const [width, h] of [
    [5, 1],
    [3, 4],
    [1, 7],
  ]) {
    ed.setHeight(h);
    ed.$('brush').value = width;
    drawStroke(ed, [target]);
    assert.equal(ed.sheet().h[idx(...target)], h);
  }
  ed.construction.chooseAction('draw');
  assert.match(ed.problem(...target), /第 8 层上限/);
  drawStroke(ed, [target]);
  assert.equal(ed.state.revision, 3);
  assert.equal(ed.sheet().h[idx(...target)], 7);
  ed.construction.chooseAction('clear');
  drawStroke(ed, [[378, 248]]);
  assert.match(ed.$('msg').textContent, /地基/);
  assert.equal(ed.state.revision, 3);
  const i = idx(374, 279);
  ed.shapes[3 * i + 1] = 3;
  assert.equal(ed.previewCell(374, 279, true).baseKind, 3);
  ed.sheet().h[i] = 8;
  assert.equal(ed.previewCell(374, 279, true).baseKind, 0);
});

test('同一条瀑布可整笔开挖，2D 拆端头与 3D 改远端落点都回滚', () => {
  const ed = setup();
  ed.setHeight(2);
  drawStroke(ed, [
    [375, 250],
    [385, 250],
  ]);
  ed.construction.chooseMode('river');
  drawStroke(ed, [
    [376, 250],
    [384, 250],
  ]);
  assert.equal(ed.sheet().ground.filter((v) => v === 3).length, 9);
  const before = ed.snapshot();
  drawStroke(ed, [[385, 250]]);
  assert.match(ed.$('msg').textContent, /瀑布/);
  assert.deepEqual(ed.sheet(), before);
  ed.construction.chooseMode('mountain');
  ed.construction.chooseAction('clear');
  drawStroke(ed, [[375, 250]]);
  assert.match(ed.$('msg').textContent, /瀑布/);
  assert.deepEqual(ed.sheet(), before);
  const p = ed.openPreview();
  p.start(2, 0, 1, 0, 1, { x: 385, z: 249 });
  p.endStroke(true);
  assert.match(ed.$('msg').textContent, /下方一排/);
  assert.equal(p.get(385, 249).h[0], 0);
  assert.deepEqual(ed.sheet(), before);
  assert.equal(ed.state.revision, 2);
  ed.travel(true);
  assert.equal(ed.sheet().ground.some(Boolean), false);
});

test('种植与铺路双向检查，水岸下方的铺装仅进入复核清单', () => {
  const ed = setup(),
    i = idx(390, 248);
  const { chooseMode } = ed.construction;
  const plant = () => {
    chooseMode('items');
    ed.placement.choose('sapling');
    ed.placement.hover({ x: 390, z: 248 });
    ed.placement.finish();
  };
  const pave = (n) => {
    chooseMode('road');
    ed.$('swatches').children[n - 1].onclick();
    drawStroke(ed, [[390, 248]]);
  };
  pave(4);
  plant();
  assert.match(ed.state.placement.problem, /种植/);
  assert.equal(ed.sheet().items.length, 0);
  ed.placement.cancel();
  pave(6);
  plant();
  assert.equal(ed.sheet().items.length, 1);
  assert.equal(ed.$('checkCount').textContent, '区域负荷 1 处');
  pave(4);
  assert.equal(ed.sheet().paving[i], 6);
  assert.match(ed.$('msg').textContent, /种植/);
  ed.travel(true);
  assert.equal(ed.sheet().items.length, 0);
  chooseMode('river');
  drawStroke(ed, [[391, 247]]);
  assert.deepEqual(ed.checks.issues(), []);
  assert.match(ed.$('issueText').textContent, /遮住/);
  ed.travel(true);
  assert.equal(ed.$('checkCount').textContent, '未发现冲突');
});

test('施工检查能按类别跳转，切换蓝图时清空旧位置和提醒', () => {
  const ed = setup(),
    { $, sheet, state } = ed;
  state.board.plan = ed.snapshot();
  const { ground, items } = sheet();
  for (const x of [367, 368, 370, 371]) ground[idx(x, 268)] = 10;
  items.push({ id: 'lamp', x: 374, z: 264, w: 1, d: 1, turn: 0 });
  ed.tools();
  const before = ed.snapshot();
  assert.equal($('checkCount').textContent, '桥/坡道 2 处　负荷 1 处');
  const [crossings, load] = $('issueGroups').children;
  load.onclick();
  assert.equal(state.inspection.code, 'load');
  assert.match($('issueKind').textContent, /在游戏里确认.*374.*264/);
  assert.match($('issueText').textContent, /1 件物品.*显示区域负荷/);
  assert.equal($('issueIndex').textContent, '3 / 3');
  crossings.onclick();
  assert.equal(state.inspection.code, 'crossing');
  assert.equal($('issueIndex').textContent, '1 / 3');
  $('nextIssue').onclick();
  assert.equal($('issueIndex').textContent, '2 / 3');
  assert.deepEqual(sheet(), before);
  assert.equal(state.edited, false);
  ed.changeSheet(2);
  assert.equal($('issueGroups').hidden, true);
  assert.equal($('issueGroups').children.length, 0);
  assert.equal(state.inspection, null);
  assert.equal($('checkCount').textContent, '区域负荷 1 处');
});

test('梯田试验区的现状底图落点分两处，切换参考后即时更新且不改原方案', () => {
  const ed = setup();
  ed.changeSheet(2);
  const before = ed.snapshot(),
    revision = ed.state.revision;
  assert.equal(ed.$('checkCount').textContent, '区域负荷 1 处');
  ed.$('original').checked = true;
  ed.$('original').onchange();
  assert.match(ed.$('checkCount').textContent, /2 处冲突/);
  assert.equal(ed.checks.issues().length, 5);
  ed.$('suggestHeight').onclick();
  assert.equal(ed.state.inspection.code, 'landing');
  assert.equal(ed.state.edited, false);
  ed.$('original').checked = false;
  ed.$('original').onchange();
  assert.deepEqual(ed.checks.issues(), []);
  assert.deepEqual(ed.sheet(), before);
  assert.equal(ed.state.inspection, null);
  ed.$('original').checked = true;
  ed.$('original').onchange();
  for (const [a, b, h] of [
    [[370, 279], [375, 279], 2],
    [[389, 279], [396, 279], 2],
  ]) {
    ed.$('suggestHeight').onclick();
    assert.equal(ed.state.colors[1], h);
    assert.match(ed.$('issueText').textContent, /整排范围/);
    ed.changeTool(7);
    drawStroke(ed, [a, b]);
  }
  assert.deepEqual(ed.checks.issues(), []);
  ed.$('original').checked = false;
  ed.$('original').onchange();
  assert.deepEqual(ed.checks.issues(), []);
  assert.equal(ed.state.revision, revision + 2);
  for (let i = 0; i < 2; i++) ed.travel(true);
  assert.deepEqual(ed.sheet(), before);
  ed.changeSheet(1);
  assert.match(ed.$('issueText').textContent, /木桥.*两岸/);
  ed.changeSheet(0);
  assert.equal(ed.$('checkCount').textContent, '未发现冲突');
});
test('路面与河流可修边、恢复底色、独立擦除印花，切换视图保留细节', async () => {
  const ed = setup();
  const { chooseMode, chooseSurface, chooseAction } = ed.construction;
  const a = idx(382, 248),
    click = () => drawStroke(ed, [[382, 248]]);
  chooseMode('road');
  chooseSurface('zone');
  ed.state.colors[0] = 4;
  click();
  chooseSurface('road');
  ed.$('swatches').children[2].onclick();
  ed.changeTool(1);
  drawStroke(ed, [
    [382, 248],
    [388, 247],
  ]);
  assert.equal(ed.sheet().paving[a], 3);
  assert.equal(ed.sheet().under[a], 4);
  chooseAction('trim');
  click();
  assert.equal(ed.sheet().cut[a], 5);
  click();
  assert.equal(ed.sheet().cut[a], 1);
  click();
  assert.equal(ed.sheet().cut[a], 0);
  chooseSurface('stamp');
  ed.$('swatches').children[2].onclick();
  click();
  assert.equal(ed.sheet().stamp[a], 3);
  chooseAction('clear');
  click();
  assert.equal(ed.sheet().stamp[a], 0);
  assert.equal(ed.sheet().ground[a], 1);
  chooseSurface('road');
  chooseAction('clear');
  click();
  assert.equal(ed.sheet().ground[a], 4);
  assert.equal(ed.sheet().paving[a], 0);
  chooseMode('river');
  click();
  chooseAction('trim');
  click();
  assert.equal(ed.sheet().cut[a], 1);
  assert.equal(ed.sheet().ground[a], 3);
  chooseAction('clear');
  click();
  assert.equal(ed.sheet().ground[a], 4);
  assert.equal(ed.sheet().cut[a], 0);
  ed.travel(true);
  const p = ed.openPreview();
  assert.equal(p.get(382, 248).cut, 1);
  assert.equal(p.get(382, 248).kind, 9);
  assert.equal(p.get(383, 248).paving, 3);
  await ed.$('exportProject').onclick();
  const copy = setup(await ed.getBlob().text());
  assert.equal(copy.state.mode, 'river');
  assert.deepEqual(copy.sheet(), ed.sheet());
});

test('从印花或分区转入修边，只把圆弧与斜边记在路面步骤，撤销保留印花', () => {
  const ed = setup();
  const { chooseMode, chooseSurface, chooseAction } = ed.construction;
  const i = idx(380, 250);
  const click = () => drawStroke(ed, [[380, 250]]);
  chooseMode('road');
  chooseSurface('road');
  drawStroke(ed, [
    [380, 250],
    [381, 250],
    [380, 249],
  ]);
  chooseSurface('stamp');
  ed.$('swatches').children[0].onclick();
  click();
  for (const [surface, cut] of [
    ['stamp', 5],
    ['zone', 1],
  ]) {
    chooseSurface(surface);
    chooseAction('trim');
    click();
    assert.equal(ed.sheet().cut[i], cut);
    const step = ed.state.board.stack.steps.at(-1);
    assert.equal(step.kind, 'road');
    assert.deepEqual(Object.keys(step.delta), ['road']);
  }
  ed.travel(true);
  assert.deepEqual([ed.sheet().cut[i], ed.sheet().stamp[i]], [5, 1]);
});

test('山体一笔只升降一次，切角、指定零层、撤销与跨视图升降一致', () => {
  const ed = setup(),
    i = idx(380, 238);
  ed.construction.chooseMode('mountain');
  const path = [
    [380, 238],
    [381, 238],
    [380, 238],
  ];
  drawStroke(ed, path);
  assert.equal(ed.sheet().h[i], 1);
  drawStroke(ed, path);
  assert.equal(ed.sheet().h[i], 2);
  ed.construction.chooseAction('clear');
  drawStroke(ed, path);
  assert.equal(ed.sheet().h[i], 1);
  ed.construction.chooseAction('trim');
  drawStroke(ed, [[380, 238]]);
  assert.equal(ed.sheet().ridge[i], 5);
  const p = ed.openPreview();
  assert.equal(p.get(380, 238).ridge, 5);
  ed.construction.chooseMode('mountain');
  ed.construction.chooseAction('trim');
  p.beginStroke({ x: 380, z: 238 });
  p.endStroke(true);
  assert.equal(p.get(380, 238).ridge, 1);
  ed.construction.chooseAction('draw');
  p.beginStroke({ x: 380, z: 238 });
  p.endStroke(true);
  assert.equal(ed.sheet().h[i], 2);
  assert.equal(p.get(380, 238).ridge, 0);
  ed.travel(true);
  assert.equal(p.get(380, 238).ridge, 1);
  ed.switchMode(false);
  ed.construction.chooseAction('clear');
  drawStroke(ed, path);
  assert.equal(ed.sheet().h[i], 8);
  assert.equal(ed.sheet().ridge[i], 0);
});
test('物品旋转与定位、拖动、跨模式移动、收回和副本重开不破坏底下的路', async () => {
  const ed = setup(),
    i = idx(390, 248);
  const key = (key) => ed.placement.keydown({ key, preventDefault() {} });
  drawStroke(ed, [[390, 248]]);
  ed.construction.chooseMode('items');
  ed.placement.choose('swing');
  ed.placement.hover({ x: 390, z: 248 });
  key('e');
  key('f');
  assert.equal(ed.sheet().items[0].turn, 1);
  assert.equal(ed.sheet().ground[i], 1);
  assert.equal(ed.sheet().paving[i], 1);
  drawStroke(ed, [
    [390, 249],
    [393, 249],
  ]);
  assert.equal(ed.sheet().items[0].x, 393);
  assert.equal(ed.sheet().items[0].z, 248);
  ed.construction.chooseMode('river');
  drawStroke(ed, [[393, 249]]);
  assert.equal(ed.sheet().ground[idx(393, 249)], 0);
  ed.construction.chooseAction('move');
  drawStroke(ed, [[393, 248]]);
  ed.placement.hover({ x: 400, z: 251 });
  key('escape');
  assert.equal(ed.sheet().items[0].x, 393);
  drawStroke(ed, [
    [393, 248],
    [400, 251],
  ]);
  assert.equal(ed.sheet().items[0].x, 400);
  const task = ed.api.task();
  assert.equal(task.state.items.length, 1);
  await ed.$('exportProject').onclick();
  const reopened = setup(await ed.getBlob().text());
  assert.deepEqual(reopened.sheet().items, ed.sheet().items);
  assert.deepEqual(reopened.api.task().reply.base, task.reply.base);
  drawStroke(ed, [[400, 251]]);
  key('r');
  assert.equal(ed.sheet().items.length, 0);
  ed.travel(true);
  assert.equal(ed.sheet().items[0].x, 400);
  ed.travel(false);
  assert.equal(ed.sheet().items.length, 0);
  assert.equal(ed.sheets[1].items.length, 0);
});
test('右键再摆一件保留自定义半格宽深、名字和朝向，不继承位置，确认后独立撤销', async () => {
  const ed = setup();
  ed.construction.chooseMode('items');
  ed.$('itemName').value = '半格长凳';
  ed.$('itemW').value = '2.5';
  ed.$('itemD').value = '0.5';
  ed.placement.choose('custom', 1);
  ed.placement.hover({ x: 390.5, z: 248.5 });
  ed.placement.finish();
  const original = ed.sheet().items[0];
  ed.placement.copy(original);
  const { item } = ed.state.placement;
  assert.deepEqual(item, { id: 'custom', name: '半格长凳', w: 2.5, d: 0.5, turn: 1 });
  ed.placement.finish();
  assert.equal(ed.sheet().items.length, 1);
  ed.placement.hover({ x: 395.5, z: 248 });
  ed.placement.finish();
  assert.deepEqual(ed.sheet().items, [original, { ...original, x: 395.5, z: 248 }]);
  await ed.$('exportProject').onclick();
  const reopened = setup(await ed.getBlob().text());
  assert.deepEqual(reopened.sheet().items, ed.sheet().items);
  ed.travel(true);
  assert.deepEqual(ed.sheet().items, [original]);
});
test('物品拒绝固定用地、越界、水面、跨层和相互重叠，失败不改历史', () => {
  const ed = setup(),
    place = (id, x, z) => {
      ed.placement.choose(id);
      ed.placement.hover({ x, z });
      ed.placement.finish();
    };
  ed.sheet().ground[idx(388, 241)] = 3;
  ed.sheet().h[idx(393, 241)] = 2;
  ed.construction.chooseMode('items');
  place('swing', 380, 241);
  assert.equal(ed.sheet().items.length, 1);
  for (const [x, z] of [
    [413, 215],
    [320, 220],
    [387, 241],
    [392, 241],
    [381, 241],
  ]) {
    place('bench', x, z);
    assert.ok(ed.state.placement.problem);
    assert.equal(ed.sheet().items.length, 1);
    assert.equal(ed.state.revision, 1);
  }
  ed.placement.cancel();
  ed.travel(true);
  assert.deepEqual(ed.sheet().items, []);
});

test('双格网尺寸校验，52 × 52 山体内恰好铺下 51 × 51 块地板', () => {
  const ed = setup(),
    { chooseMode } = ed.construction;
  const rect = [
    [360, 278],
    [411, 227],
  ];
  chooseMode('mountain');
  ed.changeTool(1);
  for (let n = 0; n < 3; n++) drawStroke(ed, rect);
  assert.equal(ed.sheet().h.filter((v) => v === 3).length, 52 * 52);
  chooseMode('road');
  drawStroke(ed, rect);
  assert.equal(ed.sheet().paving.filter(Boolean).length, 51 * 51);
  for (let x = 360; x <= 411; x++)
    for (let z = 227; z <= 278; z++)
      assert.equal(ed.sheet().ground[idx(x, z)], x < 411 && z > 227 ? 1 : 0);
  assert.deepEqual(ed.state.history.recent, [360.5, 410.5, 227.5, 277.5]);
  const before = ed.snapshot(),
    revision = ed.state.revision;
  for (const zoom of [3.3, 16, 23, 58.14]) {
    ed.state.size = zoom;
    ed.state.left = 201.2 - (386 - 321) * zoom;
    ed.state.topY = 275.6 - (311 - 253) * zoom;
    const px = 201.2 + zoom / 4,
      py = 275.6 + zoom / 4;
    for (const mode of ['items', 'road', 'mountain', 'river', 'road']) {
      chooseMode(mode);
      const floor = mode === 'road' || mode === 'items';
      const { x, z } = ed.rel(px, py);
      assert.deepEqual([x, z], floor ? [385, 253] : [386, 252]);
      assert.equal(ed.$('gridName').textContent, floor ? '地板格' : '地形格');
    }
  }
  assert.deepEqual(ed.snapshot(), before);
  assert.equal(ed.state.revision, revision);
  ed.travel(true);
  assert.equal(ed.sheet().ground.some(Boolean), false);
  assert.equal(ed.sheet().h[idx(385, 253)], 3);
});

test('梯田试验区切换四种模式时印花不动，单独编辑、撤销与恢复', async () => {
  const ed = setup();
  const { state, $, construction, changeSheet } = ed;
  const first = structuredClone(ed.sheets.slice(0, 2));
  changeSheet(2);
  const initial = ed.snapshot();
  assert.equal($('sample').hidden, true);
  assert.equal(ed.placement.reviewItems().length, 0);
  assert.equal(ed.api.task().reply.page, 'plan-3');
  ed.frame([375, 386, 252, 263]);
  const camera = () => [state.left, state.topY, state.size];
  const locked = camera();
  const x = state.cw / 2 + 12,
    y = state.ch / 2 + 11;
  assert.deepEqual(ed.worldAt(x, y), [381, 258]);
  for (const mode of ['road', 'items', 'mountain', 'river']) {
    construction.chooseMode(mode);
    const p = ed.rel(x + 2, y + 2);
    assert.deepEqual(camera(), locked);
    assert.equal(ed.surfaceAt(p).stamp, 7);
  }
  assert.equal(state.edited, false);
  assert.deepEqual(ed.sheet(), initial);
  construction.chooseMode('road');
  construction.chooseSurface('stamp');
  construction.chooseAction('clear');
  drawStroke(ed, [[380, 258]]);
  assert.equal(ed.sheet().stamp[idx(380, 258)], 7);
  state.board.plan = detachPart(initial, 1);
  ed.commit(initial);
  const split = ed.snapshot();
  drawStroke(ed, [[380, 258]]);
  assert.equal(ed.sheet().stamp[idx(380, 258)], 0);
  changeSheet(1);
  ed.travel(true);
  assert.equal($('sample').hidden, false);
  changeSheet(2);
  ed.travel(true);
  assert.deepEqual(ed.sheet(), split);
  ed.travel(true);
  assert.deepEqual(ed.sheet(), initial);
  await $('exportProject').onclick();
  const copy = setup(await ed.getBlob().text());
  assert.equal(copy.state.active, 2);
  assert.deepEqual(copy.sheet(), initial);
  assert.deepEqual(copy.sheets.slice(0, 2), first);
  copy.$('delete').onclick();
  await copy.$('exportProject').onclick();
  const cleared = setup(await copy.getBlob().text());
  assert.equal(cleared.sheet().items.length, 0);
  assert.equal(cleared.sheet().instances.length, 0);
  assert.equal(cleared.sheet().h.some(Boolean), false);
  copy.travel(true);
  assert.deepEqual(copy.sheet(), initial);
  const view = copy.openPreview();
  assert.equal(copy.$('viewName').textContent, '梯田试验区');
  assert.equal(view.get(380, 258).stamp, 7);
  assert.equal(gameLevel(view.get(385, 266).h[0]), 2);
  assert.equal(view.get(372, 278).kind, 9);
  copy.changeSheet(0);
  assert.equal(view.get(380, 258).stamp, 0);
  assert.equal(copy.$('viewName').textContent, '整岛规划');
});

test('同编号的河流和路面各占独立位置，保存、撤回、修边及填河保留路面细节', async () => {
  const ed = setup();
  const { chooseMode, chooseAction, chooseSurface } = ed.construction;
  const x = 390,
    z = 248,
    i = idx(x, z),
    click = () => drawStroke(ed, [[x, z]]);
  chooseSurface('zone');
  ed.state.colors[0] = 4;
  click();
  chooseSurface('road');
  ed.$('swatches').children[3].onclick();
  drawStroke(ed, [
    [x, z],
    [x + 1, z],
    [x, z - 1],
  ]);
  chooseAction('trim');
  click();
  chooseSurface('stamp');
  ed.$('swatches').children[0].onclick();
  click();
  const before = ed.snapshot();
  assert.deepEqual(
    [before.ground[i], before.paving[i], before.stamp[i], before.under[i], before.cut[i]],
    [1, 4, 1, 4, 5],
  );
  chooseMode('river');
  click();
  chooseAction('trim');
  click();
  assert.equal(ed.sheet().ground[i], 3);
  assert.equal(ed.sheet().cut[i], 1);
  assert.equal(ed.sheet().coveredRoad[i], 6);
  assert.equal(floorKind(ed.sheet(), i), 1);
  assert.equal(roadCorner(ed.sheet(), ed.shapes, false, i), 5);
  await ed.$('exportProject').onclick();
  const copy = setup(await ed.getBlob().text());
  assert.deepEqual(copy.sheet(), ed.sheet());
  copy.construction.chooseAction('clear');
  drawStroke(copy, [[x, z]]);
  assert.deepEqual(copy.sheet(), before);
  copy.travel(true);
  assert.deepEqual(copy.sheet(), ed.sheet());
  chooseMode('road');
  chooseSurface('road');
  chooseAction('trim');
  click();
  assert.equal(ed.sheet().coveredRoad[i], 2);
  assert.equal(ed.sheet().cut[i], 1);
  click();
  assert.equal(ed.sheet().coveredRoad[i], 1);
  assert.equal(ed.sheet().cut[i], 1);
  chooseAction('clear');
  click();
  assert.equal(ed.sheet().ground[i], 3);
  assert.equal(ed.sheet().cut[i], 1);
  assert.equal(floorKind(ed.sheet(), i), 4);
  assert.equal(ed.sheet().paving[i], 0);
  assert.equal(ed.sheet().stamp[i], 1);
  chooseMode('river');
  chooseAction('clear');
  click();
  assert.equal(ed.sheet().ground[i], 4);
  assert.equal(ed.sheet().coveredRoad[i], 0);
});

test('物品占地保护邻接的四个地形格，移动跨层物品后重新检查', () => {
  const ed = setup();
  const { chooseMode } = ed.construction;
  const put = (x, z) => {
    ed.placement.choose('lamp');
    ed.placement.hover({ x, z });
    ed.placement.finish();
  };
  chooseMode('items');
  for (const [x, z] of [
    [413, 225],
    [420, 233],
    [380, 170],
    [489, 246],
  ]) {
    put(x, z);
    assert.match(ed.state.placement.problem, /固定用地|范围/);
    ed.placement.cancel();
  }
  put(390, 248);
  assert.equal(ed.sheet().items.length, 1);
  for (const mode of ['mountain', 'river']) {
    const revision = ed.state.revision;
    chooseMode(mode);
    for (const x of [390, 391]) for (const z of [247, 248]) drawStroke(ed, [[x, z]]);
    assert.equal(ed.state.revision, revision);
    drawStroke(ed, [[392, 247]]);
  }
  assert.equal(ed.sheet().h[idx(392, 247)], 1);
  assert.equal(ed.sheet().ground[idx(392, 247)], 0);
  assert.match(ed.$('msg').textContent, /瀑布/);
  chooseMode('mountain');
  ed.construction.chooseAction('clear');
  drawStroke(ed, [[392, 247]]);
  chooseMode('river');
  drawStroke(ed, [[392, 247]]);
  assert.equal(ed.sheet().ground[idx(392, 247)], 3);
  chooseMode('items');
  put(391, 248);
  assert.match(ed.state.placement.problem, /河流|高度/);
  ed.placement.cancel();
  ed.sheet().h[idx(411, 224)] = 1;
  ed.sheet().items.push({ id: 'lamp', x: 410, z: 225, w: 1, d: 1, turn: 0 });
  ed.tools();
  assert.equal(ed.$('reviewItem').hidden, false);
  assert.equal(ed.placement.reviewItems().length, 1);
  drawStroke(ed, [
    [410, 225],
    [407, 225],
  ]);
  assert.equal(ed.sheet().items[1].x, 407);
  assert.equal(ed.$('reviewItem').hidden, true);
  assert.deepEqual(ed.placement.reviewItems(), []);
  ed.travel(true);
  assert.equal(ed.$('reviewItem').hidden, false);
});

test('取样按修边后实际可见的水面、下层分区和路面取值', () => {
  const ed = setup(),
    { chooseMode, chooseSurface, chooseAction } = ed.construction;
  const read = (x, z) => ed.surfaceAt({ world: [x, z] });
  chooseSurface('zone');
  ed.state.colors[0] = 4;
  drawStroke(ed, [[390, 248]]);
  chooseSurface('road');
  ed.$('swatches').children[3].onclick();
  drawStroke(ed, [
    [390, 248],
    [391, 248],
    [390, 247],
  ]);
  chooseAction('trim');
  drawStroke(ed, [[390, 248]]);
  assert.equal(read(390.75, 248.25).material, 4);
  // Outside the diagonal but still inside the quarter circle.
  assert.equal(read(390.85, 248.15).finish, 4);
  drawStroke(ed, [[390, 248]]);
  assert.equal(read(390.85, 248.15).material, 4);
  assert.equal(read(391.25, 247.75).finish, 4);
  chooseMode('river');
  drawStroke(ed, [[391, 247]]);
  assert.equal(read(391.25, 247.75).material, 3);
  chooseAction('trim');
  drawStroke(ed, [[391, 247]]);
  assert.equal(read(391.25, 247.75).finish, 4);
  assert.equal(read(391.75, 247.25).material, 3);
  ed.state.paving = 1;
  ed.sampleAt({ world: [391.25, 247.75] });
  assert.equal(ed.state.mode, 'road');
  assert.equal(ed.state.paving, 4);
  ed.sampleAt({ world: [391.75, 247.25] });
  assert.equal(ed.state.mode, 'river');
});

test('山体吸管按实际轮廓取层高，圆弧和斜边之间的区域只在第二次点击后降低', () => {
  const ed = setup();
  const { chooseAction, chooseMode } = ed.construction;
  chooseMode('mountain');
  const click = () => drawStroke(ed, [[390, 248]]);
  click();
  const sample = (x, z) => {
    ed.sampleAt({ world: [x, z] });
    return ed.state.colors[1];
  };
  chooseAction('trim');
  click();
  assert.equal(sample(390.1, 248.9), 0);
  assert.equal(sample(390.18, 248.82), 1);
  chooseAction('trim');
  click();
  assert.equal(sample(390.18, 248.82), 0);
  assert.equal(sample(390.9, 248.1), 1);
  chooseAction('trim');
  click();
  assert.equal(sample(390.1, 248.9), 1);
});

test('2D 出图中半格是 10 像素，切换实线不会移动水岸或铺装', () => {
  const ed = setup(),
    canvas = createCanvas(1, 1);
  ed.$('swatches').children[3].onclick();
  drawStroke(ed, [[390, 248]]);
  ed.construction.chooseMode('river');
  drawStroke(ed, [[390, 248]]);
  const x0 = 92 + (390 - 348) * 20,
    y0 = 102 + (290 - 248) * 20;
  for (const mode of ['river', 'road', 'items']) {
    ed.construction.chooseMode(mode);
    ed.printMap(canvas);
    const ctx = canvas.getContext('2d');
    const sample = (x, y) => Array.from(ctx.getImageData(x0 + x, y0 + y, 1, 1).data).slice(0, 3);
    assert.deepEqual(sample(15, 15), [91, 184, 223]);
    for (const [x, y] of [
      [25, 15],
      [15, 25],
      [25, 25],
    ])
      assert.deepEqual(sample(x, y), [206, 151, 127]);
    assert.deepEqual(sample(35, 25), [255, 253, 244]);
  }
});

test('取消范围限制后，海域仍不可施工，3D 规划标记的四个支撑面可取消和撤销', () => {
  const ed = setup();
  ed.$('limit').checked = false;
  const p = ed.openPreview();
  const check = (exists) => {
    for (const x of [321, 322]) for (const z of [309, 310]) assert.equal(!!p.get(x, z), exists);
    assert.equal(p.get(514, 310), undefined);
  };
  check(false);
  for (const mode of ['mountain', 'river', 'road']) {
    ed.construction.chooseMode(mode);
    if (mode === 'road') ed.construction.chooseSurface('road');
    p.beginStroke({ x: 321, z: 310 });
    p.endStroke(true);
    assert.match(ed.$('msg').textContent, /陆地|内陆/);
    assert.equal(ed.state.revision, 0);
    check(false);
  }
  ed.construction.chooseMode('road');
  ed.construction.chooseSurface('zone');
  ed.state.colors[0] = 4;
  p.beginStroke({ x: 321, z: 310 });
  check(true);
  p.cancel();
  check(false);
  p.beginStroke({ x: 321, z: 310 });
  p.endStroke(true);
  check(true);
  ed.travel(true);
  check(false);
});

test('校准固定区后，撤销不会把已移除的组件恢复在固定区内', () => {
  const ed = setup();
  ed.changeSheet(2);
  ed.$('delete').onclick();
  const before = ed.snapshot();
  ed.$('fixedButton').onclick();
  // Stay clear of the neighbouring board’s new bridge at X382.
  ed.controls[0][0].value = 360;
  ed.controls[0][1].value = 243;
  ed.$('lotForm').onsubmit({ preventDefault() {} });
  assert.equal(ed.island.fixedAt(371, 243), 1);
  ed.travel(true);
  assert.match(ed.$('msg').textContent, /固定用地.*组件/);
  assert.deepEqual(ed.sheet(), before);
  ed.$('defaults').onclick();
  ed.$('lotForm').onsubmit({ preventDefault() {} });
  ed.travel(true);
  assert.equal(ed.sheet().instances.length, 1);
  assert.equal(ed.sheet().items.length, 32);
});

test('参考砖路按地板格取样与出图，山崖仍按地形格，显式削平隐藏原有支撑上的砖路', () => {
  const ed = setup(),
    canvas = createCanvas(1, 1);
  ed.$('original').checked = true;
  const reference = (x, z) => ed.surfaceAt({ world: [x, z] }).reference;
  assert.equal(reference(433.25, 264.25), 4);
  assert.equal(reference(433.75, 264.25), 0);
  const covered = ed.surfaceAt({ world: [427.1, 209.1] });
  assert.equal(covered.lock, 1);
  assert.equal(covered.reference, 7);
  assert.match(ed.floorProblem(426, 209), /固定用地/);
  assert.equal(ed.previewCell(433, 264, true).h[0], 2);
  assert.equal(ed.previewCell(434, 264, true).h[0], 5);
  assert.equal(ed.previewCell(432, 264, true).baseKind, 0);
  const color = (x, z) =>
    Array.from(
      canvas.getContext('2d').getImageData(92 + (x - 348) * 20, 102 + (291 - z) * 20, 1, 1).data,
    ).slice(0, 3);
  ed.printMap(canvas);
  assert.deepEqual(color(433.25, 264.25), [215, 201, 162]);
  assert.deepEqual(color(433.75, 264.25), [229, 239, 224]);
  ed.sheet().h[idx(433, 263)] = 8;
  assert.equal(reference(432.75, 264.25), 0);
  ed.printMap(canvas);
  assert.deepEqual(color(433.25, 264.25), [229, 239, 224]);
  ed.sheet().h[idx(433, 263)] = 0;
  ed.$('original').checked = false;
  assert.equal(reference(433.25, 264.25), 0);
  assert.equal(reference(427.1, 209.1), 0);
});

test('底图估算跟随当前地形格，关底图或手动定高后不再显示', () => {
  const ed = setup(),
    at = (x, z) => ed.surfaceAt({ world: [x + 0.5, z + 0.5] }).estimate;
  ed.setHeight(0);
  assert.equal(at(453, 225), '');
  ed.$('original').checked = true;
  assert.equal(at(452, 225), '');
  assert.equal(at(453, 225), '推算·水面');
  assert.equal(at(455, 225), '推算·水面');
  assert.equal(at(433, 275), '推算·干地');
  assert.equal(at(456, 225), '推算·实机对照干地');
  assert.equal(at(452, 238), '推算·实机对照水面');
  assert.equal(at(459, 224), '推算·实机对照水面');
  assert.equal(at(451, 230), '推算·实机逐格水面');
  assert.equal(at(458, 240), '待定·无寻路面');
  assert.equal(at(424, 229), '待定·无寻路面');
  ed.sheet().h[idx(453, 225)] = 8;
  assert.equal(at(453, 225), '');
  assert.equal(at(454, 225), '推算·水面');
});

test('显式削平覆盖推算水面，重开、撤销及换蓝图时恢复各自的标记', () => {
  const ed = setup();
  ed.$('original').checked = true;
  ed.setHeight(0);
  const i = idx(454, 225);
  const cell = (ref = true) => {
    const { h, baseKind, heightMark } = ed.previewCell(454, 225, ref);
    return [h[0], baseKind, heightMark];
  };
  assert.deepEqual(cell(false), [0, 0, 0]);
  assert.deepEqual(cell(), [1, 3, 1]);
  assert.equal(ed.previewCell(456, 225, true).heightMark, 1);
  assert.equal(ed.previewCell(451, 230, true).heightMark, 1);
  assert.equal(ed.previewCell(458, 240, true).heightMark, 2);
  assert.equal(ed.previewCell(452, 225, true).heightMark, 0);
  assert.equal(ed.problem(454, 225), '');
  drawStroke(ed, [[454, 225]]);
  assert.equal(ed.sheet().h[i], 8);
  assert.deepEqual(cell(), [0, 0, 0]);
  assert.equal(ed.state.history.past.length, 1);
  ed.state.project.settings.original = true;
  const serialized = writeProject(ed.state.project);
  assert.doesNotMatch(serialized, /heightSources|推算·|待定·/);
  const reopened = setup(serialized);
  assert.equal(reopened.previewCell(454, 225, true).heightMark, 0);
  assert.equal(reopened.previewCell(455, 225, true).heightMark, 1);
  ed.projects.addBoard('空白比对');
  assert.deepEqual(cell(), [1, 3, 1]);
  ed.changeSheet(0);
  ed.travel(true);
  assert.deepEqual(cell(), [1, 3, 1]);
  ed.travel(false);
  assert.deepEqual(cell(), [0, 0, 0]);
  ed.changeTool(2);
  drawStroke(ed, [[454, 225]]);
  assert.deepEqual(cell(), [1, 3, 1]);
});

for (const [name, z] of [
  ['实机对照湖面', 238],
  ['逐格推算的西桥南排', 229],
]) {
  test(name + '只作参考，手动削平和撤销不影响相邻格、其他蓝图与重开项目', () => {
    const ed = setup();
    ed.$('original').checked = true;
    ed.state.project.settings.original = true;
    ed.setHeight(0);
    const reference = (editor, x = 452) => {
      const { h, baseKind, heightMark } = editor.previewCell(x, z, true);
      return [h[0], baseKind, heightMark];
    };
    const lake = [5, 3, 1];
    assert.deepEqual(reference(ed), lake);
    assert.equal(ed.sheet().ground[idx(452, z)], 0);
    // Lowering just one cell five levels would remove the neighbours' support.
    assert.match(ed.problem(452, z), /地基/);
    drawStroke(ed, [[452, z]]);
    assert.deepEqual(reference(ed), lake);
    assert.equal(ed.state.history.past.length, 0);
    // An existing explicit level 1 on a flat plan survives enabling the reference.
    ed.$('original').checked = false;
    drawStroke(ed, [[452, z]]);
    ed.$('original').checked = true;
    assert.equal(ed.sheet().h[idx(452, z)], 8);
    assert.deepEqual(reference(ed), [0, 0, 0]);
    assert.deepEqual(reference(ed, 453), lake);
    const reopened = setup(writeProject(ed.state.project));
    assert.deepEqual(reference(reopened), [0, 0, 0]);
    ed.projects.addBoard('原始湖面');
    assert.deepEqual(reference(ed), lake);
    ed.changeSheet(0);
    ed.travel(true);
    assert.deepEqual(reference(ed), lake);
    assert.deepEqual(reference(reopened), [0, 0, 0]);
  });
}

test('空白蓝图的层高出图和三维顶面逐格对应全部内陆来源，含默认固定区', () => {
  const ed = setup(),
    canvas = createCanvas(1, 1);
  ed.$('original').checked = true;
  ed.setHeight(0);
  ed.printMap(canvas);
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  const [west, east, south, north] = inlandBounds;
  const count = [0, 0, 0],
    locked = [0, 0, 0];
  for (let z = north; z >= south; z--)
    for (let x = west; x <= east; x++) {
      const i = idx(x, z);
      if (ed.shapes[3 * i] !== 3) continue;
      const source = ed.sources[i];
      const expected =
        source === heightSource.corner
          ? 0
          : [
                heightSource.land,
                heightSource.water,
                heightSource.fieldLand,
                heightSource.fieldWater,
                heightSource.cellWater,
              ].includes(source)
            ? 1
            : 2;
      // Sample 4 px from the NW corner, independently of floor coordinates.
      const p = 4 * ((102 + (north - z) * 20 + 4) * width + 92 + (x - west) * 20 + 4);
      const color = (data[p] << 16) | (data[p + 1] << 8) | data[p + 2];
      const mark = color === 0x2458a6 ? 1 : color === 0xb64b0b ? 2 : 0;
      assert.equal(mark, expected, 'PNG ' + x + ',' + z);
      assert.equal(ed.previewCell(x, z, true).heightMark, expected, '3D ' + x + ',' + z);
      count[mark]++;
      if (ed.fixedAt(x, z)) locked[mark]++;
    }
  assert.deepEqual(count, [11283, 5070, 272]);
  assert.deepEqual(locked, [205, 332, 51]);
});

test('层高 PNG 在地形格西北角分别标记推算和待定，地面图和自定高度不带角标', () => {
  const ed = setup(),
    canvas = createCanvas(1, 1);
  ed.$('original').checked = true;
  ed.setHeight(0);
  const pixel = (x, z) =>
    Array.from(
      canvas.getContext('2d').getImageData(92 + (x - 348) * 20 + 4, 102 + (290 - z) * 20 + 4, 1, 1)
        .data,
    ).slice(0, 3);
  const blue = [36, 88, 166],
    orange = [182, 75, 11];
  ed.printMap(canvas);
  assert.deepEqual(pixel(433, 275), blue);
  assert.deepEqual(pixel(454, 225), blue);
  assert.deepEqual(pixel(456, 225), blue);
  assert.deepEqual(pixel(459, 224), blue);
  assert.deepEqual(pixel(451, 230), blue);
  assert.deepEqual(pixel(458, 240), orange);
  assert.notDeepEqual(pixel(452, 225), blue);
  // Fixed lots must preserve the marks without granting brush access.
  for (const [x, z, mark, color] of [
    [422, 224, 1, blue],
    [424, 229, 2, orange],
    [431, 225, 2, orange],
  ]) {
    assert.deepEqual(pixel(x, z), color);
    assert.equal(ed.previewCell(x, z, true).heightMark, mark);
    assert.equal(ed.writable(x, z), false);
  }
  const edited = ed.state.edited;
  ed.$('heightMarks').checked = false;
  ed.$('heightMarks').onchange();
  assert.equal(ed.$('heightMarks3').checked, false);
  ed.printMap(canvas);
  assert.notDeepEqual(pixel(454, 225), blue);
  assert.notDeepEqual(pixel(456, 225), blue);
  assert.notDeepEqual(pixel(451, 230), blue);
  assert.notDeepEqual(pixel(458, 240), orange);
  assert.notDeepEqual(pixel(424, 229), orange);
  assert.equal(ed.surfaceAt({ world: [454.5, 225.5] }).estimate, '推算·水面');
  ed.$('heightMarks3').checked = true;
  ed.$('heightMarks3').onchange();
  assert.equal(ed.$('heightMarks').checked, true);
  assert.equal(ed.state.edited, edited);
  assert.equal(ed.state.history.past.length, 0);
  ed.sheet().h[idx(454, 225)] = 8;
  ed.printMap(canvas);
  assert.notDeepEqual(pixel(454, 225), blue);
  ed.sheet().h[idx(454, 225)] = 0;
  ed.state.layer = 0;
  ed.printMap(canvas);
  assert.deepEqual(pixel(454, 225), [153, 212, 235]);
  assert.deepEqual(pixel(459, 224), [153, 212, 235]);
  assert.deepEqual(pixel(451, 230), [153, 212, 235]);
  assert.notDeepEqual(pixel(458, 240), orange);
  ed.state.layer = 1;
  ed.$('original').checked = false;
  ed.printMap(canvas);
  assert.notDeepEqual(pixel(433, 275), blue);
  assert.notDeepEqual(pixel(456, 225), blue);
  assert.notDeepEqual(pixel(451, 230), blue);
  assert.notDeepEqual(pixel(458, 240), orange);
});

test('黄虚线外禁止堆山和挖河，越线整笔撤回，仍可铺路和撤销重做', () => {
  const ed = setup();
  const before = ed.snapshot();
  for (const mode of ['mountain', 'river']) {
    ed.construction.chooseMode(mode);
    for (const limit of [true, false]) {
      ed.$('limit').checked = limit;
      assert.match(ed.problem(354, 288), /黄虚线/);
      assert.equal(ed.problem(355, 288), '');
      drawStroke(ed, [
        [356, 288],
        [354, 288],
      ]);
      assert.deepEqual(ed.sheet(), before);
      assert.equal(ed.state.history.past.length, 0);
      ed.$('brush').value = 3;
      assert.match(ed.problem(355, 287), /黄虚线/);
      drawStroke(ed, [[355, 287]]);
      assert.deepEqual(ed.sheet(), before);
      ed.$('brush').value = 1;
    }
    drawStroke(ed, [[355, 288]]);
    assert.equal(
      ed.sheet()[mode === 'river' ? 'ground' : 'h'][idx(355, 288)],
      mode === 'river' ? 3 : 1,
    );
    ed.travel(true);
  }
  ed.$('limit').checked = true;
  ed.construction.chooseMode('road');
  assert.ok(ed.problem(352, 288));
  drawStroke(ed, [
    [353, 288],
    [354, 288],
  ]);
  assert.equal(ed.sheet().ground[idx(353, 288)], 1);
  assert.equal(ed.sheet().ground[idx(354, 288)], 1);
  ed.travel(true);
  assert.deepEqual(ed.sheet(), before);
  ed.travel(false);
  assert.equal(ed.sheet().ground[idx(353, 288)], 1);
  assert.equal(ed.$('checkCount').textContent, '未发现冲突');
});

test('内陆矩形虚线与矩形出图共用校准后的西边和南边', () => {
  const ed = setup(),
    canvas = createCanvas(1, 1);
  ed.$('outline').checked = true;
  ed.printMap(canvas);
  const ctx = canvas.getContext('2d');
  const containsOutline = (x, y, w, h) => {
    const data = ctx.getImageData(x, y, w, h).data;
    for (let i = 0; i < data.length; i += 4)
      if (data[i] > 175 && data[i + 1] < 135 && data[i + 2] < 110) return true;
    return false;
  };
  assert.ok(containsOutline(92 + (353 - 348) * 20 - 1, 500, 2, 80));
  assert.ok(containsOutline(600, 102 + (291 - 173) * 20 - 1, 80, 2));
  ed.setRange(2);
  ed.printMap(canvas);
  assert.deepEqual([canvas.width, canvas.height], [2864, 2490]);
});

test('导入岛在 2D、3D、Agent、出图和重开时独立，清空蓝图和撤销不改项目底图', async () => {
  const ed = setup();
  const { state, $, projects } = ed;
  const home = state.tab;
  const islandTask = ed.api.task();
  const imported = await importTerrain(terrainFile(), island);
  const tab = projects.create('海风', imported);
  assert.equal($('original').checked, true);
  assert.equal($('dims').textContent, '49 × 38 格');
  assert.equal($('remaining').textContent, '内陆可编辑 ' + (1361).toLocaleString() + ' 格');
  assert.equal(ed.api.task().state.editableCount, 1412);
  assert.equal(ed.writable(370, 248), false);
  assert.equal(ed.writable(425, 216), false);
  assert.match(ed.floorProblem(439, 229), /高度/);
  assert.match(ed.floorProblem(448, 239), /范围/);
  assert.equal(ed.plannedHeight(idx(407, 229), true), 2);
  assert.equal(ed.previewCell(452, 228, true), null);
  assert.equal(ed.previewCell(409, 209, true).heightMark, 2);
  assert.equal(ed.previewCell(439, 228, true).baseKind, 3);
  assert.equal(ed.previewCell(440, 229, true).h[0], 3);
  ed.setHeight(0);
  drawStroke(ed, [[407, 229]]);
  assert.equal(ed.sheet().h[idx(407, 229)], 8);
  assert.equal(ed.state.board.stack.steps.length, 1);
  projects.addBoard('对照');
  assert.equal(ed.plannedHeight(idx(407, 229), true), 2);
  ed.changeSheet(0);
  assert.equal(ed.plannedHeight(idx(407, 229), true), 0);
  ed.travel(true);
  assert.equal(ed.plannedHeight(idx(407, 229), true), 2);
  ed.travel(false);
  $('delete').onclick();
  assert.equal(ed.plannedHeight(idx(407, 229), true), 2);
  ed.travel(true);
  const canvas = createCanvas(1, 1);
  ed.printMap(canvas);
  assert.deepEqual([canvas.width, canvas.height], [1164, 950]);
  const view = ed.openPreview();
  assert.equal(view.get(440, 229).h[0], 3);
  assert.ok(!view.get(452, 228));
  projects.switchTo(home);
  assert.deepEqual(ed.api.task(), islandTask);
  assert.ok(view.get(452, 228));
  assert.equal(ed.previewCell(452, 228, true).heightMark, 1);
  assert.equal(ed.inside(370, 248, 1), true);
  projects.switchTo(tab);
  assert.ok(!view.get(452, 228));
  assert.equal(view.get(407, 229).h[0], 0);
  const saved = writeProject(state.project);
  const reopened = setup(saved);
  assert.deepEqual(reopened.api.task(), ed.api.task());
  assert.equal(reopened.previewCell(409, 209, true).heightMark, 2);
  assert.equal(reopened.previewCell(452, 228, true), null);
  const blank = projects.create('新空白');
  assert.equal(blank.data.settings.original, false);
  assert.equal(ed.api.task().state.editableCount, 22345);
  assert.equal(ed.previewCell(452, 228, true).heightMark, 1);
});

test('导入住宅可以锁定、拖动、旋转、收回和撤销，各蓝图保存后独立', async () => {
  const ed = setup();
  const { csv, houses } = cacheTable(Object.values(residentialGameFiles()));
  ed.projects.create('住宅', await importTerrain(csv, island), houses);
  const original = structuredClone(ed.sheet().items);
  assert.equal(original.length, 1);
  const stack = () => ed.state.board.stack;
  const layer = stack().layers.find((l) => l.name === '导入住宅');
  const key = (key) => ed.placement.keydown({ key, preventDefault() {} });
  const west = [
    [407, 220],
    [405, 220],
  ];
  ed.construction.chooseMode('items');
  ed.editLayers(toggleLock(stack(), layer.id));
  drawStroke(ed, west);
  assert.match(ed.$('msg').textContent, /锁定/);
  assert.deepEqual(ed.sheet().items, original);
  ed.editLayers(toggleLock(stack(), layer.id));
  drawStroke(ed, west);
  assert.equal(ed.sheet().items[0].x, original[0].x - 2);
  drawStroke(ed, [[405, 220]]);
  key('e');
  key('f');
  const moved = [{ ...original[0], x: original[0].x - 2, turn: 2 }];
  assert.deepEqual(ed.sheet().items, moved);
  drawStroke(ed, [[405, 220]]);
  key('r');
  assert.equal(ed.sheet().items.length, 0);
  ed.travel(true);
  assert.deepEqual(ed.sheet().items, moved);
  ed.projects.addBoard('留白');
  assert.equal(ed.sheet().items.length, 0);
  ed.changeSheet(0);
  const reopened = setup(writeProject(ed.state.project));
  assert.deepEqual(reopened.api.task().state.items, moved);
  ed.travel(true);
  ed.travel(true);
  assert.deepEqual(ed.sheet().items, original);
  assert.deepEqual(ed.sheets[1].items, []);
});

test('物品按半格预览、放置和拖动，路面保持整格，出图和重开保留位置', () => {
  const ed = setup();
  const { chooseMode, chooseAction } = ed.construction;
  const pos = () => ed.sheet().items.map(({ x, z }) => [x, z]);
  drawStroke(ed, [[390.4, 248.4]]);
  assert.deepEqual(ed.api.task().state.paving, [[390, 248, 1, 1, 1]]);
  chooseMode('items');
  ed.placement.choose('chair');
  ed.placement.rotate();
  ed.placement.finish();
  assert.deepEqual(pos(), []);
  pointer(ed, 'move', 390.4, 248.4);
  assert.deepEqual([ed.state.placement.item.x, ed.state.placement.item.z], [390.5, 248.5]);
  assert.deepEqual(pos(), []);
  drawStroke(ed, [[390.4, 248.4]]);
  assert.deepEqual(pos(), [[390.5, 248.5]]);
  const canvas = createCanvas(1, 1);
  ed.printMap(canvas);
  const ctx = canvas.getContext('2d');
  const sample = (x, z) => [
    ...ctx.getImageData(92 + (x - 348) * 20, 102 + (291 - z) * 20, 1, 1).data,
  ];
  const seat = sample(391.5, 248.5);
  // Grab the outer half of the chair, keeping the exact offset during drag.
  drawStroke(ed, [
    [390.9, 248.9],
    [391.4, 248.9],
  ]);
  assert.deepEqual(pos(), [[391, 248.5]]);
  ed.printMap(canvas);
  assert.deepEqual(sample(392, 248.5), seat);
  assert.notDeepEqual(sample(391.5, 248.5), seat);
  chooseMode('road');
  chooseAction('move');
  drawStroke(ed, [
    [391, 248.5],
    [391.5, 248],
  ]);
  assert.deepEqual(pos(), [[391.5, 248]]);
  ed.travel(true);
  assert.deepEqual(pos(), [[391, 248.5]]);
  ed.travel(false);
  assert.deepEqual(pos(), [[391.5, 248]]);
  assert.deepEqual(ed.api.task().state.paving, [[390, 248, 1, 1, 1]]);
  const reopened = setup(writeProject(ed.state.project));
  assert.deepEqual(reopened.sheet().items, ed.sheet().items);
  assert.deepEqual(reopened.api.task().reply.base, ed.api.task().reply.base);
});

test('半格只保护实际占地，接边可放、重叠退回，锁定后不能移动', () => {
  const ed = setup();
  ed.construction.chooseMode('items');
  const place = (x, z) => {
    ed.placement.choose('chair');
    drawStroke(ed, [[x, z]]);
  };
  place(390.5, 248.5);
  place(391.5, 248.5);
  place(391, 249);
  assert.match(ed.state.placement.problem, /重叠/);
  assert.equal(ed.sheet().items.length, 2);
  ed.placement.cancel();
  ed.state.board.stack = addLayer(toggleLock(ed.state.board.stack, 1), '地形');
  drawStroke(ed, [
    [390.5, 248.5],
    [390, 248.5],
  ]);
  assert.match(ed.$('msg').textContent, /锁定/);
  assert.equal(ed.sheet().items[0].x, 390.5);
  ed.construction.chooseMode('river');
  drawStroke(ed, [[391, 248]]);
  assert.equal(ed.sheet().ground[idx(391, 248)], 0);
  drawStroke(ed, [[390, 248]]);
  assert.equal(ed.sheet().ground[idx(390, 248)], 3);
});

test('实体围栏按光标所在半格摆放，旋转、接边、冲突和撤销后重开保留编号', () => {
  const ed = setup();
  ed.construction.chooseMode('items');
  const id = 'game:9:2353';
  ed.placement.choose(id);
  pointer(ed, 'move', 390.4, 248.1);
  assert.deepEqual(ed.state.placement.item, { id, w: 1, d: 0.5, x: 390.5, z: 248.5, turn: 0 });
  ed.placement.rotate();
  assert.deepEqual(ed.state.placement.item, { id, w: 1, d: 0.5, x: 390.5, z: 248, turn: 1 });
  drawStroke(ed, [[390.4, 248.1]]);
  ed.placement.choose(id);
  ed.placement.rotate();
  drawStroke(ed, [[390.9, 248.1]]);
  assert.equal(ed.sheet().items.length, 2);
  ed.placement.choose(id);
  drawStroke(ed, [[390.5, 248.2]]);
  assert.match(ed.state.placement.problem, /重叠/);
  ed.placement.cancel();
  ed.travel(true);
  assert.equal(ed.sheet().items.length, 1);
  ed.travel(false);
  const saved = setup(writeProject(ed.state.project));
  assert.deepEqual(saved.sheet().items, ed.sheet().items);
  assert.deepEqual(
    saved.api.task().state.items.map((r) => r.id),
    [id, id],
  );
  assert.doesNotThrow(() => saved.printMap(createCanvas(1, 1)));
});

test('自定义占地支持半格，拒绝四分之一格和非数值', () => {
  const ed = setup();
  ed.construction.chooseMode('items');
  ed.$('itemW').value = '0.5';
  for (const d of ['1.25', '0', '', '33', 'NaN']) {
    ed.$('itemD').value = d;
    ed.placement.choose('custom');
    assert.equal(ed.state.placement, null);
  }
  ed.$('itemD').value = '1.5';
  ed.placement.choose('custom');
  assert.equal(ed.state.placement.item.d, 1.5);
  drawStroke(ed, [[390.2, 248.1]]);
  assert.deepEqual(setup(writeProject(ed.state.project)).sheet().items, ed.sheet().items);
});

test('网页物品查询与编辑器共用全库，外部改动结果不会污染尺寸和排除格', () => {
  const ed = setup();
  const before = ed.api.task().reply.base;
  const found = ed.api.items('1516');
  found.items[0].w = 9;
  found.items[0].surfaces[0].excluded.length = 0;
  found.sources.revision = 0;
  const result = ed.api.items('映央小圆桌');
  assert.equal(result.items[0].w, 1);
  assert.equal(result.items[0].surfaces[0].excluded.length, 12);
  assert.equal(result.sources.revision, 1911420);
  assert.equal(ed.api.task().reply.base, before);
  assert.throws(() => ed.api.items({}), /名称/);
});

test('手动指定住宅型号以原址中心和门向预览，取消和确认后撤销都保留估算住宅', () => {
  const ed = setup();
  ed.construction.chooseMode('items');
  ed.placement.choose('house', 1);
  drawStroke(ed, [[380, 250]]);
  const original = { id: 'house', x: 380, z: 250, turn: 1, w: 6, d: 5 };
  assert.deepEqual(ed.sheet().items, [original]);
  drawStroke(ed, [[381, 251]]);
  pointer(ed, 'move', 390, 248);
  ed.placement.replace('game:35:80022');
  const target = { id: 'game:35:80022', x: 380, z: 251, turn: 1, w: 4, d: 5 };
  assert.deepEqual(ed.state.placement.item, target);
  assert.deepEqual(ed.sheet().items, [original]);
  ed.placement.cancel();
  assert.deepEqual(ed.sheet().items, [original]);
  drawStroke(ed, [[381, 251]]);
  ed.placement.replace(target.id);
  ed.placement.finish();
  assert.deepEqual(ed.sheet().items, [target]);
  drawStroke(ed, [[381, 251]]);
  ed.placement.replace('game:35:80045');
  ed.placement.finish();
  const second = { ...target, id: 'game:35:80045' };
  assert.deepEqual(ed.sheet().items, [second]);
  assert.deepEqual(setup(writeProject(ed.state.project)).sheet().items, [second]);
  ed.travel(true);
  assert.deepEqual(ed.sheet().items, [target]);
  ed.travel(true);
  assert.deepEqual(ed.sheet().items, [original]);
});

test('用大件替换小件遇阻时保留旧物，不能用仅查询配置替换', () => {
  const ed = setup();
  ed.construction.chooseMode('items');
  for (const x of [380, 381]) {
    ed.placement.choose('chair');
    drawStroke(ed, [[x, 250]]);
  }
  const before = ed.snapshot();
  drawStroke(ed, [[380, 250]]);
  ed.placement.replace('game:35:80047');
  assert.equal(ed.state.placement.item.id, 'chair');
  ed.placement.replace('game:35:80039');
  assert.match(ed.state.placement.problem, /重叠/);
  ed.placement.finish();
  assert.deepEqual(ed.sheet(), before);
  ed.placement.finish(true);
  assert.deepEqual(ed.sheet(), before);
  assert.equal(ed.state.placement, null);
});

test('框选家具只提交整笔，失去指针、按 Esc、越界或碰撞均保留原位与选择', () => {
  const ed = setup();
  const { state, $, multi } = ed;
  ed.construction.chooseMode('items');
  for (const x of [380, 382, 386]) {
    ed.placement.choose('chair');
    drawStroke(ed, [[x, 250]]);
  }
  const start = writeProject(state.project);
  const history = state.history.past.length;
  const select = () =>
    drawStroke(ed, [
      [379, 251],
      [383, 249],
    ]);
  select();
  const selected = new Set([0, 1]);
  assert.deepEqual(state.batch.selection, selected);
  const attempt = (x, z) => {
    pointer(ed, 'down', 380, 250);
    pointer(ed, 'move', x, z);
  };
  attempt(381, 251);
  assert.equal(state.batch.preview.problem, undefined);
  assert.equal(writeProject(state.project), start);
  $('board').onlostpointercapture({ pointerId: 1 });
  assert.equal(state.batch.preview, undefined);
  assert.deepEqual(state.batch.selection, selected);
  attempt(392, 255);
  multi.keydown({ key: 'Escape' });
  pointer(ed, 'up', 392, 255);
  assert.deepEqual(state.batch.selection, selected);
  for (const [x, z, why] of [
    [384, 250, /重叠/],
    [413, 218, /固定|范围|边界/],
  ]) {
    attempt(x, z);
    assert.match(state.batch.preview.problem, why);
    pointer(ed, 'up', x, z);
    assert.equal(state.batch.preview, null);
    assert.deepEqual(state.batch.selection, selected);
  }
  $('batchRotate').onclick();
  assert.ok(state.batch.preview?.turn);
  multi.cancel();
  assert.equal(state.history.past.length, history);
  assert.equal(writeProject(state.project), start);
  drawStroke(ed, [
    [380, 250],
    [382, 250],
  ]);
  assert.deepEqual(
    ed.sheet().items.map((i) => i.x),
    [382, 384, 386],
  );
  assert.equal(state.history.past.length, history + 1);
  ed.travel(true);
  assert.equal(state.batch, null);
  assert.equal(writeProject(state.project), start);
  ed.travel(false);
  assert.deepEqual(
    ed.sheet().items.map((i) => i.x),
    [382, 384, 386],
  );
});

test('框选家具不会修改已锁定的图层，切换蓝图时丢弃尚未确认的副本', () => {
  const ed = setup();
  const { state, $ } = ed;
  ed.construction.chooseMode('items');
  for (const x of [380, 383]) {
    ed.placement.choose('chair');
    drawStroke(ed, [[x, 250]]);
  }
  const original = ed.snapshot();
  const stack = state.board.stack;
  ed.editLayers(addLayer(toggleLock(stack, stack.active), '新图层'));
  drawStroke(ed, [
    [379, 252],
    [385, 249],
  ]);
  assert.equal(state.batch.selection.size, 2);
  const history = state.history.past.length;
  for (const name of ['Group', 'Delete', 'Rotate', 'Move', 'Copy']) {
    $('batch' + name).onclick();
    assert.equal(state.history.past.length, history);
    assert.deepEqual(ed.sheet(), original);
    assert.ok(!state.batch?.preview);
  }
  ed.travel(true);
  ed.multi.start();
  ed.multi.keydown({ key: 'a', ctrlKey: true });
  $('batchCopy').onclick();
  assert.equal(state.batch.preview.operation, 'copy');
  ed.projects.addBoard('另一份方案');
  assert.equal(state.batch, null);
  assert.equal(ed.sheet().items.length, 0);
  ed.changeSheet(0);
  assert.deepEqual(ed.sheet(), original);
});

test('框选家具跳过受保护的梯田试验区，整岛全选不会拿走组件里的物品', () => {
  const ed = setup();
  ed.changeSheet(2);
  const { state } = ed;
  const plan = ed.snapshot();
  assert.ok(plan.items.length > 0);
  ed.construction.chooseMode('items');
  const capture = ed.multi.begin({}, [0, 0], -1, { world: () => [370.5, 271.5] });
  assert.equal(capture, false);
  assert.ok(!state.batch);
  ed.multi.start();
  drawStroke(ed, [
    [361, 277],
    [411, 227],
  ]);
  assert.equal(state.batch.selection.size, 0);
  ed.multi.keydown({ key: 'a', metaKey: true });
  assert.equal(state.batch.selection.size, 0);
  assert.deepEqual(ed.sheet(), plan);
});

test('2D 四角悬停、点击、整笔撤销与锁定层回滚', () => {
  const ed = setup();
  const { chooseMode, chooseAction } = ed.construction;
  const b = ed.state.board;
  const i = idx(380, 250);
  chooseMode('mountain');
  drawStroke(ed, [[380, 250]]);
  chooseAction('trim');
  const cuts = () => ridgeCuts(ed.sheet().ridge[i]);
  const points = [
    [379.7, 250.3],
    [380.3, 250.3],
    [380.3, 249.7],
    [379.7, 249.7],
  ];
  for (const [n, pt] of points.entries()) {
    pointer(ed, 'move', ...pt);
    assert.equal(ed.problem(380, 250, false, ed.state.hover.world), '');
    assert.equal(cuts().length, n);
    drawStroke(ed, [pt]);
  }
  assert.deepEqual(cuts(), [5, 6, 7, 8]);
  drawStroke(ed, [points[0], points[2], points[0]]);
  assert.deepEqual(cuts(), [1, 6, 7, 8]);
  ed.travel(true);
  assert.deepEqual(cuts(), [5, 6, 7, 8]);
  b.stack = addLayer(toggleLock(b.stack, b.stack.active), '其他山体');
  chooseAction('draw');
  drawStroke(ed, [[382, 250]]);
  chooseAction('trim');
  const saved = ed.snapshot(),
    steps = b.stack.steps.length;
  drawStroke(ed, [
    [382.3, 250.3],
    [380.3, 250.3],
  ]);
  assert.deepEqual(ed.sheet(), saved);
  assert.equal(b.stack.steps.length, steps);
});

test('2D 内角悬停、两处独立点击、吸管和整笔撤销都以高处格为准', () => {
  const ed = setup();
  const { chooseMode, chooseAction } = ed.construction;
  chooseMode('mountain');
  for (const [row, width] of [2, 3, 4, 4].entries())
    drawStroke(ed, [
      [389, 230 - row],
      [388 + width, 230 - row],
    ]);
  chooseAction('trim');
  const b2 = [390.3, 229.3],
    c3 = [391.3, 228.3];
  const sample = (r) => ed.surfaceAt({ world: [391 + r, 230 + r] }).level;
  const cuts = () => [ed.sheet().notch[idx(390, 229)], ed.sheet().notch[idx(391, 228)]];
  pointer(ed, 'move', ...b2);
  assert.equal(ed.problem(390, 229, false, ed.state.hover.world), '');
  assert.deepEqual(cuts(), [0, 0]);
  drawStroke(ed, [b2]);
  assert.deepEqual(cuts(), [6, 0]);
  assert.deepEqual([sample(0.05), sample(0.21), sample(0.35)], [1, 0, 0]);
  drawStroke(ed, [b2, c3]);
  assert.deepEqual(cuts(), [2, 6]);
  assert.deepEqual([sample(0.05), sample(0.21), sample(0.35)], [1, 1, 0]);
  ed.travel(true);
  assert.deepEqual(cuts(), [6, 0]);
  ed.travel(false);
  assert.deepEqual(cuts(), [2, 6]);
  const b = ed.state.board;
  b.stack = addLayer(toggleLock(b.stack, b.stack.active), '试修内角');
  assert.match(ed.problem(390, 229, false, [390.8, 229.8]), /锁定/);
  const saved = ed.snapshot();
  drawStroke(ed, [[390.3, 230.3], b2]);
  assert.deepEqual(ed.sheet(), saved);
});

test('内角不能从高处伸进相邻组件或锁定的低地，悬停和拖动整笔一致', () => {
  for (const grouped of [true, false]) {
    const ed = setup();
    const b = ed.state.board;
    ed.construction.chooseMode('mountain');
    if (grouped) {
      const part = blankPart('低地花圃', 1, 1);
      part.terrain[0] = 8;
      b.plan = placePart(island, b.plan, part, { x: 391, z: 230 }).plan;
    } else {
      ed.setHeight(0);
      drawStroke(ed, [[391, 230]]);
      b.stack = addLayer(toggleLock(b.stack, b.stack.active), '山体');
      ed.setHeight(1);
    }
    drawStroke(ed, [
      [390, 230],
      [390, 229],
      [391, 229],
    ]);
    assert.equal(ed.sheet().h[idx(390, 229)], 1);
    ed.construction.chooseAction('trim');
    assert.match(ed.problem(390, 229, false, [390.8, 229.8]), grouped ? /低地花圃/ : /锁定/);
    const saved = ed.snapshot();
    const steps = b.stack.steps.length;
    drawStroke(ed, [
      [390.3, 230.3],
      [390.3, 229.3],
    ]);
    assert.deepEqual(ed.sheet(), saved);
    assert.equal(b.stack.steps.length, steps);
  }
});

test('地板单格禁修且无撤销步骤，两格端点按鼠标方向切换，同格悬停重算', () => {
  const ed = setup();
  const { chooseMode, chooseAction } = ed.construction;
  const i = idx(380, 250);
  chooseMode('road');
  drawStroke(ed, [[380, 250]]);
  chooseAction('trim');
  assert.match(ed.problem(380, 250), /单格/);
  drawStroke(ed, [[379.8, 249.8]]);
  assert.equal(ed.sheet().cut[i], 0);
  assert.equal(ed.state.board.stack.steps.length, 1);
  chooseAction('draw');
  drawStroke(ed, [[381, 250]]);
  chooseAction('trim');
  assert.match(ed.problem(380, 250, false, [381.3, 250.3]), /外/);
  assert.equal(ed.problem(380, 250, false, [380.7, 250.3]), '');
  drawStroke(ed, [[379.8, 249.8]]);
  assert.equal(ed.sheet().cut[i], 8);
  drawStroke(ed, [[379.8, 250.2]]);
  assert.equal(ed.sheet().cut[i], 5);
  drawStroke(ed, [[379.8, 250.2]]);
  assert.equal(ed.sheet().cut[i], 0);
});

test('3D 透明瀑布 · 点水幕选上游水块，点落水处选下游，切换原地形后重新拾取', () => {
  const ed = setup();
  ed.$('original').checked = true;
  for (let x = 377; x <= 383; x++)
    for (let z = 244; z <= 252; z++) ed.shapes.set([3, 3, Number(z >= 250)], 3 * idx(x, z));
  const preview = ed.openPreview();
  preview.frame([377, 383, 244, 252]);
  for (const perspective of [false, true]) {
    if (perspective) preview.toggleProjection();
    const { project } = projection({
      cam: preview.camera(),
      W: 1000,
      H: 800,
      gain: 2,
      perspective,
    });
    const hit = (z, h) => preview.partPoint(...project(380.5, z, h));
    assert.deepEqual(hit(250, 0.4), { x: 380, z: 250, level: 1 - riverDepth });
    assert.deepEqual(hit(249.8, -riverDepth), { x: 380, z: 249, level: -riverDepth });
    ed.$('original').checked = false;
    preview.sync(false);
    assert.deepEqual(hit(250.5, 0), { x: 380, z: 250, level: 0 });
    ed.$('original').checked = true;
    preview.sync(false);
  }
});

test('3D 斜视最低层河道，拾取跟随水面、斜岸和整笔开始时的地形，读数仍为第 1 层', () => {
  for (const perspective of [false, true]) {
    const ed = setup();
    const { chooseMode, chooseAction } = ed.construction;
    chooseMode('river');
    drawStroke(ed, [
      [390, 247],
      [390, 248],
    ]);
    chooseAction('trim');
    drawStroke(ed, [[390, 248]]);
    const before = ed.snapshot();
    assert.equal(before.cut[idx(390, 248)], 1);
    const scene = ed.$('scene'),
      preview = ed.openPreview();
    preview.frame([386, 394, 244, 252]);
    if (perspective) preview.toggleProjection();
    const { project } = projection({
      cam: preview.camera(),
      W: 1000,
      H: 800,
      gain: 2,
      perspective,
    });
    const point = (x, z, h) => preview.partPoint(...project(x, z, h));
    assert.equal(point(390.2, 248.8, 0).level, 0);
    assert.equal(point(390.5, 248.5, -riverDepth / 2).level, 0, '命中斜岸侧面');
    assert.equal(point(390.7, 248.1, -riverDepth).level, -riverDepth);
    chooseMode('river');
    chooseAction('clear');
    // At bank height this ray would hit the previous row.
    const [clientX, clientY] = project(390.7, 248.1, -riverDepth);
    const event = { pointerId: 1, button: 0, clientX, clientY };
    scene.onpointermove(event);
    assert.match(ed.$('read3').textContent, /1 层.*水域/);
    scene.onpointerdown(event);
    scene.onpointerup(event);
    assert.equal(ed.sheet().ground[idx(390, 248)], 0);
    assert.equal(ed.sheet().ground[idx(390, 247)], 3);
    ed.travel(true);
    assert.deepEqual(ed.sheet(), before);
  }
});

test('斜视角下重复点击山体四角，正交和透视均能把圆形改成菱形再还原', () => {
  for (const perspective of [false, true]) {
    const ed = setup();
    ed.construction.chooseMode('mountain');
    drawStroke(ed, [[390, 248]]);
    const scene = ed.$('scene'),
      preview = ed.openPreview();
    preview.frame([386, 394, 244, 252]);
    if (perspective) preview.toggleProjection();
    ed.construction.chooseMode('mountain');
    ed.construction.chooseAction('trim');
    const { project } = projection({
      cam: preview.camera(),
      W: 1000,
      H: 800,
      gain: 2,
      perspective,
    });
    for (const expected of [[5, 6, 7, 8], [1, 2, 3, 4], []]) {
      for (const [dx, dz] of [
        [-1, 1],
        [1, 1],
        [1, -1],
        [-1, -1],
      ]) {
        const [clientX, clientY] = project(390.5 + 0.4 * dx, 248.5 + 0.4 * dz, 1);
        const event = { pointerId: 1, button: 0, clientX, clientY };
        scene.onpointermove(event);
        scene.onpointerdown(event);
        scene.onpointerup(event);
      }
      assert.deepEqual(ridgeCuts(ed.sheet().ridge[idx(390, 248)]), expected);
    }
  }
});

test('瀑布岸同格两个缺角可分次修复，增加冲突时撤回整笔', () => {
  const doc = createProject(island);
  const p = doc.boards[0].plan,
    i = idx(380, 250);
  p.h[i - 2] = p.h[i] = p.h[i + 1] = p.h[i + 2] = 1;
  p.ground[i + 1] = 3;
  p.ridge[i] = ridgeCode([1, 4]);
  const ed = setup(writeProject(doc));
  ed.construction.chooseMode('mountain');
  ed.construction.chooseAction('trim');
  const issues = () => ed.checks.issues().filter((q) => q.code === 'trim').length;
  assert.equal(issues(), 2);
  drawStroke(ed, [[379.7, 250.3]]);
  assert.equal(issues(), 1);
  assert.equal(ed.sheet().ridge[i], 4);
  assert.match(ed.problem(380, 250, false, [380.2, 250.8]), /瀑布/);
  assert.equal(ed.problem(380, 250, false, [380.2, 250.2]), '');
  const before = ed.snapshot();
  drawStroke(ed, [
    [377.7, 250.3],
    [379.7, 250.3],
  ]);
  assert.deepEqual(ed.sheet(), before);
  drawStroke(ed, [[379.7, 249.7]]);
  assert.equal(issues(), 0);
  assert.equal(ed.sheet().ridge[i], 0);
});

test('直岸和西北斜角按工具换线，绘制范围与换岛分别更新边界', () => {
  const ed = setup();
  const shape = ed.island.shapes;
  const camera = () => [ed.state.left, ed.state.topY, ed.state.size];
  const before = camera();
  ed.construction.chooseMode('mountain');
  const terrain = ed.boundary();
  assert.equal(terrain[idx(354, 288)], 0);
  assert.equal(terrain[idx(355, 288)], 5); // West and north
  assert.equal(terrain[idx(353, 285)], 1);
  assert.ok(terrain[idx(452, 170)] & 8);
  assert.ok(terrain[idx(489, 264)] & 2);
  ed.construction.chooseMode('river');
  assert.equal(ed.boundary(), terrain);
  ed.construction.chooseMode('road');
  const floor = ed.boundary();
  assert.equal(floor[idx(353, 288)], 5);
  assert.equal(floor[idx(352, 285)], 1);
  assert.ok(floor[idx(451, 170)] & 8);
  assert.ok(floor[idx(489, 264)] & 2);
  assert.deepEqual(camera(), before);
  ed.setRange(2);
  assert.equal(ed.boundary()[idx(352, 285)], 0);
  assert.ok(ed.boundary()[idx(353, 285)] & 1);
  ed.setRange(1);
  const changed = shape.slice();
  changed[3 * idx(352, 285)] = 2;
  ed.island.useTerrain({ shapes: changed }, true);
  assert.equal(ed.boundary()[idx(352, 285)], 0);
  ed.construction.chooseMode('mountain');
  assert.ok(ed.boundary()[idx(354, 285)] & 1);
  assert.match(ed.problem(353, 285), /黄虚线/);
  ed.island.useTerrain({ shapes: shape });
  assert.equal(ed.problem(353, 285), '');
  assert.deepEqual(ed.boundary(), terrain);
});

test('3D 越线后回到内陆仍撤回整笔，矩形缩回线内可提交', () => {
  const ed = setup(),
    p = ed.openPreview();
  const before = ed.snapshot();
  for (const mode of ['mountain', 'river']) {
    ed.construction.chooseMode(mode);
    p.setPen(0);
    p.beginStroke({ x: 355, z: 288 });
    p.extendStroke({ x: 354, z: 288 });
    p.extendStroke({ x: 356, z: 288 });
    p.endStroke(true);
    assert.match(ed.$('msg').textContent, /黄虚线/);
    assert.deepEqual(ed.sheet(), before);
    assert.equal(p.get(355, 288).h[0], 0);
    p.setPen(2);
    p.beginStroke({ x: 356, z: 288 });
    p.extendStroke({ x: 354, z: 288 });
    p.extendStroke({ x: 355, z: 288 });
    p.endStroke(true);
    assert.equal(
      ed.sheet()[mode === 'river' ? 'ground' : 'h'][idx(355, 288)],
      mode === 'river' ? 3 : 1,
    );
    ed.travel(true);
    assert.deepEqual(ed.sheet(), before);
  }
});

test('旧方案越线内容可重开和逐格修复，分步建设不指导越线施工', () => {
  const project = createProject(island);
  const plan = project.boards[0].plan;
  plan.h[idx(354, 288)] = 2;
  plan.ground[idx(353, 288)] = 3;
  const ed = setup(writeProject(project));
  const guide = boardGuide(ed.state.project, ed.state.board, island);
  assert.equal(guide.steps.length, 0);
  assert.equal(guide.issues.filter((q) => q.code === 'shore').length, 2);
  ed.construction.chooseMode('mountain');
  ed.construction.chooseAction('clear');
  drawStroke(ed, [[354, 288]]);
  assert.equal(ed.sheet().h[idx(354, 288)], 1);
  ed.construction.chooseAction('draw');
  ed.setHeight(0);
  drawStroke(ed, [[354, 288]]);
  assert.equal(ed.sheet().h[idx(354, 288)], 8);
  ed.construction.chooseMode('river');
  ed.construction.chooseAction('clear');
  drawStroke(ed, [[353, 288]]);
  assert.equal(ed.sheet().ground[idx(353, 288)], 0);
  assert.equal(ed.$('checkCount').textContent, '未发现冲突');
  ed.travel(true);
  assert.equal(ed.sheet().ground[idx(353, 288)], 3);
  ed.travel(false);
  assert.equal(ed.sheet().ground[idx(353, 288)], 0);
});

test('拆开水庭后，2D 填河和 3D 抬高坡脚先提示设施冲突，松开整笔回滚', () => {
  const ed = setup();
  const [garden] = builtins(ed.island.shapes);
  const placed = placePart(ed.island, ed.sheet(), garden, { x: 425, z: 276 }).plan;
  ed.state.board.plan = detachPart(placed, 1);
  const before = ed.snapshot();
  ed.construction.chooseMode('river');
  ed.construction.chooseAction('clear');
  assert.match(ed.problem(447, 248), /木桥/);
  assert.deepEqual(ed.sheet(), before);
  drawStroke(ed, [
    [442, 248],
    [447, 248],
  ]);
  assert.match(ed.$('msg').textContent, /木桥/);
  assert.deepEqual(ed.sheet(), before);
  const p = ed.openPreview();
  p.start(2, 0, 1, 0, 1, { x: 446, z: 241 });
  p.endStroke(true);
  assert.match(ed.$('msg').textContent, /木坡道/);
  assert.deepEqual(ed.sheet(), before);
  assert.equal(p.get(446, 241).h[0], 0);
  assert.equal(ed.state.revision, 0);
});

test('自动桥长随河宽变化，靠近任一岸也对齐两端，斜岸和过宽的河段不吸到旁边', () => {
  const ed = setup(),
    { state, $ } = ed;
  const plan = ed.sheet();
  for (let x = 378; x < 398; x++)
    for (let z = 248; z < 251 + Math.floor((x - 378) / 4); z++) plan.ground[idx(x, z)] = 3;
  const before = ed.snapshot();
  ed.construction.chooseMode('items');
  $('teakBridge').onclick();
  for (const [x, d] of [
    [387, 6],
    [383, 5],
    [379, 4],
    [391, 7],
  ]) {
    const bridge = { kind: 'bridge', style: 'teak', x: x - 0.5, z: 248, w: 2, d, turn: 0 };
    for (const z of [248.1, 248 + d / 2, 248 + d - 1.1]) {
      pointer(ed, 'move', x, z);
      assert.deepEqual(state.placement.item, bridge);
      assert.equal(state.placement.problem, '');
      assert.equal($('structureLength').value, 'auto');
      assert.match($('structureGuide').textContent, new RegExp('净跨 ' + (d - 1) + ' 格'));
      assert.equal($('itemSize').textContent, '2 × ' + d + ' 格 · 0°');
    }
  }
  for (const x of [389, 395]) {
    pointer(ed, 'move', x, 250);
    assert.equal(state.placement.item.w, 2);
    assert.equal(state.placement.item.d, 4);
    assert.ok(state.placement.problem);
    ed.placement.finish();
    assert.deepEqual(ed.sheet(), before);
  }
  drawStroke(ed, [[387, 249]]);
  const placed = { kind: 'bridge', style: 'teak', x: 386.5, z: 248, w: 2, d: 6, turn: 0 };
  assert.deepEqual(ed.sheet().structures, [placed]);
  assert.deepEqual(setup(writeProject(state.project)).sheet().structures, [placed]);
  ed.travel(true);
  assert.deepEqual(ed.sheet(), before);
});

test('通用木桥和石拱桥自动桥宽优先两格，窄岸可收为一格，固定款式和手选宽度不缩放', () => {
  const ed = setup(),
    { state, $ } = ed;
  for (let x = 387; x < 393; x++) for (let z = 248; z < 253; z++) ed.sheet().ground[idx(x, z)] = 3;
  ed.construction.chooseMode('items');
  for (const control of ['woodBridge', 'stoneBridge']) {
    $(control).onclick();
    pointer(ed, 'move', 386.5, 250);
    assert.equal(state.placement.problem, '');
    assert.equal(state.placement.item.w, 1);
    assert.equal(state.placement.item.d, 6);
    assert.equal($('structureWidth').value, 'auto');
    pointer(ed, 'move', 389, 250);
    assert.equal(state.placement.item.w, 2);
    $('structureWidth').value = '2';
    $('structureWidth').onchange();
    pointer(ed, 'move', 386.5, 250);
    assert.ok(state.placement.problem);
    assert.equal(state.placement.item.w, 2);
    $('structureWidth').value = 'auto';
    $('structureWidth').onchange();
    assert.equal(state.placement.item.w, 1);
    $('teakBridge').onclick();
    assert.equal(state.placement.item.w, 2);
    assert.ok(state.placement.problem);
    $('logBridge').onclick();
    assert.equal(state.placement.item.w, 1);
    assert.equal(state.placement.problem, '');
    ed.placement.cancel();
  }
});

test('自动桥长支持拖动、再摆一件和原位转向，手选总长可锁定并切回自动', () => {
  const ed = setup(),
    { state, $ } = ed;
  for (let x = 384; x < 397; x++)
    for (let z = 248; z < (x < 390 ? 251 : 253); z++) ed.sheet().ground[idx(x, z)] = 3;
  ed.construction.chooseMode('items');
  $('logBridge').onclick();
  drawStroke(ed, [[387, 249]]);
  const original = ed.snapshot();
  const first = original.structures[0];
  assert.equal(first.d, 4);
  pointer(ed, 'down', 387, 248.2);
  pointer(ed, 'move', 392, 248.2);
  const second = { ...first, x: 392, d: 6 };
  assert.deepEqual(state.placement.item, second);
  assert.deepEqual(ed.sheet(), original);
  pointer(ed, 'up', 392, 248.2);
  assert.deepEqual(ed.sheet().structures, [second]);
  ed.placement.copy(second);
  pointer(ed, 'move', 387, 249.5);
  assert.deepEqual(state.placement.item, first);
  $('structureLength').value = '6';
  $('structureLength').onchange();
  assert.ok(state.placement.problem);
  assert.equal(state.placement.item.d, 6);
  $('structureLength').value = 'auto';
  $('structureLength').onchange();
  assert.deepEqual(state.placement.item, first);
  assert.equal(state.placement.problem, '');
  ed.placement.rotate();
  assert.ok(state.placement.problem);
  ed.placement.rotate();
  assert.deepEqual(state.placement.item, { ...first, turn: 2 });
  pointer(ed, 'move', 392, 249);
  assert.equal(state.placement.item.d, 6);
  assert.match(state.placement.problem, /重叠/);
  ed.placement.cancel();
  ed.travel(true);
  assert.deepEqual(ed.sheet(), original);
});

test('自动桥长不在点选时改动失去支撑的旧桥，拖动后才按新岸线适配', () => {
  const ed = setup(),
    { state } = ed;
  const bridge = { kind: 'bridge', style: 'log', x: 390, z: 247, w: 1, d: 6, turn: 0 };
  for (let x = 388; x <= 395; x++)
    for (let z = 248; z <= 250; z++) ed.sheet().ground[idx(x, z)] = 3;
  ed.sheet().structures.push(bridge);
  const before = ed.snapshot();
  ed.construction.chooseMode('items');
  drawStroke(ed, [[390, 249.5]]);
  assert.deepEqual(ed.sheet().structures, [bridge]);
  assert.deepEqual(state.placement.item, bridge);
  assert.ok(state.placement.problem);
  assert.equal(state.board.stack.steps.length, 0);
  ed.placement.cancel();
  drawStroke(ed, [
    [390, 249.5],
    [392, 249.5],
  ]);
  assert.deepEqual(ed.sheet().structures, [{ ...bridge, x: 392, z: 248, d: 4 }]);
  ed.travel(true);
  assert.deepEqual(ed.sheet(), before);
  // A previously short bridge may need only its far end to move.
  const short = { ...bridge, z: 248, d: 4 };
  ed.sheet().structures[0] = short;
  for (let x = 388; x <= 395; x++)
    for (let z = 251; z <= 252; z++) ed.sheet().ground[idx(x, z)] = 3;
  drawStroke(ed, [
    [390, 249],
    [390, 251],
  ]);
  assert.deepEqual(ed.sheet().structures, [{ ...short, d: 6 }]);
  ed.travel(true);
  assert.deepEqual(ed.sheet().structures, [short]);
});

test('自动桥长只读当前蓝图可见的原水面，关闭原地形时取消匹配，再开启时恢复', () => {
  const ed = setup(),
    { state, $ } = ed;
  for (let x = 387; x < 395; x++)
    for (let z = 247; z <= 253; z++)
      ed.shapes.set([3, z === 247 || z === 253 ? 0 : 3, 1], 3 * idx(x, z));
  const before = ed.snapshot();
  ed.construction.chooseMode('items');
  $('teakBridge').onclick();
  pointer(ed, 'move', 390, 250);
  assert.ok(state.placement.problem);
  for (const ref of [true, false, true]) {
    $('original').checked = ref;
    $('original').onchange();
    assert.equal(state.placement.item.d, ref ? 6 : 4);
    assert.equal(!!state.placement.problem, !ref);
    assert.deepEqual(ed.sheet(), before);
  }
  ed.placement.finish();
  assert.equal(ed.sheet().structures[0].d, 6);
});

test('3D 正交和透视下，自动桥长按东西两岸放置，水面与干沟共用半格桥头', () => {
  for (const perspective of [false, true]) {
    const ed = setup(),
      { state, $ } = ed;
    for (let z = 246; z <= 254; z++) {
      for (const x of [387, 393]) ed.sheet().h[idx(x, z)] = 1;
      if (perspective) for (let x = 388; x < 393; x++) ed.sheet().ground[idx(x, z)] = 3;
    }
    const before = ed.snapshot();
    const preview = ed.openPreview();
    preview.frame([385, 396, 246, 254]);
    if (perspective) preview.toggleProjection();
    ed.construction.chooseMode('items');
    $('teakBridge').onclick();
    ed.placement.rotate();
    const { project } = projection({
      cam: preview.camera(),
      W: 1000,
      H: 800,
      gain: 2,
      perspective,
    });
    const [clientX, clientY] = project(389.5, 250, perspective ? -riverDepth : 0);
    const event = { pointerId: 1, button: 0, clientX, clientY };
    const scene = $('scene');
    scene.onpointermove(event);
    const bridge = { kind: 'bridge', style: 'teak', turn: 1, x: 387, z: 249.5, w: 2, d: 6 };
    assert.deepEqual(state.placement.item, bridge);
    assert.equal(state.placement.problem, '');
    assert.deepEqual(ed.sheet(), before);
    scene.onpointerdown(event);
    scene.onpointerup(event);
    assert.deepEqual(ed.sheet().structures, [bridge]);
    ed.travel(true);
    assert.deepEqual(ed.sheet(), before);
  }
});

test('木桥独立放置、改跨度、拿起、转向、换宽、撤销和收回不损坏河水或同序号家具', () => {
  const ed = setup(),
    { state } = ed;
  const page = ed.sheet();
  page.items.push({ id: 'chair', x: 399, z: 248, w: 1, d: 1, turn: 0 });
  for (let x = 389; x <= 396; x++) for (let z = 248; z <= 250; z++) page.ground[idx(x, z)] = 3;
  const before = ed.snapshot();
  ed.construction.chooseMode('items');
  ed.$('woodBridge').onclick();
  ed.$('structureWidth').value = '1';
  ed.$('structureWidth').onchange();
  ed.$('structureLength').value = '6';
  ed.$('structureLength').onchange();
  pointer(ed, 'move', 390, 249.5);
  assert.match(state.placement.problem, /桥/);
  assert.deepEqual(ed.sheet(), before);
  ed.$('structureLength').value = '4';
  ed.$('structureLength').onchange();
  assert.equal(state.placement.problem, '');
  drawStroke(ed, [[390, 249.5]]);
  const s = { kind: 'bridge', style: 'wood', turn: 0, w: 1, d: 4, x: 390, z: 248 };
  assert.deepEqual(ed.sheet().structures, [s]);
  assert.equal(ed.state.board.stack.steps.at(-1).kind, 'structure');
  drawStroke(ed, [
    [390, 249.5],
    [393, 249.5],
  ]);
  assert.deepEqual(ed.sheet().structures, [{ ...s, x: 393 }]);
  assert.deepEqual(ed.sheet().items, before.items);
  drawStroke(ed, [[393, 249.5]]);
  ed.placement.rotate();
  assert.match(state.placement.problem, /桥/);
  ed.placement.finish();
  assert.equal(ed.sheet().structures[0].turn, 0);
  ed.placement.cancel();
  drawStroke(ed, [[393, 249.5]]);
  ed.$('structureWidth').value = '2';
  ed.$('structureWidth').onchange();
  ed.placement.finish();
  assert.equal(ed.sheet().structures[0].w, 2);
  ed.travel(true);
  assert.equal(ed.sheet().structures[0].w, 1);
  drawStroke(ed, [[393, 249.5]]);
  ed.placement.finish(true);
  assert.deepEqual(ed.sheet(), before);
  ed.travel(true);
  assert.equal(ed.sheet().structures[0].x, 393);
});

test('干沟可以直接架桥，桥下回填到岸高时悬停预警，整笔回滚且不影响撤销', () => {
  const ed = setup();
  ed.construction.chooseMode('mountain');
  for (const z of [247, 251])
    drawStroke(ed, [
      [389, z],
      [392, z],
    ]);
  const before = ed.snapshot();
  ed.construction.chooseMode('items');
  ed.$('logBridge').onclick();
  pointer(ed, 'move', 390, 249.5);
  assert.equal(ed.state.placement.problem, '');
  assert.deepEqual(ed.sheet(), before);
  const guide = ed.$('structureGuide').textContent;
  assert.match(guide, /净跨 3 格/);
  assert.match(guide, /各搭岸半格/);
  assert.match(guide, /水面或干沟/);
  ed.$('teakBridge').onclick();
  assert.equal(ed.state.placement.item.w, 2);
  assert.equal(ed.$('structureWidth').disabled, true);
  assert.match(ed.$('structureGuide').textContent, /桥面中段抬高半格/);
  assert.equal(ed.state.placement.problem, '');
  assert.deepEqual(ed.sheet(), before);
  ed.$('logBridge').onclick();
  assert.equal(ed.state.placement.item.w, 1);
  assert.equal(ed.$('structureWidth').disabled, true);
  drawStroke(ed, [[390, 249.5]]);
  assert.equal(ed.sheet().structures[0].style, 'log');
  assert.deepEqual(ed.sheet().h, before.h);
  assert.deepEqual(ed.sheet().ground, before.ground);
  const placed = ed.snapshot(),
    count = ed.state.history.past.length;
  ed.construction.chooseMode('mountain');
  assert.equal(ed.problem(388, 249), '');
  assert.match(ed.problem(390, 249), /桥下干地/);
  drawStroke(ed, [
    [388, 249],
    [391, 249],
  ]);
  assert.match(ed.$('msg').textContent, /桥下干地/);
  assert.deepEqual(ed.sheet(), placed);
  assert.equal(ed.state.history.past.length, count);
  ed.travel(true);
  assert.deepEqual(ed.sheet(), before);
  ed.travel(false);
  assert.deepEqual(ed.sheet(), placed);
});

test('已知桥梁型号与通用木桥可在原位互换，预览不改负荷，确认和撤销保留两岸落点', () => {
  const ed = setup(),
    id = 'game:9:140013';
  for (let x = 389; x <= 396; x++)
    for (let z = 248; z <= 250; z++) ed.sheet().ground[idx(x, z)] = 3;
  ed.construction.chooseMode('items');
  ed.placement.choose(id);
  assert.equal(ed.state.placement.item.kind, 'bridge');
  assert.equal(ed.state.placement.item.id, id);
  ed.$('structureLength').value = '4';
  ed.$('structureLength').onchange();
  drawStroke(ed, [[390, 249.5]]);
  const named = { kind: 'bridge', style: 'wood', turn: 0, x: 390, z: 248, w: 1, d: 4, id };
  const total = () => [...ed.loads.current().values()].reduce((n, a) => n + a.value, 0);
  assert.deepEqual(ed.sheet().structures, [named]);
  assert.equal(total(), 100);
  drawStroke(ed, [[390, 249.5]]);
  ed.$('structureModel').value = '';
  ed.$('structureModel').onchange();
  assert.equal(Object.hasOwn(ed.state.placement.item, 'id'), false);
  assert.equal(total(), 100);
  ed.placement.finish();
  assert.equal(total(), 0);
  assert.deepEqual({ ...ed.sheet().structures[0], id }, named);
  ed.travel(true);
  assert.equal(total(), 100);
  assert.deepEqual(ed.sheet().structures, [named]);
});

test('木坡道只朝高的一面放置，反向预览失败不会改动蓝图', () => {
  const ed = setup();
  for (let x = 390; x <= 395; x++) for (let z = 251; z <= 255; z++) ed.sheet().h[idx(x, z)] = 1;
  ed.construction.chooseMode('items');
  ed.$('woodRamp').onclick();
  assert(ed.$('structureSpan').hidden);
  pointer(ed, 'move', 391.5, 250.5);
  assert.equal(ed.state.placement.problem, '');
  ed.placement.rotate();
  ed.placement.rotate();
  ed.placement.finish();
  assert.match(ed.state.placement.problem, /坡脚/);
  assert.equal(ed.sheet().structures.length, 0);
  ed.placement.rotate();
  ed.placement.rotate();
  ed.placement.finish();
  assert.deepEqual(ed.sheet().structures, [
    { x: 391, z: 249, w: 2, d: 3, turn: 0, kind: 'ramp', style: 'wood' },
  ]);
  ed.travel(true);
  assert.equal(ed.sheet().structures.length, 0);
});

test('旧标记在确认前保留。转换仅清除覆盖的标记，支持撤销并保留水、印花和未选分支', () => {
  const ed = setup(),
    plan = ed.sheet();
  for (let x = 389; x <= 392; x++) for (let z = 247; z <= 248; z++) plan.ground[idx(x, z)] = 3;
  for (let x = 389; x <= 391; x++) plan.under[idx(x, 248)] = 10;
  plan.stamp[idx(390, 248)] = 1;
  plan.ground[idx(390, 249)] = 10;
  const initial = ed.snapshot(),
    p = { x: 390, z: 248 };
  ed.construction.chooseMode('items');
  ed.placement.convert('bridge', p);
  assert.equal(ed.state.placement.problem, '');
  assert.equal(ed.state.placement.item.d, 5);
  assert.deepEqual(ed.sheet(), initial);
  ed.placement.cancel();
  assert.deepEqual(ed.sheet(), initial);
  ed.placement.convert('bridge', p);
  ed.placement.finish();
  assert.deepEqual(ed.sheet().structures, [
    { kind: 'bridge', style: 'wood', turn: 1, w: 1, d: 5, x: 388, z: 248 },
  ]);
  assert.equal(ed.sheet().ground[idx(390, 249)], 10);
  assert.equal(ed.sheet().under[idx(390, 248)], 0);
  assert.equal(ed.sheet().stamp[idx(390, 248)], 1);
  assert.deepEqual(ed.sheet().ground, initial.ground);
  ed.travel(true);
  assert.deepEqual(ed.sheet(), initial);
  ed.placement.convert('ramp', p);
  ed.placement.finish();
  assert(ed.state.placement.problem);
  assert.deepEqual(ed.sheet(), initial);
});

test('旧坡道逐格匹配高差，锁定标记不能转成模型', () => {
  const ed = setup(),
    plan = ed.sheet();
  for (let x = 390; x <= 392; x++) for (let z = 252; z <= 255; z++) plan.h[idx(x, z)] = 1;
  const before = ed.snapshot();
  for (let z = 250; z <= 251; z++) plan.ground[idx(390, z)] = 10;
  ed.commit(before, 'zone', '标记坡道');
  ed.construction.chooseMode('items');
  const p = { x: 390, z: 250 };
  ed.placement.convert('ramp', p);
  assert.equal(ed.state.placement.problem, '');
  assert.equal(ed.state.placement.item.turn, 0);
  ed.placement.cancel();
  const board = ed.state.board;
  board.stack = addLayer(toggleLock(board.stack, board.stack.active), '新层');
  ed.placement.convert('ramp', p);
  assert.match(ed.state.placement.problem, /锁定/);
  ed.placement.finish();
  assert.equal(ed.sheet().structures.length, 0);
  assert.equal(ed.sheet().ground[idx(390, 250)], 10);
});

test('从右键菜单拿起奇数长偶数宽木桥，四次旋转和来回改尺寸后中心不漂移', () => {
  const ed = setup(),
    plan = ed.sheet();
  const bridge = { kind: 'bridge', style: 'wood', x: 390, z: 248, w: 2, d: 5, turn: 0 };
  for (let x = 390; x <= 392; x++) for (let z = 248; z < 252; z++) plan.ground[idx(x, z)] = 3;
  plan.structures.push(bridge);
  ed.construction.chooseMode('items');
  ed.placement.pick(0, { x: 390.5, z: 250 }, true, true);
  for (let i = 0; i < 4; i++) ed.placement.rotate();
  assert.deepEqual(ed.state.placement.item, bridge);
  for (const length of [4, 3, 6, 5]) {
    ed.$('structureLength').value = length;
    ed.$('structureLength').onchange();
  }
  assert.deepEqual(ed.state.placement.item, bridge);
  ed.placement.finish();
  assert.equal(ed.state.board.stack.steps.length, 0);
});

test('桥梁只换外观也会提交一步，落点、型号与区域负荷不动，取消或撤销能恢复', () => {
  const ed = setup();
  for (let x = 389; x <= 396; x++)
    for (let z = 248; z <= 250; z++) ed.sheet().ground[idx(x, z)] = 3;
  ed.construction.chooseMode('items');
  ed.placement.choose('game:9:140013');
  ed.$('structureLength').value = '4';
  ed.$('structureLength').onchange();
  drawStroke(ed, [[390, 249.5]]);
  const first = structuredClone(ed.sheet().structures[0]);
  const total = () => [...ed.loads.current().values()].reduce((n, a) => n + a.value, 0);
  const steps = () => ed.state.board.stack.steps.length;
  const count = steps();
  const edit = () => {
    drawStroke(ed, [[390, 249.5]]);
    const menu = ed.$('structureStyle');
    assert.equal(menu.value, 'wood');
    menu.value = 'stone';
    menu.onchange();
  };
  edit();
  assert.deepEqual(ed.sheet().structures, [first]);
  assert.equal(ed.state.placement.item.style, 'stone');
  ed.placement.cancel();
  assert.equal(steps(), count);
  edit();
  ed.placement.finish();
  assert.deepEqual(ed.sheet().structures, [{ ...first, style: 'stone' }]);
  assert.equal(steps(), count + 1);
  assert.match(ed.state.board.stack.steps.at(-1).title, /石拱桥/);
  assert.equal(total(), 100);
  ed.travel(true);
  assert.deepEqual(ed.sheet().structures, [first]);
  ed.travel(false);
  assert.equal(ed.sheet().structures[0].style, 'stone');
  assert.equal(total(), 100);
});
test('新桥坡款式可直接放置、重新选款并保留旧标记转换范围', () => {
  const ed = setup();
  for (let x = 390; x <= 395; x++) for (let z = 251; z <= 255; z++) ed.sheet().h[idx(x, z)] = 1;
  ed.construction.chooseMode('items');
  const before = ed.snapshot();
  ed.sheet().ground[idx(391, 250)] = 10;
  ed.commit(before, 'zone', '旧标记');
  ed.placement.convert('ramp', { x: 391, z: 250 });
  const anchor = structuredClone(ed.state.placement.item);
  ed.$('stoneSteps').onclick();
  assert.deepEqual(ed.state.placement.item, { ...anchor, style: 'stone' });
  assert.equal(ed.$('itemLabel').textContent, '石阶');
  ed.placement.finish();
  assert.equal(ed.sheet().structures[0].style, 'stone');
  assert.equal(ed.sheet().ground[idx(391, 250)], 0);
  ed.travel(true);
  assert.equal(ed.sheet().ground[idx(391, 250)], 10);
  ed.$('grassRamp').onclick();
  pointer(ed, 'move', 391.5, 250.5);
  assert.equal(ed.state.placement.problem, '');
  assert.equal(ed.$('itemLabel').textContent, '自然草坡');
  ed.placement.finish();
  assert.equal(ed.sheet().structures[0].style, 'grass');
  ed.$('stoneBridge').onclick();
  assert.equal(ed.$('itemLabel').textContent, '石拱桥');
  assert.equal(ed.state.placement.item.kind, 'bridge');
});

test('摆放实测三种坡道时自动对齐广场草皮，可在原位换款、撤销和收回，板桥限宽一格和长四至七格', () => {
  const ed = setup();
  ed.construction.chooseMode('items');
  for (const [name, x, style, w] of [
    ['fluoriteSteps', 419.5, 'fluorite', 2],
    ['logRamp', 422, 'log', 1],
    ['grassRamp', 425.5, 'grass', 2],
  ]) {
    ed.$(name).onclick();
    assert.equal(ed.$('structureWidth').disabled, true);
    pointer(ed, 'move', x, 204.5);
    assert.equal(ed.state.placement.problem, '');
    assert.match(ed.$('structureGuide').textContent, /广场.*2\.5 格.*半格/);
    assert.match(ed.$('structureWidth').title, new RegExp('固定宽度 ' + w + ' 格'));
    const s = structuredClone(ed.state.placement.item);
    assert.deepEqual(s, { x: x - (w - 1) / 2, z: 203, turn: 0, kind: 'ramp', style, w, d: 3 });
    ed.placement.finish();
    assert.deepEqual(ed.sheet().structures.at(-1), s);
  }
  ed.placement.pick(1, { x: 422, z: 204 }, true, true);
  ed.$('structureStyle').value = 'stone';
  ed.$('structureStyle').onchange();
  assert.equal(ed.state.placement.item.z, 203);
  assert.equal(ed.$('structureWidth').disabled, false);
  ed.placement.finish();
  assert.equal(ed.sheet().structures[1].style, 'stone');
  ed.travel(true);
  ed.placement.pick(1, { x: 422, z: 204 }, true, true);
  ed.placement.finish(true);
  assert.equal(ed.sheet().structures.length, 2);
  ed.travel(true);
  assert.equal(ed.sheet().structures[1].style, 'log');
  ed.$('logBridge').onclick();
  const bridge = ed.state.placement.item;
  assert.equal(bridge.w, 1);
  assert.equal(bridge.d, 4);
  for (const [input, d] of [
    [9, 7],
    [6, 6],
    [2, 4],
  ]) {
    ed.$('structureLength').value = String(input);
    ed.$('structureLength').onchange();
    assert.equal(bridge.d, d);
  }
});

test('同一保护格内区分广场铺面和半格草皮，地形格、地板格和原地形开关均不改变边线', () => {
  const ed = setup();
  for (const mode of ['items', 'mountain'])
    for (const ref of [true, false]) {
      ed.construction.chooseMode(mode);
      ed.$('original').checked = ref;
      for (const [world, rim] of [
        [[422.8, 205.25], true],
        [[422.8, 205.51], false],
        [[414.1, 212.6], true],
        [[414.51, 212.6], false],
        [[434.8, 210.3], true],
        [[434.49, 210.3], false],
      ]) {
        const sample = ed.surfaceAt({ world });
        assert.equal(sample.lock, 1);
        assert.equal(sample.plazaRim, rim);
      }
      assert.equal(ed.surfaceAt({ world: [419, 204.99] }).plazaRim, false);
      for (const [world, rim, wing] of [
        [[414.1, 228.1], true, false],
        [[415.1, 228.1], false, true],
        [[433.5, 228.1], false, true],
        [[424, 225.49], false, false],
        [[424, 225.51], false, false],
        [[424, 232.75], true, false],
      ]) {
        const sample = ed.surfaceAt({ world });
        assert.equal(sample.lock, 2);
        assert.equal(sample.plazaRim, rim);
        assert.equal(sample.civicWing, wing);
      }
    }
});
