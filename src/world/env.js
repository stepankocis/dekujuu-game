// Sky, fog and the three shared lights, blended by where the camera is on the lap.
import * as THREE from 'three';
import { U } from './materials.js';
import { smooth, mod } from './util.js';

const C = (r, g, b) => new THREE.Color(r, g, b), H = (h) => new THREE.Color(h);
// hemi/sun intensities are physical units (Lambert divides by pi)
const NIGHT = { top: H('#04081c'), hor: H('#1c2350'), low: H('#3a1d4e'), fog: H('#141a3c'), near: 45, far: 430, hs: H('#6f7fd0'), hg: H('#5a3350'), hi: 1.5, sun: H('#9fb2ff'), si: 0.75, stars: 1, cloud: 0 };
const DAYLIGHT = { top: H('#7fb0cf'), hor: H('#cfd9d2'), low: H('#c9d2c8'), fog: H('#c3cfc6'), near: 70, far: 760, hs: H('#d5e8ee'), hg: H('#6f7f4a'), hi: 1.75, sun: H('#fff0d2'), si: 3.1, stars: 0, cloud: 1 };
const TUN = { hs: H('#ffb469'), hg: H('#5a3416'), hi: 1.5, sun: H('#ffb070'), si: 0.35 };
export const SUN_DIR = new THREE.Vector3(0.42, 0.78, -0.46).normalize();

/** air: overrides for the daytime look, e.g. clearer air on an open map. */
export function createEnvironment(scene, renderer, track, air = {}) {
  const DAY = { ...DAYLIGHT, ...air };
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1), sun = new THREE.DirectionalLight(0xffffff, 1);
  scene.add(hemi, sun, sun.target); sun.position.copy(SUN_DIR).multiplyScalar(140);
  sun.shadow.mapSize.set(2048, 2048); const sc = sun.shadow.camera, R = 60; sc.left = sc.bottom = -R; sc.right = sc.top = R; sc.near = 10; sc.far = 320;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05; sun.shadow.autoUpdate = false; sun.shadow.intensity = 0.86;
  const fog = new THREE.Fog(0x000000, 40, 400); scene.fog = fog;

  const u = { top: { value: C(0, 0, 0) }, hor: { value: C(0, 0, 0) }, low: { value: C(0, 0, 0) }, stars: { value: 0 }, cloud: { value: 0 }, sunDir: { value: SUN_DIR }, uTime: U.uTime };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: u,
    // rotation only + far depth: works for every camera, never clipped
    vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p.xyww; }',
    fragmentShader: `uniform vec3 top,hor,low,sunDir; uniform float stars,cloud,uTime; varying vec3 vD;
      float h(vec2 p){ p=fract(p*vec2(123.34,345.45)); p+=dot(p,p+34.345); return fract(p.x*p.y); }
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      void main(){ vec3 d=normalize(vD); float y=max(d.y,0.); vec3 c=mix(hor,top,smoothstep(0.,.55,pow(y,.75))); c=mix(low,c,smoothstep(-.02,.13,d.y));
        if(cloud>0.){ vec2 q=d.xz/(d.y+.22)*1.5+uTime*.004; float k=n(q)*.55+n(q*2.3+3.)*.28+n(q*5.1)*.17; k=smoothstep(.5,.86,k)*smoothstep(.05,.3,d.y); c=mix(c,vec3(.93,.94,.92),k*.55*cloud);
          float s=max(dot(d,sunDir),0.); c+=cloud*(vec3(1.,.93,.76)*(pow(s,900.)*1.2+pow(s,24.)*.12)); }
        if(stars>0.){ vec2 q=d.xz/(d.y+.35)*70.; vec2 i=floor(q); float r=h(i); vec2 o=fract(q)-.5; float st=step(.965,r)*smoothstep(.22,.0,length(o))*(.35+.65*fract(r*91.)); st*=smoothstep(.12,.4,d.y)*(.75+.25*sin(uTime*2.+r*400.)); c+=stars*st*vec3(.8,.88,1.);
          vec3 md=normalize(vec3(-.55,.46,-.66)); float m=dot(d,md); vec2 mo=(d-md*m).xy*36.; c+=stars*(smoothstep(.9991,.9994,m)*vec3(.95,.92,.82)*(.75+.25*n(mo*3.)) + pow(max(m,0.),90.)*vec3(.12,.13,.22)); }
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
  sky.frustumCulled = false; sky.renderOrder = -20; scene.add(sky);

  // maps without tunnels are in daylight all the way round
  const z = track.zones, L = track.length, tunnels = !!z.tunnel1, len1 = tunnels ? mod(z.tunnel1.end - z.tunnel1.start, L) : 1, len2 = tunnels ? mod(z.tunnel2.end - z.tunnel2.start, L) : 1;
  const env = { day: 0, tunnel: 0, t1: -1, t2: -1 };
  const a = C(), b = C();
  const colour = (out, k, t, d) => { out.copy(NIGHT[k]).lerp(DAY[k], d); if (t && TUN[k]) out.lerp(TUN[k], t); };
  const num = (k, t, d) => { let v = NIGHT[k] + (DAY[k] - NIGHT[k]) * d; if (t && TUN[k] !== undefined) v += (TUN[k] - v) * t; return v; };

  /** roof 0..1: under a roof the sun hardly gets in. */
  function apply(s, roof = 0) {
    s = mod(s, L); const t1 = tunnels ? mod(s - z.tunnel1.start, L) / len1 : 2, t2 = tunnels ? mod(s - z.tunnel2.start, L) / len2 : 2;
    env.t1 = t1 <= 1 ? t1 : -1; env.t2 = t2 <= 1 ? t2 : -1;
    let day, tun = 0;
    if (t1 <= 1) { day = smooth(0.4, 0.75, t1); tun = smooth(0, 0.1, t1) * (1 - smooth(0.86, 1, t1)); }
    else if (t2 <= 1) { day = 1 - smooth(0.25, 0.6, t2); tun = smooth(0, 0.1, t2) * (1 - smooth(0.88, 1, t2)); }
    else day = !tunnels || s > z.tunnel1.end && s < z.tunnel2.start ? 1 : 0;
    env.day = day; env.tunnel = Math.max(tun, roof);
    for (const k of ['top', 'hor', 'low']) colour(u[k].value, k, 0, day);
    u.stars.value = 1 - day; u.cloud.value = day;
    colour(fog.color, 'fog', 0, day); fog.near = num('near', 0, day); fog.far = num('far', 0, day);
    colour(hemi.color, 'hs', tun, day); colour(hemi.groundColor, 'hg', tun, day); hemi.intensity = num('hi', tun, day);
    colour(sun.color, 'sun', tun, day); sun.intensity = num('si', tun, day) * (1 - 0.85 * roof); hemi.intensity *= 1 - 0.25 * roof;
    return env;
  }
  // shadow box follows the focus in whole texels, so edges do not crawl
  const right = new THREE.Vector3(), up = new THREE.Vector3(), zAxis = SUN_DIR.clone();
  right.crossVectors(new THREE.Vector3(0, 1, 0), zAxis).normalize(); up.crossVectors(zAxis, right).normalize();
  const texel = 2 * R / 2048;
  function followShadow(f) {
    const x = Math.round((f.x * right.x + f.y * right.y + f.z * right.z) / texel) * texel, y = Math.round((f.x * up.x + f.y * up.y + f.z * up.z) / texel) * texel;
    const w = f.x * zAxis.x + f.y * zAxis.y + f.z * zAxis.z;
    sun.target.position.set(0, 0, 0).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(zAxis, w);
    sun.position.copy(sun.target.position).addScaledVector(zAxis, 140); sun.shadow.needsUpdate = true;
  }
  function setShadows(on) { renderer.shadowMap.enabled = on; renderer.shadowMap.type = THREE.PCFShadowMap; sun.castShadow = on; }
  return { env, apply, followShadow, setShadows, sun, hemi, fog, sky, dispose() { sky.geometry.dispose(); sky.material.dispose(); sun.dispose(); scene.remove(sky, sun, sun.target, hemi); if (scene.fog === fog) scene.fog = null; } };
}
