import { DatabaseSync } from 'node:sqlite';
import { constants, copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { itemStore, readItemFile } from '../src/items/file.js';
import { itemReport, prepareItems } from '../src/core/items.js';

// Keep the editor, CLI and normal build independent of node:sqlite. Only the
// standalone database export needs a SQLite runtime.
function populate(db) {
  const { sources, units, scope, items } = itemReport();
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(readFileSync(new URL('./items.sql', import.meta.url), 'utf8'));
  db.exec('BEGIN');
  db.prepare('INSERT INTO sources VALUES(?,?,?,?,?,?,?)').run(
    sources.revision,
    sources.branch,
    sources.build,
    sources.entities,
    sources.wiki,
    units,
    scope,
  );
  const plane = db.prepare('INSERT INTO planes VALUES(?)');
  const surface = db.prepare('INSERT INTO surfaces VALUES(?,?,?,?)');
  const blocked = db.prepare('INSERT INTO excluded_cells VALUES(?,?,?,?)');
  const add = db.prepare(`INSERT INTO items (
    id, entity_type, entity_id, name, category, series, owner, level, half_w, half_d,
    wiki, wiki_match, restriction, variant_of, plane_type, place_id, plane_id,
    fine_x, fine_z, collide_check, client_size, water, load_value
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const seen = new Set();
  for (const r of items) {
    if (r.planeId && !seen.has(r.planeId)) {
      seen.add(r.planeId);
      plane.run(r.planeId);
      r.surfaces.forEach(({ width, height, excluded }, index) => {
        surface.run(r.planeId, index + 1, width, height);
        for (const [x, y] of excluded) blocked.run(r.planeId, index + 1, x, y);
      });
    }
    add.run(
      r.id,
      r.type,
      r.entityId,
      r.name,
      r.group,
      r.series ?? null,
      r.owner ?? null,
      r.level ?? null,
      ...r.raw,
      r.wiki ?? null,
      r.wiki ? Number(r.wikiMatch) : null,
      r.restriction,
      r.variantOf ?? null,
      r.planeType ?? null,
      r.placeId ?? null,
      r.planeId ?? null,
      ...(r.fineRaw ?? [null, null]),
      r.collideCheck ?? null,
      Number(!!r.clientSize),
      Number(!!r.water),
      r.loadValue,
    );
  }
  db.exec('COMMIT');
  return items.length;
}

function writeDatabase(output) {
  if (!output || !output.toLowerCase().endsWith('.sqlite'))
    throw Error('请指定新的 .sqlite 文件路径');
  const dir = mkdtempSync(join(tmpdir(), 'mobuild-items-'));
  const file = join(dir, 'items.sqlite');
  try {
    const db = new DatabaseSync(file);
    let count;
    try {
      count = populate(db);
    } finally {
      db.close();
    }
    copyFileSync(file, output, constants.COPYFILE_EXCL);
    console.log('已导出 ' + count + ' 条物品和建筑记录到 ' + output);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
try {
  const data = process.argv[3] ? await readItemFile(process.argv[3]) : await itemStore().read();
  if (!data) throw Error('请先执行 npm run items:build，或在输出路径后指定本地物品库 JSON');
  prepareItems(data)();
  writeDatabase(process.argv[2]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
