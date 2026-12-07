// Lava (Pyros): rivers of lava from the volcano's crater down its slopes to
// its foot, and glowing cracks in the ground of the rim. A look only: rivers
// stop before the tiles, cracks stay off them.
//
// Cell units, island centred on the origin, flat top at y = 0.

import { pointInPolygon, distToPolygonEdge } from './geometry.js';
import { VOLCANO } from './islandMountains.js';

const TAU = Math.PI * 2;
const round = (v) => Math.round(v * 1000) / 1000;

// Returns [[[x, z], ...], ...]: 2 or 3 rivers, each a line of points from the
// crater rim of the highest peak (the volcano), going down the slope (always
// the steepest way, with a little wander), until the foot of the mountain
// (`stop` from the tiles) or the edge. Rivers shorter than `minLength` are dropped.
export function makeLavaRivers(rng, peaks, { height, outline, distToTiles, stop = 0.45, minLength = 1.0 }) {
  if (!peaks.length) return [];
  const volcano = peaks.reduce((a, b) => (b.height > a.height ? b : a));
  // Start towards the island centre (the front of the volcano, in view).
  const inward = Math.atan2(-volcano.z, -volcano.x);
  const count = 2 + rng.int(2);
  const rivers = [];
  const e = 0.03;
  for (let k = 0; k < count; k++) {
    const a = inward + ((k + 0.5) / count - 0.5) * 2.2 + rng.range(-0.25, 0.25);
    const r = volcano.radius * VOLCANO.crater * 1.05;
    let x = volcano.x + r * Math.cos(a);
    let z = volcano.z + r * Math.sin(a);
    const points = [[round(x), round(z)]];
    let length = 0;
    let wander = rng.range(-0.4, 0.4);
    for (let step = 0; step < 200; step++) {
      const gx = (height(x + e, z) - height(x - e, z)) / (2 * e);
      const gz = (height(x, z + e) - height(x, z - e)) / (2 * e);
      const g = Math.hypot(gx, gz);
      if (g < 1e-4) break;
      wander += rng.range(-0.15, 0.15);
      wander = Math.max(-0.5, Math.min(0.5, wander));
      const angle = Math.atan2(-gz, -gx) + wander;
      const nx = x + Math.cos(angle) * 0.1;
      const nz = z + Math.sin(angle) * 0.1;
      if (!pointInPolygon(nx, nz, outline) || distToPolygonEdge(nx, nz, outline) < 0.2) break;
      if (distToTiles(nx, nz) < stop) break;
      x = nx;
      z = nz;
      length += 0.1;
      if (step % 2 === 1) points.push([round(x), round(z)]);
      if (height(x, z) < 0.02) break;
    }
    if (length >= minLength && points.length >= 3) rivers.push(points);
  }
  return rivers;
}

// Returns [[[x, z], ...], ...]: a few short zigzag cracks on the flat rim,
// off the tiles (`distToTiles` > `clear`), inside the edge, away from what
// `avoid(x, z)` rejects.
export function makeLavaCracks(rng, outline, { height, distToTiles, avoid = () => false, count = [6, 9], clear = 0.15 }) {
  const cracks = [];
  const wanted = count[0] + rng.int(count[1] - count[0] + 1);
  let maxR = 0;
  for (const [x, z] of outline) maxR = Math.max(maxR, Math.hypot(x, z));
  const ok = (x, z) => pointInPolygon(x, z, outline) && distToPolygonEdge(x, z, outline) > 0.12
    && distToTiles(x, z) > clear && height(x, z) === 0 && !avoid(x, z);
  for (let tries = 0; tries < 300 && cracks.length < wanted; tries++) {
    const a = rng.range(0, TAU);
    const d = maxR * Math.sqrt(rng.range(0.4, 1));
    let x = d * Math.cos(a);
    let z = d * Math.sin(a);
    if (!ok(x, z)) continue;
    // Roughly along the edge (around the island), zigzagging.
    let heading = a + Math.PI / 2 + rng.range(-0.5, 0.5);
    const points = [[round(x), round(z)]];
    const segments = 3 + rng.int(3);
    for (let k = 0; k < segments; k++) {
      heading += rng.range(-0.8, 0.8);
      const len = rng.range(0.12, 0.25);
      const nx = x + Math.cos(heading) * len;
      const nz = z + Math.sin(heading) * len;
      if (!ok(nx, nz)) break;
      x = nx;
      z = nz;
      points.push([round(x), round(z)]);
    }
    if (points.length >= 3) cracks.push(points);
  }
  return cracks;
}
