# Dekujuu Drift: architecture and module contract

Browser kart racer. Static files only, no build step, hosted on GitHub Pages under a sub-path
(so **every URL is relative**; no CDN; vendored libs in `vendor/`). ES modules + import map
(`three`, `three/addons/`). Three r180.

**Story**: the purple-haired hero (every human player) was rammed by the jeep driver, lost his brakes and flew off a
cliff (`assets/recap.mp4`). This race is payback: win, and send the jeep over the cliff.
Characters come from the user's own animated film. Keep both drivers likeable cartoon characters; jokes are about
driving, never about looks or ethnicity. No Nintendo/Mario names, items, art, sounds or look-alikes.

Conventions: see the top of `src/track.js` (read it) and `src/config.js` (read it). Y up, metres, seconds.
yaw forward = (sin, 0, cos); model forward = +Z; right = (-cos yaw, 0, sin yaw); steering right decreases yaw.
"PURE" modules must not import three or touch the DOM (they run in node tests).

## Kart state (plain object, created by `physics.createKart`)
```
{ id, kind:'hero'|'jeep'|'police', name, paint /*index into PAINTS*/, ai:bool, local:bool /*simulated on this client*/, owner /*peer id*/,
  x,y,z, yaw, vx,vy,vz, speed /*signed forward speed*/, steer /*smoothed -1..1, + right*/,
  s, lateral, lap /*0 before the line, 1 on first lap..*/, progress /*lap*length+s monotonic for ranking*/, prevS,
  grounded, airTime, drift /*0|-1|1*/, driftCharge /*seconds*/, driftLevel /*0..3*/, boostT /*seconds left*/, boostPow,
  spinT /*seconds left spinning out*/, paintT /*screen covered*/, smokeT /*blinded by a smoke bomb*/, shieldT, invulnT, hopY,
  wreckT /*>0 while wrecked, counts down to respawn*/, falling:bool, armor /*jeep only, 0..JEEP_ARMOR*/,
  lastHitBy, lastHitAt, item /*id|null*/, itemRollT /*roulette*/, finished:bool, finishTime, rank,
  behind, help /*catch-up, see comeback.js*/, runawayT /*No Brakes*/,
  wrecks /*others I wrecked*/, jeepWrecks, points, pitch, roll /*visual*/, input }
```
Input: `{ steer:-1..1, throttle:0..1, brake:0..1, drift:bool, use:bool, back:bool /*throw/look backwards*/ }`

## Modules
### src/physics.js  PURE
- `createKart({id,kind,name,paint,ai,local,owner}, track, gridIndex) -> kart`
- `stepKart(kart, input, dt, track, now, ev)`  integrates one local kart at fixed dt; pushes events to array `ev`.
- `collideKarts(karts, dt, now, ev)` pairwise. Resolver rule: local vs local -> change both. local human vs remote AI -> change
  the local one and push `{t:'bump',id:remoteId,ix,iz,by,dmg}` (sent to its owner). local human vs remote human -> change only the local one.
  Local AI vs remote human -> skip (the human's client resolves it).
- `applyBump(kart, bump, now, ev)`, `applyHit(kart, {kind:'spin'|'blast'|'paint'|'smoke'|'shove', by, ix, iz, dmg}, now, ev) -> bool` (false if shield/invuln/wrecked absorbed it)
- `wreck(kart, cause, now, ev)`; causes `'cliff'|'armor'`. Credits `lastHitBy` if within 5 s.
- `rankKarts(karts)` sets rank by finish order then progress.
- Events: `{t:'boost',id,level} {t:'land',id,v} {t:'jump',id} {t:'wall',id,v} {t:'crash',id,v,x,y,z}(kart-kart) {t:'spin',id,by} {t:'fall',id} {t:'wreck',id,by|null,cause,x,y,z}
  {t:'respawn',id} {t:'lap',id,lap} {t:'finish',id,time} {t:'driftLevel',id,level} {t:'bump',...} {t:'blocked',id}`
- `startRunaway(kart)`: the No Brakes item. While `runawayT > 0` the kart steers itself, cannot be hit, and `collideKarts` spins whoever
  touches it. The owner of the *victim* decides that, so it needs no message (`runawayT` is in the snapshot).
### src/comeback.js  PURE
- All catch-up tuning. `rankKarts` sets `kart.behind` (metres behind the leading player; computer karts count only beyond `COMEBACK.cpu`),
  `helpAt(behind) -> 0..1`, `stepKart` eases that into `kart.help` for players: top speed, acceleration, shorter wrecks. Items use it too.
### src/ai.js  PURE
- `aiInput(kart, karts, track, now, dt, difficulty /*0..2*/, itemsView) -> input` (keeps private state on `kart._ai`).
### src/items.js  PURE  (logic)
- `rollItem(rank, total, rng, help, clamp) -> id`; `runaway` and `clamp` only come up with help > 0, and one clamp per 20 s for the whole field
- `paint` and `smoke` share one arc (`_lob`). Paint hits once where it lands; a smoke cloud stays 8 s and blinds each kart that drives in once (not the thrower)
- `class ItemWorld { constructor(track); boxes:[{i,x,y,z,takenT}]; entities:Map(eid->entity);`
  `step(dt, now, karts, ev)`; `use(kart, itemId, now, back) -> useMsg`; `spawn(useMsg, karts, now)`; `removeEntity(eid)`; `takeBox(i)`; `reset()` }`
  `useMsg = {t:'use', eid, by, item, x,y,z, yaw, back, target /*kart id|null*/, seed}` is JSON-safe and broadcast; every client calls `spawn` with it.
  Only a kart's owner (kart.local) detects pickups/hits on that kart. Hits call physics.applyHit and push `{t:'hit',eid,id,by,item}`; pickups push `{t:'box',i,id}`.
### src/itemsView.js  three
- `class ItemsView { constructor(scene, track, fx); sync(itemWorld, karts, dt, now); }`; draws boxes, entities, shield bubbles and the No Brakes flames.
- The face on the smoke bomb is `assets/smoke-face.webp`, used on the model and in its icon. To change it, replace the file (square, transparent background).
### src/effects.js  three
- `class Effects { constructor(scene); update(dt, camera); explosion(x,y,z,scale=1); smoke(x,y,z,opts); sparks(x,y,z,dir,color,n); dust(x,y,z,color);
  flame(x,y,z,vx,vy,vz,color); debris(x,y,z,colors); confetti(x,y,z); shockwave(x,y,z,radius,color); paintSplat(x,y,z,colors); skid(kartId,wheel,x,y,z,nx,nz,on,color); steam(x,y,z); reset() }`. All pooled/instanced, no per-frame allocation.
### src/world.js  three
- `createWorld(scene, renderer, track, quality /*'low'|'high'*/) -> { update(dt, now, focus{x,y,z}), applyEnvironment(s) /*instant sky/fog/light set for the camera at s; called before each render, may be called twice a frame*/, setQuality(q) }`
### src/karts.js  three
- `createKartModel(kind, paintIndex) -> { group, update(kart, dt, now, fx), setLOD?(bool), dispose() }`. Origin at ground centre. `update` animates wheels, steering, body lean, driver head, lights; reads only kart fields. Positioning the group (x,y,z,yaw) is also done by `update`, which hides it as needed when wrecked.
### src/net.js  no three
- PeerJS (global `Peer`, loaded by classic script tag). Star topology, host relays.
  `class Net extends EventTarget-like { host(name) -> Promise<code>; join(code,name) -> Promise; leave(); isHost; myId; code; players:[{id,name,paint,ready,ping}];
  setProfile({name,paint,ready}); send(msg) /*reliable to everyone else*/; sendTo(id,msg); sendState(binary/array) /*unreliable, everyone else*/; on(type, fn) }`
  types: `'players' 'msg'(fromId,msg) 'state'(fromId,data) 'closed'(reason) 'left'(id)`
### src/snapshot.js  PURE
- `packKarts(karts, now) -> array/ArrayBuffer`, `class Interpolator { push(fromId,data,recvTime); apply(karts, renderTime) }` smooths remote karts with buffered interpolation and short extrapolation.
### src/audio.js  WebAudio only, no files
- `class GameAudio { constructor(); unlock(); setVolume(music,sfx); engine(id,{speed,throttle,boost,drift,dist,pan,kind}); stopEngine(id); play(name,{dist,pan,gain}); music(track /*'menu'|'race'|'final'|'results'|null*/); zone(name) /*city|tunnel1|jungle|cliff|tunnel2: ambience + tunnel reverb*/; stopAll() }`
### src/ui.js + css/style.css + index.html
- `class UI { constructor(root); on(name, fn) ... }`: all DOM screens and HUD (see the UI brief).
### src/input.js
- `class Input { read() -> input; enableTouch(bool) }` keyboard, gamepad, touch.
### src/race.js  PURE
- `makeRoster(humans)`, `class Race`: one race, its countdown, scoring and network authority. Each client simulates its own kart; the host
  also simulates the jeep, the police and anyone who left. Happenings reach the app through `onEvent(e)`, remote ones with `e.remote`.
  Kart ids are integers 0..7. Online messages: `options start lobby results` (host only), `use box hit bump ev takeover`.
### src/camera.js  three
- `ChaseCamera` (chase, cliff, menu) and `WreckCam` (picture-in-picture).
### src/main.js
- Boot, render pipeline and auto quality, screens, and what every race event looks and sounds like.
