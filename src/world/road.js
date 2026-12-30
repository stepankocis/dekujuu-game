// Road surface, shoulders, barriers, ramps, boost pads, tunnels and everything painted on or bolted to the road.
import * as THREE from 'three';
import { Geo, rgb, mix3, mod, noise, fbm, clamp, rng, roadFrame } from './util.js';
import { litMaterial, boostMaterial } from './materials.js';
import { roadTexture, tunnelTexture, ROAD_TILE } from './textures.js';

/** Extrude a cross-section along the road. prof(s) -> [[lateral, dy, colour, u]...] ordered left to right (faces up / towards the inside). */
export function loft(g, R, ss, prof, { v = (s) => s / 7, ramps = false } = {}) {
  const base = (s, lat, dy) => { const p = R.P(s, lat, dy); if (!ramps) p[1] -= R.ramp(s); return p; };
  for (let i = 0; i < ss.length - 1; i++) {
    const s0 = ss[i], s1 = ss[i + 1], A = prof(s0), B = prof(s1), v0 = v(s0), v1 = v(s1);
    for (let k = 0; k < A.length - 1; k++) {
      const a = base(s0, A[k][0], A[k][1]), b = base(s0, A[k + 1][0], A[k + 1][1]), c = base(s1, B[k + 1][0], B[k + 1][1]), d = base(s1, B[k][0], B[k][1]);
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = d[0] - a[0], wy = d[1] - a[1], wz = d[2] - a[2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.hypot(nx, ny, nz);
      if (l < 1e-9) { // two corners in one place: use the diagonals. A zero normal would shade to NaN, which bloom smears into a black block.
        const ex = c[0] - a[0], ey = c[1] - a[1], ez = c[2] - a[2], fx = d[0] - b[0], fy = d[1] - b[1], fz = d[2] - b[2]; nx = ey * fz - ez * fy; ny = ez * fx - ex * fz; nz = ex * fy - ey * fx; l = Math.hypot(nx, ny, nz); if (l < 1e-9) continue;
      }
      nx /= l; ny /= l; nz /= l;
      const U = (p) => p[3] ?? p[0] / 7, q = g.count;
      g.v(...a, nx, ny, nz, U(A[k]), v0, A[k][2]); g.v(...b, nx, ny, nz, U(A[k + 1]), v0, A[k + 1][2]);
      g.v(...c, nx, ny, nz, U(B[k + 1]), v1, B[k + 1][2]); g.v(...d, nx, ny, nz, U(B[k]), v1, B[k][2]);
      g.i.push(q, q + 1, q + 2, q, q + 2, q + 3);
    }
  }
}
/** Split [a, b) into chunks of about `size` metres, each a list of s values `step` apart. */
export function spans(a, b, size, step = 2) {
  const n = Math.max(1, Math.round((b - a) / size)), out = [];
  for (let c = 0; c < n; c++) { const s0 = a + (b - a) * c / n, s1 = a + (b - a) * (c + 1) / n, m = Math.max(1, Math.round((s1 - s0) / step)); out.push(Array.from({ length: m + 1 }, (_, i) => s0 + (s1 - s0) * i / m)); }
  return out;
}

const W = [1, 1, 1];
// ------------------------------------------------------------------ pieces every map uses. [wu, wv] = a white spot in the sign atlas
const DECAL = (map) => ({ map, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
/** Wedges with chevrons and a striped back. at(s) -> { day, group, glow: Geo for the lip markers }. Returns what to dispose. */
export function buildRamps(track, R, decals, [wu, wv], at) {
  const dm = new THREE.MeshBasicMaterial({ map: decals.tex, vertexColors: true });
  for (const r of track.ramps) {
    const { day, group, glow } = at(r.s), g = new Geo(), N = 8, uv = decals.uv[day ? 'rampDay' : 'rampNight'], st = decals.uv.stripe, k = day ? 0.95 : 0.8, c = [k, k, k];
    for (let i = 0; i < N; i++) {
      const s0 = r.s + r.len * i / N, s1 = r.s + r.len * (i + 1) / N - (i === N - 1 ? 0.02 : 0), w0 = R.sample(s0).hw, w1 = R.sample(s1).hw, v0 = uv[1] + (uv[3] - uv[1]) * i / N, v1 = uv[1] + (uv[3] - uv[1]) * (i + 1) / N;
      g.quad(R.P(s0, -w0, 0.03), R.P(s0, w0, 0.03), R.P(s1, w1, 0.03), R.P(s1, -w1, 0.03), c, [uv[0], v0, uv[2], v1]);
      for (const e of [-1, 1]) { const lo0 = R.P(s0, e * w0, -R.ramp(s0)), lo1 = R.P(s1, e * w1, -R.ramp(s1)), hi0 = R.P(s0, e * w0, 0.03), hi1 = R.P(s1, e * w1, 0.03); if (e > 0) g.quad(lo0, lo1, hi1, hi0, c, st); else g.quad(lo1, lo0, hi0, hi1, c, st); }
    }
    const s1 = r.s + r.len - 0.02, w = R.sample(s1).hw, h = R.ramp(s1); g.quad(R.P(s1, w, -h), R.P(s1, -w, -h), R.P(s1, -w, 0.03), R.P(s1, w, 0.03), c, st);
    const m = new THREE.Mesh(g.build(), dm); m.matrixAutoUpdate = false; group.add(m);
    for (const e of [-1, 1]) { // glowing lip markers
      const q = R.P(s1, e * (w + 0.55), 0), k0 = glow.count; glow.box(q[0], q[1] - h, q[2], R.yaw(s1), 0.35, h + 1.8, 0.35, rgb('#ffc21f', day ? 1 : 1.7), ''); for (let i = k0; i < glow.count; i++) { glow.u[i * 2] = wu; glow.u[i * 2 + 1] = wv; }
    }
  }
  return [dm];
}
/** Boost pads, each in its own lane. groupAt(s) -> the group each one goes into. Returns their material. */
export function buildPads(track, groupAt) {
  const bm = boostMaterial(), lanes = [roadFrame(track), roadFrame(track.lane(1))];
  for (const b of track.boostPads) {
    const g = new Geo(), R = lanes[b.cut || 0]; for (let i = 0; i < 4; i++) { const s0 = b.s - 3 + i * 1.5, s1 = s0 + 1.5; g.quad(R.P(s0, b.lateral - 2, 0.05), R.P(s0, b.lateral + 2, 0.05), R.P(s1, b.lateral + 2, 0.05), R.P(s1, b.lateral - 2, 0.05), W, [0, i / 4, 1, (i + 1) / 4]); }
    const m = new THREE.Mesh(g.build(), bm); m.name = 'pad'; m.matrixAutoUpdate = false; groupAt(b.s).add(m);
  }
  return bm;
}
/** Chequered line and grid boxes; `decal` adds more to the same geometry. */
export function startDecals(track, R, decals) {
  const geo = new Geo(), decal = (s, len, uv, lat0, lat1, c = W) => geo.quad(R.P(s, lat0, 0.02), R.P(s, lat1, 0.02), R.P(s + len, lat1, 0.02), R.P(s + len, lat0, 0.02), c, uv);
  decal(-1.3, 2.6, decals.uv.checker, -9, 9);
  for (let i = 0; i < 8; i++) { const p = track.gridSlot(i), q = track.project(p.x, p.z); decal(q.s + 1.9, 1.2, decals.uv.grid, q.lateral - 1.5, q.lateral + 1.5); }
  return { geo, decal };
}
/** Start gantry: posts and beam into `g`, banner and lamps into `n`. light(q) is called for some of the lamps. */
export function buildGantry(R, signs, g, n, [wu, wv], light) {
  const s = 0.2, yaw = R.yaw(s) + Math.PI, MET = rgb('#3a3d52');
  for (const e of [-1, 1]) { const q = R.P(s, e * 11.4); g.box(q[0], q[1], q[2], yaw, 0.9, 9.6, 0.9, MET, ''); }
  const c = R.P(s, 0, 7); g.box(c[0], c[1], c[2], yaw, 23.4, 2.5, 0.5, MET, '');
  const b = signs.extra.banner.uv; for (const f of [1, -1]) { const y2 = f > 0 ? yaw : yaw + Math.PI, nx = Math.sin(y2) * 0.3, nz = Math.cos(y2) * 0.3, rx = Math.cos(y2) * 11.3, rz = -Math.sin(y2) * 11.3; n.quad([c[0] - rx + nx, c[1] + 0.12, c[2] - rz + nz], [c[0] + rx + nx, c[1] + 0.12, c[2] + rz + nz], [c[0] + rx + nx, c[1] + 2.36, c[2] + rz + nz], [c[0] - rx + nx, c[1] + 2.36, c[2] - rz + nz], [1.1, 1.1, 1.1], b); }
  for (let i = -5; i <= 5; i++) { const q = R.P(s, i * 2, 6.7), k = n.count; n.box(q[0], q[1], q[2], yaw, 0.5, 0.3, 0.5, rgb('#fff2cc', 1.5), 't'); for (let j = k; j < n.count; j++) { n.u[j * 2] = wu; n.u[j * 2 + 1] = wv; } if (i % 2 === 0) light?.(q); }
}

export function buildRoad(ctx) {
  const { track, R, terra: T, groups, bake, detail, signs, neon, reflect, halo, decals } = ctx, L = track.length, z = track.zones, own = [];
  const tiles = Math.round(L / ROAD_TILE), rv = (s) => s / L * tiles;
  const cityEnd = z.city.end + L;
  const add = (group, geo, mat, { shadow = false, order = 0, cast = false, glow = false } = {}) => { const m = new THREE.Mesh(geo.build(glow ? { extra: bake.attr } : {}), mat); m.receiveShadow = shadow; m.castShadow = cast; m.renderOrder = order; m.matrixAutoUpdate = false; group.add(m); return m; };

  // ---- asphalt
  const mats = {};
  for (const k of ['city', 'tunnel', 'day']) { const t = roadTexture(k); mats[k] = litMaterial({ map: t }); own.push(t, mats[k]); }
  const surf = (s) => { const hw = R.sample(s).hw, o = []; for (let i = 0; i <= 8; i++) { const f = i / 8 * 2 - 1; o.push([f * hw, 0, W, i / 8]); } return o; };
  const flat = (s) => { const hw = R.sample(s).hw; return [[-hw, 0, W, 0], [0, 0, W, 0.5], [hw, 0, W, 1]]; };
  ctx.later.push(() => { for (const ss of spans(z.city.start, cityEnd, 70)) { const g = new Geo(); loft(g, R, ss, surf, { v: rv }); add(groups.night, g, mats.city, { order: -10, glow: true }); } });
  for (const t of [z.tunnel1, z.tunnel2]) for (const ss of spans(t.start, t.end, 70)) { const g = new Geo(); loft(g, R, ss, flat, { v: rv }); add(groups.both, g, mats.tunnel, { order: -10 }); }
  for (const ss of spans(z.jungle.start, z.cliff.end, 70)) { const g = new Geo(); loft(g, R, ss, flat, { v: rv }); add(groups.day, g, mats.day, { order: -10, shadow: true }); }

  // ---- shoulders and pavements
  const ground = litMaterial({ map: detail }); own.push(ground);
  const SAND = rgb('#c9a777'), SAND2 = rgb('#b38f5f'), GRASS = rgb('#6f9a35'), GRASS2 = rgb('#54782c'), PAVE = rgb('#565a68'), PAVE2 = rgb('#3d4050'), KERB = rgb('#8a8c96');
  const lim = (s, side, lat) => { const c = R.sample(s).curv * side; return c > 0 ? Math.min(lat, 0.9 / c) : lat; }; // inner side of a bend: never past the centre
  const pave = (side) => (s) => { const at = R.at(s, side) + 0.5, o = [[at, 0.16, PAVE], [at + 0.35, 0.18, KERB], [lim(s, side, at + 6), 0.18, PAVE], [lim(s, side, 30), 0.12, PAVE2]]; return side > 0 ? o : o.map(([l, y, c]) => [-l, y, c]).reverse(); };
  ctx.later.push(() => { for (const side of [-1, 1]) for (const ss of spans(z.city.start + 0.5, cityEnd - 0.5, 90, 3)) { const g = new Geo(); loft(g, R, ss, pave(side)); add(groups.night, g, ground, { glow: true }); } });
  // the strip between the edge line and the barrier in the city
  const gutter = (side) => (s) => { const hw = R.sample(s).hw, at = R.at(s, side); const o = [[hw, 0, PAVE2], [at + 0.05, 0.02, PAVE2]]; return side > 0 ? o : o.map(([l, y, c]) => [-l, y, c]).reverse(); };
  ctx.later.push(() => { for (const side of [-1, 1]) for (const ss of spans(z.city.start, cityEnd, 140, 3)) { const g = new Geo(); loft(g, R, ss, gutter(side)); add(groups.night, g, ground, { glow: true }); } });
  for (const side of [-1, 1]) for (const t of [z.tunnel1, z.tunnel2]) for (const ss of spans(t.start - 1, t.end + 1, 140, 3)) { const g = new Geo(); loft(g, R, ss, gutter(side)); add(groups.both, g, ground); }

  const shoulder = (side, zone) => (s) => {
    const p = R.sample(s), hw = p.hw, j = zone === 'jungle', n = noise(p.x * 0.09, p.z * 0.09), n2 = fbm(p.x * 0.05, p.z * 0.05); let o;
    if (!j && side < 0) o = [[hw - 0.05, 0, SAND], [hw + 0.8, 0.02, SAND2], [hw + 1.66, -0.03, SAND2]];
    else {
      const sand = 1.6 + n * 3.4, at = hw + (j ? 7 : 3), g = mix3(GRASS2, GRASS, n2);
      o = [[hw - 0.05, 0, SAND], [hw + sand * 0.55, 0.03, SAND2], [hw + sand + 0.6, 0.05, mix3(SAND2, g, 0.75)], [at, 0.12 + n * 0.15, g], [at + 4, j ? 0.5 + n * 0.5 : 1.1 + n * 1.6, g], [Math.max(at + 5, 25), j ? 0.1 : 0.7, g]];
      o.forEach((q) => { q[0] = lim(s, side, q[0]); });
    }
    return side > 0 ? o : o.map(([l, y, c]) => [-l, y, c]).reverse();
  };
  for (const side of [-1, 1]) for (const zn of ['jungle', 'cliff']) for (const ss of spans(z[zn].start, z[zn].end, 70)) { const g = new Geo(); loft(g, R, ss, shoulder(side, zn)); add(groups.day, g, ground, { shadow: true }); }

  // ---- city barriers with a neon rail
  const WALL = rgb('#4a4c5c'), WALLD = rgb('#23232e');
  const wall = (side, h) => (s) => { const at = R.at(s, side); return side > 0 ? [[at, 0, WALLD], [at, h, WALL], [at + 0.5, h, WALL], [at + 0.5, 0, WALLD]] : [[-at - 0.5, 0, WALLD], [-at - 0.5, h, WALL], [-at, h, WALL], [-at, 0, WALLD]]; };
  ctx.later.push(() => { for (const side of [-1, 1]) for (const ss of spans(z.city.start, cityEnd, 90, 3)) { const g = new Geo(); loft(g, R, ss, wall(side, 0.85)); add(groups.night, g, ground, { glow: true }); } });
  const uvW = signs.extra.white.uv, wu = (uvW[0] + uvW[2]) / 2, wvv = (uvW[1] + uvW[3]) / 2;
  const railCol = { '-1': rgb('#1fdcff', 1.5), 1: rgb('#ff2a9a', 1.5) };
  for (const side of [-1, 1]) for (const ss of spans(z.city.start, cityEnd, 90, 3)) {
    const g = neon.at(ss[ss.length >> 1]), c = railCol[side];
    loft(g, R, ss, (s) => { const at = R.at(s, side); return side > 0 ? [[at - 0.03, 0.62, c, wu], [at - 0.03, 0.76, c, wu]] : [[-at + 0.03, 0.76, c, wu], [-at + 0.03, 0.62, c, wu]]; }, { v: () => wvv });
    for (let i = 0; i < ss.length - 1; i += 2) { const s = ss[i], p = R.P(s, side * (R.at(s, side) - 0.3), 0.7); bake.add(...p, rgb(side < 0 ? '#1fdcff' : '#ff2a9a'), 1.1, 6); }
  }

  // ---- tunnels: lined arch, lamps, portals, and the hill that covers them
  const tt = tunnelTexture(), arch = new THREE.MeshBasicMaterial({ map: tt, vertexColors: true, side: THREE.DoubleSide }); own.push(tt, arch);
  const lampC = rgb('#ffd9a0', 1.7), HILL = 9.2, LINING = [1.35, 1.35, 1.4];
  const ring = (s, grow = 0) => { const at = R.at(s, 1) + 0.12 + grow, o = []; for (let i = 0; i <= 22; i++) { const a = i / 22 * Math.PI; o.push([Math.cos(a) * at, Math.pow(Math.sin(a), 0.8) * (HILL + grow) - (i % 22 ? 0 : 0.1), W, i / 22]); } return o; };
  for (const t of [z.tunnel1, z.tunnel2]) {
    for (const ss of spans(t.start, t.end, 48, 3)) { const g = new Geo(); loft(g, R, ss, (s) => ring(s).map((q) => (q[2] = LINING, q)), { v: (s) => (s - t.start) / 12 }); add(groups.both, g, arch); }
    const g = ctx.neonBoth;
    for (let s = t.start + 3; s < t.end - 1; s += 6) for (const u of [0.335, 0.665]) {
      const a = u * Math.PI, at = R.at(s, 1), q = R.P(s, Math.cos(a) * (at - 0.12), Math.pow(Math.sin(a), 0.8) * HILL - 0.32), k = g.count;
      g.box(q[0], q[1], q[2], R.yaw(s), 0.42, 0.14, 1.9, lampC, 't'); for (let i = k; i < g.count; i++) { g.u[i * 2] = wu; g.u[i * 2 + 1] = wvv; }
      halo.both.push([q[0], q[1] - 0.1, q[2], 2.6, rgb('#ff9a3c', 0.34)]);
    }
    // portals
    const CON = rgb('#8d8a80'), COND = rgb('#5b5850'), pg = new Geo();
    for (const [s, dir] of [[t.start, -1], [t.end, 1]]) {
      const o = ring(s), yaw = R.yaw(s) + (dir < 0 ? Math.PI : 0), nx = Math.sin(yaw), nz = Math.cos(yaw), H = 13.5, WD = 15.5, F = 0.5;
      const pt = (lat, y, f) => { const q = R.P(s, lat, y); return [q[0] + nx * f, q[1], q[2] + nz * f]; };
      const outer = o.map(([lat, y]) => { const m = Math.max(Math.abs(lat) / WD, y / H, 0.001); return y < 0.3 ? [Math.sign(lat) * WD, 0] : [lat / m, y / m]; });
      for (let i = 0; i < o.length - 1; i++) {
        const a = pt(o[i][0], Math.max(0, o[i][1]), F), b = pt(o[i + 1][0], Math.max(0, o[i + 1][1]), F), c = pt(outer[i + 1][0], outer[i + 1][1], F), d = pt(outer[i][0], outer[i][1], F);
        if (dir < 0) pg.quad(a, d, c, b, COND, [0, 0, 1, 1], CON); else pg.quad(a, b, c, d, COND, [0, 0, 1, 1], CON);
        const a2 = pt(o[i][0], Math.max(0, o[i][1]), -0.3), b2 = pt(o[i + 1][0], Math.max(0, o[i + 1][1]), -0.3); // reveal
        if (dir < 0) pg.quad(a2, a, b, b2, CON); else pg.quad(a2, b2, b, a, CON);
      }
      const c = R.P(s, 0, 0); // coping and buttresses
      pg.box(c[0], c[1] + H, c[2], yaw, WD * 2 + 1.4, 0.8, 2.4, CON, '');
      for (const e of [-1, 1]) { const q = R.P(s, e * (WD - 0.6), -2); pg.box(q[0] + nx * 0.4, q[1], q[2] + nz * 0.4, yaw, 2.2, H + 2.6, 2.2, CON, ''); }
      const arc = ring(s, 0.35); // glowing hoop round the mouth
      const hoop = dir < 0 && t === z.tunnel1 || dir > 0 && t === z.tunnel2 ? rgb('#ff2a9a', 1.5) : rgb('#ffc36a', 0.9);
      for (let i = 0; i < arc.length - 1; i++) { const A = pt(arc[i][0], arc[i][1], F + 0.08), B = pt(arc[i + 1][0], arc[i + 1][1], F + 0.08), C2 = pt(arc[i + 1][0] * 1.03, arc[i + 1][1] * 1.03, F + 0.08), D = pt(arc[i][0] * 1.03, arc[i][1] * 1.03, F + 0.08), uv = [wu, wvv, wu, wvv]; if (dir < 0) g.quad(A, D, C2, B, hoop, uv); else g.quad(A, B, C2, D, hoop, uv); }
    }
    add(groups.both, pg, ground, { shadow: true });
    // earth cover
    const cover = new Geo(), lats = [-30, -23, -16.5, -11, -5, 0, 5, 11, 16.5, 23, 30];
    const ss = spans(t.start + 0.4, t.end - 0.4, 1e9, 4)[0], rows = ss.map((s) => lats.map((lat) => { const q = R.P(s, lat), y = R.sample(s).y; const h = T.height(q[0], q[2]); return [q[0], Math.abs(lat) > 20 ? h - 0.5 : Math.max(h, y + 12.4) + 0.5, q[2]]; }));
    for (let i = 0; i < rows.length - 1; i++) for (let k = 0; k < lats.length - 1; k++) { const [a, b, c, d] = [rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]]; const col = (p) => T.ridgeU(p[0], p[2]) > 0 ? ctx.plateauCol(p[0], p[1], p[2], 0.95) : rgb('#33463a'); cover.quad(a, b, c, d, col(a), [a[0] / 7, a[2] / 7, c[0] / 7, c[2] / 7], col(d)); }
    add(groups.both, cover, ctx.hillMat, { shadow: true });
  }

  // ---- ramps, boost pads
  own.push(...buildRamps(track, R, decals, [wu, wvv], (s) => { const day = R.sample(s).zone !== 'city'; return { day, group: day ? groups.day : groups.night, glow: day ? ctx.neonDay : neon.at(s) }; }));
  const dl = litMaterial(DECAL(decals.tex)); own.push(dl);
  own.push(buildPads(track, (s) => { const zn = R.sample(s).zone; return zn === 'city' ? groups.night : zn[0] === 't' ? groups.both : groups.day; }));
  for (const b of track.boostPads) if (R.sample(b.s).zone === 'city') bake.add(...R.P(b.s, b.lateral, 1), rgb('#20d8ff'), 2.2, 9);
  // ---- painted decals
  const { geo: dg, decal } = startDecals(track, R, decals);
  for (const f of [0.07, 0.3, 0.44, 0.6, 0.73, 0.9]) decal(track.zoneAt('city', f), 2.8, decals.uv.zebra, -8.6, 8.6, [0.8, 0.8, 0.85]);
  ctx.later.push(() => add(groups.night, dg, dl, { order: -9.5, glow: true }));

  // ---- start gantry
  { const g = new Geo(); buildGantry(R, signs, g, neon.at(0.2), [wu, wvv], (q) => bake.add(q[0], q[1], q[2], rgb('#ffe9c0'), 5, 15));
    ctx.later.push(() => add(groups.night, g, ground, { glow: true })); }

  // ---- arrow boards on the outside of tight bends
  const day = new Geo(), post = new Geo(); let last = -99;
  for (let s = 0; s < L; s += 2) {
    const p = R.sample(s); if (p.zone[0] === 't' || Math.abs(p.curv) < 1 / 62 || s - last < 9) continue; last = s;
    const side = p.curv > 0 ? -1 : 1; if (p.zone === 'cliff' && side < 0) continue; const night = p.zone === 'city', q = R.P(s, side * (R.at(s, side) + 0.35), night ? 0.9 : 0.5), yaw = p.yaw + Math.PI + side * 0.35, nx = Math.sin(yaw), nz = Math.cos(yaw), rx = Math.cos(yaw) * 0.95, rz = -Math.sin(yaw) * 0.95;
    const uv = signs.extra[night ? 'arrowNight' : 'arrowDay'].uv, u = p.curv > 0 ? uv : [uv[2], uv[1], uv[0], uv[3]], c = night ? [1.4, 1.4, 1.4] : [0.8, 0.8, 0.8], y0 = q[1] - R.ramp(s) + 0.5;
    (night ? neon.at(s) : ctx.neonDay).quad([q[0] - rx + nx * 0.2, y0, q[2] - rz + nz * 0.2], [q[0] + rx + nx * 0.2, y0, q[2] + rz + nz * 0.2], [q[0] + rx + nx * 0.2, y0 + 1.9, q[2] + rz + nz * 0.2], [q[0] - rx + nx * 0.2, y0 + 1.9, q[2] - rz + nz * 0.2], c, u);
    (night ? day : post).box(q[0], y0 - 1.2, q[2], yaw, 2, 3.1, 0.2, rgb('#30323c'), '');
    if (night) bake.add(q[0] + nx, y0 + 1, q[2] + nz, rgb('#ff3aa8'), 1.4, 8);
  }
  ctx.later.push(() => add(groups.night, day, ground, { glow: true }));

  // ---- cliff road dressing: stubs of a rail that did not help, warnings on the safe side
  const r = rng(404), WH = rgb('#e8e4d8'), RE = rgb('#c22a2a'), RUST = rgb('#7c5a44'); let k = 0;
  for (let s = z.cliff.start + 6; s < z.cliff.end - 4; s += 7, k++) {
    if (r() < 0.12) continue; const at = R.at(s, -1), q = R.P(s, -(at - 0.08), -0.3), y = q[1] - R.ramp(s), yaw = R.yaw(s), lean = r.range(-0.25, 0.25);
    post.tube([q[0], y, q[2]], [q[0] + lean, y + 0.95, q[2] + lean * 0.5], 0.1, 0.09, 6, WH); post.tube([q[0] + lean, y + 0.95, q[2] + lean * 0.5], [q[0] + lean * 1.2, y + 1.15, q[2] + lean * 0.6], 0.11, 0.1, 6, RE);
    if (r() < 0.22) { const e = R.P(s + 3.2, -(at - 0.02), 0.45 + r() * 0.3), b = R.P(s, -(at - 0.02), 0.6); b[1] -= R.ramp(s); e[1] -= R.ramp(s + 3.2); post.tube(b, e, 0.07, 0.07, 5, RUST); }
  }
  const board = (s, name, side, size, dia) => {
    const q = R.P(s, side * (R.at(s, side) + 1.8), 0), sp = signs.extra[name], yaw = R.yaw(s) + Math.PI + side * 0.3, nx = Math.sin(yaw), nz = Math.cos(yaw), cx = q[0] + nx * 0.12, cz = q[2] + nz * 0.12, cy = q[1] + 3.1, cs = Math.cos(yaw), sn = -Math.sin(yaw);
    const P = (a, b) => [cx + cs * a, cy + b, cz + sn * a], w = size, h = size / sp.aspect, c = [0.85, 0.85, 0.85], u = sp.uv;
    if (dia) ctx.neonDay.quad(P(0, -w), P(w, 0), P(0, w), P(-w, 0), c, u); else ctx.neonDay.quad(P(-w, -h), P(w, -h), P(w, h), P(-w, h), c, u);
    for (const o of dia ? [0] : [-w * 0.7, w * 0.7]) { const b = P(o, 0); post.box(b[0] - nx * 0.12, q[1] - 0.5, b[2] - nz * 0.12, yaw, 0.14, 4, 0.14, rgb('#8a8d90'), ''); }
  };
  board(z.cliff.start - 34, 'noBrakes', 1, 2.6, false); board(z.cliff.start - 6, 'warnCliff', 1, 1.25, true);
  board(track.zoneAt('cliff', 0.22), 'warnOops', 1, 1.25, true); board(track.zoneAt('cliff', 0.47), 'warnCliff', 1, 1.25, true); board(track.zoneAt('cliff', 0.82), 'warnOops', 1, 1.25, true); board(track.zoneAt('jungle', 0.4), 'warnOops', -1, 1.25, true);
  add(groups.day, post, ground, { shadow: true, cast: true });
  return { dispose() { own.forEach((o) => o.dispose()); } };
}
