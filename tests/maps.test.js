import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack } from '../src/track.js';
import { TICK } from '../src/config.js';
import { createKart, stepKart } from '../src/physics.js';
import { MAPS, mapById } from '../src/maps.js';
import DATA from '../src/maps/brezany-data.js';

const pairs = (f, k = 1) => Array.from({ length: f.length / 2 }, (_, i) => [f[i * 2] / k, f[i * 2 + 1] / k]);

test('maps: ids are unique, an unknown id gives the first map', () => {
  assert.equal(new Set(MAPS.map((m) => m.id)).size, MAPS.length);
  for (const m of MAPS) { assert.equal(mapById(m.id), m); assert.ok(m.name && m.blurb); assert.equal(createTrack(m.id).map, m); }
  for (const id of ['nope', undefined, null, '__proto__']) assert.equal(mapById(id), MAPS[0]);
  assert.equal(createTrack().map.id, 'neon');
});

test('the village map names its sources', () => {
  const c = mapById('brezany').credits; assert.ok(c.some(([t, u]) => /OpenStreetMap/.test(t) && u === 'https://www.openstreetmap.org/copyright')); assert.ok(c.some(([t]) => /ČÚZK.*CC BY 4\.0/.test(t)));
});

for (const map of MAPS) {
  const track = createTrack(map.id), { pts, count, length } = track;

  test(`${map.id}: a closed lap whose zones follow each other`, () => {
    for (let i = 0; i < count; i++) { const a = pts[i], b = pts[(i + 1) % count], d = Math.hypot(b.x - a.x, b.z - a.z); assert.ok(d > 0.2 && d < 3 * length / count, `gap of ${d} m at ${a.s}`); assert.ok([a.x, a.y, a.z, a.yaw, a.hw, a.curv].every(Number.isFinite)); }
    const seen = pts.map((p) => p.zone).filter((z, i, l) => z !== l[(i || count) - 1]); assert.equal(new Set(seen).size, seen.length, seen.join(' ')); assert.deepEqual([...seen].sort(), Object.keys(track.zones).sort());
    for (const z of seen) { assert.ok(map.edges[z], `edges for ${z}`); assert.ok(map.colors[z], `minimap colour for ${z}`); }
  });

  test(`${map.id}: ramps, pads and boxes are on the road, only the left side is a cliff`, () => {
    for (const [z] of [...map.ramps, ...map.pads, ...map.boxes]) assert.ok(track.zones[z], z);
    for (const [z, f, lat] of map.pads) assert.ok(Math.abs(lat) + 1.5 < track.sample(track.zoneAt(z, f)).hw, `pad in ${z}`);
    for (const p of pts) assert.notEqual(track.edge(p.s, 1).type, 'cliff');
    assert.ok(pts.some((p) => track.edge(p.s, -1).type === 'cliff'), 'there is a cliff to push the jeep off');
  });

  test(`${map.id}: every boost pad works in its own lane and nowhere else`, () => {
    for (const b of track.boostPads) for (const lane of map.cut ? [0, 1] : [0]) {
      if (lane && (b.s < track.cut.fork || b.s > track.cut.merge)) continue;
      const p = track.lane(lane).place(b.s - 8, b.lateral), k = createKart({ id: 'k' }, track, 0), ev = []; Object.assign(k, { x: p.x, y: p.y, z: p.z, yaw: p.yaw, vx: Math.sin(p.yaw) * 30, vz: Math.cos(p.yaw) * 30, s: b.s - 8, prevS: b.s - 8, lateral: b.lateral, cut: lane, grounded: true, groundY: p.y });
      for (let i = 0; i < 24; i++) stepKart(k, { throttle: 1, brake: 0, steer: 0 }, TICK, track, i * TICK, ev);
      assert.equal(ev.some((e) => e.t === 'boost' && e.src === 'pad'), lane === (b.cut || 0), `pad at ${b.s.toFixed(0)}, lane ${lane}`);
    }
  });

  test(`${map.id}: bends a kart can take, slopes it can climb, no two roads in one place`, () => {
    for (const p of pts) { assert.ok(Math.abs(p.curv) < 1 / 22, `radius ${1 / p.curv} at ${p.s}`); const q = track.sample(p.s + 6); assert.ok(Math.abs(q.y - p.y) / 6 < 0.2, `slope at ${p.s}`); }
    for (let i = 0; i < count; i += 3) for (let j = i + 3; j < count; j += 3) { const a = pts[i], b = pts[j], along = Math.min(b.s - a.s, length - b.s + a.s), d = Math.hypot(a.x - b.x, a.z - b.z); if (along <= 90) continue;
      if (map.ring && [a, b].every((p) => Math.hypot(p.x - map.ring[0], p.z - map.ring[1]) < map.ring[2] + 60)) { if (d < 3) assert.ok(Math.abs(a.y - b.y) < 0.2, `a step of ${(a.y - b.y).toFixed(2)} m between the rounds at ${a.s.toFixed(0)}`); continue; }   // a roundabout is driven over twice
      assert.ok(d > a.hw + b.hw + 3, `${a.s.toFixed(0)} and ${b.s.toFixed(0)} are ${d.toFixed(1)} m apart`); }
  });
}

test('neon: the first map is still the one it was', () => {
  const t = createTrack('neon'); assert.ok(Math.abs(t.length - NEON) < 0.01, `${t.length}`); assert.deepEqual(Object.keys(t.zones).sort(), ['city', 'cliff', 'jungle', 'tunnel1', 'tunnel2']);
});
const NEON = 2069.9052503735093;

test('brezany: real size, houses and trees stand clear of the road', () => {
  const t = createTrack('brezany'), away = (x, z) => { let d = 1e9, n = t.pts[0]; for (let i = 0; i < t.count; i++) { const p = t.pts[i], q = (p.x - x) ** 2 + (p.z - z) ** 2; if (q < d) { d = q; n = p; } } return Math.sqrt(d) - n.hw; };
  assert.ok(t.length > 2500 && t.length < 2800, `${t.length}`); assert.ok(DATA.buildings.length > 700 && DATA.trees.length > 3000);
  for (const [, , flat, , roof] of DATA.buildings) { const p = pairs(flat, 10); assert.match(roof, /^[0-9a-f]{3}$/); for (let i = 0; i < p.length; i++) { const [a, b] = [p[i], p[(i + 1) % p.length]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)); for (let k = 0; k < n; k++) { const d = away(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n); assert.ok(d > 2.2, `a house ${d.toFixed(1)} m from the road at ${a}`); } } }
  for (const [x, z] of DATA.trees) assert.ok(away(x, z) > 0.3, `a tree on the road at ${x}, ${z}`);
});
