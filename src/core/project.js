import { validStructure, validStructures, plazaLanding } from './structures.js';
import { isArc } from './corners.js';
import { creditsOf, partIdentity } from './credits.js';
import { habitats } from './habitats/catalog.js';
import { checkGroups } from './item-groups.js';
import { requireHabitat } from './habitats/check.js';
import { ItemDatabaseRequired } from './items.js';
import {
  createIsland,
  worldBounds,
  inlandCells,
  heightSourceNames,
  initialLots,
  N,
  W,
  H,
  idx,
  palette,
  fresh,
} from './island.js';
import {
  definitions,
  dimensions,
  intersects,
  detailLimits,
  validItems,
  modes,
  cellFields,
  intersectsTerrain,
} from './construction.js';
import {
  validSize,
  checkBounds,
  checkSite,
  globalItems,
  partOf,
  insideItem,
  hasContent,
  overlaps,
} from './components.js';
import {
  newStack,
  initialStack,
  addLayer,
  encodeStack,
  decodeStack,
  subtractSteps,
} from './layers.js';
import { changes, eachChange, cellValue } from './steps.js';
import { inspectPlan, firstConflict, describe, itemProblem } from './rules.js';
import { floorFits, halfStep, itemAnchor, supportBounds } from './grid.js';
import { importedBoard } from './import/layout.js';

const PROJECT = 'mobuild.project/2',
  PART = 'mobuild.component/1',
  MAP = 'xingbugudi-v2';
export const maxBoards = 32,
  maxParts = 256;
export const projectLimit = 32 * 1024 * 1024,
  partLimit = 4 * 1024 * 1024;

function encode(bytes) {
  let result = '';
  for (let i = 0; i < bytes.length; i += 32768)
    result += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(result);
}
function decode(text, size) {
  if (typeof text !== 'string' || text.length !== 4 * Math.ceil(size / 3))
    throw Error('图层长度无效');
  let result;
  try {
    result = atob(text);
  } catch {
    throw Error('图层编码无效');
  }
  if (result.length !== size) throw Error('图层尺寸无效');
  return Uint8Array.from(result, (c) => c.charCodeAt(0));
}
export function readMap(html) {
  const base = html.match(
    /<script type="application\/octet-stream" id="base">([A-Za-z0-9+/=]+)<\/script>/,
  );
  const sources = html.match(
    /<script type="application\/octet-stream" id="heightSources">([A-Za-z0-9+/=]+)<\/script>/,
  );
  if (!base || !sources) throw Error('未找到 V2 岛屿地图或层高来源');
  const island = createIsland(decode(base[1], 3 * N), decode(sources[1], N));
  island.csvDigest = html.match(/<meta name="terrain-digest" content="([a-f0-9]{64})"/)?.[1];
  island.inlandDigest = html.match(/<meta name="inland-digest" content="([a-f0-9]{64})"/)?.[1];
  return island;
}

export function validLots(lots, shapes) {
  return (
    Array.isArray(lots) &&
    lots.length === 2 &&
    lots.every((rect) => {
      if (!Array.isArray(rect) || rect.length !== 4 || !rect.every(Number.isInteger)) return false;
      const [x, z, w, d] = rect;
      const [west, east, south, north] = worldBounds;
      if (x < west || z < south || w < 1 || d < 1 || x + w - 1 > east || z + d - 1 > north)
        return false;
      for (let i = x; i < x + w; i++)
        for (let j = z; j < z + d; j++) if (shapes[idx(i, j) * 3] !== 3) return false;
      return true;
    })
  );
}

export function reservationConflict(plan, lots) {
  for (const [x, b, w, d] of lots) {
    if (plan.instances.some((part) => overlaps(part, { x, z: b + d - 1, w, d })))
      return '固定用地与已放置组件重叠';
    if (plan.structures.some((s) => intersectsTerrain(s, x, b, w, d) && !plazaLanding(s, lots)))
      return '固定用地与桥坡设施重叠';
    if (plan.items.some((item) => intersectsTerrain(item, x, b, w, d)))
      return '固定用地与已摆放物品重叠';
  }
  return '';
}

// Save the resolved terrain once per project. Never bind a project to the
// original CSV, a path on another computer, or the currently active tab.
function checkedTerrain(shapes, sources) {
  if (shapes?.length !== N * 3 || sources?.length !== N) throw Error('底图尺寸无效');
  let count = 0;
  for (let i = 0; i < N; i++) {
    const kind = shapes[3 * i],
      material = shapes[3 * i + 1],
      height = shapes[3 * i + 2];
    if (
      kind > 3 ||
      material > 7 ||
      height > 7 ||
      (!kind && (material || height)) ||
      (kind === 2) !== (material === 2)
    )
      throw Error('地形或底图材质无效');
    if (!!kind !== !!sources[i] || sources[i] >= heightSourceNames.length)
      throw Error('底图层高来源无效');
    if (kind === 3) count++;
  }
  const inland = inlandCells(shapes);
  if (inland.length !== count || inland.some((i) => shapes[3 * i] !== 3))
    throw Error('底图内陆与海岸不匹配');
  return { shapes, sources };
}

// Convert floor-centre coordinates into ordinary editable items. The detected
// contour is a navigation obstacle, not the size of a building lot.
export function residentialLayout(island, houses) {
  const plan = fresh();
  const accepted = [];
  const { id, w, d } = definitions.get('house');
  const inland = (x, z) => island.shapes[3 * idx(x, z)] === 3;
  const dry = (x, z) => inland(x, z) && island.shapes[3 * idx(x, z) + 1] !== 3;
  let skipped = 0;
  for (const candidate of houses) {
    const { x, z, turn } = candidate;
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(z) ||
      !Number.isInteger(turn) ||
      turn < 0 ||
      turn > 3
    )
      continue;
    if (!floorFits(Math.round(x), Math.round(z), inland)) continue;
    const [width, depth] = dimensions({ w, d, turn });
    const anchor = itemAnchor({ x, z }, (width - 1) / 2, (depth - 1) / 2);
    const item = { id, w, d, turn, ...anchor };
    if (
      itemProblem(island, plan, true, item, dry) ||
      plan.items.some((other) => intersects(other, item.x, item.z, width, depth))
    ) {
      skipped++;
      continue;
    }
    accepted.push(candidate);
    plan.items.push(item);
  }
  return { plan, accepted, skipped };
}

export function createProject(
  island,
  name = '未命名岛屿',
  template = 'blank',
  houses = [],
  selected = [],
) {
  if (template !== 'blank' && template !== 'import') throw Error('不支持这种新建方式');
  const imported = template === 'import';
  if (imported && !validLots(initialLots, island.shapes))
    throw Error('地形未覆盖默认固定用地，请核对导出范围和坐标');
  const map =
    imported && (houses.length || selected.length) && createIsland(island.shapes, island.sources);
  const plan = map && houses.length ? residentialLayout(map, houses).plan : fresh();
  const layout =
    map && selected.length
      ? importedBoard(map, plan, selected)
      : {
          plan,
          stack: plan.items.length
            ? addLayer(initialStack(plan, '导入住宅'), '图层 1')
            : newStack(),
        };
  return {
    name,
    ...(imported
      ? { terrain: checkedTerrain(new Uint8Array(island.shapes), new Uint8Array(island.sources)) }
      : {}),
    lots: structuredClone(initialLots),
    active: 0,
    settings: { mode: 'road', range: 1, original: imported, outline: false, limit: true },
    boards: [
      {
        id: 'main',
        name: '整岛规划',
        ...layout,
      },
    ],
    library: [],
  };
}
export function filename(name) {
  return (
    name
      .replace(/[\\/:*?"<>|\p{Cc}]/gu, '-')
      .trim()
      .slice(0, 64) || '未命名'
  );
}
export function uniqueName(name, items) {
  const taken = new Set(items.map((v) => v.name));
  if (!taken.has(name)) return name;
  for (let n = 2; ; n++) {
    const candidate = name.slice(0, 58) + ' ' + n;
    if (!taken.has(candidate)) return candidate;
  }
}

export function nextBoardId(boards) {
  let n = 2;
  while (boards.some((b) => b.id === 'plan-' + n)) n++;
  return 'plan-' + n;
}

function parse(text, format, limit, title) {
  if (
    typeof text !== 'string' ||
    text.length > limit ||
    new TextEncoder().encode(text).length > limit
  )
    throw Error(title + '文件过大');
  let data;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw Error('无法解析' + title + '文件');
  }
  if (data?.format !== format) throw Error(title + '格式或版本不正确');
  return data;
}
function stringify(value, limit, title) {
  const text = JSON.stringify(value);
  if (new TextEncoder().encode(text).length > limit) throw Error(title + '过大，请拆分后再保存');
  return text;
}
const int = (n, max) => Number.isInteger(n) && n >= 0 && n < max;
const validName = (value) =>
  typeof value === 'string' && value.length <= 64 && value.trim() && !/[\p{Cc}]/u.test(value);
const label = (value) => typeof value === 'string' && value.length <= 24;
function packPart({ author, sourceUrl, notch, ...p }) {
  return {
    ...p,
    ...creditsOf({ author, sourceUrl }),
    terrain: encode(p.terrain),
    ...(notch.some(Boolean) && { notch: encode(notch) }),
    floor: encode(p.floor),
  };
}
function partDetails(v) {
  const details = partIdentity(v);
  if (v.habitat !== undefined) {
    const design = habitats.get(v.habitat);
    if (!design || v.w !== design.size + 1 || v.w !== v.d) throw Error('小栖地编号或尺寸无效');
    details.habitat = v.habitat;
  }
  return details;
}
// Require the same ID and footprint checks for plans, components and undo data.
// The database may be absent or predate a newly added item.
function requireItem(o) {
  if (typeof o?.id === 'string' && /^game:\d{1,4}:\d{1,10}$/.test(o.id) && !definitions.has(o.id))
    throw new ItemDatabaseRequired(o.id);
}
function fileItems(items, ground) {
  if (validItems(items, ground)) return true;
  if (Array.isArray(items) && items.length <= 4 * N) {
    for (const item of items) {
      requireItem(item);
      if (Array.isArray(item?.top)) item.top.forEach(requireItem);
    }
  }
  return false;
}
function unpackPart(raw) {
  const { name, w, d, items, structures = [], labels } = raw ?? {};
  if (Array.isArray(structures) && structures.length <= N) structures.forEach(requireItem);
  if (!validSize(w, d) || !validName(name)) throw Error('组件名称或尺寸无效');
  const terrain = decode(raw.terrain, 3 * w * d),
    notch = raw.notch === undefined ? new Uint8Array(w * d) : decode(raw.notch, w * d),
    floor = decode(raw.floor, 5 * (w - 1) * (d - 1));
  if (notch.some((v) => v > detailLimits.notch)) throw Error('组件山体内角无效');
  for (let i = 0; i < terrain.length; i += 3)
    if (terrain[i] > 8 || terrain[i + 1] > detailLimits.ridge || terrain[i + 2] > 5)
      throw Error('组件地形无效');
  for (let i = 0; i < floor.length; i += 5) {
    const [k, paving, stamp, cut, under] = floor.subarray(i, i + 5);
    if (
      k >= palette.length ||
      k === 3 ||
      paving > detailLimits.paving ||
      stamp > detailLimits.stamp ||
      cut > detailLimits.cut ||
      under >= palette.length ||
      under === 1 ||
      under === 3 ||
      (k !== 1 && (paving || cut || under))
    )
      throw Error('组件地板无效');
  }
  if (
    !Array.isArray(labels) ||
    labels.length > w * d ||
    labels.some((p) => !int(p?.x, w) || !int(p.y, d) || !label(p.t))
  )
    throw Error('组件标注无效');
  if (
    !Array.isArray(items) ||
    items.length > 4 * w * d ||
    items.some(
      (o) => !halfStep(o?.x) || !halfStep(o.y) || o.x < -0.5 || o.y < -0.5 || o.x >= w || o.y >= d,
    )
  )
    throw Error('组件物品无效');
  if (
    !Array.isArray(structures) ||
    structures.length > w * d ||
    structures.some((s) => !validStructure(s, true)) ||
    (raw.habitat !== undefined && structures.length)
  )
    throw Error('组件桥坡设施无效');
  const part = {
    name,
    w,
    d,
    terrain,
    notch,
    floor,
    items,
    structures,
    labels,
    ...partDetails(raw),
  };
  if (raw.turn !== undefined && !int(raw.turn, 4)) throw Error('组件朝向无效');
  if (raw.turn) part.turn = raw.turn;
  const placed = globalItems(part, 321, 310);
  if (!fileItems(placed, []) || placed.some((item) => !insideItem({ x: 321, z: 310, w, d }, item)))
    throw Error('组件物品占地无效');
  const crossings = globalItems(part, 321, 310, 'structures');
  if (
    !validStructures(crossings, placed) ||
    crossings.some((s) => !insideItem({ x: 321, z: 310, w, d }, s))
  )
    throw Error('组件桥坡设施占地无效或重叠');
  checkGroups(placed);
  if (part.habitat) requireHabitat(part);
  return part;
}
export function writePart(part) {
  const copy = packPart(part);
  delete copy.creationId;
  return stringify({ format: PART, ...copy }, partLimit, '组件');
}
// A saved underlay may be empty. A library entry or imported component may not.
function unpackLibraryEntry(raw) {
  const result = unpackPart(raw);
  if (!hasContent(result)) throw Error('组件没有可放置的内容');
  return result;
}
export function readPart(text) {
  const raw = parse(text, PART, partLimit, '组件');
  // Importing a standalone file never grants editing rights, even to its creator.
  delete raw.creationId;
  return unpackLibraryEntry(raw);
}

const limits = { ground: palette.length - 1, h: 8, ...detailLimits };
function packPlan(plan) {
  const { items, structures, labels, instances } = plan;
  const layers = {};
  for (const k of cellFields) if (plan[k].some(Boolean)) layers[k] = encode(plan[k]);
  return {
    layers,
    items,
    structures,
    labels,
    instances: instances.map((box) => ({ ...box, under: packPart(box.under) })),
  };
}
function unpackPlan(raw, island) {
  const { layers, items, structures = [], labels, instances } = raw ?? {};
  if (
    !layers ||
    Array.isArray(layers) ||
    typeof layers !== 'object' ||
    Object.keys(layers).some((k) => !cellFields.includes(k))
  )
    throw Error('蓝图图层无效');
  const page = fresh();
  for (const k of cellFields)
    if (Object.hasOwn(layers, k)) {
      page[k] = decode(layers[k], N);
      if (page[k].some((v) => v > limits[k])) throw Error('蓝图图层数值无效');
    }
  if (
    page.ground.some(
      (g, i) =>
        (page.paving[i] && g !== 1 && !page.coveredRoad[i]) ||
        (page.coveredRoad[i] && g !== 3) ||
        (g === 3 && isArc(page.cut[i])) ||
        ((page.cut[i] || page.under[i]) && g !== 1 && g !== 3) ||
        page.under[i] === 1 ||
        page.under[i] === 3,
    )
  )
    throw Error('路面与地形不匹配');
  if (
    !Array.isArray(labels) ||
    labels.length > N ||
    labels.some(
      (p) =>
        !Number.isInteger(p?.x) ||
        p.x < 321 ||
        p.x > 514 ||
        !Number.isInteger(p.z) ||
        p.z < 132 ||
        p.z > 310 ||
        !label(p.t),
    )
  )
    throw Error('蓝图标注无效');
  if (!fileItems(items, page.ground)) throw Error('物品类型、位置或占地无效');
  if (Array.isArray(structures) && structures.length <= N) structures.forEach(requireItem);
  if (!validStructures(structures, items)) throw Error('桥坡设施占地无效或重叠');
  if (!Array.isArray(instances) || instances.length > N) throw Error('组件清单无效');
  const ids = new Set();
  const owner = new Int32Array(N);
  for (const b of instances) {
    if (
      !int(b?.id, Number.MAX_SAFE_INTEGER) ||
      !b.id ||
      ids.has(b.id) ||
      !int(b.turn, 4) ||
      !validName(b.name)
    )
      throw Error('组件编号或属性无效');
    ids.add(b.id);
    checkSite(island, b, (x, z) => {
      const i = idx(x, z);
      if (owner[i]) throw Error('组件范围重叠');
      owner[i] = ids.size;
      return true;
    });
    const { id, name, x, z, w, d, turn } = b;
    const under = unpackPart(b.under);
    if (under.w !== w || under.d !== d) throw Error('组件底稿尺寸不符');
    page.instances.push({ id, name, x, z, w, d, turn, ...partDetails(b), under });
  }
  for (const item of [...items, ...structures]) {
    const [left, right, bottom, top] = supportBounds(item.x, item.z, ...dimensions(item));
    const group = owner[idx(left, top)];
    if (item.kind && group && page.instances[group - 1].habitat)
      throw Error('小栖地不能包含桥坡设施');
    for (let a = left; a <= right; a++)
      for (let b = bottom; b <= top; b++)
        if (group !== owner[idx(a, b)])
          throw Error((item.kind ? '桥坡设施' : '物品') + '跨越组件边界');
  }
  const groupIds = new Set();
  for (const box of page.instances) checkGroups(box.under.items, undefined, groupIds);
  checkGroups(
    items,
    (item) => {
      const [left, , , top] = supportBounds(item.x, item.z, ...dimensions(item));
      return owner[idx(left, top)];
    },
    groupIds,
  );
  page.labels = labels;
  page.items = items;
  page.structures = structures;
  for (const box of page.instances)
    if (box.habitat) requireHabitat(partOf(page, box), { island, ...box });
  if (reservationConflict(page, island.lots)) throw Error('项目内存在占用固定用地的物品或组件');
  return page;
}
// Historical entries are data, never commands. Validate the saved fragments
// on open, and validate their combined result again against today's lots.
function readStepObject(key, obj) {
  if (!obj || typeof obj !== 'object') throw Error('步骤内容无效');
  if (key === 'structures') {
    requireItem(obj);
    if (!validStructures([obj])) throw Error('步骤中的桥坡设施无效');
    return obj;
  }
  if (key === 'items') {
    if (!fileItems([obj], [])) throw Error('步骤中的物品无效');
    return obj;
  }
  if (key === 'labels') {
    if (
      !int(obj.x - 321, W) ||
      !int(obj.z - 132, H) ||
      !Number.isInteger(obj.x) ||
      !Number.isInteger(obj.z) ||
      !label(obj.t)
    )
      throw Error('步骤中的标注无效');
    return { x: obj.x, z: obj.z, t: obj.t };
  }
  const { id, name, x, z, w, d, turn } = obj;
  if (!int(id, Number.MAX_SAFE_INTEGER) || !id || !validName(name) || !int(turn, 4))
    throw Error('步骤中的组件无效');
  checkBounds(obj);
  const under = unpackPart(obj.under);
  if (under.w !== w || under.d !== d) throw Error('步骤中的组件底稿尺寸不符');
  return { id, name, x, z, w, d, turn, ...partDetails(obj), under };
}

export function planWithout(island, board, ids, ref = false) {
  const { plan } = board;
  const copy = subtractSteps(board, ids);
  const candidate = unpackPlan(packPlan(copy), island);
  const diff = changes(plan, candidate);
  if (!diff) return candidate;
  const free = (x, z) => !island.fixedAt(x, z);
  eachChange(diff.delta, (key, i) => {
    if (key === 'items' || key === 'structures' || key === 'instances') return;
    const x = 321 + (i % W),
      z = 310 - Math.floor(i / W);
    // The town includes zone colours immediately beside the plaza. Removing
    // a colour adds no new support requirement to a neighbouring fixed lot.
    const floor =
      key === 'road' || (key === 'zone' && cellValue(candidate, key, i) !== 0) || key === 'print';
    if (!(floor ? floorFits(x, z, free) : free(x, z)))
      throw Error('这里已改为固定用地，不能恢复原来的规划');
  });
  const conflict = firstConflict(
    inspectPlan(island, plan, ref),
    inspectPlan(island, candidate, ref),
  );
  if (conflict) throw Error(describe(conflict));
  return candidate;
}

export function writeProject(project) {
  const { name, active, settings, lots, boards, library, terrain } = project;
  return stringify(
    {
      format: PROJECT,
      ...creditsOf(project),
      map: terrain ? { shapes: encode(terrain.shapes), sources: encode(terrain.sources) } : MAP,
      name,
      active,
      settings,
      lots,
      boards: boards.map(({ id, name, plan, guide, stack }) => ({
        id,
        name,
        guide,
        plan: packPlan(plan),
        stack: encodeStack(stack, packPart),
      })),
      library: library.map(packPart),
    },
    projectLimit,
    '项目',
  );
}
export function readProject(text, shapes) {
  const raw = parse(text, PROJECT, projectLimit, '项目');
  let terrain;
  if (raw.map !== MAP) {
    if (!raw.map || typeof raw.map !== 'object' || Array.isArray(raw.map))
      throw Error('项目底图不匹配');
    terrain = checkedTerrain(decode(raw.map.shapes, N * 3), decode(raw.map.sources, N));
    shapes = terrain.shapes;
  }
  const { name, active, lots, settings, boards, library } = raw;
  if (
    !validName(name) ||
    !Array.isArray(boards) ||
    !int(active, boards.length) ||
    boards.length > maxBoards ||
    !Array.isArray(library) ||
    library.length > maxParts
  )
    throw Error('项目名称、蓝图或组件数量无效');
  if (!validLots(lots, shapes)) throw Error('固定用地无效');
  const { mode, range, original, outline, limit } = settings ?? {};
  if (
    !modes.includes(mode) ||
    !int(range, 4) ||
    ![original, outline, limit].every((v) => typeof v === 'boolean')
  )
    throw Error('项目设置无效');
  const island = createIsland(shapes);
  island.lots = lots;
  const ids = new Set();
  const result = boards.map((b) => {
    if (
      !validName(b?.name) ||
      typeof b.id !== 'string' ||
      !/^[a-z][a-z0-9-]{0,40}$/.test(b.id) ||
      ids.has(b.id)
    )
      throw Error('蓝图名称或编号无效');
    ids.add(b.id);
    if (b.guide !== undefined && b.guide !== 'town') throw Error('未知蓝图说明');
    return {
      id: b.id,
      name: b.name,
      ...(b.guide ? { guide: b.guide } : {}),
      plan: unpackPlan(b.plan, island),
      stack: decodeStack(b.stack, readStepObject),
    };
  });
  return {
    name,
    ...creditsOf(raw),
    ...(terrain ? { terrain } : {}),
    active,
    lots,
    settings: { mode, range, original, outline, limit },
    boards: result,
    library: library.map(unpackLibraryEntry),
  };
}
