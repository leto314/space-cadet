// What the screens show, computed from the recorded data (stats/storage.js) and today's day key. Pure JavaScript
// (no React, no storage): Home, Statistics and the debug mode all read the same numbers, and the tests check
// them in plain Node.

import { COMPETENCES } from "./formulas.js";
import { addDays, dayNumber, firstOfMonth, mondayOf, weekdayIndex } from "./days.js";

export const WEEK_LABELS = ["M", "T", "W", "T", "F", "S", "S"];
export const ACTIVITY_WEEKS = 30;
// A day's cadet points → its shade in the activity grid (1 to 4; 0 = not played). A full standard day of
// training is 1000, plus up to 1000 for the regular mission.
const ACTIVITY_STEPS = [500, 1000, 1600];

const empty = () => ({ sessions: [], missions: [], competences: [], cadetDays: [] });

// The days that count as played: at least one daily game or the daily mission (Full Clearance and Mission Mode
// never count, like for the scores).
export function playedDays(data) {
  const days = new Set();
  for (const point of data.competences) days.add(point.dayKey);
  for (const day of data.cadetDays) days.add(day.dayKey);
  for (const mission of data.missions) if (mission.source === "daily" && mission.dayKey) days.add(mission.dayKey);
  return days;
}

// Consecutive played days ending today; a day not played yet today does not break it (it still runs from
// yesterday until midnight).
export function streakOf(days, todayKey) {
  let cursor = days.has(todayKey) ? todayKey : addDays(todayKey, -1);
  let count = 0;
  while (days.has(cursor)) { count += 1; cursor = addDays(cursor, -1); }
  return count;
}

// A competence's score as it stood at the end of a day (the last point on or before it), or null if it had not
// been trained yet.
function scoreAt(data, competence, dayKey) {
  let best = null;
  for (const point of data.competences) {
    if (point.competence !== competence || point.dayKey > dayKey) continue;
    if (!best || point.dayKey >= best.dayKey) best = point;
  }
  return best ? best.score : null;
}

// The radar at the end of a day: { [competence]: 0–1000 } (0 for a competence never trained), or null when no
// competence had been trained yet by then.
function radarAt(data, dayKey) {
  const scores = Object.fromEntries(COMPETENCES.map((competence) => [competence, scoreAt(data, competence, dayKey)]));
  if (Object.values(scores).every((score) => score === null)) return null;
  return Object.fromEntries(COMPETENCES.map((competence) => [competence, scores[competence] ?? 0]));
}

const pointsOn = (data, dayKey) => data.cadetDays.find((day) => day.dayKey === dayKey)?.total ?? 0;

export function activityLevel(points, played) {
  if (!played) return 0;
  return 1 + ACTIVITY_STEPS.filter((step) => points >= step).length;
}

// Everything Home and Statistics display. `todayKey` is the Paris day (trusted server time).
export function statsSummary(input, todayKey) {
  const data = { ...empty(), ...(input ?? {}) };
  const days = playedDays(data);
  const streak = streakOf(days, todayKey);
  const cadetScore = data.cadetDays.reduce((sum, day) => sum + day.total, 0);
  const todayDone = COMPETENCES.filter((competence) => data.competences.some((point) => point.competence === competence && point.dayKey === todayKey));
  const todayMission = data.missions.some((mission) => mission.source === "daily" && mission.dayKey === todayKey);

  const monday = mondayOf(todayKey);
  const week = WEEK_LABELS.map((label, index) => {
    const dayKey = addDays(monday, index);
    return { label, dayKey, today: dayKey === todayKey, future: dayKey > todayKey, played: days.has(dayKey), points: pointsOn(data, dayKey) };
  });

  // The radar is the current level; each period compares it with where it stood when the period before ended.
  const now = radarAt(data, todayKey);
  const radar = {
    week: { current: now, previous: radarAt(data, addDays(monday, -1)) },
    month: { current: now, previous: radarAt(data, addDays(firstOfMonth(todayKey), -1)) },
    all: { current: now, previous: null },
  };

  // The activity grid: one column per week (oldest first, the current week last), Monday to Sunday.
  const firstMonday = addDays(monday, -7 * (ACTIVITY_WEEKS - 1));
  const activity = Array.from({ length: ACTIVITY_WEEKS }, (_, week) => Array.from({ length: 7 }, (__, row) => {
    const dayKey = addDays(firstMonday, week * 7 + row);
    if (dayKey > todayKey) return -1;
    return activityLevel(pointsOn(data, dayKey), days.has(dayKey));
  }));

  const playedMs = data.sessions.reduce((sum, session) => sum + (session.durationMs ?? 0), 0) + data.missions.reduce((sum, mission) => sum + (mission.flownMs ?? 0), 0);
  const firstDay = days.size ? [...days].sort()[0] : null;

  return {
    todayKey, cadetScore, streak, todayDone, todayMission,
    todayPoints: pointsOn(data, todayKey),
    week, weekTotal: week.reduce((sum, day) => sum + day.points, 0),
    radar, activity,
    totals: { missions: data.missions.length, playedMs, daysPlayed: days.size, sinceDays: firstDay ? dayNumber(todayKey) - dayNumber(firstDay) + 1 : 0 },
    weekdayIndex: weekdayIndex(todayKey),
  };
}

// "18 h 40", "35 min", "0 min".
export function formatPlayed(ms) {
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}
