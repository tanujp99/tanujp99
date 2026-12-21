// The hour curve leaves out gitgetstreak (its daily job commits at midnight);
// the streak and totals still count it, and exocortex counts everywhere.
// No network: fetch is replaced for the whole file.

import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import dashboard from "../api/dashboard.js";
import { dashboardData, NOT_IN_HOURS, NOT_OWN_CODE } from "../api/_lib/github.js";
import { commitRhythm } from "../api/_lib/rhythm.js";

const FAKE_TOKEN = "test-token-not-real";
const NOW = new Date("2025-01-16T16:00:00Z"); // 10:00 on Jan 16 in Chicago

function hist(dates, next = null) {
  return {
    pageInfo: { hasNextPage: !!next, endCursor: next },
    nodes: dates.map(([oid, authoredDate]) => ({ oid, authoredDate })),
  };
}
const branch = (h) => ({ target: { history: h } });
const repo = (nameWithOwner, history) => ({
  nameWithOwner, isPrivate: true, isFork: false, stargazerCount: 0,
  languages: { edges: [] }, defaultBranchRef: branch(history),
});

// Central is UTC-6 in January: 06:00Z is midnight, 20:00Z is 14:00, 22:00Z is 16:00.
const PAGE = {
  followers: { totalCount: 1 },
  repositories: {
    pageInfo: { hasNextPage: false, endCursor: null },
    nodes: [
      repo("tanujp99/app", hist([["a1", "2025-01-10T20:00:00Z"], ["a2", "2025-01-11T20:00:00Z"]])),
      // two pages, so the later page is skipped from the curve too
      repo("tanujp99/gitgetstreak", hist([["g1", "2025-01-12T06:00:00Z"], ["g2", "2025-01-13T06:00:00Z"]], "gp")),
      repo("tanujp99/exocortex", hist([["e1", "2025-01-15T22:00:00Z"]])),
    ],
  },
};
const HISTORIES = { "tanujp99/gitgetstreak@gp": hist([["g3", "2025-01-14T06:00:00Z"]]) };

let realFetch, realToken;

beforeEach(() => {
  realFetch = globalThis.fetch;
  realToken = process.env.GH_TOKEN;
  process.env.GH_TOKEN = FAKE_TOKEN;
  globalThis.fetch = async (url, opts) => {
    const { query: q, variables: v = {} } = JSON.parse(opts.body);
    const ok = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    if (q.includes("createdAt")) {
      return ok({ viewer: { id: "U_1", login: "tanujp99", createdAt: "2025-01-01T00:00:00Z" } });
    }
    if (q.includes("search(")) {
      return ok({ all: { issueCount: 0 }, merged: { issueCount: 0 }, open: { issueCount: 0 } });
    }
    if (q.includes("contributionsCollection")) return ok({ viewer: {} });
    if (q.includes("repository(owner")) {
      return ok({ repository: { defaultBranchRef: branch(HISTORIES[`${v.owner}/${v.name}@${v.after || ""}`]) } });
    }
    if (q.includes("repositories(")) return ok({ viewer: PAGE });
    throw new Error("unexpected query");
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
  if (realToken === undefined) delete process.env.GH_TOKEN;
  else process.env.GH_TOKEN = realToken;
});

test("hours: only gitgetstreak is left out of the curve, and only of the curve", async () => {
  assert.deepEqual([...NOT_IN_HOURS], ["tanujp99/gitgetstreak"]);
  assert.equal(NOT_OWN_CODE.size, 0);

  const { commitDates, hourDates } = await dashboardData();
  assert.equal(commitDates.length, 6); // app 2, gitgetstreak 3 (both pages), exocortex 1
  assert.equal(hourDates.length, 3); // app 2, exocortex 1

  const r = commitRhythm(commitDates, NOW, undefined, hourDates);
  assert.equal(r.hours[0], 0, "no midnight spike");
  assert.equal(r.hours[14], 2);
  assert.equal(r.hours[16], 1, "exocortex stays on the curve");
  assert.equal(r.hours.reduce((a, b) => a + b, 0), 3);
  // The streak still runs through gitgetstreak's days: Jan 10 to Jan 15
  assert.equal(r.streak.commits, 6);
  assert.equal(r.streak.longest, 6);
  assert.equal(r.streak.current, 6);
});

test("hours: the panel's curve peaks where the hand-written commits are", async () => {
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await dashboard({ method: "GET", query: {}, headers: {} }, res);
  assert.match(res.body, /peak 14:00 Central/);
  // The subtitle counts the curve's own commits (app 2, exocortex 1), not
  // the streak's 6
  assert.match(res.body, />3 commits · peak 14:00 Central</);
});

test("rhythm: hourDates defaults to every date", () => {
  const d = ["2025-01-12T06:00:00Z"];
  assert.equal(commitRhythm(d, NOW).hours[0], 1);
  assert.equal(commitRhythm(d, NOW, undefined, []).hours[0], 0);
  assert.equal(commitRhythm(d, NOW, undefined, []).streak.commits, 1);
});
