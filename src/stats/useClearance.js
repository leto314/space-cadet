// Full Clearance progress: every free session is recorded (stats/records.js, source "clearance") and the game's
// setup screen draws the last results on its performance curve. Free sessions never move the radar or the cadet
// score; they only count in the time played.

import { useEffect, useRef, useState } from "react";

import { EXERCISES } from "../data/exercises";
import { activeDayOffset, debugState } from "../debug/debugStore";
import { missionDay } from "../utils/random";
import { trustedNow } from "../utils/trustedTime";
import { addDays } from "./days";
import { sessionRecord } from "./records";
import { saveSession, sessionsOf, subscribe } from "./storage";

export const CLEARANCE_HISTORY_LENGTH = 14;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// The day a free session is filed under: server time when known, else the phone's (it only files the record).
const today = () => addDays(missionDay(trustedNow() ?? Date.now()).key, activeDayOffset(debugState()));

// The last free scores of a game (0–1000, oldest first), kept up to date.
export function useClearanceHistory(gameKey) {
  const [history, setHistory] = useState([]);
  useEffect(() => {
    let alive = true;
    const refresh = () => { void sessionsOf(gameKey, "clearance").then((sessions) => { if (alive) setHistory(sessions.filter((session) => Number.isFinite(session.score)).slice(-CLEARANCE_HISTORY_LENGTH).map((session) => session.score)); }); };
    refresh();
    const unsubscribe = subscribe(refresh);
    return () => { alive = false; unsubscribe(); };
  }, [gameKey]);
  return history;
}

// Records a free session once, when the game reaches its summary, and returns the history for the setup screen.
//   enabled   false in the daily version (the daily screen records its own sessions)
//   idle      true on the setup and "tap to begin" screens: the session's time starts when it turns false
//   done      true on the summary screen
//   result    () => ({ score: 0–1000, metrics, settings, seed? }), read when `done` turns true; a null score
//             (nothing played) is not recorded
export function useClearanceRecord(gameKey, { enabled = true, idle, done, result }) {
  const history = useClearanceHistory(gameKey);
  const startedAt = useRef(null);
  const recorded = useRef(false);
  const latest = useRef(result);
  latest.current = result;

  useEffect(() => {
    if (idle) startedAt.current = null;
    else if (!done && startedAt.current === null) startedAt.current = Date.now();
  }, [idle, done]);

  useEffect(() => {
    if (!done) { recorded.current = false; return; }
    if (!enabled || recorded.current) return;
    recorded.current = true;
    const outcome = latest.current?.();
    const endedAt = Date.now();
    const begun = startedAt.current ?? endedAt;
    startedAt.current = null;
    if (!outcome || !Number.isFinite(outcome.score)) return;
    const competence = EXERCISES.find((exercise) => exercise.key === gameKey)?.category ?? null;
    void saveSession(sessionRecord({ source: "clearance", dayKey: today(), gameKey, competence, seed: outcome.seed ?? null, settings: outcome.settings ?? {}, startedAt: begun, endedAt, score: Math.round(clamp(outcome.score, 0, 1000)), metrics: outcome.metrics ?? {} }));
  }, [done, enabled, gameKey]);

  return history;
}
