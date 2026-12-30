// Painted textures for the towns. Like everywhere in the game: canvases, no downloads.
import * as THREE from 'three';
import { rng } from '../util.js';
import { litMaterial } from '../materials.js';
import { SUN_DIR } from '../env.js';

const SUN = SUN_DIR.toArray().map((v) => v.toFixed(5));

const FONT = '"Arial Narrow", "Roboto Condensed", Arial, sans-serif', FAT = 'Impact, "Arial Black", sans-serif';
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const grain = (g, S, n, r, dark, light, w = 3, h = 5) => { for (let i = 0; i < n; i++) { g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${r() * dark})` : `rgba(255,255,255,${r() * light})`; g.fillRect(r() * S, r() * S, 1 + r() * w, 1 + r() * h); } };

/** Layers of the texture array. */
export const L = { house: 0, office: 1, glass: 2, hall: 3, tiles: 4, plain: 5, planks: 6, bits: 7, hedge: 8, stone: 9, panel: 10, mall: 11, mallOld: 12 };
/** Pieces of the `bits` layer: [u0, v0, u1, v1] */
export const BITS = { door: [0, 0.5, 0.25, 1], garage: [0.25, 0.5, 0.75, 1], shop: [0, 0, 1, 0.5], clock: [0.75, 0.75, 1, 1] };

/** Layers whose picture has depth: windows set back into the wall, glass that mirrors the sky. */
const DEEP = [L.house, L.office, L.glass, L.hall, L.bits, L.panel, L.mall, L.mallOld];

/**
 * All walls and roofs, painted. Two arrays of the same size:
 *   map    rgb is multiplied with the wall colour where alpha is 0 and shown as it is where alpha is 1 (glass, frames)
 *   relief r = how much of a mirror it is, g = how far it stands out: 1 the wall, 0 the back of the deepest recess
 * `res`: pixels per layer side; everything is drawn in units of 512.
 */
export function townTexture(res = 1024) {
  const S = 512, N = 13, Z = res / S, B = res * res * 4, data = new Uint8Array(B * N), deep = new Uint8Array(res * res * 2 * N);
  const sheet = (fill) => { const [c, g] = canvas(res, res); c.getContext('2d', { willReadFrequently: true }); g.fillStyle = fill; g.fillRect(0, 0, res, res); g.scale(Z, Z); return g; };
  let mask, rel;                                                     // of the layer being painted
  const own = (x, y, w, h) => { mask.fillStyle = '#fff'; mask.fillRect(x, y, w, h); }, at = (x, y, w, h, out, shine = 0) => { rel.fillStyle = `rgb(${shine * 255 | 0},${out * 255 | 0},0)`; rel.fillRect(x, y, w, h); };
  const layer = (k, f) => {
    const g = sheet('#fff'), r = rng(300 + k); mask = sheet('#000'); rel = sheet('rgb(0,255,0)'); f(g, r, own); if (!DEEP.includes(k)) rel = sheet('rgb(0,255,0)');
    const a = g.getImageData(0, 0, res, res).data, b = mask.getImageData(0, 0, res, res).data, e = rel.getImageData(0, 0, res, res).data, row = res * 4;
    for (let y = 0; y < res; y++) { let i = y * row, d = k * B + (res - 1 - y) * row, q = (k * res + res - 1 - y) * res * 2; for (let x = 0; x < res; x++, i += 4, d += 4, q += 2) { data[d] = a[i]; data[d + 1] = a[i + 1]; data[d + 2] = a[i + 2]; data[d + 3] = b[i]; deep[q] = e[i]; deep[q + 1] = e[i + 1]; } }
  };
  /** A sheet of glass with a room behind it: dim light, sometimes curtains, a blind, a lamp or a plant. */
  const pane = (g, x, y, w, h, r, back = 0.1) => {
    const q = g.createLinearGradient(x, y, x, y + h); q.addColorStop(0, '#59676f'); q.addColorStop(0.5, '#2f3a42'); q.addColorStop(1, '#1d252b'); g.fillStyle = q; g.fillRect(x, y, w, h); const t = r();
    if (t < 0.2) { for (const [a, b] of [[0, 0.24], [0.76, 1]]) for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(${i % 2 ? '236,230,216' : '205,197,180'},.85)`; g.fillRect(x + w * (a + (b - a) * i / 6), y, w * (b - a) / 6 + 0.5, h); } }
    else if (t < 0.42) { const d = h * (0.15 + r() * 0.6); for (let v = 0; v < d; v += 4) { g.fillStyle = v / 4 % 2 ? 'rgba(226,224,216,.92)' : 'rgba(190,188,180,.92)'; g.fillRect(x, y + v, w, 4.2); } }
    else if (t < 0.52) { g.fillStyle = 'rgba(232,226,212,.5)'; g.fillRect(x, y, w, h * 0.7); }
    else if (t < 0.6) { g.fillStyle = '#4e6a37'; for (let i = 0; i < 9; i++) { g.beginPath(); g.ellipse(x + w * (0.2 + r() * 0.6), y + h * (0.86 - r() * 0.2), 5, 9, r() * 3, 0, 7); g.fill(); } }
    else if (t < 0.66) { g.fillStyle = 'rgba(255,216,150,.5)'; g.fillRect(x, y, w, h); }
    const c = g.createLinearGradient(0, y, 0, y + h * 0.2); c.addColorStop(0, 'rgba(0,0,0,.5)'); c.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = c; g.fillRect(x, y, w, h * 0.2); own(x, y, w, h); at(x, y, w, h, back, 1);
  };
  const bar = (g, x, y, w, h, col, out = 0.22) => { g.fillStyle = col; g.fillRect(x, y, w, h); own(x, y, w, h); at(x, y, w, h, out); };
  /** A window in its opening. cuts: where the uprights are, 0..1 of the width; `sash`: height of the cross bar, 0..1. */
  const window = (g, x, y, w, h, r, { col = '#f3f2ec', cuts = [0.5], sash = 0, f = 4.5, back } = {}) => { bar(g, x, y, w, h, col); pane(g, x + f, y + f, w - 2 * f, h - 2 * f, r, back); for (const u of cuts) bar(g, x + w * u - f * 0.55, y, f * 1.1, h, col); if (sash) bar(g, x, y + h * sash, w, f * 0.9, col); g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 0.8; g.strokeRect(x + f, y + f, w - 2 * f, h - 2 * f); };
  const sill = (g, x, y, w, col = '#a9a69e') => { bar(g, x - 5, y, w + 10, 5, col, 1); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x - 5, y + 5, w + 10, 3); };
  /** Rain has run down here for years. */
  const runs = (g, r, x, y, w, h, n, a = 0.09) => { for (let i = 0; i < n; i++) { const q = x + r() * w, l = h * (0.3 + r() * 0.7), c = g.createLinearGradient(0, y, 0, y + l); c.addColorStop(0, `rgba(60,52,40,${a * (0.4 + r())})`); c.addColorStop(1, 'rgba(60,52,40,0)'); g.fillStyle = c; g.fillRect(q, y, 1 + r() * 3.5, l); } };
  const stucco = (g, r) => { g.fillStyle = '#efefef'; g.fillRect(0, 0, S, S); for (let i = 0; i < 26; i++) { const x = r() * S, y = r() * S, q = 30 + r() * 90; for (const o of [-S, 0, S]) { const c = g.createRadialGradient(x + o, y, 0, x + o, y, q); const k = r() < 0.6 ? '0,0,0' : '255,255,255'; c.addColorStop(0, `rgba(${k},.05)`); c.addColorStop(1, `rgba(${k},0)`); g.fillStyle = c; g.fillRect(x + o - q, y - q, q * 2, q * 2); } } grain(g, S, 9000, r, 0.07, 0.16, 1.4, 1.8); };

  layer(L.house, (g, r) => { // 4 bays x 2 floors, windows in a raised surround
    stucco(g, r);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
      const wide = (i + j * 3) % 4 === 1, w = wide ? 80 : 56, h = 96, x = i * 128 + 64 - w / 2, y = j * 256 + 74; runs(g, r, x - 8, y + h + 12, w + 16, 80, 7);
      g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(x - 9, y - 7, w + 21, h + 22); g.fillStyle = '#fbfaf6'; g.fillRect(x - 11, y - 11, w + 22, h + 21); g.fillStyle = 'rgba(0,0,0,.07)'; g.fillRect(x - 2, y - 2, w + 4, h + 4); window(g, x, y, w, h, r, { cuts: wide ? [0.33, 0.67] : [0.5], sash: r() < 0.5 ? 0.3 : 0 }); sill(g, x, y + h, w);
    }
    g.fillStyle = 'rgba(0,0,0,.09)'; g.fillRect(0, 250, S, 2); g.fillRect(0, 506, S, 2);
  });
  layer(L.office, (g, r) => { // flats and offices: wide windows with dark frames, every other bay a balcony door behind a glass rail
    stucco(g, r); for (let j = 0; j < 2; j++) { g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(0, j * 256 + 251, S, 3); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(0, j * 256 + 254, S, 2); at(0, j * 256 + 251, S, 3, 0.8); }
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
      const door = (i + j) % 2, x = i * 128 + 12, y = j * 256 + (door ? 46 : 64), w = 104, h = door ? 196 : 116, F = '#3a4045'; runs(g, r, x, y + h + 6, w, 60, door ? 0 : 6);
      window(g, x, y, w, h, r, { col: F, cuts: door ? [0.36, 0.68] : [0.62], f: 5, back: door ? 0 : 0.1 }); if (!door) sill(g, x, y + h, w, '#8d9194');
      if (door) { const t = y + h * 0.52; g.fillStyle = 'rgba(206,220,226,.62)'; g.fillRect(x - 7, t, w + 14, h * 0.46); own(x - 7, t, w + 14, h * 0.46); at(x - 7, t, w + 14, h * 0.46, 0.95, 0.75); for (const u of [0, 0.5, 1]) bar(g, x - 8 + (w + 13) * u, t - 3, 3, h * 0.48, '#6a7277', 1); bar(g, x - 9, t - 5, w + 18, 4, '#6a7277', 1); }
    }
  });
  layer(L.glass, (g, r) => { // white panels, long ribbons of glass
    g.fillStyle = '#f2f4f5'; g.fillRect(0, 0, S, S); grain(g, S, 1500, r, 0.03, 0.1, 1.5, 1.5); g.fillStyle = 'rgba(0,0,0,.16)'; for (let i = 0; i < 8; i++) g.fillRect(i * 64, 0, 1.2, S); for (let j = 0; j < 2; j++) for (const y of [34, 226]) g.fillRect(0, j * 256 + y, S, 1.2);
    for (let j = 0; j < 2; j++) { const y = j * 256 + 68, h = 136; bar(g, 0, y - 3, S, h + 6, '#c9ced1', 0.5); for (let i = 0; i < 16; i++) pane(g, i * 32 + 1.5, y, 29, h, r, 0.3); for (let i = 0; i < 4; i++) bar(g, i * 128 - 4, y - 3, 9, h + 6, '#eef0f1', 0.9); sill(g, 5, y + h, S - 10, '#aeb4b8'); }
  });
  layer(L.hall, (g, r) => { // ribbed metal sheet with a band of windows under the eaves
    for (let i = 0; i < 32; i++) { const x = i * 16, q = g.createLinearGradient(x, 0, x + 16, 0); q.addColorStop(0, '#b4b4b4'); q.addColorStop(0.2, '#fff'); q.addColorStop(0.55, '#ececec'); q.addColorStop(0.72, '#a2a2a2'); q.addColorStop(1, '#c4c4c4'); g.fillStyle = q; g.fillRect(x, 0, 16, S); at(x + 10, 0, 6, S, 0.72); }
    for (const y of [150, 330]) { g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(0, y, S, 1.5); for (let i = 0; i < 32; i++) { g.fillStyle = 'rgba(40,40,40,.5)'; g.fillRect(i * 16 + 5, y + 4, 1.6, 1.6); } } runs(g, r, 0, 0, S, 300, 60, 0.12); runs(g, r, 0, 112, S, 120, 40, 0.1);
    for (let i = 0; i < 4; i++) window(g, i * 128 + 8, 58, 112, 48, r, { col: '#e4e7e8', cuts: [0.25, 0.5, 0.75], f: 3.5 });
  });
  layer(L.tiles, (g, r) => { // rows of beaver-tail tiles, each a little different, moss in the shade
    g.fillStyle = '#8f8f8f'; g.fillRect(0, 0, S, S); const w = 32, h = 32;
    for (let j = 16; j >= -1; j--) for (let i = -1; i < 17; i++) { const q = rng(900 + ((j + 16) % 16) * 40 + ((i + 16) % 16)), x = i * w + (((j % 2) + 2) % 2 ? w / 2 : 0), y = j * h, k = 176 + q() * 78, t = q() * 14, c = g.createLinearGradient(0, y, 0, y + h * 1.1); c.addColorStop(0, `rgb(${k * 0.72 | 0},${(k - t) * 0.72 | 0},${(k - t) * 0.72 | 0})`); c.addColorStop(0.35, `rgb(${k | 0},${k - t | 0},${k - t | 0})`); c.addColorStop(1, `rgb(${Math.min(255, k * 1.08) | 0},${Math.min(255, (k - t) * 1.06) | 0},${Math.min(255, (k - t) * 1.04) | 0})`);
      g.beginPath(); g.moveTo(x + 0.8, y - 4); g.lineTo(x + w - 0.8, y - 4); g.lineTo(x + w - 0.8, y + h * 0.62); g.quadraticCurveTo(x + w / 2, y + h * 1.22, x + 0.8, y + h * 0.62); g.fillStyle = 'rgba(0,0,0,.4)'; g.save(); g.translate(0, 3); g.fill(); g.restore(); g.fillStyle = c; g.fill(); g.strokeStyle = 'rgba(0,0,0,.42)'; g.lineWidth = 1.2; g.stroke(); }
    for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(84,96,48,${r() * 0.16})`; g.beginPath(); g.arc(r() * S, r() * S, 4 + r() * 22, 0, 7); g.fill(); } grain(g, S, 5000, r, 0.1, 0.1, 1.5, 1.5);
  });
  layer(L.plain, (g, r) => { stucco(g, r); runs(g, r, 0, 0, S, S, 24, 0.05); });
  layer(L.planks, (g, r) => { for (let i = 0; i < 12; i++) { const x = i * S / 12, w = S / 12, k = 195 + r() * 60 | 0; g.fillStyle = `rgb(${k},${k},${k})`; g.fillRect(x, 0, w, S); for (let q = 0; q < 46; q++) { g.fillStyle = `rgba(0,0,0,${r() * 0.13})`; g.fillRect(x + 4 + r() * (w - 6), r() * S, 0.8 + r(), 40 + r() * 200); } const y = r() * S; g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 1; for (let q = 1; q < 4; q++) { g.beginPath(); g.ellipse(x + w * 0.55, y, q * 2, q * 5, 0, 0, 7); g.stroke(); } g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x, 0, 2.5, S); g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(x + 2.5, 0, 1.2, S); } });
  layer(L.bits, (g, r) => {
    own(0, 0, S, S); g.fillStyle = '#efece4'; g.fillRect(0, 0, 128, 256); g.fillStyle = '#5d4029'; g.fillRect(8, 8, 112, 248); at(8, 8, 112, 248, 0.35); g.fillStyle = '#80593a'; g.fillRect(14, 14, 100, 242); for (const [x, y, w, h] of [[22, 124, 38, 108], [68, 124, 38, 108]]) { g.fillStyle = '#4c331f'; g.fillRect(x, y, w, h); g.fillStyle = '#75502f'; g.fillRect(x + 3, y + 4, w - 5, h - 6); at(x, y, w, h, 0.25); } pane(g, 22, 24, 84, 84, () => 0.9, 0.2); bar(g, 62, 24, 4, 84, '#80593a', 0.35); g.fillStyle = '#e8c860'; g.fillRect(101, 134, 5, 22);
    g.fillStyle = '#d9d7d0'; g.fillRect(128, 0, 256, 256); at(128, 0, 256, 256, 0.45); for (let j = 0; j < 6; j++) { g.fillStyle = 'rgba(0,0,0,.34)'; g.fillRect(128, j * 43, 256, 3); g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(128, j * 43 + 3, 256, 2); g.fillStyle = 'rgba(0,0,0,.07)'; for (let i = 0; i < 4; i++) g.fillRect(140 + i * 62, j * 43 + 10, 48, 26); } bar(g, 244, 130, 24, 5, '#54585c', 0.6);
    g.fillStyle = '#f4f1e4'; g.fillRect(384, 0, 128, 128); g.beginPath(); g.arc(448, 64, 56, 0, 7); g.lineWidth = 7; g.strokeStyle = '#2c2a28'; g.stroke(); for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; g.lineWidth = 6; g.beginPath(); g.moveTo(448 + Math.sin(a) * 40, 64 - Math.cos(a) * 40); g.lineTo(448 + Math.sin(a) * 50, 64 - Math.cos(a) * 50); g.stroke(); } g.beginPath(); g.moveTo(448, 24); g.lineTo(448, 64); g.lineTo(474, 80); g.stroke();
    g.fillStyle = '#3b322b'; g.fillRect(0, 256, S, 256); // shop window: goods on shelves, a lit ceiling, a striped awning
    for (let i = 0; i < 4; i++) { const x = i * 128 + 7, door = i === 2, h = door ? 224 : 184; pane(g, x, 286, 114, h, () => 0.95, 0.05); const q = g.createLinearGradient(0, 286, 0, 286 + h); q.addColorStop(0, 'rgba(255,226,164,.75)'); q.addColorStop(0.5, 'rgba(255,208,140,.3)'); q.addColorStop(1, 'rgba(255,208,140,.12)'); g.fillStyle = q; g.fillRect(x, 286, 114, h); if (!door) for (const y of [390, 466]) { for (let k = 0; k < 12; k++) { const w = 6 + r() * 3, t = 14 + r() * 34; g.fillStyle = `hsl(${r() * 360},${40 + r() * 30}%,${36 + r() * 34}%)`; g.fillRect(x + 3 + k * 9.2, y - t, w, t); } g.fillStyle = '#7c6248'; g.fillRect(x, y, 114, 4); } bar(g, x + 55, 286, 4, h, '#efe6d2', 0.3); if (door) bar(g, x + 62, 400, 4, 40, '#c9ccd0', 0.4); }
    for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#f6f1e2' : '#b7352c'; g.fillRect(i * 32, 256, 32, 30); g.beginPath(); g.arc(i * 32 + 16, 286, 16, 0, Math.PI); g.fill(); } at(0, 256, S, 38, 1);
  });
  layer(L.hedge, (g, r) => { g.fillStyle = '#77776a'; g.fillRect(0, 0, S, S); for (let i = 0; i < 9000; i++) { const k = 120 + r() * 135 * Math.min(1, 0.3 + i / 7000) | 0, x = r() * S, y = r() * S, a = r() * 3, p = 3.5 + r() * 4, q = 2 + r() * 2; g.fillStyle = `rgb(${k * 0.97 | 0},${k},${k * 0.8 | 0})`; for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) { if (x + ox < -9 || x + ox > S + 9 || y + oy < -9 || y + oy > S + 9) continue; g.beginPath(); g.ellipse(x + ox, y + oy, p, q, a, 0, 7); g.fill(); } } });
  layer(L.stone, (g, r) => { // rubble wall
    g.fillStyle = '#6f6a60'; g.fillRect(0, 0, S, S); for (let j = 0; j < 9; j++) { let x = 0; const y = j * S / 9, h = S / 9; while (x < S - 1) { let w = 40 + r() * 70; if (S - x - w < 40) w = S - x; const k = 150 + r() * 95, c = g.createLinearGradient(0, y, 0, y + h); c.addColorStop(0, `rgb(${Math.min(255, k * 1.12) | 0},${Math.min(255, k * 1.09) | 0},${k | 0})`); c.addColorStop(1, `rgb(${k * 0.78 | 0},${k * 0.76 | 0},${k * 0.68 | 0})`); g.fillStyle = c; g.beginPath(); g.roundRect(x + 2, y + 2, w - 4, h - 4, 6 + r() * 6); g.fill(); x += w; } } grain(g, S, 12000, r, 0.2, 0.18, 1.6, 1.6);
  });
  layer(L.panel, (g, r) => { // prefabricated blocks, 4 bays x 2 floors: seams, wide windows, a loggia in every fourth bay
    stucco(g, r); for (let j = 0; j < 2; j++) { g.fillStyle = 'rgba(0,0,0,.34)'; g.fillRect(0, j * 256 + 252, S, 3); at(0, j * 256 + 252, S, 3, 0.75); } for (let i = 0; i < 4; i++) { g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(i * 128, 0, 2.2, S); at(i * 128, 0, 2.2, S, 0.75); runs(g, r, i * 128 - 5, 0, 12, S, 5, 0.12); }
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
      const x0 = i * 128, y0 = j * 256;
      if (i === 2) { // loggia: deep shade behind a coloured rail
        const q = g.createLinearGradient(0, y0 + 16, 0, y0 + 150); q.addColorStop(0, '#26292c'); q.addColorStop(1, '#5c6064'); g.fillStyle = q; g.fillRect(x0 + 6, y0 + 16, 116, 228); own(x0 + 6, y0 + 16, 116, 132); at(x0 + 6, y0 + 16, 116, 228, 0); pane(g, x0 + 16, y0 + 38, 52, 150, r, 0); bar(g, x0 + 40, y0 + 38, 3.5, 150, '#dcdcd6', 0); pane(g, x0 + 76, y0 + 38, 38, 80, r, 0);
        if (r() < 0.6) { const c = ['#c8553d', '#e3c44c', '#4f7fae', '#e9e6dc'][r() * 4 | 0]; for (let k = 0; k < 4; k++) { g.fillStyle = k % 2 ? c : '#ecebe4'; g.fillRect(x0 + 14 + k * 24, y0 + 112, 20, 36 + r() * 6); } } // washing
        g.fillStyle = '#e4e4e2'; g.fillRect(x0 + 4, y0 + 148, 120, 94); mask.fillStyle = '#000'; mask.fillRect(x0 + 4, y0 + 148, 120, 94); at(x0 + 4, y0 + 148, 120, 94, 1); g.fillStyle = 'rgba(0,0,0,.15)'; for (let k = 1; k < 12; k++) g.fillRect(x0 + 4 + k * 10, y0 + 152, 1.4, 88); bar(g, x0 + 3, y0 + 145, 122, 4, '#9aa0a3', 1); runs(g, r, x0 + 4, y0 + 150, 120, 80, 9, 0.12); continue;
      }
      const w = i === 1 ? 94 : 74, x = x0 + 65 - w / 2, y = y0 + 62, h = 110; runs(g, r, x, y + h + 6, w, 72, 8, 0.11); window(g, x, y, w, h, r, { cuts: i === 1 ? [0.34, 0.67] : [0.5], sash: r() < 0.25 ? 0.28 : 0 }); sill(g, x, y + h, w);
    }
  });
  // a shopping centre, one tile is the full height of the wall. Its colours are its own: nothing here is tinted by the wall colour
  const sandstone = (g, r, y0) => { g.fillStyle = '#5a4329'; g.fillRect(0, y0, S, S - y0); for (let y = y0; y < S; y += 5) for (let x = -r() * 20; x < S;) { const w = 9 + r() * 24, k = r.range(0.66, 1.12), t = r() * 0.12; g.fillStyle = `rgb(${190 * k | 0},${150 * k * (1 + t) | 0},${100 * k * (1 + t) | 0})`; g.fillRect(x + 0.6, y + 0.6, w - 1, 4.1); g.fillStyle = 'rgba(255,240,210,.18)'; g.fillRect(x + 0.6, y + 0.6, w - 1, 0.9); if (r() < 0.3) at(x, y, w, 5, 0.86); x += w; } };
  layer(L.mall, (g, r) => {
    own(0, 0, S, S); const GREY = ['#53565b', '#75787d', '#45484d', '#8a8d91', '#5d6065']; for (let i = 0, y = 0; y < 300; i++) { const h = 9 + r() * 15; g.fillStyle = GREY[i % 5]; g.fillRect(0, y, S, h + 1); g.fillStyle = 'rgba(255,255,255,.16)'; g.fillRect(0, y, S, 1); at(0, y, S, 1.6, 0.8); y += h; } g.fillStyle = 'rgba(0,0,0,.25)'; for (let x = 0; x < S; x += 64) g.fillRect(x, 0, 1.2, 300);
    bar(g, 40, 92, 290, 94, '#cfc5ae', 1); for (let k = 0; k < 6; k++) pane(g, 49 + k * 45.6, 101, 43.4, 76, () => 0.9, 0.1); bar(g, 49, 136, 272, 2, '#6a655a', 0.2);
    sandstone(g, r, 300); for (const y of [298, 366, 436]) { bar(g, 0, y, S, 8, '#3f4246', 1); g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(0, y + 8, S, 4); }
    for (const x of [16, 272]) { bar(g, x, 446, 214, 66, '#2b2f33', 0.5); for (let k = 0; k < 4; k++) { pane(g, x + 5 + k * 52, 451, 48, 61, () => 0.9, 0.15); const q = g.createLinearGradient(0, 451, 0, 500); q.addColorStop(0, 'rgba(255,214,140,.85)'); q.addColorStop(1, 'rgba(255,190,110,.1)'); g.fillStyle = q; g.fillRect(x + 5 + k * 52, 451, 48, 49); } }
  });
  layer(L.mallOld, (g, r) => {
    own(0, 0, S, S); g.fillStyle = '#e0e3e4'; g.fillRect(0, 0, S, 250); for (let j = 0; j < 10; j++) for (let i = 0; i < 8; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${r() * 0.05})`; g.fillRect(i * 64, j * 25, 64, 25); } g.fillStyle = 'rgba(50,60,70,.35)'; for (let y = 0; y < 250; y += 25) g.fillRect(0, y, S, 1); for (let x = 0; x < S; x += 64) g.fillRect(x, 0, 1, 250); runs(g, r, 0, 92, S, 90, 40, 0.07);
    bar(g, 0, 57, S, 36, '#c4c9cc', 0.7); for (let x = 1; x < S; x += 32) pane(g, x, 60, 30, 30, () => 0.9, 0.3); ['#c81f6d', '#1f5fae', '#e8c51c', '#2c2f33', '#d2452b', '#2f8f5a'].forEach((k, i) => { bar(g, 24 + i * 80, 172, 66, 40, k, 1); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(24 + i * 80, 212, 66, 4); g.fillStyle = 'rgba(255,255,255,.88)'; g.fillRect(34 + i * 80, 187, 46 - (i % 3) * 8, 9); });
    sandstone(g, r, 250); for (const y of [246, 336, 424]) { bar(g, 0, y, S, 9, '#d9d6cc', 1); g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(0, y + 9, S, 4); }
  });
  const array = (d, format, srgb) => { const t = new THREE.DataArrayTexture(d, res, res, N); t.format = format; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t; };
  const map = array(data, THREE.RGBAFormat, true), relief = array(deep, THREE.RGFormat, false); return { map, relief, dispose() { map.dispose(); relief.dispose(); } };
}

/**
 * Everything built by people: walls, roofs, fences, cars. The layer number travels in aInfo.
 * `fine` 0/1: windows really set back (a short march along the view ray, near walls only) and shaded by the wall above them. Glass mirrors the sky either way.
 */
export function townMaterial(tex) {
  const fine = { value: 1 }, m = litMaterial({}, { key: 'town', head: `uniform sampler2DArray uTown, uRelief; uniform float uFine; varying vec3 vTown; varying vec3 vFace; float gMirror; vec3 gBounce;`, body: /* glsl */`{
    float lay = floor(vTown.z + .5); vec3 at = vec3(vTown.xy, lay); vec2 gx = dFdx(vTown.xy), gy = dFdy(vTown.xy); float shade = 1.; gMirror = 0.;
    vec3 N = normalize(vFace), E = cameraPosition - vWp; float dist = length(E); E /= dist;
    #define DEEP (lay < 3.5 || lay > 6.5 && lay < 7.5 || lay > 9.5)
    bool up = abs(N.y) < .5;
    if (uFine > .5 && up && dist < 90. && DEEP) {
      vec3 px = dFdx(vWp), py = dFdy(vWp); float det = gx.x*gy.y - gy.x*gx.y;
      if (abs(det) > 1e-9) {
        vec3 T = (px*gy.y - py*gx.y)/det, B = (py*gx.x - px*gy.x)/det; float tt = dot(T,T), bb = dot(B,B), k = 1. - smoothstep(60., 90., dist);  // metres per tile
        float D = (lay > 9.5 && lay < 10.5 ? .55 : .30)*k; vec2 go = -vec2(dot(E,T)/tt, dot(E,B)/bb)/max(dot(E,N), .16)*D/7., s = at.xy; float h = 0., g = textureGrad(uRelief, at, gx, gy).g, was = g;
        for (int i = 0; i < 7; i++) { if (1. - g <= h + .02) break; was = g; h += 1./7.; s += go; g = textureGrad(uRelief, vec3(s, lay), gx, gy).g; }
        if (was < g - .12) shade *= .62;                                                     // looking at the side of the opening
        at.xy = s; vec3 S = vec3(${SUN.join(',')}); float sun = dot(S,N); vec2 to = vec2(dot(S,T)/tt, dot(S,B)/bb)*D/max(sun, .25);
        float over = max(textureGrad(uRelief, vec3(s + to*(1. - g)*.5, lay), gx, gy).g, textureGrad(uRelief, vec3(s + to*(1. - g), lay), gx, gy).g);
        shade *= 1. - .5*smoothstep(.1, .45, over - g)*k;                                    // the wall above throws its shadow in
      }
    }
    vec4 f = textureGrad(uTown, at, gx, gy);
    if (up && (lay < 1.5 || lay > 9.5 && lay < 10.5)) { vec2 c = floor(at.xy*vec2(4., 2.)); float w = h21(c*1.31 + 5.), glass = textureGrad(uRelief, at, gx, gy).r; f.rgb = mix(f.rgb, w < .5 ? vec3(.035,.05,.06) : f.rgb*mix(vec3(1.1,1.,.86), vec3(.86,.95,1.05), fract(w*7.)), glass); }   // no two homes alike
    diffuseColor.rgb = mix(diffuseColor.rgb*f.rgb, f.rgb, f.a);
    if (up && lay != 8.) { float big = vn(vWp.xz*.11 + vWp.y*.07)*.6 + vn(vec2(vWp.x + vWp.z, vWp.y*.35)*.9)*.4; diffuseColor.rgb *= .9 + .17*big; }
    if (up && DEEP) {
      if (lay != 7.) diffuseColor.rgb *= mix(vec3(.72,.70,.66), vec3(1.), smoothstep(-.02, .16, vTown.y));      // splashed by rain near the ground
      gMirror = textureGrad(uRelief, at, gx, gy).r*shade;
      if (gMirror > .01) { // sky and clouds above, roofs and trees below; every pane hangs a little differently
        vec2 c = floor(vTown.xy*8.); vec3 n = normalize(N + (vec3(h21(c), h21(c + 7.3), h21(c + 3.1)) - .5)*.07), R = reflect(-E, n); float y = R.y + .03;
        float cl = smoothstep(.45, .8, vn(R.xz/(max(y, .02) + .25)*2.2)*.65 + vn(R.xz/(max(y, .02) + .25)*5.)*.35);
        vec3 sky = mix(vec3(.70,.78,.80), vec3(.26,.46,.68), smoothstep(0., .55, y)); sky = mix(sky, vec3(.92,.94,.94), cl*.6);
        float roofs = .05 + .07*vn(R.xz*9.) + .05*vn(R.xz*31.); sky = mix(vec3(.12,.15,.10), sky, smoothstep(roofs - .015, roofs + .015, R.y));
        float fr = pow(1. - clamp(dot(E, n), 0., 1.), 4.); gBounce = sky; gMirror *= .16 + .74*fr; diffuseColor.rgb *= 1. - gMirror;
      }
    }
    diffuseColor.rgb *= shade; }` });
  const lit = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => {
    lit(sh); Object.assign(sh.uniforms, { uTown: { value: tex.map }, uRelief: { value: tex.relief }, uFine: fine });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aInfo; varying vec3 vTown; varying vec3 vFace;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTown = vec3(uv, aInfo); vFace = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight += gBounce*gMirror*min(1., hemisphereLights[0].skyColor.g);\n#include <opaque_fragment>').replace('void main() {', 'void main() { gBounce = vec3(0.);');
  };
  m.setFine = (on) => { fine.value = on ? 1 : 0; }; return m;
}

/** Road surfaces, u across the road, v along it. street: Pražská and 5. května, lane: the back streets, worn and without lines, road: with edge lines, dirt: the field track. */
export function streetTexture(kind) {
  const W = 1024, H = 1024, [c, g] = canvas(W, H), r = rng(kind.length * 31), m = W / 18, X = (l) => W / 2 + l * m, dirt = kind === 'dirt', lane = kind === 'lane', BASE = lane ? '#8b8881' : '#737376';
  g.fillStyle = dirt ? '#a08760' : BASE; g.fillRect(0, 0, W, H);
  const blot = (x, y, q, col, a) => { for (const o of [-H, 0, H]) { const e = g.createRadialGradient(x, y + o, 0, x, y + o, q); e.addColorStop(0, `rgba(${col},${a})`); e.addColorStop(1, `rgba(${col},0)`); g.fillStyle = e; g.fillRect(x - q, y + o - q, q * 2, q * 2); } };
  for (let i = 0; i < 80; i++) blot(r() * W, r() * H, r.range(30, 170), r() < 0.5 ? '0,0,0' : '255,250,235', r() * 0.12);
  if (dirt) {
    for (const [l, w, a] of [[-5.4, 1.5, 0.34], [-2.5, 1.5, 0.4], [2.5, 1.5, 0.4], [5.4, 1.5, 0.34]]) { const q = g.createLinearGradient(X(l - w), 0, X(l + w), 0); q.addColorStop(0, 'rgba(74,52,30,0)'); q.addColorStop(0.5, `rgba(74,52,30,${a})`); q.addColorStop(1, 'rgba(74,52,30,0)'); g.fillStyle = q; g.fillRect(X(l - w), 0, 2 * w * m, H); }
    for (let i = 0; i < 2600; i++) { const l = r() < 0.4 ? r.range(-0.9, 0.9) : (r() < 0.5 ? -1 : 1) * (9 - r() ** 2 * 2.2), k = 70 + r() * 50 | 0; g.strokeStyle = `rgba(${k + 24},${k + 52},${k * 0.5 | 0},.75)`; g.lineWidth = 1.5 + r() * 2; const x = X(l), y = r() * H; g.beginPath(); g.moveTo(x, y); g.lineTo(x + r.range(-7, 7), y - 5 - r() * 13); g.stroke(); }
    for (let i = 0; i < 700; i++) { const k = 120 + r() * 90 | 0; g.fillStyle = `rgb(${k},${k * 0.88 | 0},${k * 0.7 | 0})`; g.beginPath(); g.ellipse(r() * W, r() * H, 1.5 + r() * 4, 1.5 + r() * 3, r() * 3, 0, 7); g.fill(); }
  } else {
    if (lane) { // patched many times over, sand and leaves along the edges
      for (let i = 0; i < 9; i++) { g.fillStyle = r() < 0.5 ? 'rgba(70,70,72,.16)' : 'rgba(190,186,176,.16)'; g.fillRect(r.range(0, W - 300), r.range(20, H - 420), r.range(60, 300), r.range(90, 400)); }
      for (const s of [-1, 1]) for (let i = 0; i < 1500; i++) { const l = s * (9 - r() ** 2.2 * 1.5); g.fillStyle = r() < 0.55 ? `rgba(150,128,92,${0.2 + r() * 0.5})` : `rgba(96,110,62,${0.2 + r() * 0.5})`; g.beginPath(); g.ellipse(X(l), r() * H, 2 + r() * 6, 2 + r() * 9, 0, 0, 7); g.fill(); }
      for (let i = 0; i < 5000; i++) { const k = 90 + r() * 130 | 0; g.fillStyle = `rgba(${k},${k * 0.98 | 0},${k * 0.93 | 0},.35)`; g.fillRect(r() * W, r() * H, 2, 2); }
    }
    for (const l of [-6.2, -2.6, 2.6, 6.2]) { const q = g.createLinearGradient(X(l - 1.1), 0, X(l + 1.1), 0); q.addColorStop(0, 'rgba(0,0,0,0)'); q.addColorStop(0.5, 'rgba(0,0,0,.15)'); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(X(l - 1.1), 0, 2.2 * m, H); }
    for (let i = 0; i < 6; i++) { g.fillStyle = r() < 0.6 ? 'rgba(28,28,32,.13)' : 'rgba(170,170,170,.12)'; g.fillRect(r.range(60, W - 260), r.range(20, H - 300), r.range(70, 200), r.range(80, 260)); }
    g.lineCap = 'round'; for (let i = 0; i < 9; i++) { let x = r() * W, y = 40 + r() * (H - 330); g.strokeStyle = 'rgba(14,14,16,.32)'; g.lineWidth = 1.5 + r() * 2; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 8; k++) { x += r.range(-24, 24); y += r.range(8, 30); g.lineTo(x, y); } g.stroke(); }
    for (const [l, y] of [[-3.8, 260], [4.6, 760]]) { g.fillStyle = '#3c3a38'; g.beginPath(); g.arc(X(l), y, 21, 0, 7); g.fill(); g.strokeStyle = '#8c8880'; g.lineWidth = 4; g.stroke(); for (let i = -2; i <= 2; i++) { g.fillStyle = '#5d5a55'; g.fillRect(X(l) - 14, y + i * 7 - 1.5, 28, 3); } }
    g.fillStyle = '#e6e4dc'; if (kind === 'road') for (const s of [-1, 1]) g.fillRect(X(s * 8.35) - 0.11 * m, 0, 0.22 * m, H); if (!lane) for (const y of [0.05, 0.55]) g.fillRect(X(0) - 0.09 * m, y * H, 0.18 * m, 0.26 * H); // broken centre line
    g.fillStyle = BASE; for (let i = 0; i < 900; i++) { g.globalAlpha = r() * 0.5; g.fillRect(r() * W, r() * H, 1 + r() * 5, 1 + r() * 9); } g.globalAlpha = 1;
  }
  const d = g.getImageData(0, 0, W, H), p = d.data, s = dirt ? 30 : 34; for (let i = 0; i < p.length; i += 4) { const n = (Math.random() + Math.random() - 1) * s; p[i] += n; p[i + 1] += n; p[i + 2] += n; } g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; return t;
}

/** Pavements, one square tile. pavers: grey concrete blocks laid in zigzag, setts: granite cubes laid in arcs. */
export function pavingTexture(kind) {
  const S = 512, [c, g] = canvas(S, S), r = rng(kind.length * 53), setts = kind === 'setts'; g.fillStyle = setts ? '#6f6a62' : '#6d675f'; g.fillRect(0, 0, S, S);
  if (setts) {
    const TONE = [[150, 152, 156], [168, 168, 166], [184, 172, 148], [132, 136, 142], [196, 186, 164]], q = S / 22, R = S / 4; // arcs of four to a tile
    for (let row = -3; row < 26; row++) for (let i = -1; i < 23; i++) { const x = (i + 0.5 + (row % 2) * 0.5) * q, arc = Math.cos(((x % (R * 2)) / R - 1) * Math.PI / 2) * R * 0.45, y = row * q + arc - R * 0.2, t = r.pick(TONE), k = r.range(0.82, 1.08), col = `rgb(${t.map((v) => v * k | 0)})`, rot = Math.sin(((x % (R * 2)) / R - 1) * Math.PI / 2) * -0.5, a = r.range(0.84, 0.94) * q; for (const oy of [0, S, -S]) for (const ox of [0, S, -S]) { if (y + oy < -q || y + oy > S + q || x + ox < -q || x + ox > S + q) continue; g.save(); g.translate(x + ox, y + oy); g.rotate(rot); g.fillStyle = col; g.beginPath(); g.roundRect(-a / 2, -a / 2, a, a, 4); g.fill(); g.restore(); } }
  } else {
    const w = S / 4, h = S / 8, z = 9; for (let j = 0; j < 8; j++) for (let i = -1; i < 5; i++) { const x = i * w + (j % 2 ? w / 2 : 0), y = j * h, k = r.range(0.88, 1.06); g.fillStyle = `rgb(${[168, 160, 148].map((v) => v * k | 0)})`; g.beginPath(); for (const [n, [a, b]] of [[2, 2], [w * 0.25, 2 + z], [w * 0.5, 2], [w * 0.75, 2 + z], [w - 2, 2], [w - 2, h - 2], [w * 0.75, h - 2 + z], [w * 0.5, h - 2], [w * 0.25, h - 2 + z], [2, h - 2]].entries()) n ? g.lineTo(x + a, y + b) : g.moveTo(x + a, y + b); g.fill(); }
  }
  grain(g, S, 9000, r, 0.16, 0.14, 2, 2); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; return t;
}

/** Barley before the harvest: one clump, transparent around it. */
export function barleyTexture() {
  const S = 256, [c, g] = canvas(S, S), r = rng(77); g.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    const x = 14 + r() * 228, top = 44 + r() * 80, lean = r.range(-14, 14), ripe = r(), hue = 48 + ripe * 14; g.strokeStyle = `hsl(${hue + 10},${24 + r() * 8}%,${30 + r() * 12}%)`; g.lineWidth = 2.4 + r() * 1.4; g.beginPath(); g.moveTo(x, S); g.quadraticCurveTo(x, S * 0.62, x + lean, top); g.stroke();
    const a = lean / 60; g.save(); g.translate(x + lean, top); g.rotate(a); g.strokeStyle = `hsla(${hue - 4},30%,56%,.8)`; g.lineWidth = 1.3; for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(0, -8); g.lineTo(k * 5, -44 - r() * 12); g.stroke(); } // the beard
    for (let k = 0; k < 6; k++) for (const s of [-1, 1]) { g.fillStyle = `hsl(${hue - 4},${26 + r() * 10}%,${42 + r() * 14}%)`; g.beginPath(); g.ellipse(s * 2.6, -k * 5.4, 3, 4.6, s * 0.4, 0, 7); g.fill(); } g.restore();
  }
  const im = g.getImageData(0, 0, S, S).data, d = new Uint8Array(S * S * 4); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = (y * S + x) * 4, o = ((S - 1 - y) * S + x) * 4, a = im[i + 3]; d.set(a < 8 ? [168, 158, 104, 0] : [im[i], im[i + 1], im[i + 2], a], o); }
  const t = new THREE.DataTexture(d, S, S); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

/** Street names, town signs, shop boards (up to 12), and up to four big `extra` boards: [key, text, background, colour, small text]. sprites: {uv, aspect} */
export function signs(streets, { name, edge: [edge, sub], shops, extra = [] }) {
  const W = 2048, H = 1024, [c, g] = canvas(W, H), out = { street: {}, shop: [] }; g.textAlign = 'center'; g.textBaseline = 'middle';
  const fit = (t, size, w, face = FONT, bold = 'bold ') => { g.font = `${bold}${size}px ${face}`; const q = g.measureText(t).width; if (q > w) g.font = `${bold}${size * w / q}px ${face}`; };
  const cell = (x, y, w, h, f) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); f(w, h); g.restore(); return { uv: [(x + 1) / W, 1 - (y + h - 1) / H, (x + w - 1) / W, 1 - (y + 1) / H], aspect: w / h }; };
  streets.forEach((t, i) => { out.street[t] = cell((i % 4) * 512, Math.floor(i / 4) * 128, 512, 128, (w, h) => { g.fillStyle = '#b3171d'; g.fillRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16); fit(t, 74, w - 50); g.fillStyle = '#fff'; g.fillText(t, w / 2, h / 2 + 4); }); });
  const town = (end) => (w, h) => { g.fillStyle = '#f7f7f4'; g.fillRect(0, 0, w, h); g.strokeStyle = '#151515'; g.lineWidth = 9; g.strokeRect(10, 10, w - 20, h - 20); fit(name, 86, w - 60); g.fillStyle = '#151515'; g.fillText(name, w / 2, h / 2 + 4); if (end) { g.strokeStyle = '#cf1d22'; g.lineWidth = 17; g.beginPath(); g.moveTo(14, h - 14); g.lineTo(w - 14, 14); g.stroke(); } };
  out.enter = cell(0, 384, 512, 176, town(false)); out.leave = cell(512, 384, 512, 176, town(true));
  out.edge = cell(1024, 384, 1024, 176, (w, h) => { g.fillStyle = '#5a3a1f'; g.fillRect(0, 0, w, h); g.strokeStyle = '#f3ead2'; g.lineWidth = 7; g.strokeRect(10, 10, w - 20, h - 20); g.fillStyle = '#f3ead2'; fit(edge, 80, w - 80); g.fillText(edge, w / 2, h * 0.36); fit(sub, 50, w - 80, FONT, 'italic '); g.fillText(sub, w / 2, h * 0.73); });
  const COL = [['#234f8a', '#fff'], ['#5b3216', '#f7e6c4'], ['#c2261d', '#fff'], ['#f2c21a', '#231a08'], ['#2f6a3e', '#fff']];
  shops.forEach((t, i) => { const [bg, fg] = COL[i % COL.length]; out.shop.push(cell((i % 4) * 512, 576 + Math.floor(i / 4) * 128, 512, 112, (w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = fg; g.lineWidth = 4; g.strokeRect(7, 7, w - 14, h - 14); fit(t, 72, w - 44, FAT, ''); g.fillStyle = fg; g.fillText(t, w / 2, h / 2 + 5); })); });
  extra.forEach(([key, text, bg, fg, small], i) => { out[key] = cell((i % 4) * 512, 128 + Math.floor(i / 4) * 128, 512, 128, (w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = fg; g.lineWidth = 5; g.strokeRect(8, 8, w - 16, h - 16); g.fillStyle = fg; fit(text, small ? 62 : 84, w - 44, FAT, ''); g.fillText(text, w / 2, h * (small ? 0.38 : 0.53)); if (small) { fit(small, 34, w - 44); g.fillText(small, w / 2, h * 0.76); } }); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return { tex: t, ...out };
}
