// The platform in memory (see platform/index.js for the contract): no
// browser, no files, no real time. For the tests and for Node.
//
//   storage   a Map (`saved`: what it starts with, { key: text })
//   assets    `files`: { path: value } (a value, or a function returning it)
//   clock     stands still until moved: advance(seconds), frame() draws one
//             picture (runs the onFrame callbacks)
//   input     emit(event) sends an event as the device would
//   display   `pixelRatio`

export function createMemoryPlatform({ saved = {}, files = {}, pixelRatio = 1, device = 'mouse', start = 0 } = {}) {
  // Storage.
  const store = new Map(Object.entries(saved).map(([k, v]) => [k, String(v)]));
  const storage = {
    get: async (key) => (store.has(key) ? store.get(key) : null),
    set: async (key, text) => { store.set(key, String(text)); },
    remove: async (key) => { store.delete(key); },
    // (For the tests: everything kept, { key: text }.)
    dump: () => Object.fromEntries(store),
  };

  // Assets.
  const read = async (path) => {
    if (!(path in files)) throw new Error(`No such asset: ${path}`);
    const value = files[path];
    return typeof value === 'function' ? value(path) : value;
  };
  const assets = {
    json: async (path) => structuredClone(await read(path)),
    image: read,
    model: read,
  };

  // Clock.
  let time = start;
  const frames = new Set();
  const clock = {
    now: () => time,
    onFrame(callback) {
      frames.add(callback);
      return () => frames.delete(callback);
    },
    advance(seconds) { time += seconds; },
    frame() { for (const callback of [...frames]) callback(time); },
  };

  // Input.
  const sinks = new Set();
  let last = device;
  const input = {
    device: () => last,
    listen(sink) {
      sinks.add(sink);
      return () => sinks.delete(sink);
    },
    emit(event) {
      if (event.device) last = event.device;
      for (const sink of [...sinks]) sink(event);
    },
  };

  return { storage, assets, clock, input, display: { pixelRatio: () => pixelRatio } };
}
