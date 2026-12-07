// The life of the crew: where each crew member works around its building,
// the night watch, gravity, and each crew member's day as a timeline.
// Pure logic (no three.js): render/crew.js draws it.
//
// - Work spots (spotsOf): close to the building the crew member looks after
//   (not the middle of a tile): just outside the visible body of the model
//   (BODY), on its side of the building; a couple of them, to move between.
//   Some buildings have more: on top (the water tank, the cargo stack: the
//   crew climbs up), on the small landing pad beside the rocket, inside the
//   farm's dome (reached through the tunnel that joins it to the habitat).
//   At a spot, the crew member faces its building.
// - The night watch (watchersOf, patrolOf): two or three crew members (free
//   crew first) walk round the base at night, a lamp in hand where it is dark
//   (not on the planets that are always in the day: Luna, Thalassa, Pyros), on a loop
//   from the habitat's door along the buildings, stopping now and then. Free
//   crew on the watch sleep by day.
// - Gravity (planets `gravity`, in g): how high and how long a jump lasts
//   (hopOf); below GAIT.hop, the crew walks in long slow hops.
// - A day (dayOf): a timeline of segments (hours): at home (inside: not
//   seen), walking (a way, engine/walk.js), staying at a spot, climbing; each
//   crew member at its own times and pace (calm, not all at once), the same
//   every day. crewAt(day, hour): where it is and what it does.
// Units: tiles ([x, z], a tile's middle is x + 0.5), heights in world units.

import { getBuildingType, footprintOf } from './catalog.js';
import { getPlanet } from './planets.js';
import { createRng, deriveSeed } from './rng.js';
import { DAY_SECONDS, lightAt } from './clock.js';
import { walkable, homeDoors, homeSlots, tilePath, tautWay, reachableTiles, pointAlong, WALK } from './walk.js';

const key = (x, z) => `${x},${z}`;
const round = (v) => Math.round(v * 1000) / 1000;
const lengthOf = (points) => points.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0), 0);
const hoursFor = (tiles, speed) => (tiles / speed) * (24 / DAY_SECONDS);

// --- Gravity -------------------------------------------------------------------------------

// World units per metre (an astronaut, 0.92 high, is about 1.8 m) and the
// Earth's gravity in world units per second squared.
export const EARTH_G = 9.8 * (0.92 / 1.8);
// A jump: the same push (world units per second) everywhere; a hop while
// walking, a smaller one. Below `hop` g, the crew walks in hops.
export const GAIT = { jump: 1.0, step: 0.5, hop: 0.45 };

// How high (world units) and how long (seconds) a jump with `push` lasts
// under `g` (in g).
export function hopOf(g, push = GAIT.jump) {
  const a = EARTH_G * g;
  return { height: (push * push) / (2 * a), time: (2 * push) / a };
}
export const gravityOf = (planetId) => getPlanet(planetId).gravity ?? 1;

// --- Work spots -------------------------------------------------------------------------------

// How far each model reaches from the middle of its tiles (tiles): the crew
// comes that close (plus GAP). The footprint's half by default.
export const BODY = {
  containers: 0.3, dish: 0.34, generator: 0.33, 'wind-turbine': 0.16, drill: 0.42, greenhouse: 0.36,
  'eco-module': 0.5, geothermal: 0.45, lander: 0.36, 'landing-pad': 0.48, 'water-tank': 0.5,
};
const GAP = 0.15; // between the model and the crew member (its body is about 0.12)
// Spots on or in a building (tiles from its middle; y: height, world units):
// `top`: climbed onto; `pad`: stepped up onto; `inside`: reached indoors.
const SPECIAL = {
  'water-tank': { kind: 'top', y: 1.05, spots: [[0.14, 0.08], [-0.08, -0.14]] },
  containers: { kind: 'top', y: 1.16, spots: [[0, 0]] },
  'landing-pad': { kind: 'pad', y: 0.5, spots: [[0.34, 0.12], [0.12, 0.34]] },
  farm: { kind: 'inside', y: 0, spots: [[0.42, 0.28], [-0.3, 0.42], [0.36, -0.4], [-0.4, -0.3]] },
};
export const CLIMB = { time: 0.9 }; // seconds to climb up or down

const centreOfTiles = (tiles) => tiles.reduce((a, [x, z]) => [a[0] + (x + 0.5) / tiles.length, a[1] + (z + 0.5) / tiles.length], [0, 0]);
const slotOf = (base, id) => base.plan.slots.find((s) => s.id === id);

// The tunnel joining `slot` to the habitat, if it stands (both ends built).
function tunnelTo(base, slot) {
  const standing = new Set(base.buildings.filter((b) => !b.stored).map((b) => b.slot));
  return base.plan.tunnels.find((t) => t.to === slot.id && standing.has(t.from) && standing.has(t.to)) ?? null;
}

// The spots of crew member `member` at its station: [{ at: [x, z], y, kind:
// 'ground' | 'top' | 'pad' | 'inside', face: heading (three.js rotation.y,
// looking at its building) }], the first where it arrives. Ground spots on
// its tile or its building's, clear of the lamp posts; the building's own
// spots when it has some.
export function spotsOf(base, member, open = walkable(base)) {
  const slot = slotOf(base, member.station);
  const post = [member.tile[0] + 0.5 + member.off[0], member.tile[1] + 0.5 + member.off[1]];
  if (!slot) return [{ at: post, y: 0, kind: 'ground', face: member.turn }];
  const type = slot.type;
  const c = centreOfTiles(slot.tiles);
  const [w, d] = footprintOf(type, slot.rotation);
  const half = [BODY[type] ?? w / 2, BODY[type] ?? d / 2];
  const own = new Set(slot.tiles.map(([x, z]) => key(x, z)));
  const lamps = base.plan.lamps ?? [];
  const faceTo = (p) => Math.atan2(c[0] - p[0], c[1] - p[1]);
  const ok = (p) => {
    const k = key(Math.floor(p[0]), Math.floor(p[1]));
    return (open.has(k) || own.has(k)) && lamps.every(([lx, lz]) => Math.hypot(p[0] - lx, p[1] - lz) >= WALK.lamp);
  };
  // The nearest point of the model's body to the crew member's tile, and
  // from there a step out towards it.
  const a = [member.tile[0] + 0.5, member.tile[1] + 0.5];
  const edge = [Math.max(c[0] - half[0], Math.min(c[0] + half[0], a[0])), Math.max(c[1] - half[1], Math.min(c[1] + half[1], a[1]))];
  const out = [a[0] - edge[0], a[1] - edge[1]];
  const len = Math.hypot(...out) || 1;
  const first = [edge[0] + (out[0] / len) * GAP, edge[1] + (out[1] / len) * GAP];
  const spots = [];
  const add = (p, y = 0, kind = 'ground') => spots.push({ at: p.map(round), y, kind, face: round(faceTo(p)) });
  add(ok(first) ? first : post);
  // A little to either side, round the building: each with its way round
  // from the first spot (`via`: points just outside the body, all on free
  // ground or the building's own tiles).
  const rim = (angle) => {
    const dir = [Math.cos(angle), Math.sin(angle)];
    const t = Math.min(Math.abs(dir[0]) > 1e-9 ? half[0] / Math.abs(dir[0]) : Infinity, Math.abs(dir[1]) > 1e-9 ? half[1] / Math.abs(dir[1]) : Infinity);
    return [c[0] + dir[0] * t + dir[0] * GAP, c[1] + dir[1] * t + dir[1] * GAP];
  };
  const a0 = Math.atan2(first[1] - c[1], first[0] - c[0]);
  for (const turn of [0.55, -0.55]) {
    const via = Array.from({ length: 5 }, (_, i) => rim(a0 + (turn * (i + 1)) / 5));
    const q = via.at(-1);
    if (ok(first) && via.every(ok) && spots.every((sp) => Math.hypot(sp.at[0] - q[0], sp.at[1] - q[1]) > 0.18)) {
      add(q);
      spots.at(-1).via = [spots[0].at, ...via.map((p) => p.map(round))];
    }
  }
  // On or in the building.
  const special = SPECIAL[type];
  if (special && (special.kind !== 'inside' || tunnelTo(base, slot))) {
    for (const [dx, dz] of special.spots) {
      const p = [c[0] + dx, c[1] + dz];
      // (Inside the dome: facing the crops in the middle; on top: the way out.)
      spots.push({ at: p.map(round), y: special.y, kind: special.kind, face: round(special.kind === 'inside' ? Math.atan2(-dx, -dz) : special.kind === 'top' ? Math.atan2(dx, dz) : faceTo(p)) });
    }
  }
  // Inside the farm: it comes in through the tunnel, works among the crops.
  if (special?.kind === 'inside' && tunnelTo(base, slot)) return spots.filter((s) => s.kind === 'inside');
  return spots;
}

// Where the tunnel opens into a building (tiles): the crew comes out there.
function tunnelMouth(base, slot) {
  const t = tunnelTo(base, slot);
  const c = centreOfTiles(slot.tiles);
  const last = t.tiles.at(-1);
  const dir = [last[0] + 0.5 - c[0], last[1] + 0.5 - c[1]];
  const l = Math.hypot(...dir) || 1;
  return [c[0] + (dir[0] / l) * 0.62, c[1] + (dir[1] / l) * 0.62];
}

// --- The night watch -----------------------------------------------------------------------------

// Who walks round the base at night: two (three from six crew members),
// free crew first (they sleep by day), then the others in their order.
export function watchersOf(base) {
  const crew = base.crew ?? [];
  const n = Math.min(crew.length, crew.length >= 6 ? 3 : 2);
  const free = crew.filter((m) => m.role === 'free');
  const others = crew.filter((m) => m.role !== 'free');
  return [...free, ...others].slice(0, n).map((m) => m.id);
}

// The watch's loop: from a door of the habitat, along the buildings near it
// (free tiles next to them, reached on foot, within PATROL.reach tiles),
// round the base and back to the door: { door, points ([[x, z], ...]: a
// closed way), length } or null.
export const PATROL = { reach: 3.5 };
export function patrolOf(base, open = walkable(base)) {
  const doors = homeDoors(base, open);
  const heart = homeSlots(base)[0];
  const reach = reachableTiles(base, open);
  if (!heart || !reach) return null;
  const door = doors.filter((d) => d.slot === heart.id).sort((a, b) => (b.tile[0] + b.tile[1]) - (a.tile[0] + a.tile[1]) || key(...a.tile).localeCompare(key(...b.tile)))[0] ?? doors[0];
  if (!door) return null;
  const lamps = base.plan.lamps ?? [];
  const lampSet = new Set(lamps.map(([x, z]) => key(x, z)));
  // Tiles next to a building that stands, reached on foot: the way round.
  const standing = new Set(base.buildings.filter((b) => !b.stored).map((b) => b.slot));
  const near = new Set();
  const hub = centreOfTiles(heart.tiles);
  for (const s of base.plan.slots) {
    // (Round the heart of the base: the buildings near the habitat, a lap a few minutes long.)
    if (!standing.has(s.id) || Math.hypot(...centreOfTiles(s.tiles).map((v, i) => v - hub[i])) > PATROL.reach) continue;
    for (const [x, z] of s.tiles) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (reach.has(key(x + dx, z + dz))) near.add(key(x + dx, z + dz));
  }
  const all = [...near].map((k) => k.split(',').map(Number));
  const c = all.reduce((s, [x, z]) => [s[0] + (x + 0.5) / all.length, s[1] + (z + 0.5) / all.length], [0, 0]);
  const angle = ([x, z]) => Math.atan2(z + 0.5 - c[1], x + 0.5 - c[0]);
  const start = angle(door.tile);
  // Round the base from the door: about eight stops, in the order of their angle.
  const sorted = all.filter((t) => key(...t) !== key(...door.tile))
    .map((t) => ({ t, a: (((angle(t) - start) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) }))
    .sort((p, q) => p.a - q.a || key(...p.t).localeCompare(key(...q.t)));
  const stops = [];
  const want = Math.min(8, sorted.length);
  for (let i = 0; i < want; i++) stops.push(sorted[Math.floor((i * sorted.length) / want)].t);
  const tiles = [door.tile];
  for (const stop of [...stops, door.tile]) {
    const leg = tilePath(open, lampSet, tiles.at(-1), stop);
    if (leg) tiles.push(...leg.slice(1));
  }
  if (tiles.length < 3) return null;
  const middles = tiles.map(([x, z]) => [x + 0.5, z + 0.5]);
  // Pulled taut stretch by stretch (every 6 tiles), so the loop keeps its way round.
  const points = [door.at];
  for (let i = 0; i < middles.length - 1; i += 6) {
    const part = tautWay(open, lamps, middles.slice(i, Math.min(middles.length, i + 7)));
    points.push(...(points.length > 1 ? part.slice(1) : part));
  }
  points.push(door.at);
  const loop = points.map(([x, z]) => [round(x), round(z)]);
  return { door, tiles, points: loop, length: round(lengthOf(loop)) };
}

// --- A day -----------------------------------------------------------------------------------------

// The working day (hours): leaving home, leaving work, how spread those
// times are; a stay at a spot (hours); the watch's hours; walking paces
// (tiles per second); how far to the right of a way a walker keeps (tiles).
export const SHIFT = { out: 6, back: 17.5, spread: 2, stay: [1, 2.6], watchOut: 20, watchBack: 28.5, watchSpread: 0.8 };
export const PACE = { walk: 0.38, spread: 0.3, move: 0.25, watch: 0.28, lane: 0.07 };

// Segments (hours, `from` and `to`): { kind: 'walk', points, length, door
// ('start', 'end', 'both', or none: where it goes in or out), watch (on the
// night watch: a lamp in hand where it is dark), move (a
// few steps round its building, from a spot to another), y (on a top) } |
// { kind: 'stay', spot, what: 'work' | 'look' } | { kind: 'climb', start:
// spot, end: spot }. Between them, at home.
function segmentsFor(list, start) {
  let t = start;
  return list.map((s) => {
    const seg = { ...s, from: t, to: t + s.hours };
    t += s.hours;
    return seg;
  });
}

// The day of crew member `member` (ways: engine/walk.js crewWays; `patrol`:
// patrolOf, `watch`: the ids of the watchers): { id, segments, unstuck,
// spots, speed }.
export function dayOf(base, member, { ways, patrol = null, watch = [], open = walkable(base) } = {}) {
  const rng = createRng(deriveSeed(base.seed, `day-${member.id}`));
  const speed = PACE.walk * (1 - PACE.spread / 2 + rng.next() * PACE.spread);
  const out = SHIFT.out + rng.next() * SHIFT.spread;
  const back = SHIFT.back + rng.next() * SHIFT.spread;
  const spots = spotsOf(base, member, open);
  const way = ways.get(member.id) ?? null;
  const slot = slotOf(base, member.station);
  const inside = spots[0].kind === 'inside';
  const watcher = watch.includes(member.id) && patrol;
  const sleepsByDay = watcher && member.role === 'free';
  const segs = [];
  const walkTo = (points, extra = {}) => {
    const length = lengthOf(points);
    return { kind: 'walk', points: points.map(([x, z]) => [round(x), round(z)]), length: round(length), hours: hoursFor(length, speed), ...extra };
  };
  // The working day.
  let unstuck = false;
  if (!sleepsByDay) {
    const arrive = [];
    let start = spots[0];
    if (inside) {
      // In through the tunnel: out of its mouth, to the first spot.
      arrive.push(walkTo([tunnelMouth(base, slot), spots[0].at], { door: 'start' }));
    } else if (way) {
      arrive.push(walkTo([...way.points, spots[0].at], { door: 'start' }));
    } else {
      unstuck = true;
      start = { ...spots[0] };
    }
    // At work: a stay at a spot, then to another one (walking, or climbing
    // up or down), until it is time to go home.
    const work = [];
    let at = start;
    let t = out + arrive.reduce((h, s) => h + s.hours, 0);
    const order = spots.length > 1 ? spots : [spots[0]];
    let i = 0;
    const ground = spots.find((s) => s.kind === 'ground') ?? spots[0];
    while (t < back) {
      const stay = Math.min(back - t, SHIFT.stay[0] + rng.next() * (SHIFT.stay[1] - SHIFT.stay[0]));
      work.push({ kind: 'stay', spot: at, what: 'work', hours: stay });
      t += stay;
      if (t >= back || order.length < 2) continue;
      i = (i + 1 + Math.floor(rng.next() * (order.length - 1))) % order.length;
      const next = order[i];
      const moves = moveBetween(at, next, ground, speed * (PACE.move / PACE.walk));
      for (const m of moves) { work.push(m); t += m.hours; }
      at = next;
    }
    // Home: down from the top first, back to the way's end, the way back.
    const leave = [];
    if (at.kind === 'top' || at.kind === 'pad') { leave.push(...moveBetween(at, ground, ground, speed)); at = ground; }
    if (inside) leave.push(walkTo([at.at, tunnelMouth(base, slot)], { door: 'end' }));
    else if (way) leave.push(walkTo([at.at, ...[...way.points].reverse()], { door: 'end' }));
    segs.push(...segmentsFor(unstuck ? work : [...arrive, ...work, ...leave], unstuck ? out : out));
  }
  // The night watch: out along the loop, laps with stops, back home at dawn.
  if (watcher) {
    const wr = createRng(deriveSeed(base.seed, `watch-${member.id}`));
    // (Once home from work, if it works by day.)
    const dayEnd = segs.reduce((end, sg) => Math.max(end, sg.to), 0);
    const goOut = Math.max(SHIFT.watchOut + wr.next() * SHIFT.watchSpread, dayEnd + 0.2);
    const comeBack = SHIFT.watchBack + wr.next() * SHIFT.watchSpread;
    const reverse = watch.indexOf(member.id) % 2 === 1;
    const loop = reverse ? [...patrol.points].reverse() : patrol.points;
    const pace = PACE.watch * (0.9 + wr.next() * 0.2);
    const list = [];
    let t = goOut;
    // Home before dawn, and before its day at work if it has one.
    const home = Math.min(comeBack, sleepsByDay ? Infinity : out + 24 - 0.25);
    const returnHours = (left) => hoursFor(Math.min(left, patrol.length - left), speed);
    let left = 0;
    // Laps (from the door round to the door), in stretches of 2 to 4 tiles
    // with a stop after each (looking round, the lamp up), while there is
    // time to get home.
    for (;;) {
      const step = Math.min(patrol.length - left, 2 + wr.next() * 2);
      const stop = 0.25 + wr.next() * 0.5;
      const after = (left + step) % patrol.length < 1e-6 ? 0 : (left + step) % patrol.length;
      // (Only if, after this stretch and its stop, it can still be home in time.)
      if (t + hoursFor(step, pace) + stop + returnHours(after) >= home) break;
      const part = slice(loop, left, left + step);
      const seg = { kind: 'walk', points: part, length: round(lengthOf(part)), hours: hoursFor(lengthOf(part), pace), watch: true };
      list.push(seg);
      t += seg.hours;
      left = after;
      const end = part.at(-1);
      const before = part.at(-2) ?? end;
      list.push({ kind: 'stay', spot: { at: end, y: 0, kind: 'ground', face: round(Math.atan2(end[0] - before[0], end[1] - before[1]) + (wr.next() - 0.5) * 2) }, what: 'look', watch: true, hours: stop });
      t += stop;
    }
    // Home the shorter way round the loop, at its walking pace.
    if (left > 0) {
      const forward = patrol.length - left <= left;
      const part = forward ? slice(loop, left, patrol.length) : slice(loop, 0, left).reverse();
      list.push({ kind: 'walk', points: part, length: round(lengthOf(part)), hours: hoursFor(lengthOf(part), speed), watch: true });
    } else if (list.at(-1)?.kind === 'stay') list.pop();
    // Out of the door at the start of the night, in at the end.
    if (list.length) {
      list[0].door = 'start';
      list.at(-1).door = list.at(-1).door ? 'both' : 'end';
      segs.push(...segmentsFor(list, goOut));
    }
  }
  segs.sort((a, b) => a.from - b.from);
  return { id: member.id, role: member.role, planet: base.island.planet, segments: segs, unstuck, spots, speed: round(speed), watcher: !!watcher };
}

// The piece of a polyline between lengths a and b (tiles).
function slice(points, a, b) {
  const out = [pointAlong(points, a / lengthOf(points)).at];
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    walked += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    if (walked > a + 1e-9 && walked < b - 1e-9) out.push(points[i]);
  }
  out.push(pointAlong(points, b / lengthOf(points)).at);
  return out.map(([x, z]) => [round(x), round(z)]);
}

// From a spot to another: a few steps round the building (along the spots'
// ways round), or a climb up (from the ground spot beside it) or down.
function moveBetween(a, b, ground, speed) {
  // (`move`: a few steps round its building, close to it: back along a's
  // way round to the first spot, then out along b's; a straight line on a
  // top or inside.)
  const route = (p, q) => {
    if (p.kind !== 'ground' || q.kind !== 'ground') return [p.at, q.at];
    const back = p.via ? [...p.via].reverse() : [p.at];
    const out = q.via ?? [q.at];
    const list = [...back, ...out];
    return list.filter((pt, i) => !i || pt.join() !== list[i - 1].join());
  };
  const walk = (p, q) => {
    const points = route(p, q);
    const length = lengthOf(points);
    return { kind: 'walk', move: true, points, length: round(length), hours: hoursFor(Math.max(0.05, length), speed) };
  };
  const climb = (p, q) => ({ kind: 'climb', start: p, end: q, hours: (CLIMB.time * 24) / DAY_SECONDS });
  // Climbing: straight up (or down) at the edge, above the ground spot; on
  // top, a few steps to the spot.
  const edge = (top) => {
    const d = [top.at[0] - ground.at[0], top.at[1] - ground.at[1]];
    const l = Math.hypot(...d) || 1;
    const k = Math.min(l, GAP + 0.08) / l;
    return { at: [round(ground.at[0] + d[0] * k), round(ground.at[1] + d[1] * k)], y: top.y, kind: top.kind, face: top.face };
  };
  const onTop = (p, q) => ({ ...walk(p, q), y: p.y });
  const up = (s) => s.kind === 'top' || s.kind === 'pad';
  const list = [];
  if (up(a) && up(b)) list.push(onTop(a, b));
  else if (up(a)) {
    const e = edge(a);
    list.push(onTop(a, e), climb(e, ground));
    if (ground !== b) list.push(walk(ground, b));
  } else if (up(b)) {
    const e = edge(b);
    if (a !== ground) list.push(walk(a, ground));
    list.push(climb(ground, e), onTop(e, b));
  } else list.push(walk(a, b));
  return list;
}

// Is it dark on `planetId` at `hour` (less than half daylight: engine/clock.js)?
// Never on the planets that are always in the day, always on Aurora.
export const isDark = (planetId, hour) => lightAt(planetId, hour).daylight < 0.5;

// Where the crew member of `day` is at `hour`: { mode: 'home' (inside: not
// seen) | 'walk' | 'stay' | 'climb', at: [x, z] (tiles), y (world units),
// heading (three.js rotation.y), what ('work', 'look'), lamp (its lamp
// lit: on the night watch, in the dark only, see isDark), door (0..1: coming out of or going into a door), walked (tiles
// since the start of the walk), homeward (on its way home: the walk ends at
// a door), unstuck }.
export function crewAt(day, hour) {
  const h = ((hour % 24) + 24) % 24;
  // The watch's lamp is lit only in the dark (never where it is always day).
  const lit = (seg) => !!seg.watch && isDark(day.planet, h);
  for (const seg of day.segments) {
    for (const hh of [h, h + 24]) {
      if (hh < seg.from || hh >= seg.to) continue;
      const k = seg.to > seg.from ? (hh - seg.from) / (seg.to - seg.from) : 1;
      if (seg.kind === 'stay') return { mode: 'stay', at: seg.spot.at, y: seg.spot.y, heading: seg.spot.face, what: seg.what, lamp: lit(seg), watch: !!seg.watch, door: 1, walked: 0, homeward: false, unstuck: day.unstuck };
      if (seg.kind === 'climb') {
        const { start, end } = seg;
        return { mode: 'climb', at: [start.at[0] + (end.at[0] - start.at[0]) * k, start.at[1] + (end.at[1] - start.at[1]) * k], y: start.y + (end.y - start.y) * (k * k * (3 - 2 * k)), heading: (start.y < end.y ? end : start).face, what: 'climb', lamp: false, watch: false, door: 1, walked: 0, homeward: false, unstuck: day.unstuck, climb: k };
      }
      const { at, heading } = pointAlong(seg.points, k);
      // Walkers keep a little to the right of their way (two crossing pass
      // side by side): right of where the way goes over the next and last
      // 0.2 tile (it turns smoothly round a corner).
      const d = k * seg.length;
      const near = (e) => pointAlong(seg.points, seg.length ? Math.max(0, Math.min(1, (d + e) / seg.length)) : 0).at;
      const [p0, p1] = [near(-0.2), near(0.2)];
      const dl = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
      const right = [-(p1[1] - p0[1]) / dl, (p1[0] - p0[0]) / dl];
      const fromDoor = seg.door === 'start' || seg.door === 'both' ? d : Infinity;
      const toDoor = seg.door === 'end' || seg.door === 'both' ? seg.length - d : Infinity;
      const door = Math.min(1, Math.min(fromDoor, toDoor) / 0.12);
      // (None at both ends, none where the way turns back on itself.)
      const lane = PACE.lane * Math.min(1, Math.min(d, seg.length - d) / 0.3) * Math.min(1, (dl / 0.4) ** 2);
      return { mode: 'walk', at: [at[0] + right[0] * lane, at[1] + right[1] * lane], y: seg.y ?? 0, heading, what: 'walk', lamp: lit(seg), watch: !!seg.watch, door, walked: d, homeward: seg.door === 'end', unstuck: day.unstuck };
    }
  }
  return { mode: 'home', at: null, y: 0, heading: 0, what: 'home', lamp: false, watch: false, door: 0, walked: 0, homeward: false, unstuck: day.unstuck };
}

// Everybody's day on `base`: Map id -> day (and the ways, the watch's loop).
export function crewDays(base, ways) {
  const open = walkable(base);
  const patrol = patrolOf(base, open);
  const watch = patrol ? watchersOf(base) : [];
  const days = new Map();
  for (const m of base.crew ?? []) days.set(m.id, dayOf(base, m, { ways, patrol, watch, open }));
  return { days, patrol, watch };
}
