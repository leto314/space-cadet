// The soft lights of the base (the glow of the modules, the lamp posts) as a
// fixed set of point lights, always in the scene, moved where they are
// wanted. three.js builds its shaders for a number of lights: adding or
// removing one (a module built, a building moved...) rebuilt every shader
// of the scene, a freeze of a second or two. With a fixed pool, only
// positions, colours and intensities change.
//
// Buildings mark where they want light with a `lightSpot` (an empty object
// named so, its wish in userData: { color, intensity, distance, decay,
// rank }); the pool lights the best ones (lowest rank first), the others
// stay dark.

import * as THREE from 'three';

export const POOL_SIZE = 8;

// A spot wanting light, in the building's own units.
export function lightSpot(at, { color, intensity, distance, decay = 1.2, rank = 1 }) {
  const spot = new THREE.Object3D();
  spot.name = 'lightSpot';
  spot.position.fromArray(at);
  spot.userData.light = { color, intensity, distance, decay, rank };
  return spot;
}

export function createLightPool(size = POOL_SIZE) {
  const group = new THREE.Group();
  group.name = 'light-pool';
  const lights = Array.from({ length: size }, () => {
    const light = new THREE.PointLight(0xffffff, 0, 1, 1.2);
    group.add(light);
    return light;
  });
  // The wish each light follows, and how much of it shines now: scale(wish)
  // (the night: setScale, render/baseView.js setDaylight).
  const wishes = [];
  let scale = () => 1;

  // Lights the spots under `root` (the best `size` of them).
  function update(root) {
    root.updateMatrixWorld(true);
    const spots = [];
    root.traverse((o) => { if (o.name === 'lightSpot' && o.visible) spots.push(o); });
    spots.sort((a, b) => a.userData.light.rank - b.userData.light.rank);
    lights.forEach((light, i) => {
      const spot = spots[i];
      wishes[i] = spot?.userData.light ?? null;
      if (!spot) {
        light.intensity = 0;
        return;
      }
      const wish = spot.userData.light;
      spot.getWorldPosition(light.position);
      light.color.set(wish.color);
      light.intensity = wish.intensity * scale(wish);
      light.distance = wish.distance;
      light.decay = wish.decay;
    });
  }

  // How much of its wish each light gives: `fn(wish)` (a number).
  function setScale(fn) {
    scale = fn;
    lights.forEach((light, i) => { light.intensity = wishes[i] ? wishes[i].intensity * scale(wishes[i]) : 0; });
  }

  return { group, update, setScale, lights };
}
