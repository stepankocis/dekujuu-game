// Chodov (Prague 11): what tools/town-map.mjs builds src/maps/chodov-data.js from. Usage is described there.
import { buildTown } from './town-map.mjs';

// The big roundabout by the shopping centre: middle and radius in map metres. The lap comes in at its southern point, goes round once
// (the Czech way, anticlockwise) and leaves from the same point.
const RING = [-407, -707, 47], [X, Z, R] = RING, arc = (x, z, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; return [x + r * Math.sin(a), z + r * Math.cos(a)]; });

await buildTown({
  id: 'chodov', box: [50.0125, 14.4770, 50.0400, 14.5110], origin: [50.0263, 14.4940],
  zones: ['home', 'campus', 'forest', 'mall', 'passage', 'metro', 'ponds'],
  lap: [
    { street: 'Roztylská', from: [50.02215, 14.49999], to: [50.02063, 14.50036], zone: 'home' },                        // start: the bus stop Na Jelenách
    { turn: 30 },
    { street: 'U Kunratického lesa', from: [50.02045, 14.49958], to: [50.03115, 14.48768], zone: 'campus', marks: [['forest', [50.0253, 14.48804]], ['mall', [50.02853, 14.48787]]] },   // past house 1384/17
    { xz: [...arc(X, Z + R + 48, 48, 270, 180, 18), ...arc(X, Z, R, 4, 360, 80), [-396, -660], [-380, -659.5], [-362, -657], [-344, -651]] },
    { street: 'Roztylská', // two carriageways: the lap runs down the middle, under the shopping centre and round the ponds
      ways: [351705506, 347094553, 347094550, 361178809, 347094552, 354272792, 354485418, 48164339, 1189687579, 1189687577, 1189688535, 1189688716, 1377267876, 1377267875, 1189688536],
      beside: [9041231, 1189688873, 1189689068, 1189688872, 1189687578, 1189687580, 1189687576, 354485417, 1377267865, 1377267867, 48164336, 592472462, 361180997, 347094549, 354485416, 347094551, 347094554, 172927265],
      marks: [['passage', [50.03183, 14.48980]], ['metro', [50.03130, 14.49092]], ['ponds', [50.02824, 14.49236]], ['home', [50.02640, 14.49500]]] },
    { street: 'Roztylská', from: [50.02465, 14.49914], to: [50.02225, 14.49997] },
  ],
  ring: RING,
  // The shortcut: off the lap behind the roundabout, through the garage of the shopping centre and back before the office park.
  cut: [[-384, -659.8], [-362, -656], [-349, -643], [-341, -627], [-328, -604], [-303, -562], [-266, -513], [-240, -462], [-206, -408], [-176, -372], [-151, -343], [-139, -312], [-134, -285]],
  minRadius: 27, spacing: 12,
  // The two ponds in front of the office park, made one and let down to the bottom of a deep basin. First the far bank, from the end of the drop back to its start.
  valley: [[50.02656, 14.49545], [50.02705, 14.49474], [50.02701, 14.49449], [50.02724, 14.49413], [50.02740, 14.49392], [50.02758, 14.49364], [50.02790, 14.49316], [50.02822, 14.49261]],
  cliff: [[50.02639, 14.49550], [50.02648, 14.49548]],
  lift: 1.5, sea: 308.7,
  dem: { x0: -1200, z0: -1500, cell: 60, nx: 41, nz: 49 }, near: { x0: -620, z0: -900, x1: 620, z1: 800 }, px: 2.4,
  landmarks: { 17452554: 'mall', 13792308: 'mall', 9075194: 'mall', 29375434: 'hall' },
  drop: [485346026, 485346027, 485346030, 502611254, 1254955155],          // canopies and a tent beside the shopping centre: built by hand in src/world/chodov-places.js
  panel: 5, reach: 300, treeReach: 230,
  skip: ['home', 'grass', 'meadow', 'yard', 'grave', 'play', 'footway', 'path', 'cycleway'],                             // the aerial photo shows those well enough
  spots: { metro: [50.03085, 14.49170], stop: [50.02225, 14.50014] },
});
