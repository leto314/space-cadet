// The soft halos round the lights (sprites named 'halo': render/beacons.js buildHalo, the crew's lamps, the lamp
// posts) drawn all at once: one drawing call for all of them, in each pass, instead of one each (a base with its
// crew has thirty or so; on the phone each call costs JavaScript time).
//
// The sprites stay where they are: their owners still show, hide, move and dim them as before. Each picture the
// batch reads them (seen or not, where, how big, their colour and opacity) and draws them as quads facing the
// camera, exactly as three.js draws a sprite (same size, same additive light). A sprite it has taken is no longer
// drawn by three.js itself (no layer left). The list of sprites is gathered again every `REFRESH` pictures (or
// when asked, refresh()): a halo that has just appeared is drawn as a plain sprite until then.

import * as THREE from 'three';
import { haloMap } from './beacons.js';

const REFRESH = 45;

export function createHaloBatch(scene) {
  const quad = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.getAttribute('position'));
  geometry.setAttribute('uv', quad.getAttribute('uv'));
  geometry.instanceCount = 0;
  let capacity = 0;
  let centre, size, tint, soft;
  function grow(n) {
    capacity = n;
    const attribute = (itemSize) => new THREE.InstancedBufferAttribute(new Float32Array(n * itemSize), itemSize).setUsage(THREE.DynamicDrawUsage);
    centre = attribute(3);
    size = attribute(2);
    tint = attribute(4);
    soft = attribute(1);
    Object.entries({ centre, size, tint, soft }).forEach(([name, value]) => geometry.setAttribute(name, value));
  }
  grow(64);

  const material = new THREE.ShaderMaterial({
    uniforms: { coreMap: { value: haloMap(false) }, softMap: { value: haloMap(true) } },
    vertexShader: /* glsl */ `
      attribute vec3 centre;
      attribute vec2 size;
      attribute vec4 tint;
      attribute float soft;
      varying vec2 vUv;
      varying vec4 vTint;
      varying float vSoft;
      void main() {
        vUv = uv;
        vTint = tint;
        vSoft = soft;
        // (As three.js draws a sprite: its centre in view space, the quad laid flat on the screen round it.)
        vec4 mv = viewMatrix * vec4(centre, 1.0);
        mv.xy += position.xy * size;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D coreMap;
      uniform sampler2D softMap;
      varying vec2 vUv;
      varying vec4 vTint;
      varying float vSoft;
      void main() {
        vec4 t = vSoft > 0.5 ? texture2D(softMap, vUv) : texture2D(coreMap, vUv);
        gl_FragColor = vec4(vTint.rgb * t.rgb, vTint.a * t.a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'halos';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.raycast = () => {};
  mesh.visible = false;
  scene.add(mesh);

  const softMap = haloMap(true);
  let sprites = [];
  let frame = 0;
  let wanted = true;
  function gather() {
    sprites = [];
    scene.traverse((o) => {
      if (!o.isSprite || o.name !== 'halo' || !o.material?.map) return;
      if (o.material.blending !== THREE.AdditiveBlending) return;
      o.layers.disableAll();
      sprites.push(o);
    });
  }

  // Each picture, once the world matrices are up to date (render/effects.js render).
  function update() {
    if (wanted || frame++ % REFRESH === 0) { gather(); wanted = false; }
    if (sprites.length > capacity) grow(Math.max(sprites.length, capacity * 2));
    let n = 0;
    for (const sprite of sprites) {
      // In this scene, and seen (it and everything above it).
      let o = sprite;
      let shown = true;
      while (o.parent) { if (!o.visible) shown = false; o = o.parent; }
      if (o !== scene || !shown) continue;
      const m = sprite.matrixWorld.elements;
      const sm = sprite.material;
      if (sm.opacity <= 0.002) continue;
      const c = centre.array;
      c[n * 3] = m[12];
      c[n * 3 + 1] = m[13];
      c[n * 3 + 2] = m[14];
      size.array[n * 2] = Math.hypot(m[0], m[1], m[2]);
      size.array[n * 2 + 1] = Math.hypot(m[4], m[5], m[6]);
      const t = tint.array;
      t[n * 4] = sm.color.r;
      t[n * 4 + 1] = sm.color.g;
      t[n * 4 + 2] = sm.color.b;
      t[n * 4 + 3] = sm.opacity;
      soft.array[n] = sm.map === softMap ? 1 : 0;
      n += 1;
    }
    for (const attribute of [centre, size, tint, soft]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, n * attribute.itemSize);
      attribute.needsUpdate = true;
    }
    geometry.instanceCount = n;
    mesh.visible = n > 0;
  }

  return { update, refresh: () => { wanted = true; }, mesh };
}
