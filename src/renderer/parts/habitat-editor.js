import { definitions, dimensions } from '../../core/construction.js';
import { partOf, redecorate, transformPart, boxOf } from '../../core/components.js';
import { habitatPart } from '../../core/library.js';
import { assertEditable, lockAt } from '../../core/layers.js';
import { gameItems } from '../../core/items.js';
import { habitats, summary } from '../../core/habitats/catalog.js';
import { checkHabitat, entries, fitsSize } from '../../core/habitats/check.js';
import { alternatives, replaceInHabitat, roleFor } from '../../core/habitats/edit.js';
import { topSize, surfaceDelta } from '../../core/habitats/surface.js';
import { control } from '../controls.js';
import { itemIcon } from '../item-model.js';
import { drawHabitat, hitHabitat } from './habitat-plan.js';

const directions = ['南', '西', '北', '东'];
export function attachHabitatEditor(editor, placement, chosen) {
  const { $, document, state, island } = editor;
  const dialog = $('habitatDialog'),
    search = $('habitatSearch');
  let part, original, instance, index, slot, options, pending, locked;
  const selected = () => (slot === undefined ? part.items[index] : part.items[index].top[slot]);
  function row(tag, text) {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  }
  function select(i, k) {
    index = i;
    slot = k;
    search.value = '';
    $('choiceCount').setAttribute('aria-pressed', 'false');
    render();
    $('habitatChoices').scrollTop = 0;
    $('habitatObjects').querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }
  function show(source, box) {
    original = source;
    part = structuredClone(source);
    instance = box;
    locked = box ? lockAt(state.board.stack, 'instances', box.id) : '';
    const design = habitats.get(part.habitat);
    $('habitatTitle').textContent = design.name;
    $('habitatSummary').textContent = summary(design) + ' · ' + design.unlock;
    $('habitatNote').textContent = [
      design.note,
      design.adjacent && '相邻按共边连通估算。',
      design.near && '靠水按最多间隔一格估算。',
      '实际判定和奖励以游戏为准。',
    ]
      .filter(Boolean)
      .join('');
    $('applyHabitat').textContent = box ? '保存布景' : '应用到预览';
    const first = entries(part).find(
      (e) => typeof roleFor(part, e.index, e.slot)?.match === 'string',
    );
    select(first?.index ?? 0, first?.slot);
    dialog.showModal();
    $('habitatObjects').querySelector('.on')?.focus({ preventScroll: true });
    $('habitatObjects').querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    dialog.querySelector('.habitat-layout').scrollTop = 0;
  }
  $('adjustHabitat').onclick = () => {
    const d = state.draft;
    if (d?.part.habitat && !state.drag) show(transformPart(d.part, d.turn));
  };
  $('editHabitat').onclick = () => {
    const box = chosen();
    if (box?.habitat && !editor.projects.blocked()) show(partOf(state.board.plan, box), box);
  };

  function renderObjects(list) {
    $('habitatQuantity').textContent = list.length + ' 件';
    const nodes = list.map(({ index: i, slot: k, spec }) => {
      const num = i + 1 + (k === undefined ? '' : '.' + (k + 1));
      const button = control(document, null, num + ' ' + spec.name, () => select(i, k), spec.name);
      button.prepend(row('b', num));
      button.classList.toggle('top-item', k !== undefined);
      button.classList.toggle('on', i === index && slot === k);
      button.setAttribute('aria-pressed', String(i === index && slot === k));
      if (k !== undefined) button.title = '放在' + definitions.get(part.items[i].id).name + '上';
      return button;
    });
    $('habitatObjects').replaceChildren(...nodes);
  }
  function renderChoices() {
    const query = search.value
      .normalize('NFKC')
      .toLowerCase()
      .trim()
      .replace(/(\d)\s*[x×*]\s*(?=\d)/g, '$1×')
      .split(/\s+/);
    const only = $('choiceCount').getAttribute('aria-pressed') === 'true';
    const matches = options.filter(({ spec, size }) =>
      query.every((term) =>
        [spec.name, spec.entityId ?? spec.number, size, spec.series]
          .join(' ')
          .toLowerCase()
          .includes(term),
      ),
    );
    const fits = matches.filter((o) => !o.warning);
    const list = only ? fits : matches;
    $('choiceCount').hidden = !options.length;
    $('choiceCount').textContent = '原位可用 ' + fits.length + ' / ' + matches.length;
    const nodes = list.map(({ spec, size, warning, reason }) => {
      const b = control(
        document,
        null,
        spec.name,
        () => {
          part = replaceInHabitat(part, index, slot, spec.id);
          render();
        },
        spec.name,
      );
      b.dataset.choice = spec.id;
      b.insertAdjacentHTML('afterbegin', itemIcon(spec));
      const active = spec.id === selected().id;
      b.classList.toggle('on', active);
      b.setAttribute('aria-pressed', String(active));
      b.append(row('small', warning || size));
      b.classList.toggle('mismatch', !!warning);
      b.title = [spec.name, size, reason, spec.entityId ? '本地物品库' : '内置']
        .filter(Boolean)
        .join(' · ');
      return b;
    });
    if (!nodes.length)
      nodes.push(
        row(
          'p',
          options.length
            ? only && matches.length
              ? '没有能原位换上的物品，点「原位可用」查看全部。'
              : '没有匹配的物品'
            : '清单指定了这件物品，可调整位置和朝向。',
        ),
      );
    $('habitatChoices').replaceChildren(...nodes);
  }
  function renderSelection() {
    const host = part.items[index],
      item = selected(),
      spec = definitions.get(item.id);
    const role = roleFor(part, index, slot);
    const top = slot !== undefined;
    const size = top ? topSize(spec, item.turn) : dimensions(item);
    const bearing = spec.plant ? '' : ' · 朝' + directions[(item.turn + (top ? host.turn : 0)) % 4];
    const plane = definitions.get(host.id).surfaces?.[0];
    $('habitatSelected').textContent = spec.name + ' · ' + size.join('×') + (top ? ' 小格' : ' 格');
    $('habitatPosition').textContent = top
      ? (plane ? '承载面 ' + plane.width + '×' + plane.height : '无承载面') +
        ' · 左起 ' +
        item.x +
        ' 底起 ' +
        item.y +
        bearing
      : '第 ' + (item.x + 1) + ' 列 · 第 ' + (item.y + 1) + ' 行' + bearing + ' · 半格移动';
    $('habitatRotate').disabled = !!spec.plant;
    $('habitatRole').textContent =
      (typeof role?.match === 'number' ? '指定物品' : '同类替换') +
      ' · ' +
      (role?.label ?? spec.name);
    options = alternatives(part, index, slot)
      .map((candidate) => {
        const dims = top ? candidate.fineRaw : [candidate.w, candidate.d];
        const trial = replaceInHabitat(part, index, slot, candidate.id);
        const reason = checkHabitat(trial).issues[0];
        const warning = !fitsSize(candidate, role.size)
          ? '尺寸不符'
          : !top && host.top && !candidate.surfaces?.length
            ? '无承载面'
            : reason
              ? '需调整'
              : '';
        return { spec: candidate, size: dims.join('×'), warning, reason };
      })
      .sort((a, b) => Number(!!a.warning) - Number(!!b.warning));
    $('habitatSearchLabel').hidden = !options.length;
    $('habitatSource').textContent = options.length
      ? [
          top ? '摆件按承载面局部小格移动。' : '',
          gameItems.length
            ? '含可用的本地家具，跨设备需同一物品库。'
            : '使用内置选项。生成物品库后可选更多家具。',
        ].join('')
      : '';
    renderChoices();
  }
  function render() {
    const check = checkHabitat(part, instance ? { island, ...instance } : undefined);
    drawHabitat($('habitatPlan'), part, { selected: index, slot, conflicts: check.conflicts });
    renderObjects(entries(part));
    renderSelection();
    $('habitatChecks').replaceChildren(
      ...check.checks.map(({ label, ok, count }) => {
        const node = row('div', label);
        node.prepend(row('b', ok ? '✓' : '!'));
        if (count) node.append(row('small', count));
        node.classList.toggle('failed', !ok);
        return node;
      }),
    );
    const total = check.checks.length;
    const passed = check.checks.filter((x) => x.ok).length;
    $('habitatPassed').textContent = passed + ' / ' + total;
    $('habitatPassed').classList.toggle('failed', !check.ok);
    pending = null;
    let problem = locked || check.issues[0];
    if (instance && !problem) {
      try {
        const plan = redecorate(
          island,
          state.board.plan,
          instance.id,
          part.items,
          $('original').checked,
          editor.checks.issues(),
        );
        assertEditable(state.board.stack, state.board.plan, plan);
        pending = plan;
      } catch (error) {
        problem = error.message;
      }
    }
    const unchanged = JSON.stringify(part.items) === JSON.stringify(original.items);
    const site = !instance && !problem && placement.siteError(part);
    $('habitatFeedback').textContent =
      problem || (site ? '选址待调整。' + site : '布景和选址符合规划要求');
    $('habitatFeedback').classList.toggle('failed', !!problem || !!site);
    $('applyHabitat').disabled = !!problem || (!!instance && unchanged);
  }
  $('applyHabitat').onclick = () => {
    if ($('applyHabitat').disabled) return;
    if (instance) {
      if (!pending || chosen() !== instance) return;
      const before = state.board.plan;
      state.board.plan = pending;
      if (editor.commit(before, 'part', '调整布景 · ' + part.name)) {
        state.history.recent = boxOf(instance);
        editor.tools();
        if (state.in3D) state.preview.sync(false);
        editor.flash('已更新「' + part.name + '」的布景');
      }
    } else placement.revise(part);
    dialog.close();
  };
  $('resetHabitat').onclick = () => {
    part.items = transformPart(habitatPart(part.habitat), part.turn).items;
    select(0);
  };
  search.oninput = renderChoices;
  $('choiceCount').onclick = () => {
    const button = $('choiceCount');
    button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
    renderChoices();
    $('habitatChoices').scrollTop = 0;
  };
  for (const [direction, dx, dy] of [
    ['Left', -1, 0],
    ['Right', 1, 0],
    ['Up', 0, -1],
    ['Down', 0, 1],
  ]) {
    $('habitat' + direction).onclick = () => {
      const item = selected();
      const [a, b] =
        slot === undefined ? [dx / 2, dy / 2] : surfaceDelta(part.items[index].turn, dx, dy);
      item.x += a;
      item.y += b;
      render();
    };
  }
  $('habitatRotate').onclick = () => {
    const item = selected();
    item.turn = (item.turn + 1) % 4;
    render();
  };
  $('habitatPlan').onclick = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const unit = (e.currentTarget.width - 16) / (part.w - 1);
    const x = (((e.clientX - box.left) / box.width) * e.currentTarget.width - 8) / unit;
    const y = (((e.clientY - box.top) / box.height) * e.currentTarget.height - 8) / unit;
    const hit = hitHabitat(part, x, y);
    if (hit) select(hit.index, hit.slot);
  };
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    pending = part = original = instance = null;
    options = [];
  });
}
