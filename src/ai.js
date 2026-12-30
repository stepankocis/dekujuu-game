// AI drivers. PURE: no three, no DOM.  aiInput() = decide where to be on the road + driveTo() to get there.
import { turnRate, driftRate, edgeAt, TUNE } from './physics.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export const AI = {
  base: [0.85, 0.91, 0.95],      // top speed factor per difficulty
  band: 0.08,                    // rubber band to the best human
  jeepBand: 0.2, jeepLead: 6, jeepBase: 0.9, topMax: 1.2,
  cliffLead: 7, cliffGapScale: 15,   // by the valley the jeep likes to drive right next to you
  cutLook: 80, cutShare: 0.3,    // takes the shortcut this often; decides this many metres before it
  rampPrep: 70, rampHug: 0.15,   // the jeep leaves the cliff edge this many metres before a ramp
};

// ------------------------------------------------------------------ racing line
/** Minimum-curvature line, cached on the track: Float32Arrays indexed like track.pts. lat = lateral, curv = signed (+ right). */
export function racingLine(track) {
  if (track._line) return track._line;
  const n = track.count, pts = track.pts, lat = new Float64Array(n), lo = new Float64Array(n), hi = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = pts[i], soft = edgeAt(track, p.s, -1).type === 'cliff';
    lo[i] = -(p.hw - (soft ? 3 : 2.2)); hi[i] = p.hw - 2.2;
  }
  // relax: pull every point towards the chord of its neighbours, coarse to fine
  for (const [h, it] of [[16, 60], [8, 60], [4, 80], [2, 80], [1, 40]]) {
    for (let r = 0; r < it; r++) {
      for (let i = 0; i < n; i++) {
        const a = pts[(i - h + n) % n], b = pts[(i + h) % n], p = pts[i], la = lat[(i - h + n) % n], lb = lat[(i + h) % n];
        const mx = (a.x - a.tz * la + b.x - b.tz * lb) / 2, mz = (a.z + a.tx * la + b.z + b.tx * lb) / 2;
        const want = (mx - p.x) * -p.tz + (mz - p.z) * p.tx;
        lat[i] = clamp(lat[i] + (want - lat[i]) * 0.9, lo[i], hi[i]);
      }
    }
  }
  const X = (i) => pts[i].x - pts[i].tz * lat[i], Z = (i) => pts[i].z + pts[i].tx * lat[i], curv = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i - 4 + n) % n, b = (i + 4) % n;
    const x1 = X(i) - X(a), z1 = Z(i) - Z(a), x2 = X(b) - X(i), z2 = Z(b) - Z(i), l1 = Math.hypot(x1, z1), l2 = Math.hypot(x2, z2);
    curv[i] = -(z1 * x2 - x1 * z2) / (l1 * l2) / ((l1 + l2) / 2);
  }
  const line = { lat, curv };
  Object.defineProperty(track, '_line', { value: line, enumerable: false });
  return line;
}

const idx = (track, s) => ((Math.round(s / track.step) % track.count) + track.count) % track.count;
/** Mean signed curvature of the racing line between s+a and s+b metres. */
function curvAhead(track, line, s, a, b) {
  let sum = 0, c = 0;
  for (let d = a; d <= b; d += 6) { sum += line.curv[idx(track, s + d)]; c++; }
  return sum / c;
}

// ------------------------------------------------------------------ driving
const Q = {};
/**
 * Steer towards `lateral(s ahead)`: racing line + offset, or an absolute lateral when opts.absolute.
 * opts: { offset, absolute, drift:bool, careful:0..1, lane: 1 to drive for the shortcut }. Fills and returns `out`.
 */
export function driveTo(kart, track, opts, out, st) {
  track = track.lane(opts.lane ?? kart.cut);
  const line = racingLine(track), v = Math.max(kart.speed, 0);
  const look = 7 + v * (opts.look || 0.42);
  const j = idx(track, kart.s + look), p = track.sample(kart.s + look, Q);
  const m = 1.6;
  let lat = opts.absolute != null ? opts.absolute : line.lat[j] + (opts.offset || 0);
  const cliff = edgeAt(track, kart.s + look, -1).type === 'cliff';
  lat = clamp(lat, -(p.hw - (cliff ? opts.cliffGap ?? 2.6 : m)), p.hw - m);
  const tx = p.x + p.rx * lat - kart.x, tz = p.z + p.rz * lat - kart.z, dist = Math.hypot(tx, tz) || 1;

  // where the kart is really going (heading, corrected for slide)
  const dir = v > 6 ? Math.atan2(kart.vx, kart.vz) : kart.yaw, aim = Math.atan2(tx, tz);
  const err = wrapAngle(kart.yaw + 0.8 * wrapAngle(dir - kart.yaw) - aim);   // + = target is to the right
  let need = 2 * Math.sin(clamp(err, -1.5, 1.5)) * Math.max(v, 8) / dist;                   // yaw rate for the arc through it
  if (Math.abs(err) > 1.5) need = Math.sign(err) * 3;

  // ---- drift through long tight bends
  const cNow = curvAhead(track, line, kart.s, 0, 18), cSoon = curvAhead(track, line, kart.s, 8, 38);
  let drift = false, steer;
  if (kart.drift) {
    const w = need * kart.drift, k = clamp(v / 36, 0.85, 1.12), into = (w / k - TUNE.driftBase) / TUNE.driftMod;
    steer = clamp(into, -1, 1) * kart.drift;
    st.wide = into < -1.25 ? st.wide + 1 : 0;
    // hold for the next spark level while the bend still allows it
    drift = st.wide < 7 && !(into < -0.7 && kart.driftLevel > 0 && Math.abs(cSoon) < 0.012);
  } else {
    steer = clamp(need / Math.max(turnRate(v), 0.3), -1, 1);
    const turn = Math.sign(cSoon);
    if (opts.drift && kart.grounded && v > 20 && Math.abs(cSoon) > 1 / 62 && cNow * turn > 1 / 90 && need * turn > 0.3 && st.driftCd <= 0) {
      if (kart._armed) { drift = true; steer = turn * Math.max(0.5, Math.abs(steer)); }
      else { drift = !kart._held; steer = turn * Math.max(0.5, Math.abs(steer)); }
      st.wide = 0;
    }
  }
  if (st.wasDrift && !kart.drift) st.driftCd = 0.35;
  st.wasDrift = !!kart.drift;

  // ---- speed: lift or brake when the bend ahead needs more than the kart has
  let throttle = 1, brake = 0;
  const limit = kart.drift ? 1.55 : turnRate(v) * 1.02;
  let worst = 0;
  for (let d = 4; d < 8 + v * 0.75; d += 6) worst = Math.max(worst, Math.abs(line.curv[idx(track, kart.s + d)]));
  const over = v * worst / (opts.drift ? Math.max(limit, 1.35) : limit);
  if (over > 1.25) { throttle = 0; brake = 0.35; } else if (over > 1.06) throttle = 0.35;
  if (Math.abs(err) > 0.9 && v > 14) { throttle = 0.2; brake = 0.5; }

  // ---- never slide into the valley or a wall
  const here = track.sample(kart.s, Q), vl = kart.vx * here.rx + kart.vz * here.rz;
  const side = kart.lateral + vl * 0.5 < 0 ? -1 : 1, e = edgeAt(track, kart.s, side);
  const room = e.at - Math.abs(kart.lateral + vl * 0.45), slack = e.type === 'cliff' ? (opts.edgeGap ?? 1.9) : 1.2;
  if (room < slack && vl * side > 0.5) {
    steer = clamp(steer - side * clamp((slack - room) * 0.7 + 0.2, 0, 1.6), -1, 1);
    if (e.type === 'cliff' && room < 0.4) { throttle = 0.3; if (v > 22) brake = 0.4; if (kart.drift === side) drift = false; }
  }
  out.steer = steer; out.throttle = throttle; out.brake = brake; out.drift = drift;
  return out;
}

// ------------------------------------------------------------------ brain
const hash = (id) => { let h = 2166136261; const s = String(id); for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
function brain(kart) {
  if (kart._ai) return kart._ai;
  return (kart._ai = {
    seed: hash(kart.id) || 1, out: { steer: 0, throttle: 1, brake: 0, drift: false, use: false, back: false }, opts: {},
    offset: 0, avoid: 0, lane: 0, laneT: 0, itemT: 0, lastItem: null, swipeT: 0, swipeCd: 2, swipeSide: 0,
    cutLap: -1, wantCut: false, stuckT: 0, reverseT: 0, driftCd: 0, wide: 0, wasDrift: false, thinkT: 0,
  });
}
function rnd(st) { st.seed = (Math.imul(st.seed, 1664525) + 1013904223) >>> 0; return st.seed / 4294967296; }

export function aiInput(kart, karts, track, now, dt, difficulty = 1, itemsView = null) {
  const st = brain(kart), out = st.out, o = st.opts;
  out.use = false; out.back = false;
  if (kart.wreckT > 0 || kart.falling) { out.steer = 0; out.throttle = 0; out.brake = 0; out.drift = false; st.stuckT = 0; return out; }
  st.driftCd -= dt; st.swipeCd -= dt; st.laneT -= dt;
  const cut = track.cut; let lane = kart.cut;
  if (cut) { // make up its mind once a lap, well before the mouth of the shortcut
    const d = track.delta(kart.s, cut.start);
    if (d > 0 && d < AI.cutLook) { if (st.cutLap !== kart.lap) { st.cutLap = kart.lap; st.wantCut = rnd(st) < AI.cutShare; } } else if (d < cut.start - cut.fork) st.wantCut = false;
    if (st.wantCut) lane = 1;
  }
  track = track.lane(lane);
  const jeep = kart.kind === 'jeep', hw = track.pts[idx(track, kart.s)].hw;
  const onCliff = edgeAt(track, kart.s, -1).type === 'cliff', soonCliff = onCliff || edgeAt(track, kart.s + 30, -1).type === 'cliff';

  // ---- the people that matter
  let lead = null, target = null, tGap = 1e9, block = null, ahead = null, aheadGap = 1e9;
  for (const k of karts) {
    if (k === kart || k.wreckT > 0 || k.falling) continue;
    if (!k.ai && !k.finished && (!lead || k.progress > lead.progress)) lead = k;
    const near = k.cut === kart.cut ? track.delta(kart.s, k.s) : 1e9;   // on the road, whatever the lap; not in the other lane
    if (near > -16 && near < 26 && !k.ai && Math.abs(near) < Math.abs(tGap)) { target = k; tGap = near; }
    if (near > 1.5 && near < aheadGap) { ahead = k; aheadGap = near; }
    if (near < -3 && near > -18 && !k.ai) block = k;
  }

  // ---- gentle rubber band to the best human: +-8 %, more for the rival, who must stay within ramming distance
  const b0 = AI.base[difficulty] ?? AI.base[1], base = jeep ? Math.max(b0, AI.jeepBase) : b0;
  let band = 0;
  if (lead) {
    const gap = lead.progress - kart.progress + (jeep ? (soonCliff ? AI.cliffLead : AI.jeepLead) : kart.kind === 'police' ? -14 : 0);   // where it would like to be
    band = jeep ? (clamp(gap / (soonCliff ? AI.cliffGapScale : 60), -1, 1) + clamp((gap - 60) / 60, 0, 1) * 0.5) * AI.jeepBand : clamp(gap / 90, -1, 1) * AI.band;
    if (difficulty >= 2 && band < 0 && !jeep) band *= 0.5;
  } else band = (kart.rank > 4 ? 0.02 : 0);
  kart.topK = clamp(base * (jeep ? 1.015 : 1) + (kart.finished ? -0.1 : band), 0.78, AI.topMax);

  // ---- where on the road
  if (st.laneT <= 0) { st.laneT = 2 + rnd(st) * 3; st.lane = (rnd(st) * 2 - 1) * (difficulty >= 2 ? 1 : 1.8); }
  let offset = st.lane, absolute = null, edgeGap = 1.9, cliffGap = 2.6, look = 0.42;
  const line = racingLine(track), lineLat = line.lat[idx(track, kart.s + 14)];

  if (jeep && soonCliff) {                                       // likes the view, which is the whole idea
    const scared = kart.armor < 45;
    offset = (-(hw - 3.1) - lineLat) * 0.7 + (scared ? Math.sin(now * 4.3) * 1.5 : Math.sin(now * 1.3) * 0.6);
    // no steering in the air: take the ramp on the racing line, not beside the valley
    for (const r of track.ramps) { const d = track.delta(kart.s, r.s); if (d > -45 && d < AI.rampPrep) offset *= AI.rampHug; }
    edgeGap = 1.6; cliffGap = 2.3;
  }
  if (!kart.item && !target && !kart.finished) {                 // line up with an item box
    for (const b of track.itemBoxes) {
      const d = track.delta(kart.s, b.s); if ((b.cut || 0) !== lane) continue;
      if (d > 6 && d < 45 && Math.abs(b.lateral - lineLat - st.lane) < 2.1) { offset = b.lateral - line.lat[idx(track, b.s)]; break; }
    }
  }
  if (target && !kart.finished) {
    const dl = target.lateral - kart.lateral, alongside = Math.abs(tGap) < 4;
    const towardsCliff = onCliff && dl < 0;
    // side-swipe / PIT manoeuvre
    if (st.swipeT <= 0 && st.swipeCd <= 0 && alongside && Math.abs(dl) < 6 && Math.abs(dl) > 1.5 && !(towardsCliff && kart.lateral < -hw + 4.5)
      && !(onCliff && dl > 0 && jeep && rnd(st) < 0.5)) {
      st.swipeT = 0.55; st.swipeSide = Math.sign(dl);
      st.swipeCd = (jeep ? 3.2 : 4) - difficulty * 0.7 + rnd(st) * 2;
    }
    if (st.swipeT > 0) { absolute = target.lateral + st.swipeSide * 1.5; look = 0.2; }
    else if (jeep && block && !alongside) offset += clamp(block.lateral - lineLat - offset, -3, 3) * (0.35 + 0.15 * difficulty);
    else if (kart.kind === 'police' && tGap > 3 && !onCliff) offset += clamp(target.lateral - lineLat - offset, -4, 4) * 0.7;
  }
  st.swipeT -= dt;

  // ---- go round slower karts and anything nasty on the road
  let avoid = 0;
  if (ahead && aheadGap < 16 && st.swipeT <= 0) {
    const dl = ahead.lateral - kart.lateral;
    if (Math.abs(dl) < 2.4 && kart.speed > ahead.speed - 1 && !(kart.kind === 'police' && !ahead.ai)) {
      const right = ahead.lateral < (onCliff ? 3 : 0) ? 1 : -1;
      avoid = right * 3.2;
    }
  }
  if (itemsView) {
    const list = typeof itemsView.values === 'function' ? itemsView.values() : itemsView;
    for (const it of list) {
      const type = it.type || it.item;
      if (type !== 'oil' && type !== 'puddle') continue;
      const ddx = it.x - kart.x, ddz = it.z - kart.z;
      if (ddx * ddx + ddz * ddz > 1200) continue;
      const q = track.project(it.x, it.z, kart.s, Q), d = track.delta(kart.s, q.s);
      if (d < 1 || d > 30 || rnd(st) < 0.02) continue;
      const want = lineLat + offset, gap = want - q.lateral;
      const at = Math.abs(kart.lateral - q.lateral) < Math.abs(gap) ? kart.lateral - q.lateral : gap;
      if (Math.abs(at) < 3.4) avoid = (q.lateral > hw - 5 ? -1 : q.lateral < -(hw - 5) ? 1 : at >= 0 ? 1 : -1) * 4 + (q.lateral - want);
    }
  }
  st.avoid += (avoid - st.avoid) * Math.min(1, 5 * dt);
  st.offset += (offset - st.offset) * Math.min(1, 3 * dt);
  o.offset = st.offset + st.avoid; o.absolute = absolute; o.drift = difficulty >= 1 && st.swipeT <= 0;
  o.edgeGap = edgeGap; o.cliffGap = cliffGap; o.look = look; o.lane = lane;
  driveTo(kart, track, o, out, st);
  if (kart.paintT > 0 || kart.smokeT > 0) out.steer = clamp(out.steer + Math.sin(now * 5 + st.seed % 7) * (onCliff ? 0.15 : 0.35), -1, 1);

  // ---- stuck: back up and try again
  if (kart.speed < 2.5 && kart.spinT <= 0 && st.reverseT <= 0) { st.stuckT += dt; if (st.stuckT > 1.5) { st.reverseT = 0.9; st.stuckT = 0; } }
  else st.stuckT = 0;
  if (st.reverseT > 0) { st.reverseT -= dt; out.throttle = 0; out.brake = 1; out.steer = -out.steer; out.drift = false; }

  if (kart.item && !kart.finished) useItem(kart, karts, track, now, dt, difficulty, st, out, onCliff, line);
  else { st.lastItem = null; st.itemT = 0; }
  return out;
}

function useItem(kart, karts, track, now, dt, difficulty, st, out, onCliff, line) {
  if (st.lastItem !== kart.item) { st.lastItem = kart.item; st.itemT = 0; st.wait = 0.8 + rnd(st) * (3 - difficulty); }
  st.itemT += dt;
  if (st.itemT < st.wait || kart.spinT > 0) return;
  const old = st.itemT > 11;
  let front = 1e9, back = 1e9, frontLat = 9, ring = 0, prey = false;
  const s = Math.sin(kart.yaw), c = Math.cos(kart.yaw);
  for (const k of karts) {
    if (k === kart || k.wreckT > 0 || k.falling) continue;
    const dx = k.x - kart.x, dz = k.z - kart.z, f = dx * s + dz * c, l = Math.abs(-dx * c + dz * s), d = Math.hypot(dx, dz);
    if (f > 0 && l < 3 + f * 0.12 && f < front) { front = f; frontLat = l; }
    if (f < 0 && l < 4 && -f < back) back = -f;
    if (d < 7.5) { ring++; if (onCliff && k.lateral < kart.lateral - 1) prey = true; }
  }
  let use = false;
  switch (kart.item) {
    case 'nitro': use = Math.abs(curvAhead(track, line, kart.s, 0, 55)) < 0.011 && !kart.drift && Math.abs(kart.lateral) < 7; break;
    case 'wrench': use = front > 5 && front < 38 && frontLat < 1.2 + front * 0.05; if (!use && back < 9) { use = true; out.back = true; } break;
    case 'drone': use = kart.rank > 1; break;
    case 'oil': use = back < 18 && back > 3; break;
    case 'paint': use = front > 8 && front < 45; break;
    case 'smoke': use = front > 8 && front < 45; if (back < 30 && back > 4) { use = true; out.back = true; } break;
    case 'shield': use = back < 14 || onCliff || st.itemT > 5; break;
    case 'horn': use = prey || ring >= 2 || (ring === 1 && !onCliff && st.itemT > 3); break;
    default: use = true;
  }
  if (use || old) { out.use = true; st.itemT = st.wait - 0.5; }    // asks again half a second later if it did not go off
}
