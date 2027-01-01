const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

// Use the self-contained page without a local item database or developer hooks.
// Send actual pointer events so capture, canvas positioning and drags are exercised.
module.exports = async function furniture(target, projectImage) {
  const { wc, errors, run, frame, action, click, key, items, base, png } =
    require('./offline-editor.cjs')(target);
  const title = () => run('return el("batchToolbar").hidden ? "" : el("batchTitle").textContent');
  const position = (x, z) =>
    action(`el('batchX').value=${x};el('batchZ').value=${z};el('batchLocate').click()`);
  async function openExample(name) {
    const sample = readFileSync(join(__dirname, '../examples/' + name + '.mobuild'), 'utf8');
    await run(`return (async()=>{
    const data=new DataTransfer();
    data.items.add(new File([${JSON.stringify(sample)}],'${name}.mobuild'));
    await window.ondrop({dataTransfer:data,preventDefault(){}});
    return true;
  })()`);
    await frame();
    const placed = await items();
    assert.deepEqual(placed, JSON.parse(sample).boards[0].plan.items);
    return placed;
  }
  const initial = await openExample('茶桌试摆'),
    unchanged = await base();
  await key('v');
  assert.equal(await title(), '框选家具');
  await action(
    "el('coords').click(); el('jumpX').value=394; el('jumpZ').value=249; el('jumpForm').requestSubmit()",
  );
  const origin = () =>
    run(
      `const d=document.body.classList.contains('in3d'), r=el(d?'scene':'board').getBoundingClientRect();return [r.left+r.width/2+(d?0:15),r.top+r.height/2+(d?0:11)]`,
    );
  let [cx, cy] = await origin();
  const mouse = (type, [gx, gz], modifiers = [], button = 'left') =>
    wc.sendInputEvent({
      type,
      x: Math.round(cx + (gx - 394) * 23),
      y: Math.round(cy - (gz - 249) * 23),
      button,
      clickCount: 1,
      modifiers,
    });
  const drag = async (start, end, modifiers = [], button = 'left') => {
    mouse('mouseDown', start, modifiers, button);
    if (end) mouse('mouseMove', end, [...modifiers, 'leftButtonDown']);
    mouse('mouseUp', end || start, modifiers, button);
    await frame();
  };
  await drag([387, 252], [394, 247]);
  assert.equal(await title(), '已选 3 件');
  await drag([397, 249], null, ['shift']);
  assert.equal(await title(), '已选 4 件');
  await drag([398, 250], [396, 248], ['shift']);
  assert.equal(await title(), '已选 3 件');
  assert.equal(await base(), unchanged);
  await drag([390, 249], null, [], 'right');
  assert.match(await run("return el('context').textContent"), /复制所选家具/);
  await action("el('context').hidePopover()");
  await key('g', { metaKey: true });
  assert.equal(await title(), '家具组 · 3 件');
  const grouped = await items();
  assert.ok(
    grouped[0].groupId && grouped.slice(0, 3).every((o) => o.groupId === grouped[0].groupId),
  );
  // The candles share a carrier, not its island group or its undo history.
  await drag([390, 249], null, [], 'right');
  await click('contextTable');
  assert.match(await run("return el('tableLoad').textContent"), /负荷.*1050.*E5/);
  assert.ok(await run("return el('tabletop').open"));
  const grid = await run(
    "const r=el('tableGrid').getBoundingClientRect();return [r.left,r.bottom,r.width/10]",
  );
  const topPoint = ([x, y]) => [
    394 + (grid[0] + x * grid[2] - cx) / 23,
    249 + (cy - grid[1] + y * grid[2]) / 23,
  ];
  const count = () => run("return el('tableGrid').querySelectorAll('.selected').length");
  await drag(topPoint([0.3, 6.5]), topPoint([9.8, 3.7]));
  assert.equal(await count(), 3);
  await drag(topPoint([5, 5]), null, ['shift']);
  assert.equal(await count(), 2);
  await click('groupTop');
  assert.match(await run("return el('tableDetail').textContent"), /已编组/);
  await key('e');
  assert.match(await run("return el('tableStatus').textContent"), /重叠/);
  await drag(topPoint([1, 5]), topPoint([1, 6]));
  assert.match(await run("return el('tableDetail').textContent"), /0, 5/);
  await key('ArrowDown');
  await key('d', { metaKey: true });
  assert.equal(await run("return el('tableCount').textContent"), '7 件');
  await key('g', { ctrlKey: true, shiftKey: true });
  assert.match(await run("return el('tableDetail').textContent"), /已选 2/);
  await key('Delete');
  assert.equal(await run("return el('tableCount').textContent"), '5 件');
  await click('tableUndo');
  await click('tableUndo');
  assert.match(await run("return el('tableDetail').textContent"), /已编组/);
  await key('a', { ctrlKey: true });
  assert.equal(await count(), 7);
  await key('e');
  await drag(topPoint([5, 1]));
  assert.equal(await count(), 2);
  await projectImage('台面编组', 'MOBUILD_FURNITURE_IMAGES', target);
  assert.match(await run('try {window.MoBuild.task()} catch(e) { return e.message }'), /对话框/);
  await click('applyTable');
  const saved = await items();
  assert.equal(saved[0].groupId, grouped[0].groupId);
  assert.equal(saved[0].top.length, 7);
  assert.equal(saved[0].top[1].groupId, saved[0].top[2].groupId);
  assert.ok(saved[0].top[1].groupId && saved[0].top[5].groupId);
  assert.notEqual(saved[0].top[1].groupId, saved[0].top[5].groupId);
  assert.deepEqual(
    saved[0].top.map((o) => o.turn),
    [2, 1, 1, 1, 1, 1, 1],
  );
  await click('undo');
  assert.deepEqual(await items(), grouped);
  await drag([386, 249]);
  assert.equal(await title(), '');
  await drag([388.5, 249.5]);
  assert.equal(await title(), '家具组 · 3 件');
  await drag([390, 249], [390.5, 251]);
  const moved = await items();
  assert.deepEqual(
    moved,
    grouped.map((o, i) => (i < 3 ? { ...o, x: o.x + 0.5, z: o.z + 2 } : o)),
  );
  await key('ArrowLeft');
  assert.equal((await items())[1].x, 388.5);
  await click('batchRotate');
  assert.equal(await title(), '旋转 3 件');
  assert.equal((await items())[0].turn, 0);
  await key('Enter');
  const rotated = await items();
  assert.deepEqual(
    rotated.map((o) => o.turn),
    [1, 0, 2, 0, 0],
  );
  assert.deepEqual(rotated[0].top, initial[0].top);
  await key('d', { ctrlKey: true });
  await position(rotated[0].x, rotated[2].z);
  assert.ok(
    await run("return el('batchApply').disabled && el('batchNote').textContent.includes('重叠')"),
  );
  await key('Escape');
  assert.deepEqual(await items(), rotated);
  await click('batchCopy');
  await position(396, 251);
  await click('batchApply');
  const copied = await items();
  assert.equal(copied.length, 8);
  assert.notEqual(copied[5].groupId, grouped[0].groupId);
  assert.deepEqual(copied[5].top, initial[0].top);
  await key('g', { ctrlKey: true, shiftKey: true });
  assert.equal(await title(), '已选 3 件');
  assert.ok((await items()).slice(5).every((o) => o.groupId === undefined));
  await key('Delete');
  assert.deepEqual(await items(), rotated);
  await click('undo');
  assert.equal((await items()).length, 8);
  await click('redo');
  assert.deepEqual(await items(), rotated);
  await drag([391, 251]);
  assert.equal(await title(), '家具组 · 3 件');
  await action("el('modes').children[1].click();el('area3').click();el('flat3').click()");
  assert.equal(await title(), '家具组 · 3 件');
  await key('Escape');
  [cx, cy] = await origin();
  await drag([400, 250], [396, 248]);
  assert.equal(await title(), '已选 2 件');
  await drag([397, 249], [397, 248]);
  assert.deepEqual(
    (await items()).slice(3),
    initial.slice(3).map((o) => ({ ...o, z: o.z - 1 })),
  );
  await click('batchGroup');
  assert.equal(await title(), '家具组 · 2 件');
  await key('e');
  await key('f');
  assert.deepEqual(
    (await items()).slice(3).map((o) => o.turn),
    [1, 1],
  );
  await action("el('modes').children[0].click()");
  assert.equal(await title(), '家具组 · 2 件');
  await key('a', { metaKey: true });
  assert.equal(await title(), '已选 5 件');
  await key('m');
  await position(413, 218);
  assert.equal(await run("return el('batchApply').disabled"), true);
  await key('Escape');
  await key('Escape');
  assert.equal(await title(), '');
  await key('a', { ctrlKey: true });
  const example = await openExample('家具编组');
  assert.equal(await title(), '');
  const jump =
    "el('coords').click(); el('jumpX').value=394; el('jumpZ').value=249; el('jumpForm').requestSubmit()";
  await action(jump);
  [cx, cy] = await origin();
  const original2D = await png();
  assert.match(await run("return el('loadReading').textContent"), /E5.*1700/);
  // Drag on an empty floor in normal item mode without activating V first.
  await drag([396, 251], [400, 248]);
  assert.equal(await title(), '已选 2 件');
  await key('a', { ctrlKey: true });
  await drag([392.5, 249.5]);
  assert.equal(await title(), '家具组 · 3 件');
  assert.equal(example[0].top[1].groupId, example[0].top[4].groupId);
  await key('d', { ctrlKey: true });
  await position(389, 252);
  assert.match(await run("return el('loadPreview').textContent"), /E5.*3150.*\+1450/);
  assert.ok((await png()).equals(original2D), '2D 导出应忽略复制预览和选框');
  await key('Escape');
  assert.deepEqual(await items(), example);
  await action(`
    const r=el('board').getBoundingClientRect();
    for(let i=0;i<2;i++) el('board').dispatchEvent(new WheelEvent('wheel',{
      deltaY:-270,clientX:r.left+r.width/2+15,clientY:r.top+r.height/2+11
    }));
    el('hideNavigator').click();
  `);
  await projectImage('框选家具', 'MOBUILD_FURNITURE_IMAGES', target);
  await action("el('modes').children[1].click();el('home3').click();el('area3').click()");
  await projectImage('三维编组', 'MOBUILD_FURNITURE_IMAGES', target);
  await key('Escape');
  const original3D = await png();
  [cx, cy] = await origin();
  // In a tilted view the marquee follows the screen axes.
  await drag([380, 256], [393, 243]);
  assert.equal(await title(), '家具组 · 3 件');
  await key('m');
  await position(390, 246);
  assert.equal(await run("return el('batchApply').disabled"), false);
  assert.ok((await png()).equals(original3D), '3D 导出应保留原件且忽略移动预览');
  assert.equal(await title(), '移动 3 件');
  await key('Escape');
  await action("el('modes').children[0].click()");
  await key('a', { ctrlKey: true });
  target.setContentSize(800, 560);
  await frame();
  assert.ok(
    await run(`const bar=el('batchBar'),r=bar.getBoundingClientRect(),stage=el('stage').getBoundingClientRect();
    return bar.scrollWidth<=bar.clientWidth+1 && r.left>=stage.left && r.right<=stage.right && r.bottom<stage.bottom && el('batchDelete').getBoundingClientRect().width>=24`),
  );
  assert.deepEqual(errors, []);
  console.log(
    '家具框选通过 2D、3D 双向框选、整组拖动、旋转、复制、编组、取消编组、删除、独立台面、项目切换和小窗口测试',
  );
  target.setContentSize(1360, 800);
  await frame();
  await key('Escape');
  [cx, cy] = await origin();
  await require('./loads-electron.cjs')({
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
  });
  assert.deepEqual(errors, []);
};
