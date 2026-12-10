// Lights of the scene, per planet (colours from render/planetLooks.js), and
// three lighting presets to compare:
//   flat  plain lights, no tone mapping (the first version)
//   soft  film-like tone mapping + soft light from an environment (sky/ground
//         gradient around the scene), stronger shadows
//   glow  soft + a coloured glow on the silhouettes (fresnel rim), like the
//         glow around the islands in inspiration/planet-themes.png
// and an option that works with any preset:
//   ambient occlusion  slightly darker creases, mountain feet, building bases
//                      (GTAO, a screen-space effect, see render/scene.js)
//
// (three.js as 'three': found in Node through platform/node.js.)

import * as THREE from 'three';

export const LIGHTING_PRESETS = [
  { id: 'flat', name: 'Flat' },
  { id: 'soft', name: 'Soft' },
  { id: 'glow', name: 'Glow' },
];

// Shared by every patched material: changing them updates all.
const glowUniforms = {
  glowColor: { value: new THREE.Color(0xffffff) },
  glowStrength: { value: 0 },
  glowPower: { value: 2.5 },
  // true while drawing the bloom buffer: only what glows is drawn (see render/effects.js).
  glowOnly: { value: false },
  // How much the lights of the buildings (emissive) spill into the bloom:
  // more on the dark worlds (see apply()).
  emissiveBloom: { value: 1 },
  // At night (setDaylight below): the lights of the buildings
  // (emissive) and what glows by itself (mushroom caps, crystals, the lights
  // of the suits) shine more.
  emissiveBoost: { value: 0 },
  selfGlowBoost: { value: 0 },
};

// For custom shaders (the waterfall): true while the bloom buffer is drawn.
export const glowOnlyUniform = glowUniforms.glowOnly;

// Draws only what glows (edge glow + glow amount of each face), everything else black.
export function setGlowOnly(on) {
  glowUniforms.glowOnly.value = on;
}

// Adds the fresnel glow to a material (once). Strength 0 = no change.
// Materials with userData.noGlow (the clouds) are left as they are.
const patched = new WeakSet();
export function patchMaterial(material) {
  if (!material || patched.has(material)) return;
  if (!material.isMeshStandardMaterial || material.userData.noGlow) return;
  patched.add(material);
  // (While the glow buffer is drawn, the lights are not worked out at all: only what glows is kept there. The
  // whole lighting of every pixel, done for nothing, was most of that pass. Not for physical materials, whose
  // extras read the lighting's results.)
  const skipLights = !material.isMeshPhysicalMaterial;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, glowUniforms);
    if (skipLights) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <lights_physical_fragment>', 'if ( !glowOnly ) {\n#include <lights_physical_fragment>')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n}');
    }
    // Per-vertex glow amount (attribute "glow", 0 when a mesh has none).
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 glowColor;\nuniform float glowStrength;\nuniform float glowPower;\nuniform bool glowOnly;\nuniform float emissiveBloom;\nuniform float emissiveBoost;\nuniform float selfGlowBoost;\nvarying float vGlow;\nvoid main() {')
      .replace('#include <opaque_fragment>', `
        {
          vec3 viewDir = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
          // Only faces seen nearly edge-on glow: silhouettes, not the ground.
          float fresnel = smoothstep(0.55, 1.0, pow(1.0 - clamp(dot(normal, viewDir), 0.0, 1.0), glowPower / 2.5));
          vec3 edgeGlow = glowColor * fresnel * glowStrength;
          vec3 selfGlow = diffuseColor.rgb * vGlow;
          // What glows: the edge glow, the glow of the faces, and what gives light
          // (emissive: windows and lights of the buildings).
          if (glowOnly) outgoingLight = edgeGlow * 0.45 + selfGlow * (1.0 + selfGlowBoost) + totalEmissiveRadiance * emissiveBloom * (1.0 + emissiveBoost);
          else outgoingLight += edgeGlow + selfGlow * (0.35 + selfGlowBoost) + totalEmissiveRadiance * emissiveBoost;
        }
        #include <opaque_fragment>`);
  };
  material.needsUpdate = true;
}

// Prepares the meshes of `object` for the current lighting (glow patch).
export function prepare(object) {
  object.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) patchMaterial(m);
  });
}

// Sky / ground gradient around the scene, with a bright spot where the sun
// is, turned into soft environment light (image based lighting).
function makeEnvironment(renderer, lights, sunDirection) {
  const scene = new THREE.Scene();
  const geometry = new THREE.SphereGeometry(50, 32, 16);
  const sky = new THREE.Color(lights.sky);
  const ground = new THREE.Color(lights.ground);
  const sun = new THREE.Color(lights.sun);
  const colors = [];
  const pos = geometry.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const c = ground.clone().lerp(sky, THREE.MathUtils.smoothstep(v.y, -0.3, 0.5));
    c.lerp(sun, Math.max(0, v.dot(sunDirection)) ** 12 * 0.9);
    colors.push(c.r, c.g, c.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  scene.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0.04);
  pmrem.dispose();
  geometry.dispose();
  return target.texture;
}

// The night, by default (a planet's look may change any of it: look.night):
// a soft moonlit night, not too saturated nor contrasted: a greyish navy sky
// above, a dim cool moon instead of the sun and more of the sky's light (each
// a share of the day's), gentler glowing edges, less light from the
// surroundings, a cooler glow.
export const NIGHT = {
  sky: 0x2a3350, ground: 0x0b0d14, hemi: 0.6,
  moon: 0xb6c4e6, sun: 0.2,
  rim: 0.45, bounce: 0.35, environment: 0.3, exposure: 0.92,
  glow: 0x8290b4, glowMix: 0.55, edges: 0.6, // edges: how much of the day's edge glow stays
  emissive: 1.0, // how much more the buildings' lights shine (on Terra; less where they shine a lot already)
  selfGlow: 0.35, // how much more what glows by itself shines
  // boost: how much of that the planet gets (default: nightBoost of its light level)
};
// How much more the base's own lights shine at night, on a planet whose
// lights shine `level` already (buildings lightLevel): fully on Terra (0.35),
// nothing when they already shine fully (1): not too concentrated.
export const nightBoost = (level = 0.5) => Math.min(1, Math.max(0, (1 - level) / 0.65));
// Dawn and dusk: the sun turns warm, the sky a little pink.
export const DUSK = { sun: 0xff8a40, sunMix: 0.85, sky: 0xf29a80, skyMix: 0.45 };

// hemi, sun, rim: three.js lights of the scene; sunDirection: unit vector to the sun.
export function createLighting(renderer, scene, { hemi, sun, rim, bounce, sunDirection }) {
  let look = null;
  let preset = 'glow';
  let environment = null;
  // The day's light (set by apply()), and the daylight now (setDaylight).
  const day = { hemi: 1, sun: 1, rim: 1, bounce: 0.6, environment: 0.55 };
  let daylight = 1;
  let warm = 0;
  const c = new THREE.Color();

  function apply() {
    if (!look) return;
    const l = look.lights;
    hemi.color.set(l.sky);
    hemi.groundColor.set(l.ground);
    sun.color.set(l.sun);
    rim.color.set(l.rim);
    bounce.color.set(l.bounce ?? l.rim);
    bounce.intensity = l.bounceIntensity ?? 0.6;
    glowUniforms.glowColor.value.set(l.glow);
    glowUniforms.emissiveBloom.value = 1.6 + 1.6 * (look.buildings?.lightLevel ?? 0.5);

    if (preset === 'flat') {
      renderer.toneMapping = THREE.NoToneMapping;
      scene.environment = null;
      hemi.intensity = l.hemi;
      sun.intensity = l.sunIntensity;
      rim.intensity = l.rimIntensity;
      glowUniforms.glowStrength.value = 0;
    } else {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = l.exposure ?? 1.1;
      if (environment) environment.dispose();
      environment = makeEnvironment(renderer, l, sunDirection);
      scene.environment = environment;
      scene.environmentIntensity = l.environment ?? 0.55;
      hemi.intensity = l.hemi * 0.45;
      sun.intensity = l.sunIntensity * 1.15;
      rim.intensity = l.rimIntensity * (preset === 'glow' ? 1.6 : 1.0);
      glowUniforms.glowStrength.value = preset === 'glow' ? 0.7 : 0;
    }
    Object.assign(day, { hemi: hemi.intensity, sun: sun.intensity, rim: rim.intensity, bounce: bounce.intensity, environment: scene.environmentIntensity });
    applyDaylight();
    prepare(scene);
  }

  // Day, night, dawn and dusk: the day's lights blended towards the night's
  // (cheap: colours and intensities only, every frame if need be).
  function applyDaylight() {
    if (!look) return;
    const l = look.lights;
    const night = { ...NIGHT, ...look.night };
    const n = 1 - daylight;
    const mix = (a, b) => a + (b - a) * n;
    hemi.color.set(l.sky).lerp(c.set(night.sky), n).lerp(c.set(DUSK.sky), warm * DUSK.skyMix);
    hemi.groundColor.set(l.ground).lerp(c.set(night.ground), n);
    sun.color.set(l.sun).lerp(c.set(night.moon), n).lerp(c.set(DUSK.sun), warm * DUSK.sunMix);
    hemi.intensity = day.hemi * mix(1, night.hemi);
    sun.intensity = day.sun * mix(1, night.sun);
    rim.intensity = day.rim * mix(1, night.rim);
    bounce.intensity = day.bounce * mix(1, night.bounce);
    if (scene.environment) scene.environmentIntensity = day.environment * mix(1, night.environment);
    if (preset !== 'flat') renderer.toneMappingExposure = (l.exposure ?? 1.1) * mix(1, night.exposure);
    glowUniforms.glowColor.value.set(l.glow).lerp(c.set(night.glow), n * night.glowMix);
    if (preset === 'glow') glowUniforms.glowStrength.value = 0.7 * mix(1, night.edges ?? 1);
    const boost = night.boost ?? nightBoost(look.buildings?.lightLevel);
    glowUniforms.emissiveBoost.value = n * night.emissive * boost;
    glowUniforms.selfGlowBoost.value = n * night.selfGlow * boost;
  }

  return {
    setLook(newLook) { look = newLook; apply(); },
    // The daylight now: 1 day, 0 night; `golden` 0..1: the warm light of
    // dawn and dusk (engine/clock.js lightAt).
    setDaylight(d, golden = 0) {
      if (d === daylight && golden === warm) return;
      daylight = d;
      warm = golden;
      applyDaylight();
    },
    setPreset(id) { preset = id; apply(); },
    // Call after adding meshes to the scene.
    prepare(object) { prepare(object); },
  };
}
