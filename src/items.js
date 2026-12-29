// Item boxes, the roulette and everything karts throw at each other. PURE: no three, no DOM.
//
// Every client calls spawn(useMsg) and simulates the same entities, but only a kart's owner (kart.local)
// decides that this kart was hit or picked something up; the others hear about it by message.
import { applyHit as physicsHit, startRunaway } from './physics.js';
import { helpAt } from './comeback.js';
import { ITEMS, GRAVITY, VALLEY_Y } from './config.js';

export const BOX_RESPAWN = 4;       // seconds
export const ROULETTE_TIME = 1.1;
export const BOX_RADIUS = 2.3;      // kart centre to box centre
export const OWN_IMMUNITY = 0.4;    // seconds before your own projectile can hit you
export const SHIELD_TIME = 10;
export const NITRO_TIME = 1.6;
export const NITRO_POW = 1.5;
export const WRENCH_SPEED = 58, WRENCH_LIFE = 6, WRENCH_BOUNCES = 5;
export const DRONE_SPEED = 55, DRONE_LIFE = 9, DRONE_HEIGHT = 1.9;
export const CLAMP_SPEED = 100, CLAMP_CLOSING = 15, CLAMP_LIFE = 35, CLAMP_EVERY = 20, CLAMP_SPIN = 1.7;   // one per CLAMP_EVERY seconds for the whole field
export const OIL_LIFE = 40, OIL_RADIUS = 1.7;
export const PAINT_AHEAD = 28, PAINT_BEHIND = 20, PAINT_FLIGHT = 0.9, PAINT_RADIUS = 7, PAINT_PUDDLE = 6;   // the smoke bomb flies the same arc
export const SMOKE_RADIUS = 9, SMOKE_TIME = 8;
export const HORN_RADIUS = 13, HORN_IMPULSE = 16, HORN_LIFE = 0.25;
const MAX_ENTITIES = 96;            // a misbehaving peer cannot grow the world without limit

//                front runner, back marker
const WEIGHTS = {
  oil: [30, 4], shield: [26, 8], wrench: [26, 13],
  nitro: [8, 27], paint: [6, 16], horn: [4, 13], drone: [0, 19], smoke: [16, 6],
};

// Only for players who are far behind, whatever their position: weight at full help (comeback.js).
const RESCUE = { runaway: 55, clamp: 22 };

/** Weighted item for a race position (1 = leading). rng() in [0,1). help 0..1 adds the comeback items; clamp = false leaves that one out. */
export function rollItem(rank, total, rng = Math.random, help = 0, clamp = true) {
  const f = total > 1 ? Math.min(1, Math.max(0, ((rank || total) - 1) / (total - 1))) : 0.5;
  const ids = Object.keys(WEIGHTS), w = ids.map((k) => WEIGHTS[k][0] + (WEIGHTS[k][1] - WEIGHTS[k][0]) * Math.max(f, help));
  if (help > 0) { ids.push('runaway'); w.push(RESCUE.runaway * help); if (clamp) { ids.push('clamp'); w.push(RESCUE.clamp * help); } }
  let r = rng() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < ids.length; i++) { r -= w[i]; if (r < 0) return ids[i]; }
  return 'nitro';
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 80;
const isKart = (v) => (Number.isInteger(v) && v >= 0 && v < 256) || isId(v);   // karts are numbered; strings are fine too
const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** Clean copy of a use message from the network, or null when it is not usable. */
export function validateUse(m) {
  if (!m || typeof m !== 'object' || m.t !== 'use') return null;
  if (typeof m.item !== 'string' || !Object.hasOwn(ITEMS, m.item) || !isId(m.eid) || !isKart(m.by)) return null;
  if (!num(m.x) || !num(m.y) || !num(m.z) || !num(m.yaw)) return null;
  return {
    t: 'use', eid: m.eid, by: m.by, item: m.item,
    x: clamp(m.x, -2000, 2000), y: clamp(m.y, -60, 200), z: clamp(m.z, -2000, 2000),
    yaw: Math.atan2(Math.sin(m.yaw), Math.cos(m.yaw)), v: num(m.v) ? clamp(m.v, 0, 70) : 0,
    back: m.back === true, target: isKart(m.target) ? m.target : null, seed: num(m.seed) ? Math.abs(Math.trunc(m.seed)) % 1e9 : 0,
  };
}

export class ItemWorld {
  /** opts.applyHit replaces physics.applyHit, opts.rng replaces Math.random (tests). */
  constructor(track, { applyHit = physicsHit, rng = Math.random } = {}) {
    this.track = track; this.applyHit = applyHit; this.rng = rng;
    this.counters = new Map();      // kart id -> last eid number; survives reset() so late messages never collide
    this.entities = new Map();
    // takenT: seconds until the box is back, 0 = there to be taken
    this.boxes = track.itemBoxes.map((b, i) => {
      const p = track.lane(b.cut).place(b.s, b.lateral);
      return { i, x: p.x, y: p.y + 1.35, z: p.z, takenT: 0 };
    });
    this._p = {}; this._q = {}; this.clampAt = -1e9;
    this.epoch = 0;                 // counts resets, so the view can clear without playing hit effects
  }

  reset() { this.epoch++; this.entities.clear(); this.clampAt = -1e9; for (const b of this.boxes) b.takenT = 0; }
  takeBox(i) { const b = this.boxes[i]; if (b) b.takenT = BOX_RESPAWN; }

  /** Drop an entity that hit someone elsewhere. Area items (paint, smoke, horn) hit many karts, so they expire on their own. */
  removeEntity(eid) {
    const e = this.entities.get(eid);
    if (e && e.item !== 'paint' && e.item !== 'smoke' && e.item !== 'horn') this.entities.delete(eid);
  }

  /**
   * The kart's owner uses an item. Applies self-effects and clears kart.item.
   * Returns the message to broadcast AND pass to spawn(), or null when nothing happened.
   */
  use(kart, itemId, now, back = false, karts = null) {
    if (!Object.hasOwn(ITEMS, itemId ?? '') || kart.wreckT > 0 || kart.falling) return null;
    const n = (this.counters.get(kart.id) || 0) + 1;
    this.counters.set(kart.id, n);
    if (itemId === 'nitro') { kart.boostT = Math.max(kart.boostT || 0, NITRO_TIME); kart.boostPow = Math.max(kart.boostPow || 0, NITRO_POW); }
    if (itemId === 'shield') kart.shieldT = SHIELD_TIME;
    if (itemId === 'runaway') startRunaway(kart);
    kart.item = null;
    return {
      t: 'use', eid: `${kart.id}-${n}`, by: kart.id, item: itemId, x: kart.x, y: kart.y, z: kart.z, yaw: kart.yaw,
      v: Math.max(0, kart.speed || 0), back: !!back,
      target: itemId === 'drone' ? this._ahead(kart, karts || this._karts || []) : itemId === 'clamp' ? this._leader(kart, karts || this._karts || []) : null, seed: Math.floor(this.rng() * 1e9),
    };
  }

  /** Id of the kart directly ahead in the race, or null for the leader. */
  _ahead(kart, karts) {
    let best = null;
    for (const k of karts) if (k !== kart && k.id !== kart.id && !k.finished && k.progress > kart.progress && (!best || k.progress < best.progress)) best = k;
    return best && best.id;
  }

  /** Id of the player in front of everybody (or of the leading computer kart when no player is ahead). */
  _leader(kart, karts) {
    let best = null;
    for (const k of karts) if (k.id !== kart.id && !k.finished && k.progress > kart.progress && (!best || (!k.ai && best.ai) || (!k.ai === !best.ai && k.progress > best.progress))) best = k;
    return best && best.id;
  }

  _ground(e) {                      // road surface under e; refreshes this._p and e.s
    if (e.s != null) e.cut = this.track.laneAt(e.x, e.z, e.s, e.cut);
    const T = this.track.lane(e.cut), p = T.project(e.x, e.z, e.s, this._p);
    e.s = p.s;
    return p.y + T.rampHeight(p.s);
  }

  /** Create the entity described by a use message, on every client. Returns it, or null (bad message, duplicate, self-only item). */
  spawn(useMsg, karts, now) {
    const m = validateUse(useMsg);
    if (!m || this.entities.has(m.eid)) return null;
    // If we ever take over this kart from its owner, keep numbering after the ids already used.
    const n = m.eid.startsWith(m.by + '-') ? Number(m.eid.slice(String(m.by).length + 1)) : NaN;
    if (Number.isSafeInteger(n) && n > (this.counters.get(m.by) || 0)) this.counters.set(m.by, n);
    if (m.item === 'nitro' || m.item === 'shield' || m.item === 'runaway') return null;

    const user = karts?.find((k) => k.id === m.by);
    const e = { eid: m.eid, item: m.item, by: m.by, x: m.x, y: m.y, z: m.z, vx: 0, vy: 0, vz: 0, yaw: m.yaw, t: 0, life: 1, seed: m.seed, back: m.back, s: user?.s ?? null, cut: user?.cut || 0 };
    const fx = Math.sin(m.yaw), fz = Math.cos(m.yaw);
    const ground = this._ground(e), p = this._p, lat = p.lateral, T = this.track.lane(e.cut);
    if (m.item === 'wrench') {
      const d = m.back ? -1 : 1;
      e.life = WRENCH_LIFE; e.bounces = 0;
      e.x += fx * d * 2.4; e.z += fz * d * 2.4; e.y = Math.max(m.y, Math.abs(lat) < p.hw + 1 ? ground : m.y) + 0.7;
      e.vx = fx * d * WRENCH_SPEED; e.vz = fz * d * WRENCH_SPEED;
      if (m.back) e.yaw = Math.atan2(-fx, -fz);
    } else if (m.item === 'drone') {
      e.life = DRONE_LIFE; e.target = m.target; e.y = m.y + DRONE_HEIGHT; e.lateral = lat;
    } else if (m.item === 'clamp') {
      e.life = m.target == null ? DRONE_LIFE : CLAMP_LIFE; e.target = m.target; e.y = m.y + DRONE_HEIGHT; e.lateral = lat; this.clampAt = now;
    } else if (m.item === 'oil') {
      e.life = OIL_LIFE; e.x -= fx * 3; e.z -= fz * 3;
      this._ground(e);              // keep it on the tarmac: never inside a wall or floating beside the cliff
      T.place(p.s, clamp(p.lateral, -p.hw + 1, p.hw - 1), e);
    } else if (m.item === 'paint' || m.item === 'smoke') {
      // Flies along the road, leading by the distance the thrower covers meanwhile, so it lands ahead of (or behind) them.
      const sameWay = fx * p.tx + fz * p.tz >= 0 ? 1 : -1;
      e.life = PAINT_FLIGHT + (m.item === 'smoke' ? SMOKE_TIME : PAINT_PUDDLE); e.landed = false;
      if (m.item === 'smoke') e.met = new Set();   // karts it already blinded: once per cloud
      e.s0 = p.s; e.lat0 = lat; e.y0 = m.y + 1.4; e.y = e.y0;
      e.ds = sameWay * (m.v * PAINT_FLIGHT + (m.back ? -PAINT_BEHIND : PAINT_AHEAD));
      const end = T.sample(p.s + e.ds, this._q);
      e.lat1 = clamp(lat, -end.hw + 1, end.hw - 1);
      e.y1 = T.place(p.s + e.ds, e.lat1, this._q).y;
    } else if (m.item === 'horn') {
      e.life = HORN_LIFE; e.fired = false;
    }
    if (this.entities.size >= MAX_ENTITIES) this.entities.delete(this.entities.keys().next().value);
    this.entities.set(e.eid, e);
    return e;
  }

  /** Fixed-step update. Pushes {t:'box',i,id} {t:'item',id,item} (roulette stopped) and {t:'hit',eid,id,by,item}. */
  step(dt, now, karts, ev) {
    this._karts = karts;
    for (const b of this.boxes) if (b.takenT > 0) b.takenT = Math.max(0, b.takenT - dt);
    for (const k of karts) if (k.local) this._pickup(k, karts, dt, now, ev);
    for (const e of this.entities.values()) {
      e.t += dt;
      if (e.t >= e.life) { this.entities.delete(e.eid); continue; }
      this[e.item](e, dt, now, karts, ev);
    }
  }

  _pickup(k, karts, dt, now, ev) {
    if (k.itemRollT > 0) {
      k.itemRollT -= dt;
      if (k.itemRollT > 0) return;
      k.itemRollT = 0; k.item = rollItem(k.rank, karts.length, this.rng, k.ai ? 0 : helpAt(k.behind), now - this.clampAt > CLAMP_EVERY && !karts.some((o) => o.item === 'clamp'));
      ev.push({ t: 'item', id: k.id, item: k.item });
      return;
    }
    if (k.item || k.finished || k.wreckT > 0 || k.falling || k.runawayT > 0) return;
    for (const b of this.boxes) {
      if (b.takenT > 0 || Math.abs(b.y - 1.35 - k.y) > 3 || (b.x - k.x) ** 2 + (b.z - k.z) ** 2 > BOX_RADIUS ** 2) continue;
      this.takeBox(b.i); k.itemRollT = ROULETTE_TIME;
      ev.push({ t: 'box', i: b.i, id: k.id });
      return;
    }
  }

  // --- hits -------------------------------------------------------------------------------------------------------
  /** Can this client decide that e touches k? */
  _canHit(e, k) {
    return k.local && !(k.wreckT > 0) && !k.falling && (k.id !== e.by || e.t > OWN_IMMUNITY);
  }

  _strike(e, k, hit, now, ev) {
    this.applyHit(k, { by: e.by, ix: 0, iz: 0, ...hit }, now, ev);   // a shield still uses the item up
    ev.push({ t: 'hit', eid: e.eid, id: k.id, by: e.by, item: e.item });
  }

  /** First local kart within r of e takes the hit and consumes the entity. */
  _touch(e, r, dy, karts, hit, now, ev) {
    for (const k of karts) {
      if (!this._canHit(e, k) || Math.abs(k.y - e.y) > dy || (k.x - e.x) ** 2 + (k.z - e.z) ** 2 > r * r) continue;
      this._strike(e, k, hit, now, ev);
      this.entities.delete(e.eid);
      return true;
    }
    return false;
  }

  // --- behaviour per item -------------------------------------------------------------------------------------------
  wrench(e, dt, now, karts, ev) {
    e.x += e.vx * dt; e.z += e.vz * dt;
    const ground = this._ground(e) + 0.7, p = this._p, side = p.lateral < 0 ? -1 : 1, edge = this.track.lane(e.cut).edge(p.s, side);
    const over = Math.abs(p.lateral) - edge.at;
    if (over > 0 && edge.type !== 'cliff') {
      const out = (e.vx * p.rx + e.vz * p.rz) * side;    // speed into the wall
      if (out > 0) {
        if (++e.bounces > WRENCH_BOUNCES) { this.entities.delete(e.eid); return; }
        e.vx -= 2 * out * side * p.rx; e.vz -= 2 * out * side * p.rz;
      }
      e.x -= p.rx * side * over; e.z -= p.rz * side * over;
      e.yaw = Math.atan2(e.vx, e.vz);
    }
    e.vy -= GRAVITY * dt; e.y += e.vy * dt;
    if (over > 0 && edge.type === 'cliff') {
      if (e.y < VALLEY_Y) { this.entities.delete(e.eid); return; }
    } else if (e.y < ground + 0.5 && e.vy <= 0) { e.y = ground; e.vy = 0; }   // hugs the road, but flies off ramps
    this._touch(e, 2.2, 2.4, karts, { kind: 'spin', dmg: 34, ix: e.vx * 0.12, iz: e.vz * 0.12 }, now, ev);
  }

  drone(e, dt, now, karts, ev) {
    const clamps = e.item === 'clamp', fast = clamps ? CLAMP_SPEED : DRONE_SPEED;
    let target = e.target != null && karts.find((k) => k.id === e.target);
    if (clamps && target?.finished) { this.entities.delete(e.eid); return; }
    if (!target) {                  // thrown by the leader: patrol ahead and lock on to whoever comes up next
      let best = 40;
      for (const k of karts) { const g = this.track.delta(e.s, k.s ?? 0); if (k.id !== e.by && !(k.wreckT > 0) && g > -3 && g < best) { best = g; target = k; } }
    }
    // follows its target into the shortcut, but only changes lanes where they are one
    const cut = this.track.cut; e.cut = !cut || e.s <= cut.start || e.s >= cut.end ? 0 : e.s - cut.start < 6 && target ? target.cut || 0 : e.cut || 0;
    const T = this.track.lane(e.cut);
    let ds = fast * dt, wantLat = Math.sin(e.t * 2.2) * 3.5, x0 = e.x, z0 = e.z;
    if (target) {
      const gap = T.delta(e.s, target.s ?? 0);
      wantLat = target.lateral || 0;
      if (gap > -25 && gap < 40) ds = clamp(gap, -20 * dt, (clamps ? Math.max(20, target.speed || 0) + CLAMP_CLOSING : Math.max(DRONE_SPEED, (target.speed || 0) + 8)) * dt);
    }
    const p = T.sample(e.s, this._p);
    e.s = (p.s + ds + T.length) % T.length;
    // Near the target follow it anywhere; otherwise stay inside the road (and the tunnels).
    e.lateral += clamp((target ? wantLat : clamp(wantLat, -p.hw + 1, p.hw - 1)) - e.lateral, -16 * dt, 16 * dt);
    T.place(e.s, e.lateral, e);
    e.y += DRONE_HEIGHT + Math.sin(e.t * 9) * 0.12;
    if (dt > 0) { e.vx = (e.x - x0) / dt; e.vz = (e.z - z0) / dt; }
    if (e.vx ** 2 + e.vz ** 2 > 4) e.yaw = Math.atan2(e.vx, e.vz);
    const hit = { kind: 'blast', dmg: 45, ix: e.vx * 0.1, iz: e.vz * 0.1, ...(clamps && { spin: CLAMP_SPIN }) };
    if (target) this._touch(e, 2.6, 4, [target], hit, now, ev);
  }

  clamp(e, dt, now, karts, ev) { this.drone(e, dt, now, karts, ev); }   // same flight, but straight to the front

  oil(e, dt, now, karts, ev) {
    const a = (e.seed % 628) / 100;                       // small slide in a random but shared direction
    this._touch(e, OIL_RADIUS + 0.7, 1.2, karts, { kind: 'spin', dmg: 20, ix: Math.sin(a) * 3, iz: Math.cos(a) * 3 }, now, ev);
  }

  /** One step along a thrower's arc. True on the step it comes down. */
  _lob(e, dt) {
    const u = Math.min(1, e.t / PAINT_FLIGHT), x0 = e.x, z0 = e.z;
    this.track.lane(e.cut).place(e.s0 + e.ds * u, e.lat0 + (e.lat1 - e.lat0) * u, this._q);
    e.x = this._q.x; e.z = this._q.z; e.y = e.y0 + (e.y1 - e.y0) * u + 4.4 * 4 * u * (1 - u);
    if (dt > 0) { e.vx = (e.x - x0) / dt; e.vz = (e.z - z0) / dt; }
    if (u < 1) return false;
    e.landed = true; e.y = e.y1; e.vx = e.vz = 0;
    return true;
  }

  paint(e, dt, now, karts, ev) {
    if (e.landed || !this._lob(e, dt)) return;
    for (const k of karts) {
      if (this._canHit(e, k) && Math.abs(k.y - e.y) < 5 && (k.x - e.x) ** 2 + (k.z - e.z) ** 2 <= PAINT_RADIUS ** 2) this._strike(e, k, { kind: 'paint', dmg: 10 }, now, ev);
    }
  }

  /** Stays on the road and blinds everyone who drives in, except the thrower. */
  smoke(e, dt, now, karts, ev) {
    if (!e.landed && !this._lob(e, dt)) return;
    for (const k of karts) {
      if (k.id === e.by || e.met.has(k.id) || !this._canHit(e, k) || Math.abs(k.y - e.y) > 5 || (k.x - e.x) ** 2 + (k.z - e.z) ** 2 > SMOKE_RADIUS ** 2) continue;
      e.met.add(k.id);
      this._strike(e, k, { kind: 'smoke' }, now, ev);
    }
  }

  horn(e, dt, now, karts, ev) {
    if (e.fired) return;
    e.fired = true;
    for (const k of karts) {
      if (k.id === e.by || !this._canHit(e, k) || Math.abs(k.y - e.y) > 6) continue;
      let dx = k.x - e.x, dz = k.z - e.z; const d = Math.hypot(dx, dz);
      if (d > HORN_RADIUS) continue;
      if (d < 0.01) { dx = -Math.cos(e.yaw); dz = Math.sin(e.yaw); } else { dx /= d; dz /= d; }
      const f = HORN_IMPULSE * (1 - 0.6 * d / HORN_RADIUS);
      this._strike(e, k, { kind: 'shove', dmg: 22, ix: dx * f, iz: dz * f }, now, ev);
    }
  }
}
