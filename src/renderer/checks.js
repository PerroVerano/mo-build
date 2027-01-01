import { describe, inspectPlan, location, withTargets, gameLevel } from '../core/rules.js';
import { reviewSites } from '../core/review.js';
import { FLOOR_OFFSET } from '../core/grid.js';
import { startStroke, trimDirection } from './stroke.js';
import { polygon } from './overlay.js';
import { circlePen, circleTool, usesCircle } from './circle/tool.js';

const categories = {
  conflict: '冲突',
  crossing: '桥和坡道',
  underlay: '水下铺装',
  reference: '疑似水域',
  load: '区域负荷',
};
const category = (issue) => (issue.review || issue.code === 'load' ? issue.code : 'conflict');

// Counts refer to locations, never to load units or individual bridge pieces.
function groupSites(places, getCode = category) {
  const groups = new Map();
  places.forEach((issue, index) => {
    const code = getCode(issue);
    if (!groups.has(code)) groups.set(code, { code, index, count: 0 });
    groups.get(code).count++;
  });
  return [...groups.values()];
}
export function reviewSummary(sites) {
  const groups = groupSites(sites, (site) => site.code);
  const labels =
    groups.length > 1 ? { ...categories, crossing: '桥/坡道', load: '负荷' } : categories;
  return groups.map(({ code, count }) => labels[code] + ' ' + count + ' 处').join('　');
}

const inspectionShift = ({ code, review }) =>
  review || code === 'floor' || code === 'item' || code === 'load' ? FLOOR_OFFSET : 0;

// Draw at the actual floor or terrain address, independent of the active grid.
export function drawInspection(c, issue, project, guideOnly = false) {
  if (!issue || (guideOnly && !issue.targets)) return;
  c.save();
  function square(cell, isTarget) {
    const shift = inspectionShift(cell);
    const x = cell.x + shift,
      z = cell.z - shift;
    c.beginPath();
    polygon(
      c,
      [
        [x, z],
        [x + 1, z],
        [x + 1, z + 1],
        [x, z + 1],
      ].map(([a, b]) => project(a, b, cell, shift)),
    );
    c.fillStyle = isTarget ? '#ffac2260' : '#ff723140';
    c.fill();
    c.lineJoin = 'round';
    c.lineWidth = isTarget ? 2.5 : 5;
    c.strokeStyle = '#62341f';
    c.stroke();
    c.lineWidth = isTarget ? 1.25 : 2.5;
    c.strokeStyle = '#ffce80';
    c.stroke();
  }
  for (const target of issue.targets || []) square(target, true);
  if (!guideOnly) square(issue, false);
  c.restore();
}

// A result belongs to a committed sheet, reference setting and lot revision.
// Pointer moves and camera redraws alone must not rescan the whole island.
export function attachChecks(editor) {
  const { state, $, map, island, document } = editor;
  let lastPage,
    revision,
    reference,
    current = [],
    places = [],
    cursor = 0;
  let previewKey, result, guide;
  function issues() {
    const page = map.sheet(),
      ref = $('original').checked;
    if (lastPage === page && revision === state.revision && reference === ref) return current;
    const activeGroup = lastPage === page && reference === ref && state.inspection?.group;
    const notify = lastPage !== page || reference !== ref || current.length === 0;
    lastPage = page;
    revision = state.revision;
    reference = ref;
    previewKey = null;
    const loads = editor.loads.current();
    current = inspectPlan(island, page, ref, { loads });
    // Keep all missing neighbours for validation, but visit a high point once.
    const seen = new Set();
    places = current.filter((issue) => {
      const key = issue.group || issue.code + '/' + location(issue);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const continuing = activeGroup ? places.findIndex((issue) => issue.group === activeGroup) : -1;
    cursor = Math.max(0, continuing);
    state.inspection = continuing < 0 ? null : withTargets(places[cursor], current);
    state.forecastIssue = null;
    const conflicts = places.length,
      review = reviewSites(page, island.shapes, ref, loads);
    places.push(...review.map((site) => ({ ...site, review: true })));
    const groups = groupSites(places);
    const details = reviewSummary(review);
    const summary = $('checkCount');
    summary.textContent = conflicts
      ? conflicts + ' 处冲突' + (review.length ? '　' + review.length + ' 处提醒' : '')
      : groups.length > 2
        ? '游戏内确认 ' + review.length + ' 处'
        : details || '未发现冲突';
    summary.title = review.length ? '需要进游戏确认，不影响编辑' : '';
    $('checks').classList.toggle('warning', !!conflicts);
    $('checks').classList.toggle('review-sites', !!review.length);
    $('issuePanel').hidden = !places.length;
    $('checkInfo').hidden = !!places.length;
    const nav = $('issueGroups');
    nav.replaceChildren();
    nav.hidden = groups.length < 2;
    for (const { code, index, count } of nav.hidden ? [] : groups) {
      const button = document.createElement('button');
      button.textContent = categories[code] + ' ' + count;
      button.title = '查看' + categories[code] + '的第一个位置';
      button.value = code;
      button.onclick = () => locate(index);
      nav.append(button);
    }
    if (conflicts && notify) $('checks').open = true;
    if (places.length) showIssue();
    return current;
  }
  function showIssue() {
    const issue = places[cursor];
    for (const b of $('issueGroups').children)
      b.setAttribute('aria-pressed', String(b.value === category(issue)));
    $('issueKind').textContent =
      (issue.review ? '在游戏里确认' : '施工冲突') + '　' + location(issue);
    $('issueText').textContent = issue.message + (issue.strip ? '\n整排范围　' + issue.strip : '');
    $('issuePanel').classList.toggle('advisory', !!issue.review);
    $('issueIndex').textContent = cursor + 1 + ' / ' + places.length;
    $('nextIssue').disabled = places.length < 2;
    $('suggestHeight').hidden = !issue.target;
    if (issue.target)
      $('suggestHeight').textContent = '选用第 ' + gameLevel(issue.target.height) + ' 层画笔';
  }
  function locate(index = cursor) {
    if (state.drag || state.review || state.selecting || state.preview?.busy() || !places.length)
      return;
    cursor = index % places.length;
    showIssue();
    const issue = places[cursor];
    state.inspection = withTargets(issue, current);
    if (issue.code === 'load') {
      editor.loads.toggle(true);
      editor.loads.locateIssue(issue);
      return;
    }
    const offset = inspectionShift(issue);
    const x = issue.x + offset,
      z = issue.z - offset;
    const r = 6;
    const box = [x - r, x + r, z - r, z + r];
    if (state.in3D) state.preview.frame(box);
    else editor.frame(box);
    $('drawer').classList.remove('open');
    if (!$('drawer').offsetWidth) editor.flash(describe(issue));
  }
  $('locateIssue').onclick = () => locate();
  $('nextIssue').onclick = () => locate(cursor + 1);
  $('suggestHeight').onclick = () => {
    const issue = places[cursor];
    if (!issue?.target || state.drag || state.review || state.selecting || state.preview?.busy())
      return;
    editor.construction.chooseMode('mountain');
    state.tool = 0;
    state.absolute = true;
    state.colors[1] = issue.target.height;
    if (state.in3D) state.preview.paintControls.setPen(0);
    $('brush').value = $('size3').value = 1;
    $('brush').dispatchEvent?.(new Event('input'));
    editor.tools();
    locate();
  };
  $('checks').ontoggle = () => {
    if (!$('checks').open) {
      state.inspection = null;
      editor.refresh();
      if (state.in3D) state.preview.redraw();
    }
  };

  // Reuse the actual stroke calculation on a private preview to keep the
  // hover colour and message in sync with the operation on pointer release.
  function forecast(x, z, eraser, world) {
    if (state.review || state.selecting || state.mode === 'items' || state.action === 'move')
      return '';
    if (!state.in3D && ![0, 1, 2, 7, circleTool].includes(state.tool)) return '';
    const pending = state.in3D ? state.preview?.stroke() : state.drag?.stroke;
    if (pending) return pending.conflict ? describe(pending.conflict) : pending.locked || '';
    if (state.drag || (state.in3D && state.orbit)) return '';
    issues();
    const rectangle = state.in3D ? state.preview?.rectangle() : state.tool === 1;
    const width = rectangle ? 1 : +$(state.in3D ? 'size3' : 'brush').value;
    const circle = usesCircle(state) && state.circle;
    const point = { x, z, world };
    const key = [
      trimDirection(state, point),
      x,
      z,
      state.mode,
      state.action,
      eraser,
      width,
      circle?.diameter,
      circle?.width,
      circle?.connectivity,
      state.absolute,
      state.colors[1],
      state.colors[0],
      state.surface,
      state.pattern,
      state.paving,
      state.range,
      $('limit').checked,
    ].join('/');
    if (previewKey === key) {
      state.forecastIssue = guide;
      return result;
    }
    const draft = startStroke(
      editor,
      point,
      circle ? circlePen : eraser ? 3 : 0,
      width,
      undefined,
      true,
    );
    draft.extend(point);
    state.forecastIssue = guide = draft.conflict;
    result = draft.conflict
      ? describe(draft.conflict)
      : draft.touched.size
        ? ''
        : draft.obstructed
          ? '先移开或收回这里的物品'
          : draft.problem || '';
    previewKey = key;
    return result;
  }
  return { issues, forecast };
}
