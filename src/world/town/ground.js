// The land under a town: heights, the valley or basin beside the lap, ponds, and a ground texture painted from the map data.
import * as THREE from 'three';
import { VALLEY_Y } from '../../config.js';
import { Geo, rgb, mix3, lerp, clamp, smooth, mod, rng, noise, fbm, roadFrame } from '../util.js';
import { litMaterial, cliffMaterial, waterMaterial } from '../materials.js';

export const pairs = (a) => { const o = []; for (let i = 0; i < a.length; i += 2) o.push([a[i], a[i + 1]]); return o; };
export const inside = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
/** Distance from a point to an open line of points. */
export function lineDist(x, z, l) {
  let b = 1e12;
  for (let i = 0; i < l.length - 1; i++) { const [ax, az] = l[i], dx = l[i + 1][0] - ax, dz = l[i + 1][1] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)), d = (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2; if (d < b) b = d; }
  return Math.sqrt(b);
}
const SLOPE = 34;                                                     // the wooded sides of the valley come down over this many metres

export class Land {
  /** spec: see createTown in ../town.js. spec.box is the detailed part, in metres: everything the lap comes near is inside. */
  constructor(track, spec) {
    const data = spec.data, BOX = this.box = spec.box; this.spec = spec;
    this.track = track; this.data = data; this.R = roadFrame(track); this.pts = track.cut ? track.pts.concat(track.cut.pts.filter((p) => p.s > track.cut.start && p.s < track.cut.end)) : track.pts;
    // nearest piece of road per 16 m cell, so that scan() only looks at a few points
    this.cell = 16; this.cw = Math.ceil((BOX.x1 - BOX.x0) / 16) + 1; this.ch = Math.ceil((BOX.z1 - BOX.z0) / 16) + 1; this.near = new Uint16Array(this.cw * this.ch);
    for (let j = 0; j < this.ch; j++) for (let i = 0; i < this.cw; i++) this.near[j * this.cw + i] = this._nearest(BOX.x0 + i * 16, BOX.z0 + j * 16);
    // ---- valley: the rim follows the left edge of the lap and then the old road, the other sides are slopes. rim = [x, z, y]
    const v = pairs(data.valley), tail = pairs(data.cliff), s0 = this.s0 = track.project(...v.at(-1)).s, s1 = this.s1 = track.project(...tail[0]).s; this.rim = []; this.ponds = []; this.r101 = [];
    for (let s = s0; s <= s1; s += 2) { const q = this.R.P(s, -track.edge(s, -1).at - 0.05); this.rim.push([q[0], q[2], q[1] - 0.03]); }
    let a = this.rim.at(-1); for (const b of tail) { const m = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)); for (let k = 1; k <= m; k++) { const x = lerp(a[0], b[0], k / m), z = lerp(a[1], b[1], k / m); this.rim.push([x, z, this.plateau(x, z) + 0.1]); } a = b; }
    this.rimLine = this.rim.map(([x, z]) => [x, z]); this.bank = [this.rimLine.at(-1), ...v, this.rimLine[0]]; this.valley = [...this.rimLine, ...v];
    this.vb = [Math.min(...this.valley.map((p) => p[0])) - 50, Math.min(...this.valley.map((p) => p[1])) - 50, Math.max(...this.valley.map((p) => p[0])) + 50, Math.max(...this.valley.map((p) => p[1])) + 50];
    // a main road can leave the lap on an embankment and run out along the valley floor (spec.gate: where)
    const gate = spec.gate && track.project(...spec.gate), main = gate ? data.ways.filter((w) => w[0] === 0).map((w) => pairs(w[1])).filter((l) => l.some(([x, z]) => inside(x, z, this.valley))) : [];
    for (const l of main) for (let i = 0; i < l.length - 1; i++) { const m = Math.ceil(Math.hypot(l[i + 1][0] - l[i][0], l[i + 1][1] - l[i][1]) / 8); for (let k = 0; k <= m; k++) { const x = lerp(l[i][0], l[i + 1][0], k / m), z = lerp(l[i][1], l[i + 1][1], k / m), d = Math.hypot(x - gate.x, z - gate.z); if (x < gate.x && d < 190) this.r101.push([x, z, Math.max(VALLEY_Y + 0.2, gate.y - Math.max(0, d - 12) * 0.16)]); } }
    this.ponds = data.areas.filter((a) => a[0] === 'water').map((a) => pairs(a[1])).filter((p) => p.every(([x, z]) => x > BOX.x0 && x < BOX.x1 && z > BOX.z0 && z < BOX.z1) && !(spec.basin && p.some(([x, z]) => inside(x, z, this.valley)))).map((p) => {   // those in the basin are the basin
      const b = [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))]; return { p, b, y: 1e9 };
    });
    for (const w of this.ponds) w.y = Math.min(...w.p.map(([x, z]) => this.height(x, z))) - 0.45;
  }
  _nearest(x, z) { let b = 1e12, n = 0; for (let i = 0; i < this.pts.length; i += 3) { const p = this.pts[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < b) { b = d; n = i; } } return n; }
  /** Nearest piece of the lap: p (track point), d (distance), lat (+ = right), s, y (road height). */
  scan(x, z, o = {}) {
    const P = this.pts, n = P.length, BOX = this.box, i = Math.round((x - BOX.x0) / 16), j = Math.round((z - BOX.z0) / 16), c = i >= 0 && j >= 0 && i < this.cw && j < this.ch ? this.near[j * this.cw + i] : this._nearest(x, z);
    let bd = 1e12, p = P[c]; for (let k = -12; k <= 12; k++) { const q = P[mod(c + k, n)], d = (q.x - x) ** 2 + (q.z - z) ** 2; if (d < bd) { bd = d; p = q; } }
    const along = (x - p.x) * p.tx + (z - p.z) * p.tz; o.p = p; o.d = Math.sqrt(bd); o.lat = (x - p.x) * -p.tz + (z - p.z) * p.tx; o.s = mod(p.s + along, this.track.length); o.y = p.y + p.slope * along; return o;
  }
  /** Real, slightly exaggerated relief; gentle invented hills beyond the data. */
  relief(x, z) {
    const D = this.data.dem, u = (x - D.x0) / D.cell, v = (z - D.z0) / D.cell, uu = clamp(u, 0, D.nx - 1.001), vv = clamp(v, 0, D.nz - 1.001), i = Math.floor(uu), j = Math.floor(vv), a = uu - i, b = vv - j, k = j * D.nx + i;
    const sa = a * a * (3 - 2 * a), sb = b * b * (3 - 2 * b), h = lerp(lerp(D.h[k], D.h[k + 1], (a + sa) / 2), lerp(D.h[k + D.nx], D.h[k + D.nx + 1], (a + sa) / 2), (b + sb) / 2) / 10, out = Math.hypot(u - uu, v - vv) * D.cell;
    return h + smooth(0, 900, out) * (fbm(x * 0.0016 + 3, z * 0.0016) * 130 - 30);
  }
  /** Is (x, z) past the rim? */
  inValley(x, z) { const b = this.vb; return x > b[0] && x < b[2] && z > b[1] && z < b[3] && inside(x, z, this.valley); }
  /** Village level: roads, gardens, fields. */
  plateau(x, z, o = this.scan(x, z)) {
    const e = o.d - o.p.hw; let h = this.relief(x, z) + (fbm(x * 0.03, z * 0.03) - 0.5) * 1.6 * smooth(20, 70, e);
    h = lerp(o.y - 0.3, h, smooth(6, 40, e));
    for (const w of this.ponds) if (w.y < 1e8 && x > w.b[0] - 14 && x < w.b[2] + 14 && z > w.b[1] - 14 && z < w.b[3] + 14) { const d = lineDist(x, z, [...w.p, w.p[0]]) * (inside(x, z, w.p) ? -1 : 1), bank = w.y + 0.5; h = d < 0 ? w.y - 1.6 * smooth(0, -5, d) + 0.25 * (1 - smooth(0, -2, d)) : lerp(bank, h, smooth(0, 13, d)); if (e < 5) h = Math.max(h, o.y - 0.3); }
    return h;
  }
  /** The valley, also defined a little beyond the rim so that the ground reaches under the road. */
  floor(x, z, o = this.scan(x, z)) {
    if (this.spec.basin) return VALLEY_Y - 1.6;                          // walls all round and water in it, see basin.js
    const db = lineDist(x, z, this.bank), dr = lineDist(x, z, this.rimLine), f = inside(x, z, this.valley) || dr < db ? smooth(0, SLOPE, db) : 0, h = this.plateau(x, z, o); if (!f) return h;
    let y = VALLEY_Y - 0.25 + (fbm(x * 0.03, z * 0.03) - 0.5) * 1.6 * smooth(3, 18, dr) + 2 * Math.exp(-dr / 4); y += smooth(75, 200, dr) * 9 * fbm(x * 0.012, z * 0.012);
    y = lerp(h, y, f); for (const [rx, rz, ry] of this.r101) { const d = Math.hypot(x - rx, z - rz); if (d < 40) y = Math.max(y, Math.min(ry, h) - Math.max(0, d - 6.5) * 0.62); }
    return y;
  }
  height(x, z, o = this.scan(x, z)) { return this.inValley(x, z) ? this.floor(x, z, o) : this.plateau(x, z, o); }
}

// ------------------------------------------------------------------ painted ground
const PAINT = { home: '#768f4e', yard: '#a39f97', meadow: '#879f50', grass: '#77964a', park: '#6f9446', scrub: '#667f40', wood: '#4a5c33', grave: '#7f9c5c', dirt: '#b19a74', play: '#d8bd84', paved: '#8a898c', pitch: '#5fa545', water: '#3f6d6c', fountain: '#a9b4b4' };
const CROPS = [['#a9a566', '#8f8a52'], ['#c9b183', '#ad9450'], ['#8d9a5a', '#76854a'], ['#6f8a48', '#5f783c'], ['#94785a', '#7d6449']];
const STREET = [[8, '#737377'], [6.6, '#78787b'], [5.6, '#808083'], [5.2, '#a39b90'], [3.6, '#8f8d8b'], [3, '#a68a60'], [1.7, '#c3b393']];
/** Barley along the lap, other crops by position. Also used to plant the stalks. */
export const cropOf = (p) => { const [x, z] = p[0], far = p.every(([a, b]) => a > -120 || a < -900 || b > 0 || b < -640); return far ? 1 + Math.abs(Math.round(x * 7 + z * 13)) % 4 : 0; };

/** The ground as a picture, painted from the map data. The aerial photo is laid over it as soon as it has arrived (see buildLand); without it this is what you see. */
function paintGround(data, track, box, k, near, valley, style) {
  const c = document.createElement('canvas'), W = c.width = Math.round((box.x1 - box.x0) * k), H = c.height = Math.round((box.z1 - box.z0) * k), g = c.getContext('2d'), r = rng(41);
  g.setTransform(k, 0, 0, k, -box.x0 * k, -box.z0 * k); g.fillStyle = '#7c954d'; g.fillRect(box.x0, box.z0, box.x1 - box.x0, box.z1 - box.z0); g.lineJoin = g.lineCap = 'round';
  const path = (p, close = true) => { g.beginPath(); p.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z))); if (close) g.closePath(); };
  const dots = (n, cols, lo, hi, a) => { for (let i = 0; i < n; i++) { g.globalAlpha = a * (0.4 + r() * 0.6); g.fillStyle = r.pick(cols); g.beginPath(); g.ellipse(r.range(box.x0, box.x1), r.range(box.z0, box.z1), r.range(lo, hi), r.range(lo, hi), r() * 3, 0, 7); g.fill(); } g.globalAlpha = 1; };
  if (near) dots(1500, ['#8a9f55', '#6a8445', '#98a262', '#627d3e'], 1.5, 9, 0.4);
  for (const [kind, flat] of data.areas) {
    const p = pairs(flat); path(p);
    if (kind === 'crop') {
      const [a, b] = CROPS[cropOf(p)]; g.fillStyle = a; g.fill(); if (!near) continue;
      let ang = 0, m = 0; p.forEach((q, i) => { const w = p[(i + 1) % p.length], d = Math.hypot(w[0] - q[0], w[1] - q[1]); if (d > m) { m = d; ang = Math.atan2(w[1] - q[1], w[0] - q[0]); } });
      g.save(); g.clip(); g.strokeStyle = b; const [ox, oz] = p[0], C = Math.cos(ang), S = Math.sin(ang);
      for (let o = -900; o < 900; o += 3) { const wide = Math.round(o / 3) % 6 === 0; g.globalAlpha = wide ? 0.75 : 0.16; g.lineWidth = wide ? 0.9 : 1.2; g.beginPath(); g.moveTo(ox - C * 1400 - S * o, oz - S * 1400 + C * o); g.lineTo(ox + C * 1400 - S * o, oz + S * 1400 + C * o); g.stroke(); } g.restore(); continue;
    }
    g.fillStyle = PAINT[kind]; g.fill();
    if (kind === 'pitch' && near) { // markings, along the longer side
      if (p.length !== 4) continue; const [a, b, , d] = p, u = [b[0] - a[0], b[1] - a[1]], v = [d[0] - a[0], d[1] - a[1]], lu = Math.hypot(...u), lv = Math.hypot(...v), P = (s, t) => [a[0] + u[0] * s + v[0] * t, a[1] + u[1] * s + v[1] * t], long = lu > lv, mu = 1.6 / lu, mv = 1.6 / lv, n = 12;
      for (let i = 0; i < n; i += 2) { path(long ? [P(i / n, 0), P((i + 1) / n, 0), P((i + 1) / n, 1), P(i / n, 1)] : [P(0, i / n), P(0, (i + 1) / n), P(1, (i + 1) / n), P(1, i / n)]); g.fillStyle = '#6cb44e'; g.fill(); }
      g.strokeStyle = '#eef3e6'; g.lineWidth = 0.35; path([P(mu, mv), P(1 - mu, mv), P(1 - mu, 1 - mv), P(mu, 1 - mv)]); g.stroke(); path(long ? [P(0.5, mv), P(0.5, 1 - mv)] : [P(mu, 0.5), P(1 - mu, 0.5)], false); g.stroke(); g.beginPath(); g.arc(...P(0.5, 0.5), Math.min(lu, lv) * 0.14, 0, 7); g.stroke();
      for (const e of [0, 1]) { const q = (s, t) => (long ? P(e ? 1 - s : s, t) : P(t, e ? 1 - s : s)), f = long ? mu : mv; path([q(f, 0.25), q(f + 0.15, 0.25), q(f + 0.15, 0.75), q(f, 0.75)], false); g.stroke(); }
    }
    if (kind === 'wood' && near) { g.save(); g.clip(); dots(1400, ['#3f5629', '#5b7539', '#6d6a3c'], 1, 4, 0.5); g.restore(); }
  }
  if (near) { // paving round the houses and a drive to the nearest street
    const seg = []; for (const [t, w] of data.ways) if (t < 5) { const p = pairs(w); for (let i = 1; i < p.length; i++) seg.push([...p[i - 1], ...p[i]]); }
    g.strokeStyle = g.fillStyle = '#aaa396';
    for (const b of data.buildings) {
      const p = pairs(b[2]).map(([x, z]) => [x / 10, z / 10]), x = p.reduce((s, q) => s + q[0], 0) / p.length, z = p.reduce((s, q) => s + q[1], 0) / p.length; path(p); g.lineWidth = b[0] > 2 ? 5 : 2.4; g.stroke(); g.fill();
      let m = 900, to = null; for (const [ax, az, bx, bz] of seg) { const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)), qx = ax + dx * t, qz = az + dz * t, d = (qx - x) ** 2 + (qz - z) ** 2; if (d < m) { m = d; to = [qx, qz]; } }
      if (to) { g.lineWidth = 2.6; path([[x, z], to], false); g.stroke(); }
    }
  }
  if (valley) { path(valley); g.fillStyle = PAINT.wood; g.fill(); if (near) { g.save(); g.clip(); dots(5000, ['#3f5129', '#58703a', '#6b683d', '#7a6f48'], 1, 5, 0.5); g.restore(); } }   // no gardens down there
  const ways = data.ways.map(([t, w]) => [t, pairs(w)]).sort((a, b) => b[0] - a[0]);
  for (const [t, p] of ways) if (t < 4 && near) { path(p, false); g.strokeStyle = '#b3ad9f'; g.lineWidth = STREET[t][0] + 3.4; g.stroke(); }
  for (const [t, p] of ways) { path(p, false); g.strokeStyle = STREET[t][1]; g.lineWidth = Math.max(STREET[t][0], 1.2 / k); g.stroke(); }
  if (near) for (const [t, p] of ways) if (t < 2) { path(p, false); g.strokeStyle = '#e8e6dc'; g.lineWidth = 0.22; g.setLineDash([3, 4.5]); g.stroke(); g.setLineDash([]); }
  if (near) dots(2600, ['rgba(40,50,20,.5)', 'rgba(255,255,230,.5)'], 0.6, 7, 0.16);
  // the ground beside the lap itself: also on top of the photo, because the lap is wider than the streets
  const lap = () => {
  const verge = { town: ['#aaa294', 4.6], village: ['#8f8d62', 3.4], pond: ['#7f8752', 3], rim: ['#9a8a5c', 3.4], field: ['#a2895f', 3], forest: ['#7a7c4c', 3], hall: ['#8a8a8c', 2] };
  const zones = Object.keys(verge).flatMap((k) => Object.keys(track.zones).filter((z) => style[z] === k));
  for (const pass of [0, 1]) for (const zone of zones) {
    const [col, out] = verge[style[zone]]; g.strokeStyle = pass ? '#77767a' : col; if (pass && style[zone] === 'field') g.strokeStyle = '#a0845a'; let on = false; g.beginPath();
    for (let i = 0; i <= track.count; i++) { const p = track.pts[i % track.count]; if (p.zone === zone) { on ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z); on = true; g.lineWidth = 2 * (p.hw + (pass ? 0.5 : out)); } else on = false; } g.stroke();
  }
  if (track.cut) for (const [col, out] of [['#aaa294', 3], ['#77767a', 0.5]]) { g.strokeStyle = col; g.beginPath(); for (const p of track.cut.pts) if (p.s > track.cut.fork - 20 && p.s < track.cut.merge + 20) { g.lineTo(p.x, p.z); g.lineWidth = 2 * (p.hw + out); } g.stroke(); }
  };
  lap(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.userData.photo = (img) => {
    g.globalAlpha = 1; g.drawImage(img, box.x0, box.z0, box.x1 - box.x0, box.z1 - box.z0);
    g.globalCompositeOperation = 'multiply'; g.fillStyle = '#c4c2b4'; g.fillRect(box.x0, box.z0, box.x1 - box.x0, box.z1 - box.z0); g.globalCompositeOperation = 'source-over';   // sunlight is already in the photo, and the game adds its own
    if (valley && near) { path(valley); g.save(); g.clip(); g.globalAlpha = 0.55; g.fillStyle = '#4c5a33'; g.fillRect(box.x0, box.z0, box.x1 - box.x0, box.z1 - box.z0); g.globalAlpha = 1; dots(5000, ['#3f5129', '#58703a', '#6b683d', '#7a6f48'], 1, 5, 0.4); g.restore(); }   // seen from above it is all tree tops
    lap(); t.needsUpdate = true;
  };
  return t;
}

/** The painted map, with close-up grain so that it does not look like a print. */
function groundMaterial(map, detail) {
  const m = litMaterial({ map }, { key: 'ground', head: 'uniform sampler2D uDetail;', body: /* glsl */`
    { float a = texture2D(uDetail, vWp.xz*.19).r, b = texture2D(uDetail, vWp.xz*.043+.3).r; float near = 1. - smoothstep(60., 260., length(vWp - cameraPosition));
      diffuseColor.rgb *= mix(1., (a*1.25+.06), .75*near) * (.72 + b*.42); }` });
  const lit = m.onBeforeCompile; m.onBeforeCompile = (sh) => { lit(sh); sh.uniforms.uDetail = { value: detail }; }; return m;
}

export function buildLand(land, detail, group, small) {
  const { data, track, spec, box: BOX } = land, own = [], ROCK = rgb('#8d8468'), DIRT = rgb('#a58f66'), W = [1, 1, 1];
  const add = (geo, mat, o = {}) => { const m = new THREE.Mesh(geo, mat); m.receiveShadow = !!o.shadow; m.matrixAutoUpdate = false; group.add(m); return m; };
  const near = paintGround(data, track, BOX, small ? Math.min(1.6, spec.px) : spec.px, true, land.valley, spec.style), D = data.dem, far = { x0: D.x0, z0: D.z0, x1: D.x0 + (D.nx - 1) * D.cell, z1: D.z0 + (D.nz - 1) * D.cell }, farTex = paintGround(data, track, far, 0.8, false, land.valley, spec.style);
  const nearMat = groundMaterial(near, detail), farMat = groundMaterial(farTex, detail), outMat = litMaterial({ map: detail }); own.push(near, farTex, nearMat, farMat, outMat);

  let gone = false; const photo = Promise.all([[spec.id + '.webp', near], [spec.id + '-far.webp', farTex]].map(async ([file, tex]) => { const img = new Image(); img.src = new URL('../../../assets/' + file, import.meta.url).href; try { await img.decode(); } catch { return; } if (!gone) tex.userData.photo(img); })); // no photo: the painted map stays

  function grid(b, cell, chunk, mat, hf, colf, keep, uvBox, shadow) {
    const nx = Math.round((b.x1 - b.x0) / cell), nz = Math.round((b.z1 - b.z0) / cell), w = nx + 3, H = new Float32Array(w * (nz + 3)), K = new Uint8Array(H.length), o = {};
    for (let j = -1; j <= nz + 1; j++) for (let i = -1; i <= nx + 1; i++) { const x = b.x0 + i * cell, z = b.z0 + j * cell, k = (j + 1) * w + i + 1; H[k] = hf(x, z, o); K[k] = keep(x, z); }
    const per = Math.round(chunk / cell);
    for (let cj = 0; cj < nz; cj += per) for (let ci = 0; ci < nx; ci += per) {
      const g = new Geo(), seen = new Map();
      const vert = (i, j) => { const k = (j + 1) * w + i + 1; let v = seen.get(k); if (v !== undefined) return v; const x = b.x0 + i * cell, z = b.z0 + j * cell; let a = (H[k - 1] - H[k + 1]) / (2 * cell), c = (H[k - w] - H[k + w]) / (2 * cell); const l = Math.hypot(a, 1, c); v = g.v(x, H[k], z, a / l, 1 / l, c / l, uvBox ? (x - uvBox.x0) / (uvBox.x1 - uvBox.x0) : x / 9, uvBox ? 1 - (z - uvBox.z0) / (uvBox.z1 - uvBox.z0) : z / 9, colf(x, z, 1 / l)); seen.set(k, v); return v; };
      for (let j = cj; j < Math.min(nz, cj + per); j++) for (let i = ci; i < Math.min(nx, ci + per); i++) {
        const q = [[i, j], [i, j + 1], [i + 1, j], [i + 1, j + 1]], f = (i + j) & 1;
        for (const t of f ? [[0, 1, 2], [2, 1, 3]] : [[0, 1, 3], [0, 3, 2]]) if (keep.all ? t.every((n) => K[(q[n][1] + 1) * w + q[n][0] + 1]) : t.some((n) => K[(q[n][1] + 1) * w + q[n][0] + 1])) g.tri(...t.map((n) => vert(...q[n])));
      }
      if (g.i.length) add(g.build(), mat, { shadow });
    }
  }
  const steep = (x, z, ny) => mix3(W, mix3(DIRT, ROCK, noise(x * 0.1, z * 0.1)), clamp((0.86 - ny) * 3.2, 0, 0.8));
  const level = (x, z) => (land.inValley(x, z) ? 0 : 1); level.all = true; const down = (x, z) => (land.inValley(x, z) ? 1 : 0);
  grid(BOX, 5, 160, nearMat, (x, z, o) => land.plateau(x, z, land.scan(x, z, o)), steep, level, BOX, true);
  const vb = { x0: BOX.x0, z0: Math.floor((land.vb[1] - BOX.z0) / 5) * 5 + BOX.z0, x1: Math.ceil((land.vb[2] - BOX.x0) / 5) * 5 + BOX.x0, z1: Math.min(BOX.z1, Math.ceil((land.vb[3] - BOX.z0) / 5) * 5 + BOX.z0) };
  if (!spec.basin) grid(vb, 5, 160, nearMat, (x, z, o) => land.floor(x, z, land.scan(x, z, o)), steep, down, BOX, true);
  // the country around: from the same map data, then invented fields up to the horizon
  const hole = (b, m) => { const f = (x, z) => (x > b.x0 + m && x < b.x1 - m && z > b.z0 + m && z < b.z1 - m ? 0 : 1); f.all = false; return f; };
  grid(far, 30, 600, farMat, (x, z, o) => land.height(x, z, land.scan(x, z, o)) - (x > BOX.x0 - 1 && x < BOX.x1 + 1 && z > BOX.z0 - 1 && z < BOX.z1 + 1 ? 3 : 0), () => W, hole(BOX, 1), far);
  const FIELDS = ['#8f9a5e', '#c2ab7c', '#6f8a48', '#a9a566', '#94785a', '#7c8f50', '#465a30', '#465a30'].map((h) => rgb(h));
  grid({ x0: -2640, z0: -2460, x1: 2640, z1: 2340 }, 120, 1320, outMat, (x, z) => land.relief(x, z) - (x > far.x0 && x < far.x1 && z > far.z0 && z < far.z1 ? 8 : 0), (x, z) => FIELDS[Math.floor(noise(Math.floor(x / 240) * 1.7, Math.floor(z / 240) * 2.3 + 50) * 7.99)], hole(far, 1), null);

  // ---- cliff wall under the road
  const cm = cliffMaterial(detail, 0.45), rim = land.rim, rows = [0, 0.02, 0.06, 0.12, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1], WALL = [rgb('#7d745c'), rgb('#5f5947'), rgb('#968b6c')]; own.push(cm);
  const cols = rim.map(([x, z, top], i) => {
    const a = rim[Math.max(0, i - 1)], b = rim[Math.min(rim.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / l, nz = -(b[0] - a[0]) / l, s = i * 2, bot = Math.min(top, land.floor(x + nx * 4, z + nz * 4)) - 1.5;
    return { nx, nz, p: rows.map((f) => { const y = lerp(top, bot, f), under = top - y, o = 0.04 + smooth(0, 1.5, under) * (noise(s * 0.1, y * 0.5) - 0.15) * 1.4 + smooth(1, 12, under) * noise(s * 0.09 + 20, y * 0.06) * 3 + under * 0.04; return [x + nx * o, y, z + nz * o]; }) };
  });
  for (let c0 = 0; c0 < cols.length - 1; c0 += 40) {
    const g = new Geo(), c1 = Math.min(cols.length - 1, c0 + 40);
    for (let i = c0; i <= c1; i++) cols[i].p.forEach((q, k) => { const n = noise(i * 0.4, k * 0.7); g.v(...q, cols[i].nx, 0, cols[i].nz, i * 0.3, q[1] / 7, k < 2 ? rgb('#a08c5e') : mix3(WALL[1], WALL[n > 0.6 ? 2 : 0], n)); });
    for (let i = 0; i < c1 - c0; i++) for (let k = 0; k < rows.length - 1; k++) { const a = i * rows.length + k, b = a + rows.length; g.i.push(a, b, a + 1, b, b + 1, a + 1); }
    const [a, b, d] = [cols[c0].p[3], cols[c0].p[4], cols[c0 + 1].p[3]], n = [(d[1] - a[1]) * (b[2] - a[2]) - (d[2] - a[2]) * (b[1] - a[1]), (d[0] - a[0]) * (b[1] - a[1]) - (d[1] - a[1]) * (b[0] - a[0])];
    if (n[0] * cols[c0].nx + n[1] * cols[c0].nz < 0) for (let i = 0; i < g.i.length; i += 3) [g.i[i + 1], g.i[i + 2]] = [g.i[i + 2], g.i[i + 1]];
    add(g.build({ normals: true }), cm, { shadow: true });
  }

  // ---- ponds
  const wm = waterMaterial('.035,.045,.03', '.075,.085,.055', '.42,.52,.58'), /* village ponds are brown */ wg = new Geo(); own.push(wm);
  for (const w of land.ponds) { const k = wg.count, c = w.p.map(([x, z]) => new THREE.Vector2(x, z)); for (const [x, z] of w.p) wg.v(x, w.y, z, 0, 1, 0, 0, 0, W); for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(c, [])) { const A = w.p[a], B = w.p[b], C = w.p[d], up = (B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]) > 0; wg.i.push(k + a, k + (up ? b : d), k + (up ? d : b)); } }
  add(wg.build(), wm);
  return { photo, dispose() { gone = true; own.forEach((o) => o.dispose()); } };
}
