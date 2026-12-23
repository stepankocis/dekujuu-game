// Low-level WebAudio building blocks: shared noise/percussion buffers and self-cleaning one-shot voices.
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
export const mtof = (m) => 440 * 2 ** ((m - 69) / 12);

/** Per-context resources. `live` counts voices still playing (leak checks). */
export class Kit {
  constructor(ctx) {
    this.ctx = ctx; this.live = 0; this.made = 0;
    this.buf = { white: this._noise(2, 'white'), pink: this._noise(3, 'pink'), brown: this._noise(3, 'brown') };
    for (const k in PERC) this.buf[k] = this._perc(...PERC[k]);
  }
  gain(g, dest) { const n = this.ctx.createGain(); n.gain.value = g; if (dest) n.connect(dest); return n; }
  filter(type, f, q, dest) {
    const n = this.ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; if (dest) n.connect(dest); return n;
  }
  pan(p, dest) {
    if (!this.ctx.createStereoPanner) return this.gain(1, dest);
    const n = this.ctx.createStereoPanner(); n.pan.value = clamp(p, -1, 1); if (dest) n.connect(dest); return n;
  }
  shaper(fn, dest) {
    const n = this.ctx.createWaveShaper(), c = new Float32Array(2049);
    for (let i = 0; i < c.length; i++) c[i] = fn(i / 1024 - 1);
    n.curve = c; if (dest) n.connect(dest); return n;
  }
  /** Endless noise source for engines and ambience. Caller stops it. */
  loop(name, rate = 1) {
    const s = this.ctx.createBufferSource(); s.buffer = this.buf[name]; s.loop = true; s.playbackRate.value = rate;
    s.start(0, Math.random() * s.buffer.duration); return s;
  }
  /** Stereo reverb impulse: diffuse, progressively darker noise. */
  impulse(seconds, decay) {
    const sr = this.ctx.sampleRate, n = (sr * seconds) | 0, b = this.ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c); let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr, k = 0.55 * Math.exp(-t * 1.6) + 0.06;
        lp += ((Math.random() * 2 - 1) - lp) * k;
        d[i] = lp * Math.exp(-t / decay) * Math.min(1, i / 200);
      }
      for (const [t, g] of c ? [[0.013, 0.7], [0.031, -0.5], [0.052, 0.35]] : [[0.017, 0.7], [0.027, -0.5], [0.061, 0.35]]) d[(t * sr) | 0] += g;
      for (let i = 0; i < 1000; i++) d[n - 1 - i] *= i / 1000;
    }
    return b;
  }
  _noise(seconds, color) {
    const sr = this.ctx.sampleRate, n = (sr * seconds) | 0, b = this.ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, br = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (color === 'white') d[i] = w;
      else if (color === 'pink') {
        b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
      } else { br = (br + 0.02 * w) / 1.02; d[i] = br * 3.4; }
    }
    const x = (sr * 0.05) | 0; // blend the end into the start so the loop does not click
    for (let i = 0; i < x; i++) { const k = i / x, j = n - x + i; d[j] = d[j] * (1 - k) + d[0] * k; }
    return b;
  }
  _perc(seconds, make) {
    const sr = this.ctx.sampleRate, n = (sr * seconds) | 0, b = this.ctx.createBuffer(1, n, sr), d = b.getChannelData(0), f = make(sr);
    let peak = 0;
    for (let i = 0; i < n; i++) { d[i] = f(i / sr); peak = Math.max(peak, Math.abs(d[i])); }
    const fade = (sr * 0.008) | 0;
    for (let i = 0; i < n; i++) d[i] *= (0.9 / peak) * Math.min(1, (n - i) / fade);
    return b;
  }
}

// One-pole high-passed white noise, `n` poles.
const hiss = (k, n) => { const z = new Array(n).fill(0); return () => { let x = Math.random() * 2 - 1; for (let i = 0; i < n; i++) { z[i] += (x - z[i]) * k; x -= z[i]; } return x; }; };
const TAU = Math.PI * 2, ex = Math.exp, sin = Math.sin;
const sweep = (sr, f0, f1, tau) => { let p = 0; return (t) => { p += (f1 + (f0 - f1) * ex(-t / tau)) / sr; return sin(TAU * p); }; };
const metal = [205.3, 304.4, 369.6, 522.7, 800, 1230.6];
// Percussion rendered once into buffers: [seconds, sampleRate => t => sample]. Tuned ones: marimba/ep/pluck at A4/D4/D4.
const PERC = {
  kick: [0.38, (sr) => { const o = sweep(sr, 210, 47, 0.024), h = hiss(0.4, 1); return (t) => Math.tanh(1.9 * o(t) * ex(-t / 0.13)) + h() * 0.35 * ex(-t / 0.004); }],
  snare: [0.3, (sr) => { const a = sweep(sr, 260, 182, 0.02), h = hiss(0.12, 2); return (t) => a(t) * 0.75 * ex(-t / 0.06) + h() * 0.8 * ex(-t / 0.075); }],
  clap: [0.28, () => { const h = hiss(0.12, 2); return (t) => { const b = t < 0.03 ? ex(-(t % 0.011) / 0.004) : ex(-(t - 0.03) / 0.06); return h() * b; }; }],
  hat: [0.07, () => { const h = hiss(0.55, 3); return (t) => h() * ex(-t / 0.017); }],
  open: [0.3, () => { const h = hiss(0.5, 3); return (t) => h() * ex(-t / 0.085); }],
  shaker: [0.1, () => { const h = hiss(0.45, 3); return (t) => h() * Math.min(1, t / 0.02) * ex(-t / 0.028); }],
  crash: [1.9, () => { const h = hiss(0.4, 2); return (t) => { let m = 0; for (const f of metal) m += sin(TAU * f * 5.1 * t) > 0 ? 0.09 : -0.09; return (h() + m) * ex(-t / 0.42); }; }],
  tom: [0.5, (sr) => { const o = sweep(sr, 190, 98, 0.05), h = hiss(0.2, 1); return (t) => Math.tanh(1.5 * o(t) * ex(-t / 0.15)) + h() * 0.2 * ex(-t / 0.01); }],
  conga: [0.32, (sr) => { const o = sweep(sr, 262, 214, 0.018), h = hiss(0.2, 1); return (t) => o(t) * ex(-t / 0.085) + sin(TAU * 402 * t) * 0.25 * ex(-t / 0.03) + h() * 0.35 * ex(-t / 0.005); }],
  slap: [0.14, () => { const h = hiss(0.25, 2); return (t) => h() * ex(-t / 0.012) + sin(TAU * 1450 * t) * 0.5 * ex(-t / 0.014) + sin(TAU * 700 * t) * 0.4 * ex(-t / 0.03); }],
  marimba: [0.7, () => (t) => sin(TAU * 440 * t) * ex(-t / 0.16) + sin(TAU * 1733 * t) * 0.28 * ex(-t / 0.035) + sin(TAU * 4200 * t) * 0.09 * ex(-t / 0.009)],
  ep: [1.9, () => { const f = 293.66; return (t) => (sin(TAU * f * t + 1.5 * ex(-t / 0.28) * sin(TAU * f * t)) + 0.22 * ex(-t / 0.06) * sin(TAU * f * 7.02 * t)) * Math.min(1, t / 0.003) * ex(-t / 0.55); }],
  pluck: [0.9, () => { const f = 293.66; return (t) => { let y = 0; for (let k = 1; k < 9; k++) y += sin(TAU * f * k * t) / k * ex(-t * (3 + k * 3.4)); return y; }; }],
};

/** A set of one-shot voices going to `dest`. Every voice stops, disconnects and un-counts itself. */
export class Voices {
  constructor(kit, dest, onIdle) { this.kit = kit; this.dest = dest; this.onIdle = onIdle; this.n = 0; }
  _env(p, o, t, g) {
    const d = Math.max(0.012, o.d), a = Math.min(o.a ?? 0.003, d * 0.5), h = Math.min(o.hold ?? 0, d - a - 0.005);
    p.setValueAtTime(0, t); p.linearRampToValueAtTime(g, t + a);
    if (h > 0) p.setValueAtTime(g * (o.sus ?? 1), t + a + h);
    p.exponentialRampToValueAtTime(Math.max(1e-5, g * 0.0015), t + d);
    return t + d + 0.01;
  }
  _track(src, nodes) {
    this.n++; this.kit.live++; this.kit.made++;
    src.onended = () => {
      src.onended = null; for (const x of nodes) x.disconnect();
      this.kit.live--; if (--this.n === 0 && this.onIdle) this.onIdle();
    };
  }
  _filter(o, t, nodes, dest) { // lp: [from, to, seconds, Q, type]
    if (!o.lp) return dest;
    const [f0, f1 = f0, tt = o.d, q = 0.7, type = 'lowpass'] = o.lp, n = this.kit.filter(type, f0, q, dest);
    if (f1 !== f0) { n.frequency.setValueAtTime(f0, t); n.frequency.exponentialRampToValueAtTime(f1, t + tt); }
    nodes.push(n); return n;
  }
  /** Oscillator voice. f: Hz or array (chord, shared filter). to: glide ratio reached after tt. det: cents (doubles the oscillators).
   *  vib: [Hz, cents, delay]. fm: [ratio, index, decay]. */
  tone(o) {
    const { ctx } = this.kit, t = Math.max(o.t, ctx.currentTime), fs = Array.isArray(o.f) ? o.f : [o.f], nodes = [];
    const amp = this.kit.gain(0, o.dest || this.dest); nodes.push(amp);
    const end = this._env(amp.gain, o, t, o.g / Math.sqrt(fs.length * (o.det ? 2 : 1)));
    const into = this._filter(o, t, nodes, amp);
    let first = null, lfo = null;
    const start = (n) => { n.start(t); n.stop(end); nodes.push(n); first ||= n; };
    if (o.vib) {
      const l = ctx.createOscillator(); lfo = this.kit.gain(o.vib[1]); l.frequency.value = o.vib[0]; l.connect(lfo); nodes.push(lfo); start(l);
      if (o.vib[2]) { lfo.gain.setValueAtTime(0, t); lfo.gain.setValueAtTime(0, t + o.vib[2]); lfo.gain.linearRampToValueAtTime(o.vib[1], t + o.vib[2] + 0.2); }
    }
    for (const f of fs) for (const det of o.det ? [-o.det, o.det] : [0]) {
      const n = ctx.createOscillator(); n.type = o.type || 'sine'; n.detune.value = det;
      n.frequency.setValueAtTime(f, t);
      if (o.to) n.frequency.exponentialRampToValueAtTime(Math.max(1, f * o.to), t + (o.tt ?? o.d));
      if (lfo) lfo.connect(n.detune);
      if (o.fm) {
        const m = ctx.createOscillator(), mg = this.kit.gain(0, n.frequency); m.frequency.value = f * o.fm[0];
        mg.gain.setValueAtTime(f * o.fm[1], t); mg.gain.exponentialRampToValueAtTime(f * o.fm[1] * 0.01 + 1e-3, t + o.fm[2]);
        m.connect(mg); nodes.push(mg); start(m);
      }
      n.connect(into); start(n);
    }
    this._track(first, nodes);
  }
  /** Filtered noise burst: lp as in tone. am: [Hz, depth 0..1] chops it. */
  noise(o) {
    const { ctx, buf } = this.kit, t = Math.max(o.t, ctx.currentTime), nodes = [], s = ctx.createBufferSource();
    s.buffer = buf[o.color || 'white']; s.loop = true; s.playbackRate.value = o.rate || 1;
    let dest = o.dest || this.dest;
    const amp = this.kit.gain(0); nodes.push(s, amp);
    const end = this._env(amp.gain, o, t, o.g);
    if (o.am) {
      const l = ctx.createOscillator(), lg = this.kit.gain(o.am[1] / 2), ch = this.kit.gain(1 - o.am[1] / 2, dest);
      l.frequency.setValueAtTime(o.am[0], t); if (o.am[2]) l.frequency.exponentialRampToValueAtTime(o.am[2], end);
      l.connect(lg); lg.connect(ch.gain); l.start(t); l.stop(end); nodes.push(l, lg, ch); dest = ch;
    }
    amp.connect(dest); s.connect(this._filter(o, t, nodes, amp));
    s.start(t, Math.random() * s.buffer.duration); s.stop(end);
    this._track(s, nodes);
  }
  /** Pre-rendered buffer. */
  hit(name, t, g, rate = 1, dur = 0) {
    const { ctx, buf } = this.kit; t = Math.max(t, ctx.currentTime);
    const s = ctx.createBufferSource(), a = this.kit.gain(g, this.dest);
    s.buffer = buf[name]; s.playbackRate.value = rate; s.connect(a); s.start(t);
    if (dur && dur < s.buffer.duration / rate) { a.gain.setValueAtTime(g, t + dur); a.gain.linearRampToValueAtTime(0, t + dur + 0.05); s.stop(t + dur + 0.06); }
    this._track(s, [s, a]);
  }
}
