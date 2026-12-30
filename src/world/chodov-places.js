// The two places in Chodov people will recognise: the shopping centre (Westfield Chodov) and the school by the bus stop (EDUCAnet).
// Looks taken from photos; logos from the pictures in assets/.
import * as THREE from 'three';
import { Geo, rgb, roadFrame } from './util.js';
import { litMaterial } from './materials.js';
import { L } from './town/textures.js';

const W = [1, 1, 1], LIT = [1.9, 1.9, 1.9], NAVY = '#0c113f', ORANGE = '#ec6b10', YELLOW = '#f3b21f', TEAL = '#00a8b9', WHITE = rgb('#eef0f0'), STEEL = rgb('#59636b');

/** One picture with the logos in it: [x, y, width, height] of each in a 1024 square. Text stands in until the files have arrived, or if they never do. */
const CELLS = { mall: [0, 0, 1024, 420], mallDark: [0, 420, 512, 270], edu: [512, 420, 512, 270], flag: [0, 700, 128, 320], school: [140, 700, 640, 160], bistro: [140, 864, 640, 156] };
function logos() {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d'), tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; let gone = false;
  const load = async (n) => { const i = new Image(); i.src = new URL(`../../assets/${n}.webp`, import.meta.url).href; try { await i.decode(); return i; } catch { return null; } };
  const text = (t, x, y, size, col, w, font = 'Arial, sans-serif') => { g.font = `bold ${size}px ${font}`; g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y, w); };
  const cell = (k, f) => { const [x, y, w, h] = CELLS[k]; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.clearRect(x, y, w, h); g.translate(x, y); f(w, h); g.restore(); };
  const bars = (x, y, q, gap = q * 1.35) => [ORANGE, YELLOW, TEAL].forEach((k, i) => { g.fillStyle = k; g.fillRect(x, y + i * gap, q, q); });
  const draw = (wf, edu) => {
    const mall = (low) => (w, h) => { // red script, the place name below it in `low`
      if (!wf) { text('Westfield', w / 2, h * 0.4, h * 0.42, '#dc0610', w * 0.9); text('CHODOV', w / 2, h * 0.78, h * 0.2, low, w * 0.6); return; }
      const k = Math.min((w - 20) / wf.width, (h - 16) / wf.height), iw = wf.width * k, ih = wf.height * k, x = (w - iw) / 2, y = (h - ih) / 2, cut = Math.round(wf.height * 0.7);   // where the name starts
      const d = document.createElement('canvas'); d.width = wf.width; d.height = wf.height - cut; const e = d.getContext('2d'); e.drawImage(wf, 0, -cut); e.globalCompositeOperation = 'source-in'; e.fillStyle = low; e.fillRect(0, 0, d.width, d.height);
      g.drawImage(wf, 0, 0, wf.width, cut, x, y, iw, cut * k); g.drawImage(d, x, y + cut * k, iw, d.height * k);
    };
    cell('mall', mall('#262224')); cell('mallDark', mall('#f2f2f0'));
    cell('edu', (w, h) => { g.fillStyle = NAVY; g.fillRect(0, 0, w, h); if (edu) { const k = Math.min((w - 70) / edu.width, (h - 34) / edu.height); g.drawImage(edu, (w - edu.width * k) / 2, (h - edu.height * k) / 2, edu.width * k, edu.height * k); } else { text('educanet', w / 2 - 14, h / 2, 100, '#fff', w - 90); bars(w - 44, h / 2 - 34, 20); } });
    cell('flag', (w, h) => { g.fillStyle = NAVY; g.fillRect(0, 0, w, h); g.save(); g.translate(w / 2 - 8, h * 0.6); g.rotate(-Math.PI / 2); text('educanet', 0, 0, 52, '#fff', h * 0.68); g.restore(); bars(w / 2 - 20, 14, 24, 28); });
    cell('school', (w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = NAVY; g.fillRect(0, 0, w, 12); bars(22, 38, 26, 36); text('ZÁKLADNÍ ŠKOLA A BILINGVNÍ GYMNÁZIUM', w / 2 + 24, 62, 30, NAVY, w - 90); text('smart · modern · friendly', w / 2 + 24, 112, 40, ORANGE, w - 110); });
    cell('bistro', (w, h) => { g.fillStyle = ORANGE; g.fillRect(0, 0, w, h); text('ŠKOLNÍ BISTRO', w / 2, 58, 66, '#fff', w - 60); text('cizí strávníci 110 Kč · motokáry čekají venku', w / 2, 118, 30, '#fff', w - 50); });
    tex.needsUpdate = true;
  };
  draw(null, null); Promise.all([load('westfield-chodov'), load('educanet')]).then((a) => { if (!gone) draw(...a); });
  const at = {}; for (const [k, [x, y, w, h]] of Object.entries(CELLS)) at[k] = { uv: [(x + 1) / 1024, 1 - (y + h - 1) / 1024, (x + w - 1) / 1024, 1 - (y + 1) / 1024], aspect: w / h };
  return { tex, ...at, dispose() { gone = true; tex.dispose(); } };
}

/** Everything that carries a logo goes through here: `hang(centre, yaw it faces, width, sprite)`. */
export function buildPlaces(ctx) {
  const { root, own, land } = ctx, art = logos(), geo = new Geo(), mat = litMaterial({ map: art.tex, alphaTest: 0.45, side: THREE.DoubleSide }); own.push(art, mat);
  const hang = ([x, y, z], yaw, width, sp, out = 0.12, k = sp === art.mallDark ? LIT : W) => { const cs = Math.cos(yaw), sn = -Math.sin(yaw), w = width / 2, h = w / sp.aspect, X = x + Math.sin(yaw) * out, Z = z + Math.cos(yaw) * out, P = (a, b) => [X + cs * a, y + b, Z + sn * a]; geo.quad(P(-w, -h), P(w, -h), P(w, h), P(-w, h), k, sp.uv); };
  const clear = (x, z, r = 0) => { const o = land.scan(x, z); return o.d > o.p.hw + 1.6 + r; };   // nothing of this may stand on the road
  /** The piece of wall of the given buildings that is nearest to (x, z): a point on it `along` 0..1 or right opposite, and the way it faces. */
  const wall = (polys, x, z, min = 8) => {
    let best = 1e9, r = null; for (const p of polys) { const cw = p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) > 0 ? 1 : -1;
      p.forEach((a, i) => { const b = p[(i + 1) % p.length], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz); if (len < min) return; const pad = min / 2 / len, t = Math.min(1 - pad, Math.max(pad, ((x - a[0]) * dx + (z - a[1]) * dz) / len / len)), q = [a[0] + dx * t, a[1] + dz * t], d = Math.hypot(q[0] - x, q[1] - z); if (d < best) { best = d; r = { x: q[0], z: q[1], yaw: Math.atan2(cw * dz, -cw * dx), len }; } }); }
    return r;
  };
  const polys = (kinds) => land.data.buildings.filter(kinds).map((b) => { const f = b[2], o = []; for (let i = 0; i < f.length; i += 2) o.push([f[i] / 10, f[i + 1] / 10]); return Object.assign(o, { h: b[1] / 10 }); }), top = (p) => p.reduce((s, [x, z]) => s + land.height(x, z), 0) / p.length + p.h;
  const tools = { ...ctx, art, hang, wall, polys, top, clear }; mall(tools); school(tools);
  const m = new THREE.Mesh(geo.build(), mat); m.matrixAutoUpdate = false; m.receiveShadow = true; root.add(m); return art;
}

function mall({ track, land, chunks, art, hang, wall, polys, top, clear }) {
  const M = polys((b) => b[0] === 12), roof = Math.max(...M.map(top)), R = roadFrame(track), G = roadFrame(track.lane(1)), DECK = rgb('#e4e6e6'), SHADE = rgb('#4c5054'), RAIL = rgb('#f4f5f5'), GLASS = rgb('#b8cdd6');
  // spiral ramps up to the car park on the roof
  for (const [x, z, r] of [[-230.4, -710.4, 12.6], [-156.3, -603.3, 12.6]]) chunks.add(x, z, L.plain, (g) => {
    const y0 = roof - 8; g.tube([x, y0 - 12, z], [x, roof + 9, z], r * 0.55, r * 0.55, 28, SHADE); g.tube([x, roof + 9, z], [x, roof + 10.4, z], r * 0.6, r * 0.6, 28, DECK); g.tube([x, roof + 10.4, z], [x, roof + 10.42, z], r * 0.6, 0.05, 28, DECK);
    for (let k = 0; k < 5; k++) { const y = y0 + k * 3.7; g.tube([x, y - 0.02, z], [x, y, z], 0.1, r, 40, SHADE); g.tube([x, y, z], [x, y + 0.9, z], r, r, 40, DECK); g.tube([x, y + 0.9, z], [x, y + 0.92, z], r, r * 0.5, 40, SHADE); for (const u of [1.25, 1.6]) g.tube([x, y + u, z], [x, y + u + 0.1, z], r, r, 40, RAIL); for (let i = 0; i < 20; i++) { const a = i / 20 * 6.283; g.box(x + Math.sin(a) * r, y + 0.9, z + Math.cos(a) * r, a, 0.1, 0.8, 0.1, RAIL, 'dt'); } }
  });
  chunks.add(-211.7, -633, L.plain, (g) => { const P = (y) => [-211.7, roof + y, -633]; g.tube(P(-1), P(4.5), 10, 10, 32, GLASS); g.tube(P(4.5), P(5.2), 10.6, 10.6, 32, DECK); g.tube(P(5.2), P(7), 10.6, 0.1, 32, GLASS); });
  // the white tower with the logo and the roof that curls out of it, beside the way in
  const tower = (s, side, out, turn) => {
    while (![[0, 0, 5], [0, -7, 6]].every(([u, d, r]) => { const q = R.P(s, side * (R.at(s, side) + out)), yaw = R.yaw(s) + Math.PI + turn; return clear(q[0] + Math.cos(yaw) * u + Math.sin(yaw) * d, q[2] - Math.sin(yaw) * u + Math.cos(yaw) * d, r); })) if ((out += 1) > 40) return;
    const q = R.P(s, side * (R.at(s, side) + out)), y = land.height(q[0], q[2]) - 0.6, yaw = R.yaw(s) + Math.PI + turn, c = Math.cos(yaw), n = Math.sin(yaw), P = (u, h, d) => [q[0] + c * u + n * d, y + h, q[2] - n * u + c * d], H = 15.5, w = 4.6;
    const prof = [[1.1, 0], [1.5, H - 1.4], [1.35, H - 0.5], [0.6, H], [-0.6, H - 0.1], [-2.2, H - 1.2], [-4.2, H - 2.1], [-9, H - 2.5]];   // depth, height: up the front, over the top and out to the back
    chunks.add(q[0], q[2], L.plain, (g) => {
      for (let i = 0; i < prof.length - 1; i++) { const [a, b] = [prof[i], prof[i + 1]], l = (h) => (i > 3 ? w + (h < H - 1 ? 1.4 : 0) : w - 0.7 + 0.7 * h / H); g.quad(P(-l(a[1]), a[1], a[0]), P(l(a[1]), a[1], a[0]), P(l(b[1]), b[1], b[0]), P(-l(b[1]), b[1], b[0]), WHITE); if (i > 3) g.quad(P(l(a[1]), a[1] - 0.45, a[0]), P(-l(a[1]), a[1] - 0.45, a[0]), P(-l(b[1]), b[1] - 0.45, b[0]), P(l(b[1]), b[1] - 0.45, b[0]), SHADE); }
      for (const e of [-1, 1]) { const A = P(e * (w - 0.7), 0, 1.1), B = P(e * (w - 0.7), 0, -1), C = P(e * w, H - 0.8, -1), D = P(e * w, H - 0.8, 1.4); if (e > 0) g.quad(A, B, C, D, WHITE); else g.quad(B, A, D, C, WHITE); }
      g.quad(P(w - 0.7, 0, -1), P(-w + 0.7, 0, -1), P(-w, H - 0.8, -1), P(w, H - 0.8, -1), WHITE); for (const e of [-w, w]) g.box(...P(e, 0, -8), yaw, 0.35, H - 2.6, 0.35, STEEL);
    });
    chunks.add(q[0], q[2], L.stone, (g) => g.box(...P(0, 0, -4.5), yaw, 7.4, 8.5, 6, rgb('#d9ae74'), 'd'), 5); hang(P(0, H - 4.6, 1.42), yaw, 7.6, art.mall, 0.16);
  };
  tower(track.cut.start + 42, -1, 7, 0.3); tower(track.zones.metro.start + 34, -1, 6.5, -2.6);
  // logos on the walls: above the way in, beside the garage, towards the ponds and towards the motorway
  const on = (x, z, width, down = 5.2, sp = art.mallDark) => { const w = wall(M, x, z, width + 2); if (w) hang([w.x, roof - down, w.z], w.yaw, width, sp, 0.5); };
  let q = G.P(track.cut.fork + 6, 10); on(q[0], q[2], 13); q = R.P(track.cut.fork, -34); on(q[0], q[2], 13); q = R.P(track.zones.metro.start + 40, 30); on(q[0], q[2], 13); q = R.P(track.zones.metro.start + 60, -30); on(q[0], q[2], 13);
  for (const [s, f] of [[track.zones.passage.start, 1], [track.zones.passage.end, 0]]) { const p = R.P(s, 0), yaw = R.yaw(s) + f * Math.PI; hang([p[0], p[1] + 9.05, p[2]], yaw, 8.2, art.mallDark, 0.72); }   // over the road, on both sides
  // the glass canopy along the road and the white tent on the square behind it
  { const C = [-181, -491], s = track.project(...C, 2742).s, yaw = R.yaw(s), y = R.P(s, 0)[1]; chunks.add(...C, L.plain, (g) => { g.box(C[0], y + 4.6, C[1], yaw, 6.5, 0.25, 44, GLASS, ''); for (let i = -3; i <= 3; i++) for (const e of [-1, 1]) { const x = C[0] + Math.sin(yaw) * i * 7 + Math.cos(yaw) * 2.6 * e, z = C[1] + Math.cos(yaw) * i * 7 - Math.sin(yaw) * 2.6 * e; if (clear(x, z, -0.6)) g.box(x, y - 1, z, yaw, 0.22, 5.6, 0.22, STEEL); } }); }
  { const [x, z] = [-150, -526], y = land.height(x, z); chunks.add(x, z, L.plain, (g) => { for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, b = (i + 1) / 8 * 6.283, m = (a + b) / 2, E = (f, r, h) => [x + Math.sin(f) * r, y + h, z + Math.cos(f) * r]; g.quad(E(a, 12, 2.6), E(m, 9, 4.2), E(m, 0.2, 9.5), E(a, 0.2, 9.5), WHITE); g.quad(E(m, 9, 4.2), E(b, 12, 2.6), E(b, 0.2, 9.5), E(m, 0.2, 9.5), WHITE); g.box(x + Math.sin(a) * 12, y - 0.3, z + Math.cos(a) * 12, a, 0.16, 3, 0.16, STEEL); } }); }
  // totems by the road
  for (const [s, side] of [[track.zoneAt('mall', 0.2), 1], [track.zoneAt('metro', 0.8), -1]]) { const p = R.P(s, side * (R.at(s, side) + 4)), y = land.height(p[0], p[2]) - 0.4, yaw = R.yaw(s) + Math.PI + side * 0.3; chunks.add(p[0], p[2], L.plain, (g) => { g.box(p[0], y, p[2], yaw, 3, 8.4, 0.5, WHITE); g.box(p[0], y, p[2], yaw, 3.1, 0.9, 0.6, SHADE); }); for (const e of [0, Math.PI]) hang([p[0], y + 7, p[2]], yaw + e, 2.7, art.mall, 0.28); }
}

function school({ track, land, chunks, art, hang, wall, polys, top, clear }) {
  const S = polys((b) => b[0] === 5 && Math.abs(b[2][0] / 10 - 327) < 60 && Math.abs(b[2][1] / 10 - 477) < 40), R = roadFrame(track), roof = top(S[0]), len = track.length, NV = rgb(NAVY), COL = [ORANGE, YELLOW, TEAL].map((c) => rgb(c));
  // the name on the roof for those who come down Roztylská, and on the walls
  const east = wall(S, 420, 470, 14), north = wall(S, 350, 420, 14), south = wall(S, 350, 540, 14);
  { const [x, z] = [352, 471], yaw = 2.4, width = 24, c = Math.cos(yaw), n = Math.sin(yaw), h = width / art.edu.aspect; hang([x, roof + 1.6 + h / 2, z], yaw, width, art.edu, 0.3);
    chunks.add(x, z, L.plain, (g) => { g.box(x, roof + 1.3, z, yaw, width + 0.6, h + 0.6, 0.35, NV, ''); for (const e of [-0.4, 0, 0.4]) { const bx = x + c * width * e - n * 1.2, bz = z - n * width * e - c * 1.2; g.box(bx, roof - 0.4, bz, yaw, 0.35, h * 0.9 + 1.6, 0.35, STEEL); } }); }
  for (const w of [east, north, south]) chunks.add(w.x, w.z, L.plain, (g) => { const c = Math.cos(w.yaw), n = Math.sin(w.yaw); COL.forEach((k, i) => { const u = (i - 1) * 1.5 + Math.min(6, w.len / 2 - 3); g.box(w.x + c * u + n * 0.7, roof - 25, w.z - n * u + c * 0.7, w.yaw, 1.4, 24.4, 1.5, k); });   // deeper than the balconies });
  hang([south.x, land.height(south.x, south.z) + 4.4, south.z], south.yaw, 11, art.bistro, 1.5); hang([east.x, land.height(east.x, east.z) + 5, east.z], east.yaw, 13, art.school, 1.5);
  // flags and boards beside the road, before and after the bus stop
  const side = 1, spot = (s, out) => { const p = R.P(s, side * (R.at(s, side) + out)); return [p[0], land.height(p[0], p[2]), p[2]]; };
  for (let i = 0; i < 9; i++) { const s = (len - 78 + i * 14) % len, [x, y, z] = spot(s, 4.4), yaw = R.yaw(s) + Math.PI + 0.35, c = Math.cos(yaw), n = Math.sin(yaw); if (track.openAt(s, side) || !clear(x, z, -1)) continue; chunks.add(x, z, L.plain, (g) => { g.box(x, y - 0.4, z, yaw, 0.12, 6.4, 0.12, STEEL); g.box(x + c * 0.7, y + 5.85, z - n * 0.7, yaw, 1.4, 0.07, 0.07, STEEL, ''); }); hang([x + c * 0.8, y + 4.2, z - n * 0.8], yaw, 1.36, art.flag, 0); }
  for (const [s, sp, w, up] of [[len - 96, art.edu, 7.4, 4.4], [len - 40, art.school, 9, 3.8], [28, art.bistro, 7, 3.4]]) {
    const [x, y, z] = spot(s, w / 2 + 2.2), yaw = R.yaw(s) + Math.PI + 0.35, c = Math.cos(yaw), n = Math.sin(yaw), h = w / sp.aspect; hang([x, y + up, z], yaw, w, sp, 0.14);
    chunks.add(x, z, L.plain, (g) => { g.box(x, y + up - h / 2 - 0.12, z, yaw, w + 0.24, h + 0.24, 0.2, NV, ''); for (const e of [-0.38, 0.38]) g.box(x + c * w * e, y - 0.6, z - n * w * e, yaw, 0.18, up + 0.5, 0.18, STEEL); });
  }
}
