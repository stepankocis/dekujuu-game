// Shared constants. Dependency-free (runs in node and the browser).
export const VERSION = 5;               // bump when the network protocol changes
export const TICK = 1 / 60;             // fixed physics step
export const MAX_KARTS = 8;
export const MAX_HUMANS = 6;            // grid = humans + rival jeep + police up to MAX_KARTS
export const DEFAULT_LAPS = 3;
export const GRAVITY = 32;
export const KART_RADIUS = 1.45;        // collision circle; karts are ~3.6 m long, ~1.9 m wide
export const VALLEY_Y = -20;            // floor under the cliff. Falling karts explode here
export const WATER_Y = -21;
export const RESPAWN_TIME = 2.6;        // seconds from wreck to back on the road
export const JEEP_ARMOR = 100;
export const POINTS = [12, 9, 7, 5, 4, 3, 2, 1]; // by finishing position
export const POINTS_JEEP_WRECK = 5;
export const POINTS_WRECK = 2;

// Paint jobs: every human drives the purple-haired hero, in a differently painted roadster.
export const PAINTS = [
  { id: 'tiedye',  name: 'Tie-Dye',   hair: '#7a2fd0', colors: ['#18b7c4', '#e81e8c', '#ff7a1a', '#3a49d8', '#ffd21f'] },
  { id: 'lava',    name: 'Lava Lamp', hair: '#ff5a1f', colors: ['#d11a2a', '#ff7a1a', '#ffc21f', '#7a1020', '#ff3f6e'] },
  { id: 'toxic',   name: 'Toxic',     hair: '#59d92b', colors: ['#4ddc2f', '#0f8f5b', '#d8ff3a', '#134e4a', '#19e0b0'] },
  { id: 'bubble',  name: 'Bubblegum', hair: '#ff5fb8', colors: ['#ff8fd0', '#ff4fa3', '#ffffff', '#b98cff', '#ffd1ec'] },
  { id: 'deep',    name: 'Deep Sea',  hair: '#1fa8ff', colors: ['#0b4fd1', '#17b7ff', '#0a2a6b', '#7ff0ff', '#6a5cff'] },
  { id: 'gold',    name: 'Gold Rush', hair: '#ffd21f', colors: ['#ffc21f', '#b8780a', '#fff1a8', '#3b2a10', '#ff9d1a'] },
];

// Item ids are the network ids too.
export const ITEMS = {
  nitro:   { name: 'Nitro',         blurb: 'Instant boost' },
  wrench:  { name: 'Monkey Wrench', blurb: 'Fires straight ahead, bounces off walls' },
  drone:   { name: 'Pursuit Drone', blurb: 'Hunts the kart in front of you' },
  oil:     { name: 'Oil Slick',     blurb: 'Drop it behind you' },
  paint:   { name: 'Paint Bomb',    blurb: 'Lobbed splash that blinds drivers' },
  shield:  { name: 'Chrome Shell',  blurb: 'Blocks one hit' },
  horn:    { name: 'Mega Horn',     blurb: 'Shoves everyone near you. Try it by the cliff' },
  runaway: { name: 'No Brakes',     blurb: 'Far behind? Flatten everyone on the way back' },
  clamp:   { name: 'Wheel Clamp',   blurb: 'Hunts whoever is leading. A Chrome Shell stops it' },
  smoke:   { name: 'Smoke Bomb',    blurb: 'A thick cloud on the road. Whoever drives in sees nothing' },
};

// Relay (TURN) for players whose routers block direct connections. Visible to everyone by design: the page has no
// server to hide it on. If the free allowance gets used up by strangers, make a new credential in the Metered dashboard.
export const RELAY = {
  urls: ['turn:standard.relay.metered.ca:80', 'turn:standard.relay.metered.ca:80?transport=tcp', 'turns:standard.relay.metered.ca:443?transport=tcp'],
  username: "6a2a2cd89fb8b62c13e3b4fd",
  credential: "I2KUB2fDGLMLznhy",
};
