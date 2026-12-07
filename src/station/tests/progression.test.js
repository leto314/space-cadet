// PROGRESSION TESTS: the journey from planet to planet.
// Route order, the site plan (a spot for every building, the network and its
// tunnels, cables, room to breathe, close together, facing the viewer), the
// trees (habitat first, requirements, never stuck, how long each planet
// takes), building, clearing the tiles, moving buildings, the launch
// checklist, flying.
// Run: node tests/run.js progression

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CONFIG } from '../config.js';
import {
  PLANETS, DEFAULT_PLANET, ROUTE, PLANET_TREES, getTree, getBuildingType, footprintOf, buildingParts,
  offersOf, offerKey, parseKey, maxTier, givesOf, levelState, vehicleKey, fewestBuilds, bestPath, deadEnd,
  startBase, canBuild, build, plannedSpot, totals, isReadyForTravel, launchChecklist, baseStatus,
  nextPlanet, travel, generateIsland, planSite, WIRED, decorationsOnTiles, clearTiles, isOnRoute, cablePath, litLamps,
  storeBuilding, storedBuildings, canPlace, placeSpots, placeStored, placeTurns, turnStored, createRng,
  crewCapacity, awakeCount, sleepers, wakeUp, wakeAll, crewNeeds,
  FLIGHT, launchStyle, vehicleOf, boardingOf, boardingTime, boardingAt,
  CREW_ROLES, roleOf, crewTiles, crewCanStand, settleCrew, BUILDINGS,
  CREW_GROWTH, crewRoster, syncCrew, NAME_MAX, crewNumber, cleanName, crewName, crewLabel, setCrewName, getPlanet, DAY_SECONDS, hourAt, daylight, lightAt, clockText,
  walkable, reachableTiles, homeDoors, crewWays, trailsOf, crewAt, clearAt, WALK, SHIFT, PACE, CLIMB,
  spotsOf, watchersOf, patrolOf, dayOf, crewDays, hopOf, gravityOf, GAIT, BODY,
} from '../engine/index.js';

const start = (planet, seed = 1) => startBase({ seed, planet, island: CONFIG.island });
// A player's build: the building, then everyone it brings room for woken up
// (engine/crew.js). Tests of waking itself use build() and wakeUp().
const play = (base, key) => {
  const result = build(base, key);
  wakeAll(base);
  return result;
};
const key = ([x, z]) => `${x},${z}`;
const kindOf = (type) => getBuildingType(type).kind ?? 'ground';
const countOf = (base, type) => base.buildings.filter((b) => b.type === type).length;

// Bases for the plan tests: 30 islands per planet, made once.
const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);
const bases = ROUTE.flatMap((planet) => SEEDS.map((seed) => start(planet, seed)));

// Every offer key of a planet's tree ("drill", "drill@2"...), level by level.
const keysOf = (planet) => offersOf(getTree(planet)).map(offerKey);

// =================================================================================
// ROUTE
// =================================================================================

test('[route] the journey: Terra, Luna, Ares Prime, Thalassa, Nyxara, Glacius, Quartzia, Pyros, and Aurora at the end; every planet once', () => {
  assert.deepEqual(ROUTE, ['terra', 'luna', 'ares', 'thalassa', 'nyxara', 'glacius', 'quartzia', 'pyros', 'aurora']);
  assert.deepEqual(PLANETS.map((p) => p.id), ROUTE);
  assert.deepEqual(Object.keys(PLANET_TREES).sort(), [...ROUTE].sort());
  assert.equal(DEFAULT_PLANET, 'terra');
  assert.equal(CONFIG.defaultPlanet, 'terra');
  for (const planet of ROUTE) assert.equal(isOnRoute(planet), true);
});

test('[route] each planet leads to the next one; the journey ends on Aurora (no loop)', () => {
  ROUTE.slice(0, -1).forEach((planet, i) => assert.equal(nextPlanet(planet), ROUTE[i + 1]));
  assert.equal(nextPlanet('aurora'), null);
  assert.throws(() => nextPlanet('pluto'), /not on the route/);
});

// =================================================================================
// SITE PLAN
// =================================================================================

test('[plan] every island gets a spot for everything its planet allows, on buildable tiles, never shared', () => {
  for (const base of bases) {
    const { plan, island } = base;
    const tree = getTree(island.planet);
    const where = `seed ${base.seed} (${island.planet})`;
    const buildable = new Set(island.cells.filter((c) => c.buildable).map((c) => key([c.x, c.z])));
    // One slot per ground building of the tree (count of each), chain and start included.
    const wanted = new Map();
    const add = (type, n = 1) => wanted.set(type, (wanted.get(type) ?? 0) + n);
    const network = [tree.network.hub, ...tree.network.links];
    for (const type of new Set([tree.start, ...network])) add(type);
    for (const offer of offersOf(tree)) {
      // Upgrades stay on their building's spot; roofs and vehicles need none.
      if (offer.tier || ['roof', 'vehicle'].includes(kindOf(offer.type)) || network.includes(offer.type)) continue;
      add(offer.type, offer.count ?? 1);
    }
    for (const [type, n] of wanted) assert.equal(plan.slots.filter((s) => s.type === type).length, n, `${where}: ${type}`);
    assert.equal(plan.slots.length, [...wanted.values()].reduce((a, b) => a + b, 0), `${where}: extra slots`);
    // Each slot is the footprint of its type (turned), on buildable tiles; no tile twice.
    const used = new Set();
    for (const slot of plan.slots) {
      const [w, d] = footprintOf(slot.type, slot.rotation);
      const xs = slot.tiles.map((t) => t[0]);
      const zs = slot.tiles.map((t) => t[1]);
      assert.equal(slot.tiles.length, w * d, `${where}: ${slot.id} size`);
      assert.equal(Math.max(...xs) - Math.min(...xs) + 1, w, `${where}: ${slot.id} shape`);
      assert.equal(Math.max(...zs) - Math.min(...zs) + 1, d, `${where}: ${slot.id} shape`);
      assert.equal(slot.mirror, false);
      const turns = getBuildingType(slot.type).turns;
      if (turns) assert.ok(turns.includes(slot.rotation), `${where}: ${slot.id} turned ${slot.rotation}, allowed ${turns}`);
      // Solar panels face the sun and the viewer (+z at turn 0, +x at turn 1), never away.
      if (slot.type === 'solar-array') assert.ok([0, 1].includes(slot.rotation), `${where}: solar panels turned away`);
      for (const t of slot.tiles) {
        assert.ok(buildable.has(key(t)), `${where}: ${slot.id} on ${key(t)}, not buildable`);
        assert.ok(!used.has(key(t)), `${where}: ${key(t)} used twice`);
        used.add(key(t));
      }
    }
    for (const tunnel of plan.tunnels) {
      for (const t of tunnel.tiles) {
        assert.ok(buildable.has(key(t)) && !used.has(key(t)), `${where}: tunnel on ${key(t)}`);
        used.add(key(t));
      }
    }
  }
});

test('[plan] the network: each linked building on its own side of the hub, 1 or 2 tunnel tiles away, the first two at a right angle', () => {
  for (const base of bases) {
    const { plan, island } = base;
    const { hub, links } = getTree(island.planet).network;
    const where = `seed ${base.seed} (${island.planet})`;
    const hubSlot = plan.slots.find((s) => s.type === hub);
    const [hx, hz] = hubSlot.tiles[0];
    assert.equal(plan.tunnels.length, links.length, where);
    const directions = [];
    for (const tunnel of plan.tunnels) {
      assert.equal(tunnel.from, hubSlot.id, `${where}: a tunnel not from the hub`);
      const to = plan.slots.find((s) => s.id === tunnel.to);
      assert.ok(links.includes(to.type), `${where}: tunnel to ${to.type}`);
      assert.ok(tunnel.tiles.length === 1 || tunnel.tiles.length === 2, `${where}: tunnel of ${tunnel.tiles.length}`);
      // Hub, tunnel tiles: a straight line of neighbouring tiles; the building touches its end.
      const [dx, dz] = [tunnel.tiles[0][0] - hx, tunnel.tiles[0][1] - hz];
      assert.equal(Math.abs(dx) + Math.abs(dz), 1, `${where}: tunnel not next to the hub`);
      assert.equal(tunnel.axis, dx !== 0 ? 'x' : 'z');
      tunnel.tiles.forEach(([x, z], k) => assert.deepEqual([x, z], [hx + dx * (k + 1), hz + dz * (k + 1)], `${where}: tunnel bends`));
      const [ex, ez] = tunnel.tiles.at(-1);
      assert.ok(to.tiles.some(([x, z]) => x === ex + dx && z === ez + dz), `${where}: ${to.type} does not touch its tunnel`);
      directions.push([dx, dz]);
    }
    // Each link on its own side; the first two at a right angle (a corner, not a line).
    assert.equal(new Set(directions.map((d) => d.join())).size, directions.length, `${where}: two links on one side`);
    // (=== 0, not assert.equal: the product can be -0.)
    if (directions.length >= 2) assert.ok(directions[0][0] * directions[1][0] + directions[0][1] * directions[1][1] === 0, `${where}: links in a straight line`);
    // The lander is never joined.
    assert.ok(!plan.tunnels.some((t) => plan.slots.find((s) => s.id === t.to).type === 'lander'));
  }
});

test('[plan] cables: every wired building has one to the hub, over free tiles (or under a tunnel), never under a building', () => {
  for (const base of bases) {
    const { plan, island } = base;
    const where = `seed ${base.seed} (${island.planet})`;
    const hubSlot = plan.slots.find((s) => s.type === getTree(island.planet).network.hub);
    const taken = new Set(plan.slots.flatMap((s) => s.tiles.map(key)));
    const tunnels = new Set(plan.tunnels.flatMap((t) => t.tiles.map(key)));
    const buildable = new Set(island.cells.filter((c) => c.buildable).map((c) => key([c.x, c.z])));
    const wired = plan.slots.filter((s) => WIRED.includes(s.type));
    assert.deepEqual(plan.wires.map((w) => w.from).sort(), wired.map((s) => s.id).sort(), `${where}: a wired building without cable`);
    const side = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1;
    for (const wire of plan.wires) {
      assert.equal(wire.to, hubSlot.id);
      const from = plan.slots.find((s) => s.id === wire.from);
      for (const t of wire.tiles) {
        assert.ok(tunnels.has(key(t)) || (buildable.has(key(t)) && !taken.has(key(t))), `${where}: cable on ${key(t)}`);
      }
      // One tile step at a time, from beside the building to beside the hub.
      const way = [...wire.tiles];
      if (way.length) {
        assert.ok(from.tiles.some((t) => side(t, way[0])), `${where}: ${wire.id} does not leave its building`);
        assert.ok(hubSlot.tiles.some((t) => side(t, way.at(-1))), `${where}: ${wire.id} does not reach the hub`);
        for (let i = 1; i < way.length; i++) assert.ok(side(way[i - 1], way[i]), `${where}: ${wire.id} jumps`);
      } else {
        assert.ok(from.tiles.some((t) => hubSlot.tiles.some((h) => side(t, h))), `${where}: ${wire.id} empty`);
      }
    }
  }
});

test('[plan] close together: buildings gather around the hub (2 to 3.5 tiles on average, none far away)', () => {
  const centre = (tiles) => tiles.reduce((a, [x, z]) => [a[0] + x / tiles.length, a[1] + z / tiles.length], [0, 0]);
  for (const planet of ROUTE) {
    let sum = 0;
    let n = 0;
    for (const base of bases.filter((b) => b.island.planet === planet)) {
      const hub = centre(base.plan.slots.find((s) => s.type === getTree(planet).network.hub).tiles);
      for (const slot of base.plan.slots) {
        const d = Math.hypot(...centre(slot.tiles).map((v, k) => v - hub[k]));
        if (d === 0) continue;
        assert.ok(d <= 6, `seed ${base.seed} (${planet}): ${slot.id} ${d.toFixed(1)} tiles from the hub`);
        sum += d;
        n++;
      }
    }
    assert.ok(sum / n >= 2 && sum / n <= 3.5, `${planet}: ${(sum / n).toFixed(2)} tiles from the hub on average`);
  }
});

test('[plan] every building shows its front to the viewer (only the turns that do)', () => {
  // Checked on renders of each model at its four turns (see engine/catalog.js).
  const FRONT = {
    dish: [2, 3], 'wind-turbine': [0, 1], 'water-tank': [0, 1], 'solar-array': [0, 1], lander: [0, 1],
    'landing-pad-large': [0, 1], habitat: [1, 2], 'base-module': [0, 1], workshop: [0, 1], 'roof-solar': [0, 1],
    'research-lab': [0, 1], 'cargo-depot': [0],
  };
  for (const [type, turns] of Object.entries(FRONT)) assert.deepEqual(getBuildingType(type).turns, turns, `${type}: turns`);
  for (const base of bases) {
    for (const slot of base.plan.slots) {
      if (FRONT[slot.type]) assert.ok(FRONT[slot.type].includes(slot.rotation), `seed ${base.seed}: ${slot.id} turned ${slot.rotation}`);
    }
  }
});

test('[plan] room to breathe: buildings never side by side, mostly a free tile all around; half the island stays free', () => {
  const strict = {};
  for (const base of bases) {
    const { plan, island } = base;
    const where = `seed ${base.seed} (${island.planet})`;
    assert.ok(['strict', 'corners'].includes(plan.spacing), `${where}: spacing ${plan.spacing}`);
    strict[island.planet] = (strict[island.planet] ?? 0) + (plan.spacing === 'strict' ? 1 : 0);
    // Groups: each slot alone, except the network (hub, links, tunnels: one group).
    const group = new Map();
    const { hub, links } = getTree(island.planet).network;
    const inNetwork = (slot) => links.length && (slot.type === hub || links.includes(slot.type));
    for (const slot of plan.slots) for (const t of slot.tiles) group.set(key(t), inNetwork(slot) ? 'network' : slot.id);
    for (const tunnel of plan.tunnels) for (const t of tunnel.tiles) group.set(key(t), 'network');
    const near = plan.spacing === 'strict'
      ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
      : [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [k, g] of group) {
      const [x, z] = k.split(',').map(Number);
      for (const [dx, dz] of near) {
        const other = group.get(key([x + dx, z + dz]));
        assert.ok(!other || other === g, `${where}: ${g} touches ${other}`);
      }
    }
    // Even with everything built, at least half the buildable tiles stay free.
    const buildable = island.cells.filter((c) => c.buildable).length;
    assert.ok(group.size <= buildable * 0.5, `${where}: ${group.size} of ${buildable} tiles taken`);
  }
  // A free tile all around every building: always on Terra and Luna, on most
  // islands of the others (the later bases are bigger; corners may touch).
  assert.equal(strict.terra, SEEDS.length);
  assert.equal(strict.luna, SEEDS.length);
  for (const planet of ROUTE) assert.ok(strict[planet] >= SEEDS.length * 0.2, `only ${strict[planet]} strict plans on ${planet}`);
});

test('[plan] each building where it belongs: pads a little away from the hub, the water tank by the farm', () => {
  const centre = (slot) => slot.tiles.reduce((a, [x, z]) => [a[0] + x / slot.tiles.length, a[1] + z / slot.tiles.length], [0, 0]);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  for (const base of bases) {
    const { plan } = base;
    const where = `seed ${base.seed} (${base.island.planet})`;
    const slot = (type) => plan.slots.find((s) => s.type === type);
    const core = centre(plan.slots.find((s) => s.type === getTree(base.island.planet).network.hub));
    const pad = plan.slots.find((s) => kindOf(s.type) === 'pad');
    assert.ok(dist(centre(pad), core) >= 2, `${where}: the pad is ${dist(centre(pad), core).toFixed(1)} tiles from the modules`);
    if (slot('farm') && slot('water-tank')) assert.ok(dist(centre(slot('water-tank')), centre(slot('farm'))) <= 4, `${where}: water tank far from the farm`);
  }
});

test('[plan] every solar panel of an island faces the same way (the ground panel and the solar roofs)', () => {
  for (const base of bases) {
    assert.ok([0, 1].includes(base.plan.solarTurn), `seed ${base.seed}: solar turn ${base.plan.solarTurn}`);
    for (const slot of base.plan.slots.filter((s) => s.type === 'solar-array')) {
      assert.equal(slot.rotation, base.plan.solarTurn, `seed ${base.seed} (${base.island.planet}): the solar panel faces another way`);
    }
  }
});

test('[plan] the layout shows the base: tall buildings and pads stand behind or beside the hub, rarely in front of a module; the water tank by the farm', () => {
  const centreOf = (list) => list.reduce((a, [x, z]) => [a[0] + x / list.length, a[1] + z / list.length], [0, 0]);
  const tallTypes = ['dish', 'wind-turbine', 'landing-pad', 'landing-pad-large'];
  let tall = 0;
  let hiding = 0;
  const padsInFront = {};
  for (const base of bases) {
    const { slots } = base.plan;
    const hub = centreOf(slots[0].tiles);
    const shown = slots.filter((s) => ['module', 'pad'].includes(kindOf(s.type)) || getBuildingType(s.type).joins);
    for (const slot of slots.filter((s) => tallTypes.includes(s.type))) {
      tall++;
      const c = centreOf(slot.tiles);
      // The camera looks from +x +z: bigger x + z is closer to the viewer; x - z is across the screen.
      const hides = shown.some((m) => {
        if (m === slot) return false;
        const mc = centreOf(m.tiles);
        const ahead = (c[0] + c[1]) - (mc[0] + mc[1]);
        return ahead > 0 && ahead <= 3 && Math.abs((c[0] - c[1]) - (mc[0] - mc[1])) < 1.5;
      });
      if (hides) hiding++;
      if (slot.type === 'landing-pad' && c[0] + c[1] > hub[0] + hub[1] + 0.5) padsInFront[base.island.planet] = (padsInFront[base.island.planet] ?? 0) + 1;
    }
  }
  assert.ok(hiding <= tall * 0.08, `${hiding} of ${tall} tall buildings stand in front of the base`);
  // The rocket's pad behind or beside the hub (in front only on a few tight islands).
  for (const [planet, n] of Object.entries(padsInFront)) assert.ok(n <= SEEDS.length * 0.1, `${planet}: the rocket's pad in front of the hub on ${n} islands`);
});

test('[plan] cables are drawn loose: pulled taut over their own tiles (no staircase of right angles), never off them', () => {
  for (const base of bases.slice(0, 60)) {
    const { island, plan } = base;
    for (const wire of plan.wires) {
      const slotOf = (id) => plan.slots.find((s) => s.id === id);
      const centreOf = (list) => list.reduce((a, [x, z]) => [a[0] + (x + 0.5) / list.length, a[1] + (z + 0.5) / list.length], [0, 0]);
      const squares = [...wire.tiles, ...slotOf(wire.from).tiles, ...slotOf(wire.to).tiles].map(([x, z]) => [x + 0.5, z + 0.5]);
      const inside = (x, z) => squares.some(([cx, cz]) => Math.abs(x - cx) <= 0.5 && Math.abs(z - cz) <= 0.5);
      const points = [centreOf(slotOf(wire.from).tiles), ...wire.tiles.map(([x, z]) => [x + 0.5, z + 0.5]), centreOf(slotOf(wire.to).tiles)];
      const path = cablePath(points, inside);
      assert.ok(path.length <= points.length, `seed ${base.seed}: a longer path`);
      for (let i = 0; i < path.length - 1; i++) {
        for (let t = 0; t <= 1; t += 0.05) {
          const x = path[i][0] + (path[i + 1][0] - path[i][0]) * t;
          const z = path[i][1] + (path[i + 1][1] - path[i][1]) * t;
          assert.ok(inside(x, z), `seed ${base.seed} (${island.planet}): ${wire.id} leaves its tiles`);
        }
      }
      // A staircase (3 or more turns in a row) is pulled into fewer, longer runs.
      const turns = (list) => list.slice(1, -1).filter((p, i) => {
        const a = list[i];
        const b = list[i + 2];
        return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-6;
      }).length;
      assert.ok(turns(path) <= Math.max(1, turns(points)), `seed ${base.seed}: ${wire.id} has more bends than its tiles`);
    }
  }
});

test('[plan] the same seed gives the same plan; it is plain JSON', () => {
  for (const planet of ROUTE) {
    const island = generateIsland(3, { ...CONFIG.island, planet });
    const plan = planSite(island, getTree(planet), 3);
    assert.deepEqual(plan, planSite(island, getTree(planet), 3));
    assert.deepEqual(JSON.parse(JSON.stringify(plan)), plan);
  }
});

// =================================================================================
// START
// =================================================================================

test('[start] Terra starts with a base module, the other planets with a lander, each on its planned spot', () => {
  for (const base of bases) {
    const { planet } = base.island;
    const where = `seed ${base.seed} (${planet})`;
    assert.equal(base.buildings.length, 1, where);
    const [first] = base.buildings;
    assert.equal(first.type, planet === 'terra' ? 'base-module' : 'lander', where);
    assert.equal(base.plan.slots.find((s) => s.id === first.slot)?.type, first.type, where);
    if (planet !== 'terra') {
      assert.ok(['A', 'B'].includes(first.variant), where);
      assert.deepEqual(buildingParts(first).map((p) => p.model.split('/').pop()), ['lander_base.gltf', `lander_${first.variant}.gltf`]);
    }
  }
  const variants = new Set(bases.filter((b) => b.island.planet !== 'terra').map((b) => b.buildings[0].variant));
  assert.deepEqual([...variants].sort(), ['A', 'B']);
});

// =================================================================================
// TREES AND BUILDING
// =================================================================================

test('[tree] every planet: a tree in levels, level 1 open from the start, every offer once, upgrades of buildings offered before them', () => {
  for (const planet of ROUTE) {
    const tree = getTree(planet);
    const offers = offersOf(tree);
    assert.ok(tree.levels.length >= 3, `${planet}: ${tree.levels.length} levels`);
    assert.equal(tree.levels[0].unlock, null, `${planet}: level 1 must be open`);
    const keys = offers.map(offerKey);
    assert.equal(new Set(keys).size, keys.length, `${planet}: an offer twice`);
    for (const offer of offers) {
      assert.ok(getBuildingType(offer.type), `${planet}: ${offer.type}`);
      if (offer.tier) {
        assert.ok(offer.tier <= maxTier(offer.type), `${planet}: ${offerKey(offer)} has no such tier`);
        // The tier below is offered in this level or an earlier one.
        const below = offer.tier > 2 ? `${offer.type}@${offer.tier - 1}` : offer.type;
        const before = offers.find((o) => offerKey(o) === below);
        assert.ok(before && before.level <= offer.level, `${planet}: ${offerKey(offer)} before ${below}`);
      }
      for (const k of offer.requires?.buildings ?? []) assert.ok(keys.includes(k) || k === tree.start, `${planet}: ${offerKey(offer)} needs ${k}, not in the tree`);
    }
    // The vehicle (at its last stage) is in the tree; every level has something.
    assert.ok(keys.includes(vehicleKey(tree)), `${planet}: no ${vehicleKey(tree)}`);
    for (const level of tree.levels) assert.ok(level.offers.length, `${planet}: an empty level`);
  }
});

test('[tree] the bases grow with upgrades, not over the island: at most 11 spots on the ground per planet, more and more upgrades along the journey', () => {
  let upgrades = 0;
  for (const planet of ROUTE) {
    const { plan } = start(planet, 1);
    assert.ok(plan.slots.length <= 11, `${planet}: ${plan.slots.length} spots`);
    const n = offersOf(getTree(planet)).filter((o) => o.tier).length;
    if (planet === 'terra') assert.equal(n, 0, 'no upgrade on Terra');
    if (['quartzia', 'pyros', 'aurora'].includes(planet)) assert.ok(n >= 4, `${planet}: only ${n} upgrades`);
    upgrades += n;
  }
  assert.ok(upgrades >= 20, `${upgrades} upgrades in the journey`);
});

test('[build] a building needs its level open and its requirements; it goes on its planned spot, never beyond its count', () => {
  const base = start('terra', 4);
  // Level 2 (the dish) opens after 2 builds in level 1.
  const dish = canBuild(base, 'dish');
  assert.equal(dish.state, 'locked');
  assert.deepEqual(dish.missing, [{ kind: 'level', level: 1 }, { kind: 'power', need: 1, have: 0 }]);
  assert.equal(play(base, 'dish').ok, false);
  assert.deepEqual(plannedSpot(base, 'dish'), base.plan.slots.find((s) => s.type === 'dish').tiles);
  assert.deepEqual(levelState(base, 1).missing, [{ kind: 'builds', need: 2, have: 0, level: 0 }]);
  // A roof goes on the base module, and gives power.
  const roof = play(base, 'roof-solar');
  assert.ok(roof.ok);
  assert.equal(roof.building.slot, 'base-module-1/roof');
  assert.equal(totals(base).power, 1);
  // Only one roof: the cargo roof has no room any more.
  assert.equal(canBuild(base, 'roof-cargo').state, 'full');
  assert.equal(canBuild(base, 'roof-solar').state, 'done');
  // One more build in level 1 opens level 2; the dish goes on its spot, once.
  assert.ok(play(base, 'containers').ok);
  assert.equal(levelState(base, 1).open, true);
  const built = play(base, 'dish');
  assert.ok(built.ok);
  assert.equal(built.building.slot, 'dish-1');
  assert.equal(canBuild(base, 'dish').state, 'done');
  // The landing pad needs 2 power and 1 storage (level 3 opens with the dish).
  assert.deepEqual(canBuild(base, 'landing-pad').missing, [{ kind: 'power', need: 2, have: 1 }]);
});

test('[build] roofs need a built module (not the lab: its dome has no roof); the vehicle stands on its pad', () => {
  const base = start('luna', 2);
  assert.deepEqual(canBuild(base, 'roof-solar').missing, [{ kind: 'level', level: 1 }, { kind: 'crew', need: 3, have: 2 }, { kind: 'module', type: 'habitat' }]);
  play(base, 'habitat');
  assert.equal(play(base, 'roof-cargo').building.slot, 'habitat-1/roof');
  for (const key of ['solar-array', 'solar-array', 'cargo-depot', 'research-lab']) assert.ok(play(base, key).ok, key);
  // The lab has no roof: every roof is taken.
  assert.equal(canBuild(base, 'roof-solar').state, 'full');
  for (const key of ['cargo-depot@2', 'landing-pad']) assert.ok(play(base, key).ok, key);
  const rocket = play(base, 'moon-rocket');
  assert.ok(rocket.ok);
  assert.equal(rocket.building.slot, base.buildings.find((b) => b.type === 'landing-pad').slot);
  assert.equal(isReadyForTravel(base), true);
});

test('[build] where the crew arrives by lander, the habitat comes first: nothing else can be built before it', () => {
  for (const planet of ROUTE.filter((id) => getTree(id).start === 'lander')) {
    for (const seed of [1, 2]) {
      const base = start(planet, seed);
      const open = keysOf(planet).filter((k) => canBuild(base, k).ok);
      assert.deepEqual(open, ['habitat'], `${planet}: ${open.join(', ')} open at the start`);
      play(base, 'habitat');
      assert.ok(keysOf(planet).some((k) => k !== 'habitat' && canBuild(base, k).ok), `${planet}: nothing after the habitat`);
    }
  }
});

test('[build] levels open one after the other: a locked level cannot be built from, and opens when its unlock is met', () => {
  for (const planet of ROUTE) {
    const base = start(planet, 3);
    const tree = getTree(planet);
    for (let guard = 0; guard < 80; guard++) {
      // Whatever can be built belongs to an open level.
      for (const offer of offersOf(tree)) {
        if (canBuild(base, offerKey(offer)).ok) assert.ok(levelState(base, offer.level).open, `${planet}: ${offerKey(offer)} buildable in a locked level`);
      }
      // A level is open only if the one before is.
      for (let l = 1; l < tree.levels.length; l++) if (levelState(base, l).open) assert.ok(levelState(base, l - 1).open, `${planet}: level ${l + 1} before ${l}`);
      const key = keysOf(planet).find((k) => canBuild(base, k).ok);
      if (!key) break;
      play(base, key);
    }
    assert.ok(tree.levels.every((_, l) => levelState(base, l).open), `${planet}: a level never opens`);
  }
});

test('[build] upgrades happen in place: same building, same spot, the next tier, and it gives more', () => {
  const base = start('pyros', 5);
  const path = bestPath(base);
  for (const key of path) {
    const { type, tier } = parseKey(key);
    if (tier === 1) { assert.ok(play(base, key).ok, key); continue; }
    const before = base.buildings.find((b) => b.type === type && (b.tier ?? 1) === tier - 1);
    const tiles = plannedSpot(base, key);
    const had = totals(base);
    const count = base.buildings.length;
    assert.ok(play(base, key).ok, key);
    assert.equal(base.buildings.length, count, `${key}: a new building instead of an upgrade`);
    assert.equal(before.tier, tier, `${key}: not upgraded`);
    assert.deepEqual(base.plan.slots.find((s) => s.id === before.slot).tiles, tiles, `${key}: moved`);
    const gain = Object.keys(had).some((k) => totals(base)[k] > had[k]);
    assert.ok(gain || kindOf(type) === 'vehicle', `${key}: gives nothing more`);
  }
  assert.ok(isReadyForTravel(base));
  // An upgrade needs the tier below: no Cargo Depot C straight from nothing.
  const fresh = start('pyros', 5);
  assert.ok(canBuild(fresh, 'cargo-depot@3').missing.some((m) => m.kind === 'building' && m.type === 'cargo-depot@2'));
});

test('[build] never stuck: whatever the player builds, in any order, the vehicle can still be built (the roofs are the only lasting choice)', () => {
  for (const planet of ROUTE) {
    for (const seed of [1, 2]) {
      const stuck = deadEnd(start(planet, seed));
      assert.equal(stuck, null, `${planet} seed ${seed}: stuck with ${stuck}`);
    }
  }
});

test('[build] each planet takes a little longer: 5 builds to launch on Terra, then more and more, 17 on Aurora', () => {
  const fewest = ROUTE.map((planet) => fewestBuilds(start(planet, 1)));
  assert.deepEqual(fewest, [5, 8, 10, 12, 13, 14, 15, 16, 17], `fewest builds: ${fewest.join(', ')}`);
});

test('[build] more than one way: power and storage come from different kinds of building on every planet', () => {
  for (const planet of ROUTE) {
    const tree = getTree(planet);
    const types = (k) => new Set(offersOf(tree).filter((o) => !o.tier && givesOf(tree, o.type)[k]).map((o) => o.type));
    assert.ok(types('power').size >= 2 && types('storage').size >= 2, `${planet}: a single way for power or storage`);
  }
});

test('[build] the launch checklist lists everything the vehicle needs and ticks what stands', () => {
  const base = start('ares', 5);
  const list = launchChecklist(base);
  assert.deepEqual(list.filter((c) => c.kind === 'building').map((c) => c.type), ['habitat', 'landing-pad-large', 'dropship']);
  assert.deepEqual(list.filter((c) => c.kind !== 'building').map((c) => [c.kind, c.need]), [['crew', 7], ['power', 4], ['storage', 2], ['food', 2], ['materials', 3]]);
  assert.ok(list.every((c) => !c.done));
  play(base, 'habitat');
  play(base, 'wind-turbine');
  const after = launchChecklist(base);
  assert.ok(after.find((c) => c.type === 'habitat').done);
  assert.deepEqual(after.find((c) => c.kind === 'power'), { kind: 'power', need: 4, have: 2, done: false });
  // Aurora: the starship, stage by stage.
  const last = launchChecklist(start('aurora', 1)).filter((c) => c.kind === 'building').map((c) => c.type);
  for (const k of ['starship', 'starship@2', 'starship@3', 'starship@4', 'command-center', 'cargo-depot@2']) assert.ok(last.includes(k), `aurora: ${k} not in the checklist`);
});

test('[build] the journey box status: the levels with their offers, open or not, and only the resources of the planet', () => {
  const base = start('ares', 5);
  const status = baseStatus(base);
  assert.deepEqual(status.levels.map((l) => l.offers.map((o) => o.key)), getTree('ares').levels.map((l) => l.offers.map(offerKey)));
  assert.deepEqual(status.levels.map((l) => l.open), [true, false, false, false]);
  assert.deepEqual(status.resources, ['power', 'storage', 'water', 'food', 'materials']);
  assert.deepEqual(baseStatus(start('terra', 1)).resources, ['power', 'storage', 'research']);
  const upgrade = status.offers.find((o) => o.key === 'wind-turbine@2');
  assert.equal(upgrade.upgrade, true);
  assert.equal(upgrade.name, 'Tall Wind Turbine');
  assert.deepEqual(upgrade.gives, { power: 4 });
  // Traits change what buildings give (Thalassa's winds).
  assert.equal(baseStatus(start('thalassa', 1)).offers.find((o) => o.key === 'wind-turbine').gives.power, 3);
  // Every building has its look now (none is waiting for its model).
  for (const planet of ROUTE) assert.ok(baseStatus(start(planet, 1)).offers.every((o) => !o.pending), `${planet}: a look still to come`);
});

test('[build] no blockage: on every island, everything planned can be built, every spot gets filled, and the base is ready to leave', () => {
  for (const original of bases) {
    const base = structuredClone(original);
    const planet = base.island.planet;
    const where = `seed ${base.seed} (${planet})`;
    // Build whatever can be built, until nothing can.
    for (let guard = 0; guard < 100; guard++) {
      const key = keysOf(planet).find((k) => canBuild(base, k).ok);
      if (!key) break;
      play(base, key);
    }
    assert.ok(isReadyForTravel(base), `${where}: not ready to leave after building everything`);
    // Every planned spot holds its building; every offer is built out (roofs: all roofs used).
    const used = new Set(base.buildings.map((b) => b.slot));
    for (const slot of base.plan.slots) assert.ok(used.has(slot.id), `${where}: ${slot.id} left empty`);
    for (const key of keysOf(planet)) assert.ok(['done', 'full'].includes(canBuild(base, key).state), `${where}: ${key} still ${canBuild(base, key).state}`);
  }
});

test('[build] lamp posts come with the base: none on a new base, one more every two buildings, each by a building that stands, on free tile corners', () => {
  for (const original of bases.filter((b) => b.seed <= 10)) {
    const base = structuredClone(original);
    const where = `seed ${base.seed} (${base.island.planet})`;
    assert.equal(litLamps(base).length, 0, `${where}: lamps on a new base`);
    let last = 0;
    for (let guard = 0; guard < 100; guard++) {
      const next = keysOf(base.island.planet).find((k) => canBuild(base, k).ok);
      if (!next) break;
      play(base, next);
      const lamps = litLamps(base);
      // Never more than one new lamp per building, never more than planned or wanted.
      assert.ok(lamps.length <= last + 1 && lamps.length >= last, `${where}: ${last} -> ${lamps.length} lamps`);
      assert.ok(lamps.length <= Math.ceil((base.buildings.length - 1) / 2), `${where}: too many lamps`);
      for (const lamp of lamps) assert.ok(base.plan.lamps.some((l) => l[0] === lamp[0] && l[1] === lamp[1]), `${where}: a lamp off the plan`);
      last = lamps.length;
    }
    assert.ok(last >= Math.min(3, base.plan.lamps.length), `${where}: only ${last} lamps on the finished base`);
    // Planned on corners where no building stands on the four tiles, except
    // one round building (its empty outer corner): never inside a building,
    // never between two.
    const owner = new Map(base.plan.slots.flatMap((s) => s.tiles.map((t) => [key(t), s])));
    for (const [x, z] of base.plan.lamps) {
      const around = [[x - 1, z - 1], [x, z - 1], [x - 1, z], [x, z]].map((t) => owner.get(key(t))).filter(Boolean);
      assert.ok(around.length <= 1, `${where}: a lamp at ${x},${z} touches ${around.map((sl) => sl.id).join(' and ')}`);
      for (const slot of around) {
        assert.ok(['module', 'pad'].includes(kindOf(slot.type)) || ['water-tank', 'eco-module', 'farm', 'greenhouse'].includes(slot.type), `${where}: a lamp on ${slot.id}`);
      }
    }
  }
});

test('[build] fixed organisation: the plan is made before anything is built, never changes, and each building lands on its planned spot whatever the order', () => {
  for (const planet of ROUTE) {
    for (const seed of [1, 2]) {
      // Two players build the same island in two different orders.
      const spots = (order) => {
        const base = start(planet, seed);
        const plan = structuredClone(base.plan);
        for (let guard = 0; guard < 100; guard++) {
          const open = keysOf(planet).filter((k) => canBuild(base, k).ok);
          if (!open.length) break;
          play(base, order === 'first' ? open[0] : open[open.length - 1]);
          assert.deepEqual(base.plan, plan, `${planet} seed ${seed}: the plan changed while building`);
        }
        // Ground buildings: where each type stands. Roofs are interchangeable
        // (any roof on any built module), so only their count is compared.
        const where = {};
        for (const b of base.buildings) {
          if (kindOf(b.type) === 'roof') continue;
          where[b.type] = [...(where[b.type] ?? []), b.slot].sort();
          const planned = plan.slots.find((s) => s.id === b.slot);
          const pad = kindOf(b.type) === 'vehicle' ? getBuildingType(b.type).pad : b.type;
          assert.equal(planned?.type, pad, `${planet} seed ${seed}: ${b.type} on ${b.slot}`);
        }
        return where;
      };
      const a = spots('first');
      const b = spots('last');
      for (const type of Object.keys(a).filter((t) => b[t])) {
        assert.deepEqual(a[type], b[type], `${planet} seed ${seed}: ${type} moved with the order of building`);
      }
    }
  }
});

test('[build] clearing the decorations off the tiles frees them for later; the plan and the rest stay', () => {
  for (const planet of ROUTE) {
    const base = start(planet, 6);
    const before = structuredClone(base);
    const onTiles = base.island.rocks.filter((r) => r.cell);
    assert.equal(decorationsOnTiles(base), new Set(onTiles.map((r) => r.cell)).size);
    const result = clearTiles(base);
    const cells = new Set(onTiles.map((r) => r.cell));
    assert.deepEqual(result, { ok: cells.size > 0, tiles: cells.size });
    assert.equal(decorationsOnTiles(base), 0);
    // What the button shows: the count of tiles to clear, 0 (button off) afterwards.
    assert.equal(baseStatus(before).decorations, cells.size);
    assert.equal(baseStatus(base).decorations, 0);
    for (const cell of base.island.cells) {
      if (cells.has(`${cell.x},${cell.z}`)) assert.ok(cell.buildable && !cell.rock, `${planet}: tile ${cell.x},${cell.z} still blocked`);
    }
    // The rim and mountain decorations, the plan and the buildings do not change.
    assert.deepEqual(base.island.rocks, before.island.rocks.filter((r) => !r.cell));
    assert.deepEqual(base.plan, before.plan);
    assert.deepEqual(base.buildings, before.buildings);
    assert.deepEqual(clearTiles(base), { ok: false, tiles: 0 });
  }
});

// =================================================================================
// TRAVEL
// =================================================================================

// Builds what can be built (first in the menu first) until the vehicle stands.
function buildUntilReady(base) {
  const keys = keysOf(base.island.planet);
  for (let guard = 0; guard < 80 && !isReadyForTravel(base); guard++) {
    const key = keys.find((k) => canBuild(base, k).ok);
    assert.ok(key, `${base.island.planet}: nothing to build and not ready`);
    play(base, key);
  }
  return base;
}

// --- Moving buildings (engine/moving.js) -------------------------------------------

// A base with everything it can build, on `planet`.
function grown(planet, seed, builds = 100) {
  const base = start(planet, seed);
  for (let guard = 0; guard < builds; guard++) {
    const next = keysOf(planet).find((k) => canBuild(base, k).ok);
    if (!next) break;
    play(base, next);
  }
  return base;
}
const anchorOf = (tiles) => [Math.min(...tiles.map((t) => t[0])), Math.min(...tiles.map((t) => t[1]))];
const slotFor = (base, b) => base.plan.slots.find((s) => s.id === b.slot);

// Nothing overlaps: every tile holds one spot (stored ones hold none), tunnels
// and spots never share a tile, cables run over free tiles or under tunnels,
// tunnels are straight from the hub to their building.
function assertSoundPlan(base, where) {
  const buildable = new Set(base.island.cells.filter((c) => c.buildable).map((c) => key([c.x, c.z])));
  const owner = new Map();
  for (const slot of base.plan.slots.filter((s) => !s.stored)) {
    for (const t of slot.tiles) {
      assert.ok(buildable.has(key(t)), `${where}: ${slot.id} off the buildable tiles`);
      assert.ok(!owner.has(key(t)), `${where}: ${slot.id} on ${owner.get(key(t))}`);
      owner.set(key(t), slot.id);
    }
  }
  const hub = base.plan.slots[0];
  for (const tunnel of base.plan.tunnels) {
    for (const t of tunnel.tiles) {
      assert.ok(!owner.has(key(t)), `${where}: ${tunnel.id} under ${owner.get(key(t))}`);
      owner.set(key(t), 'network');
    }
    const [hx, hz] = hub.tiles[0];
    const straight = tunnel.tiles.every(([x, z]) => (tunnel.axis === 'x' ? z === hz : x === hx));
    assert.ok(straight, `${where}: ${tunnel.id} not straight from the hub`);
  }
  for (const wire of base.plan.wires) {
    for (const t of wire.tiles) {
      const who = owner.get(key(t));
      assert.ok(!who || who === 'network', `${where}: ${wire.id} under ${who}`);
    }
  }
  for (const b of base.buildings) {
    const slot = base.plan.slots.find((s) => s.id === b.slot.replace(/\/roof$/, ''));
    assert.ok(slot, `${where}: ${b.type} has no spot`);
  }
  // Lamp posts never inside a building or between two.
  for (const [x, z] of base.plan.lamps) {
    const around = [[x - 1, z - 1], [x, z - 1], [x - 1, z], [x, z]].filter((t) => owner.has(key(t)) && owner.get(key(t)) !== 'network');
    assert.ok(around.length <= 1, `${where}: a lamp at ${x},${z} among buildings`);
  }
}

test('[move] picking a building up: it waits aside with what stands on it (roof, vehicle), its tiles, tunnels and cables go', () => {
  for (const planet of ROUTE) {
    const base = grown(planet, 4);
    const where = `${planet} seed 4`;
    // A module with its roof, through the roof.
    const roof = base.buildings.find((b) => kindOf(b.type) === 'roof');
    if (roof) {
      const module = base.buildings.find((b) => b.slot === roof.slot.replace(/\/roof$/, ''));
      const result = storeBuilding(base, roof.id);
      assert.deepEqual(result, { ok: true, id: module.id }, `${where}: the roof picks its module up`);
      assert.ok(roof.stored && module.stored);
      assert.deepEqual(storedBuildings(base).map((b) => b.id), [module.id], `${where}: only the module waits (its roof on it)`);
      assert.ok(!base.plan.tunnels.some((t) => t.to === module.slot || t.from === module.slot), `${where}: a tunnel to a stored module`);
      assert.ok(!base.plan.wires.some((w) => w.from === module.slot), `${where}: a cable to a stored module`);
      assert.deepEqual(storeBuilding(base, module.id), { ok: false, reason: 'stored' });
    }
    // A pad with its vehicle, through the vehicle.
    const vehicle = base.buildings.find((b) => kindOf(b.type) === 'vehicle');
    const pad = base.buildings.find((b) => b.slot === vehicle.slot && kindOf(b.type) === 'pad');
    assert.deepEqual(storeBuilding(base, vehicle.id), { ok: true, id: pad.id });
    assert.ok(vehicle.stored && pad.stored);
    assertSoundPlan(base, where);
    // Stored buildings still count, but nothing else happens until they are
    // put down: no building, upgrading, clearing, flying.
    assert.ok(isReadyForTravel(base), `${where}: storing the pad lost the vehicle`);
    assert.ok(baseStatus(base).moving >= 1);
    for (const k of keysOf(planet)) assert.ok(['moving', 'done', 'full'].includes(canBuild(base, k).state), `${where}: ${k} ${canBuild(base, k).state} while moving`);
    assert.ok(baseStatus(base).offers.every((o) => o.state !== 'available'));
    assert.equal(travel(base, { seed: 1, island: CONFIG.island }).reason, 'moving');
    assert.equal(clearTiles(base).ok, false);
    // Roofs and vehicles only go on what stands.
    assert.deepEqual(storeBuilding(base, 999), { ok: false, reason: 'unknown' });
  }
});

test('[move] putting a building down: only on free buildable tiles, in its turns, never across a tunnel in use; back on its spot gives the same plan', () => {
  for (const planet of ROUTE) {
    const base = grown(planet, 5);
    const where = `${planet} seed 5`;
    const plan = structuredClone(base.plan);
    const target = base.buildings.find((b) => kindOf(b.type) !== 'roof' && kindOf(b.type) !== 'vehicle' && b.id !== 1);
    const slot = structuredClone(slotFor(base, target));
    storeBuilding(base, target.id);
    const other = base.buildings.find((b) => !b.stored && kindOf(b.type) !== 'roof' && kindOf(b.type) !== 'vehicle');
    assert.equal(canPlace(base, target.id, anchorOf(slotFor(base, other).tiles), slot.rotation).reason, 'taken', `${where}: on ${other.type}`);
    assert.equal(canPlace(base, target.id, [-5, -5], slot.rotation).reason, 'off');
    const wrong = [0, 1, 2, 3].find((t) => !(getBuildingType(target.type).turns ?? [0, 1, 2, 3]).includes(t));
    if (wrong !== undefined) assert.equal(canPlace(base, target.id, anchorOf(slot.tiles), wrong).reason, 'turn');
    const tunnel = base.plan.tunnels[0];
    if (tunnel && footprintOf(target.type, slot.rotation).join() === '1,1') {
      assert.equal(canPlace(base, target.id, tunnel.tiles[0], slot.rotation).reason, 'tunnel', `${where}: across a tunnel`);
    }
    const back = placeStored(base, target.id, anchorOf(slot.tiles), slot.rotation);
    assert.ok(back.ok, `${where}: cannot go back (${back.reason})`);
    assert.deepEqual(storedBuildings(base), []);
    const { links, ...now } = base.plan;
    assert.deepEqual(now, plan, `${where}: the plan changed after putting it back`);
  }
});

test('[move] turning a waiting building (a tap or a click on it in the yard): its next allowed turn, round and back; its footprint turns with it; it goes down turned so; only what waits, and never a building with one turn', () => {
  for (const planet of ROUTE) {
    const base = grown(planet, 5);
    const where = `${planet} seed 5`;
    const target = base.buildings.find((b) => kindOf(b.type) !== 'roof' && kindOf(b.type) !== 'vehicle' && b.id !== 1 && placeTurns(base, b.id).length > 1);
    if (!target) continue;
    assert.deepEqual(turnStored(base, target.id), { ok: false, reason: 'not-waiting' }, `${where}: turned while standing`);
    storeBuilding(base, target.id);
    const turns = placeTurns(base, target.id);
    const slot = slotFor(base, target);
    const first = slot.rotation;
    const seen = [first];
    for (let i = 1; i <= turns.length; i++) {
      const result = turnStored(base, target.id);
      assert.ok(result.ok, `${where}: ${result.reason}`);
      assert.equal(result.rotation, turns[(turns.indexOf(first) + i) % turns.length], `${where}: not the next turn`);
      assert.equal(slotFor(base, target).rotation, result.rotation);
      const [w, d] = footprintOf(target.type, result.rotation);
      assert.equal(slotFor(base, target).tiles.length, w * d, `${where}: footprint`);
      const xs = slotFor(base, target).tiles.map((t) => t[0]);
      const zs = slotFor(base, target).tiles.map((t) => t[1]);
      assert.deepEqual([Math.max(...xs) - Math.min(...xs) + 1, Math.max(...zs) - Math.min(...zs) + 1], [w, d], `${where}: footprint turned`);
      seen.push(result.rotation);
    }
    assert.equal(seen.at(-1), first, `${where}: round and back`);
    // Turned once more, it goes down turned so, somewhere it fits.
    const { rotation } = turnStored(base, target.id);
    const spot = placeSpots(base, target.id, rotation)[0];
    assert.ok(spot, `${where}: nowhere to put it down turned ${rotation}`);
    assert.ok(placeStored(base, target.id, spot.anchor ?? spot, rotation).ok);
    assert.equal(slotFor(base, target).rotation, rotation);
    assertSoundPlan(base, where);
  }
  // One turn only (the landing pad faces the viewer one way): never turned.
  const base = grown('terra', 5);
  const oneWay = base.buildings.find((b) => kindOf(b.type) !== 'roof' && kindOf(b.type) !== 'vehicle' && b.id !== 1 && placeTurns(base, b.id).length === 1);
  if (oneWay) {
    storeBuilding(base, oneWay.id);
    assert.deepEqual(turnStored(base, oneWay.id), { ok: false, reason: 'one-way' });
  }
});

test('[move] moving buildings around never blocks the base: planned spots under a building move to free room, nothing overlaps, tunnels and cables follow, and everything can still be built', () => {
  for (const planet of ROUTE) {
    for (const seed of [1, 2, 3]) {
      const where = `${planet} seed ${seed}`;
      const base = grown(planet, seed, 4);
      const rng = createRng(seed * 31);
      let moves = 0;
      let displaced = 0;
      for (let round = 0; round < 6; round++) {
        const standing = base.buildings.filter((b) => !b.stored && kindOf(b.type) !== 'roof' && kindOf(b.type) !== 'vehicle');
        const b = standing[Math.floor(rng.next() * standing.length)];
        storeBuilding(base, b.id);
        assertSoundPlan(base, where);
        const turns = placeTurns(base, b.id);
        const turn = turns[Math.floor(rng.next() * turns.length)];
        const spots = placeSpots(base, b.id, turn);
        assert.ok(spots.length > 0, `${where}: nowhere to put ${b.type} down`);
        const spot = spots[Math.floor(rng.next() * spots.length)];
        const result = placeStored(base, b.id, spot, turn);
        assert.ok(result.ok, `${where}: ${result.reason}`);
        displaced += result.moved.length;
        for (const m of result.moved) assert.equal(slotFor(base, { slot: m.id }).tiles.length, getBuildingType(slotFor(base, { slot: m.id }).type).footprint?.reduce((x, y) => x * y) ?? 1);
        assertSoundPlan(base, where);
        moves++;
      }
      // Then the rest of the base gets built: every planned spot filled, ready to leave.
      for (let guard = 0; guard < 100; guard++) {
        const next = keysOf(planet).find((k) => canBuild(base, k).ok);
        if (!next) break;
        play(base, next);
      }
      assert.ok(isReadyForTravel(base), `${where}: not ready after ${moves} moves`);
      const used = new Set(base.buildings.map((b) => b.slot));
      for (const slot of base.plan.slots) assert.ok(used.has(slot.id), `${where}: ${slot.id} left empty after the moves`);
      assertSoundPlan(base, where);
    }
  }
});

test('[move] a tunnel is laid again when a module comes back in line with the hub, over free tiles', () => {
  for (const planet of ROUTE) {
    const base = grown(planet, 7);
    const link = base.plan.tunnels[0];
    if (!link) continue;
    const module = base.buildings.find((b) => b.slot === link.to && kindOf(b.type) !== 'vehicle' && kindOf(b.type) !== 'roof');
    const slot = structuredClone(slotFor(base, module));
    storeBuilding(base, module.id);
    assert.ok(!base.plan.tunnels.some((t) => t.to === link.to));
    placeStored(base, module.id, anchorOf(slot.tiles), slot.rotation);
    const again = base.plan.tunnels.find((t) => t.to === link.to);
    assert.deepEqual(again?.tiles, link.tiles, `${planet}: the tunnel to ${link.to} is not back`);
  }
});

test('[travel] refused before the vehicle stands', () => {
  assert.deepEqual(travel(start('terra', 2), { seed: 10, island: CONFIG.island }), { ok: false, reason: 'not-ready' });
});

test('[travel] the whole journey, Terra to Aurora; it ends there, with the starship built', () => {
  let base = start('terra', 11);
  const visited = [base.island.planet];
  for (let leg = 0; leg < ROUTE.length - 1; leg++) {
    buildUntilReady(base);
    const result = travel(base, { seed: 100 + leg, island: CONFIG.island });
    assert.ok(result.ok);
    base = result.base;
    visited.push(base.island.planet);
    assert.equal(base.seed, 100 + leg);
    assert.equal(base.buildings.length, 1);
    assert.equal(isReadyForTravel(base), false);
  }
  assert.deepEqual(visited, ROUTE);
  buildUntilReady(base);
  assert.equal(base.buildings.find((b) => b.type === 'starship').tier, 4);
  assert.deepEqual(travel(base, { seed: 7, island: CONFIG.island }), { ok: false, reason: 'end-of-route' });
  assert.equal(baseStatus(base).next, null);
});

test('[travel] same seed and same actions give the same base; it survives a JSON round trip', () => {
  const play = () => buildUntilReady(start('glacius', 8));
  assert.deepEqual(play(), play());
  const base = play();
  const copy = JSON.parse(JSON.stringify(base));
  assert.deepEqual(copy, base);
  assert.equal(countOf(copy, 'heavy-rocket'), 1);
});

// =================================================================================
// CREW (engine/crew.js: roles, where the crew stands; the look is render/crew.js)
// =================================================================================

test('[crew] every building the crew looks after has one role (not the lander, not the vehicles); roles: commander, engineer, cargo, scientist, botanist, miner, pilot, and free crew', () => {
  assert.deepEqual(Object.keys(CREW_ROLES), ['commander', 'engineer', 'cargo', 'scientist', 'botanist', 'miner', 'pilot', 'free']);
  const listed = Object.values(CREW_ROLES).flat();
  assert.equal(new Set(listed).size, listed.length, 'a building with two roles');
  for (const type of listed) assert.ok(BUILDINGS.some((b) => b.id === type), `${type}: not a building`);
  for (const planet of ROUTE) {
    const tree = getTree(planet);
    for (const type of new Set([tree.network.hub, ...tree.network.links, ...offersOf(tree).map((o) => o.type)])) {
      if (type === 'lander' || kindOf(type) === 'vehicle') assert.equal(roleOf(type), null, type);
      else assert.ok(roleOf(type), `${planet}: nobody works at ${type}`);
    }
  }
  assert.equal(roleOf('cargo-depot'), 'cargo');
  assert.equal(roleOf('landing-pad-large'), 'pilot');
});

test('[crew] where the crew stands: free buildable tiles next to a building that stands, never on a spot of the plan (built or planned) or a tunnel; at least one at landing, three once the base grows', () => {
  for (const planet of ROUTE) {
    for (const seed of [1, 2, 3]) {
      for (const base of [start(planet, seed), grown(planet, seed, 5), grown(planet, seed)]) {
        const where = `${planet} seed ${seed}, ${base.buildings.length} buildings`;
        const tiles = crewTiles(base);
        // At landing, the lander's neighbours are often planned spots: at least
        // one tile (the one or two who land can share it); then more.
        assert.ok(tiles.length >= (base.buildings.length === 1 ? 1 : 3), `${where}: only ${tiles.length} tiles for the crew`);
        assert.equal(new Set(tiles.map(key)).size, tiles.length, `${where}: a tile twice`);
        const buildable = new Set(base.island.cells.filter((c) => c.buildable).map((c) => key([c.x, c.z])));
        const taken = new Set([...base.plan.slots.flatMap((sl) => sl.tiles), ...base.plan.tunnels.flatMap((t) => t.tiles)].map(key));
        const standing = base.buildings.map((b) => b.slot);
        const near = base.plan.slots.filter((sl) => standing.includes(sl.id)).flatMap((sl) => sl.tiles);
        for (const t of tiles) {
          assert.ok(buildable.has(key(t)) && !taken.has(key(t)), `${where}: crew on ${key(t)}`);
          assert.ok(crewCanStand(base, t));
          assert.ok(near.some(([x, z]) => Math.max(Math.abs(x - t[0]), Math.abs(z - t[1])) === 1), `${where}: ${key(t)} next to no building`);
        }
      }
    }
  }
});

test('[crew] a building put down where crew members stand (or walling them in) sends them to the nearest free tile reached on foot from home; the others do not move', () => {
  let sent = 0;
  for (const planet of ROUTE) {
    for (const seed of [1, 2, 3]) {
      const where = `${planet} seed ${seed}`;
      const base = grown(planet, seed, 4);
      const rng = createRng(seed * 17);
      // Four crew members, two of them on the same tile.
      const tiles = crewTiles(base);
      let crew = [tiles[0], tiles[0], tiles[1], tiles[2]].map((tile, i) => ({ id: i + 1, tile, off: [0.1 * i, 0], turn: i }));
      for (let round = 0; round < 6; round++) {
        const standing = base.buildings.filter((b) => !b.stored && !['roof', 'vehicle'].includes(kindOf(b.type)));
        const b = standing[Math.floor(rng.next() * standing.length)];
        storeBuilding(base, b.id);
        const turn = placeTurns(base, b.id)[0];
        // Down on a crew member's tile when it can go there, else anywhere.
        const spots = placeSpots(base, b.id, turn);
        const onCrew = spots.filter((sp) => crew.some((m) => footprintOf(b.type, turn)[0] === 1 && footprintOf(b.type, turn)[1] === 1 && key(sp) === key(m.tile)));
        const spot = (onCrew.length ? onCrew : spots)[Math.floor(rng.next() * (onCrew.length || spots.length))];
        assert.ok(placeStored(base, b.id, spot, turn).ok, where);
        const before = structuredClone(crew);
        const after = settleCrew(base, crew);
        assert.deepEqual(crew, before, `${where}: the crew given was changed`);
        assert.deepEqual(after, settleCrew(base, crew), `${where}: not the same every time`);
        assert.deepEqual(JSON.parse(JSON.stringify(after)), after);
        const reached = reachableTiles(base);
        const walks = (t) => !reached?.size || reached.has(key(t));
        after.forEach((m, i) => {
          assert.ok(crewCanStand(base, m.tile), `${where}: crew member ${m.id} on ${key(m.tile)}`);
          assert.ok(walks(m.tile), `${where}: crew member ${m.id} walled in`);
          const old = before[i];
          if (crewCanStand(base, old.tile) && walks(old.tile)) assert.deepEqual(m, old, `${where}: crew member ${m.id} moved for nothing`);
          else {
            sent++;
            assert.deepEqual({ ...m, tile: old.tile }, old, `${where}: more than the tile changed`);
            // The nearest free tile reached on foot from home (any free tile if none is).
            const reach = reachableTiles(base);
            const pool = [...walkable(base)].filter((k) => !reach || !reach.size || reach.has(k)).map((k) => k.split(',').map(Number));
            if (reach?.size) assert.ok(reach.has(key(m.tile)), `${where}: crew member ${m.id} sent where nobody walks`);
            const nearest = Math.min(...pool.map(([x, z]) => Math.hypot(x - old.tile[0], z - old.tile[1])));
            assert.ok(Math.hypot(m.tile[0] - old.tile[0], m.tile[1] - old.tile[1]) <= nearest + 2.5, `${where}: crew member ${m.id} sent far away`);
          }
        });
        crew = after;
      }
    }
  }
  assert.ok(sent >= 10, `only ${sent} crew members had to move: the test puts buildings down where they stand`);
});

test('[crew] the crew grows with the base: two land, a role comes with its first station, a free crew member with each module while a seat is left; never more than the planet allows, nobody ever leaves', () => {
  assert.deepEqual(CREW_GROWTH.max, { terra: 5, luna: 7, ares: 8, thalassa: 9, nyxara: 9, glacius: 8, quartzia: 9, pyros: 9, aurora: 10 });
  for (const planet of ROUTE) {
    const max = CREW_GROWTH.max[planet];
    for (const seed of [1, 2, 3, 4]) {
      const where = `${planet} seed ${seed}`;
      const base = start(planet, seed);
      assert.deepEqual(base.crew.map((m) => m.id), ['commander-1', 'engineer-1'], `${where}: who lands`);
      const rng = createRng(seed * 13);
      let before = base.crew.map((m) => m.id);
      for (let guard = 0; guard < 80; guard++) {
        const keys = keysOf(planet).filter((k) => canBuild(base, k).ok);
        if (!keys.length) break;
        const key = keys[Math.floor(rng.next() * keys.length)];
        const { building } = play(base, key);
        const joined = syncCrew(base);
        const ids = base.crew.map((m) => m.id);
        assert.deepEqual(ids.slice(0, before.length), before, `${where}: someone left after ${key}`);
        assert.ok(ids.length <= Math.max(max, ids.filter((id) => !id.startsWith('free')).length), `${where}: ${ids.length} crew`);
        assert.ok(ids.length <= max, `${where}: ${ids.length} crew, at most ${max}`);
        // A new station brings its role (if nobody of that role is there yet).
        const role = roleOf(building.type);
        if (!parseKey(key).tier && role && !before.some((id) => id.startsWith(`${role}-`))) assert.ok(joined.includes(`${role}-1`), `${where}: no ${role} with ${key}`);
        for (const id of joined) assert.ok(['free', ...Object.keys(CREW_ROLES)].includes(id.split('-')[0]), id);
        before = ids;
      }
      // Every role with a station on the base is there.
      for (const b of base.buildings) if (roleOf(b.type)) assert.ok(base.crew.some((m) => m.role === roleOf(b.type)), `${where}: nobody at ${b.type}`);
      assert.deepEqual(crewRoster(base).map((r) => r.id), base.crew.map((m) => m.id));
    }
  }
});

test('[crew] newcomers: next to the building that brought them, on free tiles, at most two on a tile, the four faces mixed; same seed and same actions, same crew', () => {
  for (const planet of ROUTE) {
    for (const seed of [1, 2, 3]) {
      const where = `${planet} seed ${seed}`;
      const base = grown(planet, seed);
      syncCrew(base);
      const again = grown(planet, seed);
      syncCrew(again);
      assert.deepEqual(again.crew, base.crew, `${where}: not the same crew`);
      assert.deepEqual(JSON.parse(JSON.stringify(base.crew)), base.crew);
      const on = new Map();
      for (const m of base.crew) {
        assert.ok(crewCanStand(base, m.tile), `${where}: ${m.id} on ${key(m.tile)}`);
        on.set(key(m.tile), (on.get(key(m.tile)) ?? 0) + 1);
        const station = base.plan.slots.find((sl) => sl.id === m.station);
        const d = Math.min(...station.tiles.map(([x, z]) => Math.max(Math.abs(x - m.tile[0]), Math.abs(z - m.tile[1]))));
        assert.ok(d <= 3, `${where}: ${m.id} ${d} tiles from ${m.station}`);
        assert.ok(m.look >= 0 && m.look < 4 && m.stripe >= 0 && m.stripe < 4, `${where}: ${m.id}`);
        assert.ok(Math.abs(m.off[0]) < 0.25 && Math.abs(m.off[1]) < 0.25, `${where}: ${m.id} off its tile's middle`);
      }
      for (const [t, n] of on) assert.ok(n <= 2, `${where}: ${n} crew on ${t}`);
      const looks = new Set(base.crew.map((m) => m.look));
      assert.ok(looks.size >= Math.min(4, base.crew.length), `${where}: only ${looks.size} faces for ${base.crew.length}`);
    }
  }
});

// =================================================================================
// TIME OF DAY (engine/clock.js)
// =================================================================================

test('[time] a day lasts 3 minutes; day and night on Terra, Ares, Nyxara, Glacius and Quartzia; always day on Luna, Thalassa and Pyros, always night on Aurora, their hours still counting', () => {
  assert.equal(DAY_SECONDS, 180);
  const cycle = ROUTE.filter((p) => getPlanet(p).day.cycle);
  assert.deepEqual(cycle, ['terra', 'ares', 'nyxara', 'glacius', 'quartzia']);
  for (const planet of ROUTE) {
    const { start } = getPlanet(planet).day;
    assert.equal(hourAt(planet, 0), start);
    assert.equal(hourAt(planet, DAY_SECONDS), start, `${planet}: a day is not ${DAY_SECONDS} s`);
    assert.ok(Math.abs(hourAt(planet, DAY_SECONDS / 24) - ((start + 1) % 24)) < 1e-9, `${planet}: an hour is not 7.5 s`);
  }
  for (const planet of ['luna', 'thalassa', 'pyros']) for (let h = 0; h < 24; h += 0.5) assert.equal(lightAt(planet, h).daylight, 1, planet);
  for (let h = 0; h < 24; h += 0.5) assert.equal(lightAt('aurora', h).daylight, 0);
  // Every base starts by day, except on Aurora (the polar night).
  for (const planet of ROUTE) assert.equal(lightAt(planet, hourAt(planet, 0)).daylight, planet === 'aurora' ? 0 : 1, planet);
  assert.equal(clockText(9), '09:00');
  assert.equal(clockText(23.99), '23:59');
});

test('[time] the light follows the hours: night, dawn, day, dusk, smoothly (no jump from one second to the next)', () => {
  assert.equal(daylight(0), 0);
  assert.equal(daylight(3), 0);
  assert.equal(daylight(12), 1);
  assert.equal(daylight(6), 0.5);
  assert.equal(daylight(19), 0.5);
  let night = 0;
  let previous = lightAt('terra', hourAt('terra', 0)).daylight;
  for (let t = 0.5; t <= DAY_SECONDS; t += 0.5) {
    const { daylight: d, golden } = lightAt('terra', hourAt('terra', t));
    assert.ok(d >= 0 && d <= 1 && golden >= 0 && golden <= 1);
    assert.ok(Math.abs(d - previous) < 0.08, `a jump of light at ${t} s`);
    if (d === 0) night += 0.5;
    previous = d;
  }
  // Nights long enough to be seen, days longer.
  assert.ok(night >= 50 && night <= 85, `${night} s of full night in a day`);
});

test('[crew] the crew breathes without a helmet on Terra, Thalassa and Aurora only', () => {
  assert.deepEqual(ROUTE.filter((p) => getPlanet(p).air), ['terra', 'thalassa', 'aurora']);
});

// =================================================================================
// WALKING (engine/walk.js: ways, trails, the crew's day)
// =================================================================================

// Every point of a list of points (tiles), every 0.05 tile, past the first
// `skip` tiles (a way starts at a door, on the edge of home).
function sampled(points, skip = 0) {
  const out = [];
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1];
    const [bx, bz] = points[i];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len / 0.05));
    for (let k = 0; k <= n; k++) if (walked + (k / n) * len >= skip) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    walked += len;
  }
  return out;
}

// Fully built bases (crew in step), and the same after random moves of the player.
function walkBases(planet, seed, moves = 0) {
  const base = grown(planet, seed);
  syncCrew(base);
  const rng = createRng(seed * 91);
  for (let i = 0; i < moves; i++) {
    const standing = base.buildings.filter((b) => !b.stored && !['roof', 'vehicle'].includes(kindOf(b.type)));
    const b = standing[Math.floor(rng.next() * standing.length)];
    storeBuilding(base, b.id);
    const turn = placeTurns(base, b.id)[0];
    const spots = placeSpots(base, b.id, turn);
    placeStored(base, b.id, spots[Math.floor(rng.next() * spots.length)], turn);
    syncCrew(base);
  }
  return base;
}

test('[walk] generation: every building can be reached on foot from the modules (on nearly every island: the walking rule)', () => {
  let kept = 0;
  for (const base of bases) {
    const where = `seed ${base.seed} (${base.island.planet})`;
    if (!base.plan.walk) continue;
    kept++;
    // The free ground reached from the network's modules touches every building.
    const { network } = getTree(base.island.planet);
    const home = base.plan.slots.filter((sl) => [network.hub, ...network.links].includes(sl.type));
    const open = walkable(base);
    const side = (list) => list.flatMap(([x, z]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => key([x + dx, z + dz])));
    const reach = new Set(home.flatMap((sl) => side(sl.tiles)).filter((k) => open.has(k)));
    for (const q = [...reach]; q.length;) for (const k of side([q.pop().split(',').map(Number)])) if (open.has(k) && !reach.has(k)) { reach.add(k); q.push(k); }
    for (const sl of base.plan.slots) if (!home.includes(sl)) assert.ok(side(sl.tiles).some((k) => reach.has(k)), `${where}: ${sl.id} walled in`);
  }
  assert.ok(kept >= bases.length * 0.98, `the walking rule kept on ${kept} of ${bases.length} islands`);
});

test('[walk] ways: from a door of home to the post, only over free ground, clear of every building and lamp post; the same every time; after the player moves buildings too', () => {
  let ways = 0;
  let unstuck = 0;
  for (const planet of ROUTE) {
    for (const [seed, moves] of [[1, 0], [2, 0], [3, 5], [4, 5]]) {
      const where = `${planet} seed ${seed}${moves ? ', after moves' : ''}`;
      const base = walkBases(planet, seed, moves);
      const all = crewWays(base);
      assert.deepEqual([...all], [...crewWays(base)], `${where}: not the same ways`);
      const open = walkable(base);
      const lamps = base.plan.lamps;
      const doors = homeDoors(base);
      const reach = reachableTiles(base);
      for (const m of base.crew) {
        const way = all.get(m.id);
        if (!way) {
          // Unstuck only when no door reaches its post.
          unstuck++;
          assert.ok(!reach?.has(key(m.tile)), `${where}: ${m.id} has no way but can be reached`);
          continue;
        }
        ways++;
        assert.ok(doors.some((d) => key(d.tile) === key(way.door.tile)), `${where}: ${m.id} does not start at a door`);
        assert.deepEqual(way.tiles.at(-1), m.tile, `${where}: ${m.id} does not end at its post`);
        assert.deepEqual(way.points.at(-1), [m.tile[0] + 0.5 + m.off[0], m.tile[1] + 0.5 + m.off[1]].map((v) => Math.round(v * 1000) / 1000));
        // Tile by tile: side by side, or diagonal with both tiles beside the step free.
        way.tiles.forEach(([x, z], i) => {
          assert.ok(open.has(key([x, z])), `${where}: ${m.id} walks on ${key([x, z])}`);
          if (!i) return;
          const [px, pz] = way.tiles[i - 1];
          assert.ok(Math.max(Math.abs(x - px), Math.abs(z - pz)) === 1, `${where}: ${m.id} jumps`);
          if (x !== px && z !== pz) assert.ok(open.has(key([x, pz])) && open.has(key([px, z])), `${where}: ${m.id} cuts a corner`);
        });
        // Drawn way: clear all along (past the door's edge).
        for (const [x, z] of sampled(way.points, 0.3)) assert.ok(clearAt(open, lamps, x, z, WALK.margin - 1e-6), `${where}: ${m.id} too close to something at ${x.toFixed(2)},${z.toFixed(2)}`);
      }
    }
  }
  assert.ok(ways > 250 && unstuck <= ways * 0.03, `${ways} ways, ${unstuck} crew members with none`);
});

test('[walk] trails: drawn over free ground only, clear of buildings and lamp posts, along every way, each stretch once; they follow the buildings moved', () => {
  for (const planet of ROUTE) {
    for (const [seed, moves] of [[1, 0], [3, 5]]) {
      const where = `${planet} seed ${seed}${moves ? ', after moves' : ''}`;
      const base = walkBases(planet, seed, moves);
      const ways = crewWays(base);
      const trails = trailsOf(base, ways);
      const open = walkable(base);
      assert.ok(trails.length > 0, `${where}: no trail`);
      const covered = new Set();
      for (const trail of trails) {
        assert.ok(trail.points.length >= 2);
        for (const [x, z] of sampled(trail.points, 0.3)) {
          assert.ok(clearAt(open, base.plan.lamps, x, z, WALK.margin - 1e-6), `${where}: a trail too close to something at ${x.toFixed(2)},${z.toFixed(2)}`);
          covered.add(key([Math.floor(x), Math.floor(z)]));
        }
      }
      // Every tile a way walks on (past its door) has a trail.
      for (const way of ways.values()) if (way) for (const t of way.tiles.slice(1)) assert.ok(covered.has(key(t)), `${where}: no trail on ${key(t)}`);
      const stretches = trails.map((t) => JSON.stringify(t.points));
      assert.equal(new Set(stretches).size, stretches.length, `${where}: a stretch twice`);
    }
  }
});

// =================================================================================
// LIFE (engine/life.js: work spots, the day, the night watch, gravity)
// =================================================================================

test('[life] work spots: close to the building, facing it; on top of the water tank and the cargo stack, on the small pad, inside the farm (through its tunnel); never on another building nor by a lamp post', () => {
  const special = { top: ['water-tank', 'containers'], pad: ['landing-pad'], inside: ['farm'] };
  let kinds = new Set();
  for (const planet of ROUTE) {
    for (const seed of [1, 2, 3]) {
      const base = walkBases(planet, seed);
      const open = walkable(base);
      for (const m of base.crew) {
        const where = `${planet} seed ${seed}: ${m.id}`;
        const slot = base.plan.slots.find((sl) => sl.id === m.station);
        const own = new Set(slot.tiles.map(key));
        const c = slot.tiles.reduce((a, [x, z]) => [a[0] + (x + 0.5) / slot.tiles.length, a[1] + (z + 0.5) / slot.tiles.length], [0, 0]);
        const spots = spotsOf(base, m, open);
        assert.ok(spots.length >= 1, where);
        for (const spot of spots) {
          kinds.add(spot.kind);
          const tile = key([Math.floor(spot.at[0]), Math.floor(spot.at[1])]);
          if (spot.kind !== 'ground') {
            assert.ok(special[spot.kind].includes(slot.type), `${where}: ${spot.kind} spot on ${slot.type}`);
            assert.ok(own.has(tile), `${where}: ${spot.kind} spot off its building`);
            continue;
          }
          // On its own tile or its building's: never on another building, a tunnel, a lake...
          assert.ok(open.has(tile) || own.has(tile), `${where}: a spot on ${tile}`);
          for (const l of base.plan.lamps) assert.ok(Math.hypot(spot.at[0] - l[0], spot.at[1] - l[1]) >= WALK.lamp - 1e-9, `${where}: by a lamp post`);
          // Close: within a tile of the middle of its building (a 2 x 2 one: its half and a bit).
          const reach = Math.hypot(...footprintOf(slot.type, slot.rotation)) / 2 + 0.2;
          assert.ok(Math.hypot(spot.at[0] - c[0], spot.at[1] - c[1]) <= reach, `${where}: ${Math.hypot(spot.at[0] - c[0], spot.at[1] - c[1]).toFixed(2)} tiles from ${slot.type}`);
          // Facing it (to within a few degrees: towards its middle).
          const want = Math.atan2(c[0] - spot.at[0], c[1] - spot.at[1]);
          const diff = Math.abs(((spot.face - want + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
          assert.ok(diff < 0.05, `${where}: turned ${diff.toFixed(2)} away from ${slot.type}`);
        }
      }
    }
  }
  for (const k of ['ground', 'top', 'inside']) assert.ok(kinds.has(k), `no ${k} spot on any base`);
});

// Every crew member's day, sampled second by second: where it is visible.
function sampleDay(day, step = 0.25) {
  const out = [];
  for (let s = 0; s <= DAY_SECONDS + 1e-9; s += step) out.push({ s, ...crewAt(day, (s * 24) / DAY_SECONDS) });
  return out;
}

test('[life] the day: out between 6:00 and 8:00, back between 17:30 and 19:30, working at its spots in between (moving from one to another), home at night; calm walks never faster than its pace; no jump from place to place; clear of the buildings on its way', () => {
  for (const planet of ROUTE) {
    for (const [seed, moves] of [[1, 0], [2, 0], [3, 5]]) {
      const base = walkBases(planet, seed, moves);
      const ways = crewWays(base);
      const { days, watch } = crewDays(base, ways);
      const open = walkable(base);
      const doors = homeDoors(base);
      for (const m of base.crew) {
        const where = `${planet} seed ${seed}${moves ? ' (moved)' : ''}: ${m.id}`;
        const day = days.get(m.id);
        assert.deepEqual(day, dayOf(base, m, { ways, patrol: patrolOf(base), watch }), `${where}: not the same day`);
        const sleeps = watch.includes(m.id) && m.role === 'free';
        const work = day.segments.filter((sg) => sg.kind === 'stay' && sg.what === 'work');
        if (sleeps) assert.equal(work.length, 0, `${where}: on the watch, yet working by day`);
        else {
          assert.ok(work[0].from >= SHIFT.out && work[0].from <= SHIFT.out + SHIFT.spread + 3, `${where}: at work at ${work[0].from.toFixed(2)}`);
          // (Leaving: the walk home starts; the last steps round its building may run a little over.)
          const home = day.segments.find((sg) => !sg.watch && ['end', 'both'].includes(sg.door));
          if (home) assert.ok(home.from >= SHIFT.back - 1e-9 && home.from <= SHIFT.back + SHIFT.spread + 0.6, `${where}: leaves at ${home.from.toFixed(2)}`);
          assert.ok(['stay', 'walk', 'climb'].includes(crewAt(day, 12).mode), `${where}: not at work at noon`);
          if (day.spots.length > 1) assert.ok(work.length > 1 && new Set(work.map((sg) => sg.spot.at.join())).size > 1, `${where}: never moves`);
        }
        if (!watch.includes(m.id)) assert.equal(crewAt(day, 3).mode, 'home', `${where}: out at 3:00`);
        // Segments end to end.
        for (let i = 1; i < day.segments.length; i++) assert.ok(day.segments[i].from >= day.segments[i - 1].to - 1e-9, `${where}: two things at once`);
        // Second by second: never faster than its pace (climbs a little faster), no jump from place to place.
        const samples = sampleDay(day);
        for (let i = 1; i < samples.length; i++) {
          const [a, b] = [samples[i - 1], samples[i]];
          if (a.mode === 'home' || b.mode === 'home') continue;
          const d = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]);
          // (The lane to the side eases in and out at the ends of a walk: a little more.)
          const most = (b.mode === 'climb' || a.mode === 'climb' ? 0.8 : day.speed) * 0.25 * 1.05 + PACE.lane * 0.5;
          assert.ok(d <= most + 1e-6, `${where}: ${d.toFixed(3)} tiles in a quarter second at ${b.s} s (${a.mode} -> ${b.mode})`);
        }
        // Walking: clear of the buildings (the lane keeps it a little to the
        // side), except at the door and in its last steps to a spot.
        // (Steps round its building: on its own tile or the building's, never through the building's body.)
        const slot = base.plan.slots.find((sl) => sl.id === m.station);
        const c = slot.tiles.reduce((a, [x, z]) => [a[0] + (x + 0.5) / slot.tiles.length, a[1] + (z + 0.5) / slot.tiles.length], [0, 0]);
        const [fw, fd] = footprintOf(slot.type, slot.rotation);
        const body = [BODY[slot.type] ?? fw / 2, BODY[slot.type] ?? fd / 2];
        const own = new Set(slot.tiles.map(key));
        for (const sg of day.segments.filter((x) => x.move)) {
          if (sg.points.some((p) => day.spots.some((sp) => sp.kind !== 'ground' && sp.at.join() === p.join()))) continue;
          for (const [x, z] of sampled(sg.points)) {
            assert.ok(open.has(key([Math.floor(x), Math.floor(z)])) || own.has(key([Math.floor(x), Math.floor(z)])), `${where}: steps onto ${Math.floor(x)},${Math.floor(z)}`);
            assert.ok(Math.abs(x - c[0]) >= body[0] - 0.02 || Math.abs(z - c[1]) >= body[1] - 0.02, `${where}: walks through its ${slot.type}`);
          }
        }
        for (const sg of day.segments.filter((x) => x.kind === 'walk' && !x.move)) {
          for (let k = 0; k <= 20; k++) {
            const st = crewAt(day, sg.from + ((sg.to - sg.from) * k) / 20.0001);
            // (Not at the door, nor in its last steps to one of its spots.)
            const atDoor = (['start', 'both'].includes(sg.door) && st.walked < 0.35) || (['end', 'both'].includes(sg.door) && sg.length - st.walked < 0.35)
              || doors.some((dr) => Math.hypot(dr.at[0] - st.at[0], dr.at[1] - st.at[1]) < 0.35); // (the watch passes by the door between laps)
            if (st.mode !== 'walk' || atDoor || day.spots.some((sp) => Math.hypot(sp.at[0] - st.at[0], sp.at[1] - st.at[1]) < 0.8)) continue;
            assert.ok(clearAt(open, base.plan.lamps, st.at[0], st.at[1], WALK.margin - PACE.lane - 1e-6), `${where}: walks too close to something at ${st.at.map((v) => v.toFixed(2))}`);
          }
        }
      }
    }
  }
});

test('[life] the night watch: two or three crew members (free crew first) walk round the base at night, a lamp in hand, on a loop clear of the buildings; home before dawn (and before work); free crew on the watch sleep by day', () => {
  for (const planet of ROUTE) {
    for (const seed of [1, 2]) {
      const base = walkBases(planet, seed);
      const where = `${planet} seed ${seed}`;
      const { days, patrol, watch } = crewDays(base, crewWays(base));
      assert.ok(patrol, `${where}: no loop`);
      assert.equal(watch.length, base.crew.length >= 6 ? 3 : 2, `${where}: ${watch.length} on the watch`);
      const free = base.crew.filter((m) => m.role === 'free').map((m) => m.id);
      assert.deepEqual(watch.slice(0, Math.min(free.length, watch.length)), free.slice(0, watch.length), `${where}: free crew first`);
      // The loop: from a door of home, back to it, clear of everything between.
      assert.deepEqual(patrol.points[0], patrol.points.at(-1));
      assert.ok(homeDoors(base).some((d) => d.at[0] === patrol.points[0][0] && d.at[1] === patrol.points[0][1]), `${where}: the loop does not start at a door`);
      for (const [x, z] of sampled(patrol.points, 0.3).filter((p, i, all) => Math.hypot(p[0] - all.at(-1)[0], p[1] - all.at(-1)[1]) > 0.3)) {
        assert.ok(clearAt(walkable(base), base.plan.lamps, x, z, WALK.margin - 1e-6), `${where}: the loop too close to something at ${x.toFixed(2)},${z.toFixed(2)}`);
      }
      for (const id of watch) {
        const day = days.get(id);
        const night = crewAt(day, 0);
        assert.ok(['walk', 'stay'].includes(night.mode) && night.watch, `${where}: ${id} not on the watch at midnight`);
        assert.equal(crewAt(day, 5.9).watch, false, `${where}: ${id} still on the watch at 5:54`);
        const watchSegs = day.segments.filter((sg) => sg.watch);
        const work = day.segments.find((sg) => !sg.watch);
        if (work) assert.ok(watchSegs.at(-1).to - 24 <= work.from + 1e-9, `${where}: ${id} on the watch after its work starts`);
        if (free.includes(id)) assert.equal(crewAt(day, 12).mode, 'home', `${where}: ${id} on the watch yet up at noon`);
      }
      for (const m of base.crew) if (!watch.includes(m.id)) assert.equal(crewAt(days.get(m.id), 0).mode, 'home', `${where}: ${m.id} out at night`);
    }
  }
});

test('[life] gravity: Terra 1, the Moon the lowest (0.17), every planet between the Moon and the Earth; the lower the gravity, the higher and slower a jump; hops instead of steps under 0.45 g', () => {
  const g = Object.fromEntries(ROUTE.map((p) => [p, gravityOf(p)]));
  assert.equal(g.terra, 1);
  assert.equal(g.luna, 0.17);
  for (const p of ROUTE) assert.ok(g[p] >= g.luna && g[p] <= 1, `${p}: ${g[p]} g`);
  assert.ok(Object.values(g).filter((v) => v < 1 && v > 0.17).length >= 5, 'most planets between the Moon and the Earth');
  const order = [...ROUTE].sort((a, b) => g[a] - g[b]);
  for (let i = 1; i < order.length; i++) {
    const [a, b] = [hopOf(g[order[i - 1]]), hopOf(g[order[i]])];
    assert.ok(a.height >= b.height && a.time >= b.time, `${order[i - 1]} jumps less than ${order[i]}`);
  }
  // On Earth a hop of a few centimetres (world: 0.1, an astronaut is 0.92), six times higher on the Moon.
  assert.ok(hopOf(1).height > 0.05 && hopOf(1).height < 0.2);
  assert.ok(Math.abs(hopOf(0.17).height / hopOf(1).height - 1 / 0.17) < 1e-9);
  assert.deepEqual(ROUTE.filter((p) => g[p] < GAIT.hop), ['luna', 'ares']);
});

test('[life] the night watch lights its lamp only in the dark: never where it is always day (Luna, Thalassa, Pyros), always in the polar night (Aurora), and on the planets with a day and night only when less than half the daylight is left', () => {
  for (const planet of ROUTE) {
    const base = walkBases(planet, 1);
    const { days, watch } = crewDays(base, crewWays(base));
    const { cycle, light } = getPlanet(planet).day;
    let out = 0;
    for (const id of watch) {
      const day = days.get(id);
      for (let s = 0; s < DAY_SECONDS; s += 0.5) {
        const hour = (s * 24) / DAY_SECONDS;
        const now = crewAt(day, hour);
        if (!now.watch) { assert.equal(now.lamp, false, `${planet}: ${id} has a lamp off the watch`); continue; }
        out++;
        const dark = cycle ? lightAt(planet, hour).daylight < 0.5 : light < 0.5;
        assert.equal(now.lamp, dark, `${planet}: ${id} ${now.lamp ? 'with' : 'without'} a lamp at ${hour.toFixed(2)} (daylight ${lightAt(planet, hour).daylight.toFixed(2)})`);
      }
    }
    assert.ok(out > 0, `${planet}: nobody on the watch`);
    if (['luna', 'thalassa', 'pyros'].includes(planet)) assert.ok(!cycle && light === 1, planet);
  }
});

// =================================================================================
// NAMES (engine/crew.js: the player names the crew)
// =================================================================================

test('[names] a name: at most 15 characters, tidied (no control characters, single spaces), removed when empty or the default; a crew member with none is "Crew Member n"', () => {
  const base = start('terra', 1);
  const [first, second] = base.crew;
  assert.equal(NAME_MAX, 15);
  assert.equal(crewNumber(base, first), 1);
  assert.equal(crewNumber(base, second), 2);
  assert.equal(crewLabel(base, second), 'Crew Member 2');
  assert.equal(crewName(base, second), null);
  const named = setCrewName(base, first.id, '  Valentina  Tereshkova ');
  assert.ok(named.ok);
  assert.equal(named.name, 'Valentina Teres', `the name is not cut at 15 characters: "${named.name}"`);
  assert.equal(crewLabel(base, first), 'Valentina Teres');
  assert.equal(cleanName('Ana\u0000\u0007 Rios\n'), 'Ana Rios');
  assert.equal(Array.from(cleanName('\u00c9lodie \u00e9t\u00e9 \u{1F680}\u{1F680}\u{1F680}\u{1F680}\u{1F680}\u{1F680}')).length, 15, 'characters, not bytes');
  // The default name, or nothing: no name kept.
  assert.deepEqual(setCrewName(base, second.id, 'crew member 2'), { ok: true, name: null });
  assert.deepEqual(setCrewName(base, first.id, '   '), { ok: true, name: null });
  assert.deepEqual(base.names, {});
  assert.equal(setCrewName(base, 'nobody-1', 'X').ok, false);
  // Plain JSON.
  setCrewName(base, second.id, 'Neil');
  assert.deepEqual(JSON.parse(JSON.stringify(base)).names, { 2: 'Neil' });
});

test('[names] names are kept by crew number: newcomers do not take them, and they go to the next planet with the crew (whatever the role there)', () => {
  const base = start('terra', 1);
  setCrewName(base, base.crew[0].id, 'Sally');
  setCrewName(base, base.crew[1].id, 'Yuri');
  for (const key of bestPath(start('terra', 1))) { play(base, key); syncCrew(base); }
  assert.ok(base.crew.length > 2);
  assert.deepEqual(base.crew.map((m) => crewLabel(base, m)).slice(0, 3), ['Sally', 'Yuri', 'Crew Member 3']);
  setCrewName(base, base.crew[2].id, 'Mae');
  const trip = travel(base, { seed: 5, island: CONFIG.island });
  assert.ok(trip.ok);
  const next = trip.base;
  assert.deepEqual(next.names, { 1: 'Sally', 2: 'Yuri', 3: 'Mae' });
  // On Luna, the first two land: they keep their names; the third comes later, with its name.
  assert.deepEqual(next.crew.map((m) => crewLabel(next, m)), ['Sally', 'Yuri']);
  for (const key of bestPath(start('luna', 5))) { play(next, key); syncCrew(next); }
  assert.equal(crewLabel(next, next.crew[2]), 'Mae');
  assert.notEqual(next.crew[2].role, base.crew[2].role, 'the role may change, the name stays');
});

test('[names] on its way home (the walk ends at a door: from work, back from the night watch) a crew member is "homeward" (its name is hidden then); never on its way out, at work, or on the watch\'s rounds', () => {
  for (const planet of ['terra', 'luna']) {
    const base = walkBases(planet, 1);
    const { days, watch } = crewDays(base, crewWays(base));
    let homeward = 0;
    for (const m of base.crew) {
      const day = days.get(m.id);
      for (const sg of day.segments) {
        const state = crewAt(day, (sg.from + sg.to) / 2);
        const home = sg.kind === 'walk' && sg.door === 'end';
        assert.equal(state.homeward, home, `${planet}: ${m.id} at ${((sg.from + sg.to) / 2).toFixed(2)} h (${sg.kind}, door ${sg.door})`);
        if (home) homeward++;
      }
      // (At 3:00, only the night watch may be out: the others are home.)
      if (!watch.includes(m.id)) assert.equal(crewAt(day, 3).homeward, false, `${planet}: ${m.id} homeward at 3:00`);
    }
    // Everyone walks home once a day; the watch, from its rounds too.
    assert.ok(homeward >= base.crew.length, `${planet}: ${homeward} walks home for ${base.crew.length} crew members`);
    assert.ok(watch.length > 0);
  }
});

test('[wake] two land awake; the buildings bring room for more, who sleep until woken one at a time (in the order they came); only the awake are out; a new planet starts with two again, names kept', () => {
  const base = start('terra', 1);
  assert.deepEqual([awakeCount(base), crewCapacity(base), base.crew.length], [2, 2, 2]);
  assert.deepEqual(wakeUp(base), { ok: false, reason: 'nobody-asleep' });
  // Containers bring room for a cargo handler: it sleeps.
  build(base, 'containers');
  const joined = syncCrew(base);
  assert.deepEqual(joined, [], `${joined.join(', ')} came out without being woken`);
  assert.deepEqual([awakeCount(base), crewCapacity(base), base.crew.length], [2, 3, 2]);
  assert.deepEqual(sleepers(base).map((r) => r.id), ['cargo-1']);
  assert.equal(baseStatus(base).crew.asleep[0].role, 'cargo');
  // Woken: it comes out (syncCrew), next to its station.
  assert.deepEqual(wakeUp(base), { ok: true, id: 'cargo-1', role: 'cargo' });
  assert.deepEqual(syncCrew(base), ['cargo-1']);
  assert.deepEqual(base.crew.map((m) => m.id), ['commander-1', 'engineer-1', 'cargo-1']);
  assert.deepEqual(baseStatus(base).crew, { awake: 3, capacity: 3, asleep: [] });
  // Everyone at once (wakeAll), in the roster's order.
  for (const key of bestPath(start('terra', 1))) build(base, key) ; // (as far as the crew awake allows)
  setCrewName(base, 'cargo-1', 'Mae');
  assert.ok(wakeAll(base) >= 0);
  syncCrew(base);
  assert.deepEqual(base.crew.map((m) => m.id), crewRoster(base).map((r) => r.id));
  // The next planet: the two who land, awake; the names go by crew number.
  for (const key of bestPath(base)) play(base, key);
  syncCrew(base);
  const trip = travel(base, { seed: 3, island: CONFIG.island });
  assert.ok(trip.ok);
  assert.deepEqual([awakeCount(trip.base), trip.base.crew.length], [2, 2]);
  assert.equal(trip.base.names[3], 'Mae');
  // JSON (saved, sent): the same.
  assert.deepEqual(JSON.parse(JSON.stringify(trip.base)).awake, 2);
});

test('[wake] buildings ask for crew awake: locked until enough are woken (the card says so), open once they are; the launch needs the whole crew on Terra', () => {
  const base = start('terra', 1);
  for (const key of ['solar-array', 'containers', 'dish']) assert.ok(build(base, key).ok, key);
  build(base, 'roof-solar');
  // The landing pad needs 4 awake: the cargo handler and the scientist sleep.
  assert.equal(getTree('terra').levels[2].offers[0].requires.crew, 4);
  let check = canBuild(base, 'landing-pad');
  assert.equal(check.ok, false, `the landing pad can be built with ${awakeCount(base)} awake`);
  assert.deepEqual(check.missing, [{ kind: 'crew', need: 4, have: 2 }]);
  assert.deepEqual(baseStatus(base).offers.find((o) => o.key === 'landing-pad').missing, [{ kind: 'crew', need: 4, have: 2 }]);
  wakeUp(base);
  assert.deepEqual(canBuild(base, 'landing-pad').missing, [{ kind: 'crew', need: 4, have: 3 }]);
  wakeUp(base);
  check = canBuild(base, 'landing-pad');
  assert.ok(check.ok, JSON.stringify(check));
  build(base, 'landing-pad');
  // The rocket: the pilot the pad brought, too.
  assert.deepEqual(canBuild(base, 'rocket').missing, [{ kind: 'crew', need: 5, have: 4 }]);
  assert.deepEqual(launchChecklist(base).find((c) => c.kind === 'crew'), { kind: 'crew', need: 5, have: 4, done: false });
  wakeUp(base);
  assert.ok(build(base, 'rocket').ok);
  assert.equal(isReadyForTravel(base), true);
});

test('[wake] the crew each building asks for never blocks the player (at most the least room a base can have when it could be built otherwise) and makes waking part of the game (each planet\'s vehicle needs more than the two who land)', () => {
  for (const planet of ROUTE) {
    const needs = crewNeeds(start(planet, 1));
    const tree = getTree(planet);
    for (const offer of offersOf(tree)) {
      const key = offerKey(offer);
      const asked = offer.requires?.crew ?? 0;
      assert.ok(asked <= needs[key], `${planet}: ${key} asks for ${asked} crew, a base may only have room for ${needs[key]}`);
    }
    const vehicle = offersOf(tree).find((o) => offerKey(o) === vehicleKey(tree));
    assert.ok(vehicle.requires.crew > 2, `${planet}: the vehicle needs no crew woken`);
    // The fewest builds to launch, waking everyone up after each build: there is a way.
    assert.ok(bestPath(start(planet, 2)), `${planet}: no way to launch`);
  }
});

test('[flight] rockets go up, dropships fly away; every planet but the last has a vehicle to leave with', () => {
  for (const planet of ROUTE) {
    const tree = getTree(planet);
    const style = launchStyle(tree.vehicle);
    assert.equal(style, ['dropship', 'night-dropship'].includes(tree.vehicle) ? 'away' : 'up', `${planet}: ${tree.vehicle} ${style}`);
  }
});

test('[flight] boarding: every crew member walks to the pad (from its post, or out of a door when home), over free ground, and goes in at the pad\'s edge; all in within a few seconds', () => {
  for (const planet of ROUTE.slice(0, -1)) {
    const base = start(planet, 1);
    for (const key of bestPath(base)) play(base, key);
    syncCrew(base);
    const ship = vehicleOf(base);
    assert.ok(ship, `${planet}: no vehicle`);
    const open = walkable(base);
    const pad = new Set(ship.slot.tiles.map(key));
    const doors = homeDoors(base, open);
    const { days } = crewDays(base, crewWays(base));
    for (const hour of [12, 2]) {
      const where = new Map(base.crew.map((m) => [m.id, crewAt(days.get(m.id), hour).at]));
      const plans = boardingOf(base, where);
      const at = `${planet} at ${hour}:00`;
      assert.deepEqual(plans.map((p) => p.id), base.crew.map((m) => m.id), `${at}: not everyone boards`);
      for (const p of plans) {
        const now = where.get(p.id);
        const [first, last] = [p.legs[0], p.legs.at(-1)];
        if (now) assert.deepEqual(first[0], now.map((v) => Math.round(v * 1000) / 1000), `${at}: ${p.id} does not start where it is`);
        else assert.ok(doors.some((d) => d.at[0] === first[0][0] && d.at[1] === first[0][1]), `${at}: ${p.id} does not come out of a door`);
        // Through home (cut off from the pad): in at a door, out at a door.
        if (p.legs.length > 1) {
          assert.ok(doors.some((d) => d.at[0] === first.at(-1)[0] && d.at[1] === first.at(-1)[1]), `${at}: ${p.id} goes in elsewhere than a door`);
          assert.ok(doors.some((d) => d.at[0] === last[0][0] && d.at[1] === last[0][1]), `${at}: ${p.id} comes out elsewhere than a door`);
        }
        // Over free ground (or the pad, at the end; or the tile it starts
        // on: a work spot may be on its building's edge; home's doors).
        const firstTile = key([Math.floor(first[0][0]), Math.floor(first[0][1])]);
        for (const leg of p.legs) {
          for (const [x, z] of sampled(leg).slice(1, -1)) {
            const k = key([Math.floor(x), Math.floor(z)]);
            assert.ok(open.has(k) || pad.has(k) || k === firstTile, `${at}: ${p.id} walks over ${k}`);
          }
        }
        const end = last.at(-1);
        assert.ok(pad.has(key([Math.floor(end[0]), Math.floor(end[1])])), `${at}: ${p.id} does not end on the pad`);
        // Not off yet: at home or where it stands; in once there.
        assert.equal(boardingAt(p, 0).mode, p.fromHome ? 'home' : 'stay');
        const mid = boardingAt(p, p.delay + p.length / p.speed / 2);
        assert.equal(mid.mode, 'walk');
        assert.equal(boardingAt(p, p.delay + p.length / p.speed + 0.01).mode, 'home');
      }
      const total = boardingTime(plans);
      assert.ok(total <= FLIGHT.board.most + 0.01 && total >= FLIGHT.board.least, `${at}: boarding takes ${total.toFixed(1)} s`);
    }
  }
});
