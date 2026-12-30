// All DOM: menus, lobby, HUD, results. No three, no game logic. Events out through on(), data in through show()/updateHud().
import { MAPS, mapById } from './maps.js';
import { PAINTS, ITEMS, DEFAULT_LAPS, POINTS, POINTS_JEEP_WRECK, POINTS_WRECK, MAX_HUMANS } from './config.js';

const asset = (f) => new URL('../assets/' + f, import.meta.url).href;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const LAPS = [1, 2, 3, 5];
const LEVELS = [
  ['Sunday drive', 'The Jeep is polite. For a Jeep.'],
  ['Rush hour', 'Everyone wants the same lane.'],
  ['Road rage', 'He has seen you, and he is speeding up.'],
];
const TIPS = [
  'Hold drift through a corner. The longer the slide, the bigger the boost.',
  'The cliff road has a wall on the right and nothing at all on the left.',
  'A Mega Horn next to a cliff edge is worth five points.',
  'Hold brake while using an item to throw it behind you.',
  'Every time you wreck the Jeep, his armour comes back. So can you.',
  'Drones hunt the kart in front of you. Being first has its downsides.',
  'Far behind? A tailwind picks you up, and the boxes start to hold much better things.',
  'Leading? Save a Chrome Shell for the Wheel Clamp.',
];
const NAMES = ['Hairpin', 'Redline', 'Clutch', 'Slipstream', 'Turbo', 'Handbrake'];

// ---- tiny DOM helper: h('div.cls', {attr, onclick}, ...children). Strings always become text nodes. ----
function h(sel, props, ...kids) {
  const [tag, ...cls] = sel.split('.'), n = document.createElement(tag || 'div');
  if (cls.length) n.className = cls.join(' ');
  if (props && (props.nodeType || typeof props !== 'object' || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const k in props) {
    const v = props[k]; if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'html') n.innerHTML = v; else if (k === 'value') n.value = v; else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(3)) if (c != null && c !== false) n.append(c.nodeType ? c : String(c));
  return n;
}
const svg = (box, inner, cls = '') => `<svg viewBox="${box}" class="${cls}" aria-hidden="true" focusable="false">${inner}</svg>`;

// ---- drawn icons: flat enamel shapes with an ink outline, like the logo ----
const INK = '#0d0b26';
const ICONS = {
  nitro: `<g stroke="${INK}" stroke-width="4" stroke-linejoin="round"><rect x="20" y="18" width="24" height="40" rx="9" fill="#18b7c4"/><path d="M26 18v-7h12v7z" fill="#dfeaff"/><path d="M38 8h12" stroke-linecap="round"/><path d="m35 25-10 15h7l-3 13 11-17h-7z" fill="#ffd21f" stroke-width="3"/></g>`,
  wrench: `<path d="M45 7a14 14 0 0 0-14 19L9 48a6 6 0 0 0 0 8 6 6 0 0 0 8 0l22-22A14 14 0 0 0 57 16l-9 8-7-1-1-7z" fill="#dfeaff" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><path d="m14 50 20-20" stroke="#8fa6d8" stroke-width="4" stroke-linecap="round"/>`,
  drone: `<g stroke="${INK}" stroke-width="4" stroke-linejoin="round"><path d="M14 22h36M14 22v8M50 22v8" stroke-linecap="round" stroke-width="5"/><ellipse cx="14" cy="18" rx="11" ry="4" fill="#ff2f4f"/><ellipse cx="50" cy="18" rx="11" ry="4" fill="#2f7bff"/><rect x="18" y="25" width="28" height="22" rx="9" fill="#eef4ff"/><circle cx="32" cy="36" r="6" fill="#e81e8c"/><path d="M20 47v8M44 47v8" stroke-linecap="round"/></g>`,
  oil: `<g stroke="${INK}" stroke-width="4" stroke-linejoin="round"><path d="M4 50c0-7 11-6 15-9s7-4 14-3 9 4 15 4 13 4 11 9-15 8-28 8S4 57 4 50z" fill="#3a49d8"/><path d="M32 5c9 13 12 17 12 23a12 12 0 0 1-24 0c0-6 3-10 12-23z" fill="#5b4bd6"/></g><path d="M26 28a6 6 0 0 0 5 6" stroke="#ff9ad0" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M17 49h12" stroke="#7ff0ff" stroke-width="4" stroke-linecap="round"/>`,
  paint: `<g stroke="${INK}" stroke-width="4" stroke-linejoin="round"><circle cx="30" cy="37" r="21" fill="#e81e8c"/><path d="M39 14l9 7-5 6-10-7z" fill="#dfeaff"/><path d="M45 14c3-8 9-8 12-3" fill="none" stroke-linecap="round"/></g><path d="M12 34c7-9 14 6 22-2s11 0 14 3a19 19 0 0 1-3 13c-8 3-9-6-17-1s-13 2-16-3z" fill="#18b7c4"/><circle cx="24" cy="27" r="4" fill="#ffd21f"/><circle cx="35" cy="50" r="4" fill="#ff7a1a"/><circle cx="58" cy="10" r="4" fill="#ffd21f"/>`,
  shield: `<path d="M32 5c8 5 15 7 23 7 1 24-6 38-23 47C15 50 8 36 9 12c8 0 15-2 23-7z" fill="#cfe0ff" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><path d="M32 12c5 3 11 5 17 5 0 4 0 8-1 12H16c-1-4-1-8-1-12 6 0 12-2 17-5z" fill="#fff"/><path d="M16 29h32c-1 5-3 9-5 12H21c-2-3-4-7-5-12z" fill="#7a2fd0"/><path d="M21 41h22c-3 4-6 8-11 11-5-3-8-7-11-11z" fill="#ff9ad0"/>`,
  horn: `<g stroke="${INK}" stroke-width="4" stroke-linejoin="round"><path d="M8 27h14L44 12v40L22 37H8z" fill="#ffd21f"/><path d="M13 37l4 17h9l-4-16z" fill="#ff7a1a"/></g><path d="M51 22c5 6 5 14 0 20M57 15c8 10 8 24 0 34" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/>`,
};
const itemSvg = (id) => svg('0 0 64 64', ICONS[id] || '');
const GLYPH = {
  back: '<path d="M40 12 20 32l20 20" fill="none" stroke="currentColor" stroke-width="9" stroke-linejoin="round" stroke-linecap="round"/>',
  pause: '<path d="M18 12h10v40H18zM36 12h10v40H36z" fill="currentColor"/>',
  play: '<path d="M18 10v44l36-22z" fill="currentColor"/>',
  cliff: `<path d="M32 5 60 57H4z" fill="#ffd21f" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/><path d="M15 50V37h14v13" fill="${INK}"/><path d="m35 28 11 4-3 9-10-4z" fill="${INK}"/>`,
  uturn: `<path d="M32 3 61 32 32 61 3 32z" fill="#ff2f4f" stroke="#fff" stroke-width="4" stroke-linejoin="round"/><path d="M25 46V28a8 8 0 0 1 16 0v6" fill="none" stroke="#fff" stroke-width="6"/><path d="M32 32h18l-9 12z" fill="#fff"/>`,
  boom: `<path d="m32 3 7 14 15-6-5 15 13 7-14 6 5 16-15-6-7 13-7-13-14 5 5-15L2 32l13-7-5-14 15 6z" fill="#ff7a1a" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><path d="m32 19 4 8 8-2-3 7 6 4-8 2 1 8-8-4-7 4 1-8-7-3 7-4-3-7 7 2z" fill="#ffd21f"/>`,
};
const glyph = (id) => svg('0 0 64 64', GLYPH[id]);

/** Tie-dye enamel with polka dots, painted from a paint job's colours. Tiles horizontally. */
function dye(paint, W = 512, H = 192) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), C = paint.colors;
  c.width = W; c.height = H; let s = 7 + paint.id.length * 13 + paint.id.charCodeAt(0);
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.fillStyle = C[0]; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 26; i++) {
    const x = rnd() * W, y = rnd() * H, r = 50 + rnd() * 70, col = C[i % 4 === 3 ? 0 : (i % 4) + (i % 8 === 6 ? 1 : 0)] || C[0];
    for (const o of [-W, 0, W]) {
      const q = g.createRadialGradient(x + o, y, 0, x + o, y, r); q.addColorStop(0, col); q.addColorStop(.45, col); q.addColorStop(1, col + '00');
      g.fillStyle = q; g.fillRect(x + o - r, y - r, r * 2, r * 2);
    }
  }
  for (let i = 0; i < 38; i++) {
    const x = 14 + rnd() * (W - 28), y = rnd() * H, r = 3 + rnd() * 6;
    g.fillStyle = C[(i * 2 + 4) % C.length]; g.beginPath(); g.ellipse(x, y, r * 1.15, r, 0, 0, 7); g.fill();
  }
  return c.toDataURL('image/png');
}

const fmtTime = (t) => t == null || !isFinite(t) ? '' : `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const tenths = (t) => fmtTime(t) + '.' + Math.floor((t * 10) % 10);
const ORD = ['', 'st', 'nd', 'rd', 'th', 'th', 'th', 'th', 'th'];
const KIND_COLOR = { jeep: '#c9cf5a', police: '#7fb0ff' };

export class UI {
  constructor(root) {
    this.root = root; root.classList.add('ui');
    this._fn = {}; this.screen = null; this._stack = []; this._c = {}; this._data = {};
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this._load();
    this.portraits = { hero: PAINTS.map((_, i) => asset(`hero-${i}.webp`)), jeep: asset('jeep.webp'), shock: asset('jeep-shock.webp'), police: asset('police.webp') };
    this._dyes = PAINTS.map((p) => dye(p));
    this._icons = {};
    this._buildHud();
    this.layer = h('div.layer'); this._toasts = h('div.toasts', { role: 'status', 'aria-live': 'polite' });
    root.append(this.hud, this.layer, this._toasts);
    this._theme();
    addEventListener('keydown', (e) => this._key(e), true);
    addEventListener('resize', () => this._layout());
    root.addEventListener('pointerover', (e) => { const b = e.target.closest?.('button'); if (b && b !== this._hover && e.pointerType === 'mouse' && b.closest('.screen')) this.emit('ui', 'uiMove'); this._hover = b; });
    root.addEventListener('click', (e) => { const b = e.target.closest?.('button'); if (b) this.emit('ui', b.dataset.snd || 'uiClick'); }, true);
    this._layout();
    document.getElementById('boot')?.remove();
  }

  on(ev, fn) { (this._fn[ev] ||= []).push(fn); return this; }
  emit(ev, data) { for (const f of this._fn[ev] || []) f(data); }

  // ---- remembered things ----
  _load() {
    let s = {}; try { s = JSON.parse(localStorage.getItem('dekujuu-drift') || '{}'); } catch { /* private mode */ }
    const p = s.profile || {}, o = s.settings || {}, num = (v, d) => typeof v === 'number' && isFinite(v) ? clamp(v, 0, 1) : d;
    this.profile = { name: String(p.name || NAMES[Math.random() * NAMES.length | 0]).slice(0, 14), paint: PAINTS[p.paint] ? p.paint : 0 };
    this.settings = {
      music: num(o.music, .6), sfx: num(o.sfx, .8), quality: ['low', 'high', 'auto'].includes(o.quality) ? o.quality : 'auto',
      touch: typeof o.touch === 'boolean' ? o.touch : matchMedia('(pointer: coarse)').matches, shake: typeof o.shake === 'boolean' ? o.shake : !this.reduced,
    };
    this.race = { laps: LAPS.includes(s.race?.laps) ? s.race.laps : DEFAULT_LAPS, difficulty: [0, 1, 2].includes(s.race?.difficulty) ? s.race.difficulty : 1, map: mapById(s.race?.map).id };
  }
  _save() { try { localStorage.setItem('dekujuu-drift', JSON.stringify({ profile: this.profile, settings: this.settings, race: this.race })); } catch { /* private mode */ } }
  _theme() {
    const p = PAINTS[this.profile.paint], st = document.documentElement.style;
    st.setProperty('--dye', `url(${this._dyes[this.profile.paint]})`);
    p.colors.forEach((c, i) => st.setProperty('--p' + i, c));
  }
  _setProfile(o) { Object.assign(this.profile, o); this._save(); this._theme(); this.emit('profile', { ...this.profile }); }

  setPortraits(p) { Object.assign(this.portraits, p); this._jeepFace = null; for (const i of this.root.querySelectorAll('[data-face]')) this._srcFace(i); }
  _srcFace(img) {
    const [k, n] = img.dataset.face.split(':'), u = k === 'hero' ? this.portraits.hero[n] || this.portraits.hero[0] : this.portraits[k];
    img.setAttribute(img.tagName === 'image' ? 'href' : 'src', u || '');
  }
  _face(kind, paint = 0, cls = '') {
    const i = h('img', { 'data-face': kind === 'hero' ? 'hero:' + paint : kind, alt: '', draggable: 'false' }); this._srcFace(i);
    return h('span.lamp' + (cls ? '.' + cls : ''), i);
  }
  setItemIcons(map) { for (const k in map) this._icons[k] = typeof map[k] === 'string' ? map[k] : map[k].toDataURL(); this._c.item = null; }
  _icon(id) { const n = h('span.ico', { html: this._icons[id] ? '' : itemSvg(id) }); if (this._icons[id]) n.append(h('img', { src: this._icons[id], alt: '' })); return n; }

  // ==== screens ===============================================================================================
  /** Show a screen (null hides all menus). Re-calling the current screen updates it in place where possible. */
  show(name, data = {}) { this._stack = []; this._open(name, data); }
  /** Menu-internal navigation: remembers where Back goes. */
  _go(name, data = {}) { this._stack.push([this.screen, this._data]); this._open(name, data); }
  _back() {
    const p = this._stack.pop(); this.emit('ui', 'uiBack');
    if (p) this._open(...p); else if (this.screen !== 'title') this._open('title', {});
  }

  _open(name, data) {
    data ||= {};
    const same = name === this.screen && this._update;
    this._data = data;
    if (same) { this._update(data); return; }
    this._cleanup?.(); this._cleanup = this._update = this._onBack = null;
    const prev = this.screen; this.screen = name;
    document.documentElement.dataset.screen = name || 'none';
    this.hud.hidden = name !== 'hud';
    this.layer.textContent = '';
    if (name && name !== 'hud') {
      const el = this['_s_' + name](data);
      el.classList.add('screen', 's-' + name); this.layer.append(el);
      const f = el.querySelector('[data-first]') || el.querySelector('button.main, button');
      if (f && !(f.tagName === 'INPUT' && matchMedia('(pointer: coarse)').matches)) f.focus({ preventScroll: true });
      this._padLoop();
    } else document.activeElement?.blur?.();
    if (name === 'hud') { if (prev !== 'pause' && prev !== 'settings' && prev !== 'help') this._resetHud(); this._layout(); }
    this.emit('screen', name);
  }

  _btn(label, fn, cls = '', attrs = {}) { return h('button.btn' + (cls ? '.' + cls : ''), { type: 'button', onclick: fn, ...attrs }, h('span', label)); }
  _slab(title, body, foot, { wide, back = true, lead } = {}) {
    return h('section', { 'aria-label': title },
      h('div.slab' + (wide ? '.wide' : ''),
        h('div.slab-bg', h('i')),
        h('header', back && h('button.back', { type: 'button', 'aria-label': 'Back', 'data-snd': 'uiBack', onclick: () => this._goBack(), html: glyph('back') }), h('div', h('h1', title), lead && h('p.lead', lead))),
        h('div.body', body), foot && h('footer', foot)));
  }
  _goBack() { if (this._onBack) this._onBack(); else this._back(); }

  _seg(label, options, value, onpick, hint) {
    const note = h('p.hint', hint ? hint(value) : ''), row = h('div.seg', { role: 'radiogroup', 'aria-label': label });
    const set = (v) => { [...row.children].forEach((b, i) => b.setAttribute('aria-checked', String(options[i][0] === v))); if (hint) note.textContent = hint(v); };
    for (const [v, text] of options) row.append(h('button', { type: 'button', role: 'radio', onclick: () => { set(v); onpick(v); } }, h('span', text)));
    set(value);
    const f = h('div.field', h('h2', label), row, hint && note); f.set = set; return f;
  }
  /** The circuit from above, as a line. */
  _lapLine(map) {
    const p = map.points.map((q) => [q[0], q[1]]), lo = [0, 1].map((k) => Math.min(...p.map((q) => q[k]))), hi = [0, 1].map((k) => Math.max(...p.map((q) => q[k]))), k = Math.min(56 / (hi[0] - lo[0]), 30 / (hi[1] - lo[1]));
    const at = ([x, z]) => `${(32 + (x - (lo[0] + hi[0]) / 2) * k).toFixed(1)} ${(18 + (z - (lo[1] + hi[1]) / 2) * k).toFixed(1)}`;
    return h('i.lapline', { html: svg('0 0 64 36', `<path d="M${p.map(at).join('L')}Z" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linejoin="round"/>`) });
  }
  /** Links to the sources of the map, where the licence asks for a credit. */
  _credit(map) { return (map.credits || []).flatMap(([text, href], i) => [i ? ' · ' : '', h('a.credit', { href, target: '_blank', rel: 'noopener' }, text)]).filter(Boolean); }
  _mapField(onpick) {
    const credit = h('p.hint'), show = (id) => credit.replaceChildren(...this._credit(mapById(id)));
    const f = this._seg('Map', MAPS.map((m) => [m.id, [this._lapLine(m), m.name]]), this.race.map, (v) => { this.race.map = v; this._save(); show(v); onpick?.(); this.emit('map', v); }, (v) => mapById(v).blurb);
    f.classList.add('maps'); f.append(credit); show(this.race.map); return f;
  }
  _raceFields(onpick) {
    return [
      this._mapField(onpick),
      this._seg('Laps', LAPS.map((l) => [l, l]), this.race.laps, (v) => { this.race.laps = v; this._save(); onpick?.(); }),
      this._seg('Traffic mood', LEVELS.map((l, i) => [i, l[0]]), this.race.difficulty, (v) => { this.race.difficulty = v; this._save(); onpick?.(); }, (v) => LEVELS[v][1]),
    ];
  }
  _car(i) {
    const id = 'car' + i + '-' + (this._uid = (this._uid || 0) + 1), hair = PAINTS[i].hair;
    const n = h('span.car', { html: svg('0 0 124 70', `<defs><clipPath id="${id}"><path d="M5 50C1 38 6 31 20 30l24-1c8 5 20 5 26-1 20-2 40-1 47 9 4 5 4 11 1 15l-17-1a13 13 0 0 0-26 0H46a13 13 0 0 0-26 0z"/></clipPath><clipPath id="${id}h"><circle cx="56" cy="17" r="15"/></clipPath></defs>
      <path d="M78 31 70 12" stroke="${hair}" stroke-width="4" stroke-linecap="round"/><circle cx="56" cy="17" r="16.5" fill="${INK}"/><image data-face="hero:${i}" x="40" y="1" width="32" height="32" clip-path="url(#${id}h)"/>
      <path d="M5 50C1 38 6 31 20 30l24-1c8 5 20 5 26-1 20-2 40-1 47 9 4 5 4 11 1 15l-17-1a13 13 0 0 0-26 0H46a13 13 0 0 0-26 0z" fill="${INK}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
      <image href="${this._dyes[i]}" x="0" y="26" width="124" height="30" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"/><path d="M10 36c20-5 80-6 102 0" stroke="#fff" stroke-width="2.5" opacity=".5" fill="none" stroke-linecap="round"/>
      <g stroke="${INK}" stroke-width="4"><circle cx="33" cy="53" r="11" fill="#dfeaff"/><circle cx="88" cy="53" r="11" fill="#dfeaff"/><circle cx="115" cy="40" r="5" fill="#fff"/></g><circle cx="33" cy="53" r="4" fill="${INK}"/><circle cx="88" cy="53" r="4" fill="${INK}"/>`) });
    this._srcFace(n.querySelector('[data-face]')); return n;
  }
  /** Name + paint job. Used by solo, online and the lobby. */
  _driver() {
    const nm = h('input.text', { type: 'text', maxlength: 14, value: this.profile.name, autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done', 'aria-label': 'Driver name',
      oninput: () => this._setProfile({ name: nm.value.trim().slice(0, 14) || 'Driver' }), onblur: () => { nm.value = this.profile.name; } });
    const row = h('div.paints', { role: 'radiogroup', 'aria-label': 'Paint job' });
    const mark = () => [...row.children].forEach((b, i) => b.setAttribute('aria-checked', String(i === this.profile.paint)));
    PAINTS.forEach((p, i) => row.append(h('button', { type: 'button', role: 'radio', onclick: () => { this._setProfile({ paint: i }); mark(); } }, this._car(i), h('span', p.name))));
    mark();
    return [h('div.field', h('h2', 'Driver'), nm), h('div.field', h('h2', 'Paint job'), row)];
  }

  _s_title() {
    const go = (n) => () => this._go(n);
    return h('section', { 'aria-label': 'Dekujuu Drift' }, h('div.scrim'),
      h('div.t-head', h('img.logo', { src: asset('logo.svg'), alt: 'Dekujuu Drift', width: 1000, height: 470 }), h('p.tag', 'He took your brakes. Take him off the cliff.')),
      h('nav.menu', this._btn('Play solo', go('solo'), 'big', { 'data-first': true }), this._btn('Play with friends', go('online'), 'big'),
        h('div.small', this._btn('How to play', go('help')), this._btn('Settings', go('settings')), this._btn('Watch the recap', go('recap')))));
  }

  _s_solo() {
    return this._slab('Solo race', [...this._driver(), ...this._raceFields()],
      this._btn('Start race', () => this.emit('solo', { ...this.profile, ...this.race }), 'main', { 'data-first': true }),
      { lead: 'You, the Jeep, and six cars that only wanted to get home.' });
  }

  _s_online(data) {
    const code = h('input.plate-in', { type: 'text', maxlength: 5, placeholder: 'ABCDE', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', enterkeyhint: 'go', 'aria-label': 'Room code',
      oninput: () => { code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); jb.disabled = busy || code.value.length < 5; err.textContent = ''; },
      onkeydown: (e) => { if (e.key === 'Enter' && !jb.disabled) { e.preventDefault(); jb.click(); } } });
    let busy = false;
    const err = h('p.err', { role: 'alert' });
    const jb = this._btn('Join room', () => { set({ busy: 'join' }); this.emit('join', { code: code.value, ...this.profile }); }, 'main');
    const hb = this._btn('Create a room', () => { set({ busy: 'host' }); this.emit('host', { ...this.profile }); }, 'main');
    const set = (d) => {
      busy = !!d.busy; if (d.code) code.value = String(d.code).toUpperCase().slice(0, 5);
      err.textContent = d.error || ''; hb.disabled = busy; jb.disabled = busy || code.value.length < 5;
      jb.firstChild.textContent = busy && d.busy !== 'host' ? 'Joining' : 'Join room'; hb.firstChild.textContent = d.busy === 'host' ? 'Opening the room' : 'Create a room';
    };
    set(data); this._update = set;
    if (data.code) jb.dataset.first = ''; else hb.dataset.first = '';
    return this._slab('Play with friends', [
      h('div.duo', h('div.field.join', h('h2', 'Got a code?'), h('div.plate', code), jb), h('div.field.join', h('h2', 'No code yet?'), h('p.hint', `Open a room and send the link. Up to ${MAX_HUMANS} drivers.`), hb)), err,
      ...this._driver()], null, { lead: 'Everyone drives a purple-haired grudge. One Jeep to share.' });
  }

  _s_lobby(data) {
    this._onBack = () => { this.emit('leave'); if (this.screen === 'lobby') { this._stack = []; this._open('online', {}); } };
    const code = h('strong'), grid = h('ol.grid'), foot = h('div.lob-foot'), side = h('div');
    const copy = this._btn('Copy invite link', async () => {
      const link = this._data.link || this._data.code;
      let ok = false; try { await navigator.clipboard.writeText(link); ok = true; } catch { const t = h('textarea', { value: link, style: 'position:fixed;opacity:0' }); document.body.append(t); t.select(); try { ok = document.execCommand('copy'); } catch { /* no clipboard */ } t.remove(); copy.focus(); }
      copy.firstChild.textContent = ok ? 'Link copied' : 'Copy failed. Read out the code'; clearTimeout(this._ct); this._ct = setTimeout(() => { copy.firstChild.textContent = 'Copy invite link'; }, 2200);
    });
    let ready = false, host = null, note, act, mood, credit;
    const build = (d) => {
      host = !!d.isHost; foot.textContent = side.textContent = '';
      note = h('p.hint');
      if (host) {
        side.append(...this._raceFields(() => this.emit('options', { ...this.race })));
        act = this._btn('Start race', () => this.emit('startRace', { ...this.race }), 'main', { 'data-first': true });
      } else {
        mood = h('p.lead'); credit = h('p.hint'); side.append(mood, credit);
        act = this._btn('Ready', () => { ready = !ready; this.emit('ready', { ready }); paintReady(); }, 'main', { 'data-first': true, 'aria-pressed': 'false' });
      }
      foot.append(act, note);
    };
    const paintReady = () => { act.setAttribute('aria-pressed', String(ready)); act.firstChild.textContent = ready ? 'Ready. Undo' : 'I am ready'; };
    const set = (d) => {
      if (host !== !!d.isHost) build(d);
      code.textContent = d.code || '';
      const ps = d.players || [], me = ps.find((p) => p.id === d.myId);
      grid.textContent = '';
      for (let i = 0; i < Math.max(MAX_HUMANS, ps.length); i++) {
        const p = ps[i];
        grid.append(p ? h('li' + (p.id === d.myId ? '.me' : ''), this._face('hero', p.paint), h('span.who', h('b', p.name || 'Driver'), h('small', [p.isHost ? 'Host' : p.ready ? 'Ready' : 'Getting ready', p.id === d.myId ? 'you' : p.ping != null && !p.isHost ? Math.round(p.ping) + ' ms' : null].filter(Boolean).join(', '))), h('i.led' + (p.isHost || p.ready ? '.on' : '')))
          : h('li.empty', 'Free grid spot'));
      }
      const wait = ps.filter((p) => !p.isHost && !p.ready).length;
      if (host) note.textContent = ps.length < 2 ? 'Nobody else is here yet. The Jeep will keep you company.' : wait ? `${wait} ${wait > 1 ? 'drivers are' : 'driver is'} still getting ready.` : 'Everyone is ready.';
      else { if (me && !!me.ready !== ready) ready = !!me.ready; paintReady(); note.textContent = ready ? 'Waiting for the host to start.' : ''; const map = d.map && mapById(d.map); credit.replaceChildren(...(map ? this._credit(map) : [])); mood.textContent = d.laps ? `${map ? map.name + ', ' : ''}${d.laps} ${d.laps > 1 ? 'laps' : 'lap'}${LEVELS[d.difficulty] ? ', ' + LEVELS[d.difficulty][0].toLowerCase() : ''}. The host picks the race.` : 'The host picks the race.'; }
    };
    const el = this._slab('Starting grid', h('div.cols',
      h('div', h('div.field.room', h('div.plate', h('small', 'Room code'), code), copy), h('div.field', h('h2', 'Drivers'), grid)),
      h('div', side, ...this._driver())), foot, { wide: true });
    set(data); this._update = set; return el;
  }

  _s_loading(data) {
    const bar = h('i'), msg = h('p.lead'), tip = h('p.tip'); let i = Math.random() * TIPS.length | 0;
    const next = () => { tip.textContent = TIPS[i++ % TIPS.length]; }; next(); const t = setInterval(next, 4500); this._cleanup = () => clearInterval(t);
    const set = (d) => { msg.textContent = d.text || 'Loading the road'; bar.parentNode.classList.toggle('idle', d.progress == null); if (d.progress != null) bar.style.transform = `scaleX(${clamp(d.progress, 0, 1)})`; };
    const el = h('section', { 'aria-label': 'Loading' }, h('img.logo', { src: asset('logo.svg'), alt: '', width: 1000, height: 470 }), h('div.bar', bar), msg, tip);
    set(data); this._update = set; return el;
  }

  _s_pause(data) {
    const resume = () => this.emit('resume'); this._onBack = resume;
    return this._slab('Paused', h('nav.menu', this._btn('Resume', resume, 'big', { 'data-first': true }), (!data.online || data.canRestart) && this._btn('Restart race', () => this.emit('restart')),
      this._btn('How to play', () => this._go('help')), this._btn('Settings', () => this._go('settings')), this._btn(data.online ? 'Leave race' : 'Quit race', () => this.emit('quit'))),
    null, { back: false, lead: data.online ? 'The race goes on without you.' : 'The Jeep is waiting. He is not good at it.' });
  }

  _s_settings() {
    const S = this.settings, put = () => { this._save(); this.emit('settings', { ...S }); };
    const slide = (k, label) => { const o = h('output'), r = h('input.range', { type: 'range', min: 0, max: 100, step: 5, 'aria-label': label, oninput: () => { S[k] = r.value / 100; paint(); put(); } }); r.value = Math.round(S[k] * 100); const paint = () => { r.style.setProperty('--v', r.value + '%'); o.textContent = r.value; }; paint(); return h('div.field.line', h('h2', label), r, o); };
    const flip = (k, label, hint) => { const b = h('button.flip', { type: 'button', role: 'switch', 'aria-checked': String(S[k]), 'aria-label': label, onclick: () => { S[k] = !S[k]; b.setAttribute('aria-checked', String(S[k])); put(); } }, h('i')); return h('div.field.line', h('div', h('h2', label), h('p.hint', hint)), b); };
    return this._slab('Settings', [slide('music', 'Music'), slide('sfx', 'Engine and effects'),
      this._seg('Graphics', [['auto', 'Auto'], ['low', 'Fast'], ['high', 'Pretty']], S.quality, (v) => { S.quality = v; put(); }, (v) => ({ auto: 'Drops detail if the frame rate falls.', low: 'Fewer reflections, more frames.', high: 'Everything on. Bring a graphics card.' })[v]),
      flip('shake', 'Camera shake', 'Bumps, blasts and landings move the camera.'), flip('touch', 'Touch controls', 'Thumb steering with on-screen pedals.')],
    this._btn('Done', () => this._goBack(), 'main', { 'data-first': true, 'data-snd': 'uiBack' }));
  }

  _s_help() {
    const k = (...a) => a.map((x) => h('kbd', x));
    const rows = [['Steer', k('A', 'D'), 'Left stick', 'Left thumb'], ['Go', k('W'), 'RT or A', 'Automatic'], ['Brake, reverse', k('S'), 'LT', 'Brake pedal'], ['Drift', k('Space'), 'RB or B', 'Big button'],
      ['Use item', k('E'), 'X or LB', 'Lamp button'], ['Throw it backwards', k('S', 'E'), 'LT + X', 'Brake, then item'], ['Look back', k('C'), 'Y', ''], ['Pause', k('Esc'), 'Start', 'Top button']];
    return this._slab('How to play', [
      h('div.cols',
        h('div', h('h2', 'The job'), h('p', `Finish high and wreck the Jeep. He has ${100} armour: ram him, hit him with items, or push him off the cliff road, where the left side is just air.`),
          h('p', `First place pays ${POINTS[0]} points, then ${POINTS.slice(1, 4).join(', ')} and so on. Each Jeep wreck adds ${POINTS_JEEP_WRECK}, any other wreck ${POINTS_WRECK}. Most points wins.`),
          h('h2', 'Drifting'), h('p', 'Hold drift while turning. The sparks change colour three times. Let go for a boost, bigger with each colour.')),
        h('div', h('table.keys', h('thead', h('tr', ['', 'Keyboard', 'Gamepad', 'Touch'].map((x) => h('th', { scope: 'col' }, x)))), h('tbody', rows.map((r) => h('tr', h('th', { scope: 'row' }, r[0]), h('td', r[1]), h('td', r[2]), h('td', r[3])))))),
      ), h('h2', 'What is in the boxes'), h('ul.items', Object.entries(ITEMS).map(([id, it]) => h('li', this._icon(id), h('div', h('b', it.name), h('p', it.blurb)))))],
    this._btn('Got it', () => this._goBack(), 'main', { 'data-first': true, 'data-snd': 'uiBack' }), { wide: true });
  }

  _s_recap() {
    const CAP = [[0, 'Previously, on a perfectly nice road...'], [2.4, 'No mirrors. No signal. No idea.'], [4.4, 'You drove off. Your brakes stayed behind.'], [7.4, 'Then the road ran out.'], [9.6, ''], [12.2, 'This time, it\'s his turn.']];
    const v = h('video', { src: asset('recap.mp4'), playsinline: true, preload: 'auto', 'aria-label': 'Film recap: the Jeep rams you, and your brakeless car flies off a cliff' });
    const cap = h('p.cap', { 'aria-live': 'polite' }), skip = this._btn('Skip', () => done(), '', { 'data-first': true }), t0 = performance.now(); let over = false, tm, last;
    const done = () => {
      if (over) return; over = true; clearTimeout(tm); v.pause();
      const internal = this._stack.length; this.emit('recapDone');
      if (this.screen === 'recap' && internal) this._back();
    };
    this._onBack = done;
    this._anyKey = () => { if (performance.now() - t0 > 350) done(); };
    this._cleanup = () => { over = true; clearTimeout(tm); v.pause(); v.removeAttribute('src'); v.load(); this._anyKey = null; };
    v.addEventListener('timeupdate', () => { let c = ''; for (const [t, s] of CAP) if (v.currentTime >= t) c = s; if (c !== last) { last = c; cap.textContent = c; cap.classList.toggle('final', c === CAP.at(-1)[1]); if (c && !this.reduced) { cap.classList.remove('in'); void cap.offsetWidth; cap.classList.add('in'); } } });
    v.addEventListener('ended', () => { tm = setTimeout(done, 1600); });
    v.addEventListener('error', () => { if (!over) { cap.textContent = 'The Jeep rammed you, your brakes failed, and you met a cliff.'; tm = setTimeout(done, 3500); } });
    v.volume = clamp(Math.max(this.settings.music, this.settings.sfx), 0, 1);
    v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
    return h('section', { 'aria-label': 'Recap', onclick: () => this._anyKey?.() }, v, cap, skip);
  }

  _s_results(data) {
    const head = h('h1'), quote = h('blockquote'), who = h('span'), body = h('tbody'), foot = h('div.lob-foot');
    const set = (d) => {
      const rows = [...(d.rows || [])].sort((a, b) => b.points - a.points || (a.rank || 99) - (b.rank || 99)), hit = d.jeepWrecksByMe > 0, won = !!d.won;
      head.textContent = won && hit ? 'Payback served' : won ? 'You won. He got away' : hit ? 'Lost the race, won the argument' : 'He got away with it';
      quote.textContent = won && hit ? 'Fine. I should have checked my mirrors.' : won ? 'Good race. My jeep still has all its doors, though.' : hit ? 'I would like to speak to whoever designed that cliff.' : 'Brakes come as standard, you know. Usually.';
      who.replaceChildren(this._face(hit ? 'shock' : 'jeep', 0, 'huge'));
      body.replaceChildren(...rows.map((r, i) => h('tr' + (r.me ? '.me' : ''), h('td.n', i + 1), h('td.who', h('div', this._face(r.kind || 'hero', r.paint), h('b', r.name))),
        h('td.opt', r.finished ? `${r.rank}${ORD[r.rank] || 'th'}, ${tenths(r.time || 0)}` : 'Still out there'), h('td.opt', r.jeepWrecks || '-'), h('td.opt', r.wrecks || '-'), h('td.pts', r.points))));
      const had = foot.contains(document.activeElement); const can = d.canAgain !== false;
      foot.replaceChildren(can ? this._btn(d.online ? 'Race again together' : 'Race again', () => this.emit('again'), 'main', { 'data-first': true }) : h('p.hint', 'Waiting for the host to start the next race.'),
        this._btn(d.online ? 'Leave room' : 'Back to menu', () => this.emit('quit')));
      if (had) foot.querySelector('button').focus();
    };
    set(data); this._update = set; this._onBack = () => {};
    const el = this._slab('', [h('table.board', h('thead', h('tr', h('th'), h('th', 'Driver'), h('th.opt', 'Finish'), h('th.opt', 'Jeep wrecks'), h('th.opt', 'Other wrecks'), h('th.pts', 'Points'))), body),
      h('p.hint', `Points are your finishing place, plus ${POINTS_JEEP_WRECK} for each Jeep wreck and ${POINTS_WRECK} for any other.`)], foot, { wide: true, back: false });
    el.setAttribute('aria-label', 'Results'); el.querySelector('h1').replaceWith(head);
    el.append(h('figure.jeepsays', who, quote)); return el;
  }

  // ==== menu navigation: arrows, Enter, Esc, gamepad ==============================================================
  _menuOpen() { return this.screen && this.screen !== 'hud' && this.layer.firstChild; }
  _key(e) {
    if (!this._menuOpen()) return;
    if (this._anyKey && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) this._anyKey(); return; }
    const t = e.target, typing = t.tagName === 'INPUT' && t.type !== 'range';
    if (e.key === 'Escape' || (e.code === 'KeyP' && this.screen === 'pause')) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) this._goBack(); return; }
    const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key]
      || (!typing && { KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0] }[e.code]);
    if (!d || e.metaKey || e.ctrlKey || e.altKey) return;
    if (d[0] && (typing || t.type === 'range')) return;             // caret and slider keep left/right
    e.preventDefault(); this._move(d[0], d[1]);
  }
  _move(dx, dy) {
    const all = [...this.layer.querySelectorAll('button:not(:disabled), input')].filter((n) => n.offsetParent), cur = document.activeElement;
    if (!all.includes(cur)) { (this.layer.querySelector('[data-first]') || all[0])?.focus(); return; }
    const a = cur.getBoundingClientRect(); let best = null, bs = Infinity;
    for (const n of all) {
      if (n === cur) continue; const b = n.getBoundingClientRect();
      const gap = (lo1, hi1, lo2, hi2) => Math.max(0, lo2 - hi1, lo1 - hi2);
      const main = dx ? (dx > 0 ? b.left - a.right : a.left - b.right) : (dy > 0 ? b.top - a.bottom : a.top - b.bottom); if (main < -6) continue;
      const off = dx ? gap(a.top, a.bottom, b.top, b.bottom) : gap(a.left, a.right, b.left, b.right); if (dx && off > 4) continue;
      const sc = Math.max(0, main) + off * 2 + Math.abs(dx ? b.top - a.top : b.left - a.left) * .05; if (sc < bs) { bs = sc; best = n; }
    }
    if (best) { best.focus(); best.scrollIntoView({ block: 'nearest' }); this.emit('ui', 'uiMove'); }
    else if (dy) { const s = this.layer.querySelector('.body'); if (s) s.scrollBy(0, dy * 80); }
  }
  _padLoop() {
    if (this._padOn || !navigator.getGamepads) return; this._padOn = true; let was = null, rep = 0;
    const step = () => {
      if (!this._menuOpen()) { this._padOn = false; return; }
      requestAnimationFrame(step);
      let p = null; for (const g of navigator.getGamepads()) if (g?.connected) { p = g; break; } if (!p) return;
      const b = (i) => !!p.buttons[i]?.pressed, x = p.axes[0] || 0, y = p.axes[1] || 0, now = performance.now();
      const s = { a: b(0), b: b(1), start: b(9), dx: b(14) || x < -.6 ? -1 : b(15) || x > .6 ? 1 : 0, dy: b(12) || y < -.6 ? -1 : b(13) || y > .6 ? 1 : 0 };
      if (was) {
        if (this._anyKey && ((s.a && !was.a) || (s.b && !was.b) || (s.start && !was.start))) { this._anyKey(); was = s; return; }
        if (s.dx !== was.dx || s.dy !== was.dy) rep = 0;
        if ((s.dx || s.dy) && now > rep) {
          rep = now + (rep ? 130 : 340); const f = document.activeElement;
          if (s.dx && f?.type === 'range') { s.dx > 0 ? f.stepUp() : f.stepDown(); f.dispatchEvent(new Event('input')); } else this._move(s.dx, s.dx ? 0 : s.dy);
        }
        if (s.a && !was.a) { const f = document.activeElement; if (f?.tagName === 'BUTTON') f.click(); }
        if (s.b && !was.b) this._goBack();
        if (s.start && !was.start && this.screen === 'pause') this._goBack();
      }
      was = s;
    };
    requestAnimationFrame(step);
  }

  // ==== HUD =======================================================================================================
  _buildHud() {
    const E = this.E = {}; const e = (k, sel, ...a) => (E[k] = h(sel, ...a));
    this.hud = h('div.hud', { hidden: true },
      e('lines', 'div.h-lines', h('i')), e('splat', 'canvas.h-splat'), e('flash', 'div.h-flash'), e('tags', 'div.h-tags'), e('smoke', 'div.h-smoke', h('i')),
      h('div.h-pos', h('div.rank', e('rank', 'b', '1'), h('span', e('ord', 'i', 'st'), e('total', 'small', '/8'))), h('div.sub', e('lap', 'span.lap'), e('time', 'span.time')), h('div.sub', e('pts', 'span.pts'), e('ping', 'span.ping')), h('div.sub.gap', e('gap', 'span'), e('wind', 'b')), e('feed', 'div.h-feed')),
      e('jeep', 'div.h-jeep', e('jface', 'span.jf', this._jf = this._face('jeep')), h('div', h('div.jt', h('b', 'Jeep'), e('jdist', 'span'), e('jwr', 'em')), h('div.jbar', e('jghost', 'u'), e('jarm', 'i')))),
      e('map', 'canvas.h-map', { 'aria-hidden': 'true' }),
      h('button.h-pause', { type: 'button', tabindex: -1, 'aria-label': 'Pause', html: glyph('pause'), onpointerdown: (ev) => ev.preventDefault(), onclick: (ev) => { ev.currentTarget.blur(); this.emit('pause'); } }),
      e('item', 'div.h-item', e('itemIn', 'span.in'), e('itemName', 'small')),
      h('div.h-speed', h('div.num', e('spd', 'b', '0'), h('span', 'km/h')), e('drift', 'div.dr', h('i', h('u')), h('i', h('u')), h('i', h('u')))),
      e('cliff', 'div.h-cliff', { html: glyph('cliff') + '<b>Cliff edge</b>' }), e('wrong', 'div.h-wrong', { html: glyph('uturn') + '<b>Wrong way</b>' }), e('clamp', 'div.h-clamp', e('clampI', 'span'), e('clampT', 'b')),
      e('spect', 'div.h-spect'), e('cam', 'div.h-cam', { hidden: true }, e('camT', 'b')),
      e('banner', 'div.h-banner', { 'aria-live': 'polite' }), e('count', 'div.h-count'),
      h('div.h-rotate', h('p', 'Turn your phone sideways for the full road.')));
    E.seg = [...E.drift.querySelectorAll('u')]; this._mc = E.map.getContext('2d'); this._sc = E.splat.getContext('2d'); this._tagPool = new Map(); this._drips = [];
  }
  _resetHud() {
    const E = this.E; this._c = {}; E.feed.textContent = E.banner.textContent = E.count.textContent = ''; E.count.className = 'h-count';
    this._drips = []; this._paintOn = false; E.splat.style.opacity = 0; this._tagPool.forEach((t) => t.n.remove()); this._tagPool.clear(); this.setWreckCam(null);
  }
  _set(k, v, fn) { if (this._c[k] !== v) { const old = this._c[k]; this._c[k] = v; fn(v, old); } }
  _txt(k, el, v) { if (this._c[k] !== v) { this._c[k] = v; el.textContent = v; } }

  updateHud(s) {
    const E = this.E, set = (k, v, fn) => this._set(k, v, fn);
    set('rank', s.rank, (v, old) => { E.rank.textContent = v; E.ord.textContent = ORD[v] || 'th'; E.rank.parentNode.classList.toggle('first', v === 1); if (old) this._pop(E.rank); });
    set('total', s.total, (v) => { E.total.textContent = '/' + v; });
    set('lap', `${Math.max(1, Math.min(s.lap || 1, s.laps))}/${s.laps}`, (v) => { E.lap.textContent = 'Lap ' + v; });
    this._txt('time', E.time, tenths(Math.max(0, s.time || 0)));
    set('pts', s.points | 0, (v, old) => { E.pts.textContent = v + (v === 1 ? ' point' : ' points'); E.pts.hidden = !v; if (old != null) this._pop(E.pts); });
    set('ping', s.ping == null ? '' : Math.round(s.ping / 10) * 10, (v) => { E.ping.textContent = v === '' ? '' : v + ' ms'; });
    set('gap', s.behind > 15 ? Math.round(s.behind / 5) * 5 : 0, (v) => { E.gap.textContent = v ? `${v} m behind ${s.leader || '1st'}` : ''; });
    set('wind', s.help > 0.08 ? Math.max(1, Math.round(s.help * 4)) : 0, (v, old) => { E.wind.textContent = v ? 'Tailwind ' + '\u203a'.repeat(v) : ''; if (v > (old || 0)) this._pop(E.wind); });
    this._txt('spd', E.spd, String(Math.round(Math.abs(s.speedKmh || 0))));

    // drift meter: three lamps that fill one after another
    const ch = s.driftCharge || 0, LV = [0, .8, 1.7, 2.8];
    for (let i = 0; i < 3; i++) { const f = s.driftLevel > i ? 1 : s.driftLevel === i ? clamp((ch - LV[i]) / (LV[i + 1] - LV[i]), 0, 1) : 0; set('d' + i, Math.round(f * 20), (v) => { E.seg[i].style.transform = `scaleX(${v / 20})`; }); }
    set('dl', s.driftLevel | 0, (v) => { E.drift.dataset.l = v; });

    // item lamp. While rolling, cheap flicker through the icons
    let it = s.item || '';
    if (s.itemRolling) { const ids = Object.keys(ITEMS); it = ids[(performance.now() / 90 | 0) % ids.length]; }
    set('item', it, (v) => { E.itemIn.replaceChildren(...(v ? [this._icon(v)] : [])); });
    set('itemS', s.itemRolling ? 'roll' : s.item ? 'has' : '', (v) => { E.item.className = 'h-item ' + v; if (v === 'has') this._pop(E.itemIn); });
    set('itemN', !s.itemRolling && s.item ? ITEMS[s.item]?.name || '' : '', (v) => { E.itemName.textContent = v; });

    const j = s.jeep;
    set('jshow', !!j, (v) => { E.jeep.hidden = !v; });
    if (j) {
      const a = Math.round(clamp(j.armor, 0, 100));
      set('ja', a, (v, old) => { E.jarm.style.transform = E.jghost.style.transform = `scaleX(${v / 100})`; E.jeep.classList.toggle('low', v <= 35); if (old > v) this._pop(E.jface); });
      const d = Math.round(Math.abs(j.dist) / (Math.abs(j.dist) > 60 ? 5 : 1)) * (Math.abs(j.dist) > 60 ? 5 : 1), me = this._meId, hunt = j.targetId != null && j.targetId === me;
      this._txt('jd', E.jdist, j.wrecked ? 'is wrecked' : hunt && j.dist < 0 && d < 40 ? `coming for you, ${d} m` : d < 4 ? 'right beside you' : `${d} m ${j.dist > 0 ? 'ahead' : 'behind'}`);
      set('jw', !!j.wrecked, (v) => { E.jeep.classList.toggle('wrecked', v); const i = this._jf.firstChild; i.dataset.face = v ? 'shock' : 'jeep'; this._srcFace(i); });
      set('jh', hunt && !j.wrecked, (v) => { E.jeep.classList.toggle('hunt', v); });
      set('jn', j.wrecksByMe | 0, (v, old) => { E.jwr.textContent = v ? `Wrecked x${v}` : ''; if (old != null) this._pop(E.jwr); });
    }
    set('boost', Math.round(clamp(s.boost || 0, 0, 1) * 8), (v) => { E.lines.style.opacity = v / 8; E.lines.classList.toggle('run', v > 0); });
    set('wrong', !!s.wrongWay, (v) => { E.wrong.classList.toggle('on', v); });
    const boot = s.clamp != null && !s.wrongWay && !s.warningCliff;
    set('clamp', boot, (v) => { E.clamp.classList.toggle('on', v); if (v) E.clampI.replaceChildren(this._icon('clamp')); });
    if (boot) this._txt('clampT', E.clampT, `Wheel Clamp, ${Math.round(s.clamp / 10) * 10} m`);
    set('cliff', !!s.warningCliff && !s.wrongWay, (v) => { E.cliff.classList.toggle('on', v); });
    set('spec', s.spectating ? (typeof s.spectating === 'string' ? `Watching ${s.spectating}` : 'Watching the others finish') : '', (v) => { E.spect.textContent = v; });
    this._paint(s.paint || 0);
    set('smoke', Math.round(clamp((s.smoke || 0) * 1.8, 0, 1) * 25) / 25, (v) => { E.smoke.style.opacity = v; E.smoke.classList.toggle('run', v > 0); });
    if (s.karts) this._drawMap(s.karts);
  }
  _pop(el) { if (this.reduced) return; el.getAnimations?.().forEach((a) => a.cancel()); el.animate?.([{ transform: 'scale(1.45)' }, { transform: 'scale(1)' }], { duration: 320, easing: 'cubic-bezier(.2,1.6,.4,1)' }); }

  // ---- layout, only on resize ----
  _layout() {
    const W = innerWidth, H = innerHeight, map = this.E.map, dpr = Math.min(2, devicePixelRatio || 1);
    this._cam = null;
    if (this.hud.hidden) return;
    const r = map.getBoundingClientRect(); if (r.width) { map.width = Math.round(r.width * dpr); map.height = Math.round(r.height * dpr); this._bakeMap(); }
    const pad = Math.max(8, W - r.right), port = H > W;
    let w = Math.round(W * .28), x = W - w - pad, y = r.bottom + 10;
    if (port) w = Math.round(W * .44), x = W - w - pad;
    else if (H <= 520) { const j = this.E.jeep.getBoundingClientRect(); w = Math.round(Math.min(W * .25, H * .56)); x = r.left - w - 10; y = Math.max(j.bottom, 50) + 8; }
    this._cam = { x: Math.round(x), y: Math.round(y), w, h: Math.round(w * 9 / 16) };
    const c = this.E.splat, k = Math.min(1, 960 / W); c.width = W * k; c.height = H * k; this._drips = [];
  }
  /** CSS-pixel rectangle the wreck cam should be rendered into (16:9). Cached; cheap to call every frame. */
  wreckCamRect() { if (!this._cam) this._layout(); return this._cam || { x: innerWidth * .7, y: innerHeight * .3, w: innerWidth * .28, h: innerWidth * .1575 }; }
  /** rect {x,y,w,h} or true (use wreckCamRect()) shows the TV frame around it; null hides it. */
  setWreckCam(rect, title = 'Jeep cam') {
    const c = this.E.cam;
    if (!rect) { if (!c.hidden) c.hidden = true; this._camK = null; return; }
    if (rect === true) rect = this.wreckCamRect();
    const k = `${rect.x},${rect.y},${rect.w},${rect.h}`; if (k !== this._camK) { this._camK = k; c.style.cssText = `left:${rect.x}px;top:${rect.y}px;width:${rect.w}px;height:${rect.h}px`; }
    if (this._camTitle !== title) { this._camTitle = title; this.E.camT.textContent = title; }
    if (c.hidden) c.hidden = false;
  }

  // ---- minimap ----
  setTrack(track) { this.track = track; this._bakeMap(); }
  _bakeMap() {
    const t = this.track, cv = this.E.map; if (!t || !cv.width) return;
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const p of t.pts) { a = Math.min(a, p.x); b = Math.max(b, p.x); c = Math.min(c, p.z); d = Math.max(d, p.z); }
    const W = cv.width, H = cv.height, m = W * .08, k = Math.min((W - 2 * m) / (b - a), (H - 2 * m) / (d - c));
    const o = this._mm = { k, x: W / 2 - k * (a + b) / 2, z: H / 2 - k * (c + d) / 2, u: W / 170, bg: document.createElement('canvas') };
    o.bg.width = W; o.bg.height = H; const g = o.bg.getContext('2d'); g.lineJoin = g.lineCap = 'round';
    const cut = () => { g.beginPath(); for (const p of t.cut.pts) if (p.s >= t.cut.start && p.s <= t.cut.end) g.lineTo(o.x + p.x * k, o.z + p.z * k); g.stroke(); }, path = (f) => { g.beginPath(); let on = false; for (let i = 0; i <= t.count; i++) { const p = t.pts[i % t.count]; if (!f || f(p)) { const x = o.x + p.x * k, y = o.z + p.z * k; on ? g.lineTo(x, y) : g.moveTo(x, y); on = true; } else on = false; } g.stroke(); };
    g.strokeStyle = INK; g.lineWidth = 13 * o.u; path(); if (t.cut) { g.lineWidth = 10 * o.u; cut(); }
    const Z = t.map.colors; if (t.cut) { g.strokeStyle = Z[t.map.cut.zone]; g.lineWidth = 4 * o.u; cut(); }
    g.lineCap = 'butt'; g.lineWidth = 6.5 * o.u; for (const z in Z) { g.strokeStyle = Z[z]; path((p) => p.zone === z); }
    const p = t.pts[0]; g.strokeStyle = '#fff'; g.lineWidth = 3.5 * o.u; g.beginPath(); const x = o.x + p.x * k, y = o.z + p.z * k, q = 8 * o.u; g.moveTo(x - p.tz * q, y + p.tx * q); g.lineTo(x + p.tz * q, y - p.tx * q); g.stroke();
  }
  _drawMap(karts) {
    for (const k of karts) if (k.me) this._meId = k.id;
    if ((this._mf = (this._mf | 0) + 1) & 1) return;                 // every other frame is plenty
    const o = this._mm, g = this._mc; if (!o) return; const cv = this.E.map;
    g.clearRect(0, 0, cv.width, cv.height); g.drawImage(o.bg, 0, 0);
    const dot = (k, r, col) => { const x = o.x + k.x * o.k, y = o.z + k.z * o.k; g.beginPath(); if (k.kind === 'jeep') g.rect(x - r, y - r, r * 2, r * 2); else g.arc(x, y, r, 0, 7); g.fillStyle = col; g.fill(); g.lineWidth = 2.2 * o.u; g.strokeStyle = k.me ? '#fff' : INK; g.stroke(); };
    let me = null, jp = null; for (const k of karts) { if (k.me) me = k; else if (k.kind === 'jeep') jp = k; else dot(k, (k.kind === 'police' ? 3.6 : 5) * o.u, k.color || KIND_COLOR[k.kind] || '#fff'); }
    if (jp) dot(jp, 5.4 * o.u, '#ff2f4f'); if (me) dot(me, 7 * o.u, me.color || '#7a2fd0');
  }

  // ---- name tags ----
  /** [{id,name,x,y,scale,visible,color,kind?,target?}] in CSS pixels, x/y = the point above the kart's roof. */
  setTags(tags) {
    const seen = this._tagSeen ||= new Set(); seen.clear();
    for (const t of tags) {
      seen.add(t.id); let o = this._tagPool.get(t.id);
      if (!o) { o = { n: h('div.tagn', h('b')), on: false }; this.E.tags.append(o.n); this._tagPool.set(t.id, o); o.n.style.display = 'none'; }
      const vis = t.visible !== false; if (vis !== o.on) { o.on = vis; o.n.style.display = vis ? '' : 'none'; } if (!vis) continue;
      if (o.name !== t.name) { o.name = t.name; o.n.firstChild.textContent = t.name; }
      const tg = !!(t.target || t.kind === 'jeep' || t.id === 'jeep'); if (tg !== o.tg) { o.tg = tg; o.n.classList.toggle('target', tg); }
      if (o.col !== t.color) { o.col = t.color; o.n.style.setProperty('--c', t.color || '#fff'); }
      const sc = clamp(t.scale ?? 1, .55, 1.3); o.n.style.transform = `translate3d(${t.x.toFixed(1)}px,${t.y.toFixed(1)}px,0) scale(${sc.toFixed(2)})`;
    }
    for (const [id, o] of this._tagPool) if (!seen.has(id)) { o.n.remove(); this._tagPool.delete(id); }
  }

  // ---- paint on the lens ----
  paintSplat(colors = PAINTS[0].colors) {
    if (this.hud.hidden) return;
    const c = this.E.splat, g = this._sc, W = c.width, H = c.height, R = Math.random;
    if (!this._paintOn) { g.clearRect(0, 0, W, H); this._drips = []; }
    this._paintOn = true; this._paintT = performance.now();
    const spots = [[.5, .42, .27], [.2, .3, .2], [.8, .32, .21], [.34, .72, .17], [.68, .74, .19], [.06, .7, .14], [.95, .75, .14], [.5, .08, .12]];
    spots.forEach(([fx, fy, fr], i) => {
      const col = colors[i % colors.length], x = (fx + (R() - .5) * .08) * W, y = (fy + (R() - .5) * .08) * H, r = fr * H * (.9 + R() * .3) * .84, n = 15, pts = [];
      for (let k = 0; k < n; k++) { const a = k / n * 6.283, q = r * (k % 2 ? .72 + R() * .14 : .95 + R() * .45); pts.push([x + Math.cos(a) * q, y + Math.sin(a) * q]); }
      const blob = (s, dy) => { g.beginPath(); for (let k = 0; k <= n; k++) { const p = pts[k % n], q = pts[(k + 1) % n], mx = x + ((p[0] + q[0]) / 2 - x) * s, my = y + ((p[1] + q[1]) / 2 - y) * s + dy; k ? g.quadraticCurveTo(x + (p[0] - x) * s, y + (p[1] - y) * s + dy, mx, my) : g.moveTo(mx, my); } g.fill(); };
      g.fillStyle = 'rgba(13,11,38,.45)'; blob(1.02, r * .05); g.fillStyle = col; blob(1, 0);
      g.save(); g.clip?.(); g.globalAlpha = .55; g.fillStyle = colors[(i + 2) % colors.length]; blob(.55, r * .08); g.globalAlpha = .75; g.fillStyle = colors[(i + 3) % colors.length]; blob(.26, r * .1); g.restore();
      for (let k = 0; k < 7; k++) { const a = R() * 6.283, q = r * (1.15 + R() * .6), s = r * (.03 + R() * .09); g.fillStyle = col; g.beginPath(); g.arc(x + Math.cos(a) * q, y + Math.sin(a) * q, s, 0, 7); g.fill(); }
      g.strokeStyle = 'rgba(255,255,255,.65)'; g.lineWidth = r * .06; g.lineCap = 'round'; g.beginPath(); g.arc(x, y, r * .68, 3.6, 4.4); g.stroke();
      for (let k = 0; k < 3; k++) this._drips.push({ x: x + (R() - .5) * r * 1.3, y: y + r * .5, w: r * (.05 + R() * .06), v: H * (.05 + R() * .16), left: H * (.12 + R() * .4), col });
    });
    c.style.opacity = 1;
  }
  _paint(p) {
    const c = this.E.splat;
    if (p <= .001) { if (this._paintOn && performance.now() - this._paintT > 150) { this._paintOn = false; c.style.opacity = 0; this._c.po = 0; } return; }
    if (!this._paintOn) this.paintSplat();
    this._set('po', Math.round(clamp(p * 1.9, 0, 1) * 50) / 50, (v) => { c.style.opacity = v; });
    const now = performance.now(), dt = Math.min(.05, (now - (this._pt || now)) / 1000), g = this._sc; this._pt = now;
    for (const d of this._drips) if (d.left > 0) { const s = d.v * dt; d.y += s; d.left -= s; g.fillStyle = d.col; g.beginPath(); g.ellipse(d.x, d.y, d.w, d.w * 1.3, 0, 0, 7); g.fill(); }
  }

  // ---- shouts ----
  /** style: 'go' | 'info' | 'danger' | 'epic' */
  banner(text, sub = '', style = 'info', ms = 1800) {
    const n = h('div.bn.' + style, h('strong', text), sub && h('span', sub)); this.E.banner.replaceChildren(n);
    clearTimeout(this._bt); this._bt = setTimeout(() => { n.classList.add('out'); setTimeout(() => n.remove(), 220); }, ms);
  }
  /** 3, 2, 1 light the lamps; 0 is go; null clears. */
  countdown(n) {
    const c = this.E.count; clearTimeout(this._cd); if (n == null) { c.textContent = ''; return; }
    c.className = 'h-count' + (n === 0 ? ' go' : '');
    c.replaceChildren(h('div.lamps', [3, 2, 1].map((k) => h('i' + (n <= k ? '.on' : '')))), h('b', n === 0 ? 'Go!' : n));
    if (n === 0) this._cd = setTimeout(() => { c.textContent = ''; }, 900);
  }
  /** parts: a string, or [string | {text,color} | {item:'wrench'} | {icon:'boom'}]. kind: 'wreck' | 'jeep' | 'hit' | 'info' */
  feed(parts, kind = 'info') {
    const n = h('p.' + kind, [].concat(parts).map((p) => typeof p === 'object' ? p.item ? this._icon(p.item) : p.icon ? h('span.ico', { html: glyph(p.icon) }) : h('b', { style: p.color && `color:${p.color}` }, p.text) : h('span', p)));
    const f = this.E.feed; f.prepend(n); while (f.children.length > 4) f.lastChild.remove(); setTimeout(() => { n.classList.add('out'); setTimeout(() => n.remove(), 260); }, 5200);
  }
  /** kind: 'hit' | 'wreck' | 'boost' | 'item' */
  flash(kind = 'hit') {
    const f = this.E.flash; f.className = 'h-flash ' + kind; f.getAnimations?.().forEach((a) => a.cancel());
    f.animate?.([{ opacity: this.reduced ? .25 : .8 }, { opacity: 0 }], { duration: kind === 'wreck' ? 700 : 320, easing: 'ease-out' });
  }
  toast(text, ms = 3200) { const n = h('p', text); this._toasts.append(n); while (this._toasts.children.length > 3) this._toasts.firstChild.remove(); setTimeout(() => n.remove(), ms); }
}
