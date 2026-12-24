// The standalone server: what it serves, and how long it keeps a card.

import assert from "node:assert/strict";
import { test } from "node:test";
import { makeServer } from "../server.js";
import { serveCard } from "../api/_lib/respond.js";

const HOUR = 3600_000;

async function setup(load) {
  const clock = { t: 0 };
  const server = makeServer({ "/api/x": serveCard("x", load, (n) => `<svg>${n}</svg>`, () => "<svg>error</svg>") }, () => clock.t);
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  const text = async (path = "/api/x") => (await fetch(base + path)).text();
  return { clock, base, text, close: () => server.close() };
}

const settle = () => new Promise((ok) => setTimeout(ok, 20));

test("server: a crowd draws a card once, and it is kept for an hour", async () => {
  let n = 0;
  const s = await setup(async () => { await settle(); return ++n; });
  assert.deepEqual(await Promise.all([s.text(), s.text(), s.text()]), Array(3).fill("<svg>1</svg>"));
  s.clock.t = HOUR - 1;
  assert.equal(await s.text(), "<svg>1</svg>");
  assert.equal(n, 1);
  s.close();
});

test("server: an old card is sent at once while a new one is drawn", async () => {
  let n = 0;
  const s = await setup(async () => ++n);
  await s.text();
  s.clock.t = HOUR + 1;
  assert.equal(await s.text(), "<svg>1</svg>");
  await settle();
  assert.equal(await s.text(), "<svg>2</svg>");
  s.close();
});

test("server: GitHub failing doesn't replace a good card, and isn't asked again for five minutes", async (t) => {
  t.mock.method(console, "error", () => {});
  let n = 0, down = false;
  const s = await setup(async () => { n++; if (down) throw new Error("down"); return n; });
  await s.text();
  down = true;
  s.clock.t = HOUR + 1;
  await s.text(); await settle();
  assert.equal(await s.text(), "<svg>1</svg>");
  await settle();
  assert.equal(n, 2);
  s.clock.t += 5 * 60_000; down = false;
  await s.text(); await settle();
  assert.equal(await s.text(), "<svg>3</svg>");
  s.close();
});

test("server: with nothing kept, a failure shows the error card and clears in five minutes", async (t) => {
  t.mock.method(console, "error", () => {});
  let down = true;
  const s = await setup(async () => { if (down) throw new Error("down"); return "ok"; });
  assert.equal(await s.text(), "<svg>error</svg>");
  down = false;
  assert.equal(await s.text(), "<svg>error</svg>");
  s.clock.t = 5 * 60_000;
  assert.equal(await s.text(), "<svg>ok</svg>");
  s.close();
});

test("server: only the cards and /health, only by GET", async () => {
  const s = await setup(async () => 1);
  const r = await fetch(`${s.base}/api/x?cache=1`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /^image\/svg\+xml/);
  assert.equal((await fetch(`${s.base}/health`)).status, 200);
  for (const p of ["/", "/api/_lib/github.js", "/constructor", "/api/x/"]) assert.equal((await fetch(s.base + p)).status, 404, p);
  assert.equal((await fetch(`${s.base}/api/x`, { method: "POST" })).status, 405);
  assert.equal(await (await fetch(`${s.base}/api/x`, { method: "HEAD" })).text(), "");
  s.close();
});
