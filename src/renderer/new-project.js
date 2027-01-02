import { createIsland, fresh, heightMarker, heightSource, N } from '../core/island.js';
import { calibrateInterior, importSnapshot } from '../core/terrain.js';
import { residentialLayout, uniqueName } from '../core/project.js';
import { randomTerrain } from '../core/random-terrain.js';
import { attachHousePreview } from './house-preview.js';
import { attachLayoutReview } from './import/review.js';
import { readTerrainFiles } from './terrain-files.js';
import { attachCacheGuide } from './cache-guide.js';
import { fileMessage } from './files.js';
import { drawOverview } from './map/navigator.js';

function preview(canvas, island, original, plan = fresh()) {
  const ctx = canvas.getContext('2d');
  const [x, a, z, b] = island.bounds[0];
  const scale = Math.min(canvas.width / (a - x + 13), canvas.height / (b - z + 13));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#244e65';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(
    scale,
    0,
    0,
    scale,
    canvas.width / 2 - scale * ((x + a + 1) / 2 - 321),
    canvas.height / 2 - scale * (311 - (z + b + 1) / 2),
  );
  drawOverview(ctx, island, plan, 0, original);
}

function summary(terrain) {
  const counts = [0, 0, 0];
  for (let i = 0; i < N; i++)
    if (terrain.shapes[3 * i] === 3) counts[heightMarker(terrain.sources[i])]++;
  const total = counts[0] + counts[1] + counts[2];
  const [land, corner, estimate, pending] = [total, ...counts].map((n) =>
    n.toLocaleString('zh-CN'),
  );
  let result =
    '内陆 ' + land + ' 格 · 角点 ' + corner + ' · 推算 ' + estimate + ' · 待定 ' + pending;
  if (terrain.ignoredRoads) result += '。已跳过 ' + terrain.ignoredRoads + ' 格未知铺装';
  return result;
}

export function attachNewProject(editor, accept) {
  const { $, projects, reference } = editor;
  $('welcomeImportVersion').textContent = $('importVersion').textContent;
  attachCacheGuide(editor);
  $('importFeedback').onclick = () => {
    $('importFeedbackDialog').showModal();
    $('importFeedbackNotice').scrollTop = 0;
  };
  const dialog = $('projectDialog'),
    form = $('projectForm'),
    random = $('randomOption'),
    option = $('importOption');
  const native = editor.window.moDesktop?.readTerrain;
  const status = $('terrainStatus'),
    useInterior = $('applyInterior');
  const actions = ['readGame', 'pickCache', 'pickTerrain'];
  const review = attachHousePreview(editor, redraw);
  const layout = attachLayoutReview(editor, redraw);
  let generated,
    pending,
    original,
    island,
    sourceTable,
    request = 0,
    warnings = [];

  function update() {
    $('rerollTerrain').hidden = !random.checked;
    $('terrainDetails').hidden = !option.checked;
    $('cacheGuide').hidden = !option.checked;
    $('importFeedback').hidden = !option.checked;
    $('createProject').disabled = option.checked && !pending;
    $('terrainPreview').hidden = !pending;
    $('terrainPlaceholder').hidden = !!pending;
    $('terrainResult').hidden = !$('terrainFilename').textContent;
    $('interiorChoice').hidden = !original?.inlandMatch;
    $('terrainMethod').textContent = !pending
      ? ''
      : pending.calibrated
        ? pending.inlandMatch
          ? '已沿用 V2 内陆校准'
          : '匹配 V2 校准数据'
        : sourceTable?.survey?.measured && sourceTable.survey.supports
          ? '按地形支撑点换算'
          : '按文件换算';
  }
  function message(text, error = false) {
    status.textContent = text;
    status.classList.toggle('error', error);
    update();
  }
  function clear(name = '', source = '') {
    request++;
    pending = original = island = sourceTable = null;
    review.clear();
    layout.clear();
    useInterior.checked = false;
    warnings = [];
    $('terrainFilename').textContent = name;
    for (const id of actions) $(id).setAttribute('aria-pressed', String(id === source));
  }
  function reset() {
    clear();
    message(
      native
        ? '只读本机缓存，预览地形、住宅和布局。找不到游戏时可手动选择缓存文件。'
        : '请选择同时包含 SceneCache、BlockTerrainInfo 和 Navmesh 的上级文件夹。',
    );
  }
  function redraw() {
    if (island) preview($('terrainPreview'), island, true, layout.refresh(review.items()));
  }
  function render() {
    if (!original) return;
    pending = useInterior.checked ? calibrateInterior(original, reference) : original;
    island = createIsland(pending.shapes, pending.sources);
    const notes = [summary(pending), ...warnings];
    const bridgeWater = pending.sources.filter(
      (source) => source === heightSource.bridgeWater,
    ).length;
    if (bridgeWater) notes.push('根据两侧水面推算了桥下 ' + bridgeWater + ' 格，请核对');
    const { houses, survey } = sourceTable;
    if (houses) {
      const sites = residentialLayout(island, houses);
      review.show(island, sites);
      if (sites.skipped) notes.push('地基或占地冲突，已跳过 ' + sites.skipped + ' 栋');
      else if (!sites.accepted.length) notes.push('未识别到可导入的住宅');
    }
    if (survey && !survey.farmKnown && survey.plants.some((p) => p.kind === 'low'))
      notes.push('缺少农田数据，选择植物前请核对地块');
    if (survey && !survey.bankKnown) notes.push('缺少河岸标记，未推算桥位');
    if (survey?.bridges.length || survey?.ramps?.length)
      notes.push('请在「核对布局与变化」中确认桥坡方向和宽度');
    layout.show(island, sourceTable, pending);
    redraw();
    message(notes.join('。'));
  }
  async function stage(source, name, load) {
    clear(name, source);
    const ticket = request,
      current = () => ticket === request && dialog.open;
    option.checked = true;
    message('正在核对场景、坐标和层高…');
    try {
      const table = await load();
      if (!current()) return;
      if (!table) return reset();
      const { terrain, survey } = await importSnapshot(table, reference);
      if (!current()) return;
      original = terrain;
      sourceTable = { houses: table.houses, survey };
      warnings = table.warnings;
      render();
    } catch (err) {
      if (!current()) return;
      clear(name, source);
      message(err instanceof DOMException ? '无法读取文件，请重新选择。' : fileMessage(err), true);
    }
  }
  function fromFiles(selection, folder = false) {
    const files = Array.from(selection);
    if (!files.length) return;
    const [first] = files;
    if (!folder && files.some((f) => /\.csv$/i.test(f.name)))
      return stage('pickTerrain', first.name, () => readTerrainFiles(files));
    const name = folder
      ? '所选游戏目录'
      : files.length === 1 && /\.zip$/i.test(first.name)
        ? first.name
        : files.length + ' 份缓存文件';
    return stage(folder ? 'readGame' : 'pickCache', name, () => readTerrainFiles(files, folder));
  }
  function reroll() {
    generated = randomTerrain(reference);
    preview($('randomPreview'), createIsland(generated.shapes, generated.sources), true);
  }
  function open(files, template = 'blank') {
    if (projects.blocked()) return;
    if (!dialog.open) {
      form.reset();
      form.elements.template.value = template;
      reset();
      preview($('blankPreview'), reference, false);
      reroll();
      $('projectName').value = uniqueName(
        '我的岛屿',
        projects.tabs.map((t) => t.data),
      );
      accept($('projectName'), (name) => {
        if (option.checked && !pending) return false;
        const terrain = random.checked ? generated : option.checked ? pending : null;
        return !!projects.create(
          name,
          terrain,
          option.checked ? review.candidates() : [],
          option.checked ? layout.choices() : [],
        );
      });
    }
    if (files) return fromFiles(files);
  }
  dialog.onclose = () => {
    if (!dialog.open) reset();
  };
  form.onchange = update;
  useInterior.onchange = render;
  for (const id of ['terrainFile', 'cacheFiles', 'terrainFolder']) {
    const input = $(id);
    input.onchange = () => {
      const files = Array.from(input.files);
      input.value = '';
      return fromFiles(files, id === 'terrainFolder');
    };
  }
  $('readGame').onclick = () =>
    native ? stage('readGame', '本机游戏缓存', native) : $('terrainFolder').click();
  $('pickCache').onclick = () => $('cacheFiles').click();
  $('pickTerrain').onclick = () => $('terrainFile').click();
  $('newProject').onclick = () => open();
  $('importTerrain').onclick = () => open(null, 'import');
  $('rerollTerrain').onclick = reroll;
  editor.openTerrainFiles = open;
  return (template) => open(null, template);
}
