const assert = require('node:assert/strict');

// Drive the public UI and inspect exported project state, without adding
// editor internals or test-only commands to the preload bridge.
module.exports = async function testLayers({
  win,
  run,
  button,
  choose,
  frame,
  press,
  click,
  base,
  text,
  submitName,
  count,
  projectImage,
  files,
  fileInput,
}) {
  const tap = async (selector) => {
    await run('document.querySelector(' + JSON.stringify(selector) + ').click()');
    await frame();
  };
  const group = (n) => '#layerList [data-layer="' + n + '"]';
  const step = (n) => '#layerList [data-step="' + n + '"]';
  const order = () =>
    run("[...document.querySelectorAll('.layer-row')].map(el=>+el.dataset.layer)");
  const drag = async (from, to) => {
    await run(`(()=>{
      const source=document.querySelector(${JSON.stringify(from)});
      const target=document.querySelector(${JSON.stringify(to)});
      const dataTransfer=new DataTransfer();
      for(const [e,node] of [['dragstart',source],['dragover',target],['drop',target],['dragend',source]])
        node.dispatchEvent(new DragEvent(e,{bubbles:true,cancelable:true,dataTransfer}));
    })()`);
    await frame();
  };
  const trace = async (selector, canvas, photo) => {
    const view = "document.getElementById('" + canvas + "').toDataURL()";
    const send = async (event) => {
      await run(
        `document.querySelector('${selector}').dispatchEvent(new PointerEvent('${event}'))`,
      );
      await frame();
    };
    await frame();
    await run(`window.savedPixels = ${view}; true`);
    await send('pointerenter');
    assert.equal(await run(`window.savedPixels === ${view}`), false, canvas + ' 悬停显示范围');
    if (photo) await projectImage(photo);
    await send('pointerleave');
    assert.equal(await run(`window.savedPixels === ${view}`), true, canvas + ' 移开还原画面');
    await run('delete window.savedPixels');
  };
  await button('exampleProject');
  await button('fit');
  const original = await base();
  assert.deepEqual(await order(), [3, 2, 1]);
  assert.equal(await text('activeLayer'), '山顶花园与喷泉');
  await tap(group(3) + ' .layer-fold');
  assert.equal(await count('.step-row'), 2);
  await projectImage('图层');
  await trace(step(3) + ' .choose-step', 'board', '图层高亮');
  await trace(group(2) + ' .choose-layer', 'board');
  await tap(group(2) + ' .layer-eye');
  assert.equal(await text('layerPreviewInfo'), '已隐藏「蔷薇水庭」');
  assert.equal(await run("document.body.classList.contains('layer-preview')"), true);
  assert.equal(await run("document.getElementById('projectDock').offsetWidth>0"), true);
  assert.equal(
    await run('(()=>{try {window.MoBuild.task();return false}catch{return true}})()'),
    true,
  );
  await projectImage('图层预览');
  await button('delete');
  await choose('modes', 1);
  await button('home3');
  await frame();
  assert.equal(await text('layerPreviewName'), '图层预览');
  await tap(group(2) + ' .layer-eye');
  assert.equal(await run("document.getElementById('layerPreviewBar').hidden"), true);
  assert.equal(await base(), original);
  await trace(group(2) + ' .choose-layer', 'tags3');
  await choose('modes', 0);
  await tap(step(3) + ' button:last-child');
  assert.match(await text('layerPreviewInfo'), /3 \/ 4.*山顶花园与喷泉/);
  await button('earlierStep');
  assert.match(await text('layerPreviewInfo'), /2 \/ 4.*蔷薇水庭/);
  assert.equal(await count(step(2) + '.current'), 1);
  assert.equal(await count(group(2) + '.current'), 1);
  await button('laterStep');
  await press('Escape');
  assert.equal(await text('state'), '示例项目');
  assert.equal(await base(), original);
  assert.equal(await count(step(2)), 0);
  assert.equal(await count(group(3) + '.current'), 1);
  await press('F7');
  assert.equal(await run("document.querySelector('.library-scroll').offsetWidth"), 0);
  await tap(group(2) + ' .layer-fold');
  await tap(group(1) + ' .layer-fold');
  await tap(step(4) + ' .choose-step');
  await run(
    `document.querySelector('${step(3)} .choose-step').dispatchEvent(new MouseEvent('click',{shiftKey:true,bubbles:true}))`,
  );
  assert.equal(await text('selectedStepCount'), '已选 2 步');
  await button('moveSelectedSteps');
  await button('stepsToNewLayer');
  await submitName('庭院修改');
  assert.equal(await text('activeLayer'), '庭院修改');
  assert.equal(await count('.layer-row.current + .step-list .step-row'), 2);
  assert.equal(await base(), original);
  await run(
    `document.querySelector('${step(3)}').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:135,clientY:265}))`,
  );
  assert.equal(await run("document.getElementById('stepMenu').matches(':popover-open')"), true);
  await button('renameStep');
  await submitName('水庭入口');
  assert.equal(
    await run(`document.querySelector('${step(3)} .choose-step').textContent.trim()`),
    '水庭入口',
  );
  assert.equal(await base(), original);
  await run(`document.querySelector('${step(3)} .choose-step').focus()`);
  const layerKey = async (key, metaKey = false) => {
    await run(
      `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key:'${key}',metaKey:${metaKey},bubbles:true,cancelable:true}))`,
    );
    await frame();
  };
  await layerKey('a', true);
  assert.equal(await text('selectedStepCount'), '已选 2 步');
  await layerKey('Backspace');
  assert.equal(await run("document.getElementById('removeDialog').open"), true);
  await button('confirmRemove');
  assert.equal(await count('.step-row'), 2);
  await button('undo');
  assert.equal(await count('.step-row'), 4);
  assert.equal(await base(), original);
  await drag(step(3) + ' .choose-step', group(3));
  assert.equal(await text('activeLayer'), '山顶花园与喷泉');
  await drag(group(4) + ' .choose-layer', group(1));
  assert.deepEqual(await order(), [3, 2, 1, 4]);
  await button('undo');
  assert.deepEqual(await order(), [4, 3, 2, 1]);
  await button('redo');
  assert.deepEqual(await order(), [3, 2, 1, 4]);
  await tap(group(1) + ' .choose-layer');
  await button('layerOptions');
  await button('mergeLayer');
  assert.deepEqual(await order(), [3, 2, 4]);
  assert.equal(await base(), original);
  await tap(group(2) + ' .choose-layer');
  await button('layerOptions');
  await button('deleteLayer');
  assert.equal(await run("document.getElementById('removeDialog').open"), true);
  await button('confirmRemove');
  assert.equal(await count('#instances button'), 2);
  assert.equal(await run('window.MoBuild.task().state.items.length'), 13);
  await button('undo');
  assert.equal(await count('#instances button'), 3);
  assert.equal(await base(), original);
  await button('expandLayers');
  await choose('boards', 1);
  assert.deepEqual(await order(), [3, 2, 1]);
  await choose('boards', 0);
  assert.deepEqual(await order(), [3, 2, 4]);
  await button('closeProject');
  await button('discardClose');
  // New work belongs to the selected layer in 2D and 3D. Empty gestures and
  // blocked edits must neither move the undo cursor nor manufacture a step.
  await button('newProject');
  await run(
    "document.getElementById('projectName').value='分层测试';document.getElementById('projectForm').requestSubmit()",
  );
  await frame();
  await press('N', 'KeyN', true, true);
  assert.equal(await run("document.getElementById('nameDialog').open"), true);
  await submitName('北岸铺路');
  await choose('layers', 1);
  await button('fit');
  await click(510, 280);
  assert.equal(
    await run("document.querySelector('.layer-row.current .layer-size').textContent"),
    '1',
  );
  await tap(group(2) + ' .layer-lock');
  await click(551, 280);
  assert.match(await text('msg'), /锁定/);
  await tap(group(1) + ' .choose-layer');
  await choose('swatches', 3);
  await click(510, 280);
  assert.match(await text('msg'), /锁定/);
  assert.equal(
    await run("document.querySelector('.layer-row.current .layer-size').textContent"),
    '0',
  );
  await click(551, 280);
  assert.equal(
    await run("document.querySelector('.layer-row.current .layer-size').textContent"),
    '1',
  );
  await click(510, 280, 'right');
  await button('revealStep');
  assert.equal(await text('activeLayer'), '北岸铺路');
  assert.equal(await count('.step-row.current'), 1);
  await tap(group(2) + ' .layer-lock');
  await button('layerOptions');
  await button('renameLayer');
  const long = '北岸铺路与绿化'.repeat(8);
  await submitName(long);
  assert.equal(await text('activeLayer'), long);
  const fits = () =>
    run(
      `['#projectDock','#layerList','#layerPanel','footer'].every(id=>{const el=document.querySelector(id);return el.scrollWidth<=el.clientWidth+1})`,
    );
  assert.ok(await fits(), '长图层名不能挤出面板');
  win.setContentSize(800, 560);
  await frame();
  await press('F7');
  await frame();
  assert.ok(await fits(), '窄窗口可展开图层面板');
  assert.ok(await run("document.getElementById('layerList').offsetWidth>0"));
  win.setContentSize(1360, 800);
  await frame();
  await press('F7');
  await tap(group(1) + ' .layer-lock');
  await button('save');
  const saved = require('node:fs').readFileSync(files.get('分层测试.mobuild'), 'utf8');
  const stack = JSON.parse(saved).boards[0].stack;
  assert.equal(stack.active, 2);
  assert.equal(stack.layers.find((l) => l.id === 1).locked, true);
  assert.deepEqual(
    stack.steps.map((s) => s.layer),
    [2, 1],
  );
  await button('closeProject');
  await fileInput('planFile', saved, '分层测试.mobuild');
  assert.equal(await text('activeLayer'), long);
  assert.equal(await count('.layer-lock[aria-pressed=true]'), 1);
  await button('closeProject');
  if (await run("document.getElementById('closeDialog').open")) await button('discardClose');
};
