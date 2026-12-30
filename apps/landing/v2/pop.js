// The pop: where the two slices of toast and the crumbs are, t seconds after the lever jumps.
// Pure functions of time, so the page can play them and the film of the demo shop can step them frame by frame.
// All lengths are shares of the toaster's width.

// The front edge of the front slot; everything below it is hidden inside the toaster.
export const SLOT_Y = 0.0805;
export const SLICES = [
  { x: 0.205, w: 0.262, rise: 0.4, turn: -8, delay: 0 },
  { x: 0.487, w: 0.262, rise: 0.285, turn: 6, delay: 0.06 },
];

// A damped spring from 0 to 1: shoots past the mark once, comes back, settles.
export const spring = (t, speed = 9.5, damping = 0.46) => {
  if (t <= 0) return 0;
  const wd = speed * Math.sqrt(1 - damping * damping);
  return 1 - Math.exp(-damping * speed * t) * (Math.cos(wd * t) + (damping * speed / wd) * Math.sin(wd * t));
};

export function sliceAt(index, t) {
  const s = SLICES[index];
  const k = spring(t - s.delay);
  // After landing in the air the slices keep a slow float.
  const float = Math.min(1, Math.max(0, (t - 1.2) / 1.5)) * Math.sin(t * 1.15 + index * 2.1);
  return { y: -s.rise * k + 0.008 * float, turn: s.turn * spring(t - s.delay - 0.05, 7, 0.5) + 0.9 * float };
}

// A fixed handful of crumbs, the same on every load.
const seeded = (seed) => () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const next = seeded(20261230);
export const CRUMBS = Array.from({ length: 16 }, (_, i) => ({
  x: 0.24 + 0.48 * next(), vx: (next() - 0.5) * 0.75, vy: 0.85 + next() * 0.75,
  size: 0.005 + next() * 0.0095, spin: (next() - 0.5) * 900, delay: 0.02 + next() * 0.08, tone: i % 3,
}));
export function crumbAt(c, t) {
  const s = t - c.delay;
  if (s <= 0) return null;
  return { x: c.x + c.vx * s, y: SLOT_Y - c.vy * s + 1.35 * s * s, turn: c.spin * s, fade: 1 - Math.min(1, Math.max(0, (s - 0.85) / 0.35)) };
}
