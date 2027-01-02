import { cornerDirection, isArc } from '../corners.js';
import { W, palette } from '../island.js';
import { definitions, dimensions, prints, surfaces } from '../construction.js';
import { gameLevel, isPlant } from '../rules.js';
import { structureName, styleName } from '../structures.js';
import { runs, itemRect } from './geometry.js';

const corners = ['', '左上', '右上', '右下', '左下'];
const floors = new Set(['underlay', 'road', 'roadCut', 'stamp', 'zone']);
const level = (n) => '第 ' + gameLevel(n) + ' 层';

// A coloured area reserves space in the drawing. It never supplies a
// material, a planting position or an actual bridge.
const zoneNotes = {
  2: '红框是给广场留的空地。想留出活动空间，就先别摆满家具。',
  4: '红框里计划保留草地。想让草地露出来，铺路时绕开这里就行。',
  5: '红框是预留的花园。打算种花就先留出空位，现在不用种。',
  6: '红框是预留的农田。打算种作物就先留出这块地，现在不用开垦。',
  7: '红框是蓝图预留的林地。打算以后种树，就先把这里留空，现在不用种。',
  8: '红框是预留的街区。布置房屋时，记得给出入口和道路留出空间。',
  9: '红框是给设施留的位置。准备放什么、要留多大，可以按实际需要调整。',
  10: '红框是桥或坡道的预留位置，不用在游戏里做标记。想建的话，等地形做好后再试放，检查方向和跨度，看看两端能否接上。',
};

export function cellStep(kind, value, cells, rects = runs(cells)) {
  const [phase, title, detail] = instruction(kind, value);
  return { kind, value, phase, title, detail, cells, rects, floor: floors.has(kind) };
}

function instruction(kind, v) {
  switch (kind) {
    case 'fill':
      return [
        '先填河',
        '填平' + level(v) + '的水域',
        '只填红框内的水格，暂时保持当前高度。还需升降或重新挖水的地方会在后面分步标出。',
      ];
    case 'estimate':
      return [
        '核对现场',
        '查看实际层高',
        '底图估计红框内是' +
          level(v) +
          '。先在游戏里看一眼，如果高度不同，按实际层高算要升降几层。',
      ];
    case 'wet':
      return [
        '核对现场',
        '看看这里有没有水',
        '底图显示红框内可能有水，估计在' +
          level(v) +
          '。对照「最终布局」，如果这里确实有水，又要改高度或变成干地，先填河。',
      ];
    case 'underlay':
      return [
        '核对现场',
        '试试挖河后能否保留铺装',
        '红框内的路面或印花会和水域重叠。想保留铺装，先在一小块干地上试铺，再挖河看看铺装还在不在。',
      ];
    case 'lower':
      return [
        '整理山体',
        '降到' + level(v),
        '用「降低一层」把红框内的地面从' +
          level(v + 1) +
          '削到' +
          level(v) +
          '。已经降到这一层的格子不用再削。',
      ];
    case 'raise':
      return [
        '整理山体',
        '升到' + level(v),
        '用「升高一层」把红框内的地面从' +
          level(v - 1) +
          '垫到' +
          level(v) +
          '。已经够高的格子不用再垫。整片同高后再往上建。',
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
          '「修边」，' +
          (kind === 'notch' ? '在红框内较高的那格，点朝向凹口的' : '点红框内每一格的') +
          corner +
          '角。' +
          '从直角开始，点' +
          (isArc(v) ? '一次' : '两次') +
          '修成' +
          shape +
          '。形状对了就停。',
      ];
    }
    case 'road':
      return [
        '铺路与印花',
        '铺' + surfaces[v][0],
        '在红框内铺路。每块路砖下面的四格地面都要在同一层，而且不能有水。已经铺好同款路面的地方可以略过。',
      ];
    case 'stamp':
      return [
        '铺路与印花',
        '盖「' + prints[v] + '」印花',
        '在红框内盖印花。把图案中心对准地板格的中心，也就是四个地形格相交的地方。',
      ];
    case 'water':
      return [
        '开挖水域',
        '在' + level(v) + '挖河',
        '沿红框挖河，让整片水面保持同高。遇到悬崖，先看下方接水的那一排是否平整，再挖通瀑布口。',
      ];
    case 'cut':
      return [
        '开挖水域',
        '河岸修边 · ' + corners[v],
        '用河流「修边」点红框内水格的' +
          corners[v] +
          '角，把这一角留作河岸。已经是斜边就不用再点。',
      ];
    case 'zone':
      return [
        '用地参考',
        palette[v][0] + '（可跳过）',
        zoneNotes[v] + (v === 10 ? '' : '游戏里不用做标记，也不用照着颜色铺地。'),
      ];
  }
}

export function structureStep(s) {
  const bridge = s.kind === 'bridge';
  const direction = ['北', '东', '南', '西'][s.turn];
  return {
    kind: 'structure',
    phase: '桥梁与坡道',
    title:
      (bridge ? '架设' : '搭建') +
      structureName(s) +
      ' · ' +
      (bridge ? (s.turn % 2 ? '东西向' : '南北向') : '向' + direction + '上坡'),
    detail:
      (s.id ? styleName(s) + '示意，按所选型号试放。' : '') +
      '宽 ' +
      s.w +
      ' 格，长 ' +
      s.d +
      ' 格。' +
      (bridge
        ? '先在两岸试放，桥头各搭等高干岸半格。桥下可留同层水面，也可跨更低的水面或干沟。' +
          (s.style === 'teak' ? '占地框保持水平，桥面中段自行抬高半格，无需垫高地形。' : '')
        : '从低处向' +
          direction +
          '上升一层。坡脚在低处占 2.5 格，坡顶搭上高地半格。请在游戏中试放核对。'),
    floor: true,
    items: [s],
    rects: [itemRect(s)],
  };
}

export function objectStep(items) {
  const item = items[0],
    plant = isPlant(item);
  const title = (plant ? '种植' : '摆放') + (item.name || definitions.get(item.id).name);
  const [w, d] = dimensions(item);
  const detail = plant
    ? '每个红框是一个种植位置。先确认脚下是内陆草地或带嫩芽标记的土路，已经种好的地方不用重种。'
    : '把物品左下角对准红框左下角。占地 ' +
      w +
      ' × ' +
      d +
      ' 格，朝' +
      ['南', '西', '北', '东'][item.turn] +
      '。位置和朝向都对就不用移动。';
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
      '瀑布口两端各留 1 格干岸，和瀑布口同在' +
      level(high) +
      '。检查下方接水的位置，算上两端，每排 ' +
      (lip.length + 2) +
      ' 格都要同高。' +
      drops +
      '。',
    cells: [...lip, ...banks, ...landings],
    rects: [...runs(lip), ...runs(landings)],
    fall,
    floor: false,
  };
}
