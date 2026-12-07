// The site plan: when a base is created, every building the planet's tree
// allows gets its own spot on the island, decided once. The player only
// chooses WHAT to build; WHERE is never a guess and never runs out.
//
// Plan (plain JSON, saved in the base):
//   slots    [{ id, type, tiles: [[x, z], ...], rotation, mirror }]
//            rotation: quarter turns (0..3), one of the type's `turns` (the
//            front faces the viewer); mirror: flipped (for later, false)
//   tunnels  [{ id, from, to, tiles: [[x, z], ...], axis: 'x' | 'z' }]
//            from the hub to a linked building, shown once both stand
//   wires    [{ id, from, to, tiles: [[x, z], ...] }]
//            a cable on the ground from a wired building (catalog WIRED) to
//            the hub, over free tiles (or under a tunnel), shown once both stand
//   spacing  'strict' (a free tile around every building), 'corners' (some
//            touch at a corner) or 'relaxed' (some touch): see SPACING
//   walk     every building can be reached on foot from the modules (the
//            walking rule, kept on nearly every island: see TRIES)
//   solarTurn  the turn of every solar panel of the island (ground panel and
//            solar roofs): they all face the same way
//   lamps    [[x, z], ...] lamp posts, at tile corners (x, z: the corner between
//            tiles x - 1 and x, z - 1 and z), where four free tiles meet
// Roofs have no slot (they go on built modules); vehicles stand on the slot
// of their pad.
//
// How spots are chosen:
//   1. the network: the hub near the middle of the island, each linked
//      building on its own side of it, 1 or 2 tunnel tiles away; the first
//      two links at a right angle (the base turns a corner);
//   2. everything else close around the hub, each where it fits its role:
//      pads a little further out, the water tank by the farm...;
//   3. room to breathe: no building touches another one (a free tile around
//      each, diagonals included), except the network and its tunnels. If an
//      island is too tight for that, corners may touch, then sides (avoided);
//   4. wires: the shortest way over free tiles from each wired building to the
//      hub, routed once every building has its spot (a cable never blocks a
//      spot, and never runs under a building).
// Tile (x, z) = lattice indices of island.cells. The camera looks from +x +z:
// bigger x + z is closer to the viewer.

import { createRng, deriveSeed } from './rng.js';
import { getBuildingType, footprintOf, WIRED } from './catalog.js';
import { offersOf } from './planetTrees.js';

const key = (x, z) => `${x},${z}`;
const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const SIDES = AROUND.slice(0, 4);
const ATTEMPTS = 12;
// How much room is kept between buildings, tried in this order:
//   strict   a free tile all around (diagonals included)
//   corners  may touch at a corner, never side by side
//   relaxed  may touch (avoided as much as possible)
const SPACING = ['strict', 'corners', 'relaxed'];

// How far from the hub (in tiles, centre to centre) each building likes to be.
const DISTANCE = { pad: 3.5, start: 3, default: 2.5, dish: 2, containers: 2, 'cargo-depot': 2, drill: 3 };

// How the rest of the base is laid out around the network (see prefer()):
//   far     a tile farther than wanted costs this much (closer costs 1)
//   groups  buildings that stand together (power; storage with the hub)
//   group   cost per tile away from the nearest of its group (beyond 2)
//   height  how much each building hides what is behind it (its height, with
//           what stands on it: the rocket on its pad), 0.6 by default
//   shown   what must not be hidden (the heart of the base)
//   hide    cost of standing in front of one of them (times the height)
//   tall    cost per tile in front of the hub, for the tall ones (height >= 1)
//   cable   cost per tile of cable (wired buildings)
//   plaza   cost of standing in the small square in front of the hub (where
//           the crew comes and goes, engine/walk.js)
const LAYOUT = {
  far: 1.6,
  groups: [['solar-array', 'wind-turbine', 'generator', 'geothermal'], ['containers', 'cargo-depot', 'water-tank'], ['greenhouse', 'eco-module', 'water-tank']],
  group: 0.6,
  height: {
    containers: 0.8, 'solar-array': 0.5, 'water-tank': 0.7, lander: 0.7, dish: 1, 'wind-turbine': 1.1, 'landing-pad': 1.4, 'landing-pad-large': 1.2,
    'cargo-depot': 0.8, generator: 0.5, geothermal: 0.6, greenhouse: 0.6, drill: 1.1, 'eco-module': 1.1,
  },
  shown: (type) => ['module', 'pad'].includes(getBuildingType(type).kind) || getBuildingType(type).joins,
  hide: 2.4,
  tall: 0.6,
  cable: 0.25,
  plaza: 0.8,
};

const turnsOf = (type) => getBuildingType(type).turns ?? [0, 1, 2, 3];
const centre = (list) => list.reduce((a, [x, z]) => [a[0] + x / list.length, a[1] + z / list.length], [0, 0]);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Ground buildings of the tree to place after the network, in placement
// order (biggest and most constrained first), with their slot ids.
function requests(tree) {
  const list = [];
  const add = (type) => list.push({ type, id: `${type}-${list.filter((r) => r.type === type).length + 1}` });
  const network = [tree.network.hub, ...tree.network.links];
  if (!network.includes(tree.start)) add(tree.start);
  for (const offer of offersOf(tree)) {
    const kind = getBuildingType(offer.type).kind ?? 'ground';
    // Upgrades stay on their building's spot; roofs and vehicles need none.
    if (offer.tier || kind === 'roof' || kind === 'vehicle' || network.includes(offer.type)) continue;
    for (let i = 0; i < (offer.count ?? 1); i++) add(offer.type);
  }
  const rank = (r) => {
    const type = getBuildingType(r.type);
    const [w, d] = type.footprint ?? [1, 1];
    if (w * d >= 4) return 0;
    if (type.kind === 'pad') return 1;
    if (r.type === 'water-tank') return 1.5; // right after what it goes next to (the farm)
    if (r.type === tree.start) return 2;
    // Tall ones before the low ones, so they get the places behind the hub.
    if ((LAYOUT.height[r.type] ?? 0) >= 1) return 2.5;
    return w * d >= 2 ? 3 : 4;
  };
  return list.map((r, i) => ({ ...r, order: rank(r) * 100 + i })).sort((a, b) => a.order - b.order);
}

// The order plans are tried in: each spacing first with the walking rule
// (every building can be reached on foot from the modules, see tryPlan),
// then without it (a few tight islands); the relaxed spacing last.
const TRIES = [['strict', true], ['corners', true], ['strict', false], ['corners', false], ['relaxed', true], ['relaxed', false]];

export function planSite(island, tree, seed) {
  const buildable = new Set(island.cells.filter((c) => c.buildable).map((c) => key(c.x, c.z)));
  const tiles = [...buildable].map((k) => k.split(',').map(Number));
  const middle = centre(tiles);
  for (const [spacing, walk] of TRIES) {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const rng = createRng(deriveSeed(seed, `site-${spacing}-${attempt}`));
      const plan = tryPlan({ tree, rng, spacing, buildable, tiles, middle, walk });
      if (plan) return { ...plan, spacing, walk };
    }
  }
  throw new Error(`No room for the base plan on island ${island.seed} (${island.planet})`);
}

// The tiles of a building of `type` turned by `rotation`, anchored at (ax, az) (its lowest x and z).
function footprintTiles(type, rotation, ax, az) {
  const [w, d] = footprintOf(type, rotation);
  const list = [];
  for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) list.push([ax + i, az + j]);
  return list;
}

function tryPlan({ tree, rng, spacing, buildable, tiles, middle, walk = false }) {
  const relaxed = spacing === 'relaxed';
  const near = spacing === 'strict' ? AROUND : SIDES;
  const owner = new Map(); // tile -> group (slot id, or 'network')
  const slots = [];
  const tunnels = [];
  const pick = (list) => list[Math.floor(rng.next() * list.length)];
  // How many tiles of another group are around `list` (see SPACING).
  const touching = (list, group) => {
    let n = 0;
    for (const [x, z] of list) {
      for (const [dx, dz] of near) {
        const other = owner.get(key(x + dx, z + dz));
        if (other && other !== group && other !== 'wire') n++;
      }
    }
    return n;
  };
  const free = (list) => list.every(([x, z]) => buildable.has(key(x, z)) && !owner.has(key(x, z)));
  const fits = (list, group) => free(list) && (relaxed || touching(list, group) === 0);
  const take = (list, group) => { for (const [x, z] of list) owner.set(key(x, z), group); };

  // 1. The network: hub, and each link on its own side.
  const { hub, links } = tree.network;
  let best = null;
  for (const [hx, hz] of tiles) {
    // Sides for the links: the first two at a right angle, then the others.
    for (const first of SIDES) {
      const second = SIDES.filter(([dx, dz]) => dx * first[0] + dz * first[1] === 0);
      for (const turn of links.length >= 2 ? second : [null]) {
        const sides = [first, ...(turn ? [turn] : [])];
        for (const [dx, dz] of SIDES) if (!sides.some((s) => s[0] === dx && s[1] === dz)) sides.push([dx, dz]);
        const candidate = placeNetwork({ hub, links, hx, hz, sides, rng, free });
        if (!candidate) continue;
        const all = candidate.flatMap((c) => c.tiles);
        const score = dist(centre(all), middle) + rng.next() * 0.8;
        if (!best || score < best.score) best = { score, parts: candidate };
      }
      if (links.length < 2) continue;
    }
  }
  if (!best) return null;
  const hubSlot = `${hub}-1`;
  for (const part of best.parts) {
    take(part.tiles, 'network');
    if (part.tunnel) {
      tunnels.push({ id: `tunnel-${tunnels.length + 1}`, from: hubSlot, to: `${part.type}-1`, tiles: part.tiles, axis: part.axis });
    } else {
      slots.push({ id: `${part.type}-1`, type: part.type, tiles: part.tiles, rotation: pick(turnsOf(part.type)), mirror: false });
    }
  }
  const core = centre(slots[0].tiles);

  // 2. Everything else, close around the hub, each where it fits its role
  //    (see LAYOUT): at its distance (farther costs more than closer), next to
  //    its group, and never hiding the heart of the base from the camera.
  const prefer = (type, list) => {
    const c = centre(list);
    const kind = getBuildingType(type).kind ?? 'ground';
    let want = DISTANCE[type] ?? DISTANCE.default;
    let from = core;
    if (kind === 'pad') want = DISTANCE.pad;
    else if (type === tree.start) want = DISTANCE.start;
    else if (type === 'water-tank') {
      const farm = slots.find((s) => s.type === 'farm');
      if (farm) { from = centre(farm.tiles); want = 2; }
    }
    const d = dist(c, from) - want;
    let score = d > 0 ? d * LAYOUT.far : -d;
    // Its group: next to the others of its group already placed.
    const group = LAYOUT.groups.find((g) => g.includes(type));
    const mates = group ? slots.filter((s) => s.type !== type && group.includes(s.type)) : [];
    if (mates.length) score += LAYOUT.group * Math.max(0, Math.min(...mates.map((m) => dist(c, centre(m.tiles)))) - 2);
    // The view: in front of a module, the farm or a pad (closer to the
    // camera, in the same column on screen), it hides them.
    const high = LAYOUT.height[type] ?? 0.6;
    for (const m of slots.filter((s) => LAYOUT.shown(s.type))) {
      const mc = centre(m.tiles);
      const ahead = (c[0] + c[1]) - (mc[0] + mc[1]);
      const across = Math.abs((c[0] - c[1]) - (mc[0] - mc[1]));
      const reach = (Math.sqrt(list.length) + Math.sqrt(m.tiles.length)) * 0.9;
      if (ahead > 0 && ahead <= 4 && across < reach) score += LAYOUT.hide * high * (1 - ahead / 5);
    }
    // Tall things stand behind the hub (they show above it), not in front.
    if (high >= 1) score += Math.max(0, (c[0] + c[1]) - (core[0] + core[1])) * LAYOUT.tall;
    // A small open square in front of the hub (its door side, towards the
    // viewer): the crew comes and goes there, in sight.
    const ahead = (c[0] + c[1]) - (core[0] + core[1]);
    const across = Math.abs((c[0] - c[1]) - (core[0] - core[1]));
    if (ahead > 0.5 && ahead <= 3.5 && across <= 2) score += LAYOUT.plaza * (1 - ahead / 4.5);
    return score;
  };
  const wired = [];
  // Every solar panel of the island faces the same way (the ground panel and
  // the solar roofs: plan.solarTurn, see render/buildings.js).
  const solarTurn = pick([0, 1]);
  for (const request of requests(tree)) {
    const turns = request.type === 'solar-array' ? [solarTurn] : turnsOf(request.type);
    const choices = [];
    for (const [ax, az] of tiles) {
      for (const shape of [0, 1]) {
        // Only shapes the allowed turns can give (a 2 x 1 turned once is 1 x 2).
        const allowed = turns.filter((t) => t % 2 === shape);
        if (!allowed.length) continue;
        const [w, d] = footprintOf(request.type, shape);
        if (shape === 1 && w === d && turns.some((t) => t % 2 === 0)) continue;
        const list = footprintTiles(request.type, shape, ax, az);
        if (!fits(list, request.id)) continue;
        // Wired buildings: a short cable (its length, about).
        const cable = WIRED.includes(request.type) ? LAYOUT.cable * manhattan(centre(list), core) : 0;
        const score = prefer(request.type, list) + cable + (relaxed ? touching(list, request.id) * 2 : 0) + rng.next() * 0.5;
        choices.push({ score, list, allowed: w === d ? turns : allowed });
      }
    }
    // The best spot.
    choices.sort((a, b) => a.score - b.score);
    const choice = choices[0];
    if (!choice) return null;
    take(choice.list, request.id);
    slots.push({ id: request.id, type: request.type, tiles: choice.list, rotation: pick(choice.allowed), mirror: false });
    if (WIRED.includes(request.type)) wired.push(request.id);
  }

  // The walking rule (`walk`): every building touches the free ground that
  // the crew reaches from the modules (engine/walk.js): nothing walled in.
  if (walk && !everyoneReached(slots, owner, buildable, tree)) return null;

  // 3. Cables, once every building has its spot: they block no spot, and
  //    never run under a building. The shortest way over the free tiles
  //    (sharing tiles is fine), or under a tunnel.
  const under = new Set(tunnels.flatMap((t) => t.tiles.map(([x, z]) => key(x, z))));
  const cableOpen = (x, z) => under.has(key(x, z)) || (buildable.has(key(x, z)) && !owner.has(key(x, z)));
  const wires = [];
  for (const id of wired) {
    const slot = slots.find((s) => s.id === id);
    const cable = route(slot.tiles, slots[0].tiles, cableOpen);
    if (!cable) return null;
    wires.push({ id: `wire-${wires.length + 1}`, from: id, to: slots[0].id, tiles: cable });
  }
  return { slots, tunnels, wires, solarTurn, lamps: placeLamps(slots, owner, buildable) };
}

// Does every building touch the free ground reached on foot from the modules
// of the network (the hub and its links: the crew's home)? Free ground:
// buildable tiles nobody owns (cables are not planned yet: they lie on it).
function everyoneReached(slots, owner, buildable, tree) {
  const network = new Set([tree.network.hub, ...tree.network.links]);
  const free = (k) => buildable.has(k) && !owner.has(k);
  const reach = new Set();
  const queue = [];
  const sideTiles = (list) => list.flatMap(([x, z]) => SIDES.map(([dx, dz]) => key(x + dx, z + dz)));
  for (const slot of slots.filter((s) => network.has(s.type))) {
    for (const k of sideTiles(slot.tiles)) if (free(k) && !reach.has(k)) { reach.add(k); queue.push(k); }
  }
  while (queue.length) {
    const [x, z] = queue.pop().split(',').map(Number);
    for (const k of sideTiles([[x, z]])) if (free(k) && !reach.has(k)) { reach.add(k); queue.push(k); }
  }
  return slots.every((s) => network.has(s.type) || sideTiles(s.tiles).some((k) => reach.has(k)));
}

// Lamp posts (plan.lamps: [[x, z], ...] tile corners): a few, where four free
// tiles meet (nothing stands there, a cable may pass), close to the buildings
// (within 1.6 tiles of one) and to the hub, at least 2.5 tiles apart; about
// one for two buildings (3 to 6). Like in the inspiration images, they light
// the paths between the buildings.
function placeLamps(slots, owner, buildable) {
  const centreOf = (list) => centre(list.map(([x, z]) => [x + 0.5, z + 0.5]));
  const hub = centreOf(slots[0].tiles);
  const centres = slots.map((s) => centreOf(s.tiles));
  // A corner of a round or octagonal building (modules, pads, tanks, domes)
  // is empty: a lamp fits there too.
  // (One such tile at most: the outer corner of the building, never inside
  // it, nor between two buildings.)
  const round = new Set(slots.filter((s) => ROUND(s.type)).map((s) => s.id));
  const empty = (x, z) => buildable.has(key(x, z)) && (!owner.has(key(x, z)) || owner.get(key(x, z)) === 'wire');
  const edge = (x, z) => buildable.has(key(x, z)) && (round.has(owner.get(key(x, z))) || owner.get(key(x, z)) === 'network');
  const corners = [];
  for (const k of buildable) {
    const [x, z] = k.split(',').map(Number);
    // The corner at (x + 1, z + 1): the four tiles around it are free (one
    // may be the corner of a round building).
    const four = [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]];
    const taken = four.filter(([a, b]) => !empty(a, b));
    if (taken.length > 1 || !taken.every(([a, b]) => edge(a, b))) continue;
    const c = [x + 1, z + 1];
    const near = Math.min(...centres.map((p) => dist(p, c)));
    if (near > 1.6 || dist(c, hub) > 4.5) continue;
    corners.push({ c, score: dist(c, hub) + near });
  }
  corners.sort((a, b) => a.score - b.score || a.c[0] - b.c[0] || a.c[1] - b.c[1]);
  const want = Math.max(3, Math.min(6, Math.round(slots.length / 2)));
  const lamps = [];
  for (const { c } of corners) {
    if (lamps.length >= want) break;
    if (lamps.some((l) => dist(l, c) < 2.5)) continue;
    lamps.push(c);
  }
  return lamps;
}

// The lamp posts lit on a base: none on a new base; they come with the
// buildings, one with the first building added, then one more every two
// (1, 3, 5... buildings beyond the start), each next to a building that
// stands (within 1.8 tiles of its middle). In the plan's order (closest to
// the hub first).
export function litLamps(base) {
  const lamps = base.plan.lamps ?? [];
  const added = base.buildings.length - 1;
  const want = Math.ceil(added / 2);
  if (want <= 0) return [];
  // (Not by a building put away to be moved: engine/moving.js.)
  const built = new Set(base.buildings.filter((b) => !b.stored).map((b) => b.slot));
  const centres = base.plan.slots.filter((s) => built.has(s.id)).map((s) => centre(s.tiles.map(([x, z]) => [x + 0.5, z + 0.5])));
  return lamps.filter((l) => centres.some((c) => dist(c, l) <= 1.8)).slice(0, want);
}

// Buildings whose tile corners stay empty (round or octagonal).
const ROUND = (type) => ['module', 'pad'].includes(getBuildingType(type).kind) || ['water-tank', 'eco-module', 'farm', 'greenhouse'].includes(type);

const manhattan = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);

// Tiles of the hub, its tunnels and its linked buildings, for the hub at
// (hx, hz) and the links on `sides` (in order); null if they do not fit.
function placeNetwork({ hub, links, hx, hz, sides, rng, free }) {
  const parts = [{ type: hub, tiles: [[hx, hz]] }];
  if (!free(parts[0].tiles)) return null;
  const used = new Set([key(hx, hz)]);
  const ok = (list) => free(list) && list.every(([x, z]) => !used.has(key(x, z)));
  const add = (list) => { for (const [x, z] of list) used.add(key(x, z)); };
  for (let i = 0; i < links.length; i++) {
    const [dx, dz] = sides[i];
    const length = rng.next() < 0.5 ? 2 : 1;
    const tunnel = Array.from({ length }, (_, k) => [hx + dx * (k + 1), hz + dz * (k + 1)]);
    if (!ok(tunnel)) return null;
    add(tunnel);
    // The building touches the end of the tunnel with its near side, and
    // reaches away from the hub; a 2-wide side lines up either way.
    const [ex, ez] = [hx + dx * (length + 1), hz + dz * (length + 1)];
    const [w, d] = footprintOf(links[i], 0);
    const along = dx !== 0 ? w : d;
    const across = dx !== 0 ? d : w;
    const shift = Math.floor(rng.next() * across);
    const ax = dx > 0 ? ex : dx < 0 ? ex - along + 1 : ex - shift;
    const az = dz > 0 ? ez : dz < 0 ? ez - along + 1 : ez - shift;
    const tiles = footprintTiles(links[i], 0, ax, az);
    if (!ok(tiles)) return null;
    add(tiles);
    parts.push({ type: links[i], tiles, tunnel: false }, { type: links[i], tiles: tunnel, tunnel: true, axis: dx !== 0 ? 'x' : 'z' });
  }
  return parts;
}

// Shortest way over tiles where `open(x, z)`, from a tile next to `from` to a
// tile next to `to` (4 directions). [] if they are already side by side;
// null if there is no way.
function route(from, to, open) {
  const next = (list) => list.flatMap(([x, z]) => SIDES.map(([dx, dz]) => [x + dx, z + dz]));
  const fromSet = new Set(from.map(([x, z]) => key(x, z)));
  const goal = new Set(next(to).map(([x, z]) => key(x, z)));
  if (next(from).some(([x, z]) => to.some(([tx, tz]) => tx === x && tz === z))) return [];
  const starts = next(from).filter(([x, z]) => open(x, z) && !fromSet.has(key(x, z)));
  const back = new Map(starts.map(([x, z]) => [key(x, z), null]));
  const queue = [...starts];
  while (queue.length) {
    const [x, z] = queue.shift();
    if (goal.has(key(x, z))) {
      const path = [];
      for (let k = key(x, z); k; k = back.get(k)) path.unshift(k.split(',').map(Number));
      return path;
    }
    for (const [dx, dz] of SIDES) {
      const n = key(x + dx, z + dz);
      if (back.has(n) || !open(x + dx, z + dz)) continue;
      back.set(n, key(x, z));
      queue.push([x + dx, z + dz]);
    }
  }
  return null;
}

// The path a cable is drawn along (cell units, [x, z]): from the building
// through its tiles' centres to the hub (`points`), pulled taut over its tiles
// (`inside(x, z)`): it runs straight wherever the straight line stays on
// them, so a staircase of right angles becomes one diagonal run. The renderer
// then smooths its bends (render/buildings.js).
export function cablePath(points, inside) {
  const over = (a, b) => {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.02);
    for (let k = 1; k < steps; k++) {
      if (!inside(a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps)) return false;
    }
    return true;
  };
  const path = [points[0]];
  let i = 0;
  while (i < points.length - 1) {
    let j = points.length - 1;
    while (j > i + 1 && !over(points[i], points[j])) j--;
    path.push(points[j]);
    i = j;
  }
  return path;
}

// For engine/moving.js (the plan changes when the player moves a building).
export { key, SIDES, AROUND, turnsOf, centre, dist, footprintTiles, placeLamps, route };
