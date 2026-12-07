// Models built in code, in the style of the KayKit modules (chunky octagonal
// bodies with flat faces, a white hull, an accent band, a dark skirt, small
// details, flat shading), in the colours of the planet (planetLooks.js
// `buildings`): they go with the rest of the base. Used where no model fits:
//   generator    an octagonal body, a turbine housing with its fan, two
//                exhaust stacks, a glowing core window on each side
//   geothermal   a hall and two cooling towers, glowing vents, and glowing
//                magma pipes going into the ground
//   pit          the pit under a drill: dark, with rubble around it
//   hoppers      two ore hoppers and a braced frame (the Heavy Drill);
//                `crystal`: full of glowing crystals (the Crystal Drill)
//   crystals     a cluster of glowing crystals in the pit (the Crystal Drill)
//   moonRocket   Luna: a two-stage rocket, three engines under a flared
//                skirt, bevelled fins, two strap-on boosters, portholes
//   heavyRocket  Glacius: three cores side by side, grid fins, a payload fairing
//   crystalRocket  Quartzia: six-sided, crystal windows, shards, a crystal nose
//   emberRocket  Pyros: armoured, heat-shield tiles, glowing radiators
//   starship     Aurora, `stage` 1 to 4: engines and legs, + fuel tanks and
//                great fins, + side boosters, + the crew capsule and its needle
//   dropshipKit  Nyxara: nacelles, canards and a sensor fin added to the dropship
//   astronaut    a member of the crew: `persona`, `suit`, `helmet` (render/crew.js)
// A part: { proc: 'generator', ...options } in engine/catalog.js (model units,
// around the footprint centre, on the ground; placed like any part).
// (The tests measure these models in Node: platform/node.js finds 'three'.)

import * as THREE from 'three';
import { glowOf } from './buildingLook.js';
import { buildAstronaut } from './crew.js';

const TAU = Math.PI * 2;
// A light planet look, when none is given (thumbnails, tests).
const DEFAULT_LOOK = {
  id: 'default', hull: 0xf2f4f7, metal: 0xc3cad3, dark: 0x545d6b, deep: 0x2a3038,
  accent: 0xf29a38, accent2: 0xd94f3d, light: 0xffd68a, lightLevel: 0.5, rock: 0x6b5f55, crystal: 0xd3a2f0,
};

// --- Materials (one set per planet look) ---------------------------------------------

const sets = new Map();
function materials(look) {
  const l = { ...DEFAULT_LOOK, ...look };
  if (sets.has(l.id)) return sets.get(l.id);
  const flat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.6, metalness: 0, ...extra });
  const glow = glowOf(l);
  const set = {
    hull: flat(l.hull), metal: flat(l.metal), dark: flat(l.dark), deep: flat(l.deep),
    accent: flat(l.accent), accent2: flat(l.accent2),
    // What gives light: windows (the planet's light colour), hot parts (engines, magma).
    glow: flat(l.light, { emissive: new THREE.Color(l.light), emissiveIntensity: glow }),
    hot: flat(0xff8a3a, { emissive: new THREE.Color(0xff6a1c), emissiveIntensity: 1.6 }),
    crystal: flat(l.crystal, { emissive: new THREE.Color(l.crystal), emissiveIntensity: 0.9, roughness: 0.3 }),
    rock: flat(l.rock), rockDark: flat(new THREE.Color(l.rock).multiplyScalar(0.45)),
    pit: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }),
    look: l,
  };
  sets.set(l.id, set);
  return set;
}

// --- A small kit of shapes -------------------------------------------------------------

// An octagonal prism (flat faces towards x and z), from `y` up, radius r at
// the bottom and `top` at the top.
function oct(r, h, material, { y = 0, top = r, x = 0, z = 0, seg = 8 } = {}) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, r, h, seg), material);
  mesh.position.set(x, y + h / 2, z);
  mesh.rotation.y = Math.PI / seg;
  return mesh;
}
// A round one (more faces).
const cyl = (r, h, material, o = {}) => oct(r, h, material, { seg: 12, ...o });
function box(w, h, d, material, [x, y, z], turn = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y + h / 2, z);
  mesh.rotation.y = turn;
  return mesh;
}
// A fin: a flat right triangle (height h, reach w, thickness t), its inner
// edge on the axis side, turned to angle `a` around the body, at radius r.
function fin(h, w, t, material, r, a, y) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(w, 0);
  shape.lineTo(0, h);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false });
  geometry.translate(0, 0, -t / 2);
  const mesh = new THREE.Mesh(geometry, material);
  const holder = new THREE.Group();
  mesh.position.set(r, y, 0);
  holder.add(mesh);
  holder.rotation.y = a;
  return holder;
}
// Windows on the flat faces of an octagon of radius r, at height y: one on
// each of the `faces` (indices 0..7, 0 = +z).
function windows(r, y, w, h, material, faces) {
  const group = new THREE.Group();
  const d = r * Math.cos(Math.PI / 8) + 0.006;
  for (const f of faces) {
    const a = (f / 8) * TAU;
    const win = box(w, h, 0.03, material, [Math.sin(a) * d, y, Math.cos(a) * d], a);
    group.add(win);
  }
  return group;
}
// Seeded little numbers (same model, same look).
const rand = (i, k = 0) => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

// --- The models --------------------------------------------------------------------------

function generator(m) {
  // The whole machine hums at work (animations.js: 'hum').
  const g = new THREE.Group();
  g.name = 'hum';
  g.add(oct(0.72, 0.13, m.dark));
  g.add(oct(0.62, 0.5, m.hull, { y: 0.13, top: 0.6 }));
  g.add(oct(0.645, 0.11, m.accent, { y: 0.29 }));
  g.add(windows(0.62, 0.47, 0.26, 0.12, m.glow, [0, 2, 4, 6]));
  g.add(oct(0.6, 0.1, m.metal, { y: 0.63, top: 0.48 }));
  // The turbine housing and its fan.
  g.add(cyl(0.3, 0.22, m.dark, { y: 0.73 }));
  g.add(cyl(0.26, 0.03, m.deep, { y: 0.95 }));
  // The fan turns (animations.js: 'fan').
  const fan = new THREE.Group();
  fan.name = 'fan';
  for (let k = 0; k < 4; k++) fan.add(box(0.46, 0.02, 0.06, m.metal, [0, 0.98, 0], (k / 4) * Math.PI + 0.3));
  fan.add(cyl(0.06, 0.05, m.accent, { y: 0.98 }));
  g.add(fan);
  // Two exhaust stacks at the back, dark rings at their top.
  for (const [x, z] of [[-0.36, -0.2], [-0.18, -0.38]]) {
    g.add(cyl(0.075, 0.44, m.metal, { x, z, y: 0.62 }));
    g.add(cyl(0.09, 0.05, m.deep, { x, z, y: 1.02 }));
  }
  // Power lines going out, low on the front.
  g.add(box(0.5, 0.06, 0.08, m.accent2, [0.4, 0.02, 0.35], Math.PI / 4));
  return g;
}

function geothermal(m) {
  const g = new THREE.Group();
  g.add(oct(0.88, 0.12, m.deep));
  // The hall, front right.
  g.add(oct(0.5, 0.46, m.hull, { x: 0.22, z: 0.22, y: 0.12, top: 0.48 }));
  g.add(oct(0.52, 0.1, m.accent, { x: 0.22, z: 0.22, y: 0.28 }));
  g.add(oct(0.48, 0.08, m.metal, { x: 0.22, z: 0.22, y: 0.58, top: 0.38 }));
  const hall = windows(0.5, 0.42, 0.22, 0.1, m.glow, [0, 1, 2]);
  hall.position.set(0.22, 0, 0.22);
  g.add(hall);
  // Two cooling towers, glowing vents at their top.
  for (const [x, z, h] of [[-0.4, -0.12, 0.95], [-0.08, -0.46, 0.8]]) {
    g.add(cyl(0.3, h, m.hull, { x, z, y: 0.12, top: 0.21 }));
    g.add(cyl(0.235, 0.07, m.accent, { x, z, y: 0.12 + h - 0.16 }));
    g.add(cyl(0.17, 0.02, m.hot, { x, z, y: 0.12 + h - 0.01 }));
    // Steam rises from it (animations.js: 'steam').
    const steam = new THREE.Object3D();
    steam.name = 'steam';
    steam.position.set(x, 0.12 + h + 0.05, z);
    g.add(steam);
    g.add(box(0.5, 0.07, 0.07, m.metal, [(x + 0.22) / 2, 0.3, (z + 0.22) / 2], Math.atan2(0.22 - x, 0.22 - z) + Math.PI / 2));
  }
  // Magma pipes going into the ground, glowing.
  for (const [x, z] of [[0.72, -0.1], [-0.1, 0.72]]) {
    g.add(cyl(0.09, 0.16, m.dark, { x, z, y: 0 }));
    g.add(cyl(0.06, 0.03, m.hot, { x, z, y: 0.16 }));
  }
  return g;
}

// The pit under a drill: rings from the rim (the planet's rock) down to a
// black middle, and rubble around it. `size`: its radius.
function pit(m, { size = 0.72 } = {}) {
  const g = new THREE.Group();
  const rock = new THREE.Color(m.look.rock);
  const rings = [[1, rock], [0.78, rock.clone().multiplyScalar(0.55)], [0.5, rock.clone().multiplyScalar(0.25)], [0, new THREE.Color(0x0b0908)]];
  const positions = [];
  const colors = [];
  const n = 12;
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU;
      const a1 = ((i + 1) / n) * TAU;
      const [r0, c0] = rings[k];
      const [r1, c1] = rings[k + 1];
      const p = (r, a) => [Math.cos(a) * r * size, 0.012, Math.sin(a) * r * size];
      const quad = [[p(r0, a0), c0], [p(r0, a1), c0], [p(r1, a1), c1], [p(r0, a0), c0], [p(r1, a1), c1], [p(r1, a0), c1]];
      for (const [[x, y, z], c] of quad) { positions.push(x, y, z); colors.push(c.r, c.g, c.b); }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  // Wound so that every face looks up.
  const pos = geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i += 3) {
    const ax = pos.getX(i), az = pos.getZ(i), bx = pos.getX(i + 1), bz = pos.getZ(i + 1), cx = pos.getX(i + 2), cz = pos.getZ(i + 2);
    if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) < 0) {
      for (const arr of [pos, geometry.getAttribute('color')]) {
        const t = [arr.getX(i + 1), arr.getY(i + 1), arr.getZ(i + 1)];
        arr.setXYZ(i + 1, arr.getX(i + 2), arr.getY(i + 2), arr.getZ(i + 2));
        arr.setXYZ(i + 2, ...t);
      }
    }
  }
  geometry.computeVertexNormals();
  const disc = new THREE.Mesh(geometry, m.pit);
  disc.receiveShadow = true;
  g.add(disc);
  // Rubble on the rim.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + rand(i) * 0.5;
    const r = size * (1 + rand(i, 1) * 0.15);
    const s = 0.05 + rand(i, 2) * 0.07;
    const stone = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), rand(i, 3) < 0.5 ? m.rock : m.rockDark);
    stone.position.set(Math.cos(a) * r, s * 0.45, Math.sin(a) * r);
    stone.rotation.y = rand(i, 5) * 3;
    stone.scale.y = 0.6;
    g.add(stone);
  }
  return g;
}

// Two ore hoppers at the front corners and a collar bracing the drill's legs.
function hoppers(m, { crystal = false } = {}) {
  const g = new THREE.Group();
  for (const [x, z] of [[0.74, 0.3], [0.3, 0.74]]) {
    g.add(oct(0.2, 0.08, m.dark, { x, z }));
    g.add(oct(0.19, 0.22, m.accent2, { x, z, y: 0.08, top: 0.23 }));
    // The ore inside: rock, or glowing crystals.
    const ore = crystal ? m.crystal : m.rock;
    for (let k = 0; k < 3; k++) {
      const s = 0.07 + rand(k + x * 10, 1) * 0.04;
      const lump = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), ore);
      lump.position.set(x + (rand(k, 2) - 0.5) * 0.16, 0.3 + s * 0.3, z + (rand(k, 3) - 0.5) * 0.16);
      g.add(lump);
    }
  }
  // A collar around the legs (the drill is braced, it digs deeper).
  const collar = oct(0.78, 0.08, m.accent, { y: 0.62, top: 0.78 });
  collar.scale.set(1, 1, 1);
  g.add(collar);
  g.add(oct(0.7, 0.085, m.deep, { y: 0.615 }));
  return g;
}

// Glowing crystals growing in the pit.
function crystals(m, { size = 0.5 } = {}) {
  const g = new THREE.Group();
  for (let k = 0; k < 5; k++) {
    const h = size * (0.5 + rand(k, 1) * 0.7);
    const r = size * (0.1 + rand(k, 2) * 0.06);
    const prism = new THREE.Group();
    prism.add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, h * 0.75, 6), m.crystal).translateY(h * 0.375));
    prism.add(new THREE.Mesh(new THREE.ConeGeometry(r, h * 0.25, 6), m.crystal).translateY(h * 0.875));
    const a = (k / 5) * TAU + rand(k, 3);
    const d = k === 0 ? 0 : size * 0.35;
    prism.position.set(Math.cos(a) * d, 0.035, Math.sin(a) * d);
    prism.rotation.set(Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35);
    g.add(prism);
  }
  return g;
}

// --- Rocket kit: turned profiles (lathe), chamfered bands, bells, portholes ------------

// A turned shape from a profile [[radius, y], ...] (bottom to top), faceted
// like the KayKit models (flat faces, `seg` around).
function lathe(profile, material, { seg = 16, x = 0, z = 0, phi = 0, length = TAU } = {}) {
  const geometry = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0), y)), seg, phi, length);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, 0, z);
  return mesh;
}
// A body section: a cylinder of radius r from y to y + h, closed at both ends.
const section = (r, y, h, material, o = {}) => lathe([[0, y], [r, y], [r, y + h], [0, y + h]], material, o);
// A band around a body of radius r: proud of it, its edges chamfered.
const band = (r, y, h, material, o = {}) => lathe([[r - 0.01, y], [r + 0.018, y + 0.014], [r + 0.018, y + h - 0.014], [r - 0.01, y + h]], material, o);
// A thin panel line (a groove drawn dark) around a body of radius r.
const seam = (r, y, material, o = {}) => lathe([[r + 0.002, y], [r + 0.004, y + 0.008], [r + 0.002, y + 0.016]], material, o);
// A nose: an ogive from radius r at y up to its tip at y + h.
// `curve`: 0.75 a round nose, above 1 a sharp, needle-like one.
function ogive(r, y, h, material, { tip = 0.015, steps = 7, curve = 0.75, ...o } = {}) {
  const profile = [[0, y]];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    profile.push([tip + (r - tip) * Math.pow(Math.cos((t * Math.PI) / 2), curve), y + t * h]);
  }
  profile.push([0, y + h]);
  return lathe(profile, material, o);
}
// A rocket bell under y (its mouth at y - h): a flared nozzle, dark, and its
// throat ring glowing hot (seen between the bells).
function bell(r, y, h, m, { x = 0, z = 0 } = {}) {
  const g = new THREE.Group();
  g.add(lathe([[0, y - h + 0.01], [r * 0.86, y - h], [r, y - h + 0.02], [r * 0.78, y - h * 0.55], [r * 0.5, y - h * 0.15], [r * 0.55, y], [0, y]], m.deep, { seg: 12, x, z }));
  g.add(lathe([[r * 0.52, y - h * 0.2], [r * 0.6, y - h * 0.12], [r * 0.52, y - h * 0.04]], m.hot, { seg: 12, x, z }));
  return g;
}
// A round window on a body of radius R, facing angle `a` (0 = +z), at height y:
// a metal frame, the glowing glass.
function porthole(R, a, y, r, m) {
  const g = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.028, r + 0.028, 0.05, 12), m.metal);
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.06, 12), m.glow);
  for (const part of [frame, glass]) {
    part.rotation.x = Math.PI / 2;
    g.add(part);
  }
  g.position.set(Math.sin(a) * (R - 0.006), y, Math.cos(a) * (R - 0.006));
  g.rotation.y = a;
  return g;
}
// A square window (w x h) on a body of radius R, framed, facing angle `a`.
function pane(R, a, y, w, h, m) {
  const g = new THREE.Group();
  g.add(box(w + 0.05, h + 0.05, 0.05, m.metal, [0, -0.025, 0]));
  g.add(box(w, h, 0.06, m.glow, [0, 0, 0]));
  g.position.set(Math.sin(a) * (R - 0.01), y - h / 2, Math.cos(a) * (R - 0.01));
  g.rotation.y = a;
  return g;
}
// A fin with bevelled edges: `outline` [[reach, height], ...] from the body
// (radius r), turned to angle `a`, from height y.
function bevelFin(outline, t, material, r, a, y) {
  const shape = new THREE.Shape();
  outline.forEach(([u, v], i) => (i ? shape.lineTo(u, v) : shape.moveTo(u, v)));
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.014, bevelSegments: 1 });
  geometry.translate(0, 0, -t / 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(r - 0.02, y, 0);
  const holder = new THREE.Group();
  holder.add(mesh);
  holder.rotation.y = a - Math.PI / 2;
  return holder;
}
// A bar from point p to point q (thickness w).
function strut(p, q, w, material) {
  const from = new THREE.Vector3(...p);
  const to = new THREE.Vector3(...q);
  const length = from.distanceTo(to);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, w, length), material);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), to.sub(from).normalize());
  return mesh;
}
// A strap-on booster of radius r at (x, z), from y (its bells) up to y + h,
// with its nose; struts to the core (radius R).
function booster(r, h, x, z, y, m, R) {
  const g = new THREE.Group();
  g.add(bell(r * 0.7, y + 0.12, 0.12, m, { x, z }));
  g.add(lathe([[0, y + 0.1], [r * 0.82, y + 0.1], [r, y + 0.2], [r, y + h], [0, y + h]], m.hull, { x, z }));
  g.add(band(r, y + 0.22, 0.07, m.accent, { x, z }));
  g.add(band(r, y + h - 0.1, 0.07, m.accent, { x, z }));
  g.add(seam(r, y + h * 0.55, m.deep, { x, z }));
  g.add(ogive(r, y + h, r * 1.9, m.hull, { x, z }));
  g.add(ogive(r * 0.42, y + h + r * 1.9 * 0.62, r * 1.9 * 0.38, m.accent, { x, z, tip: 0.008, steps: 4 }));
  const d = Math.hypot(x, z);
  const [ux, uz] = [x / d, z / d];
  for (const sy of [y + 0.35, y + h - 0.22]) g.add(strut([ux * (R - 0.02), sy, uz * (R - 0.02)], [ux * (d - r + 0.02), sy, uz * (d - r + 0.02)], 0.05, m.metal));
  return g;
}

// The camera looks from +x +z: angle PI / 4 faces it.
const FRONT = Math.PI / 4;

// Every rocket is built standing on the ground (y = 0: the top of its pad);
// its part's `lift` (the pad's height) and `size` are applied around it
// (see makeProc).

// The moon rocket (Luna): a two-stage rocket, three engines under a flared
// skirt, bevelled fins, two strap-on boosters, a row of portholes, a roll
// pattern, an ogive nose.
function moonRocket(m) {
  const g = new THREE.Group();
  const y = 0;
  const R = 0.4;
  // Three engines under the skirt.
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * TAU + FRONT;
    g.add(bell(0.13, y + 0.17, 0.17, m, { x: Math.sin(a) * 0.17, z: Math.cos(a) * 0.17 }));
  }
  // The thrust skirt, flared, with its band.
  g.add(lathe([[0, y + 0.15], [0.36, y + 0.15], [0.45, y + 0.19], [0.45, y + 0.33], [R, y + 0.42], [0, y + 0.42]], m.dark));
  g.add(band(0.45, y + 0.22, 0.07, m.accent2));
  // The first stage: the tank, its bands and seams, a cable raceway.
  g.add(section(R, y + 0.42, 1.0, m.hull));
  g.add(band(R, y + 0.46, 0.08, m.accent));
  g.add(seam(R, y + 0.8, m.deep));
  g.add(seam(R, y + 1.1, m.deep));
  g.add(band(R, y + 1.32, 0.08, m.accent));
  g.add(box(0.06, 0.86, 0.05, m.metal, [Math.sin(FRONT + 1.2) * R, y + 0.5, Math.cos(FRONT + 1.2) * R], FRONT + 1.2));
  // The interstage: a roll pattern (a ring of dark and white squares, two rows).
  g.add(section(R - 0.01, y + 1.42, 0.12, m.hull));
  checker(R + 0.004, y + 1.42, 0.06, 2, 8, m.deep, g);
  // The second stage: portholes to the front, a band, the nose.
  g.add(section(R - 0.02, y + 1.54, 0.5, m.hull));
  for (const da of [-0.5, 0, 0.5]) g.add(porthole(R - 0.02, FRONT + da, y + 1.78, 0.055, m));
  g.add(band(R - 0.02, y + 1.94, 0.08, m.accent));
  g.add(ogive(R - 0.02, y + 2.04, 0.52, m.hull));
  g.add(ogive(0.13, y + 2.04 + 0.52 * 0.72, 0.52 * 0.28, m.accent, { tip: 0.01, steps: 4 }));
  g.add(cyl(0.012, 0.07, m.metal, { y: y + 2.55 }));
  // Four swept fins, bevelled.
  for (let k = 0; k < 4; k++) g.add(bevelFin([[0, 0.05], [0.3, -0.02], [0.32, 0.16], [0, 0.72]], 0.05, m.accent2, R, (k / 4) * TAU, y + 0.02));
  // Two strap-on boosters, across the view.
  for (const s of [-1, 1]) {
    const d = R + 0.17;
    g.add(booster(0.14, 0.92, s * d * Math.SQRT1_2, -s * d * Math.SQRT1_2, y, m, R));
  }
  return g;
}

// A ring of dark squares around a body of radius r: `rows` rows of
// height h from y, `count` squares around (every other one dark).
function checker(r, y, h, rows, count, material, g, { x = 0, z = 0 } = {}) {
  for (let row = 0; row < rows; row++) {
    for (let q = row % 2; q < count; q += 2) {
      g.add(lathe([[r, y + row * h], [r, y + (row + 1) * h]], material, { x, z, phi: (q / count) * TAU + FRONT - Math.PI / count, length: TAU / count, seg: 2 }));
    }
  }
}

// A grid fin: a small lattice panel standing out from a body (radius r) at
// angle a, height y.
function gridFin(r, a, y, m) {
  const g = new THREE.Group();
  g.add(box(0.2, 0.16, 0.025, m.dark, [0, 0, 0]));
  for (const u of [-0.05, 0.05]) g.add(box(0.018, 0.16, 0.04, m.metal, [u, 0, 0]));
  g.add(box(0.2, 0.018, 0.04, m.metal, [0, 0.07, 0]));
  const holder = new THREE.Group();
  g.position.set(0, y, r + 0.1);
  g.rotation.y = Math.PI / 2;
  holder.add(g);
  holder.rotation.y = a;
  return holder;
}

// The heavy launcher (Glacius): three cores side by side, each with its
// engines, high-visibility bands, black interstages; grid fins and noses on
// the side cores; the centre core taller, under a big payload fairing.
function heavyRocket(m) {
  const g = new THREE.Group();
  const R = 0.36;
  const side = 0.27;
  // The centre core.
  for (let k = 0; k < 7; k++) {
    const a = (k / 6) * TAU;
    const d = k === 6 ? 0 : 0.2;
    g.add(bell(0.1, 0.16, 0.16, m, { x: Math.sin(a) * d, z: Math.cos(a) * d }));
  }
  g.add(lathe([[0, 0.14], [R + 0.05, 0.14], [R + 0.05, 0.34], [R, 0.4], [0, 0.4]], m.dark, { seg: 16 }));
  g.add(section(R, 0.4, 2.1, m.hull));
  g.add(band(R, 0.48, 0.1, m.accent));
  checker(R + 0.004, 1.1, 0.09, 2, 8, m.accent, g);
  g.add(seam(R, 1.6, m.deep));
  g.add(band(R, 2.3, 0.08, m.accent));
  // The black interstage, then the upper stage and its windows.
  g.add(lathe([[0, 2.5], [R, 2.5], [R - 0.02, 2.72], [0, 2.72]], m.deep, { seg: 16 }));
  g.add(section(R - 0.02, 2.72, 0.6, m.hull));
  for (const da of [-0.45, 0, 0.45]) g.add(porthole(R - 0.02, FRONT + da, 3.0, 0.05, m));
  // The payload fairing: wider than the rocket, a long nose.
  g.add(lathe([[0, 3.32], [R - 0.02, 3.32], [0.44, 3.44], [0.44, 3.78], [0, 3.78]], m.hull, { seg: 16 }));
  g.add(band(0.44, 3.46, 0.07, m.accent2));
  g.add(ogive(0.44, 3.78, 0.58, m.hull, { curve: 0.9 }));
  g.add(ogive(0.12, 3.78 + 0.58 * 0.74, 0.58 * 0.26, m.accent, { tip: 0.008, steps: 4 }));
  g.add(cyl(0.012, 0.08, m.metal, { y: 4.3 }));
  // Small fins at the foot of the centre core (front and back).
  for (const a of [FRONT, FRONT + Math.PI]) g.add(bevelFin([[0, 0.05], [0.26, 0], [0.27, 0.14], [0, 0.62]], 0.05, m.accent2, R, a, 0.16));
  // The two side cores, across the view, strapped on.
  for (const s of [-1, 1]) {
    const d = R + side + 0.03;
    const x = s * d * Math.SQRT1_2;
    const z = -s * d * Math.SQRT1_2;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU;
      g.add(bell(0.085, 0.14, 0.14, m, { x: x + Math.sin(a) * 0.11, z: z + Math.cos(a) * 0.11 }));
    }
    g.add(lathe([[0, 0.12], [side + 0.03, 0.12], [side + 0.03, 0.3], [side, 0.36], [0, 0.36]], m.dark, { x, z }));
    g.add(section(side, 0.36, 2.5, m.hull, { x, z }));
    g.add(band(side, 0.44, 0.09, m.accent, { x, z }));
    g.add(band(side, 2.62, 0.09, m.accent, { x, z }));
    g.add(seam(side, 1.6, m.deep, { x, z }));
    g.add(ogive(side, 2.86, 0.62, m.hull, { x, z, curve: 1 }));
    g.add(ogive(0.08, 2.86 + 0.62 * 0.75, 0.62 * 0.25, m.accent, { x, z, tip: 0.006, steps: 4 }));
    // Grid fins near the top, landing legs folded along the bottom.
    const grid = new THREE.Group();
    for (const a of [FRONT, FRONT + Math.PI / 2, FRONT - Math.PI / 2]) grid.add(gridFin(side, a, 2.5, m));
    grid.position.set(x, 0, z);
    g.add(grid);
    for (const a of [FRONT, FRONT + Math.PI / 2, FRONT - Math.PI / 2]) {
      g.add(box(0.06, 0.6, 0.04, m.deep, [x + Math.sin(a) * (side + 0.01), 0.38, z + Math.cos(a) * (side + 0.01)], a));
    }
    // The struts to the centre core.
    const [ux, uz] = [x / d, z / d];
    for (const sy of [0.7, 2.2]) g.add(strut([ux * (R - 0.02), sy, uz * (R - 0.02)], [ux * (d - side + 0.02), sy, uz * (d - side + 0.02)], 0.05, m.metal));
  }
  return g;
}

// The crystal rocket (Quartzia): a six-sided body, pearl and gold, glowing
// crystal windows up its faces, three crystal shards for fins, three small
// crystal boosters, and a great glowing crystal for a nose.
function crystalRocket(m) {
  const g = new THREE.Group();
  const R = 0.42;
  const hex = { seg: 6, phi: FRONT + Math.PI / 6 };
  // The engine: a six-sided bell with a glowing crystal core.
  g.add(lathe([[0, 0.02], [0.28, 0], [0.32, 0.02], [0.22, 0.16], [0.2, 0.26], [0, 0.26]], m.deep, { seg: 6, phi: hex.phi }));
  g.add(lathe([[0.16, 0.04], [0.2, 0.12], [0.16, 0.2]], m.crystal, { seg: 6, phi: hex.phi }));
  // The body: six flat faces, narrowing a little, gold rings.
  g.add(lathe([[0, 0.24], [R, 0.24], [R, 2.2], [R - 0.05, 2.9], [0, 2.9]], m.hull, hex));
  for (const [y, h] of [[0.3, 0.1], [1.5, 0.08], [2.82, 0.1]]) g.add(lathe([[R - 0.04, y], [R + 0.025, y + 0.02], [R + 0.025, y + h - 0.02], [R - 0.04, y + h]], m.accent, hex));
  // Glowing crystal windows up three faces (the ones facing the viewer and the sides).
  for (const k of [-1, 0, 1]) {
    const a = FRONT + (k * TAU) / 6;
    const win = box(0.1, 1.0, 0.05, m.crystal, [Math.sin(a) * (R * Math.cos(Math.PI / 6) - 0.005), 0.5, Math.cos(a) * (R * Math.cos(Math.PI / 6) - 0.005)], a);
    g.add(win);
    g.add(box(0.16, 0.06, 0.06, m.accent, [Math.sin(a) * (R * Math.cos(Math.PI / 6)), 1.6, Math.cos(a) * (R * Math.cos(Math.PI / 6))], a));
    g.add(box(0.1, 0.5, 0.05, m.crystal, [Math.sin(a) * ((R - 0.05) * Math.cos(Math.PI / 6) - 0.005), 1.72, Math.cos(a) * ((R - 0.05) * Math.cos(Math.PI / 6) - 0.005)], a));
  }
  // The nose: a gold collar, then a great six-sided crystal.
  g.add(lathe([[0, 2.9], [R - 0.02, 2.9], [R - 0.08, 3.02], [0, 3.02]], m.accent, hex));
  g.add(lathe([[0, 3.0], [R - 0.1, 3.0], [R - 0.04, 3.3], [0.02, 4.2], [0, 4.2]], m.crystal, hex));
  // Three crystal shards for fins, leaning out.
  for (let k = 0; k < 3; k++) {
    const a = FRONT + Math.PI / 3 + (k * TAU) / 3;
    const shard = new THREE.Group();
    shard.add(lathe([[0, 0], [0.1, 0.02], [0.1, 0.85], [0, 1.25]], m.crystal, { seg: 6 }));
    shard.position.set(Math.sin(a) * (R + 0.12), 0, Math.cos(a) * (R + 0.12));
    shard.rotation.set(Math.cos(a) * 0.3, 0, -Math.sin(a) * 0.3);
    g.add(shard);
    g.add(strut([Math.sin(a) * (R - 0.02), 0.6, Math.cos(a) * (R - 0.02)], [Math.sin(a) * (R + 0.28), 0.6, Math.cos(a) * (R + 0.28)], 0.05, m.accent));
  }
  // Three small boosters between the shards: pearl pods with crystal tips.
  for (let k = 0; k < 3; k++) {
    const a = FRONT + (k * TAU) / 3;
    const d = R + 0.16;
    const [x, z] = [Math.sin(a) * d, Math.cos(a) * d];
    if (Math.cos(a - FRONT) > 0.9) continue; // not the one in front: it would hide the windows
    g.add(lathe([[0, 0.1], [0.12, 0.1], [0.14, 0.2], [0.14, 1.3], [0, 1.3]], m.hull, { seg: 6, x, z }));
    g.add(lathe([[0, 1.3], [0.14, 1.3], [0.02, 1.75], [0, 1.75]], m.crystal, { seg: 6, x, z }));
    g.add(lathe([[0.15, 0.9], [0.15, 1.0]], m.accent, { seg: 6, x, z }));
    g.add(bell(0.09, 0.12, 0.1, m, { x, z }));
  }
  return g;
}

// The ember rocket (Pyros): stout and armoured against the heat: a single
// great engine glowing hot, heat-shield tiles on its lower body, glowing
// radiator strips, four thick fins, two boosters with hot nozzles, a blunt
// capsule under a dark heat shield, a spike antenna.
function emberRocket(m) {
  const g = new THREE.Group();
  const R = 0.5;
  // The great engine and four small ones around it.
  g.add(bell(0.3, 0.3, 0.3, m));
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + FRONT;
    g.add(bell(0.08, 0.16, 0.14, m, { x: Math.sin(a) * 0.38, z: Math.cos(a) * 0.38 }));
  }
  g.add(lathe([[0, 0.28], [R + 0.04, 0.28], [R + 0.04, 0.5], [R, 0.56], [0, 0.56]], m.dark, { seg: 16 }));
  // The lower body, under heat-shield tiles.
  g.add(section(R, 0.56, 1.7, m.hull));
  checker(R + 0.004, 0.56, 0.17, 6, 12, m.deep, g);
  g.add(band(R, 1.62, 0.1, m.accent));
  g.add(band(R, 2.16, 0.1, m.accent));
  // Glowing radiator strips between the fins.
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + FRONT + Math.PI / 4;
    g.add(box(0.05, 0.9, 0.04, m.hot, [Math.sin(a) * (R + 0.01), 0.66, Math.cos(a) * (R + 0.01)], a));
  }
  // The upper body: portholes glowing orange, then the capsule.
  g.add(lathe([[0, 2.26], [R, 2.26], [R - 0.06, 3.0], [0, 3.0]], m.hull, { seg: 16 }));
  for (const da of [-0.5, 0, 0.5]) g.add(porthole(R - 0.05, FRONT + da, 2.55, 0.06, m));
  g.add(band(R - 0.06, 2.96, 0.08, m.accent));
  g.add(lathe([[0, 3.04], [R - 0.06, 3.04], [0.3, 3.5], [0.2, 3.6], [0, 3.6]], m.hull, { seg: 16 }));
  g.add(lathe([[0, 3.56], [0.22, 3.56], [0.16, 3.68], [0, 3.7]], m.deep, { seg: 16 }));
  g.add(cyl(0.02, 0.3, m.metal, { y: 3.68, top: 0.006 }));
  // Four thick fins, tipped dark.
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + FRONT;
    g.add(bevelFin([[0, 0.08], [0.34, 0.0], [0.36, 0.3], [0, 0.9]], 0.09, m.accent2, R, a, 0.26));
    g.add(bevelFin([[0.24, 0.0], [0.36, 0.0], [0.36, 0.12], [0.24, 0.16]], 0.1, m.deep, R, a, 0.26));
  }
  // Two boosters, across the view: hot nozzles.
  for (const s of [-1, 1]) {
    const d = R + 0.2;
    const x = s * d * Math.SQRT1_2;
    const z = -s * d * Math.SQRT1_2;
    g.add(bell(0.13, 0.22, 0.2, m, { x, z }));
    g.add(lathe([[0, 0.2], [0.17, 0.2], [0.17, 1.6], [0, 1.6]], m.hull, { x, z }));
    checker(0.174, 0.4, 0.14, 3, 8, m.deep, g, { x, z });
    g.add(band(0.17, 0.3, 0.08, m.accent, { x, z }));
    g.add(band(0.17, 1.45, 0.08, m.accent, { x, z }));
    g.add(ogive(0.17, 1.6, 0.4, m.deep, { x, z, curve: 0.9 }));
    const [ux, uz] = [x / d, z / d];
    for (const sy of [0.6, 1.35]) g.add(strut([ux * (R - 0.02), sy, uz * (R - 0.02)], [ux * (d - 0.15), sy, uz * (d - 0.15)], 0.06, m.metal));
  }
  return g;
}

// The starship (Aurora), stage by stage, on the large pad: big and spiky.
//   1 the engines: nine bells under a flared thrust section, four long
//     landing legs (a bulkhead on top while nothing stands on it);
//   2 the fuel tanks: the tall hull, bands, seams, a raceway, a hatch, four
//     great swept fins with sharp tips;
//   3 two side boosters with needle noses and their own fins;
//   4 the crew capsule: a band of framed windows, spiky canards, a long
//     needle nose and its antenna spike.
function starship(m, { stage = 4 } = {}) {
  const g = new THREE.Group();
  const R = 0.76;
  // 1. The engines.
  g.add(bell(0.16, 0.24, 0.24, m));
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU;
    g.add(bell(0.14, 0.24, 0.24, m, { x: Math.sin(a) * 0.45, z: Math.cos(a) * 0.45 }));
  }
  g.add(lathe([[0, 0.22], [0.66, 0.22], [0.88, 0.3], [0.88, 0.52], [R, 0.64], [0, 0.64]], m.dark, { seg: 24 }));
  g.add(band(0.88, 0.34, 0.1, m.accent2, { seg: 24 }));
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + FRONT;
    const [sx, sz] = [Math.sin(a), Math.cos(a)];
    // A long landing leg: a strut out and down to its foot, a brace.
    g.add(strut([sx * 0.76, 0.6, sz * 0.76], [sx * 1.32, 0.04, sz * 1.32], 0.09, m.metal));
    g.add(strut([sx * 0.86, 0.28, sz * 0.86], [sx * 1.18, 0.14, sz * 1.18], 0.05, m.dark));
    g.add(cyl(0.13, 0.05, m.deep, { x: sx * 1.34, z: sz * 1.34 }));
  }
  if (stage < 2) {
    g.add(lathe([[0, 0.64], [R, 0.64], [R * 0.7, 0.76], [0.14, 0.82], [0, 0.82]], m.metal, { seg: 24 }));
    return g;
  }
  // 2. The fuel tanks, and four great swept fins with sharp tips.
  g.add(section(R, 0.64, 1.7, m.hull, { seg: 24 }));
  g.add(band(R, 0.7, 0.1, m.accent, { seg: 24 }));
  g.add(seam(R, 1.1, m.deep, { seg: 24 }));
  g.add(seam(R, 1.55, m.deep, { seg: 24 }));
  g.add(band(R, 2.2, 0.1, m.accent, { seg: 24 }));
  g.add(box(0.08, 1.4, 0.06, m.metal, [Math.sin(FRONT + 1.0) * R, 0.7, Math.cos(FRONT + 1.0) * R], FRONT + 1.0));
  g.add(pane(R + 0.01, FRONT - 0.55, 1.4, 0.16, 0.12, { ...m, glow: m.accent2 }));
  for (let k = 0; k < 4; k++) {
    g.add(bevelFin([[0, 0.1], [0.62, -0.12], [0.58, 0.06], [0.3, 0.5], [0, 1.5]], 0.07, m.accent2, R, (k / 4) * TAU + FRONT + Math.PI / 4, 0.34));
  }
  if (stage === 2 || stage === 3) g.add(lathe([[0, 2.34], [R, 2.34], [R * 0.72, 2.46], [0.16, 2.52], [0, 2.52]], m.metal, { seg: 24 }));
  if (stage < 3) return g;
  // 3. Two side boosters, across the view: needle noses, their own fins.
  for (const s of [-1, 1]) {
    const r = 0.24;
    const d = R + r + 0.04;
    const x = s * d * Math.SQRT1_2;
    const z = -s * d * Math.SQRT1_2;
    g.add(bell(0.15, 0.18, 0.18, m, { x, z }));
    g.add(lathe([[0, 0.16], [r * 0.85, 0.16], [r, 0.26], [r, 2.1], [0, 2.1]], m.hull, { x, z }));
    g.add(band(r, 0.3, 0.09, m.accent, { x, z }));
    g.add(band(r, 1.95, 0.09, m.accent, { x, z }));
    g.add(seam(r, 1.1, m.deep, { x, z }));
    g.add(ogive(r, 2.1, 0.75, m.hull, { x, z, curve: 1.4, tip: 0.004 }));
    const fins = new THREE.Group();
    for (const a of [FRONT, FRONT + Math.PI / 2, FRONT - Math.PI / 2]) fins.add(bevelFin([[0, 0.04], [0.22, -0.08], [0.2, 0.04], [0, 0.6]], 0.04, m.accent2, r, a, 0.22));
    fins.position.set(x, 0, z);
    g.add(fins);
    const [ux, uz] = [x / d, z / d];
    for (const sy of [0.6, 1.8]) g.add(strut([ux * (R - 0.02), sy, uz * (R - 0.02)], [ux * (d - r + 0.02), sy, uz * (d - r + 0.02)], 0.06, m.metal));
  }
  if (stage < 4) return g;
  // 4. The crew capsule: windows, spiky canards, a long needle nose.
  g.add(lathe([[0, 2.34], [R, 2.34], [R * 0.84, 2.76], [0, 2.76]], m.hull, { seg: 24 }));
  for (let k = -2; k <= 2; k++) g.add(pane(R * 0.93, FRONT + k * 0.42, 2.64, 0.13, 0.15, m));
  g.add(band(R * 0.84, 2.72, 0.06, m.accent, { seg: 24 }));
  g.add(ogive(R * 0.84, 2.78, 1.22, m.hull, { seg: 24, curve: 1.7, tip: 0.008, steps: 10 }));
  g.add(ogive(0.12, 2.78 + 1.22 * 0.7, 1.22 * 0.3, m.accent, { tip: 0.004, steps: 4, curve: 1.4 }));
  // Spiky canards, swept up towards the nose.
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + FRONT + Math.PI / 4;
    g.add(bevelFin([[0, 0], [0.42, 0.02], [0.16, 0.16], [0, 0.5]], 0.04, m.accent2, R * 0.78, a, 2.8));
  }
  g.add(cyl(0.016, 0.2, m.metal, { y: 3.96, top: 0.003 }));
  return g;
}

// The night dropship (Nyxara): the dropship with two outboard engine
// nacelles glowing at the back, a dorsal sensor fin and dome, forward
// canards. Added to the dropship model (its own units: cockpit to +z).
function dropshipKit(m) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    // A nacelle along each side, under the tail fins, on a pylon, glowing
    // at the back.
    const nacelle = new THREE.Group();
    nacelle.add(lathe([[0, -0.5], [0.11, -0.5], [0.16, -0.4], [0.16, 0.32], [0.09, 0.48], [0, 0.48]], m.hull, { seg: 12 }));
    nacelle.add(lathe([[0.165, -0.16], [0.165, -0.06]], m.accent, { seg: 12 }));
    nacelle.add(lathe([[0, -0.51], [0.1, -0.51], [0, -0.52]], m.glow, { seg: 12 }));
    nacelle.add(lathe([[0.1, -0.58], [0.13, -0.5], [0.1, -0.45]], m.deep, { seg: 12 }));
    nacelle.rotation.x = Math.PI / 2;
    nacelle.position.set(s * 1.02, 0.38, -0.4);
    g.add(nacelle);
    g.add(box(0.26, 0.08, 0.5, m.dark, [s * 0.86, 0.4, -0.4]));
    // A forward canard by the cockpit, swept back.
    g.add(box(0.36, 0.035, 0.18, m.accent2, [s * 0.7, 0.48, 0.42], s * 0.35));
  }
  // A dorsal sensor fin and dome.
  g.add(bevelFin([[0, 0], [0.5, 0], [0.3, 0.3], [0.05, 0.42]], 0.05, m.accent2, 0, Math.PI, 1.05));
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 6, 0, TAU, 0, Math.PI / 2), m.glow);
  dome.position.set(0, 1.05, 0.3);
  g.add(dome);
  return g;
}

// (The astronaut is in render/crew.js: its own suit colours, not the planet's.)
const astronaut = (m, part) => buildAstronaut(part);
const BUILDERS = { generator, geothermal, pit, hoppers, crystals, moonRocket, heavyRocket, crystalRocket, emberRocket, starship, dropshipKit, astronaut };

// The model of a procedural part, in the colours of `look`. Built once per
// part and look; copies share its geometry (drawing a base again after a
// build makes no new geometry).
const built = new Map();
export function buildProc(part, look = null) {
  const key = `${look?.id ?? 'default'}|${JSON.stringify(part)}`;
  if (!built.has(key)) built.set(key, makeProc(part, look));
  return built.get(key).clone(true);
}

function makeProc(part, look) {
  const build = BUILDERS[part.proc];
  if (!build) throw new Error(`Unknown procedural model: ${part.proc}`);
  let group = build(materials(look ?? DEFAULT_LOOK), part);
  // Rockets: built on the ground, lifted onto their pad, at their size.
  if (part.lift || part.size) {
    const outer = new THREE.Group();
    group.scale.setScalar(part.size ?? 1);
    group.position.y = part.lift ?? 0;
    outer.add(group);
    group = outer;
  }
  group.name ||= `proc-${part.proc}`;
  group.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.material !== materials(look ?? DEFAULT_LOOK).pit;
    o.receiveShadow = true;
  });
  return group;
}

export const PROC_MODELS = Object.keys(BUILDERS);
