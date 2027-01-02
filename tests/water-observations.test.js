import assert from 'node:assert/strict';
import test from 'node:test';
import { idx } from '../src/core/island.js';
import {
  compareTrials,
  recordObservation,
  readObservations,
  saveObservations,
} from '../src/core/builder/observations.js';
const i = idx(409, 238);
const view = {
  historical: false,
  planned: false,
  byIndex: new Map([
    [
      i,
      {
        height: 1,
        cells: [i, i + 1],
        banks: [i - 1],
        shore: 6,
        upstream: [2],
        downstream: [],
        pending: false,
      },
    ],
  ]),
  markers: { Fishing: [] },
};
const row = {
  trial: '下游 1',
  scenario: '瀑布下游',
  variable: '面积',
  phase: '改造前',
  version: 'beta 测试',
  minutes: 5,
  x: 409,
  z: 238,
  result: '观察到鱼',
  note: '',
};
test('实测仅由玩家登记，保存改造变量与当时的地形依据。无缓存标记也能留下反例', () => {
  const before = recordObservation(row, view, 1200);
  assert.deepEqual(before.pool, {
    height: 1,
    area: 2,
    banks: 1,
    shore: 6,
    upstream: 1,
    downstream: 0,
    pending: false,
  });
  assert.equal(before.fishing, false);
  const after = recordObservation(
    { ...row, phase: '改造后', result: '反例', note: '面积更大，未观察到鱼' },
    { ...view, markers: {} },
    2400,
  );
  assert.equal(after.fishing, null);
  const missed = recordObservation({ ...row, result: '未观察到', z: 239 }, view, 2500);
  assert.equal(missed.pool, null);
  const text = saveObservations([before, after, missed]);
  assert.deepEqual(readObservations(text), [before, after, missed]);
  assert.doesNotMatch(text, /Uid_|SceneCache|shapes|\.mobuild/);
});
test('待刷新时禁止把推演写成实测，缺版本、无效时间、混合变量和越界坐标不进入对照', () => {
  for (const patch of [{ planned: true }, { historical: true }])
    assert.throws(() => recordObservation(row, { ...view, ...patch }, 4000), /实景/);
  for (const patch of [
    { x: 515 },
    { z: 131 },
    { z: 222.5 },
    { variable: '面积、连通性' },
    { minutes: 0 },
    { minutes: Infinity },
    { version: ' ' },
    { result: '反例', note: '' },
  ])
    assert.throws(() => recordObservation({ ...row, ...patch }, view, 4200));
  const valid = JSON.parse(saveObservations([recordObservation(row, view, 5000)]));
  assert.throws(() => readObservations('{'));
  for (const patch of [
    { version: 3 },
    { records: '123' },
    { records: [{ ...row, x: 9999 }] },
    { records: Array(1001).fill(valid.records[0]) },
  ])
    assert.throws(() => readObservations(JSON.stringify({ ...valid, ...patch })));
});

test('只有同组、同版、同一场景和变量才对照，单列反例，不把未见鱼或重复坐标算作新见鱼点', () => {
  const before = recordObservation(row, view, 1300);
  const after = recordObservation(
    { ...row, phase: '改造后', result: '未观察到', x: 410, minutes: 12 },
    view,
    2500,
  );
  const second = recordObservation(
    { ...row, phase: '改造后', result: '反例', note: '出现条件未满足' },
    view,
    3100,
  );
  const others = [
    { trial: '下游 2' },
    { version: '下一版' },
    { scenario: '平地池' },
    { variable: '落差' },
  ].map((patch) => recordObservation({ ...row, ...patch }, view, 4200));
  const groups = compareTrials([before, after, second, ...others]);
  assert.equal(groups.length, 5);
  assert.deepEqual(groups[0].positions, [i, i + 1]);
  assert.deepEqual(groups[0].before, { count: 1, seen: 1, missed: 0, exceptions: 0, minutes: 5 });
  assert.deepEqual(groups[0].after, { count: 2, seen: 0, missed: 1, exceptions: 1, minutes: 17 });
  assert.equal(groups[0].paired, true);
  assert.ok(groups.slice(1).every((g) => !g.paired));
  assert.deepEqual(compareTrials([]), []);
});
