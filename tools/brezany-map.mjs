// Dolní Břežany: what tools/town-map.mjs builds src/maps/brezany-data.js from. Usage is described there.
import { buildTown } from './town-map.mjs';

await buildTown({
  id: 'brezany', box: [49.950, 14.435, 49.976, 14.482], origin: [49.9655, 14.4532],   // the origin is in the middle of the lap
  // Streets are followed along the OSM centre lines between two points; `free` stretches are drawn by hand (round a traffic island, over the field),
  // `turn` joins the streets before and after it with an arc of that radius.
  zones: ['town', 'pond', 'rim', 'field', 'village'],
  lap: [
  { street: 'Pražská', from: [49.96455, 14.45924], to: [49.96384, 14.45877], zone: 'town' },        // start: the square, náměstí Na Sádkách
  { free: [[49.96345, 14.45795], [49.96329, 14.45768]] },                                            // past the traffic island, on its right
  { street: '5. května', from: [49.96325, 14.45729], to: [49.96288, 14.45437] },
  { free: [[49.96297, 14.45372], [49.96322, 14.45309], [49.96340, 14.45274]] },
  { street: 'Mezi Křižovatkami', from: [49.96355, 14.45248], to: [49.96430, 14.45152] },
  { free: [[49.96449, 14.45142]] },
  { street: 'K Točné', from: [49.96478, 14.45139], to: [49.96545, 14.45065], zone: 'pond' },
  { street: 'K Točné', from: [49.96538, 14.45058], to: [49.96510, 14.45042] },
  { street: 'K Točné', from: [49.96494, 14.45005], to: [49.96567, 14.44716], zone: 'rim' },
  { street: 'K Točné', from: [49.96568, 14.44710], to: [49.96571, 14.44696], zone: 'field' },
  { free: [[49.96600, 14.44662], [49.96650, 14.44678], [49.96700, 14.44760], [49.96755, 14.44880], [49.96793, 14.45010]] },
  { street: 'V Úvozu', from: [49.96803, 14.45093], to: [49.96724, 14.45505], zone: 'village' },
  { turn: 29 },
  { street: 'Od Cholupic', from: [49.96737, 14.45535], to: [49.96765, 14.45545] },
  { street: 'Nová', from: [49.96781, 14.45580], to: [49.96797, 14.45655] },
  { street: 'Družstevní', from: [49.96772, 14.45735], to: [49.96683, 14.46010] },
  { turn: 30 },
  { street: 'Pražská', from: [49.96640, 14.46030], to: [49.96470, 14.45932], zone: 'town' },
  ],
  minRadius: 27, spacing: 12,                                          // tightest bend and distance between control points, metres
  // Edge of the wooded valley below K Točné: everything between this line and the road drops down to the Břežanský potok.
  valley: [[49.96560, 14.44480], [49.96500, 14.44450], [49.96460, 14.44380], [49.96440, 14.44200], [49.96440, 14.43950], [49.96450, 14.43500], [49.96220, 14.43500], [49.96225, 14.43950],
  [49.96235, 14.44470], [49.96250, 14.44650], [49.96285, 14.44780], [49.96320, 14.44850], [49.96380, 14.44855], [49.96402, 14.44920], [49.96412, 14.45040], [49.96440, 14.45105], [49.96475, 14.45100], [49.96512, 14.45072]],
  // Where the lap turns off into the field, the cliff goes on beside the real road for a while: cars leave the edge at 100 km/h and need room to land.
  cliff: [[49.96568, 14.44689], [49.96572, 14.44648], [49.96576, 14.44600], [49.96583, 14.44525]],
  lift: 1.7, sea: 334,                                                 // heights are exaggerated a little: y = (metres above sea level - sea) * lift
  dem: { x0: -1140, z0: -960, cell: 60, nx: 39, nz: 31 }, near: { x0: -620, z0: -430, x1: 660, z1: 430 }, px: 3.2,   // near = the detailed part, px = its photo's pixels per metre
  landmarks: { 512819793: 'eli', 327731620: 'eli', 451080290: 'eli', 277978287: 'hilase', 5509373: 'chateau', 1030707136: 'parking' },
  isSchool: (e, within) => e.tags.name === 'Tělocvična' || within(463006000),
  spots: { chapel: [49.96289, 14.45722], fountain: [49.96275, 14.45600], island1: [49.963375, 14.458159], island2: [49.96300, 14.45302] },
});
