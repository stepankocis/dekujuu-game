// A real town in daylight, built from OpenStreetMap data and an aerial photo. Same interface as the neon world in src/world.js.
import * as THREE from 'three';
import { Geo } from './util.js';
import { U, litMaterial } from './materials.js';
import { detailTexture, signAtlas, decalAtlas } from './textures.js';
import { createEnvironment } from './env.js';
import { Land, buildLand } from './town/ground.js';
import { townTexture, townMaterial, signs } from './town/textures.js';
import { Chunks, buildHouses } from './town/houses.js';
import { buildStreet } from './town/street.js';
import { Mask, buildNature } from './town/nature.js';

/**
 * spec, one per town:
 *   id        names the photos: assets/<id>.webp and assets/<id>-far.webp
 *   data      src/maps/<id>-data.js        box, px   the detailed part in metres and its picture's pixels per metre (as in tools/<id>-map.mjs)
 *   style     zone -> how the road and its edges look: town, village, pond, rim, field, forest or hall (indoors: walls come from `extras`)
 *   words     what the signs say: { name, edge: [title, line below], shops, extra }, see signs()
 *   zebra     [[zone, 0..1], ...]          boards(board, {...})   puts up the signs that belong to this place
 *   optional: setts(0..1 of the lap) granite paving there; whiteWall(point, side, s); gate: [x, z] where a road leaves into the valley;
 *             mallWall(x, z): wall layer of a shopping centre there; basin: the valley has upright walls and water in it (town/basin.js); hole(x, z): how high the walls of a building start there
 *   extras(ctx) builds what only this town has. May return { see(s, cut), shade(s, cut) -> 0..1 how much a roof keeps the light out, dispose() }
 */
export function createTown(scene, renderer, track, quality, spec) {
  const root = new THREE.Group(), own = []; scene.add(root);
  const small = renderer.capabilities.maxTextureSize < 4096 || matchMedia('(pointer: coarse)').matches; // phones get a coarser painted map
  const envr = createEnvironment(scene, renderer, track, { top: new THREE.Color('#6ea6d2'), hor: new THREE.Color('#cbdbe0'), fog: new THREE.Color('#c2d0d2'), near: 130, far: 1250 }), land = new Land(track, spec), detail = detailTexture(), atlas = signAtlas(), decals = decalAtlas(), boards = signs(spec.data.streets.map((s) => s[0]).filter((s, i, a) => a.indexOf(s) === i), spec.words);
  const mask = new Mask(land), chunks = new Chunks(), signGeo = new Geo(), glow = new Geo(), tt = townTexture(small ? 512 : 1024), town = townMaterial(tt); own.push(detail, atlas.tex, decals.tex, boards.tex, tt, town);
  own.push(buildLand(land, detail, root, small)); buildHouses(land, chunks, boards, signGeo);
  const street = buildStreet(land, root, chunks, detail, atlas, decals, boards, signGeo, glow, mask); own.push(street);
  const extra = spec.extras({ track, land, chunks, street, boards, signGeo, glow, atlas, decals, detail, root, own, mask, town }) || {}; if (extra.dispose) own.push(extra);
  const nature = buildNature(land, root, mask); own.push(nature); chunks.meshes(town, root);
  const put = (g, mat) => { const m = new THREE.Mesh(g.build(), mat); m.matrixAutoUpdate = false; m.receiveShadow = true; root.add(m); own.push(mat); };
  put(signGeo, litMaterial({ map: boards.tex })); put(glow, new THREE.MeshBasicMaterial({ map: atlas.tex, vertexColors: true })); root.updateMatrixWorld(true);

  let q = null;
  function setQuality(v) { if (v === q) return; q = v; envr.setShadows(v !== 'low'); nature.setDensity(v === 'low' ? 0.55 : 1); town.setFine(v !== 'low'); scene.traverse((o) => { if (o.material && !Array.isArray(o.material)) o.material.needsUpdate = true; }); }
  setQuality(quality);
  return {
    env: envr.env, sun: envr.sun, terra: land, water: !!spec.basin,
    update(dt, now, focus) { U.uTime.value = now % 3600; if (q !== 'low' && focus) envr.followShadow(focus); },
    applyEnvironment(s, cut = 0) { const e = envr.apply(s, extra.shade?.(s, cut)); extra.see?.(s, cut); envr.sun.castShadow = q !== 'low'; return e; },
    setQuality,
    dispose() { root.traverse((o) => o.geometry?.dispose()); own.forEach((o) => o.dispose()); envr.dispose(); scene.remove(root); },
  };
}
