import { creditTitle } from '../credits.js';
import { habitats, summary } from '../../core/habitats/catalog.js';
import { entries } from '../../core/habitats/check.js';
import { habitatSites } from './habitat-sites.js';
import { assertEditable, lockAt, lastInstanceId } from '../../core/layers.js';
import { lastGroupId } from '../../core/item-groups.js';
import { reviewSummary } from '../checks.js';
import { reviewSites } from '../../core/review.js';
import { boxOf, contains, placePart, transformPart } from '../../core/components.js';
import { partThumbnail } from './visual.js';

function centered({ x, z }, { w, d }) {
  return { x: x - Math.floor((w - 1) / 2), z: z + Math.floor((d - 1) / 2) };
}

export function attachPartPlacement(editor) {
  const { $, state, projects, island, map, document, window, flash } = editor;
  const { body } = document;
  const allowed = (x, z) => map.inside(x, z, $('limit').checked ? state.range : 3);
  const coordinates = [$('partX'), $('partZ')];
  const preview = $('partPreview');
  const focus = (box) => {
    if (!box) return;
    if (state.in3D) state.preview.frame(boxOf(box));
    else editor.frame(boxOf(box));
  };
  let pending;
  function refresh() {
    editor.refresh();
    if (state.in3D && !pending)
      pending = window.requestAnimationFrame(() => {
        pending = 0;
        if (state.draft && state.in3D) state.preview.syncPart();
      });
  }

  function tryPosition(d) {
    d.result = null;
    d.error = '';
    try {
      d.result = placePart(
        island,
        state.board.plan,
        d.part,
        { ...d, allowed },
        $('original').checked,
      );
      assertEditable(state.board.stack, state.board.plan, d.result.plan);
    } catch (err) {
      d.result = null;
      d.error = err.message;
    }
    return !!d.result;
  }
  function update(checked = false) {
    const d = state.draft;
    if (!d) return;
    // A rejected click reports the same reason in the canvas as the inspector.
    // Once the site changes that old message must not contradict the new preview.
    if (d.error && $('msg').textContent === d.error) $('msg').hidden = true;
    if (!checked) tryPosition(d);
    $('partX').value = d.x;
    $('partZ').value = d.z;
    $('partSize').textContent =
      '地形 ' + d.w + ' × ' + d.d + '　地板 ' + (d.w - 1) + ' × ' + (d.d - 1);
    $('partAngle').textContent = (((d.part.turn || 0) + d.turn) % 4) * 90 + '°';
    $('partLevel').textContent =
      d.offset === 0 ? '不变' : (d.offset > 0 ? '+' : '') + d.offset + ' 层';
    $('raisePart').disabled = d.offset >= 7;
    $('lowerPart').disabled = d.offset <= -7;
    $('partStatus').classList.toggle('invalid', !d.result);
    $('partStatus').classList.toggle('covering', !!d.result?.covering);
    $('partReview').hidden = true;
    if (d.error) $('partStatus').textContent = d.error;
    else {
      const sites = reviewSites(d.result.plan, island.shapes, $('original').checked);
      const message = d.result.covering
        ? '将覆盖已有规划，移走后恢复'
        : d.move
          ? '可移动到这里'
          : '可以放置';
      $('partStatus').textContent = message;
      if (sites.length) {
        $('partReview').hidden = false;
        $('partReview').textContent = '全岛提醒　' + reviewSummary(sites);
        $('partReview').title = '放置后可在「施工检查」中定位，再到游戏里确认。';
      }
    }
    $('confirmPart').disabled = !d.result;
    const design = habitats.get(d.part.habitat);
    $('habitatPreview').hidden = !design;
    if (design) {
      $('habitatInfo').textContent = summary(design);
      $('habitatSite').textContent =
        design.site === '临水'
          ? '放置时补齐' +
            ['南', '西', '北', '东'][((d.part.turn || 0) + d.turn) % 4] +
            '侧一排规划水域'
          : d.previousRange !== undefined
            ? '本次含沙滩，结束后恢复原范围'
            : design.unlock;
    }
    if (d.lastTurn !== d.turn || d.lastOffset !== d.offset) {
      let example;
      try {
        example = transformPart(d.part, d.turn, d.offset);
      } catch {
        example = transformPart(d.part, d.turn);
      }
      partThumbnail(preview, example);
      d.image.width = Math.max(1, Math.round(400 * Math.min(1, example.w / example.d)));
      d.image.height = Math.max(1, Math.round(400 * Math.min(1, example.d / example.w)));
      partThumbnail(d.image, example, 0);
      d.lastTurn = d.turn;
      d.lastOffset = d.offset;
    }
    refresh();
  }
  function begin(part, instance, target) {
    if (projects.blocked()) return;
    const lock = lockAt(state.board.stack, instance ? 'instances' : null, instance?.id);
    if (lock) return flash(lock);
    editor.placement.reset();
    editor.hideOverlay();
    const resumeEditing = state.in3D && !state.orbit;
    if (state.in3D) state.preview.edit(false);
    const { w, d, name } = part;
    const draft = {
      part,
      name,
      w,
      d,
      turn: 0,
      offset: 0,
      move: instance?.id,
      // A native drop or a drag of an existing instance already chose a position.
      pinned: !!target,
      resumeEditing,
      lastInstanceId: lastInstanceId(state.board.stack),
      groupFloor: lastGroupId(state.board.plan, state.board.stack),
      cover: false,
      existing: editor.checks.issues(),
      image: document.createElement('canvas'),
      layer: state.layer,
      selected: state.selectedPart,
    };
    const center = map.rel(state.cw / 2, state.ch / 2);
    const design = habitats.get(part.habitat);
    if (design?.site === '沙滩' && (state.range === 1 || state.range === 2)) {
      draft.previousRange = state.range;
      state.range = 0;
    }
    const candidates = instance
      ? [instance]
      : target
        ? [centered(target, part)]
        : [
            ...(design
              ? habitatSites(island, state.board.plan, part, center, allowed, $('original').checked)
              : []),
            ...(state.size > state.baseSize * 1.5 ? [centered(center, part)] : []),
            { x: 436, z: 286 },
            { x: 390, z: 285 },
            { x: 360, z: 278 },
            { x: 355, z: 222 },
            { x: 435, z: 225 },
            { x: 390, z: 205 },
            { x: 405, z: 266 },
          ];
    for (const { x, z } of candidates) {
      draft.x = x;
      draft.z = z;
      if (tryPosition(draft)) break;
    }
    if (!draft.result) {
      draft.x = candidates[0].x;
      draft.z = candidates[0].z;
      tryPosition(draft);
    }
    state.layer = 0;
    state.measure = state.hover = state.forecastIssue = state.selectedPart = null;
    state.draft = draft;
    $('partHeading').textContent = draft.move ? '移动组件' : '放置组件';
    $('partName').textContent = name;
    $('partHero').title = creditTitle(name, part);
    $('partCover').checked = false;
    const stats = [
      part.items.length && (part.habitat ? entries(part).length : part.items.length) + ' 件物品',
      part.structures.length && '桥和坡道 ' + part.structures.length + ' 处',
      part.labels.length && part.labels.length + ' 处标注',
    ].filter(Boolean);
    $('partStats').hidden = !stats.length;
    $('partStats').textContent = stats.join('　');
    $('confirmPart').querySelector('span').textContent = draft.move ? '移动' : '放置';
    $('drawer').classList.remove('open');
    $('drawer').scrollTop = 0;
    $('msg').hidden = true;
    body.classList.add('placing');
    editor.resize();
    editor.partUI.render();
    editor.tools();
    update(true);
    // The suggested site is available to keyboard users. Keep the current
    // framing so the pointer can immediately choose a site in either view.
    $('stage').focus({ preventScroll: true });
  }
  function finish(apply) {
    const d = state.draft;
    if (!d || state.drag || state.preview?.busy()) return;
    if (apply && (!d.result || $('confirmPart').disabled)) {
      flash($('partStatus').textContent);
      return;
    }
    state.draft = null;
    if (d.previousRange !== undefined) state.range = d.previousRange;
    state.layer = d.layer;
    state.selectedPart = d.selected;
    body.classList.remove('placing');
    state.hover = null;
    if (apply) {
      const page = state.board.plan;
      const { instance, plan } = d.result;
      state.board.plan = plan;
      if (editor.commit(page, 'part', (d.move ? '移动' : '放置') + d.name)) {
        state.selectedPart = instance.id;
        editor.dockSections.reveal('placed');
        state.history.recent = boxOf(instance);
        flash((d.move ? '已移动' : '已放置') + '「' + d.name + '」');
      }
    }
    $('drawer').scrollTop = 0;
    editor.tools();
    editor.partUI.render();
    if (state.in3D) state.preview.finishPart(d.resumeEditing);
  }
  function setPosition(x, z) {
    const d = state.draft;
    if (!d || !Number.isInteger(x) || !Number.isInteger(z) || (d.x === x && d.z === z)) return;
    d.x = Math.max(321 - d.w, Math.min(515, x));
    d.z = Math.max(131, Math.min(310 + d.d, z));
    update();
  }
  function aim(point) {
    const { x, z } = centered(point, state.draft);
    setPosition(x, z);
  }
  function hover(p) {
    const d = state.draft;
    if (!p || !d || d.pinned || state.space) return;
    // Preserve a keyboard nudge while the pointer stays over the same cell.
    if (d.point?.x === p.x && d.point.z === p.z) return;
    d.point = p;
    aim(p);
  }
  function grab(p) {
    const d = state.draft;
    const origin = { x: d.x, z: d.z, point: d.point };
    if (!d.pinned) hover(p);
    else if (!contains(d, p.x, p.z)) aim(p);
    return { x: d.x - p.x, z: d.z - p.z, origin };
  }
  function drag(p, offset) {
    if (!state.draft) return;
    state.draft.point = p;
    setPosition(p.x + offset.x, p.z + offset.z);
  }
  function cancelGrab(offset) {
    if (!offset || !state.draft) return;
    const { x, z, point } = offset.origin;
    state.draft.point = point;
    setPosition(x, z);
  }
  function confirm() {
    finish(true);
  }
  function rotate() {
    const d = state.draft;
    if (!d || state.drag) return;
    // Keep the same terrain cell under the pointer for mixed odd/even sizes.
    const delta = Math.floor((d.w - 1) / 2) - Math.floor((d.d - 1) / 2);
    d.turn = (d.turn + 1) % 4;
    d.x += delta;
    d.z += delta;
    [d.w, d.d] = [d.d, d.w];
    update();
  }
  for (const input of coordinates) {
    input.oninput = () => {
      if (
        coordinates.some((field) => !field.validity.valid || !Number.isInteger(field.valueAsNumber))
      ) {
        $('partReview').hidden = true;
        $('partStatus').textContent = '坐标填整数，X 为 321–514，Z 为 132–310';
        $('partStatus').classList.add('invalid');
        $('confirmPart').disabled = true;
      } else input.onchange();
    };
    input.onchange = () => {
      const d = state.draft;
      if (!d) return;
      const [x, z] = coordinates.map((el) => el.valueAsNumber);
      if (!Number.isInteger(x) || !Number.isInteger(z) || (x === d.x && z === d.z)) update(true);
      else {
        d.pinned = true;
        setPosition(x, z);
      }
    };
  }
  $('partCover').onchange = () => {
    state.draft.cover = $('partCover').checked;
    update();
  };
  $('raisePart').onclick = () => {
    state.draft.offset++;
    update();
  };
  $('lowerPart').onclick = () => {
    state.draft.offset--;
    update();
  };
  $('rotatePart').onclick = rotate;
  $('focusPart').onclick = () => focus(state.draft);
  $('confirmPart').onclick = confirm;
  $('cancelPart').onclick = () => finish(false);
  function keydown(e) {
    const d = state.draft;
    if (!d || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key === 'Escape') {
      if (state.drag) state.drag = null;
      finish(false);
      return true;
    }
    const key = e.key.toLowerCase();
    if (key === 'enter' || key === 'f') {
      if (coordinates.includes(e.target)) {
        if (key === 'f') return false;
        e.target.blur();
        return true;
      }
      if (!e.repeat) confirm();
      return true;
    }
    if (coordinates.includes(e.target)) return false;
    if (key === 'e' || key === 'r') {
      if (!e.repeat) rotate();
      return true;
    }
    const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1] }[
      e.key
    ];
    if (dir) {
      const step = e.shiftKey ? 10 : 1;
      setPosition(d.x + dir[0] * step, d.z + dir[1] * step);
      return true;
    }
    return false;
  }
  function siteError(part) {
    const trial = { ...state.draft, part, turn: 0 };
    tryPosition(trial);
    return trial.error;
  }
  function revise(part) {
    const d = state.draft;
    d.part = part;
    d.turn = 0;
    d.lastTurn = undefined;
    update();
  }
  return { begin, aim, hover, grab, drag, cancelGrab, confirm, keydown, focus, siteError, revise };
}
