// SVG rendering for the dashboard: one fixed 800×640 (5:4) panel holding pull
// requests, the commit streak, languages and the by-hour commit curve.
// Pure functions: data in, string out.
//
// Theme: tanujp.com's dark theme, with its accent. The panel is the
// portfolio's shell (card colour, sunk with its inset shadow); the four cards
// are raised with the portfolio's panel shadow, and they share the shell's
// colour, which is what lets that shadow read. Everything inside a card is
// flat: tinted boxes, no shadow.

import { USER, escape, colour, prBar, PR_BAR_H } from "./svg.js";

export const W = 800;
export const H = 640;

// tanujp.com, dark theme (online-portfolio src/app/globals.css)
const SURFACE = "#3a3f53"; // --card-bg: the shell and every card
const FG = "#fafafd"; // --foreground
const MUTED = "#adafb9"; // --foreground at 60% on the surface
const ACCENT = "#ca5074"; // tanuj's profile accent
const OTHER = "#5f6478"; // --button-bg, for "Other" languages
const LIGHT = "#454a62"; // shadow highlight
const DARK = "#0f121b"; // shadow
const SUNK = "#1a1d28"; // shell's inset shadow
// The PR bar in the dashboard's own palette: merged is the full accent, open
// the accent lifted 40% toward the foreground, closed-unmerged the muted
// button grey. The track is white/5 on the surface (as the other tracks),
// flattened to one colour because the shared bar takes no opacity.
const PR_BAR = { merged: ACCENT, open: "#dd94ab", closed: OTHER, track: "#444a5c" };

const PAD = 24; // shell padding
const GAP = 20; // between cards
const IN = 20; // card padding
const R_SHELL = 28; // rounded-shell 1.75rem
const R_CARD = 16; // rounded-card 1rem
const R_BOX = 12; // rounded-box 0.75rem
const TOP_LANGS = 7;
const LEGEND_H = 30; // one flat tile per language in the legend
const LEGEND_MAX = 13; // characters that fit beside the percentage on a tile
const SHORT = { "Jupyter Notebook": "Jupyter" };
const legendName = (s) => {
  const t = SHORT[s] || s;
  return t.length > LEGEND_MAX ? `${t.slice(0, LEGEND_MAX - 1)}…` : t;
};

const FONT =
  '"Bricolage Grotesque","Segoe UI",Ubuntu,-apple-system,BlinkMacSystemFont,' +
  '"Noto Sans",Helvetica,Arial,sans-serif';

const STYLE =
  "<style>" +
  `text{font-family:${FONT};fill:${FG}}` +
  ".name{font-size:20px;font-weight:800;font-stretch:125%}" +
  `.tag{font-size:12px;fill:${MUTED}}` +
  ".h{font-size:15px;font-weight:700;font-stretch:125%}" +
  `.sub{font-size:11px;fill:${MUTED}}` +
  `.num{font-size:24px;font-weight:800;font-stretch:125%;fill:${ACCENT};font-variant-numeric:tabular-nums}` +
  ".plain{font-size:20px;font-weight:700;font-variant-numeric:tabular-nums}" +
  `.huge{font-size:60px;font-weight:900;font-stretch:125%;fill:${ACCENT};font-variant-numeric:tabular-nums}` +
  ".lbl{font-size:12px}" +
  `.cap{font-size:11px;fill:${MUTED}}` +
  ".pct{font-size:12px;font-weight:600;font-variant-numeric:tabular-nums}" +
  `.axis{font-size:10px;fill:${MUTED};font-variant-numeric:tabular-nums}` +
  ".fade{animation:fade .9s ease-in-out backwards}" +
  ".grow{animation:grow 1.2s ease-in-out backwards;transform-box:fill-box;transform-origin:left}" +
  "@keyframes fade{from{opacity:0}}" +
  "@keyframes grow{from{transform:scaleX(0)}}" +
  "@media (prefers-reduced-motion:reduce){*{animation:none!important}}" +
  "</style>";

// box-shadow as SVG filters. blur radius r -> stdDeviation r/2.
function outer(dx, dy, blur, c, a, out) {
  return (
    `<feGaussianBlur in="SourceAlpha" stdDeviation="${blur / 2}"/>` +
    `<feOffset dx="${dx}" dy="${dy}" result="${out}o"/>` +
    `<feFlood flood-color="${c}" flood-opacity="${a}"/>` +
    `<feComposite in2="${out}o" operator="in" result="${out}"/>`
  );
}
function inset(dx, dy, blur, c, a, out) {
  return (
    `<feComponentTransfer in="SourceAlpha" result="${out}i">` +
    '<feFuncA type="table" tableValues="1 0"/></feComponentTransfer>' +
    `<feGaussianBlur in="${out}i" stdDeviation="${blur / 2}"/>` +
    `<feOffset dx="${dx}" dy="${dy}" result="${out}o"/>` +
    `<feFlood flood-color="${c}" flood-opacity="${a}"/>` +
    `<feComposite in2="${out}o" operator="in"/>` +
    `<feComposite in2="SourceAlpha" operator="in" result="${out}"/>`
  );
}

const DEFS =
  "<defs>" +
  // --shadow-main (dark): the shell, sunk into the page
  '<filter id="main" x="0" y="0" width="100%" height="100%">' +
  inset(5, 5, 10, SUNK, 0.93, "a") +
  inset(-5, -5, 5, LIGHT, 0.88, "b") +
  '<feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="a"/><feMergeNode in="b"/></feMerge>' +
  "</filter>" +
  // --shadow-panel (dark): a card raised off a surface of its own colour
  '<filter id="panel" x="-5%" y="-5%" width="110%" height="110%">' +
  outer(-3, -3, 6, LIGHT, 0.65, "a") +
  outer(3, 3, 6, DARK, 0.25, "b") +
  inset(-3, -3, 6, DARK, 0.25, "c") +
  inset(3, 3, 6, LIGHT, 1, "d") +
  '<feMerge><feMergeNode in="a"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/>' +
  '<feMergeNode in="c"/><feMergeNode in="d"/></feMerge>' +
  "</filter>" +
  `<linearGradient id="curve" x1="0" y1="0" x2="0" y2="1">` +
  `<stop offset="0" stop-color="${ACCENT}" stop-opacity=".35"/>` +
  `<stop offset="1" stop-color="${ACCENT}" stop-opacity="0"/>` +
  "</linearGradient>" +
  "</defs>";

const n = (x) => Number(x) || 0;
const f1 = (x) => (Math.round(x * 10) / 10).toString();

// size: optional px override of the class's font-size (from fit()).
const text = (x, y, cls, s, anchor, size) =>
  `<text x="${f1(x)}" y="${f1(y)}" class="${cls}"` +
  (anchor ? ` text-anchor="${anchor}"` : "") +
  (size ? ` style="font-size:${size}px"` : "") + `>${s}</text>`;

// Text width, estimated on the widest fallback we can land on (Arial/
// Helvetica advance widths, in em), rounded up: GitHub's image proxy never
// loads Bricolage, and stretch is counted though the fallbacks ignore it.
// [px, bold, stretched] per class.
export const CLASSES = {
  name: [20, 1, 1], tag: [12, 0, 0], h: [15, 1, 1], sub: [11, 0, 0], num: [24, 1, 1],
  plain: [20, 1, 0], huge: [60, 1, 1], lbl: [12, 0, 0], cap: [11, 0, 0], pct: [12, 1, 0],
  axis: [10, 0, 0],
};
function em(ch) {
  if (/[0-9]/.test(ch)) return 0.556;
  if (/[ .,:;'!|·ijlft]/.test(ch)) return 0.333;
  if (/[mw%MW—@]/.test(ch)) return 0.944;
  if (/[A-Z]/.test(ch)) return 0.722;
  return 0.611; // other lowercase, dashes, symbols
}
const unescape = (s) => String(s).replace(/&(lt|gt|amp|quot|#39);/g, "x");
export function textWidth(s, cls, size) {
  const [px, bold, stretch] = CLASSES[cls];
  let w = 0;
  for (const ch of unescape(s)) w += em(ch);
  return w * (size || px) * (bold ? 1.1 : 1) * (stretch ? 1.25 : 1);
}
// null if s fits maxW at the class size, else the largest whole px that does.
function fit(s, cls, maxW) {
  const px = CLASSES[cls][0];
  if (textWidth(s, cls) <= maxW) return null;
  return Math.max(6, Math.floor((px * maxW) / textWidth(s, cls)));
}

// Flat box: the portfolio's tinted inner box (white/5 or accent/5).
const box = (x, y, w, h, tint = "#ffffff") =>
  `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" rx="${R_BOX}" ` +
  `fill="${tint}" fill-opacity=".05"/>`;

// A raised card with its heading; body() draws inside the padding.
function card(x, y, w, h, title, sub, body) {
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${R_CARD}" ` +
    `fill="${SURFACE}" filter="url(#panel)"/>` +
    text(x + IN, y + IN + 15, "h", escape(title)) +
    (sub ? text(x + w - IN, y + IN + 14, "sub", escape(sub), "end") : "") +
    `<g class="fade">${body(x + IN, y + IN + 32, w - 2 * IN, h - 2 * IN - 32)}</g>`
  );
}

// Merged as a share of the authored pull requests that are closed.
const mergeRate = (d) => Math.round((100 * n(d.merged)) / Math.max(n(d.prs) - n(d.open), 1));

// Number tile: value over a caption, centred.
// vs: optional px size for the value (from fit()).
function tile(x, y, w, h, value, caption, accent, vs) {
  return (
    box(x, y, w, h, accent ? ACCENT : "#ffffff") +
    text(x + w / 2, y + h / 2 + 4, accent ? "num" : "plain", value, "middle", vs) +
    text(x + w / 2, y + h / 2 + 22, "cap", escape(caption), "middle")
  );
}

function statsBody(d) {
  const prs = n(d.prs), merged = n(d.merged), open = n(d.open), reviews = n(d.reviews);
  return (x, y, w, h) => {
    // Two tile rows with the stats card's PR bar between them, spanning the
    // card's padded width: the pull request numbers, then the bar, then the
    // account. Each row shares one value size, shrunk only if the row's
    // widest number wouldn't fit its tile.
    const g = 10, bg = 12, th = (h - 2 * bg - PR_BAR_H) / 2;
    const priv = n(d.private) ? `repos · ${n(d.private)} private` : "repos";
    const top = [[prs, "authored"], [merged, "merged"], [open, "open"], [reviews, "reviews"]];
    const bottom = [[n(d.repos), priv], [n(d.stars), "stars"], [n(d.followers), "followers"]];
    const by = y + th + bg;
    const row = (items, ty, accent) => {
      const tw = (w - (items.length - 1) * g) / items.length, iw = tw - 4;
      const vc = accent ? "num" : "plain";
      const vs = Math.min(...items.map(([v]) => fit(String(v), vc, iw) || CLASSES[vc][0]));
      return items.map(([v, c], i) => tile(x + i * (tw + g), ty, tw, th, v, c, accent,
        vs < CLASSES[vc][0] ? vs : null)).join("");
    };
    return row(top, y, true) + prBar(d, by, x, w, PR_BAR) + row(bottom, by + PR_BAR_H + bg, false);
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// "2026-12-14" -> "Dec 14" (or "Dec 14, 2025" with the year)
function day(key, withYear) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
  if (!m) return "";
  const s = `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}`;
  return withYear ? `${s}, ${m[1]}` : s;
}
const days = (k) => `${k} ${k === 1 ? "day" : "days"}`;

// Day-cell intensity: level 1-4 of the busiest day's count (0 = no commits).
const LEVELS = [0.3, 0.55, 0.8, 1];
export const cellLevel = (c, top) => (c > 0 && top > 0 ? Math.min(4, Math.ceil((4 * c) / top)) : 0);

function streakBody(s) {
  return (x, y, w, h) => {
    const cur = n(s.current);
    const note = cur
      ? `since ${day(s.currentStart, true)}`
      : s.lastDay ? `last commit ${day(s.lastDay, true)}` : "no commits yet";
    // Two boxes, three lines each (value / what / when). Every line is
    // shrunk to the box's inner width; the box clips as a backstop.
    const g = 10, bh = 78, bw = (w - g) / 2, by = y + h - bh, ip = 14;
    const since = s.firstDay ? `since ${s.firstDay.slice(0, 4)}` : "—";
    const most = n(s.busiest);
    const busiest = `${most} ${most === 1 ? "commit" : "commits"}`;
    const small = (bx, id, value, what, when) => {
      const iw = bw - 2 * ip;
      const line = (dy, cls, str) => text(bx + ip, by + dy, cls, escape(str), null, fit(str, cls, iw));
      return (
        box(bx, by, bw, bh) +
        `<clipPath id="${id}"><rect x="${f1(bx)}" y="${f1(by)}" width="${f1(bw)}" ` +
        `height="${bh}" rx="${R_BOX}"/></clipPath><g clip-path="url(#${id})">` +
        line(28, "plain", value) + line(48, "cap", what) + line(64, "cap", when) + "</g>"
      );
    };
    // Last 14 days as two weeks of squares, right-aligned, today last
    const sq = 16, sg = 6, gw = 7 * sq + 6 * sg, gx = x + w - gw;
    const recent = Array.isArray(s.recent) ? s.recent.slice(-14) : [];
    // Calendar-style: each day's strength is its commit count against the
    // busiest day in the window, in four flat steps; no commits, the track.
    const counts = recent.map((v) => Math.max(0, Number(v) || 0));
    const top = Math.max(0, ...counts);
    const cells = counts.map((c, i) =>
      `<rect x="${f1(gx + (i % 7) * (sq + sg))}" y="${f1(y + 8 + Math.floor(i / 7) * (sq + sg))}" ` +
      `width="${sq}" height="${sq}" rx="4" ` +
      (c ? `fill="${ACCENT}" fill-opacity="${LEVELS[cellLevel(c, top) - 1]}"/>`
        : 'fill="#ffffff" fill-opacity="0.05"/>')).join("");
    // The big number keeps clear of the squares, the line under it clear of
    // "last 14 days".
    const last = "last 14 days", lastW = recent.length ? textWidth(last, "cap") + 12 : 0;
    const big = String(cur), under = `${cur === 1 ? "day" : "days"} in a row · ${note}`;
    return (
      cells +
      (recent.length ? text(x + w, y + 74, "cap", last, "end") : "") +
      text(x, y + 50, "huge", big, null, fit(big, "huge", recent.length ? gx - 12 - x : w)) +
      text(x + 4, y + 74, "lbl", escape(under), null, fit(under, "lbl", w - 4 - lastW)) +
      // The busiest day sits where the longest streak was
      small(x, "sk1", busiest, "busiest day", day(s.busiestDay, true) || "—") +
      small(x + bw + g, "sk2", days(n(s.days)), "days with commits", since)
    );
  };
}

function languagesBody(langs) {
  const ranked = Object.entries(langs || {}).sort((a, b) => n(b[1][0]) - n(a[1][0]));
  const total = ranked.reduce((s, [, [size]]) => s + n(size), 0) || 1;
  const top = ranked.slice(0, TOP_LANGS).map(([name, [size, c]]) => [name, n(size) / total, colour(c)]);
  const rest = 1 - top.reduce((s, [, f]) => s + f, 0);
  if (ranked.length > TOP_LANGS && rest >= 0.0005) top.push(["Other", rest, OTHER]);
  return (x, y, w, h) => {
    const out = [
      `<clipPath id="lang"><rect x="${x}" y="${y}" width="${w}" height="10" rx="5"/></clipPath>`,
      `<rect x="${x}" y="${y}" width="${w}" height="10" rx="5" fill="#ffffff" fill-opacity=".05"/>`,
      '<g clip-path="url(#lang)"><g class="grow">',
    ];
    let bx = x;
    for (const [, frac, c] of top) {
      const bw = w * frac;
      if (bw > 0) out.push(`<rect x="${f1(bx)}" y="${y}" width="${f1(bw)}" height="10" fill="${c}"/>`);
      bx += bw;
    }
    out.push("</g></g>");
    const colGap = 16, colW = (w - colGap) / 2, rows = 4, rowH = (h - 26) / rows;
    top.forEach(([name, frac, c], i) => {
      const col = Math.floor(i / rows), row = i % rows;
      const lx = x + col * (colW + colGap);
      const ty = y + 26 + row * rowH + (rowH - LEGEND_H) / 2;
      const ly = ty + LEGEND_H / 2 + 4;
      // Each entry on its own flat tile, tinted with its language's colour
      out.push(
        `<rect x="${f1(lx)}" y="${f1(ty)}" width="${f1(colW)}" height="${LEGEND_H}" rx="8" ` +
          `fill="${c}" fill-opacity=".1"/>` +
          `<circle cx="${f1(lx + 15)}" cy="${f1(ly - 4)}" r="5" fill="${c}"/>` +
          text(lx + 28, ly, "lbl", escape(legendName(name))) +
          text(lx + colW - 10, ly, "pct", `${(100 * frac).toFixed(1)}%`, "end")
      );
    });
    return out.join("");
  };
}

// Smooth curve through the points (Catmull-Rom as cubic Béziers), with the
// control points held inside the plot so it never dips below the baseline.
function smooth(pts, top, bottom) {
  const clamp = (v) => Math.min(Math.max(v, top), bottom);
  let d = `M${f1(pts[0][0])},${f1(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1];
    const p3 = pts[Math.min(i + 2, pts.length - 1)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, clamp(p1[1] + (p2[1] - p0[1]) / 6)];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, clamp(p2[1] - (p3[1] - p1[1]) / 6)];
    d += `C${f1(c1[0])},${f1(c1[1])} ${f1(c2[0])},${f1(c2[1])} ${f1(p2[0])},${f1(p2[1])}`;
  }
  return d;
}

function hoursBody(hours) {
  const hrs = Array.from({ length: 24 }, (_, i) => n((hours || [])[i]));
  const max = Math.max(...hrs, 1);
  return (x, y, w, h) => {
    const px = x + 14, pw = w - 28, pt = y + 14, pb = y + h - 30;
    // 25 points: midnight closes the day, so the curve wraps cleanly
    const pts = [...hrs, hrs[0]].map((v, i) => [px + (pw * i) / 24, pb - ((pb - pt) * v) / max]);
    const line = smooth(pts, pt, pb);
    const out = [box(x, y, w, h)];
    for (const hr of [6, 12, 18]) {
      const gx = f1(px + (pw * hr) / 24);
      out.push(
        `<line x1="${gx}" x2="${gx}" y1="${pt}" y2="${pb}" stroke="#ffffff" ` +
          'stroke-opacity=".08" stroke-dasharray="2 3"/>'
      );
    }
    out.push(
      `<path d="${line}L${f1(px + pw)},${pb}L${px},${pb}Z" fill="url(#curve)"/>`,
      `<path d="${line}" fill="none" stroke="${ACCENT}" stroke-width="2" stroke-linejoin="round"/>`,
      `<line x1="${px}" x2="${f1(px + pw)}" y1="${pb}" y2="${pb}" stroke="#ffffff" stroke-opacity=".12"/>`
    );
    if (hrs.some((v) => v)) {
      const peak = hrs.indexOf(Math.max(...hrs));
      out.push(`<circle cx="${f1(pts[peak][0])}" cy="${f1(pts[peak][1])}" r="4" fill="${ACCENT}"/>`);
    }
    for (const hr of [0, 6, 12, 18, 24]) {
      out.push(text(px + (pw * hr) / 24, pb + 18, "axis", String(hr).padStart(2, "0"), "middle"));
    }
    return out.join("");
  };
}

// d: { stats, langs, rhythm: { hours, streak } }
export function dashboardSvg(d) {
  const stats = d.stats || {}, rhythm = d.rhythm || {}, streak = rhythm.streak || {};
  const hrs = (rhythm.hours || []).map(n);
  const peak = hrs.some((v) => v) ? hrs.indexOf(Math.max(...hrs)) : null;
  const cw = (W - 2 * PAD - GAP) / 2;
  const top = PAD + 44;
  const ch = (H - top - PAD - GAP) / 2;
  const x2 = PAD + cw + GAP, y2 = top + ch + GAP;
  // The subtitle counts what the curve counts (gitgetstreak is off the curve)
  const commits = hrs.reduce((a, b) => a + b, 0);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" ` +
    `viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t">` +
    `<title id="t">${USER} — GitHub dashboard</title>${STYLE}${DEFS}` +
    `<rect width="${W}" height="${H}" rx="${R_SHELL}" fill="${SURFACE}" filter="url(#main)"/>` +
    text(PAD + 4, PAD + 22, "name", USER) +
    text(W - PAD - 4, PAD + 21, "tag", "GitHub", "end") +
    card(PAD, top, cw, ch, "Pull requests", `${mergeRate(stats)}% merge rate`, statsBody(stats)) +
    card(x2, top, cw, ch, "Commit streak", "all sources", streakBody(streak)) +
    card(PAD, y2, cw, ch, "Languages", "by code size", languagesBody(d.langs)) +
    card(x2, y2, cw, ch, "Commits by hour",
      peak === null ? "Central time"
        : `${commits} commits · peak ${String(peak).padStart(2, "0")}:00 Central`,
      hoursBody(hrs)) +
    "</svg>\n"
  );
}

// In place of the dashboard when the data can't be fetched: same size and
// shell, so the README layout holds. Never carries upstream text.
export function dashboardErrorSvg() {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" ` +
    `viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t">` +
    `<title id="t">${USER} — GitHub dashboard</title>${STYLE}${DEFS}` +
    `<rect width="${W}" height="${H}" rx="${R_SHELL}" fill="${SURFACE}" filter="url(#main)"/>` +
    text(PAD + 4, PAD + 22, "name", USER) +
    text(W / 2, H / 2, "lbl", "Numbers unavailable right now; retrying within minutes.", "middle") +
    "</svg>\n"
  );
}
