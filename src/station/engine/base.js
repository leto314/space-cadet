// The base: an island plus the buildings placed on it.
// The state is plain JSON, so it can be saved or sent anywhere.

import { generateIsland } from './island.js';
import { createRng } from './rng.js';

// `island` holds the generation settings (see ISLAND_DEFAULTS in island.js).
export function createBase({ seed, island = {} }) {
  return {
    seed,
    // Number of random draws made so far, so the generator can be rebuilt.
    rngCalls: 0,
    island: generateIsland(seed, island),
    buildings: [],
  };
}

// The next random number of the base's own sequence (seeded: the same seed
// and the same actions always give the same base).
export function nextRandom(base) {
  const rng = createRng(base.seed);
  for (let i = 0; i < base.rngCalls; i++) rng.next();
  base.rngCalls += 1;
  return rng.next();
}
