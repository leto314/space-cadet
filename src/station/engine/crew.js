// The crew of a base: who works where, and where they stand.
// Pure logic (no three.js): the look of the astronauts is in render/crew.js.

import { getBuildingType } from './catalog.js';
import { getTree, offersOf } from './planetTrees.js';
import { createRng, deriveSeed } from './rng.js';
import { reachableTiles } from './walk.js';
//
// Roles (for the work to come: each role has its work stations, the
// buildings it looks after). `free`: crew without a role, the population
// that grows with the modules (later: walks, the lake, a rover...).
//   commander  the hub (base module, habitat) and the command center
//   engineer   power (solar panels and roofs, wind turbines, generator,
//              geothermal plant) and the workshop
//   cargo      storage: cargo stacks, depots, cargo roofs
//   scientist  the research lab and the dish
//   botanist   the farm, the greenhouse, the eco module, the water tank
//   miner      the drill
//   pilot      the landing pads and the vehicle on them (before the flight)
//   free       no station
//
// Where they stand: on free tiles (buildable, no building built or planned,
// no tunnel), next to the building that brought them, at most two on a tile.
// A crew member (base.crew, plain JSON):
//   { id, role, station (slot), look (0..3: which face, render/crew.js
//     PERSONAS), stripe (0..3), tile: [x, z], off: [dx, dz] (from the tile's
//     centre, in tiles), turn (radians, as a three.js rotation.y) }
// syncCrew(base) keeps base.crew in step with the base (call it after every
// change): newcomers get their spot; whoever stands where a building was
// put down (or a planned spot moved) goes to the nearest free tile.
//
// Waking up: the buildings bring room for crew (crewRoster: who can come,
// in order), but the crew sleeps aboard until the player wakes it, one at a
// time (the journey box). A base starts with the crew that lands
// (CREW_GROWTH.start) awake; base.awake says how many of the roster are
// awake (the first ones: the crew numbers stay the same). Buildings ask for
// crew awake (`requires.crew` in engine/planetTrees.js), so waking is part
// of the game; the buildings they need always bring that room first (the
// tests check it), so the player is never stuck.

export const CREW_ROLES = {
  commander: ['base-module', 'habitat', 'command-center'],
  engineer: ['solar-array', 'roof-solar', 'wind-turbine', 'generator', 'geothermal', 'workshop'],
  cargo: ['containers', 'cargo-depot', 'roof-cargo'],
  scientist: ['research-lab', 'dish'],
  botanist: ['farm', 'greenhouse', 'eco-module', 'water-tank'],
  miner: ['drill'],
  pilot: ['landing-pad', 'landing-pad-large'],
  free: [],
};

// What a role is called in a sentence ("A cargo handler wakes up").
export const ROLE_NAMES = { commander: 'commander', engineer: 'engineer', cargo: 'cargo handler', scientist: 'scientist', botanist: 'botanist', miner: 'miner', pilot: 'pilot', free: 'crew member' };
export const roleName = (role) => ROLE_NAMES[role] ?? role;

// The role that works at a building type (null: none, like the lander).
export function roleOf(type) {
  for (const [role, types] of Object.entries(CREW_ROLES)) if (types.includes(type)) return role;
  return null;
}

// How the crew grows on a base (see crewRoster):
//   start   land with the start building (the lander; the base module on
//           Terra): the commander and an engineer
//   roles   a role joins with the first building it looks after (its station)
//   extra   one more of a role: an engineer at the 4th power building or
//           workshop
//   free    every module built (habitat, workshop, lab, command center)
//           brings one crew member without a role
//   max     the most crew on each planet. The roles always come (every
//           station gets its worker): a free crew member only comes if there
//           is a seat left once the roles still to come are counted, so the
//           crew never goes over `max`, and nobody ever leaves
export const CREW_GROWTH = {
  start: ['commander', 'engineer'],
  extra: [{ role: 'engineer', count: 4 }],
  max: { terra: 5, luna: 7, ares: 8, thalassa: 9, nyxara: 9, glacius: 8, quartzia: 9, pyros: 9, aurora: 10 },
};

const kindOf = (type) => getBuildingType(type).kind ?? 'ground';
const moduleType = (type) => kindOf(type) === 'module';

// The role members the planet's plan can bring, at most: [{ role, n }]
// (every role with a station in the plan or the tree's roofs; a second
// engineer if 4 power buildings and solar roofs can stand).
function rolesToCome(base) {
  const tree = getTree(base.island.planet);
  const types = new Set([...base.plan.slots.map((s) => s.type), ...offersOf(tree).map((o) => o.type)]);
  const roofs = base.plan.slots.filter((s) => moduleType(s.type) && getBuildingType(s.type).roof !== false).length;
  const stations = {};
  for (const s of base.plan.slots) if (roleOf(s.type)) stations[roleOf(s.type)] = (stations[roleOf(s.type)] ?? 0) + 1;
  for (const t of types) if (kindOf(t) === 'roof' && roleOf(t)) stations[roleOf(t)] = (stations[roleOf(t)] ?? 0) + roofs;
  const list = [];
  for (const role of new Set([...CREW_GROWTH.start, ...[...types].map(roleOf).filter(Boolean)])) {
    const extra = CREW_GROWTH.extra.some((e) => e.role === role && (stations[role] ?? 0) >= e.count) ? 1 : 0;
    list.push({ role, n: 1 + extra });
  }
  return list;
}

// Who the base's buildings bring, in the order they came:
// [{ id, role, station }] (id: "role-n", e.g. "miner-2"; station: the slot
// of the building that brought them). A pure function of what stands (and
// what is put aside to be moved: it still counts).
export function crewRoster(base) {
  const list = [];
  const count = (role) => list.filter((m) => m.role === role).length;
  // (A roof's station is the module under it.)
  const add = (role, station) => list.push({ id: `${role}-${count(role) + 1}`, role, station: station.replace(/\/roof$/, '') });
  const first = base.buildings[0];
  for (const role of CREW_GROWTH.start) add(role, first.slot);
  const seen = {};
  const max = CREW_GROWTH.max[base.island.planet] ?? 8;
  const possible = rolesToCome(base);
  const toCome = () => possible.filter(({ role, n }) => count(role) < n).reduce((sum, { role, n }) => sum + n - count(role), 0);
  // In the order the buildings came (nobody ever leaves: a later role does
  // not push a free crew member out).
  for (const b of base.buildings) {
    if (b === first) continue;
    const role = roleOf(b.type);
    if (role) {
      seen[role] = (seen[role] ?? 0) + 1;
      if (!count(role)) add(role, b.slot);
      for (const e of CREW_GROWTH.extra) if (e.role === role && e.count === seen[role] && count(role) < 2) add(role, b.slot);
    }
    // A module brings a free crew member, if a seat is left.
    if (moduleType(b.type) && list.length + toCome() < max) add('free', b.slot);
  }
  return list;
}

const key = (x, z) => `${x},${z}`;

// Tiles no crew member may stand on: every spot of the plan, built or only
// planned (not a building put aside to be moved), and the tunnels.
function takenTiles(base) {
  const taken = new Set();
  for (const s of base.plan.slots) if (!s.stored) for (const [x, z] of s.tiles) taken.add(key(x, z));
  for (const t of base.plan.tunnels) for (const [x, z] of t.tiles) taken.add(key(x, z));
  return taken;
}

const buildableOf = (base) => new Set(base.island.cells.filter((c) => c.buildable).map((c) => key(c.x, c.z)));

// Can a crew member stand on tile [x, z]?
export function crewCanStand(base, [x, z]) {
  return buildableOf(base).has(key(x, z)) && !takenTiles(base).has(key(x, z));
}

// Free tiles next to a building that stands (diagonals included), the
// closest to the hub first (and in front, towards the viewer, a little
// before behind): [[x, z], ...].
export function crewTiles(base) {
  const buildable = buildableOf(base);
  const taken = takenTiles(base);
  const standing = new Set(base.buildings.filter((b) => !b.stored).map((b) => b.slot));
  const near = base.plan.slots.filter((s) => standing.has(s.id)).flatMap((s) => s.tiles);
  const hub = base.plan.slots[0].tiles[0];
  const seen = new Set();
  const list = [];
  for (const [x, z] of near) {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const [tx, tz] = [x + dx, z + dz];
        const k = key(tx, tz);
        if (seen.has(k) || !buildable.has(k) || taken.has(k)) continue;
        seen.add(k);
        const d = Math.hypot(tx - hub[0], tz - hub[1]) - 0.15 * ((tx + tz) - (hub[0] + hub[1]));
        list.push({ tile: [tx, tz], d });
      }
    }
  }
  return list.sort((a, b) => a.d - b.d || a.tile[0] - b.tile[0] || a.tile[1] - b.tile[1]).map((c) => c.tile);
}

// The crew after the base changed (a building moved, a planned spot moved):
// whoever stands on a tile that is no longer free, or that nobody can walk
// to from home any more (walled in), or no longer next to the building it
// looks after (it was moved), goes to a free tile next to that building
// reached on foot from home (the closest to where it was, in front of the
// building rather than behind), else to the nearest free tile reached on
// foot (engine/walk.js; any free tile if none is); one nobody else stands
// on if possible; keeping its place on the tile and its turn. The others do
// not move. Returns a new list (the crew given is not changed).
export function settleCrew(base, crew) {
  const buildable = buildableOf(base);
  const taken = takenTiles(base);
  const free = [...buildable].filter((k) => !taken.has(k)).map((k) => k.split(',').map(Number));
  const near = new Set(crewTiles(base).map(([x, z]) => key(x, z)));
  const reach = reachableTiles(base);
  // Standing on a free tile, reached on foot from home (when some tile is:
  // a crew member walled in by a building put down steps out too).
  const walled = reach && [...buildable].some((k) => !taken.has(k) && reach.has(k));
  // Where the crew can walk from home, if there is such a tile.
  const choices = reach && free.some(([x, z]) => reach.has(key(x, z))) ? free.filter(([x, z]) => reach.has(key(x, z))) : free;
  // Next to its station (the building it looks after), if it can be: the
  // tiles round it among `choices` (none: anywhere will do).
  const around = (m) => {
    const slot = base.plan.slots.find((s) => s.id === m.station && !s.stored);
    if (!slot) return null;
    const list = choices.filter(([x, z]) => slot.tiles.some(([sx, sz]) => Math.max(Math.abs(x - sx), Math.abs(z - sz)) === 1));
    return list.length ? { slot, list } : null;
  };
  const ok = (m) => {
    if (!buildable.has(key(...m.tile)) || taken.has(key(...m.tile)) || (walled && !reach.has(key(...m.tile)))) return false;
    const next = around(m);
    return !next || next.list.some(([x, z]) => x === m.tile[0] && z === m.tile[1]);
  };
  const used = new Map();
  for (const m of crew) if (ok(m)) used.set(key(...m.tile), (used.get(key(...m.tile)) ?? 0) + 1);
  return crew.map((m) => {
    if (ok(m)) return m;
    // Next to its station (in front of it rather than behind: seen at
    // work), the closest to where it was; else the nearest free tile.
    const next = around(m);
    const c = next ? centreOf(next.slot.tiles) : null;
    let best = null;
    for (const [x, z] of next ? next.list : choices) {
      const ahead = c ? Math.max(-1, Math.min(1, x + z + 1 - (c[0] + c[1]))) : 0;
      const score = Math.hypot(x - m.tile[0], z - m.tile[1]) * (next ? 0.3 : 1) + (used.get(key(x, z)) ?? 0) * 3 + (near.has(key(x, z)) ? 0 : 1.5) - 0.6 * ahead;
      if (!best || score < best.score || (score === best.score && (x < best.tile[0] || (x === best.tile[0] && z < best.tile[1])))) best = { score, tile: [x, z] };
    }
    if (!best) return m; // (no free tile at all: cannot happen, half the island stays free)
    used.set(key(...best.tile), (used.get(key(...best.tile)) ?? 0) + 1);
    return { ...m, tile: best.tile };
  });
}

// --- Newcomers ---------------------------------------------------------------------------

export const LOOKS = 4; // faces (render/crew.js PERSONAS)
export const STRIPES = 4; // stripes on the suit (none, or one of three colours)
// Where on a tile: the first one a little right of the middle, the second a
// little left (side by side across the screen, the camera looks from +x +z).
const PLACES = [[0.13, -0.13], [-0.13, 0.13]];
const VIEWER = Math.PI / 4; // a turn facing the camera

const centreOf = (tiles) => tiles.reduce((a, [x, z]) => [a[0] + (x + 0.5) / tiles.length, a[1] + (z + 0.5) / tiles.length], [0, 0]);

// A newcomer of the roster (`r`: { id, role, station }), given the crew
// already there: its face (the least seen one first), its stripe, its spot
// (a free tile next to its station, at most two on a tile, the closest
// first), turned towards its station and a little to the viewer.
function newcomer(base, r, crew) {
  const rng = createRng(deriveSeed(base.seed, `crew-${r.id}`));
  const seen = Array.from({ length: LOOKS }, (_, i) => crew.filter((m) => m.look === i).length);
  const fewest = Math.min(...seen);
  const faces = seen.map((n, i) => (n === fewest ? i : -1)).filter((i) => i >= 0);
  const look = faces[Math.floor(rng.next() * faces.length)];
  const stripe = rng.next() < 0.4 ? 0 : 1 + Math.floor(rng.next() * (STRIPES - 1));
  const slot = base.plan.slots.find((s) => s.id === r.station) ?? base.plan.slots[0];
  const home = centreOf(slot.tiles);
  const buildable = buildableOf(base);
  const taken = takenTiles(base);
  const on = new Map();
  for (const m of crew) on.set(key(...m.tile), (on.get(key(...m.tile)) ?? 0) + 1);
  const reach = reachableTiles(base);
  let best = null;
  for (const k of buildable) {
    if (taken.has(k)) continue;
    const [x, z] = k.split(',').map(Number);
    const n = on.get(k) ?? 0;
    const d = Math.hypot(x + 0.5 - home[0], z + 0.5 - home[1]);
    // Next to its station, on an empty tile if possible, never three on one,
    // where the crew can walk from home (engine/walk.js), in front of its
    // station rather than behind it (towards the viewer: seen at work).
    const ahead = Math.max(-1, Math.min(1, (x + z + 1) - (home[0] + home[1])));
    const score = d + (n >= 2 ? 100 : n * 1.2) + (reach && !reach.has(k) ? 6 : 0) - 0.6 * ahead + rng.next() * 0.3;
    if (!best || score < best.score) best = { score, tile: [x, z], n };
  }
  const tile = best.tile;
  const [px, pz] = PLACES[Math.min(best.n, 1)];
  const round = (v) => Math.round(v * 1000) / 1000;
  const off = [round(px + (rng.next() - 0.5) * 0.08), round(pz + (rng.next() - 0.5) * 0.08)];
  // Turned towards its station, and a little to the viewer.
  const at = [tile[0] + 0.5 + off[0], tile[1] + 0.5 + off[1]];
  const to = [home[0] - at[0], home[1] - at[1]];
  const len = Math.hypot(...to) || 1;
  const dir = [to[0] / len + Math.SQRT1_2 * 1.3, to[1] / len + Math.SQRT1_2 * 1.3];
  const turn = Math.hypot(...dir) < 0.2 ? VIEWER : Math.atan2(dir[0], dir[1]);
  return { ...r, look, stripe, tile, off, turn: round(turn) };
}

// --- Waking up ---------------------------------------------------------------------------

// How many can be awake on the base: the room its buildings bring.
export const crewCapacity = (base) => crewRoster(base).length;

// How many are awake (a base that never counted: everyone).
export const awakeCount = (base) => base.awake ?? crewCapacity(base);

// Who still sleeps, in the order they will wake: [{ id, role, station }].
export function sleepers(base) {
  return crewRoster(base).slice(awakeCount(base));
}

// Wakes the next sleeper up. Returns { ok, id, role } or { ok: false,
// reason: 'nobody-asleep' }. (Then syncCrew(base): it comes out.)
export function wakeUp(base) {
  const next = sleepers(base)[0];
  if (!next) return { ok: false, reason: 'nobody-asleep' };
  base.awake = awakeCount(base) + 1;
  return { ok: true, id: next.id, role: next.role };
}

// Wakes everyone up (what a player can always do). Returns how many woke.
export function wakeAll(base) {
  const capacity = crewCapacity(base);
  const woken = capacity - awakeCount(base);
  base.awake = capacity;
  return woken;
}

// Brings base.crew in step with the base (call after every change: a
// building built, moved, someone woken, a new base): the awake newcomers
// arrive, the others stay where they are, or step aside from a building put
// down on them. Returns the ids of the newcomers.
export function syncCrew(base) {
  const roster = crewRoster(base).slice(0, awakeCount(base));
  const old = new Map((base.crew ?? []).map((m) => [m.id, m]));
  const crew = settleCrew(base, roster.filter((r) => old.has(r.id)).map((r) => old.get(r.id)));
  const joined = [];
  for (const r of roster) {
    if (old.has(r.id)) continue;
    crew.push(newcomer(base, r, crew));
    joined.push(r.id);
  }
  base.crew = crew;
  return joined;
}

// --- Names -------------------------------------------------------------------------------

// The player names the crew: base.names, { [number]: name }, by crew number
// (the 1st, 2nd... crew member to arrive: nobody ever leaves, so a number is
// always the same crew member). Names go from one planet to the next (travel
// in engine/progression.js), whatever the role there. A crew member with no
// name is "Crew Member 3" (that default is never kept as a name, nor shown
// over the island).
export const NAME_MAX = 15;

// The crew number of `member` on `base` (1 for the first to arrive).
export function crewNumber(base, member) {
  return (base.crew ?? []).findIndex((m) => m.id === member.id) + 1;
}

export const defaultName = (n) => `Crew Member ${n}`;

// A name as it is kept: no control characters, spaces tidied, at most
// NAME_MAX characters ('' when nothing is left).
export function cleanName(text) {
  const plain = String(text ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, '').replace(/\s+/g, ' ').trim();
  return Array.from(plain).slice(0, NAME_MAX).join('').trim();
}

// The name given to `member`, or null.
export function crewName(base, member) {
  return base.names?.[crewNumber(base, member)] ?? null;
}

// What `member` is called: its name, or "Crew Member n".
export function crewLabel(base, member) {
  return crewName(base, member) ?? defaultName(crewNumber(base, member));
}

// Names crew member `id` (cleaned; '' or the default name: its name is
// removed). Returns { ok, name } (name: what it is called now, or null).
export function setCrewName(base, id, text) {
  const member = (base.crew ?? []).find((m) => m.id === id);
  if (!member) return { ok: false, name: null };
  const n = crewNumber(base, member);
  const name = cleanName(text);
  base.names ??= {};
  if (!name || name.toLowerCase() === defaultName(n).toLowerCase()) delete base.names[n];
  else base.names[n] = name;
  return { ok: true, name: base.names[n] ?? null };
}
