/* =====================================================================
   Curvana & Co — the bag, checkout, order confirmation and My orders.
   You don't need to edit this file.

   THE BAG
     "Add to bag" on a product page saves the piece, colour and size here.
     Signed out (or while customer accounts are off) the bag is kept in
     this browser (localStorage). Signed in, it's also saved to the
     account (table cart_items), so it's there on every device. Pieces
     that are hidden, deleted or sold out since are shown as such and
     can't be ordered.

   CHECKOUT (checkout.html) — no account needed
     The browser sends only the pieces, colours, sizes and quantities, the
     customer's details and their choices, and the promo code if there
     is one (never a price or a discount). The database function
     place_order() (supabase/07_discounts.sql) checks everything again,
     prices it from the products table (sale prices included), checks the
     code and works out its discount, saves the order and gives it a
     number (CUR-0001 …). Prices shown here are only a preview.

   ORDER PAGE (order.html?t=<private code>)
     The confirmation, with a button that sends the order to the shop on
     WhatsApp, and the next steps for the way the customer chose to pay.

   app.js calls CurvanaCart.start() once the products and settings have
   loaded. js/account.js (sign in) loads before this file.
   ===================================================================== */
(function () {
  "use strict";

  var CFG = window.CURVANA_SUPABASE || {};
  var ACC = window.CurvanaAccount || null;
  var BAG_KEY = "curvana-bag";
  var LAST_ORDER_KEY = "curvana-last-order";
  var GIFT_KEY = "curvana-gift";       // the gift card being bought, until its order is placed (this browser tab only)
  /* a size's name (Settings → Sizes, supabase/20_sizes.sql): which sizes are on
     the shop comes with the products from app.js, so a size that's switched
     off shows as sold out in the bag, and the database refuses it too */
  var SIZE_NAME = /^[A-Z0-9]{1,6}$/;
  var MAX_QTY = 10;           // per piece and size (the database's limit)
  var MAX_LINES = 20;         // per order (the database's limit)
  var REQUEST_TIMEOUT_MS = 20000;
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var COLOUR_ID = /^([a-z0-9]+(-[a-z0-9]+)*)?$/;      // the same rule as the database
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var DISTRICTS = ["Ampara", "Anuradhapura", "Badulla", "Batticaloa", "Colombo", "Galle", "Gampaha", "Hambantota",
    "Jaffna", "Kalutara", "Kandy", "Kegalle", "Kilinochchi", "Kurunegala", "Mannar", "Matale", "Matara",
    "Monaragala", "Mullaitivu", "Nuwara Eliya", "Polonnaruwa", "Puttalam", "Ratnapura", "Trincomalee", "Vavuniya"];

  /* the ways to pay, in our words (which ones are offered: Admin → Site settings → Checkout) */
  var PAY = {
    cod: { label: "Cash on delivery", text: "Pay the courier in cash when your parcel arrives." },
    bank: { label: "Bank transfer", text: "Pay into our bank account. You'll see our bank details as soon as you've placed your order." },
    whatsapp: { label: "Agree on WhatsApp", text: "Not sure yet? We'll sort out payment together when we confirm your order." }
  };
  PAY.gift = { label: "Gift card", text: "Paid in full with your gift card." };       // set by the database, never a choice
  var PAY_ORDER = ["cod", "bank", "whatsapp"];
  /* the bag's "Bank transfer" line: only the ways that are on */
  function payLine() {
    var on = Array.isArray(settings().payment_methods) ? settings().payment_methods : ["bank"];
    var t = ["cod", "bank"].filter(function (k) { return on.indexOf(k) > -1; }).map(function (k, i) { return i ? PAY[k].label.toLowerCase() : PAY[k].label; }).join(" or ");
    return t ? "<li>" + t + "</li>" : "";
  }
  /* order progress, as customers see it */
  var STATUS = { requested: "Received", confirmed: "Confirmed", shipped: "On its way", delivered: "Delivered", cancelled: "Cancelled" };
  var PAY_STATUS = { unpaid: "Not paid yet", paid: "Paid", refunded: "Refunded" };

  /* ---------- helpers ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function has(v) { return v !== undefined && v !== null && String(v).trim() !== ""; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function icon(name) { return '<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-' + name + '"/></svg>'; }
  function money(n) { return "LKR " + Number(n).toLocaleString("en-LK"); }
  /* sale prices: "−20%", and the old price crossed out (screen readers hear "was LKR 6,890") */
  function pctOff(was, now) { return Math.max(1, Math.round((was - now) / was * 100)); }
  function onSale(was, now) { return has(was) && has(now) && Number(was) > Number(now); }
  function wasHTML(was, now) {
    if (!onSale(was, now)) return "";
    return '<del class="price__was"><span class="visually-hidden">was </span>' + money(was) + "</del>" +
      ' <span class="price__pct"><span class="visually-hidden">, </span>−' + pctOff(was, now) + '%<span class="visually-hidden"> off</span></span>';
  }
  function wasText(was, now) { return onSale(was, now) ? " (sale, was " + money(was) + ", −" + pctOff(was, now) + "%)" : ""; }
  /* a promo code's discount in words: "10% off", "LKR 500 off", "Free delivery" */
  function promoLabel(kind, value) {
    return kind === "percent" ? value + "% off" : kind === "amount" ? money(value) + " off" : kind === "free_delivery" ? "Free delivery" : "";
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }
  function toast(text, kind, link) { if (ACC && ACC.toast) ACC.toast(text, kind, link); }

  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function ssGet(k) { try { return window.sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { window.sessionStorage.setItem(k, v); } catch (e) { /* not essential */ } }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }

  /* A Sri Lankan mobile number as typed → "077 123 4567", or "" if it isn't one (same rule as the database) */
  function lkMobile(v) {
    var d = String(v || "").replace(/\D/g, "");
    if (/^0094/.test(d)) d = d.slice(4);
    if (/^94/.test(d) && d.length === 11) d = d.slice(2);
    if (/^7\d{8}$/.test(d)) d = "0" + d;
    if (!/^07\d{8}$/.test(d)) return "";
    return d.slice(0, 3) + " " + d.slice(3, 6) + " " + d.slice(6);
  }

  function limit(query) {
    if (query && typeof query.abortSignal === "function" && window.AbortSignal && AbortSignal.timeout) {
      return query.abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS));
    }
    return query;
  }
  function errText(err) { return err ? String(err.message || err.details || err.code || err) : ""; }
  function isNetwork(err) {
    var m = errText(err).toLowerCase();
    return (err && (err.name === "AbortError" || err.name === "TimeoutError")) || !navigator.onLine ||
      /failed to fetch|networkerror|load failed|network request failed|abort|timed? ?out/.test(m);
  }
  /* the table or function from supabase/04_cart_checkout_orders.sql isn't there yet */
  function notSetUp(err) {
    var c = String((err && err.code) || "");
    return c === "PGRST202" || c === "PGRST205" || c === "42P01" || c === "42883" || c === "42703" ||
      /could not find the (function|table)|does not exist|schema cache/i.test(errText(err));
  }

  /* a database connection: the signed-in one when there is one (so the order is linked to the account) */
  var anonDb = null;
  function db() {
    var c = ACC && ACC.client ? ACC.client() : null;
    if (c) return c;
    if (!anonDb && window.supabase && window.supabase.createClient && has(CFG.url) && has(CFG.publishableKey)) {
      anonDb = window.supabase.createClient(CFG.url, CFG.publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
      });
    }
    return anonDb;
  }

  /* ==================================================================
     STATE (filled in by start())
     ================================================================== */
  var shop = null;            // from app.js: products, settings, helpers
  var byId = {};              // product uuid → product
  var started = false;

  /* ==================================================================
     THE BAG: [{id: product uuid, colour: colour id, size, qty}], newest first.
     colour "" (a bag saved before colours) means the piece's first colour.
     owner: null = this browser's own bag; a user id = a copy of that
     account's bag (thrown away on sign out, so a shared computer doesn't
     show the next person someone else's bag).
     ================================================================== */
  /* a colour's id: "ivory-stripe"; "" = the piece's first colour (bags saved before colours existed) */
  function cleanColour(v) {
    v = String(v == null ? "" : v);
    return v.length <= 40 && COLOUR_ID.test(v) ? v : null;
  }
  function lineKey(id, colour, size) { return id + "|" + colour + "|" + size; }
  function cleanLines(list) {
    var seen = {}, out = [];
    (Array.isArray(list) ? list : []).forEach(function (l) {
      if (!l || !UUID.test(String(l.id)) || !SIZE_NAME.test(String(l.size))) return;
      var colour = cleanColour(l.colour);
      if (colour === null) return;
      var k = lineKey(l.id, colour, l.size);
      if (seen[k]) return;
      seen[k] = true;
      var q = Math.floor(Number(l.qty));
      out.push({ id: l.id, colour: colour, size: l.size, qty: isFinite(q) ? Math.min(MAX_QTY, Math.max(1, q)) : 1 });
    });
    return out.slice(0, 30);
  }
  /* once the products are known: "" → the piece's first colour, and lines that
     became the same line are added together */
  function normaliseLines(list) {
    var out = [], at = {};
    list.forEach(function (l) {
      var p = byId[l.id];
      var colour = l.colour === "" && p && p.colours && p.colours[0] ? p.colours[0].id : l.colour;
      var k = lineKey(l.id, colour, l.size);
      if (at[k] !== undefined) { out[at[k]].qty = Math.min(MAX_QTY, out[at[k]].qty + l.qty); return; }
      at[k] = out.length;
      out.push({ id: l.id, colour: colour, size: l.size, qty: l.qty });
    });
    return out;
  }
  function readBag() {
    var v;
    try { v = JSON.parse(lsGet(BAG_KEY) || "null"); } catch (e) { v = null; }
    if (Array.isArray(v)) v = { owner: null, items: v };
    if (!v || typeof v !== "object") v = { owner: null, items: [] };
    return { owner: UUID.test(String(v.owner)) ? v.owner : null, items: cleanLines(v.items) };
  }
  var bag = readBag();
  var listeners = [];
  var storageWarned = false;

  function save() {
    if (lsSet(BAG_KEY, JSON.stringify(bag))) return;
    if (!storageWarned) {
      storageWarned = true;
      toast("Your browser isn't letting this website save your bag (private browsing?). It's kept until you close this page.", "error");
    }
  }
  function changed() {
    renderCount();
    listeners.forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } });
  }
  window.addEventListener("storage", function (e) {
    if (e.key === BAG_KEY) { bag = readBag(); if (started) bag.items = normaliseLines(bag.items); changed(); }
  });

  function findLine(id, colour, size) {
    for (var i = 0; i < bag.items.length; i++) {
      var l = bag.items[i];
      if (l.id === id && l.colour === colour && l.size === size) return l;
    }
    return null;
  }

  /* a piece's colour by id ("" = the first colour); null if it's gone */
  function colourOf(p, colour) {
    var cs = (p && p.colours) || [];
    if (!colour) return cs[0] || null;
    for (var i = 0; i < cs.length; i++) if (cs[i].id === colour) return cs[i];
    return null;
  }

  /* the most of one colour and size someone can have in the bag */
  function maxFor(c, size) {
    var n = MAX_QTY;
    if (c && c.stock && typeof c.stock[size] === "number") n = Math.min(n, c.stock[size]);
    return n;
  }

  /* each line with its product, its colour and whether it can be ordered */
  function lines() {
    return bag.items.map(function (l) {
      var p = byId[l.id] || null, c = p ? colourOf(p, l.colour) : null;
      var status = "ok", max = MAX_QTY;
      if (started && !p) status = "unavailable";
      else if (p && !c) status = "no_colour";
      else if (c && (c.sizes || []).indexOf(l.size) < 0) status = "sold_out";
      else if (c) {
        max = maxFor(c, l.size);
        if (l.qty > max) status = "low";
      }
      return { id: l.id, colour: l.colour, size: l.size, qty: l.qty, product: p, col: c, status: status, max: max,
        price: p && has(p.price) ? Number(p.price) : null,              // the sale price during a sale
        wasPrice: p && has(p.wasPrice) ? Number(p.wasPrice) : null };   // the normal price, during a sale
    });
  }
  /* "Olive" for a piece in more than one colour or with a named colour; "" otherwise */
  function colourName(l) { return l.col && has(l.col.name) ? l.col.name : ""; }
  function summary() {
    var all = lines(), ok = all.filter(function (l) { return l.status === "ok"; });
    var unknown = ok.some(function (l) { return l.price === null; });
    var sub = ok.reduce(function (s, l) { return s + (l.price || 0) * l.qty; }, 0);
    return {
      lines: all, ok: ok,
      problems: all.filter(function (l) { return l.status !== "ok"; }),
      count: ok.reduce(function (s, l) { return s + l.qty; }, 0),
      subtotal: unknown ? null : sub,
      unknown: unknown
    };
  }

  /* add a piece in one colour and size; returns {ok, qty (now in the bag), added, max, capped, reason} */
  function add(id, colour, size, qty) {
    qty = Math.max(1, Math.min(MAX_QTY, Math.floor(Number(qty) || 1)));
    colour = cleanColour(colour);
    if (!UUID.test(String(id)) || colour === null || !SIZE_NAME.test(String(size))) return { ok: false, reason: "invalid" };
    var p = byId[id], c = p ? colourOf(p, colour) : null;
    if (p && !c) return { ok: false, reason: "sold_out" };
    if (c) colour = c.id;
    if (c && (c.sizes || []).indexOf(size) < 0) return { ok: false, reason: "sold_out" };
    var max = maxFor(c, size);
    var line = findLine(id, colour, size);
    if (!line && bag.items.length >= MAX_LINES) return { ok: false, reason: "full" };
    var before = line ? line.qty : 0;
    if (before >= max) return { ok: false, reason: "max", max: max, qty: before };
    var after = Math.min(max, before + qty);
    if (line) {
      line.qty = after;
      bag.items = [line].concat(bag.items.filter(function (x) { return x !== line; }));   // to the top
    } else {
      bag.items.unshift({ id: id, colour: colour, size: size, qty: after });
    }
    save();
    changed();
    pushLine(id, colour, size, after);
    return { ok: true, qty: after, added: after - before, max: max, capped: after < before + qty };
  }
  function setQty(id, colour, size, qty) {
    var line = findLine(id, colour, size);
    if (!line) return;
    qty = Math.max(1, Math.min(MAX_QTY, Math.floor(Number(qty) || 1)));
    if (qty === line.qty) return;
    line.qty = qty;
    save();
    changed();
    pushLine(id, colour, size, qty);
  }
  function remove(id, colour, size) {
    var before = bag.items.length;
    bag.items = bag.items.filter(function (l) { return !(l.id === id && l.colour === colour && l.size === size); });
    if (bag.items.length === before) return;
    save();
    changed();
    pushLine(id, colour, size, 0);
  }
  function clearBag() {
    bag.items = [];
    save();
    changed();
  }

  /* ---------- the account's copy (customer accounts, signed in) ---------- */
  var remote = { user: null, ready: false, off: false };

  function accountUser() {
    if (!ACC || !ACC.user) return null;
    var st = ACC.status();
    return st.signedIn ? ACC.user() : null;
  }

  /* the bag table remembers the colour once supabase/05_colour_variants.sql has been run */
  function colourDb() { return !!(shop && shop.colours); }
  function cartRow(user, l) {
    var row = { user_id: user.id, product_id: l.id, size: l.size, qty: l.qty };
    if (colourDb()) row.colour_id = l.colour;
    return row;
  }
  function cartConflict() { return colourDb() ? "user_id,product_id,colour_id,size" : "user_id,product_id,size"; }

  async function pushLine(id, colour, size, qty) {
    var user = accountUser();
    if (!user || !remote.ready || remote.user !== user.id || bag.owner !== user.id) return;
    var c = db(), r;
    try {
      if (qty > 0) {
        r = await limit(c.from("cart_items").upsert(cartRow(user, { id: id, colour: colour, size: size, qty: qty }), { onConflict: cartConflict() }));
      } else {
        var del = c.from("cart_items").delete().eq("user_id", user.id).eq("product_id", id).eq("size", size);
        if (colourDb()) del = del.eq("colour_id", colour);
        r = await limit(del);
      }
    } catch (e) { r = { error: e }; }
    if (r.error && !(String(r.error.code) === "23503")) {      // 23503: the piece was deleted; nothing to save
      toast(isNetwork(r.error)
        ? "Your bag is saved on this device, but we couldn't save it to your account (no connection)."
        : "Your bag is saved on this device, but we couldn't save it to your account.", "error");
    }
  }

  /* after signing in: add this browser's bag to the account's, then use the account's */
  async function syncAccount(user) {
    remote.user = user.id;
    remote.ready = false;
    var c = db(), r;
    try {
      r = await limit(c.from("cart_items").select("*")
        .eq("user_id", user.id).order("added_at", { ascending: false }).limit(60));
    } catch (e) { r = { error: e }; }
    var now = accountUser();
    if (!now || now.id !== user.id) return;
    if (r.error) {
      if (notSetUp(r.error)) { remote.off = true; return; }     // the bag table isn't set up yet: this device only
      toast("We couldn't load the bag saved to your account. Your bag on this device is still here.", "error");
      return;
    }
    var raw = cleanLines((r.data || []).map(function (x) {
      return { id: x.product_id, colour: x.colour_id || "", size: x.size, qty: x.qty };
    }));
    var theirs = normaliseLines(raw);
    var merged = theirs.slice(), added = 0, toPush = [];
    /* rows saved before colours (colour_id ""): saved again under the piece's first colour */
    var oldRows = colourDb() ? raw.filter(function (l) { return l.colour === "" && byId[l.id] && byId[l.id].colours[0]; }) : [];
    oldRows.forEach(function (l) {
      var now = merged.filter(function (m) { return m.id === l.id && m.size === l.size && m.colour === byId[l.id].colours[0].id; })[0];
      if (now && toPush.indexOf(now) < 0) toPush.push(now);
    });
    if (bag.owner === null && bag.items.length) {
      bag.items.forEach(function (l) {
        var same = merged.filter(function (m) { return m.id === l.id && m.colour === l.colour && m.size === l.size; })[0];
        if (!same) {
          if (byId[l.id]) { merged.unshift({ id: l.id, colour: l.colour, size: l.size, qty: l.qty }); toPush.push(merged[0]); added++; }
        } else if (l.qty > same.qty) {
          same.qty = l.qty; if (toPush.indexOf(same) < 0) toPush.push(same);
        }
      });
    }
    bag = { owner: user.id, items: merged.slice(0, 30) };
    save();
    remote.ready = true;
    changed();
    if (toPush.length) {
      var up;
      try {
        up = await limit(c.from("cart_items").upsert(toPush.map(function (l) { return cartRow(user, l); }), { onConflict: cartConflict() }));
      } catch (e) { up = { error: e }; }
      if (up.error) {
        toast("We couldn't add the pieces from this device to the bag in your account. They're still in your bag here.", "error");
        return;                     // the rows saved before colours stay as they are until next time
      }
      if (added) toast(added === 1 ? "We've added 1 piece from this device to your bag." : "We've added " + added + " pieces from this device to your bag.");
    }
    if (oldRows.length) {
      try { await limit(c.from("cart_items").delete().eq("user_id", user.id).eq("colour_id", "")); } catch (e) { /* tidied next time */ }
    }
  }

  function onAuth() {
    if (!ACC) return;
    var st = ACC.status();
    if (!st.authReady) return;
    var user = accountUser();
    if (user) {
      if (remote.user !== user.id && !remote.off) syncAccount(user);
      return;
    }
    remote.user = null;
    remote.ready = false;
    if (bag.owner) {               // signed out: this was the account's copy
      bag = { owner: null, items: [] };
      save();
      changed();
    }
  }

  /* ==================================================================
     HEADER: the bag icon and its number
     ================================================================== */
  function renderCount() {
    var n = started ? summary().count : bag.items.reduce(function (s, l) { return s + l.qty; }, 0);
    $$("[data-bag-count]").forEach(function (el) { el.textContent = n > 99 ? "99+" : String(n); el.hidden = !n; });
    $$("[data-bag-link]").forEach(function (a) {
      a.setAttribute("aria-label", n ? "My bag, " + plural(n, "piece", "pieces") : "My bag");
    });
  }
  function pulse() {
    $$("[data-bag-link]").forEach(function (a) {
      a.classList.remove("is-bumped"); void a.offsetWidth; a.classList.add("is-bumped");
    });
  }

  /* ==================================================================
     SHARED PIECES
     ================================================================== */
  function settings() { return (shop && shop.settings) || {}; }
  /* gift cards (supabase/23_gift_cards.sql): on sale? and can one be used at checkout? */
  function giftSale() { var s = settings(); return s.gift_cards_on === true && Array.isArray(s.payment_methods) && s.payment_methods.indexOf("bank") > -1; }
  function giftUsable() { return settings().gift_cards_on !== undefined; }
  function giftDay(iso) {              // "2027-01-14" → "14 January 2027"
    var d = new Date(String(iso) + "T12:00:00");
    return isNaN(d) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  }
  function giftThumb() { return '<span class="gift-thumb">Gift<br>card</span>'; }
  /* what's left to pay after the gift card (null = the total isn't known yet) */
  function dueOf(o) { return o.total === null || o.total === undefined ? null : Math.max(0, o.total - (o.gift_used || 0)); }
  function checkoutReady() { return Array.isArray(settings().delivery_options) && Array.isArray(settings().payment_methods); }
  function waNumber() { return (shop && shop.whatsapp) || ""; }
  function waUrl(text) { return "https://wa.me/" + waNumber() + "?text=" + encodeURIComponent(text); }
  /* a full link on the website's public address (js/supabase-config.js → siteUrl),
     or on the address this page was opened on if that isn't set */
  function absUrl(path) {
    var site = String((window.CURVANA_SUPABASE || {}).siteUrl || "").trim().replace(/\/+$/, "");
    try { return new URL(path, /^https?:\/\//i.test(site) ? site + "/" : location.href).href; }
    catch (e) { return new URL(path, location.href).href; }
  }
  /* a piece's page, opened on the colour in the bag */
  function productUrl(p, colour) {
    var H = shop && shop.helpers;
    return H && H.productUrl ? H.productUrl(p, colour) : "/product/" + encodeURIComponent(p.id);
  }
  /* a line's photo: its colour's first photo */
  function thumb(p, i, col) {
    var H = shop.helpers;
    var ph = (col && (col.photos || [])[0]) || (p && (p.photos || [])[0]);
    return H.photoBox(ph, p ? "" : "No photo", { bg: H.tone(i) });
  }
  function dot(col) {
    var H = shop && shop.helpers;
    return col && H && H.swatchDot && has(col.name) ? H.swatchDot(col) : "";
  }
  function itemPhoto(src, i) {
    var H = shop.helpers;
    return H.photoBox(has(src) ? { src: H.photoUrl(src), alt: "" } : null, "", { bg: H.tone(i) });
  }

  /* "Send my bag on WhatsApp": always works, even if checkout can't be reached */
  function bagMessage(s) {
    var list = s.ok.map(function (l, i) {
      var p = l.product, cn = colourName(l);
      return (i + 1) + ". " + p.name + (has(p.code) ? " [" + p.code + "]" : "") + (cn ? ", colour " + cn : "") +
        ", size " + l.size + " × " + l.qty + " · " +
        (l.price === null ? "price on request" : money(l.price * l.qty) + wasText(l.wasPrice && l.wasPrice * l.qty, l.price * l.qty)) + "\n" + absUrl(productUrl(p, l.colour));
    }).join("\n\n");
    return "Hello Curvana & Co! I'd like to order these pieces from my bag:\n\n" + list +
      (s.unknown ? "" : "\n\nSubtotal: " + money(s.subtotal)) +
      "\n\nMy name: \nMy city: ";
  }

  function totalsHTML(o) {
    // o: {subtotal, unknownItems, deliveryLabel, fee (null = to confirm; undefined = not chosen), total,
    //     promo (the code), promoKind, promoText ("10% off"), discount (LKR off the pieces),
    //     giftUsed (LKR paid by a gift card), giftEnd (its last 4 letters)}
    var rows = '<div class="totals__row"><dt>Subtotal</dt><dd>' + (o.subtotal === null ? "To be confirmed" : money(o.subtotal)) + "</dd></div>";
    var freeByCode = has(o.promo) && o.promoKind === "free_delivery";
    if (has(o.promo) && !freeByCode) {
      rows += '<div class="totals__row totals__row--discount"><dt>Promo code ' + esc(o.promo) +
        (o.promoText ? '<span class="totals__sub">' + esc(o.promoText) + "</span>" : "") + "</dt><dd>" +
        (o.discount ? "−" + money(o.discount) : "LKR 0") + "</dd></div>";
    }
    if (o.fee !== undefined) {
      rows += '<div class="totals__row' + (freeByCode ? " totals__row--discount" : "") + '"><dt>Delivery' +
        (o.deliveryLabel || freeByCode ? '<span class="totals__sub">' + esc(o.deliveryLabel || "") +
          (freeByCode ? (o.deliveryLabel ? " · " : "") + "promo code " + esc(o.promo) : "") + "</span>" : "") + "</dt><dd>" +
        (o.fee === null ? "To be confirmed" : o.fee === 0 ? "Free" : money(o.fee)) + "</dd></div>";
    } else {
      rows += '<div class="totals__row"><dt>Delivery</dt><dd>Chosen at checkout</dd></div>';
    }
    var total = o.fee === undefined ? null : o.total;
    rows += '<div class="totals__row totals__row--total"><dt>Total</dt><dd>' + (total === null || total === undefined ? (o.fee === undefined ? "—" : "To be confirmed") : money(total)) + "</dd></div>";
    if (o.giftUsed) {
      rows += '<div class="totals__row totals__row--discount"><dt>Gift card <span class="nowrap">…' + esc(o.giftEnd || "") + "</span></dt><dd>−" + money(o.giftUsed) + "</dd></div>" +
        '<div class="totals__row totals__row--total"><dt>To pay</dt><dd>' + (total === null || total === undefined ? "To be confirmed" : money(Math.max(0, total - o.giftUsed))) + "</dd></div>";
    }
    var note = o.subtotal === null ? "Some pieces are price on request. We'll confirm the total on WhatsApp before anything is sent."
      : o.fee === null ? "We'll confirm the delivery charge on WhatsApp before anything is sent." : "";
    return '<dl class="totals">' + rows + "</dl>" + (note ? '<p class="totals__note">' + note + "</p>" : "");
  }

  /* ==================================================================
     BAG PAGE (bag.html)
     ================================================================== */
  function initBagPage() {
    var root = $("#bag");
    if (!root) return;
    var focusAfter = null;

    function lineHTML(l, i) {
      var p = l.product, url = p ? esc(productUrl(p, l.colour)) : "", cn = colourName(l);
      var name = p ? esc(p.name) : "A piece that's no longer on the shop";
      var what = (cn ? esc(cn) + ", " : "") + "size " + esc(l.size);
      var inCol = cn ? " in " + esc(cn) : "";
      var note = l.status === "unavailable" ? "This piece isn't available any more. Please remove it."
        : l.status === "no_colour" ? "This colour isn't available any more. Please remove it, or choose another colour on its page."
        : l.status === "sold_out" ? "Size " + esc(l.size) + inCol + " has just sold out. Please remove it, or choose another size on its page."
        : l.status === "low" ? "Only " + plural(l.max, "piece is", "pieces are") + " left in size " + esc(l.size) + inCol + "."
        : "";
      var each = l.price === null ? (p ? "Price on request" : "") : money(l.price) + (l.qty > 1 ? " each" : "") +
        (onSale(l.wasPrice, l.price) ? " " + wasHTML(l.wasPrice, l.price) : "");
      var canStep = l.status === "ok" || l.status === "low";
      var key = esc(l.id) + '" data-colour="' + esc(l.colour) + '" data-size="' + esc(l.size);
      return '<li class="bag-line' + (l.status === "ok" ? "" : " is-problem") + '">' +
        (p ? '<a class="bag-line__media" href="' + url + '" tabindex="-1" aria-hidden="true">' + thumb(p, i, l.col) + "</a>"
           : '<span class="bag-line__media" aria-hidden="true">' + thumb(null, i) + "</span>") +
        '<div class="bag-line__body">' +
          '<h2 class="bag-line__name">' + (p ? '<a href="' + url + '">' + name + "</a>" : name) + "</h2>" +
          '<p class="bag-line__meta">' + (cn ? dot(l.col) + "Colour: " + esc(cn) + " · " : "") + "Size " + esc(l.size) +
            (p && has(p.code) ? '<span class="bag-line__code"> · ' + esc(p.code) + "</span>" : "") + "</p>" +
          (each ? '<p class="bag-line__each">' + each + "</p>" : "") +
          (note ? '<p class="bag-line__note" role="note">' + note + "</p>" : "") +
          '<div class="bag-line__actions">' +
            (canStep ?
              '<div class="qty" role="group" aria-label="Quantity of ' + name + ", " + what + '">' +
                '<button class="qty__btn" type="button" data-qty="-1" data-id="' + key + '" aria-label="One fewer"' + (l.qty <= 1 ? " disabled" : "") + ">−</button>" +
                '<span class="qty__n" aria-live="polite">' + l.qty + "</span>" +
                '<button class="qty__btn" type="button" data-qty="1" data-id="' + key + '" aria-label="One more"' + (l.qty >= l.max ? " disabled" : "") + ">+</button>" +
              "</div>" : "") +
            '<button class="link-btn" type="button" data-remove data-id="' + key + '">Remove<span class="visually-hidden"> ' + name + ", " + what + "</span></button>" +
          "</div>" +
        "</div>" +
        '<p class="bag-line__total">' + (l.status === "ok" ? (l.price === null ? "" : money(l.price * l.qty)) : "") + "</p>" +
      "</li>";
    }

    function render() {
      var s = summary();
      var html = '<header class="page__head"><p class="eyebrow">Your bag</p><h1 class="page__title" tabindex="-1">My bag.</h1>' +
        (s.lines.length ? '<p class="page__lead">' + plural(s.count, "piece", "pieces") + ". No account needed to check out.</p>" : "") + "</header>";
      if (!s.lines.length) {
        html += '<div class="wish-empty"><p>Your bag is empty. Choose a size on any piece and tap “Add to bag”.</p>' +
          '<a class="btn btn--solid" href="shop.html">Explore the collection</a></div>';
        root.innerHTML = html;
        return;
      }
      var blocked = s.problems.some(function (l) { return l.status !== "low"; }) || s.problems.length > 0;
      html += '<div class="bag">' +
        '<ul class="bag-list" aria-label="Pieces in your bag">' + s.lines.map(lineHTML).join("") + "</ul>" +
        '<aside class="bag-summary" aria-labelledby="bag-summary-title">' +
          '<h2 class="bag-summary__title" id="bag-summary-title">Summary</h2>' +
          totalsHTML({ subtotal: s.ok.length ? s.subtotal : 0, fee: undefined }) +
          (blocked ? '<p class="bag-summary__warn" role="status">Please sort out the pieces marked above before checking out.</p>' : "") +
          '<a class="btn btn--solid btn--lg btn--block' + (blocked || !s.ok.length ? ' is-disabled" aria-disabled="true' : "") + '" href="checkout.html" data-checkout-link>Checkout</a>' +
          (s.ok.length ? '<a class="text-link bag-summary__wa" href="' + esc(waUrl(bagMessage(s))) + '" target="_blank" rel="noopener">' + icon("wa") + "Or send my bag on WhatsApp</a>" : "") +
          '<ul class="assure">' + payLine() + '<li>Islandwide delivery across Sri Lanka</li><li>We confirm every order with you on WhatsApp</li></ul>' +
        "</aside>" +
      "</div>";
      root.innerHTML = html;
      if (focusAfter) {
        var el = $(focusAfter, root) || $(".page__title", root);
        focusAfter = null;
        if (el && !el.disabled) el.focus(); else if (el) $(".page__title", root).focus();
      }
    }

    root.addEventListener("click", function (e) {
      var b = e.target.closest("[data-qty], [data-remove], [data-checkout-link]");
      if (!b) return;
      if (b.hasAttribute("data-checkout-link")) {
        if (b.getAttribute("aria-disabled") === "true") e.preventDefault();
        return;
      }
      var id = b.getAttribute("data-id"), colour = b.getAttribute("data-colour") || "", size = b.getAttribute("data-size");
      var line = findLine(id, colour, size);
      if (!line) return;
      if (b.hasAttribute("data-remove")) {
        var all = $$("[data-remove]", root), at = all.indexOf(b);
        focusAfter = all.length > 1 ? '.bag-line:nth-child(' + (Math.min(at, all.length - 2) + 1) + ') [data-remove]' : null;
        remove(id, colour, size);
        toast("Removed from your bag.");
        return;
      }
      var to = line.qty + Number(b.getAttribute("data-qty"));
      var l = lines().filter(function (x) { return x.id === id && x.colour === colour && x.size === size; })[0];
      if (to < 1 || (l && to > l.max)) return;
      focusAfter = '[data-qty="' + b.getAttribute("data-qty") + '"][data-id="' + id + '"][data-colour="' + colour + '"][data-size="' + size + '"]';
      setQty(id, colour, size, to);
    });

    listeners.push(render);
    render();
  }

  /* ==================================================================
     CHECKOUT PAGE (checkout.html)
     ================================================================== */
  function initCheckout() {
    var root = $("#checkout");
    if (!root) return;
    var form = $("[data-co-form]", root);
    var body = $("[data-co-body]", root), stateBox = $("[data-co-state]", root);
    var sumBox = $("[data-co-summary]", root), msgBox = $("[data-co-msg]", root);
    var placing = false, ref = uuid(), serverProblems = {}, filledFromProfile = false;
    var S = settings();
    /* the promo code, once "Apply" has checked it with the database (check_promo, 07):
       {code, kind, value, min_total, discount, free_delivery, label}. The discount is
       worked out again here when the bag changes, the same way the database does it,
       and the database checks it once more when the order is placed. */
    var promo = null, promoBusy = false;
    /* the gift card used to pay, once "Apply" has checked it (check_gift_card, 23): {code, code_end, balance,
       expires_on}. Only the code is sent with the order: the database checks it again and takes the money off. */
    var gcard = null, gcardBusy = false;
    /* buying a gift card (checkout.html?gift=1, from gift-cards.html): the same page, without the bag,
       the delivery address and the codes */
    var buying = new URLSearchParams(location.search).get("gift") === "1", giftBuy = buying ? readGift() : null;
    var promoBox = $("[data-co-promo]", form), promoInput = form.elements.promo;
    var promoStatus = $("[data-promo-status]", form), promoBtn = $("[data-promo-apply]", form);
    if (promoBox) promoBox.hidden = buying || !(shop && shop.discounts);
    var gcBox = $("[data-co-giftcard]", form), gcInput = form.elements.giftcode;
    var gcStatus = $("[data-gc-status]", form), gcBtn = $("[data-gc-apply]", form);
    if (gcBox) {
      gcBox.hidden = buying || !giftUsable();
      if (promoBox && promoBox.hidden) $(".co-section__num", gcBox).textContent = "5";
    }
    if (buying) {
      $$("[data-co-not-gift]", form).forEach(function (el) { el.hidden = true; });
      $("[data-co-pay-num]", form).textContent = "2";
      $("[data-co-email-opt]", form).hidden = true;
      $("[data-co-email-hint]", form).hidden = false;
      form.email.required = true;
      $("[data-co-lead]", root).textContent = "Tell us who you are, then send your order to us on WhatsApp. You pay by bank transfer, and the gift card is emailed once your payment is in.";
    }

    function showState(html) {
      body.hidden = true;
      stateBox.innerHTML = html;
      stateBox.hidden = false;
    }

    function options() { return Array.isArray(S.delivery_options) ? S.delivery_options : []; }
    function payMethods() {
      var on = Array.isArray(S.payment_methods) ? S.payment_methods : [];
      return PAY_ORDER.filter(function (k) { return on.indexOf(k) > -1 && (!buying || k === "bank"); });
    }
    function district() { return form.district.value; }
    function allowed(opt) {
      var d = Array.isArray(opt.districts) ? opt.districts : [];
      return !d.length || !district() || d.indexOf(district()) > -1;
    }
    function chosenOption() {
      var r = $("input[name=delivery]:checked", form);
      return r ? options().filter(function (o) { return o.id === r.value; })[0] || null : null;
    }
    function feeFor(opt, s) {
      if (!opt) return undefined;
      var fee = typeof opt.fee === "number" ? opt.fee : null;
      if (fee !== null && s.subtotal !== null && typeof opt.free_over === "number" && s.subtotal >= opt.free_over) fee = 0;
      return fee;
    }
    function feeText(opt) {
      var fee = typeof opt.fee === "number" ? opt.fee : null;
      var t = fee === null ? "Charge confirmed on WhatsApp" : fee === 0 ? "Free" : money(fee);
      if (fee && typeof opt.free_over === "number") t += " · free over " + money(opt.free_over);
      return t;
    }

    function renderDelivery() {
      var box = $("[data-co-delivery]", form), current = chosenOption();
      var opts = options();
      if (current && !allowed(current)) current = null;
      var usable = opts.filter(allowed);
      if (!current && usable.length === 1) current = usable[0];
      box.innerHTML = opts.map(function (o) {
        var ok = allowed(o), d = Array.isArray(o.districts) ? o.districts : [];
        var where = d.length ? (ok && district() ? "" : "Only for " + d.join(", ") + (district() && !ok ? " (not " + district() + ")" : "")) : "";
        return '<label class="choice' + (ok ? "" : " is-off") + '">' +
          '<input type="radio" name="delivery" value="' + esc(o.id) + '"' + (current && current.id === o.id ? " checked" : "") + (ok ? "" : " disabled") + ">" +
          '<span class="choice__body"><span class="choice__label">' + esc(o.label) + "</span>" +
            (has(o.note) ? '<span class="choice__text">' + esc(o.note) + "</span>" : "") +
            (where ? '<span class="choice__text">' + esc(where) + "</span>" : "") +
          "</span>" +
          '<span class="choice__price">' + esc(feeText(o)) + "</span>" +
        "</label>";
      }).join("") || '<p class="field__hint">Delivery options are being set up. Please send your bag on WhatsApp instead.</p>';
    }
    function renderPayment() {
      var box = $("[data-co-payment]", form), cur = $("input[name=payment]:checked", form);
      var list = payMethods(), sel = cur ? cur.value : list.length === 1 ? list[0] : "";
      if (paidByGift()) { box.innerHTML = '<p class="notice-box" data-paid-by-gift>Your gift card pays for the whole order. There’s nothing more to pay.</p>'; return; }
      box.innerHTML = list.map(function (k) {
        return '<label class="choice">' +
          '<input type="radio" name="payment" value="' + k + '"' + (sel === k ? " checked" : "") + ">" +
          '<span class="choice__body"><span class="choice__label">' + PAY[k].label + '</span><span class="choice__text">' + PAY[k].text + "</span></span>" +
        "</label>";
      }).join("");
    }

    /* the order's sums as they are now; the database works them out again when the order is placed */
    function sums() {
      var s = summary(), opt = chosenOption(), fee = feeFor(opt, s), pr = promoNow(s);
      if (pr && pr.free_delivery && fee !== undefined) fee = 0;
      var disc = pr ? pr.discount : 0;
      var total = fee === undefined || fee === null || s.subtotal === null ? null : s.subtotal - disc + fee;
      var used = gcard && s.subtotal !== null ? Math.min(gcard.balance, total === null ? s.subtotal - disc : total) : 0;
      return { s: s, opt: opt, fee: fee, pr: pr, disc: disc, total: total, used: used };
    }
    function paidByGift() {
      if (buying || !gcard) return false;
      var x = sums();
      return x.used > 0 && x.used === x.total;
    }
    function renderGiftBuy() {
      sumBox.innerHTML =
        '<div class="co-summary__head"><h2 class="co-summary__title">Your order</h2><a class="link-btn" href="gift-cards.html">Edit gift card</a></div>' +
        '<ul class="co-items"><li class="co-item"><span class="co-item__media" aria-hidden="true">' + giftThumb() + "</span>" +
          '<span class="co-item__body"><span class="co-item__name">Gift card for ' + esc(giftBuy.recipient_name) + '</span><span class="co-item__meta">' + esc(giftBuy.recipient_email) + "</span>" +
            '<span class="co-item__meta">' + (giftBuy.send_on ? "Emailed on " + esc(giftDay(giftBuy.send_on)) : "Emailed as soon as it’s paid") + "</span></span>" +
          '<span class="co-item__price">' + money(giftBuy.amount) + "</span></li></ul>" +
        totalsHTML({ subtotal: giftBuy.amount, fee: 0, deliveryLabel: "Sent by email", total: giftBuy.amount });
    }

    function renderSummary() {
      if (buying) { renderGiftBuy(); return; }
      var x = sums(), s = x.s, opt = x.opt, fee = x.fee, pr = x.pr, disc = x.disc, total = x.total;
      if (!!$("[data-paid-by-gift]", form) !== paidByGift()) renderPayment();     // the gift card covers it all now, or not any more
      var items = s.lines.map(function (l, i) {
        var p = l.product, cn = colourName(l), sp = serverProblems[lineKey(l.id, l.colour, l.size)];
        var bad = l.status !== "ok" || sp;
        var why = sp || (l.status === "unavailable" ? "No longer available" : l.status === "no_colour" ? "Colour no longer available"
          : l.status === "sold_out" ? "Sold out" : l.status === "low" ? "Only " + l.max + " left" : "");
        return '<li class="co-item' + (bad ? " is-problem" : "") + '">' +
          '<span class="co-item__media" aria-hidden="true">' + thumb(p, i, l.col) + '<span class="co-item__qty">' + l.qty + "</span></span>" +
          '<span class="co-item__body"><span class="co-item__name">' + (p ? esc(p.name) : "Unavailable piece") + "</span>" +
            '<span class="co-item__meta">' + (cn ? dot(l.col) + esc(cn) + " · " : "") + "Size " + esc(l.size) + (l.qty > 1 ? " · × " + l.qty : "") + "</span>" +
            (why ? '<span class="co-item__warn">' + esc(why) + "</span>" : "") +
          "</span>" +
          '<span class="co-item__price">' + (l.price === null ? "On request" : money(l.price * l.qty) +
            (onSale(l.wasPrice, l.price) ? '<span class="co-item__was">' + wasHTML(l.wasPrice * l.qty, l.price * l.qty) + "</span>" : "")) + "</span>" +
        "</li>";
      }).join("");
      sumBox.innerHTML =
        '<div class="co-summary__head"><h2 class="co-summary__title">Your order</h2><a class="link-btn" href="bag.html">Edit bag</a></div>' +
        '<ul class="co-items">' + items + "</ul>" +
        totalsHTML({ subtotal: s.subtotal, fee: fee, deliveryLabel: opt ? opt.label : "", total: total,
          promo: pr ? pr.code : "", promoKind: pr ? pr.kind : "", promoText: pr ? pr.label : "", discount: disc,
          giftUsed: x.used, giftEnd: gcard ? gcard.code_end : "" });
    }

    /* ---------- the gift card box ---------- */
    function showGiftCard() {
      if (!gcStatus) return;
      gcStatus.innerHTML = gcard
        ? '<span class="promo-status__ok">Gift card <strong>…' + esc(gcard.code_end) + "</strong> applied. Balance " + money(gcard.balance) + ", valid until " + esc(giftDay(gcard.expires_on)) + ".</span> " +
          '<button class="link-btn" type="button" data-gc-remove>Remove<span class="visually-hidden"> the gift card</span></button>'
        : "";
      if (gcBtn) gcBtn.hidden = !!gcard;
    }
    function dropGiftCard(why) {
      gcard = null;
      if (why) fieldError("giftcode", why);
      showGiftCard();
      renderSummary();
    }
    /* letters and numbers only, so "curv 7kq2 mm4x" is the same as "CURV-7KQ2-MM4X" */
    function plainCode(v) { return String(v || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase().replace(/^CURV(?=.{8}$)/, ""); }
    async function applyGiftCard() {
      if (gcardBusy) return false;
      fieldError("giftcode", "");
      var code = gcInput.value.trim();
      if (!code) { fieldError("giftcode", "Type your gift card code first."); gcInput.focus(); return false; }
      if (summary().subtotal === null) { fieldError("giftcode", "A gift card can't be used while your bag has a piece with “price on request”. Message us on WhatsApp and we'll help."); return false; }
      var c = db();
      if (!c) { fieldError("giftcode", "This page didn't load properly. Please reload it and try again."); return false; }
      gcardBusy = true;
      var label = gcBtn.textContent, r;
      gcBtn.disabled = true; gcBtn.textContent = "Checking…";
      try { r = await limit(c.rpc("check_gift_card", { p_code: code })); } catch (err) { r = { error: err }; }
      gcardBusy = false;
      gcBtn.disabled = false; gcBtn.textContent = label;
      if (r.error || !r.data || !r.data.ok) {
        dropGiftCard(r.data && r.data.message ? r.data.message
          : r.error && isNetwork(r.error) ? "We couldn't check the gift card. Check your internet connection and try again."
          : "We couldn't check the gift card. Please try again.");
        gcInput.focus();
        return false;
      }
      gcard = r.data;
      gcard.code = code;
      showGiftCard();
      renderSummary();
      return true;
    }
    if (gcBtn && gcInput) {
      gcBtn.addEventListener("click", function () { applyGiftCard(); });
      gcInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); if (!gcard) applyGiftCard(); }
      });
      gcInput.addEventListener("input", function () {
        if (gcard && plainCode(gcInput.value) !== plainCode(gcard.code)) dropGiftCard("");     // a different code: the applied one no longer counts
      });
      gcBox.addEventListener("click", function (e) {
        if (!e.target.closest("[data-gc-remove]")) return;
        gcInput.value = "";
        fieldError("giftcode", "");
        dropGiftCard("");
        gcInput.focus();
      });
    }

    /* ---------- the promo code ---------- */
    function cleanCode(v) { return String(v || "").replace(/\s/g, "").toUpperCase(); }
    /* the applied code with its discount for the bag as it is now, or null */
    function promoNow(s) {
      if (!promo) return null;
      if (s.subtotal === null && (promo.kind !== "free_delivery" || promo.min_total)) return null;
      if (promo.min_total && s.subtotal < promo.min_total) return null;
      var d = promo.kind === "percent" ? Math.round(s.subtotal * promo.value / 100)
        : promo.kind === "amount" ? Math.min(promo.value, s.subtotal) : 0;
      return { code: promo.code, kind: promo.kind, label: promo.label || promoLabel(promo.kind, promo.value), free_delivery: !!promo.free_delivery, discount: Math.max(0, d) };
    }
    function showPromo() {
      if (!promoStatus) return;
      var pr = promo && promoNow(summary());
      promoStatus.innerHTML = pr
        ? '<span class="promo-status__ok"><strong>' + esc(pr.code) + "</strong> applied: " + esc(pr.label) +
            (pr.discount ? " <span class=\"nowrap\">(−" + money(pr.discount) + ")</span>" : "") + ".</span> " +
            '<button class="link-btn" type="button" data-promo-remove>Remove<span class="visually-hidden"> the code ' + esc(pr.code) + "</span></button>"
        : "";
      if (promoBtn) promoBtn.hidden = !!pr;
    }
    function dropPromo(why) {
      promo = null;
      if (why) fieldError("promo", why);
      showPromo();
      renderSummary();
    }
    async function applyPromo() {
      if (promoBusy) return false;
      var code = cleanCode(promoInput.value);
      fieldError("promo", "");
      if (!code) { fieldError("promo", "Type your promo code first."); promoInput.focus(); return false; }
      var c = db();
      if (!c) { fieldError("promo", "This page didn't load properly. Please reload it and try again."); return false; }
      var s = summary();
      promoBusy = true;
      var label = promoBtn ? promoBtn.textContent : "";
      if (promoBtn) { promoBtn.disabled = true; promoBtn.textContent = "Checking…"; }
      var r;
      try {
        r = await limit(c.rpc("check_promo", {
          p_code: code,
          p_items: s.ok.map(function (l) { return { product_id: l.id, colour_id: l.colour, size: l.size, qty: l.qty }; }),
          p_phone: lkMobile(form.phone.value) || null
        }));
      } catch (err) { r = { error: err }; }
      promoBusy = false;
      if (promoBtn) { promoBtn.disabled = false; promoBtn.textContent = label; }
      if (r.error || !r.data) {
        var why = r.error && notSetUp(r.error) ? "Promo codes aren't available yet."
          : r.error && isNetwork(r.error) ? "We couldn't check the code. Check your internet connection and try again."
          : "We couldn't check the code. Please try again.";
        dropPromo(why);
        promoInput.focus();
        return false;
      }
      if (!r.data.ok) {
        dropPromo(r.data.message || "That code doesn't work.");
        promoInput.focus();
        return false;
      }
      promo = r.data;
      promoInput.value = promo.code;
      fieldError("promo", "");
      showPromo();
      renderSummary();
      return true;
    }
    if (promoBtn) promoBtn.addEventListener("click", function () { applyPromo(); });
    if (promoInput) {
      promoInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); if (!promo || cleanCode(promoInput.value) !== promo.code) applyPromo(); }
      });
      promoInput.addEventListener("input", function () {
        // typing a different code: the applied one no longer counts
        if (promo && cleanCode(promoInput.value) !== promo.code) { promo = null; showPromo(); renderSummary(); }
      });
    }
    if (promoBox) promoBox.addEventListener("click", function (e) {
      if (!e.target.closest("[data-promo-remove]")) return;
      promo = null;
      promoInput.value = "";
      fieldError("promo", "");
      showPromo();
      renderSummary();
      promoInput.focus();
    });

    function render() {
      if (buying) {
        if (!giftBuy || !giftSale()) {
          showState('<div class="wish-empty"><p>' + (giftSale() ? "Choose your gift card first, then come back to check out." : "Gift cards aren’t on sale on the website at the moment. Message us on WhatsApp and we’ll help.") + "</p>" +
            (giftSale() ? '<a class="btn btn--solid" href="gift-cards.html">Choose a gift card</a>'
              : '<a class="btn btn--solid" href="' + esc(waUrl("Hello Curvana & Co! I'd like to buy a gift card.")) + '" target="_blank" rel="noopener">' + icon("wa") + "Ask us on WhatsApp</a>") + "</div>");
          return;
        }
        stateBox.hidden = true;
        body.hidden = false;
        renderSummary();
        return;
      }
      var s = summary();
      if (!s.lines.length) {
        showState('<div class="wish-empty"><p>Your bag is empty, so there’s nothing to check out yet.</p><a class="btn btn--solid" href="shop.html">Explore the collection</a></div>');
        return;
      }
      if (!checkoutReady()) {
        showState('<div class="wish-empty"><p>Ordering on the website opens very soon. For now, send your bag to us on WhatsApp and we’ll take your order there.</p>' +
          '<a class="btn btn--solid" href="' + esc(waUrl(bagMessage(s))) + '" target="_blank" rel="noopener">' + icon("wa") + "Send my bag on WhatsApp</a></div>");
        return;
      }
      if (s.problems.length && !placing) {
        showState('<div class="wish-empty"><p>Some pieces in your bag have sold out or aren’t available any more. Please check your bag first.</p><a class="btn btn--solid" href="bag.html">Go to my bag</a></div>');
        return;
      }
      stateBox.hidden = true;
      body.hidden = false;
      if (promo && !promoNow(s)) {
        dropPromo(promo.min_total && s.subtotal !== null && s.subtotal < promo.min_total
          ? "This code needs an order of at least " + money(promo.min_total) + " (before delivery)."
          : "This code can't be used while your bag has a piece with “price on request”.");
        return;
      }
      renderSummary();
      showPromo();
    }

    /* ---------- the form ---------- */
    function fieldError(name, text) {
      var el = form.elements[name];
      if (!el) return;
      var input = el.length && !el.tagName ? el[0] : el;
      var err = document.getElementById("co-" + name + "-err");
      if (text) { if (input.setAttribute) input.setAttribute("aria-invalid", "true"); }
      else if (input.removeAttribute) input.removeAttribute("aria-invalid");
      if (err) err.textContent = text || "";
    }
    function clearErrors() {
      ["name", "phone", "email", "address", "city", "district", "postal_code", "note", "delivery", "payment", "promo", "giftcode"].forEach(function (n) { fieldError(n, ""); });
      msg("");
    }
    function msg(html) {
      msgBox.innerHTML = html || "";
    }
    function focusField(name) {
      var el = form.elements[name];
      if (!el) return;
      if (el.length && !el.tagName) el = $("input[name=" + name + "]:not(:disabled)", form);
      if (el) { el.focus(); if (el.scrollIntoView) el.scrollIntoView({ block: "center" }); }
    }

    function values() {
      return {
        name: form.name.value.trim().replace(/\s+/g, " "),
        phone: form.phone.value.trim(),
        email: form.email.value.trim(),
        address: form.address.value.trim(),
        city: form.city.value.trim().replace(/\s+/g, " "),
        district: form.district.value,
        postal_code: form.postal_code.value.replace(/\s/g, ""),
        note: form.note.value.trim()
      };
    }
    function validate(v) {
      var bad = [];
      if (v.name.length < 2) bad.push(["name", "Please type your full name."]);
      else if (v.name.length > 120) bad.push(["name", "Please use at most 120 characters."]);
      if (!lkMobile(v.phone)) bad.push(["phone", "Please type a Sri Lankan mobile number, e.g. 077 123 4567."]);
      if (buying && !EMAIL.test(v.email)) bad.push(["email", "Please type your email address: we send you a copy of the gift card."]);
      else if (v.email && (!EMAIL.test(v.email) || v.email.length > 254)) bad.push(["email", "That email address doesn't look right. You can also leave it empty."]);
      if (buying) return $("input[name=payment]:checked", form) ? bad : bad.concat([["payment", "Please choose how you'd like to pay."]]);
      if (v.address.length < 5) bad.push(["address", "Please type your house number and street."]);
      else if (v.address.length > 500) bad.push(["address", "Please use at most 500 characters."]);
      if (v.city.length < 2) bad.push(["city", "Please type your city or town."]);
      if (DISTRICTS.indexOf(v.district) < 0) bad.push(["district", "Please choose your district."]);
      if (!/^(\d{5})?$/.test(v.postal_code)) bad.push(["postal_code", "A postal code has 5 numbers, e.g. 10350. You can leave it empty."]);
      if (v.note.length > 500) bad.push(["note", "Please keep your notes under 500 characters."]);
      if (!chosenOption()) bad.push(["delivery", "Please choose how you'd like it delivered."]);
      if (!paidByGift() && !$("input[name=payment]:checked", form)) bad.push(["payment", "Please choose how you'd like to pay."]);
      return bad;
    }

    /* signed in: fill in the name, phone, email and address from My account (only empty boxes) */
    function prefill() {
      if (!ACC || filledFromProfile) return;
      var user = accountUser();
      if (!user) return;
      var prof = (ACC.profile && ACC.profile()) || null;
      function put(el, v) { if (el && !el.value.trim() && has(v)) el.value = v; }
      put(form.name, (prof && prof.full_name) || (user.user_metadata && user.user_metadata.full_name));
      put(form.email, user.email);
      if (prof) {
        put(form.phone, prof.phone);
        put(form.address, prof.address);
        filledFromProfile = true;
        var note = $("[data-co-signed-in]", root);
        if (note) note.hidden = false;
      }
    }

    form.addEventListener("input", function (e) {
      var n = e.target.name;
      if (n && e.target.getAttribute("aria-invalid") === "true") fieldError(n, "");
    });
    form.addEventListener("change", function (e) {
      var n = e.target.name;
      if (n === "district") { renderDelivery(); fieldError("district", ""); }
      if (n === "delivery") fieldError("delivery", "");
      if (n === "payment") fieldError("payment", "");
      if (n === "phone") { var f = lkMobile(form.phone.value); if (f) form.phone.value = f; }
      renderSummary();
    });

    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      if (placing) return;
      clearErrors();
      var s = summary();
      if (!buying && (!s.ok.length || s.problems.length)) { render(); return; }
      var v = values();
      var bad = validate(v);
      if (bad.length) {
        bad.forEach(function (b) { fieldError(b[0], b[1]); });
        msg(bad.length === 1 ? "Please check the box marked in red." : "Please check the " + bad.length + " boxes marked in red.");
        focusField(bad[0][0]);
        return;
      }
      if (gcBox && !gcBox.hidden && plainCode(gcInput.value) && !gcard) {
        msg(await applyGiftCard() ? "Your gift card is applied. Check the total, then tap “Place order via WhatsApp” again."
          : "Please check the gift card code, or clear the box, then place your order.");
        return;
      }
      if (promoInput && promoBox && !promoBox.hidden && cleanCode(promoInput.value) && (!promo || cleanCode(promoInput.value) !== promo.code)) {
        if (await applyPromo()) {
          msg("Your promo code is applied. Check the total, then tap “Place order via WhatsApp” again.");
          var sum = $("[data-co-summary]", root);
          if (sum && window.matchMedia && window.matchMedia("(min-width: 64em)").matches) sum.scrollIntoView({ block: "nearest" });
        } else {
          msg("Please check the promo code, or clear the box, then place your order.");
        }
        return;
      }
      var c = db();
      if (!c) { msg("This page didn't load properly. Please reload it and try again."); return; }
      placing = true;
      var btn = $("[data-co-submit]", form), label = btn.innerHTML;
      btn.disabled = true;
      btn.textContent = "Placing your order…";
      var pay = $("input[name=payment]:checked", form);
      var r, args = buying ? {
        p_gift: giftBuy,
        p_customer: { name: v.name, phone: v.phone, email: v.email },
        p_trap: form.website ? form.website.value : "",
        p_ref: ref
      } : {
        p_items: s.ok.map(function (l) { return { product_id: l.id, colour_id: l.colour, size: l.size, qty: l.qty }; }),
        p_customer: { name: v.name, phone: v.phone, email: v.email, address: v.address, city: v.city,
          district: v.district, postal_code: v.postal_code, note: v.note },
        p_delivery_method: buying ? "" : chosenOption().id,
        p_payment_method: pay ? pay.value : "bank",        // (not used when a gift card pays for it all)
        p_trap: form.website ? form.website.value : "",
        p_ref: ref
      };
      // only the code is sent: the database works out the discount itself
      if (!buying && promo && promoNow(s)) args.p_promo = promo.code;
      if (!buying && gcard) args.p_gift = gcard.code;
      try {
        r = await limit(c.rpc(buying ? "place_gift_order" : "place_order", args));
      } catch (err) { r = { error: err }; }
      placing = false;
      btn.disabled = false;
      btn.innerHTML = label;
      if (r.error || !r.data) { failed(r.error, s); return; }
      if (r.data.gift_error) {
        dropGiftCard(r.data.gift_error);
        msg("Your order wasn't placed: " + esc(r.data.gift_error) + " Remove the gift card or try again, then place your order.");
        focusField("giftcode");
        return;
      }

      var order = r.data;
      order.whatsapp = waNumber();
      ssSet(LAST_ORDER_KEY, JSON.stringify(order));
      if (buying) {
        ssSet(GIFT_KEY, "");
        location.href = "order.html?t=" + encodeURIComponent(order.token) + "&new=1";
        return;
      }
      // the pieces just ordered come out of the bag
      bag.items = bag.items.filter(function (l) {
        return !order.items.some(function (it) {
          // an order saved before colours has no colour_id: it was for the line sent
          var sameColour = it.colour_id === undefined || it.colour_id === null || it.colour_id === l.colour ||
            (it.colour_id === "" && colourOf(byId[l.id], "") === colourOf(byId[l.id], l.colour));
          return it.product_id === l.id && it.size === l.size && sameColour;
        });
      });
      save();
      changed();
      location.href = "order.html?t=" + encodeURIComponent(order.token) + "&new=1";
    });

    function failed(err, s) {
      var code = String((err && err.code) || ""), text = esc(errText(err));
      var waBtn = ' <a class="text-link" href="' + esc(waUrl(buying ? "Hello Curvana & Co! I'd like to buy a gift card of " + money(giftBuy.amount) + " for " + giftBuy.recipient_name + "." : bagMessage(s))) +
        '" target="_blank" rel="noopener">' + (buying ? "Ask us on WhatsApp instead" : "Send my bag on WhatsApp instead") + "</a>.";
      if (!err) { msg("Something went wrong. Please try again." + waBtn); return; }
      if (buying && code === "CUVAL" && /^(amount|recipient_|sender_|message|send_on)/.test(err.hint || "")) {
        msg(text + ' <a class="text-link" href="gift-cards.html">Edit the gift card</a>');
        return;
      }
      if (code === "CUVAL" && err.hint && err.hint !== "items") {
        fieldError(err.hint, errText(err));
        msg("Please check the box marked in red.");
        focusField(err.hint);
        return;
      }
      if (code === "CUITM") {
        var list = [];
        try { list = JSON.parse(err.details || "[]"); } catch (x) { list = []; }
        serverProblems = {};
        list.forEach(function (pb) {
          var why = pb.problem === "low_stock" ? "Only " + pb.available + " left" : pb.problem === "sold_out" ? "Just sold out" : "No longer available";
          // match the line, whichever way the colour was given ("" = the first colour)
          s.ok.forEach(function (l) {
            if (l.id !== pb.product_id || l.size !== pb.size) return;
            var c = pb.colour_id;
            if (c === undefined || c === null || c === l.colour || (c === "" && l.col && l.product && l.product.colours[0] === l.col)) {
              serverProblems[lineKey(l.id, l.colour, l.size)] = why;
            }
          });
        });
        renderSummary();
        msg(text + ' <a class="text-link" href="bag.html">Update my bag</a>');
        msgBox.scrollIntoView({ block: "center" });
        return;
      }
      if (code === "CUPRO") {
        dropPromo(errText(err));
        msg("Your order wasn't placed: " + text + " Remove the code or try another one, then place your order again.");
        focusField("promo");
        return;
      }
      if (code === "CUSET") {
        if (err.hint === "delivery" || err.hint === "payment") fieldError(err.hint, errText(err));
        msg(text + " If it keeps happening, please reload the page.");
        return;
      }
      if (code === "23505") ref = uuid();     // the same attempt with different details: try again as a new one
      if (code === "CURAT" || code === "CUSPM") { msg(text + waBtn); return; }
      if (notSetUp(err)) { msg("Ordering on the website isn't open yet." + waBtn); return; }
      if (isNetwork(err)) {
        msg("We couldn't reach our system. Check your internet connection and tap the button again: you won't be charged or get a second order." + waBtn);
        return;
      }
      msg("Your order wasn't sent (" + text + "). Please try again." + waBtn);
    }

    if (ACC) ACC.onAuthChange(function () { prefill(); });
    listeners.push(function () { if (!placing) render(); });
    showPromo();
    showGiftCard();
    renderDelivery();
    renderPayment();
    render();
    prefill();
  }

  /* ==================================================================
     GIFT CARDS PAGE (gift-cards.html): choose one, then checkout.html?gift=1.
     The choice stays in this browser tab until the order is placed.
     ================================================================== */
  var GIFT_AMOUNTS = [2500, 5000, 10000];
  function readGift() {
    var g = null;
    try { g = JSON.parse(ssGet(GIFT_KEY) || "null"); } catch (e) { g = null; }
    return g && typeof g === "object" && g.amount > 0 && has(g.recipient_email) ? g : null;
  }
  function initGiftPage() {
    var root = $("#gift-cards");
    if (!root) return;
    var form = $("[data-gift-form]", root), state = $("[data-gift-state]", root);
    var S = settings(), min = Number(S.gift_min) || 0, max = Number(S.gift_max) || 0;
    if (!giftSale()) {
      state.innerHTML = '<div class="wish-empty"><p>Gift cards aren’t on sale on the website at the moment. Message us on WhatsApp and we’ll help.</p>' +
        '<a class="btn btn--solid" href="' + esc(waUrl("Hello Curvana & Co! I'd like to buy a gift card.")) + '" target="_blank" rel="noopener">' + icon("wa") + "Ask us on WhatsApp</a></div>";
      return;
    }
    var picks = GIFT_AMOUNTS.filter(function (n) { return n >= min && n <= max; });
    $("[data-gift-amounts]", root).innerHTML = picks.concat(["other"]).map(function (n) {
      return '<label class="gift-amount"><input type="radio" name="amount" value="' + n + '"><span>' + (n === "other" ? "Other amount" : money(n)) + "</span></label>";
    }).join("");
    $("[data-gift-limits]", root).textContent = "From " + money(min) + " to " + money(max) + ".";
    var f = form.elements, today = new Date(Date.now() + 330 * 60000);             // Sri Lanka's date
    f.send_on.min = today.toISOString().slice(0, 10);
    f.send_on.max = new Date(today.getTime() + 365 * 86400000).toISOString().slice(0, 10);

    function picked() { var r = $("input[name=amount]:checked", form); return r ? r.value : ""; }
    function amount() {
      var v = picked();
      if (v !== "other") return Number(v) || 0;
      v = f.custom.value.replace(/[\s,]/g, "").replace(/^(rs\.?|lkr)/i, "");
      return /^\d{1,7}$/.test(v) ? Number(v) : 0;
    }
    function show() {
      $("[data-gift-custom]", root).hidden = picked() !== "other";
      var n = amount(), to = f.recipient_name.value.trim(), from = f.sender_name.value.trim(), m = f.message.value.trim();
      $("[data-gp-amount]", root).textContent = n ? money(n) : "LKR …";
      $("[data-gp-names]", root).textContent = [to ? "For " + to : "", from ? "from " + from : ""].filter(Boolean).join(", ") || "For someone you love";
      $("[data-gp-msg]", root).textContent = m;
    }
    function err(name, text) {
      var el = document.getElementById("gc-" + name + "-err"), box = name === "amount" ? f.custom : f[name];
      if (el) el.textContent = text || "";
      if (text) box.setAttribute("aria-invalid", "true"); else box.removeAttribute("aria-invalid");
    }
    var was = readGift();
    if (was) {
      ["recipient_name", "recipient_email", "sender_name", "message", "send_on"].forEach(function (k) { f[k].value = was[k] || ""; });
      if (picks.indexOf(was.amount) < 0) f.custom.value = was.amount;
    }
    var start = was ? (picks.indexOf(was.amount) < 0 ? "other" : was.amount) : picks.length ? picks[Math.min(1, picks.length - 1)] : "other";
    $('input[name=amount][value="' + start + '"]', form).checked = true;
    show();
    $("[data-gift-body]", root).hidden = false;

    form.addEventListener("input", function (e) {
      if (e.target.name === "custom" || e.target.name === "amount") err("amount", ""); else if (e.target.getAttribute("aria-invalid")) err(e.target.name, "");
      show();
      if (!$("[aria-invalid=true]", form)) $("[data-gift-msg]", root).textContent = "";
    });
    form.addEventListener("change", function (e) {
      if (e.target.name === "amount" && picked() === "other") { show(); f.custom.focus(); }
    });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var g = {
        amount: amount(),
        recipient_name: f.recipient_name.value.trim().replace(/\s+/g, " "),
        recipient_email: f.recipient_email.value.trim(),
        sender_name: f.sender_name.value.trim().replace(/\s+/g, " "),
        message: f.message.value.trim(),
        send_on: f.send_on.value || null
      }, bad = [];
      ["amount", "recipient_name", "recipient_email", "sender_name", "message", "send_on"].forEach(function (n) { err(n, ""); });
      if (!(g.amount >= min && g.amount <= max)) bad.push(["amount", "Please type an amount from " + money(min) + " to " + money(max) + ", without cents."]);
      if (!g.recipient_name) bad.push(["recipient_name", "Please type the name of the person it’s for."]);
      if (!EMAIL.test(g.recipient_email)) bad.push(["recipient_email", "Please type their email address: the gift card is sent there."]);
      if (!g.sender_name) bad.push(["sender_name", "Please type who it’s from."]);
      if (g.message.length > 300) bad.push(["message", "Please keep the message under 300 characters."]);
      if (f.send_on.validity.badInput || (g.send_on && (g.send_on < f.send_on.min || g.send_on > f.send_on.max))) bad.push(["send_on", "Please choose a date from today up to a year ahead, or leave it empty."]);
      if (bad.length) {
        bad.forEach(function (b) { err(b[0], b[1]); });
        $("[data-gift-msg]", root).textContent = bad.length === 1 ? "Please check the box marked in red." : "Please check the " + bad.length + " boxes marked in red.";
        (bad[0][0] === "amount" ? f.custom : f[bad[0][0]]).focus();
        return;
      }
      $("[data-gift-msg]", root).textContent = "";
      ssSet(GIFT_KEY, JSON.stringify(g));
      if (!readGift()) { $("[data-gift-msg]", root).textContent = "Your browser is blocking this page from remembering your choice. Please allow it to store data, or message us on WhatsApp."; return; }
      location.href = "checkout.html?gift=1";
    });
  }

  /* ==================================================================
     ORDER PAGE (order.html?t=<private code>&new=1)
     ================================================================== */
  function orderMessage(o) {
    var items = (o.items || []).map(function (it, i) {
      if (it.kind === "gift_card") return (i + 1) + ". Gift card" + (o.gift ? " for " + o.gift.recipient_name + (o.gift.send_on ? ", to email on " + giftDay(o.gift.send_on) : "") : "") + " · " + money(it.price);
      return (i + 1) + ". " + it.name + (it.code ? " [" + it.code + "]" : "") + (it.colour ? ", colour " + it.colour : "") +
        ", size " + it.size + " × " + it.qty + " · " +
        (it.price === null || it.price === undefined ? "price on request"
          : money(it.price * it.qty) + wasText(has(it.was_price) ? it.was_price * it.qty : null, it.price * it.qty)) +
        (it.slug ? "\n   " + absUrl("/product/" + encodeURIComponent(it.slug) + (it.colour_id ? "?colour=" + encodeURIComponent(it.colour_id) : "")) : "");
    }).join("\n");
    var pay = PAY[o.payment_method] ? PAY[o.payment_method].label : o.payment_method;
    return "Hello Curvana & Co! I've just placed order " + o.order_number + " on your website.\n\n" +
      items + "\n\n" +
      "Subtotal: " + (o.subtotal === null ? "to be confirmed" : money(o.subtotal)) + "\n" +
      (has(o.promo_code) && o.promo_kind !== "free_delivery" ? "Promo code " + o.promo_code + ": −" + money(o.discount || 0) + "\n" : "") +
      "Delivery (" + o.delivery_label + "): " + (o.delivery_fee === null ? "to be confirmed" : o.delivery_fee === 0 ? "free" : money(o.delivery_fee)) +
        (has(o.promo_code) && o.promo_kind === "free_delivery" ? " (promo code " + o.promo_code + ")" : "") + "\n" +
      "Total: " + (o.total === null ? "to be confirmed" : money(o.total)) + "\n" +
      (o.gift_used ? "Gift card …" + o.gift_code_end + ": −" + money(o.gift_used) + "\nTo pay: " + (dueOf(o) === null ? "to be confirmed" : money(dueOf(o))) + "\n" : "") +
      "Payment: " + pay + "\n\n" +
      "Name: " + o.customer_name + "\n" +
      (o.gift ? "" : "City: " + o.city + (o.district ? ", " + o.district + " district" : "") + "\n") + "\n" +
      "Please confirm my order. Thank you!";
  }

  function nextSteps(o, slipsOn) {
    var bank = settings().bank_details, due = dueOf(o);
    var steps = [];
    steps.push("<li><strong>Send your order on WhatsApp</strong> with the button above, so it reaches us straight away.</li>");
    steps.push("<li><strong>We confirm.</strong> We'll reply on WhatsApp to confirm " + (o.gift ? "your order" : "your pieces, sizes and address") +
      (o.total === null ? ", and the total" : "") + ".</li>");
    if (o.payment_method === "bank") {
      steps.push("<li><strong>Pay by bank transfer</strong> once we've confirmed" + (due === null ? "" : ": " + money(due)) +
        ". Use <strong>" + esc(o.order_number) + "</strong> as the reference, then " + (slipsOn ? "upload the payment slip on this page, or send us a photo of it on WhatsApp." : "send us a photo of the payment slip on WhatsApp.") +
        (has(bank) ? '<div class="bank-box"><p class="bank-box__title">Our bank details</p><p class="bank-box__text">' + esc(bank) + "</p></div>"
          : " We'll send you our bank details on WhatsApp.") + "</li>");
      steps.push(o.gift
        ? "<li><strong>We email it.</strong> Once your payment is in, the gift card goes to " + esc(o.gift.recipient_name) + (o.gift.send_on ? " on " + esc(giftDay(o.gift.send_on)) + ", and you get a copy straight away" : ", with a copy to you") + ".</li>"
        : "<li><strong>We send it.</strong> Your parcel goes out once the payment is in.</li>");
    } else if (o.payment_method === "gift") {
      steps.push("<li><strong>We send it.</strong> Your gift card has paid for it all: there's nothing more to pay.</li>");
    } else if (o.payment_method === "cod") {
      steps.push("<li><strong>We send it.</strong> Pay the courier in cash when your parcel arrives" + (due === null ? "." : ": " + money(due) + ".") + "</li>");
    } else {
      steps.push("<li><strong>We agree on payment</strong> together on WhatsApp, then send your parcel.</li>");
    }
    return '<ol class="next-steps">' + steps.join("") + "</ol>";
  }

  /* the courier and tracking number, once we've sent it (supabase/15_order_tools.sql) */
  function trackingHTML(o) {
    if (!o || !(has(o.courier_name) || has(o.tracking_number) || has(o.tracking_url))) return "";
    var url = /^https:\/\/[^\s<>"]+$/i.test(o.tracking_url || "") ? o.tracking_url : "";
    var lines = [];
    if (has(o.courier_name)) lines.push("Courier: <strong>" + esc(o.courier_name) + "</strong>");
    if (has(o.tracking_number)) lines.push("Tracking number: <strong>" + esc(o.tracking_number) + "</strong>");
    return '<div class="order-track">' +
      '<p class="order-message__label">Your parcel</p>' +
      (lines.length ? "<p>" + lines.join("<br>") + "</p>" : "") +
      (url ? '<a class="btn btn--outline order-track__btn" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Track your parcel</a>' : "") +
    "</div>";
  }

  /* "Upload payment slip": only for this order (the private code in the link), only while it can
     still be paid by transfer. The file goes to a PRIVATE place only Curvana & Co can open. */
  var SLIP_TYPES = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };
  var SLIP_EXT = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", pdf: "application/pdf" };
  var SLIP_MAX = 5 * 1024 * 1024;
  function slipHTML(o) {
    if (!o || o.can_upload_slip === undefined) return "";        // before 15 is run
    var n = Number(o.slips) || 0;
    if (!o.can_upload_slip) return "";
    var d = o.slip_at ? new Date(o.slip_at) : null;
    var when = d && !isNaN(d) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "long" }) : "";
    return '<section class="slip-box" aria-labelledby="slip-title">' +
      '<h2 class="order-sub" id="slip-title" tabindex="-1">' + (n ? "Payment slip received" : "Paid by bank transfer?") + "</h2>" +
      (n ? "<p>Thank you! We received your slip" + (when ? " on " + esc(when) : "") + ". We’ll check it and mark your order paid.</p>"
         : "<p>Upload a photo or PDF of your payment slip and we’ll check it and mark your order paid. JPG, PNG or PDF, up to 5 MB. Only Curvana &amp; Co can see it.</p>") +
      (n < 5
        ? '<input type="file" accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf" hidden data-slip-input>' +
          '<button class="btn ' + (n ? "btn--outline" : "btn--solid") + '" type="button" data-slip-btn>' + (n ? "Upload another slip" : "Upload payment slip") + "</button>"
        : "") +
      '<p class="slip-box__msg" role="status" data-slip-msg></p>' +
    "</section>";
  }
  function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16);
    crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }
  function slipError(err) {
    var m = errText(err).toLowerCase(), code = String((err && (err.statusCode || err.status || err.code)) || "");
    if (isNetwork(err)) return "We couldn't connect. Check your internet connection and try again.";
    if (code === "413" || /too large|maximum allowed size|exceeded/.test(m)) return "That file is too big. The limit is 5 MB: try a smaller photo or a screenshot.";
    if (/mime|content type/.test(m)) return "Please choose a JPG, PNG or PDF file.";
    if (code === "403" || /row-level security|unauthori[sz]ed|policy|permission/.test(m)) {
      return "We couldn't add a slip to this order (it may already be paid, or have 5 slips). Please send it to us on WhatsApp instead.";
    }
    return "The slip didn't upload. Please try again, or send it to us on WhatsApp.";
  }

  function orderItemsHTML(o) {
    return '<ul class="co-items">' + (o.items || []).map(function (it, i) {
      if (it.kind === "gift_card") {
        return '<li class="co-item"><span class="co-item__media" aria-hidden="true">' + giftThumb() + "</span>" +
          '<span class="co-item__body"><span class="co-item__name">Gift card' + (o.gift ? " for " + esc(o.gift.recipient_name) : "") + "</span>" +
          (o.gift ? '<span class="co-item__meta">' + (o.gift.emailed ? "Emailed" : o.gift.send_on ? "To email on " + esc(giftDay(o.gift.send_on)) : "Emailed as soon as it’s paid") + "</span>" : "") + "</span>" +
          '<span class="co-item__price">' + money(it.price) + "</span></li>";
      }
      return '<li class="co-item">' +
        '<span class="co-item__media" aria-hidden="true">' + itemPhoto(it.photo, i) + '<span class="co-item__qty">' + it.qty + "</span></span>" +
        '<span class="co-item__body"><span class="co-item__name">' + esc(it.name) + "</span>" +
          '<span class="co-item__meta">' + (it.colour ? "Colour: " + esc(it.colour) + " · " : "") + "Size " + esc(it.size) + (it.qty > 1 ? " · × " + it.qty : "") +
            (it.code ? " · " + esc(it.code) : "") + "</span></span>" +
        '<span class="co-item__price">' + (it.price === null || it.price === undefined ? "On request" : money(it.price * it.qty) +
          (onSale(it.was_price, it.price) ? '<span class="co-item__was">' + wasHTML(it.was_price * it.qty, it.price * it.qty) + "</span>" : "")) + "</span>" +
      "</li>";
    }).join("") + "</ul>";
  }

  function initOrderPage() {
    var root = $("#order");
    if (!root) return;
    var q = new URLSearchParams(location.search);
    var token = q.get("t") || "", isNew = q.get("new") === "1";
    var cached = null;
    try { cached = JSON.parse(ssGet(LAST_ORDER_KEY) || "null"); } catch (e) { cached = null; }
    if (cached && cached.token !== token) cached = null;

    function render(o, live) {
      var date = new Date(o.created_at);
      var when = isNaN(date) ? "" : date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
      var status = live && live.status ? live.status : "requested";
      var cancelled = status === "cancelled";
      var wa = waUrl(orderMessage(o));
      root.innerHTML =
        '<header class="page__head order-head">' +
          '<p class="eyebrow">' + (isNew ? "Thank you" : "Your order") + "</p>" +
          '<h1 class="page__title" tabindex="-1">' + (isNew ? "Your order is saved." : "Order " + esc(o.order_number) + ".") + "</h1>" +
          '<p class="order-number">Order number <strong>' + esc(o.order_number) + "</strong>" + (when ? " · " + esc(when) : "") + "</p>" +
        "</header>" +
        '<div class="order-layout">' +
          '<div class="order-main">' +
            (cancelled ? '<p class="notice-box">This order was cancelled.' + (o.gift_used ? " The " + money(o.gift_used) + " from your gift card is back on the card." : "") + ' Questions? Message us on WhatsApp.</p>' :
              (isNew || status === "requested"
                ? '<div class="order-send">' +
                    "<p><strong>One last step:</strong> send your order to us on WhatsApp. The message is ready: just press send.</p>" +
                    '<a class="btn btn--solid btn--lg btn--block" href="' + esc(wa) + '" target="_blank" rel="noopener" data-send-wa>' + icon("wa") + "Send order on WhatsApp</a>" +
                  "</div>"
                : "")) +
            (live ? '<dl class="order-status">' +
              '<div><dt>Progress</dt><dd><span class="status-chip status-chip--' + esc(status) + '">' + esc(STATUS[status] || status) + "</span></dd></div>" +
              '<div><dt>Payment</dt><dd>' + esc(PAY_STATUS[live.payment_status] || live.payment_status || "") + "</dd></div>" +
              "</dl>" : "") +
            (live && !cancelled ? trackingHTML(live) : "") +
            (live && has(live.customer_message) ? '<div class="notice-box order-message"><p class="order-message__label">A message from us</p><p>' + esc(live.customer_message) + "</p></div>" : "") +
            (live && !cancelled ? slipHTML(live) : "") +
            (cancelled ? "" : '<h2 class="order-sub">What happens next</h2>' + nextSteps(o, !!(live && live.can_upload_slip))) +
            '<p class="order-keep">Keep this page to check your order’s progress: bookmark it, or find it later in your browser history.' +
              (accountUser() ? ' It’s also in <a class="text-link" href="account.html#orders">My orders</a>.' : "") + "</p>" +
          "</div>" +
          '<aside class="bag-summary order-summary" aria-labelledby="order-summary-title">' +
            '<h2 class="bag-summary__title" id="order-summary-title">Order ' + esc(o.order_number) + "</h2>" +
            orderItemsHTML(live && live.gift ? live : o) +
            totalsHTML({ subtotal: o.subtotal, fee: o.delivery_fee, deliveryLabel: o.delivery_label, total: o.total,
              promo: o.promo_code, promoKind: o.promo_kind, discount: o.discount || 0,
              giftUsed: o.gift_used || 0, giftEnd: o.gift_code_end }) +
            '<p class="order-pay">Payment: ' + esc(PAY[o.payment_method] ? PAY[o.payment_method].label : o.payment_method) + "</p>" +
            (o.gift ? "" : '<p class="order-pay">Deliver to: ' + esc(o.customer_name) + ", " + esc(o.city) + (o.district ? ", " + esc(o.district) : "") + "</p>") +
          "</aside>" +
        "</div>";
      document.title = "Order " + o.order_number + " — Curvana & Co";
    }

    function notFound(text) {
      root.innerHTML = '<header class="page__head"><p class="eyebrow">Your order</p><h1 class="page__title" tabindex="-1">We couldn’t find this order.</h1>' +
        '<p class="page__lead">' + text + "</p></header>" +
        '<div class="page-actions"><a class="btn btn--solid" href="' + esc(waUrl("Hello Curvana & Co! I'd like to ask about my order.")) + '" target="_blank" rel="noopener">' + icon("wa") + "Ask us on WhatsApp</a>" +
        '<a class="btn btn--outline" href="shop.html">Back to the shop</a></div>';
    }

    // payment slip upload
    root.addEventListener("click", function (e) {
      if (!e.target.closest("[data-slip-btn]")) return;
      var inp = $("[data-slip-input]", root);
      if (inp) { inp.value = ""; inp.click(); }
    });
    root.addEventListener("change", function (e) {
      if (!e.target.matches("[data-slip-input]")) return;
      var file = e.target.files && e.target.files[0];
      if (file) uploadSlip(file);
    });
    function uploadSlip(file) {
      var msg = $("[data-slip-msg]", root), btn = $("[data-slip-btn]", root);
      function say(text, bad) { if (msg) { msg.textContent = text; msg.classList.toggle("is-error", !!bad); } }
      var type = SLIP_TYPES[file.type] ? file.type : (SLIP_EXT[String(file.name || "").split(".").pop().toLowerCase()] || "");
      if (!SLIP_TYPES[type]) { say("Please choose a JPG, PNG or PDF file.", true); return; }
      if (!file.size) { say("That file is empty. Please choose another one.", true); return; }
      if (file.size > SLIP_MAX) { say("That file is too big. The limit is 5 MB: try a smaller photo or a screenshot.", true); return; }
      if (!c || !c.storage) { say("The page didn't load properly. Please reload it.", true); return; }
      var path = token.toLowerCase() + "/" + newId() + "." + SLIP_TYPES[type];
      if (btn) btn.disabled = true;
      say("Uploading your slip…");
      // some phones give a photo no file type: send it labelled, or the private folder turns it away
      var body = file.type === type ? file : new Blob([file], { type: type });
      c.storage.from("payment-slips").upload(path, body, { contentType: type, upsert: false, cacheControl: "3600" }).then(function (r) {
        if (r.error) { if (btn) btn.disabled = false; say(slipError(r.error), true); return; }
        say("Uploaded. Thank you!");
        return limit(c.rpc("get_order_receipt", { p_token: token })).then(function (x) {
          if (!x || x.error || !x.data) return;
          render(cached || x.data, x.data);
          var t = $("#slip-title", root);
          if (t) t.focus();
        });
      }, function (err) { if (btn) btn.disabled = false; say(slipError(err), true); });
    }

    if (cached) render(cached, null);
    if (!UUID.test(token)) {
      if (!cached) notFound("The link looks incomplete. Please open it again from where you found it, or ask us on WhatsApp with your order number.");
      return;
    }
    var c = db();
    if (!c) { if (!cached) notFound("The page didn't load properly. Please reload it."); return; }
    if (!cached) root.innerHTML = '<p class="wish-empty" role="status">Loading your order…</p>';
    limit(c.rpc("get_order_receipt", { p_token: token })).then(function (r) {
      if (r.error || !r.data) {
        if (!cached) notFound(r.error ? (isNetwork(r.error) ? "We couldn't connect. Check your internet connection and reload the page." : "Something went wrong. Please reload the page.")
          : "This link may have expired (order pages are kept for 90 days). Ask us on WhatsApp with your order number.");
        return;
      }
      render(cached || r.data, r.data);
    }, function () {
      if (!cached) notFound("We couldn't connect. Check your internet connection and reload the page.");
    });
  }

  /* ==================================================================
     MY ORDERS (a section on account.html, signed in only)
     ================================================================== */
  function initMyOrders() {
    var box = $("[data-my-orders]");
    if (!box || !ACC) return;
    var forUser = null;

    async function load(user) {
      forUser = user.id;
      box.innerHTML = '<p class="acct-section__intro" role="status">Loading your orders…</p>';
      var r;
      try {
        r = await limit(db().from("orders").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(50));
      } catch (e) { r = { error: e }; }
      var now = accountUser();
      if (!now || now.id !== user.id) return;
      if (r.error) {
        box.innerHTML = '<p class="acct-section__intro">' + (isNetwork(r.error) ? "We couldn't load your orders. Check your internet connection, then reload the page." : "Your orders couldn't be loaded right now. Please try again later.") + "</p>";
        return;
      }
      var list = r.data || [];
      if (!list.length) {
        box.innerHTML = '<p class="acct-section__intro">No orders yet. When you order while you’re signed in, it appears here with its progress.</p>';
        return;
      }
      box.innerHTML = '<ul class="my-orders">' + list.map(function (o) {
        var d = new Date(o.created_at);
        var count = (o.items || []).reduce(function (s, it) { return s + (it.qty || 1); }, 0);
        var names = (o.items || []).map(function (it) {
          return it.kind === "gift_card" ? "Gift card" + (o.gift ? " for " + o.gift.recipient_name : "") : it.name + " (" + (it.colour ? it.colour + ", " : "") + it.size + ")";
        }).join(", ");
        var link = o.public_token ? "order.html?t=" + encodeURIComponent(o.public_token) : "";
        return '<li class="my-order">' +
          '<div class="my-order__head">' +
            '<h3 class="my-order__num">' + (link ? '<a href="' + link + '">' + esc(o.order_number) + "</a>" : esc(o.order_number)) + "</h3>" +
            '<span class="status-chip status-chip--' + esc(o.status) + '">' + esc(STATUS[o.status] || o.status) + "</span>" +
          "</div>" +
          '<p class="my-order__meta">' + esc(d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })) + " · " + (o.gift ? "gift card" : plural(count, "piece", "pieces")) +
            " · " + (o.total === null || o.total === undefined ? "Total to be confirmed" : money(o.total)) +
            (o.gift_used ? " (" + money(o.gift_used) + " by gift card)" : "") +
            (o.payment_status ? " · " + esc(PAY_STATUS[o.payment_status] || o.payment_status) : "") + "</p>" +
          '<p class="my-order__items">' + esc(names) + "</p>" +
          (has(o.customer_message) ? '<p class="my-order__msg"><strong>From us:</strong> ' + esc(o.customer_message) + "</p>" : "") +
          (o.status !== "cancelled" && (has(o.courier_name) || has(o.tracking_number))
            ? '<p class="my-order__msg"><strong>Courier:</strong> ' + esc([o.courier_name, o.tracking_number ? "tracking number " + o.tracking_number : ""].filter(has).join(", ")) +
                (/^https:\/\/[^\s<>"]+$/i.test(o.tracking_url || "") ? ' · <a class="text-link" href="' + esc(o.tracking_url) + '" target="_blank" rel="noopener noreferrer">Track your parcel</a>' : "") + "</p>"
            : "") +
        "</li>";
      }).join("") + "</ul>";
    }

    function check() {
      var user = accountUser();
      if (!user) { forUser = null; box.innerHTML = ""; return; }
      if (forUser !== user.id) load(user);
    }
    ACC.onAuthChange(check);
    check();
  }

  /* ==================================================================
     START (called by app.js once the products and settings have loaded)
     ================================================================== */
  function start(o) {
    if (started) return;
    shop = o || {};
    byId = {};
    (shop.products || []).forEach(function (p) { if (p.uuid) byId[p.uuid] = p; });
    started = true;
    var before = JSON.stringify(bag.items);
    bag.items = normaliseLines(bag.items);           // bags saved before colours: the first colour
    if (JSON.stringify(bag.items) !== before) save();
    changed();
    if (ACC) ACC.onAuthChange(onAuth);
    onAuth();
    initBagPage();
    initCheckout();
    initGiftPage();
    initOrderPage();
    initMyOrders();
  }

  /* the shop data couldn't load: these pages say so, with WhatsApp */
  function loadFailed(box) {
    var root = $("#bag") || $("#checkout") || $("#order") || $("#gift-cards");
    if (!root || !box) return;
    root.innerHTML = '<div class="load-error page-error" role="alert">' + box("h1", $("#order") ? "Your order didn't load." : $("#gift-cards") ? "This page didn't load." : "Your bag didn't load.",
      "Please check your internet connection and try again. You can still order: message us on WhatsApp and tell us which pieces you'd like.",
      "Hi Curvana & Co! I'd like to place an order.", "Order on WhatsApp") + "</div>";
  }

  window.CurvanaCart = {
    start: start,
    loadFailed: loadFailed,
    add: add,
    lines: lines,
    summary: summary,
    remove: remove,
    clear: clearBag,
    pulse: pulse,
    lkMobile: lkMobile,
    onChange: function (fn) { listeners.push(fn); }
  };

  renderCount();
})();
