// One race: karts, items, countdown, scoring, and who is allowed to decide what online. PURE: no three, no DOM.
//
// Authority: every client simulates its own kart, the host also simulates the jeep and the police.
//   - snapshots (20 Hz, lossy) carry kart state from its owner to everyone else
//   - messages (reliable) carry things that happen once: use, box, hit, bump, wreck, spin, fall, finish
// The app listens through onEvent(event) and sees local and remote happenings the same way (event.remote is set on the latter).
import { MAX_KARTS, TICK, PAINTS, POINTS, POINTS_JEEP_WRECK, POINTS_WRECK, DEFAULT_LAPS } from './config.js';
import { createKart, stepKart, collideKarts, applyBump, rankKarts, startBoost } from './physics.js';
import { aiInput } from './ai.js';
import { ItemWorld, validateUse } from './items.js';
import { packKarts, Interpolator } from './snapshot.js';

export const COUNTDOWN = 3.6;               // seconds between a start message and GO on the slowest screen
const STATE_HZ = 20, AFTER_FIRST = 40;      // how long the others get once the first human is home (online)
const SHARED = new Set(['wreck', 'fall', 'spin', 'finish', 'blocked', 'respawn']);   // one-off events the others should see and hear
const COPS = ['Officer Dent', 'Sgt. Siren', 'Constable U-Turn', 'Officer Bumper', 'Captain Clamp', 'Deputy Detour', 'Sgt. Sirloin'];
const finite = Number.isFinite;

/** Who starts where. humans: [{owner, name, paint}]. Returns the roster the host broadcasts. */
export function makeRoster(humans) {
  const cops = MAX_KARTS - 1 - humans.length, front = Math.min(1, cops), out = [];
  for (let i = 0; i < front; i++) out.push({ kind: 'police', name: COPS[i], paint: 0, owner: null });
  out.push({ kind: 'jeep', name: 'Jeep Guy', paint: 0, owner: null });
  for (const h of humans) out.push({ kind: 'hero', name: h.name, paint: h.paint, owner: h.owner });
  for (let i = front; i < cops; i++) out.push({ kind: 'police', name: COPS[i], paint: 0, owner: null });
  return out.map((r, i) => ({ id: i, ...r }));
}

/** Total score of a kart as it stands. */
export const scoreOf = (k) => (POINTS[k.rank - 1] || 0) + k.jeepWrecks * POINTS_JEEP_WRECK + k.wrecks * POINTS_WRECK;

export class Race {
  /** clock() -> seconds, shared by all clients online. startAt is on that clock. net is null for solo and demo races. */
  constructor({ track, roster, laps = DEFAULT_LAPS, difficulty = 1, startAt, clock, net = null, myOwner = 'me', demo = false, onEvent = () => {} }) {
    Object.assign(this, { track, laps, difficulty, startAt, clock, net, demo, onEvent });
    this.isHost = !net || net.isHost;
    this.karts = roster.map((r, i) => {
      const ai = r.owner == null || demo, local = ai ? this.isHost : r.owner === myOwner;
      const k = createKart({ id: r.id, kind: r.kind, name: r.name, paint: PAINTS[r.paint] ? r.paint : 0, ai, local, owner: ai ? this._hostId() : r.owner }, track, i);
      k.lapsTotal = demo ? 9999 : laps; k.human = !ai; return k;
    });
    this.byId = new Map(this.karts.map((k) => [k.id, k]));
    this.me = this.karts.find((k) => k.human && k.local) || null;
    this.jeep = this.karts.find((k) => k.kind === 'jeep') || null;
    this.items = new ItemWorld(track);
    this.interp = net ? new Interpolator(track.length) : null;
    this.t = this._now(); this.acc = 0; this.ev = []; this.phase = this.t < 0 ? 'grid' : 'race';
    this.held = 0; this.count = 4; this.sendT = 0; this.firstHome = null; this.over = false; this._use = false; this._back = false;
    this.pending = { steer: 0, throttle: 0, brake: 0, drift: false, use: false, back: false };
    rankKarts(this.karts);
  }
  _hostId() { return this.net ? this.net.hostId : 'me'; }
  _now() { return this.clock() - this.startAt; }

  /** Call once per frame. input is what the player holds right now (use = pressed this frame). */
  update(dt, input) {
    const now = this._now(), p = this.pending;
    if (input) { Object.assign(p, input); if (input.use) { this._use = true; this._back = !!input.back; } }
    // countdown
    if (this.phase === 'grid') {
      const left = Math.ceil(-now); if (left < this.count && left <= 3 && left > 0) { this.count = left; this._emit({ t: 'count', n: left }); }
      this.held = p.throttle > 0.4 ? this.held + dt : 0;
      if (now >= 0) {
        this.phase = 'race'; this.acc = 0; this.t = now; this._emit({ t: 'count', n: 0 });
        if (this.me) { const r = startBoost(this.me, this.held); if (r > 0) this._emit({ t: 'boost', id: this.me.id, level: r, src: 'start' }); else if (r < 0) this._emit({ t: 'stall', id: this.me.id }); }
        for (const k of this.karts) if (k.ai && k.local && ((k.id * 7) % 5) / 5 < 0.25 + this.difficulty * 0.2) startBoost(k, 0.5);
      }
    } else {
      this.acc = Math.min(this.acc + dt, 0.25);
      while (this.acc >= TICK) { this.acc -= TICK; this._tick(now - this.acc); }
    }
    this.t = now;
    if (this.interp) {
      this.interp.apply(this.karts, this.clock());
      this.sendT -= dt; if (this.sendT <= 0) { this.sendT = Math.max(this.sendT + 1 / STATE_HZ, 0); const mine = this.karts.filter((k) => k.local); if (mine.length) this.net.sendState(packKarts(mine, this.clock())); }
    }
    this._checkOver();
  }

  _tick(now) {
    const { karts, track, ev, items } = this;
    for (const k of karts) {
      if (!k.local) continue;
      const auto = k.ai || k.finished, input = auto ? aiInput(k, karts, track, now, TICK, this.difficulty, items.entities) : this.pending;
      const use = auto ? input.use && !k.finished : this._use, back = auto ? input.back : this._back;
      stepKart(k, input, TICK, track, now, ev);
      if (use && k.item && !k.finished && !(k.spinT > 0)) {
        const m = items.use(k, k.item, now, back, karts);
        if (m) { items.spawn(m, karts, now); this.net?.send(m); this._emit(m); }
      }
      if (!auto) this._use = false;
    }
    collideKarts(karts, TICK, now, ev);
    items.step(TICK, now, karts, ev);
    rankKarts(karts);
    if (ev.length) { const list = ev.splice(0); for (const e of list) this._local(e); }
  }

  // ---- things that happened here
  _local(e) {
    if (this.net) {
      if (e.t === 'bump') { const k = this.byId.get(e.id); if (k) this.net.sendTo(k.owner, e); }
      else if (e.t === 'hit' || e.t === 'box') this.net.send(e);
      else if (SHARED.has(e.t)) this.net.send({ t: 'ev', e });
    }
    this._apply(e);
  }
  _apply(e) {
    if (e.t === 'wreck' && e.by != null && e.by !== e.id) {
      const by = this.byId.get(e.by), k = this.byId.get(e.id);
      if (by && k && !by.finished) { if (k.kind === 'jeep') by.jeepWrecks++; else by.wrecks++; }
    }
    if (e.t === 'finish') { const k = this.byId.get(e.id); if (k) { k.finished = true; k.finishTime = e.time; if (k.human && this.firstHome == null) this.firstHome = this.t; rankKarts(this.karts); e.rank = k.rank; } }
    this._emit(e);
  }
  _emit(e) { this.onEvent(e); }

  // ---- things that happened elsewhere. `from` is stamped by the host, everything else is checked
  message(from, m) {
    const now = this._now(), owns = (id) => this.byId.get(id)?.owner === from;
    if (m.t === 'use') { const u = validateUse(m); if (u && owns(u.by)) { this.items.spawn(u, this.karts, now); this._emit({ ...u, remote: true }); } }
    else if (m.t === 'box') { if (owns(m.id) && Number.isInteger(m.i)) { this.items.takeBox(m.i); this._emit({ t: 'box', i: m.i, id: m.id, remote: true }); } }
    else if (m.t === 'hit') { if (owns(m.id) && typeof m.eid === 'string') { this.items.removeEntity(m.eid); this._emit({ t: 'hit', eid: m.eid, id: m.id, by: m.by, item: m.item, remote: true }); } }
    else if (m.t === 'bump') {
      const k = this.byId.get(m.id); if (!k?.local || (m.by != null && !owns(m.by)) || !finite(m.ix) || !finite(m.iz)) return;
      applyBump(k, m, now, this.ev); const list = this.ev.splice(0); for (const e of list) this._local(e);
    } else if (m.t === 'ev') {
      const e = m.e; if (!e || !SHARED.has(e.t) || !owns(e.id) || this.byId.get(e.id).local) return;
      if (e.t === 'finish' && (!finite(e.time) || this.byId.get(e.id).finished && this.byId.get(e.id).finishTime)) return;
      if (e.t === 'wreck' && !(finite(e.x) && finite(e.y) && finite(e.z))) return;
      this._apply({ ...e, remote: true });
    } else if (m.t === 'takeover' && from === this._hostId()) this._autopilot(m.id);
  }
  state(from, data) { this.interp?.push(from, data, this.clock()); }

  /** A player left. The host's computer drives their kart home. */
  playerLeft(owner) {
    if (!this.isHost) return;
    for (const k of this.karts) if (k.human && k.owner === owner) { this.net?.send({ t: 'takeover', id: k.id }); this._autopilot(k.id); }
  }
  _autopilot(id) {
    const k = this.byId.get(id); if (!k || k === this.me) return;
    k.ai = true; k.human = false; k.owner = this._hostId(); k.local = this.isHost; k.name += ' (left)'; this._emit({ t: 'takeover', id });
  }

  _checkOver() {
    if (this.over || this.demo || this.phase !== 'race' || !this.isHost) return;
    const humans = this.karts.filter((k) => k.human), home = humans.every((k) => k.finished);
    if (home && this._homeAt == null) this._homeAt = this.t;
    if (this._homeAt != null ? this.t - this._homeAt > 4.5 : this.firstHome != null && this.t - this.firstHome > AFTER_FIRST) {
      this.over = true; const rows = this.results(); this.net?.send({ t: 'results', rows }); this._emit({ t: 'results', rows });
    }
  }
  results() {
    rankKarts(this.karts);
    return this.karts.map((k) => ({ id: k.id, rank: k.rank, name: k.name, kind: k.kind, paint: k.paint, time: k.finishTime, finished: k.finished, jeepWrecks: k.jeepWrecks, wrecks: k.wrecks, points: scoreOf(k) }))
      .sort((a, b) => b.points - a.points || a.rank - b.rank);
  }
}
