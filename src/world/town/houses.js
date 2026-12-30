// Every building near the lap, standing on its real footprint.
import * as THREE from 'three';
import { Geo, rgb, rng, clamp } from '../util.js';
import { pairs } from './ground.js';
import { L, BITS } from './textures.js';
import { buildDetails, buildEaves } from './details.js';

const PLASTER = ['#f4f1ea', '#f1ead9', '#ffffff', '#efe3c6', '#e8dcc4', '#e6e3dc', '#f0dfb4', '#e6cda6', '#dcdfda', '#d8b690', '#ecd8c6', '#e9d29c'].map((h) => rgb(h)), MODERN = PLASTER.filter((_, i) => [0, 1, 2, 5, 8].includes(i));
const HALL = ['#c9d0d4', '#a9b8c0', '#d8d2c2', '#9fb0a4'].map((h) => rgb(h)), GREY = rgb('#b9b6ae'), BRICK = rgb('#a8604a');
const INSULATED = ['#f2ead6', '#f0d9a8', '#e9c79a', '#dfe6d2', '#cfdde0', '#f3f1ec', '#e8b99a', '#d5dcc0', '#efe0b8'].map((h) => rgb(h));                       // the colours panel blocks were given when they were insulated
const LOOK = [ // per kind: wall layer, metres per tile (across, up), colours
  [L.house, 12, 5.8, PLASTER], [L.plain, 4, 4, PLASTER], [L.planks, 4, 4, ['#8a6646', '#a88a64', '#b9b0a0'].map((h) => rgb(h))], [L.hall, 14, 8, HALL], [L.office, 13, 6, PLASTER], [L.office, 13, 6.8, PLASTER],
  [L.glass, 18, 9.6, [rgb('#ffffff')]], [L.glass, 14, 8, [rgb('#b8c6cf')]], [L.house, 13, 7.4, [rgb('#f6f3ec')]], [L.office, 13, 7.2, [rgb('#f3efe2'), rgb('#c98a66')]], [L.planks, 3, 3, [rgb('#c08a52')]],
  [L.panel, 13.2, 5.7, INSULATED], [L.mall, 26, 20.5, [rgb('#ffffff')]],
];
export const SHED = 1, ELI = 6, CHATEAU = 8, BLOCK = 11, MALL = 12;
const PANEL = rgb('#1b2433');
/** Roof colour as the aerial photo has it: three hex digits. */
const roofColour = (hex) => rgb('#' + [...hex].map((c) => c + c).join(''), 0.92);

/** Geometry in `cell` sized chunks, all with the layer number in aInfo. */
export class Chunks {
  constructor(cell = 128) { this.cell = cell; this.map = new Map(); }
  at(x, z) { const k = Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell); let g = this.map.get(k); if (!g) { this.map.set(k, g = new Geo()); g.xs = 1; } return g; }
  /** Run f(geo) and stamp every vertex it adds with a layer; box faces get their uv scaled to metres. */
  add(x, z, layer, f, scale = 0) { const g = this.at(x, z), n = g.count; f(g); for (let i = n; i < g.count; i++) { g.x.push(layer); if (scale) { g.u[i * 2] = (Math.abs(g.n[i * 3]) > Math.abs(g.n[i * 3 + 2]) ? g.p[i * 3 + 2] : g.p[i * 3]) / scale; g.u[i * 2 + 1] = (Math.abs(g.n[i * 3 + 1]) > 0.7 ? g.p[i * 3 + 2] : g.p[i * 3 + 1]) / scale; } } }
  meshes(mat, group, cast = true) { for (const g of this.map.values()) { const m = new THREE.Mesh(g.build(), mat); m.castShadow = cast; m.receiveShadow = true; m.matrixAutoUpdate = false; group.add(m); } }
}

export function buildHouses(land, chunks, boards, signGeo) {
  const { data, spec } = land, hole = spec.hole && ((x, z) => spec.hole(land, x, z)), r = rng(2521), o = {}; let shop = 0;
  const seg = []; for (const [t, w] of data.ways) if (t < 5) { const p = pairs(w); for (let i = 1; i < p.length; i++) seg.push([...p[i - 1], ...p[i]]); }
  const toStreet = (x, z) => { let m = 1e9; for (const [ax, az, bx, bz] of seg) { if (Math.abs(ax - x) > 80 || Math.abs(az - z) > 80) continue; const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)); m = Math.min(m, (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2); } return m; };
  for (const [kind, h10, flat, roofs, hex] of data.buildings) {
    const p = pairs(flat).map(([x, z]) => [x / 10, z / 10]), n = p.length, cx = p.reduce((s, q) => s + q[0], 0) / n, cz = p.reduce((s, q) => s + q[1], 0) / n, far = land.scan(cx, cz, o).d, zone = spec.style[o.p.zone];
    const ys = p.map(([x, z]) => land.height(x, z)), lo = Math.min(...ys) - 0.5, top = ys.reduce((a, b) => a + b, 0) / n + h10 / 10, [look, tw, th, cols] = LOOK[kind], layer = (kind === MALL ? spec.mallWall?.(cx, cz) : null) ?? look, tile = roofColour(hex), dark = Math.max(...tile) < 0.14, wall = r.pick(dark && cols === PLASTER ? MODERN : cols), /* newer houses: dark roof, white walls */ flatTop = !roofs.length, up = flatTop ? top + 0.5 : top;
    const walls = [], trim = rng(Math.round(cx * 7 + cz * 13)), clear = (x, z, m) => { const q = land.scan(x, z, o); return q.d > q.p.hw + m; }; let face = 0, best = 1e9;                                          // the wall that looks at the street
    chunks.add(cx, cz, layer, (g) => {
      for (let i = 0; i < n; i++) {
        const a = p[i], b = p[(i + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 0.3) continue; const f = Math.max(1, Math.round(h10 / 10 / (th / 2))) / 2, u = Math.max(1, Math.round(len / (tw / 4))) / 4, v0 = -(top - h10 / 10 - lo) / th, bay = len < 1.8 ? 0.06 : u, off = Math.floor(r() * 4) / 4; walls.push({ a, b, len, off, bays: bay });
        if (hole && kind === MALL) { // in short pieces, so that the road can go through
          const m = Math.max(1, Math.round(len / 1.2)), P = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], V = (y) => Math.max(0, (y - top + h10 / 10) / th); let from = 0, base = null;
          const wallTo = (t) => { if (t > from) { const [c, d, y0] = [P(from), P(t), base ?? lo]; g.quad([d[0], y0, d[1]], [c[0], y0, c[1]], [c[0], up, c[1]], [d[0], up, d[1]], wall, [off + bay * from, V(y0), off + bay * t, f + 0.04]); } from = t; };
          for (let k = 0; k < m; k++) { const q = P((k + 0.5) / m), y = hole(q[0], q[1]); if (y !== base) { wallTo(k / m); base = y; } } wallTo(1);
        } else g.quad([b[0], lo, b[1]], [a[0], lo, a[1]], [a[0], up, a[1]], [b[0], up, b[1]], wall, [off, v0, off + bay, flatTop ? f + 0.04 : f]);
        const d = toStreet((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) - len; if (len > 3.2 && d < best) { best = d; face = i; }
      }
    });
    if (flatTop) chunks.add(cx, cz, L.plain, (g) => { const k = g.count, c = tile; for (const [x, z] of p) g.v(x, top, z, 0, 1, 0, x / 4, z / 4, c); for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(p.map(([x, z]) => new THREE.Vector2(x, z)), [])) { const A = p[a], B = p[b], C = p[d], ok = (B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]) > 0; g.i.push(k + a, k + (ok ? b : d), k + (ok ? d : b)); } });
    if (flatTop && kind > 2 && Math.abs(p[0][0] - p[2 % n][0]) > 8) for (let i = 0; i < 2; i++) { const x = cx + r.range(-4, 4), z = cz + r.range(-4, 4); chunks.add(cx, cz, L.plain, (g) => g.box(x, top, z, r() * 3, r.range(1.5, 3), 1.3, 1.6, GREY)); }
    const hip = kind === CHATEAU || r() < 0.32, pitch = kind === CHATEAU ? 0.95 : r.range(0.62, 0.98), ov = kind === SHED ? 0.2 : 0.45;
    roofs.forEach(([x10, z10, l10, w10, a1], ri) => {
      const x = x10 / 10, z = z10 / 10, l = l10 / 20, w = w10 / 20, ca = Math.cos(a1 / 1000), sa = Math.sin(a1 / 1000), rise = Math.min(w * (kind === SHED ? 0.45 : pitch), 5.4), k = rise / w, y0 = top + 0.02 - ri * 0.015;
      const P = (u, v, y) => [x + ca * u - sa * v, y, z + sa * u + ca * v], run = hip && l > w * 1.05 ? Math.min(w, l * 0.8) : 0, E = l + ov, e = w + ov, ye = y0 - ov * k, R = run ? l - run : E, ridge = y0 + rise, sl = Math.hypot(e, rise + ov * k) / 3.2;
      chunks.add(cx, cz, L.tiles, (g) => {
        g.quad(P(-E, e, ye), P(E, e, ye), P(R, 0, ridge), P(-R, 0, ridge), tile, [0, 0, E / 1.6, sl]); g.quad(P(E, -e, ye), P(-E, -e, ye), P(-R, 0, ridge), P(R, 0, ridge), tile, [0, 0, E / 1.6, sl]);
        if (run) for (const s of [-1, 1]) { const A = P(s * E, s * e, ye), B = P(s * E, -s * e, ye), T = P(s * R, 0, ridge); const q = g.quad(A, B, T, T, tile, [0, 0, e / 1.6, sl]); g.u[(q + 2) * 2] = g.u[(q + 3) * 2] = e / 3.2; }
      });
      if (kind !== SHED) buildEaves(chunks, { P, E, e, l, w, ye, ridge, top, height: h10 / 10, run, yaw: -a1 / 1000, r: trim, far });
      const sun = ca >= 0 ? 1 : -1; // solar panels on the side that looks south
      if (ri === 0 && kind < 2 && l > 3.4 && w > 2.6 && Math.abs(ca) > 0.5 && r() < 0.3) chunks.add(cx, cz, L.plain, (g) => { const n = Math.min(5, Math.floor((l * 1.3 - 0.6) / 1.1)), Q = (u, t) => P(u, sun * e * (1 - t), ye + (ridge - ye) * t + 0.07); for (let i = 0; i < n; i++) for (const t of [0.26, 0.54]) { const u = (i - n / 2) * 1.1; g.quad(Q(sun < 0 ? u + 1.03 : u, t), Q(sun < 0 ? u : u + 1.03, t), Q(sun < 0 ? u : u + 1.03, t + 0.26), Q(sun < 0 ? u + 1.03 : u, t + 0.26), PANEL); } });
      if (!run) chunks.add(cx, cz, kind === SHED || r() < 0.75 ? L.plain : L.planks, (g) => { const c = wall; for (const s of [-1, 1]) { const A = P(s * l, s * w, y0 - 0.1), B = P(s * l, -s * w, y0 - 0.1), T = P(s * l, 0, ridge - 0.06), q = g.quad(A, B, T, T, c, [0, 0, w / 2, rise / 4]); g.u[(q + 2) * 2] = g.u[(q + 3) * 2] = w / 4; } });
      if (ri === 0 && kind !== SHED && r() < 0.8) { const q = P(l * r.range(-0.5, 0.5), w * 0.3, 0); chunks.add(cx, cz, L.plain, (g) => { g.box(q[0], top + rise * 0.5, q[2], a1 / -1000, 0.75, rise * 0.5 + 1.1, 0.75, BRICK); g.box(q[0], top + rise + 1.1, q[2], a1 / -1000, 0.95, 0.14, 0.95, GREY); }); }
    });
    buildDetails({ chunks, land, kind, p, walls, top, up, height: h10 / 10, flatTop, far, face, th, wall, clear });
    // front door, garage door or shop window
    const a = p[face], b = p[(face + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len, nx = uz, nz = -ux, foot = land.height((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    const put = (geo, m, w, y0, h, uv, out, c) => { const mx = a[0] + ux * m + nx * out, mz = a[1] + uz * m + nz * out; geo.quad([mx + ux * w / 2, y0, mz + uz * w / 2], [mx - ux * w / 2, y0, mz - uz * w / 2], [mx - ux * w / 2, y0 + h, mz - uz * w / 2], [mx + ux * w / 2, y0 + h, mz + uz * w / 2], c, uv); };
    if (len < 3.2 || kind === ELI || kind === 7 || kind === MALL) continue;
    if ((kind === 4 || kind === 5) && far < 46 && zone === 'town' && len > 8) {
      const w = Math.min(len - 1, 13); chunks.add(cx, cz, L.bits, (g) => put(g, len / 2, w, foot - 0.1, 3.1, BITS.shop, 0.07, GREY)); const s = boards.shop[shop++ % boards.shop.length], bw = Math.min(w, 6.4); put(signGeo, len / 2, bw, foot + 3.15, bw / s.aspect, s.uv, 0.16, [1, 1, 1]);
    } else chunks.add(cx, cz, L.bits, (g) => (kind === SHED ? put(g, len / 2, Math.min(len - 0.5, 2.6), foot, 2.05, BITS.garage, 0.06, GREY) : put(g, clamp(len * 0.5 + 1.5, 1, len - 1), 1.1, foot, 2.2, BITS.door, 0.07, GREY)));
  }
}
