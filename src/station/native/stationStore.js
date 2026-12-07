// The app's one Space Station: the game and its 3D view, started once (when the app opens) and shown by the one
// StationLayer, on Home (a window on the island) and on the Base page (full screen). Screens read what the game
// says through `useStation()` and act on it through `station` (build, wake, fly...).
//
// Starting is spread over several pictures (the phone's JavaScript engine has no JIT: building an island or
// compiling shaders blocks it for a while), and what is not needed for the first picture waits: the shaders of
// every building of the planet are compiled a few seconds after the island shows. Each step's time is kept
// (`timings`, shown in the Station lab). The base is saved on the phone after every change and comes back as it
// was the next time.

import "./polyfills";

import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";

import { CONFIG } from "../config.js";
import { createGame } from "../game/controller.js";
import { setPlatform } from "../platform/index.js";
import { loadSettings } from "../platform/settings.js";
import { createBaseView } from "../render/baseView.js";
import { createGameScene } from "../render/gameScene.js";
import { createScene } from "../render/scene.js";
import * as THREE from "three";

import { build as buildOn, plannedSpot } from "../engine/index.js";
import { ghostMaterial, loadBuilding, loadWarmUp, tilesCentre } from "../render/buildings.js";
import { collectPoints } from "../render/camera.js";
import { createNativePlatform } from "./platform";
import { adaptContext, canvasFor, withWebGL2 } from "./glContext";

// How the island is framed, in one place (change these, every screen follows):
//   home   on Home, the island's middle at `islandAt` of its window's height (0.5: centred), `zoom` times the
//          fitted size
//   base   on the Base page, `zoom` times the fitted size, its middle in the part of the screen the sheet leaves
//          free; the "back to the whole island" button comes back to it
//   room   moved with two fingers, the island may leave at most that share of what the screen shows empty
//          between its edge and the screen's (0.15: 15% of space at most)
export const FRAMING = { home: { zoom: 1, islandAt: 0.56 }, base: { zoom: 1 }, room: 0.15 };
// What the phone saves on the picture (the web version draws everything at full cost): the glow at half
// resolution, the sun's shadows on a 2048 map (4096 on the web), smoothed edges (FXAA: no multisampling here).
// The sky (background, night sky) is painted 35% wider than the frame on every side, at half resolution (a soft
// gradient and small stars): zoomed in and moved, the view never runs off its edge. The sun's shadows: a sharp
// 4096 map, as on the web, drawn again only when something changes (a building, a flight) and otherwise every
// `shadowInterval` seconds (the crew walking), not every few pictures.
// The planet's glow round the island reaches `haloReach` of the screen's width from its middle, and the night's
// blue haze is drawn at `nightHaze` of its strength: soft, fading out towards the edges.
export const PHONE_QUALITY = { glowScale: 0.5, shadowMap: 4096, shadowInterval: 0.33, fxaa: true, skyMargin: 0.35, backgroundScale: 0.5, haloReach: 0.44, nightHaze: 0.45 };
// Pictures per second: when nothing moves, and while the player touches, the view moves or the vehicle flies.
export const FPS = { idle: 30, active: 60 };

const SAVE_KEY = "space-cadet:station:v1";
const SAVE_DELAY_MS = 800;
const WARM_UP_DELAY_MS = 2500;
export const STATION_EFFECTS = ["bloom", "particles", "clouds", "aurora", "tilt", "ao"];

// --- What the screens see ------------------------------------------------------------------------------------

const initial = { phase: "idle", error: null, status: null, crew: [], nameColor: "#ffffff", message: "", yard: null, clock: null, nameField: null, timings: [], planet: null };
let state = initial;
const listeners = new Set();
function update(change) {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener(state));
}
export const stationState = () => state;
if (__DEV__) globalThis.__stationState = stationState; // (for debugging from the console)
export function useStation() {
  const [current, setCurrent] = useState(state);
  useEffect(() => { listeners.add(setCurrent); setCurrent(state); return () => listeners.delete(setCurrent); }, []);
  return current;
}
// One value of it (`pick(state)`): the screen is drawn again only when that value changes.
export function useStationValue(pick) {
  const [value, setValue] = useState(() => pick(state));
  useEffect(() => {
    const listener = (next) => { const picked = pick(next); setValue((was) => (Object.is(was, picked) ? was : picked)); };
    listeners.add(listener);
    listener(state);
    return () => listeners.delete(listener);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return value;
}

// --- The station ------------------------------------------------------------------------------------------------

let instance = null; // { gl, platform, view, baseView, scene, game, settings, frame }
let wantActive = true; // the screens want it drawn (station.setActive)
let foreground = true; // the app is on screen (AppState)
let startedFor = null;
let saveTimer = null;
// The next picture (or 100 ms, if no picture comes: the app in the background).
const nextFrame = () => new Promise((resolve) => { requestAnimationFrame(() => resolve()); setTimeout(resolve, 100); });

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const base = instance?.game.base;
    if (!base || instance.game.flying) return;
    AsyncStorage.setItem(SAVE_KEY, JSON.stringify({ version: 1, base })).catch(() => {});
  }, SAVE_DELAY_MS);
}

async function savedBase() {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(SAVE_KEY)) ?? "null");
    return saved?.version === 1 && saved.base?.island ? saved.base : null;
  } catch {
    return null;
  }
}

// The game's `ui`: what it shows, kept for the screens. (The clock and the names come every picture and are not
// shown in the app: nothing is passed on, no screen is drawn again for them.)
function createUi() {
  return {
    status: (status) => {
      // A flight: the camera follows the vehicle on its own (the player's zoom and the page's framing step
      // aside), then the island is framed again once landed.
      const flying = !!status.flight;
      if (flying && !state.status?.flight) { cancelAnimationFrame(viewAnimation); adjusted = false; boost(2000); }
      if (!flying && state.status?.flight) setTimeout(() => { void station.reframe("base", 900); }, 300);
      update({ status });
      save();
    },
    say: (message) => update({ message }),
    crew: (crew, { nameColor }) => update({ crew, nameColor }),
    yard: (yard) => update({ yard }),
    names: () => {},
    nameField: (field) => update({ nameField: field }),
    closeNameField: () => { const value = state.nameField?.value ?? ""; update({ nameField: null }); return value; },
    clock: () => {},
    planet: ({ id }) => update({ planet: id }),
  };
}

// Starts the station on an expo-gl context, drawing `frame` ({ width, height }, the view's size in points;
// `glSize` the GL view's own size when it is drawn smaller and scaled up).
export async function startStation(rawGl, { frame, backdrop = "halo", active = true }) {
  if (startedFor === rawGl) return instance;
  startedFor = rawGl;
  const timings = [];
  let mark = performance.now();
  const step = (name) => { const now = performance.now(); timings.push({ name, ms: Math.round(now - mark) }); mark = now; update({ timings: [...timings] }); };
  update({ phase: "loading", error: null });
  try {
    const gl = adaptContext(rawGl);
    const pixelRatio = gl.drawingBufferWidth / frame.width;
    const config = { ...CONFIG, glowScale: PHONE_QUALITY.glowScale, skyMargin: PHONE_QUALITY.skyMargin, backgroundScale: PHONE_QUALITY.backgroundScale, shadowInterval: PHONE_QUALITY.shadowInterval, haloReach: PHONE_QUALITY.haloReach, nightHaze: PHONE_QUALITY.nightHaze, particleScale: frame.width / CONFIG.frame.width, frame: { ...CONFIG.frame, width: frame.width, height: frame.height, marginPx: Math.round((CONFIG.frame.marginPx * frame.width) / CONFIG.frame.width) } };
    const platform = setPlatform(createNativePlatform({ gl, pixelRatio }));
    wantActive = active;
    platform.setPaused(!active);
    // In the background (another app, the screen locked): nothing drawn at all.
    AppState.addEventListener("change", (appState) => { foreground = appState === "active"; platform.setPaused(!(wantActive && foreground)); });
    platform.setMaxFps(FPS.idle);
    const [settings, saved] = await Promise.all([loadSettings(platform.storage), savedBase()]);
    step("settings");
    await nextFrame();

    const view = withWebGL2(gl, () => createScene(canvasFor(gl, frame.width, frame.height), config, { pixelRatio, context: gl, exactPixelRatio: true }));
    view.setBackdrop(backdrop);
    const baseView = createBaseView(config);
    view.scene.add(baseView.root);
    const scene = createGameScene(view, baseView, config);
    scene.setLighting(settings.get("lighting"));
    for (const id of STATION_EFFECTS) view.setEffect(id, settings.get(id));
    view.setEffect("fxaa", PHONE_QUALITY.fxaa);
    view.scene.traverse((object) => { if (object.isDirectionalLight && object.castShadow) object.shadow.mapSize.set(PHONE_QUALITY.shadowMap, PHONE_QUALITY.shadowMap); });
    const angle = settings.get("cameraAngle");
    view.setElevation(angle);
    baseView.setElevation(angle);
    step("renderer");
    await nextFrame();

    // The shaders of every building of the planet: later, once the island is on screen.
    // (Compiled a little at a time: a single compile of every building froze the phone for a second or two, the
    // GL of iOS compiling shaders on the spot.)
    let warmTimer = null;
    let warmed = "";
    scene.warmUp = (base) => {
      clearTimeout(warmTimer);
      const key = base.island.planet;
      if (warmed === key) return Promise.resolve();
      warmTimer = setTimeout(() => { warmed = key; void warmUpGently(base, key).then((done) => { if (done) step("buildings' shaders"); }); }, WARM_UP_DELAY_MS);
      return Promise.resolve();
    };
    // A building put down, moved or upgraded: the shadows are drawn again.
    const setBuildings = scene.setBuildings.bind(scene);
    scene.setBuildings = async (...args) => { const result = await setBuildings(...args); view.markShadows(); return result; };

    const game = createGame({ platform, config, scene, ui: createUi() });
    instance = { gl, platform, view, baseView, scene, game, settings, frame, config };
    // Each picture: the building being previewed breathes (see station.preview).
    platform.clock.onFrame((now) => { breathe(now); followFlight(now); });
    if (saved) await game.restore(saved);
    else await game.newBase({ planet: CONFIG.defaultPlanet, seed: Math.floor(Math.random() * 1e6), useSeed: true });
    step(saved ? "base restored" : "new base");

    game.run();
    await nextFrame();
    await nextFrame();
    step("first pictures");
    update({ phase: "ready" });
    if (__DEV__) { globalThis.__station = instance; globalThis.__stationApi = station; } // (for debugging from the console)
    return instance;
  } catch (error) {
    console.error("Space Station failed to start", error);
    update({ phase: "error", error: String(error?.message ?? error) });
    return null;
  }
}

// --- The view: the player's zoom and shift (frame pixels), animated -------------------------------------------

let userView = { zoom: 1, x: 0, y: 0 };
let viewAnimation = null;
const ease = (t) => 1 - (1 - t) ** 3;
function applyView(next) {
  userView = next;
  instance?.view.setView(next);
}
function animateView(target, ms = 480) {
  cancelAnimationFrame(viewAnimation);
  const from = { ...userView };
  const goal = { ...userView, ...target };
  const start = performance.now();
  return new Promise((resolve) => {
    const tick = () => {
      const t = Math.min(1, (performance.now() - start) / ms);
      const k = ease(t);
      applyView({ zoom: from.zoom + (goal.zoom - from.zoom) * k, x: from.x + (goal.x - from.x) * k, y: from.y + (goal.y - from.y) * k });
      if (t < 1) viewAnimation = requestAnimationFrame(tick);
      else resolve();
    };
    viewAnimation = requestAnimationFrame(tick);
  });
}

// --- Pictures per second: 30 when nothing moves, 60 while something does -------------------------------------

let activeUntil = 0;
let idleTimer = null;
// Draws at FPS.active for `ms` (a touch, a camera move...), then back to FPS.idle unless something still moves.
function boost(ms = 900) {
  activeUntil = Math.max(activeUntil, performance.now() + ms);
  instance?.platform.setMaxFps(FPS.active);
  clearTimeout(idleTimer);
  const check = () => {
    const left = activeUntil - performance.now();
    if (left > 0 || instance?.game.flying) { idleTimer = setTimeout(check, Math.max(200, left)); return; }
    instance?.platform.setMaxFps(FPS.idle);
  };
  idleTimer = setTimeout(check, ms);
}

// --- Where the island is in the frame (frame pixels), whatever the player's zoom -----------------------------

// (From the island's real outline: its vertices, one in four, kept per island; seen from the camera's angle. A box
// round it, seen from that angle, is far wider than the island.)
const corner = new THREE.Vector3();
let outline = null; // { id, points: [Vector3 world], key, box }
function islandBox() {
  if (!instance) return null;
  const { camera } = instance.view;
  const ref = camera.userData.reference;
  const island = instance.baseView.islandGroup;
  if (!ref || !island.children.length) return null;
  const id = island.children[0].uuid;
  if (outline?.id !== id) outline = { id, points: collectPoints([island]).filter((_, k) => k % 4 === 0), key: null, box: null };
  camera.updateMatrixWorld();
  const m = camera.matrixWorldInverse.elements;
  const key = `${m.map((v) => v.toFixed(3)).join(",")}|${ref.left.toFixed(3)}|${ref.top.toFixed(3)}|${ref.right.toFixed(3)}`;
  if (outline.key === key) return outline.box;
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  const { width, height } = instance.frame;
  for (const point of outline.points) {
    corner.copy(point).applyMatrix4(camera.matrixWorldInverse);
    const fx = ((corner.x - ref.left) / (ref.right - ref.left)) * width;
    const fy = ((ref.top - corner.y) / (ref.top - ref.bottom)) * height;
    if (fx < left) left = fx;
    if (fx > right) right = fx;
    if (fy < top) top = fy;
    if (fy > bottom) bottom = fy;
  }
  outline.key = key;
  outline.box = { left, right, top, bottom, cx: (left + right) / 2, cy: (top + bottom) / 2 };
  return outline.box;
}

// The part of the frame the screen shows of the island (frame pixels): between the Base page's top bar and its
// sheet, or Home's island room (StationLayer gives it).
let visibleArea = null;
// `view` moved so the island stays in sight: never more than FRAMING.room of the visible area empty between its
// edge and the area's (an island smaller than that is centred).
function clampView(view) {
  const box = islandBox();
  if (!box || !instance || !visibleArea) return view;
  const c = { x: instance.frame.width / 2, y: instance.frame.height / 2 };
  const z = view.zoom;
  const fit = (low, high, from, to, shift) => {
    const a = from + shift;
    const b = to + shift;
    const room = (high - low) * FRAMING.room;
    const maxStart = low + room;
    const minEnd = high - room;
    if (b - a < minEnd - maxStart) return shift + (low + high) / 2 - (a + b) / 2;
    if (a > maxStart) return shift - (a - maxStart);
    if (b < minEnd) return shift + (minEnd - b);
    return shift;
  };
  const left = c.x + (box.left - c.x) * z;
  const right = c.x + (box.right - c.x) * z;
  const top = c.y + (box.top - c.y) * z;
  const bottom = c.y + (box.bottom - c.y) * z;
  return { zoom: z, x: fit(visibleArea.left, visibleArea.right, left, right, view.x), y: fit(visibleArea.top, visibleArea.bottom, top, bottom, view.y) };
}

// The view putting the island's middle at `target` (frame pixels), `zoom` times closer.
function viewFor(target, zoom = 1) {
  const box = islandBox();
  if (!box || !instance) return { zoom, x: 0, y: 0 };
  const c = { x: instance.frame.width / 2, y: instance.frame.height / 2 };
  return { zoom, x: target.x - c.x - (box.cx - c.x) * zoom, y: target.y - c.y - (box.cy - c.y) * zoom };
}

// --- The building being chosen: a see-through copy where it will stand, breathing -----------------------------

let framers = {};
let adjusted = false;
let preview = null; // { group, hidden: [objects hidden meanwhile], materials }
// The shaders of every building of the planet, one building per couple of pictures (see scene.warmUp above).
async function warmUpGently(base, key) {
  const group = await loadWarmUp(base);
  const { view } = instance;
  view.prepare(group);
  for (const mesh of [...group.children]) {
    if (instance.game.base?.island.planet !== key) return false;
    for (const material of [].concat(mesh.material)) for (const texture of [material.map, material.emissiveMap]) if (texture) view.renderer.initTexture(texture);
    await view.compileAsync(mesh);
    await nextFrame();
    await nextFrame();
  }
  return true;
}

// In flight, once the vehicle moves: the view eases back to the plain framing (zoom 1, no shift), whatever the
// player had, so the show plays as it should; the shadows follow the vehicle while it is near the island.
let flightView = null;
function followFlight(now) {
  const flight = state.status?.flight;
  if (!instance?.game.flying || !flight) { flightView = null; return; }
  if (flight.phase === "board" || flight.phase === "launch") instance.view.markShadows();
  if (flight.phase === "board") return;
  flightView ??= { from: { ...userView }, at: now };
  if (userView.zoom === 1 && !userView.x && !userView.y) return;
  const k = ease(Math.min(1, (now - flightView.at) / 1.2));
  const { from } = flightView;
  applyView({ zoom: from.zoom + (1 - from.zoom) * k, x: from.x * (1 - k), y: from.y * (1 - k) });
}

function breathe(now) {
  if (!preview) return;
  const k = 0.5 + 0.5 * Math.sin(now * 3.2);
  for (const material of preview.materials) material.opacity = 0.35 + 0.35 * k;
  preview.group.position.y = preview.y + 0.12 * k;
}
function clearPreview() {
  if (!preview) return;
  preview.group.removeFromParent();
  for (const object of preview.hidden) object.visible = true;
  for (const material of preview.materials) material.dispose();
  preview = null;
  instance?.view.markShadows();
}
async function showPreview(key) {
  clearPreview();
  const base = instance?.game.base;
  if (!base) return;
  // The same build on a copy of the base: the building exactly as it will be (variant, turn, tier).
  const copy = structuredClone(base);
  const result = buildOn(copy, key);
  if (!result?.ok) return;
  const building = result.building ?? copy.buildings.at(-1);
  const object = await loadBuilding(copy, building, instance.config.cellSize);
  const materials = [];
  object.traverse((o) => {
    if (o.isLight || o.name === "lightSpot") { o.visible = false; return; }
    if (!o.isMesh) return;
    o.castShadow = false;
    const list = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => {
      const copyOf = ghostMaterial(m).clone();
      copyOf.emissive?.set(0x6fc8ff);
      if (copyOf.emissive) copyOf.emissiveIntensity = 0.35;
      materials.push(copyOf);
      return copyOf;
    });
    o.material = Array.isArray(o.material) ? list : list[0];
  });
  // An upgrade: the building it replaces is hidden meanwhile.
  const hidden = [];
  const old = instance.baseView.root.getObjectByName(`building-${building.id}`);
  if (old) { old.visible = false; hidden.push(old); }
  instance.baseView.root.add(object);
  instance.view.prepare?.(object);
  preview = { group: object, hidden, materials, y: object.position.y };
  instance.view.markShadows();
}

// --- What the screens can do ---------------------------------------------------------------------------------

const game = () => instance?.game;
export const station = {
  get ready() { return state.phase === "ready"; },
  get instance() { return instance; },
  setActive(active) { wantActive = active; instance?.platform.setPaused(!(active && foreground)); },
  // How long the game's own JavaScript takes per picture (milliseconds, averaged): what the phone's processor
  // spends besides drawing.
  frameMs: () => instance?.platform.frameMs() ?? 0,
  setMaxFps(value) { instance?.platform.setMaxFps(value); },
  boost,
  islandBox,
  viewFor,
  clampView,
  setVisible(area) { visibleArea = area; },
  // The views of each screen (StationLayer gives them: they depend on its layout): { home(), base() }.
  setFramers(next) { framers = next; },
  // Back to a screen's framing ("the whole island" button), or whether the view is (about) at it.
  reframe(name, ms = 520) { if (instance?.game.flying) return Promise.resolve(); adjusted = false; const view = framers[name]?.(); return view ? station.animateView(view, ms) : Promise.resolve(); },
  // The player zoomed or moved the view (two fingers): the screen's framing no longer follows its layout.
  adjust(view) { if (instance?.game.flying) return; adjusted = true; station.setView(view); },
  // Whether the view is the screen's framing, not one the player (or a building being chosen) zoomed or moved.
  isFramed: () => !adjusted,
  // The building `key` shown see-through where it would be built (null: none).
  preview: (key) => (key ? showPreview(key) : clearPreview()),
  // three.js's own count of what it holds on the GPU (the Station lab shows it: a count that keeps growing is a leak).
  memory() {
    const info = instance?.view.renderer.info;
    return info ? { geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length ?? 0, calls: info.render.calls, triangles: info.render.triangles } : null;
  },
  emit(event) { instance?.platform.emit(event); },
  // The view: zoom and shift (frame pixels), see render/scene.js setView; animateView eases to it.
  setView(view) { cancelAnimationFrame(viewAnimation); boost(); applyView({ ...userView, ...view }); },
  getView: () => ({ ...userView }),
  animateView: (target, ms) => { boost((ms ?? 480) + 400); return animateView(target, ms); },
  // Brings the spot where `key` would be built to frame height `y` (frame pixels), `zoom` times closer.
  focusOn(key, { zoom = 1.9, y } = {}) {
    const base = game()?.base;
    if (!instance || !base) return Promise.resolve();
    const tiles = plannedSpot(base, key);
    if (!tiles.length) return Promise.resolve();
    const point = tilesCentre(base.island, tiles, instance.config.cellSize);
    const p = station.toFrame(point);
    const centre = { x: instance.frame.width / 2, y: instance.frame.height / 2 };
    const q = { x: (p.x - centre.x - userView.x) / userView.zoom, y: (p.y - centre.y - userView.y) / userView.zoom };
    const desired = { x: centre.x, y: y ?? centre.y };
    boost(1100);
    adjusted = true;
    return animateView({ zoom, x: desired.x - centre.x - q.x * zoom, y: desired.y - centre.y - q.y * zoom }, 520);
  },
  // Frame pixels per screen point (the GL view may be drawn smaller and scaled up).
  get frame() { return instance?.frame ?? null; },
  // Turning the camera a little with a finger (Home): start, move by (dx, dy) frame pixels since the start, end.
  drag: {
    start() { instance?.view.drag.start(); },
    move(dx, dy) { instance?.view.drag.move(dx, dy); },
    end() { instance?.view.drag.end(); },
  },
  build: (key) => { clearPreview(); return game()?.build(key); },
  hover: (key) => game()?.hoverOffer(key),
  wake: () => game()?.wake(),
  clear: () => game()?.clear(),
  fly: () => { boost(1500); return game()?.fly(); },
  rename: (id, text) => game()?.rename(id, text),
  command: (name) => game()?.command(name),
  placeWaiting: (id) => game()?.placeWaiting(id),
  setNameField: (value) => update({ nameField: state.nameField ? { ...state.nameField, value } : null }),
  stopNaming: (keep) => game()?.stopNaming(keep),
  setTimeMode: (mode) => game()?.setTimeMode(mode),
  get base() { return game()?.base ?? null; },
  get flying() { return game()?.flying ?? false; },
  effects: () => (instance ? Object.fromEntries(STATION_EFFECTS.map((id) => [id, instance.settings.get(id)])) : {}),
  setEffect(id, on) { if (!instance) return; instance.settings.set(id, on); instance.view.setEffect(id, on); },
  fps: () => instance?.platform.fps() ?? 0,
  // A brand new base (the Station lab).
  newBase: (planet, seed) => game()?.newBase({ planet, seed, useSeed: true }),
  // Where a point of the world is in the frame (pixels), with the current camera.
  toFrame(point) {
    if (!instance) return null;
    const p = point.clone().project(instance.view.camera);
    return { x: ((p.x + 1) / 2) * instance.frame.width, y: ((1 - p.y) / 2) * instance.frame.height };
  },
};
