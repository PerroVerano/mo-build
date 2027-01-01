const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

async function openSample(target) {
  const sample = readFileSync(join(__dirname, '../examples/茶桌试摆.mobuild'), 'utf8');
  const contents = await target.webContents.executeJavaScript(`(async()=>{
    const files=new DataTransfer();
    files.items.add(new File([${JSON.stringify(sample)}],'茶桌试摆.mobuild'));
    await window.ondrop({dataTransfer:files,preventDefault(){}});
    return window.MoBuild.task().state.items;
  })()`);
  assert.deepEqual(contents, JSON.parse(sample).boards[0].plan.items);
}

module.exports = async function tabletop({
  run,
  frame,
  click,
  mouse,
  base,
  taskState,
  win,
  center,
}) {
  const original = await base();
  const get = (id) => 'document.getElementById(' + JSON.stringify(id) + ')';
  const text = (id) => run(get(id) + '.textContent');
  const fire = async (id) => {
    await run(get(id) + '.click()');
    await frame();
  };
  const change = async (id, value) => {
    await run(
      `${get(id)}.value=${JSON.stringify(value)};${get(id)}.dispatchEvent(new Event('input'))`,
    );
    await frame();
  };
  const place = async (n) => {
    await fire('openItems');
    await fire('dbReset');
    await change('dbSearch', String(n));
    if (n === 1550) assert.match(await text('dbNote'), /4 × 4 小格/);
    await fire('dbPlace');
  };
  const key = async (key) => {
    await run(
      `${get('tableGrid')}.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},bubbles:true,cancelable:true}))`,
    );
    await frame();
  };
  const choose = async (n) => {
    await change('tableSearch', String(n));
    assert.ok(
      await run(
        `!!document.querySelector('#tableChoices button[data-choice="game:9:${n}"]:enabled')`,
      ),
    );
    await run(`document.querySelector('#tableChoices button[data-choice="game:9:${n}"]').click()`);
    await frame();
  };
  const at = ([x, y]) =>
    run(`(()=>{
    const r=document.getElementById('tableGrid').getBoundingClientRect();
    return [Math.round(r.x+${x}*r.width/10),Math.round(r.bottom-${y}*r.height/10)];
  })()`);
  const open = () => run(get('tabletop') + '.open');
  const undo = async () => {
    win.webContents.send('workbench:command', 'undo');
    await frame();
  };
  const point = center || [510, 280];
  await place(1515);
  if (!center) {
    await fire('editTable');
    assert.ok(await open());
    await choose(1550);
    await key('f');
    await fire('applyTable');
    assert.equal(await base(), original);
    assert.match(await text('editTableLabel'), /1 件/);
    await fire('cancelItem');
    await place(1515);
  }
  await click(...point);
  const bare = await base();
  assert.notEqual(bare, original);
  if (!center) {
    // Moving a ground object changes two anchors in one undoable transaction.
    await place(1550);
    await click(620, 280);
    const both = await base();
    const moveToTable = async (status = /地面移入/) => {
      mouse('mouseDown', 620, 280);
      await frame();
      mouse('mouseMove', ...point);
      await frame();
      mouse('mouseUp', ...point);
      await frame();
      assert.ok(await open());
      assert.match(await text('tableStatus'), status);
    };
    await moveToTable();
    await fire('cancelTable');
    assert.equal(await base(), both);
    await moveToTable();
    await key('f');
    await key('r');
    await fire('applyTable');
    assert.equal(await base(), both);
    await moveToTable();
    await key('f');
    await key('r');
    await fire('tableUndo');
    await fire('applyTable');
    const after = (await taskState()).items;
    assert.equal(after.length, 1);
    assert.equal(after[0].top[0].id, 'game:9:1550');
    await undo();
    assert.equal(await base(), both);
    await undo();
    assert.equal(await base(), bare);
    await undo();
    assert.equal(await base(), original);

    // A 4×4 tea tray leaves no other continuous space on the small table.
    // Make room and transfer the second copy, with its own orientation.
    await run(`document.querySelector('#catalogue [data-item="hab:1516"]').click()`);
    await fire('editTable');
    await choose(1550);
    await fire('applyTable');
    await click(...point);
    await place(1550);
    await fire('turnItem');
    await click(620, 280);
    const full = await base();
    await moveToTable(/没有空位/);
    assert.ok(await run(get('tableIncoming') + '.offsetWidth > 0'));
    await fire('tableFit');
    assert.ok(await run("!document.querySelector('#tableChoices button')"));
    await fire('takeTop');
    await fire('tableIncoming');
    assert.match(await text('tableStatus'), /地面移入/);
    await fire('applyTable');
    const transferred = (await taskState()).items;
    assert.equal(transferred.length, 1);
    assert.deepEqual(transferred[0].top, [{ id: 'game:9:1550', x: 1, y: 1, turn: 1 }]);
    await undo();
    assert.equal(await base(), full);
    await undo();
    await undo();
    assert.equal(await base(), original);
    await place(1515);
    await click(...point);
    assert.equal(await base(), bare);
  }
  await place(1550);
  await click(...point);
  assert.ok(await open(), '点承载家具应进入台面');
  assert.equal(await run("document.querySelectorAll('#tableGrid .blocked').length"), 12);
  assert.match(await text('tableDetail'), /橘子茶壶组.*4×4/);
  await key('e');
  await key('f');
  if (center) {
    await fire('applyTable');
    assert.equal((await taskState()).items[0].top[0].turn, 1);
    await undo();
    await undo();
    assert.equal(await base(), original);
    return;
  }
  const gridSize = await run(get('tableGrid') + '.clientWidth');
  assert.ok(gridSize > 300, '格网过小 ' + gridSize);
  const drag = async (a, b) => {
    mouse('mouseDown', ...(await at(a)));
    await frame();
    mouse('mouseMove', ...(await at(b)));
    await frame();
    mouse('mouseUp', ...(await at(b)));
    await frame();
  };
  await drag([5, 5], [2, 2]);
  assert.match(await text('tableStatus'), /禁放格/);
  assert.match(await text('tableDetail'), /3, 3/);
  await drag([5, 5], [6, 5]);
  assert.match(await text('tableDetail'), /4, 3/);
  await key('ArrowLeft');
  await choose(1291);
  await click(...(await at([1, 5])));
  await choose(2257);
  await click(...(await at([5, 5])));
  assert.match(await text('tableStatus'), /重叠/);
  await click(...(await at([5, 9])));
  assert.equal(await text('tableCount'), '3 件');
  await key('r');
  assert.equal(await text('tableCount'), '2 件');
  await fire('tableUndo');
  assert.equal(await text('tableCount'), '3 件');
  await fire('tableRedo');
  await fire('tableUndo');
  await change('tableSearch', '');
  await run("document.querySelector('#tableContents button').click()");
  const size = win.getContentSize();
  win.setContentSize(800, 560);
  await frame();
  assert.ok(
    await run(`['tabletop','tableContents','tableChoices','tableGrid'].every(id=>{
    const el=document.getElementById(id); return el.clientWidth+1>=el.scrollWidth;
  })&&document.getElementById('applyTable').getBoundingClientRect().bottom<=innerHeight`),
  );
  win.setContentSize(...size);
  await frame();
  await fire('applyTable');
  const done = await base();
  const [table] = (await taskState()).items;
  assert.deepEqual(table.top, [
    { id: 'game:9:1550', x: 3, y: 3, turn: 1 },
    { id: 'game:9:1291', x: 0, y: 4, turn: 0 },
    { id: 'game:9:2257', x: 3, y: 8, turn: 0 },
  ]);
  await click(...point, 'right');
  await fire('contextTable');
  assert.ok(await open());
  await fire('takeTop');
  await fire('cancelTable');
  assert.equal(await base(), done);
  await click(...point);
  await fire('editTable');
  for (let i = 0; i < 3; i++) await fire('takeTop');
  await fire('applyTable');
  assert.equal(await base(), bare);
  await undo();
  assert.equal(await base(), done);
  await undo();
  assert.equal(await base(), bare);
  await undo();
  assert.equal(await base(), original);
};

module.exports.offline = async (target) => {
  const state = await target.webContents.executeJavaScript(`(()=>{
    const el=id=>document.getElementById(id);
    const before=window.MoBuild.task().reply.base;
    el('layers').children[0].click();
    document.querySelector('#catalogue [data-item="hab:1515"]').click();
    el('editTable').click();
    document.querySelector('#tableChoices [data-choice="hab:1550"]').click();
    el('pinTop').click();
    el('applyTable').click();
    const label=el('editTableLabel').textContent;
    el('cancelItem').click();
    return [label,window.MoBuild.items().ready,before===window.MoBuild.task().reply.base];
  })()`);
  assert.deepEqual(state, ['布置台面 · 1 件', false, true]);
  await openSample(target);
  assert.equal(await target.webContents.executeJavaScript('window.MoBuild.items().ready'), false);
};

module.exports.image = async (target, projectImage) => {
  if (process.env.MOBUILD_TABLE_IMAGES !== '1') return;
  target.setContentSize(1360, 800);
  const count = await target.webContents.executeJavaScript(`(()=>{
    const el=id=>document.getElementById(id);
    const add=id=>document.querySelector('#tableChoices [data-choice="game:9:'+id+'"]').click();
    const key=key=>el('tableGrid').dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
    el('layers').children[0].click();
    document.querySelector('#catalogue [data-item="hab:1515"]').click();
    el('editTable').click();
    add(1550);
    key('e');
    key('f');
    add(1291);
    key('f');
    key('ArrowDown');
    key('ArrowLeft');
    key('ArrowLeft');
    add(2257);
    key('f');
    key('ArrowUp');
    key('ArrowRight');
    document.querySelector('#tableContents button').click();
    return el('tableCount').textContent;
  })()`);
  assert.equal(count, '3 件');
  await projectImage('布置台面', 'MOBUILD_TABLE_IMAGES', target);
  await target.webContents.executeJavaScript(`
    document.getElementById('cancelTable').click();
    document.getElementById('cancelItem').click();
  `);
  await openSample(target);
  const visible = await target.webContents.executeJavaScript(`(()=>{
    const el=id=>document.getElementById(id);
    el('coords').click();
    el('jumpX').value=391;
    el('jumpZ').value=250;
    el('jumpForm').requestSubmit();
    el('modes').children[1].click();
    for(let n=0;n<4;n++) el('in3').click();
    const scene=el('scene'), r=scene.getBoundingClientRect();
    scene.dispatchEvent(new WheelEvent('wheel',{
      deltaY:-198, clientX:r.left+r.width/2-175, clientY:r.top+r.height/2-75
    }));
    if(el('grid').checked) el('grid').click();
    return document.body.classList.contains('in3d');
  })()`);
  assert.ok(visible);
  await projectImage('茶桌试摆', 'MOBUILD_TABLE_IMAGES', target);
};
