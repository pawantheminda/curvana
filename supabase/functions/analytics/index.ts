// @ts-nocheck  (VS Code doesn't know Supabase's Deno runtime; this only stops the editor's type warnings)
/* =====================================================================
   Curvana & Co — "analytics" Supabase Edge Function
   The numbers for the dashboard's Visitors tab, from Cloudflare Web
   Analytics, so nobody has to sign in to Cloudflare to see them.

   GET  …/functions/v1/analytics?period=today | 7d | 30d
   Answers only signed-in admins (public.is_admin(), with the caller's own
   sign-in). Everyone else gets 403.

   Secrets (Supabase → Edge Functions → Secrets; never in the website's
   files, the repository or the browser):
     CF_API_TOKEN    a Cloudflare API token with only "Account Analytics: Read"
     CF_ACCOUNT_ID   the Cloudflare account ID
     CF_SITE_TAG     the Web Analytics site tag of curvanaco.lk
   SUPABASE_URL and SUPABASE_ANON_KEY are given to every function by Supabase.

   The answer is kept for 10 minutes per period, so opening the tab often
   doesn't use up Cloudflare's API limit (300 questions per 5 minutes).
   Bots are left out, and so is /admin. Times are Sri Lanka time.
   Plain JavaScript (no TypeScript types), so it can also be tested in Node.
   ===================================================================== */

const CACHE_MS = 10 * 60 * 1000;
const TOP = 50;                       // rows per list sent to the dashboard (it shows 5, or 20)
const OFFSET_MIN = 330;               // Sri Lanka: UTC+05:30, no summer time
const OUR_HOSTS = /(^|\.)curvanaco\.lk$/i;
const PERIODS = { today: 1, "7d": 7, "30d": 30 };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS"
};

const cache = new Map();              // period → { at, body } or { at, promise }

function json(status, body, extra) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, CORS, extra || {})
  });
}

/* the caller is an admin: ask the database with their own sign-in */
async function isAdmin(req) {
  const auth = req.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+/i.test(auth)) return false;
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_ANON_KEY") || req.headers.get("apikey") || "";
  if (!url || !key) return false;
  try {
    const r = await fetch(url.replace(/\/+$/, "") + "/rest/v1/rpc/is_admin", {
      method: "POST",
      headers: { apikey: key, Authorization: auth, "Content-Type": "application/json" },
      body: "{}"
    });
    if (!r.ok) return false;
    return (await r.json()) === true;
  } catch (e) {
    return false;
  }
}

/* ---------- the period, in Sri Lanka time ---------- */
function localMidnightUTC(now, daysBack) {
  const local = new Date(now.getTime() + OFFSET_MIN * 60000);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - daysBack);
  return new Date(midnight - OFFSET_MIN * 60000);
}
function range(period, now) {
  const days = PERIODS[period];
  return { start: localMidnightUTC(now, days - 1), end: now, bucket: period === "today" ? "hour" : "day", days };
}

/* ---------- Cloudflare ---------- */
function gqlString(s) { return JSON.stringify(String(s)); }

function buildQuery(accountId, siteTag, start, end) {
  const filter = "{ AND: [" +
    "{ siteTag: " + gqlString(siteTag) + " }, " +
    "{ datetime_geq: " + gqlString(start.toISOString()) + " }, " +
    "{ datetime_leq: " + gqlString(end.toISOString()) + " }, " +
    "{ bot: 0 }, " +
    '{ requestPath_notlike: "/admin%" }' +
  "] }";
  const node = (alias, opts, fields) =>
    alias + ": rumPageloadEventsAdaptiveGroups(filter: " + filter + ", " + opts + ") { count sum { visits } " + fields + " }";
  return "query { viewer { accounts(filter: { accountTag: " + gqlString(accountId) + " }) {\n" + [
    node("totals", "limit: 1", ""),
    node("series", "limit: 1000, orderBy: [datetimeHour_ASC]", "dimensions { datetimeHour }"),
    node("referrers", "limit: 100, orderBy: [sum_visits_DESC]", "dimensions { refererHost }"),
    node("pages", "limit: 200, orderBy: [count_DESC]", "dimensions { requestPath }"),
    node("devices", "limit: 20, orderBy: [sum_visits_DESC]", "dimensions { deviceType }"),
    node("os", "limit: 50, orderBy: [sum_visits_DESC]", "dimensions { userAgentOS }"),
    node("browsers", "limit: 50, orderBy: [sum_visits_DESC]", "dimensions { userAgentBrowser }"),
    node("countries", "limit: 100, orderBy: [sum_visits_DESC]", "dimensions { countryName }")
  ].join("\n") + "\n} } }";
}

async function askCloudflare(query, token) {
  const r = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ query })
  });
  let body = null;
  try { body = await r.json(); } catch (e) { /* not JSON */ }
  if (!r.ok || !body || (body.errors && body.errors.length) || !body.data) {
    const why = body && body.errors && body.errors.length
      ? body.errors.map((e) => e && e.message).filter(Boolean).join("; ")
      : "HTTP " + r.status;
    const err = new Error(why);
    err.status = r.status;
    throw err;
  }
  const acc = body.data.viewer && body.data.viewer.accounts && body.data.viewer.accounts[0];
  if (!acc) throw new Error("No account found for CF_ACCOUNT_ID (check the ID, and that the token can read this account).");
  return acc;
}

/* ---------- tidying the answer ---------- */
const rowsOf = (list) => Array.isArray(list) ? list : [];
const visitsOf = (g) => Number((g && g.sum && g.sum.visits) || 0);
const viewsOf = (g) => Number((g && g.count) || 0);

/* group rows by name, add up, biggest first (by visits, then page views) */
function top(list, nameOf, by) {
  const m = new Map();
  rowsOf(list).forEach((g) => {
    const name = nameOf(g && g.dimensions ? g.dimensions : {});
    if (name == null) return;
    const cur = m.get(name) || { name, visits: 0, views: 0 };
    cur.visits += visitsOf(g);
    cur.views += viewsOf(g);
    m.set(name, cur);
  });
  const key = by || "visits";
  const other = key === "visits" ? "views" : "visits";
  return Array.from(m.values())
    .filter((r) => r.visits > 0 || r.views > 0)
    .sort((a, b) => b[key] - a[key] || b[other] - a[other] || String(a.name).localeCompare(String(b.name)))
    .slice(0, TOP);
}

/* where visitors came from, with friendly names; our own site left out */
const SOURCES = [
  [/(^|\.)instagram\.com$/, "Instagram"],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, "Facebook"],
  [/(^|\.)(whatsapp\.com|whatsapp\.net|wa\.me)$/, "WhatsApp"],
  [/(^|\.)google\.[a-z.]+$|^com\.google\.android/, "Google"],
  [/(^|\.)(bing\.com)$/, "Bing"],
  [/(^|\.)(tiktok\.com)$/, "TikTok"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "YouTube"],
  [/(^|\.)(pinterest\.[a-z.]+|pin\.it)$/, "Pinterest"],
  [/(^|\.)(t\.co|twitter\.com|x\.com)$/, "X (Twitter)"],
  [/(^|\.)(duckduckgo\.com)$/, "DuckDuckGo"],
  [/(^|\.)(yahoo\.com)$/, "Yahoo"]
];
function referrerName(d) {
  const host = String(d.refererHost || "").trim().toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  if (!host) return "Direct";
  if (OUR_HOSTS.test(host)) return null;
  for (const [re, name] of SOURCES) if (re.test(host)) return name;
  return host;
}
function pagePath(d) {
  const p = String(d.requestPath || "/").trim() || "/";
  if (/^\/admin(\/|$|\.|\?)/i.test(p)) return null;    // also asked Cloudflare to leave it out
  return p;
}
const plain = (field) => (d) => {
  const v = String(d[field] == null ? "" : d[field]).trim();
  return v || "Unknown";
};

/* today's hour (0 = midnight … 23) for a time; a Cloudflare hour that
   starts at :30 Sri Lanka time goes to the hour it ends in */
function hourIndex(ms, r) {
  return Math.floor((ms - r.start.getTime()) / 3600000 + 0.5);
}

/* the line chart: Cloudflare's hours (UTC) → Sri Lanka hours (today) or days */
function series(list, r) {
  const out = [];
  const index = new Map();
  if (r.bucket === "hour") {
    const last = Math.min(23, hourIndex(r.end.getTime(), r));
    for (let h = 0; h <= last; h++) {
      const at = new Date(r.start.getTime() + h * 3600000);
      index.set(h, out.length);
      out.push({ t: at.toISOString(), visits: 0, views: 0 });
    }
  } else {
    for (let i = 0; i < r.days; i++) {
      const at = new Date(r.start.getTime() + i * 86400000);
      const day = new Date(at.getTime() + OFFSET_MIN * 60000).toISOString().slice(0, 10);
      index.set(day, out.length);
      out.push({ t: day, visits: 0, views: 0 });
    }
  }
  rowsOf(list).forEach((g) => {
    const t = g && g.dimensions && g.dimensions.datetimeHour;
    const ms = Date.parse(t);
    if (!t || isNaN(ms)) return;
    // Cloudflare's hours start on the UTC hour (= half past in Sri Lanka):
    // each one is counted in the Sri Lanka hour (or day) where it ends up most
    const key = r.bucket === "hour" ? hourIndex(ms, r) : new Date(ms + (OFFSET_MIN + 30) * 60000).toISOString().slice(0, 10);
    const i = index.get(key);
    if (i == null) return;
    out[i].visits += visitsOf(g);
    out[i].views += viewsOf(g);
  });
  return out;
}

async function build(period, now) {
  const token = (Deno.env.get("CF_API_TOKEN") || "").trim();
  const account = (Deno.env.get("CF_ACCOUNT_ID") || "").trim();
  const site = (Deno.env.get("CF_SITE_TAG") || "").trim();
  const missing = [];
  if (!token) missing.push("CF_API_TOKEN");
  if (!/^[a-f0-9]{32}$/i.test(account)) missing.push("CF_ACCOUNT_ID");
  if (!/^[a-z0-9]{16,64}$/i.test(site)) missing.push("CF_SITE_TAG");
  if (missing.length) return { status: 503, body: { error: "not_configured", missing } };

  const r = range(period, now);
  let acc;
  try {
    acc = await askCloudflare(buildQuery(account, site, r.start, r.end), token);
  } catch (e) {
    return { status: 502, body: { error: "cloudflare", message: String((e && e.message) || e).slice(0, 300) } };
  }
  const t = rowsOf(acc.totals)[0];
  return {
    status: 200,
    body: {
      period,
      from: r.start.toISOString(),
      to: r.end.toISOString(),
      bucket: r.bucket,
      timezone: "Asia/Colombo",
      generatedAt: now.toISOString(),
      totals: { visits: visitsOf(t), views: viewsOf(t) },
      series: series(acc.series, r),
      referrers: top(acc.referrers, referrerName),
      pages: top(acc.pages, pagePath, "views"),
      devices: top(acc.devices, plain("deviceType")),
      os: top(acc.os, plain("userAgentOS")),
      browsers: top(acc.browsers, plain("userAgentBrowser")),
      countries: top(acc.countries, plain("countryName"))
    }
  };
}

/* one answer per period for 10 minutes; questions at the same moment share one */
async function cached(period) {
  const hit = cache.get(period);
  const now = Date.now();
  if (hit && now - hit.at < CACHE_MS) {
    const res = hit.promise ? await hit.promise : hit;
    return Object.assign({}, res, { body: Object.assign({}, res.body, { cached: true }) });
  }
  const promise = build(period, new Date(now));
  cache.set(period, { at: now, promise });
  const res = await promise;
  if (res.status === 200) cache.set(period, { at: now, status: res.status, body: res.body });
  else cache.delete(period);                 // try again next time (secrets just set, Cloudflare back)
  return Object.assign({}, res, { body: Object.assign({}, res.body, { cached: false }) });
}

export async function handle(req) {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "GET") return json(405, { error: "method" });
  if (!(await isAdmin(req))) return json(403, { error: "forbidden" });
  const period = new URL(req.url).searchParams.get("period") || "7d";
  if (!PERIODS[period]) return json(400, { error: "period" });
  const res = await cached(period);
  return json(res.status, res.body);
}

Deno.serve(handle);
