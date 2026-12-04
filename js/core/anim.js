// anim.js: easing, timing helpers and seeded RNG (ARCHITECTURE 6.1). Pure functions, no DOM.

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, k) => a + (b - a) * k;
export const invLerp = (a, b, x) => (a === b ? 0 : (x - a) / (b - a));

// Hermite smoothstep between edges e0 and e1.
export function smoothstep(e0, e1, x) {
  const k = clamp(invLerp(e0, e1, x), 0, 1);
  return k * k * (3 - 2 * k);
}

// Cubic ease in/out, k in [0, 1].
export function easeInOut(k) {
  k = clamp(k, 0, 1);
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
}

// Progress of t between t0 and t1, clamped to [0, 1].
export function seg(t, t0, t1) {
  return clamp((t - t0) / (t1 - t0), 0, 1);
}

// Sine pulse 0 -> 1 -> 0 with the given period (seconds).
export function pulse(t, period) {
  return 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / period);
}

// Deterministic RNG (mulberry32): returns () => float in [0, 1).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Standard normal sample via Box-Muller, using the given rng.
export function gauss(rng) {
  let u = 0;
  while (u === 0) u = rng();
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// marks = [[0,'drive'],[4,'hit'],...] sorted by time.
// Returns { name, index, local } for the last mark whose time <= t
// (index -1 and name null before the first mark; local = seconds since that mark).
export function phaseOf(t, marks) {
  let index = -1;
  for (let i = 0; i < marks.length; i++) {
    if (t >= marks[i][0]) index = i;
    else break;
  }
  if (index < 0) return { name: null, index: -1, local: t - (marks.length ? marks[0][0] : 0) };
  return { name: marks[index][1], index, local: t - marks[index][0] };
}
