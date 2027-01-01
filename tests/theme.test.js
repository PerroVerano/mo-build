import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readTheme, resolveScheme, resolveAccent, accents } from '../src/renderer/theme/model.js';
import { installTheme } from '../src/renderer/theme/index.js';
import { setPreference } from '../src/renderer/ui/preferences.js';

const sample = {
  format: 'mobuild.theme/1',
  appearance: 'system',
  tone: 'sand',
  density: 'compact',
  accent: '#DB6932',
};

test('主题读写保留用户选色，跟随系统只影响界面', () => {
  const theme = readTheme(JSON.stringify(sample));
  assert.deepEqual(theme, { ...sample, accent: '#db6932' });
  assert.equal(resolveScheme(theme, false), 'light');
  assert.equal(resolveScheme(theme, true), 'dark');
  assert.equal(resolveScheme({ ...theme, appearance: 'dark' }, false), 'dark');
  assert.equal(resolveScheme({ ...theme, appearance: 'light' }, true), 'light');
  assert.deepEqual(readTheme(JSON.stringify(theme)), theme);
});

test('工作台启动即应用主题，跟随系统时响应明暗变化，损坏或禁用存储时可启动', () => {
  function boot(value) {
    const media = new EventTarget();
    media.matches = false;
    const dataset = {};
    const colors = new Map();
    const view = {
      document: {
        documentElement: {
          dataset,
          style: { setProperty: (key, color) => colors.set(key, color) },
        },
      },
      matchMedia: () => media,
      get localStorage() {
        if (value === undefined) throw Error('已禁用存储');
        return { getItem: () => value };
      },
    };
    installTheme(view);
    return { media, dataset, view, colors };
  }
  const { media, dataset, colors } = boot(JSON.stringify(sample));
  assert.deepEqual(dataset, { scheme: 'light', tone: 'sand', density: 'compact' });
  const light = colors.get('--accent');
  media.matches = true;
  media.dispatchEvent(new Event('change'));
  assert.equal(dataset.scheme, 'dark');
  assert.notEqual(colors.get('--accent'), light);
  for (const value of ['{', '{"appearance":"light"}', undefined]) {
    const fallback = boot(value);
    assert.deepEqual(fallback.dataset, { scheme: 'dark', tone: 'slate', density: 'standard' });
    assert.equal(fallback.colors.get('--accent'), '#67d9bc');
    if (value === undefined) assert.equal(setPreference(fallback.view, 'test', 'dark'), false);
  }
});

test('主题只接受规定的五项，拒绝代码、路径、未知字段和缺项', () => {
  for (const entry of [
    { format: 'mobuild.project/2' },
    { appearance: false },
    { tone: 'url(file:///test)' },
    { density: 'tiny' },
    { accent: '#fff' },
    { accent: '#ACCDEF00' },
    { accent: null },
    { accent: '#123456;display:none' },
    { accent: ['#aaaaaa'] },
    { css: '*{display:none}' },
    { ['__proto__']: { tone: 'sand' } },
    { constructor: 'malformed' },
  ])
    assert.throws(() => readTheme(JSON.stringify({ ...sample, ...entry })));
  for (const key of Object.keys(sample))
    assert.throws(() => readTheme(JSON.stringify({ ...sample, [key]: undefined })));
  for (const value of [null, 'null', 'true', '[]', '{']) assert.throws(() => readTheme(value));
  assert.throws(() => readTheme(' '.repeat(8193)), /8 KB/);
  assert.throws(() => readTheme('岛'.repeat(3000)), /8 KB/);
});

test('示例主题可直接导入，保留可见的明暗和密度选择', () => {
  const theme = readTheme(
    readFileSync(new URL('../examples/暖沙主题.json', import.meta.url), 'utf8'),
  );
  assert.deepEqual(theme, { ...sample, accent: '#db6932' });
});

function luminance(rgb) {
  const linear = rgb.map((c) => (c < 11 ? c / 3294.6 : ((c + 14.025) / 269.025) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

test('深浅面板下，预设色和极端选色在选中背景上仍有 4.5:1 的文字对比度', () => {
  const colors = [
    ...accents.map(([, color]) => color),
    '#000000',
    '#ffffff',
    '#909090',
    '#0000ff',
    '#ff0000',
    '#00ff00',
  ];
  for (const scheme of ['dark', 'light']) {
    const backgrounds =
      scheme === 'dark'
        ? [
            [36, 42, 53],
            [41, 41, 44],
            [48, 43, 39],
          ]
        : [
            [249, 251, 254],
            [250, 250, 251],
            [252, 250, 246],
          ];
    for (const color of colors) {
      const rgb = resolveAccent(color, scheme)
        .slice(1)
        .match(/../g)
        .map((v) => parseInt(v, 16));
      for (const bg of backgrounds) {
        const surface = bg.map((v, i) => Math.round(0.83 * v + 0.17 * rgb[i]));
        const ratio = (luminance(rgb) + 0.05) / (luminance(surface) + 0.05);
        assert.ok((scheme === 'dark' ? ratio : 1 / ratio) >= 4.5, scheme + ' ' + color);
      }
    }
  }
});
