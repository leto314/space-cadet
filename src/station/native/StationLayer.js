// The one view of the Space Station in the app (App.js), in two parts:
//   <StationLayer>  the GL view, the whole screen, BEHIND the pages: Home is see-through, its cadet score and
//                   planet name are written over the island's sky (no window, no edge); the other pages cover it.
//                   It follows the page swipes. On the Base page the pages fade out and the camera moves: nothing
//                   reloads.
//   <StationTouch>  an invisible layer ABOVE the pages, where the island is (Home) or everywhere (Base), taking
//                   its touches: on Home a drag that starts on the island turns it a little, a quick flick in a
//                   direction goes on to the pages (FLICK), a tap opens the Base page; on the Base page the touches
//                   go to the game (tap, long press to move a building, drag to turn), two fingers move the
//                   view (the zoom is the page's button: three levels, ZOOM_LEVELS), the island never more than
//                   FRAMING.room off the edges of what the screen shows. As on a map: past the island's room the
//                   view gives way less and less (a rubber band) and comes back when let go; let go while
//                   moving, it glides on and slows down.
// The GL view has the screen's own pixels (3x on most iPhones: the island seen whole is sharp); the picture in it
// is drawn at 2x when zoomed in (stationStore PHONE_QUALITY), 30 pictures a second when nothing moves, up to 60
// otherwise, none when hidden.

import { useEffect, useRef } from "react";
import { StyleSheet } from "react-native";
import { GLView } from "expo-gl";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { FRAMING, startStation, station, useStationValue } from "./stationStore";

// A flick: the finger covers its first FLICK.distance points faster than FLICK.speed points per millisecond.
export const FLICK = { distance: 12, speed: 0.55, maxMs: 220 };
const TAP = { distance: 10, ms: 350 };
export const EXPAND_MS = 480;
// How far past the island's room the view can be pulled (a share of the frame's width), how long a glide lasts
// (its speed falls by e every `glideMs`), the slowest glide (frame pixels per millisecond).
const FEEL = { rubber: 0.07, glideMs: 300, minGlide: 0.12 };
const band = (v, limit) => limit * Math.tanh(v / limit);

// GL size (points): the screen's (its drawing buffer at the screen's own pixel ratio); `scale`: frame pixels per
// screen point. (It used to be drawn smaller, at 2x, and scaled up: the island seen whole looked soft.)
function geometry(frame) {
  const scale = 1;
  return { scale, gl: { width: Math.round(frame.width * scale), height: Math.round(frame.height * scale) } };
}

// `expand`: a shared value App gives, 0 on Home, 1 on the Base page (it fades the pages out too).
// `slot` { y, height }: the island's room on Home, in window points. `visible` { top, bottom }: on the Base page,
// the part of the screen between the top bar and the sheet.
export function StationLayer({ frame, mode, active, slot, visible, pageProgress, expand }) {
  const phase = useStationValue((s) => s.phase);
  const { scale, gl } = geometry(frame);
  const shown = useSharedValue(0);

  // --- Framing (FRAMING in stationStore.js): where the island's middle goes, from its real outline ---
  const homeView = () => station.viewFor({ x: gl.width / 2, y: (slot.y + FRAMING.home.islandAt * slot.height) * scale }, FRAMING.home.zoom);
  const baseView = () => station.viewFor({ x: gl.width / 2, y: ((visible.top + visible.bottom) / 2) * scale }, FRAMING.base.zoom);
  useEffect(() => {
    station.setFramers({ home: homeView, base: baseView });
    station.setVisible(mode === "base"
      ? { left: 0, right: gl.width, top: visible.top * scale, bottom: visible.bottom * scale }
      : { left: 0, right: gl.width, top: slot.y * scale, bottom: (slot.y + slot.height) * scale });
  });

  // --- Mode: the pages fade, the camera moves ---
  useEffect(() => {
    const base = mode === "base";
    expand.value = withTiming(base ? 1 : 0, { duration: EXPAND_MS, easing: Easing.out(Easing.cubic) });
    if (phase === "ready") void station.reframe(base ? "base" : "home", EXPAND_MS);
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  // In Base, the island keeps to the part of the screen the sheet leaves free (unless the player zoomed in).
  useEffect(() => {
    if (mode === "base" && station.isFramed()) void station.reframe("base", 380);
  }, [visible.top, visible.bottom]); // eslint-disable-line react-hooks/exhaustive-deps

  // (Not drawn at all while hidden: another page, a sheet or the settings over it. The GL view stays mounted.)
  useEffect(() => { station.setActive(active); }, [active]);
  // Ready: framed first, then shown.
  useEffect(() => {
    if (phase !== "ready") return;
    station.setView(mode === "base" ? baseView() : homeView());
    shown.value = withTiming(1, { duration: 600 });
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const style = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateX: (1 - pageProgress.value) * frame.width * (1 - expand.value) }],
  }));
  return <Animated.View pointerEvents="none" style={[styles.layer, { width: frame.width, height: frame.height }, style]}>
    <GLView pointerEvents="none" style={{ position: "absolute", width: gl.width, height: gl.height, left: (frame.width - gl.width) / 2, top: (frame.height - gl.height) / 2, transform: [{ scale: 1 / scale }] }}
      onContextCreate={(context) => { void startStation(context, { frame: gl, active }); }} />
  </Animated.View>;
}

export function StationTouch({ frame, mode, hidden = false, slot, pageProgress, expand, onTap, onFlickPage, onFlickScroll }) {
  const { scale, gl } = geometry(frame);
  const touch = useRef(null);
  const glide = useRef(null);
  useEffect(() => () => cancelAnimationFrame(glide.current), []);

  // On Home: the island's room; on the Base page: the whole screen.
  const style = useAnimatedStyle(() => {
    const e = expand.value;
    return {
      top: slot.y * (1 - e),
      height: slot.height + (frame.height - slot.height) * e,
      transform: [{ translateX: (1 - pageProgress.value) * frame.width * (1 - e) }],
    };
  });

  const now = () => performance.now();
  const points = (event) => event.nativeEvent.touches?.length ? event.nativeEvent.touches : [event.nativeEvent];
  // Frame pixels of a touch: on Base the layer is the screen, so the touch's own position is the frame's.
  const frameAt = (event) => ({ x: event.nativeEvent.locationX * scale, y: event.nativeEvent.locationY * scale });

  function grant(event) {
    cancelAnimationFrame(glide.current);
    const { pageX, pageY, locationX, locationY, identifier } = event.nativeEvent;
    touch.current = { t0: now(), x0: pageX, y0: pageY, origin: { x: pageX - locationX, y: pageY - locationY }, state: "pending", id: identifier ?? 0, pinch: null };
    station.boost(1200);
    if (mode === "base") station.emit({ type: "down", id: touch.current.id, ...frameAt(event) });
  }

  function move(event) {
    const t = touch.current;
    if (!t) return;
    const list = points(event);
    if (mode === "base") {
      if (list.length >= 2) return pinch(list);
      if (t.pinch) { settle(t.pinch); return; } // (after a pinch, the finger left on the screen does nothing until lifted)
      station.emit({ type: "move", id: t.id, ...frameAt(event) });
      return;
    }
    const { pageX, pageY } = event.nativeEvent;
    const dx = pageX - t.x0;
    const dy = pageY - t.y0;
    const distance = Math.hypot(dx, dy);
    if (t.state === "pending" && distance > FLICK.distance) {
      const ms = Math.max(1, now() - t.t0);
      if (distance / ms > FLICK.speed && ms < FLICK.maxMs) {
        t.state = "flick";
        if (Math.abs(dx) > Math.abs(dy) * 1.2) onFlickPage?.(dx < 0 ? 1 : -1);
        else onFlickScroll?.(-dy * 3);
      } else {
        t.state = "turn";
        station.drag.start();
      }
    }
    if (t.state === "turn") station.drag.move(dx * scale, dy * scale);
  }

  const centre = { x: gl.width / 2, y: gl.height / 2 };
  // `view` kept within the island's room, past it only as far as the rubber band lets it.
  function held(view) {
    const kept = station.clampView(view);
    const r = FEEL.rubber * gl.width;
    return { zoom: view.zoom, x: kept.x + band(view.x - kept.x, r), y: kept.y + band(view.y - kept.y, r) };
  }

  function pinch(list) {
    const t = touch.current;
    const at = (p) => ({ x: (p.pageX - t.origin.x) * scale, y: (p.pageY - t.origin.y) * scale });
    const a = at(list[0]);
    const b = at(list[1]);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const now = performance.now();
    if (!t.pinch || t.pinch.done) {
      // The game lets go of the finger it had.
      if (!t.pinch) station.emit({ type: "cancel", id: t.id, x: a.x, y: a.y });
      cancelAnimationFrame(glide.current);
      const v = station.getView();
      t.pinch = { zoom: v.zoom, q: { x: (mid.x - centre.x - v.x) / v.zoom, y: (mid.y - centre.y - v.y) / v.zoom }, mid, at: now, speed: { x: 0, y: 0 }, done: false };
    }
    const p = t.pinch;
    // The fingers' speed (frame pixels per millisecond, smoothed): the glide when they let go.
    const dt = Math.max(1, now - p.at);
    p.speed = { x: p.speed.x * 0.6 + ((mid.x - p.mid.x) / dt) * 0.4, y: p.speed.y * 0.6 + ((mid.y - p.mid.y) / dt) * 0.4 };
    p.mid = mid;
    p.at = now;
    // (The zoom stays: only the button changes it.)
    const zoom = p.zoom;
    // The point of the island under the fingers stays under them, the island kept in sight (stationStore clampView).
    station.boost(1200);
    station.adjust(held({ zoom, x: mid.x - centre.x - p.q.x * zoom, y: mid.y - centre.y - p.q.y * zoom }));
  }

  // The fingers let go of the view: back within the island's room, or a glide.
  function settle(p) {
    if (p.done) return;
    p.done = true;
    const v = station.getView();
    const zoom = v.zoom;
    const stale = performance.now() - p.at > 90; // (the fingers had stopped)
    const speed = stale ? { x: 0, y: 0 } : p.speed;
    if (Math.hypot(speed.x, speed.y) < FEEL.minGlide) return backInside(v);
    let last = performance.now();
    let view = { ...v };
    const step = () => {
      const now = performance.now();
      const dt = Math.min(48, now - last);
      last = now;
      view = { zoom, x: view.x + speed.x * dt, y: view.y + speed.y * dt };
      const kept = station.clampView(view);
      // (Past the room: it slows down much faster, as against a rubber band.)
      const out = Math.abs(view.x - kept.x) > 0.5 || Math.abs(view.y - kept.y) > 0.5;
      const k = Math.exp(-dt / (out ? FEEL.glideMs / 5 : FEEL.glideMs));
      speed.x *= k;
      speed.y *= k;
      view = held(view);
      station.adjust(view);
      if (Math.hypot(speed.x, speed.y) > 0.02) glide.current = requestAnimationFrame(step);
      else backInside(view);
    };
    glide.current = requestAnimationFrame(step);
  }
  function backInside(view) {
    const kept = station.clampView(view);
    if (Math.abs(kept.x - view.x) > 0.5 || Math.abs(kept.y - view.y) > 0.5) {
      void station.animateView(kept, 320).then(() => station.adjust(kept));
    }
  }

  function release(event, cancelled = false) {
    const t = touch.current;
    touch.current = null;
    if (!t) return;
    if (mode === "base") {
      if (!t.pinch) station.emit({ type: cancelled ? "cancel" : "up", id: t.id, ...frameAt(event) });
      else settle(t.pinch);
      return;
    }
    if (t.state === "turn") station.drag.end();
    else if (t.state === "pending" && !cancelled) {
      const { pageX, pageY } = event.nativeEvent;
      if (Math.hypot(pageX - t.x0, pageY - t.y0) < TAP.distance && now() - t.t0 < TAP.ms) onTap?.();
    }
  }

  return <Animated.View pointerEvents={hidden ? "none" : "auto"} style={[styles.touch, { width: frame.width }, style]}
    onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
    onResponderGrant={grant} onResponderMove={move} onResponderRelease={(event) => release(event)} onResponderTerminate={(event) => release(event, true)} />;
}

const styles = StyleSheet.create({
  // (Under the pages, zIndex 0; the touch layer above them, 2. No background of its own: the app's is black.)
  layer: { position: "absolute", left: 0, top: 0, zIndex: 0 },
  touch: { position: "absolute", left: 0, zIndex: 2 },
});
