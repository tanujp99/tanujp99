# Profile cards

The cards on the profile README are drawn by this folder, served by Vercel
from this repo. No dependencies, no build step.

| URL | Card |
| --- | --- |
| `/api/stats` | at a glance: pull requests, repositories, stars, followers |
| `/api/top-langs` | most used languages by code size |
| `/api/dashboard` | one fixed 800×640 (5:4) panel: pull requests, commit streak, languages, commits by hour |

Numbers are asked as the token's owner (the GraphQL `viewer`), so private
repositories and private pull requests count. Private repositories are counted,
never named. Forks are left out of repositories, stars and languages.

The dashboard's streak and hour curve come from authored commits on each
repository's default branch: owned non-fork repositories (private included)
and other people's repositories committed to, found through yearly
contribution summaries. Days and hours are read on Central time
(`America/Chicago`). Every source counts, the machine-made ones included
(`gitgetstreak`'s daily job and `exocortex`'s automatic saves); to leave a
repository out of both, add it to `NOT_OWN_CODE` in `_lib/github.js`. The
hour curve alone leaves out `gitgetstreak` (its job commits at midnight);
that list is `NOT_IN_HOURS`. Its colours are tanujp.com's dark
theme and accent; a sample is in `samples/dashboard.svg`.

Responses are cached for an hour (`s-maxage=3600`, stale for up to a day while
refreshing). If GitHub can't be reached, the card shows a short notice and is
retried after five minutes; the reason goes to the Vercel function log only.

## Setup

1. Create a classic GitHub token for tanujp99 with `repo` and `read:user`
   (`repo` is what lets private work count). It must belong to tanujp99;
   any other account gets the error card.
2. In Vercel, import `tanujp99/tanujp99`. Framework preset: Other. Leave the
   build and output settings empty.
3. Under Settings → Environment Variables, add `GH_TOKEN` with that token
   (Production). It is read at request time and never written anywhere else.
4. Deploy, then open `https://<domain>/api/stats` to check the card.
5. Put the domain into the two image URLs in the top-level `README.md`.

## Without Vercel

`node server.js` serves the same three cards on `127.0.0.1:3002` (`PORT` changes
the port), with a tunnel or proxy in front. It needs `GH_TOKEN` in its environment
and nothing else. It keeps each card for an hour itself, and keeps showing the
last good one for up to a day if GitHub can't be reached. `/health` says `ok`.

`ops/stats.service` runs it on aviary, tanuj's own server.

## Local check

```
npm test
```

Renders both cards against mocked GitHub responses (no network, no token) and
checks each is well-formed SVG with the expected numbers and cache headers.
