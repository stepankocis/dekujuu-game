// The lap itself: road, kerbs, barriers and fences, lamps, signs, parked cars. How each zone looks is its style in the map's spec (../town.js).
import * as THREE from 'three';
import { Geo, rgb, mix3, noise, fbm, rng } from '../util.js';
import { litMaterial } from '../materials.js';
import { loft, spans, buildRamps, buildPads, startDecals, buildGantry } from '../road.js';
import { ROAD_TILE } from '../textures.js';
import { L, streetTexture, pavingTexture } from './textures.js';

const CHALK = rgb('#f1efe9'), BRICK = rgb('#a5573f'), W = [1, 1, 1], RED = rgb('#c5281f'), WHITE = rgb('#f1efe8'), STEEL = rgb('#aab0b4'), WOOD = rgb('#8a6a48'), POLE = rgb('#828a8e');

export function buildStreet(land, group, chunks, detail, atlas, decals, boards, signGeo, glow, mask) {
  const { track, R, data, spec } = land, Z = track.zones, styled = (k) => Object.keys(Z).filter((z) => spec.style[z] === k), open = (s, side, out = 0) => !!track.openAt?.(s, side, 0, out), LEN = track.length, own = [], r = rng(1938), range = (z) => [Z[z].start, Z[z].end < Z[z].start ? Z[z].end + LEN : Z[z].end], zone = (s) => R.sample(s).zone;
  const add = (g, mat, { order = 0, shadow = true, cast = false } = {}) => { const m = new THREE.Mesh(g.build(), mat); m.receiveShadow = shadow; m.castShadow = cast; m.renderOrder = order; m.matrixAutoUpdate = false; group.add(m); };
  const w0 = atlas.extra.white.uv, wu = (w0[0] + w0[2]) / 2, wv = (w0[1] + w0[3]) / 2;

  // ---- surface
  const SURFACE = { town: 'street', pond: 'lane', rim: 'road', field: 'dirt', village: 'lane', forest: 'road', hall: 'road' }, mats = {}; for (const k of ['street', 'lane', 'road', 'dirt']) { const t = streetTexture(k); mats[k] = litMaterial({ map: t }); own.push(t, mats[k]); }
  const v = (s) => s / LEN * Math.round(LEN / ROAD_TILE), surf = (s) => { const hw = R.sample(s).hw; return [[-hw, 0, W, 0], [0, 0, W, 0.5], [hw, 0, W, 1]]; };
  // where the lap comes past a second time its surface lies on top of the first; the shortcut's lies below both
  const twice = track.ring ? track.project(track.ring[0], track.ring[1] - track.ring[2], (Z[track.ring[3]].start + Z[track.ring[3]].end) / 2).s : 1e9, layer = (k, off) => { const m = litMaterial({ map: mats[k].map, polygonOffset: true, polygonOffsetFactor: off, polygonOffsetUnits: off * 2 }); own.push(m); return m; };
  for (const z in Z) for (const ss of spans(...range(z), 70)) { const g = new Geo(); loft(g, R, ss, surf, { v }); const over = z === track.ring?.[3] && ss[0] > twice; add(g, over ? (mats.over ??= layer(SURFACE[spec.style[z]], -1)) : mats[SURFACE[spec.style[z]]], { order: over ? -9.9 : -10 }); }

  // ---- strips beside the road: kerb and pavement in the village, sand and grass outside it
  const ground = litMaterial({ map: detail }); own.push(ground);
  const KERB = rgb('#b9b6ae'), GUT = rgb('#8b8a88'), GRIT = rgb('#a89f8c'), SAND = rgb('#c2a878'), SAND2 = rgb('#a98f60'), GRASS = rgb('#7e8150'), GRASS2 = rgb('#676f42');
  const lim = (s, side, lat) => { const c = R.sample(s).curv * side; return c > 0 ? Math.min(lat, 0.9 / c) : lat; }, flip = (side, o) => (side > 0 ? o : o.map(([l, y, c]) => [-l, y, c]).reverse());
  const STRIPS = { town: 5, village: 7, pond: 5, rim: 7, field: 7, forest: 7, hall: 3 };
  const strip = (side, z) => (s) => {
    if (open(s, side)) return flip(side, [0, 1, 2, 3, 4, 5, 6].slice(0, STRIPS[z]).map(() => [R.sample(s).hw - 0.05, -0.3, GRIT])); // the road carries on here
    const p = R.sample(s), hw = p.hw, at = R.at(s, side), n = noise(p.x * 0.09, p.z * 0.09), g = mix3(GRASS2, GRASS, fbm(p.x * 0.05, p.z * 0.05)); let o;
    if (z === 'rim' && side < 0) o = [[hw - 0.05, 0, SAND], [hw + 0.8, 0.02, SAND2], [hw + 1.66, -0.03, SAND2]];
    else if (z === 'town') o = [[hw - 0.02, 0, GUT], [at + 0.3, 0.02, GUT], [at + 0.32, 0.17, KERB], [at + 0.62, 0.18, KERB], [at + 0.64, 0.17, KERB]];
    else if (z === 'village') o = [[hw - 0.05, 0, GRIT], [hw + 0.35 + n * 0.5, 0.02, GRIT], [hw + 0.8 + n * 0.4, 0.05, mix3(GRIT, g, 0.7)], [at + 0.3, 0.08, g], [at + 1.6, 0.1, g], [at + 3, -0.12, g], [at + 3.2, -0.6, g]];
    else if (z === 'hall') o = [[hw - 0.05, 0, GUT], [at, 0.02, GUT], [at + 0.5, 0.02, GUT]];
    else if (z === 'pond') o = [[hw - 0.05, 0, SAND2], [hw + 1.2, 0.03, SAND2], [at + 1.6, 0.05, g], [at + 4.5, -0.15, g], [at + 5, -0.7, g]];
    else { const f = z === 'field'; o = [[hw - 0.05, 0, f ? SAND2 : SAND], [hw + 0.7 + n * 1.2, 0.04, SAND2], [hw + 1.8 + n * 1.6, 0.06, mix3(SAND2, g, 0.8)], [at, f ? 0.14 : 0.3, g], [at + 3, f ? 0.05 : 1 + n * 1.1, g], [at + 6.5, f ? -0.2 : 0.3, g], [at + 7.5, -0.9, g]]; }
    const cut = side < 0 && s > land.s0 - 1 && s < land.s1 + 4 ? at + 0.3 : 99; // nothing sticks out over the cliff
    return flip(side, o.map((q) => [Math.min(cut, lim(s, side, q[0])), q[0] > cut ? -0.06 : q[1], q[2]]));
  };
  for (const z in Z) for (const side of [-1, 1]) for (const ss of spans(...range(z), 90, 2.5)) { const g = new Geo(); loft(g, R, ss, strip(side, spec.style[z])); add(g, ground); }
  // pavements: granite setts where the map says so, grey blocks everywhere else
  const setts = (s) => !!spec.setts?.(((s % LEN) + LEN) % LEN / LEN);
  const runs = (l, side) => { const out = [[]]; for (const s of l) if (open(s, side, 3)) { if (out.at(-1).length) out.push([]); } else out.at(-1).push(s); return out; };
  for (const k of ['setts', 'pavers']) { const t = pavingTexture(k), M = k === 'setts' ? 2.4 : 1.7; mats[k] = litMaterial({ map: t }); own.push(t, mats[k]); for (const z of styled('town')) for (const side of [-1, 1]) for (const ss of spans(...range(z), 90, 2.5)) for (const l of runs(ss.filter((s, i) => setts((ss[Math.min(i, ss.length - 2)] + ss[Math.min(i, ss.length - 2) + 1]) / 2) === (k === 'setts') || (i && setts((ss[i - 1] + s) / 2) === (k === 'setts'))), side)) { if (l.length < 2) continue; const g = new Geo(); loft(g, R, l, (s) => { const at = R.at(s, side); return flip(side, [[at + 0.63, 0.172, W], [at + 2.4, 0.165, W], [at + 4.2, 0.15, W], [at + 4.3, -0.5, W]].map(([l, y, c]) => [lim(s, side, l), y, c])).map(([l, y, c]) => [l, y, c, l / M]); }, { v: (s) => s / M }); add(g, mats[k]); } }

  // ---- barriers. Every solid edge looks solid.
  const seg = (s0, s1, side, off, y0, h, d, col, layer, scale = 3, R = land.R, into = chunks) => { // one straight piece between two points of the edge
    const a = R.P(s0, side * (R.at(s0, side) + off)), b = R.P(s1, side * (R.at(s1, side) + off)), ya = a[1] - R.ramp(s0), yb = b[1] - R.ramp(s1), dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz) + 0.06;
    into.add(a[0], a[2], layer, (g) => { const k = g.count; g.box((a[0] + b[0]) / 2, 0, (a[2] + b[2]) / 2, Math.atan2(dx, dz), d, h, len, col); for (let i = k; i < g.count; i++) { const f = ((g.p[i * 3] - a[0]) * dx + (g.p[i * 3 + 2] - a[2]) * dz) / (dx * dx + dz * dz); g.p[i * 3 + 1] += ya + (yb - ya) * f + y0; } }, scale);
  };
  const run = (z, step, side, f) => { const [a, b] = range(z), n = Math.round((b - a) / step); for (let i = 0; i < n; i++) if (!open(a + (b - a) * (i + 0.5) / n, side)) f(a + (b - a) * i / n, a + (b - a) * (i + 1) / n, i); };
  for (const side of [-1, 1]) {
    // race barriers in the bends and by the start, clipped hedges on the straights, and the white wall of the chateau
    for (const z of styled('town')) run(z, 2.2, side, (a, b, i) => {
      const p = R.sample(a), s = a % LEN, bend = [-14, -7, 0, 7, 14].some((d) => Math.abs(R.sample(a + d).curv) > 1 / 80);
      if (spec.whiteWall?.(p, side, s)) { seg(a, b, side, 0.5, 0, 2.1, 0.5, CHALK, L.plain); seg(a, b, side, 0.5, 2.1, 0.13, 0.66, BRICK, L.planks, 1.2); return; }
      if (!bend && s > 40 && s < LEN - 60 && i % 23 > 1) { seg(a, b, side, 0.62, 0, 0.95 + (i % 3) * 0.02, 0.9, rgb('#66803f', 0.94 + (i % 5) * 0.03), L.hedge, 2); return; }
      const c = i % 2 ? RED : WHITE; seg(a, b, side, 0.32, 0, 0.42, 0.62, c, L.plain); seg(a, b, side, 0.34, 0.42, 0.46, 0.34, c, L.plain);
    });
    // gardens: a new fence every few houses, as they are along V Úvozu and Družstevní
    let kind = 0, left = 0, col = W; const FENCE = ['#5a4030', '#6b4a34', '#8a6a4c', '#4a3a30'].map((h) => rgb(h)), SHEET = ['#6f8288', '#7d8a82', '#8d9294'].map((h) => rgb(h)), STONE = ['#e5dccb', '#cfc3ad', '#d9d2c4'].map((h) => rgb(h)), CAP = rgb('#4d4a4a'), IRON = rgb('#3b4247');
    for (const z of styled('village')) run(z, 2.6, side, (a, b) => {
      if (left-- <= 0) { left = 6 + r() * 9 | 0; const q = r(); kind = q < 0.36 ? 1 : q < 0.7 ? 0 : q < 0.82 ? 2 : q < 0.92 ? 3 : 4; col = kind === 1 ? rgb(r.pick(['#62803a', '#718a3e', '#55733a']), r.range(0.9, 1.15)) : kind === 2 ? r.pick(SHEET) : r.pick(FENCE); }
      if (kind === 1) { seg(a, b, side, 0.55, 0, 1.5, 0.95, col, L.hedge, 2.2); return; }
      if (kind === 2) { seg(a, b, side, 0.3, 0, 1.55, 0.08, col, L.planks, 1.5); return; }                                       // old sheet metal
      if (kind === 4) { seg(a, b, side, 0.3, 0, 1.3, 0.34, CHALK, L.plain); seg(a, b, side, 0.3, 1.3, 0.1, 0.46, BRICK, L.planks, 1.2); return; }
      seg(a, b, side, 0.3, 0, 0.5, 0.4, STONE[1], L.stone, 1.6);                                                                 // rubble plinth
      if (kind === 0) for (const y of [0.56, 0.82, 1.08]) seg(a, b, side, 0.3, y, 0.2, 0.06, col, L.planks, 1.6); else { for (const y of [0.62, 1.26]) seg(a, b, side, 0.3, y, 0.06, 0.05, IRON, L.plain); for (let k = 0; k < 9; k++) { const s = a + (b - a) * k / 9, q = R.P(s, side * (R.at(s, side) + 0.3)); chunks.add(q[0], q[2], L.plain, (g) => g.box(q[0], q[1] - R.ramp(s) + 0.5, q[2], R.yaw(s), 0.05, 0.98, 0.05, IRON, 'dt')); } }
      if (left % 2) return; const q = R.P(a, side * (R.at(a, side) + 0.3)); chunks.add(q[0], q[2], L.stone, (g) => g.box(q[0], q[1] - R.ramp(a), q[2], R.yaw(a), 0.46, 1.42, 0.46, STONE[0]), 1.4); chunks.add(q[0], q[2], L.plain, (g) => g.box(q[0], q[1] - R.ramp(a) + 1.42, q[2], R.yaw(a), 0.58, 0.09, 0.58, CAP));
    });
    for (const z of styled('pond')) run(z, 3, side, (a, b) => { seg(a, b, side, 0.1, 0.42, 0.34, 0.1, STEEL, L.plain); const q = R.P(a, side * (R.at(a, side) + 0.24)); chunks.add(q[0], q[2], L.plain, (g) => g.box(q[0], q[1] - 0.2, q[2], R.yaw(a), 0.14, 0.98, 0.14, STEEL)); });
    for (const z of styled('field')) run(z, 5, side, (a, b) => { const o = 0.7, q = R.P(a, side * (R.at(a, side) + o)); chunks.add(q[0], q[2], L.planks, (g) => g.tube([q[0], q[1] - R.ramp(a) - 0.4, q[2]], [q[0], q[1] - R.ramp(a) + 1.15, q[2]], 0.09, 0.08, 6, WOOD)); for (const y of [0.45, 0.92]) seg(a, b, side, o, y, 0.13, 0.06, WOOD, L.planks); });
  }
  // the valley road: guard rail where the slope is only starting, then posts, then whatever is left of them
  for (const z of styled('rim')) { const [a, b] = range(z); let k = 0; for (let s = a + 3; s < b - 3; s += 6, k++) { if (r() < 0.14) continue; const q = R.P(s, -(R.at(s, -1) - 0.1), -0.3), e = r.range(-0.24, 0.24); chunks.add(q[0], q[2], L.plain, (g) => { g.tube([q[0], q[1], q[2]], [q[0] + e, q[1] + 0.95, q[2] + e * 0.5], 0.1, 0.09, 6, WHITE); g.tube([q[0] + e, q[1] + 0.95, q[2] + e * 0.5], [q[0] + e * 1.2, q[1] + 1.15, q[2] + e * 0.6], 0.115, 0.1, 6, RED); }); }
    run(z, 3.2, 1, (s0, s1, i) => { if (i % 9 < 7) seg(s0, s1, 1, 0.75, 0.25, 1.5, 1.1, rgb('#5f7a3c', 0.9 + (i % 5) * 0.05), L.hedge, 2.2); }); }

  // ---- ramps, pads, start
  own.push(...buildRamps(track, R, decals, [wu, wv], () => ({ day: true, group, glow })), buildPads(track, R, () => group));
  const { geo, decal } = startDecals(track, R, decals), dl = litMaterial({ map: decals.tex, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }); own.push(dl);
  for (const [z, f] of spec.zebra) decal(track.zoneAt(z, f), 2.8, decals.uv.zebra, -8, 8, [0.95, 0.95, 0.95]);
  add(geo, dl, { order: -9.5 });
  const metal = new Geo(); buildGantry(R, atlas, metal, glow, [wu, wv]); chunks.add(...track.pts.slice(0, 1).flatMap((p) => [p.x, p.z]), L.plain, (g) => { const k = g.count; for (const n of ['p', 'n', 'u', 'c']) for (const x of metal[n]) g[n].push(x); for (const i of metal.i) g.i.push(k + i); });

  // ---- signs on posts
  const board = (s, side, sp, half, up, geo2 = signGeo, k = 1, turn = 0.25, out = 1.7) => {
    const q = R.P(s, side * (R.at(s, side) + out)), y = q[1] - R.ramp(s), yaw = R.yaw(s) + Math.PI + side * turn, nx = Math.sin(yaw), nz = Math.cos(yaw), cs = Math.cos(yaw), sn = -Math.sin(yaw), h = half / sp.aspect, cx = q[0] + nx * 0.1, cz = q[2] + nz * 0.1, P = (a, b) => [cx + cs * a, y + up + b, cz + sn * a];
    geo2.quad(P(-half, -h), P(half, -h), P(half, h), P(-half, h), [k, k, k], sp.uv);
    chunks.add(q[0], q[2], L.plain, (g) => { g.box(q[0] - nx * 0.02, y + up - h, q[2] - nz * 0.02, yaw, half * 2, h * 2, 0.06, POLE); for (const e of half > 1.4 ? [-half * 0.7, half * 0.7] : [0]) { const b = P(e, 0); g.box(b[0] - nx * 0.18, y - 0.6, b[2] - nz * 0.18, yaw, 0.12, up + h + 0.6, 0.12, POLE); } });
  };
  for (const [name, f] of data.streets) for (const side of [-1, 1]) if (!open(f * LEN + 14, side, 2)) board(f * LEN + 14, side, boards.street[name], 1.35, 2.9);
  spec.boards(board, { boards, track, Z, glow, signGeo, noBrakes: { uv: atlas.extra.noBrakes.uv, aspect: atlas.extra.noBrakes.aspect } });
  let last = -99; // arrow boards outside tight bends
  for (let s = 0; s < LEN; s += 2) {
    const p = R.sample(s); if (Math.abs(p.curv) < 1 / 55 || s - last < 9) continue; const side = p.curv > 0 ? -1 : 1; if (track.edge(s, side).type === 'cliff' || open(s, side, 2) || spec.style[p.zone] === 'hall') continue; last = s;
    const u = atlas.extra.arrowDay.uv; board(s, side, { uv: p.curv > 0 ? u : [u[2], u[1], u[0], u[3]], aspect: 1 }, 0.95, 1.9, glow, 0.85, 0.35, spec.style[p.zone] === 'field' ? 1.4 : 1);
  }

  // ---- lamps and parked cars
  let n = 0; const LAMP = rgb('#e9efe9');
  for (const z of [...styled('town'), ...styled('village'), ...styled('pond')]) for (let [s, e] = range(z), i = 0; s < e; s += 31, i++) {
    const side = i % 2 ? 1 : -1; if (open(s, side, 3)) continue; const at = R.at(s, side) + 1.5, b = R.P(s, side * at), y = b[1] - R.ramp(s), t = [b[0], y + 6.6, b[2]], q = R.P(s, side * (at - 1.6)), a = [q[0], y + 6.9, q[2]];
    chunks.add(b[0], b[2], L.plain, (g) => { g.tube([b[0], y - 0.4, b[2]], t, 0.1, 0.07, 6, POLE); g.tube(t, a, 0.06, 0.05, 5, POLE); g.box(a[0], a[1] - 0.1, a[2], R.yaw(s), 0.34, 0.12, 0.7, LAMP, ''); });
  }
  const PAINT = ['#e9e9e6', '#e9e9e6', '#26282b', '#8b9298', '#b3262b', '#c9cdd0', '#3a3f45', '#2f5f9e', '#5b6167'].map((h) => rgb(h)), GLASS = rgb('#2c3840'), TYRE = rgb('#1b1b1d'), LIGHT = rgb('#f6f2da');
  const car = (x, y, z, yaw, col) => chunks.add(x, z, L.plain, (g) => {
    const s = Math.sin(yaw), c = Math.cos(yaw), P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c], box = (lx, ly, lz, w, h, d, k, top) => { const q = P(lx, ly, lz); g.box(q[0], q[1], q[2], yaw, w, h, d, k, '', top); };
    box(0, 0.32, 0, 1.76, 0.56, 4.2, col); const lo = 0.88, hi = 1.45, a = [[-0.8, -1.75], [0.8, -1.75], [0.8, 0.95], [-0.8, 0.95]], b = [[-0.66, -1.4], [0.66, -1.4], [0.66, 0.2], [-0.66, 0.2]];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; g.quad(P(a[j][0], lo, a[j][1]), P(a[i][0], lo, a[i][1]), P(b[i][0], hi, b[i][1]), P(b[j][0], hi, b[j][1]), GLASS); } g.quad(P(b[3][0], hi, b[3][1]), P(b[2][0], hi, b[2][1]), P(b[1][0], hi, b[1][1]), P(b[0][0], hi, b[0][1]), col);
    for (const lx of [-0.8, 0.8]) for (const lz of [-1.3, 1.3]) { const p = P(lx - 0.1, 0.33, lz), q = P(lx + 0.1, 0.33, lz); g.tube(p, q, 0.33, 0.33, 9, TYRE); const e = P(lx + Math.sign(lx) * 0.105, 0.33, lz), f = P(lx + Math.sign(lx) * 0.06, 0.33, lz); g.tube(f, e, 0.33, 0.02, 9, STEEL); }
    for (const lx of [-0.62, 0.62]) { box(lx, 0.58, 2.06, 0.36, 0.17, 0.12, LIGHT); box(lx, 0.6, -2.06, 0.34, 0.16, 0.12, RED); }
  });
  for (const z of [...styled('town'), ...styled('village')]) for (let [s, e] = range(z); s < e; s += r.range(9, 26)) for (const side of [-1, 1]) {
    if (r() < 0.45 || open(s, side, 4)) continue; const at = R.at(s, side) + (spec.style[z] === 'town' ? 3 : 2.2), q = R.P(s, side * at); if (mask.blocked(q[0], q[2], 2) || Math.abs(R.sample(s).curv) > 1 / 60) continue;
    if (land.data.streets.some(([, f]) => Math.abs(track.delta(f * LEN + 14, s)) < 4)) continue; car(q[0], q[1] - R.ramp(s) + 0.16, q[2], R.yaw(s) + (r() < 0.5 ? 0 : Math.PI), r.pick(PAINT)); n++;
  }

  return { cars: n, car, seg, board, mats, layer, runs, flip, add, dispose() { own.forEach((o) => o.dispose()); } };
}
