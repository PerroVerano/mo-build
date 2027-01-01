import { surfaceRect } from '../core/habitats/surface.js';
import { FLOOR_OFFSET, supportedHeight } from '../core/grid.js';
import { definitions, dimensions } from '../core/construction.js';

// Original low-poly planning symbols. The same faces drive the catalogue, the plan
// and the WebGL mesh. Local coordinates are X, Z and height above the footprint.
const models = new Map();
// A category determines the schematic symbol only. Dimensions and collision
// always come from the selected entity, never from the symbol's defaults.
function symbolFor(spec) {
  if (spec.surfaces && spec.name.includes('圆桌')) return 'roundTable';
  if (spec.symbol) return spec.symbol;
  if (!spec.entityId) return spec.id;
  const { name, type, group, w } = spec;
  if (type === 35) return name.includes('商店') ? 'shop' : 'house';
  if (spec.clientSize) return 'bridge';
  if (/围栏|护栏|栅栏/.test(name)) return 'fence';
  if (/拱门|装饰门/.test(name)) return 'arch';
  if (/秋千/.test(name)) return 'swing';
  if (/小摊|摊位/.test(name)) return 'shop';
  if (/茶壶|茶具/.test(name)) return 'tea';
  if (/蜡烛|烛台/.test(name)) return 'candle';
  if (name.includes('电脑')) return 'computer';
  if (name.includes('灯')) return 'lamp';
  switch (group.split(' · ')[1]) {
    case '座椅':
      return w > 1 ? 'bench' : 'chair';
    case '桌子':
    case '制作台':
      return 'table';
    case '床':
      return 'bed';
    case '照明':
      return 'lamp';
    case '水景':
      return 'fountain';
    case '建筑':
      return 'gazebo';
    case '架子':
    case '柜子':
    case '储物箱':
      return 'cabinet';
    case '隔断':
    case '建筑组件':
    case '挂饰':
    case '墙面':
    case '窗户':
      return 'panel';
    case '地板':
    case '地毯':
      return 'rug';
    case '盆栽':
    case '悬挂植物':
      return 'pot';
    case '景观植物':
      return name.includes('树') ? 'tree' : 'bush';
    case '石景':
      return 'stone';
    default:
      return 'custom';
  }
}

function shade(col, k) {
  return (
    '#' +
    col
      .slice(1)
      .match(/../g)
      .map((c) =>
        Math.min(255, Math.round(parseInt(c, 16) * k))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
function model(id) {
  if (models.has(id)) return models.get(id);
  const faces = [];
  const face = (points, color, light = 1) => faces.push({ points, color: shade(color, light) });
  function box(x, z, y, w, d, h, c) {
    const a = x - w / 2,
      b = x + w / 2,
      l = z - d / 2,
      u = z + d / 2,
      t = y + h;
    const top = [
      [a, l, t],
      [b, l, t],
      [b, u, t],
      [a, u, t],
    ];
    for (let i = 0; i < 4; i++) {
      const p = top[i],
        q = top[(i + 1) % 4];
      face([p, q, [q[0], q[1], y], [p[0], p[1], y]], c, [0.86, 0.7, 0.78, 0.95][i]);
    }
    face(top, c);
  }
  function crown(x, z, y, w, d, h, c, n = 8) {
    const offset = n === 4 ? Math.PI / 4 : 0;
    const ring = Array.from({ length: n }, (_, i) => [
      x + (w / 2) * Math.cos(offset + (i * 2 * Math.PI) / n),
      z + (d / 2) * Math.sin(offset + (i * 2 * Math.PI) / n),
      y,
    ]);
    for (let i = 0; i < n; i++)
      face(
        [ring[i], ring[(i + 1) % n], [x, z, y + h]],
        c,
        0.88 - 0.13 * Math.cos(((i + 0.5) * 2 * Math.PI) / n),
      );
  }
  const wood = '#cd8850',
    birch = '#ffcf83',
    iron = '#415568',
    green = '#70b45e',
    pine = '#308774',
    cream = '#ffedcc',
    red = '#e16a54',
    sky = '#6abbd6',
    stone = '#c4c1ad';
  function posts(y, h, col) {
    for (const a of [-0.37, 0.37]) for (const b of [-0.34, 0.34]) box(a, b, y, 0.09, 0.11, h, col);
  }
  switch (id) {
    case 'cabinet':
      box(0, 0, 0, 0.9, 0.84, 1.14, wood);
      for (const y of [0.1, 0.45, 0.8]) {
        box(0, -0.43, y, 0.81, 0.06, 0.3, birch);
        box(0, -0.47, y + 0.12, 0.24, 0.05, 0.045, iron);
      }
      box(0, 0, 1.14, 0.97, 0.95, 0.09, cream);
      break;
    case 'panel':
      box(0, 0, 0.11, 0.91, 0.23, 1.44, cream);
      for (const x of [-0.45, 0.45]) {
        box(x, 0, 0, 0.1, 0.7, 0.14, wood);
        box(x, 0, 0, 0.07, 0.29, 1.63, wood);
      }
      box(0, 0, 1.5, 0.98, 0.28, 0.1, birch);
      break;
    case 'rug':
      box(0, 0, 0, 0.98, 0.98, 0.04, red);
      box(0, 0, 0.04, 0.87, 0.87, 0.02, cream);
      box(0, 0, 0.06, 0.79, 0.79, 0.015, sky);
      break;
    case 'bridge':
      for (let i = -3; i <= 3; i++) box(0, i * 0.14, 0, 0.96, 0.13, 0.24 - 0.015 * i * i, birch);
      for (const x of [-0.42, 0.42]) {
        for (const z of [-0.42, 0, 0.42]) box(x, z, 0, 0.09, 0.05, 0.68, wood);
        box(x, 0, 0.63, 0.08, 0.97, 0.09, red);
      }
      break;
    case 'swing':
      for (const x of [-0.41, 0.41]) box(x, 0, 0, 0.07, 0.22, 1.42, wood);
      box(0, 0, 1.42, 0.99, 0.26, 0.11, birch);
      box(0, 0, 1.51, 0.97, 0.74, 0.09, sky);
      for (const x of [-0.27, 0.27]) box(x, 0, 0.35, 0.024, 0.057, 1.08, iron);
      box(0, 0, 0.29, 0.64, 0.52, 0.12, cream);
      box(0, 0.22, 0.38, 0.64, 0.095, 0.34, sky);
      break;
    case 'roundTable': {
      box(0, 0, 0, 0.46, 0.46, 0.08, iron);
      box(0, 0, 0.08, 0.15, 0.15, 0.6, wood);
      const rim = (i, h) => [
        0.5 * Math.cos((i * Math.PI) / 10),
        0.5 * Math.sin((i * Math.PI) / 10),
        h,
      ];
      for (let i = 0; i < 20; i++) {
        const a = rim(i, 0.79),
          b = rim(i + 1, 0.79);
        face(
          [a, b, rim(i + 1, 0.68), rim(i, 0.68)],
          wood,
          0.9 - 0.15 * Math.cos((i * Math.PI) / 10),
        );
        face([a, b, [0, 0, 0.79]], birch);
      }
      break;
    }
    case 'bench':
    case 'chair':
    case 'table': {
      const table = id === 'table',
        chair = id === 'chair',
        h = table ? 0.68 : 0.39;
      posts(0, h, iron);
      box(0, 0, h, 0.96, 0.87, 0.11, table ? birch : wood);
      if (!table) {
        for (const a of [-0.37, 0.37]) box(a, 0.35, h, 0.08, 0.12, 0.6, iron);
        for (const y of [0.63, 0.86]) box(0, 0.35, y, 0.96, 0.1, 0.17, chair ? sky : birch);
      }
      break;
    }
    case 'bed':
      box(0, 0, 0, 0.9, 0.98, 0.38, wood);
      box(0, 0, 0.38, 0.92, 0.92, 0.21, cream);
      box(0, -0.13, 0.59, 0.94, 0.67, 0.12, sky);
      box(0, 0.33, 0.6, 0.74, 0.19, 0.16, '#fffdf5');
      box(0, 0.46, 0.28, 0.98, 0.07, 0.59, wood);
      break;
    case 'lamp':
      box(0, 0, 0, 0.42, 0.42, 0.15, iron);
      box(0, 0, 0.12, 0.13, 0.13, 1.32, iron);
      box(0, 0, 1.4, 0.53, 0.53, 0.1, iron);
      box(0, 0, 1.5, 0.44, 0.44, 0.52, '#ffdb74');
      crown(0, 0, 2.02, 0.96, 0.96, 0.32, iron, 4);
      break;
    case 'tree':
    case 'pine':
      box(0, 0, 0, 0.18, 0.18, 1.25, wood);
      if (id === 'pine') {
        for (let n = 0; n < 3; n++)
          crown(
            0,
            0,
            0.57 + n * 0.68,
            1 - n * 0.19,
            1 - n * 0.19,
            1.44,
            [pine, '#46a67c', '#82c577'][n],
          );
      } else {
        box(0, 0, 0.85, 0.83, 0.83, 0.82, '#41996d');
        box(-0.08, 0, 1.55, 0.74, 0.79, 0.61, green);
        box(0.06, 0.02, 2.08, 0.48, 0.55, 0.39, '#98d36a');
      }
      break;
    case 'tomato':
    case 'potato':
    case 'pepper':
      box(0, 0, 0, 0.08, 0.08, 0.56, pine);
      for (const s of [-1, 1]) {
        crown(s * 0.19, 0.09, 0.12, 0.55, 0.43, 0.36, pine);
        crown(s * 0.16, -0.16, 0.15, 0.47, 0.46, 0.24, green);
        if (id === 'tomato') {
          crown(s * 0.18, -0.12, 0.37, 0.33, 0.35, 0.24, '#ee4938');
          crown(s * 0.18, -0.12, 0.57, 0.13, 0.12, 0.07, '#639031', 5);
        } else if (id === 'pepper') {
          crown(s * 0.2, -0.19, 0.32, 0.2, 0.33, 0.37, s > 0 ? red : birch);
        }
      }
      crown(0, 0.18, 0.39, 0.52, 0.48, 0.31, '#96c64a');
      break;
    case 'sapling':
      box(0, 0, 0, 0.17, 0.17, 1.05, '#955134');
      crown(0, 0, 0.69, 0.99, 0.99, 0.92, '#116653', 10);
      crown(-0.025, 0.015, 1.02, 0.85, 0.85, 0.84, '#238b64', 9);
      crown(-0.05, 0.035, 1.39, 0.59, 0.59, 0.69, '#6bc76b', 8);
      break;
    case 'bush':
      crown(0, 0, 0.03, 0.96, 0.86, 0.46, '#40843a');
      crown(-0.18, 0.06, 0.16, 0.56, 0.56, 0.4, '#94c739');
      crown(0.15, -0.07, 0.15, 0.56, 0.59, 0.33, '#69b933');
      crown(0.06, 0.15, 0.21, 0.49, 0.54, 0.34, '#c0db54');
      break;
    case 'computer':
      box(0, 0.2, 0, 0.45, 0.27, 0.09, iron);
      box(0, 0.2, 0.08, 0.1, 0.1, 0.5, stone);
      box(0, 0.18, 0.26, 0.94, 0.14, 0.61, iron);
      box(0, 0.1, 0.3, 0.86, 0.03, 0.52, sky);
      box(0, -0.24, 0.02, 0.83, 0.24, 0.07, cream);
      break;
    case 'tea':
      box(0, 0, 0, 0.95, 0.82, 0.065, wood);
      box(0, 0, 0.065, 0.88, 0.75, 0.02, cream);
      box(-0.09, 0.05, 0.085, 0.42, 0.46, 0.27, '#f5963b');
      box(-0.09, 0.05, 0.355, 0.32, 0.36, 0.07, '#ffb44f');
      crown(-0.09, 0.05, 0.425, 0.13, 0.13, 0.095, green);
      box(-0.36, 0.05, 0.165, 0.14, 0.1, 0.15, wood);
      box(0.2, 0.09, 0.26, 0.18, 0.095, 0.09, '#f5963b');
      box(0.3, 0.09, 0.3, 0.08, 0.095, 0.12, '#f5963b');
      box(0.24, -0.21, 0.085, 0.19, 0.19, 0.14, '#fff7e7');
      box(0.24, -0.21, 0.225, 0.14, 0.14, 0.01, wood);
      break;
    case 'candle':
      box(0, 0, 0, 0.8, 0.8, 0.1, birch);
      box(0, 0, 0.1, 0.53, 0.53, 0.6, cream);
      crown(0, 0, 0.7, 0.29, 0.29, 0.37, '#ffad33');
      break;
    case 'drink':
      box(0, 0, 0, 0.57, 0.57, 0.69, sky);
      box(0, 0, 0.68, 0.66, 0.66, 0.08, cream);
      box(0, 0, 0.76, 0.54, 0.54, 0.025, '#f49c48');
      box(-0.12, 0.12, 0.78, 0.09, 0.09, 0.37, red);
      box(0.2, -0.18, 0.78, 0.21, 0.16, 0.06, pine);
      break;
    case 'cake':
      box(0, 0, 0, 0.93, 0.93, 0.08, cream);
      box(0, 0, 0.08, 0.8, 0.8, 0.31, '#c96b75');
      box(0, 0, 0.39, 0.83, 0.83, 0.1, '#fff8e3');
      for (const x of [-0.26, 0, 0.26]) crown(x, x * 0.5, 0.49, 0.21, 0.21, 0.17, red, 6);
      break;
    case 'meal':
      box(0, 0, 0, 0.68, 0.68, 0.2, iron);
      box(0, 0, 0.2, 0.92, 0.92, 0.1, cream);
      box(0, 0, 0.3, 0.76, 0.76, 0.05, '#d08740');
      for (const x of [-0.22, 0, 0.22])
        box(x, x * 0.5, 0.35, 0.17, 0.25, 0.09, x === 0 ? pine : red);
      break;
    case 'fruit':
      box(0, 0, 0, 0.66, 0.68, 0.41, red);
      box(0, 0, 0.41, 0.53, 0.55, 0.17, '#e68e42');
      box(0, 0, 0.57, 0.07, 0.07, 0.18, wood);
      crown(0.12, 0.05, 0.67, 0.41, 0.22, 0.13, green);
      break;
    case 'flowerRed':
    case 'flowerPurple':
    case 'flowerWhite':
    case 'flowerYellow':
    case 'flower': {
      const petals = {
        flowerRed: '#e45147',
        flowerPurple: '#b483de',
        flowerWhite: '#fffdf3',
        flowerYellow: '#f1c93f',
      };
      box(0, 0, 0, 0.075, 0.075, 0.36, pine);
      crown(-0.18, -0.15, 0.04, 0.55, 0.36, 0.16, '#4b9c4c', 6);
      crown(0.18, -0.1, 0.03, 0.56, 0.4, 0.2, '#2e8250', 6);
      for (let n = 0; n < 5; n++) {
        const a = n * Math.PI * 0.4;
        crown(
          0.235 * Math.sin(a),
          0.235 * Math.cos(a),
          0.3,
          0.41,
          0.41,
          0.12,
          petals[id] || '#ff6b91',
        );
      }
      crown(0, 0, 0.4, 0.36, 0.36, 0.09, '#ffe274');
      break;
    }
    case 'pot':
    case 'flowers':
    case 'hedge':
      box(0, 0, 0, 0.96, 0.78, 0.34, id === 'pot' ? red : wood);
      box(0, 0, 0.34, 0.95, 0.82, id === 'hedge' ? 0.62 : 0.26, green);
      if (id !== 'hedge')
        for (const x of [-0.29, 0, 0.29])
          box(x, x * 0.4, 0.54, 0.22, 0.34, 0.19, x === 0 ? cream : '#f97895');
      break;
    case 'fence':
      for (const x of [-0.39, 0, 0.39]) box(x, 0, 0, 0.105, 0.23, 1.02, wood);
      for (const y of [0.22, 0.63]) box(0, -0.1, y, 0.99, 0.16, 0.17, birch);
      break;
    case 'arch':
      for (const x of [-0.39, 0.39]) box(x, 0, 0, 0.1, 0.38, 1.91, birch);
      box(0, 0, 1.9, 0.96, 0.48, 0.19, green);
      for (let i = -2; i <= 2; i++)
        box(i * 0.17, -0.22, 1.9, 0.1, 0.18, 0.24, i % 2 ? cream : '#ff7196');
      break;
    case 'fountain':
      box(0, 0, 0, 0.93, 0.93, 0.32, stone);
      box(0, 0, 0.32, 0.8, 0.8, 0.08, sky);
      box(0, 0, 0.4, 0.19, 0.19, 0.64, cream);
      box(0, 0, 1.04, 0.49, 0.49, 0.14, stone);
      crown(0, 0, 1.18, 0.44, 0.44, 0.51, '#98eafb');
      break;
    case 'house':
    case 'shop':
    case 'gazebo': {
      const h = id === 'house' ? 2.25 : 1.65;
      if (id === 'gazebo') {
        posts(0, h, birch);
        box(0, 0, 0, 0.95, 0.95, 0.18, wood);
      } else {
        box(0, 0, 0, 0.85, 0.84, h, cream);
        box(0, -0.43, 0, 0.18, 0.04, 1.26, wood);
        for (const x of [-0.25, 0.25]) box(x, -0.43, 0.63, 0.17, 0.04, 0.66, sky);
        if (id === 'shop')
          for (let i = -2; i <= 2; i++)
            box(i * 0.18, -0.38, 1.38, 0.18, 0.23, 0.15, i % 2 ? red : cream);
      }
      box(0, 0, h, 0.99, 0.99, 0.14, wood);
      crown(
        0,
        0,
        h + 0.14,
        1.4,
        1.4,
        id === 'house' ? 1.55 : 0.93,
        id === 'gazebo' ? pine : red,
        4,
      );
      break;
    }
    case 'mail':
      box(0, 0, 0, 0.16, 0.16, 0.9, wood);
      box(0, 0, 0.81, 0.78, 0.61, 0.56, red);
      box(0, -0.31, 1.1, 0.51, 0.04, 0.08, iron);
      box(0, 0, 1.37, 0.88, 0.69, 0.1, birch);
      break;
    case 'stone':
      box(0.05, 0, 0, 0.76, 0.78, 0.63, '#9aa6ad');
      box(-0.03, 0.03, 0.62, 0.54, 0.62, 0.42, '#cbd0ce');
      break;
    default:
      box(0, 0, 0, 0.95, 0.95, 0.85, '#ae98dd');
      box(0, 0, 0.85, 0.88, 0.88, 0.12, '#d4c4f7');
  }
  models.set(id, faces);
  return faces;
}

export function itemFaces(item, offset = 0) {
  const [w, d] = dimensions(item);
  const a = [1, 0, -1, 0][item.turn],
    b = [0, 1, 0, -1][item.turn];
  const host = definitions.get(item.id);
  const faces = model(symbolFor(host)).map(({ points, color }) => ({
    color,
    points: points.map(([u, v, h]) => [
      item.x + offset + w / 2 + a * u * item.w + b * v * item.d,
      item.z - offset + d / 2 - b * u * item.w + a * v * item.d,
      h,
    ]),
  }));
  if (item.top && host.surfaces?.[0]) {
    const level = Math.max(...faces.flatMap((f) => f.points.map((p) => p[2])));
    for (const child of item.top) {
      const spec = definitions.get(child.id);
      const { dx, dy, w: width, d: depth, turn: q } = surfaceRect(item, child, definitions);
      const cx = item.x + offset + w / 2 + dx,
        cz = item.z - offset + d / 2 - dy;
      const c = [1, 0, -1, 0][q],
        s = [0, 1, 0, -1][q];
      const sx = 0.8 * (q % 2 ? depth : width),
        sz = 0.8 * (q % 2 ? width : depth);
      for (const face of model(symbolFor(spec))) {
        faces.push({
          color: face.color,
          points: face.points.map(([x, z, h]) => [
            cx + c * x * sx + s * z * sz,
            cz - s * x * sx + c * z * sz,
            level + h * Math.min(sx, sz, 0.48),
          ]),
        });
      }
    }
  }
  return faces;
}

const thumbs = new Map();
export function itemIcon(spec) {
  const key = [symbolFor(spec), spec.w, spec.d].join('/');
  if (thumbs.has(key)) return thumbs.get(key);
  const faces = itemFaces({ ...spec, x: 0, z: 0, turn: 0 })
    .map(({ points, color }) => {
      const depth =
        points.reduce((s, [x, z, h]) => s + x * 0.44 - z * 0.76 + h * 0.5, 0) / points.length;
      const polygon = points.map(([x, z, h]) => [
        x * 0.866 + z * 0.5,
        x * 0.25 - z * 0.433 - h * 0.866,
      ]);
      return { depth, color, polygon };
    })
    .sort((a, b) => a.depth - b.depth);
  const all = faces.flatMap((f) => f.polygon),
    xs = all.map((p) => p[0]),
    ys = all.map((p) => p[1]);
  const left = Math.min(...xs),
    top = Math.min(...ys);
  const bounds = [left, top, Math.max(...xs) - left, Math.max(...ys) - top]
    .map((v) => v.toFixed(3))
    .join(' ');
  const svg =
    '<svg class="tile item-icon" viewBox="' +
    bounds +
    '" aria-hidden="true">' +
    faces
      .map(
        ({ polygon, color }) =>
          '<polygon fill="' +
          color +
          '" points="' +
          polygon.map((p) => p.map((v) => v.toFixed(3)).join(',')).join(' ') +
          '"/>',
      )
      .join('') +
    '</svg>';
  thumbs.set(key, svg);
  return svg;
}

export function addItemMesh(items, height) {
  const vertices = [];
  for (const item of items) {
    const [w, d] = dimensions(item);
    const base = supportedHeight(item.x, item.z, w, d, height);
    for (const { points, color } of itemFaces(item, FLOOR_OFFSET)) {
      const rgb = color
        .slice(1)
        .match(/../g)
        .map((v) => parseInt(v, 16) / 255);
      function vertex([x, z, h]) {
        vertices.push(x - 420, base, z - 220, h, -2, ...rgb);
      }
      vertex(points[0]);
      vertex(points[1]);
      vertex(points[2]);
      if (points.length === 4) {
        vertex(points[0]);
        vertex(points[2]);
        vertex(points[3]);
      }
    }
  }
  return new Float32Array(vertices);
}
