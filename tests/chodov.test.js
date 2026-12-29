import test from 'node:test';
import assert from 'node:assert/strict';
import DATA from '../src/maps/chodov-data.js';
import { createTrack } from '../src/track.js';
import { TICK } from '../src/config.js';
import { createKart, stepKart } from '../src/physics.js';
import { driveTo } from '../src/ai.js';
import { packKarts, unpackKarts } from '../src/snapshot.js';
import { avg, race } from './bots.js';

const track = createTrack('chodov'), { cut } = track, MALL = 12;
/** A kart on its way at (s, lateral) in one of the lanes, turned `turn` away from the road. */
function put(s, lateral, lane = 0, turn = 0, v = 30) {
  const p = track.lane(lane).place(s, lateral), k = createKart({ id: 'k', kind: 'hero' }, track, 0), yaw = p.yaw + turn;
  return Object.assign(k, { x: p.x, y: p.y, z: p.z, yaw, vx: Math.sin(yaw) * v, vz: Math.cos(yaw) * v, vy: 0, s, prevS: s, lateral, cut: lane, grounded: true, groundY: p.y });
}
/** Drive with the AI's steering in the given lane until `end`; returns the time it took. */
function drive(k, lane, end, limit = 60) {
  const st = { driftCd: 0, wide: 0, wasDrift: false }, out = {}, ev = []; let now = 0;
  while (track.delta(k.s, end) > 0 && now < limit) { now += TICK; driveTo(k, track, { lane: k.s < cut.merge ? lane : 0 }, out, st); stepKart(k, { ...out }, TICK, track, now, ev); }
  assert.ok(now < limit, `stuck at ${k.s}`); return now;
}

for (const difficulty of [0, 1, 2]) test(`chodov: 8 AI karts race 2 laps at difficulty ${difficulty}`, (t) => {
  const laps = []; let own = 0;
  for (const seed of [1, 2]) {
    const r = race(track, { seed, difficulty, items: seed > 1, laps: 2 }); assert.ok(r.karts.every((k) => k.finished), 'everybody finishes'); assert.ok(r.stuck < 3, `stuck for ${r.stuck} s`);
    laps.push(...r.laps); own += Object.values(r.own).reduce((a, b) => a + b, 0);
  }
  t.diagnostic(`laps ${Math.min(...laps).toFixed(1)} / ${avg(laps).toFixed(1)} / ${Math.max(...laps).toFixed(1)} s, own falls ${own}`); assert.ok(avg(laps) > 95 && avg(laps) < 130 && Math.max(...laps) < 150); assert.ok(own <= 4, `${own} fell off alone`);
});

test('chodov: a competent human can win and gets to the jeep', (t) => {
  const ranks = [], wrecks = []; for (const seed of [1, 2, 3]) { const r = race(track, { seed, difficulty: 1, items: true, human: true, laps: 2 }); assert.ok(r.karts[7].finished); ranks.push(r.karts[7].rank); wrecks.push(r.wrecks.filter((w) => w.id.startsWith('jeep') && w.by === 'me').length); }
  t.diagnostic(`ranks ${ranks.join('')}, jeep wrecks ${wrecks.join('')}`); assert.ok(Math.min(...ranks) <= 3);
});

for (const lane of [0, 1]) test(`chodov: ${lane ? 'the shortcut' : 'the lap'}: walls hold, the ponds do not`, () => {
  let fell = 0, tries = 0; const T = track.lane(lane);
  for (let s = lane ? cut.start + 4 : 0; s < (lane ? cut.end - 60 : track.length); s += lane ? 6 : 12) for (const side of [-1, 1]) {
    const type = T.edge(s, side).type, k = put(s, side * 3, lane, -side * 0.9, 34), s0 = s; let now = 0, over = false; const ev = [];
    while (now < 1.6) {
      now += TICK; stepKart(k, { throttle: 1, brake: 0, steer: 0 }, TICK, track, now, ev); over ||= k.falling; const L = track.lane(k.cut);
      if (!over) assert.ok(Math.abs(k.lateral) < L.edge(k.s, Math.sign(k.lateral) || 1).at + 1.5 || L.edge(k.s, -1).type === 'cliff', `through the ${type} at ${s}: ${k.lateral}`);
      assert.ok(Math.abs(track.delta(s0, k.s)) < 110, `jumped from ${s0} to ${k.s}`);
    }
    if (type === 'cliff') { tries++; fell += over; } else if (track.lane(k.cut).edge(k.s, side).type !== 'cliff') assert.ok(!over, `fell through the ${type} at ${s}`);
  }
  if (!lane) assert.ok(tries > 5 && fell / tries > 0.7, `${fell} of ${tries} went over`);
});

test('chodov: the roundabout has to be driven round once', () => {
  const [x, z, r] = track.ring; let turned = 0, last = null;
  for (const p of track.pts) { if (Math.hypot(p.x - x, p.z - z) > r + 6) continue; const a = Math.atan2(p.x - x, p.z - z); if (last != null) turned += Math.atan2(Math.sin(a - last), Math.cos(a - last)); last = a; }
  assert.ok(Math.abs(turned) > 2 * Math.PI * 1.05, `the lap goes round ${(turned / 2 / Math.PI).toFixed(2)} times`); assert.ok(cut.start > track.zones.mall.start && !track.pts.some((p) => p.s > cut.start && Math.hypot(p.x - x, p.z - z) < r + 6), 'the shortcut starts after it');
  // wherever and however hard one pushes sideways, s never jumps to the other round
  for (let s = track.zones.mall.start + 300; s < cut.start; s += 4) for (const turn of [-1.4, -0.7, 0.7, 1.4]) {
    const k = put(s, turn > 0 ? 3 : -3, 0, turn, 40); let now = 0, was = k.s; while (now < 1.5) { now += TICK; stepKart(k, { throttle: 1, brake: 0, steer: 0 }, TICK, track, now, []); assert.ok(Math.abs(track.delta(was, k.s)) < 6, `from ${was.toFixed(0)} to ${k.s.toFixed(0)}`); was = k.s; }
  }
});

test('chodov: the garage is a real shortcut and keeps the lap count right', (t) => {
  const from = cut.start - 60, to = cut.end + 40, a = put(from, 0), b = put(from, 5.5); a.progress = b.progress = from; a.lap = b.lap = 1; a._exitS = b._exitS = from;
  const road = drive(a, 0, to), garage = drive(b, 1, to); t.diagnostic(`road ${road.toFixed(1)} s, garage ${garage.toFixed(1)} s`);
  assert.equal(a.cut, 0); assert.equal(b.cut, 0, 'back on the road'); assert.ok(garage < road - 0.8 && garage > road - 5, `${garage} against ${road}`); assert.ok(Math.abs(a.progress - b.progress) < 3, `${a.progress} ${b.progress}`);
  const c = put(from, 5.5); drive(c, 1, (cut.fork + cut.merge) / 2); assert.equal(c.cut, 1); assert.equal(track.lane(1).sample(c.s).zone, 'garage');
});

test('chodov: the lap and the shortcut meet without a step', () => {
  const [A, B] = [track.lane(0), track.lane(1)]; for (const s of [cut.start + 3, (cut.start + cut.fork) / 2, (cut.merge + cut.end) / 2, cut.end - 3]) { const q = B.place(s, 0), p = A.project(q.x, q.z, s), y = A.place(p.s, p.lateral).y; assert.ok(Math.abs(y - q.y) < 0.12, `${(y - q.y).toFixed(2)} m at ${s}`); }
});

test('chodov: a kart far along the lap and in the shortcut survives the network', () => {
  for (const [s, lane] of [[track.length - 1, 0], [2700, 1], [3300, 0]]) { const k = put(s, 2, lane), o = unpackKarts(packKarts([{ ...k, id: 1, local: true }], 1)).karts[0]; assert.ok(Math.abs(o.s - s) < 0.06, `${o.s} ${s}`); assert.equal(o.cut, lane); }
});

test('chodov: real size, houses and trees stand clear of both lanes', () => {
  assert.ok(track.length > 3900 && track.length < 4050, `${track.length}`); assert.ok(DATA.buildings.length > 450 && DATA.trees.length > 5000);
  const pts = [...track.pts, ...cut.pts.filter((p) => p.s >= cut.start && p.s <= cut.end)], away = (x, z) => { let d = 1e9, n = pts[0]; for (const p of pts) { const q = (p.x - x) ** 2 + (p.z - z) ** 2; if (q < d) { d = q; n = p; } } return Math.sqrt(d) - n.hw; }; let malls = 0;
  for (const [kind, , flat, , roof] of DATA.buildings) {
    assert.match(roof, /^[0-9a-f]{3}$/); if (kind === MALL) { malls++; continue; } const p = []; for (let i = 0; i < flat.length; i += 2) p.push([flat[i] / 10, flat[i + 1] / 10]);
    for (let i = 0; i < p.length; i++) { const [a, b] = [p[i], p[(i + 1) % p.length]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)); for (let k = 0; k < n; k++) { const d = away(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n); assert.ok(d > 1.6, `a house ${d.toFixed(1)} m from the road at ${a}`); } }
  }
  assert.ok(malls > 0, 'the shopping centre is there'); for (const [x, z] of DATA.trees) assert.ok(away(x, z) > 0.3, `a tree on the road at ${x}, ${z}`);
});
