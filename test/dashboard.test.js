// The dashboard against mocked GitHub responses, plus the streak and hour
// arithmetic on fixed dates. No network: fetch is replaced for the whole file.

import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import dashboard from "../api/dashboard.js";
import { commitRhythm } from "../api/_lib/rhythm.js";
import { dashboardSvg, dashboardErrorSvg, W, H, textWidth, cellLevel } from "../api/_lib/dashboard.js";
import { statsSvg } from "../api/_lib/svg.js";
import { assertWellFormedSvg } from "./wellformed.js";

const FAKE_TOKEN = "test-token-not-real";

function hist(dates, next = null) {
  return {
    pageInfo: { hasNextPage: !!next, endCursor: next },
    nodes: dates.map(([oid, authoredDate]) => ({ oid, authoredDate })),
  };
}
const branch = (h) => ({ target: { history: h } });

function repo(nameWithOwner, { priv = false, fork = false, stars = 0, langs = [], history = null }) {
  return {
    nameWithOwner, isPrivate: priv, isFork: fork, stargazerCount: stars,
    languages: { edges: langs.map(([name, color, size]) => ({ size, node: { name, color } })) },
    defaultBranchRef: history ? branch(history) : null,
  };
}

// Times are UTC; Central is UTC-6 in January, UTC-5 in July.
const PAGES = [
  {
    followers: { totalCount: 42 },
    repositories: {
      pageInfo: { hasNextPage: true, endCursor: "c1" },
      nodes: [
        repo("tanujp99/app", {
          stars: 3, langs: [["TypeScript", "#3178c6", 6000]],
          history: hist([["a1", "2025-01-10T20:30:00Z"], ["a2", "2025-01-11T03:15:00Z"]], "h1"),
        }),
        // machine-made sources count like any other
        repo("tanujp99/gitgetstreak", {
          priv: true, langs: [["YAML", null, 10]],
          history: hist([["g1", "2025-01-13T06:00:00Z"], ["g2", "2025-01-14T06:00:00Z"]]),
        }),
        repo("tanujp99/exocortex", {
          priv: true, history: hist([["e1", "2025-01-12T22:00:00Z"]]),
        }),
        repo("tanujp99/forked", {
          fork: true, stars: 99, langs: [["C", "#555555", 100000]],
          history: hist([["f1", "2025-01-15T12:00:00Z"]]),
        }),
      ],
    },
  },
  {
    followers: { totalCount: 42 },
    repositories: {
      pageInfo: { hasNextPage: false, endCursor: null },
      nodes: [
        repo("tanujp99/secret", {
          priv: true, stars: 1, langs: [["Rust", "#dea584", 2000]],
          history: hist([["s1", "2025-07-01T05:30:00Z"]]),
        }),
        repo("tanujp99/empty", { priv: false }),
      ],
    },
  },
];

const HISTORIES = {
  "tanujp99/app@h1": hist([["a3", "2025-01-12T15:00:00Z"], ["a1", "2025-01-10T20:30:00Z"]]),
  "other/lib@": hist([["o1", "2025-01-11T16:00:00Z"]]),
};

const CONTRIBUTED = {
  y2024: { commitContributionsByRepository: [
    { repository: { nameWithOwner: "other/lib", isFork: false } },
    { repository: { nameWithOwner: "tanujp99/app", isFork: false } }, // owned: not fetched again
  ] },
  y2025: { commitContributionsByRepository: [
    { repository: { nameWithOwner: "other/gone", isFork: false } }, // unreadable: skipped
    { repository: { nameWithOwner: "other/afork", isFork: true } },
  ] },
};

let calls, realFetch, realToken, mode, errors, realError;

beforeEach(() => {
  calls = [];
  errors = [];
  mode = "ok";
  realFetch = globalThis.fetch;
  realToken = process.env.GH_TOKEN;
  realError = console.error;
  console.error = (...a) => errors.push(a.join(" "));
  process.env.GH_TOKEN = FAKE_TOKEN;
  globalThis.fetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    const v = body.variables || {};
    calls.push({ auth: opts.headers.Authorization, body });
    const ok = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    const fail = (message) => ({ ok: true, status: 200, json: async () => ({ errors: [{ message }] }) });
    if (mode === "http") return { ok: false, status: 502, json: async () => ({}) };
    if (mode === "gqlerr") return fail(`bad ${FAKE_TOKEN}`);
    const q = body.query;
    if (q.includes("createdAt")) {
      return ok({ viewer: { id: "U_1", login: mode === "other" ? "someone-else" : "tanujp99",
        createdAt: "2024-03-01T00:00:00Z" } });
    }
    if (q.includes("search(")) {
      return ok({ all: { issueCount: 34 }, merged: { issueCount: 21 }, open: { issueCount: 4 },
        reviewed: { issueCount: 6 } });
    }
    if (q.includes("contributionsCollection")) return ok({ viewer: CONTRIBUTED });
    if (q.includes("repository(owner")) {
      const h = HISTORIES[`${v.owner}/${v.name}@${v.after || ""}`];
      if (!h) return fail("Could not resolve to a Repository");
      return ok({ repository: { defaultBranchRef: branch(h) } });
    }
    if (q.includes("repositories(")) return ok({ viewer: v.cursor ? PAGES[1] : PAGES[0] });
    throw new Error("unexpected query");
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
  console.error = realError;
  if (realToken === undefined) delete process.env.GH_TOKEN;
  else process.env.GH_TOKEN = realToken;
});

async function call(handler) {
  const res = {
    statusCode: 0, headers: {},
    setHeader(k, val) { this.headers[k.toLowerCase()] = val; },
    end(b) { this.body = b; },
  };
  await handler({ method: "GET", query: {}, headers: {} }, res);
  return res;
}

const textOf = (svg) => [...svg.matchAll(/>([^<>]+)</g)].map((m) => m[1]).join("|");

test("dashboard: one fixed 5:4 SVG with stats, streak, languages and hours", async () => {
  const res = await call(dashboard);
  assert.equal(res.statusCode, 200);
  assert.match(res.headers["content-type"], /^image\/svg\+xml/);
  assert.match(res.headers["cache-control"], /max-age=3600\b/);
  assertWellFormedSvg(res.body);
  assert.match(res.body, new RegExp(`^<svg [^>]*width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"`));
  assert.equal(W * 4, H * 5); // 800×640
  const t = textOf(res.body);

  // Pull requests and repositories: forks out, private counted
  for (const s of ["34|authored", "21|merged", "4|open", "6|reviews", "Pull requests|70% merge rate",
    "5|repos · 3 private", "4|stars", "42|followers"]) {
    assert.ok(t.includes(s), `missing ${s}`);
  }

  // Commits: app (3, one oid seen twice), secret (1), other/lib (1),
  // gitgetstreak (2, Jan 13 and 14 local), exocortex (1, Jan 12).
  // The fork and the unreadable repository add nothing. The hour card's
  // subtitle counts the curve's commits, so gitgetstreak's two are out.
  assert.ok(t.includes("6 commits · peak"), t);
  assert.ok(!t.includes("longest"), t); // the longest streak is cut from the panel
  assert.ok(t.includes("6 days|days with commits|since 2025"), t);
  // The busiest day is computed (see rhythm tests) but no longer drawn
  assert.ok(!/busiest/.test(t), t);

  // Languages: forks and gitgetstreak's YAML share the bytes they own
  assert.ok(t.includes("TypeScript|74.9%"), t); // 6000 / 8010
  assert.ok(!t.includes("|C|"), "fork's language left out");

  // Reviews given: pull requests the viewer has reviewed, anyone's
  const search = calls.find((c) => c.body.query.includes("search("));
  assert.equal(search.body.variables.reviewed, "reviewed-by:tanujp99 is:pr");

  // Asked as the viewer, every page fetched, token only in the header
  const repoPages = calls.filter((c) => c.body.query.includes("repositories("));
  assert.equal(repoPages.length, 2);
  assert.equal(repoPages[0].body.variables.id, "U_1");
  const histories = calls.filter((c) => c.body.query.includes("repository(owner"))
    .map((c) => `${c.body.variables.owner}/${c.body.variables.name}`).sort();
  assert.deepEqual(histories, ["other/gone", "other/lib", "tanujp99/app"]);
  assert.ok(calls.every((c) => c.auth === `bearer ${FAKE_TOKEN}`));
  assert.ok(!res.body.includes(FAKE_TOKEN));
  assert.equal(errors.length, 1, "the unreadable repository is logged once");
  assert.ok(!res.body.includes("other/"), "repositories are never named");
});

test("dashboard: the PR numbers shrink together, only when the widest won't fit", () => {
  const sizes = (stats) => {
    const svg = dashboardSvg({ stats });
    const sec = svg.slice(svg.indexOf("Pull requests"), svg.indexOf("Commit streak"));
    return [...sec.matchAll(/class="num" text-anchor="middle"( style="font-size:(\d+)px")?>/g)]
      .map((m) => (m[2] ? Number(m[2]) : 24));
  };
  assert.deepEqual(sizes({ prs: 113, merged: 97, open: 7, reviews: 2 }), [24, 24, 24, 24]);
  const big = sizes({ prs: 123456, merged: 1, open: 1, reviews: 1 });
  assert.equal(big.length, 4);
  assert.ok(big[0] < 24 && big.every((v) => v === big[0]), String(big));
});

test("dashboard: no backdrop; only the four cards carry a shadow", () => {
  for (const svg of [dashboardSvg({ stats: {}, langs: {}, rhythm: commitRhythm([]) }), dashboardErrorSvg()]) {
    // The panel is transparent: no full-size rect, no shell shadow
    assert.ok(!svg.includes(`<rect width="${W}" height="${H}"`), "no full-size backdrop rect");
    assert.doesNotMatch(svg, /id="main"|url\(#main\)/);
  }
  const svg = dashboardSvg({ stats: {}, langs: {}, rhythm: commitRhythm([]) });
  const shadowed = [...svg.matchAll(/<rect [^>]*filter="url\(#(\w+)\)"[^>]*>/g)];
  assert.equal(shadowed.length, 4); // the four cards
  for (const [rect, id] of shadowed) {
    assert.equal(id, "panel");
    assert.match(rect, /fill="#3a3f53"/);
  }
});

test("dashboard: streak day cells are flat accent fills; no gradient, no longest-streak box", () => {
  const now = new Date("2026-12-21T18:00:00Z");
  const dates = ["2026-12-19T18:00:00Z", "2026-12-20T18:00:00Z", "2026-12-21T17:00:00Z", "2026-12-10T18:00:00Z"];
  const svg = dashboardSvg({ stats: {}, langs: {}, rhythm: commitRhythm(dates, now) });
  assert.doesNotMatch(svg, /id="cell"/);
  const cells = [...svg.matchAll(/<rect [^>]*width="16" height="16" rx="4" [^>]*\/>/g)].map((m) => m[0]);
  assert.equal(cells.length, 14);
  const on = cells.filter((c) => c.includes('fill="#ca5074"'));
  assert.equal(on.length, 4); // Dec 10, 19, 20, 21
  assert.ok(cells.every((c) => !c.includes("url(")), "no gradient in a cell");
  assert.ok(cells.every((c) => /fill="(#ca5074|#ffffff)" fill-opacity="[\d.]+"/.test(c)));
  const t = textOf(svg);
  assert.ok(!/longest/.test(t), t);
  assert.ok(!/busiest/.test(t), t); // the busiest-day box is cut too
  assert.ok(t.includes("days in a row · since Dec 19, 2026|4 days|days with commits|since 2026"), t);
});

test("dashboard: day cells shade by commits relative to the window's busiest day", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 8].map((c) => cellLevel(c, 8)), [0, 1, 1, 2, 2, 3, 4]);
  assert.equal(cellLevel(1, 1), 4); // a lone commit day is the busiest
  assert.equal(cellLevel(0, 0), 0);
  const now = new Date("2026-12-21T18:00:00Z");
  // Dec 21: 8 commits, Dec 20: 4, Dec 19: 1, Dec 18: none
  const dates = [
    ...Array(8).fill("2026-12-21T17:00:00Z"),
    ...Array(4).fill("2026-12-20T18:00:00Z"),
    "2026-12-19T18:00:00Z",
  ];
  const r = commitRhythm(dates, now);
  assert.deepEqual(r.streak.recent.slice(-4), [0, 1, 4, 8]);
  const svg = dashboardSvg({ stats: {}, langs: {}, rhythm: r });
  const cells = [...svg.matchAll(/<rect [^>]*width="16" height="16" rx="4" [^>]*\/>/g)].map((m) => m[0]);
  const op = (c) => Number(/fill-opacity="([\d.]+)"/.exec(c)[1]);
  const [d18, d19, d20, d21] = cells.slice(-4);
  assert.ok(d18.includes('fill="#ffffff"') && op(d18) === 0.05, d18);
  assert.equal(op(d21), 1); // busiest day is strongest
  assert.ok(op(d19) < op(d20) && op(d20) < op(d21), [d19, d20, d21].join("\n"));
  // Same counts doubled read the same: levels are relative, not absolute
  const r2 = commitRhythm([...dates, ...dates], now);
  const svg2 = dashboardSvg({ stats: {}, langs: {}, rhythm: r2 });
  const cells2 = [...svg2.matchAll(/<rect [^>]*width="16" height="16" rx="4" [^>]*\/>/g)].map((m) => m[0]);
  assert.deepEqual(cells2.slice(-4).map(op), [d18, d19, d20, d21].map(op));
});

test("dashboard: the PR section carries the stats card's rounded stacked bar", () => {
  const stats = { prs: 113, merged: 97, open: 7, repos: 35, private: 13, stars: 5, followers: 12 };
  const svg = dashboardSvg({ stats, langs: {}, rhythm: commitRhythm([]) });
  const card = statsSvg(stats);
  const grab = (s) => /<clipPath id="prbar">.*?<\/g><\/g>/.exec(s)[0];
  const dash = grab(svg), orig = grab(card);
  const segs = (s) => [...s.matchAll(/<rect x="([\d.]+)" y="\d+" width="([\d.]+)" height="8" fill="([^"]+)"\/>/g)]
    .map((m) => [Number(m[1]), Number(m[2]), m[3]]);
  const track = (s) => /<rect x="(\d+)" y="(\d+)" width="(\d+)" height="8" rx="4" fill="#[0-9a-f]{6}"\/>/.exec(s)
    .slice(1).map(Number);
  const fills = (s) => [...s.matchAll(/fill="([^"]+)"/g)].map((m) => m[1]);

  // Same rounding, clip and slice order as the card: merged, open, closed
  const shape = (s) => s.replace(/(x|y|width|fill)="[^"]+"/g, "");
  assert.equal(shape(dash), shape(orig));

  // ...in the dashboard's own colours: track, then merged = full accent,
  // open = the lifted accent, closed = muted grey. The card keeps its own.
  assert.deepEqual(fills(dash), ["#444a5c", "#ca5074", "#dd94ab", "#5f6478"]);
  assert.deepEqual(fills(orig), ["#37474f", "#ffab91", "#80cbc4", "#546e7a"]);

  // Same proportions, scaled to the section's width
  const [dx, dy, dw] = track(dash), [ox, , ow] = track(orig);
  const share = (s, x0, w) => segs(s).map(([x, sw]) => [(x - x0) / w, sw / w]);
  share(dash, dx, dw).forEach(([a, b], i) => {
    const [c, e] = share(orig, ox, ow)[i];
    assert.ok(Math.abs(a - c) < 0.001 && Math.abs(b - e) < 0.001, `segment ${i}`);
  });
  assert.ok(Math.abs(segs(dash).reduce((s, [, w]) => s + w, 0) - dw) < 0.2, "fills the track");

  // Inside the Pull requests card's padding, between the two tile rows
  const [, cx, cy, cw, ch] = /<rect x="(\d+)" y="(\d+)" width="([\d.]+)" height="([\d.]+)" rx="16"/
    .exec(svg).map(Number);
  assert.ok(dx >= cx + 20 && dx + dw <= cx + cw - 20, "within the card's width");
  assert.ok(dy > cy && dy + 8 <= cy + ch - 20, "within the card's height");
  const tiles = [...svg.slice(svg.indexOf("Pull requests"), svg.indexOf("Commit streak"))
    .matchAll(/<rect x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)" rx="12"/g)]
    .map((m) => [Number(m[1]), Number(m[2])]);
  assert.equal(tiles.length, 7);
  for (const [ty, th] of tiles) assert.ok(ty + th <= dy || ty >= dy + 8, "no tile overlaps the bar");
  for (const [ty, th] of tiles) assert.ok(ty + th <= cy + ch - 20, "tiles stay in the card");
});

test("dashboard: each language legend entry sits on its own soft tinted tile", () => {
  const langs = { A: [3, "#ff0000"], B: [2, "#00ff00"], C: [1, null] };
  const svg = dashboardSvg({ langs });
  const tiles = [...svg.matchAll(/<rect [^>]*height="30" rx="8" fill="([^"]+)" fill-opacity="([^"]+)"\/>/g)];
  assert.equal(tiles.length, 3);
  for (const [rect, fill, op] of tiles) {
    assert.ok(Number(op) > 0 && Number(op) <= 0.15, rect);
    assert.notEqual(fill.toLowerCase(), "#000000");
    assert.ok(!rect.includes("filter="), "flat: no shadow");
  }
  assert.deepEqual(tiles.slice(0, 2).map((m) => m[1]), ["#ff0000", "#00ff00"]);
  const long = dashboardSvg({ langs: { "Jupyter Notebook": [2, null], "Abcdefghijklmnopq": [1, null] } });
  assert.ok(long.includes(">Jupyter<") && long.includes(">Abcdefghijkl…<"));
});

test("dashboard: odd input is escaped, bad colours fall back, empty data renders", () => {
  const svg = dashboardSvg({
    stats: { prs: "x" },
    langs: { 'Weird<&>"': [10, 'red" onload="x'] },
    rhythm: { hours: [1, "nope"], streak: { current: 2, currentStart: "<b>" } },
  });
  assertWellFormedSvg(svg);
  assert.ok(svg.includes(">Weird&lt;&amp;&gt;&quot;<"));
  assert.ok(!svg.includes("onload"));
  assertWellFormedSvg(dashboardSvg({}));
  assertWellFormedSvg(dashboardErrorSvg());
});

for (const m of ["http", "gqlerr", "other", "notoken"]) {
  test(`dashboard: ${m} failure gives the error panel, short cache, no detail`, async () => {
    mode = m;
    if (m === "notoken") delete process.env.GH_TOKEN;
    const res = await call(dashboard);
    assert.match(res.headers["cache-control"], /max-age=300\b/);
    assertWellFormedSvg(res.body);
    assert.match(res.body, new RegExp(`width="${W}" height="${H}"`));
    assert.match(res.body, /Numbers unavailable/);
    assert.ok(!res.body.includes(FAKE_TOKEN));
    assert.ok(!/GitHub API|GH_TOKEN|someone-else/.test(res.body));
    assert.equal(errors.length, 1);
    if (m === "notoken") assert.equal(calls.length, 0);
  });
}

// Every text in the streak card, with its estimated left and right edge.
function streakTexts(svg) {
  const head = /<text x="([\d.]+)" y="[\d.]+" class="h">Commit streak<\/text>/.exec(svg);
  const sub = /<text x="([\d.]+)" y="[\d.]+" class="sub" text-anchor="end">[^<]*<\/text>/g;
  const left = Number(head[1]);
  const right = [...svg.slice(head.index).matchAll(sub)].map((m) => Number(m[1]))[0];
  const body = svg.slice(head.index, svg.indexOf('class="h">Languages'));
  const out = [];
  for (const m of body.matchAll(/<text x="([\d.]+)" y="([\d.]+)" class="(\w+)"( text-anchor="(\w+)")?( style="font-size:(\d+)px")?>([^<]*)<\/text>/g)) {
    const [, x, y, cls, , anchor, , size, s] = m;
    if (cls === "h" || cls === "sub") continue;
    const w = textWidth(s, cls, size && Number(size));
    const x0 = anchor === "end" ? Number(x) - w : Number(x);
    out.push({ s, cls, x0, x1: x0 + w, y: Number(y), at: m.index });
  }
  return { left, right, body, out };
}

test("dashboard: nothing in the streak card crosses its tile, at the longest values", () => {
  const cases = [
    { current: 9999, currentStart: "2026-09-30", longest: 9999, longestStart: "1999-12-28",
      longestEnd: "2027-09-30", days: 99999, firstDay: "1999-12-28", recent: Array(14).fill(true),
      busiest: 99999, busiestDay: "2027-09-30" },
    { current: 0, lastDay: "2026-12-31", longest: 365, longestStart: "2025-09-27",
      longestEnd: "2026-09-27", days: 1000, firstDay: "2008-01-01", recent: Array(14).fill(false),
      busiest: 1, busiestDay: "2026-05-23" },
    { current: 1, currentStart: "2026-05-23", longest: 1, longestStart: "2026-05-23",
      longestEnd: "2026-05-23", days: 1, firstDay: "2026-05-23", recent: [] },
    { current: 123, currentStart: "2026-08-20", longest: 444, longestStart: "2024-12-28",
      longestEnd: "2026-03-16", days: 1888, firstDay: "2019-02-03", recent: Array(14).fill(true) },
  ];
  for (const streak of cases) {
    const svg = dashboardSvg({ rhythm: { hours: [], streak } });
    assertWellFormedSvg(svg);
    const { left, right, body, out } = streakTexts(svg);
    assert.ok(out.length >= 5, `${out.length} texts`);
    assert.ok(!out.some((t) => /longest/.test(t.s)), "longest streak is cut");
    // One box (days with commits), the card's full inner width: every line
    // inside it, inside its padding
    const boxes = [...body.matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)" height="78" rx="12" fill/g)]
      .map((m) => [Number(m[1]), Number(m[1]) + Number(m[2]), m.index]);
    assert.equal(boxes.length, 1);
    assert.ok(Math.abs(boxes[0][0] - left) < 0.05 && Math.abs(boxes[0][1] - right) < 0.05,
      `box spans ${boxes[0][0]}..${boxes[0][1]}, card ${left}..${right}`);
    for (const t of out) {
      const ctx = `${t.cls} "${t.s}" ${t.x0.toFixed(1)}..${t.x1.toFixed(1)} (${JSON.stringify(streak)})`;
      assert.ok(t.x0 >= left - 0.05 && t.x1 <= right + 0.05, `outside the card: ${ctx}`);
      const bx = boxes.filter(([, , at]) => at < t.at).pop();
      if (bx && t.at > bx[2]) assert.ok(t.x0 >= bx[0] + 13.9 && t.x1 <= bx[1] - 13.9, `outside its box: ${ctx}`);
    }
    // Lines sharing a baseline never touch
    for (const a of out) for (const b of out) {
      if (a !== b && a.y === b.y && a.x0 < b.x0) assert.ok(a.x1 + 8 <= b.x0, `"${a.s}" runs into "${b.s}"`);
    }
    // The big number stays clear of the 14-day squares
    const sq = [...body.matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="16"/g)].map((m) => Number(m[1]));
    const big = out.find((t) => t.cls === "huge");
    if (sq.length) assert.ok(big.x1 + 8 <= Math.min(...sq), `big number into the squares: ${big.x1}`);
    // The boxes clip as a backstop
    assert.equal((body.match(/<g clip-path="url\(#sk\)">/g) || []).length, 1);
  }
  // Ordinary values keep the design's sizes
  assert.ok(!/font-size:/.test(streakTexts(dashboardSvg({ rhythm: { streak: {
    current: 50, currentStart: "2026-11-02", longest: 62, longestStart: "2026-01-18",
    longestEnd: "2026-03-20", days: 446, firstDay: "2020-04-01", recent: Array(14).fill(true),
    busiest: 71, busiestDay: "2026-09-30" } } })).body));
});

// ---- streak and hours on fixed dates (Central time) ----

const NOW = new Date("2026-12-21T16:00:00Z"); // 10:00 on Dec 21 in Chicago

test("rhythm: days and hours are read on Central time", () => {
  const r = commitRhythm([
    "2026-12-21T05:30:00Z", // 23:30 Dec 20 local, not Dec 21
    "2026-07-04T04:30:00Z", // 23:30 Jul 3 local (summer, UTC-5)
    "not a date",
  ], NOW);
  assert.equal(r.hours[23], 2);
  assert.equal(r.streak.commits, 2);
  assert.equal(r.streak.firstDay, "2026-07-03");
  assert.equal(r.streak.lastDay, "2026-12-20");
});

test("rhythm: a streak ending yesterday is still current; a gap ends it", () => {
  const day = (d) => `2026-12-${d}T18:00:00Z`;
  let r = commitRhythm([day(18), day(19), day(19), day(20)], NOW);
  assert.equal(r.streak.current, 3);
  assert.equal(r.streak.currentStart, "2026-12-18");
  assert.deepEqual(r.streak.recent.slice(-4).map(Boolean), [true, true, true, false]);
  assert.equal(r.streak.recent.length, 14);

  r = commitRhythm([day(10), day(11), day(12), day(13), day(19)], NOW);
  assert.equal(r.streak.current, 0);
  assert.equal(r.streak.longest, 4);
  assert.equal(r.streak.longestStart, "2026-12-10");
  assert.equal(r.streak.longestEnd, "2026-12-13");
  assert.equal(r.streak.days, 5);

  r = commitRhythm([day(21), "2026-12-21T07:00:00Z"], NOW);
  assert.equal(r.streak.current, 1);
  assert.equal(r.streak.days, 1);
});

test("rhythm: the busiest day is the biggest commit count, read on Central time", () => {
  const r = commitRhythm([
    "2026-12-10T18:00:00Z", "2026-12-10T19:00:00Z",
    "2026-12-12T03:00:00Z", "2026-12-12T04:00:00Z", "2026-12-12T05:30:00Z", // Dec 11 local
    "2026-12-12T07:00:00Z", // 01:00 Dec 12 local
  ], NOW);
  assert.equal(r.streak.busiest, 3);
  assert.equal(r.streak.busiestDay, "2026-12-11");
  // A tie goes to the most recent day; no commits, no day
  const t = commitRhythm(["2026-12-15T18:00:00Z", "2026-12-03T18:00:00Z"], NOW);
  assert.deepEqual([t.streak.busiest, t.streak.busiestDay], [1, "2026-12-15"]);
  const e = commitRhythm([], NOW);
  assert.deepEqual([e.streak.busiest, e.streak.busiestDay], [0, null]);
});

test("rhythm: across a month and DST change, consecutive days still join", () => {
  // noon local each day: CDT (UTC-5) on Oct 31, CST (UTC-6) from Nov 1
  const r = commitRhythm(
    ["2026-10-31T17:00:00Z", "2026-11-01T18:00:00Z", "2026-11-02T18:00:00Z"], NOW);
  assert.equal(r.streak.longest, 3);
  assert.equal(r.hours[12], 3);
});
