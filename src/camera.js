// Cameras: the chase camera, the cliff camera when you fall, the menu's TV director and the wreck cam.
import * as THREE from 'three';

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const angDamp = (a, b, k, dt) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * (1 - Math.exp(-k * dt));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class ChaseCamera {
  constructor(track) { this.track = track; this.cam = new THREE.PerspectiveCamera(70, 1, 0.25, 1900); this.shake = 0; this.shakeOn = true; this.look = new THREE.Vector3(); this.pos = new THREE.Vector3(); this.s = 0; this.yaw = null; this.fov = 70; this.t = 0; this.mode = ''; this.cut = 0; }
  bump(a) { if (this.shakeOn) this.shake = Math.min(1, this.shake + a); }
  snap() { this.yaw = null; }

  /** The lane the camera itself is over: it trails the kart, so at both ends of a shortcut the two can be on different ones. */
  _lane(k) {
    const t = this.track, c = t.cut, { x, z } = this.pos; if (!c) return t; if (this.yaw == null) this.cut = k.cut || 0;
    const s = t.lane(this.cut).project(x, z, k.s).s, mid = (v) => v > c.fork && v < c.merge;
    this.cut = mid(s) && mid(k.s) ? k.cut || 0 : t.laneAt(x, z, s, this.cut); return t.lane(this.cut);
  }
  /** Behind the kart. */
  chase(k, dt, { back = false, intro = 0, orbit = false } = {}) {
    this.t += dt; const { pos, look, cam } = this, wide = clamp(1.2 / cam.aspect, 0.75, 1.5);
    if (k.falling || k.wreckT > 0) return this._cliff(k, dt);
    if (this.mode === 'cliff') { this.yaw = null; this.mode = ''; }
    const spd = clamp(Math.abs(k.speed) / 36, 0, 1.4), boost = k.boostT > 0 ? 1 : 0, vyaw = Math.hypot(k.vx, k.vz) > 6 && k.speed > 0 ? Math.atan2(k.vx, k.vz) : k.yaw;
    const mix = k.yaw + Math.atan2(Math.sin(vyaw - k.yaw), Math.cos(vyaw - k.yaw)) * (k.spinT > 0 ? 1 : 0.45), first = this.yaw == null; if (first) this.cut = k.cut || 0;
    if (first) { this.yaw = k.yaw; this.h = k.y; }
    this.yaw = angDamp(this.yaw, mix, k.drift ? 5.5 : 7.5, dt); this.h = damp(this.h, k.y, k.grounded ? 14 : 7, dt);
    let a = this.yaw + (back ? Math.PI : 0), dist = (5.9 + spd * 1.1 + boost * 0.5) * (wide > 1 ? wide : 1), h = 2.75 + spd * 0.15;
    if (orbit) { a += this.t * 0.35 + 2.4; h = 2.2; dist = 7.5; }
    if (intro > 0) { const e = intro * intro * (3 - 2 * intro); a += e * 2.5; dist += e * 4; h += e * 2.4; }
    pos.set(k.x - Math.sin(a) * dist, this.h + h, k.z - Math.cos(a) * dist);
    // stay on the drivable side of walls and tunnels
    const T = this._lane(k), p = T.project(pos.x, pos.z, k.s), e = T.edge(p.s, p.lateral < 0 ? -1 : 1), lim = e.at - (e.type === 'wall' ? 0.7 : -2);
    if (Math.abs(p.lateral) > lim) { const d = Math.sign(p.lateral) * (Math.abs(p.lateral) - lim); pos.x -= p.rx * d; pos.z -= p.rz * d; }
    pos.y = Math.max(pos.y, p.y + 1.2);
    look.set(k.x + Math.sin(a) * 4.5, this.h + 1.35, k.z + Math.cos(a) * 4.5); if (orbit) look.set(k.x, this.h + 1.1, k.z);
    this.s = p.s; this.fov = damp(this.fov, 66 + spd * 6 + boost * 9, boost ? 7 : 3.5, dt); return this._apply(dt);
  }
  /** You went over: stay up on the road and watch, as in the film. */
  _cliff(k, dt) {
    if (this.mode !== 'cliff') { this.mode = 'cliff'; this.look.set(k.x, k.y, k.z); this.cut = k.cut || 0; const T = this.track.lane(this.cut), p = T.project(k.x, k.z, k.s), side = Math.sign(p.lateral) || -1, lat = side * (p.hw - 1), q = T.place(p.s - 6, k.falling ? lat : side * -3); if (k.falling || this.pos.lengthSq() === 0) { this.goal = new THREE.Vector3(q.x, q.y + 3.4, q.z); } else this.goal = this.pos.clone().setY(this.pos.y + 2); this.s = p.s; this.target = new THREE.Vector3(k.x, k.y, k.z); }
    if (k.falling) this.target.set(k.x, k.y, k.z);
    this.pos.lerp(this.goal, 1 - Math.exp(-4 * dt)); this.look.lerp(this.target, 1 - Math.exp(-9 * dt)); this.fov = damp(this.fov, clamp(66 - this.pos.distanceTo(this.target) * 0.75, 26, 60), 3, dt); return this._apply(dt);
  }
  /** Menu: slow orbit round whoever is interesting. */
  tv(k, dt) {
    this.t += dt; const a = k.yaw + Math.PI * 0.78 + Math.sin(this.t * 0.16) * 0.9, d = 7.6 + Math.sin(this.t * 0.23) * 1.6; if (this.yaw == null) { this.yaw = a; this.h = k.y; this.cut = k.cut || 0; }
    this.yaw = angDamp(this.yaw, a, 3, dt); this.h = damp(this.h, k.y, 8, dt);
    this.pos.set(k.x + Math.sin(this.yaw) * d, this.h + 2 + Math.sin(this.t * 0.2) * 0.8, k.z + Math.cos(this.yaw) * d);
    const T = this._lane(k), p = T.project(this.pos.x, this.pos.z, k.s), e = T.edge(p.s, p.lateral < 0 ? -1 : 1), lim = e.at - (e.type === 'wall' ? 0.7 : 0); if (Math.abs(p.lateral) > lim) { const q = Math.sign(p.lateral) * (Math.abs(p.lateral) - lim); this.pos.x -= p.rx * q; this.pos.z -= p.rz * q; } this.pos.y = Math.max(this.pos.y, p.y + 1);
    this.look.set(k.x, this.h + 1, k.z); this.s = p.s; this.fov = 58; return this._apply(dt);
  }
  _apply(dt) {
    const { cam, pos, look } = this; cam.position.copy(pos); this.shake = Math.max(0, this.shake - dt * 2.2);
    if (this.shake > 0 && this.shakeOn) { const a = this.shake * this.shake * 0.55, t = this.t * 47; cam.position.x += Math.sin(t) * a; cam.position.y += Math.sin(t * 1.31 + 2) * a; cam.position.z += Math.sin(t * 0.83 + 4) * a; }
    cam.lookAt(look); if (Math.abs(cam.fov - this.fov) > 0.02) { cam.fov = this.fov; cam.updateProjectionMatrix(); } cam.updateMatrixWorld(); return cam;
  }
}

/** Picture-in-picture: hangs in the air off the cliff and follows a wreck all the way down. */
export class WreckCam {
  constructor(track) { this.track = track; this.cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.3, 1500); this.left = 0; this.kart = null; this.s = 0; this.cut = 0; this.look = new THREE.Vector3(); }
  get on() { return this.left > 0; }
  start(k) {
    this.cut = k.cut || 0; const { cam } = this, track = this.track.lane(this.cut), p = track.project(k.x, k.z, k.s), side = p.lateral < 0 ? -1 : 1; this.kart = k; this.left = 6; this.s = p.s;
    if (k.falling) { const l = track.sample(p.s + 34), o = side * (l.hw + 36); cam.position.set(l.x + l.rx * o, p.y - 8, l.z + l.rz * o); }
    else { const l = track.place(p.s - 11, -side * 4); cam.position.set(l.x, l.y + 4.2, l.z); }
    this.look.set(k.x, k.y, k.z); this.down = false;
  }
  update(dt) {
    if (!this.on) return; this.left -= dt; const k = this.kart;
    if (!this.down && (k.falling || k.wreckT > 0)) this.look.lerp(new THREE.Vector3(k.x, k.y + 0.5, k.z), 1 - Math.exp(-14 * dt));
    if (!this.down && k.wreckT > 0) { this.down = true; this.left = 2.1; }
    this.cam.lookAt(this.look); this.cam.updateMatrixWorld();
  }
  stop() { this.left = 0; }
}
