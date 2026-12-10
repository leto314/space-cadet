// Three.js scene: renderer, isometric camera and lights.

import * as THREE from 'three';
import { createIsoCamera, setCameraAngle, collectPoints, fitCameraToPoints, outlinePoints, fitCone } from './camera.js';
import { createLighting } from './lighting.js';
import { createEffects } from './effects.js';

// `pixelRatio`: the screen's (platform `display`). On a phone (the app):
// `context`, the GL context to draw with, and `exactPixelRatio`, its drawing
// buffer's own ratio (it cannot be drawn larger than that and scaled down).
export function createScene(canvas, config, { pixelRatio = 1, context = undefined, exactPixelRatio = false } = {}) {
  const { width, height } = config.frame;

  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
  // Draw at 1.5x to 2x the frame size, even on standard screens: the browser
  // scales it down, which smooths the edges (supersampling).
  renderer.setPixelRatio(exactPixelRatio ? pixelRatio : Math.min(Math.max(pixelRatio, 1.5), 2));
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();

  // Orthographic camera = no perspective, parallel lines stay parallel.
  const camera = createIsoCamera(config);

  // Lighting in the mood of inspiration/base-overview.png: a warm key light
  // from the front left, a purple sky fill, and a cool purple rim light from
  // behind that outlines the edges.
  const hemi = new THREE.HemisphereLight(0xcbb4ff, 0x4a2238, 1.25);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffdcb4, 2.6);
  sun.position.set(-8, 22, 14);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096); // sharp shadows on the 600 px view
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  const rim = new THREE.DirectionalLight(0x9d74ff, 1.1);
  rim.position.set(-10, 8, -18);
  scene.add(rim);
  // Light bounced up from below (planet colour), so the underside is not black.
  const bounce = new THREE.DirectionalLight(0xffffff, 0.6);
  bounce.position.set(6, -20, 10);
  scene.add(bounce);
  const sunDirection = sun.position.clone().normalize();
  // Colours per planet and the lighting preset (flat / soft / glow).
  const lighting = createLighting(renderer, scene, { hemi, sun, rim, bounce, sunDirection });

  // Shadow box around `object` (and `extraPoints`, world: the room the buildings may take above it), so the
  // whole island gets sharp shadows: fitted to its real outline as the sun sees it (every vertex), not to a
  // sphere round it (a flat island seen from the sun's height takes far less than that): more of the shadow
  // map on the island, sharper shadows for the same size.
  const lightEye = new THREE.OrthographicCamera();
  function fitShadowTo(object, extraPoints = []) {
    const sphere = new THREE.Box3().setFromObject(object).getBoundingSphere(new THREE.Sphere());
    for (const p of extraPoints) sphere.expandByPoint(p);
    const r = sphere.radius;
    sun.target.position.copy(sphere.center);
    sun.position.copy(sphere.center).addScaledVector(sunDirection, r * 2);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
    // (As three.js places the shadow camera: at the light, looking at its target.)
    lightEye.position.copy(sun.position);
    lightEye.lookAt(sphere.center);
    lightEye.updateMatrixWorld();
    const box = new THREE.Box3();
    const p = new THREE.Vector3();
    for (const point of collectPoints([object], extraPoints)) box.expandByPoint(p.copy(point).applyMatrix4(lightEye.matrixWorldInverse));
    if (box.isEmpty()) {
      Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.1, far: r * 4 });
    } else {
      const pad = Math.max(box.max.x - box.min.x, box.max.y - box.min.y) * 0.02;
      Object.assign(sun.shadow.camera, { left: box.min.x - pad, right: box.max.x + pad, top: box.max.y + pad, bottom: box.min.y - pad, near: Math.max(0.1, -box.max.z - r * 0.1), far: -box.min.z + r * 0.1 });
    }
    sun.shadow.camera.updateProjectionMatrix();
  }

  // The camera: the angle chosen (slider), and small moves around it: a slow
  // sway (option) and the player's drag, which pulls it a little way round
  // and springs back when let go (config.camera.sway / drag). The zoom fits
  // the island from every angle of that small cone, so nothing leaves the
  // frame while it moves.
  const cam = config.camera;
  let elevation = cam.elevationDeg;
  let swayOn = false;
  const drag = { active: false, az: 0, el: 0, pullAz: 0, pullEl: 0, velAz: 0, velEl: 0 };
  let offset = { az: 0, el: 0 };

  // Zooms the camera so every vertex of `objects` (and `extraPoints`) is in the
  // frame: nothing of the island can end up outside the box.
  let lastFit = null;
  let outline = null;
  let zoom = null;
  // `measured`: the same, measured ahead (measure()).
  function fitTo(objects, extraPoints = [], measured = null) {
    const { points, edge } = measured ?? measure(objects, extraPoints);
    lastFit = points;
    outline = edge;
    fitZoom();
  }
  // What fitTo needs of `objects` (the vertices, the outline), measured
  // ahead (a landing prepared while cruising).
  function measure(objects, extraPoints = []) {
    const points = collectPoints(Array.isArray(objects) ? objects : [objects], extraPoints);
    return { points, edge: outlinePoints(points) };
  }

  // The zoom for the chosen angle: the island fits from the chosen angle
  // (every vertex) and from the edges of the cone (the outline points).
  function fitZoom() {
    if (!lastFit) return;
    zoom = fitCone(camera, config, lastFit, outline, elevation);
    place();
    fitAO();
  }

  // Puts the camera at the chosen angle plus the current offset, centred.
  function place() {
    setCameraAngle(camera, config, elevation + offset.el, offset.az);
    if (zoom) fitCameraToPoints(camera, offset.az || offset.el ? outline : lastFit, config, zoom);
    // (What stands in the sky, effects.js, is laid out on the island's own view: it zooms with the island, and
    // stays behind with it when the camera follows a flight.)
    camera.userData.reference = { left: camera.left, right: camera.right, top: camera.top, bottom: camera.bottom };
    if (focus?.k > 0) applyFocus();
    fitted = { left: camera.left, right: camera.right, top: camera.top, bottom: camera.bottom };
    applyUserView();
  }

  // The player's own view on top of the fitted one (the app: its Base page,
  // its Home): `zoom` (1: the island fitted, 2: twice as close) and a shift of
  // the picture by (`x`, `y`) frame pixels (right, down). Applied to the
  // fitted view (kept in `fitted`), so changing it costs no new fit.
  let userView = { zoom: 1, x: 0, y: 0 };
  let fitted = null;
  function applyUserView() {
    if (!fitted) return;
    const { zoom: z, x, y } = userView;
    const hw = (fitted.right - fitted.left) / 2 / z;
    const hh = (fitted.top - fitted.bottom) / 2 / z;
    const unit = (hh * 2) / height; // world units per frame pixel, once zoomed
    const cx = (fitted.left + fitted.right) / 2 - x * unit;
    const cy = (fitted.top + fitted.bottom) / 2 + y * unit;
    Object.assign(camera, { left: cx - hw, right: cx + hw, top: cy + hh, bottom: cy - hh });
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  function setView(next) {
    userView = { ...userView, ...next };
    applyUserView();
  }

  // A point the view is drawn to (a flight, render/flight.js): { point
  // (world), half (half the view's height there), k (0: the island's view,
  // 1: centred on the point) }, changed in place every frame, or null. The
  // camera stays at its angle: it moves along its own plane, so it can
  // follow a rocket far up (it keeps its distance from what it looks at).
  let focus = null;
  const work = { centre: new THREE.Vector3(), forward: new THREE.Vector3() };
  function applyFocus() {
    const { point, half, k } = focus;
    const aspect = width / height;
    const normalHalf = (camera.top - camera.bottom) / 2;
    // The island's view: its centre, on the plane through the origin.
    const centre = camera.localToWorld(work.centre.set((camera.left + camera.right) / 2, (camera.top + camera.bottom) / 2, -cam.distance));
    centre.lerp(point, k);
    const h = normalHalf + (half - normalHalf) * k;
    camera.getWorldDirection(work.forward);
    camera.position.copy(centre).addScaledVector(work.forward, -cam.distance);
    Object.assign(camera, { left: -h * aspect, right: h * aspect, top: h, bottom: -h });
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  // Changes how far the camera looks down, and fits the view again.
  function setElevation(deg) {
    elevation = deg;
    fitZoom();
  }

  // Soft limit: the further it is pulled, the harder it gets (never past `max`).
  const soft = (v, max) => max * Math.tanh(v / max);

  // Called every frame (time in seconds): the sway and the drag's spring.
  let lastTime = null;
  function update(time) {
    const dt = lastTime === null ? 0 : Math.min(0.05, time - lastTime);
    lastTime = time;
    if (!drag.active) {
      // Spring back (critically damped, about half a second).
      const k = 60;
      const c = 2 * Math.sqrt(k);
      drag.velAz += (-k * drag.az - c * drag.velAz) * dt;
      drag.velEl += (-k * drag.el - c * drag.velEl) * dt;
      drag.az += drag.velAz * dt;
      drag.el += drag.velEl * dt;
      if (Math.abs(drag.az) < 0.002 && Math.abs(drag.velAz) < 0.002) drag.az = drag.velAz = 0;
      if (Math.abs(drag.el) < 0.002 && Math.abs(drag.velEl) < 0.002) drag.el = drag.velEl = 0;
    }
    const sway = swayOn
      ? { az: Math.sin((time / cam.sway.period) * Math.PI * 2) * cam.sway.azimuthDeg, el: Math.sin((time / cam.sway.period) * Math.PI * 2 * 0.7 + 1) * cam.sway.elevationDeg }
      : { az: 0, el: 0 };
    // Following a flight (focus): the camera does not tilt up and down (a
    // tall rocket, close, would seem to stretch and squeeze); it may turn
    // slowly round it instead (focus.orbit, degrees).
    if (focus?.k > 0) {
      sway.el = 0;
      sway.az += (focus.orbit ?? 0) * focus.k;
    }
    const next = {
      az: soft(sway.az + drag.az, cam.drag.azimuthDeg),
      el: soft(sway.el + drag.el, cam.drag.elevationDeg),
    };
    if (next.az === offset.az && next.el === offset.el && !focus) return;
    offset = next;
    place();
  }

  // Dragging the view: start, move by (dx, dy) pixels since the start, end.
  const dragControl = {
    start() { drag.active = true; drag.pullAz = drag.az; drag.pullEl = drag.el; drag.velAz = drag.velEl = 0; },
    move(dx, dy) {
      if (!drag.active) return;
      // With resistance: the pull fades out towards the edge of the cone.
      drag.az = soft(drag.pullAz - (dx / cam.drag.pixels) * cam.drag.azimuthDeg, cam.drag.azimuthDeg);
      drag.el = soft(drag.pullEl + (dy / cam.drag.pixels) * cam.drag.elevationDeg, cam.drag.elevationDeg);
    },
    end() { drag.active = false; },
  };

  // Background, bloom, particles, clouds, tilt-shift, ambient occlusion.
  const effects = createEffects(renderer, scene, camera, config);
  const fitAO = () => effects.fitAO();

  // `time`: the game's time (platform/clock.js).
  function render(time) {
    effects.render(time);
  }

  return {
    renderer,
    scene,
    camera,
    fitTo,
    measure,
    fitShadowTo,
    setElevation,
    render,
    update,
    drag: dragControl,
    // The slow camera sway (option).
    setSway(on) { swayOn = on; },
    setLook: lighting.setLook,
    // The daylight now (engine/clock.js lightAt): 1 day, 0 night, `golden`
    // the warm light of dawn and dusk. Lights, sky, bloom.
    setDaylight(d, golden = 0) {
      lighting.setDaylight(d, golden);
      effects.setNight(1 - d);
    },
    setLighting: lighting.setPreset,
    // Switch an effect on or off: 'bloom', 'particles', 'clouds', 'aurora', 'tilt', 'ao'.
    setEffect: effects.set,
    // Call after building a new island: background, particles and clouds for it.
    setAtmosphere: effects.setIsland,
    // A look's background painted ahead (a landing prepared while cruising).
    preloadBackground: effects.preloadBackground,
    // Call after adding or rebuilding meshes (glow).
    prepare: lighting.prepare,
    // Compiles the shaders of an object ahead of time, in the background.
    compileAsync: effects.compileAsync,
    // The player's own zoom and shift (see applyUserView): setView({ zoom, x, y }), getView().
    setView,
    getView: () => ({ ...userView }),
    // 'look' (the planet's background, as on the web) or 'black' (the app: the island floating on black, with
    // the planet's sky): see effects.js.
    setBackdrop: (mode) => effects.setBackdrop(mode),
    // The sun's shadows drawn again on the next picture (see effects.js shadowInterval).
    markShadows: () => effects.markShadows(),
    // The glow buffer drawn every `n` pictures (effects.js), and the halos gathered again (haloBatch.js).
    setGlowEvery: (n) => effects.setGlowEvery(n),
    refreshHalos: () => effects.refreshHalos(),
    // The picture drawn at a share of the screen's pixels (effects.js renderScale).
    setRenderScale: (scale) => effects.setRenderScale(scale),
    getRenderScale: () => effects.getRenderScale(),
    // The picture without the sky, for the developer (effects.js capture).
    capture: (time, scale) => effects.capture(time, scale),
    // The view drawn to a point (a flight): see applyFocus; null: the island's view.
    setFocus(next) {
      focus = next;
      place();
    },
    // Leaving the planet (a flight): 0 on the island .. 1 in space (the
    // planet's sky covered, its atmosphere gone).
    setSpace: effects.setSpace,
    // Objects left out of the glow (bloom) pass (smoke: it does not shine).
    noGlow: effects.noGlow,
  };
}
