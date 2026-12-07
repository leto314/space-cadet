// Big crystal spires (Quartzia): clusters of six-sided prisms with pointed
// tips, standing on the crystal hills (the mountains), leaning outwards.
// They are not heights of the ground (they lean, they have sharp facets):
// each spire is drawn on its own (render/islandMesh.js). Like the mountain
// slopes, they stay low near the tiles, so they never hide a buildable tile
// from the camera.
//
// Cell units, island centred on the origin, flat top at y = 0.

import { pointInPolygon, distToPolygonEdge } from './geometry.js';
import { MOUNTAIN_FOOT } from './islandMountains.js';

const TAU = Math.PI * 2;
const round = (v) => Math.round(v * 1000) / 1000;

// How tall a spire may be at a distance d from the nearest tile: the tip
// stays under this slope (like the foot of the mountains, a bit steeper).
export const SPIRE_SLOPE = 2.4;
export const spireCap = (d) => Math.max(0, (d - MOUNTAIN_FOOT.start) * SPIRE_SLOPE);

// Returns [{ x, y, z, height, radius, lean, dir, tone }]:
//   x, z    centre of the base; y: the ground under it (lowest point)
//   height  from the base to the tip (along the spire); radius of the prism
//   lean    tilt from the vertical (radians), towards `dir` (angle on the ground)
//   tone    0..1, which of the crystal colours (rose, lilac, pearl...)
export function makeCrystalSpires(rng, peaks, { height, outline, distToTiles }) {
  const spires = [];
  const fits = (x, z, r) => pointInPolygon(x, z, outline) && distToPolygonEdge(x, z, outline) > r + 0.15;
  for (const peak of peaks) {
    const count = 4 + rng.int(4);
    // A few tries per spire (some land over the edge or on another one).
    for (let k = 0, placed = 0; k < count * 3 && placed < count; k++) {
      const main = placed === 0;
      const a = rng.range(0, TAU);
      const d = main ? rng.range(0, 0.2) : rng.range(0.25, 0.75) * peak.radius * 0.6;
      const x = peak.x + d * Math.cos(a);
      const z = peak.z + d * Math.sin(a);
      const radius = main ? rng.range(0.3, 0.42) : rng.range(0.15, 0.28);
      let tall = main ? rng.range(1.7, 2.5) : rng.range(0.7, 1.5);
      // Leaning away from the cluster and away from the island centre.
      const out = Math.atan2(z, x);
      const dir = main ? out + rng.range(-0.5, 0.5) : Math.atan2(z - peak.z, x - peak.x) * 0.6 + out * 0.4 + rng.range(-0.3, 0.3);
      const lean = main ? rng.range(0.05, 0.2) : rng.range(0.2, 0.5);
      const tone = rng.next();
      if (!fits(x, z, radius)) continue;
      if (spires.some((s) => Math.hypot(x - s.x, z - s.z) < (s.radius + radius) * 0.9)) continue;
      // Ground under the base (lowest point), and the tip kept under the slope
      // from the tiles (at the tip's own place, it leans).
      const under = [[0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius]].map(([dx, dz]) => height(x + dx, z + dz));
      const ground = Math.min(...under);
      // Not on a steep slope (half of it would be buried).
      if (Math.max(...under) - ground > 0.35) continue;
      const tipX = x + Math.sin(lean) * tall * Math.cos(dir);
      const tipZ = z + Math.sin(lean) * tall * Math.sin(dir);
      const cap = Math.min(spireCap(distToTiles(x, z)), spireCap(distToTiles(tipX, tipZ))) - ground;
      tall = Math.min(tall, cap / Math.cos(lean));
      if (tall < 0.5) continue;
      spires.push({ x: round(x), y: round(ground), z: round(z), height: round(tall), radius: round(radius), lean: round(lean), dir: round(dir), tone: round(tone) });
      placed++;
    }
  }
  return spires;
}
