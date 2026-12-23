// Procedural kart + driver models. Everything is built in code from a few shape helpers, merged per
// material and cached, so all karts of one kind share geometry and textures.
//
//   createKartModel(kind, paintIndex) -> { group, update(kart, dt, now, fx), setNight(0..1), setLOD(far),
//                                          setExpression(name|null), dispose() }
//   renderPortrait(kind, paintIndex, size) -> canvas (transparent, cached; use .toDataURL() for <img>)
//
// Model space: forward +Z, driver's right = -X, origin on the ground. See src/track.js for conventions.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PAINTS, JEEP_ARMOR } from './config.js';

const { PI, sin, cos, abs, min, max, sqrt, exp, sign, floor, hypot, asin, pow } = Math;
const TAU = PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const gauss = (d, s) => exp(-(d * d) / (s * s));
const V = (x, y, z) => new THREE.Vector3(x, y, z);

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const cache = new Map();
const once = (key, make) => { let v = cache.get(key); if (v === undefined) cache.set(key, (v = make())); return v; };

// Smooth curve through [x, y] control points (monotone cubic, so it never overshoots).
function curve(pts) {
  const n = pts.length, m = [];
  for (let i = 0; i < n; i++) {
    const a = pts[max(0, i - 1)], b = pts[i], c = pts[min(n - 1, i + 1)];
    const l = i ? (b[1] - a[1]) / (b[0] - a[0]) : null, r = i < n - 1 ? (c[1] - b[1]) / (c[0] - b[0]) : null;
    m.push(l === null ? r : r === null ? l : l * r <= 0 ? 0 : (2 * l * r) / (l + r));
  }
  return (x) => {
    if (x <= pts[0][0]) return pts[0][1];
    if (x >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 0; while (x > pts[i + 1][0]) i++;
    const h = pts[i + 1][0] - pts[i][0], t = (x - pts[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * pts[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * pts[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

/* ------------------------------------------------------------------ geometry helpers */
const WHITE_UV = [0.985, 0.03]; // every atlas keeps this corner white, so plain vertex colours work with a map

function rawGeo(pos, nor, uv, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (nor) g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  if (!nor) g.computeVertexNormals();
  return g;
}

// Closed-ish surface from fn(row 0..1, col 0..1) -> [x,y,z]; columns wrap around.
function gridGeo(rows, cols, fn, wrap = true) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) { pos.push(...fn(i / rows, j / cols)); uv.push(j / cols, i / rows); }
  const W = cols + 1;
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const a = i * W + j, b = a + 1, c = a + W, d = c + 1; idx.push(a, b, d, a, d, c); }
  if (wrap) { // orient outwards by signed volume
    let vol = 0;
    for (let k = 0; k < idx.length; k += 3) {
      const [a, b, c] = [idx[k] * 3, idx[k + 1] * 3, idx[k + 2] * 3];
      vol += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
    }
    if (vol < 0) for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
  }
  const g = rawGeo(pos, null, uv, idx), n = g.attributes.normal, v = V();
  const blend = (list) => { v.set(0, 0, 0); for (const k of list) { v.x += n.getX(k); v.y += n.getY(k); v.z += n.getZ(k); } v.normalize(); for (const k of list) n.setXYZ(k, v.x, v.y, v.z); };
  if (wrap) {
    for (let i = 0; i <= rows; i++) blend([i * W, i * W + cols]);
    for (const i of [0, rows]) {
      const a = i * W * 3, b = (i * W + (cols >> 1)) * 3;
      if (hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]) < 1e-4) blend(Array.from({ length: W }, (_, j) => i * W + j));
    }
  }
  return g;
}

// Box with rounded edges. k = rings per edge, mid = subdivisions of the flat part.
let boxMid = 1; // subdivision of flat faces; raised for parts that get dented
function rbox(w, h, d, r = 0.04, k = 1, mid = 1) {
  if (min(w, h, d) <= 0.036) return new THREE.BoxGeometry(w, h, d); // thin trim: a chamfer would not be seen
  k = 1; mid = min(mid, boxMid); // one smooth-shaded chamfer per edge is enough at game distance
  const S = 2 * k + mid, g = new THREE.BoxGeometry(1, 1, 1, S, S, S), p = g.attributes.position, n = g.attributes.normal;
  r = min(r, w / 2, h / 2, d / 2);
  const c = V(), q = V(), half = [w / 2, h / 2, d / 2];
  const map = (v, H) => {
    const i = Math.round((v + 0.5) * S);
    if (i >= k && i <= S - k) return lerp(-(H - r), H - r, (i - k) / mid);
    const j = i < k ? k - i : i - (S - k), e = H - r + r * Math.tan((j / k) * PI / 4);
    return i < k ? -e : e;
  };
  for (let i = 0; i < p.count; i++) {
    q.set(map(p.getX(i), half[0]), map(p.getY(i), half[1]), map(p.getZ(i), half[2]));
    c.set(clamp(q.x, r - half[0], half[0] - r), clamp(q.y, r - half[1], half[1] - r), clamp(q.z, r - half[2], half[2] - r));
    q.sub(c); if (q.lengthSq() < 1e-12) q.set(n.getX(i), n.getY(i), n.getZ(i)); q.normalize();
    n.setXYZ(i, q.x, q.y, q.z); p.setXYZ(i, c.x + q.x * r, c.y + q.y * r, c.z + q.z * r);
  }
  return g;
}

// Tube along points. r: number or fn(t). flat squashes the binormal axis.
function tube(pts, r, { seg = 16, rad = 7, closed = false, flat = 1, cap = true } = {}) {
  seg = max(2, Math.round(seg * 0.52)); rad = max(4, Math.round(rad * 0.7));
  const c = new THREE.CatmullRomCurve3(pts.map((p) => (p.isVector3 ? p : V(...p))), closed, 'centripetal');
  const f = c.computeFrenetFrames(seg, closed), rr = typeof r === 'function' ? r : () => r;
  const pos = [], nor = [], idx = [], P = V();
  const ring = (i, R, off, capN) => {
    c.getPointAt(i / seg, P); const N = f.normals[i], B = f.binormals[i], T = f.tangents[i];
    for (let j = 0; j <= rad; j++) {
      const a = (j / rad) * TAU, ca = cos(a), sa = sin(a);
      pos.push(P.x + (N.x * ca + B.x * sa * flat) * R + T.x * off, P.y + (N.y * ca + B.y * sa * flat) * R + T.y * off, P.z + (N.z * ca + B.z * sa * flat) * R + T.z * off);
      if (capN) nor.push(T.x * capN, T.y * capN, T.z * capN); else nor.push(N.x * ca + B.x * sa / flat, N.y * ca + B.y * sa / flat, N.z * ca + B.z * sa / flat);
    }
  };
  let rows = 0; const caps = cap && !closed;
  if (caps) { ring(0, 0, -rr(0) * 0.45, -1); rows++; }
  for (let i = 0; i <= seg; i++, rows++) ring(i, rr(i / seg), 0, 0);
  if (caps) { ring(seg, 0, rr(1) * 0.45, 1); rows++; }
  const W = rad + 1;
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < rad; j++) { const a = i * W + j, b = a + 1, q = a + W, d = q + 1; idx.push(a, b, d, a, d, q); }
  const g = rawGeo(pos, nor, null, idx); g.normalizeNormals(); return g;
}

const lo = (n, k = 0.75, m = 5) => max(m, Math.round(n * k));
const ball = (r, a = 14, b = 10) => new THREE.SphereGeometry(r, lo(a, 0.75, 6), lo(b, 0.62, 4));
const cyl = (r1, r2, h, s = 18, open = false) => new THREE.CylinderGeometry(r1, r2, h, lo(s, 0.8, 6), 1, open);
const cylZ = (r1, r2, h, s, open) => cyl(r1, r2, h, s, open).rotateX(PI / 2);  // r1 faces +Z
const cylX = (r1, r2, h, s, open) => cyl(r1, r2, h, s, open).rotateZ(-PI / 2); // r1 faces +X
const torus = (r, t, a = 6, b = 20) => new THREE.TorusGeometry(r, t, lo(a, 0.7, 4), lo(b, 0.7, 9));
const lathe = (pts, s = 24) => { const g = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), lo(s, 0.8)); return g.rotateZ(-PI / 2); }; // axis -> +X
// wheel housing: open at the bottom so it never reaches the road
const well = (r, s) => { // s: side of the car; only the inner end is closed
  const g = new THREE.CylinderGeometry(r, r, 0.36, 12, 1, false, PI - 0.3, PI + 0.6).rotateZ(-PI / 2), [w, a, b] = g.groups, c = s > 0 ? b : a, i = Array.from(g.index.array);
  g.setIndex([...i.slice(w.start, w.start + w.count), ...i.slice(c.start, c.start + c.count)]); return g;
};

const _m = new THREE.Matrix4(), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _p = V(), _s = V(), _c = new THREE.Color();

// Collects coloured parts into one merged geometry per bucket.
class Bucket {
  constructor() { this.b = {}; }
  add(name, g, color, { p = [0, 0, 0], r = [0, 0, 0], s = 1, uv = null, shade = null, map = null } = {}) {
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
    if (typeof s === 'number') s = [s, s, s];
    if (s[0] !== 1 || s[1] !== 1 || s[2] !== 1 || p[0] || p[1] || p[2] || r[0] || r[1] || r[2]) g.applyMatrix4(_m.compose(_p.set(...p), _q.setFromEuler(_e.set(...r)), _s.set(...s)));
    const P = g.attributes.position, N = g.attributes.normal, n = P.count, col = new Float32Array(n * 3);
    _c.set(color); const { r: R, g: G, b: B } = _c;
    for (let i = 0; i < n; i++) { const k = shade ? shade(P.getX(i), P.getY(i), P.getZ(i)) : 1; col[i * 3] = R * k; col[i * 3 + 1] = G * k; col[i * 3 + 2] = B * k; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (uv !== 'keep') {
      const u = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        if (map) { const t = map(P.getX(i), P.getY(i), P.getZ(i), N.getX(i), N.getY(i), N.getZ(i)); u[i * 2] = t[0]; u[i * 2 + 1] = t[1]; }
        else { u[i * 2] = (uv || WHITE_UV)[0]; u[i * 2 + 1] = (uv || WHITE_UV)[1]; }
      }
      g.setAttribute('uv', new THREE.BufferAttribute(u, 2));
    }
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    (this.b[name] ||= []).push(g); return this;
  }
  build() { const o = {}; for (const k in this.b) { o[k] = mergeGeometries(this.b[k]); o[k].computeBoundingSphere(); } return o; }
}

/* ------------------------------------------------------------------ lofted car body */
// A car skin made of cross sections along z. at(p, z, side): p 0 = centre line (or cockpit rim) .. 1 = lower edge.
function makeShell(c) {
  const PU = 0.62, n = c.n || 2.7, yc = c.yc;
  const end = (z, zone, e) => {
    const q = max((z - (c.z1 - zone[0])) / zone[0], ((c.z0 + zone[1]) - z) / zone[1]);
    return q <= 0 ? 1 : pow(max(0, 1 - pow(min(q, 1), e)), 1 / e);
  };
  const bot = (z) => {
    let b = c.sill(z);
    for (const a of c.arches) { const d = abs(z - a.z); if (d < a.r) b = max(b, a.y + sqrt(a.r * a.r - d * d)); }
    return b;
  };
  const inner = c.inner || (() => 0);
  const at = (p, z, side, out = V()) => {
    z = clamp(z, c.z0, c.z1);
    const b = bot(z), hw = c.hw(z), sh = max(c.sh(z), b + 0.02), top = max(c.top(z), sh + 0.01);
    let x, y;
    if (p <= PU) {
      const xi = inner(z), a0 = xi > 0 ? asin(min(0.999, pow(xi / hw, n / 2))) : 0, a = a0 + (PI / 2 - a0) * (p / PU);
      x = hw * pow(max(0, sin(a)), 2 / n); const cy = pow(max(0, cos(a)), 2 / n);
      y = sh + (top - sh) * cy + (c.crown ? c.crown(z) * gauss(x / hw - 0.76, 0.2) * sqrt(cy) : 0);
    } else { const t = (p - PU) / (1 - PU); x = hw * (1 - (c.tuck || 0.05) * t * t); y = sh + (b - sh) * t; }
    return out.set(side * x * end(z, c.zoneX, c.expX || 2.6), yc + (y - yc) * end(z, c.zoneY, c.expY || 2.4), z);
  };
  const A = V(), B = V(), C = V(), D = V();
  const normal = (p, z, side, out = V()) => {
    const e = 2e-3, P = clamp(p, e, 1 - e), Z = clamp(z, c.z0 + 2 * e, c.z1 - 2 * e);
    at(P + e, Z, side, A); at(P - e, Z, side, B); at(P, Z + e, side, C); at(P, Z - e, side, D);
    A.sub(B); C.sub(D); out.crossVectors(A, C).normalize(); at(P, Z, side, B);
    if (out.x * B.x + out.y * (B.y - yc) + out.z * (B.z - clamp(Z, c.z0 + 0.5, c.z1 - 0.5)) < 0) out.negate();
    if (p < 0.001 && inner(z) <= 0) { out.x = 0; out.normalize(); }
    return out;
  };
  const uvOf = (P, z) => {
    const t = c.top(z), tc = yc + (t - yc) * end(z, c.zoneY, c.expY || 2.4), a = sign(P.x || 1) * (abs(P.x) + 0.8 * (tc - P.y)), b = z + (z > 0 ? 1 : -1) * (t - tc);
    return [0.5 + b * 0.2, clamp(0.5625 + a * 0.28, 0.15, 0.99)];
  };
  // z stations: even, plus denser ones at arches, cockpit ends and the rounded ends
  const zs = [];
  for (let i = 0; i <= c.nz; i++) zs.push(lerp(c.z0, c.z1, i / c.nz));
  for (const a of c.arches) for (let i = 0; i <= 10; i++) zs.push(a.z + a.r * cos((i / 10) * PI));
  for (const z of c.extra || []) zs.push(z);
  for (let i = 0; i <= 5; i++) { const q = sin((i / 5) * PI / 2); zs.push(c.z1 - c.zoneY[0] * (1 - q), c.z0 + c.zoneY[1] * (1 - q)); }
  zs.sort((a, b) => a - b);
  const st = zs.filter((z, i) => i === 0 || i === zs.length - 1 || z - zs[i - 1] > 0.03 || (c.extra || []).includes(z));
  const skin = () => {
    const pos = [], nor = [], uv = [], idx = [], P = V(), N = V(), np = c.np, W = np + 1;
    for (const side of [1, -1]) {
      const base = pos.length / 3;
      for (const z of st) for (let j = 0; j <= np; j++) { const p = j / np; at(p, z, side, P); normal(p, z, side, N); pos.push(P.x, P.y, P.z); nor.push(N.x, N.y, N.z); uv.push(...uvOf(P, z)); }
      for (let i = 0; i < st.length - 1; i++) for (let j = 0; j < np; j++) { const a = base + i * W + j, b = a + 1, q = a + W, d = q + 1; if (side > 0) idx.push(a, q, d, a, d, b); else idx.push(a, b, d, a, d, q); }
    }
    return rawGeo(pos, nor, uv, idx);
  };
  const patch = (side, z0, z1, p0, p1, rect, off = 0.006, nz = 10, np = 8) => {
    const pos = [], nor = [], uv = [], idx = [], P = V(), N = V();
    for (let i = 0; i <= nz; i++) for (let j = 0; j <= np; j++) {
      const z = lerp(z0, z1, i / nz), p = lerp(p0, p1, j / np); at(p, z, side, P); normal(p, z, side, N); P.addScaledVector(N, off);
      pos.push(P.x, P.y, P.z); nor.push(N.x, N.y, N.z); const u = side > 0 ? 1 - i / nz : i / nz; uv.push(lerp(rect[0], rect[2], u), lerp(rect[3], rect[1], j / np));
    }
    for (let i = 0; i < nz; i++) for (let j = 0; j < np; j++) { const a = i * (np + 1) + j, b = a + 1, q = a + np + 1, d = q + 1; if (side > 0) idx.push(a, q, d, a, d, b); else idx.push(a, b, d, a, d, q); }
    return rawGeo(pos, nor, uv, idx);
  };
  const line = (pts, side, r = 0.006, off = 0) => tube(pts.map(([p, z]) => at(p, z, side).addScaledVector(normal(p, z, side), off)), r, { seg: pts.length * 3, rad: 5 });
  const archLine = (a, side, r) => { const pts = []; for (let i = 0; i <= 16; i++) { const z = a.z + a.r * 0.999 * cos((i / 16) * PI); pts.push(at(1, z, side)); } return tube(pts, r, { seg: 24, rad: 6 }); };
  // conforming polka dot; returns null where it would hang over an edge
  const dot = (p, z, side, r) => {
    const P = at(p, z, side), N = normal(p, z, side), e = 0.004;
    const lp = at(p + e, z, side).distanceTo(P) / e, lz = at(p, z + e, side).distanceTo(P) / e;
    if (lp < 0.05 || lz < 0.05) return null;
    const pos = [], nor = [], idx = [], K = 7;
    const put = (pp, zz) => {
      let sd = side; if (pp < 0) { if (inner(zz) > 0) return false; pp = -pp; sd = -side; }
      if (pp > 0.985 || zz < c.z0 + 0.01 || zz > c.z1 - 0.01 || (inner(zz) > 0 && pp < 0.03)) return false;
      const q = at(pp, zz, sd), m = normal(pp, zz, sd); if (m.dot(N) < 0.55) return false;
      q.addScaledVector(m, 0.007); pos.push(q.x, q.y, q.z); nor.push(m.x, m.y, m.z); return true;
    };
    if (!put(p, z)) return null;
    for (let i = 0; i < K; i++) { const a = (i / K) * TAU; if (!put(p + (r / lp) * cos(a), z + (r / lz) * sin(a))) return null; }
    for (let i = 0; i < K; i++) { const a = 1 + i, b = 1 + ((i + 1) % K); if (side > 0) idx.push(0, b, a); else idx.push(0, a, b); }
    return { g: rawGeo(pos, nor, null, idx), P };
  };
  return { at, normal, skin, patch, line, archLine, dot, inner, stations: st, c };
}

/* ------------------------------------------------------------------ textures */
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c, srgb = true) { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
const rgb = (hex) => { const v = parseInt(hex.slice(1), 16); return [v >> 16, (v >> 8) & 255, v & 255]; };
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const hexOf = (a) => '#' + a.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');

function noise2(seed) {
  const r = rng(seed), g = new Float32Array(4096); for (let i = 0; i < 4096; i++) g[i] = r();
  return (x, y) => {
    const xi = floor(x), yi = floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const h = (a, b) => g[(((b & 63) << 6) | (a & 63))];
    return lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v);
  };
}
function pixels(w, h, fn) {
  const c = canvas(w, h), x = c.getContext('2d'), im = x.createImageData(w, h), d = im.data;
  for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k += 4) { const q = fn((i + 0.5) / w, 1 - (j + 0.5) / h); d[k] = q[0]; d[k + 1] = q[1]; d[k + 2] = q[2]; d[k + 3] = 255; }
  x.putImageData(im, 0, 0); return c;
}
// Atlas: artwork above v = 0.125; below it a strip of 5 swatches, a number plate and a white block.
const SWATCH = (i) => [(i * 64 + 32) / 1024, 0.0625];
const PLATE = [324 / 1024, 4 / 512, 636 / 1024, 60 / 512];
const TRIM = [672 / 1024, 0.0625];
function atlas(art, swatches, plate, trim = '#ffffff') {
  const c = canvas(1024, 512), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high'; x.drawImage(art, 0, 0, 1024, 448);
  x.fillStyle = '#fff'; x.fillRect(0, 448, 1024, 64);
  swatches.forEach((s, i) => { x.fillStyle = s; x.fillRect(i * 64, 448, 64, 64); });
  x.fillStyle = trim; x.fillRect(640, 448, 64, 64);
  x.fillStyle = plate.bg; x.fillRect(320, 448, 320, 64); x.strokeStyle = plate.fg; x.lineWidth = 4; x.strokeRect(328, 455, 304, 50);
  x.fillStyle = plate.fg; x.font = '900 44px "Arial Black", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(plate.text, 480, 482, 280);
  return c;
}
const SEED = [5091, 192, 293, 394, 495, 596];
const paintTex = (i) => once('paint' + i, () => {
  const cols = PAINTS[i].colors.map(rgb), ns = cols.map((_, k) => noise2(SEED[i] + k * 17)), w1 = noise2(7 + i), w2 = noise2(8 + i), st = noise2(400 + i);
  const bias = [0.21, 0.12, -0.05, 0.11, -0.15];
  const art = pixels(512, 224, (u, v) => {
    const X = u * 7 + (w1(u * 9, v * 5) - 0.5) * 2, Y = v * 4 + (w2(u * 9, v * 5) - 0.5) * 2; // warped, so the dyes bleed into each other
    let r = 0, g = 0, b = 0, s = 0;
    for (let k = 0; k < 5; k++) { const w = exp(13 * (ns[k](X + k * 9, Y + k * 5) + bias[k])); r += cols[k][0] * w; g += cols[k][1] * w; b += cols[k][2] * w; s += w; }
    const f = 0.93 + 0.14 * st(u * 40 + v * 10, v * 9);
    return [(r / s) * f, (g / s) * f, (b / s) * f];
  });
  return tex(atlas(art, PAINTS[i].colors, { bg: '#fdf6e3', fg: '#2b1650', text: 'DRIFT 1' }, PAINTS[i].hair));
});
const jeepTex = () => once('jeepTex', () => {
  const a = noise2(3), b = noise2(4), c = noise2(5);
  const art = pixels(512, 224, (u, v) => { // sun-faded paint: soft vertical streaks and a hint of rust
    let f = 0.86 + 0.16 * a(u * 46, v * 3) + 0.1 * (b(u * 8, v * 6) - 0.5), rust = smooth(0.74, 0.95, c(u * 24, v * 5)) * 0.35;
    f = min(f, 1); return mix3([255 * f, 255 * f, 250 * f], [190, 130, 90], rust);
  });
  return tex(atlas(art, ['#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff'], { bg: '#e8dfb8', fg: '#2c3420', text: 'HONK 4X4' }));
});
const DOOR = [0, 0.56, 1, 1], TRUNK = [0, 0.14, 1, 0.54];
const policeTex = () => once('policeTex', () => {
  const c = canvas(1024, 448), x = c.getContext('2d');
  x.fillStyle = '#f4f6fa'; x.fillRect(0, 0, 1024, 448); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#14161c';
  x.save(); x.translate(512, 142); x.scale(1.5, 0.62); x.font = '900 150px "Arial Black", Arial, sans-serif'; x.fillText('POLICE', 0, 0, 560); x.restore();
  x.strokeStyle = '#c9ced8'; x.lineWidth = 5; x.strokeRect(70, 86, 884, 112);
  x.fillStyle = '#14161c'; x.fillRect(0, 238, 1024, 210); x.fillStyle = '#f4f6fa'; x.font = '900 170px "Arial Black", Arial, sans-serif'; x.fillText('POLICE', 512, 346, 900);
  return tex(atlas(c, ['#fff', '#fff', '#fff', '#fff', '#fff'], { bg: '#ffffff', fg: '#1b2a6b', text: 'NEE-NAW' }));
});
// soft studio reflection, so paint and chrome shine without needing scene.environment
const envTex = () => once('env', () => {
  const c = canvas(256, 128), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 128);
  for (const [t, k] of [[0, '#f3f8ff'], [0.3, '#bcd3ea'], [0.47, '#f2efe4'], [0.505, '#59626a'], [0.56, '#33383c'], [1, '#17191c']]) g.addColorStop(t, k);
  x.fillStyle = g; x.fillRect(0, 0, 256, 128); x.fillStyle = 'rgba(255,255,255,.95)';
  for (const [a, w] of [[20, 34], [110, 20], [172, 44]]) { x.beginPath(); x.ellipse(a + w / 2, 30, w / 2, 9, 0, 0, TAU); x.fill(); }
  const t = tex(c); t.mapping = THREE.EquirectangularReflectionMapping; return t;
});
const glowTex = () => once('glow', () => {
  const c = canvas(128, 128), x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [t, a] of [[0, 1], [0.16, 0.75], [0.4, 0.27], [0.7, 0.07], [1, 0]]) g.addColorStop(t, `rgba(255,255,255,${a})`);
  x.fillStyle = '#000'; x.fillRect(0, 0, 128, 128); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return tex(c);
});
const shadowTex = () => once('shadow', () => {
  const c = pixels(64, 128, (u, v) => { const X = abs(u - 0.5) * 2, Y = abs(v - 0.5) * 2, d = pow(pow(X, 3) + pow(Y, 3), 1 / 3), a = 255 * (1 - smooth(0.42, 1, d)); return [a, a, a]; });
  return tex(c, false);
});

/* ------------------------------------------------------------------ heads */
// t: 0 chin .. 1 crown. Head space: origin at the neck pivot, face towards +Z.
const HEADS = {
  hero: {
    H: 0.70, base: 0.17, n: 2.35, zc: 0.03,
    w: curve([[0, 0], [0.03, 0.062], [0.1, 0.104], [0.22, 0.15], [0.36, 0.188], [0.5, 0.212], [0.66, 0.222], [0.8, 0.22], [0.9, 0.186], [0.965, 0.116], [1, 0]]),
    f: curve([[0, 0.13], [0.03, 0.186], [0.12, 0.203], [0.24, 0.198], [0.4, 0.206], [0.6, 0.224], [0.76, 0.222], [0.88, 0.186], [0.96, 0.1], [1, 0]]),
    b: curve([[0, -0.13], [0.03, -0.06], [0.12, 0.03], [0.26, 0.14], [0.42, 0.205], [0.6, 0.236], [0.78, 0.236], [0.9, 0.186], [0.965, 0.11], [1, 0]]),
    eye: { x: 0.089, t: 0.545, r: 0.056 }, mouthT: 0.215,
    skin: '#eeb494', deep: '#c26f58', iris: '#6f8f86', brow: '#33172c', lip: '#a8483f',
  },
  jeep: {
    H: 0.60, base: 0.125, n: 2.25, zc: 0.03,
    w: curve([[0, 0], [0.03, 0.1], [0.1, 0.156], [0.24, 0.204], [0.4, 0.227], [0.56, 0.234], [0.72, 0.232], [0.84, 0.213], [0.93, 0.158], [0.975, 0.096], [1, 0]]),
    f: curve([[0, 0.1], [0.03, 0.166], [0.12, 0.194], [0.26, 0.206], [0.45, 0.212], [0.65, 0.215], [0.8, 0.202], [0.91, 0.152], [0.97, 0.082], [1, 0]]),
    b: curve([[0, -0.1], [0.03, -0.03], [0.12, 0.05], [0.26, 0.14], [0.45, 0.2], [0.65, 0.224], [0.8, 0.215], [0.91, 0.16], [0.97, 0.09], [1, 0]]),
    eye: { x: 0.095, t: 0.52, r: 0.064 }, mouthT: 0.205,
    skin: '#bd7650', deep: '#94503a', iris: '#4a2414', brow: '#20120e', lip: '#9a5040',
  },
};
function features(kind, x, t) {
  const X = abs(x), h = kind === 'hero';
  let z = 0;
  if (h) { // long sharp nose with a straight bridge
    const k = t > 0.345 ? smooth(0.66, 0.36, t) : smooth(0.295, 0.345, t), w = lerp(0.02, 0.03, smooth(0.6, 0.36, t));
    z += 0.092 * k * gauss(X, w) + 0.02 * gauss(X - 0.033, 0.014) * gauss(t - 0.345, 0.03);
    z += 0.016 * gauss(t - 0.63, 0.035) * smooth(0.17, 0.05, X);                         // brow ridge
    z -= 0.024 * gauss(X - 0.09, 0.05) * gauss(t - 0.545, 0.05);                          // sockets
    z += 0.014 * gauss(X - 0.135, 0.05) * gauss(t - 0.42, 0.06) - 0.008 * gauss(X - 0.11, 0.035) * gauss(t - 0.27, 0.07); // cheekbone, hollow cheek
    z += 0.011 * gauss(X, 0.06) * gauss(t - 0.215, 0.035) + 0.02 * gauss(X, 0.05) * gauss(t - 0.06, 0.05);  // lips, chin
  } else { // soft rounded nose
    const k = t > 0.35 ? smooth(0.6, 0.38, t) : smooth(0.28, 0.35, t), w = lerp(0.022, 0.034, smooth(0.55, 0.38, t));
    z += 0.05 * k * gauss(X, w) + 0.022 * gauss(X - 0.036, 0.02) * gauss(t - 0.35, 0.035);
    z += 0.01 * gauss(t - 0.62, 0.04) * smooth(0.17, 0.05, X) - 0.02 * gauss(X - 0.09, 0.05) * gauss(t - 0.52, 0.055);
    z += 0.013 * gauss(X - 0.115, 0.055) * gauss(t - 0.36, 0.08);                          // cheeks
    z += 0.014 * gauss(X, 0.07) * gauss(t - 0.205, 0.04) + 0.008 * gauss(X, 0.05) * gauss(t - 0.06, 0.05);
  }
  return z;
}
function headPoint(kind, t, th, out = []) {
  const h = HEADS[kind], w = h.w(t), f = h.f(t), b = h.b(t), zc = (f - b) / 2, hz = (f + b) / 2, s = sin(th), c = cos(th), e = 2 / h.n;
  const x = w * sign(s) * pow(abs(s), e); let z = zc + hz * sign(c) * pow(abs(c), e); if (c > 0) z += features(kind, x, t) * smooth(0, 0.4, c);
  out[0] = x; out[1] = h.base + t * h.H; out[2] = z + h.zc; return out;
}
// Point on the face in front of (x, t), pushed out along the surface normal.
function onFace(kind, x, t, off = 0) {
  const h = HEADS[kind], th = (X) => { const s = clamp(pow(abs(X) / h.w(t), h.n / 2), 0, 1); return sign(X) * asin(s); };
  const P = V(...headPoint(kind, t, th(x))), A = V(...headPoint(kind, t, th(x) + 0.06)), B = V(...headPoint(kind, t, th(x) - 0.06)), C = V(...headPoint(kind, t + 0.02, th(x))), D = V(...headPoint(kind, t - 0.02, th(x)));
  const N = A.sub(B).cross(C.sub(D)).normalize(); if (N.z < 0) N.negate(); P.n = N; return P.addScaledVector(N, off);
}
const headTh = (u) => { const k = u * 2 - 1; return PI * sign(k) * pow(abs(k), 1.55); };          // more columns at the face
const headU = (th) => 0.5 + 0.5 * sign(th) * pow(abs(th) / PI, 1 / 1.55);

const headTex = (kind, paint) => once('head' + kind + paint, () => {
  const h = HEADS[kind], hero = kind === 'hero', skin = rgb(h.skin), deep = rgb(h.deep), hairC = hero ? rgb(PAINTS[paint].hair) : [38, 23, 18];
  const hairD = hero ? mix3(hairC, [26, 8, 30], 0.62) : hairC, nz = noise2(77);
  const c = pixels(384, 256, (u, v) => {
    if (v < 0.07) return [255, 255, 255];
    const t = (v - 0.07) / 0.93, th = headTh(u), ath = abs(th), x = h.w(t) * pow(abs(sin(th)), 2 / h.n), front = cos(th) > 0 ? 1 : 0;
    let q = skin;
    q = mix3(q, [255, 226, 200], (hero ? 0.35 : 0.12) * front * gauss(t - 0.72, 0.13) * gauss(x, 0.13));      // forehead light
    q = mix3(q, deep, (hero ? 0.42 : 0.3) * front * gauss(x - 0.13, 0.05) * gauss(t - 0.36, 0.09));            // cheeks
    q = mix3(q, deep, 0.45 * front * gauss(x, 0.045) * gauss(t - 0.335, 0.035));                               // under the nose
    q = mix3(q, deep, (hero ? 0.6 : 0.45) * front * gauss(x - 0.09, 0.055) * gauss(t - h.eye.t - 0.01, 0.055)); // sockets
    q = mix3(q, deep, 0.5 * smooth(1.2, 2.2, ath) * smooth(0.75, 0.2, t) + 0.35 * smooth(0.1, 0, t));            // nape and jaw shade
    if (hero) q = mix3(q, [150, 112, 118], 0.28 * front * smooth(0.33, 0.2, t) * smooth(0, 0.1, t + 0.05));       // stubble
    // cropped sides: crisp temple corner in front, soft fade downwards
    const temple = hero ? 1.12 : 1.16, lineT = hero ? 0.845 : 0.83;
    const side = smooth(temple - 0.02, temple + 0.02, ath + (t < 0.62 ? (0.62 - t) * -0.9 : 0)), top = smooth(lineT - 0.012, lineT + 0.012, t - 0.03 * gauss(x, 0.1));
    const fade = side * smooth(hero ? 0.4 : 0.42, hero ? 0.8 : 0.72, t - 0.05 * smooth(2, 3, ath) * (hero ? -1 : 0));
    const g = (nz(u * 160, v * 110) - 0.5) * 0.1;
    q = mix3(q, hairD, clamp(max(fade * (hero ? 0.94 : 0.97) + fade * (1 - fade) * g * 3, top), 0, 1));
    return q;
  });
  return tex(c);
});

function headGeo(kind, paint) {
  const B = new Bucket(), h = HEADS[kind], hero = kind === 'hero', skin = h.skin, R = rng(5);
  const rows = 22, cols = 30, tOf = (i) => (i < 0.06 ? (i / 0.06) * 0.03 : i > 0.94 ? 1 - ((1 - i) / 0.06) * 0.03 : lerp(0.03, 0.97, (i - 0.06) / 0.88));
  const g = gridGeo(rows, cols, (i, j) => headPoint(kind, tOf(i), headTh(j), []));
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 0.07 + 0.93 * clamp(tOf(uv.getY(i)), 0.004, 0.996));
  B.add('head', g, '#ffffff', { uv: 'keep' });
  // neck
  const nr = hero ? 0.082 : 0.088, deepSkin = hexOf(mix3(rgb(skin), rgb(h.deep), 0.6));
  B.add('head', tube([[0, -0.08, 0], [0, 0.06, 0.0], [0, h.base + h.H * 0.32, -0.01]], (t) => nr * (1.12 - 0.12 * t), { seg: 5, rad: 14, cap: false }), deepSkin);
  // ears
  for (const s of [1, -1]) {
    const eT = hero ? 0.46 : 0.46, y = h.base + h.H * eT, x = h.w(eT), k = hero ? 1.22 : 0.88;
    const earC = hexOf(mix3(rgb(skin), hero ? [225, 70, 60] : [215, 80, 62], hero ? 0.38 : 0.2)), inC = hexOf(mix3(rgb(h.deep), hero ? [214, 40, 40] : [96, 40, 30], 0.6));
    const o = { p: [s * (x + 0.012 * k), y, -0.005], r: [0.12, s * -0.55, s * -0.12] };
    B.add('head', ball(1, 11, 8), earC, { ...o, s: [0.026 * k, 0.082 * k, 0.056 * k] });
    B.add('head', torus(0.052 * k, 0.012 * k, 6, 16).rotateY(PI / 2).scale(1, 1.32, 0.9), earC, { p: [s * (x + 0.029 * k), y + 0.004, -0.004], r: o.r });
    B.add('head', ball(1, 10, 8), inC, { p: [s * (x + 0.022 * k), y - 0.004, 0.006], r: o.r, s: [0.022 * k, 0.054 * k, 0.034 * k] });
  }
  const top = h.base + h.H;
  if (hero) { // quiff: thick locks combed from a side part up and across, rising towards the front
    const hc = rgb(PAINTS[paint].hair), dark = mix3(hc, [30, 6, 50], 0.42), lite = mix3(hc, [255, 214, 255], 0.3);
    // Locks fan out from the part on his right (-X) over the top and fall to his left.
    // f: lock 0 (fringe) .. NL (nape side), u: -1 at the part .. 1 at the tips, o: height above the surface.
    const NL = 13, tip = Array.from({ length: NL }, () => R()), tone = Array.from({ length: NL }, (_, i) => (i % 2 ? 0.74 : 1.02) + 0.22 * R()), up01 = (u) => (u + 1) / 2;
    const at = (f, u, o = 0) => {
      const mid = 1.5, full = lerp(-0.22, PI + 0.1, f / NL), a = mid + (full - mid) * lerp(0.8, 1, smooth(0, 0.6, up01(u))) - 0.28 * smooth(0.2, 1, up01(u)) * sin((f / NL) * PI);
      const c = cos(a), sn = sin(a), e = pow(max(0, 1 - pow(abs(u), 3.2)), 0.4), fr = smooth(-0.7, 0.8, c), t = tip[floor(clamp(f, 0, NL - 0.01))], end = smooth(0.6, 1, u);
      const h = 0.13 + 0.15 * fr * lerp(0.7, 1.12, up01(u)) + o;
      return [0.244 * u + 0.008 + end * fr * (0.012 + 0.034 * t), top - 0.11 + h * sn * lerp(0.12, 1, e) + end * fr * 0.05 * (t - 0.4) - 0.03 * max(0, -c), 0.02 + ((c > 0 ? 0.262 + 0.03 * up01(u) : 0.222) + o) * c * lerp(0.74, 1, e)];
    };
    B.add('head', gridGeo(5, 18, (i, j) => { const a = j * TAU, r = pow(1 - i * i, 0.4); return [sin(a) * 0.218 * r, top - 0.135 + 0.125 * i, cos(a) * 0.222 * r + 0.028]; }), hexOf(dark)); // dark roots, so no light shows through
    const RW = NL * 3, CL = 12, tint = [], prof = [0, 0.017, 0.012];
    for (let i = 0; i <= RW; i++) for (let j = 0; j <= CL; j++) tint.push([0.55, 1.12, 0.95][i % 3] * tone[min(NL - 1, floor(i / 3))] * (0.72 + 0.42 * sin(PI * clamp(0.12 + 0.8 * j / CL, 0, 1))));
    let q = 0; B.add('head', gridGeo(RW, CL, (i, j) => at(i * NL, j * 2 - 1, prof[Math.round(i * RW) % 3]), false), hexOf(hc), { shade: () => tint[q++] });
    for (const [f, k, c] of [[1.2, 0.02, 0.35], [2.9, 0.024, 0.7], [4.6, 0.02, 0.45], [6.8, 0.018, 0.6]]) // loose highlighted strands
      B.add('head', tube([-0.7, -0.3, 0.1, 0.5, 0.85, 1.0].map((u, i) => at(f - 0.12 * i, u, 0.008 + (i > 3 ? 0.012 : 0))), (t) => k * pow(sin(PI * clamp(0.06 + 0.9 * t, 0, 1)), 0.9), { seg: 16, rad: 6 }), hexOf(mix3(hc, lite, c)));
  } else { // short springy curls
    const base = [40, 24, 19];
    B.add('head', gridGeo(7, 20, (i, j) => { const a = j * TAU, r = pow(1 - i * i, 0.4); return [sin(a) * 0.205 * r, top - 0.115 + 0.14 * i, cos(a) * 0.205 * r + 0.018]; }), hexOf(base));
    const N = 56;
    for (let i = 0; i < N; i++) {
      const k = (i + 0.5) / N, rr = sqrt(k) * 0.205, a = i * 2.39996, y = top - 0.108 + 0.135 * sqrt(max(0, 1 - pow(rr / 0.222, 2.6))), s = 0.027 + 0.012 * R();
      const x = sin(a) * rr, z = cos(a) * rr + 0.018 + 0.015 * cos(a), c = mix3(base, [96, 60, 44], R() * 0.55);
      B.add('head', new THREE.SphereGeometry(s, 6, 4), hexOf(c), { p: [x, y + R() * 0.026, z], s: [0.9, 1.15 + 0.35 * R(), 0.9], r: [(R() - 0.5) * 1.4 + z, 0, (R() - 0.5) * 1.4 - x] });
    }
  }
  return B.build().head;
}

// Expressions: lids {u: upper open angle above the pupil line, l: lower}, brows as [x, t] tracks, mouth.
const EXPR = {
  hero: {
    normal: { u: 24, l: 26, slant: 0.24, look: [0.05, 0], iris: 1, brow: [[0.03, 0.578], [0.075, 0.606], [0.118, 0.642], [0.17, 0.624]], bt: 0.0165, mouth: 'smirk' },
    blink: { u: -28, l: 26, slant: 0.1, look: [0, 0], iris: 1, brow: [[0.03, 0.572], [0.075, 0.6], [0.118, 0.636], [0.17, 0.62]], bt: 0.0165, mouth: 'smirk' },
    happy: { u: 38, l: 20, slant: 0.08, look: [0, 0], iris: 1, brow: [[0.03, 0.63], [0.075, 0.655], [0.118, 0.668], [0.172, 0.636]], bt: 0.0165, mouth: 'shout' },
    worried: { u: 44, l: 40, slant: -0.05, look: [0, 0], iris: 0.9, brow: [[0.03, 0.645], [0.075, 0.658], [0.118, 0.654], [0.17, 0.622]], bt: 0.0165, mouth: 'flat' },
    shock: { u: 66, l: 60, slant: 0, look: [0, 0], iris: 0.72, brow: [[0.034, 0.69], [0.075, 0.718], [0.12, 0.716], [0.17, 0.68]], bt: 0.0165, mouth: 'gasp' },
  },
  jeep: {
    normal: { u: 40, l: 44, slant: 0.03, look: [0, 0], iris: 1.08, brow: [[0.036, 0.655], [0.075, 0.682], [0.12, 0.682], [0.166, 0.65]], bt: 0.021, mouth: 'smile' },
    blink: { u: -30, l: 40, slant: 0, look: [0, 0], iris: 1, brow: [[0.036, 0.648], [0.075, 0.675], [0.12, 0.675], [0.166, 0.645]], bt: 0.021, mouth: 'smile' },
    happy: { u: 46, l: 26, slant: 0, look: [0, 0], iris: 1.08, brow: [[0.036, 0.675], [0.075, 0.712], [0.12, 0.712], [0.166, 0.675]], bt: 0.021, mouth: 'laugh' },
    worried: { u: 52, l: 46, slant: -0.1, look: [-0.28, 0], iris: 0.95, brow: [[0.034, 0.712], [0.075, 0.706], [0.12, 0.682], [0.164, 0.642]], bt: 0.021, mouth: 'wobble' },
    shock: { u: 70, l: 62, slant: 0, look: [0, 0], iris: 0.74, brow: [[0.036, 0.724], [0.075, 0.756], [0.12, 0.752], [0.166, 0.71]], bt: 0.021, mouth: 'gasp' },
  },
};
function faceGeo(kind, name) {
  const B = new Bucket(), h = HEADS[kind], e = EXPR[kind][name], hero = kind === 'hero', deg = PI / 180, add = (g, c, o) => B.add('f', g, c, o);
  const lidC = hexOf(mix3(rgb(h.skin), rgb(h.deep), hero ? 0.55 : 0.4)), big = name === 'shock' ? 1.14 : 1, r = h.eye.r * big;
  for (const s of [1, -1]) {
    const c = onFace(kind, s * h.eye.x, h.eye.t), p = [c.x * 0.99, c.y, c.z - r * (hero ? 0.62 : 0.42)], yaw = s * 0.2, sq = [1.06, 0.95, 0.9];
    add(ball(r, 16, 12), '#fbf6f0', { p, r: [0, yaw, 0], s: sq });
    if (e.u > 0) {
    const ly = e.look[0] - s * 0.13 + yaw, k = e.iris * (hero ? 1 : 0.94), disc = (a, rr) => new THREE.SphereGeometry(rr, 12, 2, 0, TAU, 0, a * deg).rotateX(PI / 2);
    add(disc(31 * k, r * 1.012), hexOf(mix3(rgb(h.iris), [10, 10, 12], 0.55)), { p, r: [e.look[1], ly, 0], s: sq });
    add(disc(27 * k, r * 1.02), h.iris, { p, r: [e.look[1], ly, 0], s: sq });
    add(disc(15.5 * k, r * 1.032), '#0b0709', { p, r: [e.look[1], ly, 0], s: sq });
    add(disc(6.5, r * 1.05), '#ffffff', { p, r: [e.look[1] - 0.24, ly + 0.2, 0], s: sq });
    }
    // lids are slightly larger spherical caps around the vertical axis
    const lid = (open, up) => new THREE.SphereGeometry(r * 1.085, 14, 4, 0, TAU, up ? 0 : (90 + open) * deg, (90 - open) * deg);
    add(lid(e.u, true), lidC, { p, r: [0, yaw, s * e.slant], s: sq });
    add(lid(e.l, false), lidC, { p, r: [0, yaw, s * e.slant * 0.3], s: sq });
    const lash = []; for (let i = 0; i <= 8; i++) { const a = (-80 + 20 * i) * deg, el = e.u * deg; lash.push(V(sin(a) * cos(el), sin(el), cos(a) * cos(el)).multiplyScalar(r * 1.1)); }
    if (hero || e.u <= 42) add(tube(lash, (t) => 0.0045 + 0.003 * sin(PI * t), { seg: 10, rad: 5 }), '#1a0d10', { p, r: [0, yaw, s * e.slant], s: sq });
    // brow
    const bp = e.brow.map(([x, t]) => onFace(kind, s * x, t + (hero && s < 0 ? 0.13 * x : 0), 0.012));
    add(tube(bp, (t) => e.bt * (hero ? 0.55 + 0.6 * pow(sin(PI * clamp(0.16 + 0.8 * t, 0, 1)), 0.8) - 0.35 * t : pow(sin(PI * clamp(0.12 + 0.8 * t, 0, 1)), 0.6)), { seg: 10, rad: 7, flat: 0.95 }), h.brow);
  }
  // mouth
  const m = h.mouthT, on = (x, dy, o = 0.002) => onFace(kind, x, m + dy, o), path = (pts, rad, c, o) => add(tube(pts.map(([x, d]) => on(x, d, o)), (t) => rad * pow(sin(PI * clamp(0.08 + 0.84 * t, 0, 1)), 0.6), { seg: 12, rad: 6 }), c);
  const lineC = hero ? '#5a1f22' : '#4a1c17', lip = h.lip, lipL = hexOf(mix3(rgb(h.lip), rgb(h.skin), 0.45));
  const open = (hw, up, dn, teeth, tongue) => { // open mouth: dark pool on the face, teeth, tongue, lips
    const outline = (k) => Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * TAU, c = cos(a), s = sin(a); return [c * hw * k, (s > 0 ? s * up : s * dn) * k]; });
    const pos = [], idx = [], ctr = on(0, (up - dn) / 2, 0.012); pos.push(ctr.x, ctr.y, ctr.z);
    outline(1).forEach(([x, d]) => { const q = on(x, d, 0.009); pos.push(q.x, q.y, q.z); });
    for (let i = 0; i < 16; i++) idx.push(0, 1 + i, 1 + ((i + 1) % 16));
    add(rawGeo(pos, null, null, idx), '#3b0d12');
    if (teeth) { const T = []; for (let i = 0; i <= 8; i++) { const x = lerp(-0.8, 0.8, i / 8) * hw, edge = sqrt(1 - pow(x / hw, 2)) * up; T.push([x, edge * 0.92, edge * 0.92 - min(teeth, edge * 0.92 + dn * 0.2)]); }
      const tp = [], ti = []; for (const [x, a, b] of T) { const q = on(x, a, 0.014), w = on(x, b, 0.014); tp.push(q.x, q.y, q.z, w.x, w.y, w.z); } for (let i = 0; i < 8; i++) { const a = i * 2; ti.push(a, a + 1, a + 3, a, a + 3, a + 2); }
      add(rawGeo(tp, null, null, ti), '#fdfaf2'); }
    if (tongue) { const q = on(0, -dn * 0.62, 0.004); add(ball(1, 10, 6), '#d4596a', { p: [q.x, q.y, q.z], s: [hw * 0.55, dn * h.H * 0.32, 0.008] }); }
    add(tube(outline(1.04).map(([x, d]) => on(x, d, 0.004)), 0.0058, { seg: 34, rad: 6, closed: true }), lipL);
  };
  if (e.mouth === 'smirk') { path([[-0.068, -0.004], [-0.03, -0.012], [0.02, -0.006], [0.062, 0.016], [0.08, 0.034]], 0.0075, lineC); path([[-0.04, -0.034], [0.005, -0.038], [0.045, -0.018]], 0.011, lipL, -0.002); path([[-0.05, 0.008], [-0.012, 0.012], [0.03, 0.018]], 0.008, lipL, -0.002); }
  if (e.mouth === 'flat') { path([[-0.06, -0.016], [-0.02, 0.002], [0.02, 0.002], [0.06, -0.016]], 0.008, lineC); path([[-0.04, -0.034], [0, -0.028], [0.04, -0.034]], 0.01, lipL, -0.002); }
  if (e.mouth === 'smile') { path([[-0.082, 0.026], [-0.045, -0.002], [0, -0.014], [0.045, -0.002], [0.082, 0.026]], 0.0075, lineC); path([[-0.045, -0.026], [0, -0.042], [0.045, -0.026]], 0.0125, lip, -0.002); path([[-0.045, 0.014], [0, 0.006], [0.045, 0.014]], 0.009, lip, -0.002); }
  if (e.mouth === 'wobble') { path([[-0.07, -0.022], [-0.035, -0.002], [0, -0.012], [0.035, 0.004], [0.07, -0.02]], 0.008, lineC); path([[-0.04, -0.034], [0, -0.042], [0.04, -0.03]], 0.0115, lip, -0.002); }
  if (e.mouth === 'shout') open(0.078, 0.05, 0.1, 0.034, true);
  if (e.mouth === 'laugh') open(0.08, 0.034, 0.092, 0.034, true);
  if (e.mouth === 'gasp') open(hero ? 0.056 : 0.068, 0.06, 0.1, 0.022, true);
  return B.build().f;
}

/* ------------------------------------------------------------------ driver body, arms and steering wheel */
// Driver space: origin on the seat, neck pivot at (0, 0.53, 0). Built at three steering positions for morphing.
const NECK_Y = 0.53, HEAD_K = 1.12; // big heads, as in the film
function bodyGeo(kind, steer) {
  const B = new Bucket(), hero = kind === 'hero', h = HEADS[kind], add = (g, c, o) => B.add('d', g, c, o);
  const cloth = hero ? '#6a359c' : '#f0d264', clothD = hero ? '#4c2378' : '#d4b045';
  const rw = curve([[0, 0.17], [0.12, 0.185], [0.3, 0.228], [0.42, 0.24], [0.48, 0.2], [0.53, 0.105], [0.56, 0.07]]), rd = curve([[0, 0.14], [0.12, 0.145], [0.3, 0.16], [0.42, 0.138], [0.5, 0.108], [0.56, 0.065]]);
  add(gridGeo(13, 20, (i, j) => { const y = i * 0.56, a = j * TAU, s = sin(a), c = cos(a); return [rw(y) * sign(s) * pow(abs(s), 0.88), y, rd(y) * sign(c) * pow(abs(c), 0.88)]; }), cloth, { shade: (x, y) => 0.8 + 0.3 * smooth(0, 0.5, y) });
  // front panel: tee / open shirt collar
  const front = (x, y, o) => { const s = clamp(abs(x) / rw(y), 0, 0.98); return [x, y, rd(y) * pow(sqrt(1 - pow(s, 2.27)), 0.88) + o]; };
  const panel = (w, y0, y1, o, c) => { const p = [], idx = []; for (let i = 0; i <= 8; i++) for (let j = 0; j <= 4; j++) { const y = lerp(y0, y1, i / 8); p.push(...front(lerp(-1, 1, j / 4) * w(i / 8), y, o)); } for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) { const a = i * 5 + j; idx.push(a, a + 1, a + 6, a, a + 6, a + 5); } add(rawGeo(p, null, null, idx), c); };
  if (hero) {
    panel((t) => 0.032 + 0.055 * t, 0.08, 0.53, 0.007, '#f4f2f6');
    for (const s of [1, -1]) {
      add(tube([front(s * 0.036, 0.1, 0.012), front(s * 0.052, 0.3, 0.014), front(s * 0.09, 0.47, 0.016), [s * 0.105, 0.545, 0.05]], (t) => 0.016 + 0.016 * t, { seg: 8, rad: 6 }), clothD); // lapels
      add(tube([[s * 0.1, 0.55, 0.07], [s * 0.128, 0.57, 0], [s * 0.07, 0.585, -0.105], [0, 0.59, -0.125]], 0.024, { seg: 8, rad: 6 }), clothD); // raised collar
    }
  } else {
    panel((t) => 0.004 + 0.06 * smooth(0.55, 1, t), 0.2, 0.54, 0.006, h.skin);
    for (const s of [1, -1]) add(tube([front(s * 0.012, 0.41, 0.014), front(s * 0.07, 0.47, 0.02), [s * 0.11, 0.545, 0.04], [s * 0.07, 0.565, -0.09], [0, 0.57, -0.115]], (t) => 0.026 - 0.008 * t, { seg: 10, rad: 6 }), '#f8e08a');
    const R = rng(12); // printed pattern: little leaves and dots all over the shirt
    for (let i = 0; i < 64; i++) {
      const a = R() * TAU, y = 0.05 + R() * 0.42, s = sin(a), c = cos(a), x = rw(y) * sign(s) * pow(abs(s), 0.88), z = rd(y) * sign(c) * pow(abs(c), 0.88), k = 0.014 + 0.01 * R();
      add(new THREE.CircleGeometry(k, 6).scale(1, 1.7, 1), ['#c9772a', '#fff4c4', '#7f8f3a'][i % 3], { p: [x * 1.022, y, z * 1.03], r: [0, Math.atan2(x / (rw(y) ** 2), z / (rd(y) ** 2)), 0].map((v, k2) => (k2 === 2 ? 0 : v)) });
    }
  }
  // wheel and arms
  const C = V(0, 0.33, 0.44), tilt = 0.5, turn = steer * 0.75, rot = (x, y, z) => V(x, y, z).applyAxisAngle(V(0, 0, 1), turn).applyAxisAngle(V(1, 0, 0), tilt).add(C), W = hero ? 0.175 : 0.19;
  const ringPts = (r) => Array.from({ length: 16 }, (_, i) => rot(cos((i / 16) * TAU) * r, sin((i / 16) * TAU) * r, 0));
  const RimG = new THREE.TorusGeometry(W, 0.017, 7, 24).rotateZ(turn).rotateX(tilt); add(RimG, '#17151c', { p: C.toArray() }); void ringPts;
  for (const a of [PI / 2 + PI, 0.25, PI - 0.25]) add(tube([rot(0, 0, 0.01), rot(cos(a) * W * 0.55, sin(a) * W * 0.55, 0.006), rot(cos(a) * W, sin(a) * W, 0)], 0.011, { seg: 3, rad: 5 }), hero ? '#b9bcc6' : '#23211f');
  add(new THREE.CylinderGeometry(0.036, 0.042, 0.03, 12).rotateX(PI / 2).rotateX(tilt), hero ? '#d5d8e0' : '#2c2a26', { p: rot(0, 0, 0).toArray() });
  add(tube([rot(0, 0, 0), [0, 0.27, 0.66]], 0.02, { seg: 2, rad: 6 }), '#1b1a1f');
  for (const s of [1, -1]) {
    const a = PI / 2 - s * 0.95, H = rot(cos(a) * W, sin(a) * W, -0.005), S = V(s * 0.215, 0.415, -0.005), E = V(s * (0.335), 0.215 + s * steer * 0.02, 0.19).lerp(H, 0.12);
    const mid = E.clone().lerp(H, 0.5).add(V(s * 0.012, 0.0, 0)), wrist = E.clone().lerp(H, 0.84);
    if (hero) {
      add(tube([S, S.clone().lerp(E, 0.5).add(V(s * 0.025, 0.02, 0)), E, mid, wrist], (t) => 0.088 - 0.036 * t, { seg: 12, rad: 9 }), cloth, { shade: (x, y) => 0.82 + 0.35 * smooth(0.15, 0.45, y) });
      add(tube([E.clone().lerp(H, 0.74), wrist], 0.059, { seg: 2, rad: 9 }), clothD);
    } else {
      add(tube([S, S.clone().lerp(E, 0.45).add(V(s * 0.022, 0.015, 0)), S.clone().lerp(E, 0.78)], (t) => 0.086 + 0.004 * t, { seg: 7, rad: 10 }), cloth, { shade: (x, y) => 0.85 + 0.3 * smooth(0.2, 0.45, y) });
      add(tube([S.clone().lerp(E, 0.6), E, mid, wrist], (t) => 0.061 - 0.02 * t, { seg: 10, rad: 9 }), h.skin);
    }
    add(ball(1, 12, 9), h.skin, { p: H.toArray(), r: [tilt, 0, turn - s * 0.6], s: [0.05, 0.043, 0.046] });
    for (let f = 0; f < 4; f++) { const b = a + s * (-0.17 + f * 0.115); add(ball(1, 6, 4), hexOf(mix3(rgb(h.skin), rgb(h.deep), 0.18)), { p: rot(cos(b) * W, sin(b) * W, 0.02).toArray(), s: [0.017, 0.022, 0.019] }); }
    add(tube([[s * 0.09, 0.05, 0.02], [s * 0.12, 0.12, 0.3], [s * 0.13, -0.02, 0.56]], 0.08, { seg: 6, rad: 8 }), hero ? '#3f6aa0' : '#5b6f8f'); // jeans
  }
  return B.build().d;
}
const driverGeo = (kind) => once('driver' + kind, () => {
  const g = bodyGeo(kind, 0); g.morphAttributes.position = [bodyGeo(kind, 1).attributes.position, bodyGeo(kind, -1).attributes.position];
  g.computeBoundingSphere(); return g;
});

/* ------------------------------------------------------------------ vehicles */
const wheelGeo = (kind) => once('wheel' + kind, () => {
  const B = new Bucket(), add = (g, c, o) => B.add('w', g, c, o); // outside faces +X
  if (kind === 'jeep') {
    const R = 0.45, w = 0.145;
    add(lathe([[0.27, w * 0.86], [0.36, w * 1.04], [0.418, w], [R - 0.008, w * 0.8], [R - 0.008, -w * 0.8], [0.418, -w], [0.3, -w]].map(([r, y]) => [r, y]), 26), '#191a1d');
    for (let i = 0; i < 13; i++) for (const s of [1, -1]) { const a = ((i + (s > 0 ? 0 : 0.5)) / 13) * TAU; add(new THREE.BoxGeometry(w * 0.86, 0.034, 0.1), '#222327', { p: [s * w * 0.55, cos(a) * (R - 0.004), sin(a) * (R - 0.004)], r: [a, 0, 0] }); }
    add(lathe([[0.284, w * 0.9], [0.272, w * 1.02], [0.258, w * 0.98], [0.25, w * 0.62], [0.12, w * 0.56], [0.1, w * 0.8], [0, w * 0.84]], 24), '#d9c98f');
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; add(new THREE.BoxGeometry(0.012, 0.085, 0.022), '#8f9391', { p: [w * 0.62, cos(a) * 0.182, sin(a) * 0.182], r: [a, 0, 0] }); }
    add(cylX(0.075, 0.095, 0.05, 16), '#e9ebe6', { p: [w * 0.82, 0, 0] }); add(cylX(0.036, 0.04, 0.05, 12), '#c8cbc4', { p: [w * 0.98, 0, 0] });
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; add(new THREE.BoxGeometry(0.022, 0.018, 0.018), '#33342f', { p: [w * 1.0, cos(a) * 0.058, sin(a) * 0.058] }); }
  } else {
    const R = kind === 'hero' ? 0.385 : 0.375, w = 0.105, hero = kind === 'hero', rim = hero ? 0.285 : 0.235;
    add(lathe([[rim - 0.015, w * 0.7], [rim + 0.012, w * 0.98], [R - 0.045, w * 1.02], [R - 0.01, w * 0.78], [R, w * 0.3], [R, -w * 0.4], [R - 0.045, -w], [rim, -w]], 28), '#1c1b22');
    if (hero) {
      add(lathe([[rim + 0.004, w * 0.86], [rim - 0.012, w * 1.06], [rim - 0.034, w * 0.98], [rim - 0.045, w * 0.3], [0.1, w * 0.25], [0, w * 0.3]], 26), '#c9ced8', { shade: (x, y, z) => (hypot(y, z) < rim - 0.04 ? 0.32 : 1) });
      for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; add(new THREE.BoxGeometry(0.026, rim - 0.075, 0.034), '#dfe3ea', { p: [w * 0.66, cos(a) * (rim / 2 + 0.02), sin(a) * (rim / 2 + 0.02)], r: [a, 0, 0] }); }
      add(cylX(0.05, 0.075, 0.06, 16), '#e6e9ef', { p: [w * 0.75, 0, 0] }); add(ball(0.036, 10, 6), '#c42fb0', { p: [w * 1.0, 0, 0], s: [0.55, 1, 1] });
      add(torus(rim + 0.022, 0.0075, 5, 28).rotateY(PI / 2), '#f1eef6', { p: [w * 0.995, 0, 0] });
    } else {
      add(lathe([[rim, w * 0.8], [rim - 0.02, w * 1.02], [rim - 0.05, w * 0.85], [0.15, w * 0.62], [0.13, w * 0.95], [0, w * 1.18]], 24), '#d8dce4');
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; add(cylX(0.021, 0.021, 0.02, 8), '#2a2c33', { p: [w * 0.74, cos(a) * 0.172, sin(a) * 0.172] }); }
    }
  }
  return B.build().w;
});

const plateGeo = (w, h, rect) => { const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, lerp(rect[0], rect[2], uv.getX(i)), lerp(rect[1], rect[3], uv.getY(i))); return g; };

// Additive light shapes: halo quads, beam cones and the pool on the road.
function lampGlow(lamps, z, y, spread) {
  const B = new Bucket();
  for (const [x, yy, zz, r] of lamps) {
    B.add('g', new THREE.PlaneGeometry(r * 7, r * 7), '#dfeaff', { p: [x, yy, zz + 0.05], uv: 'keep' });
    // two crossed sheets using half of the radial glow: soft from every side, unlike a cone
    for (const roll of [0, PI / 2]) {
      const L = 4.6, g = new THREE.PlaneGeometry(1.5, L, 6, 5), P = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < P.count; i++) { const t = P.getY(i) / L + 0.5; P.setXYZ(i, P.getX(i) * lerp(0.28, 1, t), 0, t * L); uv.setY(i, 0.5 + 0.5 * t); }
      B.add('g', g.rotateZ(roll), '#a9c2ff', { p: [x * 1.06, yy, zz], r: [0.06, 0, 0], uv: 'keep', shade: () => 0.12 });
    }
  }
  B.add('g', new THREE.PlaneGeometry(spread, 9).rotateX(-PI / 2), '#c4d4ff', { p: [0, 0.07, z + 3.2], uv: 'keep', shade: () => 0.3 });
  void y; return B.build().g;
}
const tailGlow = (lamps, k = 6.5) => { const B = new Bucket(); for (const [x, y, z, r] of lamps) B.add('g', new THREE.PlaneGeometry(r * k, r * k).rotateY(PI), '#ff2418', { p: [x, y, z - 0.05], uv: 'keep' }); return B.build().g; };

const heroCar = () => once('hero', () => {
  const B = new Bucket(), R = rng(21), add = (n, g, c, o) => B.add(n, g, c, o);
  const arches = [{ z: 1.06, y: 0.385, r: 0.445 }, { z: -1.05, y: 0.385, r: 0.445 }];
  const ck = { a: -0.74, b: 0.44, w: 0.6 };
  const sh = makeShell({
    z0: -1.74, z1: 1.74, yc: 0.3, nz: 14, np: 11, n: 2.6, tuck: 0.07, arches,
    top: curve([[-1.74, 0.86], [-1.4, 0.93], [-1.0, 0.965], [-0.7, 0.95], [-0.2, 0.915], [0.3, 0.955], [0.5, 1.0], [0.9, 1.03], [1.3, 0.99], [1.74, 0.88]]),
    hw: curve([[-1.74, 0.82], [-1.05, 0.905], [-0.5, 0.82], [0, 0.785], [0.45, 0.83], [1.06, 0.905], [1.74, 0.82]]),
    sh: curve([[-1.74, 0.6], [-1.05, 0.87], [-0.5, 0.72], [0, 0.68], [0.45, 0.74], [1.06, 0.88], [1.74, 0.62]]),
    crown: (z) => 0.035 * (gauss(z - 1.1, 0.45) + gauss(z + 1.05, 0.45)),
    sill: () => 0.3, zoneX: [0.3, 0.34], zoneY: [0.26, 0.34], expX: 2.7, expY: 2.3,
    inner: (z) => { const t = (z - (ck.a + ck.b) / 2) / ((ck.b - ck.a) / 2); return abs(t) >= 1 ? 0 : ck.w * pow(1 - pow(abs(t), 3.6), 1 / 3.6); },
    extra: [ck.a, ck.a + 0.004, ck.a + 0.02, ck.a + 0.055, ck.b - 0.055, ck.b - 0.02, ck.b - 0.004, ck.b],
  });
  add('paint', sh.skin(), '#ffffff', { uv: 'keep' });
  // polka dots
  const placed = []; let tries = 0;
  while (placed.length < 92 && tries++ < 900) {
    const d = sh.dot(R() * 0.97, lerp(-1.72, 1.72, R()), R() < 0.5 ? 1 : -1, 0.03 + 0.027 * R());
    if (!d || placed.some((q) => q.distanceTo(d.P) < 0.185)) continue;
    placed.push(d.P); add('paint', d.g, '#ffffff', { uv: SWATCH([4, 1, 2, 4, 3, 0][placed.length % 6]) });
  }
  const ink = '#1d1630', chromeC = '#eef1f6';
  for (const s of [1, -1]) {
    for (const a of arches) {
      add('matte', sh.archLine(a, s, 0.02), '#232a55');
      add('matte', well(a.r, s), '#0b0a10', { p: [s * 0.68, a.y, a.z] });
    }
    add('matte', sh.line([[0.1, 0.4], [0.4, 0.42], [0.62, 0.42], [0.86, 0.36], [0.93, 0.2]], s), ink); // door
    add('matte', sh.line([[0.93, 0.2], [0.935, -0.1], [0.93, -0.38], [0.86, -0.5]], s), ink); add('matte', sh.line([[0.86, -0.5], [0.62, -0.54], [0.3, -0.54], [0.06, -0.54]], s), ink);
    const hp = sh.at(0.62, -0.36, s); add('chrome', rbox(0.03, 0.022, 0.13, 0.01), chromeC, { p: [hp.x + s * 0.012, hp.y, hp.z] });
    add('chrome', rbox(0.05, 0.05, 1.16, 0.022, 2), chromeC, { p: [s * 0.765, 0.305, 0] });
    add('matte', sh.line([[0.02, -0.86], [0.3, -0.87], [0.44, -0.95], [0.46, -1.3], [0.43, -1.6]], s, 0.0055), ink); // boot lid
    // mirrors
    add('paint', ball(1, 14, 10), '#ffffff', { uv: TRIM, p: [s * 0.93, 1.065, 0.42], s: [0.105, 0.075, 0.085] });
    add('chrome', new THREE.CircleGeometry(0.06, 14).rotateY(PI), '#cfe0f2', { p: [s * 0.93, 1.065, 0.334], s: [1.25, 0.95, 1] });
    add('paint', tube([[s * 0.72, 0.97, 0.45], [s * 0.82, 1.015, 0.44], [s * 0.9, 1.05, 0.43]], 0.018, { seg: 4, rad: 6 }), '#ffffff', { uv: TRIM });
    // head and tail lamps
    const hx = s * 0.6; add('paint', gridGeo(6, 18, (i, j) => { const a = j * TAU, r = 0.185 * pow(i, 0.35); return [sin(a) * r, cos(a) * r, (i - 1) * 0.34]; }), '#ffffff', { p: [hx, 0.735, 1.73], map: (x, y, z) => [0.5 + z * 0.2, clamp(0.5625 + (x + s * 0.8 * (0.95 - y)) * 0.28, 0.15, 0.99)] });
    add('chrome', torus(0.172, 0.026, 8, 26), chromeC, { p: [hx, 0.735, 1.735] });
    add('chrome', torus(0.09, 0.009, 5, 20), '#ffffff', { p: [hx, 0.735, 1.79] });
    add('lamp', ball(1, 20, 12), '#ffffff', { p: [hx, 0.735, 1.725], s: [0.158, 0.158, 0.068] });
    add('paint', ball(1, 10, 8), '#ffa21a', { p: [s * 0.735, 0.51, 1.665], s: [0.042, 0.042, 0.04] });
    add('tail', ball(1, 18, 10), '#ffffff', { p: [s * 0.56, 0.68, -1.71], s: [0.125, 0.125, 0.062] });
    add('chrome', torus(0.128, 0.017, 7, 24), chromeC, { p: [s * 0.56, 0.68, -1.71] });
    add('chrome', cylZ(0.048, 0.048, 0.24, 14, true), '#c9ced6', { p: [s * 0.36, 0.265, -1.74] }); add('matte', cylZ(0.04, 0.04, 0.02, 12), '#0a090c', { p: [s * 0.36, 0.265, -1.8] });
  }
  // underside, tub and dash
  add('matte', new THREE.BoxGeometry(1.0, 0.44, 1.16), '#0e0d13', { p: [0, 0.47, 1.02] }); add('matte', new THREE.BoxGeometry(1.0, 0.42, 0.92), '#0e0d13', { p: [0, 0.46, -1.13] }); add('matte', new THREE.BoxGeometry(1.4, 0.08, 1.4), '#121118', { p: [0, 0.31, 0] });
  { const pos = [], idx = [], P = V(); for (const s of [1, -1]) { const base = pos.length / 3; let k = 0; for (let i = 0; i <= 30; i++) { const z = lerp(ck.a, ck.b, 0.5 - 0.5 * cos((i / 30) * PI)); sh.at(0, z, s, P); pos.push(P.x, P.y, P.z, P.x * 0.97, 0.33, P.z); k++; } for (let i = 0; i < k - 1; i++) { const a = base + i * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); } } add('matte', rawGeo(pos, null, null, idx), '#211c2c'); }
  { const pts = []; for (let i = 0; i < 40; i++) { const a = (i / 40) * TAU, s = sin(a) >= 0 ? 1 : -1, z = (ck.a + ck.b) / 2 + ((ck.b - ck.a) / 2) * 0.998 * cos(a); pts.push(sh.at(0, z, s).add(V(0, 0.004, 0))); } add('matte', tube(pts, 0.02, { seg: 46, rad: 5, closed: true }), '#17141f'); }
  add('matte', rbox(1.12, 0.2, 0.2, 0.07, 2), '#1a1722', { p: [0, 0.89, 0.42] }); add('matte', rbox(0.42, 0.13, 0.12, 0.05, 2), '#1a1722', { p: [-0.31, 0.98, 0.37] });
  // seats; only the passenger side has a tall headrest, so the driver stays readable from behind
  for (const s of [1, -1]) {
    const x = s * 0.31, c = '#26222e';
    add('matte', rbox(0.45, 0.62, 0.15, 0.065, 2), c, { p: [x, 0.79, -0.56], r: [-0.12, 0, 0] }); add('matte', rbox(0.46, 0.15, 0.5, 0.06, 2), c, { p: [x, 0.47, -0.3] });
    if (s > 0) { add('matte', rbox(0.27, 0.17, 0.11, 0.05), c, { p: [x, 1.235, -0.6], r: [-0.12, 0, 0] }); add('chrome', cyl(0.012, 0.012, 0.12, 6), '#aab', { p: [x, 1.12, -0.585] }); }
    add('matte', rbox(0.3, 0.42, 0.03, 0.015), '#332d3f', { p: [x, 0.82, -0.485], r: [-0.12, 0, 0] });
  }
  // windscreen
  const ws = (x, t) => { const w = lerp(0.69, 0.585, t); return [x * w, lerp(0.95, 1.5, t), lerp(0.53, 0.27, t) - 0.07 * x * x]; };
  add('paint', tube([ws(-1, 0), ws(-1, 0.5), ws(-1.0, 0.82), ws(-0.93, 0.965), ws(-0.78, 1), ws(-0.3, 1.02), ws(0.3, 1.02), ws(0.78, 1), ws(0.93, 0.965), ws(1.0, 0.82), ws(1, 0.5), ws(1, 0)], 0.024, { seg: 36, rad: 6 }), '#ffffff', { uv: TRIM });
  add('paint', tube([ws(-1, 0.02), ws(-0.5, 0.05), ws(0, 0.06), ws(0.5, 0.05), ws(1, 0.02)], 0.022, { seg: 14, rad: 6 }), '#ffffff', { uv: TRIM });
  add('glass', gridGeo(3, 8, (i, j) => ws(lerp(-0.97, 0.97, j), lerp(0.04, 0.98, i)), false), '#ffffff');
  add('matte', tube([ws(-0.5, 0.1), ws(-0.2, 0.42)], 0.007, { seg: 2, rad: 5 }), ink); add('matte', tube([ws(0.12, 0.1), ws(0.42, 0.42)], 0.007, { seg: 2, rad: 5 }), ink);
  // smiling grille, tongue-pink lip and bumpers
  const noseZ = (x) => 1.742 - 0.13 * x * x * 1.6, gx = 0.375, gy = 0.585;
  const gr = (x, y) => [x, gy + y, noseZ(x) - (y > 0 ? y * 0.12 : 0)];
  add('matte', gridGeo(4, 12, (i, j) => { const x = lerp(-1, 1, j), h = 0.115 * pow(max(0, 1 - pow(abs(x), 3)), 0.5); const q = gr(x * gx, lerp(-h, h * 0.95, i)); q[2] += 0.004; return q; }, false), '#0c0a12');
  { const pts = []; for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU, c = cos(a), s = sin(a); const q = gr(sign(c) * pow(abs(c), 0.62) * gx * (s < 0 ? 1.04 : 0.94), sign(s) * pow(abs(s), 0.7) * 0.122); q[2] += 0.012; pts.push(q); } add('chrome', tube(pts, 0.024, { seg: 44, rad: 7, closed: true }), chromeC); }
  for (let i = 0; i < 4; i++) { const y = lerp(-0.066, 0.066, i / 3), w = gx * (0.95 - abs(y) * 1.1); add('chrome', tube([gr(-w, y), gr(-w * 0.5, y - 0.008), gr(0, y - 0.012), gr(w * 0.5, y - 0.008), gr(w, y)].map((q) => [q[0], q[1], q[2] + 0.014]), 0.0125, { seg: 12, rad: 6 }), chromeC); }
  add('paint', ball(1, 16, 8), '#f0408c', { p: [0, 0.445, 1.715], s: [0.16, 0.036, 0.05] });
  const bump = (d, y, w) => { const pts = []; for (let i = 0; i <= 8; i++) { const x = lerp(-1, 1, i / 8); pts.push([x * w, y + 0.012 * x * x, d * (1.865 - 0.21 * pow(abs(x), 3))]); } return tube(pts, 0.05, { seg: 26, rad: 9, flat: 0.55 }); };
  add('chrome', bump(1, 0.375, 0.86), chromeC); add('chrome', bump(-1, 0.385, 0.86), chromeC);
  for (const s of [1, -1]) for (const d of [1, -1]) add('chrome', rbox(0.055, 0.15, 0.06, 0.025, 2), chromeC, { p: [s * 0.27, 0.395, d * 1.885] });
  // rear badge, boot handle, plate
  add('chrome', rbox(0.2, 0.03, 0.035, 0.014), chromeC, { p: [0, 0.735, -1.735], r: [-0.35, 0, 0] }); add('chrome', ball(0.026, 10, 6), chromeC, { p: [0, 0.8, -1.69] });
  add('paint', rbox(0.4, 0.105, 0.02, 0.01), '#2b1650', { p: [0, 0.565, -1.752] }); add('paint', plateGeo(0.38, 0.086, PLATE).rotateY(PI), '#ffffff', { p: [0, 0.565, -1.764], uv: 'keep' });
  add('matte', tube([[0.62, 0.95, -0.85], [0.68, 1.25, -1.0], [0.7, 1.6, -1.22]], 0.006, { seg: 6, rad: 4 }), '#222'); add('paint', ball(0.026, 8, 6), '#ffd21f', { p: [0.7, 1.61, -1.225] });
  const lamps = [[0.6, 0.735, 1.78, 0.16], [-0.6, 0.735, 1.78, 0.16]], tails = [[0.56, 0.68, -1.77, 0.125], [-0.56, 0.68, -1.77, 0.125]];
  return {
    geo: [B.build()], glow: lampGlow(lamps, 1.8, 0.7, 5), tailGlow: tailGlow(tails),
    wheels: [[0.775, 0.385, 1.06, 1, 1], [-0.775, 0.385, 1.06, -1, 1], [0.775, 0.385, -1.05, 1, 0], [-0.775, 0.385, -1.05, -1, 0]], r: 0.385,
    seat: [-0.31, 0.565, -0.34], exhaust: [[0.36, 0.27, -1.86], [-0.36, 0.27, -1.86]], steam: [0, 1.0, 1.35], roughness: 0.3, env: 0.75, shadow: [2.35, 4.4],
  };
});

const jeepCar = () => once('jeep', () => {
  const olive = '#7f8148', light = '#a19a5c', dark = '#454b2c', sand = '#c0ad68', under = '#2b2f22', seatC = '#e08a2c', seatL = '#f3b45c';
  const box = (x, y, z, nx, ny, nz) => { const ax = abs(nx), ay = abs(ny), az = abs(nz), a = ay > ax && ay > az ? [z, x] : ax > az ? [z, y] : [x, y]; return [0.5 + a[0] * 0.24, clamp(0.5625 + (a[1] - 0.6) * 0.3, 0.16, 0.99)]; };
  const build = (lvl) => {
    const B = new Bucket(), nz = noise2(60); boxMid = lvl ? 2 : 1;
    // crumple the nose more and more as the armour goes
    const dent = (g) => {
      if (!lvl) return g; const P = g.attributes.position, k = lvl === 1 ? 0.5 : 1;
      for (let i = 0; i < P.count; i++) {
        const x = P.getX(i), y = P.getY(i), z = P.getZ(i), f = smooth(0.35, 1.6, z) * k + smooth(-1.2, -1.8, z) * k * 0.6; if (!f) continue;
        const a = nz(x * 5 + 20, z * 5 + y * 4 + 20) - 0.5, b = nz(x * 6 + 40, y * 6 + z * 3 + 20) - 0.5, corner = smooth(0.1, 0.8, x) * f * sign(z);
        P.setXYZ(i, x + b * 0.1 * f - corner * 0.03, y + a * 0.17 * f, z + (b * 0.13) * f - corner * 0.13);
      }
      g.computeVertexNormals(); return g;
    };
    const add = (n, g, c, o = {}) => { // vertices are placed before denting, so parts crumple together
      const { p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], ...rest } = o; g.applyMatrix4(_m.compose(_p.set(...p), _q.setFromEuler(_e.set(...r)), _s.set(...s)));
      B.add(n, dent(g), c, rest);
    };
    const body = (g, c, o) => add('paint', g, c, { map: box, ...o });
    body(rbox(1.16, 0.26, 3.3, 0.05), under, { p: [0, 0.56, 0] });
    // bonnet
    body(rbox(1.26, 0.5, 1.2, 0.06, 2, 4), olive, { p: [0, 0.95, 0.96] }); body(rbox(1.12, 0.12, 1.22, 0.055, 2, 4), olive, { p: [0, 1.2, 0.95], r: [lvl === 2 ? -0.05 : 0, 0, 0] });
    body(rbox(0.09, 0.03, 1.12, 0.014, 1, 4), light, { p: [0, 1.263, 0.95] });
    // face: flat panel with slats
    body(rbox(1.44, 0.68, 0.11, 0.045, 2, 4), olive, { p: [0, 0.91, 1.58] }); body(rbox(0.8, 0.5, 0.04, 0.02, 1, 3), dark, { p: [0, 0.87, 1.63 - lvl * 0.03] });
    for (let i = 0; i < 9; i++) body(rbox(0.056, 0.5, 0.045, 0.02), light, { p: [(i - 4) * 0.088, 0.87, 1.655] });
    for (const s of [1, -1]) {
      const broken = lvl === 2 && s > 0;
      add('matte', cylZ(0.165, 0.175, 0.1, 20), '#20241b', { p: [s * 0.56, 1.03, 1.655], r: broken ? [0.35, 0.3, 0.2] : [0, 0, 0] });
      add('chrome', torus(0.147, 0.019, 7, 22), '#d8dccf', { p: [s * 0.56, 1.03, 1.707], r: broken ? [0.35, 0.3, 0.2] : [0, 0, 0] });
      add(broken ? 'chrome' : 'lamp', ball(1, 18, 10), broken ? '#4a4d48' : '#ffffff', { p: [s * 0.56, 1.03, broken ? 1.68 : 1.7], s: [0.138, 0.138, 0.07] });
      add('paint', ball(1, 10, 6), '#f59a22', { p: [s * 0.62, 0.77, 1.65], s: [0.04, 0.04, 0.03] });
      // stacked wing slabs
      const droop = lvl && s > 0 ? 0.06 * lvl : 0;
      body(rbox(0.36, 0.095, 1.22, 0.04, 2, 3), light, { p: [s * 0.77, 1.065, 0.97], r: [0, 0, -s * droop] }); body(rbox(0.4, 0.1, 1.28, 0.042, 2, 3), olive, { p: [s * 0.77, 0.965, 0.97], r: [0, 0, -s * droop] });
      for (let i = 0; i < 6; i++) add('matte', new THREE.BoxGeometry(0.02, 0.115, 0.032), '#191c12', { p: [s * 0.632, 1.15, 0.42 + i * 0.075] });
      const arc = (z, a0, a1) => tube(Array.from({ length: 11 }, (_, i) => { const a = lerp(a0, a1, i / 10); return [s * 0.79, 0.45 + sin(a) * 0.53, z + cos(a) * 0.53]; }), 0.024, { seg: 14, rad: 7, flat: 5.2 });
      body(arc(1.07, -0.12, 1.2), sand); body(arc(1.07, 2.1, 3.3), sand); body(arc(-1.1, -0.15, 3.25), sand);
      // cowl, step, tub sides
      body(rbox(0.12, 0.66, 0.16, 0.04, 2), olive, { p: [s * 0.68, 0.95, 0.3] }); add('matte', rbox(0.2, 0.17, 0.72, 0.04), '#26351f', { p: [s * 0.69, 0.615, -0.14] });
      add('matte', tube([[s * 0.8, 0.74, 0.12], [s * 0.84, 0.75, -0.2], [s * 0.8, 0.74, -0.46]], 0.014, { seg: 6, rad: 6 }), '#8d8f86');
      body(rbox(0.17, 0.7, 0.2, 0.045, 2), olive, { p: [s * 0.7, 0.92, -0.54] }); body(rbox(0.17, 0.42, 1.2, 0.045), olive, { p: [s * 0.7, 1.12, -1.12] });
      body(rbox(0.22, 0.09, 1.34, 0.04), light, { p: [s * 0.7, 1.325, -1.06] }); body(rbox(0.03, 0.05, 1.1, 0.014), dark, { p: [s * 0.79, 1.13, -1.1] });
      // mirrors on stalks
      if (!(lvl === 2 && s > 0)) { add('matte', tube([[s * 0.74, 1.22, 0.34], [s * 0.84, 1.36, 0.34], [s * 0.9, 1.45, 0.33]], 0.013, { seg: 4, rad: 6 }), '#1b1d18'); add('matte', ball(1, 14, 10), '#3c4038', { p: [s * 0.91, 1.505, 0.33], s: [0.085, 0.085, 0.03] }); add('chrome', new THREE.CircleGeometry(0.07, 14).rotateY(PI), '#cfdce4', { p: [s * 0.91, 1.505, 0.299] }); }
      // seats
      const x = s * 0.35; body(rbox(0.48, 0.6, 0.15, 0.07, 2), seatC, { p: [x, 0.99, -0.45], r: [-0.1, 0, 0] }); body(rbox(0.48, 0.16, 0.5, 0.06, 2), seatC, { p: [x, 0.73, -0.2] });
      for (let i = 0; i < 4; i++) for (const q of [1, -1]) add('paint', new THREE.BoxGeometry(0.012, 0.46, 0.012), seatL, { p: [x + (i - 1.5) * 0.09, 0.985, -0.45 + q * 0.074], r: [-0.1, 0, 0] });
      add('tail', ball(1, 14, 8), '#ffffff', { p: [s * 0.665, 0.85, -1.765], s: [0.085, 0.085, 0.045] }); add('matte', cylZ(0.1, 0.1, 0.05, 16), '#20241b', { p: [s * 0.665, 0.85, -1.745] });
      body(rbox(0.12, 0.3, 0.07, 0.025), dark, { p: [s * 0.33, 0.74, -1.77] });
    }
    // cowl, windscreen folded onto the bonnet, tub, tailgate
    body(rbox(1.4, 0.1, 0.16, 0.04, 2), olive, { p: [0, 1.225, 0.3] }); add('matte', rbox(1.2, 0.3, 0.05, 0.02), '#23271a', { p: [0, 1.06, 0.2] });
    const wsR = lvl === 2 ? [0.0, 0.07, 0.05] : [0, 0, 0], F = (x, z) => [x, 1.305 + 0.02 * z, z];
    body(tube([F(-0.62, 0.36), F(-0.62, 0.78), F(-0.55, 0.88), F(0, 0.9), F(0.55, 0.88), F(0.62, 0.78), F(0.62, 0.36), F(0, 0.34)], 0.024, { seg: 40, rad: 7, closed: true }), sand, { r: wsR });
    add('chrome', rbox(1.18, 0.012, 0.5, 0.004), '#9fb3a6', { p: [0, 1.302, 0.62], r: wsR }); add('matte', tube([[-0.35, 1.335, 0.4], [-0.05, 1.335, 0.72]], 0.011, { seg: 2, rad: 5 }), '#15160f', { r: wsR });
    body(rbox(1.3, 0.06, 1.3, 0.02), dark, { p: [0, 0.8, -1.05] }); body(rbox(1.24, 0.3, 0.9, 0.04), under, { p: [0, 0.68, -1.15] });
    body(rbox(1.56, 0.66, 0.11, 0.045, 2, 3), olive, { p: [0, 0.98, -1.7] }); body(rbox(1.62, 0.09, 0.17, 0.04, 2, 2), light, { p: [0, 1.325, -1.69] });
    for (const s of [1, -1]) body(rbox(0.05, 0.5, 0.03, 0.012), light, { p: [s * 0.5, 0.99, -1.765] });
    // number plate, jerry can, tow hook, spare carrier
    add('paint', rbox(0.43, 0.11, 0.03, 0.012), '#2c3420', { p: [0.36, 0.575, -1.8] }); add('paint', plateGeo(0.4, 0.09, PLATE).rotateY(PI), '#ffffff', { p: [0.36, 0.575, -1.819], uv: 'keep' });
    body(rbox(0.24, 0.33, 0.12, 0.035, 2), '#93402a', { p: [0.52, 1.09, -1.83], r: [0, 0, lvl === 2 ? 0.25 : 0] }); add('matte', rbox(0.27, 0.03, 0.14, 0.01), '#23241c', { p: [0.52, 1.09, -1.83] });
    add('matte', cylZ(0.05, 0.05, 0.12, 10), '#1c1d18', { p: [-0.08, 0.98, -1.79] });
    // bumpers
    const tilt = [0, 0.05, 0.16][lvl], bc = '#4d5143';
    body(rbox(1.72, 0.17, 0.17, 0.055, 2, 3), bc, { p: [0, 0.555 - 0.03 * lvl, 1.775], r: [0, 0, -tilt] }); for (const s of [1, -1]) add('paint', ball(0.024, 8, 6), '#d6b94a', { p: [s * 0.56, 0.555 - 0.03 * lvl - s * 0.56 * tilt, 1.862] });
    body(rbox(1.5, 0.12, 0.1, 0.04, 2), bc, { p: [0, 0.46, -1.76], r: [0, 0, tilt * 0.6] });
    add('matte', cylZ(0.042, 0.042, 0.3, 12, true), '#6b6c64', { p: [-0.5, 0.36, -1.72] });
    boxMid = 1; return B.build();
  };
  const lamps = [[0.56, 1.03, 1.77, 0.14], [-0.56, 1.03, 1.77, 0.14]], tails = [[0.665, 0.85, -1.82, 0.085], [-0.665, 0.85, -1.82, 0.085]];
  return {
    geo: [build(0), build(1), build(2)], glow: lampGlow(lamps, 1.8, 1, 5), tailGlow: tailGlow(tails, 8),
    wheels: [[0.79, 0.45, 1.07, 1, 1], [-0.79, 0.45, 1.07, -1, 1], [0.79, 0.45, -1.1, 1, 0], [-0.79, 0.45, -1.1, -1, 0]], r: 0.45, spare: [-0.08, 0.98, -1.91, 0.76],
    seat: [-0.35, 0.83, -0.24], exhaust: [[-0.5, 0.36, -1.9]], steam: [0.15, 1.25, 1.2], roughness: 0.62, env: 0.35, shadow: [2.5, 4.4],
  };
});

const policeCar = () => once('police', () => {
  const B = new Bucket(), add = (n, g, c, o) => B.add(n, g, c, o), black = '#1b1d26', white = '#f3f5f9', chromeC = '#eef1f6';
  const arches = [{ z: 1.08, y: 0.375, r: 0.43 }, { z: -1.08, y: 0.375, r: 0.43 }];
  const sh = makeShell({
    z0: -1.78, z1: 1.78, yc: 0.3, nz: 14, np: 12, n: 3.3, tuck: 0.05, arches,
    top: curve([[-1.78, 0.9], [-1.2, 0.97], [-0.6, 0.98], [0.5, 0.98], [1.0, 0.97], [1.78, 0.86]]), hw: curve([[-1.78, 0.83], [-1.08, 0.9], [0, 0.865], [1.08, 0.9], [1.78, 0.84]]),
    sh: curve([[-1.78, 0.68], [-1.08, 0.85], [0, 0.8], [1.08, 0.85], [1.78, 0.66]]), sill: () => 0.29, zoneX: [0.24, 0.24], zoneY: [0.24, 0.24], expX: 2.8, expY: 2.6,
  });
  add('paint', sh.skin(), black);
  for (const s of [1, -1]) {
    add('paint', sh.patch(s, -0.58, 0.58, 0.36, 0.985, DOOR), '#ffffff', { uv: 'keep' });
    for (const z of [0.58, 0.0, -0.58]) add('matte', sh.line([[0.36, z], [0.6, z], [0.8, z], [0.985, z]], s, 0.006, 0.006), '#0c0d12');
    for (const z of [0.12, -0.46]) { const q = sh.at(0.49, z, s); add('chrome', rbox(0.03, 0.026, 0.13, 0.012), chromeC, { p: [q.x + s * 0.02, q.y - 0.0, q.z] }); }
    for (const a of arches) { add('matte', sh.archLine(a, s, 0.017), '#3a3d4a'); add('matte', well(a.r, s), '#08080b', { p: [s * 0.68, a.y, a.z] }); }
    add('chrome', rbox(0.05, 0.05, 1.2, 0.02), chromeC, { p: [s * 0.835, 0.3, 0] });
    add('paint', ball(1, 12, 8), black, { p: [s * 0.93, 1.06, 0.5], s: [0.09, 0.065, 0.06] }); add('chrome', new THREE.CircleGeometry(0.05, 12).rotateY(PI), '#cfe0f2', { p: [s * 0.93, 1.06, 0.436], s: [1.3, 0.95, 1] }); add('paint', tube([[s * 0.78, 1.0, 0.52], [s * 0.9, 1.04, 0.5]], 0.016, { seg: 2, rad: 6 }), black);
    add('chrome', torus(0.142, 0.022, 8, 24), chromeC, { p: [s * 0.6, 0.715, 1.765] }); add('lamp', ball(1, 18, 10), '#ffffff', { p: [s * 0.6, 0.715, 1.745], s: [0.134, 0.134, 0.07] });
    add('paint', ball(1, 10, 6), '#ffa21a', { p: [s * 0.79, 0.68, 1.69], s: [0.035, 0.06, 0.04] });
    add('tail', rbox(0.3, 0.15, 0.06, 0.03, 2), '#ffffff', { p: [s * 0.62, 0.72, -1.765], r: [0, s * 0.1, 0] }); add('chrome', rbox(0.34, 0.19, 0.04, 0.035, 2), chromeC, { p: [s * 0.62, 0.72, -1.75], r: [0, s * 0.1, 0] });
    add('chrome', cylZ(0.04, 0.04, 0.2, 12, true), '#c9ced6', { p: [s * 0.45, 0.25, -1.78] });
    // push bar
    add('matte', tube([[s * 0.24, 0.3, 1.86], [s * 0.24, 0.5, 1.93], [s * 0.23, 0.72, 1.89]], 0.032, { seg: 8, rad: 7 }), '#2e313b');
  }
  // greenhouse: dark glass with white pillars and roof
  const G = (i, j, o = 0) => {
    const a = j * TAU, s = sin(a), c = cos(a), e = 0.42, hx = lerp(0.79, 0.6, pow(max(0, i), 1.25)) + o, zf = lerp(0.72, 0.24, i) + o, zb = lerp(-1.12, -0.74, i) - o, zc = (zf + zb) / 2, hz = (zf - zb) / 2;
    return [hx * sign(s) * pow(abs(s), e), 0.95 + 0.47 * i, zc + hz * sign(c) * pow(abs(c), e)];
  };
  add('glassD', gridGeo(5, 40, (i, j) => G(i, j)), '#1c2740');
  for (const j of [0.125, 0.375, 0.625, 0.875]) for (const d of [0]) add('paint', tube([G(-0.05, j + d, 0.004), G(0.35, j + d, 0.006), G(0.7, j + d, 0.006), G(1.02, j + d, 0.004)], 0.042, { seg: 6, rad: 7, flat: 0.9 }), white);
  for (const s of [1, -1]) add('paint', tube([[s * 0.8, 0.95, -0.12], [s * 0.735, 1.2, -0.17], [s * 0.6, 1.43, -0.21]], 0.03, { seg: 5, rad: 6 }), white);
  add('paint', gridGeo(6, 32, (i, j) => { const a = j * TAU, s = sin(a), c = cos(a), r = pow(1 - i * i, 0.4), e = 0.5; return [0.65 * r * sign(s) * pow(abs(s), e), 1.395 + 0.11 * i, -0.25 + 0.56 * r * sign(c) * pow(abs(c), e)]; }), white);
  add('paint', gridGeo(1, 32, (i, j) => { const a = j * TAU, s = sin(a), c = cos(a), e = 0.5; return [0.65 * i * sign(s) * pow(abs(s), e), 1.394, -0.25 + 0.56 * i * sign(c) * pow(abs(c), e)]; }, false), white);
  // light bar
  add('chrome', rbox(1.02, 0.045, 0.22, 0.02, 2), '#b9bec9', { p: [0, 1.525, -0.22] }); add('chrome', rbox(0.2, 0.1, 0.2, 0.035, 2), '#dfe3ea', { p: [0, 1.585, -0.22] });
  add('red', rbox(0.4, 0.13, 0.22, 0.055, 2), '#ffffff', { p: [0.31, 1.6, -0.22] }); add('blue', rbox(0.4, 0.13, 0.22, 0.055, 2), '#ffffff', { p: [-0.31, 1.6, -0.22] });
  // nose and tail trim
  add('matte', rbox(0.76, 0.17, 0.04, 0.03, 2), '#0b0c10', { p: [0, 0.665, 1.765] }); for (let i = 0; i < 4; i++) add('chrome', rbox(0.74, 0.016, 0.03, 0.007), chromeC, { p: [0, 0.605 + i * 0.04, 1.785] }); add('chrome', rbox(0.8, 0.2, 0.03, 0.03, 2), chromeC, { p: [0, 0.665, 1.755] });
  add('matte', tube([[-0.24, 0.62, 1.915], [0, 0.625, 1.925], [0.24, 0.62, 1.915]], 0.026, { seg: 4, rad: 7 }), '#2e313b');
  const bump = (d) => { const pts = []; for (let i = 0; i <= 8; i++) { const x = lerp(-1, 1, i / 8); pts.push([x * 0.88, 0.4, d * (1.865 - 0.2 * pow(abs(x), 3))]); } return tube(pts, 0.062, { seg: 24, rad: 8, flat: 0.55 }); };
  add('chrome', bump(1), chromeC); add('chrome', bump(-1), chromeC);
  add('paint', plateGeo(0.78, 0.2, TRUNK).rotateY(PI).rotateX(0), '#ffffff', { p: [0, 0.735, -1.788], uv: 'keep' });
  add('paint', plateGeo(0.36, 0.085, PLATE).rotateY(PI), '#ffffff', { p: [0, 0.555, -1.792], uv: 'keep' });
  add('matte', new THREE.BoxGeometry(1.0, 0.36, 3.1), '#0b0b0f', { p: [0, 0.45, 0] }); add('matte', tube([[0.5, 0.96, -1.3], [0.52, 1.4, -1.42], [0.52, 1.75, -1.6]], 0.006, { seg: 5, rad: 4 }), '#222');
  const lamps = [[0.6, 0.715, 1.8, 0.14], [-0.6, 0.715, 1.8, 0.14]], tails = [[0.62, 0.72, -1.81, 0.12], [-0.62, 0.72, -1.81, 0.12]];
  return {
    geo: [B.build()], glow: lampGlow(lamps, 1.8, 0.7, 5), tailGlow: tailGlow(tails), beacon: [[0.31, 1.62, -0.22], [-0.31, 1.62, -0.22]],
    wheels: [[0.775, 0.375, 1.08, 1, 1], [-0.775, 0.375, 1.08, -1, 1], [0.775, 0.375, -1.08, 1, 0], [-0.775, 0.375, -1.08, -1, 0]], r: 0.375,
    exhaust: [[0.45, 0.26, -1.9], [-0.45, 0.26, -1.9]], steam: [0, 1.0, 1.35], roughness: 0.28, env: 0.7, shadow: [2.35, 4.5],
  };
});

/* ------------------------------------------------------------------ model */
const live = [];                       // models updated recently, so drivers can notice each other
const _wm = new THREE.Matrix4(), _wq = new THREE.Quaternion(), _wq2 = new THREE.Quaternion(), _wp = V(), _ws = V(), _ax = V(1, 0, 0), _ay = V(0, 1, 0), _wv = V();
const smokeOpts = { size: 0.7, life: 1.1, color: '#8b8b8b', opacity: 0.5 };
const damp = (a, b, k, dt) => a + (b - a) * (1 - exp(-k * dt));
const num = (v, d = 0) => (typeof v === 'number' && v === v ? v : d);

export function createKartModel(kind, paintIndex = 0) {
  if (kind !== 'jeep' && kind !== 'police') kind = 'hero';
  const paint = ((paintIndex | 0) % PAINTS.length + PAINTS.length) % PAINTS.length;
  const car = kind === 'hero' ? heroCar() : kind === 'jeep' ? jeepCar() : policeCar();
  const M = {}, mats = [], std = (o) => { const m = new THREE.MeshStandardMaterial({ vertexColors: true, ...o }); mats.push(m); return m; };
  const basic = (o) => { const m = new THREE.MeshBasicMaterial(o); mats.push(m); return m; }, env = envTex();
  M.paint = std({ map: kind === 'hero' ? paintTex(paint) : kind === 'jeep' ? jeepTex() : policeTex(), roughness: car.roughness, metalness: 0.02, envMap: env, envMapIntensity: car.env });
  M.chrome = std({ roughness: 0.16, metalness: 0.92, envMap: env, envMapIntensity: 1.15 });
  M.matte = std({ roughness: 0.78, metalness: 0, side: THREE.DoubleSide });
  M.glassD = std({ roughness: 0.08, metalness: 0.35, envMap: env, envMapIntensity: 0.9 });
  M.glass = std({ roughness: 0.05, metalness: 0, envMap: env, envMapIntensity: 1, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
  M.lamp = std({ color: '#f4f8ff', emissive: '#eaf3ff', emissiveIntensity: 0.9, roughness: 0.15, envMap: env, envMapIntensity: 0.5 });
  M.tail = std({ color: '#c0140e', emissive: '#ff0804', emissiveIntensity: 0.5, roughness: 0.25 });
  M.red = std({ color: '#d11420', emissive: '#ff0612', emissiveIntensity: 0.2, roughness: 0.2 });
  M.blue = std({ color: '#1440d8', emissive: '#1c56ff', emissiveIntensity: 0.2, roughness: 0.2 });
  M.wheel = std({ roughness: 0.5, metalness: 0.15, envMap: env, envMapIntensity: 0.6 });

  // group (world pose) > pivot (yaw offset, spin, tumble) > rig > body (lean, bounce, squash)
  const group = new THREE.Group(), pivot = new THREE.Group(), rig = new THREE.Group(), body = new THREE.Group();
  group.rotation.order = pivot.rotation.order = 'YXZ'; const PIV = 0.75; pivot.position.y = PIV; rig.position.y = -PIV;
  group.add(pivot); pivot.add(rig); rig.add(body); group.name = 'kart:' + kind;
  const mesh = (g, m, parent = body, cast = true) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = cast; parent.add(o); return o; };
  const parts = {}; for (const k in car.geo[0]) parts[k] = mesh(car.geo[0][k], M[k], body, k !== 'glass' && k !== 'lamp' && k !== 'tail' && k !== 'red' && k !== 'blue');
  if (parts.glass) parts.glass.renderOrder = 3;

  const nW = car.wheels.length + (car.spare ? 1 : 0), wheels = new THREE.InstancedMesh(wheelGeo(kind), M.wheel, nW);
  wheels.castShadow = wheels.receiveShadow = true; wheels.boundingSphere = new THREE.Sphere(V(0, 0.6, 0), 2.6); wheels.instanceMatrix.setUsage(THREE.DynamicDrawUsage); rig.add(wheels);

  let driver = null, head = null, face = null, faces = null, expr = '';
  if (kind !== 'police') {
    M.driver = std({ roughness: 0.72 }); M.head = std({ map: headTex(kind, paint), roughness: 0.66 }); M.face = std({ roughness: 0.46 });
    driver = mesh(driverGeo(kind), M.driver); driver.position.set(...car.seat);
    head = new THREE.Group(); head.rotation.order = 'YXZ'; head.position.set(0, NECK_Y, 0); driver.add(head); head.scale.setScalar(HEAD_K);
    mesh(once('headgeo' + kind + (kind === 'hero' ? paint : ''), () => headGeo(kind, paint)), M.head, head);
    faces = once('faces' + kind, () => { const o = {}; for (const k in EXPR[kind]) o[k] = faceGeo(kind, k); return o; });
    face = mesh(faces.normal, M.face, head, false); face.receiveShadow = true; expr = 'normal';
  }

  M.shadow = basic({ color: '#000000', alphaMap: shadowTex(), transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const shadow = mesh(once('shadowG', () => new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2)), M.shadow, group, false); shadow.scale.set(car.shadow[0], 1, car.shadow[1]); shadow.renderOrder = 1;
  const add = { map: glowTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, vertexColors: true };
  M.beam = basic({ ...add, opacity: 0, side: THREE.DoubleSide }); M.tailG = basic({ ...add, opacity: 0 });
  const beam = mesh(car.glow, M.beam, rig, false), tailG = mesh(car.tailGlow, M.tailG, body, false); beam.renderOrder = tailG.renderOrder = 4; beam.visible = tailG.visible = false;
  let beacons = null;
  if (car.beacon) beacons = car.beacon.map((p, i) => { const m = new THREE.SpriteMaterial({ map: glowTex(), color: i ? '#2a62ff' : '#ff2030', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }); mats.push(m); const s = new THREE.Sprite(m); s.position.set(...p); s.scale.setScalar(1.7); s.renderOrder = 4; body.add(s); return s; });

  const S = { t: rng(live.length * 97 + paint)() * 10, spin: 0, steer: 0, lean: 0, pitch: 0, acc: 0, lastV: 0, brake: 0, drift: 0, boost: 0, head: 0, headP: 0, squash: 0, sqV: 0, air: 0, spinMax: 0, tx: 0, tz: 0, flame: 0, smoke: 0, lvl: 0, night: 0, blink: 2, force: null, far: false, fx: 0, dmg: 0 };
  const me = { x: 0, y: 0, z: 0, kind, on: 0, clock: 0 }; live.push(me);
  const setFace = (n) => { if (face && n !== expr && faces[n]) { expr = n; face.geometry = faces[n]; } };

  function placeWheels(dt) {
    const c = car.wheels;
    for (let i = 0; i < nW; i++) {
      if (i < c.length) {
        const w = c[i], up = w[3] * S.lean * 0.12 + (w[4] ? 1 : -1) * S.pitch * 0.1;
        _wq.setFromAxisAngle(_ay, (w[3] < 0 ? PI : 0) - (w[4] ? S.steer * 0.5 : 0)); _wq2.setFromAxisAngle(_ax, S.spin * w[3]); _wq.multiply(_wq2);
        _wm.compose(_wp.set(w[0], w[1] + max(0, up) - S.air * 0.06, w[2]), _wq, _ws.set(1, 1, 1));
      } else { _wq.setFromAxisAngle(_ay, PI / 2); _wq2.setFromAxisAngle(_ax, 0.4); _wq.multiply(_wq2); _wm.compose(_wp.set(car.spare[0], car.spare[1], car.spare[2]), _wq, _ws.setScalar(car.spare[3])); }
      wheels.setMatrixAt(i, _wm);
    }
    wheels.instanceMatrix.needsUpdate = true; void dt;
  }

  // local model point -> world, without touching matrices of the scene graph
  function toWorld(p) { return _wv.set(p[0], p[1] - PIV, p[2]).applyQuaternion(pivot.quaternion).add(pivot.position).applyQuaternion(group.quaternion).add(group.position); }

  function update(kart, dt, now, fx) {
    if (!kart) return; dt = clamp(num(dt, 1 / 60), 0, 0.1); S.t += dt;
    const falling = !!kart.falling, wreckT = num(kart.wreckT), v = num(kart.speed), av = abs(v), inp = kart.input || null, gy = num(kart.y) + num(kart.hopY);
    group.visible = !(wreckT > 0 && !falling); me.x = num(kart.x); me.y = gy; me.z = num(kart.z); me.on = group.visible ? 1 : 0; me.clock = num(now);
    group.position.set(me.x, gy, me.z); group.rotation.set(-num(kart.pitch), num(kart.yaw), num(kart.roll));
    if (!group.visible) { S.tx = S.tz = 0; S.lastV = 0; return; }
    const blinkOn = num(kart.invulnT) > 0 && !falling ? S.t * 11 % 1 < 0.62 : true; pivot.visible = blinkOn;

    // driving state
    const steer = clamp(num(kart.steer), -1, 1), fast = clamp(av / 22, 0, 1), boost = num(kart.boostT) > 0;
    const a = dt > 0 ? clamp((v - S.lastV) / dt, -60, 60) : 0; S.lastV = v; S.acc = damp(S.acc, a, 7, dt);
    S.steer = damp(S.steer, steer, 14, dt); S.drift = damp(S.drift, num(kart.drift), 8, dt); S.boost = damp(S.boost, boost ? 1 : 0, 7, dt);
    S.lean = damp(S.lean, -(steer * fast * 0.075 + num(kart.drift) * 0.085), 9, dt); S.pitch = damp(S.pitch, clamp(-S.acc * 0.0032, -0.06, 0.075) - S.boost * 0.05, 9, dt);
    S.spin = (S.spin + (v / car.r) * dt) % TAU;
    // landing squash: spring kicked by the length of the jump
    const air = num(kart.airTime); if (S.air > 0.16 && air <= 0.01 && !falling) S.sqV -= clamp(S.air * 7, 1.2, 4.6); S.air = kart.grounded === false || air > 0 ? air : 0;
    S.sqV += (-S.squash * 230 - S.sqV * 15) * dt; S.squash = clamp(S.squash + S.sqV * dt, -0.26, 0.2);
    const sq = S.squash + clamp(S.air, 0, 0.5) * 0.09;

    // spin-out and tumble
    const spinT = num(kart.spinT); let spinA = 0;
    if (spinT > 0) { if (spinT > S.spinMax) S.spinMax = spinT; const k = spinT / S.spinMax; spinA = k * k * TAU * max(1, Math.round(S.spinMax * 1.7)); } else S.spinMax = 0;
    if (falling) { S.tx += dt * 2.9; S.tz += dt * 1.5; } else if (S.tx || S.tz) { S.tx = S.tz = 0; }
    pivot.rotation.set(S.tx, -S.drift * 0.36 + spinA, S.tz);
    const jig = (sin(S.t * 31) * 0.5 + sin(S.t * 47 + 1)) * 0.0045 * fast * (kart.grounded === false ? 0 : 1) + sin(S.t * 26) * 0.003;
    body.rotation.set(S.pitch, 0, S.lean); body.position.y = jig + (kind === 'jeep' ? S.lvl * -0.012 : 0); body.scale.set(1 - sq * 0.45, 1 + sq, 1 - sq * 0.3);
    placeWheels(dt);

    // lights
    const braking = num(inp && inp.brake) > 0.1 || (S.acc < -9 && av > 2) || spinT > 0; S.brake = damp(S.brake, braking ? 1 : 0, 18, dt); applyLights(false);
    if (beacons) { const f = (S.t * 2.6) % 1, ph = (S.t * 13) % 1 < 0.6 ? 1 : 0.35, r = f < 0.5 ? ph : 0.06, b = f < 0.5 ? 0.06 : ph; M.red.emissiveIntensity = 0.12 + r * 1.3; M.blue.emissiveIntensity = 0.12 + b * 2.2; beacons[0].material.opacity = r * 0.8; beacons[1].material.opacity = b * 0.8; }

    // jeep damage
    let worried = false;
    if (kind === 'jeep') {
      const ar = num(kart.armor, JEEP_ARMOR) / JEEP_ARMOR, lvl = ar < 0.35 ? 2 : ar < 0.7 ? 1 : 0;
      if (lvl !== S.lvl) { S.lvl = lvl; for (const k in parts) if (car.geo[lvl][k]) parts[k].geometry = car.geo[lvl][k]; }
      const d = clamp(1 - ar, 0, 1); if (abs(d - S.dmg) > 0.01) { S.dmg = d; M.paint.color.setRGB(1 - d * 0.5, 1 - d * 0.56, 1 - d * 0.58); }
      body.rotation.z += S.lvl * 0.018; worried = ar < 0.35;
      if (ar < 0.5 && fx && fx.smoke && (S.smoke -= dt) <= 0) { // the thinner the armour, the thicker the smoke
        S.smoke = lerp(0.035, 0.12, ar * 2); const w = toWorld(car.steam), g = ar < 0.2 ? 0.2 : 0.55; smokeOpts.size = lerp(1.1, 0.55, ar * 2); smokeOpts.color = g < 0.4 ? '#3a3a3c' : '#a9a9a9'; fx.smoke(w.x, w.y, w.z, smokeOpts);
      }
    }
    // exhaust flames
    if (boost && !falling && fx && fx.flame && (S.flame -= dt) <= 0) {
      S.flame = 0.022; const p = car.exhaust[S.fx++ % car.exhaust.length], w = toWorld(p), y = num(kart.yaw) - S.drift * 0.36, back = 5 + av * 0.12;
      fx.flame(w.x, w.y, w.z, num(kart.vx, sin(y) * v) - sin(y) * back, 0.5, num(kart.vz, cos(y) * v) - cos(y) * back, num(kart.boostPow, 1) > 1.3 ? '#7ad7ff' : '#ff9a2e');
    }

    // driver
    if (driver) {
      const m = driver.morphTargetInfluences; m[0] = max(0, S.steer); m[1] = max(0, -S.steer);
      let look = -S.steer * 0.42 * (0.5 + 0.5 * fast) - S.drift * 0.22, near = 0;
      for (let i = 0; i < live.length; i++) { // notice karts close by
        const o = live[i]; if (o === me || !o.on || abs(o.clock - me.clock) > 0.5) continue;
        const dx = o.x - me.x, dz = o.z - me.z, d2 = dx * dx + dz * dz; if (d2 > 196 || abs(o.y - me.y) > 4) continue;
        const y = num(kart.yaw), f = dx * sin(y) + dz * cos(y), s = dx * cos(y) - dz * sin(y);
        if (f < 1 && f > -13 && abs(s) < 5 && o.kind !== kind) worried = worried || kind === 'jeep';
        if (d2 < 30 && f > -2.2 && abs(s) > 1) near = clamp(s * 0.25, -0.6, 0.6);
      }
      look += near; if (inp && inp.back) look = 2.3; if (worried && kind === 'jeep' && !falling && !near && sin(S.t * 1.3) > 0.72) look += 1.1; // nervous glance back
      if (falling || spinT > 0) look = sin(S.t * 17) * 0.3;
      S.head = damp(S.head, look, 9, dt); S.headP = damp(S.headP, clamp(S.acc * -0.006, -0.12, 0.14) - S.boost * 0.1 + (falling ? -0.25 : 0), 7, dt);
      head.rotation.set(S.headP + sin(S.t * 23) * 0.008 * fast, S.head, S.lean * -1.5 + S.head * 0.06); head.scale.y = HEAD_K * (1 + sq * 0.8);
      driver.rotation.z = -S.lean * 0.9; driver.rotation.x = S.pitch * 0.8;
      S.blink -= dt; if (S.blink < -0.12) S.blink = 1.6 + (S.t * 7.3 % 1) * 3;
      setFace(S.force || (falling || spinT > 0 || wreckT > 0 ? 'shock' : boost || kart.finished ? 'happy' : worried ? 'worried' : S.blink < 0 ? 'blink' : 'normal'));
    }

    // blob shadow stays on the ground
    const g = kart.groundY !== undefined && kart.groundY !== null ? num(kart.groundY, gy) : num(kart.y), hgt = max(0, gy - g);
    shadow.visible = !falling && hgt < 12 && !S.far; shadow.position.y = g - gy + 0.035; const k = 1 / (1 + hgt * 0.35); M.shadow.opacity = 0.52 * k; shadow.scale.set(car.shadow[0] * (0.75 + 0.25 * k), 1, car.shadow[1] * (0.75 + 0.25 * k)); shadow.rotation.y = pivot.rotation.y;
    beam.visible = S.night > 0.03 && !falling && !S.far;
  }

  function applyLights() {
    const n = S.night, b = S.brake;
    M.lamp.emissiveIntensity = 0.75 + n * 2.6; M.tail.emissiveIntensity = 0.12 + n * 0.45 + b * 0.95; M.beam.opacity = n * 0.95;
    M.tailG.opacity = clamp(n * 0.3 + b * 0.6, 0, 0.9); tailG.visible = M.tailG.opacity > 0.03;
  }
  function setNight(n) {
    n = clamp(num(n), 0, 1); if (abs(n - S.night) < 0.004 && n !== 0 && n !== 1) return; S.night = n;
    if (driver) { const k = 1 + n * 0.75; M.head.color.setScalar(k); M.face.color.setScalar(k); M.driver.color.setScalar(k); } // keep faces readable in the dark
    const e = 1 - n * 0.55; M.paint.envMapIntensity = car.env * e; M.chrome.envMapIntensity = 1.15 * e; M.glassD.envMapIntensity = 0.9 * e; M.glass.envMapIntensity = e; M.wheel.envMapIntensity = 0.6 * e; M.lamp.envMapIntensity = 0.5 * e; applyLights();
    beam.visible = n > 0.03 && !S.far;
  }
  function setLOD(far) { S.far = !!far; if (face) face.visible = !far; if (parts.glass) parts.glass.visible = !far; if (far) shadow.visible = beam.visible = false; }
  placeWheels(0); applyLights();
  return { group, update, setNight, setLOD, setExpression: (n) => { S.force = n || null; if (n) setFace(n); }, head, kind,
    dispose() { group.removeFromParent(); wheels.dispose(); for (const m of mats) m.dispose(); const i = live.indexOf(me); if (i >= 0) live.splice(i, 1); } };
}

/* ------------------------------------------------------------------ menu portraits */
let pr = null, prTimer = 0;
export function renderPortrait(kind, paintIndex = 0, size = 256) {
  return once(`portrait:${kind}:${paintIndex}:${size}`, () => {
    if (!pr) { // one small renderer for a burst of portraits, released shortly after the last one
      const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); r.setClearColor(0, 0); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15;
      const scene = new THREE.Scene(); scene.add(new THREE.HemisphereLight('#e8f0ff', '#8a7a90', 1.7)); const k = new THREE.DirectionalLight('#fff1dc', 2.6); k.position.set(-3, 5, 6); scene.add(k); const rim = new THREE.DirectionalLight('#c77bff', 1.1); rim.position.set(4, 3, -5); scene.add(rim);
      pr = { r, scene, cam: new THREE.PerspectiveCamera(22.5, 1, 0.1, 40) };
    }
    clearTimeout(prTimer); prTimer = setTimeout(() => { if (pr) { pr.r.dispose(); pr.r.forceContextLoss(); pr = null; } }, 2500);
    const m = createKartModel(kind, paintIndex), c = canvas(size, size); m.update({ x: 0, y: 0, z: 0, yaw: 0, steer: 0, speed: 0, grounded: true }, 0.001, -1e6); if (m.head) m.head.rotation.y = -0.18; m.group.traverse((o) => { if (o.isSprite || (o.isMesh && o.parent === m.group)) o.visible = false; }); // additive glows and the ground shadow would show as boxes on transparency
    pr.r.setPixelRatio(1); pr.r.setSize(size, size, false); pr.cam.position.set(-4.6, 2.5, 7.6); pr.cam.lookAt(0, 1.08, 0); pr.scene.add(m.group); pr.r.render(pr.scene, pr.cam);
    c.getContext('2d').drawImage(pr.r.domElement, 0, 0, size, size); m.dispose(); return c;
  });
}
