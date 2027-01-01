import { readFileSync } from 'node:fs';
import { itemSources, parseItemData, wikiRevision } from '../../src/core/item-data.js';
import { buildItemData } from '../../src/core/item-source.js';

// Build synthetic upstream tables in memory. Only a handful of known IDs exercise
// the editor's named regression cases. No downloaded cache or network is required.
export function itemInputs(extra = 0) {
  const text = {},
    entities = [],
    furniture = [],
    houses = [],
    rows = [];
  function name(id, value) {
    const key = [...String(id)].reduce((k, c) => (31 * k + c.charCodeAt(0)) >>> 0, 698769630);
    text[key] = value;
  }
  function building(id, owner, level, label = '测试宅邸', w = 8, d = 10) {
    name(id, label);
    entities.push({ type: 35, id, sizex: w, sizez: d, planecfgid: id === 80073 ? 10 : 0 });
    if (!level) return;
    const housetype = owner ? 'NPC_' + owner : 'PLAYER';
    if (owner && level === 1) {
      name(id + 300000, owner + '的建筑包');
      houses.push({ entityconfigid: id + 300000, housetype });
    }
    houses.push({ entityconfigid: id, housetype, level });
  }
  for (let i = 0; i < 12; i++) {
    const owner = ['云果', '邻居', '幻雪'][i] || '测试屋主' + i;
    building(i === 0 ? 80028 : i === 2 ? 80033 : 90000 + i * 2, owner, 1);
    building(
      [80022, 80045, 80026][i] || 90001 + i * 2,
      owner,
      2,
      i === 0 ? '竹果丰年小屋' : '测试小屋',
    );
  }
  building(80073, null, 5, '测试别墅', 10, 10);
  building(80039, null, 1, '测试商店', 14, 14);
  for (let i = 0; i < 6; i++) building(91000 + i, null, 1);
  for (const id of [80047, 80059, 80034]) building(id);
  function add(id, label, options = {}) {
    const {
      w = 2,
      d = 2,
      plane = 1,
      group = '摆件',
      wiki = w / 2 + '×' + d / 2,
      surface,
      copy,
    } = options;
    name(id, label);
    entities.push({
      type: 9,
      id,
      sizex: w,
      sizez: d,
      planecfgid: surface,
      finesizex: options.fine?.[0],
      finesizez: options.fine?.[1],
      issizebyclient: id === 140013,
    });
    if (id !== 1381) furniture.push({ id, planetype: plane });
    if (!copy)
      rows.push(
        '<tr data-param1="起居" data-param2="' +
          group +
          '" data-param6="' +
          wiki +
          '"><td><b>' +
          label +
          '</b></td></tr>',
      );
  }
  add(2284, '测试座椅', { group: '座椅' });
  add(2286, '得闲茶几', { surface: 47 });
  add(152028, '得闲茶几', { surface: 7, copy: true });
  add(1516, '映央小圆桌', { surface: 8, group: '桌子' });
  add(1515, '映央大圆桌', { surface: 21, group: '桌子', w: 4, d: 4 });
  add(1550, '橘子茶壶组', { fine: [4, 4] });
  add(2257, '小蜗蜡烛', { fine: [4, 2] });
  add(1291, '芳香烛台', { fine: [2, 2] });
  add(1592, '测试水车', { w: 4, d: 6, wiki: '3×4' });
  add(1767, '田园木隔板', { d: 1, wiki: '1×1' });
  add(2353, '施工围栏', { d: 1 });
  add(1776, '测试壁灯', { plane: 2 });
  add(2170, '测试水灯');
  add(140013, '复古街区拱桥');
  add(1381, '测试饰面');
  for (let i = 0; i < 5; i++) {
    add(60000 + i, '同名物' + i);
    add(70000 + i, '同名物' + i, { copy: true });
  }
  const start = rows.length;
  for (let i = rows.length; i < 975 + extra; i++)
    add(300000 + i, '测试物件' + i, {
      wiki: i < start + 3 ? '2×2' : '1×1',
      plane: i % 7 === 0 ? 2 : 1,
    });
  rows.push(
    '<tr data-param1="其他" data-param2="其他" data-param6="1×1"><td>未匹配的新材料</td></tr>',
  );
  const top = { width: 2, height: 2, excludedCells: [] };
  const planes = {
    21: {
      planeDatas: [
        {
          width: 10,
          height: 10,
          excludedCells: [0, 9].flatMap((x) =>
            [0, 9].flatMap((y) => [
              { x, y },
              { x: x ? 8 : 1, y },
              { x, y: y ? 8 : 1 },
            ]),
          ),
        },
      ],
    },
    7: { planeDatas: [top] },
    47: { planeDatas: [top] },
    10: { planeDatas: [top, top] },
    8: {
      planeDatas: [
        {
          width: 6,
          height: 6,
          excludedCells: Array.from({ length: 12 }, (_, i) => ({ x: i % 6, y: Math.floor(i / 6) })),
        },
      ],
    },
  };
  const inputs = {
    version: {
      build: itemSources.build,
      dataBranch: itemSources.branch,
      dataRevision: itemSources.revision,
    },
    'ExcelBinOutput/BEntityCfg': entities,
    'ExcelBinOutput/BFurnitureCfg': furniture,
    'ExcelBinOutput/BHouseBuildingCfg': houses,
    'ExcelBinOutput/BWaterAreaFurnitureCfg': [{ id: 2170 }],
    'BinOutput/Json/entityplanecfg': planes,
    'BinOutput/Json/ArtAssetCostTiering': [
      { type: 101, id: 1550, loadValue: 100, allowBatching: false },
      ...entities.filter(({ id }) => id !== 1776).map(({ id, type }) => ({
        type, id, allowBatching: false, batchingLoad: 50,
        loadValue: ({ 1550: 150, 1291: 200, 80073: 500, 80039: 725 })[id] ?? (type === 35 ? 600 : 100),
      })),
    ],
    'TextMap/TextMapCHS': text,
  };
  return { inputs, html: rows.join('\n') };
}

export function testItems() {
  if (process.env.MOBUILD_TEST_ITEMS)
    return parseItemData(readFileSync(process.env.MOBUILD_TEST_ITEMS, 'utf8'));
  const { inputs, html } = itemInputs();
  return buildItemData(inputs, html, wikiRevision);
}
export function itemResponses(extra = 0) {
  const { inputs, html } = itemInputs(extra);
  const responses = Object.fromEntries(
    Object.entries(inputs).map(([key, value]) => [key.split('/').at(-1) + '.json', value]),
  );
  responses['api.php'] = { parse: { title: '家具筛选', text: html, revid: wikiRevision } };
  return responses;
}
