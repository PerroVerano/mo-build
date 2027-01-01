import { cornerDirection, isArc } from '../corners.js';
import { W, palette } from '../island.js';
import { definitions, dimensions, prints, surfaces } from '../construction.js';
import { gameLevel, isPlant } from '../rules.js';
import { runs, itemRect } from './geometry.js';

const corners = ['', '左上', '右上', '右下', '左下'];
const floors = new Set(['underlay', 'road', 'roadCut', 'stamp', 'zone']);
const level = (n) => '第 ' + gameLevel(n) + ' 层';

export function cellStep(kind, value, cells, rects = runs(cells)) {
  const [phase, title, detail] = instruction(kind, value);
  return { kind, value, phase, title, detail, cells, rects, floor: floors.has(kind) };
}

function instruction(kind, v) {
  switch (kind) {
    case 'estimate':
      return [
        '核对现场',
        '核对推算层高',
        '底图估计为' + level(v) + '。先在游戏中查看，若有出入，以实际层高为起点。',
      ];
    case 'wet':
      return [
        '核对现场',
        '确认旧水面',
        '底图疑似有水，估计为' + level(v) + '。对照最终布局，需改高度或改成干地时先填河。',
      ];
    case 'underlay':
      return [
        '核对现场',
        '核对水下铺装',
        '这些地板与水域相交。先在干地试铺，再试挖河，核实能否保留。',
      ];
    case 'lower':
      return [
        '整理山体',
        '降到' + level(v),
        '用「降低一层」，从' + level(v + 1) + '削到' + level(v) + '。已到位的格子跳过。',
      ];
    case 'raise':
      return [
        '整理山体',
        '升到' + level(v),
        '用「升高一层」，从' + level(v - 1) + '垫到' + level(v) + '。整段同高后再往上建。',
      ];
    case 'ridge':
    case 'notch':
    case 'roadCut': {
      const hill = kind !== 'roadCut';
      const tool = hill ? '山体' : '路面';
      const corner = corners[cornerDirection(v)];
      const shape = isArc(v) ? '圆弧' : '斜边';
      return [
        hill ? '整理山体' : '铺路与印花',
        tool + (kind === 'notch' ? '内角' : '修边') + ' · ' + corner + shape,
        '用' +
          tool +
          (kind === 'notch' ? '「修边」在高处标记格上，点朝向凹口的' : '「修边」点每个标记格的') +
          corner +
          '角。从直角开始，点' +
          (isArc(v) ? '一次' : '两次') +
          '切换到' +
          shape +
          '。',
      ];
    }
    case 'road':
      return [
        '铺路与印花',
        '铺' + surfaces[v][0],
        '检查每块地板下方的四个地形格，确认干燥同高后再铺路。',
      ];
    case 'stamp':
      return [
        '铺路与印花',
        '盖「' + prints[v] + '」印花',
        '按地板格定位，印花中心对准四块地形的交点。',
      ];
    case 'water':
      return [
        '开挖水域',
        '在' + level(v) + '挖河',
        '沿标出的地形格挖河，保持水面同高。临崖处先核对下方落点，再开瀑布口。',
      ];
    case 'cut':
      return [
        '开挖水域',
        '河岸修边 · ' + corners[v],
        '用河流「修边」切去水格的' + corners[v] + '角，留出干岸。',
      ];
    case 'zone':
      return [
        '核对分区',
        '核对' + palette[v][0],
        v === 10
          ? '在游戏里试放桥或坡道，核对跨度、朝向和两端落脚处。'
          : '这是蓝图中的用地标记。核对边界，按自己的设计布置，无需铺成同色路面。',
      ];
  }
}

export function objectStep(items) {
  const item = items[0],
    plant = isPlant(item);
  const title = (plant ? '种植' : '摆放') + (item.name || definitions.get(item.id).name);
  const [w, d] = dimensions(item);
  const detail = plant
    ? '按地板格定位，确认是内陆草地或带嫩芽的土路。'
    : '从左下角定位，占地 ' +
      w +
      ' × ' +
      d +
      ' 格，朝' +
      ['南', '西', '北', '东'][item.turn] +
      '。已有的只核对位置和方向。';
  return {
    kind: plant ? 'plant' : 'item',
    phase: plant ? '种植' : '摆放物品',
    title,
    detail: item.top
      ? detail +
        ' 面向家具正面，从台面左下角 (0, 0) 数小格摆放' +
        item.top
          .map(
            (t) =>
              definitions.get(t.id).name +
              '（' +
              t.x +
              ', ' +
              t.y +
              '，朝' +
              ['南', '西', '北', '东'][(item.turn + t.turn) % 4] +
              '）',
          )
          .join('、') +
        '。'
      : detail,
    items,
    rects: items.map(itemRect),
    floor: true,
  };
}

export function fallStep(fall) {
  const { high, lip, banks, sides } = fall;
  const direction = (flow) => (flow === 1 ? '东' : flow === -1 ? '西' : flow === W ? '南' : '北');
  const landings = sides.flatMap((s) => s.landing);
  const names = sides.map((s) => direction(s.flow));
  const drops = sides.map((s, k) => names[k] + '侧' + level(s.low)).join('，');
  return {
    phase: '核对瀑布',
    kind: 'fall',
    title: names.join('、') + '向落水 · ' + lip.length + ' 格宽',
    detail:
      '瀑布口和两端干岸留在' +
      level(high) +
      '。落点连两端每排 ' +
      (lip.length + 2) +
      ' 格，' +
      drops +
      '。',
    cells: [...lip, ...banks, ...landings],
    rects: [...runs(lip), ...runs(landings)],
    fall,
    floor: false,
  };
}
