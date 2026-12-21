// SVG rendering for the profile cards. Pure functions: data in, string out.
//
// A port of generate_cards.py (profile-cards-tanujp99): same layout, same
// gitshine material palette, so the cards pair with the activity graph.

export const USER = "tanujp99";

// Layout
const W = 450; // README shows both cards side by side
const H = 232; // both cards share one height
const PAD = 24;
const RADIUS = 12;
const TOP_LANGS = 7; // plus an "Other" slot makes a 2 x 4 legend

// gitshine material palette
const BG = "#263238";
const TEAL = "#80cbc4";
const ORANGE = "#ffab91";
const MUTED = "#b0bec5";
const WHITE = "#ffffff";
const TRACK = "#37474f"; // empty bar track
export const SLATE = "#546e7a"; // closed-unmerged slice and "Other"

const FONT =
  '"Segoe UI",Ubuntu,-apple-system,BlinkMacSystemFont,"Noto Sans",Helvetica,Arial,sans-serif';

const STYLE =
  "<style>" +
  `text{font-family:${FONT}}` +
  `.title{font-size:18px;font-weight:600;fill:${TEAL}}` +
  `.sub{font-size:12px;fill:${MUTED}}` +
  `.rule{stroke:${TEAL};stroke-opacity:.35;stroke-dasharray:2 3}` +
  `.big{font-size:30px;font-weight:700;fill:${WHITE};font-variant-numeric:tabular-nums}` +
  `.cap{font-size:11px;font-weight:600;letter-spacing:.08em;fill:${MUTED}}` +
  `.val{font-size:17px;font-weight:700;fill:${WHITE};font-variant-numeric:tabular-nums}` +
  `.lbl{font-size:13px;fill:${MUTED}}` +
  `.pct{font-size:13px;font-weight:600;fill:${WHITE};font-variant-numeric:tabular-nums}` +
  ".fade{animation:fade .9s ease-in-out backwards}" +
  ".grow{animation:grow 1.2s ease-in-out backwards;transform-box:fill-box;transform-origin:left}" +
  "@keyframes fade{from{opacity:0}}" +
  "@keyframes grow{from{transform:scaleX(0)}}" +
  "@media (prefers-reduced-motion:reduce){*{animation:none!important}}" +
  "</style>";

export function escape(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Only #rgb / #rrggbb colours reach an attribute; anything else is slate.
export function colour(c) {
  return /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(c || "") ? c : SLATE;
}

const n = (x) => Number(x) || 0;
const r0 = (x) => String(Math.round(x));
const r1 = (x) => x.toFixed(1);

function rule(y) {
  return `<line x1="${PAD}" x2="${W - PAD}" y1="${y}" y2="${y}" class="rule"/>`;
}

function card(title, subtitle, body) {
  let head =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" ` +
    `viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t">` +
    `<title id="t">${escape(title)}</title>${STYLE}` +
    `<rect width="${W}" height="${H}" rx="${RADIUS}" fill="${BG}"/>` +
    `<text x="${PAD}" y="38" class="title">${escape(title)}</text>`;
  if (subtitle) {
    head +=
      `<text x="${W - PAD}" y="38" class="sub" text-anchor="end">` +
      `${escape(subtitle)}</text>`;
  }
  head += rule(52);
  return head + body + "</svg>\n";
}

// Rounded horizontal bar made of [fraction, colour] segments. x0 and width
// default to the card's padded row; the dashboard passes its own.
function bar(y, height, parts, clipId, x0 = PAD, width = W - 2 * PAD, track = TRACK) {
  const r = height / 2;
  const out = [
    `<clipPath id="${clipId}"><rect x="${x0}" y="${y}" width="${width}" ` +
      `height="${height}" rx="${r}"/></clipPath>`,
    `<rect x="${x0}" y="${y}" width="${width}" height="${height}" ` +
      `rx="${r}" fill="${track}"/>`,
    `<g clip-path="url(#${clipId})"><g class="grow">`,
  ];
  let x = x0;
  for (const [frac, c] of parts) {
    const w = width * frac;
    if (!(w > 0)) continue;
    out.push(
      `<rect x="${r1(x)}" y="${y}" width="${r1(w)}" ` +
        `height="${height}" fill="${colour(c)}"/>`
    );
    x += w;
  }
  out.push("</g></g>");
  return out.join("");
}

// The pull-request bar: merged, open, then closed-unmerged, each as a share
// of everything authored, 8px high and fully rounded. Shared by the stats
// card and the dashboard so both draw it the same way. The colours default to
// the stats card's; the dashboard passes its own palette.
export const PR_BAR_H = 8;
export const PR_COLOURS = { merged: ORANGE, open: TEAL, closed: SLATE, track: TRACK };
export function prBar(d, y, x0, width, colours = PR_COLOURS) {
  const prs = n(d.prs), merged = n(d.merged), open = n(d.open);
  const closed = Math.max(prs - merged - open, 0);
  const total = Math.max(prs, 1);
  return bar(y, PR_BAR_H, [
    [merged / total, colours.merged],
    [open / total, colours.open],
    [closed / total, colours.closed],
  ], "prbar", x0, width, colours.track);
}

// d: { prs, merged, open, repos, private, stars, followers }
export function statsSvg(d) {
  const prs = n(d.prs), merged = n(d.merged), open = n(d.open);
  const rate = Math.round((100 * merged) / Math.max(prs - open, 1));

  // Three headline numbers, the colours keyed to the bar below
  const cols = [
    [prs, "AUTHORED", WHITE],
    [merged, "MERGED", ORANGE],
    [open, "OPEN", TEAL],
  ];
  const colW = (W - 2 * PAD) / 3;
  const body = ['<g class="fade">'];
  cols.forEach(([num, cap, c], i) => {
    const x = r0(PAD + i * colW);
    body.push(
      `<text x="${x}" y="94" class="big" style="fill:${c}">${num}</text>` +
        `<text x="${x}" y="114" class="cap">${cap}</text>`
    );
  });
  body.push("</g>");

  body.push(prBar(d, 130));
  body.push(
    `<text x="${PAD}" y="156" class="lbl">pull requests</text>` +
      `<text x="${W - PAD}" y="156" class="lbl" text-anchor="end">` +
      `<tspan class="pct">${rate}%</tspan> of closed merged</text>`
  );

  body.push(rule(174));

  // Footer row: repositories (private counted, never named), stars, followers
  const priv = n(d.private) ? ` · ${n(d.private)} private` : "";
  const foot = [
    [n(d.repos), "repos" + priv],
    [n(d.stars), "stars"],
    [n(d.followers), "followers"],
  ];
  const slots = [[PAD, "start"], [W / 2 + 40, "middle"], [W - PAD, "end"]];
  body.push('<g class="fade">');
  foot.forEach(([num, label], i) => {
    const [x, anchor] = slots[i];
    body.push(
      `<text x="${x}" y="206" class="lbl" text-anchor="${anchor}">` +
        `<tspan class="val">${num}</tspan> ${escape(label)}</text>`
    );
  });
  body.push("</g>");

  return card(`${USER} — at a glance`, "GitHub", body.join(""));
}

// langs: { name: [bytes, colour] }
export function languagesSvg(langs) {
  const ranked = Object.entries(langs).sort((a, b) => b[1][0] - a[1][0]);
  const total = ranked.reduce((s, [, [size]]) => s + size, 0) || 1;
  const top = ranked
    .slice(0, TOP_LANGS)
    .map(([name, [size, c]]) => [name, size / total, c]);
  const rest = 1 - top.reduce((s, [, f]) => s + f, 0);
  if (rest >= 0.0005) top.push(["Other", rest, SLATE]);

  const body = [bar(70, 10, top.map(([, f, c]) => [f, c]), "langbar")];

  // Legend: two columns, filled down then across
  const colW = (W - 2 * PAD) / 2;
  const rows = Math.max(Math.floor((top.length + 1) / 2), 1);
  body.push('<g class="fade">');
  top.forEach(([name, frac, c], i) => {
    const col = Math.floor(i / rows), row = i % rows;
    const x = PAD + col * colW;
    const y = 112 + row * 30;
    const right = x + colW - (col === 0 ? 16 : 0);
    body.push(
      `<circle cx="${r0(x + 5)}" cy="${y - 4.5}" r="5" fill="${colour(c)}"/>` +
        `<text x="${r0(x + 18)}" y="${y}" class="lbl">${escape(name)}</text>` +
        `<text x="${r0(right)}" y="${y}" class="pct" ` +
        `text-anchor="end">${(100 * frac).toFixed(1)}%</text>`
    );
  });
  body.push("</g>");

  return card("Most used languages", "by code size", body.join(""));
}

// Shown in place of a card when the data can't be fetched. Never carries
// upstream text, so nothing from the request or the token can leak into it.
export function errorSvg(title) {
  return card(
    title,
    "",
    `<text x="${PAD}" y="${H / 2 + 10}" class="lbl">` +
      "Numbers unavailable right now; retrying within minutes.</text>"
  );
}
