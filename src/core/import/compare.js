import { idx, heightSource, N, W, worldBounds } from '../island.js';
import { referenceNames } from '../construction.js';
import { inBounds } from '../cache/lattice.js';
import { featureKey, isTree, isTrim, needsRampReview } from './features.js';

const directions = ['南', '西', '北', '东'];
const turns = ['', '西北', '东北', '东南', '西南'];
const half = (n) => Math.round(n * 2) / 2;
const cell = (i) => ({ x: worldBounds[0] + (i % W), z: worldBounds[3] - Math.floor(i / W) });

// A missing adjoining block can erase an exterior corner, or make it look
// isolated. A fair comparison requires the same measured neighbourhood.
function sameCornerCoverage({ x, z, kind }, a, b) {
  for (let u = x - 1; u <= x + 1; u++)
    for (let v = z - 1; v <= z + 1; v++) {
      if (!inBounds(u, v)) return false;
      const i = idx(u, v);
      if ((a.sources[i] === heightSource.corner) !== (b.sources[i] === heightSource.corner))
        return false;
      if (
        kind !== 'bank' &&
        (a.sources[i] === heightSource.land) !== (b.sources[i] === heightSource.land)
      )
        return false;
    }
  return true;
}

// Comparing evidence at a position does not establish the identity of an
// object. Group ambiguous centres, rather than pairing nearest neighbours.
function groupAt(snapshot, opposite, uncertain) {
  const other = opposite.survey;
  const groups = new Map();
  function add(type, p, detail, terrain = false, rotated) {
    const x = half(p.x),
      z = half(p.z),
      key = [type, x, z].join('/');
    const group = groups.get(key) ?? { x, z, type, terrain, details: [] };
    group.details.push(detail);
    if (rotated) group.rotated = rotated;
    groups.set(key, group);
  }
  const { features, houses, survey } = snapshot;
  if (survey.houseKnown && other.houseKnown)
    for (const p of houses) add('住宅', p, '朝' + directions[p.turn]);
  for (const p of features.entries) {
    if (p.kind === 'ramp') {
      if (survey.measured && other.measured && !uncertain.has(featureKey(p)))
        add('坡道', p, '向' + ['北', '东', '南', '西'][p.turn] + ' · 第 ' + p.level + ' 层');
    } else if (p.kind === 'bridge') {
      if (survey.bankKnown && other.bankKnown)
        add(
          '桥位',
          p,
          (p.axis === 'x' ? '东西' : '南北') +
            '向 · 内侧采样 ' +
            p.span +
            ' 格 · 第 ' +
            p.level +
            ' 层' +
            (p.raised ? ' · 中段抬高' : ''),
        );
    } else if (survey.limited || other.limited) continue;
    else if (isTree(p))
      add('树位', p, (p.kind === 'arc' ? '弧段' : '闭合') + ' · 第 ' + p.level + ' 层');
    else if (p.kind === 'low' || p.kind === 'farm') {
      const kind =
        survey.farmKnown && other.farmKnown
          ? p.kind === 'farm'
            ? '农田'
            : '低矮植物'
          : '低矮标记';
      add(kind, p, '第 ' + p.level + ' 层');
    } else if (p.kind === 'obstacle' && survey.houseKnown === other.houseKnown) {
      const turns = ' · ' + p.turns + '/' + p.turns2 + ' 角';
      add(
        '障碍轮廓',
        p,
        p.w + '×' + p.d + ' / ' + p.w2 + '×' + p.d2 + turns,
        false,
        p.d + '×' + p.w + ' / ' + p.d2 + '×' + p.w2 + turns,
      );
    } else if (
      isTrim(p) &&
      survey.measured &&
      other.measured &&
      !uncertain.has(featureKey(p)) &&
      sameCornerCoverage(p, snapshot.island, opposite.island)
    ) {
      const shape = !p.corner ? '直角' : p.corner > 4 ? '圆弧' : '斜边';
      add(
        p.kind === 'bank' ? '河岸' : p.kind === 'notch' ? '山体内角' : '山角',
        p,
        turns[p.turn] + shape,
        true,
      );
    }
  }
  return groups;
}

function changesAt(i, a, b, hasFarm) {
  if (a.sources[i] !== heightSource.corner || b.sources[i] !== heightSource.corner) return;
  const j = 3 * i;
  if (a.shapes[j] !== 3 || b.shapes[j] !== 3) return;
  const label = (t) => {
    const material = t.shapes[j + 1];
    const name = !material || (material === 1 && !hasFarm) ? '干地' : referenceNames[material];
    return name + ' · 第 ' + (t.shapes[j + 2] + 1) + ' 层';
  };
  const before = label(a),
    after = label(b);
  if (before !== after)
    return { ...cell(i), type: '原始地形', terrain: true, change: 'changed', before, after };
}

// A shared outline can rule out a different map, never identify the player.
// Compare the whole island even when the work site covers just a few cells.
export function checkIslandRange(a, b) {
  let shared = 0,
    union = 0;
  for (let i = 0; i < N; i++) {
    const left = a.shapes[3 * i] === 3,
      right = b.shapes[3 * i] === 3;
    if (left || right) union++;
    if (left && right) shared++;
  }
  if (!union || shared * 100 < 95 * union)
    throw Error('内陆范围差异过大，请选择同一座岛的地形缓存。');
  return shared / union;
}

export function compareSurveys(previous, current) {
  const changes = [];
  const a = previous.island,
    b = current.island;
  checkIslandRange(a, b);
  // Better coverage of one corner is not itself evidence of an edit.
  // Keep the other directions on that cell independently comparable.
  const uncertain = new Set();
  for (const snapshot of [previous, current])
    for (const p of snapshot.features.entries)
      if (needsRampReview(p) || (isTrim(p) && (p.corner === null || p.inset)))
        uncertain.add(featureKey(p));
  const from = groupAt(previous, current, uncertain),
    to = groupAt(current, previous, uncertain);
  const text = (p) => p?.details.sort().join('、') ?? '';
  for (const key of new Set([...from.keys(), ...to.keys()])) {
    const old = from.get(key),
      next = to.get(key);
    const before = text(old),
      after = text(next);
    if (before === after) continue;
    const { x, z, type, terrain } = next ?? old;
    const change = !before ? 'added' : !after ? 'removed' : 'changed';
    const swap = old?.details.length === 1 && next?.details.length === 1 && old.rotated === after;
    changes.push({ x, z, type, terrain, change, before, after, swap: !!swap });
  }
  const farm = previous.survey.farmKnown && current.survey.farmKnown;
  for (let i = 0; i < N; i++) {
    const entry = changesAt(i, a, b, farm);
    if (entry) changes.push(entry);
  }
  // OpenArea can lag behind a recovered navigation outline. Keep every
  // changed bit separate from the object count, even at matching locations.
  const fromOpen = new Set(previous.survey.open),
    toOpen = new Set(current.survey.open);
  const nearChanges = new Set(),
    markers = [];
  for (const { x, z } of changes) {
    for (let u = Math.floor(x) - 1; u <= Math.ceil(x) + 1; u++)
      for (let v = Math.floor(z) - 1; v <= Math.ceil(z) + 1; v++) {
        if (inBounds(u, v)) nearChanges.add(idx(u, v));
      }
  }
  for (let i = 0; i < N; i++) {
    if (fromOpen.has(i) === toOpen.has(i)) continue;
    markers.push({
      ...cell(i),
      type: '开放区标记',
      change: toOpen.has(i) ? 'added' : 'removed',
      separate: !nearChanges.has(i),
    });
  }
  return { changes, markers, unmatched: markers.filter((p) => p.separate).length };
}
