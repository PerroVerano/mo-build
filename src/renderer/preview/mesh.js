import {
  cornerDirection,
  exposedRidge,
  isArc,
  isExposed,
  ridgeCuts,
  notchGeometry,
} from '../../core/corners.js';

// A quarter circle of radius half a tile. With sixteen segments the sagitta is
// less than 0.13 px at 100 px per tile. Use the exact endpoints below.
const segments = 16;
const arc = Array.from({ length: segments }, (_, j) => {
  const angle = ((j + 1) * Math.PI) / (2 * segments);
  return [Math.cos(angle), Math.sin(angle)];
});

function midpoint(a, b) {
  return [(a[0] + b[0]) / 2, a[1], (a[2] + b[2]) / 2, (a[3] + b[3]) / 2];
}

export function createMesh(cells, key, writable) {
  // Planning uses a single elevation per lot. Keep geometry in 24×24 batches
  // so dragging a brush updates just its neighborhood, including cliff shadows.
  const get = (x, z) => cells.get(key(Math.floor(x), Math.floor(z)));
  const height = (x, z) => get(x, z)?.h[0] ?? -1;
  const ocean = -0.46,
    blockSize = 24,
    columns = 9,
    blocks = columns * 8;
  const blockId = (x, z) =>
    Math.floor((x - 321) / blockSize) + columns * Math.floor((z - 132) / blockSize);
  function coastDistances() {
    const dist = new Uint8Array(256 * 256).fill(255);
    for (const c of cells.values()) dist[(c.z - 92) * 256 + c.x - 292] = 0;
    for (let i = 257; i < 65536 - 257; i++)
      dist[i] = Math.min(
        dist[i],
        dist[i - 1] + 8,
        dist[i - 256] + 8,
        dist[i - 257] + 11,
        dist[i - 255] + 11,
      );
    for (let i = 65536 - 258; i >= 257; i--)
      dist[i] = Math.min(
        dist[i],
        dist[i + 1] + 8,
        dist[i + 256] + 8,
        dist[i + 257] + 11,
        dist[i + 255] + 11,
      );
    return dist;
  }
  // Reuse a normal block's buffer and grow it if many curved cliffs occur together.
  let scratch = new Float32Array((blockSize * blockSize * 7 + 1) * 6 * 8);
  function meshBlock(id) {
    let n = 0;
    const x0 = 321 + (id % columns) * blockSize,
      z0 = 132 + Math.floor(id / columns) * blockSize;
    const shadeCache = new Map();
    function shade(x, z, h) {
      const i = (x * 512 + z) * 8 + h;
      if (shadeCache.has(i)) return shadeCache.get(i);
      let occlusion = 0,
        edge = 0,
        sun = 0;
      for (let a = -1; a <= 0; a++)
        for (let b = -1; b <= 0; b++) {
          const diff = height(x + a, z + b) - h;
          if (diff > 0) occlusion += 0.105;
          else if (diff < 0) edge += 0.035;
        }
      for (let j = 0.45; j < 8; j += 0.85) {
        if (height(x - j * 0.71, z + j * 0.92) - h > j * 0.77) {
          sun = 0.14 - j * 0.01;
          break;
        }
      }
      const s = Math.min(1.09, 1 - Math.min(0.28, occlusion) + edge - sun);
      shadeCache.set(i, s);
      return s;
    }
    function triangle(a, b, c, k, side, h, flags) {
      if (n + 24 > scratch.length) {
        const larger = new Float32Array(scratch.length * 2);
        larger.set(scratch);
        scratch = larger;
      }
      for (const p of [a, b, c]) {
        scratch[n++] = p[0] - 420;
        scratch[n++] = p[1];
        scratch[n++] = p[2] - 220;
        scratch[n++] = p[3];
        scratch[n++] = k;
        scratch[n++] = side;
        scratch[n++] = h;
        scratch[n++] = flags;
      }
    }
    function quad(a, b, c, d, k, side, h, flags) {
      triangle(a, b, c, k, side, h, flags);
      triangle(a, c, d, k, side, h, flags);
    }
    function wall(a, b, upper, low, k, side, flags) {
      quad(
        [a[0], upper, a[2], 1],
        [b[0], upper, b[2], 1],
        [b[0], low, b[2], 0.76],
        [a[0], low, a[2], 0.76],
        k,
        side,
        upper,
        flags,
      );
    }
    if (id === 0)
      quad(
        [-6000, ocean, -6000, 1],
        [6000, ocean, -6000, 1],
        [6000, ocean, 6000, 1],
        [-6000, ocean, 6000, 1],
        -1,
        0,
        ocean,
        0,
      );
    const dirs = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ];
    for (let x = x0; x < x0 + blockSize; x++)
      for (let z = z0; z < z0 + blockSize; z++) {
        const cell = get(x, z);
        if (!cell) continue;
        // Low bit controls brush access. Source marks are display-only.
        const h = cell.h[0],
          flags = +writable(x, z) + 2 * (cell.heightMark ?? 0);
        // Only terrain belongs to this mesh. The floor is sampled independently
        // per fragment so the four quarters can show four different surfaces.
        const water = cell.kind === 9;
        const cut =
          water && isExposed(cell.cut, (dx, dz) => get(x + dx, z + dz)?.kind !== cell.kind)
            ? cell.cut
            : 0;
        const k = cell.baseKind;
        // A crest can spill onto a lower bank or pool, even on both faces.
        // Prefer the direction of the pool for the streaks on the top face.
        const drops =
          water &&
          dirs.map(([dx, dz]) => {
            const lower = get(x + dx, z + dz);
            return lower && lower.h[0] < h ? (lower.kind === 9 ? 2 : 1) : 0;
          });
        const spill = water ? drops.indexOf(drops.includes(2) ? 2 : 1) + 1 : 0;
        const packed = k + (water ? 32 : 0) + cut * 64 + spill * 512;
        const top = (a, b) => [a, h, b, shade(a, b, h)];
        const v = [top(x, z), top(x + 1, z), top(x + 1, z + 1), top(x, z + 1)];
        // Vertices run counterclockwise from SW. Split only trimmed
        // tiles, sharing the side midpoints between adjacent quadrants.
        const code =
          h && cell.ridge && exposedRidge(cell.ridge, (dx, dz) => height(x + dx, z + dz) < h);
        const { fill, joined } = notchGeometry(
          (dx, dz) => height(x + dx, z + dz),
          (dx, dz) => get(x + dx, z + dz)?.notch,
        );
        if (code || fill || joined) {
          const cuts = ridgeCuts(code);
          const raised = ridgeCuts(fill);
          const center = midpoint(v[0], v[2]);
          const mid = v.map((p, j) => midpoint(p, v[(j + 1) % 4]));
          const terrace = (level) => {
            const corners = v.map(([a, , b]) => [a, level, b, shade(a, b, level)]);
            return { corners, edges: corners.map((p, j) => midpoint(p, corners[(j + 1) % 4])) };
          };
          const below = code && terrace(h - 1),
            above = fill && terrace(h + 1);
          for (let j = 0; j < 4; j++) {
            const prev = (j + 3) % 4;
            const lifted = raised.find((c) => cornerDirection(c) === 4 - j);
            const cut = lifted || cuts.find((c) => cornerDirection(c) === 4 - j);
            if (!cut) quad(center, mid[prev], v[j], mid[j], packed, 0, h, flags);
            else {
              // The same arc encloses a lowered outer or a raised inner
              // wedge. Reverse the wall when the high side is outside.
              const { corners: rim, edges: base } = lifted ? above : below;
              const level = lifted ? h + 1 : h - 1;
              const count = isArc(cut) ? segments : 1;
              const a = mid[prev],
                b = mid[j];
              let last = a,
                bottom = base[prev];
              for (let n = 1; n <= count; n++) {
                const [cos, sin] = arc[n - 1];
                const t = n / count;
                const next =
                  n === count
                    ? b
                    : [
                        center[0] + (a[0] - center[0]) * cos + (b[0] - center[0]) * sin,
                        h,
                        center[2] + (a[2] - center[2]) * cos + (b[2] - center[2]) * sin,
                        a[3] + (b[3] - a[3]) * t,
                      ];
                const low =
                  n === count
                    ? base[j]
                    : [next[0], level, next[2], base[prev][3] + (base[j][3] - base[prev][3]) * t];
                triangle(center, last, next, packed, 0, h, flags);
                triangle(low, bottom, rim[j], 0, 0, level, flags);
                const side = 1 + (lifted ? (prev + 2) % 4 : prev) + (n - 0.5) / count;
                if (lifted) wall(low, bottom, level, h, 0, side, flags);
                else wall(last, next, h, level, k, side, flags);
                last = next;
                bottom = low;
              }
            }
            if (lifted || joined & (1 << (4 - j))) continue;
            const upper = cut ? h - 1 : h;
            for (const side of [prev, j]) {
              const [dx, dz] = dirs[side];
              const low = height(x + dx, z + dz);
              if (low >= upper) continue;
              const a = side === prev ? mid[side] : v[j],
                b = side === prev ? v[j] : mid[side];
              wall(a, b, upper, low < 0 ? ocean - 0.05 : low, k, side + 1, flags);
            }
          }
          continue;
        }
        quad(...v, packed, 0, h, flags);
        for (let j = 0; j < 4; j++) {
          let low = height(x + dirs[j][0], z + dirs[j][1]);
          if (low >= h) continue;
          if (low < 0) low = ocean - 0.05;
          wall(
            v[j],
            v[(j + 1) % 4],
            h,
            low,
            water && drops[j] ? k + 32 + (j + 1) * 512 : k,
            j + 1,
            flags,
          );
        }
      }
    return scratch.subarray(0, n);
  }

  return { get, height, blocks, blockId, coastDistances, meshBlock, ocean };
}
