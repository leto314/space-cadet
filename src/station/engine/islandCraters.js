// Old craters marked on the flat ground (Luna): worn, nearly flat rings, a
// low rim around a slightly darker floor. They are only a look: they block
// nothing, buildings stand on them like on the rest of the ground.
// (The deep craters are decorations: see the 'moonrock' kind in
// render/islandMesh.js, on a few tiles and on the rim, like rocks elsewhere.)
//
// Cell units, island centred on the origin, flat top at y = 0.

import { pointInPolygon, distToPolygonEdge } from './geometry.js';

const TAU = Math.PI * 2;
const round = (v) => Math.round(v * 1000) / 1000;

// How far the rim's outer slope reaches, as a share of the crater radius
// (the whole mark stays on flat ground, inside the edge).
export const CRATER_FOOT = 1.35;

// A few big ones, more medium and small ones: [radius min, max, weight].
const SIZES = [[0.85, 1.25, 2], [0.5, 0.8, 4], [0.28, 0.45, 4]];

function pickRadius(rng) {
  const total = SIZES.reduce((a, s) => a + s[2], 0);
  let r = rng.next() * total;
  for (const [min, max, w] of SIZES) {
    r -= w;
    if (r < 0) return rng.range(min, max);
  }
  return rng.range(SIZES[0][0], SIZES[0][1]);
}

// Returns [{ x, z, r }]: `count` marks (or fewer if the island has no room),
// on flat ground (`height(x, z)` = 0 under the whole mark), inside the edge,
// apart from each other and from what `avoid(x, z, reach)` rejects.
export function makeCraterMarks(rng, count, { outline, height, avoid = () => false }) {
  const marks = [];
  let maxR = 0;
  for (const [x, z] of outline) maxR = Math.max(maxR, Math.hypot(x, z));
  for (let tries = 0; tries < 600 && marks.length < count; tries++) {
    // The big ones first, while there is room.
    const r = marks.length < 2 ? rng.range(SIZES[0][0], SIZES[0][1]) : pickRadius(rng);
    const a = rng.range(0, TAU);
    const d = maxR * Math.sqrt(rng.next());
    const x = d * Math.cos(a);
    const z = d * Math.sin(a);
    const reach = r * CRATER_FOOT;
    if (!pointInPolygon(x, z, outline) || distToPolygonEdge(x, z, outline) < reach + 0.15) continue;
    if (marks.some((m) => Math.hypot(x - m.x, z - m.z) < (m.r + r) * CRATER_FOOT + 0.1)) continue;
    if (avoid(x, z, reach)) continue;
    let flat = height(x, z) === 0;
    for (let k = 0; k < 10 && flat; k++) {
      const t = (k / 10) * TAU;
      flat = height(x + reach * Math.cos(t), z + reach * Math.sin(t)) === 0;
    }
    if (!flat) continue;
    marks.push({ x: round(x), z: round(z), r: round(r) });
  }
  return marks;
}
