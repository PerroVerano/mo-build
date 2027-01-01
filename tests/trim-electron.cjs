const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

// Read actual pixels from the two views of the same test project, with grid
// lines switched off. All points below are offsets from world (391, 248).
module.exports = async function trim(win, projectImage) {
  const wc = win.webContents;
  const errors = [];
  wc.on('console-message', (e) => {
    if (e.level === 'error') errors.push(e.message);
  });
  const run = (code) =>
    wc.executeJavaScript(`(()=>{ const el=id=>document.getElementById(id); ${code} })()`, true);
  const frame = () =>
    run(
      'return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
    );
  const action = async (code) => {
    await run(code);
    await frame();
  };
  const sample = readFileSync(join(__dirname, '../examples/三态修边.mobuild'), 'utf8');
  await action(`return (async()=>{
    const data=new DataTransfer();
    data.items.add(new File([${JSON.stringify(sample)}],'三态修边.mobuild'));
    await window.ondrop({dataTransfer:data,preventDefault(){}});
    return true;
  })()`);
  const original = await run('return window.MoBuild.task().reply.base');
  const jump =
    "el('coords').click();el('jumpX').value=390;el('jumpZ').value=248;el('jumpForm').requestSubmit();";
  await action(`el('layers').children[1].click();el('buildActions').children[2].click();
    ${jump} el('plus').click();el('plus').click(); ${jump}
    if(el('toggleGrid').getAttribute('aria-pressed')==='true')el('toggleGrid').click();
    el('hideNavigator').click();
    el('board').dispatchEvent(new PointerEvent('pointerleave'));
    el('drawer').scrollTop=0;`);
  await projectImage('路面修边', 'MOBUILD_TRIM_IMAGES', win);
  const size = 23 * 1.45 * 1.45;
  const colors = async (id, points) =>
    run(`
    const canvas=el('${id}'), webgl=canvas.id==='scene',r=canvas.getBoundingClientRect();
    const ctx=canvas.getContext(webgl?'webgl2':'2d');
    return ${JSON.stringify(points)}.map(([u,v])=>{
      const x=Math.floor((r.width/2+(webgl?0:15)+u*${size})*canvas.width/r.width);
      const y=Math.floor((r.height/2+(webgl?0:11)+v*${size})*canvas.height/r.height);
      let pixel=new Uint8Array(4);
      if(webgl)ctx.readPixels(x,canvas.height-y-1,1,1,ctx.RGBA,ctx.UNSIGNED_BYTE,pixel);
      else pixel=ctx.getImageData(x,y,1,1).data;
      return pixel[0]-pixel[1]>27;
    });`);
  // Every corner of the middle patch retains the curved strip. The last
  // (south-west) corner uses all four bits of the WebGL trim channel.
  const points = [
    [-6.36, 0.64],
    [3.87, 0.87],
  ];
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ])
    for (const r of [1.36, 1.13, 0.81]) points.push([u * r, 2 + v * r]);
  const expected = [
    true,
    false,
    false,
    true,
    true,
    false,
    true,
    true,
    false,
    true,
    true,
    false,
    true,
    true,
  ];
  assert.deepEqual(await colors('board', points), expected, '二维路面圆弧取色');
  await action("el('modes').children[1].click();el('all3').click();el('area3').click();");
  await action("el('quick3').children[3].click();el('buildActions').children[2].click();");
  await projectImage('山体修边', 'MOBUILD_TRIM_IMAGES', win);
  await action("el('quick3').children[0].click();el('flat3').click()");
  assert.deepEqual(await colors('scene', points), expected, 'WebGL 路面圆弧取色');
  const [cx, cy] = await run(
    "const r=el('scene').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]",
  );
  const send = (type, x, y) =>
    wc.sendInputEvent({
      type,
      button: 'left',
      clickCount: 1,
      x: Math.round(cx + x * size),
      y: Math.round(cy + y * size),
    });
  for (const [d, level] of [
    [0.36, 1],
    [0.13, 2],
  ]) {
    send('mouseMove', -1.5 - d, -4.5 - d);
    await frame();
    assert.match(await run("return el('read3').textContent"), new RegExp(level + ' 层'));
  }
  for (const [mode, u, v, field, x, z] of [
    [3, -1.75, -4.75, 'ridge', 389, 252],
    [2, -1.25, 0.75, 'cut', 389, 247],
  ]) {
    await action(`el('quick3').children[${mode}].click();el('buildActions').children[2].click()`);
    for (const value of [1, 0, 5]) {
      send('mouseDown', u, v);
      send('mouseUp', u, v);
      await frame();
      assert.equal(
        await run(
          `return window.MoBuild.task().state.${field}.find(a=>a[0]===${x}&&a[1]===${z})?.[4]??0`,
        ),
        value,
      );
    }
  }
  assert.equal(await run('return window.MoBuild.task().reply.base'), original);
  // The small samples sit below the original three patches. Re-centre the
  // camera on world (391,236) and check the far corners too.
  await action("el('modes').children[0].click();el('layers').children[1].click();");
  const small = jump.replace('value=248', 'value=236');
  await action(`${small} el('board').dispatchEvent(new PointerEvent('pointerleave'));`);
  await action("el('modes').children[1].click();el('all3').click();el('area3').click();");
  await action("el('quick3').children[3].click();el('buildActions').children[2].click();");
  await action("el('quick3').children[0].click();el('flat3').click()");
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    for (const [x, level] of [
      [-2.5, 2],
      [-0.5, 2],
      [1.5, 1],
    ]) {
      send('mouseMove', x + u * 0.3, -1.5 + v * 0.3);
      await frame();
      assert.match(await run("return el('read3').textContent"), new RegExp(level + ' 层'));
    }
  }
  await action("el('quick3').children[3].click();el('buildActions').children[2].click();");
  for (const shape of [[5, 6, 7, 8], [1, 2, 3, 4], 0]) {
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      send('mouseDown', -2.5 + u * 0.38, -1.5 + v * 0.38);
      send('mouseUp', -2.5 + u * 0.38, -1.5 + v * 0.38);
      await frame();
    }
    assert.deepEqual(
      await run('return window.MoBuild.task().state.ridge.find(a=>a[0]===388&&a[1]===237)?.[4]??0'),
      shape,
    );
  }
  await action("el('quick3').children[2].click();el('buildActions').children[2].click();");
  for (const [x, z, expected] of [
    [-3.3, 0.7, 0],
    [-1.3, 1.3, 0],
    [-1.3, 0.7, 5],
    [-1.3, 1.3, 8],
  ]) {
    send('mouseDown', x, z);
    send('mouseUp', x, z);
    await frame();
    const col = x < -2 ? 387 : 389;
    assert.equal(
      await run(
        `return window.MoBuild.task().state.cut.find(a=>a[0]===${col}&&a[1]===235)?.[4]??0`,
      ),
      expected,
    );
  }
  assert.equal(await run('return window.MoBuild.task().reply.base'), original);
  if (process.env.MOBUILD_CORNER_IMAGES === '1') {
    await action("el('all3').click();el('area3').click();el('in3').click();el('in3').click();");
    await action("el('quick3').children[3].click();el('buildActions').children[2].click();");
    await projectImage('单格修边', 'MOBUILD_CORNER_IMAGES', win);
  }
  // The view centre is now (391, 228). Edit B2 on the high side and
  // sample the adjacent raised wedge in A3 on the low side.
  const stair = jump.replace('value=248', 'value=228');
  await action("el('modes').children[0].click();el('layers').children[1].click();");
  await action(stair);
  await action(
    "el('modes').children[1].click();el('all3').click();el('area3').click();el('flat3').click();",
  );
  const states = [
    [6, [2, 1, 1]],
    [2, [2, 2, 1]],
    [0, [1, 1, 1]],
    [6, [2, 1, 1]],
  ];
  for (const [n, [code, heights]] of states.entries()) {
    if (n) {
      await action("el('quick3').children[3].click();el('buildActions').children[2].click();");
      send('mouseDown', -0.2, -1.8);
      send('mouseUp', -0.2, -1.8);
      await frame();
    }
    assert.equal(
      await run(
        'return window.MoBuild.task().state.notch?.find(a=>a[0]===390&&a[1]===229)?.[4]??0',
      ),
      code,
    );
    await action("el('quick3').children[0].click();el('flat3').click()");
    for (const [j, r] of [0.07, 0.2, 0.35].entries()) {
      send('mouseMove', r, -2 - r);
      await frame();
      assert.match(
        await run("return el('read3').textContent"),
        new RegExp(heights[j] + ' 层'),
        '内角 ' + code + ' 在 ' + r + ' 处的拾取',
      );
    }
  }
  assert.equal(await run('return window.MoBuild.task().reply.base'), original);
  assert.deepEqual(errors, []);
  console.log('三态修边通过二维与 WebGL 四角取色、内外角拾取和连续点击测试');
};
