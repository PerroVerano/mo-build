import { icon } from './icons.js';

// Isometric material keys. The top face uses the same palette as the plan.
const face = 'M3 24 32 10 61 24 32 38Z';
function block(x, y, color, roof) {
  return `<g transform="translate(${x} ${y})"><path fill="${color}" d="M-10 -1 0-6 10-1V10L0 15-10 10Z"/><path fill="#0003" d="M0 4 10-1V10L0 15Z"/><path fill="${roof}" d="M-12 0-3-10 8-5 12 0 0 6Z"/><path fill="#0003" d="M0 6 8-5 12 0Z"/><path fill="#4a4e65" d="M-7 4l3 1.5v5l-3-1.5zM3 6l3-1.5V9l-3 1.5z"/></g>`;
}
function tree(x, y, k, light, dark) {
  return `<g transform="translate(${x} ${y}) scale(${k})"><ellipse cy="0" rx="8" ry="3" fill="#0a412950"/><path d="M0 0V-7" stroke="#764d32" stroke-width="3"/><path fill="${dark}" d="M0-25 9-9 5-10 10-5Q0 1-10-5L-5-10-9-9Z"/><path fill="${light}" d="M0-25V-3L-10-5-5-10-9-9Z"/></g>`;
}
function surface(i) {
  switch (i) {
    case 0:
      return '<path d="M18 17 46 31M18 31 46 17M32 10 61 24 32 38 3 24Z" fill="none" stroke="#9ba6ae" stroke-dasharray="3 2" stroke-width="1.5"/>';
    case 1:
      return '<path stroke="#926849" stroke-width="1.25" fill="none" d="M10 20.5 39 34.5M17.5 17 46.5 31M25 13.5 54 27.5M10 27.5 17 24M25 20.5 32 17M40 13.5 33 17M25 34.5 32 31M39 27.5 46 24M47 24 54 20.5M10 20.5 24.5 27.5M17.5 31 25 27.5M32 24 39 20.5M39 20.5 46 17"/>';
    case 2:
      return '<path stroke="#bea281" stroke-width="1" fill="none" d="M17.5 17 46.5 31M17.5 31 46.5 17M32 10V17M32 31V38M3 24H17.5M46.5 24H61"/><path fill="#b79470" d="M32 17 46.5 24 32 31 17.5 24Z"/><path fill="#fbefcb" d="m32 20 8 4-8 4-8-4z"/>';
    case 3:
      return '<path d="M12 24q3 3 7 0t7 0m-4-5q3 3 7 0t7 0m2 6q4 3 7 0t7 0M24 30q4 3 7 0t7 0" fill="none" stroke="#dcfffd" stroke-width="1.8" stroke-linecap="round"/>';
    case 4:
      return [
        [19, 25],
        [31, 20],
        [38, 29],
        [47, 23],
        [27, 31],
      ]
        .map(([x, y]) => `<path d="M${x} ${y}l-4-6 4 3 2-6 1 6 4-2-4 5" fill="#548f4a"/>`)
        .join('');
    case 5:
      return [
        [17, 24],
        [29, 18],
        [33, 30],
        [47, 24],
        [30, 25],
      ]
        .map(
          ([x, y], n) =>
            `<g transform="translate(${x} ${y})"><path d="M0 2V-5M0 2l-5-3M0 0l5-3" stroke="#4d994a" stroke-width="2"/><path d="M-5-7q0-4 3-2 2-6 5 0 5-2 2 4-4 4-10-2" fill="${n % 2 ? '#fff6dc' : '#dc4277'}"/><circle cy="-7" r="1.6" fill="#ffdc61"/></g>`,
        )
        .join('');
    case 6:
      return [0, 1, 2, 3]
        .map(
          (n) =>
            `<g transform="translate(${11 + n * 7} ${26 + n * 3.4})"><path d="m0 0 24-12" stroke="#774729" stroke-width="3"/><path d="M4-2l-3-4 4 1 1-4 1 5M13-7l-3-5 4 2 1-5 1 6M21-11l-3-5 4 2 1-5 1 6" fill="#b9dc69"/></g>`,
        )
        .join('');
    case 7:
      return (
        tree(32, 20, 0.78, '#84c677', '#378063') +
        tree(45, 26, 0.77, '#81ca80', '#256752') +
        tree(20, 26, 0.88, '#95d485', '#347754') +
        tree(32, 33, 1, '#58b280', '#21624f')
      );
    case 8:
      return (
        block(24, 11, '#ffe6c4', '#ab5340') +
        block(41, 14, '#f8d4a3', '#c45b36') +
        block(29, 19, '#ffeed0', '#e4744b')
      );
    case 9:
      return '<path fill="#665294" d="m17 14 16-8 15 7v15l-16 8-15-8z"/><path fill="#d9d0ef" d="m17 14 15 7v15l-15-8z"/><path fill="#b4a1dc" d="m16 14 16-8 17 7-17 9z"/><path fill="#f3ecff" d="m20 13 12-6 13 6-13 6z"/><path d="m32 9 1 1 3-1 4 2-3 2 3 1-4 2-4-2-4 2-3-2 3-1-3-2 4-1 2 1z" fill="#9078c0"/><path stroke="#8067ac" stroke-width="3" d="M21 20v7m4-5v7m4-5v7"/><path stroke="#e5deff" stroke-width="2" d="M36 23v4m4-6v4m4-6v4"/>';
    case 10:
      return '<path fill="#68c7df" d="M15 18 26 13 50 29 39 35Z"/><path fill="#844e28" d="M11 23 41 9 54 19 54 24 24 37 11 28Z"/><path fill="#ffd081" d="M11 23 41 9 54 19 24 33Z"/><path stroke="#aa6a36" d="M16 21l13 10m-7-13 13 10m-7-13 13 10m-7-13 13 10"/><path stroke="#8f532f" stroke-width="2.5" d="M12 23v-7m0 2L41 5m0-3v7M24 34v-8m0 2 29-14m0-3v8"/>';
    default:
      return '';
  }
}

export function materialKey(index, name, color, heights) {
  const y = heights ? 10 - index : 0;
  const h = 8 + y * -0.5;
  return `<svg class="tile" viewBox="0 0 64 48" aria-hidden="true"><g transform="translate(0 ${heights ? y - 6 : 0})">
 <path fill="${color}" d="M3 24H61v${h}l-29 14-29-14Z"/>
 <path fill="#11192866" d="M3 24l29 14 29-14v${h}l-29 14-29-14Z"/>
 <path fill="#ffffff30" d="M3 24l29 14v${h}L3 ${24 + h}Z"/>
 <path fill="${color}" d="${face}"/>
 ${heights ? '' : surface(index)}
 <path fill="none" stroke="#fff5" stroke-width="1" d="M3 24 32 38 61 24"/>
 </g></svg><span>${heights ? name + ' 层' : name}</span>`;
}

export function sampleButton(document, handler) {
  const button = document.createElement('button');
  button.innerHTML = icon('dropper') + '<span>取样</span>';
  button.className = 'pick-material';
  button.title = '吸取地块材质 (I)';
  button.onclick = handler;
  return button;
}

export function modeIcon(n) {
  const hill =
    '<path fill="#966345" d="m10 24 19-10 20 10v8L30 42 10 32Z"/><path fill="#39532a55" d="M30 34l19-10v8L30 42Z"/><path fill="#85bd5b" d="M10 24 29 14 49 24 30 34Z"/><path fill="#d2eb77" d="M18 17 34 9 51 17 35 26Z"/><path fill="#67a34b" d="m18 17 17 9 16-9v6l-16 9-17-9Z"/><path fill="#497943" d="m35 26 16-9v6l-16 9Z"/>';
  const parts = [
    block(26, 19, '#ffe3b4', '#d57547') +
      tree(44, 30, 0.87, '#97ce61', '#367a53') +
      '<path stroke="#f9d25e" stroke-width="3" d="m14 30 18 9m-18-13v9m9-4v8m9-4v8"/>',
    '<path fill="#cb9165" d="m9 29 24-12 21 10-24 12Z"/><path fill="none" stroke="#87503d" stroke-width="1.1" d="m17 25 21 10m-13-14 21 10m-23-4 8-4m0 8 8-4m1 8 7-4"/><path stroke="#f6c37f" stroke-width="4" stroke-linecap="round" d="M34 22 50 6"/><path fill="#daedf5" d="m23 15 15 7-6 7-16-8Z"/><path fill="#97a8b5" d="m16 21 16 8v5l-16-8Z"/>',
    hill + tree(17, 26, 0.7, '#b9df75', '#418755'),
    '<path fill="#4bb8e3" d="m14 23 9-2 4 3 5-4 11 3 6 5-4 7-11 5-12-4-8-7Z"/><path d="m22 29 6 3 4-2m2 5 7-4" stroke="#cbfcff" stroke-width="2" fill="none"/>' +
      tree(41, 22, 0.74, '#adcf57', '#348857') +
      tree(49, 27, 0.9, '#81bd4e', '#276f4c'),
  ];
  return (
    '<svg class="mode-icon" viewBox="0 0 64 54" aria-hidden="true"><path fill="#98613d" d="M3 27 32 13 61 27v8L32 50 3 35Z"/><path fill="#79503a" d="M32 42 61 27v8L32 50Z"/><path fill="#569358" d="M3 25 32 11 61 25v6L32 46 3 31Z"/><path fill="#b7d86e" d="M3 25 32 11 61 25 32 40Z"/>' +
    parts[n] +
    '</svg>'
  );
}

export function roadIcon(n, name, color) {
  const detail = [
    '',
    '<path d="m17 22 5-2m7 6 5-2m4 5 3-1m-14 4 3-1" stroke="#bc8253" stroke-width="2"/>',
    surface(2),
    surface(1) +
      '<path d="m11 24 21-10 21 10-21 10Z" stroke="#a0c955" stroke-width="2" fill="none"/><path d="M10 24h4m36 0h4M30 13h4m-4 21h4" stroke="#ffdf96" stroke-width="3"/>',
    surface(1),
    '<path d="M17 17 46 31M17 31 46 17M24 13 39 20M25 27 39 34" stroke="#687483" fill="none"/>',
    '<path d="m20 26 7-4m8 6 5-3m-5-6 3-2" stroke="#865436" stroke-width="2"/>',
    '<path stroke="#98623e" fill="none" d="M11 20 40 34M18 17 47 31M25 13 54 27M11 28 32 17M25 34 46 23"/>',
    surface(2),
    '<path stroke="#fff7e7" stroke-width="1.5" fill="none" d="M16 18 26 23 23 34M32 11l3 7 13 1-2 9-9 7-3-7-8-5 9-5m-1 10 12 0"/>',
  ][n];
  return materialKey(-1, name, color, false).replace('</g>', detail + '</g>');
}

export function printIcon(i, name) {
  const shapes = [
    '',
    '<path d="M22 17C10 8 27 1 32 13 37 1 54 8 42 17 58 14 58 31 43 28 51 41 37 48 32 34 26 48 12 41 21 28 6 31 6 14 22 17" fill="#ff9cac"/><circle cx="32" cy="23" r="6" fill="#ffe8a0"/>',
    '<path d="M32 22Q12 23 16 12T32 22Q29 3 41 7T32 22Q53 19 49 32T32 22Q37 42 24 39T32 22" fill="#8cd678"/><path d="M32 22q0 12 10 18" fill="none" stroke="#77bd53" stroke-width="2"/>',
    '<path d="m32 4 6 13 14 2-10 10 3 14-13-7-13 7 3-14-10-10 14-2Z" fill="#ffdb7e"/>',
    '<g fill="#efb586"><ellipse cx="32" cy="31" rx="12" ry="9"/><circle cx="17" cy="20" r="5"/><circle cx="27" cy="11" r="5"/><circle cx="39" cy="11" r="5"/><circle cx="48" cy="21" r="5"/></g>',
    '<g fill="#bac6d0"><ellipse cx="25" cy="15" rx="11" ry="7"/><ellipse cx="39" cy="29" rx="13" ry="8"/><circle cx="18" cy="34" r="5"/></g>',
    '<path fill="#dc935c" d="M16 38Q5 12 52 7 52 41 16 38"/><path d="M10 43 41 16" stroke="#f5d797" stroke-width="3"/>',
    '<path d="m32 4 6 13 14 2-10 10 3 14-13-7-13 7 3-14-10-10 14-2Z" fill="#ff82aa" stroke="#ffe1e7" stroke-width="2"/>',
  ];
  return (
    '<svg class="tile" viewBox="0 0 64 48" aria-hidden="true">' +
    shapes[i] +
    '</svg><span>' +
    name +
    '</span>'
  );
}

// Zoom in on the same exposed corner for all three states. The highlighted
// arc is tangent to the two adjoining tile edges, as on the canvas.
function trimExample(mountain) {
  const color = mountain ? '#bde783' : '#e4b68b';
  const edges = ['V50H27', 'A23 23 0 0 1 27 50', 'L27 50'];
  const arrow =
    '<path d="M0 0H12m-5-5 5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>';
  const tiles = ['直角', '圆弧', '斜边'].map((label, i) => {
    const edge = 'M50 27' + edges[i];
    const face = 'M4 4H50V27' + edges[i] + 'H4Z';
    return `<g transform="translate(${i * 80} 0)">
      <g transform="matrix(1 0 -.18 .74 10 12)">
        <path fill="#976241" d="M0 56H56V0l1 6v56H1Z"/>
        <rect width="56" height="56" rx="1.5" fill="#7db674"/>
        <path d="M0 27H56M27 0V56" fill="none" stroke="#41684a" opacity=".5"/>
        <g transform="translate(0 ${mountain ? -12 : -2})">
          <path d="${face}" fill="#ad7651" transform="translate(0 ${mountain ? 12 : 2})"/>
          <path d="${face}" fill="${color}" stroke="#435445" stroke-width=".6"/>
          <path d="M4 27H50M27 4V50" stroke="#574328" opacity=".36"/>
          <path d="${edge}" fill="none" stroke="#fff9b8" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>
        </g>
      </g>
      <text x="33" y="75" text-anchor="middle" fill="currentColor" font-size="12">${label}</text>
    </g>`;
  });
  return `<svg viewBox="0 0 226 81" aria-hidden="true">${tiles.join('')}<g transform="translate(67 33)">${arrow}</g><g transform="translate(147 33)">${arrow}</g></svg>`;
}

// Compare the operation on the same four-by-four patch before and after the stroke.
export function operationExample(mode, action) {
  const mountain = mode === 'mountain',
    river = mode === 'river',
    trim = action === 'trim';
  if (trim && !river) return trimExample(mountain);
  const color = mountain ? '#c8e985' : river ? '#57c2e7' : '#deb088';
  function tile(x, y, top, depth, cut, focus) {
    const edge = cut ? 'M-11 0H11' : 'M-11 0 0 5 11 0';
    const shape = cut ? 'M-11 0 0-5 11 0Z' : 'M-11 0 0-5 11 0 0 5Z';
    const fascia = edge + 'v' + depth + (cut ? 'h-22' : 'l-11 5-11-5') + 'Z';
    return (
      '<g transform="translate(' +
      x +
      ' ' +
      y +
      ')">' +
      '<path fill="' +
      (cut ? '#976241' : '#ba8459') +
      '" d="' +
      fascia +
      '"/>' +
      (cut ? '' : '<path fill="#171e4052" d="M0 5 11 0v' + depth + 'l-11 5Z"/>') +
      '<path fill="' +
      top +
      '" stroke="#223f4c30" stroke-width=".7" d="' +
      shape +
      '"/>' +
      (river && top === color && !cut
        ? '<path d="m-5 0 4 1.8 5-2.3" stroke="#c0f6ff" stroke-linecap="round" stroke-width=".9" fill="none"/>'
        : '') +
      (focus
        ? '<path d="' +
          (cut ? 'M-11 0H11' : shape) +
          '" fill="none" stroke="#fff9b8" stroke-width="1.8"/>'
        : '') +
      '</g>'
    );
  }
  function patch(after) {
    const build = trim || after !== (action === 'clear');
    let ground = '',
      raised = '';
    for (let z = 0; z < 4; z++)
      for (let x = 0; x < 4; x++) {
        const u = (x - z) * 11,
          v = (x + z) * 5;
        const interior = x >= 1 && x <= 2 && ((river && !trim) || (z >= 1 && z <= 2));
        const focus = trim && x === 2 && z === 2;
        const on = interior && build;
        const base = (x + z) % 2 ? '#8bbe75' : '#92c77a';
        ground += tile(u, v - 13, base, 6, false, false);
        if (on)
          raised += tile(
            u,
            v - 13 - (mountain ? 14 : 1),
            color,
            mountain ? 14 : 1,
            after && focus,
            focus,
          );
      }
    return (
      '<g transform="translate(' +
      (after ? 173 : 53) +
      ' 32)"><ellipse cy="12" rx="41" ry="15" fill="var(--material-shadow)"/>' +
      ground +
      raised +
      '</g>'
    );
  }
  return (
    '<svg aria-hidden="true" viewBox="0 0 226 74">' +
    patch(false) +
    patch(true) +
    '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M105 36h16m-6-6 6 6-6 6"/></svg>'
  );
}
