import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack } from '../src/track.js';
import { ITEMS, TICK, VALLEY_Y } from '../src/config.js';
import { ItemWorld, rollItem, validateUse, BOX_RESPAWN, ROULETTE_TIME, SMOKE_TIME, PAINT_FLIGHT } from '../src/items.js';

const track = createTrack();
const mid = (z, f) => track.zoneAt(z, f);
const CITY = mid('city', 0.3);

function kart(id, s = CITY, lateral = 0, o = {}) {
  const p = track.place(s, lateral);
  return { id, local: true, x: p.x, y: p.y, z: p.z, yaw: p.yaw, vx: 0, vy: 0, vz: 0, speed: 0, s, lateral, progress: s, rank: 1,
    item: null, itemRollT: 0, boostT: 0, boostPow: 0, shieldT: 0, wreckT: 0, falling: false, finished: false, ...o };
}
/** World with a recording applyHit, plus helpers. */
function setup(...karts) {
  const hits = [], ev = [];
  const w = new ItemWorld(track, { applyHit: (k, hit) => { hits.push({ id: k.id, ...hit }); return !(k.shieldT > 0); }, rng: () => 0.5 });
  let now = 0;
  const run = (sec, each) => { for (let i = 0; i < Math.round(sec / TICK); i++) { now += TICK; w.step(TICK, now, karts, ev); each?.(now); } };
  const fire = (k, item, back) => { const m = w.use(k, item, now, back, karts); w.spawn(JSON.parse(JSON.stringify(m)), karts, now); return m; };
  return { w, hits, ev, run, fire, karts };
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('28 boxes on the road; pickup, respawn, and one box per kart', () => {
  const b0 = track.itemBoxes[0], a = kart('a', b0.s, b0.lateral), t = setup(a);
  assert.equal(t.w.boxes.length, 28);
  t.run(TICK);
  assert.deepEqual(t.ev, [{ t: 'box', i: 0, id: 'a' }]);
  assert.ok(t.w.boxes[0].takenT > 0 && a.itemRollT === ROULETTE_TIME);
  a.x += 500;
  t.run(BOX_RESPAWN - 0.1); assert.ok(t.w.boxes[0].takenT > 0);
  t.run(0.2); assert.equal(t.w.boxes[0].takenT, 0);
});

test('roulette takes 1.1 s, then gives one item; no pickup while rolling or holding', () => {
  const b0 = track.itemBoxes[0], a = kart('a', b0.s, b0.lateral), t = setup(a);
  t.run(1.0); assert.equal(a.item, null);
  t.run(0.3); assert.ok(ITEMS[a.item]); assert.equal(a.itemRollT, 0);
  t.run(6);
  assert.equal(t.ev.filter((e) => e.t === 'box').length, 1, 'box is back but the kart still holds an item');
  assert.equal(t.ev.filter((e) => e.t === 'item').length, 1);
});

test('remote, wrecked and finished karts do not pick up; takeBox and reset', () => {
  const b0 = track.itemBoxes[0];
  for (const o of [{ local: false }, { wreckT: 1 }, { finished: true }, { falling: true }]) {
    const t = setup(kart('a', b0.s, b0.lateral, o)); t.run(0.1); assert.equal(t.ev.length, 0);
  }
  const t = setup(); t.w.takeBox(3); t.w.takeBox(999); t.w.takeBox(undefined);
  assert.ok(t.w.boxes[3].takenT > 0); t.w.reset(); assert.equal(t.w.boxes[3].takenT, 0);
});

test('rollItem: always valid, leaders defend, back markers attack', () => {
  const count = (rank) => { const c = {}; for (let i = 0; i < 1000; i++) { const id = rollItem(rank, 8, () => i / 1000); assert.ok(ITEMS[id]); c[id] = (c[id] || 0) + 1; } return c; };
  const first = count(1), last = count(8);
  assert.ok(first.oil + first.shield + first.wrench + first.smoke > 750);
  assert.ok(last.nitro + last.drone + last.horn + last.paint > 700);
  assert.ok(!first.drone);
  for (const a of [[1, 1], [undefined, 8], [99, 8]]) for (const r of [0, 0.999999]) assert.ok(ITEMS[rollItem(...a, () => r)]);
});

test('nitro and shield act on the user in use(), spawn makes no entity', () => {
  const a = kart('a', CITY, 0, { item: 'nitro', boostT: 0.2 }), t = setup(a);
  t.fire(a, 'nitro'); assert.equal(a.boostT, 1.6); assert.ok(a.boostPow > 0); assert.equal(a.item, null);
  a.boostT = 3; t.fire(a, 'nitro'); assert.equal(a.boostT, 3);
  t.fire(a, 'shield'); assert.equal(a.shieldT, 10);
  assert.equal(t.w.entities.size, 0);
});

test('use(): message is JSON-safe, eids are unique, refuses junk and wrecked karts', () => {
  const a = kart('a', CITY, 0, { item: 'oil' }), b = kart('b'), t = setup(a, b);
  const m1 = t.w.use(a, 'oil', 0), m2 = t.w.use(a, 'oil', 0), m3 = t.w.use(b, 'oil', 0);
  assert.equal(new Set([m1.eid, m2.eid, m3.eid]).size, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(m1)), m1);
  assert.equal(t.w.entities.size, 0, 'use does not spawn');
  t.w.reset(); assert.notEqual(t.w.use(a, 'oil', 0).eid, m1.eid);
  assert.equal(t.w.use(a, null, 0), null); assert.equal(t.w.use(a, 'constructor', 0), null);
  a.wreckT = 1; a.item = 'oil'; assert.equal(t.w.use(a, 'oil', 0), null); assert.equal(a.item, 'oil');
  // taking over a kart continues after its last id
  const other = setup(); other.w.spawn(m2, [], 0);
  assert.notEqual(other.w.use(kart('a'), 'oil', 0).eid, m2.eid);
});

test('wrench: 58 m/s, spins a kart ahead once and is gone', () => {
  const a = kart('a'), b = kart('b', CITY + 25), t = setup(a, b);
  const m = t.fire(a, 'wrench'), e = t.w.entities.get(m.eid);
  assert.ok(Math.abs(Math.hypot(e.vx, e.vz) - 58) < 1e-9);
  t.run(1);
  assert.deepEqual(t.hits.map((h) => [h.id, h.kind, h.dmg, h.by]), [['b', 'spin', 34, 'a']]);
  assert.deepEqual(t.ev, [{ t: 'hit', eid: m.eid, id: 'b', by: 'a', item: 'wrench' }]);
  assert.equal(t.w.entities.size, 0);
});

test('wrench: back throws backwards', () => {
  const a = kart('a'), b = kart('b', CITY - 25), t = setup(a, b);
  t.fire(a, 'wrench', true); t.run(1);
  assert.deepEqual(t.hits.map((h) => h.id), ['b']);
});

test('wrench: bounces between walls, stays inside, dies after 5', () => {
  const a = kart('a'), t = setup(a); a.yaw += 1.2; a.local = false;
  const e = t.w.entities.get(t.fire(a, 'wrench').eid);
  let max = 0;
  t.run(4, () => { max = Math.max(max, e.bounces); const p = track.project(e.x, e.z, e.s); assert.ok(Math.abs(p.lateral) <= track.edge(p.s, 1).at + 0.3); });
  assert.ok(max > 5); assert.equal(t.w.entities.size, 0);
});

test('wrench: falls off the cliff and disappears; follows hills; 6 s life', () => {
  const s = mid('cliff', 0.3), a = kart('a', s, -5), t = setup(a); a.yaw += Math.PI / 2; // left = cliff side
  const e = t.w.entities.get(t.fire(a, 'wrench').eid);
  t.run(1); assert.ok(e.y < track.place(s).y - 5 && e.bounces === 0);
  t.run(1.5); assert.equal(t.w.entities.size, 0); assert.ok(e.y < VALLEY_Y + 2);

  const b = kart('b', mid('tunnel1', 0.2), 0, { local: false }), u = setup(b), g = u.w.entities.get(u.fire(b, 'wrench').eid);
  u.run(1, () => { if (u.w.entities.size) assert.ok(Math.abs(g.y - 0.7 - track.project(g.x, g.z, g.s).y) < 1.5); });
  const l = setup(); l.w.spawn({ t: 'use', eid: 'z-1', by: 'z', item: 'wrench', ...track.place(CITY), yaw: track.sample(CITY).yaw }, [], 0);
  l.run(6.1); assert.equal(l.w.entities.size, 0);
});

test('own projectile cannot hit its user for 0.4 s, afterwards it can', () => {
  const a = kart('a'), t = setup(a), m = t.fire(a, 'wrench'), e = t.w.entities.get(m.eid);
  const chase = () => Object.assign(a, { x: e.x, y: e.y, z: e.z });
  t.run(0.35, chase); assert.equal(t.hits.length, 0);
  t.run(0.2, chase); assert.deepEqual(t.hits.map((h) => h.id), ['a']);
});

test('drone: targets the kart directly ahead, passes others, blasts it', () => {
  const s = mid('jungle', 0.3), a = kart('a', s), mid1 = kart('m', s + 30, 0, { progress: s - 5 }), b = kart('b', s + 80, 5), c = kart('c', s + 200);
  const t = setup(a, mid1, c, b), m = t.fire(a, 'drone');
  assert.equal(m.target, 'b');
  t.run(3, () => { for (const k of [b]) { k.s += 40 * TICK; Object.assign(k, track.place(k.s, k.lateral)); } });
  const h = t.hits[0]; assert.equal(t.hits.length, 0, 'closing speed 15 m/s: not there yet');
  t.run(4, () => { b.s += 40 * TICK; Object.assign(b, track.place(b.s, b.lateral)); });
  assert.deepEqual(t.hits.map((x) => [x.id, x.kind, x.dmg]), [['b', 'blast', 45]]); assert.equal(h, undefined);
  assert.equal(t.w.entities.size, 0);
});

test('drone: from the leader it hits the next kart it meets, never its user; gives up after 9 s', () => {
  const a = kart('a', CITY, 0, { progress: 5000 }), b = kart('b', CITY + 120), t = setup(a, b), m = t.fire(a, 'drone');
  assert.equal(m.target, null);
  t.run(4); assert.deepEqual(t.hits.map((h) => h.id), ['b']);
  const lone = setup(a); lone.fire(a, 'drone'); lone.run(8.9); assert.equal(lone.w.entities.size, 1);
  lone.run(0.2); assert.equal(lone.w.entities.size, 0); assert.equal(lone.hits.length, 0);
});

test('oil: 3 m behind on the road, spins the next kart, lasts 40 s', () => {
  const a = kart('a'), b = kart('b', CITY - 30), t = setup(a, b), m = t.fire(a, 'oil'), e = t.w.entities.get(m.eid);
  assert.ok(Math.abs(dist(a, e) - 3) < 0.05); assert.ok(track.delta(a.s, track.project(e.x, e.z).s) < 0);
  t.run(1); assert.equal(t.hits.length, 0);
  Object.assign(b, { x: e.x, z: e.z }); t.run(0.1);
  assert.deepEqual(t.hits.map((h) => [h.id, h.kind, h.dmg]), [['b', 'spin', 20]]); assert.equal(t.w.entities.size, 0);
  const u = setup(a); u.fire(a, 'oil'); a.x += 900; u.run(39.9); assert.equal(u.w.entities.size, 1); u.run(0.2); assert.equal(u.w.entities.size, 0);
});

test('paint: lands ahead or behind, splashes everybody within 7 m, puddle stays 6 s', () => {
  const s = mid('cliff', 0.3), a = kart('a', s), near = kart('n', s + 25, 3), near2 = kart('n2', s + 32), far = kart('f', s + 45), r = kart('r', s + 28, 0, { local: false });
  const t = setup(a, near, near2, far, r), e = t.w.entities.get(t.fire(a, 'paint').eid);
  t.run(0.45); assert.ok(e.y > a.y + 3, 'in the air'); assert.equal(t.hits.length, 0);
  t.run(0.6); assert.deepEqual(t.hits.map((h) => h.id).sort(), ['n', 'n2']); assert.equal(t.hits[0].kind, 'paint'); assert.equal(t.hits[0].dmg, 10);
  assert.ok(Math.abs(dist(a, e) - 28) < 3);
  t.w.removeEntity(e.eid); assert.equal(t.w.entities.size, 1, 'a hit elsewhere does not remove area items');
  t.run(5.6); assert.equal(t.w.entities.size, 1); t.run(0.4); assert.equal(t.w.entities.size, 0); assert.equal(t.hits.length, 2);

  const q = kart('q', s, 0, { speed: 40 }), v = setup(q), f = v.w.entities.get(v.fire(q, 'paint').eid); v.run(1);
  assert.ok(Math.abs(track.delta(s, track.project(f.x, f.z).s) - 64) < 3, 'leads a moving thrower');
  const k = kart('k', s), u = setup(k), g = u.w.entities.get(u.fire(k, 'paint', true).eid); u.run(1);
  assert.ok(track.delta(s, track.project(g.x, g.z).s) < -15);
});

test('smoke: the cloud blinds everyone who drives in once, spares the thrower, clears after 8 s', () => {
  const s = mid('cliff', 0.3), a = kart('a', s), near = kart('n', s + 28, 3), late = kart('l', s - 60), r = kart('r', s + 28, 0, { local: false });
  const t = setup(a, near, late, r), e = t.w.entities.get(t.fire(a, 'smoke').eid), park = (k, x) => Object.assign(k, { x: x.x, y: x.y, z: x.z });
  t.run(0.45); assert.ok(e.y > a.y + 3, 'in the air'); assert.equal(t.hits.length, 0);
  t.run(0.6); assert.ok(e.landed); assert.deepEqual(t.hits.map((h) => [h.id, h.kind]), [['n', 'smoke']]);
  park(a, e); park(late, e); t.run(2); assert.deepEqual(t.hits.map((h) => h.id), ['n', 'l'], 'late arrivals too, nobody twice, never the thrower');
  t.w.removeEntity(e.eid); assert.equal(t.w.entities.size, 1, 'a hit elsewhere does not clear the cloud');
  t.run(PAINT_FLIGHT + SMOKE_TIME - 3.05 - 0.1); assert.equal(t.w.entities.size, 1); t.run(0.2); assert.equal(t.w.entities.size, 0);
  const k = kart('k', s), u = setup(k), g = u.w.entities.get(u.fire(k, 'smoke', true).eid); u.run(1);
  assert.ok(track.delta(s, track.project(g.x, g.z).s) < -15, 'brake throws it backwards');
});

test('horn: shoves outward with falloff, spares the user, 0.25 s entity', () => {
  const s = mid('cliff', 0.4), a = kart('a', s), b = kart('b', s, -3), c = kart('c', s, 10), d = kart('d', s, -14), t = setup(a, b, c, d);
  t.fire(a, 'horn'); t.run(TICK * 2);
  assert.deepEqual(t.hits.map((h) => h.id), ['b', 'c']);
  const [hb, hc] = t.hits, p = track.sample(s), side = (h) => h.ix * p.rx + h.iz * p.rz;
  assert.equal(hb.kind, 'shove'); assert.equal(hb.dmg, 22);
  assert.ok(side(hb) < -12 && side(hc) > 0 && Math.abs(side(hc)) < Math.abs(side(hb)));
  t.run(0.3); assert.equal(t.w.entities.size, 0); assert.equal(t.hits.length, 2);
});

test('only local karts are hit; the entity goes when the owner reports it', () => {
  const a = kart('a', CITY, 0, { local: false }), b = kart('b', CITY + 25, 0, { local: false }), t = setup(a, b);
  const m = t.fire(a, 'oil'); Object.assign(b, { x: t.w.entities.get(m.eid).x, z: t.w.entities.get(m.eid).z });
  t.run(1); assert.equal(t.hits.length, 0); assert.equal(t.ev.length, 0); assert.equal(t.w.entities.size, 1);
  t.w.removeEntity(m.eid); t.w.removeEntity('nope'); assert.equal(t.w.entities.size, 0);
});

test('a shield absorbs the hit but still uses the item up; wrecked karts are ignored', () => {
  const a = kart('a'), b = kart('b', CITY + 25, 0, { shieldT: 5 }), t = setup(a, b);
  t.fire(a, 'wrench'); t.run(1); assert.equal(t.ev.length, 1); assert.equal(t.w.entities.size, 0);
  const w = kart('w', CITY + 25, 0, { wreckT: 1 }), u = setup(a, w); u.fire(a, 'wrench'); u.run(0.6); assert.equal(u.hits.length, 0); assert.equal(u.w.entities.size, 1);
});

test('two clients simulate the same thing from the same message', () => {
  const a = kart('a'), x = setup(a), y = setup({ ...a, local: false });
  const m = x.w.use(a, 'wrench', 0), e = x.w.spawn(m, x.karts, 0), f = y.w.spawn(JSON.parse(JSON.stringify(m)), y.karts, 0);
  a.x += 900; x.run(1.5); y.run(1.5); assert.deepEqual([e.x, e.y, e.z, e.bounces], [f.x, f.y, f.z, f.bounces]);
});

test('malformed messages are rejected or clamped, floods are capped', () => {
  const ok = { t: 'use', eid: 'a-1', by: 'a', item: 'oil', x: 0, y: 0, z: 0, yaw: 0, back: false, target: null, seed: 1 }, { w, run } = setup();
  for (const bad of [null, 1, 'x', [], {}, { ...ok, item: 'nuke' }, { ...ok, item: '__proto__' }, { ...ok, item: ['oil'] }, { ...ok, item: 'toString' }, { ...ok, x: NaN }, { ...ok, y: '1' },
    { ...ok, z: Infinity }, { ...ok, yaw: null }, { ...ok, eid: '' }, { ...ok, eid: 5 }, { ...ok, eid: 'x'.repeat(200) }, { ...ok, by: undefined }]) assert.equal(w.spawn(bad, [], 0), null);
  assert.equal(w.entities.size, 0);
  const c = validateUse({ ...ok, x: 1e9, y: -1e9, yaw: 1e6, target: { a: 1 }, seed: 'q', v: 1e9, junk: 1 });
  assert.ok(c.x === 2000 && c.y === -60 && Math.abs(c.yaw) <= Math.PI && c.target === null && c.seed === 0 && c.v === 70 && !('junk' in c));
  assert.ok(w.spawn(ok, undefined, 0)); assert.equal(w.spawn(ok, [], 0), null, 'duplicate');
  for (const item of Object.keys(ITEMS)) for (let i = 0; i < 60; i++) w.spawn({ ...ok, item, eid: `b-${item}${i}`, by: 'b', x: 1e9, target: 'ghost', v: -4 }, [], 0);
  assert.ok(w.entities.size <= 96);
  run(10); for (const e of w.entities.values()) assert.ok(Number.isFinite(e.x + e.y + e.z));
});

test('works with the real physics hit resolver', async () => {
  const { createKart } = await import('../src/physics.js');
  const mk = (id, s) => Object.assign(createKart({ id, kind: 'hero', name: id, paint: 0, ai: false, local: true, owner: 'x' }, track, 0), track.place(s, 0), { s, lateral: 0, progress: s });
  const a = mk('a', CITY), b = mk('b', CITY + 25), w = new ItemWorld(track), ev = [], ks = [a, b];
  const go = (item, sec) => { w.spawn(w.use(a, item, 0, false, ks), ks, 0); for (let i = 0; i < sec / TICK; i++) w.step(TICK, i * TICK, ks, ev); };
  b.shieldT = 5; go('wrench', 1); assert.equal(b.shieldT, 0); assert.ok(!(b.spinT > 0)); assert.ok(ev.some((e) => e.t === 'blocked'));
  go('wrench', 1); assert.ok(b.spinT > 0);
  go('paint', 1); assert.ok(b.paintT > 0);
  b.shieldT = 5; go('smoke', 1); assert.equal(b.shieldT, 0); assert.ok(!(b.smokeT > 0), 'a shield keeps the smoke out');
  b.spinT = 0; go('smoke', 1); assert.ok(b.smokeT > 0); assert.equal(b.spinT, 0);
  Object.assign(b, track.place(CITY, -3)); b.vx = b.vz = 0; go('horn', 0.1); assert.ok(Math.hypot(b.vx, b.vz) > 8);
});
