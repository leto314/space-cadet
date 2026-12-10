// The crew: blocky astronauts built in code, in the spirit of the Kenney
// figures (boxes, a square head) but in the style of the base: chamfered
// edges like the KayKit modules (flat faces, no curves), a suit inspired by
// NASA's: white with dark bearings at the joints, a life-support backpack,
// a chest control box, and a helmet with a gold visor.
//
//   suits     SUITS: the colours of a suit (white EVA suit, orange launch suit,
//             dark suit): one suit per planet later; a small stripe on the
//             arms and legs is the only difference between crew members
//   personas  PERSONAS: four faces (a man and a woman, lighter and darker
//             skin), each with its hair
//   helmet    on (in the suit's colour, a wide reflective visor), or off
//             where the crew can breathe (planet `air`: Terra, Thalassa, Aurora)
//   lights    small lights on the suit, like the beacons of the buildings:
//             lamps on the helmet (on the shoulders without it), a green
//             status light on the chest, a red beacon blinking on the backpack
//
// Cheap to draw: every colour is painted in the vertices, so every
// astronaut shares four materials (the suit, the glossy visor, the lights,
// the blinking light), and each moving part is one mesh: about 11 meshes,
// 1200 triangles.
// Pivots, named, for poses and animations:
//   legL, legR     at the hips
//   upper          everything above the hips (it breathes, it leans)
//   armL, armR     at the shoulders; foreL, foreR at the elbows
//   head           the head or the helmet, at the neck
// Model units (like the buildings: a module is 1 high, a tile 2 wide); the
// feet on the ground at the origin, facing +z.
//
// (The tests build these models in Node: platform/node.js finds 'three'.)

import * as THREE from 'three';
import { frameTime } from './frameTime.js';
import { leaveOutOfGlow } from './layers.js';
import { createPixels, fill, rect, radialGradient, toTexture } from './pixels.js';

// `blobShadows`: the crew on the island casts no shadow from the sun but has a soft round shadow at its feet
// (the app: the sun's shadows are drawn only when something is built or moved, render/effects.js
// shadowInterval; a walking astronaut's would stay behind). All of them one drawing call.
export const CREW_OPTIONS = { blobShadows: false };

// Size: nearly as high as a module (1), below its roof: bigger than life
// next to the buildings, so it reads on a phone screen, never a giant.
// Drawn `design` high (with the helmet), scaled to `height`.
export const CREW = { height: 0.92, design: 0.975 };

export const SUITS = {
  // The white EVA suit, a gold visor.
  white: { suit: 0xf0f0ec, trim: 0xd3d6da, joint: 0x4b5059, accent: 0xe8742a, glove: 0xe2e2de, boot: 0xd8d9db, sole: 0x3a3d44, pack: 0xf5f5f2, helmet: 0xf3f3ef, visor: 'gold' },
  // The orange launch suit, a dark blue visor.
  orange: { suit: 0xe9742c, trim: 0xcf6226, joint: 0x2e3137, accent: 0xf2f2ee, glove: 0x2b2d32, boot: 0x2b2d32, sole: 0x17181b, pack: 0xe7e7e3, helmet: 0xe9742c, visor: 'dark' },
  // A dark grey suit (not black), orange details, a gold visor.
  dark: { suit: 0x565b65, trim: 0x6b717c, joint: 0x2c2f35, accent: 0xe8742a, glove: 0x3a3d44, boot: 0x3a3d44, sole: 0x1d1f23, pack: 0x60656f, helmet: 0x565b65, visor: 'gold' },
};
export const SUIT_NAMES = Object.keys(SUITS);

// The small stripe on the arms and legs (a crew member from another).
export const STRIPES = { none: null, red: 0xc8372d, blue: 0x2f5fb0, orange: 0xe8742a };

// Visors: their colour at the top (a reflection of the sky) and at the bottom.
const VISORS = {
  gold: { top: 0xfff0c4, mid: 0xd9a23a, bottom: 0x5a3408 },
  dark: { top: 0xcfe6ff, mid: 0x3b6fa8, bottom: 0x0b1018 },
};

export const PERSONAS = {
  man: { skin: 0xeec19c, hair: 0x5a3a22, style: 'short' },
  woman: { skin: 0xf2caa9, hair: 0xa4532a, style: 'bun' },
  man2: { skin: 0x8c5a3b, hair: 0x1d1916, style: 'crop' },
  woman2: { skin: 0x76472d, hair: 0x1a1513, style: 'puff' },
};
export const PERSONA_NAMES = Object.keys(PERSONAS);

// --- Building blocks: pieces painted in their colour, merged per part ---------------

// The two materials every astronaut shares (colours are in the vertices).
const MATERIALS = {};
function material(name) {
  if (!MATERIALS[name]) {
    if (name === 'visor') MATERIALS[name] = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.12, metalness: 0.45 });
    // Lights: plain bright colour, not lit, not tone mapped: they shine and
    // feed the bloom (like the beacons of the buildings, render/beacons.js).
    else if (name === 'lights' || name === 'blink') MATERIALS[name] = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    else MATERIALS[name] = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.72, metalness: 0 });
  }
  return MATERIALS[name];
}
// The blinking lights share one clock: bright for a moment every 2 s.
const BLINK = { period: 2.0, on: 0.3, dim: 0.12 };
const blinkOn = () => frameTime() % BLINK.period < BLINK.on;
// (Set on every copy: clone() does not copy onBeforeRender. The halo, if
// any, shows with the light, from the next frame.)
function blinkTick(mesh, halo = null) {
  mesh.onBeforeRender = () => {
    const on = blinkOn();
    mesh.material.color.setScalar(on ? 1 : BLINK.dim);
    if (halo) halo.visible = on;
  };
}
// Light colours (linear; a little above 1: they glow and keep their hue), and the size of a light.
// The lamps' colour is the planet's (planetLooks.js `crew.lamp`: cold white by default).
const LIGHT = { lamp: 0xeef4ff, ok: [0.25, 1.35, 0.45], warn: [1.5, 0.12, 0.07], size: 0.02 };
const lampLight = (hex) => new THREE.Color(hex ?? LIGHT.lamp).multiplyScalar(1.25).toArray();

// A part being built: pieces of geometry (in the part's own space), each
// with its colour and glow (what gives light: the lighting's glow patch and
// the bloom, render/lighting.js).
function part() {
  const pieces = [];
  const halos = [];
  return {
    // `halo`: a light that gets a soft halo in the view (buildCrew).
    add(geometry, color, { glow = 0, at = [0, 0, 0], turn = null, halo = false, kind = null } = {}) {
      if (halo) halos.push({ at: [...at], kind });
      const g = geometry.index ? geometry.toNonIndexed() : geometry;
      const m = new THREE.Matrix4();
      if (turn) m.makeRotationFromEuler(new THREE.Euler(...turn));
      m.setPosition(...at);
      g.applyMatrix4(m);
      // (A light: [r, g, b] in linear values, above 1 to glow.)
      const c = Array.isArray(color) ? new THREE.Color().setRGB(...color, THREE.LinearSRGBColorSpace) : new THREE.Color(color);
      pieces.push({ g, color: c, glow });
      return this;
    },
    pieces,
    halos,
  };
}

// One mesh from a part's pieces (flat normals, colours, glow).
function meshOf(p, name = 'suit') {
  const count = p.pieces.reduce((n, { g }) => n + g.getAttribute('position').count, 0);
  const position = new Float32Array(count * 3);
  const color = new Float32Array(count * 3);
  const glow = new Float32Array(count);
  let i = 0;
  for (const { g, color: c, glow: gl } of p.pieces) {
    const pos = g.getAttribute('position');
    const cols = g.getAttribute('color');
    for (let v = 0; v < pos.count; v++, i++) {
      position.set([pos.getX(v), pos.getY(v), pos.getZ(v)], i * 3);
      if (cols) color.set([cols.getX(v), cols.getY(v), cols.getZ(v)], i * 3);
      else color.set([c.r, c.g, c.b], i * 3);
      glow[i] = gl;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material(name));
  const lit = name === 'lights' || name === 'blink';
  mesh.castShadow = !lit;
  mesh.receiveShadow = !lit;
  if (lit) mesh.name = name;
  if (p.halos.length) mesh.userData.halos = p.halos;
  return mesh;
}

// A box w x h x d standing on y = 0 (centred in x and z).
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
// A box with its four upright edges cut at 45 degrees (by c), like the
// KayKit modules; `top`: its top edges cut too (by the same amount).
function chamfer(w, h, d, c, { top = 0 } = {}) {
  const outline = (inset) => {
    const [a, b] = [w / 2 - inset, d / 2 - inset];
    const k = Math.max(c - inset, 0.001);
    return [[-a + k, -b], [a - k, -b], [a, -b + k], [a, b - k], [a - k, b], [-a + k, b], [-a, b - k], [-a, -b + k]];
  };
  // Rings from the bottom up: [outline, y].
  const rings = [[outline(0), 0], [outline(0), h - top]];
  if (top) rings.push([outline(top), h]);
  const pos = [];
  const tri = (a, b, c2) => pos.push(...a, ...b, ...c2);
  const P = ([x, z], y) => [x, y, z];
  for (let r = 0; r < rings.length - 1; r++) {
    const [lo, y0] = rings[r];
    const [hi, y1] = rings[r + 1];
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      tri(P(lo[i], y0), P(hi[j], y1), P(lo[j], y0));
      tri(P(lo[i], y0), P(hi[i], y1), P(hi[j], y1));
    }
  }
  // Caps (bottom facing down, top facing up).
  const [bottom] = rings[0];
  const [last, yTop] = rings.at(-1);
  for (let i = 1; i < 7; i++) {
    tri(P(bottom[0], 0), P(bottom[i], 0), P(bottom[i + 1], 0));
    tri(P(last[0], yTop), P(last[i + 1], yTop), P(last[i], yTop));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}
// A small light (an octahedron, like a beacon), radius r.
const bulb = (r = LIGHT.size) => new THREE.OctahedronGeometry(r, 0);

const pivot = (name, [x, y, z], child) => {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(x, y, z);
  if (child) g.add(child);
  return g;
};

// --- The astronaut (design units: feet at 0, the helmet's top at 0.975) ------------

const HIP = 0.34;
const SHOULDER = [0.195, 0.6];
const NECK = 0.675;

function leg(s, stripe, side) {
  const p = part();
  // The boot, its sole and its cuff.
  p.add(chamfer(0.125, 0.09, 0.175, 0.03), s.boot, { at: [0, -HIP, 0.02] });
  p.add(box(0.13, 0.022, 0.18), s.sole, { at: [0, -HIP, 0.02] });
  p.add(chamfer(0.13, 0.025, 0.14, 0.03), s.joint, { at: [0, -HIP + 0.085, 0.005] });
  // The leg, a knee bearing, the stripe on the thigh.
  p.add(chamfer(0.115, 0.245, 0.125, 0.025), s.suit, { at: [0, -HIP + 0.1, 0] });
  p.add(chamfer(0.123, 0.03, 0.133, 0.027), s.trim, { at: [0, -HIP + 0.18, 0] });
  if (stripe) p.add(chamfer(0.121, 0.035, 0.131, 0.027), stripe, { at: [0, -HIP + 0.25, 0] });
  return pivot(side < 0 ? 'legL' : 'legR', [side * 0.072, HIP, 0], meshOf(p));
}

function arm(s, stripe, side, patch) {
  const p = part();
  // The shoulder, the upper arm, its stripe, a mission patch on the left arm.
  p.add(chamfer(0.115, 0.08, 0.125, 0.03, { top: 0.025 }), s.suit, { at: [0, -0.03, 0] });
  p.add(chamfer(0.1, 0.13, 0.108, 0.022), s.suit, { at: [0, -0.16, 0] });
  if (stripe) p.add(chamfer(0.106, 0.03, 0.114, 0.024), stripe, { at: [0, -0.09, 0] });
  if (patch) p.add(box(0.006, 0.05, 0.05), 0x2f5fb0, { at: [side * 0.052, -0.1, 0] }).add(box(0.007, 0.02, 0.02), 0xf2f2ee, { at: [side * 0.052, -0.085, 0] });
  const fore = part();
  fore.add(chamfer(0.108, 0.03, 0.116, 0.024), s.joint, { at: [0, -0.02, 0] });
  fore.add(chamfer(0.094, 0.11, 0.1, 0.02), s.suit, { at: [0, -0.12, 0] });
  fore.add(chamfer(0.104, 0.028, 0.11, 0.022), s.trim, { at: [0, -0.145, 0] });
  // The glove.
  fore.add(chamfer(0.088, 0.085, 0.1, 0.025, { top: 0.015 }), s.glove, { at: [0, -0.225, 0.004] });
  const foreArm = pivot(side < 0 ? 'foreL' : 'foreR', [0, -0.16, 0], meshOf(fore));
  foreArm.children[0].name = side < 0 ? 'handL' : 'handR';
  const g = pivot(side < 0 ? 'armL' : 'armR', [side * SHOULDER[0], SHOULDER[1] - HIP, 0], meshOf(p)); // (in the upper body's space)
  g.add(foreArm);
  return g;
}

function torso(s) {
  const p = part();
  const y = -HIP; // from the hips, in the hips' space
  // Hips, the waist bearing, the chest.
  p.add(chamfer(0.28, 0.09, 0.17, 0.04), s.suit, { at: [0, y + 0.29, 0] });
  p.add(chamfer(0.27, 0.03, 0.165, 0.04), s.joint, { at: [0, y + 0.375, 0] });
  p.add(chamfer(0.32, 0.245, 0.2, 0.055, { top: 0.035 }), s.suit, { at: [0, y + 0.4, 0] });
  // The chest control box: a screen, a light, a knob.
  p.add(chamfer(0.16, 0.075, 0.05, 0.015, { top: 0.01 }), s.trim, { at: [0, y + 0.445, 0.09] });
  p.add(box(0.07, 0.032, 0.01), 0x1d2a36, { at: [-0.03, y + 0.478, 0.116] });
  p.add(box(0.026, 0.026, 0.012), s.joint, { at: [0.045, y + 0.479, 0.116] });
  p.add(box(0.03, 0.022, 0.02), s.accent, { at: [0.02, y + 0.452, 0.118] });
  // The collar.
  p.add(chamfer(0.19, 0.04, 0.17, 0.045), s.joint, { at: [0, y + NECK - 0.04, 0] });
  // The backpack (life support): its box, a cap, vents, an accent tab.
  p.add(chamfer(0.3, 0.31, 0.13, 0.03, { top: 0.02 }), s.pack, { at: [0, y + 0.37, -0.16] });
  p.add(chamfer(0.22, 0.04, 0.09, 0.02), s.trim, { at: [0, y + 0.68, -0.16] });
  for (const k of [0, 1]) p.add(box(0.16, 0.014, 0.01), s.joint, { at: [0, y + 0.44 + k * 0.035, -0.228] });
  p.add(box(0.045, 0.06, 0.02), s.accent, { at: [0.1, y + 0.58, -0.225] });
  // The beacon's mast on the backpack.
  p.add(box(0.016, 0.06, 0.016), s.joint, { at: [-0.1, y + 0.72, -0.19] });
  return meshOf(p);
}

// The lights on the suit (in the upper body's space): the chest status
// light, lamps on the shoulders when there is no helmet (the helmet has its
// own); and the beacon blinking on top of the backpack.
function suitLights(withHelmet, lamp) {
  const y = -HIP;
  const steady = part();
  steady.add(bulb(0.017), LIGHT.ok, { at: [0.045, y + 0.492, 0.124] });
  if (!withHelmet) for (const x of [-0.16, 0.16]) steady.add(bulb(0.019), lampLight(lamp), { at: [x, y + 0.64, 0.07] });
  const blink = part();
  blink.add(bulb(0.024), LIGHT.warn, { at: [-0.1, y + 0.79, -0.19], halo: true, kind: 'warn' });
  return [meshOf(steady, 'lights'), meshOf(blink, 'blink')];
}

// The head: face, hair (its style), no helmet.
function head(persona) {
  const { skin, hair, style } = persona;
  const p = part();
  const mouth = new THREE.Color(skin).multiplyScalar(0.72);
  p.add(chamfer(0.2, 0.2, 0.19, 0.03), skin, { at: [0, 0.01, 0] });
  p.add(box(0.05, 0.035, 0.04), skin, { at: [0, -0.005, 0] }); // the neck
  // Eyes, brows, a smile.
  for (const x of [-0.047, 0.047]) {
    p.add(box(0.032, 0.036, 0.01), 0x1c1a1e, { at: [x, 0.1, 0.094] });
    p.add(box(0.04, 0.012, 0.01), hair, { at: [x, 0.148, 0.095] });
  }
  p.add(box(0.05, 0.012, 0.01), mouth, { at: [0, 0.052, 0.094] });
  // Hair.
  if (style === 'puff') {
    p.add(box(0.214, 0.035, 0.04), hair, { at: [0, 0.18, 0.078] });
    for (const x of [-0.104, 0.104]) p.add(box(0.012, 0.08, 0.09), hair, { at: [x, 0.1, 0.02] });
  }
  if (style === 'short') {
    p.add(chamfer(0.215, 0.05, 0.205, 0.035), hair, { at: [0, 0.19, 0] });
    p.add(box(0.214, 0.13, 0.05), hair, { at: [0, 0.08, -0.08] });
    p.add(box(0.214, 0.035, 0.05), hair, { at: [0, 0.175, 0.08] });
    for (const x of [-0.104, 0.104]) p.add(box(0.012, 0.06, 0.05), hair, { at: [x, 0.12, 0.04] });
  }
  // A full, rounded afro: wider than the head, over its top, sides and back.
  if (style === 'puff') p.add(chamfer(0.255, 0.15, 0.21, 0.065, { top: 0.055 }), hair, { at: [0, 0.135, -0.03] });
  if (style === 'bun') {
    p.add(chamfer(0.216, 0.048, 0.206, 0.035), hair, { at: [0, 0.19, 0] });
    p.add(box(0.216, 0.17, 0.05), hair, { at: [0, 0.04, -0.082] });
    for (const x of [-0.105, 0.105]) p.add(box(0.014, 0.13, 0.09), hair, { at: [x, 0.07, 0.02] });
    p.add(box(0.15, 0.03, 0.05), hair, { at: [0.02, 0.17, 0.08] });
    p.add(chamfer(0.1, 0.08, 0.08, 0.025, { top: 0.02 }), hair, { at: [0, 0.17, -0.13] });
  }
  // A short crop: close on the top and the sides, a straight line in front.
  if (style === 'crop') {
    p.add(chamfer(0.208, 0.03, 0.198, 0.032), hair, { at: [0, 0.2, 0] });
    p.add(box(0.208, 0.1, 0.045), hair, { at: [0, 0.11, -0.078] });
    p.add(box(0.208, 0.022, 0.03), hair, { at: [0, 0.19, 0.085] });
    for (const x of [-0.1, 0.1]) p.add(box(0.012, 0.07, 0.11), hair, { at: [x, 0.13, 0.0] });
  }
  const mesh = meshOf(p);
  // A little big for the body, like the Kenney figures (it reads from afar).
  mesh.scale.setScalar(1.15);
  return mesh;
}

// The helmet: an octagonal dome (flat faces like the KayKit modules, round
// from afar) in the suit's colour, a wide reflective visor across three of
// its faces in a frame, two lamps on top. Meshes: the shell, the glossy
// visor, the lamps' lights.
const HELMET = {
  // Its profile, [radius (to a corner), y] from the neck up.
  profile: [[0.1, -0.01], [0.14, 0], [0.16, 0.04], [0.165, 0.12], [0.16, 0.19], [0.14, 0.24], [0.1, 0.278], [0.05, 0.296], [0, 0.3]],
  visor: [0.045, 0.225], // the visor from y to y
  faces: 3, // the visor covers the front face and one each side
};
// A piece of the helmet's shape between heights y0 and y1, pushed out by
// `out`, over `faces` faces centred on the front (8: all round).
function dome(y0, y1, out, faces = 8) {
  const { profile } = HELMET;
  const at = (y) => {
    for (let i = 1; i < profile.length; i++) {
      const [r0, a] = profile[i - 1];
      const [r1, b] = profile[i];
      if (y <= b) return r0 + ((r1 - r0) * (y - a)) / (b - a);
    }
    return 0;
  };
  const points = [y0, ...profile.map(([, y]) => y).filter((y) => y > y0 && y < y1), y1].map((y) => new THREE.Vector2(at(y) + out, y));
  const phi = (Math.PI / 4) * faces;
  // Faces centred on the front (+z): corners at +-22.5 degrees.
  return new THREE.LatheGeometry(points, faces, faces === 8 ? Math.PI / 8 : -phi / 2, phi);
}
// The visor's colours: a sky reflection at the top, its colour in the
// middle, dark at the bottom; a soft glint up on the left.
function shadeVisor(geometry, v) {
  const pos = geometry.getAttribute('position');
  const [top, mid, bottom] = [v.top, v.mid, v.bottom].map((c) => new THREE.Color(c));
  const [y0, y1] = HELMET.visor;
  const colors = [];
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - y0) / (y1 - y0);
    if (t < 0.55) c.copy(bottom).lerp(mid, t / 0.55);
    else c.copy(mid).lerp(top, (t - 0.55) / 0.45);
    if (pos.getX(i) < -0.03 && t > 0.55) c.lerp(new THREE.Color(0xffffff), 0.35);
    colors.push(c.r, c.g, c.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}
function helmet(s, lamp) {
  const [y0, y1] = HELMET.visor;
  const shell = part();
  shell.add(dome(-0.01, 0.3, 0), s.helmet);
  // The frame round the visor, a little wider than it.
  shell.add(dome(y0 - 0.018, y1 + 0.016, 0.004, HELMET.faces + 0.3), s.trim);
  // Lamps on both sides of the top.
  for (const x of [-0.1, 0.1]) shell.add(chamfer(0.05, 0.045, 0.07, 0.012), s.trim, { at: [x, 0.245, 0.04] });
  const visor = part();
  visor.add(shadeVisor(dome(y0, y1, 0.009, HELMET.faces), VISORS[s.visor]), 0xffffff);
  const lights = part();
  for (const x of [-0.1, 0.1]) lights.add(bulb(0.022), lampLight(lamp), { at: [x, 0.267, 0.08], halo: true, kind: 'lamp' });
  const g = new THREE.Group();
  g.add(meshOf(shell), meshOf(visor, 'visor'), meshOf(lights, 'lights'));
  return g;
}

// A tablet (held in the right hand).
function tablet() {
  const p = part();
  p.add(chamfer(0.13, 0.014, 0.1, 0.012), 0x2b2f36);
  p.add(box(0.105, 0.004, 0.076), 0x8fe8ff, { at: [0, 0.014, 0], glow: 1.1 });
  const mesh = meshOf(p);
  mesh.name = 'tablet';
  return mesh;
}

// A crate carried in both hands (the cargo handler), hidden until it is
// picked up (in the upper body's space, in front of the chest).
function crate() {
  const p = part();
  p.add(chamfer(0.2, 0.15, 0.16, 0.02, { top: 0.012 }), 0xc98a3c);
  p.add(box(0.205, 0.03, 0.165), 0x8a5a24, { at: [0, 0.06, 0] });
  const mesh = meshOf(p);
  mesh.name = 'crate';
  mesh.position.set(0, 0.12, 0.22);
  mesh.visible = false;
  return mesh;
}

// A lantern held in the right hand (the night watch), hidden until lit: a
// dark frame and a glowing core in the planet's lamp colour (its halo and
// its light on the ground are added by the view, buildCrew).
function lantern(lamp) {
  const frame = part();
  frame.add(chamfer(0.07, 0.012, 0.07, 0.015), 0x2b2f36, { at: [0, -0.012, 0] });
  frame.add(chamfer(0.07, 0.012, 0.07, 0.015), 0x2b2f36, { at: [0, 0.1, 0] });
  for (const [x, z] of [[-0.03, -0.03], [0.03, -0.03], [-0.03, 0.03], [0.03, 0.03]]) frame.add(box(0.01, 0.1, 0.01), 0x2b2f36, { at: [x, 0, z] });
  frame.add(box(0.012, 0.04, 0.012), 0x2b2f36, { at: [0, 0.11, 0] });
  const core = part();
  // (A soft glow, not a hot spot: dimmer than the helmet lamps.)
  const soft = new THREE.Color(lamp ?? LIGHT.lamp).multiplyScalar(0.8).toArray();
  core.add(chamfer(0.05, 0.085, 0.05, 0.012), soft, { at: [0, 0.006, 0], halo: true, kind: 'lantern' });
  const g = new THREE.Group();
  g.name = 'lantern';
  g.add(meshOf(frame), meshOf(core, 'lights'));
  g.position.set(0, -0.3, 0.03);
  g.visible = false;
  return g;
}

// An astronaut: `persona` (PERSONAS), `suit` (SUITS), `stripe` (STRIPES),
// `helmet` (on or off), `lamp` (the colour of its lamps), holding a tablet
// or not, carrying a crate now and then or not, a lantern at night or not.
export function buildAstronaut({ persona = 'man', suit = 'white', stripe = 'none', helmet: withHelmet = true, tablet: withTablet = false, crate: withCrate = false, lantern: withLantern = false, lamp = LIGHT.lamp } = {}) {
  const s = SUITS[suit];
  const who = PERSONAS[persona];
  if (!s) throw new Error(`Unknown suit: ${suit}`);
  if (!who) throw new Error(`Unknown persona: ${persona}`);
  const band = STRIPES[stripe] ?? null;
  const root = new THREE.Group();
  root.name = `astronaut-${persona}`;
  const scaled = new THREE.Group();
  scaled.scale.setScalar(CREW.height / CREW.design);
  root.add(scaled);
  const upper = pivot('upper', [0, HIP, 0], torso(s));
  upper.add(...suitLights(withHelmet, lamp));
  const neck = pivot('head', [0, NECK - HIP, 0], withHelmet ? helmet(s, lamp) : head(who));
  upper.add(neck, arm(s, band, -1, true), arm(s, band, 1, false));
  scaled.add(leg(s, band, -1), leg(s, band, 1), upper);
  if (withTablet) {
    const t = tablet();
    t.position.set(0, -0.2, 0.07);
    t.rotation.set(1.2, 0, 0);
    scaled.getObjectByName('foreR').add(t);
  }
  if (withCrate) upper.add(crate());
  if (withLantern) scaled.getObjectByName('foreR').add(lantern(lamp));
  Object.assign(root.userData, { persona, suit, helmet: withHelmet });
  pose(root, withTablet ? 'tablet' : 'rest');
  return root;
}

// --- Poses ------------------------------------------------------------------------------

// The angles of a pose: { armL: [x, y, z], foreL: [x, y, z], ..., head, upper }.
export const POSES = {
  // Standing, arms a little away from the body.
  rest: { armL: [0.05, 0, -0.12], armR: [0.05, 0, 0.12], foreL: [-0.2, 0, 0], foreR: [-0.2, 0, 0] },
  // Reading a tablet held in the right hand, head down to it.
  tablet: { armL: [0.05, 0, -0.12], armR: [-0.3, 0, 0.1], foreL: [-0.2, 0, 0], foreR: [-1.2, 0, 0], head: [0.25, -0.1, 0] },
  // One hand raised (a wave).
  wave: { armL: [0.05, 0, -0.12], armR: [0, 0, 2.5], foreL: [-0.2, 0, 0], foreR: [0, 0, 0.35] },
  // Hands on the hips, looking up.
  lookUp: { armL: [0.1, 0, -0.55], armR: [0.1, 0, 0.55], foreL: [-0.9, 0, 0.9], foreR: [-0.9, 0, -0.9], head: [-0.3, 0.15, 0], upper: [-0.05, 0, 0] },
  // Pointing somewhere, the other hand on the hip.
  point: { armL: [0.1, 0, -0.55], armR: [-1.4, 0.1, 0.1], foreL: [-0.9, 0, 0.9], foreR: [-0.1, 0, 0], head: [0, 0.12, 0] },
};

// Sets `astronaut` in pose `name` (POSES); the idle animation moves around it.
export function pose(astronaut, name) {
  const p = POSES[name];
  if (!p) throw new Error(`Unknown pose: ${name}`);
  for (const node of ['armL', 'armR', 'foreL', 'foreR', 'head', 'upper', 'legL', 'legR']) {
    const o = astronaut.getObjectByName(node);
    if (o) o.rotation.fromArray(p[node] ?? [0, 0, 0]);
  }
  astronaut.userData.pose = name;
  return astronaut;
}

// An astronaut, built once per kind and copied (copies share geometry and
// the two materials).
const built = new Map();
export function crewModel(options) {
  const key = JSON.stringify(options);
  if (!built.has(key)) built.set(key, buildAstronaut(options));
  const copy = built.get(key).clone(true);
  copy.traverse((o) => { if (o.name === 'blink') blinkTick(o); });
  return copy;
}

// --- Moving: walking, working ------------------------------------------------------------

const NODES = ['armL', 'armR', 'foreL', 'foreR', 'head', 'upper', 'legL', 'legR'];
const ZERO = [0, 0, 0];
const smooth = (t) => t * t * (3 - 2 * t);

// Work loops, one per role: poses held for a while (seconds), blended from
// one to the next. A pose: angles of the pivots (POSES), `dip` (the body
// lowered, design units), `crate` (carried), `shake` (a drill in the hands).
const P = {
  rest: POSES.rest,
  hips: { ...POSES.lookUp, head: [0, 0.35, 0] },
  hipsLeft: { ...POSES.lookUp, head: [0.05, -0.5, 0] },
  point: POSES.point,
  repairA: { armL: [-1.15, 0, -0.1], armR: [-1.45, 0, 0.1], foreL: [-0.55, 0, 0], foreR: [-0.25, 0, 0], head: [0.25, 0, 0], upper: [0.15, 0, 0] },
  repairB: { armL: [-1.45, 0, -0.1], armR: [-1.15, 0, 0.1], foreL: [-0.25, 0, 0], foreR: [-0.55, 0, 0], head: [0.22, 0.05, 0], upper: [0.15, 0, 0] },
  checkUp: { armL: [0.1, 0, -0.5], armR: [-0.4, 0, 0.2], foreL: [-0.9, 0, 0.9], foreR: [-1.1, 0, 0], head: [-0.35, 0.1, 0], upper: [-0.05, 0, 0] },
  bend: { armL: [-0.55, 0, -0.12], armR: [-0.55, 0, 0.12], foreL: [-0.35, 0, 0], foreR: [-0.35, 0, 0], head: [0.35, 0, 0], upper: [0.55, 0, 0], dip: 0.04 },
  lift: { armL: [-0.75, 0, -0.3], armR: [-0.75, 0, 0.3], foreL: [-1.05, 0, 0], foreR: [-1.05, 0, 0], head: [0.05, 0, 0], upper: [0.05, 0, 0], crate: true },
  push: { armL: [-1.4, 0, -0.18], armR: [-1.4, 0, 0.18], foreL: [-0.3, 0, 0], foreR: [-0.3, 0, 0], head: [0.1, 0, 0], upper: [0.2, 0, 0], crate: true },
  read: POSES.tablet,
  readUp: { ...POSES.tablet, head: [-0.3, 0.15, 0] },
  tap: { ...POSES.tablet, armL: [-0.55, 0, -0.05], foreL: [-1.2, 0.3, 0], head: [0.3, 0, 0] },
  plantA: { armL: [-0.7, 0, -0.15], armR: [-0.45, 0, 0.15], foreL: [-0.4, 0, 0], foreR: [-0.6, 0, 0], head: [0.45, 0, 0], upper: [0.65, 0, 0], dip: 0.06 },
  plantB: { armL: [-0.45, 0, -0.15], armR: [-0.7, 0, 0.15], foreL: [-0.6, 0, 0], foreR: [-0.4, 0, 0], head: [0.45, 0.1, 0], upper: [0.65, 0, 0], dip: 0.06 },
  wipe: { armL: [0.05, 0, -0.12], armR: [-1.6, 0, 0.35], foreL: [-0.2, 0, 0], foreR: [-1.6, 0, 0], head: [0.05, 0.2, 0] },
  grip: { armL: [-0.95, 0.2, -0.2], armR: [-0.95, -0.2, 0.2], foreL: [-0.75, 0, 0], foreR: [-0.75, 0, 0], head: [0.15, 0, 0], upper: [0.12, 0, 0], shake: true },
  look: { ...POSES.lookUp },
  pointUp: { armL: [0.1, 0, -0.55], armR: [-2.6, 0, 0.15], foreL: [-0.9, 0, 0.9], foreR: [-0.1, 0, 0], head: [-0.45, 0.1, 0], upper: [-0.05, 0, 0] },
  salute: { armL: [0.05, 0, -0.12], armR: [-1.7, 0, 0.75], foreL: [-0.2, 0, 0], foreR: [-2.1, 0, 0], head: [-0.1, 0, 0] },
  lookAround: { ...POSES.rest, head: [0, 0.6, 0] },
  wave: { armL: [0.05, 0, -0.12], armR: [0, 0, 2.5], foreL: [-0.2, 0, 0], foreR: [0, 0, 0.35], wave: true },
  stretch: { armL: [-2.9, 0, -0.35], armR: [-2.9, 0, 0.35], foreL: [-0.2, 0, 0], foreR: [-0.2, 0, 0], head: [-0.25, 0, 0], upper: [-0.08, 0, 0] },
};
export const WORK = {
  commander: [['hips', 3], ['point', 1.6], ['hipsLeft', 2.2], ['hips', 2]],
  engineer: [['repairA', 0.5], ['repairB', 0.5], ['repairA', 0.5], ['repairB', 0.5], ['repairA', 0.5], ['checkUp', 2]],
  cargo: [['bend', 1.1], ['lift', 1.4], ['push', 1.1], ['rest', 1.6]],
  scientist: [['read', 2.6], ['readUp', 1.5], ['tap', 1.2], ['read', 1.5]],
  botanist: [['plantA', 0.8], ['plantB', 0.8], ['plantA', 0.8], ['plantB', 0.8], ['wipe', 1.4], ['rest', 1.2]],
  miner: [['grip', 3], ['checkUp', 1.8], ['grip', 2]],
  pilot: [['look', 2.8], ['pointUp', 1.5], ['look', 1.5], ['salute', 1.3]],
  free: [['rest', 2.2], ['lookAround', 2], ['wave', 1.8], ['rest', 1.5], ['stretch', 1.4]],
};
const BLEND = 0.45; // seconds from one pose to the next

// The pose of `role`'s work loop at time t (seconds): its pivots blended
// between two keyframes.
function workPose(role, t) {
  const loop = WORK[role] ?? WORK.free;
  const total = loop.reduce((sum, [, d]) => sum + d, 0);
  let left = ((t % total) + total) % total;
  let i = 0;
  while (left >= loop[i][1]) { left -= loop[i][1]; i++; }
  const now = P[loop[i][0]];
  const before = P[loop[(i + loop.length - 1) % loop.length][0]];
  const k = smooth(Math.min(1, left / BLEND));
  const out = { dip: (before.dip ?? 0) + ((now.dip ?? 0) - (before.dip ?? 0)) * k, crate: k > 0.5 ? !!now.crate : !!before.crate, shake: !!now.shake, wave: !!now.wave };
  for (const n of NODES) {
    const a = before[n] ?? ZERO;
    const b = now[n] ?? ZERO;
    out[n] = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  }
  return out;
}

// Walking, calmly: long slow strides, the arms swinging a little, the body
// swaying, the head glancing around now and then. `distance`: world units
// walked. Under low gravity (engine/life.js GAIT.hop) it hops instead: both
// feet together, long slow bounds (`hop`: { height, time, length }).
const STRIDE = 0.74;
function walkPose(distance, t, phase, hop = null) {
  if (hop) {
    const k = (distance / hop.length) % 1; // where in the bound
    const up = 4 * k * (1 - k); // 0 on the ground, 1 at the top
    return {
      legL: [-0.35 * up, 0, -0.05], legR: [-0.35 * up, 0, 0.05],
      armL: [-0.3, 0, -0.5 - 0.25 * up], armR: [-0.3, 0, 0.5 + 0.25 * up],
      foreL: [-0.4, 0, 0], foreR: [-0.4, 0, 0],
      upper: [0.12 - 0.08 * up, 0, 0], head: [-0.05, 0, 0],
      bob: hop.height * up, dip: 0.03 * (1 - up) * (k < 0.08 || k > 0.92 ? 1 : 0),
    };
  }
  const ph = (distance / STRIDE) * Math.PI * 2;
  const sw = Math.sin(ph);
  const glance = Math.sin(t * 0.37 + phase) > 0.7 ? 0.35 * Math.sin(t * 0.9 + phase) : 0;
  return {
    legL: [-0.42 * sw, 0, 0], legR: [0.42 * sw, 0, 0],
    armL: [0.3 * sw, 0, -0.12], armR: [-0.3 * sw, 0, 0.12],
    foreL: [-0.28, 0, 0], foreR: [-0.28, 0, 0],
    upper: [0.04, 0, 0.03 * Math.sin(ph / 2)], head: [-0.03, glance, 0],
    bob: Math.abs(Math.cos(ph)) * 0.012,
  };
}

// Climbing: reaching up one hand after the other, the legs stepping.
function climbPose(k, t) {
  const s = Math.sin(k * Math.PI * 6);
  return {
    armL: [-2.6 + 0.3 * s, 0, -0.15], armR: [-2.6 - 0.3 * s, 0, 0.15], foreL: [-0.5, 0, 0], foreR: [-0.5, 0, 0],
    legL: [-0.6 * Math.max(0, s), 0, 0], legR: [-0.6 * Math.max(0, -s), 0, 0], upper: [0.1, 0, 0], head: [-0.3, 0, 0],
  };
}

// A stop on the night watch: the lantern raised, looking round; without a
// lantern (where it is day): checking things, hands on the hips, looking
// round, now and then leaning in to look closer.
function lookPose(t, phase, lamp) {
  const turn = 0.55 * Math.sin(t * 0.6 + phase);
  if (lamp) return { ...POSES.rest, armR: [-1.3, 0, 0.15], foreR: [-0.7, 0, 0], head: [-0.1, turn, 0] };
  const lean = Math.max(0, Math.sin(t * 0.45 + phase * 2)) ** 2;
  return { ...POSES.lookUp, head: [0.25 * lean, turn * (1 - lean), 0], upper: [0.35 * lean, 0, 0], dip: 0.02 * lean };
}

// Sets an astronaut's pivots to a pose (angles as above; breathing on top).
function applyPose(a, nodes, p, t, phase) {
  const breath = Math.sin(t * 1.7 + phase);
  for (const n of NODES) if (nodes[n]) nodes[n].rotation.fromArray(p[n] ?? ZERO);
  nodes.upper.position.y = nodes.restY + breath * 0.004 - (p.dip ?? 0);
  nodes.upper.rotation.x += breath * 0.01;
  if (p.shake) {
    nodes.upper.position.x = Math.sin(t * 61 + phase) * 0.004;
    nodes.armL.rotation.x += Math.sin(t * 57) * 0.03;
    nodes.armR.rotation.x += Math.sin(t * 53) * 0.03;
  } else nodes.upper.position.x = 0;
  if (p.wave) nodes.foreR.rotation.z += 0.4 * Math.sin(t * 9);
  if (nodes.crate) nodes.crate.visible = !!p.crate;
  a.children[0].position.y = p.bob ?? 0;
}

// --- The crew on the island (engine/crew.js: who; engine/walk.js: where) ------------------

const STRIPE_NAMES = ['none', 'red', 'blue', 'orange'];

// Soft halos round the lights that have one (helmet lamps, in their colour;
// the beacon, blinking with its light): wide and faint, not a bright spot.
// Sizes (design units) and strengths of the halos: the lantern's wide and faint.
const HALO = { lamp: 0.42, warn: 0.36, lantern: 1.3, warnColor: 0xff4a3a, strength: { lamp: 0.3, warn: 0.3, lantern: 0.14 } };
function addHalos(astronaut, halo, lamp) {
  astronaut.traverse((o) => {
    for (const { at, kind } of o.userData.halos ?? []) {
      const warn = kind === 'warn';
      const sprite = halo(warn ? HALO.warnColor : lamp ?? LIGHT.lamp, warn ? HALO.warn : kind === 'lantern' ? HALO.lantern : HALO.lamp, HALO.strength[kind] ?? 0.3);
      sprite.position.fromArray(at);
      if (warn) blinkTick(o, sprite);
      o.add(sprite);
    }
  });
}

// A newcomer pops in; an astronaut with no way (unstuck) pops out at home
// and in at its post: from nothing to its size with a little overshoot.
const POP = 0.5;
const popIn = (k) => (k >= 1 ? 1 : Math.max(0.001, 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2));

// Jumps at work, now and then (some roles), more often where gravity is
// low: a small crouch, up with the arms raised, a soft landing. How often
// (seconds between two) at 1 g; the push is engine/life.js GAIT.jump.
const JUMPERS = { free: 1, pilot: 1, commander: 0.6, scientist: 0.4, cargo: 0.4 };
const JUMP_EVERY = 26;
function jumpAt(t, phase, role, hop, g) {
  const often = JUMPERS[role];
  if (!often) return null;
  const period = (JUMP_EVERY * (0.3 + 0.7 * g)) / often + hop.time;
  const k = (t + phase * 7.3) % period;
  const crouch = 0.25;
  if (k < crouch) return { y: 0, dip: 0.05 * Math.sin((k / crouch) * Math.PI), arms: 0 };
  const air = k - crouch;
  if (air < hop.time) {
    const v = (2 * hop.height) / (hop.time / 2);
    const y = v * air - 0.5 * (v / (hop.time / 2)) * air * air;
    return { y: Math.max(0, y), dip: 0, arms: Math.sin((air / hop.time) * Math.PI) };
  }
  const land = air - hop.time;
  if (land < 0.25) return { y: 0, dip: 0.05 * Math.sin((land / 0.25) * Math.PI), arms: 0 };
  return null;
}


// --- One mesh per material for a whole astronaut ------------------------------------------
// Each moving part is a mesh of its own (about 11 an astronaut: a drawing call each, twice a picture with the
// glow). On the island they are merged into one mesh per material (suit, visor, lights, blinking light), each
// vertex following its part's pivot (three.js skinning, one bone per vertex, all its weight): the same
// astronaut, the same poses, 4 calls. The parts are left as empty objects (the pivots, the crate and the
// lantern, shown and hidden as before: a hidden one is shrunk to nothing, its halos hidden with it).
const BONES = ['upper', 'legL', 'legR', 'armL', 'armR', 'foreL', 'foreR', 'head', 'crate', 'lantern'];
const TOGGLED = ['crate', 'lantern'];
// (The bones in a set order: the astronaut's scaled body, then its pivots as met going through it. A copy
// finds its own the same way.)
function boneList(a) {
  const bones = [a.children[0]];
  a.traverse((o) => { if (BONES.includes(o.name)) bones.push(o); });
  return bones;
}
function rig(a) {
  a.updateMatrixWorld(true);
  const toRoot = a.matrixWorld.clone().invert();
  const bones = boneList(a);
  const boneOf = new Map(bones.map((b, i) => [b, i]));
  const meshes = [];
  a.traverse((o) => { if (o.isMesh) meshes.push(o); });
  // Per material: [{ mesh, bone }].
  const byMaterial = new Map();
  for (const mesh of meshes) {
    let b = mesh;
    while (b && !boneOf.has(b)) b = b.parent;
    if (!byMaterial.has(mesh.material)) byMaterial.set(mesh.material, []);
    byMaterial.get(mesh.material).push({ mesh, bone: boneOf.get(b) ?? 0 });
  }
  const merged = [];
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  for (const [material, list] of byMaterial) {
    const count = list.reduce((n, { mesh }) => n + mesh.geometry.getAttribute('position').count, 0);
    const position = new Float32Array(count * 3);
    const color = new Float32Array(count * 3);
    const glow = new Float32Array(count);
    const skinIndex = new Uint16Array(count * 4);
    const skinWeight = new Float32Array(count * 4);
    let i = 0;
    for (const { mesh, bone } of list) {
      m.multiplyMatrices(toRoot, mesh.matrixWorld);
      const g = mesh.geometry;
      const pos = g.getAttribute('position');
      const col = g.getAttribute('color');
      const gl = g.getAttribute('glow');
      for (let k = 0; k < pos.count; k++, i++) {
        v.fromBufferAttribute(pos, k).applyMatrix4(m);
        position.set([v.x, v.y, v.z], i * 3);
        if (col) color.set([col.getX(k), col.getY(k), col.getZ(k)], i * 3);
        glow[i] = gl ? gl.getX(k) : 0;
        skinIndex[i * 4] = bone;
        skinWeight[i * 4] = 1;
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geometry.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
    geometry.computeVertexNormals();
    const lit = material === MATERIALS.lights || material === MATERIALS.blink;
    const name = material === MATERIALS.blink ? 'blink' : material === MATERIALS.lights ? 'lights' : material === MATERIALS.visor ? 'visor' : 'suit';
    merged.push({ geometry, material, lit, name });
  }
  // The parts become empty objects in their place (their children, the halos, stay with them).
  let warnHalo = null;
  for (const mesh of meshes) {
    const holder = new THREE.Object3D();
    holder.name = mesh.name === 'blink' || mesh.name === 'lights' ? '' : mesh.name;
    holder.position.copy(mesh.position);
    holder.quaternion.copy(mesh.quaternion);
    holder.scale.copy(mesh.scale);
    holder.visible = mesh.visible;
    holder.userData = mesh.userData;
    const parent = mesh.parent;
    parent.children[parent.children.indexOf(mesh)] = holder;
    holder.parent = parent;
    mesh.parent = null;
    for (const child of [...mesh.children]) {
      holder.add(child);
      if (mesh.name === 'blink' && child.isSprite) { warnHalo = child; child.userData.warnHalo = true; }
    }
    if (boneOf.has(mesh)) bones[boneOf.get(mesh)] = holder;
  }
  a.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  for (const { geometry, material, lit, name } of merged) {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.castShadow = !lit && !CREW_OPTIONS.blobShadows;
    mesh.receiveShadow = !lit;
    // (The suit and visor do not shine: left out of the glow buffer, render/layers.js.)
    if (!lit) leaveOutOfGlow(mesh);
    a.add(mesh);
    mesh.bind(skeleton);
    if (name === 'blink') blinkTick(mesh, warnHalo);
  }
  return a;
}
// An astronaut merged (rig), built once per kind and copied: the copies share the merged geometry, each has its
// own skeleton (its own pivots). Merging takes a while on a phone: the crew is drawn again after every build.
const rigged = new Map();
function riggedAstronaut(options, halo, lamp) {
  const key = `${JSON.stringify(options)}|${!!halo}`;
  if (!rigged.has(key)) {
    const a = crewModel(options);
    if (halo) addHalos(a, halo, lamp);
    rigged.set(key, rig(a));
  }
  const template = rigged.get(key);
  const copy = template.clone(true);
  let inverses = null;
  template.traverse((o) => { if (o.isSkinnedMesh) inverses ??= o.skeleton.boneInverses; });
  const skeleton = new THREE.Skeleton(boneList(copy), inverses.map((m) => m.clone()));
  let warnHalo = null;
  copy.traverse((o) => { if (o.isSprite && o.userData.warnHalo) warnHalo = o; });
  copy.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.bind(skeleton, o.bindMatrix);
    if (o.name === 'blink') blinkTick(o, warnHalo);
  });
  return copy;
}

// After a pose: the crate and the lantern, hidden, shrunk to nothing (they are part of the merged meshes).
function syncToggled(nodes) {
  for (const name of TOGGLED) {
    const o = nodes[name];
    if (o) o.scale.setScalar(o.visible ? 1 : 1e-4);
  }
}

// The crew's soft shadows: a dark disc fading out, one per crew member, all in one mesh (instances).
let blobLook = null; // { geometry, material }: shared by every crew drawn (never disposed: its shader stays)
function blobShadows(count) {
  if (!blobLook) {
    const size = 64;
    const pixels = createPixels(size, size);
    const c = size / 2;
    fill(pixels, rect(0, 0, size, size), radialGradient(c, c, 0, c, c, c, [[0, [0, 0, 0, 1]], [0.45, [0, 0, 0, 0.7]], [1, [0, 0, 0, 0]]]));
    blobLook = {
      geometry: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      material: new THREE.MeshBasicMaterial({ color: 0x000000, map: toTexture(pixels), transparent: true, opacity: 0.46, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    };
  }
  const mesh = new THREE.InstancedMesh(blobLook.geometry, blobLook.material, Math.max(1, count));
  mesh.name = 'crew-shadows';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.raycast = () => {};
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  leaveOutOfGlow(mesh);
  for (let i = 0; i < count; i++) mesh.setMatrixAt(i, BLOB.hidden);
  return mesh;
}
// (Its shape: a soft oval stretched away from the sun (`sun`: where the scene's sun is, render/scene.js), about
// as long as the sun's shadow of an astronaut would be, shifted that way: it reads as the shadow it replaces.)
const BLOB = { width: 0.5, length: 0.9, shift: 0.24, y: 0.035, sun: [-8, 22, 14], hidden: new THREE.Matrix4().makeScale(0, 0, 0), m: new THREE.Matrix4(), p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
const away = new THREE.Vector2(-BLOB.sun[0], -BLOB.sun[2]).normalize();
BLOB.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-away.y, away.x));
// Crew member `i`'s shadow: under (x, z), `size` its size (popping), `height` how far above the ground.
function placeBlob(mesh, i, at = null, size = 1, height = 0) {
  if (!at) mesh.setMatrixAt(i, BLOB.hidden);
  else {
    const k = size * (1 - Math.min(0.45, height * 0.6));
    const shift = BLOB.shift * k;
    mesh.setMatrixAt(i, BLOB.m.compose(BLOB.p.set(at.x + away.x * shift, BLOB.y, at.z + away.y * shift), BLOB.q, BLOB.s.set(BLOB.length * k, 1, BLOB.width * k)));
  }
  mesh.instanceMatrix.needsUpdate = true;
}

// The three.js crew (engine base.crew), each one where it is at the hour
// (engine/life.js crewAt):
//   stateOf(member)  its state now ({ mode, at (tiles), y, heading, what,
//                    lamp, door, walked, unstuck, climb })
//   toWorld([x, z])  tiles -> world (a THREE.Vector3 on the ground)
//   gravity          the planet's, in g (jumps, hops: engine/life.js hopOf)
//   hops             { jump, step } (hopOf for a jump and a walking hop), or
//                    step null: walking steps (not hops)
//   watchers         ids of the night watch (they carry a lantern)
//   glow(color)      a soft pool of light on the ground (the lantern's)
//   helmet, suit, lamp, halo: its look; arriving: ids of newcomers (they pop in)
export function buildCrew(members, { stateOf, toWorld, cellSize, gravity = 1, hops, watchers = [], glow = null, helmet = true, suit = 'white', lamp = LIGHT.lamp, arriving = [], halo = null }) {
  const group = new THREE.Group();
  group.name = 'crew';
  const blobs = CREW_OPTIONS.blobShadows ? blobShadows(members.length) : null;
  if (blobs) group.add(blobs);
  members.forEach((m, i) => {
    const watch = watchers.includes(m.id);
    const a = riggedAstronaut({ persona: PERSONA_NAMES[m.look % PERSONA_NAMES.length], suit, lamp, stripe: STRIPE_NAMES[m.stripe] ?? 'none', helmet, tablet: m.role === 'scientist', crate: m.role === 'cargo', lantern: watch }, halo, lamp);
    a.name = `crew-${m.id}`;
    const nodes = Object.fromEntries([...NODES, 'crate', 'lantern'].map((n) => [n, a.getObjectByName(n)]));
    nodes.restY = nodes.upper.position.y;
    // The lantern's light on the ground, under the watcher.
    let pool = null;
    if (watch && glow) {
      pool = glow(lamp ?? LIGHT.lamp);
      pool.visible = false;
      a.add(pool);
    }
    const phase = i * 1.9;
    let popStart = arriving.includes(m.id) ? -1 : null; // (-1: at the first frame)
    let lastMode = null;
    let lastWalked = null;
    let waiting = false;
    // (The pop goes by the real time: a crew member woken while the world is
    // stopped still comes out.)
    a.userData.tick = (t, dt, real = t) => {
      const s = stateOf(m);
      // Unstuck (no way on foot): it pops when it comes out to its spot.
      if (s.unstuck && lastMode === 'home' && s.mode !== 'home') popStart = real;
      lastMode = s.mode;
      // (On its way home: its name is not shown, main.js.)
      a.userData.homeward = !!s.homeward;
      a.visible = s.mode !== 'home';
      if (!a.visible) { if (blobs) placeBlob(blobs, i); return; }
      a.position.copy(toWorld(s.at));
      a.position.y = s.y;
      a.rotation.y = s.heading;
      let size = s.door;
      if (popStart === -1) popStart = real;
      if (popStart !== null) {
        size = Math.min(size, popIn((real - popStart) / POP));
        if (real - popStart > POP) popStart = null;
      }
      // On its way, but the day is paused (platform/clock.js: the hour stays,
      // the world goes on): it stands and looks around until it goes on.
      // (Decided only while the world moves: everything stopped, it stays as it was.)
      if (dt > 0) waiting = s.mode === 'walk' && s.walked === lastWalked;
      lastWalked = s.mode === 'walk' ? s.walked : null;
      let p;
      if (waiting) {
        p = lookPose(t, phase, s.lamp);
      } else if (s.mode === 'walk') {
        p = walkPose(s.walked * cellSize, t, phase, hops?.step ?? null);
        if (s.lamp) Object.assign(p, { armR: [-0.85, 0, 0.12], foreR: [-0.65, 0, 0] });
      } else if (s.mode === 'climb') {
        p = climbPose(s.climb, t);
      } else if (s.what === 'look') {
        p = lookPose(t, phase, s.lamp);
      } else {
        p = workPose(m.role, t + phase * 3.1);
        const jump = hops && !p.crate && !p.shake ? jumpAt(t, phase, m.role, hops.jump, gravity) : null;
        if (jump) {
          p = { ...p, dip: (p.dip ?? 0) + jump.dip, bob: jump.y };
          if (jump.arms) Object.assign(p, { armL: [-2.4 * jump.arms, 0, -0.3], armR: [-2.4 * jump.arms, 0, 0.3], foreL: [-0.2, 0, 0], foreR: [-0.2, 0, 0], legL: [-0.25 * jump.arms, 0, 0], legR: [0.1 * jump.arms, 0, 0] });
        }
      }
      applyPose(a, nodes, p, t, phase);
      if (nodes.lantern) nodes.lantern.visible = s.lamp;
      syncToggled(nodes);
      if (blobs) placeBlob(blobs, i, a.position, Math.max(0.001, size), (s.y ?? 0) + (p.bob ?? 0));
      if (pool) {
        pool.visible = s.lamp;
        // (It stays on the ground, whatever the jumps and bobs.)
        pool.position.y = 0.04 - s.y;
      }
      a.scale.setScalar(Math.max(0.001, size));
    };
    group.add(a);
  });
  return group;
}
