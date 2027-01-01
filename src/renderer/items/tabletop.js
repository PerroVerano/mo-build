import { definitions } from '../../core/construction.js';
import { gameItems } from '../../core/items.js';
import {
  canDecorate,
  copyTopSelection,
  transformTop,
  tableSurface,
  topCandidate,
  topPositions,
  topProblem,
  topSize,
} from '../../core/habitats/surface.js';
import { assignGroup, expandGroups, nextGroupId, toggleGroups } from '../../core/item-groups.js';
import { selectionBounds } from '../../core/item-transform.js';
import { itemIcon } from '../item-model.js';
import { changeProblem, itemLoad, loadSummary } from '../../core/loads.js';

const directions = ['南', '西', '北', '东'];
const number = (r) => r.entityId ?? r.number;
const normalize = (s) =>
  s.normalize('NFKC').toLowerCase().replace(/[x*]/g, '×').replace(/\s+/g, '');
const area = (spec) => spec.fineRaw[0] * spec.fineRaw[1];

// The board always faces the furniture's front. Offsets and arrow keys are
// local to it, so changing the host's orientation never rewrites the contents.
export function attachTabletop(editor) {
  const { $, document } = editor;
  const dialog = $('tabletop'),
    grid = $('tableGrid'),
    search = $('tableSearch');
  const choices = $('tableChoices'),
    list = $('tableContents');
  const buttons = new Map();
  const nudges = dialog.querySelectorAll('.table-move button');
  let host,
    plane,
    commit,
    forecast,
    catalogue,
    selection,
    boxing,
    floating,
    home,
    drag,
    past,
    future,
    onlyFit,
    layout;
  // Identity belongs to the editing session only. Never infer transfer from
  // an ID, as a table can already contain several identical decorations.
  let waiting, incoming, moved;
  const spec = (child) => definitions.get(child.id);
  const size = (child) => topSize(spec(child), child.turn);
  const first = () => selection.values().next().value;
  const selected = () => floating || host.top[first()];
  const extend = (e) => e.shiftKey || e.metaKey || e.ctrlKey;
  const snapshot = () => ({ top: structuredClone(host.top), selection: new Set(selection), moved });
  const contents = () => (floating ? [...host.top, floating] : host.top);
  function message(text, error = false) {
    $('tableStatus').textContent = text;
    $('tableStatus').classList.toggle('error', error);
  }
  function issue(top = contents()) {
    return top.length ? topProblem({ ...host, top }, definitions) : '';
  }
  function history(previous) {
    past.push(previous);
    if (past.length > 100) past.shift();
    future = [];
  }
  function travel(from, to) {
    if (drag) return;
    if (floating) return take();
    if (!from.length) return;
    to.push(snapshot());
    const state = from.pop();
    host.top = state.top;
    selection = state.selection;
    boxing = false;
    moved = state.moved;
    render();
  }
  function select(index, add = false) {
    if (drag) return;
    selection = toggleGroups(host.top, selection, [index], add);
    boxing = false;
    floating = null;
    render();
    grid.focus({ preventScroll: true });
  }
  function begin(r, turn = 0, fromGround = false) {
    if (drag) return;
    const best = topCandidate(host, definitions, r, turn);
    if (!best) {
      message(r.name + ' 需要连续的 ' + r.fineRaw.join(' × ') + ' 小格，当前没有空位。', true);
      return;
    }
    boxing = false;
    floating = best;
    if (fromGround) incoming = floating;
    render();
    grid.focus({ preventScroll: true });
  }
  function pin() {
    if (!floating || drag) return;
    const problem = issue();
    if (problem) return message(problem, true);
    history(snapshot());
    const slot = host.top.push(floating) - 1;
    selection = new Set([slot]);
    if (floating === incoming) moved = slot;
    floating = null;
    render();
    grid.focus({ preventScroll: true });
  }
  function take() {
    if (drag || !selected()) return;
    if (floating) floating = null;
    else {
      history(snapshot());
      const slot = first();
      if (selection.has(moved)) moved = -1;
      else if (moved >= 0) moved -= [...selection].filter((i) => i < moved).length;
      host.top = host.top.filter((_, i) => !selection.has(i));
      selection =
        selection.size === 1 && host.top.length
          ? expandGroups(host.top, [Math.min(slot, host.top.length - 1)])
          : new Set();
    }
    render();
  }
  function group(undo) {
    if (drag || floating || selection.size < 2) return;
    const last = host.top.reduce((n, child) => Math.max(n, child.groupId || 0), 0);
    try {
      const top = assignGroup(host.top, selection, undo ? undefined : nextGroupId(last));
      history(snapshot());
      host.top = top;
      render();
    } catch (e) {
      message(e.message, true);
    }
  }
  function copy() {
    if (drag || floating || !selection.size) return;
    try {
      const result = copyTopSelection(host, definitions, selection);
      if (!result) return message('台面没有足够的空位，无法复制所选摆件。', true);
      history(snapshot());
      host.top = result.top;
      selection = result.selection;
      render();
      message('已复制 ' + selection.size + ' 件，可拖动副本调整位置。');
    } catch (e) {
      message(e.message, true);
    }
  }
  function transform(top, dx, dy, turn) {
    const indices = [...selection];
    const result = transformTop(
      indices.map((i) => top[i]),
      definitions,
      dx,
      dy,
      turn,
    );
    indices.forEach((i, n) => (host.top[i] = result[n]));
  }
  function change(dx, dy, rotate = false) {
    if (!selected() || drag) return;
    const before = snapshot(),
      old = floating && { ...floating };
    if (floating)
      Object.assign(floating, transformTop([floating], definitions, dx, dy, Number(rotate))[0]);
    else transform(before.top, dx, dy, Number(rotate));
    const problem = issue();
    if (problem) {
      if (floating) Object.assign(floating, old);
      else host.top = before.top;
      return message(problem + '，请调整位置', true);
    }
    if (!floating) history(before);
    render();
  }
  function element(tag, text) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function showChoices() {
    const query = normalize(search.value);
    const fits = new Map();
    function hasRoom(w, d) {
      const key = w + '×' + d;
      if (!fits.has(key)) fits.set(key, topPositions(host, definitions, w, d).length > 0);
      return fits.get(key);
    }
    const oldScroll = choices.scrollTop;
    const frag = document.createDocumentFragment();
    for (const r of catalogue) {
      const [w, d] = r.fineRaw;
      if (
        query &&
        !normalize(
          [r.name, r.series, r.group, '#' + number(r), w + '×' + d, d + '×' + w].join('/'),
        ).includes(query)
      )
        continue;
      const fitsHere = hasRoom(w, d) || hasRoom(d, w);
      if (onlyFit && !fitsHere) continue;
      let b = buttons.get(r);
      if (!b) {
        b = element('button');
        b.dataset.choice = r.id;
        b.innerHTML = itemIcon(r);
        b.append(element('span', r.name), element('small', w + '×' + d));
        b.onclick = () => begin(r);
        buttons.set(r, b);
      }
      b.title =
        r.name +
        ' #' +
        number(r) +
        ' · ' +
        w +
        ' × ' +
        d +
        ' 小格' +
        (fitsHere ? '' : ' · 当前放不下');
      b.disabled = !fitsHere;
      frag.append(b);
    }
    if (!frag.childElementCount)
      frag.append(element('small', onlyFit ? '没有符合条件的空位或摆件' : '没有匹配的摆件'));
    choices.replaceChildren(frag);
    choices.scrollTop = oldScroll;
    layout = JSON.stringify(host.top);
    $('tableFit').setAttribute('aria-pressed', String(onlyFit));
    $('tableFit').classList.toggle('on', onlyFit);
    $('tableSource').textContent = gameItems.length
      ? '尺寸按台面小格计算。灰色表示放不下。'
      : '当前使用内置摆件。生成物品库后可选更多款式。';
  }
  function drawBase() {
    const { width, height, excluded } = plane;
    grid.style.setProperty('--ratio', width / height);
    grid.style.setProperty('--cols', width);
    const blocked = new Set(excluded.map(([x, y]) => x + width * y));
    grid.replaceChildren();
    for (let y = height - 1; y >= 0; y--)
      for (let x = 0; x < width; x++) {
        const el = element('i');
        if (blocked.has(x + width * y)) el.className = 'blocked';
        grid.append(el);
      }
  }
  function position(el, child) {
    const [w, d] = size(child);
    el.style.left = (100 * child.x) / plane.width + '%';
    el.style.bottom = (100 * child.y) / plane.height + '%';
    el.style.width = (100 * w) / plane.width + '%';
    el.style.height = (100 * d) / plane.height + '%';
  }
  function feedback() {
    const child = selected();
    const problem = issue();
    if (child) {
      for (const el of grid.querySelectorAll('.selected')) {
        position(el, floating || host.top[Number(el.dataset.slot)]);
        el.classList.toggle('invalid', !!problem);
      }
      if (!floating && selection.size > 1) {
        const members = [...selection].map((i) => host.top[i]);
        const box = selectionBounds(members, size, 'y');
        const grouped = child.groupId && members.every((c) => c.groupId === child.groupId);
        $('tableDetail').textContent =
          (grouped ? '已编组 · ' : '已选 ') +
          selection.size +
          ' 件 · ' +
          box.w +
          '×' +
          box.d +
          ' 小格\n左下角 (' +
          box.x +
          ', ' +
          box.y +
          ')';
      } else
        $('tableDetail').textContent =
          spec(child).name +
          ' · ' +
          size(child).join('×') +
          ' 小格\n左下角 (' +
          child.x +
          ', ' +
          child.y +
          ') · 朝' +
          directions[(child.turn + host.turn) % 4];
    } else $('tableDetail').textContent = '选择摆件后可调整位置和朝向';
    $('pinTop').disabled = !floating || !!problem;
    const top = contents();
    const load = itemLoad({ ...host, top });
    const changes = forecast?.(top, moved >= 0 || (!!incoming && floating === incoming)) ?? [];
    const budget = changeProblem(changes);
    const reading = $('tableLoad');
    reading.textContent =
      '含家具负荷 ' +
      load.value +
      (load.unknown ? ' · ' + load.unknown + ' 件未计' : '') +
      (changes.length ? '　' + changes.map(loadSummary).join('　') : '');
    reading.classList.toggle('error', !!budget);
    $('applyTable').disabled = !!problem || !!drag || !!budget;
    if (problem) message(problem, true);
    else if (budget) message(budget, true);
    else
      message(
        floating
          ? floating === incoming
            ? '从地面移入，定位并保存后才会从原处移走。'
            : '移动到格网上预览，单击或按 F 定位。'
          : boxing || drag?.box
            ? '拖出选框，按住 Shift 可增减选择。'
            : child
              ? '拖动摆件或用方向键微调。按住 Shift 可增减选择。'
              : '在空白处拖动框选，或从左侧添加摆件。',
      );
  }
  function render() {
    if (layout !== JSON.stringify(host.top)) showChoices();
    if (floating) home = { ...floating };
    const all = contents();
    const used = all.reduce((n, c) => n + area(spec(c)), 0);
    $('tableFree').textContent =
      '剩余 ' + (plane.width * plane.height - plane.excluded.length - used) + ' 小格';
    $('tableCount').textContent = host.top.length + ' 件' + (floating ? ' + 预览' : '');
    $('tableIncoming').hidden = !waiting || moved >= 0 || (!!floating && floating === incoming);
    $('tableUndo').disabled = !past.length && !floating;
    $('tableRedo').disabled = !future.length || !!floating;
    $('takeTop').disabled = $('turnTop').disabled = !selected();
    const groups = new Set([...selection].map((i) => host.top[i]?.groupId));
    const grouped = groups.size === 1 && !groups.has(undefined);
    $('groupTop').hidden = !!floating || selection.size < 2 || grouped;
    $('ungroupTop').hidden = !!floating || ![...groups].some(Boolean);
    $('copyTop').hidden = !!floating;
    $('copyTop').disabled = !selection.size;
    $('pinTop').hidden = !floating;
    $('selectTop').disabled = !!floating;
    $('selectTop').setAttribute('aria-pressed', String(boxing));
    grid.classList.toggle('boxing', boxing);
    nudges.forEach((b) => (b.disabled = !selected()));
    grid.querySelectorAll('.piece').forEach((el) => el.remove());
    list.replaceChildren();
    all.forEach((child, i) => {
      const r = spec(child);
      const el = element('div');
      el.className = 'piece';
      el.dataset.slot = i;
      el.title = r.name;
      const active = floating ? child === floating : selection.has(i);
      el.classList.toggle('selected', active);
      el.classList.toggle('floating', child === floating);
      el.innerHTML = itemIcon(r);
      const dir = element('em');
      dir.style.transform = 'rotate(' + child.turn * 90 + 'deg)';
      if (child.turn % 2) {
        const [w, d] = size(child);
        dir.style.width = (100 * d) / w + '%';
        dir.style.height = (100 * w) / d + '%';
      }
      el.append(element('b', i + 1), dir);
      position(el, child);
      grid.append(el);
      const b = element('button');
      b.setAttribute('aria-pressed', String(active));
      b.append(
        element('b', i + 1),
        element('span', r.name),
        element(
          'small',
          child === floating ? '待定位' : i === moved ? '地面移入' : child.x + ', ' + child.y,
        ),
      );
      b.title = r.name + ' · ' + size(child).join('×') + ' 小格';
      b.onclick = (e) => {
        if (child !== floating) select(i, extend(e));
      };
      list.append(b);
    });
    if (!all.length) list.append(element('small', '还没有摆件'));
    list.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
    for (const b of choices.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.dataset.choice === floating?.id));
    feedback();
  }
  function point(e) {
    const r = grid.getBoundingClientRect();
    return [
      ((e.clientX - r.left) * plane.width) / r.width,
      ((r.bottom - e.clientY) * plane.height) / r.height,
    ];
  }
  function aim(e) {
    const [u, v] = point(e);
    if (drag?.box) {
      const { a, b, marquee, add, before } = drag;
      if (!drag.active && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
      drag.active = true;
      const x = Math.min(a, u),
        y = Math.min(b, v),
        right = Math.max(a, u),
        north = Math.max(b, v);
      marquee.style.left = (100 * x) / plane.width + '%';
      marquee.style.bottom = (100 * y) / plane.height + '%';
      marquee.style.width = (100 * (right - x)) / plane.width + '%';
      marquee.style.height = (100 * (north - y)) / plane.height + '%';
      marquee.hidden = false;
      const hits = [];
      host.top.forEach((child, i) => {
        const [w, d] = size(child);
        if (child.x < right && child.x + w > x && child.y < north && child.y + d > y) hits.push(i);
      });
      const next = toggleGroups(host.top, before.selection, hits, add);
      if (next.size !== selection.size || [...next].some((i) => !selection.has(i))) {
        selection = next;
        render();
      }
      return;
    }
    if (drag) {
      const dx = Math.round(u - drag.a),
        dy = Math.round(v - drag.b);
      if (dx === drag.dx && dy === drag.dy) return;
      drag.dx = dx;
      drag.dy = dy;
      transform(drag.before.top, dx, dy, 0);
    } else {
      const [w, d] = size(floating);
      const x = Math.round(u - w / 2),
        y = Math.round(v - d / 2);
      if (x === floating.x && y === floating.y) return;
      floating.x = x;
      floating.y = y;
    }
    feedback();
  }
  grid.onpointerdown = (e) => {
    if (e.button !== 0 || drag) return;
    grid.focus({ preventScroll: true });
    if (floating) {
      aim(e);
      pin();
      return;
    }
    const piece = e.target.closest('.piece');
    const index = piece ? Number(piece.dataset.slot) : -1;
    const [a, b] = point(e);
    if (!piece || boxing || extend(e)) {
      const marquee = element('div');
      marquee.className = 'table-marquee';
      marquee.hidden = true;
      grid.append(marquee);
      drag = {
        pointer: e.pointerId,
        box: true,
        a,
        b,
        x: e.clientX,
        y: e.clientY,
        index,
        marquee,
        add: extend(e),
        before: snapshot(),
      };
    } else {
      if (!selection.has(index)) select(index);
      drag = { pointer: e.pointerId, index, a, b, dx: 0, dy: 0, before: snapshot() };
    }
    grid.setPointerCapture(e.pointerId);
    feedback();
  };
  grid.onpointerleave = () => {
    if (floating && !drag) {
      Object.assign(floating, home);
      feedback();
    }
  };
  grid.onpointermove = (e) => {
    if (drag ? e.pointerId === drag.pointer : floating && e.pointerType !== 'touch') aim(e);
  };
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.pointer) return;
    const accept = e.type === 'pointerup';
    if (accept) aim(e);
    const invalid = issue();
    const { before, box, add, index, active, marquee, dx, dy } = drag;
    drag = null;
    if (box) {
      marquee.remove();
      boxing = false;
      if (accept && !active)
        selection = toggleGroups(host.top, before.selection, index >= 0 ? [index] : [], add);
    }
    if (invalid || !accept) {
      host.top = before.top;
      selection = before.selection;
    } else if (!box && (dx || dy)) history(before);
    else if (!box) selection = expandGroups(host.top, [index]);
    render();
    if (invalid) message(invalid + '，已恢复原位', true);
  }
  grid.onpointerup = grid.onpointercancel = grid.onlostpointercapture = endDrag;
  $('selectTop').onclick = () => {
    if (floating || drag) return;
    boxing = !boxing;
    render();
    grid.focus({ preventScroll: true });
  };
  $('groupTop').onclick = () => group(false);
  $('ungroupTop').onclick = () => group(true);
  $('copyTop').onclick = copy;
  $('tableFit').onclick = () => {
    onlyFit = !onlyFit;
    showChoices();
  };
  search.oninput = () => {
    choices.scrollTop = 0;
    showChoices();
  };
  $('turnTop').onclick = () => change(0, 0, true);
  $('tableIncoming').onclick = () => {
    if (waiting && moved < 0) begin(spec(waiting), (waiting.turn + 4 - host.turn) % 4, true);
  };
  $('takeTop').onclick = take;
  $('pinTop').onclick = pin;
  $('tableUndo').onclick = () => travel(past, future);
  $('tableRedo').onclick = () => travel(future, past);
  for (const b of nudges)
    b.onclick = () => change(Number(b.dataset.dx || 0), Number(b.dataset.dy || 0));
  dialog.onkeydown = (e) => {
    if (e.isComposing || e.altKey || e.target === search) return;
    const keys = {
      e: 'turnTop',
      r: 'takeTop',
      f: 'pinTop',
      delete: 'takeTop',
      backspace: 'takeTop',
    };
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    const key = e.key.toLowerCase();
    if (drag) {
      if (key === 'escape') endDrag({ pointerId: drag.pointer, type: 'pointercancel' });
    } else if (e.metaKey || e.ctrlKey) {
      if (key === 'z') $(e.shiftKey ? 'tableRedo' : 'tableUndo').click();
      else if (key === 'a' && !floating) {
        selection = new Set(host.top.keys());
        boxing = false;
        render();
      } else if (key === 'd' && !floating) {
        if (!e.repeat) copy();
      } else if (key === 'g' && !floating) {
        const b = $(e.shiftKey ? 'ungroupTop' : 'groupTop');
        if (!b.hidden && !e.repeat) b.click();
      } else return;
    } else if (key === 'v') {
      if (!e.repeat) $('selectTop').click();
    } else if (Object.hasOwn(delta, e.key)) change(...delta[e.key]);
    else if (Object.hasOwn(keys, key)) {
      if (!e.repeat) $(keys[key]).click();
    } else if (key === 'escape' && floating) take();
    else if (key === 'escape' && (boxing || selection.size > 1)) {
      selection = new Set();
      boxing = false;
      render();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  $('applyTable').onclick = () => {
    if (!dialog.open || drag || issue()) return;
    if (floating) pin();
    const problem = commit(host.top, moved >= 0);
    if (problem) return message(problem, true);
    dialog.close();
  };
  return function open(
    item,
    save,
    { pending, moving = false, preview = false, forecast: predict } = {},
  ) {
    const r = spec(item);
    if (dialog.open) return;
    plane = tableSurface(r);
    if (!plane) return;
    host = { ...item, top: structuredClone(item.top || []) };
    selection = host.top.length ? expandGroups(host.top, [0]) : new Set();
    boxing = false;
    floating = drag = incoming = null;
    waiting = moving ? pending : null;
    $('tableIncoming').textContent = waiting ? '从地面移入「' + spec(waiting).name + '」' : '';
    moved = -1;
    past = [];
    future = [];
    onlyFit = false;
    commit = save;
    forecast = predict;
    buttons.clear();
    const found = new Map();
    for (const def of definitions.values()) if (canDecorate(def)) found.set(number(def), def);
    catalogue = [...found.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    $('tableName').textContent = '布置台面 · ' + r.name;
    $('tableSize').textContent =
      plane.width + ' × ' + plane.height + ' 小格 · 禁放 ' + plane.excluded.length + ' 格';
    $('tableFront').textContent = '▼ 家具正面 · 岛上朝' + directions[item.turn];
    $('tableSave').textContent = preview ? '应用到预览' : '保存布置';
    search.value = '';
    drawBase();
    dialog.showModal();
    showChoices();
    choices.scrollTop = 0;
    render();
    if (pending) begin(spec(pending), (pending.turn + 4 - item.turn) % 4, moving);
    grid.focus({ preventScroll: true });
  };
}
