import { readMap, createProject, readProject, writeProject } from '../core/project.js';
import { appendStep } from '../core/layers.js';
import { createAgent } from '../core/agent.js';
import { itemStore, readItemFile } from '../items/file.js';
import { generateItems } from '../items/download.js';
import { itemReport, prepareItems, ItemDatabaseRequired } from '../core/items.js';
import { gardenProposal } from '../core/garden.js';
import fs from 'node:fs';
import path from 'node:path';
const help = `莫建（MoBuild）· island.cjs · Node.js 18+
  node island.cjs items-build [--out 莫建-物品库.json]
  node island.cjs items [名称、屋主、编号或宽×深] [--out items.json]
  node island.cjs task [--scope island|inland|X,Z,W,D] [--brief "设计要求"] [--out task.json]
  node island.cjs check patch.json [--scope X,Z,W,D]
  node island.cjs apply patch.json --out new.mobuild [--scope X,Z,W,D]
  node island.cjs demo [--out garden.json]
通用选项  --project 我的岛.mobuild   --board 蓝图编号   --items-file 本地物品库.json
仅 items-build 联网，从 CozyGameData 和 BWIKI 在本机生成物品库。省略 --out 时写入用户目录。
默认新建空白岛屿。读取项目时默认用上次保存的活动蓝图。所有输出文件须为新路径。`;
async function main() {
  const args = process.argv.slice(2),
    cmd = args.shift();
  if (!cmd || ['help', '--help', '-h'].includes(cmd)) {
    console.log(help);
    return;
  }
  if (!['items-build', 'items', 'task', 'check', 'apply', 'demo'].includes(cmd)) throw Error(help);
  const query = cmd === 'items' && !args[0]?.startsWith('--') ? args.shift() : undefined;
  const patchFile = cmd === 'check' || cmd === 'apply' ? args.shift() : null;
  const opt = new Map();
  while (args.length) {
    const k = args.shift(),
      v = args.shift();
    if (
      !['--out', '--items-file', '--scope', '--brief', '--board', '--project'].includes(k) ||
      v === undefined ||
      opt.has(k)
    )
      throw Error('无效选项 ' + k);
    opt.set(k, v);
  }
  function emit(data) {
    const text = JSON.stringify(data) + '\n';
    if (opt.has('--out')) fs.writeFileSync(opt.get('--out'), text, { flag: 'wx' });
    else process.stdout.write(text);
  }
  const store = itemStore();
  if (cmd === 'items-build') {
    const out = opt.get('--out');
    if ([...opt.keys()].some((k) => k !== '--out') || (out !== undefined && !/\.json$/i.test(out)))
      throw Error('生成物品库只接受 --out 新文件.json');
    if (out && fs.existsSync(out)) throw Error('目标已存在，请换用新文件名');
    const db = await generateItems({
      progress: (source, n, total) => {
        if (process.stderr.isTTY)
          console.error(source === 'wiki' ? 'BWIKI' : 'CozyGameData', n + '/' + total);
      },
    });
    const text = JSON.stringify(db);
    if (out) fs.writeFileSync(out, text, { flag: 'wx', mode: 0o600 });
    else await store.write(text);
    console.log(
      JSON.stringify({
        ok: true,
        count: db.records.length,
        file: out || store.file,
        sources: db.sources,
      }),
    );
    return;
  }
  async function loadItems() {
    const data = opt.has('--items-file')
      ? await readItemFile(opt.get('--items-file'))
      : await store.read();
    if (!data)
      throw Error(
        '请先运行 node island.cjs items-build 生成本地物品库，或用 --items-file 指定物品库 JSON',
      );
    prepareItems(data)();
  }
  if (cmd === 'items') {
    if ([...opt.keys()].some((k) => !['--out', '--items-file'].includes(k)))
      throw Error('物品查询只接受搜索词、--items-file 和 --out');
    await loadItems();
    return emit(itemReport(query));
  }
  const template = path.join(__dirname, '..', '莫建.html');
  const island = readMap(fs.readFileSync(template, 'utf8'));
  let project;
  if (opt.has('--items-file')) await loadItems();
  if (opt.has('--project')) {
    const text = fs.readFileSync(opt.get('--project'), 'utf8');
    try {
      project = readProject(text, island.shapes);
    } catch (error) {
      if (!(error instanceof ItemDatabaseRequired) || opt.has('--items-file')) throw error;
      await loadItems();
      project = readProject(text, island.shapes);
    }
  } else project = createProject(island);
  if (project.terrain) island.useTerrain(project.terrain, true);
  island.lots = project.lots;
  const IslandAgent = createAgent(island);
  const i = opt.has('--board')
    ? project.boards.findIndex((b) => b.id === opt.get('--board'))
    : project.active;
  if (i < 0) throw Error('未找到蓝图，可选编号 ' + project.boards.map((b) => b.id).join('、'));
  const board = project.boards[i];
  const env = {
    page: board.id,
    plan: board.plan,
    stack: board.stack,
    ref: project.settings.original,
  };
  let scope = opt.get('--scope');
  if (scope !== undefined && !['island', 'inland'].includes(scope)) {
    if (!/^\d+,\d+,\d+,\d+$/.test(scope)) throw Error('--scope 需要 island、inland 或 X,Z,W,D');
    scope = scope.split(',').map(Number);
  }
  if (cmd === 'task')
    return emit(IslandAgent.context(env, scope ?? 'island', opt.get('--brief') || ''));
  if (cmd === 'demo') {
    if (scope !== undefined) throw Error('demo 使用固定示例选区，无需 --scope');
    const patch = gardenProposal(IslandAgent.context(env, [361, 237, 44, 36]).reply);
    IslandAgent.check(env, patch);
    return emit(patch);
  }
  if (!patchFile || fs.statSync(patchFile).size > 2000000)
    throw Error('请提供 2 MB 以内的提案 JSON 路径');
  const patch = IslandAgent.parse(fs.readFileSync(patchFile, 'utf8'));
  const { plan, stats } = IslandAgent.check(env, patch, scope);
  if (cmd === 'check') return emit({ ok: true, ...stats });
  const out = opt.get('--out');
  if (!out || !out.toLowerCase().endsWith('.mobuild'))
    throw Error('apply 需要 --out 新项目.mobuild');
  board.stack = appendStep(board.stack, board.plan, plan, 'agent', '应用方案 · ' + stats.title);
  board.plan = plan;
  project.active = i;
  const result = writeProject(project);
  fs.writeFileSync(out, result, { flag: 'wx' });
  console.log(JSON.stringify({ ok: true, out, ...stats }));
}
main().catch((e) => {
  console.error(JSON.stringify({ ok: false, error: e.message }));
  process.exitCode = 1;
});
