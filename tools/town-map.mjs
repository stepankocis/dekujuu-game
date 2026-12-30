// Turns OpenStreetMap data and an aerial photo into src/maps/<id>-data.js and assets/<id>*.webp, the town a map is built from.
// Only needed to refresh or change a map; the game itself never contacts these servers. Run it through the map's own file:
//
//   node tools/chodov-map.mjs                  download everything and write the files (needs ImageMagick)
//   node tools/chodov-map.mjs --cache DIR      keep the downloads in DIR and reuse them next time (one DIR per map)
//
// Streets, buildings, land use, ponds and trees: OpenStreetMap contributors, ODbL, https://www.openstreetmap.org/copyright
// Heights: EU-DEM v1.1, produced using Copernicus data and information funded by the European Union, via opentopodata.org
// Aerial photo: Ortofoto ČR, ČÚZK, CC BY 4.0. It gives the ground, the colour of each roof and the place of each garden tree.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aerial, mask, colourOf, inpaint, crowns, save } from './aerial.mjs';

const at = process.argv.indexOf('--cache'), CACHE = at > 0 ? process.argv[at + 1] : null, AGENT = { 'User-Agent': 'osm-map-tool/1.0' };

/** Metres east and south of an origin, and back. That is the handedness the game uses, see src/track.js */
export function frame([lat0, lon0]) {
  const KX = 111320 * Math.cos(lat0 * Math.PI / 180), KZ = 111230;
  return { KX, KZ, xz: (lat, lon) => [(lon - lon0) * KX, (lat0 - lat) * KZ], ll: (x, z) => [lat0 - z / KZ, lon0 + x / KX] };
}

/**
 * C: { id, box: [south, west, north, east] of the map data, origin: [lat, lon] of x = z = 0, zones, lap, minRadius, spacing, lift, sea, dem, near, px, ... }
 * See tools/brezany-map.mjs and tools/chodov-map.mjs.
 */
export async function buildTown(C) {
const { box: BOX, origin: [LAT0, LON0], zones: ZONES, minRadius: MIN_RADIUS, spacing: SPACING, lift: LIFT, sea: SEA, dem: DEM, near: NEAR } = C;
const OUT = fileURLToPath(new URL(`../src/maps/${C.id}-data.js`, import.meta.url)), asset = (name) => fileURLToPath(new URL(`../assets/${name}.webp`, import.meta.url));
const { KX, KZ, xz, ll } = frame(C.origin), LAP = C.lap;

// ------------------------------------------------------------------ downloads
async function cached(name, get) {
  const file = CACHE && join(CACHE, name);
  if (file && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const data = await get(); if (file) { mkdirSync(CACHE, { recursive: true }); writeFileSync(file, JSON.stringify(data)); }
  return data;
}
const json = async (url, init) => { const r = await fetch(url, { headers: AGENT, ...init }); if (!r.ok) throw new Error(`${url.slice(0, 80)}: HTTP ${r.status}`); return r.json(); };
const osm = await cached('osm.json', () => {
  const b = `(${BOX})`, any = (k, ...t) => t.map((x) => `${x}["${k}"]${b};`).join('');
  const q = `[out:json][timeout:90];(${any('highway', 'way')}${any('building', 'way', 'relation')}${any('landuse', 'way', 'relation')}${any('natural', 'way', 'relation')}${any('leisure', 'way')}${any('amenity', 'way')}node["natural"="tree"]${b};);out body geom;`;
  return json('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { ...AGENT, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) });
});
const dem = await cached('dem.json', async () => {
  const pts = [], out = [];
  for (let j = 0; j < DEM.nz; j++) for (let i = 0; i < DEM.nx; i++) pts.push([(LAT0 - (DEM.z0 + j * DEM.cell) / KZ).toFixed(6), (LON0 + (DEM.x0 + i * DEM.cell) / KX).toFixed(6)].join(','));
  for (let k = 0; k < pts.length; k += 100) {
    const r = await json('https://api.opentopodata.org/v1/eudem25m?locations=' + pts.slice(k, k + 100).join('|')); out.push(...r.results.map((p) => p.elevation));
    await new Promise((f) => setTimeout(f, 1200));                   // the public server asks for one request a second
  }
  return out;
});

const FAR = { x0: DEM.x0, z0: DEM.z0, x1: DEM.x0 + (DEM.nx - 1) * DEM.cell, z1: DEM.z0 + (DEM.nz - 1) * DEM.cell };
const [photo, wide] = await Promise.all([aerial('near', NEAR, C.px, ll, CACHE), aerial('far', FAR, 0.8, ll, CACHE)]);

// ------------------------------------------------------------------ helpers
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const inside = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i][1] > p[1]) !== (poly[j][1] > p[1]) && p[0] < (poly[j][0] - poly[i][0]) * (p[1] - poly[i][1]) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c; return c; };
const area = (p) => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return a / 2; };
const segNear = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); return [a[0] + dx * t, a[1] + dz * t]; };
/** Drop points that barely matter (Ramer-Douglas-Peucker). */
function simplify(p, tol) {
  if (p.length < 3) return p; let k = 0, m = 0;
  for (let i = 1; i < p.length - 1; i++) { const d = dist(p[i], segNear(p[i], p[0], p.at(-1))); if (d > m) { m = d; k = i; } }
  return m <= tol ? [p[0], p.at(-1)] : [...simplify(p.slice(0, k + 1), tol).slice(0, -1), ...simplify(p.slice(k), tol)];
}
function ring(points, tol) { // closed ring without the repeated last point
  const p = points.slice(); if (dist(p[0], p.at(-1)) < 0.05) p.pop(); if (p.length < 4) return p;
  let far = 0; for (let i = 1; i < p.length; i++) if (dist(p[i], p[0]) > dist(p[far], p[0])) far = i;
  const out = [...simplify(p.slice(0, far + 1), tol).slice(0, -1), ...simplify([...p.slice(far), p[0]], tol).slice(0, -1)];
  return area(out) < 0 ? out.reverse() : out;
}
const line = (g) => g.map((p) => xz(p.lat, p.lon));
const els = osm.elements.map((e) => ({ ...e, tags: e.tags || {} }));

// height above sea level, smoothed because the source sees tree tops as ground
let H = dem.slice(); for (let r = 0; r < 2; r++) H = H.map((_, k) => { const i = k % DEM.nx, j = Math.floor(k / DEM.nx); let s = 0, w = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (i + a >= 0 && i + a < DEM.nx && j + b >= 0 && j + b < DEM.nz) { const q = (2 - Math.abs(a)) * (2 - Math.abs(b)); s += H[(j + b) * DEM.nx + i + a] * q; w += q; } return s / w; });
H = H.map((h) => (h - SEA) * LIFT);
const height = ([x, z]) => { const u = Math.max(0, Math.min(DEM.nx - 1.001, (x - DEM.x0) / DEM.cell)), v = Math.max(0, Math.min(DEM.nz - 1.001, (z - DEM.z0) / DEM.cell)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * DEM.nx + i; return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + DEM.nx] * (1 - a) + H[k + DEM.nx + 1] * a) * b; };

// ------------------------------------------------------------------ lap centre line
const nodes = new Map(), links = new Map();                          // street graph per name
for (const e of els) if (e.type === 'way' && e.tags.highway && e.nodes) e.nodes.forEach((n, i) => {
  nodes.set(n, xz(e.geometry[i].lat, e.geometry[i].lon)); if (!i) return; const m = e.nodes[i - 1], name = e.tags.name;
  for (const [a, b] of [[m, n], [n, m]]) { if (!links.has(a)) links.set(a, []); links.get(a).push([b, name]); }
});
function follow(street, from, to) {
  const on = [...links].filter(([, l]) => l.some(([, n]) => n === street)).map(([k]) => k), near = (p) => on.reduce((b, k) => (dist(nodes.get(k), p) < dist(nodes.get(b), p) ? k : b), on[0]);
  const a = near(from), z = near(to), cost = new Map([[a, 0]]), prev = new Map(), open = new Set([a]);
  while (open.size) {
    let u = null; for (const k of open) if (u == null || cost.get(k) < cost.get(u)) u = k; open.delete(u); if (u === z) break;
    for (const [v, n] of links.get(u)) { if (n !== street) continue; const c = cost.get(u) + dist(nodes.get(u), nodes.get(v)); if (c < (cost.get(v) ?? Infinity)) { cost.set(v, c); prev.set(v, u); open.add(v); } }
  }
  if (a !== z && !prev.has(z)) throw new Error(`${street} is not one connected street between those points`);
  const out = []; for (let k = z; k != null; k = prev.get(k)) out.unshift(nodes.get(k));
  // cut to the exact stretch asked for
  const cut = (p, list) => { let best = null; for (let i = 0; i < list.length - 1; i++) { const q = segNear(p, list[i], list[i + 1]); if (!best || dist(q, p) < best.d) best = { d: dist(q, p), q, i }; } return best; };
  if (out.length < 2) return out; const A = cut(from, out), Z = cut(to, out); return [A.q, ...out.slice(A.i + 1, Z.i + 1), Z.q];
}
/** Cut the ends of a and b back and return the arc between them. */
function turn(a, b, R) {
  const [a0, a1] = a.slice(-2), [b0, b1] = b, la = dist(a0, a1), lb = dist(b0, b1), u = [(a1[0] - a0[0]) / la, (a1[1] - a0[1]) / la], v = [(b1[0] - b0[0]) / lb, (b1[1] - b0[1]) / lb], cr = u[0] * v[1] - u[1] * v[0];
  const t = ((b0[0] - a1[0]) * v[1] - (b0[1] - a1[1]) * v[0]) / cr, V = [a1[0] + u[0] * t, a1[1] + u[1] * t], th = Math.atan2(cr, u[0] * v[0] + u[1] * v[1]), T = R * Math.tan(Math.abs(th) / 2);
  while (a.length > 1 && (a.at(-1)[0] - V[0]) * u[0] + (a.at(-1)[1] - V[1]) * u[1] > -T) a.pop(); while (b.length > 1 && (b[0][0] - V[0]) * v[0] + (b[0][1] - V[1]) * v[1] < T) b.shift();
  const s = Math.sign(th), p = [V[0] - u[0] * T, V[1] - u[1] * T], c = [p[0] - u[1] * R * s, p[1] + u[0] * R * s], n = Math.ceil(Math.abs(th) / 0.12);
  return Array.from({ length: n + 1 }, (_, i) => { const g = th * i / n, x = p[0] - c[0], z = p[1] - c[1]; return [c[0] + x * Math.cos(g) - z * Math.sin(g), c[1] + x * Math.sin(g) + z * Math.cos(g)]; });
}
/** Line a moved half way over to line b: the middle of a street with two carriageways. */
function between(a, b) {
  const out = [], on = (p) => { let q = null; for (let i = 1; i < b.length; i++) { const e = segNear(p, b[i - 1], b[i]); if (!q || dist(e, p) < dist(q, p)) q = e; } return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; };
  for (let i = 1; i < a.length; i++) { const n = Math.max(1, Math.round(dist(a[i - 1], a[i]) / 6)); for (let k = i > 1 ? 1 : 0; k <= n; k++) out.push(on([a[i - 1][0] + (a[i][0] - a[i - 1][0]) * k / n, a[i - 1][1] + (a[i][1] - a[i - 1][1]) * k / n])); }
  return out;
}
const chain = (ids) => ids.flatMap((id, i) => line(els.find((e) => e.id === id).geometry).slice(i ? 1 : 0));   // OSM ways, one after the other
const legs = LAP.map((l) => ({ ...l, p: l.xz ? l.xz.map((q) => q.slice()) : l.ways ? between(chain(l.ways), chain(l.beside)) : l.free ? l.free.map((q) => xz(...q)) : l.street ? follow(l.street, xz(...l.from), xz(...l.to)) : null }));
legs.forEach((l, i) => { if (l.turn) { l.p = turn(legs[i - 1].p, legs[i + 1].p, l.turn); } });
const raw = []; for (const l of legs) { const first = raw.length; l.p.forEach((q, i) => raw.push({ p: q, zone: i ? null : l.zone, street: l.street || null })); for (const [zone, at] of l.marks || []) raw.slice(first).reduce((b, q) => (dist(q.p, xz(...at)) < dist(b.p, xz(...at)) ? q : b)).zone = zone; }
// even steps, then relax only where the bend is tighter than a kart can take
let pts = [], marks = []; const STEP = 2;
{ let carry = 0; for (let i = 0; i < raw.length; i++) { const a = raw[i], b = raw[(i + 1) % raw.length], d = dist(a.p, b.p); if (a.zone || a.street !== raw.at(i - 1).street) marks.push({ i: pts.length, zone: a.zone, street: a.street }); for (let t = carry; t < d; t += STEP) pts.push([a.p[0] + (b.p[0] - a.p[0]) * t / d, a.p[1] + (b.p[1] - a.p[1]) * t / d]); carry = (carry - d) % STEP; if (carry < 0) carry += STEP; } }
const N = pts.length, w = (i) => ((i % N) + N) % N;
const radius = (i, k = 4) => { const a = pts[w(i - k)], b = pts[i], c = pts[w(i + k)], s = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; return s < 1e-6 ? 1e9 : dist(a, b) * dist(b, c) * dist(a, c) / (4 * s); };
for (let r = 0; r < 14; r++) pts = pts.map((p, i) => [0, 1].map((k) => (pts[w(i - 1)][k] + 2 * p[k] + pts[w(i + 1)][k]) / 4));
for (let r = 0; r < 4000; r++) {
  const bad = new Set(); for (let i = 0; i < N; i++) if (radius(i) < MIN_RADIUS) for (let k = -9; k <= 9; k++) bad.add(w(i + k)); if (!bad.size) break;
  pts = pts.map((p, i) => (bad.has(i) ? [0, 1].map((k) => (pts[w(i - 1)][k] + 2 * p[k] + pts[w(i + 1)][k]) / 4) : p));
}
let ys = pts.map(height); for (let r = 0; r < 500; r++) ys = ys.map((y, i) => (ys[w(i - 1)] + 2 * y + ys[w(i + 1)]) / 4);
// a roundabout is driven round more than once, so it has to be level
const RING = C.ring || null; if (RING) { const d = pts.map((p) => Math.hypot(p[0] - RING[0], p[1] - RING[1])), on = ys.filter((_, i) => d[i] < RING[2] + 3), y = on.reduce((a, b) => a + b, 0) / on.length; ys = ys.map((v, i) => { const t = Math.max(0, Math.min(1, (d[i] - RING[2] - 22) / 60)), k = t * t * (3 - 2 * t); return y + (v - y) * k; }); }
const every = Math.max(1, Math.round(SPACING / STEP)), lap = []; for (let i = 0; i + every / 2 < N; i += every) { const m = marks.filter((q) => q.zone && q.i >= i && q.i < i + every)[0]; lap.push([...pts[i].map((v) => +v.toFixed(2)), +ys[i].toFixed(2), m ? ZONES.indexOf(m.zone) : -1]); }
const total = pts.reduce((s, p, i) => s + dist(p, pts[w(i + 1)]), 0);
let lapNear = (p) => { // coarse steps first, then every point around the best few
  let d = 1e9, n = 0; const try1 = (i) => { const e = dist(pts[i], p); if (e < d) { d = e; n = i; } return e; }, far = [];
  for (let i = 0; i < N; i += 8) far.push([try1(i), i]); const lim = d + 8 * STEP; for (const [e, i] of far) if (e < lim) for (let k = -7; k < 8; k++) try1(w(i + k));
  const q = pts[n], a = pts[w(n - 1)], b = pts[w(n + 1)]; return { d, q, left: (p[0] - q[0]) * (a[1] - b[1]) + (p[1] - q[1]) * (b[0] - a[0]) < 0 };
};

// a shortcut: leaves the lap at its first point and joins it again at the last one
let cut = [], cutY = [];
if (C.cut) {
  const near = (p) => pts.reduce((b, q, i) => (dist(q, p) < dist(pts[b], p) ? i : b), 0), a = near(C.cut[0]), b = near(C.cut.at(-1)), way = [pts[a], ...C.cut.slice(1, -1), pts[b]];
  for (let i = 1, carry = 0; i < way.length; i++) { const d = dist(way[i - 1], way[i]); let t = carry; for (; t < d; t += STEP) cut.push([0, 1].map((k) => way[i - 1][k] + (way[i][k] - way[i - 1][k]) * t / d)); carry = t - d; } cut.push(pts[b].slice());
  const M = cut.length, at = (i) => (i < 0 ? pts[w(a + i)] : i >= M ? pts[w(b + i - M + 1)] : cut[i]);
  for (let r = 0; r < 60; r++) cut = cut.map((p, i) => (i === 0 || i === M - 1 ? p : [0, 1].map((k) => (at(i - 1)[k] + 2 * p[k] + at(i + 1)[k]) / 4)));
  cutY = cut.map(height); cutY[0] = ys[a]; cutY[M - 1] = ys[b]; for (let r = 0; r < 400; r++) cutY = cutY.map((y, i) => (i === 0 || i === M - 1 ? y : (cutY[i - 1] + 2 * y + cutY[i + 1]) / 4));
  const len = cut.reduce((s, p, i) => s + (i ? dist(p, cut[i - 1]) : 0), 0); console.log(`shortcut ${len.toFixed(0)} m instead of ${(w(b - a) * STEP).toFixed(0)} m`);
  const lap = lapNear; lapNear = (p) => { const o = lap(p); for (const q of cut) { const d = dist(q, p) + 2.5; if (d < o.d) { o.d = d; o.q = q; } } return o; };   // it is narrower than the lap
}

// ------------------------------------------------------------------ buildings
const T = { house: 0, shed: 1, barn: 2, hall: 3, flats: 4, civic: 5, eli: 6, hilase: 7, chateau: 8, school: 9, parking: 10, panel: 11, mall: 12 };
const LANDMARK = C.landmarks || {};
const KIND = { house: 'house', detached: 'house', residential: 'house', garage: 'shed', garages: 'shed', shed: 'shed', roof: 'shed', static_caravan: 'shed', barn: 'barn', farm: 'barn', farm_auxiliary: 'barn', industrial: 'hall', warehouse: 'hall', commercial: 'civic', retail: 'civic', civic: 'civic', hotel: 'civic', hospital: 'civic', apartments: 'flats', dormitory: 'flats', office: 'civic', supermarket: 'hall', university: 'school', kindergarten: 'school', church: 'civic', school: 'school', fire_station: 'civic' };
/** Cover a footprint with up to four rectangles, each of which gets a pitched roof. [] when it is not made of right angles. */
function wings(poly) {
  let ang = 0, best = 0; poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length], d = dist(a, b); if (d > best) { best = d; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); } });
  const c = Math.cos(ang), s = Math.sin(ang), P = poly.map(([x, z]) => [x * c + z * s, -x * s + z * c]);
  const cuts = (k) => { const v = P.map((p) => p[k]).sort((a, b) => a - b), o = []; for (const q of v) if (!o.length || q - o.at(-1) > 0.7) o.push(q); return o; };
  const X = cuts(0), Z = cuts(1); if (X.length > 14 || Z.length > 14) return [];
  const full = X.slice(1).map((_, i) => Z.slice(1).map((_, j) => inside([(X[i] + X[i + 1]) / 2, (Z[j] + Z[j + 1]) / 2], P))), left = full.map((r) => r.slice()), cell = (i, j) => (X[i + 1] - X[i]) * (Z[j + 1] - Z[j]);
  let sum = 0; full.forEach((r, i) => r.forEach((f, j) => { if (f) sum += cell(i, j); })); const A = Math.abs(area(poly)); if (Math.abs(sum - A) > A * 0.13) return [];
  const out = [];
  for (let n = 0; n < 4; n++) {
    let top = null;
    for (let i0 = 0; i0 < X.length - 1; i0++) for (let i1 = i0; i1 < X.length - 1; i1++) for (let j0 = 0; j0 < Z.length - 1; j0++) for (let j1 = j0; j1 < Z.length - 1; j1++) {
      let ok = true, gain = 0; for (let i = i0; ok && i <= i1; i++) for (let j = j0; j <= j1; j++) { if (!full[i][j]) { ok = false; break; } if (left[i][j]) gain += cell(i, j); }
      const size = (X[i1 + 1] - X[i0]) * (Z[j1 + 1] - Z[j0]); if (ok && gain > Math.max(6, A * 0.05) && (!top || gain > top.gain + 0.01 || (gain > top.gain - 0.01 && size > top.size))) top = { gain, size, i0, i1, j0, j1 };
    }
    if (!top) break; const { i0, i1, j0, j1 } = top; for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) left[i][j] = false;
    const x0 = X[i0], x1 = X[i1 + 1], z0 = Z[j0], z1 = Z[j1 + 1], u = (x0 + x1) / 2, v = (z0 + z1) / 2, wide = x1 - x0 >= z1 - z0;
    out.push([u * c - v * s, u * s + v * c, wide ? x1 - x0 : z1 - z0, wide ? z1 - z0 : x1 - x0, wide ? ang : ang + Math.PI / 2]);
  }
  return out;
}
const HW = 8.5, KEEP = HW + 4.2;                                     // buildings stay this far from the centre line; the real streets are narrower than a race track
const buildings = [], roofs = []; let moved = 0, dropped = 0; const taken = [];
const depth = (q, poly) => (inside(q, poly) ? Math.min(...poly.map((a, i) => dist(q, segNear(q, a, poly[(i + 1) % poly.length])))) : -1);
const valley = C.valley.map((p) => xz(...p)), cliff = C.cliff.map((p) => xz(...p));
for (const e of els) {
  if (!e.tags.building || ['ruins', 'transformer_tower'].includes(e.tags.building) || C.drop?.includes(e.id)) continue;
  const g = e.type === 'way' ? e.geometry : e.members?.find((m) => m.role === 'outer')?.geometry; if (!g || g.length < 4) continue;
  let p = ring(line(g), 0.35); const A = Math.abs(area(p)); if (p.length < 3 || A < 9) continue; roofs.push(p);
  const mid = [0, 1].map((k) => p.reduce((s, q) => s + q[k], 0) / p.length); if (lapNear(mid).d > (C.reach || 420)) continue;
  let kind = LANDMARK[e.id] || KIND[e.tags.building] || (e.tags.amenity === 'townhall' ? 'civic' : A < 34 ? 'shed' : A > 700 ? 'hall' : 'house');
  if (kind === 'house' && (A > 420 || +e.tags['building:levels'] >= 4)) kind = 'flats'; if (kind === 'barn' && A > 900) kind = 'hall'; if (kind === 'house' && A < 26) kind = 'shed';
  if (C.isSchool?.(e, (id) => inside(mid, line(els.find((q) => q.id === id).geometry)))) kind = 'school';
  if (C.panel && kind === 'flats' && +e.tags['building:levels'] >= C.panel) kind = 'panel';
  const seen = colourOf(photo, p, depth) || colourOf(wide, p, depth) || [150, 110, 95], pale = Math.min(...seen) > 140 && seen[0] - seen[1] < 24; // a light grey or white roof is a flat one
  // the lap is wider than the real street: step back from it, or leave the building out
  let far = 0;
  if (kind !== 'mall') for (let n = 0; n < 12; n++) {
    let worst = null; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], m = Math.max(1, Math.ceil(dist(a, b) / 2)); for (let k = 0; k < m; k++) { const q = [a[0] + (b[0] - a[0]) * k / m, a[1] + (b[1] - a[1]) * k / m], l = lapNear(q); if (!worst || l.d < worst.d) worst = { ...l, at: q }; } }
    const mine = lapNear(mid); if (worst.d >= KEEP) { far = 0; break; } const d = dist(mid, mine.q) || 1, push = KEEP - worst.d + 0.1, o = [(mid[0] - mine.q[0]) / d * push, (mid[1] - mine.q[1]) / d * push];
    p = p.map((q) => [q[0] + o[0], q[1] + o[1]]); mid[0] += o[0]; mid[1] += o[1]; far += push; if (n === 0) moved++; if (far > 11) break;
  }
  if (kind !== 'mall' && (far > 11 || lapNear(mid).d < KEEP || pts.some((q) => inside(q, p)) || cut.some((q) => inside(q, p)))) { dropped++; continue; }   // the lap goes through the shopping centre
  if (inside(mid, [...cliff, ...valley]) && lapNear(mid).left && valley.slice(1).every((q, i) => dist(mid, segNear(mid, valley[i], q)) > 14)) { dropped++; continue; }   // the cliff got them
  if (taken.some((q) => dist(q, mid) < 3)) { dropped++; continue; } taken.push(mid.slice());
  const levels = +e.tags['building:levels'] || 0, h = +e.tags.height || { house: levels > 1 || A > 150 ? 5.6 : 3.7, shed: 2.6, barn: 4.4, hall: 7.5, flats: Math.max(3, levels) * 3, civic: Math.max(2, levels) * 3.4, eli: 17, hilase: 12, chateau: 9.5, school: Math.max(2, levels) * 3.6, parking: 9.5, panel: levels * 2.85 + 1, mall: 19 }[kind];
  const roof = ['house', 'shed', 'barn', 'chateau'].includes(kind) || (kind === 'civic' && e.tags['roof:shape'] !== 'flat' && A < 700) || (kind === 'flats' && A < 380 && levels < 4) ? (e.tags['roof:shape'] === 'flat' || (pale && kind !== 'shed' && !e.tags['roof:shape']) ? [] : wings(p)) : [];
  buildings.push([T[kind], Math.round(h * 10), p.flat().map((v) => Math.round(v * 10)), roof.map(([x, z, l, d, a]) => [Math.round(x * 10), Math.round(z * 10), Math.round(l * 10), Math.round(d * 10), Math.round(a * 1000)]), seen.map((v) => Math.round(v / 17).toString(16)).join('')]);
}

// ------------------------------------------------------------------ land, water, streets, trees
const AREA = [['landuse', { residential: 'home', forest: 'wood', farmland: 'crop', meadow: 'meadow', grass: 'grass', industrial: 'yard', commercial: 'yard', retail: 'yard', cemetery: 'grave', orchard: 'meadow', village_green: 'grass', farmyard: 'yard', construction: 'dirt', allotments: 'home' }],
  ['natural', { wood: 'wood', scrub: 'scrub', grassland: 'meadow', water: 'water' }], ['leisure', { park: 'park', garden: 'park', pitch: 'pitch', playground: 'play', swimming_pool: 'water' }], ['amenity', { parking: 'paved', fountain: 'fountain' }]];
const areas = [];
for (const e of els) {
  let kind = null; for (const [k, m] of AREA) if (m[e.tags[k]]) kind = m[e.tags[k]]; if (!kind || e.tags.building) continue;
  const rings = e.type === 'way' ? [e.geometry] : (e.members || []).filter((m) => m.role === 'outer' && m.geometry?.length > 3).map((m) => m.geometry);
  for (const g of rings) { if (!g || g.length < 4) continue; const p = ring(line(g), kind === 'crop' || kind === 'wood' ? 1.5 : 0.6); if (C.skip?.includes(kind) || (kind === 'water' && valley.length && inside(p[0], valley))) continue; if (p.length > 2 && Math.abs(area(p)) > 12) areas.push([kind, p.flat().map((v) => Math.round(v))]); }
}
const ORDER = ['home', 'yard', 'crop', 'meadow', 'grass', 'park', 'scrub', 'wood', 'grave', 'dirt', 'play', 'paved', 'pitch', 'water', 'fountain']; areas.sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]));
const WAY = { secondary: 0, tertiary: 1, residential: 2, unclassified: 2, living_street: 3, pedestrian: 3, service: 4, track: 5, footway: 6, path: 6, cycleway: 6 };
const ways = [], names = {};
for (const e of els) { const k = WAY[e.tags.highway]; if (e.type !== 'way' || k == null || e.tags.area === 'yes' || C.skip?.includes(e.tags.highway) || (C.skip && e.tags.tunnel)) continue; ways.push([k, simplify(line(e.geometry), 0.4).flat().map((v) => +v.toFixed(1))]); }
const rows = els.filter((e) => e.tags.natural === 'tree_row' && e.geometry).map((e) => simplify(line(e.geometry), 1).flat().map((v) => Math.round(v)));

// ------------------------------------------------------------------ the aerial photo
const polys = (...kinds) => areas.filter((a) => kinds.includes(a[0])).map((a) => a[1].reduce((o, v, i) => (i % 2 ? o.at(-1).push(v) : o.push([v]), o), []));
const under = mask(photo, roofs, 1.7), notTree = mask(photo, polys('water', 'crop', 'pitch', 'paved'), 0); under.forEach((v, i) => { if (v) notTree[i] = 1; });
const woods = polys('wood'), trees = crowns(photo, notTree).filter((t) => !woods.some((q) => inside(t, q)) && lapNear(t).d > HW + 1 && lapNear(t).d < (C.treeReach || 1e9)).map(([x, z, r, k]) => [+x.toFixed(1), +z.toFixed(1), Math.round(r * 10), 'tsp'.indexOf(k)]);
inpaint(photo, under); const size = [save(photo, asset(C.id), 30), save(wide, asset(C.id + '-far'), 40)];

// where the lap follows a street, its name goes on the signs
const streets = []; for (const m of marks) if (m.street && streets.at(-1)?.[0] !== m.street) streets.push([m.street, +(m.i * STEP / total).toFixed(4)]);
const spot = (lat, lon) => xz(lat, lon).map((v) => Math.round(v));
const data = {
  lap, streets, zones: ZONES, valley: valley.flat().map((v) => Math.round(v)), cliff: cliff.flat().map((v) => +v.toFixed(1)),
  dem: { ...DEM, h: H.map((h) => Math.round(h * 10)) },
  spots: Object.fromEntries(Object.entries(C.spots || {}).map(([k, p]) => [k, spot(...p)])),
  ...(RING && { ring: RING.map((v) => +v.toFixed(1)) }), ...(cut.length && { cut: cut.filter((_, i) => i % 4 === 0 || i === cut.length - 1).map((p, i, l) => { const k = i === l.length - 1 ? cut.length - 1 : i * 4; return [+p[0].toFixed(2), +p[1].toFixed(2), +cutY[k].toFixed(2)]; }) }),
  buildings, areas, ways, trees, rows,
};
const head = `// Generated by tools/${C.id}-map.mjs. Do not edit.
// Map data (c) OpenStreetMap contributors, available under the Open Database License: https://www.openstreetmap.org/copyright
// Heights: EU-DEM v1.1, produced using Copernicus data and information funded by the European Union.
// Colours of roofs and places of trees: read from Ortofoto ČR, (c) ČÚZK, CC BY 4.0.
// Lengths are metres, x = east, z = south, origin ${LAT0} N ${LON0} E. Buildings are [kind, height, footprint, roofs, roof colour] in decimetres, trees are [x, z, crown radius in decimetres, kind].\n`;
mkdirSync(join(OUT, '..'), { recursive: true });
writeFileSync(OUT, `${head}export default {\n${Object.entries(data).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`).join('\n')}\n};\n`);
let tight = 1e9; for (let i = 0; i < N; i++) tight = Math.min(tight, radius(i));
console.log(`lap ${total.toFixed(0)} m, tightest bend ${tight.toFixed(1)} m, y ${Math.min(...ys).toFixed(1)}..${Math.max(...ys).toFixed(1)}`);
console.log(`${buildings.length} buildings (${moved} moved back, ${dropped} left out, ${buildings.filter((b) => b[3].length).length} pitched), ${areas.length} areas, ${ways.length} ways, ${trees.length} trees, ${(readFileSync(OUT).length / 1024).toFixed(0)} KB, photos ${size.map((v) => (v / 1024).toFixed(0)).join(' + ')} KB`);
}
