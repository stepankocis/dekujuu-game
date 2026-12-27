// Small maths + geometry helpers shared by the scenery builders.
import * as THREE from 'three';

export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mod = (a, n) => ((a % n) + n) % n;

export function rng(seed) { // mulberry32: identical on every client
  let a = seed >>> 0;
  const f = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  return f;
}
function hash(ix, iz) { let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function noise(x, z) { // value noise 0..1
  const ix = Math.floor(x), iz = Math.floor(z); let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
export const fbm = (x, z) => noise(x, z) * 0.55 + noise(x * 2.1 + 7, z * 2.1 - 3) * 0.29 + noise(x * 4.3 - 11, z * 4.3 + 5) * 0.16;

const _c = new THREE.Color();
const cache = new Map();
/** '#rrggbb' -> linear [r,g,b] (what vertex colours need). Cached: treat as read-only. */
export function rgb(hex, k = 1) {
  const key = hex + '|' + k; let v = cache.get(key);
  if (!v) { _c.set(hex); v = [_c.r * k, _c.g * k, _c.b * k]; cache.set(key, v); }
  return v;
}
export const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Growing indexed geometry with position/normal/uv/colour and an optional extra attribute. */
export class Geo {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; this.x = []; this.xs = 0; }
  get count() { return this.p.length / 3; }
  v(x, y, z, nx, ny, nz, u, v, c) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, v); this.c.push(c[0], c[1], c[2]); return this.p.length / 3 - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  /** a,b,c,d counter-clockwise seen from the front. uv = [u0,v0,u1,v1]. */
  quad(a, b, c, d, col, uv = [0, 0, 1, 1], col2 = col) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const k = this.v(a[0], a[1], a[2], nx, ny, nz, uv[0], uv[1], col);
    this.v(b[0], b[1], b[2], nx, ny, nz, uv[2], uv[1], col); this.v(c[0], c[1], c[2], nx, ny, nz, uv[2], uv[3], col2); this.v(d[0], d[1], d[2], nx, ny, nz, uv[0], uv[3], col2);
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3); return k;
  }
  /** Box: base centre (x,y,z), local +z faces (sin yaw, cos yaw). `skip`: string of faces to leave out: f b l r t d */
  box(x, y, z, yaw, w, h, d, col, skip = 'd', topCol = col) {
    const s = Math.sin(yaw), c = Math.cos(yaw), hw = w / 2, hd = d / 2;
    const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
    if (!skip.includes('f')) this.quad(P(-hw, 0, hd), P(hw, 0, hd), P(hw, h, hd), P(-hw, h, hd), col, undefined, topCol);
    if (!skip.includes('b')) this.quad(P(hw, 0, -hd), P(-hw, 0, -hd), P(-hw, h, -hd), P(hw, h, -hd), col, undefined, topCol);
    if (!skip.includes('r')) this.quad(P(hw, 0, hd), P(hw, 0, -hd), P(hw, h, -hd), P(hw, h, hd), col, undefined, topCol);
    if (!skip.includes('l')) this.quad(P(-hw, 0, -hd), P(-hw, 0, hd), P(-hw, h, hd), P(-hw, h, -hd), col, undefined, topCol);
    if (!skip.includes('t')) this.quad(P(-hw, h, hd), P(hw, h, hd), P(hw, h, -hd), P(-hw, h, -hd), topCol);
    if (!skip.includes('d')) this.quad(P(-hw, 0, -hd), P(hw, 0, -hd), P(hw, 0, hd), P(-hw, 0, hd), col);
  }
  /** Tube between two points. */
  tube(a, b, r0, r1, seg, col, col2 = col) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz) || 1;
    const w = [dx / l, dy / l, dz / l]; const h = Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let ux = h[1] * w[2] - h[2] * w[1], uy = h[2] * w[0] - h[0] * w[2], uz = h[0] * w[1] - h[1] * w[0]; const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
    const vx = w[1] * uz - w[2] * uy, vy = w[2] * ux - w[0] * uz, vz = w[0] * uy - w[1] * ux;
    const k = this.count;
    for (let i = 0; i <= seg; i++) {
      const t = i / seg * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), nx = ux * c + vx * s, ny = uy * c + vy * s, nz = uz * c + vz * s;
      this.v(a[0] + nx * r0, a[1] + ny * r0, a[2] + nz * r0, nx, ny, nz, i / seg, 0, col);
      this.v(b[0] + nx * r1, b[1] + ny * r1, b[2] + nz * r1, nx, ny, nz, i / seg, 1, col2);
    }
    for (let i = 0; i < seg; i++) { const q = k + i * 2; this.i.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
  }
  build({ normals = false, extra = null } = {}) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.xs) g.setAttribute('aInfo', new THREE.Float32BufferAttribute(this.x, this.xs));
    if (extra) extra(g, this);
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    if (normals) g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

/** Road-space helpers. */
export function roadFrame(track) {
  const o = {};
  /** World point at (s, lateral) `dy` above the drivable surface, ramps included. */
  const P = (s, lat, dy = 0) => { track.sample(s, o); return [o.x + o.rx * lat, o.y + track.rampHeight(o.s) + dy, o.z + o.rz * lat]; };
  const yaw = (s) => track.sample(s, o).yaw;
  const at = (s, side) => track.edge(s, side).at;
  return { P, yaw, at, ramp: track.rampHeight, sample: (s) => track.sample(s, {}) };
}

/** Static point lights baked into vertex attribute `glow` (night scenery only). */
export class LightBake {
  constructor(cell = 24) { this.cell = cell; this.map = new Map(); }
  add(x, y, z, col, k, r) {
    const l = { x, y, z, r, c: [col[0] * k, col[1] * k, col[2] * k] }, c = this.cell;
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) {
      const key = i * 4096 + j; let a = this.map.get(key); if (!a) this.map.set(key, a = []); a.push(l);
    }
  }
  at(x, y, z, nx, ny, nz, out) {
    out[0] = out[1] = out[2] = 0;
    const a = this.map.get(Math.floor(x / this.cell) * 4096 + Math.floor(z / this.cell)); if (!a) return out;
    for (const l of a) {
      const dx = l.x - x, dy = l.y - y, dz = l.z - z, d2 = dx * dx + dy * dy + dz * dz; if (d2 > l.r * l.r) continue;
      const d = Math.sqrt(d2) + 0.01, f = 1 - d / l.r, cos = Math.max(0, (dx * nx + dy * ny + dz * nz) / d) * 0.8 + 0.2, k = f * f * cos;
      out[0] += l.c[0] * k; out[1] += l.c[1] * k; out[2] += l.c[2] * k;
    }
    return out;
  }
  /** Geo.build({extra: bake.attr}) */
  get attr() {
    return (g, geo) => {
      const n = geo.count, arr = new Float32Array(n * 3), o = [0, 0, 0], p = geo.p, q = geo.n;
      for (let i = 0; i < n; i++) { this.at(p[i * 3], p[i * 3 + 1], p[i * 3 + 2], q[i * 3], q[i * 3 + 1], q[i * 3 + 2], o); arr[i * 3] = o[0]; arr[i * 3 + 1] = o[1]; arr[i * 3 + 2] = o[2]; }
      g.setAttribute('glow', new THREE.BufferAttribute(arr, 3));
    };
  }
}
