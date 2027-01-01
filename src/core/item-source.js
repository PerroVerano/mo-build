import { checkItemData, furnitureTypes, itemSources, wikiRevision } from './item-data.js';

// Files relative to the pinned CozyGameData tree. No game client files are needed.
export const itemTables = [
  'version',
  'ExcelBinOutput/BEntityCfg',
  'ExcelBinOutput/BFurnitureCfg',
  'ExcelBinOutput/BHouseBuildingCfg',
  'ExcelBinOutput/BWaterAreaFurnitureCfg',
  'BinOutput/Json/entityplanecfg',
  'BinOutput/Json/ArtAssetCostTiering',
  'TextMap/TextMapCHS',
];

export function checkVersion({ build, dataBranch, dataRevision }) {
  if (
    build !== itemSources.build ||
    dataRevision !== itemSources.revision ||
    dataBranch !== itemSources.branch
  )
    throw Error('CozyGameData 版本不匹配，请检查来源快照');
}

// Inventory objects (type 101) can have the same id as a placed entity
// and a different cost. The pinned version has no batching discounts.
function placementCosts(rows) {
  if (!Array.isArray(rows) || !rows.length) throw Error('缺少区域负荷配置');
  const costs = new Map();
  for (const { type, id, loadValue, allowBatching } of rows) {
    const key = type + ':' + id;
    if (allowBatching !== false) throw Error('区域负荷的合并计费规则有变化');
    if (
      ![type, id, loadValue].every(Number.isSafeInteger) ||
      type <= 0 ||
      id <= 0 ||
      loadValue < 0 ||
      costs.has(key)
    )
      throw Error('区域负荷配置无效或编号重复 ' + key);
    costs.set(key, loadValue);
  }
  return costs;
}

// Parse only the first cell and data attributes. Never mount wiki HTML in a document.
export function buildItemData(inputs, html, revision) {
  checkVersion(inputs.version);
  if (revision !== wikiRevision || typeof html !== 'string')
    throw Error('BWIKI 家具筛选页版本不匹配，请重试');
  const table = (key) => inputs['ExcelBinOutput/' + key];
  const text = inputs['TextMap/TextMapCHS'];
  const planes = inputs['BinOutput/Json/entityplanecfg'];
  const costs = placementCosts(inputs['BinOutput/Json/ArtAssetCostTiering']);
  const furniture = new Map(table('BFurnitureCfg').map((r) => [r.id, r]));
  const water = new Set(table('BWaterAreaFurnitureCfg').map((r) => r.id));
  const houses = table('BHouseBuildingCfg');
  const entities = new Map(table('BEntityCfg').map((r) => [r.type + ':' + r.id, r]));
  // The item-name column in this CHS text map ends in the decimal item ID.
  // The fixed prefix has key 698769630, e.g. the full key for 1101 is 1002817023.
  function name(id) {
    let key = 698769630;
    for (const c of String(id)) key = (31 * key + c.charCodeAt(0)) >>> 0;
    return text[key];
  }
  const surfaces = Object.create(null);
  const records = [];
  function add(e, group, fields) {
    if (!e) throw Error('CozyGameData 缺少对应的建筑实体');
    const { type, id, sizex, sizez, planecfgid, placecfgid, finesizex, finesizez } = e;
    const r = { type, entityId: id, name: name(id), group, raw: [sizex, sizez], ...fields };
    r.loadValue = costs.get(type + ':' + id) ?? null;
    if (!r.name || !group || !r.raw.every((v) => Number.isInteger(v) && v > 0 && v <= 64))
      throw Error('名称、分类或尺寸缺失 ' + id);
    if (e.issizebyclient) r.clientSize = true;
    if (placecfgid) r.placeId = placecfgid;
    if (water.has(id)) r.water = true;
    if (finesizex && finesizez) r.fineRaw = [finesizex, finesizez];
    if (planecfgid) {
      if (!Number.isSafeInteger(planecfgid) || planecfgid <= 0) throw Error('附属平面编号无效');
      r.planeId = planecfgid;
      surfaces[planecfgid] ??= planes[planecfgid].planeDatas.map(
        ({ width, height, excludedCells }) => ({
          width,
          height,
          excluded: excludedCells.map(({ x, y }) => [x, y]),
        }),
      );
    }
    records.push(r);
  }
  const owners = new Map(
    houses
      .filter((h) => !h.level && h.housetype.includes('NPC'))
      .map((h) => [h.housetype, name(h.entityconfigid).split('的建筑包')[0]]),
  );
  for (const h of houses) {
    if (!h.level || h.housetype.includes('DOCK')) continue;
    const owner = owners.get(h.housetype);
    const group = owner ? '友邻住房' : h.housetype.includes('PLAYER') ? '玩家住房' : '公共建筑';
    add(entities.get('35:' + h.entityconfigid), group, { level: h.level, owner });
  }
  for (const id of [80047, 80059, 80034]) add(entities.get('35:' + id), '公共建筑');

  const candidates = new Map();
  for (const e of entities.values()) {
    if (!furnitureTypes.includes(e.type)) continue;
    // 1381 is a floor with a named entity but no matching furniture row.
    if (!furniture.has(e.id) && e.id !== 1381) continue;
    const key = name(e.id);
    if (!candidates.has(key)) candidates.set(key, []);
    candidates.get(key).push(e);
  }

  for (const [, attrs, cell] of html.matchAll(
    /<tr (data-param1=[^>]{1,4096})>\s*<td>(.{1,4096}?)<\/td>/gs,
  )) {
    const params = Object.fromEntries(
      [...attrs.matchAll(/data-param(\d+)="([^"]*)"/g)].map((m) => [m[1], m[2]]),
    );
    const wiki = params[6];
    if (!wiki) continue;
    const label = cell.replace(/<[^>]+>/g, '').trim();
    const matches = candidates.get(label)?.sort((a, b) => a.type - b.type || a.id - b.id);
    // The template also lists new and non-furniture items. Require an exact
    // CHS match with a supported placement entity, never guess an ID or size.
    if (!matches?.length) continue;
    if (!params[1] || !params[2]) throw Error('BWIKI 家具分类缺失');

    for (const e of matches) {
      const f = furniture.get(e.id);
      add(e, params[1] + ' · ' + params[2], {
        wiki,
        series: params[7] || undefined,
        planeType: f?.planetype,
        collideCheck: f?.collidecheck || undefined,
        variantOf: e === matches[0] ? undefined : matches[0].id,
      });
    }
  }

  return checkItemData({ sources: itemSources, planes: surfaces, records });
}
