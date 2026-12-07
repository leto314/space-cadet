// Moving buildings. The site plan (sitePlan.js) gives every building its
// spot when the base is created; the player may still move what stands:
//   storeBuilding(base, id)    picks a building up: it waits aside (`stored`),
//                              with what stands on it (its roof, the vehicle
//                              on a pad); its tiles are free again
//   storedBuildings(base)      what waits to be put down
//   canPlace(base, id, anchor, rotation)   can it go down there?
//   placeSpots(base, id, rotation)         everywhere it can go down
//   placeStored(base, id, anchor, rotation) puts it down there
//   turnStored(base, id)       turns a waiting building to its next turn: it
//                              waits so, and is put down so unless turned again
// Anchor: [x, z], the tile of its footprint with the lowest x and z.
// Rotation: quarter turns, one of the turns its type allows (the ones that
// show its front to the viewer).
//
// A building goes down on buildable tiles where nothing stands, and not
// across a tunnel in use. It may go where a building is planned but not built
// yet: that planned spot moves to the nearest free room (refused if there is
// none: nothing planned is ever lost). Then the plan follows the base:
// tunnels are laid again (straight from the hub if the way is free, else
// none), cables are routed again, the lamp posts placed again.
// Stored buildings still count (resources, levels): they are only put aside.

import { getBuildingType, WIRED, footprintOf } from './catalog.js';
import { key, SIDES, AROUND, turnsOf, centre, dist, footprintTiles, placeLamps, route } from './sitePlan.js';

const kindOf = (type) => getBuildingType(type).kind ?? 'ground';
const slotOf = (base, id) => base.plan.slots.find((s) => s.id === id);
const buildableOf = (base) => new Set(base.island.cells.filter((c) => c.buildable).map((c) => key(c.x, c.z)));

// The building standing on the ground for building `id`: itself, or for a
// roof its module, for a vehicle its pad. null if there is none.
export function carrierOf(base, id) {
  const b = base.buildings.find((x) => x.id === id);
  if (!b) return null;
  const kind = kindOf(b.type);
  if (kind === 'roof') {
    const slot = b.slot.replace(/\/roof$/, '');
    return base.buildings.find((x) => x.slot === slot && kindOf(x.type) !== 'vehicle') ?? null;
  }
  if (kind === 'vehicle') return base.buildings.find((x) => x.slot === b.slot && kindOf(x.type) === 'pad') ?? null;
  return b;
}

// What stands on a building (its roof, the vehicle on a pad).
const ridersOf = (base, carrier) => base.buildings.filter((b) => b !== carrier && (b.slot === carrier.slot || b.slot === `${carrier.slot}/roof`));

// The buildings waiting to be put down (not what rides on them).
export function storedBuildings(base) {
  return base.buildings.filter((b) => b.stored && carrierOf(base, b.id) === b);
}

// The turns a stored building may take.
export function placeTurns(base, id) {
  const b = base.buildings.find((x) => x.id === id);
  return b ? turnsOf(b.type) : [];
}

// Turns waiting building `id` to its next allowed turn (the turns that show
// its front): it waits turned so, and starts from that turn when it is put
// down. Returns { ok, rotation } or { ok: false, reason: 'not-waiting' |
// 'one-way' (only one turn allowed) }.
export function turnStored(base, id) {
  const b = base.buildings.find((x) => x.id === id);
  if (!b?.stored || carrierOf(base, id) !== b) return { ok: false, reason: 'not-waiting' };
  const turns = placeTurns(base, id);
  if (turns.length < 2) return { ok: false, reason: 'one-way' };
  const slot = slotOf(base, b.slot);
  const rotation = turns[(turns.indexOf(slot.rotation) + 1) % turns.length];
  // (Its footprint turns too, from the same corner: it is only used once put down.)
  const [ax, az] = slot.tiles.reduce(([x0, z0], [x, z]) => [Math.min(x0, x), Math.min(z0, z)], [Infinity, Infinity]);
  const [w, d] = footprintOf(b.type, rotation);
  const tiles = [];
  for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) tiles.push([ax + i, az + j]);
  Object.assign(slot, { rotation, tiles });
  return { ok: true, rotation };
}

// Picks building `id` up (or the building it stands on). Returns { ok, id }
// (the id of the building picked up) or { ok: false, reason }.
export function storeBuilding(base, id) {
  const carrier = carrierOf(base, id);
  if (!carrier) return { ok: false, reason: 'unknown' };
  if (carrier.stored) return { ok: false, reason: 'stored' };
  rememberLinks(base);
  for (const b of [carrier, ...ridersOf(base, carrier)]) b.stored = true;
  slotOf(base, carrier.slot).stored = true;
  relayout(base);
  return { ok: true, id: carrier.id };
}

// Who holds each tile: a spot of the plan (built or planned, not stored:
// its slot id) or a tunnel ('network').
function occupancy(base) {
  const owner = new Map();
  for (const slot of base.plan.slots) {
    if (slot.stored) continue;
    for (const [x, z] of slot.tiles) owner.set(key(x, z), slot.id);
  }
  for (const tunnel of base.plan.tunnels) for (const [x, z] of tunnel.tiles) owner.set(key(x, z), 'network');
  return owner;
}

// Can stored building `id` go down at `anchor`, turned `rotation`? Returns
// { ok, tiles, moved: [{ id, tiles, rotation }] (planned spots that move
// away) } or { ok: false, reason: 'not-stored' | 'turn' | 'off' (not on
// buildable tiles) | 'taken' (a building stands there) | 'tunnel' (a tunnel in
// use) | 'no-room' (a planned spot under it has nowhere to go), tiles }.
export function canPlace(base, id, [ax, az], rotation) {
  const b = base.buildings.find((x) => x.id === id);
  if (!b || !b.stored || carrierOf(base, id) !== b) return { ok: false, reason: 'not-stored', tiles: [] };
  const tiles = footprintTiles(b.type, rotation, ax, az);
  if (!turnsOf(b.type).includes(rotation)) return { ok: false, reason: 'turn', tiles };
  const buildable = buildableOf(base);
  if (!tiles.every(([x, z]) => buildable.has(key(x, z)))) return { ok: false, reason: 'off', tiles };
  const owner = occupancy(base);
  const standing = new Set(base.buildings.filter((x) => !x.stored).map((x) => x.slot));
  const displaced = new Set();
  for (const [x, z] of tiles) {
    const who = owner.get(key(x, z));
    if (!who) continue;
    if (who === 'network') {
      const tunnel = base.plan.tunnels.find((t) => t.tiles.some(([tx, tz]) => tx === x && tz === z));
      if (standing.has(tunnel.from) && standing.has(tunnel.to)) return { ok: false, reason: 'tunnel', tiles };
      continue; // a tunnel not built yet: laid again (or not) after the move
    }
    if (standing.has(who)) return { ok: false, reason: 'taken', tiles };
    displaced.add(who);
  }
  // The planned spots under it move to the nearest free room (the biggest first).
  const taken = new Set(tiles.map(([x, z]) => key(x, z)));
  for (const [k, who] of owner) if (who !== 'network' && !displaced.has(who)) taken.add(k);
  const moved = [];
  const list = [...displaced].map((sid) => slotOf(base, sid)).sort((p, q) => q.tiles.length - p.tiles.length);
  for (const slot of list) {
    const spot = nearestRoom(slot, buildable, taken);
    if (!spot) return { ok: false, reason: 'no-room', tiles, type: slot.type };
    for (const [x, z] of spot.tiles) taken.add(key(x, z));
    moved.push({ id: slot.id, ...spot });
  }
  return { ok: true, tiles, moved };
}

// The nearest free room for a planned spot (its type, its turns): a free tile
// around it if possible, else anywhere free.
function nearestRoom(slot, buildable, taken) {
  const from = centre(slot.tiles);
  let best = null;
  for (const k of buildable) {
    const [ax, az] = k.split(',').map(Number);
    for (const rotation of turnsOf(slot.type)) {
      const tiles = footprintTiles(slot.type, rotation, ax, az);
      if (!tiles.every(([x, z]) => buildable.has(key(x, z)) && !taken.has(key(x, z)))) continue;
      const own = new Set(tiles.map(([x, z]) => key(x, z)));
      const touching = tiles.some(([x, z]) => AROUND.some(([dx, dz]) => !own.has(key(x + dx, z + dz)) && taken.has(key(x + dx, z + dz))));
      const score = dist(centre(tiles), from) + (touching ? 3 : 0) + (rotation === slot.rotation ? 0 : 0.01);
      if (!best || score < best.score) best = { score, tiles, rotation };
    }
  }
  return best && { tiles: best.tiles, rotation: best.rotation };
}

// Every anchor where stored building `id` can go down turned `rotation`.
export function placeSpots(base, id, rotation) {
  const spots = [];
  for (const k of buildableOf(base)) {
    const anchor = k.split(',').map(Number);
    if (canPlace(base, id, anchor, rotation).ok) spots.push(anchor);
  }
  return spots;
}

// Puts stored building `id` down at `anchor`, turned `rotation` (see canPlace).
export function placeStored(base, id, anchor, rotation) {
  const check = canPlace(base, id, anchor, rotation);
  if (!check.ok) return check;
  const b = base.buildings.find((x) => x.id === id);
  const slot = slotOf(base, b.slot);
  Object.assign(slot, { tiles: check.tiles, rotation });
  delete slot.stored;
  for (const m of check.moved) Object.assign(slotOf(base, m.id), { tiles: m.tiles, rotation: m.rotation });
  for (const x of [b, ...ridersOf(base, b)]) delete x.stored;
  // Every solar panel faces the same way: the roofs follow the ground panel.
  if (b.type === 'solar-array') base.plan.solarTurn = rotation;
  relayout(base);
  return { ok: true, tiles: check.tiles, moved: check.moved };
}

// The pairs of the network (hub -> linked building), kept from the first plan.
function rememberLinks(base) {
  base.plan.links ??= base.plan.tunnels.map(({ from, to }) => ({ from, to }));
}

// The plan follows the buildings: tunnels, cables, lamp posts.
function relayout(base) {
  rememberLinks(base);
  const { plan } = base;
  const buildable = buildableOf(base);
  const active = plan.slots.filter((s) => !s.stored);
  const owner = new Map();
  for (const slot of active) for (const [x, z] of slot.tiles) owner.set(key(x, z), slot.id);
  const hub = plan.slots[0].stored ? null : plan.slots[0];

  // Tunnels: straight from the hub to each linked building, over free tiles
  // (1 to 3 of them); none if the way is not straight and free.
  plan.tunnels = [];
  plan.links.forEach((link, i) => {
    const from = slotOf(base, link.from);
    const to = slotOf(base, link.to);
    if (!hub || from.stored || to.stored) return;
    const [hx, hz] = from.tiles[0];
    const onTo = (x, z) => to.tiles.some(([tx, tz]) => tx === x && tz === z);
    for (const [dx, dz] of SIDES) {
      const way = [];
      for (let k = 1; k <= 4; k++) {
        const [x, z] = [hx + dx * k, hz + dz * k];
        if (onTo(x, z)) {
          if (way.length >= 1) {
            plan.tunnels.push({ id: `tunnel-${i + 1}`, from: link.from, to: link.to, tiles: way, axis: dx !== 0 ? 'x' : 'z' });
            for (const [wx, wz] of way) owner.set(key(wx, wz), 'network');
          }
          return;
        }
        if (!buildable.has(key(x, z)) || owner.has(key(x, z)) || k === 4) break;
        way.push([x, z]);
      }
    }
  });

  // Cables: the shortest way from each wired building to the hub, over free
  // tiles or under a tunnel.
  const under = new Set(plan.tunnels.flatMap((t) => t.tiles.map(([x, z]) => key(x, z))));
  const open = (x, z) => under.has(key(x, z)) || (buildable.has(key(x, z)) && !owner.has(key(x, z)));
  plan.wires = [];
  for (const slot of hub ? active.filter((s) => WIRED.includes(s.type)) : []) {
    const cable = route(slot.tiles, hub.tiles, open);
    if (cable) plan.wires.push({ id: `wire-${plan.wires.length + 1}`, from: slot.id, to: hub.id, tiles: cable });
  }

  // Lamp posts, around the hub (or what stands, if the hub is put aside).
  plan.lamps = active.length ? placeLamps(active, owner, buildable) : [];
}
