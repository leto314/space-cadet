// The Space Station in the app: the station's own game and 3D view (game/, render/, unchanged from its web
// version) drawn in an expo-gl view, on the phone's platform (platform.js).
//
//   <StationView size={360} active planet="terra" seed={1} onReady={(controls) => ...} />
//
// `active`: false when the view is off screen (another page, a sheet over it): no picture is drawn, nothing
// spends battery. `maxFps`: pictures per second at most (30 halves the work of 60). `maxPixelRatio`: the
// sharpest it is drawn (a 3x phone screen drawn at 2x and scaled up: less than half the pixels, hardly any
// difference on a 3D scene). `onReady(controls)`: what the screen around it can do (lab buttons for now).

import "./polyfills";

import { useEffect, useRef } from "react";
import { PixelRatio, View } from "react-native";
import { GLView } from "expo-gl";

import { CONFIG } from "../config.js";
import { createGame } from "../game/controller.js";
import { getPlatform, setPlatform } from "../platform/index.js";
import { loadSettings } from "../platform/settings.js";
import { createBaseView } from "../render/baseView.js";
import { createGameScene } from "../render/gameScene.js";
import { createScene } from "../render/scene.js";
import { createNativePlatform } from "./platform";
import { adaptContext, canvasFor, withWebGL2 } from "./glContext";

export const EFFECTS = ["bloom", "particles", "clouds", "aurora", "tilt", "ao"];
const noop = () => {};

export function StationView({ size, active = true, maxFps = 60, maxPixelRatio = 2, planet = CONFIG.defaultPlanet, seed = CONFIG.defaultSeed, onReady, onStatus, style }) {
  const station = useRef(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  // The GL view is drawn smaller and scaled up to `size` when the screen is sharper than `maxPixelRatio`.
  const screenRatio = PixelRatio.get();
  const glSize = screenRatio > maxPixelRatio ? Math.round((size * maxPixelRatio) / screenRatio) : size;
  const scale = size / glSize;

  useEffect(() => { station.current?.platform.setPaused(!active); }, [active]);
  useEffect(() => { station.current?.platform.setMaxFps(maxFps); }, [maxFps]);
  useEffect(() => () => {
    station.current?.stop?.();
    station.current?.platform.setPaused(true);
    station.current?.controls.view.renderer.dispose();
    // The app's own station gets its platform back (render/ reads the files through the current one).
    if (station.current?.previous) setPlatform(station.current.previous);
  }, []);

  async function start(rawGl) {
    const gl = adaptContext(rawGl);
    const pixelRatio = gl.drawingBufferWidth / glSize;
    const config = { ...CONFIG, frame: { ...CONFIG.frame, width: glSize, height: glSize, marginPx: Math.round((CONFIG.frame.marginPx * glSize) / CONFIG.frame.width) } };
    let previous = null;
    try { previous = getPlatform(); } catch { /* none yet */ }
    const platform = setPlatform(createNativePlatform({ gl, pixelRatio }));
    platform.setPaused(!activeRef.current);
    platform.setMaxFps(maxFps);
    const settings = await loadSettings(platform.storage);
    const view = withWebGL2(gl, () => createScene(canvasFor(gl, glSize, glSize), config, { pixelRatio, context: gl, exactPixelRatio: true }));
    const baseView = createBaseView(config);
    view.scene.add(baseView.root);
    const scene = createGameScene(view, baseView, config);
    scene.setLighting(settings.get("lighting"));
    for (const id of EFFECTS) view.setEffect(id, settings.get(id));
    view.setSway(settings.get("sway"));
    const angle = settings.get("cameraAngle");
    view.setElevation(angle);
    baseView.setElevation(angle);

    let lastStatus = null;
    const ui = {
      status: (status) => { lastStatus = status; onStatus?.(status); },
      say: noop, crew: noop, yard: noop, names: noop, nameField: noop, closeNameField: () => "", clock: noop, planet: noop,
    };
    const game = createGame({ platform, config, scene, ui });
    await game.newBase({ planet, seed, useSeed: true });
    const stop = game.run();

    const controls = {
      game, view, settings, platform,
      fps: () => platform.fps(),
      setEffect(id, on) { settings.set(id, on); view.setEffect(id, on); },
      effects: () => Object.fromEntries(EFFECTS.map((id) => [id, settings.get(id)])),
      newBase: (next) => game.newBase({ planet: next.planet ?? planet, seed: next.seed ?? seed, useSeed: true }),
      // Builds the first building the menu allows (lab).
      async buildNext() {
        for (const level of lastStatus?.levels ?? []) for (const offer of level.offers) {
          const result = await game.build(offer.key);
          if (result?.ok) return offer.name;
        }
        return null;
      },
      // The sun's shadow map, in pixels a side (4096 on the web).
      setShadowSize(px) {
        view.scene.traverse((object) => {
          if (!object.isDirectionalLight || !object.castShadow) return;
          object.shadow.mapSize.set(px, px);
          object.shadow.map?.dispose();
          object.shadow.map = null;
        });
      },
    };
    station.current = { platform, stop, controls, previous };
    if (__DEV__) globalThis.__station = controls; // (for debugging from the console)
    onReady?.(controls);
  }

  // Touches, in frame pixels: the game's gestures (platform/gestures.js) turn the camera, pick buildings...
  const touch = (type) => (event) => {
    const { locationX, locationY, identifier } = event.nativeEvent;
    station.current?.platform.emit({ type, id: identifier ?? 0, x: locationX / scale, y: locationY / scale, device: "touch" });
  };

  return <View style={[{ width: size, height: size, overflow: "hidden" }, style]}
    onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderTerminationRequest={() => true}
    onResponderGrant={touch("down")} onResponderMove={touch("move")} onResponderRelease={touch("up")} onResponderTerminate={touch("cancel")}>
    <GLView pointerEvents="none" style={{ position: "absolute", width: glSize, height: glSize, left: (size - glSize) / 2, top: (size - glSize) / 2, transform: [{ scale }] }} onContextCreate={(gl) => { start(gl).catch((error) => { console.error("Space Station failed to start", error); }); }} />
  </View>;
}
