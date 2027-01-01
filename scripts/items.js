// Generate directly from the two public sources, or reproduce a local snapshot offline.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildItemData, itemTables } from '../src/core/item-source.js';
import { itemStore } from '../src/items/file.js';
import { generateItems } from '../src/items/download.js';

async function run() {
  const [folder, wikiFile, flag, ...rest] = process.argv.slice(2);
  if (!!folder !== !!wikiFile || (flag && flag !== '--check') || rest.length)
    throw Error(
      '用法为 npm run items:build，或 node scripts/items.js CozyGameData目录 家具筛选.html [--check]',
    );
  const store = itemStore();
  let data;
  if (folder) {
    const inputs = Object.fromEntries(
      itemTables.map((path) => [
        path,
        JSON.parse(readFileSync(resolve(folder, path + '.json'), 'utf8')),
      ]),
    );
    const html = readFileSync(wikiFile, 'utf8');
    const revision = Number(html.match(/"wgRevisionId":(\d+)/)?.[1]);
    data = buildItemData(inputs, html, revision);
  } else {
    data = await generateItems({
      progress: (name, n, total) =>
        console.log(name === 'wiki' ? 'BWIKI' : 'CozyGameData', n + '/' + total),
    });
  }
  const text = JSON.stringify(data);
  if (flag) {
    if (JSON.stringify(await store.read()) !== text) throw Error('本地物品库与来源快照不一致');
  } else await store.write(text);
  console.log(
    (flag ? '已核对 ' : '已在本机生成 ') + data.records.length + ' 条物品和建筑记录',
    store.file,
  );
}
run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
