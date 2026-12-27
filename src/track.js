// A closed circuit built from one of the maps in src/maps.js.
// Dependency-free maths shared by physics, AI, items and scenery.
//
// Conventions (whole game): Y up, metres. yaw: forward = (sin yaw, 0, cos yaw).
// right = forward x up = (-cos yaw, 0, sin yaw). Steering right DECREASES yaw.
// s = distance along the centre line [0, length). lateral: + = right of travel.
import { mapById } from './maps.js';

const STEP = 2;

function catmull(a, b, c, d, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
}
const mod = (a, n) => ((a % n) + n) % n;

export function createTrack(mapId) {
  const map = mapById(mapId), PTS = map.points, K = map.scale, n = PTS.length;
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
  const zoneOfPt = []; let z = PTS[0][4];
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

  // Zone ranges as [startS, endS), in driving order; the first zone of a map wraps through 0.
  const zones = {}, order = [];
  for (let i = 0; i < count; i++) {
    const p = pts[i], q = pts[mod(i - 1, count)];
    if (p.zone !== q.zone) { zones[p.zone] = { start: p.s }; order.push(p.zone); }
  }
  order.forEach((k, i) => { zones[k].end = zones[order[(i + 1) % order.length]].start; });
  const zs = (k, f) => { // s at fraction f through a zone
    const a = zones[k].start, len = mod(zones[k].end - a, length); return mod(a + len * f, length);
  };

  // Jump ramps: height eases up to `h` over `len` metres then drops away. Full road width.
  const ramps = map.ramps.map(([zone, f, len, h]) => ({ s: zs(zone, f), len, h }));
  const boostPads = map.pads.map(([zone, f, lateral]) => ({ s: zs(zone, f), lateral })); // 4 m wide, 6 m long, centred on s/lateral
  const itemBoxes = [];
  for (const [zone, f] of map.boxes) {
    for (const l of [-6, -2, 2, 6]) itemBoxes.push({ i: itemBoxes.length, s: zs(zone, f), lateral: l });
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
    const [type, out] = map.edges[p.zone][side < 0 ? 0 : 1];
    return { type, at: p.hw + out };
  }

  /** Starting grid slot i (0 = pole). Rows of two behind the line at s = 0. */
  function gridSlot(i) {
    return place(length - 8 - Math.floor(i / 2) * 7 - (i % 2) * 3, i % 2 ? 3.4 : -3.4);
  }

  return { map, length, step, count, pts, zones, ramps, boostPads, itemBoxes, sample, place, project, edge, rampHeight, gridSlot,
    zoneAt: zs, delta: (a, b) => { const d = mod(b - a, length); return d > length / 2 ? d - length : d; } };
}
