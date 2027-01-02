import { corners } from '../../core/corners.js';
import { trimDirection } from '../stroke.js';
import { positioned, FLOOR_OFFSET, gridShift, civicPaving } from '../../core/grid.js';
import { palette, levels, W, H } from '../../core/island.js';
import {
  surfaces,
  floorKind,
  roadCorner,
  referenceFloor,
  referenceRoads,
} from '../../core/construction.js';
import { isStructure, structureCenter } from '../../core/structures.js';
import { addStructureMesh, structureScene } from '../structure-model.js';
import { addItemMesh } from '../item-model.js';
import { markColors, markZoom } from '../height-marks.js';
import { circlePen } from '../circle/tool.js';
import { nearPlane } from '../overlay.js';
import { bedMaterial, riverDepth, waterMaterial } from './water.js';
import { createWaterPass, waterShader } from './water-pass.js';
const rgb = (hex) =>
  'vec3(' +
  hex
    .slice(1)
    .match(/../g)
    .map((c) => (parseInt(c, 16) / 255).toFixed(4))
    .join(',') +
  ')';
const vert = `#version 300 es
precision highp float;
in vec4 position;
in vec4 info;
uniform vec4 view,angle;
uniform vec3 scale;
out vec3 world;
// Sample the bank masks inside the covered water tile. Derivatives for
// lighting and grid lines still need the regular pixel-centre coordinates.
centroid out vec2 waterXZ;
out float light;
flat out vec4 tag;
void main(){
 world=position.xyz;waterXZ=position.xz;light=position.w;tag=info;
 vec3 q=world-view.xyz;
 vec2 r=vec2(dot(q.xz,vec2(angle.x,-angle.y)),dot(q.xz,angle.yx));
 float y=q.y*view.w+(info.x==-2.?position.w:0.);
 float depth=r.y*angle.w-y*angle.z;
 float w=1.+depth*scale.z;
 // Infinite far plane in perspective. Clip at w = nearPlane, and let
 // the GPU interpolate world positions and lighting in perspective.
 float z=scale.z>0.?w-${2 * nearPlane}:depth/3000.;
 // Bias the water curtain towards the eye. Moving the backing away
 // instead would expose a thin line of the upstream bed across the fall.
 if(info.x==${waterMaterial}.&&info.y>0.)z-=.000002*w;
 gl_Position=vec4(r.x*scale.x,(r.y*angle.z+y*angle.w)*scale.y,z,w);
}`;
const frag = `#version 300 es
precision highp float;
precision highp int;
in vec3 world;
centroid in vec2 waterXZ;
in float light;
flat in vec4 tag;
uniform sampler2D coast;
uniform highp usampler2D floorMap, boundaryMap;
uniform bool showBoundary;
uniform int referenceGrid;
uniform bool heightMarks;
uniform float centerScale;
const vec2 floorOrigin=vec2(${FLOOR_OFFSET},-${FLOOR_OFFSET});
uniform vec4 opts;
uniform vec4 plaza, centre;
bool paved(vec2 p, vec4 box){
 return all(greaterThanEqual(p,box.xy)) && all(lessThan(p,box.zw));
}
uniform vec2 pick;
uniform vec4 brush;
uniform vec2 quadrant;
out vec4 outputColor;
float hash(vec2 p){
 vec3 p3=fract(p.xyx*.1031);p3+=dot(p3,p3.yzx+33.33);
 return fract((p3.x+p3.y)*p3.z);
}
float noise(vec2 p){
 vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float line(float v,float w,float aa){return 1.-smoothstep(w,w+aa,abs(v));}
vec3 wave(vec2 p,float d,float aa){
 float n=noise(p*.13);
 vec3 c=mix(vec3(.48,.875,.858),vec3(.24,.68,.81),smoothstep(0.,27.,d+2.*n));
 c+=.04*(n-.5)+.024*(noise(p*.45)-.5);
 float t=d+.55*(noise(p*.6)-.5);
 c=mix(c,vec3(.83,1.,.93),.38*(1.-smoothstep(.0,4.,t)));
 c=mix(c,vec3(.97,1.,.96),.88*line(t-.74,.12,aa+.12)+.42*line(t-2.25,.055,aa+.12)+.24*line(t-4.7,.05,aa+.09));
 vec2 uv=p/vec2(6.,3.4);uv.x+=floor(uv.y)*.49;
 vec2 f=fract(uv)-.5;float r=hash(floor(uv));
 float glint=line(f.y-.034*cos(f.x*23.)-.46*(r-.5),.007,.024+aa*.18)*(1.-smoothstep(.02,.16,abs(f.x)))*smoothstep(.47,.84,r);
 return c+vec3(.43,.32,.23)*glint;
}
${waterShader}
bool cutAway(vec2 p,float corner){
 if(corner==0.)return false;
 bool curved=corner>4.;
 float d=curved?corner-4.:corner;
 vec2 dir=vec2(d==1.||d==4.?-1.:1.,d<3.?1.:-1.);
 vec2 q=(fract(p)-.5)*dir+.5;
 return curved?dot(q,q)>1.:q.x+q.y>1.;
}
vec3 ramp(float h){
 ${levels.map((v, i) => (i === 7 ? '' : 'if(h<' + i + '.5)') + 'return ' + rgb(v) + ';').join('\n')}
}
void main(){
 if(tag.x==-2.){outputColor=vec4(tag.yzw,1.);return;}
 float tileSize=centerScale*gl_FragCoord.w;
 vec2 p=world.xz+vec2(420,220);
 float aa=clamp(max(fwidth(p.x),fwidth(p.y)),.003,.6);
 float k=tag.x,side=tag.y,h=tag.z;
 if(k==${bedMaterial}.){
  if(opts.x!=0.)discard;
  outputColor=vec4(riverbed(p,side,aa),1.);return;
 }
 if(k<0.){
  float d=texture(coast,(world.xz+128.)/256.).r*31.875;
  vec3 sea=wave(p,d,aa);
  float haze=(1.-smoothstep(.0,.32,gl_FragCoord.w))*smoothstep(8.,26.,d);
  outputColor=vec4(mix(sea,vec3(.73,.91,.96),haze),1.);return;
 }
 // Snapping and guides follow the active tool. Materials stay in world space.
 vec2 grid=p-vec2(opts.w,-opts.w);
 vec2 cell=floor(grid);
 vec2 near=abs(fract(grid)-.5);
 float gridEdge=.5-max(near.x,near.y);
 // Match the surface and four-direction masks in meshBlock.
 int surface=int(k);
 int drops=(surface>>6)&15;
 int incoming=(surface>>10)&15;
 bool water=(surface&${waterMaterial})!=0;
 k=float(surface&31);
 float bank=water?k:0.;
 if(side>0.&&water&&opts.x==0.){
   float across=side==1.||side==3.?p.x:p.y;
   float depth=max(0.,h-${riverDepth}-world.y);
   outputColor=vec4(waterfall(across,depth,max(0.,world.y-tag.w)),1.);
   return;
 }
 float finish=0.,stamp=0.;
 if(water)k=9.;
 // The shared support row contains two paving halves. Protected grass
 // must not pick up a floor texture from below the civic lots.
 else if(k==20.||k==21.) k=paved(p,plaza)?20.:(paved(p,centre)?21.:0.);
 else if(k<20.&&side==0.){
  // One terrain quad touches up to four floor texels.
  vec2 fp=p-floorOrigin;
  ivec2 uv=ivec2(floor(fp.x)-321.,311.-ceil(fp.y));
  if(all(greaterThanEqual(uv,ivec2(0)))&&all(lessThan(uv,textureSize(floorMap,0)))){
   vec4 t=vec4(texelFetch(floorMap,uv,0));
   float kind=mod(t.r,16.), originalFloor=floor(t.r/16.);
   finish=t.g;stamp=t.b;
   if(cutAway(fp,mod(t.a,16.))){kind=floor(t.a/16.);finish=0.;stamp=0.;}
   if(kind>0.)k=6.+kind;
   else if(originalFloor>1.){k=7.;finish=originalFloor-1.;}
   else if(originalFloor==1.)k=1.;
   if(kind>0.||stamp>0.||originalFloor>0.)p=fp;
  }
 }
 vec2 local=fract(p)-.5;
 vec2 g=abs(local);
 float edge=.5-max(g.x,g.y);
 float rnd=hash(floor(p));
 vec3 c=ramp(h);
 float varg=.05*(noise(p*.36)-.5)+.025*(rnd-.5);
 if(opts.x==0.){
  if(k>=20.){
   c=k==20.?vec3(.87,.90,.93):vec3(.62,.69,.78);
   c-=.10*line(fract((p.x+p.y)*.64)-.5,.06,aa);
  }else if(k>=7.){
   ${palette
     .slice(1)
     .map(([, v], i) => 'if(k==' + (7 + i) + '.)c=' + rgb(v) + ';')
     .join('\n')}
   if(k==7.&&finish>0.){
    ${surfaces
      .slice(1)
      .map(([, v], i) => 'if(finish==' + (i + 1) + '.)c=' + rgb(v) + ';')
      .join('\n')}
    vec2 tile=p*vec2(1.,2.);
    tile.x+=.5*mod(floor(tile.y),2.);
    if(finish==5.)tile=p*2.;
    if(finish==7.)tile=p*vec2(4.,1.);
    if(finish==2.||finish==8.)tile=vec2(p.x+p.y,p.x-p.y);
    if(finish==9.)tile+=.42*vec2(noise(p*4.),noise(p*3.));
    if(finish==1.||finish==6.)c+=.055*(noise(p*6.)-.5);
    else {
     vec2 f=abs(fract(tile)-.5);
     c+=.086*(hash(floor(tile))-.5);
     c-=.116*line(.5-max(f.x,f.y),.024,.035+aa)*(1.-smoothstep(.08,.35,aa));
    }
    if(finish==3.)c=mix(c,vec3(.73,.89,.39),1.-smoothstep(.085,.1+aa,length(g-.345)));
   }else if(k==7.||k==8.){
    vec2 tile=p*(k==7.?2.:1.);
    if(k==7.)tile.x+=.5*mod(floor(tile.y),2.);
    vec2 f=abs(fract(tile)-.5);
    c+=.09*(hash(floor(tile))-.5);
    c-=.12*line(.5-max(f.x,f.y),.027,.04+aa)*(1.-smoothstep(.06,.33,aa));
   }else if(k==9.){
     if(h>=2.)c=vec3(.28,.79,.72);
     c=mix(c,wave(p,16.,aa),.36);
   }
   else if(k==11.){
    float flower=length(g);
    c=mix(c,vec3(.98,.91,.62),1.-smoothstep(.11,.18+aa,flower));
   }else if(k==12.){
    c-=.16*line(edge,.04,aa);
    c=mix(c,vec3(.60,.82,.32),1.-smoothstep(.17,.21+aa,length(g)));
   }else if(k==13.)c+=.05*(rnd-.5)+.045*cos(6.28*length(g));
   else if(k==16.)c-=.13*line(fract(p.y*2.)-.5,.05,aa);
  }else if(k==1.){
   c=vec3(.56,.319,.17)+.09*rnd;
   c+=.15*line(edge,.03,aa);
   float leaf=length((g-vec2(.13,.03))*vec2(1.,1.5));
   c=mix(c,vec3(.54,.785,.24),1.-smoothstep(.092,.14+aa*.5,leaf));
  }else if(k==2.)c=vec3(.987,.838,.534)+.05*noise(p*.2);
  else if(k==3.)c=wave(p,9.5,aa)*vec3(.68,.94,1.08);
 }
 if(side>0.){
  vec3 rock=mix(vec3(.63,.408,.26),vec3(.946,.771,.51),smoothstep(0.,1.,light*.94));
  float depth=h-world.y;
  if(opts.x==0.){
   if(k==2.)rock=vec3(.86,.69,.42);
   rock*=.88+.1*smoothstep(.1,.16,fract(depth))+.04*sin(depth*9.);
   c=mix(c,rock,smoothstep(.085,.15,depth));
  }
  // Curved walls interpolate the lighting of the two adjoining faces.
  const float wallLight[5]=float[5](.92,.76,.98,.84,.92);
  int i=int(side)-1;
  c*=mix(wallLight[i],wallLight[i+1],fract(side));
 }else{
  bool riverTop=opts.x==0.&&(k==3.||k==9.);
  if(riverTop)c=river(c,world.xz+vec2(420,220),aa,surface>>14,bank,drops,incoming);
  // Keep the protected paving flat under its diagonal hatching. The
  // adjoining half-tile turf retains the normal terrain variation.
  else if(k<20.)c+=varg;
  if(stamp>0.&&opts.x==0.){
    float a=atan(local.y,local.x);
    float r=length(local);
    float dist=r-.28-.09*cos(5.*a);
    vec3 ink=vec3(.96,.45,.61);
    if(stamp==2.){ink=vec3(.26,.64,.22);dist=r-.27-.1*cos(4.*a);}
    if(stamp==3.){ink=vec3(.99,.79,.14);dist=r-.27-.13*sin(5.*a);}
    if(stamp==4.){ink=vec3(.60,.38,.25);dist=min(length(local+vec2(0.,.12))-.2,min(length(vec2(g.x-.26,local.y-.09))-.09,length(vec2(g.x-.095,local.y-.26))-.09));}
    if(stamp==5.){ink=vec3(.54,.61,.67);dist=min(length(local+.15)-.21,length(local-.14)-.17);}
    if(stamp==6.){ink=vec3(.84,.54,.29);dist=length(vec2(local.x+local.y,2.*(local.x-local.y)))-.52;}
    if(stamp==7.){
      ink=vec3(.98,.32,.54);
      float t=abs(mod(a-1.5707963+.6283185,1.256637)-.6283185);
      dist=r*(cos(t)+2.72*sin(t))-.422;
      c=mix(c,vec3(1.,.96,.94),1.-smoothstep(.06-aa,.09+aa,dist));
    }
    c=mix(c,ink,1.-smoothstep(-aa,.01+aa,dist));
    if(stamp==1.)c=mix(c,vec3(1.,.92,.58),1.-smoothstep(.07,.12+aa,r));
  }
  if(k>=20.&&opts.x==1.)c=mix(c,vec3(.23,.30,.38),.38*line(fract((p.x+p.y)*.64)-.5,.08,aa));
  if(opts.y==1.){
   // Keep the minor guide secondary at any zoom. Widen the crossings
   // at close range so a floor centre reads clearly on patterned roads.
   float zoom=smoothstep(16.,70.,tileSize);
   vec3 ink=vec3(.075,.20,.235);
   // In perspective a hard cutoff slices straight across flat ground.
   float guideFade=smoothstep(12.,22.,tileSize);
   if(referenceGrid>0&&guideFade>0.){
    float alt=min(near.x,near.y);
    float dash=referenceGrid==2?1.:step(.5,fract((near.x<near.y?grid.y:grid.x)*max(4.,floor(centerScale/7.))));
    c=mix(c,ink,(riverTop?.13:.195)*guideFade*dash*line(alt,.24/tileSize,aa));
   }
   float joint=1.-smoothstep(0.,.095,.5-min(near.x,near.y));
   float width=(.23+.22*zoom)/tileSize+.034*zoom*joint*joint;
   float opacity=(.265+.135*zoom)*(1.-smoothstep(.08,.35,aa));
   c=mix(c,ink,(riverTop?.68:1.)*opacity*line(gridEdge,width,aa));
  }
  // Sample the active grid, independent of the paving texture. Keeping the
  // stripe on the inside face makes it follow cliffs and respect occlusion.
  if(showBoundary){
   ivec2 uv=ivec2(cell.x-321.,310.-cell.y);
   if(all(greaterThanEqual(uv,ivec2(0)))&&all(lessThan(uv,textureSize(boundaryMap,0)))){
    uint mask=texelFetch(boundaryMap,uv,0).r;
    if(mask!=0u){
     vec2 f=fract(grid);
     float dx=min((mask&1u)!=0u?f.x:1.,(mask&2u)!=0u?1.-f.x:1.);
     float dz=min((mask&4u)!=0u?1.-f.y:1.,(mask&8u)!=0u?f.y:1.);
     float d=min(dx,dz);
     float period=max(1.,floor(centerScale/28.+.5));
     float phase=abs(fract((dx<dz?f.y:f.x)*period+.5)-.5);
     float dash=centerScale<9.?1.:1.-smoothstep(.27,.33,phase);
     float width=clamp(.06*tileSize,1.5,4.)/tileSize;
     c=mix(c,vec3(.35,.26,.11),.8*dash*line(d,width+1./tileSize,aa));
     c=mix(c,vec3(1.,.86,.31),dash*line(d,width,aa));
    }
   }
  }
  float mark=floor(tag.w/2.);
  if(heightMarks&&mark>0.&&tileSize>=${markZoom}.){
   // p may have switched to a floor texel. Keep these marks on terrain.
   vec2 offset=abs(fract(world.xz)-vec2(.2,.8));
   float dist=mark==1.?length(offset):(offset.x+offset.y)/1.28;
   float r=min(.085,3./tileSize);
   float outline=min(.0325,.9/tileSize);
   c=mix(c,vec3(1.),1.-smoothstep(r+outline-aa*.5,r+outline+aa*.5,dist));
   c=mix(c,mark==1.?${rgb(markColors[1])}:${rgb(markColors[2])},1.-smoothstep(r-aa*.5,r+aa*.5,dist));
  }
  if(opts.z>0.&&cell.x>=brush.x&&cell.x<=brush.y&&cell.y>=brush.z&&cell.y<=brush.w){
   vec3 accent=mod(tag.w,2.)==0.||opts.z==3.?vec3(1.,.18,.12):opts.z==2.?vec3(1.,.53,.22):vec3(.01,.86,.81);
   vec2 offset=(fract(grid)-.5)*quadrant;
   if(min(offset.x,offset.y)>=0.){
    float border=quadrant.x==0.?gridEdge:min(gridEdge,min(offset.x,offset.y));
    c=mix(c,accent,.30+.70*line(border,clamp(2./tileSize,.014,.068),aa));
   }
  }else if(all(equal(pick,cell)))c=mix(c,vec3(1.,.93,.36),.35+.6*line(gridEdge,.035,aa));
 }
 c*=light;
 outputColor=vec4(c,1.);
}`;

export function initGL({
  canvas,
  cam,
  view,
  mesh,
  $,
  footprint,
  sheet,
  state,
  island,
  problem,
  boundary,
}) {
  const { blocks, coastDistances, meshBlock } = mesh;
  const gl = canvas.getContext('webgl2', {
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) throw Error('无法打开 3D 视图。请检查 WebGL 2 和硬件加速是否可用。');
  const program = gl.createProgram();
  for (let [type, source] of [
    [gl.VERTEX_SHADER, vert],
    [gl.FRAGMENT_SHADER, frag],
  ]) {
    let shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const parts = Array.from({ length: blocks + 3 }, () => {
    const vao = gl.createVertexArray(),
      buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    for (let [name, off] of [
      ['position', 0],
      ['info', 16],
    ]) {
      const a = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, 4, gl.FLOAT, false, 32, off);
    }
    return { vao, buf, count: 0 };
  });
  const brush = gl.getUniformLocation(program, 'brush');
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);

  for (let k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  for (let k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  const loc = (k) => gl.getUniformLocation(program, k),
    viewUniform = loc('view'),
    angle = loc('angle'),
    scale = loc('scale'),
    opts = loc('opts'),
    plaza = loc('plaza'),
    centre = loc('centre'),
    quadrant = loc('quadrant'),
    pick = loc('pick'),
    guide = loc('referenceGrid'),
    markers = loc('heightMarks'),
    showBoundary = loc('showBoundary'),
    centerScale = loc('centerScale');
  const floorTexture = gl.createTexture();
  const floorPixels = new Uint8Array(W * H * 4);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, floorTexture);
  gl.uniform1i(loc('floorMap'), 1);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8UI, W, H);
  const boundaryTexture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, boundaryTexture);
  gl.uniform1i(loc('boundaryMap'), 2);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8UI, W, H);
  const waterPass = createWaterPass(gl, loc, parts, view, state, render);
  let currentEdges;
  function updateBoundary() {
    const active = !!view.action && !view.exporting && !state.review && !state.draft;
    gl.uniform1i(showBoundary, Number(active));
    if (!active) return;
    const edges = boundary();
    if (currentEdges === edges) return;
    gl.activeTexture(gl.TEXTURE2);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RED_INTEGER, gl.UNSIGNED_BYTE, edges);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.activeTexture(gl.TEXTURE0);
    currentEdges = edges;
  }
  const crossingHints = [];
  function updateFloor() {
    crossingHints.length = 0;
    const page = sheet(),
      ref = $('original').checked;
    for (let i = 0; i < W * H; i++) {
      const off = i * 4;
      // The high nibble stores 0 for none, 1 for farm, 1 + finish for an old road.
      let original = ref ? referenceFloor(page, island.shapes, i) : 0;
      const kind = floorKind(page, i);
      if (kind === 10) crossingHints.push({ x: 321 + (i % W), z: 310 - Math.floor(i / W) });
      if (original) {
        const h = island.shapes[3 * i + 2];
        if ([1, W, W + 1].some((j) => island.shapes[3 * (i + j) + 2] !== h)) original = 0;
      }
      const base = original > 1 ? 1 + referenceRoads[original].finish : original;
      floorPixels[off] = (kind === 10 ? 0 : kind) | (base << 4);
      floorPixels[off + 1] = page.paving[i];
      floorPixels[off + 2] = page.stamp[i];
      floorPixels[off + 3] =
        roadCorner(page, island.shapes, ref, i) | ((page.under[i] === 10 ? 0 : page.under[i]) << 4);
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, floorPixels);
    gl.activeTexture(gl.TEXTURE0);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  function upload(id, data) {
    const part = parts[id];
    part.count = data.length / 8;
    gl.bindBuffer(gl.ARRAY_BUFFER, part.buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  }
  let ghostKey = '';
  let omitted;
  function updateItems(selection) {
    omitted = selection;
    const items = sheet().items;
    upload(
      blocks,
      addItemMesh(selection ? items.filter((_, i) => !selection.has(i)) : items, mesh.height),
    );
  }
  let hiddenStructure;
  function updateStructures(omit) {
    hiddenStructure = omit;
    const { models, invalid } = view.crossings;
    if (!models.length && !invalid.length && !crossingHints.length && !parts[blocks + 2].count)
      return;
    const warnings = invalid
      .filter((s) => s !== omit)
      .map((s) => ({ ...structureCenter(s), invalid: true }));
    upload(
      blocks + 2,
      addStructureMesh(
        omit ? models.filter((s) => s !== omit) : models,
        mesh.height,
        crossingHints.concat(warnings),
      ),
    );
  }
  function render(lens) {
    const draft = view.exporting ? null : state.placement;
    const ghost = draft?.table === undefined ? draft?.item : null;
    const batch = !view.exporting && state.batch?.preview;
    // Hide the source mesh only during a move. A copy and a PNG export
    // still show all originals. Rebuild once per selection, not per frame.
    const selection = batch?.operation === 'move' ? state.batch.selection : undefined;
    if (selection !== omitted) updateItems(selection);
    const crossing = isStructure(ghost);
    const omit = crossing ? sheet().structures[draft.index] : undefined;
    if (omit !== hiddenStructure) updateStructures(omit);
    const nextGhost =
      batch || (positioned(ghost) && !(crossing && draft.problem) ? JSON.stringify(ghost) : '');
    if (ghostKey !== nextGhost) {
      ghostKey = nextGhost;
      upload(
        blocks + 1,
        nextGhost && crossing
          ? addStructureMesh([ghost], mesh.height)
          : nextGhost
            ? addItemMesh(batch?.items || [ghost], mesh.height)
            : new Float32Array(),
      );
    }
    updateBoundary();
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (view.perspective) gl.clearColor(0.79, 0.93, 0.98, 1);
    else gl.clearColor(0.24, 0.68, 0.81, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform4f(viewUniform, cam.x - 420, cam.h, cam.z - 220, view.gain);
    gl.uniform4f(angle, ...lens.angle);
    const paving = civicPaving(island.lots);
    gl.uniform4f(plaza, ...(paving[0] ?? [0, 0, 0, 0]));
    gl.uniform4f(centre, ...(paving[1] ?? [0, 0, 0, 0]));
    gl.uniform3f(scale, (2 * cam.s) / view.W, (2 * cam.s) / view.H, lens.inverseDistance);
    gl.uniform1f(centerScale, cam.s);
    gl.uniform1i(markers, Number(state.heightMarks && view.mode === 1));
    const items = gridShift(state) && (state.mode === 'items' || state.action === 'move');
    gl.uniform1i(guide, state.referenceGrid && !view.exporting ? (items ? 2 : 1) : 0);
    const invalid =
      view.job?.conflict ||
      (view.cursor &&
        !view.job &&
        view.pen !== circlePen &&
        problem(view.cursor.x, view.cursor.z, view.pen === 3, view.cursor.world));
    gl.uniform4f(
      opts,
      view.mode,
      Number($('grid').checked),
      draft || state.batch || view.exporting || view.pen === circlePen
        ? 0
        : invalid
          ? 3
          : view.cursor
            ? view.pen === 3 || state.action === 'clear'
              ? 2
              : 1
            : 0,
      gridShift(state),
    );
    gl.uniform2f(quadrant, ...corners[trimDirection(state, view.cursor)]);
    if (view.cursor)
      gl.uniform4f(
        brush,
        ...footprint(
          view.cursor,
          view.pen === 2 ||
            state.action === 'trim' ||
            state.action === 'move' ||
            state.mode === 'items'
            ? 1
            : +$('size3').value,
        ),
      );
    gl.uniform2f(pick, view.pin?.x ?? -1, view.pin?.z ?? -1);
    for (const [id, part] of parts.entries()) {
      const opaque = view.mode || id >= blocks ? part.count : mesh.waterStart[id];
      if (!opaque) continue;
      gl.bindVertexArray(part.vao);
      gl.drawArrays(gl.TRIANGLES, 0, opaque);
    }
    waterPass.draw(lens);
  }
  render.update = (dirty, coast = true) => {
    waterPass.invalidate();
    updateFloor();
    if (dirty) for (const id of dirty) upload(id, meshBlock(id));
    else for (let id = 0; id < blocks; id++) upload(id, meshBlock(id));
    // A component preview can remove the last visible mesh on an otherwise empty island.
    if (!dirty || sheet().items.length || parts[blocks].count) updateItems();
    view.crossings = structureScene(island, sheet(), $('original').checked);
    updateStructures();
    ghostKey = '';
    parts[blocks + 1].count = 0;
    if (coast) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R8,
        256,
        256,
        0,
        gl.RED,
        gl.UNSIGNED_BYTE,
        coastDistances(),
      );
    }
  };
  return render;
}
