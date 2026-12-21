// GET /api/stats -> the "at a glance" card: pull requests, repositories,
// stars, followers. Private work counts (asked as the viewer).

import { statsData } from "./_lib/github.js";
import { statsSvg, USER } from "./_lib/svg.js";
import { serveCard } from "./_lib/respond.js";

export default serveCard(`${USER} — at a glance`, statsData, statsSvg);
