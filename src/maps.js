// The maps you can race on. Dependency-free: shared by physics, AI, items, scenery and menus.
//
// points   closed centre line, drawn as a spline: [x, z, y, half width, zone that starts here]. x and z are multiplied by `scale`
// edges    per zone, left and right of the road: [type, metres beyond the road's edge]. Types: see edge() in src/track.js
// ramps    [zone, how far through it 0..1, length, height]     pads   [zone, 0..1, lateral]     boxes   [zone, 0..1]
// colors   minimap          sound   which ambience and music mix a zone uses (src/audio.js), when it is not one of those itself
// demo     [zone, 0..1]: where the race behind the menus starts
// To add a map: add it here, and give it scenery in src/world.js.
import BREZANY from './maps/brezany-data.js';

const neon = {
  id: 'neon', name: 'Neon Cliff', blurb: 'City lights, a jungle, and a road with one side missing.', scale: 0.85,
  points: [ // neon city -> tunnel -> jungle -> cliff road -> tunnel -> city
    [0, 60, 0, 9, 'city'], [0, -30, 0, 9], [0, -120, 0, 9], [8, -205, 0, 9], [62, -252, 0, 9],
    [140, -250, 0, 8.5], [198, -212, 0, 8.5], [258, -192, 0, 8.5], [322, -222, 1, 8.5],
    [392, -256, 4, 8, 'tunnel1'], [470, -270, 9, 8], [545, -262, 14, 8.5, 'jungle'],
    [610, -218, 17, 9], [668, -190, 19, 9], [728, -222, 21, 9], [796, -206, 23, 9.5], [822, -140, 24, 9.5],
    [774, -84, 23, 9.5], [712, -40, 24, 9], [700, 30, 26, 9, 'cliff'], [724, 100, 27, 9.5], [702, 176, 27, 9.5],
    [630, 222, 26, 9.5], [550, 214, 25, 9], [478, 228, 24, 9.5], [410, 262, 20, 9, 'tunnel2'], [330, 262, 12, 8],
    [250, 236, 4, 8.5, 'city'], [170, 214, 0, 8.5], [84, 212, 0, 9], [18, 164, 0, 9],
  ],
  edges: { city: [['wall', 1.2], ['wall', 1.2]], tunnel1: [['wall', 0.6], ['wall', 0.6]], jungle: [['soft', 7], ['soft', 7]], cliff: [['cliff', 1.6], ['soft', 3]], tunnel2: [['wall', 0.6], ['wall', 0.6]] },
  ramps: [['jungle', 0.10, 11, 1.9], ['cliff', 0.52, 12, 2.2], ['city', 0.80, 11, 1.7]],
  pads: [['city', 0.52, 0], ['city', 0.95, -4], ['tunnel1', 0.35, 3], ['jungle', 0.46, -4], ['cliff', 0.30, 3], ['cliff', 0.72, 4], ['tunnel2', 0.4, -3]],
  boxes: [['city', 0.66], ['city', 0.14], ['jungle', 0.24], ['jungle', 0.72], ['cliff', 0.12], ['cliff', 0.62], ['tunnel2', 0.7]],
  colors: { city: '#ff4fa8', tunnel1: '#8a86b8', jungle: '#5fd23c', cliff: '#ffd21f', tunnel2: '#8a86b8' },
  sound: {}, demo: ['city', 0.17],
};

/** The real streets of Dolní Břežany near Prague, at their real size. The data comes from tools/brezany-map.mjs. */
function town(d) {
  const WIDTH = { town: 8.5, pond: 8.5, rim: 9.5, field: 9, village: 8.2 }, n = d.lap.length;
  let zone = d.zones[0]; const half = d.lap.map((p) => { if (p[3] >= 0) zone = d.zones[p[3]]; return WIDTH[zone]; });
  const wide = (i) => { let s = 0; for (let k = -2; k <= 2; k++) s += half[(i + k + n) % n]; return s / 5; };
  let last = null;
  return d.lap.map(([x, z, y, mark], i) => { const p = [x, z, y, wide(i)], k = d.zones[mark]; if (k && k !== last) p.push(last = k); return p; });
}
const brezany = {
  id: 'brezany', name: 'Dolní Břežany', blurb: 'A real village near Prague: the square, two laser labs, a barley field and a valley.', scale: 1,
  credits: [['Map data © OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'], ['Aerial photo © ČÚZK, CC BY 4.0, edited', 'https://geoportal.cuzk.gov.cz/']],
  points: town(BREZANY),                                             // square -> chateau and labs -> mill pond -> valley rim -> field -> back streets -> square
  edges: { town: [['wall', 1.2], ['wall', 1.2]], pond: [['wall', 1], ['wall', 1]], rim: [['cliff', 1.6], ['soft', 3]], field: [['soft', 6], ['soft', 6]], village: [['wall', 1.2], ['wall', 1.2]] },
  ramps: [['town', 0.10, 11, 1.7], ['field', 0.55, 12, 2.1], ['village', 0.24, 11, 1.7]],
  pads: [['town', 0.02, 0], ['town', 0.52, 3], ['town', 0.86, -3], ['pond', 0.2, 3], ['rim', 0.5, 4], ['field', 0.42, -4], ['field', 0.86, 3], ['village', 0.14, -3], ['village', 0.66, 3]],
  boxes: [['town', 0.2], ['town', 0.44], ['town', 0.78], ['rim', 0.1], ['rim', 0.75], ['field', 0.3], ['field', 0.76], ['village', 0.4], ['village', 0.76]],
  colors: { town: '#ff8a4f', pond: '#4fb8ff', rim: '#ffd21f', field: '#e6e03a', village: '#5fd23c' },
  sound: { town: 'city', pond: 'jungle', rim: 'cliff', field: 'jungle', village: 'jungle' }, demo: ['town', 0.3],
};

export const MAPS = [neon, brezany];
/** Unknown ids (old saves, a newer host) fall back to the first map. */
export const mapById = (id) => MAPS.find((m) => m.id === id) || MAPS[0];
