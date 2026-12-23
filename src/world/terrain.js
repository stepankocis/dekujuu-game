// Ground everywhere: the plateau the road runs on, the ridge the tunnels pierce, the cliff and the valley.
import * as THREE from 'three';
import { VALLEY_Y, WATER_Y } from '../config.js';
import { Geo, rgb, mix3, lerp, clamp, smooth, mod, noise, fbm, roadFrame } from './util.js';
import { litMaterial, contourMaterial, cliffMaterial, waterMaterial } from './materials.js';

const RIDGE_A = [398, -229], RIDGE_B = [276, 222]; // tunnel mid points

export class Terrain {
  constructor(track) {
    this.track = track; const R = this.R = roadFrame(track), z = track.zones, L = track.length;
    this.t1 = z.tunnel1; this.t2 = z.tunnel2;
    this.near = track.pts.filter((_, i) => i % 2 === 0);
    const dx = RIDGE_B[0] - RIDGE_A[0], dz = RIDGE_B[1] - RIDGE_A[1], l = Math.hypot(dx, dz); this.rn = [-dz / l, dx / l]; if (this.rn[0] < 0) this.rn = [dz / l, -dx / l];
    // ---- rim: the line where plateau turns into valley. road part = `at` metres left of the centre line
    const rim = []; const add = (p, road, s, step) => rim.push({ x: p[0], z: p[2] ?? p[1], road, s, step });
    const s0 = z.cliff.start + 1, s1 = z.cliff.end - 0.5;
    const P = (s, lat) => { const q = R.P(s, lat); return [q[0], q[2]]; };
    const before = [[1700, -60], [1100, 10], [860, -22], [740, 14], [672, -6], P(s0 - 3, -40), P(s0 - 2, -26), P(s0 - 1, -14)];
    const after = [P(s1 + 1, -13), P(s1 + 1.5, -20), P(s1, -34), [352, 285], [338, 350], [372, 430], [330, 560], [350, 800], [300, 1500]];
    const walk = (pts) => { for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1], d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(d / (d > 200 ? 22 : 4))); for (let k = 0; k < n; k++) { const t = k / n, w = Math.min(1, d / 40) * 7; const x = lerp(a[0], b[0], t), y = lerp(a[1], b[1], t), e = Math.sin(t * Math.PI) * (noise(x * 0.06, y * 0.06) - 0.5) * 2 * w; add([x - (b[1] - a[1]) / d * e, y + (b[0] - a[0]) / d * e], false, 0); } } };
    walk(before); add(before[before.length - 1], false, 0);
    for (let s = s0; s <= s1; s += 2) { const p = P(s, -track.edge(s, -1).at); add(p, true, s); }
    add(after[0], false, 0); walk(after); add(after[after.length - 1], false, 0);
    this.rim = rim; this.poly = rim.map((p) => [p.x, p.z]).concat([[1800, 1600]]);
    for (let i = 0; i < rim.length; i++) { // outward (valley side) normals
      const a = rim[Math.max(0, i - 1)], b = rim[Math.min(rim.length - 1, i + 1)], q = Math.hypot(b.x - a.x, b.z - a.z) || 1; rim[i].nx = (b.z - a.z) / q; rim[i].nz = -(b.x - a.x) / q;
    }
    const m = rim[Math.floor(rim.length / 2)]; if (!this.inValley(m.x + m.nx * 6, m.z + m.nz * 6)) for (const r of rim) { r.nx *= -1; r.nz *= -1; }
    this.L = L;
  }
  inValley(x, z) { let c = false; const p = this.poly; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; }
  rimDist(x, z) { let b = 1e9; const r = this.rim; for (let i = 0; i < r.length - 1; i++) { const a = r[i], c = r[i + 1], dx = c.x - a.x, dz = c.z - a.z, t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)), d = (a.x + dx * t - x) ** 2 + (a.z + dz * t - z) ** 2; if (d < b) b = d; } return Math.sqrt(b); }
  /** Nearest road info. d = distance, open = distance to road outside the tunnels, idw = smooth regional height */
  scan(x, z, o = {}) {
    let bd = 1e12, bi = 0, od = 1e12, oi = 0, w = 0, h = 0; const P = this.near;
    for (let i = 0; i < P.length; i++) { const p = P[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; bi = i; } if (d < od && p.zone[0] !== 't') { od = d; oi = i; } const k = 1 / ((d + 30) * (d + 30)); w += k; h += k * p.y; }
    const p = P[bi]; o.p = p; o.d = Math.sqrt(bd); o.open = Math.sqrt(od); o.op = P[oi]; o.idw = h / w;
    o.along = (x - p.x) * p.tx + (z - p.z) * p.tz; o.s = mod(p.s + o.along, this.track.length); o.lat = (x - p.x) * -p.tz + (z - p.z) * p.tx; o.y = p.y + p.slope * o.along;
    return o;
  }
  ridgeU(x, z) { return (x - RIDGE_A[0]) * this.rn[0] + (z - RIDGE_A[1]) * this.rn[1]; }
  tunnelAt(s, pad) { for (const t of [this.t1, this.t2]) if (s > t.start + pad && s < t.end - pad) return t; return null; }
  /** Plateau height. */
  height(x, z, o = this.scan(x, z)) {
    const zone = o.op.zone, R0 = zone === 'jungle' ? 25 : zone === 'cliff' ? 21 : 27, u = this.ridgeU(x, z), e = o.open;
    let h = lerp(o.open <= o.d + 1 ? o.y : o.idw, o.idw, smooth(R0, R0 + 40, e)) - 0.8;
    const day = smooth(10, 70, u);
    h += day * (smooth(R0, R0 + 42, e) * (1 + 15 * fbm(x * 0.017, z * 0.017)) + smooth(110, 330, e) * 46 * fbm(x * 0.006 + 3, z * 0.006));
    h += (1 - day) * smooth(150, 400, e) * 6;
    h += 50 * Math.exp(-((u / 47) ** 2)) * (0.72 + 0.56 * noise(x * 0.021, z * 0.021)) * smooth(R0, R0 + 36, e);
    if (this.tunnelAt(o.s, 6) && o.d < 40) h = Math.max(h, o.y + 11.6 - Math.max(0, Math.abs(o.lat) - 11) * 0.85);
    return h;
  }
  /** Valley floor height; d = distance from the rim. */
  valley(x, z, d = this.rimDist(x, z)) {
    let h = VALLEY_Y - 0.25 + (fbm(x * 0.03, z * 0.03) - 0.5) * 1.5 * smooth(2, 16, d) + 2.2 * Math.exp(-d / 5);
    h += smooth(34, 70, d) * (fbm(x * 0.021 + 5, z * 0.021) - 0.42) * 9;
    const rd = 74 + 13 * Math.sin((x - z) * 0.016) + 7 * Math.sin((x + z) * 0.031), k = Math.abs(d - rd); const chan = 1 - smooth(9, 25, k);
    h = lerp(h, WATER_Y - 3.2, chan); if (chan <= 0) h = Math.max(h, WATER_Y + 0.5);
    return h + smooth(125, 340, d) * (16 + 62 * fbm(x * 0.0065, z * 0.0065));
  }
}

const GRASS = rgb('#6f9a35'), GRASS2 = rgb('#8fb243'), SHADE = rgb('#456b2a'), DIRT = rgb('#8a7048'), ROCK = rgb('#5d5f56'), VG = rgb('#8bb03a'), VG2 = rgb('#6c9430'), SANDC = rgb('#b9a878');

export function buildTerrain(track, detail, terra, groups, bake) {
  const { day, night, both } = groups, T = terra, own = [];
  const plateauMat = litMaterial({ map: detail }), hillMat = contourMaterial(detail), cliffMat = cliffMaterial(detail), cityMat = litMaterial({ map: detail });
  own.push(plateauMat, hillMat, cliffMat, cityMat);

  // Grid patch. keep(info) decides per vertex, a triangle survives if `test` of its three flags passes.
  function grid(x0, z0, x1, z1, cell, hf, colf, keep, chunk, mat, addTo) {
    const nx = Math.round((x1 - x0) / cell), nz = Math.round((z1 - z0) / cell), H = new Float32Array((nx + 3) * (nz + 3)), K = new Uint8Array(H.length), W = nx + 3, info = {};
    for (let j = -1; j <= nz + 1; j++) for (let i = -1; i <= nx + 1; i++) { const x = x0 + i * cell, z = z0 + j * cell, k = (j + 1) * W + i + 1; H[k] = hf(x, z, info); K[k] = keep(x, z, info, H[k]) ? 1 : 0; }
    const per = Math.max(1, Math.round(chunk / cell));
    for (let cj = 0; cj < nz; cj += per) for (let ci = 0; ci < nx; ci += per) {
      const g = new Geo(), map = new Map(), ei = Math.min(nx, ci + per), ej = Math.min(nz, cj + per); let ux = 0;
      const vert = (i, j) => { const k = (j + 1) * W + i + 1; let v = map.get(k); if (v !== undefined) return v; const x = x0 + i * cell, z = z0 + j * cell, y = H[k]; let nX = (H[k - 1] - H[k + 1]) / (2 * cell), nZ = (H[k - W] - H[k + W]) / (2 * cell); const l = Math.hypot(nX, 1, nZ); nX /= l; nZ /= l; v = g.v(x, y, z, nX, 1 / l, nZ, x / 7, z / 7, colf(x, y, z, 1 / l)); map.set(k, v); ux += T.ridgeU(x, z); return v; };
      for (let j = cj; j < ej; j++) for (let i = ci; i < ei; i++) {
        const a = (j + 1) * W + i + 1, b = a + 1, c = a + W, d = c + 1; const flip = (i + j) & 1; // alternate diagonals hide the grid
        const tris = flip ? [[a, c, b, i, j, i, j + 1, i + 1, j], [b, c, d, i + 1, j, i, j + 1, i + 1, j + 1]] : [[a, c, d, i, j, i, j + 1, i + 1, j + 1], [a, d, b, i, j, i + 1, j + 1, i + 1, j]];
        for (const t of tris) if (K[t[0]] && K[t[1]] && K[t[2]]) g.tri(vert(t[3], t[4]), vert(t[5], t[6]), vert(t[7], t[8]));
      }
      if (!g.i.length) continue;
      const m = new THREE.Mesh(g.build(bake && mat === cityMat ? { extra: bake.attr } : {}), mat); m.receiveShadow = mat !== cityMat; m.matrixAutoUpdate = false; addTo(ux / g.count).add(m);
    }
  }
  const inCorridor = (o) => o.d < 15 && T.tunnelAt(o.s, -1);
  const hP = (x, z, o) => T.height(x, z, T.scan(x, z, o));
  const plateauCol = (x, y, z, ny) => { const n = fbm(x * 0.05, z * 0.05), n2 = noise(x * 0.18, z * 0.18); let c = mix3(GRASS, GRASS2, clamp((n - 0.35) * 2)); c = mix3(c, SHADE, clamp((n2 - 0.4) * 0.9)); c = mix3(c, DIRT, clamp((noise(x * 0.09 + 40, z * 0.09) - 0.72) * 3)); return mix3(c, ROCK, clamp((0.78 - ny) * 3.4)); };
  const keepPlateau = (x, z, o) => !T.inValley(x, z) && !inCorridor(o);
  // fine patch: ridge + jungle + cliff-top. Chunks near the ridge are seen from both sides of the tunnels.
  grid(330, -400, 780, 420, 6, hP, plateauCol, (x, z, o) => keepPlateau(x, z, o), 114, hillMat, (u) => (u < 70 ? both : day));
  // night side
  const cityCol = (x, y, z, ny) => { const n = fbm(x * 0.05, z * 0.05); return mix3(rgb('#23242e'), rgb('#33463a'), clamp((T.ridgeU(x, z) + 75) / 25)).map((v) => v * (0.7 + n * 0.6)); };
  grid(-280, -400, 332, 420, 9, hP, cityCol, (x, z, o) => keepPlateau(x, z, o), 153, cityMat, (u) => (u > -110 ? both : night));
  // coarse country around it, slightly lower so it never pokes through the fine patches
  const inFine = (x, z) => x > 345 && x < 765 && z > -385 && z < 405;
  grid(300, -1000, 1660, 1000, 40, (x, z, o) => hP(x, z, o) - 2.5, plateauCol, (x, z) => !T.inValley(x, z) && !inFine(x, z), 500, hillMat, () => day);

  // valley floor
  const hV = (x, z, o) => { o.d = T.rimDist(x, z); o.in = T.inValley(x, z); return T.valley(x, z, o.in ? o.d : 0); };
  const valleyCol = (x, y, z, ny) => { const n = fbm(x * 0.04 + 9, z * 0.04); let c = mix3(VG2, VG, clamp((n - 0.3) * 2.2)); c = mix3(c, SANDC, clamp(1 - Math.abs(y - WATER_Y - 0.25) * 1.6) * 0.8); if (y < WATER_Y - 0.6) c = rgb('#3a5b4e'); return mix3(c, ROCK, clamp((0.72 - ny) * 3)); };
  const near = (x, z, o) => o.in || o.d < 14;
  grid(318, -40, 840, 520, 7, hV, valleyCol, near, 140, hillMat, () => day);
  const inV = (x, z) => x > 330 && x < 805 && z > -20 && z < 485;
  grid(280, -120, 1720, 1480, 40, (x, z, o) => hV(x, z, o) - 1.6, valleyCol, (x, z, o) => near(x, z, o) && !inV(x, z), 480, hillMat, () => day);
  const wm = waterMaterial(), w = new THREE.Mesh(new THREE.PlaneGeometry(1500, 1500).rotateX(-Math.PI / 2), wm); w.position.set(1040, WATER_Y, 720); w.updateMatrix(); w.matrixAutoUpdate = false; own.push(wm); day.add(w);

  // cliff wall
  const rim = T.rim, rows = 15, R = T.R; let run = 0;
  const drops = [0, 0.012, 0.05, 0.1, 0.17, 0.25, 0.33, 0.42, 0.51, 0.6, 0.69, 0.78, 0.87, 0.95, 1];
  const wallPt = [], tops = [];
  for (let i = 0; i < rim.length; i++) {
    const p = rim[i]; if (i) run += Math.hypot(p.x - rim[i - 1].x, p.z - rim[i - 1].z);
    const top = p.road ? R.P(p.s, -track.edge(p.s, -1).at)[1] - 0.02 : T.height(p.x, p.z) + 0.15, col = []; tops.push(top);
    for (let k = 0; k < rows; k++) {
      const y = lerp(top, VALLEY_Y - 4, drops[k]), below = top - y, up = y - VALLEY_Y;
      const strata = (noise(run * 0.05, y * 0.5) - 0.2) * 1.3 * smooth(0, 1.5, below), big = noise(run * 0.045 + 20, y * 0.05) * 3.4 * smooth(1, 14, below), foot = 7 * (1 - smooth(-4, 9, up));
      const o = 0.05 + strata + big + foot + below * 0.035; col.push([p.x + p.nx * o, y, p.z + p.nz * o]);
    }
    wallPt.push(col);
  }
  const wc = [rgb('#4b5148'), rgb('#3a4640'), rgb('#59614f')];
  for (let c0 = 0; c0 < rim.length - 1; c0 += 36) {
    const g = new Geo(), c1 = Math.min(rim.length - 1, c0 + 36); let far = true, al = 0;
    for (let i = c0; i <= c1; i++) { if (i > c0) al += Math.hypot(rim[i].x - rim[i - 1].x, rim[i].z - rim[i - 1].z); for (let k = 0; k < rows; k++) { const q = wallPt[i][k], n = noise(i * 0.35, k * 0.6); let c = mix3(wc[1], wc[n > 0.6 ? 2 : 0], n); if (k <= 1) c = mix3(rgb('#8a7a58'), c, k * 0.6); g.v(q[0], q[1], q[2], rim[i].nx, 0, rim[i].nz, al / 7, q[1] / 7, c); } }
    // orientation: outside = valley
    for (let i = 0; i < c1 - c0; i++) for (let k = 0; k < rows - 1; k++) { const a = i * rows + k, b = a + rows; g.i.push(a, a + 1, b, b, a + 1, b + 1); }
    const a = wallPt[c0][3], b = wallPt[c0 + 1][3], e = wallPt[c0][4], r = rim[c0], ux = e[0] - a[0], uy = e[1] - a[1], uz = e[2] - a[2], vx = b[0] - a[0], vy = b[1] - a[1], vz = b[2] - a[2];
    if ((uy * vz - uz * vy) * r.nx + (ux * vy - uy * vx) * r.nz < 0) for (let i = 0; i < g.i.length; i += 3) { const t = g.i[i + 1]; g.i[i + 1] = g.i[i + 2]; g.i[i + 2] = t; }
    const m = new THREE.Mesh(g.build({ normals: true }), cliffMat); m.receiveShadow = true; m.castShadow = false; m.matrixAutoUpdate = false; day.add(m);
    // grassy cap joining the wall to the plateau grid (not along the road, the shoulder does that)
    const cap = new Geo();
    for (let i = c0; i < c1; i++) if (!rim[i].road || !rim[i + 1].road) { const p = rim[i], q = rim[i + 1], back = 12; const v = []; for (const [f, y] of [[0, 0], [0.45, 0.1], [1, -0.5]]) for (const w of [p, q]) { const x = w.x - w.nx * back * f, z = w.z - w.nz * back * f, o = T.scan(x, z), Y = f ? T.height(x, z, o) + y : tops[w === p ? i : i + 1]; if (T.tunnelAt(o.s, -6) && o.d < 26) { v.length = 0; break; } v.push(cap.v(x, Y, z, 0, 1, 0, x / 7, z / 7, plateauCol(x, Y, z, 1))); } if (v.length === 6) for (const [a, b, c, d] of [[0, 1, 2, 3], [2, 3, 4, 5]]) { cap.i.push(v[a], v[b], v[c], v[b], v[d], v[c]); } }
    if (cap.i.length) { // face up
      for (let i = 0; i < cap.i.length; i += 3) { const [A, B, D] = [cap.i[i], cap.i[i + 1], cap.i[i + 2]].map((k) => [cap.p[k * 3], cap.p[k * 3 + 2]]); if ((B[1] - A[1]) * (D[0] - A[0]) - (B[0] - A[0]) * (D[1] - A[1]) < 0) { const t = cap.i[i + 1]; cap.i[i + 1] = cap.i[i + 2]; cap.i[i + 2] = t; } }
      const cm = new THREE.Mesh(cap.build(), hillMat); cm.receiveShadow = true; cm.matrixAutoUpdate = false; day.add(cm);
    }
  }
  return { plateauMat, hillMat, cliffMat, cityMat, plateauCol, dispose() { own.forEach((m) => m.dispose()); } };
}
