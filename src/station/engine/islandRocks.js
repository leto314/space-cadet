// Island generation, last step: small rocks, on a few tiles and on the rim.
// Cell units, island centred on the origin, flat top at y = 0.

import { pointInPolygon, distToPolygonEdge } from './geometry.js';

const TAU = Math.PI * 2;
const round = (v) => Math.round(v * 1000) / 1000;

// --- Step 6: small rocks ------------------------------------------------------

export function smallRock(rng, x, z, size, cell = null, y = 0) {
  return { x: round(x), y: round(y), z: round(z), size: round(size), rotation: round(rng.range(0, TAU)), shape: rng.int(2 ** 31), cell };
}

// Small rocks on the flat rim, between the tiles and the edge, a bit more
// of them at the foot of the mountains. `height(x, z)` is the ground height.
// `count`: [min, max] how many (planets.js terrain.rimRocks; 10 to 16 by default).
export function makeRimRocks(rng, outline, { distToTiles, height, peaks, avoid = () => false, count = [10, 16] }) {
  const rocks = [];
  const wanted = count[0] + rng.int(count[1] - count[0] + 1);
  let maxR = 0;
  for (const [x, z] of outline) maxR = Math.max(maxR, Math.hypot(x, z));
  for (let tries = 0; tries < 600 && rocks.length < wanted; tries++) {
    const size = rng.range(0.08, 0.2);
    let x;
    let z;
    if (peaks.length && rng.next() < 0.35) {
      const p = rng.pick(peaks);
      const a = rng.range(0, TAU);
      const d = p.radius * rng.range(0.9, 1.3) + size;
      x = p.x + d * Math.cos(a);
      z = p.z + d * Math.sin(a);
    } else {
      // Mostly towards the edge, where the rim is.
      const a = rng.range(0, TAU);
      const d = maxR * Math.sqrt(rng.range(0.3, 1));
      x = d * Math.cos(a);
      z = d * Math.sin(a);
    }
    // Cheapest checks first.
    if (rocks.some((r) => Math.hypot(x - r.x, z - r.z) < r.size + size + 0.12)) continue;
    if (distToTiles(x, z) < size + 0.05) continue;
    if (!pointInPolygon(x, z, outline) || distToPolygonEdge(x, z, outline) < size + 0.1) continue;
    if (avoid(x, z, size)) continue;
    // Only on flat ground.
    if ([[0, 0], [size, 0], [-size, 0], [0, size], [0, -size]].some(([dx, dz]) => height(x + dx, z + dz) > 0)) continue;
    rocks.push(smallRock(rng, x, z, size));
  }
  return rocks;
}

// A few rocks on the flat tops of the mountains (mesas), resting on them.
export function makeTopRocks(rng, peaks, height, outline) {
  const rocks = [];
  if (peaks.length === 0) return rocks;
  const wanted = 5 + rng.int(5);
  for (let tries = 0; tries < 400 && rocks.length < wanted; tries++) {
    const p = rng.pick(peaks);
    const a = rng.range(0, TAU);
    const d = p.radius * Math.sqrt(rng.next()) * 0.6;
    const x = p.x + d * Math.cos(a);
    const z = p.z + d * Math.sin(a);
    const size = rng.range(0.1, 0.22);
    if (!pointInPolygon(x, z, outline) || distToPolygonEdge(x, z, outline) < size + 0.15) continue;
    const h = height(x, z);
    if (h < 0.8) continue;
    // Flat enough under the whole rock.
    const around = [[size, 0], [-size, 0], [0, size], [0, -size]].map(([dx, dz]) => height(x + dx, z + dz));
    if (around.some((v) => Math.abs(v - h) > 0.04)) continue;
    if (rocks.some((r) => Math.hypot(x - r.x, z - r.z) < r.size + size + 0.15)) continue;
    rocks.push(smallRock(rng, x, z, size, null, Math.min(h, ...around)));
  }
  return rocks;
}

// Trees on the lower slopes of a mountain range (forested foothills), on
// ground gentle enough for a trunk. `maxHeight`: the range's highest peak.
// Each tree rests on the lowest ground under its trunk (never floating).
export function makeSlopeTrees(rng, peaks, height, outline, { distToTiles, avoid = [] }) {
  const trees = [];
  if (peaks.length === 0) return trees;
  const maxHeight = Math.max(...peaks.map((p) => p.height));
  const wanted = 6 + rng.int(5);
  for (let tries = 0; tries < 500 && trees.length < wanted; tries++) {
    const p = rng.pick(peaks);
    const a = rng.range(0, TAU);
    const d = p.radius * rng.range(0.35, 1.0);
    const x = p.x + d * Math.cos(a);
    const z = p.z + d * Math.sin(a);
    const size = rng.range(0.12, 0.2);
    if (!pointInPolygon(x, z, outline) || distToPolygonEdge(x, z, outline) < size + 0.2) continue;
    if (distToTiles(x, z) < size + 0.5) continue;
    const h = height(x, z);
    // Foothills only: above the flat ground, below the bare rock and the snow.
    if (h < 0.15 || h > maxHeight * 0.42) continue;
    const r = size * 0.2; // about the trunk
    const around = [[r, 0], [-r, 0], [0, r], [0, -r]].map(([dx, dz]) => height(x + dx, z + dz));
    // Not too steep: the ground under the trunk stays within a few hundredths.
    if (Math.max(h, ...around) - Math.min(h, ...around) > 0.04) continue;
    if ([...avoid, ...trees].some((o) => Math.hypot(x - o.x, z - o.z) < o.size + size + 0.05)) continue;
    trees.push(smallRock(rng, x, z, size, null, Math.min(h, ...around)));
  }
  return trees;
}
