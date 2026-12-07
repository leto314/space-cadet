// ENVIRONMENT TESTS: can the project run here? Node version, three.js and its
// addons, model files, licences, asset list, and the engine/renderer split.
// Run first in a new environment: node tests/run.js environment

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';

import { BUILDINGS, scaleOf, buildingModels, buildingLooks, TUNNEL, PLANETS, ROUTE, getTree } from '../engine/index.js';
import { createLightPool, lightSpot } from '../render/lightPool.js';
import { buildProc, PROC_MODELS } from '../render/procModels.js';
import { ATLAS_ROLES, KENNEY_ROLES, MODEL_LIGHTS } from "../render/buildingLook.js";
import { PLANET_LOOKS } from '../render/planetLooks.js';
import { CONFIG } from '../config.js';
import { listModels } from '../scripts/update-asset-manifest.js';
import * as THREE from '../vendor/three/three.module.js';
import { meshPieces, trimGeometry } from '../render/modelTrim.js';
import { LANDER_LEGS } from '../engine/catalog.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const modelsDir = join(root, 'assets', 'models');
const exists = (path) => existsSync(join(root, path));

// Checks that a glTF model and the files it needs (.bin, textures) exist.
function checkModel(path) {
  assert.ok(existsSync(join(modelsDir, path)), `missing assets/models/${path}`);
  if (!path.endsWith('.gltf')) return;
  const dir = path.slice(0, path.lastIndexOf('/') + 1);
  const gltf = JSON.parse(readFileSync(join(modelsDir, path), 'utf8'));
  for (const uri of [...(gltf.buffers ?? []), ...(gltf.images ?? [])].map((x) => x.uri)) {
    if (uri.startsWith('data:')) continue;
    assert.ok(existsSync(join(modelsDir, dir + uri)), `${path} needs missing file ${dir + uri}`);
  }
}

test('Node is version 18.19 or newer (20.6+ for Node 20): module hooks, to find three.js as the browser does (platform/node.js)', () => {
  const [major, minor] = process.versions.node.split('.').map(Number);
  const ok = major > 20 || (major === 20 && minor >= 6) || (major === 18 && minor >= 19) || major === 19;
  assert.ok(ok && typeof register === 'function', `Node ${process.versions.node} found, 18.19+ or 20.6+ needed`);
});

test('three.js and the addons in use are vendored', () => {
  for (const path of [
    'vendor/three/three.module.js',
    'vendor/three/LICENSE',
    'vendor/three/addons/loaders/GLTFLoader.js',
    'vendor/three/addons/utils/BufferGeometryUtils.js',
    'vendor/three/addons/postprocessing/EffectComposer.js',
    'vendor/three/addons/postprocessing/RenderPass.js',
    'vendor/three/addons/postprocessing/GTAOPass.js',
    'vendor/three/addons/postprocessing/OutputPass.js',
    'vendor/three/addons/postprocessing/ShaderPass.js',
    'vendor/three/addons/postprocessing/UnrealBloomPass.js',
    'vendor/three/addons/shaders/HorizontalTiltShiftShader.js',
    'vendor/three/addons/shaders/VerticalTiltShiftShader.js',
  ]) {
    assert.ok(exists(path), `missing ${path}`);
  }
});

test('three.js loads in Node (for maths in tests, no rendering)', async () => {
  const THREE = await import('../vendor/three/three.module.js');
  assert.equal(typeof THREE.OrthographicCamera, 'function');
});

test('every building model of the catalog exists, with its .bin and texture', () => {
  for (const type of BUILDINGS) for (const model of buildingModels(type)) checkModel(model);
});

// Bounding box of a model (world units, [min, max] of x, y, z), read from its
// file: the nodes' transforms and the min/max saved with each mesh.
function modelBox(path) {
  const file = join(modelsDir, path);
  let gltf;
  if (path.endsWith('.glb')) {
    const data = readFileSync(file);
    gltf = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString('utf8'));
  } else {
    gltf = JSON.parse(readFileSync(file, 'utf8'));
  }
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  // Only translations and scales are used by these packs; rotations would need more.
  const visit = (index, offset, scale) => {
    const node = gltf.nodes[index];
    assert.ok(!node.matrix && !(node.rotation ?? [0, 0, 0, 1]).slice(0, 3).some((v) => Math.abs(v) > 1e-6), `${path}: rotated node`);
    const s = (node.scale ?? [1, 1, 1]).map((v, k) => v * scale[k]);
    const o = (node.translation ?? [0, 0, 0]).map((v, k) => offset[k] + v * scale[k]);
    for (const primitive of gltf.meshes[node.mesh]?.primitives ?? []) {
      const accessor = gltf.accessors[primitive.attributes.POSITION];
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], o[k] + accessor.min[k] * s[k]);
        max[k] = Math.max(max[k], o[k] + accessor.max[k] * s[k]);
      }
    }
    for (const child of node.children ?? []) visit(child, o, s);
  };
  for (const index of gltf.scenes[gltf.scene ?? 0].nodes) visit(index, [0, 0, 0], [1, 1, 1]);
  return { min, max };
}

// Box of a building's parts, in world units around its footprint centre
// ({ min: [x, y, z], max }), with the parts' scale and turn, and the scale of
// the whole building (`scale`: scaleOf its type).
function partsBox(parts, lift = 0, scale = 1) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let part of parts) {
    // A model built in code (render/procModels.js): measured on the built model.
    if (part.proc) {
      const built = new THREE.Box3().setFromObject(buildProc({ ...part, position: undefined, scale: undefined, rotation: undefined }), true);
      part = { ...part, box: { min: built.min.toArray(), max: built.max.toArray() } };
    } else if (!existsSync(join(modelsDir, part.model))) continue; // reported by the test above
    const box = part.box ?? modelBox(part.model);
    const s = Array.isArray(part.scale) ? part.scale : [part.scale ?? 1, part.scale ?? 1, part.scale ?? 1];
    const [px, py, pz] = part.position ?? [0, 0, 0];
    const turn = ((part.rotation ?? 0) * Math.PI) / 180;
    for (const x of [box.min[0], box.max[0]]) {
      for (const y of [box.min[1], box.max[1]]) {
        for (const z of [box.min[2], box.max[2]]) {
          const [sx, sz] = [x * s[0], z * s[2]];
          const p = [px + sx * Math.cos(turn) + sz * Math.sin(turn), lift + py + y * s[1], pz - sx * Math.sin(turn) + sz * Math.cos(turn)];
          for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k], p[k] * scale);
            max[k] = Math.max(max[k], p[k] * scale);
          }
        }
      }
    }
  }
  return { min, max };
}

test('every building fits on its footprint and under the building headroom (the camera keeps room for it)', () => {
  const tile = CONFIG.cellSize;
  const headroom = CONFIG.island.headroom * CONFIG.cellSize;
  const modules = BUILDINGS.filter((t) => t.kind === 'module' && t.roof !== false);
  for (const type of BUILDINGS) {
    // Every look: variants and upgrades.
    for (const parts of buildingLooks(type)) {
      // Roofs stand on the highest module roof, at their module's size.
      const lift = type.kind === 'roof' ? Math.max(...modules.map((m) => m.roofHeight)) : 0;
      const { min, max } = partsBox(parts, lift, type.kind === 'roof' ? 1 : scaleOf(type));
      // Vehicles stand on their pad's footprint.
      const [w, d] = (type.kind === 'vehicle' ? BUILDINGS.find((t) => t.id === type.pad) : type).footprint ?? [1, 1];
      // KayKit modules are a little wider than a tile (their walls and doors):
      // they may reach a little over their footprint's edges, nothing more.
      const over = 0.12 * tile;
      assert.ok(Math.max(-min[0], max[0]) <= (w * tile) / 2 + over, `${type.id}: ${(max[0] - min[0]).toFixed(2)} wide along x, footprint ${w * tile}`);
      assert.ok(Math.max(-min[2], max[2]) <= (d * tile) / 2 + over, `${type.id}: ${(max[2] - min[2]).toFixed(2)} wide along z, footprint ${d * tile}`);
      assert.ok(min[1] > -0.05, `${type.id}: goes under the ground`);
      assert.ok(max[1] <= headroom, `${type.id}: ${max[1].toFixed(2)} high, the headroom is ${headroom}`);
    }
  }
});

test('each building at the size of its role: modules fill their tile, the solar panel about 70% of its 2 tiles, the cargo stack about 60% of its tile, the others in between', () => {
  const tile = CONFIG.cellSize;
  // Share of the footprint's width (its longer side) the building fills.
  const share = (id) => {
    const type = BUILDINGS.find((t) => t.id === id);
    const parts = type.variants ? Object.values(type.variants)[0] : type.parts;
    const { min, max } = partsBox(parts, 0, scaleOf(type));
    const [w, d] = type.footprint ?? [1, 1];
    return Math.max(max[0] - min[0], max[2] - min[2]) / (Math.max(w, d) * tile);
  };
  const ranges = {
    'base-module': [1, 1.2], habitat: [1, 1.2], workshop: [1, 1.2], farm: [0.85, 1], 'water-tank': [0.9, 1.05],
    'landing-pad': [0.9, 1], 'landing-pad-large': [0.9, 1],
    'solar-array': [0.62, 0.78], containers: [0.5, 0.7],
    dish: [0.7, 0.9], 'wind-turbine': [0.65, 0.85], lander: [0.7, 0.9],
    'research-lab': [1, 1.2], 'command-center': [1, 1.25], 'cargo-depot': [0.95, 1.1], 'eco-module': [0.95, 1.05],
    drill: [0.8, 0.95], greenhouse: [0.7, 0.85], generator: [0.7, 0.9], geothermal: [0.8, 1],
  };
  for (const [id, [lo, hi]] of Object.entries(ranges)) {
    const f = share(id);
    if (!Number.isFinite(f)) continue; // a missing model: reported by the first model test
    assert.ok(f >= lo && f <= hi, `${id}: fills ${(f * 100).toFixed(0)}% of its footprint, ${lo * 100}-${hi * 100}% wanted`);
  }
  // Modules, the network and the pads keep their own size: they meet exactly.
  for (const type of BUILDINGS.filter((t) => t.kind === 'module' || t.joins || t.kind === 'pad')) assert.equal(scaleOf(type), 1, `${type.id} is scaled`);
});

test('vehicles stand on their pad, roofs on the modules (they do not float or sink)', () => {
  for (const vehicle of BUILDINGS.filter((t) => t.kind === 'vehicle')) {
    const pad = BUILDINGS.find((t) => t.id === vehicle.pad);
    assert.ok(pad?.kind === 'pad', `${vehicle.id}: no pad ${vehicle.pad}`);
    const bottom = partsBox(vehicle.parts, 0, scaleOf(vehicle)).min[1];
    const padTop = partsBox(pad.parts, 0, scaleOf(pad)).max[1];
    assert.ok(Math.abs(bottom - padTop) < 0.1, `${vehicle.id}: bottom at ${bottom.toFixed(2)}, pad top at ${padTop.toFixed(2)}`);
  }
  for (const module of BUILDINGS.filter((t) => t.kind === 'module' && t.roof !== false)) {
    const top = partsBox(module.parts).max[1];
    if (!Number.isFinite(top)) continue; // missing model: reported by the first model test
    assert.ok(Math.abs(top - module.roofHeight) < 0.05, `${module.id}: roof at ${module.roofHeight}, top at ${top.toFixed(2)}`);
  }
});

test('roof pieces cover the whole module roof; the farm is under its dome; one model for the solar panel and the storage', () => {
  const get = (id) => BUILDINGS.find((t) => t.id === id);
  // The flat top of the KayKit modules is 1.88 wide (model units, modules at scale 1).
  const roofTop = 1.88;
  for (const roof of BUILDINGS.filter((t) => t.kind === 'roof')) {
    for (const parts of roof.variants ? Object.values(roof.variants) : [roof.parts]) {
      const { min, max } = partsBox(parts);
      const width = max[0] - min[0];
      assert.ok(Math.abs(width - roofTop) / roofTop < 0.05, `${roof.id}: ${width.toFixed(2)} wide on a ${roofTop.toFixed(2)} roof`);
    }
  }
  const [field, dome] = get('farm').parts.map((part) => partsBox([part]));
  assert.ok(get('farm').parts[1].model.endsWith('dome.gltf'), 'the farm has no dome');
  assert.ok(dome.max[0] - dome.min[0] >= (field.max[0] - field.min[0]) * 0.95, 'the dome does not cover the field');
  assert.deepEqual(get('solar-array').parts.map((p) => p.model), ['kaykit-space-base/solarpanel.gltf']);
  assert.deepEqual(get('containers').parts.map((p) => p.model), ['kaykit-space-base/cargo_A_stacked.gltf']);
});

test('tunnels: one straight piece per tile, exactly one tile long (they meet the modules, never overlap them); the farm is entered up to its dome', () => {
  const piece = partsBox([TUNNEL.straight]);
  assert.ok(Math.abs(piece.max[0] - piece.min[0] - CONFIG.cellSize) < 0.01, `a tunnel piece is ${(piece.max[0] - piece.min[0]).toFixed(2)} long`);
  assert.equal(Object.keys(TUNNEL).join(), 'straight', 'no other tunnel pieces (no collar between pieces)');
  const farm = BUILDINGS.find((t) => t.id === 'farm');
  const dome = partsBox([farm.parts[1]], 0, scaleOf(farm));
  const gap = CONFIG.cellSize - dome.max[0]; // from the footprint's edge to the dome
  assert.ok(farm.entry > gap && farm.entry < gap + 0.3, `the tunnel goes ${farm.entry.toFixed(2)} in, the dome is ${gap.toFixed(2)} in`);
});

test('each model pack ships its license', () => {
  assert.ok(exists('assets/models/kaykit-space-base/License.txt'));
  assert.ok(exists('assets/models/kenney-space-kit/License.txt'));
});

test('the asset list (manifest) matches the models on disk (else run: npm run assets)', () => {
  const manifest = JSON.parse(readFileSync(join(modelsDir, 'manifest.json'), 'utf8'));
  assert.deepEqual(manifest.models, listModels());
});

test('every model of the asset gallery has its files', () => {
  const { models } = JSON.parse(readFileSync(join(modelsDir, 'manifest.json'), 'utf8'));
  assert.ok(models.length > 0);
  for (const { path } of models) checkModel(path);
});

test('the engine does not depend on three.js or the browser', () => {
  const engineDir = join(root, 'engine');
  for (const file of readdirSync(engineDir).filter((f) => f.endsWith('.js'))) {
    const source = readFileSync(join(engineDir, file), 'utf8');
    assert.doesNotMatch(source, /from ['"](three|\.\.\/render|\.\.\/vendor)/, file);
    assert.doesNotMatch(source, /\b(window|document)\./, file);
  }
});

// The geometry of a one-mesh .gltf model (positions and triangles), read in Node.
function loadGeometry(path) {
  const file = join(modelsDir, path);
  const gltf = JSON.parse(readFileSync(file, 'utf8'));
  const bin = readFileSync(join(file, '..', gltf.buffers[0].uri));
  const read = (i) => {
    const accessor = gltf.accessors[i];
    const view = gltf.bufferViews[accessor.bufferView];
    const Type = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[accessor.componentType];
    const size = { SCALAR: 1, VEC3: 3 }[accessor.type];
    const start = bin.byteOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    return new Type(bin.buffer.slice(start, start + accessor.count * size * Type.BYTES_PER_ELEMENT));
  };
  const primitive = gltf.meshes[0].primitives[0];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(read(primitive.attributes.POSITION), 3));
  geometry.setIndex(new THREE.BufferAttribute(read(primitive.indices), 1));
  return geometry;
}

test('the landers lose their own legs (they stand on lander_base), and keep everything else', () => {
  for (const name of ['lander_A', 'lander_B']) {
    const geometry = loadGeometry(`kaykit-space-base/${name}.gltf`);
    const trimmed = trimGeometry(geometry, LANDER_LEGS);
    const before = meshPieces(geometry);
    const after = meshPieces(trimmed);
    // 4 legs, each: a foot, a joint, a strut and an upper strut.
    assert.equal(before.length - after.length, 16, `${name}: ${before.length - after.length} pieces removed`);
    for (const { box } of after) {
      const c = box.getCenter(new THREE.Vector3());
      const leg = box.max.y <= 0.5 && Math.abs(c.x) > 0.2 && Math.abs(c.z) > 0.2;
      assert.ok(!leg, `${name}: a leg is left at (${c.x.toFixed(2)}, ${c.z.toFixed(2)})`);
    }
    // The body (the big central piece) and the top are still there, the asset is untouched.
    assert.ok(after.some(({ box }) => box.min.y < 0.15 && box.max.y > 0.75 && Math.abs(box.getCenter(new THREE.Vector3()).x) < 0.1));
    assert.ok(new THREE.Box3().setFromBufferAttribute(trimmed.getAttribute('position')).max.y > 1.0);
    assert.equal(meshPieces(geometry).length, before.length);
  }
});

// --- The look of the buildings (render/buildingLook.js) ------------------------------

// Texture coordinates of every vertex of a KayKit model ([u, v], 0..1).
function modelUVs(path) {
  const file = join(modelsDir, path);
  const gltf = JSON.parse(readFileSync(file, 'utf8'));
  const bins = gltf.buffers.map((b) => readFileSync(join(modelsDir, path.split('/')[0], b.uri)));
  const uvs = [];
  for (const mesh of gltf.meshes) {
    for (const p of mesh.primitives) {
      const a = gltf.accessors[p.attributes.TEXCOORD_0];
      const view = gltf.bufferViews[a.bufferView];
      const buf = bins[view.buffer];
      const offset = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
      const stride = view.byteStride ?? 8;
      for (let i = 0; i < a.count; i++) uvs.push([buf.readFloatLE(offset + i * stride), buf.readFloatLE(offset + i * stride + 4)]);
    }
  }
  return uvs;
}
// The swatch of the atlas a texture point falls in ("r1c3"), and where in it (pixels).
const swatchOf = ([u, v]) => ({ cell: `r${Math.floor(v * 4)}c${Math.floor(u * 8)}`, x: (u * 8 - Math.floor(u * 8)) * 128, y: (v * 4 - Math.floor(v * 4)) * 256 });

const ROLES = ['hull', 'metal', 'dark', 'deep', 'accent', 'accent2', 'light', 'solar'];

test('every planet has its own building palette: every role, and a look of its own', () => {
  const seen = new Set();
  for (const { id } of PLANETS) {
    const look = PLANET_LOOKS[id].buildings;
    assert.equal(look.id, id);
    for (const role of ROLES) assert.ok(Number.isInteger(look[role]), `${id}: no ${role} colour`);
    assert.ok(look.lightLevel >= 0 && look.lightLevel <= 1, `${id}: light level ${look.lightLevel}`);
    const key = `${look.accent}|${look.accent2}|${look.light}`;
    assert.ok(!seen.has(key), `${id}: the same accents as another planet`);
    seen.add(key);
  }
  // The dark worlds light their bases more than the day worlds.
  assert.ok(PLANET_LOOKS.aurora.buildings.lightLevel > PLANET_LOOKS.terra.buildings.lightLevel);
  assert.ok(PLANET_LOOKS.pyros.buildings.lightLevel > PLANET_LOOKS.thalassa.buildings.lightLevel);
});

test('one palette for the whole base: nearly all of every KayKit building is painted from recoloured swatches', () => {
  // Swatches that keep their colour on purpose: plants, glass, solar cells, blues.
  const keep = new Set(['r2c0', 'r2c1', 'r2c3', 'r3c0', 'r3c3', 'r3c4', 'r3c5', 'r1c0', 'r1c1', 'r1c2', 'r1c5', 'r2c4', 'r2c5']);
  const kaykit = new Set(BUILDINGS.flatMap((t) => buildingModels(t)).filter((m) => m.startsWith('kaykit') && !m.endsWith('dome.gltf')));
  for (const path of kaykit) {
    if (!existsSync(join(modelsDir, path))) continue; // reported by the first model test
    const uvs = modelUVs(path);
    const other = uvs.filter((uv) => { const { cell } = swatchOf(uv); return !ATLAS_ROLES[cell] && !keep.has(cell); });
    assert.ok(other.length / uvs.length < 0.02, `${path}: ${((other.length / uvs.length) * 100).toFixed(0)}% painted from swatches without a role`);
  }
  // Kenney models: every colour they use has a role.
  const kenney = new Set(BUILDINGS.flatMap((t) => buildingModels(t)).filter((m) => m.startsWith('kenney')));
  for (const path of kenney) {
    const data = readFileSync(join(modelsDir, path));
    const gltf = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString('utf8'));
    for (const m of gltf.materials) assert.ok(KENNEY_ROLES[m.name], `${path}: the colour ${m.name} has no role`);
  }
});

test('the lights of the models are small parts of them: windows and indicator lights, never the body', () => {
  for (const [name, spec] of Object.entries(MODEL_LIGHTS)) {
    const uvs = modelUVs(`kaykit-space-base/${name}.gltf`);
    const rects = spec.map((s) => {
      const [, r, c, x0 = 0, x1 = 128, y0 = 0, y1 = 256] = s.match(/r(\d)c(\d)(?::(\d+)-(\d+))?(?::(\d+)-(\d+))?/).map((v) => (v === undefined ? undefined : Number(v)));
      return { cell: `r${r}c${c}`, x0, x1, y0, y1 };
    });
    const lit = uvs.filter((uv) => {
      const { cell, x, y } = swatchOf(uv);
      return rects.some((q) => q.cell === cell && x >= q.x0 && x <= q.x1 && y >= q.y0 && y <= q.y1);
    });
    const share = lit.length / uvs.length;
    // The lamp post: its heads are lamps (a quarter of it).
    const most = name === 'lights' ? 0.3 : 0.12;
    assert.ok(share > 0 && share < most, `${name}: ${(share * 100).toFixed(1)}% of it gives light`);
  }
});

test('models built in code (render/procModels.js): every one builds, in the colours of every planet', () => {
  for (const proc of PROC_MODELS) {
    for (const { id } of PLANETS) {
      const model = buildProc({ proc }, PLANET_LOOKS[id].buildings);
      let meshes = 0;
      model.traverse((o) => { if (o.isMesh) meshes++; });
      assert.ok(meshes > 0, `${proc} (${id}): empty`);
    }
  }
});

test('each planet has its own vehicle, except the dropship of Ares Prime and Thalassa; rockets tall on their pad (4.2 high at least: 4 times a module)', () => {
  const vehicles = ROUTE.map((id) => getTree(id).vehicle);
  assert.deepEqual(vehicles, ['rocket', 'moon-rocket', 'dropship', 'dropship', 'night-dropship', 'heavy-rocket', 'crystal-rocket', 'ember-rocket', 'starship']);
  for (const id of ['rocket', 'moon-rocket', 'heavy-rocket', 'crystal-rocket', 'ember-rocket']) {
    const type = BUILDINGS.find((t) => t.id === id);
    const { max } = partsBox(type.parts, 0, scaleOf(type));
    assert.ok(max[1] >= 4.2, `${id}: only ${max[1].toFixed(2)} high`);
  }
  const starship = BUILDINGS.find((t) => t.id === 'starship');
  assert.ok(partsBox(starship.upgrades.at(-1).parts).max[1] >= 4.5, 'the finished starship is the tallest');
});

test('the soft lights of the base are a fixed pool of point lights (adding a light would rebuild every shader): the best spots get them, the others stay dark', () => {
  const pool = createLightPool(4);
  const root = new THREE.Group();
  for (let i = 0; i < 6; i++) root.add(lightSpot([i, 1, 0], { color: 0xffffff, intensity: 1 + i, distance: 5, rank: i % 2 }));
  pool.update(root);
  assert.equal(pool.lights.length, 4);
  assert.equal(pool.group.children.length, 4);
  // Rank 0 first (x = 0, 2, 4), then rank 1.
  assert.deepEqual(pool.lights.map((l) => l.position.x).slice(0, 3).sort(), [0, 2, 4]);
  assert.ok(pool.lights.every((l) => l.intensity > 0));
  root.clear();
  root.add(lightSpot([0, 1, 0], { color: 0xffffff, intensity: 2, distance: 5 }));
  pool.update(root);
  assert.equal(pool.group.children.length, 4, 'the pool keeps its size');
  assert.deepEqual(pool.lights.map((l) => l.intensity), [2, 0, 0, 0]);
});
