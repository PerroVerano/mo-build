const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const offlineEditor = require('./offline-editor.cjs');

module.exports = async function browserProjects(openStandalone) {
  let page, run, click, action, errors;
  const wait = async (condition) => {
    const ok = await run(`return (async()=>{
      for(let i=0;i<250;i++){
        if (${condition}) return true;
        await new Promise(resolve=>setTimeout(resolve,25));
      }
      return false;
    })()`);
    assert.ok(
      ok,
      condition +
        ' · ' +
        (await run(
          "return [el('state').textContent, el('msg').textContent,document.querySelector('dialog[open]')?.id]",
        )),
    );
  };
  const restart = async (keepWelcome = false) => {
    // Destroy without an unload handler. Only committed browser data can survive.
    if (page) {
      page.destroy();
      assert.deepEqual(errors, []);
    }
    page = openStandalone();
    ({ run, click, action, errors } = offlineEditor(page));
    await page.loadFile(join(__dirname, '../dist/莫建.html'));
    page.webContents.setBackgroundThrottling(false);
    await wait("el('welcomeDialog').open || el('recentDialog').open");
    if (!keepWelcome)
      await action("if(el('welcomeDialog').open) el('welcomeDialog').requestClose()");
  };
  const rename = (name) =>
    action(
      `el('renameProject').click();el('newName').value=${JSON.stringify(name)};el('nameForm').requestSubmit()`,
    );
  const create = (name) =>
    action(
      `el('newProject').click();el('projectName').value=${JSON.stringify(name)};el('projectForm').requestSubmit()`,
    );
  const recent = async () => {
    await run("return el('recentProjects').onclick()");
    await wait("el('recentDialog').open");
  };
  const names = () =>
    run("return Array.from(el('recents').querySelectorAll('.recent-name'),e=>e.textContent)");
  const open = async (index) => {
    await action(`el('recents').querySelectorAll('.recent-open')[${index}].click()`);
    await wait("!el('recentDialog').open");
  };
  const title = () => run("return document.querySelector('.project-tab.current span').textContent");
  const closeRecent = () => action("el('recentDialog').querySelector('[data-dismiss]').click()");
  try {
    await restart(true);
    assert.ok(await run("return !el('recentProjects').hidden"), '离线页也要提供最近打开');
    await click('welcomeRandom');
    await wait("el('autosaveDialog').open");
    // The first request is still waiting for IndexedDB when the user opts out.
    await run("return Promise.all([el('enableAutosave').onclick(),el('skipAutosave').onclick()])");
    assert.equal(await run("return el('browserAutosave').checked"), false, '以最后一次选择为准');
    assert.ok(await run("return el('projectDialog').open && el('randomOption').checked"));
    await action("el('projectName').value='随机岛';el('projectForm').requestSubmit()");
    assert.ok(await run('return MoBuild.task().state.referenceOn'));
    await click('closeProject');
    await click('discardClose');
    await click('exampleProject');
    await rename('不应留存');
    await action("window.dispatchEvent(new Event('pagehide'))");
    await restart();
    assert.equal(await run("return !!document.querySelector('dialog[open]')"), false);
    await recent();
    assert.deepEqual(await names(), []);
    assert.equal(await run("return el('browserAutosave').checked"), false);
    await closeRecent();
    // An existing file can be in memory before the user changes their mind.
    await click('exampleProject');
    await recent();
    assert.deepEqual(await names(), ['林湾岛']);
    await click('browserAutosave');
    await wait("el('autosaveDialog').open");
    await click('enableAutosave');
    await wait("el('browserAutosave').checked && !el('autosaveDialog').open");
    await closeRecent();

    await action("el('boards').children[1].click()");
    const base = await run('return MoBuild.task().reply.base');
    await rename('河港');
    await rename('河港新城');
    assert.notEqual(await run("return el('state').textContent"), '草稿已保存');
    await wait("el('state').textContent==='草稿已保存'");
    assert.ok(
      await run(
        "return document.querySelector('.project-tab.current').classList.contains('modified')",
      ),
      '自动保存不等同于下载',
    );
    const sibling = openStandalone();
    try {
      await sibling.loadFile(join(__dirname, '../dist/莫建.html'));
      sibling.webContents.setBackgroundThrottling(false);
      const other = offlineEditor(sibling);
      await require('./welcome-electron.cjs').dismiss(sibling);
      assert.ok(
        await other.run("return !el('recentDialog').open"),
        '在另一窗口编辑的草稿不应弹出恢复提示',
      );
      await other.run("return el('recentProjects').onclick()");
      assert.ok(
        await other.run("return el('recents').querySelector('.recent-remove')?.disabled"),
        '保护另一窗口正在使用的草稿',
      );
    } finally {
      sibling.destroy();
    }
    await restart();
    await wait("el('recentDialog').open && !el('recoveryInfo').hidden");
    assert.deepEqual(await names(), ['河港新城']);
    assert.ok(await run("return !!el('recents').querySelector('img,canvas')"));
    page.setContentSize(320, 520);
    await action('');
    assert.ok(
      await run(
        "return ['recentDialog','recents','recentFooter'].every(id=>el(id).scrollWidth<=el(id).clientWidth)",
      ),
      '窄屏恢复列表不截断操作',
    );
    assert.ok(
      await run(
        "const detail=document.querySelector('.recent-open small');return detail.scrollWidth<=detail.clientWidth",
      ),
      '窄屏也应显示完整的编辑时间',
    );
    page.setContentSize(1360, 830);
    await closeRecent();
    await recent();
    await open(0);
    await wait("el('boardCount').textContent==='2'");
    assert.equal(await title(), '河港新城');
    assert.equal(await run('return MoBuild.task().reply.base'), base);
    await recent();
    await open(0);
    assert.equal(await run("return el('projectTabs').children.length"), 1);
    await click('closeProject');
    await click('discardClose');
    await wait("!el('closeDialog').open");
    await recent();
    assert.deepEqual(await names(), ['林湾岛'], '不保存应退回打开时的副本');
    await open(0);
    await wait("el('boardCount').textContent==='2'");
    await rename('南岸');
    await click('closeProject');
    await click('keepDraft');
    await wait("!el('closeDialog').open && el('boardCount').textContent==='1'");
    await recent();
    assert.deepEqual(await names(), ['南岸']);
    await open(0);
    await wait("el('boardCount').textContent==='2'");
    // Keep the actual download in memory, as in the other standalone tests.
    const downloaded = await run(`return (async()=>{
      const anchor=HTMLAnchorElement.prototype, click=anchor.click, create=URL.createObjectURL;
      let file;
      try{
        URL.createObjectURL=b=>{file=b;return create.call(URL,b)};
        anchor.click=function(){ URL.revokeObjectURL(this.href) };
        await el('save').onclick();
        return JSON.parse(await file.text()).name;
      }finally{anchor.click=click;URL.createObjectURL=create}
    })()`);
    assert.equal(downloaded, '南岸');
    await restart(true);
    await click('welcomeLast');
    await wait("el('boardCount').textContent==='2'");
    assert.equal(await title(), '南岸');
    await click('closeProject');
    await recent();
    assert.ok(await run("return el('recoveryInfo').hidden"));
    assert.deepEqual(await names(), ['南岸']);
    await action("el('recents').querySelector('.recent-remove').click()");
    await click('confirmRemove');
    await wait("!el('recents').querySelector('.recent-name')");
    await closeRecent();

    await create('同名岛');
    await create('同名岛');
    await action(
      "el('newBoard').click();el('newName').value='东区';el('nameForm').requestSubmit()",
    );
    await action("window.dispatchEvent(new Event('pagehide'))");
    await wait("el('state').textContent==='草稿已保存'");
    await restart();
    await wait("el('recentDialog').open");
    assert.deepEqual(
      await names(),
      ['同名岛', '同名岛'],
      '切换标签和进入后台都要保存，不能按名字覆盖',
    );
    await open(0);
    await wait("el('boardCount').textContent==='2'");
    await recent();
    await open(1);
    await wait("el('projectTabs').children.length===2 && el('boardCount').textContent==='1'");
    await rename('这次写入会失败');
    await click('closeProject');
    await run(`return (async()=>{
      const put=IDBObjectStore.prototype.put;
      try {
        IDBObjectStore.prototype.put=function(){throw new DOMException('No space','QuotaExceededError')};
        await el('keepDraft').onclick();
      } finally {IDBObjectStore.prototype.put=put}
    })()`);
    assert.ok(
      await run(
        "return el('closeDialog').open && /失败|不足|无法/.test(el('closeInfo').textContent)",
      ),
      '写入失败时保持项目打开，在对话框内说明原因',
    );
    await restart();
    await recent();
    assert.deepEqual(await names(), ['同名岛', '同名岛'], '草稿写入失败后仍可恢复上次的版本');
    for (let i = 2; i > 0; i--) {
      await action("el('recents').querySelector('.recent-remove').click()");
      await click('confirmRemove');
      await wait(`el('recents').querySelectorAll('.recent-name').length===${i - 1}`);
    }
    await click('browserAutosave');
    await wait("!el('browserAutosave').checked");
    await closeRecent();
    await restart();
    assert.equal(await run("return !!document.querySelector('dialog[open]')"), false);
    await recent();
    assert.deepEqual(await names(), []);
    await click('browserAutosave');
    await click('enableAutosave');
    await closeRecent();
    await create('保留草稿');
    await click('closeProject');
    await click('keepDraft');
    await wait("!el('closeDialog').open");
    const fixture = readFileSync(join(__dirname, '../examples/茶桌试摆.mobuild'), 'utf8');
    await run("return el('showWelcome').onclick()");
    await wait("el('welcomeDialog').open");
    await run(`return (async()=>{
      const source=JSON.parse(${JSON.stringify(fixture)});
      for (let i=1;i<=11;i++) {
        source.name='茶室 '+i;
        const data=new DataTransfer();
        data.items.add(new File([JSON.stringify(source)],'茶室.mobuild'));
        await window.ondrop({dataTransfer:data,preventDefault(){}});
        if (el('welcomeDialog').open) throw Error('欢迎页应接受直接拖入的项目');
        el('closeProject').click();
      }
    })()`);
    await restart(true);
    assert.deepEqual(
      await run(
        "return Array.from(el('welcomeRecent').children,b=>b.querySelector('span').textContent)",
      ),
      ['茶室 11', '茶室 10', '茶室 9'],
    );
    await click('welcomeMore');
    await wait("el('recentDialog').open");
    const retained = await names();
    assert.equal(retained.length, 11);
    assert.equal(retained[0], '茶室 11');
    assert.equal(retained[1], '茶室 10');
    assert.ok(
      retained.includes('保留草稿') && !retained.includes('茶室 1'),
      '最近 10 个项目之外保留未下载草稿',
    );
    await open(1);
    await wait("el('state').textContent==='浏览器副本'");
    assert.equal(await title(), retained[1]);
    assert.ok(await run('return MoBuild.task().state.items.length>0'));
    await recent();
    await open(1);
    await wait("el('projectTabs').children.length===2");
    await recent();
    await open(1);
    await recent();
    assert.equal((await names())[0], retained[1], '最近列表切回已有标签时也要更新排序');
    await click('browserAutosave');
    await closeRecent();
    await restart();
    await run(
      `IDBDatabase.prototype.transaction=()=>{throw new DOMException('Disabled','SecurityError')}`,
    );
    await recent();
    assert.ok(
      await run("return !el('browserAutosave').checked && el('browserAutosave').disabled"),
      '浏览器禁用存储时不应提供无效的自动保存开关',
    );
    await closeRecent();
    await click('exampleProject');
    await recent();
    assert.deepEqual(await names(), ['林湾岛'], '禁用存储时仍可打开本页中的副本');
    assert.deepEqual(errors, []);
    console.log(
      '离线页通过首次选择、自动保存、强制关闭恢复、双窗口保护、同名与排序、主动丢弃、下载与存储失败验证',
    );
  } finally {
    page?.destroy();
  }
};
