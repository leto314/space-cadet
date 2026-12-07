// Walking: where the crew can walk, the way from home to each post, the
// trails those ways leave on the ground. Pure logic (no three.js):
// render/crew.js and render/trails.js draw it; the crew's day along the
// ways is engine/life.js.
//
// - Walkable: the free tiles (buildable, no building built or planned, no
//   tunnel: the same tiles the crew stands on, engine/crew.js).
// - Home: the heart of the base (the hub once it stands, else the start
//   building: the lander, the base module on Terra) and the modules joined
//   to it by a tunnel (indoors, the crew goes from one to the other). A door:
//   a walkable tile beside one of them.
// - A way (crewWays): from the heart of home (a door of the habitat, the
//   one nearest to the post, in front when it can; a module joined to it
//   when the habitat's doors reach no way there) to the post, over walkable tiles
//   (side by side, or diagonally when both tiles beside the step are
//   walkable, never across a lamp post's corner), then pulled taut where it
//   stays clear: at least MARGIN from anything that is not walkable and from
//   the lamp posts. A post no door can reach (the player walled it in): no
//   way, the crew member pops out at home and in at the post ("unstuck").
// - Trails (trailsOf): the ways merged into one network from the doors
//   (a shared stretch drawn once), shown on the ground.
// (The crew's day along these ways: engine/life.js.)
// Units: tiles ([x, z]: tile x spans x to x + 1; a tile's middle is x + 0.5).

import { getBuildingType } from './catalog.js';

const key = (x, z) => `${x},${z}`;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONALS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

// How far a way keeps from what is not walkable (tiles), from a lamp post.
export const WALK = { margin: 0.22, lamp: 0.28 };
// How many tiles of walk round the habitat are worth it before taking the
// tunnels to another module's door.
const DETOUR = 4;

// The walkable tiles: Set of "x,z".
export function walkable(base) {
  const taken = new Set();
  for (const s of base.plan.slots) if (!s.stored) for (const [x, z] of s.tiles) taken.add(key(x, z));
  for (const t of base.plan.tunnels) for (const [x, z] of t.tiles) taken.add(key(x, z));
  const set = new Set();
  for (const c of base.island.cells) if (c.buildable && !taken.has(key(c.x, c.z))) set.add(key(c.x, c.z));
  return set;
}

// Lamp posts standing on the base (tile corners [x, z]): the plan's, where
// a building stands next to them (engine/sitePlan.js litLamps decides which
// shine; every one may stand, a way keeps clear of all of them).
const lampsOf = (base) => base.plan.lamps ?? [];

// Home: the slots the crew lives in (see above), standing buildings only.
export function homeSlots(base) {
  const standing = new Set(base.buildings.filter((b) => !b.stored).map((b) => b.slot));
  const hub = base.plan.slots[0];
  const start = base.plan.slots.find((s) => s.id === base.buildings[0]?.slot);
  const heart = standing.has(hub.id) ? hub : start && standing.has(start.id) ? start : null;
  if (!heart) return [];
  const list = [heart];
  // Modules joined to the heart by a tunnel (both ends stand).
  for (const t of base.plan.tunnels) {
    if (t.from !== heart.id || !standing.has(t.to)) continue;
    const to = base.plan.slots.find((s) => s.id === t.to);
    if (to && getBuildingType(to.type).joins) list.push(to);
  }
  return list;
}

// The doors of home: walkable tiles beside a home slot, [{ tile, slot, at }]
// (`at`: the middle of the edge between the home tile and the door tile,
// where the crew comes out).
export function homeDoors(base, open = walkable(base)) {
  const doors = [];
  const seen = new Set();
  for (const slot of homeSlots(base)) {
    for (const [x, z] of slot.tiles) {
      for (const [dx, dz] of SIDES) {
        const k = key(x + dx, z + dz);
        if (!open.has(k) || seen.has(`${slot.id}|${k}`)) continue;
        seen.add(`${slot.id}|${k}`);
        doors.push({ tile: [x + dx, z + dz], slot: slot.id, at: [x + 0.5 + dx * 0.5, z + 0.5 + dz * 0.5] });
      }
    }
  }
  return doors;
}

// The walkable tiles reached on foot from home (from its doors), or null
// when nobody is home yet: Set of "x,z" (side by side steps: diagonal steps
// join no more tiles).
export function reachableTiles(base, open = walkable(base)) {
  const doors = homeDoors(base, open);
  if (!doors.length) return null;
  const reach = new Set(doors.map((d) => key(...d.tile)));
  const queue = [...reach];
  while (queue.length) {
    const [x, z] = queue.pop().split(',').map(Number);
    for (const [dx, dz] of SIDES) {
      const k = key(x + dx, z + dz);
      if (open.has(k) && !reach.has(k)) { reach.add(k); queue.push(k); }
    }
  }
  return reach;
}

// Can one step from a to b be walked (b next to a, or diagonal with both
// tiles beside the step walkable, and no lamp post on the corner crossed)?
function stepOk(open, lamps, [x, z], [dx, dz]) {
  if (!open.has(key(x + dx, z + dz))) return false;
  if (dx === 0 || dz === 0) return true;
  if (!open.has(key(x + dx, z)) || !open.has(key(x, z + dz))) return false;
  const corner = [x + (dx > 0 ? 1 : 0), z + (dz > 0 ? 1 : 0)];
  return !lamps.has(key(...corner));
}

// Shortest walk (tile list) from `from` to `to` over the walkable tiles,
// or null. Ties broken the same way every time.
export function tilePath(open, lamps, from, to) {
  const start = key(...from);
  const goal = key(...to);
  if (!open.has(start) || !open.has(goal)) return null;
  const dist = new Map([[start, 0]]);
  const back = new Map();
  const queue = [[0, from]];
  while (queue.length) {
    // (Small graphs: a sorted pick is enough.)
    let best = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i][0] < queue[best][0] || (queue[i][0] === queue[best][0] && key(...queue[i][1]) < key(...queue[best][1]))) best = i;
    const [d, at] = queue.splice(best, 1)[0];
    const k = key(...at);
    if (d > dist.get(k)) continue;
    if (k === goal) break;
    for (const step of [...SIDES, ...DIAGONALS]) {
      if (!stepOk(open, lamps, at, step)) continue;
      const next = [at[0] + step[0], at[1] + step[1]];
      const nd = d + (step[0] && step[1] ? Math.SQRT2 : 1);
      const nk = key(...next);
      if (nd < (dist.get(nk) ?? Infinity) - 1e-9) {
        dist.set(nk, nd);
        back.set(nk, k);
        queue.push([nd, next]);
      }
    }
  }
  if (!dist.has(goal)) return null;
  const path = [];
  for (let k = goal; k; k = back.get(k)) path.unshift(k.split(',').map(Number));
  return path;
}

// Is the point (x, z) clear: on a walkable tile, at least `margin` from any
// tile that is not walkable, at least WALK.lamp from a lamp post?
export function clearAt(open, lampList, x, z, margin = WALK.margin) {
  const tx = Math.floor(x);
  const tz = Math.floor(z);
  if (!open.has(key(tx, tz))) return false;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      if (open.has(key(tx + dx, tz + dz))) continue;
      // Distance from the point to that tile's square.
      const ex = Math.max(tx + dx - x, 0, x - (tx + dx + 1));
      const ez = Math.max(tz + dz - z, 0, z - (tz + dz + 1));
      if (Math.hypot(ex, ez) < margin) return false;
    }
  }
  return lampList.every(([lx, lz]) => Math.hypot(x - lx, z - lz) >= WALK.lamp);
}

// Is the straight line from a to b clear all along (samples every 0.05 tile)?
function lineClear(open, lampList, a, b) {
  const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.05));
  for (let k = 0; k <= steps; k++) {
    if (!clearAt(open, lampList, a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps)) return false;
  }
  return true;
}

// The way through `tiles` (their middles), pulled taut where it stays
// clear: a staircase becomes a diagonal, a dog-leg a straight run.
export function tautWay(open, lampList, points) {
  const way = [points[0]];
  let i = 0;
  while (i < points.length - 1) {
    let j = points.length - 1;
    while (j > i + 1 && !lineClear(open, lampList, points[i], points[j])) j--;
    way.push(points[j]);
    i = j;
  }
  return way;
}

const round = (v) => Math.round(v * 1000) / 1000;
const lengthOf = (points) => points.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0), 0);

// The way of each crew member, from home to its post: Map id -> { door,
// tiles, points ([[x, z], ...] from the door's edge to the post), length }
// or null (no door reaches its post: unstuck).
export function crewWays(base) {
  const open = walkable(base);
  const lampList = lampsOf(base);
  const lamps = new Set(lampList.map(([x, z]) => key(x, z)));
  const doors = homeDoors(base, open);
  const heart = homeSlots(base)[0]?.id;
  const ways = new Map();
  for (const m of base.crew ?? []) {
    const post = [m.tile[0] + 0.5 + m.off[0], m.tile[1] + 0.5 + m.off[1]];
    // The doors, nearest to the post first, those in front (towards the
    // viewer: bigger x + z) a little before.
    const order = doors
      .map((d) => ({ d, score: Math.hypot(d.tile[0] - m.tile[0], d.tile[1] - m.tile[1]) - 0.3 * (d.tile[0] + d.tile[1] - m.tile[0] - m.tile[1] > 0 ? 1 : 0) }))
      .sort((a, b) => a.score - b.score || key(...a.d.tile).localeCompare(key(...b.d.tile)));
    // From the heart of home (the habitat's doors) if it can, else from a
    // module joined to it (through the tunnels): the trails lead from home.
    // (Through another module only when it saves a long walk round.)
    const best = (list) => {
      let found = null;
      for (const { d } of list) {
        const tiles = tilePath(open, lamps, d.tile, m.tile);
        if (tiles && (!found || tiles.length < found.tiles.length)) found = { door: d, tiles };
      }
      return found;
    };
    const fromHeart = best(order.filter(({ d }) => d.slot === heart));
    const fromOther = best(order.filter(({ d }) => d.slot !== heart));
    const found = fromHeart && !(fromOther && fromOther.tiles.length + DETOUR < fromHeart.tiles.length) ? fromHeart : fromOther;
    if (!found) { ways.set(m.id, null); continue; }
    const middles = found.tiles.map(([x, z]) => [x + 0.5, z + 0.5]);
    middles[middles.length - 1] = post;
    const taut = tautWay(open, lampList, middles);
    const points = [found.door.at, ...taut].map(([x, z]) => [round(x), round(z)]);
    ways.set(m.id, { door: found.door, tiles: found.tiles, points, length: round(lengthOf(points)) });
  }
  return ways;
}

// The trails on the ground: every way, merged where they share tiles (a
// tree from each door, each stretch drawn once), each stretch pulled taut.
// [{ points: [[x, z], ...] }] (tiles; the first point of a stretch from a
// door is the door's edge).
export function trailsOf(base, ways = crewWays(base)) {
  const open = walkable(base);
  const lampList = lampsOf(base);
  // Steps used (tile -> next tiles), from each door outwards.
  const next = new Map();
  const starts = new Map();
  for (const way of ways.values()) {
    if (!way) continue;
    const first = key(...way.door.tile);
    starts.set(first, way.door.at);
    for (let i = 0; i < way.tiles.length - 1; i++) {
      const a = key(...way.tiles[i]);
      const b = key(...way.tiles[i + 1]);
      if (!next.has(a)) next.set(a, new Set());
      next.get(a).add(b);
    }
  }
  const middle = (k) => k.split(',').map((v) => Number(v) + 0.5);
  const trails = [];
  const done = new Set();
  // Walk each branch from a door: a stretch ends where the way forks or stops.
  const follow = (from, head) => {
    let points = [head, middle(from)];
    let at = from;
    for (;;) {
      const outs = [...(next.get(at) ?? [])].sort();
      if (outs.length !== 1 || done.has(`${at}>${outs[0]}`)) {
        if (points.length >= 2) trails.push({ points: tautWay(open, lampList, points.slice(1)).length ? [points[0], ...tautWay(open, lampList, points.slice(1))] : points });
        for (const o of outs) {
          if (done.has(`${at}>${o}`)) continue;
          done.add(`${at}>${o}`);
          follow(o, middle(at));
        }
        return;
      }
      done.add(`${at}>${outs[0]}`);
      at = outs[0];
      points.push(middle(at));
    }
  };
  for (const [first, at] of [...starts].sort()) follow(first, at);
  return trails.map((t) => ({ points: t.points.map(([x, z]) => [round(x), round(z)]) })).filter((t) => lengthOf(t.points) > 0.05);
}

// The point at share `t` (0..1) of the length of `points`, and the heading
// of the stretch it is on (three.js rotation.y: atan2(dx, dz)).
export function pointAlong(points, t) {
  const total = lengthOf(points);
  let left = Math.max(0, Math.min(1, t)) * total;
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
