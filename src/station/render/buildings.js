// three.js objects for buildings: the parts of a building put together
// (engine/catalog.js), and where a building of a base stands (its plan slot).

import * as THREE from 'three';
import { BUILDINGS, getBuildingType, buildingParts, scaleOf, tierOf, TUNNEL, cellCenter, cablePath, litLamps, footprintOf, getPlanet } from '../engine/index.js';
import { loadModel } from './models.js';
import { dressModel, glowOf } from './buildingLook.js';
import { buildBeacons, buildLamp, buildHalo } from './beacons.js';
import { buildProc } from './procModels.js';
import { lightSpot } from './lightPool.js';
import { getLook } from './planetLooks.js';

const DEG = Math.PI / 180;

function placePart(object, part) {
  object.position.fromArray(part.position ?? [0, 0, 0]);
  const s = part.scale ?? 1;
  if (Array.isArray(s)) object.scale.fromArray(s);
  else object.scale.setScalar(s);
  object.rotation.y = (part.rotation ?? 0) * DEG;
  return object;
}

// The parts of a building (model units, around its footprint centre), in
// the colours of the planet's `look` (planetLooks.js `buildings`).
export async function loadParts(parts, look = null) {
  const group = new THREE.Group();
  // A part is a model (in the planet's colours), or built in code (procModels.js).
  const models = await Promise.all(parts.map((p) => (p.proc
    ? buildProc(p, look)
    : loadModel(p.model, p.trim).then((m) => dressModel(m, p.model, look)))));
  parts.forEach((part, i) => {
    // Its model's name (animations.js finds its moving parts by it).
    if (part.model) models[i].userData.model = part.model.split('/').pop().replace(/\.(gltf|glb)$/, '');
    group.add(placePart(models[i], part));
  });
  return group;
}

// A building type as it looks when built (first variant), or at a tier, in
// the colours of a planet, for thumbnails.
export function loadBuildingType(typeId, tier = 1, look = null) {
  const type = getBuildingType(typeId);
  if (tier > 1) return loadParts(tierOf(type, tier).parts, look);
  return loadParts(type.variants ? Object.values(type.variants)[0] : type.parts, look);
}

// The look of the buildings on the planet of `base`.
export const lookOf = (base) => getLook(base.island.planet).buildings;

// World position of the middle of some tiles ([[x, z], ...]).
export function tilesCentre(island, tiles, cellSize) {
  const c = new THREE.Vector3();
  for (const [x, z] of tiles) {
    const [cx, cz] = cellCenter(island, x, z);
    c.x += (cx * cellSize) / tiles.length;
    c.z += (cz * cellSize) / tiles.length;
  }
  return c;
}

// The slot a building stands on, how high, and its turn (roofs: on their
// module, turned on their own if they have a front; vehicles: on their pad's
// slot, at the pad's height in the parts).
function standing(base, building) {
  const type = getBuildingType(building.type);
  if (type.kind === 'roof') {
    const moduleSlot = building.slot.replace(/\/roof$/, '');
    const module = base.buildings.find((b) => b.slot === moduleSlot);
    const slot = base.plan.slots.find((s) => s.id === moduleSlot);
    // Solar roofs face the way every solar panel of the island faces (plan.solarTurn).
    let rotation = !type.turns || type.turns.includes(slot.rotation) ? slot.rotation : type.turns[0];
    if (building.type === 'roof-solar' && base.plan.solarTurn !== undefined) rotation = base.plan.solarTurn;
    // Roofs are sized with their module.
    return { slot, rotation, lift: getBuildingType(module.type).roofHeight ?? 1, scale: scaleOf(module.type) };
  }
  const slot = base.plan.slots.find((s) => s.id === building.slot);
  return { slot, rotation: slot.rotation, lift: 0, scale: scaleOf(type) };
}

// A building of `base`, in place on the island.
export async function loadBuilding(base, building, cellSize) {
  const group = new THREE.Group();
  group.name = `building-${building.id}`;
  const look = lookOf(base);
  const inner = await loadParts(buildingParts(building), look);
  // Its small lights (those of its tier), and the soft light of a module.
  const type = getBuildingType(building.type);
  inner.add(buildBeacons(tierOf(type, building.tier ?? 1).beacons, look));
  const lamp = buildLamp(type.lamp, look);
  if (lamp) inner.add(lamp);
  const { slot, rotation, lift, scale } = standing(base, building);
  inner.position.y = lift;
  group.add(inner);
  group.position.copy(tilesCentre(base.island, slot.tiles, cellSize));
  group.rotation.y = rotation * 90 * DEG;
  group.scale.set(slot.mirror ? -scale : scale, scale, scale);
  return group;
}

// A building picked up to be moved (engine/moving.js), with what stands on
// it (roof, vehicle), as a see-through "ghost" turned `rotation`, its
// footprint centred on the origin: shown waiting beside the island and
// following the pointer while the player puts it down (render/baseView.js).
export async function loadGhost(base, id, rotation, cellSize) {
  const carrier = base.buildings.find((b) => b.id === id);
  const [w, d] = footprintOf(carrier.type, rotation);
  const tiles = [];
  for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) tiles.push([i, j]);
  // Its spot, as if it stood at the corner of the grid.
  const plan = { ...base.plan, slots: base.plan.slots.map((s) => (s.id === carrier.slot ? { ...s, tiles, rotation } : s)) };
  const riders = base.buildings.filter((b) => b !== carrier && (b.slot === carrier.slot || b.slot === `${carrier.slot}/roof`));
  const objects = await Promise.all([carrier, ...riders].map((b) => loadBuilding({ ...base, plan }, b, cellSize)));
  const group = new THREE.Group();
  group.name = `ghost-${id}`;
  const centre = tilesCentre(base.island, tiles, cellSize);
  for (const o of objects) {
    o.position.sub(centre);
    group.add(o);
  }
  ghostly(group);
  return group;
}

// The see-through copy of a material (one per material, shared).
const ghostMaterials = new Map();
export function ghostMaterial(m) {
  if (!ghostMaterials.has(m.uuid)) {
    const g = m.clone();
    g.transparent = true;
    g.opacity = Math.min(m.opacity ?? 1, 0.6);
    g.userData.ghost = true;
    ghostMaterials.set(m.uuid, g);
  }
  return ghostMaterials.get(m.uuid);
}

// The copy of a ghost material used while the building is being put down:
// tinted green or red through its emissive colour (render/baseView.js).
// One per material, shared: only one building is put down at a time.
const placingMaterials = new Map();
export function placingMaterial(m) {
  if (!placingMaterials.has(m.uuid)) {
    const t = m.clone();
    if (t.emissive) {
      t.emissiveMap = null;
      t.emissiveIntensity = 0.45;
    }
    placingMaterials.set(m.uuid, t);
  }
  return placingMaterials.get(m.uuid);
}

// See-through, no lights of its own, no shadow.
function ghostly(object) {
  const lights = [];
  object.traverse((o) => {
    if (o.isLight || o.name === 'lightSpot') lights.push(o);
    if (!o.isMesh) return;
    o.castShadow = false;
    o.receiveShadow = false;
    const next = (Array.isArray(o.material) ? o.material : [o.material]).map(ghostMaterial);
    o.material = Array.isArray(o.material) ? next : next[0];
  });
  for (const light of lights) light.removeFromParent();
}

// Everything the buildings of a planet can be drawn with, for compiling
// their shaders ahead of time (main.js): every building type at every tier
// and variant with its lights, tunnels and lamp posts in the planet's
// colours, and the see-through and tinted copies used to move a building.
// Without it, the first time a kind of building is built, picked up or put
// down, the picture froze (up to a second or more) while three.js compiled
// the shaders it needed.
export async function loadWarmUp(base) {
  const look = lookOf(base);
  const lists = [];
  for (const type of BUILDINGS) {
    if (type.variants) lists.push(...Object.values(type.variants).map((parts) => ({ parts, beacons: type.beacons })));
    else for (const tier of [1, ...(type.upgrades ?? []).map((u) => u.tier)]) lists.push(tierOf(type, tier));
  }
  const objects = await Promise.all(lists.map(async ({ parts, beacons }) => {
    const group = await loadParts(parts, look);
    group.add(buildBeacons(beacons, look));
    return group;
  }));
  for (const path of [TUNNEL.straight.model, LAMP.model]) objects.push(await dressModel(await loadModel(path), path, look));
  const group = new THREE.Group();
  group.name = 'warm-up';
  const seen = new Set();
  const add = (geometry, material) => {
    if (seen.has(material.uuid)) return;
    seen.add(material.uuid);
    group.add(new THREE.Mesh(geometry, material));
  };
  for (const object of objects) {
    object.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        add(o.geometry, m);
        add(o.geometry, ghostMaterial(m));
        add(o.geometry, placingMaterial(ghostMaterial(m)));
      }
    });
  }
  // The soft glow behind a building waiting to be put down (baseView.js).
  group.add(buildHalo(look.light ?? 0xffffff, 1, 0.22, { soft: true }));
  return group;
}

// The tunnels of the plan whose two ends stand: a straight piece per tunnel
// tile (each exactly one tile long: they meet the modules' walls, nothing
// overlaps), the last one stretched into a building standing back from its
// tiles' edge (the domed farm: `entry`).
export async function loadTunnels(base, cellSize) {
  const group = new THREE.Group();
  group.name = 'tunnels';
  const built = new Set(base.buildings.map((b) => b.slot));
  for (const tunnel of base.plan.tunnels) {
    if (!built.has(tunnel.from) || !built.has(tunnel.to)) continue;
    const turn = tunnel.axis === 'x' ? 0 : 90 * DEG;
    const points = tunnel.tiles.map((t) => tilesCentre(base.island, [t], cellSize));
    const hub = tilesCentre(base.island, base.plan.slots.find((s) => s.id === tunnel.from).tiles, cellSize);
    const entry = getBuildingType(base.plan.slots.find((s) => s.id === tunnel.to).type).entry ?? 0;
    // Direction of the tunnel, from the hub to the building.
    const dir = points[0].clone().sub(hub).setY(0).normalize();
    const length = cellSize; // one piece per tile
    const model = await dressModel(await loadModel(TUNNEL.straight.model), TUNNEL.straight.model, lookOf(base));
    points.forEach((at, i) => {
      const last = i === points.length - 1;
      const stretch = last ? (length + entry) / length : 1;
      const piece = placePart(i === 0 ? model : model.clone(), TUNNEL.straight);
      piece.scale.x *= stretch;
      const holder = new THREE.Group();
      holder.add(piece);
      // A stretched piece keeps its start on the tile's edge.
      holder.position.copy(at).addScaledVector(dir, last ? entry / 2 : 0);
      holder.rotation.y = turn;
      group.add(holder);
    });
  }
  return group;
}

// The lamp posts of the base (engine litLamps: they come with the
// buildings, none on a new base), on the planets where the base's lights
// count (lightLevel from LAMP.minLight: not on Thalassa) or that have
// nights (engine planets `day.cycle`: on Terra they stand unlit by day, and
// light up at night, render/baseView.js setDaylight):
// KayKit's lamp, stretched into a tall post, its light band glowing in the
// planet's light colour, a halo around it and a light on the ground.
export const LAMP = { model: 'kaykit-space-base/lights.gltf', scale: [0.9, 1.6, 0.9], head: 0.88, minLight: 0.45, band: 0.55 };
export async function loadLamps(base, cellSize) {
  const group = new THREE.Group();
  group.name = 'lamps';
  const look = lookOf(base);
  const lamps = litLamps(base);
  const dayLit = (look.lightLevel ?? 0.5) >= LAMP.minLight;
  if ((!dayLit && !getPlanet(base.island.planet).day.cycle) || !lamps.length) return group;
  group.userData.dayLit = dayLit;
  const model = await dressModel(await loadModel(LAMP.model), LAMP.model, look);
  // Its light band glows softly (a bright band would make a hot spot).
  model.traverse((o) => {
    if (!o.isMesh || !o.material.emissiveMap) return;
    if (!lampMaterials.has(o.material.uuid)) {
      const m = o.material.clone();
      m.emissiveIntensity *= LAMP.band;
      m.userData.lampBand = m.emissiveIntensity; // (dimmed by day where lamps are off: setDaylight)
      lampMaterials.set(o.material.uuid, m);
    }
    o.material = lampMaterials.get(o.material.uuid);
  });
  const half = base.island.gridSize / 2;
  const head = LAMP.head * LAMP.scale[1];
  const level = look.lightLevel ?? 0.5;
  lamps.forEach(([x, z], i) => {
    const post = new THREE.Group();
    const lamp = i === 0 ? model : model.clone();
    lamp.scale.fromArray(LAMP.scale);
    lamp.rotation.y = (i * 37 * Math.PI) / 180;
    post.add(lamp);
    // A wide, faint halo (light in the air), and a wide soft light on the ground.
    // (Where the lights shine a lot, the halo is wider and fainter: a soft
    // glow, not a bright blob; as it was at Terra's level, 0.35.)
    const halo = buildHalo(look.lamp ?? look.light, 2.48 + 2.3 * (level - 0.35), 0.156 - 0.1 * (level - 0.35), { soft: true });
    halo.position.y = head;
    halo.userData.lamp = true;
    post.add(halo);
    // Its light on the ground: wider and softer where the lights shine a lot.
    const spot = lightSpot([0, head + 0.3, 0], { color: look.lamp ?? look.light, intensity: 0.9 * glowOf(look) * (1 - 0.35 * Math.max(0, level - 0.35)), distance: 7 + 3 * Math.max(0, level - 0.35), decay: 1, rank: 1 });
    spot.userData.light.lamp = true;
    post.add(spot);
    post.position.set((x - half) * cellSize, 0, (z - half) * cellSize);
    group.add(post);
  });
  return group;
}
const lampMaterials = new Map();

// The cables of the plan whose two ends stand: a thin tube lying on the
// ground, from the building to the hub, over the tiles of its way (planned by
// the engine: nothing is ever built on them). Drawn loose, not as a rigid
// line through the tiles' centres:
// - pulled taut where it can: it runs straight across its tiles wherever the
//   straight line stays on them (a staircase of right angles becomes one
//   diagonal run);
// - its bends are smooth curves, with a little slack (a gentle wave);
// - cables sharing tiles lie side by side.
const WIRE = { radius: 0.05, height: 0.06, spread: 0.14, slack: 0.12, color: 0x3a3f4b };
const wireMaterials = new Map();
// The cables in the planet's dark colour.
const wireMaterial = (look) => {
  const color = look?.deep ?? WIRE.color;
  if (!wireMaterials.has(color)) wireMaterials.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.2 }));
  return wireMaterials.get(color);
};

export function buildWires(base, cellSize) {
  const group = new THREE.Group();
  group.name = 'wires';
  const built = new Set(base.buildings.map((b) => b.slot));
  const slotOf = (id) => base.plan.slots.find((s) => s.id === id);
  const centreOf = (tiles) => {
    const c = tilesCentre(base.island, tiles, cellSize);
    return [c.x / cellSize, c.z / cellSize];
  };
  base.plan.wires.forEach((wire, i) => {
    if (!built.has(wire.from) || !built.has(wire.to)) return;
    const from = slotOf(wire.from);
    const to = slotOf(wire.to);
    // The tiles the cable may cross: its own way, and the two buildings'.
    const squares = [...wire.tiles, ...from.tiles, ...to.tiles].map(([x, z]) => centreOf([[x, z]]));
    const inside = (x, z) => squares.some(([cx, cz]) => Math.abs(x - cx) <= 0.5 && Math.abs(z - cz) <= 0.5);
    const points = [centreOf(from.tiles), ...wire.tiles.map((t) => centreOf([t])), centreOf(to.tiles)];
    const path = cablePath(points, inside);
    // Side by side with the other cables; a gentle wave across its way (its
    // slack), none at both ends.
    const shift = ((i % 3) - 1) * WIRE.spread / cellSize;
    const curve = new THREE.CatmullRomCurve3(path.map(([x, z]) => new THREE.Vector3(x + shift, 0, z + shift)), false, 'centripetal');
    const length = curve.getLength();
    const samples = Math.max(8, Math.ceil(length * 12));
    const wave = (i * 1.7) % (2 * Math.PI);
    const pts = curve.getSpacedPoints(samples).map((p, k, all) => {
      const t = k / samples;
      const ahead = all[Math.min(samples, k + 1)].clone().sub(all[Math.max(0, k - 1)]).normalize();
      const side = new THREE.Vector3(-ahead.z, 0, ahead.x);
      const sway = Math.sin(t * Math.PI) * Math.sin(t * length * 2.2 + wave) * WIRE.slack;
      return new THREE.Vector3((p.x + side.x * sway) * cellSize, WIRE.height, (p.z + side.z * sway) * cellSize);
    });
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), samples * 2, WIRE.radius, 6, false), wireMaterial(lookOf(base)));
    tube.castShadow = true;
    group.add(tube);
  });
  return group;
}
