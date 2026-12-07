import { crewModel, pose, PERSONA_NAMES } from '/render/crew.js';
export default async function ({ THREE, scene }, q) {
  const helmet = q.get('helmet') === '1';
  const suit = q.get('suit') ?? 'white';
  const poses = (q.get('poses') ?? '').split(',').filter(Boolean);
  const list = (q.get('who') ?? PERSONA_NAMES.join(',')).split(',');
  list.forEach((persona, i) => {
    const p = poses[i] ?? 'rest';
    const a = crewModel({ persona, suit, helmet: q.get('helmets') ? q.get('helmets')[i] === '1' : helmet, stripe: ['red', 'none', 'blue', 'none'][i % 4], tablet: p === 'tablet' });
    pose(a, p);
    a.position.set(-1.0 + i * 0.62, 0, 0.9 - i * 0.1);
    a.rotation.y = Number(q.get('turn') ?? 0.785);
    scene.add(a);
  });
}
