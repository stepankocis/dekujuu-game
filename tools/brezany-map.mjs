// Turns OpenStreetMap data and an aerial photo into src/maps/brezany-data.js and assets/brezany*.webp, the town the Dolní Břežany map is built from.
// Only needed to refresh or change the map; the game itself never contacts these servers.
//
//   node tools/brezany-map.mjs                 download everything and write the files (needs ImageMagick)
//   node tools/brezany-map.mjs --cache DIR     keep the downloads in DIR and reuse them next time
//
// Streets, buildings, land use, ponds and trees: OpenStreetMap contributors, ODbL, https://www.openstreetmap.org/copyright
// Heights: EU-DEM v1.1, produced using Copernicus data and information funded by the European Union, via opentopodata.org
// Aerial photo: Ortofoto ČR, ČÚZK, CC BY 4.0. It gives the ground, the colour of each roof and the place of each garden tree.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aerial, mask, colourOf, inpaint, crowns, save } from './aerial.mjs';

const OUT = fileURLToPath(new URL('../src/maps/brezany-data.js', import.meta.url));
const at = process.argv.indexOf('--cache'), CACHE = at > 0 ? process.argv[at + 1] : null, AGENT = { 'User-Agent': 'osm-map-tool/1.0' };

// ------------------------------------------------------------------ what to fetch
const BOX = [49.950, 14.435, 49.976, 14.482];                       // south, west, north, east
const LAT0 = 49.9655, LON0 = 14.4532;                               // the map's origin, in the middle of the lap
const KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KZ = 111230;
/** lat, lon -> metres. x = east, z = south (that is the handedness the game uses, see src/track.js) */
const xz = (lat, lon) => [(lon - LON0) * KX, (LAT0 - lat) * KZ], ll = (x, z) => [LAT0 - z / KZ, LON0 + x / KX];

// ------------------------------------------------------------------ the lap
// Streets are followed along the OSM centre lines between two points; `free` stretches are drawn by hand (round a traffic island, over the field),
// `turn` joins the streets before and after it with an arc of that radius.
const ZONES = ['town', 'pond', 'rim', 'field', 'village'];
const LAP = [
  { street: 'Pražská', from: [49.96455, 14.45924], to: [49.96384, 14.45877], zone: 'town' },        // start: the square, náměstí Na Sádkách
  { free: [[49.96345, 14.45795], [49.96329, 14.45768]] },                                            // past the traffic island, on its right
  { street: '5. května', from: [49.96325, 14.45729], to: [49.96288, 14.45437] },
  { free: [[49.96297, 14.45372], [49.96322, 14.45309], [49.96340, 14.45274]] },
  { street: 'Mezi Křižovatkami', from: [49.96355, 14.45248], to: [49.96430, 14.45152] },
  { free: [[49.96449, 14.45142]] },
  { street: 'K Točné', from: [49.96478, 14.45139], to: [49.96545, 14.45065], zone: 'pond' },
  { street: 'K Točné', from: [49.96538, 14.45058], to: [49.96510, 14.45042] },
  { street: 'K Točné', from: [49.96494, 14.45005], to: [49.96567, 14.44716], zone: 'rim' },
  { street: 'K Točné', from: [49.96568, 14.44710], to: [49.96571, 14.44696], zone: 'field' },
  { free: [[49.96600, 14.44662], [49.96650, 14.44678], [49.96700, 14.44760], [49.96755, 14.44880], [49.96793, 14.45010]] },
  { street: 'V Úvozu', from: [49.96803, 14.45093], to: [49.96724, 14.45505], zone: 'village' },
  { turn: 29 },
  { street: 'Od Cholupic', from: [49.96737, 14.45535], to: [49.96765, 14.45545] },
  { street: 'Nová', from: [49.96781, 14.45580], to: [49.96797, 14.45655] },
  { street: 'Družstevní', from: [49.96772, 14.45735], to: [49.96683, 14.46010] },
  { turn: 30 },
  { street: 'Pražská', from: [49.96640, 14.46030], to: [49.96470, 14.45932], zone: 'town' },
];
const MIN_RADIUS = 27, SPACING = 12;                                 // tightest bend and distance between control points, metres
// Edge of the wooded valley below K Točné: everything between this line and the road drops down to the Břežanský potok.
const VALLEY = [[49.96560, 14.44480], [49.96500, 14.44450], [49.96460, 14.44380], [49.96440, 14.44200], [49.96440, 14.43950], [49.96450, 14.43500], [49.96220, 14.43500], [49.96225, 14.43950],
  [49.96235, 14.44470], [49.96250, 14.44650], [49.96285, 14.44780], [49.96320, 14.44850], [49.96380, 14.44855], [49.96402, 14.44920], [49.96412, 14.45040], [49.96440, 14.45105], [49.96475, 14.45100], [49.96512, 14.45072]];
// Where the lap turns off into the field, the cliff goes on beside the real road for a while: cars leave the edge at 100 km/h and need room to land.
const CLIFF = [[49.96568, 14.44689], [49.96572, 14.44648], [49.96576, 14.44600], [49.96583, 14.44525]];
const LIFT = 1.7, SEA = 334;                                         // heights are exaggerated a little: y = (metres above sea level - SEA) * LIFT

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
const DEM = { x0: -1140, z0: -960, cell: 60, nx: 39, nz: 31 };
const dem = await cached('dem.json', async () => {
  const pts = [], out = [];
  for (let j = 0; j < DEM.nz; j++) for (let i = 0; i < DEM.nx; i++) pts.push([(LAT0 - (DEM.z0 + j * DEM.cell) / KZ).toFixed(6), (LON0 + (DEM.x0 + i * DEM.cell) / KX).toFixed(6)].join(','));
  for (let k = 0; k < pts.length; k += 100) {
    const r = await json('https://api.opentopodata.org/v1/eudem25m?locations=' + pts.slice(k, k + 100).join('|')); out.push(...r.results.map((p) => p.elevation));
    await new Promise((f) => setTimeout(f, 1200));                   // the public server asks for one request a second
  }
  return out;
});

const NEAR = { x0: -620, z0: -430, x1: 660, z1: 430 }, FAR = { x0: DEM.x0, z0: DEM.z0, x1: DEM.x0 + (DEM.nx - 1) * DEM.cell, z1: DEM.z0 + (DEM.nz - 1) * DEM.cell }; // the first is BOX in src/world/brezany/ground.js
const [photo, wide] = await Promise.all([aerial('near', NEAR, 3.2, ll, CACHE), aerial('far', FAR, 0.8, ll, CACHE)]);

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
const legs = LAP.map((l) => ({ ...l, p: l.free ? l.free.map((q) => xz(...q)) : l.street ? follow(l.street, xz(...l.from), xz(...l.to)) : null }));
legs.forEach((l, i) => { if (l.turn) { l.p = turn(legs[i - 1].p, legs[i + 1].p, l.turn); } });
const raw = []; for (const l of legs) l.p.forEach((q, i) => raw.push({ p: q, zone: i ? null : l.zone, street: l.street || null }));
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
const every = Math.max(1, Math.round(SPACING / STEP)), lap = []; for (let i = 0; i + every / 2 < N; i += every) { const m = marks.filter((q) => q.zone && q.i >= i && q.i < i + every)[0]; lap.push([...pts[i].map((v) => +v.toFixed(2)), +ys[i].toFixed(2), m ? ZONES.indexOf(m.zone) : -1]); }
const total = pts.reduce((s, p, i) => s + dist(p, pts[w(i + 1)]), 0);
const lapNear = (p) => { // coarse steps first, then every point around the best few
  let d = 1e9, n = 0; const try1 = (i) => { const e = dist(pts[i], p); if (e < d) { d = e; n = i; } return e; }, far = [];
  for (let i = 0; i < N; i += 8) far.push([try1(i), i]); const lim = d + 8 * STEP; for (const [e, i] of far) if (e < lim) for (let k = -7; k < 8; k++) try1(w(i + k));
  const q = pts[n], a = pts[w(n - 1)], b = pts[w(n + 1)]; return { d, q, left: (p[0] - q[0]) * (a[1] - b[1]) + (p[1] - q[1]) * (b[0] - a[0]) < 0 };
};

// ------------------------------------------------------------------ buildings
const T = { house: 0, shed: 1, barn: 2, hall: 3, flats: 4, civic: 5, eli: 6, hilase: 7, chateau: 8, school: 9, parking: 10 };
const LANDMARK = { 512819793: 'eli', 327731620: 'eli', 451080290: 'eli', 277978287: 'hilase', 5509373: 'chateau', 1030707136: 'parking' };
const KIND = { house: 'house', detached: 'house', residential: 'house', garage: 'shed', garages: 'shed', shed: 'shed', roof: 'shed', static_caravan: 'shed', barn: 'barn', farm: 'barn', farm_auxiliary: 'barn', industrial: 'hall', warehouse: 'hall', commercial: 'civic', retail: 'civic', civic: 'civic', hotel: 'civic', hospital: 'civic', apartments: 'flats', school: 'school', fire_station: 'civic' };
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
const valley = VALLEY.map((p) => xz(...p)), cliff = CLIFF.map((p) => xz(...p));
for (const e of els) {
  if (!e.tags.building || ['ruins', 'transformer_tower'].includes(e.tags.building)) continue;
  const g = e.type === 'way' ? e.geometry : e.members?.find((m) => m.role === 'outer')?.geometry; if (!g || g.length < 4) continue;
  let p = ring(line(g), 0.35); const A = Math.abs(area(p)); if (p.length < 3 || A < 9) continue; roofs.push(p);
  const mid = [0, 1].map((k) => p.reduce((s, q) => s + q[k], 0) / p.length); if (lapNear(mid).d > 420) continue;
  let kind = LANDMARK[e.id] || KIND[e.tags.building] || (e.tags.amenity === 'townhall' ? 'civic' : A < 34 ? 'shed' : A > 700 ? 'hall' : 'house');
  if (kind === 'house' && (A > 420 || +e.tags['building:levels'] >= 4)) kind = 'flats'; if (kind === 'barn' && A > 900) kind = 'hall'; if (kind === 'house' && A < 26) kind = 'shed';
  if (e.tags.name === 'Tělocvična' || inside(mid, line(els.find((q) => q.id === 463006000).geometry))) kind = 'school';
  const seen = colourOf(photo, p, depth) || colourOf(wide, p, depth) || [150, 110, 95], pale = Math.min(...seen) > 140 && seen[0] - seen[1] < 24; // a light grey or white roof is a flat one
  // the lap is wider than the real street: step back from it, or leave the building out
  let far = 0;
  for (let n = 0; n < 12; n++) {
    let worst = null; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], m = Math.max(1, Math.ceil(dist(a, b) / 2)); for (let k = 0; k < m; k++) { const q = [a[0] + (b[0] - a[0]) * k / m, a[1] + (b[1] - a[1]) * k / m], l = lapNear(q); if (!worst || l.d < worst.d) worst = { ...l, at: q }; } }
    const mine = lapNear(mid); if (worst.d >= KEEP) { far = 0; break; } const d = dist(mid, mine.q) || 1, push = KEEP - worst.d + 0.1, o = [(mid[0] - mine.q[0]) / d * push, (mid[1] - mine.q[1]) / d * push];
    p = p.map((q) => [q[0] + o[0], q[1] + o[1]]); mid[0] += o[0]; mid[1] += o[1]; far += push; if (n === 0) moved++; if (far > 11) break;
  }
  if (far > 11 || lapNear(mid).d < KEEP || pts.some((q) => inside(q, p))) { dropped++; continue; }
  if (inside(mid, [...cliff, ...valley]) && lapNear(mid).left && valley.slice(1).every((q, i) => dist(mid, segNear(mid, valley[i], q)) > 14)) { dropped++; continue; }   // the cliff got them
  if (taken.some((q) => dist(q, mid) < 3)) { dropped++; continue; } taken.push(mid.slice());
  const levels = +e.tags['building:levels'] || 0, h = +e.tags.height || { house: levels > 1 || A > 150 ? 5.6 : 3.7, shed: 2.6, barn: 4.4, hall: 7.5, flats: Math.max(3, levels) * 3, civic: Math.max(2, levels) * 3.4, eli: 17, hilase: 12, chateau: 9.5, school: Math.max(2, levels) * 3.6, parking: 9.5 }[kind];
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
  for (const g of rings) { if (!g || g.length < 4) continue; const p = ring(line(g), kind === 'crop' || kind === 'wood' ? 1.5 : 0.6); if (p.length > 2 && Math.abs(area(p)) > 12) areas.push([kind, p.flat().map((v) => Math.round(v))]); }
}
const ORDER = ['home', 'yard', 'crop', 'meadow', 'grass', 'park', 'scrub', 'wood', 'grave', 'dirt', 'play', 'paved', 'pitch', 'water', 'fountain']; areas.sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]));
const WAY = { secondary: 0, tertiary: 1, residential: 2, unclassified: 2, living_street: 3, pedestrian: 3, service: 4, track: 5, footway: 6, path: 6, cycleway: 6 };
const ways = [], names = {};
for (const e of els) { const k = WAY[e.tags.highway]; if (e.type !== 'way' || k == null || e.tags.area === 'yes') continue; ways.push([k, simplify(line(e.geometry), 0.4).flat().map((v) => +v.toFixed(1))]); }
const rows = els.filter((e) => e.tags.natural === 'tree_row' && e.geometry).map((e) => simplify(line(e.geometry), 1).flat().map((v) => Math.round(v)));

// ------------------------------------------------------------------ the aerial photo
const polys = (...kinds) => areas.filter((a) => kinds.includes(a[0])).map((a) => a[1].reduce((o, v, i) => (i % 2 ? o.at(-1).push(v) : o.push([v]), o), []));
const under = mask(photo, roofs, 1.7), notTree = mask(photo, polys('water', 'crop', 'pitch', 'paved'), 0); under.forEach((v, i) => { if (v) notTree[i] = 1; });
const woods = polys('wood'), trees = crowns(photo, notTree).filter((t) => !woods.some((q) => inside(t, q)) && lapNear(t).d > HW + 1).map(([x, z, r, k]) => [+x.toFixed(1), +z.toFixed(1), Math.round(r * 10), 'tsp'.indexOf(k)]);
inpaint(photo, under); const size = [save(photo, fileURLToPath(new URL('../assets/brezany.webp', import.meta.url)), 30), save(wide, fileURLToPath(new URL('../assets/brezany-far.webp', import.meta.url)), 40)];

// where the lap follows a street, its name goes on the signs
const streets = []; for (const m of marks) if (m.street && streets.at(-1)?.[0] !== m.street) streets.push([m.street, +(m.i * STEP / total).toFixed(4)]);
const spot = (lat, lon) => xz(lat, lon).map((v) => Math.round(v));
const data = {
  lap, streets, zones: ZONES, valley: valley.flat().map((v) => Math.round(v)), cliff: cliff.flat().map((v) => +v.toFixed(1)),
  dem: { ...DEM, h: H.map((h) => Math.round(h * 10)) },
  spots: { chapel: spot(49.96289, 14.45722), fountain: spot(49.96275, 14.45600), island1: spot(49.963375, 14.458159), island2: spot(49.96300, 14.45302) },
  buildings, areas, ways, trees, rows,
};
const head = `// Generated by tools/brezany-map.mjs. Do not edit.
// Map data (c) OpenStreetMap contributors, available under the Open Database License: https://www.openstreetmap.org/copyright
// Heights: EU-DEM v1.1, produced using Copernicus data and information funded by the European Union.
// Colours of roofs and places of trees: read from Ortofoto ČR, (c) ČÚZK, CC BY 4.0.
// Lengths are metres, x = east, z = south, origin ${LAT0} N ${LON0} E. Buildings are [kind, height, footprint, roofs, roof colour] in decimetres, trees are [x, z, crown radius in decimetres, kind].\n`;
mkdirSync(join(OUT, '..'), { recursive: true });
writeFileSync(OUT, `${head}export default {\n${Object.entries(data).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`).join('\n')}\n};\n`);
let tight = 1e9; for (let i = 0; i < N; i++) tight = Math.min(tight, radius(i));
console.log(`lap ${total.toFixed(0)} m, tightest bend ${tight.toFixed(1)} m, y ${Math.min(...ys).toFixed(1)}..${Math.max(...ys).toFixed(1)}`);
console.log(`${buildings.length} buildings (${moved} moved back, ${dropped} left out, ${buildings.filter((b) => b[3].length).length} pitched), ${areas.length} areas, ${ways.length} ways, ${trees.length} trees, ${(readFileSync(OUT).length / 1024).toFixed(0)} KB, photos ${size.map((v) => (v / 1024).toFixed(0)).join(' + ')} KB`);
