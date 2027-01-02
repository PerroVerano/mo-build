import { isStructure } from '../core/structures.js';
import {
  areaLoads,
  planObjects,
  areaSize,
  byLoad,
  confirmedLoad,
  loadLimit,
  loadSummary,
  projectLoads,
  regionAt,
  regionContents,
  showLoad,
} from '../core/loads.js';
import {
  cellCenter,
  FLOOR_OFFSET,
  gridShift,
  itemCell,
  positioned,
  shiftedBounds,
} from '../core/grid.js';
import { drawLoadGrid, loadLabel, loadTone } from './load-map.js';

function balance(area) {
  if (!area) return '暂无物品';
  const remaining = loadLimit - area.value;
  if (area.unknown && !area.value) return '负荷待核对';
  if (confirmedLoad(area) > loadLimit) return '超出 ' + showLoad(-remaining);
  if (remaining < 0) return '预计超出 ' + showLoad(-remaining);
  if (showLoad(remaining) === '0') return area.estimated ? '预计达到上限' : '已达上限';
  return (
    (area.unknown ? '最多剩余 ' : area.estimated ? '预计剩余 ' : '剩余 ') + showLoad(remaining)
  );
}

function highest(areas) {
  return areas.reduce((a, b) => (!a || byLoad(a, b) > 0 ? b : a), null);
}

// The active readout should follow a move to its destination, even when
// the source remains busier. Always surface a newly blocked region first.
function priority(area) {
  const was = area.before;
  if (confirmedLoad(area) > loadLimit && (!was || confirmedLoad(area) > confirmedLoad(was)))
    return 2;
  return Number(!was || area.value > was.value || area.unknown > was.unknown);
}

function changedRegions(before, after) {
  const changes = [];
  for (const id of new Set([...after.keys(), ...before.keys()])) {
    const previous = before.get(id);
    const area = after.get(id) ?? { ...previous, value: 0, estimated: 0, count: 0, unknown: 0 };
    if (
      !previous ||
      ['value', 'count', 'estimated', 'unknown'].some((k) => area[k] !== previous[k])
    )
      changes.push({ ...area, before: previous });
  }
  return changes;
}

export function attachLoads(editor) {
  const { $, state, document, map } = editor;
  const cache = new WeakMap();
  let open = false,
    expanded = false,
    lastBoard,
    target,
    listing,
    contentsKey,
    lastPanel;
  function current(page = map.sheet()) {
    const previous = cache.get(page);
    if (
      previous?.revision === state.revision &&
      previous.items === page.items &&
      previous.structures === page.structures &&
      previous.crossings === page.structures.length &&
      previous.size === page.items.length
    )
      return previous.loads;
    const loads = areaLoads(planObjects(page));
    cache.set(page, {
      loads,
      revision: state.revision,
      items: page.items,
      structures: page.structures,
      crossings: page.structures.length,
      size: page.items.length,
    });
    return loads;
  }

  function preview(base) {
    const items = state.board.plan.items;
    if (map.sheet() !== state.board.plan)
      return { changes: changedRegions(current(state.board.plan), base) };
    const batch = state.batch?.preview;
    if (batch) {
      const removed =
        batch.operation === 'copy' ? [] : items.filter((_, i) => state.batch.selection.has(i));
      return {
        changes: batch.changes?.slice() ?? projectLoads(base, removed, batch.items),
        removed,
        added: batch.items,
      };
    }
    const draft = state.placement;
    if (!positioned(draft?.item)) return { changes: [] };
    const source = isStructure(draft.item) ? state.board.plan.structures : items;
    const removed = draft.index < 0 ? [] : [source[draft.index]];
    const host = items[draft.table];
    if (host) removed.push(host);
    const added = host ? [{ ...host, top: [...(host.top ?? []), draft.item] }] : [draft.item];
    return { changes: projectLoads(base, removed, added), removed, added };
  }
  function update() {
    editor.refresh();
    if (state.in3D) state.preview.redraw();
  }
  $('loadCount').onclick = () => {
    expanded = !expanded;
    $('loadCount').setAttribute('aria-expanded', String(expanded));
    update();
  };
  function details(focus, { removed, added }) {
    const button = $('loadCount'),
      container = $('loadItems');
    button.hidden = !focus?.count;
    container.hidden = !expanded || !focus?.count;
    if (!focus?.count) return;
    button.textContent = focus.count + ' 件 · 明细';
    if (!expanded) return;
    let items = planObjects(map.sheet());
    if (removed) {
      const exclude = new Set(removed);
      items = items.filter((item) => !exclude.has(item)).concat(added);
    }
    const rows = regionContents(items, focus.id);
    const key = JSON.stringify([focus.id, rows]);
    if (key === contentsKey) return;
    contentsKey = key;
    container.replaceChildren();
    for (const { name, onTop, split, count, unit, value } of rows) {
      const row = document.createElement('div');
      const label = document.createElement('span'),
        n = document.createElement('small'),
        total = document.createElement('span');
      label.textContent = name;
      n.textContent = '×' + count + (onTop ? ' 台面' : '') + (split ? ' 跨区' : '');
      total.textContent = unit === null ? '未计' : (split && onTop ? '≈' : '') + showLoad(value);
      row.classList.toggle('partial', unit === null || (onTop && split));
      row.title = name + ' · 单件负荷 ' + (unit ?? '未计');
      row.append(label, n, total);
      container.append(row);
    }
    container.scrollTop = 0;
  }
  function toggle(show) {
    open = show;
    $('toggleLoads').classList.toggle('on', open);
    $('toggleLoads').setAttribute('aria-pressed', String(open));
    $('toggleLoads').title = open ? '隐藏区域负荷' : '显示区域负荷';
    $('loadToggle').setAttribute('aria-expanded', String(open));
    $('loadDetails').hidden = !open;
    if (!open) target = null;
    update();
    if (open) {
      editor.showInspector?.(true);
      $('loadPanel').scrollIntoView?.({ block: 'nearest' });
    }
  }
  $('toggleLoads').onclick = $('loadToggle').onclick = () => toggle(!open);
  function locate(area) {
    if (state.drag || state.preview?.busy() || state.batch?.gesture) return;
    target = area;
    const { x, z } = area;
    const box = shiftedBounds([x - 1, x + areaSize, z - 1, z + areaSize], FLOOR_OFFSET);
    if (state.in3D) state.preview.frame(box);
    else editor.frame(box);
    $('drawer').classList.remove('open');
  }
  function listAreas(areas, focus) {
    const list = $('loadList');
    const sorted = [...areas.values()].filter((a) => a.count).sort(byLoad);
    const key = sorted
      .map((a) => [a.id, loadLabel(a), a.count, a.unknown, a.estimated].join('/'))
      .join(' ');
    if (listing !== key) {
      const scroll = list.scrollTop;
      listing = key;
      list.replaceChildren();
      list.hidden = !sorted.length;
      for (const area of sorted) {
        const row = document.createElement('button');
        row.value = area.id;
        row.title =
          loadSummary(area) +
          ' · 定位到 X ' +
          area.x +
          '–' +
          (area.x + areaSize - 1) +
          '，Z ' +
          area.z +
          '–' +
          (area.z + areaSize - 1);
        row.className = loadTone(area);
        row.onclick = () => locate(area);
        const name = document.createElement('b'),
          meter = document.createElement('span'),
          value = document.createElement('span');
        name.textContent = area.id;
        value.textContent = loadLabel(area);
        meter.className = 'load-mini';
        meter.style.setProperty('--level', Math.min(100, (area.value / loadLimit) * 100) + '%');
        row.append(name, meter, value);
        list.append(row);
      }
      list.scrollTop = scroll;
    }
    for (const row of list.children)
      row.setAttribute('aria-current', String(row.value === focus?.id));
  }
  function panel(areas, focus, forecast) {
    const { changes } = forecast;
    // A camera frame or pointer motion inside one region only moves the
    // overlay. Keep the expanded inventory and its scroll position intact.
    if (
      lastPanel?.areas === areas &&
      lastPanel.id === focus?.id &&
      lastPanel.open === open &&
      lastPanel.expanded === expanded
    )
      return;
    lastPanel = changes.length ? null : { areas, id: focus?.id, open, expanded };
    const info = $('loadReading');
    info.textContent = focus
      ? focus.id +
        ' · ' +
        (focus.unknown && focus.unknown === focus.count
          ? focus.count + ' 件未计'
          : loadLabel(focus) + ' / ' + loadLimit)
      : '0 / ' + loadLimit;
    info.title = focus ? loadSummary(focus) : '暂未放置物品';
    $('loadPanel').className = loadTone(focus);
    if (open) {
      $('loadFill').style.width = Math.min(100, ((focus?.value ?? 0) / loadLimit) * 100) + '%';
      $('loadBalance').textContent = balance(focus);
      details(focus, forecast);
      const notes = [];
      if (focus?.unknown) notes.push(focus.unknown + ' 件缺少型号，未计入负荷');
      if (focus?.estimated) notes.push('跨区台面按家具占地估算');
      if (focus?.id)
        notes.push(
          '地板格 X ' +
            focus.x +
            '–' +
            (focus.x + areaSize - 1) +
            '　Z ' +
            focus.z +
            '–' +
            (focus.z + areaSize - 1),
        );
      $('loadNote').textContent = notes.join('\n');
      listAreas(areas, focus);
    }
    const hud = $('loadPreview');
    hud.hidden = !changes.length;
    if (changes.length) {
      hud.className = loadTone(changes[0]);
      const rows = changes.slice(0, 3).map((a) => {
        const delta = a.value - (a.before?.value ?? 0);
        const diff = showLoad(delta);
        return (
          a.id +
          '　' +
          loadLabel(a) +
          ' / ' +
          loadLimit +
          (diff !== '0' ? '　' + (delta > 0 ? '+' : '') + diff : '') +
          '　' +
          balance(a)
        );
      });
      if (changes.length > 3) rows.push('另有 ' + (changes.length - 3) + ' 个区块');
      hud.textContent = rows.join('\n');
    }
  }

  function draw(ctx, project, width, height, scale, pointer, three = false) {
    if (lastBoard !== state.board) {
      lastBoard = state.board;
      target = null;
    }
    const base = current();
    const forecast = preview(base);
    const { changes } = forecast;
    const areas = changes.length ? new Map(base) : base;
    for (const area of changes) areas.set(area.id, area);
    if (open && pointer) {
      const cell = itemCell(pointer.world ?? cellCenter(pointer.x, pointer.z, gridShift(state)));
      target = regionAt(cell.x, cell.z);
    }
    changes.sort((a, b) => priority(b) - priority(a) || byLoad(a, b));
    const changed = changes.find((a) => a.count);
    const focus =
      changed ??
      (open && target
        ? (areas.get(target.id) ?? { ...target, value: 0, count: 0, unknown: 0, estimated: 0 })
        : highest([...areas.values()]));
    panel(areas, focus, forecast);
    if (open) return drawLoadGrid(ctx, project, width, height, scale, three, areas, focus?.id);
  }
  function locateIssue(issue) {
    const area = regionAt(issue.x, issue.z);
    if (area) locate(area);
  }
  return {
    current,
    preview,
    draw,
    toggle,
    locate,
    locateIssue,
    get visible() {
      return open;
    },
  };
}
