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
query($all: String!, $merged: String!, $open: String!) {
  all: search(query: $all, type: ISSUE) { issueCount }
  merged: search(query: $merged, type: ISSUE) { issueCount }
  open: search(query: $open, type: ISSUE) { issueCount }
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

export async function statsData() {
  const { viewer, own } = await viewerRepos();
  const base = `author:${USER} is:pr`;
  const prs = await graphql(PR_QUERY, {
    all: base,
    merged: `${base} is:merged`,
    open: `${base} is:open`,
  });
  return {
    prs: prs.all.issueCount,
    merged: prs.merged.issueCount,
    open: prs.open.issueCount,
    repos: own.length,
    private: own.filter((r) => r.isPrivate).length,
    stars: own.reduce((s, r) => s + r.stargazerCount, 0),
    followers: viewer.followers.totalCount,
  };
}

// { name: [bytes, colour] } across owned, non-fork repositories.
export async function languagesData() {
  const { own } = await viewerRepos();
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
