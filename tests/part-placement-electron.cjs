const assert = require('node:assert/strict');
const offlineEditor = require('./offline-editor.cjs');

module.exports = async function partPlacement(target) {
  const { wc, errors, run, action, click, frame, key, base } = offlineEditor(target);
  const fountain = '#builtins [aria-label="放置 林间喷泉"]';
  const habitat = '#habitatParts [data-habitat="1001"] button';
  const pose = () => run("return ['partX','partZ'].map(id=>el(id).valueAsNumber)");
  const placing = () => run("return document.body.classList.contains('placing')");
  const blocked = () => run("return el('confirmPart').disabled");
  const mouse = (type, [x, y], button = 'left', modifiers = []) =>
    wc.sendInputEvent({ type, x, y, button, modifiers, clickCount: 1 });
  const hover = async (pt) => {
    mouse('mouseMove', pt);
    await frame();
  };
  const place = async (pt) => {
    mouse('mouseDown', pt);
    mouse('mouseUp', pt);
    await frame();
  };
  const choose = async (selector) => {
    const pt = await run(`const b=document.querySelector('${selector}');
      b.scrollIntoView({block:'center'});
      const r=b.getBoundingClientRect();
      return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]`);
    await hover(pt);
    await place(pt);
    assert.ok(await placing(), '从左侧组件库点选 ' + selector);
  };
  const pinch = async ([x, y]) => {
    // Send two real pointer streams to the test window. The first contact
    // starts a placement before the second turns it into navigation.
    const touch = (type, points) =>
      wc.debugger.sendCommand('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map(([x, y], id) => ({ x, y, id })),
      });
    wc.debugger.attach();
    try {
      const before = await pose();
      await touch('touchStart', [[x - 50, y]]);
      await frame();
      assert.notDeepEqual(await pose(), before, '第一根手指按下时预览应先跟随');
      await touch('touchStart', [
        [x - 50, y],
        [x + 50, y],
      ]);
      await touch('touchMove', [
        [x - 64, y],
        [x + 64, y],
      ]);
      await touch('touchEnd', []);
      await frame();
    } finally {
      wc.debugger.detach();
    }
  };
  const original = await base();
  const locate = () =>
    action(
      "el('coords').click();el('jumpX').value=390;el('jumpZ').value=248;el('jumpForm').requestSubmit()",
    );
  await locate();
  for (const mode of ['2D', '正交', '透视']) {
    if (mode === '正交') {
      await key('3');
      await click('area3');
      await click('flat3');
    }
    if (mode === '透视') await key('5');
    const canvas = mode === '2D' ? 'board' : 'scene';
    const [x, y] = await run(`const r=el('${canvas}').getBoundingClientRect();
      return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]`);
    // The 2D ruler and 3D camera use different origins. Both point at the
    // same terrain cells, including when the previous tool used floor tiles.
    const center = mode === '2D' ? [x + 15 + 12, y + 11 + 12] : [x + 12, y + 12];
    const second = [center[0] + 69, center[1] - 46];
    for (const [selector, name, w, d] of [
      [fountain, '林间喷泉', 14, 10],
      [habitat, '座椅休闲地', 4, 4],
    ]) {
      await choose(selector);
      await hover(center);
      const first = [391 - Math.floor((w - 1) / 2), 247 + Math.floor((d - 1) / 2)];
      assert.deepEqual(await pose(), first, mode + ' ' + name + ' 不按键即可预览，保持取景');
      assert.equal(await run(`return getComputedStyle(el('${canvas}')).cursor`), 'crosshair');
      assert.match(
        await run(`return el('${mode === '2D' ? 'status' : 'hint3'}').textContent`),
        /单击放置/,
      );
      await hover(second);
      const goal = [first[0] + 3, first[1] + 2];
      assert.deepEqual(await pose(), goal, mode + ' ' + name + ' 随鼠标移动');
      assert.match(await run("return el('xy').textContent"), /X 394\s+Z 249/);
      assert.equal(await run("return el('instanceCount').textContent"), '0');
      assert.equal(await blocked(), false);
      await place(second);
      assert.equal(await placing(), false, mode + ' ' + name + ' 左键单击即放置');
      const parts = await run('return window.MoBuild.task().state.components');
      assert.equal(parts.length, 1);
      assert.equal(parts[0].name, name);
      assert.deepEqual(parts[0].rect, [goal[0], goal[1] - d + 1, w, d]);
      if (selector === fountain) {
        const saved = await base();
        await choose(habitat);
        const free = [center[0] - 8 * 23, center[1]];
        await hover(free);
        assert.equal(await blocked(), false);
        await hover(second);
        assert.ok(await blocked(), '重叠时禁止放置');
        await place(second);
        assert.ok(await placing(), '无效单击应保持预览');
        assert.match(await run("return el('partStatus').textContent"), /重叠/);
        await hover(free);
        assert.equal(await blocked(), false);
        assert.ok(await run("return el('msg').hidden"), '移开后不应继续提示重叠');
        await key('e');
        assert.equal(await run("return el('partAngle').textContent"), '90°');
        await key('f');
        assert.equal(await placing(), false);
        assert.equal(await run('return window.MoBuild.task().state.components.length'), 2);
        await click('undo');
        assert.equal(await base(), saved, '禁放不写入历史，选址后只提交一步');
      }
      await click('undo');
      assert.equal(await base(), original, mode + ' 一次撤销返回原蓝图');
    }
    await choose(fountain);
    await hover(center);
    const start = await pose();
    const outside = [
      await run(`return Math.round(el('${canvas}').getBoundingClientRect().left)-12`),
      y,
    ];
    mouse('mouseDown', second);
    mouse('mouseMove', outside, 'left', ['leftButtonDown']);
    mouse('mouseUp', outside);
    await frame();
    assert.ok(await placing());
    assert.deepEqual(await pose(), start, '拖出画布后还原预览');
    await pinch(center);
    assert.ok(await placing());
    assert.deepEqual(await pose(), start, '双指缩放不移动组件');
    await key('Escape');
    assert.equal(await base(), original);
    if (mode === '2D') {
      await click('fit');
      await locate();
    }
    if (mode === '正交') await click('area3');
  }
  assert.deepEqual(errors, []);
  console.log('组件与小栖地通过 2D、正交和透视下的跟随预览、单击放置及撤销验证');
};
