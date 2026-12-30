// Woods, gardens, hedgerows and the barley field, all instanced.
import * as THREE from 'three';
import { VALLEY_Y } from '../../config.js';
import { Geo, rgb, rng } from '../util.js';
import { foliageMaterial } from '../materials.js';
import { foliageAtlas } from '../textures.js';
import { pairs, cropOf } from './ground.js';
import { barleyTexture } from './textures.js';

/** What covers each square metre, drawn on a canvas and read back: far quicker than testing thousands of trees against every polygon. */
export class Mask {
  constructor(land) {
    const BOX = this.box = land.box, W = this.w = BOX.x1 - BOX.x0, H = this.h = BOX.z1 - BOX.z0, { data, track } = land;
    const draw = (f) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }); g.translate(-BOX.x0, -BOX.z0); f(g); return g.getImageData(0, 0, W, H).data; };
    const path = (g, p) => { g.beginPath(); p.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z))); };
    this.KIND = ['', 'home', 'wood', 'park', 'barley', 'scrub', 'open'];
    this.kinds = draw((g) => { for (const [kind, flat] of data.areas) { const p = pairs(flat), k = { home: 1, wood: 2, park: 3, scrub: 5 }[kind] || (kind === 'crop' && cropOf(p) === 0 ? 4 : 6); g.fillStyle = `rgb(${k * 40},0,0)`; path(g, p); g.fill(); } });
    this.solid = draw((g) => {
      g.strokeStyle = g.fillStyle = '#fff'; g.lineJoin = 'round'; for (const b of data.buildings) { path(g, pairs(b[2]).map(([x, z]) => [x / 10, z / 10])); g.closePath(); g.lineWidth = 2; g.stroke(); g.fill(); }
      for (const [t, w] of data.ways) if (t < 6) { path(g, pairs(w)); g.lineWidth = [11, 9, 7, 6.5, 5, 4][t]; g.stroke(); } for (const [kind, flat] of data.areas) if (['water', 'pitch', 'paved', 'fountain', 'play'].includes(kind)) { path(g, pairs(flat)); g.fill(); }
    });
    this.lap = draw((g) => { g.strokeStyle = '#fff'; for (const l of track.cut ? [track, track.lane(1)] : [track]) for (let i = 0; i < track.count; i += 2) { const a = l.pts[i], b = l.pts[(i + 3) % track.count]; g.lineWidth = 2 * (Math.max(l.edge(a.s, -1).at, l.edge(a.s, 1).at) + 1.6); g.lineCap = 'round'; path(g, [[a.x, a.z], [b.x, b.z]]); g.stroke(); } });
  }
  _at(d, x, z) { const BOX = this.box, i = Math.floor(x - BOX.x0), j = Math.floor(z - BOX.z0); return i < 0 || j < 0 || i >= this.w || j >= this.h ? 0 : d[(j * this.w + i) * 4]; }
  kind(x, z) { return this.KIND[Math.round(this._at(this.kinds, x, z) / 40)] || ''; }
  blocked(x, z, pad = 0) { for (const [a, b] of pad ? [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]] : [[0, 0]]) if (this._at(this.solid, x + a, z + b) > 90) return true; return false; }
  onLap(x, z) { return this._at(this.lap, x, z) > 60; }
}

// Tree crowns are flat sprays of leaves: few triangles, and lit from the crown's centre so that the whole reads as round.
const BARK = [0.78, 0.03, 0.97, 0.47], SPRAY = [0.505, 0.505, 0.995, 0.995], FERN = [0.01, 0.01, 0.24, 0.99]; // places in the foliage atlas
function stem(g, h, r0, r1, seg, lean, col) { for (const [a, b] of [[-0.12, 0.5], [0.5, 1]]) { const k = g.count, R = (t) => r0 + (r1 - r0) * Math.max(0, t); g.tube([lean * a, h * a, 0], [lean * b, h * b, 0], R(a), R(b), seg, col); for (let i = k; i < g.count; i++) { g.u[i * 2] = BARK[0] + (BARK[2] - BARK[0]) * g.u[i * 2]; g.u[i * 2 + 1] = BARK[1] + (BARK[3] - BARK[1]) * g.u[i * 2 + 1]; } } }
/** One spray: starts at o, grows along d (unit), w wide, l long; `side` is its other axis. c = centre the light is reckoned from. */
function spray(g, o, d, side, l, w, c, uv, c0, c1) {
  const k = g.count; for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { const p = [0, 1, 2].map((i) => o[i] + d[i] * l * v + side[i] * w * u / 2), n = [p[0] - c[0], (p[1] - c[1]) * 0.8 + 1.1, p[2] - c[2]], q = Math.hypot(...n) || 1; g.v(...p, n[0] / q, n[1] / q, n[2] / q, u < 0 ? uv[0] : uv[2], v ? uv[3] : uv[1], v ? c1 : c0); }
  g.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
}
/** Round crown at height y: rx wide, ry tall. */
function crown(g, x, y, rx, ry, n, r, dark, light) {
  for (let i = 0; i < n; i++) {
    const t = 1 - 2 * (i + 0.5) / n, a = i * 2.4 + r() * 0.5, f = Math.sqrt(1 - t * t), d = [Math.cos(a) * f, t, Math.sin(a) * f], up = Math.abs(d[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0]; let e = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]]; const q = Math.hypot(...e); e = e.map((v) => v / q); const b = [e[1] * d[2] - e[2] * d[1], e[2] * d[0] - e[0] * d[2], e[0] * d[1] - e[1] * d[0]], c = [x, y, 0], s = rx * r.range(1.05, 1.35), shade = 0.62 + 0.38 * (t * 0.5 + 0.5), D = dark.map((v) => v * shade), H = light.map((v) => v * shade);
    if (i % 3) { const m = r.range(0.62, 0.8), roll = r.range(-0.9, 0.9), A = b.map((v, k) => v * Math.cos(roll) + e[k] * Math.sin(roll)), B = e.map((v, k) => v * Math.cos(roll) - b[k] * Math.sin(roll)); spray(g, [0, 1, 2].map((k) => c[k] + d[k] * (k === 1 ? ry : rx) * m - A[k] * s * 0.62), A, B, s * 1.25, s * 1.25, c, SPRAY, D, H); }   // facing out
    else spray(g, [0, 1, 2].map((k) => c[k] + d[k] * (k === 1 ? ry : rx) * 0.12), d, r() < 0.5 ? e : b, (Math.abs(d[1]) * ry + f * rx) * 1.12, s * 1.3, c, SPRAY, D, H);                    // growing out
  }
}
function models() {
  const B = rgb('#bfae99'), D = rgb('#7f955c'), H = rgb('#e2ecc0'), out = {};
  const tree = (h, rx, ry, n, seed) => { const g = new Geo(), r = rng(seed), lean = r.range(-0.6, 0.6); stem(g, h * 0.62, h * 0.03, h * 0.016, 6, lean, B); crown(g, lean * 0.6, h - ry * 0.95, rx, ry, n, r, D, H); crown(g, lean * 0.6 + rx * 0.4, h - ry * 1.35, rx * 0.7, ry * 0.62, n >> 1, r, D, H); return g; };
  out.tree = tree(11, 3.7, 3.9, 22, 3); out.tree2 = tree(15, 4.1, 5.2, 26, 9); out.fruit = tree(4.6, 1.9, 1.6, 14, 5);
  { const g = new Geo(), r = rng(8), h = 15; stem(g, h * 0.95, 0.3, 0.05, 5, 0, B); // spruce: drooping whorls, wide at the bottom
    for (let k = 0; k < 10; k++) { const f = k / 10, len = 3.6 * (1 - f) ** 0.9 + 0.5, n = k > 6 ? 5 : 7, y = 1.5 + f * (h - 1.6); for (let i = 0; i < n; i++) { const a = (i + (k % 2) * 0.5) / n * 6.283 + r() * 0.25, d = [Math.cos(a) * 0.93, -0.36, Math.sin(a) * 0.93]; spray(g, [0, y, 0], d, [-Math.sin(a), 0, Math.cos(a)], len, len * 0.74, [0, y - 1.5, 0], FERN, rgb('#3f5a42'), rgb('#8aa884')); } }
    for (let i = 0; i < 2; i++) { const a = i * 1.57; spray(g, [0, h - 1.7, 0], [0, 1, 0], [Math.cos(a), 0, Math.sin(a)], 2, 0.9, [0, h - 3, 0], FERN, rgb('#4f6b50'), rgb('#8aa884')); } out.spruce = g; }
  { const g = new Geo(); crown(g, 0, 0.75, 1.15, 0.95, 13, rng(5), D, H); out.bush = g; }
  return out;
}

/** The leaves were painted for a jungle. Czech ones are duller. */
function muted(m, keep) {
  const f = m.onBeforeCompile; m.onBeforeCompile = (sh) => { f(sh); sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>\n{ float l = dot(diffuseColor.rgb, vec3(.3,.59,.11)); diffuseColor.rgb = mix(vec3(l * 1.12, l, l * .7), diffuseColor.rgb, ${keep.toFixed(2)}); }`); };
  m.customProgramCacheKey = () => 'muted' + keep; return m;
}

export function buildNature(land, group, mask) {
  const { track, data, R, box: BOX, spec } = land, zones = (style) => Object.keys(track.zones).filter((z) => spec.style[z] === style), r = rng(1201), own = [], all = [], spots = new Map(), CELL = 150, atlas = foliageAtlas(), fm = muted(foliageMaterial(atlas), 0.5), rt = barleyTexture(), rm = foliageMaterial(rt); own.push(atlas, fm, rt, rm);
  const W = [1, 1, 1], M = models(), geo = {}; for (const k in M) { geo[k] = M[k].build(); own.push(geo[k]); }
  { const g = new Geo(); for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3, c = Math.cos(a) * 1.15, s = Math.sin(a) * 1.15; g.v(-c, -0.55, -s, 0, 1, 0, 0, 0, W); g.v(c, -0.55, s, 0, 1, 0, 1, 0, W); g.v(c, 0.95, s, 0, 1, 0, 1, 1, W); g.v(-c, 0.95, -s, 0, 1, 0, 0, 1, W); const k = i * 4; g.i.push(k, k + 1, k + 2, k, k + 2, k + 3); } geo.barley = g.build(); own.push(geo.barley); }
  const TINT = { tree: ['#d8c8b4', '#c4bc94', '#b0b48c', '#d2bc94', '#9ca684'], spruce: ['#a8b4ac', '#90a498', '#b4b8a8'], fruit: ['#d8ccb4', '#ccc498', '#b4b88c'], plum: ['#e08a94', '#c47884', '#d49a90'], barley: ['#d8d2b8', '#d0c6a0', '#c8cca8'] }, col = {}; for (const k in TINT) col[k] = TINT[k].map((h) => new THREE.Color(h));
  const put = (k, x, z, s, tint = null) => { const key = `${k}|${Math.floor(x / CELL)},${Math.floor(z / CELL)}`; let l = spots.get(key); if (!l) spots.set(key, l = []); l.push([x, land.height(x, z), z, s, r() * 6.283, r.pick(col[tint || (k === 'tree2' || k === 'bush' ? 'tree' : k)])]); };
  const free = (x, z, pad = 1.5) => !mask.blocked(x, z, pad) && !mask.onLap(x, z), o = {};

  const N = 7.5; // one candidate per 7.5 m square
  for (let z0 = BOX.z0 + 4; z0 < BOX.z1 - 4; z0 += N) for (let x0 = BOX.x0 + 4; x0 < BOX.x1 - 4; x0 += N) {
    const x = x0 + r() * N, z = z0 + r() * N, k = mask.kind(x, z), q = r(); if (!k || (k !== 'wood' && !land.inValley(x, z)) || !free(x, z)) continue; const d = land.scan(x, z, o).d;
    if (land.inValley(x, z)) { if (spec.basin) continue; if (o.lat < 0 && d < 52 && k !== 'home' && land.height(x, z) < VALLEY_Y + 5) { if (q < 0.2) put('bush', x, z, r.range(0.8, 1.7)); continue; } if (q < 0.66) put(q < 0.3 ? 'spruce' : q < 0.5 ? 'tree' : 'tree2', x, z, r.range(0.75, 1.25)); }
    else if (k === 'wood') { if (q < 0.8) put(q < 0.28 ? 'spruce' : q < 0.55 ? 'tree' : 'tree2', x, z, r.range(0.75, 1.25)); }
  }
  // everything outside the woods stands where the aerial photo shows it, at that size
  for (const [x, z, r10, kind] of data.trees) {
    const R0 = r10 / 10; if (mask.onLap(x, z) || land.inValley(x, z) || mask.blocked(x, z, 0)) continue; const q = r(), t = kind === 2 ? 'plum' : null;
    if (R0 < 2) { if (q < 0.55) put('bush', x, z, R0 / 1.5 * r.range(0.8, 1.15), t); else put('fruit', x, z, R0 / 1.9 * r.range(0.9, 1.15), t); }
    else if (kind !== 2 && q < (R0 < 3.5 ? 0.24 : 0.1)) put('spruce', x, z, R0 / 3.4 * r.range(0.95, 1.2)); else if (R0 < 2.6) put('fruit', x, z, R0 / 1.95 * r.range(0.95, 1.2), t); else put(q < 0.65 ? 'tree' : 'tree2', x, z, R0 / 4.1 * r.range(0.95, 1.15), t);
  }
  for (const row of data.rows) { const p = pairs(row); for (let i = 1; i < p.length; i++) { const [a, b] = [p[i - 1], p[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let d = 0; d < l; d += 9) { const x = a[0] + (b[0] - a[0]) * d / l, z = a[1] + (b[1] - a[1]) * d / l; if (!mask.onLap(x, z)) put('tree2', x, z, r.range(0.7, 0.95)); } } }
  // woods beyond the detailed part
  for (const [kind, flat] of data.areas) { if (kind !== 'wood') continue; const p = pairs(flat), xs = p.map((q) => q[0]), zs = p.map((q) => q[1]), b = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], n = Math.min(500, (b[2] - b[0]) * (b[3] - b[1]) / 170); for (let i = 0; i < n; i++) { const x = r.range(b[0], b[2]), z = r.range(b[1], b[3]); if (x > BOX.x0 && x < BOX.x1 && z > BOX.z0 && z < BOX.z1 || Math.abs(x) > 1000 || Math.abs(z) > 900 || !insideP(x, z, p)) continue; put(r() < 0.4 ? 'spruce' : 'tree2', x, z, r.range(1, 1.5)); } }
  // behind the hedge on the valley road
  for (const z of zones('rim')) for (let s = track.zones[z].start; s < track.zones[z].end; s += 4.5) { const l = R.at(s, 1) + r.range(3.5, 9), q = R.P(s, l); if (free(q[0], q[2], 2)) put(r() < 0.5 ? 'bush' : 'fruit', q[0], q[2], r.range(0.9, 1.5)); }
  // barley: thick along the fence, thinning out where only the ground is seen
  for (const f of zones('field')) for (let s = track.zones[f].start - 30; s < track.zones[f].end + 40; s += 1.15) for (const side of [-1, 1]) for (let i = 0; i < 9; i++) { const l = R.at(s, side) + 1.6 + (i < 4 ? i * 1.1 + r() : 4.4 + r() ** 1.5 * 30), q = R.P(s + r(), side * l), x = q[0], z = q[2]; if (mask.kind(x, z) !== 'barley' || !free(x, z, 0)) continue; if (land.scan(x, z, o).d < R.at(o.s, o.lat < 0 ? -1 : 1) + 1.2) continue; put('barley', x, z, r.range(0.85, 1.2)); }

  const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  for (const [key, list] of spots) {
    const k = key.split('|')[0], im = new THREE.InstancedMesh(geo[k], k === 'barley' ? rm : fm, list.length);
    list.forEach(([x, y, z, s, rot, t], i) => { m4.compose(v.set(x, y, z), qt.setFromAxisAngle(Y, rot), sc.setScalar(s)); im.setMatrixAt(i, m4); im.setColorAt(i, t); });
    im.computeBoundingSphere(); im.castShadow = k !== 'barley'; im.receiveShadow = k === 'barley' || k === 'bush'; im.matrixAutoUpdate = false; im.userData.full = list.length; group.add(im); all.push(im);
  }
  return { setDensity(f) { for (const m of all) m.count = Math.max(1, Math.round(m.userData.full * f)); }, dispose() { own.forEach((q) => q.dispose()); all.forEach((m) => m.dispose()); } };
}
const insideP = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
