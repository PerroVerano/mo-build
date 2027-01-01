// Nothing from a text label is interpolated into these drawings. A surface
// lives in its own coordinate system and is never scaled into a floor mask.
function picture(body, label) {
  return '<svg viewBox="0 0 360 174" role="img" aria-label="' + label + '">' + body + '</svg>';
}

export function footprintDiagram(w, d, turn) {
  const unit = Math.min(70, 268 / w, 120 / d);
  const width = w * unit,
    depth = d * unit;
  const x = 185 - width / 2,
    z = 96 - depth / 2;
  const line = (path, kind) => '<path class="' + kind + '" d="' + path + '"/>';
  let body = '';
  const paths = ['', ''];
  for (let u = -2 * Math.floor(x / unit); x + (u * unit) / 2 < 360; u++)
    paths[Math.abs(u % 2)] += 'M' + (x + (u * unit) / 2) + ' 0v174';
  for (let v = -2 * Math.floor(z / unit); z + (v * unit) / 2 < 174; v++)
    paths[Math.abs(v % 2)] += 'M0 ' + (z + (v * unit) / 2) + 'h360';
  body += line(paths[0], 'major') + line(paths[1], 'minor');
  body +=
    '<rect class="occupied" x="' +
    x +
    '" y="' +
    z +
    '" width="' +
    width +
    '" height="' +
    depth +
    '"/>';
  body += '<g transform="translate(' + x + ' ' + z + ')">';
  body += line(
    'M0 -5v-7M0 -9h' +
      width +
      'M' +
      width +
      ' -5v-7M-5 0h-7M-9 0v' +
      depth +
      'M-5 ' +
      depth +
      'h-7',
    'ruler',
  );
  body += '<text x="' + width / 2 + '" y="-16">' + w + '</text>';
  body += '<text x="-17" y="' + (depth / 2 + 4) + '" text-anchor="end">' + d + '</text></g>';
  const offset = (turn % 2 ? width : depth) / 2;
  body +=
    '<g transform="translate(185 96) rotate(' +
    90 * turn +
    ')"><path class="front" d="M-5 ' +
    (offset - 10) +
    'h10l-5 6Z"/></g>';
  return picture(body, '宽 ' + w + ' 深 ' + d + '，旋转 ' + 90 * turn + ' 度');
}

export function surfaceDiagram({ width, height, excluded }) {
  const unit = Math.min(30, 300 / width, 158 / height);
  const blocked = new Set(excluded.map(([x, y]) => x + y * width));
  let body = '';
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const off = blocked.has(x + y * width);
      const a = 180 + (x - width / 2) * unit;
      const b = 87 + (height / 2 - 1 - y) * unit;
      body +=
        '<rect class="' +
        (off ? 'excluded' : 'surface') +
        '" x="' +
        (a + 1) +
        '" y="' +
        (b + 1) +
        '" width="' +
        (unit - 2) +
        '" height="' +
        (unit - 2) +
        '" rx="1.5"/>';
      if (off)
        body +=
          '<path class="strike" d="M' +
          (a + 3) +
          ' ' +
          (b + unit - 3) +
          'l' +
          (unit - 6) +
          ' ' +
          (6 - unit) +
          '"/>';
    }
  return picture(
    body,
    '附属平面 ' + width + ' × ' + height + ' 小格，排除 ' + excluded.length + ' 格',
  );
}
