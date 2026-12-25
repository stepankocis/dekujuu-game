import test from 'node:test';
import assert from 'node:assert/strict';
import { packKarts, unpackKarts, Interpolator } from '../src/snapshot.js';
import { createTrack } from '../src/track.js';

const track = createTrack(), L = track.length;
const near = (a, b, e, msg) => assert.ok(Math.abs(a - b) <= e, `${msg || ''} ${a} vs ${b} (max ${e})`);
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function seeded(a) { return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const base = () => ({ id: 0, kind: 'hero', owner: 'p2', local: true, x: 0, y: 0, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, speed: 0, steer: 0, s: 0, lateral: 0, lap: 1,
  grounded: true, drift: 0, driftLevel: 0, driftCharge: 0, boostT: 0, spinT: 0, paintT: 0, shieldT: 0, invulnT: 0, wreckT: 0, itemRollT: 0, hopY: 0, pitch: 0, roll: 0,
  falling: false, finished: false, finishTime: 0, armor: 0, item: null, progress: 0, points: 0, wrecks: 0, jeepWrecks: 0 });
const SPEED = 38;
/** A kart that laps the real track at constant speed, weaving. */
function truth(t) {
  const d = 300 + SPEED * t, s = d % L, w = (u) => { const at = (300 + SPEED * u) % L, p = track.place(at, 3 * Math.sin(u)); p.y -= track.rampHeight(at); return p; };
  const p = w(t), a = w(t - 0.01), b = w(t + 0.01);
  const vx = (b.x - a.x) / 0.02, vz = (b.z - a.z) / 0.02, vy = (b.y - a.y) / 0.02;
  return { ...base(), x: p.x, y: p.y, z: p.z, vx, vy, vz, yaw: Math.atan2(vx, vz), speed: SPEED, s, lap: 1 + Math.floor(d / L), lateral: 3 * Math.sin(t) };
}
const remote = (extra) => ({ ...base(), local: false, ...extra });

test('pack / unpack keeps every field within its resolution', () => {
  const rnd = seeded(1), r = (a, b) => a + rnd() * (b - a);
  for (let n = 0; n < 300; n++) {
    const k = { ...base(), id: Math.floor(r(0, 256)), x: r(-800, 800), y: r(-30, 60), z: r(-800, 800), yaw: r(-20, 20), vx: r(-60, 60), vy: r(-60, 60), vz: r(-60, 60),
      speed: r(-20, 70), steer: r(-1, 1), s: r(0, L), lateral: r(-30, 30), lap: Math.floor(r(-1, 9)), grounded: rnd() < 0.5, drift: Math.floor(r(-1, 2)),
      driftLevel: Math.floor(r(0, 4)), falling: rnd() < 0.5, finished: rnd() < 0.5, finishTime: r(0, 400), boostT: r(0, 4), wreckT: r(0, 2.6), shieldT: 0.001,
      armor: Math.floor(r(0, 101)), item: 'horn', points: 1234, wrecks: 7, jeepWrecks: 3, hopY: 0.5, pitch: 0.2, roll: -0.2, runawayT: r(0, 6.5) };
    const { t, karts: [o] } = unpackKarts(packKarts([k], 1234.5678));
    assert.equal(t, 1234.5678);
    for (const [f, e] of Object.entries({ x: 0.0126, y: 0.0051, z: 0.0126, vx: 0.0051, vy: 0.0051, vz: 0.0051, speed: 0.0051, steer: 0.005, s: 0.026, lateral: 0.0051,
      boostT: 0.0201, runawayT: 0.0401, wreckT: 0.0201, hopY: 0.006, pitch: 0.007, roll: 0.007, finishTime: 0.001 })) near(o[f], k[f], e, f);
    near(angle(o.yaw - k.yaw), 0, 0.0001, 'yaw');
    for (const f of ['id', 'lap', 'grounded', 'drift', 'driftLevel', 'falling', 'finished', 'armor', 'item', 'points', 'wrecks', 'jeepWrecks']) assert.equal(o[f], k[f], f);
    assert.ok(o.shieldT > 0, 'an active timer never packs to 0');
  }
});

test('the whole track fits the position range; packet is small', () => {
  for (const p of track.pts) { const o = unpackKarts(packKarts([{ ...base(), x: p.x, z: p.z }], 1)).karts[0]; near(o.x, p.x, 0.0126); near(o.z, p.z, 0.0126); }
  const buf = packKarts(Array.from({ length: 8 }, (_, id) => ({ ...base(), id })), 1);
  assert.equal(buf.byteLength, 378);
});

test('skips remote karts, refuses bad ids, survives NaN and missing fields', () => {
  assert.equal(unpackKarts(packKarts([base(), { ...base(), id: 1, local: false }], 1)).karts.length, 1);
  assert.throws(() => packKarts([{ ...base(), id: 'a' }], 1), RangeError);
  assert.throws(() => packKarts([{ ...base(), id: 256 }], 1), RangeError);
  const o = unpackKarts(packKarts([{ id: 3, x: NaN, y: Infinity }], 1)).karts[0];
  assert.equal(o.x, 0); assert.equal(o.y, 0); assert.equal(o.item, null);
});

test('malformed buffers are rejected without throwing', () => {
  const good = new Uint8Array(packKarts([base()], 5)), I = new Interpolator(L), rnd = seeded(2);
  const bad = [null, undefined, 'x', 5, {}, [], new ArrayBuffer(0), new ArrayBuffer(9), good.slice(0, -1), new Uint8Array([...good, 0]), Uint8Array.from(good, (v, i) => (i === 0 ? 9 : v)), Uint8Array.from(good, (v, i) => (i === 1 ? 255 : v))];
  for (const b of bad) { assert.equal(unpackKarts(b), null); assert.equal(I.push('p2', b, 5), false); }
  assert.equal(I.push('p2', packKarts([base()], NaN), 5), false);
  assert.equal(I.push('p2', packKarts([base()], 9999), 5), false, 'absurd timestamp');
  const k = remote();
  for (let i = 0; i < 3000; i++) {
    I.push('p2', Uint8Array.from(good, (v, j) => (j > 9 || j === 1 || rnd() < 0.9 ? (rnd() < 0.3 && j > 9 ? rnd() * 256 : v) : rnd() * 256)), 5);
    I.apply([k], 5 + i / 60);
    for (const f of ['x', 'y', 'z', 'yaw', 'speed', 's', 'progress', 'wreckT', 'finishTime']) assert.ok(Number.isFinite(k[f]), f);
  }
});

/** Play 12 s of driving through a simulated network; returns worst errors against the truth at the played time. */
function simulate({ latency, jitter, loss, dup = 0, seed = 3 }) {
  const rnd = seeded(seed), I = new Interpolator(L), k = remote(), wire = [];
  let pos = 0, yaw = 0, step = 0, prev = null, sum = 0, n = 0, back = 0;
  for (let f = 0; f < 60 * 14; f++) {
    const now = 100 + f / 60;
    if (f % 3 === 0) {
      const buf = packKarts([truth(now - 100)], now);
      for (let c = rnd() < dup ? 2 : 1; c--;) if (rnd() >= loss) wire.push({ at: now + latency + rnd() * jitter, buf });
    }
    for (let i = wire.length; i--;) if (wire[i].at <= now) { I.push('p2', wire[i].buf, now); wire.splice(i, 1); }
    I.apply([k], now);
    if (f > 120) {
      const w = truth(now - 100 - I.delayOf('p2')), e = Math.hypot(k.x - w.x, k.y - w.y, k.z - w.z);
      pos = Math.max(pos, e); sum += e; n++; yaw = Math.max(yaw, Math.abs(angle(k.yaw - w.yaw)));
      if (prev) { step = Math.max(step, Math.abs(Math.hypot(k.x - prev.x, k.z - prev.z) * 60 - SPEED)); back = Math.max(back, prev.progress - k.progress); }
      near(k.progress, k.lap * L + k.s, 0.01, 'progress');
    }
    prev = { ...k };
  }
  return { pos, mean: sum / n, yaw, step, back, delay: I.delayOf('p2') };
}

test('perfect network: tracks the truth closely, 110 ms behind', () => {
  const r = simulate({ latency: 0.02, jitter: 0, loss: 0 });
  assert.ok(r.pos < 0.08 && r.yaw < 0.05 && r.back === 0, JSON.stringify(r)); near(r.delay, 0.11, 0.001);
});
test('jitter, loss, reordering and duplicates stay smooth', () => {
  const r = simulate({ latency: 0.05, jitter: 0.06, loss: 0.1, dup: 0.1 });
  assert.ok(r.pos < 0.4 && r.mean < 0.05 && r.step < 14 && r.back === 0, JSON.stringify(r));
});
test('a slow link raises the delay instead of guessing all the time', () => {
  const r = simulate({ latency: 0.18, jitter: 0.04, loss: 0.02 });
  assert.ok(r.delay > 0.23 && r.delay < 0.3 && r.mean < 0.1, JSON.stringify(r));
});

test('silence: extrapolates briefly, coasts to a stop, then blends back', () => {
  const I = new Interpolator(L), k = remote(), K = (t) => ({ ...base(), z: 20 * t, vz: 20, speed: 20, s: 20 * t });
  let now = 0; const run = (to, send) => { let max = 0; for (; now < to; now += 1 / 60) { if (send) I.push('p2', packKarts([K(now)], now), now); const z = k.z; I.apply([k], now); if (now > 0.5) max = Math.max(max, Math.abs(k.z - z)); } return max; };
  run(1, true); run(3, false);
  assert.ok(k.z > 20 + 20 * 0.2 && k.z < 20 + 20 * 0.35, 'stopped at ' + k.z);
  const rest = k.z; run(3.2, false); near(k.z, rest, 0.01);
  now = 1; I.reset(); k.z = 0; run(1.6, true); run(1.8, false);
  assert.ok(run(2.5, true) < 1.3, 'no visible jump when packets return');
});

test('yaw takes the short way round, laps wrap', () => {
  const I = new Interpolator(L), k = remote();
  I.push('p2', packKarts([{ ...base(), yaw: 3.1, s: L - 1, lap: 1 }], 1), 1);
  I.push('p2', packKarts([{ ...base(), yaw: -3.1, s: 1, lap: 2 }], 1.05), 1.05);
  I.apply([k], 1.11 + 0.02); assert.ok(Math.abs(k.yaw) > 3.09); near(k.progress, 2 * L - 0.2, 0.1); assert.equal(k.lap, 1); near(k.s, L - 0.2, 0.1);
  I.apply([k], 1.11 + 0.04); assert.equal(k.lap, 2); near(k.s, 0.6, 0.1); near(k.progress, 2 * L + 0.6, 0.1);
});

test('wreck and respawn snap instead of sliding across the map', () => {
  const I = new Interpolator(L), k = remote();
  const at = (t, o) => I.push('p2', packKarts([{ ...base(), ...o }], t), t);
  at(1, { x: 0, y: -10, vy: -20, grounded: false, falling: true });
  at(1.05, { x: 0, y: -20, falling: true, grounded: false, wreckT: 2.6 });
  at(1.1, { x: 0, y: -20, falling: true, grounded: false, wreckT: 0.02 });
  at(1.15, { x: 60, y: 25, invulnT: 2 });
  for (let now = 1.11; now < 1.4; now += 1 / 120) {
    I.apply([k], now);
    assert.ok(Math.abs(k.x) < 0.1 || Math.abs(k.x - 60) < 0.1, 'x ' + k.x);
    if (now > 1.17 && now < 1.25) assert.ok(k.wreckT > 0);
  }
  assert.equal(k.x, 60); assert.equal(k.falling, false); assert.ok(k.invulnT > 1.5); assert.equal(k.wreckT, 0);
});

test('only the owner moves a kart, local karts are untouched, clock corrections recover', () => {
  const I = new Interpolator(L), mine = { ...base(), id: 0, x: 5 }, theirs = remote({ id: 1, x: 7 });
  I.push('evil', packKarts([{ ...base(), id: 0 }, { ...base(), id: 1 }], 1), 1);
  I.apply([mine, theirs], 1.2);
  assert.equal(mine.x, 5); assert.equal(theirs.x, 7);
  I.push('p2', packKarts([{ ...base(), id: 1, x: 50 }], 8), 8);
  for (let i = 0; i < 8; i++) I.push('p2', packKarts([{ ...base(), id: 1, x: 9 }], 2 + i / 20), 2 + i / 20);
  I.apply([theirs], 2.5); near(theirs.x, 9, 0.1);
});
