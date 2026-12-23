// Jungle and valley dressing: instanced trees, palms, big-leaf plants, ferns, boulders and rock spires.
import * as THREE from 'three';
import { VALLEY_Y, WATER_Y } from '../config.js';
import { Geo, rgb, mix3, rng, mod, noise } from './util.js';
import { foliageMaterial, litMaterial } from './materials.js';
import { foliageAtlas } from './textures.js';

const BARK = [0.77, 0.02, 0.98, 0.48], SPRAY = [0.5, 0.5, 1, 1], FERN = [0.01, 0, 0.24, 1], PALM = [0.26, 0, 0.49, 1], LEAF = [0.5, 0.01, 0.75, 0.49];

function trunk(g, pts, r0, r1, seg, col) {
  for (let i = 0; i < pts.length - 1; i++) { const t0 = i / (pts.length - 1), t1 = (i + 1) / (pts.length - 1), k = g.count; g.tube(pts[i], pts[i + 1], r0 + (r1 - r0) * t0, r0 + (r1 - r0) * t1, seg, col); for (let j = k; j < g.count; j++) { g.u[j * 2] = BARK[0] + (BARK[2] - BARK[0]) * g.u[j * 2]; g.u[j * 2 + 1] = BARK[1] + (BARK[3] - BARK[1]) * g.u[j * 2 + 1]; } }
}
/** Bent strip leaf. prof(t) = half width factor. Normals lean up so leaves catch the sky. */
function frond(g, o, yaw, len, wid, up, droop, uv, seg, prof, c0, c1) {
  const s = Math.sin(yaw), c = Math.cos(yaw), k = g.count; let x = 0, y = 0;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, a = up - droop * t; if (i) { x += Math.cos(a) * len / seg; y += Math.sin(a) * len / seg; }
    const w = wid * prof(t), col = mix3(c0, c1, t), nx = -Math.sin(a) * s * 0.5, nz = -Math.sin(a) * c * 0.5, um = (uv[0] + uv[2]) / 2, uh = (uv[2] - uv[0]) / 2, v = uv[1] + (uv[3] - uv[1]) * t;
    g.v(o[0] + s * x + c * w, o[1] + y + w * 0.28, o[2] + c * x - s * w, nx, 0.9, nz, um + uh * (prof === ONE ? 1 : prof(t)), v, col); g.v(o[0] + s * x, o[1] + y, o[2] + c * x, nx, 1, nz, um, v, col); g.v(o[0] + s * x - c * w, o[1] + y + w * 0.28, o[2] + c * x + s * w, nx, 0.9, nz, um - uh * (prof === ONE ? 1 : prof(t)), v, col);
  }
  for (let i = 0; i < seg; i++) { const a = k + i * 3; g.i.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); }
}
const ONE = () => 1, LEAFP = (t) => Math.max(0.03, Math.sin(Math.PI * Math.min(1, t * 0.93 + 0.05)) ** 0.75);

function models() {
  const r = rng(12), D = rgb('#7f9a5a'), M = rgb('#d6ecb4'), H = rgb('#ffffff'), B = rgb('#d8c4ac'), out = {};
  const big = (h, seed) => { const q = rng(seed), g = new Geo(), lean = q.range(-1, 1), pts = [[0, -1.2, 0], [lean * 0.15, h * 0.3, 0.1], [lean * 0.5, h * 0.66, 0.3], [lean, h, 0.2]]; trunk(g, pts, 0.52, 0.22, 7, B);
    for (let i = 0; i < 4; i++) { const a = i * 1.6 + q(), l = q.range(2, 3.4); trunk(g, [[lean * 0.6, h * (0.72 + i * 0.06), 0.25], [lean * 0.6 + Math.sin(a) * l, h * (0.82 + i * 0.06), Math.cos(a) * l]], 0.15, 0.05, 4, B); }
    for (let i = 0; i < 13; i++) { const a = i * 2.4 + q() * 0.6, l = q.range(3.4, 5.4), y = h * q.range(0.78, 1.04), o = [lean * 0.8 + Math.sin(a) * q.range(0.2, 2), y, Math.cos(a) * q.range(0.2, 2)]; frond(g, o, a, l, l * 0.46, q.range(0.15, 0.8), q.range(0.5, 1.2), SPRAY, 2, ONE, D, H); } return g; };
  out.tree = big(13, 3); out.tree2 = big(17, 9);
  const palm = (h, uv, n, len, wid, droop, seed) => { const q = rng(seed), g = new Geo(), b = q.range(0.6, 1.6); trunk(g, [[0, -1, 0], [b * 0.2, h * 0.35, 0], [b * 0.6, h * 0.7, 0], [b, h, 0]], 0.26, 0.17, 6, B); for (let i = 0; i < n; i++) { const a = i / n * 6.283 + q() * 0.3; frond(g, [b, h - 0.05, 0], a, len * q.range(0.88, 1.1), wid, q.range(0.55, 1), droop * q.range(0.85, 1.15), uv, 5, ONE, D, H); } return g; };
  out.fern = palm(6.2, FERN, 12, 4.6, 0.95, 1.75, 5); out.palm = palm(9.5, PALM, 11, 4.6, 1.15, 2, 6);
  { const g = new Geo(); for (let i = 0; i < 9; i++) { const a = i * 2.4 + r() * 0.4, k = i / 9; frond(g, [Math.sin(a) * 0.12, -0.15, Math.cos(a) * 0.12], a, 3 - k * 1.1, 0.52, 1.42 - k * 0.55, 1.05 + k * 0.5, LEAF, 5, LEAFP, D, H); } out.leaf = g; }
  { const g = new Geo(); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283 + r() * 0.3; frond(g, [0, -0.1, 0], a, 1.7, 0.42, r.range(0.7, 1.15), 1.5, FERN, 3, ONE, D, M); } out.bush = g; }
  return out;
}
function boulder(seed, flatTop) {
  const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position, c = new Float32Array(p.count * 3), A = rgb('#8d8774'), B = rgb('#5c5a4e');
  for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const k = 0.78 + 0.46 * noise(x * 1.6 + seed, z * 1.6 + y * 1.3 + seed); x *= k; z *= k; y = y * k; y = Math.min(y, flatTop); y = Math.round(y * 5) / 5 * 0.5 + y * 0.5; p.setXYZ(i, x, y, z); }
  g.computeVertexNormals(); const n = g.attributes.normal; for (let i = 0; i < p.count; i++) { const m = mix3(B, A, Math.max(0, n.getY(i)) * 0.8 + 0.2); c.set(m, i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
}

export function buildJungle(ctx) {
  const { track, R, terra: T, groups, detail } = ctx, z = track.zones, r = rng(777), own = [], all = [];
  const atlas = foliageAtlas(), fm = foliageMaterial(atlas); own.push(atlas, fm);
  const M = models(), geo = {}; for (const k in M) { geo[k] = M[k].build(); own.push(geo[k]); }
  const spots = {}; const add = (k, x, y, zz, s, rot, group, tint) => { const key = k + '|' + group + '|' + Math.floor(x / 85) + ',' + Math.floor(zz / 85); (spots[key] ||= []).push([x, y, zz, s, rot, tint]); };
  const tints = ['#ffffff', '#e8f0c8', '#cfe6b0', '#fff2c4', '#b9d8a0'].map((h) => new THREE.Color(h));
  const put = (k, x, zz, lo, hi, min, sink = 0) => { const o = T.scan(x, zz); if (T.inValley(x, zz) || T.tunnelAt(o.s, -2) && o.d < 17) return false; if (o.d < (min ?? 0)) return false; add(k, x, T.height(x, zz, o) + (o.d < 26 ? 0.75 : 0) - sink, zz, r.range(lo, hi), r() * 6.283, T.ridgeU(x, zz) < 60 ? 'both' : 'day', r.pick(tints)); return true; };

  // hedge of big leaves and ferns right behind the soft edge, trunks further back
  for (let s = z.jungle.start + 6; s < z.cliff.end - 8; s += 2.6) for (const side of [-1, 1]) {
    const p = R.sample(s), cliff = p.zone === 'cliff'; if (cliff && side < 0) continue;
    const at = R.at(s, side), lat = (a, b) => { const l = side * (at + r.range(a, b)); return [p.x + p.rx * l, p.z + p.rz * l]; };
    const q = lat(0.9, 3.2), k = r(), d = at + 0.5;
    put(k < 0.55 ? 'leaf' : 'bush', q[0], q[1], k < 0.55 ? 0.75 : 0.9, k < 0.55 ? 1.35 : 1.6, d);
    if (r() < 0.7) { const e = lat(3.5, 8); put(r() < 0.6 ? 'leaf' : 'bush', e[0], e[1], 1, 1.9, d + 2); }
    if (r() < 0.34) { const e = lat(2.6, 8); put(r() < 0.62 ? 'fern' : 'palm', e[0], e[1], 0.8, 1.3, d + 1.6); }
    if (r() < 0.72) { const e = lat(3, 13); put(r() < 0.5 ? 'tree' : 'tree2', e[0], e[1], 0.85, 1.3, d + 2); }
    if (r() < 0.75) { const e = lat(14, 44); put(r() < 0.5 ? 'tree' : 'tree2', e[0], e[1], 0.85, 1.35, d + 6); }
    if (r() < 0.3) { const e = lat(40, 95); put('tree', e[0], e[1], 1, 1.6, 40, 1); }
  }
  // woods over the ridge and the cliff top
  for (let i = 0; i < 900; i++) { const x = r.range(330, 800), zz = r.range(-390, 400), u = T.ridgeU(x, zz); if (u < 8) continue; put(r() < 0.75 ? 'tree' : 'fern', x, zz, 0.9, 1.5, 34, 0.6); }
  // valley: scattered trees and boulders, spires where cars tend to land
  const rock = litMaterial({ map: detail }), rg = [boulder(1, 0.62), boulder(8, 0.5), boulder(15, 0.75)]; own.push(rock, ...rg);
  const rocks = rg.map(() => []);
  const stone = (x, y, zz, sx, sy, sz, rot) => rocks[Math.floor(r() * 3)].push([x, y, zz, sx, sy, sz, rot]);
  for (let i = 0; i < 420; i++) {
    const s = r.range(z.cliff.start - 5, z.cliff.end + 5), p = R.sample(s), out = R.at(s, -1) + r() ** 1.3 * 150 + 9, x = p.x - p.rx * out, zz = p.z - p.rz * out; if (!T.inValley(x, zz)) continue;
    const d = T.rimDist(x, zz), y = T.valley(x, zz, d); if (r() < 0.27) { if (y > WATER_Y + 0.6 && d > 30) add(r() < 0.6 ? 'tree' : 'fern', x, y - 0.6, zz, r.range(0.6, 1), r() * 6.283, 'day', r.pick(tints)); continue; }
    const k = r() < 0.12 ? r.range(2.6, 4.6) : r.range(0.5, 1.9); stone(x, Math.max(y, WATER_Y - 0.6), zz, k * r.range(0.9, 1.4), k * r.range(0.6, 1), k, r() * 6.3);
  }
  for (const f of [0.1, 0.24, 0.38, 0.5, 0.63, 0.78, 0.92]) { const s = track.zoneAt('cliff', f), p = R.sample(s), out = R.at(s, -1) + r.range(30, 44), x = p.x - p.rx * out, zz = p.z - p.rz * out; if (T.inValley(x, zz)) for (let i = 0; i < 7; i++) { const a = r() * 6.3, d = i ? r.range(2.5, 7.5) : 0, k = i ? r.range(1.6, 3.4) : 5.4; stone(x + Math.sin(a) * d, VALLEY_Y + (i ? 0 : 0.8), zz + Math.cos(a) * d, k, k * (i ? 0.8 : 0.95), k * 1.1, r() * 6.3); } }
  for (let s = z.cliff.start + 4; s < z.cliff.end - 6; s += r.range(9, 20)) { const p = R.sample(s), l = R.at(s, 1) + r.range(1.4, 3), k = r.range(0.7, 1.7); stone(p.x + p.rx * l, p.y + 0.4, p.z + p.rz * l, k * 1.2, k * 0.9, k, r() * 6.3); }

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  for (const key in spots) {
    const [k, grp] = key.split('|'), list = spots[key], im = new THREE.InstancedMesh(geo[k], fm, list.length);
    list.forEach(([x, y, zz, s, rot, t], i) => { m4.compose(v.set(x, y, zz), q.setFromAxisAngle(Y, rot), sc.setScalar(s)); im.setMatrixAt(i, m4); im.setColorAt(i, t); });
    im.computeBoundingSphere(); im.castShadow = true; im.receiveShadow = k === 'leaf' || k === 'bush'; im.matrixAutoUpdate = false; im.userData.full = list.length; groups[grp].add(im); all.push(im);
  }
  rocks.forEach((list, i) => { const im = new THREE.InstancedMesh(rg[i], rock, list.length); list.forEach(([x, y, zz, a, b, c, rot], j) => { m4.compose(v.set(x, y, zz), q.setFromAxisAngle(Y, rot), sc.set(a, b, c)); im.setMatrixAt(j, m4); }); im.computeBoundingSphere(); im.castShadow = im.receiveShadow = true; im.matrixAutoUpdate = false; groups.day.add(im); });
  return { setDensity(f) { for (const m of all) m.count = Math.max(1, Math.round(m.userData.full * f)); }, dispose() { own.forEach((o) => o.dispose()); } };
}
