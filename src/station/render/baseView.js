// Draws a base state: the island (built from the engine's island data), the
// buildings on their planned spots, the tunnels and cables between built
// buildings, and a highlight of tiles (where a building would go). It only reads the state;
// all decisions are made by the engine.

import * as THREE from 'three';
import { cellCenter, storedBuildings, getPlanet, crewWays, trailsOf, crewAt, crewDays, gravityOf, hopOf, GAIT } from '../engine/index.js';
import { buildIslandMeshes, headroomPoints, viewOf } from './islandMesh.js';
import { loadBuilding, loadTunnels, loadLamps, buildWires, loadGhost, placingMaterial, tilesCentre } from './buildings.js';
import { attachAnimations, appear } from './animations.js';
import { buildHalo, haloMap } from './beacons.js';
import { buildCrew } from './crew.js';
import { buildTrails } from './trails.js';
import { createLightPool } from './lightPool.js';
import { getLook } from './planetLooks.js';

export function createBaseView(config) {
  const root = new THREE.Group();
  const islandGroup = new THREE.Group();
  const buildingGroup = new THREE.Group();
  const highlightGroup = new THREE.Group();
  const yardGroup = new THREE.Group();
  yardGroup.name = 'yard';
  const placingGroup = new THREE.Group();
  placingGroup.name = 'placing';
  // The soft lights of the base: a fixed pool (see lightPool.js).
  const lightPool = createLightPool();
  root.add(islandGroup, buildingGroup, highlightGroup, yardGroup, placingGroup, lightPool.group);
  let island = null;
  let tiles = null;
  let showTiles = true;
  let buildingsRequest = 0;
  // The camera elevation the sunken lakes are drawn for (see islandMesh.js).
  let elevationDeg = config.camera.elevationDeg;

  // The meshes of `island`, built ahead (a landing is prepared while
  // cruising, render/flight.js): setIsland(island, meshes) then only shows them.
  function prepareIsland(newIsland) {
    return { island: newIsland, meshes: buildIslandMeshes(newIsland, { cellSize: config.cellSize, view: viewOf(elevationDeg, config.camera.azimuthDeg) }) };
  }

  function setIsland(newIsland, prepared = null) {
    island = newIsland;
    islandGroup.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
    islandGroup.clear();
    buildingGroup.clear();
    yardGroup.clear();
    lightPool.update(buildingGroup);
    clearPlacing();
    highlight(null);
    const meshes = prepared?.island === island ? prepared.meshes : buildIslandMeshes(island, { cellSize: config.cellSize, view: viewOf(elevationDeg, config.camera.azimuthDeg) });
    tiles = meshes.tiles;
    tiles.visible = showTiles;
    islandGroup.add(meshes.group);
  }

  // Every building of `base` on its spot, and the tunnels between built
  // modules. `fresh`: the id of a building just built (it drops into place),
  // upgraded (`upgraded`: it bounces) or put down after a move (`moved`: it
  // bounces too, without the fall: it is already where the player clicked).
  let leftovers = [];
  async function setBuildings(base, { fresh = null, upgraded = false, moved = false } = {}) {
    // Snapshot: the list can grow while the models load.
    const request = ++buildingsRequest;
    // Buildings put aside to be moved are not on the island: they wait in
    // the yard (see yardSpot), see-through.
    const standing = base.buildings.filter((b) => !b.stored);
    const stored = storedBuildings(base);
    const snapshot = { ...base, buildings: standing, plan: structuredClone(base.plan) };
    const full = { ...base, buildings: [...base.buildings], plan: snapshot.plan };
    const [objects, tunnels, lamps, ghosts] = await Promise.all([
      Promise.all(standing.map((b) => loadBuilding(snapshot, b, config.cellSize))),
      loadTunnels(snapshot, config.cellSize),
      loadLamps(snapshot, config.cellSize),
      Promise.all(stored.map((b) => loadGhost(full, b.id, slotRotation(full, b), config.cellSize))),
    ]);
    if (request !== buildingsRequest) return; // a newer call will draw
    // What the old drawing had of its own goes, one drawing later: disposing a material at once let three.js
    // drop its shader, built again a moment later for the new one just like it (a freeze on the phone, which
    // compiles shaders slowly), at every build or move.
    for (const dispose of leftovers) dispose();
    leftovers = [];
    buildingGroup.traverse((o) => {
      if (o.name === 'wires') o.traverse((w) => { if (w.geometry) leftovers.push(() => w.geometry.dispose()); });
      if (o.name.startsWith('trails-')) leftovers.push(() => { o.geometry.dispose(); o.material.dispose(); });
      // (The crew's skeletons and shadows are its own; its merged geometry is shared: render/crew.js rig.)
      if (o.isSkinnedMesh) leftovers.push(() => o.skeleton.dispose());
      if (o.name === 'crew-shadows') leftovers.push(() => o.dispose());
    });
    buildingGroup.clear();
    const look = getLook(snapshot.island.planet).buildings;
    buildingGroup.add(...objects, tunnels, lamps, buildWires(snapshot, config.cellSize), ...crewOf(base));
    standing.forEach((b, i) => {
      attachAnimations(objects[i], look);
      if (b.id === fresh) appear(objects[i], { size: config.cellSize * 0.6, color: look.rock, drop: !upgraded && !moved });
    });
    setYard(ghosts, stored, look);
    lightPool.update(buildingGroup);
    applyDaylight();
  }

  // --- Day and night (engine/clock.js): the base's own lights --------------------------
  // The lamp posts shine at night (by day only on the planets whose lights
  // count then: group.userData.dayLit), brighter at night; the modules' soft
  // lights too. `daylight`: 1 day, 0 night.
  let daylight = 1;
  function setDaylight(d) {
    if (d === daylight) return;
    daylight = d;
    applyDaylight();
  }
  function applyDaylight() {
    const n = 1 - daylight;
    const lamps = buildingGroup.getObjectByName('lamps');
    const lampOn = Math.max(lamps?.userData.dayLit ? 1 : 0, Math.min(1, n * 1.5));
    lightPool.setScale((wish) => (wish.lamp ? lampOn * (1 + 0.5 * n) : 1 + 0.6 * n));
    lamps?.traverse((o) => {
      if (o.userData.lamp && o.isSprite) {
        o.material.opacity = lampOn;
        o.visible = lampOn > 0.02;
      }
      if (o.isMesh && o.material.userData?.lampBand !== undefined) o.material.emissiveIntensity = o.material.userData.lampBand * lampOn;
    });
  }

  // --- The crew and its trails (engine/crew.js, engine/walk.js) ---------------------
  // Each crew member goes where the hour says (setHour, every frame): out to
  // its post in the morning, working there, home at dusk (engine/walk.js
  // crewAt), on its way from home; the ways leave trails on the ground.
  // Newcomers (not drawn yet on this base) pop in. The crew and the trails
  // are hidden while buildings wait to be put down (the player places them
  // freely), and drawn again after (ways and trails follow the base).
  let drawn = { base: null, ids: new Set() };
  // Where the crew is, when something else than its day decides (a flight
  // boarding, render/flight.js): (member) -> a state as crewAt gives, or null.
  let crewOverride = null;
  let hour = 12;
  function crewOf(base) {
    const members = base.crew ?? [];
    const fresh = drawn.base !== base;
    const arriving = fresh ? [] : members.filter((m) => !drawn.ids.has(m.id)).map((m) => m.id);
    drawn = { base, ids: new Set(members.map((m) => m.id)) };
    const moving = storedBuildings(base).length > 0;
    const ways = moving ? new Map() : crewWays(base);
    // Everybody's day (engine/life.js): work spots, the night watch.
    const { days, watch } = crewDays(base, ways);
    const look = getLook(base.island.planet);
    const half = base.island.gridSize / 2;
    const g = gravityOf(base.island.planet);
    const crew = buildCrew(members, {
      // (A flight says where the crew is while it boards: crewOverride.)
      stateOf: (m) => crewOverride?.(m) ?? crewAt(days.get(m.id), hour),
      toWorld: ([x, z]) => new THREE.Vector3((x - half) * config.cellSize, 0, (z - half) * config.cellSize),
      cellSize: config.cellSize,
      gravity: g,
      // Jumps, and hops instead of steps where gravity is low.
      hops: { jump: hopOf(g), step: g < GAIT.hop ? { ...hopOf(g, GAIT.step), length: 0.32 * config.cellSize * (1 + (GAIT.hop - g) * 3) } : null },
      watchers: watch,
      glow: (color) => lanternPool(color),
      helmet: !getPlanet(base.island.planet).air,
      // The planet's suit and helmet lamps (planetLooks.js `crew`).
      suit: look.crew?.suit ?? 'white',
      lamp: look.crew?.lamp,
      arriving,
      halo: (color, size, strength = 0.3) => buildHalo(color, size, strength, { soft: true }),
    });
    crew.visible = !moving;
    const trails = buildTrails(moving ? [] : trailsOf(base, ways), { island: base.island, cellSize: config.cellSize, palette: look.palette });
    return [crew, trails];
  }
  // The light of a lantern on the ground: a soft disc of light lying flat
  // (added on top, not lighting the scene: no light is added to the shaders).
  const pools = new Map();
  function lanternPool(color) {
    if (!pools.has(color)) {
      // (Faint and wide: a soft light on the ground, not a bright spot.)
      pools.set(color, new THREE.MeshBasicMaterial({ map: haloMap(true), color: new THREE.Color(color).multiplyScalar(0.28), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    }
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2), pools.get(color));
    mesh.name = 'lantern-light';
    mesh.renderOrder = 2;
    return mesh;
  }

  // Where each crew member is on screen (CSS pixels of a `width` x `height`
  // frame): [{ id, head: [x, y], feet: [x, y], homeward (on its way home) }],
  // those out and seen only.
  const headPoint = new THREE.Vector3();
  function crewOnScreen(camera, width, height) {
    const crew = buildingGroup.getObjectByName('crew');
    if (!crew?.visible) return [];
    const out = [];
    const toScreen = (v) => { v.project(camera); return [((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height]; };
    for (const a of crew.children) {
      if (!a.visible || a.scale.x < 0.5) continue;
      a.updateMatrixWorld(true);
      const head = toScreen(a.localToWorld(headPoint.set(0, 0.98, 0)));
      const feet = toScreen(a.localToWorld(headPoint.set(0, 0, 0)));
      out.push({ id: a.name.replace(/^crew-/, ''), head, feet, homeward: !!a.userData.homeward });
    }
    return out;
  }

  // The hour of the planet now (engine/clock.js): where the crew is.
  function setHour(h) {
    hour = h;
  }

  const slotRotation = (base, b) => base.plan.slots.find((s) => s.id === b.slot)?.rotation ?? 0;

  // --- The yard: buildings picked up, waiting to be put down -------------------------
  // They float in a row at the bottom of the view, above the bar (in screen
  // space: always in front of everything, never inside the island, each in
  // its own place whatever their number), small and see-through, bobbing
  // gently. updateYard() keeps them there every frame (the camera moves).
  const YARD = { size: 74, step: 96, bottom: 92, ahead: 25 };
  function setYard(ghosts, stored, lookNow) {
    yardGroup.clear();
    ghosts.forEach((ghost, i) => {
      const box = new THREE.Box3().setFromObject(ghost);
      const size = box.getSize(new THREE.Vector3());
      ghost.userData.yard = { width: Math.max(size.x, size.z, 0.5), height: Math.max(size.y, 0.5), centreY: (box.min.y + box.max.y) / 2, phase: i * 1.7 };
      ghost.userData.storedId = stored[i].id;
      // A soft glow behind it.
      const glow = buildHalo(lookNow.light ?? 0xffffff, Math.max(size.x, size.y, size.z) * 1.6, 0.22, { soft: true });
      glow.position.y = ghost.userData.yard.centreY;
      ghost.add(glow);
      // (Hidden while it is the one being put down.)
      ghost.visible = placing?.id !== stored[i].id;
      yardGroup.add(ghost);
    });
  }
  const toWorld = new THREE.Vector3();
  function updateYard(camera, time) {
    const list = yardGroup.children;
    if (!list.length) return;
    const { width, height } = config.frame;
    const perPx = (camera.top - camera.bottom) / height;
    list.forEach((ghost, i) => {
      const y = ghost.userData.yard;
      const px = width / 2 + (i - (list.length - 1) / 2) * YARD.step;
      const py = height - YARD.bottom + Math.sin(time * 1.2 + y.phase) * 3;
      toWorld.set(camera.left + (px / width) * (camera.right - camera.left), camera.top - py * perPx, -(config.camera.distance - YARD.ahead));
      camera.localToWorld(toWorld);
      const scale = Math.min((YARD.size * perPx) / y.width, (YARD.size * perPx) / y.height);
      ghost.scale.setScalar(scale);
      ghost.position.copy(toWorld);
      ghost.position.y -= y.centreY * scale;
      ghost.rotation.y = Math.sin(time * 0.4 + y.phase) * 0.25;
    });
  }

  // --- Picking with the pointer ------------------------------------------------------

  // The building under `raycaster` (its id; a roof or vehicle: its own id),
  // or null.
  // (The crew is left out: a click on an astronaut standing in front of a
  // building picks the building behind it.)
  function pickBuilding(raycaster) {
    const pickable = buildingGroup.children.filter((o) => o.name !== 'crew');
    for (const hit of raycaster.intersectObjects(pickable, true)) {
      if (!hit.object.isMesh) continue;
      for (let o = hit.object; o; o = o.parent) {
        const m = o.name.match(/^building-(\d+)$/);
        if (m) return Number(m[1]);
      }
    }
    return null;
  }
  // The waiting building under `raycaster` (its id), or null.
  function pickStored(raycaster) {
    for (const hit of raycaster.intersectObjects(yardGroup.children, true)) {
      for (let o = hit.object; o; o = o.parent) if (o.userData.storedId) return o.userData.storedId;
    }
    return null;
  }
  // Where `raycaster` meets the ground, in tiles (x, z: tile x spans x to x + 1).
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function groundAt(raycaster) {
    const p = raycaster.ray.intersectPlane(groundPlane, new THREE.Vector3());
    if (!p || !island) return null;
    const half = island.gridSize / 2;
    return [p.x / config.cellSize + half, p.z / config.cellSize + half];
  }

  // --- Putting a building down: its ghost over the tiles under the pointer --------
  // Tinted green where it can go down, red where not (its own materials).
  let placing = null;
  async function setPlacingGhost(base, id, rotation) {
    const ghost = await loadGhost(base, id, rotation, config.cellSize);
    const tinted = new Set();
    ghost.traverse((o) => {
      if (!o.isMesh) return;
      const list = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => {
        const t = placingMaterial(m);
        if (t.emissive) tinted.add(t);
        return t;
      });
      o.material = Array.isArray(o.material) ? list : list[0];
    });
    placingGroup.clear();
    placingGroup.add(ghost);
    placing = { id, rotation, ghost, tinted };
    // Its twin waiting in the yard is hidden meanwhile.
    for (const g of yardGroup.children) g.visible = g.userData.storedId !== id;
    return ghost;
  }
  // Moves the ghost over `tiles`; `ok`: it can go down there (green, else red).
  function movePlacingGhost(tiles, ok = true) {
    if (!placing || !tiles?.length) return;
    placing.ghost.visible = true;
    placing.ghost.position.copy(tilesCentre(island, tiles, config.cellSize));
    placing.ground = placing.ghost.position.y;
    placing.ghost.position.y += lift.now;
    for (const m of placing.tinted) m.emissive.set(ok ? HIGHLIGHT.ok : HIGHLIGHT.no);
  }
  // A building carried by a finger floats `height` (world units) above the
  // tiles it would land on: it rises (or comes down) smoothly, tickPlacing().
  const lift = { target: 0, now: 0 };
  function setPlacingLift(height) {
    lift.target = height;
  }
  // Every frame (`dt`: seconds since the last one).
  function tickPlacing(dt) {
    if (lift.now === lift.target) return;
    lift.now += (lift.target - lift.now) * (1 - Math.exp(-dt * 14));
    if (Math.abs(lift.target - lift.now) < 1e-3) lift.now = lift.target;
    if (placing?.ground !== undefined) placing.ghost.position.y = placing.ground + lift.now;
  }
  function clearPlacing() {
    placingGroup.clear();
    placing = null;
    lift.now = lift.target = 0;
    for (const g of yardGroup.children) g.visible = true;
  }

  // Lights up `list` ([[x, z], ...]) on the island, or nothing (null):
  // white (a building of the menu), green (it can go down there), red (not).
  const HIGHLIGHT = { white: 0xffffff, ok: 0x5dff9a, no: 0xff5a4a };
  const highlightMaterials = Object.fromEntries(Object.entries(HIGHLIGHT).map(([k, color]) => [k, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, depthWrite: false })]));
  function highlight(list, tone = 'white') {
    const highlightMaterial = highlightMaterials[tone];
    highlightGroup.traverse((o) => o.geometry?.dispose());
    highlightGroup.clear();
    if (!list || !island) return;
    const s = config.cellSize;
    const plate = new THREE.PlaneGeometry(0.9 * s, 0.9 * s).rotateX(-Math.PI / 2);
    for (const [x, z] of list) {
      const [cx, cz] = cellCenter(island, x, z);
      const mesh = new THREE.Mesh(plate, highlightMaterial);
      mesh.position.set(cx * s, 0.03 * s, cz * s);
      mesh.renderOrder = 3;
      highlightGroup.add(mesh);
    }
  }

  // The camera looks down at another angle: lakes are drawn again for it.
  // Returns true if the island had to be rebuilt (its buildings then too).
  function setElevation(deg) {
    elevationDeg = deg;
    if (!island?.lakes?.length) return false;
    setIsland(island);
    return true;
  }

  function setTilesVisible(visible) {
    showTiles = visible;
    if (tiles) tiles.visible = visible;
  }

  // --- A flight (render/flight.js) ----------------------------------------------------
  // The building `id` taken out of the base into `parent` (where it stands
  // in the world is kept): the vehicle that takes off. null if not drawn.
  function takeBuilding(id, parent) {
    const object = buildingGroup.getObjectByName(`building-${id}`);
    if (!object) return null;
    parent.attach(object);
    return object;
  }
  // The island left behind (true: nothing of it is drawn), or back.
  function setLeft(left) {
    for (const group of [islandGroup, buildingGroup, highlightGroup, yardGroup, placingGroup, lightPool.group]) group.visible = !left;
  }

  return {
    root,
    buildingGroup,
    prepareIsland,
    takeBuilding,
    setLeft,
    setCrewOverride(fn) { crewOverride = fn; },
    islandGroup,
    setIsland,
    setBuildings,
    highlight,
    pickBuilding,
    pickStored,
    groundAt,
    setPlacingGhost,
    movePlacingGhost,
    setPlacingLift,
    tickPlacing,
    clearPlacing,
    setTilesVisible,
    setElevation,
    updateYard,
    setDaylight,
    setHour,
    crewOnScreen,
    headroomPoints: (isl) => headroomPoints(isl, config),
  };
}
