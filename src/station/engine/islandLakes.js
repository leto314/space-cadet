// Lakes (frozen or water): flat low-poly blobs on the ground. A tile mostly
// under water (WET share of it) is a lake tile, not buildable; the outline is
// then pulled back out of every other tile, so a buildable tile is always dry
// (a building never hangs over the water). Lakes never cut the buildable tiles
// in two, never cover more than a few tiles, and stay on flat ground inside
// the edge. The renderer draws them sunken in a basin (render/islandMesh.js).
//
// Cell units, island centred on the origin, flat top at y = 0.

import { pointInPolygon, distToPolygonEdge, polygonRadiusAt } from './geometry.js';
import { largestComponent } from './islandShape.js';

const TAU = Math.PI * 2;
const round = (v) => Math.round(v * 1000) / 1000;

// A tile with at least this share under water becomes a lake tile; once the
// outline is pulled out of the dry tiles, every lake tile must still have at
// least WET_MIN under water (else the lake is not kept).
export const WET = 0.5;
export const WET_MIN = 0.35;
// Smallest lake kept, in tiles (area), and the share of its first outline it
// must keep once pulled out of the dry tiles.
const MIN_AREA = 1.5;
const KEEP = 0.8;
const TRIES = 200;
// Size of a lake (mean radius, tiles): lagoons are a bit bigger.
const LAKE_RADIUS = [0.9, 1.6];
const LAGOON_RADIUS = [1.2, 1.65];
// Width of a lagoon's lip (its waterfall), tiles.
const LIP_WIDTH = [0.8, 2.4];

// Share of the tile centred on (cx, cz) that lies inside `poly` (sampled).
export function wetShare(cx, cz, poly, n = 6) {
  let inside = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (pointInPolygon(cx - 0.5 + (i + 0.5) / n, cz - 0.5 + (j + 0.5) / n, poly)) inside++;
    }
  }
  return inside / (n * n);
}

function area(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return Math.abs(a) / 2;
}

// Pulls the outline towards its centre wherever it enters one of the `dry`
// tile centres (squares of side 1, plus a small margin): corners, and points
// along the edges. Returns the new outline, or null if it cannot be cleared.
function keepDry(points, dry) {
  if (dry.length === 0) return points;
  const margin = 0.04;
  const wet = (x, z) => dry.some(([cx, cz]) => Math.abs(x - cx) < 0.5 + margin && Math.abs(z - cz) < 0.5 + margin);
  const cx = points.reduce((a, p) => a + p[0], 0) / points.length;
  const cz = points.reduce((a, p) => a + p[1], 0) / points.length;
  const list = points.map((p) => [...p]);
  const pull = (p) => { p[0] = cx + (p[0] - cx) * 0.96; p[1] = cz + (p[1] - cz) * 0.96; };
  for (let pass = 0; pass < 80; pass++) {
    let moved = false;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const q = list[(i + 1) % list.length];
      if (wet(p[0], p[1])) { pull(p); moved = true; }
      for (const f of [0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875]) {
        if (wet(p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f)) { pull(p); pull(q); moved = true; break; }
      }
    }
    if (!moved) return list.map(([x, z]) => [round(x), round(z)]);
  }
  return null;
}

// A lagoon reaching the edge: the points of its outline outside the island
// (or too close to the edge) are brought back onto the edge, along the ray
// from the lagoon centre (`gap` inside the outline). Returns the indices of
// the points on the edge (the lip, where the water pours off), in order, or
// null if they are not one single run of at least 2 points.
function clipToEdge(points, [cx, cz], outline, gap = 0.02) {
  const onLip = [];
  points.forEach((p, i) => {
    if (pointInPolygon(p[0], p[1], outline) && distToPolygonEdge(p[0], p[1], outline) >= gap) return;
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 30; k++) {
      const t = (lo + hi) / 2;
      const x = cx + (p[0] - cx) * t;
      const z = cz + (p[1] - cz) * t;
      if (pointInPolygon(x, z, outline) && distToPolygonEdge(x, z, outline) >= gap) lo = t;
      else hi = t;
    }
    p[0] = round(cx + (p[0] - cx) * lo);
    p[1] = round(cz + (p[1] - cz) * lo);
    onLip.push(i);
  });
  if (onLip.length < 2 || onLip.length === points.length) return null;
  // One run (it may wrap around the end of the list).
  const n = points.length;
  const start = onLip.find((i) => !onLip.includes((i - 1 + n) % n));
  const run = [];
  for (let i = start; onLip.includes(i); i = (i + 1) % n) run.push(i);
  return run.length === onLip.length ? run : null;
}

// Returns { lakes: [{ points: [[x, z], ...], spill? }], lakeTiles: Set of "x,z" }.
// `spill` ({ facing, spread }, optional): lagoons, each reaching the edge
// within `spread` of the direction `facing` (angle from the island centre):
// the stretch of its outline along the edge is its lip, where a waterfall
// pours off the island: spill = [indices of the lip points, in order].
export function makeLakes(rng, count, { tiles, centerOf, outline, height, maxShare = 0.14, spill = null }) {
  const lakes = [];
  const lakeTiles = new Set();
  const key = (t) => `${t.x},${t.z}`;
  for (let tries = 0; tries < TRIES && lakes.length < count; tries++) {
    let cx;
    let cz;
    let radius;
    if (spill) {
      // A lagoon: its centre a little inside the edge, so part of it lies
      // beyond the edge (brought back onto it below: the lip).
      const angle = spill.facing + rng.range(-spill.spread, spill.spread);
      radius = rng.range(...LAGOON_RADIUS);
      const inside = polygonRadiusAt(outline, angle) - radius * rng.range(0.55, 0.75);
      cx = inside * Math.cos(angle);
      cz = inside * Math.sin(angle);
    } else {
      const [ax, az] = centerOf(rng.pick(tiles));
      cx = ax + rng.range(-0.5, 0.5);
      cz = az + rng.range(-0.5, 0.5);
      radius = rng.range(...LAKE_RADIUS);
    }
    const stretch = rng.range(0.7, 1.0);
    const turn = rng.range(0, TAU);
    const n = 11 + rng.int(4);
    const points = [];
    for (let i = 0; i < n; i++) {
      const t = ((i + rng.range(-0.3, 0.3)) / n) * TAU;
      const r = radius * rng.range(0.8, 1.15);
      const lx = r * Math.cos(t);
      const lz = r * Math.sin(t) * stretch;
      // Rounded now (as saved), so the checks below see the final points.
      points.push([round(cx + lx * Math.cos(turn) - lz * Math.sin(turn)), round(cz + lx * Math.sin(turn) + lz * Math.cos(turn))]);
    }
    // Lagoons: brought back onto the edge where they pour off (the lip).
    const lip = spill ? clipToEdge(points, [cx, cz], outline) : null;
    if (spill && !lip) continue;
    // On flat ground, inside the edge (lakes: away from it), away from other lakes.
    const margin = spill ? 0 : 0.5;
    const ok = points.every(([x, z]) => pointInPolygon(x, z, outline) && distToPolygonEdge(x, z, outline) > margin && height(x, z) === 0)
      && lakes.every((l) => points.every(([x, z]) => !pointInPolygon(x, z, l.points)));
    if (!ok) continue;
    const share = new Map(tiles.map((t) => [key(t), wetShare(...centerOf(t), points)]));
    const covered = tiles.filter((t) => share.get(key(t)) >= WET).map(key);
    if (covered.length === 0) continue;
    // Buildable tiles stay dry: the outline is pulled out of them.
    const dry = tiles.filter((t) => share.get(key(t)) > 0 && !covered.includes(key(t))).map(centerOf);
    const cleared = keepDry(points, dry);
    // Keep lakes that stay natural blobs (not deeply notched by the dry tiles).
    if (!cleared || area(cleared) < MIN_AREA || area(cleared) < KEEP * area(points)) continue;
    const byKey = new Map(tiles.map((t) => [key(t), t]));
    if (covered.some((k) => wetShare(...centerOf(byKey.get(k)), cleared) < WET_MIN)) continue;
    points.splice(0, points.length, ...cleared);
    if (lakeTiles.size + covered.length > Math.max(2, Math.round(tiles.length * maxShare))) continue;
    const rest = tiles.filter((t) => !lakeTiles.has(key(t)) && !covered.includes(key(t)));
    if (largestComponent(rest).length !== rest.length) continue;
    if (lip) {
      // The lip must still be on the edge (pulled off by a dry tile: not kept),
      // and wide enough for a waterfall.
      if (lip.some((i) => distToPolygonEdge(...points[i], outline) > 0.05)) continue;
      const [a, b] = [points[lip[0]], points[lip.at(-1)]];
      const width = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (width < LIP_WIDTH[0] || width > LIP_WIDTH[1]) continue;
    }
    for (const k of covered) lakeTiles.add(k);
    lakes.push(lip ? { points, spill: lip } : { points });
  }
  return { lakes, lakeTiles };
}
