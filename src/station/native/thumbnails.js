// The Build menu's pictures: each building standing on a small piece of its planet's island (like
// docs/station-inspiration/shop-buildings.png), drawn by the station's own renderer into an offscreen picture and
// read back as RGBA bytes (no canvas on the phone). One at a time, cached by planet and building.

import * as THREE from "three";

import { parseKey } from "../engine/index.js";
import { loadBuildingType } from "../render/buildings.js";
import { collectPoints } from "../render/camera.js";
import { getLook } from "../render/planetLooks.js";

const SIZE = 224;
const cache = new Map();
let queue = Promise.resolve();

// A piece of island: an octagonal slab of ground on a tapering cliff, flat-shaded like the island.
function islandChunk(palette, radius) {
  const group = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.96, radius * 0.16, 8, 1), new THREE.MeshStandardMaterial({ color: palette.ground?.[0] ?? 0x888888, roughness: 0.95, flatShading: true }));
  ground.position.y = -radius * 0.08;
  const cliffColor = palette.cliff?.[1] ?? palette.cliff?.[0] ?? 0x5a4a3a;
  const cliff = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.96, radius * 0.5, radius * 0.42, 8, 2), new THREE.MeshStandardMaterial({ color: cliffColor, roughness: 1, flatShading: true }));
  cliff.position.y = -radius * 0.16 - radius * 0.21;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.5, radius * 0.5, 8, 1), new THREE.MeshStandardMaterial({ color: palette.cliff?.[3] ?? palette.cliff?.[0] ?? 0x3a2e24, roughness: 1, flatShading: true }));
  tip.rotation.x = Math.PI;
  tip.position.y = -radius * 0.58 - radius * 0.25;
  const edge = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.985, radius * 0.025, 4, 8), new THREE.MeshStandardMaterial({ color: palette.groundEdge ?? palette.ground?.[0] ?? 0x777777, roughness: 1, flatShading: true }));
  edge.rotation.x = Math.PI / 2;
  edge.rotation.z = Math.PI / 8;
  group.add(ground, cliff, tip, edge);
  return group;
}

const toSrgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

async function draw(renderer, planet, key) {
  const look = getLook(planet);
  const { type, tier } = parseKey(key);
  const building = await loadBuildingType(type, tier, look.buildings);
  const box = new THREE.Box3().setFromObject(building);
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(size.x, size.z) * 0.62 + 0.3;
  building.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);

  const scene = new THREE.Scene();
  const chunk = islandChunk(look.palette, radius);
  scene.add(chunk, building);
  const lights = look.lights ?? {};
  scene.add(new THREE.HemisphereLight(lights.sky ?? 0xcbb4ff, lights.ground ?? 0x4a2238, (lights.hemi ?? 1.2) * 1.1));
  const sun = new THREE.DirectionalLight(lights.sun ?? 0xffdcb4, lights.sunIntensity ?? 2.6);
  sun.position.set(-8, 22, 14);
  const rim = new THREE.DirectionalLight(lights.rim ?? 0x9d74ff, (lights.rimIntensity ?? 1) * 1.2);
  rim.position.set(-10, 8, -18);
  scene.add(sun, rim);

  // The island's camera: 45 degrees around, looking down, everything in the frame.
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const distance = 60;
  const elevation = THREE.MathUtils.degToRad(32);
  camera.position.set(Math.cos(elevation) * Math.sin(Math.PI / 4) * distance, Math.sin(elevation) * distance + size.y * 0.35, Math.cos(elevation) * Math.cos(Math.PI / 4) * distance);
  camera.lookAt(0, size.y * 0.35, 0);
  camera.updateMatrixWorld();
  // Fitted to the real outline (every vertex), not to the corners of a box around it (far too loose in this view).
  const corners = collectPoints([scene]).map((p) => p.applyMatrix4(camera.matrixWorldInverse));
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const half = (Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2) * 1.04;
  Object.assign(camera, { left: cx - half, right: cx + half, top: cy + half, bottom: cy - half });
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
  // (The piece of island is drawn once: its geometry and materials go. The building's are shared with the base.)
  chunk.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });

  // Rows top first, light values to the screen's (sRGB, softly tone mapped as the island is).
  const data = new Uint8Array(raw.length);
  const row = SIZE * 4;
  for (let y = 0; y < SIZE; y++) {
    const from = (SIZE - 1 - y) * row;
    for (let x = 0; x < row; x += 4) {
      const a = raw[from + x + 3];
      for (let c = 0; c < 3; c++) {
        const linear = raw[from + x + c] / 255;
        const mapped = linear / (1 + linear * 0.35);
        data[y * row + x + c] = Math.round(Math.min(1, toSrgb(mapped * 1.12)) * 255);
      }
      data[y * row + x + 3] = a;
    }
  }
  return { width: SIZE, height: SIZE, data };
}

// The picture of building `key` ("solar-array", "cargo-depot@2") on `planet`: Promise<{ width, height, data }>.
export function buildingPicture(renderer, planet, key) {
  const id = `${planet}|${key}`;
  if (!cache.has(id)) {
    const job = queue.then(() => draw(renderer, planet, key));
    queue = job.catch(() => {}).then(() => new Promise((resolve) => { requestAnimationFrame(() => resolve()); setTimeout(resolve, 100); }));
    cache.set(id, job);
    job.catch(() => cache.delete(id));
  }
  return cache.get(id);
}
