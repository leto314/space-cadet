// Smooth noise, seeded. Values in [0, 1].

import { createRng, deriveSeed } from './rng.js';

const smooth = (t) => t * t * (3 - 2 * t);

// Periodic 1D noise around a circle: f(angle), with `knots` random values
// per turn, smoothly interpolated. Same angle + 2 pi gives the same value.
export function periodicNoise(rng, knots = 8) {
  const values = Array.from({ length: knots }, () => rng.next());
  return (angle) => {
    const t = ((angle / (Math.PI * 2)) % 1 + 1) % 1 * knots;
    const i = Math.floor(t);
    const f = smooth(t - i);
    return values[i % knots] * (1 - f) + values[(i + 1) % knots] * f;
  };
}

// 2D value noise on an integer lattice, for colour patches: noise2D(x, z).
export function valueNoise2D(seed) {
  const at = (ix, iz) => createRng(deriveSeed(seed, `${ix},${iz}`)).next();
  return (x, z) => {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const fx = smooth(x - ix);
    const fz = smooth(z - iz);
    const a = at(ix, iz) * (1 - fx) + at(ix + 1, iz) * fx;
    const b = at(ix, iz + 1) * (1 - fx) + at(ix + 1, iz + 1) * fx;
    return a * (1 - fz) + b * fz;
  };
}
