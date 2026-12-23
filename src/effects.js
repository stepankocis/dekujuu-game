// Particles, explosions, skid marks and flying debris.
//
// Billboards are simulated on the GPU: a particle is written once into a ring buffer when it is
// spawned and the vertex shader works out its position, size and age from uTime. So live particles
// cost no CPU, there is no per-frame allocation, and any number of cameras can render them.
//   puffs  - premultiplied alpha: smoke, dust, steam, fireballs, flames, paint blobs, ground rings
//   sparks - additive: velocity-stretched streaks, glows, flashes
//   chunks - InstancedMesh, simulated on the CPU (bounce): debris and confetti
//   skids  - ring buffer of quads
import * as THREE from 'three';

const SMOKE = 0, FIRE = 1, FLAME = 2, BLOB = 3, RING = 4, GLOW = 5;   // puff kinds. RING and up lie flat
const STREAK = 0, ORB = 1, FLASH = 2;                                 // spark kinds
const FLOATS = 20;                  // per particle: 5 vec4
const BIG = 900, SMALL = 2100;      // separate puff rings so tyre smoke can never eat a fireball
const SPARKS = 1500, CHUNKS = 420, SKIDS = 3072;
const SKID_LIFE = 8, SKID_STEP = 0.7, SKID_BREAK = 3;
const { random, min, max, sin, cos, sqrt, PI } = Math;
const rnd = (a, b) => a + random() * (b - a);
const num = (v, d) => (Number.isFinite(v) ? v : d);

// ---- colours: number, '#hex'/css string, THREE.Color or [r,g,b] -> linear, without allocating
const colorCache = new Map();
const WHITE = new THREE.Color(1, 1, 1), tmpColor = new THREE.Color();
function toColor(c, fallback = WHITE) {
  if (c == null) return fallback;
  if (c.isColor) return c;
  if (Array.isArray(c)) return tmpColor.setRGB(num(c[0], 1), num(c[1], 1), num(c[2], 1));
  let out = colorCache.get(c);
  if (!out) {
    if (colorCache.size > 512) colorCache.clear();
    colorCache.set(c, out = new THREE.Color(c));
  }
  return out;
}
// one of a list of colours; a plain [r,g,b] or a single colour is passed through
const pick = (list, fallback) => {
  if (list == null) list = fallback;
  const rgb = Array.isArray(list) && list.length === 3 && list[0] <= 1 && list[1] <= 1 && list[2] <= 1;
  if (Array.isArray(list) && list.length && !rgb) return toColor(list[(random() * list.length) | 0]);
  return toColor(list);
};
const DUST = new THREE.Color(0xc9a878), SMOKE_GREY = new THREE.Color(0xd5d3d0), STEAM = new THREE.Color(0xffffff);
const SPARK = new THREE.Color(0xffb03a), FLAME_ORANGE = new THREE.Color(0xff8a1e), RUBBER = new THREE.Color(0x0b0a0d);
const WRECK_COLORS = [0x2a2a30, 0x15151a, 0x6b6257, 0x8a4a2a, 0xb8b2a6, 0x3b3440];
const PAINT_COLORS = [0x18b7c4, 0xe81e8c, 0xff7a1a, 0x3a49d8, 0xffd21f];
const CONFETTI = [0xff3f6e, 0xffd21f, 0x18b7c4, 0x59d92b, 0x7a2fd0, 0xff7a1a, 0xffffff];

// ---- tiling noise: r = billowy height, gb = its slope, a = wispy fbm
function noiseTexture(N) {
  let seed = 1234567;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 8) / 16777216;
  const height = new Float32Array(N * N), wisp = new Float32Array(N * N);
  const worley = (cells, amp) => {
    const px = [], py = [], s = N / cells;
    for (let i = 0; i < cells * cells; i++) { px.push(rand()); py.push(rand()); }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / s, v = y / s, cx = u | 0, cy = v | 0;
      let best = 9;
      for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
        const k = ((cy + j + cells) % cells) * cells + ((cx + i + cells) % cells);
        const dx = cx + i + px[k] - u, dy = cy + j + py[k] - v, d = dx * dx + dy * dy;
        if (d < best) best = d;
      }
      height[y * N + x] += amp * max(0, 1 - best);       // rounded cauliflower lumps
    }
  };
  const value = (cells, amp) => {
    const g = new Float32Array(cells * cells), s = N / cells;
    for (let i = 0; i < g.length; i++) g[i] = rand();
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / s, v = y / s, cx = u | 0, cy = v | 0, nx = (cx + 1) % cells, ny = (cy + 1) % cells;
      let a = u - cx, b = v - cy; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
      const top = g[cy * cells + cx] * (1 - a) + g[cy * cells + nx] * a;
      const bot = g[ny * cells + cx] * (1 - a) + g[ny * cells + nx] * a;
      wisp[y * N + x] += amp * (top * (1 - b) + bot * b);
    }
  };
  worley(5, 0.56); worley(11, 0.28); worley(23, 0.16);
  value(5, 0.42); value(10, 0.27); value(21, 0.17); value(43, 0.09); value(90, 0.05);
  const norm = (a) => {
    let lo = 9, hi = -9;
    for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; }
    for (let i = 0; i < a.length; i++) a[i] = (a[i] - lo) / (hi - lo);
  };
  norm(height); norm(wisp);
  const data = new Uint8Array(N * N * 4), slope = 127 * N / 20;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, h = (xx, yy) => height[((yy + N) % N) * N + ((xx + N) % N)];
    data[i * 4] = height[i] * 255;
    data[i * 4 + 1] = min(255, max(0, 127.5 + (h(x - 1, y) - h(x + 1, y)) * slope));
    data[i * 4 + 2] = min(255, max(0, 127.5 + (h(x, y - 1) - h(x, y + 1)) * slope));
    data[i * 4 + 3] = wisp[i] * 255;
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// ---- shaders
const VERT = /* glsl */`
#include <common>
#ifndef SPARK
  #include <lights_pars_begin>
#endif
attribute vec4 aPos;   // xyz, birth
attribute vec4 aVel;   // xyz, life
attribute vec4 aSize;  // start radius, end radius, drag, vertical acceleration
attribute vec4 aCol;   // rgb, alpha
attribute vec4 aMisc;  // seed, kind, heat (or streak length), spin
uniform float uTime;
#ifdef USE_FOG
  uniform vec3 fogColor;
#endif
varying vec2 vUv;
varying vec4 vCol;
varying vec4 vMisc;    // seed, kind, heat, age 0..1
varying vec4 vLight;   // view depth, near fade, seconds alive, wisp scale
varying vec3 vAmb;
varying vec3 vSun;
varying vec3 vSunDir;

void main() {
  float tau = uTime - aPos.w, age = tau / aVel.w, kind = aMisc.y;
  if (tau < 0.0 || age >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float k = max(aSize.z, 0.01), decay = exp(-k * tau);
  vec3 g = vec3(0.0, aSize.w / k, 0.0);
  vec3 p = aPos.xyz + g * tau + (aVel.xyz - g) * (1.0 - decay) / k;
  vec3 vel = g + (aVel.xyz - g) * decay;
  vec2 corner = position.xy;
  vUv = corner; vCol = aCol; vMisc = vec4(aMisc.xyz, age);
  vAmb = vec3(1.0); vSun = vec3(0.0); vSunDir = vec3(0.0, 1.0, 0.0);
  float bias = 0.0;
  vec4 mv;

#ifdef SPARK
  mv = viewMatrix * vec4(p, 1.0);
  float dist = max(-mv.z, 0.1);
  if (kind < 0.5) {
    // streak: a quad from the head back along the velocity, never thinner than about a pixel
    float w = max(aSize.x * (1.0 - age * 0.6), dist * 0.0011);
    vec3 vv = mat3(viewMatrix) * vel;
    vec3 tail = mv.xyz - vv * aMisc.z;
    if (tail.z > -0.2) tail.z = -0.2;
    vec2 ax = mv.xy / dist - tail.xy / max(-tail.z, 0.2);
    ax = length(ax) > 1e-5 ? normalize(ax) : vec2(0.0, 1.0);
    vec2 side = vec2(-ax.y, ax.x);
    mv.xyz = mix(tail, mv.xyz, corner.y * 0.5 + 0.5);
    mv.xy += side * corner.x * w + ax * corner.y * w;
  } else {
    float s = mix(aSize.x, aSize.y, 1.0 - (1.0 - age) * (1.0 - age));
    mv.xy += corner * s;
    bias = kind > 1.5 ? s * 1.6 : s * 1.1;
  }
  vLight = vec4(dist, 1.0, tau, 1.0);
#else
  float grow = kind == 1.0 ? 1.0 - exp(-7.0 * tau) * 0.92 - 0.08 * (1.0 - age) : 1.0 - (1.0 - age) * (1.0 - age);
  if (kind == 4.0) grow = 1.0 - pow(1.0 - age, 2.4);
  float s = mix(aSize.x, aSize.y, grow);
  if (kind > 3.5) {
    mv = viewMatrix * vec4(p + vec3(corner.x, 0.0, corner.y) * s, 1.0);
    bias = 0.5;
  } else if (kind == 3.0) {
    // paint blob, stretched along its flight
    mv = viewMatrix * vec4(p, 1.0);
    vec2 v2 = (mat3(viewMatrix) * vel).xy;
    float sp = length(v2);
    vec2 ax = sp > 1e-3 ? v2 / sp : vec2(0.0, 1.0);
    mv.xy += vec2(-ax.y, ax.x) * corner.x * s + ax * corner.y * s * (1.0 + min(sp * 0.05, 0.9));
    s *= smoothstep(1.0, 0.8, age);
    vLight.w = 1.0;
  } else {
    mv = viewMatrix * vec4(p, 1.0);
    float a = aMisc.x * 6.2832 + aMisc.w * (1.0 - exp(-1.5 * tau)), c = cos(a), sn = sin(a);
    mv.xy += corner * s;
    vUv = mat2(c, sn, -sn, c) * corner;
    bias = min(s * 1.1, 5.0);
  }
  float dist = -mv.z;
  vLight = vec4(dist, kind > 3.5 ? 1.0 : smoothstep(0.25 * s + 0.1, 1.1 * s + 0.5, dist), tau, 1.0);

  // scene lighting, so smoke is bright by day and dark in a tunnel
  vAmb = ambientLightColor;
  vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  #if NUM_HEMI_LIGHTS > 0
    vAmb += mix(hemisphereLights[0].groundColor, hemisphereLights[0].skyColor, 0.7);
  #endif
  vSunDir = up;
  #if NUM_DIR_LIGHTS > 0
    vSunDir = directionalLights[0].direction;
    vSun = directionalLights[0].color * RECIPROCAL_PI;
  #endif
  vAmb *= RECIPROCAL_PI;
  vec3 floorLight = vec3(0.1);
  #ifdef USE_FOG
    floorLight += fogColor * 0.45;
  #endif
  vAmb = max(vAmb, floorLight);
  float bright = max(max(vAmb.r + vSun.r * 0.8, vAmb.g + vSun.g * 0.8), vAmb.b + vSun.b * 0.8);
  float cap = min(1.0, 1.05 / bright);
  vAmb *= cap; vSun *= cap;
  if (kind < 1.5) {
    float a = aMisc.x * 6.2832 + aMisc.w * (1.0 - exp(-1.5 * tau)), c = cos(a), sn = sin(a);
    vSunDir.xy = mat2(c, sn, -sn, c) * vSunDir.xy;
  }
#endif

  gl_Position = projectionMatrix * mv;
  // pull the depth towards the camera so a round puff is not sliced by the ground it sits on
  float nz = min(mv.z + bias, -0.15);
  vec4 q = projectionMatrix * vec4(mv.xy, max(nz, mv.z), 1.0);
  if (mv.z < -0.2) gl_Position.z = q.z / q.w * gl_Position.w;
}`;

const FRAG_HEAD = /* glsl */`
#include <common>
uniform sampler2D uNoise;
varying vec2 vUv;
varying vec4 vCol;
varying vec4 vMisc;
varying vec4 vLight;
varying vec3 vAmb;
varying vec3 vSun;
varying vec3 vSunDir;
#ifdef USE_FOG
  uniform vec3 fogColor;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif
float fogAmount() {
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      return 1.0 - exp(-fogDensity * fogDensity * vLight.x * vLight.x);
    #else
      return smoothstep(fogNear, fogFar, vLight.x);
    #endif
  #else
    return 0.0;
  #endif
}`;

const PUFF_FRAG = FRAG_HEAD + /* glsl */`
// temperature -> HDR colour. Keeps saturated through ACES, only the core clips to yellow-white
vec3 fire(float t) {
  vec3 c = mix(vec3(0.20, 0.035, 0.028), vec3(0.95, 0.12, 0.018), smoothstep(0.10, 0.36, t));
  c = mix(c, vec3(1.7, 0.40, 0.012), smoothstep(0.34, 0.58, t));
  c = mix(c, vec3(1.9, 0.86, 0.022), smoothstep(0.56, 0.88, t));
  return mix(c, vec3(2.7, 1.95, 0.30), smoothstep(0.95, 1.55, t));
}
void main() {
  float seed = vMisc.x, kind = vMisc.y, heat = vMisc.z, age = vMisc.w, tau = vLight.z;
  float r2 = dot(vUv, vUv), a, solid = 1.0, fogK = 1.0;
  if (r2 > 1.0) discard;
  float r = sqrt(r2);
  vec3 col;
  vec2 off = vec2(seed * 7.13, seed * 3.71);

  if (kind < 1.5) {
    vec4 n = texture2D(uNoise, vUv * 0.24 + off);
    float z = sqrt(1.0 - r2);
    if (kind > 0.5) {
      // fireball lobe: burning gas that cools from the rim inwards, then leaves sooty smoke
      vec4 m = texture2D(uNoise, vUv * 0.55 + off.yx + vec2(0.0, tau * 0.05));
      float h = n.r * 0.68 + m.r * 0.32;
      float dens = 1.02 - r - (1.0 - mix(h, m.a, 0.35)) * 0.6;
      float die = smoothstep(0.45, 1.0, age);
      a = smoothstep(0.0, mix(0.22, 0.5, min(tau * 0.8, 1.0)), dens - die * die * 0.75 * (0.35 + m.a));
      a *= 1.0 - smoothstep(0.75, 1.0, age);
      float t = heat * exp(-1.5 * tau * (1.45 - h * 0.8)) * (0.52 + dens * 1.05) + (h - 0.62) * 0.55;
      t -= tau * 0.17;
      vec3 nrm = normalize(vec3(vUv * 0.9 + (n.gb - 0.5) * 1.5 + (m.gb - 0.5) * 0.8, z * 0.9 + 0.25));
      vec3 light = vAmb * (0.65 + 0.35 * h) + vSun * (0.25 + 0.75 * clamp(dot(nrm, vSunDir) * 0.6 + 0.4, 0.0, 1.0));
      vec3 soot = vCol.rgb * light * (0.55 + 0.75 * h);
      float burn = smoothstep(0.02, 0.30, t);
      col = mix(soot, fire(t), burn);
      a *= mix(vCol.a, 1.0, burn);
      fogK = 1.0 - 0.55 * burn;
    } else {
      float w = texture2D(uNoise, vUv * 0.17 + off.yx + vec2(0.0, tau * 0.02)).a;
      float h = mix(n.r, w, 0.72);
      float dens = 1.0 - r - (1.0 - h) * (0.62 + age * 0.75);
      a = smoothstep(0.0, 0.62, dens) * vCol.a * min(1.0, tau * 14.0) * (1.0 - age) * (1.0 + 0.6 * age);
      vec3 nrm = normalize(vec3(vUv * 0.8 + (n.gb - 0.5), z + 0.3));
      vec3 light = vAmb * (0.75 + 0.25 * h) + vSun * (0.4 + 0.6 * clamp(dot(nrm, vSunDir) * 0.6 + 0.4, 0.0, 1.0));
      col = vCol.rgb * light * (0.8 + 0.3 * h);
    }
  } else if (kind < 2.5) {
    // exhaust flame: white-hot middle, coloured edge, mostly additive
    float n = texture2D(uNoise, vUv * 0.3 + off + vec2(0.0, tau)).r;
    float d = 1.0 - r - (1.0 - n) * (0.25 + age * 0.8);
    a = smoothstep(0.0, 0.45, d) * (1.0 - age * age) * vCol.a;
    float core = smoothstep(0.25, 0.8, d) * (1.0 - age);
    col = vCol.rgb * (1.7 + 1.0 * core) + vec3(1.5, 1.35, 1.2) * core * core * (1.0 - age);
    solid = 0.45; fogK = 0.4;
  } else if (kind < 3.5) {
    // glossy paint drop
    float n = texture2D(uNoise, vUv * 0.16 + off).a;
    n = mix(n, texture2D(uNoise, normalize(vUv + 1e-5) * 0.13 + off).a, 0.6);
    float edge = 1.0 - (1.0 - n) * 0.85;
    a = smoothstep(edge, edge - 0.09, r) * vCol.a * smoothstep(1.0, 0.85, age);
    vec3 nrm = normalize(vec3(vUv / edge, sqrt(max(0.05, 1.0 - r2 / (edge * edge)))));
    vec3 light = vAmb + vSun * (0.35 + 0.65 * clamp(dot(nrm, vSunDir), 0.0, 1.0));
    col = vCol.rgb * light * 1.15 * (0.75 + 0.25 * nrm.y);
    col += light * 0.55 * smoothstep(0.93, 0.985, dot(nrm, normalize(vec3(-0.35, 0.55, 0.75))));
  } else if (kind < 4.5) {
    // shockwave: a thin bright front dragging a dusty skirt
    float n = texture2D(uNoise, normalize(vUv + 1e-5) * 0.35 + off).a;
    float front = 0.93 - n * 0.07, w = mix(0.12, 0.022, sqrt(age));
    float line = smoothstep(front + 0.03, front, r) * smoothstep(front - w * 2.2, front, r);
    float skirt = smoothstep(front, front - 0.05, r) * smoothstep(0.35, 0.95, r) * (0.3 + 0.7 * n);
    float fade = (1.0 - age) * (1.0 - age * 0.5);
    a = clamp(line * 0.7 + skirt * 0.24, 0.0, 1.0) * fade * vCol.a;
    col = vCol.rgb * (0.7 + 1.3 * line * (1.0 - age * 0.6));
    solid = 0.55; fogK = 0.7;
  } else {
    // firelight on the ground
    float fall = 1.0 - r;
    a = fall * fall * fall * 1.4 * vCol.a * (1.0 - age) * (1.0 - age) * smoothstep(0.0, 0.04, tau);
    col = vCol.rgb; solid = 0.0; fogK = 0.7;
  }
  a *= vLight.y;
  if (a < 0.0015) discard;
  #ifdef USE_FOG
    col = mix(col, fogColor, fogAmount() * fogK);
  #endif
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * solid);
}`;

const SPARK_FRAG = FRAG_HEAD + /* glsl */`
void main() {
  float kind = vMisc.y, age = vMisc.w, solid = 0.0, a;
  vec3 col = vCol.rgb;
  float r = length(vUv);
  if (kind < 0.5) {
    float across = 1.0 - abs(vUv.x), along = vUv.y * 0.5 + 0.5;
    float core = across * across;
    a = core * along * along * (1.0 - age * age);
    col = col * 2.6 + vec3(1.2) * core * along * along * along * (1.0 - age);
    solid = 0.8;               // covers a little, so sparks keep their colour against a bright sky
  } else if (kind < 1.5) {
    if (r > 1.0) discard;
    a = (1.0 - r) * (1.0 - r) * (1.0 - r) * 1.3 * (1.0 - age);
    col *= 1.6;
  } else {
    // flash: soft disc with uneven rays
    if (r > 1.0) discard;
    float n = texture2D(uNoise, normalize(vUv + 1e-5) * 0.22 + vMisc.x * 5.0).a;
    float ray = pow(max(0.0, 1.0 - r / (0.3 + 0.7 * smoothstep(0.35, 0.8, n))), 1.6);
    a = (ray * 0.8 + pow(1.0 - r, 3.0)) * (1.0 - age) * (1.0 - age);
    col *= 2.2;
  }
  a *= vCol.a * (1.0 - fogAmount() * 0.6);
  if (a < 0.0008) discard;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * solid);
}`;

// ---- instanced billboards over one interleaved ring buffer (optionally split into two rings)
class Billboards {
  constructor(sizes, frag, spark, noise) {
    const cap = sizes.reduce((a, b) => a + b, 0);
    this.data = new Float32Array(cap * FLOATS);
    this.rings = [];
    let start = 0;
    for (const size of sizes) {
      this.rings.push({ start, size, head: 0, flushed: 0, uploaded: 0, r0: { start: 0, count: 0 }, r1: { start: 0, count: 0 } });
      start += size;
    }
    this.alive = 0;                 // time the last particle dies
    const buf = this.buf = new THREE.InstancedInterleavedBuffer(this.data, FLOATS, 1);
    buf.setUsage(THREE.DynamicDrawUsage);
    buf.onUpload(() => { for (const r of this.rings) r.uploaded = r.flushed; });
    const geo = this.geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    ['aPos', 'aVel', 'aSize', 'aCol', 'aMisc'].forEach((n, i) => geo.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
    geo.instanceCount = 0;
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, spark ? {} : THREE.UniformsLib.lights]);
    uniforms.uTime = this.time = { value: 0 };
    uniforms.uNoise = { value: noise };
    this.mat = new THREE.ShaderMaterial({
      uniforms, vertexShader: VERT, fragmentShader: frag, defines: spark ? { SPARK: 1 } : {},
      transparent: true, depthWrite: false, fog: true, lights: !spark, side: THREE.DoubleSide,
      blending: THREE.NormalBlending, premultipliedAlpha: true,     // additive = colour with zero alpha
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  add(ring, kind, x, y, z, vx, vy, vz, life, s0, s1, drag, acc, c, alpha, heat, spin, delay) {
    const r = this.rings[ring], d = this.data;
    let i = (r.start + (r.head++ % r.size)) * FLOATS;
    const born = this.time.value + delay;
    if (born + life > this.alive) this.alive = born + life;
    d[i++] = x; d[i++] = y; d[i++] = z; d[i++] = born;
    d[i++] = vx; d[i++] = vy; d[i++] = vz; d[i++] = life;
    d[i++] = s0; d[i++] = s1; d[i++] = drag; d[i++] = acc;
    d[i++] = c.r; d[i++] = c.g; d[i++] = c.b; d[i++] = alpha;
    d[i++] = random(); d[i++] = kind; d[i++] = heat; d[i] = spin;
  }
  flush(dt) {
    this.time.value += dt;
    const live = this.mesh.visible = this.alive > this.time.value;
    if (!live) { if (this.time.value > 600) { this.reset(); this.time.value = 0; } return; }   // keep float precision
    const ranges = this.buf.updateRanges;
    let dirty = false, top = 0;
    ranges.length = 0;
    for (const r of this.rings) {
      if (r.head) top = r.start + min(r.head, r.size);
      const n = min(r.head - r.uploaded, r.size);
      r.flushed = r.head;
      if (n <= 0) continue;
      dirty = true;
      const from = n < r.size ? (r.head - n) % r.size : 0, first = min(n, r.size - from);
      r.r0.start = (r.start + from) * FLOATS; r.r0.count = first * FLOATS; ranges.push(r.r0);
      if (n > first) { r.r1.start = r.start * FLOATS; r.r1.count = (n - first) * FLOATS; ranges.push(r.r1); }
    }
    if (dirty) this.buf.needsUpdate = true;
    this.geo.instanceCount = top;
  }
  reset() {
    for (let i = 3; i < this.data.length; i += FLOATS) this.data[i] = -1e6;
    for (const r of this.rings) { r.head = r.flushed = 0; r.uploaded = -r.size; }   // everything is dirty
    this.alive = 0; this.mesh.visible = false;
  }
}

const SKID_VERT = /* glsl */`
attribute vec4 aTint;    // rgb, alpha
attribute vec3 aMark;    // birth, across, along
uniform float uTime;
varying vec4 vTint; varying vec2 vMark; varying float vDepth;
void main() {
  float age = (uTime - aMark.x) / ${SKID_LIFE.toFixed(1)};
  if (age >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vTint = vec4(aTint.rgb, aTint.a * (1.0 - smoothstep(0.55, 1.0, age)));
  vMark = aMark.yz;
  vec4 mv = viewMatrix * vec4(position, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const SKID_FRAG = /* glsl */`
uniform sampler2D uNoise;
varying vec4 vTint; varying vec2 vMark; varying float vDepth;
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogDensity, fogNear, fogFar;
#endif
void main() {
  float e = abs(vMark.x);
  float a = smoothstep(1.0, 0.72, e) * (0.72 + 0.28 * smoothstep(0.1, 0.5, e));
  a *= 0.7 + 0.45 * texture2D(uNoise, vec2(vMark.x * 0.12, vMark.y * 0.11)).a;
  vec3 col = vTint.rgb;
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      a *= exp(-fogDensity * fogDensity * vDepth * vDepth);
    #else
      a *= 1.0 - smoothstep(fogNear, fogFar, vDepth);
    #endif
  #endif
  gl_FragColor = vec4(col, a * vTint.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ---- tyre marks: each segment is a quad sharing its first edge with the previous one
class Skids {
  constructor(noise) {
    this.pos = new Float32Array(SKIDS * 12); this.tint = new Float32Array(SKIDS * 16); this.mark = new Float32Array(SKIDS * 12);
    this.mark.fill(-1e6);
    const index = new Uint16Array(SKIDS * 6);
    for (let i = 0; i < SKIDS; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    const geo = this.geo = new THREE.BufferGeometry();
    this.attrs = [new THREE.BufferAttribute(this.pos, 3), new THREE.BufferAttribute(this.tint, 4), new THREE.BufferAttribute(this.mark, 3)];
    ['position', 'aTint', 'aMark'].forEach((n, i) => { this.attrs[i].setUsage(THREE.DynamicDrawUsage); geo.setAttribute(n, this.attrs[i]); });
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.setDrawRange(0, 0);
    this.ranges = this.attrs.map(() => [{ start: 0, count: 0 }, { start: 0, count: 0 }]);
    this.attrs[2].onUpload(() => { this.uploaded = this.flushed; });
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
    uniforms.uTime = this.time = { value: 0 };
    uniforms.uNoise = { value: noise };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms, vertexShader: SKID_VERT, fragmentShader: SKID_FRAG, transparent: true, depthWrite: false, fog: true,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
    }));
    this.mesh.frustumCulled = false; this.mesh.visible = false;
    this.head = this.flushed = this.uploaded = 0;       // absolute segment counters
    this.last = -1e9;
    this.wheels = new Map();                            // kart id -> trail state per wheel
  }
  step(id, wheel, x, y, z, nx, nz, on, color, width) {
    let list = this.wheels.get(id);
    if (!list) { if (!on) return; this.wheels.set(id, list = []); }
    let w = list[wheel];
    if (!w) { if (!on) return; w = list[wheel] = { on: false, x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, rx: 0, ry: 0, rz: 0, seg: -1, edge: false, dist: 0, alpha: 0 }; }
    if (!on) { w.on = false; return; }
    y += 0.02;
    const dx = x - w.x, dy = y - w.y, dz = z - w.z, d = sqrt(dx * dx + dy * dy + dz * dz);
    if (!w.on || d > SKID_BREAK) {
      w.on = true; w.x = x; w.y = y; w.z = z; w.seg = -1; w.edge = false; w.alpha = 0;
      return;
    }
    if (d < 0.04) return;
    // lateral axis: square to the travel, or the given normal while barely moving
    const flat = sqrt(dx * dx + dz * dz), half = width * 0.5;
    let sx, sz;
    if (flat > 0.03) { sx = -dz / flat; sz = dx / flat; } else { const n = Math.hypot(nx, nz) || 1; sx = nx / n; sz = nz / n; }
    if (!w.edge) { w.lx = w.x - sx * half; w.lz = w.z - sz * half; w.rx = w.x + sx * half; w.rz = w.z + sz * half; w.edge = true; }
    if (w.seg < 0 || this.head - w.seg > SKIDS) w.seg = this.head++;
    const o = w.seg % SKIDS, p = this.pos, t = this.tint, m = this.mark, now = this.time.value, c = toColor(color, RUBBER);
    let i = o * 12;
    p[i++] = w.lx; p[i++] = w.y; p[i++] = w.lz; p[i++] = w.rx; p[i++] = w.y; p[i++] = w.rz;
    p[i++] = x - sx * half; p[i++] = y; p[i++] = z - sz * half; p[i++] = x + sx * half; p[i++] = y; p[i++] = z + sz * half;
    const a1 = min(0.8, w.alpha + d * 0.6);
    for (let v = 0, j = o * 16; v < 4; v++) { t[j++] = c.r; t[j++] = c.g; t[j++] = c.b; t[j++] = v < 2 ? w.alpha : a1; }
    for (let v = 0, j = o * 12; v < 4; v++) { m[j++] = now; m[j++] = v & 1 ? 1 : -1; m[j++] = v < 2 ? w.dist : w.dist + d; }
    this.uploaded = min(this.uploaded, w.seg);
    this.last = now;
    if (d >= SKID_STEP) {
      w.lx = x - sx * half; w.lz = z - sz * half; w.rx = x + sx * half; w.rz = z + sz * half;
      w.x = x; w.y = y; w.z = z; w.dist += d; w.alpha = a1; w.seg = -1;
    }
  }
  flush(dt) {
    this.time.value += dt;
    if (!(this.mesh.visible = this.last + SKID_LIFE > this.time.value)) return;
    const n = min(this.head - this.uploaded, SKIDS);
    this.geo.setDrawRange(0, min(this.head, SKIDS) * 6);
    this.flushed = this.head;
    if (n <= 0) return;
    const from = n < SKIDS ? (this.head - n) % SKIDS : 0, first = min(n, SKIDS - from);
    for (let k = 0; k < 3; k++) {
      const a = this.attrs[k], stride = a.itemSize * 4, r = this.ranges[k];
      a.updateRanges.length = 0;
      r[0].start = from * stride; r[0].count = first * stride; a.updateRanges.push(r[0]);
      if (n > first) { r[1].start = 0; r[1].count = (n - first) * stride; a.updateRanges.push(r[1]); }
      a.needsUpdate = true;
    }
  }
  reset() {
    this.mark.fill(-1e6); this.head = this.flushed = 0; this.uploaded = -SKIDS; this.last = -1e9; this.mesh.visible = false;
    for (const list of this.wheels.values()) for (const w of list) if (w) { w.on = false; w.seg = -1; }
  }
}

// ---- solid bits: a CPU simulated pool, live ones packed at the front
const C = 21; // x y z  vx vy vz  axis xyz  angle spin  sx sy sz  life age  drag gravity ground  trail nextTrail
class Chunks {
  constructor() {
    // a dented block reads as torn panel, rock or (squashed flat) confetti
    const geo = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), h = (k) => { const v = sin((x * 12.9 + y * 78.2 + z * 37.7) * k) * 43758.5; return v - Math.floor(v) - 0.5; };
      p.setXYZ(i, x + h(1) * 0.55, y + h(2) * 0.4, z + h(3) * 0.55);
    }
    geo.deleteAttribute('uv'); geo.computeVertexNormals();
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide }), CHUNKS);
    // a touch of self-light keeps confetti and paint chips colourful in the shade
    this.mesh.material.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * 0.22;');
    };
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CHUNKS * 3).fill(1), 3);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.visible = false;
    this.d = new Float32Array(CHUNKS * C); this.n = 0; this.colorDirty = false;
    this.rm = { start: 0, count: 0 }; this.rc = { start: 0, count: 0 };
  }
  add(x, y, z, vx, vy, vz, sx, sy, sz, life, drag, grav, ground, color, trail) {
    const k = this.n < CHUNKS ? this.n++ : (random() * CHUNKS) | 0, d = this.d;
    let i = k * C;
    const a = rnd(0, 2 * PI), u = rnd(-1, 1), q = sqrt(1 - u * u);
    d[i++] = x; d[i++] = y; d[i++] = z; d[i++] = vx; d[i++] = vy; d[i++] = vz;
    d[i++] = cos(a) * q; d[i++] = u; d[i++] = sin(a) * q; d[i++] = rnd(0, 6); d[i++] = rnd(5, 17) * (random() < 0.5 ? -1 : 1);
    d[i++] = sx; d[i++] = sy; d[i++] = sz; d[i++] = life; d[i++] = 0; d[i++] = drag; d[i++] = grav; d[i++] = ground; d[i++] = trail; d[i] = 0;
    const c = this.mesh.instanceColor.array;
    c[k * 3] = color.r; c[k * 3 + 1] = color.g; c[k * 3 + 2] = color.b;
    this.colorDirty = true;
  }
  update(dt, fx) {
    const d = this.d, m = this.mesh.instanceMatrix.array, c = this.mesh.instanceColor.array;
    for (let k = 0; k < this.n; k++) {
      const i = k * C;
      const age = d[i + 15] += dt, life = d[i + 14];
      if (age >= life) {
        const j = --this.n;
        if (j !== k) { d.copyWithin(i, j * C, j * C + C); c.copyWithin(k * 3, j * 3, j * 3 + 3); this.colorDirty = true; k--; }
        continue;
      }
      const slow = 1 / (1 + d[i + 16] * dt), ground = d[i + 18];
      d[i + 3] *= slow; d[i + 5] *= slow; d[i + 4] = (d[i + 4] - d[i + 17] * dt) * slow;
      d[i] += d[i + 3] * dt; d[i + 1] += d[i + 4] * dt; d[i + 2] += d[i + 5] * dt;
      d[i + 9] += d[i + 10] * dt;
      const rest = min(d[i + 11], d[i + 12], d[i + 13]) * 0.5;
      if (d[i + 1] < ground + rest && d[i + 4] < 0) {
        d[i + 1] = ground + rest;
        const v = -d[i + 4] * 0.42;
        d[i + 4] = v > 1.2 ? v : 0; d[i + 3] *= 0.6; d[i + 5] *= 0.6; d[i + 10] *= v > 1.2 ? 0.7 : 0;
      }
      if (d[i + 19] > 0 && age > 0.2 && age > d[i + 20] && age < d[i + 19]) {
        d[i + 20] = age + 0.02;
        const f = 1 - age / d[i + 19];
        fx.puffs.add(0, FIRE, d[i], d[i + 1], d[i + 2], d[i + 3] * 0.1, d[i + 4] * 0.1 + 0.5, d[i + 5] * 0.1, rnd(0.5, 1.5), rnd(0.1, 0.22) + 0.25 * f, rnd(0.35, 0.6) + 0.55 * f, 2, 0.8, fx.soot, 0.4, rnd(0.1, 0.45) + 0.6 * f * f, rnd(-1, 1), 0);
      }
      // axis-angle -> matrix, shrinking away at the end of its life
      const s = min(1, (life - age) * 3), cs = cos(d[i + 9]), sn = sin(d[i + 9]), t = 1 - cs, x = d[i + 6], y = d[i + 7], z = d[i + 8];
      const a = d[i + 11] * s, b = d[i + 12] * s, e = d[i + 13] * s, o = k * 16;
      m[o] = (t * x * x + cs) * a; m[o + 1] = (t * x * y + sn * z) * a; m[o + 2] = (t * x * z - sn * y) * a; m[o + 3] = 0;
      m[o + 4] = (t * x * y - sn * z) * b; m[o + 5] = (t * y * y + cs) * b; m[o + 6] = (t * y * z + sn * x) * b; m[o + 7] = 0;
      m[o + 8] = (t * x * z + sn * y) * e; m[o + 9] = (t * y * z - sn * x) * e; m[o + 10] = (t * z * z + cs) * e; m[o + 11] = 0;
      m[o + 12] = d[i]; m[o + 13] = d[i + 1]; m[o + 14] = d[i + 2]; m[o + 15] = 1;
    }
    this.mesh.count = this.n;
    if (!(this.mesh.visible = this.n > 0)) return;
    const im = this.mesh.instanceMatrix, ic = this.mesh.instanceColor;
    this.rm.start = 0; this.rm.count = this.n * 16; im.updateRanges.length = 0; im.updateRanges.push(this.rm); im.needsUpdate = true;
    if (this.colorDirty) { this.rc.start = 0; this.rc.count = this.n * 3; ic.updateRanges.length = 0; ic.updateRanges.push(this.rc); ic.needsUpdate = true; this.colorDirty = false; }
  }
}

const NONE = Object.freeze({});
const LOBES = 34;

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.noise = noiseTexture(256);
    this.puffs = new Billboards([BIG, SMALL], PUFF_FRAG, false, this.noise);
    this.glows = new Billboards([SPARKS], SPARK_FRAG, true, this.noise);
    this.skids = new Skids(this.noise);
    this.chunks = new Chunks();
    this.soot = new THREE.Color(0x7d6470);
    this.fireGlow = new THREE.Color(2.6, 0.95, 0.18);
    this.hot = new THREE.Color(1, 0.72, 0.3);
    this.ember = new THREE.Color(1, 0.36, 0.06);
    this.ringColor = new THREE.Color(1, 0.86, 0.66);
    this.view = new THREE.Vector3(0, 0, 1);             // last camera position, for sorting a new fireball
    this.lobes = Array.from({ length: LOBES }, () => ({ x: 0, y: 0, z: 0, r: 0, d: 0 }));
    this.byDepth = (a, b) => b.d - a.d;
    this.skids.mesh.renderOrder = 1; this.puffs.mesh.renderOrder = 10; this.glows.mesh.renderOrder = 11;
    this.meshes = [this.skids.mesh, this.chunks.mesh, this.puffs.mesh, this.glows.mesh];
    for (const m of this.meshes) { m.matrixAutoUpdate = false; scene.add(m); }
  }

  /** Call once a frame, after spawning and before rendering. */
  update(dt, camera) {
    dt = min(0.1, max(0, num(dt, 0)));
    if (camera?.matrixWorld) this.view.setFromMatrixPosition(camera.matrixWorld);
    this.chunks.update(dt, this);
    this.puffs.flush(dt); this.glows.flush(dt); this.skids.flush(dt);
  }

  /** opts: {vx,vy,vz carried momentum, ground = y, colors = debris colours, debris = 24} */
  explosion(x, y, z, scale = 1, opts) {
    const S = max(0.05, num(scale, 1)), o = opts || NONE, P = this.puffs, G = this.glows;
    x = num(x, 0); y = num(y, 0); z = num(z, 0);
    const ground = num(o.ground, y), vx = num(o.vx, 0) * 0.35, vy = num(o.vy, 0) * 0.15, vz = num(o.vz, 0) * 0.35;
    const cy = y + 2.6 * S, R = 3.7 * S, V = this.view;
    // The fireball is a lumpy, slightly squat cluster. Drawn far to near, so it overlaps like a solid.
    for (let i = 0; i < LOBES; i++) {
      const L = this.lobes[i], u = 1 - 2 * (i + 0.5) / LOBES, q = sqrt(1 - u * u), a = i * 2.39996 + rnd(-0.35, 0.35);
      const rad = i % 4 === 0 ? rnd(0.1, 0.45) : rnd(0.72, 1.12);
      L.x = cos(a) * q * rad * 1.22; L.y = u * rad * 0.86 + 0.12; L.z = sin(a) * q * rad * 1.22;
      L.r = (i % 4 === 0 ? rnd(2.6, 3.3) : rnd(1.6, 2.9)) * S;
      const dx = x + L.x * R - V.x, dy = cy + L.y * R - V.y, dz = z + L.z * R - V.z;
      L.d = dx * dx + dy * dy + dz * dz;
    }
    this.lobes.sort(this.byDepth);
    P.add(0, GLOW, x, ground + 0.12, z, 0, 0, 0, 1.0, 9 * S, 17 * S, 0, 0, this.fireGlow, 0.8, 0, 0, 0);
    this.shockwave(x, ground + 0.15, z, 15 * S, this.ringColor);
    const K = 5.5;
    for (const L of this.lobes) {
      const out = sqrt(L.x * L.x + L.y * L.y + L.z * L.z);
      P.add(0, FIRE, x + L.x * R * 0.18, cy + L.y * R * 0.18, z + L.z * R * 0.18,
        L.x * R * 0.82 * K + vx, (max(cy + L.y * R, ground + L.r * 0.62) - cy - L.y * R * 0.18) * K + vy, L.z * R * 0.82 * K + vz,
        rnd(2.5, 3.9) * (0.7 + 0.3 * sqrt(S)), L.r * 0.3, L.r * 1.18, K, 1.6 * S * K * 0.35, this.soot, 0.62,
        rnd(1.15, 1.42) - out * 0.14, rnd(-1.1, 1.1), random() * 0.05);
    }
    // tongues that burst out past the ball a moment later
    for (let i = 0; i < 11; i++) {
      const a = rnd(0, 2 * PI), e = rnd(-0.05, 0.95), h = cos(e), v = rnd(24, 34) * S;
      P.add(0, FIRE, x, cy, z, cos(a) * h * v + vx, sin(e) * v + vy, sin(a) * h * v + vz, rnd(0.8, 1.7),
        0.6 * S, rnd(1.0, 1.7) * S, 5.2, 3, this.soot, 0.45, rnd(1.0, 1.25), rnd(-2, 2), rnd(0.03, 0.14));
    }
    // dirt kicked out along the ground
    for (let i = 0; i < 12; i++) {
      const a = (i + random()) / 12 * 2 * PI, v = rnd(20, 32) * S;
      P.add(0, SMOKE, x + cos(a) * S, ground + 0.7 * S, z + sin(a) * S, cos(a) * v, rnd(0.5, 2), sin(a) * v, rnd(1.2, 2.2), 0.7 * S, rnd(1.8, 2.8) * S, 3.6, 0.8, DUST, 0.42, 0, rnd(-1, 1), 0.04);
    }
    G.add(0, FLASH, x, cy, z, 0, 0, 0, 0.17, 9 * S, 15 * S, 0, 0, this.hot, 1, 0, 0, 0);
    G.add(0, ORB, x, cy, z, vx, vy, vz, 0.8, 9 * S, 13 * S, 3, 0, this.ember, 0.55, 0, 0, 0);
    for (let i = 0; i < 64; i++) {            // fast sparks, then slow drifting embers
      const a = rnd(0, 2 * PI), e = rnd(-0.15, 1.4), h = cos(e), fast = i < 40, v = (fast ? rnd(18, 46) : rnd(7, 18)) * S;
      G.add(0, STREAK, x, cy, z, cos(a) * h * v + vx, sin(e) * v + vy, sin(a) * h * v + vz, fast ? rnd(0.5, 1.2) : rnd(1.4, 3),
        (fast ? 0.09 : 0.075) * sqrt(S), 0, fast ? 1.4 : 1.8, fast ? -13 : -2.2, fast && i & 1 ? this.hot : this.ember, 1, fast ? 0.045 : 0.03, 0, rnd(0, 0.06));
    }
    const count = num(o.debris, 24);
    for (let i = 0; i < count; i++) {
      const a = rnd(0, 2 * PI), e = rnd(0.15, 1.3), v = rnd(9, 23) * sqrt(S), s = rnd(0.14, 0.62) * S, comet = i < 4;
      this.chunks.add(x, cy, z, cos(a) * cos(e) * v + vx * 2, sin(e) * v * 1.05 + vy, sin(a) * cos(e) * v + vz * 2, s, s * rnd(0.25, 0.9), s * rnd(0.5, 1.2),
        rnd(2, 3.6), 0.25, 24, ground, i & 1 && o.colors ? pick(o.colors, WRECK_COLORS) : toColor(WRECK_COLORS[(random() * WRECK_COLORS.length) | 0]), comet ? rnd(0.6, 1.1) : 0);
    }
  }

  /** opts: {color,size,life,vx,vy,vz,count,alpha,rise} */
  smoke(x, y, z, opts) {
    const o = opts || NONE, c = toColor(o.color, SMOKE_GREY), n = min(40, num(o.count, 1)), s = num(o.size, 0.9), life = num(o.life, 1.1);
    const vx = num(o.vx, 0), vy = num(o.vy, 0.6), vz = num(o.vz, 0), j = n > 1 ? s * 1.6 : 0.5, al = num(o.alpha, 0.5);
    for (let i = 0; i < n; i++) {
      this.puffs.add(1, SMOKE, x + rnd(-0.2, 0.2) * s, y + s * 0.3, z + rnd(-0.2, 0.2) * s, vx + rnd(-j, j), vy + rnd(0, j), vz + rnd(-j, j),
        life * rnd(0.75, 1.25), s * rnd(0.35, 0.55), s * rnd(1.1, 1.6), 1.6, num(o.rise, 0.8), c, al, 0, rnd(-1.2, 1.2), 0);
    }
  }

  /** Puff of dirt. opts {vx,vy,vz,size,count} */
  dust(x, y, z, color, opts) {
    const o = opts || NONE, c = toColor(color, DUST), n = min(40, num(o.count, 2)), s = num(o.size, 1);
    for (let i = 0; i < n; i++) {
      this.puffs.add(1, SMOKE, x + rnd(-0.3, 0.3), y + 0.25 * s, z + rnd(-0.3, 0.3), num(o.vx, 0) + rnd(-1.6, 1.6), num(o.vy, 0) + rnd(0.6, 2.2), num(o.vz, 0) + rnd(-1.6, 1.6),
        rnd(0.6, 1.2), 0.3 * s, rnd(0.9, 1.6) * s, 2.4, 0.2, c, 0.5, 0, rnd(-1.5, 1.5), 0);
    }
  }

  /** One wisp of white engine vapour; call about 15-20 times a second. vx,vy,vz = kart velocity. */
  steam(x, y, z, vx = 0, vy = 0, vz = 0) {
    this.puffs.add(1, SMOKE, x + rnd(-0.08, 0.08), y, z + rnd(-0.08, 0.08), num(vx, 0) * 0.6 + rnd(-0.4, 0.4), num(vy, 0) * 0.5 + rnd(1.3, 2.4), num(vz, 0) * 0.6 + rnd(-0.4, 0.4),
      rnd(1.1, 1.9), 0.13, rnd(0.6, 1.05), 1.5, 1.6, STEAM, 0.42, 0, rnd(-1.5, 1.5), 0);
  }

  /** dir: {x,y,z} direction (longer than 1.5 = a world velocity), a yaw, or null for all round. opts {vx,vy,vz} is added. */
  sparks(x, y, z, dir, color, n = 8, opts) {
    const c = toColor(color, SPARK), o = opts || NONE;
    let dx = 0, dy = 0, dz = 0, speed = 8, spread = 1;
    if (typeof dir === 'number' && Number.isFinite(dir)) { dx = sin(dir); dz = cos(dir); spread = 0.35; }
    else if (dir) {
      dx = num(dir.x, num(dir[0], 0)); dy = num(dir.y, num(dir[1], 0)); dz = num(dir.z, num(dir[2], 0));
      const l = Math.hypot(dx, dy, dz);
      if (l > 1e-4) { spread = 0.35; dx /= l; dy /= l; dz /= l; if (l > 1.5) speed = l; }
    }
    n = min(200, num(n, 8));
    for (let i = 0; i < n; i++) {
      const v = speed * rnd(0.55, 1.25);
      this.glows.add(0, STREAK, x, y, z, (dx + rnd(-spread, spread)) * v + num(o.vx, 0), (dy + rnd(-0.1, spread) + 0.25) * v + num(o.vy, 0), (dz + rnd(-spread, spread)) * v + num(o.vz, 0),
        rnd(0.18, 0.5), rnd(0.03, 0.055), 0, 1.2, -16, c, 1, rnd(0.035, 0.06), 0, 0);
    }
    if (n > 0) this.glows.add(0, ORB, x, y, z, num(o.vx, 0), num(o.vy, 0), num(o.vz, 0), 0.09, 0.25, 0.5 + min(n, 30) * 0.03, 0, 0, c, 0.8, 0, 0, 0);
  }

  /** Exhaust burst for one frame. vx,vy,vz = world velocity of the gas (kart velocity + a few m/s backwards). */
  flame(x, y, z, vx = 0, vy = 0, vz = 0, color, size = 1) {
    const c = toColor(color, FLAME_ORANGE), s = num(size, 1);
    vx = num(vx, 0); vy = num(vy, 0); vz = num(vz, 0);
    for (let i = 0; i < 2; i++) {
      const t = i * 0.008;                               // stagger within the frame for a solid jet
      this.puffs.add(1, FLAME, x - vx * t * 0.3 + rnd(-0.04, 0.04) * s, y + rnd(-0.03, 0.03) * s, z - vz * t * 0.3 + rnd(-0.04, 0.04) * s,
        vx + rnd(-0.6, 0.6), vy + rnd(-0.2, 0.7), vz + rnd(-0.6, 0.6), rnd(0.09, 0.2), 0.23 * s, 0.07 * s, 0.5, 2, c, 0.7, 0, rnd(-5, 5), 0);
    }
    if (random() < 0.3) this.glows.add(0, STREAK, x, y, z, vx + rnd(-2, 2), vy + rnd(0, 2.5), vz + rnd(-2, 2), rnd(0.15, 0.4), 0.03 * s, 0, 1, -6, c, 1, 0.03, 0, 0);
  }

  /** Tumbling coloured chunks. opts {ground = y, count = 12, vx,vy,vz, size = 1, speed = 8} */
  debris(x, y, z, colors, opts) {
    const o = opts || NONE, n = min(80, num(o.count, 12)), g = num(o.ground, y), sp = num(o.speed, 8);
    for (let i = 0; i < n; i++) {
      const a = rnd(0, 2 * PI), v = sp * rnd(0.3, 1), s = rnd(0.1, 0.32) * num(o.size, 1);
      this.chunks.add(x, y + 0.3, z, cos(a) * v + num(o.vx, 0), rnd(0.4, 1.1) * sp + num(o.vy, 0), sin(a) * v + num(o.vz, 0), s, s * rnd(0.2, 0.7), s * rnd(0.6, 1.5),
        rnd(1.2, 2.2), 0.3, 24, g, pick(colors, WRECK_COLORS), 0);
    }
  }

  confetti(x, y, z, colors) {
    for (let i = 0; i < 70; i++) {
      const a = rnd(0, 2 * PI), v = rnd(1, 7), s = rnd(0.16, 0.3);
      this.chunks.add(x, y, z, cos(a) * v, rnd(6, 15), sin(a) * v, s, 0.012, s * rnd(0.5, 0.9), rnd(2.5, 4.5), 1.9, 7, -1e9, pick(colors, CONFETTI), 0);
    }
  }

  shockwave(x, y, z, radius = 10, color) {
    const r = num(radius, 10);
    this.puffs.add(0, RING, x, y + 0.05, z, 0, 0, 0, 0.4 + r * 0.022, r * 0.08, r, 0, 0, toColor(color, WHITE), 0.95, 0, 0, 0);
  }

  /** Flying paint blobs. opts {vx,vy,vz, count = 34, size = 1} */
  paintSplat(x, y, z, colors, opts) {
    const o = opts || NONE, n = min(80, num(o.count, 34)), sz = num(o.size, 1);
    for (let i = 0; i < n; i++) {
      const a = rnd(0, 2 * PI), v = rnd(2, 11), big = i < 7;
      this.puffs.add(0, BLOB, x, y + 0.4, z, cos(a) * v * (big ? 0.55 : 1) + num(o.vx, 0), rnd(2.5, 9.5) + num(o.vy, 0), sin(a) * v * (big ? 0.55 : 1) + num(o.vz, 0),
        rnd(0.55, 1.05), (big ? 0.35 : 0.14) * sz, (big ? rnd(0.55, 0.85) : rnd(0.14, 0.42)) * sz, 0.7, -22, pick(colors, PAINT_COLORS), 1, 0, 0, 0);
    }
  }

  /** Call every frame per wheel, x,y,z = tyre contact point. Stops at on=false or on a jump of over 3 m. */
  skid(kartId, wheel, x, y, z, nx = 1, nz = 0, on = true, color, width = 0.26) {
    this.skids.step(kartId, wheel | 0, x, y, z, num(nx, 1), num(nz, 0), !!on && Number.isFinite(x + y + z), color, num(width, 0.26));
  }

  reset() {
    this.puffs.reset(); this.glows.reset(); this.skids.reset();
    this.chunks.n = this.chunks.mesh.count = 0; this.chunks.mesh.visible = false;
  }

  dispose() {
    for (const m of this.meshes) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
    this.noise.dispose();
  }
}
