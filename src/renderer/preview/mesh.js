import {
  cornerDirection,
  exposedRidge,
  isArc,
  ridgeCuts,
  notchGeometry,
} from '../../core/corners.js';
import {
  bankCut,
  bedMaterial,
  dryEdge,
  isWater,
  surfaceLevel,
  waterMaterial,
  waterThickness,
} from './water.js';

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

// Reuse both buffers across batches. Only exposed water faces need a second
// draw, so group them at the end of the same vertex buffer as the terrain.
function vertices(capacity) {
  return {
    data: new Float32Array(capacity * 8),
    n: 0,
    reserve(size) {
      if (this.n + size <= this.data.length) return;
      const larger = new Float32Array(Math.max(this.n + size, this.data.length * 2));
      larger.set(this.data);
      this.data = larger;
    },
    push(p, k, side, h, flags, y = p[1]) {
      const data = this.data;
      let i = this.n;
      data[i++] = p[0] - 420;
      data[i++] = y;
      data[i++] = p[2] - 220;
      data[i++] = p[3];
      data[i++] = k;
      data[i++] = side;
      data[i++] = h;
      data[i++] = flags;
      this.n = i;
    },
  };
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
  const waterfalls = Array.from({ length: blocks }, () => []);
  const waterStart = new Uint32Array(blocks);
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
  const solid = vertices((blockSize * blockSize * 7 + 1) * 6);
  const liquid = vertices(blockSize * blockSize * 6);
  function meshBlock(id) {
    solid.n = liquid.n = 0;
    const flows = waterfalls[id];
    flows.length = 0;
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
    const bedHeight = (y) => (Number.isInteger(y) || y <= ocean ? y : y - waterThickness);
    function triangle(a, b, c, k, side, h, flags) {
      const wet = k >= 0 && ((k & 31) === 3 || k & waterMaterial);
      solid.reserve(24);
      if (wet) liquid.reserve(24);
      for (const p of [a, b, c]) {
        if (wet) {
          liquid.push(p, k, side, h, flags);
          // On a fall, flags is the landing height. Keep the backing flush
          // with the lip so a shallow view can't see through to distant land.
          const atLip = side && p[1] > flags;
          solid.push(p, bedMaterial, side, h, flags, atLip ? p[1] : bedHeight(p[1]));
        } else solid.push(p, k, side, h, flags);
      }
    }
    function quad(a, b, c, d, k, side, h, flags) {
      triangle(a, b, c, k, side, h, flags);
      triangle(a, c, d, k, side, h, flags);
    }
    function wall(a, b, upper, low, k, side, flags, level = upper) {
      // Continue the bed's corner lighting up the inside of a waterfall.
      const fall = k === waterMaterial;
      quad(
        [a[0], upper, a[2], fall ? a[3] : 1],
        [b[0], upper, b[2], fall ? b[3] : 1],
        [b[0], low, b[2], fall ? b[3] : 0.76],
        [a[0], low, a[2], fall ? a[3] : 0.76],
        k,
        side,
        level,
        // Only tops need brush flags. Water sides carry the actual landing height.
        fall ? low : flags,
      );
      // Close the underwater part of straight and diagonal banks. Never
      // extend a dry cliff through a pool or put partitions inside a river.
      if (!fall && bedHeight(low) < low)
        quad(
          [a[0], low, a[2], 1],
          [b[0], low, b[2], 1],
          [b[0], bedHeight(low), b[2], 0.76],
          [a[0], bedHeight(low), a[2], 0.76],
          bedMaterial,
          side,
          level,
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
    const edges = new Float64Array(4);
    for (let x = x0; x < x0 + blockSize; x++)
      for (let z = z0; z < z0 + blockSize; z++) {
        const cell = get(x, z);
        if (!cell) continue;
        // Low bit controls brush access. Source marks are display-only.
        const h = cell.h[0],
          flags = +writable(x, z) + 2 * (cell.heightMark ?? 0);
        // Only terrain belongs to this mesh. The floor is sampled independently
        // per fragment so the four quarters can show four different surfaces.
        const planned = cell.kind === 9,
          water = isWater(cell),
          cut = bankCut(cell, get),
          surface = surfaceLevel(cell);
        const k = cell.baseKind === 3 ? 0 : cell.baseKind;
        // Emit only the exposed faces of each column. A water block shares its
        // top vertices with the sides and ends at the neighbouring surface.
        let banks = 0,
          drops = 0,
          incoming = 0;
        for (let j = 0; j < 4; j++) {
          const [dx, dz] = dirs[j];
          const other = get(x + dx, z + dz);
          const dry = other?.cut && dryEdge(bankCut(other, get), -dx, -dz);
          edges[j] = !other ? ocean - 0.05 : dry ? other.h[0] : surfaceLevel(other);
          if (!water) continue;
          // Bits 0–3 shade straight banks, 4–7 continue around inside corners.
          const [a, b] = dirs[(j + 3) % 4];
          const diagonal = get(x + dx + a, z + dz + b);
          if (diagonal && surfaceLevel(diagonal) > surface) banks |= 16 << j;
          if (cut && dryEdge(cut, dx, dz)) continue;
          if (edges[j] > surface) banks |= 1 << j;
          // Reference and painted water spill alike. A single tile can
          // receive a fall and spill again, or spill on two opposite sides.
          if (!other) continue;
          if (other.h[0] < h) drops |= 1 << j;
          if (other.h[0] > h && !dry && isWater(other)) incoming |= 1 << j;
        }
        // Low six bits identify the surface (32 + cut for painted water).
        // The next two nibbles run S,E,N,W, then eight bank bits.
        const packed =
          (planned ? waterMaterial + cut : cell.baseKind) +
          drops * 64 +
          incoming * 1024 +
          banks * 16384;
        const first = liquid.n / 8;
        const top = (a, b) => [a, surface, b, shade(a, b, h)];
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
                        surface,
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
                if (lifted) wall(low, bottom, level, surface, 0, side, flags);
                else wall(last, next, surface, level, k, side, flags, h);
                last = next;
                bottom = low;
              }
            }
            if (lifted || joined & (1 << (4 - j))) continue;
            const upper = cut ? h - 1 : surface;
            for (const side of [prev, j]) {
              const low = edges[side];
              if (low >= upper) continue;
              const a = side === prev ? mid[side] : v[j],
                b = side === prev ? v[j] : mid[side];
              const falling = !cut && drops & (1 << side);
              wall(a, b, upper, low, falling ? waterMaterial : k, side + 1, flags, cut ? h - 1 : h);
            }
          }
        } else {
          if (cut) {
            // The dry triangle stays level with the bank. Both rims share
            // the same diagonal in plan, with a short wall between them.
            const j = 4 - cut;
            const a = v[(j + 3) % 4],
              b = v[(j + 1) % 4];
            const rim = ([x, , z, light]) => [x, h, z, light];
            triangle(rim(a), rim(v[j]), rim(b), k, 0, h, flags);
            triangle(b, v[(j + 2) % 4], a, packed, 0, h, flags);
            wall(a, b, h, surface, k, 1.5 + ((j + 1) % 4), flags);
          } else quad(...v, packed, 0, h, flags);
          for (let j = 0; j < 4; j++) {
            const low = edges[j];
            const upper = cut && dryEdge(cut, ...dirs[j]) ? h : surface;
            if (low >= upper) continue;
            wall(
              v[j],
              v[(j + 1) % 4],
              upper,
              low,
              drops & (1 << j) ? waterMaterial : k,
              j + 1,
              flags,
              h,
            );
          }
        }
        if (drops || incoming) {
          flows.push({
            first,
            count: liquid.n / 8 - first,
            x,
            z,
            high: surface,
            low: Math.min(surface, ...edges),
          });
        }
      }
    waterStart[id] = solid.n / 8;
    solid.reserve(liquid.n);
    solid.data.set(liquid.data.subarray(0, liquid.n), solid.n);
    return solid.data.subarray(0, solid.n + liquid.n);
  }

  return { get, height, blocks, blockId, coastDistances, meshBlock, ocean, waterfalls, waterStart };
}
