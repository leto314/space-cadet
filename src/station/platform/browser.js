// The platform in a web browser (see platform/index.js for the contract).
// The only file of the game that talks to the browser for storage, files,
// time, the pointer and keys, and the screen. (The panels around the view,
// ui/ and main.js, are web pages: they use the DOM, that is their job.)
//
// `win`: the browser's global object (the real one by default; the tests
// give a fake one). `view`: the element the player points at (the canvas)
// and `frame`: its size in frame pixels ({ width, height }), for the input.

const GLTF_LOADER = '../vendor/three/addons/loaders/GLTFLoader.js';

export function createBrowserPlatform({ win = globalThis, view = null, frame = null, loadGLTF = null } = {}) {
  return {
    storage: browserStorage(win),
    assets: browserAssets(win, loadGLTF),
    clock: browserClock(win),
    input: browserInput(win, view, frame),
    display: { pixelRatio: () => win.devicePixelRatio || 1 },
  };
}

// --- Storage: localStorage (texts, by key) ------------------------------------------
// A browser may refuse it (private mode, disabled storage): then nothing is
// remembered, the game goes on.
function browserStorage(win) {
  const attempt = (action, fallback) => {
    try {
      return action(win.localStorage);
    } catch {
      return fallback;
    }
  };
  return {
    get: async (key) => attempt((s) => s.getItem(key), null),
    set: async (key, text) => { attempt((s) => s.setItem(key, String(text))); },
    remove: async (key) => { attempt((s) => s.removeItem(key)); },
  };
}

// --- Assets: files next to the page ----------------------------------------------------
// Paths are relative to the page (the project root), as always.
function browserAssets(win, loadGLTF) {
  let gltfLoader = null;
  return {
    async json(path) {
      const response = await win.fetch(path);
      if (!response.ok) throw new Error(`Could not load ${path} (${response.status})`);
      return response.json();
    },
    // Decoded by the browser, read back as RGBA bytes.
    async image(path) {
      const img = await new Promise((resolve, reject) => {
        const image = new win.Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`Could not load ${path}`));
        image.src = path;
      });
      const canvas = win.document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, img.width, img.height);
      return { width: img.width, height: img.height, data };
    },
    // three.js's glTF loader (loaded the first time a model is asked for).
    async model(path) {
      if (loadGLTF) return loadGLTF(path);
      gltfLoader ??= new (await import(GLTF_LOADER)).GLTFLoader();
      return gltfLoader.loadAsync(path);
    },
  };
}

// --- Clock: performance.now and animation frames ----------------------------------------
function browserClock(win) {
  const now = () => win.performance.now() / 1000;
  return {
    now,
    onFrame(callback) {
      let running = true;
      let id = null;
      const step = () => {
        if (!running) return;
        id = win.requestAnimationFrame(step);
        callback(now());
      };
      id = win.requestAnimationFrame(step);
      return () => {
        running = false;
        win.cancelAnimationFrame?.(id);
      };
    },
  };
}

// --- Input: pointer events on the view, keys on the page --------------------------------
// Positions in frame pixels (whatever size the canvas is shown at). Only the
// main button presses (the right button: its context menu is `secondary`).
// A long press of a finger opens the context menu on some phones: ignored
// (platform/gestures.js has its own long press).
const DEVICES = { mouse: 'mouse', touch: 'touch', pen: 'pen' };
const KEYS = { Escape: 'putAside', r: 'turn', R: 'turn' };

function browserInput(win, view, frame) {
  const coarse = () => !!win.matchMedia?.('(pointer: coarse)').matches;
  let last = null;
  return {
    device: () => last ?? (coarse() ? 'touch' : 'mouse'),
    listen(sink) {
      if (!view) throw new Error('This browser platform has no view to listen to (createBrowserPlatform({ view }))');
      const deviceOf = (event) => DEVICES[event.pointerType] ?? last ?? 'mouse';
      const at = (event) => {
        const rect = view.getBoundingClientRect();
        const width = frame?.width ?? rect.width;
        const height = frame?.height ?? rect.height;
        return { x: ((event.clientX - rect.left) / rect.width) * width, y: ((event.clientY - rect.top) / rect.height) * height };
      };
      const pointer = (type) => (event) => {
        last = deviceOf(event);
        sink({ type, id: event.pointerId, ...at(event), device: last });
      };
      const handlers = {
        pointerdown: (event) => {
          last = deviceOf(event);
          if (event.button !== 0) return;
          // A finger: no mouse events after it (they would take the focus
          // from the name field), no text selection on a long press.
          if (last !== 'mouse') event.preventDefault();
          view.setPointerCapture?.(event.pointerId);
          sink({ type: 'down', id: event.pointerId, ...at(event), device: last });
        },
        pointermove: pointer('move'),
        pointerup: pointer('up'),
        pointercancel: pointer('cancel'),
        contextmenu: (event) => {
          event.preventDefault();
          const device = DEVICES[event.pointerType] ?? last ?? 'mouse';
          if (device !== 'mouse') return;
          sink({ type: 'secondary', ...at(event), device });
        },
      };
      const onKey = (event) => {
        if (event.target?.closest?.('input, select, textarea')) return;
        const action = KEYS[event.key];
        if (action) sink({ type: 'key', action });
      };
      for (const [name, handler] of Object.entries(handlers)) view.addEventListener(name, handler);
      win.addEventListener('keydown', onKey);
      return () => {
        for (const [name, handler] of Object.entries(handlers)) view.removeEventListener(name, handler);
        win.removeEventListener('keydown', onKey);
      };
    },
  };
}
