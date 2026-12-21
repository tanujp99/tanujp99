// GET /api/dashboard -> one fixed 4:3 panel: pull requests, the commit
// streak, languages and commits by hour. Private work counts (asked as the
// viewer); the streak and hour curve leave out machine-made commits.

import { dashboardData } from "./_lib/github.js";
import { commitRhythm } from "./_lib/rhythm.js";
import { dashboardSvg, dashboardErrorSvg } from "./_lib/dashboard.js";
import { serveCard } from "./_lib/respond.js";

async function load() {
  const { stats, langs, commitDates } = await dashboardData();
  return { stats, langs, rhythm: commitRhythm(commitDates) };
}

export default serveCard("GitHub dashboard", load, dashboardSvg, dashboardErrorSvg);
