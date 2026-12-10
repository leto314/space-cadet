// The platform on a phone (React Native, see platform/index.js for the contract): what the game needs from the
// device, so the station's code runs unchanged in the app.
//   storage   AsyncStorage
//   assets    the station's files bundled with the app (assetRegistry.js): models read with three.js's glTF
//             loader fed from memory (no fetch of relative files, no DOM for the textures), pictures decoded in
//             plain JavaScript (png.js)
//   clock     performance.now and requestAnimationFrame; every picture ends with the GL context's
//             endFrameEXP (expo-gl shows a frame only then), once per picture whoever asked for it
//   input     the touches the view (StationView) passes on, in frame pixels
//   display   the GL drawing buffer's pixels per frame pixel

import AsyncStorage from "@react-native-async-storage/async-storage";
import { Asset } from "expo-asset";
import { Platform } from "react-native";

import { ASSETS } from "./assetRegistry";
import { createModelReader } from "./models.js";

// --- Files ----------------------------------------------------------------------------------------------------

const bytesCache = new Map();
// The bytes of a bundled file, by its path from the station's root ("assets/models/...").
export function readBytes(path) {
  if (!bytesCache.has(path)) bytesCache.set(path, (async () => {
    const module = ASSETS[path];
    if (module === undefined) throw new Error(`Not bundled with the app: ${path} (npm run station:assets)`);
    const asset = Asset.fromModule(module);
    if (Platform.OS === "web") {
      const response = await fetch(asset.uri);
      if (!response.ok) throw new Error(`Could not load ${path} (${response.status})`);
      return response.arrayBuffer();
    }
    await asset.downloadAsync();
    const { File } = require("expo-file-system");
    return new File(asset.localUri ?? asset.uri).arrayBuffer();
  })());
  return bytesCache.get(path);
}

// Models and pictures read from those bytes (models.js: the same code the tests run in Node).
const reader = createModelReader(readBytes);

// --- The platform -----------------------------------------------------------------------------------------

// `gl`: the expo-gl context; `pixelRatio`: drawing buffer pixels per frame pixel.
export function createNativePlatform({ gl, pixelRatio }) {
  let sink = null;
  let device = "touch";
  const frames = new Set();
  let loop = null;
  let paused = false;
  let minGap = 0; // seconds between two pictures at least (setMaxFps)
  let drawn = 0;
  let fps = { frames: 0, since: performance.now(), value: 0 };
  let jsMs = 0;

  function tick() {
    loop = null;
    if (paused || !frames.size) return;
    loop = requestAnimationFrame(tick);
    const now = performance.now() / 1000;
    // (A screen refresh skipped: 30 pictures a second on a 60 Hz screen draws every other one. A little slack:
    // refreshes never come exactly on time.)
    if (now - drawn < minGap - 0.004) return;
    drawn = now;
    // (Wait for the GL to be done with the last picture before drawing the next one: expo-gl runs the drawing
    // calls on a thread of its own, and when the graphics chip fell behind, pictures piled up there, the screen
    // showing them seconds late. A call that returns a value waits for the calls before it.)
    if (Platform.OS !== "web") gl.getError();
    const started = performance.now();
    for (const callback of [...frames]) callback(now);
    jsMs = jsMs * 0.95 + (performance.now() - started) * 0.05;
    gl.endFrameEXP?.();
    fps.frames += 1;
    const ms = performance.now() - fps.since;
    if (ms >= 1000) fps = { frames: 0, since: performance.now(), value: Math.round((fps.frames * 1000) / ms) };
  }
  const wake = () => { if (!loop && !paused && frames.size) loop = requestAnimationFrame(tick); };

  return {
    storage: {
      get: (key) => AsyncStorage.getItem(key),
      set: (key, value) => AsyncStorage.setItem(key, String(value)),
      remove: (key) => AsyncStorage.removeItem(key),
    },
    assets: {
      json: async (path) => { const module = ASSETS[path]; return typeof module === "object" ? module : JSON.parse(reader.text(await readBytes(path))); },
      image: (path) => reader.picture(path),
      model: (path) => reader.model(path),
    },
    clock: {
      now: () => performance.now() / 1000,
      onFrame(callback) {
        frames.add(callback);
        wake();
        return () => frames.delete(callback);
      },
    },
    input: {
      listen(next) { sink = next; return () => { if (sink === next) sink = null; }; },
      device: () => device,
    },
    display: { pixelRatio: () => pixelRatio },

    // For the view (StationView), not part of the game's contract:
    // a touch, in frame pixels ({ type: 'down' | 'move' | 'up' | 'cancel', id, x, y })
    emit(event) { device = event.device ?? "touch"; sink?.({ device, ...event }); },
    // no picture drawn while paused (the view is off screen): no battery spent
    setPaused(next) { paused = next; if (!paused) wake(); },
    // pictures per second at most
    setMaxFps(value) { minGap = value > 0 ? 1 / value : 0; },
    fps: () => fps.value,
    // the game's JavaScript per picture (ms, averaged), drawing calls included (three.js issues them from it)
    frameMs: () => Math.round(jsMs * 10) / 10,
  };
}
