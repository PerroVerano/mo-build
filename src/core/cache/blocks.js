// SceneUgcCache stores 4 by 4 floors with 5 by 5 shared corners.
// Only decode the block coordinates, height, ground flags and paving.
function check(ok) {
  if (!ok) throw Error('地块缓存损坏或版本不支持，请核对 .cache 文件');
}

function reader(bytes) {
  check(bytes instanceof Uint8Array);
  let pos = 0;
  function integer() {
    let n = 0,
      factor = 1;
    for (let i = 0; i < 8; i++) {
      check(pos < bytes.length);
      const byte = bytes[pos++];
      n += (byte & 127) * factor;
      if (byte < 128) return n;
      factor *= 128;
    }
    throw Error('地块缓存中的字段过长');
  }
  function fields(accept, limit = 64) {
    let count = 0;
    while (pos < bytes.length) {
      const tag = integer(),
        type = tag % 8;
      check(tag >= 8 && (type === 0 || type === 2) && ++count <= limit);
      const n = integer();
      if (type === 0) accept(Math.floor(tag / 8), n);
      else {
        check(pos + n <= bytes.length);
        accept(Math.floor(tag / 8), bytes.subarray(pos, pos + n));
        pos += n;
      }
    }
  }
  function packed(count) {
    const values = Array.from({ length: count }, integer);
    check(pos === bytes.length);
    return values;
  }
  return { fields, packed };
}

function record(bytes, keys) {
  const result = new Map();
  reader(bytes).fields((tag, value) => {
    if (keys.includes(tag)) {
      check(!result.has(tag));
      result.set(tag, value);
    }
  });
  return keys.map((k) => result.get(k));
}

export function blocks(bytes, cell) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  check(bytes.length >= 40 && view.getUint32(36, true) + 40 === bytes.length);
  const seen = new Set();
  reader(bytes.subarray(40)).fields((tag, block) => {
    check(tag === 1);
    const [coords, height, flags, pattern] = record(block, [1, 6, 7, 8]);
    const [a, b] = record(coords, [1, 2]);
    check(Number.isSafeInteger(a) && Number.isSafeInteger(b));
    const x = a * 4,
      z = b * 4,
      key = x + ',' + z;
    check(!seen.has(key));
    seen.add(key);
    const H = reader(height).packed(25),
      S = reader(flags).packed(25),
      P = reader(pattern).packed(16);
    check(H.every((h) => h <= 7) && S.every((v) => v === 0 || v === 1 || v === 3));
    for (let i = 0; i < 16; i++) {
      const dx = i % 4,
        dz = i >> 2,
        sw = dx + 5 * dz;
      const point = cell(x + dx, z + dz),
        corners = [sw, sw + 1, sw + 5, sw + 6];
      point.heights = corners.map((n) => H[n]);
      point.flags = corners.map((n) => S[n]);
      point.pattern = P[i];
    }
  }, 6000);
  return seen.size;
}
