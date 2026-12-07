// GAME TESTS: the game as the player plays it (game/controller.js), in Node:
// the memory platform (platform/memory.js) for the device, a fake 3D view
// (what is under each point: set by each test; the ground: 20 frame pixels
// per tile) and a fake page (what the game shows it). Pointer events go in
// as the device would send them.
//
//   [game]    a new base, building, the messages
//   [wake]    waking the crew up
//   [mouse]   moving buildings with a mouse
//   [touch]   moving buildings with a finger
//   [names]   naming the crew, the names over the heads
//   [time]    the time of day, the day paused, everything stopped
//   [flight]  flying to the next planet: boarding, take-off, cruise, landing
// Run only these: node tests/run.js game

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CONFIG } from '../config.js';
import { createMemoryPlatform } from '../platform/memory.js';
import { createGame } from '../game/controller.js';
import { GESTURES } from '../platform/gestures.js';
import { canPlace, storeBuilding, footprintOf, crewCapacity, awakeCount, setCrewName, getPlanet, clockText, FLIGHT } from '../engine/index.js';

const TILE = 20; // frame pixels per tile on the fake ground
const at = (p) => `${Math.round(p.x)},${Math.round(p.y)}`;

// The 3D view: what is under each point is set by the tests.
function fakeScene() {
  const scene = {
    calls: [],
    buildingAt: new Map(), // "x,y" -> building id
    storedAt: new Map(), // "x,y" -> waiting building id
    crew: [], // crewOnScreen()
    lit: null,
    ghost: null,
    lift: 0,
    times: null,
    rendered: null,
    showIsland: (base) => scene.calls.push(['showIsland', base.island.planet]),
    redrawIsland: () => scene.calls.push(['redrawIsland']),
    setBuildings: async (base, options) => { scene.calls.push(['setBuildings', options ?? null]); },
    setLighting() {},
    warmUp: async () => {},
    pickBuilding: (p) => scene.buildingAt.get(at(p)) ?? null,
    pickStored: (p) => scene.storedAt.get(at(p)) ?? null,
    groundAt: ({ x, y }) => [x / TILE, y / TILE],
    crewOnScreen: () => scene.crew,
    highlight: (tiles, tone) => { scene.lit = tiles ? { tiles, tone } : null; },
    setPlacingGhost: async (base, id, rotation) => { scene.ghost = { id, rotation, visible: true }; },
    hidePlacingGhost: () => { if (scene.ghost) scene.ghost.visible = false; },
    movePlacingGhost: (tiles, ok) => { scene.ghost = { ...scene.ghost, tiles, ok, visible: true }; },
    setPlacingLift: (height) => { scene.lift = height; },
    clearPlacing: () => { scene.ghost = null; },
    prepare() {},
    drag: {
      start: () => scene.calls.push(['drag.start']),
      move: (dx, dy) => { scene.dragged = [dx, dy]; },
      end: () => scene.calls.push(['drag.end']),
    },
    setDaylight: (daylight, golden, hour) => { scene.daylight = daylight; scene.hour = hour; },
    advance: (times) => { scene.times = times; },
    render: (time) => { scene.rendered = time; },
    // The flight: what it was asked to show.
    flight: {
      begin: (options) => { scene.flying = { ...options, frames: [] }; return true; },
      frame: (phase, seconds) => { scene.flying.frames.push([phase, seconds]); },
      prepare: async (next) => { scene.flying.prepared = next.island.planet; return { next }; },
      landOn: (next, ready) => { scene.flying.landOn = next.island.planet; scene.flying.ready = ready; },
      end: () => { scene.flying.ended = true; },
    },
    setCrewOverride: (fn) => { scene.crewOverride = fn; },
  };
  return scene;
}

// The page: what the game shows, kept.
function fakeUi() {
  const ui = {
    said: [],
    status: (status) => { ui.statusNow = status; },
    say: (text) => { ui.said.push(text); ui.message = text; },
    crew: (list) => { ui.crewList = list; },
    yard: (model) => { ui.yardNow = model; },
    names: (list) => { ui.namesNow = list; },
    nameField: (field) => { ui.field = field; ui.typed = field.value; },
    closeNameField: () => { ui.field = null; return ui.typed; },
    clock: (model) => { ui.clockNow = model; },
    planet: (p) => { ui.planetNow = p; },
  };
  return ui;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

// A game on `planet` (seed 1), with `device` (what the yard's hints are for).
async function play({ planet = 'terra', device = 'mouse' } = {}) {
  const platform = createMemoryPlatform({ device });
  const scene = fakeScene();
  const ui = fakeUi();
  const game = createGame({ platform, config: CONFIG, scene, ui, random: () => 0.5 });
  await game.newBase({ planet, seed: 1 });
  game.run();
  let id = 1;
  const send = (e) => platform.input.emit({ id, device, ...e });
  const t = {
    game, platform, scene, ui,
    // Pictures: `n` of them, `dt` seconds apart.
    async frames(n = 1, dt = 1 / 60) {
      for (let i = 0; i < n; i++) { platform.clock.advance(dt); platform.clock.frame(); }
      await flush();
    },
    down: (p) => send({ type: 'down', ...p }),
    move: (p) => send({ type: 'move', ...p }),
    async up(p) { send({ type: 'up', ...p }); id++; await flush(); },
    async click(p) { t.down(p); await t.up(p); },
    async drag(from, to, { hold = 0 } = {}) {
      t.down(from);
      if (hold) await t.frames(Math.ceil(hold * 60) + 2);
      for (let k = 1; k <= 6; k++) { t.move({ x: from.x + ((to.x - from.x) * k) / 6, y: from.y + ((to.y - from.y) * k) / 6 }); await flush(); }
      await t.up(to);
    },
    secondary: async (p) => { send({ type: 'secondary', ...p }); await flush(); },
    key: async (action) => { platform.input.emit({ type: 'key', action }); await flush(); },
  };
  return t;
}

// Frame pixels at the middle of a footprint anchored at [x, z] (the fake ground).
const pointOf = ([x, z], [w, d] = [1, 1]) => ({ x: (x + w / 2) * TILE, y: (z + d / 2) * TILE });
// A free spot for building `id` (turned `rotation`), not its own: { anchor, tiles }.
function freeSpot(base, id, rotation = null) {
  let b = base;
  if (!b.buildings.find((x) => x.id === id).stored) { b = structuredClone(base); storeBuilding(b, id); }
  const slot = b.plan.slots.find((s) => s.id === b.buildings.find((x) => x.id === id).slot);
  const r = rotation ?? slot.rotation;
  const own = slot.tiles.map((t) => t.join()).join('|');
  for (const c of b.island.cells) {
    const check = canPlace(b, id, [c.x, c.z], r);
    if (check.ok && check.tiles.map((t) => t.join()).join('|') !== own) return { anchor: [c.x, c.z], tiles: check.tiles, rotation: r };
  }
  return null;
}
const slotOf = (base, id) => base.plan.slots.find((s) => s.id === base.buildings.find((b) => b.id === id).slot);

// --- [game] ------------------------------------------------------------------------------

test('[game] a new base: its planet shown, the island and its buildings drawn, the journey box, the yard\'s hint, the clock at the planet\'s morning hour', async () => {
  const { game, scene, ui } = await play();
  assert.equal(game.base.island.planet, 'terra');
  assert.deepEqual([ui.planetNow.id, ui.planetNow.seed], ['terra', 1]);
  assert.ok(ui.planetNow.look.background);
  assert.deepEqual(scene.calls.slice(0, 2), [['showIsland', 'terra'], ['setBuildings', null]]);
  assert.equal(ui.statusNow.planet, 'terra');
  assert.equal(ui.yardNow.hint, 'Right-click a building to move it');
  assert.equal(ui.clockNow.text, '09:00');
  assert.equal(ui.message, '');
  assert.equal(ui.crewList.length, 2);
});

test('[game] building: on its planned spot, the message says so, the new building drops into place; a building that cannot be built yet does nothing', async () => {
  const { game, scene, ui } = await play();
  const result = await game.build('solar-array');
  assert.ok(result.ok);
  assert.equal(ui.message, 'Solar Panel built.');
  assert.deepEqual(scene.calls.at(-1), ['setBuildings', { fresh: result.building.id, upgraded: false }]);
  const before = ui.said.length;
  assert.equal((await game.build('rocket')).ok, false);
  assert.equal(ui.said.length, before);
});

// --- [wake] ------------------------------------------------------------------------------

test('[wake] a building bringing room for crew: the message says who can be woken; waking: one crew member comes out (the message, the crew box, the view)', async () => {
  const { game, scene, ui } = await play();
  await game.build('containers');
  assert.equal(ui.message, 'Cargo Stack built. A cargo handler can be woken up.', `nobody to wake up: "${ui.message}"`);
  assert.deepEqual(ui.statusNow.crew, { awake: 2, capacity: 3, asleep: [{ id: 'cargo-1', role: 'cargo' }] });
  assert.equal(ui.crewList.length, 2);
  const woken = await game.wake();
  assert.deepEqual(woken, { ok: true, id: 'cargo-1', role: 'cargo' });
  assert.equal(ui.message, 'A cargo handler wakes up.');
  assert.equal(ui.crewList.length, 3);
  assert.deepEqual(ui.statusNow.crew, { awake: 3, capacity: 3, asleep: [] });
  assert.deepEqual(scene.calls.at(-1), ['setBuildings', null]);
  // Nobody left asleep: nothing happens.
  assert.equal((await game.wake()).ok, false);
  assert.equal(ui.message, 'A cargo handler wakes up.');
});

test('[wake] Terra to the launch: the landing pad needs 4 awake, the rocket 5; the player wakes them up on the way', async () => {
  const { game, ui } = await play();
  for (const key of ['solar-array', 'containers', 'dish', 'roof-solar']) assert.ok((await game.build(key)).ok, key);
  assert.equal((await game.build('landing-pad')).ok, false, 'the landing pad was built without waking anyone');
  assert.deepEqual(ui.statusNow.offers.find((o) => o.key === 'landing-pad').missing, [{ kind: 'crew', need: 4, have: 2 }]);
  await game.wake();
  await game.wake();
  assert.equal(awakeCount(game.base), 4);
  assert.ok((await game.build('landing-pad')).ok);
  assert.match(ui.message, /A pilot can be woken up\./);
  assert.equal((await game.build('rocket')).ok, false);
  await game.wake();
  assert.equal(awakeCount(game.base), crewCapacity(game.base));
  assert.ok((await game.build('rocket')).ok);
  assert.equal(ui.statusNow.ready, true);
  // Off to Luna (the flight: [flight] below).
  assert.ok((await game.fly()).ok);
  assert.equal(ui.statusNow.flight.phase, 'board');
});

// --- [flight] ------------------------------------------------------------------------------

// A base on Terra ready to fly (everything built, everyone awake).
async function readyToFly(options) {
  const t = await play(options);
  for (const key of ['solar-array', 'containers', 'dish', 'roof-solar']) await t.game.build(key);
  for (let i = 0; i < 3; i++) await t.game.wake();
  await t.game.build('landing-pad');
  await t.game.wake(); // (the pilot)
  await t.game.build('rocket');
  assert.equal(t.ui.statusNow.ready, true);
  return t;
}

test('[flight] "Fly to Luna": the crew boards (each one walking to the rocket, then in), it takes off ("up"), then cruises until the player lands; nothing else is played meanwhile', async () => {
  const t = await readyToFly();
  const { game, scene, ui } = t;
  const rocket = game.base.buildings.find((b) => b.type === 'rocket');
  await game.fly();
  assert.deepEqual([scene.flying.vehicleId, scene.flying.style], [rocket.id, 'up']);
  assert.deepEqual(ui.statusNow.flight, { phase: 'board', to: 'Luna', landing: false });
  assert.equal(ui.message, 'All aboard for Luna!');
  assert.equal(game.base.island.planet, 'terra', 'still on Terra while boarding');
  // The crew walks (the flight says where), then goes in (not seen).
  const member = game.base.crew[0];
  await t.frames(1, 0.5);
  assert.ok(['walk', 'stay', 'home'].includes(scene.crewOverride(member).mode));
  await t.frames(1, 8);
  assert.equal(scene.crewOverride(member).mode, 'home');
  // Off: launch, then cruise.
  await t.frames(1, 0.1);
  assert.equal(ui.statusNow.flight.phase, 'launch');
  await t.frames(1, FLIGHT.launch);
  await t.frames(1, 0.1);
  assert.equal(ui.statusNow.flight.phase, 'cruise');
  assert.equal(ui.message, 'On the way to Luna.');
  // The landing is got ready while cruising (no freeze when landing).
  assert.equal(scene.flying.prepared, 'luna');
  // Cruising as long as the player wants.
  await t.frames(10, 3);
  assert.equal(ui.statusNow.flight.phase, 'cruise');
  assert.deepEqual([...new Set(scene.flying.frames.map((f) => f[0]))], ['board', 'launch', 'cruise']);
  // Nothing else: no building, waking, clearing, no moving buildings (the camera may turn).
  assert.equal((await game.build('solar-array')).reason, 'flying');
  assert.equal((await game.wake()).reason, 'flying');
  assert.equal((await game.clear()).reason, 'flying');
  scene.buildingAt.set('300,300', rocket.id);
  await t.secondary({ x: 300, y: 300 });
  assert.equal(game.base.buildings.find((b) => b.id === rocket.id).stored, undefined);
  await t.drag({ x: 100, y: 100 }, { x: 150, y: 100 });
  assert.deepEqual(scene.dragged, [50, 0]);
  assert.deepEqual(ui.yardNow, { hint: '', quiet: true, chips: [], actions: [] });
});

test('[flight] "Land on Luna": the new island (got ready while cruising) below, the lander comes down; then the game goes on on Luna (two awake, its morning hour)', async () => {
  const t = await readyToFly();
  const { game, scene, ui } = t;
  game.setHour(15);
  await game.fly();
  await t.frames(1, 9);
  await t.frames(1, FLIGHT.launch + 0.1);
  await t.frames(1, 0.1);
  assert.equal(ui.statusNow.flight.phase, 'cruise');
  assert.ok((await game.fly()).ok, 'the same button lands');
  assert.equal(scene.flying.landOn, 'luna');
  assert.equal(scene.flying.ready.next.island.planet, 'luna', 'landed with what was got ready');
  assert.equal(ui.planetNow.id, 'luna');
  assert.equal(ui.statusNow.flight.phase, 'land');
  await t.frames(1, FLIGHT.land / 2);
  assert.equal(game.base.island.planet, 'terra', 'still landing');
  await t.frames(1, FLIGHT.land);
  assert.equal(game.base.island.planet, 'luna');
  assert.equal(ui.message, 'Landed on Luna, coming from Terra.');
  assert.equal(ui.statusNow.flight, null);
  assert.equal(ui.statusNow.crew.awake, 2);
  assert.equal(scene.flying.ended, true);
  assert.equal(scene.crewOverride, null);
  await t.frames(1, 0);
  assert.equal(ui.clockNow.text, clockText(getPlanet('luna').day.start));
  // Building again.
  assert.ok((await game.build('habitat')).ok);
});

test('[flight] a dropship flies "away"; landing only while cruising; a new base from the settings during a flight ends it', async () => {
  const t = await play({ planet: 'ares' });
  const { game, scene, ui } = t;
  assert.equal((await game.fly()).ok, false, 'not ready');
  // Ares, everything built (engine, as a player would).
  const { bestPath, build, wakeAll, syncCrew } = await import('../engine/index.js');
  for (const key of bestPath(game.base)) { build(game.base, key); wakeAll(game.base); }
  syncCrew(game.base);
  await game.fly();
  assert.equal(scene.flying.style, 'away');
  assert.equal((await game.fly()).reason, 'not-cruising');
  await game.newBase({ planet: 'terra', seed: 3 });
  assert.equal(scene.flying.ended, true);
  assert.equal(ui.statusNow.flight, null);
  assert.equal(game.base.island.planet, 'terra');
});

// --- [mouse] -----------------------------------------------------------------------------

test('[mouse] right-click a building: it waits in the yard; a click on it there turns it; dragged from there, it goes down where it is let go (if it can)', async () => {
  const t = await play();
  const { game, scene, ui } = t;
  const { building } = await game.build('solar-array');
  const id = building.id;
  scene.buildingAt.set('300,300', id);
  await t.secondary({ x: 300, y: 300 });
  assert.equal(game.base.buildings.find((b) => b.id === id).stored, true);
  assert.equal(ui.message, 'Solar Panel picked up: click it to place it again.');
  assert.deepEqual(ui.yardNow.chips, [{ id, label: 'Solar Panel' }]);
  assert.equal(ui.yardNow.hint, 'Waiting to be placed (click: turn · drag onto the island):');
  // A click on it in the yard: it turns.
  scene.storedAt.set('300,560', id);
  const before = slotOf(game.base, id).rotation;
  await t.click({ x: 300, y: 560 });
  assert.notEqual(slotOf(game.base, id).rotation, before);
  assert.equal(game.base.buildings.find((b) => b.id === id).stored, true);
  // Dragged onto a free spot: down there, turned so.
  const spot = freeSpot(game.base, id);
  await t.drag({ x: 300, y: 560 }, pointOf(spot.anchor, footprintOf('solar-array', spot.rotation)));
  assert.equal(game.base.buildings.find((b) => b.id === id).stored, undefined);
  assert.deepEqual(slotOf(game.base, id).tiles, spot.tiles);
  assert.equal(slotOf(game.base, id).rotation, spot.rotation);
  assert.match(ui.message, /^Solar Panel moved/);
  assert.equal(ui.yardNow.hint, 'Right-click a building to move it');
});

test('[mouse] its name in the bar: it follows the pointer (green or red tiles), R turns it, a click puts it down; where it cannot go, it says why and waits for another click; Escape puts it aside', async () => {
  const t = await play();
  const { game, scene, ui } = t;
  const { building } = await game.build('solar-array');
  const id = building.id;
  scene.buildingAt.set('300,300', id);
  await t.secondary({ x: 300, y: 300 });
  await game.placeWaiting(id);
  assert.match(ui.yardNow.hint, /^Click a green spot to put the Solar Panel down/);
  // Over the base module: red.
  const module = slotOf(game.base, 1).tiles[0];
  t.move(pointOf(module));
  assert.equal(scene.lit.tone, 'no');
  await t.click(pointOf(module));
  assert.equal(ui.message, 'Not there: a building stands there.');
  assert.equal(game.base.buildings.find((b) => b.id === id).stored, true);
  // R: turned; then over a free spot: green; a click: down.
  await t.key('turn');
  const rotation = slotOf(game.base, id).rotation === 0 ? 1 : 0;
  const spot = freeSpot(game.base, id, rotation);
  const p = pointOf(spot.anchor, footprintOf('solar-array', rotation));
  t.move(p);
  assert.equal(scene.lit.tone, 'ok');
  assert.equal(scene.lift, 0, 'a mouse does not lift it');
  await t.click(p);
  assert.deepEqual(slotOf(game.base, id).tiles, spot.tiles);
  assert.equal(slotOf(game.base, id).rotation, rotation);
  // Escape: aside again.
  await t.secondary({ x: 300, y: 300 });
  scene.buildingAt.clear();
  await game.placeWaiting(id);
  await t.key('putAside');
  assert.equal(scene.ghost, null);
  assert.match(ui.yardNow.hint, /^Waiting to be placed/);
});

test('[mouse] dragging empty ground turns the camera a little; a click on nothing does nothing', async () => {
  const t = await play();
  await t.drag({ x: 100, y: 100 }, { x: 160, y: 110 });
  assert.deepEqual(t.scene.dragged, [60, 10]);
  assert.ok(t.scene.calls.some((c) => c[0] === 'drag.end'));
  assert.equal(t.ui.field, undefined);
});

// --- [touch] ------------------------------------------------------------------------------

test(`[touch] a long press (${GESTURES.longPress} s) on a building picks it up and it follows the finger: it lands ${CONFIG.touch.offset} px above the finger, floating a little while carried; let go on green: down there`, async () => {
  const t = await play({ device: 'touch' });
  const { game, scene, ui } = t;
  assert.equal(ui.yardNow.hint, 'Long-press a building to move it');
  const { building } = await game.build('solar-array');
  const id = building.id;
  scene.buildingAt.set('300,300', id);
  const spot = freeSpot(game.base, id);
  const target = pointOf(spot.anchor, footprintOf('solar-array', spot.rotation));
  const finger = { x: target.x, y: target.y + CONFIG.touch.offset };
  t.down({ x: 300, y: 300 });
  await t.frames(Math.ceil(GESTURES.longPress * 60) + 2);
  assert.equal(game.base.buildings.find((b) => b.id === id).stored, true, 'not picked up');
  assert.equal(ui.message, 'Solar Panel picked up: drag it to a green spot and let go.');
  for (let k = 1; k <= 6; k++) { t.move({ x: 300 + ((finger.x - 300) * k) / 6, y: 300 + ((finger.y - 300) * k) / 6 }); await t.frames(1); }
  assert.equal(scene.lift, CONFIG.touch.lift * CONFIG.cellSize);
  assert.deepEqual(scene.lit, { tiles: spot.tiles, tone: 'ok' });
  await t.up(finger);
  assert.equal(game.base.buildings.find((b) => b.id === id).stored, undefined);
  assert.deepEqual(slotOf(game.base, id).tiles, spot.tiles);
});

test('[touch] a long press let go without moving: it waits in the yard; a tap on it there turns it; dragged from there onto a building: red, back in the yard (it says why)', async () => {
  const t = await play({ device: 'touch' });
  const { game, scene, ui } = t;
  const { building } = await game.build('solar-array');
  const id = building.id;
  scene.buildingAt.set('300,300', id);
  t.down({ x: 300, y: 300 });
  await t.frames(40);
  await t.up({ x: 300, y: 300 });
  assert.equal(game.base.buildings.find((b) => b.id === id).stored, true, 'a finger held 0.67 s did not pick the building up');
  assert.equal(scene.ghost, null);
  assert.equal(ui.yardNow.hint, 'Waiting to be placed (tap: turn · drag onto the island):');
  scene.storedAt.set('300,560', id);
  const before = slotOf(game.base, id).rotation;
  await t.click({ x: 300, y: 560 });
  assert.notEqual(slotOf(game.base, id).rotation, before);
  const module = pointOf(slotOf(game.base, 1).tiles[0]);
  await t.drag({ x: 300, y: 560 }, { x: module.x, y: module.y + CONFIG.touch.offset });
  assert.equal(game.base.buildings.find((b) => b.id === id).stored, true);
  assert.equal(ui.message, 'Not there: a building stands there.');
  assert.equal(scene.ghost, null);
});

test('[touch] a quick tap is not a long press; a finger dragging empty ground turns the camera; the bar has Turn and Put aside while placing', async () => {
  const t = await play({ device: 'touch' });
  const { game, scene, ui } = t;
  const { building } = await game.build('solar-array');
  scene.buildingAt.set('300,300', building.id);
  await t.click({ x: 300, y: 300 });
  await t.frames(40);
  assert.equal(game.base.buildings.find((b) => b.id === building.id).stored, undefined);
  await t.drag({ x: 100, y: 100 }, { x: 140, y: 100 });
  assert.deepEqual(scene.dragged, [40, 0]);
  // Its name tapped in the bar: the bar's buttons; a tap on a green spot puts it down.
  t.down({ x: 300, y: 300 });
  await t.frames(40);
  await t.up({ x: 300, y: 300 });
  assert.equal(game.base.buildings.find((b) => b.id === building.id).stored, true, 'a finger held 0.67 s did not pick the building up');
  await game.placeWaiting(building.id);
  assert.deepEqual(ui.yardNow.actions.map((x) => x.name), ['turn', 'putAside']);
  const spot = freeSpot(game.base, building.id);
  const target = pointOf(spot.anchor, footprintOf('solar-array', spot.rotation));
  await t.click({ x: target.x, y: target.y + CONFIG.touch.offset });
  assert.deepEqual(slotOf(game.base, building.id).tiles, spot.tiles);
});

// --- [names] -----------------------------------------------------------------------------

test('[names] a click (or a tap) on an astronaut opens the field over its head; Enter keeps the name; the names over the heads: only the named, not on their way home, not while being named', async () => {
  const t = await play();
  const { game, scene, ui } = t;
  const [first, second] = game.base.crew;
  scene.crew = [
    { id: first.id, head: [200, 180], feet: [200, 200], homeward: false },
    { id: second.id, head: [260, 180], feet: [260, 200], homeward: false },
  ];
  await t.click({ x: 201, y: 190 });
  assert.deepEqual(ui.field, { x: 200, y: 176, value: '', placeholder: 'Crew Member 1' });
  await t.frames(1);
  ui.typed = 'Sally';
  game.stopNaming(true);
  assert.equal(ui.message, 'Crew Member 1 is now called Sally.');
  assert.equal(ui.crewList[0].name, 'Sally');
  setCrewName(game.base, second.id, 'Yuri');
  await t.frames(1);
  assert.deepEqual(ui.namesNow.map((n) => n.name), ['Sally', 'Yuri']);
  // On its way home: no name over its head.
  scene.crew[1].homeward = true;
  await t.frames(1);
  assert.deepEqual(ui.namesNow.map((n) => n.name), ['Sally']);
  // Being named: its name is in the field, not over its head; Escape leaves it.
  await t.click({ x: 200, y: 190 });
  await t.frames(1);
  assert.deepEqual(ui.namesNow, []);
  game.stopNaming(false);
  assert.equal(ui.crewList[0].name, 'Sally');
});

// --- [time] ------------------------------------------------------------------------------

test('[time] the hours go by (a day is 3 minutes); the slider jumps to an hour; the day paused: the hour stays, the world goes on; everything stopped: the world too; and back', async () => {
  const t = await play();
  const { game, scene, ui } = t;
  game.setHour(10);
  await t.frames(1, 0);
  assert.equal(ui.clockNow.text, '10:00');
  await t.frames(1, 7.5); // an hour
  assert.equal(ui.clockNow.text, '11:00');
  // The day paused: the hour stays; the world's time goes on (animations, clouds...).
  game.setTimeMode('day');
  const world = scene.times.time;
  await t.frames(3, 10);
  assert.equal(ui.clockNow.text, '11:00');
  assert.equal(ui.clockNow.mode, 'day');
  assert.equal(scene.times.time, world + 30, `the world stood still (${scene.times.time} s) while only the day was paused`);
  assert.equal(scene.rendered, scene.times.time);
  // The slider still jumps while paused.
  game.setHour(18);
  await t.frames(1, 5);
  assert.equal(ui.clockNow.text, '18:00');
  // Everything stopped: the world's time stands still, the real time goes on (the camera).
  game.setTimeMode('stop');
  const still = scene.times.time;
  const real = scene.times.real;
  await t.frames(3, 10);
  assert.deepEqual([scene.times.time, scene.times.dt, ui.clockNow.text, ui.clockNow.mode], [still, 0, '18:00', 'stop']);
  assert.equal(scene.times.real, real + 30);
  // Back: everything goes on from there.
  game.setTimeMode('run');
  await t.frames(1, 7.5);
  assert.equal(ui.clockNow.text, '19:00');
  assert.equal(scene.times.time, still + 7.5);
});

test('[time] a new base starts at its planet\'s morning hour, whatever the clock\'s mode', async () => {
  const t = await play();
  t.game.setHour(20);
  t.game.setTimeMode('day');
  await t.frames(2, 30);
  await t.game.newBase({ planet: 'thalassa', seed: 2 });
  await t.frames(1, 0);
  assert.equal(t.ui.clockNow.text, clockText(getPlanet('thalassa').day.start));
  assert.equal(t.ui.clockNow.mode, 'day');
});
