// A portable theme contains choices, never CSS, HTML, paths or project data.
export const themeKey = 'mobuild.theme';
export const themeLimit = 8192;
export const defaultTheme = Object.freeze({
  format: 'mobuild.theme/1',
  appearance: 'dark',
  tone: 'slate',
  accent: '#67d9bc',
  density: 'standard',
});

export const accents = [
  ['海松', defaultTheme.accent],
  ['湖蓝', '#66b5ff'],
  ['藤紫', '#ab94f2'],
  ['蔷薇', '#ee87aa'],
  ['珊瑚', '#f28b6c'],
  ['琥珀', '#efb34f'],
  ['青柠', '#9dce61'],
];

export const validHex = (value) => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);

export function readTheme(text) {
  if (typeof text !== 'string') throw Error('请提供 JSON 主题文件。');
  if (text.length > themeLimit || new TextEncoder().encode(text).byteLength > themeLimit)
    throw Error('主题文件不能超过 8 KB。');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error('无法读取主题。请选择有效的 JSON 文件。');
  }
  if (data?.format !== defaultTheme.format) throw Error('请选择从 MoBuild 导出的主题文件。');
  if (Object.keys(data).some((key) => !Object.hasOwn(defaultTheme, key)))
    throw Error('主题包含不支持的设置。');
  const { appearance, tone, accent, density } = data;
  if (
    !['light', 'dark', 'system'].includes(appearance) ||
    !['slate', 'graphite', 'sand'].includes(tone) ||
    !['standard', 'compact'].includes(density) ||
    !validHex(accent)
  )
    throw Error('请检查主题的明暗、底色、强调色和间距。');
  return { format: data.format, appearance, tone, accent: accent.toLowerCase(), density };
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((n) => {
    const channel = n / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

// Keep the original swatch in the file. Move only the UI sample towards
// white/black until it is legible even on the strongest selected surface.
export function resolveAccent(color, scheme) {
  const dark = scheme === 'dark';
  const rgb = color
    .slice(1)
    .match(/../g)
    .map((pair) => parseInt(pair, 16));
  for (let step = 0; step <= 100; step++) {
    const sample = rgb.map((n) => Math.round(n + (((dark ? 255 : 0) - n) * step) / 100));
    const y = luminance(sample);
    if (dark ? y >= 0.52 : y <= 0.105)
      return '#' + sample.map((n) => n.toString(16).padStart(2, '0')).join('');
  }
}

export function resolveScheme(theme, prefersDark) {
  return theme.appearance === 'system' ? (prefersDark ? 'dark' : 'light') : theme.appearance;
}
