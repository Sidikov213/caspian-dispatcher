// Time helpers.
//
// Every timestamp in Chatograph is a "local epoch": the wall-clock time the
// message was sent, encoded as if it were UTC. Exports give us wall-clock time
// (Telegram and WhatsApp write local time without a zone), and all the
// statistics we care about ("what hour do you chat at") are wall-clock
// questions, so we never convert between zones and results do not depend on
// where the analysis runs.

export const SEC = 1000;
export const MIN = 60 * SEC;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

/** Wall-clock parts -> local epoch (ms). Month is 1-based. */
export function localEpoch(y, mo, d, h = 0, mi = 0, s = 0) {
  return Date.UTC(y, mo - 1, d, h, mi, s);
}

/** A real instant (UTC ms) -> local epoch in the viewer's own time zone. */
export function instantToLocalEpoch(ms) {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
}

/** Days since 1970-01-01 for a local epoch. */
export const dayIndex = (t) => Math.floor(t / DAY);

/** Hour of day 0..23. */
export const hourOf = (t) => Math.floor((((t % DAY) + DAY) % DAY) / HOUR);

/** Day of week, Monday = 0 … Sunday = 6. (1970-01-01 was a Thursday.) */
export const dowOfDay = (day) => (((day + 3) % 7) + 7) % 7;

/** Local epoch -> {y, mo (1-12), d, h, mi, s, dow}. */
export function parts(t) {
  const d = new Date(t);
  return {
    y: d.getUTCFullYear(),
    mo: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    h: d.getUTCHours(),
    mi: d.getUTCMinutes(),
    s: d.getUTCSeconds(),
    dow: (d.getUTCDay() + 6) % 7,
  };
}

/** Month key: months since year 0, so keys are contiguous and sortable. */
export const monthKey = (y, mo) => y * 12 + (mo - 1);
export const monthKeyParts = (key) => ({ y: Math.floor(key / 12), mo: (key % 12) + 1 });

/** Start of the day (local epoch) for a day index. */
export const dayStart = (day) => day * DAY;

/** First and last instant of a calendar year. */
export function yearRange(y) {
  return { from: localEpoch(y, 1, 1), to: localEpoch(y + 1, 1, 1) - 1 };
}
