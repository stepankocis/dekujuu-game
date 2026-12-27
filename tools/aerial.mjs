// The aerial photo behind the Dolní Břežany map: download, read, clean up, save. Used by tools/brezany-map.mjs.
// Photo: Ortofoto ČR, (c) ČÚZK, CC BY 4.0, https://geoportal.cuzk.gov.cz/  Saving needs ImageMagick (`magick`).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { inflateSync } from 'node:zlib';

const SERVICE = 'https://ags.cuzk.cz/arcgis1/rest/services/ORTOFOTO/MapServer/export', HAZE = [16, 19, 30];

/** 8-bit RGB(A) PNG without interlacing -> { w, h, rgb } */
function readPng(buf) {
  let at = 8, w = 0, h = 0, ch = 3; const parts = [];
  while (at < buf.length) { const n = buf.readUInt32BE(at), type = buf.toString('latin1', at + 4, at + 8), d = buf.subarray(at + 8, at + 8 + n); if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); if (d[8] !== 8 || (d[9] !== 2 && d[9] !== 6) || d[12]) throw new Error('unexpected PNG format'); ch = d[9] === 6 ? 4 : 3; } else if (type === 'IDAT') parts.push(d); at += n + 12; }
  const raw = inflateSync(Buffer.concat(parts)), row = w * ch, out = new Uint8Array(row * h), rgb = ch === 3 ? out : new Uint8Array(w * h * 3);
  for (let y = 0, p = 0; y < h; y++) {
    const f = raw[p++], o = y * row, up = o - row;
    for (let i = 0; i < row; i++, p++) {
      const a = i >= ch ? out[o + i - ch] : 0, b = y ? out[up + i] : 0; let v = 0;
      if (f === 1) v = a; else if (f === 2) v = b; else if (f === 3) v = (a + b) >> 1; else if (f === 4) { const c = y && i >= ch ? out[up + i - ch] : 0, q = a + b - c, da = Math.abs(q - a), db = Math.abs(q - b), dc = Math.abs(q - c); v = da <= db && da <= dc ? a : db <= dc ? b : c; }
      out[o + i] = raw[p] + v;
    }
  }
  if (ch === 4) for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) rgb[i * 3 + k] = out[i * 4 + k];
  return { w, h, rgb };
}

/** Photo of `box` ({x0, z0, x1, z1} in map metres), `k` pixels per metre. `ll(x, z)` -> [lat, lon]. */
export async function aerial(name, box, k, ll, cache) {
  const file = cache && join(cache, name + '.png'); let buf;
  if (file && existsSync(file)) buf = readFileSync(file);
  else {
    const [n, w] = ll(box.x0, box.z0), [s, e] = ll(box.x1, box.z1), merc = (d) => Math.log(Math.tan(Math.PI / 4 + d * Math.PI / 360)), W = Math.round((box.x1 - box.x0) * k), H = Math.round(W * (merc(n) - merc(s)) / ((e - w) * Math.PI / 180)); // the shape the service has in mind, or it adds a margin
    const r = await fetch(`${SERVICE}?bbox=${[w, s, e, n].map((v) => v.toFixed(7))}&bboxSR=4326&imageSR=3857&size=${W},${H}&format=png24&f=image`, { headers: { 'User-Agent': 'osm-map-tool/1.0' } });
    if (!r.ok || !r.headers.get('content-type')?.includes('image')) throw new Error(`aerial photo: HTTP ${r.status}`);
    buf = Buffer.from(await r.arrayBuffer()); if (file) { mkdirSync(cache, { recursive: true }); writeFileSync(file, buf); }
  }
  const p = readPng(buf); for (let i = 0; i < p.rgb.length; i++) p.rgb[i] = Math.max(0, Math.min(255, (p.rgb[i] - HAZE[i % 3]) * 1.24)); // take the blue haze out
  const sx = p.w / (box.x1 - box.x0), sz = p.h / (box.z1 - box.z0);
  return { ...p, box, sx, sz, index: (x, z) => { const i = Math.floor((x - box.x0) * sx), j = Math.floor((z - box.z0) * sz); return i < 0 || j < 0 || i >= p.w || j >= p.h ? -1 : j * p.w + i; } };
}

/** 1 for every pixel inside one of the polygons, grown by `grow` metres. */
export function mask(p, polys, grow = 0) {
  const m = new Uint8Array(p.w * p.h), rx = grow * p.sx, rz = grow * p.sz;
  for (const poly of polys) {
    const q = poly.map(([x, z]) => [(x - p.box.x0) * p.sx, (z - p.box.z0) * p.sz]), y0 = Math.max(0, Math.floor(Math.min(...q.map((a) => a[1])) - rz)), y1 = Math.min(p.h - 1, Math.ceil(Math.max(...q.map((a) => a[1])) + rz));
    for (let y = y0; y <= y1; y++) for (const dy of grow ? [-rz, -rz / 2, 0, rz / 2, rz] : [0]) {   // a few shifted scan lines stand in for a true offset
      const v = y + 0.5 + dy, xs = [], g = grow ? rx * Math.sqrt(Math.max(0, 1 - (dy / rz) ** 2)) : 0; for (let i = 0, j = q.length - 1; i < q.length; j = i++) if ((q[i][1] > v) !== (q[j][1] > v)) xs.push((q[j][0] - q[i][0]) * (v - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]);
      xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) m.fill(1, y * p.w + Math.max(0, Math.round(xs[i] - g)), y * p.w + Math.min(p.w, Math.max(0, Math.round(xs[i + 1] + g))));
    }
  }
  return m;
}

/** Middle colour of the pixels well inside a footprint, or null. */
export function colourOf(p, poly, near) {
  const xs = poly.map((q) => q[0]), zs = poly.map((q) => q[1]), c = [[], [], []];
  for (const margin of [1.3, 0.5]) { for (let z = Math.min(...zs); z < Math.max(...zs); z += 0.45) for (let x = Math.min(...xs); x < Math.max(...xs); x += 0.45) { const i = p.index(x, z); if (i >= 0 && near([x, z], poly) > margin) for (let k = 0; k < 3; k++) c[k].push(p.rgb[i * 3 + k]); } if (c[0].length > 12) break; }
  return c[0].length < 4 ? null : c.map((l) => l.sort((a, b) => a - b)[l.length >> 1]);
}

/** Fill masked pixels smoothly from what is around them (pull-push over an image pyramid). */
export function inpaint(p, m) {
  let lv = { w: p.w, h: p.h, c: new Float32Array(p.w * p.h * 3), a: new Float32Array(p.w * p.h) }; for (let i = 0; i < m.length; i++) if (!m[i]) { lv.a[i] = 1; for (let k = 0; k < 3; k++) lv.c[i * 3 + k] = p.rgb[i * 3 + k]; }
  const all = [lv];
  while (Math.min(lv.w, lv.h) > 2) { const w = Math.ceil(lv.w / 2), h = Math.ceil(lv.h / 2), n = { w, h, c: new Float32Array(w * h * 3), a: new Float32Array(w * h) }; for (let y = 0; y < lv.h; y++) for (let x = 0; x < lv.w; x++) { const i = y * lv.w + x, j = (y >> 1) * w + (x >> 1), a = lv.a[i]; if (!a) continue; n.a[j] += a; for (let k = 0; k < 3; k++) n.c[j * 3 + k] += lv.c[i * 3 + k] * a; } for (let j = 0; j < w * h; j++) if (n.a[j]) { for (let k = 0; k < 3; k++) n.c[j * 3 + k] /= n.a[j]; n.a[j] = Math.min(1, n.a[j] / 4); } all.push(lv = n); }
  for (let l = all.length - 2; l >= 0; l--) {
    const hi = all[l], lo = all[l + 1]; for (let y = 0; y < hi.h; y++) for (let x = 0; x < hi.w; x++) {
      const i = y * hi.w + x, a = hi.a[i]; if (a >= 1) continue; const u = Math.max(0, Math.min(lo.w - 1.001, x / 2 - 0.25)), v = Math.max(0, Math.min(lo.h - 1.001, y / 2 - 0.25)), x0 = Math.floor(u), y0 = Math.floor(v), f = u - x0, g = v - y0, q = y0 * lo.w + x0, x1 = Math.min(1, lo.w - 1), y1 = lo.h > 1 ? lo.w : 0;
      for (let k = 0; k < 3; k++) { const s = (lo.c[q * 3 + k] * (1 - f) + lo.c[(q + x1) * 3 + k] * f) * (1 - g) + (lo.c[(q + y1) * 3 + k] * (1 - f) + lo.c[(q + y1 + x1) * 3 + k] * f) * g; hi.c[i * 3 + k] = hi.c[i * 3 + k] * a + s * (1 - a); } hi.a[i] = 1;
    }
  }
  let seed = 7; for (let i = 0; i < m.length; i++) if (m[i]) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; const n = (seed / 0x7fffffff - 0.5) * 14; for (let k = 0; k < 3; k++) p.rgb[i * 3 + k] = Math.max(0, Math.min(255, all[0].c[i * 3 + k] + n)); }
}

/** Tree crowns: dark green (or plum red) blobs outside `not`. -> [[x, z, crown radius, 't' | 's' | 'p'], ...] */
export function crowns(p, not) {
  const S = 2, w = Math.floor(p.w / S), h = Math.floor(p.h / S), W = w + 1, table = () => new Float64Array(W * (h + 1)), lum = new Float32Array(w * h), rgb = new Float32Array(w * h * 3), m = p.sx / S;
  const fill = (s, f) => { for (let y = 0; y < h; y++) { let run = 0; for (let x = 0; x < w; x++) { run += f(y * w + x); s[(y + 1) * W + x + 1] = s[y * W + x + 1] + run; } } return s; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let n = 0; const o = y * w + x; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const k = (y * S + j) * p.w + x * S + i; for (let c = 0; c < 3; c++) rgb[o * 3 + c] += p.rgb[k * 3 + c] / S / S; n += not[k]; } lum[o] = n * 2 >= S * S ? -1 : rgb[o * 3] * 0.3 + rgb[o * 3 + 1] * 0.59 + rgb[o * 3 + 2] * 0.11; }
  const box = (s, x, y, r) => { const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1); return (s[y1 * (w + 1) + x1] - s[y0 * (w + 1) + x1] - s[y1 * (w + 1) + x0] + s[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0)); };
  // leaves and their shadows make crowns rough, lawns are smooth
  const s1 = fill(table(), (i) => Math.max(0, lum[i])), s2 = fill(table(), (i) => Math.max(0, lum[i]) ** 2), rough = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rough[y * w + x] = Math.sqrt(Math.max(0, box(s2, x, y, 2) - box(s1, x, y, 2) ** 2));
  const sum = [fill(table(), (i) => { const l = lum[i], r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2]; return l >= 0 && (l < 28 || (g > r + 3 && g > b + 2 && (l < 66 || (l < 108 && rough[i] > 8.5)))) ? 1 : 0; }), fill(table(), (i) => { const l = lum[i], r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2]; return l >= 0 && l < 80 && r > 36 && r > g + 3 && r > b + 2 && r < g * 1.6 ? 1 : 0; })];
  const out = [], cell = new Map(), C = 8;
  for (const [R, need] of [[5, 0.86], [4, 0.84], [3, 0.82], [2.2, 0.8], [1.5, 0.8]]) {
    const r = Math.max(1, Math.round(R * 0.8 * m)), found = [];
    for (let y = r; y < h - r; y += 2) for (let x = r; x < w - r; x += 2) for (const k of [0, 1]) { const d = box(sum[k], x, y, r); if (d > need) found.push([d, x, y, k]); }
    found.sort((a, b) => b[0] - a[0] || (a[1] * 7919 + a[2] * 104729) % 1009 - (b[1] * 7919 + b[2] * 104729) % 1009);
    for (const [, x, y, k] of found) {
      const X = p.box.x0 + (x + 0.5) * S / p.sx, Z = p.box.z0 + (y + 0.5) * S / p.sz, ci = Math.floor(X / C), cj = Math.floor(Z / C); let ok = true;
      for (let a = -1; ok && a <= 1; a++) for (let b = -1; ok && b <= 1; b++) for (const t of cell.get(`${ci + a},${cj + b}`) || []) if (Math.hypot(t[0] - X, t[1] - Z) < (t[2] + R) * 0.86) { ok = false; break; }
      if (!ok) continue; let l = 0, n = 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { l += lum[(y + j) * w + x + i]; n++; }
      const t = [X, Z, R, k ? 'p' : l / n < 40 ? 's' : 't']; out.push(t); const key = `${ci},${cj}`; if (!cell.has(key)) cell.set(key, []); cell.get(key).push(t);
    }
  }
  return out;
}

export function save(p, file, quality) {
  mkdirSync(dirname(file), { recursive: true }); execFileSync('magick', ['ppm:-', '-quality', String(quality), '-define', 'webp:method=6', file], { input: Buffer.concat([Buffer.from(`P6\n${p.w} ${p.h}\n255\n`), p.rgb]) });
  return readFileSync(file).length;
}
