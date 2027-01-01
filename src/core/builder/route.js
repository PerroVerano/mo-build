// Costs are grid distances, not seconds. Bound the quadratic search even
// on a large island full of small objects or isolated patches of water.
export const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z);
const materialChange = 20;
const windowSize = 96;

export function cost(points, metric = distance) {
  let total = 0;
  for (let j = 1; j < points.length; j++) total += metric(points[j - 1], points[j]);
  return total;
}

function nearest(indices, edges, seed) {
  const order = [seed],
    rest = indices.filter((index) => index !== seed);
  while (rest.length) {
    const distances = edges[order.at(-1)];
    let best = 0;
    for (let i = 1; i < rest.length; i++) if (distances[rest[i]] < distances[rest[best]]) best = i;
    order.push(...rest.splice(best, 1));
  }
  return order;
}

// Open 2-opt. The free ends can move, and there is no return trip.
// A symmetric edge cost lets us score a reversal at just the two joins.
function improve(route, edges) {
  const n = route.length;
  for (let pass = 0; pass < Math.min(n, 32); pass++) {
    let best = 0,
      from,
      to;
    for (let i = 0; i < n - 1; i++) {
      const before = edges[route[i - 1]],
        at = edges[route[i]];
      for (let j = i + 1; j < n; j++) {
        const left = i ? before[route[i]] - before[route[j]] : 0;
        const right = j + 1 < n ? edges[route[j]][route[j + 1]] - at[route[j + 1]] : 0;
        if (left + right > best) {
          best = left + right;
          from = i;
          to = j;
        }
      }
    }
    if (!best) break;
    route.splice(from, to - from + 1, ...route.slice(from, to + 1).reverse());
  }
  return route;
}

export function shortRoute(points, metric = distance, multiStart = false) {
  if (points.length < 3) return points;
  const result = [];
  for (let i = 0; i < points.length; i += windowSize) {
    const block = points.slice(i, i + windowSize);
    const indices = block.map((_, n) => n);
    const edges = block.map((a) => Float64Array.from(block, (b) => metric(a, b)));
    const edge = (a, b) => edges[a][b];
    // Keep the original pass through the points as a competing seed. This
    // preserves a cheap type-by-type route when nearest crosses many tools.
    let path = improve([...indices], edges);
    let score = cost(path, edge);
    for (const seed of multiStart && points.length <= windowSize ? indices : [0]) {
      const greedy = improve(nearest(indices, edges, seed), edges);
      const candidate = cost(greedy, edge);
      if (candidate < score) {
        score = candidate;
        path = greedy;
      }
    }
    const next = path.map((n) => block[n]);
    if (result.length && metric(result.at(-1), next.at(-1)) < metric(result.at(-1), next[0]))
      next.reverse();
    result.push(...next);
  }
  return cost(result, metric) < cost(points, metric) ? result : points;
}

export function itemRoute(groups) {
  const sorted = [],
    types = new Map();
  for (const group of groups) {
    for (const item of group) types.set(item, group);
    const part = shortRoute(group);
    const reverse =
      sorted.length && distance(sorted.at(-1), part.at(-1)) < distance(sorted.at(-1), part[0]);
    for (let i = 0; i < part.length; i++) sorted.push(part[reverse ? part.length - i - 1 : i]);
  }
  const metric = (a, b) => distance(a, b) + (types.get(a) === types.get(b) ? 0 : materialChange);
  const original = groups.flat();
  const candidates = [
    original,
    sorted,
    shortRoute(original, metric, true),
    shortRoute(sorted, metric),
  ];
  return candidates.sort((a, b) => cost(a, metric) - cost(b, metric))[0];
}
