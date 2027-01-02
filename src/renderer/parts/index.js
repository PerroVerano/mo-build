import { placePopup } from '../ui/menus.js';
import { habitats, summary } from '../../core/habitats/catalog.js';
import { entries } from '../../core/habitats/check.js';
import { attachHabitatEditor } from './habitat-editor.js';
import { lockAt } from '../../core/layers.js';
import { cellAt } from '../../core/grid.js';
import { builtins } from '../../core/library.js';
import { writePart, filename, uniqueName } from '../../core/project.js';
import {
  boxOf,
  ownerAt,
  checkSite,
  capturePart,
  hasContent,
  partOf,
  detachPart,
  removePart,
} from '../../core/components.js';
import { checkNewPart } from '../../core/part-capture.js';
import { creditTitle, localCreations } from '../credits.js';
import { control } from '../controls.js';
import { partThumbnail } from './visual.js';
import { attachPartPlacement } from './placement.js';

const dragFormat = 'application/x-mobuild-part';
export function attachPartUI(editor) {
  const {
    $,
    document,
    state,
    island,
    projects,
    requestName,
    confirmRemoval,
    flash,
    mark,
    refresh,
  } = editor;
  const { owns, register } = localCreations(editor.window);
  const samples = builtins(editor.reference.shapes);
  const designs = samples.filter((p) => p.habitat);
  const ordinary = samples.filter((p) => !p.habitat);
  $('habitatCount').textContent = designs.length;
  const placement = attachPartPlacement(editor);
  attachHabitatEditor(editor, placement, chosen);
  const { begin, focus } = placement;
  let activeLibrary, signature, selectionSignature, menuPart, dragged;

  function partTitle(name, part) {
    return creditTitle(name, part) + (owns(part) ? '' : '\n名称和署名只读');
  }
  function exportHint(part) {
    return owns(part) ? '导出时可以填写作者和来源' : '保留原名、作者和来源导出';
  }
  function download(part) {
    if (!part || projects.blocked()) return;
    return owns(part) ? editor.requestPartExport(part, writeFile) : writeFile(part);
  }
  async function writeFile(part) {
    try {
      const blob = new Blob([writePart(part)], { type: 'application/json' });
      if (await editor.download(blob, '莫建-' + filename(part.name) + '.mopart'))
        flash('已导出「' + part.name + '」');
    } catch (error) {
      flash('导出组件失败。' + error.message);
    }
  }

  function showMenu(part, anchor, local) {
    if (projects.blocked()) return;
    menuPart = part;
    $('partMenuName').textContent = part.name;
    $('renamePart').hidden = !local || !owns(part);
    $('exportPart').title = exportHint(part);
    $('deletePart').hidden = !local;
    const pop = $('partMenu');
    const r = anchor.getBoundingClientRect();
    pop.showPopover();
    placePopup(pop, r.right + 5, r.top);
  }
  function transfer(part) {
    if (projects.blocked()) return;
    const destinations = projects.tabs.filter((t) => t !== state.tab);
    const list = $('destinations');
    list.replaceChildren();
    $('shareInfo').textContent = '将「' + part.name + '」复制到哪个项目的组件库？';
    for (const tab of destinations) {
      const { data } = tab;
      const row = control(
        document,
        'map',
        data.name,
        () => {
          if (projects.blocked() || !projects.tabs.includes(tab)) return;
          $('shareDialog').close();
          projects.switchTo(tab);
          try {
            const copy = structuredClone(part);
            if (owns(copy)) copy.name = uniqueName(copy.name, data.library);
            const entry = projects.keepPart(copy);
            editor.partUI.imported(entry);
            flash('已复制到「' + data.name + '」的组件库');
          } catch (err) {
            flash('复制失败。' + err.message);
          }
        },
        data.name,
      );
      const detail = document.createElement('small');
      detail.textContent = data.boards[data.active].name + ' · ' + (tab.handle?.name || '未保存');
      row.lastChild.append(detail);
      list.append(row);
    }
    $('shareDialog').showModal();
  }
  $('sendPart').onclick = () => transfer(menuPart);
  $('sendInstance').onclick = () => {
    const box = chosen();
    if (box) transfer(partOf(state.board.plan, box));
  };
  $('insertPart').onclick = () => begin(menuPart);
  $('exportPart').onclick = () => download(menuPart);
  $('renamePart').onclick = () => {
    const entry = menuPart;
    if (!owns(entry) || !state.project.library.includes(entry)) return;
    requestName('重命名组件', entry.name, (name) => {
      if (name === entry.name) return;
      entry.name = uniqueName(name, state.project.library);
      mark();
    });
  };
  $('deletePart').onclick = () => {
    const entry = menuPart;
    confirmRemoval(
      '从组件库删除「' + entry.name + '」？',
      '已放置的组件会保留。删除后无法撤销。',
      () => {
        const library = state.project.library;
        const i = library.indexOf(entry);
        if (i >= 0) {
          library.splice(i, 1);
          mark();
        }
      },
    );
  };
  function tile(part, local) {
    const wrap = document.createElement('div');
    wrap.className = 'part-tile';
    const thumb = document.createElement('canvas');
    thumb.width = 196;
    thumb.height = 136;
    partThumbnail(thumb, part);
    const b = control(document, null, '放置 ' + part.name, () => begin(part), part.name);
    b.prepend(thumb);
    const size = document.createElement('small');
    const design = habitats.get(part.habitat);
    if (design) {
      wrap.dataset.habitat = design.id;
      size.textContent = design.site + ' · ' + design.size + '×' + design.size;
    } else size.textContent = part.w + ' × ' + part.d;
    const info = partTitle(part.name, part);
    b.title = [info, design && summary(design), '点选后移动鼠标预览，单击画布放置']
      .filter(Boolean)
      .join('\n');
    b.setAttribute('aria-description', b.title);
    b.append(size);
    b.draggable = true;
    b.ondragstart = (e) => {
      if (projects.blocked()) {
        e.preventDefault();
        return;
      }
      dragged = part;
      e.dataTransfer.effectAllowed = 'copy';
      e.dataTransfer.setData(dragFormat, 'part');
    };
    b.ondragend = () => {
      dragged = null;
    };
    const more = control(document, 'more', part.name + ' 操作', () => showMenu(part, more, local));
    more.title = partTitle(part.name + ' 操作', part);
    more.setAttribute('aria-haspopup', 'true');
    wrap.oncontextmenu = (e) => {
      e.preventDefault();
      showMenu(part, more, local);
    };
    wrap.append(b, more);
    return wrap;
  }
  $('board').ondragover = $('scene').ondragover = (e) => {
    if (dragged && !projects.blocked() && e.dataTransfer.types.includes(dragFormat)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };
  $('board').ondrop = $('scene').ondrop = (e) => {
    if (!dragged || projects.blocked() || !e.dataTransfer.types.includes(dragFormat)) return;
    e.preventDefault();
    e.stopPropagation();
    const { left, top } = e.currentTarget.getBoundingClientRect();
    const u = e.clientX - left,
      v = e.clientY - top;
    const target = state.in3D
      ? state.preview.paintControls.partPoint(u, v)
      : cellAt(...editor.map.worldAt(u, v));
    if (target) begin(dragged, null, target);
    else flash('请把组件拖到岛上');
    dragged = null;
  };
  function normalLibrary() {
    $('findPart').value = '';
    $('onlyHabitats').setAttribute('aria-pressed', 'false');
    $('habitatFilter').value = '';
  }
  function habitatMatches(part, filter, search) {
    const d = habitats.get(part.habitat);
    const title = [part.name, part.author].join(' ').toLowerCase();
    if (!d) return search.split(/\s+/).every((term) => title.includes(term));
    const stars = ['', '一星', '二星', '三星'][d.stars];
    if (filter && ![d.group, d.site, stars].includes(filter)) return false;
    const words = [
      title,
      d.name,
      d.id,
      d.group,
      stars,
      d.stars + '星',
      summary(d),
      ...d.requirements.flatMap((r) => [r.label, r.match]),
      ...entries(part).map((e) => e.spec.name),
    ]
      .join(' ')
      .toLowerCase();
    return search.split(/\s+/).every((term) => words.includes(term));
  }
  function renderLibrary() {
    const { library } = state.project;
    if (activeLibrary !== library) {
      normalLibrary();
      signature = null;
      activeLibrary = library;
    }
    const search = $('findPart').value.trim().toLowerCase();
    const only = $('onlyHabitats').getAttribute('aria-pressed') === 'true';
    const filter = $('habitatFilter').value;
    const key = JSON.stringify([
      search,
      only,
      filter,
      library.map(({ name, author, sourceUrl, creationId }) => [
        name,
        author,
        sourceUrl,
        creationId,
      ]),
    ]);
    if (key === signature) return;
    signature = key;
    for (const [target, parts] of [
      ['builtins', ordinary],
      ['habitatParts', designs],
      ['localParts', library],
    ]) {
      const matches = parts.filter((p) =>
        habitatMatches(p, parts === designs ? filter : '', search),
      );
      if (parts === designs) {
        $('foundHabitats').textContent = matches.length;
        $('habitatLibrary').hidden = !matches.length && !filter && !only;
      } else $(target).parentElement.hidden = only || !matches.length;
      $(target).replaceChildren(...matches.map((p) => tile(p, parts === library)));
    }
    $('noParts').hidden =
      !$('builtinLibrary').hidden ||
      !$('projectLibrary').hidden ||
      !!$('habitatParts').childElementCount;
    $('findPart').placeholder = only ? '名称、物品、生物或友邻' : '搜索组件、小栖地或作者';
    $('localParts').closest('.library-scroll').scrollTop = 0;
  }
  $('findPart').oninput = renderLibrary;
  $('onlyHabitats').onclick = () => {
    const only = $('onlyHabitats').getAttribute('aria-pressed') === 'true';
    normalLibrary();
    if (!only) $('onlyHabitats').setAttribute('aria-pressed', 'true');
    renderLibrary();
  };
  $('habitatFilter').onchange = () => {
    if ($('habitatFilter').value) $('onlyHabitats').setAttribute('aria-pressed', 'true');
    renderLibrary();
  };
  function keep(part, created = false) {
    if (projects.blocked()) return;
    function add(entry) {
      normalLibrary();
      const stored = projects.keepPart(entry);
      flash('「' + stored.name + '」已存入组件库');
      editor.showDock(true, 'library');
    }
    // An imported instance goes straight back into the library with the
    // original name, even when no author was supplied or the name is taken.
    if (!created && !owns(part)) {
      try {
        add(part);
      } catch (error) {
        flash(error.message);
      }
      return;
    }
    requestName(
      '存入组件库',
      uniqueName(part.name, state.project.library),
      (name) => {
        const entry = { ...part, name: uniqueName(name, state.project.library) };
        const persisted = !created || register(entry);
        add(entry);
        if (!persisted) flash('无法保存创建记录。请在关闭页面前导出并署名。');
      },
      '存入组件库',
    );
  }
  $('capturePart').onclick = () => {
    if (projects.blocked()) return;
    editor.placement.reset();
    if (state.in3D) editor.switchMode(false);
    state.selecting = 'part';
    state.measure = state.hover = null;
    $('selectionTitle').textContent = '框选创建组件（地形格）';
    $('regionBar').hidden = false;
    document.body.classList.add('selecting');
    refresh();
  };
  function finishCapture(bounds) {
    state.selecting = false;
    state.hover = null;
    document.body.classList.remove('selecting');
    $('regionBar').hidden = true;
    refresh();
    if (!bounds) return;
    const [a, b, l, u] = bounds;
    const box = { x: a, z: u, w: b - a + 1, d: u - l + 1 };
    try {
      checkSite(island, box);
      const page = state.board.plan;
      const same = page.instances.find(
        (p) => p.x === a && p.z === u && p.w === box.w && p.d === box.d,
      );
      if (same) return keep(partOf(page, same));
      const origin = checkNewPart(state.board, box, owns);
      const part = capturePart(page, box, '新组件', $('original').checked ? island.shapes : null);
      if (!hasContent(part)) throw Error('选区是空的，框住要保存的地形、路面或物品');
      if (origin) keep({ ...part, ...origin });
      else keep(part, true);
    } catch (e) {
      flash('无法创建组件。' + e.message);
    }
  }

  function chosen() {
    return state.board.plan.instances.find((box) => box.id === state.selectedPart);
  }
  function revealSelection() {
    if (!chosen()) return;
    editor.showDock(true, 'placed');
    $('instances').querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }
  function select(box, reveal = true) {
    if (projects.blocked()) return;
    if (box) editor.placement.reset();
    state.selectedPart = box?.id ?? null;
    editor.tools();
    renderSelection();
    if (box && reveal) revealSelection();
    if (state.in3D) state.preview.redraw();
  }
  function pick(point, reveal = true) {
    const p = point.world ? cellAt(...point.world) : point;
    const box = ownerAt(state.board.plan, p.x, p.z);
    if (box || state.selectedPart) select(box, reveal);
    return !!box;
  }
  function renderSelection() {
    const list = state.board.plan.instances;
    const key = JSON.stringify([
      state.selectedPart,
      list.map(({ id, name, x, z, w, d, turn, habitat, author, sourceUrl, creationId }) => [
        id,
        name,
        x,
        z,
        w,
        d,
        turn,
        habitat,
        author,
        sourceUrl,
        creationId,
      ]),
    ]);
    if (selectionSignature === key) return;
    selectionSignature = key;
    editor.dockSections.instances(list.length);
    $('instanceCount').textContent = list.length;
    $('usedSpace').textContent = list.length
      ? list.reduce((s, b) => s + b.w * b.d, 0).toLocaleString() + ' 格'
      : '';
    const selected = chosen();
    $('selectedActions').hidden = !selected;
    $('renameInstance').hidden = !owns(selected);
    $('editHabitat').hidden = !selected?.habitat;
    $('exportInstance').title = exportHint(selected);
    const rows = list.map((box) => {
      const { id, x, z, w, d, name } = box;
      const summary = name + ' · X ' + x + ' Z ' + z + ' · ' + w + ' × ' + d;
      const b = control(document, 'part', partTitle(summary, box), () => select(box), name);
      b.ondblclick = () => focus(box);
      b.dataset.instance = id;
      const loc = document.createElement('small');
      loc.textContent = x + ', ' + z;
      b.append(loc);
      b.classList.toggle('on', id === state.selectedPart);
      b.setAttribute('aria-pressed', String(id === state.selectedPart));
      return b;
    });
    $('instances').replaceChildren(...rows);
    if (list.length) $('instances').querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }
  function moveSelected(target) {
    const box = chosen();
    if (box) begin(partOf(state.board.plan, box), box, target);
  }
  function editInstance(detach) {
    const box = chosen();
    if (!box || projects.blocked()) return;
    const locked = lockAt(state.board.stack, 'instances', box.id);
    if (locked) return flash(locked);
    const before = state.board.plan;
    try {
      const plan = detach
        ? detachPart(before, box.id)
        : removePart(island, before, box.id, $('original').checked);
      state.board.plan = plan;
      if (!editor.commit(before, detach ? 'detach' : 'part', (detach ? '拆开' : '移除') + box.name))
        return;
      state.selectedPart = null;
      state.history.recent = boxOf(box);
      editor.tools();
      if (state.in3D) state.preview.sync(false);
      flash(detach ? '组件已拆开，可逐格编辑' : '已移除组件，原有布局已恢复');
    } catch (e) {
      flash((detach ? '无法拆开组件。' : '无法移除组件。') + e.message);
    }
  }
  $('detachPart').onclick = () => editInstance(true);
  $('removePart').onclick = () => editInstance(false);
  $('locatePart').onclick = () => {
    editor.hideOverlay();
    focus(chosen());
  };
  $('renameInstance').onclick = () => {
    const box = chosen();
    if (!owns(box)) return;
    const locked = lockAt(state.board.stack, 'instances', box.id);
    if (locked) return flash(locked);
    requestName('重命名组件', box.name, (name) => {
      if (name === box.name) return;
      const before = editor.snapshot();
      box.name = name;
      editor.commit(before, 'part', '组件改名 · ' + name);
      if (state.in3D) state.preview.redraw();
    });
  };
  $('movePart').onclick = () => moveSelected();
  $('copyPart').onclick = () => {
    const box = chosen();
    if (box) begin(partOf(state.board.plan, box));
  };
  $('keepInstance').onclick = () => {
    const box = chosen();
    if (box) keep(partOf(state.board.plan, box));
  };
  $('exportInstance').onclick = () => {
    const box = chosen();
    if (box) return download(partOf(state.board.plan, box));
  };

  function render() {
    renderSelection();
    renderLibrary();
    const busy = !!state.draft;
    $('sendPart').hidden = $('sendInstance').hidden = projects.tabs.length < 2;
    for (const node of document.querySelectorAll(
      '.documents,#projectDock,#toolbox,#quick3,.actions,#history,.rail-extra',
    ))
      node.inert = busy;
  }
  return {
    render,
    samples,
    menuPart: () => menuPart,
    chosen,
    select,
    pick,
    revealSelection,
    moveSelected,
    clear: () => select(null),
    finishCapture,
    ...placement,
    imported(entry) {
      editor.dockSections.reveal('library');
      normalLibrary();
      renderLibrary();
      begin(entry);
    },
  };
}
