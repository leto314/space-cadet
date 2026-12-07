// The statistics as the screens show them, kept up to date: every record saved (a daily game, a mission), a
// debug history generated or the profile switched re-renders the screens that use this hook.

import { useEffect, useMemo, useState } from "react";

import { activeDayOffset, useDebug } from "../debug/debugStore";
import { rankingFor } from "../debug/scenarios";
import { missionDay } from "../utils/random";
import { useTrustedDay } from "../utils/useTrustedDay";
import { addDays } from "./days";
import { COMPETENCES } from "./formulas";
import { allData, subscribe } from "./storage";
import { statsSummary } from "./summary";

// Returns { summary (null until loaded), rankings, debug }. `rankings` is { overall, [competence] } as "top N %",
// or null: real rankings need the server (only the debug mode makes some up, from the levels).
export function useStats() {
  const debug = useDebug();
  const { day } = useTrustedDay();
  // Until server time answers, the phone's day stands in: it only affects what is displayed, never the content.
  const todayKey = day?.key ?? addDays(missionDay(Date.now()).key, activeDayOffset(debug));
  const [data, setData] = useState(null);

  useEffect(() => {
    let alive = true;
    const refresh = () => { void allData().then((next) => { if (alive) setData({ ...next }); }); };
    refresh();
    const unsubscribe = subscribe(refresh);
    return () => { alive = false; unsubscribe(); };
  }, []);

  const summary = useMemo(() => (data ? statsSummary(data, todayKey) : null), [data, todayKey]);
  const rankings = useMemo(() => {
    const radar = summary?.radar.all.current;
    if (!debug.enabled || !debug.rankings || !radar) return null;
    const average = COMPETENCES.reduce((sum, competence) => sum + radar[competence], 0) / COMPETENCES.length;
    return { overall: rankingFor(average), ...Object.fromEntries(COMPETENCES.map((competence) => [competence, rankingFor(radar[competence])])) };
  }, [summary, debug.enabled, debug.rankings]);

  return { summary, rankings, debug };
}
