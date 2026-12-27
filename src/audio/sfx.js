// One-shot sound effects. Each recipe: (v, t, r) => schedule voices on v at time t; r = small random pitch factor.
import { mtof } from './synth.js';
const rnd = (a, b) => a + Math.random() * (b - a);
const N = (v, t, f) => (Array.isArray(f) ? f.map(mtof) : mtof(f));

// Shared ingredients
const thump = (v, t, g, f = 110, d = 0.22) => v.tone({ t, f, to: 0.38, tt: d * 0.6, d, g });
const clang = (v, t, r, g, d = 0.25, base = 300) => { for (const [k, a] of [[1, 1], [1.71, 0.7], [2.43, 0.6], [3.87, 0.4]]) v.tone({ t, f: base * k * r, type: 'triangle', d: d / Math.sqrt(k), g: g * a }); };
const bell = (v, t, m, g, d = 0.35) => v.tone({ t, f: mtof(m), d, g, fm: [3.01, 1.6, d * 0.35] });
const brass = (v, t, ms, d, g) => v.tone({ t, f: N(v, t, ms), type: 'sawtooth', det: 7, d, a: 0.025, hold: d - 0.18, sus: 0.8, g, lp: [900, 3400, 0.12, 0.8], vib: d > 0.6 ? [5.2, 9, 0.3] : null });
const whoosh = (v, t, d, g, f0, f1, q = 1.1) => v.noise({ t, d, a: d * 0.3, g, color: 'pink', lp: [f0, f1, d * 0.8, q, 'bandpass'] });

export const SFX = {
  countdown(v, t) { v.tone({ t, f: mtof(74), type: 'square', d: 0.34, hold: 0.12, g: 0.3, lp: [3200, 1100, 0.3] }); v.tone({ t, f: mtof(62), d: 0.3, g: 0.45 }); v.hit('tom', t, 0.5, 0.9); },
  go(v, t) {
    v.tone({ t, f: N(v, t, [74, 78, 81, 86]), type: 'sawtooth', det: 8, d: 0.95, hold: 0.35, g: 0.5, lp: [5200, 1400, 0.9] });
    v.tone({ t, f: mtof(50), type: 'square', d: 0.6, g: 0.25, lp: [900, 200] }); v.hit('crash', t, 0.4); v.hit('kick', t, 0.6);
  },
  boost(v, t, r) {
    whoosh(v, t, 0.75, 1.6, 350, 2600); v.tone({ t, f: 95 * r, to: 2.9, tt: 0.35, type: 'sawtooth', det: 12, d: 0.6, g: 0.4, lp: [500, 2800, 0.3, 2] });
    thump(v, t, 0.6, 130);
  },
  pad(v, t, r) {
    whoosh(v, t, 0.5, 1.1, 700, 3800); for (let i = 0; i < 4; i++) v.tone({ t: t + i * 0.045, f: mtof(69 + [0, 5, 10, 17][i]) * r, type: 'square', d: 0.14, g: 0.2, lp: [4000, 1500] });
    v.tone({ t, f: 160 * r, to: 3.4, tt: 0.3, type: 'sawtooth', d: 0.42, g: 0.3, lp: [900, 2600, 0.3] });
  },
  drift1(v, t, r) { bell(v, t, 81, 0.4 * 1, 0.22); v.noise({ t, d: 0.12, g: 0.15 * r, lp: [5200, 5200, 1, 2, 'bandpass'] }); },
  drift2(v, t, r) { bell(v, t, 81, 0.35, 0.2); bell(v, t + 0.07, 86, 0.42, 0.28); v.noise({ t, d: 0.2, g: 0.2 * r, lp: [4200, 6500, 0.2, 2, 'bandpass'] }); },
  drift3(v, t, r) {
    [81, 86, 90].forEach((m, i) => bell(v, t + i * 0.06, m, 0.36, 0.3)); v.tone({ t: t + 0.12, f: mtof(93), d: 0.5, g: 0.16, vib: [14, 40] });
    v.noise({ t, d: 0.4, g: 0.24 * r, lp: [3200, 7000, 0.4, 2, 'bandpass'] });
  },
  hop(v, t, r) { v.tone({ t, f: 230 * r, to: 1.9, tt: 0.09, type: 'triangle', d: 0.13, g: 0.6 }); v.noise({ t, d: 0.05, g: 0.2, lp: [1800, 900, 0.05, 1, 'bandpass'] }); },
  jump(v, t, r) { v.tone({ t, f: 190 * r, to: 3, tt: 0.34, type: 'triangle', d: 0.42, g: 0.5, vib: [9, 25] }); whoosh(v, t, 0.55, 0.9, 500, 1900); },
  land(v, t, r) { thump(v, t, 1, 135 * r, 0.24); v.noise({ t, d: 0.14, g: 0.6, color: 'pink', lp: [1400, 300, 0.12] }); v.tone({ t: t + 0.05, f: 640 * r, to: 0.75, type: 'triangle', d: 0.1, g: 0.07 }); },
  wall(v, t, r) { thump(v, t, 0.8, 170 * r, 0.16); clang(v, t, r, 0.2, 0.2, 330); v.noise({ t, d: 0.2, g: 0.6, color: 'pink', lp: [2600, 700, 0.18, 0.8, 'bandpass'] }); },
  crash(v, t, r) {
    thump(v, t, 1, 150 * r, 0.26); clang(v, t, r, 0.28, 0.38, 240); v.noise({ t, d: 0.3, g: 0.9, color: 'pink', lp: [3800, 500, 0.28] });
    for (let i = 0; i < 4; i++) v.tone({ t: t + rnd(0.05, 0.3), f: rnd(2200, 4200), d: 0.07, g: 0.07 });
  },
  spin(v, t, r) {
    for (const [f, q] of [[1050, 14], [1640, 18]]) v.noise({ t, d: 0.95, a: 0.03, hold: 0.35, g: 1.5, lp: [f * r * 1.25, f * r * 0.8, 0.9, q, 'bandpass'], am: [13, 0.55, 6] });
    v.tone({ t, f: 760 * r, to: 0.34, tt: 0.9, type: 'triangle', d: 0.95, hold: 0.4, g: 0.3, vib: [8, 320] });
  },
  fall(v, t, r) {
    v.tone({ t, f: 1750 * r, to: 0.13, tt: 1.75, d: 1.85, a: 0.05, hold: 1.35, g: 0.5, vib: [6.5, 45, 0.3] });
    v.tone({ t, f: 3500 * r, to: 0.13, tt: 1.75, d: 1.7, a: 0.05, hold: 1.0, g: 0.07, vib: [6.5, 45, 0.3] });
    v.noise({ t, d: 1.8, a: 0.6, g: 0.12, lp: [2600, 400, 1.7, 2, 'bandpass'] });
  },
  explosion(v, t, r) {
    v.noise({ t, d: 0.13, g: 0.9, lp: [7000, 1200, 0.1] });                                       // crack
    v.tone({ t, f: 118 * r, to: 0.24, tt: 0.7, d: 1.9, hold: 0.18, g: 1.15 });                       // sub drop
    v.tone({ t: t + 0.02, f: 70 * r, to: 0.4, tt: 0.5, type: 'sawtooth', d: 0.8, g: 0.6, lp: [420, 80, 0.7] });
    v.noise({ t, d: 2.6, hold: 0.12, g: 1.5, color: 'brown', lp: [2400, 90, 1.9] });                // body
    v.noise({ t: t + 0.03, d: 1.3, hold: 0.1, g: 0.8, color: 'pink', lp: [3000, 260, 1.0] });       // fire
    v.noise({ t: t + 0.34, d: 1.4, a: 0.03, g: 1.0, color: 'brown', lp: [900, 110, 1.1] });         // second boom
    v.tone({ t: t + 0.34, f: 74 * r, to: 0.4, tt: 0.5, d: 0.9, g: 0.55 });
    v.noise({ t: t + 0.4, d: 3.8, a: 0.5, g: 0.9, color: 'brown', lp: [420, 70, 3.4] });            // rolling tail
    for (let i = 0; i < 9; i++) v.noise({ t: t + 0.45 + i * 0.13 + rnd(0, 0.12), d: rnd(0.04, 0.1), g: rnd(0.1, 0.28) * (1 - i / 11), lp: [rnd(900, 2800), 500, 0.1, 1.5, 'bandpass'] }); // debris
  },
  respawn(v, t) { [62, 69, 74, 78, 81, 86].forEach((m, i) => v.tone({ t: t + i * 0.055, f: mtof(m), type: 'triangle', d: 0.34, g: 0.3 })); v.noise({ t, d: 0.7, a: 0.4, g: 0.16, lp: [2500, 8000, 0.6, 1.5, 'bandpass'] }); },
  itemBox(v, t, r) {
    v.noise({ t, d: 0.16, g: 0.4, lp: [6500, 3200, 0.12, 1.2, 'bandpass'] }); thump(v, t, 0.35, 260 * r, 0.1);
    for (let i = 0; i < 6; i++) v.tone({ t: t + i * 0.028 + rnd(0, 0.015), f: rnd(1900, 4600) * r, d: rnd(0.1, 0.24), g: 0.16, fm: [2.76, 0.8, 0.05] });
  },
  roll(v, t) { v.tone({ t, f: mtof(79 + [0, 2, 5, 7, 9][(Math.random() * 5) | 0]), type: 'square', d: 0.05, g: 0.26, lp: [3600, 1600] }); v.noise({ t, d: 0.015, g: 0.2, lp: [4000, 4000, 1, 2, 'bandpass'] }); },
  itemGet(v, t) { bell(v, t, 78, 0.38, 0.16); bell(v, t + 0.09, 83, 0.4, 0.2); bell(v, t + 0.18, 90, 0.42, 0.5); v.tone({ t: t + 0.18, f: N(v, t, [74, 78]), type: 'triangle', d: 0.4, g: 0.25 }); },
  nitro(v, t, r) {
    thump(v, t, 0.9, 160 * r, 0.3); v.noise({ t, d: 0.1, g: 0.6, lp: [5000, 1000, 0.09] });
    v.noise({ t: t + 0.03, d: 1.25, a: 0.08, hold: 0.45, g: 0.75, color: 'pink', lp: [900, 4200, 0.5, 0.8, 'bandpass'], am: [38, 0.35, 24] });
    v.tone({ t: t + 0.03, f: 80 * r, to: 4, tt: 0.7, type: 'sawtooth', det: 15, d: 1.05, hold: 0.4, g: 0.38, lp: [500, 3000, 0.6, 3] });
  },
  wrench(v, t, r) { whoosh(v, t, 0.4, 0.9, 1800, 700, 2); clang(v, t, r, 0.24, 0.4, 720); v.noise({ t, d: 0.55, a: 0.03, g: 0.6, lp: [1500, 900, 0.5, 3, 'bandpass'], am: [24, 0.9, 15] }); },
  ricochet(v, t, r) { v.tone({ t, f: 2300 * r, to: 0.42, tt: 0.4, d: 0.45, g: 0.32, fm: [1.41, 0.9, 0.18], vib: [22, 30] }); clang(v, t, r, 0.16, 0.16, 900); v.noise({ t, d: 0.03, g: 0.5, lp: [3500, 3500, 1, 1, 'bandpass'] }); },
  drone(v, t, r) {
    v.tone({ t, f: [172 * r, 181 * r, 259 * r], to: 1.7, tt: 0.6, type: 'sawtooth', d: 0.95, a: 0.06, hold: 0.55, g: 0.5, lp: [900, 2400, 0.5, 1.5], vib: [27, 30] });
    for (const d of [0.12, 0.26, 0.4]) v.tone({ t: t + d, f: 1480, type: 'square', d: 0.075, hold: 0.04, g: 0.13, lp: [3000, 3000] });
  },
  oil(v, t, r) {
    v.noise({ t, d: 0.45, a: 0.02, g: 0.9, color: 'pink', lp: [1300, 220, 0.4, 5] });
    [0, 0.09, 0.2, 0.29].forEach((d, i) => v.tone({ t: t + d, f: (190 + i * 40) * r, to: 2.1, tt: 0.07, d: 0.1, g: 0.42 }));
  },
  paint(v, t, r) { v.tone({ t, f: 280 * r, to: 2.6, tt: 0.18, type: 'triangle', d: 0.24, g: 0.55 }); whoosh(v, t, 0.45, 1, 500, 1500); v.tone({ t: t + 0.14, f: 900 * r, to: 0.5, d: 0.35, g: 0.18, vib: [11, 120] }); },
  splat(v, t, r) {
    thump(v, t, 0.8, 200 * r, 0.16); v.noise({ t, d: 0.3, g: 1, color: 'pink', lp: [4200, 380, 0.22, 4] });
    for (let i = 0; i < 5; i++) v.tone({ t: t + 0.09 + i * 0.05 + rnd(0, 0.03), f: rnd(420, 900) * r, to: 1.7, tt: 0.05, d: 0.07, g: 0.2 });
  },
  smoke(v, t, r) {                                                                                    // toss, burning fuse, then a soft pop and a long hiss as it lands
    whoosh(v, t, 0.45, 0.9, 500, 1700); v.noise({ t, d: 0.9, a: 0.05, hold: 0.7, g: 0.16, lp: [5200, 6800, 0.8, 2, 'bandpass'], am: [31, 0.5, 40] });
    thump(v, t + 0.9, 0.9, 150 * r, 0.24); v.noise({ t: t + 0.9, d: 0.2, g: 0.8, color: 'pink', lp: [2600, 500, 0.18] });
    v.noise({ t: t + 0.94, d: 2, a: 0.08, hold: 0.6, g: 0.5, color: 'pink', lp: [3400, 900, 1.8, 0.8, 'bandpass'] });
  },
  shield(v, t) { v.tone({ t, f: N(v, t, [62, 69, 74, 81]), type: 'triangle', to: 1.005, d: 0.85, a: 0.06, g: 0.55, vib: [7, 12] }); [86, 90, 93].forEach((m, i) => bell(v, t + 0.06 + i * 0.05, m, 0.14, 0.6)); whoosh(v, t, 0.5, 0.5, 1200, 5200, 2); },
  blocked(v, t, r) { clang(v, t, r, 0.36, 0.7, 392); thump(v, t, 0.6, 220 * r, 0.14); v.tone({ t, f: 1568 * r, d: 0.5, g: 0.16, vib: [12, 25] }); },
  horn(v, t, r) {
    const f = [116.5, 155.6, 196, 233.1, 311.1, 392].map((x) => x * r);                             // big, slightly silly major stack
    for (const [d, len] of [[0, 0.2], [0.27, 1.2]]) {
      v.tone({ t: t + d, f, type: 'sawtooth', det: 9, d: len, a: 0.02, hold: len - 0.13, g: 0.95, lp: [1700, 2100, len, 0.9], to: len > 1 ? 0.93 : 0, tt: len });
      v.tone({ t: t + d, f: f.slice(0, 2), type: 'square', d: len, a: 0.02, hold: len - 0.13, g: 0.4, lp: [800, 700] });
      v.noise({ t: t + d, d: len, a: 0.02, hold: len - 0.15, g: 0.18, color: 'pink', lp: [1400, 1400, 1, 0.8, 'bandpass'] });
    }
  },
  runaway(v, t, r) {                                                                                  // a snap, then a klaxon that keeps climbing
    clang(v, t, r, 0.4, 0.3, 520); thump(v, t, 1, 150 * r, 0.35); v.hit('crash', t + 0.12, 0.4);
    v.tone({ t: t + 0.1, f: [196 * r, 294 * r], to: 2.4, tt: 1.6, type: 'sawtooth', det: 14, d: 1.9, a: 0.04, hold: 1.4, g: 0.6, lp: [900, 3600, 1.5, 1.6], vib: [7, 60] });
    v.noise({ t: t + 0.1, d: 2.2, a: 0.2, hold: 1.2, g: 0.8, color: 'pink', lp: [600, 3400, 1.4, 0.8, 'bandpass'], am: [30, 0.35, 44] });
  },
  clamp(v, t, r) {
    clang(v, t, r, 0.36, 0.45, 340); clang(v, t + 0.13, r, 0.3, 0.4, 450);
    for (let i = 0; i < 4; i++) v.tone({ t: t + 0.3 + i * 0.16, f: i % 2 ? 660 : 880, type: 'square', d: 0.15, hold: 0.1, g: 0.3, lp: [2600, 2200] });
  },
  lap(v, t) { bell(v, t, 81, 0.4, 0.3); bell(v, t + 0.11, 86, 0.42, 0.7); v.tone({ t: t + 0.11, f: N(v, t, [66, 74]), type: 'triangle', d: 0.5, g: 0.3 }); },
  finalLap(v, t) {
    whoosh(v, t, 0.5, 0.7, 500, 5000);
    [[0, 75], [0.12, 78], [0.24, 82], [0.42, 80], [0.54, 82], [0.66, 87]].forEach(([d, m], i) => { const l = i === 5 ? 0.75 : 0.15; v.tone({ t: t + d, f: N(v, t, [m, m - 12]), type: 'square', det: 5, d: l, hold: l * 0.5, g: 0.34, lp: [4200, 1800, l] }); });
    v.hit('crash', t + 0.66, 0.35); v.hit('tom', t + 0.42, 0.5, 1.3); v.hit('tom', t + 0.54, 0.5, 1.1); v.hit('kick', t + 0.66, 0.7);
  },
  finish(v, t) {
    [62, 66, 69, 73, 74, 78, 81, 85].forEach((m, i) => v.tone({ t: t + i * 0.05, f: mtof(m + 12), type: 'triangle', d: 0.2, g: 0.28 }));
    brass(v, t + 0.42, [62, 69, 74, 78, 81], 1.35, 0.6); v.hit('crash', t + 0.42, 0.45); v.hit('kick', t + 0.42, 0.8);
  },
  win(v, t) {
    [[0, 0.3, [58, 65, 70, 74]], [0.33, 0.14, [58, 65, 70, 74]], [0.5, 0.42, [60, 67, 72, 76]], [0.97, 0.14, [61, 64, 69, 79]], [1.14, 1.9, [62, 69, 74, 78, 81]]].forEach(([d, l, c]) => brass(v, t + d, c, l + 0.1, 0.62));
    [81, 86, 90, 93, 90, 93, 98].forEach((m, i) => bell(v, t + 1.2 + i * 0.09, m, 0.16, 0.5));
    for (const d of [0, 0.5, 1.14]) v.hit('kick', t + d, 0.7); for (const d of [0.8, 0.88, 0.97, 1.05]) v.hit('snare', t + d, 0.35); v.hit('crash', t + 1.14, 0.5);
  },
  lose(v, t) { // rueful little shrug of a tune, with a wah
    [[0, 0.3, 65], [0.34, 0.3, 62], [0.68, 0.3, 63], [1.05, 1.15, 57]].forEach(([d, l, m]) => {
      v.tone({ t: t + d, f: N(v, t, [m, m - 12]), type: 'sawtooth', d: l, a: 0.03, hold: l * 0.6, g: 0.5, lp: [420, 1500, l * 0.45, 3], to: l > 1 ? 0.94 : 0, vib: l > 1 ? [5, 45, 0.25] : null });
    });
    v.hit('tom', t + 1.05, 0.5, 0.7); bell(v, t + 2.0, 81, 0.12, 0.4);
  },
  jeepWreck(v, t) {
    thump(v, t, 0.8, 100, 0.5);
    [[0, 0.2, [58, 65, 70, 77]], [0.22, 0.2, [60, 67, 72, 79]], [0.44, 0.12, [60, 67, 72, 76]], [0.58, 1.6, [62, 69, 74, 78, 86]]].forEach(([d, l, c]) => brass(v, t + d, c, l + 0.08, 0.7));
    v.hit('snare', t + 0.44, 0.5); v.hit('snare', t + 0.51, 0.5); v.hit('kick', t, 0.7); v.hit('kick', t + 0.58, 0.8); v.hit('crash', t + 0.58, 0.55);
    [93, 90, 93, 98].forEach((m, i) => bell(v, t + 0.75 + i * 0.1, m, 0.16, 0.45));
  },
  uiMove(v, t, r) { v.tone({ t, f: 880 * r, type: 'triangle', d: 0.055, g: 0.5 }); },
  uiClick(v, t) { v.tone({ t, f: 740, type: 'triangle', d: 0.06, g: 0.5 }); v.tone({ t: t + 0.05, f: 1109, type: 'triangle', d: 0.12, g: 0.5 }); v.noise({ t, d: 0.012, g: 0.2, lp: [3000, 3000, 1, 1, 'bandpass'] }); },
  uiBack(v, t) { v.tone({ t, f: 740, type: 'triangle', d: 0.06, g: 0.5 }); v.tone({ t: t + 0.05, f: 494, type: 'triangle', d: 0.13, g: 0.5 }); },
  join(v, t) { v.tone({ t, f: 392, to: 1.5, tt: 0.05, d: 0.1, g: 0.5 }); bell(v, t + 0.09, 74, 0.36, 0.2); bell(v, t + 0.18, 81, 0.4, 0.4); },
  warning(v, t) { for (const d of [0, 0.17]) { v.tone({ t: t + d, f: [988, 1319], type: 'square', d: 0.12, hold: 0.07, g: 0.4, lp: [2600, 2200] }); } },
  position(v, t, r) { v.tone({ t, f: 587 * r, type: 'triangle', d: 0.08, g: 0.5 }); v.tone({ t: t + 0.06, f: 880 * r, type: 'triangle', d: 0.16, g: 0.5 }); },
};

// Output trims (measured, see the mix notes in audio.js) so each effect peaks where it should.
export const LEVEL = { drift1: 3, drift2: 1.5, hop: 2.4, wall: 2, roll: 3, itemBox: 1.8, wrench: 1.7, ricochet: 2, land: 1.5, splat: 1.5, position: 1.4 };
// Minimum seconds between two plays of a name; 0.06 when not listed.
export const GAP = { roll: 0.04, wall: 0.14, crash: 0.12, land: 0.14, hop: 0.1, boost: 0.15, pad: 0.2, drift1: 0.15, drift2: 0.15, drift3: 0.15, spin: 0.25, fall: 0.3, explosion: 0.12, horn: 0.25, runaway: 0.3, clamp: 0.3, warning: 0.3, position: 0.3, uiMove: 0.03, uiClick: 0.03, finalLap: 1, finish: 1, win: 1, lose: 1, jeepWreck: 0.8, lap: 0.5, join: 0.15 };
// Distance (m) at which an effect has halved. Default 20.
export const REACH = { explosion: 70, horn: 45, runaway: 60, clamp: 40, fall: 35, jeepWreck: 1e6, crash: 24, ricochet: 24, drone: 24, hop: 10, land: 14 };
// Music dip while it plays: [amount, seconds]
export const DUCK = { explosion: [0.65, 1.6], jeepWreck: [0.6, 2], finish: [0.55, 1.8], win: [0.8, 3], lose: [0.8, 2.4], finalLap: [0.45, 1.3], horn: [0.3, 1.2], runaway: [0.4, 1.8], go: [0.2, 0.6] };
