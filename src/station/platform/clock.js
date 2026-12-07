// The game's time, read from the platform's clock (platform/index.js) once
// per picture: everything drawn in a picture sees the same time.
//
// Three times, in seconds from the start:
//   real   always runs: what answers the player (the camera's spring and
//          sway, the buildings bobbing in the yard, a building dropping into
//          place, a crew member popping out)
//   time   the world's time: what lives on its own (the animations,
//          particles, clouds, the aurora, the waterfall, blinking lights,
//          the crew's moves)
//   day    the time of day: the hour, and where the crew is in its day
// Modes (setMode):
//   'run'   everything runs
//   'day'   the day is paused: the hour stays, the world goes on (to enjoy
//           a time of day longer)
//   'stop'  everything stops but what answers the player
// A time that stops is `real` minus the time spent stopped (`held`): when
// nothing is paused, the three are the same.

export const CLOCK_MODES = ['run', 'day', 'stop'];

export function createGameClock(source) {
  const start = source.now();
  let mode = 'run';
  const held = { time: 0, day: 0 };
  let real = 0;
  let time = 0;
  let day = 0;
  let dt = 0;
  let realDt = 0;
  return {
    // A new picture: reads the platform's clock. Returns { real, time, day, dt, realDt }.
    tick() {
      const now = source.now() - start;
      realDt = now - real;
      real = now;
      if (mode === 'stop') held.time += realDt;
      if (mode !== 'run') held.day += realDt;
      const next = real - held.time;
      dt = next - time;
      time = next;
      day = real - held.day;
      return { real, time, day, dt, realDt };
    },
    // 'run', 'day' (the day paused) or 'stop' (everything stopped).
    setMode(next) {
      if (!CLOCK_MODES.includes(next)) throw new Error(`Unknown clock mode: ${next}`);
      mode = next;
    },
    get mode() { return mode; },
    // As read by the last tick().
    get real() { return real; },
    get time() { return time; },
    get day() { return day; },
    get dt() { return dt; },
    get realDt() { return realDt; },
  };
}
