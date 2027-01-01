const assert = require('node:assert/strict');
const offlineEditor = require('./offline-editor.cjs');

function jump(action, x, z) {
  return action(
    `el('coords').click();el('jumpX').value=${x};el('jumpZ').value=${z};el('jumpForm').requestSubmit()`,
  );
}

// With the camera at 23 / 1.4 CSS px per tile, the old 16 px cut crossed
// the middle of the view. Isolate the guides from the terrain and main grid.
async function checkGridFade(run, click) {
  await click('out3');
  const sample = () =>
    run(`const c=el('scene'),gl=c.getContext('webgl2');
      return [0.08,0.35,0.5,0.65,0.92].map(y=>{
        const strip=new Uint8Array(128*12*4);
        gl.readPixels(Math.floor(c.width/2)-64,Math.floor(c.height*(1-y))-6,128,12,gl.RGBA,gl.UNSIGNED_BYTE,strip);
        return strip;
      })`);
  const on = await sample();
  await click('gridName');
  const off = await sample();
  await click('gridName');
  const contrast = on.map((strip, row) => {
    let peak = 0;
    for (let i = 0; i < strip.length; i += 4) peak = Math.max(peak, off[row][i] - strip[i]);
    return peak;
  });
  assert.equal(contrast[0], 0, '远处只显示主格线');
  assert.ok(
    contrast.slice(1).every((v, i) => v > contrast[i]),
    '半格线应由远及近逐渐加深，实测对比度 ' + contrast.join(' / '),
  );
}

module.exports = async function projections(target) {
  const { wc, errors, run, action, frame, key, click, items, png, base } = offlineEditor(target);
  const current = () =>
    run("return el('projection3').getAttribute('aria-label').match(/正交|透视/)[0]");
  const glyph = () => run("return el('projection3').querySelector('svg path').getAttribute('d')");
  const tooltip = () => run("return getComputedStyle(el('projection3'),'::after').content");

  const choose = (id, index) => action(`el('${id}').children[${index}].click()`);
  const data = () => run('return window.MoBuild.task().state');
  const bounds = () =>
    run(
      `const r=el('scene').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,r.width,r.height]`,
    );
  const mouse = (type, [x, y], button = 'left') =>
    wc.sendInputEvent({
      type,
      button,
      clickCount: 1,
      x: Math.round(x),
      y: Math.round(y),
    });
  const tap = async (point, button) => {
    mouse('mouseDown', point, button);
    mouse('mouseUp', point, button);
    await frame();
  };
  const layout = async () => {
    await frame();
    assert.ok(
      await run(`const stage=el('stage').getBoundingClientRect(),bar=el('viewControls').getBoundingClientRect();
    const dial=el('dial3').getBoundingClientRect(),toggle=el('projection3').getBoundingClientRect();
    return toggle.top>dial.bottom && toggle.bottom<bar.top &&
      Math.abs(toggle.x+toggle.width/2-dial.x-dial.width/2)<1 &&
      bar.left>=stage.left && bar.right<=stage.right && bar.bottom<=stage.bottom &&
      [...document.querySelectorAll('#projection3, #viewControls button')].every(b=>{
        const r=b.getBoundingClientRect();
        return r.width>=24 && r.height>=24 && b.scrollWidth<=b.clientWidth+1 &&
          document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b;
      })`),
      '3D 投影按钮和缩放控件都应在画布内可见可点',
    );
  };
  const brick = (pt) =>
    run(`const [x,y]=${JSON.stringify(pt)},canvas=el('scene'),r=canvas.getBoundingClientRect(),gl=canvas.getContext('webgl2');
    const pixel = new Uint8Array(4);
    gl.readPixels(Math.floor((x-r.left)*canvas.width/r.width),canvas.height-1-Math.floor((y-r.top)*canvas.height/r.height),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
    return pixel[0]-pixel[1]>27;`);
  const original = await base();
  await key('5');
  assert.ok(await run("return !el('projection3').offsetWidth"));
  await jump(action, 390, 248);
  await key('3');
  assert.equal(await current(), '正交');
  await layout();
  await click('dial3');
  await click('area3');
  const ortho = await glyph();
  const button = await run(
    "const r=el('projection3').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]",
  );
  mouse('mouseMove', button);
  await frame();
  assert.match(await tooltip(), /正交.*切换到透视.*5/);
  await tap(button);
  assert.equal(await current(), '透视');
  assert.notEqual(await glyph(), ortho);
  assert.match(await tooltip(), /透视.*切换到正交.*5/);
  mouse('mouseMove', [5, 5]);
  await frame();
  assert.equal(await tooltip(), 'none');
  assert.equal(await base(), original);
  const [cx, cy, width, height] = await bounds();
  // Independent pinhole reference. The 2D jump centres the floor cell
  // (390,248) at 23 CSS pixels per tile. +Z points up after dial3.
  const pitch = (48 * Math.PI) / 180;
  const focal = Math.max(height, 0.64 * width) / (2 * Math.tan(Math.PI / 8));
  function at(x, z, h = 0, perspective = true) {
    const d = z * Math.cos(pitch) - h * Math.sin(pitch);
    const s = 23 / (1 + (perspective ? (23 * d) / focal : 0));
    return [cx + x * s, cy - s * (z * Math.sin(pitch) + h * Math.cos(pitch))];
  }
  const near = at(8, -11),
    parallel = at(8, -11, 0, false);
  await tap(near);
  assert.match(await run("return el('info3').textContent"), /X 398\s+Z 237/);
  await key('5');
  assert.equal(await current(), '正交');
  assert.equal(await glyph(), ortho);
  assert.match(await run("return el('info3').textContent"), /X 398\s+Z 237/);
  await tap(parallel);
  assert.match(await run("return el('info3').textContent"), /X 398\s+Z 237/);
  await action(`el('openCommands').click();el('commandQuery').value='透视';el('commandQuery').dispatchEvent(new Event('input'));
    el('commandList').firstElementChild.click()`);
  assert.equal(await current(), '透视');
  await choose('quick3', 2);
  await choose('swatches', 3);
  mouse('mouseDown', near);
  await frame();
  await key('5');
  assert.equal(await current(), '透视', '按住画笔时保持拾取平面');
  mouse('mouseUp', near);
  mouse('mouseMove', [5, 5]);
  await frame();
  assert.deepEqual((await data()).paving, [[398, 237, 1, 1, 4]]);
  assert.equal(await brick(near), true);
  assert.equal(await brick(parallel), false);
  const perspectivePng = await png();
  await click('projection3');
  assert.equal(await brick(parallel), true);
  assert.equal(await brick(near), false);
  assert.ok(!perspectivePng.equals(await png()), 'PNG 使用当前投影');
  await key('5');
  assert.ok(perspectivePng.equals(await png()), '来回切换应恢复相同画面');
  assert.ok(await run("return el('scene').classList.contains('drawing')"));
  await click('undo');
  assert.equal(await base(), original);

  await choose('quick3', 3);
  await tap(at(-6.5, 9.5));
  assert.deepEqual((await data()).height, [[384, 257, 1, 1, 1]]);
  await choose('quick3', 0);
  await tap(at(-6.5, 9.5, 2));
  assert.match(await run("return el('info3').textContent"), /X 384\s+Z 257.*\s+2 层/);
  await click('undo');
  await choose('quick3', 1);
  await action("document.querySelector('#catalogue [data-item=lamp]').click()");
  await tap(at(-7, -8));
  assert.deepEqual(
    (await items()).map(({ x, z }) => [x, z]),
    [[383, 240]],
  );
  await tap(at(-7, -8, 1.77), 'right');
  assert.match(await run("return el('context').textContent"), /路灯/);
  await action("el('context').hidePopover()");
  await key('v');
  const lamp = at(-7, -8, 1.77);
  mouse('mouseDown', [lamp[0] - 20, lamp[1] - 15]);
  mouse('mouseMove', [lamp[0] + 18, lamp[1] + 17]);
  mouse('mouseUp', [lamp[0] + 18, lamp[1] + 17]);
  await frame();
  const selected = () => run("return el('batchTitle').textContent");
  assert.equal(await selected(), '已选 1 件');
  await click('projection3');
  assert.equal(await selected(), '已选 1 件');
  await key('5');
  assert.equal(await selected(), '已选 1 件');
  await key('Escape');
  await click('undo');
  assert.equal(await base(), original);

  await checkGridFade(run, click);
  await choose('quick3', 0);
  await choose('styles3', 1);
  await key('5');
  assert.ok(await run("return el('styles3').children[1].classList.contains('on')"));
  await key('5');
  await key('2');
  await key('3');
  assert.equal(await current(), '透视');
  await click('home3');
  assert.equal(await current(), '透视');
  await action(
    "for(let i=0;i<9;i++) el('stage').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}))",
  );
  await tap([cx, cy - height / 2 + 10]);
  assert.ok(await run("return el('locate3').disabled"), '天空不能选中背后的地块');
  await choose('quick3', 2);
  await tap([cx, cy - height / 2 + 20]);
  assert.equal(await base(), original, '向天空落笔不应改变蓝图');
  assert.equal(await run("return el('msg').textContent"), '请在地面上绘制');
  await choose('quick3', 0);
  await click('flat3');
  assert.equal(await current(), '透视');
  assert.equal(await base(), original);

  target.setContentSize(340, 640);
  await layout();
  await click('projection3');
  assert.equal(await current(), '正交');
  assert.deepEqual(errors, []);
  console.log('正交与透视通过取景、快捷键、落笔、山顶拾取、家具、PNG 和窄窗口验证');
};

module.exports.images = async function images(target, projectImage) {
  const { errors, action, key, click } = offlineEditor(target);
  await click('exampleProject');
  await jump(action, 422, 262);
  await key('3');
  await action(`el('home3').click();el('area3').click();el('styles3').children[0].click();
       if(el('grid').checked)el('grid').click();
       el('in3').click();el('in3').click();
       for(let i=0;i<4;i++)el('stage').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
       el('drawer').scrollTop=0;`);
  await projectImage('正交视角', 'MOBUILD_PROJECTION_IMAGES', target);
  await key('5');
  await projectImage('透视视角', 'MOBUILD_PROJECTION_IMAGES', target);

  assert.deepEqual(errors, []);
};
