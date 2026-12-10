// The game as the player plays it: the base, what a click, a tap, a key or
// a button does, the crew waking up, the time of day (and its pause), the
// messages. No web page and no three.js here: the device is reached through
// the platform (platform/index.js), the 3D view through `scene`
// (render/gameScene.js) and the page around the view through `ui` (main.js
// for the web page; a phone app would give its own). So the rules of play
// can be tested in Node (tests/game.test.js).
//
// ui (what the page shows; each call gives plain data):
//   status(status, route)  the journey box (engine baseStatus, the route)
//   say(text)              a message ('' clears it)
//   crew(list, { nameColor })  the crew box: [{ id, n, name, label, role,
//                          watch, look }]
//   yard({ hint, quiet, chips: [{ id, label }], actions: [{ name, label }] })
//                          the bar under the yard: a waiting building's chip
//                          calls placeWaiting(id), an action command(name)
//   names([{ id, name, head: [x, y] }])  the names over the heads (frame pixels)
//   nameField({ x, y, value, placeholder })  opens the field to name an
//                          astronaut; closeNameField() closes it, returns its text
//   clock({ text, hour, day, cycle, mode })  the hour ('14:05'), daylight or
//                          not, a day and night or not, the clock's mode
//   planet({ id, seed, look })  a new base is shown (its planet's look)
// status() also says where a flight is: status.flight = { phase ('board',
// 'launch', 'cruise', 'land'), to (the planet's name), landing (true once
// "land" was asked) } or null.

import {
  getBuildingType, getPlanet, chooseSeed, parseKey, keyName, footprintOf,
  ROUTE, startBase, build, plannedSpot, baseStatus, travel, clearTiles,
  storeBuilding, storedBuildings, canPlace, placeStored, placeTurns, turnStored, syncCrew,
  hourAt, lightAt, clockText, DAY_SECONDS,
  crewNumber, crewName, crewLabel, setCrewName, watchersOf, crewCapacity, sleepers, wakeUp, roleName,
  FLIGHT, vehicleOf, boardingOf, boardingTime, boardingAt, crewDays, crewWays, crewAt,
} from '../engine/index.js';
import { getLook } from '../render/planetLooks.js';
import { createGameClock } from '../platform/clock.js';
import { createGestures } from '../platform/gestures.js';

const a = (word) => `${/^[aeiou]/.test(word) ? 'An' : 'A'} ${word}`;
// Why a building cannot go down there (engine/moving.js canPlace reasons).
const NOT_THERE = { taken: 'a building stands there', off: 'not on buildable tiles', tunnel: 'a tunnel runs there', 'no-room': 'the planned spot there has nowhere else to go', turn: 'it cannot face that way' };
const PERSONAS = ['man', 'woman', 'man2', 'woman2'];

export function createGame({ platform, config, scene, ui, random = Math.random }) {
  const clock = createGameClock(platform.clock);
  let base = null;

  // --- The base --------------------------------------------------------------------

  // Shows `next` (a new island, or a new planet): its look, the island,
  // camera and atmosphere, then its buildings.
  async function showBase(next) {
    stopPlacing();
    stopNaming(false);
    // (A new base from the settings during a flight: the flight is over.)
    if (flight) {
      flight = null;
      scene.setCrewOverride(null);
      scene.flight.end();
    }
    base = next;
    ui.planet({ id: base.island.planet, seed: base.seed, look: getLook(base.island.planet) });
    scene.showIsland(base);
    refresh();
    ui.say('');
    // A new base starts at its planet's morning hour (engine/clock.js).
    resetClock();
    await scene.setBuildings(base);
    scene.warmUp(base);
  }

  // A new base on `planet`, with its start building: from `seed`, or a new
  // random island (`useSeed` false: its seed is shown, so a nice one can be
  // kept). The crew's names come along, as on a journey.
  function newBase({ planet, seed, useSeed = true }) {
    const chosen = Number(chooseSeed(useSeed, seed, random));
    return showBase(startBase({ seed: chosen, planet, island: config.island, names: base?.names }));
  }

  // Everything the page shows of the base.
  function refresh() {
    const status = baseStatus(base);
    status.flight = flight ? { phase: flight.phase, to: flight.to, landing: !!flight.landing } : null;
    ui.status(status, ROUTE);
    showYard();
    showCrew();
  }

  async function redraw(options) {
    await scene.setBuildings(base, options);
  }

  // Builds `key` (a type, or an upgrade "type@tier") on its planned spot.
  async function buildKey(key) {
    if (flight) return { ok: false, reason: 'flying' };
    const room = crewCapacity(base);
    const result = build(base, key);
    if (!result.ok) return result;
    syncCrew(base);
    const { type, tier } = parseKey(key);
    const { kind } = getBuildingType(type);
    const name = keyName(key);
    scene.highlight(null);
    refresh();
    const status = baseStatus(base);
    const verb = tier > 1 ? 'upgraded' : 'built';
    let text = `${name} ${verb}.`;
    if (status.ready) text = status.next ? `${name} ${verb}: ready for launch.` : `${name} ${verb}: the journey is complete!`;
    else if (kind === 'vehicle') text = `${name} ${verb}: its next stage is in the menu.`;
    // Room for more crew (the roster beyond the room there was): they sleep
    // until woken (the journey box).
    const asleep = sleepers(base);
    const awake = crewCapacity(base) - asleep.length;
    const fresh = asleep.filter((_, i) => awake + i >= room);
    if (fresh.length) text += ` ${fresh.length > 1 ? `${fresh.length} crew members` : a(roleName(fresh[0].role))} can be woken up.`;
    ui.say(text);
    await redraw({ fresh: result.building.id, upgraded: tier > 1 });
    return result;
  }

  // Wakes the next crew member up: it comes out of home.
  async function wake() {
    if (flight) return { ok: false, reason: 'flying' };
    const result = wakeUp(base);
    if (!result.ok) return result;
    syncCrew(base);
    refresh();
    ui.say(`${a(roleName(result.role))} wakes up.`);
    await redraw();
    return result;
  }

  // Clears the decorations off the tiles (they can be built on later): the
  // island is drawn again, the camera stays where it is.
  async function clear() {
    if (flight) return { ok: false, reason: 'flying' };
    const result = clearTiles(base);
    if (!result.ok) return result;
    scene.redrawIsland(base);
    refresh();
    ui.say(`${result.tiles} tile${result.tiles > 1 ? 's' : ''} cleared.`);
    await redraw();
    return result;
  }

  // --- Flying to the next planet (engine/flight.js, render/flight.js) ----------------------
  // The button "Fly to ...": the crew boards, the vehicle takes off and
  // cruises; the same button, now "Land on ...", lands (a new random island
  // there). Nothing else is played meanwhile (the camera can be dragged).
  let flight = null; // { phase, since (world time), next (the new base), from, to, plans, landing }

  async function fly() {
    if (flight) return land();
    const from = getPlanet(base.island.planet).name;
    const result = travel(base, { seed: chooseSeed(false, 0, random), island: config.island });
    if (!result.ok) return result;
    const ship = vehicleOf(base);
    stopPlacing();
    stopNaming(true);
    // Where everyone is now: from there (or out of a door), to the vehicle.
    const { days } = crewDays(base, crewWays(base));
    const hour = hourNow();
    const where = new Map(base.crew.map((m) => [m.id, crewAt(days.get(m.id), hour).at]));
    const plans = boardingOf(base, where);
    const to = getPlanet(result.base.island.planet).name;
    flight = { phase: 'board', since: clock.time, next: result.base, from, to, plans, boarding: boardingTime(plans), landing: false };
    const start = flight.since;
    const byId = new Map(plans.map((p) => [p.id, p]));
    scene.setCrewOverride((m) => (byId.has(m.id) ? boardingAt(byId.get(m.id), clock.time - start) : null));
    scene.highlight(null);
    scene.flight.begin({ base, vehicleId: ship.building.id, style: ship.style });
    refresh();
    ui.say(`All aboard for ${to}!`);
    return result;
  }

  // "Land on ...": once the landing is ready (got ready while cruising: the
  // new island, the lander), down it goes.
  async function land() {
    if (!flight || flight.phase !== 'cruise' || flight.landing) return { ok: false, reason: 'not-cruising' };
    const mine = flight;
    mine.landing = true;
    refresh();
    ui.say(`Landing on ${mine.to}...`);
    const ready = await mine.ready;
    if (flight !== mine) return { ok: false, reason: 'cancelled' };
    ui.planet({ id: mine.next.island.planet, seed: mine.next.seed, look: getLook(mine.next.island.planet) });
    scene.flight.landOn(mine.next, ready);
    enter('land');
    return { ok: true };
  }

  function enter(phase) {
    flight.phase = phase;
    flight.since = clock.time;
    // Cruising: the landing is got ready meanwhile (a step per frame).
    if (phase === 'cruise') flight.ready = scene.flight.prepare(flight.next);
    refresh();
    if (phase === 'cruise') ui.say(`On the way to ${flight.to}.`);
  }

  // Every frame: the flight's phase, and its picture.
  function stepFlight(times) {
    const s = times.time - flight.since;
    if (flight.phase === 'board' && s >= flight.boarding) enter('launch');
    else if (flight.phase === 'launch' && s >= FLIGHT.launch) enter('cruise');
    else if (flight.phase === 'land' && s >= FLIGHT.land) {
      arrive();
      return;
    }
    scene.flight.frame(flight.phase, times.time - flight.since, times.dt, times.time);
  }

  // Down on the new planet: its base is the game's now.
  async function arrive() {
    const { next, from } = flight;
    flight = null;
    scene.setCrewOverride(null);
    base = next;
    refresh();
    resetClock();
    ui.say(`Landed on ${getPlanet(base.island.planet).name}, coming from ${from}.`);
    await scene.setBuildings(base);
    scene.flight.end();
    scene.warmUp(base);
  }

  // A building of the menu pointed at: where it goes lights up.
  function hoverOffer(key) {
    if (placing || flight) return;
    scene.highlight(key ? plannedSpot(base, key) : null);
  }

  // --- The crew and its names (engine/crew.js) ------------------------------------------

  // The crew box: every crew member awake, its look (the planet's suit), name, role.
  function showCrew() {
    const look = getLook(base.island.planet);
    const watch = watchersOf(base);
    const asleep = new Set(sleepers(base).map((m) => m.id));
    ui.crew(base.crew.map((m) => ({
      id: m.id, n: crewNumber(base, m), name: crewName(base, m), label: crewLabel(base, m), role: m.role, watch: watch.includes(m.id), asleep: asleep.has(m.id),
      // (Its face shows in the list: no helmet there.)
      look: { persona: PERSONAS[m.look % 4], suit: look.crew?.suit ?? 'white', helmet: false, lamp: look.crew?.lamp, stripe: ['none', 'red', 'blue', 'orange'][m.stripe] ?? 'none' },
    })), { nameColor: look.crew?.name ?? '#ffffff' });
  }

  function rename(id, text) {
    const member = base.crew.find((m) => m.id === id);
    if (!member) return;
    const before = crewLabel(base, member);
    setCrewName(base, id, text);
    const after = crewLabel(base, member);
    if (after !== before) ui.say(crewName(base, member) ? `${before} is now called ${after}.` : `${before} is ${after} again.`);
    showCrew();
  }

  // Naming an astronaut: the field over its head.
  let naming = null; // its id
  function startNaming(id, [x, y]) {
    const member = base.crew.find((m) => m.id === id);
    naming = id;
    ui.nameField({
      x: Math.min(config.frame.width - 64, Math.max(64, x)),
      y: Math.max(28, y - 4),
      value: crewName(base, member) ?? '',
      placeholder: crewLabel(base, member),
    });
  }
  // Closes the field: `save` keeps what was typed.
  function stopNaming(save) {
    if (!naming) return;
    const id = naming;
    naming = null;
    const text = ui.closeNameField();
    if (save) rename(id, text);
  }

  // The names over the heads, where the astronauts are now (every frame);
  // not on the way home (in the evening, everyone walks to the same door:
  // the names would pile up there), not while being named.
  function showNames() {
    const list = [];
    for (const { id, head, homeward } of scene.crewOnScreen()) {
      const member = base.crew.find((m) => m.id === id);
      const name = member && crewName(base, member);
      if (!name || id === naming || homeward) continue;
      list.push({ id, name, head });
    }
    ui.names(list);
  }

  // The astronaut under a point (frame pixels), or null: the closest whose
  // body on screen (head to feet) is within `reach` pixels (a finger is less
  // precise than a mouse).
  function crewUnder({ x, y }, reach) {
    let best = null;
    for (const { id, head, feet } of scene.crewOnScreen()) {
      const [hx, hy] = head;
      const [fx, fy] = feet;
      const len = Math.hypot(fx - hx, fy - hy) || 1;
      const k = Math.max(0, Math.min(1, ((x - hx) * (fx - hx) + (y - hy) * (fy - hy)) / (len * len)));
      const d = Math.hypot(x - (hx + (fx - hx) * k), y - (hy + (fy - hy) * k));
      if (d <= reach && (!best || d < best.d)) best = { id, d, head };
    }
    return best;
  }

  // --- Moving buildings (engine/moving.js) --------------------------------------------
  // With a mouse: right-click a building: it is picked up and waits beside
  // the island (with its roof, or the vehicle on its pad). Click its name in
  // the yard bar: it follows the pointer over the tiles, green where it can
  // go down, red where not; right-click or R turns it, a click puts it down,
  // Escape puts it back aside. Dragging the view otherwise turns the camera
  // a little.
  // With a finger: a long press on a building picks it up, and it follows
  // the finger (a little above it: config.touch); let go on a green spot: it
  // goes down there, anywhere else: it waits in the yard. The bar's buttons
  // turn it or put it aside (no keys on a phone).
  // Both: a waiting building, clicked or tapped in the yard, turns; dragged
  // from there, it is carried (let go on green: down; elsewhere: it waits).

  let placing = null; // { id, turns, rotation, anchor, point (the pointer carrying it) }

  // A finger or a pen (no right button, no hover, no keys), or a mouse.
  const touchLike = (device) => device !== 'mouse';
  // (The yard's hints and buttons are for the device used last.)
  const usingTouch = () => touchLike(platform.input.device());

  // The yard bar: what waits, and what to do.
  function showYard() {
    const waiting = base ? storedBuildings(base) : [];
    const touch = usingTouch();
    let hint;
    if (flight) {
      ui.yard({ hint: '', quiet: true, chips: [], actions: [] });
      return;
    }
    if (placing) {
      const name = getBuildingType(base.buildings.find((x) => x.id === placing.id).type).name;
      hint = touch
        ? `Drag the ${name} to a green spot and let go`
        : `Click a green spot to put the ${name} down · right-click or R: turn · Esc: put it aside`;
    } else if (waiting.length) {
      hint = touch ? 'Waiting to be placed (tap: turn · drag onto the island):' : 'Waiting to be placed (click: turn · drag onto the island):';
    } else {
      hint = touch ? 'Long-press a building to move it' : 'Right-click a building to move it';
    }
    ui.yard({
      hint,
      quiet: !placing && !waiting.length,
      chips: placing ? [] : waiting.map((b) => ({ id: b.id, label: getBuildingType(b.type).name })),
      actions: placing && touch ? [{ name: 'turn', label: '\u21bb Turn' }, { name: 'putAside', label: 'Put aside' }] : [],
    });
  }

  // Takes waiting building `id` to put it down. `at`: the pointer carrying
  // it (it shows there as soon as it is loaded); else it shows when the
  // pointer moves over the island.
  async function startPlacing(id, at = null) {
    const turns = placeTurns(base, id);
    const slot = base.plan.slots.find((s) => s.id === base.buildings.find((b) => b.id === id).slot);
    const mine = { id, turns, rotation: turns.includes(slot.rotation) ? slot.rotation : turns[0], anchor: null, point: at };
    placing = mine;
    await scene.setPlacingGhost(base, id, mine.rotation);
    // (Put down or aside while its model was loading.)
    if (placing !== mine) {
      if (!placing) scene.clearPlacing();
      return;
    }
    scene.hidePlacingGhost();
    scene.prepare();
    showYard();
    if (mine.point) hover(mine.point);
  }

  function stopPlacing() {
    placing = null;
    scene.clearPlacing();
    scene.highlight(null);
    if (base) showYard();
  }

  // The spot under `point` for the building being placed: its anchor
  // (footprint centred on the pointer), and whether it can go down there.
  // Carried by a finger: the spot a little above the finger, the building
  // floating over it (config.touch).
  function hover(point) {
    if (!placing) return;
    const carried = hold?.mode === 'carry';
    if (carried) placing.point = point;
    const finger = carried && touchLike(point.device);
    scene.setPlacingLift(finger ? config.touch.lift * config.cellSize : 0);
    const aim = finger ? { x: point.x, y: point.y - config.touch.offset } : point;
    const at = scene.groundAt(aim);
    if (!at) return;
    const b = base.buildings.find((x) => x.id === placing.id);
    const [w, d] = footprintOf(b.type, placing.rotation);
    const anchor = [Math.round(at[0] - w / 2), Math.round(at[1] - d / 2)];
    placing.anchor = anchor;
    const check = canPlace(base, placing.id, anchor, placing.rotation);
    scene.highlight(check.tiles, check.ok ? 'ok' : 'no');
    scene.movePlacingGhost(check.tiles, check.ok);
  }

  // Turns the building being placed (its next allowed turn); `point`: where
  // the pointer is, if known.
  async function turnPlacing(point) {
    if (!placing) return;
    const mine = placing;
    const i = mine.turns.indexOf(mine.rotation);
    mine.rotation = mine.turns[(i + 1) % mine.turns.length];
    await scene.setPlacingGhost(base, mine.id, mine.rotation);
    if (placing !== mine) {
      if (!placing) scene.clearPlacing();
      return;
    }
    scene.prepare();
    if (point) hover(point);
    else if (mine.anchor) {
      const check = canPlace(base, mine.id, mine.anchor, mine.rotation);
      scene.highlight(check.tiles, check.ok ? 'ok' : 'no');
      scene.movePlacingGhost(check.tiles, check.ok);
    }
  }

  // Puts the building being placed down on its anchor. Returns whether it
  // went down (if not, it says why and goes on being placed).
  function putDown() {
    if (!placing?.anchor) return false;
    const b = base.buildings.find((x) => x.id === placing.id);
    const result = placeStored(base, placing.id, placing.anchor, placing.rotation);
    if (!result.ok) {
      ui.say(`Not there: ${NOT_THERE[result.reason] ?? result.reason}.`);
      return false;
    }
    // Crew members where it went down step aside (engine/crew.js).
    syncCrew(base);
    const name = getBuildingType(b.type).name;
    stopPlacing();
    refresh();
    ui.say(result.moved.length ? `${name} moved (a planned spot moved out of its way).` : `${name} moved.`);
    redraw({ fresh: b.id, moved: true });
    return true;
  }

  // Picks up the building under `point`: it waits in the yard. `carry`: a
  // finger goes on holding it (it follows the finger at once). Returns
  // whether a building was picked up.
  function pickUp(point, { carry = false } = {}) {
    const id = scene.pickBuilding(point);
    if (id === null) return false;
    const result = storeBuilding(base, id);
    if (!result.ok) return false;
    if (carry) startPlacing(result.id, point);
    scene.highlight(null);
    refresh();
    const name = getBuildingType(base.buildings.find((x) => x.id === result.id).type).name;
    ui.say(carry ? `${name} picked up: drag it to a green spot and let go.` : `${name} picked up: click it to place it again.`);
    redraw().then(showYard);
    return true;
  }

  // A waiting building clicked or tapped in the yard: it turns (its next
  // turn, engine/moving.js), and is drawn again so.
  function turnWaiting(id) {
    const name = getBuildingType(base.buildings.find((b) => b.id === id).type).name;
    const result = turnStored(base, id);
    if (!result.ok) {
      if (result.reason === 'one-way') ui.say(`The ${name} only faces one way.`);
      return;
    }
    redraw();
  }

  // --- The pointer and keys (platform/gestures.js) -------------------------------------
  // What a press does is decided when it begins (`hold`): turn the camera
  // ('camera'), put down the building being placed with a click ('place', a
  // mouse), a waiting building pressed in the yard ('ghost', `id`: a tap
  // turns it, a drag carries it), or carry a building ('carry'; `from`:
  // 'yard' dragged from the yard, 'lift' a long press on the island, 'chip'
  // its name tapped first).
  let hold = null;
  const gestures = createGestures(onGesture, { now: platform.clock.now });
  let shownTouch = usingTouch();

  function onGesture(g) {
    // (The yard's hints follow the device in use.)
    if (usingTouch() !== shownTouch) {
      shownTouch = usingTouch();
      if (base) showYard();
    }
    if (!base) return;
    // In flight: only the camera can be dragged.
    if (flight) {
      if (g.type === 'press') { hold = { mode: 'camera' }; scene.drag.start(); }
      if (g.type === 'drag' && hold?.mode === 'camera') scene.drag.move(g.dx, g.dy);
      if (g.type === 'release' || g.type === 'abort') { hold = null; scene.drag.end(); }
      return;
    }
    switch (g.type) {
      case 'press': onPress(g); break;
      case 'drag': onDrag(g); break;
      case 'hover': hover(g); break;
      case 'longPress': onLongPress(g); break;
      case 'release': onRelease(g); break;
      case 'abort': onAbort(); break;
      case 'secondary': if (placing) turnPlacing(g); else pickUp(g); break;
      case 'command': command(g.name); break;
      default:
    }
  }

  // R and Escape, or the yard's buttons.
  function command(name) {
    if (!placing) return;
    if (name === 'turn') turnPlacing(null);
    if (name === 'putAside') stopPlacing();
  }

  function onPress(g) {
    // (A press on the view ends the naming, as a click elsewhere does.)
    stopNaming(true);
    if (placing) {
      if (touchLike(g.device)) {
        hold = { mode: 'carry', from: 'chip' };
        hover(g);
      } else hold = { mode: 'place' };
      return;
    }
    const stored = scene.pickStored(g);
    if (stored) {
      hold = { mode: 'ghost', id: stored };
      return;
    }
    hold = { mode: 'camera' };
    scene.drag.start();
  }

  function onDrag(g) {
    if (hold?.mode === 'ghost') {
      // Dragged out of the yard: carried.
      if (!g.moved) return;
      const { id } = hold;
      hold = { mode: 'carry', from: 'yard' };
      startPlacing(id, g);
      return;
    }
    if (hold?.mode === 'carry') {
      hover(g);
      return;
    }
    if (!placing) scene.drag.move(g.dx, g.dy);
    hover(g);
  }

  // A finger held on a building: picked up, and carried.
  function onLongPress(g) {
    if (hold?.mode !== 'camera' || placing) return;
    if (!pickUp(g, { carry: true })) return;
    scene.drag.end();
    hold = { mode: 'carry', from: 'lift' };
  }

  function onRelease(g) {
    const was = hold;
    if (was?.mode === 'carry') {
      // (Still held while it lands: the same spot as while carried.)
      drop(g, was.from);
      hold = null;
      return;
    }
    hold = null;
    if (was?.mode === 'ghost') {
      if (g.tap) turnWaiting(was.id);
      return;
    }
    scene.drag.end();
    if (!g.tap) return;
    if (placing) {
      hover(g);
      putDown();
      return;
    }
    // A click (or a tap) on an astronaut: name it.
    const hit = crewUnder(g, touchLike(g.device) ? 20 : 12);
    if (hit) startNaming(hit.id, hit.head);
  }

  // A finger lets go of the building it carries: it goes down where it is
  // green; anywhere else (red, back on the yard, or let go where it was
  // picked up, without moving) it waits in the yard.
  function drop(g, from) {
    if (!placing) return;
    const aside = (from !== 'chip' && !g.moved) || scene.pickStored(g) !== null;
    if (!aside) hover(g);
    if (aside || !putDown()) stopPlacing();
  }

  function onAbort() {
    const was = hold;
    hold = null;
    scene.drag.end();
    if (was?.mode === 'carry' && placing) stopPlacing();
  }

  // --- The time of day (engine/clock.js) ---------------------------------------------------
  // Every planet counts its hours (a day is DAY_SECONDS long); where it has
  // a cycle, the light follows them (night, dawn, day, dusk). The hours go
  // by the clock's `day` (platform/clock.js): they stop when the day is
  // paused ('day': the world goes on) or everything is stopped ('stop').
  let clockStart = clock.day;
  let shown = null;
  function resetClock() {
    clockStart = clock.day;
    shown = null;
  }
  const hourNow = () => (base ? hourAt(base.island.planet, clock.day - clockStart) : 0);
  // Jumps to hour `h` (the clock's start moves so that now is that hour).
  function setHour(h) {
    if (!base) return;
    clockStart -= ((Number(h) - hourNow() + 24) % 24) * (DAY_SECONDS / 24);
    shown = null;
  }
  // The clock's mode: 'run', 'day' (the day paused), 'stop' (all stopped).
  function setTimeMode(mode) {
    clock.setMode(mode);
    shown = null;
  }
  function updateTime() {
    if (!base) return;
    const hour = hourNow();
    const light = lightAt(base.island.planet, hour);
    // Planets without a cycle keep their own look (Aurora's night is its look).
    const { cycle } = getPlanet(base.island.planet).day;
    scene.setDaylight(cycle ? light.daylight : 1, cycle ? light.golden : 0, hour);
    const minute = Math.floor(hour * 60);
    const key = `${minute}|${clock.mode}`;
    if (key === shown) return;
    shown = key;
    ui.clock({ text: clockText(hour), hour, day: light.daylight >= 0.5, cycle, mode: clock.mode });
  }

  // --- Every picture ----------------------------------------------------------------------
  // The time (read once), the gestures (long press), the time of day, the
  // animations, the camera, the names, the picture. The world goes by the
  // world's time; the camera and the yard, which answer the player, by the
  // real time (platform/clock.js).
  function frame() {
    const times = clock.tick();
    gestures.update();
    updateTime();
    if (flight) stepFlight(times);
    scene.advance(times);
    if (base) showNames();
    scene.render(times.time);
  }

  // Listens to the player and draws a picture before every screen refresh.
  function run() {
    platform.input.listen(gestures.handle);
    frame();
    return platform.clock.onFrame(frame);
  }

  return {
    get base() { return base; },
    // In flight to the next planet (nothing else is played meanwhile).
    get flying() { return !!flight; },
    clock,
    run,
    frame,
    newBase,
    // A base kept from before (plain JSON, as `base` gives it: the app saves it), shown as it was.
    restore: (saved) => showBase(saved),
    build: buildKey,
    wake,
    clear,
    fly,
    hoverOffer,
    rename,
    stopNaming,
    placeWaiting: (id) => startPlacing(id),
    command,
    setHour,
    setTimeMode,
    // The buildings drawn again (a new camera angle; not in flight: the
    // vehicle is out of the base), or the look warmed up again (a new lighting).
    redraw: () => (flight ? null : redraw()),
    warmUp: () => base && scene.warmUp(base),
  };
}
