// Smaller and off-centre relative to V2. The SE corner of the island is
// beach, and an enclosed gap must not become an extra lake or a sea cell.
export const header =
  'X,Z,source,cache_min,cache_max,H_SW,H_SE,H_NW,H_NE,nav_Y,nav_estimate,field7_SW,field7_SE,field7_NW,field7_NE,field8,Beach,Cliff,RiverBank,Fishing,SeaCatchingArea,Farmland,OpenArea';
export function terrainFile({ramp=false}={}) {
  const lines = [header, '425,241,nav,,,,,,,-0.6,-1,,,,,,0,0,0,0,1,0,0'];
  for (let x = 400; x <= 449; x++)
    for (let z = 200; z <= 239; z++) {
      if (x === 409 && z === 209) continue;
      if(ramp && x>=402 && x<416 && z>=209 && z<=217) {
        // A dry plateau with just one traversable east-facing incline.
        // The adjacent rows have the same cliff but no fractional samples.
        const lo=x<409?2:3,hi=x<408?2:3;
        const h=z===213 && x>=405 && x<=408?[2,2.25,2.75,3][x-405]:lo;
        lines.push([x,z,lo===hi?'flat':'edge',lo,hi,lo,hi,lo,hi,h*0.6,Math.round(h),0,0,0,0,0,0,0,0,0,0,0,1].join(','));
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
