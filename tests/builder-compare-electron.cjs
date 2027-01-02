const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { zipSync } = require('fflate');
const offlineEditor = require('./offline-editor.cjs');
const welcome = require('./welcome-electron.cjs');

// All the data comes from the synthetic island installed by electron.cjs.
// Load the design in the builder only. The actual editor must stay untouched.
module.exports = async function checkConstruction(win, openStandalone, projectImage) {
  const { residentialGameFiles } = await import('./fixtures/game.js');
  const { cacheTable } = await import('../src/core/cache/read.js');
  const { importTerrain } = await import('../src/core/terrain.js');
  const { createIsland, idx } = await import('../src/core/island.js');
  const { createProject, writeProject } = await import('../src/core/project.js');
  const files = residentialGameFiles();
  const { csv, survey } = cacheTable(Object.values(files));
  const map = await importTerrain(csv, null, survey);
  const plan = createProject(createIsland(map.shapes, map.sources), '核对练习', 'import');
  const board = plan.boards[0];
  board.plan.h.set([2, 2, 1, 3, 8, 2], idx(404, 226));
  board.plan.ground[idx(405, 224)] = 3;
  const design = writeProject(plan);
  const revised = residentialGameFiles();
  const block = revised['SceneCache/SceneUgcCache/abcdef1234567890.cache'];
  const start = block.indexOf(Buffer.from([50, 25])) + 2;
  assert.ok(start > 2);
  block.fill(3, start, start + 25);

  async function check(target, desktop) {
    const { run, frame, click, action, base, errors, wc } = offlineEditor(target);
    const before = await base();
    const hidden = (id) => run("return el('" + id + "').hidden");
    const text = (id) => run("return el('" + id + "').textContent");
    async function selectFiles(id, files, folder = false, modified = null) {
      const entries = Object.entries(files).map(([name, data]) => [
        name,
        Buffer.from(data).toString('base64'),
      ]);
      await action(`const input=el('${id}'), dt=new DataTransfer();
        for(const [path,b] of ${JSON.stringify(entries)}){
          const f=new File([Uint8Array.from(atob(b),c=>c.charCodeAt(0))],path.split('/').at(-1),
            {lastModified:${modified}??Date.now()});
          if(${folder}) Object.defineProperty(f,'webkitRelativePath',{value:'Documents/'+path});
          dt.items.add(f);
        }
        input.files=dt.files;
        return input.onchange()`);
    }
    const open = () => action("return el('buildGuide').onclick()");
    const totals = () =>
      run(
        "return ['checkMatched','checkDifferent','checkPending'].map(id=>Number(el(id).textContent))",
      );
    const fits = async () =>
      assert.deepEqual(
        await run(`return ['builder','checkDialog','checkBody','checkTools'].filter(id=>{
      const node=el(id);
      return node.scrollWidth>node.clientWidth+1 || node.scrollHeight>node.clientHeight+1;
    })`),
        [],
      );
    await open();
    assert.equal(await run("return !!el('buildCheck')"), true, '施工总览应能进入核对实景');
    await selectFiles('buildFile', { '目标.mobuild': design });
    assert.equal(await text('buildMessage'), '');
    await click('buildDone');
    await click('buildDone');
    const step = await text('buildNumber'),
      progress = await text('buildProgress');
    const saved = () =>
      run(
        "return JSON.stringify(Object.entries(localStorage).filter(([key])=>key.startsWith('mobuild.builder.')))",
      );
    const marks = await saved();
    assert.match(progress, /^1 \/ /);
    await click('buildCheck');
    assert.equal(
      await run("return el('checkDialog').matches(':modal') && el('builder').open"),
      true,
    );
    assert.match(await text('checkManual'), /1 \/ /);
    assert.equal(await hidden('checkResults'), true);
    if (desktop) await action("return el('checkRead').onclick()");
    else await selectFiles('checkFolder', files, true);
    assert.equal(await hidden('checkConfirm'), false, await text('checkNotice'));
    assert.equal(await hidden('checkResults'), true);
    assert.match(await text('checkConfirm'), /同一座岛/);
    async function checkIslandView() {
      const [x, y] = await run(`const r=el('checkMap').getBoundingClientRect();
        return [Math.round(r.x+r.width/2+22),Math.round(r.y+r.height/2+14)]`);
      wc.sendInputEvent({ type: 'mouseMove', x, y });
      await frame();
      assert.match(await text('checkCursor'), /X 425.*Z 219/, '先看整座岛的轮廓，再核对施工范围');
    }
    await checkIslandView();
    await click('checkGoal');
    assert.equal(await run("return el('checkGoal').getAttribute('aria-pressed')"), 'true');
    await click('checkAccept');
    assert.deepEqual(await totals(), [2, 4, 1]);
    assert.match(await text('checkGroups'), /过高/);
    assert.match(await text('checkGroups'), /过低/);
    assert.match(await text('checkGroups'), /缺水/);
    await action("el('checkGroups').querySelector('button').click()");
    assert.match(await text('checkPoint'), /406.*226/);
    assert.match(await text('checkPoint'), /第 3 层.*第 2 层/);
    await click('checkActual');
    assert.equal(await run("return el('checkActual').getAttribute('aria-pressed')"), 'true');
    await click('checkIsland');
    await checkIslandView();
    await click('checkFit');
    assert.doesNotMatch(await text('checkCursor'), /425/, '回到施工范围后清除旧的悬停坐标');
    await fits();
    if (desktop) await projectImage('核对实景', 'MOBUILD_COMPARE_IMAGES');
    // This six-by-three site fits at full scale. Select its first two cells
    // from right to left, including the first tap after a resized dialog.
    const [x, y] = await run(`const r=el('checkMap').getBoundingClientRect();
      return [Math.round(r.x+r.width/2+21-2.5*46),Math.round(r.y+r.height/2+13-46)]`);
    function send(type, dx, dy = 0) {
      wc.sendInputEvent({ type, x: x + dx, y: y + dy, button: 'left', clickCount: 1 });
    }
    send('mouseDown', 46);
    send('mouseUp', 46);
    await frame();
    assert.match(await text('checkPoint'), /405.*226.*吻合/);
    await click('checkSelect');
    send('mouseDown', 46);
    send('mouseMove', 0);
    send('mouseUp', 0);
    await frame();
    assert.deepEqual(await totals(), [2, 0, 0]);
    assert.equal(await run("return el('checkActual').getAttribute('aria-pressed')"), 'true');
    assert.match(await text('checkScope'), /404.*405.*226/);
    assert.match(await text('checkPoint'), /2 格地形全部吻合/);
    await click('checkClear');
    assert.deepEqual(await totals(), [2, 4, 1]);
    await click('checkSelect');
    send('mouseDown', 6 * 46);
    send('mouseUp', 6 * 46);
    await frame();
    assert.deepEqual(await totals(), [2, 4, 1], '框选完全落在施工范围外时不吸附到边缘格');
    assert.equal(await hidden('checkClear'), true);
    await action("el('checkKind').value='missingWater';el('checkKind').onchange()");
    assert.match(await text('checkTotal'), /1 片 · 1 格/);
    await action("el('checkCounts').querySelector('[data-filter=pending]').click()");
    await action("el('checkGroups').querySelector('button').click()");
    assert.match(await text('checkPoint'), /409.*推算/);
    const size = target.getContentSize();
    target.setContentSize(...(desktop ? [800, 560] : [390, 660]));
    await frame();
    await fits();
    assert.ok(await run("return el('checkMap').clientHeight>=120"));
    target.setContentSize(...size);
    await frame();
    await selectFiles('checkFiles', { '坏.zip': 'bad' });
    assert.match(await text('checkNotice'), /ZIP/);
    assert.deepEqual(await totals(), [2, 4, 1]);
    await selectFiles('checkFiles', files, false, Date.now() - 86400000 * 2);
    assert.match(await text('checkNotice'), /早于上次/);
    await click('checkAccept');
    assert.deepEqual(await totals(), [0, 0, 7]);
    await selectFiles('checkFiles', files);
    await click('checkAccept');
    assert.deepEqual(await totals(), [2, 4, 1]);
    await selectFiles('checkFiles', { '第二次.zip': zipSync(revised) });
    await click('checkCancel');
    assert.deepEqual(await totals(), [2, 4, 1]);
    await selectFiles('checkFiles', { '第二次.zip': zipSync(revised) });
    await click('checkAccept');
    assert.deepEqual(await totals(), [1, 5, 1]);
    assert.deepEqual(
      await run(
        "return [...el('checkChanges').querySelectorAll('button')].map(b=>[b.dataset.filter,Number(b.querySelector('b').textContent)])",
      ),
      [
        ['aligned', 1],
        ['rework', 2],
      ],
    );
    await action("el('checkChanges').querySelector('[data-filter=rework]').click()");
    assert.match(await text('checkTotal'), /1 片 · 2 格/);
    await click('checkFit');
    send('mouseDown', 46);
    send('mouseUp', 46);
    await frame();
    assert.match(await text('checkPoint'), /405.*226.*需返工/);
    assert.match(await text('checkTotal'), /1 片 · 2 格/, '点同一结果类别应保留返工筛选');
    await action("el('checkGroups').querySelector('button').click()");
    assert.match(await text('checkPoint'), /404.*226.*需返工/);
    await click('checkNext');
    assert.match(await text('checkPoint'), /405.*226.*需返工/);
    await click('checkPrev');
    assert.match(await text('checkPoint'), /404.*226/);
    await click('checkClose');
    assert.equal(await text('buildNumber'), step);
    assert.equal(await text('buildProgress'), progress);
    assert.equal(await saved(), marks, '实景核对不写入手动进度');
    await click('buildCheck');
    assert.deepEqual(await totals(), [1, 5, 1]);
    await selectFiles('checkFiles', { '实景.csv': csv });
    await click('checkAccept');
    assert.deepEqual(await totals(), [2, 4, 1]);
    const message = await text('checkNotice');
    await action(`return (async()=>{
      let finish;
      const file=new File(['X,Z'],'延迟.csv');
      file.text=()=>new Promise(resolve=>{finish=resolve});
      const input=el('checkFiles');
      Object.defineProperty(input,'files',{configurable:true,value:[file]});
      const read=input.onchange();
      delete input.files;
      el('checkDialog').close();
      el('buildCheck').click();
      finish('坏表');
      await read;
    })()`);
    assert.deepEqual(await totals(), [2, 4, 1]);
    assert.equal(await text('checkNotice'), message, '关闭后迟到的读取不能影响重新打开的核对');
    await click('checkClose');
    await action("el('buildTarget').selectedIndex=1;return el('buildTarget').onchange()");
    assert.equal(await run("return el('buildCheck').disabled"), true);
    await action("el('buildTarget').selectedIndex=0;return el('buildTarget').onchange()");
    await click('buildCheck');
    assert.equal(await hidden('checkResults'), true, '换目标后不应继续显示旧结果');
    await click('checkClose');
    await click('buildClose');
    await open();
    await click('buildCheck');
    await selectFiles('checkFiles', { '别的岛.zip': zipSync(files) });
    assert.match(await text('checkNotice'), /内陆范围/);
    assert.equal(await hidden('checkConfirm'), true);
    await click('checkClose');
    if (desktop) {
      // The bundled CSV and example provide a larger case without needing
      // a user's game data. Check real pagination and placed-part scope.
      const { terrainSnapshot } = await import('../scripts/terrain.js');
      const { exampleProject } = await import('../src/core/example.js');
      const example = exampleProject(terrainSnapshot().shapes);
      const snapshot = readFileSync(join(__dirname, '../data/岛屿层高-V2.csv'));
      await selectFiles('buildFile', { '林湾岛.mobuild': writeProject(example) });
      assert.equal(await text('buildMessage'), '');
      async function compareExample() {
        await click('buildCheck');
        assert.equal(await hidden('checkResults'), true);
        await selectFiles('checkFiles', { '参考.csv': snapshot });
        assert.equal(await hidden('checkConfirm'), false, await text('checkNotice'));
        await click('checkAccept');
        return (await totals()).reduce((a, b) => a + b, 0);
      }
      const all = await compareExample();
      assert.ok(all > 3000);
      assert.equal(await hidden('checkPages'), false);
      await click('checkNextPage');
      assert.match(await text('checkPage'), /^2 \/ /);
      assert.match(await text('checkPoint'), /X \d+.*Z \d+/);
      await click('checkPrevPage');
      assert.match(await text('checkPage'), /^1 \/ /);
      await click('checkClose');
      await action(`const field=el('buildTarget');
        field.selectedIndex=Array.from(field.options).findIndex(o=>o.text.startsWith('蔷薇水庭 ('));
        return field.onchange()`);
      await click('buildCoordinates');
      const within = await compareExample();
      assert.ok(within > 100 && within < all);
      assert.match(await text('checkScope'), /已放置组件/);
      assert.match(await text('checkOther'), /路面.*桥梁与坡道/);
      await action("el('checkGroups').querySelector('button').click()");
      assert.match(await text('checkPoint'), /X \d+.*Z \d+/);
      await click('checkClose');
    }
    await click('buildClose');
    assert.equal(await base(), before);
    assert.deepEqual(errors, []);
  }
  await check(win, true);
  const browser = openStandalone();
  try {
    browser.webContents.setBackgroundThrottling(false);
    await browser.loadFile(join(__dirname, '../dist/莫建.html'));
    await welcome.dismiss(browser);
    await check(browser, false);
  } finally {
    browser.destroy();
  }
  console.log('实景核对通过桌面与离线读取、差异定位、鼠标框选、连续刷新、切换目标和进度隔离验证');
};
