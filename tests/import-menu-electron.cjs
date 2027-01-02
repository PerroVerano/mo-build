const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

module.exports = async function checkImportMenu({ target, desktop, projectImage, editor }) {
  const { run, action, click, key, base, frame, wc, load } = editor;
  const before = await base(),
    size = target.getContentSize();
  const focus = () => run('return document.activeElement.id');
  const menu = () => run("return el('importMenu').matches(':popover-open')");
  assert.ok(await run("return el('importButton')?.nextElementSibling===el('exportButton')"));
  await click('importButton');
  assert.deepEqual(
    await run(
      `return [...el('importMenu').querySelectorAll('button')].filter(b=>b.offsetWidth).map(b=>b.id)`,
    ),
    [
      'openPlan',
      'importTerrain',
      'importPetit',
      'importPart',
      'importAgent',
      'importWater',
      'dbImport',
      'importTheme',
    ],
  );
  assert.ok(
    await run(
      `return !document.querySelector('#pageMenu #importPetit, #libraryHeader #importPart, #themeDialog #importTheme, #dbSetup #dbImport')`,
    ),
  );
  if (desktop) await projectImage('导入菜单', 'MOBUILD_IMPORT_MENU_IMAGES');
  await key('Home');
  assert.equal(await focus(), 'openPlan');
  await key('ArrowDown');
  assert.equal(await focus(), 'importTerrain');
  await key('End');
  assert.equal(await focus(), 'importTheme');
  await key('Escape');
  assert.equal(await focus(), 'importButton');
  assert.equal(await menu(), false);
  await click('openCommands');
  await action(`el('commandQuery').value='打开导入菜单';el('commandQuery').oninput();
    el('commandList').firstElementChild.click()`);
  assert.ok(await menu());
  for (const [w, h] of desktop
    ? [[800, 560]]
    : [
        [390, 660],
        [568, 320],
        [760, 570],
      ]) {
    target.setContentSize(w, h);
    await frame();
    assert.ok(
      await run(`const n=el('importMenu'),r=n.getBoundingClientRect();
      return r.width>0 && r.top>=0 && r.left>=0 && r.bottom<=innerHeight && r.right<=innerWidth &&
        n.scrollWidth<=n.clientWidth+1 && el('exportButton').getBoundingClientRect().right<=innerWidth`),
      '导入菜单越界 ' + w,
    );
  }
  target.setContentSize(...size);
  await frame();
  await click('exportButton');
  assert.equal(await menu(), false);
  if (!desktop) {
    await click('importButton');
    assert.ok(
      await run(`const field=el('planFile'), old=field.click;let picked=false;
      const event=new KeyboardEvent('keydown',{key:'o',ctrlKey:true,bubbles:true,cancelable:true});
      try{field.click=()=>picked=true;el('importButton').dispatchEvent(event)}finally{field.click=old}
      return picked && event.defaultPrevented && !el('importMenu').matches(':popover-open')`),
    );
  }
  await click('capturePart');
  assert.ok(await run("return !el('importButton').offsetWidth && !el('regionBar').hidden"));
  await click('stopSelect');
  await click('importButton');
  await click('importTerrain');
  assert.equal(await menu(), false);
  assert.ok(
    await run(
      "return el('projectDialog').open && el('projectForm').elements.template.value==='import' && el('pickCache').offsetWidth",
    ),
  );
  await action("el('projectDialog').close()");
  await click('importButton');
  await click('importAgent');
  assert.ok(
    await run("return el('agentDialog').open && !el('agReceive').hidden && el('agSend').hidden"),
  );
  await action("el('agentSteps').firstElementChild.click(); el('closeAgent').click()");
  if (desktop) {
    wc.send('workbench:command', 'importTerrain');
    await frame();
    assert.ok(await run("return el('projectDialog').open"));
    await action("el('projectDialog').close()");
  }
  const pickers = {
    importPetit: 'piFile',
    importPart: 'partFile',
    dbImport: 'dbFile',
    importTheme: 'themeFile',
  };
  if (!desktop) pickers.openPlan = 'planFile';
  for (const [id, field] of Object.entries(pickers)) {
    await click('importButton');
    assert.equal(
      await run(`const input=el('${field}'),old=input.click;let picked=0;
      try{input.click=()=>picked++;el('${id}').click()}finally{input.click=old}
      return picked`),
      1,
      id,
    );
    assert.equal(await menu(), false);
    await action(`el('${field}').dispatchEvent(new Event('cancel'))`);
    assert.ok(
      await run("return !document.querySelector('dialog[open]')"),
      id + ' 取消后应回到工作区',
    );
  }
  const scheme = () => run('return document.documentElement.dataset.tone');
  const original = await scheme();
  await load('themeFile', '地图.json', '{"format":"mobuild.water-observations"}');
  assert.ok(
    await run("return !el('themeDialog').open && el('msg').textContent.includes('主题文件')"),
  );
  assert.equal(await scheme(), original);
  await load(
    'themeFile',
    '暖沙主题.json',
    readFileSync(join(__dirname, '../examples/暖沙主题.json'), 'utf8'),
  );
  assert.ok(await run("return el('themeDialog').open"));
  assert.equal(await scheme(), 'sand');
  await action("el('themeDialog').close()");
  assert.equal(await scheme(), original);
  await load('dbFile', '错误备份.json', '{}');
  assert.ok(
    await run(
      "return el('dbSetup').open && el('dbSetupStatus').classList.contains('danger') && !el('dbChooseBackup').hidden",
    ),
  );
  await click('dbSetupClose');
  await click('importButton');
  await click('importWater');
  assert.ok(
    await run(`return (async()=>{
      for(let i=0;i<60&&!el('checkDialog').open;i++) await new Promise(r=>requestAnimationFrame(r));
      return el('checkDialog').open && !el('checkWaterHint').hidden && !el('checkIntro').hidden;
    })()`),
  );
  await load(
    'checkFiles',
    '地形.csv',
    readFileSync(join(__dirname, '../data/岛屿层高-V2.csv'), 'utf8'),
  );
  assert.ok(
    await run(
      "return !el('checkConfirm').hidden && el('checkAccept').textContent.includes('实测')",
    ),
  );
  assert.ok(
    await run(`const input=el('waterFile'),old=input.click;let picked=false;
    try{input.click=()=>picked=true;el('checkAccept').click()}finally{input.click=old}
    return picked && !el('checkWater').hidden`),
  );
  await load(
    'waterFile',
    '实测.json',
    JSON.stringify({
      format: 'mobuild.water-observations',
      version: 1,
      records: [
        {
          trial: '导入测试',
          minutes: 5,
          version: '模拟',
          x: 405,
          z: 224,
          note: '',
          readAt: 1,
          fishing: null,
          pool: null,
          scenario: '平地池',
          variable: '面积',
          phase: '改造前',
          result: '观察到鱼',
        },
      ],
    }),
  );
  assert.match(await run("return el('waterList').textContent"), /导入测试.*旧记录/);
  await load(
    'checkFiles',
    '复查.csv',
    readFileSync(join(__dirname, '../data/岛屿层高-V2.csv'), 'utf8'),
  );
  assert.equal(await run("return el('checkAccept').textContent"), '确认并核对');
  await click('checkCancel');
  await click('checkClose');
  await click('buildClose');
  assert.equal(await base(), before);
  if (!desktop)
    console.log('统一导入菜单通过桌面与离线页分组、键盘、窄屏、取消、备份和同岛实测验证');
};
