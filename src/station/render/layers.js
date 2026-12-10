// three.js layers the view uses (an object is drawn by a camera that has one of its layers):
//   noGlow   drawn in the picture but not in the glow buffer (render/effects.js): what does not shine and is
//            too small to hide a light behind it (the crew's suits, the crew's shadows). One drawing call less
//            each, every picture.

export const LAYERS = { noGlow: 1 };

// `object` (not its children) drawn in the picture only, not in the glow buffer.
export function leaveOutOfGlow(object) {
  object.layers.set(LAYERS.noGlow);
  return object;
}
