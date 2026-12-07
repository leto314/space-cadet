// Mountains: a range on the land kept for it, as heights of the ground itself
// (one continuous surface rising from the rim). Heights are 0 on and near the
// tiles. Four styles, one per kind of planet:
//   round   broad rounded massifs (Ares Prime)
//   spiky   steeper ice peaks, pointed but not needle-thin (Glacius)
//   mesa    flat-topped plateaus with steep sides, a canyon look (Nyxara)
//   alpine  Earth-like: a pointed main summit, concave slopes spreading into
//           foothills, uneven rugged slopes with gullies (Terra)
//   crater  worn highlands made of big old craters: a raised ring, a bowl
//           with a flat floor and a small central peak (Luna)
//   stack   sea stacks: separate tall pillars with steep walls and flat,
//           grassy tops (Thalassa)
//   crystal low rounded hills, the bed of big crystal spires (Quartzia; the
//           spires themselves: islandCrystals.js)
//   volcano a big cone with a crater at its top, and smaller cinder cones
//           (Pyros; its lava: islandLava.js)
//   needle  Nordic needle peaks: steep, sharp and jagged (rugged like alpine,
//           but steeper and narrower), several spires of similar height (Aurora)
//
// Cell units, island centred on the origin, flat top at y = 0.

import { distToPolygonEdge } from './geometry.js';
import { createRng, deriveSeed } from './rng.js';

const round = (v) => Math.round(v * 1000) / 1000;
const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Where the ground starts to rise: distance from the nearest tile.
export const MOUNTAIN_FOOT = { start: 0.3, full: 1.25 };

// Per style: peak spacing along the range, peak radius and height ranges,
// and how wide the join between two peaks is rounded (merge, in tiles).
const STYLES = {
  round: { spacing: 1.7, radius: [1.5, 2.0], top: [2.3, 2.9], merge: 0.8 },
  spiky: { spacing: 1.1, radius: [1.3, 1.8], top: [2.8, 3.6], merge: 0.5 },
  mesa: { spacing: 1.6, radius: [1.7, 2.3], top: [1.5, 2.1], merge: 0.15 },
  alpine: { spacing: 1.3, radius: [1.5, 2.0], top: [2.6, 3.3], merge: 0.55 },
  crater: { spacing: 3.1, radius: [1.6, 2.0], top: [0.75, 1.05], merge: 0.3 },
  stack: { spacing: 2.0, radius: [0.7, 0.95], top: [1.7, 2.5], merge: 0.1 },
  needle: { spacing: 1.05, radius: [1.15, 1.5], top: [2.7, 3.4], merge: 0.35 },
  crystal: { spacing: 1.7, radius: [1.4, 1.9], top: [0.8, 1.15], merge: 0.8 },
  volcano: { spacing: 2.3, radius: [1.7, 2.3], top: [2.3, 2.9], merge: 0.45 },
};

// Volcano cones: the crater (share of the radius) and how deep it is (share
// of the rim height).
export const VOLCANO = { crater: 0.27, depth: 0.3 };

// Crater rings: where the rim stands (share of the radius), how high the
// floor is (share of the rim height), and the central peak.
const CRATER = { rim: 0.68, floor: 0.12, wall: 0.3, peak: 0.2, peakHeight: 0.35 };
export const CRATER_RIM = CRATER.rim;

// Shape of one peak, t = distance from its centre / its radius (0..1).
const PROFILES = {
  round: (t) => (1 - t * t) ** 0.7, // dome: round top and shoulders
  spiky: (t) => (1 - t) ** 1.15, // cone, slightly concave sides
  mesa: (t) => smoothstep(0.86, 0.62, t), // flat plateau, steep walls
  alpine: (t) => (1 - t) ** 1.6, // pointed, concave slopes that spread out at the foot
  crater: (t) => {
    // Outside the rim: a slope down to the plain. Inside: the wall down to the
    // flat floor, with a small peak in the middle.
    if (t >= CRATER.rim) return (1 - (t - CRATER.rim) / (1 - CRATER.rim)) ** 1.4;
    const wall = CRATER.floor + (1 - CRATER.floor) * smoothstep(CRATER.wall, CRATER.rim, t);
    const peak = t < CRATER.peak ? CRATER.peakHeight * (1 - t / CRATER.peak) ** 1.5 : 0;
    return wall + peak;
  },
  needle: (t) => (1 - t) ** 2.1, // a spire: very steep, concave sides
  crystal: (t) => (1 - t * t) ** 0.8, // low rounded hills
  volcano: (t) => {
    // A cone, steeper near the top, with a bowl-shaped crater.
    if (t >= VOLCANO.crater) return ((1 - t) / (1 - VOLCANO.crater)) ** 1.25;
    return 1 - VOLCANO.depth * (1 - (t / VOLCANO.crater) ** 2);
  },
  // A pillar: flat top, a slightly rounded top edge, steep walls.
  stack: (t) => smoothstep(0.95, 0.74, t) * (1 - 0.1 * smoothstep(0.35, 0.74, t)),
};

// Alpine ruggedness: a smooth noise folded into creases, that lowers the
// slopes by up to RUGGED.depth in places (gullies, uneven faces) and keeps
// them full height along the creases. Seeded by the range (range.seed),
// lattice values cached: the height is asked very often.
const RUGGED = { scale: 0.85, depth: 0.22 };
const RUGGED_STYLES = ['alpine', 'needle'];
const ruggedCache = new Map();
function ruggedness(seed) {
  if (ruggedCache.has(seed)) return ruggedCache.get(seed);
  const lattice = new Map();
  const at = (ix, iz) => {
    const k = `${ix},${iz}`;
    if (!lattice.has(k)) lattice.set(k, createRng(deriveSeed(seed, k)).next());
    return lattice.get(k);
  };
  const noise = (x, z) => {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const fx = smoothstep(0, 1, x - ix);
    const fz = smoothstep(0, 1, z - iz);
    const a = at(ix, iz) * (1 - fx) + at(ix + 1, iz) * fx;
    const b = at(ix, iz + 1) * (1 - fx) + at(ix + 1, iz + 1) * fx;
    return a * (1 - fz) + b * fz;
  };
  const fn = (x, z) => {
    const n = noise(x / RUGGED.scale, z / RUGGED.scale) * 0.7 + noise(x / (RUGGED.scale * 0.5) + 17, z / (RUGGED.scale * 0.5) + 5) * 0.3;
    const ridge = 1 - Math.abs(2 * n - 1); // 1 on the crests
    return 1 - RUGGED.depth * (1 - ridge);
  };
  ruggedCache.set(seed, fn);
  return fn;
}

export function makeMountains(rng, sectors, { inner, outer, distToTiles, outline }, style = 'round') {
  const st = STYLES[style];
  const ramp = RAMPS[style];
  return sectors.map((sector) => {
    const peaks = [];
    const arc = 2 * sector.width * outer(sector.angle);
    const count = Math.max(3, Math.round(arc / st.spacing));
    const top = rng.range(...st.top) * sector.tall;
    // The main summit is somewhere in the middle, the others are lower.
    const summit = rng.range(-0.35, 0.35);
    const summitIndex = Math.round(((summit + 0.8) / 1.6) * (count - 1));
    for (let i = 0; i < count; i++) {
      const u = -0.8 + (1.6 * i) / (count - 1) + rng.range(-0.1, 0.1);
      const angle = sector.angle + u * sector.width;
      const profile = Math.max(0, 1 - Math.abs(u - summit) / 1.3);
      const a = inner(angle);
      const band = Math.max(0.5, outer(angle) - a);
      const dist = Math.min(a + band * rng.range(0.5, 0.75), outer(angle) - 0.3);
      // Mesas come in two or three levels: the canyon steps.
      const step = [0.55, 0.8, 1][rng.int(3)];
      // Mesas: steps. Sea stacks and craters: each its own height. Others: one
      // clear main summit, the rest clearly lower.
      let level = 0.3 + 0.7 * profile ** 1.6;
      if (style === 'mesa') level = i === summitIndex ? 1 : step;
      else if (style === 'stack' || style === 'crater') level = i === summitIndex ? 1 : 0.6 + 0.4 * step;
      else if (style === 'needle') level = i === summitIndex ? 1 : 0.65 + 0.35 * step; // a row of spires
      else if (style === 'volcano') level = i === summitIndex ? 1 : 0.35 + 0.2 * step; // one volcano, small cinder cones
      let height = top * level * rng.range(0.8, 1.05);
      // Round mountains: never taller than the land they stand on is wide,
      // so a narrow strip of land gets a low hill, not a spike.
      if (style === 'round') height = Math.min(height, band * 0.9);
      // Stay under the slopes from the tiles and to the edge (see RAMPS), so the
      // peaks keep their own shape instead of being cut into an even wall.
      if (distToTiles && outline) {
        const x = dist * Math.cos(angle);
        const z = dist * Math.sin(angle);
        const cap = Math.min(
          (distToTiles(x, z) - MOUNTAIN_FOOT.start) * ramp.foot,
          (distToPolygonEdge(x, z, outline) + ramp.backOffset) * ramp.back,
        );
        height = Math.min(height, Math.max(0.5, cap * 0.85));
      }
      peaks.push({
        x: round(dist * Math.cos(angle)),
        z: round(dist * Math.sin(angle)),
        radius: round(rng.range(...st.radius) * (0.8 + 0.2 * profile)),
        height: round(height),
      });
    }
    // Alpine ranges carry the seed of their ridges (other styles draw nothing
    // more, so their islands stay exactly the same).
    if (RUGGED_STYLES.includes(style)) return { style, peaks, seed: rng.int(2 ** 31) };
    return { style, peaks };
  });
}

// How the mountains meet the flat ground and the edge, per style: they rise
// from MOUNTAIN_FOOT.start away from the tiles along a slope (`foot`, height
// per tile of distance), and drop towards the outer edge (`back`, starting
// `backOffset` before the edge). These slopes cap the peaks without changing
// their shape elsewhere: round tops stay round, mesa tops stay flat.
// `round`: how softly the slopes meet the peaks (wider = rounder crest).
const RAMPS = {
  round: { foot: 2.2, back: 1.6, backOffset: 0.6, round: 1.0 },
  spiky: { foot: 2.2, back: 2.0, backOffset: 0.7, round: 0.4 },
  mesa: { foot: 4.0, back: 3.0, backOffset: 0.5, round: 0.2 },
  alpine: { foot: 1.9, back: 1.9, backOffset: 0.7, round: 0.6 },
  crater: { foot: 1.8, back: 1.7, backOffset: 0.6, round: 0.5 },
  stack: { foot: 4.5, back: 3.2, backOffset: 0.45, round: 0.12 },
  needle: { foot: 2.3, back: 2.2, backOffset: 0.7, round: 0.35 },
  crystal: { foot: 2.0, back: 1.6, backOffset: 0.6, round: 1.0 },
  volcano: { foot: 2.0, back: 1.9, backOffset: 0.7, round: 0.5 },
};

// Smooth minimum / maximum: like Math.min / Math.max, without a sharp crease
// where a and b meet (k: how wide the rounding is).
function smoothMin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
}
function smoothMax(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + (h * h * k) / 4;
}

// Height of the mountains at (x, z), before they are flattened around the
// tiles (used to decide where tiles can still go).
export function mountainShapeHeight(mountains, x, z, distToEdge = () => Infinity) {
  let best = 0;
  for (const range of mountains) {
    const style = range.style ?? 'round';
    const profile = PROFILES[style];
    const p = STYLES[style].merge;
    // Smooth union of the peaks: they merge into one range, and where two
    // meet the ground is never higher than the taller one by more than k/4.
    let h = 0;
    for (const peak of range.peaks) {
      const t = Math.hypot(x - peak.x, z - peak.z) / peak.radius;
      if (t >= 1) continue;
      h = smoothMax(h, peak.height * profile(t), p);
    }
    if (RUGGED_STYLES.includes(style) && h > 0) h *= ruggedness(range.seed ?? 0)(x, z);
    best = Math.max(best, h);
  }
  if (best === 0) return 0;
  const style = mountains[0]?.style ?? 'round';
  const ramp = RAMPS[style];
  return Math.max(0, smoothMin(best, (distToEdge(x, z) + ramp.backOffset) * ramp.back, ramp.round));
}

// Height of the ground at (x, z). `distToTiles(x, z)` is the distance to the
// nearest tile (see makeTileDistance): the ground is flat on and around tiles
// and the mountains rise from MOUNTAIN_FOOT.start along their foot slope.
export function mountainHeight(mountains, distToTiles, x, z, distToEdge = () => Infinity) {
  const d = distToTiles(x, z);
  if (d <= MOUNTAIN_FOOT.start) return 0;
  const shape = mountainShapeHeight(mountains, x, z, distToEdge);
  if (shape === 0) return 0;
  const ramp = RAMPS[mountains[0]?.style ?? 'round'];
  return Math.max(0, smoothMin(shape, (d - MOUNTAIN_FOOT.start) * ramp.foot, ramp.round));
}
