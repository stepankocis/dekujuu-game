// Continuous kart sounds. FullVoice for the player's own kart, LiteVoice for everybody else.
import { clamp, num } from './synth.js';

// idle/red: firing pitch in Hz; top: speed (m/s) at full song in 4th.
const KIND = {
  hero: { idle: 54, red: 208, top: 40, a: 'sawtooth', b: 'square', ratio: 0.5, lp: [420, 3300], buzz: 1.004, rasp: 0.35, g: 1 },
  police: { idle: 40, red: 148, top: 40, a: 'sawtooth', b: 'sawtooth', ratio: 0.5, lp: [320, 2100], buzz: 1.006, rasp: 0.3, g: 1, siren: true },
  jeep: { idle: 25, red: 84, top: 40, a: 'square', b: 'sawtooth', ratio: 1.5, lp: [300, 1500], buzz: 1.013, rasp: 1.1, g: 1.1 },
};
const UP = [0.25, 0.49, 0.75, 1.1], DOWN = [0, 0.2, 0.42, 0.66];

/** Speed + pedal -> smoothed rpm (0..1) through four gears. */
class Gearbox {
  constructor() { this.gear = 0; this.rpm = 0.05; this.load = 0; this.shift = 0; }
  step(u, throttle, boost, dt) {
    if (u > UP[this.gear] && this.gear < 3) { this.gear++; this.shift = 0.12; } else if (u < DOWN[this.gear]) { this.gear--; this.shift = 0.07; }
    this.shift = Math.max(0, this.shift - dt);
    let want = 0.06 + 0.94 * (u / UP[this.gear]);
    if (u < 0.1) want = Math.max(want, throttle * 0.6);                 // clutch slip: revs on the grid
    if (boost) want *= 1.1;
    const pedal = this.shift > 0 ? 0.1 : boost ? 1 : throttle;
    this.rpm += (want - this.rpm) * (1 - Math.exp(-dt / (this.shift > 0 ? 0.035 : 0.075)));
    this.load += (pedal - this.load) * (1 - Math.exp(-dt / 0.05));
    return this;
  }
}

class Voice {
  constructor(kit, dest) { this.kit = kit; this.srcs = []; this.nodes = []; this.box = new Gearbox(); this.out = this.add(kit.gain(0, dest)); this.last = new Map(); }
  add(n) { this.nodes.push(n); return n; }
  osc(type, dest) { const o = this.kit.ctx.createOscillator(); o.type = type; o.connect(dest); o.start(); this.srcs.push(o); return o; }
  noise(name, dest, rate) { const s = this.kit.loop(name, rate); s.connect(dest); this.srcs.push(s); return s; }
  /** Smooth parameter move, skipped when nothing audible would change. */
  to(p, v, tau = 0.03) {
    const l = this.last.get(p); if (l !== undefined && Math.abs(v - l) <= Math.abs(l) * 0.004 + 1e-5) return;
    this.last.set(p, v); p.setTargetAtTime(v, this.kit.ctx.currentTime, tau);
  }
  stop(fade = 0.08) {
    if (this.dead) return; this.dead = true;
    const t = this.kit.ctx.currentTime; this.out.gain.cancelScheduledValues(t); this.out.gain.setTargetAtTime(0, t, fade / 3);
    this.srcs[0].onended = () => { for (const n of [...this.srcs, ...this.nodes]) n.disconnect(); this.srcs = this.nodes = []; };
    for (const s of this.srcs) s.stop(t + fade * 2);
  }
}

export class FullVoice extends Voice {
  constructor(kit, dest, kind) {
    super(kit, dest); const k = this.k = KIND[kind] || KIND.hero; this.kind = kind; this.full = true;
    this.lp = this.add(kit.filter('lowpass', 500, 1.4, this.out));
    const drive = this.add(kit.shaper((x) => Math.tanh(2.4 * x) * 0.8, this.lp));
    this.pre = this.add(kit.gain(0.4, drive));
    this.o = [this.osc(k.a, this.pre), this.osc(k.a, this.pre), this.osc(k.b, this.add(kit.gain(0.6, this.pre)))];
    this.subG = this.add(kit.gain(0.3, this.out)); this.sub = this.osc('sine', this.subG);
    // combustion rasp: noise chopped at the firing rate
    this.chop = this.add(kit.gain(0, this.pre)); this.noise('pink', this.chop);
    this.chopAmt = this.add(kit.gain(0, this.chop.gain)); this.o.push(this.osc('sawtooth', this.chopAmt));
    // boost whoosh, tyre squeal, wind: straight to dest so gear dips do not touch them
    this.fx = this.add(kit.gain(1, dest));
    this.whG = this.add(kit.gain(0, this.fx)); this.whF = this.add(kit.filter('bandpass', 900, 0.9, this.whG)); this.noise('pink', this.whF);
    this.sqG = this.add(kit.gain(0, this.fx));
    this.sq = [this.add(kit.filter('bandpass', 1080, 16, this.sqG)), this.add(kit.filter('bandpass', 1590, 20, this.sqG))];
    const sn = this.noise('white', this.sq[0]); sn.connect(this.sq[1]);
    this.wdG = this.add(kit.gain(0, this.fx)); this.noise('brown', this.add(kit.filter('bandpass', 520, 0.6, this.wdG)));
    this.wob = 0;
  }
  update(p, dt) {
    const { k, box } = this, u = clamp(Math.abs(num(p.speed, 0)) / k.top, 0, 1.3), thr = clamp(num(p.throttle, 0), 0, 1), boost = !!p.boost;
    box.step(u, thr, boost, dt); this.wob += dt;
    const lump = (1 - Math.min(1, box.rpm * 2)) * 0.03 * Math.sin(this.wob * 31) + (Math.random() - 0.5) * 0.012;
    const f = (k.idle + (k.red - k.idle) * box.rpm) * (1 + lump);
    this.to(this.o[0].frequency, f, 0.015); this.to(this.o[1].frequency, f * k.buzz, 0.015); this.to(this.o[2].frequency, f * k.ratio, 0.015);
    this.to(this.o[3].frequency, f * 0.5, 0.015); this.to(this.sub.frequency, f * 0.5, 0.015);
    this.to(this.pre.gain, 0.22 + 0.38 * box.load, 0.03);
    this.to(this.chop.gain, k.rasp * 0.25 * (0.4 + box.load)); this.to(this.chopAmt.gain, k.rasp * 0.4 * (0.4 + box.load));
    this.to(this.lp.frequency, k.lp[0] + (k.lp[1] - k.lp[0]) * (box.rpm * 0.55 + box.load * 0.45) * (0.45 + 0.55 * box.rpm) * (boost ? 1.35 : 1), 0.04);
    this.to(this.out.gain, k.g * (0.1 + 0.07 * box.load + 0.05 * box.rpm), 0.04);
    this.to(this.whG.gain, boost ? 0.2 : 0, boost ? 0.06 : 0.25); this.to(this.whF.frequency, boost ? 2100 : 700, 0.25);
    const slide = p.drift ? clamp(u * 1.6, 0, 1) : 0, j = Math.sin(this.wob * 17) * 45 + Math.sin(this.wob * 7.3) * 60;
    this.to(this.sqG.gain, slide * 0.55, slide ? 0.05 : 0.09);
    if (slide) { this.to(this.sq[0].frequency, 1020 + u * 160 + j, 0.03); this.to(this.sq[1].frequency, 1540 + u * 220 - j, 0.03); }
    this.to(this.wdG.gain, u * u * 0.09, 0.1);
  }
  stop(fade = 0.08) { if (!this.dead) this.fx.gain.setTargetAtTime(0, this.kit.ctx.currentTime, fade / 3); super.stop(fade); }
}

export class LiteVoice extends Voice {
  constructor(kit, dest, kind) {
    super(kit, null); const k = this.k = KIND[kind] || KIND.hero; this.kind = kind;
    this.pn = this.add(kit.pan(0, dest)); this.out.connect(this.pn);
    this.lp = this.add(kit.filter('lowpass', 500, 1, this.out));
    this.o = [this.osc(k.a, this.add(kit.gain(0.5, this.lp))), this.osc(k.b, this.add(kit.gain(0.45, this.lp)))];
    if (kind === 'jeep') { // diesel clatter
      const c = this.add(kit.gain(0.2, this.lp)), m = this.add(kit.gain(0.6, c.gain)); this.noise('pink', c); this.o.push(this.osc('square', m));
    }
    if (k.siren) {
      this.siG = this.add(kit.gain(0, this.pn)); const s = this.osc('triangle', this.add(kit.filter('lowpass', 1800, 0.7, this.siG))); s.frequency.value = 860;
      this.osc('sine', this.add(kit.gain(300, s.frequency))).frequency.value = 0.42;
    }
    this.dop = 1; this.acc = 1;
  }
  update(p, dt) {
    if ((this.acc += dt) < 0.032) return; dt = this.acc; this.acc = 0; // 30 Hz is plenty for others
    const { k, box } = this, u = clamp(Math.abs(num(p.speed, 0)) / k.top, 0, 1.3), d = Math.max(0, num(p.dist, 0));
    box.step(u, clamp(num(p.throttle, 1), 0, 1), !!p.boost, dt);
    if (this.pd !== undefined && dt < 0.2) this.dop += (clamp(1 - (d - this.pd) / dt / 340, 0.88, 1.12) - this.dop) * 0.15; // passing-by pitch bend
    this.pd = d;
    const f = (k.idle + (k.red - k.idle) * box.rpm) * this.dop, near = 1 / (1 + (d / 11) ** 2);
    this.to(this.o[0].frequency, f); this.to(this.o[1].frequency, f * k.ratio * 1.003); if (this.o[2]) this.to(this.o[2].frequency, f * 0.5);
    this.to(this.lp.frequency, (k.lp[0] + (k.lp[1] - k.lp[0]) * (0.25 + 0.5 * box.rpm) * (p.boost ? 1.4 : 1)) * (0.45 + 0.55 * near), 0.06);
    this.to(this.out.gain, k.g * near * (0.1 + 0.05 * box.load), 0.06);
    this.to(this.pn.pan, clamp(num(p.pan, 0), -1, 1) * 0.85, 0.06);
    if (this.siG) this.to(this.siG.gain, 0.035 / (1 + (d / 24) ** 2), 0.1);
  }
  stop(fade) { if (this.siG && !this.dead) this.siG.gain.setTargetAtTime(0, this.kit.ctx.currentTime, 0.05); super.stop(fade); }
}
