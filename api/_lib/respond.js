// Shared response handling: an SVG with an hour's cache on success, an
// error card with a short cache on failure. The error's detail goes to the
// server log only, never into the response.

import { errorSvg } from "./svg.js";

const OK_CACHE = "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400";
const ERR_CACHE = "public, max-age=300, s-maxage=300";

export function serveCard(title, load, render, fail = () => errorSvg(title)) {
  return async function handler(req, res) {
    let svg, cache;
    try {
      svg = render(await load());
      cache = OK_CACHE;
    } catch (err) {
      console.error(`${title}: ${err && err.message}`);
      svg = fail();
      cache = ERR_CACHE;
    }
    res.statusCode = 200;
    res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
    res.setHeader("Cache-Control", cache);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.end(svg);
  };
}
