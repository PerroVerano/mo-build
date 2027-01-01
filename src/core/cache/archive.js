import { inflateSync } from 'fflate';
import { cacheLimits, checkSelection, isCacheName } from './schema.js';

function check(ok) {
  if (!ok) throw Error('缓存 ZIP 的格式、长度或校验值有误，请重新压缩');
}

const crcTable = Uint32Array.from({ length: 256 }, (_, v) => {
  for (let i = 0; i < 8; i++) v = (v >>> 1) ^ (v & 1 ? 0xedb88320 : 0);
  return v;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = (c >>> 8) ^ crcTable[(c ^ b) & 255];
  return (c ^ 0xffffffff) >>> 0;
}

// Read only selected entries from a single-volume ZIP. Parse the central
// directory first so limits apply before any inflation, even for duplicate names.
export function cacheArchive(bytes) {
  check(bytes.length >= 22 && bytes.length <= cacheLimits.zip);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u = (pos) => v.getUint32(pos, true),
    h = (pos) => v.getUint16(pos, true);
  let end = bytes.length - 22;
  while (
    end >= 0 &&
    bytes.length - end <= 65557 &&
    (u(end) !== 0x06054b50 || end + 22 + h(end + 20) !== bytes.length)
  )
    end--;
  check(end >= 0 && bytes.length - end <= 65557 && u(end) === 0x06054b50 && u(end + 4) === 0);
  const count = h(end + 10),
    start = u(end + 16);
  check(h(end + 8) === count && count <= 512 && start + u(end + 12) === end);
  const entries = [],
    decoder = new TextDecoder();
  let pos = start;
  for (let i = 0; i < count; i++) {
    check(pos + 46 <= end && u(pos) === 0x02014b50);
    const file = pos,
      nameLength = h(file + 28);
    pos += 46 + nameLength + h(file + 30) + h(file + 32);
    check(pos <= end && nameLength <= 4096);
    const name = bytes.subarray(file + 46, file + 46 + nameLength);
    const path = decoder.decode(name).replaceAll('\\', '/');
    check(!/^(?:\/|[a-z]:)|(?:^|\/)\.\.(?:\/|$)|\0/i.test(path));
    if (/(?:^|\/)__MACOSX\//.test(path) || !isCacheName(path.split('/').at(-1))) continue;
    const flags = h(file + 8),
      method = h(file + 10),
      compressed = u(file + 20),
      size = u(file + 24),
      local = u(file + 42);
    if (flags & 1 || ![0, 8].includes(method))
      throw Error('请使用普通 ZIP，取消加密并选择存储或 Deflate 压缩');
    check(
      local + 30 <= start &&
        u(local) === 0x04034b50 &&
        h(local + 6) === flags &&
        h(local + 8) === method &&
        h(local + 26) === nameLength,
    );
    const offset = local + 30 + nameLength + h(local + 28);
    check(offset + compressed <= start && name.every((b, k) => b === bytes[local + 30 + k]));
    entries.push({ path, size, method, offset, compressed, crc: u(file + 16) });
  }
  check(pos === end);
  checkSelection(entries);
  const buffers = entries.map(({ size, method, offset, compressed, crc }) => {
    const data = bytes.subarray(offset, offset + compressed);
    let raw = data;
    if (method === 8) {
      // An extra byte lets us reject streams longer than their declared size.
      try {
        raw = inflateSync(data, { out: new Uint8Array(size + 1) });
      } catch {
        throw Error('缓存 ZIP 解压失败，请重新压缩');
      }
    }
    check(raw.length === size && crc32(raw) === crc);
    return raw;
  });
  return { entries, buffers };
}
