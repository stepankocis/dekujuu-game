<img src="assets/logo.svg" width="420" alt="Dekujuu Drift">

He took your brakes. Take him off the cliff.

A 3D kart racer that runs in the browser, solo or online with up to six drivers. You are the purple-haired
driver from the film. Race from the neon city through the tunnel, the jungle and along the cliff road, and get your
own back on the Jeep: ram him, hit him with items, or shove him over the edge.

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
`window.game`, and `?local=1` to play between two tabs of one browser without a network.

Libraries, included in `vendor/`: [three.js](https://threejs.org) and [PeerJS](https://peerjs.com) (both MIT).
