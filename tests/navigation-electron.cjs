const assert = require('node:assert/strict');
const offlineEditor = require('./offline-editor.cjs');

module.exports = async function navigation(target) {
  const { wc, errors, run, action, click, frame, key, base, items } = offlineEditor(target);
  const center = (id) =>
    run(
      `const r=el('${id}').getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]`,
    );
  const pose = () => run("return ['partX','partZ'].map(k=>el(k).valueAsNumber)");
  const angle = () => run("return el('needle').getAttribute('transform')");
  const tool = () => run("return el('currentTool').textContent");
  const cursor = () => run("return getComputedStyle(el('scene')).cursor");
  const mouse = (type, [x, y], button = 'left', modifiers = []) =>
    wc.sendInputEvent({ type, x, y, button, modifiers, clickCount: 1 });
  const drag = async (from, to, button = 'left', mods = []) => {
    mouse('mouseDown', from, button, mods);
    if (to) mouse('mouseMove', to, button, [...mods, button + 'ButtonDown']);
    mouse('mouseUp', to || from, button, mods);
    await frame();
  };
  const original = await base();
  await key('3');
  for (const perspective of [false, true]) {
    if (perspective) await key('5');
    await action('document.querySelector(\'#builtins [aria-label="放置 林间喷泉"]\').click()');
    await click('focusPart');
    const [x, y] = await center('scene');
    const heading = await angle();
    assert.equal(await cursor(), 'crosshair');
    const from = [x - 43, y + 18],
      to = [x + 41, y + 45];
    mouse('mouseMove', from);
    await frame();
    const before = await pose();
    mouse('mouseMove', to);
    await frame();
    assert.notDeepEqual(await pose(), before, '移动鼠标应带动林间喷泉预览');
    assert.equal(await angle(), heading, '拖动组件时不能旋转相机');
    mouse('mouseMove', from);
    await frame();
    assert.deepEqual(await pose(), before, '鼠标返回同一点应还原原位');
    mouse('mouseDown', from);
    mouse('mouseMove', to, 'left', ['leftButtonDown']);
    await frame();
    assert.notDeepEqual(await pose(), before, '按住左键时预览应跟随鼠标');
    await action("window.dispatchEvent(new Event('blur'))");
    mouse('mouseUp', to);
    await frame();
    assert.deepEqual(await pose(), before, '丢失指针时回到拖动前的预览位置');
    await drag(from, to, 'middle');
    assert.notEqual(await angle(), heading);
    await drag(to, from, 'left', ['alt']);
    assert.deepEqual(await pose(), before);
    await drag(from, to, 'right');
    assert.deepEqual(await pose(), before);
    assert.equal(await run("return el('context').matches(':popover-open')"), false);
    await key('Escape');
    assert.equal(await base(), original);
  }

  await click('home3');
  const [dx, dy] = await center('dial3');
  const heading = await angle();
  await drag([dx, dy], [dx - 84, dy + 42]);
  const rotated = await angle();
  assert.notEqual(rotated, heading);
  assert.notEqual(rotated, 'rotate(0 20 20)', '拖动指南针后不能触发单击回正');
  await drag([dx, dy]);
  assert.equal(await angle(), 'rotate(0 20 20)');

  await key('2');
  await action(
    "el('coords').click();el('jumpX').value=390;el('jumpZ').value=248;el('jumpForm').requestSubmit()",
  );
  await key('3');
  await click('area3');
  await click('flat3');
  const [x, y] = await center('scene');
  // A drop targets terrain grid cells even when a floor tool is active.
  await action(`el('quick3').children[2].click();
    const source=document.querySelector('#builtins [aria-label="放置 林间喷泉"]');
    const dataTransfer=new DataTransfer();
    for (const type of ['dragstart','dragover','drop','dragend']) {
      const node=type==='dragstart'||type==='dragend'?source:el('scene');
      node.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer,clientX:${x + 12},clientY:${y + 12}}));
    }`);

  assert.equal(await tool(), '放置组件');
  const origin = await pose();
  assert.deepEqual(origin, [385, 251]);
  const centerPixel = () =>
    run(`
    const c=el('scene'),gl=c.getContext('webgl2'),rgb=new Uint8Array(4);
    gl.readPixels(c.width>>1,c.height>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgb);
    return [...rgb];
  `);
  const fountain = await centerPixel();
  const setPose = ([a, b]) =>
    action(`el('partX').value=${a};el('partZ').value=${b};el('partZ').onchange()`);
  await setPose([321, 310]);
  assert.ok(await run("return el('confirmPart').disabled"));
  assert.notDeepEqual(await centerPixel(), fountain, '禁放时不能残留喷泉模型');
  await setPose(origin);
  assert.deepEqual(await centerPixel(), fountain, '回到原位后恢复完整预览');
  mouse('mouseMove', [x - 200, y + 20]);
  await frame();
  assert.deepEqual(await pose(), origin, '输入坐标后应保留精确位置');
  await drag([x + 12, y + 12]);
  const withPart = await base();
  assert.notEqual(withPart, original);
  assert.equal(await tool(), '路面');
  await key('e');
  await drag([x, y], [x + 46, y + 23]);
  assert.equal(await tool(), '移动组件');
  assert.deepEqual(await pose(), [origin[0] + 2, origin[1] - 1]);
  await setPose([321, 310]);
  assert.deepEqual(await centerPixel(), fountain, '无效移动应显示原组件');
  await setPose([origin[0] + 2, origin[1] - 1]);
  await key('Enter');
  assert.ok(
    await run("return el('pens3').children[3].classList.contains('on')"),
    '保留原来的橡皮工具',
  );
  assert.notEqual(await base(), withPart);
  await click('undo');
  assert.equal(await base(), withPart);
  await click('undo');
  assert.equal(await base(), original);
  await action(
    "el('layers').firstElementChild.click();document.querySelector('#catalogue [data-item=chair]').click()",
  );
  const from = [x - 60, y - 55],
    to = [x + 60, y + 55];
  assert.equal(await tool(), '放置物品');
  assert.equal(await cursor(), 'crosshair');
  await key(' ');
  await drag(from, to);
  await action("el('stage').dispatchEvent(new KeyboardEvent('keyup',{key:' ',bubbles:true}))");
  assert.equal(await tool(), '放置物品');
  assert.equal(await cursor(), 'crosshair');
  assert.equal(await base(), original, '空格拖动时不能放置待放物品');
  await click('area3');
  await drag([x, y]);
  assert.equal((await items()).length, 1);
  assert.equal(await tool(), '选择物品');
  assert.equal(await cursor(), 'default');

  const placed = await base();
  await drag(from, to, 'middle');
  assert.notEqual(await angle(), 'rotate(0 20 20)');
  assert.equal(await run("return el('batchToolbar').hidden"), true);
  await drag(from, to);
  assert.equal(await run("return el('batchTitle').textContent"), '已选 1 件');
  assert.equal(await tool(), '框选家具');

  const selectedAngle = await angle();
  await drag(to, from, 'middle');
  assert.notEqual(await angle(), selectedAngle);
  assert.equal(await run("return el('batchTitle').textContent"), '已选 1 件');
  assert.equal(await base(), placed);
  await key('Escape');
  await click('undo');
  assert.equal(await base(), original);

  for (const width of [1360, 1201, 800]) {
    target.setContentSize(width, 600);
    await frame();
    assert.ok(
      await run(`return ['cameraHint3','hint3'].every(id=>{
      const e=el(id);
      return e.clientWidth>0 && e.scrollWidth<=e.clientWidth+1;
    })`),
      '物品和相机操作都应可见 ' + width,
    );
  }
  await click('help');
  await action(
    "el('helpSearch').value='旋转视角';el('helpSearch').dispatchEvent(new Event('input'))",
  );
  assert.match(await run("return el('helpContent').textContent"), /中键.*指南针/);
  await click('close');
  assert.deepEqual(errors, []);
  console.log('3D 通过组件拖动、指南针、物品放置前后旋转和家具框选验证');
};
