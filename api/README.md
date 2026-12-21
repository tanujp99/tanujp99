# Profile cards

The two cards on the profile README are drawn by this folder, served by Vercel
from this repo. No dependencies, no build step.

| URL | Card |
| --- | --- |
| `/api/stats` | at a glance: pull requests, repositories, stars, followers |
| `/api/top-langs` | most used languages by code size |

Numbers are asked as the token's owner (the GraphQL `viewer`), so private
repositories and private pull requests count. Private repositories are counted,
never named. Forks are left out of repositories, stars and languages.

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

## Local check

```
npm test
```

Renders both cards against mocked GitHub responses (no network, no token) and
checks each is well-formed SVG with the expected numbers and cache headers.
