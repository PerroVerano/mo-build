const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');

module.exports = async ({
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
}) => {
  const { plantedGameFiles } = await import('./fixtures/game.js');
  const { gardenFiles } = await import('./fixtures/garden.js');
  const cache = (setup, kind = 'zip') => cacheSelection(run, kind, false, plantedGameFiles(setup));
  const tab = (id) =>
    run('document.querySelector(\'#surveyGroups [data-group="' + id + '"]\').click()');
  const filterBy = (prefix) =>
    run(`(()=>{
      const filter=document.getElementById('surveyFilter');
      const option=[...filter.options].find(o=>o.textContent.startsWith(${JSON.stringify(prefix)}));
      if(!option || option.disabled)throw Error('未找到可用的筛选项');
      filter.selectedIndex=option.index;
      filter.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
  const dismiss = async () => {
    await run("document.querySelector('#surveyDialog [data-dismiss]').click()");
    await frame();
  };
  const select = (value) =>
    run(`(()=>{
    const s=document.querySelector('#surveyList select');
    if(s.disabled)throw Error("未通过占地检查");
    s.value='${value}';
    s.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  const enabled = () => run("document.getElementById('importLayout').checked");

  await cache({ width: 22, depth: 3 });
  assert.equal(await text('importVersion'), 'V3');
  assert.equal(await text('welcomeImportVersion'), 'V3');
  assert.equal(await count('#projectForm .beta-badge'), 1);
  assert.match(await text('terrainMethod'), /支撑点/);
  assert.match(await text('surveySummary'), /植物 0 \/ 65/);
  assert.equal(await enabled(), false);
  await button('reviewLayout');
  assert.equal(await count('#surveyList select'), 50);
  assert.equal((await count('#surveyList select:disabled')) > 0, true);
  assert.equal(await count('#surveyList [value="house"]'), 0);
  assert.ok(await run("document.getElementById('surveyChoose').disabled"));
  await button('surveyNext');
  assert.equal(await count('#surveyList select'), 15);
  await button('surveyPrev');
  await run("document.querySelector('#surveyList button').click()");
  assert.equal(await count('#surveyList .focused'), 1);
  assert.ok(await run("!document.getElementById('surveyOut').disabled"));
  await button('surveyFit');
  assert.ok(await run("document.getElementById('surveyOut').disabled"));
  await select('flower');
  assert.match(await text('surveyTotal'), /植物 1/);
  await tab('farm');
  assert.equal(await count('#surveyList select'), 0);
  await tab('low');
  win.setContentSize(800, 560);
  await frame();
  assert.ok(await fits('surveyDialog'), '最小窗口布局核对不能被裁切');
  assert.ok(await fits('surveyFilterRow'));
  assert.ok(await run("document.querySelector('#surveyMap').clientWidth>150"));
  await dismiss();
  assert.equal(await enabled(), false);
  assert.match(await text('surveySummary'), /植物 0/);
  assert.ok(await fits());
  win.setContentSize(1360, 800);
  await frame();

  await cache({});
  await button('reviewLayout');
  assert.equal(await count('#surveyList select'), 2);
  await select('bush');
  await fileInput('previousCache', 'bad', '损坏.zip');
  assert.match(await text('surveyNotice'), /ZIP/);
  assert.match(await text('surveyTotal'), /植物 1/);
  await cache({ width: 2 }, 'previous');
  assert.equal(await count('#surveyGroups [data-group="changes"][aria-pressed="true"]'), 1);
  assert.match(await text('surveyList'), /新增.*低矮植物.*407/);
  assert.equal(await count('#surveyList select'), 0);
  await cache({ farm: false }, 'previous');
  assert.match(await text('surveyHint'), /可能包含农田/);
  assert.match(await text('surveyList'), /未发现/);
  await cache({}, 'previous');
  assert.match(await text('surveyList'), /未发现/);
  await button('confirmLayout');
  assert.equal(await enabled(), true);
  await button('importLayout');
  assert.equal(await enabled(), false);
  await button('importLayout');
  await button('reviewLayout');
  assert.equal(await run("document.querySelector('#surveyList select').value"), 'bush');
  await button('surveyNone');
  assert.match(await text('surveyTotal'), /植物 0/);
  await dismiss();
  assert.match(await text('surveySummary'), /植物 1/);
  await button('importHouses');
  await run("document.getElementById('projectName').value='种植核对'");
  await submit();
  const selected = [{ id: 'bush', w: 1, d: 1, x: 406, z: 225, turn: 0 }];
  assert.deepEqual((await taskState()).items, selected);
  assert.equal(await run("document.getElementById('save').onclick()"), true);
  const saved = readFileSync(files.get('种植核对.mobuild'), 'utf8');
  assert.doesNotMatch(saved, /survey|Uid_|\.nav|\.zip|regions|NVDB|候选/);
  assert.match(saved, /导入花与灌木/);
  await button('closeProject');
  await fileInput('planFile', saved, '种植核对.mobuild');
  assert.deepEqual((await taskState()).items, selected);
  await button('closeProject');
  await button('discardClose');

  await cache({ farm: false });
  assert.match(await text('terrainStatus'), /缺少农田/);
  await button('reviewLayout');
  assert.equal(await count('#surveyList select'), 3);
  assert.match(await text('surveyHint'), /Farmland/);
  assert.ok(await run("document.getElementById('surveyChoose').disabled"));
  await select('flower');
  await button('confirmLayout');
  await cache({});
  assert.equal(await enabled(), false);
  assert.match(await text('surveySummary'), /植物 0/);
  await cancel();

  const noFarm = Object.fromEntries(
    Object.entries(gardenFiles()).filter(([path]) => !path.endsWith('Farmland.bin')),
  );
  await cacheSelection(run, 'zip', false, noFarm);
  await button('reviewLayout');
  await tab('low');
  assert.ok(await run("document.getElementById('surveyChoose').disabled"));
  await tab('beds');
  assert.match(await text('surveyGroups'), /花田候选/);
  assert.equal(await count('#surveyFilter optgroup option'), 4);
  assert.ok(await run("document.getElementById('surveyChoose').disabled"));
  await filterBy('符合排列');
  assert.ok(await run("document.getElementById('surveyChoose').disabled"));
  await filterBy('第 3 块');
  assert.equal(await count('#surveyList select'), 9);
  assert.ok(await run("!document.getElementById('surveyOut').disabled"));
  assert.equal(await text('surveyChoose'), '确认本块花位');
  await projectImage('逐块核对', 'MOBUILD_V3_IMAGES');
  await select('bush');
  await button('surveyChoose');
  assert.equal(await count('#surveyList select.chosen'), 8, '额外标记需要单独确认');
  assert.equal(await run("document.querySelector('#surveyList select').value"), 'bush');
  await filterBy('第 2 块');
  assert.equal(await count('#surveyList select.chosen'), 0);
  await button('surveyChoose');
  assert.match(await text('surveyTotal'), /植物 16/);
  await button('surveyNone');
  assert.match(await text('surveyTotal'), /植物 8/);
  await filterBy('全部');
  assert.ok(await run("document.getElementById('surveyChoose').disabled"));
  assert.equal(await count('#surveyList select.chosen'), 8);
  await tab('low');
  assert.equal(await count('#surveyList select.chosen'), 8);
  assert.ok(await run("document.getElementById('surveyChoose').disabled"));
  await button('confirmLayout');
  assert.match(await text('surveySummary'), /植物 8 \/ 43/);
  await cancel();

  await cacheSelection(run, 'zip', false, gardenFiles());
  assert.equal(await enabled(), true);
  assert.match(await text('surveySummary'), /修边 1 · 桥位 1 · 植物 0 \/ 43/);
  await run("document.getElementById('projectName').value='花田与木桥'");
  await projectImage('导入器V3', 'MOBUILD_V3_IMAGES');
  await button('reviewLayout');
  assert.equal(await count('#surveyList input:checked'), 1);
  await tab('bridge');
  assert.match(await text('surveyList'), /东西向.*439.5.*第 3 层.*4 格/);
  assert.equal(await run("document.querySelector('#surveyList select').value"), 'wood');
  await select('mark');
  assert.equal(await run("document.querySelector('#surveyList select').value"), 'mark');
  await button('surveyNone');
  assert.match(await text('surveyTotal'), /桥位 0/);
  await button('surveyChoose');
  await tab('trees');
  await button('surveyChoose');
  assert.match(await text('surveyTotal'), /植物 10/);
  await tab('beds');
  assert.match(await text('surveyHint'), /4 块/);
  assert.equal(await count('#surveyList select'), 33);
  await button('surveyChoose');
  assert.match(await text('surveyTotal'), /修边 1 · 桥位 1 · 植物 42/);
  assert.equal(await count('#surveyList select.chosen'), 32);
  await projectImage('布局核对', 'MOBUILD_V3_IMAGES');
  await tab('low');
  assert.equal(await count('#surveyList select.chosen'), 32, '花田和低矮标记共用一份选择');
  await button('confirmLayout');
  await button('importLayout');
  assert.equal(await enabled(), false);
  await button('importLayout');
  await submit();
  assert.deepEqual(
    (await taskState()).structures.map((s) => [s.x, s.z, s.w, s.d]),
    [[437, 211, 1, 5]],
  );
  const garden = (await taskState()).items;
  assert.equal(garden.filter((item) => item.id === 'sapling').length, 10);
  assert.equal(garden.filter((item) => item.id === 'flower').length, 32);
  assert.equal(garden.length, 42);
  await button('closeProject');
  await button('discardClose');

  await cacheSelection(run, 'zip', false, gardenFiles({ pillar: 'arc', notch: true }));
  await button('reviewLayout');
  await filterBy('山体内角');
  assert.equal(await count('#surveyList input:checked'), 1);
  assert.match(await text('surveyList'), /东北角.*内角.*斜边.*404.*216.*高处/);
  await run("document.querySelector('#surveyList .survey-point').click()");
  await frame();
  await button('surveyNone');
  assert.equal(await count('#surveyList input:checked'), 0);
  await button('surveyChoose');
  assert.equal(await count('#surveyList input:checked'), 1);
  await filterBy('山角圆弧');
  assert.equal(await count('#surveyList input:checked'), 4);
  assert.equal(
    await run(
      "new Set([...document.querySelectorAll('#surveyList input')].map(box=>box.getAttribute('aria-label'))).size",
    ),
    4,
  );
  await run("document.querySelector('#surveyList .survey-point').click()");
  await frame();
  assert.ok(await run("!document.getElementById('surveyOut').disabled"));
  await run("document.querySelectorAll('#surveyList input')[1].click()");
  assert.equal(await count('#surveyList input:checked'), 3);
  await button('confirmLayout');
  await submit();
  assert.deepEqual((await taskState()).ridge[0][4], [5, 7, 8]);
  assert.deepEqual((await taskState()).notch, [[404, 216, 1, 1, 2]]);
  await button('closeProject');
  await button('discardClose');
};
