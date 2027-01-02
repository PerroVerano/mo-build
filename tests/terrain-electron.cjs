const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { mock } = require('node:test');
const { shell } = require('electron');
const { zipSync } = require('fflate');
const { links } = require('../src/main/welcome.cjs');
const offlineEditor = require('./offline-editor.cjs');

async function verifyImportFeedback(win, projectImage) {
  const { wc, run, action, click } = offlineEditor(win);
  const before = wc.getURL();
  const external = mock.method(shell, 'openExternal', async () => {});
  try {
    assert.ok(
      await run(`const guide=el('cacheGuide').getBoundingClientRect();
        const feedback=el('importFeedback').getBoundingClientRect();
        return feedback.width>0 && feedback.left>guide.right && feedback.top===guide.top &&
          feedback.right<el('createProject').getBoundingClientRect().left`),
      '导入器反馈紧跟在缓存提取说明右侧',
    );
    await projectImage('导入反馈入口', 'MOBUILD_FEEDBACK_IMAGES');
    await action("el('importFeedback').focus();el('importFeedback').click()");
    assert.ok(
      await run(`const d=el('importFeedbackDialog'), a=el('openImportIssue');
        return d.matches(':modal') && el('projectDialog').open &&
          document.activeElement===d.querySelector('button[data-dismiss]') &&
          a.target==='_blank' && a.relList.contains('noopener') && a.relList.contains('noreferrer')`),
    );
    const notice = await run("return el('importFeedbackNotice').innerText");
    assert.match(notice, /GitHub.*公开.*游戏缓存.*导入包.*UID/s);
    assert.match(notice, /初始星系.*只截取问题区域.*2D.*3D.*游戏实景/s);
    await projectImage('导入反馈须知', 'MOBUILD_FEEDBACK_IMAGES');
    await action("el('importFeedbackDialog').querySelector('button[data-dismiss]').click()");
    assert.ok(
      await run("return el('projectDialog').open && document.activeElement===el('importFeedback')"),
    );
    await click('importFeedback');
    await action("el('importFeedbackDialog').requestClose()");
    assert.equal(external.mock.calls.length, 0, '取消或按 Esc 不应打开任何外链');
    await click('importFeedback');
    await click('openImportIssue');
    await action("window.open(el('openImportIssue').href+'&extra=other','_blank')");
    assert.deepEqual(
      external.mock.calls.map((call) => call.arguments[0]),
      [links.importFeedback],
    );
    assert.equal(wc.getURL(), before);
    assert.ok(
      await run(`return el('projectDialog').open && !el('importFeedbackDialog').open &&
        el('importOption').checked && el('createProject').disabled`),
    );
  } finally {
    external.mock.restore();
  }
}

async function verifyCacheGuide(run, button, text) {
  const command = (name) =>
    readFileSync(join(__dirname, '../src/renderer/cache-commands', name), 'utf8')
      .trim()
      .replaceAll('\r\n', '\n');
  const displayed = () => run("document.getElementById('cacheCommand').value");
  await button('cacheGuide');
  assert.ok(
    await run(
      "document.getElementById('cacheGuideDialog').open && document.getElementById('cacheCommand').readOnly",
    ),
  );
  assert.equal(
    await displayed(),
    command(process.platform === 'darwin' ? 'playcover.zsh' : 'windows.ps1'),
  );
  await button('cacheWindows');
  assert.equal(await displayed(), command('windows.ps1'));
  assert.match(await text('cacheHow'), /PowerShell/);
  const copy = (denied) =>
    run(`(async()=>{
    let copied;
    const box=document.getElementById('cacheCommand');
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{
      if(${denied})throw Error('blocked');
      copied=value;
    }}});
    try {
      await document.getElementById('copyCacheCommand').onclick();
      return copied ?? box.value.slice(box.selectionStart,box.selectionEnd);
    } finally {delete navigator.clipboard;}
  })()`);
  assert.equal(await copy(false), command('windows.ps1'));
  assert.match(await text('cacheCopyStatus'), /已复制/);
  await button('cacheMac');
  assert.equal(await displayed(), command('playcover.zsh'));
  assert.match(await text('cacheHow'), /终端/);
  assert.doesNotMatch(await text('cacheCopyStatus'), /已复制/);
  assert.equal(await copy(true), command('playcover.zsh'));
  assert.match(await text('cacheCopyStatus'), /已选中/);
  await run("document.querySelector('#cacheGuideDialog [data-dismiss]').click()");
  assert.ok(
    await run(
      "document.getElementById('projectDialog').open && !document.getElementById('cacheGuideDialog').open",
    ),
  );
}

async function cacheSelection(run, kind, neighborhood = false, fixture) {
  const { residentialGameFiles, neighborhoodGameFiles } = await import('./fixtures/game.js');
  const data = fixture ?? (neighborhood ? neighborhoodGameFiles() : residentialGameFiles());
  const entries = ['zip', 'previous'].includes(kind) ? { '导入.zip': zipSync(data) } : data;
  const encoded = Object.entries(entries).map(([path, bytes]) => [
    path,
    Buffer.from(bytes).toString('base64'),
  ]);
  return run(`(async()=>{
    const transfer=new DataTransfer();
    for(const [path,bytes] of ${JSON.stringify(encoded)}){
      const f=new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],path.split('/').at(-1));
      if('${kind}'==='folder')Object.defineProperty(f,'webkitRelativePath',{value:'Documents/'+path});
      transfer.items.add(f);
    }
    if('${kind}'==='zip')await window.ondrop({dataTransfer:transfer,preventDefault(){}});
    else {
      const input=document.getElementById('${kind === 'folder' ? 'terrainFolder' : kind === 'previous' ? 'previousCache' : 'cacheFiles'}');
      input.files=transfer.files;
      await input.onchange();
    }
  })()`);
}

module.exports = async ({
  win,
  run,
  button,
  frame,
  text,
  count,
  base,
  taskState,
  fileInput,
  projectImage,
  selectTab,
  files,
  choose,
}) => {
  const { terrainFile } = await import('./fixtures/terrain.js');
  const sample = terrainFile();
  const previous = await base();
  const tabs = await count('.project-tab');
  const submit = async () => {
    await run("document.getElementById('projectForm').requestSubmit()");
    await frame();
  };
  const cancel = async () => {
    await run("document.querySelector('#projectDialog [data-dismiss]').click()");
    await frame();
  };
  const disabled = () => run("document.getElementById('createProject').disabled");
  await button('newProject');
  assert.deepEqual(
    await run(
      "Array.from(document.querySelectorAll('#projectForm input[type=radio]'), i=>i.value)",
    ),
    ['blank', 'random', 'import'],
  );
  assert.equal(await count('#projectForm #exampleFromNew'), 0);
  assert.ok(await run("document.getElementById('cacheGuide')?.hidden"));
  assert.ok(await run("document.getElementById('importFeedback').hidden"));
  await button('randomOption');
  assert.ok(await run("document.getElementById('importFeedback').hidden"));
  await button('importOption');
  assert.ok(await run("!document.getElementById('cacheGuide').hidden"));
  await verifyImportFeedback(win, projectImage);
  assert.equal(await disabled(), true);
  assert.deepEqual(
    await run("Array.from(document.querySelectorAll('#terrainActions button'),b=>b.id)"),
    ['readGame', 'pickCache', 'pickTerrain'],
  );
  await run("document.getElementById('readGame').onclick()");
  assert.equal(await disabled(), false);
  assert.match(await text('terrainStatus'), /1,?950/);
  const house = { id: 'house', x: 405.5, z: 218, w: 6, d: 5, turn: 1 };
  const included = () =>
    run("!!document.querySelector('#houseChoice:not([hidden]) #importHouses:checked')");
  assert.ok(await included(), '从游戏读取后应预览已识别的住宅');
  assert.match(await text('houseChoice'), /1 栋/);
  assert.doesNotMatch(await text('terrainDetails'), /Uid_|\.cache|\/Users\//);
  const gamePreview = await text('terrainStatus');
  await cacheSelection(run, 'files');
  assert.equal(await text('terrainStatus'), gamePreview);
  assert.ok(await included());
  await button('importHouses');
  assert.equal(await included(), false);
  assert.equal(await disabled(), false);
  await cacheSelection(run, 'zip');
  assert.ok(await included());
  await button('reviewHouses');
  assert.equal(await count('#houseList input:checked'), 1);
  assert.match(await text('houseList'), /朝西/);
  await run("document.querySelector('#houseList input').click()");
  await button('confirmHouses');
  assert.equal(await included(), false);
  await button('importHouses');
  assert.ok(await included());
  assert.equal(await text('terrainStatus'), gamePreview);
  assert.equal(await text('terrainFilename'), '导入.zip');
  await verifyCacheGuide(run, button, text);
  assert.equal(await text('terrainStatus'), gamePreview);
  assert.equal(await text('terrainFilename'), '导入.zip');
  assert.equal(await disabled(), false);
  await fileInput('cacheFiles', 'broken', '损坏.zip');
  assert.equal(await included(), false);
  assert.match(await text('terrainStatus'), /ZIP/);
  assert.equal(await disabled(), true);
  await submit();
  assert.equal(await count('.project-tab'), tabs);
  await fileInput('terrainFile', 'X,Z,高\n0,1,2', '坏表.csv');
  assert.match(await text('terrainStatus'), /表头|列/);
  assert.equal(await disabled(), true);
  await fileInput('terrainFile', sample, '海风.csv');
  assert.ok(await run("document.getElementById('houseChoice').hidden"));
  assert.ok(await run("document.getElementById('surveyChoice').hidden"));
  assert.equal(await disabled(), false);
  assert.match(await text('terrainStatus'), /1,?949/);
  assert.ok(await run("!document.getElementById('terrainPreview').hidden"));
  const dropNames = (names) =>
    run(`(async()=>{
    const data=new DataTransfer();
    for(const name of ${JSON.stringify(names)}) data.items.add(new File([''],name));
    await window.ondrop({dataTransfer:data,preventDefault(){}});
  })()`);
  await dropNames(['第一份.csv', '第二份.csv']);
  assert.equal(await disabled(), true);
  assert.match(await text('terrainStatus'), /一份/);
  await dropNames(['地形.bin']);
  assert.match(await text('terrainStatus'), /CSV/);
  await fileInput('terrainFile', sample, '海风.csv');
  assert.equal(await text('terrainMethod'), '按文件换算');
  await fileInput('terrainFile', '无效', '错误.csv');
  assert.equal(await disabled(), true);
  assert.ok(await run("document.getElementById('terrainPreview').hidden"));
  await run(`(async()=>{
    let finishFirst;
    const slow = new File([], '先选.csv');
    slow.text = () => new Promise(resolve => { finishFirst = resolve; });
    const drop = file => window.ondrop({dataTransfer:{files:[file]},preventDefault(){}});
    const first = drop(slow);
    await drop(new File(['错误格式'],'后选.csv'));
    finishFirst(${JSON.stringify(sample)});
    await first;
  })()`);
  assert.equal(await text('terrainFilename'), '后选.csv');
  assert.equal(await disabled(), true);
  assert.match(await text('terrainStatus'), /表头|列/);
  await cancel();
  assert.equal(await base(), previous);
  assert.equal(await count('.project-tab'), tabs);
  await button('newProject');
  await button('importOption');
  await run("document.getElementById('readGame').onclick()");
  win.setContentSize(800, 560);
  await frame();
  const fits = (id = 'projectDialog') =>
    run(
      `(()=>{const d=document.getElementById('${id}');return d.scrollWidth<=d.clientWidth && d.scrollHeight<=d.clientHeight+1})()`,
    );
  assert.ok(await fits());
  await button('importFeedback');
  assert.ok(await fits('importFeedbackDialog'), '最小窗口下反馈说明和操作按钮应完整显示');
  await run("document.getElementById('importFeedbackDialog').requestClose()");
  assert.ok(await included(), '关闭提醒后保留本次住宅预览');
  assert.equal(await disabled(), false);
  // Exercise the maximum form height even though this synthetic island has no V2 match.
  await run("document.getElementById('interiorChoice').hidden=false");
  assert.ok(await fits(), '最小窗口中应同时容纳住宅与内陆校准选项');
  await run("document.getElementById('interiorChoice').hidden=true");
  await button('reviewHouses');
  assert.ok(await fits('houseDialog'), '最小窗口中应完整显示住宅核对窗口');
  await button('confirmHouses');
  win.setContentSize(1360, 800);
  await submit();
  assert.equal((await taskState()).editableCount, 1412);
  assert.equal((await taskState()).referenceOn, true);
  assert.deepEqual((await taskState()).items, [house]);
  await choose('modes', 1);
  assert.deepEqual((await taskState()).items, [house]);
  await choose('modes', 0);
  await button('closeProject');
  await button('discardClose');
  assert.equal(await base(), previous);
  await cacheSelection(run, 'zip');
  await button('importHouses');
  await submit();
  assert.equal((await taskState()).items, undefined);
  await button('closeProject');
  await button('discardClose');
  assert.equal(await base(), previous);
  await require('./import-v3-electron.cjs')({
    win,
    run,
    button,
    frame,
    text,
    count,
    taskState,
    files,
    submit,
    cancel,
    projectImage,
    cacheSelection,
    fits,
    fileInput,
  });
  assert.equal(await base(), previous);
  assert.equal(await count('.project-tab'), tabs);
  await run(`(async()=>{
    const data=new DataTransfer();
    data.items.add(new File([${JSON.stringify(sample)}],'测试.csv'));
    await window.ondrop({dataTransfer:data,preventDefault(){}});
    document.getElementById('projectName').value='海风';
  })()`);
  assert.equal(await count('.project-tab'), tabs);
  assert.equal(await disabled(), false);
  await submit();
  assert.equal(await count('.project-tab'), tabs + 1);
  assert.equal(await text('dims'), '49 × 38 格');
  assert.equal(await text('state'), '未保存');
  const imported = await taskState();
  assert.equal(imported.items, undefined);
  assert.equal(imported.editableCount, 1412);
  assert.ok(imported.referenceOn);
  assert.deepEqual(imported.referencePaving, [[401, 237, 1, 1, '暖黄石砖路']]);
  assert.equal(await run("document.getElementById('save').onclick()"), true);
  const saved = readFileSync(files.get('海风.mobuild'), 'utf8');
  assert.doesNotMatch(saved, /测试\.csv|nav_estimate/);
  await choose('modes', 1);
  assert.ok(
    await run(
      "document.body.classList.contains('in3d') && document.getElementById('base3').checked",
    ),
  );
  await selectTab(0);
  assert.equal(await base(), previous);
  await selectTab(tabs);
  assert.deepEqual(await taskState(), imported);
  await choose('modes', 0);
  await button('closeProject');
  await fileInput('planFile', saved, '海风.mobuild');
  assert.deepEqual(await taskState(), imported);
  await button('closeProject');
  await button('discardClose');
  assert.equal(await base(), previous);
  assert.equal(await count('.project-tab'), tabs);
  await button('newProject');
  await projectImage('新建', 'MOBUILD_IMPORT_IMAGES');
  await button('importOption');
  assert.equal(await disabled(), true);
  const calibrated = readFileSync(join(__dirname, '../data/岛屿层高-V2.csv'), 'utf8');
  const newer = calibrated.replace('491,296,nav,,,,,,,-0.3,0,', '491,296,nav,,,,,,,-0.6,-1,');
  await fileInput('terrainFile', newer, '岛屿快照.csv');
  assert.equal(await run("!document.getElementById('interiorChoice').hidden"), true);
  assert.equal(await run("document.getElementById('applyInterior').checked"), false);
  const independent = await text('terrainStatus');
  await button('applyInterior');
  assert.match(await text('terrainStatus'), /272/);
  await button('applyInterior');
  assert.equal(await text('terrainStatus'), independent);
  await button('applyInterior');
  await projectImage('内陆校准', 'MOBUILD_IMPORT_IMAGES');
  win.setContentSize(800, 560);
  await frame();
  assert.ok(await fits());
  win.setContentSize(1360, 800);
  await frame();
  await fileInput('terrainFile', calibrated, '我的岛屿.csv');
  assert.equal(
    await run(
      "document.getElementById('interiorChoice').hidden && !document.getElementById('applyInterior').checked",
    ),
    true,
  );
  assert.equal(await text('terrainMethod'), '匹配 V2 校准数据');
  assert.match(await text('terrainStatus'), /272/);
  assert.match(await text('terrainStatus'), /5,?070/);
  await projectImage('导入地形', 'MOBUILD_IMPORT_IMAGES');
  assert.match(await text('surveySummary'), /桥坡模型 4/);
  await button('reviewLayout');
  const modelValues = () =>
    run("Array.from(document.querySelectorAll('#surveyList .crossing-style'),s=>s.value)");
  assert.deepEqual(await modelValues(), ['wood', 'wood', 'wood']);
  const chooseModel = async (index, value, control = 'crossing-style') => {
    await run(`(()=>{const s=document.querySelectorAll('#surveyList .${control}')[${index}];
      s.value='${value}';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await frame();
  };
  await chooseModel(0, 'stone2');
  await chooseModel(0, 'game:9:140013', 'crossing-id');
  assert.deepEqual(await modelValues(), ['stone2', 'wood', 'wood']);
  assert.match(await text('surveyList'), /复古街区拱桥 · 负荷 100/);
  await chooseModel(0, 'wood2');
  assert.match(await text('surveyList'), /复古街区拱桥 · 负荷 100/);
  await chooseModel(0, '', 'crossing-id');
  await chooseModel(0, 'stone2');
  await chooseModel(1, 'mark');
  assert.deepEqual(await modelValues(), ['stone2', 'mark', 'wood']);
  await run("document.querySelector('#surveyList .survey-point').click()");
  await frame();
  await projectImage('核对桥坡', 'MOBUILD_STYLE_IMAGES');
  await run("document.querySelector('#surveyDialog [data-group=ramp]').click()");
  await frame();
  assert.match(await text('surveyList'), /广场和友邻中心外沿搭半格/);
  await chooseModel(0, 'log');
  assert.deepEqual(await modelValues(), ['log']);
  await button('confirmLayout');
  assert.match(await text('surveySummary'), /桥坡模型 3/);
  await button('reviewLayout');
  assert.deepEqual(await modelValues(), ['stone2', 'mark', 'wood']);
  await chooseModel(2, '');
  await run("document.querySelector('#surveyDialog [data-dismiss]').click()");
  await frame();
  assert.match(await text('surveySummary'), /桥坡模型 3/);
  await button('cacheGuide');
  await projectImage('提取缓存', 'MOBUILD_IMPORT_IMAGES');
  win.setContentSize(800, 560);
  await frame();
  assert.ok(
    await run(
      "(()=>{const d=document.getElementById('cacheGuideDialog');return d.scrollWidth<=d.clientWidth && d.scrollHeight<=d.clientHeight+1})()",
    ),
  );
  await run("document.querySelector('#cacheGuideDialog [data-dismiss]').click()");
  await frame();
  assert.ok(await fits());
  win.setContentSize(1360, 800);
  await submit();
  const crossings = (await taskState()).structures;
  assert.deepEqual(
    crossings.map((s) => s.style),
    ['stone', 'wood', 'log'],
  );
  assert.deepEqual(
    crossings.map((s) => [s.x, s.z, s.w, s.d]),
    [
      [450, 229.5, 2, 4],
      [449, 216, 1, 6],
      [425, 203, 1, 3],
    ],
  );
  assert.deepEqual(
    crossings
      .filter((s) => s.kind === 'bridge')
      .map((s) => [s.x + (s.d - 1) / 2, s.z + (s.w - 1) / 2]),
    [
      [451.5, 230],
      [451.5, 216],
    ],
  );
  const locate = async (x, z) => {
    await choose('layers', 0);
    await run(`(()=>{ const el=id=>document.getElementById(id);
      el('coords').click();el('jumpX').value=${x};el('jumpZ').value=${z};el('jumpForm').requestSubmit();
    })()`);
    await frame();
  };
  const center = async (flat = false) => {
    const [x, y] =
      await run(`(()=>{const r=document.getElementById('${flat ? 'stage' : 'scene'}').getBoundingClientRect();
      return [Math.round(r.left+r.width/2+${flat ? 15 : 0}),Math.round(r.top+r.height/2+${flat ? 11 : 0})]})()`);
    for (const type of ['mouseDown', 'mouseUp'])
      win.webContents.sendInputEvent({
        type,
        x,
        y,
        button: flat ? 'right' : 'left',
        clickCount: 1,
      });
    await frame();
  };
  const show = async (name, slope = false) => {
    await choose('modes', 1);
    await button('home3');
    await button('area3');
    const loads = await run("!document.getElementById('loadDetails').hidden");
    const grid = await run("document.getElementById('grid').checked");
    if (loads) await button('toggleLoads');
    if (grid) await button('grid');
    await button('in3');
    await button('in3');
    if (slope) {
      await run(
        `(()=>{for(let i=0;i<6;i++)document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));})()`,
      );
      await button('in3');
    }
    await projectImage(name, 'MOBUILD_STYLE_IMAGES');
    if (grid) await button('grid');
    if (loads) await button('toggleLoads');
    await button('flat3');
    await center();
  };
  await locate(425, 204);
  await show('广场半格搭接', true);
  assert.match(await text('info3'), /简木斜坡/);
  await choose('modes', 0);
  await locate(452, 230);
  await show('导入桥梁');
  assert.match(await text('info3'), /石拱桥.*长 4 格/);
  await button('base3');
  await center();
  assert.match(await text('info3'), /支撑待修复/);
  await button('base3');
  await center();
  assert.match(await text('info3'), /石拱桥.*长 4 格/);
  await choose('modes', 0);
  await locate(459, 230);
  const beforeConversion = await base();
  await center(true);
  await button('convertbridge');
  assert.match(await text('structureGuide'), /确认后替换/);
  assert.equal(await text('itemMessage'), '');
  await button('cancelItem');
  assert.equal(await base(), beforeConversion);
  await center(true);
  await button('convertbridge');
  await button('placeItem');
  assert.equal((await taskState()).structures.length, 4);
  await button('undo');
  assert.equal(await base(), beforeConversion);
  await button('closeProject');
  await button('discardClose');
  await button('newProject');
  await button('importOption');
  const { bridgeSurveyFile } = await import('./fixtures/terrain.js');
  await fileInput('terrainFile', bridgeSurveyFile(), '四桥模拟.csv');
  assert.match(await text('surveySummary'), /桥坡模型 4/);
  await button('reviewLayout');
  const suggested = ['teak2', 'wood', 'wood', 'wood'];
  assert.deepEqual(await modelValues(), suggested);
  assert.match(await text('surveyList'), /中段抬高约半格.*宽 2 格示意.*型号待核/);
  assert.equal(
    await run(
      "Array.from(document.querySelectorAll('#surveyList .survey-point small')).filter(el=>el.textContent.includes('总长 6 格 · 净跨 5 格')).length",
    ),
    4,
  );
  assert.doesNotMatch(await text('surveyList'), /内侧等高段/);
  await button('surveyNone');
  assert.deepEqual(await modelValues(), ['', '', '', '']);
  await button('surveyChoose');
  assert.deepEqual(await modelValues(), suggested);
  for (const i of [1, 2, 3]) await chooseModel(i, 'log');
  await chooseModel(2, '');
  assert.deepEqual(await modelValues(), ['teak2', 'log', '', 'log']);
  await chooseModel(2, 'log');
  await run("document.querySelector('#surveyList .survey-point').click()");
  await frame();
  await projectImage('核对抬高桥面', 'MOBUILD_STYLE_IMAGES');
  await button('confirmLayout');
  await button('reviewLayout');
  assert.deepEqual(await modelValues(), ['teak2', 'log', 'log', 'log']);
  await chooseModel(0, 'mark');
  await run("document.querySelector('#surveyDialog [data-dismiss]').click()");
  await frame();
  await button('reviewLayout');
  assert.deepEqual(await modelValues(), ['teak2', 'log', 'log', 'log']);
  await run("document.querySelector('#surveyDialog [data-dismiss]').click()");
  await frame();
  await fileInput('terrainFile', terrainFile({ ramp: true, missing: 1 }), '坡道缺测.csv');
  assert.match(await text('surveySummary'), /坡道待核 1/);
  await button('reviewLayout');
  assert.deepEqual(await modelValues(), ['']);
  assert.equal(await run("document.getElementById('surveyChoose').disabled"), true);
  assert.match(await text('surveyList'), /下段缺测.*手动核对/);
  await projectImage('坡道缺测', 'MOBUILD_STYLE_IMAGES');
  await chooseModel(0, 'fluorite2');
  await button('confirmLayout');
  assert.match(await text('surveySummary'), /桥坡模型 1/);
  await button('reviewLayout');
  assert.deepEqual(await modelValues(), ['fluorite2']);
  await run("document.querySelector('#surveyDialog [data-dismiss]').click()");
  await frame();
  await fileInput('terrainFile', terrainFile({ ramp: true, lanes: 2 }), '并排坡道.csv');
  assert.match(await text('surveySummary'), /坡道待核 2/);
  await button('reviewLayout');
  assert.deepEqual(await modelValues(), ['', '']);
  assert.match(await text('surveyList'), /并排/);
  assert.equal(await run("document.getElementById('surveyChoose').disabled"), true);
  await chooseModel(1, 'fluorite2');
  assert.match(await text('surveyList'), /已由相邻宽坡覆盖/);
  assert.equal(await count('#surveyList select.crossing-style:disabled'), 1);
  await button('confirmLayout');
  assert.doesNotMatch(await text('surveySummary'), /坡道待核/);
  assert.match(await text('surveySummary'), /桥坡模型 1/);
  await button('reviewLayout');
  await chooseModel(1, 'log');
  await chooseModel(0, 'log');
  assert.deepEqual(await modelValues(), ['log', 'log']);
  await run("document.querySelector('#surveyDialog [data-dismiss]').click()");
  await frame();
  await fileInput('terrainFile', terrainFile({ ramp: true }), '坡道模拟.csv');
  await button('reviewLayout');
  assert.match(await text('surveyList'), /向东上坡.*第 3 层.*第 4 层/);
  assert.deepEqual(await modelValues(), ['wood']);
  await chooseModel(0, 'stone2');
  await chooseModel(0, 'grass2');
  await button('confirmLayout');
  await submit();
  assert.deepEqual((await taskState()).structures, [
    { kind: 'ramp', style: 'grass', w: 2, d: 3, turn: 1, x: 406, z: 212.5 },
  ]);
  await locate(407, 213);
  await show('导入坡道', true);
  assert.match(await text('info3'), /自然草坡.*东.*第 4 层/);
  await choose('modes', 0);
  await button('closeProject');
  await button('discardClose');
  await button('newProject');
  await button('importOption');
  await cacheSelection(run, 'zip', true);
  await run("document.getElementById('projectName').value='新街区'");
  await projectImage('住宅导入', 'MOBUILD_HOUSE_IMAGES');
  await button('reviewHouses');
  assert.equal(await count('#houseList input:checked'), 4);
  await projectImage('核对住宅', 'MOBUILD_HOUSE_IMAGES');
  const uncheckFirst = () => run("document.querySelector('#houseList input').click()");
  await uncheckFirst();
  await run("document.querySelector('#houseDialog [data-dismiss]').click()");
  await button('reviewHouses');
  assert.equal(await count('#houseList input:checked'), 4, '取消核对应丢弃临时选择');
  await uncheckFirst();
  assert.match(await text('houseTotal'), /3 \/ 4/);
  await button('confirmHouses');
  assert.match(await text('houseCount'), /3 \/ 4/);
  await submit();
  const selected = (await taskState()).items;
  assert.deepEqual(selected, [
    { ...house, x: 423, z: 234, turn: 0 },
    { ...house, x: 404.5, z: 220.5, turn: 1 },
    { ...house, x: 439, z: 219, turn: 3 },
  ]);
  assert.equal(await run("document.getElementById('save').onclick()"), true);
  const neighborhood = readFileSync(files.get('新街区.mobuild'), 'utf8');
  await button('closeProject');
  await fileInput('planFile', neighborhood, '新街区.mobuild');
  assert.deepEqual((await taskState()).items, selected);
  await button('closeProject');
  await button('discardClose');
  assert.equal(await base(), previous);
  assert.equal(await count('.project-tab'), tabs);
  return saved;
};

module.exports.offline = async (win) => {
  const run = (code) => win.webContents.executeJavaScript(code);
  assert.equal(await run('typeof window.moDesktop'), 'undefined');
  await cacheSelection(run, 'zip');
  const valid = () =>
    run(
      "document.getElementById('projectDialog').open && !document.getElementById('createProject').disabled",
    );
  assert.ok(await valid());
  assert.match(await run("document.getElementById('terrainStatus').textContent"), /1,?950/);
  await run("document.getElementById('cacheGuide').click()");
  assert.ok(
    await run(
      "document.getElementById('cacheGuideDialog').open && document.getElementById('cacheCommand').value.includes('SceneUgcCache')",
    ),
  );
  await run("document.querySelector('#cacheGuideDialog [data-dismiss]').click()");
  const opened = [];
  win.webContents.setWindowOpenHandler(({ url }) => {
    opened.push(url);
    return { action: 'deny' };
  });
  const { click, action, run: view } = offlineEditor(win);
  const size = win.getContentSize();
  win.setContentSize(320, 480);
  await action("el('projectName').value='仅留在本机';el('importFeedback').click()");
  assert.ok(
    await view(`const d=el('importFeedbackDialog'), notice=el('importFeedbackNotice');
      return d.matches(':modal') && d.scrollHeight<=d.clientHeight+1 &&
        notice.scrollHeight>notice.clientHeight && notice.scrollTop===0 &&
        ['projectDialog','readGame','pickCache','pickTerrain','importFeedback','openImportIssue']
          .every(id=>el(id).clientWidth>0 && el(id).scrollWidth<=el(id).clientWidth+1)`),
    '窄屏下须知从顶部开始，正文独立滚动，导入按钮和提交链接不截断',
  );
  await action(`el('importFeedbackNotice').scrollTop=200;
    el('importFeedbackDialog').requestClose();el('importFeedback').click()`);
  assert.equal(await view("return el('importFeedbackNotice').scrollTop"), 0);
  assert.deepEqual(opened, []);
  await click('openImportIssue');
  win.setContentSize(...size);
  assert.deepEqual(
    opened,
    [links.importFeedback],
    '离线页只在新标签打开固定模板，不附带项目或文件信息',
  );
  assert.ok(await valid());
  assert.equal(await run("document.getElementById('projectName').value"), '仅留在本机');
  assert.ok(await run("document.getElementById('terrainFolder').webkitdirectory"));
  const { plantedGameFiles } = await import('./fixtures/game.js');
  await cacheSelection(run, 'zip', false, plantedGameFiles());
  await run("document.getElementById('reviewLayout').click()");
  assert.equal(await run("document.querySelectorAll('#surveyList select').length"), 2);
  await run("document.querySelector('#surveyDialog [data-dismiss]').click()");
  await cacheSelection(run, 'folder');
  assert.ok(await valid());
  assert.match(await run("document.getElementById('terrainStatus').textContent"), /1,?950/);
  await run("document.getElementById('projectForm').requestSubmit()");
  assert.equal(await run('window.MoBuild.task().state.editableCount'), 1412);
  assert.deepEqual(await run('window.MoBuild.task().state.items'), [
    { id: 'house', x: 405.5, z: 218, w: 6, d: 5, turn: 1 },
  ]);
};
