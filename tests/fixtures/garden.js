// An invented, self-contained island for both the reader and the UI. The
// sparse surfaces only cover the sites under test. No captured game data.
import {blockFile,gameFiles,gridFile,navFile,navSurface,tileBytes} from './game.js';

const plots = [[400,214],[406,214],[400,208],[406,208]];
const river=(x,z)=>x>=438 && x<=441 && z>=203 && z<=226;
const height=(x,z)=>x>=399 && x<=412 && z>=222 && z<=234 ? 3:2;
const radius=(x,z)=>Math.hypot((x-423)/31,(z-218)/26);
function paving(x,z) {
  for(const [l,t] of plots) {
    const u=x-l,v=t-z;
    if(u>=-1 && u<=4 && v>=-1 && v<=4 && (u===-1 || u===4 || v===-1 || v===4)) return 12;
  }
  if(z===211 && x>=410 && x<=445 && !river(x,z)) return 12;
  if(x===444 && z>=210 && z<=225) return 12;
  if((x===412 || x===435) && z>=204 && z<=233) return 37;
  if((z===204 || z===233) && x>=412 && x<=435) return 37;
  return 0;
}

function blocks(pillar,notch){
  const base=blockFile().subarray(0,40);
  const out=[];
  for(let x=392;x<=452;x+=4) for(let z=192;z<=244;z+=4) {
    if(radius(x+2,z+2)>1.05) continue;
    const samples=fn=>Array.from({length:25},(_,i)=>fn(x+i%5,z+Math.floor(i/5)-1));
    const flags=samples((u,v)=>radius(u,v)>0.97?3:Number(river(u,v)));
    const pattern=Array.from({length:16},(_,i)=>paving(x+i%4,z+Math.floor(i/4)));
    const levels=samples((u,v)=>{
      if(pillar && u===409 && v===218) return 3;
      if(notch && u>=404 && u<=405 && v>=216 && v<=217 && (u===404 || v===216)) return 3;
      return height(u,v);
    });
    const block=Buffer.from([10,4,8,x/4,16,z/4,50,25,...levels,58,25,...flags,66,16,...pattern]);
    out.push(Buffer.from([10,block.length]),block);
  }
  const data=Buffer.concat([base,...out]);
  data.writeUInt32LE(data.length-40,36);
  return data;
}
function garden(side,pillar,notch,incline) {
  const tiles=[];
  function quad(points,level=2,area=3) {
    tiles.push(tileBytes(points.map(([x,z])=>[(x-415.5)*0.6,level*0.6,(z-207.5)*0.6]),area));
  }
  const rect=(x,z,w,d,h,area)=>quad([[x,z],[x+w,z],[x+w,z+d],[x,z+d]],h,area);
  if(incline) {
    // A northbound slope to the plateau. Unlike a stepped test height
    // array, this passes through the binary reader and triangle sampler.
    rect(404.5,218.5,1,1,2);
    rect(404.5,221.5,1,1,3);
    // The split version leaves both centre samples uncovered. Its two
    // quarter-tile offsets can still be measured independently.
    const strips=incline===true?[[404.5,405.5]]:[[404.5,404.875],[405.125,405.5]];
    if(incline!=='single' || !side) for(const [l,r] of strips){
      const ramp=[[l,219.5,2],[r,219.5,2],[r,221.5,3],[l,221.5,3]];
      tiles.push(tileBytes(ramp.map(([x,z,h])=>[(x-415.5)*0.6,h*0.6,(z-207.5)*0.6]),3));
    }
    if(incline==='blocked') rect(404.9,219.75,.2,.5,4);
  }
  if(pillar) {
    // A one-cell summit and the surrounding lower walkable ring on each mesh.
    const local=points=>points.map(([u,v])=>[408.5+u/12,218.5+v/12]);
    const diamond=r=>[[0,r],[r,0],[0,-r],[-r,0]];
    const round=pillar==='arc';
    quad(local(round ? [[-3,3],[3,3],[3,-3],[-3,-3]] : diamond(2)),3);
    const inner=diamond((round ? 14 : 11)+side),outer=diamond(20);
    for(let j=0;j<4;j++)
      quad(local([inner.at(j-1),inner[j],outer[j],outer.at(j-1)]));
  }
  if(notch) {
    // Look south-west from the low tile (405,217) toward the high owner.
    const point=(t,s)=>[404.5-(t+s)/12,217.5-(t-s)/12];
    const strip=(a,b,h)=>quad([point(a,-5),point(a,5),point(b,5),point(b,-5)],h);
    strip(0,-5,2);
    if(!side || notch!=='partial') strip(5+side,11,3);
  }
  for(const [l,t] of plots) for(let u=0;u<4;u++) for(let v=0;v<4;v++) {
    if((u+v)%2===0 || (l===400 && t===208 && u===0 && v===3))
      rect(l+u-0.5,t-v-0.5,1,1,2,4);
  }
  rect(436.5,210.5,6,1,2);
  rect(437.5,211.5,4,1,1);
  rect(437.5,209.5,4,1,1);
  quad([[436.5,225.5],[438.5,227.5],[440.5,227.5],[440.5,225.5]]);
  const octagon=(r,a)=>[[a,r],[-a,r],[-r,a],[-r,-a],[-a,-r],[a,-r],[r,-a],[r,a]];
  for(const [x,z] of [[402,225],[407,225],[403,229],[408,229],[414,236],[425,236],[437,228],[445,218],[422,200],[430,199]]) {
    const ring=octagon(9+side,4),outer=octagon(18,8).map(([u,v])=>[u,v+4]);
    for(let i=0;i<ring.length;i++) quad([outer.at(i-1),outer[i],ring[i],ring.at(i-1)]
      .map(([u,v])=>[x+u/12,z+v/12]),height(x,z));
  }
  return navSurface(side,tiles);
}
export function gardenFiles({pillar,notch,incline}={}) {
  const files=gameFiles();
  const path=ext=>Object.keys(files).find(key=>key.endsWith(ext));
  files[path('.nav')]=Buffer.concat([navFile().subarray(0,20),garden(0,pillar,notch,incline),garden(1,pillar,notch,incline)]);
  files[path('.cache')]=blocks(pillar,notch);
  files[path('Beach.bin')]=gridFile(1,[[421,200]]);
  files[path('Farmland.bin')]=gridFile(5,[[404,219],[405,219],[406,219]]);
  files['BlockTerrainInfo/Uid_100/2_10000030_RiverBank.bin']=gridFile(100,[[437,211],[442,211]]);
  return files;
}
