// Thumbnails for the asset gallery and the build menu: every model (or
// building) is rendered once, in the same isometric view as the base, by one
// shared offscreen renderer.

import * as THREE from 'three';
import { loadModel } from './models.js';

const SIZE = 192;

let thumbRenderer = null;
let thumbScene = null;
let thumbCamera = null;
const cache = new Map();
let queue = Promise.resolve();

function setup() {
  thumbRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  thumbRenderer.setSize(SIZE, SIZE, false);
  thumbScene = new THREE.Scene();
  thumbScene.add(new THREE.HemisphereLight(0xd8c8ff, 0x3a2340, 1.6));
  const sun = new THREE.DirectionalLight(0xfff1dd, 2.2);
  sun.position.set(-12, 20, 8);
  thumbScene.add(sun);
  thumbCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  // Same direction as the base view (30 degrees down, 45 around).
  thumbCamera.position.set(30, 30 * Math.SQRT2 * Math.tan(THREE.MathUtils.degToRad(30)), 30);
  thumbCamera.lookAt(0, 0, 0);
  thumbCamera.updateMatrixWorld();
}

async function render(makeObject) {
  if (!thumbRenderer) setup();
  const model = await makeObject();
  thumbScene.add(model);

  // Fit the model: project its bounding box corners in camera space.
  const box = new THREE.Box3().setFromObject(model);
  const view = thumbCamera.matrixWorldInverse;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    const p = new THREE.Vector3(x, y, z).applyMatrix4(view);
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  const half = (Math.max(maxX - minX, maxY - minY) / 2) * 1.1;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  Object.assign(thumbCamera, { left: cx - half, right: cx + half, top: cy + half, bottom: cy - half });
  thumbCamera.updateProjectionMatrix();

  thumbRenderer.render(thumbScene, thumbCamera);
  thumbScene.remove(model);
  return thumbRenderer.domElement.toDataURL('image/png');
}

// Returns a data URL (PNG) of `makeObject()` (a promise of a three.js object),
// cached by `key`. Renders are queued one at a time; `stillWanted()` is asked
// just before rendering, so thumbnails of a page that is no longer shown are
// skipped (rejected with 'cancelled').
export function getObjectThumbnail(key, makeObject, stillWanted = () => true) {
  if (!cache.has(key)) {
    const job = queue.then(() => {
      if (!stillWanted()) {
        cache.delete(key);
        throw new Error('cancelled');
      }
      return render(makeObject);
    });
    queue = job.catch(() => {});
    cache.set(key, job);
  }
  return cache.get(key);
}

// Thumbnail of one model file (path relative to assets/models/).
export function getThumbnail(path, stillWanted = () => true) {
  return getObjectThumbnail(path, () => loadModel(path), stillWanted);
}
