// Arcade kart physics, kart-kart contact, hits, wrecks, laps. PURE: no three, no DOM.
// Order per tick: stepKart() for every LOCAL kart, then collideKarts(all), then rankKarts(all).
//
// Extra kart fields beyond the contract (all readable by views):
//   groundY   road height under the kart (shadow); y does NOT include hopY
//   bumpT     >0 for a second after a real shove: low grip, no cliff magnet
//   offroad   on the grass; rumble 0..1 on the cliff verge; slipT slipstream build-up 0..1
//   trick     true while a ramp trick is pending
//   topK      top speed factor (AI rubber banding); stallT wheelspin after a botched start
//   behind    metres behind the leading player (rankKarts); help 0..1 the catch-up it earns a player (comeback.js)
//   runawayT  seconds left of the No Brakes item: on rails, cannot be hit, spins whoever is in the way
//   cut       1 in the shortcut, else 0: which lane of the track s and lateral belong to (track.lane)
//   pitch     + = nose up, roll + = right side down (radians)
import {
  GRAVITY, VALLEY_Y, RESPAWN_TIME, JEEP_ARMOR, DEFAULT_LAPS,
} from './config.js';
import { COMEBACK, RUNAWAY, helpAt, runawayTime } from './comeback.js';

export const TUNE = {
  top: 36, accel: 16, approach: 2, reverse: 12, brake: 40,
  boostMul: 0.35, boostAccel: 45,
  offroad: 0.55,
  grip: 9, gripDrift: 5.5, gripBumped: 1.6, gripSpin: 2.2,
  driftMin: 15, driftBase: 1.0, driftMod: 0.62,
  levels: [0.8, 1.7, 2.8], levelBoost: [0, 0.6, 1.1, 1.7],
  hopV: 4.4, padBoost: 0.9, trickBoost: 0.7, slipBoost: 0.7,
  magnet: 4.5, magnetZone: 1.5,
  spin: 1.1, paint: 4, smoke: 2.5, bump: 1, bumpMin: 4, credit: 5,
  restitution: 0.35, shove: 0.8, shoveHuman: 1.4, shoveJeep: 2.6, shoveMax: 19, pairCooldown: 0.35,
  mass: { hero: 1, police: 1.15, jeep: 1.35 },
};
const T = TUNE;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const NEUTRAL = { steer: 0, throttle: 0, brake: 0, drift: false, use: false, back: false };
const num = (v) => (Number.isFinite(+v) ? +v : 0);

/** Yaw rate (rad/s) at full lock without drifting. */
export function turnRate(v) {
  v = Math.abs(v);
  if (v < 9) return v / 9 * 2.3;
  if (v < 36) { const t = (v - 9) / 27; return 2.3 + (0.9 - 2.3) * Math.pow(t, 0.7); }
  return Math.max(0.7, 0.9 - (v - 36) * 0.006);
}
/** Yaw rate (rad/s, positive = into the drift) while drifting; steerIn -1 (wide) .. 1 (tight). */
export function driftRate(v, steerIn) {
  return (T.driftBase + T.driftMod * steerIn) * clamp(v / 36, 0.85, 1.12);
}

// ------------------------------------------------------------------ road edges
// Per-point copy of track.edge(), with walls tapered so that they never step inwards from one zone to the next.
function edges(track) {
  if (track._edges) return track._edges;
  const n = track.count, raw = [[], []];
  for (let i = 0; i < n; i++) { raw[0].push(track.edge(track.pts[i].s, -1)); raw[1].push(track.edge(track.pts[i].s, 1)); }
  const out = raw.map((side) => side.map((e, i) => {
    if (e.type === 'cliff') return e;
    let at = e.at;
    for (let k = -14; k <= 14; k++) at = Math.min(at, side[(i + k + n) % n].at + Math.abs(k) * track.step * 0.3);
    return { type: e.type, at };
  }));
  Object.defineProperty(track, '_edges', { value: out, enumerable: false });
  return out;
}
/** What is beside the road at s, as physics applies it (cached, no allocation): {type, at}. */
export function edgeAt(track, s, side) {
  const e = edges(track)[side < 0 ? 0 : 1];
  return e[((Math.round(s / track.step) % track.count) + track.count) % track.count];
}

// ------------------------------------------------------------------ creation
export function createKart({ id, kind = 'hero', name = '', paint = 0, ai = false, local = true, owner = null }, track, gridIndex = 0) {
  const g = track.gridSlot(gridIndex);   // the grid is never in a shortcut
  const p = track.project(g.x, g.z);
  return {
    id, kind, name, paint, ai, local, owner,
    x: g.x, y: g.y, z: g.z, yaw: g.yaw, vx: 0, vy: 0, vz: 0, speed: 0, steer: 0,
    s: p.s, lateral: p.lateral, cut: 0, lap: 0, progress: p.s, prevS: p.s,
    grounded: true, airTime: 0, drift: 0, driftCharge: 0, driftLevel: 0, boostT: 0, boostPow: 0,
    spinT: 0, paintT: 0, smokeT: 0, shieldT: 0, invulnT: 0, hopY: 0,
    wreckT: 0, falling: false, armor: kind === 'jeep' ? JEEP_ARMOR : 0,
    lastHitBy: null, lastHitAt: -1e9, item: null, itemRollT: 0,
    finished: false, finishTime: 0, rank: gridIndex + 1,
    wrecks: 0, jeepWrecks: 0, points: 0, pitch: 0, roll: 0, input: { ...NEUTRAL },
    lapsTotal: DEFAULT_LAPS, startTime: 0,
    groundY: g.y, bumpT: 0, offroad: false, rumble: 0, slipT: 0, trick: false, topK: 1, stallT: 0, behind: 0, help: 0, runawayT: 0,
    _hopV: 0, _held: false, _armed: false, _padT: 0, _slipCd: 0, _pairs: {}, _exitS: p.s, _fallBy: null, _ramped: false, _ranT: 0,
  };
}

// ------------------------------------------------------------------ boosts
/** Start (or extend) a boost. pow 1 = the normal +35 % top speed. */
export function giveBoost(kart, seconds, pow = 1, ev = null, level = 0, src = 'item') {
  kart.boostT = Math.max(kart.boostT, seconds);
  kart.boostPow = pow;
  if (ev) ev.push({ t: 'boost', id: kart.id, level, src });
}

/** Call once on GO with how long the throttle had been held. Returns 2 perfect, 1 good, 0 nothing, -1 wheelspin. */
export function startBoost(kart, heldSeconds) {
  const h = num(heldSeconds);
  if (h < 0.15) return 0;
  if (h > 1.05) { kart.stallT = 0.6; return -1; }
  const perfect = h > 0.35 && h < 0.75;
  giveBoost(kart, perfect ? 1.2 : 0.7);
  return perfect ? 2 : 1;
}

/** No Brakes: lasts longer the further behind the kart is. */
export function startRunaway(k) {
  k.runawayT = k.boostT = runawayTime(k.behind); k.boostPow = 1.5; k._ranT = 0;
  k.spinT = k.paintT = k.smokeT = k.bumpT = k.stallT = 0; endDrift(k);
}
/** Steers down the middle of the road and ends by itself close to the front. */
function runaway(k, dt, track) {
  k._ranT += dt;
  if (k.runawayT <= 0 || k.finished || (k._ranT > RUNAWAY.atLeast && k.behind < RUNAWAY.stopAt)) {
    const v = Math.hypot(k.vx, k.vz), f = Math.min(1, RUNAWAY.exit / (v || 1));
    k.vx *= f; k.vz *= f; k.runawayT = 0; k.boostT = 0.4; k.boostPow = 1; k.invulnT = Math.max(k.invulnT, RUNAWAY.ghost);
    return;
  }
  const v = Math.min(RUNAWAY.speed, Math.max(0, k.vx * Math.sin(k.yaw) + k.vz * Math.cos(k.yaw)) + RUNAWAY.accel * dt);
  const g = track.place(k.s + 10 + v * 0.3, clamp(k.lateral * 0.6, -3, 3), P);
  const turn = clamp(wrapAngle(Math.atan2(g.x - k.x, g.z - k.z) - k.yaw), -5 * dt, 5 * dt);
  k.yaw = wrapAngle(k.yaw + turn); k.steer = clamp(-turn / dt * 0.6, -1, 1);
  k.vx = Math.sin(k.yaw) * v; k.vz = Math.cos(k.yaw) * v;
}

function endDrift(k) { k.drift = 0; k.driftCharge = 0; k.driftLevel = 0; k._armed = false; }

// ------------------------------------------------------------------ integration
const P = {};

export function stepKart(k, input, dt, track, now, ev) {
  const running = k.runawayT > 0;
  input = running ? NEUTRAL : input || NEUTRAL;
  k.input = input;
  k.prevS = k.s; track = track.lane(k.cut);
  const dec = (f) => { if (k[f] > 0) k[f] = Math.max(0, k[f] - dt); };
  dec('boostT'); dec('spinT'); dec('paintT'); dec('smokeT'); dec('shieldT'); dec('invulnT'); dec('bumpT'); dec('stallT'); dec('_padT'); dec('_slipCd'); dec('runawayT');
  k.help += ((k.ai || k.finished ? 0 : helpAt(k.behind)) - k.help) * Math.min(1, COMEBACK.ease * dt);

  if (k.wreckT > 0) { k.wreckT -= dt * (1 + COMEBACK.respawn * k.help); if (k.wreckT <= 0) respawn(k, track, ev); return; }
  if (k.falling) { stepFall(k, dt, now, ev); return; }

  // ---- controls
  const spinning = k.spinT > 0, boosting = k.boostT > 0;
  const throttle = spinning ? 0 : clamp(num(input.throttle), 0, 1);
  const brake = spinning ? 0 : clamp(num(input.brake), 0, 1);
  const want = spinning ? 0 : clamp(num(input.steer), -1, 1);
  const rate = (want === 0 || want * k.steer < 0 ? 13 : 8.5) * dt;
  k.steer += clamp(want - k.steer, -rate, rate);

  let sx = Math.sin(k.yaw), cz = Math.cos(k.yaw);
  let vf = k.vx * sx + k.vz * cz;

  // ---- hop and drift
  const held = !!input.drift && !spinning, pressed = held && !k._held;
  k._held = held;
  if (pressed) {
    k._armed = true;
    if (k.grounded) { if (k.hopY <= 0 && vf > 6) { k._hopV = T.hopV; k.hopY = 1e-4; ev.push({ t: 'hop', id: k.id }); } }
    else if (k._ramped && k.airTime < 0.35 && !k.trick) { k.trick = true; ev.push({ t: 'trick', id: k.id }); }
  }
  if (k.hopY > 0) { k._hopV -= GRAVITY * dt; k.hopY = Math.max(0, k.hopY + k._hopV * dt); }
  if (!held) {
    if (k.drift) {
      const lv = k.driftLevel;
      endDrift(k);
      if (lv > 0) giveBoost(k, T.levelBoost[lv], 1, ev, lv, 'drift');
    }
    k._armed = false;
  } else if (!k.drift && k._armed && k.grounded && vf > T.driftMin && Math.abs(want) > 0.3 && Math.abs(k.steer) > 0.2) {
    k.drift = want > 0 ? 1 : -1; k.driftCharge = 0; k.driftLevel = 0;
  }
  if (k.drift && (vf < 11 || spinning)) endDrift(k);

  // ---- heading
  const bumped = k.bumpT > 0;
  const control = (k.grounded ? 1 : 0.4) * (bumped ? (k.ai ? 0.2 : 0.6) : 1);
  if (!spinning) {
    const w = k.drift ? k.drift * driftRate(vf, k.steer * k.drift) : k.steer * turnRate(vf) * (vf < 0 ? -1 : 1);
    k.yaw = wrapAngle(k.yaw - w * control * dt);
  }
  if (k.drift && k.grounded) {
    k.driftCharge += dt * (1 + 0.25 * k.steer * k.drift);
    const lv = k.driftCharge >= T.levels[2] ? 3 : k.driftCharge >= T.levels[1] ? 2 : k.driftCharge >= T.levels[0] ? 1 : 0;
    if (lv > k.driftLevel) { k.driftLevel = lv; ev.push({ t: 'driftLevel', id: k.id, level: lv }); }
  }

  // ---- velocity in the kart frame: engine along it, grip across it
  sx = Math.sin(k.yaw); cz = Math.cos(k.yaw);
  vf = k.vx * sx + k.vz * cz;
  let vl = -k.vx * cz + k.vz * sx;                          // + = sliding right
  if (k.grounded) {
    const grip = spinning ? T.gripSpin : bumped ? T.gripBumped : k.drift ? T.gripDrift : T.grip;
    const l0 = vl; vl *= Math.exp(-grip * dt);
    // give most of the scrubbed speed back so that cornering does not feel like braking
    if (!spinning && !bumped && vf > 5) vf = Math.sqrt(vf * vf + (k.drift ? 0.93 : 0.6) * (l0 * l0 - vl * vl));

    let top = T.top * (k.topK || 1) * (1 + COMEBACK.speed * k.help);
    const boost = boosting && !spinning;
    if (boost) top *= 1 + T.boostMul * clamp(k.boostPow || 1, 0.3, 1.5);
    else if (k.offroad) top *= T.offroad;
    if (spinning) vf -= vf * 1.3 * dt;
    else if (boost && brake < 0.5) {
      if (vf < top) vf += Math.min(T.boostAccel, 7 * (top - vf)) * dt; else vf -= (vf - top) * 1.1 * dt;
    } else if (brake > 0.05) {
      if (vf > 0.5) vf = Math.max(0, vf - T.brake * brake * dt);
      else if (vf > -T.reverse) vf = Math.max(-T.reverse, vf - 14 * brake * dt);
    } else if (throttle > 0.05) {
      const goal = top * throttle;
      if (vf < 0) vf += T.brake * throttle * dt;
      else if (vf < goal) vf += Math.min(T.accel * (1 + COMEBACK.accel * k.help) * throttle * (k.stallT > 0 ? 0.25 : 1), T.approach * (goal - vf)) * dt;
      else vf -= (vf - goal) * (k.offroad ? 2.6 : 1.1) * dt;
    } else {
      const d = (1.5 + 0.3 * Math.abs(vf) + (k.offroad ? 8 : 0)) * dt;
      vf = Math.abs(vf) <= d ? 0 : vf - Math.sign(vf) * d;
    }
  }
  k.vx = sx * vf - cz * vl; k.vz = cz * vf + sx * vl;
  if (running) runaway(k, dt, track);

  // ---- move
  k.x += k.vx * dt; k.z += k.vz * dt;
  k.cut = track.laneAt(k.x, k.z, k.s, k.cut); track = track.lane(k.cut);
  const p = track.project(k.x, k.z, k.s, P);
  const side = p.lateral < 0 ? -1 : 1;
  const e = edgeAt(track, p.s, side);

  k.rumble = 0;
  if (e.type === 'cliff') {
    const left = e.at - Math.abs(p.lateral);
    if (left < 0 && !running) { collectS(k, track, p.s); k.lateral = p.lateral; startFall(k, p, side, now, ev); return; }
    if (left < T.magnetZone) {
      const f = 1 - left / T.magnetZone;
      k.rumble = f;
      if (k.grounded && !bumped && !spinning) {
        const push = T.magnet * (0.35 + 0.65 * f) * dt * side;
        k.x -= p.rx * push; k.z -= p.rz * push; p.lateral -= push;
        const rel = wrapAngle(p.yaw - k.yaw) * side;          // >0 = nose points over the edge
        if (rel > 0 && rel < 1.2 && want * side < 0.6) k.yaw += side * Math.min(rel, 0.8 * f * dt);
      }
    }
  } else {
    const rel = wrapAngle(k.yaw - p.yaw);
    const lim = e.at - 0.95 - 0.8 * Math.abs(Math.sin(rel));
    if (Math.abs(p.lateral) > lim) hitWall(k, p, side, lim, rel, dt, ev);
  }
  k.lateral = p.lateral;
  k.offroad = k.grounded && Math.abs(p.lateral) > p.hw + 0.3 && e.type === 'soft';
  collectS(k, track, p.s);

  // ---- height
  const ground = p.y + track.rampHeight(p.s);
  if (k.grounded) {
    const rise = ground - k.groundY;
    const gap = k.y + k.vy * dt - 0.5 * GRAVITY * dt * dt - ground;
    if (gap > (k.vy > 5 ? 0.03 : 0.25)) {                                  // the road drops away: fly
      k.grounded = false; k.airTime = 0; k.vy = Math.min(k.vy, 14); k.trick = false; k._ramped = k.vy > 5;
      if (k._ramped) ev.push({ t: 'jump', id: k.id });
      // a hop or press right on the lip counts as a trick too
      if (k._ramped && k.hopY > 0) { k.trick = true; ev.push({ t: 'trick', id: k.id }); }
      k.hopY = 0; k.y += k.vy * dt;
    } else { k.vy = rise > 0.8 ? 0 : clamp(rise / dt, -20, 14); k.y = ground; }
  } else {
    k.airTime += dt; k.vy -= GRAVITY * dt; k.y += k.vy * dt;
    if (k.y <= ground) {
      const v = -k.vy;
      k.y = ground; k.vy = 0; k.grounded = true;
      ev.push({ t: 'land', id: k.id, v });
      if (k.trick && k.spinT <= 0) giveBoost(k, T.trickBoost, 1, ev, 1, 'trick');
      k.trick = false; k._ramped = false; k.airTime = 0;
    }
  }
  k.groundY = ground;
  k.speed = k.vx * Math.sin(k.yaw) + k.vz * Math.cos(k.yaw);

  // ---- boost pads
  if (k.grounded && k._padT <= 0 && k.spinT <= 0) {
    for (const b of track.boostPads) {
      if ((b.cut || 0) === k.cut && Math.abs(p.lateral - b.lateral) < 2.7 && Math.abs(track.delta(b.s, p.s)) < 4) {
        k._padT = 0.6; giveBoost(k, T.padBoost, 1, ev, 1, 'pad');
        break;
      }
    }
  }

  // ---- laps. progress is a signed winding count, so reversing over the line can never gain a lap
  const lap = Math.floor(k.progress / track.length), total = k.lapsTotal || DEFAULT_LAPS;
  if (lap > k.lap && !k.finished) {
    if (lap > total) {
      k.finished = true; k.finishTime = now - (k.startTime || 0);
      ev.push({ t: 'finish', id: k.id, time: k.finishTime });
    } else { k.lap = lap; ev.push({ t: 'lap', id: k.id, lap }); }
  }

  // ---- visual lean
  const slope = k.grounded ? p.slope * Math.cos(wrapAngle(k.yaw - p.yaw)) + clamp((track.rampHeight(p.s + 1) - track.rampHeight(p.s - 1)) / 2, 0, 0.4) : clamp(k.vy / 40, -0.4, 0.4);
  const f = Math.min(1, 12 * dt);
  k.pitch += (Math.atan(slope) - k.pitch) * f;
  k.roll += (clamp(-k.steer * Math.abs(k.speed) / 36 * 0.1 - k.drift * 0.08, -0.25, 0.25) - k.roll) * f;
}

function collectS(k, track, s) { k.progress += track.delta(k.s, s); k.s = s; }

function hitWall(k, p, side, lim, rel, dt, ev) {
  const ox = p.rx * side, oz = p.rz * side;                    // outwards
  const vn = k.vx * ox + k.vz * oz;
  k.x = p.x + ox * lim; k.z = p.z + oz * lim; p.lateral = side * lim;
  if (vn > 0) {
    const v = Math.hypot(k.vx, k.vz) || 1, sin = vn / v;
    let tx = k.vx - ox * vn, tz = k.vz - oz * vn;
    const keep = 1 - (vn > 2 ? 0.55 * sin * sin + 0.12 * sin : 0);
    tx *= keep; tz *= keep;
    const back = vn > 2 ? Math.min(7, vn * 0.3) : 0;
    k.vx = tx - ox * back; k.vz = tz - oz * back;
    if (vn > 3) {
      ev.push({ t: 'wall', id: k.id, v: vn });
      if (vn > 11 && k.drift) endDrift(k);
    }
  }
  // turn the nose along the wall, so holding the throttle always gets you out
  const inward = rel * side;                                   // <0 = nose into the wall (forwards)
  if (inward < 0 && inward > -2.2) k.yaw += side * Math.min(-inward + 0.03, (Math.abs(rel) > 0.7 ? 5 : 2.5) * dt);
}

// ------------------------------------------------------------------ cliff
function credit(k, now) { return k.lastHitBy != null && k.lastHitBy !== k.id && now - k.lastHitAt <= T.credit ? k.lastHitBy : null; }

function startFall(k, p, side, now, ev) {
  k.falling = true; k.grounded = false; k.airTime = 0; k.trick = false; k.hopY = 0;
  k.boostT = 0; k.spinT = 0; k.rumble = 0; k.offroad = false;
  endDrift(k);
  k._exitS = k.s; k._fallBy = credit(k, now); k._fallSide = side;
  const ox = p.rx * side, oz = p.rz * side, vn = k.vx * ox + k.vz * oz;
  const tx = (k.vx - ox * vn) * 0.75, tz = (k.vz - oz * vn) * 0.75, out = clamp(vn, 8, 24);
  k.vx = tx + ox * out; k.vz = tz + oz * out; k.vy = Math.max(k.vy, 3);
  k.groundY = VALLEY_Y;
  ev.push({ t: 'fall', id: k.id, by: k._fallBy });
}

function stepFall(k, dt, now, ev) {
  k.airTime += dt; k.vy -= GRAVITY * dt;
  k.x += k.vx * dt; k.y += k.vy * dt; k.z += k.vz * dt;
  k.pitch -= 1.5 * dt; k.roll += k._fallSide * 2.2 * dt;
  k.yaw = wrapAngle(k.yaw - k._fallSide * 0.8 * dt);
  k.speed = k.vx * Math.sin(k.yaw) + k.vz * Math.cos(k.yaw);
  if (k.y <= VALLEY_Y) { k.y = VALLEY_Y; wreck(k, 'cliff', now, ev); }
}

/** Blow the kart up. The event names the kart to credit (`by`); the caller adds up wrecks/jeepWrecks/points. */
export function wreck(k, cause, now, ev) {
  if (k.wreckT > 0) return;
  const by = k.falling ? k._fallBy : credit(k, now);
  if (!k.falling) k._exitS = k.s;
  k.falling = false; k.wreckT = RESPAWN_TIME;
  k.vx = k.vy = k.vz = k.speed = 0; k.hopY = 0; k.trick = false;
  k.boostT = k.spinT = k.paintT = k.smokeT = k.shieldT = k.bumpT = k.runawayT = 0;
  endDrift(k);
  ev.push({ t: 'wreck', id: k.id, by, cause, x: k.x, y: k.y, z: k.z });
}

function respawn(k, track, ev) {
  const s = track.sample(k._exitS - 4).s, g = track.place(s, 0);
  collectS(k, track, s); if (track.cut && s <= track.cut.start) k.cut = 0;
  k.prevS = s; k.lateral = 0; k.x = g.x; k.y = g.y; k.z = g.z; k.yaw = g.yaw; k.groundY = g.y;
  k.vx = Math.sin(g.yaw) * 12; k.vz = Math.cos(g.yaw) * 12; k.vy = 0; k.speed = 12;
  k.wreckT = 0; k.falling = false; k.grounded = true; k.airTime = 0; k.steer = 0; k.pitch = k.roll = 0;
  k.invulnT = 2; k.lastHitBy = null; k.lastHitAt = -1e9; k._fallBy = null;
  if (k.kind === 'jeep') k.armor = JEEP_ARMOR;
  ev.push({ t: 'respawn', id: k.id });
}

// ------------------------------------------------------------------ hits
const mass = (k) => T.mass[k.kind] || 1;
const solid = (k) => !(k.wreckT > 0) && !k.falling && !(k.invulnT > 0);

function hurt(k, dmg, now, ev) {
  if (k.kind !== 'jeep' || !(dmg > 0)) return;
  k.armor -= dmg;
  if (k.armor <= 0) { k.armor = 0; wreck(k, 'armor', now, ev); }
}
function blame(k, by, now) { if (by != null && by !== k.id) { k.lastHitBy = by; k.lastHitAt = now; } }

/** A shove resolved elsewhere (another client's `bump` event). ix, iz are the final velocity change in m/s. */
export function applyBump(k, bump, now, ev) {
  if (!solid(k) || k.runawayT > 0) return false;
  let ix = num(bump.ix), iz = num(bump.iz);
  const l = Math.hypot(ix, iz);
  if (l > 25) { ix *= 25 / l; iz *= 25 / l; }
  k.vx += ix; k.vz += iz;
  if (l > T.bumpMin && bump.by != null) {        // a rammer keeps its own grip
    k.bumpT = T.bump; if (l > 8) endDrift(k);
    const side = -ix * Math.cos(k.yaw) + iz * Math.sin(k.yaw);   // knock the nose round as well
    k.yaw = wrapAngle(k.yaw - clamp(side * 0.018, -0.18, 0.18) * (k.ai ? 1 : 0.5));
  }
  if (l > 1.5) blame(k, bump.by, now);
  hurt(k, clamp(num(bump.dmg), 0, 60), now, ev);
  return true;
}

/** Item hit. ix, iz = velocity change in m/s for a mass 1 kart. False if absorbed. */
export function applyHit(k, { kind, by = null, ix = 0, iz = 0, dmg = 0, spin = T.spin }, now, ev) {
  if (!solid(k) || k.runawayT > 0) return false;
  if (k.shieldT > 0) { k.shieldT = 0; ev.push({ t: 'blocked', id: k.id }); return false; }
  if (k.spinT > 0 && (kind === 'spin' || kind === 'blast')) return false;      // no stun-locking
  blame(k, by, now);
  const m = mass(k);
  if (kind === 'spin' || kind === 'blast') {
    k.spinT = spin; k.boostT = 0; endDrift(k);
    const keep = kind === 'blast' ? 0.45 : 0.65;
    k.vx *= keep; k.vz *= keep; k.speed *= keep;
    if (kind === 'blast') { k.vy = 10; k.y += 0.05; k.grounded = false; k.airTime = 0; k._ramped = false; k.trick = false; }
    ev.push({ t: 'spin', id: k.id, by });
  } else if (kind === 'paint') k.paintT = T.paint;
  else if (kind === 'smoke') k.smokeT = T.smoke;
  k.vx += num(ix) / m; k.vz += num(iz) / m;
  if (Math.hypot(num(ix), num(iz)) / m > 2 || kind === 'blast') { k.bumpT = T.bump; if (kind === 'shove') endDrift(k); }
  hurt(k, num(dmg), now, ev);
  return true;
}

// ------------------------------------------------------------------ kart-kart
const SIDE = 2.15, NOSE = 3.5;                                  // contact ellipse: centre distances side by side / nose to tail

export function collideKarts(karts, dt, now, ev) {
  const n = karts.length;
  for (let i = 0; i < n; i++) {
    const a = karts[i];
    for (let j = i + 1; j < n; j++) {
      const b = karts[j];
      if (!a.local && !b.local) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
      if (d2 > 225) continue;
      if (!solid(a) || !solid(b) || Math.abs(a.y - b.y) > 1.8) continue;
      if (a.local) slipstream(a, dx, dz, b, dt);
      if (b.local) slipstream(b, -dx, -dz, a, dt);
      if (d2 < NOSE * NOSE) contact(a, b, dx, dz, now, ev);
    }
    if (a.local) {
      if (a._draft) { a._draft = false; if (a.slipT >= 1) { a.slipT = 0; a._slipCd = 5; giveBoost(a, T.slipBoost, 0.6, ev, 1, 'slip'); } }
      else if (a.slipT > 0) a.slipT = Math.max(0, a.slipT - 2 * dt);
    }
  }
}

function slipstream(k, dx, dz, o, dt) {
  if (k._draft || k._slipCd > 0 || k.boostT > 0 || k.speed < 25 || o.speed < 20) return;
  const s = Math.sin(k.yaw), c = Math.cos(k.yaw), ahead = dx * s + dz * c;
  if (ahead < 3 || ahead > 13 || Math.abs(-dx * c + dz * s) > 1.8) return;
  k._draft = true; k.slipT += dt;
}

function contact(a, b, dx, dz, now, ev) {
  // frame of the common heading (just a's when they face each other)
  let fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
  const gx = Math.sin(b.yaw), gz = Math.cos(b.yaw);
  if (fx * gx + fz * gz > -0.5) { fx += gx; fz += gz; const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l; }
  const rx = -fz, rz = fx;
  let dl = dx * rx + dz * rz; const df = dx * fx + dz * fz;
  if (dl === 0 && df === 0) dl = 0.01;
  const q = Math.sqrt((dl / SIDE) ** 2 + (df / NOSE) ** 2);
  if (q >= 1) return;
  let nl = dl / (SIDE * SIDE), nf = df / (NOSE * NOSE);
  const nn = Math.hypot(nl, nf) || 1; nl /= nn; nf /= nn;
  const nx = rx * nl + fx * nf, nz = rz * nl + fz * nf;         // from a to b

  // No Brakes: the runner does not notice, whoever is in the way spins. Each client decides that for its own karts.
  if (a.runawayT > 0 || b.runawayT > 0) {
    if (!(a.runawayT > 0 && b.runawayT > 0)) smash(...(a.runawayT > 0 ? [a, b, nx, nz] : [b, a, -nx, -nz]), now, ev);
    return;
  }

  // who is allowed to change?
  const remote = a.local ? (b.local ? null : b) : a, mine = remote === b ? a : b;
  if (remote && mine.ai) return;                                // the human's own client resolves it
  const moveA = a.local, moveB = b.local, tell = remote && remote.ai ? remote : null;

  const ma = mass(a), mb = mass(b);
  const depth = Math.min((1 - q) / Math.max(q, 0.2) * Math.hypot(dl, df), 1.2);
  const shareA = remote ? (moveA ? 1 : 0) : mb / (ma + mb), k = 0.6 * depth;
  if (moveA) { a.x -= nx * k * shareA; a.z -= nz * k * shareA; }
  if (moveB) { b.x += nx * k * (1 - shareA); b.z += nz * k * (1 - shareA); }

  const an = a.vx * nx + a.vz * nz, bn = -(b.vx * nx + b.vz * nz), vn = an + bn;
  if (vn <= 0) return;
  const j = vn / (1 / ma + 1 / mb);
  const key = b.id, fresh = !(now - (a._pairs[key] ?? -1e9) < T.pairCooldown) && vn > 0.8;
  if (!fresh) {                                                 // still leaning on each other: just do not interpenetrate
    if (moveA) { a.vx -= nx * j / ma; a.vz -= nz * j / ma; }
    if (moveB) { b.vx += nx * j / mb; b.vz += nz * j / mb; }
    return;
  }
  a._pairs[key] = now;
  // the faster kart into the contact is the rammer: it shoves harder and recoils less
  const pa = Math.max(an, 0), pb = Math.max(bn, 0), wa = pa / (pa + pb || 1), wb = 1 - wa;
  const boostA = shoveOf(a, b), boostB = shoveOf(b, a);
  const base = (1 + T.restitution) * j;
  const dva = Math.min(T.shoveMax, (base * (1 - 0.35 * wa) + vn * wb * boostB) / ma);
  const dvb = Math.min(T.shoveMax, (base * (1 - 0.35 * wb) + vn * wa * boostA) / mb);
  const dmgA = a.kind === 'jeep' && wb > 0.35 ? ramDamage(b, vn, wb) : 0;
  const dmgB = b.kind === 'jeep' && wa > 0.35 ? ramDamage(a, vn, wa) : 0;
  const byA = wb > 0.3 ? b.id : null, byB = wa > 0.3 ? a.id : null;

  ev.push({ t: 'crash', id: a.id, other: b.id, v: vn, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + 0.5, z: (a.z + b.z) / 2 });
  if (moveA) applyBump(a, { ix: -nx * dva, iz: -nz * dva, by: byA, dmg: dmgA }, now, ev);
  else if (tell === a) ev.push({ t: 'bump', id: a.id, ix: -nx * dva, iz: -nz * dva, by: byA, dmg: dmgA });
  if (moveB) applyBump(b, { ix: nx * dvb, iz: nz * dvb, by: byB, dmg: dmgB }, now, ev);
  else if (tell === b) ev.push({ t: 'bump', id: b.id, ix: nx * dvb, iz: nz * dvb, by: byB, dmg: dmgB });
}

function smash(runner, k, nx, nz, now, ev) {
  if (!k.local || now - (k._pairs[runner.id] ?? -1e9) < 1) return;   // once per pass, so a shield really covers it
  k._pairs[runner.id] = now;
  ev.push({ t: 'crash', id: k.id, other: runner.id, v: 14, x: (k.x + runner.x) / 2, y: k.y + 0.5, z: (k.z + runner.z) / 2 });
  applyHit(k, { kind: 'spin', by: runner.id, ix: nx * RUNAWAY.shove, iz: nz * RUNAWAY.shove, dmg: RUNAWAY.dmg }, now, ev);
}

// payback: a human hits the jeep harder than anybody else
const shoveOf = (k, target) => (k.ai ? T.shove : target.kind === 'jeep' ? T.shoveJeep : T.shoveHuman) * (k.boostT > 0 ? 1.45 : 1);

function ramDamage(rammer, vn, share) {
  if (vn < 3) return 0;
  return clamp(8 + (vn - 3) * 1.8, 8, 30) * (rammer.boostT > 0 ? 1.4 : 1) * (rammer.ai ? 0.12 : 1) * Math.min(1, share + 0.3);
}

// ------------------------------------------------------------------ ranking
export function rankKarts(karts) {
  const order = karts.slice().sort((a, b) => (a.finished !== b.finished ? (a.finished ? -1 : 1)
    : a.finished ? a.finishTime - b.finishTime || (a.id < b.id ? -1 : 1)
      : b.progress - a.progress));
  const front = order.find((k) => !k.finished), player = order.find((k) => !k.finished && !k.ai) || front;
  for (let i = 0; i < order.length; i++) { const k = order[i]; k.rank = i + 1; k.behind = k.finished ? 0 : Math.max(0, player.progress - k.progress, front.progress - k.progress - COMEBACK.cpu); }
  return order;
}
