// The wiki revision pins the page template. Its transcluded rows can still change.
export const commit = 'df1d6317b480dd78602cbd6dda2c53c62f93e292';
export const wikiRevision = 33817;
export const itemSources = {
  branch: 'live_1.0',
  build: 6985807,
  revision: 1911420,
  entities: 'https://github.com/devilr33f/CozyGameData/tree/' + commit,
  wiki: 'https://wiki.biligame.com/xbgd/家具筛选?oldid=' + wikiRevision,
};
export const itemCacheName = 'items-' + itemSources.revision + '-' + wikiRevision + '-v2.json';
export const itemLimit = 1024 * 1024;
export const furnitureTypes = [9, 901, 903, 904, 905, 906, 909, 205];
const positive = (v) => Number.isSafeInteger(v) && v > 0;
const size = (v) => positive(v) && v <= 64;
const pair = (v) => Array.isArray(v) && v.length === 2 && v.every(size);
const label = (s) => typeof s === 'string' && s.length <= 96 && s.trim() && !/[<>\p{Cc}]/u.test(s);
const shape = (o, keys) =>
  o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every((k) => keys.includes(k));

function checkPlanes(planes) {
  if (!planes || typeof planes !== 'object' || Array.isArray(planes))
    throw Error('物品库缺少附属平面');
  for (const [id, list] of Object.entries(planes)) {
    if (!/^[1-9]\d*$/.test(id) || !Array.isArray(list) || !list.length || list.length > 2)
      throw Error('附属平面编号或数量无效');
    for (const p of list) {
      if (
        !shape(p, ['width', 'height', 'excluded']) ||
        !size(p.width) ||
        !size(p.height) ||
        !Array.isArray(p.excluded) ||
        p.excluded.length > p.width * p.height
      )
        throw Error('附属平面尺寸无效');
      const cells = new Set();
      for (const cell of p.excluded) {
        if (
          !Array.isArray(cell) ||
          cell.length !== 2 ||
          !cell.every((n, i) => Number.isInteger(n) && n >= 0 && n < (i ? p.height : p.width)) ||
          cells.has(String(cell))
        )
          throw Error('附属平面的排除格无效');
        cells.add(String(cell));
      }
    }
  }
}

const fields = [
  'type',
  'entityId',
  'name',
  'group',
  'raw',
  'loadValue',
  'wiki',
  'series',
  'owner',
  'level',
  'variantOf',
  'clientSize',
  'placeId',
  'water',
  'fineRaw',
  'planeId',
  'planeType',
  'collideCheck',
];
// Validate the compact interchange format before it reaches the registry, SVG or disk.
// Derived fields (id, w/d, restrictions, surfaces) are never trusted from an import.
export function checkItemData(data) {
  if (
    !shape(data, ['sources', 'planes', 'records']) ||
    !shape(data.sources, Object.keys(itemSources)) ||
    !Object.entries(itemSources).every(([k, v]) => data.sources[k] === v)
  )
    throw Error('物品库来源或版本不匹配，请重新生成');
  checkPlanes(data.planes);
  if (!Array.isArray(data.records) || data.records.length > 2000) throw Error('物品库记录无效');
  const ids = new Set(),
    primary = new Map(),
    planes = new Set();
  let buildings = 0;
  for (const r of data.records) {
    if (
      !shape(r, fields) ||
      !positive(r.entityId) ||
      !label(r.name) ||
      !label(r.group) ||
      !pair(r.raw) ||
      (r.fineRaw !== undefined && !pair(r.fineRaw)) ||
      ['series', 'owner'].some((k) => r[k] !== undefined && !label(r[k])) ||
      ['clientSize', 'water'].some((k) => r[k] !== undefined && r[k] !== true) ||
      ['placeId', 'level', 'planeId', 'planeType', 'collideCheck', 'variantOf'].some(
        (k) => r[k] !== undefined && !positive(r[k]),
      ) ||
      (r.planeId && !Object.hasOwn(data.planes, r.planeId))
    )
      throw Error('物品库字段、尺寸或附属平面引用无效');
    const id = r.type + ':' + r.entityId;
    if (
      r.loadValue === null
        ? !restriction(r)
        : !Number.isInteger(r.loadValue) || r.loadValue < 0 || r.loadValue > 10000
    )
      throw Error('物品库缺少有效区域负荷，请重新生成物品库 · ' + id);
    if (ids.has(id)) throw Error('物品库编号重复');
    ids.add(id);
    if (r.planeId) planes.add(r.planeId);
    if (r.type === 35) {
      if (r.variantOf || r.wiki !== undefined) throw Error('建筑物品记录无效');
      buildings++;
    } else {
      if (
        !furnitureTypes.includes(r.type) ||
        typeof r.wiki !== 'string' ||
        !/^\d{1,2}(?:\.5)?×\d{1,2}(?:\.5)?$/.test(r.wiki)
      )
        throw Error('家具类型或 BWIKI 尺寸无效');
      if (r.variantOf) {
        if (primary.get(r.name) !== r.type + ':' + r.variantOf)
          throw Error('同名家具缺少对应主记录');
      } else {
        if (primary.has(r.name)) throw Error('家具主记录重复');
        primary.set(r.name, id);
      }
    }
  }
  if (
    buildings !== 35 ||
    primary.size < 975 ||
    ids.size < 1016 ||
    planes.size !== Object.keys(data.planes).length
  )
    throw Error('物品库不完整，请检查数据源后重试');
  return data;
}
export function parseItemData(text) {
  if (
    typeof text !== 'string' ||
    !text.length ||
    text.length > itemLimit ||
    new TextEncoder().encode(text).length > itemLimit
  )
    throw Error('物品库为空或超过 1 MiB');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error('无法解析物品库，请选择在本机生成的物品库 JSON');
  }
  return checkItemData(data);
}

// Only offer a model for unambiguous facility records. A name alone can
// also describe a decoration. The catalogue rectangle remains read-only.
export function facilityKind(r) {
  if (!r || r.type === 35 || r.variantOf || !r.entityId) return;
  if (r.clientSize && r.name.includes('桥')) return 'bridge';
  if (r.group !== '户外布设 · 建筑设施') return;
  if (/坡道|斜坡|草坡|石阶|阶梯|楼梯|台阶/.test(r.name)) return 'ramp';
  if (r.name.includes('桥')) return 'bridge';
}

// Empty means that the editor can reserve a dry, level rectangle for this
// record. It does not establish game availability, walkability or clearance.
export function restriction(r) {
  if (r.type === 35) {
    if (!r.level) return '固定用地或可移动性待核对。尺寸只含建筑本体。';
    if ([80026, 80033].includes(r.entityId)) return '屋主和开放情况待核对。';
    return '';
  }
  if (r.variantOf) return '同名特殊配置，放置条件待核对。';
  if (r.clientSize) return '桥的跨度随现场变化，表中仅列初始尺寸。';
  if (r.water) return '水域物品需要在游戏中确认水面和岸线。';
  if (r.group === '户外布设 · 建筑设施') return '坡道或桥需要在游戏中确认高差和两端支撑。';
  if (r.group === '硬装 · 地板' || r.group === '硬装 · 墙面') return '室内饰面不占用岛屿地板格。';
  if (r.planeType === 2) return '需依附墙面，尺寸按附着面查看。';
  if (r.planeType === 3) return '需悬挂，未模拟顶部支撑。';
  if (r.planeType === 4) return '地毯可叠放规则待核对。';
  if (r.planeType !== 1 || (r.placeId && ![200, 201].includes(r.placeId)))
    return '特殊放置条件待核对。';
  return '';
}

// Existing placements can include tabletop offsets. Equivalent ordering
// of exclusions or object fields must not invalidate a compatible update.
function sameSurface(a, b) {
  if (!a || !b) return a === b;
  if (a.width !== b.width || a.height !== b.height || a.excluded.length !== b.excluded.length)
    return false;
  const denied = new Set(a.excluded.map(String));
  return b.excluded.every((cell) => denied.has(String(cell)));
}

export function checkItemUpdate(before, after, prevPlanes, nextPlanes) {
  const key = (r) => r.type + ':' + r.entityId;
  const next = new Map(after.map((r) => [key(r), r]));
  for (const prev of before) {
    const r = next.get(key(prev));
    if (
      !r ||
      prev.loadValue !== r.loadValue ||
      r.raw[0] !== prev.raw[0] ||
      r.raw[1] !== prev.raw[1] ||
      (prev.fineRaw && String(prev.fineRaw) !== String(r.fineRaw)) ||
      (prev.planeId &&
        !sameSurface(
          prev.surfaces?.[0] ?? prevPlanes?.[prev.planeId]?.[0],
          r.surfaces?.[0] ?? nextPlanes?.[r.planeId]?.[0],
        )) ||
      facilityKind(prev) !== facilityKind(r) ||
      (!restriction(prev) && restriction(r))
    )
      throw Error('新物品库缺少原有型号或改变了占地、负荷，已保留当前物品库');
  }
}
