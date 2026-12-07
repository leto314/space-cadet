// GENERATION TESTS: does a generated island match what was asked?
// Grid, shape, mountains, decorations, planets and colours, meshes, what is
// shown in the frame, lighting, and the base (buildings, seeds).
// Run: node tests/run.js generation
//
// Everything runs in Node, without a browser: three.js builds the meshes and
// does the camera maths, so "what is on screen" is checked by projecting every
// vertex with the same camera as the app.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as THREE from '../vendor/three/three.module.js';
import { CONFIG } from '../config.js';
import {
  generateIsland, cellCenter, makeTerrain,
  islandRadius, roomForTile, chooseSeed, PLANETS, getPlanet,
} from '../engine/index.js';
import { pointInPolygon, distToPolygonEdge, distToSquare, polygonRadiusAt } from '../engine/geometry.js';
import { LOBE_SIZES } from '../engine/islandSolid.js';
import { fillTiles } from '../engine/islandShape.js';
import { buildIslandMeshes, headroomPoints } from '../render/islandMesh.js';
import { createIsoCamera, collectPoints, fitCameraToPoints, outlinePoints, fitCone, setCameraAngle } from '../render/camera.js';
import { PLANET_LOOKS, getLook } from '../render/planetLooks.js';
import { LIGHTING_PRESETS, patchMaterial, NIGHT, nightBoost } from '../render/lighting.js';
import { buildTrails, TRAIL } from '../render/trails.js';
import { startBase, bestPath, build, syncCrew, wakeAll, crewWays, trailsOf, ROUTE } from '../engine/index.js';
import { buildClouds, CLOUD_LAYOUT } from '../render/clouds.js';
import { wetShare, WET_MIN } from '../engine/islandLakes.js';
import { CRATER_FOOT } from '../engine/islandCraters.js';

// --- What is tested -----------------------------------------------------------

const S = CONFIG.cellSize;
const SEEDS = Array.from({ length: 25 }, (_, i) => i + 1);
// Every seed on every planet.
const islands = PLANETS.flatMap((p) => SEEDS.map((seed) => generateIsland(seed, { ...CONFIG.island, planet: p.id })));
const onPlanet = (id) => islands.filter((i) => i.planet === id);
const MIN_TILES = 30;

// Meshes are slower to build: a smaller set (6 seeds per planet), built once.
const MESH_CASES = PLANETS.flatMap((p) => [1, 2, 3, 4, 5, 6].map((seed) => [seed, p.id]));
const meshCache = new Map();
function meshes([seed, planet]) {
  const k = `${seed}/${planet}`;
  if (!meshCache.has(k)) {
    const island = generateIsland(seed, { ...CONFIG.island, planet });
    meshCache.set(k, { island, ...buildIslandMeshes(island, { cellSize: S }) });
  }
  return meshCache.get(k);
}

// --- Helpers --------------------------------------------------------------------

const key = (c) => `${c.x},${c.z}`;
const CORNERS = [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]];

function connected(cells) {
  if (cells.length === 0) return true;
  const set = new Set(cells.map(key));
  const seen = new Set([key(cells[0])]);
  const stack = [cells[0]];
  while (stack.length) {
    const c = stack.pop();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = `${c.x + dx},${c.z + dz}`;
      if (set.has(k) && !seen.has(k)) {
        seen.add(k);
        stack.push({ x: c.x + dx, z: c.z + dz });
      }
    }
  }
  return seen.size === cells.length;
}

function area(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return Math.abs(a) / 2;
}

function convexHull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length >= 2 && cross(out.at(-2), out.at(-1), q) <= 0) out.pop();
      out.push(q);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half([...p].reverse())];
}

// Triangles of a named mesh, as [[x, y, z] x 3], and their colours.
function triangles(group, name) {
  const geometry = group.getObjectByName(name).geometry;
  const pos = geometry.getAttribute('position');
  const col = geometry.getAttribute('color');
  const tris = [];
  for (let i = 0; i < pos.count; i += 3) {
    const t = [0, 1, 2].map((k) => [pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k)]);
    t.color = col ? [0, 1, 2].map((k) => new THREE.Color(col.getX(i + k), col.getY(i + k), col.getZ(i + k))) : null;
    tris.push(t);
  }
  return tris;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const normalOf = ([a, b, c]) => {
  const u = sub(b, a);
  const v = sub(c, a);
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const l = Math.hypot(...n) || 1;
  return n.map((x) => x / l);
};
const edgeLengths = (tris) => tris.flatMap(([a, b, c]) => [[a, b], [b, c], [c, a]].map(([p, q]) => Math.hypot(...sub(p, q)) / S));
const median = (list) => [...list].sort((x, y) => x - y)[Math.floor(list.length / 2)];
const luminance = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const averageColor = (colors) => {
  const c = new THREE.Color(0, 0, 0);
  for (const k of colors) c.add(k);
  return c.multiplyScalar(1 / colors.length);
};
const hueOf = (color) => color.getHSL({}, THREE.SRGBColorSpace).h * 360;
const hueDistance = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
// Faces of the ground that are flat (not on a mountain).
const flatGround = (group) => triangles(group, 'ground').filter((t) => t.every((p) => p[1] < 0.01));
const mountainFaces = (group) => triangles(group, 'ground').filter((t) => t.some((p) => p[1] > 0.01));

// The camera of the app at `angle` degrees, fitted to the island (+ headroom).
// Zoomed like the app: so that it also fits when the camera moves a little
// (sway, drag: fitCone).
function fittedCamera(island, group, angle = CONFIG.camera.elevationDeg) {
  const camera = createIsoCamera(CONFIG, angle);
  const points = collectPoints([group], headroomPoints(island, CONFIG));
  fitCone(camera, CONFIG, points, outlinePoints(points), angle);
  return camera;
}
function toPixels(points, camera) {
  const { width, height } = CONFIG.frame;
  return points.map((p) => {
    const ndc = p.clone().project(camera);
    return { x: ((ndc.x + 1) / 2) * width, y: ((1 - ndc.y) / 2) * height, z: ndc.z };
  });
}
function pixelBox(pixels) {
  const xs = pixels.map((p) => p.x);
  const ys = pixels.map((p) => p.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

// Highest point of the main mountain range, found on a fine grid.
function summit(island) {
  const terrain = makeTerrain(island);
  let best = { h: 0, x: 0, z: 0 };
  for (const p of island.mountains[0].peaks) {
    for (let dx = -1; dx <= 1; dx += 0.1) {
      for (let dz = -1; dz <= 1; dz += 0.1) {
        const h = terrain.height(p.x + dx, p.z + dz);
        if (h > best.h) best = { h, x: p.x + dx, z: p.z + dz };
      }
    }
  }
  return { ...best, terrain };
}
// Median height at `r` around the summit (points on the island only), relative
// to the summit height: near 1 = flat or round top, lower = pointed.
function shoulder(island, r) {
  const { h, x, z, terrain } = summit(island);
  const around = [];
  for (let k = 0; k < 16; k++) {
    const px = x + r * Math.cos((k / 16) * 2 * Math.PI);
    const pz = z + r * Math.sin((k / 16) * 2 * Math.PI);
    if (!pointInPolygon(px, pz, island.outline)) continue;
    around.push(terrain.height(px, pz) / h);
  }
  return median(around);
}

// =================================================================================
// GRID
// =================================================================================

test('[grid] every island has at least 30 tiles', () => {
  for (const island of islands) {
    assert.ok(island.cells.length >= MIN_TILES, `seed ${island.seed} (${island.planet}): only ${island.cells.length} tiles`);
  }
});

test('[grid] enough buildable tiles (at least 25) and at most 10% rock tiles', () => {
  for (const island of islands) {
    const buildable = island.cells.filter((c) => c.buildable).length;
    const rocks = island.cells.filter((c) => c.rock).length;
    assert.ok(buildable >= 25, `seed ${island.seed} (${island.planet}): only ${buildable} buildable tiles`);
    assert.ok(rocks <= Math.ceil(island.cells.length * 0.1), `seed ${island.seed}: ${rocks} rock tiles`);
  }
});

test('[grid] the island is one piece: its tiles form a single connected group', () => {
  for (const island of islands) assert.ok(connected(island.cells), `seed ${island.seed}`);
});

test('[grid] no 1-tile-wide parts: every tile is in a full 2 x 2 block', () => {
  for (const island of islands) {
    const set = new Set(island.cells.map(key));
    const has = (x, z) => set.has(`${x},${z}`);
    for (const { x, z } of island.cells) {
      const inBlock = [[0, 0], [-1, 0], [0, -1], [-1, -1]].some(([ox, oz]) => (
        has(x + ox, z + oz) && has(x + ox + 1, z + oz) && has(x + ox, z + oz + 1) && has(x + ox + 1, z + oz + 1)));
      assert.ok(inBlock, `seed ${island.seed}: tile ${x},${z} is not in a 2 x 2 block`);
    }
  }
});

test('[grid] the tiles follow the island shape (not a full rectangle)', () => {
  for (const island of islands) {
    const xs = island.cells.map((c) => c.x);
    const zs = island.cells.map((c) => c.z);
    const box = (Math.max(...xs) - Math.min(...xs) + 1) * (Math.max(...zs) - Math.min(...zs) + 1);
    assert.ok(island.cells.length < box, `seed ${island.seed}: tiles fill their bounding rectangle`);
  }
});

test('[grid] every tile lies fully on the flat top, away from the edge', () => {
  for (const island of islands) {
    for (const cell of island.cells) {
      const [cx, cz] = cellCenter(island, cell.x, cell.z);
      for (const [dx, dz] of CORNERS) {
        assert.ok(pointInPolygon(cx + dx, cz + dz, island.outline), `seed ${island.seed} tile ${key(cell)} outside`);
        assert.ok(distToPolygonEdge(cx + dx, cz + dz, island.outline) >= CONFIG.island.rimMin - 0.01, `seed ${island.seed} tile ${key(cell)} too close to the edge`);
      }
    }
  }
});

test('[grid] final check: no room is left for another tile on the finished island', () => {
  for (const island of islands) {
    const fits = roomForTile(island, CONFIG.island.rimMin);
    const more = fillTiles(island.cells.map((c) => ({ x: c.x, z: c.z })), island.gridSize, fits);
    assert.equal(more.length, island.cells.length, `seed ${island.seed} (${island.planet}): ${more.length - island.cells.length} more tile(s) would fit`);
  }
});

// =================================================================================
// SHAPE
// =================================================================================

test('[shape] same seed gives the same island, different seeds give different islands', () => {
  assert.deepEqual(generateIsland(42, CONFIG.island), generateIsland(42, CONFIG.island));
  const outlines = new Set(onPlanet('ares').map((i) => JSON.stringify(i.outline)));
  assert.equal(outlines.size, SEEDS.length);
});

test('[shape] the outline is a potato: star-shaped, low-poly and rather convex', () => {
  for (const island of islands) {
    const angles = island.outline.map(([x, z]) => Math.atan2(z, x));
    let turns = 0;
    for (let i = 0; i < angles.length; i++) {
      let d = angles[(i + 1) % angles.length] - angles[i];
      if (d < 0) d += 2 * Math.PI;
      assert.ok(d > 0 && d < Math.PI / 4, `seed ${island.seed}`);
      turns += d;
    }
    assert.ok(Math.abs(turns - 2 * Math.PI) < 1e-6);
    const ratio = area(island.outline) / area(convexHull(island.outline));
    assert.ok(ratio > 0.94, `seed ${island.seed}: convexity ${ratio.toFixed(3)}`);
    const radii = island.outline.map(([x, z]) => Math.hypot(x, z));
    assert.ok(Math.max(...radii) / Math.min(...radii) > 1.1, `seed ${island.seed}: too round`);
  }
});

test('[shape] edge lobes: half spheres of 5 sizes all along the outline, under the ground', () => {
  for (const island of islands) {
    const edge = island.lobes.filter((b) => b.y + b.r > 0);
    assert.ok(edge.length >= 15, `seed ${island.seed}: only ${edge.length} edge lobes`);
    for (const b of edge) assert.ok(b.y < 0, 'centre below the ground: only the lower half shows');
    for (const [x, z] of island.outline) {
      assert.ok(edge.some((b) => Math.hypot(b.x - x, b.z - z) < b.r * 1.6), `seed ${island.seed}: no lobe near ${x},${z}`);
    }
  }
  const sizes = new Set(islands.flatMap((i) => i.lobes.filter((b) => b.y + b.r > 0).map((b) => b.r)));
  assert.deepEqual([...sizes].sort(), [...LOBE_SIZES].sort());
});

test('[shape] edge lobes overlap their neighbours (no gap between two)', () => {
  for (const island of islands) {
    const edge = island.lobes.filter((b) => b.y + b.r > 0);
    for (let i = 0; i < edge.length; i++) {
      const a = edge[i];
      const b = edge[(i + 1) % edge.length];
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < (a.r + b.r) * 0.85, `seed ${island.seed}: gap between edge lobes ${i} and ${i + 1}`);
    }
  }
});

test('[shape] the top is flat, its edge never inside the tiles rim, bulges stay small', () => {
  for (const island of islands) {
    for (let k = 0; k < 90; k++) {
      const a = (k / 90) * 2 * Math.PI;
      const top = islandRadius(island, a, 0);
      const base = polygonRadiusAt(island.outline, a);
      assert.ok(top >= base - 1e-6, `seed ${island.seed}: edge inside the outline`);
      assert.ok(top - base <= 0.9, `seed ${island.seed}: bulge of ${(top - base).toFixed(2)} tiles at the edge`);
    }
    for (const b of island.lobes.filter((l) => l.y + l.r <= 0)) assert.ok(b.y + b.r <= -0.2, 'underside lobes stay under the ground');
  }
});

test('[shape] the underside narrows down to a tip below the top', () => {
  for (const island of islands) {
    assert.ok(island.tip[1] <= -island.depth + 1e-9);
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * 2 * Math.PI;
      const top = islandRadius(island, a, -0.3);
      const middle = islandRadius(island, a, -island.depth * 0.5);
      const low = islandRadius(island, a, -island.depth * 0.9);
      assert.ok(top > middle && middle > low, `seed ${island.seed}: not narrowing at angle ${k * 10}`);
    }
  }
});

test('[shape] the island is not too deep: depth between 25% and 50% of its width', () => {
  for (const island of islands) {
    const width = 2 * island.outline.reduce((s, [x, z]) => s + Math.hypot(x, z), 0) / island.outline.length;
    const ratio = island.depth / width;
    assert.ok(ratio >= 0.25 && ratio <= 0.5, `seed ${island.seed}: depth/width = ${ratio.toFixed(2)}`);
  }
});

// =================================================================================
// MOUNTAINS
// =================================================================================

test('[mountains] 1 or 2 ranges, flat ground on and around every tile', () => {
  for (const island of islands) {
    assert.ok(island.mountains.length >= 1 && island.mountains.length <= 2);
    for (const range of island.mountains) assert.ok(range.peaks.length >= 3, `seed ${island.seed}: range too short`);
    const terrain = makeTerrain(island);
    for (const cell of island.cells) {
      const [cx, cz] = cellCenter(island, cell.x, cell.z);
      for (let dx = -0.7; dx <= 0.7; dx += 0.35) {
        for (let dz = -0.7; dz <= 0.7; dz += 0.35) {
          assert.equal(terrain.height(cx + dx, cz + dz), 0, `seed ${island.seed}: ground not flat near tile ${key(cell)}`);
        }
      }
    }
  }
});

test('[mountains] height within range for each planet', () => {
  const ranges = { ares: [1.5, 3.2], glacius: [1.8, 3.8], nyxara: [1.2, 2.4], terra: [1.5, 3.2], luna: [0.6, 1.3], thalassa: [1.4, 2.8], aurora: [2.0, 3.4], quartzia: [0.6, 1.3], pyros: [1.4, 3.0] };
  for (const island of islands) {
    const { h } = summit(island);
    const [min, max] = ranges[island.planet];
    assert.ok(h >= min && h <= max, `seed ${island.seed} (${island.planet}): highest point ${h.toFixed(2)}`);
  }
});

test('[mountains] the main range stands behind the tiles (seen from the camera)', () => {
  const az = THREE.MathUtils.degToRad(CONFIG.camera.azimuthDeg);
  const toCamera = [Math.sin(az), Math.cos(az)];
  const depth = (x, z) => x * toCamera[0] + z * toCamera[1];
  for (const island of islands) {
    const tiles = island.cells.map((c) => cellCenter(island, c.x, c.z));
    const middle = tiles.reduce((s, [x, z]) => s + depth(x, z), 0) / tiles.length;
    const front = Math.max(...tiles.map(([x, z]) => depth(x, z)));
    for (const p of island.mountains[0].peaks) assert.ok(depth(p.x, p.z) < middle, `seed ${island.seed}: main range in front`);
    for (const p of island.mountains.flatMap((m) => m.peaks)) assert.ok(depth(p.x, p.z) < front, `seed ${island.seed}: a range in front of the tiles`);
  }
});

test('[mountains] never hide a buildable tile from the camera', () => {
  const az = THREE.MathUtils.degToRad(CONFIG.camera.azimuthDeg);
  const el = THREE.MathUtils.degToRad(CONFIG.camera.elevationDeg);
  const dir = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
  for (const island of islands) {
    const terrain = makeTerrain(island);
    for (const cell of island.cells.filter((c) => c.buildable)) {
      const [cx, cz] = cellCenter(island, cell.x, cell.z);
      // Walk from the tile centre towards the camera: the ground must stay below.
      for (let t = 0.2; t < 14; t += 0.1) {
        const [x, y, z] = [cx + dir[0] * t, 0.05 + dir[1] * t, cz + dir[2] * t];
        assert.ok(terrain.height(x, z) <= y, `seed ${island.seed} (${island.planet}): tile ${key(cell)} hidden by a mountain`);
      }
    }
  }
});

test('[mountains] Ares Prime: round tops', () => {
  for (const island of onPlanet('ares')) {
    const ratio = shoulder(island, 0.5);
    assert.ok(ratio >= 0.85, `seed ${island.seed}: height half a tile from the top is ${(ratio * 100).toFixed(0)}% of it`);
  }
});

test('[mountains] Glacius: pointed peaks', () => {
  for (const island of onPlanet('glacius')) {
    const ratio = shoulder(island, 0.5);
    assert.ok(ratio <= 0.85, `seed ${island.seed}: peak too flat (${(ratio * 100).toFixed(0)}%)`);
  }
});

test('[mountains] Terra: pointed Earth-like summits', () => {
  for (const island of onPlanet('terra')) {
    const ratio = shoulder(island, 0.5);
    assert.ok(ratio <= 0.8, `seed ${island.seed}: summit too flat (${(ratio * 100).toFixed(0)}%)`);
  }
});

test('[mountains] Nyxara: flat-topped mesas (most of the mountain is flat terraces)', () => {
  // Share of the mountain area (ground higher than 0.5 tile) sloping less than 15 deg.
  const flatShare = (island) => {
    const terrain = makeTerrain(island);
    const e = 0.05;
    let flat = 0;
    let all = 0;
    for (let x = -9; x <= 9; x += 0.2) {
      for (let z = -9; z <= 9; z += 0.2) {
        if (terrain.height(x, z) < 0.5) continue;
        const gx = (terrain.height(x + e, z) - terrain.height(x - e, z)) / (2 * e);
        const gz = (terrain.height(x, z + e) - terrain.height(x, z - e)) / (2 * e);
        all++;
        if (Math.hypot(gx, gz) < Math.tan(THREE.MathUtils.degToRad(15))) flat++;
      }
    }
    return flat / all;
  };
  for (const island of onPlanet('nyxara')) {
    const share = flatShare(island);
    assert.ok(share >= 0.35, `seed ${island.seed}: only ${(share * 100).toFixed(0)}% of the mesas is flat`);
  }
  // And it is what makes them mesas: Ares Prime's round mountains are much less flat.
  assert.ok(flatShare(onPlanet('ares')[0]) < 0.25);
});

// =================================================================================
// DECORATIONS (small rocks, ice spikes, mushrooms, trees, lakes)
// =================================================================================

test('[decorations] on rock tiles, the rim, mesa tops or foothills, resting on the ground, never on a buildable tile', () => {
  for (const island of islands) {
    const rockTiles = new Set(island.cells.filter((c) => c.rock).map(key));
    const terrain = makeTerrain(island);
    for (const rock of island.rocks) {
      assert.ok(Math.abs(rock.y - terrain.height(rock.x, rock.z)) < 0.05, `seed ${island.seed}: floating or buried`);
      const { rocksOnTops, forest } = getPlanet(island.planet).terrain;
      if (rock.y > 0) assert.ok(rocksOnTops || forest, `${island.planet}: only mesas and forests have decorations up on the mountains`);
      assert.ok(pointInPolygon(rock.x, rock.z, island.outline));
      if (rock.cell) assert.ok(rockTiles.has(rock.cell));
      for (const cell of island.cells.filter((c) => c.buildable)) {
        const [cx, cz] = cellCenter(island, cell.x, cell.z);
        assert.ok(distToSquare(rock.x, rock.z, cx, cz, 0.5) > 0, `seed ${island.seed}: on tile ${key(cell)}`);
      }
    }
  }
});

test('[decorations] between 8 and 40 per island', () => {
  for (const island of islands) {
    const n = island.rocks.length;
    assert.ok(n >= 8 && n <= 40, `seed ${island.seed} (${island.planet}): ${n} decorations`);
  }
});

test('[decorations] never overlap each other', () => {
  for (const island of islands) {
    const loose = island.rocks.filter((r) => !r.cell);
    for (let i = 0; i < loose.length; i++) {
      for (let j = i + 1; j < loose.length; j++) {
        const a = loose[i];
        const b = loose[j];
        assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= a.size + b.size, `seed ${island.seed}: decorations ${i} and ${j} overlap`);
      }
    }
  }
});

test('[decorations] rocks and lakes never cut the buildable tiles in two', () => {
  for (const island of islands) {
    assert.ok(connected(island.cells.filter((c) => c.buildable)), `seed ${island.seed}`);
    for (const c of island.cells) assert.equal(c.buildable, !c.rock && !c.lake);
  }
});

test('[decorations] lakes: 1 or 2 frozen ones on Glacius, one pond on Terra and on Aurora, one lagoon on Thalassa, a lava pool on Pyros, maybe a spring on Quartzia, none elsewhere; a sensible size, on flat ground', () => {
  const expected = { ares: [0, 0], glacius: [1, 2], nyxara: [0, 0], terra: [1, 1], luna: [0, 0], thalassa: [1, 1], aurora: [1, 1], quartzia: [0, 1], pyros: [1, 1] };
  for (const island of islands) {
    const [min, max] = expected[island.planet];
    assert.ok(island.lakes.length >= min && island.lakes.length <= max, `seed ${island.seed} (${island.planet}): ${island.lakes.length} lakes`);
    const terrain = makeTerrain(island);
    for (const lake of island.lakes) {
      const a = area(lake.points);
      assert.ok(a >= 1.5 && a <= 9, `seed ${island.seed}: lake of ${a.toFixed(1)} tiles`);
      for (const [x, z] of lake.points) {
        assert.ok(pointInPolygon(x, z, island.outline), `seed ${island.seed}: lake outside the island`);
        assert.equal(terrain.height(x, z), 0, `seed ${island.seed}: lake on a slope`);
      }
    }
  }
});

test('[decorations] lakes: a tile mostly under water is a lake tile; every other tile stays dry (a building never hangs over the water)', () => {
  for (const island of islands.filter((i) => i.lakes.length)) {
    for (const cell of island.cells) {
      const [cx, cz] = cellCenter(island, cell.x, cell.z);
      const wet = Math.max(...island.lakes.map((l) => wetShare(cx, cz, l.points, 10)));
      const where = `seed ${island.seed} (${island.planet}) tile ${key(cell)}`;
      if (cell.lake) assert.ok(wet >= WET_MIN - 0.02, `${where}: a lake tile only ${(wet * 100).toFixed(0)}% under water`);
      else assert.ok(wet <= 0.06, `${where}: ${(wet * 100).toFixed(0)}% of a dry tile under water`);
    }
  }
});

test('[decorations] Thalassa: the lagoon reaches the front edge in view of the camera; its lip (where the waterfall pours off) lies on the edge', () => {
  const az = THREE.MathUtils.degToRad(CONFIG.camera.azimuthDeg);
  const front = Math.atan2(Math.cos(az), Math.sin(az)); // direction of the camera from the island centre
  for (const island of onPlanet('thalassa')) {
    const [lake] = island.lakes;
    const where = `seed ${island.seed}`;
    assert.ok(lake?.spill?.length >= 2, `${where}: no lagoon reaching the edge`);
    const lip = lake.spill.map((i) => lake.points[i]);
    for (const [x, z] of lip) assert.ok(distToPolygonEdge(x, z, island.outline) <= 0.05, `${where}: a lip point off the edge`);
    // One run of points along the edge, as wide as a waterfall.
    const n = lake.points.length;
    lake.spill.forEach((i, k) => { if (k) assert.equal(i, (lake.spill[k - 1] + 1) % n, `${where}: the lip is not one piece`); });
    const width = Math.hypot(lip[0][0] - lip.at(-1)[0], lip[0][1] - lip.at(-1)[1]);
    assert.ok(width >= 0.8 && width <= 2.4, `${where}: lip ${width.toFixed(2)} tiles wide`);
    // The rest of the lagoon stays on the island, off the edge.
    const others = lake.points.filter((_, i) => !lake.spill.includes(i));
    assert.ok(others.some(([x, z]) => distToPolygonEdge(x, z, island.outline) > 0.5), `${where}: the lagoon is only a strip along the edge`);
    const mid = [(lip[0][0] + lip.at(-1)[0]) / 2, (lip[0][1] + lip.at(-1)[1]) / 2];
    let off = Math.abs(Math.atan2(mid[1], mid[0]) - front) % (2 * Math.PI);
    if (off > Math.PI) off = 2 * Math.PI - off;
    assert.ok(off <= 1.0, `${where}: the waterfall faces away from the camera (${THREE.MathUtils.radToDeg(off).toFixed(0)} deg)`);
  }
});

test('[decorations] Quartzia: crystal spires on the crystal hills, inside the island, never hiding a buildable tile (only on Quartzia)', () => {
  const az = THREE.MathUtils.degToRad(CONFIG.camera.azimuthDeg);
  const el = THREE.MathUtils.degToRad(CONFIG.camera.elevationDeg);
  const dir = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
  for (const island of islands) {
    if (island.planet !== 'quartzia') {
      assert.deepEqual(island.crystals, [], `${island.planet}: crystal spires`);
      continue;
    }
    const where = `seed ${island.seed}`;
    assert.ok(island.crystals.length >= 6, `${where}: only ${island.crystals.length} spires`);
    const terrain = makeTerrain(island);
    for (const c of island.crystals) {
      assert.ok(pointInPolygon(c.x, c.z, island.outline) && distToPolygonEdge(c.x, c.z, island.outline) > c.radius, `${where}: a spire over the edge`);
      // Its base at the lowest ground under it: sunk a little into a slope, never floating.
      const ground = terrain.height(c.x, c.z);
      assert.ok(c.y <= ground + 0.01 && c.y >= ground - 0.45, `${where}: a spire floating or buried`);
      assert.ok(c.lean <= 0.5 && c.height >= 0.5, `${where}: a spire lying down or too small`);
    }
    // Walk from every buildable tile towards the camera: no spire in the way.
    const axisPoints = island.crystals.flatMap((c) => [0.25, 0.5, 0.75, 1].map((f) => {
      const d = c.height * f;
      return { x: c.x + Math.sin(c.lean) * d * Math.cos(c.dir), y: c.y + Math.cos(c.lean) * d, z: c.z + Math.sin(c.lean) * d * Math.sin(c.dir), r: c.radius * (f === 1 ? 0.3 : 1) };
    }));
    for (const cell of island.cells.filter((k) => k.buildable)) {
      const [cx, cz] = cellCenter(island, cell.x, cell.z);
      for (let t = 0.2; t < 14; t += 0.1) {
        const [x, y, z] = [cx + dir[0] * t, 0.05 + dir[1] * t, cz + dir[2] * t];
        for (const p of axisPoints) assert.ok(!(Math.hypot(p.x - x, p.z - z) < p.r && y < p.y), `${where}: tile ${key(cell)} hidden by a spire`);
      }
    }
  }
});

test('[decorations] Pyros: lava rivers run down from the crater and stop before the tiles; glowing cracks stay off the tiles (only on Pyros)', () => {
  let rivers = 0;
  for (const island of islands) {
    if (island.planet !== 'pyros') {
      assert.deepEqual(island.lava, { rivers: [], cracks: [] }, `${island.planet}: lava`);
      continue;
    }
    const where = `seed ${island.seed}`;
    const terrain = makeTerrain(island);
    const volcano = island.mountains[0].peaks.reduce((a, b) => (b.height > a.height ? b : a));
    for (const river of island.lava.rivers) {
      rivers++;
      const [sx, sz] = river[0];
      assert.ok(Math.hypot(sx - volcano.x, sz - volcano.z) < volcano.radius * 0.4, `${where}: a river not from the crater`);
      const heights = river.map(([x, z]) => terrain.height(x, z));
      for (let i = 1; i < heights.length; i++) assert.ok(heights[i] <= heights[i - 1] + 0.03, `${where}: a river flows uphill`);
      for (const [x, z] of river) assert.ok(terrain.distToTiles(x, z) >= 0.4, `${where}: a river on the tiles`);
    }
    for (const crack of island.lava.cracks) {
      for (const [x, z] of crack) assert.ok(terrain.distToTiles(x, z) > 0.1 && terrain.height(x, z) === 0, `${where}: a crack on a tile or a slope`);
    }
  }
  assert.ok(rivers >= onPlanet('pyros').length, `only ${rivers} lava rivers on ${onPlanet('pyros').length} islands`);
});

test('[decorations] Luna: old crater marks on flat ground, inside the edge, apart from each other (only on Luna)', () => {
  for (const island of islands) {
    if (island.planet !== 'luna') {
      assert.deepEqual(island.craters, [], `${island.planet}: craters`);
      continue;
    }
    const terrain = makeTerrain(island);
    assert.ok(island.craters.length >= 5 && island.craters.length <= 11, `seed ${island.seed}: ${island.craters.length} craters`);
    island.craters.forEach((c, i) => {
      const reach = c.r * CRATER_FOOT;
      assert.ok(distToPolygonEdge(c.x, c.z, island.outline) >= reach && pointInPolygon(c.x, c.z, island.outline), `seed ${island.seed}: crater ${i} over the edge`);
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * 2 * Math.PI;
        assert.equal(terrain.height(c.x + reach * Math.cos(a), c.z + reach * Math.sin(a)), 0, `seed ${island.seed}: crater ${i} on a slope`);
      }
      for (const o of island.craters.slice(i + 1)) assert.ok(Math.hypot(c.x - o.x, c.z - o.z) >= (c.r + o.r) * CRATER_FOOT, `seed ${island.seed}: craters overlap`);
    });
  }
});

// =================================================================================
// PLANETS AND COLOURS
// =================================================================================

test('[planets] the planet changes the terrain, not the shape of the island', () => {
  for (const seed of [1, 2, 3]) {
    const [a, ...others] = PLANETS.map((p) => generateIsland(seed, { ...CONFIG.island, planet: p.id }));
    for (const other of others) {
      assert.deepEqual(other.outline, a.outline);
      assert.deepEqual(other.lobes, a.lobes);
    }
  }
  assert.throws(() => generateIsland(1, { ...CONFIG.island, planet: 'pluto' }), /Unknown planet/);
});

test('[planets] each planet has its own decorations: rocks, ice spikes with lakes, mushrooms, trees with a pond, moon rocks with craters, palm trees with a lagoon, snowy pines with a mirror lake, geodes with crystal spires, basalt with lava', () => {
  const count = (c, name) => c.group.getObjectByName(name).geometry.getAttribute('position').count;
  const [ares, ice, nyx, terra, luna, beach, north, quartz, fire] = ['ares', 'glacius', 'nyxara', 'terra', 'luna', 'thalassa', 'aurora', 'quartzia', 'pyros'].map((p) => meshes([1, p]));
  // Quartzia: crystal spires; Pyros: lava rivers and a lava pool; only there.
  assert.ok(quartz.group.getObjectByName('crystals') && fire.group.getObjectByName('lavaRivers') && count(fire, 'lakes') > 0);
  for (const other of [ares, ice, nyx, terra, luna, beach, north, fire]) assert.equal(other.group.getObjectByName('crystals'), undefined);
  for (const other of [ares, ice, nyx, terra, luna, beach, north, quartz]) assert.equal(other.group.getObjectByName('lavaRivers'), undefined);
  assert.notEqual(count(quartz, 'rocks') / 3 / quartz.island.rocks.length, 20);
  assert.notEqual(count(fire, 'rocks') / 3 / fire.island.rocks.length, 20);
  // Only Luna has crater marks on the ground; only Thalassa a waterfall.
  assert.ok(count(luna, 'craters') > 0);
  for (const other of [ares, ice, nyx, terra, beach, north, quartz, fire]) assert.equal(count(other, 'craters'), 0);
  assert.ok(beach.group.getObjectByName('waterfall'));
  for (const other of [ares, ice, nyx, terra, luna, north, quartz, fire]) assert.equal(other.group.getObjectByName('waterfall'), undefined);
  assert.ok(count(beach, 'lakes') > 0 && count(luna, 'lakes') === 0);
  assert.notEqual(count(luna, 'rocks') / 3 / luna.island.rocks.length, 20);
  assert.notEqual(count(beach, 'rocks') / 3 / beach.island.rocks.length, 20);
  // Aurora: snowy pines (other faces than Terra's trees), a lake mirroring the aurora.
  assert.ok(count(north, 'lakes') > 0);
  assert.notEqual(count(north, 'rocks') / 3 / north.island.rocks.length, 20);
  assert.ok(count(ice, 'lakes') > 0);
  assert.ok(count(terra, 'lakes') > 0);
  assert.equal(count(ares, 'lakes'), 0);
  // Same decoration spots, different shapes: 20 faces per rock, 5 per spike,
  // 24 per mushroom, 24 to 52 per tree (a few boulders among them).
  assert.ok(count(ares, 'rocks') / 3 / ares.island.rocks.length === 20);
  assert.notEqual(count(ice, 'rocks') / 3 / ice.island.rocks.length, 20);
  assert.notEqual(count(nyx, 'rocks') / 3 / nyx.island.rocks.length, 20);
  assert.notEqual(count(terra, 'rocks') / 3 / terra.island.rocks.length, 20);
});

test('[decorations] Terra: forests on the foothills, never up on the bare rock or the snow', () => {
  for (const island of onPlanet('terra')) {
    const slope = island.rocks.filter((r) => r.y > 0);
    assert.ok(slope.length >= 4, `seed ${island.seed}: only ${slope.length} trees on the mountains`);
    const top = Math.max(...island.mountains[0].peaks.map((p) => p.height));
    for (const tree of slope) assert.ok(tree.y <= top * 0.45, `seed ${island.seed}: a tree at height ${tree.y.toFixed(2)} (top ${top.toFixed(2)})`);
  }
});

test('[decorations] no tile plate is drawn on a lake (frozen or water)', () => {
  for (const c of MESH_CASES.map(meshes)) {
    const plates = triangles(c.group, 'tiles');
    for (const cell of c.island.cells.filter((k) => k.lake)) {
      const [cx, cz] = cellCenter(c.island, cell.x, cell.z);
      const on = plates.some((t) => t.every(([x, , z]) => Math.abs(x / S - cx) < 0.5 && Math.abs(z / S - cz) < 0.5));
      assert.ok(!on, `seed ${c.island.seed} (${c.island.planet}): a plate on the lake tile ${key(cell)}`);
    }
  }
});

test('[colours] the ground colour is close to the planet palette', () => {
  for (const c of MESH_CASES.map(meshes)) {
    const ground = averageColor(flatGround(c.group).flatMap((t) => t.color));
    const palette = averageColor(getLook(c.island.planet).palette.ground.map((h) => new THREE.Color(h)));
    const d = Math.hypot(ground.r - palette.r, ground.g - palette.g, ground.b - palette.b);
    assert.ok(d < 0.12, `seed ${c.island.seed} (${c.island.planet}): ground colour off by ${d.toFixed(2)}`);
  }
});

test('[colours] Nyxara violet is not too saturated', () => {
  for (const c of MESH_CASES.filter(([, p]) => p === 'nyxara').map(meshes)) {
    const ground = averageColor(flatGround(c.group).flatMap((t) => t.color));
    const { s } = ground.getHSL({}, THREE.SRGBColorSpace);
    assert.ok(s <= 0.45, `seed ${c.island.seed}: saturation ${s.toFixed(2)}`);
  }
});

test('[colours] the edge of the ground is darker than its centre', () => {
  for (const c of MESH_CASES.map(meshes)) {
    const poly = c.island.outline;
    const near = [];
    const far = [];
    for (const t of flatGround(c.group)) {
      t.forEach((p, i) => {
        const d = distToPolygonEdge(p[0] / S, p[2] / S, poly);
        if (d < 0.2) near.push(luminance(t.color[i]));
        if (d > 2) far.push(luminance(t.color[i]));
      });
    }
    const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
    assert.ok(mean(near) < mean(far), `seed ${c.island.seed} (${c.island.planet})`);
  }
});

test('[colours] the ground varies softly: colour blobs, not one flat colour, not noise', () => {
  // Brightness as seen on screen (sRGB).
  const bright = (c) => luminance(c.clone().convertLinearToSRGB());
  for (const c of MESH_CASES.map(meshes)) {
    const tris = flatGround(c.group).map((t) => t.color.map(bright));
    const all = tris.flat();
    const mean = all.reduce((a, b) => a + b, 0) / all.length;
    const std = Math.sqrt(all.reduce((a, b) => a + (b - mean) ** 2, 0) / all.length);
    // Planets with patches on purpose (Luna's dark seas, Aurora' snow on
    // dark tundra) vary more, still in soft blobs (checked just below).
    const most = getLook(c.island.planet).palette.patches ? 0.3 : 0.2;
    assert.ok(std / mean > 0.01 && std / mean < most, `seed ${c.island.seed} (${c.island.planet}): variation ${(std / mean).toFixed(3)}`);
    // Blobs: neighbouring points are closer than random points would be
    // (random noise gives a ratio of about 1.13).
    const neighbour = tris.reduce((a, [x, y, z]) => a + Math.abs(x - y) + Math.abs(y - z) + Math.abs(z - x), 0) / (tris.length * 3);
    assert.ok(neighbour / std < 1, `seed ${c.island.seed} (${c.island.planet}): colour looks like noise (${(neighbour / std).toFixed(2)})`);
  }
});

test('[colours] Glacius: snow covers the upper part of the mountains, not their foot', () => {
  for (const c of MESH_CASES.filter(([, p]) => p === 'glacius').map(meshes)) {
    const snow = new THREE.Color(getLook('glacius').palette.snow);
    const faces = mountainFaces(c.group);
    const top = Math.max(...faces.flatMap((t) => t.map((p) => p[1])));
    const snowy = faces.filter((t) => {
      const col = averageColor(t.color);
      return Math.hypot(col.r - snow.r, col.g - snow.g, col.b - snow.b) < 0.12;
    });
    assert.ok(snowy.length >= faces.length * 0.2, `seed ${c.island.seed}: only ${snowy.length}/${faces.length} snowy faces`);
    for (const t of snowy) assert.ok(Math.max(...t.map((p) => p[1])) >= top * 0.15, `seed ${c.island.seed}: snow at the foot`);
  }
});

test('[colours] Nyxara: moss covers the mesa tops, and only the mountains', () => {
  const green = (col) => col.g > col.r && col.g > col.b;
  for (const c of MESH_CASES.filter(([, p]) => p === 'nyxara').map(meshes)) {
    for (const t of flatGround(c.group)) assert.ok(!t.color.some(green), `seed ${c.island.seed}: moss on the flat ground`);
    const tops = mountainFaces(c.group).filter((t) => normalOf(t)[1] > 0.95 && Math.min(...t.map((p) => p[1])) > 0.8 * S);
    const mossy = tops.filter((t) => green(averageColor(t.color)));
    assert.ok(mossy.length >= tops.length * 0.4, `seed ${c.island.seed}: only ${mossy.length}/${tops.length} mossy top faces`);
  }
});

test('[colours] Terra: grassy foothills, bare rock above, snow only on the summits', () => {
  const green = (col) => col.g > col.r * 1.15 && col.g > col.b * 1.15;
  const snow = new THREE.Color(getLook('terra').palette.snow);
  const isSnow = (col) => Math.hypot(col.r - snow.r, col.g - snow.g, col.b - snow.b) < 0.15;
  for (const c of MESH_CASES.filter(([, p]) => p === 'terra').map(meshes)) {
    const faces = mountainFaces(c.group);
    const top = Math.max(...faces.flatMap((t) => t.map((p) => p[1])));
    const middle = (t) => (t[0][1] + t[1][1] + t[2][1]) / 3; // height of the face centre
    const grassy = faces.filter((t) => green(averageColor(t.color)));
    const snowy = faces.filter((t) => isSnow(averageColor(t.color)));
    const rocky = faces.filter((t) => !green(averageColor(t.color)) && !isSnow(averageColor(t.color)));
    assert.ok(grassy.length >= faces.length * 0.2, `seed ${c.island.seed}: only ${grassy.length}/${faces.length} grassy faces`);
    assert.ok(rocky.length >= faces.length * 0.2, `seed ${c.island.seed}: only ${rocky.length}/${faces.length} bare rock faces`);
    assert.ok(snowy.length > 0, `seed ${c.island.seed}: no snow on the summits`);
    for (const t of grassy) assert.ok(middle(t) <= top * 0.5, `seed ${c.island.seed}: grass near the summit`);
    for (const t of snowy) assert.ok(middle(t) >= top * 0.5, `seed ${c.island.seed}: snow low on the mountain`);
  }
});

test('[colours] Terra: green ground, mud-coloured underside', () => {
  for (const c of MESH_CASES.filter(([, p]) => p === 'terra').map(meshes)) {
    const ground = hueOf(averageColor(flatGround(c.group).flatMap((t) => t.color)));
    assert.ok(ground >= 75 && ground <= 135, `seed ${c.island.seed}: ground hue ${ground.toFixed(0)}, not green`);
    // Under the grass lip (the top cell), the cliff is earth: brown, never green.
    const cliff = triangles(c.group, 'body').filter((t) => Math.max(...t.map((p) => p[1])) < -1.0 * S);
    const mud = hueOf(averageColor(cliff.flatMap((t) => t.color)));
    assert.ok(mud >= 15 && mud <= 45, `seed ${c.island.seed}: underside hue ${mud.toFixed(0)}, not mud`);
    const greenFaces = cliff.filter((t) => { const col = averageColor(t.color); return col.g > col.r; });
    assert.equal(greenFaces.length, 0, `seed ${c.island.seed}: ${greenFaces.length} green faces deep in the cliff`);
  }
});

test('[colours] glow and background gradient match the planet colour (its ground, or its theme colour)', () => {
  for (const [id, look] of Object.entries(PLANET_LOOKS)) {
    // The planet's colour: its ground, or its theme when it is known by another
    // colour (Thalassa: white sand, but a turquoise world).
    const theme = look.palette.theme ? [look.palette.theme] : look.palette.ground;
    const ground = hueOf(averageColor(theme.map((h) => new THREE.Color(h))));
    const glow = hueOf(new THREE.Color(look.lights.glow));
    const background = hueOf(new THREE.Color(look.background.match(/#[0-9a-f]{6}/i)[0]));
    assert.ok(hueDistance(glow, ground) <= 45, `${id}: glow hue ${glow.toFixed(0)} vs ground ${ground.toFixed(0)}`);
    assert.ok(hueDistance(background, ground) <= 45, `${id}: background hue ${background.toFixed(0)} vs ground ${ground.toFixed(0)}`);
  }
});

// =================================================================================
// MESHES
// =================================================================================

test('[mesh] ground and body are joined: every point of the ground edge is on the body', () => {
  for (const c of MESH_CASES.map(meshes)) {
    const keyOf = (p) => p.map((v) => v.toFixed(4)).join(',');
    const bodyPoints = new Set(triangles(c.group, 'body').flat().map(keyOf));
    const count = new Map();
    for (const t of triangles(c.group, 'ground')) {
      for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) {
        const k = [keyOf(a), keyOf(b)].sort().join('|');
        count.set(k, (count.get(k) ?? 0) + 1);
      }
    }
    const border = [...count].filter(([, n]) => n === 1).flatMap(([k]) => k.split('|'));
    assert.ok(border.length > 20);
    for (const p of border) assert.ok(bodyPoints.has(p), `seed ${c.island.seed}: gap at ${p}`);
    assert.ok([...count.values()].every((n) => n <= 2), `seed ${c.island.seed}: overlapping ground triangles`);
  }
});

test('[mesh] the ground has no hole, faces up, and is perfectly flat on every tile', () => {
  for (const c of MESH_CASES.map(meshes)) {
    const squares = c.island.cells.map((cell) => cellCenter(c.island, cell.x, cell.z));
    for (const t of triangles(c.group, 'ground')) {
      assert.ok(normalOf(t)[1] > 0, `seed ${c.island.seed}: ground face upside down`);
      for (const [x, y, z] of t) {
        if (squares.some(([cx, cz]) => Math.abs(x / S - cx) <= 0.5 && Math.abs(z / S - cz) <= 0.5)) assert.equal(y, 0);
      }
    }
  }
});

test('[mesh] body faces point outwards (none hidden by mistake)', () => {
  for (const c of MESH_CASES.map(meshes)) {
    for (const t of triangles(c.group, 'body')) {
      const n = normalOf(t);
      const cx = t[0][0] + t[1][0] + t[2][0];
      const cz = t[0][2] + t[1][2] + t[2][2];
      const r = Math.hypot(cx, cz) || 1;
      assert.ok(Math.abs(n[1]) > 0.9 || (n[0] * cx + n[2] * cz) / r > -0.1, `seed ${c.island.seed}: body face inwards`);
    }
  }
});

test('[mesh] face sizes per part: low-poly, none huge, mountains finer than the cliff', () => {
  for (const c of MESH_CASES.map(meshes)) {
    const body = edgeLengths(triangles(c.group, 'body'));
    const ground = edgeLengths(flatGround(c.group));
    const mountain = edgeLengths(mountainFaces(c.group));
    assert.ok(median(body) >= 0.4 && median(body) <= 1.5, `seed ${c.island.seed}: body median ${median(body).toFixed(2)}`);
    assert.ok(median(ground) >= 0.4 && median(ground) <= 1.5, `seed ${c.island.seed}: ground median ${median(ground).toFixed(2)}`);
    assert.ok(Math.max(...body, ...ground) <= 3.5, `seed ${c.island.seed}: a huge face`);
    assert.ok(median(mountain) < median(body), `seed ${c.island.seed}: mountains not finer than the cliff`);
  }
});

test('[mesh] tiles: see-through plates, each a little lighter or darker than the tile colour', () => {
  for (const c of MESH_CASES.map(meshes)) {
    const tiles = c.group.getObjectByName('tiles');
    assert.ok(tiles.material.transparent && tiles.material.opacity <= 0.16, `opacity ${tiles.material.opacity}`);
    const base = luminance(new THREE.Color(getLook(c.island.planet).palette.tile));
    // One colour per tile (6 corners each).
    const shades = triangles(c.group, 'tiles').filter((_, i) => i % 2 === 0).map((t) => luminance(t.color[0]) / base);
    const mean = shades.reduce((a, b) => a + b, 0) / shades.length;
    const std = Math.sqrt(shades.reduce((a, b) => a + (b - mean) ** 2, 0) / shades.length);
    assert.ok(Math.abs(mean - 1) < 0.1, `seed ${c.island.seed} (${c.island.planet}): tiles ${(mean * 100).toFixed(0)}% of the tile colour on average`);
    assert.ok(std > 0.04 && std < 0.25, `seed ${c.island.seed} (${c.island.planet}): variation ${std.toFixed(3)}`);
    assert.ok(shades.every((v) => v > 0.6 && v < 1.4), `seed ${c.island.seed} (${c.island.planet}): a tile far off the tile colour`);
  }
});

test('[mesh] fewer than 20000 triangles per island', () => {
  for (const c of MESH_CASES.map(meshes)) {
    let n = 0;
    c.group.traverse((o) => { if (o.isMesh) n += o.geometry.getAttribute('position').count / 3; });
    assert.ok(n < 20000, `seed ${c.island.seed} (${c.island.planet}): ${n} triangles`);
  }
});

test('[mesh] the same island always gives the same meshes (shape and colours)', () => {
  const dump = () => {
    const { group } = buildIslandMeshes(generateIsland(9, { ...CONFIG.island, planet: 'nyxara' }), { cellSize: S });
    const out = [];
    group.traverse((o) => { if (o.isMesh) out.push([...o.geometry.getAttribute('position').array], [...(o.geometry.getAttribute('color')?.array ?? [])]); });
    return out;
  };
  assert.deepEqual(dump(), dump());
});

test('[mesh] generating an island and its meshes takes less than 1.5 s', () => {
  const start = Date.now();
  for (const seed of [101, 102, 103]) buildIslandMeshes(generateIsland(seed, CONFIG.island), { cellSize: S });
  const ms = (Date.now() - start) / 3;
  assert.ok(ms < 1500, `${ms.toFixed(0)} ms per island`);
});

// =================================================================================
// DISPLAY (what the camera shows in the frame)
// =================================================================================

test('[display] camera angle: default 25 deg, between the slider limits', () => {
  const { elevationDeg, minDeg, maxDeg } = CONFIG.camera;
  assert.equal(elevationDeg, 25);
  assert.ok(minDeg < elevationDeg && elevationDeg < maxDeg && minDeg > 0 && maxDeg < 90);
});

test('[display] nothing of the island is outside the frame, for any camera angle', () => {
  const { width, height, marginPx } = CONFIG.frame;
  for (const c of MESH_CASES.map(meshes)) {
    const points = collectPoints([c.group], headroomPoints(c.island, CONFIG));
    for (const angle of [CONFIG.camera.minDeg, CONFIG.camera.elevationDeg, 35, CONFIG.camera.maxDeg]) {
      for (const p of toPixels(points, fittedCamera(c.island, c.group, angle))) {
        assert.ok(p.x >= marginPx - 0.01 && p.x <= width - marginPx + 0.01, `seed ${c.island.seed}, ${angle} deg: x = ${p.x}`);
        assert.ok(p.y >= marginPx - 0.01 && p.y <= height - marginPx + 0.01, `seed ${c.island.seed}, ${angle} deg: y = ${p.y}`);
        assert.ok(p.z > -1 && p.z < 1, `seed ${c.island.seed}: cut by the camera near/far planes`);
      }
    }
  }
});

test('[display] moving the camera a little (the sway, dragging the view) never pushes anything out of the frame', () => {
  const { width, height } = CONFIG.frame;
  const { drag } = CONFIG.camera;
  for (const c of MESH_CASES.map(meshes)) {
    const points = collectPoints([c.group], headroomPoints(c.island, CONFIG));
    const outline = outlinePoints(points);
    for (const angle of [CONFIG.camera.minDeg, CONFIG.camera.elevationDeg, CONFIG.camera.maxDeg]) {
      const camera = createIsoCamera(CONFIG, angle);
      const zoom = fitCone(camera, CONFIG, points, outline, angle);
      // Anywhere in the cone, centred on the outline like the app does.
      for (const [az, el] of [[-1, -1], [-1, 1], [1, -1], [1, 1], [0.5, 0], [0, -0.5], [-0.3, 0.7]]) {
        setCameraAngle(camera, CONFIG, angle + el * drag.elevationDeg, az * drag.azimuthDeg);
        fitCameraToPoints(camera, outline, CONFIG, zoom);
        for (const p of toPixels(points, camera)) {
          assert.ok(p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height, `seed ${c.island.seed}, ${angle} deg, moved ${az}, ${el}: a point at ${p.x.toFixed(0)}, ${p.y.toFixed(0)}`);
        }
      }
    }
  }
});

test('[display] the island fills the frame and is centred', () => {
  const { width, height, marginPx } = CONFIG.frame;
  for (const c of MESH_CASES.map(meshes)) {
    const camera = fittedCamera(c.island, c.group);
    const box = pixelBox(toPixels(collectPoints([c.group]), camera));
    const used = Math.max((box.maxX - box.minX) / (width - 2 * marginPx), (box.maxY - box.minY) / (height - 2 * marginPx));
    assert.ok(used >= 0.85, `seed ${c.island.seed}: the island uses only ${(used * 100).toFixed(0)}% of the frame`);
    const all = pixelBox(toPixels(collectPoints([c.group], headroomPoints(c.island, CONFIG)), camera));
    assert.ok(Math.abs((all.minX + all.maxX) / 2 - width / 2) < 1 && Math.abs((all.minY + all.maxY) / 2 - height / 2) < 1, `seed ${c.island.seed}: not centred`);
  }
});

test('[display] on screen, the island is wider than tall, but not a thin slice (ratio 1 to 2.2)', () => {
  for (const c of MESH_CASES.map(meshes)) {
    const box = pixelBox(toPixels(collectPoints([c.group]), fittedCamera(c.island, c.group)));
    const ratio = (box.maxX - box.minX) / (box.maxY - box.minY);
    assert.ok(ratio >= 1 && ratio <= 2.2, `seed ${c.island.seed} (${c.island.planet}): width/height = ${ratio.toFixed(2)}`);
  }
});

// =================================================================================
// ATMOSPHERE (effect settings, clouds)
// =================================================================================

test('[atmosphere] every planet: bloom strength and radius, a few particles rising above the peaks, no halo; clouds and aurora where they belong', () => {
  for (const [id, look] of Object.entries(PLANET_LOOKS)) {
    const fx = look.effects;
    assert.equal(fx.halo, undefined, `${id}: the atmosphere halo was removed`);
    assert.ok(fx.bloom.strength > 0 && fx.bloom.strength <= 1, `${id}: bloom strength ${fx.bloom.strength}`);
    assert.ok(fx.bloom.radius >= 0 && fx.bloom.radius <= 1, `${id}: bloom radius ${fx.bloom.radius}`);
    assert.ok(fx.particles.count > 0 && fx.particles.count <= 60, `${id}: ${fx.particles.count} particles`);
    assert.ok(fx.particles.above >= 1, `${id}: particles must start above the highest point`);
  }
  // Nyxara's small bright mushroom caps: a wide, soft bloom, not a tight hot spot.
  assert.ok(PLANET_LOOKS.nyxara.effects.bloom.radius >= 0.8);
  // The aurora: Aurora only, in the upper part of the sky, glowing (green at its edge).
  assert.deepEqual(Object.keys(PLANET_LOOKS).filter((id) => PLANET_LOOKS[id].sky?.aurora), ['aurora']);
  const { aurora } = PLANET_LOOKS.aurora.sky;
  assert.ok(aurora.height[0] >= 0.5 && aurora.height[1] <= 1, 'the aurora hangs in the upper half of the frame');
  assert.ok(aurora.strength > 0 && aurora.strength <= 1);
  // Clouds: Terra, and small ones on Thalassa.
  assert.deepEqual(Object.keys(PLANET_LOOKS).filter((id) => PLANET_LOOKS[id].effects.clouds).sort(), ['terra', 'thalassa']);
  const size = (id) => PLANET_LOOKS[id].effects.clouds.size ?? CLOUD_LAYOUT.size;
  assert.ok(size('thalassa')[1] < size('terra')[0], 'Thalassa clouds are smaller than Terra clouds');
});

// The planets with clouds (Terra, Thalassa).
const CLOUDY = Object.keys(PLANET_LOOKS).filter((id) => PLANET_LOOKS[id].effects.clouds);

// A planet's clouds over time, for a fitted camera: world vertices of each cloud.
function cloudFrames(seed, angle, times, planet = 'terra') {
  const island = generateIsland(seed, { ...CONFIG.island, planet });
  const { group } = buildIslandMeshes(island, { cellSize: S });
  const camera = fittedCamera(island, group, angle);
  const islandPoints = collectPoints([group], headroomPoints(island, CONFIG));
  const box = new THREE.Box3().setFromPoints(islandPoints);
  const clouds = buildClouds(getLook(planet).effects.clouds, box, seed);
  const frames = times.map((t) => {
    clouds.update(t, camera);
    clouds.group.updateMatrixWorld(true);
    return clouds.clouds.map((c) => ({ centre: c.mesh.position.clone(), points: collectPoints([c.mesh.children[0]]) }));
  });
  return { island, group, camera, islandPoints, frames };
}

test('[atmosphere] clouds (Terra, Thalassa) drift slowly with the wind (left-behind to right-ahead) and only wrap around off screen', () => {
  for (const planet of CLOUDY) cloudsDrift(planet);
});

function cloudsDrift(planet) {
  const { width } = CONFIG.frame;
  const times = Array.from({ length: 400 }, (_, i) => i); // one per second
  const { camera, frames } = cloudFrames(1, CONFIG.camera.elevationDeg, times, planet);
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const back = new THREE.Vector3();
  camera.matrixWorld.extractBasis(right, up, back);
  const toViewer = new THREE.Vector3(back.x, 0, back.z).normalize();
  for (let k = 0; k < frames[0].length; k++) {
    let crossing = 0;
    for (let i = 1; i < frames.length; i++) {
      const before = pixelBox(toPixels(frames[i - 1][k].points, camera));
      const after = pixelBox(toPixels(frames[i][k].points, camera));
      const step = after.minX - before.minX;
      if (step < 0) {
        // Wrapped: it left fully on the right and comes back fully from the left.
        assert.ok(before.minX >= width - 0.5 && after.maxX <= 0.5, `cloud ${k} popped at ${i} s`);
        continue;
      }
      assert.ok(step < width / 60, `cloud ${k}: too fast (${step.toFixed(1)} px per second)`);
      crossing += step;
      // The wind: mostly to the right of the screen, a little towards the viewer.
      const move = frames[i][k].centre.clone().sub(frames[i - 1][k].centre).normalize();
      assert.ok(Math.abs(move.y) < 1e-6, `cloud ${k} changes height`);
      assert.ok(move.dot(right) > 0.85 && move.dot(toViewer) > 0.2 && move.dot(toViewer) < 0.6, `cloud ${k}: wrong wind direction`);
    }
    assert.ok(crossing > width * 0.5, `${planet}: cloud ${k} barely moves`);
  }
}

test('[atmosphere] clouds (Terra, Thalassa) float above the island: nothing can hide them, at any camera angle', () => {
  for (const planet of CLOUDY) cloudsAbove(planet);
});

function cloudsAbove(planet) {
  const { height } = CONFIG.frame;
  for (const angle of [CONFIG.camera.minDeg, CONFIG.camera.elevationDeg, 34, CONFIG.camera.maxDeg]) {
    const times = Array.from({ length: 40 }, (_, i) => i * 10);
    const { camera, islandPoints, frames } = cloudFrames(2, angle, times, planet);
    const top = Math.max(...islandPoints.map((p) => p.y));
    for (const frame of frames) {
      for (const cloud of frame) {
        const lowest = Math.min(...cloud.points.map((p) => p.y));
        assert.ok(lowest > top, `${planet}, ${angle} deg: a cloud dips to ${lowest.toFixed(2)}, the island reaches ${top.toFixed(2)}`);
        // When on screen, in the upper part of the frame (the sky).
        const box = pixelBox(toPixels(cloud.points, camera));
        if (box.maxX > 0 && box.minX < CONFIG.frame.width) {
          assert.ok((box.minY + box.maxY) / 2 < height * 0.5, `${planet}, ${angle} deg: a cloud in the lower half of the frame`);
        }
      }
    }
  }
  const { opacity } = getLook(planet).effects.clouds;
  assert.ok(opacity >= 0.8 && opacity <= 0.9, `${planet}: clouds ${opacity * 100}% opaque, 80-90% wanted`);
}

// =================================================================================
// LIGHTING
// =================================================================================

test('[lighting] the presets exist and the glow shader patch still applies to three.js', () => {
  assert.deepEqual(LIGHTING_PRESETS.map((p) => p.id), ['flat', 'soft', 'glow']);
  assert.ok(LIGHTING_PRESETS.some((p) => p.id === CONFIG.defaultLighting));
  for (const look of Object.values(PLANET_LOOKS)) {
    for (const field of ['sky', 'ground', 'hemi', 'sun', 'sunIntensity', 'rim', 'rimIntensity', 'glow', 'bounce']) {
      assert.ok(look.lights[field] !== undefined, `missing light setting ${field}`);
    }
  }
  // The patch edits the three.js shader source: if three.js changes, it must still find its marks.
  const material = new THREE.MeshStandardMaterial();
  patchMaterial(material);
  const shader = { uniforms: {}, fragmentShader: THREE.ShaderLib.standard.fragmentShader, vertexShader: THREE.ShaderLib.standard.vertexShader };
  material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /uniform float glowStrength;/);
  assert.match(shader.fragmentShader, /edgeGlow = glowColor/);
  assert.match(shader.vertexShader, /vGlow = glow;/);
});

// =================================================================================
// BASE (seeds; buildings: tests/progression.test.js)
// =================================================================================

test('[base] "Use this seed" off gives a new random seed each time', () => {
  assert.equal(chooseSeed(true, '123', Math.random), 123);
  const seeds = new Set(Array.from({ length: 20 }, () => chooseSeed(false, '123', Math.random)));
  assert.ok(seeds.size >= 19, 'random seeds repeat');
  for (const s of seeds) assert.ok(Number.isInteger(s) && s >= 0 && s < 1_000_000);
});

// =================================================================================
// NIGHTS, CREW LOOKS, TRAILS (day and night, the crew, the trails on the ground)
// =================================================================================

// Hue (degrees), saturation and lightness of a colour (as written: sRGB).
const hslOf = (hex) => {
  const c = new THREE.Color();
  c.setHex(typeof hex === 'string' ? parseInt(hex.slice(1), 16) : hex, THREE.SRGBColorSpace);
  const out = {};
  c.getHSL(out, THREE.SRGBColorSpace);
  return { h: out.h * 360, s: out.s, l: out.l };
};

test('[night] a night look only where day and night turn (Terra, Ares Prime, Nyxara, Glacius, Quartzia); Luna, Thalassa, Pyros and Aurora keep the look they always had', () => {
  const cycle = PLANETS.filter((p) => p.day.cycle).map((p) => p.id);
  assert.deepEqual(cycle, ['terra', 'ares', 'nyxara', 'glacius', 'quartzia']);
  for (const p of PLANETS) {
    if (!p.day.cycle) assert.equal(PLANET_LOOKS[p.id].night, undefined, `${p.id}: a night look, but no night`);
  }
  assert.equal(getPlanet('aurora').day.light, 0, 'Aurora: always its polar night');
  for (const id of ['luna', 'thalassa', 'pyros']) assert.equal(getPlanet(id).day.light, 1, `${id}: always day`);
});

test('[night] soft nights: the sky, the moon and the glow of the edges not too saturated, the sky dark but not black (Terra and Quartzia keep their first, deeper blue night)', () => {
  const kept = ['terra', 'quartzia'];
  for (const p of PLANETS.filter((q) => q.day.cycle && !kept.includes(q.id))) {
    const night = { ...NIGHT, ...PLANET_LOOKS[p.id].night };
    const sky = hslOf(night.sky);
    assert.ok(sky.s <= 0.4, `${p.id}: night sky saturation ${sky.s.toFixed(2)}`);
    assert.ok(sky.l >= 0.12 && sky.l <= 0.35, `${p.id}: night sky lightness ${sky.l.toFixed(2)}`);
    assert.ok(hslOf(night.moon).s <= 0.6, `${p.id}: moonlight saturation ${hslOf(night.moon).s.toFixed(2)}`);
    assert.ok(hslOf(night.glow).s <= 0.45, `${p.id}: edge glow saturation ${hslOf(night.glow).s.toFixed(2)}`);
    // Moonlight: dimmer than the sun, and the edges glow less at night.
    assert.ok(night.sun > 0 && night.sun <= 0.3, `${p.id}: moonlight ${night.sun}`);
    assert.ok((night.edges ?? 1) <= 1 && night.rim <= 0.5, `${p.id}: edges too bright at night`);
  }
  for (const id of kept) assert.ok(PLANET_LOOKS[id].night, `${id}: its night is kept`);
});

test('[night] the base lights are not too concentrated at night: the more they shine by day, the less they gain at night (all of it on Terra, none where they shine fully)', () => {
  const level = (id) => PLANET_LOOKS[id].buildings.lightLevel;
  assert.equal(nightBoost(level('terra')), 1);
  assert.equal(nightBoost(1), 0);
  const order = Object.keys(PLANET_LOOKS).sort((a, b) => level(a) - level(b));
  for (let i = 1; i < order.length; i++) assert.ok(nightBoost(level(order[i])) <= nightBoost(level(order[i - 1])) + 1e-12, `${order[i]} gains more than ${order[i - 1]}`);
  for (const [id, look] of Object.entries(PLANET_LOOKS)) {
    const boost = look.night?.boost ?? nightBoost(look.buildings.lightLevel);
    assert.ok(boost >= 0 && boost <= 1, `${id}: night boost ${boost}`);
    // The brightest bases (their lights at 0.8 or more) gain at most a third.
    if (look.buildings.lightLevel >= 0.8) assert.ok(boost <= 0.35, `${id}: night boost ${boost.toFixed(2)} on bright lights`);
  }
});

test('[crew] the crew on each planet: a suit (white, orange or dark), helmet lamps never orange (cold white, blue, green, pink; red on Pyros), names in a light colour that reads on the ground', () => {
  for (const [id, look] of Object.entries(PLANET_LOOKS)) {
    assert.ok(['white', 'orange', 'dark'].includes(look.crew.suit), `${id}: suit ${look.crew.suit}`);
    const lamp = hslOf(look.crew.lamp);
    assert.ok(lamp.h < 15 || lamp.h > 50 || lamp.s < 0.15, `${id}: helmet lamps orange (hue ${lamp.h.toFixed(0)})`);
    const name = hslOf(look.crew.name);
    assert.ok(name.l >= 0.7, `${id}: names too dark (lightness ${name.l.toFixed(2)})`);
  }
  assert.deepEqual(Object.fromEntries(Object.entries(PLANET_LOOKS).map(([id, l]) => [id, l.crew.suit])), {
    ares: 'white', glacius: 'orange', nyxara: 'dark', terra: 'white', luna: 'white', thalassa: 'dark', quartzia: 'white', pyros: 'orange', aurora: 'dark',
  });
});

test('[trails] trails look trodden into the ground: a floor darker than the ground, a far bank darker still, a light near lip; lying on the ground, along the crew\'s ways', () => {
  for (const planet of ROUTE) {
    const base = startBase({ seed: 2, planet, island: CONFIG.island });
    for (const key of bestPath(startBase({ seed: 2, planet, island: CONFIG.island }))) { build(base, key); wakeAll(base); syncCrew(base); }
    const trails = trailsOf(base, crewWays(base));
    const { palette } = getLook(planet);
    const group = buildTrails(trails, { island: base.island, cellSize: S, palette });
    const part = (name) => group.getObjectByName(`trails-${name}`);
    for (const name of ['floor', 'bank', 'lip']) assert.ok(part(name), `${planet}: no ${name}`);
    // Brightness (linear) of each part, against the ground.
    const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    const ground = lum(new THREE.Color(palette.ground[0]));
    const [floor, bank, lip] = ['floor', 'bank', 'lip'].map((n) => lum(part(n).material.color));
    assert.ok(floor < ground * 0.7, `${planet}: the trail is not darker than the ground`);
    assert.ok(bank < floor, `${planet}: the far bank is not darker than the floor`);
    assert.ok(lip > ground, `${planet}: the near lip is not lighter than the ground`);
    // On the ground (just above the tile plates), near the trail's points.
    const half = base.island.gridSize / 2;
    // Every stretch of every trail (world units), and how far a point is from the nearest.
    const segments = trails.flatMap((t) => t.points.slice(1).map((p, i) => [t.points[i], p].map(([x, z]) => [(x - half) * S, (z - half) * S])));
    const distTo = (x, z) => Math.min(...segments.map(([[ax, az], [bx, bz]]) => {
      const l2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
      const k = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2));
      return Math.hypot(x - (ax + (bx - ax) * k), z - (az + (bz - az) * k));
    }));
    // (Half its width with the lip, its wave, the curve rounding a corner: under half a tile.)
    const most = 0.9;
    for (const name of ['floor', 'bank', 'lip']) {
      const pos = part(name).geometry.getAttribute('position');
      assert.ok(pos.count > 0, `${planet}: ${name} empty`);
      for (let i = 0; i < pos.count; i += 7) {
        assert.ok(Math.abs(pos.getY(i) - TRAIL.height) < 1e-6, `${planet}: ${name} off the ground`);
        const near = distTo(pos.getX(i), pos.getZ(i));
        assert.ok(near <= most, `${planet}: ${name} ${near.toFixed(2)} away from its trail`);
      }
    }
  }
});
