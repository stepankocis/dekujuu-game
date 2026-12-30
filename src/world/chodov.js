// What only Chodov has: the shopping centre with a road and a garage through it, the gates of the roundabout, the ponds, metro and bus stop.
// The rest is built by town.js.
import * as THREE from 'three';
import DATA from '../maps/chodov-data.js';
import { Geo, rgb, rng, smooth, roadFrame } from './util.js';
import { createTown } from './town.js';
import { loft, spans } from './road.js';
import { pairs, inside } from './town/ground.js';
import { Chunks, MALL } from './town/houses.js';
import { buildBasin } from './town/basin.js';
import { buildPlaces } from './chodov-places.js';
import { L } from './town/textures.js';

const ROAD_H = 6.8, GARAGE_H = 5.2, BAY = 6.4;                        // clear heights, and how far the parking bays reach beyond the lane
const MALLS = DATA.buildings.filter((b) => b[0] === MALL).map((b) => pairs(b[2]).map(([x, z]) => [x / 10, z / 10])), inMall = (x, z) => MALLS.some((p) => inside(x, z, p));

const SPEC = {
  id: 'chodov', data: DATA, box: { x0: -620, z0: -900, x1: 620, z1: 800 }, px: 2.4, basin: true,
  style: { home: 'town', campus: 'town', forest: 'forest', mall: 'town', passage: 'hall', metro: 'town', ponds: 'rim' },
  words: {
    name: 'Praha - Chodov', edge: ['CHODOVSKÉ RYBNÍKY', 'koupání bez zábradlí'],
    shops: ['VEČERKA NON-STOP', 'KEBAB U SMYKU', 'BRZDY AŽ ZÍTRA', 'PNEUSERVIS', 'KNIHOVNA', 'PEKÁRNA RUČNÍ BRZDA', 'LÉKÁRNA', 'POTRAVINY', 'KADEŘNICTVÍ TURBO', 'PIZZA DRIFT'],
    extra: [['garage', 'GARÁŽ', '#1c57b8', '#ffffff', 'zkratka na vlastní nebezpečí'], ['exit', 'VÝJEZD', '#1f8a4c', '#ffffff'], ['metro', 'METRO C', '#c8102e', '#ffffff', 'Chodov'],
      ['round', '1× DOKOLA', '#1c57b8', '#ffffff', 'jinak to nejde'], ['stop', 'Na Jelenách', '#f2f2ee', '#c8102e', 'zastávka na znamení'], ['low', 'MAX 2,1 m', '#ffd21f', '#1a1a1a']],
  },
  zebra: [['home', 0.12], ['home', 0.55], ['home', 0.8], ['campus', 0.08], ['campus', 0.36], ['campus', 0.74], ['campus', 0.93], ['mall', 0.12], ['metro', 0.62]],
  mallWall: (x, z) => (z > -560 ? L.mall : L.mallOld),                // the part of 2017 and the part of 2005
  /** Walls of the shopping centre start above the road and above the shortcut. */
  hole(land, x, z) {
    const o = land.scan(x, z, HOLE), cut = land.track.cut, garage = cut && cut.pts.includes(o.p) && o.p.s > cut.start && o.p.s < cut.end;
    return Math.abs(o.lat) < o.p.hw + 1.7 ? o.y + (garage ? GARAGE_H : ROAD_H) : null;
  },
  boards(board, { boards, track, Z, glow, noBrakes }) {
    board(Z.campus.start + 60, -1, boards.enter, 1.9, 2.6); board(Z.ponds.start - 16, 1, boards.edge, 2.6, 3.1); board(track.zoneAt('ponds', 0.42), 1, noBrakes, 2.3, 3.2, glow, 0.85, 0.3, 2.2);
    board(track.zoneAt('forest', 0.05), 1, boards.leave, 1.9, 2.6); board(track.zoneAt('mall', 0.42), 1, boards.round, 1.9, 2.8); board(track.zoneAt('metro', 0.34), -1, boards.metro, 1.9, 2.8);
  },
  extras(ctx) {
    const { land, chunks, street, root, own } = ctx; own.push(buildBasin(land, chunks, street.mats.pavers, root));
    buildPlaces(ctx);
    const halls = [buildHall(ctx, 0), buildHall(ctx, 1)]; buildCutRoad(ctx); buildStops(ctx); const gates = buildGates(ctx); buildIsland(ctx);
    return { see: gates, shade: (s, cut) => { const h = halls[cut ? 1 : 0]; return smooth(h[0] - 5, h[0] + 10, s) * (1 - smooth(h[1] - 12, h[1] + 3, s)) * 0.8; } };
  },
};
const HOLE = {};
export const createChodov = (scene, renderer, track, quality = 'high') => createTown(scene, renderer, track, quality, SPEC);

/** A board over the road for the driver who comes along at s, just in front of a portal there: middle at `up` metres above the road, `half` metres to each side of `lat`. */
function hang(ctx, R, s, lat, up, half, sprite, geo = ctx.signGeo, k = 1) {
  const yaw = R.yaw(s) + Math.PI, q = R.P(s, lat); q[0] += Math.sin(yaw) * 0.7; q[2] += Math.cos(yaw) * 0.7; const cs = Math.cos(yaw), sn = -Math.sin(yaw), h = half / sprite.aspect, y = q[1] + up, P = (a, b) => [q[0] + cs * a, y + b, q[2] + sn * a];
  geo.quad(P(-half, -h), P(half, -h), P(half, h), P(-half, h), [k, k, k], sprite.uv);
}

/** The inside of the shopping centre round one of the two lanes. Returns where it begins and ends. */
function buildHall(ctx, cut) {
  const { track, chunks, glow, atlas, boards, street } = ctx, T = track.lane(cut), R = roadFrame(T), H = cut ? GARAGE_H : ROAD_H, Z = track.cut, [from, to] = cut ? [Z.start, Z.end] : [track.zones.mall.end - 40, track.zones.metro.start + 40];
  const touches = (s) => [-1, 0, 1].some((e) => { const q = R.P(s, e * (R.at(s, 1) + 0.6)); return inMall(q[0], q[2]); });
  let s0 = from, s1 = to; if (cut) { while (!touches(s0)) s0 += 1; while (!touches(s1)) s1 -= 1; } else { s0 = track.zones.passage.start; s1 = track.zones.passage.end; }
  const n = Math.round((s1 - s0) / 3.75), at = (i) => s0 + (s1 - s0) * i / n, w = atlas.extra.white.uv, wu = (w[0] + w[2]) / 2, wv = (w[1] + w[3]) / 2, r = rng(77 + cut);
  const WALL = rgb('#c9cbc8'), DARK = rgb('#7b7f82'), CEIL = rgb('#b4b6b8'), FLOOR = rgb('#85888a'), YEL = rgb('#f0b81c'), BLK = rgb('#232425'), LINE = rgb('#e9e9e4'), BAND = rgb('#1c57b8');
  const GREY = rgb('#868a90'), SANDSTONE = rgb('#dcb076'), lamp = (q, yaw, len, k, col = '#fff6e0') => { const c = glow.count; glow.box(q[0], q[1], q[2], yaw, 0.3, 0.12, len, rgb(col, k), 't'); for (let i = c; i < glow.count; i++) { glow.u[i * 2] = wu; glow.u[i * 2 + 1] = wv; } };
  // how far the room reaches on either side of each piece: parking bays where the building is deep enough
  const bay = (i, side) => cut && i > 2 && i < n - 3 && [-1, 0, 1, 2].every((k) => { const s = at(i + k), q = R.P(s, side * (R.sample(s).hw + BAY + 1.5)); return inMall(q[0], q[2]); });
  const reach = (i, side) => R.sample(at(i + 0.5)).hw + (bay(i, side) ? BAY : R.at(at(i + 0.5), side) - R.sample(at(i + 0.5)).hw + 0.3);
  for (let i = 0; i < n; i++) {
    const a = at(i), b = at(i + 1), [q] = [R.P(a, 0)], wl = reach(i, -1), wr = reach(i, 1), P = (s, lat, y) => { const p = R.P(s, lat); return [p[0], p[1] - R.ramp(s) + y, p[2]]; }, hw = (s) => R.sample(s).hw;
    chunks.add(q[0], q[2], L.plain, (g) => {
      const v = g.quad(P(a, wr, H), P(a, -wl, H), P(b, -wl, H), P(b, wr, H), CEIL), t = R.sample(a); for (let k = v; k < v + 4; k++) { g.n[k * 3] = -t.tx; g.n[k * 3 + 1] = 0; g.n[k * 3 + 2] = -t.tz; }   // lit like a wall: facing down it would only get the green of the lawns
      for (const [side, wd] of [[-1, wl], [1, wr]]) { // wall with a coloured band, and the end of a row of bays
        const Q = (y0, y1, c) => { const A = P(a, side * wd, y0), B = P(b, side * wd, y0), C = P(b, side * wd, y1), D = P(a, side * wd, y1); if (side > 0) g.quad(A, D, C, B, c, [0, 0, 1, 1]); else g.quad(B, C, D, A, c, [0, 0, 1, 1]); };
        if (cut) { Q(-0.3, 1.1, DARK); Q(1.1, 1.5, BAND); Q(1.5, H, WALL); } else Q(3.4, H, GREY);
        const prev = i ? reach(i - 1, side) : wd; if (Math.abs(prev - wd) > 1) { const lo = Math.min(prev, wd), hi = Math.max(prev, wd), A = P(a, side * lo, -0.3), B = P(a, side * hi, -0.3), C = P(a, side * hi, H), D = P(a, side * lo, H); g.quad(A, B, C, D, WALL); g.quad(B, A, D, C, WALL); }
        if (wd > hw(a) + 2) { const A = P(a, side * hw(a), 0.01), B = P(a, side * wd, 0.01), C = P(b, side * wd, 0.01), D = P(b, side * hw(b), 0.01); if (side > 0) g.quad(A, B, C, D, FLOOR); else g.quad(B, A, D, C, FLOOR); }
        else { const A = P(a, side * (hw(a) - 0.02), 0.01), B = P(a, side * wd, 0.01), C = P(b, side * wd, 0.01), D = P(b, side * (hw(b) - 0.02), 0.01); if (side > 0) g.quad(A, B, C, D, FLOOR); else g.quad(B, A, D, C, FLOOR); }
      }
    });
    if (!cut) for (const [side, wd] of [[-1, wl], [1, wr]]) { // under the centre: sandstone below a line of warm light
      const u = [a / 5, 0, b / 5, 0.74], A = P(a, side * wd, -0.3), B = P(b, side * wd, -0.3), C = P(b, side * wd, 3.4), D = P(a, side * wd, 3.4); chunks.add(q[0], q[2], L.stone, (g) => (side > 0 ? g.quad(B, A, D, C, SANDSTONE, [u[2], u[1], u[0], u[3]]) : g.quad(A, B, C, D, SANDSTONE, u)));
      const m = P((a + b) / 2, side * (wd - 0.16), 3.45); lamp(m, R.yaw((a + b) / 2), b - a + 0.05, 1.15, '#ffb95e');
    }
    if (i % 2 === 0) { // beams, lamps
      const p = R.P(a, (wr - wl) / 2, H - 0.45); chunks.add(p[0], p[2], L.plain, (g) => g.box(p[0], p[1] - R.ramp(a), p[2], R.yaw(a), wl + wr, 0.45, 0.4, DARK, 'td'));
      for (const l of cut ? [-2.8, 2.8] : [-5, 0, 5]) lamp(R.P((a + b) / 2, l, H - 0.2 - R.ramp(a)), R.yaw(a), 2.4, cut ? 1.15 : 1);
    }
    for (const side of [-1, 1]) if (bay(i, side)) { // a rail that is really there for the physics, pillars, marked bays, cars
      const o = R.at(a, side) + 0.25; street.seg(a, b, side, 0.12, 0.28, 0.2, 0.12, YEL, L.plain, 3, R);
      if (i % 2 === 0) { const p = R.P(a, side * (o + 0.35)), yaw = R.yaw(a); chunks.add(p[0], p[2], L.plain, (g) => { for (let k = 0; k < 4; k++) g.box(p[0], p[1] + k * 0.35, p[2], yaw, 0.72, 0.35, 0.72, k % 2 ? BLK : YEL, 'dt'); g.box(p[0], p[1] + 1.4, p[2], yaw, 0.7, H - 1.4, 0.7, WALL, 'dt'); }); }
      const l0 = R.P(a, side * (o + 0.9), 0.02), l1 = R.P(a, side * (hw(a) + BAY), 0.02), t = R.sample(a), e = 0.07; chunks.add(l0[0], l0[2], L.plain, (g) => { const A = [l0[0] - t.tx * e, l0[1], l0[2] - t.tz * e], B = [l1[0] - t.tx * e, l1[1], l1[2] - t.tz * e], C = [l1[0] + t.tx * e, l1[1], l1[2] + t.tz * e], D = [l0[0] + t.tx * e, l0[1], l0[2] + t.tz * e]; if (side > 0) g.quad(A, B, C, D, LINE); else g.quad(B, A, D, C, LINE); });
      if (r() < 0.62) { const p = R.P((a + b) / 2, side * (hw(a) + 3.95)); street.car(p[0], p[1], p[2], R.yaw(a) + (r() < 0.5 ? 1 : -1) * Math.PI / 2, rgb(r.pick(['#e9e9e6', '#26282b', '#8b9298', '#b3262b', '#c9cdd0', '#2f5f9e', '#5b6167', '#d9a520']))); }
    }
  }
  // portals: a frame round the hole, the name on it
  for (const [s, dir] of [[s0, -1], [s1, 1]]) {
    const i = dir < 0 ? 0 : n - 1, wide = reach(i, -1) + reach(i, 1), p = R.P(s, 0), yaw = R.yaw(s), FR = rgb(cut ? '#e8eaeb' : '#4a4d52');
    chunks.add(p[0], p[2], L.plain, (g) => { g.box(p[0], p[1] + H - 0.1, p[2], yaw, wide + 2.6, cut ? 2.3 : 4.7, 1.2, FR, ''); for (const side of [-1, 1]) { const q = R.P(s, side * (reach(i, side) + 0.65)); g.box(q[0], q[1] - 0.5, q[2], yaw, 1.3, H + 0.6, 1.2, FR); } });
    if (!cut) continue;                                               // the logo above the road: chodov-places.js
    if (dir < 0) { hang(ctx, R, s, 0, H + 1.05, 3.9, boards.garage); for (const e of [-1, 1]) hang(ctx, R, s, e * 5.2, H + 1.05, 1.1, boards.low); } else hang(ctx, R, s, 0, H - 0.5, 1.7, boards.exit, ctx.signGeo, 1.2);
  }
  return [s0, s1];
}

/** The shortcut outside the building: road, kerbs, barriers, and the nose of the island where it leaves and joins the lap. */
function buildCutRoad(ctx) {
  const { track, street, detail, chunks, boards, own } = ctx, { start, end, fork, merge } = track.cut, T = track.lane(1), R = roadFrame(T), W = [1, 1, 1], RED = rgb('#c5281f'), WHITE = rgb('#f1efe8'), mats = { true: street.layer('road', 1), false: street.layer('lane', 1) }, open = (s, side) => track.openAt(s, side, 1), roofed = (s) => R.sample(s).zone === 'garage';
  const doors = [start, ...spans(start, end, 1e9, 1)[0].filter((s, i, a) => i && roofed(s) !== roofed(a[i - 1])), end];
  for (let i = 1; i < doors.length; i++) for (const ss of spans(doors[i - 1], doors[i], 70)) { const g = new Geo(); loft(g, R, ss, (s) => { const hw = R.sample(s).hw; return [[-hw, 0, W, 0], [0, 0, W, 0.5], [hw, 0, W, 1]]; }, { v: (s) => s / 12 }); street.add(g, mats[roofed((ss[0] + ss.at(-1)) / 2)], { order: -10.1 }); }
  const GUT = rgb('#8b8a88'), KERB = rgb('#b9b6ae'), PAVE = rgb('#a39c90'), g = new Geo();
  for (const side of [-1, 1]) for (const [a, b] of [[start, fork + 40], [merge - 90, end]]) for (const l of street.runs(spans(a, b, 1e9, 2.5)[0].filter((s) => !roofed(s)), side)) {
    const ok = l.filter((s) => !open(s, side)); if (ok.length < 2) continue;
    loft(g, R, ok, (s) => { const p = R.sample(s), at = R.at(s, side), c = p.curv * side, lim = (v) => (c > 0 ? Math.min(v, 0.9 / c) : v); return street.flip(side, [[p.hw - 0.02, 0, GUT], [at + 0.3, 0.02, GUT], [at + 0.32, 0.16, KERB], [lim(at + 2.6), 0.14, PAVE], [lim(at + 2.7), -0.5, PAVE]]); });
  }
  street.add(g, ctx.kerbs ??= own[own.push(new THREE.MeshLambertMaterial({ map: detail, vertexColors: true })) - 1]);
  for (const side of [-1, 1]) { let i = 0; for (let s = start; s < end - 2.2; s += 2.2, i++) if (!open(s + 1.1, side) && !roofed(s) && !roofed(s + 2.2)) { const c = i % 2 ? RED : WHITE; street.seg(s, s + 2.2, side, 0.32, 0, 0.42, 0.62, c, L.plain, 3, R); street.seg(s, s + 2.2, side, 0.34, 0.42, 0.46, 0.34, c, L.plain, 3, R); } }
  // the island nose: barrels, and a sign that shows the way in
  const M = roadFrame(track), q = R.P(fork + 3, -(R.at(fork + 3, -1) + 0.4)); for (let i = 0; i < 3; i++) chunks.add(q[0], q[2], L.plain, (g) => { const a = i * 2.1, x = q[0] + Math.cos(a) * 0.65, z = q[2] + Math.sin(a) * 0.65; g.tube([x, q[1] - 0.2, z], [x, q[1] + 0.5, z], 0.5, 0.5, 12, RED); g.tube([x, q[1] + 0.5, z], [x, q[1] + 0.95, z], 0.5, 0.5, 12, WHITE); g.tube([x, q[1] + 0.95, z], [x, q[1] + 0.96, z], 0.5, 0.02, 12, WHITE); });
  const y = q[1], yaw = M.yaw(fork) + Math.PI, POLE = rgb('#828a8e'); chunks.add(q[0], q[2], L.plain, (g) => { for (const e of [-1.5, 1.5]) g.box(q[0] + Math.cos(yaw) * e, y - 0.5, q[2] - Math.sin(yaw) * e, yaw, 0.14, 4.2, 0.14, POLE); });
  const nx = Math.sin(yaw) * 0.12, nz = Math.cos(yaw) * 0.12, cs = Math.cos(yaw), sn = -Math.sin(yaw), h = 2.1 / boards.garage.aspect, P = (a, b) => [q[0] + nx + cs * a, y + 3.2 + b, q[2] + nz + sn * a]; ctx.signGeo.quad(P(-2.1, -h), P(2.1, -h), P(2.1, h), P(-2.1, h), W, boards.garage.uv);
}

/**
 * The roundabout is driven round once: coming in, the way out and the way against the traffic are closed; coming past again, those are open and the
 * way in and a second round are closed. Physics gets that from s; here the matching barriers rise and sink with where the camera is on the lap.
 */
function buildGates({ track, street, atlas, root, own, town }) {
  const R = roadFrame(track), gates = [], ORANGE = rgb('#ff7a1a'), WHITE = rgb('#f4f2ea'), mat = new THREE.MeshBasicMaterial({ map: atlas.tex, vertexColors: true, side: THREE.DoubleSide }), u = atlas.extra.arrowDay.uv; own.push(mat);
  for (const side of [-1, 1]) {
    const runs = []; let run = null;
    for (let s = track.zones.mall.start; s < track.zones.mall.end; s += 2) if (track.openAt(s, side) === 2) { if (!run) runs.push(run = [s, s + 2]); else run[1] = s + 2; } else run = null;
    for (const [a, b] of runs) {
      const into = new Chunks(1e6), arrows = new Geo(), group = new THREE.Group(), n = Math.max(1, Math.round((b - a) / 1.6));
      for (let i = 0; i < n; i++) { const c = i % 2 ? ORANGE : WHITE, s = a + (b - a) * i / n, e = a + (b - a) * (i + 1) / n; street.seg(s, e, side, 0.3, -0.2, 0.75, 0.6, c, L.plain, 3, R, into); street.seg(s, e, side, 0.3, 0.55, 0.45, 0.3, c, L.plain, 3, R, into); }
      for (let s = a + 3; s < b - 1; s += 7) { // arrows along the way that is open
        const q = R.P(s, side * (R.at(s, side) + 0.1)), p = R.sample(s), c = side * 0.35, tx = p.tx * Math.cos(c) - p.tz * Math.sin(c), tz = p.tz * Math.cos(c) + p.tx * Math.sin(c), P = (l, y) => [q[0] + tx * l, q[1] + y, q[2] + tz * l], right = side < 0;
        arrows.quad(P(-0.8, 1.05), P(0.8, 1.05), P(0.8, 2.65), P(-0.8, 2.65), [0.9, 0.9, 0.9], right ? u : [u[0], u[1], u[2], u[3]]);
      }
      into.meshes(town, group, false); const m = new THREE.Mesh(arrows.build(), mat); group.add(m); group.traverse((o) => { o.matrixAutoUpdate = true; }); root.add(group); gates.push({ a, b, group });
    }
  }
  return (s) => { for (const g of gates) { const ahead = track.delta(s, g.a), behind = track.delta(g.b, s), up = Math.min(1 - smooth(110, 150, ahead), 1 - smooth(8, 24, behind)); g.group.visible = up > 0.01; g.group.position.y = (up - 1) * 3; g.group.updateMatrixWorld(true); } };
}

/** The middle of the roundabout: a ring of flowers and, of course, a spare wheel. */
function buildIsland({ track, land, chunks, boards, signGeo }) {
  const [x, z] = track.ring, y = land.height(x, z), TYRE = rgb('#232427'), RIM = rgb('#c4c8cb'), HUB = rgb('#8a9095'), ST = rgb('#c9c0ad'), a = 0.35, dx = Math.sin(a), dz = Math.cos(a), T = (d) => [x + dx * d, y + 7.2, z + dz * d];
  chunks.add(x, z, L.plain, (g) => {
    g.tube([x, y - 0.5, z], [x, y + 0.9, z], 7.5, 7, 28, ST); g.tube([x, y + 0.9, z], [x, y + 0.92, z], 7, 0.05, 28, ST);
    for (const [d0, r0, d1, r1, c] of [[-1.5, 5.6, -1.1, 6.3, TYRE], [-1.1, 6.3, 1.1, 6.3, TYRE], [1.1, 6.3, 1.5, 5.6, TYRE]]) g.tube(T(d0), T(d1), r0, r1, 40, c);
    for (const e of [-1, 1]) { const ring = (d0, r0, d1, r1, c) => g.tube(T(e > 0 ? d0 : d0 * -1), T(e > 0 ? d1 : d1 * -1), r0, r1, 40, c); ring(1.5, 5.6, 1.35, 4, TYRE); ring(1.35, 4, 1.1, 3.6, RIM); ring(1.1, 3.6, 0.8, 1.3, HUB); ring(0.8, 1.3, 1.2, 1.1, RIM); ring(1.2, 1.1, 1.22, 0.05, RIM); }
    for (let i = 0; i < 5; i++) for (const e of [-1, 1]) { const f = i / 5 * 6.283, c = Math.cos(f), s = Math.sin(f), o = T(e * 1.05); g.box(o[0] + dz * c * 2.4, o[1] + s * 2.4 - 0.4, o[2] - dx * c * 2.4, a, 0.8, 0.8, 0.5, RIM, ''); }
  });
  chunks.add(x, z, L.hedge, (g) => { for (let i = 0; i < 60; i++) { const f = i / 60 * 6.283; g.box(x + Math.cos(f) * 14, land.height(x + Math.cos(f) * 14, z + Math.sin(f) * 14) - 0.1, z + Math.sin(f) * 14, f, 1.3, 0.6, 1.5, rgb(['#e8c51c', '#d8452e', '#f3f0e6', '#a44fb0'][i % 4])); } }, 1.5);
  for (let i = 0; i < 6; i++) { // boards that face the traffic
    const f = i / 6 * 6.283 + 0.4, r = track.ring[2] - 14, bx = x + Math.sin(f) * r, bz = z + Math.cos(f) * r, by = land.height(bx, bz), yaw = f - 0.75, cs = Math.cos(yaw), sn = -Math.sin(yaw), h = 2 / boards.round.aspect, nx = Math.sin(yaw) * 0.1, nz = Math.cos(yaw) * 0.1, P = (u, v) => [bx + nx + cs * u, by + 2.3 + v, bz + nz + sn * u];
    signGeo.quad(P(-2, -h), P(2, -h), P(2, h), P(-2, h), [1, 1, 1], boards.round.uv); chunks.add(bx, bz, L.plain, (g) => { g.box(bx, by + 2.3 - h, bz, yaw, 4, h * 2, 0.08, HUB); for (const e of [-1.4, 1.4]) g.box(bx + cs * e, by - 0.5, bz + sn * e, yaw, 0.12, 2.6, 0.12, HUB); });
  }
}

/** The entrance to the metro and the bus stop the lap starts from. */
function buildStops({ track, land, chunks, boards, signGeo }) {
  const R = land.R, GLASS = rgb('#a9c6d2'), STEEL = rgb('#59636b'), ROOF = rgb('#e6e9ea'), RED = rgb('#c8102e');
  const shelter = (s, side, out, len, deep, high, board) => {
    const mid = R.P(s, side * (R.at(s, side) + out + deep / 2)), yaw = R.yaw(s), y = land.height(mid[0], mid[2]) + 0.1, cs = Math.cos(yaw), sn = Math.sin(yaw), P = (l, d) => [mid[0] + sn * l - side * cs * d, mid[2] + cs * l + side * sn * d];   // l along the road, d away from it
    chunks.add(mid[0], mid[2], L.plain, (g) => { g.box(mid[0], y - 0.4, mid[2], yaw, deep + 0.6, 0.5, len + 0.6, ROOF); g.box(mid[0], y + high, mid[2], yaw, deep + 1, 0.25, len + 1, ROOF, ''); for (const l of [-1, 1]) for (const d of [-1, 1]) { const p = P(l * len / 2, d * deep / 2); g.box(p[0], y, p[1], yaw, 0.14, high, 0.14, STEEL); } const b = P(0, deep / 2); g.box(b[0], y + 0.3, b[1], yaw, 0.06, high - 0.6, len, GLASS, ''); g.box(...((p) => [p[0], y + high - 0.75, p[1]])(P(0, -deep / 2 - 0.35)), yaw, 0.12, 1.0, Math.min(len, 6.4), RED, ''); });
    const h = 0.72, half = h * board.aspect, f = P(0, -deep / 2 - 0.5), Q = (l, v) => [f[0] + sn * l, y + high - 0.25 + v, f[1] + cs * l], [A, B] = side > 0 ? [-half, half] : [half, -half]; signGeo.quad(Q(A, -h), Q(B, -h), Q(B, h), Q(A, h), [1, 1, 1], board.uv);
  };
  shelter(track.zoneAt('metro', 0.42), -1, 5, 16, 7, 4.4, boards.metro); shelter(8, -1, 4.6, 9, 2, 2.7, boards.stop);
}
