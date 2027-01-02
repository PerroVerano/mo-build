const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const offlineEditor = require('./offline-editor.cjs');
const welcome = require('./welcome-electron.cjs');

module.exports = async function terrainExport(win, openStandalone, projectImage, files) {
  const { terrainSnapshot } = await import('../scripts/terrain.js');
  const { exampleProject } = await import('../src/core/example.js');
  const { createIsland, fresh, idx } = await import('../src/core/island.js');
  const { createProject, writeProject } = await import('../src/core/project.js');
  const { petitMakerPreview, petitMakerFile } = await import('../src/core/petitmaker.js');
  const reference = terrainSnapshot();
  const island = createIsland(reference.shapes, reference.sources);
  function expected(plan, original = false) {
    return petitMakerFile(petitMakerPreview({ reference, island, plan, original })).cells;
  }
  async function check(target, desktop) {
    const editor = offlineEditor(target);
    const { run, frame, click, action, base, errors } = editor;
    await require('./import-menu-electron.cjs')({ target, desktop, projectImage, editor });
    const title = (id) => run("return el('" + id + "').textContent");
    const open = async () => {
      await click('exportButton');
      assert.ok(await run("return el('exportPetit')?.offsetWidth"), '导出菜单应列出谷地工坊地形');
      await click('exportPetit');
      assert.ok(
        await run("return el('petitDialog').open && !el('exportMenu').matches(':popover-open')"),
        await title('msg'),
      );
    };
    const submit = () => action("return el('pmSave').onclick()");
    const fits = async (w, h) => {
      target.setContentSize(w, h);
      assert.deepEqual(
        await run(`return (async()=>{
        for(let i=0;i<80&&innerWidth!==${w};i++) await new Promise(r=>requestAnimationFrame(r));
        await new Promise(r=>requestAnimationFrame(r));
        const box=el('pmSave').getBoundingClientRect();
        return [innerWidth,box.bottom<=innerHeight && box.right<=innerWidth,
        ...['petitDialog','pmBody','pmPanel','pmRows'].filter(id=>{
          const v=el(id);
          return v.scrollWidth>v.clientWidth+1 || (id!=='pmRows' && v.scrollHeight>v.clientHeight+1);
        })];
      })()`),
        [w, true],
      );
    };
    async function projectCopy() {
      return run(`return (async()=>{
        await el('exportProject').onclick();
        const {blob}=pmDownloads.pop();
        return blob.text();
      })()`);
    }
    if (!desktop) {
      await run(`
        const create=URL.createObjectURL, blobs=new Map();
        window.pmDownloads=[];
        URL.createObjectURL=blob=>{const url=create.call(URL,blob);blobs.set(url,blob);return url};
        HTMLAnchorElement.prototype.click=function(){
          pmDownloads.push({name:this.download,blob:blobs.get(this.href)});
          URL.revokeObjectURL(this.href);
        };`);
      await click('exampleProject');
    }
    const before = await base();
    const project = !desktop && (await projectCopy());
    await open();
    assert.match(await title('pmFixed'), /588.*第 2 层/);
    assert.ok(await run("return el('pmMap').width>300 && el('pmMap').height>200"));
    if (desktop) {
      const count = files.size;
      await submit();
      assert.equal(files.size, count);
      assert.equal(await run("return el('petitDialog').open && !el('pmSave').disabled"), true);
      await submit();
      assert.equal(files.size, count + 1);
      const [name, path] = [...files].at(-1);
      assert.match(name, /^莫建-PetitMaker-禾夏-.*\.json$/);
      const data = JSON.parse(readFileSync(path, 'utf8'));
      assert.equal(data.cells, expected(fresh()), '分步建设器临时读入的目标不应进入导出');
      files.delete(name);
    } else {
      assert.match(await title('pmSource'), /林湾岛/);
      assert.equal(await run('return pmDownloads.length'), 0);
      await click('pmSkipped');
      assert.match(await title('pmRows'), /铺装|标注|分区|物品/);
      await projectImage('谷地工坊地形', 'MOBUILD_PETITMAKER_IMAGES', target);
      await run("window.withMarks=el('pmMap').toDataURL()");
      await click('pmMarks');
      assert.equal(
        await run("return withMarks===el('pmMap').toDataURL()"),
        false,
        '可暂时隐藏覆盖标记检查地形',
      );
      await click('pmMarks');
      assert.equal(await run("return withMarks===el('pmMap').toDataURL()"), true);
      await click('pmExact');
      await click('pmNext');
      assert.match(await title('pmPage'), /^2 \/ /);
      await action("el('pmRows').querySelector('button').click()");
      assert.match(await title('pmPoint'), /X \d+.*Z \d+.*第 \d 层/);
      assert.ok(
        await run(
          "return el('pmRows').querySelector('button').getAttribute('aria-pressed')==='true'",
        ),
      );
      await click('pmFit');
      await action(`const map=el('pmMap'), r=map.getBoundingClientRect();
        map.dispatchEvent(new MouseEvent('click',{clientX:r.x+r.width*0.35,clientY:r.y+r.height*0.4}));`);
      assert.match(await title('pmPoint'), /X \d+.*Z \d+/);
      await click('pmFit');
      await action("el('pmFilter').selectedIndex=1;el('pmFilter').onchange()");
      assert.match(await title('pmPage'), /^1 \/ /);
      await fits(800, 560);
      await fits(390, 660);
      await click('pmCancel');
      assert.equal(await run('return pmDownloads.length'), 0);
      await fitsAfterReopen();
      await submit();
      const [name, data] = await run(`return (async()=>{
        const [{name,blob}]=pmDownloads;
        return [name,JSON.parse(await blob.text())];
      })()`);
      assert.match(name, /^莫建-PetitMaker-禾夏-林湾岛-.*\.json$/);
      assert.deepEqual(
        [data.format, data.version, data.templateId, data.objects],
        ['petitmaker.map', 3, 'hexia', []],
      );
      assert.equal(data.cells, expected(exampleProject(reference.shapes).boards[0].plan));
    }
    async function fitsAfterReopen() {
      target.setContentSize(1360, 830);
      await frame();
      await open();
      await fits(1360, 830);
    }
    assert.equal(await run("return el('petitDialog').open"), false);
    assert.equal(await base(), before);
    if (!desktop) {
      assert.ok(
        (await projectCopy()) === project,
        '所有蓝图、图层历史、组件和署名在导出前后逐字节相同',
      );
      const risky = createProject(island, '地基核验');
      risky.boards[0].plan.h[idx(390, 244)] = 7;
      await action(`const dt=new DataTransfer();
        dt.items.add(new File([${JSON.stringify(writeProject(risky))}],'地基核验.mobuild'));
        const input=el('planFile');
        input.files=dt.files;
        return input.onchange();`);
      await open();
      assert.match(await title('pmWarning'), /1 格/);
      assert.match(await title('pmRows'), /地基/);
      assert.match(await title('pmFilter'), /载入风险/);
      await submit();
      assert.equal(
        await run('return pmDownloads.at(-1).blob.text().then(json=>JSON.parse(json).cells)'),
        expected(risky.boards[0].plan),
      );
      await click('original');
      await open();
      assert.match(await title('pmOriginal'), /含原地形/);
      assert.match(await title('pmFilter'), /底图水面/);
      await action("el('pmFilter').value='底图水面';el('pmFilter').onchange()");
      assert.match(await title('pmRows'), /疑似水面/);
      await submit();
      assert.equal(
        await run('return pmDownloads.at(-1).blob.text().then(json=>JSON.parse(json).cells)'),
        expected(risky.boards[0].plan, true),
      );
      await click('openCommands');
      await action("el('commandQuery').value='PetitMaker'; el('commandQuery').oninput()");
      await action("el('commandList').querySelector('[role=option]').click()");
      assert.ok(await run("return el('petitDialog').open"));
      await click('pmCancel');
      assert.equal(await run('return pmDownloads.length'), 3);
    }
    await require('./petit-import-electron.cjs')({ target, desktop, projectImage, projectCopy });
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
  console.log('谷地工坊地形通过桌面另存、取消、离线下载、坐标定位、窄屏和高差风险核验');
};
