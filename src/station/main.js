// The web page around the view: the settings panel, the journey and crew
// boxes, the overlays on the view (names, clock, yard bar, the field to name
// an astronaut). The game itself (what a click or a button does, the base,
// the time of day) is game/controller.js; the device is reached through the
// platform (platform/browser.js here), the 3D view through
// render/gameScene.js. This file only shows what the game gives (the `ui`
// below) and passes the page's buttons on to it.

import { CONFIG } from './config.js';
import { PLANETS } from './engine/index.js';
import { createScene } from './render/scene.js';
import { createBaseView } from './render/baseView.js';
import { createGameScene } from './render/gameScene.js';
import { createGalleryPanel } from './ui/galleryPanel.js';
import { createJourneyPanel } from './ui/journeyPanel.js';
import { createCrewPanel } from './ui/crewPanel.js';
import { LIGHTING_PRESETS } from './render/lighting.js';
import { setPlatform } from './platform/index.js';
import { createBrowserPlatform } from './platform/browser.js';
import { loadSettings } from './platform/settings.js';
import { createGame } from './game/controller.js';

const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const frame = $('frame');
frame.style.width = `${CONFIG.frame.width}px`;
frame.style.height = `${CONFIG.frame.height}px`;
document.documentElement.style.setProperty('--frame-height', `${CONFIG.frame.height}px`);

// The device: storage, files, time, pointer and keys, screen.
const platform = setPlatform(createBrowserPlatform({ view: canvas, frame: CONFIG.frame }));
// The settings remembered on the device (platform/settings.js).
const settings = await loadSettings(platform.storage);

// The 3D view, and the game's way into it.
const view = createScene(canvas, CONFIG, { pixelRatio: platform.display.pixelRatio() });
const baseView = createBaseView(CONFIG);
view.scene.add(baseView.root);
const scene = createGameScene(view, baseView, CONFIG);

// --- The settings panel -----------------------------------------------------------------

const planetSelect = $('planet');
for (const p of PLANETS) planetSelect.add(new Option(`${p.name} - ${p.description}`, p.id));
planetSelect.value = settings.get('planet');
if (!planetSelect.value) planetSelect.value = CONFIG.defaultPlanet;
const lightingSelect = $('lighting');
for (const l of LIGHTING_PRESETS) lightingSelect.add(new Option(l.name, l.id));
lightingSelect.value = settings.get('lighting');
if (!lightingSelect.value) lightingSelect.value = CONFIG.defaultLighting;
scene.setLighting(lightingSelect.value);
// Effects on top of the preset (checkbox id = setting name), remembered.
for (const id of ['bloom', 'particles', 'clouds', 'aurora', 'tilt', 'ao']) {
  const box = $(id);
  box.checked = settings.get(id);
  view.setEffect(id, box.checked);
  box.addEventListener('change', () => {
    settings.set(id, box.checked);
    view.setEffect(id, box.checked);
  });
}
// The slow camera sway (off by default), remembered.
const sway = $('sway');
sway.checked = settings.get('sway');
view.setSway(sway.checked);
sway.addEventListener('change', () => {
  settings.set('sway', sway.checked);
  view.setSway(sway.checked);
});
const seedInput = $('seed');
const useSeed = $('use-seed');
seedInput.value = CONFIG.defaultSeed;

// --- The overlays on the view and the boxes around it: the `ui` of the game -------------

const journey = createJourneyPanel($('journey'), {
  onBuild: (key) => game.build(key),
  onFly: () => game.fly(),
  onClear: () => game.clear(),
  onWake: () => game.wake(),
  // Pointing at a building of the menu lights up where it goes.
  onHover: (key) => game.hoverOffer(key),
});
const crewPanel = createCrewPanel($('crew'), {
  onRename: (id, text) => game.rename(id, text),
  onHover: () => {},
});

// The names over the heads (a span each, moved every frame).
const namesLayer = $('names');
const labels = new Map();
function showNames(list) {
  const seen = new Set();
  for (const { id, name, head } of list) {
    seen.add(id);
    let label = labels.get(id);
    if (!label) {
      label = document.createElement('span');
      label.className = 'crew-label';
      namesLayer.append(label);
      labels.set(id, label);
    }
    if (label.textContent !== name) label.textContent = name;
    label.style.left = `${head[0].toFixed(1)}px`;
    label.style.top = `${(head[1] - 3).toFixed(1)}px`;
  }
  for (const [id, label] of labels) {
    if (seen.has(id)) continue;
    label.remove();
    labels.delete(id);
  }
}

// The field to name an astronaut, over its head: Enter or a click
// elsewhere keeps the name, Escape leaves it.
const nameEdit = $('name-edit');
nameEdit.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') game.stopNaming(true);
  if (event.key === 'Escape') game.stopNaming(false);
  event.stopPropagation();
});
nameEdit.addEventListener('blur', () => game.stopNaming(true));

// The yard bar: what waits, and what to do.
const yard = $('yard');
function showYard({ hint, quiet, chips, actions }) {
  yard.innerHTML = '';
  yard.hidden = false;
  const text = document.createElement('span');
  text.className = 'yard-hint';
  text.textContent = hint;
  yard.append(text);
  yard.classList.toggle('quiet', quiet);
  const chip = (label, onClick, action) => {
    const button = document.createElement('button');
    button.className = action ? 'yard-chip yard-action' : 'yard-chip';
    button.textContent = label;
    button.addEventListener('click', onClick);
    yard.append(button);
  };
  for (const a of actions) chip(a.label, () => game.command(a.name), true);
  for (const c of chips) chip(c.label, () => game.placeWaiting(c.id), false);
}

// The clock in the corner of the view, its buttons (pause the day, stop
// everything) and the "Time of day" slider.
const clockText = $('clock-text');
const hourInput = $('hour');
const hourValue = $('hour-value');
const pauseDay = $('pause-day');
const stopAll = $('stop-all');
function showClock({ text, hour, day, cycle, mode }) {
  const sign = day ? '\u2600' : '\u263e';
  const note = mode === 'stop' ? 'stopped' : mode === 'day' ? 'paused' : cycle ? '' : day ? 'always day' : 'always night';
  clockText.innerHTML = `${sign} ${text}${note ? `<small>${note}</small>` : ''}`;
  hourValue.textContent = text;
  if (document.activeElement !== hourInput) hourInput.value = Math.floor(hour * 4) / 4;
  pauseDay.textContent = mode === 'day' ? '\u25b6' : '\u275a\u275a';
  pauseDay.title = mode === 'day' ? 'Let the day go on' : 'Pause the time of day (the base lives on)';
  pauseDay.classList.toggle('on', mode === 'day');
  stopAll.textContent = mode === 'stop' ? '\u25b6' : '\u25a0';
  stopAll.title = mode === 'stop' ? 'Start again' : 'Stop everything';
  stopAll.classList.toggle('on', mode === 'stop');
}
pauseDay.addEventListener('click', () => game.setTimeMode(game.clock.mode === 'day' ? 'run' : 'day'));
stopAll.addEventListener('click', () => game.setTimeMode(game.clock.mode === 'stop' ? 'run' : 'stop'));
hourInput.addEventListener('input', () => game.setHour(Number(hourInput.value)));

const ui = {
  status: (status, route) => journey.update(status, route),
  say: (text) => journey.say(text),
  crew(list, { nameColor }) {
    crewPanel.update(list);
    frame.style.setProperty('--name-color', nameColor);
  },
  yard: showYard,
  names: showNames,
  nameField({ x, y, value, placeholder }) {
    nameEdit.hidden = false;
    nameEdit.value = value;
    nameEdit.placeholder = placeholder;
    nameEdit.style.left = `${x.toFixed(0)}px`;
    nameEdit.style.top = `${y.toFixed(0)}px`;
    nameEdit.focus();
    nameEdit.select();
  },
  closeNameField() {
    nameEdit.hidden = true;
    return nameEdit.value;
  },
  clock: showClock,
  planet({ id, seed, look }) {
    planetSelect.value = id;
    settings.set('planet', id);
    seedInput.value = seed;
    frame.style.background = look.background;
  },
};

// --- The game ---------------------------------------------------------------------------

const game = createGame({ platform, config: CONFIG, scene, ui });

// New base on the chosen planet ("Use this seed" off: a new random island).
const reset = () => game.newBase({ planet: planetSelect.value, seed: seedInput.value, useSeed: useSeed.checked });
$('reset').addEventListener('click', reset);
planetSelect.addEventListener('change', reset);
seedInput.addEventListener('change', () => { if (useSeed.checked) reset(); });
useSeed.addEventListener('change', () => {
  seedInput.readOnly = !useSeed.checked;
  $('reset').textContent = useSeed.checked ? 'New base' : 'New random island';
});
lightingSelect.addEventListener('change', () => {
  settings.set('lighting', lightingSelect.value);
  scene.setLighting(lightingSelect.value);
  game.warmUp();
});
$('show-tiles').addEventListener('change', (e) => baseView.setTilesVisible(e.target.checked));

// Camera angle slider (degrees above the horizon), remembered.
const angle = $('angle');
const angleValue = $('angle-value');
angle.min = CONFIG.camera.minDeg;
angle.max = CONFIG.camera.maxDeg;
angle.value = settings.get('cameraAngle');
function applyAngle() {
  angleValue.textContent = `${angle.value} deg`;
  view.setElevation(Number(angle.value));
  settings.set('cameraAngle', angle.value);
}
angle.addEventListener('input', applyAngle);
// Once the slider is let go: lakes are drawn again for the new angle (their
// depth is drawn as seen from the camera, see render/islandMesh.js).
angle.addEventListener('change', () => {
  // (In flight the island is being left: it is drawn again on the next base.)
  if (!game.base || game.flying || !baseView.setElevation(Number(angle.value))) return;
  view.prepare(baseView.root);
  game.redraw();
});
baseView.setElevation(Number(angle.value));
applyAngle();

createGalleryPanel($('gallery'));

// Exposed for debugging in the browser console.
window.spaceStation = { get base() { return game.base; }, game, view, baseView, platform, clock: game.clock };

reset().then(() => game.run());
