// Serves the cards from any machine with Node, in place of Vercel.
// Listens on this machine only: a tunnel or proxy goes in front.
//
// Each card is drawn once and kept for as long as its Cache-Control says, so
// visitors never cause more than one round of GitHub requests per card. After
// that the old card is still sent straight away while a new one is drawn.

import http from "node:http";
import { pathToFileURL } from "node:url";
import dashboard from "./api/dashboard.js";
import stats from "./api/stats.js";
import topLangs from "./api/top-langs.js";

const CARDS = { "/api/dashboard": dashboard, "/api/stats": stats, "/api/top-langs": topLangs };

// Runs one of the Vercel functions and keeps what it sends.
async function draw(handler) {
  const headers = {};
  let body = "";
  await handler({}, {
    statusCode: 200,
    setHeader: (name, value) => { headers[name.toLowerCase()] = value; },
    end: (text) => { body = text; },
  });
  const seconds = (name) => Number(new RegExp(`(?:^|[ ,])${name}=(\\d+)`).exec(headers["cache-control"])?.[1] ?? 0);
  return { headers, body, fresh: seconds("s-maxage") * 1000, stale: seconds("stale-while-revalidate") * 1000 };
}

export function makeServer(cards = CARDS, now = Date.now) {
  const kept = new Map();      // path -> { card, at }
  const drawing = new Map();   // path -> promise, so a crowd draws a card once

  function redraw(path) {
    if (!drawing.has(path)) {
      drawing.set(path, draw(cards[path])
        .then((card) => {
          const old = kept.get(path);
          // A failed redraw (no stale time) doesn't replace a card that is still usable.
          if (!card.stale && old?.card.stale && now() < old.at + old.card.fresh + old.card.stale) {
            old.retry = now() + card.fresh;
            return old.card;
          }
          kept.set(path, { card, at: now(), retry: 0 });
          return card;
        })
        .finally(() => drawing.delete(path)));
    }
    return drawing.get(path);
  }

  function get(path) {
    const old = kept.get(path);
    const age = old ? now() - old.at : Infinity;
    if (old && age < old.card.fresh) return old.card;
    if (old && age < old.card.fresh + old.card.stale) {
      if (now() >= old.retry) redraw(path).catch(() => {});
      return old.card;
    }
    return redraw(path);
  }

  return http.createServer(async (req, res) => {
    const path = req.url.split("?")[0];
    const plain = (status, text) => {
      res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
      res.end(text);
    };
    if (req.method !== "GET" && req.method !== "HEAD") return plain(405, "Method not allowed\n");
    if (path === "/health") return plain(200, "ok\n");
    if (!Object.hasOwn(cards, path)) return plain(404, "Not found\n");
    try {
      const { headers, body } = await get(path);
      res.writeHead(200, { ...headers, "Content-Length": Buffer.byteLength(body) });
      res.end(req.method === "HEAD" ? undefined : body);
    } catch (err) {
      console.error(`${path}: ${err && err.message}`);
      plain(500, "Something went wrong\n");
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 3002);
  makeServer().listen(port, "127.0.0.1", () => console.log(`cards on http://127.0.0.1:${port}`));
}
