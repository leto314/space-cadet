// What the player does, from the input's plain events (platform/index.js
// `input`): the same rules on every device. Pure logic, no browser.
//
// Gestures (sent to `emit`):
//   press      a press begins (main button, or a finger)
//   drag       the pressing pointer moves: dx, dy since the press; `moved`:
//              it went further than `slop` (a drag, not a tap)
//   hover      a pointer moves with nothing pressed (a mouse)
//   longPress  a finger (or pen) held still for `longPress` seconds; the
//              press goes on (drag, release follow)
//   release    the press ends: `tap` (short, did not move), `long` (after a
//              long press), `moved`
//   abort      the press was cancelled by the device (nothing happens)
//   secondary  a right click
//   command    a key: `name` 'turn' or 'putAside'
// Every gesture but `command` has x, y (frame pixels) and `device`.
// One press at a time: other fingers are ignored while one is down.
// The long press needs time to pass with nothing happening: update() is
// called every picture (with the platform clock's `now`). It is confirmed
// at the next picture: a finger lifted during a slow picture (the device
// busy loading a model) is only heard after it, and must stay a tap.

export const GESTURES = {
  slop: { mouse: 4, touch: 10, pen: 10 }, // pixels before a press becomes a drag
  longPress: 0.5, // seconds
};

export function createGestures(emit, { now, rules = GESTURES } = {}) {
  let press = null; // { id, device, x0, y0, x, y, t0, moved, long, due }
  const slopOf = (device) => rules.slop[device] ?? rules.slop.touch;

  function handle(e) {
    switch (e.type) {
      case 'down':
        if (press) return;
        press = { id: e.id, device: e.device, x0: e.x, y0: e.y, x: e.x, y: e.y, t0: now(), moved: false, long: false, due: false };
        emit({ type: 'press', x: e.x, y: e.y, device: e.device });
        return;
      case 'move':
        if (!press) { emit({ type: 'hover', x: e.x, y: e.y, device: e.device }); return; }
        if (e.id !== press.id) return;
        press.x = e.x;
        press.y = e.y;
        if (Math.hypot(e.x - press.x0, e.y - press.y0) > slopOf(press.device)) press.moved = true;
        emit({ type: 'drag', x: e.x, y: e.y, dx: e.x - press.x0, dy: e.y - press.y0, moved: press.moved, long: press.long, device: press.device });
        return;
      case 'up': {
        if (!press || e.id !== press.id) return;
        const { moved, long, device } = press;
        press = null;
        emit({ type: 'release', x: e.x, y: e.y, tap: !moved && !long, long, moved, device });
        return;
      }
      case 'cancel':
        if (!press || e.id !== press.id) return;
        press = null;
        emit({ type: 'abort', x: e.x, y: e.y, device: e.device });
        return;
      case 'secondary':
        emit({ type: 'secondary', x: e.x, y: e.y, device: e.device });
        return;
      case 'key':
        emit({ type: 'command', name: e.action });
        return;
      default:
    }
  }

  // Every picture: the long press of a finger held still (held long enough
  // at the picture before, still down at this one).
  function update() {
    if (!press || press.long || press.moved || press.device === 'mouse') return;
    if (now() - press.t0 < rules.longPress) return;
    if (!press.due) {
      press.due = true;
      return;
    }
    press.long = true;
    emit({ type: 'longPress', x: press.x, y: press.y, device: press.device });
  }

  return { handle, update, get pressing() { return !!press; } };
}
