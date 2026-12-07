// Flying to the next planet, as a show: the crew boards the vehicle, it
// takes off, cruises (until the player lands), and a lander comes down on
// the new planet. Pure logic and timings (no three.js): game/controller.js
// runs the phases, render/flight.js draws them.
//
// Phases (seconds):
//   board    every crew member walks to the vehicle's pad and goes in
//            (boardingOf, boardingAt): as long as the last one takes
//   launch   FLIGHT.launch: the vehicle takes off, the island is left behind
//   cruise   on the way, as long as the player wants (the loop)
//   land     FLIGHT.land: separation, the lander comes down under its
//            parachute on the new island, the parachute folds away, its
//            glow fades
// Two ways of leaving (the vehicle's `launch` in engine/catalog.js):
//   'up'     rockets: straight up, the stars flowing down past them
//   'away'   dropships: they lift off, turn their back to us and fly away,
//            the stars streaming out from the middle
// Units: tiles ([x, z], a tile's middle is x + 0.5), seconds.

import { getBuildingType } from './catalog.js';
import { walkable, homeDoors, tilePath, tautWay } from './walk.js';

export const FLIGHT = {
  // Boarding: a brisk walk (tiles per second), a little faster if needed so
  // that the last one is in after `most` seconds; one crew member after the
  // other (`stagger` seconds apart).
  board: { pace: 0.9, most: 6, stagger: 0.3, least: 1.5 },
  launch: 7,
  land: 9,
};

// How the vehicle of type `type` leaves: 'up' or 'away'.
export const launchStyle = (type) => getBuildingType(type).launch ?? 'up';

const key = (x, z) => `${x},${z}`;
const lengthOf = (points) => points.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0), 0);
const round = (v) => Math.round(v * 1000) / 1000;

// The vehicle standing on the base (ready to go), and its pad's slot, or null.
export function vehicleOf(base) {
  const vehicle = base.buildings.find((b) => getBuildingType(b.type).kind === 'vehicle' && !b.stored);
  if (!vehicle) return null;
  const slot = base.plan.slots.find((s) => s.id === vehicle.slot);
  return slot ? { building: vehicle, slot, style: launchStyle(vehicle.type) } : null;
}

// The boarding of every crew member: [{ id, legs ([[x, z], ...] each: the
// first from where it is, the last to the pad's edge, where it goes in;
// two legs when it goes through home: in at a door, out at the door nearest
// the pad), length (all the legs), delay (seconds before it sets off), speed
// (tiles per second), fromHome (it comes out of a door first) }]. `where`:
// Map id -> [x, z] where each one is now (null: at home, inside). Over
// walkable tiles, pulled taut; one that nothing reaches walks straight.
export function boardingOf(base, where) {
  const ship = vehicleOf(base);
  if (!ship) return [];
  const open = walkable(base);
  const lamps = base.plan.lamps ?? [];
  const lampSet = new Set(lamps.map(([x, z]) => key(x, z)));
  const pad = ship.slot.tiles;
  const padKeys = new Set(pad.map(([x, z]) => key(x, z)));
  const centre = pad.reduce((c, [x, z]) => [c[0] + (x + 0.5) / pad.length, c[1] + (z + 0.5) / pad.length], [0, 0]);
  const half = Math.sqrt(pad.length) / 2;
  // Walkable tiles beside the pad (side by side): where they step onto it.
  const beside = [];
  for (const [x, z] of pad) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = key(x + dx, z + dz);
      if (open.has(k) && !padKeys.has(k) && !beside.some((t) => key(...t) === k)) beside.push([x + dx, z + dz]);
    }
  }
  // The pad's edge towards a tile beside it (where they go in).
  const edgeFrom = ([x, z]) => {
    const d = [x + 0.5 - centre[0], z + 0.5 - centre[1]];
    const l = Math.max(Math.abs(d[0]), Math.abs(d[1])) || 1;
    return [centre[0] + (d[0] / l) * (half - 0.1), centre[1] + (d[1] / l) * (half - 0.1)];
  };
  // The shortest walk from tile `from` to one of `targets`: tiles, or null.
  const shortest = (from, targets) => {
    let best = null;
    for (const t of targets) {
      const path = tilePath(open, lampSet, from, t);
      if (path && (!best || path.length < best.length)) best = path;
    }
    return best;
  };
  const wayOver = (tiles) => tautWay(open, lamps, tiles.map(([x, z]) => [x + 0.5, z + 0.5]));
  // The walkable tile to start from: where it stands, or the nearest round
  // it (at work on its building's edge, it steps off first).
  const startTileOf = ([x, z]) => {
    const t = [Math.floor(x), Math.floor(z)];
    if (open.has(key(...t))) return t;
    let near = null;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const c = [t[0] + dx, t[1] + dz];
        const d = Math.hypot(c[0] + 0.5 - x, c[1] + 0.5 - z);
        if (open.has(key(...c)) && (!near || d < near.d)) near = { c, d };
      }
    }
    return near?.c ?? null;
  };
  // Out of home: the door with the shortest walk to the pad.
  const doors = homeDoors(base, open);
  let padDoor = null;
  for (const door of doors) {
    const path = shortest(door.tile, beside);
    if (path && (!padDoor || path.length < padDoor.path.length)) padDoor = { door, path };
  }
  const fromDoor = padDoor ? [padDoor.door.at, ...wayOver(padDoor.path), edgeFrom(padDoor.path.at(-1))] : null;
  const plans = [];
  (base.crew ?? []).forEach((m, i) => {
    const now = where.get(m.id) ?? null;
    let legs = null;
    if (!now) {
      legs = fromDoor ? [fromDoor] : [[centre, centre]];
    } else {
      const tile = startTileOf(now);
      const direct = tile && shortest(tile, beside);
      if (direct) {
        legs = [[now, ...wayOver(direct), edgeFrom(direct.at(-1))]];
      } else {
        // Cut off from the pad (a tunnel between): home first, through it.
        const toDoor = tile && shortest(tile, doors.map((d) => d.tile));
        const door = toDoor && doors.find((d) => key(...d.tile) === key(...toDoor.at(-1)));
        if (door && fromDoor) legs = [[now, ...wayOver(toDoor), door.at], fromDoor];
      }
      // (Nothing reaches the pad: straight to it.)
      if (!legs) {
        const near = [...beside].sort((a, b) => Math.hypot(a[0] + 0.5 - now[0], a[1] + 0.5 - now[1]) - Math.hypot(b[0] + 0.5 - now[0], b[1] + 0.5 - now[1]))[0];
        legs = [[now, near ? edgeFrom(near) : centre]];
      }
    }
    legs = legs.map((leg) => leg.filter((p, k) => !k || Math.hypot(p[0] - leg[k - 1][0], p[1] - leg[k - 1][1]) > 1e-6).map(([x, z]) => [round(x), round(z)]));
    const length = round(legs.reduce((sum, leg) => sum + lengthOf(leg), 0));
    const delay = round(i * FLIGHT.board.stagger);
    const time = Math.max(0.5, FLIGHT.board.most - delay);
    const speed = round(Math.max(FLIGHT.board.pace, length / time));
    plans.push({ id: m.id, legs, length, delay, speed, fromHome: !now });
  });
  return plans;
}

// How long the boarding takes (seconds): the last one in.
export function boardingTime(plans) {
  return plans.reduce((most, p) => Math.max(most, p.delay + p.length / p.speed), FLIGHT.board.least);
}

// Where a crew member is `seconds` into the boarding (its plan `p`), as
// engine/life.js crewAt says it: { mode: 'walk' | 'stay' | 'home' (in: not
// seen), at, y, heading, what, door (0..1: coming out of a door, going in),
// walked, homeward, watch, lamp, unstuck }.
export function boardingAt(p, seconds) {
  const still = { y: 0, lamp: false, watch: false, homeward: false, unstuck: false };
  const inside = { ...still, mode: 'home', at: null, heading: 0, what: 'home', door: 0, walked: 0 };
  const d = (seconds - p.delay) * p.speed;
  if (d >= p.length) return inside;
  const first = p.legs[0];
  if (d <= 0) {
    // Not off yet: at home (inside), or where it stands, turned to its way.
    if (p.fromHome) return inside;
    const heading = first.length > 1 ? Math.atan2(first[1][0] - first[0][0], first[1][1] - first[0][1]) : 0;
    return { ...still, mode: 'stay', at: first[0], heading, what: 'look', door: 1, walked: 0 };
  }
  // The leg it is on; shrinking as it goes in at its end (a door, the
  // vehicle), growing as it comes out at its start (a door).
  let left = d;
  for (let i = 0; i < p.legs.length; i++) {
    const leg = p.legs[i];
    const len = lengthOf(leg);
    if (left <= len || i === p.legs.length - 1) {
      const { at, heading } = pointAlongLength(leg, left);
      const out = i > 0 || p.fromHome ? left / 0.12 : 1;
      const door = Math.max(0, Math.min(1, (len - left) / 0.15, out));
      return { ...still, mode: 'walk', at, heading, what: 'walk', door, walked: d };
    }
    left -= len;
  }
  return inside;
}

// The point `d` tiles along `points`, and the heading there.
function pointAlongLength(points, d) {
  let left = d;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1];
    const [bx, bz] = points[i];
    const len = Math.hypot(bx - ax, bz - az);
    if (left <= len || i === points.length - 1) {
      const k = len ? Math.min(1, left / len) : 0;
      return { at: [ax + (bx - ax) * k, az + (bz - az) * k], heading: Math.atan2(bx - ax, bz - az) };
    }
    left -= len;
  }
  return { at: points[0], heading: 0 };
}
