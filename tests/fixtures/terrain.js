// Smaller and off-centre relative to V2. The SE corner of the island is
// beach, and an enclosed gap must not become an extra lake or a sea cell.
export const header =
  'X,Z,source,cache_min,cache_max,H_SW,H_SE,H_NW,H_NE,nav_Y,nav_estimate,field7_SW,field7_SE,field7_NW,field7_NE,field8,Beach,Cliff,RiverBank,Fishing,SeaCatchingArea,Farmland,OpenArea';
export function terrainFile({ramp=false,missing,lanes=1}={}) {
  const lines = [header, '425,241,nav,,,,,,,-0.6,-1,,,,,,0,0,0,0,1,0,0'];
  for (let x = 400; x <= 449; x++)
    for (let z = 200; z <= 239; z++) {
      if (x === 409 && z === 209) continue;
      if(ramp && x>=402 && x<416 && z>=209 && z<=217) {
        // The same dry cliff continues on both sides of the sampled slope.
        const lo=x<409?2:3,hi=x<408?2:3;
        const h=z>=213 && z<213+lanes && x>=405 && x<=408?[2,2.25,2.75,3][x-405]:lo;
        const gap=z===213 && x-405===missing;
        lines.push([x,z,lo===hi?'flat':'edge',lo,hi,lo,hi,lo,hi,gap?null:h*0.6,gap?null:Math.round(h),0,0,0,0,0,0,0,0,0,0,0,1].join(','));
      }else if (z === 237 && (x === 401 || x === 402)) {
        const paving = x === 401 ? 12 : 0;
        const farmland = x === 402 ? 1 : 0;
        lines.push(
          [
            x,
            z,
            'flat',
            2,
            2,
            2,
            2,
            2,
            2,
            1.2,
            2,
            0,
            0,
            0,
            0,
            paving,
            0,
            0,
            0,
            0,
            0,
            farmland,
            1,
          ].join(','),
        );
      } else if (x === 439 && z === 229) {
        lines.push('439,229,edge,0,3,0,1,2,3,,,1,0,0,0,0,0,0,0,0,0,0,0');
      } else {
        const beach = z === 200 || (z === 239 && x === 449);
        lines.push(
          [
            x,
            z,
            'nav',
            '',
            '',
            '',
            '',
            '',
            '',
            beach ? 0 : 1.2,
            beach ? 0 : 2,
            '',
            '',
            '',
            '',
            '',
            +beach,
            0,
            0,
            0,
            0,
            0,
            0,
          ].join(','),
        );
      }
    }
  return lines.join('\n');
}

// Four independently selectable strips on an invented river with measured
// corners. Leave both rails of the raised strip out of the navigation mesh.
export function bridgeSurveyFile() {
  return terrainFile()
    .split('\n')
    .map((line) => {
      const [x, z] = line.split(',', 2).map(Number);
      if (!(x >= 402 && x <= 411 && z >= 210 && z <= 224)) return line;
      const river = (u) => Number(u >= 405 && u <= 409);
      const n = x - 404;
      const across = n >= 0 && n <= 5;
      const lane = [217, 214, 213].includes(z);
      const bank = Number(n === 0 || n === 5);
      const h = !across
        ? 2
        : z === 221
          ? [2.4, 2.64, 2.62, 2.62, 2.61, 2.35][n]
          : Math.abs(z - 221) === 1
            ? null
            : lane
              ? 2.04
              : 1;
      return [
        x,
        z,
        'flat',
        2,
        2,
        2,
        2,
        2,
        2,
        h === null ? null : h * 0.6,
        h === null ? null : Math.round(h),
        river(x),
        river(x + 1),
        river(x),
        river(x + 1),
        0,
        0,
        0,
        bank,
        0,
        0,
        0,
        1,
      ].join(',');
    })
    .join('\n');
}
