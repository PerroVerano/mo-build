import { nearPlane } from '../overlay.js';
import { riverDepth, waterThickness, waterTransparency } from './water.js';

// Shares the terrain shader's light, noise, line and world coordinates.
export const waterShader = `
uniform float flowTime;
uniform sampler2D backdrop;
float edgeDistance(vec2 q,int mask){
 float d=1.;
 if((mask&1)!=0)d=min(d,q.y);
 if((mask&2)!=0)d=min(d,1.-q.x);
 if((mask&4)!=0)d=min(d,1.-q.y);
 if((mask&8)!=0)d=min(d,q.x);
 return d;
}
const vec3 foam=vec3(.89,1.,.99);
vec3 riverbed(vec2 p,float side,float aa){
 // Straight walls wind clockwise from outside. When seen through the top
 // of a narrow crest, continue the bed texture up the far inside face.
 bool insideFall=side>0.&&fract(side)==0.&&gl_FrontFacing;
 if(insideFall){
  const vec2 outward[4]=vec2[4](vec2(0,-1),vec2(1,0),vec2(0,1),vec2(-1,0));
  float aboveBed=world.y-tag.z+${riverDepth + waterThickness};
  p+=outward[int(side)-1]*aboveBed*2.;
 }else if(side>0.){
  float across=side==1.||side==3.?p.x:p.y;
  vec2 uv=vec2(across,world.y*3.);
  uv.x+=.5*floor(uv.y);
  float rock=.77*noise(uv*.7)+.23*hash(floor(uv));
  return mix(vec3(.06,.34,.39),vec3(.18,.64,.63),rock)*light;
 }
 // A shallow stony bottom, fixed to the bed rather than the water surface.
 float tint=.58*noise(p*.52)+.42*noise(p*1.5);
 vec3 c=mix(vec3(.12,.57,.63),vec3(.31,.83,.73),tint);
 if(aa<.13){
  vec2 bend=vec2(noise(p*1.3),noise(p*1.7+18.));
  vec2 uv=p*vec2(2.4,3.3)+1.5*bend;
  vec2 id=floor(uv);
  float r=hash(id);
  vec2 offset=fract(uv)-.5+.42*(vec2(hash(id+3.),hash(id-4.))-.5);
  float stone=length(offset*vec2(1.,1.3-.6*r));
  float face=1.-smoothstep(.05+.13*hash(id+7.),.28+aa,stone);
  float caustic=line(noise(p*1.8+bend)-.52,.006,.045+aa);
  c+=(.14*(r-.52)*face+.052*caustic*bend.x)*(1.-smoothstep(.03,.13,aa));
 }
 return c*light;
}
vec3 throughWater(vec3 color){
 vec3 behind=texelFetch(backdrop,ivec2(gl_FragCoord.xy),0).rgb;
 return mix(color,behind,${waterTransparency});
}
vec3 waterfall(float across,float depth,float remaining){
 // Constant phase speed in sqrt(distance) accelerates the streaks downhill.
 float phase=sqrt(depth+.04)*2.7-flowTime*2.6+tag.z*1.7;
 float stream=noise(vec2(across*4.,phase));
 float strands=noise(vec2(across*13.,phase*1.4));
 float glint=smoothstep(.62,.93,strands)*smoothstep(.3,.7,stream);
 vec3 c=mix(vec3(.055,.46,.61),vec3(.21,.82,.85),.28*stream+.33*strands+.24*exp(-depth*4.));
 c=throughWater(c);
 c=mix(c,foam,.47*glint+.45*exp(-depth*46.));
 float froth=noise(vec2(across*8.,flowTime*3.));
 return mix(c,foam,1.-smoothstep(.015,.085+.13*froth,remaining));
}
vec3 river(vec3 c,vec2 p,float aa,int banks,float cut,int drops,int incoming){
 // Distances to the exposed banks only. The diagonal replaces two edges.
 vec2 q=fract(waterXZ);
 float d=edgeDistance(q,banks);
 if((banks&16)!=0)d=min(d,length(q));
 if((banks&32)!=0)d=min(d,length(q-vec2(1,0)));
 if((banks&64)!=0)d=min(d,length(q-1.));
 if((banks&128)!=0)d=min(d,length(q-vec2(0,1)));
 if(cut>0.)d=min(d,.7071*abs(cut==1.||cut==3.?q.x-q.y:q.x+q.y-1.));
 float shade=1.-smoothstep(0.,.32,d);
 c+=vec3(-.03,.07,.035)*(noise(p*.56)-.5);
 c=throughWater(c*light)/light;
 c*=1.-vec3(.42,.25,.16)*shade;
 float rim=line(d-.065,.012,.035+aa);
 c=mix(c,vec3(.75,1.,.94),.52*rim*(1.-smoothstep(.04,.18,aa)));
 // Break up the flat colour with sparse, world-anchored ripples.
 vec2 uv=p*vec2(.58,1.35);
 uv.x+=floor(uv.y)*.53;
 vec2 f=fract(uv)-.5;
 float r=hash(floor(uv));
 float ripple=line(f.y-.035*cos(f.x*21.)-.49*(r-.5),.012,.032+aa)
              *(1.-smoothstep(.04,.14+.15*hash(floor(uv)+11.),abs(f.x)))*smoothstep(.67,.92,r);
 c=mix(c,vec3(.88,1.,1.),.66*ripple*(1.-smoothstep(.035,.15,aa)));
 if(drops!=0){
  float lip=edgeDistance(q,drops);
  float flicker=noise(p*7.+flowTime*1.5);
  c=mix(c,foam,(.42+.38*flicker)*line(lip,.018,.06+aa));
 }
 if(incoming!=0){
  float foot=edgeDistance(q,incoming);
  float swell=.24*noise(p*4.-flowTime*1.2)+.10*noise(p*13.+flowTime*2.);
  float front=foot-swell;
  float splash=1.-smoothstep(.025,.14+aa,front);
  float ring=line(front-.21,.015,.035+aa);
  // Keep the spray bright where the pool lies in the cliff's shadow.
  c=mix(c,foam/light,.96*splash+.45*ring);
 }
 return c;
}
`;

export function createWaterPass(gl, loc, parts, view, state, render) {
  const { mesh, cam, canvas } = view;
  const flowTime = loc('flowTime');
  // Snapshot the opaque scene once per camera/edit change. Every water
  // fragment sees the same background, even across blocks or animation frames.
  const backdrop = gl.createTexture();
  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_2D, backdrop);
  gl.uniform1i(loc('backdrop'), 3);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  let backgroundWidth = 1,
    backgroundHeight = 1;
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, null);
  function saveBackdrop() {
    gl.activeTexture(gl.TEXTURE3);
    if (gl.drawingBufferWidth !== backgroundWidth || gl.drawingBufferHeight !== backgroundHeight) {
      backgroundWidth = gl.drawingBufferWidth;
      backgroundHeight = gl.drawingBufferHeight;
      gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGB, 0, 0, backgroundWidth, backgroundHeight, 0);
    } else {
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, backgroundWidth, backgroundHeight);
    }
    gl.activeTexture(gl.TEXTURE0);
  }
  gl.activeTexture(gl.TEXTURE0);

  // Reuse the depth buffer and the exposed faces of visible water blocks.
  // Between edits, a moving waterfall never needs a full island redraw.
  const win = canvas.ownerDocument.defaultView;
  const reduceMotion = win.matchMedia('(prefers-reduced-motion: reduce)');
  const activeFlows = [];
  let frame = 0,
    lastFlow = 0;
  function animate(now) {
    frame = 0;
    if (
      !state.in3D ||
      view.render !== render ||
      !activeFlows.length ||
      reduceMotion.matches ||
      gl.isContextLost()
    )
      return;
    frame = win.requestAnimationFrame(animate);
    if (now - lastFlow < 1000 / 30 - 1 || canvas.ownerDocument.hidden) return;
    lastFlow = now;
    gl.uniform1f(flowTime, now / 1000);
    gl.depthFunc(gl.EQUAL);
    gl.depthMask(false);
    for (const { vao, first, count } of activeFlows) {
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, first, count);
    }
    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);
  }
  function updateFlows({ project }) {
    if (!view.exporting && !reduceMotion.matches && cam.s >= 7) {
      for (const [id, flows] of mesh.waterfalls.entries()) {
        let range;
        for (const { first, count, x, z, high, low } of flows) {
          const a = project(x + 0.5, z + 0.5, high);
          const b = project(x + 0.5, z + 0.5, low);
          if (b[2] < nearPlane) continue;
          const pad = (2 * cam.s) / Math.max(nearPlane, a[2]);
          if (
            Math.max(a[0], b[0]) < -pad ||
            Math.min(a[0], b[0]) > view.W + pad ||
            Math.max(a[1], b[1]) < -pad ||
            Math.min(a[1], b[1]) > view.H + pad
          )
            continue;
          const start = mesh.waterStart[id] + first;
          if (range && start === range.first + range.count) range.count += count;
          else {
            range = { vao: parts[id].vao, first: start, count };
            activeFlows.push(range);
          }
        }
      }
    }
    lastFlow = win.performance.now();
    gl.uniform1f(flowTime, activeFlows.length ? lastFlow / 1000 : 0);
    if (activeFlows.length && !frame) frame = win.requestAnimationFrame(animate);
  }

  function invalidate() {
    activeFlows.length = 0;
  }
  function draw(lens) {
    invalidate();
    if (view.mode) return;
    let saved = false;
    for (let id = 0; id < mesh.blocks; id++) {
      const first = mesh.waterStart[id],
        part = parts[id];
      if (part.count === first) continue;
      if (!saved) {
        saveBackdrop();
        updateFlows(lens);
        saved = true;
      }
      gl.bindVertexArray(part.vao);
      gl.drawArrays(gl.TRIANGLES, first, part.count - first);
    }
  }
  return { draw, invalidate };
}
