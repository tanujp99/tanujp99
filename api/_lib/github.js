// GitHub data for the profile cards.
//
// Everything is asked as the viewer (the token's owner), which is what lets
// private repositories and private pull requests count. Repositories are
// counted, never named. The token is read from GH_TOKEN at request time and
// only ever goes into the Authorization header.

import { USER, SLATE } from "./svg.js";

const API = "https://api.github.com/graphql";

const REPO_QUERY = `
query($cursor: String) {
  viewer {
    login
    followers { totalCount }
    repositories(first: 100, after: $cursor, ownerAffiliations: OWNER) {
      pageInfo { hasNextPage endCursor }
      nodes {
        isPrivate
        isFork
        stargazerCount
        languages(first: 30, orderBy: {field: SIZE, direction: DESC}) {
          edges { size node { name color } }
        }
      }
    }
  }
}`;

const PR_QUERY = `
query($all: String!, $merged: String!, $open: String!, $reviewed: String!) {
  all: search(query: $all, type: ISSUE) { issueCount }
  merged: search(query: $merged, type: ISSUE) { issueCount }
  open: search(query: $open, type: ISSUE) { issueCount }
  reviewed: search(query: $reviewed, type: ISSUE) { issueCount }
}`;

export class CardError extends Error {}

async function graphql(query, variables) {
  const token = (process.env.GH_TOKEN || "").trim();
  if (!token) throw new CardError("GH_TOKEN is not set");
  const resp = await fetch(API, {
    method: "POST",
    headers: {
      Authorization: `bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "profile-cards",
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!resp.ok) throw new CardError(`GitHub API HTTP ${resp.status}`);
  const body = await resp.json();
  if (body.errors && body.errors.length) {
    throw new CardError(`GitHub API error: ${body.errors[0].message}`);
  }
  return body.data;
}

// Owned repositories, all pages, plus the viewer's login and followers.
async function viewerRepos() {
  const repos = [];
  let cursor = null;
  let viewer;
  for (let page = 0; page < 20; page++) {
    viewer = (await graphql(REPO_QUERY, { cursor })).viewer;
    repos.push(...viewer.repositories.nodes);
    if (!viewer.repositories.pageInfo.hasNextPage) break;
    cursor = viewer.repositories.pageInfo.endCursor;
  }
  if (viewer.login.toLowerCase() !== USER.toLowerCase()) {
    throw new CardError("GH_TOKEN belongs to another account");
  }
  return { viewer, own: repos.filter((r) => !r.isFork) };
}

async function prCounts() {
  const base = `author:${USER} is:pr`;
  return graphql(PR_QUERY, {
    all: base,
    merged: `${base} is:merged`,
    open: `${base} is:open`,
    // Pull requests the viewer has reviewed (anyone's, private included)
    reviewed: `reviewed-by:${USER} is:pr`,
  });
}

export async function statsData() {
  const { viewer, own } = await viewerRepos();
  return summarise(viewer, own, await prCounts());
}

function summarise(viewer, own, prs) {
  return {
    prs: prs.all.issueCount,
    merged: prs.merged.issueCount,
    open: prs.open.issueCount,
    reviews: prs.reviewed ? prs.reviewed.issueCount : 0,
    repos: own.length,
    private: own.filter((r) => r.isPrivate).length,
    stars: own.reduce((s, r) => s + r.stargazerCount, 0),
    followers: viewer.followers.totalCount,
  };
}

// { name: [bytes, colour] } across owned, non-fork repositories.
export async function languagesData() {
  const { own } = await viewerRepos();
  return languageTotals(own);
}

function languageTotals(own) {
  const langs = {};
  for (const repo of own) {
    for (const edge of repo.languages.edges) {
      const name = edge.node.name;
      if (!langs[name]) langs[name] = [0, edge.node.color || SLATE];
      langs[name][0] += edge.size;
    }
  }
  return langs;
}

// ---- Dashboard ----------------------------------------------------------
//
// The dashboard adds the commit rhythm (streak and by-hour curve), read from
// the authored commits on each repository's default branch: owned non-fork
// repositories, private included, plus other people's repositories the
// viewer has committed to (found through yearly contribution summaries).

// Repositories whose commits stay out of the streak and the hour curve (they
// would still count as repositories). Empty by tanuj's call: the machine
// sources (gitgetstreak's daily job, exocortex's automatic saves) count too.
export const NOT_OWN_CODE = new Set([]);

// Repositories left out of the hour curve only: they still count in the
// streak and the totals. gitgetstreak's daily job commits at midnight, which
// would otherwise be the curve's peak.
export const NOT_IN_HOURS = new Set(["tanujp99/gitgetstreak"]);

const HISTORY_PAGES = 10; // up to 1000 authored commits per repository

const ME_QUERY = `query { viewer { id login createdAt } }`;

const HISTORY = `
history(first: 100, after: $after, author: {id: $id}) {
  pageInfo { hasNextPage endCursor }
  nodes { oid authoredDate }
}`;

const DASH_REPO_QUERY = `
query($cursor: String, $id: ID!, $after: String) {
  viewer {
    followers { totalCount }
    repositories(first: 100, after: $cursor, ownerAffiliations: OWNER) {
      pageInfo { hasNextPage endCursor }
      nodes {
        nameWithOwner
        isPrivate
        isFork
        stargazerCount
        languages(first: 30, orderBy: {field: SIZE, direction: DESC}) {
          edges { size node { name color } }
        }
        defaultBranchRef { target { ... on Commit { ${HISTORY} } } }
      }
    }
  }
}`;

const REPO_HISTORY_QUERY = `
query($owner: String!, $name: String!, $id: ID!, $after: String) {
  repository(owner: $owner, name: $name) {
    defaultBranchRef { target { ... on Commit { ${HISTORY} } } }
  }
}`;

// One contribution summary per calendar year since the account was made
// (GitHub caps each window at a year). Years are integers, so the query
// text carries nothing from outside.
function contributedQuery(fromYear, toYear) {
  const years = [];
  for (let y = fromYear; y <= toYear; y++) {
    years.push(
      `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", ` +
        `to: "${y}-12-31T23:59:59Z") { commitContributionsByRepository(maxRepositories: 100) ` +
        `{ repository { nameWithOwner isFork } } }`
    );
  }
  return `query { viewer { ${years.join(" ")} } }`;
}

const historyOf = (repo) => repo && repo.defaultBranchRef && repo.defaultBranchRef.target &&
  repo.defaultBranchRef.target.history;

// Remaining pages of one repository's authored commits, into `commits`.
async function moreHistory(nameWithOwner, id, after, commits, skipHours) {
  const [owner, name] = nameWithOwner.split("/");
  for (let page = 0; page < HISTORY_PAGES; page++) {
    const data = await graphql(REPO_HISTORY_QUERY, { owner, name, id, after });
    const h = historyOf(data.repository);
    if (!h) return;
    for (const c of h.nodes) {
      commits.set(c.oid, c.authoredDate);
      if (skipHours) skipHours.add(c.oid);
    }
    if (!h.pageInfo.hasNextPage) return;
    after = h.pageInfo.endCursor;
  }
}

export async function dashboardData() {
  const me = (await graphql(ME_QUERY, {})).viewer;
  if (me.login.toLowerCase() !== USER.toLowerCase()) {
    throw new CardError("GH_TOKEN belongs to another account");
  }
  const id = me.id;
  const firstYear = Number(String(me.createdAt).slice(0, 4)) || new Date().getUTCFullYear();
  const thisYear = new Date().getUTCFullYear();

  // Owned repositories with their first page of authored commits
  const repos = [];
  let viewer;
  const pages = (async () => {
    let cursor = null;
    for (let page = 0; page < 20; page++) {
      viewer = (await graphql(DASH_REPO_QUERY, { cursor, id, after: null })).viewer;
      repos.push(...viewer.repositories.nodes);
      if (!viewer.repositories.pageInfo.hasNextPage) break;
      cursor = viewer.repositories.pageInfo.endCursor;
    }
  })();
  const [, prs, contributed] = await Promise.all([
    pages,
    prCounts(),
    graphql(contributedQuery(Math.min(firstYear, thisYear), thisYear), {}),
  ]);

  const own = repos.filter((r) => !r.isFork);
  const owned = new Set(repos.map((r) => r.nameWithOwner.toLowerCase()));
  const counts = (name) => !NOT_OWN_CODE.has(name.toLowerCase());

  const inHours = (name) => !NOT_IN_HOURS.has(name.toLowerCase());

  const commits = new Map(); // oid -> authoredDate; an oid counts once
  const noHours = new Set(); // oids from NOT_IN_HOURS repositories
  const todo = [];
  for (const r of own) {
    const h = historyOf(r);
    if (!h || !counts(r.nameWithOwner)) continue;
    for (const c of h.nodes) {
      commits.set(c.oid, c.authoredDate);
      if (!inHours(r.nameWithOwner)) noHours.add(c.oid);
    }
    if (h.pageInfo.hasNextPage) todo.push([r.nameWithOwner, h.pageInfo.endCursor]);
  }
  const others = new Set();
  for (const year of Object.values(contributed.viewer || {})) {
    for (const { repository: r } of year.commitContributionsByRepository || []) {
      const key = r.nameWithOwner.toLowerCase();
      if (!r.isFork && !owned.has(key) && counts(key)) others.add(r.nameWithOwner);
    }
  }
  for (const name of others) todo.push([name, null]);

  // A repository that can't be read (gone, or access withdrawn) is skipped,
  // not fatal: the rest of the card still stands.
  await Promise.all(todo.map(async ([name, after]) => {
    try {
      await moreHistory(name, id, after, commits, inHours(name) ? null : noHours);
    } catch (err) {
      console.error(`dashboard: history skipped for one repository: ${err && err.message}`);
    }
  }));

  return {
    stats: summarise(viewer, own, prs),
    langs: languageTotals(own),
    commitDates: [...commits.values()],
    hourDates: [...commits].filter(([oid]) => !noHours.has(oid)).map(([, d]) => d),
  };
}
