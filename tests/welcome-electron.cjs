const assert = require('node:assert/strict');
const { mock } = require('node:test');
const { shell } = require('electron');
const offlineEditor = require('./offline-editor.cjs');

async function ready(target) {
  const dialog = await target.webContents.executeJavaScript(`(async()=>{
    for (let i=0;i<150;i++) {
      const id=document.querySelector('dialog[open]')?.id;
      if(id) return id;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
  })()`);
  assert.equal(dialog, 'welcomeDialog', '启动时应先显示欢迎页');
}

async function dismiss(target) {
  await ready(target);
  await target.webContents.executeJavaScript("document.getElementById('welcomeDialog').close()");
}

async function check(target) {
  const { wc, run, click, action, frame, base } = offlineEditor(target);
  await ready(target);
  assert.deepEqual(
    await run(`return [
      el('welcomeVersion').innerText,
      el('buildInfo').innerText.split(' - ').at(-1),
      el('welcomeLast').disabled,
      el('welcomeLinks').querySelectorAll('button:enabled').length
    ]`).then(([version, head, ...rest]) => [version === '1.3-Beta · ' + head, ...rest]),
    [true, true, 2],
  );
  assert.deepEqual(
    await run(`const img = el('welcomeDialog').querySelector('.welcome-cover img');
      const style = getComputedStyle(img);
      return img.decode().then(() => [img.naturalWidth, img.naturalHeight,
        style.objectFit, style.objectPosition, img.clientWidth === img.parentElement.clientWidth,
        img.clientHeight === img.parentElement.clientHeight])`),
    [1980, 792, 'cover', '0% 50%', true, true],
    '欢迎图可解码并铺满封面，裁切时保留左侧',
  );
  const repo = 'https://github.com/PerroVerano/mo-build';
  const feedback = new URL(await run("return el('welcomeFeedback').href"));
  assert.equal(feedback.origin + feedback.pathname, repo + '/issues/new');
  assert.deepEqual([...feedback.searchParams.keys()], ['body']);
  const body = feedback.searchParams.get('body');
  assert.match(body, /想改进什么/);
  assert.match(body, /如何复现/);
  assert.match(body, /莫建 1\.3-Beta/);
  const links = [
    ['GitHub', repo],
    ['软件许可协议', repo + '/blob/main/LICENSE'],
    ['建议反馈', feedback.href],
  ];
  assert.deepEqual(
    await run(`return [...el('welcomeLinks').querySelectorAll('a[target="_blank"]')]
      .filter(a=>a.relList.contains('noopener') && a.relList.contains('noreferrer'))
      .map(a=>[a.innerText,a.href])`),
    links,
  );
  const external = mock.method(shell, 'openExternal', async () => {});
  try {
    const before = wc.getURL();
    for (const i of links.keys()) {
      await action(`el('welcomeLinks').querySelectorAll('a')[${i}].click()`);
      assert.equal(wc.getURL(), before);
      assert.ok(
        await run(
          "return el('welcomeDialog').open && el('welcomeToast').hidden && !el('autosaveDialog').open",
        ),
      );
    }
    await action(`window.open('${repo}/issues/new?body=other', '_blank')`);
    assert.deepEqual(
      external.mock.calls.map((call) => call.arguments[0]),
      links.map(([, url]) => url),
      '只允许在系统浏览器中打开仓库、许可和带固定模板的反馈页',
    );
  } finally {
    external.mock.restore();
  }
  const message = '功能正在建设中，请等待后续更新';
  assert.equal(
    await run(`const links=el('welcomeLinks'), toast=el('welcomeToast'), url=location.href;
      [...links.querySelectorAll('button')].find(b=>b.innerText==='宣传首页').click();
      const box=toast.getBoundingClientRect();
      return el('welcomeDialog').open && !el('autosaveDialog').open && location.href===url &&
        box.height>0 && box.bottom<=links.getBoundingClientRect().top && toast.textContent`),
    message,
    '宣传首页',
  );
  await action("el('welcomeChangelog').focus();el('welcomeChangelog').click()");
  assert.deepEqual(
    await run(`const current=el('releaseTimeline').querySelector('[aria-current="true"]');
      const notes=el('releaseNotes');
      return [el('changelogDialog').matches(':modal'), el('welcomeDialog').open,
        el('welcomeToast').hidden, el('autosaveDialog').open,
        current.innerText, current.querySelector('time').dateTime,
        !!notes.querySelector('li strong'), !!notes.querySelector('li mark')]`),
    [true, true, true, false, '1.3-Beta\n2027 年 1 月 2 日', '2027-01-02', true, true],
  );
  const releases = [
    ['1.3-Beta', '自动对齐两岸', '导入菜单', '帮助我们改进导入器', '波光', '一起规划星球吧！'],
    [
      '1.2-Beta',
      '庭院柚木桥',
      '坡顶',
      '桥下水面',
      '只看剩余',
      '水体生态',
      '瀑布',
      '导入 → 谷地工坊地形',
    ],
    ['1.1-Beta', '核对实景', '木桥', '木坡道', '谷地工坊', '建议反馈'],
    ['1.0.1-Beta', '山体内角'],
    ['1.0-Beta', '36 张小栖地图纸'],
  ];
  assert.equal(await run("return el('releaseTimeline').childElementCount"), releases.length);
  for (const [index, [version, ...topics]] of releases.entries()) {
    if (index) await action(`el('releaseTimeline').children[${index}].click()`);
    const [selected, shown, notes] = await run(`return [
      el('releaseTimeline').querySelector('[aria-current="true"]').innerText,
      el('releaseNotes').firstElementChild.dataset.version, el('releaseNotes').innerText]`);
    assert.equal(selected, version + '\n2027 年 1 月 2 日', '同日发布的版本从新到旧排列');
    assert.equal(shown, version);
    for (const topic of topics) assert.ok(notes.includes(topic), version + ' 应包含 ' + topic);
  }
  await action("el('changelogDialog').requestClose()");
  assert.ok(
    await run("return el('welcomeDialog').open && document.activeElement===el('welcomeChangelog')"),
    '关闭更新日志后焦点回到欢迎页入口',
  );
  await click('welcomeChangelog');
  assert.equal(
    await run("return el('releaseNotes').firstElementChild.dataset.version"),
    '1.3-Beta',
    '重开更新日志默认显示最新版本',
  );
  for (const type of ['mouseDown', 'mouseUp'])
    wc.sendInputEvent({ type, x: 12, y: 120, button: 'left', clickCount: 1 });
  await frame();
  assert.ok(
    await run("return !el('changelogDialog').open && el('welcomeDialog').open"),
    '点击更新日志外侧只关闭上层弹窗',
  );
  assert.ok(
    await run(`const rect = id=>el(id).getBoundingClientRect();
    const d=rect('welcomeDialog');
    return Math.abs(d.x*2+d.width-innerWidth)<2 && Math.abs(d.y*2+d.height-innerHeight)<2 &&
      Math.abs(rect('welcomeLast').x-rect('welcomeBlank').x)<1 &&
      Math.abs(rect('welcomeOpen').x-rect('welcomeExample').x)<1 &&
      el('welcomeDialog').scrollHeight<=el('welcomeDialog').clientHeight+1`),
  );
  for (const type of ['mouseDown', 'mouseUp'])
    wc.sendInputEvent({ type, x: 12, y: 120, button: 'left', clickCount: 1 });
  await frame();
  assert.equal(await run("return el('welcomeDialog').open"), false, '点击遮罩关闭欢迎页');
  const before = await base();
  await run("return el('showWelcome').onclick()");
  assert.ok(await run("return el('welcomeToast').hidden"), '重开欢迎页不保留上次提示');
  await click('welcomeRandom');
  assert.ok(await run("return el('projectDialog').open && el('randomOption').checked"));
  assert.ok(
    await run(`const image=el('randomPreview').toDataURL();
    el('rerollTerrain').click();
    return image !== el('randomPreview').toDataURL()`),
  );
  await action("el('projectDialog').close()");
  await run("return el('showWelcome').onclick()");
  await click('welcomeImport');
  assert.ok(await run("return el('importOption').checked && el('createProject').disabled"));
  await action("el('projectDialog').close()");
  await run("return el('showWelcome').onclick()");
  await click('welcomeBlank');
  assert.ok(await run("return el('projectForm').elements.template.value==='blank'"));
  await action("el('projectDialog').close()");
  assert.equal(await base(), before, '取消新建不改变当前蓝图');
  await run("return el('showWelcome').onclick()");
  await action("el('welcomeDialog').requestClose()");
  assert.equal(await run("return !!document.querySelector('dialog[open]')"), false);
}

module.exports = { check, ready, dismiss };
