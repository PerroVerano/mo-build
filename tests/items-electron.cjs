const assert = require('node:assert/strict');

module.exports = async function itemTests({ run, frame, click, taskState, base, win }) {
  const original = await base();
  const fire = async (id) => {
    await run("document.getElementById('" + id + "').click()");
    await frame();
  };
  const set = async (id, value) => {
    await run(`(()=>{const e=document.getElementById('${id}'); e.value=${JSON.stringify(value)};
    e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);
    await frame();
  };
  const find = (s) => set('dbSearch', s);
  const text = (id) => run("document.getElementById('" + id + "').textContent");
  const ready = () => run("!document.getElementById('dbPlace').disabled");
  const widthOK = () =>
    run(`['itemBrowser','dbList','dbDetail','objects'].every(id=>{
    const e=document.getElementById(id);return e.scrollWidth<=e.clientWidth+1;
  })`);
  assert.equal(await run("!!document.getElementById('openItems')"), true, '物品面板应有数据库入口');
  await fire('openItems');
  assert.equal(await run('document.activeElement.id'), 'dbSearch');
  assert.ok(await widthOK());
  win.setContentSize(800, 560);
  await frame();
  assert.ok(await widthOK(), '最小桌面窗口应能完整显示物品和操作');
  assert.ok(
    await run("document.getElementById('dbPlace').getBoundingClientRect().bottom<=innerHeight"),
  );
  win.setContentSize(1360, 800);
  await frame();
  assert.ok(await run("document.getElementById('dbList').children.length<=40"));
  await fire('dbNext');
  assert.ok(await run("!document.getElementById('dbPrevious').disabled"));
  await fire('dbPrevious');
  await find('云果 4 x 5');
  assert.equal(await run("document.getElementById('dbList').children.length"), 2);
  await find('80022');
  assert.equal(await text('dbName'), '竹果丰年小屋');
  assert.equal(await text('dbLoad'), '负荷 600');
  assert.match(await text('dbDetail'), /云果/);
  assert.match(await text('dbSize'), /4 × 5/);
  await fire('dbRotate');
  assert.match(await text('dbSize'), /5 × 4/);
  await fire('dbReset');
  await set('dbFilter', 'mismatch');
  assert.equal(await run("document.getElementById('dbList').children.length"), 5);
  await find('1592');
  assert.match(await text('dbDetail'), /3×4/);
  assert.match(await text('dbSize'), /2 × 3/);
  await fire('dbReset');
  await find('映央小圆桌');
  await fire('dbSurface');
  assert.match(await text('dbLegend'), /排除 12/);
  assert.equal(await run("document.querySelectorAll('#dbDiagram .excluded').length"), 12);
  await find('80073');
  await fire('dbSecondSurface');
  assert.match(await text('dbLegend'), /2 × 2 小格/);
  await find('复古街区拱桥');
  assert.equal(await ready(), true);
  assert.match(await text('dbDetail'), /跨度/);
  await fire('dbPlace');
  assert.equal(await text('itemLabel'), '复古街区拱桥');
  assert.match(await text('itemLoad'), /100/);
  await set('structureModel', '');
  assert.equal(await text('itemLabel'), '木桥');
  assert.match(await text('itemLoad'), /未计/);
  await set('structureModel', 'game:9:140013');
  assert.equal(await text('itemLabel'), '复古街区拱桥');
  await fire('cancelItem');
  assert.equal(await base(), original);
  await fire('openItems');
  await find('不存在的物品');
  assert.equal(await ready(), false);
  assert.equal(await run("document.getElementById('dbDetail').hidden"), true);
  await fire('dbReset');
  await set('dbGroup', '友邻住房');
  assert.equal(await run("document.getElementById('dbList').children.length"), 24);
  await fire('dbReset');
  await find('施工围栏');
  assert.ok(await ready());
  await fire('dbRotate');
  await fire('dbPlace');
  assert.equal(await run("document.getElementById('itemBrowser').open"), false);
  assert.match(await text('itemSize'), /0.5 × 1 格/);
  await click(510, 280);
  const placed = (await taskState()).items[0];
  assert.deepEqual([placed.id, placed.w, placed.d, placed.turn], ['game:9:2353', 1, 0.5, 1]);
  assert.equal(await text('dbShortcuts'), '施工围栏');
  await click(510, 280);
  await fire('replaceItem');
  await find('田园木隔板');
  assert.match(await text('dbPlace'), /替换/);
  await fire('dbPlace');
  assert.equal((await taskState()).items[0].id, placed.id);
  await fire('placeItem');
  assert.deepEqual((await taskState()).items[0], { ...placed, id: 'game:9:1767' });
  win.webContents.send('workbench:command', 'undo');
  await frame();
  assert.deepEqual((await taskState()).items, [placed]);
  win.webContents.send('workbench:command', 'undo');
  await frame();
  assert.equal(await base(), original);
  assert.ok(await run("document.getElementById('dbRecent').hidden"));
};

module.exports.three = async ({ run, click, center, taskState, undo }) => {
  await run(`(()=>{
    const $=id=>document.getElementById(id);
    $('openItems').click();
    $('dbSearch').value='田园木隔板';
    $('dbSearch').dispatchEvent(new Event('input'));
    $('dbPlace').click();
  })()`);
  await click(center[0] + 5, center[1] - 5);
  assert.deepEqual((await taskState()).items, [
    { id: 'game:9:1767', x: 390, z: 248.5, w: 1, d: 0.5, turn: 0 },
  ]);
  await undo();
};

module.exports.images = async ({ run, choose, projectImage }) => {
  if (process.env.MOBUILD_ITEM_IMAGES !== '1') return;
  await choose('modes', 0);
  await choose('layers', 0);
  await run(
    "document.getElementById('openItems').click();document.getElementById('dbReset').click()",
  );
  await run(`(()=>{
    const search = document.getElementById('dbSearch');
    search.value='80022';
    search.dispatchEvent(new Event('input'));
  })()`);
  assert.equal(await run("document.getElementById('dbName').textContent"), '竹果丰年小屋');
  await projectImage('物品数据库', 'MOBUILD_ITEM_IMAGES');
  await run(`(()=>{
    const $=id=>document.getElementById(id);
    $('dbSearch').value='映央小圆桌';
    $('dbSearch').dispatchEvent(new Event('input'));
    $('dbSurface').click();
  })()`);
  await projectImage('物品附属平面', 'MOBUILD_ITEM_IMAGES');
  await run("document.getElementById('closeItems').click()");
};

const live = process.env.MOBUILD_LIVE_ITEMS === '1';
const waitFor = async (run, expr) => {
  const success = await run(`(async()=>{
    for(let i=0;i<250;i++) {
      if (${expr}) return true;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    return false;
  })()`);
  assert.ok(
    success,
    expr + ' · ' + (await run("document.getElementById('dbSetupStatus').textContent")),
  );
};
async function generate(run) {
  const { itemResponses } = await import('./fixtures/items.js');
  if (!live) {
    const data = JSON.stringify(itemResponses());
    await run(`(()=>{
      const replies=${data};
      window.fetch = async url => Response.json(replies[new URL(url).pathname.split('/').pop()]);
    })()`);
  }
  await run("document.getElementById('dbGenerate').onclick()");
  await run('window.fetch=window.originalItemFetch;true');
  assert.ok(
    await run('window.MoBuild.items().ready'),
    await run("document.getElementById('dbSetupStatus').textContent"),
  );
}

module.exports.setup = async ({ run, frame, base, win }) => {
  const state = await base();
  assert.equal(await run('window.MoBuild.items().ready'), false);
  await run("window.originalItemFetch=window.fetch;document.getElementById('openItems').click()");
  await waitFor(run, "document.getElementById('dbSetup').open");
  assert.equal(await run('document.activeElement.id'), 'dbGenerate');
  win.setContentSize(800, 560);
  await frame();
  assert.equal(
    await run(`(()=>{
    const d=document.getElementById('dbSetup');
    return d.scrollWidth<=d.clientWidth && d.scrollHeight<=d.clientHeight;
  })()`),
    true,
  );
  win.setContentSize(1360, 800);
  await run(`window.fetch=async()=>new Response('busy',{status:503});
    document.getElementById('dbGenerate').onclick()`);
  assert.match(await run("document.getElementById('dbSetupStatus').textContent"), /503/);
  assert.equal(await run('window.MoBuild.items().ready'), false);
  assert.equal(await run('window.moDesktop.items.read()'), null);
  await run(`window.fetch=(_,opts)=>new Promise((_,reject)=>opts.signal.onabort=()=>reject(opts.signal.reason));
    document.getElementById('dbGenerate').click();
    document.getElementById('dbCancel').click();`);
  await waitFor(run, "!document.getElementById('dbGenerate').hidden");
  assert.equal(await run('window.moDesktop.items.read()'), null);
  await run('window.fetch=window.originalItemFetch;true');
  await generate(run);
  await waitFor(run, "document.getElementById('itemBrowser').open");
  const n = await run('window.MoBuild.items().items.length');
  assert.ok(n >= 1016);
  assert.equal(await run('window.moDesktop.items.read().then(d=>d.records.length)'), n);
  await run("document.getElementById('dbManage').click()");
  await waitFor(run, "document.getElementById('dbSetup').open");
  await run(`window.fetch=async()=>new Response('bad',{status:502});
    document.getElementById('dbGenerate').onclick()`);
  assert.match(await run("document.getElementById('dbSetupStatus').textContent"), /已保留/);
  assert.equal(await run('window.MoBuild.items().items.length'), n);
  await run(`window.fetch=window.originalItemFetch;
    document.getElementById('dbSetupClose').click();
    document.getElementById('closeItems').click();`);
  await frame();
  assert.equal(await base(), state);
  console.log('物品库生成、取消、重试、缓存与更新失败保留通过', live ? '在线' : '模拟', n);
};

module.exports.restored = async (win) => {
  const run = (src) => win.webContents.executeJavaScript(src, true);
  await waitFor(run, 'window.MoBuild.items().ready');
  assert.equal(await run("window.MoBuild.items('1516').items[0].name"), '映央小圆桌');
};

module.exports.setupImage = async (win, projectImage) => {
  if (process.env.MOBUILD_ITEM_IMAGES !== '1') return;
  const run = (src) => win.webContents.executeJavaScript(src, true);
  await run(
    "document.querySelector('#layers button').click();document.getElementById('openItems').click()",
  );
  await waitFor(run, "document.getElementById('dbSetup').open");
  await projectImage('生成物品库', 'MOBUILD_ITEM_IMAGES', win);
  await run("document.getElementById('dbSetupClose').click()");
  await waitFor(run, "!document.getElementById('dbSetup').open");
};

module.exports.offline = async (win) => {
  const run = (src) => win.webContents.executeJavaScript(src, true);
  assert.equal(await run('window.MoBuild.items().ready'), false);
  const { readMap, createProject, writeProject } = await import('../src/core/project.js');
  const { readFileSync } = require('node:fs');
  const { join } = require('node:path');
  const html = join(__dirname, '../dist/莫建.html');
  const project = createProject(readMap(readFileSync(html, 'utf8')));
  project.boards[0].plan.items.push({ id: 'game:9:2353', x: 380, z: 250, w: 1, d: 0.5, turn: 0 });
  const drop = async () => {
    await run(`(()=>{
      const files=new DataTransfer();
      files.items.add(new File([${JSON.stringify(writeProject(project))}],'含家具.mobuild'));
      window.itemFile=window.ondrop({dataTransfer:files,preventDefault(){}});
    })()`);
    await waitFor(run, "document.getElementById('dbSetup').open");
  };
  const base = await run('window.MoBuild.task().reply.base');
  await drop();
  assert.ok(
    await run("document.getElementById('dbChooseBackup').offsetWidth"),
    '缺库时可原地选备份',
  );
  await run("document.getElementById('dbSetupClose').click();window.itemFile");
  assert.equal(await run('window.MoBuild.task().reply.base'), base);
  await drop();
  await run('window.originalItemFetch=window.fetch;true');
  await generate(run);
  await run('window.itemFile');
  assert.equal(await run('window.MoBuild.task().state.items[0].id'), 'game:9:2353');
  console.log(
    '单文件页面从空库继续打开项目通过',
    live ? '在线' : '模拟',
    await run('window.MoBuild.items().items.length'),
  );
};

module.exports.backup = async (desktop, web, files) => {
  const native = (code) => desktop.webContents.executeJavaScript(code, true);
  const run = (code) => web.webContents.executeJavaScript(code, true);
  const manage = async (send) => {
    await send(
      "document.querySelector('#layers button').click();document.getElementById('openItems').click();document.getElementById('dbManage').click()",
    );
    await waitFor(send, "document.getElementById('dbSetup').open");
  };
  await manage(native);
  assert.ok(
    await native("document.getElementById('dbChooseBackup').hidden"),
    '日常管理不重复显示导入入口',
  );
  await native("document.getElementById('dbExport').onclick()");
  const backup = require('node:fs').readFileSync(files.get('莫建-物品库-1911420-v2.json'), 'utf8');
  const count = JSON.parse(backup).records.length;
  assert.ok(count >= 1016);
  assert.equal(
    await native("window.moDesktop.items.write('bad').then(()=>false,e=>!e.message.includes('/'))"),
    true,
  );
  assert.equal(await native('window.moDesktop.items.read().then(d=>d.records.length)'), count);
  const restore = (text) =>
    run(`(()=>{
    const e=document.getElementById('dbFile'), transfer=new DataTransfer();
    transfer.items.add(new File([${JSON.stringify(text)}],'本地备份.json'));
    e.files=transfer.files;
    return e.onchange();
  })()`);
  await restore('bad');
  assert.match(await run("document.getElementById('dbSetupStatus').textContent"), /已保留/);
  assert.ok(await run("document.getElementById('dbChooseBackup').offsetWidth"));
  await run("document.getElementById('dbSetupClose').click()");
  await waitFor(run, "!document.getElementById('dbSetup').open");
  await restore(backup);
  assert.equal(await run("document.getElementById('dbSetup').open"), false);
  assert.equal(await run('window.MoBuild.items().items.length'), count);
  assert.equal(
    await run(`(()=>{
    const options=[...document.getElementById('dbGroup').options];
    return options.length===new Set(options.map(o=>o.value)).size;
  })()`),
    true,
  );
  console.log('桌面与单文件 HTML 离线重开、跨端备份导入通过');
};
