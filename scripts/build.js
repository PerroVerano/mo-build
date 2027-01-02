import { itemEndpoints } from '../src/items/download.js';
import { itemTables } from '../src/core/item-source.js';
import { exampleProject } from '../src/core/example.js';
import { builtins } from '../src/core/library.js';
import { writeProject, writePart } from '../src/core/project.js';
import { readTheme } from '../src/renderer/theme/model.js';
import welcome from '../src/main/welcome.cjs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { zipSync } from 'fflate';
import {
  dist,
  examples,
  kit,
  kitFiles,
  kitZip,
  page,
  root,
  checkOutputs,
  web,
  webPage,
  webLicense,
  checkWebOutputs,
} from './paths.js';
import { terrainSnapshot } from './terrain.js';

const source = (name) => readFileSync(resolve(root, 'src/renderer', name), 'utf8');
function template(name, values) {
  return source(name)
    .replace(/<!-- (@@\w+@@) -->/g, '$1')
    .replace(/@@(\w+)@@/g, (_, key) => {
      if (!Object.hasOwn(values, key)) throw Error('模板字段无效 ' + key);
      return values[key];
    });
}

const itemFiles = new Set(
  itemTables
    .filter((path) => path !== 'version')
    .map((path) => path.split('/').at(-1).toLowerCase() + '.json'),
);

// Distribution includes the importer, never its input tables or generated database.
// Check both the dependency graph (including accidental JSON imports) and output text.
export function checkItemExclusion(name, content, metafile) {
  if (
    metafile &&
    Object.keys(metafile.inputs).some((path) => {
      const file = path.split(/[\\/]/).at(-1).toLowerCase();
      return (
        itemFiles.has(file) || /^(?:items(?:-\d+-\d+)?|莫建-物品库-\d+)(?:-v\d+)?\.json$/.test(file)
      );
    })
  )
    throw Error('分发入口引用了本地物品数据 ' + name);
  if (/\bentityId["']?\s*:\s*\d/.test(content) || /\.(sqlite|db)$/i.test(name))
    throw Error('分发文件含物品数据库 ' + name);
}

async function compile(entry, platform) {
  const result = await build({
    entryPoints: [resolve(root, 'src', entry)],
    bundle: true,
    loader: { '.ps1': 'text', '.zsh': 'text' },
    write: false,
    metafile: true,
    platform,
    charset: 'utf8',
    target: platform === 'node' ? 'node18' : 'es2022',
    format: platform === 'node' ? 'cjs' : 'iife',
    legalComments: 'inline',
  });
  const text = result.outputFiles[0].text;
  checkItemExclusion(entry, text, result.metafile);
  return text;
}

function buildStamp() {
  const now = new Date();
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n) => String(n).padStart(2, '0'))
    .join('');
  // A source archive can be built without Git, even inside another checkout.
  const git = spawnSync('git', ['--git-dir=.git', 'rev-parse', '--verify', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  const head = git.status === 0 ? git.stdout.trim().slice(0, 10) : '';
  const revision = /^[a-f0-9]{10}$/.test(head) ? head : '未知版本';
  return {
    VERSION: welcome.version,
    BUILD_STAMP: date + ' - ' + revision,
    GIT_HEAD: revision,
  };
}

export async function renderWorkbench({ home = false } = {}) {
  const [script, style] = await Promise.all([
    compile(home ? 'renderer/site.js' : 'renderer/main.js', 'browser'),
    compile('renderer/editor.css', 'browser'),
  ]);
  const { shapes, sources, csvDigest, inlandDigest } = terrainSnapshot();
  const license = readFileSync(resolve(root, 'LICENSE'), 'utf8');
  const values = {
    ...buildStamp(),
    LICENSE_NOTICE: '<!--\n' + license + '\n-->',
    WELCOME_ART:
      'data:image/webp;base64,' +
      readFileSync(resolve(root, 'ver_img/Lets_plan_1p3_b.webp'), 'base64'),
    REPOSITORY_URL: welcome.links.repository,
    LICENSE_URL: welcome.links.license,
    FEEDBACK_URL: welcome.links.feedback,
    HOME_LINK: home
      ? '<a id="welcomeHome" href="../" target="_blank" rel="noopener noreferrer">宣传首页</a>'
      : '<button type="button" role="link">宣传首页</button>',
    CHANGELOG: source('welcome/changelog.html'),
    ITEM_ENDPOINTS: itemEndpoints.join(' '),
    TERRAIN_DIGEST: csvDigest,
    INLAND_DIGEST: inlandDigest,
    SCRIPT_HASH: createHash('sha256').update(script).digest('base64'),
    CODE: '<script>' + script + '</script>',
    DATA:
      '<script type="application/octet-stream" id="base">' +
      shapes.toString('base64') +
      '</script><script type="application/octet-stream" id="heightSources">' +
      Buffer.from(sources).toString('base64') +
      '</script>',
    STYLE: '<style>' + style + '</style>',
    FINDER: source('ui/finder.html'),
    HELP: source('help/dialog.html'),
    THEME: source('theme/dialog.html'),
    AGENT: source('agent/dialog.html'),
    ITEMS: source('items/dialog.html'),
    TABLETOP: source('items/tabletop.html'),
    MULTI: source('items/multi.html'),
    PANEL: source('preview/panel.html'),
    DOCK: source('dock.html'),
    PROJECTS: template('projects.html', {
      IMPORT_VERSION: welcome.importVersion,
      IMPORT_FEEDBACK_URL: welcome.links.importFeedback.replaceAll('&', '&amp;'),
    }),
    BUILDER: source('builder/dialog.html'),
    PETITMAKER: source('petitmaker/dialog.html'),
    LAYER_MENUS: source('layers/menus.html'),
    PART: source('parts/inspector.html'),
    HABITAT: source('parts/habitat.html'),
  };
  const html = template('index.html', values);
  checkItemExclusion('莫建.html', html);
  return { html, license, shapes };
}

export async function buildWorkbench({ bundle = false, publish = false, home = false } = {}) {
  const [{ html, license, shapes }, cli] = await Promise.all([
    renderWorkbench({ home: publish && home }),
    publish ? null : compile('cli/index.js', 'node'),
  ]);
  if (publish) {
    checkWebOutputs();
    mkdirSync(web, { recursive: true });
    writeFileSync(webLicense, license);
    writeFileSync(webPage, html);
    console.log('已生成 dist/web/index.html 和 dist/web/LICENSE' + (home ? '（配套首页）' : ''));
    return;
  }
  checkOutputs();
  mkdirSync(kit, { recursive: true });
  writeFileSync(page, html);
  writeFileSync(resolve(kit, 'island.cjs'), '#!/usr/bin/env node\n' + cli, { mode: 0o755 });
  writeFileSync(
    resolve(kit, 'README.md'),
    readFileSync(resolve(root, 'docs/agent.md'), 'utf8').replaceAll('../examples/agent/', ''),
  );
  for (const name of examples)
    writeFileSync(resolve(kit, name), readFileSync(resolve(root, 'examples/agent', name)));
  if (bundle) {
    const files = ['莫建.html', ...kitFiles.map((name) => '莫建Agent/' + name)];
    const entries = Object.fromEntries(
      files.map((name) => [name, readFileSync(resolve(dist, name))]),
    );
    entries.LICENSE = Buffer.from(license);
    entries['示例/林湾岛.mobuild'] = Buffer.from(writeProject(exampleProject(shapes)));
    const theme = readTheme(readFileSync(resolve(root, 'examples/暖沙主题.json'), 'utf8'));
    entries['示例/暖沙主题.json'] = Buffer.from(JSON.stringify(theme, null, 2) + '\n');
    for (const part of builtins(shapes).filter((p) => !p.habitat))
      entries['示例/' + part.name + '.mopart'] = Buffer.from(writePart(part));
    for (const [name, content] of Object.entries(entries))
      checkItemExclusion(name, content.toString('utf8'));
    writeFileSync(kitZip + '.tmp', zipSync(entries));
    renameSync(kitZip + '.tmp', kitZip);
  }
  console.log('已生成 dist/莫建.html 和 dist/莫建Agent/' + (bundle ? '，含工具包 ZIP' : ''));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildWorkbench({
    bundle: process.argv.includes('--bundle'),
    publish: process.argv.includes('--web'),
    home: process.argv.includes('--home'),
  });
}
