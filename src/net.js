// Multiplayer: star topology, the room creator is the host and relays everything.
//
//   Net            room logic, identical for every transport (players, relay, clock, heartbeat)
//   PeerTransport  WebRTC through PeerJS and its free public broker (global `Peer`)
//   BusTransport   the same thing over a BroadcastChannel (tabs of one browser) or any fake bus in tests
//
// A transport is { open(id) -> Promise, connect(id) -> Promise<link>, onLink(link), destroy() }.
// A link is { send(string|ArrayBuffer) reliable+ordered, sendState(ArrayBuffer) lossy, hasLossy, useLossy,
//             buffered(lossy) -> bytes, close(), onData(string|ArrayBuffer), onClose() }.
//
// Everything a remote sends is untrusted: sizes, rates and shapes are checked and the host stamps the sender.
import { VERSION, MAX_HUMANS, PAINTS, RELAY } from './config.js';

export const ID_PREFIX = 'dekujuu-drift-v1-';
export const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ2346789';   // no I L O 0 1 5
export const CODE_LENGTH = 5;
export const MAX_NAME = 14;
const MAX_MSG = 16000;          // characters of JSON per reliable message
const MAX_STATE = 2048;         // bytes per state packet
const MAX_BUFFERED = 8192;      // skip state packets while this much is still queued
const HOST_ID = 'p1';

const MESSAGES = {
  'bad-code': `Room codes are ${CODE_LENGTH} letters and numbers. Check it and try again.`,
  'not-found': 'No room with that code. Check the code, and that the host still has the game open.',
  full: 'That room is full.',
  version: 'You and the host have different versions of the game. Reload the page on both sides.',
  'in-progress': 'That room is in the middle of a race. Try again when it finishes.',
  broker: 'Cannot reach the matchmaking server. Check your internet connection and try again.',
  timeout: 'The room did not answer in time. Try again, or try another network.',
  'connect-failed': 'Could not connect to the host. A firewall, VPN or strict router may be blocking it.',
  unsupported: 'This browser cannot play online (WebRTC is missing or blocked).',
  cancelled: 'Cancelled.',
  'host-left': 'The host closed the room.',
  lost: 'The connection to the host was lost.',
  kicked: 'You were disconnected from the room.',
};
export function netError(code, cause) {
  const e = new Error(MESSAGES[code] || 'Something went wrong with the connection.');
  e.code = code; if (cause) e.cause = cause;
  return e;
}

// ---------------------------------------------------------------- helpers
export const normalizeCode = (c) => String(c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export function makeCode() {
  let s = '';
  for (const v of crypto.getRandomValues(new Uint32Array(CODE_LENGTH))) s += CODE_CHARS[v % CODE_CHARS.length];
  return s;
}
export function cleanName(name) {
  const t = String(typeof name === 'string' ? name : '').slice(0, 200).normalize('NFC')
    .replace(/\s+/g, ' ').replace(/[\p{C}\p{Zl}\p{Zp}<>]/gu, '').replace(/(\p{M}{2})\p{M}+/gu, '$1').trim();
  let out = '';
  for (const ch of t) { if (out.length + ch.length > MAX_NAME) break; out += ch; }
  return out.trim() || 'Driver';
}
const cleanPaint = (p) => (Number.isInteger(p) && p >= 0 && p < PAINTS.length ? p : 0);
/** Wanted paint if free, otherwise the next free one in the direction the player was browsing. */
function pickPaint(want, taken, current) {
  const n = PAINTS.length;
  const dir = current != null && (want - current + n) % n > n / 2 ? -1 : 1;
  for (let k = 0; k < n; k++) { const p = (want + dir * k + n * n) % n; if (!taken.has(p)) return p; }
  return want;
}
const hidden = () => globalThis.document?.visibilityState === 'hidden';
const isObj = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
const toBuffer = (d) => (d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : null);

class Bucket {                                              // token bucket rate limiter
  constructor(rate, burst) { this.rate = rate; this.burst = this.n = burst; this.t = null; }
  take(t) {
    if (this.t !== null) this.n = Math.min(this.burst, this.n + (t - this.t) * this.rate);
    this.t = t;
    if (this.n < 1) return false;
    this.n--; return true;
  }
}

// ---------------------------------------------------------------- Net
export class Net {
  /** transport: 'peerjs' | 'broadcast' | () => transport. The rest is for tests. Times in seconds. */
  constructor({ transport = 'peerjs', clock = () => performance.now() / 1000, version = VERSION,
    pingEvery = 1, silence = 8, hiddenSilence = 25, joinTimeout = 15 } = {}) {
    this._make = typeof transport === 'function' ? transport
      : transport === 'broadcast' ? () => new BusTransport(broadcastBus()) : () => new PeerTransport();
    this._clock = clock; this._version = version;
    this._pingEvery = pingEvery; this._silence = silence; this._hiddenSilence = Math.max(silence, hiddenSilence); this._joinTimeout = joinTimeout;
    this._fns = {};
    this.profile = { name: 'Driver', paint: 0, ready: false };
    this.hostLocked = false;                                // host: true => newcomers get 'in-progress'
    this._onHide = () => this.leave(true);
    this._onVis = () => this._sendVis();
    this._reset();
  }

  _reset() {
    this.isHost = false; this.myId = null; this.hostId = null; this.code = null; this.players = [];
    this._tr = null; this._conns = new Set(); this._up = null; this._nextTag = 2;
    this._offset = 0; this._samples = []; this._lastHostTime = -Infinity;
  }

  get connected() { return this.myId !== null; }

  // ---- events: 'players'(list) 'msg'(fromId,msg) 'state'(fromId,ArrayBuffer) 'left'(id,player) 'closed'(code,text) 'ping'(list)
  on(type, fn) { (this._fns[type] ||= new Set()).add(fn); return () => this.off(type, fn); }
  off(type, fn) { this._fns[type]?.delete(fn); }
  _emit(type, ...a) { for (const fn of [...(this._fns[type] || [])]) try { fn(...a); } catch (e) { console.error(e); } }

  // ---- opening and leaving
  async host(name) {
    this.leave();
    if (name !== undefined) this.profile.name = cleanName(name);
    for (let i = 0; i < 6; i++) {
      const code = makeCode(), tr = this._tr = this._make();
      try { await this._guard(tr.open(ID_PREFIX + code), 'broker'); }
      catch (e) {
        tr.destroy();
        if (e.code === 'taken') continue;
        if (this._tr === tr) this._tr = null;
        throw e;
      }
      this.isHost = true; this.code = code; this.myId = this.hostId = HOST_ID;
      this.players = [{ id: HOST_ID, ...this.profile, ping: 0 }];
      tr.onLink = (l) => this._incoming(l);
      this._start();
      this._emit('players', this.players);
      return code;
    }
    throw netError('broker');
  }

  async join(code, name) {
    this.leave();
    if (name !== undefined) this.profile.name = cleanName(name);
    code = normalizeCode(code);
    if (code.length !== CODE_LENGTH || [...code].some((c) => !CODE_CHARS.includes(c))) throw netError('bad-code');
    const tr = this._tr = this._make();
    const t0 = this._clock();
    try {
      const rnd = [...crypto.getRandomValues(new Uint32Array(4))].map((v) => v.toString(36)).join('');
      await this._guard(tr.open(`${ID_PREFIX}c-${rnd}`, true), 'broker');
      const left = () => Math.max(0.05, this._joinTimeout - (this._clock() - t0));
      const link = await this._guard(tr.connect(ID_PREFIX + code), 'timeout', left());
      await this._guard(new Promise((res, rej) => {
        this._up = { link, seen: this._clock() };
        link.onData = (d) => (this.connected ? this._clientData(d) : this._handshake(d, link, code, res, rej));
        link.onClose = () => (this.connected && this._up?.link === link ? this._closed('lost') : rej(netError('connect-failed')));
        link.send(JSON.stringify({ t: 'hello', v: this._version, c: this._clock(), u: link.hasLossy, z: hidden(), ...this.profile }));
      }), 'timeout', left());
    } catch (e) {
      tr.destroy();
      if (this._tr === tr) this._reset();
      throw e;
    }
  }

  /** Leave the room (or cancel host()/join()). `now` skips the short flush, for page unload. */
  leave(now = false) {
    this._abort?.(netError('cancelled'));
    const tr = this._tr;
    if (this.connected) {
      const bye = '{"t":"bye"}';
      if (this.isHost) for (const c of this._conns) c.link.send(bye); else this._up.link.send(bye);
    }
    this._stop(tr, now);
  }

  _stop(tr, now) {
    clearInterval(this._timer); clearTimeout(this._burst);
    globalThis.removeEventListener?.('pagehide', this._onHide);
    globalThis.document?.removeEventListener('visibilitychange', this._onVis);
    for (const c of [...this._conns, this._up]) if (c) c.link.onData = c.link.onClose = () => {};
    this._reset();
    if (!tr) return;
    tr.onLink = (l) => l.close();
    if (now) tr.destroy(); else setTimeout(() => tr.destroy(), 250);     // let 'bye' out first
  }

  /** Race an operation against a timeout and against leave(). */
  _guard(p, code, secs = this._joinTimeout) {
    let timer; const tr = this._tr;
    return Promise.race([p, new Promise((_, rej) => {
      this._abort = rej;
      timer = setTimeout(() => rej(netError(code)), secs * 1000);
    })]).then((v) => { if (this._tr !== tr) throw netError('cancelled'); return v; }).finally(() => { clearTimeout(timer); });
  }

  _start() {
    this._lastTick = this._clock();
    this._timer = setInterval(() => this._tick(), this._pingEvery * 1000);
    globalThis.addEventListener?.('pagehide', this._onHide);  // fires on real unloads only, unlike beforeunload
    globalThis.document?.addEventListener('visibilitychange', this._onVis);
  }

  // A hidden tab may be throttled or frozen (phones): say so, and the other side waits longer before giving up.
  _sendVis() {
    if (!this.connected) return;
    const w = JSON.stringify({ t: 'vis', z: hidden() });
    if (this.isHost) { for (const c of this._conns) if (c.id) c.link.send(w); } else this._up.link.send(w);
  }
  _patience(peer) { return peer.hidden ? this._hiddenSilence : this._silence; }

  _closed(code) {                                           // the room ended under a client
    this._stop(this._tr, false);
    this._emit('closed', code, netError(code).message);
  }

  // ---- heartbeat
  _tick() {
    const t = this._clock(), gap = t - this._lastTick; this._lastTick = t;
    const slept = gap > this._pingEvery + 2 ? gap : 0;      // this tab was suspended: give the others a fresh chance
    if (!this.isHost) {
      const up = this._up; up.seen += slept;
      if (t - up.seen > this._patience(up)) return this._closed('lost');
      up.link.send(JSON.stringify({ t: 'ping', c: t }));
      return;
    }
    const pings = {}; for (const p of this.players) pings[p.id] = p.ping;
    const ping = JSON.stringify({ t: 'ping', c: t, p: pings });
    for (const c of [...this._conns]) {
      c.seen += slept; c.strikes = Math.max(0, c.strikes - 5);
      if (t - c.seen > this._patience(c)) { this._drop(c); continue; }
      if (c.id) c.link.send(ping);
    }
    this._emit('ping', this.players);
  }

  // ---- host side
  _incoming(link) {
    let waiting = 0; for (const c of this._conns) if (!c.id) waiting++;
    if (waiting >= 12) return link.close();
    const c = { link, id: null, tag: 0, seen: this._clock(), strikes: 0, msgs: new Bucket(120, 240), states: new Bucket(40, 60) };
    this._conns.add(c);
    link.onData = (d) => this._hostData(c, d);
    link.onClose = () => this._drop(c);
  }

  _drop(c, delay = 0) {
    if (!this._conns.delete(c)) return;
    c.link.onData = c.link.onClose = () => {};
    if (delay) setTimeout(() => c.link.close(), delay); else c.link.close();
    if (!c.id) return;
    const gone = this.players.find((p) => p.id === c.id);
    this.players = this.players.filter((p) => p.id !== c.id);
    this._sendPlayers();
    this._emit('left', c.id, gone);
  }

  _reject(c, code) {
    c.link.send(JSON.stringify({ t: 'rej', code }));
    this._drop(c, 400);                                     // time for the reason to arrive
  }

  _strike(c, n = 1) { if ((c.strikes += n) > 200) { c.strikes = -Infinity; this._reject(c, 'kicked'); } }

  _hostData(c, d) {
    const t = this._clock(); c.seen = t;
    if (typeof d !== 'string') {
      const u = toBuffer(d);
      if (!c.id || !u || u.length < 2 || u.length > MAX_STATE + 1) return this._strike(c);
      // Excess is dropped, not punished: a host tab that was frozen gets everything that queued up all at once.
      if (!c.states.take(t)) return;
      const out = u.slice(); out[0] = c.tag;                // the host says who sent it, not the sender
      for (const o of this._conns) if (o.id && o !== c) this._linkState(o.link, out.buffer);
      return this._emit('state', c.id, out.buffer.slice(1));
    }
    if (d.length > MAX_MSG + 100 || !c.msgs.take(t)) return this._strike(c, d.length > MAX_MSG + 100 ? 20 : 1);
    let m; try { m = JSON.parse(d); } catch { return this._strike(c, 10); }
    if (!isObj(m)) return this._strike(c, 10);
    if (!c.id) return m.t === 'hello' ? this._hello(c, m, t) : this._strike(c, 10);
    switch (m.t) {
      case 'm': {
        if (!isObj(m.m)) return this._strike(c, 10);
        const wire = () => JSON.stringify({ t: 'm', f: c.id, m: m.m });
        if (m.to === undefined) {
          const w = wire(); for (const o of this._conns) if (o.id && o !== c) o.link.send(w);
        } else if (m.to !== HOST_ID) {
          for (const o of this._conns) if (o.id && o.id === m.to && o !== c) o.link.send(wire());
          return;
        }
        return this._emit('msg', c.id, m.m);
      }
      case 'prof': return this._profile(c.id, m);
      case 'ping': return c.link.send(JSON.stringify({ t: 'pong', c: m.c, h: this._clock() }));
      case 'pong': return this._rtt(this.players.find((p) => p.id === c.id), t - m.c);
      case 'vis': c.hidden = m.z === true; return;
      case 'bye': return this._drop(c);
      default: return this._strike(c, 10);
    }
  }

  _hello(c, m, t) {
    if (m.v !== this._version) return this._reject(c, 'version');
    if (this.hostLocked) return this._reject(c, 'in-progress');
    if (this.players.length >= MAX_HUMANS) return this._reject(c, 'full');
    while (this.players.some((p) => p.id === 'p' + this._nextTag)) this._nextTag = this._nextTag % 250 + 1;
    c.tag = this._nextTag; c.id = 'p' + c.tag; this._nextTag = c.tag % 250 + 1;
    c.link.useLossy = m.u === true && c.link.hasLossy;
    c.hidden = m.z === true;
    const paint = pickPaint(cleanPaint(m.paint), new Set(this.players.map((p) => p.paint)));
    this.players = [...this.players, { id: c.id, name: cleanName(m.name), paint, ready: m.ready === true, ping: 0 }];
    c.link.send(JSON.stringify({ t: 'welcome', v: this._version, id: c.id, c: m.c, h: t, u: c.link.hasLossy, z: hidden(), l: this.players }));
    this._sendPlayers(c);
  }

  _profile(id, m) {
    const p = this.players.find((q) => q.id === id); if (!p) return;
    const taken = new Set(this.players.filter((q) => q !== p).map((q) => q.paint));
    const next = { ...p };
    if (typeof m.name === 'string') next.name = cleanName(m.name);
    if (m.paint !== undefined) next.paint = pickPaint(cleanPaint(m.paint), taken, p.paint);
    if (typeof m.ready === 'boolean') next.ready = m.ready;
    this.players = this.players.map((q) => (q === p ? next : q));
    this._sendPlayers();
  }

  _sendPlayers(except) {
    const w = JSON.stringify({ t: 'players', l: this.players });
    for (const o of this._conns) if (o.id && o !== except) o.link.send(w);
    this._emit('players', this.players);
  }

  _rtt(p, rtt) {
    if (!p || !(rtt >= 0 && rtt < 3)) return;           // a reply that sat in a frozen tab is not a ping
    const ms = rtt * 1000; p.ping = Math.max(1, Math.round(p.ping ? p.ping * 0.7 + ms * 0.3 : ms));
  }

  // ---- client side
  _handshake(d, link, code, res, rej) {
    let m; try { m = JSON.parse(d); } catch { return; }
    if (m?.t === 'rej') { link.onClose = () => {}; return rej(netError(MESSAGES[m.code] ? m.code : 'connect-failed')); }
    if (m?.t !== 'welcome') return;
    if (m.v !== this._version) return rej(netError('version'));
    if (!/^p\d{1,3}$/.test(m.id)) return rej(netError('connect-failed'));
    this.myId = m.id; this.hostId = HOST_ID; this.code = code;
    link.useLossy = m.u === true && link.hasLossy;
    this._sample(m.c, m.h);
    this._up.hidden = m.z === true;
    this._start();
    if (hidden()) this._sendVis();
    let n = 0;                                              // quick burst so the clocks agree within a second
    const burst = () => { this._up?.link.send(JSON.stringify({ t: 'ping', c: this._clock() })); if (++n < 8) this._burst = setTimeout(burst, 90); };
    burst();
    this._setPlayers(m.l);
    res();
  }

  _setPlayers(list) {
    if (!Array.isArray(list)) return;
    const old = this.players;
    this.players = list.slice(0, MAX_HUMANS).filter((p) => isObj(p) && /^p\d{1,3}$/.test(p.id)).map((p) => ({
      id: p.id, name: cleanName(p.name), paint: cleanPaint(p.paint), ready: p.ready === true, ping: Number.isFinite(p.ping) ? p.ping : 0 }));
    this._emit('players', this.players);
    for (const p of old) if (!this.players.some((q) => q.id === p.id)) this._emit('left', p.id, p);
  }

  _clientData(d) {
    const t = this._clock(), up = this._up; up.seen = t;
    if (typeof d !== 'string') {
      const u = toBuffer(d);
      if (!u || u.length < 2 || u.length > MAX_STATE + 1) return;
      const from = 'p' + u[0];
      if (from !== this.myId) this._emit('state', from, u.slice(1).buffer);
      return;
    }
    let m; try { m = JSON.parse(d); } catch { return; }
    if (!isObj(m)) return;
    switch (m.t) {
      case 'm': if (isObj(m.m) && typeof m.f === 'string') this._emit('msg', m.f, m.m); return;
      case 'players': return this._setPlayers(m.l);
      case 'ping':
        up.link.send(JSON.stringify({ t: 'pong', c: m.c }));
        if (isObj(m.p)) { for (const p of this.players) if (Number.isFinite(m.p[p.id])) p.ping = m.p[p.id]; this._emit('ping', this.players); }
        return;
      case 'pong': return this._sample(m.c, m.h);
      case 'vis': up.hidden = m.z === true; return;
      case 'bye': return this._closed('host-left');
      case 'rej': return this._closed(MESSAGES[m.code] ? m.code : 'kicked');
    }
  }

  // ---- clock: offset of the least delayed of the recent pings (NTP style)
  _sample(sent, hostClock) {
    const t = this._clock(), rtt = t - sent;
    if (!(rtt >= 0 && rtt < 10) || !Number.isFinite(hostClock)) return;
    const s = { rtt, off: hostClock + rtt / 2 - t }, S = this._samples;
    const best = () => S.reduce((a, b) => (b.rtt < a.rtt ? b : a));
    // Each sample is right to within rtt/2. If two cannot both be right, a clock was paused (sleep): start over.
    if (S.length && Math.abs(best().off - s.off) > (best().rtt + rtt) / 2 + 0.05) S.length = 0;
    S.push(s); if (S.length > 16) S.shift();
    const d = best().off - this._offset;
    if (S.length === 1 || Math.abs(d) > 0.15) { this._offset += d; this._lastHostTime = -Infinity; } else this._offset += d * 0.5;
  }

  /** Estimated host clock in seconds; the same moment reads the same on every client. Never steps back slightly. */
  hostTime() {
    const t = this._clock() + this._offset;
    return (this._lastHostTime = this._lastHostTime - t > 0.5 ? t : Math.max(t, this._lastHostTime));
  }

  // ---- sending
  setProfile({ name, paint, ready } = {}) {
    const p = this.profile;
    if (name !== undefined) p.name = cleanName(name);
    if (paint !== undefined) p.paint = cleanPaint(paint);
    if (ready !== undefined) p.ready = !!ready;
    if (!this.connected) return;
    const m = { t: 'prof' };
    if (name !== undefined) m.name = p.name;
    if (paint !== undefined) m.paint = p.paint;
    if (ready !== undefined) m.ready = p.ready;
    if (this.isHost) this._profile(this.myId, m); else this._up.link.send(JSON.stringify(m));
  }

  /** Reliable, ordered, to everyone else. `msg` is a plain JSON object. Returns false if it was not sent. */
  send(msg) { return this._sendMsg(msg); }
  /** Reliable, to one player. */
  sendTo(id, msg) { return id !== this.myId && typeof id === 'string' && this._sendMsg(msg, id); }

  _sendMsg(m, to) {
    if (!this.connected) return false;
    const w = JSON.stringify(this.isHost ? { t: 'm', f: this.myId, m } : { t: 'm', to, m });
    if (!isObj(m) || w.length > MAX_MSG) { console.warn('net: message not sent (not an object, or too big)'); return false; }
    if (!this.isHost) { this._up.link.send(w); return true; }
    let ok = to === undefined;
    for (const c of this._conns) if (c.id && (to === undefined || c.id === to)) { c.link.send(w); ok = true; }
    return ok;
  }

  /** Lossy, unordered, to everyone else. ArrayBuffer or typed array up to 2 KB. Skipped when the link is congested. */
  sendState(data) {
    const u = toBuffer(data);
    if (!this.connected || !u || !u.length || u.length > MAX_STATE) return false;
    const out = new Uint8Array(u.length + 1); out.set(u, 1);
    if (!this.isHost) return this._linkState(this._up.link, out.buffer);
    out[0] = 1;
    for (const c of this._conns) if (c.id) this._linkState(c.link, out.buffer);
    return true;
  }

  _linkState(link, buf) {
    if (link.buffered() > MAX_BUFFERED) return false;
    link.sendState(buf); return true;
  }
}

// ---------------------------------------------------------------- WebRTC through PeerJS
// PeerJS 1.5.5 maps `reliable:false` to { ordered:false } only, which still retransmits. So there is one PeerJS
// connection (raw, ordered) and we add a second, truly lossy channel to its RTCPeerConnection. It is `negotiated`
// (both ends create id 21), which needs no extra signalling and no second ICE run.
// STUN finds a direct route; RELAY carries the game when strict routers leave none (PeerJS's own TURN hosts are gone).
function iceServers() {
  const extra = globalThis.DEKUJUU_ICE;                     // one RTCIceServer or an array of them (your own TURN)
  return [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: 'stun:stun.cloudflare.com:3478' },
    RELAY, ...(extra ? [].concat(extra) : [])];
}

class PeerLink {
  constructor(conn) {
    this.conn = conn; this.useLossy = false; this.onData = this.onClose = () => {};
    const got = (d) => this.onData(d);
    conn.on('data', got); conn.on('close', () => this.onClose()); conn.on('error', () => {});
    try {
      const dc = this.dc = conn.peerConnection.createDataChannel('state', { negotiated: true, id: 21, ordered: false, maxRetransmits: 0 });
      dc.binaryType = 'arraybuffer'; dc.onmessage = (e) => got(e.data);
    } catch { this.dc = null; }
  }
  get hasLossy() { return !!this.dc; }
  get _lossy() { return this.useLossy && this.dc?.readyState === 'open'; }
  buffered() { return (this._lossy ? this.dc : this.conn.dataChannel)?.bufferedAmount ?? 0; }
  send(d) { if (this.conn.open) this.conn.send(d); }
  sendState(d) { if (!this._lossy) return this.send(d); try { this.dc.send(d); } catch { /* closing */ } }
  close() { this.conn.close(); }
}

export class PeerTransport {
  constructor() { this.onLink = () => {}; this.retry = 0; }
  open(id) {
    return new Promise((res, rej) => {
      if (!globalThis.Peer || !globalThis.RTCPeerConnection) return rej(netError('unsupported'));
      const peer = this.peer = new globalThis.Peer(id, { debug: 0, config: { iceServers: iceServers() } });
      peer.on('open', () => { this.opened = true; this.retry = 0; res(); });
      peer.on('error', (e) => {
        if (e.type === 'peer-unavailable') this._fail?.(netError('not-found', e));
        else if (e.type === 'webrtc') this._fail?.(netError('connect-failed', e));
        rej(netError({ 'unavailable-id': 'taken', 'browser-incompatible': 'unsupported' }[e.type] || 'broker', e));
      });
      // Losing the broker does not touch open data channels. Come back so new players can still find the room.
      peer.on('disconnected', () => {
        if (this.dead || !this.opened || peer.destroyed) return;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => { if (!this.dead && !peer.destroyed && peer.disconnected) peer.reconnect(); }, Math.min(15000, 1000 * 2 ** this.retry++));
      });
      peer.on('connection', (conn) => {
        if (conn.serialization !== 'raw') return conn.close();
        conn.on('open', () => this.onLink(new PeerLink(conn)));
      });
    });
  }
  connect(id) {
    return new Promise((res, rej) => {
      this._fail = rej;
      const conn = this.peer.connect(id, { serialization: 'raw', reliable: true });
      if (!conn) return rej(netError('broker'));
      conn.on('open', () => res(new PeerLink(conn)));
      conn.on('error', (e) => rej(netError('connect-failed', e)));
      conn.on('close', () => rej(netError('connect-failed')));
    });
  }
  destroy() { this.dead = true; clearTimeout(this.timer); this.peer?.destroy(); }
}

// ---------------------------------------------------------------- shared bus (BroadcastChannel, or a fake in tests)
/** bus = { post(msg, lossy), onmessage(msg), close() }: every message reaches every other member. */
export const broadcastBus = (name = 'dekujuu-drift') => {
  const ch = new BroadcastChannel(name);
  const bus = { post: (m) => ch.postMessage(m), onmessage: () => {}, close: () => ch.close() };
  ch.onmessage = (e) => bus.onmessage(e.data);
  return bus;
};

export class BusTransport {
  constructor(bus, wait = 250) {
    this.bus = bus; this.wait = wait; this.links = new Map(); this.onLink = () => {};
    bus.onmessage = (m) => this._got(m);
  }
  async open(id, unique = false) {
    this.id = id;
    if (unique) return;
    this.bus.post({ k: 'who', id });
    await new Promise((r) => { setTimeout(r, this.wait); });
    if (this.taken) throw netError('taken');
    this.ready = true;
  }
  connect(id) {
    return new Promise((res, rej) => {
      const key = `${this.id}/${id}`;
      const link = this._link(key, id);
      const timer = setTimeout(() => { this.links.delete(key); rej(netError('not-found')); }, this.wait * 6);
      link.ack = () => { clearTimeout(timer); res(link); };
      this.bus.post({ k: 'syn', to: id, from: this.id, key });
    });
  }
  _link(key, to) {
    const post = (m, lossy) => { if (this.links.get(key) === link && !this.dead) this.bus.post({ ...m, to, key }, lossy); };
    const link = {
      hasLossy: true, useLossy: true, onData() {}, onClose() {}, buffered: () => 0,
      send: (d) => post({ k: 'dat', d }), sendState: (d) => post({ k: 'dat', d }, true),
      close: () => { post({ k: 'fin' }); this.links.delete(key); },
    };
    this.links.set(key, link); return link;
  }
  _got(m) {
    if (this.dead || !m) return;
    if (m.k === 'who') { if (m.id === this.id && this.ready) this.bus.post({ k: 'here', id: m.id }); return; }
    if (m.k === 'here') { if (m.id === this.id && !this.ready) this.taken = true; return; }
    if (m.to !== this.id) return;
    if (m.k === 'syn') { if (this.ready) { const l = this._link(m.key, m.from); this.bus.post({ k: 'ack', to: m.from, key: m.key }); this.onLink(l); } return; }
    const link = this.links.get(m.key); if (!link) return;
    if (m.k === 'ack') link.ack?.();
    else if (m.k === 'dat') link.onData(m.d);
    else if (m.k === 'fin') { this.links.delete(m.key); link.onClose(); }
  }
  destroy() {
    if (this.dead) return;
    for (const l of [...this.links.values()]) l.close();
    this.dead = true; this.bus.close();
  }
}
