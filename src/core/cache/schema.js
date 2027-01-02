export const scene = 10000030;
export const group = 2;
// Floor centre (x,z) maps to ((x-originX)*step, (z-originZ)*step) in NVDB.
export const navGrid = { originX: 415.5, originZ: 207.5, step: 0.6, scale: 20 };
export function islandHeader(bytes) {
  if (bytes.length < 12) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return (
    String.fromCharCode(...bytes.subarray(0, 4)) === 'UBLK' &&
    view.getUint32(4, true) === scene &&
    view.getUint32(8, true) === group
  );
}
export const layers = [
  'Beach',
  'Cliff',
  'RiverBank',
  'Fishing',
  'SeaCatchingArea',
  'Farmland',
  'OpenArea',
];
export const waterLayers = ['Fishing', 'RiverBank', 'Cliff', 'SeaCatchingArea'];
export const columns = [
  'X',
  'Z',
  'source',
  'cache_min',
  'cache_max',
  'H_SW',
  'H_SE',
  'H_NW',
  'H_NE',
  'nav_Y',
  'nav_estimate',
  'field7_SW',
  'field7_SE',
  'field7_NW',
  'field7_NE',
  'field8',
  ...layers,
];
export const cacheLimits = {
  entries: 32,
  file: 24 * 1024 * 1024,
  total: 48 * 1024 * 1024,
  zip: 32 * 1024 * 1024,
};
export function checkSizes(sizes) {
  if (
    sizes.length > cacheLimits.entries ||
    sizes.some((n) => n > cacheLimits.file) ||
    sizes.reduce((s, n) => s + n, 0) > cacheLimits.total
  )
    throw Error('缓存文件过多或过大，请只选择一座岛的地形文件');
}

// Raw files can be selected together from one folder. Directory access is
// stricter: permit only the game's known terrain folders and file names.
const gridName = new RegExp('^(?:[0-9]+_[0-9]+_)?(?:' + layers.join('|') + ')[.]bin$', 'i');
export function isCacheName(name) {
  return !name.startsWith('.') && (/\.(?:cache|nav)$/i.test(name) || gridName.test(name));
}

export function gamePath(relative) {
  const parts = relative.split('/');
  if (parts.length !== 3) return false;
  const [dir, profile, file] = parts;
  if (dir === 'SceneCache')
    return profile === 'SceneUgcCache' && /^[a-f0-9]{16}[.]cache$/i.test(file);
  if (!/^Uid_[0-9]+$/i.test(profile)) return false;
  const prefix = group + '_' + scene + '_';
  if (dir === 'BlockTerrainInfo') return file.startsWith(prefix) && gridName.test(file);
  const navPrefix = 'navmesh_' + prefix;
  return (
    dir === 'Navmesh' &&
    file.toLowerCase().startsWith(navPrefix) &&
    /^-?\d+\.nav$/i.test(file.slice(navPrefix.length))
  );
}

export function checkSelection(entries) {
  if (!entries.length) throw Error('未找到地形缓存，请选择同一座岛的地形文件或 ZIP');
  checkSizes(entries.map((e) => e.size));
  const profiles = new Set();
  for (const { path } of entries) {
    const profile = path.match(/(?:^|\/)(Uid_\d+)\//i)?.[1];
    if (profile) profiles.add(profile.toLowerCase());
  }
  if (profiles.size > 1) throw Error('发现不同玩家的地形目录，请手动选择同一座岛的缓存文件或 ZIP');
}
