// Screen effects and atmosphere, each one can be switched on or off:
//   bloom      what glows (edge glow, snow tops, lake ice, ice spikes, mushroom
//              caps) spills soft light around it; nothing else blooms
//   particles  floating dust (Ares Prime), snowflakes (Glacius), spores (Nyxara),
//              pollen (Terra), dust glints (Luna), sea spray (Thalassa)
//   clouds     low-poly clouds drifting slowly above the island (Terra, Thalassa)
//   aurora     northern lights waving in the sky behind the island (Aurora)
//   tilt       slight blur at the top and bottom of the view (miniature look)
//   ao         ambient occlusion (gentle darkening of creases)
//
// Uses WebGL render targets (the renderer's); the textures are drawn in plain
// JavaScript (render/pixels.js). The island itself is in islandMesh.js.

import * as THREE from 'three';
import { EffectComposer } from '../vendor/three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from '../vendor/three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from '../vendor/three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from '../vendor/three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/three/addons/postprocessing/OutputPass.js';
import { HorizontalTiltShiftShader } from '../vendor/three/addons/shaders/HorizontalTiltShiftShader.js';
import { VerticalTiltShiftShader } from '../vendor/three/addons/shaders/VerticalTiltShiftShader.js';
import { createRng, deriveSeed } from '../engine/rng.js';
import { setGlowOnly, glowOnlyUniform, nightBoost } from './lighting.js';
import { buildClouds } from './clouds.js';
import { createHaloBatch } from './haloBatch.js';
import { LAYERS } from './layers.js';
import { createPixels, fill, rect, circle, ellipse, strokeQuad, solid, radialGradient, linearGradient, toTexture } from './pixels.js';

// --- Background ---------------------------------------------------------------

// Stars and a planet hanging in the sky (look.sky, see planetLooks.js),
// painted over the background gradient (`pixels`: render/pixels.js). Sizes
// are shares of the frame. (The random draws come in a fixed order: the
// same sky every time.)
function drawSky(pixels, sky, width, height) {
  const unit = Math.min(width, height);
  if (sky.stars) {
    const rng = createRng(deriveSeed(7, 'stars'));
    for (let i = 0; i < sky.stars; i++) {
      const x = rng.next() * width;
      const y = rng.next() * height;
      const r = unit * (0.0012 + rng.next() * 0.0022);
      fill(pixels, circle(x, y, r), solid([235, 242, 255, 0.25 + rng.next() * 0.6]));
    }
  }
  const p = sky.planet;
  if (!p) return;
  const cx = p.x * width;
  const cy = p.y * height;
  const r = p.radius * unit;
  // Soft halo of its atmosphere.
  fill(pixels, rect(cx - r * 2, cy - r * 2, r * 4, r * 4), radialGradient(cx, cy, r * 0.9, cx, cy, r * 1.5, [[0, p.halo], [1, 'rgba(0, 0, 0, 0)']]));
  // The rest is painted inside the planet's disc only.
  const clip = circle(cx, cy, r);
  // Oceans, lighter towards the sun (upper left).
  fill(pixels, rect(cx - r, cy - r, r * 2, r * 2), radialGradient(cx - r * 0.4, cy - r * 0.4, r * 0.1, cx, cy, r * 1.1, [[0, p.ocean[0]], [1, p.ocean[1]]]), { clip });
  // Land: a few continents, each a cluster of small blobs; clouds: thin
  // white streaks.
  const rng = createRng(deriveSeed(p.seed ?? 1, 'planet'));
  for (let i = 0; i < 3; i++) {
    const ox = cx + (rng.next() - 0.5) * r * 1.3;
    const oy = cy + (rng.next() - 0.5) * r * 1.3;
    for (let k = 0; k < 6; k++) {
      const color = p.land[(i + k) % p.land.length];
      const ex = ox + (rng.next() - 0.5) * r * 0.55;
      const ey = oy + (rng.next() - 0.5) * r * 0.7;
      const rx = r * (0.08 + rng.next() * 0.14);
      const ry = r * (0.06 + rng.next() * 0.1);
      fill(pixels, ellipse(ex, ey, rx, ry, rng.next() * Math.PI), solid(color), { clip });
    }
  }
  for (let i = 0; i < 7; i++) {
    const alpha = 0.3 + rng.next() * 0.35;
    const lineWidth = r * (0.035 + rng.next() * 0.05);
    const y = cy + (rng.next() - 0.5) * r * 1.7;
    const x = cx + (rng.next() - 0.5) * r * 1.2;
    const len = r * (0.3 + rng.next() * 0.5);
    const bend = [x, y - r * (rng.next() - 0.5) * 0.25];
    fill(pixels, strokeQuad([x - len / 2, y], bend, [x + len / 2, y + r * 0.05], lineWidth), solid(p.clouds), { alpha, clip });
  }
  // Night side, away from the sun.
  const night = linearGradient(cx - r * 0.35, cy - r * 0.2, cx + r, cy + r * 0.45, [
    [0, 'rgba(0, 0, 0, 0)'], [0.45, p.night.replace(/[\d.]+\)$/, '0.35)')], [1, p.night],
  ]);
  fill(pixels, rect(cx - r, cy - r, r * 2, r * 2), night, { clip });
}

// The frame background (a CSS radial gradient, see planetLooks.js) painted in a
// texture, so glows and bloom blend over it correctly; with its sky (stars, a
// planet), if the look has one. Plain JavaScript (render/pixels.js).
export function backgroundTexture(css, width, height, sky = null) {
  const pixels = createPixels(width, height);
  const at = css.match(/circle at ([\d.]+)% ([\d.]+)%/);
  const cx = (at ? Number(at[1]) / 100 : 0.5) * width;
  const cy = (at ? Number(at[2]) / 100 : 0.5) * height;
  const radius = Math.max(Math.hypot(cx, cy), Math.hypot(width - cx, cy), Math.hypot(cx, height - cy), Math.hypot(width - cx, height - cy));
  const stops = [...css.matchAll(/(#[0-9a-f]{6})\s+([\d.]+)%/gi)].map(([, color, stop]) => [Number(stop) / 100, color]);
  fill(pixels, rect(0, 0, width, height), radialGradient(cx, cy, 0, cx, cy, radius, stops));
  if (sky) drawSky(pixels, sky, width, height);
  return toTexture(pixels, { colorSpace: THREE.SRGBColorSpace });
}

// The night sky over the planets with a day and night (render/lighting.js
// setDaylight): stars and a faint indigo haze, drawn over the darkened
// background (additive), fading in at dusk.
// (`haze`: the haze's strength, 1 as on the web; the app's frameless island: weaker, and gone before the edges.)
export function nightSkyTexture(width, height, haze = 1) {
  const pixels = createPixels(width, height);
  const reach = haze < 1 ? Math.min(width, height) * 0.5 : Math.max(width, height) * 0.7;
  const glow = radialGradient(width / 2, height * 0.45, 0, width / 2, height * 0.45, reach, [
    [0, `rgba(40, 60, 140, ${(0.35 * haze).toFixed(3)})`], [1, 'rgba(10, 14, 40, 0)'],
  ]);
  fill(pixels, rect(0, 0, width, height), glow);
  drawSky(pixels, { stars: 120 }, width, height);
  return toTexture(pixels, { colorSpace: THREE.SRGBColorSpace });
}

// --- Particles ------------------------------------------------------------------

// Points drifting in a box over the island, moved on the GPU (no CPU work per frame).
function buildParticles(settings, box, seed, pixelRatio) {
  const rng = createRng(seed);
  const count = settings.count;
  const base = new Float32Array(count * 3);
  const extra = new Float32Array(count * 2); // phase, colour mix
  const size = new THREE.Vector3();
  box.getSize(size);
  for (let i = 0; i < count; i++) {
    base[i * 3] = box.min.x + rng.next() * size.x;
    // low > 1: more of them near the ground (the share of the height is
    // raised to that power), as dust hanging just over the surface.
    base[i * 3 + 1] = box.min.y + rng.next() ** (settings.low ?? 1) * size.y;
    base[i * 3 + 2] = box.min.z + rng.next() * size.z;
    extra[i * 2] = rng.next() * 100;
    extra[i * 2 + 1] = rng.next();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(base, 3));
  geometry.setAttribute('extra', new THREE.BufferAttribute(extra, 2));
  const material = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      boxMin: { value: box.min.clone() },
      boxSize: { value: size.clone() },
      velocity: { value: new THREE.Vector3(...settings.velocity) },
      colorA: { value: new THREE.Color(settings.colors[0]) },
      colorB: { value: new THREE.Color(settings.colors[1]) },
      pointSize: { value: settings.size * pixelRatio },
      zoom: { value: 1 },
      opacity: { value: settings.opacity },
      twinkle: { value: settings.twinkle },
      fadeLow: { value: settings.fadeLow ?? 0.15 },
    },
    vertexShader: /* glsl */ `
      uniform float time;
      uniform vec3 boxMin;
      uniform vec3 boxSize;
      uniform vec3 velocity;
      uniform float pointSize;
      uniform float zoom;
      uniform float twinkle;
      uniform float fadeLow;
      attribute vec2 extra;
      varying float vMix;
      varying float vAlpha;
      void main() {
        float phase = extra.x;
        // Drift, plus a slow sway, wrapped inside the box.
        vec3 p = position + velocity * time;
        p.x += sin(time * 0.5 + phase) * 0.3;
        p.z += cos(time * 0.4 + phase * 1.3) * 0.3;
        p = boxMin + mod(p - boxMin, boxSize);
        // Fade in and out near the top and bottom of the box (no popping).
        float h = (p.y - boxMin.y) / boxSize.y;
        vAlpha = smoothstep(0.0, fadeLow, h) * smoothstep(1.0, 0.8, h);
        vAlpha *= 1.0 - twinkle * (0.5 + 0.5 * sin(time * 2.0 + phase * 6.0));
        vMix = extra.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = pointSize * zoom * (0.6 + 0.8 * fract(phase));
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 colorA;
      uniform vec3 colorB;
      uniform float opacity;
      varying float vMix;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float soft = smoothstep(0.5, 0.1, d);
        gl_FragColor = vec4(mix(colorA, colorB, vMix), soft * vAlpha * opacity);
      }`,
    transparent: true,
    depthWrite: false,
    blending: settings.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'particles';
  points.frustumCulled = false;
  points.renderOrder = 2;
  return points;
}

// --- Aurora ---------------------------------------------------------------------

// The northern lights (look.sky.aurora): curtains of light waving slowly in
// the sky behind the island, drawn in screen space on a quad that covers the
// frame, at the very back (the island and everything else stand in front of
// it). Each curtain has a sharp lower edge that waves, fading upwards, with
// thin vertical rays shimmering along it; its colour goes from the first
// colour at the edge (green) to the last one above (violet). It glows (bloom).
// settings: { colors: [edge, middle, top], strength, speed, height: [low, high] }.
function buildAurora(settings) {
  const colors = settings.colors.map((c) => new THREE.Color(c));
  const material = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      colorLow: { value: colors[0] },
      colorMid: { value: colors[1] ?? colors[0] },
      colorHigh: { value: colors.at(-1) },
      strength: { value: settings.strength ?? 1 },
      speed: { value: settings.speed ?? 1 },
      band: { value: new THREE.Vector2(...(settings.height ?? [0.5, 0.9])) },
      // The island's view seen from the camera's (scale x, y, offset x, y in clip space): it zooms with it.
      view: { value: new THREE.Vector4(1, 1, 0, 0) },
      glowOnly: glowOnlyUniform,
    },
    vertexShader: /* glsl */ `
      uniform vec4 view;
      varying vec2 vUv;
      void main() {
        vUv = position.xy * 0.5 + 0.5;
        gl_Position = vec4(position.xy * view.xy + view.zw, 0.9999, 1.0); // covers the frame, at the very back
      }`,
    fragmentShader: /* glsl */ `
      uniform float time;
      uniform vec3 colorLow;
      uniform vec3 colorMid;
      uniform vec3 colorHigh;
      uniform float strength;
      uniform float speed;
      uniform vec2 band;
      uniform bool glowOnly;
      varying vec2 vUv;
      float hash(float n) { return fract(sin(n) * 43758.5453); }
      float noise(float x) {
        float i = floor(x);
        float f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(hash(i), hash(i + 1.0), f);
      }
      // One curtain: its lower edge waves around 'base'; bright at the edge,
      // fading upwards; rays along it; it comes and goes along x.
      vec3 curtain(vec2 uv, float base, float amp, float freq, float drift, float seed) {
        float t = time * speed;
        float x = uv.x;
        float edge = base + amp * sin(x * freq + t * drift + seed)
                   + amp * 0.45 * sin(x * freq * 2.3 - t * drift * 1.4 + seed * 2.1);
        float d = uv.y - edge;
        float lower = smoothstep(-0.01, 0.004, d);
        float fade = exp(-max(d, 0.0) * 11.0);
        float rays = 0.55 + 0.45 * noise(x * 70.0 + seed * 13.0 + t * 0.5);
        rays *= 0.75 + 0.25 * noise(x * 17.0 - t * 0.3 + seed);
        float span = smoothstep(0.3, 0.65, noise(x * 2.6 + seed * 5.0 + t * 0.05));
        float k = lower * fade * rays * span;
        vec3 c = mix(colorLow, colorMid, smoothstep(0.0, 0.08, d));
        c = mix(c, colorHigh, smoothstep(0.06, 0.2, d));
        return c * k;
      }
      void main() {
        vec2 uv = vUv;
        float h = band.y - band.x;
        vec3 c = curtain(uv, band.x + h * 0.3, 0.05, 4.2, 0.12, 1.0)
               + 0.7 * curtain(uv, band.x + h * 0.62, 0.04, 6.0, -0.1, 4.0)
               + 0.5 * curtain(uv, band.x + h * 0.05, 0.05, 3.1, 0.08, 7.0);
        // Nothing under the band, fading out towards the top of the frame.
        c *= smoothstep(band.x - 0.06, band.x + 0.04, uv.y) * (1.0 - smoothstep(band.y, 1.0, uv.y) * 0.7);
        gl_FragColor = vec4(c * strength * (glowOnly ? 0.6 : 1.0), 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.name = 'aurora';
  mesh.frustumCulled = false;
  mesh.renderOrder = -10; // first of the see-through things
  return mesh;
}

// --- Antialiasing (FXAA): smooths the edges where the picture cannot be drawn
// multisampled (a phone's GL: expo-gl has no multisampled buffers). Run on the
// final picture. After Timothy Lottes' FXAA, in its small classic form.

const FxaaShader = {
  uniforms: { tDiffuse: { value: null }, resolution: { value: new THREE.Vector2(1, 1) } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 resolution;
    varying vec2 vUv;
    void main() {
      vec2 px = 1.0 / resolution;
      vec3 nw = texture2D(tDiffuse, vUv + vec2(-1.0, -1.0) * px).rgb;
      vec3 ne = texture2D(tDiffuse, vUv + vec2(1.0, -1.0) * px).rgb;
      vec3 sw = texture2D(tDiffuse, vUv + vec2(-1.0, 1.0) * px).rgb;
      vec3 se = texture2D(tDiffuse, vUv + vec2(1.0, 1.0) * px).rgb;
      vec4 centre = texture2D(tDiffuse, vUv);
      vec3 weights = vec3(0.299, 0.587, 0.114);
      float lnw = dot(nw, weights), lne = dot(ne, weights), lsw = dot(sw, weights), lse = dot(se, weights);
      float lm = dot(centre.rgb, weights);
      float lmin = min(lm, min(min(lnw, lne), min(lsw, lse)));
      float lmax = max(lm, max(max(lnw, lne), max(lsw, lse)));
      vec2 dir = vec2(-((lnw + lne) - (lsw + lse)), (lnw + lsw) - (lne + lse));
      float reduce = max((lnw + lne + lsw + lse) * 0.03125, 1.0 / 128.0);
      float scale = 1.0 / (min(abs(dir.x), abs(dir.y)) + reduce);
      dir = clamp(dir * scale, vec2(-8.0), vec2(8.0)) * px;
      vec3 a = 0.5 * (texture2D(tDiffuse, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(tDiffuse, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
      vec3 b = a * 0.5 + 0.25 * (texture2D(tDiffuse, vUv - dir * 0.5).rgb + texture2D(tDiffuse, vUv + dir * 0.5).rgb);
      float lb = dot(b, weights);
      gl_FragColor = vec4((lb < lmin || lb > lmax) ? a : b, centre.a);
    }`,
};

// --- Bloom: mix the blurred glow buffer over the image -------------------------

const MixShader = {
  uniforms: { tDiffuse: { value: null }, tBloom: { value: null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tBloom;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      gl_FragColor = vec4(base.rgb + texture2D(tBloom, vUv).rgb, base.a);
    }`,
};

// --- The chain --------------------------------------------------------------------

export function createEffects(renderer, scene, camera, config) {
  const { width, height } = config.frame;
  const pr = renderer.getPixelRatio();
  // The picture itself (the scene and its passes) is drawn at `renderScale` of the screen's pixels (setRenderScale:
  // the phone draws it at its full resolution when the island is seen whole, its small details sharp, and at 2x
  // when zoomed in, the details large), scaled up to the screen by the last pass. (The glow and the sky keep
  // their own resolution, config.glowScale and backgroundScale.)
  let renderScale = config.renderScale ?? 1;
  const mainPr = () => pr * renderScale;
  const atmosphere = new THREE.Group();
  atmosphere.name = 'atmosphere';
  scene.add(atmosphere);
  const options = { bloom: true, particles: true, clouds: true, aurora: true, tilt: false, ao: false, fxaa: false, backdrop: 'look' };
  // What is left out of the glow buffer (render/layers.js) is drawn in the picture.
  camera.layers.enable(LAYERS.noGlow);
  // The glow buffer: drawn again every `glowEvery` pictures (setGlowEvery: the phone, when nothing moves the
  // view, every other one), or at the next picture when something changed (`glowStale`).
  let glowEvery = 1;
  let glowFrame = 0;
  let glowStale = true;
  // The soft halos of the lights (sprites named 'halo'), drawn all at once (render/haloBatch.js).
  const halos = createHaloBatch(scene);
  // The background a look is painted with: its own ('look'), black ('black'), or 'halo': the app's frameless
  // island, its look's glow kept around the island only and black beyond (the sky stays: stars, a planet).
  const BLACK = 'radial-gradient(circle at 50% 50%, #000000 0%, #000000 100%)';
  // (`config.skyMargin`: the sky (background, night sky) painted that much wider than the frame on every side,
  // a share of it: zoomed in and moved, the view never runs off its edge. `config.backgroundScale`: painted at
  // that share of the picture's resolution: a soft gradient and small stars, cheaper to paint.)
  const margin = config.skyMargin ?? 0;
  const paintScale = config.backgroundScale ?? 1;
  const skyW = Math.round(width * (1 + 2 * margin) * pr * paintScale);
  const skyH = Math.round(height * (1 + 2 * margin) * pr * paintScale);
  function haloOf(css) {
    // The gradient pulled in so it ends (black) about half a frame width from the centre.
    const k = Math.min(1, ((config.haloReach ?? 0.52) * width) / Math.hypot((width * (1 + 2 * margin)) / 2, (height * (1 + 2 * margin)) / 2));
    const stops = [...css.matchAll(/(#[0-9a-f]{6})\s+([\d.]+)%/gi)].map(([, color, stop]) => `${color} ${(Number(stop) * k).toFixed(1)}%`);
    return `radial-gradient(circle at 50% 50%, ${stops.join(', ')}, #000000 ${(100 * k + 4).toFixed(1)}%, #000000 100%)`;
  }
  const cssOf = (someLook) => (options.backdrop === 'black' ? BLACK : options.backdrop === 'halo' ? haloOf(someLook.background) : someLook.background);
  let look = null;
  let particles = null;
  let clouds = null;
  let aurora = null;
  // Objects left out of the glow pass (see render()).
  const noGlow = new Set();
  // Night (setNight): 0 day .. 1 night (and the look it was set for).
  let night = 0;
  let nightFor = null;
  const nightSky = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: nightSkyTexture(skyW, skyH, config.nightHaze ?? 1), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
  );
  nightSky.name = 'night-sky';
  nightSky.visible = false;
  scene.add(nightSky);

  // Main chain: scene -> (AO) -> (bloom mix) -> (tilt-shift) -> output (tone mapping, sRGB).
  const target = new THREE.WebGLRenderTarget(width * mainPr(), height * mainPr(), { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(mainPr());
  composer.setSize(width, height);
  composer.addPass(new RenderPass(scene, camera));
  const aoPass = new GTAOPass(scene, camera, width, height);
  // The AO measures the depth and normals of the scene. Hidden while it does:
  // - the particles and clouds (drawn in the image already, not solid ground);
  // - the background: three.js draws a texture background as a 2 x 2 plane
  //   with its own shader, but the AO replaces every material by its normal
  //   material, so that plane turned into a real 2 x 2 square at the origin
  //   (a dark "tile" in the middle of the island).
  const aoRender = aoPass.render.bind(aoPass);
  aoPass.render = (...args) => {
    const background = scene.background;
    scene.background = null;
    atmosphere.visible = false;
    const skyWas = nightSky.visible;
    nightSky.visible = false;
    aoRender(...args);
    nightSky.visible = skyWas;
    atmosphere.visible = true;
    scene.background = background;
  };
  // What does not make shade either: sprites (the halos of the lights, dust
  // and steam puffs: the AO would see them as solid squares) and what is
  // see-through and writes no depth (highlights), or a ghost being moved.
  aoPass.overrideVisibility = function overrideVisibility() {
    const cache = this._visibilityCache;
    this.scene.traverse((object) => {
      cache.set(object, object.visible);
      const m = object.material;
      if (object.isPoints || object.isLine || object.isSprite) object.visible = false;
      else if (m && !Array.isArray(m) && (m.userData?.ghost || (m.transparent && !m.depthWrite))) object.visible = false;
    });
  };
  composer.addPass(aoPass);
  // (The glow is added over the picture by the output pass itself (tone mapping, sRGB), one pass over the whole
  // picture less; by its own pass only with the tilt-shift, which blurs it with the rest.)
  const mixPass = new ShaderPass(MixShader);
  composer.addPass(mixPass);
  const tiltH = new ShaderPass(HorizontalTiltShiftShader);
  const tiltV = new ShaderPass(VerticalTiltShiftShader);
  composer.addPass(tiltH);
  composer.addPass(tiltV);
  const outputPass = new OutputPass();
  // (It also sharpens a little when the picture is drawn smaller than the screen and scaled up by it, the last
  // pass: `sharpen`, `texel` the size of a pixel of the picture.)
  Object.assign(outputPass.uniforms, { tBloom: { value: null }, bloomMix: { value: 0 }, sharpen: { value: 0 }, texel: { value: new THREE.Vector2(1 / (width * mainPr()), 1 / (height * mainPr())) } });
  outputPass.material.fragmentShader = outputPass.material.fragmentShader
    .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse;\n\t\tuniform sampler2D tBloom;\n\t\tuniform float bloomMix;\n\t\tuniform float sharpen;\n\t\tuniform vec2 texel;')
    .replace('gl_FragColor = texture2D( tDiffuse, vUv );', `gl_FragColor = texture2D( tDiffuse, vUv );
			if ( sharpen > 0.0 ) {
				vec3 around = texture2D( tDiffuse, vUv + vec2( texel.x, 0.0 ) ).rgb + texture2D( tDiffuse, vUv - vec2( texel.x, 0.0 ) ).rgb + texture2D( tDiffuse, vUv + vec2( 0.0, texel.y ) ).rgb + texture2D( tDiffuse, vUv - vec2( 0.0, texel.y ) ).rgb;
				gl_FragColor.rgb = max( gl_FragColor.rgb + sharpen * ( gl_FragColor.rgb * 4.0 - around ), vec3( 0.0 ) );
			}
			if ( bloomMix > 0.0 ) gl_FragColor.rgb += bloomMix * texture2D( tBloom, vUv ).rgb;`);
  composer.addPass(outputPass);
  const fxaaPass = new ShaderPass(FxaaShader);
  fxaaPass.uniforms.resolution.value.set(width * mainPr(), height * mainPr());
  composer.addPass(fxaaPass);

  // Glow chain: the scene with only what glows, blurred. Drawn off screen.
  // (`config.glowScale`: the glow drawn at a share of the picture's resolution, 1 by default: the phone draws it
  // at half, a quarter of the pixels, hardly different once blurred.)
  const glowPr = pr * (config.glowScale ?? 1);
  const glowComposer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(width * glowPr, height * glowPr, { type: THREE.HalfFloatType }));
  glowComposer.renderToScreen = false;
  glowComposer.setPixelRatio(glowPr);
  glowComposer.setSize(width, height);
  glowComposer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.5, 0.4, 0);
  glowComposer.addPass(bloomPass);
  mixPass.uniforms.tBloom.value = glowComposer.renderTarget2.texture;
  outputPass.uniforms.tBloom.value = glowComposer.renderTarget2.texture;

  function updatePasses() {
    aoPass.enabled = options.ao;
    mixPass.enabled = options.bloom && options.tilt;
    outputPass.uniforms.bloomMix.value = options.bloom && !options.tilt ? 1 : 0;
    glowStale = true;
    fxaaPass.enabled = options.fxaa;
    tiltH.enabled = options.tilt;
    tiltV.enabled = options.tilt;
    // Slight tilt-shift: sharp in the middle, a little blur towards top and bottom.
    tiltH.uniforms.h.value = 1.2 / (width * mainPr());
    tiltV.uniforms.v.value = 1.2 / (height * mainPr());
    tiltH.uniforms.r.value = 0.5;
    tiltV.uniforms.r.value = 0.5;
    if (particles) particles.visible = options.particles;
    if (clouds) clouds.group.visible = options.clouds;
    if (aurora) aurora.visible = options.aurora;
  }

  // Call when the camera zoom changes: the AO radius follows it.
  function fitAO() {
    const viewSize = camera.top - camera.bottom;
    aoPass.updateGtaoMaterial({ radius: viewSize * 0.04, distanceExponent: 1.5, thickness: viewSize * 0.05, scale: 1.0, samples: 16 });
    aoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    aoPass.blendIntensity = 0.6;
  }

  // New island (or new planet): background, particles and clouds for it.
  // The background of a look, painted ahead (a landing prepared while
  // cruising: setIsland then takes it as it is). One kept at a time.
  let painted = null;
  function preloadBackground(nextLook) {
    painted = { look: nextLook, backdrop: options.backdrop, texture: backgroundTexture(cssOf(nextLook), skyW, skyH, nextLook.sky) };
  }

  function setIsland(islandGroup, island, newLook, headroomTop) {
    look = newLook;
    shadowDirty = true;
    scene.background?.dispose?.();
    scene.background = painted?.look === look && painted.backdrop === options.backdrop ? painted.texture : backgroundTexture(cssOf(look), skyW, skyH, look.sky);
    painted = null;
    atmosphere.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    atmosphere.clear();
    particles = null;
    clouds = null;
    aurora = null;
    const fx = look.effects;
    const s = config.cellSize;
    // Particles over the island, from the ground up to well above the highest
    // point (mountain tops or the building headroom): snow starts falling
    // above the peaks, spores float over the mountain tops.
    const ground = new THREE.Box3().setFromObject(islandGroup.getObjectByName('ground'));
    const box = ground.clone();
    box.min.y = 0.1 * s;
    box.max.y = Math.max(ground.max.y, headroomTop) + (fx.particles.above ?? 2) * s;
    box.expandByVector(new THREE.Vector3(-0.5, 0, -0.5).multiplyScalar(s));
    // (Their size is a share of the frame, as on the web's 600-pixel view, whatever the screen.)
    particles = buildParticles(fx.particles, box, island.seed, pr * (config.particleScale ?? 1));
    atmosphere.add(particles);
    // Clouds drifting in the sky above the island (planets that have them):
    // higher than the island and the tallest building.
    if (fx.clouds) {
      const all = new THREE.Box3().setFromObject(islandGroup);
      all.max.y = Math.max(all.max.y, headroomTop);
      clouds = buildClouds(fx.clouds, all, island.seed);
      atmosphere.add(clouds.group);
    }
    // The aurora (planets that have one), behind everything.
    if (look.sky?.aurora) {
      aurora = buildAurora(look.sky.aurora);
      atmosphere.add(aurora);
    }
    bloomPass.strength = fx.bloom.strength + 0.15 * night * nightBoost(look.buildings?.lightLevel);
    // Radius 0 = a tight glow around what shines, 1 = spread wide (same total light).
    bloomPass.radius = fx.bloom.radius;
    updatePasses();
    fitAO();
  }

  function set(name, on) {
    options[name] = on;
    updatePasses();
  }

  // Night: 0 (day) to 1: the background darkens, stars come out (unless the
  // planet's sky has its own), a little more bloom (render/lighting.js
  // setDaylight does the lights).
  function setNight(n) {
    if (n === night && look === nightFor) return;
    night = n;
    nightFor = look;
    scene.backgroundIntensity = 1 - 0.6 * n;
    nightSky.material.opacity = look?.sky?.stars ? 0 : n;
    nightSky.visible = nightSky.material.opacity > 0.01;
    // (A little more bloom at night, less where the lights shine a lot already.)
    if (look) bloomPass.strength = look.effects.bloom.strength + 0.15 * n * nightBoost(look.buildings?.lightLevel);
    // The clouds' own soft light fades at night (they are lit by the moon).
    clouds?.group.traverse((o) => {
      const m = o.material;
      if (!m?.emissive) return;
      m.userData.emissiveDay ??= m.emissiveIntensity;
      m.emissiveIntensity = m.userData.emissiveDay * (1 - 0.85 * n);
    });
  }
  // The night sky stays far behind the island, facing the camera, filling the
  // frame: the fitted frame (camera.userData.reference, render/scene.js), so it
  // zooms and moves with the island when the player zooms in.
  const skyCentre = new THREE.Vector3();
  // The island's view, widened by the sky's margin on every side.
  function skyFrame() {
    const ref = camera.userData.reference;
    if (!ref) return null;
    const w = (ref.right - ref.left) * margin;
    const h = (ref.top - ref.bottom) * margin;
    return { left: ref.left - w, right: ref.right + w, top: ref.top + h, bottom: ref.bottom - h };
  }
  function placeNightSky() {
    if (!nightSky.visible) return;
    const ref = skyFrame() ?? camera;
    camera.updateMatrixWorld();
    skyCentre.set((ref.left + ref.right) / 2, (ref.top + ref.bottom) / 2, -camera.far * 0.9);
    nightSky.position.copy(camera.localToWorld(skyCentre));
    nightSky.quaternion.copy(camera.quaternion);
    nightSky.scale.set((ref.right - ref.left) / camera.zoom, (ref.top - ref.bottom) / camera.zoom, 1);
  }

  // The background (a picture covering the frame) shows the part of itself the
  // camera sees of the fitted frame: zoomed in, it zooms too.
  function fitBackground() {
    const background = scene.background;
    if (!background?.isTexture) return;
    const ref = skyFrame();
    if (!ref) { background.repeat.set(1, 1); background.offset.set(0, 0); return; }
    const w = ref.right - ref.left;
    const h = ref.top - ref.bottom;
    background.repeat.set((camera.right - camera.left) / w, (camera.top - camera.bottom) / h);
    background.offset.set((camera.left - ref.left) / w, (camera.bottom - ref.bottom) / h);
  }

  // What is drawn in screen space follows the player's zoom: the particles' size, the aurora's place.
  function followView() {
    const ref = camera.userData.reference;
    const viewW = camera.right - camera.left;
    const viewH = camera.top - camera.bottom;
    // (The particles grow as the square root of the zoom, not as much as the zoom: zoomed in three times, a
    // speck of dust nine times larger covered the screen with see-through dots to blend.)
    if (particles) particles.material.uniforms.zoom.value = ref ? Math.sqrt((ref.top - ref.bottom) / viewH) : 1;
    if (aurora) {
      if (!ref) aurora.material.uniforms.view.value.set(1, 1, 0, 0);
      else aurora.material.uniforms.view.value.set(
        (ref.right - ref.left) / viewW, (ref.top - ref.bottom) / viewH,
        ((ref.left + ref.right) - (camera.left + camera.right)) / viewW, ((ref.top + ref.bottom) - (camera.top + camera.bottom)) / viewH,
      );
    }
  }

  // The clouds lay their lanes out on a frame: the fitted one, made square if it
  // is taller than wide (a phone screen: the lanes stay just above the island,
  // as in the square web view, rather than at the top of a tall screen).
  const cloudView = Object.create(camera);
  function cloudCamera() {
    const ref = camera.userData.reference;
    if (!ref) return camera;
    const halfW = (ref.right - ref.left) / 2;
    const halfH = Math.min((ref.top - ref.bottom) / 2, halfW);
    const cy = (ref.top + ref.bottom) / 2;
    cloudView.left = ref.left;
    cloudView.right = ref.right;
    cloudView.top = cy + halfH;
    cloudView.bottom = cy - halfH;
    return cloudView;
  }

  // The sun's shadows (a 4096 x 4096 map) are drawn again every third frame
  // only: what moves (rotors, a building dropping in) moves slowly, and it
  // spares a whole pass over the scene.
  let frame = 0;
  // (`config.shadowEvery`: every that many pictures instead. `config.shadowInterval` (seconds): the phone
  // draws them only when something asks (markShadows: a building put down, a flight) and otherwise that often
  // (the crew walking): a sharp map at little cost.)
  const shadowEvery = config.shadowEvery ?? 3;
  const shadowInterval = config.shadowInterval ?? 0;
  let shadowDirty = true;
  let shadowAt = -Infinity;
  // `time`: the game's time (platform/clock.js), the same for the whole picture.
  function render(time) {
    renderer.shadowMap.autoUpdate = false;
    if (shadowInterval) {
      const due = shadowDirty || Math.abs(time - shadowAt) >= shadowInterval;
      renderer.shadowMap.needsUpdate = due;
      if (due) { shadowAt = time; shadowDirty = false; }
    } else renderer.shadowMap.needsUpdate = frame++ % shadowEvery === 0;
    if (particles) particles.material.uniforms.time.value = time;
    if (clouds) clouds.update(time, cloudCamera());
    fitBackground();
    followView();
    if (aurora) aurora.material.uniforms.time.value = time;
    placeNightSky();
    if (space >= 0.5) nightSky.visible = false;
    // The world matrices, once for the whole picture (both passes and the halos use them; three.js would work
    // them out again for each pass).
    scene.updateMatrixWorld();
    const autoUpdate = scene.matrixWorldAutoUpdate;
    scene.matrixWorldAutoUpdate = false;
    halos.update();
    const skyWas = nightSky.visible;
    const glowNow = glowStale || glowFrame++ % glowEvery === 0;
    // (What does not shine stays out of the glow pass: its visibility is
    // kept in userData.shown by its owner.)
    for (const o of noGlow) { o.userData.shown = o.visible; o.visible = false; }
    if (options.bloom && glowNow) {
      glowStale = false;
      camera.layers.disable(LAYERS.noGlow);
      nightSky.visible = false; // (the stars do not bloom)
      // Glow buffer: only what glows, no background, no clouds, only glowing particles.
      const background = scene.background;
      scene.background = null;
      const particlesWere = particles?.visible;
      const cloudsWere = clouds?.group.visible;
      if (particles) particles.visible = options.particles && look.effects.particles.bloom;
      if (clouds) clouds.group.visible = false;
      setGlowOnly(true);
      glowComposer.render(); // (the shadows are drawn once, for both passes)
      setGlowOnly(false);
      camera.layers.enable(LAYERS.noGlow);
      scene.background = background;
      if (particles) particles.visible = particlesWere;
      if (clouds) clouds.group.visible = cloudsWere;
    }
    nightSky.visible = skyWas;
    for (const o of noGlow) o.visible = o.userData.shown ?? true;
    composer.render();
    scene.matrixWorldAutoUpdate = autoUpdate;
  }

  // Leaving the planet (render/flight.js): 0 on the island .. 1 in space.
  // Out in space, the planet's atmosphere (particles, clouds, the aurora)
  // and its night sky are left behind.
  let space = 0;
  function setSpace(k) {
    space = k;
    atmosphere.visible = k < 0.5;
  }

  // Compiles the shaders of `object` (not in the scene) the way the main
  // pass will draw them, in the background: into the composer's buffer
  // (linear colours, no tone mapping: three.js builds other shaders for the
  // canvas). Resolves when they are ready.
  function compileAsync(object) {
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(composer.readBuffer);
    const ready = renderer.compileAsync(object, camera, scene);
    renderer.setRenderTarget(previous);
    return ready;
  }

  // 'look' or 'black' (see cssOf): the background painted again.
  function setBackdrop(mode) {
    if (options.backdrop === mode) return;
    options.backdrop = mode;
    if (!look) return;
    scene.background?.dispose?.();
    scene.background = backgroundTexture(cssOf(look), skyW, skyH, look.sky);
  }

  return {
    render, set, setIsland, setNight, fitAO, compileAsync, options, setSpace, noGlow, preloadBackground, setBackdrop,
    markShadows: () => { shadowDirty = true; },
    // The glow buffer drawn every `n` pictures (1: every picture).
    setGlowEvery: (n) => { glowEvery = Math.max(1, Math.round(n)); },
    // The halos gathered again at the next picture (something was built or moved).
    refreshHalos: () => halos.refresh(),
    // The picture drawn at `scale` of the screen's pixels (see renderScale).
    setRenderScale(scale) {
      if (scale === renderScale) return;
      renderScale = scale;
      composer.setPixelRatio(mainPr());
      composer.setSize(width, height);
      fxaaPass.uniforms.resolution.value.set(width * mainPr(), height * mainPr());
      outputPass.uniforms.texel.value.set(1 / (width * mainPr()), 1 / (height * mainPr()));
      outputPass.uniforms.sharpen.value = scale < 0.99 && !options.fxaa ? 0.18 : 0;
      updatePasses();
    },
    getRenderScale: () => renderScale,
    // (For the developer: the picture as it is drawn, at `scale` of the screen's pixels, without the sky behind
    // the island (transparent there), the particles nor the aurora. { width, height, data }: RGBA bytes, rows top
    // first.)
    capture(time, scale = 2) {
      const was = { scale: renderScale, background: scene.background, color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), toScreen: composer.renderToScreen, fxaa: fxaaPass.enabled, particles: particles?.visible, aurora: aurora?.visible, sky: nightSky.visible };
      this.setRenderScale(scale);
      scene.background = null;
      renderer.setClearColor(0x000000, 0);
      if (particles) particles.visible = false;
      if (aurora) aurora.visible = false;
      composer.renderToScreen = false;
      fxaaPass.enabled = false;
      glowStale = true;
      const background = scene.background;
      render(time);
      nightSky.visible = false;
      // (The finished picture is in the composer's buffer: copied to plain bytes.)
      const source = composer.readBuffer;
      const w = source.width;
      const h = source.height;
      const bytes = new THREE.WebGLRenderTarget(w, h);
      const copy = new ShaderPass({ uniforms: { tDiffuse: { value: null } }, vertexShader: MixShader.vertexShader, fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main() { gl_FragColor = texture2D(tDiffuse, vUv); }' });
      copy.render(renderer, bytes, source);
      const raw = new Uint8Array(w * h * 4);
      renderer.readRenderTargetPixels(bytes, 0, 0, w, h, raw);
      bytes.dispose();
      copy.material.dispose();
      const data = new Uint8Array(raw.length);
      for (let y = 0; y < h; y++) data.set(raw.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
      scene.background = was.background ?? background;
      renderer.setClearColor(was.color, was.alpha);
      composer.renderToScreen = was.toScreen;
      fxaaPass.enabled = was.fxaa;
      if (particles) particles.visible = was.particles;
      if (aurora) aurora.visible = was.aurora;
      nightSky.visible = was.sky;
      this.setRenderScale(was.scale);
      glowStale = true;
      return { width: w, height: h, data };
    },
  };
}
