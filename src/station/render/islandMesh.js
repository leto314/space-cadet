// Builds the island meshes from the island state:
// - body:   one solid from the ground edge down to the tip, sampled on rings
//           from islandRadius() (core + half-sphere lobes), so it has no gaps;
// - ground: the flat top and the mountains, one triangulated surface that
//           shares its border with the body;
// - rocks and the tile grid.
// Low-poly look: flat shading, large faces (sizes in MESH_SPACING).
//
// three.js is imported as 'three', as everywhere: the browser finds it through
// the import map (index.html), Node through platform/node.js (the tests).

import * as THREE from 'three';
import { cellCenter, makeTerrain, islandRadius } from '../engine/island.js';
import { getPlanet } from '../engine/planets.js';
import { valueNoise2D } from '../engine/noise.js';
import { deriveSeed } from '../engine/rng.js';
import { distToPolygonEdge, polygonRadiusAt } from '../engine/geometry.js';
import { CRATER_FOOT } from '../engine/islandCraters.js';
import { CRATER_RIM, VOLCANO } from '../engine/islandMountains.js';
import { glowOnlyUniform } from './lighting.js';
import { getLook } from './planetLooks.js';
import { CONFIG } from '../config.js';
import { frameTime } from './frameTime.js';

const TAU = Math.PI * 2;

// Colours per planet: render/planetLooks.js.
export const ISLAND_PALETTE = getLook('ares').palette;

// Approximate size of the faces, in cells (1 = one tile). Bigger = less detailed.
export const MESH_SPACING = {
  edge: 0.7, // between points along the ground edge
  cliff: 0.8, // between points on the rings under it
  ringStep: 0.6, // between two rings (vertically)
  ground: 1.0, // flat ground (only carries the colour blobs)
  mountain: 0.38, // mountain slopes: more faces, so they look rounder
  // Finer for some mountain styles: crater rings need more faces to read.
  styles: { crater: 0.28, stack: 0.26, volcano: 0.33 },
};

const BEVEL = { inset: 0.1, drop: 0.22 }; // small chamfer along the ground edge

// --- Deterministic hashing (same input, same "random" value) ---------------

function hash(salt, ...values) {
  let h = (salt >>> 0) ^ 0x9e3779b9;
  for (const v of values) {
    h = Math.imul(h ^ Math.round(v * 1e4), 0x85ebca6b);
    h ^= h >>> 13;
  }
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// --- Mesh builder ----------------------------------------------------------

// Triangles with their colours: colorFor(a, b, c) returns one colour for the
// face, or three (one per corner, blended across the face). A colour can carry
// a `glow` amount (0..1): how much that part shines and feeds the bloom
// (snow tops, lake ice, ice spikes, mushroom caps; see render/lighting.js).
export function glowing(color, amount) {
  color.glow = amount;
  return color;
}

class FlatMesh {
  constructor() {
    this.positions = [];
    this.colors = [];
    this.glow = [];
  }

  tri(a, b, c, colorFor) {
    const color = colorFor(a, b, c);
    const colors = Array.isArray(color) ? color : [color, color, color];
    this.positions.push(...a, ...b, ...c);
    for (const k of colors) {
      this.colors.push(k.r, k.g, k.b);
      this.glow.push(k.glow ?? 0);
    }
  }

  build(material) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    if (this.glow.some((g) => g > 0)) geometry.setAttribute('glow', new THREE.Float32BufferAttribute(this.glow, 1));
    geometry.computeVertexNormals(); // not indexed: one normal per face = flat shading
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
}

function faceNormal(a, b, c) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const l = Math.hypot(...n) || 1;
  return n.map((x) => x / l);
}

const centroid = (a, b, c) => [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];

function gradient(list, t) {
  const x = Math.min(1, Math.max(0, t)) * (list.length - 1);
  const i = Math.min(list.length - 2, Math.floor(x));
  return new THREE.Color(list[i]).lerp(new THREE.Color(list[i + 1]), x - i);
}

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Joins two rings of points around the vertical axis with triangles. The
// rings can have different numbers of points (a ring of one point is a tip).
// Every triangle is turned to face away from the axis.
function stitch(mesh, ringA, ringB, colorFor) {
  const emit = (a, b, c) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const nz = ux * vy - uy * vx;
    const mx = (a[0] + b[0] + c[0]) / 3;
    const mz = (a[2] + b[2] + c[2]) / 3;
    if (nx * mx + nz * mz < 0) mesh.tri(a, c, b, colorFor);
    else mesh.tri(a, b, c, colorFor);
  };
  const sortRing = (ring) => ring.map((p) => ({ p, a: Math.atan2(p[2], p[0]) })).sort((x, y) => x.a - y.a);
  if (ringA.length === 1 || ringB.length === 1) {
    const [ring, tip] = ringA.length === 1 ? [ringB, ringA[0]] : [ringA, ringB[0]];
    const r = sortRing(ring);
    for (let i = 0; i < r.length; i++) emit(r[i].p, tip, r[(i + 1) % r.length].p);
    return;
  }
  const up = sortRing(ringA);
  const lo = sortRing(ringB);
  const n = up.length;
  const m = lo.length;
  const ua = (k) => up[k % n].a + TAU * Math.floor(k / n);
  const la = (k) => lo[k % m].a + TAU * Math.floor(k / m);
  let i = 0;
  let j = 0;
  while (la(j + 1) < ua(0)) j++;
  const jEnd = j + m;
  while (i < n || j < jEnd) {
    const a = up[i % n].p;
    const b = lo[j % m].p;
    if (j >= jEnd || (i < n && ua(i + 1) <= la(j + 1))) {
      emit(a, b, up[(i + 1) % n].p);
      i++;
    } else {
      emit(a, b, lo[(j + 1) % m].p);
      j++;
    }
  }
}

// --- Body --------------------------------------------------------------------

// Points of a ring at height y, about `spacing` apart, on the body surface.
function ring(island, y, spacing, salt, { inset = 0, jitterR = 0.04, jitterY = 0, half = false } = {}) {
  let perimeter = 0;
  for (let k = 0; k < 48; k++) perimeter += (islandRadius(island, (k / 48) * TAU, y) * TAU) / 48;
  const n = Math.max(5, Math.round(perimeter / spacing));
  const points = [];
  for (let i = 0; i < n; i++) {
    const t = ((i + (half ? 0.5 : 0) + (hash(salt, i, 1) - 0.5) * 0.5) / n) * TAU;
    const r = (islandRadius(island, t, y) - inset) * (1 + (hash(salt, i, 2) - 0.5) * 2 * jitterR);
    const yy = y + (hash(salt, i, 3) - 0.5) * 2 * jitterY;
    points.push([r * Math.cos(t), yy, r * Math.sin(t)]);
  }
  return points;
}

// The edge of the ground (cell units, [x, height, z]), shared by body and ground.
function groundEdge(island, terrain) {
  return ring(island, 0, MESH_SPACING.edge, island.seed + 1, { inset: BEVEL.inset, jitterR: 0.012 })
    .map(([x, , z]) => [x, terrain.height(x, z), z]);
}

function buildBody(island, edge, s, palette) {
  const mesh = new FlatMesh();
  const depth = island.depth;
  const rings = [edge];
  rings.push(ring(island, -BEVEL.drop, MESH_SPACING.edge, island.seed + 2, { jitterR: 0.02, half: true }));
  const count = Math.max(4, Math.round(depth / MESH_SPACING.ringStep));
  for (let j = 1; j < count; j++) {
    const y = -depth * (j / count);
    if (y > -BEVEL.drop - 0.3) continue;
    rings.push(ring(island, y, MESH_SPACING.cliff, island.seed + 10 + j, {
      jitterR: 0.05, jitterY: (depth / count) * 0.38, half: j % 2 === 1,
    }));
  }
  rings.push([island.tip]);

  const colorFor = (a, b, c) => {
    const [x, y, z] = centroid(a, b, c);
    const ny = faceNormal(a, b, c)[1];
    let col;
    if (y > -BEVEL.drop * s * 0.75) col = new THREE.Color(palette.groundEdge); // the chamfer
    else {
      col = gradient(palette.cliff, -y / (depth * s));
      // Layers of lighter earth (Terra): bands at a few depths, slightly wavy.
      if (palette.strata) {
        const band = (-y / s + (hash(island.seed + 3, Math.round(Math.atan2(z, x) * 3)) - 0.5) * 0.25) % 1.3;
        if (band > 0.85 && band < 1.15 && -y / s < depth * 0.75) col.lerp(new THREE.Color(palette.strata), 0.55);
      }
    }
    // Molten veins deep in the cliff (palette.veins: Pyros): a few faces glow.
    if (palette.veins && -y / s > depth * 0.3 && hash(island.seed + 17, x, y, z) < palette.veins.share) {
      return glowing(new THREE.Color(palette.veins.color).multiplyScalar(1 + (hash(island.seed, x, z) - 0.5) * 0.2), palette.veins.glow);
    }
    // Faces turned up take the ground colour. With palette.topLedgesOnly
    // (Terra: grass), only near the top: deeper down they stay earth.
    const ledge = palette.topLedgesOnly ? smoothstep(-1.0 * s, -0.45 * s, y) : 1;
    if (ny > 0.35) col.lerp(new THREE.Color(palette.groundEdge), Math.min(1, (ny - 0.35) * 2) * ledge);
    return col.multiplyScalar(1 + (hash(island.seed, x, y, z) - 0.5) * 0.14);
  };
  const scaled = rings.map((r) => r.map(([x, y, z]) => [x * s, y * s, z * s]));
  for (let k = 0; k < scaled.length - 1; k++) stitch(mesh, scaled[k], scaled[k + 1], colorFor);
  return mesh;
}

// --- Ground ------------------------------------------------------------------

// Colour of the flat ground at (x, z) (cell units): soft blobs of close tones,
// darker patches on some planets (palette.patches: the Moon's seas), a bit
// darker towards the edge `poly`. Shared by the ground and what lies on it
// and must blend into it (the crater marks).
function makeGroundColor(island, poly, palette) {
  const noiseA = valueNoise2D(deriveSeed(island.seed, 'ground-a'));
  const noiseB = valueNoise2D(deriveSeed(island.seed, 'ground-b'));
  const noiseP = valueNoise2D(deriveSeed(island.seed, 'patches'));
  const edge = new THREE.Color(palette.groundEdge);
  const patches = palette.patches && { ...palette.patches, color: new THREE.Color(palette.patches.color) };
  return (x, z) => {
    const n = noiseA(x / 2.6, z / 2.6) * 0.65 + noiseB(x / 1.3 + 7, z / 1.3 + 3) * 0.35;
    const c = gradient(palette.ground, smoothstep(0.3, 0.7, n));
    if (patches) {
      const p = noiseP(x / patches.scale + 31, z / patches.scale + 17);
      c.lerp(patches.color, patches.strength * smoothstep(1 - patches.cover - 0.08, 1 - patches.cover + 0.08, p));
    }
    return c.lerp(edge, 0.55 * (1 - smoothstep(0.05, 1.0, distToPolygonEdge(x, z, poly))));
  };
}

function buildGround(island, edge, terrain, s, palette) {
  const poly = edge.map(([x, , z]) => [x, z]);

  // Rings from the edge to the centre, each a smaller copy of the edge, about
  // MESH_SPACING.ground apart (finer where mountains are), stitched together
  // like the body: works for any island shape, no gap, no hole.
  let meanR = 0;
  for (const [x, z] of poly) meanR += Math.hypot(x, z) / poly.length;
  const hasMountain = (f) => island.mountains.length > 0 && f > 0.45;
  // Some styles get even finer faces, only on and around their mountains
  // (the flat ground stays low-poly).
  const fine = MESH_SPACING.styles[island.mountains[0]?.style];
  const mountainSpacing = fine ?? MESH_SPACING.mountain;
  const peaks = island.mountains.flatMap((m) => m.peaks);
  const nearMountain = (x, z) => peaks.some((p) => Math.hypot(x - p.x, z - p.z) < p.radius + 0.15);
  const fractions = [1];
  while (fractions.at(-1) > 0.08) {
    const f = fractions.at(-1);
    const step = (hasMountain(f) ? mountainSpacing : MESH_SPACING.ground) / meanR;
    fractions.push(Math.max(0, f - step));
  }
  const rings = [edge];
  for (let k = 1; k < fractions.length; k++) {
    const f = fractions[k];
    if (f <= 0.08) break;
    const adaptive = fine && hasMountain(f);
    const spacing = hasMountain(f) && !adaptive ? mountainSpacing : MESH_SPACING.ground;
    const n = Math.max(6, Math.round((2 * Math.PI * meanR * f) / spacing));
    const stepF = fractions[k - 1] - f;
    const angle = (i) => ((i + (k % 2) * 0.5 + (hash(island.seed + 20 + k, i % n) - 0.5) * 0.5) / n) * TAU + Math.floor(i / n) * TAU;
    const ringPoints = [];
    const push = (t, ff) => {
      const r = polygonRadiusAt(poly, t) * ff;
      const x = r * Math.cos(t);
      const z = r * Math.sin(t);
      ringPoints.push([x, terrain.height(x, z), z]);
    };
    for (let i = 0; i < n; i++) {
      const t = angle(i);
      const ff = f + (hash(island.seed + 40 + k, i) - 0.5) * stepF * 0.5;
      push(t, ff);
      if (!adaptive) continue;
      // Near a mountain: split the step into finer ones.
      const t1 = angle(i + 1);
      const near = [t, (t + t1) / 2, t1].some((a) => {
        const r = polygonRadiusAt(poly, a) * f;
        return nearMountain(r * Math.cos(a), r * Math.sin(a));
      });
      if (!near) continue;
      const parts = Math.ceil(MESH_SPACING.ground / fine);
      for (let j = 1; j < parts; j++) push(t + ((t1 - t) * j) / parts, f + (hash(island.seed + 60 + k, i, j) - 0.5) * stepF * 0.5);
    }
    rings.push(ringPoints);
  }
  rings.push([[0, terrain.height(0, 0), 0]]);

  const noiseA = valueNoise2D(deriveSeed(island.seed, 'ground-a'));
  const noiseB = valueNoise2D(deriveSeed(island.seed, 'ground-b'));
  const noiseMoss = valueNoise2D(deriveSeed(island.seed, 'moss'));
  const moss = palette.moss && palette.moss.map((c) => new THREE.Color(c));
  const tops = palette.tops && palette.tops.map((c) => new THREE.Color(c));
  const groundColor = makeGroundColor(island, poly, palette);
  let maxH = 0.01;
  for (const range of island.mountains) for (const p of range.peaks) maxH = Math.max(maxH, p.height);
  const style = island.mountains[0]?.style ?? 'round';
  // Alpine ridges lower the summits: colours follow the real highest point.
  if (style === 'alpine' || style === 'needle') maxH = Math.max(0.01, ...rings.flat().map((p) => p[1]));
  const mountainColor = (a, b, c) => {
    const [x, y, z] = centroid(a, b, c);
    const ny = faceNormal(a, b, c)[1];
    const h = y / s / maxH;
    const jitter = 1 + (hash(island.seed + 5, x, y, z) - 0.5) * 0.16;
    let col = gradient(palette.mountain, h);
    if (style === 'spiky' && palette.snow) {
      // Snow caps: only on the upper part, on faces that are not too steep.
      const snow = smoothstep(0.12, 0.3, h + (noiseA(x / s, z / s) - 0.5) * 0.15) * smoothstep(0.05, 0.35, ny);
      col.lerp(new THREE.Color(palette.snow), snow);
      // The highest snow catches the light (bloom).
      glowing(col, snow * smoothstep(0.45, 0.9, h) * 0.2);
    } else if (style === 'mesa' && moss) {
      // Mossy ground on the flat tops, fading down the edge over a few faces.
      const top = smoothstep(0.45, 0.9, ny) * smoothstep(0.25, 0.5, h);
      const tint = moss[0].clone().lerp(moss[1], noiseA(x / s, z / s));
      // Some bare patches for variety.
      if (noiseMoss(x / s / 1.1 + 11, z / s / 1.1) < 0.3) tint.lerp(col.clone().multiplyScalar(1.25), 0.6);
      col.lerp(tint, top);
    } else if (style === 'stack' && tops) {
      // Sea stacks: limestone walls with lighter layers, grass on the flat tops.
      const band = (y / s * 2.4 + (noiseB(x / s, z / s) - 0.5) * 0.5) % 1;
      if (palette.strata && band > 0.72) col.lerp(new THREE.Color(palette.strata), 0.6);
      const top = smoothstep(0.7, 0.9, ny) * smoothstep(0.35, 0.55, h);
      col.lerp(tops[0].clone().lerp(tops[1], noiseA(x / s, z / s)), top);
      // A few flowering faces on the grassy tops.
      if (palette.topFlowers && top > 0.6 && hash(island.seed + 8, x, z) < 0.18) {
        col.lerp(new THREE.Color(palette.topFlowers[Math.floor(hash(island.seed + 9, x, z) * palette.topFlowers.length)]), 0.75);
      }
    } else if (style === 'crater' && palette.crater) {
      // Old crater highlands: each crater with a darker floor inside its ring
      // and a bright band along its rim (from the craters themselves, so the
      // rings read clearly whatever the faces).
      let t = Infinity;
      for (const range of island.mountains) {
        for (const p of range.peaks) t = Math.min(t, Math.hypot(x / s - p.x, z / s - p.z) / p.radius);
      }
      const wobble = (noiseA(x / s * 2, z / s * 2) - 0.5) * 0.08;
      col.lerp(new THREE.Color(palette.crater.floor), 0.85 * smoothstep(0.56, 0.46, t + wobble));
      col.lerp(new THREE.Color(palette.crater.rim).multiplyScalar(1.08), 0.75 * (1 - smoothstep(0.06, 0.14, Math.abs(t + wobble - CRATER_RIM))));
    } else if (style === 'volcano' && palette.lava) {
      // The volcano: black rock, lava glowing in its crater, lava rivers down
      // its slopes (island.lava.rivers); the cinder cones' craters are dark.
      const volcano = island.mountains[0].peaks.reduce((a, b) => (b.height > a.height ? b : a)); // as in engine/islandLava.js
      const t = Math.hypot(x / s - volcano.x, z / s - volcano.z) / volcano.radius;
      const crater = 1 - smoothstep(VOLCANO.crater * 0.75, VOLCANO.crater * 0.95, t);
      if (crater > 0) {
        col.lerp(new THREE.Color(palette.lava.hot), crater);
        glowing(col, crater * palette.lava.glow);
      }
    } else if (style === 'crystal' && palette.crystal) {
      // Crystal hills: pearly rock, lighter towards the tops, with faint
      // crystal glints (a few faces catch the light).
      if (hash(island.seed + 12, x, y, z) < 0.08) {
        col.lerp(new THREE.Color(palette.crystal[Math.floor(hash(island.seed + 13, x, z) * palette.crystal.length)]), 0.6);
        glowing(col, 0.15);
      }
    } else if ((style === 'alpine' || style === 'needle') && palette.grass) {
      // Earth mountains: grassy foothills, bare rock above, snow on the
      // summits. Needles (Aurora): tundra at the foot, dark rock, snow lower
      // down (palette.snowLine) and only where the slope holds it (couloirs).
      const wobble = (noiseA(x / s * 1.4, z / s * 1.4) - 0.5) * 0.18;
      const grass = smoothstep(0.4, 0.22, h + wobble) * smoothstep(0.45, 0.7, ny);
      col.lerp(gradient(palette.grass, noiseB(x / s, z / s)), grass);
      const line = palette.snowLine ?? 0.6;
      const snow = smoothstep(line, line + 0.12, h + wobble) * smoothstep(0.15, 0.4, ny);
      col.lerp(new THREE.Color(palette.snow), snow);
      glowing(col, snow * smoothstep(0.8, 1.0, h) * (palette.snowGlow ?? 0.12));
    }
    return col.multiplyScalar(jitter);
  };
  const colorFor = (a, b, c) => {
    if (a[1] < 0.01 && b[1] < 0.01 && c[1] < 0.01) {
      return [a, b, c].map(([x, , z]) => groundColor(x / s, z / s));
    }
    return mountainColor(a, b, c);
  };

  const mesh = new FlatMesh();
  const scaled = rings.map((ring) => ring.map(([x, y, z]) => [x * s, y * s, z * s]));
  for (let k = 0; k < scaled.length - 1; k++) stitchFlat(mesh, scaled[k], scaled[k + 1], colorFor);
  return mesh;
}

// Like stitch(), for two rings lying in a (mostly) horizontal surface: every
// triangle faces up.
function stitchFlat(mesh, outer, inner, colorFor) {
  const up = {
    tri(a, b, c, colorOf) {
      const n = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      if (n >= 0) mesh.tri(a, b, c, colorOf);
      else mesh.tri(a, c, b, colorOf);
    },
  };
  stitch(up, outer, inner, colorFor);
}

// --- Rocks and tiles -------------------------------------------------------------

// A small rock: a jittered, squashed icosahedron (20 faces).
function addRock(mesh, rock, s, palette) {
  const ico = new THREE.IcosahedronGeometry(1, 0);
  const pos = ico.getAttribute('position');
  const size = rock.size * s;
  const cos = Math.cos(rock.rotation);
  const sin = Math.sin(rock.rotation);
  const squash = 0.55 + 0.25 * hash(rock.shape, 0);
  const tone = palette.rock[Math.floor(hash(rock.shape, 1) * palette.rock.length)];
  const points = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const f = (0.75 + 0.45 * hash(rock.shape, x, y, z)) * size;
    const lx = x * f;
    const lz = z * f;
    points.push([
      rock.x * s + lx * cos - lz * sin,
      (rock.y ?? 0) * s + Math.max(-0.3 * size, y * f * squash + 0.25 * size),
      rock.z * s + lx * sin + lz * cos,
    ]);
  }
  const colorFor = (a, b, c) => {
    const ny = faceNormal(a, b, c)[1];
    // Snow on the top faces (palette.rockSnow: Aurora).
    if (palette.rockSnow && ny > 0.55) return new THREE.Color(palette.rockSnow).multiplyScalar(1 + (hash(rock.shape, ...centroid(a, b, c)) - 0.5) * 0.06);
    return new THREE.Color(tone).multiplyScalar(1 + (ny > 0.5 ? 0.1 : 0) + (hash(rock.shape, ...centroid(a, b, c)) - 0.5) * 0.12);
  };
  for (let i = 0; i < points.length; i += 3) mesh.tri(points[i], points[i + 1], points[i + 2], colorFor);
  ico.dispose();
}

// An ice shard cluster: 1 to 3 leaning pointed crystals (5-sided pyramids).
function addShard(mesh, rock, s, palette, glow = 0.25) {
  const rand = (...k) => hash(rock.shape, ...k);
  const count = 1 + Math.floor(rand(0) * 3);
  const tone = new THREE.Color(palette.rock[0]);
  const colorFor = (a, b, c) => {
    const ny = faceNormal(a, b, c)[1];
    return glowing(tone.clone().lerp(new THREE.Color(palette.rock[1]), rand(...centroid(a, b, c))).multiplyScalar(1 + ny * 0.12), glow);
  };
  for (let k = 0; k < count; k++) {
    const size = rock.size * s * (k === 0 ? 1 : 0.55 + 0.3 * rand(k, 1));
    const bx = rock.x * s + (k === 0 ? 0 : (rand(k, 2) - 0.5) * rock.size * s * 1.4);
    const bz = rock.z * s + (k === 0 ? 0 : (rand(k, 3) - 0.5) * rock.size * s * 1.4);
    const by = (rock.y ?? 0) * s - 0.05 * s;
    const h = size * (1.8 + rand(k, 4) * 1.4);
    const lean = (rand(k, 5) - 0.5) * 0.7;
    const dir = rand(k, 6) * TAU;
    const apex = [bx + Math.cos(dir) * lean * h, by + h, bz + Math.sin(dir) * lean * h];
    const base = [];
    for (let i = 0; i < 5; i++) {
      const t = rock.rotation + (i / 5) * TAU;
      const r = size * 0.42 * (0.8 + 0.4 * rand(k, i, 7));
      base.push([bx + r * Math.cos(t), by, bz + r * Math.sin(t)]);
    }
    for (let i = 0; i < 5; i++) {
      const a = base[i];
      const b = base[(i + 1) % 5];
      // Outward: base points go counter-clockwise in (x, z), so (b, a, apex) faces out.
      mesh.tri(b, a, apex, colorFor);
    }
  }
}

// Alien mushrooms: 1 to 3, a pale stem and a round cap (purple, violet or teal).
function addMushroom(mesh, rock, s, palette) {
  const rand = (...k) => hash(rock.shape, ...k);
  const { stem, cap } = palette.mushroom;
  const count = 1 + Math.floor(rand(0) * 3);
  for (let k = 0; k < count; k++) {
    const size = rock.size * s * (k === 0 ? 1.1 : 0.6 + 0.3 * rand(k, 1));
    const bx = rock.x * s + (k === 0 ? 0 : (rand(k, 2) - 0.5) * rock.size * s * 1.6);
    const bz = rock.z * s + (k === 0 ? 0 : (rand(k, 3) - 0.5) * rock.size * s * 1.6);
    const by = (rock.y ?? 0) * s - 0.02 * s;
    const h = size * (1.1 + rand(k, 4) * 0.9);
    const lean = (rand(k, 5) - 0.5) * 0.4;
    const dir = rand(k, 6) * TAU;
    const top = [bx + Math.cos(dir) * lean * h, by + h, bz + Math.sin(dir) * lean * h];
    const stemColor = new THREE.Color(stem[k % stem.length]);
    const capColor = new THREE.Color(cap[Math.floor(rand(k, 7) * cap.length)]);
    const n = 6;
    const ringAt = (c, r, y) => Array.from({ length: n }, (_, i) => {
      const t = rock.rotation + (i / n) * TAU;
      return [c[0] + r * Math.cos(t), y, c[2] + r * Math.sin(t)];
    });
    // Stem: a thin 6-sided tube.
    const low = ringAt([bx, by, bz], size * 0.14, by);
    const high = ringAt(top, size * 0.11, top[1]);
    const shade = (base, glow) => (a, b, c) => glowing(base.clone().multiplyScalar(1 + faceNormal(a, b, c)[1] * 0.1 + (rand(...centroid(a, b, c)) - 0.5) * 0.1), glow);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      mesh.tri(low[j], low[i], high[i], shade(stemColor, 0.15));
      mesh.tri(low[j], high[i], high[j], shade(stemColor, 0.15));
    }
    // Cap: a flat underside and a low dome.
    const r = size * (0.5 + rand(k, 8) * 0.25);
    const rimRing = ringAt(top, r, top[1]);
    const mid = ringAt(top, r * 0.7, top[1] + r * 0.45);
    const apex = [top[0], top[1] + r * 0.6, top[2]];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      // Caps glow (bioluminescent), the underside a bit less.
      mesh.tri(rimRing[j], rimRing[i], mid[i], shade(capColor, 0.75));
      mesh.tri(rimRing[j], mid[i], mid[j], shade(capColor, 0.75));
      mesh.tri(mid[j], mid[i], apex, shade(capColor, 0.75));
      mesh.tri(top, rimRing[i], rimRing[j], shade(capColor.clone().multiplyScalar(0.7), 0.5));
    }
  }
}

// Earth trees (Terra): mostly conifers (a trunk and 2 or 3 stacked cones),
// some round broadleaf trees, and a few grey boulders among them.
function addTree(mesh, rock, s, palette) {
  const rand = (...k) => hash(rock.shape, ...k);
  const kind = rand(0);
  if (kind < 0.12) {
    addRock(mesh, rock, s, palette);
    return;
  }
  const { trunk, pine, leaf } = palette.tree;
  const size = rock.size * s;
  const bx = rock.x * s;
  const bz = rock.z * s;
  const by = (rock.y ?? 0) * s - 0.02 * s;
  const height = size * (2.6 + rand(1) * 1.0);
  const shade = (base, k = 0.14) => (a, b, c) => base.clone().multiplyScalar(1 + faceNormal(a, b, c)[1] * k + (rand(...centroid(a, b, c)) - 0.5) * 0.1);
  const ringAt = (x, y, z, r, n, turn = 0) => Array.from({ length: n }, (_, i) => {
    const t = rock.rotation + turn + (i / n) * TAU;
    return [x + r * Math.cos(t), y, z + r * Math.sin(t)];
  });
  const conifer = kind < 0.7;
  // Trunk: a thin 5-sided post.
  const trunkTop = by + height * (conifer ? 0.28 : 0.4);
  const trunkColor = new THREE.Color(trunk[Math.floor(rand(2) * trunk.length)]);
  const low = ringAt(bx, by, bz, size * 0.11, 5);
  const high = ringAt(bx, trunkTop + size * 0.1, bz, size * 0.08, 5);
  for (let i = 0; i < 5; i++) {
    const j = (i + 1) % 5;
    mesh.tri(low[j], low[i], high[i], shade(trunkColor));
    mesh.tri(low[j], high[i], high[j], shade(trunkColor));
  }
  if (conifer) {
    // 2 or 3 cones, smaller towards the top, each with a flat underside.
    const tiers = 2 + Math.floor(rand(3) * 2);
    const color = new THREE.Color(pine[Math.floor(rand(4) * pine.length)]);
    const tierHeight = (height - (trunkTop - by)) / (tiers * 0.7 + 0.3);
    for (let k = 0; k < tiers; k++) {
      const y0 = trunkTop + k * tierHeight * 0.7;
      const r = size * 0.6 * (1 - k * 0.24);
      const base = ringAt(bx, y0, bz, r, 7, k * 0.45);
      const apex = [bx, y0 + tierHeight, bz];
      const centre = [bx, y0, bz];
      for (let i = 0; i < 7; i++) {
        const j = (i + 1) % 7;
        mesh.tri(base[j], base[i], apex, shade(color, 0.25));
        mesh.tri(centre, base[i], base[j], shade(color.clone().multiplyScalar(0.6)));
      }
    }
    return;
  }
  // Broadleaf: a round, lumpy crown (a jittered icosahedron) on the trunk.
  const crown = new THREE.IcosahedronGeometry(1, 0);
  const pos = crown.getAttribute('position');
  const r = size * (0.62 + rand(5) * 0.15);
  const cy = trunkTop + r * 0.55;
  const color = new THREE.Color(leaf[Math.floor(rand(6) * leaf.length)]);
  const points = [];
  for (let i = 0; i < pos.count; i++) {
    const f = (0.85 + 0.3 * hash(rock.shape, pos.getX(i), pos.getY(i), pos.getZ(i))) * r;
    points.push([bx + pos.getX(i) * f, cy + pos.getY(i) * f * 0.85, bz + pos.getZ(i) * f]);
  }
  for (let i = 0; i < points.length; i += 3) mesh.tri(points[i], points[i + 1], points[i + 2], shade(color, 0.25));
  crown.dispose();
}

// A crater: a low ring wall around a bowl, on the flat ground (y = 0).
// crater: { x, z, r, h } (cell units): r = radius of the rim crest, h = its
// height; the outer slope reaches CRATER_FOOT x r. colors: { rim, wall, floor,
// foot(x, z) } (foot: colour where the slope meets the ground, so it blends).
// Lifted by `lift` so it never flickers with the ground.
// jitter: { radius, height } how uneven the rings are (share of r and h).
function addCrater(mesh, crater, s, colors, salt, lift = 0.003, jitter = { radius: 0.16, height: 0.3 }) {
  const n = Math.max(jitter.segments ?? 9, Math.min(22, Math.round(crater.r * 20)));
  const rand = (...k) => hash(salt, ...k);
  // Rings from the outside in: [share of r, share of h].
  const rings = [[CRATER_FOOT, 0], [1, 1], [0.8, 0.45], [0.6, 0.04]];
  const points = rings.map(([f, hf], k) => Array.from({ length: n }, (_, i) => {
    const t = ((i + (k % 2) * 0.5) / n) * TAU + rand(0) * TAU;
    const r = crater.r * f * (1 + (rand(i, k) - 0.5) * (k === 0 ? 0.1 : jitter.radius));
    return [(crater.x + r * Math.cos(t)) * s, (lift + crater.h * hf * (1 + (rand(i, k, 1) - 0.5) * jitter.height)) * s, (crater.z + r * Math.sin(t)) * s];
  }));
  const centre = [crater.x * s, (lift + crater.h * 0.04) * s, crater.z * s];
  const rim = new THREE.Color(colors.rim);
  const wall = new THREE.Color(colors.wall);
  const floor = new THREE.Color(colors.floor);
  const tone = (c, ...k) => c.clone().multiplyScalar(1 + (rand(...k) - 0.5) * 0.1);
  const ringColor = (k, p) => {
    if (k === 0) return colors.foot(p[0] / s, p[2] / s);
    return tone([rim, wall, floor][k - 1], k, p[0], p[2]);
  };
  const up = {
    tri(a, b, c, colorOf) {
      const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      if (ny >= 0) mesh.tri(a, b, c, colorOf);
      else mesh.tri(a, c, b, (x, y, z) => { const list = colorOf(x, z, y); return [list[0], list[2], list[1]]; });
    },
  };
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = points[k][i];
      const b = points[k][j];
      const c = points[k + 1][i];
      const d = points[k + 1][j];
      const [ca, cb, cc, cd] = [ringColor(k, a), ringColor(k, b), ringColor(k + 1, c), ringColor(k + 1, d)];
      up.tri(a, b, d, () => [ca, cb, cd]);
      up.tri(a, d, c, () => [ca, cd, cc]);
    }
  }
  const last = points.at(-1);
  const dark = tone(floor, 9).multiplyScalar(0.92);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    up.tri(last[i], last[j], centre, () => [tone(floor, 3, i), tone(floor, 3, j), dark]);
  }
}

// Moon rocks (Luna): small fresh craters with a raised rim, or boulders.
// On a tile, the tile's main decoration decides for the whole tile (see
// moonTiles): a crater alone, or rocks, never a rock in a crater.
export function isMoonCrater(rock) {
  return hash(rock.shape, 0) >= 0.45;
}

function addMoonrock(mesh, rock, s, palette, groundColor) {
  if (!isMoonCrater(rock)) {
    addRock(mesh, rock, s, palette);
    return;
  }
  // Like the old marks on the ground, a little deeper and fresher: colours
  // from the ground under it, smooth even rings.
  const r = rock.size * (rock.cell ? 1.25 : 1.15);
  const g = groundColor(rock.x, rock.z);
  const colors = {
    rim: g.clone().lerp(new THREE.Color(palette.crater.rim), 0.7),
    wall: g.clone().lerp(new THREE.Color(palette.crater.wall), 0.6),
    floor: g.clone().lerp(new THREE.Color(palette.crater.floor), 0.75),
    foot: groundColor,
  };
  addCrater(mesh, { x: rock.x, z: rock.z, r, h: r * 0.2 }, s, colors, rock.shape, 0.003, { radius: 0.05, height: 0.08, segments: 14 });
}

// Luna's decorations, tile by tile: on a tile, the first (main) decoration
// decides; if it is a crater, the other decorations of that tile are not drawn
// (the tile stays blocked by the crater until it is cleared).
function moonTiles(rocks) {
  const main = new Map();
  for (const rock of rocks) if (rock.cell && !main.has(rock.cell)) main.set(rock.cell, rock);
  return rocks.filter((rock) => !rock.cell || main.get(rock.cell) === rock || !isMoonCrater(main.get(rock.cell)));
}

// Frost pines (Aurora): tall, narrow conifers of 3 or 4 tiers, each tier
// dark green at its rim and white with snow towards its tip; a few
// snow-capped boulders among them.
function addFrostPine(mesh, rock, s, palette) {
  const rand = (...k) => hash(rock.shape, ...k);
  if (rand(0) < 0.15) {
    addRock(mesh, rock, s, palette);
    return;
  }
  const { trunk, pine, snow } = palette.tree;
  const size = rock.size * s;
  const bx = rock.x * s;
  const bz = rock.z * s;
  const by = (rock.y ?? 0) * s - 0.02 * s;
  const height = size * (3.2 + rand(1) * 1.2);
  const shade = (base, k = 0.14) => (a, b, c) => base.clone().multiplyScalar(1 + faceNormal(a, b, c)[1] * k + (rand(...centroid(a, b, c)) - 0.5) * 0.1);
  const ringAt = (y, r, n, turn = 0) => Array.from({ length: n }, (_, i) => {
    const t = rock.rotation + turn + (i / n) * TAU;
    return [bx + r * Math.cos(t), y, bz + r * Math.sin(t)];
  });
  const trunkTop = by + height * 0.2;
  const trunkColor = new THREE.Color(trunk[Math.floor(rand(2) * trunk.length)]);
  const low = ringAt(by, size * 0.1, 5);
  const high = ringAt(trunkTop + size * 0.1, size * 0.07, 5);
  for (let i = 0; i < 5; i++) {
    const j = (i + 1) % 5;
    mesh.tri(low[j], low[i], high[i], shade(trunkColor));
    mesh.tri(low[j], high[i], high[j], shade(trunkColor));
  }
  const tiers = 3 + Math.floor(rand(3) * 2);
  const green = new THREE.Color(pine[Math.floor(rand(4) * pine.length)]);
  const white = new THREE.Color(snow);
  const tierHeight = (height - (trunkTop - by)) / (tiers * 0.62 + 0.38);
  for (let k = 0; k < tiers; k++) {
    const y0 = trunkTop + k * tierHeight * 0.62;
    const r = size * 0.5 * (1 - k * 0.2);
    const base = ringAt(y0, r, 7, k * 0.45);
    const apex = [bx, y0 + tierHeight, bz];
    const centre = [bx, y0, bz];
    // Snow: the upper part of each tier, more on the higher tiers.
    const cover = 0.45 + 0.15 * (k / tiers);
    const rim = green.clone().lerp(white, 0.12);
    const tip = green.clone().lerp(white, Math.min(1, cover * 1.6));
    for (let i = 0; i < 7; i++) {
      const j = (i + 1) % 7;
      const light = 1 + faceNormal(base[j], base[i], apex)[1] * 0.2;
      mesh.tri(base[j], base[i], apex, () => [rim.clone().multiplyScalar(light), rim.clone().multiplyScalar(light), glowing(tip.clone().multiplyScalar(light), 0.04)]);
      mesh.tri(centre, base[i], base[j], shade(green.clone().multiplyScalar(0.55)));
    }
  }
}

// A crystal: a six-sided prism with a pointed tip, leaning (Quartzia).
// c: { x, y, z, height, radius, lean, dir } (cell units, like the engine's
// spires). colors: { base, top, tip } (THREE.Color), glow: of the tip.
// Its side faces are alternately lighter and darker (facets).
function addPrism(mesh, c, s, colors, glow = 0.3, sides = 6) {
  const axis = [Math.sin(c.lean) * Math.cos(c.dir), Math.cos(c.lean), Math.sin(c.lean) * Math.sin(c.dir)];
  // Two directions across the axis.
  const ref = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
  const u = norm(cross(axis, ref));
  const w = cross(axis, u);
  const base = [c.x * s, (c.y - 0.06) * s, c.z * s];
  const along = (d) => [base[0] + axis[0] * d * s, base[1] + axis[1] * d * s, base[2] + axis[2] * d * s];
  const ringAt = (d, r) => {
    const o = along(d);
    return Array.from({ length: sides }, (_, i) => {
      const t = (i / sides) * TAU + (c.turn ?? 0);
      return [o[0] + (u[0] * Math.cos(t) + w[0] * Math.sin(t)) * r * s, o[1] + (u[1] * Math.cos(t) + w[1] * Math.sin(t)) * r * s, o[2] + (u[2] * Math.cos(t) + w[2] * Math.sin(t)) * r * s];
    });
  };
  const shoulder = c.height * (0.78 - Math.min(0.2, c.radius * 0.3));
  const low = ringAt(0, c.radius);
  const high = ringAt(shoulder, c.radius * 0.92);
  const apex = along(c.height);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    const facet = i % 2 === 0 ? 1.08 : 0.9;
    const b = colors.base.clone().multiplyScalar(facet);
    const t = colors.top.clone().multiplyScalar(facet);
    const tip = glowing(colors.tip.clone().multiplyScalar(facet), glow);
    const tg = glowing(t.clone(), glow * 0.3);
    mesh.tri(low[j], low[i], high[i], () => [glowing(b.clone(), 0), glowing(b.clone(), 0), tg]);
    mesh.tri(low[j], high[i], high[j], () => [glowing(b.clone(), 0), tg, tg.clone()]);
    mesh.tri(high[j], high[i], apex, () => [tg, tg.clone(), tip]);
  }
}

// Colours of a crystal of tone 0..1 (palette.crystal: list of colours).
function crystalColors(palette, tone) {
  const list = palette.crystal;
  const c = new THREE.Color(list[Math.min(list.length - 1, Math.floor(tone * list.length))]);
  return { base: c.clone().multiplyScalar(0.82), top: c.clone(), tip: c.clone().lerp(new THREE.Color(0xffffff), 0.5) };
}

// The big crystal spires of Quartzia (island.crystals), one mesh.
function buildCrystals(island, s, palette) {
  const mesh = new FlatMesh();
  for (const c of island.crystals ?? []) addPrism(mesh, { ...c, turn: c.tone * TAU }, s, crystalColors(palette, c.tone), 0.5);
  const built = mesh.build(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.35, metalness: 0.05 }));
  built.name = 'crystals';
  return built;
}

// Geodes and small crystals (Quartzia): a cluster of 2 to 4 small crystals,
// or a grey-violet rock with crystals sticking out of it.
function addGeode(mesh, rock, s, palette) {
  const rand = (...k) => hash(rock.shape, ...k);
  const y = rock.y ?? 0;
  const geode = rand(0) < 0.35;
  if (geode) addRock(mesh, rock, s, palette);
  const count = geode ? 2 + Math.floor(rand(1) * 2) : 2 + Math.floor(rand(1) * 3);
  for (let k = 0; k < count; k++) {
    const main = k === 0 && !geode;
    const a = rand(k, 2) * TAU;
    const d = main ? 0 : rock.size * (geode ? 0.35 : 0.55) * rand(k, 3);
    const height = rock.size * (main ? 2.2 + rand(k, 4) : 1.0 + rand(k, 4) * 0.9);
    const out = main ? rand(k, 5) * TAU : a;
    addPrism(mesh, {
      x: rock.x + Math.cos(a) * d, y: y + (geode ? rock.size * 0.25 : 0), z: rock.z + Math.sin(a) * d,
      height, radius: rock.size * (main ? 0.3 : 0.18), lean: main ? 0.1 : 0.35 + rand(k, 6) * 0.3, dir: out, turn: rand(k, 7) * TAU,
    }, s, crystalColors(palette, rand(k, 8)), 0.3);
  }
}

// Basalt (Pyros): clusters of dark hexagonal columns with flat tops, black
// glossy obsidian shards, or ember rocks glowing through their cracks.
function addBasalt(mesh, rock, s, palette) {
  const rand = (...k) => hash(rock.shape, ...k);
  const kind = rand(0);
  if (kind < 0.25) {
    // Obsidian: black shards (no glow), a glint on their faces.
    addShard(mesh, rock, s, { ...palette, rock: palette.obsidian }, 0);
    return;
  }
  if (kind < 0.45) {
    // An ember rock: a rock with a few glowing faces.
    const before = mesh.colors.length;
    addRock(mesh, rock, s, palette);
    const ember = new THREE.Color(palette.ember);
    for (let i = before; i < mesh.colors.length; i += 9) {
      if (hash(rock.shape, i) < 0.3) {
        for (let k = 0; k < 3; k++) {
          mesh.colors[i + k * 3] = ember.r;
          mesh.colors[i + k * 3 + 1] = ember.g;
          mesh.colors[i + k * 3 + 2] = ember.b;
          mesh.glow[(i / 3) + k] = 0.8;
        }
      }
    }
    return;
  }
  const { basalt } = palette;
  const count = 3 + Math.floor(rand(1) * 5);
  const y = rock.y ?? 0;
  for (let k = 0; k < count; k++) {
    const a = rand(k, 2) * TAU;
    const d = k === 0 ? 0 : rock.size * 0.55 * Math.sqrt(rand(k, 3));
    const r = rock.size * (0.2 + rand(k, 4) * 0.08);
    const h = rock.size * (0.6 + rand(k, 5) * 1.6);
    const cx = rock.x + Math.cos(a) * d;
    const cz = rock.z + Math.sin(a) * d;
    const ring = (yy) => Array.from({ length: 6 }, (_, i) => {
      const t = (i / 6) * TAU + rock.rotation;
      return [(cx + r * Math.cos(t)) * s, yy * s, (cz + r * Math.sin(t)) * s];
    });
    const low = ring(y - 0.03);
    const high = ring(y + h);
    const side = new THREE.Color(basalt[k % basalt.length]);
    const top = side.clone().multiplyScalar(1.35);
    const centre = [cx * s, (y + h) * s, cz * s];
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      const f = i % 2 ? 0.9 : 1.05;
      mesh.tri(low[j], low[i], high[i], () => side.clone().multiplyScalar(f));
      mesh.tri(low[j], high[i], high[j], () => side.clone().multiplyScalar(f));
      mesh.tri(centre, high[j], high[i], () => top.clone());
    }
  }
}

// Lava rivers (island.lava.rivers): glowing strips laid over the slopes,
// from the crater down to the foot, a hot core and darker edges, narrowing
// towards their end.
function buildLavaRivers(island, terrain, s, palette) {
  const mesh = new FlatMesh();
  const hot = new THREE.Color(palette.lava.hot);
  const crust = new THREE.Color(palette.lava.crust);
  for (const river of island.lava?.rivers ?? []) {
    const n = river.length;
    const side = (i) => {
      const [ax, az] = river[Math.max(0, i - 1)];
      const [bx, bz] = river[Math.min(n - 1, i + 1)];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      return [-(bz - az) / l, (bx - ax) / l];
    };
    const at = (i, off) => {
      const [nx, nz] = side(i);
      const x = river[i][0] + nx * off;
      const z = river[i][1] + nz * off;
      return [x * s, (terrain.height(x, z) + 0.06) * s, z * s];
    };
    const width = (i) => 0.1 * (1 - 0.55 * (i / (n - 1))) + 0.02;
    for (let i = 0; i < n - 1; i++) {
      const cols = [crust, hot, crust];
      const offs = [-1, 0, 1];
      for (let k = 0; k < 2; k++) {
        const a0 = at(i, offs[k] * width(i));
        const a1 = at(i, offs[k + 1] * width(i));
        const b0 = at(i + 1, offs[k] * width(i + 1));
        const b1 = at(i + 1, offs[k + 1] * width(i + 1));
        const c = (col) => glowing(col.clone(), palette.lava.glow);
        const colorsAB = () => [c(cols[k]), c(cols[k + 1]), c(cols[k + 1])];
        const colorsBA = () => [c(cols[k]), c(cols[k + 1]), c(cols[k])];
        mesh.tri(a0, a1, b1, colorsAB);
        mesh.tri(a0, b1, b0, colorsBA);
      }
    }
  }
  // The crater: a pool of lava in the volcano's bowl, brighter in its middle.
  const peaks = island.mountains[0]?.peaks ?? [];
  if (peaks.length) {
    const v = peaks.reduce((a, b) => (b.height > a.height ? b : a));
    const floor = terrain.height(v.x, v.z) + 0.04;
    const r = v.radius * VOLCANO.crater * 0.8;
    const n = 12;
    const centre = [v.x * s, floor * s, v.z * s];
    const yellow = new THREE.Color(palette.lava.hot).lerp(new THREE.Color(0xfff0a0), 0.4);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const b = ((i + 1) / n) * TAU;
      const rr = (k) => r * (0.9 + 0.2 * hash(island.seed + 23, k % n));
      const pa = [(v.x + Math.cos(a) * rr(i)) * s, floor * s, (v.z + Math.sin(a) * rr(i)) * s];
      const pb = [(v.x + Math.cos(b) * rr(i + 1)) * s, floor * s, (v.z + Math.sin(b) * rr(i + 1)) * s];
      mesh.tri(centre, pb, pa, () => [glowing(yellow.clone(), palette.lava.glow), glowing(hot.clone(), palette.lava.glow), glowing(hot.clone(), palette.lava.glow)]);
    }
  }
  // Facing up whatever the order of their points (seen from above).
  const p = mesh.positions;
  for (let i = 0; i < p.length; i += 9) {
    const ny = (p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]) - (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2]);
    if (ny < 0) {
      for (let k = 0; k < 3; k++) [p[i + 3 + k], p[i + 6 + k]] = [p[i + 6 + k], p[i + 3 + k]];
      for (let k = 0; k < 3; k++) [mesh.colors[i + 3 + k], mesh.colors[i + 6 + k]] = [mesh.colors[i + 6 + k], mesh.colors[i + 3 + k]];
      [mesh.glow[i / 3 + 1], mesh.glow[i / 3 + 2]] = [mesh.glow[i / 3 + 2], mesh.glow[i / 3 + 1]];
    }
  }
  const built = mesh.build(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.5 }));
  built.castShadow = false;
  built.name = 'lavaRivers';
  return built;
}

// Glowing lava cracks on the rim (island.lava.cracks): thin strips just over
// the ground, brighter in their middle.
function buildLavaCracks(island, s, palette) {
  const mesh = new FlatMesh();
  const lava = palette.lava && new THREE.Color(palette.lava.crack);
  for (const crack of (lava && island.lava?.cracks) || []) {
    for (let i = 0; i < crack.length - 1; i++) {
      const [ax, az] = crack[i];
      const [bx, bz] = crack[i + 1];
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const w = 0.03 * (1 - i / crack.length) + 0.012;
      const nx = (-(bz - az) / len) * w;
      const nz = ((bx - ax) / len) * w;
      const y = 0.004 * s;
      const c = () => glowing(lava.clone(), 0.9);
      const p = [[ax + nx, az + nz], [ax - nx, az - nz], [bx - nx * 0.7, bz - nz * 0.7], [bx + nx * 0.7, bz + nz * 0.7]].map(([x, z]) => [x * s, y, z * s]);
      mesh.tri(p[0], p[2], p[1], c);
      mesh.tri(p[0], p[3], p[2], c);
    }
  }
  const built = mesh.build(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.6 }));
  built.castShadow = false;
  built.name = 'lavaCracks';
  return built;
}

// A flowering bush (Thalassa): 2 to 4 round lumps of leaves, dotted with
// bright flowers (pink, magenta, orange, yellow) on their upper side.
function addBush(mesh, rock, s, palette) {
  const rand = (...k) => hash(rock.shape, ...k);
  const { leaf, flowers } = palette.bush;
  const size = rock.size * s * 1.6;
  const base = (rock.y ?? 0) * s - 0.02 * s;
  const lumps = 2 + Math.floor(rand(1) * 3);
  const shade = (c) => (a, b, d) => c.clone().multiplyScalar(1 + faceNormal(a, b, d)[1] * 0.2 + (rand(...centroid(a, b, d)) - 0.5) * 0.12);
  for (let k = 0; k < lumps; k++) {
    const angle = rock.rotation + (k / lumps) * TAU + rand(k, 2) * 0.6;
    const off = k === 0 ? 0 : size * (0.35 + rand(k, 3) * 0.2);
    const r = size * (k === 0 ? 0.5 : 0.32 + rand(k, 4) * 0.12);
    const cx = rock.x * s + Math.cos(angle) * off;
    const cz = rock.z * s + Math.sin(angle) * off;
    const cy = base + r * 0.75;
    const ico = new THREE.IcosahedronGeometry(1, 0);
    const pos = ico.getAttribute('position');
    const color = new THREE.Color(leaf[Math.floor(rand(k, 5) * leaf.length)]);
    const pts = [];
    for (let i = 0; i < pos.count; i++) {
      const f = (0.85 + 0.3 * hash(rock.shape + k, pos.getX(i), pos.getY(i), pos.getZ(i))) * r;
      pts.push([cx + pos.getX(i) * f, cy + Math.max(-0.7, pos.getY(i)) * f * 0.85, cz + pos.getZ(i) * f]);
    }
    for (let i = 0; i < pts.length; i += 3) mesh.tri(pts[i], pts[i + 1], pts[i + 2], shade(color));
    ico.dispose();
    // Flowers on the upper side of the lump.
    const count = 5 + Math.floor(rand(k, 6) * 4);
    for (let f = 0; f < count; f++) {
      const a = rand(k, f, 7) * TAU;
      const up = 0.35 + rand(k, f, 8) * 0.55; // height on the lump (0 = side, 1 = top)
      const side = Math.sqrt(1 - up * up);
      const flower = new THREE.Color(flowers[Math.floor(rand(k, f, 9) * flowers.length)]);
      addBall(mesh, [cx + Math.cos(a) * side * r * 1.02, cy + up * r * 0.88, cz + Math.sin(a) * side * r * 1.02], size * 0.1, () => glowing(flower.clone(), 0.1));
    }
  }
}

// Palm trees (Thalassa): a curved, ringed trunk, a crown of drooping fronds and
// a few coconuts. Some pale beach rocks among them.
function addPalm(mesh, rock, s, palette) {
  const rand = (...k) => hash(rock.shape, ...k);
  if (rand(0) < 0.12) {
    addRock(mesh, rock, s, palette);
    return;
  }
  if (rand(0) < 0.45 && palette.bush) {
    addBush(mesh, rock, s, palette);
    return;
  }
  const { trunk, leaf, coconut } = palette.palm;
  const size = rock.size * s;
  const bx = rock.x * s;
  const bz = rock.z * s;
  const by = (rock.y ?? 0) * s - 0.02 * s;
  const height = size * (3.3 + rand(1) * 1.3);
  // Palms lean out towards the sea (away from the island centre, so never
  // over the tiles); on a tile, only a little, any way.
  const onTile = !!rock.cell;
  const dir = onTile ? rand(2) * TAU : Math.atan2(rock.z, rock.x) + (rand(2) - 0.5) * 1.2;
  const lean = onTile ? 0.06 + rand(3) * 0.1 : 0.22 + rand(3) * 0.3; // how far the top leans out, share of the height
  const reach = onTile ? 0.8 : 1; // shorter fronds on a tile (they stay over it)
  const spine = (t) => [bx + Math.cos(dir) * lean * height * t * t, by + height * t, bz + Math.sin(dir) * lean * height * t * t];
  const shade = (base, k = 0.14) => (a, b, c) => base.clone().multiplyScalar(1 + faceNormal(a, b, c)[1] * k + (rand(...centroid(a, b, c)) - 0.5) * 0.1);
  // Trunk: 5 segments, 5 sides, thinner at the top, rings of two tones.
  const segments = 5;
  const ringAt = (t) => {
    const [x, y, z] = spine(t);
    const r = size * (0.12 - 0.045 * t);
    return Array.from({ length: 5 }, (_, i) => {
      const a = rock.rotation + (i / 5) * TAU;
      return [x + r * Math.cos(a), y, z + r * Math.sin(a)];
    });
  };
  for (let k = 0; k < segments; k++) {
    const low = ringAt(k / segments);
    const high = ringAt((k + 1) / segments);
    const color = new THREE.Color(trunk[k % trunk.length]);
    for (let i = 0; i < 5; i++) {
      const j = (i + 1) % 5;
      mesh.tri(low[j], low[i], high[i], shade(color));
      mesh.tri(low[j], high[i], high[j], shade(color));
    }
  }
  const top = spine(1);
  // Fronds: arched strips with a raised middle rib, seen from both sides.
  const fronds = 6 + Math.floor(rand(4) * 3);
  const both = (a, b, c, colorOf) => { mesh.tri(a, b, c, colorOf); mesh.tri(a, c, b, colorOf); };
  for (let f = 0; f < fronds; f++) {
    const angle = dir + (f / fronds) * TAU + (rand(f, 5) - 0.5) * 0.5;
    const length = size * (1.35 + rand(f, 6) * 0.45) * reach;
    const lift = 0.25 + rand(f, 7) * 0.2;
    const along = [Math.cos(angle), Math.sin(angle)];
    const side = [-along[1], along[0]];
    const steps = 4;
    const at = (u) => [top[0] + along[0] * length * u, top[1] + length * (lift * u - 0.85 * u * u), top[2] + along[1] * length * u];
    const width = (u) => size * 0.3 * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.1));
    const color = new THREE.Color(leaf[Math.floor(rand(f, 8) * leaf.length)]);
    for (let k = 0; k < steps; k++) {
      const u0 = k / steps;
      const u1 = (k + 1) / steps;
      const c0 = at(u0);
      const c1 = at(u1);
      const rib0 = [c0[0], c0[1] + width(u0) * 0.25, c0[2]];
      const rib1 = [c1[0], c1[1] + width(u1) * 0.25, c1[2]];
      const edge = (c, u, sign) => [c[0] + side[0] * width(u) * sign, c[1] - width(u) * 0.15, c[2] + side[1] * width(u) * sign];
      const tone = color.clone().multiplyScalar(1 - k * 0.06);
      for (const sign of [1, -1]) {
        both(rib0, edge(c0, u0, sign), edge(c1, u1, sign), shade(tone, 0.2));
        both(rib0, edge(c1, u1, sign), rib1, shade(tone, 0.2));
      }
    }
  }
  // Coconuts under the crown.
  const nuts = 2 + Math.floor(rand(9) * 2);
  const nut = new THREE.Color(coconut);
  for (let k = 0; k < nuts; k++) {
    const a = dir + (k / nuts) * TAU + 0.4;
    addBall(mesh, [top[0] + Math.cos(a) * size * 0.12, top[1] - size * 0.1, top[2] + Math.sin(a) * size * 0.12], size * 0.085, shade(nut));
  }
}

// A small low-poly ball (8 faces) at `centre`.
function addBall(mesh, [x, y, z], r, colorFor) {
  const p = [[r, 0, 0], [-r, 0, 0], [0, r, 0], [0, -r, 0], [0, 0, r], [0, 0, -r]].map(([a, b, c]) => [x + a, y + b, z + c]);
  const faces = [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]];
  for (const [a, b, c] of faces) mesh.tri(p[a], p[b], p[c], colorFor);
}

// Old flat crater marks on the ground (Luna, island.craters): a low rim, a
// darker floor, the outer slope fading into the ground colour.
function buildCraterMarks(island, edge, s, palette) {
  const mesh = new FlatMesh();
  if (!palette.crater || !(island.craters ?? []).length) return mesh.build(new THREE.MeshStandardMaterial());
  const groundColor = makeGroundColor(island, edge.map(([x, , z]) => [x, z]), palette);
  const foot = (x, z) => groundColor(x, z);
  // Rim and floor only a little off the ground colour: worn, old craters.
  const colors = (x, z) => {
    const g = groundColor(x, z);
    return {
      rim: g.clone().lerp(new THREE.Color(palette.crater.rim), 0.55),
      wall: g.clone().lerp(new THREE.Color(palette.crater.wall), 0.5),
      floor: g.clone().lerp(new THREE.Color(palette.crater.floor), 0.6),
      foot,
    };
  };
  island.craters.forEach((c, i) => addCrater(mesh, { ...c, h: Math.min(0.05, c.r * 0.05) }, s, colors(c.x, c.z), island.seed + 500 + i, 0.002));
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0 });
  const built = mesh.build(material);
  built.castShadow = false;
  return built;
}

// Lakes: water (Terra) or ice (Glacius) lying a little BELOW the ground, in
// a basin. The ground itself stays flat (buildings and tests rely on it): the
// depth is drawn as the camera would see a real basin (the camera only turns
// up and down, never around, so this is exact at the chosen angle):
// - seen from above at an angle, the water surface (depth d) appears shifted
//   towards the viewer by d / tan(elevation);
// - on the far side, the gap between the ground edge and that shifted surface
//   shows the inner bank (earth, sand, snow), from its top down to the water;
// - on the near side, the near bank hides the edge of the water;
// - the water gets darker towards the middle, where it is deepest.
// Settings per planet: palette.lake in render/planetLooks.js
//   { depth, water: [edge .. middle], bank: [top, waterline], shore, glow: [water, shore],
//     slope (how much smaller the water is than the basin), cracks (ice), foam (waterline) }.
// Two meshes: the water (glossy) and the banks with the shore (matte).

// Horizontal direction from the island to the camera, and the camera elevation.
export function viewOf(elevationDeg = CONFIG.camera.elevationDeg, azimuthDeg = CONFIG.camera.azimuthDeg) {
  const az = THREE.MathUtils.degToRad(azimuthDeg);
  return { toCamera: [Math.sin(az), Math.cos(az)], elevation: THREE.MathUtils.degToRad(elevationDeg) };
}

// Angles (about `centre`) where to sample a basin of outline `poly`: evenly
// spread, plus the outline corners (so the bank follows the outline exactly).
function basinAngles(poly, [cx, cz], samples = 48) {
  const list = Array.from({ length: samples }, (_, i) => (i / samples) * TAU - Math.PI);
  for (const [x, z] of poly) list.push(Math.atan2(z - cz, x - cx));
  list.sort((a, b) => a - b);
  return list.filter((a, i) => i === 0 || a - list[i - 1] > 1e-4);
}

// The look of a sunken basin of outline `poly` (cell units), seen from `view`:
// per angle about the apparent water centre, the radius of the ground edge
// (`edge`), of the apparent water surface before the near bank hides it (`full`)
// and of the water that is seen (`water`). Used for lakes (and streams).
export function sunkenBasin(poly, { depth, slope = 0.06 }, view = viewOf()) {
  const centre = [0, 0];
  for (const [x, z] of poly) { centre[0] += x / poly.length; centre[1] += z / poly.length; }
  const shift = depth / Math.tan(view.elevation);
  const apparent = [centre[0] + view.toCamera[0] * shift, centre[1] + view.toCamera[1] * shift];
  const about = (c) => poly.map(([x, z]) => [x - c[0], z - c[1]]);
  const fromApparent = about(apparent);
  const fromCentre = about(centre);
  const rays = basinAngles(poly, apparent).map((angle) => {
    const edge = polygonRadiusAt(fromApparent, angle);
    const full = Math.max(0.02, polygonRadiusAt(fromCentre, angle) - slope);
    return { angle, edge, full, water: Math.min(edge, full) };
  });
  return { centre, apparent, rays };
}

// --- Lagoon and waterfall (Thalassa) ---------------------------------------------

// A lagoon reaching the edge (lake.spill: the indices of its points on the
// edge): its outline with the lip following the real edge of the ground
// (`edge`: the ground edge ring, cell units), so the water runs right up to
// the brink. Returns { points, lip: [[x, z], ...] (along the edge, in order),
// onLip(i): is the side from point i to point i + 1 along the lip }.
function lagoonOutline(lake, edge) {
  const { points, spill } = lake;
  const n = points.length;
  const angleOf = ([x, z]) => Math.atan2(z, x);
  const ring = edge.map(([x, , z]) => ({ a: angleOf([x, z]), r: Math.hypot(x, z) })).sort((p, q) => p.a - q.a);
  const radiusAt = (a) => {
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % ring.length];
      let span = q.a - p.a;
      if (span <= 0) span += TAU;
      let d = a - p.a;
      if (d < 0) d += TAU;
      if (d <= span) return p.r + (q.r - p.r) * (d / span);
    }
    return ring[0].r;
  };
  const onEdge = (a) => [radiusAt(a) * Math.cos(a), radiusAt(a) * Math.sin(a)];
  const a0 = angleOf(points[spill[0]]);
  let a1 = angleOf(points[spill.at(-1)]);
  if (a1 < a0) a1 += TAU;
  const lip = [onEdge(a0)];
  for (const p of ring) {
    let a = p.a;
    while (a < a0) a += TAU;
    if (a > a0 + 1e-6 && a < a1 - 1e-6) lip.push(onEdge(a));
  }
  lip.sort((p, q) => ((angleOf(p) - a0 + 2 * TAU) % TAU) - ((angleOf(q) - a0 + 2 * TAU) % TAU));
  lip.push(onEdge(a1));
  // The outline: from the point after the lip around to the point before it, then the lip.
  const rest = [];
  for (let k = 1; k < n - spill.length + 1; k++) rest.push(points[(spill.at(-1) + k) % n]);
  const outline = [...rest, ...lip];
  const first = rest.length; // index of the first lip point in `outline`
  return { points: outline, lip, onLip: (i) => i >= first && i < outline.length - 1 };
}

// Shared by every waterfall: time for the flowing streaks, and the glow pass
// (the waterfall never feeds the bloom).
const waterfallUniforms = { time: { value: 0 } };

// The waterfall: a curtain of water pouring off the whole lip of a lagoon
// (`lip`: points along the edge, cell units), falling clear of the cliff (it
// bends out just enough to pass every bulge of the body), widening a little
// and fading away below the island. Animated streaks flow down it.
// `body`: positions of the body mesh (world units), to keep clear of it.
function buildWaterfall(island, lip, look, s, body) {
  const settings = look ?? {};
  const drop = island.depth * 0.6; // cells
  const rows = 16;
  // Columns along the lip, about 0.25 apart.
  const lengths = [0];
  for (let i = 1; i < lip.length; i++) lengths.push(lengths[i - 1] + Math.hypot(lip[i][0] - lip[i - 1][0], lip[i][1] - lip[i - 1][1]));
  const total = lengths.at(-1);
  const cols = Math.max(3, Math.ceil(total / 0.25));
  const along = (t) => {
    const d = t * total;
    let i = 1;
    while (i < lip.length - 1 && lengths[i] < d) i++;
    const f = (d - lengths[i - 1]) / Math.max(1e-9, lengths[i] - lengths[i - 1]);
    return [lip[i - 1][0] + (lip[i][0] - lip[i - 1][0]) * f, lip[i - 1][1] + (lip[i][1] - lip[i - 1][1]) * f];
  };
  const columns = Array.from({ length: cols + 1 }, (_, c) => {
    const [x, z] = along(c / cols);
    const d = Math.hypot(x, z) || 1;
    return { x, z, out: [x / d, z / d] };
  });
  const middle = along(0.5);
  // How far out the cliff reaches behind each column, per height band (cells).
  const band = (y) => Math.round(y / 0.12);
  const reach = new Map();
  for (let i = 0; i < body.length; i += 3) {
    const x = body[i] / s;
    const y = body[i + 1] / s;
    const z = body[i + 2] / s;
    for (const col of columns) {
      const side = Math.abs((x - col.x) * -col.out[1] + (z - col.z) * col.out[0]);
      if (side > 0.35) continue;
      const r = (x - col.x) * col.out[0] + (z - col.z) * col.out[1]; // out from the lip
      if (r < -1) continue;
      // Each point counts a little above and below it (the faces between rings).
      for (let b = band(y) - 3; b <= band(y) + 3; b++) reach.set(b, Math.max(reach.get(b) ?? -Infinity, r));
    }
  }
  const heightAt = (v) => 0.006 - v * drop;
  // How far out the water is at v (0 = lip, 1 = bottom): like water spilling
  // over a ledge, a gentle natural arc, pushed out just enough to pass every
  // bulge of the cliff (looking a little ahead), never coming back in.
  // It starts right on the brink and pours over the chamfer of the edge,
  // close to it (no gap between the lagoon and the falling water); below the
  // chamfer, it keeps well clear of the cliff.
  const samples = 60;
  const nearTop = (k) => heightAt(k / samples) > -BEVEL.drop - 0.08;
  const need = Array.from({ length: samples + 1 }, (_, k) => {
    const r = reach.get(band(heightAt(k / samples)));
    return r === undefined ? 0 : r + (nearTop(k) ? 0.03 : 0.15);
  });
  const profile = [0];
  for (let k = 1; k <= samples; k++) {
    let ahead = need[k];
    if (!nearTop(k)) for (let j = k; j <= Math.min(samples, k + 6); j++) ahead = Math.max(ahead, need[j]);
    profile.push(Math.max(profile.at(-1), ahead, 0.04 + 0.3 * Math.sqrt((k / samples) * drop)));
  }
  // Smoothed (no sharp kinks) below the brink, still never inside a bulge.
  const smooth = profile.map((_, k) => {
    if (k === 0) return 0;
    let sum = 0;
    let n = 0;
    for (let j = Math.max(1, k - 3); j <= Math.min(samples, k + 3); j++) { sum += profile[j]; n++; }
    return Math.max(sum / n, need[k]);
  });
  const outAt = (v) => {
    const x = Math.min(samples, v * samples);
    const i = Math.min(samples - 1, Math.floor(x));
    return smooth[i] + (smooth[i + 1] - smooth[i]) * (x - i);
  };
  const positions = [];
  const uvs = [];
  const index = [];
  for (let r = 0; r <= rows; r++) {
    const v = (r / rows) ** 1.3; // finer near the lip, where it curves
    const away = outAt(v);
    for (let c = 0; c <= cols; c++) {
      const col = columns[c];
      // Spreading a little as it falls.
      const x = col.x + col.out[0] * away + (col.x - middle[0]) * 0.45 * v;
      const z = col.z + col.out[1] * away + (col.z - middle[1]) * 0.45 * v;
      positions.push(x * s, heightAt(v) * s, z * s);
      uvs.push(c / cols, v);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * (cols + 1) + c;
      index.push(i, i + cols + 1, i + 1, i + 1, i + cols + 1, i + cols + 2);
    }
  }
  const material = new THREE.ShaderMaterial({
    uniforms: {
      time: waterfallUniforms.time,
      glowOnly: glowOnlyUniform,
      color: { value: new THREE.Color(settings.color ?? 0x7fe0ea) },
      foam: { value: new THREE.Color(settings.foam ?? 0xffffff) },
      opacity: { value: settings.opacity ?? 0.85 },
      // Streak columns: about 5 per tile of lip; thin clear sides.
      columns: { value: Math.max(4, Math.round(total * 5)) },
      edgeFade: { value: Math.min(0.25, 0.12 / Math.max(total, 0.3)) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float time;
      uniform bool glowOnly;
      uniform vec3 color;
      uniform vec3 foam;
      uniform float opacity;
      uniform float columns;
      uniform float edgeFade;
      varying vec2 vUv;
      void main() {
        if (glowOnly) discard; // never feeds the bloom
        // Streaks flowing down, each column at its own pace.
        float column = floor(vUv.x * columns);
        float flow = fract(vUv.y * 5.0 - time * (0.55 + 0.12 * fract(column * 0.618)) + column * 0.37 + sin(vUv.x * columns * 1.8) * 0.12);
        float streak = smoothstep(0.0, 0.12, flow) * smoothstep(0.5, 0.22, flow);
        vec3 c = mix(color, foam, 0.25 + 0.4 * streak * (1.0 - vUv.y * 0.6));
        // White foam at the lip, the water thinning into spray below.
        c = mix(foam, c, smoothstep(0.0, 0.07, vUv.y));
        float sides = smoothstep(0.0, edgeFade, vUv.x) * smoothstep(1.0, 1.0 - edgeFade, vUv.x);
        float fade = 1.0 - smoothstep(0.4, 1.0, vUv.y);
        gl_FragColor = vec4(c, opacity * fade * mix(0.35, 1.0, sides) * (0.8 + 0.2 * streak));
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  // Two meshes: the water (rows down to FALL_FIT), and its fading tail, left
  // out of the camera fit (userData.noFit, see render/camera.js): the island
  // keeps its size in the frame, the nearly clear tail may reach the margin.
  const split = Math.round(rows * FALL_FIT);
  const part = (fromRow, toRow, name) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(index.slice(fromRow * cols * 6, toRow * cols * 6));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.renderOrder = 1;
    // The streaks flow with the game's time (render/frameTime.js).
    mesh.onBeforeRender = () => { waterfallUniforms.time.value = frameTime(); };
    return mesh;
  };
  const group = new THREE.Group();
  group.name = 'waterfall';
  const tail = part(split, rows, 'waterfall-tail');
  tail.userData.noFit = true;
  group.add(part(0, split, 'waterfall-water'), tail);
  return group;
}

// Share of the waterfall rows (from the lip) that count in the camera fit.
export const FALL_FIT = 0.5;

function buildLakes(island, s, palette, view, body = [], edge = []) {
  const water = new FlatMesh();
  const banks = new FlatMesh();
  const look = palette.lake ?? {};
  const depth = look.depth ?? 0.12;
  const waterColors = (look.water ?? [0x7cc8ee, 0x4f9fd8]).map((c) => new THREE.Color(c));
  const [bankTop, bankLow] = (look.bank ?? [0x8a8a8a, 0x555555]).map((c) => new THREE.Color(c));
  const shoreColor = new THREE.Color(look.shore ?? 0xffffff);
  const [waterGlow, shoreGlow] = look.glow ?? [0.12, 0.05];
  const Y = { shore: 0.004 * s, bank: 0.005 * s, water: 0.006 * s, line: 0.007 * s };
  const jitter = (k, ...at) => 1 + (hash(island.seed + 9, ...at) - 0.5) * 2 * k;
  const colored = (c, glow) => () => glowing(c.clone(), glow);
  const blend = (list, t) => glowing(gradient(list, t), waterGlow);

  const waterfalls = new THREE.Group();
  waterfalls.name = 'waterfalls';
  (island.lakes ?? []).forEach((lake, index) => {
    // A lagoon: the water runs up to the brink along its lip, and pours off.
    const lagoon = lake.spill ? lagoonOutline(lake, edge) : null;
    const pts = lagoon ? lagoon.points : lake.points;
    if (lagoon) waterfalls.add(buildWaterfall(island, lagoon.lip, palette.waterfall, s, body));
    const lipPoints = new Set(lagoon?.lip ?? []);
    const basin = sunkenBasin(pts, { depth, slope: look.slope }, view);
    const { centre: [cx, cz], apparent: [ax, az], rays } = basin;
    const at = (ray, r, y) => [(ax + r * Math.cos(ray.angle)) * s, y, (az + r * Math.sin(ray.angle)) * s];

    // Shore: a thin band around the basin, on the ground (not along a lip).
    for (let i = 0; i < pts.length; i++) {
      if (lagoon?.onLip(i)) continue;
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      // Lip points stay on the brink (the shore never reaches past the edge).
      const out = (point, k) => {
        const f = lipPoints.has(point) ? 1 : k;
        return [(cx + (point[0] - cx) * f) * s, Y.shore, (cz + (point[1] - cz) * f) * s];
      };
      const c = () => glowing(shoreColor.clone().multiplyScalar(jitter(0.04, index, i)), shoreGlow);
      banks.tri(out(p, 1.12), out(q, 1), out(q, 1.12), c);
      banks.tri(out(p, 1.12), out(p, 1), out(q, 1), c);
    }

    for (let i = 0; i < rays.length; i++) {
      const a = rays[i];
      const b = rays[(i + 1) % rays.length];
      // Far bank: from the ground edge down to the waterline (where it shows).
      if (a.edge - a.water > 1e-3 || b.edge - b.water > 1e-3) {
        const top = bankTop.clone().multiplyScalar(jitter(0.05, index, i));
        const low = bankLow.clone().multiplyScalar(jitter(0.05, index, i, 1));
        const corner = (ray, r) => at(ray, r, Y.bank);
        banks.tri(corner(a, a.edge), corner(b, b.water), corner(b, b.edge), () => [top, low, top].map((c) => glowing(c.clone(), 0)));
        banks.tri(corner(a, a.edge), corner(a, a.water), corner(b, b.water), () => [top, low, low].map((c) => glowing(c.clone(), 0)));
      }
      // Water: rings towards the middle, coloured by how deep the water is
      // under each point (its place in the basin, not in what is seen).
      const rings = [1, 0.72, 0.42, 0.14];
      for (let k = 0; k < rings.length; k++) {
        const ra = Math.min(rings[k] * a.full, a.edge);
        const rb = Math.min(rings[k] * b.full, b.edge);
        const colA = blend(waterColors, 1 - ra / a.full);
        const colB = blend(waterColors, 1 - rb / b.full);
        if (k === rings.length - 1) {
          const middle = blend(waterColors, 1);
          water.tri(at(a, ra, Y.water), [ax * s, Y.water, az * s], at(b, rb, Y.water), () => [colA, middle, colB]);
          continue;
        }
        const ra2 = Math.min(rings[k + 1] * a.full, a.edge);
        const rb2 = Math.min(rings[k + 1] * b.full, b.edge);
        const colA2 = blend(waterColors, 1 - ra2 / a.full);
        const colB2 = blend(waterColors, 1 - rb2 / b.full);
        if (ra - ra2 < 1e-4 && rb - rb2 < 1e-4) continue; // hidden by the near bank
        water.tri(at(a, ra, Y.water), at(a, ra2, Y.water), at(b, rb2, Y.water), () => [colA, colA2, colB2]);
        water.tri(at(a, ra, Y.water), at(b, rb2, Y.water), at(b, rb, Y.water), () => [colA, colB2, colB]);
      }
      // Foam along the far waterline (where the bank shows).
      if (look.foam !== undefined) {
        const width = (ray) => Math.min(0.07, Math.max(0, ray.edge - ray.water) * 0.6);
        if (width(a) > 0.005 || width(b) > 0.005) {
          const foam = new THREE.Color(look.foam);
          water.tri(at(a, a.water, Y.line), at(a, a.water - width(a), Y.line), at(b, b.water - width(b), Y.line), colored(foam, waterGlow));
          water.tri(at(a, a.water, Y.line), at(b, b.water - width(b), Y.line), at(b, b.water, Y.line), colored(foam, waterGlow));
        }
      }
    }

    // Reflections of the sky (Aurora: the aurora): a few thin glowing
    // wavy streaks across the water, along the screen (left to right).
    if (look.reflections) {
      const rand = (...k) => hash(island.seed + 91, index, ...k);
      const across = [view.toCamera[1], -view.toCamera[0]]; // screen right, on the ground
      const inside = (x, z) => {
        const angle = Math.atan2(z - az, x - ax);
        const r = Math.hypot(x - ax, z - az);
        const ray = rays.reduce((best, ray) => (Math.abs(ray.angle - angle) < Math.abs(best.angle - angle) ? ray : best));
        return r < ray.water * 0.92;
      };
      const streaks = 4;
      for (let k = 0; k < streaks; k++) {
        const color = new THREE.Color(look.reflections[k % look.reflections.length]);
        const offset = ((k + 0.5) / streaks - 0.5) * 1.6 + (rand(k) - 0.5) * 0.2; // towards the viewer
        const width = 0.025 + rand(k, 1) * 0.025;
        let prev = null;
        for (let t = -2.5; t <= 2.5; t += 0.12) {
          const wave = Math.sin(t * 3.1 + k * 1.7) * 0.05;
          const x = ax + across[0] * t + view.toCamera[0] * (offset + wave);
          const z = az + across[1] * t + view.toCamera[1] * (offset + wave);
          const here = inside(x, z) ? [x, z] : null;
          if (prev && here) {
            const w = width * (0.6 + 0.4 * Math.sin(t * 2 + k));
            const [px, pz] = prev;
            const nx = view.toCamera[0] * w;
            const nz = view.toCamera[1] * w;
            const c = () => glowing(color.clone(), 0.55);
            water.tri([(px - nx) * s, Y.line, (pz - nz) * s], [(x - nx) * s, Y.line, (z - nz) * s], [(x + nx) * s, Y.line, (z + nz) * s], c);
            water.tri([(px - nx) * s, Y.line, (pz - nz) * s], [(x + nx) * s, Y.line, (z + nz) * s], [(px + nx) * s, Y.line, (pz + nz) * s], c);
          }
          prev = here;
        }
      }
    }

    // Ice: a few thin white cracks across the seen surface.
    if (look.cracks !== undefined) {
      const crack = new THREE.Color(look.cracks);
      const inside = (x, z) => {
        const angle = Math.atan2(z - az, x - ax);
        const r = Math.hypot(x - ax, z - az);
        const ray = rays.reduce((best, ray) => (Math.abs(ray.angle - angle) < Math.abs(best.angle - angle) ? ray : best));
        return r < ray.water * 0.85;
      };
      const rand = (...k) => hash(island.seed + 77, index, ...k);
      const count = 2 + Math.floor(rand(0) * 2);
      for (let c = 0; c < count; c++) {
        const angle = rand(c, 1) * TAU;
        const ray = rays[Math.floor(rand(c, 2) * rays.length)];
        let x = ax + Math.cos(ray.angle) * ray.water * rand(c, 3) * 0.6;
        let z = az + Math.sin(ray.angle) * ray.water * rand(c, 3) * 0.6;
        let heading = angle;
        for (let k = 0; k < 4; k++) {
          heading += (rand(c, k, 4) - 0.5) * 1.4;
          const len = 0.18 + rand(c, k, 5) * 0.22;
          const nx = x + Math.cos(heading) * len;
          const nz = z + Math.sin(heading) * len;
          if (!inside(nx, nz)) break;
          const w = 0.018 * (1 - k * 0.18);
          const px = -Math.sin(heading) * w;
          const pz = Math.cos(heading) * w;
          const A = [(x + px) * s, Y.line, (z + pz) * s];
          const B = [(x - px) * s, Y.line, (z - pz) * s];
          const C = [(nx - px * 0.6) * s, Y.line, (nz - pz * 0.6) * s];
          const D = [(nx + px * 0.6) * s, Y.line, (nz + pz * 0.6) * s];
          water.tri(A, B, C, colored(crack, waterGlow * 1.5));
          water.tri(A, C, D, colored(crack, waterGlow * 1.5));
          x = nx;
          z = nz;
        }
      }
    }
  });

  // Every face of the lakes points up (seen from above).
  const up = (mesh) => {
    const p = mesh.positions;
    for (let i = 0; i < p.length; i += 9) {
      const n = (p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]) - (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2]);
      if (n < 0) {
        for (let k = 0; k < 3; k++) [p[i + 3 + k], p[i + 6 + k]] = [p[i + 6 + k], p[i + 3 + k]];
        const c = mesh.colors;
        for (let k = 0; k < 3; k++) [c[i + 3 + k], c[i + 6 + k]] = [c[i + 6 + k], c[i + 3 + k]];
        const g = mesh.glow;
        [g[i / 3 + 1], g[i / 3 + 2]] = [g[i / 3 + 2], g[i / 3 + 1]];
      }
    }
    return mesh;
  };
  const waterMesh = up(water).build(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.1, flatShading: true }));
  waterMesh.castShadow = false;
  waterMesh.name = 'lakes';
  const bankMesh = up(banks).build(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true }));
  bankMesh.castShadow = false;
  bankMesh.name = 'lakeBanks';
  return { water: waterMesh, banks: bankMesh, waterfalls: waterfalls.children.length ? waterfalls : null };
}

// The tiles, drawn as slightly inset, see-through plates, so the grid is
// visible. Each tile is a little lighter or darker (TILE_LOOK): soft patches
// across the grid, a small difference per tile and a faint checkerboard, so
// the grid looks lively instead of one flat sheet.
export const TILE_LOOK = { opacity: 0.14, patches: 0.22, perTile: 0.09, checker: 0.05 };

function buildTiles(island, s, palette) {
  const positions = [];
  const colors = [];
  const inset = 0.06;
  const y = 0.01 * s;
  const base = new THREE.Color(palette.tile);
  const patches = valueNoise2D(deriveSeed(island.seed, 'tiles'));
  for (const cell of island.cells) {
    if (cell.lake) continue; // no plate on the water or the ice
    const [cx, cz] = cellCenter(island, cell.x, cell.z);
    const a = (0.5 - inset) * s;
    const x = cx * s;
    const z = cz * s;
    positions.push(
      x - a, y, z - a, x - a, y, z + a, x + a, y, z + a,
      x - a, y, z - a, x + a, y, z + a, x + a, y, z - a,
    );
    const shade = 1
      + (patches(cx / 2.5, cz / 2.5) - 0.5) * 2 * TILE_LOOK.patches
      + (hash(island.seed + 31, cell.x, cell.z) - 0.5) * 2 * TILE_LOOK.perTile
      + ((cell.x + cell.z) % 2 === 0 ? 1 : -1) * TILE_LOOK.checker;
    const color = base.clone().multiplyScalar(shade);
    for (let k = 0; k < 6; k++) colors.push(color.r, color.g, color.b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, transparent: true, opacity: TILE_LOOK.opacity, depthWrite: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.name = 'tiles';
  return mesh;
}

// Returns { group, tiles }: `group` holds all island meshes (tiles included),
// `tiles` is the tile grid mesh, to show or hide it.
// `view`: the camera direction the sunken lakes are drawn for (see viewOf).
export function buildIslandMeshes(island, { cellSize = 2, palette = getLook(island.planet).palette, view = viewOf() } = {}) {
  const s = cellSize;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0 });
  const group = new THREE.Group();
  group.name = 'island';
  const terrain = makeTerrain(island);
  const edge = groundEdge(island, terrain);

  const ground = buildGround(island, edge, terrain, s, palette).build(material);
  ground.name = 'ground';
  const body = buildBody(island, edge, s, palette).build(material);
  body.name = 'body';

  const rockMesh = new FlatMesh();
  const kind = getPlanet(island.planet ?? 'ares').terrain.rocks;
  const addSmall = { rock: addRock, shard: addShard, mushroom: addMushroom, tree: addTree, palm: addPalm, moonrock: addMoonrock, frostpine: addFrostPine, geode: addGeode, basalt: addBasalt }[kind];
  const groundColor = makeGroundColor(island, edge.map(([x, , z]) => [x, z]), palette);
  const shown = kind === 'moonrock' ? moonTiles(island.rocks) : island.rocks;
  for (const rock of shown) addSmall(rockMesh, rock, s, palette, groundColor);
  const rocks = rockMesh.build(material);
  rocks.name = 'rocks';

  const lakes = buildLakes(island, s, palette, view, body.geometry.getAttribute('position').array, edge);

  const tiles = buildTiles(island, s, palette);
  const craters = buildCraterMarks(island, edge, s, palette);
  craters.name = 'craters';
  group.add(ground, body, rocks, craters, lakes.water, lakes.banks, tiles);
  if (island.crystals?.length) group.add(buildCrystals(island, s, palette));
  if (island.lava?.cracks?.length) group.add(buildLavaCracks(island, s, palette));
  if (palette.lava && island.mountains[0]?.style === 'volcano') group.add(buildLavaRivers(island, terrain, s, palette));
  if (lakes.waterfalls) group.add(lakes.waterfalls);
  return { group, tiles };
}

// Points above the tiles, up to the tallest building (config.island.headroom),
// so the camera fit leaves room for buildings and never changes when one is added.
export function headroomPoints(island, config) {
  const s = config.cellSize;
  const h = config.island.headroom * s;
  const points = [];
  for (const cell of island.cells) {
    const [cx, cz] = cellCenter(island, cell.x, cell.z);
    for (const [dx, dz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
      points.push(new THREE.Vector3((cx + dx) * s, h, (cz + dz) * s));
    }
  }
  return points;
}
