// Renders each card function against mocked GitHub responses and checks the
// output is a well-formed SVG with the right numbers and headers. No network:
// fetch is replaced for the whole file. Run with `npm test`.

import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import stats from "../api/stats.js";
import topLangs from "../api/top-langs.js";
import { languagesSvg, statsSvg } from "../api/_lib/svg.js";
import { assertWellFormedSvg } from "./wellformed.js";

const FAKE_TOKEN = "test-token-not-real";

// Two pages of repositories, so pagination is exercised.
const PAGES = [
  {
    login: "tanujp99",
    followers: { totalCount: 42 },
    repositories: {
      pageInfo: { hasNextPage: true, endCursor: "c1" },
      nodes: [
        repo(false, false, 5, [["Java", "#b07219", 6000], ["Python", "#3572A5", 2000]]),
        repo(true, false, 0, [["Java", "#b07219", 3000], ["Kotlin", "#A97BFF", 500]]),
        repo(false, true, 99, [["C", "#555555", 100000]]), // fork: ignored
      ],
    },
  },
  {
    login: "tanujp99",
    followers: { totalCount: 42 },
    repositories: {
      pageInfo: { hasNextPage: false, endCursor: null },
      nodes: [
        repo(true, false, 2, [
          ["TypeScript", "#3178c6", 4000], ["Shell", "#89e051", 300],
          ["HTML", "#e34c26", 200], ["CSS", "#563d7c", 150],
          ["Dockerfile", "#384d54", 100], ["Makefile", null, 50],
          ["Weird<&>", "javascript:alert(1)", 10],
        ]),
      ],
    },
  },
];

function repo(isPrivate, isFork, stars, langs) {
  return {
    isPrivate, isFork, stargazerCount: stars,
    languages: { edges: langs.map(([name, color, size]) => ({ size, node: { name, color } })) },
  };
}

let calls, realFetch, realToken, mode;

beforeEach(() => {
  calls = [];
  mode = "ok";
  realFetch = globalThis.fetch;
  realToken = process.env.GH_TOKEN;
  process.env.GH_TOKEN = FAKE_TOKEN;
  globalThis.fetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push({ url, auth: opts.headers.Authorization, body });
    if (mode === "http") return { ok: false, status: 502, json: async () => ({}) };
    if (mode === "gqlerr") {
      return { ok: true, status: 200, json: async () => ({ errors: [{ message: `bad ${FAKE_TOKEN}` }] }) };
    }
    let data;
    if (body.query.includes("search(")) {
      data = { all: { issueCount: 34 }, merged: { issueCount: 21 }, open: { issueCount: 4 } };
    } else {
      const page = body.variables.cursor ? PAGES[1] : PAGES[0];
      data = { viewer: mode === "other" ? { ...page, login: "someone-else" } : page };
    }
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
  if (realToken === undefined) delete process.env.GH_TOKEN;
  else process.env.GH_TOKEN = realToken;
});

async function call(handler) {
  const res = {
    statusCode: 0, headers: {}, body: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    end(b) { this.body = b; },
  };
  await handler({ method: "GET", query: {}, headers: {} }, res);
  return res;
}

function assertCached(res, maxAge) {
  assert.equal(res.statusCode, 200);
  assert.match(res.headers["content-type"], /^image\/svg\+xml/);
  assert.match(res.headers["cache-control"], new RegExp(`max-age=${maxAge}\\b`));
}

test("stats card: well-formed SVG with the viewer's numbers, private included", async () => {
  const res = await call(stats);
  assertCached(res, 3600);
  assertWellFormedSvg(res.body);
  assert.match(res.body, /tanujp99 — at a glance/);
  assert.match(res.body, /style="fill:#ffffff">34</);  // authored
  assert.match(res.body, /style="fill:#ffab91">21</);  // merged
  assert.match(res.body, /style="fill:#80cbc4">4</);   // open
  assert.match(res.body, />70%<\/tspan> of closed merged/); // 21 / (34 - 4)
  assert.match(res.body, />3<\/tspan> repos · 2 private</); // fork excluded
  assert.match(res.body, />7<\/tspan> stars</);
  assert.match(res.body, />42<\/tspan> followers</);
  // Asked as the viewer, both repo pages fetched, token only in the header.
  const repoCalls = calls.filter((c) => c.body.query.includes("viewer"));
  assert.equal(repoCalls.length, 2);
  assert.equal(repoCalls[1].body.variables.cursor, "c1");
  assert.ok(calls.every((c) => c.auth === `bearer ${FAKE_TOKEN}`));
  assert.ok(!res.body.includes(FAKE_TOKEN));
});

test("languages card: well-formed SVG, top 7 + Other, forks ignored, input escaped", async () => {
  const res = await call(topLangs);
  assertCached(res, 3600);
  assertWellFormedSvg(res.body);
  assert.match(res.body, /Most used languages/);
  // Java 9000 of 16310 non-fork bytes
  assert.match(res.body, />Java<\/text><text [^>]*>55\.2%</);
  assert.ok(!res.body.includes(">C<"), "fork's language left out");
  assert.match(res.body, />Other</);
  assert.equal((res.body.match(/<circle /g) || []).length, 8);
});

test("languages card: odd names are escaped, bad colours fall back, empty data renders", () => {
  const svg = languagesSvg({ 'Weird<&>"': [10, 'red" onload="x'], Java: [5, null] });
  assertWellFormedSvg(svg);
  assert.ok(svg.includes(">Weird&lt;&amp;&gt;&quot;<"));
  assert.ok(!svg.includes("onload"));
  assertWellFormedSvg(languagesSvg({}));
  assertWellFormedSvg(statsSvg({}));
});

for (const [name, handler] of [["stats", stats], ["top-langs", topLangs]]) {
  for (const m of ["http", "gqlerr", "other", "notoken"]) {
    test(`${name}: ${m} failure gives an error card, short cache, no detail`, async () => {
      mode = m;
      if (m === "notoken") delete process.env.GH_TOKEN;
      const errors = [];
      const realError = console.error;
      console.error = (...a) => errors.push(a.join(" "));
      try {
        const res = await call(handler);
        assertCached(res, 300);
        assertWellFormedSvg(res.body);
        assert.match(res.body, /Numbers unavailable/);
        assert.ok(!res.body.includes(FAKE_TOKEN));
        assert.ok(!/GitHub API|GH_TOKEN|someone-else/.test(res.body));
        assert.equal(errors.length, 1);
        if (m === "notoken") assert.equal(calls.length, 0);
      } finally {
        console.error = realError;
      }
    });
  }
}
