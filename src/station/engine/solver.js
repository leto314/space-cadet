// Checks on a planet's tree, used by the tests (and handy when designing a
// tree): the fewest builds to launch, that the player can never get stuck,
// and the crew each building can ask for. They play with the real rules
// (engine/progression.js), on a copy of a base. Waking the crew is free: a
// player who needs it wakes everyone up (wakeAll) after each build.

import { getBuildingType } from './catalog.js';
import { getTree, offersOf, offerKey } from './planetTrees.js';
import { canBuild, build, isReadyForTravel, launchChecklist } from './progression.js';
import { wakeAll, crewCapacity } from './crew.js';

const copy = (base) => JSON.parse(JSON.stringify(base));
// A build, then everyone woken.
const play = (base, key) => { build(base, key); wakeAll(base); };
const kindOf = (type) => getBuildingType(type).kind ?? 'ground';
// A state: what stands (types, tiers, roofs and the module they are on).
const stateKey = (base) => base.buildings.map((b) => `${b.type}@${b.tier ?? 1}${kindOf(b.type) === 'roof' ? `/${b.slot}` : ''}`).sort().join('|');

// The fewest builds (and upgrades) from `base` to launch, or null. A* search:
// each missing building or upgrade on the way to the vehicle needs at least
// one build (an admissible guess), `limit`: the most states looked at.
export function fewestBuilds(start, limit = 200000) {
  return bestPath(start, limit)?.length ?? null;
}

// The shortest list of builds (keys) from `base` to launch, or null.
export function bestPath(start, limit = 200000) {
  const tree = getTree(start.island.planet);
  const keys = offersOf(tree).map(offerKey);
  const guess = (base) => launchChecklist(base).filter((c) => c.kind === 'building' && !c.done).length;
  const open = [{ base: start, g: 0, f: guess(start), path: [] }];
  const seen = new Set([stateKey(start)]);
  let looked = 0;
  while (open.length) {
    // The state with the lowest f (a small list: a linear pick is enough).
    let best = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[best].f) best = i;
    const { base, g, path } = open.splice(best, 1)[0];
    if (isReadyForTravel(base)) return path;
    if (++looked > limit) return null;
    for (const key of keys) {
      if (!canBuild(base, key).ok) continue;
      const next = copy(base);
      play(next, key);
      const k = stateKey(next);
      if (seen.has(k)) continue;
      seen.add(k);
      open.push({ base: next, g: g + 1, f: g + 1 + guess(next), path: [...path, key] });
    }
  }
  return null;
}

// Builds everything buildable, over and over, except the roofs (they are
// chosen apart): what the player can always still do. Returns the base.
function buildAllBut(base, skip) {
  const keys = offersOf(getTree(base.island.planet)).map(offerKey).filter((k) => !skip(k));
  for (let changed = true; changed;) {
    changed = false;
    for (const key of keys) {
      while (canBuild(base, key).ok) { play(base, key); changed = true; }
    }
  }
  return base;
}

// Can the player get stuck on `start`? Everything only adds (resources,
// buildings, open levels): the only lasting choice is which roof goes on each
// module. For every way of filling the roofs (each module: one of the roof
// types, or none), build everything else that can be built: the vehicle must
// always come. Returns null (never stuck) or the roofs that lead to a dead end.
export function deadEnd(start) {
  const tree = getTree(start.island.planet);
  const roofTypes = [...new Set(offersOf(tree).filter((o) => kindOf(o.type) === 'roof').map((o) => o.type))];
  // Fill the roofs one module at a time, in every way, as modules come.
  const tryFrom = (base) => {
    const filled = buildAllBut(copy(base), (k) => roofTypes.includes(k));
    if (isReadyForTravel(filled)) return null;
    // A module with a free roof: every choice for it.
    const choices = roofTypes.filter((t) => canBuild(filled, t).ok);
    if (!choices.length) return stateKey(filled);
    for (const type of choices) {
      const next = copy(filled);
      play(next, type);
      const stuck = tryFrom(next);
      if (stuck) return stuck;
    }
    return null;
  };
  return tryFrom(start);
}

// The crew each building can ask for: { key: n }, the least crew a base can
// have (crewCapacity: the room its buildings bring) when that building
// becomes buildable (its level open, its buildings and resources there),
// whatever the order of building. Asking for that many awake never blocks
// the player: any base that can build it has the room, the player only has
// to wake them. (Crew asked for is not counted here: every state is
// searched as if everyone could be woken.) Best first, by crew: the first
// state where a key can be built has the least crew.
export function crewNeeds(start, limit = 20000) {
  const keys = offersOf(getTree(start.island.planet)).map(offerKey);
  const unlimited = (base) => { base.awake = Infinity; return base; };
  const open = [{ base: unlimited(copy(start)), crew: crewCapacity(start) }];
  const seen = new Set([stateKey(start)]);
  const need = {};
  for (let looked = 0; open.length && Object.keys(need).length < keys.length && looked < limit; looked++) {
    let best = 0;
    for (let i = 1; i < open.length; i++) if (open[i].crew < open[best].crew) best = i;
    const { base, crew } = open.splice(best, 1)[0];
    for (const key of keys) {
      if (!canBuild(base, key).ok) continue;
      need[key] ??= crew;
      // (JSON turns Infinity into null: set again before building.)
      const next = unlimited(copy(base));
      build(next, key);
      const k = stateKey(next);
      if (seen.has(k)) continue;
      seen.add(k);
      open.push({ base: next, crew: crewCapacity(next) });
    }
  }
  return need;
}
