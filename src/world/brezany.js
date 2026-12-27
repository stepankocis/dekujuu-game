// Dolní Břežany in daylight, built from OpenStreetMap data. Same interface as the neon world in src/world.js.
import * as THREE from 'three';
import DATA from '../maps/brezany-data.js';
import { Geo, rgb } from './util.js';
import { U, litMaterial } from './materials.js';
import { detailTexture, signAtlas, decalAtlas } from './textures.js';
import { createEnvironment } from './env.js';
import { Land, buildLand } from './brezany/ground.js';
import { townTexture, townMaterial, signs } from './brezany/textures.js';
import { Chunks, buildHouses, buildChapel, buildCanopy } from './brezany/houses.js';
import { buildStreet } from './brezany/street.js';
import { Mask, buildNature } from './brezany/nature.js';

export function createBrezany(scene, renderer, track, quality = 'high') {
  const root = new THREE.Group(), own = []; scene.add(root);
  const small = renderer.capabilities.maxTextureSize < 4096 || matchMedia('(pointer: coarse)').matches; // phones get a coarser painted map
  const envr = createEnvironment(scene, renderer, track, { top: new THREE.Color('#6ea6d2'), hor: new THREE.Color('#cbdbe0'), fog: new THREE.Color('#c2d0d2'), near: 130, far: 1250 }), land = new Land(track, DATA), detail = detailTexture(), atlas = signAtlas(), decals = decalAtlas(), boards = signs(DATA.streets.map((s) => s[0]).filter((s, i, a) => a.indexOf(s) === i));
  const mask = new Mask(land), chunks = new Chunks(), signGeo = new Geo(), glow = new Geo(), tt = townTexture(), town = townMaterial(tt); own.push(detail, atlas.tex, decals.tex, boards.tex, tt, town);
  own.push(buildLand(land, detail, root, small)); buildHouses(land, chunks, boards, signGeo); buildChapel(land, chunks); buildCanopy(land, chunks);
  own.push(buildStreet(land, root, chunks, detail, atlas, decals, boards, signGeo, glow, mask)); const nature = buildNature(land, root, mask); own.push(nature); chunks.meshes(town, root);
  const put = (g, mat) => { const m = new THREE.Mesh(g.build(), mat); m.matrixAutoUpdate = false; m.receiveShadow = true; root.add(m); own.push(mat); };
  put(signGeo, litMaterial({ map: boards.tex })); put(glow, new THREE.MeshBasicMaterial({ map: atlas.tex, vertexColors: true }));

  // the laser labs are at work
  const bg = new Geo(), beam = (x, z, tx, tz, col) => { const y = land.height(x, z) + 17; bg.tube([x, y, z], [x + tx, y + 420, z + tz], 0.55, 0.9, 6, rgb(col)); };
  beam(110, 398, -60, -90, '#28ffa0'); beam(128, 392, 70, -120, '#28ffa0'); beam(192, 368, 30, 40, '#ff4a5e');
  const bm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexColors: true, uniforms: { uTime: U.uTime },
    vertexShader: 'varying vec3 vC; varying float vY; void main(){ vC=color; vY=uv.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform float uTime; varying vec3 vC; varying float vY; void main(){ float p=.55+.45*sin(uTime*9.-vY*60.); float on=smoothstep(.0,.08,fract(uTime*.13))*(1.-smoothstep(.72,.8,fract(uTime*.13))); gl_FragColor=vec4(vC*(.25+.5*p)*on*(1.-vY),1.); }' });
  const beams = new THREE.Mesh(bg.build(), bm); beams.frustumCulled = false; beams.renderOrder = 6; root.add(beams); own.push(bm); root.updateMatrixWorld(true);

  let q = null;
  function setQuality(v) { if (v === q) return; q = v; envr.setShadows(v !== 'low'); nature.setDensity(v === 'low' ? 0.55 : 1); scene.traverse((o) => { if (o.material && !Array.isArray(o.material)) o.material.needsUpdate = true; }); }
  setQuality(quality);
  return {
    env: envr.env, sun: envr.sun, terra: land,
    update(dt, now, focus) { U.uTime.value = now % 3600; if (q !== 'low' && focus) envr.followShadow(focus); },
    applyEnvironment(s) { const e = envr.apply(s); envr.sun.castShadow = q !== 'low'; return e; },
    setQuality,
    dispose() { root.traverse((o) => o.geometry?.dispose()); own.forEach((o) => o.dispose()); envr.dispose(); scene.remove(root); },
  };
}
