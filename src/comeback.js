// Catch-up for players, measured in metres behind the leading player (kart.behind, set by rankKarts). PURE: no three, no DOM.
// The computer's karts have their own rubber band in ai.js: they get none of this, and only count as the front
// once they are `cpu` metres away, so that racing them alone stays as hard as the chosen difficulty.
export const COMEBACK = {
  from: 20, full: 150,           // metres behind where help starts and where it is complete
  cpu: 120,
  speed: 0.18, accel: 0.6,       // extra top speed and acceleration at full help ("tailwind")
  respawn: 0.8,                  // a wreck is over this much faster
  ease: 1.2,                     // how quickly help follows the distance, per second
};
/** 0..1: how much help a kart this many metres behind gets. */
export function helpAt(behind) { return Math.min(1, Math.max(0, ((behind || 0) - COMEBACK.from) / (COMEBACK.full - COMEBACK.from))); }

// The "No Brakes" item: a few seconds on rails that nothing can stop.
export const RUNAWAY = {
  speed: 56, accel: 60, time: 3, timeHelp: 3.5,   // seconds, plus this much at full help
  stopAt: 18, atLeast: 1.5,      // hands the wheel back this close to the front, but never before atLeast seconds
  exit: 42, ghost: 1, shove: 6, dmg: 50,
};
export const runawayTime = (behind) => RUNAWAY.time + RUNAWAY.timeHelp * helpAt(behind);
