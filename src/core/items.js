import { definitions } from './construction.js';
import { itemSources, facilityKind, restriction, checkItemUpdate } from './item-data.js';

export let gameItems = [];
let index = [];
const normalize = (s) => s.normalize('NFKC').toLowerCase();

// Construct a complete candidate before touching the current search and placement maps.
export function prepareItems(data) {
  const rows = data.records.map((r) => {
    const [w, d] = r.raw.map((v) => v / 2);
    const kind = facilityKind(r);
    return {
      ...r,
      id: 'game:' + r.type + ':' + r.entityId,
      w,
      d,
      restriction: restriction(r),
      ...(kind && { facilityKind: kind }),
      wikiMatch: r.wiki ? r.wiki === w + '×' + d : undefined,
      surfaces: data.planes[r.planeId],
    };
  });

  checkItemUpdate(gameItems, rows);
  const keys = rows.map((r) =>
    normalize([r.name, r.group, r.owner, r.series, r.type === 35 ? '建筑' : '家具'].join(' ')),
  );
  return () => {
    for (const row of rows) definitions.set(row.id, row);
    gameItems = rows;
    index = keys;
  };
}

export function searchItems(query = '') {
  if (typeof query !== 'string') throw Error('请输入物品名称、编号或尺寸');
  const terms = normalize(query)
    .trim()
    .replace(/(\d)\s*[x×*]\s*(?=\d)/g, '$1×')
    .split(/\s+/);
  return gameItems.filter((r, i) =>
    terms.every((s) => {
      if (/^#?\d+$/.test(s)) return s.replace(/^#/, '') === String(r.entityId);
      if (s.startsWith('game:')) return s === r.id;
      if (s.includes('×')) return s === r.w + '×' + r.d;
      return index[i].includes(s);
    }),
  );
}

export function itemReport(query) {
  return {
    ready: gameItems.length > 0,
    sources: itemSources,
    units:
      'w × d 为配置宽深，单位为地板格。附属平面单独用小格表示。loadValue 为单件区域负荷，空值表示未收录。',
    scope:
      '仅用于静态规划。restriction 非空时不能按平地矩形放置。带 facilityKind 的型号可用于相应桥梁或坡道，示意款式可另选。实际摆放、通行和净空请在游戏中确认。',
    items: searchItems(query),
  };
}

export class ItemDatabaseRequired extends Error {
  constructor(id) {
    super(
      gameItems.length
        ? '物品库未收录 ' + id + '，请更新物品库或核对文件中的编号'
        : '此文件包含家具或建筑，请先在「物品」中生成或导入物品库',
    );
    this.id = id;
  }
}
