import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack } from '../src/track.js';
import { TICK } from '../src/config.js';
import { createKart, stepKart } from '../src/physics.js';
import { avg, race } from './bots.js';

const track = createTrack('brezany');

for (const difficulty of [0, 1, 2]) {
  test(`brezany: 8 AI karts race 3 laps at difficulty ${difficulty}`, (t) => {
    const laps = []; let own = 0;
    for (const seed of [1, 2]) {
      const r = race(track, { seed, difficulty, items: seed > 1 });
      assert.ok(r.karts.every((k) => k.finished), 'everybody finishes'); assert.ok(r.stuck < 3, `stuck for ${r.stuck} s`);
      laps.push(...r.laps); own += Object.values(r.own).reduce((a, b) => a + b, 0);
    }
    t.diagnostic(`laps ${Math.min(...laps).toFixed(1)} / ${avg(laps).toFixed(1)} / ${Math.max(...laps).toFixed(1)} s, own falls ${own}`);
    assert.ok(avg(laps) > 60 && avg(laps) < 88 && Math.max(...laps) < 100); assert.ok(own <= 4, `${own} fell off alone`);
  });
}

test('brezany: a competent human can win and gets to the jeep', (t) => {
  const ranks = [], wrecks = [];
  for (const seed of [1, 2, 3, 4]) { const r = race(track, { seed, difficulty: 1, items: true, human: true }); assert.ok(r.karts[7].finished); ranks.push(r.karts[7].rank); wrecks.push(r.wrecks.filter((w) => w.id.startsWith('jeep') && w.by === 'me').length); }
  t.diagnostic(`ranks ${ranks.join('')}, jeep wrecks ${wrecks.join('')}`); assert.ok(Math.min(...ranks) <= 3); assert.ok(wrecks.some((n) => n > 0));
});

test('brezany: walls and hedges hold, the cliff does not', () => {
  let fell = 0, tries = 0;
  for (let s = 0; s < track.length; s += 18) for (const side of [-1, 1]) {
    const type = track.edge(s, side).type, p = track.place(s, side * 3), k = createKart({ id: 'k', kind: 'hero' }, track, 0), yaw = p.yaw - side * 0.9;
    Object.assign(k, { x: p.x, y: p.y, z: p.z, yaw, vx: Math.sin(yaw) * 34, vz: Math.cos(yaw) * 34, vy: 0, s, prevS: s, lateral: side * 3, grounded: true, groundY: p.y });
    let now = 0, over = false; const ev = [];
    while (now < 1.6) { now += TICK; stepKart(k, { throttle: 1, brake: 0, steer: 0 }, TICK, track, now, ev); over ||= k.falling; if (!over) assert.ok(Math.abs(k.lateral) < track.edge(k.s, Math.sign(k.lateral) || 1).at + 1.5 || track.edge(k.s, -1).type === 'cliff', `through the ${type} at ${s}: ${k.lateral}`); }
    if (type === 'cliff') { tries++; fell += over; } else if (track.edge(k.s, side).type !== 'cliff') assert.ok(!over, `fell through the ${type} at ${s}`);
  }
  assert.ok(tries > 5 && fell / tries > 0.7, `${fell} of ${tries} went over`);
});
