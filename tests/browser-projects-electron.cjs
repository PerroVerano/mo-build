const assert = require('node:assert/strict');
const { once } = require('node:events');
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
  const expectWelcome = async () => {
    await wait("document.querySelector('dialog[open]')");
    assert.deepEqual(
      await run("return Array.from(document.querySelectorAll('dialog[open]'), d=>d.id)"),
      ['welcomeDialog'],
      '启动和刷新时只显示欢迎页，即使有中断的草稿',
    );
  };
  const clickBackdrop = async () => {
    for (const type of ['mouseDown', 'mouseUp'])
      page.webContents.sendInputEvent({ type, x: 12, y: 120, button: 'left', clickCount: 1 });
    await wait("!el('welcomeDialog').open");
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
    await expectWelcome();
    // Intercept every attempted download, including accidental ones from shortcuts.
    await run(`
      window.downloads = [];
      const blobs = new Map(), create = URL.createObjectURL;
      URL.createObjectURL = blob => {
        const url = create.call(URL, blob);
        blobs.set(url, blob);
        return url;
      };
      HTMLAnchorElement.prototype.click = function() {
        downloads.push({name:this.download, blob:blobs.get(this.href)});
        URL.revokeObjectURL(this.href);
      };
    `);
    if (!keepWelcome) await action("el('welcomeDialog').requestClose()");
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
  const shortcut = (modifiers) =>
    run(`return !el('stage').dispatchEvent(new KeyboardEvent('keydown',
    {key:'s',bubbles:true,cancelable:true,...${JSON.stringify(modifiers)}}))`);
  const modified = () => run("return !!document.querySelector('.project-tab.current.modified')");
  const withoutSpace = (id) =>
    run(`return (async()=>{
      const put=IDBObjectStore.prototype.put;
      try {
        IDBObjectStore.prototype.put=function(){throw new DOMException('No space','QuotaExceededError')};
        return await el('${id}').onclick();
      } finally {IDBObjectStore.prototype.put=put}
    })()`);
  try {
    await restart(true);
    await clickBackdrop();
    await wait("el('autosaveDialog').open");
    await restart(true);
    assert.ok(await run("return !el('recentProjects').hidden"), '离线页也要提供最近打开');
    page.setContentSize(320, 520);
    await click('welcomeChangelog');
    assert.ok(
      await run(`const notes=el('releaseNotes'), timeline=el('releaseTimeline');
        const top=()=>timeline.firstElementChild.getBoundingClientRect().top;
        const before=top();
        notes.scrollTop=notes.scrollHeight;
        return notes.scrollTop>0 && top()===before && !el('autosaveDialog').open &&
          timeline.scrollWidth<=timeline.clientWidth && notes.scrollWidth<=notes.clientWidth &&
          timeline.getBoundingClientRect().right<=notes.getBoundingClientRect().left`),
      '窄窗口下时间线与正文并排，正文独立滚动',
    );
    await action("el('changelogDialog').querySelector('[data-dismiss]').click()");
    await click('welcomeChangelog');
    assert.equal(await run("return el('releaseNotes').scrollTop"), 0);
    await action("el('changelogDialog').requestClose()");
    page.setContentSize(1360, 830);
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
    await click('exampleProject');
    await rename('手动保存');
    assert.ok(await shortcut({ ctrlKey: true }));
    await wait("el('state').textContent==='已保存到浏览器'");
    await rename('第二次保存');
    assert.ok(await shortcut({ metaKey: true }));
    await wait("el('state').textContent==='已保存到浏览器'");
    assert.equal(await modified(), false);
    await recent();
    assert.deepEqual(await names(), ['第二次保存'], '手动保存应更新同一个副本');
    assert.equal(await run("return el('browserAutosave').checked"), false);
    await closeRecent();
    await rename('关闭时保存');
    await click('closeProject');
    await click('saveClose');
    await wait("el('boardCount').textContent==='1'");
    assert.equal(await run('return downloads.length'), 0);
    await restart(true);
    await click('welcomeLast');
    await wait("el('boardCount').textContent==='2'");
    assert.equal(await title(), '关闭时保存');
    await rename('只导出');
    await click('exportButton');
    assert.ok(
      await run(`return el('exportMenu').matches(':popover-open') &&
      el('exportProject').offsetWidth && el('exportImage').offsetWidth &&
      el('exportSelected').hidden && !downloads.length`),
    );
    await click('exportProject');
    assert.deepEqual(
      await run(`return (async()=>{
      const [{name,blob}]=downloads;
      const data=JSON.parse(await blob.text());
      return [downloads.length,name,data.name,data.boards.length,el('exportMenu').matches(':popover-open')];
    })()`),
      [1, '只导出.mobuild', '只导出', 2, false],
    );
    assert.ok(await modified(), '导出不改变本地保存状态');
    assert.ok(await shortcut({ ctrlKey: true, shiftKey: true }));
    await wait("el('exportMenu').matches(':popover-open')");
    await click('exportImage');
    await wait('downloads.length===2');
    assert.equal(await run('return downloads[1].blob.type'), 'image/png');
    await action("el('instances').firstElementChild.click()");
    page.setContentSize(320, 520);
    await click('exportButton');
    assert.ok(
      await run(`const menu=el('exportMenu'), bounds=menu.getBoundingClientRect();
        return el('exportSelected').offsetWidth && bounds.left>=0 && bounds.right<=innerWidth &&
          [...menu.children].every(button=>button.scrollWidth<=button.clientWidth+1)`),
      '窄屏完整显示项目、PNG 快捷键与所选组件',
    );
    await click('exportSelected');
    page.setContentSize(1360, 830);
    assert.match(await run('return downloads[2].name'), /\.mopart$/);
    await click('closeProject');
    await click('discardClose');
    await recent();
    assert.deepEqual(await names(), ['关闭时保存'], '导出不覆盖浏览器中的手动存档');
    await action("el('recents').querySelector('.recent-remove').click()");
    await click('confirmRemove');
    await wait("!el('recents').querySelector('.recent-name')");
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
      '自动保存草稿仍应保留修改标记',
    );
    const sibling = openStandalone();
    try {
      await sibling.loadFile(join(__dirname, '../dist/莫建.html'));
      sibling.webContents.setBackgroundThrottling(false);
      const other = offlineEditor(sibling);
      await require('./welcome-electron.cjs').ready(sibling);
      await other.action("el('welcomeDialog').requestClose()");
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
    await restart(true);
    assert.deepEqual(
      await run(`const row=el('welcomeRecent').firstElementChild;
        return [row.querySelector('span').textContent, row.querySelector('small').textContent]`),
      ['河港新城', '草稿'],
    );
    await click('welcomeBlank');
    assert.ok(await run("return el('projectDialog').open && !el('recentDialog').open"));
    await action("el('projectDialog').requestClose()");
    await run("return el('showWelcome').onclick()");
    await action("el('welcomeDialog').requestClose()");
    assert.ok(await run("return !el('recentDialog').open"), '手动重开欢迎页不重复触发启动提示');

    const loaded = once(page.webContents, 'did-finish-load');
    page.webContents.reload();
    await loaded;
    await expectWelcome();
    await click('welcomeLast');
    await wait("el('boardCount').textContent==='2'");
    assert.equal(await title(), '河港新城');
    assert.ok(await modified());
    assert.ok(
      await run("return !document.querySelector('dialog[open]')"),
      '直接打开草稿不再弹恢复列表',
    );
    await restart(true);
    await clickBackdrop();
    await wait("el('recentDialog').open && !el('recoveryInfo').hidden");
    assert.equal(await run("return el('recentTitle').textContent"), '恢复上次编辑');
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
    assert.equal(await withoutSpace('save'), false);
    assert.equal(
      await run("return el('state').textContent"),
      '保存失败',
      '已有草稿不能掩盖手动保存失败',
    );
    assert.ok(await modified());
    await recent();
    assert.ok(
      await run("return !!el('recents').querySelector('.recent-open strong')"),
      '保存失败需保留草稿',
    );
    await closeRecent();
    await click('menuSave');
    await wait("el('state').textContent==='已保存到浏览器'");
    assert.equal(await run('return downloads.length'), 0);
    await restart(true);
    await click('welcomeLast');
    await wait("el('boardCount').textContent==='2'");
    assert.equal(await title(), '南岸');
    await rename('放弃这次修改');
    await recent();
    assert.deepEqual(await names(), ['放弃这次修改']);
    await closeRecent();
    await click('closeProject');
    await click('discardClose');
    await wait("!el('closeDialog').open");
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
    await withoutSpace('keepDraft');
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
    await create('保留手动存档');
    assert.ok(await run("return el('save').onclick()"));
    await click('closeProject');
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
    assert.equal(retained.length, 12);
    assert.equal(retained[0], '茶室 11');
    assert.equal(retained[1], '茶室 10');
    assert.ok(
      retained.includes('保留草稿') &&
        retained.includes('保留手动存档') &&
        !retained.includes('茶室 1'),
      '最近 10 个项目之外保留手动存档和草稿',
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
    await closeRecent();
    await rename('无法保存');
    await click('closeProject');
    await click('saveClose');
    await wait("el('state').textContent==='保存失败'");
    assert.ok(await modified());
    assert.equal(await title(), '无法保存');
    assert.equal(await run('return downloads.length'), 0, '存储失败不能擅自下载');
    await click('exportButton');
    await click('exportProject');
    assert.equal(await run('return downloads[0].name'), '无法保存.mobuild');
    assert.ok(await modified());
    assert.deepEqual(errors, []);
    console.log(
      '离线页通过手动保存、导出菜单、自动保存、强制关闭恢复、双窗口保护、同名与排序、主动丢弃及存储失败验证',
    );
  } finally {
    page?.destroy();
  }
};
