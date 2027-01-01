import { W, idx, heightSourceNames, heightMarker } from '../src/core/island.js';

// Group adjacent holes for a single camera visit, never for interpolation.
// Keep locked land separate. Heights on the rim can themselves be estimates.
const northFirst = (a, b) => b.z - a.z || a.x - b.x;

export function inspectionGroups(island, survey) {
  const holes = new Map();
  // Number the original gaps before excluding checked cells. References in
  // field notes must not shift when an earlier group has been resolved.
  const missing = survey.filter((r) => r.navLevel === undefined).sort(northFirst);
  for (const { x, z } of missing) {
    holes.set(idx(x, z), !!island.fixedAt(x, z));
  }
  const groups = new Map();
  let number = 0;
  for (const [start, locked] of holes) {
    if (groups.has(start)) continue;
    const group = { number: ++number };
    const queue = [start],
      rim = new Set();
    let wet = false;
    groups.set(start, group);
    for (const i of queue) {
      for (const j of [i - W, i - 1, i + 1, i + W]) {
        if (!holes.has(j)) {
          if (island.shapes[3 * j] !== 3) continue;
          rim.add(island.shapes[3 * j + 2] + 1);
          if (island.shapes[3 * j + 1] === 3) wet = true;
        } else if (holes.get(j) === locked && !groups.has(j)) {
          groups.set(j, group);
          queue.push(j);
        }
      }
    }
    group.size = queue.length;
    group.levels = [...rim]
      .sort()
      .map((level) => level + '层')
      .join('、');
    [group.kind, group.step] = locked
      ? ['固定用地', '核对保护边界或新角点，不在固定区试施工']
      : wet
        ? ['邻接水面', '逐行辨认岸线和落差，再核对上下游层高']
        : rim.size > 1
          ? ['多层交界', '由两侧平台向内数格，逐格核对台阶转折']
          : ['周边同层', '换视角核对遮挡下的地形或补采角点，勿按邻格填平'];
  }
  return groups;
}

// Keep generated checklists separate from the reference and user projects.
// Columns use the visible game levels (1–8), including a real first level.
export function terrainReports(island, survey) {
  const pending = [
    [
      'X',
      'Z',
      '底图保留层',
      '旧值来源',
      '待定原因',
      '默认固定用地',
      '复核组',
      '组内格数',
      '组外相邻参考层',
      '复核分类',
      '复核步骤',
    ],
  ];
  const changed = [
    [
      'X',
      'Z',
      '旧层高',
      '校准层高',
      '层差',
      '旧值来源',
      '校准来源',
      '寻路片区',
      '同片区原始角点数',
      '采样覆盖',
      '复核提示',
    ],
  ];
  const ordered = survey.slice().sort(northFirst);
  const groups = inspectionGroups(island, survey);
  for (const {
    x,
    z,
    previous,
    previousSource,
    source,
    level,
    navLevel,
    region,
    anchors,
    coverage,
  } of ordered) {
    const was = heightSourceNames[previousSource],
      why = heightSourceNames[source];
    if (heightMarker(source) === 2) {
      const locked = island.fixedAt(x, z);
      const group = groups.get(idx(x, z));
      pending.push([
        x,
        z,
        previous + 1,
        was,
        why,
        locked ? '是' : '否',
        group?.number ?? '片区' + region,
        group?.size ?? '',
        group?.levels ?? '',
        group?.kind ?? '片区缺参照',
        group?.step ??
          '先辨水陆再核对干地第' + (navLevel + 1) + '层或水面第' + (navLevel + 2) + '层',
      ]);
    } else if (level !== previous || island.shapes[3 * idx(x, z) + 1] === 3) {
      const checks = [];
      if (navLevel !== undefined && !anchors && previous !== navLevel && previous !== navLevel + 1)
        checks.push('旧值与水陆候选均不符');
      if (Math.abs(level - previous) >= 2) checks.push('高差至少两层');
      if (level === previous) checks.push('仅补水面');
      changed.push([
        x,
        z,
        previous + 1,
        level + 1,
        level - previous,
        was,
        why,
        region,
        region ? anchors : '',
        ['无寻路面', '仅 V2', '仅 PlayCover', '两份一致'][coverage],
        checks.join('、'),
      ]);
    }
  }
  const csv = (rows) => '\ufeff' + rows.map((row) => row.join(',')).join('\r\n') + '\r\n';
  return { 'V2-层高待定.csv': csv(pending), 'V2-校准差异.csv': csv(changed) };
}
