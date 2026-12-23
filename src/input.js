// Keyboard, gamepad and touch, merged into one input object. No game logic here.
// read() -> { steer, throttle, brake, drift, use, back, look }. `use` is an edge: true once per press.

const KEY = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  Space: 'drift', ShiftLeft: 'drift', ShiftRight: 'drift',
  KeyE: 'use', ControlLeft: 'use', ControlRight: 'use', Enter: 'use', NumpadEnter: 'use', KeyX: 'use',
  KeyQ: 'back', KeyC: 'look', Escape: 'pause', KeyP: 'pause',
};
const DEAD = 0.16;

const typing = (t) => !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
const inMenu = (t) => !!t && !!t.closest && !!t.closest('button, a, .screen');

const ICON = {
  drift: '<path d="M10 50c14 2 22-4 24-16M24 56c16 0 26-8 28-24" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round"/><path d="M27 34 38 12l18 20z" fill="currentColor"/>',
  brake: '<rect x="13" y="12" width="38" height="40" rx="8" fill="none" stroke="currentColor" stroke-width="7"/><path d="M24 24v16M32 24v16M40 24v16" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>',
};

export class Input {
  constructor(root) {
    this.root = root || document.body;
    this._fn = {};
    this._down = new Set();               // codes held now
    this._use = false;                    // latched press edge
    this._touchOn = false;
    this._t = { steer: 0, drift: false, brake: false };
    this._ptr = new Map();                // pointerId -> role
    this._padPrev = {}; this._padArmed = false;
    this.source = 'key';                  // last device used: key | pad | touch

    addEventListener('keydown', (e) => this._key(e, true));
    addEventListener('keyup', (e) => this._key(e, false));
    addEventListener('blur', () => this.reset());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.reset(); });
    if (matchMedia('(pointer: coarse)').matches) this.enableTouch(true);
  }

  on(name, fn) { (this._fn[name] ||= []).push(fn); return this; }
  _emit(name) { for (const f of this._fn[name] || []) f(); }

  /** Forget everything held. Call when a race starts or resumes. */
  reset() {
    this._down.clear(); this._use = false; this._padArmed = false;
    this._t.steer = 0; this._t.drift = this._t.brake = false;
    this._ptr.clear();
    if (this._el) { for (const n of this._el.querySelectorAll('.on')) n.classList.remove('on'); this._knob(null); }
  }

  _key(e, down) {
    const a = KEY[e.code];
    if (!a) return;
    if (!down) { this._down.delete(e.code); return; }
    if (typing(e.target) || inMenu(e.target) || e.metaKey || e.altKey) return;
    if (a !== 'pause' || !e.repeat) e.preventDefault();          // no page scroll, no Ctrl+S dialogs mid-race
    if (e.repeat) return;
    this.source = 'key';
    if (a === 'pause') { this._emit('pause'); return; }
    if (a === 'use') this._use = true;
    this._down.add(e.code);
  }
  _has(a) { for (const c of this._down) if (KEY[c] === a) return true; return false; }

  _pad() {
    if (!navigator.getGamepads) return null;
    let p = null;
    for (const g of navigator.getGamepads()) if (g && g.connected && g.buttons.length >= 6) { p = g; break; }
    if (!p) return null;
    const b = (i) => p.buttons[i] ? p.buttons[i].value || (p.buttons[i].pressed ? 1 : 0) : 0;
    if (!this._padArmed) {                // ignore whatever was held when the race (re)started, bar the pedals
      if (b(2) > .5 || b(4) > .5 || b(9) > .5) return { steer: 0, throttle: b(7), brake: b(6), drift: false, use: false, look: false, live: false };
      this._padArmed = true; this._padPrev = {};
    }
    const raw = p.axes[0] || 0, m = Math.abs(raw);
    let steer = m < DEAD ? 0 : Math.sign(raw) * ((m - DEAD) / (1 - DEAD)) ** 1.35;
    if (b(14) > .5) steer = -1; if (b(15) > .5) steer = 1;
    const edge = (n, v) => { const was = this._padPrev[n]; this._padPrev[n] = v; return v && !was; };
    const useNow = edge('use', b(2) > .5 || b(4) > .5);
    if (edge('pause', b(9) > .5)) this._emit('pause');
    const o = {
      steer: Math.max(-1, Math.min(1, steer)), throttle: Math.max(b(7), b(0) > .5 ? 1 : 0), brake: b(6),
      drift: b(5) > .5 || b(1) > .5, use: useNow, look: b(3) > .5, down: (p.axes[1] || 0) > .6 || b(13) > .5,
    };
    o.live = !!(o.steer || o.throttle > .05 || o.brake > .05 || o.drift || o.use);
    if (o.live) this.source = 'pad';
    this._gp = p;
    return o;
  }

  read() {
    const L = this._has('left'), R = this._has('right'), S = this._has('down');
    const o = {
      steer: (R ? 1 : 0) - (L ? 1 : 0), throttle: this._has('up') ? 1 : 0, brake: S ? 1 : 0,
      drift: this._has('drift'), use: this._use, back: this._has('back') || S, look: this._has('look'),
    };
    this._use = false;
    const g = this._pad();
    if (g) {
      if (Math.abs(g.steer) > Math.abs(o.steer)) o.steer = g.steer;
      o.throttle = Math.max(o.throttle, g.throttle); o.brake = Math.max(o.brake, g.brake);
      o.drift ||= g.drift; o.use ||= g.use; o.look ||= g.look; o.back ||= !!g.down || g.brake > .5;
    }
    if (this._touchOn) {
      const t = this._t;
      if (t.steer) o.steer = t.steer;
      if (t.brake) { o.brake = 1; o.back = true; }
      o.drift ||= t.drift;
      if (this.source === 'touch' && !o.brake) o.throttle = 1;   // the thumbs have enough to do
    }
    return o;
  }

  rumble(strength = .5, ms = 120) {
    strength = Math.max(0, Math.min(1, strength));
    try {
      if (this.source === 'pad') this._gp?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * .7 })?.catch?.(() => {});
      else if (this.source === 'touch') navigator.vibrate?.(Math.round(ms * (.3 + strength * .5)));
    } catch { /* not supported */ }
  }

  // ---- touch -------------------------------------------------------------------------------------------------
  enableTouch(on) {
    on = !!on;
    if (on === this._touchOn) return;
    this._touchOn = on;
    document.documentElement.classList.toggle('touch', on);
    if (on) { this.source = 'touch'; if (!this._el) this._build(); this.root.append(this._el); } else { this.reset(); this._el?.remove(); if (this.source === 'touch') this.source = 'key'; }
  }

  _build() {
    const el = this._el = document.createElement('div');
    el.className = 'touch-pad'; el.setAttribute('aria-hidden', 'true');
    const svg = (n) => `<svg viewBox="0 0 64 64">${ICON[n]}</svg>`;
    el.innerHTML = `<div class="t-steer" data-t="steer"><div class="t-rail"><i class="t-knob"></i></div></div>
      <div class="t-btn t-brake" data-t="brake">${svg('brake')}</div>
      <div class="t-btn t-item" data-t="item"></div>
      <div class="t-btn t-drift" data-t="drift">${svg('drift')}<b>Drift</b></div>`;
    this._zone = el.querySelector('.t-steer'); this._rail = el.querySelector('.t-rail'); this._kn = el.querySelector('.t-knob');
    const roleAt = (e) => e.target.closest('[data-t]')?.dataset.t;
    el.addEventListener('pointerdown', (e) => {
      const role = roleAt(e); if (!role) return;
      e.preventDefault(); this.source = 'touch';
      if (role === 'steer' && [...this._ptr.values()].some((p) => p.role === 'steer')) return;   // first thumb wins
      this._ptr.set(e.pointerId, { role, x0: e.clientX });
      try { el.setPointerCapture(e.pointerId); } catch { /* fine */ }
      if (role === 'steer') { this._span = Math.max(38, Math.min(76, innerWidth * .075)); this._rail.classList.add('on'); this._knob(e.clientX, e.clientY); return; }
      el.querySelector(`[data-t=${role}]`).classList.add('on');
      if (role === 'item') this._use = true; else this._t[role] = true;
    });
    el.addEventListener('pointermove', (e) => {
      const p = this._ptr.get(e.pointerId); if (!p || p.role !== 'steer') return;
      let d = (e.clientX - p.x0) / this._span;
      if (d > 1.25) p.x0 = e.clientX - this._span * 1.25; if (d < -1.25) p.x0 = e.clientX + this._span * 1.25;  // the centre follows, so reversing is quick
      d = Math.max(-1, Math.min(1, d)); const m = Math.abs(d);
      this._t.steer = m < .1 ? 0 : Math.sign(d) * ((m - .1) / .9) ** 1.2;
      this._kn.style.transform = `translateX(${(d * 100).toFixed(0)}%)`;
    });
    const up = (e) => {
      const p = this._ptr.get(e.pointerId); if (!p) return;
      this._ptr.delete(e.pointerId);
      if (p.role === 'steer') { this._t.steer = 0; this._rail.classList.remove('on'); this._knob(null); return; }
      if ([...this._ptr.values()].some((q) => q.role === p.role)) return;
      el.querySelector(`[data-t=${p.role}]`).classList.remove('on');
      if (p.role !== 'item') this._t[p.role] = false;
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    for (const n of ['contextmenu', 'touchstart', 'touchmove']) el.addEventListener(n, (e) => e.preventDefault(), { passive: false });
  }
  _knob(x, y) {
    if (!this._rail) return;
    this._kn.style.transform = '';
    if (x == null) { this._rail.style.transform = ''; return; }
    const r = this._zone.getBoundingClientRect(), w = this._rail.offsetWidth, h = this._rail.offsetHeight;
    // the rail jumps under the thumb: offsets are from its resting place, bottom-left of the zone
    const rx = this._rail.offsetLeft + w / 2, ry = this._rail.offsetTop + h / 2;
    this._rail.style.transform = `translate(${x - r.left - rx}px, ${Math.min(y - r.top, r.height - h / 2 - 4) - ry}px)`;
  }
}
