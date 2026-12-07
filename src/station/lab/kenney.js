export default async function ({ THREE, scene, look, loadModel, dressModel }) {
  for (const [i, name] of ['astronautA', 'astronautB'].entries()) {
    const path = `kenney-space-kit/${name}.glb`;
    const m = await dressModel(await loadModel(path), path, look);
    const holder = new THREE.Group();
    // The Kenney model sits at (2, 0, 1.5) inside its file.
    m.position.set(-2, 0, -1.5);
    holder.add(m);
    holder.position.set(i * 0.9, 0, 0.4 + i * -0.9);
    scene.add(holder);
  }
}
