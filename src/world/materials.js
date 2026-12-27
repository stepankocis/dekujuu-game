// Shared materials. `U` holds every uniform the world animates, so one write updates all of them.
import * as THREE from 'three';

export const U = {
  uTime: { value: 0 },
  uGlow: { value: 1 },                                   // strength of the baked night light
  uCityAmb: { value: new THREE.Color(0.11, 0.13, 0.24) },
};

const NOISE = /* glsl */`
float h21(vec2 p){ p=fract(p*vec2(123.34,345.45)); p+=dot(p,p+34.345); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
`;

/** Lambert + vertex colours + baked `glow` attribute (missing attribute = no glow). */
export function litMaterial(opts, { key = '', head = '', body = '' } = {}) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, ...opts });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime; sh.uniforms.uGlow = U.uGlow;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 glow; varying vec3 vGlow; varying vec3 vWp;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvGlow = glow; vWp = (modelMatrix * vec4(transformed,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vGlow; varying vec3 vWp; uniform float uTime, uGlow;\n${NOISE}\n${head}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${body}`)
      .replace('#include <opaque_fragment>', 'outgoingLight += diffuseColor.rgb * vGlow * uGlow;\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'lit' + key;
  return m;
}

/** Green hills with dark topographic stripes, like the film's valley. */
export const contourMaterial = (map) => litMaterial({ map }, { key: 'contour', body: /* glsl */`
  { float n = vn(vWp.xz*.045)*3.2 + vn(vWp.xz*.15)*.9; float c = vWp.y*.62 + n; float w = fwidth(c); float f = abs(fract(c)-.5);
    float line = 1. - smoothstep(.05, .16+w, .5-f); line *= 1. - smoothstep(.35,.9,w); diffuseColor.rgb *= 1. - .52*line*vColor.g/(vColor.g+.02); }` });

/** Dark layered rock for the cliff. `k`: how strongly the layers show. */
export const cliffMaterial = (map, k = 1) => litMaterial({ map }, { key: 'cliff' + k, body: /* glsl */`
  { float al = vWp.x*.7+vWp.z*.7; float c = vWp.y*.55 + vn(vec2(al*.11, vWp.y*.09))*2.4 + vn(vec2(al*.4,vWp.y*.2))*.7; float f = fract(c); float w = fwidth(c);
    float ledge = smoothstep(0.,.25,f)*(1.-smoothstep(.72,1.,f)); ledge = mix(ledge,.6,smoothstep(.4,1.2,w)); diffuseColor.rgb *= mix(1., .5 + .85*ledge, ${k.toFixed(2)}); }` });

export function foliageMaterial(map) {
  const m = new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.42 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      { vec3 o = instanceMatrix[3].xyz; float k = max(0., position.y - .4) * .012 + length(position.xz)*.012; float p = uTime*1.5 + o.x*.13 + o.z*.17;
        transformed.x += sin(p + position.y*.4)*k; transformed.z += cos(p*.83 + position.x*.5)*k; transformed.y += sin(p*1.3+position.z)*k*.35; }
      #endif`);
    // leaves are lit from both sides and glow a little when the sun is behind them
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <opaque_fragment>', 'outgoingLight += diffuseColor.rgb * vec3(.10,.13,.05) * hemiGlow();\n#include <opaque_fragment>')
      .replace('void main() {', `float hemiGlow(){ 
        #if NUM_HEMI_LIGHTS > 0
        return hemisphereLights[0].skyColor.g; 
        #else
        return 1.; 
        #endif
      }\nvoid main() {`);
  };
  m.customProgramCacheKey = () => 'foliage';
  return m;
}

const FOGV = '#include <fog_pars_vertex>', FOGF = '#include <fog_pars_fragment>';
const TAIL = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n#include <fog_fragment>\n';
const fogU = () => THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
const shader = (o) => { const u = Object.assign(fogU(), o.uniforms); return new THREE.ShaderMaterial({ fog: true, ...o, uniforms: u }); };

/** City facades: albedo from a texture array, windows lit per cell from a hash. aInfo = layer, seed, lit share, ground y */
export const facadeMaterial = (map) => shader({
  uniforms: { map: { value: map }, uAmb: U.uCityAmb },
  vertexShader: `${FOGV}\nattribute vec4 aInfo; attribute vec3 glow; varying vec3 vC,vG,vN; varying vec2 vUv; varying vec4 vI; varying float vH;
    void main(){ vUv=uv; vI=aInfo; vG=glow; vC=color; vN=normal; vH=position.y-aInfo.w; vec4 mvPosition=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}`,
  vertexColors: true,
  fragmentShader: `precision highp sampler2DArray;\n${FOGF}\n${NOISE}\nuniform sampler2DArray map; uniform vec3 uAmb; varying vec3 vC,vG,vN; varying vec2 vUv; varying vec4 vI; varying float vH;
    void main(){
      vec3 col; 
      if(vI.x<-.5){ col = vC*(uAmb*1.2+vG); }
      else {
        vec4 t = texture(map, vec3(vUv, vI.x)); vec2 cell = floor(vUv*8.); float w = max(fwidth(vUv.x),fwidth(vUv.y))*8.;
        float h = h21(cell*.713+vI.y), h2 = h21(cell*1.37+vI.y*1.9+4.), fl = h21(vec2(cell.y*3.1, vI.y));
        float lit = step(1.-vI.z*(fl>.86?2.6:1.), h);
        vec3 warm = mix(vec3(1.,.55,.2), vec3(1.,.78,.45), h2); vec3 wc = h2>.93 ? vec3(.35,.8,1.) : h2<.035 ? vec3(1.,.3,.7) : warm;
        float b = lit*(.35+h2*.75); vec3 e = mix(wc*b, vec3(1.,.66,.34)*vI.z*.55, smoothstep(.55,1.6,w));
        float up = exp(-vH*.045);
        col = t.rgb*vC*(uAmb*(.5+.6*abs(vN.x*.7+vN.z*.4)) + vG + vec3(.16,.09,.12)*up) + t.a*e*1.05 + t.a*(1.-lit)*vec3(.012,.02,.045);
      }
      gl_FragColor=vec4(col,1.);${TAIL}}`,
});

/** Mirrored signs seen "through" the wet road. Drawn right after the road, before anything else, with an inverted
 *  depth test: they only show where the road surface is in front of them. aInfo = roadY, tex weight, billboard x, soft v */
export const reflectionMaterial = (map) => shader({
  uniforms: { map: { value: map }, uTime: U.uTime },
  vertexColors: true, blending: THREE.AdditiveBlending, transparent: false, depthWrite: false, depthTest: true, depthFunc: THREE.GreaterDepth, side: THREE.DoubleSide,
  vertexShader: `${FOGV}\nattribute vec4 aInfo; varying vec3 vC; varying vec2 vUv,vQ; varying vec3 vP; varying float vY,vT;
    void main(){ vUv=uv; vC=color; vY=aInfo.x; vT=aInfo.y; vQ=normal.xy; vec3 p=position; vec3 r=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]); p+=normalize(vec3(r.x,0.,r.z))*aInfo.z; vP=p;
      vec4 mvPosition=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}`,
  fragmentShader: `${FOGF}\n${NOISE}\nuniform sampler2D map; varying vec3 vC; varying vec2 vUv,vQ; varying vec3 vP; varying float vY,vT;
    void main(){
      vec3 d=vP-cameraPosition; float t=clamp((vY-cameraPosition.y)/min(d.y,-.001),0.,1.); vec2 hit=cameraPosition.xz+d.xz*t;
      float puddle=smoothstep(.36,.72,vn(hit*.21)*.65+vn(hit*.63+9.)*.35), rip=vn(hit*3.1)-.5;
      vec2 q=vQ+vec2(rip*.10*(1.-puddle),0.); float px=smoothstep(0.,.34,q.x)*smoothstep(1.,.66,q.x), py=smoothstep(0.,.16,q.y)*(1.-smoothstep(.25,1.,q.y));
      vec3 c=vC; if(vT>0.) c*=mix(vec3(1.),texture2D(map,vUv+vec2(rip*.012,0.),2.6-puddle*1.8).rgb*1.7,vT*puddle*.8+.2*vT);
      float ang=length(d.xz*t)/max(.5,abs(cameraPosition.y-vY)); float fres=mix(.28,1.,smoothstep(1.,7.,ang));
      c*=px*py*fres*(.30+.95*puddle);
      #ifdef USE_FOG
      c*=1.-smoothstep(fogNear,fogFar,vFogDepth);
      #endif
      gl_FragColor=vec4(c,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`,
});

/** Additive camera-facing halos around lamps. normal.xy = corner -1..1, aInfo.x = radius */
export const haloMaterial = () => shader({
  uniforms: {}, vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  vertexShader: `${FOGV}\nattribute vec4 aInfo; varying vec3 vC; varying vec2 vQ; void main(){ vC=color; vQ=normal.xy; vec4 mvPosition=modelViewMatrix*vec4(position,1.); mvPosition.xy+=normal.xy*aInfo.x; mvPosition.z+=.6; gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}`,
  fragmentShader: `${FOGF}\nvarying vec3 vC; varying vec2 vQ; void main(){ float r=length(vQ); float a=max(0.,1.-r); a=a*a*a; vec3 c=vC*a;
      #ifdef USE_FOG
      c*=1.-smoothstep(fogNear,fogFar*1.2,vFogDepth);
      #endif
      gl_FragColor=vec4(c,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`,
});

/** Boost pad: chevrons racing forward. uv: u across 0..1, v along 0..1 */
export const boostMaterial = () => shader({
  uniforms: { uTime: U.uTime }, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
  vertexShader: `${FOGV}\nvarying vec2 vUv; void main(){ vUv=uv; vec4 mvPosition=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}`,
  fragmentShader: `${FOGF}\nuniform float uTime; varying vec2 vUv; void main(){
      float x=abs(vUv.x-.5)*2., p=vUv.y*3.+x*.85-uTime*2.4; float f=fract(p); float ch=smoothstep(0.,.07,f)*(1.-smoothstep(.40,.47,f)); 
      float edge=smoothstep(.86,.92,x)+smoothstep(.96,.975,abs(vUv.y-.5)*2.); vec3 a=mix(vec3(.02,.9,1.),vec3(1.,.12,.62),vUv.y);
      vec3 c=mix(vec3(.02,.015,.06),a,.10); c=mix(c,a*1.25+.12,ch*step(x,.86)); c=mix(c,vec3(1.,.8,.2)*1.1,clamp(edge,0.,1.)); 
      gl_FragColor=vec4(c,1.);${TAIL}}`,
});

export const waterMaterial = (deep = '.06,.30,.30', pale = '.13,.46,.44', sky = '.55,.70,.68') => shader({
  uniforms: { uTime: U.uTime },
  vertexShader: `${FOGV}\nvarying vec3 vP; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vec4 mvPosition=viewMatrix*w; gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}`,
  fragmentShader: `${FOGF}\n${NOISE}\nuniform float uTime; varying vec3 vP; void main(){
      vec2 p=vP.xz; float a=vn(p*.22+vec2(uTime*.25,uTime*.12)), b=vn(p*.6-vec2(uTime*.3,-uTime*.2)); vec3 v=normalize(cameraPosition-vP); float fr=pow(1.-max(v.y,0.),3.);
      vec3 c=mix(vec3(${deep}),vec3(${pale}),a*.7+b*.3); c=mix(c,vec3(${sky}),fr*.55); c+=smoothstep(.76,.84,a*.5+b*.5)*.16; 
      gl_FragColor=vec4(c,1.);${TAIL}}`,
});
