// What Home and Statistics show (src/stats/summary.js), the day arithmetic behind it (src/stats/days.js) and the
// debug mode's made-up histories (src/debug/scenarios.js). Plain Node, nothing to install.
//   npm run test:stats

import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { addDays, dayFromKey, firstOfMonth, mondayOf, weekdayIndex } from "../../src/stats/days.js";
import { COMPETENCES, missionPoints, trainingPoints } from "../../src/stats/formulas.js";
import { cadetDay, competencePoint } from "../../src/stats/records.js";
import { ACTIVITY_WEEKS, activityLevel, formatPlayed, statsSummary, streakOf } from "../../src/stats/summary.js";
import { generateHistory, rankingFor, SCENARIOS } from "../../src/debug/scenarios.js";

const TODAY = "2026-12-03"; // a Thursday
const empty = () => ({ sessions: [], missions: [], competences: [], cadetDays: [] });
// A day of training: every competence (or the given ones) at `score`, and its cadet points.
function playDay(data, dayKey, score = 600, competences = COMPETENCES) {
  for (const competence of competences) data.competences.push(competencePoint({ competence, dayKey, score, days: 1, todayScore: score, tier: "standard" }));
  data.cadetDays.push(cadetDay({ dayKey, trainingPoints: trainingPoints(competences.map(() => ({ score, tier: "standard" }))) }));
  return data;
}

describe("Days", () => {
  test("weeks start on Monday", () => {
    assert.equal(weekdayIndex("2026-11-30"), 0);
    assert.equal(weekdayIndex(TODAY), 3);
    assert.equal(weekdayIndex("2026-12-06"), 6);
    assert.equal(mondayOf(TODAY), "2026-11-30");
  });
  test("adding days crosses months and years", () => {
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(addDays("2026-03-01", -1), "2026-02-28");
    assert.equal(addDays("2026-03-29", 1), "2026-03-30"); // the clocks change that night in France: no effect on days
    assert.equal(firstOfMonth(TODAY), "2026-12-01");
  });
  test("a day key gives the same shape as missionDay", () => {
    assert.deepEqual(dayFromKey("2026-01-09"), { key: "2026-01-09", year: 2026, month: 0, day: 9 });
  });
});

describe("Summary - a new cadet", () => {
  const summary = statsSummary(empty(), TODAY);
  test("everything is at zero and the radar is empty", () => {
    assert.equal(summary.cadetScore, 0);
    assert.equal(summary.streak, 0);
    assert.deepEqual(summary.todayDone, []);
    assert.equal(summary.radar.week.current, null);
    assert.equal(summary.weekTotal, 0);
    assert.equal(summary.totals.missions, 0);
  });
  test("missing data is tolerated", () => {
    assert.equal(statsSummary(null, TODAY).cadetScore, 0);
    assert.equal(statsSummary({ sessions: [] }, TODAY).streak, 0);
  });
});

describe("Summary - streak", () => {
  test("a day not played yet today does not break the streak", () => {
    const days = new Set(["2026-12-01", "2026-12-02"]);
    assert.equal(streakOf(days, TODAY), 2);
    days.add(TODAY);
    assert.equal(streakOf(days, TODAY), 3);
  });
  test("a missed day breaks it", () => {
    assert.equal(streakOf(new Set(["2026-12-01", TODAY]), TODAY), 1);
    assert.equal(streakOf(new Set(["2026-12-01"]), TODAY), 0);
  });
  test("Mission Mode and Full Clearance never count as played", () => {
    const data = empty();
    data.missions.push({ source: "mode", dayKey: TODAY, flownMs: 1000 });
    assert.equal(statsSummary(data, TODAY).streak, 0);
  });
});

describe("Summary - today, the week and the cadet score", () => {
  const data = playDay(playDay(playDay(empty(), "2026-11-29", 900), "2026-12-01", 500), TODAY, 700, ["spatial", "logic"]);
  data.cadetDays[1] = cadetDay({ dayKey: "2026-12-01", trainingPoints: data.cadetDays[1].trainingPoints, missionPoints: missionPoints(800, "regular") });
  const summary = statsSummary(data, TODAY);
  test("today's dots are the competences trained today", () => assert.deepEqual(summary.todayDone, ["spatial", "logic"]));
  test("the week runs Monday to Sunday, with today and the days to come marked", () => {
    assert.deepEqual(summary.week.map((day) => day.dayKey), ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    assert.deepEqual(summary.week.map((day) => day.today), [false, false, false, true, false, false, false]);
    assert.deepEqual(summary.week.map((day) => day.future), [false, false, false, false, true, true, true]);
    assert.deepEqual(summary.week.map((day) => day.played), [false, true, false, true, false, false, false]);
  });
  test("a day's bar is its cadet points; last week's Sunday is not in this week", () => {
    assert.equal(summary.week[1].points, 500 + 800);
    assert.equal(summary.weekTotal, 1300 + Math.round((700 * 2) / 6));
  });
  test("the cadet score adds up every day", () => assert.equal(summary.cadetScore, data.cadetDays.reduce((sum, day) => sum + day.total, 0)));
});

describe("Summary - radar", () => {
  const data = playDay(playDay(empty(), "2026-11-20", 400), "2026-12-02", 800, ["memory"]);
  const summary = statsSummary(data, TODAY);
  test("the current radar is each competence's latest score", () => {
    assert.equal(summary.radar.week.current.memory, 800);
    assert.equal(summary.radar.week.current.spatial, 400);
  });
  test("the week compares with the end of last week, the month with the end of last month", () => {
    assert.equal(summary.radar.week.previous.memory, 400);
    assert.equal(summary.radar.month.previous.memory, 400);
    assert.equal(summary.radar.all.previous, null);
  });
  test("no earlier period when nothing was trained before it", () => {
    const fresh = statsSummary(playDay(empty(), "2026-12-01"), TODAY);
    assert.equal(fresh.radar.week.previous, null);
    assert.equal(fresh.radar.month.previous, null);
  });
  test("a competence never trained shows 0", () => assert.equal(statsSummary(playDay(empty(), TODAY, 600, ["logic"]), TODAY).radar.all.current.attention, 0));
});

describe("Summary - activity and totals", () => {
  const data = playDay(empty(), TODAY, 1000);
  data.sessions.push({ durationMs: 90 * 60000 }, { durationMs: 20 * 60000 });
  data.missions.push({ source: "daily", dayKey: TODAY, flownMs: 10 * 60000 });
  const summary = statsSummary(data, TODAY);
  test(`the grid is ${ACTIVITY_WEEKS} weeks of 7 days, ending with this week`, () => {
    assert.equal(summary.activity.length, ACTIVITY_WEEKS);
    assert.ok(summary.activity.every((week) => week.length === 7));
    assert.deepEqual(summary.activity.at(-1), [0, 0, 0, 3, -1, -1, -1]);
  });
  test("shades grow with the day's points, and a played day is never blank", () => {
    assert.deepEqual([0, 0, 499, 500, 1000, 1600, 2200].map((points, index) => activityLevel(points, index > 0)), [0, 1, 1, 2, 3, 4, 4]);
  });
  test("played time counts games and missions", () => {
    assert.equal(summary.totals.playedMs, 120 * 60000);
    assert.equal(formatPlayed(summary.totals.playedMs), "2 h 00");
    assert.equal(formatPlayed(35 * 60000), "35 min");
  });
});

describe("Debug mode - made-up histories", () => {
  for (const [key, scenario] of Object.entries(SCENARIOS)) {
    test(`${scenario.label}: the streak, today and the scores are the ones asked for`, () => {
      const data = generateHistory({ ...scenario, todayKey: TODAY, seed: 7 });
      const summary = statsSummary(data, TODAY);
      const expected = scenario.todayDone.length || scenario.todayMission ? Math.max(1, scenario.streak) : scenario.streak;
      assert.equal(summary.streak, expected, `${key}: streak`);
      assert.deepEqual(summary.todayDone, COMPETENCES.filter((competence) => scenario.todayDone.includes(competence)));
      assert.equal(summary.todayMission, scenario.todayMission);
      assert.ok(data.competences.every((point) => point.score >= 0 && point.score <= 1000 && point.todayScore >= 0 && point.todayScore <= 1000));
      assert.ok(data.cadetDays.every((day) => day.dayKey <= TODAY));
      assert.equal(summary.cadetScore, data.cadetDays.reduce((sum, day) => sum + day.trainingPoints + day.missionPoints, 0));
      if (!scenario.missions && !scenario.todayMission) assert.equal(data.missions.length, 0);
    });
  }
  test("the same settings give the same history; another seed gives another one", () => {
    const options = { ...SCENARIOS.regular, todayKey: TODAY };
    assert.deepEqual(generateHistory({ ...options, seed: 3 }).cadetDays, generateHistory({ ...options, seed: 3 }).cadetDays);
    assert.notDeepEqual(generateHistory({ ...options, seed: 3 }).cadetDays, generateHistory({ ...options, seed: 4 }).cadetDays);
  });
  test("the history reaches back far enough for the streak", () => {
    const data = generateHistory({ ...SCENARIOS.champion, days: 10, streak: 40, todayKey: TODAY });
    assert.equal(statsSummary(data, TODAY).streak, 40);
  });
  test("a new cadet has no history at all", () => assert.deepEqual(generateHistory({ ...SCENARIOS.newCadet, todayKey: TODAY }), empty()));
  test("the daily game screens can be given their own game per day", () => {
    const data = generateHistory({ ...SCENARIOS.firstWeek, todayKey: TODAY, gameFor: (competence) => `game-${competence}` });
    assert.ok(data.sessions.every((session) => session.gameKey === `game-${session.competence}` && session.source === "daily"));
  });
  test("the higher the level, the better the made-up ranking", () => {
    assert.ok(rankingFor(900) < rankingFor(500));
    assert.ok(rankingFor(0) <= 99 && rankingFor(1000) >= 1);
  });
});
