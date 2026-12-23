// All game sound, synthesised with WebAudio. No files, nothing persisted.
//
// Graph:  music -> duck -> musicVol -\
//         sfx, engines, ambience -> sfxVol -> master -> limiter -> soft clip -> out
//                                      \-> reverb send (grows in tunnels) -> convolver -/
// Volumes are 0..1; at 1 music sits near -18 LUFS and effects peak between -10 and -3 dBFS.
//
// Engine calls: the listener's own kart is the one with `own: true`, or with dist 0 / missing.
// `new GameAudio({ context })` accepts any BaseAudioContext; with an OfflineAudioContext call tick() yourself.
import { Kit, Voices, clamp, num } from './audio/synth.js';
import { SFX, LEVEL, GAP, REACH, DUCK } from './audio/sfx.js';
import { Song, TRACKS } from './audio/music.js';
import { FullVoice, LiteVoice } from './audio/engine.js';

const LOOKAHEAD = 0.35, TICK_MS = 60, MAX_ENGINES = 6, MAX_SFX = 26, ENGINE_TIMEOUT = 0.3;
const FIXED_PITCH = /^(countdown|go|lap|finalLap|finish|win|lose|jeepWreck|join|respawn|itemGet|ui)/;
const REVERB = { city: 0.07, tunnel: 0.55, jungle: 0.06, cliff: 0.12 };
const AMBIENCE = { // [hum, wind, insects, tunnel rumble]
  city: [0.16, 0, 0, 0], tunnel: [0.05, 0, 0, 0.3], jungle: [0.03, 0.04, 0.035, 0], cliff: [0, 0.22, 0, 0],
};
const base = (z) => (/^tunnel/.test(z || '') ? 'tunnel' : z);

export class GameAudio {
  constructor({ context } = {}) {
    this.ctx = null; this.kit = null;
    this._vol = [1, 1]; this._track = null; this._zone = null; this._songs = []; this._eng = new Map(); this._last = {}; this._sfx = new Set();
    this._offline = false; this._wokeAt = -1e9;
    if (context) {
      this._offline = typeof OfflineAudioContext !== 'undefined' && context instanceof OfflineAudioContext;
      this._try(() => this._build(context));
    }
  }

  /** Call from any user gesture; safe to call repeatedly. */
  unlock() {
    this._try(() => {
      this._wokeAt = performance.now();
      if (!this.ctx) {
        const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return;
        this._build(new AC({ latencyHint: 'interactive' }));
      }
      this._wake();
    });
  }
  setVolume(music, sfx) {
    this._vol = [clamp(num(music, this._vol[0]), 0, 1), clamp(num(sfx, this._vol[1]), 0, 1)];
    this._try(() => {
      if (!this.ctx) return;
      this.musicVol.gain.setTargetAtTime(this._vol[0], this.ctx.currentTime, 0.03); this.sfxVol.gain.setTargetAtTime(this._vol[1], this.ctx.currentTime, 0.03);
    });
  }

  /** Per frame, per kart. {speed m/s, throttle 0..1, boost, drift, dist m, pan -1..1, kind, own?} */
  engine(id, p) {
    if (!this.ctx || !p) return;
    this._try(() => {
      const now = this.ctx.currentTime; let e = this._eng.get(id);
      if (!e) this._eng.set(id, e = { at: now - 1 / 60, voice: null, p, dist: 0 });
      const dt = clamp(now - e.at, 0, 0.1); e.p = p; e.at = now;
      e.own = p.own ?? !num(p.dist, 0); e.dist = e.own ? -1 : p.dist;
      if (e.voice && (e.voice.kind !== (p.kind || 'hero') || !!e.voice.full !== e.own)) { e.voice.stop(); e.voice = null; }
      if (!e.voice || now - (this._sorted || 0) > 0.2) this._assign(now);
      if (e.voice && dt > 0) e.voice.update(p, dt);
    });
  }
  stopEngine(id) { this._try(() => { const e = this._eng.get(id); if (e) { e.voice?.stop(); this._eng.delete(id); } }); }

  play(name, { dist = 0, pan = 0, gain = 1 } = {}) {
    const recipe = SFX[name]; if (!recipe || !this._awake()) return;
    this._try(() => {
      const { ctx, kit } = this, t = ctx.currentTime, d = Math.max(0, num(dist, 0));
      const near = 1 / (1 + (d / (REACH[name] || 20)) ** 2), g = near * clamp(num(gain, 1), 0, 2);
      if (g < 0.015) return;
      const l = this._last[name];                                       // same name again too soon: only a clearly louder one may pass
      if (l && t - l.t < (GAP[name] ?? 0.06) && g < l.g * 2) return;
      if (this._sfx.size >= MAX_SFX && g < 0.5) return;
      this._last[name] = { t, g };
      const out = kit.pan(num(pan, 0) * 0.85, this.sfxBus), vol = kit.gain(g * (LEVEL[name] ?? 1)), nodes = [out, vol];
      if (d > 12) { const f = kit.filter('lowpass', Math.max(700, 16000 * Math.exp(-d / 60)), 0.5, out); vol.connect(f); nodes.push(f); } else vol.connect(out);
      const voices = new Voices(kit, vol, () => { for (const n of nodes) n.disconnect(); this._sfx.delete(vol); });
      this._sfx.add(vol);
      recipe(voices, t + 0.002, FIXED_PITCH.test(name) ? 1 : 1 + (Math.random() - 0.5) * 0.09);
      const dk = DUCK[name]; if (dk) this.duck(dk[0] * Math.min(1, g), dk[1]);
    });
  }

  /** 'menu' | 'race' | 'final' | 'results' | null. Crossfades; asking for the current track does nothing. */
  music(track) {
    if (track && !TRACKS.includes(track)) return;
    this._track = track || null;
    this._try(() => {
      if (!this.ctx) return;
      const cur = this._songs.find((s) => s.endAt === Infinity);
      if (cur?.name === track || (!cur && !track)) return;
      cur?.fadeOut(track ? 0.7 : 0.9);
      if (track) this._songs.push(new Song(this.kit, this.duckG, track, this._zone));
      this._ticks();
    });
  }
  /** city | tunnel1 | jungle | cliff | tunnel2 | null (no ambience). */
  zone(name) {
    if (name === this._zone) return;
    this._zone = name || null; this._try(() => this.ctx && this._applyZone(0.45));
  }
  /** Dip the music by amount (0..1), recovering over about `seconds`. */
  duck(amount, seconds) {
    this._try(() => {
      if (!this.ctx) return;
      const t = this.ctx.currentTime, a = clamp(num(amount, 0.5), 0, 1), s = clamp(num(seconds, 1), 0.1, 10), p = this.duckG.gain;
      if (this._duck && t < this._duck.until && a < this._duck.a) return; // a deeper dip is running
      this._duck = { a, until: t + s * 0.55 };
      p.cancelScheduledValues(t); p.setTargetAtTime(1 - a, t, 0.03); p.setTargetAtTime(1, t + s * 0.55, s * 0.18);
    });
  }
  stopAll() {
    this.music(null); this.zone(null);
    this._try(() => {
      for (const id of [...this._eng.keys()]) this.stopEngine(id);
      if (this.ctx) for (const g of this._sfx) g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    });
  }
  /** Scheduler heartbeat. Automatic on a live context. */
  tick() { this._try(() => this._ticks()); }
  stats() { return { voices: this.kit?.live ?? 0, made: this.kit?.made ?? 0, songs: this._songs.length, engines: [...this._eng.values()].filter((e) => e.voice).length, sfx: this._sfx.size, state: this.ctx?.state ?? 'locked' }; }

  // ---- internals ----
  _try(fn) { try { return fn(); } catch (e) { if (!this._warned) { this._warned = true; console.warn('[audio]', e); } } }
  _wake() { if (!this._offline && this.ctx && this.ctx.state !== 'running' && !globalThis.document?.hidden) this.ctx.resume()?.catch?.(() => {}); }
  // Effects are dropped while the clock is stopped, else they would all burst out on resume. The unlocking click itself is let through.
  _awake() { return !!this.ctx && (this._offline || this.ctx.state === 'running' || performance.now() - this._wokeAt < 400); }

  _build(ctx) {
    const kit = new Kit(ctx); this.ctx = ctx;
    const clip = kit.shaper((x) => { const a = Math.abs(x); return Math.sign(x) * (a < 0.75 ? a : 0.75 + 0.2 * Math.tanh((a - 0.75) / 0.2)); }, ctx.destination);
    const post = kit.gain(0.77, clip), lim = ctx.createDynamicsCompressor(); lim.connect(post); // 0.77 undoes the node's built-in make-up gain
    lim.threshold.value = -4; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.16;
    this.master = kit.gain(1, lim);
    this.musicVol = kit.gain(this._vol[0], this.master); this.duckG = kit.gain(1, this.musicVol);
    this.sfxVol = kit.gain(this._vol[1], this.master);
    this.sfxBus = kit.gain(1, this.sfxVol); this.engBus = kit.gain(0.8, this.sfxVol); this.ambBus = kit.gain(1, this.sfxVol);
    const rev = ctx.createConvolver(); rev.buffer = kit.impulse(2.1, 0.5); rev.connect(kit.gain(0.9, this.master));
    this.send = kit.gain(REVERB.city, rev); this.sfxVol.connect(this.send);
    // ambience: two endless noises through four filters
    const g = () => kit.gain(0, this.ambBus), brown = kit.loop('brown'), pink = kit.loop('pink', 0.9);
    this.amb = [g(), g(), g(), g()];
    brown.connect(kit.filter('lowpass', 260, 0.5, this.amb[0]));
    const wind = kit.filter('bandpass', 480, 1.6, this.amb[1]); pink.connect(wind);
    const lfo = (type, f, depth, param) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.connect(kit.gain(depth, param)); o.start(); };
    lfo('sine', 0.13, 190, wind.frequency); lfo('sine', 0.31, 70, wind.frequency);
    const chirr = kit.gain(0.5, this.amb[2]); pink.connect(kit.filter('bandpass', 4700, 9, chirr)); lfo('triangle', 19, 0.5, chirr.gain);
    brown.connect(kit.filter('bandpass', 92, 2.2, this.amb[3]));
    this.birds = new Voices(kit, this.ambBus);
    this.kit = kit; this._applyZone(0.05);
    const want = this._track; if (want) { this._track = null; this.music(want); }
    if (this._offline) return;
    setInterval(() => { if (ctx.state === 'running') this.tick(); }, TICK_MS);
    globalThis.document?.addEventListener('visibilitychange', () => this._try(() => {
      if (document.hidden) ctx.suspend()?.catch?.(() => {}); else this._wake();
    }));
  }
  _ticks() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const s of this._songs) s.tick(now + LOOKAHEAD);
    if (this._songs.some((s) => s.done)) this._songs = this._songs.filter((s) => !s.done);
    for (const [id, e] of this._eng) if (now - e.at > ENGINE_TIMEOUT) this.stopEngine(id);
    if (now > (this._nextLife || 0)) { this._nextLife = now + 0.5 + Math.random() * 1.6; this._life(now); }
  }
  _life(t) { // now and then a bird, or a drip in the tunnels
    const z = base(this._zone), v = this.birds;
    if (z === 'jungle') {
      const f = 1700 + Math.random() * 1500, n = 1 + ((Math.random() * 4) | 0), up = Math.random() < 0.5 ? 1.35 : 0.72;
      for (let i = 0; i < n; i++) v.tone({ t: t + 0.05 + i * 0.13, f, to: up, tt: 0.08, d: 0.1, a: 0.015, g: 0.022 });
    } else if (z === 'tunnel' && Math.random() < 0.4) v.tone({ t: t + 0.05, f: 900 + Math.random() * 700, to: 1.6, tt: 0.04, d: 0.07, g: 0.04 });
  }
  _applyZone(tau) {
    const t = this.ctx.currentTime, z = base(this._zone), a = AMBIENCE[z] || [0, 0, 0, 0];
    this.amb.forEach((g, i) => g.gain.setTargetAtTime(a[i], t, tau));
    this.send.gain.setTargetAtTime(REVERB[z] ?? REVERB.city, t, tau * 0.6);
    for (const s of this._songs) s.setZone(this._zone);
  }
  /** Give real voices to the nearest MAX_ENGINES karts. */
  _assign(now) {
    this._sorted = now;
    [...this._eng.entries()].sort((a, b) => a[1].dist - b[1].dist).forEach(([, e], i) => {
      const want = i < MAX_ENGINES && e.dist < 130;
      if (want && !e.voice) e.voice = new (e.own ? FullVoice : LiteVoice)(this.kit, this.engBus, e.p.kind || 'hero');
      else if (!want && e.voice) { e.voice.stop(0.2); e.voice = null; }
    });
  }
}
