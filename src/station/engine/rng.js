// Small seeded random generator (mulberry32).
// Same seed, same sequence: needed to reproduce a base exactly.

export function createRng(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    // Integer in [0, max).
    int: (max) => Math.floor(next() * max),
    pick: (list) => list[Math.floor(next() * list.length)],
    // Float in [min, max).
    range: (min, max) => min + next() * (max - min),
  };
}

// A new seed derived from `seed` and a label, so that independent parts of the
// generation (island shape, building placement...) use independent sequences.
export function deriveSeed(seed, label) {
  let h = (seed >>> 0) ^ 0x811c9dc5;
  for (const ch of String(label)) {
    h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  }
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

// The seed of a new base: the typed one, or a random one when "Use this seed"
// is off. `random` returns a float in [0, 1) (Math.random in the app).
export function chooseSeed(useTypedSeed, typedSeed, random) {
  if (useTypedSeed) return Number(typedSeed) || 0;
  return Math.floor(random() * 1_000_000);
}
