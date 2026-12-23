// Every texture is painted here on canvases: nothing is downloaded.
import * as THREE from 'three';
import { rng } from './util.js';

const FONT = 'Impact, "Arial Black", "Helvetica Neue", sans-serif';
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: false })]; }
function tex(c, { repeat = false, aniso = 8, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return t;
}
/** Draw at (x,y) and at the wrapped copies so the texture tiles. */
function wrap(g, W, H, x, y, r, f) { const ox = x < r ? W : x > W - r ? -W : 0, oy = y < r ? H : y > H - r ? -H : 0; f(x, y); if (ox) f(x + ox, y); if (oy) f(x, y + oy); if (ox && oy) f(x + ox, y + oy); }

function asphalt(g, W, H, base, spread, seed, blotch = 0.10) {
  const r = rng(seed); g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 90; i++) {
    const x = r() * W, y = r() * H, q = r.range(30, 170), k = r() < 0.5 ? '0,0,0' : '255,255,255', a = r() * blotch;
    wrap(g, W, H, x, y, q, (X, Y) => { const gr = g.createRadialGradient(X, Y, 0, X, Y, q); gr.addColorStop(0, `rgba(${k},${a})`); gr.addColorStop(1, `rgba(${k},0)`); g.fillStyle = gr; g.fillRect(X - q, Y - q, q * 2, q * 2); });
  }
  const d = g.getImageData(0, 0, W, H), p = d.data;
  for (let i = 0; i < p.length; i += 4) { const n = (r() + r() - 1) * spread; p[i] += n; p[i + 1] += n; p[i + 2] += n; }
  g.putImageData(d, 0, 0);
}
function wearLines(g, W, H, seed, n, base) { // chip the paint so lines look used
  const r = rng(seed); g.fillStyle = base;
  for (let i = 0; i < n; i++) { g.globalAlpha = r() * 0.5; g.fillRect(r() * W, r() * H, r() * 5 + 1, r() * 9 + 1); } g.globalAlpha = 1;
}

/** Road textures cover the full width in u and ROAD_TILE metres in v. Half-width is about 9 m. */
export const ROAD_TILE = 12;
export function roadTexture(kind) {
  const W = 1024, H = 1024, [c, g] = canvas(W, H), m = W / 18, r = rng(kind.length * 77);
  const X = (lat) => W / 2 + lat * m;
  if (kind === 'city') asphalt(g, W, H, '#33363f', 26, 1, 0.13);
  else if (kind === 'tunnel') asphalt(g, W, H, '#3a3836', 22, 2, 0.12);
  else asphalt(g, W, H, '#6e6c68', 34, 3, 0.11);
  // darker tyre-polished lanes
  for (const l of [-6.6, -2.7, 2.7, 6.6]) { const gr = g.createLinearGradient(X(l) - 1.1 * m, 0, X(l) + 1.1 * m, 0); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,.16)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(X(l) - 1.1 * m, 0, 2.2 * m, H); }
  // cracks and tar patches
  g.lineCap = 'round';
  for (let i = 0; i < (kind === 'day' ? 9 : 5); i++) {
    let x = r() * W, y = 60 + r() * (H - 330); g.strokeStyle = 'rgba(8,8,10,.5)'; g.lineWidth = 1.5 + r() * 2.5; g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 8; k++) { x += r.range(-26, 26); y += r.range(6, 30); g.lineTo(x, y); } g.stroke();
  }
  if (kind !== 'tunnel') for (let i = 0; i < 3; i++) { g.fillStyle = `rgba(10,10,14,${0.12 + r() * 0.12})`; g.fillRect(r() * (W - 200), 40 + r() * (H - 300), r.range(60, 190), r.range(80, 220)); }
  const line = (lat, w, y0, y1, col) => { g.fillStyle = col; g.fillRect(X(lat) - w * m / 2, y0 * H, w * m, (y1 - y0) * H); };
  const yel = kind === 'day' ? '#e2b93a' : '#f0b524', wht = kind === 'day' ? '#e9e7df' : '#d6dae2';
  line(-0.24, 0.2, 0, 1, yel); line(0.24, 0.2, 0, 1, yel);
  if (kind === 'day') { line(-8.35, 0.24, 0, 1, wht); line(8.35, 0.24, 0, 1, wht); }
  else { line(-8.55, 0.2, 0, 1, wht); line(8.55, 0.2, 0, 1, wht); line(-4.4, 0.16, 0.1, 0.42, wht); line(4.4, 0.16, 0.1, 0.42, wht); line(-4.4, 0.16, 0.6, 0.92, wht); line(4.4, 0.16, 0.6, 0.92, wht); }
  wearLines(g, W, H, 9, kind === 'day' ? 900 : 700, kind === 'day' ? '#6e6c68' : '#33363f');
  if (kind === 'day') { // sand drifting over the edges
    for (const side of [-1, 1]) for (let i = 0; i < 1500; i++) { const t = r() ** 2.6; g.fillStyle = `rgba(${188 + r() * 20 | 0},${150 + r() * 16 | 0},${108 + r() * 14 | 0},${0.5 * (1 - t)})`; g.fillRect(X(side * (9 - t * 1.6)) - 2, r() * H, 2 + r() * 4, 2 + r() * 7); }
  }
  const t = tex(c, { repeat: true, aniso: 16 }); t.wrapS = THREE.ClampToEdgeWrapping; return t;
}

/** Neutral grey, tileable: multiplied over vertex colours for ground, rock and concrete. */
export function detailTexture() {
  const S = 512, [c, g] = canvas(S, S), r = rng(5); g.fillStyle = '#c4c4c4'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 420; i++) {
    const x = r() * S, y = r() * S, q = r.range(6, 60), k = r() < 0.55 ? '40,40,40' : '255,255,255', a = r.range(0.04, 0.2);
    wrap(g, S, S, x, y, q, (X, Y) => { const gr = g.createRadialGradient(X, Y, 0, X, Y, q); gr.addColorStop(0, `rgba(${k},${a})`); gr.addColorStop(1, `rgba(${k},0)`); g.fillStyle = gr; g.fillRect(X - q, Y - q, q * 2, q * 2); });
  }
  for (let i = 0; i < 5000; i++) { g.fillStyle = r() < 0.5 ? `rgba(30,30,30,${r() * 0.28})` : `rgba(255,255,255,${r() * 0.28})`; g.fillRect(r() * S, r() * S, 1 + r() * 2.5, 1 + r() * 4); }
  return tex(c, { repeat: true, srgb: false });
}

export function tunnelTexture() { // u: along the arch (0..1), v: 12 m of tunnel
  const W = 1024, H = 1024, [c, g] = canvas(W, H), r = rng(21);
  asphalt(g, W, H, '#5d5247', 20, 22, 0.14);
  g.fillStyle = 'rgba(20,16,12,.5)'; for (let i = 0; i < 26; i++) { const x = r() * W, w = 1 + r() * 7; g.globalAlpha = r() * 0.5; g.fillRect(x, 0, w, H); } g.globalAlpha = 1;
  // darkness away from the lamps, then two warm pools per tile
  g.globalCompositeOperation = 'multiply'; g.fillStyle = '#4c4138'; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'screen';
  for (const u of [0.335, 0.665]) for (const v of [0.25, 0.75]) for (const oy of [-1, 0, 1]) {
    const x = u * W, y = (v + oy) * H; g.save(); g.translate(x, y); g.scale(1, 0.92);
    const gr = g.createRadialGradient(0, 0, 10, 0, 0, 330); gr.addColorStop(0, 'rgba(255,206,130,.95)'); gr.addColorStop(0.18, 'rgba(236,160,84,.55)'); gr.addColorStop(0.5, 'rgba(150,88,40,.24)'); gr.addColorStop(1, 'rgba(60,34,16,0)');
    g.fillStyle = gr; g.fillRect(-340, -340, 680, 680); g.restore();
  }
  g.globalCompositeOperation = 'source-over';
  for (const v of [0, 0.5]) { g.fillStyle = 'rgba(12,9,7,.85)'; g.fillRect(0, v * H, W, 10); g.fillStyle = 'rgba(255,214,150,.12)'; g.fillRect(0, v * H + 10, W, 4); }
  for (const u of [0.18, 0.82, 0.5]) { g.fillStyle = 'rgba(14,10,8,.6)'; g.fillRect(u * W - 2, 0, 5, H); }
  // cable trays and the painted band by the road
  for (const s of [0, 1]) {
    const X = (u) => (s ? 1 - u : u) * W, bar = (u0, u1, col) => { g.fillStyle = col; g.fillRect(Math.min(X(u0), X(u1)), 0, Math.abs(u1 - u0) * W, H); };
    bar(0, 0.085, '#2c2723'); bar(0.047, 0.062, '#b98322'); bar(0.085, 0.092, '#0d0b0a'); bar(0.15, 0.158, 'rgba(10,8,7,.7)'); bar(0.166, 0.171, 'rgba(10,8,7,.7)');
  }
  const t = tex(c, { repeat: true }); t.wrapS = THREE.ClampToEdgeWrapping; return t;
}

const CY = '#27e6ee', MG = '#ff2fa0', AM = '#ffae1c', YE = '#ffe03a', BL = '#5b7bff', RD = '#ff3b3b', GR = '#4dff9a', WH = '#eaf4ff', VI = '#b45cff';
// [text, colour, style, small text]
const WIDE = [
  ['KINO', MG, 'panel'], ['TURBO NOODLE', AM, 'panel'], ['PANIC PIZZA', YE, 'panel'], ['HOTEL OOPS', CY, 'panel'],
  ['CAFE CRASH', MG, 'tube', 'OPEN 25 HOURS'], ['GLUE & GO', CY, 'tube', 'BUMPER REPAIR'], ['DR. DENT', AM, 'tube', 'BODY SHOP. NO QUESTIONS'], ['MOIST DONUT', MG, 'panel'],
  ['HONK BONK', YE, 'tube', 'LIVE HORN MUSIC'], ['WOBBLE BANK', BL, 'panel'], ['SKID MARKET', AM, 'panel'], ['LEFT TURN LOUNGE', VI, 'tube', 'U-TURNS WELCOME'],
  ['24H SOCKS', CY, 'panel'], ['DUCK TAXI', YE, 'panel'], ['NO REFUNDS', RD, 'tube', 'ARCADE'], ['MISS FORTUNE', VI, 'tube', 'TELLS IT LATE'],
  ['RAMEN ROCKET', RD, 'panel'], ['BRAKES?', CY, 'tube', 'NEVER HEARD OF THEM'], ['MEGA WIGS', MG, 'panel'], ['SLOW FOOD FAST', GR, 'tube', 'EST. TUESDAY'],
];
const TALL = [['HOTEL', CY], ['NOODLES', AM], ['KARAOKE', MG], ['DISCO', VI], ['TACOS', YE], ['ARCADE', CY], ['DENTS', RD], ['BUBBLES', MG], ['KEBAB', AM], ['VROOM', CY], ['BINGO', YE], ['SAUNA', GR]];

/** Neon sign atlas. sprites: { uv:[u0,v0,u1,v1], aspect (w/h), col } */
export function signAtlas() {
  const S = 2048, [c, g] = canvas(S, S); g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  const wide = [], tall = [], uv = (x, y, w, h) => [x / S, 1 - (y + h) / S, (x + w) / S, 1 - y / S];
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const fit = (t, size, maxW) => { g.font = `${size}px ${FONT}`; const w = g.measureText(t).width; if (w > maxW) g.font = `${size * maxW / w}px ${FONT}`; };
  WIDE.forEach(([t, col, style, sub], i) => {
    const w = 508, h = 156, x = (i % 4) * 512 + 2, y = Math.floor(i / 4) * 160 + 2; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    if (style === 'panel') {
      const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, col); gr.addColorStop(1, col); g.fillStyle = gr; g.fillRect(x, y, w, h);
      const hl = g.createRadialGradient(x + w / 2, y + h / 2, 20, x + w / 2, y + h / 2, w * 0.6); hl.addColorStop(0, 'rgba(255,255,255,.34)'); hl.addColorStop(1, 'rgba(0,0,20,.34)'); g.fillStyle = hl; g.fillRect(x, y, w, h);
      g.strokeStyle = 'rgba(0,0,0,.65)'; g.lineWidth = 10; g.strokeRect(x + 3, y + 3, w - 6, h - 6);
      const dark = col === YE || col === AM || col === CY || col === GR; fit(t, 118, w - 56); g.fillStyle = dark ? '#160d22' : '#fff'; g.fillText(t, x + w / 2, y + h / 2 + 6);
    } else {
      g.fillStyle = '#0c0a18'; g.fillRect(x, y, w, h); g.shadowColor = col; g.strokeStyle = col; g.lineWidth = 7; g.shadowBlur = 24; g.strokeRect(x + 14, y + 14, w - 28, h - 28);
      const ty = y + (sub ? h * 0.42 : h / 2 + 4); fit(t, sub ? 84 : 104, w - 66); g.fillStyle = col; g.fillText(t, x + w / 2, ty); g.shadowBlur = 8; g.fillStyle = 'rgba(255,255,255,.72)'; g.fillText(t, x + w / 2, ty);
      if (sub) { g.shadowBlur = 10; g.shadowColor = AM; fit(sub, 30, w - 80); g.fillStyle = '#ffd98a'; g.fillText(sub, x + w / 2, y + h * 0.8); }
    }
    g.restore(); wide.push({ uv: uv(x, y, w, h), aspect: w / h, col });
  });
  TALL.forEach(([t, col], i) => {
    const w = 124, h = 636, x = i * 128 + 2, y = 804; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    const solid = i % 3 !== 2; g.fillStyle = solid ? col : '#0c0a18'; g.fillRect(x, y, w, h);
    if (solid) { const hl = g.createLinearGradient(x, 0, x + w, 0); hl.addColorStop(0, 'rgba(0,0,20,.4)'); hl.addColorStop(0.5, 'rgba(255,255,255,.3)'); hl.addColorStop(1, 'rgba(0,0,20,.4)'); g.fillStyle = hl; g.fillRect(x, y, w, h); }
    else { g.shadowColor = col; g.shadowBlur = 18; g.strokeStyle = col; g.lineWidth = 6; g.strokeRect(x + 10, y + 10, w - 20, h - 20); }
    const st = (h - 60) / t.length; g.font = `${Math.min(92, st * 0.98)}px ${FONT}`; g.fillStyle = solid ? ([YE, AM, CY, GR].includes(col) ? '#160d22' : '#fff') : '#fff';
    [...t].forEach((ch, k) => g.fillText(ch, x + w / 2, y + 30 + st * (k + 0.5) + 4)); g.restore();
    tall.push({ uv: uv(x, y, w, h), aspect: w / h, col });
  });
  // round-cornered chevron arrow (points to +u), warning diamonds, blank glow bar
  const extra = {};
  const box = (name, x, y, w, h, f) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); f(w, h); g.restore(); extra[name] = { uv: uv(x, y, w, h), aspect: w / h }; };
  const chev = (w, h, bg, fg, glow) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; if (glow) { g.shadowColor = fg; g.shadowBlur = 22; } g.beginPath(); g.moveTo(w * 0.22, h * 0.1); g.lineTo(w * 0.5, h * 0.1); g.lineTo(w * 0.8, h * 0.5); g.lineTo(w * 0.5, h * 0.9); g.lineTo(w * 0.22, h * 0.9); g.lineTo(w * 0.52, h * 0.5); g.fill(); };
  box('arrowNight', 2, 1450, 252, 252, (w, h) => chev(w, h, '#16060f', '#ff3aa8', true));
  box('arrowDay', 258, 1450, 252, 252, (w, h) => { chev(w, h, '#c81d25', '#ffffff', false); g.strokeStyle = '#fff'; g.lineWidth = 12; g.strokeRect(6, 6, w - 12, h - 12); });
  const diamond = (w, h, f) => { g.fillStyle = '#ffc81f'; g.fillRect(0, 0, w, h); g.strokeStyle = '#1a1712'; g.lineWidth = 9; g.strokeRect(13, 13, w - 26, h - 26); g.fillStyle = '#1a1712'; g.strokeStyle = '#1a1712'; f(w, h); };
  // the diamonds are drawn upright and rotated in 3d, so their picture is rotated back by 45 degrees here
  const upright = (w, h, f) => { g.translate(w / 2, h / 2); g.rotate(-Math.PI / 4); f(); };
  box('warnCliff', 514, 1450, 252, 252, (w, h) => diamond(w, h, () => upright(w, h, () => { g.fillRect(-100, -4, 78, 74); g.beginPath(); g.moveTo(-22, 70); g.lineTo(-22, 20); g.lineTo(-4, 70); g.fill(); g.save(); g.translate(26, -22); g.rotate(0.75); g.fillRect(-36, -12, 72, 22); g.fillRect(-18, -28, 36, 18); g.beginPath(); g.arc(-20, 12, 10, 0, 7); g.arc(20, 12, 10, 0, 7); g.fill(); g.restore(); g.fillRect(-20, 78, 26, 7); g.fillRect(20, 74, 34, 7); })));
  box('warnOops', 770, 1450, 252, 252, (w, h) => diamond(w, h, () => upright(w, h, () => { g.font = `92px ${FONT}`; g.fillText('OOPS', 0, -6); g.font = `34px ${FONT}`; g.fillText('AHEAD', 0, 58); })));
  box('noBrakes', 1026, 1450, 508, 252, (w, h) => { g.fillStyle = '#f1efe4'; g.fillRect(0, 0, w, h); g.strokeStyle = '#1c6b46'; g.lineWidth = 12; g.strokeRect(10, 10, w - 20, h - 20); g.fillStyle = '#154a33'; g.font = `74px ${FONT}`; g.fillText('SCENIC DROP', w / 2, 84); g.font = `44px ${FONT}`; g.fillText('46 M. STRAIGHT DOWN.', w / 2, 158); g.fillStyle = '#c81d25'; g.fillText('NO REFUNDS', w / 2, 208); });
  box('white', 1540, 1450, 60, 60, (w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); });
  box('banner', 2, 1706, 2044, 200, (w, h) => {
    const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#0d5b78'); gr.addColorStop(0.3, '#3d1c86'); gr.addColorStop(0.5, '#7a2fd0'); gr.addColorStop(0.7, '#8a1770'); gr.addColorStop(1, '#a34a10'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const r = rng(8); for (let i = 0; i < 46; i++) { g.fillStyle = r.pick([CY, MG, AM, YE, BL]); g.globalAlpha = 0.5; g.beginPath(); g.arc(r() * w, r() * h, 5 + r() * 15, 0, 7); g.fill(); } g.globalAlpha = 1;
    const cs = 25; for (const s of [0, 1]) for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { g.fillStyle = (i + j) % 2 ? '#fff' : '#111'; g.fillRect(s ? w - (i + 1) * cs : i * cs, j * cs, cs, cs); }
    g.font = `150px ${FONT}`; g.lineWidth = 20; g.strokeStyle = '#140826'; g.lineJoin = 'round'; g.strokeText('DEKUJUU DRIFT', w / 2, h / 2 + 8); g.fillStyle = '#ffe03a'; g.fillText('DEKUJUU DRIFT', w / 2, h / 2 + 8);
  });
  box('payback', 2, 1910, 1020, 134, (w, h) => { g.fillStyle = '#1a0714'; g.fillRect(0, 0, w, h); g.shadowColor = MG; g.shadowBlur = 20; g.fillStyle = '#ff6cbb'; fit('PAYBACK NIGHT. HONK TWICE.', 96, w - 50); g.fillText('PAYBACK NIGHT. HONK TWICE.', w / 2, h / 2 + 6); });
  return { tex: tex(c, { aniso: 8 }), wide, tall, extra };
}

/** Eight glowing shop fronts, 2 x 4 cells. */
export function shopAtlas() {
  const W = 2048, H = 1024, [c, g] = canvas(W, H), r = rng(33), out = []; g.fillStyle = '#0b0a10'; g.fillRect(0, 0, W, H);
  const pal = [['#ffd08a', '#c97a2c'], ['#8ff3ff', '#176a86'], ['#ff9fd6', '#7c1a5c'], ['#ffe9b0', '#8f6a24'], ['#ffc27a', '#a34a1a'], ['#b9b4ff', '#3a2f8f'], ['#ffdf8a', '#a0701a'], ['#9dffd0', '#186b52']];
  for (let i = 0; i < 8; i++) {
    const x = (i % 2) * 1024, y = Math.floor(i / 2) * 256, w = 1024, h = 256, [hi, lo] = pal[i];
    g.fillStyle = r.pick(['#191420', '#221813', '#10161f', '#1d1a18']); g.fillRect(x, y, w, h);
    const n = 4, bw = w / n;
    for (let k = 0; k < n; k++) {
      const bx = x + k * bw + 14, door = k === i % 4, shut = !door && r() < 0.16, top = y + 62, bh = door ? 188 : 160;
      if (shut) { g.fillStyle = '#2b2a31'; g.fillRect(bx, top, bw - 28, bh); g.fillStyle = 'rgba(0,0,0,.4)'; for (let q = 0; q < 14; q++) g.fillRect(bx, top + q * 12, bw - 28, 4); continue; }
      const gr = g.createLinearGradient(0, top, 0, top + bh); gr.addColorStop(0, hi); gr.addColorStop(0.55, lo); gr.addColorStop(1, '#140c0a'); g.fillStyle = gr; g.fillRect(bx, top, bw - 28, bh);
      for (let q = 0; q < 12; q++) { g.fillStyle = `rgba(${r() < 0.5 ? '20,10,20' : '255,240,210'},${0.18 + r() * 0.35})`; const s = 10 + r() * 34; g.fillRect(bx + r() * (bw - 70), top + bh - s - 14 - (q % 3) * 44, 8 + r() * 28, s); }
      for (let q = 0; q < 3; q++) { g.fillStyle = 'rgba(255,250,225,.9)'; g.beginPath(); g.arc(bx + (q + 0.5) * (bw - 28) / 3, top + 13, 6, 0, 7); g.fill(); }
      g.strokeStyle = '#0a080c'; g.lineWidth = 7; g.strokeRect(bx, top, bw - 28, bh); if (!door) { g.fillStyle = '#0a080c'; g.fillRect(bx + (bw - 28) / 2 - 3, top, 6, bh); }
    }
    // awning
    const a = r.pick([['#8c1f3f', '#e8d8c0'], ['#17606e', '#d9efe8'], ['#8a5a12', '#f3e2b8'], ['#4a2a86', '#d8c8f4']]);
    for (let k = 0; k < 32; k++) { g.fillStyle = a[k % 2]; g.globalAlpha = 0.62; g.fillRect(x + k * 32, y + 26, 32, 40); } g.globalAlpha = 1;
    const sh = g.createLinearGradient(0, y + 26, 0, y + 70); sh.addColorStop(0, 'rgba(0,0,0,.55)'); sh.addColorStop(1, 'rgba(0,0,0,.05)'); g.fillStyle = sh; g.fillRect(x, y + 26, w, 40);
    out.push({ uv: [x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H], col: hi });
  }
  return { tex: tex(c), sprites: out };
}

/** 4 facade styles as a texture array. rgb = wall albedo, alpha = window glass mask. 8 x 8 windows per tile. */
export function facadeArray() {
  const S = 512, N = 4, data = new Uint8Array(S * S * 4 * N), q = S / 8;
  const styles = [ // wall, trim, window rect inside the cell
    ['#7a4f3c', '#a88a6c', [0.24, 0.2, 0.52, 0.62]], ['#4a5162', '#2c3140', [0.05, 0.24, 0.9, 0.56]],
    ['#77675a', '#94836e', [0.32, 0.1, 0.36, 0.76]], ['#5f6068', '#808089', [0.16, 0.22, 0.68, 0.56]],
  ];
  styles.forEach(([wall, trim, w], k) => {
    const [c, g] = canvas(S, S), [mc, mg] = canvas(S, S), r = rng(60 + k); asphalt(g, S, S, wall, 24, 50 + k, 0.12); mg.fillStyle = '#000'; mg.fillRect(0, 0, S, S);
    if (k === 0) { g.fillStyle = 'rgba(0,0,0,.2)'; for (let y = 0; y < S; y += 6) g.fillRect(0, y, S, 1.4); }
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      const x = i * q, y = j * q, X = x + w[0] * q, Y = y + w[1] * q, ww = w[2] * q, hh = w[3] * q;
      g.fillStyle = trim; g.fillRect(X - 3, Y - 3, ww + 6, hh + 6); if (k !== 1) g.fillRect(X - 6, Y + hh + 2, ww + 12, 5);
      g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(X - 6, Y + hh + 7, ww + 12, 3);
      g.fillStyle = '#10141f'; g.fillRect(X, Y, ww, hh);
      const gr = mg.createLinearGradient(0, Y, 0, Y + hh); gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#8a8a8a'); mg.fillStyle = gr; mg.fillRect(X, Y, ww, hh);
      mg.fillStyle = '#000'; const mull = k === 1 ? 3 : k === 3 ? 2 : 1; for (let m = 1; m <= mull; m++) mg.fillRect(X + ww * m / (mull + 1) - 1, Y, 2.5, hh); if (k === 0) mg.fillRect(X, Y + hh * 0.45, ww, 3);
      if (r() < 0.5) { mg.fillStyle = 'rgba(0,0,0,.42)'; mg.fillRect(X, Y, ww, hh * r() * 0.6); } // blinds
    }
    if (k === 2) for (let i = 0; i < 8; i++) { const gr = g.createLinearGradient(i * q - 10, 0, i * q + 10, 0); gr.addColorStop(0, '#5a4c40'); gr.addColorStop(0.5, '#b09c84'); gr.addColorStop(1, '#5a4c40'); g.fillStyle = gr; g.fillRect(i * q - 8, 0, 16, S); }
    if (k === 1 || k === 3) for (let j = 0; j < 8; j++) { g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(0, j * q, S, 3); g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(0, j * q + 3, S, 3); }
    const a = g.getImageData(0, 0, S, S).data, m = mg.getImageData(0, 0, S, S).data, o = k * S * S * 4;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = (y * S + x) * 4, d = o + ((S - 1 - y) * S + x) * 4; data[d] = a[i]; data[d + 1] = a[i + 1]; data[d + 2] = a[i + 2]; data[d + 3] = m[i]; }
  });
  const t = new THREE.DataArrayTexture(data, S, S, N); t.format = THREE.RGBAFormat; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}

/** Foliage atlas (u left to right): [0,.25] tree-fern frond, [.25,.5] palm frond, right half top: leaf spray,
 *  right half bottom: broad leaf [.5,.75], bark [.75,1]. v = 0 is the stem end. */
export function foliageAtlas() {
  const S = 1024, [c, g] = canvas(S, S), r = rng(91); g.lineCap = 'round';
  const leaf = (x, y, a, len, wid, col, rib) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = col; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len * 0.4, -wid, len, 0); g.quadraticCurveTo(len * 0.4, wid, 0, 0); g.fill(); if (rib) { g.strokeStyle = rib; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, 0); g.lineTo(len * 0.9, 0); g.stroke(); } g.restore(); };
  const green = (l) => `hsl(${92 + r() * 20},${52 + r() * 14}%,${l + r() * 9}%)`;
  // tree fern: fine double comb
  for (let i = 0; i < 60; i++) { const t = i / 60, y = 1010 - t * 985, len = 118 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.16)) + 6; for (const s of [-1, 1]) { const a = -Math.PI / 2 + s * (1.28 - t * 0.35); leaf(128, y, a, len, 9.5, green(33)); for (let q = 2; q < 9; q++) { const d = len * q / 9, px = 128 + Math.cos(a) * d, py = y + Math.sin(a) * d; leaf(px, py, a - 1.0, 13 * (1.15 - q / 10), 3.2, green(36)); leaf(px, py, a + 1.0, 13 * (1.15 - q / 10), 3.2, green(30)); } } }
  g.strokeStyle = '#6d7f33'; g.lineWidth = 7; g.beginPath(); g.moveTo(128, 1024); g.lineTo(128, 30); g.stroke();
  // palm: long blades
  for (let i = 0; i < 46; i++) { const t = i / 46, y = 1015 - t * 940, len = 150 * Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.2)) + 18; for (const s of [-1, 1]) { const a = -Math.PI / 2 + s * (0.95 - t * 0.45); leaf(384, y, a, Math.min(len, 124 / Math.max(0.2, Math.abs(Math.cos(a)))), 8.5, green(29), 'rgba(210,230,120,.35)'); } }
  g.strokeStyle = '#93a24a'; g.lineWidth = 8; g.beginPath(); g.moveTo(384, 1024); g.lineTo(384, 60); g.stroke();
  // spray of small tree leaves
  g.strokeStyle = '#54452f'; for (let i = 0; i < 9; i++) { const a = -Math.PI / 2 + (i - 4) * 0.36, L = 150 + r() * 70; g.lineWidth = 5; g.beginPath(); g.moveTo(768, 500); g.quadraticCurveTo(768 + Math.cos(a) * L * 0.5, 480 + Math.sin(a) * L * 0.6, 768 + Math.cos(a) * L, 460 + Math.sin(a) * L * 1.5); g.stroke(); }
  for (let i = 0; i < 270; i++) { const a = -Math.PI * r(), d = Math.sqrt(r()), x = 768 + Math.cos(a) * d * 205, y = 470 + Math.sin(a) * d * 400; leaf(x, y, a + r.range(-1.2, 1.2), 34 + r() * 24, 11 + r() * 5, green(28 + 14 * d), 'rgba(220,240,140,.3)'); }
  // broad leaf
  const lg = g.createLinearGradient(512, 0, 768, 0); lg.addColorStop(0, '#2f7a24'); lg.addColorStop(0.47, '#5cb03a'); lg.addColorStop(0.5, '#c4e07a'); lg.addColorStop(0.53, '#57a836'); lg.addColorStop(1, '#2a7222'); g.fillStyle = lg; g.fillRect(512, 512, 256, 512);
  for (let i = 0; i < 26; i++) for (const s of [-1, 1]) { g.strokeStyle = i % 2 ? 'rgba(18,60,18,.36)' : 'rgba(190,230,120,.28)'; g.lineWidth = 4; g.beginPath(); g.moveTo(640, 512 + i * 21); g.quadraticCurveTo(640 + s * 70, 500 + i * 21, 640 + s * 130, 462 + i * 21); g.stroke(); }
  // bark
  g.fillStyle = '#6b5442'; g.fillRect(768, 512, 256, 512); for (let i = 0; i < 420; i++) { g.fillStyle = r() < 0.5 ? `rgba(30,20,14,${r() * 0.4})` : `rgba(190,160,120,${r() * 0.3})`; g.fillRect(768 + r() * 250, 512 + r() * 480, 2 + r() * 7, 12 + r() * 70); } g.fillStyle = 'rgba(25,16,10,.34)'; for (let i = 0; i < 16; i++) g.fillRect(768, 516 + i * 32, 256, 5);
  const im = g.getImageData(0, 0, S, S).data, data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = (y * S + x) * 4, d = ((S - 1 - y) * S + x) * 4, a = im[i + 3]; if (a < 8) { data[d] = 62; data[d + 1] = 116; data[d + 2] = 38; data[d + 3] = 0; } else { data[d] = im[i]; data[d + 1] = im[i + 1]; data[d + 2] = im[i + 2]; data[d + 3] = a; } }
  const t = new THREE.DataTexture(data, S, S); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}

/** Painted road overlays. uv boxes by name. */
export function decalAtlas() {
  const W = 1024, H = 1024, [c, g] = canvas(W, H), uv = {}; g.clearRect(0, 0, W, H);
  const cell = (n, x, y, w, h, f) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); f(w, h); g.restore(); uv[n] = [x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H]; };
  cell('checker', 0, 0, 1024, 128, (w, h) => { for (let i = 0; i < 24; i++) for (let j = 0; j < 3; j++) { g.fillStyle = (i + j) % 2 ? '#f4f4f4' : '#101014'; g.fillRect(i * w / 24, j * h / 3, w / 24 + 1, h / 3 + 1); } });
  cell('zebra', 0, 128, 1024, 128, (w, h) => { g.fillStyle = '#d3d8df'; for (let i = 0; i < 13; i++) g.fillRect(i * w / 13 + 16, 4, w / 26, h - 8); });
  const ramp = (bg, fg) => (w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { const x = (i + 0.5) * w / 4, y = (j + 0.12) * h / 3, a = w / 8 * 0.78, t = h / 3 * 0.4; g.beginPath(); g.moveTo(x, y); g.lineTo(x + a, y + t); g.lineTo(x + a, y + t * 1.95); g.lineTo(x, y + t * 0.95); g.lineTo(x - a, y + t * 1.95); g.lineTo(x - a, y + t); g.fill(); } g.fillRect(0, 0, w, 10); };
  cell('rampNight', 0, 256, 1024, 256, ramp('#1a1030', '#ffd21f')); cell('rampDay', 0, 512, 1024, 256, ramp('#2c2a2a', '#ffc21f'));
  cell('stripe', 0, 768, 1024, 64, (w, h) => { g.fillStyle = '#17120a'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffc21f'; for (let i = -1; i < 17; i++) { g.beginPath(); g.moveTo(i * 64, h); g.lineTo(i * 64 + 32, h); g.lineTo(i * 64 + 32 + h, 0); g.lineTo(i * 64 + h, 0); g.fill(); } });
  cell('grid', 0, 832, 256, 128, (w, h) => { g.fillStyle = '#eef0f4'; g.fillRect(0, 0, w, 16); g.fillRect(0, 0, 14, h); g.fillRect(w - 14, 0, 14, h); });
  return { tex: tex(c, { aniso: 8 }), uv };
}

