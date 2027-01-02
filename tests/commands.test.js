import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commands, formatKeys, shortcutAction } from '../src/renderer/ui/commands.js';
import { matchesWords, queryWords } from '../src/renderer/ui/search.js';
import { mapTools, pens, toolbar } from '../src/renderer/ui/tools.js';
import { shortcuts } from '../src/renderer/help/shortcuts.js';

test('导入菜单和各类文件可从命令查找直接访问，打开项目保留原快捷键', () => {
  assert.equal(commands.importButton?.[0], '打开导入菜单');
  for (const [id, query] of Object.entries({
    openPlan: '导入 mobuild',
    importTerrain: '导入 ZIP CSV',
    importPetit: '导入 谷地工坊',
    importPart: '导入 mopart',
    importAgent: '导入 AI',
    importWater: '导入 水体实测',
    dbImport: '导入 物品库',
    importTheme: '导入 主题',
  }))
    assert.ok(matchesWords(commands[id]?.join(' ') ?? '', queryWords(query)), id);
  assert.equal(shortcutAction({ metaKey: true, key: 'o' }), 'openPlan');
});

test('命令与快捷键识别系统修饰键，画布和文字字段保留上下文撤销', () => {
  assert.equal(formatKeys('另存为 (⇧⌘S) · ⌥ + 拖动', false), '另存为 (Ctrl+Shift+S) · Alt + 拖动');
  assert.equal(formatKeys('⌘,', false), 'Ctrl+,');
  assert.equal(formatKeys('⌘ + 单击', false), 'Ctrl + 单击');
  assert.equal(formatKeys('⇧⌘N', true), '⇧⌘N');
  for (const mod of [{ ctrlKey: true }, { metaKey: true }]) {
    assert.equal(shortcutAction({ ...mod, key: 'k' }), 'openCommands');
    assert.equal(shortcutAction({ ...mod, key: ',' }), 'appearance');
    assert.equal(shortcutAction({ ...mod, key: 'N', shiftKey: true }), 'newLayer');
    assert.equal(shortcutAction({ ...mod, key: '0' }), 'fit');
    assert.equal(shortcutAction({ ...mod, key: 'z' }), undefined);
  }
  assert.equal(shortcutAction({ key: '?' }), 'shortcuts');
  assert.equal(shortcutAction({ key: '5' }), 'projection3');
  assert.equal(shortcutAction({ key: 'F1' }), 'help');
});

test('命令和帮助可按全角字符、跨平台按键或任意顺序的词组检索', () => {
  const matches = (source, query) => matchesWords(source, queryWords(query));
  assert.ok(matches('导出 PNG ⌘E', 'ｐＮＧ　导出'));
  assert.ok(matches('保存项目 ⌘S', 'Cmd+S'));
  assert.ok(matches('新建图层 ⇧⌘N', 'Ctrl+Shift+N'));
  assert.ok(matches('查找命令 Ctrl+K', '⌘k'));
  assert.ok(matches('按住 ⌥ 拖动', '拖动 Option'));
  assert.ok(!matches('帮助 快捷键', '快捷键 物品'));
  assert.ok(matches('调整笔宽 [ ]', '['));
});

test('共用绘图工具用同一个按键在两种视图落下同一笔形', () => {
  assert.equal(new Set(mapTools.map((t) => t.key)).size, mapTools.length);
  assert.deepEqual(new Set(toolbar), new Set(mapTools));
  assert.equal(toolbar.map((tool) => tool.key).join(''), 'BRLCEITMH');
  assert.deepEqual(
    pens.map((t) => t.key),
    ['B', 'L', 'R', 'E', 'C'],
  );
  for (const [i, tool] of pens.entries()) assert.equal(tool.pen, i);
  assert.equal(mapTools.find((t) => t.key === 'I').pen, undefined);
  const reference = shortcuts.flatMap(([, , rows]) => rows);
  for (const { label, key } of mapTools)
    assert.ok(
      reference.some(([name, shortcut]) => name.startsWith(label) && shortcut === key),
      label,
    );
});
