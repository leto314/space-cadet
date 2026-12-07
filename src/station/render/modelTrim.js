// Removes parts of a model that are not wanted where it is used, for example
// the legs of the KayKit landers (they stand on lander_base, which has legs
// of its own). Works on the separate pieces of a mesh: groups of triangles
// joined to each other. The original geometry is left untouched (it is shared
// with every copy of the model, and the asset gallery).
//
// A rule (from engine/catalog.js, `trim` of a part):
//   { below, offCentre }  drop every piece lying fully under height `below`
//                         whose centre is at least `offCentre` away from the
//                         middle along both x and z (the diagonal legs)
//
// (The tests run this in Node: platform/node.js finds 'three'.)

import * as THREE from 'three';

// The separate pieces of `geometry`: [{ triangles: [first index, ...], box }].
// Corners at the same position count as joined (glTF splits vertices at hard edges).
export function meshPieces(geometry) {
  const pos = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const corner = (t) => (index ? index.getX(t) : t);
  const triangleCount = (index ? index.count : pos.count) / 3;
  // One id per distinct position.
  const ids = new Map();
  const idOf = [];
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
    if (!ids.has(key)) ids.set(key, ids.size);
    idOf.push(ids.get(key));
  }
  const parent = Array.from({ length: ids.size }, (_, i) => i);
  const find = (x) => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  for (let t = 0; t < triangleCount; t++) {
    const a = find(idOf[corner(3 * t)]);
    for (const k of [1, 2]) parent[find(idOf[corner(3 * t + k)])] = a;
  }
  const pieces = new Map();
  const v = new THREE.Vector3();
  for (let t = 0; t < triangleCount; t++) {
    const root = find(idOf[corner(3 * t)]);
    if (!pieces.has(root)) pieces.set(root, { triangles: [], box: new THREE.Box3() });
    const piece = pieces.get(root);
    piece.triangles.push(t);
    for (let k = 0; k < 3; k++) piece.box.expandByPoint(v.fromBufferAttribute(pos, corner(3 * t + k)));
  }
  return [...pieces.values()];
}

// True if the piece (its box) is dropped by the rule.
function dropped(box, { below, offCentre }) {
  const centre = box.getCenter(new THREE.Vector3());
  return box.max.y <= below && Math.abs(centre.x) >= offCentre && Math.abs(centre.z) >= offCentre;
}

// A new geometry without the pieces dropped by `rule` (same vertices, fewer triangles).
export function trimGeometry(geometry, rule) {
  const index = geometry.getIndex();
  const corner = (t) => (index ? index.getX(t) : t);
  const kept = [];
  for (const piece of meshPieces(geometry)) {
    if (dropped(piece.box, rule)) continue;
    for (const t of piece.triangles) kept.push(corner(3 * t), corner(3 * t + 1), corner(3 * t + 2));
  }
  const trimmed = geometry.clone();
  trimmed.setIndex(kept);
  trimmed.computeBoundingBox();
  trimmed.computeBoundingSphere();
  return trimmed;
}

// Applies `rule` to every mesh of `object` (a copy of a loaded model).
export function trimModel(object, rule) {
  object.traverse((o) => {
    if (o.isMesh) o.geometry = trimGeometry(o.geometry, rule);
  });
  return object;
}
