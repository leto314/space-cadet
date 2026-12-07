// PLATFORM TESTS: does the game reach the device only through the platform
// (platform/index.js), and does every part of it work? Everything runs in
// Node: the browser version is given a fake browser.
//
//   [platform]  the five parts, the browser and memory versions
//   [storage]   the storage adapter, and the settings kept with it
//   [assets]    the assets adapter, and the models loaded through it
//   [clock]     the game's time (ready for a pause), one time per picture
//   [input]     the input adapter, and the gestures (tap, drag, long press)
//   [textures]  the textures drawn in plain JavaScript (render/pixels.js),
//               not with the browser's canvas
//   [imports]   three.js imported one way ('three') everywhere, every render
//               file loads in Node (platform/node.js finds 'three')
// Run only these: node tests/run.js platform

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import * as THREE from '../vendor/three/three.module.js';
import { PLATFORM_PARTS, missingParts, setPlatform } from '../platform/index.js';
import { createBrowserPlatform } from '../platform/browser.js';
import { createMemoryPlatform } from '../platform/memory.js';
import { createGameClock } from '../platform/clock.js';
import { createGestures, GESTURES } from '../platform/gestures.js';
import { SETTINGS, loadSettings } from '../platform/settings.js';
import { setFrameTime, frameTime } from '../render/frameTime.js';
import { CONFIG } from '../config.js';

const root = fileURLToPath(new URL('..', import.meta.url));

// --- Helpers ------------------------------------------------------------------------

// A fake browser: localStorage, performance.now, animation frames, fetch,
// screen, key listeners. `t`: the time performance.now gives (ms).
function fakeWindow({ saved = {}, refuseStorage = false, coarse = false, pixelRatio = 2, files = {} } = {}) {
  const store = new Map(Object.entries(saved));
  const listeners = new Map();
  let frames = new Map();
  let nextFrame = 1;
  const win = {
    t: 0,
    performance: { now: () => win.t },
    requestAnimationFrame(callback) { frames.set(nextFrame, callback); return nextFrame++; },
    cancelAnimationFrame(id) { frames.delete(id); },
    // Runs the callbacks waiting for the next frame.
    runFrame() { const list = [...frames.values()]; frames = new Map(); for (const f of list) f(); },
    devicePixelRatio: pixelRatio,
    matchMedia: (query) => ({ matches: coarse && query === '(pointer: coarse)' }),
    addEventListener(name, fn) { listeners.set(name, [...(listeners.get(name) ?? []), fn]); },
    removeEventListener(name, fn) { listeners.set(name, (listeners.get(name) ?? []).filter((f) => f !== fn)); },
    listeners,
    fetched: [],
    async fetch(path) {
      win.fetched.push(path);
      if (!(path in files)) return { ok: false, status: 404, json: async () => { throw new Error('no'); } };
      return { ok: true, status: 200, json: async () => structuredClone(files[path]) };
    },
    store,
  };
  if (refuseStorage) Object.defineProperty(win, 'localStorage', { get() { throw new Error('SecurityError: storage is disabled'); } });
  else win.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  return win;
}

// A fake canvas shown at `rect` (page pixels).
function fakeView(rect = { left: 100, top: 50, width: 300, height: 300 }) {
  const listeners = new Map();
  const view = {
    captured: [],
    getBoundingClientRect: () => rect,
    setPointerCapture: (id) => view.captured.push(id),
    addEventListener(name, fn) { listeners.set(name, [...(listeners.get(name) ?? []), fn]); },
    removeEventListener(name, fn) { listeners.set(name, (listeners.get(name) ?? []).filter((f) => f !== fn)); },
    listeners,
    // Sends a DOM event; returns it (prevented: preventDefault() was called).
    fire(name, props = {}) {
      const event = { prevented: false, preventDefault() { event.prevented = true; }, ...props };
      for (const fn of listeners.get(name) ?? []) fn(event);
      return event;
    },
  };
  return view;
}
const listenerCount = (map) => [...map.values()].reduce((n, list) => n + list.length, 0);

// The code of the game (not vendor, not tests), without its comments:
// [{ file (from the project root), code }].
function gameSources({ except = [] } = {}) {
  const files = ['main.js'];
  for (const dir of ['engine', 'render', 'ui', 'platform', 'game']) {
    for (const f of readdirSync(join(root, dir))) if (f.endsWith('.js')) files.push(`${dir}/${f}`);
  }
  return files.filter((f) => !except.includes(f)).map((file) => ({ file, code: stripComments(readFileSync(join(root, file), 'utf8')) }));
}
const stripComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
// Files (and their lines) where `pattern` shows up.
function offenders(sources, pattern) {
  const list = [];
  for (const { file, code } of sources) {
    code.split('\n').forEach((line, i) => { if (pattern.test(line)) list.push(`${file}:${i + 1}: ${line.trim().slice(0, 90)}`); });
  }
  return list;
}
// No offender, else a message saying how many are left, and where.
function assertNone(list, what) {
  assert.ok(list.length === 0, `${list.length} ${what} left: ${list.slice(0, 4).join(' | ')}${list.length > 4 ? ' | ...' : ''}`);
}
// Everything but the browser's platform must keep away from the browser's services.
const outsideBrowserPlatform = () => gameSources({ except: ['platform/browser.js'] });

// Gestures from a list of input events, with a clock we move by hand.
function gestureRecorder() {
  const got = [];
  const clock = { t: 0 };
  const gestures = createGestures((g) => got.push(g), { now: () => clock.t });
  return { got, clock, gestures, types: () => got.map((g) => g.type) };
}

// --- [platform] ---------------------------------------------------------------------

test('[platform] five parts (storage, assets, clock, input, display): the browser and the memory versions both have all of them', () => {
  assert.deepEqual(Object.keys(PLATFORM_PARTS), ['storage', 'assets', 'clock', 'input', 'display']);
  assert.deepEqual(missingParts(createBrowserPlatform({ win: fakeWindow(), view: fakeView(), frame: CONFIG.frame })), []);
  assert.deepEqual(missingParts(createMemoryPlatform()), []);
});

test('[platform] setPlatform refuses an incomplete platform (and says what is missing); getPlatform without one says what to do', async () => {
  // (A fresh copy of the module: no platform set yet.)
  const fresh = await import(`../platform/index.js?fresh=${Date.now()}`);
  assert.throws(() => fresh.getPlatform(), /setPlatform/);
  const partial = createMemoryPlatform();
  delete partial.clock;
  delete partial.input.listen;
  assert.throws(() => fresh.setPlatform(partial), /clock.*input\.listen/);
  const whole = createMemoryPlatform();
  assert.equal(fresh.setPlatform(whole), whole);
  assert.equal(fresh.getPlatform(), whole);
});

test('[platform] the game starts with the browser platform (main.js) and so does the lab page', () => {
  const main = readFileSync(join(root, 'main.js'), 'utf8');
  assert.match(main, /setPlatform\(createBrowserPlatform\(/);
  const lab = readFileSync(join(root, 'lab/crew.html'), 'utf8');
  assert.match(lab, /setPlatform\(createBrowserPlatform\(/);
});

// --- [storage] ----------------------------------------------------------------------

test('[storage] nothing but the browser platform touches localStorage', () => {
  assertNone(offenders(outsideBrowserPlatform(), /\b(localStorage|sessionStorage|indexedDB)\b/), 'uses of the storage outside the platform');
});

test('[storage] the browser storage reads and writes localStorage, by the same keys, as text', async () => {
  const win = fakeWindow({ saved: { 'spaceStation.bloom': 'false' } });
  const { storage } = createBrowserPlatform({ win });
  assert.equal(await storage.get('spaceStation.bloom'), 'false');
  assert.equal(await storage.get('spaceStation.nothing'), null);
  await storage.set('spaceStation.sway', true);
  assert.equal(win.store.get('spaceStation.sway'), 'true');
  await storage.remove('spaceStation.bloom');
  assert.equal(win.store.has('spaceStation.bloom'), false);
});

test('[storage] a browser that refuses storage (private mode): nothing is remembered, nothing breaks', async () => {
  const { storage } = createBrowserPlatform({ win: fakeWindow({ refuseStorage: true }) });
  assert.equal(await storage.get('spaceStation.planet'), null);
  await storage.set('spaceStation.planet', 'luna');
  await storage.remove('spaceStation.planet');
  const settings = await loadSettings(storage);
  assert.equal(settings.get('planet'), CONFIG.defaultPlanet);
});

test('[storage] the memory storage: texts by key, missing is null', async () => {
  const { storage } = createMemoryPlatform({ saved: { a: 'x' } });
  assert.equal(await storage.get('a'), 'x');
  assert.equal(await storage.get('b'), null);
  await storage.set('b', 12);
  assert.equal(await storage.get('b'), '12');
  await storage.remove('a');
  assert.equal(await storage.get('a'), null);
});

test('[storage] the settings keep the keys and defaults the game always used (settings saved before are still read)', async () => {
  const before = {
    planet: ['spaceStation.planet', CONFIG.defaultPlanet],
    lighting: ['spaceStation.lighting', CONFIG.defaultLighting],
    bloom: ['spaceStation.bloom', true],
    particles: ['spaceStation.particles', true],
    clouds: ['spaceStation.clouds', true],
    aurora: ['spaceStation.aurora', true],
    tilt: ['spaceStation.tilt', false],
    ao: ['spaceStation.ao', false],
    sway: ['spaceStation.sway', false],
    cameraAngle: ['spaceStation.cameraAngle', CONFIG.camera.elevationDeg],
  };
  assert.deepEqual(Object.fromEntries(Object.entries(SETTINGS).map(([k, s]) => [k, [s.key, s.default]])), before);
  // Nothing saved: the defaults.
  const fresh = await loadSettings(createMemoryPlatform().storage);
  assert.deepEqual(fresh.all(), Object.fromEntries(Object.entries(before).map(([k, [, d]]) => [k, d])));
  // Saved by the game before the platform existed.
  const old = await loadSettings(createMemoryPlatform({ saved: { 'spaceStation.planet': 'luna', 'spaceStation.bloom': 'false', 'spaceStation.tilt': 'true', 'spaceStation.cameraAngle': '33', 'spaceStation.lighting': 'soft' } }).storage);
  assert.equal(old.get('planet'), 'luna');
  assert.equal(old.get('bloom'), false);
  assert.equal(old.get('tilt'), true);
  assert.equal(old.get('cameraAngle'), 33);
  assert.equal(old.get('lighting'), 'soft');
});

test('[storage] the settings are written as before ("true", "false", "33", "luna"); unreadable values fall back to their default', async () => {
  const platform = createMemoryPlatform({ saved: { 'spaceStation.cameraAngle': 'steep', 'spaceStation.planet': '' } });
  const settings = await loadSettings(platform.storage);
  assert.equal(settings.get('cameraAngle'), CONFIG.camera.elevationDeg);
  assert.equal(settings.get('planet'), CONFIG.defaultPlanet);
  settings.set('bloom', false);
  settings.set('sway', true);
  settings.set('cameraAngle', '33');
  settings.set('planet', 'luna');
  assert.equal(settings.get('bloom'), false);
  assert.equal(settings.get('cameraAngle'), 33);
  await new Promise((r) => setTimeout(r, 0));
  const saved = platform.storage.dump();
  assert.equal(saved['spaceStation.bloom'], 'false');
  assert.equal(saved['spaceStation.sway'], 'true');
  assert.equal(saved['spaceStation.cameraAngle'], '33');
  assert.equal(saved['spaceStation.planet'], 'luna');
  assert.throws(() => settings.get('volume'), /Unknown setting/);
});

test('[storage] a storage that fails (reading or writing) never stops the game', async () => {
  const broken = { get: async () => { throw new Error('disk'); }, set: async () => { throw new Error('disk'); }, remove: async () => {} };
  const settings = await loadSettings(broken);
  assert.equal(settings.get('bloom'), true);
  settings.set('bloom', false);
  assert.equal(settings.get('bloom'), false);
  await new Promise((r) => setTimeout(r, 0));
});

// --- [assets] -----------------------------------------------------------------------

test('[assets] nothing but the browser platform loads files itself (fetch, Image, GLTFLoader)', () => {
  assertNone(offenders(outsideBrowserPlatform(), /\bfetch\(|new Image\(|GLTFLoader|\.loadAsync\(|XMLHttpRequest/), 'file loads outside the platform');
});

test('[assets] the browser assets: JSON by the same path as before (from the page), a clear error when missing', async () => {
  const win = fakeWindow({ files: { 'assets/models/manifest.json': { models: [{ path: 'a.glb' }] } } });
  const { assets } = createBrowserPlatform({ win });
  assert.deepEqual(await assets.json('assets/models/manifest.json'), { models: [{ path: 'a.glb' }] });
  assert.deepEqual(win.fetched, ['assets/models/manifest.json']);
  await assert.rejects(assets.json('assets/nothing.json'), /assets\/nothing\.json.*404/);
});

test('[assets] the browser assets: images come back as RGBA bytes, models from the glTF loader', async () => {
  const win = fakeWindow();
  // A fake image and canvas: the image loads, the canvas gives its pixels back.
  win.Image = class { set src(path) { this.path = path; this.width = 2; this.height = 1; setTimeout(() => this.onload()); } };
  const drawn = [];
  win.document = { createElement: () => ({ getContext: () => ({ drawImage: (img) => drawn.push(img.path), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(200) }) }) }) };
  const loaded = [];
  const { assets } = createBrowserPlatform({ win, loadGLTF: async (path) => { loaded.push(path); return { scene: new THREE.Group() }; } });
  const img = await assets.image('assets/models/kaykit-space-base/spacebits_texture.png');
  assert.deepEqual([img.width, img.height, img.data.length, img.data[0]], [2, 1, 8, 200]);
  assert.deepEqual(drawn, ['assets/models/kaykit-space-base/spacebits_texture.png']);
  const gltf = await assets.model('assets/models/kenney-space-kit/rock.glb');
  assert.ok(gltf.scene.isGroup);
  assert.deepEqual(loaded, ['assets/models/kenney-space-kit/rock.glb']);
});

test('[assets] the memory assets: by path, JSON as a fresh copy, a clear error for a missing file', async () => {
  const manifest = { models: [1, 2] };
  const { assets } = createMemoryPlatform({ files: { 'm.json': manifest, 'pic.png': () => ({ width: 1, height: 1, data: new Uint8ClampedArray(4) }) } });
  const copy = await assets.json('m.json');
  copy.models.push(3);
  assert.deepEqual(manifest.models, [1, 2]);
  assert.equal((await assets.image('pic.png')).width, 1);
  await assert.rejects(assets.model('assets/models/none.glb'), /No such asset: assets\/models\/none\.glb/);
});

test('[assets] the models are read through the platform (render/models.js): each file once, a copy each time, made matte', async () => {
  const { loadModel } = await import('../render/models.js');
  let reads = 0;
  const file = () => {
    reads += 1;
    const scene = new THREE.Group();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0.3 })));
    return { scene };
  };
  setPlatform(createMemoryPlatform({ files: { 'assets/models/test/box.glb': file } }));
  const a = await loadModel('test/box.glb');
  const b = await loadModel('test/box.glb');
  assert.equal(reads, 1);
  assert.notEqual(a, b);
  const mesh = a.children[0];
  assert.equal(mesh.material.metalness, 0);
  assert.ok(mesh.castShadow && mesh.receiveShadow);
});

// --- [clock] ------------------------------------------------------------------------

test('[clock] nothing but the browser platform reads the time or asks for frames (performance.now, Date, THREE.Clock, requestAnimationFrame)', () => {
  // (Date.now in the tests is fine: tests are not scanned.)
  assertNone(offenders(outsideBrowserPlatform(), /performance\.now|Date\.now|new Date\(|\bClock\(|requestAnimationFrame|setInterval\(/), 'clocks outside the platform');
});

test('[clock] the browser clock: performance.now in seconds, a callback before every picture until stopped', () => {
  const win = fakeWindow();
  const { clock } = createBrowserPlatform({ win });
  win.t = 2500;
  assert.equal(clock.now(), 2.5);
  const seen = [];
  const stop = clock.onFrame((now) => seen.push(now));
  win.runFrame();
  win.t = 2600;
  win.runFrame();
  assert.deepEqual(seen, [2.5, 2.6]);
  stop();
  win.runFrame();
  assert.deepEqual(seen, [2.5, 2.6]);
});

test('[clock] the game clock: starts at 0, reads the time once per picture (the same for everything in it), dt between pictures', () => {
  const platform = createMemoryPlatform({ start: 1000 });
  const clock = createGameClock(platform.clock);
  assert.equal(clock.time, 0);
  platform.clock.advance(0.5);
  assert.deepEqual(clock.tick(), { real: 0.5, time: 0.5, day: 0.5, dt: 0.5, realDt: 0.5 });
  // Time passes between two pictures: nothing sees it before the next one.
  platform.clock.advance(0.25);
  assert.equal(clock.time, 0.5);
  clock.tick();
  assert.equal(clock.time, 0.75);
  assert.equal(clock.dt, 0.25);
});

test('[clock] the game clock keeps the world\'s time apart from the real time (what a pause will stop); without a pause they are the same', () => {
  const platform = createMemoryPlatform();
  const clock = createGameClock(platform.clock);
  for (let i = 0; i < 100; i++) {
    platform.clock.advance(1 / 60);
    const t = clock.tick();
    assert.equal(t.time, t.real);
    assert.equal(t.dt, t.realDt);
  }
  assert.ok(Math.abs(clock.real - 100 / 60) < 1e-9);
});

test('[clock] modes: the day paused (the hour stays, the world goes on), everything stopped (only the real time goes on), and back: no jump, each time goes on from where it stopped', () => {
  const platform = createMemoryPlatform();
  const clock = createGameClock(platform.clock);
  const step = (s) => { platform.clock.advance(s); return clock.tick(); };
  step(1);
  assert.equal(clock.mode, 'run');
  clock.setMode('day');
  let t = step(2);
  assert.deepEqual([t.real, t.time, t.day, t.dt], [3, 3, 1, 2], `the day paused, yet the world's time stood still at ${t.time}`);
  clock.setMode('stop');
  t = step(4);
  assert.deepEqual([t.real, t.time, t.day, t.dt, t.realDt], [7, 3, 1, 0, 4], `everything stopped, yet the world's time went from 3 to ${t.time}`);
  clock.setMode('run');
  t = step(0.5);
  assert.deepEqual([t.real, t.time, t.day, t.dt], [7.5, 3.5, 1.5, 0.5]);
  assert.throws(() => clock.setMode('slow'), /Unknown clock mode/);
});

test('[clock] the page starts the game (game/controller.js), whose loop reads the game clock (see tests/game.test.js)', () => {
  const main = stripComments(readFileSync(join(root, 'main.js'), 'utf8'));
  assert.match(main, /createGame\(/);
  assert.match(main, /game\.run\(\)/);
  const controller = stripComments(readFileSync(join(root, 'game/controller.js'), 'utf8'));
  assert.match(controller, /clock\.tick\(\)/);
  assert.match(controller, /platform\.clock\.onFrame\(frame\)/);
});

test('[clock] the crew\'s blinking lights follow the game\'s time (render/crew.js)', async () => {
  const { crewModel } = await import('../render/crew.js');
  const astronaut = crewModel({ persona: 'man', helmet: true });
  const blinker = [];
  astronaut.traverse((o) => { if (o.name === 'blink') blinker.push(o); });
  assert.ok(blinker.length > 0);
  const light = blinker[0];
  setFrameTime(0.1); // bright for a moment...
  light.onBeforeRender();
  assert.equal(light.material.color.r, 1);
  setFrameTime(1.0); // ...then dim
  light.onBeforeRender();
  assert.ok(light.material.color.r < 0.5);
});

test('[clock] the waterfall flows with the game\'s time (render/islandMesh.js)', async () => {
  const { generateIsland } = await import('../engine/index.js');
  const { buildIslandMeshes } = await import('../render/islandMesh.js');
  const island = generateIsland(1, { ...CONFIG.island, planet: 'thalassa' });
  const water = buildIslandMeshes(island, { cellSize: CONFIG.cellSize }).group.getObjectByName('waterfall-water');
  assert.ok(water);
  setFrameTime(12.5);
  water.onBeforeRender();
  assert.equal(water.material.uniforms.time.value, 12.5);
  assert.equal(frameTime(), 12.5);
});

test('[clock] the buildings\' blinking beacons follow the game\'s time (render/beacons.js)', async () => {
  const { buildBeacons } = await import('../render/beacons.js');
  const group = buildBeacons([{ at: [0, 0, 0], blink: true }], {});
  const light = group.children[0];
  setFrameTime(0.1);
  light.onBeforeRender();
  const bright = light.material.color.r;
  setFrameTime(1.0);
  light.onBeforeRender();
  assert.ok(light.material.color.r < bright);
});

// --- [input] ------------------------------------------------------------------------

test('[input] nothing but the browser platform listens to the pointer and keys on the view (canvas, window)', () => {
  const pattern = /(canvas|window|document)\.addEventListener\(\s*['"](pointer|mouse|touch|key|contextmenu|wheel)|getBoundingClientRect|setPointerCapture|\.clientX/;
  assertNone(offenders(outsideBrowserPlatform(), pattern), 'pointer or key listeners outside the platform');
});

test('[display] nothing but the browser platform reads the screen (devicePixelRatio)', () => {
  assertNone(offenders(outsideBrowserPlatform(), /devicePixelRatio/), 'screen reads outside the platform');
  assert.equal(createBrowserPlatform({ win: fakeWindow({ pixelRatio: 3 }) }).display.pixelRatio(), 3);
});

test('[input] the browser input: positions in frame pixels, whatever size the canvas is shown at; the pointer is captured', () => {
  const view = fakeView({ left: 100, top: 50, width: 300, height: 300 }); // a 600 px frame shown at 300 px
  const { input } = createBrowserPlatform({ win: fakeWindow(), view, frame: { width: 600, height: 600 } });
  const got = [];
  input.listen((e) => got.push(e));
  view.fire('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 250, clientY: 200 });
  view.fire('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 400, clientY: 350 });
  view.fire('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 400, clientY: 350 });
  assert.deepEqual(got, [
    { type: 'down', id: 1, x: 300, y: 300, device: 'mouse' },
    { type: 'move', id: 1, x: 600, y: 600, device: 'mouse' },
    { type: 'up', id: 1, x: 600, y: 600, device: 'mouse' },
  ]);
  assert.deepEqual(view.captured, [1]);
});

test('[input] the browser input: the right button is the context menu (`secondary`), never from a finger\'s long press', () => {
  const view = fakeView();
  const { input } = createBrowserPlatform({ win: fakeWindow(), view, frame: { width: 300, height: 300 } });
  const got = [];
  input.listen((e) => got.push(e));
  view.fire('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 2, clientX: 110, clientY: 60 });
  const menu = view.fire('contextmenu', { pointerType: 'mouse', clientX: 110, clientY: 60 });
  assert.ok(menu.prevented);
  assert.deepEqual(got, [{ type: 'secondary', x: 10, y: 10, device: 'mouse' }]);
  // A finger held down: some phones open the context menu; the game has its own long press.
  const down = view.fire('pointerdown', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 110, clientY: 60 });
  assert.ok(down.prevented); // (no mouse events after a finger: the name field keeps the focus)
  const touchMenu = view.fire('contextmenu', { pointerType: 'touch', clientX: 110, clientY: 60 });
  assert.ok(touchMenu.prevented);
  assert.deepEqual(got.map((e) => e.type), ['secondary', 'down']);
});

test('[input] the browser input: R turns, Escape puts aside, not while typing in a field', () => {
  const win = fakeWindow();
  const { input } = createBrowserPlatform({ win, view: fakeView(), frame: CONFIG.frame });
  const got = [];
  input.listen((e) => got.push(e));
  const key = (k, typing = false) => win.listeners.get('keydown').forEach((fn) => fn({ key: k, target: { closest: () => (typing ? {} : null) } }));
  key('r');
  key('R');
  key('Escape');
  key('x');
  key('r', true);
  assert.deepEqual(got, [{ type: 'key', action: 'turn' }, { type: 'key', action: 'turn' }, { type: 'key', action: 'putAside' }]);
});

test('[input] the browser input: the device used last (a guess from the screen before any), and stop() removes every listener', () => {
  const win = fakeWindow({ coarse: true });
  const view = fakeView();
  const { input } = createBrowserPlatform({ win, view, frame: CONFIG.frame });
  assert.equal(input.device(), 'touch');
  const stop = input.listen(() => {});
  view.fire('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0 });
  assert.equal(input.device(), 'mouse');
  view.fire('pointerdown', { pointerId: 2, pointerType: 'pen', button: 0, clientX: 0, clientY: 0 });
  assert.equal(input.device(), 'pen');
  assert.ok(listenerCount(view.listeners) > 0 && listenerCount(win.listeners) > 0);
  stop();
  assert.equal(listenerCount(view.listeners) + listenerCount(win.listeners), 0);
  assert.equal(createBrowserPlatform({ win: fakeWindow() }).input.device(), 'mouse');
});

test('[input] gestures: a click (moved 4 px at most) is a tap; further, a drag (dx, dy from the press), not a tap', () => {
  const { gestures, got, types } = gestureRecorder();
  gestures.handle({ type: 'down', id: 1, x: 100, y: 100, device: 'mouse' });
  gestures.handle({ type: 'move', id: 1, x: 103, y: 102, device: 'mouse' });
  gestures.handle({ type: 'up', id: 1, x: 103, y: 102, device: 'mouse' });
  assert.deepEqual(types(), ['press', 'drag', 'release']);
  assert.equal(got[2].tap, true);
  got.length = 0;
  gestures.handle({ type: 'down', id: 1, x: 100, y: 100, device: 'mouse' });
  gestures.handle({ type: 'move', id: 1, x: 130, y: 90, device: 'mouse' });
  gestures.handle({ type: 'move', id: 1, x: 102, y: 100, device: 'mouse' });
  gestures.handle({ type: 'up', id: 1, x: 102, y: 100, device: 'mouse' });
  assert.deepEqual([got[1].dx, got[1].dy, got[1].moved], [30, -10, true]);
  assert.equal(got[3].tap, false); // (it went further than 4 px on the way)
});

test('[input] gestures: a pointer moving with nothing pressed hovers', () => {
  const { gestures, got } = gestureRecorder();
  gestures.handle({ type: 'move', id: 1, x: 5, y: 6, device: 'mouse' });
  assert.deepEqual(got, [{ type: 'hover', x: 5, y: 6, device: 'mouse' }]);
});

test(`[input] gestures: a finger held still for ${GESTURES.longPress} s is a long press (once, at the next picture); letting go then is not a tap; the drag goes on after it`, () => {
  const { gestures, got, clock, types } = gestureRecorder();
  gestures.handle({ type: 'down', id: 7, x: 50, y: 50, device: 'touch' });
  clock.t = GESTURES.longPress - 0.01;
  gestures.update();
  assert.deepEqual(types(), ['press']);
  clock.t = GESTURES.longPress;
  gestures.update(); // (long enough: confirmed at the next picture)
  assert.deepEqual(types(), ['press']);
  clock.t += 1 / 60;
  gestures.update();
  gestures.update();
  assert.deepEqual(types(), ['press', 'longPress']);
  assert.deepEqual([got[1].x, got[1].y, got[1].device], [50, 50, 'touch']);
  gestures.handle({ type: 'move', id: 7, x: 120, y: 50, device: 'touch' });
  assert.equal(got[2].long, true);
  gestures.handle({ type: 'up', id: 7, x: 120, y: 50, device: 'touch' });
  assert.deepEqual([got[3].type, got[3].tap, got[3].long, got[3].moved], ['release', false, true, true]);
});

test('[input] gestures: no long press once the finger has moved, nor ever with a mouse; a pen long-presses like a finger', () => {
  const a = gestureRecorder();
  a.gestures.handle({ type: 'down', id: 1, x: 0, y: 0, device: 'touch' });
  a.gestures.handle({ type: 'move', id: 1, x: 30, y: 0, device: 'touch' });
  a.clock.t = 2;
  a.gestures.update();
  assert.ok(!a.types().includes('longPress'));
  const b = gestureRecorder();
  b.gestures.handle({ type: 'down', id: 1, x: 0, y: 0, device: 'mouse' });
  b.clock.t = 2;
  b.gestures.update();
  assert.ok(!b.types().includes('longPress'));
  const c = gestureRecorder();
  c.gestures.handle({ type: 'down', id: 1, x: 0, y: 0, device: 'pen' });
  c.clock.t = 2;
  c.gestures.update();
  c.gestures.update();
  assert.ok(c.types().includes('longPress'));
});

test('[input] gestures: a quick tap heard only after a slow picture (a busy device) stays a tap, not a long press', () => {
  const { gestures, got, clock, types } = gestureRecorder();
  gestures.handle({ type: 'down', id: 1, x: 10, y: 10, device: 'touch' });
  // The finger is lifted after 0.08 s, but a picture takes 1 s: the
  // device hears the finger lifted only after that picture.
  clock.t = 1;
  gestures.update();
  gestures.handle({ type: 'up', id: 1, x: 10, y: 10, device: 'touch' });
  gestures.update();
  assert.deepEqual(types(), ['press', 'release']);
  assert.equal(got[1].tap, true);
});

test(`[input] gestures: a finger may shake a little (${GESTURES.slop.touch} px) and still tap`, () => {
  const { gestures, got } = gestureRecorder();
  gestures.handle({ type: 'down', id: 1, x: 100, y: 100, device: 'touch' });
  gestures.handle({ type: 'move', id: 1, x: 106, y: 105, device: 'touch' });
  gestures.handle({ type: 'up', id: 1, x: 106, y: 105, device: 'touch' });
  assert.equal(got.at(-1).tap, true);
});

test('[input] gestures: one press at a time (a second finger is ignored); a cancelled press aborts', () => {
  const { gestures, types } = gestureRecorder();
  gestures.handle({ type: 'down', id: 1, x: 0, y: 0, device: 'touch' });
  gestures.handle({ type: 'down', id: 2, x: 50, y: 50, device: 'touch' });
  gestures.handle({ type: 'move', id: 2, x: 90, y: 50, device: 'touch' });
  gestures.handle({ type: 'up', id: 2, x: 90, y: 50, device: 'touch' });
  assert.deepEqual(types(), ['press']);
  gestures.handle({ type: 'cancel', id: 1, x: 0, y: 0, device: 'touch' });
  assert.deepEqual(types(), ['press', 'abort']);
  assert.equal(gestures.pressing, false);
});

test('[input] gestures: the right button and the keys pass through (secondary, command)', () => {
  const { gestures, got } = gestureRecorder();
  gestures.handle({ type: 'secondary', x: 1, y: 2, device: 'mouse' });
  gestures.handle({ type: 'key', action: 'turn' });
  gestures.handle({ type: 'key', action: 'putAside' });
  assert.deepEqual(got, [{ type: 'secondary', x: 1, y: 2, device: 'mouse' }, { type: 'command', name: 'turn' }, { type: 'command', name: 'putAside' }]);
});

test('[input] the memory input: events sent as the device would, to every listener until stopped', () => {
  const { input } = createMemoryPlatform({ device: 'touch' });
  const got = [];
  const stop = input.listen((e) => got.push(e.type));
  input.emit({ type: 'down', id: 1, x: 0, y: 0, device: 'mouse' });
  assert.equal(input.device(), 'mouse');
  stop();
  input.emit({ type: 'up', id: 1, x: 0, y: 0, device: 'mouse' });
  assert.deepEqual(got, ['down']);
});

// --- [textures] -------------------------------------------------------------------------
// Drawn in plain JavaScript (render/pixels.js), as the browser's canvas drew
// them (checked against it in a browser: the atlas and the masks byte for
// byte, the rest within the canvas's own smoothing of edges and gradients).

// The browser's 2D canvas: what the textures must no longer need.
const CANVAS_2D = /createElement\(\s*['"]canvas|getContext\(|CanvasTexture|OffscreenCanvas|ImageData|toDataURL/;
for (const [file, what] of [
  ['render/beacons.js', 'the halos of the lights'],
  ['render/buildingLook.js', 'the recoloured atlas and the light masks'],
  ['render/effects.js', 'the background (gradient, stars, planet) and the night sky'],
]) {
  test(`[textures] ${file}: ${what} drawn in plain JavaScript, without the browser's canvas`, () => {
    const code = stripComments(readFileSync(join(root, file), 'utf8'));
    assertNone(offenders([{ file, code }], CANVAS_2D), 'uses of the canvas');
  });
}

test('[textures] pixels: CSS colours, plain colours and gradients (radial between two circles, linear), as a canvas paints them', async () => {
  const { parseColor, radialGradient, linearGradient, solid } = await import('../render/pixels.js');
  assert.deepEqual(parseColor('#5fb0ec'), [0x5f, 0xb0, 0xec, 1]);
  assert.deepEqual(parseColor('#fff'), [255, 255, 255, 1]);
  assert.deepEqual(parseColor('rgba(120, 180, 255, 0.35)'), [120, 180, 255, 0.35]);
  assert.deepEqual(parseColor('rgb(1,2,3)'), [1, 2, 3, 1]);
  assert.throws(() => parseColor('red'), /Unknown colour/);
  assert.deepEqual(solid('#000')(5, 5), [0, 0, 0, 1]);
  // From the centre (first stop) to the rim (last), straight between, the last beyond.
  const g = radialGradient(10, 10, 0, 10, 10, 10, [[0, '#000000'], [1, '#ffffff']]);
  assert.deepEqual(g(10, 10), [0, 0, 0, 1]);
  assert.deepEqual(g(15, 10).map(Math.round), [128, 128, 128, 1]);
  assert.deepEqual(g(30, 10), [255, 255, 255, 1]);
  // Two circles: inside the first one, the first stop; the colours of the stops as they are (not premultiplied).
  const two = radialGradient(5, 5, 2, 10, 10, 10, [[0, 'rgba(255, 0, 0, 1)'], [1, 'rgba(0, 0, 0, 0)']]);
  assert.deepEqual(two(5, 5), [255, 0, 0, 1]);
  const half = two(10, 10 + 10 * 0.5 + 0.0001) ?? [];
  assert.ok(half[0] < 255 && half[0] > 0 && half[3] < 1 && half[3] > 0);
  const line = linearGradient(0, 0, 10, 0, [[0, '#000000'], [0.5, '#ff0000'], [1, '#ffffff']]);
  assert.deepEqual(line(5, 3), [255, 0, 0, 1]);
  assert.deepEqual(line(-4, 0), [0, 0, 0, 1]);
});

test('[textures] pixels: shapes with smooth edges (a pixel gets the share of it inside), clipped, painted one over the other ("source over")', async () => {
  const { createPixels, fill, rect, circle, ellipse, strokeQuad, solid, toBytes } = await import('../render/pixels.js');
  const alphaSum = (p) => { let s = 0; for (let i = 3; i < p.data.length; i += 4) s += p.data[i]; return s; };
  // A rectangle half over a pixel: that pixel half covered.
  const p = createPixels(4, 4);
  fill(p, rect(1, 1, 1.5, 2), solid('#ffffff'));
  assert.equal(p.data[(1 * 4 + 1) * 4 + 3], 1);
  assert.equal(p.data[(1 * 4 + 2) * 4 + 3], 0.5);
  assert.equal(p.data[(0 * 4 + 0) * 4 + 3], 0);
  // A circle, an ellipse, a stroke: about their area.
  const c = createPixels(40, 40);
  fill(c, circle(20, 20, 8), solid('#ffffff'));
  assert.ok(Math.abs(alphaSum(c) - Math.PI * 64) < 2, `circle ${alphaSum(c)}`);
  const e = createPixels(40, 40);
  fill(e, ellipse(20, 20, 10, 4, 0.7), solid('#ffffff'));
  assert.ok(Math.abs(alphaSum(e) - Math.PI * 40) < 2.5, `ellipse ${alphaSum(e)}`);
  const s = createPixels(40, 40);
  fill(s, strokeQuad([5, 20], [20, 20], [35, 20], 4), solid('#ffffff'));
  assert.ok(Math.abs(alphaSum(s) - (30 * 4 + Math.PI * 4)) < 3, `stroke ${alphaSum(s)}`);
  // Clipped to a circle: nothing outside it.
  const k = createPixels(40, 40);
  fill(k, rect(0, 0, 40, 40), solid('#ffffff'), { clip: circle(20, 20, 5) });
  assert.ok(Math.abs(alphaSum(k) - Math.PI * 25) < 2);
  assert.equal(k.data[3], 0);
  // Half see-through red over opaque blue: half and half; `alpha` (globalAlpha) too.
  const o = createPixels(1, 1);
  fill(o, rect(0, 0, 1, 1), solid('#0000ff'));
  fill(o, rect(0, 0, 1, 1), solid('rgba(255, 0, 0, 0.5)'));
  assert.deepEqual([...toBytes(o)], [128, 0, 128, 255]);
  fill(o, rect(0, 0, 1, 1), solid('#00ff00'), { alpha: 0 });
  assert.deepEqual([...toBytes(o)], [128, 0, 128, 255]);
});

test('[textures] pixels: out as a texture set like a canvas texture (smooth, mipmaps, the top row at the top; or at v = 0, glTF\'s way)', async () => {
  const { createPixels, fill, rect, solid, toBytes, toTexture, bytesTexture } = await import('../render/pixels.js');
  const p = createPixels(2, 2);
  fill(p, rect(0, 0, 2, 1), solid('#ff0000')); // the top row red
  fill(p, rect(0, 1, 2, 1), solid('rgba(0, 0, 255, 0.5)')); // the bottom row half blue
  const bytes = toBytes(p);
  assert.deepEqual([...bytes.slice(0, 4)], [255, 0, 0, 255]);
  assert.deepEqual([...bytes.slice(8, 12)], [0, 0, 255, 128]);
  const t = toTexture(p, { colorSpace: THREE.SRGBColorSpace });
  assert.ok(t.isDataTexture);
  assert.deepEqual([t.image.width, t.image.height], [2, 2]);
  // (three.js uploads the first row at v = 0, the bottom: the top row comes last.)
  assert.deepEqual([...t.image.data.slice(8, 12)], [255, 0, 0, 255]);
  assert.equal(t.flipY, false);
  assert.deepEqual([t.magFilter, t.minFilter, t.generateMipmaps, t.colorSpace], [THREE.LinearFilter, THREE.LinearMipmapLinearFilter, true, THREE.SRGBColorSpace]);
  const gl = bytesTexture(bytes, 2, 2, { flipY: false });
  assert.deepEqual([...gl.image.data.slice(0, 4)], [255, 0, 0, 255]);
});

test('[textures] the halos of the lights: a white disc fading out, the same every time', async () => {
  const { haloMap } = await import('../render/beacons.js');
  for (const soft of [false, true]) {
    const t = haloMap(soft);
    assert.ok(t.isDataTexture);
    const { width, data } = t.image;
    assert.equal(width, 64);
    const at = (x, y) => [...data.slice((y * 64 + x) * 4, (y * 64 + x) * 4 + 4)];
    assert.ok(at(32, 32)[3] > (soft ? 120 : 240), `${soft}: centre ${at(32, 32)}`);
    assert.deepEqual(at(0, 0), [0, 0, 0, 0]);
    // Round: the same at the same distance from the centre, every way.
    assert.equal(at(20, 32)[3], at(32, 20)[3]);
    assert.equal(at(44, 31)[3], at(19, 31)[3]);
    assert.ok(at(20, 32)[3] > 0 && at(20, 32)[3] < at(32, 32)[3]);
    assert.equal(haloMap(soft), t, 'made once');
  }
});

test('[textures] the frame background: the planet\'s gradient, its stars and planet (Luna: the Earth), the same every time; the night sky: haze and stars', async () => {
  const { backgroundTexture, nightSkyTexture } = await import('../render/effects.js');
  const { PLANET_LOOKS } = await import('../render/planetLooks.js');
  const luna = PLANET_LOOKS.luna;
  const t = backgroundTexture(luna.background, 300, 300, luna.sky);
  const { data } = t.image;
  // (Rows bottom-up: the top row of the picture is the last one.)
  const at = (x, y) => [...data.slice(((299 - y) * 300 + x) * 4, ((299 - y) * 300 + x) * 4 + 4)];
  // The gradient's centre (50% 45%): its first colour (#263040), opaque.
  assert.deepEqual(at(150, 135).map((v, i) => (i < 3 ? Math.abs(v - [0x26, 0x30, 0x40][i]) <= 1 : v === 255)), [true, true, true, true]);
  // The Earth (84%, 14%, radius 5.5%): mostly blue oceans, some land.
  const [ex, ey, er] = [0.84 * 300, 0.14 * 300, 0.055 * 300];
  let blue = 0, green = 0, all = 0;
  for (let y = Math.floor(ey - er); y <= ey + er; y++) {
    for (let x = Math.floor(ex - er); x <= ex + er; x++) {
      if (Math.hypot(x + 0.5 - ex, y + 0.5 - ey) > er - 1) continue;
      const [r, g, b] = at(x, y);
      all++;
      if (b > r + 40 && b > g) blue++;
      if (g > b && g > r) green++;
    }
  }
  assert.ok(blue > all * 0.3 && green > 0, `the Earth: ${blue} blue, ${green} green of ${all}`);
  // Stars: bright specks here and there.
  let bright = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] > 120 && data[i + 2] > 120 && Math.abs(data[i] - data[i + 2]) < 40) bright++;
  assert.ok(bright > 20, `${bright} bright pixels`);
  assert.deepEqual(backgroundTexture(luna.background, 300, 300, luna.sky).image.data, data, 'not the same twice');
  const night = nightSkyTexture(200, 200);
  assert.ok(night.image.data.some((v, i) => i % 4 === 3 && v > 60), 'no haze');
});

test('[textures] the atlas recoloured for a planet: each role\'s swatches in its colour (the brightness of each pixel kept), the rest as it was, the atlas itself untouched', async () => {
  const { recolourAtlas, ATLAS_ROLES } = await import('../render/buildingLook.js');
  // A fake atlas, 1024 x 1024 (8 x 4 swatches of 128 x 256): grey, lighter downwards.
  const image = { width: 1024, height: 1024, data: new Uint8ClampedArray(1024 * 1024 * 4) };
  for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) image.data.set([100 + (y % 256) / 4, 100 + (y % 256) / 4, 100 + (y % 256) / 4, 255], (y * 1024 + x) * 4);
  const before = image.data.slice();
  const look = { hull: 0xff8000 };
  const out = recolourAtlas(image, look);
  assert.deepEqual(image.data, before, 'the atlas changed');
  const px = (x, y) => [...out.slice((y * 1024 + x) * 4, (y * 1024 + x) * 4 + 4)];
  // r0c1 is the hull: orange, darker at the top of the swatch than at the bottom.
  assert.equal(ATLAS_ROLES.r0c1, 'hull');
  const top = px(128 + 10, 2);
  const bottom = px(128 + 10, 250);
  assert.ok(top[0] > top[1] && top[2] === 0, `hull ${top}`);
  assert.ok(bottom[0] >= top[0] && bottom[1] > top[1]);
  // r2c0 has no role: as it was.
  assert.equal(ATLAS_ROLES.r2c0, undefined);
  assert.deepEqual(px(10, 512 + 10), [...before.slice(((512 + 10) * 1024 + 10) * 4, ((512 + 10) * 1024 + 10) * 4 + 4)]);
});

test('[textures] the light masks: white where the model gives light (whole swatches, or part of one), black elsewhere', async () => {
  const { lightMask } = await import('../render/buildingLook.js');
  const bytes = lightMask(['r3c2', 'r1c3:35-38:80-190'], 1024);
  const px = (x, y) => [...bytes.slice((y * 1024 + x) * 4, (y * 1024 + x) * 4 + 4)];
  assert.deepEqual(px(2 * 128 + 5, 3 * 256 + 5), [255, 255, 255, 255]); // in r3c2
  assert.deepEqual(px(3 * 128 + 36, 256 + 100), [255, 255, 255, 255]); // in r1c3's part
  assert.deepEqual(px(3 * 128 + 40, 256 + 100), [0, 0, 0, 255]); // beside it
  assert.deepEqual(px(0, 0), [0, 0, 0, 255]);
});

// --- [imports] ------------------------------------------------------------------------

const renderFiles = () => readdirSync(join(root, 'render')).filter((f) => f.endsWith('.js')).map((f) => `render/${f}`);

test('[imports] three.js is imported one way in every file of the game (two ways can mean two copies of three.js)', () => {
  const ways = new Map();
  for (const { file, code } of gameSources()) {
    for (const [, spec] of code.matchAll(/from\s+['"]([^'"]*three(?:\.module)?(?:\.js)?)['"]/g)) {
      const way = spec === 'three' ? "'three'" : 'a path to vendor/three';
      ways.set(way, [...(ways.get(way) ?? []), file]);
    }
  }
  const summary = [...ways].map(([way, files]) => `${way}: ${files.length} files (${files.slice(0, 3).join(', ')}...)`);
  assert.equal(ways.size, 1, `three.js is imported ${ways.size} ways: ${summary.join('; ')}`);
});

test('[imports] every file of render/ loads in Node (tests can use them all)', async () => {
  const failed = [];
  for (const file of renderFiles()) {
    try {
      await import(pathToFileURL(join(root, file)).href);
    } catch (error) {
      failed.push(`${file} (${String(error.message).split('\n')[0].slice(0, 70)})`);
    }
  }
  assertNone(failed, 'render files that do not load in Node');
});
