import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { root } from '../scripts/paths.js';
import { testItems } from './fixtures/items.js';
import { gameItems, prepareItems } from '../src/core/items.js';

test('SQLite 可离线查询变体、附属面和四向半格占地，拒绝覆盖已有库', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mobuild-items-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cache = testItems();
  prepareItems(cache)();
  const canPlan = gameItems.filter((r) => !r.restriction).length;
  const input = join(dir, '本地物品库.json');
  writeFileSync(input, JSON.stringify(cache));
  const file = join(dir, '本地物品.sqlite');
  const build = () =>
    spawnSync(process.execPath, [join(root, 'scripts/export-items.js'), file, input], {
      encoding: 'utf8',
    });
  const result = build();
  assert.equal(result.status, 0, result.stderr);
  const raw = readFileSync(file);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = (sql) => db.prepare(sql).all().map(Object.values);
    assert.deepEqual(rows('PRAGMA integrity_check'), [['ok']]);
    assert.deepEqual(rows('PRAGMA foreign_key_check'), []);
    assert.deepEqual(rows('SELECT revision FROM sources'), [[1911420]]);
    assert.deepEqual(rows('PRAGMA user_version'), [[2]]);
    assert.deepEqual(rows('SELECT load_value FROM items WHERE entity_type=9 AND entity_id=1550'), [
      [150],
    ]);
    assert.deepEqual(rows('SELECT count(*) FROM items WHERE can_plan AND load_value IS NULL'), [
      [0],
    ]);
    assert.deepEqual(rows('SELECT DISTINCT load_value FROM orientations WHERE entity_id=1515'), [
      [100],
    ]);
    assert.deepEqual(rows('SELECT count(*), sum(can_plan), sum(wiki_match=0) FROM items'), [
      [gameItems.length, canPlan, 5],
    ]);
    assert.deepEqual(
      rows("SELECT entity_id, w, d FROM items WHERE owner='云果' ORDER BY entity_id"),
      [
        [80022, 4, 5],
        [80028, 4, 5],
      ],
    );
    assert.deepEqual(
      rows("SELECT entity_id, plane_id FROM items WHERE name='得闲茶几' ORDER BY entity_id"),
      [
        [2286, 47],
        [152028, 7],
      ],
    );
    assert.deepEqual(
      rows(
        'SELECT plane_no,width,height FROM surfaces JOIN items USING(plane_id) WHERE entity_id=80073 ORDER BY plane_no',
      ),
      [
        [1, 2, 2],
        [2, 2, 2],
      ],
    );
    assert.deepEqual(
      rows('SELECT count(*) FROM excluded_cells JOIN items USING(plane_id) WHERE entity_id=1516'),
      [[12]],
    );
    assert.deepEqual(rows('SELECT turn,w,d FROM orientations WHERE entity_id=2353 ORDER BY turn'), [
      [0, 1, 0.5],
      [1, 0.5, 1],
      [2, 1, 0.5],
      [3, 0.5, 1],
    ]);
    assert.deepEqual(
      rows('SELECT col,row FROM ground_cells WHERE entity_id=2353 AND turn=1 ORDER BY row'),
      [
        [0, 0],
        [0, 1],
      ],
    );
    assert.deepEqual(
      rows('SELECT count(*) FROM ground_cells WHERE entity_id IN (80047,140013,1776)'),
      [[0]],
    );
    assert.deepEqual(rows('SELECT count(*) FROM ground_cells WHERE entity_id=80022 AND turn=3'), [
      [80],
    ]);
    const all = rows('SELECT id, turn, count(*) FROM ground_cells GROUP BY id, turn');
    assert.equal(all.length, canPlan * 4);
    const byId = new Map(gameItems.map((r) => [r.id, r]));
    for (const [id, , size] of all) {
      const spec = byId.get(id);
      assert.equal(size, spec.raw[0] * spec.raw[1], id);
    }
  } finally {
    db.close();
  }
  assert.equal(build().status, 1);
  assert.deepEqual(readFileSync(file), raw);
});
