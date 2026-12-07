// How the buildings look on each planet: one colour palette per planet
// (planetLooks.js `buildings`), applied to every model of the base, and the
// parts of the models that give light (windows, indicator lights, lamps).
//
// KayKit models all paint from one texture (spacebits_texture.png): an atlas
// of 8 x 4 colour swatches (each 128 x 256 pixels, a soft vertical gradient).
// Each swatch has a role (ATLAS_ROLES): the white hull, light metal, dark
// metal, the main accent (the orange bands), the second accent (the red
// crates and boxes)... For a planet, a copy of the atlas is made with each
// swatch recoloured to the planet's colour for its role, keeping its
// gradient (every pixel keeps its brightness relative to its swatch). So
// every KayKit model of the base takes the same palette.
// Kenney models have named colours instead (metal, metalDark, dark,
// metalRed...), given the same roles (KENNEY_ROLES).
//
// Light: the swatch pixels a model uses for its windows and lights are marked
// per model (MODEL_LIGHTS) in a mask (crisp, no mipmaps: nothing bleeds into
// the neighbouring colours), used as the emissive map of its material: they
// shine in the planet's light colour and feed the bloom (lighting.js).
//
// The roles and masks are plain data; the recoloured atlas and the masks are
// drawn in plain JavaScript (render/pixels.js); the atlas is read by the
// platform's assets (platform/index.js).

import * as THREE from 'three';
import { getPlatform } from '../platform/index.js';
import { createPixels, fill, rect, solid, toBytes, bytesTexture } from './pixels.js';

const ATLAS = 'assets/models/kaykit-space-base/spacebits_texture.png';
const CELL = { w: 128, h: 256 };

// Role of each swatch of the KayKit atlas ("r<row>c<column>"): hull (the
// white shell), metal (light grey), dark (mid grey), deep (near black),
// accent (the orange bands, tanks, pad rims), accent2 (red crates, boxes),
// light (the small indicator lights), solar (the cells of solar panels).
// Swatches not listed keep their colour (plants, glass, blues).
export const ATLAS_ROLES = {
  r0c0: 'deep', r0c1: 'hull', r0c2: 'metal', r0c3: 'dark', r0c4: 'deep', r0c5: 'metal', r0c6: 'accent2', r0c7: 'accent',
  r1c3: 'accent', r1c4: 'accent2', r1c6: 'metal', r1c7: 'accent',
  r2c2: 'accent2', r2c6: 'accent2', r2c7: 'accent2',
  r3c1: 'accent', r3c2: 'light',
  r3c3: 'solar', r3c4: 'solar', r3c5: 'solar', // the cells of the solar panels
};

// Kenney material names -> roles (_defaultMat: their windows: light).
export const KENNEY_ROLES = { metal: 'hull', metalDark: 'metal', dark: 'dark', metalRed: 'accent', _defaultMat: 'light' };

// The parts of each model that give light: swatches of the atlas, or a part
// of one ("r1c3:33-80:80-190": x from 33 to 80, y from 80 to 190 in the
// swatch). Found by painting the swatches on renders of each model:
// - r3c2: the small indicator lights (modules, lander, lamps, truck);
// - r1c3, in 33-80 x 80-190: the windows of the workshop's doors and of the
//   tunnels (the other modules paint their bands with r1c3: only their
//   indicator lights glow; checked by counting the vertices of each model
//   that use those pixels);
// - the dropship's cockpit, the truck's headlights.
const MODULE_LIGHTS = ['r3c2', 'r1c3:33-80:80-190'];
export const MODEL_LIGHTS = {
  // Their bands use r1c3 in that area too (from x = 40): only their lights and
  // the windows of their doors (exactly x = 36).
  basemodule_A: ['r3c2', 'r1c3:35-38:80-190'],
  basemodule_B: ['r3c2', 'r1c3:35-38:80-190'],
  basemodule_C: MODULE_LIGHTS, // no band: r1c3 is only its door windows
  basemodule_E: ['r3c2'], // its dome samples r1c3 everywhere: only its lights
  // (basemodule_D has no light in its paint: its lamp and beacons light it)
  basemodule_garage: ['r3c2'],
  tunnel_straight_A: ['r1c3'], // only its windows use r1c3
  lander_A: ['r3c2', 'r1c3:35-38:80-190'],
  lander_B: ['r3c2'], // other parts of it use r1c3 near its door window
  dropship: ['r1c3'],
  lights: ['r3c2'],
  spacetruck: ['r3c2', 'r3c1'],
};

// The model's short name from its path ("kaykit-space-base/lights.gltf" -> "lights").
const nameOf = (path) => path.split('/').pop().replace(/\.(gltf|glb)$/, '');

// --- The recoloured atlas and the light masks ----------------------------------

// The atlas's pixels ({ width, height, data: RGBA bytes }), read once.
let atlasImage = null;
function loadAtlas() {
  atlasImage ??= getPlatform().assets.image(ATLAS);
  return atlasImage;
}

// The atlas's pixels recoloured for `look` (its roles' colours): new RGBA
// bytes, the atlas itself untouched. Plain JavaScript: each swatch of a role
// takes the role's colour, every pixel keeping its brightness relative to
// the swatch's mean.
export function recolourAtlas(image, look) {
  const bytes = new Uint8ClampedArray(image.data);
  const count = CELL.w * CELL.h;
  for (const [cell, role] of Object.entries(ATLAS_ROLES)) {
    const target = look[role];
    if (target === undefined) continue;
    const [, r, c] = cell.match(/r(\d)c(\d)/).map(Number);
    // The swatch's pixels (row by row), as indices into `bytes`.
    const at = (k) => ((r * CELL.h + Math.floor(k / CELL.w)) * image.width + c * CELL.w + (k % CELL.w)) * 4;
    // Mean brightness of the swatch: each pixel keeps its ratio to it.
    let mean = 0;
    for (let k = 0; k < count; k++) {
      const i = at(k);
      mean += (bytes[i] * 0.2126 + bytes[i + 1] * 0.7152 + bytes[i + 2] * 0.0722) / count;
    }
    // The palette's sRGB values, as they are (painted in the texture, which
    // is sRGB; THREE.Color would turn them linear: darker, more saturated,
    // and no longer the colour of the Kenney parts).
    const rgb = [(target >> 16) & 255, (target >> 8) & 255, target & 255];
    for (let k = 0; k < count; k++) {
      const i = at(k);
      const l = bytes[i] * 0.2126 + bytes[i + 1] * 0.7152 + bytes[i + 2] * 0.0722;
      const ratio = Math.max(0.45, Math.min(1.45, l / Math.max(mean, 1)));
      for (let j = 0; j < 3; j++) bytes[i + j] = Math.min(255, rgb[j] * ratio);
    }
  }
  return bytes;
}

const atlases = new Map();
// The atlas recoloured for `look`, as a texture (cached by its id).
async function atlasFor(look) {
  if (atlases.has(look.id)) return atlases.get(look.id);
  const img = await loadAtlas();
  const texture = bytesTexture(recolourAtlas(img, look), img.width, img.height, { flipY: false, colorSpace: THREE.SRGBColorSpace }); // (flipY: glTF textures)
  texture.anisotropy = 4;
  atlases.set(look.id, texture);
  return texture;
}

// The light mask of a model's lights (`spec`, see MODEL_LIGHTS), `size`
// pixels square: RGBA bytes, white where it gives light, black elsewhere.
export function lightMask(spec, size) {
  const pixels = createPixels(size, size);
  fill(pixels, rect(0, 0, size, size), solid('#000'));
  const sx = size / 1024;
  for (const part of spec) {
    const [, r, c, x0 = 0, x1 = CELL.w, y0 = 0, y1 = CELL.h] = part.match(/r(\d)c(\d)(?::(\d+)-(\d+))?(?::(\d+)-(\d+))?/).map((v) => (v === undefined ? undefined : Number(v)));
    fill(pixels, rect((c * CELL.w + x0) * sx, (r * CELL.h + y0) * sx, (x1 - x0) * sx, (y1 - y0) * sx), solid('#fff'));
  }
  return toBytes(pixels);
}

const masks = new Map();
// The light mask of a model (white where it gives light), or null.
function maskFor(name, size) {
  const spec = MODEL_LIGHTS[name];
  if (!spec) return null;
  const key = spec.join(',');
  if (masks.has(key)) return masks.get(key);
  const texture = bytesTexture(lightMask(spec, size), size, size, { flipY: false });
  // (Crisp: no mipmaps, nothing bleeds into the neighbouring colours.)
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  masks.set(key, texture);
  return texture;
}

// --- Dressing a model ---------------------------------------------------------------

// Materials made for a planet, by original material and model (shared by all
// the copies of a model on the base).
const dressed = new Map();

// How bright the lights of the base are on a planet (its `lightLevel`): a
// little by day, much more on the dark worlds.
export const glowOf = (look) => 0.7 + 1.4 * (look.lightLevel ?? 0.5);

// Gives `object` (a loaded model, from `path`) the colours of the planet's
// `look` (planetLooks.js `buildings`, with its `id`) and its lights.
export async function dressModel(object, path, look) {
  if (!look) return object;
  const name = nameOf(path);
  const atlas = path.startsWith('kaykit') ? await atlasFor(look) : null;
  object.traverse((o) => {
    if (!o.isMesh) return;
    const list = Array.isArray(o.material) ? o.material : [o.material];
    const next = list.map((m) => {
      const key = `${look.id}|${name}|${m.uuid}`;
      if (dressed.has(key)) return dressed.get(key);
      let out = m;
      if (atlas && m.map && m.map.image?.src?.includes?.('spacebits_texture.png') !== false && !m.transparent) {
        out = m.clone();
        out.map = atlas;
        const mask = maskFor(name, 1024);
        if (mask) {
          out.emissive = new THREE.Color(look.light);
          out.emissiveMap = mask;
          out.emissiveIntensity = glowOf(look);
        }
      } else if (!atlas && KENNEY_ROLES[m.name] && look[KENNEY_ROLES[m.name]] !== undefined) {
        out = m.clone();
        out.color = new THREE.Color(look[KENNEY_ROLES[m.name]]);
        out.roughness = 0.6; // like the KayKit paint: the same colour looks the same
        if (KENNEY_ROLES[m.name] === 'light') {
          out.emissive = new THREE.Color(look.light);
          out.emissiveIntensity = glowOf(look) * 0.8;
        }
      }
      dressed.set(key, out);
      return out;
    });
    o.material = Array.isArray(o.material) ? next : next[0];
  });
  return object;
}
