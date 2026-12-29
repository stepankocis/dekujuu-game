// Draws the ItemWorld (boxes, projectiles, puddles) and the shield bubbles. Everything is pooled.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PAINTS } from './config.js';
import { HORN_RADIUS, OIL_LIFE, OIL_RADIUS, PAINT_FLIGHT, PAINT_PUDDLE, SMOKE_RADIUS, SMOKE_TIME } from './items.js';

/** The face on the smoke bomb. Any square picture with a transparent background works. Without it the bomb is just plain. */
const smokeFace = new Image(); smokeFace.src = new URL('../assets/smoke-face.webp', import.meta.url).href;
export const smokeFaceReady = smokeFace.decode().then(() => true, () => false);
/** The teacher, on maps with `teacher: true`: in every second item box, on the Chrome Shell and on the Nitro bottle. Only on things that help you. */
const teacher = new Image(); teacher.src = new URL('../assets/teacher-face.webp', import.meta.url).href;
export const teacherReady = teacher.decode().then(() => true, () => false);

const DYE = PAINTS[0].colors;
const V = (...a) => new THREE.Vector3(...a);

// ---------------------------------------------------------------- shaders
const GLSL = /* glsl */`
  uniform float uTime; uniform vec3 uDye[5];
  vec3 dyeAt(float t) {                                   // t wraps at 1; soft bands with bleached seams
    t = fract(t) * 5.0; int i = int(t); float f = t - float(i);
    vec3 a = uDye[i], b = uDye[(i + 1) % 5];
    vec3 c = mix(a, b, smoothstep(0.72, 0.98, f));
    return mix(c, vec3(1.0, 0.96, 0.9), 0.55 * smoothstep(0.16, 0.0, abs(f - 0.85)));
  }
  float wob(vec3 p) { return sin(p.x * 3.1 + p.y * 2.3) * sin(p.z * 2.7 - p.y * 3.7) + 0.5 * sin(p.x * 7.3 - p.z * 6.1 + p.y * 5.0); }
  vec3 chromeEnv(vec3 r) {                                // little studio: sky, hard horizon, warm floor
    float y = r.y + 0.05 * sin(atan(r.x, r.z) * 5.0);
    vec3 sky = mix(vec3(0.75, 0.9, 1.0), vec3(0.16, 0.34, 0.85), clamp(y * 1.4, 0.0, 1.0));
    vec3 floorC = mix(vec3(0.12, 0.08, 0.2), vec3(0.85, 0.62, 0.55), clamp(-y * 1.3, 0.0, 1.0));
    return mix(floorC, sky, smoothstep(-0.03, 0.05, y)) + vec3(0.9) * smoothstep(0.93, 0.99, dot(r, normalize(vec3(0.5, 0.75, 0.35))));
  }`;
const VERT = /* glsl */`
  #ifdef USE_INSTANCING
    attribute float aPop;
  #endif
  attribute vec3 tint;
  varying vec3 vP, vN, vW, vTint; varying vec2 vUv2; varying float vPop, vSeed;
  uniform float uTime;
  #include <fog_pars_vertex>
  void main() {
    vP = position; vUv2 = uv; vTint = tint; vPop = 0.0; vSeed = 0.0;
    vec4 w;
    #ifdef USE_INSTANCING
      vPop = aPop; vSeed = fract(instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.071);
      #ifdef BILLBOARD
        vec3 o = (modelMatrix * instanceMatrix[3]).xyz, f = normalize(vec3(cameraPosition.x - o.x, 0.0001, cameraPosition.z - o.z));
        float a = sin(uTime * 2.1 + vSeed * 20.0) * 0.55, c = cos(a), s = sin(a);
        f = vec3(f.x * c + f.z * s, 0.0, f.z * c - f.x * s);
        mat3 m = mat3(vec3(f.z, 0.0, -f.x), vec3(0.0, 1.0, 0.0), f);
        w = vec4(o + m * position * length(instanceMatrix[1].xyz), 1.0); vN = m * normal;
      #else
        w = modelMatrix * instanceMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
      #endif
    #else
      w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal);
    #endif
    vW = w.xyz;
    vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const HEAD = /* glsl */`
  varying vec3 vP, vN, vW, vTint; varying vec2 vUv2; varying float vPop, vSeed;
  uniform float uFade;
  ${GLSL}
  #include <fog_pars_fragment>
  void main() {
    vec3 N = normalize(vN), E = normalize(cameraPosition - vW), R = reflect(-E, N);
    float fres = pow(1.0 - clamp(abs(dot(N, E)), 0.0, 1.0), 2.5);
    vec3 col = vec3(0.0); float alpha = 1.0;`;
const TAIL = /* glsl */`
    gl_FragColor = vec4(col, alpha * uFade);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;
const time = { value: 0 };
const dyeUniform = { value: DYE.map((c) => new THREE.Color(c)) };
function shader(body, opts = {}, defines = {}) {
  const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: HEAD + body + TAIL, fog: true, defines, ...opts,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uFade: { value: 1 } } });
  m.uniforms.uTime = time; m.uniforms.uDye = dyeUniform;
  return m;
}
const GLASS = `
    float t = atan(vP.x, vP.z) / 6.28318 + vP.y * 0.42 + wob(vP * 1.6) * 0.045 + vSeed + uTime * 0.05;
    vec3 dye = dyeAt(t); dye *= dye * (0.55 + 0.45 * dye) * 1.25;             // deeper than the raw paint: it gets blended with the sky
    col = dye * (0.85 + 0.3 * N.y) + chromeEnv(R) * (0.03 + 0.4 * fres);
    col += vec3(1.0) * smoothstep(0.955, 0.985, dot(R, normalize(vec3(0.45, 0.8, 0.4))));
    alpha = clamp(0.62 + 0.5 * fres + 0.6 * smoothstep(0.9, 0.99, dot(R, normalize(vec3(0.45, 0.8, 0.4)))), 0.0, 0.96) * (1.0 - vPop);`;
const CORE = `
    col = vTint * (0.72 + 0.42 * max(dot(N, E), 0.0)) * 1.25; alpha = 1.0;`;
const FACE = `
    vec4 q = texture2D(uFace, vUv2); if (q.a < 0.4) discard; col = q.rgb * 0.95;`;
const CHROME = `
    col = chromeEnv(R) * (0.75 + 0.4 * fres) * vTint;`;
const GLOW = `
    float d = length(vP.xz); col = dyeAt(vSeed + uTime * 0.12) * 1.3;
    alpha = (0.5 * smoothstep(1.0, 0.1, d) * smoothstep(1.0, 0.8, d) + 0.6 * smoothstep(0.08, 0.0, abs(d - 0.82))) * (1.0 - vPop);`;
const BOMB = `
    col = dyeAt(atan(vP.x, vP.z) / 6.28318 + vP.y * 0.9 + wob(vP * 3.0) * 0.07); col *= (0.4 + 0.6 * col) * (0.9 + 0.35 * N.y); col += chromeEnv(R) * (0.08 + 0.45 * fres);
    col += vec3(1.0) * smoothstep(0.93, 0.97, dot(R, normalize(vec3(0.45, 0.8, 0.4))));`;
const OIL = `
    float r = vUv2.x, n = wob(vec3(vP.xz * 0.55, uTime * 0.12)) + 0.35 * wob(vec3(vP.zx * 1.1, 1.0 - uTime * 0.09));
    float film = dot(N, E) * 0.9 + r * 0.9 + n * 0.22 + uTime * 0.03;
    vec3 iri = 0.5 + 0.5 * cos(6.28318 * (film + vec3(0.0, 0.33, 0.62)));
    float sheen = smoothstep(0.35, 0.72, r) * smoothstep(0.98, 0.8, r) * 0.6 + 0.16 * smoothstep(0.2, 0.9, n);   // colour lives in a band near the rim
    col = vec3(0.012, 0.01, 0.025) + mix(vec3(dot(iri, vec3(0.33))), iri, 0.75) * vec3(0.75, 0.6, 1.0) * sheen * 0.62;
    vec3 b = normalize(N + 0.07 * vec3(sin(vP.x * 2.0 + uTime), 0.0, cos(vP.z * 2.0 - uTime)));
    col += vec3(0.8, 0.88, 1.0) * smoothstep(0.93, 1.0, dot(reflect(-E, b), normalize(vec3(0.3, 0.65, 0.5)))) * 0.3;
    alpha = 0.96 * smoothstep(1.0, 0.95, r);`;
const SPLAT = `
    float r = vUv2.x, a = atan(vP.x, vP.z);
    col = dyeAt(length(vP.xz) * 0.21 + a / 6.28318 + wob(vP * 0.7) * 0.05);
    float rim = smoothstep(0.8, 0.97, r); col *= 0.78 + 0.3 * rim - 0.35 * smoothstep(0.95, 1.0, r);
    vec3 b = normalize(N + 0.25 * vec3(cos(vP.x * 2.3 + vP.z), 0.0, sin(vP.z * 2.1 - vP.x)));
    col += vec3(1.0) * smoothstep(0.88, 0.98, dot(reflect(-E, b), normalize(vec3(0.3, 0.75, 0.4)))) * 0.28;
    alpha = 0.95 * smoothstep(1.0, 0.95, r);`;
const RING = `
    float seg = 0.7 + 0.3 * sin(vUv2.x * 6.28318 * 18.0);
    col = mix(vec3(1.0, 0.72, 0.04), vec3(1.0, 0.12, 0.42), smoothstep(0.05, 0.7, vUv2.y)) * 1.25;
    alpha = (1.0 - vUv2.y) * seg * 0.95;`;
const SWOOSH = `
    float d = length(vP.xy), a = fract(atan(vP.y, vP.x) / 6.28318 * 2.0);
    col = vec3(1.0, 0.9, 0.75); alpha = 0.5 * a * a * smoothstep(0.35, 0.8, d) * smoothstep(1.0, 0.95, d);`;
const PROP = `
    float d = length(vP.xz), a = abs(sin(atan(vP.x, vP.z) + uTime * 31.0));
    col = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.85, 0.2), smoothstep(0.82, 0.86, d)); alpha = (0.16 + 0.5 * smoothstep(0.75, 1.0, a)) * smoothstep(1.0, 0.95, d);`;
const COMET = `
    float back = clamp((2.6 - vP.z) / 6.4, 0.0, 1.0);                         // 0 at the nose, 1 at the tail
    float streak = 0.5 + 0.5 * sin(atan(vP.y, vP.x) * 9.0 + vP.z * 1.3 + uTime * 26.0 + wob(vP) * 1.5);
    col = mix(vec3(1.0, 0.95, 0.7), mix(vec3(1.0, 0.45, 0.05), vec3(1.0, 0.06, 0.4), smoothstep(0.3, 0.9, back)), smoothstep(0.0, 0.3, back)) * 1.15;
    alpha = (0.22 + 0.7 * streak * streak + 0.4 * smoothstep(0.16, 0.0, back)) * smoothstep(1.0, 0.55, back + 0.25 * streak);`;
const SHIELD = `
    float edge = pow(1.0 - clamp(dot(N, E), 0.0, 1.0), 1.5);
    float shine = fract(vP.y * 0.32 + vP.z * 0.2 - uTime * 0.55), band = smoothstep(0.0, 0.05, shine) * smoothstep(0.16, 0.05, shine);
    float spec = smoothstep(0.9, 0.985, dot(R, normalize(vec3(0.5, 0.75, 0.35))));
    col = mix(chromeEnv(R), dyeAt(edge * 0.9 + vP.y * 0.12 + uTime * 0.08), 0.35 * edge) * (0.9 + 0.4 * edge) + vec3(1.0) * (spec + band * 0.4);
    alpha = clamp(0.24 + 1.2 * edge + 0.8 * spec + 0.22 * band, 0.0, 0.96);`;

// ---------------------------------------------------------------- geometry helpers
/** Non-indexed geometry with one colour in both `color` and `tint`, ready to merge. */
function part(geo, color, m) {
  const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, c = new THREE.Color(color), a = new Float32Array(n * 3);
  if (m) g.applyMatrix4(m);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.setAttribute('tint', new THREE.BufferAttribute(a.slice(), 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
const at = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1));
const merge = (...p) => mergeGeometries(p, false);
const poly = (pts) => new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
const slab = (shape, depth, bevel = 0.03) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 10 }).translate(0, 0, -depth / 2);

function gearShape(teeth, r0, r1, hole) {
  const s = new THREE.Shape();
  for (let i = 0; i < teeth; i++) {
    [[0, r0], [0.16, r1], [0.42, r1], [0.58, r0]].forEach(([f, r], k) => {
      const a = ((i + f) / teeth) * Math.PI * 2; s[i || k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    });
  }
  s.closePath(); s.holes.push(new THREE.Path().absarc(0, 0, hole, 0, Math.PI * 2, true));
  return s;
}
function coreGeometry() {           // brass gear with a fat "!" in the middle
  const bang = poly([[-0.13, 0.33], [0.13, 0.33], [0.075, -0.07], [-0.075, -0.07]]);
  return merge(part(slab(gearShape(9, 0.52, 0.68, 0.41), 0.1), '#ffa80a'), part(new THREE.CylinderGeometry(0.43, 0.43, 0.05, 28), '#2a0d5c', at(0, 0, 0, Math.PI / 2)), part(slab(bang, 0.14, 0.035), '#fff6cf'),
    part(new THREE.SphereGeometry(0.115, 12, 8), '#fff6cf', at(0, -0.25, 0)));
}
function capsGeometry() {           // chrome end caps and feet of the capsule
  const cap = (y, f) => [part(new THREE.CylinderGeometry(f > 0 ? 0.42 : 0.72, f > 0 ? 0.72 : 0.42, 0.34, 24), '#e8ecff', at(0, y + f * 0.05, 0)),
    part(new THREE.TorusGeometry(0.73, 0.085, 8, 28), '#ffb01f', at(0, y - f * 0.12, 0, Math.PI / 2)), part(new THREE.SphereGeometry(0.2, 12, 8), '#ff4fa3', at(0, y + f * 0.24, 0))];
  return merge(...cap(1.0, 1), ...cap(-1.0, -1));
}
function wrenchGeometry() {
  const chrome = '#dfe7f2', red = '#ff2d3f', dark = '#7d1024';
  const shank = poly([[-0.17, 0.1], [0.12, 0.1], [0.12, 1.0], [-0.17, 1.0]]);
  const handle = poly([[-0.14, 0.2], [0.14, 0.2], [0.2, -0.95], [0.12, -1.12], [-0.12, -1.12], [-0.2, -0.95]]);
  handle.holes.push(new THREE.Path().absarc(0, -0.92, 0.075, 0, Math.PI * 2, true));
  const top = poly([[-0.2, 1.22], [0.5, 1.22], [0.7, 1.08], [0.7, 0.92], [0.14, 0.86], [-0.2, 0.74]]);
  const low = poly([[-0.3, 0.3], [0.3, 0.26], [0.68, 0.44], [0.68, 0.6], [0.14, 0.62], [-0.3, 0.56]]);
  return merge(part(slab(shank, 0.12), chrome), part(slab(handle, 0.2, 0.05), red), part(slab(top, 0.2, 0.05), chrome), part(slab(low, 0.24, 0.05), '#ffb21f'),
    part(new THREE.CylinderGeometry(0.13, 0.13, 0.36, 12), dark, at(-0.02, 0.17, 0, 0, 0, Math.PI / 2)));
}
const ARMS = [[0.78, 0.7], [-0.78, 0.7], [0.78, -0.7], [-0.78, -0.7]];
function droneGeometry() {
  const p = [part(new THREE.SphereGeometry(0.52, 20, 12).scale(0.95, 0.5, 1.25), '#f3f5fb'), part(new THREE.SphereGeometry(0.535, 20, 8, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.48).scale(0.95, 0.55, 1.25), '#1b2250'),
    part(new THREE.TorusGeometry(0.2, 0.055, 8, 18), '#1b2250', at(0, -0.02, 0.63)), part(new THREE.BoxGeometry(0.62, 0.07, 0.2), '#1b2250', at(0, 0.27, -0.05))];
  for (const [x, z] of ARMS) {
    p.push(part(new THREE.BoxGeometry(0.12, 0.08, Math.hypot(x, z)), '#3a49d8', at(x / 2, 0.06, z / 2, 0, Math.atan2(x, z))),
      part(new THREE.CylinderGeometry(0.09, 0.12, 0.22, 10), '#1b2250', at(x, 0.1, z)), part(new THREE.TorusGeometry(0.46, 0.045, 6, 24), '#ffd21f', at(x, 0.2, z, Math.PI / 2)));
  }
  for (const x of [0.36, -0.36]) p.push(part(new THREE.CapsuleGeometry(0.04, 0.8, 3, 6), '#1b2250', at(x, -0.42, 0, Math.PI / 2)), part(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 5), '#1b2250', at(x * 0.9, -0.28, 0.18)), part(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 5), '#1b2250', at(x * 0.9, -0.28, -0.18)));
  return merge(...p);
}
/** Yellow wheel boot: jaws round a big stop plate, carried by a rotor. Faces +Z. */
function clampGeometry() {
  const yellow = '#ffc21f', ink = '#1b2250', arc = (r, x) => part(new THREE.TorusGeometry(r, 0.15, 8, 28, Math.PI * 1.35), yellow, at(0, 0, x, 0, 0, Math.PI * 0.825 + Math.PI));
  const p = [arc(0.82, 0.3), arc(0.82, -0.3), part(new THREE.CylinderGeometry(0.52, 0.52, 0.14, 8), '#ff2d3f', at(0, 0, 0.44, Math.PI / 2, Math.PI / 8)), part(new THREE.BoxGeometry(0.7, 0.17, 0.08), '#ffffff', at(0, 0, 0.53)),
    part(new THREE.CylinderGeometry(0.16, 0.16, 0.8, 10), ink, at(0, 0, 0, Math.PI / 2)), part(new THREE.CylinderGeometry(0.06, 0.06, 0.6, 8), ink, at(0, 1.1, 0)), part(new THREE.BoxGeometry(0.3, 0.22, 0.75), ink, at(0, 0.84, 0))];
  for (const x of [0.62, -0.62]) p.push(part(new THREE.BoxGeometry(0.24, 0.3, 0.8), '#ff7a1a', at(x, -0.58, 0, 0, 0, x * 1.2)));
  return merge(...p);
}
const SMOKE_BOMB_R = 1.05;
/** Dark round bomb with a fuse. The face stickers go on separately. */
function smokeBombGeometry() {
  const R = SMOKE_BOMB_R, fuse = new THREE.QuadraticBezierCurve3(V(0, R + 0.16, 0), V(0.04, R + 0.5, 0), V(0.34, R + 0.52, 0));
  return merge(part(new THREE.SphereGeometry(R, 32, 22), '#43367a'), part(new THREE.CylinderGeometry(0.25, 0.3, 0.24, 18), '#aab4d0', at(0, R + 0.03, 0)),
    part(new THREE.TubeGeometry(fuse, 10, 0.05, 7), '#ffe0a8'), part(new THREE.SphereGeometry(0.11, 10, 8), '#ff7a1a', at(0.34, R + 0.52, 0)));
}
/** Cap of the bomb around +Z with the picture projected straight on, so the face is not stretched. */
function stickerGeometry() {
  const r = SMOKE_BOMB_R * 1.012, a = 1.2, g = new THREE.SphereGeometry(r, 32, 14, 0, Math.PI * 2, 0, a).rotateX(Math.PI / 2), p = g.attributes.position, uv = g.attributes.uv, w = 2 * r * Math.sin(a);
  for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) / w, 0.5 + p.getY(i) / w);
  return g;
}
/** Bow wave of flames round a kart with No Brakes: closed at the nose, open at the tail. */
const cometGeometry = () => new THREE.LatheGeometry([[0.01, 2.6], [0.7, 2.45], [1.25, 2.0], [1.6, 1.2], [1.75, 0.1], [1.7, -1.4], [1.5, -2.8], [1.2, -3.8]].map(([x, y]) => new THREE.Vector2(x, y)), 32).rotateX(Math.PI / 2);
/** Flat irregular puddle in the XZ plane. uv.x = 0 at the middle, 1 at the rim. */
function blobGeometry(radius, spikes, amp, drops, seed) {
  let q = seed; const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647;
  const pos = [], uv = [], fan = (cx, cz, n, rf) => {
    for (let i = 0; i < n; i++) for (const [a, k] of [[i, 0], [i, 1], [i + 1, 1]]) {
      const th = (a / n) * Math.PI * 2, r = k * rf(th); pos.push(cx + Math.sin(th) * r, 0, cz + Math.cos(th) * r); uv.push(k, 0);
    }
  };
  const ph = [rnd() * 6, rnd() * 6, rnd() * 6];
  fan(0, 0, 96, (t) => radius * (0.78 - amp * 0.2 + amp * (0.36 * (0.5 + 0.5 * Math.sin(t * spikes + ph[0])) ** 1.6 * (0.75 + 0.45 * Math.sin(t * 2 + ph[2])) + 0.07 * Math.sin(t * 3 + ph[1]))));
  for (let i = 0; i < drops; i++) { const t = rnd() * 6.28, d = radius * (0.92 + rnd() * 0.3), r = radius * (0.05 + rnd() * 0.07); fan(Math.sin(t) * d, Math.cos(t) * d, 14, () => r); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return g;
}
const NONE = new THREE.Matrix4().makeScale(0, 0, 0), SHARD_N = 160, SMOKE_COLORS = ['#ffffff', '#efe9f7', '#d9d0ea'];

export class ItemsView {
  constructor(scene, track, fx) {
    this.scene = scene; this.track = track; this.fx = fx;
    this.root = new THREE.Group(); this.root.name = 'items'; scene.add(this.root);
    this.dummy = new THREE.Object3D(); this.dummy.rotation.order = 'YXZ';
    this._a = {}; this._b = {}; this.epoch = 0;
    this._boxes(); this._shards(); this._materials();
    this.pools = {}; this.live = new Map(); this.shields = new Map(); this.comets = new Map(); this.rings = []; this.frame = 0;
  }

  /** The boxes belong to one track: make a new view when the map changes. */
  dispose() { this.teacher.dispose(); this.scene.remove(this.root); this.root.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose?.(); }); }

  // --- boxes
  _boxes() {
    const n = this.n = this.track.itemBoxes.length, pop = this.popAttr = new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
    const inst = (geo, mat, order) => {
      geo.setAttribute('aPop', pop);
      const m = new THREE.InstancedMesh(geo, mat, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.renderOrder = order; this.root.add(m); return m;
    };
    const plain = { transparent: true, depthWrite: false };
    this.glow = inst(new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2), shader(GLOW, { ...plain, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 1);
    this.core = inst(coreGeometry(), shader(CORE, { transparent: true }, { BILLBOARD: 1 }), 4)     /* after the glass: it glows through */;
    const pic = this.teacher = new THREE.Texture(teacher); pic.colorSpace = THREE.SRGBColorSpace; pic.anisotropy = 4; this.faces = false;
    const fm = shader('' + FACE, { transparent: true }, { BILLBOARD: 1 }); fm.fragmentShader = 'uniform sampler2D uFace;\n' + fm.fragmentShader; fm.uniforms.uFace = { value: pic };
    this.face = inst(new THREE.PlaneGeometry(1.5, 1.5), fm, 4); teacherReady.then((ok) => { if (ok) { pic.needsUpdate = true; this.faces = !!this.track.map.teacher; } });
    this.caps = inst(capsGeometry(), shader(CHROME), 0);
    this.glass = inst(new THREE.CapsuleGeometry(0.86, 0.62, 10, 28), shader(GLASS, plain), 3);
    this.boxState = Array.from({ length: n }, (_, i) => ({ taken: false, t: 9, ry: i * 0.7 }));
    const g = this.track.itemBoxes.map((b) => this._ground(b.s, b.lateral, {}, b.cut));
    this.boxGround = g;
  }

  /** Surface point plus road yaw and pitch, so flat things lie on slopes and ramps. */
  _ground(s, lateral, out, cut = 0) {
    const T = this.track.lane(cut), a = T.place(s - 1, lateral, this._a), y0 = a.y, b = T.place(s + 1, lateral, this._b), pitch = -Math.atan2(b.y - y0, 2);
    T.place(s, lateral, out); out.pitch = pitch; return out;
  }

  _syncBoxes(boxes, dt, now) {
    const d = this.dummy;
    for (let i = 0; i < this.n; i++) {
      const b = boxes[i], st = this.boxState[i], g = this.boxGround[i], taken = b.takenT > 0;
      if (taken !== st.taken) {
        st.taken = taken; st.t = 0;
        if (taken) { this._burst(b.x, b.y, b.z, 14, 9); this.fx?.sparks?.(b.x, b.y, b.z, { x: 0, y: 1, z: 0 }, '#ffd21f', 6); }
      }
      st.t += dt;
      let scale = 1, pop = 0, core = 1;
      if (taken) { pop = Math.min(1, st.t / 0.2); scale = pop < 1 ? 1 + pop * 0.7 : 0; core = pop < 1 ? 1 - pop : 0; }
      else if (st.t < 0.6) { const u = st.t / 0.6; scale = core = Math.max(0.001, 1 - Math.pow(2, -9 * u) * Math.cos(u * 9)); }   // springs in
      this.popAttr.array[i] = pop;
      const wave = now * 2.2 + i * 1.3;
      d.position.set(b.x, b.y + Math.sin(wave) * 0.14, b.z); d.rotation.set(Math.sin(wave * 0.6) * 0.1, st.ry + now * 1.1, Math.cos(wave * 0.5) * 0.14);
      d.scale.setScalar(scale); d.updateMatrix(); this.glass.setMatrixAt(i, d.matrix);
      d.scale.setScalar(core); d.updateMatrix(); this.caps.setMatrixAt(i, d.matrix);
      d.scale.setScalar(core * (1 + 0.05 * Math.sin(now * 5 + i))); const his = this.faces && i % 2; d.updateMatrix(); this.face.setMatrixAt(i, his ? d.matrix : NONE); this.core.setMatrixAt(i, his ? NONE : d.matrix);
      d.position.set(g.x, g.y + 0.06, g.z); d.rotation.set(g.pitch, g.yaw, 0); d.scale.setScalar(1.35 * (taken ? 0 : scale)); d.updateMatrix(); this.glow.setMatrixAt(i, d.matrix);
    }
    this.popAttr.needsUpdate = true;
    for (const m of [this.glass, this.caps, this.core, this.face, this.glow]) m.instanceMatrix.needsUpdate = true;
  }

  // --- confetti-like shards, used for popped boxes and splashes
  _shards() {
    const m = this.shardMesh = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.2).scale(1, 0.5, 1), new THREE.MeshBasicMaterial({ color: '#fff' }), SHARD_N);
    m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.visible = false; this.root.add(m);
    const cols = DYE.map((c) => new THREE.Color(c)), zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this.shards = Array.from({ length: SHARD_N }, (_, i) => { m.setColorAt(i, cols[i % 5]); m.setMatrixAt(i, zero); return { t: 1, life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }; });
    this.shardNext = 0;
  }
  _burst(x, y, z, n, v) {
    for (let i = 0; i < n; i++) {
      const p = this.shards[this.shardNext++ % SHARD_N], a = Math.random() * 6.283, u = Math.random() * 1.6 - 0.6, r = v * (0.5 + Math.random() * 0.6);
      p.t = 0; p.life = 0.4 + Math.random() * 0.35; p.x = x; p.y = y; p.z = z; p.vx = Math.cos(a) * r; p.vz = Math.sin(a) * r; p.vy = u * r + 3;
    }
  }
  _syncShards(dt) {
    const d = this.dummy; let any = false;
    this.shards.forEach((p, i) => {
      if (p.t >= p.life) return;
      any = true; p.t += dt; p.vy -= 22 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      d.position.set(p.x, p.y, p.z); d.rotation.set(p.t * 13 + i, p.t * 9, i); d.scale.setScalar(Math.max(0, 1 - (p.t / p.life) ** 2)); d.updateMatrix(); this.shardMesh.setMatrixAt(i, d.matrix);
    });
    this.shardMesh.visible = any; if (any) this.shardMesh.instanceMatrix.needsUpdate = true;
  }

  // --- entity models
  _materials() {
    const flat = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 };
    const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide };
    this.geo = {
      wrench: wrenchGeometry(), drone: droneGeometry(), clamp: clampGeometry(), comet: cometGeometry(), smoke: smokeBombGeometry(), sticker: stickerGeometry(), rotor: new THREE.CircleGeometry(1.15, 24).rotateX(-Math.PI / 2), oil: [11, 47, 93].map((s) => blobGeometry(OIL_RADIUS + 0.7, 5, 0.55, 4, s)), splat: [5, 77, 131].map((s) => blobGeometry(5.6, 9, 1, 9, s)),
      disc: new THREE.CircleGeometry(1, 32), prop: new THREE.CircleGeometry(0.44, 20).rotateX(-Math.PI / 2), ball: new THREE.SphereGeometry(0.62, 24, 16),
      neck: merge(part(new THREE.CylinderGeometry(0.2, 0.26, 0.2, 14), '#ffffff', at(0, 0.66, 0)), part(new THREE.TorusGeometry(0.2, 0.05, 6, 16, Math.PI), '#ffd9a0', at(0, 0.76, 0)), part(new THREE.TorusGeometry(0.63, 0.05, 6, 32), '#ffffff', at(0, 0, 0, Math.PI / 2))),
      light: new THREE.BoxGeometry(0.27, 0.15, 0.22), eye: new THREE.SphereGeometry(0.15, 12, 8),
      ring: new THREE.CylinderGeometry(1, 0.94, 1, 64, 1, true).translate(0, 0.5, 0), bubble: new THREE.SphereGeometry(1, 36, 24), badge: new THREE.PlaneGeometry(1, 1),
    };
    this.mat = {
      paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.15, emissive: '#ffffff', emissiveIntensity: 0 }),
      red: new THREE.MeshBasicMaterial({ color: '#ff1f3a' }), blue: new THREE.MeshBasicMaterial({ color: '#1f6bff' }), off: new THREE.MeshBasicMaterial({ color: '#26224a' }),
      prop: shader(PROP, { transparent: true, depthWrite: false, side: THREE.DoubleSide }), swoosh: shader(SWOOSH, add), bomb: shader(BOMB), chrome: shader(CHROME),
      oil: () => shader(OIL, flat), splat: () => shader(SPLAT, flat), ring: () => shader(RING, { transparent: true, depthWrite: false, side: THREE.DoubleSide }), bubble: () => shader(SHIELD, { transparent: true, depthWrite: false }), comet: () => shader(COMET, { transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    };
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const c = cv.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    this.mat.glow = new THREE.CanvasTexture(cv);
    const badge = this.mat.badge = new THREE.MeshBasicMaterial({ map: this.teacher, transparent: true, depthWrite: false, visible: false }); teacherReady.then((ok) => { badge.visible = ok && !!this.track.map.teacher; });
    const face = new THREE.Texture(smokeFace); face.colorSpace = THREE.SRGBColorSpace; face.anisotropy = 4;
    const sticker = this.mat.sticker = new THREE.MeshStandardMaterial({ map: face, emissiveMap: face, emissive: '#ffffff', emissiveIntensity: 0.6, roughness: 0.55, transparent: true, visible: false });
    smokeFaceReady.then((ok) => { if (ok) { face.needsUpdate = true; sticker.visible = true; } });
  }

  _make(kind) {
    const G = this.geo, M = this.mat, g = new THREE.Group(), mesh = (geo, mat, parent = g) => { const m = new THREE.Mesh(geo, mat); parent.add(m); return m; };
    const o = { kind, group: g };
    g.rotation.order = 'YXZ';
    if (kind === 'wrench') {
      const tilt = new THREE.Group(); tilt.rotation.x = -Math.PI / 2 - 0.6; g.add(tilt);    // lies almost flat, tipped towards the chase camera
      o.spin = mesh(G.wrench, M.paint, tilt); o.spin.castShadow = true;
      o.swoosh = mesh(G.disc, M.swoosh, o.spin); o.swoosh.scale.setScalar(1.45); o.swoosh.renderOrder = 4;
    } else if (kind === 'drone') {
      o.body = new THREE.Group(); g.add(o.body); mesh(G.drone, M.paint, o.body).castShadow = true;
      for (const [x, z] of ARMS) { const p = mesh(G.prop, M.prop, o.body); p.position.set(x, 0.23, z); p.renderOrder = 4; }
      const lamp = (x, color) => { const m = mesh(G.light, M.off, o.body); m.position.set(x, 0.37, -0.05); const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: M.glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); s.scale.setScalar(2.6); s.position.set(x * 1.3, 0.45, -0.05); o.body.add(s); return { m, s }; };
      o.red = lamp(0.16, '#ff2440'); o.blue = lamp(-0.16, '#2a78ff');
      mesh(G.eye, M.red, o.body).position.set(0, -0.02, 0.62);
    } else if (kind === 'clamp') {
      o.body = new THREE.Group(); g.add(o.body); mesh(G.clamp, M.paint, o.body).castShadow = true; o.body.scale.setScalar(1.25);
      const r = mesh(G.rotor, M.prop, o.body); r.position.y = 1.4; r.renderOrder = 4;
      o.lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: M.glow, color: '#ff8a1a', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); o.lamp.scale.setScalar(4); o.body.add(o.lamp);
    } else if (kind === 'comet') { o.ball = mesh(G.comet, M.comet()); o.ball.renderOrder = 6;
    } else if (kind === 'oil') { o.flat = mesh(G.oil[0], M.oil()); o.flat.renderOrder = 1; } else if (kind === 'paint') {
      o.bomb = new THREE.Group(); g.add(o.bomb); mesh(G.ball, M.bomb, o.bomb); mesh(G.neck, M.chrome, o.bomb);
      o.flat = mesh(G.splat[0], M.splat()); o.flat.renderOrder = 1;
    } else if (kind === 'smoke') {
      o.bomb = new THREE.Group(); g.add(o.bomb); mesh(G.smoke, M.paint, o.bomb).castShadow = true;
      mesh(G.sticker, M.sticker, o.bomb); mesh(G.sticker, M.sticker, o.bomb).rotation.y = Math.PI;    // looks both ways along the road
    } else if (kind === 'ring') { o.waves = [0, 1, 2].map(() => { const m = mesh(G.ring, M.ring()); m.renderOrder = 5; return m; }); } else if (kind === 'bubble') { o.ball = mesh(G.bubble, M.bubble()); o.ball.renderOrder = 6; o.badges = [1, -1].map((f) => { const m = mesh(G.badge, M.badge); m.renderOrder = 7; m.rotation.y = f > 0 ? 0 : Math.PI; return m; }); }
    this.root.add(g);
    return o;
  }
  _get(kind) { const o = this.pools[kind]?.pop() || this._make(kind); o.group.visible = true; return o; }
  _free(o) { o.group.visible = false; (this.pools[o.kind] ||= []).push(o); }

  _start(e) {
    if (e.item === 'horn') {                                // the entity is gone in a blink; the ring outlives it
      const r = this._get('ring'); r.t = 0; r.group.position.set(e.x, e.y + 0.1, e.z); this.rings.push(r);
      this.fx?.shockwave?.(e.x, e.y + 0.3, e.z, HORN_RADIUS, '#ffd21f');
      return { kind: null };
    }
    const o = this._get(e.item);
    o.landed = false;
    if (o.flat) {
      const set = e.item === 'oil' ? this.geo.oil : this.geo.splat; o.flat.geometry = set[(e.seed || 0) % set.length];
      o.turn = (e.seed || 0) % 6; o.flat.visible = e.item === 'oil'; if (o.flat.visible) this._lay(o, e);
    }
    if (o.bomb) { o.bomb.visible = true; o.puff = 0; }
    return o;
  }
  _lay(o, e) {
    const p = this.track.lane(e.cut).project(e.x, e.z, e.s), g = this._ground(p.s, p.lateral, {}, e.cut);
    o.group.position.set(g.x, g.y + 0.05, g.z); o.group.rotation.set(g.pitch, g.yaw, 0); o.flat.rotation.y = o.turn;
  }

  _update(o, e, dt, now) {
    const g = o.group;
    if (e.item === 'wrench') {
      g.position.set(e.x, e.y + 0.25, e.z); g.rotation.y = e.yaw; o.spin.rotation.z = -e.t * 17;
    } else if (e.item === 'drone') {
      g.position.set(e.x, e.y, e.z); g.rotation.y = e.yaw; o.body.rotation.set(0.24, 0, Math.sin(e.t * 5) * 0.12);
      const on = (e.t * 5) % 1 < 0.5; // police-style alternating strobe
      for (const [l, lit, m] of [[o.red, on, this.mat.red], [o.blue, !on, this.mat.blue]]) { l.m.material = lit ? m : this.mat.off; l.s.visible = lit; }
    } else if (e.item === 'clamp') {
      g.position.set(e.x, e.y + 0.2, e.z); g.rotation.y = e.yaw; o.body.rotation.set(0.2, 0, Math.sin(e.t * 7) * 0.25); o.lamp.material.opacity = 0.25 + 0.5 * Math.abs(Math.sin(e.t * 9));
      if ((o.puff = (o.puff || 0) - dt) <= 0) { o.puff = 0.04; this.fx?.smoke?.(e.x, e.y + 0.3, e.z, { size: 0.7, life: 0.5, alpha: 0.5, color: '#ffb35a' }); }
    } else if (e.item === 'oil') {
      const u = Math.min(1, e.t / 0.35), k = (1 - (1 - u) ** 3) * Math.min(1, (OIL_LIFE - e.t) / 0.8);
      o.flat.scale.set(Math.max(0.01, k), 1, Math.max(0.01, k));
    } else if (e.item === 'smoke') this._updateSmoke(o, e, dt);
    else if (e.item === 'paint') {
      if (e.landed && !o.landed) {
        o.landed = true; o.bomb.visible = false; o.flat.visible = true; this._lay(o, e); this._burst(e.x, e.y + 0.4, e.z, 40, 13);
        this.fx?.paintSplat?.(e.x, e.y, e.z, DYE);
      }
      if (!o.landed) { g.position.set(e.x, e.y, e.z); g.rotation.set(0, e.yaw, 0); o.bomb.rotation.set(e.t * 9, 0, e.t * 4); o.bomb.scale.setScalar(1 + 0.12 * Math.sin(e.t * 30)); return; }
      const t = e.t - PAINT_FLIGHT, k = 1 - Math.pow(2, -14 * t);
      o.flat.scale.set(0.15 + 0.85 * k, 1, 0.15 + 0.85 * k); o.flat.material.uniforms.uFade.value = Math.min(1, (PAINT_PUDDLE - t) / 1.2);
    }
  }

  /** The bomb stays where it fell, face up the road, and pours out smoke until just before the cloud ends. */
  _updateSmoke(o, e, dt) {
    const g = o.group, b = o.bomb, fx = this.fx, t = e.t - PAINT_FLIGHT; g.rotation.set(0, e.yaw, 0); o.puff -= dt;
    if (!e.landed) {
      g.position.set(e.x, e.y, e.z); b.scale.setScalar(1); b.rotation.set(Math.sin(e.t * 8) * 0.3, Math.sin(e.t * 6) * 0.35, Math.sin(e.t * 10) * 0.35);
      if (o.puff <= 0) { o.puff = 0.03; fx?.smoke?.(e.x, e.y + 1.2, e.z, { size: 0.6, life: 0.6, alpha: 0.5, color: SMOKE_COLORS[0] }); }
      return;
    }
    if (!o.landed) {
      o.landed = true; o.puff = 0; fx?.shockwave?.(e.x, e.y + 0.2, e.z, SMOKE_RADIUS, SMOKE_COLORS[0]);
      for (let i = 0; i < 22; i++) { const a = i * 2.4, v = 5 + (i % 5) * 2.4; fx?.smoke?.(e.x, e.y + 0.8, e.z, { size: 3.6, life: 2, alpha: 1, vx: Math.cos(a) * v, vy: 1.2, vz: Math.sin(a) * v, color: SMOKE_COLORS[i % 3] }); }
    }
    const left = SMOKE_TIME - t, k = Math.min(1, left / 0.5);
    g.position.set(e.x, e.y + SMOKE_BOMB_R * k, e.z); b.rotation.set(0, Math.sin(t * 5) * 0.12, Math.sin(t * 7) * 0.12 * k); b.scale.setScalar(Math.max(0.01, k * (1 + 0.05 * Math.sin(t * 22))));
    for (let n = 0; o.puff <= 0 && n < 6; n++) {
      o.puff += 0.02; if (left < 1.5) continue;
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * (SMOKE_RADIUS - 2.5);
      fx?.smoke?.(e.x + Math.cos(a) * r, e.y - 0.8 + Math.random() * 2.6, e.z + Math.sin(a) * r, { size: 4, life: 2, alpha: 1, vy: 0.3, rise: 0.3, color: SMOKE_COLORS[(Math.random() * 3) | 0] });
    }
    o.puff = Math.max(o.puff, -0.02);
  }

  /** Something vanished before its time: it hit somebody (or ran out of bounces). */
  _finish(o) {
    const { x, y, z } = o.last, fx = this.fx;
    if (o.kind === 'drone' || o.kind === 'clamp') { this._burst(x, y, z, 10, 10); fx?.explosion?.(x, y, z, 0.7); }
    if (o.kind === 'wrench' && y > -15) { this._burst(x, y, z, 6, 8); fx?.sparks?.(x, y, z, { x: 0, y: 1, z: 0 }, '#ffe08a', 14); }
  }

  /** Call once per rendered frame after the karts were positioned. */
  sync(world, karts, dt, now) {
    time.value = now % 1000; this.frame++;
    if (world.epoch !== this.epoch) { this.reset(); this.epoch = world.epoch; }
    this._syncBoxes(world.boxes, dt, now);
    for (const e of world.entities.values()) {
      let o = this.live.get(e.eid);
      if (!o) { o = this._start(e); o.last = { x: 0, y: 0, z: 0 }; this.live.set(e.eid, o); }
      o.frame = this.frame; o.last.x = e.x; o.last.y = e.y; o.last.z = e.z;
      if (o.kind) this._update(o, e, dt, now);
    }
    for (const [eid, o] of this.live) if (o.frame !== this.frame) { this.live.delete(eid); if (o.kind) { this._finish(o); this._free(o); } }
    this._syncShields(karts, dt, now); this._syncComets(karts, dt, now); this._syncRings(dt); this._syncShards(dt);
  }

  _syncRings(dt) {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.t += dt;
      r.waves.forEach((m, k) => {
        const u = (r.t - k * 0.07) / 0.42; m.visible = u > 0 && u < 1; if (!m.visible) return;
        const rad = 1.5 + (HORN_RADIUS - 1.5) * (1 - (1 - u) ** 2); m.scale.set(rad, (2.4 - k * 0.5) * (1 - u * 0.5), rad); m.material.uniforms.uFade.value = 1 - u * u;
      });
      if (r.t > 0.6) { this.rings.splice(i, 1); this._free(r); }
    }
  }

  _syncShields(karts, dt, now) {
    for (const k of karts) if (k.shieldT > 0 && !(k.wreckT > 0) && !this.shields.has(k.id)) { const o = this._get('bubble'); o.t = 0; o.pop = 0; o.left = k.shieldT; this.shields.set(k.id, o); }
    for (const [id, o] of this.shields) {
      let k = null; for (const c of karts) if (c.id === id) k = c;
      const on = k && k.shieldT > 0 && !(k.wreckT > 0) && !o.pop;
      o.t += dt;
      if (on) o.left = k.shieldT;
      else { if (!o.pop && o.left > 0.3) this._burst(o.group.position.x, o.group.position.y, o.group.position.z, 12, 9); o.pop += dt / 0.22; if (!k || o.pop >= 1) { this.shields.delete(id); this._free(o); continue; } }
      const s = (1 - Math.pow(2, -10 * o.t) * Math.cos(o.t * 16)) * (1 + o.pop * 0.5) * (1 + 0.012 * Math.sin(now * 6));
      o.group.position.set(k.x, k.y + 0.95 + (k.hopY || 0), k.z); o.group.rotation.set(k.pitch || 0, k.yaw, 0);
      o.ball.scale.set(1.75 * s, 1.62 * s, 2.45 * s); o.badges.forEach((m, i) => { m.position.set(0, -0.1, (i ? -2.42 : 2.42) * s); m.scale.setScalar(Math.max(0.001, 1.05 * s * (1 - o.pop))); });
      const ending = on && k.shieldT < 2 ? 0.45 + 0.55 * Math.abs(Math.sin(k.shieldT * 7)) : 1;       // blinks during its last two seconds
      o.ball.material.uniforms.uFade.value = (1 - o.pop) * ending;
    }
  }

  _syncComets(karts, dt, now) {
    for (const k of karts) if (k.runawayT > 0 && !this.comets.has(k.id)) { const o = this._get('comet'); o.on = 0; this.comets.set(k.id, o); }
    for (const [id, o] of this.comets) {
      const k = karts.find((c) => c.id === id), on = k && k.runawayT > 0;
      o.on = Math.min(1, Math.max(0, o.on + (on ? dt / 0.25 : -dt / 0.35)));
      if (!k || (!on && o.on <= 0)) { this.comets.delete(id); this._free(o); continue; }
      const s = o.on * (1 + 0.04 * Math.sin(now * 40));
      o.group.position.set(k.x, k.y + 0.85 + (k.hopY || 0), k.z); o.group.rotation.set(-(k.pitch || 0), k.yaw, 0);
      o.ball.scale.set(s, s, 0.6 + 0.5 * o.on); o.ball.material.uniforms.uFade.value = o.on;
      if (on && (o.puff = (o.puff || 0) - dt) <= 0) {                                     // burning tyre tracks
        o.puff = 0.02; const c = Math.cos(k.yaw), n = Math.sin(k.yaw), w = (o.side = -(o.side || 1)) * 1.1;
        this.fx?.flame?.(k.x - n * 1.6 - c * w, k.y + 0.35, k.z - c * 1.6 + n * w, k.vx * 0.45, 1.6, k.vz * 0.45, '#ff7a1a');
      }
    }
  }

  /** Clear everything at once, without hit effects. */
  reset() {
    for (const o of this.live.values()) if (o.kind) this._free(o);
    for (const o of this.shields.values()) this._free(o);
    for (const o of this.comets.values()) this._free(o);
    for (const o of this.rings) this._free(o);
    this.live.clear(); this.shields.clear(); this.comets.clear(); this.rings.length = 0;
  }
}

// ---------------------------------------------------------------- HUD icons
const INK = '#1a1033';
/** Crisp cartoon icon on a transparent canvas of size x size px. Unknown ids give an empty canvas. */
export function renderItemIcon(itemId, size = 128, map = {}) {
  const cv = document.createElement('canvas'); cv.width = cv.height = Math.max(1, Math.round(size));
  const c = cv.getContext('2d'); c.scale(cv.width / 100, cv.width / 100); c.translate(3, 3); c.scale(0.94, 0.94); c.lineJoin = c.lineCap = 'round';
  if (Object.hasOwn(ICONS, itemId ?? '')) ICONS[itemId](c, !!map.teacher && teacher.naturalWidth > 0);
  return cv;
}
const lin = (c, x0, y0, x1, y1, ...cols) => { const g = c.createLinearGradient(x0, y0, x1, y1); cols.forEach((k, i) => g.addColorStop(i / (cols.length - 1), k)); return g; };
const rad = (c, x, y, r, ...cols) => { const g = c.createRadialGradient(x, y, 0, x, y, r); cols.forEach((k, i) => g.addColorStop(i / (cols.length - 1), k)); return g; };
/** Outline behind, fill on top, so the ink never eats into the shape. */
function shape(c, path, fill, w = 9) { const p = typeof path === 'string' ? new Path2D(path) : path; if (w) { c.strokeStyle = INK; c.lineWidth = w; c.stroke(p); } c.fillStyle = fill; c.fill(p); return p; }
const circle = (x, y, r, ry = r) => { const p = new Path2D(); p.ellipse(x, y, r, ry, 0, 0, Math.PI * 2); return p; };
const rrect = (x, y, w, h, r) => { const p = new Path2D(); p.roundRect(x, y, w, h, r); return p; };
const shine = (c, d, w = 4, a = 0.85) => { c.strokeStyle = `rgba(255,255,255,${a})`; c.lineWidth = w; c.stroke(new Path2D(d)); };
function dye(c, clip, x, y, r) {    // tie-dye spiral
  c.save(); c.clip(clip);
  for (let i = 0; i < 10; i++) {
    c.beginPath(); c.moveTo(x, y);
    for (let k = 0; k <= 20; k++) { const q = (k / 20) * r, a = i * 0.6283 + k * 0.13; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
    for (let k = 20; k >= 0; k--) { const q = (k / 20) * r, a = (i + 1.06) * 0.6283 + k * 0.13; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
    c.fillStyle = DYE[i % 5]; c.fill();
  }
  c.restore();
}
const ICONS = {
  nitro(c, his) {
    c.save(); c.translate(50, 50); c.rotate(0.42);
    shape(c, 'M-11 26 C-22 34 -13 42 -4 50 C-3 44 -1 43 0 50 C5 44 20 38 11 26Z', lin(c, 0, 26, 0, 48, '#fff3a0', '#ffb21f', '#ff4a1f'));
    shape(c, rrect(-19, -26, 38, 54, 12), lin(c, -19, 0, 19, 0, '#1550d8', '#35b8ff', '#0f39b0'));
    shape(c, rrect(-9, -38, 18, 11, 3), lin(c, -9, 0, 9, 0, '#8d97ad', '#ffffff', '#7a849b'), 8);
    shape(c, rrect(-14, -46, 28, 9, 4), lin(c, -14, 0, 14, 0, '#c91c33', '#ff5c5c', '#a51029'), 8);
    c.fillStyle = '#ffd21f'; c.fillRect(-19, -13, 38, 28);
    if (his) c.drawImage(teacher, -19, -18, 38, 38); else shape(c, 'M4 -12 L-11 4 L-2 4 L-5 14 L11 -2 L2 -2Z', '#fff', 5);
    shine(c, 'M-12 -17 L-12 -16 M-12 19 L-12 20', 5); c.restore();
  },
  wrench(c) {
    c.save(); c.translate(45, 53); c.rotate(0.7); c.scale(0.93, 0.93);
    const metal = lin(c, -14, 0, 24, 0, '#8794ad', '#f7faff', '#a9b5ca');
    shape(c, 'M-9 -34 H8 V6 H-9Z', metal);
    shape(c, 'M-10 4 H10 L13 42 Q12 49 5 49 H-5 Q-12 49 -13 42Z', lin(c, -13, 0, 13, 0, '#c4122c', '#ff4b55', '#a00d26'));
    shape(c, 'M-13 -47 H22 Q32 -45 32 -37 V-31 L10 -31 Q-6 -29 -13 -22Z', metal);
    shape(c, 'M-17 -15 H12 L31 -19 V-10 Q26 0 12 0 H-17Z', lin(c, 0, -18, 0, 2, '#ffe071', '#ff9d1a'));
    c.fillStyle = INK; c.fill(circle(0, 41, 3.6));
    c.strokeStyle = INK; c.lineWidth = 2.6; c.stroke(new Path2D('M-11 -11 V-4 M-6 -11 V-4 M-1 -11 V-4'));
    shine(c, 'M-6 12 L-7 32', 4, 0.7); shine(c, 'M-6 -42 H18', 4); c.restore();
  },
  drone(c) {
    c.translate(4, 3); c.scale(0.92, 0.92);
    c.strokeStyle = INK; c.lineWidth = 15; const arms = new Path2D('M22 34 L50 54 L78 34'); c.stroke(arms); c.strokeStyle = '#5a6cf0'; c.lineWidth = 7; c.stroke(arms);
    for (const x of [20, 80]) { shape(c, rrect(x - 4, 24, 8, 14, 3), '#c9d1e6', 7); shape(c, circle(x, 23, 17, 5.5), lin(c, x - 17, 0, x + 17, 0, '#ffd21f', '#fff6c0', '#ffb01f'), 7); }
    shape(c, 'M33 76 V84 M67 76 V84 M25 85 H41 M59 85 H75', 'transparent', 8); c.strokeStyle = '#aab4d0'; c.lineWidth = 3; c.stroke(new Path2D('M33 74 V84 M67 74 V84 M25 85 H41 M59 85 H75'));
    shape(c, rrect(35, 31, 15, 15, 4), rad(c, 42, 37, 12, '#ffb0b0', '#ff1f3a')); shape(c, rrect(50, 31, 15, 15, 4), rad(c, 58, 37, 12, '#b8e0ff', '#1f6bff'));
    shape(c, circle(50, 59, 30, 19), lin(c, 0, 40, 0, 78, '#ffffff', '#dfe5f5', '#8f9cc4'));
    c.save(); c.clip(circle(50, 59, 30, 19)); c.fillStyle = '#28307a'; c.fillRect(15, 64, 70, 20); c.restore();
    shape(c, circle(50, 60, 11), '#fff', 7); c.fillStyle = rad(c, 47, 57, 12, '#ff9a9a', '#ff1f3a', '#8a0720'); c.fill(circle(50, 60, 9)); c.fillStyle = '#fff'; c.fill(circle(46.5, 56, 2.8));
    shine(c, 'M27 53 Q30 46 37 44', 4);
  },
  oil(c) {
    shape(c, 'M12 76 C4 66 20 60 28 62 C32 52 50 54 54 59 C64 52 80 54 80 62 C94 62 98 74 86 79 C84 90 62 88 56 85 C44 94 26 92 26 84 C18 86 12 82 12 76Z', '#2a2347');
    c.save(); c.clip(new Path2D('M12 76 C4 66 20 60 28 62 C32 52 50 54 54 59 C64 52 80 54 80 62 C94 62 98 74 86 79 C84 90 62 88 56 85 C44 94 26 92 26 84 C18 86 12 82 12 76Z'));
    ['#ff3fa4', '#ffd21f', '#25e0b4', '#3a7bff'].forEach((k, i) => { c.strokeStyle = k; c.lineWidth = 3.4; c.globalAlpha = 0.9; c.beginPath(); c.ellipse(52, 73, 37 - i * 4.2, 14 - i * 2.6, 0, 0.2, 2.9); c.stroke(); }); c.restore();
    shape(c, 'M52 6 C58 24 74 34 74 49 A22 21 0 0 1 30 49 C30 34 46 24 52 6Z', lin(c, 34, 14, 70, 70, '#7a6bb0', '#3a2f66', '#120c26'));
    shine(c, 'M39 50 Q38 41 45 34', 5.5); shine(c, 'M43 60 L43.5 60.4', 5); c.strokeStyle = '#ff5fb8'; c.lineWidth = 3.5; c.stroke(new Path2D('M67 48 Q67 60 56 63')); shine(c, 'M20 70 Q24 66 29 67', 3.5, 0.7);
  },
  paint(c) {
    const splat = 'M47 17 C50 3 63 5 61 19 C60 26 68 25 73 20 C84 10 95 20 85 30 C78 37 82 41 90 42 C100 45 97 57 87 56 C79 55 77 60 83 67 C93 79 82 90 71 80 C65 74 61 77 61 84 C61 97 48 98 47 86 C46 78 40 78 35 84 C26 95 13 88 20 77 C25 69 21 66 13 66 C2 65 3 52 14 52 C22 52 22 46 16 41 C5 32 13 19 25 26 C35 32 45 28 47 17Z';
    dye(c, shape(c, splat, '#fff'), 50, 52, 62);
    shape(c, 'M62 25 Q70 12 80 14', 'transparent', 10); c.strokeStyle = '#ffe9c0'; c.lineWidth = 4; c.stroke(new Path2D('M62 25 Q70 12 80 14')); shape(c, 'M82 3 L85 11 L93 10 L87 16 L91 24 L83 20 L76 25 L78 16 L72 10 L80 11Z', '#ffd21f', 5);
    c.save(); c.translate(61, 31); c.rotate(0.5); shape(c, rrect(-10, -7, 20, 12, 3), lin(c, -10, 0, 10, 0, '#7a849b', '#ffffff', '#8d97ad'), 8); c.restore();
    shape(c, circle(48, 54, 25), rad(c, 40, 43, 38, '#6d5fae', '#2f2558', '#140d2c'));
    c.save(); c.clip(circle(48, 54, 25)); dye(c, new Path2D('M20 58 C30 50 34 66 44 58 C52 52 58 66 76 54 V90 H20Z'), 48, 66, 40); c.restore();
    shine(c, 'M31 51 Q32 41 40 36', 6);
  },
  shield(c, his) {
    const p = 'M50 7 C62 16 74 19 87 19 C89 52 80 78 50 94 C20 78 11 52 13 19 C26 19 38 16 50 7Z', s = shape(c, p, lin(c, 0, 8, 0, 94, '#e8f7ff', '#7fc4ff', '#2a62d8', '#16205c', '#ffcdb0', '#fff4e2', '#9a86d8'), 10);
    c.save(); c.clip(s); c.fillStyle = 'rgba(255,255,255,.8)'; c.fill(new Path2D('M62 0 L78 0 L38 100 L22 100Z')); c.fillStyle = 'rgba(255,255,255,.55)'; c.fill(new Path2D('M85 0 L90 0 L50 100 L45 100Z')); c.restore();
    c.strokeStyle = '#fff'; c.lineWidth = 4; c.stroke(new Path2D('M50 14 C61 21 71 24.500 81 25 C82 51 74 73 50 87 C26 73 18 51 19 25 C29 24.500 39 21 50 14Z'));
    if (his) c.drawImage(teacher, 24, 24, 52, 52); else shape(c, 'M50 34 l5 9 10 -3 -3 10 9 5 -9 5 3 10 -10 -3 -5 9 -5 -9 -10 3 3 -10 -9 -5 9 -5 -3 -10 10 3Z', lin(c, 0, 34, 0, 76, '#ffe67a', '#ff9d1a'), 7);
  },
  horn(c) {
    c.save(); c.translate(44, 53); c.rotate(-0.3); c.scale(0.9, 0.9);
    for (const [r, k] of [[27, '#ffd21f'], [39, '#ff4fa3']]) { const a = new Path2D(); a.arc(14, 0, r, -0.62, 0.62); c.strokeStyle = INK; c.lineWidth = 13; c.stroke(a); c.strokeStyle = k; c.lineWidth = 6; c.stroke(a); }
    shape(c, rrect(-42, -11, 15, 22, 7), lin(c, 0, -11, 0, 11, '#ff6b7c', '#e01636', '#8f0b24'));
    shape(c, 'M-28 -7 C-10 -8 2 -14 14 -29 Q24 0 14 29 C2 14 -10 8 -28 7Z', lin(c, 0, -28, 0, 28, '#fff3b0', '#ffc21f', '#d9790a'));
    shape(c, circle(15, 0, 9, 29), lin(c, 0, -28, 0, 28, '#ffdf6e', '#a84d06'), 8); c.fillStyle = '#4a1d10'; c.fill(circle(16, 0, 5, 21));
    shine(c, 'M-20 -3 C-8 -4 -1 -8 6 -15', 4.5); c.restore();
  },
  runaway(c) {                      // a brake pedal that came off, on fire
    c.save(); c.translate(50, 50); c.rotate(0.3);
    shape(c, 'M-27 8 C-46 -6 -36 -24 -28 -42 C-22 -34 -18 -32 -14 -34 C-14 -44 -6 -50 2 -54 C2 -44 8 -40 14 -38 C18 -42 20 -46 20 -50 C36 -34 46 -10 28 10Z', lin(c, 0, -52, 0, 10, '#ff2f6e', '#ff7a1a', '#ffd21f'));
    c.fillStyle = '#fff3a0'; c.fill(new Path2D('M-16 6 C-26 -8 -14 -16 -10 -24 C-4 -18 2 -20 4 -28 C12 -20 24 -8 16 6Z'));
    shape(c, rrect(-6, 24, 12, 26, 4), lin(c, -6, 0, 6, 0, '#8794ad', '#f7faff', '#8d97ad'));
    shape(c, rrect(-29, -6, 58, 34, 8), lin(c, 0, -6, 0, 28, '#4b5478', '#1b2250'));
    c.strokeStyle = '#dfe7f2'; c.lineWidth = 5; c.stroke(new Path2D('M-17 3 V19 M-6 3 V19 M6 3 V19 M17 3 V19')); c.restore();
  },
  clamp(c) {
    const jaw = new Path2D(); jaw.arc(50, 48, 33, Math.PI * 0.72, Math.PI * 2.28);
    c.strokeStyle = INK; c.lineWidth = 25; c.stroke(jaw); c.strokeStyle = lin(c, 14, 12, 84, 80, '#fff09a', '#ffc21f', '#e08a08'); c.lineWidth = 15; c.stroke(jaw);
    shape(c, 'M22 66 L40 78 L32 92 L14 80Z', '#ff7a1a'); shape(c, 'M78 66 L60 78 L68 92 L86 80Z', '#ff7a1a');
    shape(c, 'M41 26 H59 L72 39 V57 L59 70 H41 L28 57 V39Z', lin(c, 0, 26, 0, 70, '#ff6b7c', '#e01636', '#a00d26'));
    shape(c, rrect(34, 42, 32, 12, 3), '#fff', 0); shine(c, 'M25 32 Q32 21 44 18', 4.5);
  },
  smoke(c) {
    shape(c, 'M20 92 C4 92 2 74 15 71 C14 60 30 56 36 65 H64 C70 56 86 60 85 71 C98 74 96 92 80 92Z', lin(c, 0, 58, 0, 92, '#ffffff', '#bcb3d0'));
    shape(c, 'M58 16 Q64 4 78 8', 'transparent', 10); c.strokeStyle = '#ffe0a8'; c.lineWidth = 4; c.stroke(new Path2D('M58 16 Q64 4 78 8')); shape(c, circle(80, 9, 5), '#ff7a1a', 6);
    shape(c, rrect(41, 9, 20, 13, 3), lin(c, 41, 0, 61, 0, '#7a849b', '#ffffff', '#8d97ad'), 8);
    shape(c, circle(50, 50, 33), rad(c, 40, 36, 48, '#6d5fae', '#2f2558', '#140d2c'));
    if (smokeFace.naturalWidth) c.drawImage(smokeFace, 13, 13, 74, 74); else shine(c, 'M27 47 Q28 34 39 27', 6);
  },
};
