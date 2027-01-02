const assert = require('node:assert/strict');
const { nativeImage } = require('electron');
const offlineEditor = require('./offline-editor.cjs');

module.exports = async function gardenCrossings(target, projectImage) {
  const { wc, errors, run, action, click, key, frame, base, png } = offlineEditor(target);
  const task = () => run('return window.MoBuild.task().state');
  const text = (id) => run("return el('" + id + "').textContent");
  const original = await base();
  const center = async (button = 'left', dy = 0, flat = false) => {
    const [x, y] = await run(
      `const r=el('${flat ? 'stage' : 'scene'}').getBoundingClientRect();
      return [Math.round(r.left+r.width/2+${flat ? 15 : 0}),Math.round(r.top+r.height/2+${flat ? 11 : 0})]`,
    );
    for (const type of ['mouseDown', 'mouseUp'])
      wc.sendInputEvent({ type, x, y: y + dy, button, clickCount: 1 });
    await frame();
  };
  await action(`document.querySelector('#builtins [aria-label="放置 蔷薇水庭"]').click();
    el('partX').value=425;el('partZ').value=276;el('partZ').onchange();`);
  assert.equal(await text('instanceCount'), '0');
  await click('confirmPart');
  assert.equal((await task()).structures.length, 12);
  const placed = await base();
  await action(
    "el('coords').click();el('jumpX').value=447;el('jumpZ').value=248;el('jumpForm').requestSubmit()",
  );
  await key('3');
  await click('area3');
  await action(
    "if(el('grid').checked)el('grid').click();if(el('names3').checked)el('names3').click();",
  );
  await key('ArrowLeft');
  await key('ArrowLeft');
  await key('ArrowDown');
  await click('in3');
  await click('in3');
  await projectImage('蔷薇水庭桥坡', 'MOBUILD_STRUCTURE_IMAGES', target);
  if (process.env.MOBUILD_STRUCTURE_IMAGES === '1') {
    await click('home3');
    await click('latest3');
    await key('+');
    const { writeFileSync } = require('node:fs');
    const { join } = require('node:path');
    writeFileSync(join(__dirname, '../docs/images/项目-蔷薇水庭全景.png'), await png());
  }
  await click('area3');
  await click('flat3');
  await center();
  assert.match(await text('info3'), /木桥/);
  // The PNG contains only the viewport. Sample a small central patch of
  // the deck to avoid a single plank seam and check the river after removal.
  const redMinusBlue = async () => {
    const image = nativeImage.createFromBuffer(await png());
    const { width, height } = image.getSize();
    const data = image
      .crop({ x: Math.floor(width / 2) - 3, y: Math.floor(height / 2) - 3, width: 6, height: 6 })
      .toBitmap();
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += data[i + 2] - data[i];
    return (sum * 4) / data.length;
  };
  assert.ok((await redMinusBlue()) > 30, '俯视 PNG 中心应是木桥面');
  for (const gain of [0.5, 2, 4]) {
    await action("el('gain').value=" + gain + ";el('gain').oninput()");
    await center('left', 23 * 6);
    assert.match(await text('info3'), /木坡道.*北.*第 2 层/);
  }
  await key('5');
  await center();
  assert.match(await text('info3'), /木桥/);
  await click('detachPart');
  assert.equal((await task()).components, undefined);
  const detached = await base();
  await action("el('quick3').children[2].click()");
  await center('right');
  assert.match(await text('cellTitle'), /木桥/);
  await click('collectStructure');
  assert.equal((await task()).structures.length, 11);
  await action("el('quick3').children[0].click()");
  await center();
  assert.match(await text('info3'), /水域|河流/);
  await key('5');
  await action("el('gain').value=2;el('gain').oninput()");
  assert.ok((await redMinusBlue()) < -30, '收回木桥后，俯视 PNG 中心露出水面');
  await click('undo');
  assert.equal(await base(), detached);
  await center('right');
  await click('turnStructure');
  assert.match(await text('itemLabel'), /木桥/);
  assert.match(await text('itemMessage'), /桥/);
  assert.equal(await base(), detached);
  await key('e');
  assert.equal(await text('itemMessage'), '');
  await action("el('structureWidth').value='1';el('structureWidth').onchange()");
  assert.equal(await text('itemMessage'), '');
  await projectImage('调整木桥', 'MOBUILD_CROSSING_IMAGES', target);
  await click('placeItem');
  assert.equal((await task()).structures.filter((s) => s.kind === 'bridge' && s.w === 1).length, 1);
  await click('undo');
  assert.equal(await base(), detached);
  await action("el('layers').children[0].click()");
  await center();
  assert.match(await text('itemLabel'), /木桥/);
  await click('cancelItem');
  await click('woodRamp');
  assert.equal(await run("return el('structureSpan').hidden"), true);
  await click('cancelItem');
  await center('right');
  await click('copyStructure');
  assert.equal(await run("return el('collectItem').disabled"), true);
  await click('cancelItem');
  assert.equal(await base(), detached);
  await key('2');
  await action(
    "el('coords').click();el('jumpX').value=447;el('jumpZ').value=242;el('jumpForm').requestSubmit()",
  );
  await center('right', 0, true);
  assert.match(await text('cellTitle'), /木坡道/);
  await click('collectStructure');
  assert.equal((await task()).structures.filter((s) => s.kind === 'ramp').length, 7);
  await click('undo');
  assert.equal(await base(), detached);
  await click('undo');
  assert.equal(await base(), placed);
  await click('undo');
  assert.equal(await base(), original);
  await key('3');
  await center();
  assert.doesNotMatch(await text('info3'), /木桥|木坡道/);
  await key('2');
  await click('exampleProject');
  for (const [index, x] of [448, 368].entries()) {
    if (index) await action("el('boards').children[1].click()");
    const sample = (await task()).structures;
    assert.equal(sample.filter((s) => s.kind === 'bridge').length, 6);
    assert.equal(sample.filter((s) => s.kind === 'ramp').length, 14);
    await action(
      "el('layers').children[0].click();el('coords').click();el('jumpX').value=" +
        x +
        ";el('jumpZ').value=255;el('jumpForm').requestSubmit()",
    );
    await key('3');
    await click('home3');
    await click('area3');
    await action(
      "if(el('grid').checked)el('grid').click();if(el('names3').checked)el('names3').click();",
    );
    await key('ArrowDown');
    await key('ArrowDown');
    await click('in3');
    await click('in3');
    if (!index) {
      for (let i = 0; i < 6; i++) await key('ArrowRight');
      await projectImage('林湾岛桥坡', 'MOBUILD_CROSSING_IMAGES', target);
    }
    await click('flat3');
    for (const original of [false, true]) {
      if ((await run("return el('base3').checked")) !== original) await click('base3');
      await center();
      assert.match(await text('info3'), /木坡道.*东.*第 3 层/);
    }
    await key('2');
  }
  await action(
    "el('coords').click();el('jumpX').value=449;el('jumpZ').value=208;el('jumpForm').requestSubmit()",
  );
  await key('3');
  if (await run("return el('base3').checked")) await click('base3');
  await click('home3');
  await click('area3');
  await key('ArrowDown');
  await key('ArrowDown');
  await click('in3');
  await click('in3');
  await projectImage('南岸运河', 'MOBUILD_CROSSING_IMAGES', target);
  await click('flat3');
  await center();
  assert.match(await text('info3'), /木桥.*长 6 格/);
  assert.deepEqual(errors, []);
  console.log('蔷薇水庭与林湾岛通过木桥与木坡道的放置、三维拾取、收回、出图和撤销检查');
};
