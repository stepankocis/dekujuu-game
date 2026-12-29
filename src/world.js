// Scenery for the map that is being raced. Each map has a builder with the same interface; this file also holds the neon circuit's. Three groups are shown by where the camera is: night city, daytime jungle/cliff, and both (tunnels, ridge).
import * as THREE from 'three';
import { Geo, LightBake, roadFrame } from './world/util.js';
import { U } from './world/materials.js';
import { detailTexture, signAtlas, decalAtlas } from './world/textures.js';
import { createEnvironment } from './world/env.js';
import { Terrain, buildTerrain } from './world/terrain.js';
import { buildRoad } from './world/road.js';
import { buildCity, buildHalos } from './world/city.js';
import { buildJungle } from './world/jungle.js';
import { createBrezany } from './world/brezany.js';
import { createChodov } from './world/chodov.js';

const BUILD = { neon: createNeon, brezany: createBrezany, chodov: createChodov };
export const createWorld = (scene, renderer, track, quality) => BUILD[track.map.id](scene, renderer, track, quality);

function createNeon(scene, renderer, track, quality = 'high') {
  const root = new THREE.Group(), groups = { day: new THREE.Group(), night: new THREE.Group(), both: new THREE.Group() }; root.add(groups.day, groups.night, groups.both); scene.add(root);
  const R = roadFrame(track);
  const envr = createEnvironment(scene, renderer, track), terra = new Terrain(track), bake = new LightBake();
  const detail = detailTexture(), signs = signAtlas(), decals = decalAtlas();
  // emissive geometry shares one atlas material, split along the road so it can be culled
  const neonGeo = new Map(), neon = { at(s) { const k = Math.floor((((s % track.length) + track.length) % track.length) / 90); let g = neonGeo.get(k); if (!g) neonGeo.set(k, g = new Geo()); return g; } };
  const ctx = { track, R, terra, groups, bake, detail, signs, decals, neon, neonBoth: new Geo(), neonDay: new Geo(), halo: { night: [], both: [] }, later: [] };

  // lights are collected first (city, road), then baked into the ground
  const city = buildCity(ctx);
  const ground = buildTerrain(track, detail, terra, groups, bake); ctx.plateauCol = ground.plateauCol; ctx.hillMat = ground.hillMat;
  const road = buildRoad(ctx); for (const f of ctx.later) f();
  const jungle = buildJungle(ctx);
  const neonMat = new THREE.MeshBasicMaterial({ map: signs.tex, vertexColors: true });
  const put = (g, grp) => { if (!g.i.length) return; const m = new THREE.Mesh(g.build(), neonMat); m.matrixAutoUpdate = false; grp.add(m); };
  for (const g of neonGeo.values()) put(g, groups.night); put(ctx.neonBoth, groups.both); put(ctx.neonDay, groups.day);
  groups.night.add(buildHalos(ctx.halo.night)); groups.both.add(buildHalos(ctx.halo.both));
  root.updateMatrixWorld(true);

  let q = null;
  function setQuality(v) { if (v === q) return; q = v; envr.setShadows(v !== 'low'); jungle.setDensity(v === 'low' ? 0.5 : 1); scene.traverse((o) => { if (o.material && !Array.isArray(o.material)) o.material.needsUpdate = true; }); }
  setQuality(quality);
  return {
    env: envr.env, sun: envr.sun, terra,
    update(dt, now, focus) { U.uTime.value = now % 3600; if (q !== 'low' && focus) envr.followShadow(focus); },
    applyEnvironment(s) {
      const e = envr.apply(s), inTunnel = e.t1 >= 0 || e.t2 >= 0; groups.day.visible = inTunnel || e.day > 0.5; groups.night.visible = inTunnel || e.day <= 0.5;
      envr.sun.castShadow = q !== 'low' && e.day > 0.02; return e;
    },
    setQuality,
    dispose() { root.traverse((o) => o.geometry?.dispose()); for (const t of [detail, signs.tex, decals.tex]) t.dispose(); road.dispose(); city.dispose(); jungle.dispose(); ground.dispose(); envr.dispose(); scene.remove(root); },
  };
}
