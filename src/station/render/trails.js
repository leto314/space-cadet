// The trails the crew walks on (engine/walk.js trailsOf): worn ground, not a
// road: a shallow groove trodden into the ground. Each stretch lies loose on
// the ground like the cables (a smooth curve with a gentle wave); drawn as
// the camera sees a groove, like the sunken lakes (the ground itself stays
// flat): its floor (darker, browner, fading at its edges and ends, mottled
// along its length: an alpha map made in code), its far bank (the slope
// facing the camera, in the shade) and its near lip (a thin light rim). All
// the trails of a base are three meshes, lit like the ground (darker at
// night).
//
// (three.js as 'three': found in Node through platform/node.js.)

import * as THREE from 'three';

// width (world units: a tile is 2), how high above the ground (over the tile
// plates), how dark in its middle (alpha), how far the wave goes (tiles),
// how much the trodden look varies along it.
export const TRAIL = { width: 0.62, height: 0.035, alpha: 0.6, wave: 0.06, mottle: 0.35, fade: 0.35, bank: 0.35, lip: 0.14 };

// The colour of worn ground on a planet (its palette: `trail`, or the ground
// darkened towards the first earth of its cliff).
export function trailColor(palette) {
  if (palette.trail) return new THREE.Color(palette.trail);
  return new THREE.Color(palette.ground[0]).lerp(new THREE.Color(palette.cliff[1] ?? palette.cliff[0]), 0.5).multiplyScalar(0.42);
}

const hash = (i, k) => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

// The soft look of a trail, as an alpha map (made in code, shared): solid in
// the middle, fading out to both edges (across, u), trodden more in places
// (along, v: it repeats).
let alphaTexture = null;
function trailAlphaMap() {
  if (alphaTexture) return alphaTexture;
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let v = 0; v < size; v++) {
    const trodden = 1 - TRAIL.mottle * (0.5 + 0.5 * Math.sin((v / size) * Math.PI * 2 * 2) * Math.sin((v / size) * Math.PI * 2 * 3 + 1));
    for (let u = 0; u < size; u++) {
      const across = Math.abs((u + 0.5) / size - 0.5) * 2; // 0 middle, 1 edge
      const edge = Math.max(0, 1 - across) ** 0.8;
      const a = Math.round(255 * edge * trodden);
      data.set([a, a, a, 255], (v * size + u) * 4);
    }
  }
  alphaTexture = new THREE.DataTexture(data, size, size);
  alphaTexture.wrapS = THREE.ClampToEdgeWrapping;
  alphaTexture.wrapT = THREE.RepeatWrapping;
  alphaTexture.magFilter = THREE.LinearFilter;
  alphaTexture.minFilter = THREE.LinearFilter;
  alphaTexture.needsUpdate = true;
  return alphaTexture;
}

// The trails of `trails` ([{ points: [[x, z], ...] }] in tiles) on `island`,
// as a shallow groove (world units): its floor, its far bank and its near
// lip (three meshes, every trail of the base in each).
// `view`: where the camera looks from (x, z), to know which bank shows.
export function buildTrails(trails, { island, cellSize, palette, view = [1, 1] }) {
  const half = island.gridSize / 2;
  const v = new THREE.Vector2(...view).normalize();
  const strips = { floor: { positions: [], uvs: [] }, bank: { positions: [], uvs: [] }, lip: { positions: [], uvs: [] } };
  trails.forEach((trail, n) => {
    const pts = trail.points.map(([x, z]) => new THREE.Vector3((x - half) * cellSize, TRAIL.height, (z - half) * cellSize));
    if (pts.length < 2) return;
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const length = curve.getLength();
    const samples = Math.max(4, Math.ceil(length / 0.15));
    const points = curve.getSpacedPoints(samples);
    const wave = hash(n, 1) * Math.PI * 2;
    const row = points.map((p, k) => {
      const t = k / samples;
      const ahead = points[Math.min(samples, k + 1)].clone().sub(points[Math.max(0, k - 1)]).normalize();
      let side = new THREE.Vector3(-ahead.z, 0, ahead.x);
      // `side` points to the far bank (away from the camera).
      if (side.x * v.x + side.z * v.y > 0) side = side.negate();
      // A gentle wave across the way (none at both ends), like the cables.
      const sway = Math.sin(t * Math.PI) * Math.sin(t * length * 1.4 + wave) * TRAIL.wave * cellSize;
      const centre = p.clone().addScaledVector(side, sway);
      // Narrower to a point at both ends; its width wanders a little.
      const d = t * length;
      const ends = Math.min(1, d / TRAIL.fade, (length - d) / TRAIL.fade) ** 0.6;
      const width = TRAIL.width * (0.85 + 0.15 * Math.sin(d * 2.3 + wave * 2)) * ends;
      return { centre, side, width, v: d / 3 + n * 0.37 };
    });
    // A strip along the trail, from `a` to `b` across it (shares of the
    // half width, + towards the far bank), its alpha map from u = ua to ub.
    const strip = (into, a, b, ua, ub) => {
      for (let k = 0; k < row.length - 1; k++) {
        const r0 = row[k];
        const r1 = row[k + 1];
        const at = (r, s) => r.centre.clone().addScaledVector(r.side, (s * r.width) / 2);
        const quad = [[at(r0, a), ua, r0.v], [at(r1, a), ua, r1.v], [at(r1, b), ub, r1.v], [at(r0, a), ua, r0.v], [at(r1, b), ub, r1.v], [at(r0, b), ub, r0.v]];
        for (const [p, u, vv] of quad) {
          into.positions.push(p.x, p.y, p.z);
          into.uvs.push(u, vv);
        }
      }
    };
    strip(strips.floor, -1, 1, 0, 1);
    // The far bank: the slope of the groove facing the camera, in the shade
    // (opaque at the edge, fading towards the floor).
    strip(strips.bank, 1 - TRAIL.bank, 1, 0, 0.5);
    // The near lip: a thin light rim just outside the near edge.
    strip(strips.lip, -1 - TRAIL.lip, -1 + TRAIL.lip * 0.5, 0, 1);
  });
  const ground = new THREE.Color(palette.ground[0]);
  const floor = trailColor(palette);
  const looks = {
    floor: { color: floor, opacity: TRAIL.alpha },
    bank: { color: floor.clone().multiplyScalar(0.55), opacity: 0.75 },
    lip: { color: ground.clone().lerp(new THREE.Color(0xffffff), 0.25), opacity: 0.35 },
  };
  const group = new THREE.Group();
  group.name = 'trails';
  for (const [name, { positions, uvs }] of Object.entries(strips)) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    faceUp(geometry);
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      color: looks[name].color, alphaMap: trailAlphaMap(), transparent: true, opacity: looks[name].opacity,
      depthWrite: false, roughness: 1, metalness: 0,
    });
    // (Patched for the glow like the ground, render/lighting.js: left out, the
    // bloom pass would draw it in full and light it back up.)
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `trails-${name}`;
    mesh.receiveShadow = true;
    mesh.renderOrder = name === 'floor' ? 1 : 2; // over the tile plates, the banks over the floor
    group.add(mesh);
  }
  return group;
}

// Every face up (the winding can go either way along a curve).
function faceUp(geometry) {
  const pos = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < pos.count; i += 3) {
    const ax = pos.getX(i), az = pos.getZ(i), bx = pos.getX(i + 1), bz = pos.getZ(i + 1), cx = pos.getX(i + 2), cz = pos.getZ(i + 2);
    if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) < 0) {
      for (const arr of [pos, uv]) {
        const t = Array.from({ length: arr.itemSize }, (_, c) => arr.getComponent(i + 1, c));
        for (let c = 0; c < arr.itemSize; c++) arr.setComponent(i + 1, c, arr.getComponent(i + 2, c));
        for (let c = 0; c < arr.itemSize; c++) arr.setComponent(i + 2, c, t[c]);
      }
    }
  }
}
