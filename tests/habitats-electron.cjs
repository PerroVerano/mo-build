const assert = require('node:assert/strict');

module.exports = async function habitats({
  run,
  button,
  frame,
  count,
  text,
  base,
  taskState,
  undo,
  win,
}) {
  const pick = async (selector) => {
    await run('document.querySelector(' + JSON.stringify(selector) + ').click()');
    await frame();
  };
  const select = (id) => pick('#habitatParts [data-habitat="' + id + '"] button');
  const swap = (id) => pick('#habitatChoices [data-choice="hab:' + id + '"]');
  const disabled = (id) => run('document.getElementById(' + JSON.stringify(id) + ').disabled');
  const filter = async (id, value) => {
    await run(
      '(()=>{const e=document.getElementById(' +
        JSON.stringify(id) +
        ');e.value=' +
        JSON.stringify(value) +
        ';e.dispatchEvent(new Event(e.tagName==="SELECT"?"change":"input"));})()',
    );
    await frame();
  };
  await button('newProject');
  await run(
    "document.getElementById('projectName').value='小栖地试摆';document.getElementById('projectForm').requestSubmit()",
  );
  await frame();
  const blank = await base();
  assert.equal(await count('#habitatParts .part-tile'), 36);
  await button('onlyHabitats');
  await filter('habitatFilter', '友邻');
  assert.equal(await count('#habitatParts .part-tile'), 10);
  await filter('findPart', '萨飞里');
  assert.equal(await count('#habitatParts .part-tile'), 1);
  await filter('findPart', '');
  await filter('habitatFilter', '沙滩');
  assert.equal(await count('#habitatParts .part-tile'), 3);
  await select(1008);
  assert.equal(await disabled('confirmPart'), false, await text('partStatus'));
  await button('cancelPart');
  assert.equal(await run("document.getElementById('extent').selectedIndex"), 1);
  await filter('habitatFilter', '临水');
  assert.equal(await count('#habitatParts .part-tile'), 5);
  await select(2001);
  await button('rotatePart');
  assert.match(await text('habitatSite'), /西侧/);
  assert.equal(await disabled('confirmPart'), false);
  await button('cancelPart');
  await filter('habitatFilter', '');
  await select(1001);
  await button('adjustHabitat');
  assert.match(await text('habitatRole'), /指定物品/);
  assert.equal(await count('#habitatChoices button'), 0);
  await button('cancelHabitat');
  await button('cancelPart');
  await select(5001);
  await button('adjustHabitat');
  await button('choiceCount');
  assert.equal(await count('#habitatChoices .mismatch'), 0);
  assert.ok(await count('#habitatChoices button'));
  await button('choiceCount');
  assert.ok(await count('#habitatChoices .mismatch'));
  await swap(1515);
  assert.equal(await disabled('applyHabitat'), true);
  assert.match(await text('habitatFeedback'), /1×1/);
  await button('resetHabitat');
  await button('habitatRight');
  assert.equal(await disabled('applyHabitat'), true);
  assert.match(await text('habitatFeedback'), /重叠/);
  await button('cancelHabitat');
  await button('confirmPart');
  assert.ok((await taskState()).items.some((i) => i.id === 'hab:1516'));
  await undo();
  assert.equal(await base(), blank);
  await select(5004);
  await button('rotatePart');
  await button('adjustHabitat');
  assert.equal(await count('#habitatObjects button'), 5);
  const size = win.getContentSize();
  win.setContentSize(800, 560);
  await frame();
  assert.equal(
    await run(
      "['habitatDialog','habitatChoices','habitatObjects'].every(id=>{const el=document.getElementById(id);return el.scrollWidth<=el.clientWidth+1;})",
    ),
    true,
  );
  assert.equal(
    await run(
      "document.getElementById('applyHabitat').getBoundingClientRect().bottom<=innerHeight",
    ),
    true,
  );
  win.setContentSize(...size);
  await frame();
  await pick('#habitatObjects .top-item');
  await button('habitatDown');
  assert.equal(await disabled('applyHabitat'), true);
  await button('habitatUp');
  assert.equal(await disabled('applyHabitat'), false);
  await filter('habitatSearch', '绚烂');
  assert.equal(await count('#habitatChoices button'), 1);
  await swap(2010100);
  assert.equal(await disabled('applyHabitat'), false, await text('habitatFeedback'));
  await button('applyHabitat');
  assert.equal(await text('partAngle'), '90°');
  await button('confirmPart');
  const placed = await base();
  const contents = async () => (await taskState()).items.find((i) => i.top).top.map((i) => i.id);
  assert.deepEqual(await contents(), ['hab:2010100', 'hab:2040010']);
  assert.equal((await taskState()).components[0].habitat, 5004);
  await pick('#modes button:nth-child(2)');
  assert.equal(await run("document.body.classList.contains('in3d')"), true);
  await button('editHabitat');
  await pick('#habitatObjects .top-item');
  await swap(2010024);
  assert.equal(await disabled('applyHabitat'), false, await text('habitatFeedback'));
  await button('applyHabitat');
  assert.notEqual(await base(), placed);
  await pick('#modes button:first-child');
  assert.deepEqual(await contents(), ['hab:2010024', 'hab:2040010']);
  await undo();
  assert.equal(await base(), placed);
  await undo();
  assert.equal(await base(), blank);
  await button('closeProject');
  await button('discardClose');
};

// A capture can throttle animation frames in a hidden macOS window, so
// optional documentation images are taken after all interactive tests.
module.exports.image = async function image(target, projectImage) {
  if (process.env.MOBUILD_HABITAT_IMAGES !== '1') return;
  await target.webContents.executeJavaScript(`(()=>{
    const el=id=>document.getElementById(id);
    el('onlyHabitats').click();
    document.querySelector('#habitatParts [data-habitat="5004"] button').click();
    el('rotatePart').click();
    el('adjustHabitat').click();
    return el('habitatDialog').open;
  })()`);
  await projectImage('小栖地布景', 'MOBUILD_HABITAT_IMAGES', target);
};

// Run on the standalone page before any local database or project is loaded.
module.exports.offline = async function offline(target) {
  const result = await target.webContents.executeJavaScript(`(()=>{
    const el=id=>document.getElementById(id);
    const base=()=>window.MoBuild.task().reply.base;
    const before=base();
    const designs=[...document.querySelectorAll('#habitatParts [data-habitat]')];
    const failures=[];
    for(const card of designs){
      card.firstElementChild.click();
      if(!document.body.classList.contains('placing') || el('confirmPart').disabled)
        failures.push([card.dataset.habitat,el('partStatus').textContent]);
      el('adjustHabitat').click();
      if(!el('habitatDialog').open || el('applyHabitat').disabled ||
        document.querySelector('#habitatChecks .failed')) failures.push([card.dataset.habitat,'布景清单']);
      el('cancelHabitat').click();
      el('cancelPart').click();
    }
    el('fit').click();
    return {count:designs.length,failures,unchanged:before===base(),empty:!window.MoBuild.items().ready};
  })()`);
  assert.deepEqual(result, { count: 36, failures: [], unchanged: true, empty: true });
};
