// The island: a seeded, natural-looking floating rock.
//
// Everything is in cell units (1 = one tile), on the plane (x, z), with the
// island centred on the origin and its flat top at y = 0. The renderer scales
// by CONFIG.cellSize.
//
// Generation order (each step has its own random sequence, derived from the
// seed, so tuning one step does not reshuffle the others):
//   1. grid       tiles on a square lattice, potato-shaped, no 1-tile-wide parts
//                 (after step 3, a final check adds tiles wherever room is left)
//   2. outline    the grid's edge + a noisy rim + land kept for 1-2 mountain ranges
//   3. mountains  peaks of a range on that land (heights of the ground itself)
//   4. edge       half spheres along the outline: they shape the cliff under the edge
//   5. underside  rings of balls getting smaller down to the tip
//   6. rocks      small rocks on a few tiles and on the flat rim (and, per
//                 planet, on mesa tops or as forests on the foothills)
//
// What it returns (plain JSON):
// - cells:     the tiles, where things can be placed: { x, z, height, buildable, rock, lake }
//              x, z are lattice indices in [0, gridSize)
// - outline:   the base outline of the top, [[x, z], ...] counter-clockwise
//              (the real edge also has the bulges of the edge lobes)
// - depth:     how far the tip hangs below the top
// - lobes:     balls { x, y, z, r } shaping the body (see islandSolid.js)
// - tip:       [x, y, z] bottom point
// - planet:    id of the planet (engine/planets.js): mountain style, lakes...
// - mountains: [{ style, peaks: [{ x, z, radius, height }] }] (see islandMountains.js)
// - lakes:     lakes [{ points: [[x, z], ...], spill? }] (flat, on the ground;
//              frozen on Glacius, water on Terra and Thalassa: only the look
//              changes). Thalassa's lagoon reaches the front edge: spill = the
//              indices of its points on the edge (its lip), where a waterfall
//              pours off the island.
// - rocks:     small decorations { x, y, z, size, rotation, shape, cell } (cell: "x,z"
//              or null, y: height of the ground under it). Rocks, ice spikes,
//              mushrooms, trees, palm trees or moon rocks depending on the planet.
// - craters:   old flat crater marks on the ground { x, z, r } (Luna; a look
//              only, they block nothing), see islandCraters.js
// - crystals:  big crystal spires on the mountains (Quartzia), see islandCrystals.js
// - lava:      { rivers, cracks }: lava rivers from the volcano's crater down to
//              its foot, glowing cracks on the rim (Pyros), see islandLava.js
//
// Shape queries for the renderer and the tests: islandRadius() (body) and
// makeTerrain(island).height(x, z) (ground height, 0 except on mountains).

import { createRng, deriveSeed } from './rng.js';
import { makeGrid, makeOutline, largestComponent, makeTileDistance, fillTiles, isRoomForTile } from './islandShape.js';
import { distToPolygonEdge } from './geometry.js';
import { makeEdgeLobes, makeUndersideLobes } from './islandSolid.js';
import { makeMountains, mountainHeight } from './islandMountains.js';
import { makeRimRocks, makeTopRocks, makeSlopeTrees, smallRock } from './islandRocks.js';
import { makeLakes } from './islandLakes.js';
import { getPlanet, DEFAULT_PLANET } from './planets.js';
import { pointInPolygon } from './geometry.js';
import { makeCraterMarks } from './islandCraters.js';
import { makeCrystalSpires } from './islandCrystals.js';
import { makeLavaRivers, makeLavaCracks } from './islandLava.js';

export { islandRadius } from './islandSolid.js';

export const ISLAND_DEFAULTS = {
  tileRadius: 3.8, // mean radius of the tile area
  rimMin: 0.35, // minimum flat ground between a tile and the edge
  rimExtra: 0.9, // extra rim thickness, varying around the island
  mountainLand: [2.8, 3.6], // extra land (min, max) added where mountains stand
  depth: 4.2, // how far the underside hangs below the top
  outlinePoints: 64, // vertices of the top edge
  rockTileRatio: 0.07, // share of tiles covered by small rocks
  planet: DEFAULT_PLANET, // see engine/planets.js
};

const TAU = Math.PI * 2;
const round = (v) => Math.round(v * 1000) / 1000;

// The camera looks from +x +z: angle 225 deg (-x, -z) is the back of the
// island, 135 deg the left, 315 deg the right.
const BACK = (5 * Math.PI) / 4;
const FRONT = BACK - Math.PI;

export function generateIsland(seed, options = {}) {
  const opts = { ...ISLAND_DEFAULTS, ...options };
  const planet = getPlanet(opts.planet);
  const rngFor = (step) => createRng(deriveSeed(seed, step));

  // 1. Grid.
  const grid = makeGrid(rngFor('grid'), opts);
  const { gridSize } = grid;
  let tiles = grid.tiles;
  const half = gridSize / 2;
  const centerOf = (t) => [t.x + 0.5 - half, t.z + 0.5 - half];
  const tileCenters = tiles.map(centerOf);

  // 2. Outline, with land for 1 or 2 big rocks: always one at the back,
  //    sometimes one on the left or right, so they frame the base without hiding it.
  const rngSectors = rngFor('sectors');
  const sectors = [{ angle: BACK + rngSectors.range(-0.5, 0.5), width: rngSectors.range(0.55, 0.85), tall: 1 }];
  if (rngSectors.next() < 0.5) {
    // Left (135 deg) or right (315 deg), turned a bit towards the back, so the
    // range never stands in front of tiles and hides them.
    const left = rngSectors.next() < 0.5;
    const side = left ? (3 * Math.PI) / 4 + 0.45 : (7 * Math.PI) / 4 - 0.45;
    sectors.push({ angle: side + rngSectors.range(-0.15, 0.15), width: rngSectors.range(0.3, 0.42), tall: 0.75 });
  }
  for (const s of sectors) s.land = rngSectors.range(...opts.mountainLand) * (s.tall === 1 ? 1 : 0.6);
  const shape = makeOutline(rngFor('outline'), tileCenters, { ...opts, sectors });
  // Rounded once here, so every later step uses exactly the saved outline.
  shape.outline = shape.outline.map(([x, z]) => [round(x), round(z)]);

  // 3. Mountains.
  const mountains = makeMountains(rngFor('mountains'), sectors, shape, planet.terrain.mountains);
  const distToEdge = (x, z) => distToPolygonEdge(x, z, shape.outline);

  // Final check of the grid: the rim and the mountain land can leave flat room
  // for more tiles. Add tiles (full 2 x 2 blocks only) wherever the ground is
  // flat and far enough from the edge, and repeat until nothing fits any more.
  let distToTiles = makeTileDistance(tiles.map(centerOf));
  for (let pass = 0; pass < 10; pass++) {
    const flatHeight = (x, z) => mountainHeight(mountains, distToTiles, x, z, distToEdge);
    const before = tiles.length;
    tiles = fillTiles(tiles, gridSize, (x, z) => isRoomForTile(x, z, half, { outline: shape.outline, rimMin: opts.rimMin, height: flatHeight }));
    if (tiles.length === before) break;
    distToTiles = makeTileDistance(tiles.map(centerOf));
  }
  const height = (x, z) => mountainHeight(mountains, distToTiles, x, z, distToEdge);

  // 4. and 5. The body: edge lobes, underside lobes, tip.
  const edge = makeEdgeLobes(rngFor('edge'), shape.outline);
  const rngUnder = rngFor('underside');
  const under = makeUndersideLobes(rngUnder, shape.outline, opts.depth);
  const tip = [round(rngUnder.range(-0.3, 0.3)), -opts.depth, round(rngUnder.range(-0.3, 0.3))];

  // Lakes (some planets only), on flat ground.
  const key = (t) => `${t.x},${t.z}`;
  const rngLakes = rngFor('lakes');
  const [minLakes, maxLakes] = planet.terrain.lakes;
  const lakeCount = minLakes + rngLakes.int(maxLakes - minLakes + 1);
  // A lagoon (some planets) reaches the front edge, facing the camera: where
  // it touches the edge (its lip), a waterfall pours down the cliff in view.
  const spill = planet.terrain.lagoon ? { facing: FRONT, spread: 0.9 } : null;
  const { lakes, lakeTiles } = makeLakes(rngLakes, lakeCount, { tiles, centerOf, outline: shape.outline, height, spill });

  // Lava rivers (some planets), from the volcano's crater down to its foot:
  // made before the rocks, so no rock sits in a river.
  const rngLava = planet.terrain.lava ? rngFor('lava') : null;
  const rivers = rngLava ? makeLavaRivers(rngLava, mountains[0].peaks, { height, outline: shape.outline, distToTiles }) : [];
  const onRiver = (x, z, size) => rivers.some((river) => river.some(([px, pz]) => Math.hypot(px - x, pz - z) < size + 0.18));

  // 6. Small rocks: on a few tiles (never cutting the buildable tiles in two),
  //    then on the rim, and on the mountain tops for some planets.
  const rng = rngFor('rocks');
  const tileSet = new Set(tiles.map(key));
  const neighbours = (t) => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => tileSet.has(key({ x: t.x + dx, z: t.z + dz }))).length;
  const rockTiles = new Set();
  const target = Math.round(tiles.length * opts.rockTileRatio);
  const candidates = tiles.map((t) => ({ t, w: (neighbours(t) < 4 ? 3 : 1) * rng.range(0.2, 1) }))
    .sort((a, b) => b.w - a.w)
    .map((c) => c.t);
  for (const t of candidates) {
    if (rockTiles.size >= target) break;
    if (lakeTiles.has(key(t))) continue;
    const rest = tiles.filter((o) => o !== t && !rockTiles.has(key(o)) && !lakeTiles.has(key(o)));
    if (largestComponent(rest).length === rest.length) rockTiles.add(key(t));
  }
  const rocks = [];
  for (const t of tiles) {
    if (!rockTiles.has(key(t))) continue;
    const [cx, cz] = centerOf(t);
    const count = 1 + rng.int(3);
    for (let i = 0; i < count; i++) {
      const size = i === 0 ? rng.range(0.24, 0.36) : rng.range(0.1, 0.2);
      const spread = 0.45 - size;
      rocks.push(smallRock(rng, cx + rng.range(-spread, spread), cz + rng.range(-spread, spread), size, key(t)));
    }
  }
  const peaks = mountains.flatMap((m) => m.peaks);
  // Nothing on a lake or its shore (nor in a lava river).
  const onLake = (x, z, size) => lakes.some((l) => pointInPolygon(x, z, l.points)
    || distToPolygonEdge(x, z, l.points) < size + 0.2) || onRiver(x, z, size);
  rocks.push(...makeRimRocks(rng, shape.outline, { distToTiles, height, peaks, avoid: onLake, count: planet.terrain.rimRocks }));
  if (planet.terrain.rocksOnTops) rocks.push(...makeTopRocks(rng, peaks, height, shape.outline));
  if (planet.terrain.forest) {
    const loose = rocks.filter((r) => !r.cell);
    rocks.push(...makeSlopeTrees(rng, mountains[0].peaks, height, shape.outline, { distToTiles, avoid: loose }));
  }

  // Old flat crater marks on the ground (some planets): a look only.
  let craters = [];
  if (planet.terrain.craters) {
    const rngCraters = rngFor('craters');
    const [minC, maxC] = planet.terrain.craters;
    const notOnRocks = (x, z, reach) => rocks.some((r) => Math.hypot(x - r.x, z - r.z) < reach + r.size + 0.05);
    craters = makeCraterMarks(rngCraters, minC + rngCraters.int(maxC - minC + 1), { outline: shape.outline, height, avoid: notOnRocks });
  }

  // Big crystal spires on the crystal hills (some planets).
  const crystals = planet.terrain.crystals
    ? makeCrystalSpires(rngFor('crystals'), peaks, { height, outline: shape.outline, distToTiles })
    : [];

  // Glowing lava cracks on the rim (lava planets), away from rocks and lakes.
  const cracks = rngLava
    ? makeLavaCracks(rngLava, shape.outline, { height, distToTiles, avoid: (x, z) => onLake(x, z, 0.05) || rocks.some((r) => Math.hypot(x - r.x, z - r.z) < r.size + 0.1) })
    : [];

  const cells = tiles
    .sort((a, b) => a.z - b.z || a.x - b.x)
    .map((t) => {
      const isRock = rockTiles.has(key(t));
      const isLake = lakeTiles.has(key(t));
      return { x: t.x, z: t.z, height: 0, buildable: !isRock && !isLake, rock: isRock, lake: isLake };
    });

  return {
    seed,
    planet: planet.id,
    gridSize,
    cells,
    outline: shape.outline,
    depth: opts.depth,
    lobes: [...edge, ...under],
    tip,
    mountains,
    lakes,
    rocks,
    craters,
    crystals,
    lava: { rivers, cracks },
  };
}

// Centre of a tile, in cell units (island centred on the origin).
export function cellCenter(island, x, z) {
  const half = island.gridSize / 2;
  return [x + 0.5 - half, z + 0.5 - half];
}

// Returns fits(x, z): true if the lattice cell (x, z) could still become a
// tile of the finished island (flat ground, fully on the top, rimMin away from
// the edge).
export function roomForTile(island, rimMin = ISLAND_DEFAULTS.rimMin) {
  const terrain = makeTerrain(island);
  return (x, z) => isRoomForTile(x, z, island.gridSize / 2, { outline: island.outline, rimMin, height: terrain.height });
}

// Ground height at (x, z): 0 everywhere except on the mountains.
export function makeTerrain(island) {
  const distToTiles = makeTileDistance(island.cells.map((c) => cellCenter(island, c.x, c.z)));
  const distToEdge = (x, z) => distToPolygonEdge(x, z, island.outline);
  return {
    distToTiles,
    height: (x, z) => mountainHeight(island.mountains, distToTiles, x, z, distToEdge),
  };
}

export function getCell(island, x, z) {
  return island.cells.find((c) => c.x === x && c.z === z) ?? null;
}

