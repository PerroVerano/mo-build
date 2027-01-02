import { isStructure } from '../../core/structures.js';
import { definitions } from '../../core/construction.js';
import { isTree, isTrim, isPlantSite } from '../../core/import/features.js';
import { idx, W, worldBounds } from '../../core/island.js';

const turns = ['', '西北', '东北', '东南', '西南'];
const kinds = { stone: '石头', ball: '雪球', snow: '雪堆', stool: '小凳' };
const change = { added: '新增', removed: '消失', changed: '变化' };
const coordinate = (v) => String(+v.toFixed(2));

export function describePoint(p, model) {
  const position = 'X ' + coordinate(p.x) + '　Z ' + coordinate(p.z);
  const title = (text) => text + '　' + position;
  const level = '第 ' + p.level + ' 层';
  if (p.type === '开放区标记')
    return [
      title(change[p.change] + ' · ' + p.type),
      p.separate ? '附近没有可比的布局变化，标记可能滞后' : '附近有布局变化，无法据此确定关联',
    ];
  if (p.change)
    return [
      title(change[p.change] + ' · ' + p.type),
      (p.before || '无') + ' → ' + (p.after || '无') + (p.swap ? ' · 疑似转向' : ''),
    ];
  if (p.kind === 'obstacle')
    return [
      title(p.hint ? '近似' + kinds[p.hint] + '样本' : '未分类障碍'),
      p.w +
        '×' +
        p.d +
        ' / ' +
        p.w2 +
        '×' +
        p.d2 +
        ' 单位' +
        (p.w === p.d ? '' : p.w > p.d ? ' · 东西向' : ' · 南北向'),
    ];
  if (p.kind === 'ramp')
    return [
      title('向' + ['北', '东', '南', '西'][p.turn] + '上坡'),
      level +
        ' → 第 ' +
        (p.level + 1) +
        ' 层' +
        (p.missing
          ? ' · ' +
            p.missing.map((i) => ['坡脚', '下段', '上段', '坡顶'][i]).join('、') +
            '缺测 · ' +
            (p.probe ? '双寻路面侧向补查' : '其余三点推算') +
            '，请手动核对'
          : '') +
        (p.neighbor
          ? ' · 并排，宽 2 格时合并 ' +
            (p.turn % 2
              ? 'Z ' + coordinate(p.z + p.neighbor.offset)
              : 'X ' + coordinate(p.x + p.neighbor.offset)) +
            ' 列'
          : ''),
    ];
  if (p.kind === 'bridge') {
    const detail = [level];
    if (p.raised) detail.push('桥面中段抬高约半格，宽 2 格示意，型号待核');
    if (model)
      detail.push('总长 ' + model.d + ' 格', '净跨 ' + (model.d - 1) + ' 格', '两端各半格');
    else detail.push('内侧采样 ' + p.span + ' 格');
    return [title((p.axis === 'x' ? '东西' : '南北') + '向'), detail.join(' · ')];
  }
  if (isTrim(p)) {
    const label =
      p.kind === 'bank'
        ? '河岸'
        : p.kind === 'notch'
          ? '山体内角'
          : p.isolated
            ? '独立山角'
            : '山角';
    const shape =
      p.corner === null ? '待核' : p.corner === 0 ? '直角' : p.corner > 4 ? '圆弧' : '斜边';
    const direction = turns[p.turn] + '角';
    const detail = [level];
    if (!p.multiple) detail.push(direction);
    if (p.kind === 'notch') detail.push('从高处点向凹口');
    if (p.inset)
      detail.push(p.kind === 'notch' ? '格心缺测，按格内山顶推算' : '格心缺测，按格内山脚推算');
    else if (p.sampled) detail.push('地形按支撑点推算');
    if (!p.corner) detail.push(p.reason || '保留原貌');
    return [
      title(
        (p.multiple ? direction + (p.kind === 'notch' ? ' · 内角' : '') : label) + ' · ' + shape,
      ),
      detail.join(' · '),
    ];
  }
  if (p.kind === 'missing') return [title('未见标记'), '与重复排布不同，不补种'];
  const type = {
    tree: '树位 · 闭合',
    arc: '弧段 ' + p.angle + '°',
    farm: '农田',
    low: p.unverifiedFarm ? '待排除农田' : '花或灌木',
  }[p.kind];
  const reason = {
    bed: '花田排列',
    extra: '花田额外标记',
  }[p.plot];
  const detail = [
    level,
    reason,
    p.partial ? '部分覆盖' : '',
    p.suggestion ? '建议' + definitions.get(p.suggestion).name : '',
  ].filter(Boolean);
  return [title(type), detail.join(' · ')];
}

export const selectable = (p) => isPlantSite(p) || isStructure(p) || (isTrim(p) && !!p.corner);
export const layoutSummary = (list, totalPlants = 0) => {
  const trims = list.filter(isTrim).length,
    bridges = list.filter((p) => p.kind === 'bridge').length,
    ramps = list.filter((p) => p.kind === 'ramp').length,
    models = list.filter((p) => isStructure(p) && p.symbol !== 'mark').length;
  return (
    '修边 ' +
    trims +
    ' · 桥位 ' +
    bridges +
    (ramps ? ' · 坡道 ' + ramps : '') +
    ' · 植物 ' +
    (list.length - trims - bridges - ramps) +
    (totalPlants ? ' / ' + totalPlants : '') +
    (models ? ' · 桥坡模型 ' + models : '')
  );
};

export function sections(features, comparison) {
  const { entries, beds, farmKnown } = features;
  const groups = [];
  function add(id, label, list, hint, options = {}) {
    if (!list.length && id !== 'changes') return;
    groups.push({ id, label, list, hint, count: list.length, filters: [], frames: [], ...options });
  }
  const trim = entries.filter(isTrim);
  const count = trim.filter((p) => p.corner).length;
  add(
    'trim',
    '修边',
    trim,
    '山体内角标在朝向凹口的高处格。每个角可单独勾选。河岸斜切会在原水面写入河流和切角。直角与待核山角保留原貌。',
    {
      count,
      filters: [
        ['可修边', (p) => p.corner],
        ['山角斜边', (p) => p.kind === 'ridge' && p.corner && p.corner <= 4],
        ['山角圆弧', (p) => p.corner > 4],
        ['推算地形上的修边', (p) => p.sampled && p.corner],
        ['河岸斜切', (p) => p.kind === 'bank'],
        ['保留直角', (p) => p.corner === 0],
        ['待核山角', (p) => p.corner === null],
        ['山体内角', (p) => p.kind === 'notch'],
      ],
    },
  );
  add(
    'bridge',
    '桥位',
    entries.filter((p) => p.kind === 'bridge'),
    '按两岸和桥面高度推算，总长含桥头共 4–7 格。并排桥可单独选择。点坐标看桥头，可换款式、绑定型号或只留标记。',
  );
  add(
    'ramp',
    '坡道',
    entries.filter((p) => p.kind === 'ramp'),
    '箭头指向高一层的干地。低处占 2.5 格，坡顶搭半格。缺测、并排项须手选。并排时选一座宽坡或分别选窄坡。',
    {
      filters: [
        ['完整采样', (p) => !p.missing],
        ['缺测待核', (p) => !!p.missing],
        ['并排待核', (p) => !!p.neighbor],
      ],
    },
  );
  add(
    'trees',
    '树木',
    entries.filter(isTree),
    '坐标对应树心所在的地板格。建议用 1 × 1 小树示意，换树种后重新检查占地。靠崖弧段和支撑待定的树位请逐棵核对。',
    {
      filters: [
        ['闭合轮廓', (p) => p.kind === 'tree'],
        ['靠崖弧段', (p) => p.kind === 'arc'],
      ],
    },
  );
  add(
    'low',
    farmKnown ? '花与灌木' : '低矮标记',
    entries.filter((p) => p.kind === 'low'),
    farmKnown
      ? '花和灌木共用一种标记。建议来自花田的重复排列，其他位置请逐格指定。杂草和空格暂时无法区分。'
      : '缺少 Farmland.bin，标记可能包含农田。本组只能逐格指定植物。' +
          (beds.length ? '有重复排列的地块可在「花田候选」中逐块核对。' : ''),
    {
      filters: [
        ['花田排列', (p) => p.suggestion],
        ['种类未定', (p) => !p.suggestion],
        ['部分覆盖', (p) => p.partial],
      ],
    },
  );
  if (beds.length) {
    const missing = beds.flatMap((b) =>
      b.missing.map((i) => ({
        kind: 'missing',
        x: worldBounds[0] + (i % W),
        z: worldBounds[3] - Math.floor(i / W),
      })),
    );
    const sites = [...entries.filter((p) => p.plot === 'bed' || p.plot === 'extra'), ...missing];
    const positions = new Map(sites.map((p) => [idx(p.x, p.z), p]));
    const plots = beds.map((frame) => ({
      frame,
      sites: [...frame.flowers, ...frame.extra, ...frame.missing]
        .sort((a, b) => a - b)
        .map((i) => positions.get(i))
        .filter(Boolean),
    }));
    add(
      'beds',
      farmKnown ? '花田' : '花田候选',
      sites,
      '铺装围出的 ' +
        beds.length +
        ' 块地有重复排列。' +
        (farmKnown
          ? '与「花与灌木」共用选择。'
          : '缺少农田数据，请在筛选栏选择一块，确认没有农田后再选用本块花位。') +
        '额外标记需逐格核对，缺少标记的位置不补种。',
      {
        count: beds.length,
        frames: beds,
        plots,
        confirmPlot: !farmKnown,
        filters: [
          ['符合排列', (p) => p.plot === 'bed'],
          ['额外标记', (p) => p.plot === 'extra'],
          ['未见标记', (p) => p.kind === 'missing'],
        ],
      },
    );
  }
  add(
    'farm',
    '农田',
    entries.filter((p) => p.kind === 'farm'),
    '农田已经随底图导入，下列位置也有低矮植物标记，已排除重复种植。',
  );
  add(
    'obstacles',
    '障碍',
    entries.filter((p) => p.kind === 'obstacle'),
    '按两张寻路网格的缺口外框比对实测样本。12 单位约为一格，外框小于或大于真实占地都有可能。这里只展示线索，不导入物品。',
    {
      filters: [
        ['样本相似', (p) => p.hint],
        ['未分类', (p) => !p.hint],
      ],
    },
  );
  if (comparison) {
    const { markers, unmatched } = comparison;
    if (markers.length)
      add(
        'open',
        '开放区',
        markers,
        '只比较 OpenArea.bin 的标记。标记可能晚于寻路轮廓更新，无法据此判断物品是否还在。',
        {
          filters: [
            ['新增标记', (p) => p.change === 'added'],
            ['消失标记', (p) => p.change === 'removed'],
            ['附近未见布局变化', (p) => p.separate],
          ],
        },
      );
    const hint =
      '旧缓存 → 本次导入。变化只表示位置或轮廓不同。' +
      (markers.length
        ? '另有 ' +
          markers.length +
          ' 格开放区标记变化' +
          (unmatched
            ? '，其中 ' + unmatched + ' 格附近未见布局变化，标记可能滞后。'
            : '，可在「开放区」查看。')
        : '开放区标记无变化。') +
      (comparison.warning || '');
    add('changes', '变化', comparison.changes, hint, {
      filters: [
        ['新增', (p) => p.change === 'added'],
        ['消失', (p) => p.change === 'removed'],
        ['变化', (p) => p.change === 'changed'],
        ...Array.from(new Set(comparison.changes.map((p) => p.type)), (type) => [
          type,
          (p) => p.type === type,
        ]),
      ],
    });
  }
  return groups;
}
