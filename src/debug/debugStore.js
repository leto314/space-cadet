// DEBUG MODE settings (Profile → Settings → Debug mode). On: the app reads and writes a sandbox profile
// (stats/storage.js) that can be filled with made-up histories (scenarios.js), "today" can be moved to another
// day, and the rankings (which need a server) can be shown. Off: the real data and the real day come back.

import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { activeProfile, setProfile, subscribe as subscribeStats } from "../stats/storage";
import { SCENARIOS } from "./scenarios";

const KEY = "space-cadet:debug:v1";
// (`cardStyle`: the Home training cards, "glass" or "classic"; a developer setting, whatever the debug mode.)
const DEFAULTS = { dayOffset: 0, rankings: true, cardStyle: "glass", generator: { preset: "regular", ...SCENARIOS.regular } };

let state = { ready: false, enabled: false, ...DEFAULTS };
let loading = null;
const listeners = new Set();
const notify = () => listeners.forEach((listener) => listener(state));

async function load() {
  if (state.ready) return state;
  if (!loading) loading = (async () => {
    let saved = {};
    try { saved = JSON.parse((await AsyncStorage.getItem(KEY)) ?? "{}"); } catch {}
    state = { ...DEFAULTS, ...saved, generator: { ...DEFAULTS.generator, ...saved.generator }, enabled: (await activeProfile()) === "debug", ready: true };
    notify();
    return state;
  })();
  return loading;
}
async function persist() {
  const { ready, enabled, ...saved } = state; // eslint-disable-line no-unused-vars
  await AsyncStorage.setItem(KEY, JSON.stringify(saved));
}

export function debugState() { return state; }

export async function updateDebug(change) {
  await load();
  state = { ...state, ...change };
  notify();
  await persist();
}

// Turning the debug mode off also brings back the real day (the offset is kept for the next time).
export async function setDebugEnabled(enabled) {
  await load();
  await setProfile(enabled ? "debug" : "real");
  state = { ...state, enabled };
  notify();
}

// The day shift applied to "today" (0 when the debug mode is off).
export const activeDayOffset = (current = state) => (current.enabled ? current.dayOffset : 0);

export function useDebug() {
  const [current, setCurrent] = useState(state);
  useEffect(() => {
    const listener = (next) => setCurrent(next);
    listeners.add(listener);
    void load();
    // The profile can also change from elsewhere (it is stored with the statistics).
    const unsubscribe = subscribeStats(() => { void activeProfile().then((profile) => { if ((profile === "debug") !== state.enabled) { state = { ...state, enabled: profile === "debug" }; notify(); } }); });
    return () => { listeners.delete(listener); unsubscribe(); };
  }, []);
  return current;
}
