// The flight to the next planet, drawn (engine/flight.js has its phases and
// timings, game/controller.js runs them): the vehicle takes off with fire
// and smoke, the island is left behind, the stars flow past while it
// cruises, then the lander comes down under its parachute on the new island.
//
//   launch 'up' (rockets)     ignition, smoke billowing at the pad, a slow
//                             then faster climb leaving a trail of smoke;
//                             the camera follows, the island drops out of
//                             sight and is no longer drawn; space, stars
//                             flowing down
//   launch 'away' (dropships) it lifts off its pad, turns its back to us and
//                             flies away (smaller and smaller: the camera has
//                             no perspective), the island sinking away;
//                             stars streaming out from the middle
//   cruise                    the vehicle in the middle of the view, still,
//                             its fire flickering, its trail, the stars
//                             flowing, the camera turning slowly round it (a
//                             loop). Meanwhile the landing is got ready
//                             (prepareLanding: a step per frame, no freeze).
//   land                      separation in a flash and a burst of smoke and
//                             pieces: a rocket's top becomes the lander, the
//                             rest falls away; a dropship vanishes, as if it
//                             were mostly the lander. The lander comes down
//                             under its parachute (a soft glow round it), the
//                             new island rises from below, the parachute
//                             folds and fades, the glow fades
// Sizes in world units (a tile is config.cellSize), times in seconds.

import * as THREE from 'three';
import { loadBuilding } from './buildings.js';
import { haloMap, buildHalo } from './beacons.js';
import { getLook } from './planetLooks.js';
import { headroomPoints } from './islandMesh.js';
import { createRng } from '../engine/rng.js';
import { FLIGHT } from '../engine/flight.js';
import { getPlatform } from '../platform/index.js';

// The show's settings.
export const SHOW = {
  up: {
    ignition: 1.2, // fire and smoke before it moves
    speed: 9, // cruise speed (world units per second), reached at the end of the launch
    follow: [1.8, 4.6], // the camera draws to the rocket (from, to)
    leave: 5.6, // the island is no longer drawn
    space: [3.4, 6.2], // space and stars fade in
    split: 0.6, // a rocket's top (its upper 40%) becomes the lander
  },
  away: {
    ignition: 1.0,
    hover: 2.6, // how high it lifts off its pad
    turn: [1.6, 3.6], // it turns its back to us
    far: 0.62, // how small it gets, flying away
    follow: [1.4, 4.0],
    sink: 3.2, // the island starts sinking away
    leave: 6.4,
    space: [3.8, 6.6],
  },
  // The view's height around the vehicle while it cruises (times its size),
  // and the camera's slow turn round it (degrees, period in seconds).
  cruiseZoom: 1.35,
  orbit: { degrees: 6, period: 18 },
  land: {
    swap: 0.25, // in the smoke, the vehicle becomes the lander
    separate: 1.3,
    zoom: 6.5, // the view's half height around the lander (its parachute in sight)
    high: 11, // where the lander starts (above its platform)
    touch: 6.6, // it touches down
    rise: [0.8, 5.4], // the new island rises from below (from, to)
    depth: 30, // how far below it starts
    space: [2.2, 5.2], // space fades out
    back: [2.4, 6.4], // the camera goes back to the island's view
    glow: 1, // (the glow round the lander fades after touchdown: its brightness is SHOW.landerGlow)
  },
  smoke: { most: 320, trail: 28, life: 3.4 }, // puffs at most, per second in the trail, their life
  // Stars: how many, how fast they stream by (view heights per second at cruise), how long their streak.
  stars: { count: 260, speed: 0.42, streak: 5 },
  // How strongly the vehicle trembles under way (1: the first, stronger setting).
  tremble: 0.5,
  // The soft glow round the lander as it comes down: its two halos' sizes (world units) and brightness.
  landerGlow: { sizes: [2.3, 1.9], brightness: 0.32 },
};

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// The next picture (the platform's frames): a landing is got ready a step per frame.
const nextFrame = () => new Promise((resolve) => {
  const stop = getPlatform().clock.onFrame(() => { stop(); resolve(); });
});

export function createFlight({ view, baseView, config }) {
  const group = new THREE.Group();
  group.name = 'flight';
  let show = null; // the flight being shown (see begin)
  const focus = { point: new THREE.Vector3(), half: 6, k: 0, orbit: 0 };
  const space = createSpace(view.renderer.getPixelRatio() * (config.particleScale ?? 1));
  view.scene.add(space.group);
  for (const o of space.group.children) view.noGlow.add(o);

  // --- Smoke: a pool of soft puffs in the world ------------------------------------------
  const puffs = [];
  const smokeGroup = new THREE.Group();
  smokeGroup.name = 'smoke';
  group.add(smokeGroup);
  // `dense`: a thick core (hides what happens behind it).
  function puff(at, { size = 0.6, grow = 2.6, life = SHOW.smoke.life, opacity = 0.55, color = 0xdcdcdc, velocity = [0, 0, 0], dense = false } = {}) {
    let p = puffs.find((x) => !x.alive);
    if (!p) {
      if (puffs.length >= SHOW.smoke.most) p = puffs.reduce((a, b) => (a.age / a.life > b.age / b.life ? a : b));
      else {
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
        sprite.castShadow = false;
        smokeGroup.add(sprite);
        view.noGlow.add(sprite);
        p = { sprite };
        puffs.push(p);
      }
    }
    Object.assign(p, { alive: true, age: 0, life, size, grow, opacity, velocity: new THREE.Vector3(...velocity) });
    p.sprite.material.map = haloMap(!dense);
    p.sprite.position.copy(at);
    p.sprite.material.color.set(color);
    p.sprite.visible = true;
    return p;
  }
  function tickSmoke(dt) {
    for (const p of puffs) {
      if (!p.alive) continue;
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) { p.alive = false; p.sprite.visible = false; continue; }
      p.sprite.position.addScaledVector(p.velocity, dt);
      p.velocity.multiplyScalar(Math.exp(-dt * 0.9));
      p.sprite.scale.setScalar(p.size * (1 + p.grow * Math.sqrt(k)));
      p.sprite.material.opacity = p.opacity * Math.min(1, k * 6) * (1 - k) ** 1.4;
    }
  }
  const clearSmoke = () => { for (const p of puffs) { p.alive = false; p.sprite.visible = false; } };

  // --- Pieces flying off at the separation ----------------------------------------------------
  const pieces = [];
  function debris(at, colors, count, rng, { sideways = false } = {}) {
    for (let i = 0; i < count; i++) {
      const size = 0.1 + rng.next() * 0.22;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size * (0.4 + rng.next()), size * (0.6 + rng.next() * 0.8)), new THREE.MeshStandardMaterial({ color: colors[i % colors.length], roughness: 0.6, flatShading: true }));
      mesh.position.copy(at);
      const a = rng.next() * Math.PI * 2;
      const v = 3 + rng.next() * 4;
      const up = sideways ? (rng.next() - 0.5) * 1.5 : (rng.next() - 0.4) * 4;
      group.add(mesh);
      pieces.push({ mesh, age: 0, life: 1.6 + rng.next() * 1.2, velocity: new THREE.Vector3(Math.cos(a) * v, up, Math.sin(a) * v), spin: new THREE.Vector3(rng.next() * 8, rng.next() * 8, rng.next() * 8) });
    }
  }
  function tickPieces(dt) {
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i];
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) {
        p.mesh.removeFromParent();
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        pieces.splice(i, 1);
        continue;
      }
      p.mesh.position.addScaledVector(p.velocity, dt);
      p.velocity.multiplyScalar(Math.exp(-dt * 0.6));
      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.rotation.z += p.spin.z * dt;
      p.mesh.scale.setScalar(Math.max(0.01, 1 - smooth(0.6, 1, k)));
    }
  }
  const clearPieces = () => { for (const p of pieces) { p.mesh.removeFromParent(); p.mesh.geometry.dispose(); p.mesh.material.dispose(); } pieces.length = 0; };

  // --- Fire: cones of light under the engines ---------------------------------------------
  function buildFire(radius) {
    const fire = new THREE.Group();
    fire.name = 'fire';
    const outer = new THREE.Mesh(new THREE.ConeGeometry(radius, radius * 4.2, 14, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff7a1a).multiplyScalar(1.6), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
    const inner = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.55, radius * 2.6, 12, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff1b0).multiplyScalar(2), transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
    // Pointing down from the nozzle (its tip the far end); the cone's base
    // stays at the nozzle whatever its length (the geometry is moved).
    for (const [cone, length] of [[outer, 4.2], [inner, 2.6]]) {
      cone.geometry.rotateX(Math.PI);
      cone.geometry.translate(0, -(radius * length) / 2, 0);
      cone.castShadow = false;
      fire.add(cone);
    }
    // A soft, wide glow round it (not too strong).
    const glow = buildHalo(0xffa040, radius * 10, 0.4, { soft: true });
    glow.position.y = -radius * 1.4;
    fire.add(glow);
    fire.userData.parts = { outer, inner, glow, radius };
    return fire;
  }
  // The fire now: `power` 0 (out) .. 1, flickering gently (a few slow waves
  // laid over each other: never the same, never jumping).
  function setFire(fire, power, t) {
    const { outer, inner, glow } = fire.userData.parts;
    fire.visible = power > 0.01;
    if (!fire.visible) return;
    const wave = (a, b, c) => Math.sin(t * a + b) * c;
    const p = Math.max(0.01, power);
    outer.scale.set(p * (1 + wave(9.1, 0.3, 0.03)), p * (1 + wave(6.3, 0, 0.07) + wave(11.7, 1.3, 0.04) + wave(3.1, 2.1, 0.03)), p * (1 + wave(8.3, 1.9, 0.03)));
    inner.scale.set(p, p * (1 + wave(7.9, 0.7, 0.1) + wave(13.3, 2.4, 0.04)), p);
    outer.material.opacity = 0.85 * Math.min(1, power * 1.5);
    inner.material.opacity = 0.95 * Math.min(1, power * 1.5);
    glow.material.opacity = Math.min(1, power) * (0.9 + wave(5.3, 0.4, 0.1));
  }

  // --- Taking off ---------------------------------------------------------------------------

  // Starts the show for `base`'s vehicle (building `vehicleId`), leaving
  // `style` ('up' or 'away'). The vehicle is taken out of the base.
  function begin({ base, vehicleId, style }) {
    end();
    const vehicle = baseView.takeBuilding(vehicleId, group);
    if (!vehicle) return false;
    view.scene.add(group);
    vehicle.updateMatrixWorld(true);
    // Its size, and where its engines are (in its own space).
    const box = new THREE.Box3().setFromObject(vehicle);
    const size = box.getSize(new THREE.Vector3());
    const local = (v) => vehicle.worldToLocal(v.clone());
    const start = { position: vehicle.position.clone(), rotation: vehicle.rotation.y, scale: vehicle.scale.clone() };
    // A rocket's parts: its top (it becomes the lander at the separation)
    // and the rest (it falls away).
    const meshes = [];
    vehicle.traverse((o) => { if (o.isMesh) meshes.push(o); });
    const splitY = box.min.y + size.y * SHOW.up.split;
    const top = style === 'up' ? meshes.filter((m) => new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3()).y > splitY) : [];
    const topBox = new THREE.Box3();
    for (const m of top) topBox.union(new THREE.Box3().setFromObject(m));
    const fires = [];
    if (style === 'up') {
      const fire = buildFire(Math.min(size.x, size.z) * 0.2);
      fire.position.copy(local(new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y + 0.45, (box.min.z + box.max.z) / 2)));
      vehicle.add(fire);
      fires.push(fire);
    } else {
      // Two engines at its back (its nose is its model's +z), pointing back:
      // its size measured in its own space.
      const toLocal = new THREE.Matrix4().copy(vehicle.matrixWorld).invert();
      const own = new THREE.Box3();
      for (const o of meshes) {
        o.geometry.computeBoundingBox();
        own.union(o.geometry.boundingBox.clone().applyMatrix4(toLocal.clone().multiply(o.matrixWorld)));
      }
      const width = own.max.x - own.min.x;
      for (const side of [-1, 1]) {
        const fire = buildFire(width * 0.075);
        fire.rotation.x = -Math.PI / 2; // pointing back (-z)
        fire.position.set(side * width * 0.2, (own.min.y + own.max.y) / 2, own.min.z + 0.1);
        vehicle.add(fire);
        fires.push(fire);
      }
    }
    const look = getLook(base.island.planet).buildings;
    show = {
      base, style, vehicle, size, start, fires, trail: 0, lastPhase: null,
      groundY: box.min.y,
      // What the camera follows: a point of the vehicle (its middle, in its
      // own space: the flickering fire never moves it).
      centre: local(box.getCenter(new THREE.Vector3())),
      top, topCentre: top.length ? local(topBox.getCenter(new THREE.Vector3())) : null,
      colors: [look.hull, look.metal, look.accent, look.dark].filter((c) => c !== undefined),
      // Its nose to the viewer now; turned, away from the viewer.
      turnTo: style === 'away' ? awayTurn(vehicle) : 0,
      rng: createRng(base.seed + 17),
    };
    focus.point.copy(box.getCenter(new THREE.Vector3()));
    focus.half = Math.max(size.y, size.x, size.z) * SHOW.cruiseZoom;
    focus.k = 0;
    focus.orbit = 0;
    view.setFocus(focus);
    return true;
  }

  // The vehicle's turn (rotation.y) with its nose (model +z) pointing away
  // from the viewer, the nearest to where it stands.
  function awayTurn(vehicle) {
    const forward = view.camera.getWorldDirection(new THREE.Vector3());
    const target = Math.atan2(forward.x, forward.z);
    let d = target - vehicle.rotation.y;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return vehicle.rotation.y + d;
  }

  // The world position of a point of the vehicle (its own space).
  const onVehicle = (localPoint, out = new THREE.Vector3()) => show.vehicle.localToWorld(out.copy(localPoint));

  // --- Every frame -------------------------------------------------------------------------

  // Draws `phase` ('board', 'launch', 'cruise', 'land'), `s` seconds into it;
  // `dt`: seconds since the last frame (the world's: 0 when stopped); `t`:
  // the world's time (flicker).
  function frame(phase, s, dt, t) {
    if (!show) return;
    if (phase !== show.lastPhase) {
      show.lastPhase = phase;
      if (phase === 'land') startLanding();
    }
    if (phase === 'board') {
      for (const fire of show.fires) setFire(fire, 0, t);
    } else if (phase === 'launch' || phase === 'cruise') {
      const along = phase === 'launch' ? s : FLIGHT.launch + s;
      if (show.style === 'up') flyUp(along, dt, t);
      else flyAway(along, dt, t);
      // Cruising: the camera turns slowly round the vehicle, back and forth.
      const { degrees, period } = SHOW.orbit;
      focus.orbit = phase === 'cruise' ? degrees * Math.sin((s / period) * Math.PI * 2) * smooth(0, 3, s) : 0;
    } else if (phase === 'land') {
      land(s, dt, t);
    }
    tickSmoke(dt);
    tickPieces(dt);
    space.update(t);
    view.setFocus(focus);
  }

  // 'up': ignition, then a climb (even acceleration up to the cruise speed).
  function flyUp(s, dt, t) {
    const { vehicle, start, fires, rng } = show;
    const cfg = SHOW.up;
    const climb = Math.max(0, s - cfg.ignition);
    const accel = cfg.speed / (FLIGHT.launch - cfg.ignition);
    const launchEnd = FLIGHT.launch - cfg.ignition;
    const rise = climb <= launchEnd ? 0.5 * accel * climb * climb : 0.5 * accel * launchEnd * launchEnd + cfg.speed * (climb - launchEnd);
    // A small shake while the engines roar on the pad.
    const shake = s < cfg.ignition + 1 ? 0.025 * Math.sin(t * 61) * smooth(0.2, 0.8, s) : 0;
    // (A long cruise climbs far: every 1000 units, the rocket and its smoke
    // are brought back down together, unseen (the camera follows, the stars
    // are drawn in the view), so the numbers stay small and precise.)
    const wrap = Math.floor(rise / 1000) * 1000;
    if (wrap !== (show.wrap ?? 0)) {
      const down = new THREE.Vector3(0, wrap - (show.wrap ?? 0), 0);
      for (const p of puffs) if (p.alive) p.sprite.position.sub(down);
      show.lastNozzle?.sub(down);
      show.wrap = wrap;
    }
    vehicle.position.set(start.position.x + shake, start.position.y + rise - wrap, start.position.z);
    // Under way, a slight tremble (the camera follows the rocket's middle: a wobble shows, a shift would not).
    const under = smooth(cfg.ignition, cfg.ignition + 1.5, s);
    vehicle.rotation.z = under * SHOW.tremble * (0.011 * Math.sin(t * 29) + 0.006 * Math.sin(t * 53 + 1));
    vehicle.rotation.x = under * SHOW.tremble * (0.008 * Math.sin(t * 37 + 2) + 0.005 * Math.sin(t * 61));
    for (const fire of fires) setFire(fire, smooth(0, 0.7, s) * (0.8 + 0.4 * smooth(cfg.ignition, cfg.ignition + 2, s)), t);
    const nozzle = fires[0].getWorldPosition(new THREE.Vector3());
    // Smoke: billowing out along the ground at ignition, then a trail.
    if (dt > 0) {
      if (s < cfg.ignition + 1.6) {
        const n = Math.ceil(dt * 40);
        for (let i = 0; i < n; i++) {
          const a = rng.next() * Math.PI * 2;
          const v = 1.2 + rng.next() * 1.6;
          puff(new THREE.Vector3(start.position.x, show.groundY + 0.2, start.position.z), { size: 0.55, grow: 3.2, life: 3.6, opacity: 0.5, velocity: [Math.cos(a) * v, 0.15 + rng.next() * 0.3, Math.sin(a) * v] });
        }
      }
      if (climb > 0) emitTrail(show.lastNozzle ?? nozzle, nozzle, dt, [0, -1.2, 0]);
      show.lastNozzle = nozzle.clone();
    }
    // The camera: drawn to the rocket, then following it.
    onVehicle(show.centre, focus.point);
    focus.k = smooth(cfg.follow[0], cfg.follow[1], s);
    baseView.setLeft(s >= cfg.leave);
    const k = smooth(cfg.space[0], cfg.space[1], s);
    view.setSpace(k);
    space.set({ k, mode: 'up', speed: SHOW.stars.speed * smooth(cfg.ignition, FLIGHT.launch, s) + 0.04 });
  }

  // 'away': it lifts off, turns its back to us, and flies away, smaller and
  // smaller, the island sinking away.
  function flyAway(s, dt, t) {
    const { vehicle, start, fires, rng } = show;
    const cfg = SHOW.away;
    const lift = cfg.hover * smooth(cfg.ignition, cfg.turn[1], s) + 0.6 * Math.max(0, s - cfg.turn[1]);
    const bob = s > cfg.turn[1] ? 0.08 * Math.sin(t * 1.7) : 0;
    vehicle.position.set(start.position.x, start.position.y + lift + bob, start.position.z);
    vehicle.rotation.y = start.rotation + (show.turnTo - start.rotation) * smooth(cfg.turn[0], cfg.turn[1], s);
    // A little roll while it turns.
    vehicle.rotation.z = 0.18 * Math.sin(Math.PI * smooth(cfg.turn[0], cfg.turn[1], s)) + (s > cfg.turn[1] ? 0.03 * Math.sin(t * 0.9) + SHOW.tremble * 0.008 * Math.sin(t * 31) : 0);
    vehicle.rotation.x = s > cfg.turn[1] ? SHOW.tremble * 0.007 * Math.sin(t * 43 + 1) : 0;
    const far = 1 - (1 - cfg.far) * smooth(cfg.turn[1] - 0.4, FLIGHT.launch, s);
    vehicle.scale.copy(start.scale).multiplyScalar(far);
    for (const fire of fires) setFire(fire, smooth(0, 0.6, s) * (0.6 + 0.7 * smooth(cfg.turn[1] - 0.5, cfg.turn[1] + 1, s)), t);
    if (dt > 0 && s < cfg.ignition + 1.8) {
      const n = Math.ceil(dt * 26);
      for (let i = 0; i < n; i++) {
        const a = rng.next() * Math.PI * 2;
        const v = 1 + rng.next() * 1.4;
        puff(new THREE.Vector3(start.position.x, show.groundY + 0.3, start.position.z), { size: 0.6, grow: 2.8, life: 3, opacity: 0.42, color: 0xcfc6bb, velocity: [Math.cos(a) * v, 0.2, Math.sin(a) * v] });
      }
    }
    // The island sinks away (the base's root: the vehicle is out of it).
    const sink = Math.max(0, s - cfg.sink);
    baseView.root.position.y = -4 * sink * sink;
    baseView.setLeft(s >= cfg.leave);
    onVehicle(show.centre, focus.point);
    focus.half = Math.max(show.size.x, show.size.z, show.size.y) * SHOW.cruiseZoom * (0.6 + 0.4 * far);
    focus.k = smooth(cfg.follow[0], cfg.follow[1], s);
    const k = smooth(cfg.space[0], cfg.space[1], s);
    view.setSpace(k);
    space.set({ k, mode: 'away', speed: SHOW.stars.speed * 1.3 * smooth(cfg.turn[1], FLIGHT.launch, s) + 0.05 });
  }

  // The trail: puffs left behind by the nozzle (SHOW.smoke.trail per
  // second), spread along the way it went since the last frame (`from` to
  // `to`), the older ones further back: a continuous trail whatever the
  // frame rate.
  function emitTrail(from, to, dt, velocity) {
    show.trail += dt * SHOW.smoke.trail;
    const n = Math.floor(show.trail);
    show.trail -= n;
    const r = show.rng;
    for (let i = 0; i < n; i++) {
      const k = (i + r.next()) / n;
      const at = from.clone().lerp(to, k).add(new THREE.Vector3((r.next() - 0.5) * 0.3, 0, (r.next() - 0.5) * 0.3));
      const p = puff(at, { size: 0.5 + r.next() * 0.3, grow: 3.4, life: SHOW.smoke.life, opacity: 0.45, velocity });
      p.age = (1 - k) * dt;
    }
  }

  // --- Landing -------------------------------------------------------------------------------

  // Gets the landing on `next` (the new base) ready while cruising, a step
  // per frame (no freeze): the new island's meshes and where the camera will
  // frame it, its background, its start building (the lander on its
  // platform) with a parachute and a soft glow, their shaders compiled.
  // Returns what landOn() needs.
  async function prepareLanding(next) {
    const ready = { next };
    await nextFrame();
    ready.island = baseView.prepareIsland(next.island);
    await nextFrame();
    ready.measured = view.measure([ready.island.meshes.group], headroomPoints(next.island, config));
    await nextFrame();
    view.preloadBackground(getLook(next.island.planet));
    await nextFrame();
    const object = await loadBuilding(next, next.buildings[0], config.cellSize);
    // The part that comes down: the lander (the platform stays on the ground).
    let lander = null;
    object.traverse((o) => { if (!lander && /^lander_[AB]$/.test(o.userData.model ?? '')) lander = o; });
    lander ??= object.children[0];
    const look = getLook(next.island.planet).buildings;
    const chute = buildParachute(look);
    lander.add(chute);
    lander.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(lander);
    const top = lander.worldToLocal(new THREE.Vector3(0, box.max.y, 0)).y;
    chute.position.y = top + 0.1;
    chute.userData.top = top;
    // The soft glow round the lander and its parachute, in the planet's light.
    const glow = new THREE.Group();
    glow.name = 'lander-glow';
    glow.add(buildHalo(look.light ?? 0xffffff, SHOW.landerGlow.sizes[0], 1, { soft: true }), buildHalo(look.light ?? 0xffffff, SHOW.landerGlow.sizes[1], 0.6, { soft: true }));
    glow.children[0].position.y = top * 0.5;
    glow.children[1].position.y = top + 1.5;
    lander.add(glow);
    // Lit and drawn like the buildings (render/lighting.js), shaders ready.
    view.prepare(object);
    view.prepare(ready.island.meshes.group);
    await nextFrame();
    await Promise.all([view.compileAsync(object), view.compileAsync(ready.island.meshes.group)]);
    ready.landing = { object, lander, chute, glow, rest: lander.position.clone() };
    return ready;
  }

  // The separation: the vehicle becomes the lander (in a flash, a burst of
  // smoke and pieces), above the new island.
  function startLanding() {
    const landing = show.landing;
    if (!landing) return;
    const { object, lander } = landing;
    // Everything of the flight moves to above the new landing spot (in
    // space: nothing else is seen, the camera follows).
    object.position.y += SHOW.land.high;
    group.add(object);
    object.updateMatrixWorld(true);
    const target = lander.getWorldPosition(new THREE.Vector3());
    // (A rocket: its top where the lander is; a dropship: its middle.)
    const from = onVehicle(show.topCentre ?? show.centre);
    const delta = target.clone().sub(from);
    show.vehicle.position.add(delta);
    for (const p of puffs) if (p.alive) p.sprite.position.add(delta);
    object.position.y -= SHOW.land.high;
    landing.high = SHOW.land.high / object.scale.y;
    landing.groundY = object.position.y;
    landing.vehicleFrom = show.vehicle.position.clone();
    landing.dust = false;
    landing.zoomFrom = focus.half;
    baseView.setLeft(false);
    baseView.buildingGroup.visible = false;
    // The flash, the burst, the pieces.
    const at = onVehicle(show.topCentre ?? show.centre);
    const flash = buildHalo(0xfff2d8, 3.5, 1.3);
    flash.position.copy(at);
    group.add(flash);
    landing.flash = flash;
    const { rng } = show;
    for (let i = 0; i < 14; i++) {
      // A thick core, hiding the change.
      puff(at.clone().add(new THREE.Vector3((rng.next() - 0.5) * 0.8, (rng.next() - 0.5) * 0.8, (rng.next() - 0.5) * 0.8)), { dense: true, size: 1.1 + rng.next() * 0.5, grow: 1.8, life: 2.2 + rng.next() * 0.6, opacity: 0.75, color: 0xf2f2f2, velocity: [(rng.next() - 0.5) * 1.2, (rng.next() - 0.5) * 1.2, (rng.next() - 0.5) * 1.2] });
    }
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2 + rng.next() * 0.3;
      const v = 2 + rng.next() * 3;
      puff(at.clone().add(new THREE.Vector3(0, (rng.next() - 0.5) * 1.5, 0)), { size: 1.2 + rng.next() * 0.6, grow: 2.6, life: 2.8 + rng.next() * 0.8, opacity: 0.7, color: 0xe8e8e8, velocity: [Math.cos(a) * v, (rng.next() - 0.35) * 2.2, Math.sin(a) * v] });
    }
    debris(at, show.colors, show.style === 'up' ? 12 : 18, rng, { sideways: show.style === 'away' });
  }

  function land(s, dt, t) {
    const landing = show.landing;
    if (!landing) return;
    const cfg = SHOW.land;
    const { lander, chute, rest, object, glow } = landing;
    // The flash: bright, wide, gone in half a second.
    landing.flash.scale.setScalar(3.5 + 4.5 * smooth(0, 0.5, s));
    landing.flash.material.opacity = 0.85 * (1 - smooth(0.05, 0.5, s));
    landing.flash.visible = s < 0.6;
    // The lander comes down: fast, then slower and slower under the parachute.
    const down = smooth(cfg.separate * 0.5, cfg.touch, s);
    const eased = 1 - (1 - down) ** 2.2;
    const sway = 0.1 * Math.sin(t * 1.9) * (1 - down);
    // (The platform comes up with the island; the lander keeps to its own way down.)
    const islandY = -cfg.depth * (1 - smooth(cfg.rise[0], cfg.rise[1], s)) ** 2;
    object.position.y = landing.groundY + islandY;
    lander.position.set(rest.x, rest.y + landing.high * (1 - eased) - islandY / object.scale.y, rest.z);
    lander.rotation.z = sway;
    lander.scale.setScalar(Math.max(0.001, smooth(cfg.swap - 0.05, cfg.swap + 0.35, s)));
    lander.visible = s > cfg.swap - 0.05;
    // The vehicle. A rocket: its top is gone (it is the lander now), the
    // rest falls away, tumbling, its fire out. A dropship: gone in the smoke.
    const swapped = s >= cfg.swap;
    for (const fire of show.fires) setFire(fire, 1 - smooth(cfg.swap, cfg.swap + 0.3, s), t);
    if (show.style === 'up' && show.top.length) {
      for (const m of show.top) m.visible = !swapped;
      const fall = Math.max(0, s - cfg.swap);
      show.vehicle.position.copy(landing.vehicleFrom).add(new THREE.Vector3(0.6 * fall, -4.5 * fall * fall, 0));
      show.vehicle.rotation.z = -0.5 * fall;
      show.vehicle.visible = fall < 3;
      if (dt > 0 && swapped && fall < 2.4 && show.rng.next() < dt * 14) {
        puff(onVehicle(show.centre), { size: 0.5, grow: 2.4, life: 1.8, opacity: 0.35 });
      }
    } else {
      show.vehicle.scale.copy(show.start.scale).multiplyScalar((show.style === 'away' ? SHOW.away.far : 1) * (1 - smooth(0, cfg.swap, s)));
      show.vehicle.visible = !swapped;
    }
    // The parachute: opens, holds, folds and fades once down.
    const open = smooth(0.5, 1.4, s);
    const fold = smooth(cfg.touch, cfg.touch + 1.6, s);
    chute.scale.set(0.3 + 0.7 * open, (0.3 + 0.7 * open) * (1 - 0.8 * fold), 0.3 + 0.7 * open);
    chute.position.set(fold * 0.9, chute.userData.top + 0.1 - fold * 0.6, 0);
    chute.rotation.z = -fold * 1.1;
    chute.traverse((o) => { if (o.material) o.material.opacity = 1 - smooth(0.3, 1, fold); });
    chute.visible = fold < 0.999;
    // The glow round the lander: there all the way down, then fading slowly.
    const shine = SHOW.landerGlow.brightness * smooth(cfg.swap, cfg.swap + 0.6, s) * (1 - smooth(cfg.touch, FLIGHT.land, s));
    glow.children[0].material.opacity = shine;
    glow.children[1].material.opacity = shine * 0.6 * (1 - fold);
    glow.visible = shine > 0.005;
    // Dust as it touches down.
    if (!landing.dust && s >= cfg.touch) {
      landing.dust = true;
      const at = object.getWorldPosition(new THREE.Vector3());
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        puff(at.clone().add(new THREE.Vector3(0, 0.3, 0)), { size: 0.5, grow: 2.2, life: 1.8, opacity: 0.45, color: getLook(landing.next.island.planet).buildings.rock ?? 0xb8aea4, velocity: [Math.cos(a) * 1.6, 0.2, Math.sin(a) * 1.6] });
      }
    }
    // The new island rises from below; space fades; the camera comes back.
    baseView.root.position.y = islandY;
    const k = 1 - smooth(cfg.space[0], cfg.space[1], s);
    view.setSpace(k);
    space.set({ k, mode: show.style, speed: 0.05 * k });
    lander.getWorldPosition(focus.point);
    focus.half = landing.zoomFrom + (cfg.zoom - landing.zoomFrom) * smooth(0, cfg.separate, s);
    focus.k = 1 - smooth(cfg.back[0], cfg.back[1], s);
    focus.orbit *= 1 - smooth(0, cfg.back[0], s);
  }

  // --- The end -----------------------------------------------------------------------------

  // Everything back as it was (the new base is drawn by the game).
  function end() {
    if (!show) return;
    clearSmoke();
    clearPieces();
    for (const o of [...group.children]) if (o !== smokeGroup) o.removeFromParent();
    group.removeFromParent();
    baseView.root.position.y = 0;
    baseView.setLeft(false);
    baseView.buildingGroup.visible = true;
    view.setSpace(0);
    space.set({ k: 0, mode: 'up', speed: 0 });
    focus.orbit = 0;
    view.setFocus(null);
    show = null;
  }

  return {
    begin,
    frame,
    prepareLanding,
    // The landing got ready (prepareLanding) for the show: at the phase 'land'.
    useLanding(ready) { if (show) show.landing = { ...ready.landing, next: ready.next }; },
    end,
    get active() { return !!show; },
  };
}

// --- The parachute: a striped canopy on its lines ----------------------------------------------

export function buildParachute(look = {}) {
  const group = new THREE.Group();
  group.name = 'parachute';
  const radius = 1.1;
  const geometry = new THREE.SphereGeometry(radius, 16, 5, 0, Math.PI * 2, 0, Math.PI / 2.3).toNonIndexed();
  geometry.scale(1, 0.62, 1);
  // Gores: white and the planet's accent colour, one after the other.
  const pos = geometry.getAttribute('position');
  const colors = [];
  const a = new THREE.Color(look.hull ?? 0xf2f2f2);
  const b = new THREE.Color(look.accent ?? 0xe8742a);
  for (let i = 0; i < pos.count; i += 3) {
    const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const gore = Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 8);
    const c = gore % 2 ? a : b;
    for (let k = 0; k < 3; k++) colors.push(c.r, c.g, c.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const canopy = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8, side: THREE.DoubleSide, transparent: true }));
  canopy.position.y = 1.1;
  canopy.castShadow = true;
  group.add(canopy);
  // Its lines, from the rim down to the lander.
  const rim = [];
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * Math.PI * 2;
    const r = radius * Math.sin(Math.PI / 2.3);
    rim.push(Math.cos(t) * r, 1.1 + radius * 0.62 * Math.cos(Math.PI / 2.3), Math.sin(t) * r, 0, 0, 0);
  }
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(rim, 3)), new THREE.LineBasicMaterial({ color: 0xd9d9d9, transparent: true }));
  group.add(lines);
  return group;
}

// --- Space: a dark sky over the planet's, and stars flowing past ----------------------------------
// Both drawn straight in the view (whatever the camera), behind everything.

function createSpace(pixelRatio = 1) {
  const group = new THREE.Group();
  group.name = 'space';
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { opacity: { value: 0 } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.9995, 1.0); }',
    fragmentShader: 'uniform float opacity; void main() { gl_FragColor = vec4(0.012, 0.014, 0.03, opacity); }',
    transparent: true, depthWrite: false, toneMapped: false,
  }));
  backdrop.frustumCulled = false;
  backdrop.renderOrder = -2;
  const rng = createRng(4242);
  const n = SHOW.stars.count;
  const seeds = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) seeds[i] = rng.next();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 3));
  const stars = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms: { travel: { value: 0 }, opacity: { value: 0 }, away: { value: 0 }, pixelRatio: { value: pixelRatio }, streak: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 seed;
      uniform float travel;
      uniform float away;
      uniform float pixelRatio;
      uniform float streak;
      varying float vAlpha;
      varying vec2 vDir;
      varying float vStretch;
      void main() {
        float layer = 0.35 + 0.65 * seed.z; // nearer stars move faster, are bigger
        vec2 p;
        float size = (1.4 + 2.6 * seed.z) * pixelRatio;
        vAlpha = 0.35 + 0.65 * seed.z;
        vDir = vec2(0.0, 1.0);
        if (away < 0.5) {
          // Going up: the stars flow down.
          p = vec2(seed.x * 2.0 - 1.0, fract(seed.y - travel * layer) * 2.2 - 1.1);
        } else {
          // Flying away: out from the middle, faster and bigger as they come.
          float t = fract(seed.y + travel * layer * 0.6);
          float a = seed.x * 6.2831853;
          float r = 0.03 + t * t * 1.5;
          p = vec2(cos(a), sin(a)) * r;
          size *= 0.4 + 1.6 * t;
          vAlpha *= smoothstep(0.0, 0.25, t);
          vDir = vec2(cos(a), -sin(a));
        }
        // Fast, they streak (the point grows along their way, the dot stays thin across it).
        vStretch = 1.0 + (streak - 1.0) * layer;
        gl_Position = vec4(p, 0.9994, 1.0);
        gl_PointSize = size * vStretch;
      }`,
    fragmentShader: /* glsl */ `
      uniform float opacity;
      varying float vAlpha;
      varying vec2 vDir;
      varying float vStretch;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        vec2 d = vec2(dot(c, vec2(vDir.y, -vDir.x)) * vStretch, dot(c, vDir));
        float a = smoothstep(0.5, 0.1, length(d)) * (1.0 / sqrt(vStretch));
        gl_FragColor = vec4(vec3(0.92, 0.95, 1.0), a * vAlpha * opacity);
      }`,
    transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
  }));
  stars.frustumCulled = false;
  stars.renderOrder = -1;
  group.add(backdrop, stars);
  group.visible = false;
  let travel = 0;
  let speed = 0;
  let last = null;
  return {
    group,
    // How far in space (0..1), which way the stars flow, how fast (view
    // heights per second).
    set({ k, mode, speed: s }) {
      group.visible = k > 0.001;
      backdrop.material.uniforms.opacity.value = k;
      stars.material.uniforms.opacity.value = smooth(0.3, 1, k);
      stars.material.uniforms.away.value = mode === 'away' ? 1 : 0;
      speed = s;
      // The faster, the longer the streaks.
      stars.material.uniforms.streak.value = 1 + (SHOW.stars.streak - 1) * Math.min(1, s / SHOW.stars.speed);
    },
    update(t) {
      if (last !== null) travel += Math.max(0, t - last) * speed;
      last = t;
      stars.material.uniforms.travel.value = travel % 1000;
    },
  };
}
