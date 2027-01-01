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
    ]`).then(([version, head, ...rest]) => [version === '1.0-Beta · ' + head, ...rest]),
    [true, true, 3],
  );
  const repo = 'https://github.com/PerroVerano/mo-build';
  const links = [
    ['GitHub', repo],
    ['软件许可协议', repo + '/blob/main/LICENSE'],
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
      assert.ok(await run("return el('welcomeDialog').open && el('welcomeToast').hidden"));
    }
    await action(`window.open('${repo}/issues', '_blank')`);
    assert.deepEqual(
      external.mock.calls.map((call) => call.arguments[0]),
      links.map(([, url]) => url),
      '只允许在系统浏览器中打开仓库和 LICENSE',
    );
  } finally {
    external.mock.restore();
  }
  const message = '功能正在建设中，请等待后续更新';
  for (const name of ['更新日志', '建议反馈', '宣传首页']) {
    assert.equal(
      await run(`const links=el('welcomeLinks'), toast=el('welcomeToast'), url=location.href;
        const button=[...links.querySelectorAll('button')].find(b=>b.innerText===${JSON.stringify(name)});
        button.click();
        const box=toast.getBoundingClientRect();
        return el('welcomeDialog').open && !el('autosaveDialog').open && location.href===url &&
          box.height>0 && box.bottom<=links.getBoundingClientRect().top && toast.textContent`),
      message,
      name,
    );
  }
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
