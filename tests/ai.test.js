import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack } from '../src/track.js';
import { avg, race } from './bots.js';

const track = createTrack();

for (const difficulty of [0, 1, 2]) {
  test(`8 AI karts race 3 laps at difficulty ${difficulty}`, (t) => {
    const own = {}, laps = []; let cpu = 0, ticks = 0;
    const seeds = [1, 2, 3, 4];
    for (const seed of seeds) {
      const items = seed > 2, r = race(track, { seed, difficulty, items });
      assert.ok(r.karts.every((k) => k.finished), 'everybody finishes');
      assert.deepEqual(r.karts.map((k) => k.rank).sort(), [1, 2, 3, 4, 5, 6, 7, 8]);
      assert.ok(r.stuck < 3, `stuck for ${r.stuck} s`);
      if (items) assert.ok(r.used > 20, `${r.used} items used`);
      laps.push(...r.laps); cpu += r.cpu; ticks += r.ticks;
      for (const [id, n] of Object.entries(r.own)) { const k = id.split('-')[0]; own[k] = (own[k] || 0) + n; }
    }
    t.diagnostic(`laps ${Math.min(...laps).toFixed(1)} / ${avg(laps).toFixed(1)} / ${Math.max(...laps).toFixed(1)} s, own falls ${JSON.stringify(own)}, ${(cpu / ticks).toFixed(3)} ms per tick`);
    assert.ok(avg(laps) > 53 && avg(laps) < 75 && Math.min(...laps) > 48 && Math.max(...laps) < 85);
    for (const [id, n] of Object.entries(own)) assert.ok(n / (seeds.length * 3) < 0.1, `${id} fell off alone ${n} times`);
    assert.ok(cpu / ticks < 0.5, `${cpu / ticks} ms per tick`);
  });
}

test('payback: a competent human wrecks the jeep 1 to 3 times a race and mostly makes the top 4', (t) => {
  const wrecks = [], ranks = [], mine = []; let cliff = 0, alone = 0;
  for (let seed = 1; seed <= 14; seed++) {
    const r = race(track, { seed, difficulty: 1, items: true, human: true }), jeep = r.wrecks.filter((w) => w.id.startsWith('jeep'));
    assert.ok(r.karts[7].finished);
    wrecks.push(jeep.filter((w) => w.by === 'me').length); cliff += jeep.filter((w) => w.by === 'me' && w.cause === 'cliff').length;
    alone += jeep.filter((w) => w.by == null).length; mine.push(r.wrecks.filter((w) => w.id === 'me').length); ranks.push(r.karts[7].rank);
  }
  t.diagnostic(`jeep wrecks ${wrecks.join('')} avg ${avg(wrecks).toFixed(2)} (${cliff} by cliff), alone ${alone}, own wrecks ${avg(mine).toFixed(2)}, ranks ${ranks.join('')}`);
  assert.ok(avg(wrecks) >= 1 && avg(wrecks) <= 3);
  assert.ok(cliff >= 3, 'some of them go over the cliff');
  assert.ok(ranks.filter((r) => r <= 4).length / ranks.length > 0.7);
  assert.ok(avg(mine) < 1, 'and the human is not wrecked all the time');
});
