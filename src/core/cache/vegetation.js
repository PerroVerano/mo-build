import { idx, N, W, worldBounds } from '../island.js';
import { layers, navGrid } from './schema.js';
import { at, inBounds, unit, SurveyLimit } from './lattice.js';

const farm = 1 << layers.indexOf('Farmland');
const rays = Array.from({ length: 72 }, (_, n) => [
  Math.cos((n * Math.PI) / 36),
  Math.sin((n * Math.PI) / 36),
]);

// Clip each marked convex polygon to the floor square. Adjacent plants may
// share a polygon, while a seam can split one mark over multiple polygons.
function overlap(poly, x, z) {
  let clip = poly;
  for (const [axis, bound, sign] of [
    [0, x - 6, 1],
    [0, x + 6, -1],
    [1, z - 6, 1],
    [1, z + 6, -1],
  ]) {
    const next = [];
    for (const [i, p] of clip.entries()) {
      const q = clip.at(i - 1);
      const a = (p[axis] - bound) * sign,
        b = (q[axis] - bound) * sign;
      if (a * b < 0) {
        const f = a / (a - b);
        next.push([p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])]);
      }
      if (a >= 0) next.push(p);
    }
    if (next.length < 3) return 0;
    clip = next;
  }
  let area = 0;
  for (const [j, [u, v]] of clip.entries()) {
    const [a, b] = clip.at(j - 1);
    area += (a - x) * (v - z) - (b - z) * (u - x);
  }
  return Math.abs(area) / (2 * unit * unit);
}

function markFloor(marks, poly, i, x, z) {
  const u = x * unit,
    v = z * unit,
    area = overlap(poly, u, v);
  if (area < 1e-8) return;
  let pos = false,
    neg = false;
  for (const [n, [a, b]] of poly.entries()) {
    const [c, d] = poly.at(n - 1);
    const cross = (a - c) * (v - d) - (b - d) * (u - c);
    pos ||= cross > 0;
    neg ||= cross < 0;
  }
  const m = marks.get(i) ?? { x, z, low: Infinity, high: -Infinity, area: 0 };
  m.area += area;
  if (!pos || !neg)
    for (const p of poly) {
      m.low = Math.min(m.low, p[2]);
      m.high = Math.max(m.high, p[2]);
    }
  marks.set(i, m);
}

function shape(points) {
  let l = Infinity,
    r = -Infinity,
    b = Infinity,
    t = -Infinity,
    length = 0,
    area = 0;
  for (const [j, [x, z]] of points.entries()) {
    const [u, v] = points.at(j - 1);
    l = Math.min(l, x);
    r = Math.max(r, x);
    b = Math.min(b, z);
    t = Math.max(t, z);
    length += Math.hypot(u - x, v - z);
    area += u * z - x * v;
  }
  const w = r - l,
    d = t - b;
  if (w > 70 || d > 70 || !w || !d || !length) return;
  return {
    x: (l + r) / (2 * unit),
    z: (t + b) / (2 * unit),
    w,
    d,
    k: points.length,
    round: (2 * Math.PI * Math.abs(area)) / (length * length),
  };
}

function radius(segments, dx, dz) {
  let best = Infinity;
  for (const [x, z, u, v] of segments) {
    const det = dx * v - dz * u;
    if (Math.abs(det) < 1e-8) continue;
    const t = (x * dz - z * dx) / det,
      r = (x * v - z * u) / det;
    if (t >= -1e-8 && t <= 1.00000001 && r >= -1e-8) best = Math.min(best, r);
  }
  return best;
}

function arcDegrees(a, b) {
  const hits = rays.map(([dx, dz]) => {
    const r = radius(a, dx, dz),
      s = radius(b, dx, dz);
    return r >= 8.2 && r <= 11.1 && s >= 9.2 && s <= 12.1 && s - r >= 0.35 && s - r <= 1.7;
  });
  let best = 0,
    run = 0;
  for (let j = 0; j < 2 * hits.length; j++) {
    run = hits[j % hits.length] ? run + 1 : 0;
    best = Math.max(run, best);
  }
  return best >= 72 ? 360 : Math.max(0, best - 1) * 5;
}

function neighbourLevel(cells, x, z, minCount) {
  const heights = [
    at(cells, x - 1, z),
    at(cells, x + 1, z),
    at(cells, x, z - 1),
    at(cells, x, z + 1),
  ]
    .map((p) => p?.y)
    .filter(Number.isFinite);
  if (heights.length < minCount || Math.max(...heights) - Math.min(...heights) >= 0.1) return null;
  const level =
    Math.round(heights.reduce((a, b) => a + b, 0) / (heights.length * navGrid.step)) + 1;
  return level >= 1 && level <= 8 ? level : null;
}

const ring = (p, lo) =>
  p.w >= lo && p.w <= lo + 4 && p.d >= lo && p.d <= lo + 4 && p.round > 0.9 && p.k >= 6;
const near = (p, q) => Math.hypot(p.x - q.x, p.z - q.z) < 0.2;

// Individual observations are descriptive comparisons, never item IDs.
function obstacle(a, b) {
  const matches = (n, k, c, m, d) =>
    a.w === n &&
    a.d === n &&
    b.w === n + 2 &&
    b.d === n + 2 &&
    a.k === k &&
    b.k === m &&
    Math.abs(a.round - c) < 1e-5 &&
    Math.abs(b.round - d) < 1e-5;
  const hint = matches(18, 8, 0.8763749, 8, 0.9015251)
    ? 'stone'
    : matches(8, 6, 0.871651, 8, 0.9479185)
      ? 'ball'
      : matches(22, 10, 0.9592064, 10, 0.9592299)
        ? 'snow'
        : matches(12, 8, 0.9139904, 8, 0.9323876)
          ? 'stool'
          : '';
  return {
    kind: 'obstacle',
    x: a.x,
    z: a.z,
    w: a.w,
    d: a.d,
    w2: b.w,
    d2: b.d,
    turns: a.k,
    turns2: b.k,
    hint,
  };
}

function pairHoles(cells, holes, trees) {
  const obstacles = [],
    closed = new Set();
  const bins = holes.map((layer) => {
    const map = new Map();
    for (const p of layer) {
      const x = Math.round(p.x),
        z = Math.round(p.z);
      if (!inBounds(x, z)) continue;
      const i = idx(x, z);
      if (near(p, { x, z })) closed.add(i);
      if (!map.has(i)) map.set(i, []);
      map.get(i).push(p);
      if (map.get(i).length > 32) throw new SurveyLimit();
    }
    return map;
  });
  function nearby(layer, p) {
    const found = [];
    for (let x = Math.ceil(p.x - 0.7); x <= p.x + 0.7; x++)
      for (let z = Math.ceil(p.z - 0.7); z <= p.z + 0.7; z++)
        if (inBounds(x, z))
          for (const other of bins[layer].get(idx(x, z)) ?? [])
            if (near(p, other)) found.push(other);
    return found;
  }
  for (const a of holes[0]) {
    const matches = nearby(1, a);
    if (matches.length !== 1) continue;
    const [b] = matches;
    if (nearby(0, b).length !== 1) continue;
    const x = Math.round(a.x),
      z = Math.round(a.z);
    const i = idx(x, z);
    if (!inBounds(x, z)) continue;
    const level = neighbourLevel(cells, x, z, 4);
    if (
      ring(a, 17) &&
      ring(b, 19) &&
      near(a, { x, z }) &&
      near(b, { x, z }) &&
      cells[i]?.y === undefined &&
      level !== null
    ) {
      trees.set(i, { kind: 'tree', x, z, level });
    } else if (a.w >= 4 && a.d >= 4 && b.w >= a.w && b.d >= a.d && (b.w > a.w || b.d > a.d)) {
      obstacles.push(obstacle(a, b));
    }
  }
  return { obstacles, closed };
}

export function plantSurvey(cells) {
  const marks = [new Map(), new Map()],
    segments = [new Map(), new Map()],
    holes = [];
  const neighbours = new Int8Array(N);
  let budget = 200000;
  return {
    polygon(side, poly, scan) {
      scan(poly, unit / 2, false, (i, x, z) => {
        if (--budget < 0) throw new SurveyLimit();
        markFloor(marks[side], poly, i, x, z);
      });
    },
    segment(side, a, b, scan) {
      const map = segments[side];
      scan([a, b], 13, false, (i, x, z) => {
        if (cells[i]?.y !== undefined) return;
        if (!neighbours[i]) neighbours[i] = neighbourLevel(cells, x, z, 2) ?? -1;
        if (neighbours[i] < 0) return;
        if (--budget < 0) throw new SurveyLimit();
        if (!map.has(i)) map.set(i, []);
        map.get(i).push([a[0] - x * unit, a[1] - z * unit, b[0] - a[0], b[1] - a[1]]);
      });
    },
    outlines(loops) {
      if (loops.length > 8192) throw new SurveyLimit();
      holes.push(loops.map(shape).filter(Boolean));
    },
    results() {
      const trees = new Map();
      const { obstacles, closed } = pairHoles(cells, holes, trees);
      for (const [i, a] of segments[0]) {
        const b = segments[1].get(i);
        if (!b || closed.has(i) || trees.has(i)) continue;
        const angle = arcDegrees(a, b);
        if (angle < 240) continue;
        const x = worldBounds[0] + (i % W),
          z = worldBounds[3] - Math.floor(i / W);
        trees.set(i, { kind: 'arc', x, z, level: neighbours[i], angle });
      }
      const plants = [];
      // A seam can touch different levels. Never average two storeys into
      // a plausible planting height, even when both surfaces have the seam.
      const level = (m) => {
        const h = Math.round(m.low / navGrid.step);
        return h === Math.round(m.high / navGrid.step) ? h + 1 : NaN;
      };
      for (const [i, a] of marks[0]) {
        const b = marks[1].get(i);
        if (!b || ![a, b].every((m) => m.area > 0.5 && m.area <= 1.00000001)) continue;
        const h = level(a);
        if (h !== level(b) || h < 1 || h > 8) continue;
        const { x, z } = a;
        trees.delete(i);
        plants.push({
          kind: cells[i]?.marks & farm ? 'farm' : 'low',
          x,
          z,
          level: h,
          partial: Math.min(a.area, b.area) < 0.99999999,
        });
      }
      plants.push(...trees.values());
      if (plants.length > 8192 || obstacles.length > 4096) throw new SurveyLimit();
      plants.sort((a, b) => b.z - a.z || a.x - b.x);
      return { plants, obstacles };
    },
  };
}
