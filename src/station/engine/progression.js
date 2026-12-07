// The journey from planet to planet.
// - The planets come in a fixed order (ROUTE), from Terra to Aurora, the end
//   of the journey.
// - A new base gets a site plan (engine/sitePlan.js): a spot for everything
//   its planet's tree allows (engine/planetTrees.js), and its start building.
// - The tree comes in levels: level 1 is open, each next level opens when
//   its unlock is met (builds in the level before, buildings, resources).
// - The player chooses what to build; a building can be built when its level
//   is open, its requirements stand on the base and one of its spots is free.
//   It always goes on its planned spot (roofs: on a built module, vehicles: on
//   their pad). An upgrade turns a building into its next tier, in place.
// - The base is ready for travel when the planet's vehicle stands on it (at
//   its last stage for the starship). Travelling starts a new base (new
//   island) on the next planet.
//
// Plain JSON state, no rendering: runs in Node and the browser.
// A building: { id, type, slot, variant?, tier? }; slot: id of its plan slot,
// or "<module slot>/roof" for roofs (vehicles use their pad's slot); tier: 1
// unless upgraded.
// What can be built is named by a key: a building type ("drill"), or an
// upgrade: "type@tier" ("drill@2": upgrade a drill to its tier 2).

import { createBase, nextRandom } from './base.js';
import { getPlanet, PLANETS } from './planets.js';
import { getBuildingType, tierOf, RESOURCES } from './catalog.js';
import { getTree, offersOf, offerKey } from './planetTrees.js';
import { planSite } from './sitePlan.js';
import { storedBuildings } from './moving.js';
import { syncCrew, awakeCount, crewCapacity, sleepers, CREW_GROWTH } from './crew.js';

// The journey, in order. Planets of engine/planets.js that are not on it
// (none today) could only be opened from the "Planet (jump to)" list.
export const ROUTE = ['terra', 'luna', 'ares', 'thalassa', 'nyxara', 'glacius', 'quartzia', 'pyros', 'aurora'];

// Is `planetId` on the journey (or only opened from the list, for a look)?
export function isOnRoute(planetId) {
  return ROUTE.includes(planetId);
}

const kindOf = (type) => getBuildingType(type).kind ?? 'ground';

// "drill@2" -> { type: 'drill', tier: 2 }; "drill" -> { type: 'drill', tier: 1 }.
export function parseKey(key) {
  const [type, tier] = String(key).split('@');
  return { type, tier: tier ? Number(tier) : 1 };
}

// A new base on `planet`: island, site plan, start building on its spot.
// `island`: generation settings (CONFIG.island); `names`: the crew's names
// (engine/crew.js, by crew number: they come along). Same seed, same base.
export function startBase({ seed, planet, island = {}, names = {} }) {
  getPlanet(planet);
  const tree = getTree(planet);
  const base = createBase({ seed, island: { ...island, planet } });
  base.names = { ...names };
  base.plan = planSite(base.island, tree, seed);
  place(base, tree.start, base.plan.slots.find((s) => s.type === tree.start).id);
  // The crew landing with it, awake (engine/crew.js; kept in step by
  // syncCrew); the others sleep until woken.
  base.awake = CREW_GROWTH.start.length;
  syncCrew(base);
  return base;
}

function place(base, type, slot) {
  const building = { id: base.buildings.length + 1, type, slot };
  const { variants } = getBuildingType(type);
  if (variants) {
    const names = Object.keys(variants);
    building.variant = names[Math.floor(nextRandom(base) * names.length)];
  }
  base.buildings.push(building);
  return building;
}

// What one building gives on this base: its tier's gifts, with the planet's
// traits (tree.bonus), never below 0.
export function givesOf(tree, type, tier = 1) {
  const gives = { ...tierOf(type, tier).provides };
  for (const [k, v] of Object.entries(tree.bonus?.[type] ?? {})) gives[k] = Math.max(0, (gives[k] ?? 0) + v);
  return gives;
}

// Total resources of what stands on the base: { power, storage, water, food, materials, research }.
export function totals(base) {
  const tree = getTree(base.island.planet);
  const sum = Object.fromEntries(RESOURCES.map((k) => [k, 0]));
  for (const b of base.buildings) {
    const gives = givesOf(tree, b.type, b.tier ?? 1);
    for (const k of RESOURCES) sum[k] += gives[k] ?? 0;
  }
  return sum;
}

// How many buildings wait to be put down (engine/moving.js): while some do,
// nothing else happens (no building, upgrading, clearing or flying).
export const movingCount = (base) => storedBuildings(base).length;

// How many buildings of `type` stand at `tier` or higher.
const countOf = (base, type, tier = 1) => base.buildings.filter((b) => b.type === type && (b.tier ?? 1) >= tier).length;
// Does "type" or "type@tier" stand on the base?
const has = (base, key) => {
  const { type, tier } = parseKey(key);
  return countOf(base, type, tier) > 0;
};

// How many roofs the base can have: one per planned module with a roof.
function roofCount(base) {
  return base.plan.slots.filter((s) => kindOf(s.type) === 'module' && getBuildingType(s.type).roof !== false).length;
}

// How many of an offer can be done: roofs, one per module with a roof;
// vehicles, one; upgrades, one per building of the type; else its count.
function maxCount(base, tree, offer) {
  const kind = kindOf(offer.type);
  if (offer.tier) {
    if (kind === 'vehicle') return 1;
    return offersOf(tree).find((o) => o.type === offer.type && !o.tier)?.count ?? 1;
  }
  if (kind === 'roof') return roofCount(base);
  if (kind === 'vehicle') return 1;
  return offer.count ?? 1;
}

// How many of an offer are done (an upgrade: buildings at its tier or more).
const doneOf = (base, offer) => countOf(base, offer.type, offer.tier ?? 1);

// Builds (and upgrades) done in a level.
export function buildsIn(base, tree, level) {
  return tree.levels[level].offers.reduce((n, offer) => n + doneOf(base, offer), 0);
}

// What is missing for `needs` ({ buildings, crew, power, storage... }):
// [{ kind: 'building', type (a key) } | { kind: 'crew', need, have } (crew
// awake) | { kind: resource, need, have }].
function missingFor(base, needs = {}, have = totals(base)) {
  const missing = [];
  for (const key of needs.buildings ?? []) if (!has(base, key)) missing.push({ kind: 'building', type: key });
  if (needs.crew && awakeCount(base) < needs.crew) missing.push({ kind: 'crew', need: needs.crew, have: awakeCount(base) });
  for (const k of RESOURCES) {
    const need = needs[k] ?? 0;
    if (have[k] < need) missing.push({ kind: k, need, have: have[k] });
  }
  return missing;
}

// Is level `index` open? Level 1 always; the next ones when the one before is
// open and their unlock is met. Returns { open, missing } (missing: what the
// unlock still needs, with { kind: 'builds', need, have } for builds).
export function levelState(base, index, tree = getTree(base.island.planet)) {
  if (index === 0) return { open: true, missing: [] };
  const before = levelState(base, index - 1, tree);
  const unlock = tree.levels[index].unlock ?? {};
  const missing = missingFor(base, unlock);
  if (unlock.builds) {
    const have = buildsIn(base, tree, index - 1);
    if (have < unlock.builds) missing.unshift({ kind: 'builds', need: unlock.builds, have, level: index - 1 });
  }
  return { open: before.open && missing.length === 0, missing, before: before.open };
}

// The free spot for a new building of `type`, or null.
function freeSlot(base, type) {
  const used = new Set(base.buildings.map((b) => b.slot));
  const kind = kindOf(type);
  // (Roofs and vehicles go on what stands, not on what is put aside to be moved.)
  if (kind === 'roof') {
    const module = base.buildings.find((b) => !b.stored && kindOf(b.type) === 'module' && getBuildingType(b.type).roof !== false && !used.has(`${b.slot}/roof`));
    return module ? `${module.slot}/roof` : null;
  }
  if (kind === 'vehicle') {
    const pad = base.buildings.find((b) => !b.stored && b.type === getBuildingType(type).pad
      && !base.buildings.some((v) => v.slot === b.slot && kindOf(v.type) === 'vehicle'));
    return pad ? pad.slot : null;
  }
  return base.plan.slots.find((s) => s.type === type && !used.has(s.id))?.id ?? null;
}

// The building an upgrade to `tier` would turn (one at the tier below), or null.
function toUpgrade(base, type, tier) {
  return base.buildings.find((b) => b.type === type && (b.tier ?? 1) === tier - 1) ?? null;
}

// Can `key` be built now (a type, or an upgrade "type@tier")? Returns
// { ok, state, missing, slot }:
//   state    'available' | 'locked' | 'done' (all built) | 'full' (roofs: every
//            roof is taken by other roofs) | 'moving' (buildings wait to be
//            put down first)
//   missing  what is lacking: [{ kind: 'level', level } (its level is not open)
//            | { kind: 'building', type } | { kind: resource, need, have }
//            | { kind: 'module', type } (a roof needs a built module with a free
//            roof: `type` is the next planned module)]
//   slot     where it goes (for an upgrade: the id of the building upgraded)
export function canBuild(base, key) {
  const tree = getTree(base.island.planet);
  const offer = offersOf(tree).find((o) => offerKey(o) === key);
  if (!offer) return { ok: false, state: 'locked', missing: [], slot: null, reason: 'not-on-this-planet' };
  const kind = kindOf(offer.type);
  const max = maxCount(base, tree, offer);
  if (doneOf(base, offer) >= max && kind !== 'roof') return { ok: false, state: 'done', missing: [], slot: null };
  // Buildings picked up (engine/moving.js) are put down first.
  if (movingCount(base)) return { ok: false, state: 'moving', missing: [], slot: null, reason: 'moving' };
  const missing = [];
  if (!levelState(base, offer.level, tree).open) missing.push({ kind: 'level', level: offer.level });
  missing.push(...missingFor(base, offer.requires));
  let slot;
  if (offer.tier) {
    // An upgrade: a building of the tier below must stand.
    const building = toUpgrade(base, offer.type, offer.tier);
    if (!building) missing.push({ kind: 'building', type: offer.tier > 2 ? `${offer.type}@${offer.tier - 1}` : offer.type });
    slot = building ? String(building.id) : null;
  } else {
    slot = freeSlot(base, offer.type);
    if (kind === 'roof' && !slot) {
      // Every planned module carries a roof already: done (or full). Else a module is missing.
      const roofsUsed = base.buildings.filter((b) => kindOf(b.type) === 'roof').length;
      if (roofsUsed >= roofCount(base)) return { ok: false, state: countOf(base, offer.type) ? 'done' : 'full', missing: [], slot: null };
      const used = new Set(base.buildings.map((b) => b.slot));
      const next = base.plan.slots.find((s) => kindOf(s.type) === 'module' && getBuildingType(s.type).roof !== false && !used.has(s.id));
      missing.push({ kind: 'module', type: next.type });
    }
  }
  if (missing.length) return { ok: false, state: 'locked', missing, slot: null };
  if (!slot) return { ok: false, state: 'locked', missing: [], slot: null };
  return { ok: true, state: 'available', missing: [], slot };
}

// The tiles where `key` goes (or would go once unlocked): its next free
// planned spot; roofs: the module it goes on (or the first planned module);
// vehicles: their pad's spot; upgrades: the building upgraded. [] if none left.
export function plannedSpot(base, key) {
  const { type, tier } = parseKey(key);
  const tilesOf = (id) => base.plan.slots.find((s) => s.id === id)?.tiles ?? [];
  if (tier > 1) {
    const building = toUpgrade(base, type, tier) ?? base.buildings.find((b) => b.type === type);
    return building ? tilesOf(building.slot) : base.plan.slots.find((s) => s.type === type)?.tiles ?? [];
  }
  const kind = kindOf(type);
  const slot = freeSlot(base, type);
  if (slot) return tilesOf(slot.replace(/\/roof$/, ''));
  if (kind === 'roof') {
    const used = new Set(base.buildings.map((b) => b.slot));
    const module = base.plan.slots.find((s) => kindOf(s.type) === 'module' && getBuildingType(s.type).roof !== false && !used.has(`${s.id}/roof`));
    return module ? module.tiles : [];
  }
  if (kind === 'vehicle') {
    const pad = base.plan.slots.find((s) => s.type === getBuildingType(type).pad);
    return pad && countOf(base, type) === 0 ? pad.tiles : [];
  }
  return [];
}

// Builds `key` (a type on its planned spot, or an upgrade in place).
// Returns { ok: true, building } or { ok: false, reason, missing }.
export function build(base, key) {
  const check = canBuild(base, key);
  if (!check.ok) return { ok: false, reason: check.reason ?? check.state, missing: check.missing };
  const { type, tier } = parseKey(key);
  if (tier > 1) {
    const building = base.buildings.find((b) => String(b.id) === check.slot);
    building.tier = tier;
    return { ok: true, building };
  }
  return { ok: true, building: place(base, type, check.slot) };
}

// Tiles kept from being built on by decorations (trees, rocks, mushrooms,
// ice spikes...: the planet's kind).
export function decorationsOnTiles(base) {
  return new Set(base.island.rocks.filter((r) => r.cell).map((r) => r.cell)).size;
}

// Clears the decorations off the tiles: those tiles become buildable (free
// room for later buildings). The site plan does not change. The decorations
// on the rim and on the mountains stay. Returns { ok, tiles } (tiles freed).
export function clearTiles(base) {
  const cells = new Set(base.island.rocks.filter((r) => r.cell).map((r) => r.cell));
  if (cells.size === 0 || movingCount(base)) return { ok: false, tiles: 0 };
  base.island.rocks = base.island.rocks.filter((r) => !r.cell);
  for (const cell of base.island.cells) {
    if (!cells.has(`${cell.x},${cell.z}`)) continue;
    cell.rock = false;
    cell.buildable = !cell.lake;
  }
  return { ok: true, tiles: cells.size };
}

// The vehicle of the planet, as a key (at its last stage: "starship@4").
export function vehicleKey(tree) {
  return tree.vehicleTier > 1 ? `${tree.vehicle}@${tree.vehicleTier}` : tree.vehicle;
}

export function isReadyForTravel(base) {
  return has(base, vehicleKey(getTree(base.island.planet)));
}

// What the vehicle needs, all the way down: every building (or upgrade) on
// the way (the vehicle's requirements, and those of the levels they are in),
// and the highest amount of each resource asked on the way.
// [{ kind: 'crew' | resource, need, have, done } | { kind: 'building', type (key), done }]
export function launchChecklist(base) {
  const tree = getTree(base.island.planet);
  const offers = offersOf(tree);
  const have = totals(base);
  const keys = [];
  const need = Object.fromEntries([...RESOURCES, 'crew'].map((k) => [k, 0]));
  const take = (needs = {}) => { for (const k of [...RESOURCES, 'crew']) need[k] = Math.max(need[k], needs[k] ?? 0); };
  const visit = (key) => {
    if (keys.includes(key)) return;
    const { type, tier } = parseKey(key);
    // An upgrade needs the tier below first.
    if (tier > 1) visit(tier > 2 ? `${type}@${tier - 1}` : type);
    const offer = offers.find((o) => offerKey(o) === key);
    if (offer) {
      for (const k of offer.requires?.buildings ?? []) visit(k);
      take(offer.requires);
      for (let l = 1; l <= offer.level; l++) {
        const unlock = tree.levels[l].unlock ?? {};
        for (const k of unlock.buildings ?? []) visit(k);
        take(unlock);
      }
    }
    keys.push(key);
  };
  visit(vehicleKey(tree));
  const list = [];
  // (The crew awake it takes, then the resources.)
  if (need.crew > 0) list.push({ kind: 'crew', need: need.crew, have: awakeCount(base), done: awakeCount(base) >= need.crew });
  for (const k of RESOURCES) if (need[k] > 0) list.push({ kind: k, need: need[k], have: have[k], done: have[k] >= need[k] });
  for (const key of keys) if (key !== tree.start) list.push({ kind: 'building', type: key, done: has(base, key) });
  return list;
}

// The resources that matter on a planet: those its buildings give or its
// tree asks for, in RESOURCES order.
export function resourcesOf(tree) {
  const used = new Set();
  for (const offer of offersOf(tree)) {
    for (const [k, v] of Object.entries(givesOf(tree, offer.type, offer.tier ?? 1))) if (v) used.add(k);
    for (const k of RESOURCES) if (offer.requires?.[k]) used.add(k);
  }
  for (const level of tree.levels) for (const k of RESOURCES) if (level.unlock?.[k]) used.add(k);
  return RESOURCES.filter((k) => used.has(k));
}

// The name of what a key builds ("Cargo Depot B" for "cargo-depot@2").
export function keyName(key) {
  const { type, tier } = parseKey(key);
  return tierOf(type, tier).name;
}

// Everything the journey box shows, in one object.
export function baseStatus(base) {
  const tree = getTree(base.island.planet);
  const checklist = launchChecklist(base);
  const needed = new Set(checklist.filter((c) => c.kind === 'building').map((c) => c.type));
  const levels = tree.levels.map((level, index) => {
    const state = levelState(base, index, tree);
    const offers = level.offers.map((offer) => {
      const key = offerKey(offer);
      const check = canBuild(base, key);
      const { tier } = parseKey(key);
      return {
        key,
        type: offer.type,
        tier,
        name: keyName(key),
        upgrade: tier > 1,
        gives: givesOf(tree, offer.type, tier),
        pending: tierOf(offer.type, tier).pending ?? null,
        built: doneOf(base, offer),
        max: maxCount(base, tree, offer),
        state: check.state,
        missing: check.missing,
        needed: needed.has(key),
      };
    });
    return { name: level.name, open: state.open, missing: state.missing, builds: buildsIn(base, tree, index), offers };
  });
  return {
    planet: base.island.planet,
    placeholder: !!tree.placeholder,
    onRoute: isOnRoute(base.island.planet),
    traits: tree.traits ?? [],
    resources: resourcesOf(tree),
    totals: totals(base),
    vehicle: vehicleKey(tree),
    ready: isReadyForTravel(base),
    next: nextPlanet(base.island.planet),
    checklist,
    levels,
    // Every offer, in one list (level by level).
    offers: levels.flatMap((l) => l.offers),
    // Tiles that decorations keep from being built on, and what they are
    // (the planet's kind: 'rock', 'shard', 'mushroom', 'tree'...).
    decorations: decorationsOnTiles(base),
    decorationKind: getPlanet(base.island.planet).terrain.rocks,
    // Buildings waiting to be put down: everything else waits for them.
    moving: movingCount(base),
    // The crew: awake, room for (the buildings'), who sleeps (next first).
    crew: { awake: awakeCount(base), capacity: crewCapacity(base), asleep: sleepers(base).map(({ id, role }) => ({ id, role })) },
  };
}

// The planet after `planetId` on the route, or null after the last one (and
// for a planet that is not on the route: no flight from there).
export function nextPlanet(planetId) {
  const i = ROUTE.indexOf(planetId);
  if (i < 0 && PLANETS.some((p) => p.id === planetId)) return null;
  if (i < 0) throw new Error(`Planet not on the route: ${planetId}`);
  return ROUTE[i + 1] ?? null;
}

// Flies to the next planet: a new base there, from `seed` (never while
// buildings wait to be put down).
// Returns { ok: true, base } or { ok: false, reason: 'not-ready' | 'moving' | 'end-of-route' }.
export function travel(base, { seed, island = {} }) {
  if (!isReadyForTravel(base)) return { ok: false, reason: 'not-ready' };
  if (movingCount(base)) return { ok: false, reason: 'moving' };
  const next = nextPlanet(base.island.planet);
  if (!next) return { ok: false, reason: 'end-of-route' };
  // (The crew's names come along: engine/crew.js.)
  return { ok: true, base: startBase({ seed, planet: next, island, names: base.names }) };
}
