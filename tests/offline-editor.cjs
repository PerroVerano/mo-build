const assert = require('node:assert/strict');

module.exports = function offlineEditor(target) {
  const wc = target.webContents;
  const errors = [];
  wc.on('console-message', (ev) => {
    if (ev.level === 'error') errors.push(ev.message);
  });
  const run = async (script) => {
    try {
      return await wc.executeJavaScript(
        `(()=>{const el=id=>document.getElementById(id);${script}})()`,
        true,
      );
    } catch (error) {
      console.error('离线页测试脚本失败', script.slice(0, 100), errors.slice(-3));
      throw error;
    }
  };
  const frame = () =>
    run(
      'return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
    );
  const action = async (script) => {
    await run(script);
    await frame();
  };
  const click = (id) => action(`el('${id}').click()`);
  function load(id, name, content) {
    return action(`const input=el('${id}'),dt=new DataTransfer();
      dt.items.add(new File([${JSON.stringify(content)}],'${name}'));
      input.files=dt.files;
      return input.onchange();`);
  }
  const key = (key, mods = {}) =>
    action(
      `(el('tabletop').open?el('tableGrid'):el('stage')).dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},... ${JSON.stringify(mods)},bubbles:true,cancelable:true}))`,
    );
  const items = () => run('return window.MoBuild.task().state.items');
  const base = () => run('return window.MoBuild.task().reply.base');
  // Read the actual PNG in memory. Keep the user's downloads untouched.
  const png = async () => {
    const data = await run(`return (async()=>{
      const anchor=HTMLAnchorElement.prototype, original=anchor.click;
      const create=URL.createObjectURL;
      let png;
      try {
        URL.createObjectURL=blob=>{png=blob;return create.call(URL,blob)};
        anchor.click=function(){URL.revokeObjectURL(this.href)};
        await el('png').onclick();
      } finally {
        anchor.click=original;
        URL.createObjectURL=create;
      }
      if (png?.type!=='image/png') throw Error('未生成 PNG');
      return new Uint8Array(await png.arrayBuffer());
    })()`);
    const bytes = Buffer.from(data);
    assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
    return bytes;
  };

  return { wc, errors, run, frame, action, click, load, key, items, base, png };
};
