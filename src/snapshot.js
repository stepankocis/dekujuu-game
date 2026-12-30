// Compact kart snapshots and smooth playback of remote karts. PURE: no three, no DOM.
//
// Packet, little endian: u8 format, u8 count, f64 sender's host clock (s), then count * REC bytes.
// Resolution: position 2.5 cm in x/z (range +-819 m, the track reaches x = 699), 1 cm in y, yaw 0.0001 rad,
// velocities 1 cm/s, s 10 cm (laps up to 6.5 km). Timers are rounded up so that "still active" survives.
import { ITEMS } from './config.js';

const FORMAT = 3, HEAD = 10, REC = 46, MAX_COUNT = 32;
const ITEM_IDS = Object.keys(ITEMS);
const TAU = Math.PI * 2;
// countdown timers and driftCharge: [field, seconds per unit], one byte each
const TIMERS = [['boostT', 0.02], ['spinT', 0.02], ['paintT', 0.05], ['shieldT', 0.08], ['invulnT', 0.02], ['wreckT', 0.02], ['itemRollT', 0.02], ['driftCharge', 0.04]];
const COUNTDOWN = [...TIMERS.slice(0, 7).map((t) => t[0]), 'runawayT'], RUN = 0.04;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const q = (v, unit, lo, hi) => (Number.isFinite(v) ? clamp(Math.round(v / unit), lo, hi) : 0);
const i16 = (v, unit) => q(v, unit, -32767, 32767);
const wrapAngle = (a) => a - TAU * Math.round(a / TAU);

/** Pack karts simulated here (those with local === false are skipped). `now` = net.hostTime(). -> ArrayBuffer */
export function packKarts(karts, now) {
  const list = karts.filter((k) => k.local !== false);
  if (list.length > MAX_COUNT) throw new RangeError('too many karts');
  const buf = new ArrayBuffer(HEAD + list.length * REC), d = new DataView(buf);
  d.setUint8(0, FORMAT); d.setUint8(1, list.length); d.setFloat64(2, now, true);
  let o = HEAD;
  for (const k of list) {
    if (!Number.isInteger(k.id) || k.id < 0 || k.id > 255) throw new RangeError('kart id must be an integer 0..255, got ' + k.id);
    d.setUint8(o, k.id);
    d.setUint8(o + 1, (k.grounded ? 1 : 0) | (k.drift ? 2 : 0) | (k.drift > 0 ? 4 : 0) | (q(k.driftLevel, 1, 0, 3) << 3) | (k.falling ? 32 : 0) | (k.finished ? 64 : 0) | (k.cut ? 128 : 0));
    d.setInt16(o + 2, i16(k.x, 0.025), true); d.setInt16(o + 4, i16(k.y, 0.01), true); d.setInt16(o + 6, i16(k.z, 0.025), true);
    d.setInt16(o + 8, Number.isFinite(k.yaw) ? Math.round(wrapAngle(k.yaw) / Math.PI * 32767) : 0, true);
    d.setInt16(o + 10, i16(k.speed, 0.01), true);
    d.setInt16(o + 12, i16(k.vx, 0.01), true); d.setInt16(o + 14, i16(k.vy, 0.01), true); d.setInt16(o + 16, i16(k.vz, 0.01), true);
    d.setInt8(o + 18, q(k.steer, 1 / 127, -127, 127));
    TIMERS.forEach(([f, unit], i) => d.setUint8(o + 19 + i, k[f] > 0 ? clamp(Math.ceil(k[f] / unit - 1e-6), 1, 255) : 0));
    d.setInt8(o + 27, q(k.lap, 1, -128, 127));
    d.setUint16(o + 28, q(k.s, 0.1, 0, 65535), true);
    d.setInt16(o + 30, i16(k.lateral, 0.01), true);
    d.setUint8(o + 32, k.armor > 0 ? clamp(Math.ceil(k.armor), 1, 255) : 0);
    d.setUint8(o + 33, ITEM_IDS.indexOf(k.item) + 1);
    d.setUint16(o + 34, q(k.points, 1, 0, 65535), true);
    d.setUint8(o + 36, q(k.wrecks, 1, 0, 255)); d.setUint8(o + 37, q(k.jeepWrecks, 1, 0, 255));
    d.setUint8(o + 38, q(k.hopY, 0.01, 0, 255));
    d.setInt8(o + 39, q(k.pitch, 1 / 80, -127, 127)); d.setInt8(o + 40, q(k.roll, 1 / 80, -127, 127));
    d.setFloat32(o + 41, Number.isFinite(k.finishTime) ? k.finishTime : 0, true);
    d.setUint8(o + 45, k.runawayT > 0 ? clamp(Math.ceil(k.runawayT / RUN - 1e-6), 1, 255) : 0);
    o += REC;
  }
  return buf;
}

/** -> { t, karts:[plain samples] } or null for anything malformed. Never throws. */
export function unpackKarts(data) {
  let d;
  if (data instanceof ArrayBuffer) d = new DataView(data);
  else if (ArrayBuffer.isView(data)) d = new DataView(data.buffer, data.byteOffset, data.byteLength);
  else return null;
  if (d.byteLength < HEAD || d.getUint8(0) !== FORMAT) return null;
  const n = d.getUint8(1), t = d.getFloat64(2, true);
  if (n > MAX_COUNT || d.byteLength !== HEAD + n * REC || !Number.isFinite(t)) return null;
  const karts = [];
  for (let i = 0, o = HEAD; i < n; i++, o += REC) {
    const f = d.getUint8(o + 1), ft = d.getFloat32(o + 41, true);
    const k = {
      t, id: d.getUint8(o), grounded: !!(f & 1), drift: f & 2 ? (f & 4 ? 1 : -1) : 0, driftLevel: (f >> 3) & 3, falling: !!(f & 32), finished: !!(f & 64), cut: f >> 7,
      x: d.getInt16(o + 2, true) * 0.025, y: d.getInt16(o + 4, true) * 0.01, z: d.getInt16(o + 6, true) * 0.025,
      yaw: d.getInt16(o + 8, true) / 32767 * Math.PI, speed: d.getInt16(o + 10, true) * 0.01,
      vx: d.getInt16(o + 12, true) * 0.01, vy: d.getInt16(o + 14, true) * 0.01, vz: d.getInt16(o + 16, true) * 0.01,
      steer: d.getInt8(o + 18) / 127, lap: d.getInt8(o + 27), s: d.getUint16(o + 28, true) * 0.1, lateral: d.getInt16(o + 30, true) * 0.01,
      armor: d.getUint8(o + 32), item: ITEM_IDS[d.getUint8(o + 33) - 1] ?? null, points: d.getUint16(o + 34, true),
      wrecks: d.getUint8(o + 36), jeepWrecks: d.getUint8(o + 37), hopY: d.getUint8(o + 38) * 0.01,
      pitch: d.getInt8(o + 39) / 80, roll: d.getInt8(o + 40) / 80, finishTime: Number.isFinite(ft) ? ft : 0, runawayT: d.getUint8(o + 45) * RUN,
    };
    for (let j = 0; j < TIMERS.length; j++) k[TIMERS[j][0]] = d.getUint8(o + 19 + j) * TIMERS[j][1];
    karts.push(k);
  }
  return { t, karts };
}

const EXTRA = 0.2, EASE = 0.12;                              // full-speed extrapolation, then coast to a stop
const SMOOTH = 0.1;                                          // time constant for hiding a wrong guess
const COPY = ['grounded', 'drift', 'driftLevel', 'driftCharge', 'falling', 'finished', 'cut', 'item', 'points', 'wrecks', 'jeepWrecks'];
const LERP = ['speed', 'steer', 'vx', 'vy', 'vz', 'lateral', 'hopY', 'pitch', 'roll'];

/** Is the jump a -> b not a movement (respawn, wreck, race restart)? */
function isCut(a, b) {
  if ((a.wreckT > 0) !== (b.wreckT > 0) || (a.falling && !b.falling)) return true;
  const dist = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const v = Math.max(Math.hypot(a.vx, a.vy, a.vz), Math.hypot(b.vx, b.vy, b.vz));
  return dist > 15 && dist > 5 + v * (b.t - a.t) * 1.5;
}
const hermite = (p0, v0, p1, v1, h, u) => {
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * v0 + (3 * u2 - 2 * u3) * p1 + (u3 - u2) * h * v1;
};

export class Interpolator {
  /** delay: smallest playback delay; it grows up to maxDelay when a sender's packets arrive late or unevenly. */
  constructor(trackLength, { delay = 0.11, maxDelay = 0.4 } = {}) {
    this.length = trackLength; this.min = delay; this.max = maxDelay; this.reset();
  }

  /** Forget everything (call when a new race starts). */
  reset() { this.from = new Map(); this.last = null; }
  /** Forget a player who left. */
  remove(fromId) { this.from.delete(fromId); }

  /** Store a packet. recvTime = net.hostTime(). Returns false for junk. */
  push(fromId, data, recvTime) {
    const p = unpackKarts(data);
    if (!p || (Number.isFinite(recvTime) && Math.abs(p.t - recvTime) > 10)) return false;
    let src = this.from.get(fromId);
    if (!src) this.from.set(fromId, src = { karts: new Map(), transit: [], delay: this.min, late: 0, newest: -Infinity });
    if (p.t < src.newest - 1) {                              // a straggler, or the sender's clock was corrected
      if (++src.late < 5) return false;
      src.karts.clear(); src.transit.length = 0; src.newest = -Infinity;
    }
    src.late = 0; src.newest = Math.max(src.newest, p.t);
    if (Number.isFinite(recvTime)) { src.transit.push(recvTime - p.t); if (src.transit.length > 40) src.transit.shift(); }
    for (const k of p.karts) {
      let b = src.karts.get(k.id);
      if (!b) src.karts.set(k.id, b = { samples: [], ox: 0, oy: 0, oz: 0, oyaw: 0, guess: null });
      const S = b.samples;
      let i = S.length; while (i > 0 && S[i - 1].t > k.t) i--;
      if (i > 0 && S[i - 1].t === k.t) continue;             // duplicate
      S.splice(i, 0, k);
      if (S.length > 48) S.shift();
    }
    return true;
  }

  /** Current playback delay for a sender, seconds. */
  delayOf(fromId) { return this.from.get(fromId)?.delay ?? this.min; }

  /** Write the smoothed state into every kart that is not local. now = net.hostTime(); the delay is applied here. */
  apply(karts, now) {
    const dt = this.last === null ? 0 : clamp(now - this.last, 0, 0.25);
    this.last = now;
    for (const src of this.from.values()) {
      if (!src.transit.length) continue;
      const w = [...src.transit].sort((a, b) => a - b);      // nearly all packets should be here in time, plus one interval
      const want = clamp(w[Math.floor((w.length - 1) * 0.92)] + 0.06, this.min, this.max);
      if (!src.primed) { src.delay = want; src.primed = true; }
      src.delay += clamp(want - src.delay, -0.05 * dt, 0.25 * dt);
    }
    for (const k of karts) {
      if (k.local) continue;
      let src = null;                                        // only the kart's owner may move it
      if (k.owner != null) src = this.from.get(k.owner); else for (const v of this.from.values()) if (v.karts.has(k.id)) { src = v; break; }
      const b = src?.karts.get(k.id);
      if (b?.samples.length) this._play(k, b, now - src.delay, dt);
    }
  }

  _play(k, b, t, dt) {
    const S = b.samples, L = this.length;
    let i = S.length - 1; while (i > 0 && S[i].t > t) i--;
    while (i > 1) { S.shift(); i--; }
    const a = S[i], n = S[i + 1];
    const cut = b.cur && b.cur !== a && isCut(b.cur, a);
    let x, y, z, yaw, prog, guessing = false;
    const aProg = a.lap * L + a.s;
    if (n && t > a.t && !isCut(a, n)) {
      const h = n.t - a.t, u = (t - a.t) / h;
      const dx = n.x - a.x, dz = n.z - a.z;
      // Velocities that do not explain the movement (a crash in between) would make the curve overshoot: go straight.
      const smooth = Math.hypot(dx - (a.vx + n.vx) * h / 2, dz - (a.vz + n.vz) * h / 2) < 0.3 + 0.35 * Math.hypot(dx, dz);
      x = smooth ? hermite(a.x, a.vx, n.x, n.vx, h, u) : a.x + dx * u;
      z = smooth ? hermite(a.z, a.vz, n.z, n.vz, h, u) : a.z + dz * u;
      y = !a.grounded && !n.grounded ? hermite(a.y, a.vy, n.y, n.vy, h, u) : a.y + (n.y - a.y) * u;
      yaw = a.yaw + wrapAngle(n.yaw - a.yaw) * u;
      const nProg = n.lap * L + n.s;
      prog = Math.abs(nProg - aProg) < L / 2 ? aProg + (nProg - aProg) * u : aProg;
      for (const f of LERP) k[f] = a[f] + (n[f] - a[f]) * u;
    } else {
      // Nothing newer (or the next sample is a cut): carry on along the last known motion for a moment.
      const over = Math.max(0, t - a.t);
      const e = a.wreckT > 0 ? 0 : over < EXTRA ? over : EXTRA + EASE * (1 - Math.exp(-(over - EXTRA) / EASE));
      const p = S[i - 1], ok = p && a.t - p.t < 0.3 && !isCut(p, a), h = ok ? a.t - p.t : 1;
      const turn = ok ? clamp(wrapAngle(a.yaw - p.yaw) / h, -4, 4) * e : 0;
      const c = Math.cos(turn / 2), s = Math.sin(turn / 2);  // bend the path with the turn
      x = a.x + (a.vx * c + a.vz * s) * e; z = a.z + (a.vz * c - a.vx * s) * e;
      y = a.y + (a.grounded ? (ok && p.grounded ? (a.y - p.y) / h : 0) : a.vy) * e;
      yaw = a.yaw + turn; prog = aProg + a.speed * e;
      for (const f of LERP) k[f] = a[f];
      guessing = over > 0 && a.wreckT <= 0;
    }

    // After guessing, real data rarely agrees: start from where the kart was drawn and melt the difference away.
    if (cut) { b.ox = b.oy = b.oz = b.oyaw = 0; }
    else if (b.guess && (b.cur !== a || !guessing)) {
      const g = b.guess;
      b.ox = g.x + g.vx * dt - x; b.oy = g.y - y; b.oz = g.z + g.vz * dt - z; b.oyaw = wrapAngle(g.yaw - yaw);
      if (Math.hypot(b.ox, b.oy, b.oz) > 12) b.ox = b.oy = b.oz = b.oyaw = 0;
    }
    const f = Math.exp(-dt / SMOOTH);
    b.ox *= f; b.oy *= f; b.oz *= f; b.oyaw *= f;
    x += b.ox; y += b.oy; z += b.oz; yaw += b.oyaw;
    const drawn = dt > 0 && b.cur && !cut;                  // velocity as seen on screen, which fades out while coasting
    b.guess = guessing ? { x, y, z, yaw, vx: drawn ? (x - b.px) / dt : a.vx, vz: drawn ? (z - b.pz) / dt : a.vz } : null;
    b.px = x; b.pz = z; b.cur = a;

    k.x = x; k.y = y; k.z = z; k.yaw = wrapAngle(yaw);
    k.prevS = k.s;
    k.progress = prog; k.lap = prog >= (a.lap + 1) * L && n ? n.lap : a.lap; k.s = ((prog % L) + L) % L;
    for (const g of COPY) k[g] = a[g];
    const age = Math.max(0, t - a.t);
    for (const g of COUNTDOWN) k[g] = Math.max(0, a[g] - age);
    if (a.wreckT > 0) k.wreckT = Math.max(0.01, k.wreckT);   // the owner decides when it respawns
    if (a.finished) k.finishTime = a.finishTime;
    if (k.kind === 'jeep') k.armor = a.armor;
    k.airTime = a.grounded ? 0 : (k.airTime || 0) + dt;
  }
}
