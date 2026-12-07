// The resolve hook of platform/node.js: 'three' -> vendor/three/three.module.js,
// exactly the file of the browser's import map (index.html), so there is
// only ever one three.js.

export const THREE_URL = new URL('../vendor/three/three.module.js', import.meta.url).href;

export async function resolve(specifier, context, next) {
  if (specifier === 'three') return { url: THREE_URL, shortCircuit: true };
  return next(specifier, context);
}
