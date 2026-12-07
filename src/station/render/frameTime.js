// The game time of the picture being drawn (platform/clock.js `time`), in
// seconds: set once per picture by the game loop (main.js), read by what
// animates while it is drawn (blinking lights, the waterfall), where three.js
// gives no time. Everything in a picture sees the same time, and it stops
// with the game's time (a pause, later).

let time = 0;

export function setFrameTime(seconds) {
  time = seconds;
}

export function frameTime() {
  return time;
}
