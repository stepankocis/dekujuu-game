// Original score and its step sequencer. Notes are placed on the AudioContext clock a little ahead of time.
import { Voices, mtof, clamp } from './synth.js';

const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }, ACC = { '#': 1, b: -1, '': 0 };
const QUAL = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], m9: [0, 3, 10, 14], maj7: [0, 4, 7, 11], 9: [0, 4, 10, 14], '7sus': [0, 5, 7, 10], m7b5: [0, 3, 6, 10], add9: [0, 4, 7, 14] };

/** 'D5.3 -2 F5.1' -> notes with start step, midi, length (16ths). */
function parseBar(str) {
  const out = []; let step = 0;
  for (const tok of str.trim().split(/\s+/)) {
    if (tok[0] === '-') { step += +tok.slice(1); continue; }
    const m = /^([A-G])([#b]?)(\d)\.(\d+)$/.exec(tok);
    out.push({ step, midi: 12 + PC[m[1]] + ACC[m[2]] + 12 * m[3], len: +m[4] }); step += +m[4];
  }
  if (step !== 16) throw new Error(`bar is ${step}/16: ${str}`);
  return out;
}
/** Chord name -> root pitch class + voicing folded into one octave from G3, which gives smooth voice leading for free. */
function parseChord(name) {
  const m = /^([A-G])([#b]?)(.*)$/.exec(name), root = PC[m[1]] + ACC[m[2]];
  return { root: (root + 12) % 12, tones: QUAL[m[3]].map((i) => 55 + ((root + i - 55) % 12 + 12) % 12).sort((a, b) => a - b) };
}
function section(chords, melody, style) {
  const ch = chords.split('|').map((c) => c.trim().split('/').map(parseChord));
  const mel = melody ? melody.trim().split('|').map(parseBar) : [];
  return ch.map((c, i) => ({ ch: c, mel: mel[i] || [], first: i === 0, last: i === ch.length - 1, i, ...style }));
}

// Rhythm grids: digits are velocities. Bass: 0 root, 5 fifth, 7 seventh, o octave pop, x ghost.
const DR = {
  drive: { k: '9...9..69...9.6.', s: '....9.......9..3', h: '6353635363536354', o: '..............5.' },
  chorus: { k: '9...9...9...9..6', s: '....9.......9...', h: '6363636363636363', o: '..7...7...7...7.', c: '....7.......7...' },
  brk: { k: '9..7..8...9..6..', s: '....9..3.3..9.3.', h: '7373737373737373', o: '......5.........' },
  drop: { k: '9.......9.....7.', s: '................', h: '5...5...5...5...', t: '....7..5....7.57' },
  intro: { k: '9...9...9...9...', s: '................', h: '..6...6...6...6.' },
  fill: { k: '9...9...9.......', s: '....9...3.6.7889', h: '6353635.........', t: '........8.65....' },
  funk: { k: '9..5..7..39.....', s: '....9.......9..2', h: '7373737373737353', c: '....5.......5...', o: '......4.......4.' },
  pop: { k: '9.....7.9.......', s: '....8.......8...', h: '6.6.6.6.6.6.6.65', c: '....7.......7..3', p: '3535353535353535' },
};
const BS = {
  slap: '0.x0.0o.0.x5.7o.', slap2: '0.x0.0o.5.x7.0oo', gallop: '0.o00.o00.o00.oo', half: '0..0..5.o..7.5.x', sparse: '0.......0..0..0.', pulse: '0.0.0.0.0.0.0.0.',
  funk: '0..x.0.o..5.7.o.', funk2: '0..x.0.o0.x.5o7.', walk: '0...5...0.0.5.7.', bounce: '0..0..5.0..0..5.',
};
const ST = { off: '..7...7...7..7..', push: '7..7..7.....7...', sync: '...6..6....6..6.', hold: '8.......7.......', pop: '..6...6...6...66', ep: '7.....5...6..4..', epB: '7...4..6....5...' };

const RACE_A = `A4.3 D5.3 E5.2 F5.2 E5.2 D5.2 C5.2 | A4.6 -2 G4.2 A4.2 C5.4 | D5.3 F5.3 G5.2 F5.4 D5.2 F5.2 | E5.6 C5.2 G4.4 -4 |
  A4.3 D5.3 E5.2 F5.2 G5.2 A5.4 | C6.3 A5.3 F5.2 G5.4 A5.4 | Bb5.3 A5.3 G5.2 F5.2 G5.2 D5.4 | E5.6 D5.2 C#5.6 -2`;
const RACE_A2 = `D5.2 -1 D5.1 F5.2 A5.4 G5.2 F5.2 E5.2 | F5.3 E5.3 C5.2 D5.6 -2 | D5.2 -1 D5.1 F5.2 Bb5.4 A5.2 F5.2 D5.2 | G5.3 E5.3 C5.2 E5.6 -2 |
  A5.2 -1 A5.1 F5.2 D6.4 C6.2 A5.2 F5.2 | C6.3 A5.3 F5.2 A5.4 C6.4 | D6.3 Bb5.3 G5.2 Bb5.2 A5.2 G5.4 | A5.4 C#6.4 E6.4 -4`;
const RACE_B = `F5.6 D5.2 Bb5.6 A5.2 | G5.6 E5.2 C6.6 Bb5.2 | A5.4 C6.4 E6.3 D6.3 C6.2 | D6.8 A5.4 F5.4 |
  F5.6 D5.2 Bb5.6 C6.2 | D6.3 C6.3 G5.2 E5.4 G5.4 | A5.6 C6.2 F6.6 E6.2 | E6.4 C#6.4 A5.4 -4`;
const RACE_C = `Bb4.2 D5.2 F5.2 D5.2 G5.4 -4 | Bb4.2 C5.2 E5.2 C5.2 G5.2 E5.2 -4 | A4.2 C5.2 F5.2 C5.2 A5.4 -4 | A5.2 F5.2 D5.2 F5.2 Bb5.6 -2 |
  Bb5.2 G5.2 E5.2 G5.2 D6.4 Bb5.4 | C#6.2 A5.2 G5.2 E5.2 C#5.2 E5.2 G5.2 A5.2 | F5.4 E5.4 D5.4 A5.4 | F#5.4 A5.4 C6.4 D6.4`;
const RACE_BR = '-8 D5.2 F5.2 G5.4 | -8 F5.2 G5.2 Bb5.4 | -8 F5.2 Bb5.2 D6.4 | E6.2 C#6.2 A5.2 G5.2 E5.2 G5.2 A5.2 C#6.2';
const RACE = [
  section('Dm9|Dm9|Bbmaj7|A7sus', '', { name: 'intro', dr: 'intro', bs: 'pulse', st: 'push', arp: 1 }),
  section('Dm9|Dm9|Bbmaj7|C|Dm9|F|Gm7|A7sus/A7', RACE_A, { name: 'A', dr: 'drive', bs: 'slap', st: 'off', fill: 1 }),
  section('Dm9|Dm9|Bbmaj7|C|Dm9|F|Gm7|A7', RACE_A2, { name: 'A2', dr: 'drive', bs: 'slap2', st: 'push', arp: 1, fill: 1 }),
  section('Bbmaj7|C|Am7|Dm|Bbmaj7|C|F|A7', RACE_B, { name: 'B', dr: 'chorus', bs: 'gallop', st: 'sync', arp: 1, harm: 1, fill: 1 }),
  section('Gm7|C7|Fmaj7|Bbmaj7|Em7b5|A7|Dm|D7', RACE_C, { name: 'C', dr: 'brk', bs: 'half', st: 'off', pluck: 1, fill: 1 }),
  section('Gm7|Gm7|Bb|A7', RACE_BR, { name: 'break', dr: 'drop', bs: 'sparse', st: 'hold', arp: 1, fill: 1 }),
  section('Bbmaj7|C|Am7|Dm|Bbmaj7|C|F|A7', RACE_B, { name: 'B2', dr: 'chorus', bs: 'gallop', st: 'push', arp: 1, harm: 1, fill: 1 }),
].flat();

const MENU_A = `-4 B4.2 D5.2 E5.6 -2 | G5.3 E5.3 D5.2 B4.6 -2 | -4 C#5.2 E5.2 G5.6 F#5.2 | E5.10 -6 |
  -4 E5.2 G5.2 B5.6 A5.2 | A5.3 F#5.3 D5.2 F#5.6 -2 | G5.4 E5.4 D5.2 E5.2 B4.4 | D5.8 -8`;
const MENU_B = `E5.6 G5.2 B5.8 | A5.6 F#5.2 D5.8 | C5.4 E5.4 G5.6 E5.2 | F#5.3 E5.3 D5.2 A5.8 |
  B5.6 G5.2 E5.4 G5.4 | A5.3 B5.3 D6.2 F#5.8 | E5.4 C5.4 A4.4 C5.4 | D#5.6 F#5.2 A5.4 -4`;
const MENU = [
  section('Em9|Em9|A9|A9|Cmaj7|D|Em9|Bm7', '', { name: 'groove', dr: 'funk', bs: 'funk', st: 'ep', arp: 1 }),
  section('Em9|Em9|A9|A9|Cmaj7|D|Em9|Bm7', MENU_A, { name: 'A', dr: 'funk', bs: 'funk', st: 'ep', fill: 1 }),
  section('Cmaj7|Bm7|Am7|D7|Cmaj7|Bm7|F#m7b5|B7', MENU_B, { name: 'B', dr: 'funk', bs: 'funk2', st: 'epB', arp: 1, fill: 1 }),
].flat();

const RES = [
  section('G|Em7|C|D|G|B7|Am7/D7|G', `D5.2 G5.2 B5.3 A5.3 G5.2 D5.4 | E5.2 G5.2 B5.3 D6.3 B5.2 G5.4 | C6.3 B5.3 G5.2 E5.4 G5.4 | A5.6 F#5.2 D5.4 -4 |
    D5.2 G5.2 B5.3 A5.3 B5.2 D6.4 | D#6.3 B5.3 F#5.2 A5.4 B5.4 | E6.3 C6.3 A5.2 F#5.2 A5.2 D6.4 | B5.4 G5.8 -4`, { name: 'A', dr: 'pop', bs: 'walk', st: 'pop' }),
  section('C|D|Bm7|Em7|C|D|G|D7', `E5.3 G5.3 C6.2 B5.4 G5.4 | F#5.3 A5.3 D6.2 C6.4 A5.4 | B5.4 D6.4 F#6.3 E6.3 D6.2 | B5.8 G5.4 E5.4 |
    C6.3 B5.3 C6.2 E6.4 C6.4 | D6.3 C6.3 A5.2 F#5.4 A5.4 | G5.3 A5.3 B5.2 D6.4 B5.4 | A5.4 C6.4 D6.4 -4`, { name: 'B', dr: 'pop', bs: 'bounce', st: 'pop', arp: 1, fill: 1 }),
].flat();

// Layer levels. Race layers move between these when the zone changes; the harmony never does.
const LAYERS = ['drums', 'hats', 'bass', 'stab', 'pad', 'arp', 'lead', 'marimba', 'congas', 'strings', 'toms'];
const MIX = {
  city: { drums: 1, hats: 1, bass: 1, stab: 1, pad: 0.7, arp: 1, lead: 1, lp: 19000, dlp: 19000, g: 1 },
  tunnel: { drums: 0.95, hats: 0.35, bass: 1.1, stab: 0.6, pad: 1.1, arp: 0.9, lead: 0.7, lp: 1000, dlp: 2400, g: 1.2 },
  jungle: { drums: 0.85, hats: 0.6, bass: 1, stab: 0.7, pad: 0.5, lead: 0.3, marimba: 1, congas: 1, lp: 19000, dlp: 19000, g: 1 },
  cliff: { drums: 0.95, hats: 0.8, bass: 1, stab: 0.35, pad: 0.8, arp: 0.5, lead: 0.35, strings: 1, toms: 1, lp: 19000, dlp: 19000, g: 1 },
};
const SONGS = {
  race: { bpm: 140, bars: RACE, gain: 0.5, zoned: true, fadeIn: 0.03 },
  final: { bpm: 152, bars: RACE, gain: 0.5, zoned: true, semis: 1, from: 'B', extra: true, fadeIn: 0.25 },
  menu: { bpm: 100, bars: MENU, gain: 0.5, swing: 0.16, ep: true, soft: true, fadeIn: 0.5, mix: { drums: 0.9, hats: 0.7, bass: 1, stab: 1, pad: 0.6, arp: 0.6, lead: 0.9, lp: 19000, dlp: 12000, g: 1 } },
  results: { bpm: 122, bars: RES, gain: 0.5, swing: 0.08, fadeIn: 0.1, ep: true, mix: { drums: 0.8, hats: 0.6, bass: 1, stab: 0.9, arp: 0.6, lead: 0.3, marimba: 1, lp: 19000, dlp: 19000, g: 1 } },
};
const PAN = { stab: 0.22, arp: -0.32, marimba: 0.18, congas: -0.25, strings: -0.1, toms: 0.15, hats: 0.12 };

export class Song {
  constructor(kit, dest, name, zone) {
    const d = SONGS[name], { ctx } = kit, now = ctx.currentTime;
    Object.assign(this, { kit, name, def: d, s16: 15 / d.bpm, semis: d.semis || 0, step: 0, bar: 0, done: false, endAt: Infinity });
    if (d.from) this.bar = d.bars.findIndex((b) => b.name === d.from);
    this.time = now + 0.06;
    this.out = kit.gain(0, dest); this.out.gain.setValueAtTime(0, now); this.out.gain.linearRampToValueAtTime(d.gain, this.time + d.fadeIn);
    this.trim = kit.gain(1, this.out);
    this.lp = kit.filter('lowpass', 19000, 0.7, this.trim); this.dlp = kit.filter('lowpass', 19000, 0.5, this.trim);
    this.pump = kit.gain(1, this.lp);
    // tempo-synced echo for melodic layers
    this.echo = ctx.createDelay(1); this.echo.delayTime.value = this.s16 * 3;
    this.fb = kit.gain(0.33); this.fbLp = kit.filter('lowpass', 2600, 0.5); this.echoOut = kit.gain(0.3, this.lp);
    this.echo.connect(this.fbLp); this.fbLp.connect(this.fb); this.fb.connect(this.echo); this.fbLp.connect(this.echoOut);
    this.nodes = [this.out, this.trim, this.lp, this.dlp, this.pump, this.echo, this.fb, this.fbLp, this.echoOut];
    this.L = {};
    const mix = this._mix(zone);
    for (const k of LAYERS) {
      const g = kit.gain(mix[k] || 0), bus = /drums|hats|congas|toms/.test(k) ? this.dlp : /pad|arp/.test(k) ? this.pump : this.lp;
      this.nodes.push(g);
      if (PAN[k]) { const p = kit.pan(PAN[k], bus); g.connect(p); this.nodes.push(p); } else g.connect(bus);
      if (/lead|arp|marimba|strings/.test(k)) g.connect(this.echo);
      this.L[k] = { g, v: new Voices(kit, g), until: mix[k] ? Infinity : 0 };
    }
    this.setZone(zone, 0.01);
  }
  _mix(zone) { return this.def.zoned ? MIX[/^tunnel/.test(zone) ? 'tunnel' : zone] || MIX.city : this.def.mix; }
  setZone(zone, tau = 0.5) {
    const m = this._mix(zone), t = this.kit.ctx.currentTime;
    if (m === this.cur) return; this.cur = m;
    for (const k of LAYERS) {
      const l = this.L[k], g = m[k] || 0; l.g.gain.setTargetAtTime(g, t, tau);
      l.until = g ? Infinity : t + tau * 5; // a muted layer stops generating notes once it has faded
    }
    this.lp.frequency.setTargetAtTime(m.lp, t, tau); this.dlp.frequency.setTargetAtTime(m.dlp, t, tau); this.trim.gain.setTargetAtTime(m.g, t, tau);
  }
  fadeOut(seconds) {
    const t = this.kit.ctx.currentTime, p = this.out.gain, v = p.value;
    p.cancelScheduledValues(t); p.setValueAtTime(v, t); p.linearRampToValueAtTime(0, t + seconds); this.endAt = t + seconds;
  }
  dispose() { this.done = true; for (const n of this.nodes) n.disconnect(); }
  /** Schedule everything that starts before `until`. */
  tick(until) {
    const now = this.kit.ctx.currentTime;
    if (now >= this.endAt + 0.05) { this.dispose(); return; }
    while (this.time < Math.min(until, this.endAt)) {
      if (this.time > now - 0.03) this._step(this.time + (this.step & 1 ? (this.def.swing || 0) * this.s16 : 0)); // else we stalled: stay on the grid, skip
      this.time += this.s16;
      if (++this.step === 16) { this.step = 0; this.bar = (this.bar + 1) % this.def.bars.length; }
    }
  }
  _step(t) {
    const { def, step: s, s16, L, semis } = this, b = def.bars[this.bar], ch = b.ch[b.ch.length > 1 && s >= 8 ? 1 : 0], tones = ch.tones.map((m) => m + semis);
    const live = (k) => t < L[k].until, vel = (str) => (str && str[s] >= '0' ? +str[s] / 9 : 0) * (0.93 + Math.random() * 0.07);
    const fill = b.fill && b.last, d = DR[fill && !def.ep ? 'fill' : b.dr];
    let v;
    // drums
    const D = L.drums.v, H = L.hats.v;
    if ((v = vel(d.k))) {
      D.hit('kick', t, v * 0.85);
      this.pump.gain.setValueAtTime(0.45, t); this.pump.gain.linearRampToValueAtTime(1, t + s16 * 3);
    }
    if ((v = vel(d.s))) D.hit('snare', t, v * (def.soft ? 0.42 : 0.55));
    if ((v = vel(d.c))) D.hit('clap', t, v * 0.4);
    if ((v = vel(d.t))) D.hit('tom', t, v * 0.6, 1.5 - s * 0.045);
    if (def.ep && fill && s >= 12) D.hit('snare', t, 0.12 + 0.06 * (s - 12), 1.1);
    if (live('hats')) {
      if ((v = vel(d.h))) H.hit('hat', t, v * 0.3); if ((v = vel(d.o))) H.hit('open', t, v * 0.26); if ((v = vel(d.p))) H.hit('shaker', t, v * 0.3);
      if (def.extra && s % 4 === 2) H.hit('open', t, 0.13, 1.15);
    }
    if (b.first && s === 0) D.hit('crash', t, def.soft ? 0.14 : 0.26);
    // bass
    const c = BS[b.bs][s];
    if (c !== '.') {
      const root = 33 + ((ch.root - 33) % 12 + 12) % 12 + semis, seventh = ch.tones.some((m) => (m - ch.root + 120) % 12 === 11) ? 11 : 10;
      if (c === 'x') L.bass.v.hit('slap', t, 0.09, 0.7);
      else {
        const pop = c === 'o', m = root + { 0: 0, 5: 7, 7: seventh, o: 12 }[c], len = s16 * (def.soft ? 1.9 : pop ? 1.1 : 1.6);
        L.bass.v.tone({ t, f: mtof(m), type: 'sawtooth', d: len, a: 0.004, hold: len * 0.45, sus: 0.7, g: pop ? 0.34 : 0.42, lp: [pop ? 3600 : 1900, pop ? 700 : 300, 0.09, 3] });
        L.bass.v.tone({ t, f: mtof(m), d: len, a: 0.004, hold: len * 0.6, g: pop ? 0.16 : 0.34 });
        if (!def.soft) L.bass.v.hit('slap', t, pop ? 0.15 : 0.05, pop ? 1 : 0.6);
      }
    }
    // chords
    if ((v = vel(ST[b.st]))) {
      if (def.ep) for (const m of tones) L.stab.v.hit(def.soft ? 'ep' : 'pluck', t, v * 0.17, 2 ** ((m - 62) / 12), def.soft ? s16 * 3.5 : s16 * 2);
      else { const len = b.st === 'hold' ? 0.8 : 0.17; L.stab.v.tone({ t, f: tones.map((m) => mtof(m + 12)), type: 'sawtooth', d: len, g: v * 0.24, lp: [3800, 900, len * 0.7, 1.6] }); }
    }
    if (live('pad') && (s === 0 || (s === 8 && b.ch.length > 1))) {
      const len = s16 * (b.ch.length > 1 ? 8 : 16);
      L.pad.v.tone({ t, f: tones.map(mtof), type: 'sawtooth', det: 9, d: len + 0.18, a: 0.09, hold: len - 0.1, g: 0.2, lp: [900, 1700, len, 0.8] });
    }
    if (live('arp') && (b.arp || def.extra)) {
      const seq = [0, 2, 1, 3, 2, 1, 3, 2][s % 8] % tones.length, up = s % 16 >= 8 ? 24 : 12;
      if (def.soft ? s % 2 === 0 : true) L.arp.v.tone({ t, f: mtof(tones[seq] + up), type: 'square', d: s16 * 1.1, g: s % 4 === 0 ? 0.085 : 0.06, lp: [3400, 1200, 0.1] });
    }
    // melody, handed to whichever instruments the zone features
    for (const n of b.mel) if (n.step === s) this._lead(n, t, n.len * s16, tones, b);
    // jungle percussion and marimba ostinato
    if (live('congas') && def.zoned) {
      const g = 'h..l.hs...l.h.ls'[s]; if (g !== '.') L.congas.v.hit(g === 's' ? 'slap' : 'conga', t, g === 's' ? 0.28 : 0.5, { h: 1.32, l: 0.93, s: 1.1 }[g]);
      L.congas.v.hit('shaker', t, s % 4 === 2 ? 0.22 : 0.1);
    }
    if (live('marimba') && def.zoned && '7.6.67.6.76.67.6'[s] !== '.') L.marimba.v.hit('marimba', t, 0.17, 2 ** ((tones[[0, 2, 1, 3, 1, 2][(s * 5 + this.bar) % 6] % tones.length] - 69) / 12));
    // cliff: spiccato strings and war toms
    if (live('strings') && 'x.xxx.x.x.xxx.xx'[s] === 'x') {
      const m = 45 + ((ch.root - 45) % 12 + 12) % 12 + semis + (s % 8 === 6 ? 7 : 0);
      L.strings.v.tone({ t, f: [mtof(m), mtof(m + 12)], type: 'sawtooth', d: 0.12, a: 0.008, g: s % 4 ? 0.13 : 0.2, lp: [2400, 900, 0.1] });
    }
    if (live('toms') && '9..6..8..6..8.67'[s] !== '.') L.toms.v.hit('tom', t, s % 8 ? 0.36 : 0.55, [0.8, 0, 0, 1, 0, 0, 0.8, 0, 0, 1.2, 0, 0, 0.8, 0, 1.1, 1.25][s]);
  }
  _lead(n, t, len, tones, b) {
    const { L, def, semis } = this, m = n.midi + semis, live = (k) => t < L[k].until, slow = len > 0.4;
    // harmony line = nearest chord tone at least a minor third below
    const under = b.harm ? Math.max(...[-12, 0, 12, 24].flatMap((o) => tones.map((x) => x + o)).filter((x) => x <= m - 3)) : 0;
    if (live('lead')) {
      if (def.soft) L.lead.v.tone({ t, f: mtof(m), type: 'triangle', det: 6, d: len + 0.12, a: 0.03, hold: len - 0.05, g: 0.36, lp: [2800, 1800], vib: slow ? [5, 14, 0.25] : null });
      else {
        const d = b.pluck ? Math.min(len, 0.2) : len * 0.96;
        L.lead.v.tone({ t, f: mtof(m), type: b.pluck ? 'square' : 'sawtooth', det: 8, d, a: 0.006, hold: d * 0.7, sus: 0.85, g: 0.25, lp: [6000, 2600, 0.18, 1.2], vib: slow ? [5.6, 16, 0.18] : null });
        L.lead.v.tone({ t, f: mtof(m - 12), type: 'square', d, a: 0.006, hold: d * 0.6, g: 0.07, lp: [2200, 1500] });
        if (under) L.lead.v.tone({ t, f: mtof(under), type: 'sawtooth', d, a: 0.01, hold: d * 0.7, g: 0.1, lp: [3200, 2000] });
      }
    }
    if (live('marimba')) {
      const rate = 2 ** ((m - 69) / 12), k = Math.max(1, Math.round(n.len / 3)); // roll long notes
      for (let i = 0; i < k; i++) { L.marimba.v.hit('marimba', t + (i * len) / k, i ? 0.26 : 0.46, rate); }
      if (def.ep) L.marimba.v.hit('pluck', t, 0.2, 2 ** ((m - 62) / 12), len);
    }
    if (live('strings')) L.strings.v.tone({ t, f: [mtof(m), mtof(under || m - 12)], type: 'sawtooth', det: 11, d: len + 0.1, a: Math.min(0.05, len / 3), hold: len - 0.04, g: 0.3, lp: [2600, 4200, clamp(len, 0.1, 0.5), 0.6], vib: [5.8, 13, 0.1] });
  }
}
export const TRACKS = Object.keys(SONGS);
