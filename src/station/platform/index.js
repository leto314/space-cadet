// The platform: everything the game needs from the device it runs on, in
// five parts (adapters). The game only talks to the device through them, so
// another device (a phone app, Node for the tests...) only has to provide its
// own version of this object; nothing else changes.
//
//   storage   remembers small texts (the settings) between two sessions
//               get(key) -> Promise<string | null>, set(key, text), remove(key)
//   assets    reads the files of the game (paths from the project root,
//             "assets/models/...")
//               json(path)  -> Promise<object>
//               image(path) -> Promise<{ width, height, data }> (RGBA bytes)
//               model(path) -> Promise<glTF> ({ scene }, three.js)
//   clock     what time it is, and when to draw the next picture
//               now() -> seconds (any start, never goes back)
//               onFrame(callback) -> stop(): callback(now) before each picture
//   input     what the player does on the view, as plain events in frame
//             pixels (0 to frame width / height); see platform/gestures.js
//               listen(sink) -> stop(): sink({ type: 'down' | 'move' | 'up' |
//                 'cancel', id, x, y, device }), sink({ type: 'secondary', x,
//                 y, device }) (right click), sink({ type: 'key', action:
//                 'turn' | 'putAside' })
//               device() -> 'mouse' | 'touch' | 'pen': the one used last
//   display   the screen
//               pixelRatio() -> device pixels per frame pixel
//
// Versions: platform/browser.js (the game in a browser), platform/memory.js
// (in memory: tests, Node). Built on top of them, the same everywhere:
// platform/clock.js (game time), platform/gestures.js (tap, drag, long
// press), platform/settings.js (the settings).

export const PLATFORM_PARTS = {
  storage: ['get', 'set', 'remove'],
  assets: ['json', 'image', 'model'],
  clock: ['now', 'onFrame'],
  input: ['listen', 'device'],
  display: ['pixelRatio'],
};

// What `platform` lacks: ["storage.get", "input", ...] (empty: complete).
export function missingParts(platform) {
  const missing = [];
  for (const [part, methods] of Object.entries(PLATFORM_PARTS)) {
    if (!platform?.[part]) { missing.push(part); continue; }
    for (const m of methods) if (typeof platform[part][m] !== 'function') missing.push(`${part}.${m}`);
  }
  return missing;
}

let current = null;

// The platform the game runs on, set once at start (main.js).
export function setPlatform(platform) {
  const missing = missingParts(platform);
  if (missing.length) throw new Error(`Incomplete platform, missing: ${missing.join(', ')}`);
  current = platform;
  return platform;
}

export function getPlatform() {
  if (!current) throw new Error('No platform: call setPlatform() first (see platform/index.js)');
  return current;
}
