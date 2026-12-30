// The parts of a building that stick out: what makes it read as built rather than as a box with a picture on it. Near the lap only.
import { rgb } from '../util.js';
import { L } from './textures.js';

const METAL = rgb('#8f969a'), DARK = rgb('#4c5358'), SLAB = rgb('#c4c1b9'), RAIL = rgb('#c3d0d6'), CONCRETE = rgb('#b3b0a8'), ZINC = rgb('#7d8589'), GLASS = rgb('#33424c');
const SHED = 1, FLATS = 5, CIVIC = 4, PANEL = 11, MALL = 12;

/** Places along a wall. `box(m, y, out, w, h, d, col)`: m metres from a, y up, `out` from the wall to the middle of the box. */
function onWall(chunks, a, b, layer = L.plain) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len, nx = uz, nz = -ux, yaw = Math.atan2(nx, nz);
  return { len, box: (m, y, out, w, h, d, col, skip = 'd', scale = 0) => { const x = a[0] + ux * m + nx * out, z = a[1] + uz * m + nz * out; chunks.add(x, z, layer, (g) => g.box(x, y, z, yaw, w, h, d, col, skip), scale); } };
}

/** walls: [{ a, b, off, bays }] as drawn in houses.js: `off` + quarter tiles along the wall say which window is where. */
export function buildDetails({ chunks, land, kind, p, walls, top, up, height, flatTop, far, face, th, wall, clear }) {
  if (kind === MALL || far > 170) return; const big = kind === PANEL || kind === FLATS || kind === CIVIC;
  // ---- the edge of a flat roof: a metal cap that throws a line of shadow, and what stands on the roof
  if (flatTop) for (let i = 0; i < p.length; i++) { const w = onWall(chunks, p[i], p[(i + 1) % p.length]); if (w.len > 0.4) w.box(w.len / 2, up - 0.02, 0.02, w.len + 0.3, 0.14, 0.44, kind === PANEL ? ZINC : METAL, ''); }
  if (flatTop && big && height > 11) { // lift housings in a row along the longest wall, with a door and aerials
    const w = walls.reduce((m, q) => (q.len > m.len ? q : m), walls[0]), n = Math.max(1, Math.round(w.len / 24)), ux = (w.b[0] - w.a[0]) / w.len, uz = (w.b[1] - w.a[1]) / w.len, yaw = Math.atan2(uz, -ux);
    for (let i = 0; i < n; i++) { const m = w.len * (i + 0.5) / n, x = w.a[0] + ux * m - uz * 5.5, z = w.a[1] + uz * m + ux * 5.5; if (!inside(x, z, p)) continue; chunks.add(x, z, L.plain, (g) => { g.box(x, top, z, yaw, 5, 2.7, 4.2, wall); g.box(x, top + 2.7, z, yaw, 5.4, 0.16, 4.6, ZINC, ''); g.box(x + 1, top + 2.8, z, yaw, 0.07, 3.2, 0.07, DARK); g.box(x + 1, top + 5.2, z, yaw, 1.5, 0.05, 0.05, DARK, ''); g.box(x + 1, top + 5.6, z, yaw, 1, 0.05, 0.05, DARK, ''); }); }
  }
  // ---- balconies in front of the balcony doors of the `office` picture (every other bay, shifted from floor to floor)
  if ((kind === FLATS || kind === CIVIC) && far < 110) for (const w of walls) {
    const n = Math.round(w.bays * 4), f = Math.max(1, Math.round(height / (th / 2))), step = w.len / n, floor = height / f; if (w.len < 6 || step < 2.4) continue; const q = onWall(chunks, w.a, w.b);
    for (let k = 0; k < n; k++) for (let j = 0; j < f; j++) { // u runs from b to a, the lower half of the picture is its second row
      const bay = (Math.round(w.off * 4) + k) % 4; if ((bay + (j % 2 ? 0 : 1)) % 2 === 0 || j === 0) continue; const m = w.len - (k + 0.5) * step, y = top - height + j * floor + floor * 0.04, x = w.a[0] + (w.b[0] - w.a[0]) * m / w.len, z = w.a[1] + (w.b[1] - w.a[1]) * m / w.len; if (!clear(x, z, 2)) continue;
      const wide = step * 0.93; q.box(m, y - 0.12, 0.62, wide, 0.16, 1.24, SLAB, ''); q.box(m, y + 0.1, 1.2, wide - 0.06, 0.92, 0.05, RAIL, ''); q.box(m, y + 1.02, 1.2, wide, 0.06, 0.09, DARK, ''); for (const e of [-1, 1]) { q.box(m + e * (wide / 2 - 0.04), y + 0.1, 0.62, 0.05, 0.92, 1.16, RAIL, ''); q.box(m + e * (wide / 2 - 0.03), y + 1.02, 0.62, 0.08, 0.06, 1.24, DARK, ''); }
    }
  }
  // ---- the way in: a step and a roof over it
  const a = p[face], b = p[(face + 1) % p.length], w = onWall(chunks, a, b); if (w.len < 3.2 || kind === SHED || far > 120) return; const foot = land.height((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), m = Math.min(w.len - 1, Math.max(1, w.len * 0.5 + 1.5));
  if (kind === PANEL) for (let e = 0, n = Math.max(1, Math.round(w.len / 24)); e < n; e++) { const u = w.len * (e + 0.5) / n; w.box(u, foot - 0.4, 0.9, 3.4, 0.56, 1.8, CONCRETE); w.box(u, foot + 0.14, 0.06, 2.2, 2.3, 0.1, GLASS); for (const s of [-1, 0, 1]) w.box(u + s * 1.08, foot + 0.14, 0.12, 0.09, 2.36, 0.1, METAL); w.box(u, foot + 2.7, 0.95, 3.7, 0.18, 1.9, SLAB, ''); for (const s of [-1.6, 1.6]) w.box(u + s, foot - 0.2, 1.7, 0.1, 2.9, 0.1, DARK); }
  else if (kind === 0) { w.box(m, foot - 0.35, 0.5, 1.7, 0.5, 1, CONCRETE); w.box(m, foot + 2.42, 0.55, 1.9, 0.1, 1.1, DARK, ''); for (const s of [-0.85, 0.85]) w.box(m + s, foot + 1.95, 0.4, 0.06, 0.5, 0.06, DARK, ''); }
}

/** Gutters, downpipes and roof windows of one pitched roof. P(u, v, y): the roof's own frame, u along the ridge; e: half width with the overhang, E: half length. */
export function buildEaves(chunks, { P, E, e, l, w, ye, ridge, top, height, run, yaw, r, far }) {
  if (far > 140) return; const at = P(0, 0, 0);
  chunks.add(at[0], at[2], L.plain, (g) => {
    for (const s of [-1, 1]) { const q = P(0, s * (e + 0.05), ye - 0.1); g.box(q[0], q[1], q[2], yaw, E * 2, 0.13, 0.15, ZINC, ''); const d = P(s * (l - 0.12), s * (w + 0.08), top - height - 0.4); g.box(d[0], d[1], d[2], yaw, 0.1, ye - d[1], 0.1, ZINC, 'dt'); const k = P(s * (l - 0.12), s * (w + (e - w) / 2 + 0.05), ye - 0.12); g.box(k[0], k[1], k[2], yaw, 0.09, 0.09, e - w + 0.1, ZINC, ''); }
    if (!run) for (const s of [-1, 1]) for (const f of [-1, 1]) { const A = P(s * (E + 0.02), f * e, ye - 0.16), B = P(s * (E + 0.02), 0, ridge - 0.16), C = [B[0], B[1] + 0.2, B[2]], D = [A[0], A[1] + 0.2, A[2]]; if (s * f > 0) g.quad(A, B, C, D, DARK); else g.quad(B, A, D, C, DARK); }   // barge boards
    const rc = P(0, 0, ridge - 0.02); g.box(rc[0], rc[1], rc[2], yaw, (run ? E - run : E) * 2, 0.1, 0.26, rgb('#7a5a48'), '');
    if (l > 3 && w > 2.4 && r() < 0.45) { const f = r() < 0.5 ? 1 : -1, u = l * r.range(-0.5, 0.5), Q = (du, t, o) => P(u + du, f * e * (1 - t), ye + (ridge - ye) * t + o), pic = (d, t0, t1, o, c) => (f > 0 ? g.quad(Q(-d, t0, o), Q(d, t0, o), Q(d, t1, o), Q(-d, t1, o), c) : g.quad(Q(d, t0, o), Q(-d, t0, o), Q(-d, t1, o), Q(d, t1, o), c)); pic(0.48, 0.36, 0.72, 0.06, DARK); pic(0.38, 0.4, 0.68, 0.09, rgb('#6f94ab')); }
  });
}
const inside = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
