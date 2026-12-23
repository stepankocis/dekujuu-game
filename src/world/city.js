// The neon city: buildings, shops, signs, lamps, and their light on the wet road.
import * as THREE from 'three';
import { Geo, rgb, mod, rng } from './util.js';
import { litMaterial, facadeMaterial, reflectionMaterial, haloMaterial } from './materials.js';
import { shopAtlas, facadeArray } from './textures.js';
import { spans } from './road.js';

const TINT = ['#8d8aa8', '#a88a86', '#8296a8', '#9a8fb4', '#a89a88'].map((h) => rgb(h, 2.2));

export function buildCity(ctx) {
  const { track, R, terra: T, groups, bake, signs, neon, halo, detail } = ctx, z = track.zones, L = track.length, r = rng(2024), own = [];
  const start = z.city.start, end = z.city.end + L, fac = new Map(), shops = new Map();
  const cell = (m, x, zz) => { const k = Math.floor(x / 130) + ',' + Math.floor(zz / 130); let g = m.get(k); if (!g) { m.set(k, g = new Geo()); g.xs = 4; } return g; };
  const refl = new Geo(); refl.xs = 4;
  /** Smeared mirror image of a light. y = height above the road */
  const mirror = (x, zz, y0, h, y, w, col, uv = null) => {
    const top = y0 - Math.max(0, y - h * 0.5) * 0.55, bot = y0 - (y + h) * 1.35 - 1.5, u = uv || [0, 0, 0, 0], k = refl.count;
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { refl.v(x, b ? bot : top, zz, a, b, 0, a ? u[2] : u[0], b ? u[3] : u[1], col); refl.x.push(y0, uv ? 1 : 0, (a - 0.5) * w, 0); }
    refl.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  // axis-aligned-to-yaw box with window uvs in metres / 24
  function tower(x, y, zz, yaw, w, h, d, layer, lit, tint, groundY) {
    const g = cell(fac, x, zz), s = Math.sin(yaw), c = Math.cos(yaw), hw = w / 2, hd = d / 2, seed = Math.floor(r() * 90) + 0.37;
    const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, zz - lx * s + lz * c], off = Math.floor(r() * 8) / 8;
    const face = (a, b, len, nn) => { const n = Math.max(1, Math.round(len / 3)) / 8, m = Math.max(1, Math.round(h / 3.2)) / 8; const e = [a[0], y + h, a[2]], f = [b[0], y + h, b[2]]; g.quad(a, b, f, e, tint, [off, 0, off + n, m]); for (let i = 0; i < 4; i++) g.x.push(layer, seed + nn, lit, groundY); };
    face(P(-hw, 0, hd), P(hw, 0, hd), w, 0); face(P(hw, 0, hd), P(hw, 0, -hd), d, 1); face(P(hw, 0, -hd), P(-hw, 0, -hd), w, 2); face(P(-hw, 0, -hd), P(-hw, 0, hd), d, 3);
    const roof = (yy, wx, wz, hh) => { const Q = (lx, ly, lz) => [x + lx * c + lz * s, yy + ly, zz - lx * s + lz * c], a = wx / 2, b = wz / 2, col = rgb('#3a3d4e'); const q = (...p) => { g.quad(...p, col); for (let i = 0; i < 4; i++) g.x.push(-1, 0, 0, groundY); };
      q(Q(-a, hh, b), Q(a, hh, b), Q(a, hh, -b), Q(-a, hh, -b)); if (hh > 0) { q(Q(-a, 0, b), Q(a, 0, b), Q(a, hh, b), Q(-a, hh, b)); q(Q(a, 0, b), Q(a, 0, -b), Q(a, hh, -b), Q(a, hh, b)); q(Q(a, 0, -b), Q(-a, 0, -b), Q(-a, hh, -b), Q(a, hh, -b)); q(Q(-a, 0, -b), Q(-a, 0, b), Q(-a, hh, b), Q(-a, hh, -b)); } };
    roof(y + h, w, d, 0); if (r() < 0.7) roof(y + h, w * 0.45, d * 0.4, 2.4);
    return P;
  }
  const sa = shopAtlas(), white = signs.extra.white.uv, wh = [(white[0] + white[2]) / 2, (white[1] + white[3]) / 2, (white[0] + white[2]) / 2, (white[1] + white[3]) / 2];
  let wi = Math.floor(r() * 20), ti = 0;
  const clear = (P, w, d) => { for (const lx of [-w / 2, -w / 6, w / 6, w / 2]) for (const lz of [-d / 2, 0, d / 2]) { const q = P(lx, 0, lz), o = T.scan(q[0], q[2]); if (o.d < o.p.hw + 4.6) return false; } return true; };

  for (const side of [-1, 1]) {
    let s = start + 14;
    while (s < end - 12) {
      const w = r.range(11, 19), p0 = R.sample(s + w / 2), at = R.at(s, side), F = at + 5.6, ds = w / Math.max(0.45, 1 - p0.curv * side * F);
      s += ds + (r() < 0.16 ? r.range(3, 6) : 0.4); let d = r.range(10, 16), P = null;
      const yaw = Math.atan2(-side * p0.rx, -side * p0.rz), nx = Math.sin(yaw), nz = Math.cos(yaw);
      for (let t = 0; t < 2; t++, d = 7) { const cx = p0.x + p0.rx * side * (F + d / 2), cz = p0.z + p0.rz * side * (F + d / 2); const Q = (lx, ly, lz) => [cx + lx * Math.cos(yaw) + lz * nx, p0.y + ly, cz - lx * Math.sin(yaw) + lz * nz]; if (clear(Q, w, d)) { P = Q; break; } }
      if (!P) continue;
      const h = r.range(11, 34) * (r() < 0.2 ? 1.35 : 1), layer = Math.floor(r() * 4), c = P(0, 0, 0), gy = p0.y, dist = d / 2;
      tower(c[0], gy, c[2], yaw, w, h, d, layer, r.range(0.12, 0.3), r.pick(TINT), gy);
      // shop front
      const sp = r.pick(sa.sprites), g = cell(shops, c[0], c[2]), hw = w / 2 - 0.3, sc = rgb(sp.col), su = [...sp.uv]; const crop = Math.min(1, w / 18); su[2] = su[0] + (su[2] - su[0]) * crop;
      g.quad(P(-hw, 0.1, dist + 0.08), P(hw, 0.1, dist + 0.08), P(hw, 4.3, dist + 0.08), P(-hw, 4.3, dist + 0.08), [0.92, 0.92, 0.92], su);
      const lp = P(0, 2.4, dist + 2.4); bake.add(...lp, sc, 3.2, 15); const mp = P(0, 0, dist + 0.2); mirror(mp[0], mp[2], gy, 4, 2.2, w * 0.95, sc.map((v) => v * 0.5));
      // main sign
      const n = neon.at(p0.s), sg = signs.wide[wi++ % signs.wide.length], sw = Math.min(w * 0.42, 4.6), sh = sw / sg.aspect * 2, y0 = 4.7;
      n.quad(P(-sw, y0, dist + 0.4), P(sw, y0, dist + 0.4), P(sw, y0 + sh, dist + 0.4), P(-sw, y0 + sh, dist + 0.4), [1.35, 1.35, 1.35], sg.uv);
      const col = rgb(sg.col); bake.add(...P(0, y0 + 1, dist + 2.5), col, 3.4, 17); mirror(...[mp[0], mp[2]], gy, sh, y0 + sh / 2, sw * 2, col, sg.uv);
      // blade sign sticking out over the pavement, read by drivers
      if (r() < 0.62 && h > 13) {
        const b = signs.tall[ti++ % signs.tall.length], bh = Math.min(8.5, h - 6.5), bw = Math.min(1.7, bh * b.aspect * 1.35), ex = (r() < 0.5 ? -1 : 1) * (w / 2 - 1), by = 6.6, z0 = dist + 0.5, k = [1.4, 1.4, 1.4];
        n.quad(P(ex + 0.12, by, z0 + bw), P(ex + 0.12, by, z0), P(ex + 0.12, by + bh, z0), P(ex + 0.12, by + bh, z0 + bw), k, b.uv); n.quad(P(ex - 0.12, by, z0), P(ex - 0.12, by, z0 + bw), P(ex - 0.12, by + bh, z0 + bw), P(ex - 0.12, by + bh, z0), k, b.uv);
        const q = P(ex, 0, z0 + bw / 2), bc = rgb(b.col); bake.add(q[0], gy + 7, q[2], bc, 4, 18); mirror(q[0], q[2], gy, bh, by + bh / 2, 2.4, bc.map((v) => v * 1.3));
      }
      // tube outline on some roofs, billboard on others
      if (r() < 0.3) { const e = rgb(r.pick(['#27e6ee', '#ff2fa0', '#b45cff', '#ffae1c']), 1.5); for (const x of [-w / 2 - 0.05, w / 2 + 0.05]) n.quad(P(x - 0.12, 5, dist + 0.12), P(x + 0.12, 5, dist + 0.12), P(x + 0.12, h, dist + 0.12), P(x - 0.12, h, dist + 0.12), e, wh); n.quad(P(-w / 2, h - 0.25, dist + 0.12), P(w / 2, h - 0.25, dist + 0.12), P(w / 2, h, dist + 0.12), P(-w / 2, h, dist + 0.12), e, wh); }
      else if (r() < 0.4 && h < 24) { const b = signs.wide[(wi + 7) % signs.wide.length], q = w * 0.42, bh = q * 2 / b.aspect; n.quad(P(-q, h + 1.2, dist - 1), P(q, h + 1.2, dist - 1), P(q, h + 1.2 + bh, dist - 1), P(-q, h + 1.2 + bh, dist - 1), [1.25, 1.25, 1.25], b.uv); }
    }
  }
  // blocks behind, up to the skyline
  for (let x = -270; x < 300; x += 31) for (let zz = -390; zz < 410; zz += 31) {
    const X = x + r.range(-6, 6), Z = zz + r.range(-6, 6), u = T.ridgeU(X, Z); if (u > -62) continue; const o = T.scan(X, Z); if (o.d < 43) continue;
    const far = Math.min(1, (o.d - 40) / 90), h = r.range(18, 40) + far * r.range(4, 62), w = r.range(15, 24), d = r.range(15, 24), y = T.height(X, Z, o) - 3; if (r() < 0.12) continue;
    tower(X, y, Z, Math.floor(r() * 4) * Math.PI / 2 + r.range(-0.1, 0.1), w, h, d, Math.floor(r() * 4), r.range(0.16, 0.34), r.pick(TINT), y);
    if (r() < 0.3) halo.night.push([X, y + h + 3.4, Z, 1.6, rgb('#ff3030', 0.9)]);
  }
  // street lamps
  const poles = new Geo(), METAL = rgb('#50546a'); let k = 0;
  for (let s = start + 12; s < end - 8; s += 27, k++) {
    const side = k % 2 ? 1 : -1, at = R.at(s, side) + 1.1, b = R.P(s, side * at), t = R.P(s, side * at, 7.4), e = R.P(s, side * (at - 3.4), 7.9), warm = rgb('#ffc98a'); b[1] -= R.ramp(s);
    poles.tube(b, t, 0.13, 0.09, 6, METAL); poles.tube(t, e, 0.08, 0.06, 5, METAL);
    const n = neon.at(s), q = n.count; n.box(e[0], e[1] - 0.16, e[2], R.yaw(s), 0.9, 0.14, 0.4, rgb('#ffdca8', 1.9), 't'); for (let i = q; i < n.count; i++) { n.u[i * 2] = wh[0]; n.u[i * 2 + 1] = wh[1]; }
    halo.night.push([e[0], e[1] - 0.2, e[2], 2.8, rgb('#ffb868', 0.55)]); bake.add(e[0], e[1] - 0.5, e[2], warm, 13, 19); mirror(e[0], e[2], R.sample(s).y, 1.2, 7.8, 1.3, warm.map((v) => v * 1.5));
  }
  // payback sign over the tunnel mouth
  { const s = z.tunnel1.start, yaw = R.yaw(s) + Math.PI, c = R.P(s, 0, 9.9), nx = Math.sin(yaw), nz = Math.cos(yaw), w = 7.4, h = w * 2 / signs.extra.payback.aspect, rx = Math.cos(yaw) * w, rz = -Math.sin(yaw) * w, x = c[0] + nx * 0.75, zz = c[2] + nz * 0.75;
    ctx.neonBoth.quad([x - rx, c[1], zz - rz], [x + rx, c[1], zz + rz], [x + rx, c[1] + h, zz + rz], [x - rx, c[1] + h, zz - rz], [1.5, 1.5, 1.5], signs.extra.payback.uv); bake.add(x + nx * 3, c[1], zz + nz * 3, rgb('#ff2fa0'), 6, 24); }

  const fa = facadeArray(), fm = facadeMaterial(fa), sm = new THREE.MeshBasicMaterial({ map: sa.tex, vertexColors: true }), rm = reflectionMaterial(signs.tex), pm = litMaterial({ map: detail }); own.push(fa, fm, sa.tex, sm, rm, pm);
  const put = (g, m, o = {}) => { const x = new THREE.Mesh(g.build(o), m); x.matrixAutoUpdate = false; groups.night.add(x); return x; };
  for (const g of fac.values()) put(g, fm, { extra: bake.attr });
  for (const g of shops.values()) { g.xs = 0; put(g, sm); }
  put(poles, pm, { extra: bake.attr });
  const m = put(refl, rm); m.renderOrder = -9; m.frustumCulled = false;
  return { dispose() { own.forEach((o) => o.dispose()); } };
}

/** Lamp glows, one mesh per group. list items: [x, y, z, radius, colour] */
export function buildHalos(list) {
  const g = new Geo(); g.xs = 4;
  for (const [x, y, z, rad, c] of list) { const k = g.count; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { g.v(x, y, z, a, b, 0, 0, 0, c); g.x.push(rad, 0, 0, 0); } g.i.push(k, k + 1, k + 2, k, k + 2, k + 3); }
  const m = new THREE.Mesh(g.build(), haloMaterial()); m.matrixAutoUpdate = false; m.frustumCulled = false; m.renderOrder = 5; return m;
}
