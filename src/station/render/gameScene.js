// The 3D view as the game (game/controller.js) sees it: the scene
// (render/scene.js) and the base view (render/baseView.js) behind plain
// calls, positions in frame pixels ({ x, y }, 0 to the frame's size). The
// only place where the game's actions meet three.js objects (rays, ghosts,
// highlights); the game itself knows nothing of three.js.

import * as THREE from 'three';
import { tickAnimations } from './animations.js';
import { setFrameTime } from './frameTime.js';
import { loadWarmUp } from './buildings.js';
import { getLook } from './planetLooks.js';
import { createFlight } from './flight.js';

export function createGameScene(view, baseView, config) {
  const { width, height } = config.frame;
  const raycaster = new THREE.Raycaster();
  raycaster.camera = view.camera;
  // The ray under a point of the frame.
  const rayAt = ({ x, y }) => {
    raycaster.setFromCamera(new THREE.Vector2((x / width) * 2 - 1, -(y / height) * 2 + 1), view.camera);
    return raycaster;
  };
  const prepare = () => view.prepare(baseView.root);
  let ghost = null;
  let lighting = null;
  let warmed = '';
  const show = createFlight({ view, baseView, config });

  // A new island (a new base, a new planet): colours, lights, island,
  // camera, atmosphere. (Its buildings: setBuildings.)
  // `ready`: the island got ready ahead (a landing, render/flight.js).
  function showIsland(base, ready = null) {
    // (A flight may have moved the base: back in place, its world matrices
    // too, before the camera is fitted to it.)
    baseView.root.position.y = 0;
    baseView.root.updateMatrixWorld(true);
    const look = getLook(base.island.planet);
    view.setLook(look);
    baseView.setIsland(base.island, ready?.island);
    prepare();
    const headroom = baseView.headroomPoints(base.island);
    view.fitTo(baseView.islandGroup, headroom, ready?.measured);
    view.fitShadowTo(baseView.islandGroup, headroom);
    view.setAtmosphere(baseView.islandGroup, base.island, look, config.island.headroom * config.cellSize);
  }

  return {
    showIsland,
    // The flight to the next planet (render/flight.js): begin({ base,
    // vehicleId, style }), frame(phase, seconds, dt, time), prepare(next)
    // (the landing got ready while cruising, a step per frame: resolves to
    // what landOn needs), landOn(next, ready) (the new island drawn, out of
    // sight below, the lander ready), end(). (While the crew boards, the
    // flight says where it is: setCrewOverride.)
    flight: {
      begin: (options) => show.begin(options),
      frame: (phase, seconds, dt, time) => show.frame(phase, seconds, dt, time),
      prepare: (next) => show.prepareLanding(next),
      landOn(next, ready) {
        showIsland(next, ready);
        show.useLanding(ready);
      },
      end: () => show.end(),
    },
    setCrewOverride: (fn) => baseView.setCrewOverride(fn),
    // The island drawn again (decorations cleared, a new camera angle): the camera stays.
    redrawIsland(base) {
      baseView.setIsland(base.island);
      prepare();
    },
    // Every building of the base (see baseView.setBuildings for `options`).
    async setBuildings(base, options) {
      await baseView.setBuildings(base, options);
      prepare();
    },
    // The lighting preset (render/lighting.js): the shaders warmed up again.
    setLighting(id) {
      lighting = id;
      view.setLighting(id);
    },
    // Compiles, in the background, the shaders of everything the buildings
    // of this planet can be drawn with (render/buildings.js loadWarmUp):
    // building, picking up or putting down a kind of building for the first
    // time no longer freezes the picture. Once per planet look and lighting
    // preset (it patches the materials).
    async warmUp(base) {
      const key = `${base.island.planet}|${lighting}`;
      if (warmed === key) return;
      warmed = key;
      const group = await loadWarmUp(base);
      view.prepare(group);
      group.traverse((o) => {
        for (const m of o.material ? [].concat(o.material) : []) {
          for (const t of [m.map, m.emissiveMap]) if (t) view.renderer.initTexture(t);
        }
      });
      await view.compileAsync(group);
    },

    // What is under a point of the frame: a building (its id), a building
    // waiting in the yard (its id), the ground (tiles [x, z]); or null.
    pickBuilding: (point) => baseView.pickBuilding(rayAt(point)),
    pickStored: (point) => baseView.pickStored(rayAt(point)),
    groundAt: (point) => baseView.groundAt(rayAt(point)),
    // Where the crew is on screen: [{ id, head: [x, y], feet: [x, y], homeward }].
    crewOnScreen: () => baseView.crewOnScreen(view.camera, width, height),
    // Tiles lit up (null: none): 'white' (a building of the menu), 'ok', 'no'.
    highlight: (tiles, tone) => baseView.highlight(tiles, tone),

    // The building being placed: its ghost (turned `rotation`), hidden until moved.
    async setPlacingGhost(base, id, rotation) {
      ghost = await baseView.setPlacingGhost(base, id, rotation);
    },
    hidePlacingGhost() {
      if (ghost) ghost.visible = false;
    },
    movePlacingGhost: (tiles, ok) => baseView.movePlacingGhost(tiles, ok),
    setPlacingLift: (height) => baseView.setPlacingLift(height),
    clearPlacing() {
      ghost = null;
      baseView.clearPlacing();
    },
    prepare,

    // Dragging the view turns the camera a little (render/scene.js).
    drag: view.drag,

    // The light of the hour: `daylight` 0 (night) to 1, `golden` (dawn,
    // dusk), `hour` (where the crew is).
    setDaylight(daylight, golden, hour) {
      view.setDaylight(daylight, golden);
      baseView.setDaylight(daylight);
      baseView.setHour(hour);
    },

    // A picture: `time` (the world's), `dt`, `real`, `realDt` (platform/clock.js).
    // advance() moves everything; render() draws.
    advance({ time, dt, real, realDt }) {
      setFrameTime(time);
      // (A building dropping into place: its shadow follows it.)
      if (tickAnimations(baseView.root, time, dt, real)) view.markShadows();
      view.update(real);
      baseView.updateYard(view.camera, real);
      baseView.tickPlacing(realDt);
    },
    render: (time) => view.render(time),
  };
}
