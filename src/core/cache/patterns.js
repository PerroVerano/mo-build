import { idx, N, W, worldBounds } from '../island.js';

const [west, east, south, north] = worldBounds;

// Flood only inland grass. A rectangular plot must have road on every
// exterior edge. Never train a pattern on the plot it is to be used for.
function plots(shapes, marks) {
  const seen = new Uint8Array(N),
    groups = new Map();
  const grass = (i) => shapes[3 * i] === 3 && !shapes[3 * i + 1];
  for (let i = 0; i < N; i++) {
    if (seen[i] || !grass(i)) continue;
    seen[i] = 1;
    const queue = [i];
    let closed = true,
      x0 = east,
      x1 = west,
      z0 = north,
      z1 = south;
    for (const j of queue) {
      const x = west + (j % W),
        z = north - Math.floor(j / W);
      x0 = Math.min(x, x0);
      x1 = Math.max(x, x1);
      z0 = Math.min(z, z0);
      z1 = Math.max(z, z1);
      for (const k of [j - 1, j + 1, j - W, j + W]) {
        if ((k === j - 1 && x === west) || (k === j + 1 && x === east) || k < 0 || k >= N) {
          closed = false;
          continue;
        }
        if (shapes[3 * k + 1] >= 4) continue;
        if (!grass(k)) closed = false;
        else if (!seen[k]) {
          seen[k] = 1;
          queue.push(k);
        }
      }
    }
    const w = x1 - x0 + 1,
      d = z1 - z0 + 1;
    if (!closed || w * d !== queue.length || w < 2 || d < 2) continue;
    const present = queue.map((_, m) => marks.has(i + (m % w) + Math.floor(m / w) * W));
    const key = w + 'x' + d;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ x: x0, z: z1, w, d, present });
  }
  return groups;
}

function vote({ present, w, d }, a, b) {
  const votes = new Uint16Array(a * b);
  for (const [i, value] of present.entries())
    if (value) votes[(Math.floor(i / w) % b) * a + (i % a)]++;
  const count = (w * d) / (a * b);
  if (votes.some((v) => 2 * v === count)) return null;
  const pattern = votes.map((v) => Number(2 * v > count));
  if (!pattern.includes(0) || !pattern.includes(1)) return null;
  for (let j = 0; j < d; j += b)
    for (let i = 0; i < w; i += a)
      if (
        pattern.every((v, n) => Boolean(v) === present[(j + Math.floor(n / a)) * w + i + (n % a)])
      )
        return pattern.join('');
  return null;
}

// Compute each plot's vote once, then subtract it from each tally. This
// keeps a large grid of small plots from causing quadratic comparisons.
function templates(group) {
  const { w, d } = group[0];
  const matches = group.map(() => new Map());
  for (let a = 1; 2 * a <= w; a++)
    for (let b = 1; 2 * b <= d; b++) {
      if (w % a || d % b) continue;
      const ballots = group.map((p) => vote(p, a, b));
      const tally = new Map();
      for (const sig of ballots) if (sig) tally.set(sig, (tally.get(sig) ?? 0) + 1);
      for (const [sig, count] of tally) {
        if (count * 2 <= group.length - 1) continue;
        const pattern = group[0].present.map(
          (_, n) => sig[(Math.floor(n / w) % b) * a + (n % a)] === '1',
        );
        const key = pattern.map(Number).join('');
        for (const [n, ballot] of ballots.entries())
          if ((count - Number(ballot === sig)) * 2 > group.length - 1 && !matches[n].has(key))
            matches[n].set(key, { a, b, pattern });
      }
    }
  return matches;
}

export function flowerBeds(shapes, marks) {
  const beds = [];
  for (const group of plots(shapes, marks).values()) {
    if (group.length < 4) continue;
    for (const [n, votes] of templates(group).entries()) {
      if (votes.size !== 1) continue;
      const [{ a, b, pattern }] = votes.values();
      const { x, z, w, d, present } = group[n];
      const extra = [],
        flowers = [],
        missing = [];
      let complete = 0,
        exact = 0;
      for (let j = 0; j < d; j += b)
        for (let i = 0; i < w; i += a) {
          const more = [];
          let full = true;
          for (let r = 0; r < b; r++)
            for (let c = 0; c < a; c++) {
              const k = (j + r) * w + i + c,
                id = idx(x + i + c, z - j - r);
              if (pattern[k] && present[k]) flowers.push(id);
              else if (pattern[k]) {
                full = false;
                missing.push(id);
              } else if (present[k]) more.push(id);
            }
          extra.push(...more);
          if (full) {
            complete++;
            if (!more.length) exact++;
          }
        }
      if (exact && complete * 3 * a * b >= 2 * w * d)
        beds.push({ x, z, w, d, a, b, flowers, extra, missing });
    }
  }
  return beds;
}
