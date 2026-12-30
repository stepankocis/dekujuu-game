// What only Dolní Břežany has: the chateau, the laser labs and the monument by the square. The rest is built by town.js.
import * as THREE from 'three';
import DATA from '../maps/brezany-data.js';
import { Geo, rgb } from './util.js';
import { U } from './materials.js';
import { createTown } from './town.js';
import { CHATEAU } from './town/houses.js';
import { L, BITS } from './town/textures.js';

const SPEC = {
  id: 'brezany', data: DATA, box: { x0: -620, z0: -430, x1: 660, z1: 430 }, px: 3.2, gate: [-124, 111],
  style: { town: 'town', pond: 'pond', rim: 'rim', field: 'field', village: 'village' },
  words: { name: 'Dolní Břežany', edge: ['BŘEŽANSKÉ ÚDOLÍ', 'vyhlídka bez zábradlí'], shops: ['HOSPODA U NÁRAZU', 'KAVÁRNA SMYK', 'BRZDY AŽ ZÍTRA', 'PNEU & KNEDLÍKY', 'KNIHOVNA', 'PEKÁRNA RUČNÍ BRZDA', 'KVĚTINY', 'POTRAVINY', 'KADEŘNICTVÍ TURBO', 'CUKRÁRNA'] },
  zebra: [['town', 0.05], ['town', 0.33], ['town', 0.55], ['town', 0.7], ['town', 0.92], ['village', 0.1], ['village', 0.5], ['village', 0.9]],
  setts: (f) => f > DATA.streets[1][1] - 0.012 && f < DATA.streets[2][1],                                                    // round the chateau
  whiteWall: (p, side, s) => side < 0 && p.x > 262 && p.x < 338 && p.z > 240 && p.z < 300 && s < 1300,                         // of the chateau
  boards(board, { boards, track, Z, glow, signGeo, noBrakes }) {
    board(Z.field.end - 10, 1, boards.enter, 1.9, 2.6); board(Z.rim.start + 6, 1, boards.edge, 2.6, 3.1, signGeo, 1, 0.3, 2.2); board(Z.field.start + 22, 1, boards.leave, 1.9, 2.6);
    board(track.zoneAt('rim', 0.3), 1, noBrakes, 2.3, 3.2, glow, 0.85, 0.3, 2.2);
  },
  extras({ land, chunks, root, own }) { buildChapel(land, chunks); buildCanopy(land, chunks); buildMonument(land, chunks); buildBeams(land, root, own); },
};
export const createBrezany = (scene, renderer, track, quality = 'high') => createTown(scene, renderer, track, quality, SPEC);

/** The laser labs are at work. */
function buildBeams(land, root, own) {
  const bg = new Geo(), beam = (x, z, tx, tz, col) => { const y = land.height(x, z) + 17; bg.tube([x, y, z], [x + tx, y + 420, z + tz], 0.55, 0.9, 6, rgb(col)); };
  beam(110, 398, -60, -90, '#28ffa0'); beam(128, 392, 70, -120, '#28ffa0'); beam(192, 368, 30, 40, '#ff4a5e');
  const bm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexColors: true, uniforms: { uTime: U.uTime },
    vertexShader: 'varying vec3 vC; varying float vY; void main(){ vC=color; vY=uv.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform float uTime; varying vec3 vC; varying float vY; void main(){ float p=.55+.45*sin(uTime*9.-vY*60.); float on=smoothstep(.0,.08,fract(uTime*.13))*(1.-smoothstep(.72,.8,fract(uTime*.13))); gl_FragColor=vec4(vC*(.25+.5*p)*on*(1.-vY),1.); }' });
  const beams = new THREE.Mesh(bg.build(), bm); beams.frustumCulled = false; beams.renderOrder = 6; root.add(beams); own.push(bm);
}

/** On the traffic island by the square: the brake disc he took from you. */
function buildMonument(land, chunks) {
  const [x, z] = land.data.spots.island1, y = land.height(x, z), RED = rgb('#c5281f'), ST = rgb('#c9c0ad'), IRON = rgb('#8d8f92'), a = 0.55, dx = Math.sin(a), dz = Math.cos(a), T = (d, dd) => [x + dx * d, y + 4.3 + dd, z + dz * d];
    chunks.add(x, z, L.plain, (g) => { g.tube([x, y - 0.3, z], [x, y + 0.5, z], 5.2, 5, 20, ST); g.tube([x, y + 0.5, z], [x, y + 0.52, z], 5, 0.02, 20, rgb('#7fae48')); g.box(x, y + 0.5, z, a, 2, 1.7, 1.4, ST, ''); g.tube(T(-0.16, 0), T(0.16, 0), 2.2, 2.2, 28, IRON); for (const e of [-1, 1]) { g.tube(T(e * 0.16, 0), T(e * 0.165, 0), e > 0 ? 2.2 : 2.2, 1.15, 28, IRON); g.tube(T(e * 0.165, 0), T(e * 0.5, 0), 1.15, 1, 20, rgb('#5a5d60')); g.tube(T(e * 0.5, 0), T(e * 0.505, 0), 1, 0.02, 20, rgb('#6c7074')); } const q = T(0, 1.5); g.box(q[0], q[1], q[2], a, 1.5, 0.95, 0.72, RED, ''); });
    chunks.add(x, z, L.hedge, (g) => { for (let i = 0; i < 26; i++) { const f = i / 26 * 6.283, c = rgb(['#e8c51c', '#d8452e', '#f3f0e6'][i % 3]); g.box(x + Math.cos(f) * 4.1, y + 0.45, z + Math.sin(f) * 4.1, f, 0.7, 0.4, 0.7, c); } }, 1.5);
}

/** The slatted white roof that floats over the ELI laser centre and its columns. Corners read from the aerial photo. */
function buildCanopy(land, chunks) {
  const A = [65, 317], B = [124.4, 326], D = [50, 427], y = land.height(A[0], A[1]) + 16.2, W = rgb('#f7f8f8'), len = Math.hypot(B[0] - A[0], B[1] - A[1]), deep = Math.hypot(D[0] - A[0], D[1] - A[1]), ux = (B[0] - A[0]) / len, uz = (B[1] - A[1]) / len, vx = (D[0] - A[0]) / deep, vz = (D[1] - A[1]) / deep, yaw = Math.atan2(vx, vz), P = (u, v) => [A[0] + ux * u + vx * v, A[1] + uz * u + vz * v];
  chunks.add(95, 360, L.plain, (g) => {
    for (let v = 0; v < 84; v += 1.7) { const wide = v < 16 ? len : 13, q = P(wide / 2, v); g.box(q[0], y, q[1], yaw, wide, 0.34, 0.75, W, ''); }          // open slats along the north and west sides
    for (const u of [0.3, 6.5, 13, len / 2, len - 0.3]) { const v = u > 13 ? 8 : 42, q = P(u, v); g.box(q[0], y - 0.4, q[1], yaw, 0.35, 0.5, v * 2, W, ''); }
    for (let u = 0.6; u < len; u += 9.6) { const q = P(u, 0.6), f = land.height(...q); g.tube([q[0], f - 0.5, q[1]], [q[0], y, q[1]], 0.2, 0.2, 7, W); } for (let v = 11; v < 84; v += 10) { const q = P(0.6, v), f = land.height(...q); g.tube([q[0], f - 0.5, q[1]], [q[0], y, q[1]], 0.2, 0.2, 7, W); }
  });
}

/** The two slim towers of the chateau: the chapel of St Mary Magdalene and the one on the roof. */
function buildChapel(land, chunks) {
  const [x, z] = land.data.spots.chapel, y = land.height(x, z), W = rgb('#f6f3ec'), C = rgb('#3d4744'), GOLD = rgb('#e8b93a'), lord = land.data.buildings.find((b) => b[0] === CHATEAU), [rx, rz, rl, rw, ra] = lord[3][0], tx = rx / 10 - Math.cos(ra / 1000) * rl / 34, tz = rz / 10 - Math.sin(ra / 1000) * rl / 34, ty = land.height(tx, tz) + lord[1] / 10;
  chunks.add(tx, tz, L.plain, (g) => { g.tube([tx, ty + 2, tz], [tx, ty + 8.4, tz], 1.25, 1.2, 8, C); for (const [r0, h0, r1, h1] of [[1.7, 8.4, 1.6, 8.9], [1.6, 8.9, 1.1, 10.2], [1.1, 10.2, 0.35, 11.2], [0.35, 11.2, 0.06, 13.6]]) g.tube([tx, ty + h0, tz], [tx, ty + h1, tz], r0, r1, 8, C); });
  chunks.add(x, z, L.plain, (g) => { g.box(x, y - 1, z, 0.1, 4.6, 17, 4.6, W); g.box(x, y + 16, z, 0.1, 5.2, 0.5, 5.2, W); });
  chunks.add(x, z, L.bits, (g) => { for (const a of [0, 1, 2, 3]) { const q = 0.1 + a * Math.PI / 2, nx = Math.sin(q), nz = Math.cos(q), ex = nz * 1.1, ez = -nx * 1.1, cx = x + nx * 2.36, cz = z + nz * 2.36; g.quad([cx - ex, y + 12.6, cz - ez], [cx + ex, y + 12.6, cz + ez], [cx + ex, y + 14.8, cz + ez], [cx - ex, y + 14.8, cz - ez], W, BITS.clock); } });
  chunks.add(x, z, L.plain, (g) => { const prof = [[2.8, 16.4], [2.5, 17.4], [1.8, 18.1], [2.1, 19.2], [2, 20.4], [1.2, 21.6], [0.42, 22.6], [0.34, 24]]; for (let i = 0; i < prof.length - 1; i++) g.tube([x, y + prof[i][1], z], [x, y + prof[i + 1][1], z], prof[i][0], prof[i + 1][0], 10, C); g.tube([x, y + 24, z], [x, y + 26.4, z], 0.1, 0.08, 5, GOLD); g.box(x, y + 25.2, z, 0.1, 1.1, 0.14, 0.14, GOLD, ''); });
}
