// Runs in a real Electron main process with a synthetic game root and file picker.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { readFileSync, realpathSync, writeFileSync } = require('node:fs');
const { installWorkbench, openWindow } = require('../src/main/workbench.cjs');
const welcome = require('./welcome-electron.cjs');

const openStandalone = () =>
  new BrowserWindow({
    width: 1360,
    height: 830,
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });

const captureImages = Object.keys(process.env).some(
  (key) => /^MOBUILD_\w+_IMAGES$/.test(key) && process.env[key] === '1',
);
async function screenshot(win) {
  // macOS throttles subsequent frames after capturing a hidden window.
  // Keep the capture surface transparent and out of keyboard and mouse input.
  if (process.platform === 'darwin' && !win.isVisible()) {
    win.setOpacity(0);
    win.setIgnoreMouseEvents(true);
    win.setFocusable(false);
    win.showInactive();
  }
  return win.webContents.capturePage(undefined, { stayHidden: true });
}
const timeout = setTimeout(
  () => {
    console.error('Electron 冒烟测试超时');
    app.exit(1);
  },
  captureImages || process.env.MOBUILD_LIVE_ITEMS === '1' ? 350000 : 105000,
);
app
  .whenReady()
  .then(async () => {
    const files = new Map();
    const profile = app.getPath('userData');
    const { installGameFixture } = await import('./fixtures/game-root.js');
    const { residentialGameFiles } = await import('./fixtures/game.js');
    installGameFixture(profile, 'darwin', residentialGameFiles());
    let cancel = true;
    let cancelTerrain = true;
    let pickedFile;
    installWorkbench(
      {
        showOpenDialog: async () => ({
          canceled: !pickedFile,
          filePaths: pickedFile ? [pickedFile] : [],
        }),
        showSaveDialog: async (_win, { defaultPath, title, filters }) => {
          if (defaultPath === '莫建-主题.json') {
            assert.equal(title, '保存外观主题');
            assert.deepEqual(filters, [{ name: '外观主题', extensions: ['json'] }]);
          } else if (defaultPath === '莫建-水体实测.json') {
            assert.equal(title, '导出水体实测');
            assert.deepEqual(filters, [{ name: '水体实测', extensions: ['json'] }]);
          } else if (defaultPath.startsWith('莫建-PetitMaker-禾夏-')) {
            assert.equal(title, '导出谷地工坊地形');
            assert.deepEqual(filters, [{ name: '谷地工坊地形', extensions: ['json'] }]);
            if (cancelTerrain) {
              cancelTerrain = false;
              return { canceled: true };
            }
          } else if (cancel) {
            cancel = false;
            return { canceled: true };
          }
          const filePath = join(profile, defaultPath);
          files.set(defaultPath, filePath);
          return { filePath, canceled: false };
        },
      },
      { platform: 'darwin', home: realpathSync(profile) },
      profile,
    );
    const win = await openWindow({ show: false });
    win.webContents.setBackgroundThrottling(false);
    await welcome.check(win);
    await require('./browser-projects-electron.cjs')(openStandalone);
    async function ruleImage(name) {
      if (process.env.MOBUILD_RULE_IMAGES !== '1') return;
      const shot = await screenshot(win);
      console.log('出图', name);
      writeFileSync(
        join(__dirname, '../docs/images/施工检查-' + name + '.png'),
        shot.resize({ width: 1360 }).toPNG(),
      );
    }
    const errors = [];
    win.webContents.on('console-message', (event) => {
      if (event.level === 'error') errors.push(event.message);
    });
    const run = async (code) => {
      try {
        return await win.webContents.executeJavaScript(code, true);
      } catch (error) {
        console.error('桌面测试脚本失败', code.slice(0, 170), errors.slice(-3));
        throw error;
      }
    };
    async function projectImage(name, flag = 'MOBUILD_PROJECT_IMAGES', target = win) {
      if (process.env[flag] !== '1') return;
      await target.webContents.executeJavaScript(
        'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))',
      );
      await new Promise((resolve) => setTimeout(resolve, 160));
      const shot = await screenshot(target);
      console.log('出图', name);
      writeFileSync(
        join(__dirname, '../docs/images/项目-' + name + '.png'),
        shot.resize({ width: 1360 }).toPNG(),
      );
    }
    await require('./builder-compare-electron.cjs')(win, openStandalone, projectImage, files);
    await require('./petitmaker-electron.cjs')(win, openStandalone, projectImage, files);
    const info = await run(`({
    isolation:typeof require==='undefined' && typeof process==='undefined',
    bridge: Object.keys(window.moDesktop||{}),
    desktopExport: !document.getElementById('exportButton').hidden &&
      document.getElementById('png').hidden && document.getElementById('exportProject').hidden &&
      document.getElementById('saveAs').textContent.includes('另存为'),
    count:window.MoBuild?.task().state.editableCount,
    overflow:document.documentElement.scrollWidth>innerWidth,
    dimensions:document.querySelector('#dims').textContent,
 })`);
    assert.deepEqual(info, {
      isolation: true,
      bridge: ['onCommand', 'save', 'projects', 'items', 'readTerrain'],
      desktopExport: true,
      count: 22345,
      overflow: false,
      dimensions: '142 × 121 格',
    });
    for (const width of [800, 931, 1001, 1071, 1191, 1201, 1351, 1360]) {
      win.setContentSize(width, width === 800 ? 560 : 800);
      const sizes = await run(`(async()=>{
        // A hidden macOS window may receive the resize after the first frame.
        for(let i=0;i<60&&innerWidth!==${width};i++)await new Promise(resolve=>requestAnimationFrame(resolve));
        await new Promise(resolve=>requestAnimationFrame(resolve));
        const header=document.querySelector('header');
        const rect=selector=>header.querySelector(selector).getBoundingClientRect();
        return [innerWidth,header.scrollWidth,header.clientWidth,
          rect('.documents').right<=rect('#modes').left,rect('#modes').right<=rect('.actions').left,
          document.getElementById('goTo').getBoundingClientRect().bottom<=document.querySelector('footer').getBoundingClientRect().top,
          document.getElementById('help').getBoundingClientRect().right<=innerWidth &&
          document.getElementById('help').getBoundingClientRect().left>=innerWidth-80 &&
          document.getElementById('help').getBoundingClientRect().bottom<=innerHeight];
      })()`);
      assert.equal(sizes[0], width);
      assert.ok(sizes[1] <= sizes[2] + 1, '工具栏溢出 ' + sizes.join('/'));
      assert.ok(sizes[3] && sizes[4], '工具栏重叠 ' + sizes.join('/'));
      assert.ok(sizes[5], '左侧工具被状态栏遮挡 ' + width);
      assert.ok(sizes[6], '帮助入口应在窗口右下角 ' + width);
    }
    assert.equal(await run("document.getElementById('placedGroup').hidden"), true);
    await projectImage('工作区');
    const workspace = require('./workspace-electron.cjs');
    await workspace({ win, run, files, openWindow });
    assert.deepEqual(
      await run(`(()=>{
      const $=id=>document.getElementById(id);
      $('help').click();
      const guide=[$('about').open,document.querySelectorAll('#helpTopics [aria-current=true]').length];
      $('close').click();
      $('agentButton').click();
      const tabs=[...$('agentSteps').children].map(el=>el.textContent);
      $('agentSteps').children[1].click();
      const importing=!!$('agSend').hidden && !$('agReceive').hidden;
      $('stageAgent').click();
      const empty=$('agentResult').textContent;
      $('answer').value=JSON.stringify({type:'island.task.v1', brief:'小镇'});
      $('answer').dispatchEvent(new Event('input'));
      $('stageAgent').click();
      const wrongFile=$('agentResult').textContent;
      $('answer').value='';
      $('answer').dispatchEvent(new Event('input'));
      const cleared=$('agentResult').textContent==='' && $('agentDialog').open;
      $('agentSteps').children[0].click();
      $('closeAgent').click();
      return [guide,tabs,importing,empty,wrongFile,cleared]
    })()`),
      [
        [true, 1],
        ['导出任务', '导入方案'],
        true,
        '请选择方案文件，或粘贴 AI 返回的 JSON。',
        '这是导出的任务文件。请导入 AI 返回的方案 JSON。',
        true,
      ],
    );
    win.webContents.send('workbench:command', 'goTo');
    const navigation = await run(`(async()=>{
      const $=id=>document.getElementById(id);
      const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const key=k=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));
      await frame();
      const opened=$('jump').open;
      $('jumpX').value='400';
      $('jumpZ').value='226';
      $('jumpForm').requestSubmit();
      await frame();
      const located=[$('xy').textContent,!$('navigator').hidden];
      $('stage').focus();
      key('0');
      key('Tab');
      await frame();
      const collapsed=getComputedStyle($('drawer')).display==='none';
      key('Tab');key('l');key(']');key('g');
      await frame();
      const line=[$('currentTool').textContent,$('brush').value,$('toggleGrid').getAttribute('aria-pressed')];
      key('i');
      await frame();
      const sample=$('currentTool').textContent;
      key('b');key('[');key('g');key('?');
      const keys=$('about').open && $('helpContent').classList.contains('key-table');
      $('about').close();
      await frame();
      return {opened,located,collapsed,line,sample,keys,zoom:$('pct').textContent};
    })()`);
    assert.deepEqual(navigation, {
      opened: true,
      located: ['X 400　Z 226', true],
      collapsed: true,
      line: ['直线', '2', 'false'],
      sample: '吸管',
      keys: true,
      zoom: '100%',
    });
    // Real pointer capture and light-dismiss must work without committing a stray brush stroke.
    const frame = () =>
      run(
        'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
      );
    const mouse = (type, x, y, button = 'left') =>
      win.webContents.sendInputEvent({
        type,
        x,
        y,
        button,
        clickCount: 1,
        modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [],
      });
    const click = async (x, y, button) => {
      mouse('mouseDown', x, y, button);
      mouse('mouseUp', x, y, button);
      await frame();
    };
    const drawerWidth = () => run("document.getElementById('drawer').offsetWidth");
    const defaultWidth = await drawerWidth();
    mouse('mouseDown', 1360 - defaultWidth, 225);
    mouse('mouseMove', 1040, 225);
    mouse('mouseUp', 1040, 225);
    await frame();
    assert.equal(await drawerWidth(), 320);
    await run("document.getElementById('splitter').dispatchEvent(new MouseEvent('dblclick'))");
    await frame();
    assert.equal(await drawerWidth(), defaultWidth);
    await workspace.splitter({ run, frame, mouse });
    const base = () => run('window.MoBuild.task().reply.base');
    const original = await base();
    await click(500, 418, 'right');
    assert.equal(await run("document.getElementById('context').matches(':popover-open')"), true);
    await click(510, 280);
    assert.equal(await base(), original);
    await click(510, 280);
    assert.notEqual(await base(), original);
    win.webContents.send('workbench:command', 'undo');
    await frame();
    assert.equal(await base(), original);
    // Exercise every island tool through its real inspector and pointer handlers.
    const choose = async (id, i) => {
      await run('document.getElementById("' + id + '").children[' + i + '].click()');
      await frame();
    };
    const press = async (key, code = '', shiftKey = false, metaKey = false) => {
      await run(
        'document.body.dispatchEvent(new KeyboardEvent("keydown",' +
          JSON.stringify({ key, code, shiftKey, metaKey, bubbles: true, cancelable: true }) +
          '))',
      );
      await frame();
    };
    const taskState = () => run('window.MoBuild.task().state');
    assert.deepEqual(
      await run("[...document.querySelectorAll('#layers button')].map(b=>b.textContent)"),
      ['物品', '路面', '山体', '河流'],
    );
    for (const [mode, label, dims] of [
      [0, '地板格', '142 × 121 格'],
      [2, '地形格', '143 × 122 格'],
      [3, '地形格', '143 × 122 格'],
      [1, '地板格', '142 × 121 格'],
    ]) {
      await choose('layers', mode);
      if (mode !== 0)
        assert.deepEqual(
          await run(
            "[...document.querySelectorAll('#buildActions button')].slice(0,2).map(b=>b.textContent)",
          ),
          [null, ['铺路', '擦除路面'], ['升高一层', '降低一层'], ['挖河', '填河']][mode],
        );
      assert.deepEqual(
        await run("['gridName','dims'].map(k=>document.getElementById(k).textContent)"),
        [label, dims],
      );
    }
    assert.equal(
      await run(`(()=>{
      const panel=document.getElementById('construction');
      const icons=[...panel.querySelectorAll('#layers .mode-icon')];
      return panel.scrollWidth<=panel.clientWidth+1&&icons.length===4&&icons.every(el=>el.getBoundingClientRect().height>=30);
    })()`),
      true,
      '岛建模式样式未加载或面板溢出',
    );
    const quickWidth = async (n) =>
      run('document.querySelector("#widthRow .brush-widths").children[' + (n - 1) + '].click()');
    await quickWidth(3);
    assert.deepEqual(await run("['brush','size3'].map(id=>document.getElementById(id).value)"), [
      '3',
      '3',
    ]);
    await quickWidth(1);
    await choose('layers', 0);
    const items = require('./items-electron.cjs');
    await items.setup({ run, frame, base, win });
    await items({ run, frame, click, taskState, base, win });
    const testTable = require('./tabletop-electron.cjs');
    await testTable({ run, frame, click, mouse, base, taskState, win });
    console.log('二维台面通过地面移入、禁放回滚、多件编辑、图层撤销和小窗口测试');
    await choose('catalogue', 0);
    await press('e');
    await click(510, 280);
    const item = (await taskState()).items[0];
    assert.equal(item.id, 'swing');
    assert.equal(item.turn, 1);
    await choose('modes', 1);
    await choose('layers', 0);
    const center = await run(`(()=>{
      const {x,y,width,height}=document.getElementById('scene').getBoundingClientRect();
      return [Math.round(x+width/2),Math.round(y+height/2)];
    })()`);
    await click(...center);
    assert.equal(await run("document.getElementById('itemSelection').hidden"), false);
    await press('e');
    await press('f');
    assert.equal((await taskState()).items[0].turn, 2);
    await run("document.getElementById('flat3').click()");
    await frame();
    await click(center[0] + 3, center[1] + 4);
    await press('r');
    assert.equal(await base(), original);
    await choose('modes', 0);
    for (const [index, field, value] of [
      [1, 'paving', 1],
      [2, 'height', 1],
      [3, 'ground', 'water'],
    ]) {
      await choose('layers', index);
      await click(510, 280);
      assert.equal((await taskState())[field][0][4], value);
      await press('#', 'Digit3', true);
      const states = index === 1 ? [0] : index === 3 ? [1, 0] : [5, 1, 0];
      const caption = await run("document.getElementById('operationExample').textContent");
      if (index === 3) assert.doesNotMatch(caption, /圆弧/);
      else assert.match(caption, /直角.*圆弧.*斜边/s);
      let direction;
      for (const expected of states) {
        await click(510, 280);
        const cut = (await taskState())[index === 2 ? 'ridge' : 'cut']?.[0][4] ?? 0;
        if (index === 2 && expected === 5) {
          assert.ok(cut >= 5 && cut <= 8);
          direction = cut - 4;
        } else assert.equal(cut, index === 2 && expected ? direction : expected);
      }
      for (let i = 0; i <= (index === 1 ? 0 : states.length); i++) {
        win.webContents.send('workbench:command', 'undo');
        await frame();
      }
      assert.equal(await base(), original);
    }
    await choose('layers', 1);
    // A red brick centred on a terrain crossing. Sample the four quarters
    // in the real 2D canvas and WebGL framebuffer, independent of screen DPI.
    const floorCenter = await run(`(()=>{
      const $=id=>document.getElementById(id);
      $('coords').click();$('jumpX').value=390;$('jumpZ').value=248;
      $('jumpForm').requestSubmit();
      const {x,y,width,height}=$('board').getBoundingClientRect();
      return [Math.round(x+(width+30)/2),Math.round(y+(height+22)/2)];
    })()`);
    const quadrants = async (id, farm = false) =>
      run(`(()=>{
      const canvas=document.getElementById('${id}'),gl=canvas.id==='scene'?canvas.getContext('webgl2'):null;
      const r=canvas.getBoundingClientRect();
      const [cx,cy]=${JSON.stringify(id === 'scene' ? center : floorCenter)};
      return [[-6,-6],[6,-6],[-6,6],[6,6]].map(([dx,dy])=>{
        const x=Math.floor((cx+dx-r.x)*canvas.width/r.width),y=Math.floor((cy+dy-r.y)*canvas.height/r.height);
        let rgb=new Uint8Array(4);
        if(gl)gl.readPixels(x,canvas.height-y-1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgb);
        else rgb=canvas.getContext('2d').getImageData(x,y,1,1).data;
        if(${farm})return rgb[0]-rgb[1]>27 && rgb[0]-rgb[2]>50?'soil':[...rgb];
        return rgb[2]-rgb[0]>50?'water':rgb[0]-rgb[1]>27?'brick':[...rgb];
      });
    })()`);
    const undo = async () => {
      win.webContents.send('workbench:command', 'undo');
      await frame();
    };
    // These two points are diagonally adjacent terrain cells at a floor crossing.
    const top = [floorCenter[0] - 6, floorCenter[1] - 6];
    const corner = [floorCenter[0] + 6, floorCenter[1] + 6];
    const text = (id) => run('document.getElementById("' + id + '").textContent');
    assert.equal(await run("document.querySelectorAll('#swatches .sprout').length"), 2);
    await choose('layers', 2);
    for (let h = 1; h <= 3; h++) {
      await click(...top);
      assert.deepEqual((await taskState()).height, [[390, 248, 1, 1, h]]);
    }
    const raised = await base();
    assert.match(await text('status'), /地基/);
    await ruleImage('山体地基');
    await click(...top);
    assert.equal(await base(), raised);
    assert.match(await text('msg'), /第 5 层.*地基.*第 2 层/);
    await run("document.getElementById('altitude').click()");
    assert.ok(
      await run(
        "document.getElementById('altitude').getAttribute('aria-pressed')==='true' && !document.querySelector('#buildActions .on')",
      ),
    );
    assert.deepEqual(
      await run("[...document.querySelectorAll('#swatches button')].map(b=>b.textContent.trim())"),
      Array.from({ length: 8 }, (_, i) => i + 1 + ' 层'),
    );
    await choose('swatches', 1);
    await quickWidth(3);
    await click(...top);
    assert.deepEqual((await taskState()).height, [[389, 247, 3, 3, 1]]);
    await quickWidth(1);
    await choose('swatches', 4);
    assert.match(await text('operationTip'), /周围八格.*第 2 层/);
    await click(...top);
    const supported = await base();
    assert.ok(
      (await taskState()).height.some(([x, z, , , v]) => x === 390 && z === 248 && v === 4),
    );
    await choose('buildActions', 1);
    await click(...corner);
    assert.equal(await base(), supported);
    assert.match(await text('msg'), /地基.*391.*247/);
    assert.equal(await text('checkCount'), '未发现冲突');
    for (let i = 0; i < 5; i++) await undo();
    assert.equal(await base(), original);
    await choose('layers', 1);
    await choose('swatches', 3);
    await click(...floorCenter);
    assert.deepEqual((await taskState()).paving, [[390, 248, 1, 1, 4]]);
    await choose('layers', 3);
    await click(floorCenter[0] - 6, floorCenter[1] - 6);
    assert.deepEqual((await taskState()).coveredRoad, [[390, 248, 1, 1, 1]]);
    await choose('layers', 1);
    const nw = ['water', 'brick', 'brick', 'brick'];
    assert.deepEqual(await quadrants('board'), nw);
    await choose('modes', 1);
    await run("document.getElementById('area3').click();document.getElementById('flat3').click()");
    await choose('layers', 3);
    assert.deepEqual(await quadrants('scene'), nw);
    // A single, level water tile must move without a waterfall nearby.
    // Sample patches inside the wet NW and dry SE quarters of this crossing.
    const reflections = await run(`(async()=>{
      const canvas=document.getElementById('scene'),gl=canvas.getContext('webgl2');
      const size=Math.round(8*canvas.width/canvas.clientWidth);
      const patch=sign=>{
        const pixels=new Uint8Array(size*size*4);
        const offset=Math.round(sign*.75*size);
        gl.readPixels((canvas.width-size)/2+offset,(canvas.height-size)/2-offset,
          size,size,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        return pixels;
      };
      const water=patch(-1),road=patch(1);
      await new Promise(done=>setTimeout(done,350));
      const changed=(a,b)=>a.some((value,i)=>value!==b[i]);
      return {water:changed(water,patch(-1)),road:changed(road,patch(1)),
        reduced:matchMedia('(prefers-reduced-motion: reduce)').matches};
    })()`);
    assert.equal(reflections.water, !reflections.reduced, '平静水面的波光跟随系统动态效果设置');
    assert.equal(reflections.road, false, '水面动画不改动岸上的铺装');
    assert.equal(
      await run("document.getElementById('scene').getContext('webgl2').getError()"),
      0,
      '透明水面和河床合成不能触发 WebGL 错误',
    );
    await undo();
    await click(center[0] + 6, center[1] + 6);
    assert.ok(
      (await taskState()).ground.some(([x, z, , , v]) => x === 391 && z === 247 && v === 'water'),
    );
    await choose('layers', 1);
    assert.deepEqual(await quadrants('scene'), ['brick', 'brick', 'brick', 'water']);
    await undo();
    await undo();
    await click(center[0] - 6, center[1] + 6);
    assert.deepEqual((await taskState()).paving, [[390, 248, 1, 1, 4]]);
    await choose('layers', 0);
    await choose('catalogue', 2);
    // At 23 px per tile, the same offset stays on one road tile but
    // positions an item half a tile away on both axes.
    await click(center[0] + 10, center[1] - 10);
    const lamp = (await taskState()).items[0];
    assert.deepEqual([lamp.id, lamp.x, lamp.z], ['lamp', 390.5, 248.5]);
    assert.deepEqual((await taskState()).paving, [[390, 248, 1, 1, 4]]);
    mouse('mouseDown', center[0] + 11, center[1] - 11);
    mouse('mouseMove', center[0], center[1] - 11);
    mouse('mouseUp', center[0], center[1] - 11);
    await frame();
    assert.deepEqual((await taskState()).items[0], { ...lamp, x: 390 });
    await undo();
    assert.deepEqual((await taskState()).items[0], lamp);
    await undo();
    await undo();
    await items.three({ run, click, center, taskState, undo });
    await testTable({ run, frame, click, mouse, base, taskState, win, center });
    console.log('三维台面通过模型拾取、旋转与保存测试');
    assert.equal(await base(), original);
    await choose('modes', 0);
    await choose('layers', 1);
    const locateReference = async (x, z, clearPointer = false) => {
      await run(`(()=>{
        const $=id=>document.getElementById(id);
        $('coords').click();$('jumpX').value=${x};$('jumpZ').value=${z};
        $('jumpForm').requestSubmit();
        if(${clearPointer})$('board').dispatchEvent(new PointerEvent('pointerleave'));
      })()`);
      await frame();
    };
    await run("document.getElementById('original').click()");
    await locateReference(426, 209);
    assert.match(await text('status'), /固定用地.*原始沙土路/);
    await choose('layers', 2);
    await locateReference(453, 225);
    assert.match(await text('status'), /推算·水面.*2 层/);
    await locateReference(433, 275);
    assert.match(await text('status'), /推算·干地.*3 层/);
    await locateReference(456, 225);
    assert.match(await text('status'), /推算·实机对照干地.*3 层/);
    await locateReference(452, 238);
    assert.match(await text('status'), /推算·实机对照水面.*6 层/);
    await locateReference(459, 224);
    assert.match(await text('status'), /推算·实机对照水面.*4 层/);
    await locateReference(455, 225);
    assert.match(await text('status'), /推算·水面.*2 层/);
    await locateReference(452, 229);
    assert.match(await text('status'), /推算·实机逐格水面.*6 层/);
    await locateReference(460, 227);
    assert.match(await text('status'), /推算·实机逐格水面.*5 层/);
    await locateReference(456, 223);
    assert.match(await text('status'), /推算·实机逐格水面.*3 层/);
    // Neighbouring inferred and pending cells at the same height near the lake.
    // Distinguish the blue dot from the teal colour of a sixth-level tile.
    await locateReference(457, 240);
    assert.match(await text('status'), /推算·实机对照干地.*6 层/);
    const sourceMarks = async (id, visible = true) => {
      const samples = await run(`(()=>{
        const c=document.getElementById('${id}'),gl=c.id==='scene'?c.getContext('webgl2'):null;
        const r=c.getBoundingClientRect();
        const [cx,cy]=${JSON.stringify(id === 'scene' ? center : floorCenter)};
        return [-7,16].map(dx=>{
          const x=Math.floor((cx+dx-r.x)*c.width/r.width),y=Math.floor((cy-7-r.y)*c.height/r.height);
          if(!gl)return Array.from(c.getContext('2d').getImageData(x,y,1,1).data);
          const rgb=new Uint8Array(4);
          gl.readPixels(x,c.height-y-1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgb);
          return Array.from(rgb);
        });
      })()`);
      const [blue, orange] = samples;
      assert.deepEqual(
        [blue[2] - blue[0] > 70 && blue[2] - blue[1] > 45, orange[0] - orange[2] > 85],
        [visible, visible],
        id + ' 层高角标 ' + JSON.stringify(samples),
      );
    };
    await run("document.getElementById('heightMarks').scrollIntoView({block:'nearest'})");
    await locateReference(457, 240, true);
    await sourceMarks('board');
    const referenceBase = await base();
    await run("document.getElementById('heightMarks').click()");
    await frame();
    await sourceMarks('board', false);
    await choose('modes', 1);
    await run("document.getElementById('area3').click();document.getElementById('flat3').click()");
    await choose('styles3', 1);
    assert.equal(await run("document.getElementById('heightMarks3').checked"), false);
    await sourceMarks('scene', false);
    await run("document.getElementById('heightMarks3').click()");
    await frame();
    await sourceMarks('scene');
    assert.equal(await base(), referenceBase);
    await click(...center);
    assert.match(await text('info3'), /6 层.*推算·实机对照干地/);
    await click(center[0] + 23, center[1]);
    assert.match(await text('info3'), /6 层.*待定·无寻路面/);
    await choose('modes', 0);
    await locateReference(452, 228);
    assert.match(await text('status'), /推算·实机逐格水面.*4 层/);
    await projectImage('层高标记', 'MOBUILD_TERRAIN_IMAGES');
    await choose('modes', 1);
    await run("document.getElementById('area3').click();document.getElementById('flat3').click()");
    await frame();
    await click(...center);
    assert.match(await text('info3'), /4 层.*推算·实机逐格水面/);
    await projectImage('三维层高标记', 'MOBUILD_TERRAIN_IMAGES');
    await choose('styles3', 0);
    await choose('modes', 0);
    assert.equal(await run("document.getElementById('heightMarks').checked"), true);
    await locateReference(354, 288);
    assert.match(await text('status'), /临海.*黄虚线/);
    // Centre the camera on the last inland support on a straight western shore.
    // Measure the yellow stripe in CSS pixels before and after switching tools.
    await locateReference(352, 285, true);
    const checkShore = async (id, centre) => {
      const stripe = async () =>
        run(`(()=>{
        const c=document.getElementById('${id}'),gl=c.id==='scene'?c.getContext('webgl2'):null;
        const r=c.getBoundingClientRect(), scale=c.width/r.width;
        const [cx,cy]=${JSON.stringify(centre)};
        const x=Math.round((cx-r.x-8)*scale),y=Math.round((cy-r.y-22)*scale);
        const w=Math.round(32*scale),h=Math.round(44*scale);
        const d=gl?new Uint8Array(w*h*4):c.getContext('2d').getImageData(x,y,w,h).data;
        if(gl)gl.readPixels(x,c.height-y-h,w,h,gl.RGBA,gl.UNSIGNED_BYTE,d);
        const cols=Array(w).fill(0);
        for(let i=0;i<w*h;i++) if(d[4*i]>210 && d[4*i+1]>163 && d[4*i+2]<115)cols[i%w]++;
        return cols.indexOf(Math.max(...cols))/scale-8;
      })()`);
      for (const [tool, offset] of [
        [2, 12],
        [1, 0],
        [3, 12],
      ]) {
        await choose('layers', tool);
        const dx = await stripe();
        assert.ok(Math.abs(dx - offset) <= 3, id + ' 黄虚线 ' + tool + ' 偏移 ' + dx);
      }
    };
    await checkShore('board', floorCenter);
    await choose('modes', 1);
    await run("document.getElementById('area3').click();document.getElementById('flat3').click()");
    await frame();
    await checkShore('scene', center);
    console.log('2D 和 WebGL 海岸黄虚线通过山体、路面、河流原位切换与半格取色验证');
    await click(...center);
    assert.equal(await base(), referenceBase);
    await choose('modes', 0);
    await choose('layers', 1);
    // The warm stone in the last column east of the farm must use the
    // calibrated finish in all four quadrants of both renderers.
    await locateReference(432, 264, true);
    const assertWarm = (samples) => {
      for (const rgb of samples)
        assert.ok(
          Array.isArray(rgb) && rgb[0] > rgb[1] && rgb[1] - rgb[2] > 25,
          JSON.stringify(samples),
        );
    };
    assertWarm(await quadrants('board'));
    await choose('modes', 1);
    await run("document.getElementById('area3').click();document.getElementById('flat3').click()");
    await frame();
    assertWarm(await quadrants('scene'));
    await choose('modes', 0);
    // The NE farm tile has stone immediately to its north and east.
    // All four quarters must stay brown on both sides of the terrain crossing.
    await locateReference(429, 264, true);
    const soil = Array(4).fill('soil');
    assert.deepEqual(await quadrants('board', true), soil);
    await choose('modes', 1);
    await run("document.getElementById('area3').click();document.getElementById('flat3').click()");
    await frame();
    assert.deepEqual(await quadrants('scene', true), soil);
    await run("document.getElementById('base3').click()");
    await frame();
    assert.ok(!(await quadrants('scene', true)).includes('soil'));
    await choose('modes', 0);
    assert.equal(await base(), original);
    await press('0');
    const result = await run(`(async()=>{
   const $=id=>document.getElementById(id);
   $('agentButton').click();
   $('exampleAgent').click();
   if($('reviewBar').hidden)throw Error('提案预览失败');
   $('acceptAgent').click();
   await $('save').onclick();
   const canceled=$('state').textContent;
   await $('save').onclick();
   const saved=$('state').textContent;
   $('modes').children[1].click();
   const in3D=document.body.classList.contains('in3d');
   const message=$('msg').textContent;
   const exported=in3D && $('png').onclick();
   $('modes').children[0].click();
   if(!await exported)throw Error('3D 导出失败 '+$('msg').textContent);
   if(!await $('png').onclick())throw Error('2D 导出失败 '+$('msg').textContent);
   $('agentButton').click();
   await $('taskFile').onclick();
   $('closeAgent').click();
   return {canceled,saved,in3D,message};
 })()`);
    assert.equal(result.canceled, '未保存');
    assert.equal(result.saved, '已保存');
    assert.equal(result.in3D, true, result.message);
    const saved = readFileSync(files.get('未命名岛屿.mobuild'), 'utf8');
    const task = JSON.parse(readFileSync(files.get('莫建-任务-main.json'), 'utf8'));
    assert.ok(task.state.labels.some((label) => label[2] === '蔷薇水庭'));
    for (const name of ['莫建-未命名岛屿-整岛规划-3D.png', '莫建-未命名岛屿-整岛规划-地面.png']) {
      const png = readFileSync(files.get(name));
      assert.equal(png.subarray(1, 4).toString(), 'PNG');
      assert.ok(png.length > 10000);
      if (name === '莫建-未命名岛屿-整岛规划-地面.png')
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [3024, 2610]);
    }
    const button = async (id) => {
      await run('document.getElementById(' + JSON.stringify(id) + ').click()');
      await frame();
    };
    const submitName = async (name) => {
      await run(`(()=>{
        document.getElementById('newName').value=${JSON.stringify(name)};
        document.getElementById('nameForm').requestSubmit();
      })()`);
      await frame();
    };
    const selectTab = async (i) => {
      await run(
        'document.querySelectorAll("#projectTabs .project-tab")[ ' +
          i +
          ' ].firstElementChild.click()',
      );
      await frame();
    };
    const count = (selector) =>
      run('document.querySelectorAll(' + JSON.stringify(selector) + ').length');
    const fileInput = async (id, data, name) => {
      await run(`(async()=>{
        const input=document.getElementById('${id}');
        const transfer=new DataTransfer();
        transfer.items.add(new File([${JSON.stringify(data)}],${JSON.stringify(name)}));
        input.files=transfer.files;
        await input.onchange();
      })()`);
      await frame();
    };
    assert.equal(JSON.parse(saved).format, 'mobuild.project/2');
    pickedFile = files.get('未命名岛屿.mobuild');
    await run("document.getElementById('openPlan').onclick()");
    assert.equal(await count('.project-tab'), 1);
    await button('closeProject');
    assert.equal(await base(), original);
    await run("document.getElementById('showWelcome').onclick()");
    assert.equal(await count('#welcomeRecent button'), 1);
    await run("document.querySelector('#welcomeRecent button').onclick()");
    assert.equal(await base(), task.reply.base);
    assert.equal(await count('.project-tab'), 1);
    await run("document.getElementById('recentProjects').onclick()");
    assert.equal(await count('#recents button'), 1);
    await run('document.querySelector("#recents button").click()');
    await frame();
    assert.equal(await count('.project-tab'), 1);
    await run("document.getElementById('showWelcome').onclick()");
    await run("document.getElementById('welcomeOpen').onclick()");
    assert.equal(await count('.project-tab'), 1, '欢迎页打开已载入的项目应切回现有标签');
    await require('./habitats-electron.cjs')({
      run,
      button,
      frame,
      count,
      text,
      base,
      taskState,
      undo,
      win,
    });
    await button('newProject');
    await run("document.getElementById('projectName').value='林湾岛'");
    await projectImage('新建');
    await run("document.getElementById('projectForm').requestSubmit()");
    await frame();
    assert.equal(await count('.project-tab'), 2);
    assert.equal(await count('#boards button'), 1);
    assert.deepEqual(
      await run(
        "[...document.querySelectorAll('#builtins .part-tile span')].map(el => el.textContent)",
      ),
      ['蔷薇水庭', '林间喷泉'],
    );
    const titleOf = (selector) =>
      run('document.querySelector(' + JSON.stringify(selector) + ').title');
    assert.match(await titleOf('#builtins .part-tile button'), /作者.*MoBuild/);
    const blank = await base();
    assert.equal(blank, original);
    await button('closeProject');
    assert.equal(await run("document.getElementById('closeDialog').open"), true);
    await run("document.getElementById('closeDialog').close()");
    await button('renameBoard');
    await submitName('水岸总规');
    const part = async (name) => {
      const selector = '#builtins [aria-label="放置 ' + name + '"]';
      await run('document.querySelector(' + JSON.stringify(selector) + ').click()');
      await frame();
    };
    const position = async (x, z) => {
      await run(`(()=>{
        const $=id=>document.getElementById(id);
        $('partX').value=${x};$('partZ').value=${z};
        $('partZ').onchange();
      })()`);
      await frame();
    };
    const pose = () => run("['partX','partZ'].map(k=>document.getElementById(k).valueAsNumber)");
    const { terrace } = await import('./fixtures/terrace.js');
    const { writePart } = await import('../src/core/project.js');
    const sourceUrl = 'https://example.org/design?id=127&view=map';
    const sample = writePart({ ...terrace, author: '青屿', sourceUrl });
    await fileInput('partFile', sample, '梯田.mopart');
    const localTile = '#localParts .part-tile button';
    assert.match(await titleOf(localTile), /作者.*青屿\n来源.*example\.org/);
    assert.match(await titleOf(localTile), /名称和署名只读/);
    assert.ok((await titleOf('#partHero')).includes(sourceUrl));
    await position(360, 278);
    assert.equal(await text('partName'), '梯田试验区');
    assert.equal(await text('partLevel'), '不变');
    assert.equal(await text('partStatus'), '可以放置');
    assert.match(await text('partReview'), /区域负荷 1 处/);
    assert.deepEqual(await pose(), [360, 278]);
    assert.deepEqual(
      await run(`['','36','360'].map(value=>{
      const field=document.getElementById('partX');
      field.value=value;
      field.dispatchEvent(new Event('input'));
      return document.getElementById('confirmPart').disabled;
    })`),
      [true, true, false],
    );
    assert.equal(await run("document.getElementById('confirmPart').disabled"), false);
    await press('r');
    await press('ArrowRight');
    assert.equal(await text('partAngle'), '90°');
    assert.deepEqual(await pose(), [361, 278]);
    await position(414, 234);
    assert.match(await text('partStatus'), /固定用地/);
    assert.equal(await run("document.getElementById('confirmPart').disabled"), true);
    await press('Escape');
    assert.equal(await base(), blank);
    await run("document.querySelector('#localParts .part-tile button').click()");
    await position(360, 278);
    await projectImage('放置组件');
    await choose('modes', 1);
    assert.equal(await run("document.body.classList.contains('in3d')"), true);
    await projectImage('三维预览');
    await press('Enter');
    assert.equal(await text('instanceCount'), '1');
    await choose('modes', 0);
    await button('locatePart');
    assert.match(await titleOf('#instances button'), /作者.*青屿/);
    const nameOpen = () => run("document.getElementById('nameDialog').open");
    const bylineHidden = () =>
      run(
        "document.getElementById('creditFields').hidden && document.getElementById('creditFields').disabled",
      );
    const openLocalMenu = () =>
      run("document.querySelector('#localParts .part-tile button:last-child').click()");
    const checkProtected = async (id) => {
      assert.ok(await run("document.getElementById('" + id + "').hidden"));
      // The handler should reject a direct invocation as well as hiding the action.
      await button(id);
      assert.equal(await nameOpen(), false);
    };
    await openLocalMenu();
    await checkProtected('renamePart');
    await checkProtected('renameInstance');
    await run("document.getElementById('exportPart').onclick()");
    assert.equal(await nameOpen(), false);
    assert.deepEqual(
      JSON.parse(readFileSync(files.get('莫建-梯田试验区.mopart'), 'utf8')),
      JSON.parse(sample),
    );
    const searchParts = (value) =>
      run(
        `(()=>{
      const search=document.getElementById('findPart');
      search.value=` +
          JSON.stringify(value) +
          `;
      search.dispatchEvent(new Event('input'));
      return document.querySelectorAll('#localParts .part-tile').length;
    })()`,
      );
    assert.equal(await searchParts('青屿'), 1);
    assert.equal(await searchParts('青屿 梯田'), 1);
    await searchParts('');
    assert.match(await titleOf('#instances button'), /作者.*青屿/);
    await run("document.querySelector('#localParts .part-tile button:last-child').click()");
    await button('deletePart');
    await button('confirmRemove');
    assert.equal(await count('#localParts .part-tile'), 0);
    await checkProtected('renameInstance');
    await choose('instances', 0);
    await button('locatePart');
    const placedBase = await base();
    const partCenter = await run(`(()=>{
      const {x,y,width,height}=document.getElementById('board').getBoundingClientRect();
      return [Math.round(x+width/2),Math.round(y+height/2)];
    })()`);
    mouse('mouseDown', ...partCenter);
    mouse('mouseMove', partCenter[0] + 26, partCenter[1] + 16);
    mouse('mouseUp', partCenter[0] + 26, partCenter[1] + 16);
    await frame();
    assert.equal(await text('partHeading'), '移动组件');
    assert.notDeepEqual(await pose(), [360, 278]);
    await press('Escape');
    assert.equal(await base(), placedBase);
    assert.equal((await text('remaining')).replace(/,/g, ''), '内陆可编辑 14273 格');
    await checkProtected('renameInstance');
    assert.equal((await taskState()).components[0].name, '梯田试验区');
    assert.equal(await base(), placedBase);
    await choose('instances', 0);
    await press('d', 'KeyD', false, true);
    assert.equal(await text('partHeading'), '放置组件');
    await position(360, 278);
    assert.match(await text('partStatus'), /重叠/);
    await position(434, 287);
    await press('r');
    await button('confirmPart');
    assert.equal((await taskState()).items.length, 64);
    await undo();
    assert.equal(await base(), placedBase);
    await choose('instances', 0);
    await button('movePart');
    await position(434, 287);
    await button('confirmPart');
    assert.deepEqual((await taskState()).components[0].rect, [434, 246, 42, 42]);
    await undo();
    assert.equal(await base(), placedBase);
    await choose('instances', 0);
    await button('detachPart');
    assert.equal((await taskState()).components, undefined);
    assert.equal((await taskState()).items.length, 32);
    await undo();
    await choose('instances', 0);
    await button('removePart');
    assert.equal(await base(), blank);
    assert.equal((await text('remaining')).replace(/,/g, ''), '内陆可编辑 16037 格');
    await undo();
    assert.equal(await base(), placedBase);
    assert.equal(await text('checkCount'), '区域负荷 1 处');
    await run("document.getElementById('original').click()");
    await frame();
    assert.equal(await text('checkCount'), '2 处冲突　1 处提醒');
    await run("document.getElementById('suggestHeight').click()");
    await frame();
    assert.equal(
      await run("document.querySelector('#swatches button.on').textContent.trim()"),
      '3 层',
    );
    assert.match(await text('issueKind'), /施工冲突.*374.*279/);
    assert.match(await text('issueText'), /瀑布/);
    assert.equal(
      await run(
        "document.getElementById('drawer').scrollWidth <= document.getElementById('drawer').clientWidth+1",
      ),
      true,
    );
    await ruleImage('瀑布落点');
    await run(
      "document.getElementById('original').click(); document.getElementById('checks').open=false",
    );
    await frame();
    assert.equal(await base(), placedBase);
    assert.equal(await text('checkCount'), '区域负荷 1 处');
    assert.deepEqual(
      await run(`[window.MoBuild.task().reply.page,window.MoBuild.task().state.items.length,
        document.querySelector('#boards .on').textContent]`),
      ['main', 32, '水岸总规'],
    );
    for (const layer of [1, 0, 2, 3, 1]) {
      await choose('layers', layer);
      assert.equal(await base(), placedBase);
    }
    const exportLayout = async (name) => {
      assert.ok(await run("document.getElementById('png').onclick()"));
      const data = readFileSync(files.get('莫建-林湾岛-水岸总规-' + name + '.png'));
      assert.equal(data.subarray(1, 4).toString(), 'PNG');
      return data;
    };
    await exportLayout('地面');
    await choose('modes', 1);
    await run("document.getElementById('flat3').click()");
    for (const layer of [1, 2, 3, 0]) {
      await choose('layers', layer);
      assert.equal(await base(), placedBase);
    }
    await run(
      "document.getElementById('checks').open=true;document.getElementById('locateIssue').click()",
    );
    await frame();
    assert.match(await text('issueText'), /区域负荷/);
    const inspectionExport = await exportLayout('3D');
    await run("document.getElementById('checks').open=false");
    await frame();
    assert.ok((await exportLayout('3D')).equals(inspectionExport), '施工检查标记不应烧入 PNG');
    await run(
      "document.getElementById('base3').click();document.getElementById('suggestHeight').click()",
    );
    await frame();
    assert.match(await text('issueText'), /瀑布/);
    await run(
      "document.getElementById('base3').click();document.getElementById('checks').open=false",
    );
    await frame();
    assert.equal(await base(), placedBase);
    await choose('modes', 0);
    await button('duplicateBoard');
    await submitName('东岸备选');
    assert.equal(await count('#boards button'), 2);
    assert.equal((await taskState()).items.length, 32);
    await choose('instances', 0);
    await button('movePart');
    await position(434, 287);
    await button('confirmPart');
    await choose('boards', 0);
    assert.equal(await base(), placedBase);
    await choose('boards', 1);
    assert.deepEqual((await taskState()).components[0].rect, [434, 246, 42, 42]);
    await choose('instances', 0);
    await button('keepInstance');
    assert.equal(await nameOpen(), false);
    assert.ok((await titleOf(localTile)).includes(sourceUrl));
    assert.equal(await count('#localParts .part-tile'), 1);
    await run("document.getElementById('exportInstance').onclick()");
    const partFile = readFileSync(files.get('莫建-梯田试验区.mopart'), 'utf8');
    assert.equal(JSON.parse(partFile).format, 'mobuild.component/1');
    assert.equal(JSON.parse(partFile).author, '青屿');
    assert.equal(JSON.parse(partFile).sourceUrl, sourceUrl);
    await button('newBoard');
    await submitName('试种区');
    await fileInput('partFile', partFile, '示例.mopart');
    assert.equal(await count('#localParts .part-tile'), 2);
    assert.deepEqual(
      await run(
        "[...document.querySelectorAll('#localParts .part-tile span')].map(s=>s.textContent)",
      ),
      ['梯田试验区', '梯田试验区'],
    );
    await button('confirmPart');
    assert.equal((await taskState()).items.length, 32);
    await button('deleteBoard');
    await button('confirmRemove');
    assert.equal(await count('#boards button'), 2);
    await choose('boards', 0);
    assert.equal(await base(), placedBase);
    await press('0');
    await part('蔷薇水庭');
    await position(436, 284);
    await button('confirmPart');
    await part('林间喷泉');
    await position(416, 267);
    await button('confirmPart');
    await run("document.getElementById('msg').hidden=true");
    assert.equal(await text('instanceCount'), '3');
    await button('renameProject');
    assert.ok(await bylineHidden());
    await submitName('林湾岛');
    assert.doesNotMatch(await titleOf('.project-tab.current button'), /作者/);
    const assembled = await base();
    await choose('modes', 1);
    await button('all3');
    await choose('modes', 0);
    await run("document.getElementById('save').onclick()");
    assert.equal(await text('state'), '已保存');
    pickedFile = files.get('林湾岛.mobuild');
    const built = JSON.parse(readFileSync(pickedFile, 'utf8'));
    assert.deepEqual(
      built.boards.map((b) => b.name),
      ['水岸总规', '东岸备选'],
    );
    assert.equal(built.library.length, 2);
    assert.equal(built.author, undefined);
    assert.equal(built.library[0].sourceUrl, sourceUrl);
    assert.equal(built.boards[1].plan.instances[0].author, '青屿');
    await button('closeProject');
    assert.equal(await base(), task.reply.base);
    await run("document.getElementById('openPlan').onclick()");
    assert.equal(await base(), assembled);
    await selectTab(0);
    assert.equal(await base(), task.reply.base);
    await selectTab(1);
    assert.equal(await base(), assembled);
    assert.equal(await text('instanceCount'), '3');
    assert.equal(await count('#localParts .part-tile'), 2);
    assert.doesNotMatch(await titleOf('.project-tab.current button'), /作者/);
    assert.ok((await titleOf(localTile)).includes(sourceUrl));
    await openLocalMenu();
    await checkProtected('renamePart');
    // Send a real instance across two open projects, without writing another file.
    await choose('instances', 0);
    await button('instanceActions');
    await button('sendInstance');
    assert.equal(await count('#destinations button'), 1);
    await choose('destinations', 0);
    assert.match(await titleOf(localTile), /作者.*青屿/);
    assert.equal(await text('partName'), '梯田试验区');
    assert.equal(await text('partLevel'), '不变');
    assert.equal(await text('partStatus'), '可以放置');
    assert.equal(await text('partReview'), '全岛提醒　桥/坡道 12 处　负荷 1 处');
    assert.equal(await count('#localParts .part-tile'), 1);
    await press('Escape');
    await openLocalMenu();
    await checkProtected('renamePart');
    assert.equal(await base(), task.reply.base);
    await selectTab(1);
    assert.equal(await base(), assembled);
    // A user-created piece, captured by actual pointer events and dragged to another spot.
    await button('newBoard');
    await submitName('组件试验');
    await choose('layers', 1);
    await press('0');
    await click(510, 280);
    assert.equal((await taskState()).paving.length, 1);
    await button('capturePart');
    assert.equal(await run("document.body.classList.contains('selecting')"), true);
    const stampAt = await run(`(()=>{
      const {x,y,width,height}=document.getElementById('board').getBoundingClientRect();
      return [x+width/2,y+height/2];
    })()`);
    // Selection expands the canvas on both sides. Pick around the entire west bank.
    const [sx, sy] = stampAt.map(Math.round);
    mouse('mouseDown', sx - 188, sy - 184);
    mouse('mouseMove', sx - 55, sy - 60);
    mouse('mouseUp', sx - 55, sy - 60);
    await frame();
    assert.equal(await run("document.getElementById('nameDialog').open"), true, await text('msg'));
    assert.ok(await bylineHidden());
    await submitName('林中小路');
    assert.equal(await count('#localParts .part-tile'), 3);
    await openLocalMenu();
    await button('renamePart');
    assert.ok(await nameOpen());
    assert.ok(await bylineHidden());
    await submitName('手绘小路');
    await openLocalMenu();
    await button('exportPart');
    assert.ok(await nameOpen());
    assert.equal(await bylineHidden(), false);
    assert.equal(await text('nameTitle'), '导出组件');
    await run("document.getElementById('creditSource').value='javascript:alert(1)'");
    await submitName('手绘小路');
    assert.ok(
      await run(
        "document.getElementById('nameDialog').open && !document.getElementById('creditSource').validity.valid",
      ),
    );
    await run(`(()=>{
      const url=document.getElementById('creditSource');
      url.value='https://example.org/design?id=127&view=map'; url.dispatchEvent(new Event('input'));
      document.getElementById('creditAuthor').value='青屿';
    })()`);
    await projectImage('组件署名', 'MOBUILD_CREDIT_IMAGES');
    await submitName('手绘小路');
    assert.equal(await nameOpen(), false);
    const exported = '莫建-手绘小路.mopart';
    for (let i = 0; i < 60 && !files.has(exported); i++) await frame();
    const signed = JSON.parse(readFileSync(files.get(exported), 'utf8'));
    assert.equal(signed.name, '手绘小路');
    assert.equal(signed.author, '青屿');
    assert.equal(signed.sourceUrl, sourceUrl);
    assert.equal(signed.creationId, undefined);
    assert.doesNotMatch(await titleOf(localTile), /作者|来源|只读/);
    await run("document.querySelector('#localParts .part-tile>button').click()");
    await frame();
    assert.equal(await text('partName'), '手绘小路');
    await position(435, 285);
    const beforeDrag = await pose();
    const point = await run(`(()=>{
      const b=document.getElementById('board').getBoundingClientRect();
      return [Math.round(b.left+b.width/2+125),Math.round(b.top+b.height/2-127)];
    })()`);
    mouse('mouseDown', ...point);
    mouse('mouseMove', point[0] + 20, point[1] + 25);
    mouse('mouseUp', point[0] + 20, point[1] + 25);
    await frame();
    assert.notDeepEqual(await pose(), beforeDrag);
    await position(435, 285);
    await button('confirmPart');
    assert.equal((await taskState()).paving.length, 2);
    await choose('instances', 0);
    await button('renameInstance');
    assert.ok(await nameOpen());
    assert.ok(await bylineHidden());
    await submitName('我的小路');
    assert.equal((await taskState()).components[0].name, '我的小路');
    await button('exportInstance');
    assert.ok(await nameOpen());
    assert.equal(await bylineHidden(), false);
    assert.equal(await run("document.getElementById('creditAuthor').value"), '');
    await run("document.getElementById('nameDialog').close()");
    await undo();
    assert.equal((await taskState()).components[0].name, '手绘小路');
    await undo();
    assert.equal((await taskState()).paving.length, 1);
    // A file is an import even on its original machine, including unsigned ones.
    for (const entry of [signed, { ...signed, author: undefined, sourceUrl: undefined }]) {
      await fileInput('partFile', JSON.stringify(entry), '自己导出的组件.mopart');
      assert.equal(await text('partName'), '手绘小路');
      await press('Escape');
      await openLocalMenu();
      await checkProtected('renamePart');
      await run("document.getElementById('exportPart').onclick()");
      assert.equal(await nameOpen(), false);
      assert.deepEqual(
        JSON.parse(readFileSync(files.get(exported), 'utf8')),
        JSON.parse(JSON.stringify(entry)),
      );
    }
    await button('closeProject');
    await button('discardClose');
    assert.equal(await count('.project-tab'), 1);
    assert.equal(await base(), task.reply.base);
    await button('exampleProject');
    assert.equal(await text('state'), '示例项目');
    assert.equal(await text('instanceCount'), '3');
    assert.equal(await count('#boards button'), 2);
    assert.equal(await count('#localParts .part-tile'), 2);
    assert.equal(await text('checkCount'), '桥/坡道 20 处　负荷 1 处');
    const checkSummaryFits = () =>
      run(`(()=>{
      const drawer=document.getElementById('drawer');
      return document.querySelector('#checks summary').getBoundingClientRect().height < 28 &&
        drawer.scrollWidth <= drawer.clientWidth+1;
    })()`);
    assert.ok(await checkSummaryFits(), '默认宽度的施工检查应在一行内显示');
    await projectImage('林湾岛');
    const sampleBase = await base();
    await require('./builder-electron.cjs')({
      win,
      run,
      click,
      frame,
      button,
      text,
      fileInput,
      partFile,
      projectFile: JSON.stringify(built),
      base,
      files,
    });
    await run("document.body.style.setProperty('--drawer-width','244px')");
    await frame();
    assert.ok(await checkSummaryFits(), '最窄侧栏应完整显示施工检查摘要');
    await run(
      "document.body.style.removeProperty('--drawer-width');document.getElementById('checks').open=true",
    );
    await frame();
    assert.equal(await count('#issueGroups button'), 2);
    await choose('issueGroups', 1);
    assert.equal(await text('issueIndex'), '21 / 21');
    assert.match(await text('issueText'), /13 件物品.*显示区域负荷/);
    assert.equal(
      await run("document.querySelector('#issueGroups button[aria-pressed=true]').value"),
      'load',
    );
    assert.equal(await base(), sampleBase);
    await projectImage('施工提醒');
    await button('nextIssue');
    assert.match(await text('issueText'), /木桥.*两岸落点/);
    assert.equal(await text('issueIndex'), '1 / 21');
    await run("document.getElementById('checks').open=false");
    await button('fit');
    await choose('instances', 0);
    await choose('instances', 1);
    await choose('boards', 1);
    await choose('modes', 1);
    await button('home3');
    await projectImage('东岸方案');
    const eastBase = await base();
    await run("document.getElementById('checks').open=true");
    await choose('issueGroups', 1);
    assert.match(await text('issueText'), /显示区域负荷/);
    await choose('issueGroups', 0);
    assert.match(await text('issueText'), /木桥.*两岸落点/);
    assert.equal(await base(), eastBase);
    await run("document.getElementById('checks').open=false");
    await choose('modes', 0);
    await button('closeProject');
    assert.equal(await count('.project-tab'), 1);
    await require('./canvas-menu-electron.cjs')({
      win,
      run,
      frame,
      click,
      button,
      text,
      choose,
      part,
      position,
      base,
      taskState,
    });
    await require('./layers-electron.cjs')({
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
    });
    // Capturing a hidden macOS window can reduce later animation frames to 1 Hz.
    // Run the optional new-project captures after pointer and keyboard checks.
    const terrainProject = await require('./terrain-electron.cjs')({
      win,
      run,
      button,
      frame,
      text,
      count,
      base,
      taskState,
      fileInput,
      projectImage,
      selectTab,
      files,
      choose,
    });
    assert.deepEqual(errors, []);
    console.log('桌面 V3 导入通过布局筛选、预览取消、缓存对比、保存重开和项目隔离验证');
    const testPage = async (check) => {
      const page = openStandalone();
      try {
        await page.loadFile(join(__dirname, '../dist/莫建.html'));
        page.webContents.setBackgroundThrottling(false);
        await welcome.dismiss(page);
        await check(page, projectImage);
      } finally {
        page.destroy();
      }
    };
    const projections = require('./projection-electron.cjs');
    await testPage(require('./structures-electron.cjs'));
    await testPage(require('./part-placement-electron.cjs'));
    await testPage(require('./navigation-electron.cjs'));
    await testPage(projections);
    if (process.env.MOBUILD_PROJECTION_IMAGES === '1') await testPage(projections.images);
    await testPage(require('./trim-electron.cjs'));
    const standalone = openStandalone();
    await standalone.loadFile(join(__dirname, '../dist/莫建.html'));
    standalone.webContents.setBackgroundThrottling(false);
    await welcome.dismiss(standalone);
    await workspace.offline(standalone);
    await items.setupImage(standalone, projectImage);
    await require('./habitats-electron.cjs').offline(standalone);
    await testTable.offline(standalone);
    const reopened = await standalone.webContents.executeJavaScript(`(async()=>{
      const data=new DataTransfer();
      data.items.add(new File([${JSON.stringify(saved)}],'sample.mobuild'));
      await window.ondrop({dataTransfer:data,preventDefault(){}});
      return window.MoBuild.task().reply.base;
    })()`);
    assert.equal(reopened, task.reply.base);
    const { terrainFile } = await import('./fixtures/terrain.js');
    const created = await standalone.webContents.executeJavaScript(`(async()=>{
      const data=new DataTransfer();
      data.items.add(new File([${JSON.stringify(terrainFile())}],'海风.csv'));
      await window.ondrop({dataTransfer:data,preventDefault(){}});
      const dialog = document.getElementById('projectDialog');
      const ready = dialog.open && !document.getElementById('createProject').disabled;
      document.getElementById('projectForm').requestSubmit();
      const {referenceOn,editableCount} = window.MoBuild.task().state;
      return [ready,dialog.open,referenceOn,editableCount];
    })()`);
    assert.deepEqual(created, [true, false, true, 1412]);
    const offline = await standalone.webContents.executeJavaScript(`(async()=>{
      const data=new DataTransfer();
      data.items.add(new File([${JSON.stringify(terrainProject)}],'海风.mobuild'));
      await window.ondrop({dataTransfer:data,preventDefault(){}});
      return window.MoBuild.task().state.editableCount;
    })()`);
    assert.equal(offline, 1412);
    await require('./terrain-electron.cjs').offline(standalone);
    await items.offline(standalone);
    await items.images({ run, choose, projectImage });
    standalone.destroy();
    const freshPage = openStandalone();
    await freshPage.loadFile(join(__dirname, '../dist/莫建.html'));
    await welcome.dismiss(freshPage);
    await items.restored(freshPage);
    const restored = await openWindow({ show: false });
    await welcome.dismiss(restored);
    await items.restored(restored);
    await require('./circle-electron.cjs')(restored, files, projectImage);
    await items.backup(restored, freshPage, files);
    freshPage.destroy();
    restored.destroy();
    // Each capture may leave a modal, placement preview or resized viewport behind.
    if (process.env.MOBUILD_MENU_IMAGES === '1')
      await testPage(require('./canvas-menu-electron.cjs').image);
    if (process.env.MOBUILD_BUILDER_IMAGES === '1')
      await testPage(require('./builder-electron.cjs').images);
    if (process.env.MOBUILD_HABITAT_IMAGES === '1')
      await testPage(require('./habitats-electron.cjs').image);
    if (process.env.MOBUILD_TABLE_IMAGES === '1') await testPage(testTable.image);
    await testPage(require('./furniture-electron.cjs'));
    if (process.env.MOBUILD_WORKSPACE_IMAGES === '1') {
      const preview = await openWindow({ show: false });
      await welcome.dismiss(preview);
      preview.webContents.setBackgroundThrottling(false);
      preview.setContentSize(1360, 800);
      await workspace.images(preview, projectImage);
      preview.destroy();
    }
    win.destroy();
    clearTimeout(timeout);
    console.log(
      'Electron 通过空白岛屿与地形导入、离线页新建和重开、地基退格与回滚、瀑布落点定位、实机复核提示、组件署名、项目标签和蓝图隔离、图层和步骤管理、组件旋转移动拆分和导入导出、小栖地选址与布景调整、四种岛建模式、物品库查询与替换、半格错位与四角像素取样、跨视图摆放与修边、布局、快捷键、菜单、导航、提案预览、保存、最近记录、打开和拖入项目、WebGL 2、2D/3D PNG 和任务导出测试',
    );
    app.exit(0);
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
