import { H, W, worldBounds } from '../island.js';
import { navGrid } from './schema.js';

// One floor cell is 12 navigation pixels. Use integer endpoints so that
// matching a tile seam never depends on the order of its triangles.
const unit = navGrid.step * navGrid.scale;
const [west, , south] = worldBounds;
const stride = H * unit;
const capacity = W * unit * stride;
const unpack = (p) => [Math.floor(p / stride), p % stride];

function endpoint([x, , z]) {
  const u = Math.round((x / navGrid.step + navGrid.originX - west) * unit);
  const v = Math.round((z / navGrid.step + navGrid.originZ - south) * unit);
  return u < 0 || u >= W * unit || v < 0 || v >= stride ? -1 : u * stride + v;
}

function toggle(edges, a, b) {
  if (a === b || a < 0 || b < 0) return;
  // A pair of vertex indices fits exactly within Number's safe integer range.
  const edge = Math.min(a, b) * capacity + Math.max(a, b);
  if (!edges.delete(edge)) edges.add(edge);
}

function boundary(vertices, polygons, segment) {
  // Optional recognition has a separate work limit from V2 height sampling.
  if (polygons.length > 100000) return null;
  const ids = vertices.map(endpoint);
  const sides = new Set();
  for (const face of polygons)
    for (let i = 0; i < face.length; i++)
      toggle(sides, ids[face[i]], ids[face[(i + 1) % face.length]]);
  // A single long edge can meet several shorter edges in the next tile.
  // Split only the surviving edges and cancel the shared portions.
  const edges = new Set();
  let remaining = 300000;
  for (const side of sides) {
    const a = Math.floor(side / capacity),
      b = side % capacity;
    const [x, z] = unpack(a),
      [u, v] = unpack(b);
    let n = u - x,
      m = Math.abs(v - z);
    while (m) [n, m] = [m, n % m];
    remaining -= n;
    if (remaining < 0) return null;
    const step = (b - a) / n;
    for (let p = a; p < b; p += step) toggle(edges, p, p + step);
  }
  const graph = new Map();
  function link(a, b) {
    if (!graph.has(a)) graph.set(a, []);
    graph.get(a).push(b);
  }
  for (const edge of edges) {
    const a = Math.floor(edge / capacity),
      b = edge % capacity;
    if (segment) segment(absolute(a), absolute(b));
    link(a, b);
    link(b, a);
  }
  return graph;
}

function absolute(id) {
  const [x, z] = unpack(id);
  return [x + west * unit, z + south * unit];
}

function corners(graph, start) {
  // Traverse the entire connected component, rejecting branches and open
  // paths. Only a simple cycle gives a meaningful footprint.
  const stack = [start],
    points = [];
  let closed = true;
  while (stack.length) {
    const p = stack.pop();
    const next = graph.get(p);
    if (!next) continue;
    graph.delete(p);
    if (next.length !== 2) closed = false;
    for (const n of next) if (graph.has(n)) stack.push(n);
    if (closed) points.push(absolute(p));
  }
  if (!closed) return [];
  return points.filter(([x, z], i) => {
    const [a, b] = points.at(i - 1),
      [c, d] = points[(i + 1) % points.length];
    return (x - a) * (d - z) !== (z - b) * (c - x);
  });
}

// The house detector uses detail triangles. V3 needs the underlying polygon
// boundaries, including open segments at a cliff. Share seam cancellation.
export function outlines(vertices, polygons, segment) {
  const graph = boundary(vertices, polygons, segment);
  if (!graph) return null;
  const loops = [];
  for (const start of graph.keys()) {
    const loop = corners(graph, start);
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

// Project each side onto a unit-width front. A doorway is recessed between
// two shoulders near the middle. Do not infer a direction from aspect alone.
function recessed(profile) {
  let left = Infinity,
    right = Infinity,
    depth = 0;
  for (const [t, d] of profile) {
    if (t > 0.03 && t < 0.5) left = Math.min(left, d);
    if (t > 0.5 && t < 0.97) right = Math.min(right, d);
    if (t >= 0.3 && t <= 0.7 && d < unit) depth = Math.max(depth, d);
  }
  return depth - Math.max(left, right) >= 2;
}

function describe(points) {
  if (points.length < 4 || points.length > 64) return;
  let l = Infinity,
    b = Infinity,
    r = -Infinity,
    t = -Infinity,
    area = 0;
  for (const [i, [x, z]] of points.entries()) {
    const [u, v] = points.at(i - 1);
    l = Math.min(x, l);
    r = Math.max(x, r);
    b = Math.min(z, b);
    t = Math.max(z, t);
    area += x * v - z * u;
  }
  const w = r - l,
    h = t - b;
  // Observed collision envelope 4.75 × 3.67 cells, with 25% tolerance for
  // other models. It is smaller than the editor's planning footprint.
  if (
    Math.abs(Math.max(w, h) / 57 - 1) > 0.25 ||
    Math.abs(Math.min(w, h) / 44 - 1) > 0.25 ||
    Math.abs(area) < 1.4 * w * h
  )
    return;
  const fronts = [
    ([x, z]) => [(x - l) / w, z - b],
    ([x, z]) => [(z - b) / h, x - l],
    ([x, z]) => [(x - l) / w, t - z],
    ([x, z]) => [(z - b) / h, r - x],
  ];
  const turns = [];
  for (const [turn, front] of fronts.entries()) if (recessed(points.map(front))) turns.push(turn);
  if (turns.length > 1) return;
  return { x: (l + r) / (2 * unit), z: (b + t) / (2 * unit), turn: turns[0] };
}

export function residenceContours(vertices, triangles) {
  const loops = outlines(vertices, triangles);
  if (!loops) return null;
  const result = [];
  for (const loop of loops) {
    const candidate = describe(loop);
    if (candidate) result.push(candidate);
    if (result.length > 512) return null;
  }
  return result;
}

export function matchResidences(first, second) {
  const result = [];
  const close = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) <= 0.25;
  for (const a of first) {
    const nearby = second.filter((b) => close(a, b));
    if (nearby.length !== 1) continue;
    const [b] = nearby;
    if (first.some((other) => other !== a && close(other, b))) continue;
    const turn = a.turn ?? b.turn;
    if (turn === undefined || (b.turn !== undefined && turn !== b.turn)) continue;
    result.push({ x: a.x, z: a.z, turn });
  }
  // Rotation and different models can shift centres on the same street.
  // Number nearby homes left to right without changing the measured centres.
  const rows = [];
  for (const house of result.sort((a, b) => b.z - a.z)) {
    const row = rows.at(-1);
    if (!row || row[0].z - house.z > 2) rows.push([house]);
    else row.push(house);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
}
