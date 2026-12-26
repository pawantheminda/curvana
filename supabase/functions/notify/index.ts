// @ts-nocheck  (VS Code doesn't know Supabase's Deno runtime; this only stops the editor's type warnings)
/* =====================================================================
   Curvana & Co — "notify" Supabase Edge Function
   Emails (through Brevo) and phone notifications (web push).

   POST …/functions/v1/notify   {"action": "…", …}

   Called by the database (supabase/18_notifications.sql, with pg_net and
   pg_cron), so it is deployed with "Verify JWT" OFF. Everything it does
   for a caller without a sign-in happens at most once, so calling it
   again sends nothing new:
     new-order      {order_id}     email + phone notification to the owner
                                   (once per order; the database calls it
                                   when an order is saved)
     back-in-stock  {product_id?}  emails everyone waiting for a size that
                                   is in stock again (once per request),
                                   then marks them notified
     gift-cards     {gift_card_id?}  emails paid gift cards: the buyer's copy at
                                   once, the card on its send date (each once;
                                   supabase/23_gift_cards.sql)
     daily-summary                 yesterday's numbers to the owner (once a
                                   day, from 7:55 am Sri Lanka time)
     sweep                         the hourly check: anything missed above
     unsubscribe    {e, t}         the link in customer emails (the code t
                                   is checked; a made-up link does nothing)
     vapid-key                     the public key phones need to sign up
   Only signed-in owners (public.is_admin()):
     status, test-email, test-push

   Secrets (Supabase → Edge Functions → Secrets; never in the website's
   files, the repository or the browser):
     BREVO_API_KEY       Brevo → SMTP & API → API keys (starts "xkeysib-")
     MAIL_FROM           the sender address, verified in Brevo
     MAIL_FROM_NAME      optional, the sender's name (default "Curvana & Co")
     MAIL_REPLY_TO       optional, where replies go (default MAIL_FROM)
     UNSUBSCRIBE_SECRET  any long random text: signs the unsubscribe links
     VAPID_PUBLIC_KEY    phone notifications (Settings → Notifications
     VAPID_PRIVATE_KEY     makes these two for you)
     VAPID_SUBJECT       optional, "mailto:" + your email (default MAIL_FROM)
     CF_API_TOKEN, CF_ACCOUNT_ID, CF_SITE_TAG   optional: visitors in the
                         morning email (the same as the "analytics" function)
   SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are given
   to every function by Supabase.

   Brevo's HTTP API is used (port 443): Edge Functions can't send through
   SMTP. Plain JavaScript (no TypeScript types), so it can also be tested
   in Node: makeHandler() takes the outside world (env, fetch, clock).
   ===================================================================== */

const SITE = "https://curvanaco.lk";
const SHOP = "Curvana & Co";
const OFFSET_MIN = 330;                 // Sri Lanka: UTC+05:30, no summer time
const DAILY_FROM = 7 * 60 + 55;         // the morning email goes from 7:55 am …
const DAILY_RETRY_UNTIL = 12 * 60;      // … and the hourly check tries again until noon
const CATCH_UP_HOURS = 6;               // the hourly check looks this far back for orders
const NEW_ORDER_MAX_AGE_H = 72;         // never announce an order older than this
const LOW_STOCK = 2;                    // the same as the dashboard
const SIZES = ["L", "XL", "2XL", "3XL", "4XL"];   // until supabase/20_sizes.sql is run (then: Settings → Sizes)
const TAGLINE = "Elegant plus-size fashion";
const PHOTO_BUCKET = "product-photos";
const MAX_RESTOCK_EMAILS = 100;         // per call; the rest go at the next hourly check
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, CORS)
  });
}

/* ---------- bytes ---------- */
const te = new TextEncoder();
function concat() {
  const parts = Array.from(arguments).map((p) => (p instanceof Uint8Array ? p : new Uint8Array(p)));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  parts.forEach((p) => { out.set(p, at); at += p.length; });
  return out;
}
function b64u(bytes) {
  let s = "";
  bytes.forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64u(str) {
  const s = String(str || "").replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  const bin = atob(s + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function hmac(key, data) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}
function sameText(a, b) {                               // compare without leaking where they differ
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/* ---------- words and numbers ---------- */
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function lkr(n) { return n == null ? "price on request" : "LKR " + Number(n).toLocaleString("en-US"); }
function plural(n, one, many) { return n + " " + (n === 1 ? one : (many || one + "s")); }
function localParts(d) {                                 // Sri Lanka date "2026-12-23" and minutes since midnight
  const l = new Date(d.getTime() + OFFSET_MIN * 60000);
  return { date: l.toISOString().slice(0, 10), minutes: l.getUTCHours() * 60 + l.getUTCMinutes() };
}
function localMidnightUTC(dateStr) { return new Date(Date.parse(dateStr + "T00:00:00Z") - OFFSET_MIN * 60000); }
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function dayName(dateStr) {                              // "Tuesday 22 December 2026" (the same in every runtime)
  const d = new Date(dateStr + "T12:00:00Z");
  return DAYS[d.getUTCDay()] + " " + d.getUTCDate() + " " + MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear();
}
function timeLK(iso) {
  return new Date(Date.parse(iso) + OFFSET_MIN * 60000).toISOString().slice(11, 16);
}
function photoUrl(base, src) {
  src = String(src == null ? "" : src).trim();
  if (!src) return "";
  if (/^https:\/\//i.test(src)) return src;
  if (/^(\/|images\/)/.test(src)) return SITE + "/" + src.replace(/^\//, "");
  return base + "/storage/v1/object/public/" + encodeURIComponent(PHOTO_BUCKET) + "/" + src.split("/").map(encodeURIComponent).join("/");
}
function productLink(slug, colourId, colours) {
  return SITE + "/product/" + encodeURIComponent(slug) + (colourId && colours > 1 ? "?colour=" + encodeURIComponent(colourId) : "");
}
const PAY = { bank: "Bank transfer", cod: "Cash on delivery", whatsapp: "Arranged on WhatsApp", gift: "Gift card" };

/* ---------- the email look (plain tables and inline styles: what email apps understand) ---------- */
const INK = "#141414", MUTED = "#5A5650", LINE = "#D8D3CA", PAGE = "#F7F4EF";
function layout(o) {
  // o: { preheader, title, body (html), footer (html), brand (the line under the shop's name) }
  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light"><title>' + esc(o.title) + "</title></head>" +
    '<body style="margin:0;padding:0;background:' + PAGE + ";color:" + INK + ';font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0">' + esc(o.preheader || "") + "</div>" +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + PAGE + '"><tr><td align="center" style="padding:24px 12px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border:1px solid ' + LINE + '">' +
    '<tr><td style="padding:20px 24px;border-bottom:1px solid ' + LINE + ';font-family:Georgia,serif;font-size:20px;letter-spacing:.04em">' + esc(SHOP) +
      (o.brand ? '<div style="margin-top:4px;font-family:Helvetica,Arial,sans-serif;font-size:12px;letter-spacing:.02em;color:' + MUTED + '">' + esc(o.brand) + "</div>" : "") + "</td></tr>" +
    '<tr><td style="padding:24px">' +
    '<h1 style="margin:0 0 16px;font-family:Georgia,serif;font-weight:normal;font-size:24px;line-height:1.25">' + esc(o.title) + "</h1>" +
    o.body + "</td></tr>" +
    (o.footer ? '<tr><td style="padding:16px 24px;border-top:1px solid ' + LINE + ";color:" + MUTED + ';font-size:13px">' + o.footer + "</td></tr>" : "") +
    "</table></td></tr></table></body></html>";
}
function button(href, label) {
  return '<p style="margin:20px 0"><a href="' + esc(href) + '" style="display:inline-block;background:' + INK + ';color:#FFFFFF;text-decoration:none;padding:12px 22px;font-weight:bold">' + esc(label) + "</a></p>";
}
function rows(list) {                                    // [[label, value-html], …]
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 16px">' +
    list.map((r) => '<tr><td style="padding:6px 12px 6px 0;border-bottom:1px solid ' + LINE + ";color:" + MUTED + ';vertical-align:top;white-space:nowrap">' + esc(r[0]) +
      '</td><td style="padding:6px 0;border-bottom:1px solid ' + LINE + ';vertical-align:top;text-align:right">' + r[1] + "</td></tr>").join("") + "</table>";
}
function h2(t) { return '<h2 style="margin:24px 0 8px;font-size:16px">' + esc(t) + "</h2>"; }
function p(html, muted) { return '<p style="margin:0 0 12px' + (muted ? ";color:" + MUTED : "") + '">' + html + "</p>"; }

/* =====================================================================
   The handler. deps: { env(name), fetch, now() }
   ===================================================================== */
export function makeHandler(deps) {
  const env = (k) => String(deps.env(k) || "").trim();
  const http = deps.fetch;
  const now = deps.now || (() => new Date());

  const base = () => env("SUPABASE_URL").replace(/\/+$/, "");
  const fnUrl = () => base() + "/functions/v1/notify";

  /* ---------- the database, with the service key (bypasses the rules; only this function has it) ---------- */
  async function db(path, opt) {
    opt = opt || {};
    const key = env("SUPABASE_SERVICE_ROLE_KEY");
    if (!base() || !key) throw new Error("SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing");
    const headers = { apikey: key, "Content-Type": "application/json", Accept: "application/json" };
    if (key.split(".").length === 3) headers.Authorization = "Bearer " + key;     // the older JWT keys
    if (opt.prefer) headers.Prefer = opt.prefer;
    const r = await http(base() + "/rest/v1/" + path, {
      method: opt.method || "GET", headers, body: opt.body === undefined ? undefined : JSON.stringify(opt.body)
    });
    const text = await r.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch (e) { body = text; }
    if (!r.ok) {
      const err = new Error("database " + r.status + ": " + ((body && body.message) || text || "").toString().slice(0, 200));
      err.status = r.status;
      throw err;
    }
    return body;
  }
  const rpc = (name, args) => db("rpc/" + name, { method: "POST", body: args || {} });

  /* the sizes in their order (all of them: the owner's emails list stock in
     hidden sizes too) and the line under the shop's name in every email:
     "Elegant plus-size fashion · sizes S–4XL" (Settings → Sizes and Site
     settings, supabase/20_sizes.sql). Read at most once a minute; the usual
     ones before 20 is run. */
  let brandCache = null, brandAt = 0;
  async function brand() {
    if (brandCache && now().getTime() - brandAt < 60000) return brandCache;
    let rows = null, s = {};
    try { rows = await db("sizes?select=label,on_shop&order=position.asc,label.asc"); } catch (e) { rows = null; }
    try { const r = await db("site_settings?select=*&limit=1"); s = (Array.isArray(r) && r[0]) || {}; } catch (e) { s = {}; }
    const listed = Array.isArray(rows) && rows.length > 0;
    const all = listed ? rows.map((x) => String(x.label)) : SIZES.slice();
    const on = listed ? rows.filter((x) => x.on_shop).map((x) => String(x.label)) : SIZES.slice();
    const own = String(s.size_range_text || "").trim();
    const range = own || (on.length === 1 ? on[0] : on.length ? on[0] + "–" + on[on.length - 1] : "");
    const tagline = String(s.tagline || "").trim() || TAGLINE;
    brandCache = { all, on, range, line: tagline + (range ? " · sizes " + range : "") };
    brandAt = now().getTime();
    return brandCache;
  }

  // "this has been sent": true only for the one call that writes it first
  async function claim(kind, key) {
    const got = await db("notify_sent?on_conflict=kind,key", {
      method: "POST", body: [{ kind, key: String(key) }], prefer: "resolution=ignore-duplicates,return=representation"
    });
    return Array.isArray(got) && got.length === 1;
  }
  async function unclaim(kind, key) {
    try { await db("notify_sent?kind=eq." + encodeURIComponent(kind) + "&key=eq." + encodeURIComponent(String(key)), { method: "DELETE" }); }
    catch (e) { /* the hourly check will see it as sent: better than twice */ }
  }

  async function contacts() {
    const c = (await rpc("notify_owner_contacts")) || {};
    const s = Object.assign({ owner_email: "", daily_summary: true, new_order_email: true, new_order_push: true, back_in_stock_email: true }, c.settings || {});
    const to = s.owner_email ? [s.owner_email] : (Array.isArray(c.owner_emails) ? c.owner_emails : []);
    return { settings: s, to: to.filter(Boolean).slice(0, 10), push: Array.isArray(c.push) ? c.push : [] };
  }

  /* ---------- email (Brevo's HTTP API) ---------- */
  function emailMissing() {
    const m = [];
    if (!env("BREVO_API_KEY")) m.push("BREVO_API_KEY");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(env("MAIL_FROM"))) m.push("MAIL_FROM");
    return m;
  }
  async function sendEmail(msg) {
    // msg: { to: [email], subject, html, text, headers?, tag }
    const missing = emailMissing();
    if (missing.length) { const e = new Error("not set up: " + missing.join(", ")); e.code = "not_configured"; e.missing = missing; throw e; }
    const body = {
      sender: { email: env("MAIL_FROM"), name: env("MAIL_FROM_NAME") || SHOP },
      replyTo: { email: env("MAIL_REPLY_TO") || env("MAIL_FROM") },
      to: msg.to.map((email) => ({ email })),
      subject: msg.subject,
      htmlContent: msg.html,
      textContent: msg.text,
      tags: [msg.tag]
    };
    if (msg.headers) body.headers = msg.headers;
    const r = await http("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": env("BREVO_API_KEY"), "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body)
    });
    if (!r.ok) {
      let why = "HTTP " + r.status;
      try { const b = await r.json(); if (b && b.message) why += ": " + b.message; } catch (e) { /* not JSON */ }
      throw new Error("Brevo " + why);
    }
    return true;
  }

  /* ---------- unsubscribe links: the address and a code only this function can make ---------- */
  async function unsubCode(email) {
    const secret = env("UNSUBSCRIBE_SECRET");
    if (secret.length < 16) return null;
    return b64u((await hmac(te.encode(secret), te.encode("unsubscribe:" + email))).slice(0, 18));
  }
  async function unsubLinks(email) {
    const code = await unsubCode(email);
    if (!code) return null;
    const q = "e=" + b64u(te.encode(email)) + "&t=" + code;
    return { page: SITE + "/unsubscribe?" + q, oneClick: fnUrl() + "?action=unsubscribe&" + q };
  }

  /* every email to a customer goes through here: it always gets the
     unsubscribe link (and the headers email apps use for their own
     "Unsubscribe" button), or it isn't sent. (m.paidFor: a gift card someone
     has paid for goes even while UNSUBSCRIBE_SECRET isn't set.) */
  async function sendCustomerEmail(email, m) {
    const links = await unsubLinks(email);
    if (!links && !m.paidFor) { const e = new Error("not set up: UNSUBSCRIBE_SECRET"); e.code = "not_configured"; e.missing = ["UNSUBSCRIBE_SECRET"]; throw e; }
    const why = m.why || "You’re getting this because you asked " + SHOP + " to email you at " + email + ".";
    const footer = esc(why) + (links ? ' <a href="' + esc(links.page) + '" style="color:' + MUTED + '">Unsubscribe</a> from all our emails.' : "");
    return sendEmail({
      to: [email],
      subject: m.subject,
      html: layout({ brand: (await brand()).line, preheader: m.preheader, title: m.title, body: m.body, footer }),
      text: m.text + "\n\n—\n" + why + (links ? "\nUnsubscribe from all our emails: " + links.page : ""),
      headers: !links ? undefined : { "List-Unsubscribe": "<" + links.oneClick + ">", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      tag: m.tag
    });
  }

  /* ---------- phone notifications (Web Push: RFC 8291 encryption, RFC 8292 VAPID) ---------- */
  function pushMissing() {
    const m = [];
    const pub = env("VAPID_PUBLIC_KEY"), priv = env("VAPID_PRIVATE_KEY");
    if (!/^[A-Za-z0-9_-]{86,88}$/.test(pub)) m.push("VAPID_PUBLIC_KEY");
    if (!/^[A-Za-z0-9_-]{42,44}$/.test(priv)) m.push("VAPID_PRIVATE_KEY");
    return m;
  }
  async function vapidHeader(endpoint) {
    const pub = fromB64u(env("VAPID_PUBLIC_KEY"));
    const key = await crypto.subtle.importKey("jwk", {
      kty: "EC", crv: "P-256", d: env("VAPID_PRIVATE_KEY"), x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), ext: true
    }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const subject = env("VAPID_SUBJECT") || (env("MAIL_FROM") ? "mailto:" + env("MAIL_FROM") : SITE);
    const head = b64u(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
    const claims = b64u(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now().getTime() / 1000) + 12 * 3600, sub: subject })));
    const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(head + "." + claims)));
    return "vapid t=" + head + "." + claims + "." + b64u(sig) + ", k=" + env("VAPID_PUBLIC_KEY");
  }
  async function encryptPush(sub, payload) {
    const uaPublic = fromB64u(sub.p256dh), authSecret = fromB64u(sub.auth);
    const mine = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", mine.publicKey));
    const theirs = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, mine.privateKey, 256));
    const prkKey = await hmac(authSecret, shared);
    const ikm = await hmac(prkKey, concat(te.encode("WebPush: info\0"), uaPublic, asPublic, [1]));
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const prk = await hmac(salt, ikm);
    const cek = (await hmac(prk, concat(te.encode("Content-Encoding: aes128gcm\0"), [1]))).slice(0, 16);
    const nonce = (await hmac(prk, concat(te.encode("Content-Encoding: nonce\0"), [1]))).slice(0, 12);
    const aes = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, concat(te.encode(payload), [2])));
    const head = new Uint8Array(21);
    head.set(salt, 0);
    new DataView(head.buffer).setUint32(16, 4096);
    head[20] = asPublic.length;
    return concat(head, asPublic, sealed);
  }
  // to each phone; phones that turned notifications off (404/410) are forgotten
  async function sendPush(subs, message) {
    const out = { sent: 0, removed: 0, failed: 0 };
    if (!subs.length || pushMissing().length) return out;
    const payload = JSON.stringify(message).slice(0, 3000);
    await Promise.all(subs.map(async (s) => {
      try {
        const r = await http(s.endpoint, {
          method: "POST",
          headers: {
            Authorization: await vapidHeader(s.endpoint), TTL: "86400", Urgency: "high",
            "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream"
          },
          body: await encryptPush(s, payload)
        });
        if (r.status === 404 || r.status === 410) {
          out.removed++;
          await db("push_subscriptions?id=eq." + encodeURIComponent(s.id), { method: "DELETE" }).catch(() => {});
        } else if (r.ok) {
          out.sent++;
          await db("push_subscriptions?id=eq." + encodeURIComponent(s.id), { method: "PATCH", body: { last_used_at: now().toISOString() } }).catch(() => {});
        } else out.failed++;
      } catch (e) { out.failed++; }
    }));
    return out;
  }

  /* =================== a new order =================== */
  function orderEmail(o, brandLine) {
    const items = Array.isArray(o.items) ? o.items : [];
    const pieces = items.reduce((n, it) => n + (Number(it.qty) || 0), 0);
    const link = SITE + "/admin/?order=" + encodeURIComponent(o.order_number);
    const gift = o.gift && typeof o.gift === "object" ? o.gift : null, used = Number(o.gift_used) || 0;   // supabase/23_gift_cards.sql
    const words = (it) => (it.name || "Product") + (it.colour ? " · " + it.colour : "") + (it.size ? " · " + it.size : "") + (gift ? " for " + gift.recipient_name : "");
    const line = (it) => esc(words(it));
    const what = gift ? "a gift card" : plural(pieces, "piece");
    const each = (it) => it.price == null ? "price on request" : lkr(it.price) + " each";
    const money = [["Pieces", esc(lkr(o.subtotal))]];
    if (o.delivery_fee != null) money.push(["Delivery" + (o.delivery_label ? " (" + o.delivery_label + ")" : ""), o.delivery_fee ? esc(lkr(o.delivery_fee)) : "Free"]);
    if (Number(o.discount) > 0) money.push(["Discount" + (o.promo_code ? " (" + o.promo_code + ")" : ""), "−" + esc(lkr(o.discount))]);
    money.push(["Total", "<strong>" + esc(lkr(o.total)) + "</strong>"]);
    if (used) {
      money.push(["Gift card …" + (o.gift_code_end || ""), "−" + esc(lkr(used))]);
      if (o.total != null) money.push(["To pay", "<strong>" + esc(lkr(o.total - used)) + "</strong>"]);
    }
    const address = [o.customer_address, o.city, o.district !== o.city ? o.district : "", o.postal_code].filter(Boolean).join(", ");
    const body =
      p(esc(o.customer_name) + " ordered " + what + " just now" + (o.source && o.source !== "website" ? " (added by hand)" : "") + ".") +
      button(link, "Open " + o.order_number + " in the dashboard") +
      h2(gift ? "Gift card" : "Pieces") + (gift ? p("When you mark this order Paid, the gift card is made and emailed to " + esc(gift.recipient_name) + (gift.send_on ? " on " + esc(dayName(gift.send_on)) : " straight away") + ".", true) : "") + rows(items.map((it) => [String(Number(it.qty) || 1) + "×", line(it) + "<br><span style=\"color:" + MUTED + '">' + esc(each(it)) + "</span>"])) +
      rows(money) +
      h2("Customer") + rows([
        ["Name", esc(o.customer_name)],
        ["Phone", esc(o.customer_phone)],
        ["Email", esc(o.customer_email || "—")],
        gift ? ["Sent to", esc(gift.recipient_name) + "<br>" + esc(gift.recipient_email)] : ["Address", esc(address)],
        ["Payment", esc(PAY[o.payment_method] || o.payment_method || "—") + (o.payment_status === "paid" ? " · paid" : "")]
      ]) +
      (o.customer_note ? h2("Their note") + p(esc(o.customer_note)) : "");
    const text = o.customer_name + " ordered " + what + ".\n\n" +
      items.map((it) => (Number(it.qty) || 1) + " × " + words(it) + " (" + each(it) + ")").join("\n") +
      "\n\nTotal: " + lkr(o.total) + (used ? "\nGift card: −" + lkr(used) + (o.total != null ? "\nTo pay: " + lkr(o.total - used) : "") : "") + "\nPayment: " + (PAY[o.payment_method] || o.payment_method || "—") +
      "\n\n" + o.customer_name + "\n" + o.customer_phone + (o.customer_email ? "\n" + o.customer_email : "") + "\n" + (gift ? "Gift card goes to " + gift.recipient_name + ", " + gift.recipient_email : address) +
      (o.customer_note ? "\n\nTheir note: " + o.customer_note : "") + "\n\nOpen it: " + link;
    return {
      subject: "New order " + o.order_number + " · " + lkr(o.total) + " · " + o.customer_name,
      html: layout({ brand: brandLine, preheader: lkr(o.total) + " from " + o.customer_name, title: "New order " + o.order_number, body, footer: "Sent to you as the shop owner. Turn these emails off in the dashboard: Settings → Notifications." }),
      text
    };
  }

  async function newOrder(orderId, c) {
    if (!UUID_RE.test(String(orderId || ""))) return { status: 400, body: { error: "order_id" } };
    c = c || await contacts();
    const s = c.settings;
    const wantEmail = s.new_order_email && c.to.length > 0, wantPush = s.new_order_push && c.push.length > 0;
    if (!wantEmail && !wantPush) return { status: 200, body: { email: s.new_order_email ? "nobody" : "off", push: s.new_order_push ? "no_phones" : "off" } };
    const found = await db("orders?id=eq." + orderId + "&select=*");     // (the gift card columns are there once 23 is run)
    const o = Array.isArray(found) && found[0];
    if (!o) return { status: 404, body: { error: "not_found" } };
    if (now().getTime() - Date.parse(o.created_at) > NEW_ORDER_MAX_AGE_H * 3600000) return { status: 200, body: { email: "too_old", push: "too_old" } };
    const out = { order: o.order_number, email: s.new_order_email ? "nobody" : "off", push: s.new_order_push ? "no_phones" : "off" };

    if (wantEmail) {
      if (emailMissing().length) out.email = "not_configured";
      else if (!(await claim("order-email", o.id))) out.email = "already";
      else {
        const m = orderEmail(o, (await brand()).line);
        try { await sendEmail({ to: c.to, subject: m.subject, html: m.html, text: m.text, tag: "new-order" }); out.email = "sent"; }
        catch (e) { await unclaim("order-email", o.id); out.email = "failed"; out.error = String(e.message || e).slice(0, 200); }
      }
    }
    if (wantPush) {
      if (pushMissing().length) out.push = "not_configured";
      else if (!(await claim("order-push", o.id))) out.push = "already";
      else {
        const pieces = (o.items || []).reduce((n, it) => n + (Number(it.qty) || 0), 0);
        const r = await sendPush(c.push, {
          title: "New order " + o.order_number,
          body: lkr(o.total) + " · " + o.customer_name + " · " + (o.gift ? "gift card" : plural(pieces, "piece")),
          url: "/admin/?order=" + o.order_number, tag: "order-" + o.order_number
        });
        if (!r.sent && r.failed) await unclaim("order-push", o.id);
        out.push = r;
      }
    }
    return { status: out.email === "failed" ? 502 : 200, body: out };
  }

  /* =================== back in stock =================== */
  async function backInStock(productId, c) {
    if (productId != null && !UUID_RE.test(String(productId))) return { status: 400, body: { error: "product_id" } };
    c = c || await contacts();
    if (!c.settings.back_in_stock_email) return { status: 200, body: { sent: 0, off: true } };
    const missing = emailMissing().concat(env("UNSUBSCRIBE_SECRET").length < 16 ? ["UNSUBSCRIBE_SECRET"] : []);
    if (missing.length) return { status: 503, body: { error: "not_configured", missing } };

    const ready = (await rpc("notify_ready_alerts", { p_product: productId || null })) || [];
    // one email per person per product colour (two sizes waited for = one email)
    const groups = new Map();
    ready.forEach((a) => {
      const k = a.email + "|" + a.product_id + "|" + a.colour_id;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(a);
    });
    const out = { sent: 0, failed: 0, already: 0, later: 0 };
    for (const list of groups.values()) {
      if (out.sent + out.failed >= MAX_RESTOCK_EMAILS) { out.later += list.length; continue; }
      // claim each request first (only one call can), so nobody gets it twice
      const stamp = now().toISOString(), mine = [];
      for (const a of list) {
        const got = await db("stock_alerts?id=eq." + a.id + "&notified_at=is.null", { method: "PATCH", body: { notified_at: stamp }, prefer: "return=representation" });
        if (Array.isArray(got) && got.length) mine.push(a); else out.already++;
      }
      if (!mine.length) continue;
      const a = mine[0];
      const order = (await brand()).all;
      const sizes = order.filter((s) => mine.some((x) => x.size === s)).concat(mine.map((x) => x.size).filter((s, i, a) => order.indexOf(s) < 0 && a.indexOf(s) === i));
      const name = a.product_name + (a.colour_name && a.colours > 1 ? " (" + a.colour_name + ")" : "");
      const link = productLink(a.product_slug, a.colour_id, a.colours);
      const photo = photoUrl(base(), a.photo);
      const sizeWords = sizes.length > 1 ? "sizes " + sizes.slice(0, -1).join(", ") + " and " + sizes[sizes.length - 1] : "size " + sizes[0];
      try {
        await sendCustomerEmail(a.email, {
          subject: "Back in stock: " + name + " in " + sizeWords,
          preheader: "The " + sizeWords + " you asked about is back. It may sell out again.",
          title: "It’s back in stock",
          body:
            (photo ? '<p style="margin:0 0 16px"><a href="' + esc(link) + '"><img src="' + esc(photo) + '" alt="' + esc(name) + '" width="240" style="display:block;width:240px;max-width:100%;height:auto;border:0"></a></p>' : "") +
            p("<strong>" + esc(name) + "</strong> is back in " + esc(sizeWords) + (a.price != null ? " · " + esc(lkr(a.price)) : "") + ".") +
            p("You asked us to tell you. Pieces can sell out again quickly, so have a look soon.", true) +
            button(link, "See it on the shop"),
          text: name + " is back in " + sizeWords + (a.price != null ? " (" + lkr(a.price) + ")" : "") + ".\nYou asked us to tell you. Pieces can sell out again quickly.\n\nSee it: " + link,
          tag: "back-in-stock"
        });
        out.sent++;
      } catch (e) {
        out.failed++;
        out.error = String(e.message || e).slice(0, 200);
        for (const x of mine) {                          // not sent: waiting again, for the next check
          await db("stock_alerts?id=eq." + x.id + "&notified_at=eq." + encodeURIComponent(stamp), { method: "PATCH", body: { notified_at: null } }).catch(() => {});
        }
      }
    }
    return { status: out.failed && !out.sent ? 502 : 200, body: out };
  }

  /* =================== gift cards (supabase/23_gift_cards.sql) ===================
     The database says which emails are due (gift_cards_to_email): the buyer's
     copy as soon as the order is paid, the card itself straight away or from
     8 am on the chosen day (the hourly check). gift_card_emailed() marks one
     as sent first, and only the first call gets "true", so nobody gets it twice. */
  function giftPanel(g) {
    return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + INK + ';margin:0 0 20px"><tr><td align="center" style="padding:32px 16px;color:#FFFFFF">' +
      '<div style="font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:' + LINE + '">Gift card</div>' +
      '<div style="margin:10px 0 18px;font-family:Georgia,serif;font-size:36px;line-height:1.1">' + esc(lkr(g.balance)) + "</div>" +
      '<div style="display:inline-block;background:' + PAGE + ";color:" + INK + ';padding:12px 16px;font-family:Consolas,Menlo,monospace;font-size:20px;font-weight:bold;letter-spacing:.06em;white-space:nowrap">' + esc(g.code) + "</div>" +
      '<div style="margin-top:16px;font-size:13px;color:' + LINE + '">Use it by ' + esc(dayName(g.expires_on)) + "</div>" +
      "</td></tr></table>";
  }
  const giftHow = "To use it, choose your pieces, go to checkout and type the code in the “Gift card” box. You can use it over several orders until the balance is gone. It can’t be exchanged for cash.";
  function giftForThem(g) {
    const from = g.sender_name || SHOP, dear = g.recipient_name ? ", " + g.recipient_name : "";
    return {
      paidFor: true,
      why: "You’re getting this because " + from + " sent you a " + SHOP + " gift card.",
      subject: from + " sent you a " + SHOP + " gift card",
      preheader: lkr(g.balance) + " to spend at " + SHOP + ".",
      title: "A gift for you" + dear,
      body: p("<strong>" + esc(from) + "</strong> sent you a gift card for " + esc(SHOP) + ".") +
        (g.message ? '<p style="margin:0 0 20px;padding:2px 0 2px 16px;border-left:2px solid ' + INK + ';font-family:Georgia,serif;font-size:18px;line-height:1.5">' + esc(g.message).replace(/\r?\n/g, "<br>") + "</p>" : "") +
        giftPanel(g) + button(SITE + "/shop", "Choose something") + p(esc(giftHow), true) +
        p("Keep this email: anyone who has the code can use the gift card.", true),
      text: from + " sent you a gift card for " + SHOP + "." + (g.message ? "\n\n“" + g.message + "”" : "") +
        "\n\nBalance: " + lkr(g.balance) + "\nCode: " + g.code + "\nUse it by " + dayName(g.expires_on) + "\n\n" + giftHow +
        "\nKeep this email: anyone who has the code can use the gift card.\n\nShop: " + SITE + "/shop",
      tag: "gift-card"
    };
  }
  function giftForBuyer(g) {
    const later = g.send_on && !g.to_recipient && !g.emailed_at;
    const goes = g.recipient_email ? (later ? "We’ll email it to " + g.recipient_name + " (" + g.recipient_email + ") on " + dayName(g.send_on) + "."
      : "We’re emailing it to " + g.recipient_name + " (" + g.recipient_email + ") now.") : "";
    const tip = "If it doesn’t reach them, you can send them the code yourself. If the address is wrong, reply to this email or message us on WhatsApp.";
    return {
      paidFor: true,
      why: "You’re getting this because you bought a gift card from " + SHOP + (g.order_number ? " (order " + g.order_number + ")" : "") + ".",
      subject: "Your gift card for " + g.recipient_name + (g.order_number ? " · " + g.order_number : ""),
      preheader: "Your payment is in. Here’s your copy.",
      title: "Your gift card is ready",
      body: p("Thank you, " + esc(g.buyer_name) + ". Your payment is in, and this is your copy of the gift card for <strong>" + esc(g.recipient_name) + "</strong>.") + p(esc(goes)) +
        giftPanel(g) + (g.message ? p("Your message: “" + esc(g.message).replace(/\r?\n/g, "<br>") + "”") : "") + p(esc(tip), true),
      text: "Thank you, " + g.buyer_name + ". Your payment is in, and this is your copy of the gift card for " + g.recipient_name + ".\n" + goes +
        "\n\nBalance: " + lkr(g.balance) + "\nCode: " + g.code + "\nUse it by " + dayName(g.expires_on) + (g.message ? "\n\nYour message: “" + g.message + "”" : "") + "\n\n" + tip,
      tag: "gift-card-copy"
    };
  }
  async function giftCards(id) {
    if (id != null && !UUID_RE.test(String(id))) return { status: 400, body: { error: "gift_card_id" } };
    let due;
    try { due = (await rpc("gift_cards_to_email", { p_id: id || null })) || []; }
    catch (e) { if (e.status === 404) return { status: 200, body: { sent: 0, off: true } }; throw e; }    // before 23 is run
    if (due.length && emailMissing().length) return { status: 503, body: { error: "not_configured", missing: emailMissing() } };
    const out = { sent: 0, failed: 0, already: 0, unsubscribed: 0 };
    for (const g of due) {
      for (const who of ["buyer", "recipient"]) {
        if (!g["to_" + who]) continue;
        if (who === "recipient" && g.unsubscribed) {       // they asked for no emails at all: the dashboard says so
          await rpc("gift_card_emailed", { p_id: g.id, p_who: who, p_problem: "unsubscribed" });
          out.unsubscribed++;
          continue;
        }
        if ((await rpc("gift_card_emailed", { p_id: g.id, p_who: who })) !== true) { out.already++; continue; }
        try {
          await sendCustomerEmail(who === "buyer" ? g.buyer_email : g.recipient_email, who === "buyer" ? giftForBuyer(g) : giftForThem(g));
          out.sent++;
        } catch (e) {
          out.failed++;
          out.error = String(e.message || e).slice(0, 200);
          await rpc("gift_card_emailed", { p_id: g.id, p_who: who, p_problem: out.error }).catch(() => {});   // the hourly check tries again
        }
      }
    }
    return { status: out.failed && !out.sent ? 502 : 200, body: out };
  }

  /* =================== the morning email =================== */
  async function visitorsFor(start, end) {
    const token = env("CF_API_TOKEN"), account = env("CF_ACCOUNT_ID"), site = env("CF_SITE_TAG");
    if (!token || !/^[a-f0-9]{32}$/i.test(account) || !/^[a-z0-9]{16,64}$/i.test(site)) return null;
    const q = (s) => JSON.stringify(String(s));
    const query = "query { viewer { accounts(filter: { accountTag: " + q(account) + " }) { totals: rumPageloadEventsAdaptiveGroups(filter: { AND: [" +
      "{ siteTag: " + q(site) + " }, { datetime_geq: " + q(start.toISOString()) + " }, { datetime_leq: " + q(new Date(end.getTime() - 1000).toISOString()) + " }, " +
      '{ bot: 0 }, { requestPath_notlike: "/admin%" }] }, limit: 1) { count sum { visits } } } } }';
    try {
      const r = await http("https://api.cloudflare.com/client/v4/graphql", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ query })
      });
      const b = await r.json();
      const t = b && b.data && b.data.viewer && b.data.viewer.accounts && b.data.viewer.accounts[0] && b.data.viewer.accounts[0].totals && b.data.viewer.accounts[0].totals[0];
      if (!r.ok || !b || (b.errors && b.errors.length) || !b.data) return { error: true };
      return { visits: Number((t && t.sum && t.sum.visits) || 0), views: Number((t && t.count) || 0) };
    } catch (e) { return { error: true }; }
  }

  function lowStock(products, order) {
    const out = [];
    (products || []).forEach((pr) => {
      const cols = Array.isArray(pr.colours) && pr.colours.length ? pr.colours : [{ name: "", sizes: pr.sizes || [], stock: pr.stock || {} }];
      cols.forEach((c) => {
        const stock = c.stock || {}, on = c.sizes || [];
        (order || SIZES).forEach((size) => {
          let n = stock[size];
          if (typeof n !== "number" || n > LOW_STOCK) return;
          if (on.indexOf(size) < 0) n = 0;
          out.push({ n, label: pr.name + (cols.length > 1 && c.name ? " · " + c.name : "") + " · " + size });
        });
      });
    });
    return out.sort((a, b) => a.n - b.n || a.label.localeCompare(b.label));
  }

  async function dailySummary(opts) {
    opts = opts || {};
    const c = await contacts();
    if (!c.settings.daily_summary) return { status: 200, body: { sent: false, off: true } };
    if (!c.to.length) return { status: 200, body: { sent: false, nobody: true } };
    if (emailMissing().length) return { status: 503, body: { error: "not_configured", missing: emailMissing() } };
    const t = now(), lk = localParts(t);
    if (lk.minutes < DAILY_FROM) return { status: 200, body: { sent: false, early: true } };
    if (opts.retryOnly && lk.minutes >= DAILY_RETRY_UNTIL) return { status: 200, body: { sent: false, late: true } };
    if (!(await claim("daily", lk.date))) return { status: 200, body: { sent: false, already: true } };

    try {
      const todayStart = localMidnightUTC(lk.date);
      const yStart = new Date(todayStart.getTime() - 86400000);
      const yDate = localParts(yStart).date;
      const [yOrders, waiting, products, visitors] = await Promise.all([
        db("orders?select=*&created_at=gte." + encodeURIComponent(yStart.toISOString()) +
          "&created_at=lt." + encodeURIComponent(todayStart.toISOString()) + "&order=created_at.asc&limit=1000"),
        db("orders?select=order_number,customer_name,total,payment_method,created_at&status=in.(requested,confirmed)&payment_status=eq.unpaid&payment_method=neq.cod&order=created_at.asc&limit=200"),
        db("products?select=name,colours,sizes,stock,published,publish_at&published=is.true&limit=2000"),
        visitorsFor(yStart, todayStart)
      ]);
      const live = (yOrders || []).filter((o) => o.status !== "cancelled");
      const cancelled = (yOrders || []).length - live.length;
      // a gift card counts as a sale when it's used, not when it's bought (or it would count twice)
      const sales = live.reduce((n, o) => n + (o.gift ? 0 : Number(o.total) || 0), 0);
      const giftSold = live.reduce((n, o) => n + (o.gift ? Number(o.total) || 0 : 0), 0);
      const onRequest = live.filter((o) => o.total == null).length;
      const onShop = (products || []).filter((pr) => !pr.publish_at || Date.parse(pr.publish_at) <= t.getTime());
      const low = lowStock(onShop, (await brand()).all);
      const soldOut = low.filter((x) => x.n <= 0).length;
      const waitDays = (o) => Math.floor((t.getTime() - Date.parse(o.created_at)) / 86400000);
      const dash = SITE + "/admin/";

      const visitorsText = visitors == null ? "not set up" : visitors.error ? "couldn’t be loaded" : visitors.visits.toLocaleString("en-US") + " (" + plural(visitors.views, "page view") + ")";
      const body =
        rows([
          ["Orders", "<strong>" + live.length + "</strong>" + (cancelled ? ' <span style="color:' + MUTED + '">(+' + cancelled + " cancelled)</span>" : "")],
          ["Sales", "<strong>" + esc(lkr(sales)) + "</strong>" + (onRequest ? '<br><span style="color:' + MUTED + '">+ ' + plural(onRequest, "order") + " with a price on request</span>" : "") +
            (giftSold ? '<br><span style="color:' + MUTED + '">+ ' + esc(lkr(giftSold)) + " of gift cards bought</span>" : "")],
          ["Visitors", esc(visitorsText)],
          ["Awaiting payment", "<strong>" + (waiting || []).length + "</strong>"],
          ["Low stock", "<strong>" + (low.length - soldOut) + "</strong>" + (soldOut ? ' <span style="color:' + MUTED + '">+ ' + soldOut + " sold out</span>" : "")]
        ]) +
        (live.length ? h2("Yesterday’s orders") + rows(live.slice(0, 30).map((o) => [timeLK(o.created_at), esc(o.order_number) + " · " + esc(o.customer_name) + "<br>" + esc(lkr(o.total))])) +
          (live.length > 30 ? p("… and " + (live.length - 30) + " more in the dashboard.", true) : "") : p("No orders yesterday.", true)) +
        ((waiting || []).length ? h2("Awaiting payment") + rows(waiting.slice(0, 30).map((o) => [esc(o.order_number), esc(o.customer_name) + " · " + esc(lkr(o.total)) + '<br><span style="color:' + MUTED + '">' +
          esc(PAY[o.payment_method] || o.payment_method) + " · " + (waitDays(o) < 1 ? "since today" : waitDays(o) === 1 ? "1 day" : waitDays(o) + " days") + "</span>"])) +
          (waiting.length > 30 ? p("… and " + (waiting.length - 30) + " more.", true) : "") : "") +
        (low.length ? h2("Low stock (" + LOW_STOCK + " or fewer left)") + rows(low.slice(0, 40).map((x) => [esc(x.label), x.n <= 0 ? "Sold out" : x.n + " left"])) +
          (low.length > 40 ? p("… and " + (low.length - 40) + " more.", true) : "") : "") +
        button(dash, "Open the dashboard");
      const text = "Yesterday (" + dayName(yDate) + ")\n\n" +
        "Orders: " + live.length + (cancelled ? " (+" + cancelled + " cancelled)" : "") + "\nSales: " + lkr(sales) + (giftSold ? " (+ " + lkr(giftSold) + " of gift cards bought)" : "") + "\nVisitors: " + visitorsText +
        "\nAwaiting payment: " + (waiting || []).length + "\nLow stock: " + (low.length - soldOut) + (soldOut ? " (+" + soldOut + " sold out)" : "") +
        (live.length ? "\n\nYesterday’s orders:\n" + live.slice(0, 30).map((o) => timeLK(o.created_at) + "  " + o.order_number + "  " + o.customer_name + "  " + lkr(o.total)).join("\n") : "") +
        ((waiting || []).length ? "\n\nAwaiting payment:\n" + waiting.slice(0, 30).map((o) => o.order_number + "  " + o.customer_name + "  " + lkr(o.total)).join("\n") : "") +
        (low.length ? "\n\nLow stock:\n" + low.slice(0, 40).map((x) => x.label + ": " + (x.n <= 0 ? "sold out" : x.n + " left")).join("\n") : "") +
        "\n\nDashboard: " + dash;
      await sendEmail({
        to: c.to,
        subject: "Yesterday at " + SHOP + ": " + plural(live.length, "order") + ", " + lkr(sales),
        html: layout({ brand: (await brand()).line, preheader: plural(live.length, "order") + " · " + lkr(sales) + " · " + (waiting || []).length + " awaiting payment", title: "Yesterday, " + dayName(yDate), body,
          footer: "Sent to you as the shop owner every morning at 8:00. Turn it off in the dashboard: Settings → Notifications." }),
        text, tag: "daily-summary"
      });
      return { status: 200, body: { sent: true, date: yDate, orders: live.length, sales, awaiting: (waiting || []).length, low: low.length } };
    } catch (e) {
      await unclaim("daily", lk.date);                   // try again at the next hourly check
      return { status: 502, body: { sent: false, error: String(e.message || e).slice(0, 200) } };
    }
  }

  /* =================== the hourly check =================== */
  async function sweep() {
    const out = {};
    const c = await contacts();
    try { out.backInStock = (await backInStock(null, c)).body; } catch (e) { out.backInStock = { error: String(e.message || e).slice(0, 200) }; }
    try {
      const since = new Date(now().getTime() - CATCH_UP_HOURS * 3600000).toISOString();
      const recent = (await db("orders?select=id&created_at=gte." + encodeURIComponent(since) + "&order=created_at.asc&limit=200")) || [];
      out.orders = [];
      for (const o of recent) out.orders.push((await newOrder(o.id, c)).body);
    } catch (e) { out.orders = { error: String(e.message || e).slice(0, 200) }; }
    try { out.giftCards = (await giftCards(null)).body; } catch (e) { out.giftCards = { error: String(e.message || e).slice(0, 200) }; }
    try { out.daily = (await dailySummary({ retryOnly: true })).body; } catch (e) { out.daily = { error: String(e.message || e).slice(0, 200) }; }
    try { await db("notify_sent?at=lt." + encodeURIComponent(new Date(now().getTime() - 120 * 86400000).toISOString()), { method: "DELETE" }); } catch (e) { /* next time */ }
    return { status: 200, body: out };
  }

  /* =================== unsubscribe =================== */
  async function unsubscribe(e, t) {
    let email = "";
    try { email = new TextDecoder().decode(fromB64u(e)).trim().toLowerCase(); } catch (er) { email = ""; }
    const code = email ? await unsubCode(email) : null;
    if (!email || !code || !sameText(code, String(t || ""))) return { status: 400, body: { error: "bad_link" } };
    const r = await rpc("email_unsubscribe", { p_email: email });
    return { status: r === "ok" ? 200 : 400, body: r === "ok" ? { ok: true, email } : { error: "bad_link" } };
  }

  /* =================== owners only =================== */
  async function signedInOwner(req) {
    const auth = req.headers.get("authorization") || "";
    const anon = env("SUPABASE_ANON_KEY") || req.headers.get("apikey") || "";
    if (!/^Bearer\s+\S+/i.test(auth) || !anon || !base()) return null;
    try {
      const [u, a] = await Promise.all([
        http(base() + "/auth/v1/user", { headers: { apikey: anon, Authorization: auth } }),
        http(base() + "/rest/v1/rpc/is_admin", { method: "POST", headers: { apikey: anon, Authorization: auth, "Content-Type": "application/json" }, body: "{}" })
      ]);
      if (!u.ok || !a.ok) return null;
      const user = await u.json(), isAdmin = await a.json();
      return isAdmin === true && user && user.id ? user : null;
    } catch (e) { return null; }
  }
  function setup() {
    return {
      email: { ready: emailMissing().length === 0, missing: emailMissing() },
      unsubscribe: { ready: env("UNSUBSCRIBE_SECRET").length >= 16, missing: env("UNSUBSCRIBE_SECRET").length >= 16 ? [] : ["UNSUBSCRIBE_SECRET"] },
      push: { ready: pushMissing().length === 0, missing: pushMissing() },
      visitors: { ready: !!(env("CF_API_TOKEN") && env("CF_ACCOUNT_ID") && env("CF_SITE_TAG")) }
    };
  }
  async function testEmail() {
    const c = await contacts();
    if (!c.to.length) return { status: 400, body: { error: "nobody" } };
    if (emailMissing().length) return { status: 503, body: { error: "not_configured", missing: emailMissing() } };
    try {
      await sendEmail({
        to: c.to,
        subject: "Test email from " + SHOP,
        html: layout({ brand: (await brand()).line, preheader: "Emails from the shop work.", title: "Emails work", body: p("This is a test from the dashboard (Settings → Notifications). New orders and the 8:00 am summary will come to this address.") + button(SITE + "/admin/", "Open the dashboard"), footer: "Sent to you as the shop owner." }),
        text: "This is a test from the dashboard (Settings → Notifications). New orders and the 8:00 am summary will come to this address.",
        tag: "test"
      });
      return { status: 200, body: { sent: true, to: c.to } };
    } catch (e) { return { status: 502, body: { error: "send_failed", message: String(e.message || e).slice(0, 200) } }; }
  }
  async function testPush(user) {
    if (pushMissing().length) return { status: 503, body: { error: "not_configured", missing: pushMissing() } };
    const subs = (await db("push_subscriptions?select=id,endpoint,p256dh,auth&user_id=eq." + encodeURIComponent(user.id))) || [];
    if (!subs.length) return { status: 400, body: { error: "no_phones" } };
    const r = await sendPush(subs, { title: "Notifications work", body: "New orders will show up here like this.", url: "/admin/", tag: "test" });
    return { status: r.sent ? 200 : 502, body: r };
  }

  /* =================== the door =================== */
  return async function handle(req) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);
    let input = {};
    if (req.method === "POST") {
      const type = req.headers.get("content-type") || "";
      const raw = await req.text();
      if (/json/i.test(type)) { try { input = JSON.parse(raw || "{}") || {}; } catch (e) { return json(400, { error: "json" }); } }
      // (email apps' one-click unsubscribe posts "List-Unsubscribe=One-Click"; the address is in the link)
    } else if (req.method !== "GET") return json(405, { error: "method" });
    const action = String(input.action || url.searchParams.get("action") || "");

    try {
      if (action === "vapid-key") {
        return pushMissing().length ? json(503, { error: "not_configured", missing: pushMissing() }) : json(200, { key: env("VAPID_PUBLIC_KEY") });
      }
      if (req.method !== "POST") return json(405, { error: "method" });
      let res;
      switch (action) {
        case "new-order": res = await newOrder(input.order_id); break;
        case "back-in-stock": res = await backInStock(input.product_id || null); break;
        case "gift-cards": res = await giftCards(input.gift_card_id || null); break;
        case "daily-summary": res = await dailySummary(); break;
        case "sweep": res = await sweep(); break;
        case "unsubscribe": res = await unsubscribe(input.e || url.searchParams.get("e"), input.t || url.searchParams.get("t")); break;
        case "status": case "test-email": case "test-push": {
          const user = await signedInOwner(req);
          if (!user) return json(403, { error: "forbidden" });
          res = action === "status" ? { status: 200, body: setup() } : action === "test-email" ? await testEmail() : await testPush(user);
          break;
        }
        default: return json(400, { error: "action" });
      }
      return json(res.status, res.body);
    } catch (e) {
      console.error("notify " + action + ": " + (e && e.message));
      return json(500, { error: "failed", message: String((e && e.message) || e).slice(0, 200) });
    }
  };
}

/* in Supabase: the real world */
if (typeof Deno !== "undefined" && Deno.serve) {
  Deno.serve(makeHandler({ env: (k) => Deno.env.get(k), fetch: (u, o) => fetch(u, o) }));
}
