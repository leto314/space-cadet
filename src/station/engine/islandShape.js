// Island generation, steps 1 and 2: the tile grid, then the outline around it.
// Cell units, island centred on the origin, flat top at y = 0.

import { periodicNoise } from './noise.js';
import { distToSquare, pointInPolygon, distToPolygonEdge } from './geometry.js';

const TAU = Math.PI * 2;
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const key = (x, z) => `${x},${z}`;

// --- Step 1: the grid -------------------------------------------------------

// A potato-shaped set of tiles on a square lattice. Every tile belongs to at
// least one full 2 x 2 block of tiles: no tile sticks out alone, no line or
// row is one tile wide. The tiles form one connected piece.
export function makeGrid(rng, { tileRadius }) {
  const waves = [
    { k: 2, a: rng.range(0.06, 0.16), p: rng.range(0, TAU) },
    { k: 3, a: rng.range(0.0, 0.07), p: rng.range(0, TAU) },
  ];
  const wobble = periodicNoise(rng, 9);
  const radiusAt = (t) => tileRadius
    * (1 + waves.reduce((s, w) => s + w.a * Math.cos(w.k * t + w.p), 0) + 0.12 * (wobble(t) - 0.5));

  // The lattice is much larger than the tiles: its indices also cover the rim.
  const gridSize = 2 * Math.ceil(tileRadius * 1.5 + 3);
  const half = gridSize / 2;
  let set = new Set();
  for (let z = 0; z < gridSize; z++) {
    for (let x = 0; x < gridSize; x++) {
      const cx = x + 0.5 - half;
      const cz = z + 0.5 - half;
      if (Math.hypot(cx, cz) <= radiusAt(Math.atan2(cz, cx))) set.add(key(x, z));
    }
  }

  // Keep only tiles that are part of a full 2 x 2 block.
  const inBlock = (x, z) => [[0, 0], [-1, 0], [0, -1], [-1, -1]].some(([ox, oz]) => (
    set.has(key(x + ox, z + oz)) && set.has(key(x + ox + 1, z + oz))
    && set.has(key(x + ox, z + oz + 1)) && set.has(key(x + ox + 1, z + oz + 1))
  ));
  let tiles = [...set].map((k) => k.split(',').map(Number)).map(([x, z]) => ({ x, z }));
  tiles = tiles.filter(({ x, z }) => inBlock(x, z));

  // One piece: the largest connected group.
  tiles = largestComponent(tiles);
  return { gridSize, tiles };
}

export function largestComponent(tiles) {
  const byKey = new Map(tiles.map((t) => [key(t.x, t.z), t]));
  const seen = new Set();
  let best = [];
  for (const start of tiles) {
    if (seen.has(key(start.x, start.z))) continue;
    const group = [];
    const stack = [start];
    seen.add(key(start.x, start.z));
    while (stack.length) {
      const t = stack.pop();
      group.push(t);
      for (const [dx, dz] of NEIGHBOURS) {
        const k = key(t.x + dx, t.z + dz);
        if (byKey.has(k) && !seen.has(k)) {
          seen.add(k);
          stack.push(byKey.get(k));
        }
      }
    }
    if (group.length > best.length) best = group;
  }
  return best;
}

// --- Step 2: the outline ----------------------------------------------------

// Distance from a point to the nearest tile (0 on a tile).
export function makeTileDistance(tileCenters) {
  return (x, z) => {
    let best = Infinity;
    for (const [cx, cz] of tileCenters) best = Math.min(best, distToSquare(x, z, cx, cz, 0.5));
    return best;
  };
}

// Farthest distance from the centre, in direction `angle`, that is still
// within `margin` of a tile.
function reach(angle, margin, distToTiles, maxR) {
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  // Sphere tracing from outside: moving by (distance - margin) can't skip a tile.
  let t = maxR;
  while (t > 0) {
    const gap = distToTiles(t * dx, t * dz) - margin;
    if (gap <= 0.005) return t + 0.01;
    t -= Math.max(gap, 0.005);
  }
  return 0;
}

// The outline: the grid's edge pushed out by a noisy rim thickness, plus
// extra land in the `sectors` reserved for the big rocks, smoothed into a
// potato. Returns the polygon and two radius functions used by later steps:
// inner(angle) = edge of the tiles + rimMin, outer(angle) = the outline.
export function makeOutline(rng, tileCenters, { rimMin, rimExtra, outlinePoints, sectors }) {
  const distToTiles = makeTileDistance(tileCenters);
  let maxR = 0;
  for (const [cx, cz] of tileCenters) maxR = Math.max(maxR, Math.hypot(cx, cz) + 0.71);
  maxR += rimMin + 0.2;

  const samples = 120;
  const angleOf = (i) => (i / samples) * TAU;
  const inner = Array.from({ length: samples }, (_, i) => reach(angleOf(i), rimMin, distToTiles, maxR));

  // Rim thickness: noise, plus a bump over each sector kept for big rocks.
  const noise = periodicNoise(rng, 7);
  const bump = (t) => sectors.reduce((sum, s) => {
    let d = Math.abs(t - s.angle) % TAU;
    if (d > Math.PI) d = TAU - d;
    if (d >= s.width) return sum;
    return sum + s.land * Math.cos((d / s.width) * (Math.PI / 2)) ** 2;
  }, 0);
  let radius = inner.map((r, i) => r + rimExtra * noise(angleOf(i)));

  // Smooth into a potato, never going inside the tiles' rim.
  const smoothPasses = (list, passes, k) => {
    for (let pass = 0; pass < passes; pass++) {
      list = list.map((_, i) => {
        let sum = 0;
        for (let d = -k; d <= k; d++) sum += list[(i + d + samples) % samples];
        return Math.max(sum / (2 * k + 1), inner[i]);
      });
    }
    return list;
  };
  radius = smoothPasses(radius, 14, 5);
  // Then the land for the mountains (already smooth), lightly blended in.
  radius = smoothPasses(radius.map((r, i) => r + bump(angleOf(i))), 3, 2);

  const interp = (list) => (angle) => {
    const t = ((angle / TAU) % 1 + 1) % 1 * samples;
    const i = Math.floor(t);
    const f = t - i;
    return list[i % samples] * (1 - f) + list[(i + 1) % samples] * f;
  };
  const outer = interp(radius);

  // Final low-poly polygon, slightly jittered, still clear of the tiles.
  const step = TAU / outlinePoints;
  const outline = [];
  for (let i = 0; i < outlinePoints; i++) {
    const t = (i + rng.range(-0.25, 0.25)) * step;
    const needed = reach(t, rimMin + 0.03, distToTiles, maxR + 3);
    const r = Math.max(outer(t) * (1 + rng.range(-0.02, 0.02)), needed);
    outline.push([r * Math.cos(t), r * Math.sin(t)]);
  }

  // The straight edges between points can still cut a tile's rim: push the
  // two ends of such an edge outwards until every tile corner is clear.
  const corners = tileCenters.flatMap(([cx, cz]) => [[cx - 0.5, cz - 0.5], [cx + 0.5, cz - 0.5], [cx - 0.5, cz + 0.5], [cx + 0.5, cz + 0.5]]);
  for (let pass = 0; pass < 60; pass++) {
    let moved = false;
    for (const [x, z] of corners) {
      if (pointInPolygon(x, z, outline) && distToPolygonEdge(x, z, outline) >= rimMin + 0.01) continue;
      const a = Math.atan2(z, x);
      // The edge facing this corner: the vertices just before and after its angle.
      let best = 0;
      let bestD = Infinity;
      outline.forEach(([px, pz], i) => {
        const d = Math.abs(Math.atan2(Math.sin(Math.atan2(pz, px) - a), Math.cos(Math.atan2(pz, px) - a)));
        if (d < bestD) { bestD = d; best = i; }
      });
      for (const i of [best - 1, best, best + 1]) {
        const p = outline[(i + outline.length) % outline.length];
        p[0] *= 1.01;
        p[1] *= 1.01;
      }
      moved = true;
    }
    if (!moved) break;
  }
  return { outline, inner: interp(inner), outer, distToTiles };
}

// --- Final check: fill the room left ----------------------------------------

// A lattice cell can become a tile if it lies fully on the top, at least
// `rimMin` from the edge, on flat ground (`height(x, z)` about 0 on the cell).
export function isRoomForTile(x, z, half, { outline, rimMin, height }) {
  const cx = x + 0.5 - half;
  const cz = z + 0.5 - half;
  for (const [px, pz] of [[cx - 0.5, cz - 0.5], [cx + 0.5, cz - 0.5], [cx - 0.5, cz + 0.5], [cx + 0.5, cz + 0.5]]) {
    if (!pointInPolygon(px, pz, outline) || distToPolygonEdge(px, pz, outline) < rimMin) return false;
  }
  for (let dx = -0.5; dx <= 0.5 + 1e-9; dx += 0.25) {
    for (let dz = -0.5; dz <= 0.5 + 1e-9; dz += 0.25) {
      if (height(cx + dx, cz + dz) > 0.02) return false;
    }
  }
  return true;
}

// Adds tiles wherever there is still room, keeping the rules of the grid:
// each new tile completes a full 2 x 2 block touching the existing tiles.
// Repeats until nothing fits any more.
export function fillTiles(tiles, gridSize, fits) {
  const set = new Set(tiles.map((t) => key(t.x, t.z)));
  const result = [...tiles];
  let added = true;
  while (added) {
    added = false;
    for (let z = 0; z < gridSize - 1; z++) {
      for (let x = 0; x < gridSize - 1; x++) {
        const block = [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]];
        const missing = block.filter(([bx, bz]) => !set.has(key(bx, bz)));
        if (missing.length === 0 || missing.length === 4) continue;
        if (!missing.every(([bx, bz]) => fits(bx, bz))) continue;
        for (const [bx, bz] of missing) {
          set.add(key(bx, bz));
          result.push({ x: bx, z: bz });
        }
        added = true;
      }
    }
  }
  return result;
}
