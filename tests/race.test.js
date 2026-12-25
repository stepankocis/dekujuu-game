import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack } from '../src/track.js';
import { Race, makeRoster } from '../src/race.js';
import { ITEMS } from '../src/config.js';

const track = createTrack();
/** Two clients joined by a perfect wire, driven by one fake clock. */
function pair() {
  let t = 0; const wire = []; const clock = () => t, races = {}, log = { p1: [], p2: [] };
  const mk = (id) => ({ isHost: id === 'p1', hostId: 'p1', players: [], send: (m) => wire.push([id, null, m]), sendTo: (to, m) => wire.push([id, to, m]), sendState: (d) => wire.push([id, 'state', d]) });
  const roster = makeRoster([{ owner: 'p1', name: 'A', paint: 0 }, { owner: 'p2', name: 'B', paint: 1 }]);
  for (const id of ['p1', 'p2']) races[id] = new Race({ track, roster: JSON.parse(JSON.stringify(roster)), laps: 1, startAt: 1, clock, net: mk(id), myOwner: id, onEvent: (e) => log[id].push(e) });
  const step = (n, input = {}) => { for (let i = 0; i < n; i++) { t += 1 / 60; for (const id in races) races[id].update(1 / 60, { steer: 0, throttle: 1, brake: 0, drift: false, use: false, back: false, ...input[id] }); for (const [from, to, m] of wire.splice(0)) for (const id in races) if (id !== from && (to === 'state' || to == null || to === id)) to === 'state' ? races[id].state(from, m) : races[id].message(from, JSON.parse(JSON.stringify(m))); } };
  return { a: races.p1, b: races.p2, step, log };
}

test('every item used on one client exists on both', () => {
  for (const item of Object.keys(ITEMS)) {
    const { a, b, step, log } = pair(); step(90); b.me.item = item; b.me.spinT = 0; step(1, { p2: { use: true } });
    assert.equal(b.me.item, null, item); assert.ok(log.p1.some((e) => e.t === 'use' && e.item === item), item);
    if (!['nitro', 'shield', 'runaway'].includes(item)) { assert.equal(b.items.entities.size, 1, item); assert.equal(a.items.entities.size, 1, item); }
  }
});
test('each client simulates its own karts and sees the others close by', () => {
  const { a, b, step } = pair(); step(400);
  assert.equal(a.me.name, 'A'); assert.equal(b.me.name, 'B'); assert.equal(b.karts.filter((k) => k.local).length, 1); assert.equal(a.karts.filter((k) => k.local).length, 7);
  for (const k of a.karts) { const o = b.byId.get(k.id); assert.ok(Math.hypot(k.x - o.x, k.z - o.z) < 12, k.name); }
});
test('a client can only speak for its own kart', () => {
  const { a, step } = pair(); step(90); const jeep = a.jeep.id, before = a.me.jeepWrecks;
  a.message('p2', { t: 'ev', e: { t: 'wreck', id: jeep, by: 3, x: 0, y: 0, z: 0 } }); a.message('p2', { t: 'ev', e: { t: 'finish', id: a.me.id, time: 1 } }); a.message('p2', { t: 'bump', id: jeep, ix: NaN, iz: 0, by: 3 }); a.message('p2', { t: 'takeover', id: a.me.id }); a.message('p2', { t: 'ev' }); a.message('p2', {});
  assert.equal(a.me.finished, false); assert.equal(a.me.jeepWrecks, before); assert.equal(a.karts.every((k) => k.jeepWrecks === 0), true); assert.equal(a.me.ai, false);
});
test('ramming the remote jeep moves it on the host, and the wreck is credited on both sides', () => {
  const { a, b, step } = pair(); step(90); const j = a.jeep;
  j.armor = 5; j.invulnT = 0; a.message('p2', { t: 'bump', id: j.id, ix: 3, iz: 3, by: b.me.id, dmg: 20 }); step(30);
  assert.ok(j.wreckT > 0); assert.equal(a.byId.get(b.me.id).jeepWrecks, 1); assert.equal(b.me.jeepWrecks, 1);
});
test('a leaver is driven home by the host and the race still ends with the same results for both', () => {
  const { a, b, step, log } = pair(); step(90); a.playerLeft('p2'); assert.equal(a.byId.get(b.me.id).ai, true); assert.equal(a.byId.get(b.me.id).local, true);
  a.me.progress = track.length * 2 - 1; step(420); const r = log.p1.find((e) => e.t === 'results'); assert.ok(r); assert.equal(r.rows.length, 8); assert.equal(r.rows[0].id, a.me.id);
});
