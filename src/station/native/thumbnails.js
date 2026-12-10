// The Base page's pictures, drawn by the station's own renderer into an offscreen picture and read back as RGBA
// bytes (no canvas on the phone). One at a time, cached.
//   buildingPicture   a building seen close, on a thin, irregular piece of its planet's ground (like
//                     docs/station-inspiration/shop-buildings.png: the ground only sets it in its world)
//   crewPicture       a crew member, standing, its face and its suit (what will be personalised later)

import * as THREE from "three";

import { createRng, deriveSeed, parseKey } from "../engine/index.js";
import { loadBuildingType } from "../render/buildings.js";
import { collectPoints } from "../render/camera.js";
import { crewModel } from "../render/crew.js";
import { getLook } from "../render/planetLooks.js";

const SIZE = 256;
const cache = new Map();
let queue = Promise.resolve();

// A thin, irregular slab of ground under a building (`radius` round its middle): a top in the planet's ground
// colour, a shallow rim of cliff, flat-shaded like the island. Its outline wanders (`seed`), never a regular disc.
function groundChunk(palette, radius, seed) {
  const rng = createRng(deriveSeed(seed, "chunk"));
  const sides = 11;
  const rim = Array.from({ length: sides }, (_, i) => {
    const a = (i / sides) * Math.PI * 2 + (rng.next() - 0.5) * 0.25;
    const r = radius * (0.86 + rng.next() * 0.22);
    return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r);
  });
  const top = 0;
  const depth = radius * 0.13;
  const positions = [];
  const colors = [];
  const ground = new THREE.Color(palette.ground?.[0] ?? 0x888888);
  const groundDark = new THREE.Color(palette.ground?.[1] ?? palette.ground?.[0] ?? 0x777777);
  const cliff = new THREE.Color(palette.cliff?.[1] ?? palette.cliff?.[0] ?? 0x5a4a3a);
  const cliffDark = new THREE.Color(palette.cliff?.[3] ?? palette.cliff?.[0] ?? 0x3a2e24);
  const push = (p, c) => { positions.push(p.x, p.y, p.z); colors.push(c.r, c.g, c.b); };
  const v = (p, y) => new THREE.Vector3(p.x, y, p.y);
  for (let i = 0; i < sides; i++) {
    const a = rim[i];
    const b = rim[(i + 1) % sides];
    // The top: a fan from the middle, each slice a touch lighter or darker (flat, low-poly).
    const shade = ground.clone().lerp(groundDark, rng.next() * 0.5);
    push(new THREE.Vector3(0, top, 0), shade); push(v(b, top), shade); push(v(a, top), shade);
    // The rim: down a little, pulled in, with a dent here and there.
    const dip = depth * (0.7 + rng.next() * 0.6);
    const inA = a.clone().multiplyScalar(0.82);
    const inB = b.clone().multiplyScalar(0.82);
    const side = cliff.clone().lerp(cliffDark, rng.next() * 0.6);
    push(v(a, top), side); push(v(b, top), side); push(v(inB, -dip), side);
    push(v(a, top), side); push(v(inB, -dip), side); push(v(inA, -dip), side);
    // The underside, closed (seen a little from some angles).
    const under = cliffDark;
    push(new THREE.Vector3(0, -depth * 1.3, 0), under); push(v(inA, -dip), under); push(v(inB, -dip), under);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }));
}

function lightsOf(scene, look) {
  const lights = look.lights ?? {};
  scene.add(new THREE.HemisphereLight(lights.sky ?? 0xcbb4ff, lights.ground ?? 0x4a2238, (lights.hemi ?? 1.2) * 1.1));
  const sun = new THREE.DirectionalLight(lights.sun ?? 0xffdcb4, lights.sunIntensity ?? 2.6);
  sun.position.set(-8, 22, 14);
  const rim = new THREE.DirectionalLight(lights.rim ?? 0x9d74ff, (lights.rimIntensity ?? 1) * 1.2);
  rim.position.set(-10, 8, -18);
  scene.add(sun, rim);
}

const toSrgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

// `scene` seen by `camera` (an orthographic camera, placed): fitted to what it holds, drawn, read back as
// { width, height, data } (rows top first, sRGB, softly tone mapped as the island is). `margin`: room left
// round it (a share), `shift`: where its middle goes up or down (a share of the picture).
function snapshot(renderer, scene, camera, { margin = 1.04, fitTo = [scene], shiftY = 0 } = {}) {
  camera.updateMatrixWorld();
  const corners = collectPoints(fitTo).map((p) => p.applyMatrix4(camera.matrixWorldInverse));
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const half = (Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2) * margin;
  Object.assign(camera, { left: cx - half, right: cx + half, top: cy + half - shiftY * half * 2, bottom: cy - half - shiftY * half * 2 });
  camera.updateProjectionMatrix();

  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { samples: 0 });
  const before = { target: renderer.getRenderTarget(), color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), shadows: renderer.shadowMap.autoUpdate };
  renderer.shadowMap.autoUpdate = false;
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  const raw = new Uint8Array(SIZE * SIZE * 4);
  renderer.readRenderTargetPixels(target, 0, 0, SIZE, SIZE, raw);
  renderer.setRenderTarget(before.target);
  renderer.setClearColor(before.color, before.alpha);
  renderer.shadowMap.autoUpdate = before.shadows;
  target.dispose();

  const data = new Uint8Array(raw.length);
  const row = SIZE * 4;
  for (let y = 0; y < SIZE; y++) {
    const from = (SIZE - 1 - y) * row;
    for (let x = 0; x < row; x += 4) {
      for (let c = 0; c < 3; c++) {
        const linear = raw[from + x + c] / 255;
        const mapped = linear / (1 + linear * 0.35);
        data[y * row + x + c] = Math.round(Math.min(1, toSrgb(mapped * 1.12)) * 255);
      }
      data[y * row + x + 3] = raw[from + x + 3];
    }
  }
  return { width: SIZE, height: SIZE, data };
}

async function drawBuilding(renderer, planet, key) {
  const look = getLook(planet);
  const { type, tier } = parseKey(key);
  const building = await loadBuildingType(type, tier, look.buildings);
  const box = new THREE.Box3().setFromObject(building);
  const size = box.getSize(new THREE.Vector3());
  building.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  const scene = new THREE.Scene();
  const chunk = groundChunk(look.palette, Math.max(size.x, size.z) * 0.6 + 0.25, key.length * 31 + key.charCodeAt(0));
  scene.add(chunk, building);
  lightsOf(scene, look);
  // The island's camera, closer: 45 degrees round, looking down, the building filling the card.
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const distance = 60;
  const elevation = THREE.MathUtils.degToRad(30);
  camera.position.set(Math.cos(elevation) * Math.sin(Math.PI / 4) * distance, Math.sin(elevation) * distance + size.y * 0.4, Math.cos(elevation) * Math.cos(Math.PI / 4) * distance);
  camera.lookAt(0, size.y * 0.4, 0);
  const picture = snapshot(renderer, scene, camera, { margin: 1.02 });
  // (The piece of ground is drawn once: its geometry and material go. The building's are shared with the base.)
  chunk.geometry.dispose();
  chunk.material.dispose();
  return picture;
}

async function drawCrew(renderer, planet, look) {
  const scene = new THREE.Scene();
  const astronaut = crewModel({ persona: look.persona, suit: look.suit ?? "white", stripe: look.stripe ?? "none", helmet: false, lamp: look.lamp });
  astronaut.rotation.y = 0.45;
  scene.add(astronaut);
  lightsOf(scene, getLook(planet));
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  camera.position.set(0, 2.2, 10);
  camera.lookAt(0, 0.5, 0);
  return snapshot(renderer, scene, camera, { margin: 1.08 });
}

function queued(id, job) {
  if (!cache.has(id)) {
    const run = queue.then(job);
    queue = run.catch(() => {}).then(() => new Promise((resolve) => { requestAnimationFrame(() => resolve()); setTimeout(resolve, 100); }));
    cache.set(id, run);
    run.catch(() => cache.delete(id));
  }
  return cache.get(id);
}

// The picture of building `key` ("solar-array", "cargo-depot@2") on `planet`: Promise<{ width, height, data }>.
export function buildingPicture(renderer, planet, key) {
  return queued(`building|${planet}|${key}`, () => drawBuilding(renderer, planet, key));
}

// The picture of a crew member (`look`: { persona, suit, stripe, lamp }) on `planet`.
export function crewPicture(renderer, planet, look) {
  return queued(`crew|${planet}|${JSON.stringify(look)}`, () => drawCrew(renderer, planet, look));
}
