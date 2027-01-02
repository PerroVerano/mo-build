import { usesFloor, gridNames, shiftedBounds, FLOOR_OFFSET } from '../core/grid.js';
import {
  isStructure,
  structureName,
  styleName,
  structureStyles,
  measuredWidth,
  plazaLanding,
} from '../core/structures.js';
import { gameItems } from '../core/items.js';
import {
  catalogue,
  definitions,
  dimensions,
  modes,
  modeLabels,
  surfaces,
  prints,
} from '../core/construction.js';
import { palette, levels } from '../core/island.js';
import { gameLevel, requiredBase, plantable } from '../core/rules.js';
import {
  modeIcon,
  materialKey,
  roadIcon,
  printIcon,
  sampleButton,
  operationExample,
} from './materials.js';
import { tableSurface } from '../core/habitats/surface.js';
import { habitatSymbols } from '../core/habitats/catalog.js';
import { selectionLoad } from '../core/loads.js';
import { itemIcon } from './item-model.js';
import { attachItemBrowser } from './items/browser.js';
import { icon } from './icons.js';
import { circleTool } from './circle/tool.js';
import { mapTools, pens } from './ui/tools.js';
import { strokeOperation, strokeTitle } from './stroke.js';

const commands = ['draw', 'clear', 'trim', 'move'];
const types = ['road', 'stamp', 'zone'];
const tips = {
  river: '瀑布两端各留一格同高的岸，下方一排要齐平。',
  mountain: '每升三层，向内收一圈。最高第 8 层。',
  lower: '先降低高台，再拆周围的地基。',
  trim: '单格山的四角可分别修剪。修凹口时，点高处格朝向凹口的角。',
  roadTrim: '单格不能修边。单排两端只能修圆弧，外角的两条边都至少有 2 格时可修斜边。',
  bank: '单击外角切成斜边，再点一次还原。',
  road: '只擦除路面，保留印花和分区。',
  water: '填河后会露出原来的路面和印花。',
  stamp: '擦除印花会保留下方的路面。',
};

const actions = {
  road: ['铺路', '擦除路面'],
  stamp: ['盖印花', '擦除印花'],
  zone: ['画分区', '擦除分区'],
  mountain: ['升高一层', '降低一层'],
  river: ['挖河', '填河'],
};
export function attachConstruction(editor) {
  const { state, $, document, buttons, select, tools, placement } = editor;
  const available = () =>
    !state.draft && !state.drag && !state.review && !state.selecting && !state.preview?.busy();
  const inOrbit = () => state.in3D && state.orbit;
  function activate() {
    editor.inspector?.activate('edit');
    placement.reset();
    state.hover = null;
    state.measure = null;
    state.layer = Number(state.mode === 'mountain' && state.action !== 'move');
    if (
      ![0, 1, 7, circleTool].includes(state.tool) ||
      ['trim', 'move'].includes(state.action) ||
      state.mode === 'items'
    )
      state.tool = 0;
    if (state.in3D) state.preview?.edit(true);
    tools();
  }
  function chooseMode(mode) {
    if (!available() || !modes.includes(mode)) return;
    state.mode = mode;
    state.layer = Number(mode === 'mountain');
    state.action = 'draw';
    if (mode === 'mountain') state.absolute = false;
    activate();
    $('construction').scrollTop = 0;
  }
  function chooseAction(action) {
    if (!available() || state.mode === 'items' || !commands.includes(action)) return;
    state.action = action;
    if (state.mode === 'mountain' && action === 'draw') state.absolute = false;
    activate();
  }
  function chooseSurface(value) {
    if (!available() || !types.includes(value)) return;
    state.surface = value;
    state.action = 'draw';
    activate();
  }
  buttons('layers').forEach((button, i) => {
    button.innerHTML = modeIcon(i) + '<span>' + modeLabels[i] + '</span>';
    button.onclick = () => chooseMode(modes[i]);
  });
  buttons('buildActions').forEach(
    (button, i) => (button.onclick = () => chooseAction(commands[i])),
  );
  buttons('surfaces').forEach((button, i) => (button.onclick = () => chooseSurface(types[i])));
  $('altitude').onclick = () => {
    if (!available() || state.mode !== 'mountain') return;
    state.action = 'draw';
    state.absolute = true;
    activate();
  };
  $('gridName').onclick = () => {
    const visible = state.in3D ? $('grid').checked : state.grid;
    state.referenceGrid = !visible || !state.referenceGrid;
    if (state.in3D && !$('grid').checked) $('grid').click();
    if (!state.in3D && !state.grid) $('toggleGrid').click();
    render();
    editor.refresh();
    if (state.in3D) state.preview.redraw();
    editor.flash(state.referenceGrid ? '放大可见半格对照线' : '已隐藏对照线');
  };
  $('orbitMode').onclick = () => {
    state.preview?.edit(false);
    editor.inspector?.activate('view');
  };
  const database = attachItemBrowser(editor, available);
  const categories = ['全部', ...new Set(catalogue.map((spec) => spec.group))];
  for (const name of categories) {
    const el = document.createElement('option');
    el.value = name;
    el.textContent = name;
    $('category').append(el);
  }
  $('category').onchange = renderLibrary;
  function renderLibrary() {
    const category = $('category').value || '全部';
    const grid = $('catalogue');
    grid.replaceChildren();
    const samples = ['hab:1515', 'hab:1516', 'hab:1550'].map((id) => ({
      ...definitions.get(id),
      group: '基础家具',
    }));
    const plants = habitatSymbols
      .filter((spec) => spec.plant)
      .map((spec) => ({ ...spec, group: '植物' }));
    for (const spec of [...catalogue, ...samples, ...plants]) {
      if (category !== '全部' && category !== spec.group) continue;
      const b = document.createElement('button');
      b.innerHTML =
        itemIcon(spec) +
        '<span>' +
        spec.name +
        '</span><span class="dimensions">' +
        spec.w +
        ' × ' +
        spec.d +
        '</span>';
      b.title = spec.name + ' · ' + spec.w + ' × ' + spec.d + ' 格';
      b.title += ' · 负荷 ' + (spec.loadValue ?? '未计');
      if (tableSurface(spec)) b.title += ' · 可布置台面';
      if (spec.fineRaw) b.title += ' · 可放到台面';
      b.setAttribute('data-item', spec.id);
      b.onclick = () => {
        if (!available()) return;
        if (spec.id === 'custom') {
          $('customSpec').open = true;
          $('itemName').focus();
          return;
        }
        placement.choose(spec.id);
      };
      grid.append(b);
    }
  }
  const structureTools = [
    ['woodBridge', 'bridge', 'wood'],
    ['stoneBridge', 'bridge', 'stone'],
    ['woodRamp', 'ramp', 'wood'],
    ['stoneSteps', 'ramp', 'stone'],
    ['logBridge', 'bridge', 'log'],
    ['teakBridge', 'bridge', 'teak'],
    ['fluoriteSteps', 'ramp', 'fluorite'],
    ['logRamp', 'ramp', 'log'],
    ['grassRamp', 'ramp', 'grass'],
  ];
  for (const [id, kind, style] of structureTools)
    $(id).onclick = () => {
      if (available()) placement.chooseStructure(kind, style);
    };
  let modelSource, modelKind;
  function renderModel({ kind, id, style }) {
    const menu = $('structureModel'),
      styles = $('structureStyle');
    if (modelSource !== gameItems || modelKind !== kind) {
      modelSource = gameItems;
      modelKind = kind;
      menu.replaceChildren();
      styles.replaceChildren();
      function choice(target, value, label) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        target.append(option);
      }
      for (const [value, label] of Object.entries(structureStyles[kind]))
        choice(styles, value, label);
      choice(menu, '', '通用 · 未计负荷');
      const models = gameItems.filter((row) => row.facilityKind === kind);
      for (const row of models) choice(menu, row.id, row.name);
      $('structureModelRow').hidden = !models.length;
    }
    menu.value = id ?? '';
    styles.value = style;
  }
  let libraryReady = false;
  function renderItemSize(item) {
    const label = $('itemSize');
    const size = dimensions(item).join(' × ') + ' 格 · ' + item.turn * 90 + '°';
    if (label.textContent !== size) label.textContent = size;
  }
  function renderStructureGuide(draft) {
    const { kind, turn, id, d } = draft.item;
    const bridge = kind === 'bridge';
    renderItemSize(draft.item);
    const plaza = !bridge && !draft.problem && plazaLanding(draft.item, editor.island.lots);
    const guide =
      (draft.marker ? '确认后替换此段标记 · ' : '') +
      (id ? styleName(draft.item) + '示意 · ' : '') +
      (bridge
        ? (turn % 2 ? '东西向' : '南北向') +
          (draft.autoLength && (!draft.point || draft.problem)
            ? ' · 指向水面或干沟，按 E 转向。自动匹配 3–6 格净跨，桥头各搭岸半格。'
            : ' · 总长 ' + d + ' 格，净跨 ' + (d - 1) + ' 格。桥头各搭岸半格，可跨水面或干沟。') +
          (draft.item.style === 'teak' ? '占地框水平，桥面中段抬高半格。' : '')
        : '向' +
          ['北', '东', '南', '西'][turn] +
          '上坡 · ' +
          (plaza
            ? '已对齐广场和友邻中心外沿 · 低处 2.5 格，坡顶搭半格草皮'
            : '低处 2.5 格，坡顶搭高一层干地半格'));
    const label = $('structureGuide');
    if (label.textContent !== guide) label.textContent = guide;
  }
  function renderItems() {
    const draft = state.placement,
      library = state.mode === 'items';
    $('itemLibrary').hidden = !library;
    $('itemTitle').textContent = library ? '物品库' : '移动物品';
    const count = editor.map
      .sheet()
      .items.reduce((n, o) => n + 1 + (o.top?.length ?? 0), editor.map.sheet().structures.length);
    $('itemCount').textContent = '已放置 ' + count + ' 件';
    database.render(draft, library);
    $('itemSelection').hidden = !draft;
    const crossing = isStructure(draft?.item);
    $('structureSize').hidden = !crossing;
    for (const [id, kind, style] of structureTools) {
      const on = draft?.item.kind === kind && draft.item.style === style;
      $(id).classList.toggle('on', on);
      $(id).setAttribute('aria-pressed', String(on));
    }
    if (crossing) {
      const { kind, w, d } = draft.item;
      renderModel(draft.item);
      const width = measuredWidth(draft.item.style);
      $('autoBridgeWidth').hidden = kind !== 'bridge' || !!width;
      $('structureWidth').value = !width && draft.autoWidth ? 'auto' : String(w);
      $('structureWidth').disabled = !!width;
      $('structureWidth').title = width ? styleName(draft.item) + '固定宽度 ' + width + ' 格' : '';
      $('structureLength').value = draft.autoLength ? 'auto' : String(d);
      $('structureSpan').hidden = kind !== 'bridge';
      renderStructureGuide(draft);
    }
    $('itemMessage').classList.toggle('error', !!draft?.problem);
    $('itemMessage').textContent = draft?.problem || '';
    const issues = draft ? [] : placement.reviewItems();
    const review = $('reviewItem');
    review.hidden = !issues.length;
    review.onclick = null;
    if (issues.length) {
      let next = 0;
      review.textContent = '查看占地冲突（' + issues.length + ' 件）';
      review.onclick = () => {
        if (!available()) return;
        const { item, problem } = issues[next];
        const [w, d] = dimensions(item);
        if (state.in3D) {
          state.preview.frame(
            shiftedBounds([item.x - 5, item.x + w + 4, item.z - 5, item.z + d + 4], FLOOR_OFFSET),
          );
        } else {
          if (state.tool === 3) editor.changeTool(0);
          editor.center(item, true);
        }
        const name = isStructure(item)
          ? structureName(item)
          : item.name || definitions.get(item.id).name;
        $('itemMessage').textContent =
          next +
          1 +
          ' / ' +
          issues.length +
          '　' +
          name +
          ' · X ' +
          item.x +
          '　Z ' +
          item.z +
          '。' +
          problem +
          '。';
        $('itemMessage').classList.toggle('error', true);
        review.textContent = issues.length > 1 ? '下一件' : '定位';
        next = (next + 1) % issues.length;
        $('drawer').classList.remove('open');
      };
    }
    if (draft) {
      const { item, index } = draft;
      $('editTable').hidden = crossing || !tableSurface(definitions.get(item.id));
      $('editTableLabel').textContent =
        '布置台面' + (item.top ? ' · ' + item.top.length + ' 件' : '');
      $('itemLabel').textContent = crossing
        ? structureName(item)
        : item.name || definitions.get(item.id).name;
      $('itemLoad').textContent = selectionLoad([item]);
      if (!crossing) renderItemSize(item);
      $('collectItem').disabled = index < 0 || !!draft.replacing;
      $('placeItem').textContent = draft.marker
        ? '转换 F'
        : draft.replacing || (crossing && index >= 0)
          ? '确认 F'
          : '放置 F';
    }
    if (library && !libraryReady) {
      renderLibrary();
      libraryReady = true;
    }
    for (const b of buttons('catalogue')) {
      const on = draft?.item.id === b.dataset.item;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }
  function previewTip(tip, kind) {
    $('buildNote').hidden = !tip;
    $('operationTip').textContent = tip || '';
    $('operationExample').innerHTML = tip && kind ? operationExample(kind, state.action) : '';
  }
  function materialGrid(tool, operation) {
    const { mode, action, surface, absolute, colors } = state;
    const grid = $('swatches'),
      mountain = mode === 'mountain',
      road = mode === 'road',
      trim = action === 'trim';
    const stamp = road && surface === 'stamp',
      zone = road && surface === 'zone';
    const drawing = tool.pen !== undefined && !operation.eraser;
    const focus = [...grid.children].indexOf(document.activeElement);
    $('activePen').textContent = tool.label;
    $('nextAction').textContent =
      tool.pen === undefined
        ? ''
        : operation.eraser && mountain
          ? '恢复原高度'
          : strokeTitle(operation);
    $('toolSummary').classList.toggle('erasing', operation.eraser || action === 'clear');
    const selected = mountain ? colors[1] : zone ? colors[0] : stamp ? state.pattern : state.paving;
    const entries = mountain
      ? levels.map((v, i) => [gameLevel(i), v])
      : zone
        ? palette
        : stamp
          ? prints.map((v, i) => [v, i === 7 ? '#ff82aa' : '#f6cb85'])
          : surfaces;
    grid.hidden = trim || mode === 'river' || (mountain && (!absolute || action !== 'draw'));
    grid.replaceChildren();
    grid.classList.toggle('heights', mountain);
    grid.classList.toggle('finishes', road && !zone);
    if (!grid.hidden)
      entries.forEach(([label, color], i) => {
        if (!i && road && !zone) return;
        const button = document.createElement('button');
        button.innerHTML =
          mountain || zone
            ? materialKey(i, label, color, mountain)
            : stamp
              ? printIcon(i, label)
              : roadIcon(i, label, color);
        if (zone && i === 3) button.title = '切换到河流模式挖河';
        if (road && surface === 'road' && plantable(i)) {
          button.title = label + ' · 可种植';
          button.setAttribute('aria-label', button.title);
          button.innerHTML +=
            '<svg class="sprout" viewBox="0 0 16 16" aria-hidden="true"><path d="M7 15v-5C2 10 1 7 1 4Q6 4 8 8Q9 2 15 2Q15 10 9 10V15Z"/></svg>';
        }
        const on = drawing && action === 'draw' && i === selected;
        button.classList.toggle('on', on);
        button.setAttribute('aria-pressed', String(on));
        button.onclick = () => {
          if (!available()) return;
          if (zone && i === 3) {
            chooseMode('river');
            return;
          }
          if (mountain || zone) state.colors[state.layer] = i;
          else if (stamp) state.pattern = i;
          else state.paving = i;
          state.action = 'draw';
          activate();
        };
        grid.append(button);
      });
    if (zone && !trim && !state.in3D)
      grid.append(sampleButton(document, () => editor.changeTool(6)));
    if (focus >= 0 && !grid.hidden) grid.children[focus]?.focus({ preventScroll: true });
    const clear = action === 'clear' || operation.eraser;
    const tip = trim
      ? mode === 'river'
        ? 'bank'
        : mountain
          ? 'trim'
          : 'roadTrim'
      : mode === 'river'
        ? clear
          ? 'water'
          : 'river'
        : mountain
          ? clear
            ? 'lower'
            : absolute
              ? null
              : 'mountain'
          : stamp && clear
            ? 'stamp'
            : clear && !zone
              ? 'road'
              : null;
    let note = tips[tip];
    if (mountain && !grid.hidden) {
      const base = requiredBase(selected);
      note = base
        ? '要建到第 ' + gameLevel(selected) + ' 层，周围八格不能低于第 ' + gameLevel(base) + ' 层。'
        : selected === 0
          ? '第 1 层会削平山体。'
          : '平地上可直接建到第 4 层。';
    }
    if (zone && action === 'draw' && selected === 10)
      note = '右击标记可预览转为桥梁或坡道，再选款式。也可直接从物品库放置。';
    if (mountain && operation.eraser) {
      previewTip(
        $('original').checked ? '擦除手绘层高，恢复底图高度。' : '擦除手绘层高，恢复第 1 层平地。',
      );
    } else previewTip(note, grid.hidden ? mode : null);
  }
  function render() {
    editor.inspector?.syncView();
    const { mode, action, surface } = state;
    const orbit = inOrbit(),
      items = mode === 'items' || action === 'move',
      road = mode === 'road';
    const single = items || action === 'trim';
    const floor = usesFloor(state);
    $('gridName').textContent = gridNames[+floor];
    $('gridName').classList.toggle('floor', floor);

    $('gridName').setAttribute('aria-label', gridNames[+floor] + ' · 切换半格对照线');
    $('gridName').title =
      (floor ? '物品按半格移动，路面按整格铺设' : '山体和河流用地形格') + '。点击切换半格对照线';
    document.body.classList.toggle('item-tool', items);
    const brush = buttons('toolbox')[0];
    if (brush) {
      brush.title = items ? '选择和放置 (B)' : '画笔 (B)';
      brush.setAttribute('aria-label', items ? '选择和放置' : '画笔');
    }
    select('layers', orbit ? -1 : modes.indexOf(mode));
    select('quick3', state.draft ? -1 : orbit ? 0 : modes.indexOf(mode) + 1);
    $('orbitMode').classList.toggle('on', orbit);
    $('orbitMode').setAttribute('aria-pressed', String(orbit));
    $('orbitTip').hidden = !orbit;
    $('surfaces').hidden = orbit || !road;
    select('surfaces', single ? -1 : types.indexOf(surface));
    $('altitude').hidden = orbit || mode !== 'mountain';
    $('buildActions').hidden = orbit || mode === 'items';
    $('widthRow').hidden = single || state.in3D || $('brush').disabled;
    $('objects').hidden = orbit || !items;
    $('materials').hidden = orbit || items;
    $('draw3').hidden = !state.in3D || orbit || single;
    editor.circle.render();
    const tool = state.in3D ? pens[state.preview?.pen() ?? 0] : mapTools[state.tool];
    const operation = strokeOperation(state, tool.pen);
    const fixedHeight = mode === 'mountain' && action === 'draw' && state.absolute;
    const labels = [...(actions[road ? surface : mode] || []), '修边', '移动物品'];
    const heightOn = fixedHeight && !operation.eraser && tool.pen !== undefined;
    $('altitude').classList.toggle('on', heightOn);
    $('altitude').setAttribute('aria-pressed', String(heightOn));
    $('heightTarget').textContent = heightOn
      ? '第 ' + gameLevel(state.colors[1]) + ' 层'
      : '1–8 层';
    buttons('buildActions').forEach((b, i) => {
      if (mode === 'items') return;
      b.innerHTML = icon(['plus', 'minus', 'trim', 'move'][i]) + labels[i];
      b.title = labels[i] + ' (Shift+' + (i + 1) + ')';
    });
    const selected =
      tool.pen === undefined || heightOn
        ? -1
        : operation.eraser
          ? mode === 'mountain'
            ? -1
            : commands.indexOf('clear')
          : commands.indexOf(action);
    select('buildActions', selected);
    if (!orbit) {
      if (items) renderItems();
      else materialGrid(tool, operation);
    }
    const trimHint =
      mode === 'river'
        ? '单击外角切换直角和斜边'
        : mode === 'road'
          ? '点外角修圆弧　两边各满 2 格可修斜边'
          : '点高处的外角或内角　直角 → 圆弧 → 斜边 → 直角';
    if (state.tool === 0 && !state.in3D && !items) {
      $('hint').textContent = action === 'trim' ? trimHint : '拖动绘制　按 [ 或 ] 调整笔宽';
    }
    if (state.in3D) {
      $('scene').classList.toggle('selecting-item', !orbit && items && !state.placement);
      if (!orbit && action === 'trim') $('hint3').textContent = trimHint;
    }
  }
  return { render, renderStructureGuide, chooseMode, chooseSurface, chooseAction, commands };
}
