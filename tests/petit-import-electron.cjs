const assert = require('node:assert/strict');
const offlineEditor = require('./offline-editor.cjs');

module.exports = async function checkImport({ target, desktop, projectImage, projectCopy }) {
  const { run, action, click, frame, base, errors, wc } = offlineEditor(target);
  const { terrainSnapshot } = await import('../scripts/terrain.js');
  const { createIsland, idx, fresh } = await import('../src/core/island.js');
  const { createProject, writeProject, readProject } = await import('../src/core/project.js');
  const { petitMakerPreview, petitMakerFile } = await import('../src/core/petitmaker.js');
  const reference = terrainSnapshot(),
    island = createIsland(reference.shapes, reference.sources);
  const plan = fresh(),
    a = idx(390, 244);
  for (let x = 390; x < 399; x++) for (let z = 239; z <= 244; z++) plan.h[idx(x, z)] = 2;
  plan.ground[idx(395, 242)] = 3;
  const map = petitMakerFile(petitMakerPreview({ island, reference, plan, original: false }));
  map.notes = { title: '禾夏北湾' };
  map.metadata.author = '阿禾';
  map.metadata.sourceUrl = 'https://example.org/design';
  map.objects = [{ id: 'p', catalogId: 'path-unknown', x: 53, y: 52, rotation: 90 }];
  const text = (id) => run("return el('" + id + "').textContent");
  async function load(id, name, content) {
    await action(`const input=el('${id}'),dt=new DataTransfer();
      dt.items.add(new File([${JSON.stringify(content)}],'${name}'));
      input.files=dt.files;
      return input.onchange();`);
  }
  const show = async (data = map) => {
    await load('piFile', '地图.json', JSON.stringify(data));
    assert.ok(await run("return el('petitImport').open"), await text('msg'));
  };
  if (!desktop)
    await load(
      'planFile',
      '初稿.mobuild',
      writeProject(createProject(island, '导入演练', 'blank')),
    );
  const initial = await base(),
    size = target.getContentSize(),
    original = !desktop && (await projectCopy());
  await click('pageActions');
  assert.ok(await run("return el('importPetit')?.offsetWidth"), '项目菜单应列出导入地形');
  await click('pageActions');
  await load('piFile', '损坏.json', '{"version":');
  assert.match(await text('msg'), /JSON/);
  assert.ok(await run("return !el('petitImport').open"));
  await show();
  assert.match(await text('piCredit'), /阿禾/);
  assert.equal(await text('piCount'), '54');
  await click('piSkipped');
  assert.match(await text('piList'), /path-unknown/);
  await click('piChanges');
  await action("el('piList').querySelector('button').click()");
  assert.match(await text('piPoint'), /390.*244/);
  await click('piBefore');
  await click('piAfter');
  if (desktop) await projectImage('导入谷地工坊', 'MOBUILD_REMAINING_IMAGES');
  const [x, y] = await run(`const r=el('piMap').getBoundingClientRect();
  return [Math.round(r.x+r.width/2+21),Math.round(r.y+r.height/2+13)]`);
  await click('piSelect');
  for (const type of ['mouseMove', 'mouseDown', 'mouseUp'])
    wc.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 });
  await frame();
  assert.equal(await text('piCount'), '1');
  await click('piAll');
  assert.equal(await text('piCount'), '54');
  target.setContentSize(...(desktop ? [800, 560] : [390, 660]));
  await frame();
  assert.deepEqual(
    await run(`return ['petitImport','piBody','piRange','piList'].filter(id=>{
  const e=el(id);return e.scrollWidth>e.clientWidth+1})`),
    [],
  );
  assert.ok(
    await run(
      "return el('piMap').clientHeight>105 && el('piConfirm').getBoundingClientRect().bottom<=innerHeight",
    ),
  );
  target.setContentSize(...size);
  await frame();
  await click('piCancel');
  assert.equal(await base(), initial);
  assert.equal(await text('boardCount'), '1');
  if (desktop) return;
  assert.equal(await projectCopy(), original);
  const bad = fresh();
  bad.h[a] = 7;
  await show(petitMakerFile(petitMakerPreview({ island, reference, plan: bad, original: false })));
  assert.ok(await run("return el('piConfirm').disabled"));
  assert.match(await text('piList'), /地基/);
  await click('piCancel');
  await action("el('modes').children[1].click()");
  await show();
  await action(`el('piX').value=390;el('piZ').value=244;el('piW').value=2;el('piD').value=2;
   el('piRange').requestSubmit()`);
  assert.equal(await text('piCount'), '4');
  await click('piConfirm');
  assert.equal(await text('boardCount'), '2');
  assert.match(await run("return el('boards').lastElementChild.title"), /阿禾/);
  const reopened = readProject(await projectCopy(), reference.shapes);
  assert.equal(reopened.boards[0].plan.h[a], 0);
  assert.equal(reopened.boards[1].plan.h[a], 2);
  assert.equal(reopened.boards[1].plan.h[a + 2], 0);
  assert.equal(reopened.boards[1].stack.steps.at(-1).origin.name, '禾夏北湾');
  await click('undo');
  assert.equal(readProject(await projectCopy(), reference.shapes).boards[1].plan.h[a], 0);
  await click('redo');
  assert.equal(readProject(await projectCopy(), reference.shapes).boards[1].plan.h[a], 2);
  await show(
    petitMakerFile(petitMakerPreview({ island, reference, plan: fresh(), original: false })),
  );
  assert.match(await text('piImpact'), /4 格.*平地/);
  await click('piCancel');
  await action(`const field=el('piFile'),old=field.click;
   try{field.click=()=>{};el('importPetit').click()}finally{field.click=old}`);
  await action("el('modes').children[0].click();el('boards').firstElementChild.click()");
  await load('piFile', '迟到的地图.json', JSON.stringify(map));
  assert.ok(await run("return !el('petitImport').open"));
  assert.match(await text('msg'), /蓝图已变化/);
  assert.equal(await base(), initial);
  assert.deepEqual(errors, []);
  console.log(
    '谷地工坊导入通过桌面预览、鼠标框选、窄屏、失败取消、3D 新蓝图、撤销重做及原署名保存验证',
  );
};
