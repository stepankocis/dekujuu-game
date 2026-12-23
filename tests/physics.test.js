import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack } from '../src/track.js';
import { TICK, VALLEY_Y, RESPAWN_TIME, JEEP_ARMOR } from '../src/config.js';
import {
  TUNE, createKart, stepKart, collideKarts, applyBump, applyHit, wreck, rankKarts, giveBoost, startBoost, edgeAt,
} from '../src/physics.js';
import { aiInput, driveTo } from '../src/ai.js';

const track = createTrack();
const GAS = { steer: 0, throttle: 1, brake: 0, drift: false };
const rngOf = (a) => () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };

/** Kart at (s, lateral) doing v m/s along the road; `dyaw` turns it (and its velocity) to the right. */
function put(id, s, lateral = 0, v = 0, o = {}, dyaw = 0) {
  const k = createKart({ id, ...o }, track), g = track.place(s, lateral), p = track.project(g.x, g.z), yaw = g.yaw - dyaw;
  return Object.assign(k, { x: g.x, y: g.y, z: g.z, groundY: g.y, yaw, s: p.s, prevS: p.s, _exitS: p.s, lateral: p.lateral, progress: p.s,
    vx: Math.sin(yaw) * v, vz: Math.cos(yaw) * v, speed: v });
}
/** Steps karts for `sec`; input(k, t) or a fixed input. Stops early when until(ev) is true. */
function run(karts, sec, input = GAS, until) {
  const all = []; let now = run.now;
  for (let i = 0; i < Math.round(sec / TICK); i++) {
    now += TICK; const ev = [];
    for (const k of karts) if (k.local) stepKart(k, typeof input === 'function' ? input(k, i * TICK, now) : input, TICK, track, now, ev);
    collideKarts(karts, TICK, now, ev);
    all.push(...ev);
    if (until?.(ev)) break;
  }
  run.now = now; return all;
}
run.now = 100;
const has = (ev, t, id) => ev.find((e) => e.t === t && (id == null || e.id === id));
const lineDriver = () => { const st = { driftCd: 9, wide: 0 }, out = {}; return (k) => driveTo(k, track, {}, out, st); };
const CITY = track.zoneAt('city', 0.55), CLIFF = track.zoneAt('cliff', 0.8);

// ------------------------------------------------------------------ walls
test('no wall lets a full-throttle kart out, not even at 50 m/s with a boost', () => {
  for (const v of [30, 50]) {
    for (let s = 0; s < track.length; s += 60) {
      for (const angle of [-1.5, -0.6, 0.6, 1.5, 3]) {
        const k = put('a', s, 0, v, {}, angle), rnd = rngOf(s + 1); let steer = 0, hits = 0;
        k.topK = v > 40 ? 1.4 : 1;
        run([k], 2, (_, t) => {
          if (v > 40) k.boostT = 1;
          if (rnd() < 0.05) steer = Math.sign(angle) * rnd();
          if (!k.falling && !(k.wreckT > 0)) {
            const e = edgeAt(track, k.s, k.lateral);
            if (e.type !== 'cliff') { assert.ok(Math.abs(k.lateral) <= e.at + 0.01, `out at s ${k.s} lateral ${k.lateral}`); hits++; }
            assert.ok(Math.abs(track.project(k.x, k.z).lateral) < 18 && Number.isFinite(k.y));
          }
          return { ...GAS, steer };
        });
        assert.ok(hits || edgeAt(track, s, -1).type === 'cliff');
      }
    }
  }
});

test('nose first into a wall: holding the throttle gets you moving again', () => {
  const k = put('a', CITY, 7, 30, {}, 1.4);
  const ev = run([k], 3);
  assert.ok(has(ev, 'wall')); assert.ok(k.speed > 20, `speed ${k.speed}`);
});

// ------------------------------------------------------------------ the signature move
/** The hero comes from the right of the jeep with `dv` m/s of sideways speed, then drives on normally. */
function ram(dv, jeepLat = -7, s = CLIFF, heroSpeed = 33) {
  const hero = put('me', s, jeepLat + 2.8, heroSpeed, {}, -Math.atan2(dv, heroSpeed)), jeep = put('jeep', s, jeepLat, 33, { kind: 'jeep', ai: true });
  const drive = lineDriver(); let hit = false;
  const ev = run([hero, jeep], 6, (k, t, now) => {
    if (k === jeep) return aiInput(jeep, [hero, jeep], track, now, TICK, 1);
    hit ||= jeep.lastHitBy === 'me'; return hit ? drive(k) : GAS;
  });
  return { hero, jeep, ev };
}

test('a solid side ram near the cliff sends the jeep over and credits the rammer', () => {
  for (const s of [track.zoneAt('cliff', 0.15), track.zoneAt('cliff', 0.7), CLIFF]) {
    const { ev, jeep } = ram(10, -7, s);
    assert.equal(has(ev, 'fall', 'jeep')?.by, 'me');
    const w = has(ev, 'wreck', 'jeep');
    assert.equal(w.by, 'me'); assert.equal(w.cause, 'cliff'); assert.ok(w.y <= VALLEY_Y + 1e-6);
    assert.ok(has(ev, 'respawn', 'jeep')); assert.equal(jeep.armor, JEEP_ARMOR); assert.equal(jeep.falling, false);
    assert.equal(has(ev, 'fall', 'me'), undefined, 'the rammer stays on the road');
  }
});

test('accidental taps do not, and neither does a ram in the middle of the road', () => {
  for (const [dv, lat] of [[1, -7], [2, -6.5], [3, -5], [8, 1]]) {
    assert.equal(has(ram(dv, lat).ev, 'fall'), undefined, `dv ${dv} at ${lat}`);
  }
});

test('credit runs out after 5 seconds', () => {
  const ev = [], k = put('jeep', CLIFF, 0, 0, { kind: 'jeep' });
  applyBump(k, { ix: 3, iz: 0, by: 'me', dmg: 0 }, 10, ev); wreck(k, 'cliff', 15.5, ev);
  const j = put('jeep', CLIFF, 0, 0, { kind: 'jeep' });
  applyBump(j, { ix: 3, iz: 0, by: 'me', dmg: 0 }, 10, ev); wreck(j, 'cliff', 14.5, ev);
  assert.deepEqual(ev.filter((e) => e.t === 'wreck').map((e) => e.by), [null, 'me']);
});

test('armour: repeated damage blows the jeep up, other karts have none', () => {
  const ev = [], j = put('jeep', CITY, 0, 20, { kind: 'jeep' }), p = put('p', CITY, 5, 20, { kind: 'police' });
  for (let i = 0; i < 3; i++) for (const k of [j, p]) applyHit(k, { kind: 'shove', by: 'me', ix: 1, iz: 0, dmg: 40 }, 1 + i, ev);
  const w = ev.filter((e) => e.t === 'wreck');
  assert.equal(w.length, 1); assert.deepEqual([w[0].id, w[0].by, w[0].cause], ['jeep', 'me', 'armor']);
  assert.ok(Math.abs(j.wreckT - RESPAWN_TIME) < 1e-9);
  assert.equal(applyHit(j, { kind: 'spin', by: 'me' }, 5, ev), false, 'wrecked karts cannot be hit');
});

// ------------------------------------------------------------------ cliff fairness
test('sitting, creeping or driving on the cliff road without being hit never drags you over', () => {
  for (const f of [0.1, 0.2, 0.55, 0.8]) {   // 0.3 is a boost pad
    const s = track.zoneAt('cliff', f), edge = edgeAt(track, s, -1).at;
    for (const gap of [0.1, 0.6, 1.4, 4]) {
      const k = put('a', s, -(edge - gap)); assert.equal(has(run([k], 10, { steer: 0, throttle: 0, brake: 0 }), 'fall'), undefined, `f ${f} gap ${gap}`);
    }
  }
  const k = put('a', track.zones.cliff.start + 2, 0, 33), drive = lineDriver();
  assert.equal(has(run([k], 11, drive), 'fall'), undefined);
});

test('the cliff magnet saves a careless line that would go over without it', () => {
  const angles = Array.from({ length: 14 }, (_, i) => i * 0.03), s = track.zoneAt('cliff', 0.68);
  const go = () => angles.filter((a) => has(run([put('a', s, -8.6, 30, {}, -a)], 1.6), 'fall')).length;
  const withIt = go(), m = TUNE.magnet, z = TUNE.magnetZone;
  let without; try { TUNE.magnet = 0; TUNE.magnetZone = 1e-6; without = go(); } finally { TUNE.magnet = m; TUNE.magnetZone = z; }
  assert.ok(withIt < without, `${withIt} falls with, ${without} without`);
  assert.ok(has(run([put('a', s, -6, 30, {}, -0.6)], 2), 'fall'), 'but driving straight off still works');
});

// ------------------------------------------------------------------ drift, boosts, ramps
test('drift charge goes through three levels and each release boosts longer', () => {
  const got = [];
  for (const want of [1, 2, 3]) {
    const k = put('a', CITY, 0, 30), ev = [];
    // a huge flat car park: only the drift matters, so keep it on the road by hand
    for (let i = 0; i < 400 && k.driftLevel < want; i++) {
      stepKart(k, { ...GAS, steer: 1, drift: true }, TICK, track, i * TICK, ev);
      const g = track.place(CITY, 0); Object.assign(k, { x: g.x, z: g.z, s: CITY, lateral: 0 });
    }
    assert.equal(k.drift, 1); assert.equal(k.driftLevel, want);
    assert.deepEqual(ev.filter((e) => e.t === 'driftLevel').map((e) => e.level), [1, 2, 3].slice(0, want));
    const before = k.speed; ev.length = 0; k._padT = 9;
    stepKart(k, GAS, TICK, track, 9, ev);
    assert.equal(has(ev, 'boost').level, want); assert.equal(k.drift, 0); got.push(k.boostT);
    const yaw = track.sample(CITY).yaw, v = Math.hypot(k.vx, k.vz);      // back in line with the road
    Object.assign(k, { yaw, vx: Math.sin(yaw) * v, vz: Math.cos(yaw) * v, steer: 0 });
    for (let i = 0; i < 20; i++) stepKart(k, GAS, TICK, track, 9, []);
    assert.ok(k.speed > before + 2);
  }
  assert.ok(got[0] < got[1] && got[1] < got[2]);
});

test('no drift without speed or steering, and no boost for a short one', () => {
  for (const [v, steer] of [[8, 1], [30, 0]]) { const k = put('a', CITY, 0, v); run([k], 0.3, { ...GAS, throttle: v / 36, steer, drift: true }); assert.equal(k.drift, 0); }
  const k = put('a', CITY + 20, -4, 30);
  run([k], 0.4, { ...GAS, steer: 0.5, drift: true }); assert.equal(k.drift, 1);
  assert.equal(has(run([k], 0.1), 'boost'), undefined);
});

test('a boost beats top speed by about a third, then fades', () => {
  const k = put('a', track.zoneAt('city', 0.45), 6, 36); giveBoost(k, 1.2);
  run([k], 1); assert.ok(k.speed > 45 && k.speed < 50, `${k.speed}`);
  run([k], 3, lineDriver()); assert.ok(k.speed < 40, `${k.speed}`);
});

test('every ramp launches a kart at speed and it lands on the road; a trick boosts', () => {
  for (const r of track.ramps) {
    const k = put('a', r.s - 20, 0, 34), drive = lineDriver(); let trick = false;
    const ev = run([k], 3, (q) => { const i = { ...drive(q), drift: !q.grounded && !trick }; if (i.drift) trick = true; return i; }, (e) => has(e, 'land'));
    assert.ok(has(ev, 'jump'), `ramp ${r.s}`); assert.ok(has(ev, 'trick')); assert.ok(has(ev, 'land').v > 2);
    assert.ok(k.grounded && Math.abs(k.y - k.groundY) < 0.01); assert.equal(has(ev, 'boost').src, 'trick');
  }
});

test('every boost pad boosts once per pass', () => {
  for (const b of track.boostPads) {
    const k = put('a', b.s - 12, b.lateral, 30), ev = run([k], 0.7);
    assert.equal(ev.filter((e) => e.t === 'boost' && e.src === 'pad').length, 1, `pad ${b.s}`); assert.ok(k.speed > 36);
  }
});

test('startBoost: early, good, perfect, wheelspin', () => {
  const res = [0, 0.1, 0.25, 0.5, 0.9, 1.5, NaN].map((h) => { const k = put('a', CITY); return [startBoost(k, h), k.boostT > 0, k.stallT > 0]; });
  assert.deepEqual(res.map((r) => r[0]), [0, 0, 1, 2, 1, -1, 0]);
  assert.deepEqual(res.map((r) => r[1]), [false, false, true, true, true, false, false]);
  const v = [0.5, 0, 1.5].map((h) => { const k = put('a', track.zoneAt('city', 0.4)); startBoost(k, h); run([k], 1); return k.speed; });
  assert.ok(v[0] > v[1] + 5 && v[1] > v[2] + 2, `${v}`);
});

// ------------------------------------------------------------------ laps
test('laps: the grid starts at 0, the line gives lap 1, reversing over it gains nothing', () => {
  const fresh = createKart({ id: 'b' }, track, 0);
  assert.equal(fresh.lap, 0); assert.ok(fresh.progress < track.length && fresh.progress > track.length - 60);
  assert.equal(has(run([fresh], 3), 'lap').lap, 1); assert.equal(fresh.lap, 1);
  const BACK = { steer: 0, throttle: 0, brake: 1 };
  for (let i = 0; i < 3; i++) {
    const ev = [...run([fresh], 9, BACK, () => fresh.progress < track.length - 5), ...run([fresh], 6, GAS, () => fresh.progress > track.length + 20)];
    assert.ok(fresh.progress > track.length + 19); assert.equal(has(ev, 'lap'), undefined); assert.equal(fresh.lap, 1);
  }
});

test('finish fires once, with the time since the start', () => {
  const k = put('a', track.length - 10, 0, 30); k.lap = 1; k.lapsTotal = 1; k.progress = 2 * track.length - 10; k.startTime = run.now - 60;
  const ev = run([k], 2), f = ev.filter((e) => e.t === 'finish');
  assert.equal(f.length, 1); assert.ok(f[0].time > 60 && f[0].time < 62); assert.equal(k.finished, true); assert.equal(has(ev, 'lap'), undefined);
});

test('a respawn keeps lap and progress, comes back on the road and is protected', () => {
  for (const s of [3, CITY, track.zoneAt('cliff', 0.5), track.length - 1]) {
    const k = put('a', s, 0, 30), ev = []; k.lap = s < 10 ? 1 : 0; if (k.lap) k.progress += track.length;
    const before = k.progress; wreck(k, 'armor', run.now, ev);
    const all = run([k], RESPAWN_TIME + 1, GAS, (e) => has(e, 'respawn'));
    assert.ok(has(all, 'respawn')); assert.ok(Math.abs(k.progress - before) < 8); assert.ok(Math.abs(k.lateral) < 0.5 && k.grounded && k.invulnT > 0);
    assert.equal(applyHit(k, { kind: 'spin', by: 'x' }, run.now, []), false);
    assert.equal(run([k], 2).filter((e) => e.t === 'lap').length, s > track.length - 10 ? 1 : 0, `s ${s}`);
  }
});

test('ranking: finishers by time, then by progress', () => {
  const k = [10, 500, 40, 30].map((p, i) => Object.assign(put(`k${i}`, CITY), { progress: p }));
  Object.assign(k[0], { finished: true, finishTime: 90 }); Object.assign(k[2], { finished: true, finishTime: 80 });
  rankKarts(k); assert.deepEqual(k.map((x) => x.rank), [2, 3, 1, 4]);
});

// ------------------------------------------------------------------ who resolves a contact
function meet(oa, ob) {
  const a = put('a', CITY, 0, 30, oa, 0.3), b = put('b', CITY, 1.7, 30, ob), ev = [], A = { ...a }, B = { ...b };
  collideKarts([a, b], TICK, 1, ev);
  const moved = (k, o) => k.vx !== o.vx || k.vz !== o.vz || k.x !== o.x || k.z !== o.z;
  return { a, b, ev, ma: moved(a, A), mb: moved(b, B), bump: ev.find((e) => e.t === 'bump') };
}
test('resolver rules: local/local, human/remote AI, human/remote human, AI/remote human', () => {
  const human = { ai: false }, bot = { ai: true }, rHuman = { ai: false, local: false }, rBot = { ai: true, local: false, kind: 'jeep' };
  let r = meet(human, bot); assert.deepEqual([r.ma, r.mb, !!r.bump], [true, true, false]); assert.ok(has(r.ev, 'crash'));
  r = meet(human, rHuman); assert.deepEqual([r.ma, r.mb, !!r.bump], [true, false, false]);
  r = meet(bot, rHuman); assert.deepEqual([r.ma, r.mb, r.ev.length], [false, false, 0]);
  r = meet(bot, rBot); assert.equal(r.bump, undefined); assert.equal(r.mb, false);
  r = meet(rHuman, rBot); assert.equal(r.ev.length, 0);
  r = meet(human, rBot); assert.deepEqual([r.ma, r.mb], [true, false]);
  const { bump } = r; assert.equal(bump.id, 'b'); assert.equal(bump.by, 'a'); assert.ok(bump.dmg > 0);
  // the owner applies it and ends up where a local contact would have put it
  const owner = put('b', CITY, 1.7, 30, { ai: true, kind: 'jeep' }), same = meet(human, { ai: true, kind: 'jeep' }).b;
  assert.equal(applyBump(owner, JSON.parse(JSON.stringify(bump)), 1, []), true);
  assert.ok(Math.hypot(owner.vx - same.vx, owner.vz - same.vz) < 1e-9); assert.equal(owner.armor, same.armor); assert.equal(owner.lastHitBy, 'a');
});

test('a contact is one shove, not one per tick; a hostile bump message is limited', () => {
  const a = put('a', CITY, 0, 30, {}, 0.3), b = put('b', CITY, 1.7, 30);
  assert.equal(run([a, b], 0.3).filter((e) => e.t === 'crash').length, 1);
  const k = put('k', CITY, 0, 0, { kind: 'jeep' });
  applyBump(k, { ix: 1e9, iz: NaN, by: 'x', dmg: 1e9 }, 1, []);
  assert.ok(Math.hypot(k.vx, k.vz) <= 25.001); assert.equal(k.armor, JEEP_ARMOR - 60);
});

test('shield blocks once; spins do not chain', () => {
  const k = put('a', CITY, 0, 30), ev = []; k.shieldT = 5;
  assert.equal(applyHit(k, { kind: 'spin', by: 'b' }, 1, ev), false); assert.ok(has(ev, 'blocked')); assert.equal(k.shieldT, 0);
  assert.equal(applyHit(k, { kind: 'spin', by: 'b' }, 1, ev), true); assert.equal(k.spinT, TUNE.spin);
  assert.equal(applyHit(k, { kind: 'blast', by: 'c' }, 1, ev), false); assert.equal(k.lastHitBy, 'b');
});
