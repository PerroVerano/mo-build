const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

function controls(run) {
  const frame = () =>
    run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  async function click(selector) {
    await run('document.querySelector(' + JSON.stringify(selector) + ').click()');
    await frame();
  }
  const type = (id, value) =>
    run(`(()=>{
    const input = document.getElementById(${JSON.stringify(id)});
    input.value=${JSON.stringify(value)};
    input.dispatchEvent(new Event("input",{bubbles:true}));
  })()`);
  const key = (key, mods = {}, target = 'document.activeElement') =>
    run(`${target}.dispatchEvent(
    new KeyboardEvent('keydown',${JSON.stringify({ key, ...mods, bubbles: true, cancelable: true })}))`);
  const appearance = () =>
    run(`['scheme','tone','density'].map(k=>document.documentElement.dataset[k])`);
  return { click, type, frame, key, appearance };
}

async function checkAgentBadges(run, click) {
  await click('#agentButton');
  const badges = await run(`['.version-badge', '.beta-badge'].map(selector => {
    const badge = document.querySelector('#agentTitle ' + selector);
    const sample = document.querySelector('#projectForm ' + selector);
    const style = getComputedStyle(badge), reference = getComputedStyle(sample);
    const matches = ['fontSize', 'fontWeight', 'lineHeight', 'color', 'backgroundColor', 'border']
      .every(key => style[key] === reference[key]);
    const box = badge.getBoundingClientRect();
    const close = document.getElementById('closeAgent').getBoundingClientRect();
    return matches && box.width > 0 && box.right < close.left && badge.textContent;
  })`);
  assert.deepEqual(badges, ['V1', 'BETA'], 'AI 方案标题标签应与导入地形样式一致并避开关闭按钮');
  await click('#closeAgent');
}

async function layoutChecks(openWindow) {
  const win = await openWindow({ show: false });
  try {
    await require('./welcome-electron.cjs').dismiss(win);
    win.webContents.setBackgroundThrottling(false);
    win.setContentSize(1360, 800);
    const run = (code) => win.webContents.executeJavaScript(code, true);
    const { click, key, frame, type } = controls(run);
    const visible = (selector) =>
      run(
        'document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect().width>0',
      );
    const base = () => run('window.MoBuild.task().reply.base');
    const current = () => run("document.getElementById('nextAction').textContent");
    const command = async (query) => {
      await click('#openCommands');
      await type('commandQuery', query);
      await key('Enter');
      await frame();
    };
    const libraryHeight = () => run("document.getElementById('libraryContents').clientHeight");
    await frame();
    assert.equal(await run("document.querySelector('.brand h1').innerText"), '莫建 MoBuild');
    const notice = await run("document.querySelector('#workspaceNotice').innerText");
    assert.match(notice, /页面加载后可离线使用/);
    assert.match(notice, /项目保存在本地，生成物品库时需要联网/);
    assert.match(notice, /导入包可能含有敏感信息，请勿分享给他人！/);
    assert.ok(await visible('#agentButton .beta-badge'));
    await checkAgentBadges(run, click);
    assert.ok(await visible('footer #buildInfo'));
    await click('#exampleProject');
    const original = await base();
    const height = await libraryHeight();
    assert.ok(height >= 300, '示例项目应能看到多行组件');
    await click('#expandLibrary');
    assert.ok((await libraryHeight()) > height);
    await click('#activeLayer');
    assert.ok(await visible('#layerList'));
    await command('已放置组件');
    assert.equal(await run('document.activeElement.id'), 'placedTab');
    assert.ok(await visible('#instances'));
    await key('ArrowLeft', {}, 'document.getElementById("placedTab")');
    assert.equal(await run('document.activeElement.id'), 'layersTab');
    assert.ok(await visible('#layerList'));
    await click('#placedTab');
    await command('当前图层');
    assert.ok(await visible('#layerList'));
    assert.ok(await key('Tab', {}, 'document.getElementById("fit")'), '在按钮上按 Tab 应继续导航');

    await click('#viewTab');
    await click('#grid2');
    assert.ok(await run("!document.getElementById('toggleGrid').classList.contains('on')"));
    await click('#toggleGrid');
    assert.ok(await run("document.getElementById('grid2').checked"));
    await key('ArrowLeft', {}, 'document.getElementById("viewTab")');
    assert.equal(await run('document.activeElement.id'), 'editTab');
    await click('#layers button:nth-child(3)');
    await click('#altitude');
    await click('#swatches button:nth-child(5)');
    assert.equal(await current(), '设为第 5 层');
    assert.ok(await run("!document.querySelector('#buildActions .on')"));
    await key('e', {}, 'document.body');
    await frame();
    assert.equal(await current(), '恢复原高度');
    assert.ok(await run("!document.querySelector('#buildActions .on,#altitude.on,#swatches .on')"));
    await click('#buildActions button:first-child');
    assert.equal(await current(), '升高一层');
    assert.ok(!(await visible('#swatches')));
    await click('#layers button:nth-child(2)');
    await click('#surfaces button:nth-child(2)');
    assert.equal(await run("document.querySelector('#buildActions .on').textContent"), '盖印花');
    await key('e', {}, 'document.body');
    assert.equal(await current(), '擦除印花');
    const actionsTop = () =>
      run("document.getElementById('buildActions').getBoundingClientRect().top");
    const actionY = await actionsTop();
    for (const index of [3, 4]) {
      await click('#buildActions button:nth-child(' + index + ')');
      assert.equal(await actionsTop(), actionY, '修边和移动物品的入口应留在原位');
      assert.ok(await visible('#surfaces'));
    }
    await click('#surfaces button:first-child');
    await run("document.querySelector('#swatches button').focus()");
    await click('#swatches button');
    assert.ok(await run("document.activeElement.matches('#swatches button.on')"));

    await click('#menu');
    assert.ok(!(await visible('#drawer')));
    await click('#toggleLoads');
    assert.ok(await visible('#loadDetails'), '从收起的属性面板打开负荷应直接显示明细');
    await click('#toggleLoads');
    win.setContentSize(1120, 600);
    await frame();
    const swatches = () => run("document.getElementById('swatches').getBoundingClientRect().top");
    const top = await swatches();
    assert.ok(
      await run(
        "document.getElementById('swatches').getBoundingClientRect().bottom <= document.getElementById('construction').getBoundingClientRect().bottom",
      ),
      '小屏窗口应完整显示常用铺装',
    );
    await click('#checks summary');
    assert.equal(await swatches(), top, '展开检查不应推走当前工具');
    await click('#checks summary');
    await click('#layers button:first-child');
    await run("document.getElementById('construction').scrollTop=1000");
    await frame();
    assert.ok(
      await run(`(()=>{
      const el = document.getElementById('layers').children[2], r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    })()`),
      '滚动物品库时仍可切换模式',
    );
    await click('#catalogue button:nth-child(3)');
    assert.ok(
      await run(
        "document.getElementById('itemSelection').getBoundingClientRect().top >= document.getElementById('layers').getBoundingClientRect().bottom",
      ),
      '选中物品后操作区应出现在模式下方',
    );
    await click('#cancelItem');
    await click('#menu');
    await command('原地形');
    assert.equal(await run('document.activeElement.id'), 'original');
    await click('#footTool');
    assert.ok(await visible('#construction'));
    await click('#menu');
    await command('岛建工具');
    assert.equal(await run('document.activeElement.id'), 'editTab');
    await click('#layers button:nth-child(2)');

    win.setContentSize(1360, 800);
    await frame();
    await click('#modes button:last-child');
    assert.ok(await visible('#viewPanel'));
    await click('#quick3 button:nth-child(4)');
    assert.ok(await visible('#altitude'));
    await click('#pens3 button:nth-child(4)');
    assert.equal(await current(), '恢复原高度');
    await click('#orbitMode');
    assert.ok(await visible('#viewPanel'));
    await click('#modes button:first-child');
    assert.ok(await visible('#construction'));
    await click('#viewTab');
    await click('#modes button:last-child');
    assert.ok(await visible('#viewPanel'));
    await click('#quick3 button:nth-child(3)');
    assert.ok(await visible('#construction'));
    await click('#modes button:first-child');
    assert.ok(await visible('#canvasOptions'), '返回二维时应保留之前的画布设置页');
    await click('#editTab');
    await click('#layers button:nth-child(2)');

    // Reopening the dock before pointerup would translate the canvas under the
    // pointer. A click with slight movement must still select without dragging.
    await key('F7', {}, 'document.body');
    await frame();
    assert.ok(!(await visible('#libraryContents')));
    await click('#toggleProjects');
    await click('#goTo');
    await run(
      "document.getElementById('jumpX').value=380;document.getElementById('jumpZ').value=265;document.getElementById('jumpForm').requestSubmit()",
    );
    await frame();
    const [x, y] = await run(
      `(()=>{const b=document.getElementById("board").getBoundingClientRect();return [Math.round(b.left+(b.width+30)/2),Math.round(b.top+(b.height+22)/2)]})()`,
    );
    const mouse = (type, x) =>
      win.webContents.sendInputEvent({
        type,
        x,
        y,
        button: 'left',
        clickCount: 1,
        modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [],
      });
    mouse('mouseDown', x);
    await frame();
    assert.ok(!(await visible('#projectDock')));
    mouse('mouseMove', x + 1);
    mouse('mouseUp', x + 1);
    await frame();
    assert.ok(await visible('#movePart'), '展开图层后从画布选中组件应直接显示操作');
    assert.ok(await visible('#copyPart'));
    assert.ok(!(await visible('#partInspector')));
    assert.equal(await base(), original);
  } finally {
    win.destroy();
  }
}

module.exports = async ({ win, run, files, openWindow }) => {
  await layoutChecks(openWindow);
  const { click, type, frame, key, appearance } = controls(run);
  const base = () => run('window.MoBuild.task().reply.base');
  const before = await base();
  // Keyboard users can operate the inspector without activating the canvas.
  await click('#viewTab');
  await run('document.getElementById("relief").focus()');
  assert.equal(await run('document.activeElement.id'), 'relief');
  assert.ok(await key(' '), '空格应交给当前勾选框');
  assert.ok(await run('!document.getElementById("stage").classList.contains("hand")'));
  await click('#editTab');
  await run('document.getElementById("stage").focus()');
  assert.equal(await key(' '), false);
  assert.ok(await run('document.getElementById("stage").classList.contains("hand")'));
  await run('window.dispatchEvent(new KeyboardEvent("keyup",{key:" "}))');
  const tiles = () =>
    run(`[...document.querySelectorAll('#builtins .part-tile')].map(n=>n.offsetTop)`);
  const initial = await tiles();
  assert.equal(initial[0], initial[1]);
  assert.ok(await run('!!document.getElementById("libraryList")'), '组件库应提供列表模式');
  await click('#libraryList');
  const list = await tiles();
  assert.ok(list.length === 2 && list[0] < list[1]);
  assert.ok(
    await run(
      'document.querySelector(".library-scroll").scrollWidth<=document.querySelector(".library-scroll").clientWidth',
    ),
  );
  await key('F1');
  await type('helpSearch', '瀑布');
  assert.match(await run('document.getElementById("helpContent").textContent'), /瀑布口/);
  assert.equal(await run('document.querySelector("#helpContent mark")?.textContent'), '瀑布');
  await type('helpSearch', '没有这个检索项');
  assert.ok(await run('!document.getElementById("helpEmpty").hidden'));
  await click('#helpClear');
  await key('ArrowDown');
  assert.match(await run('document.getElementById("helpHeading").textContent'), /导入/);
  await click('#close');
  await click('#shortcuts');
  await type('helpSearch', '旋转组件');
  const bindings = () =>
    run('[...document.querySelectorAll("#helpContent kbd")].map(k=>k.textContent)');
  assert.deepEqual(await bindings(), ['E', 'R']);
  await type('helpSearch', '放置组件和小栖地');
  assert.deepEqual(await bindings(), ['F', 'Enter']);
  await key('Escape');
  assert.ok(
    await run(
      'document.getElementById("about").open && !document.getElementById("helpSearch").value',
    ),
  );
  await click('#close');
  await run("document.getElementById('pageActions').focus()");
  await key('ArrowDown');
  await frame();
  assert.equal(await run('document.activeElement.id'), 'menuNew');
  await key('ArrowUp');
  assert.equal(await run('document.activeElement.id'), 'closeProject');
  await key('Escape');
  assert.equal(await run('document.activeElement.id'), 'pageActions');
  await key('k', { ctrlKey: true });
  await type('commandQuery', '画圆');
  assert.match(
    await run('document.querySelector("#commandList [aria-selected=true]").textContent'),
    /圆形/,
  );
  await key('Enter', { isComposing: true });
  assert.ok(await run('document.getElementById("commandDialog").open'));
  await type('commandQuery', '图层');
  await key('ArrowDown');
  assert.match(
    await run('document.querySelector("#commandList [aria-selected=true]").textContent'),
    /图层面板/,
  );
  await type('commandQuery', 'abcd没有这项');
  await key('Enter');
  assert.ok(
    await run(
      'document.getElementById("commandDialog").open && !document.getElementById("commandEmpty").hidden',
    ),
  );
  await type('commandQuery', '主题');
  await key('Enter');
  await frame();
  assert.ok(await run('document.getElementById("themeDialog").open'));
  await click('[name=appearance][value=light]');
  await click('#toneOptions [value=sand]');
  await click('#densityOptions [value=compact]');
  assert.deepEqual(await appearance(), ['light', 'sand', 'compact']);
  await click('#themeDialog [data-dismiss]');
  assert.deepEqual(await appearance(), ['dark', 'slate', 'standard']);

  win.webContents.send('workbench:command', 'appearance');
  await frame();
  await type('accentText', 'ABC');
  await click('#toneOptions [value=graphite]');
  assert.ok(
    await run(
      'document.getElementById("applyTheme").disabled && document.getElementById("exportTheme").disabled',
    ),
  );
  await type('accentText', 'A012b9');
  assert.equal(await run('document.getElementById("accentPicker").value'), '#a012b9');
  const loadTheme = (text) =>
    run(`(async()=>{
    const data=new DataTransfer(), input=document.getElementById('themeFile');
    data.items.add(new File([${JSON.stringify(text)}],'测试.json'));
    input.files=data.files;
    await input.onchange();
    return document.getElementById('themeMessage').textContent;
  })()`);
  const example = readFileSync(join(__dirname, '../examples/暖沙主题.json'), 'utf8');
  assert.match(await loadTheme(example), /预览/);
  assert.match(await loadTheme('{"format":"mobuild.theme/1","css":"body{}"}'), /不支持/);
  assert.match(await loadTheme(' '.repeat(8193)), /8 KB/);
  assert.equal(await run('document.getElementById("accentPicker").value'), '#db6932');
  await run('document.getElementById("exportTheme").onclick()');
  assert.deepEqual(
    JSON.parse(readFileSync(files.get('莫建-主题.json'), 'utf8')),
    JSON.parse(example),
  );
  assert.equal(await run('localStorage.getItem("mobuild.theme")'), null);
  await run('document.getElementById("themeDialog").requestClose()');
  await frame();
  assert.deepEqual(await appearance(), ['dark', 'slate', 'standard']);

  await key(',', { metaKey: true });
  await click('[name=appearance][value=light]');
  await click('#accentOptions button:nth-child(2)');
  await click('#applyTheme');
  assert.equal(await run('JSON.parse(localStorage.getItem("mobuild.theme")).appearance'), 'light');
  await checkAgentBadges(run, click);
  const reopened = await openWindow({ show: false });
  await require('./welcome-electron.cjs').dismiss(reopened);
  try {
    assert.equal(
      await reopened.webContents.executeJavaScript('document.documentElement.dataset.scheme'),
      'light',
    );
    assert.equal(
      await reopened.webContents.executeJavaScript(
        'document.getElementById("libraryList").getAttribute("aria-pressed")',
      ),
      'true',
    );
  } finally {
    reopened.destroy();
  }
  await click('#appearance');
  await click('#resetTheme');
  await click('#applyTheme');
  await click('#libraryList');
  assert.deepEqual(await tiles(), initial);
  assert.deepEqual(await appearance(), ['dark', 'slate', 'standard']);
  assert.equal(await base(), before);
  assert.ok(
    await run(
      'document.getElementById("undo").disabled && !document.getElementById("state").classList.contains("dirty")',
    ),
  );
};

module.exports.splitter = async ({ run, frame, mouse }) => {
  const dock = () => run('document.getElementById("projectDock").offsetWidth');
  const left = await run('document.getElementById("projectDock").offsetLeft');
  const width = await dock();
  // After resizing, the original pointer position is over a draggable
  // layer. A native drag would take the mouse away from this hidden window.
  await run(`window.panelDrag=event=>{
    event.preventDefault();
    event.stopPropagation();
    window.panelDragged=true;
  };
  document.addEventListener('dragstart',window.panelDrag,true);`);
  mouse('mouseDown', left + width, 200);
  mouse('mouseMove', left + 330, 200);
  mouse('mouseUp', left + 330, 200);
  await frame();
  assert.ok(
    await run(
      "document.removeEventListener('dragstart',window.panelDrag,true); !window.panelDragged",
    ),
    '拖动分隔条不应开始拖动图层',
  );
  assert.equal(await dock(), 330);
  assert.equal(await run('localStorage.getItem("mobuild.dock-width")'), '330');
  const { key } = controls(run);
  await key('ArrowLeft', {}, 'document.getElementById("dockSplitter")');
  assert.equal(await dock(), 318);
  await key('Enter', {}, 'document.getElementById("dockSplitter")');
  assert.equal(await dock(), width);
  assert.equal(await run('localStorage.getItem("mobuild.dock-width")'), null);
};

module.exports.images = async (win, projectImage) => {
  const run = (code) => win.webContents.executeJavaScript(code, true);
  const { click, type, key } = controls(run);
  const shot = (name) => projectImage(name, 'MOBUILD_WORKSPACE_IMAGES', win);
  await shot('工作区');
  await click('#help');
  await shot('操作指南');
  await click('#close');
  await click('#shortcuts');
  await shot('快捷键');
  await click('#close');
  await click('#openCommands');
  await type('commandQuery', '图层');
  await shot('查找命令');
  await click('#commandDialog [data-dismiss]');
  await click('#appearance');
  await shot('外观与主题');
  await click('[name=appearance][value=light]');
  await click('#accentOptions button:nth-child(2)');
  await click('#applyTheme');
  await shot('浅色工作区');
  await click('#appearance');
  await click('#resetTheme');
  await click('#applyTheme');
  await click('#exampleProject');
  await shot('林湾岛');
  await click('#viewTab');
  await shot('画布设置');
  await click('#editTab');
  await click('#placedTab');
  await click('#instances button:nth-child(2)');
  await shot('已放置组件');
  await key('Escape', {}, 'document.body');
  await click('#layersTab');
  await click('#libraryList');
  await click('#appearance');
  await click('#densityOptions [value=compact]');
  await click('#toneOptions [value=sand]');
  await click('#accentOptions [value="#f28b6c"]');
  await click('#applyTheme');
  await shot('紧凑列表');
};

module.exports.offline = async (win) => {
  const run = (code) => win.webContents.executeJavaScript(code, true);
  const { click, frame, key } = controls(run);
  const original = win.getContentSize();
  const fit = async (width) => {
    win.setContentSize(width, 650);
    assert.equal(
      await run(`(async()=>{
      for (let i=0;i<60&&innerWidth!==${width};i++) await new Promise(resolve=>requestAnimationFrame(resolve));
      return innerWidth;
    })()`),
      width,
    );
    await frame();
  };
  const overflow = (...selectors) =>
    run(`${JSON.stringify(selectors)}.filter(selector=>{
    const el=document.querySelector(selector), r=el.getBoundingClientRect();
    return r.left < -1 || r.right>innerWidth+1 || !r.width || el.scrollWidth>el.clientWidth+1;
  })`);
  for (const width of [320, 375, 480, 650, 760, 1024]) {
    await fit(width);
    if (width === 320) await checkAgentBadges(run, click);
    const notice = await run(`(()=>{
      const bar=document.getElementById('workspaceNotice'), box=bar.getBoundingClientRect();
      const text=bar.querySelector('p');
      return {
        pinned: box.top===0 && box.width===innerWidth && box.height>0 &&
          box.bottom===document.querySelector('header').getBoundingClientRect().top,
        single: text.offsetHeight<=box.height && !bar.querySelector('button') &&
          bar.querySelectorAll('p:not([aria-hidden])').length===1,
        clipped: text.offsetWidth>text.parentElement.clientWidth,
        scrolling: text.getAnimations().length>0,
      };
    })()`);
    assert.ok(notice.pinned && notice.single, '工具栏上方常驻单行提示 ' + width);
    assert.equal(notice.scrolling, notice.clipped, '提示文字放不下时才滚动 ' + width);
    assert.ok(
      await run(`(()=>{
      const scale=document.getElementById('mapScale').getBoundingClientRect();
      const zoom=document.getElementById('zoom').getBoundingClientRect();
      return scale.width>0 && (scale.right<=zoom.left || scale.bottom<=zoom.top);
    })()`),
      '比例尺应避开缩放工具 ' + width,
    );
    assert.deepEqual(
      await overflow('header', 'footer', '#utilities', '#help', '#menu', '#openCommands'),
      [],
      '窄窗口工具栏 ' + width,
    );
    await click('#help');
    assert.deepEqual(
      await overflow('#about', '#helpSearch', '#helpContent', '#close'),
      [],
      '帮助 ' + width,
    );
    await click('#close');
    await click('#appearance');
    assert.deepEqual(
      await overflow('#themeDialog', '#accentText', '#applyTheme'),
      [],
      '主题 ' + width,
    );
    await click('#themeDialog [data-dismiss]');
    await click('#openCommands');
    assert.deepEqual(
      await overflow('#commandDialog', '#commandList', '#commandQuery'),
      [],
      '命令 ' + width,
    );
    await click('#commandDialog [data-dismiss]');
  }
  await fit(480);
  await click('#toggleProjects');
  await click('#menu');
  assert.ok(
    await run(
      '!document.getElementById("projectDock").offsetWidth && document.getElementById("drawer").offsetWidth > 0',
    ),
  );
  await click('#toggleProjects');
  assert.ok(
    await run(
      'document.getElementById("projectDock").offsetWidth>0 && !document.getElementById("drawer").offsetWidth',
    ),
  );
  await key('Escape', {}, 'document.body');
  assert.ok(await run('!document.getElementById("projectDock").offsetWidth'));
  for (const width of [320, 480, 760]) {
    await fit(width);
    await click('#toggleProjects');
    await click('#builtins .part-tile button:first-child');
    assert.deepEqual(
      await overflow(
        '#drawer',
        '#partInspector',
        '#partX',
        '#partCover',
        '#confirmPart',
        '#cancelPart',
      ),
      [],
      '放置组件 ' + width,
    );
    assert.ok(
      await run(
        "document.getElementById('board').offsetWidth===innerWidth && document.getElementById('board').offsetHeight>=innerHeight*0.4",
      ),
      '窄窗口放置时保留画布宽度',
    );
    assert.ok(
      await run(`(()=>{
      const drawer=document.getElementById('drawer');
      const rect=id=>document.getElementById(id).getBoundingClientRect();
      if (rect('partAngle').right > rect('lowerPart').left ||
        rect('rotatePart').bottom > document.querySelector('.confirm-place').getBoundingClientRect().top) return false;
      drawer.scrollTop=drawer.scrollHeight;
      return rect('partCover').bottom<=document.querySelector('.confirm-place').getBoundingClientRect().top && rect('cancelPart').bottom<=innerHeight;
    })()`),
      '能滚动至覆盖选项并看见确认栏',
    );
    await click('#cancelPart');
  }
  win.setContentSize(...original);
  await frame();
  // Intercept the standalone download in memory. No real download or native prompt.
  const png = () =>
    run(`(async()=>{
    const anchor=HTMLAnchorElement.prototype, click=anchor.click, create=URL.createObjectURL;
    let image;
    try {
      URL.createObjectURL=blob=>{image=blob;return create.call(URL,blob)};
      anchor.click=function(){URL.revokeObjectURL(this.href)};
      await document.getElementById('png').onclick();
    } finally {
      anchor.click=click;
      URL.createObjectURL=create;
    }
    if(image?.type!=='image/png')throw Error('未生成 PNG');
    return new Uint8Array(await image.arrayBuffer());
  })()`).then((data) => Buffer.from(data));
  const ruler = () =>
    run('document.getElementById("board").getContext("2d").getImageData(1,1,1,1).data[0]');
  const before = await png();
  assert.ok((await ruler()) < 100);
  await click('#appearance');
  await click('[name=appearance][value=light]');
  await click('#toneOptions [value=sand]');
  await click('#densityOptions [value=compact]');
  await click('#applyTheme');
  assert.ok((await ruler()) > 200);
  assert.ok((await png()).equals(before), '界面主题不得改变导出 PNG');
  await click('#modes button:last-child');
  await click('#layers button:nth-child(2)');
  await click('#openCommands');
  await controls(run).type('commandQuery', '画圆');
  await key('Enter');
  await frame();
  assert.ok(
    await run(
      'document.body.classList.contains("in3d") && !document.getElementById("circlePanel").hidden && document.querySelector("#pens3 .on").textContent==="圆形"',
    ),
    '3D 可通过命令搜索选择笔形',
  );
  await click('#pens3 button');
  const three = await png();
  await click('#appearance');
  await click('[name=appearance][value=dark]');
  await click('#applyTheme');
  assert.ok((await png()).equals(three), '相同视口下，切换配色不应改变三维出图');
  await click('#modes button:first-child');
  await click('#appearance');
  await click('#resetTheme');
  await click('#applyTheme');
  console.log(
    '工作区通过深浅主题、导入导出、偏好重开、可调面板、键盘与帮助搜索、窄窗口布局和 2D/3D 出图隔离测试',
  );
};
