// The GL context of expo-gl made fit for three.js (shared by StationView and the app's station).

// What expo-gl's context does differently from a browser's, smoothed over for three.js:
// - it takes typed arrays as Uint8Array: three.js hands some textures over as Uint8ClampedArray;
// - pixelStorei takes only the flip and the alignment;
// - multisampled render buffers are not implemented (it throws): the same buffer without multisampling (the
//   picture keeps its own antialiasing, only that offscreen pass loses it).
export function adaptContext(gl) {
  if (gl.__stationAdapted || typeof gl.endFrameEXP !== "function") return gl;
  const asBytes = (value) => (value instanceof Uint8ClampedArray ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : value);
  for (const name of ["texImage2D", "texSubImage2D"]) {
    const original = gl[name].bind(gl);
    gl[name] = (...args) => original(...args.map(asBytes));
  }
  // (pixelStorei: expo-gl only knows the flip and the alignment and logs a warning for every other one, on every
  // texture; three.js only sets the others to their defaults.)
  const pixelStorei = gl.pixelStorei.bind(gl);
  const kept = [gl.UNPACK_FLIP_Y_WEBGL ?? 0x9240, gl.UNPACK_ALIGNMENT ?? 0x0cf5];
  gl.pixelStorei = (name, value) => { if (kept.includes(name)) pixelStorei(name, value); };
  const multisample = gl.renderbufferStorageMultisample?.bind(gl);
  let noMultisample = !multisample;
  gl.renderbufferStorageMultisample = (target, samples, format, width, height) => {
    if (!noMultisample) {
      try { return multisample(target, samples, format, width, height); } catch { noMultisample = true; }
    }
    return gl.renderbufferStorage(target, format, width, height);
  };
  gl.__stationAdapted = true;
  return gl;
}

// three.js (since r163) refuses a context that is an instance of WebGLRenderingContext, taking it for WebGL 1.
// expo-gl makes its WebGL 2 context inherit from WebGLRenderingContext (browsers do not): while the renderer is
// made, that class is hidden. A real WebGL 1 context (an old phone) is refused with a clear message.
export function withWebGL2(gl, make) {
  const webgl2 = gl.supportsWebGL2 === true || typeof gl.createVertexArray === "function";
  if (!webgl2) throw new Error("This phone's GL is WebGL 1 only: the Space Station needs WebGL 2 (OpenGL ES 3).");
  if (typeof gl.endFrameEXP !== "function") return make(); // (the web: a real WebGL 2 context)
  const saved = globalThis.WebGLRenderingContext;
  globalThis.WebGLRenderingContext = undefined;
  try { return make(); } finally { globalThis.WebGLRenderingContext = saved; }
}

// A canvas as three.js expects one, around expo-gl's context (the web has a real one).
const noop = () => {};
export const canvasFor = (gl, width, height) => gl.canvas ?? {
  width: gl.drawingBufferWidth, height: gl.drawingBufferHeight, clientWidth: width, clientHeight: height, style: {},
  addEventListener: noop, removeEventListener: noop, getContext: () => gl,
};
