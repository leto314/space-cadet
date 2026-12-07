// DEBUG MODE: builds a made-up history of play (the same records a real cadet produces, stats/records.js), so
// Home and Statistics can be seen in any situation: a new cadet, a long streak, a broken one, a strong or a weak
// profile... Pure JavaScript (no React, no storage), seeded: the same settings always give the same history.

import { COMPETENCES, missionPoints, trainingPoints, updateCompetence } from "../stats/formulas.js";
import { cadetDay, competencePoint, missionRecord, sessionRecord } from "../stats/records.js";
import { addDays } from "../stats/days.js";
import { createRandom, hashString, randomTools } from "../utils/random.js";

export const TRENDS = ["improving", "stable", "declining"];
const TREND_START = { improving: -220, stable: 0, declining: 160 };
const NOISE = 110;
const MISSION_CHANCE = 0.7;
const FULL_DAY_CHANCE = 0.8;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const levelsAt = (level) => Object.fromEntries(COMPETENCES.map((competence) => [competence, level]));

// Ready-made situations. `days`: how far back the history goes (today excluded); `streak`: played days in a row
// ending today (or yesterday when nothing is played today); `regularity`: the share of the other days played.
export const SCENARIOS = {
  newCadet: { label: "New cadet", days: 0, streak: 0, regularity: 0, trend: "stable", levels: levelsAt(500), missions: false, todayDone: [], todayMission: false },
  firstWeek: { label: "First week", days: 6, streak: 6, regularity: 1, trend: "improving", levels: levelsAt(480), missions: true, todayDone: ["spatial", "attention", "memory"], todayMission: false },
  regular: { label: "Regular", days: 90, streak: 12, regularity: 0.8, trend: "improving", levels: { spatial: 640, attention: 720, memory: 560, mentalMath: 600, logic: 680, multitasking: 520 }, missions: true, todayDone: [...COMPETENCES], todayMission: true },
  irregular: { label: "Irregular", days: 60, streak: 1, regularity: 0.35, trend: "stable", levels: { spatial: 420, attention: 560, memory: 480, mentalMath: 380, logic: 520, multitasking: 450 }, missions: true, todayDone: ["logic", "memory"], todayMission: false },
  champion: { label: "Champion", days: 180, streak: 60, regularity: 0.97, trend: "improving", levels: { spatial: 930, attention: 900, memory: 880, mentalMath: 950, logic: 910, multitasking: 870 }, missions: true, todayDone: [...COMPETENCES], todayMission: true },
  lapsed: { label: "Streak lost", days: 40, streak: 0, regularity: 0.85, trend: "declining", levels: levelsAt(600), missions: true, todayDone: [], todayMission: false },
  lopsided: { label: "Lopsided", days: 45, streak: 8, regularity: 0.9, trend: "stable", levels: { spatial: 950, attention: 200, memory: 850, mentalMath: 150, logic: 900, multitasking: 250 }, missions: false, todayDone: ["spatial", "logic"], todayMission: false },
};

// `options`: { todayKey, days, streak, regularity, trend, levels, missions, todayDone, todayMission, seed,
// gameFor(competence, dayKey) → gameKey (optional: lets the daily game screens show their own past results) }.
// Returns { sessions, missions, competences, cadetDays }, oldest first.
export function generateHistory(options) {
  const { todayKey, days = 0, streak = 0, regularity = 0.8, trend = "stable", levels = levelsAt(500), missions = true, todayDone = [], todayMission = false, seed = 1, gameFor } = options;
  const rnd = randomTools(createRandom(hashString(`debug-history:${seed}:${todayKey}`)));
  const data = { sessions: [], missions: [], competences: [], cadetDays: [] };
  const states = Object.fromEntries(COMPETENCES.map((competence) => [competence, { score: 0, days: 0 }]));
  // The streak ends today when something is played today, else yesterday; the day just before it is a rest day.
  // (`back` counts the days before today.)
  const playsToday = todayDone.length > 0 || todayMission;
  const first = playsToday ? 0 : 1;
  const length = playsToday ? Math.max(1, streak) : streak;
  const restDay = first + length;
  // The history always reaches back far enough to hold the whole streak.
  const span = Math.max(days, restDay - 1);

  for (let back = span; back >= 0; back -= 1) {
    const dayKey = addDays(todayKey, -back);
    const today = back === 0;
    const inStreak = back >= first && back < restDay;
    let competences;
    let flies;
    if (today) { competences = COMPETENCES.filter((competence) => todayDone.includes(competence)); flies = todayMission; }
    else if (inStreak || (back > restDay && rnd.chance(regularity))) {
      competences = rnd.chance(FULL_DAY_CHANCE) ? [...COMPETENCES] : rnd.shuffle(COMPETENCES).slice(0, rnd.int(2, 5));
      flies = missions && rnd.chance(MISSION_CHANCE);
    } else continue;
    if (!competences.length && !flies) continue;

    // The day's level: the target level, shifted at the start of the history by the trend, plus some noise.
    const progress = span ? 1 - back / span : 1;
    const shift = TREND_START[trend] ?? 0;
    const noon = Date.parse(`${dayKey}T12:00:00Z`);
    const games = [];
    competences.forEach((competence, index) => {
      const target = (levels[competence] ?? 500) + shift * (1 - progress);
      const score = Math.round(clamp(target + rnd.float(-NOISE, NOISE), 0, 1000));
      const next = updateCompetence(states[competence], score, "standard");
      states[competence] = next;
      data.competences.push(competencePoint({ competence, dayKey, score: next.score, days: next.days, todayScore: score, tier: "standard" }));
      const startedAt = noon + index * 180000;
      data.sessions.push({ ...sessionRecord({ source: "daily", dayKey, gameKey: gameFor?.(competence, dayKey) ?? `debug-${competence}`, competence, tier: "standard", startedAt, endedAt: startedAt + rnd.int(80, 150) * 1000, score, metrics: { debug: "generated" } }), playerId: "debug" });
      games.push({ score, tier: "standard" });
    });
    let flown = 0;
    if (flies) {
      const format = rnd.chance(0.6) ? "regular" : "short";
      const average = COMPETENCES.reduce((sum, competence) => sum + (levels[competence] ?? 500), 0) / COMPETENCES.length;
      const score = Math.round(clamp(average + shift * (1 - progress) + rnd.float(-140, 120), 0, 1000));
      const startedAt = noon + 3600000;
      const durationMs = format === "regular" ? 330000 : 150000;
      data.missions.push({ ...missionRecord({ source: "daily", dayKey, format, seed: rnd.int(1, 1e9), moduleIds: [], durationMs, progressive: true, startedAt, endedAt: startedAt + durationMs, score, modules: [] }), playerId: "debug" });
      flown = missionPoints(score, format);
    }
    data.cadetDays.push(cadetDay({ dayKey, trainingPoints: trainingPoints(games), missionPoints: flown }));
  }
  return data;
}

// A made-up ranking for the debug mode: the higher the level, the better the place ("Top 12%").
export const rankingFor = (level) => clamp(Math.round(100 - level / 10.5), 1, 99);
