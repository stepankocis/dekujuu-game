// The app: boot, screens, rendering, sound and what every race event looks like.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { PAINTS, ITEMS, VALLEY_Y, POINTS_JEEP_WRECK, POINTS_WRECK, MAX_HUMANS } from './config.js';
import { createTrack } from './track.js';
import { mapById } from './maps.js';
import { createWorld } from './world.js';
import { createKartModel } from './karts.js';
import { Effects } from './effects.js';
import { ItemsView, renderItemIcon, smokeFaceReady, teacherReady } from './itemsView.js';
import { TUNE } from './physics.js';
import { GameAudio } from './audio.js';
import { UI } from './ui.js';
import { Input } from './input.js';
import { Net } from './net.js';
import { Race, makeRoster, COUNTDOWN, scoreOf } from './race.js';
import { ChaseCamera, WreckCam } from './camera.js';

const params = new URLSearchParams(location.search), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const JEEP_COLORS = ['#6d7337', '#8a8f4a', '#d9822b', '#2b2b24'], COP_COLORS = ['#16181f', '#f2f4f8', '#ff2f4f', '#2f7bff'], SPARK = ['#ffffff', '#27e6ee', '#ff9a1f', '#ff2fd0'];
const colorsOf = (k) => (k.kind === 'jeep' ? JEEP_COLORS : k.kind === 'police' ? COP_COLORS : PAINTS[k.paint].colors);
const colorOf = (k) => (k.kind === 'jeep' ? '#ff5468' : k.kind === 'police' ? '#7fb0ff' : PAINTS[k.paint].colors[PAINTS[k.paint].id === 'tiedye' ? 1 : 0]);

// ------------------------------------------------------------------ rendering
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: false, stencil: false });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.autoClear = false;
const scene = new THREE.Scene();
const ui = new UI(document.getElementById('ui')), input = new Input(document.body), audio = new GameAudio();
if (params.has('map')) ui.race.map = mapById(params.get('map')).id;     // a link can name the map
let track = createTrack(ui.race.map); ui.setTrack(track); ui.setItemIcons(Object.fromEntries(Object.keys(ITEMS).map((id) => [id, renderItemIcon(id, 128)])));
smokeFaceReady.then((ok) => { if (ok) ui.setItemIcons({ smoke: renderItemIcon('smoke', 128) }); });   // drawn again once its picture is here
teacherReady.then((ok) => { if (ok) ui.setItemIcons({ nitro: renderItemIcon('nitro', 128), shield: renderItemIcon('shield', 128) }); });

let level = 'high', scale = 1;                                    // level: scenery + bloom; scale: resolution
let world = createWorld(scene, renderer, track, level);
const fx = new Effects(scene); let view = new ItemsView(scene, track, fx);
const cam = new ChaseCamera(track), wreckCam = new WreckCam(track);
let composer, bloom, pipTarget, pipOut = new OutputPass();
function buildPipeline() {
  composer?.dispose(); pipTarget?.dispose();
  composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: level === 'low' ? 2 : 4 }));
  composer.addPass(new RenderPass(scene, cam.cam));
  bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.4, 0.5, 0.88); bloom.enabled = level !== 'low';
  composer.addPass(bloom); composer.addPass(new OutputPass());
  pipTarget = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 }); resize();
}
function resize() {
  const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio || 1, level === 'low' ? 1 : 1.75) * scale;
  const pr = Math.min(dpr, Math.sqrt((level === 'low' ? 1.3e6 : 3.7e6) / (w * h)));       // never more pixels than a 1440p screen
  renderer.setPixelRatio(pr); renderer.setSize(w, h, false); composer.setPixelRatio(pr); composer.setSize(w, h);
  cam.cam.aspect = w / h; cam.cam.updateProjectionMatrix(); pipOut.setSize(4, 4);
}
addEventListener('resize', resize); buildPipeline();
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); ui.toast('The graphics driver restarted. Reload the page if the picture stays black.', 9000); });

function setLevel(l) { if (l === level) return; level = l; world.setQuality(l); buildPipeline(); }
function applySettings(s) {
  audio.setVolume(s.music, s.sfx); cam.shakeOn = s.shake; input.enableTouch(s.touch); watch.auto = s.quality === 'auto';
  if (s.quality !== 'auto') { scale = 1; setLevel(s.quality); resize(); }
}
// Auto quality: drop resolution first, then shadows and bloom.
const watch = { auto: true, t: 0, n: 0, step: 0, hold: 3 };
function watchSpeed(dt) {
  if (!watch.auto || document.hidden) return; if (watch.hold > 0) { watch.hold -= dt; return; }
  watch.t += dt; watch.n++; if (watch.t < 2.5) return; const fps = watch.n / watch.t; watch.t = watch.n = 0;
  if (fps > 47 || watch.step > 3) return; watch.step++; watch.hold = 1.5;
  if (watch.step === 1) scale = 0.8; else if (watch.step === 2) { setLevel('low'); scale = 1; } else scale *= 0.78; resize();
}

function render(pip) {
  world.applyEnvironment(cam.s, cam.cut); const n = 1 - world.env.day; for (const m of models.values()) m.setNight(n);
  composer.render();
  if (!pip) return;
  const r = ui.wreckCamRect(), pr = renderer.getPixelRatio(), w = Math.max(2, Math.round(r.w * pr)), h = Math.max(2, Math.round(r.h * pr));
  if (pipTarget.width !== w || pipTarget.height !== h) pipTarget.setSize(w, h);
  world.applyEnvironment(wreckCam.s, wreckCam.cut); world.sun.castShadow = false;
  renderer.setRenderTarget(pipTarget); renderer.clear(); renderer.render(scene, wreckCam.cam);
  renderer.setRenderTarget(null); renderer.setViewport(r.x, innerHeight - r.y - r.h, r.w, r.h); renderer.setScissor(r.x, innerHeight - r.y - r.h, r.w, r.h); renderer.setScissorTest(true);
  pipOut.renderToScreen = true; pipOut.render(renderer, null, pipTarget);
  renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight);
}

// ------------------------------------------------------------------ race life cycle
const models = new Map();
let race = null, net = null, mode = 'menu', paused = false, solo = null, lobby = { laps: 3, difficulty: 1, map: null }, now = 0, finishAt = null, wrongT = 0, tvT = 0, tvK = null, lastRace = null, posT = 0, clampT = 0, shownRank = 0;

function clearRace() { for (const m of models.values()) { scene.remove(m.group); m.dispose(); } models.clear(); fx.reset(); race?.items.reset(); wreckCam.stop(); ui.setWreckCam(null); race = null; }
function begin(opts) {
  clearRace(); race = new Race({ track, onEvent, ...opts });
  for (const k of race.karts) { const m = createKartModel(k.kind, k.paint); scene.add(m.group); models.set(k.id, m); }
  cam.snap(); cam.mode = ''; cam.t = 0; finishAt = null; paused = false; wrongT = 0; shownRank = 0; race.items.reset(); watch.hold = 2;
}
/** Swap the road, its scenery and its item boxes. Ends the race that is on. */
function useMap(id) {
  const map = mapById(id); if (map === track.map) return;
  clearRace(); view.dispose(); world.dispose(); track = createTrack(map.id); ui.setTrack(track);
  world = createWorld(scene, renderer, track, level); view = new ItemsView(scene, track, fx); cam.track = wreckCam.track = track;
}
const wantedMap = () => (net && !net.isHost ? lobby.map : ui.race.map);
function showMap() { if (mode === 'menu' && mapById(wantedMap()) !== track.map) demo(); }   // behind the menus
const wall = () => performance.now() / 1000;
let soloOff = 0; const soloClock = () => wall() - soloOff;           // stops while paused
function demo() {
  useMap(wantedMap()); const [zone, f] = track.map.demo;
  const roster = makeRoster(PAINTS.slice(0, 4).map((p, i) => ({ owner: 'x' + i, name: p.name, paint: i })));
  begin({ roster, startAt: wall() - 1, clock: wall, demo: true, difficulty: 2 }); mode = 'menu'; tvT = 0;
  race.karts.forEach((k, i) => { const g = track.place(track.zoneAt(zone, f) - i * 7, i % 2 ? 3 : -3); Object.assign(k, { x: g.x, y: g.y, z: g.z, yaw: g.yaw, vx: Math.sin(g.yaw) * 25, vz: Math.cos(g.yaw) * 25 }); const p = track.project(g.x, g.z); k.cut = 0; k.s = k.prevS = p.s; k.lateral = p.lateral; k.progress = p.s + track.length; k.lap = 1; k._exitS = p.s; k.groundY = g.y; });
  audio.zone(null); audio.music('menu');
}
function startSolo(o) {
  solo = o; soloOff = 0; useMap(o.map); begin({ roster: makeRoster([{ owner: 'me', name: o.name, paint: o.paint }]), laps: o.laps, difficulty: o.difficulty, startAt: soloClock() + COUNTDOWN + 1.2, clock: soloClock });
  enterRace();
}
function enterRace() { mode = 'race'; input.reset(); ui.show('hud'); audio.stopAll(); audio.music('race'); ui.banner(race.laps === 1 ? 'One lap' : `${race.laps} laps`, 'Finish high. Wreck the Jeep.', 'info', 1500); }
function toMenu(screen = 'title', data = {}) { demo(); ui.show(screen, data); }

// ------------------------------------------------------------------ online
const FRIENDLY = (e) => (e && e.code && e.message ? e.message : 'Could not connect. Check your connection and try again.');
function connect() {
  leaveNet(); net = new Net({ transport: params.get('local') ? 'broadcast' : 'peerjs' }); const n = net;
  n.on('players', () => { if (n !== net) return; if (n.isHost) n.send({ t: 'options', ...lobby }); if (mode === 'menu') showLobby(); });
  n.on('ping', () => { if (n === net && mode === 'menu' && ui.screen === 'lobby') showLobby(); });
  n.on('left', (id, p) => { if (n !== net) return; const name = p?.name || n.players.find((q) => q.id === id)?.name; if (name) ui.toast(`${name} left`); if (mode === 'race') race?.playerLeft(id); });
  n.on('closed', (reason, text) => { if (n !== net) return; net = null; toMenu('online', { error: text || 'The host closed the room.' }); });
  n.on('state', (from, d) => { if (n === net) race?.state(from, d); });
  n.on('msg', (from, m) => {
    if (n !== net) return; const host = from === n.hostId;
    if (m.t === 'options' && host) { lobby = { laps: clamp(m.laps | 0, 1, 9), difficulty: clamp(m.difficulty | 0, 0, 2), map: mapById(m.map).id }; if (mode === 'menu') { showLobby(); showMap(); } }
    else if (m.t === 'start' && host) startOnline(m);
    else if (m.t === 'results' && host) { if (mode === 'race' && Array.isArray(m.rows)) onEvent({ t: 'results', rows: m.rows.slice(0, 8) }); }
    else if (m.t === 'lobby' && host) { if (mode !== 'menu') demo(); n.setProfile({ ready: false }); ui.show('lobby', lobbyData()); }
    else race?.message(from, m);
  });
  return n;
}
function leaveNet() { const n = net; net = null; n?.leave(); if (location.search.includes('room=')) history.replaceState(null, '', location.pathname + (params.get('local') ? '?local=1' : '')); }
const lobbyData = () => ({ code: net.code, link: `${location.origin}${location.pathname}?${params.get('local') ? 'local=1&' : ''}room=${net.code}`, players: net.players.map((p) => ({ ...p, isHost: p.id === net.hostId })), isHost: net.isHost, myId: net.myId, ...lobby });
function showLobby() { if (net?.code && net.myId != null && (ui.screen === 'lobby' || ui.screen === 'online')) ui.show('lobby', lobbyData()); }
function startOnline(m) {
  if (!Array.isArray(m.roster) || m.roster.length > 8 || !m.roster.some((r) => r.owner === net.myId)) return;
  useMap(m.map); begin({ roster: m.roster, laps: clamp(m.laps | 0, 1, 9), difficulty: clamp(m.difficulty | 0, 0, 2), startAt: m.at, clock: () => net ? net.hostTime() : wall(), net, myOwner: net.myId }); enterRace();
}

ui.on('host', async (p) => { const n = connect(); try { n.setProfile({ paint: p.paint }); await n.host(p.name); if (n !== net) return; n.setProfile({ paint: p.paint }); lobby = { ...ui.race }; ui.show('lobby', lobbyData()); audio.play('join'); } catch (e) { if (n === net) { net = null; ui.show('online', { error: FRIENDLY(e) }); } } });
ui.on('join', async (p) => { const n = connect(); try { n.setProfile({ paint: p.paint }); await n.join(p.code, p.name); if (n !== net) return; ui.show('lobby', lobbyData()); audio.play('join'); } catch (e) { if (n === net) { net = null; ui.show('online', { code: p.code, error: FRIENDLY(e) }); } } });
ui.on('profile', (p) => net?.myId != null && net.setProfile({ name: p.name, paint: p.paint }));
ui.on('ready', ({ ready }) => net?.setProfile({ ready }));
ui.on('options', (o) => { lobby = { laps: o.laps, difficulty: o.difficulty, map: o.map }; if (net?.isHost) net.send({ t: 'options', ...lobby }); });
ui.on('map', () => setTimeout(showMap, 60));                       // building it blocks for a moment: let the button light up first
ui.on('startRace', (o) => {
  if (!net?.isHost) return; lobby = { laps: o.laps, difficulty: o.difficulty, map: o.map }; net.hostLocked = true;
  const m = { t: 'start', ...lobby, at: net.hostTime() + COUNTDOWN + 1.4, roster: makeRoster(net.players.slice(0, MAX_HUMANS).map((p) => ({ owner: p.id, name: p.name, paint: p.paint }))) };
  net.send(m); startOnline(m);
});
ui.on('leave', () => { leaveNet(); showMap(); });
let afterRecap = null;                                             // the film plays once, before the very first solo race
ui.on('solo', (o) => {
  audio.unlock(); let seen = params.has('debug'); try { seen ||= !!localStorage.getItem('dekujuu-seen'); localStorage.setItem('dekujuu-seen', '1'); } catch { seen = true; }
  if (seen) startSolo(o); else { afterRecap = () => startSolo(o); ui.show('recap'); }
});
ui.on('recapDone', () => { const f = afterRecap; afterRecap = null; f?.(); });
ui.on('pause', () => togglePause()); input.on('pause', () => togglePause());
ui.on('resume', () => togglePause(false));
ui.on('restart', () => { if (!net && solo) startSolo(solo); });
ui.on('quit', () => { leaveNet(); toMenu(); });
ui.on('again', () => { if (net?.isHost) { net.hostLocked = false; net.send({ t: 'lobby' }); demo(); ui.show('lobby', lobbyData()); } else if (!net && solo) startSolo(solo); });
ui.on('settings', applySettings);
ui.on('ui', (n) => { audio.unlock(); audio.play(n); });
ui.on('screen', (n) => { if (n === 'recap') audio.music(null); else if (mode === 'menu' && n) audio.music('menu'); });

function togglePause(on = !paused) {
  if (mode !== 'race' || on === paused) return; paused = on;
  if (on) { pausedAt = wall(); ui.show('pause', { online: !!net }); if (!net) audio.duck(0.6, 1); } else { if (!net) soloOff += wall() - pausedAt; input.reset(); ui.show('hud'); }
}
let pausedAt = 0;
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'race' && !net && !paused) togglePause(true); });
for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => audio.unlock(), { capture: true });

// ------------------------------------------------------------------ what events look and sound like
const at = (x, y, z) => { const c = cam.cam.position, dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, y - c.y, dz), e = cam.cam.matrixWorld.elements; return { dist: Math.max(0, d - 7), pan: d < 1 ? 0 : clamp((dx * e[0] + dz * e[2]) / d, -1, 1) }; };
const sound = (n, k, gain) => { if (mode === 'race') audio.play(n, k ? (k === race.me ? { gain } : { ...at(k.x, k.y, k.z), gain }) : { gain }); };
const tag = (k) => ({ text: k === race.me ? 'You' : k.name, color: colorOf(k) });

function onEvent(e) {
  const k = e.id != null ? race?.byId.get(e.id) : null, me = race?.me, mine = k && k === me, quiet = mode !== 'race' && !race?.demo; if (!race) return;
  const hud = !race.demo && !quiet;
  switch (e.t) {
    case 'count': if (!hud) break; ui.countdown(e.n); audio.play(e.n ? 'countdown' : 'go'); break;
    case 'stall': if (hud) { ui.banner('Too early', 'Wheelspin', 'danger', 1100); fx.smoke(k.x, k.y + 0.3, k.z, { count: 10, size: 1.6, life: 1.2 }); } break;
    case 'boost': if (hud) { sound(e.src === 'pad' ? 'pad' : 'boost', k); if (mine) { ui.flash('boost'); input.rumble(0.35, 120); if (e.src === 'start') ui.banner(e.level > 1 ? 'Perfect start' : 'Good start', '', 'go', 1000); } } break;
    case 'driftLevel': if (mine && hud) audio.play('drift' + e.level); break;
    case 'hop': case 'jump': if (hud) sound(e.t, k); break;
    case 'trick': if (mine && hud) audio.play('hop', { gain: 1.3 }); break;
    case 'land': if (hud) sound('land', k, clamp(e.v / 12, 0.3, 1)); if (e.v > 5) { for (let i = 0; i < 5; i++) fx.dust(k.x + Math.sin(i * 1.3) * 1.2, k.y + 0.1, k.z + Math.cos(i * 1.3) * 1.2, world.env.day > 0.5 ? '#c9a777' : '#8d93a8'); if (mine) { cam.bump(0.2); input.rumble(0.3, 80); } } break;
    case 'wall': if (hud) sound('wall', k, clamp(e.v / 14, 0.3, 1)); fx.sparks(k.x, k.y + 0.5, k.z, null, '#ffd27a', 10); if (mine) { cam.bump(clamp(e.v / 30, 0.1, 0.5)); input.rumble(0.5, 90); } break;
    case 'crash': { const o = race.byId.get(e.other); if (e.v > 2) fx.sparks(e.x, e.y, e.z, null, '#ffe0a0', Math.min(24, 6 + e.v * 1.5)); if (hud && e.v > 1.5) audio.play('crash', { ...at(e.x, e.y, e.z), gain: clamp(e.v / 12, 0.25, 1) }); if (mine || o === me) { cam.bump(clamp(e.v / 22, 0.08, 0.55)); input.rumble(clamp(e.v / 15, 0.2, 1), 130); } break; }
    case 'spin': if (hud) sound('spin', k); fx.smoke(k.x, k.y + 0.4, k.z, { count: 6, size: 1.3, life: 0.8 }); if (mine) { cam.bump(0.4); ui.flash('hit'); } { const by = race.byId.get(e.by); if (hud && by?.runawayT > 0 && (mine || by === me)) ui.feed([tag(by), { item: 'runaway' }, tag(k)], 'hit'); } break;
    case 'blocked': if (hud) sound('blocked', k); fx.sparks(k.x, k.y + 1, k.z, null, '#dff0ff', 16); break;
    case 'item': if (mine && hud) audio.play('itemGet'); break;
    case 'box': if (hud) sound('itemBox', k); if (mine) audio.play('roll'); if (e.remote) break; break;
    case 'use': {
      const by = race.byId.get(e.by); if (hud) sound(e.item, by);
      if (hud && e.item === 'runaway' && by === me) { ui.banner('No brakes', 'Hold on. Nothing can stop you', 'epic', 1800); ui.flash('boost'); cam.bump(0.6); input.rumble(1, 500); }
      if (hud && e.item === 'clamp') { const to = race.byId.get(e.target); if (to) ui.feed([tag(by), { item: 'clamp' }, 'is after', tag(to)], 'hit'); if (to && to === me) { ui.banner('Wheel Clamp', me.item === 'shield' ? 'Coming for you. Use that shell' : 'Coming for you. Find a shell', 'danger', 1900); audio.play('warning'); } }
      if (e.item === 'horn' && by === me) cam.bump(0.35); break; }
    case 'hit': { const by = race.byId.get(e.by); if (hud && e.item === 'paint') { sound('splat', k); if (mine) ui.paintSplat(by ? colorsOf(by) : undefined); } if (e.item === 'drone' || e.item === 'clamp') fx.explosion(k.x, k.y + 0.6, k.z, 0.35, { debris: 6 }); if (hud && by && by !== k && (mine || by === me)) ui.feed([tag(by), { item: e.item }, tag(k)], 'hit'); break; }
    case 'fall':
      if (hud) { sound('fall', k, mine ? 1 : 0.9); if (k.kind === 'jeep' || (e.by != null && e.by === me?.id)) wreckCam.start(k); if (mine) { ui.banner('No brakes', 'Again', 'danger', 1700); input.rumble(0.8, 300); } }
      break;
    case 'wreck': onWreck(e, k, me, mine, hud); break;
    case 'respawn': if (hud) { sound('respawn', k); if (mine) cam.snap(); } for (let i = 0; i < 6; i++) fx.smoke(k.x + Math.sin(i) * 1.2, k.y + 0.5, k.z + Math.cos(i) * 1.2, { size: 1.4, life: 0.6, color: '#ffffff' }); break;
    case 'lap': if (!mine || !hud || e.lap < 2) break; if (e.lap === race.laps) { ui.banner('Final lap', race.jeep.armor > 0 && !me.jeepWrecks ? 'The Jeep still owes you' : '', 'epic', 2200); audio.play('finalLap'); audio.music('final'); } else { ui.banner(`Lap ${e.lap}`, '', 'info', 1300); audio.play('lap'); } break;
    case 'finish': if (!hud) break; if (mine) { finishAt = now; const r = k.rank; ui.banner(r === 1 ? 'First place' : `Finished ${r}${['', 'st', 'nd', 'rd'][r] || 'th'}`, me.jeepWrecks ? `Jeep wrecked x${me.jeepWrecks}` : 'The Jeep got away', r <= 3 ? 'epic' : 'info', 3400); audio.play(r <= 3 ? 'win' : 'finish'); audio.music('results'); for (let i = 0; i < 4; i++) fx.confetti(k.x + Math.sin(i * 1.6) * 3, k.y + 3, k.z + Math.cos(i * 1.6) * 3); } else ui.feed([tag(k), `finished ${k.rank}${['', 'st', 'nd', 'rd'][k.rank] || 'th'}`], 'info'); break;
    case 'takeover': ui.feed([{ text: k.name, color: colorOf(k) }, 'drives itself now'], 'info'); break;
    case 'results': showResults(e.rows); break;
  }
}
function onWreck(e, k, me, mine, hud) {
  const by = e.by != null ? race.byId.get(e.by) : null, big = k.kind === 'jeep', ground = e.cause === 'cliff' ? VALLEY_Y : k.groundY ?? e.y;
  fx.explosion(e.x, e.y + 0.6, e.z, (big ? 1.35 : 1.05) * (e.cause === 'cliff' ? 1.6 : 1), { ground, colors: colorsOf(k), debris: 30 }); fx.shockwave(e.x, ground + 0.2, e.z, 16, '#ffd9a0');
  const splash = e.cause === 'cliff' && world.water; if (splash) for (let i = 0; i < 16; i++) { const a = i * 2.4, r = 1 + (i % 4) * 1.6; fx.smoke(e.x + Math.sin(a) * r, ground + 0.6 + (i % 5) * 1.4, e.z + Math.cos(a) * r, { size: 3.4, life: 1.5, color: '#eaf6fb' }); }
  if (!hud) return;
  const p = at(e.x, e.y, e.z); audio.play('explosion', mine ? {} : { ...p, dist: big || by === me ? p.dist * 0.35 : p.dist }); audio.duck(0.5, 1.2);
  cam.bump(mine ? 0.9 : clamp(1 - p.dist / 60, 0, 0.8)); if (mine) { ui.flash('wreck'); input.rumble(1, 400); }
  if (big && !wreckCam.on) wreckCam.start(k);
  ui.feed(by ? [tag(by), { icon: 'boom' }, tag(k)] : [tag(k), splash ? 'went for a swim' : e.cause === 'cliff' ? 'missed the road entirely' : 'fell apart'], big ? 'jeep' : 'wreck');
  if (by && by === me && !me.finished) { const pts = big ? POINTS_JEEP_WRECK : POINTS_WRECK; ui.banner(big ? 'Payback!' : 'Wrecked', `+${pts} points. ${big ? (e.cause === 'cliff' ? 'Enjoy the view, Jeep' : 'That will not buff out') : k.name + ' is out for a bit'}`, big ? 'epic' : 'go', big ? 2800 : 1600); audio.play(big ? 'jeepWreck' : 'position'); if (big) for (let i = 0; i < 2; i++) fx.confetti(me.x, me.y + 3, me.z); }
}
function showResults(rows) {
  if (mode !== 'race') return; mode = 'results'; paused = false; ui.setWreckCam(null); wreckCam.stop(); const me = race.me, i = rows.findIndex((r) => r.id === me.id), won = i === 0, mineR = rows[i] || {};
  lastRace = { rows: rows.map((r) => ({ ...r, me: r.id === me.id })), online: !!net, isHost: !net || net.isHost, canAgain: !net || net.isHost, won, jeepWrecksByMe: mineR.jeepWrecks || 0 };
  audio.zone(null); audio.music('results'); if (!won && !mineR.jeepWrecks) audio.play('lose'); ui.show('results', lastRace);
}

// ------------------------------------------------------------------ per frame
const v3 = new THREE.Vector3(), smokeT = new Map(), tags = [];
function wheels(k, dt) { // sparks, tyre marks, dust, flames
  if (k.wreckT > 0 || k.falling) { for (let w = 0; w < 2; w++) fx.skid(k.id, w, k.x, k.y, k.z, 0, 0, false); return; }
  const s = Math.sin(k.yaw), c = Math.cos(k.yaw), slide = k.grounded && (k.drift || k.spinT > 0 || (k.input?.brake > 0.5 && k.speed > 12)), day = world.env.day > 0.5;
  for (let w = 0; w < 2; w++) {
    const o = w ? 0.82 : -0.82, x = k.x - s * 1.15 - c * o, z = k.z - c * 1.15 + s * o; fx.skid(k.id, w, x, k.y, z, 0, 0, !!slide && !(k.hopY > 0));
    if (k.drift && k.grounded && k.driftLevel > 0) fx.sparks(x, k.y + 0.12, z, { x: -s * 5 - c * o * 4, y: 3, z: -c * 5 + s * o * 4 }, SPARK[k.driftLevel], 2, { vx: k.vx * 0.55, vy: 0, vz: k.vz * 0.55 });
    const t = (smokeT.get(k.id * 2 + w) || 0) - dt; if (t <= 0 && k.grounded && (slide || k.offroad) && Math.abs(k.speed) > 7) { smokeT.set(k.id * 2 + w, 0.05); if (k.offroad) fx.dust(x, k.y + 0.1, z, '#b9925f', { vx: k.vx * 0.3, vy: 1, vz: k.vz * 0.3 }); else fx.smoke(x, k.y + 0.15, z, { size: 0.7, life: 0.5, alpha: 0.35, vx: k.vx * 0.3, vy: 0.6, vz: k.vz * 0.3, color: day ? '#e8e4da' : '#b9c0dc' }); } else smokeT.set(k.id * 2 + w, Math.max(t, 0));
  }
}
function updateTags() {
  tags.length = 0; const me = race.me, W = innerWidth, H = innerHeight;
  for (const k of race.karts) {
    if (k === me || (k.kind === 'police')) continue; const dx = k.x - cam.cam.position.x, dz = k.z - cam.cam.position.z, d = Math.hypot(dx, dz), far = k.kind === 'jeep' ? 170 : 90;
    let vis = d < far && !(k.wreckT > 0) && !k.falling && !me?.finished; if (vis) { v3.set(k.x, k.y + 3.1, k.z).project(cam.cam); vis = v3.z < 1 && Math.abs(v3.x) < 0.97 && Math.abs(v3.y) < 0.95; }
    tags.push({ id: k.id, name: k.name, kind: k.kind, color: colorOf(k), visible: vis, x: (v3.x * 0.5 + 0.5) * W, y: (0.5 - v3.y * 0.5) * H, scale: clamp(26 / d, 0.6, 1.15) });
  }
  ui.setTags(tags);
}
function updateHud(dt) {
  const me = race.me, j = race.jeep, road = track.lane(me.cut), p = road.sample(me.s), rel = Math.cos(me.yaw - p.yaw); wrongT = rel < -0.3 && me.speed > 4 && !me.falling && !(me.spinT > 0) ? wrongT + dt : 0;
  const edge = road.edge(me.s, -1), toEdge = edge.at + me.lateral, warn = edge.type === 'cliff' && !me.falling && toEdge < 3 && me.grounded; if (warn && (posT -= dt) <= 0) { posT = 0.45; audio.play('warning', { gain: 0.6 }); }
  if (shownRank && me.rank < shownRank && race.t > 4 && !me.finished) audio.play('position'); shownRank = me.rank;
  let dist = track.delta(me.s, j.s); const near = Math.abs(dist) < 45 && j.wreckT <= 0;
  const g = Math.max(0, race.t);
  let lead = null; for (const k of race.karts) if (k.human && !k.finished && (!lead || k.progress > lead.progress)) lead = k;
  let boot = null; for (const e of race.items.entities.values()) if (e.item === 'clamp' && e.target === me.id) { const d = track.delta(e.s, me.s); boot = d < -25 ? d + track.length : Math.max(0, d); }
  if (boot != null && (clampT -= dt) <= 0) { clampT = Math.max(0.3, Math.min(1.2, boot / 90)); audio.play('warning', { gain: boot < 90 ? 0.8 : 0.4 }); }
  ui.updateHud({
    rank: me.rank, total: race.karts.length, lap: me.lap, laps: race.laps, time: me.finished ? me.finishTime : g, speedKmh: me.speed * 3.6 * 1.25, item: me.item, itemRolling: me.itemRollT > 0, behind: g > 5 ? me.behind : 0, leader: lead && lead !== me ? lead.name : '', help: me.finished ? 0 : me.help, clamp: boot,
    driftLevel: me.driftLevel, driftCharge: me.driftCharge, boost: me.boostT > 0 ? 1 : 0, points: me.jeepWrecks * POINTS_JEEP_WRECK + me.wrecks * POINTS_WRECK + (me.finished ? scoreOf(me) - me.jeepWrecks * POINTS_JEEP_WRECK - me.wrecks * POINTS_WRECK : 0),
    jeep: { armor: j.wreckT > 0 || j.falling ? 0 : j.armor, dist, wrecked: j.wreckT > 0 || j.falling, wrecksByMe: me.jeepWrecks, targetId: near && dist < 0 && dist > -14 ? me.id : null },
    karts: race.karts.map((k) => ({ id: k.id, x: k.x, z: k.z, kind: k.kind, color: colorOf(k), me: k === me })),
    wrongWay: wrongT > 0.9, warningCliff: warn, paint: me.paintT > 0 ? me.paintT / 4 : 0, smoke: me.smokeT > 0 ? me.smokeT / TUNE.smoke : 0, ping: net && !net.isHost ? net.players.find((q) => q.id === net.myId)?.ping : null, spectating: me.finished && !race.over && !!net,
  });
}
// A hidden tab gets no frames. Online the others still need this computer's karts, so a worker keeps the race ticking.
try {
  const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),40)'], { type: 'text/javascript' })));
  w.onmessage = () => { if (!document.hidden || !net || mode !== 'race' || !race) return; const t = performance.now(), dt = Math.min((t - last) / 1000, 0.25); if (dt > 0.02) { last = t; race.update(dt, null); } };
} catch { /* no workers: the race just pauses for this player */ }
let last = performance.now();
function frame() {
  requestAnimationFrame(frame); const t = performance.now(), raw = Math.min((t - last) / 1000, 0.25); last = t; if (!(raw > 0) || !race) return; watchSpeed(raw);
  const stop = paused && !net, dt = stop ? 0 : raw; now += dt;
  const held = mode === 'race' ? input.read() : null, look = held?.look; if (held && (paused || race.me?.finished)) Object.assign(held, { steer: 0, throttle: 0, brake: 0, drift: false, use: false });
  if (!stop) race.update(dt, held); if (!race) return;
  const me = race.me;
  for (const k of race.karts) { models.get(k.id).update(k, dt, now, fx); if (dt) wheels(k, dt); }
  view.sync(race.items, race.karts, dt, now);
  if (dt) {
    if (race.demo) { tvT -= dt; if (tvT <= 0 || !tvK || !race.karts.includes(tvK)) { tvT = 9; const f = race.karts.filter((k) => k.kind !== 'police' && !k.falling && !(k.wreckT > 0)); tvK = f[(Math.random() * f.length) | 0] || race.karts[0]; cam.snap(); } cam.tv(tvK, dt); }
    else cam.chase(me, dt, { back: look, intro: race.phase === 'grid' ? clamp((-race.t - 2.2) / 2.4, 0, 1) : 0, orbit: me.finished && now - finishAt > 0.6 });
    wreckCam.update(dt); fx.update(dt, cam.cam);
  }
  world.update(dt, now, cam.look);
  const live = mode === 'race' && !stop;
  if (live) {
    updateHud(dt); updateTags(); ui.setWreckCam(wreckCam.on ? true : null, wreckCam.kart?.kind === 'jeep' ? 'Jeep cam' : 'Crash cam');
    const zone = track.lane(cam.cut).sample(cam.s).zone; audio.zone(track.map.sound[zone] || zone);
    for (const k of race.karts) { if (k.wreckT > 0) continue; const own = k === me, a = own ? null : at(k.x, k.y, k.z); audio.engine(k.id, { own, kind: k.kind, speed: Math.abs(k.speed), throttle: k.local ? k.input?.throttle || 0 : 0.8, boost: k.boostT > 0, drift: !!k.drift, dist: own ? 0 : a.dist, pan: own ? 0 : a.pan }); }
  }
  render(live && wreckCam.on);
}

// ------------------------------------------------------------------ boot
applySettings(ui.settings); demo();
const room = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
ui.show(room ? 'online' : 'title', room ? { code: room } : {});
if (params.has('debug')) window.game = { put(k, s, lat, v = 32, cut = 0) { k.cut = cut; const g = track.lane(cut).place(s, lat); Object.assign(k, { x: g.x, y: g.y, z: g.z, yaw: g.yaw, vx: Math.sin(g.yaw) * v, vz: Math.cos(g.yaw) * v, vy: 0, falling: false, wreckT: 0, grounded: true, spinT: 0, groundY: g.y }); k.progress += track.delta(k.s, s); k.s = k.prevS = s; k.lateral = lat; }, get race() { return race; }, get net() { return net; }, get world() { return world; }, get track() { return track; }, ui, cam, renderer, audio, wreckCam, startSolo, fx, set quality(v) { watch.auto = false; setLevel(v); } };
requestAnimationFrame(frame);
