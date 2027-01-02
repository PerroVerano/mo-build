const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
module.exports = async function testBuilder({
  win,
  run,
  click,
  frame,
  button,
  text,
  fileInput,
  partFile,
  projectFile,
  base,
  files,
}) {
  const original = await base();
  const open = async (id) => {
    await run('document.getElementById(' + JSON.stringify(id) + ').onclick()');
    await frame();
    assert.equal(await text('buildMessage'), '');
  };
  const select = async (n) => {
    await run(
      '(()=>{const el=document.getElementById("buildTarget");el.selectedIndex=' +
        n +
        ';return el.onchange()})()',
    );
    await frame();
  };
  const jump = async (title) => {
    await run(
      'Array.from(document.querySelectorAll(".build-entry b")).find(el=>el.textContent.includes(' +
        JSON.stringify(title) +
        ')).click()',
    );
    await frame();
  };
  const mode = async (name) => {
    await run('document.querySelector("#buildStrategies [data-mode=' + name + ']").click()');
    await frame();
    assert.equal(await run("document.querySelector('#buildStrategies .on').dataset.mode"), name);
    assert.equal(await text('buildMessage'), '');
    assert.deepEqual(await layout(), []);
  };
  const layout = async () =>
    run(`(()=>{
    const ids=['#builder','.build-head','.build-bar','.build-foot','.build-reader'];
    return ids.filter(id=>{const el=document.querySelector(id);return el.scrollWidth>el.clientWidth+1 || el.scrollHeight>el.clientHeight+1});
  })()`);
  await open('buildGuide');
  const overview = await text('buildDetail');
  assert.match(overview, /804 格水域/);
  assert.deepEqual(await layout(), []);
  const first = await run('document.querySelector(".build-entry button:last-child").title');
  await button('buildClose');
  await open('buildProject');
  await select(1);
  assert.notEqual(
    await run('document.querySelector(".build-entry button:last-child").title'),
    first,
  );
  await select(0);
  assert.equal(await text('buildDetail'), overview);
  assert.equal(await run('document.querySelector(".build-entry button:last-child").title'), first);
  await select(2);
  assert.match(await text('buildInstruction'), /45 × 37/);
  assert.match(await text('buildAmount'), /4 条可跳过的用地提示/);
  await jump('林地');
  assert.equal(await text('buildInstruction'), '林地（可跳过）');
  assert.match(await text('buildDetail'), /种树.*留空.*不用做标记.*不用.*铺地/);
  assert.match(await text('buildModes'), /用地示意/);
  assert.equal(await text('buildDone'), '跳过提示');
  assert.equal(await text('buildAmount'), '预留面积 64 格');
  assert.equal(await run('document.getElementById("buildRanges").children.length'), 4);
  await button('buildNext');
  assert.match(await text('buildProgress'), /^0 \//);
  await button('buildBack');
  await run("document.querySelector('#buildRanges button').click()");
  await button('buildPiece');
  assert.equal(await text('buildPiece'), '取消已读');
  assert.equal(await text('buildDone'), '跳过提示');
  assert.match(await text('buildLegend'), /已读 1 \/ 4 处/);
  await button('buildNext');
  await button('buildBack');
  assert.match(await text('buildAmount'), /剩余 48 格/);
  await button('buildDone');
  assert.match(await text('buildInstruction'), /铺石砖路/);
  await jump('木桥');
  assert.match(await text('buildDetail'), /两岸.*桥下/);
  await jump('木坡道');
  assert.match(await text('buildDetail'), /坡脚.*坡顶/);
  assert.match(await text('buildProgress'), /^1 \//);
  await select(0);
  await select(2);
  assert.match(await text('buildProgress'), /^1 \//);
  await mode('efficient');
  await jump('林地');
  assert.equal(await text('buildDone'), '继续建设');
  await button('buildReset');
  await button('buildReset');
  await button('buildDone');
  assert.equal(await text('buildDone'), '完成并继续');
  assert.doesNotMatch(await text('buildModes'), /用地示意/);
  assert.match(await text('buildAmount'), /597 格 · 7 笔/);
  assert.match(await text('buildDetail'), /先用 1×1，第 3 笔换 3×3，第 7 笔换 2×2/);
  await button('buildNext');
  assert.match(await text('buildAmount'), /671 格 · 8 笔/);
  assert.match(await text('buildDetail'), /先用 3×3，第 6 笔换 1×1/);
  await mode('learn');
  const openFixture = async () => {
    await fileInput('buildFile', projectFile, '林湾岛.mobuild');
    await select(0);
    await select(2);
    assert.match(await run("document.getElementById('buildTarget').title"), /作者.*青屿/);
  };
  await openFixture();
  assert.match(await text('buildInstruction'), /42 × 42/);
  assert.match(await text('buildDetail'), /32 个种植位/);
  await button('buildDone');
  assert.match(await text('buildRanges'), /X 36/);
  const sample = () => run('document.getElementById("buildMap").toDataURL().length');
  const after = await sample();
  await run('document.querySelector("#buildModes button").click()');
  await frame();
  assert.notEqual(await sample(), after);
  await button('buildDone');
  assert.match(await text('buildProgress'), /^1 \/ /);
  await select(0);
  assert.match(await text('buildProgress'), /^0 \/ /);
  await select(2);
  assert.match(await text('buildProgress'), /^1 \/ /);
  await button('buildDone');
  assert.match(await text('buildNumber'), /^第 2 /);
  await button('buildCoordinates');
  assert.match(await text('buildRanges'), /列 1.*行 11/);
  await mode('efficient');
  assert.match(await text('buildLegend'), /种植点间 \d+ 格 · 换种 2 次/);
  assert.deepEqual(
    await run(`(() => {
      const brush=document.getElementById('buildBrush');
      return [brush.value, ...Array.from(brush.options, option=>option.textContent)];
    })()`),
    ['3', '最大笔刷 1×1', '最大笔刷 2×2', '最大笔刷 3×3'],
  );
  const changeWidth = async (width) => {
    await run(
      '(()=>{const field=document.getElementById("buildBrush");field.value=' +
        width +
        ';field.onchange()})()',
    );
    await frame();
    assert.equal(await run("document.getElementById('buildBrush').hidden"), false);
    assert.deepEqual(await layout(), []);
  };
  assert.match(await text('buildAmount'), /部分完成/);
  await changeWidth(2);
  assert.match(await text('buildAmount'), /直线笔/);
  assert.match(await text('buildGrid'), /列 \/ 行/);
  assert.match(await text('buildDone'), /继续建设/);
  assert.ok(await run("document.querySelectorAll('.build-entry [aria-pressed=mixed]').length>0"));
  await button('buildDone');
  assert.match(await text('buildRanges'), /2×2 笔刷.*→/);
  assert.doesNotMatch(await text('buildRanges'), /3×3/);
  await changeWidth(3);
  assert.match(await text('buildNumber'), /第 .* 步/);
  await button('buildOverview');
  await button('buildDone');
  assert.match(await text('buildAmount'), /剩余/);
  await button('buildNextRange');
  await button('buildNextRange');
  assert.equal(
    await run("document.querySelector('#buildRanges [aria-pressed=true]').dataset.number"),
    '2',
  );
  await mode('area');
  assert.equal(await run("document.querySelectorAll('#buildSteps details').length"), 4);
  const centre = await run(
    `(()=>{const r=document.getElementById('buildMap').getBoundingClientRect();return [Math.round(r.x+r.width/2+21),Math.round(r.y+r.height/2+13)]})()`,
  );
  await click(...centre);
  assert.match(await text('buildNumber'), /东南区/);
  await select(1);
  await select(2);
  assert.equal(await run("document.querySelector('#buildStrategies .on').dataset.mode"), 'learn');
  assert.equal(await text('buildDone'), '开始建设');
  await select(0);
  await select(2);
  assert.equal(await run("document.querySelector('#buildStrategies .on').dataset.mode"), 'area');
  assert.ok(await run("document.querySelectorAll('.build-entry [aria-pressed=mixed]').length>0"));
  await mode('learn');
  assert.match(await text('buildProgress'), /^1 \/ /);
  await button('buildDone');
  assert.match(await text('buildNumber'), /^第 2 /);
  await jump('向落水');
  assert.equal(await text('buildDone'), '已核对，继续');
  assert.match(await text('buildRanges'), /瀑布口.*落点/);
  await run('document.getElementById("buildExport").onclick()');
  const exported = [...files].find(
    ([name]) => name.startsWith('莫建-林湾岛') && name.endsWith('步.png'),
  );
  assert.ok(exported);
  assert.equal(readFileSync(exported[1]).toString('hex', 0, 8), '89504e470d0a1a0a');
  await fileInput('buildFile', 'not-json', '损坏.mopart');
  assert.match(await text('buildMessage'), /无法解析/);
  assert.match(await text('buildRanges'), /瀑布口/);
  const { exampleProject } = await import('../src/core/example.js');
  const { terrain } = await import('../scripts/terrain.js');
  const { writePart, writeProject } = await import('../src/core/project.js');
  const { capturePart } = await import('../src/core/components.js');
  const { fresh, idx } = await import('../src/core/island.js');
  const reserved = fresh();
  reserved.ground[idx(360, 276)] = 7;
  const note = capturePart(reserved, { x: 360, z: 276, w: 4, d: 4 }, '只留一片林地');
  await fileInput('buildFile', writePart(note), '林地.mopart');
  assert.match(await text('buildInstruction'), /只有用地参考，无需施工/);
  assert.equal(await text('buildDone'), '查看提示');
  await button('buildDone');
  assert.equal(await text('buildDone'), '跳过提示');
  await button('buildDone');
  assert.equal(await text('buildAmount'), '已读 1 / 1 条用地提示');
  assert.equal(await text('buildDone'), '返回编辑器');
  const disk = exampleProject(terrain());
  disk.active = 1;
  await fileInput('buildFile', writeProject(disk), '林湾岛.mobuild');
  assert.equal(await run('document.getElementById("buildTarget").selectedIndex'), 1);
  await select(0);
  assert.equal(await text('buildDetail'), overview);
  await fileInput('buildFile', partFile, '梯田.mopart');
  assert.match(await text('buildGrid'), /列 \/ 行/);
  assert.match(await text('buildProgress'), /^0 \/ /);
  await jump('粉星');
  assert.match(await text('buildRanges'), /列 21.*行 21/);
  await jump('种植灌木');
  await run("document.querySelector('#buildRanges button').click()");
  await frame();
  const closeUp = await sample();
  await button('buildFit');
  assert.notEqual(await sample(), closeUp);
  const size = win.getContentSize();
  win.setContentSize(800, 560);
  await frame();
  await frame();
  assert.deepEqual(await layout(), []);
  await button('buildNextRange');
  assert.ok(await run("document.getElementById('buildRanges').scrollLeft>0"));
  await mode('area');
  await button('buildDone');
  assert.match(await text('buildNumber'), /西北区/);
  await button('buildDone');
  await button('buildOverview');
  await run("document.querySelector('#buildRanges button').click()");
  await frame();
  assert.match(await text('buildNumber'), /^第 2 .*西北区/);
  await mode('efficient');
  await jump('种植灌木');
  assert.equal(await run("document.querySelectorAll('#buildRanges [data-number]').length"), 16);
  await button('buildNextRange');
  await button('buildPiece');
  assert.equal(await text('buildPiece'), '取消此处');
  assert.equal(await text('buildDone'), '完成整步');
  assert.match(await text('buildLegend'), /1 \/ 16 处/);
  assert.deepEqual(await layout(), []);
  await button('buildNextRange');
  await button('buildPiece');
  assert.match(await text('buildLegend'), /2 \/ 16 处/);
  await button('buildPiece');
  assert.equal(await text('buildPiece'), '完成此处');
  await fileInput('buildFile', partFile, '梯田.mopart');
  await jump('种植灌木');
  assert.match(await text('buildAmount'), /剩余 15 处/);
  assert.equal(await run("document.querySelectorAll('#buildRanges [data-number]').length"), 15);
  await button('buildDone');
  await mode('learn');
  assert.match(await text('buildDone'), /继续建设/);
  win.setContentSize(...size);
  await frame();
  // Use the actual continue button and let each frame paint. A non-empty
  // directory alone would not catch a stale highlight, skipped step or
  // broken end-of-guide transition.
  const tours = [];
  for (const name of ['learn', 'efficient', 'area']) {
    await mode(name);
    if (tours.length) assert.match(await text('buildAmount'), /已完成全部/);
    await button('buildReset');
    await button('buildReset');
    const tour = await run(`(async()=>{
      const el=id=>document.getElementById(id);
      const tick=()=>new Promise(resolve=>requestAnimationFrame(resolve));
      const total=document.querySelectorAll('.build-entry').length;
      const record={total,plants:0,falls:0,landings:0,star:0,missed:[],clipped:[]};
      el('buildDone').click();
      for(let i=0;i<total;i++) {
        await tick();
        const here=el('buildNumber').textContent;
        const title=el('buildInstruction').textContent;
        const rects=el('buildRanges').children;
        if(!here.startsWith('第 '+(i+1)+' /') || !title || !rects.length ||
           !document.querySelector('.build-entry.current [aria-current=step]')) {
          record.missed.push(here); break;
        }
        if(title.includes('种植')) record.plants+=rects.length;
        if(title.includes('向落水')) { record.falls++;record.landings+=rects.length-1; }
        if(title.includes('粉星') && rects[0].textContent.includes('列 21') && rects[0].textContent.includes('行 21')) record.star++;
        const sheet=document.querySelector('.build-sheet');
        if(el('buildRanges').getBoundingClientRect().bottom>sheet.getBoundingClientRect().bottom+1)
          record.clipped.push(here);
        el('buildDone').click();
      }
      await tick();
      return record;
    })()`);
    assert.deepEqual(tour, {
      total: tour.total,
      plants: 32,
      falls: 3,
      landings: 5,
      star: 1,
      missed: [],
      clipped: [],
    });
    assert.equal(await text('buildProgress'), tour.total + ' / ' + tour.total);
    assert.match(await text('buildAmount'), /已完成全部/);
    tours.push(tour.total);
  }
  assert.equal(new Set(tours).size, 3);
  console.log('导入组件全程体验通过，易学、高效、分区分别为', tours.join(' / '), '步');
  await button('buildReset');
  await button('buildReset');
  await mode('efficient');
  await button('buildDone');
  await run('document.getElementById("buildExport").onclick()');
  const high = [...files].find(([name]) => name.includes('-高效（最大 3×3）-第 1 步.png'));
  assert.ok(high);
  const highPng = readFileSync(high[1]);
  assert.ok(highPng.readUInt32BE(20) >= 550 + 132 + 24 + 3 * 32, '导出图要附带三行起止坐标');
  if (process.env.MOBUILD_BUILDER_IMAGES === '1')
    writeFileSync(join(__dirname, '../docs/images/项目-分步建设-出图.png'), highPng);
  await button('buildNextRange');
  await button('buildPiece');
  assert.equal(await text('buildPiece'), '取消此笔');
  assert.match(await text('buildLegend'), /1 \/ 7 笔/);
  await button('buildNext');
  await button('buildBack');
  assert.match(await text('buildAmount'), /剩余 756 格/);
  await changeWidth(1);
  await changeWidth(3);
  await button('buildOverview');
  await button('buildDone');
  assert.match(await text('buildAmount'), /剩余 756 格/);
  const left = await run("document.getElementById('buildRanges').children.length");
  assert.equal(left, 6);
  for (let i = 0; i < left; i++) {
    await button('buildNextRange');
    await button('buildPiece');
  }
  assert.equal(await text('buildDone'), '继续建设');
  await button('buildDone');
  assert.match(await text('buildProgress'), /^1 \/ /);
  assert.match(await text('buildNumber'), /^第 2 /);
  await button('buildReset');
  await button('buildReset');
  await button('buildClose');
  await open('buildBoard');
  await openFixture();
  assert.match(await text('buildProgress'), /^1 \/ /);
  await button('buildReset');
  await button('buildReset');
  assert.match(await text('buildProgress'), /^0 \/ /);
  await button('buildClose');
  assert.equal(await base(), original);
  assert.equal(await text('state'), '示例项目');
  assert.equal(await text('viewName'), '西岸水庭');
};

module.exports.images = async function images(target, projectImage) {
  if (process.env.MOBUILD_BUILDER_IMAGES !== '1') return;
  const run = (code) => target.webContents.executeJavaScript(code, true);
  const capture = async (name, command) => {
    await run(command);
    await projectImage('分步建设-' + name, 'MOBUILD_BUILDER_IMAGES', target);
  };
  await run("document.getElementById('exampleProject').click()");
  await capture('林湾岛', "document.getElementById('buildGuide').onclick()");
  const select = (index) =>
    '(()=>{const field=document.getElementById("buildTarget");field.selectedIndex=' +
    index +
    ';return field.onchange()})()';
  await capture('水庭总览', select(2));
  await capture('整地', "document.getElementById('buildDone').click()");
  const jump = (title) =>
    'Array.from(document.querySelectorAll(".build-entry b")).find(el=>el.textContent.includes(' +
    JSON.stringify(title) +
    ')).click()';
  await capture('用地参考', jump('林地'));
  await capture('易学', jump('在第 2 层挖河'));
  await capture('木坡道', jump('木坡道'));
  const mode = (name) =>
    'document.querySelector("#buildStrategies [data-mode=' + name + ']").click()';
  await run(mode('efficient'));
  await capture('高效整地', "document.getElementById('buildDone').click()");
  await capture('高效宽笔', "document.getElementById('buildNext').click()");
  await run(select(4));
  await capture('种植', jump('种植阔叶树'));
  await run(mode('efficient'));
  await capture('高效种植', jump('种植阔叶树'));
  await capture(
    '单株进度',
    `(()=>{const buttons=document.querySelectorAll('#buildRanges button');
      for(const n of [0,1,2]) {buttons[n].click();document.getElementById('buildPiece').click()}
      buttons[3].click();document.getElementById('buildLocate').click()})()`,
  );
  await run(
    "document.getElementById('buildReset').click();document.getElementById('buildReset').click()",
  );
  await run(select(2));
  await capture('分区', mode('area'));
  await capture(
    '分区施工',
    "document.querySelectorAll('#buildSteps details')[1].querySelector('b').click()",
  );
  target.setContentSize(800, 560);
  await run(mode('efficient'));
  await capture('小窗口', jump('在第 2 层挖河'));
  target.setContentSize(1268, 955);
  const { terrace } = await import('./fixtures/terrace.js');
  const { writePart } = await import('../src/core/project.js');
  await run(`(async()=>{
    const input=document.getElementById('buildFile'), transfer=new DataTransfer();
    transfer.items.add(new File([${JSON.stringify(writePart(terrace))}],'梯田.mopart'));
    input.files=transfer.files;
    await input.onchange();
  })()`);
  await capture('核对瀑布', jump('南、北向落水'));
};
