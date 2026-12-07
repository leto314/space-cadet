// Loads glTF models once and hands out copies. The files are read by the
// platform's assets (platform/index.js): the browser's glTF loader, or
// another one elsewhere.

import { getPlatform } from '../platform/index.js';
import { trimModel } from './modelTrim.js';

const cache = new Map();

// A copy of the model at `path` (relative to assets/models/). `trim`: optional
// rule to remove some of its pieces (see modelTrim.js), done once per rule.
export function loadModel(path, trim = null) {
  if (trim) {
    const key = `${path}|${JSON.stringify(trim)}`;
    if (!cache.has(key)) cache.set(key, loadModel(path).then((copy) => trimModel(copy, trim)));
    return cache.get(key).then((scene) => scene.clone(true));
  }
  if (!cache.has(path)) {
    cache.set(path, getPlatform().assets.model(`assets/models/${path}`).then((gltf) => {
      gltf.scene.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) fixMaterial(m);
        }
      });
      return gltf.scene;
    }));
  }
  return cache.get(path).then((scene) => scene.clone(true));
}

// Kenney's models are exported fully metallic (metallicFactor 1) although they
// are flat painted colours. Without an environment to reflect, metal renders
// almost black, so those are turned back into matte paint. See also the glass below.
function fixMaterial(material) {
  if (material && material.metalness >= 0.99 && !material.metalnessMap) {
    material.metalness = 0;
    material.roughness = Math.max(material.roughness ?? 1, 0.8);
  }
  // KayKit glass (the dome) is nearly invisible (10% opaque): a clearer,
  // lightly tinted glass, so a domed building reads as covered.
  if (material && material.transparent && material.opacity < 0.2) {
    material.opacity = 0.3;
    material.color.set(0xd4f1ff);
    material.emissive?.set(0x16303c);
    material.depthWrite = false;
  }
}
