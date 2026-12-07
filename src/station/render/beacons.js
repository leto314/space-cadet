// Small lights added to the buildings (catalog `beacons`): glowing points in
// the planet's light colour (pad rims, status lights) or red warning lights
// that blink (tips of dishes, turbines, rockets), and the soft light of the
// modules (catalog `lamp`) that lights the ground around them.
// The points are plain unlit colour: they shine and feed the bloom, and
// each has a soft halo (a glow sprite) that spreads its light around it.

import * as THREE from 'three';
import { glowOf } from './buildingLook.js';
import { lightSpot } from './lightPool.js';
import { frameTime } from './frameTime.js';
import { createPixels, fill, rect, radialGradient, toTexture } from './pixels.js';

const COLORS = { warn: 0xff4a3a, ok: 0x5dff9a };
const geometry = new THREE.IcosahedronGeometry(0.045, 1);
const materials = new Map();

// Blinking lights share one clock: on for a moment, every 1.6 s.
function blinkMaterial(material, base) {
  material.userData.blink = true;
  return material;
}

function materialFor(color, look, blink) {
  const key = `${look?.id}|${color}|${blink}`;
  if (materials.has(key)) return materials.get(key);
  const base = new THREE.Color(COLORS[color] ?? look?.light ?? 0xffffff).multiplyScalar(1.2 + 0.6 * (look?.lightLevel ?? 0.5));
  const material = new THREE.MeshBasicMaterial({ color: base.clone(), toneMapped: false });
  material.userData.base = base;
  if (blink) blinkMaterial(material, base);
  materials.set(key, material);
  return material;
}

// A soft round glow (a sprite, always facing the camera), added on top of
// the image: the light of a lamp or beacon spreading into the air.
let haloTexture = null;
// `soft`: a wide, even glow (lamps), else a bright core fading out (beacons).
let softTexture = null;
export function haloMap(soft = false) {
  if (soft) {
    softTexture ??= radialTexture([[0, 0.55], [0.25, 0.4], [0.55, 0.14], [0.8, 0.04], [1, 0]]);
    return softTexture;
  }
  haloTexture ??= radialTexture([[0, 1], [0.2, 0.55], [0.5, 0.14], [1, 0]]);
  return haloTexture;
}
// A white disc fading out (`stops`: [[distance 0-1, alpha], ...]), drawn in
// plain JavaScript (render/pixels.js).
function radialTexture(stops) {
  const size = 64;
  const pixels = createPixels(size, size);
  const c = size / 2;
  fill(pixels, rect(0, 0, size, size), radialGradient(c, c, 0, c, c, c, stops.map(([at, alpha]) => [at, [255, 255, 255, alpha]])));
  return toTexture(pixels, { colorSpace: THREE.SRGBColorSpace });
}
const halos = new Map();
export function buildHalo(color, size, strength = 1, { soft = false } = {}) {
  const key = `${color}|${strength}|${soft}`;
  if (!halos.has(key)) {
    halos.set(key, new THREE.SpriteMaterial({
      map: haloMap(soft), color: new THREE.Color(color).multiplyScalar(strength), blending: THREE.AdditiveBlending,
      transparent: true, depthWrite: false, toneMapped: false,
    }));
  }
  const sprite = new THREE.Sprite(halos.get(key));
  sprite.scale.setScalar(size);
  sprite.name = 'halo';
  sprite.castShadow = false;
  return sprite;
}

// The beacons of a building (model units), as a group.
export function buildBeacons(list, look) {
  const group = new THREE.Group();
  group.name = 'beacons';
  for (const b of list ?? []) {
    const mesh = new THREE.Mesh(geometry, materialFor(b.color ?? 'light', look, !!b.blink));
    mesh.position.fromArray(b.at);
    // Its halo: as at Terra's light level (0.35), wider and fainter where
    // the lights shine more (a soft glow, not a bright concentrated spot).
    const level = look?.lightLevel ?? 0.5;
    const more = Math.max(0, level - 0.35);
    const halo = buildHalo(COLORS[b.color] ?? look?.light ?? 0xffffff, 0.3875 + 0.5 * more, 0.425 - 0.25 * more, { soft: more > 0.1 });
    mesh.add(halo);
    // Blinkers: dim most of the time, bright for a moment (a shared clock).
    // The full colour is kept here, not read from the material: a building
    // picked up gets copies of its materials (see-through), and copying a
    // material turns its userData colour into a plain number (NaN colour,
    // drawn as a black square by the effects).
    if (b.blink) {
      const full = mesh.material.userData.base.clone();
      mesh.onBeforeRender = () => {
        const t = frameTime() % 1.6;
        mesh.material.color.copy(full).multiplyScalar(t < 0.35 ? 1 : 0.15);
        halo.visible = t < 0.35;
      };
    }
    group.add(mesh);
  }
  return group;
}

// The soft light of a module (catalog `lamp`), or null: a spot of the light
// pool (lightPool.js), a wide soft glow on the ground around it.
export function buildLamp(lamp, look) {
  if (!lamp) return null;
  return lightSpot(lamp.at, { color: look?.light ?? 0xffffff, intensity: 1.5 * glowOf(look ?? {}), distance: 6, decay: 1.2, rank: 2 });
}
