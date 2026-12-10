// Small animations of the base, at a calm pace: the turbines' rotors turn,
// dishes sweep the sky, drills turn and pump (a little dust), the
// generator's fan turns and the machine hums, geothermal towers let off
// steam; a new building drops into place with a bounce and a puff of dust.
//
// How it works: an animated object gets a `userData.tick(time, dt, real)`
// function; tickAnimations() calls them every frame (render/gameScene.js),
// for everything under the base's root. `time` is the world's (it stops
// when everything is stopped, platform/clock.js); `real` always runs: a
// building dropping into place goes by it (it still lands when the world is
// stopped). Buildings are drawn again after each
// build: their animations go with them, nothing to clean up.
//   MODEL_ANIMATIONS  per model (KayKit / Kenney), the node that moves and how
//   procedural parts name their moving pieces ('fan', 'steam': procModels.js)

import * as THREE from 'three';
import { haloMap } from './beacons.js';

// Per model (file name): [{ node, spin: axis, speed (turns per second),
// sweep: angle (radians, back and forth), bob: height }].
export const MODEL_ANIMATIONS = {
  windturbine_low: [{ node: 'windturbine_low_fan', spin: 'z', speed: 0.35 }],
  windturbine_tall: [{ node: 'windturbine_tall_fan', spin: 'z', speed: 0.25 }],
  drill_structure: [{ node: 'drill_module', spin: 'y', speed: 0.3, bob: 0.05, dust: true }],
  satelliteDish: [{ node: 'satelliteDish', sweep: 0.45, speed: 0.05 }],
  satelliteDish_large: [{ node: 'satelliteDish_large', sweep: 0.45, speed: 0.04 }],
};

// `spinnersCast`: whether what spins fast (the turbines' rotors, the drills) casts a shadow. The app draws the
// sun's shadows only when something changes (render/effects.js shadowInterval): a rotor's shadow would stand
// still under it; it casts none there.
export const ANIMATION_OPTIONS = { spinnersCast: true };

// Each copy of a model gets its own phase (not all in step).
let counter = 0;
const phaseOf = () => ((counter++ * 0.618034) % 1) * Math.PI * 2;

function spinner(node, { spin, speed, bob = 0, sweep = 0 }) {
  if (spin && !ANIMATION_OPTIONS.spinnersCast) node.traverse((o) => { o.castShadow = false; });
  const rest = node.rotation.clone();
  const restY = node.position.y;
  const phase = phaseOf();
  node.userData.tick = (t) => {
    if (spin) node.rotation[spin] = rest[spin] + t * speed * Math.PI * 2 + phase;
    if (sweep) node.rotation.y = rest.y + Math.sin(t * speed * Math.PI * 2 + phase) * sweep;
    if (bob) node.position.y = restY - bob * (0.5 + 0.5 * Math.sin(t * 1.4 + phase));
  };
}

// Soft puffs (steam, dust): `count` sprites rising from `anchor` and fading
// (each its own material: its own fading).
function puffs(anchor, { color = 0xffffff, count = 5, rise = 0.9, size = 0.35, grow = 2.2, period = 3.2, opacity = 0.5, spread = 0.08 }) {
  const group = new THREE.Group();
  group.name = 'puffs';
  const list = [];
  for (let i = 0; i < count; i++) {
    const material = new THREE.SpriteMaterial({ map: haloMap(), color, transparent: true, depthWrite: false, opacity: 0 });
    const sprite = new THREE.Sprite(material);
    sprite.castShadow = false;
    group.add(sprite);
    list.push({ sprite, offset: i / count, drift: [Math.sin(i * 2.4) * spread, Math.cos(i * 1.7) * spread] });
  }
  const phase = phaseOf();
  group.userData.tick = (t) => {
    for (const { sprite, offset, drift } of list) {
      const k = ((t / period + offset + phase) % 1);
      sprite.position.set(drift[0] * k * 4, k * rise, drift[1] * k * 4);
      sprite.scale.setScalar(size * (1 + grow * k));
      sprite.material.opacity = opacity * Math.sin(Math.PI * Math.min(1, k * 1.15)) * (1 - k);
    }
  };
  anchor.add(group);
  return group;
}

// Adds the animations of a building's object (after it is loaded), with the
// colours of its planet (`look`: dust in the rock's colour).
export function attachAnimations(object, look = {}) {
  object.traverse((o) => {
    const name = o.userData.model;
    for (const spec of MODEL_ANIMATIONS[name] ?? []) {
      const node = o.getObjectByName(spec.node);
      if (!node) continue;
      spinner(node, spec);
      if (spec.dust) puffs(o, { color: look.rock ?? 0x9a8f84, count: 4, rise: 0.35, size: 0.3, grow: 1.6, period: 2.6, opacity: 0.45, spread: 0.15 });
    }
  });
  // Procedural parts: their moving pieces are named.
  const moving = [];
  object.traverse((o) => { if (o.name === 'fan' || o.name === 'steam' || o.name === 'hum') moving.push(o); });
  for (const o of moving) {
    if (o.name === 'fan') spinner(o, { spin: 'y', speed: 0.6 });
    if (o.name === 'steam') puffs(o, { color: 0xf2f2f2, count: 5, rise: 1.1, size: 0.28, grow: 2.4, period: 3.6, opacity: 0.55 });
    if (o.name === 'hum') {
      // A machine at work: a tiny quick shake.
      const rest = o.position.clone();
      const phase = phaseOf();
      o.userData.tick = (t) => {
        o.position.x = rest.x + Math.sin(t * 47 + phase) * 0.004;
        o.position.z = rest.z + Math.cos(t * 53 + phase) * 0.004;
      };
    }
  }
}

// A building just built: it drops from above, lands with a small bounce and
// a squash, and a ring of dust puffs out at its feet. `size`: its footprint
// radius (world units). `drop` false (an upgrade): no fall, only the bounce
// and the dust.
const DROP = { height: 2.2, fall: 0.45, settle: 0.5, dust: 1.0 };
export function appear(group, { size = 1, color = 0xb8aea4, drop = true } = {}) {
  const rest = { y: group.position.y, scale: group.scale.clone() };
  let start = null;
  const dust = new THREE.Group();
  dust.name = 'dust';
  const motes = [];
  for (let i = 0; i < 10; i++) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloMap(), color, transparent: true, depthWrite: false, opacity: 0 }));
    const a = (i / 10) * Math.PI * 2;
    motes.push({ sprite, dir: [Math.cos(a), Math.sin(a)] });
    dust.add(sprite);
  }
  dust.position.copy(group.position);
  group.parent?.add(dust);
  group.userData.appearing = true;
  // (By the real time: it lands even when the world is stopped.)
  group.userData.tick = (time, dt, real = time) => {
    const t = real;
    if (start === null) {
      start = drop ? t : t - DROP.fall;
      if (!dust.parent && group.parent) group.parent.add(dust);
    }
    const e = t - start;
    // Fall (accelerating), then a damped bounce and squash.
    if (e < DROP.fall) {
      const k = e / DROP.fall;
      group.position.y = rest.y + DROP.height * (1 - k * k);
      group.scale.set(rest.scale.x * 0.96, rest.scale.y * 1.06, rest.scale.z * 0.96);
    } else {
      const k = (e - DROP.fall) / DROP.settle;
      const wave = k < 1 ? Math.sin(k * Math.PI * 2) * Math.exp(-4 * k) : 0;
      group.position.y = rest.y + Math.max(0, wave) * 0.18;
      group.scale.set(rest.scale.x * (1 + wave * 0.08), rest.scale.y * (1 - wave * 0.12), rest.scale.z * (1 + wave * 0.08));
    }
    // The dust, from the landing on.
    const d = (e - DROP.fall) / DROP.dust;
    for (const { sprite, dir } of motes) {
      const on = d > 0 && d < 1;
      sprite.visible = on;
      if (!on) continue;
      const r = size * (0.55 + 0.6 * d);
      sprite.position.set(dir[0] * r, 0.15 + d * 0.35, dir[1] * r);
      sprite.scale.setScalar(0.5 + d * 0.9);
      sprite.material.opacity = 0.6 * (1 - d);
    }
    if (e > DROP.fall + Math.max(DROP.settle, DROP.dust)) {
      group.position.y = rest.y;
      group.scale.copy(rest.scale);
      delete group.userData.tick;
      group.userData.appearing = false;
      dust.removeFromParent();
      dust.traverse((o) => o.material?.dispose());
    }
  };
}

// Calls every animation under `root` (every frame): `time` and `dt` the
// world's, `real` the real time (platform/clock.js).
// (Collected first: an animation may add or remove objects, the dust.)
// Returns whether a building is dropping into place (its shadow moves).
export function tickAnimations(root, time, dt, real = time) {
  const list = [];
  root.traverse((o) => { if (o.userData.tick) list.push(o); });
  let appearing = false;
  for (const o of list) {
    if (o.userData.appearing) appearing = true;
    o.userData.tick?.(time, dt, real);
  }
  return appearing;
}
