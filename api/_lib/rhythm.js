// Commit rhythm: the streak and the by-hour curve, from authored commit times.
// Pure functions: timestamps in, numbers out. Days and hours are read on the
// clock in TZ, so a commit at 23:30 local counts for that day, not the next.

export const TZ = "America/Chicago";

const DAY_MS = 86400000;

function parts(date, tz) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", hourCycle: "h23",
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 };
}

// "YYYY-MM-DD" <-> whole days since the epoch, so days can be stepped.
const toNum = (key) => Date.parse(`${key}T00:00:00Z`) / DAY_MS;
const toKey = (num) => new Date(num * DAY_MS).toISOString().slice(0, 10);

// dates: ISO timestamps (one per commit), for the streak and totals.
// hourDates: the ones the hour curve counts (defaults to all of them).
// now: the moment "today" is read at.
export function commitRhythm(dates, now = new Date(), tz = TZ, hourDates = dates) {
  const hours = new Array(24).fill(0);
  const days = new Set();
  const perDay = new Map(); // day -> commits that day
  let commits = 0;
  for (const d of dates) {
    const t = new Date(d);
    if (isNaN(t)) continue;
    const k = toNum(parts(t, tz).day);
    days.add(k);
    perDay.set(k, (perDay.get(k) || 0) + 1);
    commits++;
  }
  // The single biggest commit day; on a tie, the most recent one.
  let busiest = 0, busiestDay = null;
  for (const [k, c] of perDay) {
    if (c > busiest || (c === busiest && k > busiestDay)) { busiest = c; busiestDay = k; }
  }
  for (const d of hourDates) {
    const t = new Date(d);
    if (!isNaN(t)) hours[parts(t, tz).hour]++;
  }

  const sorted = [...days].sort((a, b) => a - b);
  let longest = 0, longestStart = null, longestEnd = null;
  let run = 0, runStart = null;
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] === sorted[i - 1] + 1) run++;
    else { run = 1; runStart = sorted[i]; }
    if (run > longest) { longest = run; longestStart = runStart; longestEnd = sorted[i]; }
  }

  // The current streak is still alive if the last commit day is today or
  // yesterday: today isn't over yet.
  const today = toNum(parts(now, tz).day);
  let current = 0, currentStart = null;
  let d = days.has(today) ? today : days.has(today - 1) ? today - 1 : null;
  while (d !== null && days.has(d)) { current++; currentStart = d; d--; }

  // The last 14 days, oldest first, ending today: commits each day.
  const recent = Array.from({ length: 14 }, (_, i) => perDay.get(today - 13 + i) || 0);

  const key = (n) => (n === null ? null : toKey(n));
  return {
    hours,
    streak: {
      current, currentStart: key(currentStart), recent,
      longest, longestStart: key(longestStart), longestEnd: key(longestEnd),
      days: days.size, commits,
      busiest, busiestDay: key(busiestDay),
      firstDay: key(sorted.length ? sorted[0] : null),
      lastDay: key(sorted.length ? sorted[sorted.length - 1] : null),
    },
  };
}
