// The circuit: neon city -> tunnel -> jungle -> cliff road -> tunnel -> city.
// Dependency-free maths shared by physics, AI, items and scenery.
//
// Conventions (whole game): Y up, metres. yaw: forward = (sin yaw, 0, cos yaw).
// right = forward x up = (-cos yaw, 0, sin yaw). Steering right DECREASES yaw.
// s = distance along the centre line [0, length). lateral: + = right of travel.
const K = 0.85;
// x, z, y, halfWidth, zone starting here
const PTS = [
  [0, 60, 0, 9, 'city'], [0, -30, 0, 9], [0, -120, 0, 9], [8, -205, 0, 9], [62, -252, 0, 9],
  [140, -250, 0, 8.5], [198, -212, 0, 8.5], [258, -192, 0, 8.5], [322, -222, 1, 8.5],
  [392, -256, 4, 8, 'tunnel1'], [470, -270, 9, 8], [545, -262, 14, 8.5, 'jungle'],
  [610, -218, 17, 9], [668, -190, 19, 9], [728, -222, 21, 9], [796, -206, 23, 9.5], [822, -140, 24, 9.5],
  [774, -84, 23, 9.5], [712, -40, 24, 9], [700, 30, 26, 9, 'cliff'], [724, 100, 27, 9.5], [702, 176, 27, 9.5],
  [630, 222, 26, 9.5], [550, 214, 25, 9], [478, 228, 24, 9.5], [410, 262, 20, 9, 'tunnel2'], [330, 262, 12, 8],
  [250, 236, 4, 8.5, 'city'], [170, 214, 0, 8.5], [84, 212, 0, 9], [18, 164, 0, 9],
];
const STEP = 2;

function catmull(a, b, c, d, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
}
const mod = (a, n) => ((a % n) + n) % n;

export function createTrack() {
  const n = PTS.length;
  // 1. oversample the spline, 2. resample at even arc length
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p = [PTS[mod(i - 1, n)], PTS[i], PTS[(i + 1) % n], PTS[(i + 2) % n]];
    for (let j = 0; j < 60; j++) {
      const t = j / 60, f = (k) => catmull(p[0][k], p[1][k], p[2][k], p[3][k], t);
      raw.push({ x: f(0) * K, z: f(1) * K, y: f(2), hw: f(3), i });
    }
  }
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1], b = raw[i % raw.length];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const length = cum[raw.length];
  const count = Math.round(length / STEP), step = length / count;
  const pts = [];
  const zoneOfPt = []; let z = 'city';
  for (const p of PTS) { if (p[4]) z = p[4]; zoneOfPt.push(z); }
  let j = 0;
  for (let i = 0; i < count; i++) {
    const s = i * step;
    while (cum[j + 1] < s) j++;
    const t = (s - cum[j]) / (cum[j + 1] - cum[j]), a = raw[j], b = raw[(j + 1) % raw.length];
    const L = (k) => a[k] + (b[k] - a[k]) * t;
    pts.push({ s, x: L('x'), y: L('y'), z: L('z'), hw: L('hw'), zone: zoneOfPt[a.i] });
  }
  for (let i = 0; i < count; i++) {
    const a = pts[mod(i - 1, count)], b = pts[(i + 1) % count], p = pts[i];
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    p.tx = (b.x - a.x) / l; p.tz = (b.z - a.z) / l;      // unit tangent, horizontal
    p.slope = (b.y - a.y) / l;                            // dy/ds
    p.yaw = Math.atan2(p.tx, p.tz);
  }
  for (let i = 0; i < count; i++) {                       // signed curvature, + = right turn
    let d = pts[mod(i - 3, count)].yaw - pts[(i + 3) % count].yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    pts[i].curv = d / (6 * step);
  }

  // Zone ranges as [startS, endS) ; the city range wraps through 0.
  const zones = {};
  for (let i = 0; i < count; i++) {
    const p = pts[i], q = pts[mod(i - 1, count)];
    if (p.zone !== q.zone) {
      zones[p.zone === 'city' ? 'city' : p.zone] = { start: p.s };
    }
  }
  const order = ['tunnel1', 'jungle', 'cliff', 'tunnel2', 'city'];
  order.forEach((k, i) => { zones[k].end = zones[order[(i + 1) % order.length]].start; });
  const zs = (k, f) => { // s at fraction f through a zone
    const a = zones[k].start, len = mod(zones[k].end - a, length); return mod(a + len * f, length);
  };

  // Jump ramps: height eases up to `h` over `len` metres then drops away. Full road width.
  const ramps = [
    { s: zs('jungle', 0.10), len: 11, h: 1.9 },
    { s: zs('cliff', 0.52), len: 12, h: 2.2 },
    { s: zs('city', 0.80), len: 11, h: 1.7 },
  ];
  const boostPads = [ // 4 m wide, 6 m long, centred on s/lateral
    { s: zs('city', 0.52), lateral: 0 }, { s: zs('city', 0.95), lateral: -4 }, { s: zs('tunnel1', 0.35), lateral: 3 },
    { s: zs('jungle', 0.46), lateral: -4 }, { s: zs('cliff', 0.30), lateral: -5 },
    { s: zs('cliff', 0.72), lateral: 4 }, { s: zs('tunnel2', 0.4), lateral: -3 },
  ];
  const itemBoxes = [];
  for (const [zk, f] of [['city', 0.66], ['city', 0.14], ['jungle', 0.24], ['jungle', 0.72], ['cliff', 0.12], ['cliff', 0.62], ['tunnel2', 0.7]]) {
    for (const l of [-6, -2, 2, 6]) itemBoxes.push({ i: itemBoxes.length, s: zs(zk, f), lateral: l });
  }

  /** Interpolated centre-line frame at s. */
  function sample(s, out = {}) {
    s = mod(s, length);
    const f = s / step, i = Math.floor(f) % count, t = f - Math.floor(f), a = pts[i], b = pts[(i + 1) % count];
    out.s = s; out.x = a.x + (b.x - a.x) * t; out.y = a.y + (b.y - a.y) * t; out.z = a.z + (b.z - a.z) * t;
    let tx = a.tx + (b.tx - a.tx) * t, tz = a.tz + (b.tz - a.tz) * t; const l = Math.hypot(tx, tz) || 1;
    out.tx = tx / l; out.tz = tz / l; out.yaw = Math.atan2(out.tx, out.tz);
    out.rx = -out.tz; out.rz = out.tx;                   // right vector (horizontal)
    out.hw = a.hw + (b.hw - a.hw) * t; out.slope = a.slope + (b.slope - a.slope) * t;
    out.curv = a.curv + (b.curv - a.curv) * t; out.zone = a.zone;
    return out;
  }

  /** World position for (s, lateral), on the road surface (includes ramps). */
  function place(s, lateral = 0, out = {}) {
    const p = sample(s);
    out.x = p.x + p.rx * lateral; out.z = p.z + p.rz * lateral; out.y = p.y + rampHeight(p.s); out.yaw = p.yaw;
    return out;
  }

  /** Extra height from jump ramps at s. */
  function rampHeight(s) {
    for (const r of ramps) { const d = mod(s - r.s, length); if (d < r.len) { const t = d / r.len; return r.h * t * t * (1.6 - 0.6 * t); } }
    return 0;
  }

  // coarse grid for hint-less projection
  function nearest(x, z, hint) {
    let best = -1, bd = Infinity;
    if (hint != null && hint >= 0) {
      const c = Math.round(mod(hint, length) / step);
      for (let k = -14; k <= 14; k++) { const i = mod(c + k, count), p = pts[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = i; } }
      if (bd < 45 * 45) return best;
      best = -1; bd = Infinity;
    }
    for (let i = 0; i < count; i += 4) { const p = pts[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = i; } }
    const c = best;
    for (let k = -4; k <= 4; k++) { const i = mod(c + k, count), p = pts[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = i; } }
    return best;
  }

  /** Project a world position. Pass the last s as `hint` (cheap + never jumps to another part of the lap). */
  function project(x, z, hint, out = {}) {
    const p = pts[nearest(x, z, hint)];
    const along = (x - p.x) * p.tx + (z - p.z) * p.tz;
    sample(p.s + along, out);
    out.lateral = (x - out.x) * out.rx + (z - out.z) * out.rz;
    return out;
  }

  /**
   * What is beside the road at s?  side: -1 left, +1 right.
   *  wall  - solid at `at` metres from the centre
   *  soft  - slow grass/dirt from hw to `at`, then solid foliage/rock
   *  cliff - nothing: past `at` you fall into the valley (y = VALLEY_Y)
   */
  function edge(s, side) {
    const p = sample(s);
    if (p.zone === 'city') return { type: 'wall', at: p.hw + 1.2 };
    if (p.zone === 'jungle') return { type: 'soft', at: p.hw + 7 };
    if (p.zone === 'cliff') return side < 0 ? { type: 'cliff', at: p.hw + 1.6 } : { type: 'soft', at: p.hw + 3 };
    return { type: 'wall', at: p.hw + 0.6 };
  }

  /** Starting grid slot i (0 = pole). Rows of two behind the line at s = 0. */
  function gridSlot(i) {
    return place(length - 8 - Math.floor(i / 2) * 7 - (i % 2) * 3, i % 2 ? 3.4 : -3.4);
  }

  return { length, step, count, pts, zones, ramps, boostPads, itemBoxes, sample, place, project, edge, rampHeight, gridSlot,
    zoneAt: zs, delta: (a, b) => { const d = mod(b - a, length); return d > length / 2 ? d - length : d; } };
}
