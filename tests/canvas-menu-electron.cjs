const assert = require('node:assert/strict');

// Drive both canvases with real mouse events, including capture, release and dismissal.
module.exports = async function menuTests({
  win,
  run,
  frame,
  click,
  button,
  text,
  choose,
  part,
  position,
  base,
  taskState,
}) {
  const open = () => run("document.getElementById('context').matches(':popover-open')");
  const row = (label) => 'document.querySelector(\'#context [aria-label="' + label + '"]\')';
  const disabled = (label) => run(row(label) + '.disabled');
  const select = async (label) => {
    const point = await run(`(()=>{
      const b=${row(label)};
      if (!b || b.disabled) return null;
      const r=b.getBoundingClientRect();
      return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)];
    })()`);
    assert.ok(point, '菜单操作不可用 ' + label + ' ' + (await text('contextActions')));
    await click(...point);
    assert.equal(await open(), false);
  };
  const key = async (key) => {
    await run(
      `document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},bubbles:true,cancelable:true}))`,
    );
    await frame();
  };
  const right = async (x, y) => {
    await click(x, y, 'right');
    assert.ok(await open(), '右键单击应打开菜单');
    assert.ok(
      await run(`(()=>{
      const m=document.getElementById('context'),r=m.getBoundingClientRect();
      return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&m.scrollWidth<=m.clientWidth+1;
    })()`),
      '菜单应完整显示',
    );
  };
  const drag = async (x, y) => {
    for (const [type, dx] of [
      ['mouseDown', 0],
      ['mouseMove', 38],
      ['mouseMove', 0],
      ['mouseUp', 0],
    ]) {
      win.webContents.sendInputEvent({
        type,
        x: x + dx,
        y,
        button: 'right',
        clickCount: 1,
        modifiers: type === 'mouseMove' ? ['rightButtonDown'] : [],
      });
      // Let Chromium deliver the outward move before sending the return trip.
      await frame();
    }
    assert.equal(await open(), false, '右键平移后回到起点也不弹菜单');
  };
  const center = (floor = false) =>
    run(`(()=>{
    const {left,top,width,height}=document.getElementById('stage').getBoundingClientRect();
    return [Math.round(left+width/2+${floor ? 15 : 0}), Math.round(top+height/2+${floor ? 11 : 0})];
  })()`);
  const lock = async () => {
    await run("document.querySelector('.layer-row.current .layer-lock').click()");
    await frame();
  };
  const before = await base();
  await button('newProject');
  await run("document.getElementById('projectForm').requestSubmit()");
  await frame();
  const blank = await base();
  const [x, y] = await center();
  await part('蔷薇水庭');
  await position(361, 234);
  await button('focusPart');
  await drag(x, y);
  await right(x, y);
  assert.match(await text('cellTitle'), /蔷薇水庭.*45 × 37/);
  await key('Escape');
  assert.equal(await open(), false);
  assert.ok(await run("document.body.classList.contains('placing')"), 'Esc 只收起菜单');
  await right(x, y);
  await key('ArrowDown');
  assert.equal(await run('document.activeElement.ariaLabel'), '放置组件');
  await key('ArrowDown');
  await key('Enter');
  assert.equal(await text('partAngle'), '90°');
  await right(x, y);
  await select('整体升高一层');
  assert.equal(await text('partLevel'), '+1 层');
  await right(x, y);
  await select('整体降低一层');
  await right(x, y);
  await select('覆盖已有规划');
  assert.ok(await run("document.getElementById('partCover').checked"));
  await right(x, y);
  assert.equal(await run(row('覆盖已有规划') + '.ariaChecked'), 'true');
  await select('覆盖已有规划');
  await position(414, 234);
  await right(x, y);
  assert.ok(await disabled('放置组件'));
  assert.match(await text('contextIssue'), /固定用地/);
  await select('取消放置');
  assert.equal(await base(), blank);

  await part('蔷薇水庭');
  await position(361, 234);
  await button('focusPart');
  await right(x, y);
  await select('放置组件');
  const placed = await base();
  assert.equal((await taskState()).components.length, 1);
  await button('multiTool');
  await button('batchCancel');
  assert.ok(await run("document.getElementById('selectedActions').hidden"));
  await click(x, y);
  assert.ok(
    await run(
      "!document.getElementById('selectedActions').hidden && document.getElementById('batchToolbar').hidden",
    ),
    '物品模式下点组件仍选中整个组件',
  );
  assert.equal(await base(), placed);
  await lock();
  await right(x, y);
  assert.ok(await disabled('移动组件'));
  assert.ok(await disabled('拆开组件'));
  assert.ok(await disabled('移除并恢复原布局'));
  await select('分步建设此组件');
  await frame();
  assert.equal(await run("document.getElementById('builder').open"), true);
  assert.match(await text('buildInstruction'), /45 × 37/);
  await button('buildClose');
  await button('undo');
  assert.equal(await base(), placed);
  await right(x, y);
  await select('旋转 90°');
  assert.equal(await text('partHeading'), '移动组件');
  assert.equal(await text('partAngle'), '90°');
  await right(x, y);
  await select('取消移动');
  assert.equal(await base(), placed);
  await right(x, y);
  await select('复制组件');
  assert.equal(await text('partHeading'), '放置组件');
  await button('cancelPart');
  await button('locatePart');
  await right(x, y);
  await select('拆开组件');
  assert.equal((await taskState()).components?.length ?? 0, 0);
  await button('undo');
  assert.equal(await base(), placed);
  await right(x, y);
  await select('移除并恢复原布局');
  assert.equal(await base(), blank);
  await button('undo');
  assert.equal(await base(), placed);
  await button('undo');
  assert.equal(await base(), blank);

  await choose('layers', 1);
  await run(`(()=>{
    const $=id=>document.getElementById(id);
    $('coords').click(); $('jumpX').value=390; $('jumpZ').value=248; $('jumpForm').requestSubmit();
  })()`);
  await frame();
  const [a, b] = await center(true);
  await right(a, b);
  assert.match(await text('cellTitle'), /地板格.*390.*248/);
  await right(a - 50, b - 40);
  assert.match(await text('cellTitle'), /地板格.*388.*250/);
  await select('框选创建组件');
  await right(a, b);
  await select('取消框选');
  assert.equal(await base(), blank);
  await right(a, b);
  await select('添加标注…');
  await run(
    "document.getElementById('title').value='路口';document.getElementById('form').requestSubmit()",
  );
  await frame();
  await right(a, b);
  await select('编辑标注…');
  await button('removeLabel');
  assert.equal(await base(), blank);
  await choose('layers', 0);
  await choose('catalogue', 0);
  await right(a + 11, b - 11);
  win.webContents.sendInputEvent({ type: 'mouseMove', x: a - 30, y: b + 30 });
  await frame();
  await select('放置物品');
  const first = (await taskState()).items[0];
  assert.deepEqual([first.id, first.x, first.z], ['swing', 390.5, 248.5]);
  const withItem = await base();
  await choose('layers', 2);
  await right(a + 11, b - 11);
  await select('旋转 90°');
  await right(a + 125, b + 75);
  await select('确认调整');
  const rotated = (await taskState()).items[0];
  assert.deepEqual([rotated.x, rotated.z, rotated.turn], [first.x, first.z, 1]);
  await button('undo');
  assert.equal(await base(), withItem);
  await right(a + 11, b - 11);
  await select('从物品库替换…');
  assert.equal(await run("document.getElementById('itemBrowser').open"), true);
  await run("document.getElementById('itemBrowser').close()");
  await button('cancelItem');
  assert.equal(await base(), withItem);
  await right(a + 11, b - 11);
  await select('再摆一件');
  await right(a + 11, b - 11);
  assert.ok(await disabled('放置物品'));
  await right(a + 155, b - 11);
  await select('放置物品');
  assert.equal((await taskState()).items.length, 2);
  await button('undo');
  await lock();
  await right(a + 11, b - 11);
  assert.ok(await disabled('移动物品'));
  assert.ok(await disabled('收回物品'));
  await key('Escape');
  await button('undo');
  await choose('modes', 1);
  await button('latest3');
  await button('flat3');
  await drag(x, y);
  await right(x, y);
  await select('收回物品');
  assert.equal(await base(), blank);
  await button('undo');
  assert.equal(await base(), withItem);
  await right(x + 130, y + 90);
  await select('在 2D 中定位');
  assert.equal(await run("document.body.classList.contains('in3d')"), false);
  await button('undo');
  assert.equal(await base(), blank);
  await part('蔷薇水庭');
  await position(361, 234);
  await choose('modes', 1);
  await right(x, y);
  await select('旋转 90°');
  assert.equal(await text('partAngle'), '90°');
  await right(x, y);
  await select('取消放置');
  await choose('modes', 0);
  await button('closeProject');
  await button('discardClose');
  assert.equal(await base(), before);
  console.log('画布右键通过组件预览、锁定、拆开与恢复、半格物品、2D/3D、平移和键盘测试');
};

module.exports.image = async function image(browser, projectImage) {
  if (process.env.MOBUILD_MENU_IMAGES !== '1') return;
  browser.setContentSize(1268, 955);
  const visible = await browser.webContents.executeJavaScript(`(async()=>{
    const $=id=>document.getElementById(id);
    $('itemBrowser').close();
    $('layers').children[1].click();
    await new Promise(requestAnimationFrame);
    document.querySelector('#builtins [aria-label="放置 蔷薇水庭"]').click();
    $('partX').value=361; $('partZ').value=234; $('partZ').onchange();
    $('focusPart').click();
    await new Promise(requestAnimationFrame);
    const r=$('board').getBoundingClientRect();
    $('board').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,
      clientX:r.x+r.width/2+70,clientY:r.y+r.height/2-28}));
    return $('context').matches(':popover-open');
  })()`);
  assert.ok(visible);
  await projectImage('画布快捷菜单', 'MOBUILD_MENU_IMAGES', browser);
};
