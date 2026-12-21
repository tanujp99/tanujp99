// GET /api/dashboard -> one fixed 800×640 (5:4) panel: pull requests, the commit
// streak, languages and commits by hour. Private work counts (asked as the
// viewer); the hour curve leaves out gitgetstreak's daily job.

import { dashboardData } from "./_lib/github.js";
import { commitRhythm } from "./_lib/rhythm.js";
import { dashboardSvg, dashboardErrorSvg } from "./_lib/dashboard.js";
import { serveCard } from "./_lib/respond.js";

async function load() {
  const { stats, langs, commitDates, hourDates } = await dashboardData();
  return { stats, langs, rhythm: commitRhythm(commitDates, undefined, undefined, hourDates) };
}

export default serveCard("GitHub dashboard", load, dashboardSvg, dashboardErrorSvg);
