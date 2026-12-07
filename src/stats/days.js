// Day keys ("YYYY-MM-DD", the Paris day of utils/random.js `missionDay`) as plain numbers, so the statistics can
// count days, weeks and months without touching the phone's clock. Pure JavaScript: loadable in plain Node.

const DAY_MS = 86400000;

// Days since 1970-01-01 (a key is a calendar day: its UTC midnight is used, whatever the time zone).
export const dayNumber = (dayKey) => Math.round(Date.parse(`${dayKey}T00:00:00Z`) / DAY_MS);
export const dayKeyOf = (number) => new Date(number * DAY_MS).toISOString().slice(0, 10);
export const addDays = (dayKey, count) => dayKeyOf(dayNumber(dayKey) + count);

// 0 for Monday … 6 for Sunday.
export const weekdayIndex = (dayKey) => (new Date(dayNumber(dayKey) * DAY_MS).getUTCDay() + 6) % 7;
export const mondayOf = (dayKey) => addDays(dayKey, -weekdayIndex(dayKey));
export const firstOfMonth = (dayKey) => `${dayKey.slice(0, 7)}-01`;

// The same shape as `missionDay`: { key, year, month (0–11), day }.
export function dayFromKey(dayKey) {
  const [year, month, day] = dayKey.split("-").map(Number);
  return { key: dayKey, year, month: month - 1, day };
}
