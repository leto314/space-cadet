// The settings of the game, remembered on the device (platform `storage`).
// The keys and the way values are written are the ones the game always
// used ("spaceStation.bloom" = "true"...), so settings saved before are
// still read.
//
// loadSettings(storage) reads them all once (storage may be slow: a phone's
// storage answers later); then get() answers at once, set() remembers (and
// writes in the background). Something unreadable: its default.

import { CONFIG } from '../config.js';

// kind: 'text' | 'flag' (true / false) | 'number'.
export const SETTINGS = {
  planet: { key: 'spaceStation.planet', kind: 'text', default: CONFIG.defaultPlanet },
  lighting: { key: 'spaceStation.lighting', kind: 'text', default: CONFIG.defaultLighting },
  bloom: { key: 'spaceStation.bloom', kind: 'flag', default: true },
  particles: { key: 'spaceStation.particles', kind: 'flag', default: true },
  clouds: { key: 'spaceStation.clouds', kind: 'flag', default: true },
  aurora: { key: 'spaceStation.aurora', kind: 'flag', default: true },
  tilt: { key: 'spaceStation.tilt', kind: 'flag', default: false },
  ao: { key: 'spaceStation.ao', kind: 'flag', default: false },
  sway: { key: 'spaceStation.sway', kind: 'flag', default: false },
  cameraAngle: { key: 'spaceStation.cameraAngle', kind: 'number', default: CONFIG.camera.elevationDeg },
};

// A saved text -> its value (the default when missing or unreadable).
function parse(spec, text) {
  if (text === null || text === undefined || text === '') return spec.default;
  if (spec.kind === 'flag') return text === 'true';
  if (spec.kind === 'number') return Number.isFinite(Number(text)) ? Number(text) : spec.default;
  return String(text);
}

export async function loadSettings(storage, schema = SETTINGS) {
  const values = {};
  await Promise.all(Object.entries(schema).map(async ([name, spec]) => {
    let text = null;
    try {
      text = await storage.get(spec.key);
    } catch {
      // (Unreadable: the default.)
    }
    values[name] = parse(spec, text);
  }));
  const specOf = (name) => {
    if (!schema[name]) throw new Error(`Unknown setting: ${name}`);
    return schema[name];
  };
  return {
    get: (name) => (specOf(name), values[name]),
    set(name, value) {
      const spec = specOf(name);
      values[name] = parse(spec, String(value));
      // (Written in the background; a storage that fails forgets it.)
      Promise.resolve().then(() => storage.set(spec.key, String(value))).catch(() => {});
    },
    all: () => ({ ...values }),
  };
}
