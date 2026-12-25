import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack } from '../src/track.js';
import { ITEMS, TICK } from '../src/config.js';
import { COMEBACK, RUNAWAY, helpAt, runawayTime } from '../src/comeback.js';
import { TUNE, createKart, stepKart, collideKarts, rankKarts, applyHit, startRunaway } from '../src/physics.js';
import { ItemWorld, rollItem, CLAMP_EVERY, ROULETTE_TIME } from '../src/items.js';
import { driveTo } from '../src/ai.js';
import { Race, makeRoster } from '../src/race.js';

const track = createTrack(), CITY = track.zoneAt('city', 0.55), GAS = { steer: 0, throttle: 1, brake: 0, drift: false };
function put(id, s, lateral = 0, v = 0, o = {}) {
  const k = createKart({ id, ...o }, track), g = track.place(s, lateral), p = track.project(g.x, g.z);
  return Object.assign(k, { x: g.x, y: g.y, z: g.z, groundY: g.y, yaw: g.yaw, s: p.s, prevS: p.s, _exitS: p.s, lateral: p.lateral, progress: p.s, vx: Math.sin(g.yaw) * v, vz: Math.cos(g.yaw) * v, speed: v });
}
const driver = () => { const st = { driftCd: 9, wide: 0 }, out = {}; return (k) => driveTo(k, track, {}, out, st); };

test('help follows the distance to the front, not the position', () => {
  assert.equal(helpAt(0), 0); assert.equal(helpAt(COMEBACK.from), 0); assert.equal(helpAt(COMEBACK.full), 1); assert.equal(helpAt(9999), 1); assert.equal(helpAt(undefined), 0);
  const a = put(1, 500), b = put(2, 400), c = put(3, 700); c.finished = true; c.finishTime = 9; rankKarts([a, b, c]);
  assert.equal(c.behind, 0); assert.equal(a.behind, 0, 'the front is whoever is still racing'); assert.ok(Math.abs(b.behind - 100) < 0.1);
  const cop = put(4, 900, 0, 0, { ai: true }); rankKarts([a, b, cop]);
  assert.equal(cop.behind, 0); assert.ok(Math.abs(a.behind - (400 - COMEBACK.cpu)) < 0.1, 'computer karts only count when they are far away'); cop.progress = 600; rankKarts([a, b, cop]); assert.equal(a.behind, 0);
  a.finished = b.finished = true; assert.doesNotThrow(() => rankKarts([a, b, c]));
});

test('tailwind: a player far behind is faster, the leader and the computer are not', () => {
  const top = (o) => { const k = Object.assign(put('a', 0, 0, 20, { ai: !!o.ai }), { behind: o.behind }); let v = 0; for (let i = 0; i < 300; i++) { stepKart(k, GAS, TICK, track, i * TICK, []); k._padT = 1; if (i > 200) v = Math.max(v, k.speed); if (k.s > 170) break; } return Math.max(v, k.speed); };
  const lead = top({ behind: 0 }), far = top({ behind: 999 }), cpu = top({ behind: 999, ai: true });
  assert.ok(lead <= TUNE.top + 0.1 && cpu <= TUNE.top + 0.1, `${lead} ${cpu}`); assert.ok(far > TUNE.top * 1.08, `${far}`);
});

test('a wreck costs less time far behind', () => {
  const wait = (behind) => { const k = Object.assign(put('a', CITY), { behind, help: helpAt(behind), wreckT: 2.6 }); let n = 0; while (k.wreckT > 0) { stepKart(k, GAS, TICK, track, 0, []); n++; } return n * TICK; };
  assert.ok(Math.abs(wait(0) - 2.6) < 0.05); assert.ok(wait(999) < 1.6);
});

test('comeback items only for those far behind, and the clamp only when allowed', () => {
  const count = (rank, help, clamp) => { const c = {}; for (let i = 0; i < 2000; i++) { const id = rollItem(rank, 8, () => i / 2000, help, clamp); assert.ok(ITEMS[id]); c[id] = (c[id] || 0) + 1; } return c; };
  for (const c of [count(1, 0), count(8, 0)]) assert.ok(!c.runaway && !c.clamp);
  const far = count(8, 1); assert.ok(far.runaway > 500 && far.clamp > 150, JSON.stringify(far)); assert.ok(!count(8, 1, false).clamp);
  assert.ok(count(2, 1).runaway > 500, 'second place, a mile behind, needs it just as much');
});

test('one clamp at a time for the whole field, and none for the computer', () => {
  const roll = (o, world) => { const k = Object.assign(put(1, CITY, 0, 0, { ai: !!o.ai }), { behind: 999, rank: 8, itemRollT: TICK / 2 }); world.step(TICK, 100, [k, ...(o.with || [])], []); return k.item; };
  const seen = (o, prep) => { const s = new Set(); for (let i = 0; i < 400; i++) { const w = new ItemWorld(track, { rng: () => i / 400 }); prep?.(w); s.add(roll(o, w)); } return s; };
  assert.ok(seen({}).has('clamp')); assert.ok(!seen({ with: [{ id: 5, item: 'clamp', local: false }] }).has('clamp'));
  assert.ok(!seen({}, (w) => { w.clampAt = 100 - CLAMP_EVERY + 1; }).has('clamp'));
  const cpu = seen({ ai: true }); assert.ok(!cpu.has('clamp') && !cpu.has('runaway'));
});

test('wheel clamp: flies past everybody to the leading player, a shield stops it', () => {
  for (const shield of [false, true]) {
    const me = put(1, CITY, 0, 0), mid = put(2, CITY + 40, 0, 0), lead = put(3, CITY + 260, 3, 0), cop = put(0, CITY + 300, 0, 0, { ai: true, kind: 'police' }), karts = [me, mid, lead, cop], ev = [], w = new ItemWorld(track);
    if (shield) lead.shieldT = 10;
    const m = w.use(me, 'clamp', 0, false, karts); assert.equal(m.target, 3, 'the leading player, not the computer in front');
    w.spawn(JSON.parse(JSON.stringify(m)), karts, 0);
    for (let i = 0; i < 60 * 8 && w.entities.size; i++) w.step(TICK, i * TICK, karts, ev);
    assert.deepEqual(ev.filter((e) => e.t === 'hit').map((e) => e.id), [3]); assert.equal(mid.spinT, 0); assert.equal(cop.spinT, 0); assert.equal(lead.spinT > 1.2, !shield); assert.equal(lead.shieldT, 0);
  }
});

test('wheel clamp: catches a leader who drives on at top speed, even from half a lap away', () => {
  for (const ahead of [150, 700, 1300]) {
    const me = put(1, 100), lead = put(3, 100 + ahead, 0, 36), karts = [me, lead], ev = [], w = new ItemWorld(track), drive = driver(); let t = 0;
    w.spawn(w.use(me, 'clamp', 0, false, karts), karts, 0);
    while (t < 40 && !ev.some((e) => e.t === 'hit')) { t += TICK; stepKart(lead, drive(lead), TICK, track, t, ev); w.step(TICK, t, karts, ev); }
    assert.ok(ev.some((e) => e.t === 'hit' && e.id === 3), `${ahead} m ahead`); assert.ok(t > 1.5, 'time to react');
  }
});

test('no brakes: stays on the road everywhere on the track, without the player touching the wheel', () => {
  for (let s = 0; s < track.length; s += 35) for (const lat of [-7, 0, 7]) {
    const k = put(1, s, lat, 30), ev = []; k.behind = 999; startRunaway(k); const from = k.progress; let t = 0;
    while (k.runawayT > 0) { t += TICK; stepKart(k, { steer: -1, throttle: 0, brake: 1, drift: true }, TICK, track, t, ev); assert.ok(Number.isFinite(k.x + k.y + k.z)); }
    assert.ok(!ev.some((e) => e.t === 'fall'), `fell at ${k.s} from ${s}`); assert.ok(k.progress - from > 270, `only ${k.progress - from} m from ${s}`);
    // and hands over a kart that can be driven
    const drive = driver(); for (let i = 0; i < 180; i++) { t += TICK; stepKart(k, drive(k), TICK, track, t, ev); } assert.ok(!ev.some((e) => e.t === 'fall'), `fell after the ride, from ${s} at ${k.s}`);
  }
});

test('no brakes: longer the further behind, over near the front, but never a dud', () => {
  assert.ok(runawayTime(999) > runawayTime(0) + 2);
  const k = put(1, CITY, 0, 30); k.behind = 999; startRunaway(k); let t = 0;
  while (k.runawayT > 0) { t += TICK; if (t > 2.5) k.behind = 5; stepKart(k, GAS, TICK, track, t, []); } assert.ok(t < 2.7); assert.ok(k.speed <= RUNAWAY.exit + 0.5 && k.invulnT > 0);
  const n = put(2, CITY, 0, 30); startRunaway(n); t = 0; while (n.runawayT > 0) { t += TICK; stepKart(n, GAS, TICK, track, t, []); } assert.ok(t >= RUNAWAY.atLeast);
});

test('no brakes: nothing hits the runner; whoever is in the way spins, once, unless shielded', () => {
  const hit = (o) => {
    const a = put(1, CITY, 0, 50), b = Object.assign(put(2, CITY + 8, 0.4, 20), o), ev = []; a.behind = 999; startRunaway(a);
    assert.equal(applyHit(a, { kind: 'blast', by: 2 }, 0, ev), false);
    for (let i = 0; i < 40; i++) { stepKart(a, GAS, TICK, track, i * TICK, ev); if (b.local) stepKart(b, GAS, TICK, track, i * TICK, ev); collideKarts([a, b], TICK, i * TICK, ev); }
    assert.equal(a.spinT, 0); assert.ok(a.speed > 45); return ev.filter((e) => e.t === 'spin').map((e) => [e.id, e.by].join());
  };
  assert.deepEqual(hit({}), ['2,1']); assert.deepEqual(hit({ shieldT: 5 }), []); assert.deepEqual(hit({ local: false }), [], 'its owner decides'); assert.deepEqual(hit({ runawayT: 5 }), []);
});

test('online: the other side sees No Brakes and gets spun by it', () => {
  let t = 0; const wire = [], clock = () => t, R = {}, roster = makeRoster([{ owner: 'p1', name: 'A', paint: 0 }, { owner: 'p2', name: 'B', paint: 1 }]);
  const mk = (id) => ({ isHost: id === 'p1', hostId: 'p1', players: [], send: (m) => wire.push([id, null, m]), sendTo: (to, m) => wire.push([id, to, m]), sendState: (d) => wire.push([id, 'state', d]) });
  for (const id of ['p1', 'p2']) R[id] = new Race({ track, roster: structuredClone(roster), laps: 3, startAt: 0.1, clock, net: mk(id), myOwner: id });
  const step = (n) => { for (let i = 0; i < n; i++) { t += TICK; for (const id in R) R[id].update(TICK, { ...GAS, throttle: id === 'p1' ? 0 : 1, use: false, back: false }); for (const [from, to, m] of wire.splice(0)) for (const id in R) if (id !== from && (to === 'state' || to == null || to === id)) to === 'state' ? R[id].state(from, m) : R[id].message(from, structuredClone(m)); } };
  step(30); const a = R.p1.me, b = R.p2.me;
  const move = (k, s, v) => { const g = track.place(s, 0); k.progress += track.delta(k.s, s); Object.assign(k, { x: g.x, y: g.y, z: g.z, yaw: g.yaw, vx: Math.sin(g.yaw) * v, vz: Math.cos(g.yaw) * v, s, prevS: s, lateral: 0, invulnT: 0 }); };
  for (const k of R.p1.karts) if (k.ai) move(k, 900 + k.id * 15, 30);
  move(a, 100, 0); move(b, 55, 40); b.behind = 900; startRunaway(b); let spun = false, seen = false;
  for (let i = 0; i < 180; i++) { step(1); seen ||= R.p1.byId.get(b.id).runawayT > 0; spun ||= a.spinT > 0; }
  assert.ok(seen, 'the timer arrives'); assert.ok(spun, 'A is spun on their own client'); assert.equal(b.spinT, 0);
});
