import { useEffect, useMemo, useState } from "react";

import { activeDayOffset, useDebug } from "../debug/debugStore";
import { addDays, dayFromKey } from "../stats/days";
import { missionDay } from "./random";
import { syncTrustedTime, trustedNow } from "./trustedTime";

// Today's Paris day from server time (never the phone's clock). Development builds fall back to the device clock
// so the web preview works offline. The debug mode can move the day (dayOffset). Returns { day, clockState:
// "syncing" | "verified" | "unverified" | "offline", retry, dayOffset }.
export function useTrustedDay() {
  const dayOffset = activeDayOffset(useDebug());
  // Server time is synced once per app run (trustedTime.js keeps the offset); later screens start from it.
  const [day, setDay] = useState(() => (trustedNow() !== null ? missionDay(trustedNow()) : null));
  const [clockState, setClockState] = useState(() => (trustedNow() !== null ? "verified" : "syncing"));

  async function resolve() {
    setClockState("syncing");
    if (await syncTrustedTime()) { setDay(missionDay(trustedNow())); setClockState("verified"); return; }
    if (__DEV__) { setDay(missionDay(Date.now())); setClockState("unverified"); return; }
    setClockState("offline");
  }
  useEffect(() => { if (trustedNow() === null) void resolve(); }, []);

  const shown = useMemo(() => (day && dayOffset ? dayFromKey(addDays(day.key, dayOffset)) : day), [day, dayOffset]);
  return { day: shown, clockState, retry: resolve, dayOffset };
}
