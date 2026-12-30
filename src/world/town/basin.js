// A basin beside the lap with upright walls and water in it (spec.basin). The rock under the road itself comes from ground.js.
import * as THREE from 'three';
import { VALLEY_Y } from '../../config.js';
import { Geo, rgb } from '../util.js';
import { waterMaterial } from '../materials.js';
import { L } from './textures.js';

const WALK = 7.6;                                                     // the ground is cut on a 5 m grid: the walk along the wall covers the ragged edge

export function buildBasin(land, chunks, paving, root) {
  const { bank, valley, track } = land, W = [1, 1, 1], STONE = rgb('#b9b2a4'), CAP = rgb('#dcd8ce'), RAIL = rgb('#e9ecec'), own = [];
  // even steps along the far bank, with the direction away from the water at each of them
  const pts = []; for (let i = 0; i < bank.length - 1; i++) { const [a, b] = [bank[i], bank[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(l / 4)); for (let k = i ? 1 : 0; k <= n; k++) pts.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
  const cw = valley.reduce((s, p, i) => { const q = valley[(i + 1) % valley.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) > 0 ? 1 : -1;
  const cols = pts.map(([x, z], i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = cw * (b[1] - a[1]) / l, nz = -cw * (b[0] - a[0]) / l, ox = x + nx * WALK, oz = z + nz * WALK, o = land.scan(x, z), clear = o.d > o.p.hw + 3;
    return { x, z, nx, nz, ox, oz, y: land.plateau(x, z) + 0.12, oy: land.plateau(ox, oz) + 0.04, clear };
  });
  const walk = new Geo(); let d = 0;
  for (let i = 0; i < cols.length - 1; i++) {
    const a = cols[i], b = cols[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z), lo = VALLEY_Y - 1.6, face = (g, p, q, y0, y1, c, uv) => { const A = [p.x, y0, p.z], B = [q.x, y0, q.z], C = [q.x, y1(q), q.z], D = [p.x, y1(p), p.z]; if (cw > 0) g.quad(A, B, C, D, c, uv); else g.quad(B, A, D, C, c, uv); };
    chunks.add(a.x, a.z, L.stone, (g) => face(g, a, b, lo, (p) => p.y, STONE, [d / 5, lo / 5, (d + l) / 5, a.y / 5]));
    chunks.add(a.x, a.z, L.plain, (g) => { const yaw = Math.atan2(b.x - a.x, b.z - a.z), mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, y = (a.y + b.y) / 2; g.box(mx, y - 0.1, mz, yaw, 0.6, 0.3, l + 0.1, CAP, ''); if (!a.clear) return; g.box(mx, y + 1, mz, yaw, 0.07, 0.07, l + 0.05, RAIL, ''); g.box(mx, y + 0.6, mz, yaw, 0.04, 0.04, l + 0.05, RAIL, ''); g.box(a.x, a.y, a.z, yaw, 0.08, 1.05, 0.08, RAIL); });
    if (a.clear || b.clear) { const P = [[a.x, a.y, a.z], [b.x, b.y, b.z], [b.ox, b.oy, b.oz], [a.ox, a.oy, a.oz]], uv = [d / 1.7, 0, (d + l) / 1.7, WALK / 1.7]; if (cw > 0) walk.quad(P[1], P[0], P[3], P[2], W, uv); else walk.quad(...P, W, uv); }
    d += l;
  }
  const m = new THREE.Mesh(walk.build(), paving); m.receiveShadow = true; m.matrixAutoUpdate = false; root.add(m);
  const wm = waterMaterial('.035,.06,.05', '.08,.12,.10', '.50,.62,.70'), wg = new Geo(); own.push(wm);
  for (const [x, z] of valley) wg.v(x, VALLEY_Y - 0.05, z, 0, 1, 0, 0, 0, W);
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(valley.map(([x, z]) => new THREE.Vector2(x, z)), [])) { const A = valley[a], B = valley[b], C = valley[c], up = (B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]) > 0; wg.i.push(a, up ? b : c, up ? c : b); }
  const water = new THREE.Mesh(wg.build(), wm); water.matrixAutoUpdate = false; root.add(water);
  return { dispose() { own.forEach((o) => o.dispose()); } };
}
