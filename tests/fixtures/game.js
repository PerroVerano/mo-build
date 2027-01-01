// Synthetic game records. No game files, account headers or player exports.
const scene = 10000030;

export function gridFile(type, cells, id = scene) {
  const bytes = Buffer.alloc(48 + 4 * cells.length);
  bytes.write('BTID');
  for (const [offset, value] of [
    [4, 2],
    [8, 2],
    [12, id],
    [20, 1],
    [44, cells.length],
  ])
    bytes.writeUInt32LE(value, offset);
  for (const [offset, value] of [
    [24, 1],
    [26, type],
    [28, 400],
    [30, 200],
    [32, 50],
    [34, 40],
  ])
    bytes.writeUInt16LE(value, offset);
  for (const [i, [x, z]] of cells.entries()) {
    bytes.writeUInt16LE(x, 48 + i * 4);
    bytes.writeUInt16LE(z, 50 + i * 4);
  }
  return bytes;
}

export function blockFile(id = scene, x = 101) {
  const data = Buffer.from([
    10,
    4,
    8,
    x,
    16,
    56,
    50,
    25,
    ...Array(25).fill(2),
    58,
    25,
    ...Array(25).fill(0),
    66,
    16,
    12,
    ...Array(15).fill(0),
  ]);
  const header = Buffer.alloc(42);
  header.write('UBLK');
  header.writeUInt32LE(id, 4);
  header.writeUInt32LE(2, 8);
  header.writeUInt32LE(data.length + 2, 36);
  header[40] = 10;
  header[41] = data.length;
  return Buffer.concat([header, data]);
}

export function tileBytes(vertices,area) {
  const length = 72 + 48 + 32 + 12 + 16;
  const tile = Buffer.alloc(length + 20);
  tile.writeUInt32LE(length, 0);
  tile.write('VAND', 4);
  for (const [offset, value] of [
    [4, 16],
    [20, 1],
    [24, 4],
    [28, 1],
    [36, 2],
  ])
    tile.writeUInt32LE(value, 4 + offset);
  vertices.flat().forEach((v, i) => tile.writeFloatLE(v, 76 + 4 * i));
  const polygon = 124;
  for (let i = 0; i < 4; i++) tile.writeUInt16LE(i, polygon + i * 2);
  tile[polygon + 28] = 4;
  if(area) {
    tile.writeUInt32LE(2**area,polygon+24);
    tile[polygon+29]=area;
  }
  tile.writeUInt16LE(2, polygon + 32 + 10);
  [0, 1, 2, 0, 0, 2, 3, 0].forEach((v, i) => tile.writeUInt16LE(v, polygon + 44 + 2 * i));
  return tile;
}

// Four walkable strips leave a rectangular hole. A short fifth strip reaches
// into it at the door. Seams have different subdivisions on their two sides.
function surface(index, y, hole, plants) {
  const tiles = [];
  function rect(l, b, r, t, area) {
    tiles.push(
      tileBytes(
        [
          [l, b],
          [r, b],
          [r, t],
          [l, t],
        ].map(([x, z]) => [(x - 415.5) * 0.6, y, (z - 207.5) * 0.6]),
        area,
      ),
    );
  }
  const holes = Array.isArray(hole) ? hole : hole ? [hole] : [];
  let left = 399.5;
  if(plants) {
    const l=404.5,r=l+plants.width,b=224.5,t=b+plants.depth;
    rect(left,199.5,l,239.5);
    rect(l,199.5,r,b);
    rect(l,b,r,t,4);
    rect(l,t,r,239.5);
    left=r;
  }
  for (const { x = 407.5, z = 220.5, turn = 0, walkable = false } of holes) {
    const w = turn % 2 ? 2 : 2.5,
      d = turn % 2 ? 2.5 : 2;
    const l = x - w,
      r = x + w,
      b = z - d,
      t = z + d;
    rect(left, 199.5, l, 239.5);
    left = r;
    rect(l, 199.5, r, b);
    rect(l, t, r, 239.5);
    if (turn === 0) rect(x - 0.75, b, x + 0.75, b + 0.25);
    if (turn === 1) rect(l, z - 0.75, l + 0.25, z + 0.75);
    if (turn === 2) rect(x - 0.75, t - 0.25, x + 0.75, t);
    if (turn === 3) rect(r - 0.25, z - 0.75, r, z + 0.75);
    if (walkable) rect(x - 1, z - 1, x + 1, z + 1);
  }
  rect(left, 199.5, 449.5, 239.5);
  return navSurface(index,tiles);
}

export function navSurface(index,tiles) {
  const header = Buffer.alloc(28);
  header.writeUInt32LE(24 + tiles.reduce((n, t) => n + t.length, 0) + 136, 0);
  header.writeUInt32LE(16, 4);
  header.write('NavmeshSurface_' + index, 8);
  header.writeUInt32LE(tiles.length, 24);
  return Buffer.concat([header, ...tiles, Buffer.alloc(136)]);
}

export function navFile(id = scene, holes = [], plants) {
  const header = Buffer.alloc(20);
  header.write('NVDB');
  header.writeUInt32LE(id, 4);
  header.writeUInt32LE(2, 16);
  // Different heights ensure the second surface never supplies terrain levels.
  return Buffer.concat([header, surface(0, 1.2, holes[0],plants), surface(1, plants?1.2:2.4, holes[1],plants)]);
}

export function gameFiles(holes) {
  return {
    'SceneCache/SceneUgcCache/abcdef1234567890.cache': blockFile(),
    'Navmesh/Uid_100/navmesh_2_10000030_-333.nav': navFile(scene, holes),
    'BlockTerrainInfo/Uid_100/2_10000030_OpenArea.bin': gridFile(6, [
      [409, 210],
      [410, 210],
    ]),
    'BlockTerrainInfo/Uid_100/2_10000030_Beach.bin': gridFile(
      1,
      Array.from({ length: 50 }, (_, i) => [400 + i, 200]),
    ),
    'BlockTerrainInfo/Uid_100/2_10000030_Farmland.bin': gridFile(5, [[409, 210]]),
  };
}

export function residentialGameFiles() {
  return gameFiles([{ turn: 1 }, { turn: 1 }]);
}

// A single marked polygon spans several floor sites in both surfaces.
export function plantedGameFiles({width=3,depth=1,farm=true}={}) {
  const data=gameFiles();
  const house={x:441,z:221.5,turn:3};
  data['Navmesh/Uid_100/navmesh_2_10000030_-333.nav']=navFile(scene,[house,house],{width,depth});
  const name='BlockTerrainInfo/Uid_100/2_10000030_Farmland.bin';
  if(farm) data[name]=gridFile(5,[[405,225]]);
  else delete data[name];
  return data;
}

export function neighborhoodGameFiles() {
  const row = [
    { x: 406.5, z: 223, turn: 1 },
    { x: 415.5, z: 236, turn: 0 },
    { x: 425.5, z: 236, turn: 0 },
    { x: 441, z: 221.5, turn: 3 },
  ];
  return gameFiles([row, row]);
}
