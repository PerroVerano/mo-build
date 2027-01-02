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
// Wind breaks reflections into short crests. World coordinates keep them
// continuous across tiles, and the finer highlights fade before aliasing.
vec3 shimmer(vec3 c,vec2 p,float aa){
 float fade=1.-smoothstep(.045,.18,aa);
 if(fade<=0.)return c;
 vec2 uv=p*vec2(1.94,4.6);
 float swell=noise(uv*vec2(.54,.29)+flowTime*vec2(-.16,.27));
 uv.y+=1.53*swell+.16*uv.x;
 float facet=noise(uv+flowTime*vec2(.32,-.39));
 float fine=1.-smoothstep(.02,.09,aa);
 float spark=noise(uv*vec2(2.3,2.4)+.68*facet-flowTime*vec2(.67,1.37));
 float crest=sin(uv.y*1.72-flowTime*1.08+(spark-.5)*.25*fine);
 float glint=line(crest,.026,.23+aa*4.)*smoothstep(.60,.94,facet);
 float flash=smoothstep(.74,.97,spark)*smoothstep(.52,.86,facet)*fine;
 c+=vec3(.045,.075,.065)*(swell-.5)*fade;
 return mix(c,foam,min(.94,.54*glint+.74*flash)*fade);
}
vec3 riverbed(vec2 p,float side,float aa){
 // Straight walls wind clockwise from outside. When seen through the top
 // of a narrow crest, continue the bed texture up the far inside face.
 bool insideFall=side>0.&&fract(side)==0.&&gl_FrontFacing;
 if(insideFall){
  const vec2 outward[4]=vec2[4](vec2(0,-1),vec2(1,0),vec2(0,1),vec2(-1,0));
  float aboveBed=world.y-tag.z+${riverDepth + waterThickness};
  p+=outward[int(side)-1]*aboveBed*2.;
 }else if(side>0.){
  // Keep the backing continuous across blocks and corners under clear water.
  float shade=.2+.4*noise(p*.64+world.y*.33)+.2*noise(p*3.1-world.y*.21);
  return mix(vec3(.06,.34,.39),vec3(.18,.64,.63),shade)*light;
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
 c=shimmer(c,p,aa);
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
  const { mesh, cam, canvas, reducedMotion } = view;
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

  // Reuse the depth buffer and the opaque snapshot for all moving water.
  const win = canvas.ownerDocument.defaultView;
  const sea = { vao: parts[0].vao, ...mesh.oceanRange };
  const batches = parts.slice(0, mesh.blocks).map(({ vao }) => ({ vao }));
  const active = [];
  let frame = 0,
    lastFlow = 0,
    checkVisibility = false;

  function begin() {
    // Set the same clock for the opaque ocean and the later translucent pass.
    invalidate();
    if (!view.mode && !view.exporting && !reducedMotion?.matches && cam.s >= 3) active.push(sea);
    lastFlow = win.performance.now();
    gl.uniform1f(flowTime, active.length ? lastFlow / 1000 : 0);
  }

  function animate(now) {
    frame = 0;
    if (
      !state.in3D ||
      view.render !== render ||
      !active.length ||
      reducedMotion?.matches ||
      gl.isContextLost()
    )
      return;
    frame = win.requestAnimationFrame(animate);
    const fps = cam.s < 7 ? 15 : 30;
    if (now - lastFlow < 1000 / fps - 1 || canvas.ownerDocument.hidden) return;
    lastFlow = now;
    gl.uniform1f(flowTime, now / 1000);
    gl.depthFunc(gl.EQUAL);
    gl.depthMask(false);
    // Check visibility once the camera stops. Poll asynchronously on later
    // frames so hidden blocks and a fully covered sea can go idle together.
    let visible = 0;
    for (const batch of active) {
      if (checkVisibility) {
        batch.query ??= gl.createQuery();
        batch.pending = !!batch.query;
        if (batch.pending) gl.beginQuery(gl.ANY_SAMPLES_PASSED, batch.query);
      } else if (batch.pending && gl.getQueryParameter(batch.query, gl.QUERY_RESULT_AVAILABLE)) {
        batch.pending = false;
        if (!gl.getQueryParameter(batch.query, gl.QUERY_RESULT)) continue;
      }
      gl.bindVertexArray(batch.vao);
      gl.drawArrays(gl.TRIANGLES, batch.first, batch.count);
      if (checkVisibility && batch.pending) gl.endQuery(gl.ANY_SAMPLES_PASSED);
      active[visible++] = batch;
    }
    active.length = visible;
    checkVisibility = false;
    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);
  }

  function invalidate() {
    active.length = 0;
  }
  function draw() {
    if (view.mode) return;
    let saved = false;
    for (let id = 0; id < mesh.blocks; id++) {
      const first = mesh.waterStart[id],
        part = parts[id];
      if (part.count === first) continue;
      if (!saved) {
        saveBackdrop();
        saved = true;
      }
      if (active.length) {
        const batch = batches[id];
        batch.first = first;
        batch.count = part.count - first;
        active.push(batch);
      }
      gl.bindVertexArray(part.vao);
      gl.drawArrays(gl.TRIANGLES, first, part.count - first);
    }
    checkVisibility = true;
    if (active.length && !frame) frame = win.requestAnimationFrame(animate);
  }
  return { begin, draw, invalidate };
}
