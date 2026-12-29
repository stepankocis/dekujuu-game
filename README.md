<img src="assets/logo.svg" width="420" alt="Dekujuu Drift">

He took your brakes. Take him off the cliff.

A 3D kart racer that runs in the browser, solo or online with up to six drivers. You are the purple-haired
driver from the film. Get your own back on the Jeep: ram him, hit him with items, or shove him over the edge.

Three maps, picked before the race:

- **Neon Cliff**: from the neon city through the tunnel, the jungle and along the cliff road.
- **Dolní Břežany**: a real village near Prague at its real size, built from map data and an aerial photo. The square,
  the chateau, the ELI and HiLASE laser labs, the mill pond, the edge of the Břežany valley, a barley field and the back
  streets. The road is wider than in real life, the valley deeper, and it has lost its railing.
- **Chodov**: Prague 11 at its real size, from the bus stop Na Jelenách past EDUCAnet and the panel blocks, through the
  forest, once round the big roundabout, under Westfield Chodov and back along two ponds, which are the cliff here. The
  garage of the shopping centre is a shortcut. A lap is long, about 1:50: two make a good race.

## Play

Static files, no build step. Locally: `npm start`, then open http://localhost:8080.

**GitHub Pages:** Settings > Pages > Source: *Deploy from a branch*, `main`, `/ (root)`.

| | Keyboard | Gamepad | Touch |
|---|---|---|---|
| Steer / go / brake | Arrows or WASD | Left stick, RT, LT | Left thumb, automatic gas |
| Drift (hold in a bend, let go for a boost) | Space or Shift | RB or B | Drift button |
| Item (hold brake to throw it backwards) | E, X, Ctrl or Enter | X or LB | Item button |
| Look back, pause | C, Esc | Y, Start | Pause button |

Scoring: finishing place (12, 9, 7, 5...), +5 for each Jeep wreck, +2 for any other wreck.

Catching up: the further you are behind the leading player, the stronger your tailwind (up to 18 % more top speed), the
shorter your wrecks, and the better the item boxes. Only drivers who are far behind find **No Brakes** (an unstoppable
autopilot charge) and the **Wheel Clamp** (hunts the leader; a Chrome Shell stops it). All numbers are in
`src/comeback.js`.

## Online

Create a room and send the link. Browsers connect directly to the host over WebRTC; the free public PeerJS server is
only used to introduce them. If the host leaves, the room closes.

Some routers, offices and mobile carriers block direct connections. The game then goes through a relay (TURN) set in
`RELAY` in `src/config.js`: a free Metered account with a monthly traffic limit. Its login is public, because a static
page cannot hide it; if others use up the allowance, create a new credential in the Metered dashboard and replace it
there. To add your own server, set `window.DEKUJUU_ICE` (one `RTCIceServer` or an array) before the game loads.

## Development

`npm test` runs the logic tests (Node 22+). `docs/ARCHITECTURE.md` describes the modules. Add `?debug` to the URL for
`window.game`, `?map=brezany` or `?map=chodov` to start on a map, and `?local=1` to play between two tabs of one browser without a network.

`node tools/brezany-map.mjs` and `node tools/chodov-map.mjs` rebuild the real places (`src/maps/*-data.js`, `assets/<map>*.webp`)
from the sources below; they need a network connection and ImageMagick. The lap itself is a list of street names in those files.
The game never contacts those servers.

## Credits

Libraries, included in `vendor/`: [three.js](https://threejs.org) and [PeerJS](https://peerjs.com) (both MIT).

Dolní Břežany and Chodov:

- Streets, buildings and land use: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), Open Database
  License. `src/maps/brezany-data.js` and `src/maps/chodov-data.js` are databases derived from it and are under the same licence.
- Aerial photo: Ortofoto ČR, © [ČÚZK](https://geoportal.cuzk.gov.cz/), downloaded in December 2026, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  Changes: cropped, haze removed, buildings painted out, recoloured in the game. Roof colours and tree positions are read from it.
- Heights: EU-DEM v1.1, produced using Copernicus data and information funded by the European Union.
- Westfield Chodov logo: [picture by TobiasSkopek](https://commons.wikimedia.org/wiki/File:Logo_Westfield_Chodov.jpg), CC BY-SA 4.0, background
  removed; `assets/westfield-chodov.webp` is under the same licence. Westfield is a trademark of its owner.
- `assets/educanet.webp` and the portrait in `assets/teacher-face.webp` come from [praha.educanet.cz](https://praha.educanet.cz/) and belong to the school.
  The game is not connected with either of them.
