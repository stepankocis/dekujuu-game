import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack } from '../src/track.js';
import { TICK } from '../src/config.js';
import { createKart, stepKart, collideKarts, rankKarts, edgeAt } from '../src/physics.js';
import { aiInput, driveTo, racingLine } from '../src/ai.js';
import { ItemWorld } from '../src/items.js';

const track = createTrack();
const rngOf = (a) => () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const sum = (a) => a.reduce((x, y) => x + y, 0), avg = (a) => sum(a) / a.length;

/**
 * A competent human: racing line with some wobble and 0.1 s of reaction time; next to the jeep they aim at it,
 * on the cliff road from the right hand side; items are used sensibly.
 */
function humanBot(seed) {
  const rng = rngOf(seed * 77 + 5), st = { driftCd: 0, wide: 0, wasDrift: false }, out = {}, wheel = [];
  let wobble = 0, wobbleT = 0, itemT = 0, swingCd = 0;
  return (k, karts) => {
    const jeep = karts.find((j) => j.kind === 'jeep'), gap = track.delta(k.s, jeep.s);
    const prey = !(jeep.wreckT > 0) && !jeep.falling && !(jeep.invulnT > 0);
    const onCliff = edgeAt(track, k.s, -1).type === 'cliff' && edgeAt(track, k.s + 12, -1).type === 'cliff';
    if ((wobbleT -= TICK) <= 0) { wobbleT = 0.5 + rng(); wobble = (rng() * 2 - 1) * 1.6; }
    swingCd -= TICK;
    const o = { offset: wobble, drift: true, cliffGap: 3, edgeGap: 2.2 }, dl = jeep.lateral - k.lateral;
    if (prey && gap > -5 && gap < 22) {
      if (onCliff && Math.abs(gap) < 3.2 && swingCd <= 0 && dl < -1.5) {
        Object.assign(o, { absolute: jeep.lateral - 1, look: 0.2, cliffGap: 2, edgeGap: 1.2, drift: false });
        if (dl > -2.3) swingCd = 0.9;
      } else if (onCliff) o.absolute = jeep.lateral + 4.6;
      else if (gap > 4) o.offset = Math.max(-3, Math.min(3, jeep.lateral - racingLine(track).lat[Math.round(k.s / track.step) % track.count]));
    }
    driveTo(k, track, o, out, st);
    wheel.push(out.steer);
    let use = false;
    itemT = k.item ? itemT + TICK : 0;
    if (itemT > 1) {
      if (k.item === 'horn') use = (prey && onCliff && dl < 0 && Math.hypot(jeep.x - k.x, jeep.z - k.z) < 8) || itemT > 14;
      else if (k.item === 'nitro') use = Math.abs(track.sample(k.s + 25).curv) < 0.01;
      else if (k.item === 'wrench') use = itemT > 10 || karts.some((j) => { const g = track.delta(k.s, j.s); return j !== k && g > 5 && g < 30 && Math.abs(j.lateral - k.lateral) < 2; });
      else use = true;
    }
    return { ...out, steer: wheel.length > 6 ? wheel.shift() : 0, use, back: false };
  };
}

/** Headless race: 8 karts, 1 jeep; with `human` the last grid slot is the bot above. */
function race({ seed, difficulty, items = false, human = false, laps = 3 }) {
  const rng = rngOf(seed), world = items ? new ItemWorld(track, { rng }) : null, drive = humanBot(seed);
  const karts = Array.from({ length: 8 }, (_, i) => createKart({ id: human && i === 7 ? 'me' : `${i === 3 ? 'jeep' : 'k' + i}-${seed}`,
    kind: i === 3 ? 'jeep' : i % 2 && !(human && i === 7) ? 'police' : 'hero', ai: !(human && i === 7) }, track, i));
  for (const k of karts) k.lapsTotal = laps;
  const r = { karts, wrecks: [], own: {}, laps: [], stuck: 0, cpu: 0, ticks: 0, used: 0 }, since = {}, slow = {}, ev = [], me = human && karts[7];
  let now = 0;
  while (now < 400 && !(me ? me.finished : karts.every((k) => k.finished))) {
    now += TICK; ev.length = 0;
    const t0 = performance.now();
    for (const k of karts) {
      const inp = k.ai ? aiInput(k, karts, track, now, TICK, difficulty, world?.entities) : drive(k, karts);
      if (world && inp.use && k.item) { const m = world.use(k, k.item, now, inp.back, karts); if (m) { r.used++; world.spawn(m, karts, now); } }
      stepKart(k, inp, TICK, track, now, ev);
    }
    collideKarts(karts, TICK, now, ev);
    r.cpu += performance.now() - t0; r.ticks++;
    world?.step(TICK, now, karts, ev); rankKarts(karts);
    for (const e of ev) {
      if (e.t === 'wreck') r.wrecks.push({ ...e });
      if (e.t === 'fall' && e.by == null) r.own[e.id] = (r.own[e.id] || 0) + 1;
      if (e.t === 'lap' || e.t === 'finish') { if (since[e.id]) r.laps.push(now - since[e.id]); since[e.id] = now; }
    }
    for (const k of karts) {
      if (!Number.isFinite(k.x + k.y + k.z + k.vx + k.vy + k.vz + k.yaw + k.progress + k.speed)) assert.fail(`NaN in ${k.id} at ${now}`);
      slow[k.id] = Math.abs(k.speed) < 3 && !(k.wreckT > 0) && !k.falling && !(k.spinT > 0) ? (slow[k.id] || 0) + TICK : 0;
      r.stuck = Math.max(r.stuck, slow[k.id]);
    }
  }
  return r;
}

for (const difficulty of [0, 1, 2]) {
  test(`8 AI karts race 3 laps at difficulty ${difficulty}`, (t) => {
    const own = {}, laps = []; let cpu = 0, ticks = 0;
    const seeds = [1, 2, 3, 4];
    for (const seed of seeds) {
      const items = seed > 2, r = race({ seed, difficulty, items });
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
    const r = race({ seed, difficulty: 1, items: true, human: true }), jeep = r.wrecks.filter((w) => w.id.startsWith('jeep'));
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
