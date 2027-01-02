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
    if (button === 'hover') wc.sendInputEvent({ type: 'mouseMove', x, y: y + dy });
    else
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
  const adjust = async (offset, control, name) => {
    await center('right', 23 * offset);
    await click('moveStructure');
    await click(control);
    assert.equal(await text('itemLabel'), name);
    assert.equal(await text('itemMessage'), '');
    assert.ok(
      await run(
        "return Array.from(el('structureTools').children).every(b=>b.scrollWidth<=b.clientWidth+1)",
      ),
    );
    if (control === 'stoneBridge') await projectImage('桥坡款式', 'MOBUILD_STYLE_IMAGES', target);
    await click('placeItem');
    await center('right', 23 * offset);
    assert.match(await text('cellTitle'), new RegExp(name));
    await action("el('context').hidePopover()");
  };
  await adjust(0, 'stoneBridge', '石拱桥');
  assert.ok((await redMinusBlue()) < 35, '石拱桥的桥面不再使用木板材质');
  await adjust(6, 'stoneSteps', '石阶');
  await adjust(-5, 'grassRamp', '自然草坡');
  assert.equal((await task()).structures.filter((s) => s.style !== 'wood').length, 3);
  if (process.env.MOBUILD_STYLE_IMAGES === '1') {
    await click('home3');
    await click('area3');
    for (let n = 0; n < 9; n++) await key('ArrowRight');
    for (let n = 0; n < 3; n++) await key('ArrowDown');
    for (let n = 0; n < 2; n++) await click('in3');
    const { writeFileSync } = require('node:fs');
    const { join } = require('node:path');
    writeFileSync(join(__dirname, '../docs/images/项目-石桥与草坡.png'), await png());
    await click('area3');
    await click('flat3');
  }
  for (let i = 0; i < 3; i++) await click('undo');
  assert.equal(await base(), detached);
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
  await key('2');
  const { crossingLayout } = await import('./fixtures/crossing-layout.js');
  const { writeProject } = await import('../src/core/project.js');
  const display = writeProject(crossingLayout());
  await action(`const field=el('planFile');const dt=new DataTransfer();
    dt.items.add(new File([${JSON.stringify(display)}],'广场与桥坡.mobuild'));
    field.files=dt.files;return field.onchange()`);
  assert.deepEqual(
    (await task()).structures.map((s) => s.style),
    ['fluorite', 'log', 'grass', 'log', 'log', 'stone'],
  );
  const displayBase = await base();
  if (process.env.MOBUILD_STYLE_IMAGES === '1') {
    await action(
      "el('coords').click();el('jumpX').value=424;el('jumpZ').value=225;el('jumpForm').requestSubmit()",
    );
    await projectImage('广场与友邻中心', 'MOBUILD_STYLE_IMAGES', target);
  }
  for (const [x, z, title, what] of [
    [422, 204, '广场三种坡道', '简木斜坡'],
    [452, 216, '简木板桥', '简木板桥'],
  ]) {
    await action(
      `el('layers').children[0].click();el('coords').click();el('jumpX').value=${x};el('jumpZ').value=${z};el('jumpForm').requestSubmit()`,
    );
    if (z === 204) await projectImage('广场坡道平面', 'MOBUILD_STYLE_IMAGES', target);
    await key('3');
    await click('home3');
    await click('area3');
    await action(
      "if(el('grid').checked)el('grid').click();if(el('names3').checked)el('names3').click();",
    );
    if (z === 204) {
      for (let i = 0; i < 5; i++) await key('ArrowLeft');
    } else await key('ArrowRight');
    await key('ArrowDown');
    await key('ArrowDown');
    for (let i = 0; i < 3; i++) await click('in3');
    if (process.env.MOBUILD_STYLE_IMAGES === '1') {
      const { writeFileSync } = require('node:fs');
      const { join } = require('node:path');
      writeFileSync(join(__dirname, '../docs/images/项目-' + title + '.png'), await png());
    }
    await click('flat3');
    await center();
    assert.match(await text('info3'), new RegExp(what));
    await key('2');
  }
  assert.equal(await base(), displayBase);
  // Pick both independent decks across the same dry trench. The view
  // starts at the midpoint of each bridge and must retain the two layers.
  await action("el('boards').children[1].click()");
  assert.deepEqual(
    (await task()).structures.map((s) => s.style),
    ['stone', 'wood', 'log', 'stone'],
  );
  const dryBase = await base();
  for (const [z, name] of [
    [258, '简木板桥'],
    [259, '石拱桥'],
  ]) {
    await action(
      `el('coords').click();el('jumpX').value=390;el('jumpZ').value=${z};el('jumpForm').requestSubmit()`,
    );
    await key('3');
    await click('home3');
    await click('area3');
    await action(
      "if(el('grid').checked)el('grid').click();if(el('names3').checked)el('names3').click();",
    );
    if (z === 258 && process.env.MOBUILD_STYLE_IMAGES === '1') {
      await key('ArrowRight');
      await key('ArrowDown');
      await key('ArrowDown');
      await click('in3');
      const { writeFileSync } = require('node:fs');
      const { join } = require('node:path');
      writeFileSync(join(__dirname, '../docs/images/项目-干沟双桥.png'), await png());
    }
    await click('flat3');
    await center();
    assert.match(await text('info3'), new RegExp(name + '.*长 6 格'));
    await key('2');
  }
  assert.equal(await base(), dryBase);
  await action("el('boards').children[2].click()");
  assert.deepEqual(
    (await task()).structures.map((s) => [s.style, s.z, s.w, s.d]),
    [
      ['teak', 217.5, 2, 6],
      ['log', 214, 1, 6],
      ['log', 211, 1, 6],
      ['log', 210, 1, 6],
    ],
  );
  const eastBase = await base();
  const saveEast = async (title) => {
    const { writeFileSync } = require('node:fs');
    const { join } = require('node:path');
    writeFileSync(join(__dirname, '../docs/images/项目-' + title + '.png'), await png());
  };
  for (const z of [214, 218, 211, 210]) {
    await action(
      "el('coords').click();el('jumpX').value=452;el('jumpZ').value=" +
        z +
        ";el('jumpForm').requestSubmit()",
    );
    await key('3');
    await click('home3');
    await click('area3');
    await action(
      "if(el('grid').checked)el('grid').click();if(el('names3').checked)el('names3').click();",
    );
    if (process.env.MOBUILD_STYLE_IMAGES === '1' && z === 214) {
      await click('flat3');
      for (let i = 0; i < 13; i++) await key('ArrowRight');
      await click('in3');
      await click('in3');
      await saveEast('东河四桥俯视');
      for (let i = 0; i < 4; i++) await key('ArrowLeft');
      for (let i = 0; i < 9; i++) await key('ArrowDown');
      await saveEast('东河四桥');
    }
    if (process.env.MOBUILD_STYLE_IMAGES === '1' && z === 218) {
      for (let i = 0; i < 7; i++) await key('ArrowRight');
      for (let i = 0; i < 2; i++) await key('ArrowDown');
      for (let i = 0; i < 4; i++) await click('in3');
      await saveEast('庭院柚木桥');
    }
    await click('flat3');
    await center();
    assert.match(
      await text('info3'),
      z === 218 ? /庭院柚木桥.*长 6 格.*宽 2 格.*高半格/ : /简木板桥.*长 6 格/,
    );
    if (z === 218) {
      // Replace the east river bridge without entering a size. A fixed
      // four-tile span cannot reach both banks at this exact location.
      await center('right');
      await click('collectStructure');
      const empty = await base();
      await action("el('layers').children[0].click()");
      await click('teakBridge');
      for (let i = 0; i < 3; i++) await click('in3');
      await center('hover');
      assert.match(await text('itemMessage'), /桥/);
      await key('e');
      assert.equal(await run("return el('structureLength').value"), 'auto');
      assert.equal(await run("return el('structureWidth').disabled"), true);
      assert.equal(await text('itemMessage'), '');
      assert.match(await text('structureGuide'), /总长 6 格，净跨 5 格/);
      assert.equal(await base(), empty);
      await action("el('structureLength').value='4';el('structureLength').onchange()");
      assert.match(await text('itemMessage'), /桥/);
      await action("el('structureLength').value='auto';el('structureLength').onchange()");
      assert.equal(await text('itemMessage'), '');
      await key('f');
      const bridge = (await task()).structures.find((s) => s.style === 'teak');
      assert.deepEqual(bridge, {
        kind: 'bridge',
        style: 'teak',
        x: 449,
        z: 217.5,
        w: 2,
        d: 6,
        turn: 1,
      });
      await click('undo');
      assert.equal(await base(), empty);
      if (process.env.MOBUILD_BRIDGE_FIT_IMAGES === '1') {
        // Capture only after the placement check. Showing a hidden window
        // for a screenshot can cause a new native pointer event on macOS.
        await click('teakBridge');
        await new Promise((resolve) => setTimeout(resolve, 3000));
        for (const valid of [false, true]) {
          await click('flat3');
          await center('hover');
          if (valid) await key('e');
          assert.equal((await text('itemMessage')) === '', valid);
          for (let i = 0; i < 5; i++) await key('ArrowRight');
          for (let i = 0; i < 8; i++) await key('ArrowDown');
          await projectImage(
            valid ? '自适应桥' : '自适应桥红框',
            'MOBUILD_BRIDGE_FIT_IMAGES',
            target,
          );
        }
        await key('Escape');
      }
      await click('undo');
      assert.equal(await base(), eastBase);
    }
    await key('2');
  }
  assert.equal(await base(), eastBase);
  assert.deepEqual(errors, []);
  console.log(
    '桥坡通过蔷薇水庭、林湾岛、广场半格、干沟双桥和东河四桥的放置、三维拾取、换款、重开、出图和撤销检查',
  );
};
