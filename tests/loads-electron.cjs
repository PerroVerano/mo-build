const assert = require('node:assert/strict');

module.exports = async function loads({
  target,
  projectImage,
  run,
  action,
  click,
  frame,
  openExample,
  mouse,
  drag,
  key,
  items,
  base,
  png,
  jump,
  position,
}) {
  const text = (id) => run(`return el('${id}').textContent`);
  const attr = (id, name) => run(`return el('${id}').getAttribute('${name}')`);
  const before = await openExample('区域负荷');
  const original = await base();
  const totals = () =>
    run('return window.MoBuild.task().state.areaLoad.regions.map(a=>[a.id,a.value])');
  assert.deepEqual(await totals(), [
    ['D4', 9975],
    ['D5', 10000],
    ['E4', 7975],
    ['E5', 3750],
  ]);
  await action(jump);
  const baseline = await png();
  await click('loadToggle');
  assert.equal(await attr('toggleLoads', 'aria-pressed'), 'true');
  assert.equal(await run("return el('loadList').children.length"), 4);
  assert.match(await text('loadBalance'), /剩余 6250/);
  await click('loadCount');
  assert.match(await text('loadItems'), /橘子茶壶组×1 台面150/);
  assert.match(await text('loadItems'), /映央大圆桌×1 跨区50/);
  await click('loadCount');
  assert.ok((await png()).equals(baseline), '区域底色和标牌不写入二维导出');
  await action("document.querySelector('#catalogue [data-item=flower]').click()");
  const hover = async (point) => {
    mouse('mouseMove', point);
    await frame();
    return text('loadPreview');
  };
  assert.match(await hover([382, 257]), /D4.*10050.*\+75.*超出 50/);
  assert.match(await text('itemMessage'), /D4.*超出 50/);
  await drag([382, 257]);
  assert.equal(await base(), original);
  assert.match(await hover([385, 257]), /D5.*10075.*超出 75/);
  await key('f');
  assert.equal(await base(), original);
  assert.match(await hover([385, 253]), /E5.*3825.*\+75/);
  await key('f');
  assert.equal((await items()).length, before.length + 1);
  assert.deepEqual((await totals()).at(-1), ['E5', 3825]);
  await click('undo');
  assert.equal(await base(), original);
  await click('redo');
  assert.deepEqual((await totals()).at(-1), ['E5', 3825]);
  await click('undo');

  // Replace one flower with a 100-point table to reach the exact ceiling.
  await drag([381, 263]);
  await key('r');
  assert.deepEqual((await totals())[0], ['D4', 9900]);
  await action('document.querySelector(\'#catalogue [data-item="hab:1516"]\').click()');
  assert.match(await hover([382, 257]), /D4.*10000.*已达上限/);
  await key('f');
  assert.deepEqual((await totals())[0], ['D4', 10000]);
  await action('document.querySelector(\'#catalogue [data-item="hab:1550"]\').click()');
  assert.match(await hover([382, 257]), /D4.*10150/);
  await key('f');
  assert.equal(await run("return el('tabletop').open"), true);
  assert.match(await text('tableLoad'), /D4.*10150/);
  assert.match(await text('tableStatus'), /超出 150/);
  assert.equal(await run("return el('applyTable').disabled"), true);
  await click('cancelTable');
  await key('Escape');
  await click('undo');
  await click('undo');
  assert.equal(await base(), original);

  // Two members are valid on the ground, but not in a region already at its limit.
  await drag([396, 247.3], [400, 246.7]);
  assert.match(await text('batchLoad'), /250/);
  await click('batchCopy');
  await position(385, 257);
  assert.match(await text('batchNote'), /D5.*超出 250/);
  assert.equal(await run("return el('batchApply').disabled"), true);
  assert.equal(await base(), original);
  await key('Escape');
  await key('Escape');
  await key('Escape');

  await action("el('loadList').querySelector('[value=D4]').click()");
  assert.match(await text('loadReading'), /D4.*9975/);
  assert.match(await text('loadBalance'), /剩余 25/);
  await click('loadCount');
  await action(`el('coords').click();el('jumpX').value=384;el('jumpZ').value=256;
    el('jumpForm').requestSubmit();el('minus').click();el('minus').click();el('drawer').scrollTop=0;el('hideNavigator').click();`);
  await projectImage('区域负荷', 'MOBUILD_LOAD_IMAGES', target);
  await click('loadCount');
  await action("el('modes').children[1].click();el('area3').click()");
  await projectImage('三维负荷', 'MOBUILD_LOAD_IMAGES', target);
  const withGrid = await png();
  await click('toggleLoads');
  assert.equal(await attr('loadToggle', 'aria-expanded'), 'false');
  assert.ok((await png()).equals(withGrid), '区域网格不写入三维导出');
  await click('toggleLoads');
  await action("el('loadList').querySelector('[value=D5]').click()");
  assert.match(await text('loadReading'), /D5.*10000/);
  assert.match(await text('loadBalance'), /已达上限/);
  assert.equal(await base(), original);
  await action(
    "el('flat3').click();el('quick3').children[1].click();document.querySelector('#catalogue [data-item=flower]').click()",
  );
  const center = await run(
    "const r=el('scene').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]",
  );
  for (const dy of [0, 15, 30, 45, 60, 75]) {
    target.webContents.sendInputEvent({
      type: 'mouseMove',
      x: Math.round(center[0]),
      y: Math.round(center[1] + dy),
    });
    await frame();
    if ((await text('itemMessage')).includes('超出 75')) break;
  }
  assert.match(await text('itemMessage'), /D5.*超出 75/);
  assert.match(await text('loadPreview'), /D5.*10075/);
  await key('f');
  assert.equal(await base(), original);
  await key('Escape');
  await action("el('modes').children[0].click()");
  assert.equal(await attr('toggleLoads', 'aria-pressed'), 'true');
  assert.equal(await run("return el('loadList').scrollWidth<=el('loadList').clientWidth+1"), true);
  console.log('区域负荷通过区块定位、超限拦截、批量预览、撤销重做、2D/3D 视图与出图隔离测试');
};
