import { crewModel, pose, SUIT_NAMES } from '/render/crew.js';
export default async function ({ scene }) {
  SUIT_NAMES.forEach((suit, i) => {
    for (const helmet of [true, false]) {
      const a = crewModel({ persona: ['man', 'woman2', 'woman'][i], suit, helmet });
      pose(a, helmet ? 'rest' : 'lookUp');
      a.position.set(-1.0 + i * 0.9 + (helmet ? 0 : 0.42), 0, 0.6 - i * 0.1);
      a.rotation.y = 0.785;
      scene.add(a);
    }
  });
}
