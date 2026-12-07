// Low-poly clouds drifting slowly in the sky ABOVE the island (Terra).
//
// Each cloud is a few flattened, jittered balls merged into one mesh, a bit
// see-through (settings.opacity). Every cloud floats higher than the highest
// point of the island (mountains, trees, building headroom), so nothing on the
// island can ever hide it, at any camera angle.
//
// They drift on that high, flat layer along the wind: mostly to the right of
// the screen, turned `heading` degrees towards the viewer (from slightly
// behind on the left to slightly ahead on the right, so they also slide a
// little down the screen). Each cloud has a lane (its height on screen when it
// crosses the middle of the frame) in the upper part of the frame, and wraps
// around once fully outside the frame (never pops in or out on screen).
// Lanes follow the camera: the layout is the same at any camera angle.
//
// Settings per planet in render/planetLooks.js (effects.clouds): Terra, Thalassa.
// (The tests run this in Node: platform/node.js finds 'three'.)

import * as THREE from 'three';
import { createRng, deriveSeed } from '../engine/rng.js';

// Lanes: height on screen (fraction of the frame from the bottom) where the
// cloud crosses the middle of the frame; cloud length (fraction of the frame
// height); how far above the island's highest point (world units).
export const CLOUD_LAYOUT = { lane: [0.66, 0.86], size: [0.13, 0.19], above: [0.6, 1.6] };

// A cloud of `puffs` balls along x, about 1 unit long, flat bottom, top white
// and underside in `shade`. Returns a non-indexed geometry with colours.
function cloudGeometry(rng, puffs, top, shade) {
  const positions = [];
  const colors = [];
  const white = new THREE.Color(top);
  const under = new THREE.Color(shade);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < puffs; i++) {
    const u = puffs === 1 ? 0 : i / (puffs - 1) - 0.5; // -0.5 .. 0.5 along the cloud
    const middle = 1 - Math.abs(u) * 1.2; // bigger, higher puffs in the middle
    const r = (0.16 + 0.14 * middle) * rng.range(0.85, 1.15);
    const cx = u * 0.75 + rng.range(-0.04, 0.04);
    const cy = r * 0.25 * middle;
    const cz = rng.range(-0.08, 0.08);
    const ball = new THREE.IcosahedronGeometry(1, 1);
    const pos = ball.getAttribute('position');
    const salt = rng.int(2 ** 31);
    // Same jitter for the same corner of the ball (faces stay joined).
    const jitter = (x, y, z) => {
      let h = salt ^ 0x9e3779b9;
      for (const v of [x, y, z]) {
        h = Math.imul(h ^ Math.round(v * 1e4), 0x85ebca6b);
        h ^= h >>> 13;
      }
      return 0.88 + 0.24 * (((Math.imul(h, 0xc2b2ae35) >>> 0) % 1000) / 1000);
    };
    const point = (k, v) => {
      const x = pos.getX(k);
      const y = pos.getY(k);
      const z = pos.getZ(k);
      const f = jitter(x, y, z) * r;
      // Flattened (clouds are wider than tall), flat underneath.
      return v.set(cx + x * f * 1.15, cy + Math.max(y * f * 0.7, -r * 0.3), cz + z * f);
    };
    for (let k = 0; k < pos.count; k += 3) {
      point(k, a);
      point(k + 1, b);
      point(k + 2, c);
      const ny = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize().y;
      // Light on top, soft blue-grey underneath.
      const col = under.clone().lerp(white, THREE.MathUtils.smoothstep(ny, -0.6, 0.5));
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      for (let n = 0; n < 3; n++) colors.push(col.r, col.g, col.b);
    }
    ball.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals(); // not indexed: flat faces, low-poly look
  return geometry;
}

// settings: { count, speed, heading, opacity, color, shade, size? } (see planetLooks.js):
//   size: [min, max] cloud length (share of the frame height), CLOUD_LAYOUT.size by default;
//   speed: fraction of the frame width per second; heading: degrees from
//   "straight to the right of the screen" towards the viewer.
// islandBox: THREE.Box3 around the island and what stands on it (world units).
// Returns { group, clouds, update(time, camera) }.
export function buildClouds(settings, islandBox, seed) {
  const rng = createRng(deriveSeed(seed, 'clouds'));
  const group = new THREE.Group();
  group.name = 'clouds';
  // See-through clouds in two steps, so each cloud is one even veil (its
  // overlapping balls do not show through each other): first its depth only,
  // then its colour where it is the front-most surface. Both drawn after the
  // island (transparent objects), so the island shows through the veil.
  const depthMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, flatShading: true, roughness: 1, metalness: 0,
    // A little light of their own, so the shaded side stays soft.
    emissive: new THREE.Color(settings.shade), emissiveIntensity: 0.25,
    transparent: true, opacity: settings.opacity, depthWrite: false, depthFunc: THREE.LessEqualDepth,
  });
  material.userData.noGlow = true; // no fresnel rim glow (render/lighting.js)

  const clouds = [];
  for (let i = 0; i < settings.count; i++) {
    const geometry = cloudGeometry(rng, 4 + rng.int(3), settings.color, settings.shade);
    const cloud = new THREE.Group();
    cloud.name = `cloud-${i}`;
    const depth = new THREE.Mesh(geometry, depthMaterial);
    const veil = new THREE.Mesh(geometry, material);
    depth.renderOrder = 10 + 2 * i;
    veil.renderOrder = 11 + 2 * i;
    cloud.add(depth, veil);
    group.add(cloud);
    clouds.push({
      mesh: cloud,
      // Spread evenly along the way, so they never bunch up.
      phase: (i + rng.range(0.1, 0.6)) / settings.count,
      lane: THREE.MathUtils.lerp(...CLOUD_LAYOUT.lane, (i + rng.range(0.2, 0.8)) / settings.count),
      size: rng.range(...(settings.size ?? CLOUD_LAYOUT.size)),
      above: rng.range(...CLOUD_LAYOUT.above),
      speed: settings.speed * rng.range(0.8, 1.2),
    });
  }
  // Lanes mixed up, so the first cloud is not always the lowest.
  const lanes = clouds.map((c) => c.lane);
  clouds.forEach((c, i) => { c.lane = lanes[(i * 2) % lanes.length]; });

  const heading = THREE.MathUtils.degToRad(settings.heading ?? 0);
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const back = new THREE.Vector3();
  const toViewer = new THREE.Vector3();
  const wind = new THREE.Vector3();
  const camPos = new THREE.Vector3();

  // Places the clouds for time `time` (seconds) in the view of `camera`
  // (the orthographic camera of the app, already fitted to the island).
  function update(time, camera) {
    camera.updateMatrixWorld();
    camera.matrixWorld.extractBasis(right, up, back); // right has no height (no roll)
    camPos.setFromMatrixPosition(camera.matrixWorld);
    toViewer.set(back.x, 0, back.z).normalize();
    wind.set(right.x, 0, right.z).normalize().multiplyScalar(Math.cos(heading)).addScaledVector(toViewer, Math.sin(heading));
    const viewW = camera.right - camera.left;
    const viewH = camera.top - camera.bottom;
    const middle = (camera.left + camera.right) / 2;
    for (const c of clouds) {
      const length = c.size * viewH;
      // The cloud's height: above everything on the island, its flat bottom included.
      const height = islandBox.max.y + c.above + 0.15 * length;
      // Anchor: the point of that layer seen at the middle of the lane.
      const y = camera.bottom + c.lane * viewH;
      const z = (height - camPos.y - up.y * y) / back.y;
      // Along the wind, from fully off the left edge to fully off the right edge.
      const sMin = (camera.left - length - middle) / Math.cos(heading);
      const sMax = (camera.right + length - middle) / Math.cos(heading);
      const t = (((c.phase + time * c.speed * (viewW / (viewW + 2 * length))) % 1) + 1) % 1;
      const s = sMin + t * (sMax - sMin);
      c.mesh.position.copy(camPos).addScaledVector(right, middle).addScaledVector(up, y).addScaledVector(back, z).addScaledVector(wind, s);
      c.mesh.rotation.set(0, Math.atan2(-wind.z, wind.x), 0); // long side along the wind
      c.mesh.scale.setScalar(length);
    }
  }

  return { group, clouds, update };
}
