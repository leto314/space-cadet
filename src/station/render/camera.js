// The isometric camera and how it is zoomed to fit the island.
// Kept apart from scene.js (which needs a browser) so tests can run it in Node.
// (three.js as 'three': found in Node through platform/node.js.)

import * as THREE from 'three';

export function createIsoCamera(config, elevationDeg = config.camera.elevationDeg) {
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 500);
  setCameraAngle(camera, config, elevationDeg);
  return camera;
}

// Places the camera `elevationDeg` degrees above the horizon, looking at the
// origin, `azimuthOffsetDeg` around from the usual side.
export function setCameraAngle(camera, config, elevationDeg, azimuthOffsetDeg = 0) {
  const az = THREE.MathUtils.degToRad(config.camera.azimuthDeg + azimuthOffsetDeg);
  const el = THREE.MathUtils.degToRad(elevationDeg);
  const d = config.camera.distance;
  camera.position.set(
    d * Math.cos(el) * Math.sin(az),
    d * Math.sin(el),
    d * Math.cos(el) * Math.cos(az),
  );
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
}

// Every vertex of `objects` (in world space), plus `extraPoints`. Objects
// marked userData.noFit (the fading tail of a waterfall) are left out, unless
// `all` is set. Indexed meshes only give the vertices they use.
export function collectPoints(objects, extraPoints = [], { all = false } = {}) {
  const points = [...extraPoints];
  const v = new THREE.Vector3();
  for (const object of objects) {
    object.updateMatrixWorld(true);
    object.traverse((o) => {
      const pos = o.geometry?.getAttribute('position');
      if (!pos || (o.userData.noFit && !all)) return;
      const index = o.geometry.index;
      const used = index ? [...new Set(index.array)] : null;
      const count = used ? used.length : pos.count;
      for (let k = 0; k < count; k++) points.push(v.fromBufferAttribute(pos, used ? used[k] : k).applyMatrix4(o.matrixWorld).clone());
    });
  }
  return points;
}

// A few points that frame the same as all of `points` from any side and
// height (the farthest ones in many directions): moving the camera a little
// only needs these.
export function outlinePoints(points) {
  const picked = new Set();
  const d = new THREE.Vector3();
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    for (const up of [-1.5, -0.6, 0, 0.6, 1.5]) {
      d.set(Math.cos(a), up, Math.sin(a));
      let best = null;
      let bestDot = -Infinity;
      for (const p of points) {
        const dot = p.dot(d);
        if (dot > bestDot) { bestDot = dot; best = p; }
      }
      if (best) picked.add(best);
    }
  }
  return [...picked];
}

// Zooms the camera so every point is in the frame, `marginPx` away from the
// edges. `half`: a given zoom (half the view's height), only centred then.
// Returns the zoom it took.
export function fitCameraToPoints(camera, points, config, half = null) {
  if (points.length === 0) return;
  const { width, height, marginPx } = config.frame;
  camera.updateMatrixWorld();
  const view = camera.matrixWorldInverse;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const p = new THREE.Vector3();
  for (const point of points) {
    p.copy(point).applyMatrix4(view);
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  // Half size of the view in world units, so that the content plus margins fits.
  const halfW = (maxX - minX) / 2 / (1 - (2 * marginPx) / width);
  const halfH = (maxY - minY) / 2 / (1 - (2 * marginPx) / height);
  const aspect = width / height;
  half ??= Math.max(halfW / aspect, halfH);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  camera.left = cx - half * aspect;
  camera.right = cx + half * aspect;
  camera.top = cy + half;
  camera.bottom = cy - half;
  camera.updateProjectionMatrix();
  return half;
}

// The zoom (half the view's height) that keeps the island in the frame from
// the chosen elevation and from every angle of the small cone the camera may
// move in (config.camera.drag: sway and drag): every vertex from the chosen
// angle, the outline points (outlinePoints) from the edges of the cone.
// Leaves the camera at the chosen angle, fitted.
export function fitCone(camera, config, points, outline, elevationDeg) {
  const { drag } = config.camera;
  let zoom = 0;
  for (const az of [-drag.azimuthDeg, 0, drag.azimuthDeg]) {
    for (const el of [-drag.elevationDeg, 0, drag.elevationDeg]) {
      if (!az && !el) continue;
      setCameraAngle(camera, config, elevationDeg + el, az);
      zoom = Math.max(zoom, fitCameraToPoints(camera, outline, config) * 1.01);
    }
  }
  setCameraAngle(camera, config, elevationDeg);
  zoom = Math.max(zoom, fitCameraToPoints(camera, points, config));
  fitCameraToPoints(camera, points, config, zoom);
  return zoom;
}
