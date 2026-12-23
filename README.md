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

## Online

Create a room and send the link. Browsers connect directly to the host over WebRTC; the free public PeerJS server is
only used to introduce them. If the host leaves, the room closes. Very strict networks (some offices, schools and mobile
carriers) block direct connections; for those, set a TURN server before the game loads:
`window.DEKUJUU_ICE = [{ urls: 'turn:...', username: '...', credential: '...' }]`.

## Development

`npm test` runs the logic tests (Node 22+). `docs/ARCHITECTURE.md` describes the modules. Add `?debug` to the URL for
`window.game`, and `?local=1` to play between two tabs of one browser without a network.

Libraries, included in `vendor/`: [three.js](https://threejs.org) and [PeerJS](https://peerjs.com) (both MIT).
