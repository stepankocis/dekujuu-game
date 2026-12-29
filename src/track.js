// A closed circuit built from one of the maps in src/maps.js.
// Dependency-free maths shared by physics, AI, items and scenery.
//
// Conventions (whole game): Y up, metres. yaw: forward = (sin yaw, 0, cos yaw).
// right = forward x up = (-cos yaw, 0, sin yaw). Steering right DECREASES yaw.
// s = distance along the centre line [0, length). lateral: + = right of travel.
//
// A map can have a shortcut (map.cut). It is a second lane: a complete track object of its own, the same as the lap except between
// cut.start and cut.end, where its points run through the shortcut. Both share s, so progress, ranking and gaps need no special cases;
// inside the shortcut one unit of s is simply a little less than a metre. A kart's `cut` (0/1) says which lane it is in: use track.lane(kart.cut).
import { mapById } from './maps.js';

const STEP = 2;

function catmull(a, b, c, d, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
}
const mod = (a, n) => ((a % n) + n) % n;

/** Tangent, slope, yaw and curvature of every point. p.m = metres to the next point. */
function frames(pts, step) {
  const count = pts.length;
  for (let i = 0; i < count; i++) {
    const a = pts[mod(i - 1, count)], b = pts[(i + 1) % count], p = pts[i];
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    p.tx = (b.x - a.x) / l; p.tz = (b.z - a.z) / l;      // unit tangent, horizontal
    p.slope = (b.y - a.y) / l;                            // dy/ds
    p.yaw = Math.atan2(p.tx, p.tz); p.m ??= step;
  }
  for (let i = 0; i < count; i++) {                       // signed curvature, + = right turn
    let d = pts[mod(i - 3, count)].yaw - pts[(i + 3) % count].yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    pts[i].curv = d / (6 * pts[i].m);
  }
}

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
  frames(pts, step);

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
  const cut = map.cut ? shortcut() : null;
  if (cut) {
    for (const [f, lateral] of map.cut.pads) boostPads.push({ s: cut.start + (cut.end - cut.start) * f, lateral, cut: 1 });
    for (const f of map.cut.boxes) for (const l of [-3.4, 0, 3.4]) itemBoxes.push({ i: itemBoxes.length, s: cut.start + (cut.end - cut.start) * f, lateral: l, cut: 1 });
  }

  /** The second lane: { start, end, pts }. It takes over the lap's points between start and end, one for one. */
  function shortcut() {
    const P = map.cut.points, m = P.length, at = (q, from) => { let b = from; for (let i = from; i < count; i++) if (Math.hypot(pts[i].x - q[0], pts[i].z - q[1]) < Math.hypot(pts[b].x - q[0], pts[b].z - q[1])) b = i; return b; };
    const i1 = at(P[m - 1], 0), i0 = at(P[0], Math.max(0, i1 - Math.round(1.25 * map.cut.length / step))), ends = (k) => [pts[k].x, pts[k].z, pts[k].y], raw = [], dist = [0];
    const C = [ends(i0 - 5), ends(i0), ...P.slice(1, -1), ends(i1), ends(i1 + 5)];
    for (let i = 1; i < C.length - 2; i++) for (let k = 0; k < 40; k++) raw.push([0, 1, 2].map((n) => catmull(C[i - 1][n], C[i][n], C[i + 1][n], C[i + 2][n], k / 40)));
    raw.push(C.at(-2)); for (let i = 1; i < raw.length; i++) dist.push(dist[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
    const total = dist.at(-1), n = i1 - i0, lane = pts.map((p) => ({ ...p })); let j = 0;
    for (let i = 0; i <= n; i++) {
      const d = total * i / n; while (j < raw.length - 2 && dist[j + 1] < d) j++;
      const t = (d - dist[j]) / (dist[j + 1] - dist[j]), L = (k) => raw[j][k] + (raw[j + 1][k] - raw[j][k]) * t, p = lane[i0 + i], [a, b] = map.cut.inside, narrow = Math.min(1, d / 40, (total - d) / 40);
      Object.assign(p, { x: L(0), z: L(1), y: L(2), m: total / n, hw: p.hw + (map.cut.hw - p.hw) * narrow, zone: d > a && d < total - b ? map.cut.zone : p.zone });
    }
    for (let i = i0; i <= i1; i++) { const p = lane[i], q = pts[i], w = Math.min(1, Math.max(0, (Math.hypot(p.x - q.x, p.z - q.z) - 14) / 20)); p.y = q.y + (p.y - q.y) * w * w * (3 - 2 * w); } // level with the lap in the mouths
    frames(lane, step); return { start: i0 * step, end: i1 * step, pts: lane, metres: total };
  }

  /** Everything that depends on which lane you are in. */
  function lane(pts, ramps) {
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
      sample(p.s + along * step / p.m, out);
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
    return { pts, ramps, sample, place, project, edge, rampHeight };
  }

  const shared = { map, ring: map.ring, length, step, count, zones, boostPads, itemBoxes, cut, zoneAt: zs, delta: (a, b) => { const d = mod(b - a, length); return d > length / 2 ? d - length : d; } };
  const main = lane(pts, ramps), alt = cut && lane(cut.pts, ramps.filter((r) => r.s < cut.start || r.s > cut.end));

  // Where the two lanes still touch: [start, end) of the mouth at either end of the shortcut
  const A = {}, B = {}, touch = (s) => { main.sample(s, A); alt.sample(s, B); return Math.hypot(A.x - B.x, A.z - B.z) < main.edge(s, 1).at + alt.edge(s, -1).at + 1; };
  if (cut) { let a = cut.start, b = cut.end; while (touch(a) && a < b) a += step; while (touch(b) && b > a) b -= step; cut.fork = a; cut.merge = b; }

  /** Which lane is a kart in after moving to (x, z)? s and was: where it was. Changes only happen in the mouths of the shortcut. */
  function laneAt(x, z, s, was) {
    if (!cut || s <= cut.start || s >= cut.end) return 0;
    if (s > cut.fork && s < cut.merge) return was ? 1 : 0;
    main.project(x, z, s, A); alt.project(x, z, s, B);
    return Math.abs(B.lateral) / alt.edge(B.s, B.lateral).at < Math.abs(A.lateral) / main.edge(A.s, A.lateral).at ? 1 : 0;
  }

  /**
   * Is the edge of the road open here because another piece of road carries on? 0 no, 1 the mouth of the shortcut, 2 the lap itself, which
   * passes this place twice. Physics needs no hole in the first case (the kart is in the other lane before it gets to the edge) and does not want
   * one in the second: that edge is a gate, closed for whoever is on this part of the lap.
   */
  function openAt(s, side, inCut = 0, out = 0) {
    const L = inCut ? alt : main, p = L.sample(s), at = L.edge(s, side).at + out, x = p.x + p.rx * side * at, z = p.z + p.rz * side * at;
    if (cut && p.s > cut.start && p.s < cut.end) { const q = (inCut ? main : alt).project(x, z, p.s, A); if (q.s > cut.start && q.s < cut.end && Math.abs(q.lateral) < (inCut ? main : alt).edge(q.s, q.lateral).at + out) return 1; }
    if (!map.ring || Math.hypot(x - map.ring[0], z - map.ring[1]) > map.ring[2] + 60) return 0;
    for (let i = 0; i < count; i += 2) {
      const q = pts[i], away = Math.abs(shared.delta(p.s, q.s)); if (away < 90 || (q.x - x) ** 2 + (q.z - z) ** 2 > 400) continue;
      const o = main.project(x, z, q.s, A); if (Math.abs(o.lateral) < main.edge(o.s, o.lateral).at + out - 0.1) return 2;
    }
    return 0;
  }

  /** Starting grid slot i (0 = pole). Rows of two behind the line at s = 0. */
  function gridSlot(i) {
    return main.place(length - 8 - Math.floor(i / 2) * 7 - (i % 2) * 3, i % 2 ? 3.4 : -3.4);
  }

  const pick = (inCut) => (inCut && alt ? alt : main);
  for (const l of [main, alt]) if (l) Object.assign(l, shared, { lane: pick, laneAt, openAt, gridSlot });
  return main;
}
