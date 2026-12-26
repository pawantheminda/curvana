// @ts-nocheck  (VS Code doesn't know Supabase's Deno runtime; this only stops the editor's type warnings)
/* =====================================================================
   Curvana & Co — "analytics" Supabase Edge Function
   The numbers for the dashboard's Visitors tab, from Cloudflare Web
   Analytics, so nobody has to sign in to Cloudflare to see them.

   GET  …/functions/v1/analytics?period=today | 7d | 30d
        …&debug=1   the raw counts, to compare with Cloudflare's own
                    dashboard (see debugReport below; never cached)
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

   How it counts: Cloudflare is asked once for each Sri Lanka hour (today)
   or day (7d, 30d), with that hour's or day's exact start and end, and the
   totals are those counts added up. So the chart always adds up to the
   totals. (Asking for the totals and for "grouped by hour" separately
   doesn't: Cloudflare samples each answer on its own, and its hours start
   at half past in Sri Lanka.) Short periods are also sampled the least.

   Plain JavaScript (no TypeScript types), so it can also be tested in Node.
   ===================================================================== */

const CACHE_MS = 10 * 60 * 1000;
const PER_REQUEST = 10;               // counts asked for in one request to Cloudflare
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
/* the period and its buckets: one per Sri Lanka hour (today) or day, one after
   the other without gaps (from ≤ time < to); the last one ends now */
function range(period, now) {
  const days = PERIODS[period];
  const start = localMidnightUTC(now, days - 1);
  const end = new Date(Math.max(now.getTime(), localMidnightUTC(now, 0).getTime() + 1000));   // today always has a bucket, even at midnight
  const bucket = period === "today" ? "hour" : "day";
  const size = bucket === "hour" ? 3600000 : 86400000;       // no summer time, so every day has 24 hours
  const buckets = [];
  for (let ms = start.getTime(); ms < end.getTime(); ms += size) {
    buckets.push({
      t: bucket === "hour" ? new Date(ms).toISOString() : new Date(ms + OFFSET_MIN * 60000).toISOString().slice(0, 10),
      from: new Date(ms),
      to: new Date(Math.min(ms + size, end.getTime()))
    });
  }
  return { start, end, bucket, days, buckets };
}

/* ---------- Cloudflare ---------- */
function gqlString(s) { return JSON.stringify(String(s)); }

/* the one filter every count uses. o.bots / o.admin: true = leave them in (debug only) */
function filterFor(siteTag, from, to, o) {
  o = o || {};
  return "{ AND: [" + [
    "{ siteTag: " + gqlString(siteTag) + " }",
    "{ datetime_geq: " + gqlString(from.toISOString()) + " }",
    "{ datetime_lt: " + gqlString(to.toISOString()) + " }"
  ].concat(o.bots ? [] : ["{ bot: 0 }"], o.admin ? [] : ['{ requestPath_notlike: "/admin%" }']).join(", ") + "] }";
}
function node(alias, filter, opts, fields) {
  return alias + ": rumPageloadEventsAdaptiveGroups(filter: " + filter + ", " + opts + ") { count sum { visits } " + (fields || "") + " }";
}
function wrap(accountId, nodes) {
  return "query { viewer { accounts(filter: { accountTag: " + gqlString(accountId) + " }) {\n" + nodes.join("\n") + "\n} } }";
}
/* the lists: referrers, pages, devices … over the whole period */
function listNodes(filter) {
  return [
    node("referrers", filter, "limit: 100, orderBy: [sum_visits_DESC]", "dimensions { refererHost }"),
    node("pages", filter, "limit: 200, orderBy: [count_DESC]", "dimensions { requestPath }"),
    node("devices", filter, "limit: 20, orderBy: [sum_visits_DESC]", "dimensions { deviceType }"),
    node("os", filter, "limit: 50, orderBy: [sum_visits_DESC]", "dimensions { userAgentOS }"),
    node("browsers", filter, "limit: 50, orderBy: [sum_visits_DESC]", "dimensions { userAgentBrowser }"),
    node("countries", filter, "limit: 100, orderBy: [sum_visits_DESC]", "dimensions { countryName }")
  ];
}
/* one count per bucket (a few requests side by side) → [{ t, from, to, visits, views, row }] */
async function countBuckets(cf, buckets, fields) {
  const groups = [];
  for (let i = 0; i < buckets.length; i += PER_REQUEST) groups.push(buckets.slice(i, i + PER_REQUEST));
  const parts = await Promise.all(groups.map(async (g) => {
    const acc = await askCloudflare(wrap(cf.account, g.map((b, i) => node("b" + i, filterFor(cf.site, b.from, b.to), "limit: 1", fields))), cf.token);
    return g.map((b, i) => {
      const list = acc["b" + i];
      // no list at all is a broken answer, not "nobody visited": say so instead of showing 0
      if (!Array.isArray(list)) throw new Error("Cloudflare's answer had no count for " + b.t + ".");
      return { t: b.t, from: b.from, to: b.to, visits: visitsOf(list[0]), views: viewsOf(list[0]), row: list[0] };
    });
  }));
  return parts.flat();
}
const addUp = (points) => points.reduce((n, p) => ({ visits: n.visits + p.visits, views: n.views + p.views }), { visits: 0, views: 0 });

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

/* the secrets, or which are missing */
function config() {
  const token = (Deno.env.get("CF_API_TOKEN") || "").trim();
  const account = (Deno.env.get("CF_ACCOUNT_ID") || "").trim();
  const site = (Deno.env.get("CF_SITE_TAG") || "").trim();
  const missing = [];
  if (!token) missing.push("CF_API_TOKEN");
  if (!/^[a-f0-9]{32}$/i.test(account)) missing.push("CF_ACCOUNT_ID");
  if (!/^[a-z0-9]{16,64}$/i.test(site)) missing.push("CF_SITE_TAG");
  return { token, account, site, missing };
}
/* an error in words, with the secrets blanked out in case Cloudflare repeats them */
function words(e, cf) {
  let t = String((e && e.message) || e);
  [cf.token, cf.account, cf.site].forEach((x) => { if (x) t = t.split(x).join("•••"); });
  return t.slice(0, 300);
}

async function build(period, now) {
  const cf = config();
  if (cf.missing.length) return { status: 503, body: { error: "not_configured", missing: cf.missing } };

  const r = range(period, now);
  let points, acc;
  try {
    [points, acc] = await Promise.all([
      countBuckets(cf, r.buckets),
      askCloudflare(wrap(cf.account, listNodes(filterFor(cf.site, r.start, r.end))), cf.token)
    ]);
  } catch (e) {
    return { status: 502, body: { error: "cloudflare", message: words(e, cf) } };
  }
  return {
    status: 200,
    body: {
      period,
      from: r.start.toISOString(),
      to: r.end.toISOString(),
      bucket: r.bucket,
      timezone: "Asia/Colombo",
      generatedAt: now.toISOString(),
      totals: addUp(points),
      series: points.map((p) => ({ t: p.t, visits: p.visits, views: p.views })),
      referrers: top(acc.referrers, referrerName),
      pages: top(acc.pages, pagePath, "views"),
      devices: top(acc.devices, plain("deviceType")),
      os: top(acc.os, plain("userAgentOS")),
      browsers: top(acc.browsers, plain("userAgentBrowser")),
      countries: top(acc.countries, plain("countryName"))
    }
  };
}

/* ?debug=1 — Cloudflare's own counts, to compare with its dashboard:
     buckets            what the chart shows, with each one's exact start and end (UTC)
     sumOfBuckets       the totals the Visitors tab shows
     onePeriodQuestion  the same period asked in one go (the old totals)
     cloudflareHours    Cloudflare's rows "grouped by hour" (the old chart), as they came
     withBots, withAdmin, hosts   what's left out, and which addresses the visits were on
   sampleInterval: 1 = every page view counted; 10 = 1 in 10 counted, then × 10.
   Each part is asked separately: one that fails shows its error, the rest still come. */
async function debugReport(period, now) {
  const cf = config();
  if (cf.missing.length) return { status: 503, body: { error: "not_configured", missing: cf.missing } };
  const r = range(period, now), avg = "avg { sampleInterval }";
  const counts = (g) => ({ visits: visitsOf(g), views: viewsOf(g), sampleInterval: g && g.avg && g.avg.sampleInterval != null ? g.avg.sampleInterval : null });
  const part = async (work) => { try { return await work(); } catch (e) { return { error: words(e, cf) }; } };
  const ask = async (o, opts, fields) =>
    rowsOf((await askCloudflare(wrap(cf.account, [node("x", filterFor(cf.site, r.start, r.end, o), opts, avg + " " + (fields || ""))]), cf.token)).x);
  const one = (o) => part(async () => { const rows = await ask(o, "limit: 1"); return Object.assign({ rows: rows.length }, counts(rows[0])); });

  const [buckets, whole, hours, withBots, withAdmin, hosts] = await Promise.all([
    part(async () => (await countBuckets(cf, r.buckets, avg)).map((p) =>
      Object.assign({ t: p.t, fromUTC: p.from.toISOString(), toUTC: p.to.toISOString(), rows: p.row ? 1 : 0 }, counts(p.row)))),
    one({}),
    part(async () => (await ask({}, "limit: 1000, orderBy: [datetimeHour_ASC]", "dimensions { datetimeHour }"))
      .map((g) => Object.assign({ datetimeHour: g.dimensions ? g.dimensions.datetimeHour : null }, counts(g)))),
    one({ bots: true }),
    one({ admin: true }),
    part(async () => (await ask({}, "limit: 20, orderBy: [count_DESC]", "dimensions { requestHost }"))
      .map((g) => Object.assign({ host: g.dimensions ? g.dimensions.requestHost : null }, counts(g))))
  ]);
  return {
    status: 200,
    body: {
      debug: true, period, timezone: "Asia/Colombo (UTC+05:30)",
      fromUTC: r.start.toISOString(), toUTC: r.end.toISOString(),
      filters: "bot = 0, path not like /admin%, from ≤ time < to",
      sumOfBuckets: Array.isArray(buckets) ? addUp(buckets) : null,
      onePeriodQuestion: whole,
      sumOfCloudflareHours: Array.isArray(hours) ? Object.assign({ rows: hours.length }, addUp(hours)) : null,
      withBots, withAdmin, hosts, buckets, cloudflareHours: hours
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
  const q = new URL(req.url).searchParams;
  const period = q.get("period") || "7d";
  if (!Object.prototype.hasOwnProperty.call(PERIODS, period)) return json(400, { error: "period" });
  if (q.get("debug") === "1") {
    const d = await debugReport(period, new Date());
    return json(d.status, d.body);
  }
  const res = await cached(period);
  return json(res.status, res.body);
}

Deno.serve(handle);
