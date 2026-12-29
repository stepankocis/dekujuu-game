// Painted textures for the towns. Like everywhere in the game: canvases, no downloads.
import * as THREE from 'three';
import { rng } from '../util.js';
import { litMaterial } from '../materials.js';

const FONT = '"Arial Narrow", "Roboto Condensed", Arial, sans-serif', FAT = 'Impact, "Arial Black", sans-serif';
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const grain = (g, S, n, r, dark, light, w = 3, h = 5) => { for (let i = 0; i < n; i++) { g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${r() * dark})` : `rgba(255,255,255,${r() * light})`; g.fillRect(r() * S, r() * S, 1 + r() * w, 1 + r() * h); } };

/** Layers of the texture array. */
export const L = { house: 0, office: 1, glass: 2, hall: 3, tiles: 4, plain: 5, planks: 6, bits: 7, hedge: 8, stone: 9, panel: 10, mall: 11, mallOld: 12 };
/** Pieces of the `bits` layer: [u0, v0, u1, v1] */
export const BITS = { door: [0, 0.5, 0.25, 1], garage: [0.25, 0.5, 0.75, 1], shop: [0, 0, 1, 0.5], clock: [0.75, 0.75, 1, 1] };

/** rgb is multiplied with the wall colour where alpha is 0 and shown as it is where alpha is 1 (glass, frames). */
export function townTexture() {
  const S = 512, N = 13, data = new Uint8Array(S * S * 4 * N);
  const layer = (k, f) => {
    const [c, g] = canvas(S, S), [mc, m] = canvas(S, S), r = rng(300 + k); g.fillStyle = '#fff'; g.fillRect(0, 0, S, S); m.fillStyle = '#000'; m.fillRect(0, 0, S, S); f(g, r, (x, y, w, h) => { m.fillStyle = '#fff'; m.fillRect(x, y, w, h); });
    const a = g.getImageData(0, 0, S, S).data, b = m.getImageData(0, 0, S, S).data, o = k * S * S * 4;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = (y * S + x) * 4, d = o + ((S - 1 - y) * S + x) * 4; data[d] = a[i]; data[d + 1] = a[i + 1]; data[d + 2] = a[i + 2]; data[d + 3] = b[i]; }
  };
  const pane = (g, x, y, w, h, r) => { const q = g.createLinearGradient(x, y, x + w * 0.4, y + h); q.addColorStop(0, '#9db9c9'); q.addColorStop(0.35, '#4d6675'); q.addColorStop(1, '#26343d'); g.fillStyle = q; g.fillRect(x, y, w, h); if (r() < 0.55) { g.fillStyle = `rgba(245,238,222,${0.35 + r() * 0.4})`; const t = r(); if (t < 0.5) { g.fillRect(x, y, w * 0.24, h); g.fillRect(x + w * 0.76, y, w * 0.24, h); } else g.fillRect(x, y, w, h * (0.2 + r() * 0.4)); } };
  const stucco = (g, r) => { g.fillStyle = '#efefef'; g.fillRect(0, 0, S, S); grain(g, S, 5000, r, 0.09, 0.2); };
  layer(L.house, (g, r, own) => { // 4 bays x 2 floors
    stucco(g, r);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
      const wide = (i + j * 3) % 4 === 1, w = wide ? 74 : 52, h = 92, x = i * 128 + 64 - w / 2, y = j * 256 + 76;
      g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(x - 9, y - 7, w + 18, h + 20); g.fillStyle = '#fff'; g.fillRect(x - 11, y - 11, w + 22, h + 20);
      g.fillStyle = '#f7f5ee'; g.fillRect(x - 5, y - 5, w + 10, h + 10); pane(g, x, y, w, h, r); g.fillStyle = '#f7f5ee'; g.fillRect(x + w / 2 - 2.5, y, 5, h); g.fillRect(x, y + h * 0.3, w, 4); g.fillStyle = '#8f8a80'; g.fillRect(x - 9, y + h + 5, w + 18, 7); own(x - 5, y - 5, w + 10, h + 17);
    }
  });
  layer(L.office, (g, r, own) => {
    stucco(g, r); for (let j = 0; j < 2; j++) { g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(0, j * 256 + 250, S, 6); }
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { const balcony = (i + j) % 2, x = i * 128 + 14, y = j * 256 + (balcony ? 50 : 66), w = 100, h = balcony ? 176 : 112; g.fillStyle = '#3d4348'; g.fillRect(x - 4, y - 4, w + 8, h + 8); pane(g, x, y, w, h, r); g.fillStyle = '#3d4348'; g.fillRect(x + w * 0.62, y, 5, h); own(x - 4, y - 4, w + 8, h + 8); if (balcony) { g.fillStyle = 'rgba(225,232,236,.72)'; g.fillRect(x - 10, y + h * 0.5, w + 20, h * 0.5); g.fillStyle = '#5c646a'; g.fillRect(x - 10, y + h * 0.5 - 5, w + 20, 6); own(x - 10, y + h * 0.5 - 5, w + 20, h * 0.5 + 5); } }
  });
  layer(L.glass, (g, r, own) => { // white panels, long ribbons of glass
    g.fillStyle = '#f4f6f7'; g.fillRect(0, 0, S, S); grain(g, S, 1200, r, 0.04, 0.1); for (let j = 0; j < 2; j++) { const y = j * 256 + 70, h = 132, q = g.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, '#b7d9e8'); q.addColorStop(0.5, '#5f94ae'); q.addColorStop(1, '#335b70'); g.fillStyle = q; g.fillRect(0, y, S, h); for (let i = 0; i < 16; i++) { g.fillStyle = `rgba(255,255,255,${r() * 0.22})`; g.fillRect(i * 32, y, 32, h); g.fillStyle = '#f4f6f7'; g.fillRect(i * 32 - 5, y, i % 4 ? 10 : 22, h); g.fillStyle = 'rgba(20,40,60,.35)'; g.fillRect(i * 32 + (i % 4 ? 5 : 17), y, 3, h); } own(0, y, S, h); g.fillStyle = 'rgba(0,0,0,.14)'; g.fillRect(0, y + h, S, 5); }
    for (let i = 0; i < 4; i++) { g.fillStyle = 'rgba(0,0,0,.1)'; g.fillRect(i * 128, 0, 2, S); }
  });
  layer(L.hall, (g, r, own) => { for (let i = 0; i < 32; i++) { const q = g.createLinearGradient(i * 16, 0, i * 16 + 16, 0); q.addColorStop(0, '#cfcfcf'); q.addColorStop(0.35, '#fff'); q.addColorStop(0.7, '#e4e4e4'); q.addColorStop(1, '#a9a9a9'); g.fillStyle = q; g.fillRect(i * 16, 0, 16, S); } g.fillStyle = '#6f8894'; for (let i = 0; i < 4; i++) { g.fillRect(i * 128 + 10, 60, 108, 44); own(i * 128 + 10, 60, 108, 44); } grain(g, S, 1500, r, 0.1, 0.1, 3, 40); });
  layer(L.tiles, (g, r) => { // rows of beaver-tail tiles
    g.fillStyle = '#c9c9c9'; g.fillRect(0, 0, S, S); const w = 32, h = 32; for (let j = 0; j < 17; j++) for (let i = -1; i < 17; i++) { const x = i * w + (j % 2 ? w / 2 : 0), y = j * h, k = 205 + r() * 50 | 0; g.fillStyle = `rgb(${k},${k},${k})`; g.beginPath(); g.moveTo(x + 1, y - 4); g.lineTo(x + w - 1, y - 4); g.lineTo(x + w - 1, y + h * 0.6); g.quadraticCurveTo(x + w / 2, y + h * 1.25, x + 1, y + h * 0.6); g.fill(); g.strokeStyle = 'rgba(0,0,0,.36)'; g.lineWidth = 2.5; g.stroke(); }
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(70,80,40,${r() * 0.12})`; g.beginPath(); g.arc(r() * S, r() * S, 8 + r() * 30, 0, 7); g.fill(); }
  });
  layer(L.plain, (g, r) => { stucco(g, r); for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.05})`; g.beginPath(); g.arc(r() * S, r() * S, 10 + r() * 50, 0, 7); g.fill(); } });
  layer(L.planks, (g, r) => { for (let i = 0; i < 12; i++) { const x = i * S / 12, w = S / 12, k = 200 + r() * 55 | 0; g.fillStyle = `rgb(${k},${k},${k})`; g.fillRect(x, 0, w, S); g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(x, 0, 4, S); for (let q = 0; q < 26; q++) { g.fillStyle = `rgba(0,0,0,${r() * 0.12})`; g.fillRect(x + 5 + r() * (w - 8), r() * S, 1.5, 40 + r() * 160); } } });
  layer(L.bits, (g, r, own) => {
    own(0, 0, S, S); g.fillStyle = '#6b4a30'; g.fillRect(0, 0, 128, 256); g.fillStyle = '#80593a'; g.fillRect(10, 10, 108, 246); g.fillStyle = '#5f4129'; for (const [x, y, w, h] of [[22, 120, 38, 110], [68, 120, 38, 110]]) g.fillRect(x, y, w, h); pane(g, 22, 24, 84, 78, () => 0.9); g.fillStyle = '#e8c860'; g.fillRect(104, 138, 8, 14);
    g.fillStyle = '#d9d7d0'; g.fillRect(128, 0, 256, 256); for (let j = 0; j < 6; j++) { g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(128, j * 43, 256, 4); g.fillStyle = 'rgba(0,0,0,.06)'; for (let i = 0; i < 4; i++) g.fillRect(140 + i * 62, j * 43 + 10, 48, 26); }
    g.fillStyle = '#f4f1e4'; g.fillRect(384, 0, 128, 128); g.beginPath(); g.arc(448, 64, 56, 0, 7); g.lineWidth = 7; g.strokeStyle = '#2c2a28'; g.stroke(); for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; g.lineWidth = 6; g.beginPath(); g.moveTo(448 + Math.sin(a) * 40, 64 - Math.cos(a) * 40); g.lineTo(448 + Math.sin(a) * 50, 64 - Math.cos(a) * 50); g.stroke(); } g.beginPath(); g.moveTo(448, 24); g.lineTo(448, 64); g.lineTo(474, 80); g.stroke();
    g.fillStyle = '#4a3b30'; g.fillRect(0, 256, S, 256); for (let i = 0; i < 4; i++) { const x = i * 128 + 8, door = i === 2; pane(g, x, 286, 112, door ? 222 : 180, () => 0.95); g.fillStyle = 'rgba(255,214,140,.32)'; g.fillRect(x, 286, 112, 40); for (let q = 0; q < 7 && !door; q++) { g.fillStyle = `hsl(${r() * 360},55%,${45 + r() * 25}%)`; g.fillRect(x + 6 + q * 15, 466 - 20 - r() * 46, 11, 40 + r() * 20); } g.fillStyle = '#efe6d2'; g.fillRect(x + 54, 286, 4, door ? 222 : 180); } for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#f6f1e2' : '#b7352c'; g.fillRect(i * 32, 256, 32, 34); }
  });
  layer(L.hedge, (g, r) => { g.fillStyle = '#8a8a7a'; g.fillRect(0, 0, S, S); for (let i = 0; i < 5200; i++) { const k = 150 + r() * 105 | 0, x = r() * S, y = r() * S; g.fillStyle = `rgb(${k * 0.97 | 0},${k},${k * 0.8 | 0})`; for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) { if (x + ox < -20 || x + ox > S + 20 || y + oy < -20 || y + oy > S + 20) continue; g.beginPath(); g.ellipse(x + ox, y + oy, 5 + r() * 6, 3 + r() * 3, r() * 3, 0, 7); g.fill(); } } });
  layer(L.stone, (g, r) => { // rubble wall
    g.fillStyle = '#8d887d'; g.fillRect(0, 0, S, S); for (let j = 0; j < 9; j++) { let x = -r() * 60; const y = j * S / 9, h = S / 9; while (x < S + 20) { const w = 50 + r() * 70, k = 165 + r() * 85 | 0; for (const o of [0, S]) { g.fillStyle = `rgb(${k},${k * 0.97 | 0},${k * (0.86 + r() * 0.1) | 0})`; g.beginPath(); g.roundRect(x + 3 - (o && x > 40 ? 1e4 : 0) + o, y + 3, w - 6, h - 6, 10); g.fill(); } x += w; } } grain(g, S, 5000, r, 0.16, 0.16);
  });
  layer(L.panel, (g, r, own) => { // prefabricated blocks, 4 bays x 2 floors: seams, square windows, a loggia in every fourth bay
    stucco(g, r); g.fillStyle = 'rgba(0,0,0,.2)'; for (let j = 0; j < 2; j++) g.fillRect(0, j * 256 + 252, S, 4); for (let i = 0; i < 4; i++) g.fillRect(i * 128, 0, 3, S);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
      const x0 = i * 128, y0 = j * 256;
      if (i === 2) { // loggia: deep shade behind a coloured rail
        g.fillStyle = '#4a4d50'; g.fillRect(x0 + 6, y0 + 18, 116, 226); pane(g, x0 + 18, y0 + 40, 52, 150, r); g.fillStyle = '#8d9296'; g.fillRect(x0 + 78, y0 + 40, 34, 150); own(x0 + 6, y0 + 18, 116, 130);
        g.fillStyle = '#e4e4e2'; g.fillRect(x0 + 6, y0 + 148, 116, 92); g.fillStyle = 'rgba(0,0,0,.16)'; for (let k = 1; k < 6; k++) g.fillRect(x0 + 6 + k * 19, y0 + 148, 2, 92); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x0 + 6, y0 + 238, 116, 6); continue;
      }
      const w = i === 1 ? 88 : 68, x = x0 + 64 - w / 2, y = y0 + 66, h = 104; g.fillStyle = 'rgba(0,0,0,.14)'; g.fillRect(x - 5, y + h, w + 10, 12); g.fillStyle = '#f4f4f0'; g.fillRect(x - 5, y - 5, w + 10, h + 10); pane(g, x, y, w, h, r); g.fillStyle = '#f4f4f0'; g.fillRect(x + w * (i === 1 ? 0.34 : 0.5) - 2, y, 5, h); if (i === 1) g.fillRect(x + w * 0.67, y, 5, h); own(x - 5, y - 5, w + 10, h + 10);
    }
  });
  // a shopping centre, one tile is the full height of the wall. Its colours are its own: nothing here is tinted by the wall colour
  const sandstone = (g, r, y0) => { g.fillStyle = '#6f5433'; g.fillRect(0, y0, S, S - y0); for (let y = y0; y < S; y += 6) for (let x = -r() * 20; x < S;) { const w = 10 + r() * 26, k = r.range(0.72, 1.1); g.fillStyle = `rgb(${190 * k | 0},${148 * k | 0},${96 * k | 0})`; g.fillRect(x + 1, y + 1, w - 1.5, 5); x += w; } };
  layer(L.mall, (g, r, own) => {
    own(0, 0, S, S); const GREY = ['#53565b', '#75787d', '#45484d', '#8a8d91', '#5d6065']; for (let i = 0, y = 0; y < 300; i++) { const h = 9 + r() * 15; g.fillStyle = GREY[i % 5]; g.fillRect(0, y, S, h + 1); y += h; } g.fillStyle = 'rgba(0,0,0,.18)'; for (let x = 0; x < S; x += 64) g.fillRect(x, 0, 1.5, 300);
    g.fillStyle = '#c9bfa8'; g.beginPath(); g.moveTo(40, 96); g.lineTo(326, 96); g.lineTo(310, 186); g.lineTo(40, 186); g.fill(); g.save(); g.beginPath(); g.moveTo(48, 104); g.lineTo(316, 104); g.lineTo(303, 178); g.lineTo(48, 178); g.clip(); for (let x = 48; x < 316; x += 45) pane(g, x, 104, 42, 74, () => 0.9); g.restore();
    sandstone(g, r, 300); g.fillStyle = '#3f4246'; for (const y of [298, 366, 436]) g.fillRect(0, y, S, 9);
    for (const x of [16, 272]) { g.fillStyle = '#33373b'; g.fillRect(x, 446, 214, 66); for (let k = 0; k < 4; k++) { pane(g, x + 5 + k * 52, 451, 48, 61, () => 0.9); g.fillStyle = 'rgba(255,206,130,.5)'; g.fillRect(x + 5 + k * 52, 451, 48, 14); } }
  });
  layer(L.mallOld, (g, r, own) => {
    own(0, 0, S, S); g.fillStyle = '#e3e6e7'; g.fillRect(0, 0, S, 250); g.fillStyle = 'rgba(70,80,90,.22)'; for (let y = 0; y < 250; y += 25) g.fillRect(0, y, S, 1.5); for (let x = 0; x < S; x += 64) g.fillRect(x, 0, 1.5, 250);
    for (let x = 10; x < S; x += 42) pane(g, x, 60, 38, 30, () => 0.9); ['#c81f6d', '#1f5fae', '#e8c51c', '#2c2f33', '#d2452b', '#2f8f5a'].forEach((k, i) => { g.fillStyle = k; g.fillRect(24 + i * 80, 176, 66, 34); g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(34 + i * 80, 189, 46 - (i % 3) * 8, 8); });
    sandstone(g, r, 250); g.fillStyle = '#d9d6cc'; for (const y of [246, 336, 424]) g.fillRect(0, y, S, 9);
  });
  const t = new THREE.DataArrayTexture(data, S, S, N); t.format = THREE.RGBAFormat; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t;
}

/** Everything built by people: walls, roofs, fences, cars. The layer number travels in aInfo. */
export function townMaterial(map) {
  const m = litMaterial({}, { key: 'town', head: 'uniform sampler2DArray uTown; varying vec3 vTown;', body: '{ vec4 f = texture(uTown, vTown); diffuseColor.rgb = mix(diffuseColor.rgb * f.rgb, f.rgb, f.a); }' });
  const lit = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => { lit(sh); sh.uniforms.uTown = { value: map }; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aInfo; varying vec3 vTown;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTown = vec3(uv, aInfo);'); };
  return m;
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
