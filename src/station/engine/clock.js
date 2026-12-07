// The time of day on a base: fictional hours (0 to 24), a day lasting
// DAY_SECONDS of real time (3 minutes: an hour is 7.5 seconds; long enough
// for the crew to walk to work and back, engine/walk.js). Every planet
// counts its hours (for the crew's working hours, later); on the planets
// with a cycle (planet `day.cycle`), the light follows them: night, dawn,
// day, dusk. The others keep their light (`day.light`: 1 day, 0 night).
// Pure logic: the lights themselves are drawn by render/dayNight.js.

import { getPlanet } from './planets.js';

export const DAY_SECONDS = 180;
// The sun rises at 6 and sets at 19 (half light then); dawn and dusk take
// 2 hours around those times (15 seconds).
export const SUN = { rise: 6, set: 19, twilight: 2 };

const smooth = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.min(1, Math.max(0, t));

// The hour (0 <= h < 24) `seconds` after a base on `planetId` was started.
export function hourAt(planetId, seconds) {
  const { start } = getPlanet(planetId).day;
  return (((start + (seconds * 24) / DAY_SECONDS) % 24) + 24) % 24;
}

// How much daylight at `hour` under a sun that rises and sets: 0 (night)
// to 1 (day), smooth at dawn and dusk.
export function daylight(hour) {
  const half = SUN.twilight / 2;
  const up = clamp01((hour - (SUN.rise - half)) / SUN.twilight);
  const down = clamp01((SUN.set + half - hour) / SUN.twilight);
  return smooth(Math.min(up, down));
}

// The warm light of dawn and dusk: 0, up to 1 when the sun is low.
export function golden(hour) {
  const d = daylight(hour);
  return clamp01(1 - Math.abs(d - 0.5) * 2) ** 0.7;
}

// The light on `planetId` at `hour`: { daylight, golden, hour }. Planets
// without a cycle keep their light (golden 0).
export function lightAt(planetId, hour) {
  const { cycle, light = 1 } = getPlanet(planetId).day;
  if (!cycle) return { hour, daylight: light, golden: 0 };
  return { hour, daylight: daylight(hour), golden: golden(hour) };
}

// "14:05".
export function clockText(hour) {
  const minutes = Math.floor(hour * 60) % (24 * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
