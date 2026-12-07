// The rocky body of the island, as one solid: a core that narrows down to a
// tip, plus "lobes" (balls) that only shape it. The edge lobes are half
// spheres: cut flat by the ground, they give the scalloped, bulging cliff;
// the underside lobes make it lumpy down to the tip. The renderer samples
// islandRadius() on rings to build one connected mesh (no gaps, flat top).
//
// Cell units, island centred on the origin, flat top at y = 0.

import { polygonRadiusAt } from './geometry.js';

const TAU = Math.PI * 2;
const round = (v) => Math.round(v * 1000) / 1000;

// The 5 lobe sizes (radius, in cells) and how often each one is used.
export const LOBE_SIZES = [0.6, 0.8, 1.0, 1.25, 1.55];
const SIZE_WEIGHTS = [2, 3, 3, 2, 1];

function pickSize(rng) {
  const total = SIZE_WEIGHTS.reduce((a, b) => a + b, 0);
  let r = rng.next() * total;
  for (let i = 0; i < LOBE_SIZES.length; i++) {
    r -= SIZE_WEIGHTS[i];
    if (r < 0) return LOBE_SIZES[i];
  }
  return LOBE_SIZES.at(-1);
}

// Point and outward direction at distance `s` along a closed polygon.
function walk(poly, perimeter, s) {
  let rest = ((s % perimeter) + perimeter) % perimeter;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (rest <= len || i === poly.length - 1) {
      const f = Math.min(1, rest / len);
      const x = a[0] + (b[0] - a[0]) * f;
      const z = a[1] + (b[1] - a[1]) * f;
      let nx = (b[1] - a[1]) / len + x / Math.hypot(x, z);
      let nz = -(b[0] - a[0]) / len + z / Math.hypot(x, z);
      const n = Math.hypot(nx, nz);
      nx /= n;
      nz /= n;
      return { x, z, nx, nz };
    }
    rest -= len;
  }
  return null;
}

function perimeterOf(poly) {
  let p = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    p += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return p;
}

// Edge lobes: half spheres all along the outline, their centre a bit inside
// the edge and a bit below the ground, so they bulge out under the edge.
export function makeEdgeLobes(rng, outline) {
  const perimeter = perimeterOf(outline);
  const lobes = [];
  const start = rng.range(0, perimeter);
  let s = 0;
  let prev = 0;
  while (true) {
    const r = pickSize(rng);
    if (lobes.length > 0) s += (prev + r) * rng.range(0.55, 0.7);
    if (s > perimeter - r * 0.6) break;
    prev = r;
    const p = walk(outline, perimeter, start + s);
    const inset = r * rng.range(0.6, 0.8);
    lobes.push({
      x: round(p.x - p.nx * inset),
      y: round(-r * rng.range(0.35, 0.6)),
      z: round(p.z - p.nz * inset),
      r,
      s,
    });
  }
  // Close the ring: fill the gap between the last lobe and the first one.
  const last = lobes.at(-1);
  const gap = perimeter - last.s;
  const r = LOBE_SIZES[1];
  const fillers = Math.max(0, Math.ceil(gap / (r * 1.1)) - 1);
  for (let k = 1; k <= fillers; k++) {
    const at = last.s + (gap * k) / (fillers + 1);
    const p = walk(outline, perimeter, start + at);
    lobes.push({ x: round(p.x - p.nx * r * 0.7), y: round(-r * 0.45), z: round(p.z - p.nz * r * 0.7), r, s: at });
  }
  return lobes.map(({ s: _, ...lobe }) => lobe);
}

// Underside lobes: rings of smaller and smaller balls down to the tip,
// always fully under the ground.
export function makeUndersideLobes(rng, outline, depth) {
  const lobes = [];
  // Each layer: depth (fraction of `depth`) and lobe size factor. A lobe sits
  // on the core surface at its depth and sticks out by part of its radius.
  const layers = [
    { y: 0.24, size: 0.85 },
    { y: 0.44, size: 0.72 },
    { y: 0.63, size: 0.62 },
    { y: 0.8, size: 0.5 },
  ];
  for (const layer of layers) {
    let t = rng.range(0, TAU);
    const end = t + TAU;
    let prev = 0;
    while (true) {
      const r = pickSize(rng) * layer.size;
      const f = layer.y + rng.range(-0.04, 0.04);
      const core = polygonRadiusAt(outline, t) * coreProfile(f);
      if (prev > 0) t += ((prev + r) * rng.range(0.6, 0.8)) / Math.max(core, 0.5);
      if (t > end - (r * 0.5) / Math.max(core, 0.5)) break;
      prev = r;
      const d = Math.max(0, polygonRadiusAt(outline, t) * coreProfile(f) - r * rng.range(0.3, 0.55));
      const y = Math.min(-depth * f, -(r + 0.25));
      lobes.push({ x: round(d * Math.cos(t)), y: round(y), z: round(d * Math.sin(t)), r: round(r) });
    }
  }
  return lobes;
}

// How wide the core is at depth fraction f (0 = top, 1 = tip), relative to the outline.
export function coreProfile(f) {
  return Math.max(0, 1 - Math.max(0, f)) ** 0.8;
}

// Distance from the vertical axis to the surface of the body, in direction
// `angle`, at height y (y <= 0). Union of the core and all the lobes.
export function islandRadius(island, angle, y) {
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  let best = polygonRadiusAt(island.outline, angle) * coreProfile(-y / island.depth);
  for (const b of island.lobes) {
    const dy = y - b.y;
    const r2 = b.r * b.r - dy * dy;
    if (r2 <= 0) continue;
    // Far intersection of the ray with the ball's slice at height y.
    const along = b.x * dx + b.z * dz;
    const disc = r2 - (b.x * b.x + b.z * b.z - along * along);
    if (disc < 0) continue;
    best = Math.max(best, along + Math.sqrt(disc));
  }
  return best;
}
