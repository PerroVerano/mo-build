const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

// Use the restored, isolated desktop window and real pointer capture.
module.exports = async function circleTest(win, files, projectImage) {
  const errors = [];
  win.webContents.setBackgroundThrottling(false);
  win.webContents.on('console-message', (event) => {
    if (event.level === 'error') errors.push(event.message);
  });
  const run = (code) => win.webContents.executeJavaScript(code, true);
  const frame = () =>
    run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  const button = async (selector) => {
    await run('document.querySelector(' + JSON.stringify(selector) + ').click()');
    await frame();
  };
  const key = async (key) => {
    await run(
      "(document.querySelector('dialog[open]')||document.body).dispatchEvent(new KeyboardEvent('keydown',{key:" +
        JSON.stringify(key) +
        ',bubbles:true,cancelable:true}))',
    );
    await frame();
  };
  const text = (id) => run("document.getElementById('" + id + "').textContent");
  const set = async (d) => {
    await run(
      "(()=>{const el=document.getElementById('circleDiameter');el.value=" +
        d +
        ';el.onchange()})()',
    );
    await frame();
  };
  const jump = async (x, z) => {
    await run(
      "(()=>{const el=k=>document.getElementById(k);el('goTo').click();el('jumpX').value=" +
        x +
        ";el('jumpZ').value=" +
        z +
        ";el('jumpForm').requestSubmit()})()",
    );
    await frame();
  };
  const mouse = async (type, [x, y], down = false) => {
    win.webContents.sendInputEvent({
      type,
      x,
      y,
      button: 'left',
      clickCount: 1,
      modifiers: down ? ['leftButtonDown'] : [],
    });
    await frame();
  };
  const click = async (pt) => {
    await mouse('mouseDown', pt);
    await mouse('mouseUp', pt);
  };
  const point = (id, dx = 0, dy = 0) =>
    run(
      "(()=>{const r=document.getElementById('" +
        id +
        "').getBoundingClientRect();return [Math.round(r.x+r.width/2+" +
        dx +
        '),Math.round(r.y+r.height/2+' +
        dy +
        ')]})()',
    );
  const cells = () => run('window.MoBuild.task().state.ground.reduce((n,r)=>n+r[2]*r[3],0)');
  const capture = (name) => projectImage('圆形-' + name, 'MOBUILD_CIRCLE_IMAGES', win);
  const connectivity = (n) => button('#circleConnectivity button[value="' + n + '"]');
  const directions = () =>
    run("[...document.querySelectorAll('#circleList button')].map(b=>b.textContent)");
  const noOverflow = async () =>
    assert.deepEqual(
      await run(
        "['#circleSheet','.circle-head','.circle-body','.circle-foot','#circlePanel','#pens3'].map(s=>{const el=document.querySelector(s);return [s,el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight]}).filter(([,w,h])=>w>1 || h>1)",
      ),
      [],
    );
  win.setContentSize(1360, 800);
  await frame();
  await button('#layers button:nth-child(4)');
  await key('c');
  assert.equal(await text('currentTool'), '圆形');
  await jump(390, 250);
  const center = await point('board', 15, 11);
  await mouse('mouseDown', center);
  await mouse('mouseMove', [center[0] + 138, center[1]], true);
  assert.match(await text('dragMetric'), /390.*250.*直径 13 格/);
  await mouse('mouseUp', [center[0] + 138, center[1]]);
  assert.equal(await cells(), 137);
  assert.equal(await run("document.getElementById('circleDiameter').value"), '13');
  await button('#layers button:nth-child(2)');
  await button('#swatches button:nth-child(8)');
  await button('#circleMode button:last-child');
  assert.equal(
    await run("document.querySelector('#circleConnectivity [aria-pressed=true]').value"),
    '4',
  );
  await button('#circleThicker');
  await set(21);
  await key(']');
  assert.equal(await run("document.getElementById('circleDiameter').value"), '22');
  await jump(389, 250);
  await mouse('mouseMove', center);
  assert.match(await text('status'), /圆心 X 389.5.*250.5/);
  await mouse('mouseDown', center);
  await capture('画圆');
  await mouse('mouseUp', center);
  assert.match(await text('msg'), /圆环.*22 格.*389.5.*250.5/);
  const coverage = await cells();
  assert.ok(coverage > 137);
  await button('#circleGuide');
  assert.match(await text('circleCaption'), /地板格.*389.5.*250.5/);
  await click(await point('circleMap', 0, 5));
  assert.match(await text('circlePosition'), /第 12 \/ 22 行/);
  await key('ArrowUp');
  assert.match(await text('circleOffset'), /起笔 X 379.*Z 251/);
  await button('#circleNext');
  assert.match(await text('circleInstruction'), /画 2.*留 18.*画 2/);
  await capture('逐行对照');
  await noOverflow();
  await run("document.getElementById('circleExport').onclick()");
  const png = readFileSync(files.get('莫建-画圆-22格-环宽2格.png'));
  assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a');
  assert.ok(png.readUInt32BE(20) > png.readUInt32BE(16));
  if (process.env.MOBUILD_CIRCLE_IMAGES === '1')
    writeFileSync(join(__dirname, '../docs/images/项目-圆形-出图.png'), png);
  await button('#circleMethod button:last-child');
  assert.match(await text('circleCaption'), /外圈 84 格.*第 1 行第 9 列.*387.*261/);
  assert.match(await text('circleInstruction'), /右 6 格/);
  await key('ArrowRight');
  assert.match(await text('circleInstruction'), /下 1 格/);
  await key('ArrowRight');
  assert.match(await text('circleInstruction'), /右 3 格/);
  await button('#circleSheet [data-dismiss]');
  await button('#circleGuide');
  assert.match(await text('circlePosition'), /第 3 \/ 51 段/);
  await noOverflow();
  await capture('沿外圈');
  const steps = await directions();
  await run("document.getElementById('circleExport').onclick()");
  const pathPng = readFileSync(files.get('莫建-画圆-22格-环宽2格-外圈.png'));
  assert.equal(pathPng.toString('hex', 0, 8), '89504e470d0a1a0a');
  if (process.env.MOBUILD_CIRCLE_IMAGES === '1')
    writeFileSync(join(__dirname, '../docs/images/项目-圆形-外圈图.png'), pathPng);
  win.setContentSize(800, 560);
  await frame();
  await key('End');
  assert.match(await text('circleOffset'), /闭合/);
  await noOverflow();
  await button('#circleMethod button:first-child');
  assert.match(await text('circlePosition'), /12 \/ 22/);
  await key('End');
  assert.match(await text('circlePosition'), /22 \/ 22/);
  await capture('小窗口');
  await noOverflow();
  await button('#circleSheet [data-dismiss]');
  await button('#circleThinner');
  await set(179);
  await button('#circleGuide');
  assert.match(await text('circlePosition'), /1 \/ 419 段/);
  assert.doesNotMatch(await text('circleCaption'), /X 387/);
  await key('End');
  await noOverflow();
  await button('#circleMethod button:first-child');
  await key('End');
  await noOverflow();
  await button('#circleSheet [data-dismiss]');
  await connectivity(8);
  await button('#circleGuide');
  assert.match(await text('circleHeading'), /八连通圆环/);
  assert.match(await text('circlePosition'), /1 \/ 247 段/);
  await key('End');
  assert.match(await text('circleOffset'), /斜角相接/);
  await noOverflow();
  await button('#circleSheet [data-dismiss]');
  await connectivity(4);
  await set(22);
  await button('#circleThicker');
  await button('#modes button:last-child');
  await button('#quick3 button:nth-child(3)');
  await key('c');
  assert.equal(await run("document.querySelector('#pens3 button.on').textContent"), '圆形');
  await noOverflow();
  win.setContentSize(1360, 800);
  await frame();
  await button('#latest3');
  const third = await point('scene');
  await mouse('mouseMove', [third[0] - 7, third[1] + 4]);
  assert.match(await text('read3'), /圆心 X 389.5.*250.5/);
  await capture('三维');
  await button('#undo');
  assert.equal(await cells(), 137);
  await button('#undo');
  assert.equal(await cells(), 0);
  await button('#quick3 button:nth-child(5)');
  await button('#circleThinner');
  await connectivity(8);
  await mouse('mouseMove', third);
  assert.match(await text('read3'), /共 60 格/);
  await click(third);
  assert.equal(await cells(), 60);
  await button('#undo');
  await button('#circleMode button:first-child');
  assert.equal(await run("document.getElementById('circleConnectivity').hidden"), true);
  await set(13);
  await click(third);
  assert.equal(await cells(), 137);
  await button('#undo');
  assert.equal(await cells(), 0);
  await button('#modes button:first-child');
  // Reproduce the guide with the ordinary one-cell brush. Only follow
  // the displayed directions and counts. No access to the shape's raster.
  await button('#layers button:nth-child(2)');
  await key('c');
  await button('#circleMode button:last-child');
  assert.equal(
    await run("document.querySelector('#circleConnectivity [aria-pressed=true]').value"),
    '8',
  );
  await connectivity(4);
  await set(22);
  await jump(389, 250);
  const mapCenter = await point('board', 15, 11);
  await click(mapCenter);
  const ring = await run('window.MoBuild.task().state.ground');
  assert.equal(await cells(), 84);
  await button('#undo');
  await key('b');
  // Z grows to the north. Moving down one diagram row decreases Z.
  const at = (x, z) => [mapCenter[0] + (x - 389) * 23, mapCenter[1] + (250 - z) * 23];
  async function follow(instructions, target) {
    let x = 387,
      z = 261;
    await mouse('mouseDown', at(x, z));
    for (const [index, step] of instructions.entries()) {
      const [, dir, count] = step.match(/([右下左上]{1,2}) (\d+) 格/);
      const dx = Number(dir.includes('右')) - Number(dir.includes('左'));
      const dz = Number(dir.includes('上')) - Number(dir.includes('下'));
      const [, row, col] = step.match(/第 (\d+) 行第 (\d+) 列/);
      assert.deepEqual(
        [x + (index ? dx : 0), z + (index ? dz : 0)],
        [378 + Number(col), 262 - Number(row)],
      );
      const n = Number(count) - Number(index === 0);
      x += dx * n;
      z += dz * n;
      await mouse('mouseMove', at(x, z), true);
    }
    await mouse('mouseUp', at(x, z));
    assert.deepEqual(await run('window.MoBuild.task().state.ground'), target);
    await button('#undo');
    assert.equal(await cells(), 0);
  }
  await follow(steps, ring);
  await key('c');
  await connectivity(8);
  assert.match(await text('circleInfo'), /60 格/);
  await mouse('mouseDown', mapCenter);
  await capture('八连通画圆');
  await mouse('mouseUp', mapCenter);
  assert.equal(await cells(), 60);
  assert.match(await text('msg'), /八连通圆环/);
  const diagonal = await run('window.MoBuild.task().state.ground');
  await connectivity(4);
  await button('#circleGuide');
  assert.doesNotMatch(await text('circleCaption'), /X 387/);
  assert.match(await text('circleCaption'), /84 格/);
  await key('ArrowDown');
  await button('#circleSheet [data-dismiss]');
  await connectivity(8);
  await button('#circleGuide');
  assert.match(await text('circleCaption'), /60 格.*387.*261/);
  assert.match(await text('circlePosition'), /1 \/ 23 段/);
  const diagonalSteps = await directions();
  await key('ArrowRight');
  await key('ArrowRight');
  await key('ArrowRight');
  assert.match(await text('circleInstruction'), /↘ 右下 4 格/);
  assert.match(await text('circleOffset'), /只画落点.*396.*259/);
  await noOverflow();
  await capture('八连通');
  await run("document.getElementById('circleExport').onclick()");
  const diagonalPng = readFileSync(files.get('莫建-画圆-22格-环宽1格-八连通-外圈.png'));
  assert.equal(diagonalPng.toString('hex', 0, 8), '89504e470d0a1a0a');
  if (process.env.MOBUILD_CIRCLE_IMAGES === '1')
    writeFileSync(join(__dirname, '../docs/images/项目-圆形-八连通外圈图.png'), diagonalPng);
  await button('#circleMethod button:first-child');
  await key('ArrowDown');
  assert.match(await text('circleInstruction'), /空 5.*画 3.*留 6.*画 3/);
  await run("document.getElementById('circleExport').onclick()");
  assert.ok(files.has('莫建-画圆-22格-环宽1格-八连通.png'));
  await button('#circleSheet [data-dismiss]');
  await connectivity(4);
  await button('#circleGuide');
  assert.match(await text('circlePosition'), /2 \/ 51 段/);
  await button('#circleSheet [data-dismiss]');
  await connectivity(8);
  await button('#circleGuide');
  assert.match(await text('circlePosition'), /2 \/ 22 行/);
  await button('#circleMethod button:last-child');
  assert.match(await text('circlePosition'), /4 \/ 23 段/);
  await button('#circleSheet [data-dismiss]');
  await button('#undo');
  await key('b');
  await follow(diagonalSteps, diagonal);
  assert.deepEqual(errors, []);
  console.log(
    '圆形工具通过 2D 拖动、同心圆池与环路、四连通 84 格和八连通 60 格复画、PNG、3D 施工与撤销，共',
    coverage,
    '格',
  );
};
