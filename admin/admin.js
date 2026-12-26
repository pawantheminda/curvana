/* =====================================================================
   Curvana & Co — admin dashboard (/admin)

   Sign in with email + password (Supabase Auth). Only people listed in
   the database's "admins" table get in. Admins are added in Supabase,
   never here (see README → "Make someone an admin").

   SECURITY: this page uses only the PUBLIC publishable key from
   js/supabase-config.js. Everything it does (read hidden products, save,
   upload, delete) is allowed or refused by the database's own security
   rules (Row Level Security and storage policies in
   supabase/01_schema.sql). Hiding buttons here is just for convenience:
   someone who isn't an admin can't change anything, even with their own
   code. NEVER put the secret / service_role key in this file.
   ===================================================================== */
(function () {
  "use strict";

  /* ------------------------------------------------------------------
     Settings
     ------------------------------------------------------------------ */
  var CFG = window.CURVANA_SUPABASE || {};
  var BUCKET = CFG.photoBucket || "product-photos";
  /* every size, in order: from Settings → Sizes once supabase/20_sizes.sql is
     run (filled in place after signing in, so every list follows), these until then */
  var SIZES = ["L", "XL", "2XL", "3XL", "4XL"];
  /* label → { uk, on } from the sizes table; empty before 20 */
  var SIZE_INFO = {};
  /* switched on: shown on the shop (every size is "on" before 20) */
  function sizeOn(s) { return !SIZE_INFO[s] || SIZE_INFO[s].on; }
  /* the sizes on the shop: a new product or colour starts in stock in these */
  function shopSizes() { return SIZES.filter(sizeOn); }
  /* "hidden on shop" after a size that's switched off */
  function hiddenTag(s, cls) { return sizeOn(s) ? "" : '<span class="' + (cls || "size-hidden") + '">Hidden on shop</span>'; }
  /* "L–4XL": the first and last size that are on */
  function autoRange() { var on = shopSizes(); return !on.length ? "—" : on.length === 1 ? on[0] : on[0] + "–" + on[on.length - 1]; }
  function applySizes(rows) {
    if (!Array.isArray(rows) || !rows.length) return;
    rows = rows.slice().sort(function (a, b) { return (a.position - b.position) || String(a.label).localeCompare(String(b.label)); });
    SIZES.length = 0;
    SIZE_INFO = {};
    rows.forEach(function (r) { SIZES.push(String(r.label)); SIZE_INFO[r.label] = { uk: String(r.uk == null ? "" : r.uk), on: r.on_shop !== false }; });
  }
  /* the UK sizes the size guide starts with (the same as UK_DEFAULTS in app.js) */
  var UK_DEFAULTS = { L: "12", XL: "14", "2XL": "16", "3XL": "18", "4XL": "20" };
  /* the colour note's starting text (the same as COLOUR_NOTE_DEFAULT in app.js and 11_colour_note.sql) */
  var COLOUR_NOTE_DEFAULT = "Please note: colours may look slightly different from the photos because of lighting and screen settings.";
  /* the product page's ✓ lines before 12 is run (the same as TICK_LINES_DEFAULT in app.js and 12_product_details.sql) */
  var TICK_LINES_DEFAULT = ["Islandwide delivery across Sri Lanka", "Easy ordering and quick replies on WhatsApp"];
  /* the categories come from the database (Categories tab, 06_homepage.sql) */
  /* photos are made smaller in the browser before uploading */
  var PHOTO_MAX_WIDTH = 1600;
  var PHOTO_QUALITY = 0.8;
  var PHOTO_MAX_BYTES = 5 * 1024 * 1024;   // the storage bucket's limit
  /* product photos: at most 2000 pixels on the long side, WebP where the
     browser can make it (JPEG otherwise), quality 0.88, aiming for under
     400 KB. Plus an 800-pixel-wide copy for the product cards, so high-DPI
     screens get a photo close to the size it's shown at. */
  var PRODUCT_LONG_SIDE = 2000;
  var PRODUCT_QUALITY = 0.88;
  var PRODUCT_TARGET_BYTES = 400 * 1024;
  var CARD_WIDTH = 800;
  /* Sri Lanka's 25 districts (the same list as js/cart.js and the database) */
  var DISTRICTS = ["Ampara", "Anuradhapura", "Badulla", "Batticaloa", "Colombo", "Galle", "Gampaha", "Hambantota",
    "Jaffna", "Kalutara", "Kandy", "Kegalle", "Kilinochchi", "Kurunegala", "Mannar", "Matale", "Matara",
    "Monaragala", "Mullaitivu", "Nuwara Eliya", "Polonnaruwa", "Puttalam", "Ratnapura", "Trincomalee", "Vavuniya"];
  var MAX_DELIVERY_OPTIONS = 10;
  var REQUEST_TIMEOUT_MS = 30000;
  var UPLOAD_TIMEOUT_MS = 90000;


  /* ------------------------------------------------------------------
     Small helpers
     ------------------------------------------------------------------ */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function has(v) { return v != null && String(v).trim() !== ""; }
  function icon(id) { return '<svg class="icon" aria-hidden="true"><use href="#' + id + '"/></svg>'; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }
  function randomName(ext) {
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8) + "." + (ext || "jpg");
  }
  function formatPrice(p) {
    return p == null ? "Price on request" : "LKR " + Number(p).toLocaleString("en-LK");
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : (many || one + "s")); }
  /* today in Sri Lanka, "2026-12-24": sales and promo codes go by Sri Lanka dates (07) */
  function lkToday() {
    try { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
    catch (e) { return today(); }
  }
  /* "2026-12-24" → "24 Dec 2026" */
  function dayText(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ""));
    if (!m) return String(d || "");
    return Number(m[3]) + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1] + " " + m[1];
  }
  /* a product's sale: null (none), or {state: "on" | "soon" | "ended", pct} (both days count) */
  function saleState(p) {
    if (!p || p.sale_price == null || typeof p.price !== "number" || typeof p.sale_price !== "number" || p.sale_price >= p.price) return null;
    var t = lkToday();
    var state = p.sale_starts && t < p.sale_starts ? "soon" : p.sale_ends && t > p.sale_ends ? "ended" : "on";
    return { state: state, pct: Math.max(1, Math.round((p.price - p.sale_price) * 100 / p.price)) };
  }
  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function slugify(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
      .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").replace(/^the-/, "").slice(0, 80).replace(/-+$/, "");
  }
  /* a time limit for database requests, so buttons never stay on "Saving…" */
  function limit(ms) {
    return (window.AbortSignal && AbortSignal.timeout) ? AbortSignal.timeout(ms || REQUEST_TIMEOUT_MS) : undefined;
  }
  function withSignal(query, ms) {
    var s = limit(ms);
    return s ? query.abortSignal(s) : query;
  }
  function timeout(promise, ms, what) {
    var t;
    return Promise.race([
      promise,
      new Promise(function (_, reject) {
        t = setTimeout(function () { var e = new Error(what || "timeout"); e.name = "TimeoutError"; reject(e); }, ms);
      })
    ]).finally(function () { clearTimeout(t); });
  }

  /* Photo addresses can be:
       /images/wrap-midi-front.jpg      a file on the website
       https://…                        a full link
       products/<id>/abc.jpg            a file in the "product-photos" storage bucket
     (the same three kinds app.js understands) */
  var STORAGE_BASE = String(CFG.url || "").replace(/\/+$/, "") + "/storage/v1/object/public/" + encodeURIComponent(BUCKET) + "/";
  function isSiteOrFullUrl(src) {
    return /^(https?:)?\/\//i.test(src) || /^(\/|\.|images\/|data:image\/|blob:)/i.test(src);
  }
  function photoUrl(src) {
    src = String(src == null ? "" : src).trim();
    if (!src) return "";
    if (isSiteOrFullUrl(src)) return src;
    return STORAGE_BASE + src.split("/").map(encodeURIComponent).join("/");
  }
  /* the storage path of a photo, or null if it isn't in our bucket */
  function storagePath(src) {
    src = String(src == null ? "" : src).trim();
    if (!src) return null;
    if (src.indexOf(STORAGE_BASE) === 0) {
      try { return src.slice(STORAGE_BASE.length).split("/").map(decodeURIComponent).join("/"); } catch (e) { return null; }
    }
    return isSiteOrFullUrl(src) ? null : src;
  }

  /* ------------------------------------------------------------------
     Plain-English error messages
     ------------------------------------------------------------------ */
  function errText(err) {
    if (!err) return "";
    return String(err.message || err.error_description || err.error || err.msg || err.details || err.code || err);
  }
  function friendly(err, doing) {
    var msg = errText(err), code = String((err && (err.code || err.statusCode || err.status)) || "");
    var lower = msg.toLowerCase();
    var prefix = doing ? doing + ": " : "";
    if (err && (err.name === "AbortError" || err.name === "TimeoutError") || /abort|timed? ?out/.test(lower)) {
      return prefix + "the database didn't answer in time. Check your internet connection and try again.";
    }
    if (!navigator.onLine || /failed to fetch|networkerror|load failed|network request failed/.test(lower)) {
      return prefix + "couldn't reach the database. Check your internet connection and try again.";
    }
    if (/jwt|token.*(expired|invalid)|not authenticated|invalid claim|session/i.test(msg) || code === "PGRST301" || code === "401") {
      return prefix + "your sign-in has expired. Please sign out and sign in again.";
    }
    if (code === "42501" || code === "403" || /row-level security|permission denied|unauthorized|not allowed/.test(lower)) {
      return prefix + "the database refused this. Your account may no longer be an admin. Sign out and in again, or ask Pawan.";
    }
    if (code === "23505") return prefix + "something with the same name or web address already exists.";
    if (code === "23514" || code === "22P02" || code === "23502") {
      return prefix + "one of the boxes has a value the database doesn't accept (" + msg + ").";
    }
    if (code === "413" || /payload too large|maximum allowed size|too large/.test(lower)) {
      return prefix + "the photo is too big (the limit is 5 MB).";
    }
    if (/mime|content type|invalid_mime_type/.test(lower)) {
      return prefix + "only JPEG, PNG, WebP or AVIF photos can be uploaded.";
    }
    if (code === "429" || /rate limit|too many/.test(lower)) {
      return prefix + "too many tries in a short time. Wait a few minutes and try again.";
    }
    return prefix + "something went wrong (" + msg + "). Try again, and if it keeps happening, tell Pawan.";
  }
  function capital(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  /* ------------------------------------------------------------------
     Messages ("toasts") and the confirmation box
     ------------------------------------------------------------------ */
  var toastBox = $("[data-toasts]");
  function toast(text, kind) {
    var el = document.createElement("div");
    el.className = "toast" + (kind === "error" ? " toast--error" : "");
    el.setAttribute("role", kind === "error" ? "alert" : "status");
    el.innerHTML = '<p class="toast__text"></p><button class="toast__close" type="button" aria-label="Close message">' + icon("i-close") + "</button>";
    $(".toast__text", el).textContent = capital(text);
    $(".toast__close", el).addEventListener("click", function () { el.remove(); });
    toastBox.appendChild(el);
    while (toastBox.children.length > 3) toastBox.firstChild.remove();
    if (kind !== "error") setTimeout(function () { el.remove(); }, 5000);
    return el;
  }
  function clearToasts() { toastBox.innerHTML = ""; }

  var dlg = $("[data-confirm]");
  /* returns a promise: true if the person clicked the OK button */
  /* o.typed: the person must type this (e.g. "CUR-0003") before OK works (capitals and extra spaces don't matter) */
  function typedSame(a, b) { return String(a || "").trim().replace(/\s+/g, " ").toUpperCase() === String(b || "").trim().replace(/\s+/g, " ").toUpperCase(); }
  function confirmBox(o) {
    if (!dlg.showModal) {
      if (o.typed) return Promise.resolve(typedSame(window.prompt(o.title + "\n\n" + (o.plain || "") + "\n\nType " + o.typed + " to confirm:"), o.typed));
      return Promise.resolve(window.confirm(o.title + "\n\n" + (o.plain || "")));
    }
    $("#confirm-title").textContent = o.title;
    $("#confirm-text").innerHTML = o.html || "";
    var ok = $("[data-confirm-ok]", dlg), cancel = $("[data-confirm-cancel]", dlg), input = null;
    ok.textContent = o.ok || "OK";
    ok.className = "btn " + (o.danger ? "btn--danger" : "btn--solid");
    cancel.textContent = o.cancel || "Cancel";
    ok.disabled = false;
    if (o.typed) {
      var box = document.createElement("div");
      box.className = "field confirm__typed";
      box.innerHTML = '<label for="confirm-typed">Type <strong>' + esc(o.typed) + "</strong> to confirm</label>" +
        '<input id="confirm-typed" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="40" data-confirm-typed>';
      $("#confirm-text").appendChild(box);
      input = $("[data-confirm-typed]", box);
      ok.disabled = true;
      input.addEventListener("input", function () { ok.disabled = !typedSame(input.value, o.typed); });
      input.addEventListener("keydown", function (e) {
        if (e.key !== "Enter") return;
        e.preventDefault();                                // (Enter would press Cancel, the form's first button)
        if (!ok.disabled) dlg.close("ok");
      });
    }
    dlg.returnValue = "cancel";
    return new Promise(function (resolve) {
      dlg.addEventListener("close", function done() {
        dlg.removeEventListener("close", done);
        var yes = dlg.returnValue === "ok" && (!o.typed || (input && typedSame(input.value, o.typed)));
        ok.disabled = false;
        resolve(yes);
      });
      dlg.showModal();
      (input || cancel).focus();   // the safe choice is the default
    });
  }
  function confirmDiscard() {
    return confirmBox({
      title: "Leave without saving?",
      html: "<p>Your changes haven't been saved. If you leave now, they'll be lost.</p>",
      plain: "Your changes haven't been saved.",
      ok: "Leave without saving", cancel: "Keep editing", danger: true
    });
  }

  /* ------------------------------------------------------------------
     Screens: loading, sign in, forgot, new password, no access, dashboard
     ------------------------------------------------------------------ */
  function showView(name) {
    $$("[data-view]").forEach(function (v) { v.hidden = v.getAttribute("data-view") !== name; });
    // the dashboard has the black sidebar (and the menu button on phones); the other screens just the top bar
    var dash = name === "dash";
    document.body.classList.toggle("is-dash", dash);
    if (!dash) closeNav(false);
    $("[data-sidebar]").hidden = !dash;
    $("[data-nav-open]").hidden = !dash;
    $("[data-user]").hidden = !((name === "denied" || name === "offline") && currentUser);
    // the screen's title (never a dashboard tab button: those have tabindex -1 too, for arrow-key moving)
    var title = $('[data-view="' + name + '"] [tabindex="-1"]:not([role="tab"])');
    if (title && name !== "loading") title.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  function setLoadingText(t) { $("[data-view=loading] .auth-loading").textContent = t; }
  function formMsg(form, text, ok) {
    var m = $("[data-msg]", form);
    m.textContent = text || "";
    m.classList.toggle("is-ok", !!ok);
    m.setAttribute("role", ok ? "status" : "alert");
  }
  function busyButton(btn, busyText) {
    var old = btn.textContent;
    btn.disabled = true;
    btn.textContent = busyText;
    return function () { btn.disabled = false; btn.textContent = old; };
  }

  /* ------------------------------------------------------------------
     Sign in / out
     ------------------------------------------------------------------ */
  var sb = null;
  var currentUser = null;
  /* "owner" (in admins) or "staff" (17_team_and_activity.sql). Staff see orders, customers and
     stock only; the database refuses them everything else whatever the page shows */
  var access = null;
  var STAFF_TABS = ["overview", "orders", "customers", "products"];
  function isStaff() { return access === "staff"; }
  function noSuchFunction(err) { return !!err && /^(PGRST202|42883)$/.test(String(err.code || "")); }
  var entered = false;          // dashboard (or "no access") shown for currentUser
  var signingOut = false;
  var inRecovery = false;       // opened from a "reset password" email

  function authMessage(err) {
    var m = errText(err).toLowerCase(), code = String((err && (err.code || err.status)) || "");
    if (/invalid login credentials|invalid_credentials/.test(m) || code === "invalid_credentials") {
      return "That email and password don't match. Check them and try again, or use “Forgot your password?”.";
    }
    if (/email not confirmed/.test(m)) return "This email address hasn't been confirmed yet. Ask Pawan to confirm it in Supabase.";
    if (/same.*password|different from the old/.test(m)) return "The new password must be different from your old one.";
    if (/weak|at least|should be|characters/.test(m) && /password/.test(m)) return "That password is too easy to guess. Use at least 8 characters, ideally a short sentence.";
    if (/redirect/.test(m)) return "The reset link can't be sent to this page address yet. Ask Pawan to add it in Supabase (see README).";
    return capital(friendly(err));
  }

  function parseHash() {
    var h = location.hash.replace(/^#/, "");
    var out = {};
    h.split("&").forEach(function (kv) {
      var i = kv.indexOf("=");
      if (i > 0) { try { out[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, " ")); } catch (e) { /* ignore */ } }
    });
    return out;
  }
  function clearHash() {
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  }

  function boot() {
    if (!window.supabase || !window.supabase.createClient || !CFG.url || !has(CFG.publishableKey)) {
      showOffline("The dashboard's code didn't load. Check your internet connection and try again.");
      return;
    }
    var h = parseHash();
    inRecovery = h.type === "recovery";
    var linkError = h.error_code || h.error;

    sb = window.supabase.createClient(CFG.url, CFG.publishableKey, {
      auth: {
        persistSession: true,          // stay signed in on this device
        autoRefreshToken: true,
        detectSessionInUrl: true,      // for the "reset password" link
        flowType: "implicit",          // the reset link then works on any device, not only the one that asked for it
        storageKey: "curvana-auth"     // the same sign-in as the shop (js/account.js), so "Admin dashboard" in its menu opens straight in
      }
    });

    sb.auth.onAuthStateChange(function (event, session) {
      // run outside the auth library's own lock (calling it from inside can freeze)
      setTimeout(function () { onAuth(event, session, linkError); }, 0);
    });

    // if the sign-in check never answers, say so instead of waiting forever
    setTimeout(function () {
      if (!$("[data-view=loading]").hidden && !currentUser) {
        showOffline("Checking your sign-in took too long. Check your internet connection and try again.");
      }
    }, REQUEST_TIMEOUT_MS);
  }

  function onAuth(event, session, linkError) {
    if (event === "INITIAL_SESSION") {
      if (linkError) {
        clearHash();
        inRecovery = false;
        if (session) { enter(session.user); return; }
        showView("forgot");
        formMsg($("[data-form=forgot]"), "That link has expired or has already been used. Type your email to get a new one.");
        return;
      }
      if (inRecovery && session) { showNewPassword(session.user); return; }
      inRecovery = false;
      if (session) enter(session.user);
      else showView("signin");
      return;
    }
    if (event === "PASSWORD_RECOVERY") {
      inRecovery = true;
      showNewPassword(session && session.user);
      return;
    }
    if (event === "SIGNED_IN") {
      if (inRecovery || !session) return;
      if (entered && currentUser && currentUser.id === session.user.id) return;
      enter(session.user);
      return;
    }
    if (event === "SIGNED_OUT") {
      signedOut();
    }
  }

  function showNewPassword(user) {
    currentUser = user || currentUser;
    clearHash();
    $("[data-user-email-input]").value = (currentUser && currentUser.email) || "";
    showView("newpass");
  }

  async function enter(user) {
    currentUser = user;
    entered = true;
    $$("[data-user-email]").forEach(function (el) { el.textContent = user.email || ""; });
    setLoadingText("Checking your access…");
    showView("loading");
    var r;
    try { r = await withSignal(sb.rpc("my_role")); } catch (e) { r = { error: e }; }
    if (currentUser !== user) return;            // signed out meanwhile
    if (r.error && noSuchFunction(r.error)) {
      // before 17_team_and_activity.sql: admins only, as before
      data.teamDb = false;
      try { r = await withSignal(sb.rpc("is_admin")); } catch (e) { r = { error: e }; }
      if (currentUser !== user) return;
      if (!r.error) r = { data: r.data === true ? "owner" : null };
    } else if (!r.error) data.teamDb = true;
    if (r.error) {
      var m = errText(r.error).toLowerCase();
      if (/jwt|token|session|auth/.test(m) || String(r.error.code) === "PGRST301") {
        await sb.auth.signOut({ scope: "local" });
        return;
      }
      showOffline(capital(friendly(r.error)));
      return;
    }
    if (r.data !== "owner" && r.data !== "staff") { showView("denied"); return; }
    access = r.data;
    applyAccess();
    showView("dash");
    selectTab(activeTab, false);
    if (activeTab === "overview") {
      renderOverviewLoading();
      var h = $("[data-panel=overview] h1"); if (h) h.focus({ preventScroll: true });
    }
    loadDashboard();
  }

  function showOffline(text) {
    $("[data-offline-text]").textContent = text;
    $("[data-view=offline] [data-signout]").hidden = !currentUser;
    showView("offline");
  }

  async function signOut() {
    if (isDirty() && !(await confirmDiscard())) return;
    signingOut = true;
    await discardEditors();     // while still signed in, so unsaved uploads can be deleted
    try { await sb.auth.signOut({ scope: "local" }); } catch (e) { /* still signed out on this device */ }
    signedOut();
  }

  function signedOut() {
    var wasUser = currentUser && !signingOut;
    currentUser = null;
    entered = false;
    signingOut = false;
    access = null;
    applyAccess();
    teamReset();
    ntfReset();
    sizesReset();
    stockEd = null;
    discardEditors();
    data.products = []; data.settings = null; data.categories = null; data.promos = null; data.promoUsage = null; data.loaded = false;
    visReset();
    orders.list = []; orders.loaded = false; orders.error = null; orders.known = null;
    hideOrderAlert();
    ov.search = ""; ov.showTable = false;
    subs.list = []; subs.loaded = false; subs.error = null; subs.missing = false; subFilter.q = ""; subFilter.show = "active";
    updateNewCount();
    $("[data-panel=products]").innerHTML = "";
    $("[data-panel=settings]").innerHTML = "";
    $("[data-panel=home]").innerHTML = "";
    $("[data-panel=categories]").innerHTML = "";
    $("[data-panel=discounts]").innerHTML = "";
    $("[data-panel=orders]").innerHTML = "";
    $("[data-panel=newsletter]").innerHTML = "";
    $("[data-panel=overview]").innerHTML = "";
    $$("[data-form]").forEach(function (f) { f.reset(); formMsg(f, ""); });
    clearToasts();
    showView("signin");
    if (wasUser) formMsg($("[data-form=signin]"), "You've been signed out. Please sign in again.");
  }

  /* forms */
  $("[data-form=signin]").addEventListener("submit", async function (e) {
    e.preventDefault();
    var f = e.currentTarget, email = f.email.value.trim(), password = f.password.value;
    if (!email || !password) { formMsg(f, "Type your email and password."); (email ? f.password : f.email).focus(); return; }
    if (!sb) { formMsg(f, "The dashboard didn't load properly. Reload the page and try again."); return; }
    formMsg(f, "");
    var done = busyButton($("button[type=submit]", f), "Signing in…");
    var r;
    try { r = await timeout(sb.auth.signInWithPassword({ email: email, password: password }), REQUEST_TIMEOUT_MS); }
    catch (err) { r = { error: err }; }
    done();
    if (r.error) { formMsg(f, authMessage(r.error)); f.password.select(); return; }
    f.password.value = "";
    // the SIGNED_IN event opens the dashboard
  });

  $("[data-form=forgot]").addEventListener("submit", async function (e) {
    e.preventDefault();
    var f = e.currentTarget, email = f.email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { formMsg(f, "Type the email address you sign in with."); f.email.focus(); return; }
    formMsg(f, "");
    var done = busyButton($("button[type=submit]", f), "Sending…");
    var r;
    try {
      r = await timeout(sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/admin/" }), REQUEST_TIMEOUT_MS);
    } catch (err) { r = { error: err }; }
    done();
    if (r.error) { formMsg(f, authMessage(r.error)); return; }
    formMsg(f, "If " + email + " has an admin account, an email is on its way with a link to choose a new password. Check your spam folder too. The link works once, for 1 hour.", true);
  });

  $("[data-form=newpass]").addEventListener("submit", async function (e) {
    e.preventDefault();
    var f = e.currentTarget, p1 = f.password.value, p2 = f.password2.value;
    if (p1.length < 8) { formMsg(f, "Use at least 8 characters."); f.password.focus(); return; }
    if (p1 !== p2) { formMsg(f, "The two passwords don't match. Type them again."); f.password2.select(); return; }
    formMsg(f, "");
    var done = busyButton($("button[type=submit]", f), "Saving…");
    var r;
    try { r = await timeout(sb.auth.updateUser({ password: p1 }), REQUEST_TIMEOUT_MS); } catch (err) { r = { error: err }; }
    done();
    if (r.error) { formMsg(f, authMessage(r.error)); return; }
    f.reset();
    inRecovery = false;
    toast("Your new password is saved. You're signed in.");
    enter((r.data && r.data.user) || currentUser);
  });

  $$("[data-goto]").forEach(function (b) {
    b.addEventListener("click", function () {
      var to = b.getAttribute("data-goto");
      var from = $("[data-view=" + (to === "forgot" ? "signin" : "forgot") + "] input[type=email]");
      var dest = $("[data-view=" + to + "] input[type=email]");
      if (from && dest && from.value && !dest.value) dest.value = from.value;
      $$("[data-form]").forEach(function (f) { formMsg(f, ""); });
      showView(to);
    });
  });
  $$("[data-signout]").forEach(function (b) { b.addEventListener("click", signOut); });
  $$("[data-retry]").forEach(function (b) {
    b.addEventListener("click", function () { if (currentUser) enter(currentUser); else location.reload(); });
  });

  /* ------------------------------------------------------------------
     The sidebar: Overview, Orders, Products … (on phones and tablets it
     slides in from the menu button; Escape or the backdrop closes it)
     ------------------------------------------------------------------ */
  /* /admin/?order=CUR-0007: after signing in, the dashboard opens that order
     (a shortcut for you; customers never see this link) */
  var linkedOrder = (function () {
    var m = /^CUR-\d{4,9}$/.exec(String(new URLSearchParams(location.search).get("order") || "").trim().toUpperCase());
    return m ? m[0] : null;
  })();
  var activeTab = linkedOrder ? "orders" : "overview";
  var tabs = $$("[data-tab]");
  var sidebar = $("[data-sidebar]"), navOpenBtn = $("[data-nav-open]"), navBackdrop = $(".sidebar-backdrop");
  var wideScreen = window.matchMedia ? window.matchMedia("(min-width: 64em)") : { matches: true };

  /* show one section. focusHeading: move the keyboard to its heading (after a click in the menu) */
  var SETTINGS_PAGES = ["settings", "sizes", "notifications", "team", "activity"];
  function selectTab(name, focusHeading) {
    if (isStaff() && STAFF_TABS.indexOf(name) < 0) name = "overview";
    activeTab = name;
    var inSettings = SETTINGS_PAGES.indexOf(name) >= 0;
    tabs.forEach(function (t) {
      var tn = t.getAttribute("data-tab");
      // (the menu's Settings stays marked on Notifications, Team and Activity)
      if (tn === name || (inSettings && tn === "settings" && t.classList.contains("sidenav__item"))) t.setAttribute("aria-current", "page");
      else t.removeAttribute("aria-current");
    });
    var subnav = $("[data-subnav]");
    if (subnav) subnav.hidden = !inSettings || isStaff();
    $$("[data-panel]").forEach(function (p) { p.hidden = p.getAttribute("data-panel") !== name; });
    if (name === "overview" && data.loaded) renderOverview();
    closeNav(false);
    if (focusHeading) {
      window.scrollTo(0, 0);
      focusTitle($('[data-panel="' + name + '"]'));
      watchTitle($('[data-panel="' + name + '"]'));
    }
  }
  function focusTitle(panel) {
    var h = panel && ($$("h1", panel).filter(function (x) { return x.getClientRects().length; })[0] || $("h1", panel));
    if (h) { if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
  }
  /* a section that redraws itself when its data arrives (Discounts, Visitors …) would drop the
     keyboard on the page: for a few seconds after opening one, its new heading takes it back */
  var titleWatch = null;
  function stopTitleWatch() { if (titleWatch) { titleWatch.disconnect(); titleWatch = null; } }
  function watchTitle(panel) {
    stopTitleWatch();
    if (!panel || !window.MutationObserver) return;
    var until = Date.now() + 5000;
    titleWatch = new MutationObserver(function () {
      if (Date.now() > until) { stopTitleWatch(); return; }
      // (no key or tap since the section opened, so the keyboard belongs in it: on phones it can
      // still be on the menu that just closed)
      var a = document.activeElement;
      if (a && panel.contains(a)) return;
      focusTitle(panel);
    });
    titleWatch.observe(panel, { childList: true, subtree: true });
  }
  document.addEventListener("pointerdown", stopTitleWatch, true);
  document.addEventListener("keydown", function (e) { if (e.key !== "Shift") stopTitleWatch(); }, true);
  /* what each section loads when it's opened */
  function openTab(name) {
    if (isStaff() && STAFF_TABS.indexOf(name) < 0) name = "overview";
    selectTab(name, true);
    if (name === "team") loadTeam();
    if (name === "activity") loadActivity(true);
    if (name === "notifications") loadNotify();
    if (name === "sizes") loadSizesPage();
    if (!data.loaded) return;
    if (name === "orders" && !orderEd) loadOrders(orders.loaded);
    if (name === "discounts" && !promoEd && !giftEd) { if (discView === "gifts") loadGifts(); else loadPromoUsage(true); }    // the counts change as orders come in
    if (name === "newsletter") loadSubs(subs.loaded);
    if (name === "visitors") loadVisitors(false);
    if (name === "overview") { loadOrders(true); loadOverviewVisitors(false); }
    if (name === "customers") { cust.open = null; if (cust.loaded) renderCustomers(); loadCustomers(); }
    if (name === "reports" && !rep.loading) loadReport();
  }
  tabs.forEach(function (t) {
    t.addEventListener("click", function () { openTab(t.getAttribute("data-tab")); });
  });
  document.addEventListener("click", function (e) {
    var l = e.target.closest && e.target.closest("[data-tab-link]");
    if (l) openTab(l.getAttribute("data-tab-link"));
  });

  function navIsOpen() { return !!sidebar && sidebar.classList.contains("is-open"); }
  function openNav() {
    if (wideScreen.matches) return;
    sidebar.classList.add("is-open");
    navBackdrop.hidden = false;
    navOpenBtn.setAttribute("aria-expanded", "true");
    // everything behind the menu is out of reach until it closes
    $(".admin-main").inert = true; $(".admin-top").inert = true;
    var cur = $('[aria-current="page"]', sidebar) || $(".sidenav__item", sidebar);
    if (cur) cur.focus();
  }
  function closeNav(returnFocus) {
    if (!navIsOpen()) return;
    sidebar.classList.remove("is-open");
    navBackdrop.hidden = true;
    navOpenBtn.setAttribute("aria-expanded", "false");
    $(".admin-main").inert = false; $(".admin-top").inert = false;
    if (returnFocus) navOpenBtn.focus();
  }
  navOpenBtn.addEventListener("click", openNav);
  $$("[data-nav-close]").forEach(function (b) { b.addEventListener("click", function () { closeNav(true); }); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && navIsOpen()) { e.preventDefault(); closeNav(true); }
  });
  // turning a tablet or widening the window: the menu is always there, so nothing stays locked
  if (wideScreen.addEventListener) wideScreen.addEventListener("change", function () { closeNav(false); });

  /* ------------------------------------------------------------------
     Data
     ------------------------------------------------------------------ */
  var data = { products: [], settings: null, categories: null, promos: null, promoUsage: null, loaded: false };   // categories: null before 06; promos: null before 07

  function sortProducts() {
    data.products.sort(function (a, b) {
      var pa = a.position == null ? Infinity : a.position, pb = b.position == null ? Infinity : b.position;
      if (pa !== pb) return pa - pb;
      return String(a.name).localeCompare(String(b.name));
    });
  }
  function fetchProducts() {
    return withSignal(sb.from("products").select("*")
      .order("position", { ascending: true, nullsFirst: false }).order("name", { ascending: true }));
  }
  function fetchSettings() {
    return withSignal(sb.from("site_settings").select("*").limit(1).maybeSingle());
  }
  /* the sizes list (20): the team sees every size, also the ones switched off */
  function fetchSizes() {
    return withSignal(sb.from("sizes").select("*").order("position", { ascending: true }).order("label", { ascending: true }));
  }

  /* the seasonal banners (22): owners see every one, also off, waiting or ended */
  function fetchBanners() {
    return withSignal(sb.from("banners").select("*").order("position", { ascending: true }).order("created_at", { ascending: true }));
  }

  async function loadDashboard() {
    var pp = $("[data-panel=products]"), sp = $("[data-panel=settings]");
    var extra = [catPanel, homePanel, promoPanel];
    if (!data.loaded) {
      pp.innerHTML = '<p class="loading-block" role="status">Loading products…</p>';
      sp.innerHTML = '<p class="loading-block" role="status">Loading settings…</p>';
      extra.forEach(function (p) { p.innerHTML = '<p class="loading-block" role="status">Loading…</p>'; });
    }
    var res;
    try {
      res = await Promise.all([fetchProducts(), fetchSettings(),
        fetchCategories().then(function (r) { return r; }, function (e) { return { error: e }; }),
        isStaff() ? { data: null } : fetchPromos().then(function (r) { return r; }, function (e) { return { error: e }; }),
        isStaff() ? { data: [] } : fetchCosts().then(function (r) { return r; }, function (e) { return { error: e }; }),
        isStaff() ? { data: [] } : fetchWaits().then(function (r) { return r; }, function (e) { return { error: e }; }),
        fetchSizes().then(function (r) { return r; }, function (e) { return { error: e }; }),
        isStaff() ? { data: null } : fetchBanners().then(function (r) { return r; }, function (e) { return { error: e }; })]);
    }
    catch (e) { res = [{ error: e }, { error: e }, { error: e }, { error: e }, { error: e }, { error: e }, { error: e }, { error: e }]; }
    if (!currentUser) return;
    // before 06 there's no categories table: the old fixed list is used
    if (res[2].error && noCategoryTable(res[2].error)) res[2] = { data: null };
    // before 07 there's no promo_codes table: no sales or codes yet
    if (res[3].error && noPromoTable(res[3].error)) res[3] = { data: null };
    // before 20 there's no sizes table: the usual five
    if (res[6].error && noSuchTable(res[6].error)) res[6] = { data: null };
    // before 22 there's no banners table (and no related products)
    if (res[7].error && noSuchTable(res[7].error)) res[7] = { data: null };
    var err = res[0].error || res[1].error || res[2].error || res[3].error || res[6].error || res[7].error;
    if (err) {
      var t = capital(friendly(err, "the shop data didn't load"));
      var retry = '<div class="notice"><p>' + esc(t) + '</p><p><button class="text-btn" type="button" data-reload>Try again</button></p></div>';
      pp.innerHTML = retry; sp.innerHTML = retry;
      extra.forEach(function (p) { p.innerHTML = retry; });
      $("[data-panel=overview]").innerHTML = '<div class="panel-head"><div><h1 class="panel-title" tabindex="-1">Overview</h1></div></div>' + retry;
      $$("[data-reload]").forEach(function (b) { b.addEventListener("click", loadDashboard); });
      return;
    }
    data.products = res[0].data || [];
    data.settings = res[1].data || null;
    data.categories = res[2].data ? res[2].data : null;
    data.promos = res[3].data ? res[3].data : null;
    // 16_product_tools.sql: its tables are there (cost prices and requests: admins only)
    data.productTools = !noSuchTable(res[4].error);
    data.costs = data.productTools && !res[4].error && !isStaff() ? costsFrom(res[4].data) : null;     // never for staff
    data.waits = data.productTools && !res[5].error && !isStaff() ? (res[5].data || []) : null;
    data.sizes = res[6].data ? res[6].data : null;
    data.banners = res[7].data ? res[7].data : null;
    applySizes(data.sizes);
    if (data.colourDb === undefined) {
      if (data.products.length) data.colourDb = data.products.some(function (p) { return Object.prototype.hasOwnProperty.call(p, "colours"); });
      else {
        // no products to look at: ask for the column itself
        var probe;
        try { probe = await withSignal(sb.from("products").select("colours").limit(1)); } catch (e) { probe = { error: e }; }
        if (!currentUser) return;
        data.colourDb = !(probe.error && /^(42703|PGRST204)$/.test(String(probe.error.code)));    // 42703: no such column
      }
    }
    data.loaded = true;
    loadOldSlugs();
    sortProducts();
    if (!productEd && !stockEd) renderProductList();
    loadOrders(orders.loaded);
    if (!isStaff()) {
      if (!settingsEd || !settingsEd.dirty()) openSettings();
      if (!homeEd || !homeDirty()) openHome();
      if (!catEd) renderCategories();
      if (!promoEd && !giftEd) renderPromos();
      loadPromoUsage(true);
      loadSubs(subs.loaded);
      loadOverviewVisitors(false);
    }
    if (activeTab === "overview") renderOverview();
  }

  /* ------------------------------------------------------------------
     Colours (supabase/05_colour_variants.sql): each product has one or
     more colours, each with its own photos, sizes and stock counts.
     ------------------------------------------------------------------ */
  var MAX_COLOURS = 12;
  var MAX_COLOUR_PHOTOS = 20;
  /* true once 05 has been run (products have a "colours" column) */
  function colourDb() { return data.colourDb === true; }
  /* true once supabase/22_banners_related.sql has been run: products.related_ids and the banners come together */
  function relatedDb() {
    return !!data.banners || (data.products || []).some(function (p) { return p && Object.prototype.hasOwnProperty.call(p, "related_ids"); });
  }
  /* true once supabase/12_product_details.sql has been run: products.occasion
     and site_settings.tick_lines come with it, so either one tells */
  function productDetailsDb() {
    return !!(data.settings && Object.prototype.hasOwnProperty.call(data.settings, "tick_lines")) ||
      (data.products || []).some(function (p) { return p && Object.prototype.hasOwnProperty.call(p, "occasion"); });
  }
  /* a product's colours; before 05 (or an odd row), one made from the old columns */
  function productColours(p) {
    if (p && Array.isArray(p.colours) && p.colours.length) return clone(p.colours);
    return [{ id: "", name: (p && p.colour) || "", hex: "", photos: (p && p.photos) || [], sizes: (p && p.sizes) || [], stock: (p && p.stock) || {} }];
  }
  /* every photo a product uses: all its colours' photos (and the main list, the same as the first colour's) */
  function productPhotos(p) {
    var out = ((p && p.photos) || []).slice();
    ((p && p.colours) || []).forEach(function (c) { (c.photos || []).forEach(function (ph) { out.push(ph); }); });
    return out;
  }
  function photoPaths(list) {
    var seen = new Set();
    list.forEach(function (ph) { photoFiles(ph).forEach(function (p) { seen.add(p); }); });     // the photo and its card copy
    return Array.from(seen);
  }
  /* "Ivory stripe" → "ivory-stripe" (the same rule as the database's colour_slug) */
  function colourSlug(name) {
    var s = String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
    return s || "main";
  }
  /* a swatch for common colour names, so most colours need no picking (the same list as the database's guess_hex) */
  var COLOUR_HEX = {
    black: "#1F1D1D", white: "#F7F5F0", ivory: "#F1EADB", cream: "#EFE6D2", offwhite: "#F2EEE4", "off white": "#F2EEE4",
    beige: "#D9C4A5", nude: "#D8B49A", sand: "#D6C29E", brown: "#6B4A32", chocolate: "#4A2C20", tan: "#B08158",
    camel: "#C19A6B", khaki: "#B5A77A", olive: "#6B6B3A", green: "#3F6B47", emerald: "#1F6F54", sage: "#9CAF88",
    mint: "#B6DCC4", teal: "#2A7B7B", navy: "#1F2A44", blue: "#3A5F9E", denim: "#4F6D8F", grey: "#8A8A8A",
    gray: "#8A8A8A", charcoal: "#3B3B3B", red: "#B3261E", maroon: "#6D1A2A", wine: "#5E1A2B", burgundy: "#6B1F2E",
    pink: "#E7A1B0", blush: "#EAC4C0", rose: "#C9737F", purple: "#6A4C93", lilac: "#C8A2C8", lavender: "#B9A7D6",
    mustard: "#C9A227", yellow: "#E8C547", orange: "#E07B39", rust: "#A5482A", coral: "#E8796B", peach: "#F2B8A0",
    gold: "#C5A253", silver: "#BFC1C2"
  };
  function guessHex(name) {
    var whole = String(name || "").trim().toLowerCase(), words = whole.split(/[^a-z]+/).filter(Boolean);
    for (var i = words.length - 1; i >= 0; i--) if (COLOUR_HEX[words[i]]) return COLOUR_HEX[words[i]];
    return COLOUR_HEX[whole] || "";
  }
  /* "#abc", "6b6b3a" … → "#6B6B3A"; "" stays ""; null if it isn't a colour code */
  function normHex(v) {
    v = String(v || "").trim();
    if (!v) return "";
    if (v.charAt(0) !== "#") v = "#" + v;
    if (/^#[0-9a-f]{3}$/i.test(v)) v = "#" + v.charAt(1) + v.charAt(1) + v.charAt(2) + v.charAt(2) + v.charAt(3) + v.charAt(3);
    return /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : null;
  }
  /* a small round swatch for the lists (decorative: the name is always written beside it) */
  function cdot(hex) {
    return '<span class="cdot' + (has(hex) ? "" : " cdot--none") + '"' + (has(hex) ? ' style="--sw:' + esc(hex) + '"' : "") + ' aria-hidden="true"></span>';
  }

  /* every storage photo used by the shop, except the ones in "skip" */
  function pathsInUse(skip) {
    skip = skip || {};
    var used = new Set();
    function add(ph) { photoFiles(ph).forEach(function (p) { used.add(p); }); }
    data.products.forEach(function (p) {
      if (p.id !== skip.productId) productPhotos(p).forEach(add);
    });
    function addBoth(ph) { photoFiles(ph).forEach(function (p) { used.add(p); }); }
    if (!skip.settings && data.settings) homePhotoList(data.settings).forEach(addBoth);
    (data.categories || []).forEach(function (cat) { addBoth(cat.image); });
    (data.banners || []).forEach(function (b) { addBoth(b.photo); });
    return used;
  }
  async function removeFiles(paths, quiet) {
    paths = paths.filter(Boolean);
    if (!paths.length) return true;
    var r;
    try { r = await timeout(sb.storage.from(BUCKET).remove(paths), REQUEST_TIMEOUT_MS); } catch (e) { r = { error: e }; }
    if (r.error) {
      if (!quiet) toast(friendly(r.error, plural(paths.length, "old photo") + " couldn't be deleted from storage"), "error");
      return false;
    }
    return true;
  }

  /* ------------------------------------------------------------------
     Photos: shrink in the browser, then upload
     ------------------------------------------------------------------ */
  function decodeImage(file) {
    function viaImg() {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file), img = new Image();
        img.onload = function () { resolve({ src: img, w: img.naturalWidth, h: img.naturalHeight, done: function () { URL.revokeObjectURL(url); } }); };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("decode")); };
        img.src = url;
      });
    }
    if (window.createImageBitmap) {
      // "from-image" turns phone photos the right way up
      return createImageBitmap(file, { imageOrientation: "from-image" }).then(function (bmp) {
        return { src: bmp, w: bmp.width, h: bmp.height, done: function () { bmp.close && bmp.close(); } };
      }, viaImg);
    }
    return viaImg();
  }
  async function openPhoto(file) {
    try { return await decodeImage(file); }
    catch (e) {
      var heic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
      var err = new Error(heic
        ? "this browser can't open iPhone HEIC photos. Upload it from the iPhone itself, or save it as a JPEG first"
        : "this file couldn't be opened as a photo");
      err.plain = true;
      throw err;
    }
  }
  /* the photo as a JPEG at most maxW pixels wide */
  async function jpegFrom(im, maxW) {
    var scale = Math.min(1, maxW / im.w);
    var w = Math.max(1, Math.round(im.w * scale)), h = Math.max(1, Math.round(im.h * scale));
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";              // see-through PNGs get a white background
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(im.src, 0, 0, w, h);
    var blob = await new Promise(function (resolve) { c.toBlob(resolve, "image/jpeg", PHOTO_QUALITY); });
    if (!blob) { var e2 = new Error("the photo couldn't be made smaller (it may be too large for this device)"); e2.plain = true; throw e2; }
    if (blob.size > PHOTO_MAX_BYTES) { var e3 = new Error("even after shrinking, the photo is over 5 MB"); e3.plain = true; throw e3; }
    return { blob: blob, width: w, height: h };
  }
  /* a product photo: at most "long" pixels on its long side, WebP if this
     browser can make WebP (Safari can't: JPEG there), starting at quality
     0.88 and stepping down a little (never below 0.8) to stay under 400 KB;
     if it's still over, the photo is made a little smaller. */
  var webpOk = null;
  function canvasBlob(c, type, q) { return new Promise(function (resolve) { c.toBlob(resolve, type, q); }); }
  async function productFrom(im, long, q0) {
    var draw = function (scale) {
      var w = Math.max(1, Math.round(im.w * scale)), h = Math.max(1, Math.round(im.h * scale));
      var c = document.createElement("canvas");
      c.width = w; c.height = h;
      var ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(im.src, 0, 0, w, h);
      return c;
    };
    var scale = Math.min(1, long / Math.max(im.w, im.h)), best = null;
    for (var round = 0; round < 4; round++) {
      var c = draw(scale);
      for (var q = q0; q >= 0.8 - 1e-9; q -= 0.03) {
        var blob = null;
        if (webpOk !== false) {
          blob = await canvasBlob(c, "image/webp", q);
          webpOk = !!(blob && blob.type === "image/webp");
          if (!webpOk) blob = null;
        }
        if (!blob) blob = await canvasBlob(c, "image/jpeg", q);
        if (!blob) { var e2 = new Error("the photo couldn't be made smaller (it may be too large for this device)"); e2.plain = true; throw e2; }
        best = { blob: blob, width: c.width, height: c.height };
        if (blob.size <= PRODUCT_TARGET_BYTES) return best;
      }
      if (Math.max(c.width, c.height) <= 1400) break;      // never smaller than 1400 pixels: a bit over 400 KB is fine
      scale *= 0.9;
    }
    if (best.blob.size > PHOTO_MAX_BYTES) { var e3 = new Error("even after shrinking, the photo is over 5 MB"); e3.plain = true; throw e3; }
    return best;
  }
  /* a product photo in two sizes: the large one and an 800-pixel-wide copy for the cards (none if it's small already) */
  async function shrinkProduct(file) {
    var im = await openPhoto(file);
    try {
      var big = await productFrom(im, PRODUCT_LONG_SIDE, PRODUCT_QUALITY);
      var card = big.width > CARD_WIDTH * 1.25 ? await productFrom(im, Math.round(CARD_WIDTH * Math.max(im.w, im.h) / im.w), 0.85) : null;
      return { big: big, card: card };
    } finally { im.done(); }
  }
  async function shrinkPhoto(file, maxW) {
    var im = await openPhoto(file);
    try { return await jpegFrom(im, maxW || PHOTO_MAX_WIDTH); } finally { im.done(); }
  }
  /* a large size and, for phones, an 800-pixel one (none if the photo is small already) */
  async function shrinkTwo(file, maxW) {
    var im = await openPhoto(file);
    try {
      var big = await jpegFrom(im, maxW);
      var small = big.width > SMALL_WIDTH * 1.25 ? await jpegFrom(im, SMALL_WIDTH) : null;
      return { big: big, small: small };
    } finally { im.done(); }
  }
  async function uploadPhoto(blob, folder) {
    var type = blob.type === "image/webp" ? "image/webp" : "image/jpeg";
    var path = folder + "/" + randomName(type === "image/webp" ? "webp" : "jpg");
    var r;
    try {
      r = await timeout(sb.storage.from(BUCKET).upload(path, blob, {
        contentType: type, cacheControl: "31536000", upsert: false
      }), UPLOAD_TIMEOUT_MS, "upload timed out");
    } catch (e) { r = { error: e }; }
    if (r.error) throw r.error;
    return path;
  }
  function looksLikePhoto(file) {
    return /^image\//.test(file.type) || /\.(jpe?g|png|webp|avif|gif|hei[cf])$/i.test(file.name);
  }

  /* A list of photos with "move", "delete", alt text and (optionally) a
     stock-photo switch. Used for product photos. */
  function PhotoList(o) {
    // o: { root, items, folder(), owner (editor: uploads Set, closed flag), max, stock, main, altPlaceholder, onChange }
    var self = this;
    this.o = o;
    this.items = o.items.map(function (ph) {
      var it = { key: uuid(), src: ph.src || "", alt: ph.alt || "", small: ph.small || "", w: ph.w || null, sw: ph.sw || null };
      if (o.stock) it.stock = !!ph.stock;
      return it;
    });
    this.busy = 0;
    o.root.addEventListener("click", function (e) { self.click(e); });
    o.root.addEventListener("input", function (e) { self.input(e); });
    o.root.addEventListener("change", function (e) { self.change(e); });
    var drop = function (e) { return e.target.closest && e.target.closest("[data-drop]"); };
    o.root.addEventListener("dragover", function (e) { var d = drop(e); if (d) { e.preventDefault(); d.classList.add("is-over"); } });
    o.root.addEventListener("dragleave", function (e) { var d = drop(e); if (d) d.classList.remove("is-over"); });
    o.root.addEventListener("drop", function (e) {
      var d = drop(e);
      if (!d) return;
      e.preventDefault();
      d.classList.remove("is-over");
      self.add(e.dataTransfer.files);
    });
    this.render();
  }
  PhotoList.prototype.value = function () {
    var stock = this.o.stock;
    return this.items.filter(function (it) { return it.src && !it.busy; }).map(function (it) {
      var ph = { src: it.src, alt: it.alt.trim() };
      if (it.small) { ph.small = it.small; ph.sw = it.sw; }
      if (it.w) ph.w = it.w;
      if (stock) ph.stock = !!it.stock;
      return ph;
    });
  };
  PhotoList.prototype.render = function (focusSel) {
    var o = this.o, n = this.items.length, list = this;
    var cards = this.items.map(function (it, i) {
      var url = it.preview || photoUrl(it.small || it.src);
      var label = "photo " + (i + 1);
      return '<li class="photo-card' + (it.busy ? " is-busy" : "") + '" data-key="' + it.key + '">' +
        '<div class="photo-card__img"' + (it.busy ? ' data-busy="' + esc(it.busy) + '"' : "") + ">" +
          (url ? '<img src="' + esc(url) + '" alt="" loading="lazy" decoding="async">' : "") +
          (i === 0 && o.main ? '<span class="badge badge--main">Main photo</span>' : "") +
          (o.stock && it.stock ? '<span class="badge badge--stock">Stock</span>' : "") +
        "</div>" +
        '<div class="photo-card__tools">' +
          '<button class="mini-btn mini-btn--icon" type="button" data-ph="left" aria-label="Move ' + label + ' earlier"' + (i === 0 || it.busy ? " disabled" : "") + ">" + icon("i-left") + "</button>" +
          '<button class="mini-btn mini-btn--icon" type="button" data-ph="right" aria-label="Move ' + label + ' later"' + (i === n - 1 || it.busy ? " disabled" : "") + ">" + icon("i-right") + "</button>" +
          '<button class="mini-btn mini-btn--danger" type="button" data-ph="remove" aria-label="Delete ' + label + '"' + (it.busy ? " disabled" : "") + ">Delete</button>" +
        "</div>" +
        '<div class="field"><label for="alt-' + it.key + '">What’s in the photo?</label>' +
          '<input id="alt-' + it.key + '" type="text" maxlength="200" data-ph-alt value="' + esc(it.alt) + '" placeholder="' + esc(o.altPlaceholder || "") + '"></div>' +
        (o.stock ? '<label class="switch"><input type="checkbox" data-ph-stock' + (it.stock ? " checked" : "") + '><span class="switch__text">Stock photo</span></label>' : "") +
        "</li>";
    }).join("");
    var full = o.max && n >= o.max;
    o.root.innerHTML =
      (n ? '<ul class="photo-grid">' + cards + "</ul>" : '<p class="field__hint">No photos yet.</p>') +
      (full ? '<p class="field__hint">That’s the most photos this section shows (' + o.max + "). Delete one to add another.</p>" :
        '<label class="dropzone" data-drop>' + icon("i-upload") +
          "<span><strong>Choose photos</strong> or drag them here</span>" +
          '<span class="field__hint">You can pick several at once. They’re made smaller before uploading (at most ' + PRODUCT_LONG_SIDE + " pixels on the long side), so phone photos are fine.</span>" +
          '<input class="file-input" type="file" accept="image/*" multiple data-ph-file></label>');
    if (focusSel) { var el = $(focusSel, o.root); if (el && !el.disabled) el.focus(); else { var any = $("[data-ph-file]", o.root); if (any) any.focus(); } }
    list.o.onChange && list.o.onChange();
  };
  PhotoList.prototype.indexOf = function (el) {
    var card = el.closest("[data-key]");
    if (!card) return -1;
    var key = card.getAttribute("data-key");
    for (var i = 0; i < this.items.length; i++) if (this.items[i].key === key) return i;
    return -1;
  };
  PhotoList.prototype.click = function (e) {
    var b = e.target.closest("[data-ph]");
    if (!b) return;
    var i = this.indexOf(b), it = this.items[i];
    if (i < 0) return;
    var act = b.getAttribute("data-ph");
    if (act === "left" || act === "right") {
      var j = act === "left" ? i - 1 : i + 1;
      if (j < 0 || j >= this.items.length) return;
      this.items.splice(j, 0, this.items.splice(i, 1)[0]);
      this.render('[data-key="' + it.key + '"] [data-ph="' + act + '"]');
      return;
    }
    if (act === "remove") {
      this.items.splice(i, 1);
      var owner = this.o.owner, fresh = photoFiles(it).filter(function (p) { return owner.uploads.has(p); });
      // uploaded just now and never saved: delete the files straight away
      if (fresh.length) { fresh.forEach(function (p) { owner.uploads.delete(p); }); removeFiles(fresh, true); }
      if (it.preview) URL.revokeObjectURL(it.preview);
      var next = this.items[i] || this.items[i - 1];
      this.render(next ? '[data-key="' + next.key + '"] [data-ph="remove"]' : null);
      toast("Photo removed from the list. Save to make it final, or Cancel to undo.");
    }
  };
  PhotoList.prototype.input = function (e) {
    if (!e.target.matches("[data-ph-alt]")) return;
    var i = this.indexOf(e.target);
    if (i >= 0) this.items[i].alt = e.target.value;
    this.o.onChange && this.o.onChange();
  };
  PhotoList.prototype.change = function (e) {
    if (e.target.matches("[data-ph-file]")) { var files = e.target.files; this.add(files); return; }
    if (e.target.matches("[data-ph-stock]")) {
      var i = this.indexOf(e.target);
      if (i >= 0) { this.items[i].stock = e.target.checked; this.render('[data-key="' + this.items[i].key + '"] [data-ph-stock]'); }
    }
  };
  PhotoList.prototype.add = async function (fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    var o = this.o, self = this;
    if (o.max) {
      var room = o.max - this.items.length;
      if (files.length > room) {
        toast("Only " + plural(Math.max(room, 0), "more photo") + " can be added here (the most is " + o.max + ").", "error");
        files = files.slice(0, Math.max(room, 0));
      }
    }
    var jobs = files.map(function (file) {
      if (!looksLikePhoto(file)) { toast("“" + file.name + "” isn't a photo, so it wasn't added.", "error"); return null; }
      var it = { key: uuid(), src: "", alt: "", busy: "Shrinking…" };
      if (o.stock) it.stock = false;
      self.items.push(it);
      return { file: file, it: it };
    }).filter(Boolean);
    if (!jobs.length) return;
    this.busy += jobs.length;
    this.render();
    // one at a time, so a slow phone connection isn't overwhelmed
    for (var k = 0; k < jobs.length; k++) {
      var job = jobs[k], it = job.it;
      try {
        var two = await shrinkProduct(job.file);
        it.busy = "Uploading…";
        this.render();
        var path = await uploadPhoto(two.big.blob, o.folder());
        var cardPath = "";
        try { if (two.card) cardPath = await uploadPhoto(two.card.blob, o.folder()); }
        catch (e) { removeFiles([path], true); throw e; }
        if (o.owner.closed) { removeFiles([path, cardPath], true); continue; }   // editor closed meanwhile
        o.owner.uploads.add(path);
        if (cardPath) o.owner.uploads.add(cardPath);
        it.src = path;
        it.w = two.big.width;
        it.small = cardPath; it.sw = two.card ? two.card.width : null;
        it.preview = URL.createObjectURL((two.card || two.big).blob);
        it.busy = null;
      } catch (err) {
        var at = this.items.indexOf(it);
        if (at >= 0) this.items.splice(at, 1);
        toast("“" + job.file.name + "” wasn't added: " + (err.plain ? err.message : friendly(err)) + ".", "error");
      } finally {
        this.busy--;
      }
      if (!o.owner.closed) this.render();
    }
    if (!o.owner.closed) {
      var ok = jobs.filter(function (j) { return j.it.src; }).length;
      if (ok) toast(plural(ok, "photo") + " uploaded. Remember to save.");
    }
  };

  /* ------------------------------------------------------------------
     PRODUCT TOOLS (supabase/16_product_tools.sql): launch times, cost
     prices and profit, "Notify me when back in stock" requests.
     data.costs: {product id: cost} and data.waits: [requests] are null
     before 16 is run (or when they didn't load). Cost prices live in their
     own admin-only table: they are never part of a product row.
     ------------------------------------------------------------------ */
  function productToolsDb() { return data.productTools === true; }
  function noSuchTable(err) { return !!err && /^(42P01|PGRST205|PGRST200)$/.test(String(err.code || "")); }
  function costsFrom(rows) {
    var m = {};
    (rows || []).forEach(function (r) { if (typeof r.cost === "number") m[r.product_id] = r.cost; });
    return m;
  }
  function fetchCosts() { return withSignal(sb.from("product_costs").select("product_id, cost")); }
  function fetchWaits() {
    return withSignal(sb.from("stock_alerts").select("id, product_id, colour_id, size, email, created_at, notified_at")
      .order("created_at", { ascending: false }).limit(5000));
  }
  /* the requests again (they come in all the time): with the orders' refresh */
  async function loadWaits() {
    if (!sb || !productToolsDb() || isStaff()) return;
    var r;
    try { r = await fetchWaits(); } catch (e) { r = { error: e }; }
    if (!currentUser || r.error) return;
    var before = JSON.stringify(data.waits);
    data.waits = r.data || [];
    if (before === JSON.stringify(data.waits)) return;
    if (!productEd) keepFocusRenderRows(); else renderWaitBox();
  }

  /* ---------- launch time ("Publish at", Sri Lanka time = UTC+5:30, no summer time) ---------- */
  var LK_MIN = 330;
  var WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  /* database time → the box's "2026-12-26T19:00" (Sri Lanka) */
  function lkInputValue(iso) {
    var t = Date.parse(iso || "");
    return isFinite(t) ? new Date(t + LK_MIN * 60000).toISOString().slice(0, 16) : "";
  }
  /* the box's "2026-12-26T19:00" (Sri Lanka) → database time; null = empty, false = not a time */
  function isoFromLkInput(v) {
    v = String(v || "").trim();
    if (!v) return null;
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(v)) return false;
    var t = Date.parse(v.slice(0, 16) + ":00+05:30");
    return isFinite(t) ? new Date(t).toISOString() : false;
  }
  /* "Sat 7 pm", "Sat 7:30 pm"; a week or more away: "Sat 2 Jan, 7 pm"; long: "Saturday 2 January 2027 at 7 pm" */
  function launchText(iso, long) {
    var t = Date.parse(iso || "");
    if (!isFinite(t)) return "";
    var d = new Date(t + LK_MIN * 60000), h = d.getUTCHours(), m = d.getUTCMinutes();
    var time = (h % 12 || 12) + (m ? ":" + String(m).padStart(2, "0") : "") + (h < 12 ? " am" : " pm");
    if (long) return WEEKDAYS_LONG[d.getUTCDay()] + " " + d.getUTCDate() + " " + MONTH_NAMES[d.getUTCMonth()] + " " + d.getUTCFullYear() + " at " + time;
    var soon = t - Date.now() < 6 * 24 * 3600 * 1000;
    return WEEKDAYS[d.getUTCDay()] + (soon ? " " : " " + d.getUTCDate() + " " + MONTHS[d.getUTCMonth()] + ", ") + time;
  }
  var MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  /* the launch time if it's still to come (ms), else 0 */
  function launchAt(p) {
    var t = p && p.publish_at ? Date.parse(p.publish_at) : NaN;
    return isFinite(t) && t > Date.now() ? t : 0;
  }
  /* customers can see it: on the shop, and its launch time (if any) has come */
  function isLive(p) { return !!p && !!p.published && !launchAt(p); }
  function scheduled(p) { return !!p && !!p.published && !!launchAt(p); }
  /* redraw when the next launch time comes, so "Scheduled" turns into "On the shop" by itself */
  var launchTimer = 0;
  function watchLaunches() {
    clearTimeout(launchTimer);
    var next = 0;
    data.products.forEach(function (p) { var t = launchAt(p); if (t && (!next || t < next)) next = t; });
    if (!next || next - Date.now() > 24 * 3600 * 1000) return;
    launchTimer = setTimeout(function () {
      if (!currentUser) return;
      if (productEd) refreshEditorState(); else keepFocusRenderRows();
      if (activeTab === "overview") renderOverview();
      watchLaunches();
    }, next - Date.now() + 1500);
  }

  /* ---------- cost price and profit ---------- */
  /* what a piece sells for today: the sale price while a sale is on */
  function priceToday(p) {
    var s = saleState(p);
    return s && s.state === "on" ? p.sale_price : p.price;
  }
  function costOf(p) { return data.costs && p && typeof data.costs[p.id] === "number" ? data.costs[p.id] : null; }
  /* profit on one piece: {profit, pct} (pct = margin, of the selling price), or null */
  function profitOf(price, cost) {
    if (typeof price !== "number" || typeof cost !== "number") return null;
    var pct = price > 0 ? Math.round((price - cost) * 1000 / price) / 10 : 0;
    return { profit: price - cost, pct: (pct < 0 ? "−" : "") + Math.abs(pct) };
  }
  function signedLkr(n) { return (n < 0 ? "−" : "") + "LKR " + Math.abs(n).toLocaleString("en-LK"); }

  /* an order's profit: what the pieces sold for, less the promo discount, less what they
     cost. Each piece uses its cost when the order was placed (order_costs); a piece
     ordered before its cost price was typed uses today's cost price (an estimate).
     Delivery isn't counted: it pays the courier. → {profit, cost, estimate, missing} or null */
  function orderProfit(o, snaps) {
    if (!productToolsDb() || !data.costs || !o || o.gift || !Array.isArray(o.items) || !o.items.length) return null;
    var all = snaps || orders.costs, snap = all && all[o.id], lines = snap && Array.isArray(snap.items) ? snap.items : [];
    var sold = 0, cost = 0, estimate = !snap, missing = 0, unknownPrice = false;
    o.items.forEach(function (it) {
      var q = Number(it.qty) || 1;
      if (typeof it.price === "number") sold += it.price * q; else unknownPrice = true;
      var had = lines.filter(function (l) {
        return l.product_id === it.product_id && String(l.colour_id || "") === String(it.colour_id || "") && l.size === it.size && typeof l.cost === "number";
      })[0];
      if (had) { cost += had.cost * q; return; }
      var now = data.costs[it.product_id];
      if (typeof now === "number") { cost += now * q; estimate = true; }
      else missing += q;
    });
    if (unknownPrice) return { profit: null, cost: cost, estimate: estimate, missing: missing, unknownPrice: true };
    if (missing) return { profit: null, cost: cost, estimate: estimate, missing: missing };
    return { profit: sold - (Number(o.discount) || 0) - cost, cost: cost, estimate: estimate, missing: 0 };
  }
  /* profit on several orders (cancelled ones aren't counted): {total, counted, left, estimate} */
  function profitOn(list, snaps) {
    var out = { total: 0, counted: 0, left: 0, estimate: false };
    list.forEach(function (o) {
      if (o.status === "cancelled" || o.gift) return;
      var pr = orderProfit(o, snaps);
      if (!pr || pr.profit == null) { out.left++; return; }
      out.total += pr.profit; out.counted++;
      if (pr.estimate) out.estimate = true;
    });
    return out;
  }
  /* the cost of each order's pieces when it was placed (orders.costs: {order id: row}) */
  async function loadOrderCosts() {
    if (!sb || !productToolsDb() || isStaff()) { orders.costs = null; return; }
    var r;
    try { r = await withSignal(sb.from("order_costs").select("order_id, items, total_cost").order("updated_at", { ascending: false }).limit(2000)); }
    catch (e) { r = { error: e }; }
    if (r.error) { orders.costs = null; return; }
    var m = {};
    (r.data || []).forEach(function (x) { m[x.order_id] = x; });
    orders.costs = m;
  }

  /* ---------- back-in-stock requests ---------- */
  function colourName(p, id) {
    var cols = Array.isArray(p && p.colours) ? p.colours : [];
    var c = cols.filter(function (x) { return x.id === id; })[0] || (!id ? cols[0] : null);
    return c ? c.name : (id || "");
  }
  /* waiting requests (not emailed yet), grouped by product + colour + size, most first:
     [{p, product_id, colour_id, size, n, label}] */
  function waitGroups(productId) {
    if (!data.waits) return [];
    var map = {};
    data.waits.forEach(function (w) {
      if (w.notified_at || (productId && w.product_id !== productId)) return;
      var key = w.product_id + "|" + w.colour_id + "|" + w.size;
      var g = map[key] || (map[key] = { product_id: w.product_id, colour_id: w.colour_id, size: w.size, n: 0, p: findProduct(w.product_id) });
      g.n++;
    });
    return Object.keys(map).map(function (k) {
      var g = map[k], cols = g.p && Array.isArray(g.p.colours) ? g.p.colours : [];
      g.colour = g.p ? colourName(g.p, g.colour_id) : g.colour_id;
      g.label = (g.p ? g.p.name : "A deleted product") + (cols.length > 1 && has(g.colour) ? " · " + g.colour : "") + " · " + g.size;
      return g;
    }).sort(function (a, b) { return b.n - a.n || a.label.localeCompare(b.label); });
  }
  function waitingFor(p) {
    return data.waits ? data.waits.filter(function (w) { return w.product_id === p.id && !w.notified_at; }).length : 0;
  }
  function waitSentence(g) {
    return (g.n === 1 ? "1 person is" : g.n + " people are") + " waiting for " + g.size + (has(g.colour) ? " (" + g.colour + ")" : "");
  }
  /* the list as a spreadsheet (all products, or one) */
  function downloadWaits(productId) {
    var rows = (data.waits || []).filter(function (w) { return !productId || w.product_id === productId; });
    if (!rows.length) { toast("There are no requests to export yet.", "error"); return; }
    var out = rows.map(function (w) {
      var p = findProduct(w.product_id);
      return {
        requested: lkStamp(w.created_at),
        product: p ? p.name : "(deleted product)",
        product_code: p ? p.product_code || "" : "",
        colour: p ? colourName(p, w.colour_id) : w.colour_id,
        size: w.size,
        email: w.email,
        emailed: w.notified_at ? lkStamp(w.notified_at) : "",
        link: p ? location.origin + "/product/" + p.slug + (w.colour_id ? "?colour=" + w.colour_id : "") : ""
      };
    });
    var p0 = productId && findProduct(productId);
    var name = "curvana-restock-requests-" + (p0 ? p0.slug + "-" : "") + today() + ".csv";
    download(name, toCsv(out), "text/csv;charset=utf-8");
    toast("Downloaded " + name + " (" + plural(rows.length, "request") + "). It has customers’ email addresses: keep it private.");
  }
  /* "2026-12-23 19:05" in Sri Lanka time */
  function lkStamp(iso) {
    var t = Date.parse(iso || "");
    return isFinite(t) ? new Date(t + LK_MIN * 60000).toISOString().slice(0, 16).replace("T", " ") : "";
  }

  /* ---------- drag and drop to change an order (mouse, pen and touch) ----------
     Each row has a grip [data-grip]: hold it and move the row up or down; Esc
     puts it back. The arrow buttons beside each row do the same from the
     keyboard. opts: {list: selector of the <ul>, row: selector of a row,
     key: the row's id attribute, can(): allowed now?, done(id, to, from)} */
  function dragSort(container, opts) {
    container.addEventListener("pointerdown", function (e) {
      var grip = e.target.closest("[data-grip]");
      if (!grip || (e.pointerType === "mouse" && e.button !== 0) || !opts.can()) return;
      var ul = grip.closest(opts.list), row = grip.closest(opts.row);
      if (!ul || !row || !container.contains(ul)) return;
      e.preventDefault();
      var rows = function () { return $$(opts.row, ul).filter(function (r) { return r.parentNode === ul; }); };
      var from = rows().indexOf(row), id = row.getAttribute(opts.key), pid = e.pointerId, y = e.clientY;
      var done = false, scrollRaf = 0;
      try { grip.setPointerCapture(pid); } catch (x) { /* older browsers */ }
      row.classList.add("is-dragging");
      ul.classList.add("is-sorting");
      // the neighbours move, never the row being dragged (moving it would make the
      // browser lose track of the pointer)
      function place() {
        for (var guard = 0; guard < 500; guard++) {
          var list = rows(), i = list.indexOf(row), prev = list[i - 1], next = list[i + 1];
          if (prev && y < prev.getBoundingClientRect().top + prev.offsetHeight / 2) { ul.insertBefore(prev, row.nextSibling); continue; }
          if (next && y > next.getBoundingClientRect().top + next.offsetHeight / 2) { ul.insertBefore(next, row); continue; }
          break;
        }
      }
      // near the top or bottom of the window: scroll, so a row can go anywhere in a long list
      function edge() {
        cancelAnimationFrame(scrollRaf);
        var zone = 64, h = window.innerHeight, dy = y < zone ? -(zone - y) : y > h - zone ? y - (h - zone) : 0;
        if (!dy || done) return;
        window.scrollBy(0, Math.max(-18, Math.min(18, dy / 3)));
        place();
        scrollRaf = requestAnimationFrame(edge);
      }
      function move(ev) { if (ev.pointerId !== pid) return; y = ev.clientY; place(); edge(); }
      function key(ev) { if (ev.key === "Escape") { ev.preventDefault(); finish(true); } }
      function finish(cancel) {
        if (done) return;
        done = true;
        cancelAnimationFrame(scrollRaf);
        document.removeEventListener("pointermove", move, true);
        document.removeEventListener("pointerup", up, true);
        document.removeEventListener("pointercancel", up, true);
        document.removeEventListener("keydown", key, true);
        try { grip.releasePointerCapture(pid); } catch (x) { /* already released */ }
        row.classList.remove("is-dragging");
        ul.classList.remove("is-sorting");
        var to = rows().indexOf(row);
        if (cancel || to === from) {
          // put the others back around it, in their old order
          for (var k = 0; k < 500 && rows().indexOf(row) !== from; k++) {
            var now = rows(), at = now.indexOf(row);
            if (at > from) ul.insertBefore(now[at - 1], row.nextSibling); else ul.insertBefore(now[at + 1], row);
          }
          return;
        }
        opts.done(id, to, from);
      }
      function up(ev) { if (ev.pointerId === pid) finish(ev.type === "pointercancel"); }
      document.addEventListener("pointermove", move, true);
      document.addEventListener("pointerup", up, true);
      document.addEventListener("pointercancel", up, true);
      document.addEventListener("keydown", key, true);
    });
  }
  function gripHTML() {
    return '<span class="drag-grip" data-grip aria-hidden="true" title="Drag to move">' + icon("i-grip") + "</span>";
  }

  /* ------------------------------------------------------------------
     PRODUCTS: list
     ------------------------------------------------------------------ */
  var listFilter = { q: "", cat: "" };
  var listBusy = false;
  var productEd = null;    // the open product editor, if any

  function filtersOn() { return has(listFilter.q) || has(listFilter.cat); }

  function renderProductList(focusSel) {
    var panel = $("[data-panel=products]");
    panel.innerHTML =
      '<div class="panel-head">' +
        '<div><p class="eyebrow">Shop</p><h1 class="panel-title" tabindex="-1" data-list-title>Products</h1></div>' +
        (isStaff() ? "" : '<div class="panel-actions"><button class="btn btn--solid" type="button" data-act="new">' + icon("i-plus") + "Add product</button></div>") +
      "</div>" +
      '<div class="list-tools">' +
        '<div class="field"><label for="p-search">Search</label><input id="p-search" type="search" placeholder="Name, colour, code…" data-list-q value="' + esc(listFilter.q) + '" autocomplete="off"></div>' +
        '<div class="field"><label for="p-cat">Category</label><select id="p-cat" data-list-cat>' +
          '<option value="">All categories</option>' +
          categoryNames().map(function (c) { return '<option value="' + esc(c) + '"' + (listFilter.cat === c ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("") +
        "</select></div>" +
      "</div>" +
      '<p class="list-count" data-list-count aria-live="polite"></p>' +
      '<ul class="plist" data-plist></ul>';
    renderRows();
    if (focusSel) { var el = $(focusSel, panel); if (el) el.focus(); }
  }

  function visibleProducts() {
    var q = listFilter.q.trim().toLowerCase(), cat = listFilter.cat;
    return data.products.filter(function (p) {
      if (cat && p.category !== cat) return false;
      if (!q) return true;
      return [p.name, p.colour, p.slug, p.category, p.product_code || ""].join(" ").toLowerCase().indexOf(q) >= 0;
    });
  }

  function rowHtml(p, i, total, canMove) {
    if (isStaff()) { var h = ownerRowHtml(p, i, total, false); return h.slice(0, h.indexOf("</li>") + 5); }
    return ownerRowHtml(p, i, total, canMove);
  }
  function ownerRowHtml(p, i, total, canMove) {
    var all = productPhotos(p);
    var first = all[0] ? photoUrl(all[0].small || all[0].src) : "";
    var inStock = p.sizes || [];            // in stock in any colour
    var cols = Array.isArray(p.colours) ? p.colours : [];
    var counts = cols.length > 1 ? {} : (cols[0] ? cols[0].stock : p.stock) || {};   // counts only shown for one colour
    var colourText = cols.length > 1
      ? '<span class="prow__colours">' + cols.map(function (c) { return cdot(c.hex) + esc(c.name); }).join(", ") + "</span>"
      : has(p.colour) ? (cols[0] ? cdot(cols[0].hex) : "") + esc(p.colour) : "";
    var chips = SIZES.filter(function (s) { return sizeOn(s) || inStock.indexOf(s) >= 0 || typeof counts[s] === "number"; }).map(function (s) {
      var on = inStock.indexOf(s) >= 0, n = typeof counts[s] === "number" ? counts[s] : null;
      return '<span class="size-chip' + (on ? "" : " size-chip--out") + (sizeOn(s) ? "" : " size-chip--hidden") + '"' + (sizeOn(s) ? "" : ' title="Hidden on shop (Settings → Sizes)"') + ">" + s +
        (on ? "" : '<span class="visually-hidden"> sold out</span>') + (sizeOn(s) ? "" : '<span class="visually-hidden"> (hidden on shop)</span>') +
        (n !== null && on ? '<span class="size-chip__n" title="' + n + ' left">' + n + '<span class="visually-hidden"> left</span></span>' : "") + "</span>";
    }).join("") + (inStock.length ? "" : '<span class="size-chip size-chip--soldout">Sold out</span>');
    var name = esc(p.name);
    var sale = saleState(p);
    var priceText = sale && sale.state === "on" ? esc(formatPrice(p.sale_price)) + ' <s class="prow__was">' + esc(formatPrice(p.price)) + "</s>" : esc(formatPrice(p.price));
    var saleBadge = !sale ? "" : sale.state === "on" ? ' <span class="badge badge--sale">Sale −' + sale.pct + "%</span>"
      : sale.state === "soon" ? ' <span class="badge badge--hidden">Sale from ' + esc(dayText(p.sale_starts)) + "</span>"
      : ' <span class="badge badge--hidden">Sale ended</span>';
    var later = scheduled(p), waiting = waitingFor(p);
    var launchBadge = later ? ' <span class="badge badge--soon">Scheduled · ' + esc(launchText(p.publish_at)) + "</span>"
      : !p.published && launchAt(p) ? ' <span class="badge badge--hidden">Launch ' + esc(launchText(p.publish_at)) + " needs “On the shop”</span>" : "";
    var money = "";
    if (data.costs) {
      var cost = costOf(p), pr = profitOf(priceToday(p), cost);
      money = '<p class="prow__money">' + (cost == null ? '<span class="prow__nocost">No cost price yet</span>'
        : "Cost " + esc(formatPrice(cost)) + (pr ? ' · <span class="prow__profit' + (pr.profit < 0 ? " is-loss" : "") + '">Profit ' + esc(signedLkr(pr.profit)) + " each · " + pr.pct + "% margin</span>" : " · profit shows once it has a price")) + "</p>";
    }
    return '<li class="prow' + (p.published ? "" : " is-hidden-product") + (later ? " is-scheduled" : "") + '" data-id="' + esc(p.id) + '">' +
      '<div class="prow__order">' + (canMove ? gripHTML() +
        '<button class="mini-btn mini-btn--icon" type="button" data-act="up" aria-label="Move ' + name + ' up"' + (i === 0 || listBusy ? " disabled" : "") + ">" + icon("i-up") + "</button>" +
        '<button class="mini-btn mini-btn--icon" type="button" data-act="down" aria-label="Move ' + name + ' down"' + (i === total - 1 || listBusy ? " disabled" : "") + ">" + icon("i-down") + "</button>" : "") +
      "</div>" +
      '<div class="prow__thumb">' + (first ? '<img src="' + esc(first) + '" alt="" loading="lazy" decoding="async">' : "") + "</div>" +
      '<div class="prow__main">' +
        '<button class="prow__name" type="button" data-act="edit">' + name + "</button>" +
        '<p class="prow__meta">' + esc(p.category) + (colourText ? " · " + colourText : "") + " · " + priceText +
          (has(p.product_code) ? " · " + esc(p.product_code) : "") +
          (p.is_new ? ' <span class="badge badge--new">New</span>' : "") + saleBadge +
          (p.published ? "" : ' <span class="badge badge--hidden">Hidden</span>') + launchBadge +
          (waiting ? ' <span class="badge badge--wait">' + waiting + " waiting for restock</span>" : "") + "</p>" +
        money +
        '<p class="prow__sizes"><span class="visually-hidden">Sizes in stock: </span>' + chips + "</p>" +
      "</div>" +
      (isStaff()
        ? '<div class="prow__shop"><span class="prow__state">' + (p.published ? "On the shop" : "Hidden") + "</span></div>" +
          '<div class="prow__actions"><button class="mini-btn" type="button" data-act="edit" aria-label="Change stock of ' + name + '">Stock</button></div></li>'
        : "") +
      '<div class="prow__shop"><label class="switch"><input type="checkbox" data-act="publish"' + (p.published ? " checked" : "") + ' aria-label="' + name + ' is on the shop"><span class="switch__text">On the shop</span></label></div>' +
      '<div class="prow__actions">' +
        '<button class="mini-btn" type="button" data-act="edit" aria-label="Edit ' + name + '">Edit</button>' +
        '<button class="mini-btn" type="button" data-act="duplicate" aria-label="Duplicate ' + name + '">Duplicate</button>' +
        '<button class="mini-btn mini-btn--danger" type="button" data-act="delete" aria-label="Delete ' + name + '">Delete</button>' +
      "</div>" +
    "</li>";
  }

  function renderRows(focusSel) {
    var panel = $("[data-panel=products]"), ul = $("[data-plist]", panel);
    if (!ul) return;
    var list = visibleProducts(), canMove = !filtersOn() && list.length > 1 && !isStaff();
    var live = data.products.filter(isLive).length, later = data.products.filter(scheduled).length;
    $("[data-list-count]", panel).textContent = isStaff()
      ? (filtersOn() ? plural(list.length, "product") + " found." : plural(data.products.length, "product") + ", " + live + " on the shop.") + " Click “Stock” to change a product’s sizes and counts."
      : filtersOn()
      ? plural(list.length, "product") + " found. Clear the search and category to change the order."
      : plural(data.products.length, "product") + ", " + live + " on the shop" + (later ? ", " + later + " scheduled" : "") +
        ". Drag a product by its handle, or use the arrows, to change the shop order (“Featured”).";
    ul.innerHTML = list.length
      ? list.map(function (p, i) { return rowHtml(p, i, list.length, canMove); }).join("")
      : '<li class="empty-list">' + (data.products.length ? "No products match your search." : "No products yet. Click “Add product” to add the first one.") + "</li>";
    if (focusSel) { var el = $(focusSel, panel); if (el && !el.disabled) el.focus(); }
    watchLaunches();
  }
  /* redraw the rows and keep the keyboard on the same button */
  function keepFocusRenderRows() {
    if (productEd) return;
    var a = document.activeElement, row = a && a.closest && a.closest("[data-plist] [data-id]");
    var act = a && a.getAttribute && a.getAttribute("data-act");
    renderRows(row && act ? '[data-id="' + row.getAttribute("data-id") + '"] [data-act="' + act + '"]' : null);
  }

  function findProduct(id) {
    for (var i = 0; i < data.products.length; i++) if (data.products[i].id === id) return data.products[i];
    return null;
  }

  /* list events */
  var productsPanel = $("[data-panel=products]");
  productsPanel.addEventListener("input", function (e) {
    if (e.target.matches("[data-list-q]")) { listFilter.q = e.target.value; renderRows(); }
  });
  productsPanel.addEventListener("change", function (e) {
    if (e.target.matches("[data-list-cat]")) { listFilter.cat = e.target.value; renderRows(); }
    if (e.target.matches("[data-act=publish]")) {
      var row = e.target.closest("[data-id]");
      setPublished(findProduct(row.getAttribute("data-id")), e.target.checked, e.target);
    }
  });
  productsPanel.addEventListener("click", function (e) {
    var b = e.target.closest("button[data-act]");
    if (!b || productEd || stockEd) return;
    var act = b.getAttribute("data-act");
    if (isStaff() && act !== "edit") return;
    if (act === "new") { openProduct(null); return; }
    var row = b.closest("[data-id]"), p = row && findProduct(row.getAttribute("data-id"));
    if (!p) return;
    if (act === "edit") openProduct(p);
    else if (act === "up" || act === "down") { var at = data.products.indexOf(p); move(p, at + (act === "up" ? -1 : 1), act); }
    else if (act === "duplicate") duplicateProduct(p);
    else if (act === "delete") deleteProduct(p);
  });

  dragSort(productsPanel, {
    list: "[data-plist]", row: "[data-id]", key: "data-id",
    can: function () { return !productEd && !stockEd && !isStaff() && !listBusy && !filtersOn(); },
    done: function (id, to) { var p = findProduct(id); if (p) move(p, to, "drag"); }
  });

  /* save one change to a product and check the database really made it */
  async function updateProduct(id, changes) {
    var r;
    try { r = await withSignal(sb.from("products").update(changes).eq("id", id).select("*")); }
    catch (e) { r = { error: e }; }
    if (r.error) return { error: r.error };
    if (!r.data || r.data.length !== 1) {
      return { error: { message: "the database didn't save it. The product may have been deleted, or your account may no longer be an admin", code: "none" } };
    }
    return { row: r.data[0] };
  }
  function replaceProduct(row) {
    for (var i = 0; i < data.products.length; i++) if (data.products[i].id === row.id) { data.products[i] = row; return; }
    data.products.push(row);
  }

  async function setPublished(p, on, input) {
    if (!p) return;
    input.disabled = true;
    var r = await updateProduct(p.id, { published: on });
    input.disabled = false;
    if (r.error) {
      input.checked = !on;
      toast(r.error.code === "none" ? "Not saved: " + r.error.message + "." : friendly(r.error, "not saved"), "error");
      return;
    }
    replaceProduct(r.row);
    renderRows('[data-id="' + p.id + '"] [data-act=publish]');
    toast(on ? (scheduled(r.row) ? "“" + p.name + "” will appear on the shop on " + launchText(r.row.publish_at, true) + " (Sri Lanka time)." : "“" + p.name + "” is now on the shop.")
      : "“" + p.name + "” is now hidden from the shop.");
  }

  /* move a product to place j (0 = first); how: "up" / "down" (the arrows) or "drag" */
  async function move(p, j, how) {
    if (listBusy || filtersOn()) return;
    var list = data.products.slice(), i = list.indexOf(p), dir = j < i ? -1 : 1;
    if (i < 0 || j < 0 || j >= list.length || i === j) { if (how === "drag") renderRows(); return; }
    list.splice(j, 0, list.splice(i, 1)[0]);
    // number them 1, 2, 3 … and save only the ones that changed
    var changes = [];
    list.forEach(function (x, k) { if (x.position !== k + 1) changes.push({ p: x, position: k + 1, old: x.position }); });
    changes.forEach(function (c) { c.p.position = c.position; });
    data.products = list;
    listBusy = true;
    var focus = '[data-id="' + p.id + '"] [data-act="' + (how === "drag" ? "edit" : dir < 0 ? "up" : "down") + '"]';
    renderRows(focus);
    var results = await Promise.all(changes.map(function (c) { return updateProduct(c.p.id, { position: c.position }); }));
    listBusy = false;
    var failed = results.filter(function (r) { return r.error; });
    if (failed.length) {
      toast(failed[0].error.code === "none" ? "The new order wasn't saved: " + failed[0].error.message + "." : friendly(failed[0].error, "the new order wasn't saved"), "error");
      var fresh = await fetchProducts().catch(function (e) { return { error: e }; });
      if (!fresh.error) { data.products = fresh.data || []; sortProducts(); }
    } else {
      results.forEach(function (r) { replaceProduct(r.row); });
      sortProducts();
      toast("Shop order saved: “" + p.name + "” " + (how === "drag" ? "is now number " + (j + 1) + " of " + list.length + "." : "moved " + (dir < 0 ? "up." : "down.")));
    }
    if (!productEd) {
      renderRows(focus);
      var still = $(focus);
      if ((!still || still.disabled) && how !== "drag") { var other = $('[data-id="' + p.id + '"] [data-act="' + (dir < 0 ? "down" : "up") + '"]'); if (other) other.focus(); }
    }
  }

  function nextPosition() {
    var max = 0;
    data.products.forEach(function (p) { if (p.position != null && p.position > max) max = p.position; });
    return max + 1;
  }
  /* a product's web address from its name: "THE VERONA CO-ORD SET (copy)" → "verona-co-ord-set"
     (the same rule as clean_slug() in supabase/13_clean_product_urls.sql) */
  function productSlug(name) {
    return slugify(name).replace(/(-copy(-\d+)?)+$/, "") || "product";
  }
  /* an address no other product uses now or used before (-2, -3 … if it's taken) */
  function slugTaken(slug, exceptId) {
    return data.products.some(function (p) { return p.id !== exceptId && p.slug === slug; }) ||
      !!(data.oldSlugs && data.oldSlugs[slug] && data.oldSlugs[slug] !== exceptId);
  }
  function uniqueSlug(base, exceptId) {
    base = (base || "product").slice(0, 70).replace(/-+$/, "");
    if (!slugTaken(base, exceptId)) return base;
    for (var n = 2; ; n++) if (!slugTaken(base + "-" + n, exceptId)) return base + "-" + n;
  }
  /* the addresses products had before (13_clean_product_urls.sql): old → product id; null before 13 */
  function loadOldSlugs() {
    if (!sb) return;
    sb.from("product_old_slugs").select("old_slug, product_id").then(function (r) {
      if (r.error) { data.oldSlugs = null; return; }
      var m = {};
      (r.data || []).forEach(function (x) { m[x.old_slug] = x.product_id; });
      data.oldSlugs = m;
      if (productEd) refreshEditorState();
    }, function () { /* keep what we had */ });
  }

  async function duplicateProduct(p) {
    if (listBusy) return;
    listBusy = true;
    var t = toast("Making a copy of “" + p.name + "”…");
    var id = uuid(), copied = [], done = {};
    // copy the photo files too, so deleting one product never breaks the other
    async function copyPhotos(list) {
      var out = [];
      for (var i = 0; i < (list || []).length; i++) {
        var ph = list[i], from = storagePath(ph.src);
        if (!from) { out.push({ src: ph.src, alt: ph.alt || "" }); continue; }
        var copyOne = async function (path) {    // the same file in two places is copied once
          if (!done[path]) {
            var to = "products/" + id + "/" + randomName((path.match(/\.(\w+)$/) || [])[1]);
            var c = await timeout(sb.storage.from(BUCKET).copy(path, to), REQUEST_TIMEOUT_MS);
            if (c.error) throw c.error;
            copied.push(to);
            done[path] = to;
          }
          return done[path];
        };
        var one = { src: await copyOne(from), alt: ph.alt || "" }, sm = storagePath(ph.small);
        if (sm) { one.small = await copyOne(sm); one.sw = ph.sw || null; }
        if (ph.w) one.w = ph.w;
        out.push(one);
      }
      return out;
    }
    try {
      var row = {
        id: id,
        slug: uniqueSlug(productSlug(p.name)),
        name: (p.name + " (copy)").slice(0, 120),
        category: p.category, price: p.price,
        description: p.description, fabric: p.fabric, care: p.care,
        model_height: p.model_height, model_size: p.model_size,
        measurements: p.measurements, is_new: p.is_new,
        position: nextPosition(),
        published: false
      };
      if (discountsDb()) { row.sale_price = p.sale_price; row.sale_starts = p.sale_starts; row.sale_ends = p.sale_ends; }
      if (Object.prototype.hasOwnProperty.call(p, "occasion")) row.occasion = p.occasion;
      if (Array.isArray(p.related_ids)) row.related_ids = p.related_ids.slice();
      if (colourDb()) {
        // every colour, with its photos and sizes; stock counts start empty (they belong to the original)
        var cols = productColours(p);
        for (var k = 0; k < cols.length; k++) {
          cols[k].photos = await copyPhotos(cols[k].photos);
          cols[k].stock = {};
          if (!cols[k].id) cols[k].id = colourSlug(cols[k].name);
        }
        row.colours = cols;
        row.fit = p.fit || "";
        row.product_code = "";                  // a copy needs its own code
      } else {
        row.colour = p.colour;
        row.sizes = p.sizes;
        row.photos = await copyPhotos(p.photos);
      }
      var r = await withSignal(sb.from("products").insert(row).select("*").single());
      if (r.error) throw r.error;
      data.products.push(r.data);
      // the copy costs the same (if it has a cost price)
      if (costOf(p) != null) {
        var cc;
        try { cc = await withSignal(sb.from("product_costs").upsert({ product_id: id, cost: costOf(p) }).select("product_id")); } catch (e) { cc = { error: e }; }
        if (!cc.error) data.costs[id] = costOf(p);
      }
      sortProducts();
      t.remove();
      toast("Copy made. It's hidden from the shop until you switch “On the shop” on.");
      listBusy = false;
      openProduct(r.data);
    } catch (err) {
      t.remove();
      listBusy = false;
      if (copied.length) removeFiles(copied, true);
      toast(friendly(err, "the copy wasn't made"), "error");
    }
  }

  async function deleteProduct(p) {
    var inUse = pathsInUse({ productId: p.id });
    var own = photoPaths(productPhotos(p)).filter(function (x) { return !inUse.has(x); });
    var ownPhotos = photoPaths(productPhotos(p).map(function (ph) { return { src: ph && ph.src }; })).filter(function (x) { return !inUse.has(x); }).length;
    var ok = await confirmBox({
      title: "Delete “" + p.name + "”?",
      html: "<p>It disappears from the shop straight away. Links people have shared will show “This piece isn't available.”</p>" +
        (ownPhotos ? "<p>Its " + plural(ownPhotos, "uploaded photo") + " will be deleted too.</p>" : "") +
        "<p><strong>This can't be undone.</strong> Only taking it off the shop for a while? Switch “On the shop” off instead.</p>",
      plain: "This can't be undone.",
      ok: "Delete product", cancel: "Keep it", danger: true
    });
    if (!ok) return false;
    var r;
    try { r = await withSignal(sb.from("products").delete().eq("id", p.id).select("id")); } catch (e) { r = { error: e }; }
    if (r.error || !r.data || !r.data.length) {
      toast(r.error ? friendly(r.error, "not deleted") : "Not deleted: the database refused. Your account may no longer be an admin.", "error");
      return false;
    }
    data.products = data.products.filter(function (x) { return x.id !== p.id; });
    var filesOk = await removeFiles(own, true);
    toast("“" + p.name + "” was deleted." + (filesOk ? "" : " Its photos couldn't be removed from storage, but that does no harm."));
    if (!productEd) renderRows("[data-list-q]");
    return true;
  }

  /* ------------------------------------------------------------------
     PRODUCTS: add / edit
     ------------------------------------------------------------------ */
  function blankProduct() {
    return {
      id: uuid(), slug: "", name: "", category: categoryNames()[0] || "Dresses", colour: "", price: null,
      sizes: shopSizes(), description: "", fabric: "", care: "",
      model_height: "", model_size: "",
      measurements: ["Bust", "Waist", "Hip", "Length"].map(function (n) {
        var m = { name: n }; SIZES.forEach(function (s) { m[s] = ""; }); return m;
      }),
      is_new: false, photos: [], published: false, fit: "", product_code: "", publish_at: null
    };
  }
  /* how a piece fits: suggestions, our own words (any text is fine) */
  var FIT_OPTIONS = ["True to size", "Relaxed fit", "Regular fit", "Fitted", "Oversized", "Runs small: choose one size up", "Runs large: choose one size down"];

  function input(id, name, label, value, extra) {
    extra = extra || {};
    return '<div class="field">' +
      '<label for="' + id + '">' + label + (extra.required ? ' <span class="field__req" aria-hidden="true">*</span>' : "") + "</label>" +
      (extra.prefix ? '<div class="prefix-input"><span class="prefix-input__prefix">' + extra.prefix + "</span>" : "") +
      '<input id="' + id + '" name="' + name + '" type="' + (extra.type || "text") + '" value="' + esc(value) + '"' +
        (extra.required ? " required" : "") + (extra.max ? ' maxlength="' + extra.max + '"' : "") +
        (extra.inputmode ? ' inputmode="' + extra.inputmode + '"' : "") +
        (extra.placeholder ? ' placeholder="' + esc(extra.placeholder) + '"' : "") +
        (extra.list ? ' list="' + extra.list + '"' : "") +
        ' aria-describedby="' + id + '-err' + (extra.hint ? " " + id + "-hint" : "") + '" autocomplete="off">' +
      (extra.prefix ? "</div>" : "") +
      '<p class="field__error" id="' + id + '-err"></p>' +
      (extra.hint ? '<p class="field__hint" id="' + id + '-hint">' + extra.hint + "</p>" : "") +
    "</div>";
  }
  function textarea(id, name, label, value, hint, rows) {
    return '<div class="field"><label for="' + id + '">' + label + "</label>" +
      '<textarea id="' + id + '" name="' + name + '" rows="' + (rows || 4) + '" maxlength="4000"' + (hint ? ' aria-describedby="' + id + '-hint"' : "") + ">" + esc(value) + "</textarea>" +
      (hint ? '<p class="field__hint" id="' + id + '-hint">' + hint + "</p>" : "") + "</div>";
  }
  function section(n, title, intro, body) {
    return '<section class="esection" aria-labelledby="es-' + n + '">' +
      '<div class="esection__head"><h2 id="es-' + n + '">' + title + "</h2>" + (intro ? "<p>" + intro + "</p>" : "") + "</div>" +
      '<div class="esection__body">' + body + "</div></section>";
  }

  function openProduct(p) {
    if (isStaff()) { if (p) openStock(p); return; }
    var isNew = !p;
    var src = isNew ? blankProduct() : clone(p);
    var panel = $("[data-panel=products]");
    var costText = !isNew && costOf(p) != null ? String(costOf(p)) : "";
    var ed = productEd = {
      isNew: isNew, id: src.id, original: isNew ? null : clone(p), costSaved: costText,
      measurements: clone(src.measurements || []), colours: [],
      // the address follows the name: always for a new product, and for a hidden one
      // whose address is still the one made from its name (e.g. a copy just made)
      slugTouched: !isNew && !(!src.published && src.slug === uniqueSlug(productSlug(src.name), src.id)),
      uploads: new Set(), closed: false, saving: false, snapshot: "",
      // the picked related products, without any that were deleted since
      related: (Array.isArray(src.related_ids) ? src.related_ids : []).filter(function (id) { return id !== src.id && !!productById(id); })
    };
    loadOldSlugs();
    var multiOk = colourDb();

    panel.innerHTML =
      '<div class="editor">' +
        '<div class="editor-head">' +
          '<button class="back-btn" type="button" data-ed="back">' + icon("i-arrow-l") + "All products</button>" +
          '<div class="panel-actions" data-ed-actions></div>' +
          '<h1 class="editor-title" tabindex="-1" data-ed-title></h1>' +
        "</div>" +
        '<form class="eform" data-ed-form novalidate autocomplete="off">' +
          section(1, "1 · Basic info", "The name, price and description customers see.",
            input("pe-name", "name", "Product name", src.name, { required: true, max: 120, placeholder: "e.g. The Wrap Midi" }) +
            '<div class="grid-2">' +
              '<div class="field"><label for="pe-category">Category <span class="field__req" aria-hidden="true">*</span></label><select id="pe-category" name="category">' +
                categoryOptions(src.category) +
              "</select></div>" +
              input("pe-price", "price", "Price (LKR)", src.price == null ? "" : String(src.price), { inputmode: "numeric", max: 9, placeholder: "e.g. 4950", hint: "Numbers only. Leave empty to show “Price on request”." }) +
            "</div>" +
            (productToolsDb() && data.costs
              ? '<div class="grid-2 cost-fields">' +
                  input("pe-cost", "cost", "Cost price (LKR)", costText, { inputmode: "numeric", max: 9, placeholder: "e.g. 2500",
                    hint: "What one piece costs you. Only admins see it: it’s kept apart from the product, never on the website." }) +
                  '<p class="profit-note" data-profit-note aria-live="polite"></p>' +
                "</div>"
              : productToolsDb() ? '<div class="notice"><p>The cost prices didn’t load, so the cost price can’t be changed right now. Reload the page to try again.</p></div>' : "") +
            (discountsDb()
              ? '<div class="field sale-fields"><span class="field__label">Sale (optional)</span>' +
                  '<div class="grid-3">' +
                    input("pe-sale", "sale_price", "Sale price (LKR)", src.sale_price == null ? "" : String(src.sale_price), { inputmode: "numeric", max: 9, placeholder: "e.g. 3950", hint: "Lower than the price. Leave empty for no sale." }) +
                    input("pe-sale-starts", "sale_starts", "First day", src.sale_starts || "", { type: "date", hint: "Empty: starts straight away." }) +
                    input("pe-sale-ends", "sale_ends", "Last day", src.sale_ends || "", { type: "date", hint: "Empty: until you remove it." }) +
                  "</div>" +
                  '<p class="sale-note" data-sale-note aria-live="polite"></p>' +
                "</div>"
              : "") +
            textarea("pe-description", "description", "Description", src.description, "1–3 sentences about the piece.", 4) +
            '<div class="field"><span class="field__label">On the website</span>' +
              '<label class="switch"><input type="checkbox" name="published"' + (src.published ? " checked" : "") + '><span class="switch__text">On the shop (customers can see it)</span></label>' +
              '<p class="field__hint">Leave it off while you’re still adding photos and details.</p>' +
              '<label class="switch"><input type="checkbox" name="is_new"' + (src.is_new ? " checked" : "") + '><span class="switch__text">Show a “NEW” label</span></label>' +
            "</div>" +
            (productToolsDb()
              ? '<div class="field launch-field">' +
                  '<label for="pe-publish-at">Publish at <span class="field__opt">(optional, Sri Lanka time)</span></label>' +
                  '<div class="launch-field__row"><input id="pe-publish-at" name="publish_at" type="datetime-local" value="' + esc(lkInputValue(src.publish_at)) + '" aria-describedby="pe-publish-at-err pe-publish-at-hint pe-publish-at-note">' +
                    '<button class="text-btn" type="button" data-ed="clear-launch">No launch time</button></div>' +
                  '<p class="field__error" id="pe-publish-at-err"></p>' +
                  '<p class="field__hint" id="pe-publish-at-hint">For a launch: switch “On the shop” on and choose the day and time. Until then the piece stays hidden everywhere (shop, search, its link); it appears by itself at that time.</p>' +
                  '<p class="launch-note" id="pe-publish-at-note" data-launch-note aria-live="polite"></p>' +
                "</div>"
              : '<div class="notice"><p>To schedule a launch time and add cost prices, first run <strong>supabase/16_product_tools.sql</strong> in Supabase → SQL Editor (see README → Product tools), then reload this page.</p></div>') +
            input("pe-slug", "slug", "Web address", src.slug, { required: true, max: 80, prefix: "curvanaco.lk/product/", placeholder: "verona-co-ord-set",
              hint: '<span data-slug-preview></span> Made from the name; you can change it. Small letters, numbers and dashes. <span data-slug-warn></span>' })
          ) +
          section(2, multiOk ? "2 · Colours, photos &amp; sizes" : "2 · Colour, photos &amp; sizes",
            (multiOk ? "Each colour has its own photos and sizes. The first colour is the main one, shown on the shop page. " : "") +
              "Tall photos look best; the first photo is the main one. Switch a size off when it sells out: it shows crossed out on the website." +
              (stockColumn() ? " To count stock, type how many you have of a size: confirmed orders take pieces off, and at 0 the size switches off by itself. Leave it empty to not count." : ""),
            '<div class="waitbox" data-ed-waits hidden></div>' +
            '<div class="ccards" data-ed-colours></div>' +
            (multiOk ? '<div class="ccards__add"><button class="btn btn--outline btn--sm" type="button" data-ed="cadd">' + icon("i-plus") + "Add another colour</button>" +
              '<p class="field__hint" data-cadd-hint></p></div>' : "")) +
          section(3, "3 · Measurements", "",
            '<div class="field"><span class="field__label">Garment measurements (inches)</span>' +
              '<p class="field__hint">Measure the clothing, not the body. Leave a box empty if you don’t know it yet.</p></div>' +
            '<div data-ed-measure></div>' +
            '<div><button class="btn btn--outline btn--sm" type="button" data-ed="madd">' + icon("i-plus") + "Add measurement</button></div>") +
          section(4, "4 · Details &amp; care", "Occasion, fabric, fit and care are the list under the buttons on the product page; the product code is under “Details &amp; care”, with the description. Empty boxes are left off the website.",
            (multiOk ? '<div class="grid-2">' +
              input("pe-code", "product_code", "Product code", src.product_code || "", { max: 40, placeholder: "e.g. CV-1042", hint: "Your own reference. It’s shown on the product page and in orders." }) +
              input("pe-fit", "fit", "Fit", src.fit || "", { max: 60, list: "pe-fit-list", placeholder: "e.g. Relaxed fit", hint: "Pick a suggestion or type your own." }) +
              '<datalist id="pe-fit-list">' + FIT_OPTIONS.map(function (o) { return '<option value="' + esc(o) + '">'; }).join("") + "</datalist>" +
            "</div>" : "") +
            (productDetailsDb()
              ? input("pe-occasion", "occasion", "Occasion", src.occasion || "", { max: 80, placeholder: "e.g. Smart casual / Work wear", hint: "Optional. Shown first in the list under the buttons: Occasion, Fabric, Fit, Care." })
              : '<div class="notice"><p>To add an <strong>Occasion</strong>, first run <strong>supabase/12_product_details.sql</strong> in Supabase → SQL Editor (see README → Product page details), then reload this page.</p></div>') +
            textarea("pe-fabric", "fabric", "Fabric", src.fabric, "e.g. 100% linen, lightweight and breathable", 3) +
            textarea("pe-care", "care", "Wash &amp; care", src.care, "e.g. Machine wash cold, hang to dry", 3)) +
          section(5, "5 · Model details", "Helps customers choose a size, e.g. “Model is 5′5″ and wears XL”.",
            '<div class="grid-2">' +
              input("pe-model-height", "model_height", "Model height", src.model_height, { max: 20, placeholder: "e.g. 5'5\"" }) +
              '<div class="field"><label for="pe-model-size">Size the model wears</label><select id="pe-model-size" name="model_size">' +
                '<option value="">(not set)</option>' +
                SIZES.map(function (s) { return '<option value="' + s + '"' + (src.model_size === s ? " selected" : "") + ">" + s + (sizeOn(s) ? "" : " (hidden on shop)") + "</option>"; }).join("") +
                (has(src.model_size) && SIZES.indexOf(src.model_size) < 0 ? '<option selected>' + esc(src.model_size) + "</option>" : "") +
              "</select></div>" +
            "</div>") +
          section(6, "6 · Related products", "Optional. “You may also like” on this product’s page, and under the bag, shows 4 other pieces. The ones you pick here come first, in this order. The website chooses the rest: the same category first, then a similar price. Hidden and sold-out pieces are always left out.",
            relatedDb()
              ? '<ol class="rel-list" data-ed-related></ol>' +
                '<div class="field"><label for="pe-related-add">Add a product</label>' +
                  '<div class="rel-add"><select id="pe-related-add" data-rel-pick aria-describedby="pe-related-hint"></select>' +
                  '<button class="btn btn--outline btn--sm" type="button" data-ed="rel-add">' + icon("i-plus") + "Add</button></div>" +
                  '<p class="field__hint" id="pe-related-hint">Up to ' + MAX_RELATED + ": the first 4 that are on the shop and in stock are shown, the others are spares.</p></div>"
              : '<div class="notice"><p>To pick related products, first run <strong>supabase/22_banners_related.sql</strong> in Supabase → SQL Editor (see README → Banners and related products), then reload this page. Until then the website chooses them by itself.</p></div>') +
          '<div class="savebar">' +
            '<p class="savebar__state" data-ed-state></p>' +
            '<div class="savebar__actions">' +
              '<button class="btn btn--outline" type="button" data-ed="cancel">Cancel</button>' +
              '<button class="btn btn--solid" type="submit" data-ed="save">Save</button>' +
            "</div>" +
          "</div>" +
        "</form>" +
      "</div>";

    var form = $("[data-ed-form]", panel);
    ed.form = form;
    var startColours = isNew
      ? [{ id: "", name: "", hex: "", photos: [], sizes: shopSizes(), stock: {} }]
      : productColours(src);
    if (!multiOk) startColours = startColours.slice(0, 1);
    startColours.forEach(function (c) { addColourCard(c, !isNew && has(c.id)); });
    renderColourTools();
    renderMeasurements();
    renderWaitBox();
    renderRelated();
    ed.snapshot = snapshotOf(ed.costSaved);
    refreshEditorHead();
    refreshEditorState();
    window.scrollTo(0, 0);
    $("[data-ed-title]", panel).focus({ preventScroll: true });
  }

  /* ---------- related products: the picked ones, in order, and a list to add from ---------- */
  var MAX_RELATED = 8;
  function productById(id) { return (data.products || []).filter(function (p) { return p.id === id; })[0] || null; }
  /* why customers won't see a picked piece at the moment ("" = they do) */
  function relatedNote(p) {
    return !isLive(p) ? "hidden from the shop" : !productColours(p).some(function (c) { return (c.sizes || []).some(sizeOn); }) ? "sold out" : "";
  }
  function renderRelated(focusSel) {
    var ed = productEd, ol = ed && ed.form && $("[data-ed-related]", ed.form);
    if (!ol) return;
    ed.related = ed.related.filter(productById);            // deleted in another tab meanwhile
    var n = ed.related.length;
    if (n) ol.removeAttribute("data-empty"); else ol.setAttribute("data-empty", "None picked: the website chooses all four.");
    ol.innerHTML = ed.related.map(function (id, i) {
      var p = productById(id), note = relatedNote(p), ph = productPhotos(p)[0], url = ph ? photoUrl(ph.small || ph.src) : "";
      return '<li class="rel-item" data-rel="' + esc(id) + '">' +
        '<span class="rel-item__photo">' + (url ? '<img src="' + esc(url) + '" alt="" loading="lazy" decoding="async">' : "") + "</span>" +
        '<span class="rel-item__name">' + esc(p.name) + (note ? ' <span class="rel-item__note">(' + note + ", so it’s skipped for now)</span>" : "") + "</span>" +
        '<span class="rel-item__tools">' +
          '<button class="mini-btn mini-btn--icon" type="button" data-ed="rel-up"' + (i === 0 ? " disabled" : "") + ' aria-label="' + esc("Move " + p.name + " earlier") + '">' + icon("i-up") + "</button>" +
          '<button class="mini-btn mini-btn--icon" type="button" data-ed="rel-down"' + (i === n - 1 ? " disabled" : "") + ' aria-label="' + esc("Move " + p.name + " later") + '">' + icon("i-down") + "</button>" +
          '<button class="mini-btn mini-btn--danger" type="button" data-ed="rel-remove" aria-label="' + esc("Remove " + p.name) + '">Remove</button>' +
        "</span></li>";
    }).join("");
    var left = data.products.filter(function (p) { return p.id !== ed.id && ed.related.indexOf(p.id) < 0; })
      .sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
    var pick = $("[data-rel-pick]", ed.form), full = n >= MAX_RELATED;
    pick.innerHTML = '<option value="">' + (full ? "That’s the most you can pick (" + MAX_RELATED + ")" : left.length ? "Choose a product…" : "No other products") + "</option>" +
      (full ? "" : left.map(function (p) { var note = relatedNote(p); return '<option value="' + esc(p.id) + '">' + esc(p.name + " · " + p.category + (note ? " (" + note + ")" : "")) + "</option>"; }).join(""));
    pick.disabled = full || !left.length;
    $("[data-ed=rel-add]", ed.form).disabled = pick.disabled;
    if (focusSel) { var el = $(focusSel, ed.form); if (!el || el.disabled) el = pick.disabled ? $("[data-ed=rel-remove]", ol) : pick; if (el) el.focus(); }
  }

  /* ---------- colour cards (each colour: name, swatch, photos, sizes) ----------
     The cards stay in the page while editing (moving one moves its box), so
     photos being uploaded and typing aren't lost. */
  var colourKey = 0;
  function colourLabel(c) {
    var name = c.el ? $("[data-c-name]", c.el).value.trim() : c.name;
    return has(name) ? name : "colour " + (productEd.colours.indexOf(c) + 1);
  }
  function addColourCard(src, saved) {
    var ed = productEd, multiOk = colourDb(), key = "c" + (++colourKey);
    var hex = normHex(src.hex) || "";
    var c = {
      key: key, id: src.id || "", saved: !!saved,
      sizes: (src.sizes || []).slice(), stock: clone(src.stock || {}),
      // a saved swatch (or a new colour) keeps what's typed; an empty one follows the name
      hexTouched: has(hex)
    };
    if (!has(hex) && !saved && has(src.name)) hex = guessHex(src.name);
    var el = document.createElement("section");
    el.className = "ccard";
    el.setAttribute("data-ckey", key);
    el.setAttribute("aria-labelledby", "cc-" + key + "-title");
    el.innerHTML =
      '<div class="ccard__head">' +
        '<h3 class="ccard__title" id="cc-' + key + '-title"><span data-c-dot>' + cdot(hex) + '</span><span data-c-title></span></h3>' +
        (multiOk ? '<div class="ccard__tools">' +
          '<button class="mini-btn mini-btn--icon" type="button" data-ed="cup">' + icon("i-up") + "</button>" +
          '<button class="mini-btn mini-btn--icon" type="button" data-ed="cdown">' + icon("i-down") + "</button>" +
          '<button class="mini-btn mini-btn--danger" type="button" data-ed="cremove">Remove</button>' +
        "</div>" : "") +
      "</div>" +
      '<div class="grid-2">' +
        '<div class="field"><label for="pc-' + key + '-name">' + (multiOk ? "Colour name" : "Colour") + ' <span class="field__req" aria-hidden="true">*</span></label>' +
          '<input id="pc-' + key + '-name" type="text" maxlength="60" data-c-name value="' + esc(src.name || "") + '" placeholder="e.g. Olive" aria-describedby="pc-' + key + '-name-err" autocomplete="off">' +
          '<p class="field__error" id="pc-' + key + '-name-err"></p>' +
          (multiOk ? "" : '<p class="field__hint">Same style in two colours? Add it twice (Duplicate makes this quick).</p>') +
        "</div>" +
        (multiOk ? '<div class="field"><label for="pc-' + key + '-hex">Swatch</label>' +
          '<div class="hex-input">' +
            '<input type="color" data-c-pick value="' + esc(hex || "#FFFFFF") + '" aria-label="Choose the swatch colour">' +
            '<input id="pc-' + key + '-hex" type="text" maxlength="7" data-c-hex value="' + esc(hex) + '" placeholder="#6B6B3A" aria-describedby="pc-' + key + '-hex-err pc-' + key + '-hex-hint" autocomplete="off" spellcheck="false">' +
          "</div>" +
          '<p class="field__error" id="pc-' + key + '-hex-err"></p>' +
          '<p class="field__hint" id="pc-' + key + '-hex-hint">The round dot customers tap. Filled in from the name for common colours; pick one to match the fabric. Empty = a plain ring.</p>' +
        "</div>" : "") +
      "</div>" +
      '<div class="field"><span class="field__label" data-c-photos-label></span></div>' +
      '<div data-c-photos></div>' +
      '<div class="field"><span class="field__label" data-c-sizes-label></span></div>' +
      '<div class="size-toggles" role="group" data-c-sizes></div>';
    c.el = el;
    $("[data-ed-colours]", ed.form).appendChild(el);
    ed.colours.push(c);
    c.photos = new PhotoList({
      root: $("[data-c-photos]", el),
      items: src.photos || [],
      folder: function () { return "products/" + ed.id; },
      owner: ed, main: true, max: MAX_COLOUR_PHOTOS,
      altPlaceholder: "e.g. " + (ed.form.name.value.trim() || "The Wrap Midi") + " in " + (has(src.name) ? src.name.toLowerCase() : "olive") + ", back view",
      onChange: function () { refreshEditorState(); }
    });
    renderColourSizes(c);
    return c;
  }
  /* the titles, labels and buttons that mention a colour's name or place */
  function renderColourTools() {
    var ed = productEd, n = ed.colours.length, multi = n > 1;
    ed.colours.forEach(function (c, i) {
      var label = colourLabel(c), el = c.el;
      $("[data-c-title]", el).textContent = colourDb()
        ? (multi ? "Colour " + (i + 1) + (i === 0 ? " · main" : "") + ": " : "Colour: ") + (has($("[data-c-name]", el).value.trim()) ? label : "not named yet")
        : "Colour";
      $("[data-c-photos-label]", el).textContent = multi ? "Photos of " + label : "Photos";
      $("[data-c-sizes-label]", el).textContent = multi ? "Sizes in " + label : "Sizes";
      $("[data-c-sizes]", el).setAttribute("aria-label", "Sizes in stock" + (multi ? " in " + label : ""));
      var up = $('[data-ed="cup"]', el), down = $('[data-ed="cdown"]', el), rm = $('[data-ed="cremove"]', el);
      if (up) { up.disabled = i === 0; up.setAttribute("aria-label", "Move " + label + " earlier"); }
      if (down) { down.disabled = i === n - 1; down.setAttribute("aria-label", "Move " + label + " later"); }
      if (rm) { rm.hidden = !multi; rm.setAttribute("aria-label", "Remove " + label); }
      $$(".ccard__tools", el).forEach(function (t) { t.hidden = !multi; });
    });
    var add = $('[data-ed="cadd"]', ed.form), hint = $("[data-cadd-hint]", ed.form);
    if (add) add.disabled = n >= MAX_COLOURS;
    if (hint) hint.textContent = n >= MAX_COLOURS ? "That’s the most colours one product can have (" + MAX_COLOURS + ")." :
      n === 1 ? "Same style in another colour? Add it here: customers pick the colour on one product page." : "";
  }
  function colourOfEl(el) {
    var card = el && el.closest && el.closest("[data-ckey]");
    if (!card || !productEd) return null;
    var key = card.getAttribute("data-ckey");
    return productEd.colours.filter(function (c) { return c.key === key; })[0] || null;
  }
  function setSwatch(c, hex) {
    $("[data-c-dot]", c.el).innerHTML = cdot(hex);
    var pick = $("[data-c-pick]", c.el);
    if (pick && hex) pick.value = hex.toLowerCase();
  }

  /* true once supabase/04_cart_checkout_orders.sql has added stock counts */
  function stockColumn() {
    return data.products.some(function (p) { return Object.prototype.hasOwnProperty.call(p, "stock"); }) || checkoutSettings();
  }
  function renderColourSizes(c) {
    var box = $("[data-c-sizes]", c.el), counts = stockColumn();
    box.innerHTML = SIZES.map(function (s) {
      var on = c.sizes.indexOf(s) >= 0, n = typeof c.stock[s] === "number" ? String(c.stock[s]) : "";
      var id = "pe-stock-" + c.key + "-" + s;
      var toggle = '<label class="size-toggle' + (on ? "" : " is-out") + (sizeOn(s) ? "" : " is-hidden") + '">' +
        '<span><span class="size-toggle__size">' + s + '</span><span class="size-toggle__state">' + (on ? "In stock" : "Sold out") + "</span>" + hiddenTag(s) + "</span>" +
        '<span class="switch switch--bare"><input type="checkbox" data-size="' + s + '"' + (on ? " checked" : "") + ' aria-label="Size ' + s + ' in stock' + (sizeOn(s) ? "" : " (hidden on shop)") + '"></span>' +
      "</label>";
      if (!counts) return toggle;
      return '<div class="size-cell">' + toggle +
        '<div class="size-count"><label for="' + id + '">How many</label>' +
          '<input id="' + id + '" type="text" inputmode="numeric" maxlength="4" data-stock="' + s + '" value="' + esc(n) + '" placeholder="Not counted" aria-describedby="' + id + '-err">' +
          '<p class="field__error" id="' + id + '-err"></p></div>' +
      "</div>";
    }).join("");
  }
  function setSizeOn(c, s, on) {
    var input = $('[data-size="' + s + '"]', c.el);
    if (on) { if (c.sizes.indexOf(s) < 0) c.sizes.push(s); }
    else c.sizes = c.sizes.filter(function (x) { return x !== s; });
    if (!input) return;
    input.checked = on;
    var lab = input.closest(".size-toggle");
    lab.classList.toggle("is-out", !on);
    $(".size-toggle__state", lab).textContent = on ? "In stock" : "Sold out";
  }
  function photosBusy(ed) {
    return (ed.colours || []).reduce(function (n, c) { return n + (c.photos ? c.photos.busy : 0); }, 0);
  }
  /* the colours as the database stores them. New colours get an id made from
     their name; a saved colour keeps its id when renamed, so links, bags and
     wishlists that point to it still work. */
  function collectColours() {
    var ed = productEd, taken = {};
    ed.colours.forEach(function (c) { if (c.saved && c.id) taken[c.id] = true; });
    return ed.colours.map(function (c) {
      var name = $("[data-c-name]", c.el).value.trim().replace(/\s+/g, " ");
      var hexBox = $("[data-c-hex]", c.el), hexRaw = hexBox ? hexBox.value.trim() : "";
      var id = c.saved && c.id ? c.id : null;
      if (!id) {
        var base = colourSlug(name), n = 2;
        id = base;
        while (taken[id]) id = base.slice(0, 37).replace(/-+$/, "") + "-" + n++;
        taken[id] = true;
      }
      var hex = normHex(hexRaw);
      return {
        id: id, name: name,
        hex: hex === null ? hexRaw : hex,
        photos: c.photos.value(),
        sizes: SIZES.filter(function (s) { return c.sizes.indexOf(s) >= 0; }),
        stock: readStock(c)
      };
    });
  }

  function readMeasurements() {
    var ed = productEd;
    $$("[data-mrow]").forEach(function (tr, i) {
      var m = ed.measurements[i];
      if (!m) return;
      m.name = $("[data-mname]", tr).value;
      $$("[data-msize]", tr).forEach(function (inp) { m[inp.getAttribute("data-msize")] = inp.value; });
    });
  }
  function renderMeasurements(focusSel) {
    var ed = productEd, box = $("[data-ed-measure]");
    if (!ed.measurements.length) {
      box.innerHTML = '<p class="field__hint">No measurements yet. The website shows “Measurements coming soon”.</p>';
      return;
    }
    box.innerHTML = '<div class="mtable-box"><table class="mtable"><thead><tr><th scope="col">Measurement</th>' +
      SIZES.map(function (s) { return '<th scope="col"' + (sizeOn(s) ? "" : ' class="is-hidden" title="Hidden on shop"') + ">" + s + (sizeOn(s) ? "" : '<span class="visually-hidden"> (hidden on shop)</span>') + "</th>"; }).join("") +
      '<th scope="col"><span class="visually-hidden">Remove</span></th></tr></thead><tbody>' +
      ed.measurements.map(function (m, i) {
        var label = has(m.name) ? m.name : "Row " + (i + 1);
        return '<tr data-mrow="' + i + '"><td><input class="mtable__name" type="text" maxlength="40" data-mname value="' + esc(m.name) + '" placeholder="e.g. Bust" aria-label="Measurement name, row ' + (i + 1) + '"></td>' +
          SIZES.map(function (s) {
            return '<td data-label="' + s + '"><input type="text" inputmode="decimal" maxlength="12" data-msize="' + s + '" value="' + esc(m[s] == null ? "" : m[s]) + '" aria-label="' + esc(label) + ", size " + s + ', inches"></td>';
          }).join("") +
          '<td><button class="mini-btn mini-btn--icon mini-btn--danger" type="button" data-ed="mremove" data-i="' + i + '" aria-label="Remove ' + esc(label) + '">' + icon("i-close") + "</button></td></tr>";
      }).join("") + "</tbody></table></div>";
    if (focusSel) { var el = $(focusSel, box); if (el) el.focus(); }
  }

  function collectProduct() {
    var ed = productEd, f = ed.form;
    readMeasurements();
    var price = f.price.value.replace(/[\s,]/g, "").replace(/^(rs\.?|lkr)/i, "");
    var cols = collectColours();
    var d = {
      name: f.name.value.trim(),
      category: f.category.value,
      price: price === "" ? null : (/^\d+$/.test(price) ? Number(price) : f.price.value.trim()),
      description: f.description.value.trim(),
      published: f.published.checked,
      is_new: f.is_new.checked,
      slug: f.slug.value.trim(),
      measurements: ed.measurements
        .map(function (m) {
          var o = { name: String(m.name || "").trim() };
          SIZES.forEach(function (s) { o[s] = String(m[s] == null ? "" : m[s]).trim(); });
          return o;
        })
        .filter(function (m) { return m.name || SIZES.some(function (s) { return m[s]; }); }),
      fabric: f.fabric.value.trim(),
      care: f.care.value.trim(),
      model_height: f.model_height.value.trim(),
      model_size: f.model_size.value
    };
    if (f.occasion) d.occasion = f.occasion.value.trim();     // after 12_product_details.sql
    if (relatedDb()) d.related_ids = ed.related.slice();       // after 22
    if (f.publish_at) d.publish_at = isoFromLkInput(f.publish_at.value);    // after 16 (false = not a time: refused below)
    if (discountsDb() && f.sale_price) {
      var sale = f.sale_price.value.replace(/[\s,]/g, "").replace(/^(rs\.?|lkr)/i, "");
      d.sale_price = sale === "" ? null : (/^\d+$/.test(sale) ? Number(sale) : f.sale_price.value.trim());
      d.sale_starts = f.sale_starts.value || null;
      d.sale_ends = f.sale_ends.value || null;
    }
    if (colourDb()) {
      // the database fills in the old colour, photos, sizes and stock columns from these
      d.colours = cols.map(function (c) { if (!c.stock) c.stock = {}; return c; });
      d.fit = f.fit ? f.fit.value.trim() : "";
      d.product_code = f.product_code ? f.product_code.value.trim() : "";
    } else {
      d.colour = cols[0].name;
      d.photos = cols[0].photos;
      d.sizes = cols[0].sizes;
      d.stock = cols[0].stock;
    }
    return d;
  }

  /* one colour's "How many" boxes → {"XL": 3}; empty boxes aren't counted. undefined before 04 is run */
  function readStock(c) {
    var boxes = $$("[data-stock]", c.el);
    if (!boxes.length) return undefined;
    var out = {};
    boxes.forEach(function (i) {
      var v = i.value.replace(/\s/g, "");
      if (v !== "") out[i.getAttribute("data-stock")] = /^\d{1,4}$/.test(v) ? Number(v) : v;
    });
    return out;
  }

  function productDirty() {
    if (!productEd) return false;
    return photosBusy(productEd) > 0 || snapshotOf(costBoxValue()) !== productEd.snapshot;
  }
  function isDirty() {
    return productDirty() || stockDirty() || !!(settingsEd && settingsEd.dirty()) || homeDirty() || categoryDirty() || promoDirty() || giftDirty() || orderDirty();
  }

  function refreshEditorHead() {
    var ed = productEd, panel = $("[data-panel=products]");
    var saved = ed.original;
    $("[data-ed-title]", panel).textContent = ed.isNew ? "New product" : saved.name;
    var a = $("[data-ed-actions]", panel);
    var html = ed.isNew ? "" :
      (isLive(saved) ? '<a class="mini-btn" href="/product/' + encodeURIComponent(saved.slug) + '" target="_blank" rel="noopener">View on shop</a>' : "") +
      '<button class="mini-btn" type="button" data-ed="duplicate">Duplicate</button>' +
      '<button class="mini-btn mini-btn--danger" type="button" data-ed="delete">Delete</button>';
    if (a.innerHTML !== html) a.innerHTML = html;    // redraw only when it changes (keeps keyboard focus)
    var warn = $("[data-slug-warn]", panel);
    if (warn) {
      var changed = saved && saved.published && ed.form.slug.value.trim() !== saved.slug;
      warn.textContent = !changed ? ""
        : data.oldSlugs ? "The old address keeps working: it sends people on to the new one."
        : "Careful: links people already shared to this product will stop working (run supabase/13_clean_product_urls.sql to keep them working).";
    }
    var prev = $("[data-slug-preview]", panel);
    if (prev) {
      var sv = ed.form.slug.value.trim();
      prev.innerHTML = sv ? "Link: <strong>curvanaco.lk/product/" + esc(sv) + "</strong>." : "";
    }
  }
  /* under the sale boxes: what customers will see */
  function refreshSaleNote() {
    var ed = productEd, el = ed && ed.form && $("[data-sale-note]", ed.form);
    if (!el) return;
    var f = ed.form, num = function (v) { v = v.replace(/[\s,]/g, "").replace(/^(rs\.?|lkr)/i, ""); return /^\d+$/.test(v) ? Number(v) : v === "" ? null : NaN; };
    var p = { price: num(f.price.value), sale_price: num(f.sale_price.value), sale_starts: f.sale_starts.value || null, sale_ends: f.sale_ends.value || null };
    var s = saleState(p), text = "";
    if (s) {
      var what = formatPrice(p.sale_price) + " instead of " + formatPrice(p.price) + " (−" + s.pct + "%)";
      text = s.state === "on" ? "On sale now: " + what + (p.sale_ends ? ", until the end of " + dayText(p.sale_ends) + "." : ".")
        : s.state === "soon" ? "Starts on " + dayText(p.sale_starts) + ": " + what + ". Until then the normal price shows."
        : "This sale ended on " + dayText(p.sale_ends) + ". The normal price shows. Clear the sale price to remove it.";
    }
    el.textContent = text;
    el.hidden = !text;
  }
  /* the editor as it is now, to tell whether anything changed (the cost price is saved apart) */
  function snapshotOf(cost) { return JSON.stringify(collectProduct()) + "|" + cost; }
  function costBoxValue() {
    var f = productEd && productEd.form;
    return f && f.cost ? f.cost.value.replace(/[\s,]/g, "").replace(/^(rs\.?|lkr)/i, "") : (productEd ? productEd.costSaved : "");
  }
  /* under "Publish at": what will happen */
  function refreshLaunchNote() {
    var ed = productEd, el = ed && ed.form && $("[data-launch-note]", ed.form);
    if (!el) return;
    var f = ed.form, iso = isoFromLkInput(f.publish_at.value), text = "";
    if (iso) {
      var later = Date.parse(iso) > Date.now();
      text = !later ? "This time has passed, so it doesn’t hold anything back."
        : f.published.checked ? "Scheduled: it appears on the shop on " + launchText(iso, true) + ". Until then customers can’t see it."
        : "“On the shop” is off, so it won’t appear at that time. Switch it on to schedule the launch.";
    }
    el.textContent = text;
    el.classList.toggle("is-warning", !!iso && Date.parse(iso) > Date.now() && !f.published.checked);
    el.hidden = !text;
  }
  /* beside the cost price: profit on one piece, at today's price (the sale price during a sale) */
  function refreshProfitNote() {
    var ed = productEd, el = ed && ed.form && $("[data-profit-note]", ed.form);
    if (!el) return;
    var f = ed.form, num = function (v) { v = String(v || "").replace(/[\s,]/g, "").replace(/^(rs\.?|lkr)/i, ""); return /^\d+$/.test(v) ? Number(v) : null; };
    var p = { price: num(f.price.value), sale_price: f.sale_price ? num(f.sale_price.value) : null,
      sale_starts: f.sale_starts ? f.sale_starts.value || null : null, sale_ends: f.sale_ends ? f.sale_ends.value || null : null };
    var price = priceToday(p), pr = profitOf(price, num(costBoxValue())), s = saleState(p);
    el.innerHTML = !pr ? (num(costBoxValue()) == null ? "Type the cost price to see the profit on each piece." : "The profit shows once the piece has a price.")
      : '<span class="profit-note__num' + (pr.profit < 0 ? " is-loss" : "") + '">' + (pr.profit < 0 ? "Loss " : "Profit ") + esc(signedLkr(Math.abs(pr.profit))) + "</span> on each piece · " +
        pr.pct + "% margin" + (s && s.state === "on" ? " (at the sale price, " + esc(formatPrice(price)) + ")" : "");
  }
  /* "4 people are waiting for XL (Olive)" at the top of the colours */
  function renderWaitBox() {
    var ed = productEd, box = ed && ed.form && $("[data-ed-waits]", ed.form);
    if (!box) return;
    var groups = ed.isNew ? [] : waitGroups(ed.id), n = groups.reduce(function (a, g) { return a + g.n; }, 0);
    box.hidden = !groups.length;
    if (!groups.length) { box.innerHTML = ""; return; }
    var focusBtn = box.contains(document.activeElement);
    box.innerHTML = '<p class="waitbox__title">' + icon("i-bell") + "Waiting for restock (" + plural(n, "request") + ")</p>" +
      '<ul class="waitbox__list">' + groups.map(function (g) { return "<li>" + esc(waitSentence(g)) + "</li>"; }).join("") + "</ul>" +
      '<p class="waitbox__foot">Switch the size back on (or type a stock count) when it’s back. Emails to them can be added later; for now export the list. ' +
        '<button class="mini-btn" type="button" data-ed="waits-csv">' + icon("i-download") + "Export CSV</button></p>";
    if (focusBtn) $("[data-ed=waits-csv]", box).focus();
  }
  var stateTimer = 0;
  function refreshEditorState() {
    if (stateTimer) return;
    stateTimer = requestAnimationFrame(function () {
      stateTimer = 0;
      var ed = productEd;
      if (!ed || !ed.form) return;
      var el = $("[data-ed-state]");
      if (!el) return;
      var dirty = productDirty();
      el.classList.toggle("is-dirty", dirty);
      el.textContent = photosBusy(ed) ? "Photos are still uploading…" :
        dirty ? "You have unsaved changes." :
        ed.isNew ? "Not saved yet." :
        scheduled(ed.original) ? "All changes saved. Scheduled: it appears on " + launchText(ed.original.publish_at) + "." :
        ed.original.published ? "All changes saved. This product is on the shop." : "All changes saved. Hidden from the shop.";
      refreshEditorHead();
      refreshSaleNote();
      refreshLaunchNote();
      refreshProfitNote();
    });
  }

  /* editor events */
  productsPanel.addEventListener("input", function (e) {
    var ed = productEd;
    if (!ed || !ed.form || !ed.form.contains(e.target)) return;
    var n = e.target.name, c = colourOfEl(e.target);
    if (n === "slug") ed.slugTouched = true;
    if (c && e.target.matches("[data-c-name]")) {
      // the swatch follows the name ("Olive" → olive green) until one is chosen
      if (!c.hexTouched && colourDb()) {
        var g = guessHex(e.target.value);
        $("[data-c-hex]", c.el).value = g;
        setSwatch(c, g);
      }
      renderColourTools();
    }
    if (c && e.target.matches("[data-c-hex]")) {
      c.hexTouched = has(e.target.value);
      var hx = normHex(e.target.value);
      if (hx !== null) setSwatch(c, hx);
    }
    if (c && e.target.matches("[data-c-pick]")) {
      c.hexTouched = true;
      var box = $("[data-c-hex]", c.el);
      box.value = e.target.value.toUpperCase();
      clearFieldError(box);
      setSwatch(c, box.value);
    }
    if (n === "name" && !ed.slugTouched) {
      // the web address follows the name until you change it yourself (-2 if it's taken)
      ed.form.slug.value = uniqueSlug(productSlug(ed.form.name.value), ed.id);
    }
    if (e.target.getAttribute("aria-invalid") === "true") clearFieldError(e.target);
    refreshEditorState();
  });
  productsPanel.addEventListener("change", function (e) {
    var ed = productEd;
    if (!ed || !ed.form) return;
    var c = colourOfEl(e.target);
    if (!c) { refreshEditorState(); return; }
    var s = e.target.getAttribute("data-size");
    if (s) setSizeOn(c, s, e.target.checked);
    var st = e.target.getAttribute("data-stock");
    if (st) {
      // a count of 0 means sold out; typing more switches the size back on
      var v = e.target.value.replace(/\s/g, "");
      if (v === "0") setSizeOn(c, st, false);
      else if (/^[1-9]\d{0,3}$/.test(v)) setSizeOn(c, st, true);
    }
    if (e.target.matches("[data-c-hex]")) {
      var hx = normHex(e.target.value);
      if (hx) e.target.value = hx;          // tidy "6b6b3a" → "#6B6B3A"
    }
    refreshEditorState();
  });
  productsPanel.addEventListener("click", async function (e) {
    var ed = productEd;
    var b = e.target.closest("[data-ed]");
    if (!ed || !b) return;
    var act = b.getAttribute("data-ed");
    if (act === "back" || act === "cancel") { closeProduct(); return; }
    if (act === "clear-launch") {
      ed.form.publish_at.value = "";
      clearFieldError(ed.form.publish_at);
      ed.form.publish_at.focus();
      refreshEditorState();
      return;
    }
    if (act === "waits-csv") { downloadWaits(ed.id); return; }
    if (act === "rel-add") {
      var pick = $("[data-rel-pick]", ed.form);
      if (!pick.value) { pick.focus(); toast("Choose a product in the list first.", "error"); return; }
      if (ed.related.length < MAX_RELATED && ed.related.indexOf(pick.value) < 0) ed.related.push(pick.value);
      renderRelated("[data-rel-pick]");
      refreshEditorState();
      return;
    }
    if (act === "rel-up" || act === "rel-down" || act === "rel-remove") {
      var rid = b.closest("[data-rel]").getAttribute("data-rel"), ri = ed.related.indexOf(rid);
      ed.related.splice(ri, 1);
      if (act !== "rel-remove") ed.related.splice(act === "rel-up" ? ri - 1 : ri + 1, 0, rid);
      var li = '[data-rel="' + (act === "rel-remove" ? ed.related[Math.min(ri, ed.related.length - 1)] : rid) + '"] ';
      renderRelated(li + '[data-ed="' + act + '"]:not(:disabled)' + (act === "rel-remove" ? "" : ", " + li + '[data-ed="' + (act === "rel-up" ? "rel-down" : "rel-up") + '"]'));
      refreshEditorState();
      return;
    }
    if (act === "cadd") {
      if (ed.colours.length >= MAX_COLOURS) return;
      var nc = addColourCard({ id: "", name: "", hex: "", photos: [], sizes: shopSizes(), stock: {} }, false);
      renderColourTools();
      $("[data-c-name]", nc.el).focus();
      refreshEditorState();
      return;
    }
    if (act === "cup" || act === "cdown" || act === "cremove") {
      var c = colourOfEl(b);
      if (!c) return;
      var at = ed.colours.indexOf(c), box = $("[data-ed-colours]", ed.form);
      if (act === "cremove") {
        if (ed.colours.length < 2) return;
        if (c.photos.busy) { toast("Wait for this colour’s photos to finish uploading first.", "error"); return; }
        var count = c.photos.value().length, label = colourLabel(c);
        if (count && !(await confirmBox({
          title: "Remove " + label + "?",
          html: "<p>Its " + plural(count, "photo") + " and sizes go with it when you save. Cancel puts everything back.</p>" +
            (c.saved ? "<p>Bags and wishlists with this colour will show it as no longer available.</p>" : ""),
          plain: "Its photos and sizes go with it when you save.",
          ok: "Remove colour", cancel: "Keep it", danger: true
        }))) return;
        if (productEd !== ed) return;
        ed.colours.splice(at, 1);
        c.el.remove();
        renderColourTools();
        var next = ed.colours[Math.min(at, ed.colours.length - 1)];
        $("[data-c-name]", next.el).focus();
        toast("“" + label + "” removed. Save to make it final, or Cancel to undo.");
        refreshEditorState();
        return;
      }
      var to = act === "cup" ? at - 1 : at + 1;
      if (to < 0 || to >= ed.colours.length) return;
      ed.colours.splice(to, 0, ed.colours.splice(at, 1)[0]);
      ed.colours.forEach(function (x) { box.appendChild(x.el); });      // moves the boxes, keeps what's in them
      renderColourTools();
      var again = $('[data-ed="' + act + '"]', c.el);
      if (again && !again.disabled) again.focus();
      else { var other = $('[data-ed="' + (act === "cup" ? "cdown" : "cup") + '"]', c.el); if (other) other.focus(); }
      refreshEditorState();
      return;
    }
    if (act === "madd") {
      readMeasurements();
      var m = { name: "" }; SIZES.forEach(function (s2) { m[s2] = ""; });
      ed.measurements.push(m);
      renderMeasurements('[data-mrow="' + (ed.measurements.length - 1) + '"] [data-mname]');
      refreshEditorState();
      return;
    }
    if (act === "mremove") {
      readMeasurements();
      var i = Number(b.getAttribute("data-i"));
      ed.measurements.splice(i, 1);
      var nextI = Math.min(i, ed.measurements.length - 1);
      renderMeasurements(nextI >= 0 ? '[data-mrow="' + nextI + '"] [data-ed="mremove"]' : null);
      if (nextI < 0) $("[data-ed=madd]").focus();
      refreshEditorState();
      return;
    }
    if (act === "duplicate") {
      if (productDirty()) { toast("Save or cancel your changes first, then duplicate.", "error"); return; }
      var orig = findProduct(ed.id) || ed.original;
      ed.closed = true; productEd = null;
      await duplicateProduct(orig);
      if (!productEd) renderProductList();
      return;
    }
    if (act === "delete") {
      var p = findProduct(ed.id);
      if (!p) { closeProduct(true); return; }
      if (await deleteProduct(p)) {
        await discardUploads(ed);
        ed.closed = true; productEd = null;
        renderProductList("[data-list-title]");
      }
    }
  });
  productsPanel.addEventListener("submit", function (e) {
    if (!productEd || e.target !== productEd.form) return;
    e.preventDefault();
    saveProduct();
  });

  async function discardUploads(ed) {
    var keep = new Set();
    photoPaths(productPhotos(ed.original)).forEach(function (p) { keep.add(p); });
    var gone = Array.from(ed.uploads).filter(function (p) { return !keep.has(p); });
    ed.uploads.clear();
    if (gone.length) await removeFiles(gone, true);
  }

  async function closeProduct(force) {
    var ed = productEd;
    if (!ed) return;
    if (!force && productDirty() && !(await confirmDiscard())) return;
    ed.closed = true;
    productEd = null;
    discardUploads(ed);
    renderProductList(ed.isNew ? "[data-act=new]" : '[data-id="' + ed.id + '"] .prow__name');
  }

  function setFieldError(el, text) {
    el.setAttribute("aria-invalid", "true");
    var err = document.getElementById(el.id + "-err");
    if (err) err.textContent = text;
  }
  function clearFieldError(el) {
    el.removeAttribute("aria-invalid");
    var err = document.getElementById(el.id + "-err");
    if (err) err.textContent = "";
  }

  function validateProduct(d) {
    var ed = productEd, f = ed.form, bad = [];
    $$("[aria-invalid]", f).forEach(clearFieldError);
    if (!d.name) bad.push([f.name, "Type a name for the product."]);
    // each colour: a name (different from the others), a swatch code if typed, whole-number counts
    var cols = d.colours || [{ name: d.colour, hex: "", stock: d.stock }], seenNames = {};
    cols.forEach(function (c, i) {
      var el = ed.colours[i].el, nameBox = $("[data-c-name]", el), key = ed.colours[i].key;
      var low = c.name.toLowerCase();
      if (!c.name) bad.push([nameBox, cols.length > 1 ? "Type a name for this colour, e.g. Olive." : "Type the colour, e.g. Olive."]);
      else if (seenNames[low]) bad.push([nameBox, "Two colours can’t have the same name. Change one a little, e.g. “Olive stripe”."]);
      seenNames[low] = true;
      if (has(c.hex) && !/^#[0-9A-F]{6}$/.test(c.hex)) bad.push([$("[data-c-hex]", el), "A colour code like #6B6B3A (or use the colour picker). Leave it empty for no swatch."]);
      if (c.stock) Object.keys(c.stock).forEach(function (s) {
        if (typeof c.stock[s] !== "number") bad.push([document.getElementById("pe-stock-" + key + "-" + s), "A whole number, e.g. 3. Leave it empty to not count this size."]);
      });
    });
    if (d.price !== null && typeof d.price !== "number") bad.push([f.price, "Numbers only, e.g. 4950. Leave it empty for “Price on request”."]);
    if ("sale_price" in d) {
      var sp = d.sale_price;
      if (sp === null) {
        if (d.sale_starts || d.sale_ends) bad.push([f.sale_price, "Type the sale price, or clear the dates."]);
      }
      else if (typeof sp !== "number") bad.push([f.sale_price, "Numbers only, e.g. 3950. Leave it empty for no sale."]);
      else if (typeof d.price !== "number") bad.push([f.sale_price, "A sale needs the normal price too. Type the price above first."]);
      else if (sp < 1) bad.push([f.sale_price, "At least LKR 1. Leave it empty for no sale."]);
      else if (sp >= d.price) bad.push([f.sale_price, "The sale price must be lower than the price (" + formatPrice(d.price) + ")."]);
      if (d.sale_starts && d.sale_ends && d.sale_ends < d.sale_starts) bad.push([f.sale_ends, "The last day can’t be before the first day."]);
    }
    if (d.publish_at === false) bad.push([f.publish_at, "Choose a day and a time, or click “No launch time”."]);
    if (f.cost && has(costBoxValue()) && !/^\d{1,9}$/.test(costBoxValue())) bad.push([f.cost, "Numbers only, e.g. 2500. Leave it empty if you don’t know it."]);
    if (!d.slug) bad.push([f.slug, "Type a web address, e.g. wrap-midi."]);
    else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(d.slug)) bad.push([f.slug, "Use only lowercase letters, numbers and single dashes, e.g. wrap-midi-olive."]);
    else if (data.products.some(function (p) { return p.slug === d.slug && p.id !== ed.id; })) bad.push([f.slug, "Another product already uses this web address. Change it a little, e.g. add the colour."]);
    else if (data.oldSlugs && data.oldSlugs[d.slug] && data.oldSlugs[d.slug] !== ed.id) {
      var was = data.products.filter(function (p) { return p.id === data.oldSlugs[d.slug]; })[0];
      bad.push([f.slug, "This was the address of “" + (was ? was.name : "another product") + "” before, and links people shared still go there. Choose a different one, e.g. " + uniqueSlug(d.slug, ed.id) + "."]);
    }
    bad = bad.filter(function (x) { return x[0]; });
    bad.forEach(function (x) { setFieldError(x[0], x[1]); });
    var unnamed = d.measurements.some(function (m) { return !m.name; });
    if (!bad.length && unnamed) {
      toast("Give each measurement a name (e.g. Bust), or remove the empty row.", "error");
      var first = $$("[data-mname]").filter(function (i) { return !i.value.trim(); })[0];
      if (first) first.focus();
      return false;
    }
    if (bad.length) {
      bad[0][0].focus();
      toast(bad.length === 1 ? "Not saved yet: " + bad[0][1].charAt(0).toLowerCase() + bad[0][1].slice(1) : "Not saved yet: please fix the " + bad.length + " boxes marked in red.", "error");
      return false;
    }
    return true;
  }

  async function saveProduct() {
    var ed = productEd;
    if (!ed || ed.saving) return;
    if (photosBusy(ed)) { toast("Wait for the photos to finish uploading, then save.", "error"); return; }
    var d = collectProduct();
    if (!validateProduct(d)) return;
    ed.saving = true;
    var btn = $("[data-ed=save]"), done = busyButton(btn, "Saving…");
    var r;
    try {
      if (ed.isNew) {
        d.id = ed.id;
        d.position = nextPosition();
        r = await withSignal(sb.from("products").insert(d).select("*"));
      } else {
        // only save if nobody else changed it since it was opened
        r = await withSignal(sb.from("products").update(d).eq("id", ed.id).eq("updated_at", ed.original.updated_at).select("*"));
        if (!r.error && (!r.data || !r.data.length)) {
          var chk = await withSignal(sb.from("products").select("id, updated_at").eq("id", ed.id).maybeSingle());
          r = { error: { code: "none", message: chk.data
            ? "someone else changed this product while you were editing. Copy anything you need, then go back to the list and open it again"
            : chk.error ? errText(chk.error) : "this product no longer exists (it may have been deleted)" } };
        }
      }
    } catch (err) { r = { error: err }; }
    ed.saving = false;
    done();
    if (productEd !== ed) return;
    if (r.error) {
      if (r.error.code === "23505") {
        setFieldError(ed.form.slug, "Another product already uses this web address. Change it a little.");
        ed.form.slug.focus();
        toast("Not saved: another product already uses this web address.", "error");
      } else {
        toast(r.error.code === "none" ? "Not saved: " + r.error.message + "." : friendly(r.error, "not saved"), "error");
      }
      return;
    }
    var row = r.data[0];
    var before = ed.original;
    // the cost price: in its own table (admins only), after the product exists
    var costMsg = "", cv = costBoxValue();
    if (ed.form.cost && cv !== ed.costSaved) {
      var cr;
      try {
        cr = cv === "" ? await withSignal(sb.from("product_costs").delete().eq("product_id", row.id).select("product_id"))
          : await withSignal(sb.from("product_costs").upsert({ product_id: row.id, cost: Number(cv) }).select("product_id, cost"));
      } catch (err) { cr = { error: err }; }
      if (cr.error || (cv !== "" && (!cr.data || !cr.data.length))) {
        costMsg = " But the cost price wasn’t saved: " + (cr.error ? friendly(cr.error, "not saved") : "the database refused") + ". Try saving again.";
      } else {
        if (cv === "") delete data.costs[row.id]; else data.costs[row.id] = Number(cv);
        ed.costSaved = cv;
      }
    }
    replaceProduct(row);
    sortProducts();
    // photos taken out of this product: delete their files (unless used elsewhere)
    var nowUsed = pathsInUse();
    var gone = new Set();
    photoPaths(productPhotos(before)).forEach(function (p) { if (!nowUsed.has(p)) gone.add(p); });
    ed.uploads.forEach(function (p) { if (!nowUsed.has(p)) gone.add(p); });
    ed.uploads.clear();
    removeFiles(Array.from(gone));
    ed.original = clone(row);
    ed.isNew = false;
    // the colours are saved now: they keep these ids from here on, even if renamed
    if (Array.isArray(row.colours)) {
      ed.colours.forEach(function (c, i) { if (row.colours[i]) { c.id = row.colours[i].id; c.saved = true; } });
    }
    ed.snapshot = snapshotOf(ed.costSaved);
    refreshEditorState();
    toast((scheduled(row) ? "Saved. It appears on the shop on " + launchText(row.publish_at, true) + " (Sri Lanka time)."
      : row.published ? "Saved. The changes are live on the shop." : "Saved. It's hidden from the shop until you switch “On the shop” on.") + costMsg,
      costMsg ? "error" : undefined);
  }

  /* ------------------------------------------------------------------
     SITE SETTINGS
     ------------------------------------------------------------------ */
  var settingsEd = null;
  var settingsPanel = $("[data-panel=settings]");

  function openSettings() {
    var s = data.settings || {};
    if (settingsEd) settingsEd.closed = true;
    var ed = settingsEd = { original: data.settings ? clone(data.settings) : null, uploads: new Set(), closed: false, saving: false, snapshot: "" };
    ed.dirty = function () {
      if (settingsEd !== ed) return false;
      return JSON.stringify(collectSettings()) !== ed.snapshot;
    };
    // a size with no UK size saved yet starts with the usual one (the website
    // shows the same until it's saved); one emptied and saved stays empty
    var guide = SIZES.map(function (size) {
      var row = (Array.isArray(s.size_guide) ? s.size_guide : []).filter(function (g) { return g && g.size === size; })[0] || {};
      var uk = Object.prototype.hasOwnProperty.call(row, "uk") ? String(row.uk == null ? "" : row.uk) : (UK_DEFAULTS[size] || "");
      return { size: size, uk: uk, bust: row.bust || "", waist: row.waist || "", hip: row.hip || "" };
    });
    // after 20 the UK sizes are set in Settings → Sizes, and the range and tagline here
    var sizesList = !!data.sizes, wording = Object.prototype.hasOwnProperty.call(s, "tagline");

    settingsPanel.innerHTML =
      '<div class="panel-head"><div><p class="eyebrow">Shop</p><h1 class="panel-title" tabindex="-1">Site settings</h1></div></div>' +
      (data.settings ? "" : '<div class="notice"><p>There are no settings in the database yet. Fill these in and save to create them.</p></div>') +
      '<form class="eform" data-set-form novalidate autocomplete="off">' +
        section("s0", "Customer accounts", "Lets customers create an account to keep their wishlist and delivery details on every device. Shopping and ordering on WhatsApp always work without one.",
          (accountsColumn()
            ? '<label class="switch"><input type="checkbox" name="customer_accounts"' + (s.customer_accounts ? " checked" : "") + '><span class="switch__text">Customer accounts are on (customers see “Sign in”)</span></label>' +
              '<p class="field__hint">Keep this off until the website can send emails to customers (README → Customer accounts → custom SMTP). While it’s off, the website shows no Sign in or My account, and the heart keeps each customer’s wishlist on their own device. ' +
              "To try accounts yourself while it’s off, open the website with <strong>?accounts=preview</strong> at the end of the address (only your browser sees them).</p>"
            : '<div class="notice"><p>To use this switch, first run <strong>supabase/03_customer_accounts.sql</strong> in Supabase → SQL Editor (see README → Customer accounts), then reload this page. Until then, customer accounts stay off.</p></div>')) +
        section("s1", "Contact", "Every WhatsApp button, and the footer, use these.",
          input("st-whatsapp", "whatsapp", "WhatsApp number", s.whatsapp || "", { required: true, type: "tel", max: 30, inputmode: "tel", placeholder: "070 369 9555",
            hint: "Type it the usual way, e.g. 070 369 9555. If you change it, also tell Pawan: the website keeps a copy of the number for when the database can’t be reached." }) +
          '<div class="grid-2">' +
            input("st-email", "email", "Email address", s.email || "", { type: "email", max: 120, inputmode: "email", placeholder: "hello@curvanaco.lk" }) +
            input("st-instagram", "instagram", "Instagram username", s.instagram || "", { max: 60, placeholder: "curvana.co", hint: "Without the @." }) +
          "</div>" +
          (Object.prototype.hasOwnProperty.call(s, "business_address")
            ? textarea("st-address", "business_address", "Business address", s.business_address || "",
                "Shown to everyone, in the footer of every page and on the Terms and Returns pages. Write it as on your business registration. Empty: no address is shown.", 3).replace('maxlength="4000"', 'maxlength="300"')
            : '<div class="notice"><p>To add your business address, first run <strong>supabase/21_business_address.sql</strong> in Supabase → SQL Editor (see README → Business address), then reload this page.</p></div>')) +
        section("s2", "Delivery &amp; exchanges", "Shown under “Delivery &amp; exchanges” on the size guide page and on every product page. The exchange policy is also on the Returns page. While the delivery time is empty, the size guide says “We confirm it on WhatsApp”; while the charge is empty, it uses the delivery options below.",
          '<div class="grid-2">' +
            input("st-dtime", "delivery_time", "Delivery time", s.delivery_time || "", { max: 120, placeholder: "e.g. 2–4 working days" }) +
            input("st-dcharge", "delivery_charge", "Delivery charge", s.delivery_charge || "", { max: 120, placeholder: "e.g. LKR 400" }) +
          "</div>" +
          textarea("st-exchange", "exchange_policy", "Exchange policy", s.exchange_policy || "", "e.g. Size exchanges within 7 days if unworn, with tags.", 4)) +
        section("s2b", "Checkout", "How customers get their order and how they can pay, on the website’s checkout page.",
          (checkoutSettings()
            ? '<div class="field"><span class="field__label">Delivery options</span>' +
                '<p class="field__hint">Customers choose one. Leave the charge empty to agree it on WhatsApp; type 0 for free. “Free over” makes it free for orders of at least that much. Tick districts to offer an option only there.</p></div>' +
              '<ol class="dlv-list" data-dlv></ol>' +
              '<div><button class="btn btn--outline btn--sm" type="button" data-dlv-act="add">' + icon("i-plus") + "Add delivery option</button></div>" +
              '<div class="field"><span class="field__label">Ways to pay</span>' +
                '<label class="switch"><input type="checkbox" id="st-pay" name="pay_cod"' + (payOn(s, "cod") ? " checked" : "") + '><span class="switch__text">Cash on delivery</span></label>' +
                '<label class="switch"><input type="checkbox" name="pay_bank"' + (payOn(s, "bank") ? " checked" : "") + '><span class="switch__text">Bank transfer</span></label>' +
                '<label class="switch"><input type="checkbox" name="pay_whatsapp"' + (payOn(s, "whatsapp") ? " checked" : "") + '><span class="switch__text">Agree on WhatsApp (decide together when you confirm)</span></label>' +
                '<p class="field__error" id="st-pay-err"></p>' +
                '<p class="field__hint">At least one must be on. Card payments (PayHere) can be added later.</p></div>' +
              textarea("st-bank", "bank_details", "Bank details", s.bank_details || "",
                "Shown only to customers who choose bank transfer, on their order page after ordering. E.g. bank, account name, account number, branch. Empty: the page says you’ll send them on WhatsApp.", 4)
            : '<div class="notice"><p>To let customers order on the website, first run <strong>supabase/04_cart_checkout_orders.sql</strong> in Supabase → SQL Editor (see README → Cart, checkout and orders), then reload this page. Until then the checkout page sends customers to WhatsApp.</p></div>')) +
        section("s1b", "Shop wording", "The words the whole website uses about the shop: in page titles, link previews (WhatsApp, Facebook), the footer, the size guide and emails.",
          (wording
            ? input("st-tagline", "tagline", "Tagline", s.tagline || "", { max: 80, placeholder: "Elegant plus-size fashion",
                hint: "In the home page’s title and link preview, and at the top of every email. Empty: “Elegant plus-size fashion”." }) +
              input("st-range", "size_range_text", "Size range text", s.size_range_text || "", { max: 40, placeholder: "Automatic: " + autoRange(),
                hint: "Leave it empty and the website writes it from the first and last size that are on (Settings → Sizes): now <strong>" + esc(autoRange()) + "</strong>. Type your own to override it, e.g. “S to 4XL”. In <strong>Our story</strong> and hero headlines, write <strong>{sizes}</strong> where it should go." })
            : '<div class="notice"><p>To change these, first run <strong>supabase/20_sizes.sql</strong> in Supabase → SQL Editor (see README → Sizes), then reload this page.</p></div>')) +
        '<div class="notice"><p>The hero slides, category photos and “Our story” are in <strong>Site photos &amp; home page</strong>.</p></div>' +
        section("s5", "Koko instalments", "Adds “or 3 × LKR … with Koko” under the price on every product card (the price divided by 3). Only switch it on once Koko is set up for the shop.",
          (Object.prototype.hasOwnProperty.call(s, "koko_enabled")
            ? '<label class="switch"><input type="checkbox" name="koko_enabled"' + (s.koko_enabled ? " checked" : "") + '><span class="switch__text">Show Koko instalments on product cards</span></label>'
            : '<div class="notice"><p>To use this switch, first run <strong>supabase/06_homepage.sql</strong> in Supabase → SQL Editor, then reload this page.</p></div>')) +
        section("s5b", "Colour note", "A small note with an “i” in front, under the details of every product page and quick view.",
          (Object.prototype.hasOwnProperty.call(s, "colour_note")
            ? textarea("st-colournote", "colour_note", "Note", s.colour_note || "",
                "The same on every product. Leave it empty to hide it. At most 300 characters.", 3).replace('maxlength="4000"', 'maxlength="300"')
            : '<div class="notice"><p>To change the note, first run <strong>supabase/11_colour_note.sql</strong> in Supabase → SQL Editor (see README → Colour note), then reload this page. Until then every product shows: “' + esc(COLOUR_NOTE_DEFAULT) + '”</p></div>')) +
        section("s5c", "Product page ticks", "Up to three short lines with a thin ✓ in front, under the colour note on every product page. Leave a box empty to leave that line out; all empty hides them.",
          (Object.prototype.hasOwnProperty.call(s, "tick_lines")
            ? [0, 1, 2].map(function (i) {
                var v = Array.isArray(s.tick_lines) && s.tick_lines[i] != null ? String(s.tick_lines[i]) : "";
                return input("st-tick" + i, "tick_" + i, "Line " + (i + 1), v, { max: 60, placeholder: i === 0 ? "e.g. Islandwide delivery across Sri Lanka" : "" });
              }).join("")
            : '<div class="notice"><p>To change these, first run <strong>supabase/12_product_details.sql</strong> in Supabase → SQL Editor (see README → Product page details), then reload this page. Until then every product shows: “' +
              TICK_LINES_DEFAULT.map(esc).join("” and “") + "”.</p></div>")) +
        section("s7", "WhatsApp messages", "The ready-made messages behind the WhatsApp buttons on the Overview and on each order, one for each stage. {name} becomes the customer’s first name, {order} the order number, {total} the total and {tracking} the courier and tracking number (when they’re filled in on the order; the Shipped message gets them even without {tracking}). Everyone can read these settings, so never put private details in them.",
          (templatesDb()
            ? WA_TEMPLATES.map(function (t) {
                var saved = s.whatsapp_templates && has(s.whatsapp_templates[t[0]]) ? String(s.whatsapp_templates[t[0]]) : t[2];
                return textarea("st-wa-" + t[0], "wa_" + t[0], t[1], saved, "", 3).replace('maxlength="4000"', 'maxlength="600"');
              }).join("") + '<p class="field__hint">Empty a box to go back to the standard wording.</p>'
            : '<div class="notice"><p>To change these, first run <strong>supabase/14_whatsapp_templates.sql</strong> in Supabase → SQL Editor (see README → Overview), then reload this page. Until then the buttons use the standard wording, e.g. “' + esc(WA_TEMPLATES[3][2]) + '”</p></div>')) +
        section("s6", "Size guide", "The size guide page’s table" + (sizesList ? ": the sizes that are on the shop, in the order set in Settings → Sizes (hidden ones can be filled in ahead). UK sizes are set in Settings → Sizes." : ". UK size: just the number, e.g. 14 (the website adds “UK”).") + " Bust, waist and hip: body measurements in inches, a number or a range, e.g. 42–44; visitors can switch the table to cm (worked out for them, rounded to a whole cm). Empty boxes show “—”. Every product page’s “Size guide” link goes here.",
          '<div class="mtable-box"><table class="mtable"><thead><tr><th scope="col">Size</th><th scope="col">UK size</th><th scope="col">Bust (in)</th><th scope="col">Waist (in)</th><th scope="col">Hip (in)</th></tr></thead><tbody>' +
            guide.map(function (g) {
              return '<tr data-guide="' + g.size + '"' + (sizeOn(g.size) ? "" : ' class="is-hidden"') + '><td class="mtable__size">' + g.size + hiddenTag(g.size, "size-hidden size-hidden--block") + "</td>" +
                (sizesList
                  ? '<td data-label="UK size" class="mtable__uk">' + (has(SIZE_INFO[g.size] && SIZE_INFO[g.size].uk) ? "UK " + esc(SIZE_INFO[g.size].uk) : "—") + "</td>"
                  : '<td data-label="UK size"><input type="text" maxlength="10" data-g="uk" value="' + esc(g.uk) + '" aria-label="Size ' + g.size + ', UK size" placeholder="e.g. ' + (UK_DEFAULTS[g.size] || "14") + '"></td>') +
                ["bust", "waist", "hip"].map(function (k) {
                  return '<td data-label="' + capital(k) + ' (in)"><input type="text" maxlength="20" data-g="' + k + '" value="' + esc(g[k]) + '" aria-label="Size ' + g.size + ", " + k + ' (inches)" placeholder="e.g. 42–44"></td>';
                }).join("") + "</tr>";
            }).join("") +
          "</tbody></table></div>" +
          (sizesList
            ? '<p class="field__hint">To change a UK size, or which sizes are on the shop, go to <button class="text-btn" type="button" data-tab-link="sizes">Settings → Sizes</button>.</p>'
            : '<p class="field__hint">The UK size also shows on the size buttons of every product page and quick view, e.g. “XL (UK 14)”. Leave it empty to show just “XL”.</p>')) +
        '<div class="savebar">' +
          '<p class="savebar__state" data-set-state></p>' +
          '<div class="savebar__actions">' +
            '<button class="btn btn--outline" type="button" data-set="cancel">Undo changes</button>' +
            '<button class="btn btn--solid" type="submit" data-set="save">Save settings</button>' +
          "</div>" +
        "</div>" +
      "</form>";

    ed.form = $("[data-set-form]", settingsPanel);
    if (checkoutSettings()) {
      ed.delivery = (Array.isArray(s.delivery_options) ? s.delivery_options : []).map(function (o) {
        return { key: uuid(), id: o.id, label: o.label || "", fee: o.fee == null ? "" : String(o.fee),
          free_over: o.free_over == null ? "" : String(o.free_over), note: o.note || "", districts: (o.districts || []).slice() };
      });
      renderDelivery();
    }
    ed.snapshot = JSON.stringify(collectSettings());
    refreshSettingsState();
  }

  /* ---------- Checkout settings: delivery options ---------- */
  function checkoutSettings() {
    return !!data.settings && Object.prototype.hasOwnProperty.call(data.settings, "delivery_options");
  }
  function payOn(s, k) { return Array.isArray(s.payment_methods) && s.payment_methods.indexOf(k) >= 0; }
  function districtSummary(list) {
    return !list.length ? "Every district" : list.length <= 3 ? "Only " + list.join(", ") : "Only " + plural(list.length, "district");
  }
  /* the boxes → ed.delivery (before redrawing, so nothing typed is lost) */
  function readDelivery() {
    var ed = settingsEd;
    if (!ed || !ed.delivery) return [];
    $$("[data-dlv-row]", settingsPanel).forEach(function (li) {
      var it = ed.delivery.filter(function (x) { return x.key === li.getAttribute("data-dlv-row"); })[0];
      if (!it) return;
      ["label", "fee", "free_over", "note"].forEach(function (k) { var i = $('[data-dv="' + k + '"]', li); if (i) it[k] = i.value; });
      it.districts = $$("[data-dv-d]:checked", li).map(function (c) { return c.getAttribute("data-dv-d"); });
    });
    return ed.delivery;
  }
  function renderDelivery(focusSel) {
    var ed = settingsEd, box = $("[data-dlv]", settingsPanel);
    if (!ed || !box) return;
    var n = ed.delivery.length;
    box.innerHTML = n ? ed.delivery.map(function (it, i) {
      var k = it.key, title = has(it.label) ? it.label : "Option " + (i + 1);
      function field(name, label, extra) {
        var id = "dv-" + k + "-" + name;
        return '<div class="field"><label for="' + id + '">' + label + "</label>" +
          (extra.prefix ? '<div class="prefix-input"><span class="prefix-input__prefix">' + extra.prefix + "</span>" : "") +
          '<input id="' + id + '" type="text" data-dv="' + name + '" value="' + esc(it[name]) + '" maxlength="' + extra.max + '"' +
            (extra.numeric ? ' inputmode="numeric"' : "") + (extra.placeholder ? ' placeholder="' + esc(extra.placeholder) + '"' : "") +
            ' aria-describedby="' + id + '-err">' +
          (extra.prefix ? "</div>" : "") +
          '<p class="field__error" id="' + id + '-err"></p></div>';
      }
      return '<li class="dlv" data-dlv-row="' + k + '">' +
        '<div class="dlv__head"><h3 class="dlv__title">' + (i + 1) + " · " + esc(title) + "</h3>" +
          '<div class="dlv__tools">' +
            '<button class="mini-btn mini-btn--icon" type="button" data-dlv-act="up" aria-label="Move ' + esc(title) + ' up"' + (i === 0 ? " disabled" : "") + ">" + icon("i-up") + "</button>" +
            '<button class="mini-btn mini-btn--icon" type="button" data-dlv-act="down" aria-label="Move ' + esc(title) + ' down"' + (i === n - 1 ? " disabled" : "") + ">" + icon("i-down") + "</button>" +
            '<button class="mini-btn mini-btn--danger" type="button" data-dlv-act="remove" aria-label="Remove ' + esc(title) + '">Remove</button>' +
          "</div></div>" +
        '<div class="grid-2">' +
          field("label", "Name customers see", { max: 80, placeholder: "e.g. Colombo & suburbs" }) +
          field("note", "Short note (optional)", { max: 200, placeholder: "e.g. 1–2 working days" }) +
        "</div>" +
        '<div class="grid-2">' +
          field("fee", "Charge", { max: 6, numeric: true, prefix: "LKR", placeholder: "Empty: agree on WhatsApp" }) +
          field("free_over", "Free over (optional)", { max: 7, numeric: true, prefix: "LKR", placeholder: "e.g. 15000" }) +
        "</div>" +
        '<details class="dlv__districts"><summary>Where: <span data-dv-sum>' + esc(districtSummary(it.districts)) + "</span></summary>" +
          '<fieldset class="dlv__grid"><legend class="visually-hidden">Districts for ' + esc(title) + "</legend>" +
            DISTRICTS.map(function (d) {
              return '<label class="dlv__d"><input type="checkbox" data-dv-d="' + esc(d) + '"' + (it.districts.indexOf(d) >= 0 ? " checked" : "") + "> " + esc(d) + "</label>";
            }).join("") +
          "</fieldset>" +
          '<p class="field__hint">Tick none to offer it everywhere.</p>' +
        "</details>" +
      "</li>";
    }).join("") : '<li class="field__hint">No delivery options. Add at least one, or customers can’t check out.</li>';
    var add = $("[data-dlv-act=add]", settingsPanel);
    if (add) add.disabled = n >= MAX_DELIVERY_OPTIONS;
    if (focusSel) { var el = $(focusSel, settingsPanel); if (el && !el.disabled) el.focus(); }
  }
  function deliveryValue() {
    var used = {};
    return readDelivery().map(function (it, i) {
      var id = it.id;
      if (!id) {
        // a new option gets a short code made from its name (kept when the name changes later)
        id = (slugify(it.label) || "option").slice(0, 34).replace(/-+$/, "") || "option";
      }
      if (used[id]) { var n = 2; while (used[id + "-" + n]) n++; id = id + "-" + n; }
      used[id] = true;
      function num(v) { v = String(v).replace(/[\s,]/g, "").replace(/^(rs\.?|lkr)/i, ""); return v === "" ? null : /^\d+$/.test(v) ? Number(v) : v; }
      return { id: id, label: it.label.trim(), fee: num(it.fee), free_over: num(it.free_over), note: it.note.trim(), districts: it.districts.slice() };
    });
  }
  settingsPanel.addEventListener("click", function (e) {
    var b = e.target.closest("[data-dlv-act]"), ed = settingsEd;
    if (!b || !ed || !ed.delivery) return;
    var act = b.getAttribute("data-dlv-act");
    readDelivery();
    if (act === "add") {
      if (ed.delivery.length >= MAX_DELIVERY_OPTIONS) return;
      var it = { key: uuid(), id: "", label: "", fee: "", free_over: "", note: "", districts: [] };
      ed.delivery.push(it);
      renderDelivery('[data-dlv-row="' + it.key + '"] [data-dv=label]');
    } else {
      var li = b.closest("[data-dlv-row]"), key = li.getAttribute("data-dlv-row");
      var i = ed.delivery.findIndex(function (x) { return x.key === key; });
      if (i < 0) return;
      if (act === "remove") {
        ed.delivery.splice(i, 1);
        var next = ed.delivery[i] || ed.delivery[i - 1];
        renderDelivery(next ? '[data-dlv-row="' + next.key + '"] [data-dlv-act=remove]' : "[data-dlv-act=add]");
      } else {
        var j = act === "up" ? i - 1 : i + 1;
        if (j < 0 || j >= ed.delivery.length) return;
        ed.delivery.splice(j, 0, ed.delivery.splice(i, 1)[0]);
        renderDelivery('[data-dlv-row="' + key + '"] [data-dlv-act=' + act + "]");
      }
    }
    refreshSettingsState();
  });
  settingsPanel.addEventListener("change", function (e) {
    if (!e.target.matches("[data-dv-d]")) return;
    var li = e.target.closest("[data-dlv-row]");
    var list = $$("[data-dv-d]:checked", li).map(function (c) { return c.getAttribute("data-dv-d"); });
    $("[data-dv-sum]", li).textContent = districtSummary(list);
  });

  /* true once supabase/03_customer_accounts.sql has added the switch to the database */
  function accountsColumn() {
    return !data.settings || Object.prototype.hasOwnProperty.call(data.settings, "customer_accounts");
  }

  function collectSettings() {
    var ed = settingsEd, f = ed.form;
    if (!f) return {};
    var out = {
      whatsapp: f.whatsapp.value.trim(),
      email: f.email.value.trim(),
      instagram: f.instagram.value.trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/[/?#].*$/, ""),
      delivery_time: f.delivery_time.value.trim(),
      delivery_charge: f.delivery_charge.value.trim(),
      exchange_policy: f.exchange_policy.value.trim(),
      size_guide: $$("[data-guide]", f).map(function (tr) {
        var g = { size: tr.getAttribute("data-guide") };
        $$("[data-g]", tr).forEach(function (i) { g[i.getAttribute("data-g")] = i.value.trim(); });
        if (g.uk) g.uk = g.uk.replace(/^uk\s*/i, "");                            // "UK 14" → "14"
        else if (!$("[data-g=uk]", tr)) {                                       // after 20: kept as it was
          var was = ((settingsEd.original && settingsEd.original.size_guide) || []).filter(function (x) { return x && x.size === g.size; })[0];
          if (was && Object.prototype.hasOwnProperty.call(was, "uk")) g.uk = was.uk;
        }
        // "42-44" or "42 to 44" → "42–44"
        ["bust", "waist", "hip"].forEach(function (k) { if (g[k]) g[k] = g[k].replace(/(\d)\s*(?:-|–|—|to)\s*(?=\d)/gi, "$1–"); });
        return g;
      })
    };
    if (f.tagline) { out.tagline = f.tagline.value.trim().replace(/[<>{}]/g, ""); out.size_range_text = f.size_range_text.value.trim().replace(/[<>{}]/g, ""); }
    if (f.business_address) out.business_address = f.business_address.value.trim();
    if (f.customer_accounts) out.customer_accounts = f.customer_accounts.checked;
    if (f.koko_enabled) out.koko_enabled = f.koko_enabled.checked;
    if (f.colour_note) out.colour_note = f.colour_note.value.trim();
    if (f.tick_0) out.tick_lines = [0, 1, 2].map(function (i) { return f["tick_" + i].value.trim(); }).filter(Boolean);
    if (f.wa_shipped) {
      out.whatsapp_templates = {};
      WA_TEMPLATES.forEach(function (t) { var v = f["wa_" + t[0]].value.trim(); if (v) out.whatsapp_templates[t[0]] = v; });
    }
    if (ed.delivery) {
      out.delivery_options = deliveryValue();
      out.payment_methods = ["whatsapp", "cod", "bank"].filter(function (k) { return f["pay_" + k] && f["pay_" + k].checked; });
      out.bank_details = f.bank_details.value.trim();
    }
    return out;
  }

  var setTimer = 0;
  function refreshSettingsState() {
    if (setTimer) return;
    setTimer = requestAnimationFrame(function () {
      setTimer = 0;
      var ed = settingsEd, el = $("[data-set-state]");
      if (!ed || !el || !ed.form) return;
      var dirty = ed.dirty();
      el.classList.toggle("is-dirty", dirty);
      el.textContent = dirty ? "You have unsaved changes." : ed.original ? "All changes saved." : "Not saved yet.";
    });
  }

  settingsPanel.addEventListener("input", function (e) {
    if (e.target.getAttribute("aria-invalid") === "true") clearFieldError(e.target);
    refreshSettingsState();
  });
  settingsPanel.addEventListener("change", refreshSettingsState);
  settingsPanel.addEventListener("click", async function (e) {
    var b = e.target.closest("[data-set=cancel]");
    if (!b || !settingsEd) return;
    if (!settingsEd.dirty()) { toast("There are no changes to undo."); return; }
    var ok = await confirmBox({
      title: "Undo your changes?",
      html: "<p>The settings go back to how they were last saved.</p>",
      plain: "The settings go back to how they were last saved.",
      ok: "Undo changes", cancel: "Keep editing", danger: true
    });
    if (ok) { openSettings(); toast("Changes undone."); }
  });
  settingsPanel.addEventListener("submit", function (e) {
    if (!settingsEd || e.target !== settingsEd.form) return;
    e.preventDefault();
    saveSettings();
  });

  async function saveSettings() {
    var ed = settingsEd;
    if (!ed || ed.saving) return;
    var f = ed.form, d = collectSettings(), bad = [];
    $$("[aria-invalid]", f).forEach(clearFieldError);
    var digits = d.whatsapp.replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 15) bad.push([f.whatsapp, "Type a full phone number, e.g. 070 369 9555."]);
    if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) bad.push([f.email, "This doesn't look like an email address."]);
    if (d.instagram && !/^[A-Za-z0-9._]{1,30}$/.test(d.instagram)) bad.push([f.instagram, "Just the username, e.g. curvana.co (letters, numbers, dots and underscores)."]);
    if (d.delivery_options) {
      d.delivery_options.forEach(function (o, i) {
        var key = settingsEd.delivery[i].key, at = function (n) { return document.getElementById("dv-" + key + "-" + n); };
        if (!o.label) bad.push([at("label"), "Type the name customers see, e.g. Islandwide delivery."]);
        if (o.fee !== null && (typeof o.fee !== "number" || o.fee > 999999)) bad.push([at("fee"), "Numbers only, e.g. 400. Leave it empty to agree it on WhatsApp."]);
        if (o.free_over !== null && (typeof o.free_over !== "number" || o.free_over > 9999999)) bad.push([at("free_over"), "Numbers only, e.g. 15000, or leave it empty."]);
      });
      if (!d.delivery_options.length) { toast("Add at least one delivery option, or customers can’t check out.", "error"); $("[data-dlv-act=add]", settingsPanel).focus(); return; }
      if (!d.payment_methods.length) bad.push([f.pay_cod, "Switch on at least one way to pay."]);
    }
    if (bad.length) {
      bad.forEach(function (x) { setFieldError(x[0], x[1]); });
      bad[0][0].focus();
      toast("Not saved yet: please fix the " + plural(bad.length, "box", "boxes") + " marked in red.", "error");
      return;
    }
    if (d.customer_accounts !== undefined && d.customer_accounts !== !!(ed.original && ed.original.customer_accounts)) {
      var on = d.customer_accounts;
      var sure = await confirmBox(on ? {
        title: "Turn customer accounts on?",
        html: "<p>Every visitor will see <strong>Sign in</strong> and can create an account. Only do this once the website can send emails to customers (custom SMTP, see README). Otherwise their confirmation emails won't arrive.</p>",
        plain: "Every visitor will see Sign in and can create an account. Only do this once custom SMTP is set up.",
        ok: "Turn on and save", cancel: "Keep it off"
      } : {
        title: "Turn customer accounts off?",
        html: "<p>Sign in and My account disappear from the website. Existing accounts and wishlists are kept, and come back when you turn it on again. The heart keeps working, saving to each customer’s own device.</p>",
        plain: "Sign in and My account disappear from the website. Accounts and wishlists are kept.",
        ok: "Turn off and save", cancel: "Keep it on"
      });
      if (!sure || settingsEd !== ed) return;
    }
    ed.saving = true;
    var done = busyButton($("[data-set=save]"), "Saving…");
    var r;
    try {
      if (ed.original) {
        r = await withSignal(sb.from("site_settings").update(d).eq("id", true).eq("updated_at", ed.original.updated_at).select("*"));
        if (!r.error && (!r.data || !r.data.length)) {
          r = { error: { code: "none", message: "someone else saved the settings while you were editing. Copy anything you need, then reload the page" } };
        }
      } else {
        d.id = true;
        r = await withSignal(sb.from("site_settings").insert(d).select("*"));
      }
    } catch (err) { r = { error: err }; }
    ed.saving = false;
    done();
    if (settingsEd !== ed) return;
    if (r.error) {
      toast(r.error.code === "none" ? "Not saved: " + r.error.message + "." : friendly(r.error, "not saved"), "error");
      return;
    }
    var first = !ed.original;
    data.settings = r.data[0];
    syncSettingsVersion();
    ed.original = clone(data.settings);
    if (first || !homeEd) openHome();          // the home page tab can be used now
    ed.snapshot = JSON.stringify(collectSettings());
    // show the tidied values (e.g. Instagram without the @)
    f.instagram.value = d.instagram;
    refreshSettingsState();
    toast("Settings saved. Customers see them the next time they open the shop.");
  }

  /* ------------------------------------------------------------------
     Home page photos (supabase/06_homepage.sql): each one is saved in two
     sizes, a large one and an 800-pixel one for phones, so the website
     can load the right one ({"src", "small", "w", "sw", "alt"}).
     ------------------------------------------------------------------ */
  var SMALL_WIDTH = 800;
  /* the storage files of a photo (both sizes) */
  function photoFiles(ph) {
    var out = [];
    if (ph && typeof ph === "object") {
      [ph.src, ph.small].forEach(function (s) { var p = storagePath(s); if (p && out.indexOf(p) < 0) out.push(p); });
    }
    return out;
  }
  function isStockPhoto(ph) { return !!(ph && (ph.stock || /^\/?images\/stock\//.test(String(ph.src || "")))); }

  /* The focus point of a home page photo: the spot that must stay in view
     when the website cuts the photo to fit a wide screen or a tall phone.
     Kept in the photo's own data as fx / fy (0–100, from the left and from
     the top); the website uses them as object-position: fx% fy%. A photo
     without them uses the middle (50% 50%). The uploaded file never changes. */
  function focusOf(ph, fallback) {
    var ok = function (n) { return typeof n === "number" && isFinite(n) && n >= 0 && n <= 100; };
    if (ph && ok(ph.fx) && ok(ph.fy)) return { x: ph.fx, y: ph.fy };
    return fallback || { x: 50, y: 50 };
  }
  /* the old "Keep in view" choice of a hero slide (top / middle / bottom) as a focus point */
  function legacyFocus(f) { return { x: 50, y: f === "top" ? 0 : f === "bottom" ? 100 : 50 }; }

  /* one home page photo: upload / replace / remove, its focus point and its description */
  function HomePhoto(o) {
    // o: { root, key, value, folder, owner, title, hint, maxW, shape: "tall" | "wide" | "portrait" | "square", onChange,
    //      previews: [{ label, w, h }] (shows the focus point picker), focusFrom: { x, y } (when the photo has none yet) }
    var self = this, v = o.value && typeof o.value === "object" && !isStockPhoto(o.value) ? o.value : {};
    this.o = o;
    this.v = { src: v.src || "", small: v.small || "", w: v.w || null, sw: v.sw || null, alt: v.alt || "" };
    var f = focusOf(v, o.focusFrom);
    this.fx = f.x; this.fy = f.y;
    this.busy = 0;
    o.root.classList.add("single-photo");
    if (o.previews) this.bindFocus();
    o.root.addEventListener("click", function (e) {
      if (!e.target.closest("[data-hp=remove]")) return;
      self.forget();
      self.v.src = ""; self.v.small = ""; self.v.w = null; self.v.sw = null; self.preview = null;
      self.fx = 50; self.fy = 50;
      self.render("[data-hp-file]");
      toast("Photo removed. Save to make it final, or Undo changes to get it back.");
    });
    o.root.addEventListener("input", function (e) {
      if (e.target.matches("[data-hp-alt]")) { self.v.alt = e.target.value; o.onChange && o.onChange(); }
    });
    o.root.addEventListener("change", function (e) {
      if (e.target.matches("[data-hp-file]") && e.target.files[0]) self.upload(e.target.files[0]);
    });
    this.render();
  }
  /* a file uploaded in this editor and not saved yet: delete it straight away */
  HomePhoto.prototype.forget = function () {
    var up = this.o.owner.uploads, gone = photoFiles(this.v).filter(function (p) { return up.has(p); });
    gone.forEach(function (p) { up.delete(p); });
    if (gone.length) removeFiles(gone, true);
  };
  HomePhoto.prototype.value = function () {
    var v = this.v;
    if (!v.src) return {};
    var out = { src: v.src };
    if (v.small) out.small = v.small;
    if (v.w) out.w = v.w;
    if (v.sw) out.sw = v.sw;
    out.alt = v.alt.trim();
    // the middle is the default: only a moved focus point is stored
    if (this.o.previews && (this.fx !== 50 || this.fy !== 50)) { out.fx = this.fx; out.fy = this.fy; }
    return out;
  };
  /* the picker: the whole photo with a round marker, and previews of how the website cuts it */
  HomePhoto.prototype.focusHTML = function (url) {
    var o = this.o, id = "hp-" + o.key, pos = this.fx + "% " + this.fy + "%";
    return '<div class="focus-pick">' +
      '<div class="focus-pick__main">' +
        '<p class="focus-pick__label" id="' + id + '-fp-label">Focus point</p>' +
        '<div class="focus-pick__frame" data-fp-frame' + (this.busy ? ' data-busy="' + esc(this.busyText) + '"' : "") + ">" +
          '<img src="' + esc(url) + '" alt="" decoding="async" draggable="false">' +
          '<button class="focus-pick__marker" type="button" data-fp-marker style="left:' + this.fx + "%;top:" + this.fy + '%"' +
            ' aria-labelledby="' + id + '-fp-label ' + id + '-fp-pos" aria-describedby="' + id + '-fp-hint"></button>' +
        "</div>" +
        '<p class="field__hint" id="' + id + '-fp-hint">Click or drag on the photo to choose the part that must always show (a face, for example). With the keyboard: the arrow keys move the marker, Shift + arrow moves it further.</p>' +
        '<p class="focus-pick__pos" id="' + id + '-fp-pos" data-fp-pos aria-live="polite">' + this.posText() + "</p>" +
      "</div>" +
      '<div class="focus-pick__previews">' + o.previews.map(function (pv) {
        return '<figure class="focus-pick__preview">' +
          '<div class="focus-pick__crop" style="aspect-ratio:' + pv.w + " / " + pv.h + '"><img src="' + esc(url) + '" alt="" decoding="async" draggable="false" data-fp-preview style="object-position:' + pos + '"></div>' +
          "<figcaption>" + esc(pv.label) + "</figcaption></figure>";
      }).join("") + "</div>" +
    "</div>";
  };
  HomePhoto.prototype.posText = function () { return Math.round(this.fx) + "% from the left, " + Math.round(this.fy) + "% from the top"; };
  /* move the marker and the previews (no redraw: dragging stays smooth and keeps the keyboard focus) */
  HomePhoto.prototype.setFocus = function (x, y) {
    x = Math.round(Math.max(0, Math.min(100, x))); y = Math.round(Math.max(0, Math.min(100, y)));
    if (x === this.fx && y === this.fy) return;
    this.fx = x; this.fy = y;
    var root = this.o.root, m = $("[data-fp-marker]", root), pos = $("[data-fp-pos]", root);
    if (m) { m.style.left = x + "%"; m.style.top = y + "%"; }
    if (pos) pos.textContent = this.posText();
    $$("[data-fp-preview]", root).forEach(function (im) { im.style.objectPosition = x + "% " + y + "%"; });
    this.o.onChange && this.o.onChange();
  };
  HomePhoto.prototype.bindFocus = function () {
    var self = this, root = this.o.root, drag = null;
    function at(e) {
      var im = $("[data-fp-frame] img", root), r = im.getBoundingClientRect();
      self.setFocus((e.clientX - r.left) / r.width * 100, (e.clientY - r.top) / r.height * 100);
    }
    root.addEventListener("pointerdown", function (e) {
      var frame = e.target.closest("[data-fp-frame]");
      if (!frame || self.busy || (e.pointerType === "mouse" && e.button !== 0)) return;
      e.preventDefault();                               // no text selection or image drag
      drag = e.pointerId;
      try { frame.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
      var m = $("[data-fp-marker]", root);
      if (m) m.focus({ preventScroll: true });
      frame.classList.add("is-dragging");
      at(e);
    });
    root.addEventListener("pointermove", function (e) { if (drag === e.pointerId) at(e); });
    function stop(e) {
      if (drag !== e.pointerId) return;
      drag = null;
      var frame = $("[data-fp-frame]", root);
      if (frame) frame.classList.remove("is-dragging");
    }
    root.addEventListener("pointerup", stop);
    root.addEventListener("pointercancel", stop);
    root.addEventListener("keydown", function (e) {
      if (!e.target.matches("[data-fp-marker]")) return;
      var step = e.shiftKey ? 10 : 1, dx = 0, dy = 0;
      if (e.key === "ArrowLeft") dx = -step; else if (e.key === "ArrowRight") dx = step;
      else if (e.key === "ArrowUp") dy = -step; else if (e.key === "ArrowDown") dy = step;
      else return;
      e.preventDefault();
      self.setFocus(self.fx + dx, self.fy + dy);
    });
  };
  HomePhoto.prototype.render = function (focusSel) {
    var o = this.o, v = this.v, url = this.preview || photoUrl(v.small || v.src), id = "hp-" + o.key;
    var picker = !!(o.previews && url);
    o.root.classList.toggle("single-photo--focus", picker);
    o.root.innerHTML =
      (picker ? this.focusHTML(url) :
      '<div class="photo-card__img photo-card__img--' + (o.shape || "tall") + '"' + (this.busy ? ' data-busy="' + esc(this.busyText) + '"' : "") + ">" +
        (url ? '<img src="' + esc(url) + '" alt="" loading="lazy" decoding="async">' : '<span class="photo-card__missing">' + esc(o.missing || "No photo yet. The website shows a soft tinted shape.") + '</span>') +
      "</div>") +
      '<div class="single-photo__body">' +
        (o.title ? '<h3 class="single-photo__title">' + esc(o.title) + "</h3>" : "") +
        (o.hint ? '<p class="field__hint">' + esc(o.hint) + "</p>" : "") +
        '<div class="single-photo__tools">' +
          '<label class="mini-btn">' + (v.src ? "Replace photo" : "Upload photo") +
            '<input class="file-input" type="file" accept="image/*" data-hp-file' + (this.busy ? " disabled" : "") +
            ' aria-label="' + esc((v.src ? "Replace photo: " : "Upload photo: ") + (o.title || o.label || "photo")) + '"></label>' +
          (v.src ? '<button class="mini-btn mini-btn--danger" type="button" data-hp="remove"' + (this.busy ? " disabled" : "") +
            ' aria-label="' + esc("Remove photo: " + (o.title || o.label || "photo")) + '">Remove</button>' : "") +
        "</div>" +
        '<div class="field"><label for="' + id + '-alt">What’s in the photo?</label>' +
          '<input id="' + id + '-alt" type="text" maxlength="200" data-hp-alt value="' + esc(v.alt) + '" placeholder="e.g. Woman in a wine wrap dress" aria-describedby="' + id + '-alt-hint">' +
          '<p class="field__hint" id="' + id + '-alt-hint">Read out to people who can’t see the photo. Leave it empty if the photo is only decoration.</p></div>' +
      "</div>";
    if (focusSel) { var el = $(focusSel, o.root); if (el) el.focus(); }
    o.onChange && o.onChange();
  };
  HomePhoto.prototype.upload = async function (file) {
    var o = this.o;
    if (!looksLikePhoto(file)) { toast("“" + file.name + "” isn't a photo.", "error"); return; }
    this.busy = 1; this.busyText = "Shrinking…"; this.render();
    var made = [];
    try {
      var two = await shrinkTwo(file, o.maxW || PHOTO_MAX_WIDTH);
      this.busyText = "Uploading…"; this.render();
      var big = await uploadPhoto(two.big.blob, o.folder);
      made.push(big);
      var small = two.small ? await uploadPhoto(two.small.blob, o.folder) : "";
      if (small) made.push(small);
      if (o.owner.closed) { removeFiles(made, true); return; }
      this.forget();                                  // the photo it replaces, if it was never saved
      made.forEach(function (p) { o.owner.uploads.add(p); });
      this.v.src = big; this.v.small = small;
      this.v.w = two.big.width; this.v.sw = two.small ? two.small.width : null;
      this.fx = 50; this.fy = 50;                       // a new photo: its focus point starts in the middle
      this.preview = URL.createObjectURL((two.small || two.big).blob);
      toast("Photo uploaded. Remember to save.");
    } catch (err) {
      if (made.length) removeFiles(made, true);
      toast("“" + file.name + "” wasn't added: " + (err.plain ? err.message : friendly(err)) + ".", "error");
    } finally {
      this.busy = 0;
      if (!o.owner.closed) this.render("[data-hp-file]");
    }
  };

  /* a link typed in the dashboard: a page of the shop, or a full web address */
  function badLink(v) {
    v = String(v || "").trim();
    if (!v) return "";
    if (/^\/\//.test(v)) return "Start it with https:// or type a page of the shop, e.g. shop/dresses.";
    if (/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^https?:\/\//i.test(v)) return "Use a page of the shop (e.g. shop.html) or a web address starting with https://.";
    if (/\s/.test(v)) return "A link can’t have spaces.";
    return "";
  }

  /* ------------------------------------------------------------------
     CATEGORIES (06): the shop's categories, in the order customers see
     them in the menu, on the home page, in the shop filters and footer.
     A category that still has products can't be deleted (the database
     refuses too).
     ------------------------------------------------------------------ */
  /* before 06 is run: the database's old fixed list */
  var OLD_CATEGORIES = ["Dresses", "Shirts", "Tops", "Co-ords"];
  var catPanel = $("[data-panel=categories]");
  var catEd = null;          // the open category editor, if any
  var catBusy = false;       // saving the order or a switch

  function catDb() { return Array.isArray(data.categories); }
  function fetchCategories() {
    return withSignal(sb.from("categories").select("*").order("position", { ascending: true }).order("name", { ascending: true }));
  }
  function noCategoryTable(err) {
    if (!err) return false;
    return /PGRST205|42P01/.test(String(err.code || "")) || /categories.*(schema cache|does not exist)/i.test(errText(err));
  }
  /* the names for the product form and the list filter */
  function categoryNames() {
    return catDb() ? data.categories.map(function (c) { return c.name; }) : OLD_CATEGORIES.slice();
  }
  function categoryOptions(current) {
    var names = categoryNames();
    if (has(current) && names.indexOf(current) < 0) names.push(current);
    return names.map(function (n) {
      var c = catDb() ? data.categories.filter(function (x) { return x.name === n; })[0] : null;
      return '<option value="' + esc(n) + '"' + (current === n ? " selected" : "") + ">" + esc(n) + (c && !c.visible ? " (hidden)" : "") + "</option>";
    }).join("");
  }
  function productsIn(name) { return data.products.filter(function (p) { return p.category === name; }).length; }
  function catSlug(name) {
    var base = String(name || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
      .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50).replace(/-+$/, "") || "category";
    var taken = {}, s = base, n = 2;
    (data.categories || []).forEach(function (c) { taken[c.slug] = true; });
    while (taken[s]) s = base + "-" + n++;
    return s;
  }
  function findCategory(id) { return (data.categories || []).filter(function (c) { return c.id === id; })[0] || null; }

  function renderCategories(focusSel) {
    if (!catPanel) return;
    if (!data.loaded) return;
    if (!catDb()) {
      catPanel.innerHTML = '<div class="panel-head"><div><p class="eyebrow">Shop</p><h1 class="panel-title" tabindex="-1">Categories</h1></div></div>' +
        '<div class="notice"><p>To manage the categories here, first run <strong>supabase/06_homepage.sql</strong> in Supabase → SQL Editor (see README → Categories and home page), then reload this page. Until then the shop uses the old fixed list: ' + esc(OLD_CATEGORIES.join(", ")) + ".</p></div>";
      return;
    }
    var list = data.categories, n = list.length;
    catPanel.innerHTML =
      '<div class="panel-head">' +
        '<div><p class="eyebrow">Shop</p><h1 class="panel-title" tabindex="-1" data-cat-title>Categories</h1></div>' +
        '<div class="panel-actions"><button class="btn btn--solid" type="button" data-cat="new">' + icon("i-plus") + "Add category</button></div>" +
      "</div>" +
      '<p class="list-count">' + plural(n, "category", "categories") + ". The order here is the order on the website (menu, home page, shop filters and footer): drag a category by its handle, or use the arrows, to change it. A hidden category stays out of all of those, but its products are still on the shop.</p>" +
      '<ul class="plist" data-cat-list>' + (n ? list.map(function (c, i) {
        var name = esc(c.name), count = productsIn(c.name), img = c.image && c.image.src ? photoUrl(c.image.small || c.image.src) : "";
        return '<li class="prow' + (c.visible ? "" : " is-hidden-product") + '" data-cat-id="' + esc(c.id) + '">' +
          '<div class="prow__order">' + (n > 1 ? gripHTML() : "") +
            '<button class="mini-btn mini-btn--icon" type="button" data-cat="up" aria-label="Move ' + name + ' up"' + (i === 0 || catBusy ? " disabled" : "") + ">" + icon("i-up") + "</button>" +
            '<button class="mini-btn mini-btn--icon" type="button" data-cat="down" aria-label="Move ' + name + ' down"' + (i === n - 1 || catBusy ? " disabled" : "") + ">" + icon("i-down") + "</button>" +
          "</div>" +
          '<div class="prow__thumb">' + (img ? '<img src="' + esc(img) + '" alt="" loading="lazy" decoding="async">' : "") + "</div>" +
          '<div class="prow__main">' +
            '<button class="prow__name" type="button" data-cat="edit">' + name + "</button>" +
            '<p class="prow__meta">' + plural(count, "product") + " · curvanaco.lk/shop/" + esc(c.slug) +
              (img ? "" : " · no photo yet") + (c.visible ? "" : ' <span class="badge badge--hidden">Hidden</span>') + "</p>" +
          "</div>" +
          '<div class="prow__shop"><label class="switch"><input type="checkbox" data-cat="visible"' + (c.visible ? " checked" : "") + (catBusy ? " disabled" : "") +
            ' aria-label="' + name + ' is shown on the website"><span class="switch__text">On the website</span></label></div>' +
          '<div class="prow__actions">' +
            '<button class="mini-btn" type="button" data-cat="edit" aria-label="Edit ' + name + '">Edit</button>' +
            '<button class="mini-btn mini-btn--danger" type="button" data-cat="delete" aria-label="Delete ' + name + '">Delete</button>' +
          "</div>" +
        "</li>";
      }).join("") : '<li class="empty-list">No categories yet. Click “Add category” to add the first one.</li>') + "</ul>";
    if (focusSel) { var el = $(focusSel, catPanel); if (el && !el.disabled) el.focus(); }
  }

  /* save the order 1, 2, 3 … (only the rows that changed) */
  async function saveCategoryOrder(focusSel) {
    catBusy = true;
    renderCategories(focusSel);
    var err = null;
    for (var i = 0; i < data.categories.length && !err; i++) {
      var c = data.categories[i];
      if (c.position === i + 1) continue;
      var r;
      try { r = await withSignal(sb.from("categories").update({ position: i + 1 }).eq("id", c.id).select("*")); } catch (e) { r = { error: e }; }
      if (r.error || !r.data || !r.data.length) err = r.error || { message: "the category wasn't found" };
      else data.categories[i] = r.data[0];
    }
    catBusy = false;
    if (err) {
      toast(friendly(err, "the new order wasn't saved"), "error");
      await reloadCategories();
    }
    renderCategories(focusSel);
    refreshHomeIfClean();
    if (!err) toast("Order saved.");
  }
  async function reloadCategories() {
    var r;
    try { r = await fetchCategories(); } catch (e) { r = { error: e }; }
    if (!r.error) data.categories = r.data || [];
  }
  /* after a rename the database renames the products' category too: fetch them again */
  async function reloadProducts() {
    var r;
    try { r = await fetchProducts(); } catch (e) { r = { error: e }; }
    if (r.error) return;
    data.products = r.data || [];
    sortProducts();
    if (!productEd && !stockEd) renderProductList();
  }

  if (catPanel) {
    dragSort(catPanel, {
      list: "[data-cat-list]", row: "[data-cat-id]", key: "data-cat-id",
      can: function () { return !catBusy && !catEd && !!data.categories; },
      done: function (id, to) {
        var c = findCategory(id), i = data.categories.indexOf(c);
        if (!c || i < 0) return;
        data.categories.splice(to, 0, data.categories.splice(i, 1)[0]);
        saveCategoryOrder('[data-cat-id="' + c.id + '"] [data-cat=edit]');
      }
    });
    catPanel.addEventListener("click", async function (e) {
      var b = e.target.closest("[data-cat]");
      if (!b || catBusy) return;
      var act = b.getAttribute("data-cat");
      if (act === "new") { openCategory(null); return; }
      if (act === "visible") return;          // the "change" event handles it
      var row = b.closest("[data-cat-id]"), c = row && findCategory(row.getAttribute("data-cat-id"));
      if (!c) return;
      if (act === "edit") { openCategory(c); return; }
      if (act === "up" || act === "down") {
        var i = data.categories.indexOf(c), j = act === "up" ? i - 1 : i + 1;
        if (j < 0 || j >= data.categories.length) return;
        data.categories.splice(j, 0, data.categories.splice(i, 1)[0]);
        saveCategoryOrder('[data-cat-id="' + c.id + '"] [data-cat=' + act + "]");
        return;
      }
      if (act === "delete") deleteCategory(c);
    });
    catPanel.addEventListener("change", async function (e) {
      if (!e.target.matches("[data-cat=visible]")) return;
      var box = e.target, row = box.closest("[data-cat-id]"), c = row && findCategory(row.getAttribute("data-cat-id"));
      if (!c || catBusy) return;
      var on = box.checked;
      catBusy = true;
      box.disabled = true;
      var r;
      try { r = await withSignal(sb.from("categories").update({ visible: on }).eq("id", c.id).select("*")); } catch (err) { r = { error: err }; }
      catBusy = false;
      if (r.error || !r.data || !r.data.length) {
        toast(friendly(r.error || { message: "the category wasn't found" }, "not changed"), "error");
        renderCategories('[data-cat-id="' + c.id + '"] [data-cat=visible]');
        return;
      }
      data.categories[data.categories.indexOf(c)] = r.data[0];
      renderCategories('[data-cat-id="' + c.id + '"] [data-cat=visible]');
      refreshHomeIfClean();
      toast(on ? "“" + c.name + "” is shown on the website again." : "“" + c.name + "” is hidden: it’s no longer in the menu, on the home page or in the shop filters. Its products are still on the shop.");
    });
    catPanel.addEventListener("input", function (e) {
      if (e.target.getAttribute("aria-invalid") === "true") clearFieldError(e.target);
      refreshCategoryState();
    });
    catPanel.addEventListener("submit", function (e) {
      if (!catEd || e.target !== catEd.form) return;
      e.preventDefault();
      saveCategory();
    });
  }

  async function deleteCategory(c) {
    var count = productsIn(c.name);
    if (count) {
      await confirmBox({
        title: "“" + c.name + "” still has products",
        html: "<p>" + esc(plural(count, "product")) + " (shown or hidden) " + (count === 1 ? "is" : "are") + " in this category. Move " + (count === 1 ? "it" : "them") +
          " to another category first (Products → Edit → Category), then delete it. Or switch it off to hide it from the website.</p>",
        plain: "Move its products to another category first, or hide it.",
        ok: "OK", cancel: "Close"
      });
      return;
    }
    var ok = await confirmBox({
      title: "Delete “" + c.name + "”?",
      html: "<p>It disappears from the website. Old links to it show the whole shop. This can’t be undone.</p>",
      plain: "It disappears from the website. This can’t be undone.",
      ok: "Delete category", cancel: "Keep it", danger: true
    });
    if (!ok) return;
    catBusy = true;
    var r;
    try { r = await withSignal(sb.from("categories").delete().eq("id", c.id).select("id")); } catch (e) { r = { error: e }; }
    catBusy = false;
    if (r.error) {
      toast(String(r.error.code) === "23503"
        ? "Not deleted: “" + c.name + "” still has products. Reload the page to see them."
        : friendly(r.error, "not deleted"), "error");
      renderCategories();
      return;
    }
    var i = data.categories.indexOf(c);
    data.categories.splice(i, 1);
    var used = pathsInUse();
    removeFiles(photoFiles(c.image).filter(function (p) { return !used.has(p); }), true);
    var next = data.categories[i] || data.categories[i - 1];
    renderCategories(next ? '[data-cat-id="' + next.id + '"] [data-cat=delete]' : "[data-cat=new]");
    refreshHomeIfClean();
    toast("“" + c.name + "” deleted.");
  }

  /* ---------- the category editor ---------- */
  function openCategory(c) {
    if (catEd) { catEd.closed = true; discardUploads(catEd); }
    var isNew = !c;
    var ed = catEd = { isNew: isNew, id: c ? c.id : null, original: c ? clone(c) : null, uploads: new Set(), closed: false, saving: false, snapshot: "" };
    catPanel.innerHTML =
      '<div class="editor">' +
        '<div class="editor-head">' +
          '<button class="back-btn" type="button" data-cat-ed="back">' + icon("i-arrow-l") + "All categories</button>" +
          '<h1 class="editor-title" tabindex="-1">' + (isNew ? "New category" : esc(c.name)) + "</h1>" +
        "</div>" +
        '<form class="eform" data-cat-form novalidate autocomplete="off">' +
          section("c1", "Name", isNew ? "Customers see it in the menu, on the home page and in the shop filters. It gets its own web address by itself (e.g. curvanaco.lk/shop/jumpsuits), and it’s added to the list of pages for Google (sitemap.xml) within about 5 minutes. Nothing else to do."
              : "Renaming also renames it on every product in it. Its web address stays curvanaco.lk/shop/" + esc(c.slug) + ", so shared links keep working.",
            input("cat-name", "name", "Category name", c ? c.name : "", { required: true, max: 40, placeholder: "e.g. Jumpsuits" }) +
            '<label class="switch"><input type="checkbox" name="visible"' + (!c || c.visible ? " checked" : "") + '><span class="switch__text">On the website</span></label>') +
          section("c2", "Photo", "The big photo under “Shop by category” on the home page (the first four categories on the website are shown). A tall photo works best (about 4 × 5), with the piece in the middle; the name is written in its top-left corner.",
            '<div data-cat-photo></div>') +
          '<div class="savebar">' +
            '<p class="savebar__state" data-cat-state></p>' +
            '<div class="savebar__actions">' +
              '<button class="btn btn--outline" type="button" data-cat-ed="cancel">Cancel</button>' +
              '<button class="btn btn--solid" type="submit" data-cat-ed="save">' + (isNew ? "Add category" : "Save category") + "</button>" +
            "</div>" +
          "</div>" +
        "</form>" +
      "</div>";
    ed.form = $("[data-cat-form]", catPanel);
    ed.photo = new HomePhoto({
      root: $("[data-cat-photo]", catPanel), key: "cat", value: c && c.image, folder: "site/categories", owner: ed,
      label: "category photo", maxW: 1600, shape: "portrait", onChange: refreshCategoryState,
      previews: PREVIEW_CAT       // the same focus point as in Site photos & home page (it's one photo)
    });
    ed.snapshot = JSON.stringify(collectCategory());
    refreshCategoryState();
    $(isNew ? "#cat-name" : ".editor-title", catPanel).focus();
    catPanel.querySelector("[data-cat-ed=back]").addEventListener("click", function () { closeCategory(false); });
    catPanel.querySelector("[data-cat-ed=cancel]").addEventListener("click", function () { closeCategory(false); });
  }
  function collectCategory() {
    var ed = catEd;
    if (!ed || !ed.form || !ed.photo) return {};
    return { name: ed.form.name.value.trim().replace(/\s+/g, " "), visible: ed.form.visible.checked, image: ed.photo.value() };
  }
  function categoryDirty() {
    return !!catEd && !!catEd.photo && (catEd.photo.busy > 0 || JSON.stringify(collectCategory()) !== catEd.snapshot);
  }
  var catTimer = 0;
  function refreshCategoryState() {
    if (catTimer) return;
    catTimer = requestAnimationFrame(function () {
      catTimer = 0;
      var el = $("[data-cat-state]", catPanel);
      if (!catEd || !el) return;
      var dirty = categoryDirty();
      el.classList.toggle("is-dirty", dirty);
      el.textContent = catEd.photo.busy ? "The photo is still uploading…" : dirty ? "You have unsaved changes." : catEd.isNew ? "Not saved yet." : "All changes saved.";
    });
  }
  async function closeCategory(force) {
    var ed = catEd;
    if (!ed) return;
    if (!force && categoryDirty() && !(await confirmDiscard())) return;
    ed.closed = true;
    catEd = null;
    discardUploads(ed);
    renderCategories(ed.isNew ? "[data-cat=new]" : '[data-cat-id="' + ed.id + '"] .prow__name');
  }
  async function saveCategory() {
    var ed = catEd;
    if (!ed || ed.saving) return;
    if (ed.photo.busy) { toast("Wait for the photo to finish uploading, then save.", "error"); return; }
    var f = ed.form, d = collectCategory();
    clearFieldError(f.name);
    var low = d.name.toLowerCase();
    var twin = data.categories.filter(function (c) { return c.id !== ed.id && c.name.toLowerCase() === low; })[0];
    var problem = !d.name ? "Type a name, e.g. Jumpsuits." : twin ? "There’s already a category called “" + twin.name + "”." : "";
    if (problem) { setFieldError(f.name, problem); f.name.focus(); toast("Not saved yet: " + problem, "error"); return; }
    ed.saving = true;
    var done = busyButton($("[data-cat-ed=save]", catPanel), "Saving…");
    var r, before = ed.original;
    try {
      if (ed.isNew) {
        var last = data.categories.reduce(function (m, c) { return Math.max(m, c.position || 0); }, 0);
        r = await withSignal(sb.from("categories").insert({ name: d.name, slug: catSlug(d.name), position: last + 1, visible: d.visible, image: d.image }).select("*"));
      } else {
        r = await withSignal(sb.from("categories").update(d).eq("id", ed.id).eq("updated_at", before.updated_at).select("*"));
        if (!r.error && (!r.data || !r.data.length)) r = { error: { code: "none", message: "someone else changed this category while you were editing. Go back to the list and open it again" } };
      }
    } catch (err) { r = { error: err }; }
    ed.saving = false;
    done();
    if (catEd !== ed) return;
    if (r.error) {
      var msg = String(r.error.code) === "23505" ? "Not saved: there’s already a category with this name or web address."
        : r.error.code === "none" ? "Not saved: " + r.error.message + "." : friendly(r.error, "not saved");
      toast(msg, "error");
      return;
    }
    var row = r.data[0];
    if (ed.isNew) data.categories.push(row);
    else data.categories[data.categories.indexOf(findCategory(ed.id))] = row;
    var renamed = before && before.name !== row.name;
    // the old photo, if it was replaced or removed, and uploads that weren't kept
    var used = pathsInUse(), gone = [];
    if (before) photoFiles(before.image).forEach(function (p) { if (!used.has(p)) gone.push(p); });
    ed.uploads.forEach(function (p) { if (!used.has(p)) gone.push(p); });
    ed.uploads.clear();
    removeFiles(gone);
    ed.closed = true;
    catEd = null;
    if (renamed) {
      // the database renamed it on the products too
      if (productEd && productEd.form && productEd.form.category.value === before.name) {
        var opt = $('option[value="' + CSS.escape(before.name) + '"]', productEd.form.category);
        if (opt) { opt.value = row.name; opt.textContent = row.name; }
      }
      await reloadProducts();
    }
    renderCategories('[data-cat-id="' + row.id + '"] .prow__name');
    refreshHomeIfClean();
    toast(ed.isNew ? "“" + row.name + "” added. It’s at the end of the list: use the arrows to move it."
      : renamed ? "Saved. “" + before.name + "” is now “" + row.name + "”, on its products too." : "“" + row.name + "” saved.");
  }

  /* ------------------------------------------------------------------
     DISCOUNTS (07_discounts.sql): promo codes. Customers type one at
     checkout; the database checks it and works out the discount itself
     (place_order), so a code can't be faked from the browser. Visitors
     can't read this list: only admins can.
     ------------------------------------------------------------------ */
  var promoPanel = $("[data-panel=discounts]");
  var promoEd = null;        // the open code editor, if any
  var promoBusy = false;     // saving a switch or deleting
  var PROMO_KIND = { percent: "Percent off", amount: "Amount off (LKR)", free_delivery: "Free delivery" };

  /* true once 07 has been run (there's a promo_codes table) */
  function discountsDb() { return Array.isArray(data.promos); }
  function fetchPromos() {
    return withSignal(sb.from("promo_codes").select("*").order("created_at", { ascending: false }));
  }
  function noPromoTable(err) {
    if (!err) return false;
    return /PGRST205|42P01/.test(String(err.code || "")) || /promo_codes.*(schema cache|does not exist)/i.test(errText(err));
  }
  /* how many orders used each code (cancelled orders don't count) */
  async function loadPromoUsage(render) {
    if (!discountsDb()) return;
    var r;
    try { r = await withSignal(sb.rpc("promo_code_usage")); } catch (e) { r = { error: e }; }
    if (r.error) { data.promoUsage = null; data.promoUsageError = r.error; }
    else {
      var map = {};
      (r.data || []).forEach(function (u) { map[u.promo_code_id] = { used: Number(u.used) || 0, cancelled: Number(u.cancelled) || 0 }; });
      data.promoUsage = map; data.promoUsageError = null;
    }
    if (render && !promoEd && !giftEd && discView === "promos") renderPromos();
  }
  function promoUses(c) { return (data.promoUsage && data.promoUsage[c.id]) || { used: 0, cancelled: 0 }; }
  function findPromo(id) { return (data.promos || []).filter(function (c) { return c.id === id; })[0] || null; }
  function promoWhat(c) {
    return c.kind === "percent" ? c.value + "% off" : c.kind === "amount" ? formatPrice(c.value) + " off" : "Free delivery";
  }
  /* {key, text}: off, soon, ended, full or live */
  function promoState(c) {
    var t = lkToday(), u = promoUses(c);
    if (!c.active) return { key: "off", text: "Switched off" };
    if (c.starts_on && t < c.starts_on) return { key: "soon", text: "Starts " + dayText(c.starts_on) };
    if (c.ends_on && t > c.ends_on) return { key: "ended", text: "Expired " + dayText(c.ends_on) };
    if (c.max_uses && data.promoUsage && u.used >= c.max_uses) return { key: "full", text: "Fully used" };
    return { key: "live", text: "Working now" };
  }
  function promoRules(c) {
    var out = [];
    if (c.min_total) out.push("orders of " + formatPrice(c.min_total) + " or more");
    if (c.starts_on && c.ends_on) out.push(dayText(c.starts_on) + " to " + dayText(c.ends_on));
    else if (c.starts_on) out.push("from " + dayText(c.starts_on));
    else if (c.ends_on) out.push("until " + dayText(c.ends_on));
    if (c.once_per_phone) out.push("once per mobile number");
    return out;
  }
  function usedText(c) {
    if (!data.promoUsage) return "Uses not loaded";
    var u = promoUses(c);
    return (u.used ? "Used " + (u.used === 1 ? "once" : u.used + " times") + (c.max_uses ? " of " + c.max_uses : "") : "Not used yet" + (c.max_uses ? " (limit " + c.max_uses + ")" : "")) +
      (u.cancelled ? " (+" + u.cancelled + " cancelled)" : "");
  }

  function renderPromos(focusSel) {
    if (!promoPanel || !data.loaded) return;
    if (discView === "gifts") { renderGifts(focusSel); return; }
    var head = '<div class="panel-head"><div><p class="eyebrow">Shop</p><h1 class="panel-title" tabindex="-1" data-promo-title>Discounts</h1></div>' +
      (discountsDb() ? '<div class="panel-actions"><button class="btn btn--solid" type="button" data-promo="new">' + icon("i-plus") + "Add promo code</button></div>" : "") + "</div>" + discNav();
    if (!discountsDb()) {
      promoPanel.innerHTML = head +
        '<div class="notice"><p>To use sale prices and promo codes, first run <strong>supabase/07_discounts.sql</strong> in Supabase → SQL Editor (see README → Discounts), then reload this page.</p></div>';
      return;
    }
    var list = data.promos, n = list.length;
    var onSale = data.products.filter(function (p) { var s = saleState(p); return s && s.state === "on"; }).length;
    promoPanel.innerHTML = head +
      '<p class="list-count">' + plural(n, "promo code") + ". Customers type a code at checkout (small or capital letters both work); the discount shows before they place the order. " +
        "Sale prices are set on each product (Products → Edit → Sale)" + (onSale ? ": " + plural(onSale, "product is", "products are") + " on sale now." : ".") + "</p>" +
      (data.promoUsageError ? '<div class="notice"><p>' + esc(capital(friendly(data.promoUsageError, "the number of uses didn't load"))) + "</p></div>" : "") +
      '<ul class="plist">' + (n ? list.map(function (c) {
        var code = esc(c.code), st = promoState(c), rules = promoRules(c);
        return '<li class="prow prow--promo' + (st.key === "live" ? "" : " is-hidden-product") + '" data-promo-id="' + esc(c.id) + '">' +
          '<div class="prow__main">' +
            '<button class="prow__name promo-code" type="button" data-promo="edit">' + code + "</button>" +
            '<p class="prow__meta"><strong>' + esc(promoWhat(c)) + "</strong>" + (rules.length ? " · " + esc(rules.join(" · ")) : "") + "</p>" +
            '<p class="prow__meta">' + esc(usedText(c)) +
              ' <span class="badge ' + (st.key === "live" ? "badge--new" : "badge--hidden") + '">' + esc(st.text) + "</span>" +
              (has(c.note) ? " · " + esc(c.note) : "") + "</p>" +
          "</div>" +
          '<div class="prow__shop"><label class="switch"><input type="checkbox" data-promo="active"' + (c.active ? " checked" : "") + (promoBusy ? " disabled" : "") +
            ' aria-label="' + code + ' is switched on"><span class="switch__text">On</span></label></div>' +
          '<div class="prow__actions">' +
            '<button class="mini-btn" type="button" data-promo="edit" aria-label="Edit ' + code + '">Edit</button>' +
            '<button class="mini-btn mini-btn--danger" type="button" data-promo="delete" aria-label="Delete ' + code + '">Delete</button>' +
          "</div>" +
        "</li>";
      }).join("") : '<li class="empty-list">No promo codes yet. Click “Add promo code” to make the first one.</li>') + "</ul>";
    if (focusSel) { var el = $(focusSel, promoPanel); if (el && !el.disabled) el.focus(); }
  }

  if (promoPanel) {
    promoPanel.addEventListener("click", function (e) {
      var b = e.target.closest("[data-promo]");
      if (!b || promoBusy || promoEd) return;
      var act = b.getAttribute("data-promo");
      if (act === "new") { openPromo(null); return; }
      if (act === "active") return;          // the "change" event handles it
      var row = b.closest("[data-promo-id]"), c = row && findPromo(row.getAttribute("data-promo-id"));
      if (!c) return;
      if (act === "edit") openPromo(c);
      else if (act === "delete") deletePromo(c);
    });
    promoPanel.addEventListener("change", async function (e) {
      if (!e.target.matches("[data-promo=active]")) { if (promoEd) refreshPromoState(); return; }
      var box = e.target, row = box.closest("[data-promo-id]"), c = row && findPromo(row.getAttribute("data-promo-id"));
      if (!c || promoBusy) return;
      var on = box.checked, focus = '[data-promo-id="' + c.id + '"] [data-promo=active]';
      promoBusy = true;
      box.disabled = true;
      var r;
      try { r = await withSignal(sb.from("promo_codes").update({ active: on }).eq("id", c.id).select("*")); } catch (err) { r = { error: err }; }
      promoBusy = false;
      if (r.error || !r.data || !r.data.length) {
        toast(friendly(r.error || { message: "the code wasn't found" }, "not changed"), "error");
        renderPromos(focus);
        return;
      }
      data.promos[data.promos.indexOf(c)] = r.data[0];
      renderPromos(focus);
      toast(on ? "“" + c.code + "” is switched on." : "“" + c.code + "” is switched off: customers can’t use it until you switch it on again.");
    });
    promoPanel.addEventListener("input", function (e) {
      if (!promoEd) return;
      if (e.target.getAttribute("aria-invalid") === "true") clearFieldError(e.target);
      refreshPromoState();
    });
    promoPanel.addEventListener("submit", function (e) {
      if (!promoEd || e.target !== promoEd.form) return;
      e.preventDefault();
      savePromo();
    });
  }

  async function deletePromo(c) {
    var u = promoUses(c);
    var ok = await confirmBox({
      title: "Delete “" + c.code + "”?",
      html: "<p>Customers can’t use it any more." + (u.used + u.cancelled ? " The " + plural(u.used + u.cancelled, "order") + " that used it keep the code and discount." : "") +
        " This can’t be undone. To stop it for now, switch it off instead.</p>",
      plain: "Customers can’t use it any more. This can’t be undone.",
      ok: "Delete code", cancel: "Keep it", danger: true
    });
    if (!ok) return;
    promoBusy = true;
    var r;
    try { r = await withSignal(sb.from("promo_codes").delete().eq("id", c.id).select("id")); } catch (e) { r = { error: e }; }
    promoBusy = false;
    if (r.error) { toast(friendly(r.error, "not deleted"), "error"); renderPromos(); return; }
    var i = data.promos.indexOf(c);
    data.promos.splice(i, 1);
    var next = data.promos[i] || data.promos[i - 1];
    renderPromos(next ? '[data-promo-id="' + next.id + '"] [data-promo=delete]' : "[data-promo=new]");
    toast("“" + c.code + "” deleted.");
  }

  /* ---------- the code editor ---------- */
  function openPromo(c) {
    var isNew = !c, src = c || { code: "", kind: "percent", value: null, min_total: null, starts_on: null, ends_on: null, max_uses: null, once_per_phone: false, active: true, note: "" };
    var ed = promoEd = { isNew: isNew, id: c ? c.id : null, original: c ? clone(c) : null, saving: false, snapshot: "" };
    var num = function (v) { return v == null ? "" : String(v); };
    promoPanel.innerHTML =
      '<div class="editor">' +
        '<div class="editor-head">' +
          '<button class="back-btn" type="button" data-promo-ed="back">' + icon("i-arrow-l") + "All promo codes</button>" +
          '<h1 class="editor-title" tabindex="-1">' + (isNew ? "New promo code" : esc(c.code)) + "</h1>" +
          (c ? '<p class="order-sub">' + esc(usedText(c)) + ". Made " + esc(when(c.created_at)) + ".</p>" : "") +
        "</div>" +
        '<form class="eform" data-promo-form novalidate autocomplete="off">' +
          section("p1", "Code &amp; discount", "What customers type at checkout, and what it takes off. Percent and amount codes come off the pieces’ total (after sale prices, before delivery).",
            input("pr-code", "code", "Code", src.code, { required: true, max: 30, placeholder: "e.g. WELCOME10",
              hint: "3–30 letters or numbers (a dash or _ is fine, no spaces). Customers can type it in small or capital letters." }) +
            '<div class="grid-2">' +
              '<div class="field"><label for="pr-kind">Discount</label><select id="pr-kind" name="kind">' +
                Object.keys(PROMO_KIND).map(function (k) { return '<option value="' + k + '"' + (src.kind === k ? " selected" : "") + ">" + PROMO_KIND[k] + "</option>"; }).join("") +
              "</select></div>" +
              '<div data-promo-value>' + input("pr-value", "value", "Percent off", num(src.value), { inputmode: "numeric", max: 7, placeholder: "e.g. 10" }) + "</div>" +
            "</div>") +
          section("p2", "Rules", "All optional. Dates go by Sri Lanka time, and both days count.",
            input("pr-min", "min_total", "Minimum order (LKR)", num(src.min_total), { inputmode: "numeric", max: 9, placeholder: "e.g. 10000", hint: "The pieces’ total before delivery. Empty: any order." }) +
            '<div class="grid-2">' +
              input("pr-starts", "starts_on", "First day", src.starts_on || "", { type: "date", hint: "Empty: works straight away." }) +
              input("pr-ends", "ends_on", "Last day", src.ends_on || "", { type: "date", hint: "Empty: no end date." }) +
            "</div>" +
            input("pr-max", "max_uses", "Usage limit (orders)", num(src.max_uses), { inputmode: "numeric", max: 6, placeholder: "e.g. 50",
              hint: "How many orders can use it in total. Cancelled orders don’t count. Empty: no limit." }) +
            '<div class="field"><span class="field__label">Who can use it</span>' +
              '<label class="switch"><input type="checkbox" name="once_per_phone"' + (src.once_per_phone ? " checked" : "") + '><span class="switch__text">Once per mobile number</span></label>' +
              '<label class="switch"><input type="checkbox" name="active"' + (src.active ? " checked" : "") + '><span class="switch__text">Switched on (customers can use it)</span></label>' +
            "</div>" +
            '<div class="field"><label for="pr-note">Private note</label>' +
              '<input id="pr-note" name="note" type="text" maxlength="200" value="' + esc(src.note || "") + '" placeholder="e.g. Instagram giveaway, December" aria-describedby="pr-note-hint" autocomplete="off">' +
              '<p class="field__hint" id="pr-note-hint">Only admins see this.</p></div>') +
          '<div class="savebar">' +
            '<p class="savebar__state" data-promo-state></p>' +
            '<div class="savebar__actions">' +
              '<button class="btn btn--outline" type="button" data-promo-ed="cancel">Cancel</button>' +
              '<button class="btn btn--solid" type="submit" data-promo-ed="save">' + (isNew ? "Add code" : "Save code") + "</button>" +
            "</div>" +
          "</div>" +
        "</form>" +
      "</div>";
    ed.form = $("[data-promo-form]", promoPanel);
    ed.form.kind.addEventListener("change", promoKindChanged);
    promoKindChanged();
    ed.snapshot = JSON.stringify(collectPromo());
    refreshPromoState();
    $(isNew ? "#pr-code" : ".editor-title", promoPanel).focus();
    $("[data-promo-ed=back]", promoPanel).addEventListener("click", function () { closePromo(false); });
    $("[data-promo-ed=cancel]", promoPanel).addEventListener("click", function () { closePromo(false); });
  }
  /* the value box follows the kind: "Percent off", "Amount off (LKR)", or none for free delivery */
  function promoKindChanged() {
    var f = promoEd && promoEd.form;
    if (!f) return;
    var k = f.kind.value, box = $("[data-promo-value]", f), lab = $('label[for="pr-value"]', f);
    box.hidden = k === "free_delivery";
    lab.textContent = k === "amount" ? "Amount off (LKR)" : "Percent off";
    f.value.placeholder = k === "amount" ? "e.g. 1000" : "e.g. 10";
    clearFieldError(f.value);
  }
  function promoNum(v) {
    v = String(v || "").replace(/[\s,]/g, "").replace(/^(rs\.?|lkr)/i, "").replace(/%$/, "");
    return v === "" ? null : /^\d+$/.test(v) ? Number(v) : NaN;
  }
  function collectPromo() {
    var f = promoEd && promoEd.form;
    if (!f) return {};
    var kind = f.kind.value;
    return {
      code: f.code.value.replace(/\s+/g, "").toUpperCase(),
      kind: kind,
      value: kind === "free_delivery" ? null : promoNum(f.value.value),
      min_total: promoNum(f.min_total.value),
      starts_on: f.starts_on.value || null,
      ends_on: f.ends_on.value || null,
      max_uses: promoNum(f.max_uses.value),
      once_per_phone: f.once_per_phone.checked,
      active: f.active.checked,
      note: f.note.value.trim()
    };
  }
  /* "Promo codes | Gift cards" at the top of the tab */
  var discView = "promos";
  function discNav() {
    return '<div class="disc-nav" role="group" aria-label="Discounts">' + [["promos", "Promo codes"], ["gifts", "Gift cards"]].map(function (x) {
      return '<button class="disc-nav__btn" type="button" data-disc="' + x[0] + '" aria-pressed="' + (discView === x[0]) + '">' + x[1] + "</button>";
    }).join("") + "</div>";
  }
  function promoDirty() { return !!promoEd && !!promoEd.form && JSON.stringify(collectPromo()) !== promoEd.snapshot; }
  var promoTimer = 0;
  function refreshPromoState() {
    if (promoTimer) return;
    promoTimer = requestAnimationFrame(function () {
      promoTimer = 0;
      var el = $("[data-promo-state]", promoPanel);
      if (!promoEd || !el) return;
      var dirty = promoDirty();
      el.classList.toggle("is-dirty", dirty);
      el.textContent = dirty ? "You have unsaved changes." : promoEd.isNew ? "Not saved yet." : "All changes saved.";
    });
  }
  async function closePromo(force) {
    var ed = promoEd;
    if (!ed) return;
    if (!force && promoDirty() && !(await confirmDiscard())) return;
    promoEd = null;
    renderPromos(ed.isNew ? "[data-promo=new]" : '[data-promo-id="' + ed.id + '"] .prow__name');
  }
  function validatePromo(d) {
    var ed = promoEd, f = ed.form, bad = [];
    $$("[aria-invalid]", f).forEach(clearFieldError);
    var twin = data.promos.filter(function (c) { return c.id !== ed.id && c.code.toUpperCase() === d.code; })[0];
    if (!d.code) bad.push([f.code, "Type a code, e.g. WELCOME10."]);
    else if (!/^[A-Z0-9][A-Z0-9_-]{2,29}$/.test(d.code)) bad.push([f.code, "3–30 letters or numbers; a dash or _ is fine, but not at the start. No spaces or other signs."]);
    else if (twin) bad.push([f.code, "There’s already a code “" + twin.code + "”. Codes aren’t case-sensitive, so each must be different."]);
    if (d.kind === "percent") {
      if (d.value === null) bad.push([f.value, "Type how many percent off, e.g. 10."]);
      else if (!(d.value >= 1 && d.value <= 100)) bad.push([f.value, "A whole number from 1 to 100."]);
    } else if (d.kind === "amount") {
      if (d.value === null) bad.push([f.value, "Type how much comes off in rupees, e.g. 1000."]);
      else if (!(d.value >= 1)) bad.push([f.value, "A whole number of rupees, e.g. 1000."]);
    }
    if (d.min_total !== null && !(d.min_total >= 1)) bad.push([f.min_total, "A whole number of rupees, e.g. 10000. Leave it empty for any order."]);
    if (d.starts_on && d.ends_on && d.ends_on < d.starts_on) bad.push([f.ends_on, "The last day can’t be before the first day."]);
    if (d.max_uses !== null && !(d.max_uses >= 1)) bad.push([f.max_uses, "A whole number, e.g. 50. Leave it empty for no limit."]);
    bad.forEach(function (x) { setFieldError(x[0], x[1]); });
    if (bad.length) {
      bad[0][0].focus();
      toast(bad.length === 1 ? "Not saved yet: " + bad[0][1].charAt(0).toLowerCase() + bad[0][1].slice(1) : "Not saved yet: please fix the " + bad.length + " boxes marked in red.", "error");
      return false;
    }
    return true;
  }
  async function savePromo() {
    var ed = promoEd;
    if (!ed || ed.saving) return;
    var d = collectPromo();
    if (!validatePromo(d)) return;
    ed.saving = true;
    var done = busyButton($("[data-promo-ed=save]", promoPanel), "Saving…");
    var r;
    try {
      if (ed.isNew) r = await withSignal(sb.from("promo_codes").insert(d).select("*"));
      else {
        r = await withSignal(sb.from("promo_codes").update(d).eq("id", ed.id).eq("updated_at", ed.original.updated_at).select("*"));
        if (!r.error && (!r.data || !r.data.length)) r = { error: { code: "none", message: "someone else changed this code while you were editing (or deleted it). Go back to the list and open it again" } };
      }
    } catch (err) { r = { error: err }; }
    ed.saving = false;
    done();
    if (promoEd !== ed) return;
    if (r.error) {
      if (String(r.error.code) === "23505") {
        setFieldError(ed.form.code, "There’s already a code like this (codes aren’t case-sensitive).");
        ed.form.code.focus();
        toast("Not saved: there’s already a code “" + d.code + "”.", "error");
      } else toast(r.error.code === "none" ? "Not saved: " + r.error.message + "." : friendly(r.error, "not saved"), "error");
      return;
    }
    var row = r.data[0];
    if (ed.isNew) data.promos.unshift(row);
    else data.promos[data.promos.indexOf(findPromo(ed.id))] = row;
    promoEd = null;
    renderPromos('[data-promo-id="' + row.id + '"] .prow__name');
    var st = promoState(row);
    toast("“" + row.code + "” " + (ed.isNew ? "added" : "saved") + ". " +
      (st.key === "live" ? "Customers can use it now." : st.key === "off" ? "It’s switched off, so customers can’t use it yet." : st.text + "."));
  }

  /* ------------------------------------------------------------------
     GIFT CARDS (Discounts → Gift cards; supabase/23_gift_cards.sql).
     The list never holds the full codes: "Show code" asks for one (and is
     logged). Nothing here writes a balance: the database does that, when an
     order is placed or cancelled.
     ------------------------------------------------------------------ */
  var gifts = { list: null, error: null, loading: false, q: "", newCode: null };
  var giftEd = null;         // the open gift card: {id, isNew, original, uses, form, saving, snapshot}
  var GIFT_COLS = "id, code_end, amount, balance, active, order_paid, expires_on, recipient_name, recipient_email, sender_name, message, send_on, " +
    "buyer_name, buyer_email, order_id, order_number, note, emailed_at, buyer_emailed_at, email_problem, created_at, updated_at";
  function giftDb() { return !!data.settings && Object.prototype.hasOwnProperty.call(data.settings, "gift_cards_on"); }
  function giftHidden(g) { return "CURV-••••-" + g.code_end; }
  function findGift(id) { return (gifts.list || []).filter(function (g) { return g.id === id; })[0] || null; }
  async function loadGifts() {
    if (!sb || isStaff() || !giftDb()) { if (discView === "gifts" && !giftEd) renderGifts(); return; }
    var r;
    try { r = await withSignal(sb.from("gift_cards").select(GIFT_COLS).order("created_at", { ascending: false }).limit(1000)); } catch (e) { r = { error: e }; }
    if (!currentUser) return;
    gifts.error = r.error || null;
    if (!r.error) gifts.list = r.data || [];
    if (discView === "gifts" && !giftEd) renderGifts();
  }
  /* {key, text}: live, used, expired, unpaid or off */
  function giftState(g) {
    if (!g.active) return { key: "off", text: "Switched off" };
    if (!g.order_paid) return { key: "off", text: "Stopped: order not paid" };
    if (g.expires_on < lkToday()) return { key: "ended", text: "Expired " + dayText(g.expires_on) };
    if (!g.balance) return { key: "full", text: "Fully used" };
    return { key: "live", text: "Working now" };
  }
  function giftEmailText(g) {
    if (!has(g.recipient_email)) return "No email address: give them the code yourself";
    if (g.emailed_at) return "Emailed " + when(g.emailed_at, true);
    if (g.email_problem === "unsubscribed") return "Not emailed: they unsubscribed from all emails. Give them the code another way";
    if (has(g.email_problem)) return "Not emailed yet (" + g.email_problem + "). It tries again every hour";
    if (g.send_on && g.send_on > lkToday()) return "To email on " + dayText(g.send_on);
    return "To email now (within the hour)";
  }
  function giftListHtml() {
    var q = gifts.q.trim().toLowerCase(), list = (gifts.list || []).filter(function (g) {
      return !q || [g.code_end, g.recipient_name, g.recipient_email, g.buyer_name, g.buyer_email, g.order_number, g.note].join(" ").toLowerCase().indexOf(q) >= 0;
    });
    return list.length ? list.map(function (g) {
      var st = giftState(g), nm = esc(giftHidden(g));
      return '<li class="prow prow--promo' + (st.key === "live" ? "" : " is-hidden-product") + '" data-gift-id="' + esc(g.id) + '">' +
        '<div class="prow__main">' +
          '<button class="prow__name promo-code" type="button" data-gift="edit">' + nm + "</button>" +
          '<p class="prow__meta"><strong>' + esc(formatPrice(g.balance)) + " left</strong> of " + esc(formatPrice(g.amount)) + ' <span class="badge ' + (st.key === "live" ? "badge--new" : "badge--hidden") + '">' + esc(st.text) + "</span></p>" +
          '<p class="prow__meta">' + (has(g.recipient_name) ? "For " + esc(g.recipient_name) + (has(g.recipient_email) ? " (" + esc(g.recipient_email) + ")" : "") + " · " : "") +
            (g.order_number ? "bought by " + esc(g.buyer_name) + ", order " + esc(g.order_number) : "made by hand") + " · until " + esc(dayText(g.expires_on)) + "</p>" +
          '<p class="prow__meta">' + esc(giftEmailText(g)) + (has(g.note) ? " · " + esc(g.note) : "") + "</p>" +
        "</div>" +
        '<div class="prow__shop"><label class="switch"><input type="checkbox" data-gift="active"' + (g.active ? " checked" : "") + ' aria-label="' + nm + ' is switched on"><span class="switch__text">On</span></label></div>' +
        '<div class="prow__actions"><button class="mini-btn" type="button" data-gift="edit" aria-label="Open ' + nm + '">Open</button></div>' +
      "</li>";
    }).join("") : '<li class="empty-list">' + (q ? "No gift card matches." : "No gift cards yet. They appear here when an order for one is marked paid, or when you make one yourself.") + "</li>";
  }
  function renderGifts(focusSel) {
    if (!promoPanel || !data.loaded || giftEd) return;
    var ready = giftDb(), s = data.settings || {};
    var head = '<div class="panel-head"><div><p class="eyebrow">Shop</p><h1 class="panel-title" tabindex="-1" data-promo-title>Discounts</h1></div>' +
      (ready ? '<div class="panel-actions"><button class="btn btn--solid" type="button" data-gift="new">' + icon("i-plus") + "Make a gift card</button></div>" : "") + "</div>" + discNav();
    if (!ready) {
      promoPanel.innerHTML = head + '<div class="notice"><p>To sell gift cards, first run <strong>supabase/23_gift_cards.sql</strong> in Supabase → SQL Editor and deploy the “notify” function again (see README → Gift cards), then reload this page.</p></div>';
      return;
    }
    var list = gifts.list || [], open = list.filter(function (g) { return giftState(g).key === "live"; });
    var owed = open.reduce(function (n, g) { return n + g.balance; }, 0);
    var bankOff = !payOn(s, "bank");
    promoPanel.innerHTML = head +
      (gifts.newCode ? '<div class="notice gift-new" role="status"><p>The gift card is made. Its code: <strong class="gift-code">' + esc(gifts.newCode.code) + "</strong> " +
        '<button class="mini-btn" type="button" data-gift="copy" data-code="' + esc(gifts.newCode.code) + '">Copy</button></p><p>' + (gifts.newCode.email ? "It’s also being emailed to " + esc(gifts.newCode.email) + (gifts.newCode.send_on && gifts.newCode.send_on > lkToday() ? " on " + esc(dayText(gifts.newCode.send_on)) : "") + "." : "Send it to them yourself: no email address was given.") + "</p></div>" : "") +
      '<p class="list-count">' + (gifts.list ? plural(list.length, "gift card") + ". " + (open.length ? "<strong>" + esc(formatPrice(owed)) + "</strong> is still to be spent on " + plural(open.length, "card") + "." : "Nothing is waiting to be spent.") : "Loading…") + "</p>" +
      (gifts.error ? '<div class="notice"><p>' + esc(capital(friendly(gifts.error, "the gift cards didn't load"))) + '</p><p><button class="text-btn" type="button" data-gift="reload">Try again</button></p></div>' : "") +
      (list.length ? '<div class="field gift-search"><label for="gift-q">Search</label><input id="gift-q" type="search" data-gift-q value="' + esc(gifts.q) + '" placeholder="Name, email, order number, last 4 letters…" autocomplete="off"></div>' : "") +
      '<ul class="plist" data-gift-list>' + (gifts.list ? giftListHtml() : "") + "</ul>" +
      '<form class="eform gift-settings" data-gift-settings novalidate autocomplete="off">' +
        section("gs", "Selling gift cards", "The “Gift cards” page and its links in the menu and footer. Cards already sold keep working when it’s off.",
          '<label class="switch"><input type="checkbox" name="on"' + (s.gift_cards_on ? " checked" : "") + '><span class="switch__text">Gift cards are on sale</span></label>' +
          (bankOff ? '<div class="notice"><p>Gift cards are paid by bank transfer, which is switched off in Site settings → Checkout, so nobody can buy one now.</p></div>' : "") +
          '<div class="grid-2">' +
            input("gs-min", "min", "Smallest amount (LKR)", String(s.gift_min), { inputmode: "numeric", max: 9 }) +
            input("gs-max", "max", "Largest amount (LKR)", String(s.gift_max), { inputmode: "numeric", max: 9 }) +
          "</div>" +
          '<p class="field__hint">Customers choose LKR 2,500, 5,000 or 10,000, or type their own amount between these two.</p>' +
          '<button class="btn btn--outline" type="submit" data-gift="save-settings">Save</button>') +
      "</form>";
    if (focusSel) { var el = $(focusSel, promoPanel); if (el && !el.disabled) el.focus(); }
  }
  async function saveGiftSettings(form) {
    var d = { gift_cards_on: form.on.checked, gift_min: promoNum(form.min.value), gift_max: promoNum(form.max.value) };
    [form.min, form.max].forEach(clearFieldError);
    if (!(d.gift_min >= 100)) { setFieldError(form.min, "A whole number, 100 or more."); form.min.focus(); return; }
    if (!(d.gift_max >= d.gift_min && d.gift_max <= 1000000)) { setFieldError(form.max, "A whole number from the smallest amount up to 1,000,000."); form.max.focus(); return; }
    var done = busyButton($("[data-gift=save-settings]", form), "Saving…"), r;
    try { r = await withSignal(sb.from("site_settings").update(d).eq("id", true).select("*")); } catch (e) { r = { error: e }; }
    done();
    if (r.error || !r.data || !r.data.length) { toast(friendly(r.error || { message: "nothing was saved" }, "not saved"), "error"); return; }
    data.settings = r.data[0];
    syncSettingsVersion();
    toast(d.gift_cards_on ? "Saved. Gift cards from " + formatPrice(d.gift_min) + " to " + formatPrice(d.gift_max) + " are on sale." : "Saved. Gift cards aren’t on sale now.");
  }
  async function giftCall(name, args) {
    var r;
    try { r = await withSignal(sb.rpc(name, args)); } catch (e) { r = { error: e }; }
    return r;
  }
  function giftProblem(err, doing) { return String((err && err.code) || "") === "CUGFT" ? capital(doing) + ": " + errText(err) : friendly(err, doing); }
  function keepGift(row) {
    var i = (gifts.list || []).findIndex(function (g) { return g.id === row.id; });
    if (i >= 0) gifts.list[i] = row; else gifts.list = [row].concat(gifts.list || []);
  }
  /* from an order: its gift card */
  async function showGiftOfOrder(number) {
    discView = "gifts"; gifts.newCode = null;
    openTab("discounts");
    await loadGifts();
    var g = (gifts.list || []).filter(function (x) { return x.order_number === number; })[0];
    if (g) openGift(g); else toast("The gift card of " + number + " wasn’t found. Reload the page and try again.", "error");
  }

  /* ---------- one gift card ---------- */
  function openGift(g) {
    var isNew = !g, src = g || { recipient_name: "", recipient_email: "", sender_name: "Curvana & Co", message: "", send_on: null, expires_on: "", note: "", active: true };
    gifts.newCode = null;
    var ed = giftEd = { isNew: isNew, id: g ? g.id : null, original: g ? clone(g) : null, saving: false, snapshot: "", uses: undefined };
    var st = g && giftState(g);
    promoPanel.innerHTML =
      '<div class="editor">' +
        '<div class="editor-head">' +
          '<button class="back-btn" type="button" data-gift="back">' + icon("i-arrow-l") + "All gift cards</button>" +
          '<h1 class="editor-title" tabindex="-1">' + (isNew ? "New gift card" : esc(giftHidden(g))) + "</h1>" +
          (g ? '<p class="order-sub">' + (g.order_number ? "Bought by " + esc(g.buyer_name) + (has(g.buyer_email) ? " (" + esc(g.buyer_email) + ")" : "") + ", order " + esc(g.order_number) : "Made by hand") + ", " + esc(when(g.created_at)) + ".</p>" : "") +
        "</div>" +
        '<form class="eform" data-gift-form novalidate autocomplete="off">' +
          (g ? section("g0", "Balance", "It changes by itself, when an order uses the card or is cancelled.",
            '<p class="gift-balance"><strong>' + esc(formatPrice(g.balance)) + "</strong> left of " + esc(formatPrice(g.amount)) + ' <span class="badge ' + (st.key === "live" ? "badge--new" : "badge--hidden") + '">' + esc(st.text) + "</span></p>" +
            '<div data-gift-uses><p class="field__hint" role="status">Loading what it was used for…</p></div>' +
            '<div class="gift-tools"><span data-gift-code></span><button class="btn btn--outline btn--sm" type="button" data-gift="code">Show the full code</button>' +
              (has(g.recipient_email) ? '<button class="btn btn--outline btn--sm" type="button" data-gift="resend">' + (g.emailed_at ? "Email it again" : "Email it now") + "</button>" : "") + "</div>" +
            '<p class="field__hint">' + esc(giftEmailText(g)) + "." + (has(g.buyer_email) ? " Buyer’s copy: " + (g.buyer_emailed_at ? "emailed " + esc(when(g.buyer_emailed_at, true)) : "not sent yet") + "." : "") + " Each look at the full code is in the activity log.</p>") : "") +
          section("g1", isNew ? "Amount &amp; dates" : "Dates", isNew ? "For a giveaway or to say sorry, for example. The code is made when you save." : "",
            (isNew ? input("gi-amount", "amount", "Amount (LKR)", "", { required: true, inputmode: "numeric", max: 9, placeholder: "e.g. 5000" }) : "") +
            '<div class="grid-2">' +
              input("gi-expires", "expires_on", "Last day it works", src.expires_on || "", { type: "date", hint: isNew ? "Empty: 1 year." : "" }) +
              (g && g.emailed_at ? "" : input("gi-send", "send_on", "Email it on", src.send_on || "", { type: "date", hint: "From 8 am. Empty: straight away." })) +
            "</div>" +
            (g ? '<label class="switch"><input type="checkbox" name="active"' + (src.active ? " checked" : "") + '><span class="switch__text">Switched on (it can be used)</span></label>' : "")) +
          section("g2", "Who it’s for", "All optional. With an email address, the card is emailed by itself.",
            '<div class="grid-2">' +
              input("gi-rname", "recipient_name", "Their name", src.recipient_name, { max: 80 }) +
              input("gi-remail", "recipient_email", "Their email", src.recipient_email || "", { type: "email", max: 254 }) +
            "</div>" +
            input("gi-sender", "sender_name", "From", src.sender_name, { max: 80 }) +
            '<div class="field"><label for="gi-message">Message</label><textarea id="gi-message" name="message" rows="3" maxlength="300">' + esc(src.message) + "</textarea></div>" +
            input("gi-note", "note", "Private note", src.note, { max: 200, placeholder: "e.g. Instagram giveaway, December", hint: "Only owners see this." })) +
          '<div class="savebar"><p class="savebar__state" data-gift-state></p><div class="savebar__actions">' +
            '<button class="btn btn--outline" type="button" data-gift="back">' + (isNew ? "Cancel" : "Close") + "</button>" +
            '<button class="btn btn--solid" type="submit" data-gift="save">' + (isNew ? "Make the gift card" : "Save") + "</button></div></div>" +
        "</form></div>";
    ed.form = $("[data-gift-form]", promoPanel);
    ed.snapshot = JSON.stringify(collectGift());
    refreshGiftState();
    window.scrollTo(0, 0);
    $(isNew ? "#gi-amount" : ".editor-title", promoPanel).focus();
    if (g) loadGiftUses(ed);
  }
  async function loadGiftUses(ed) {
    var r;
    try { r = await withSignal(sb.from("gift_card_uses").select("at, amount, balance_after, order_number").eq("gift_card_id", ed.id).order("id", { ascending: false }).limit(200)); } catch (e) { r = { error: e }; }
    var box = giftEd === ed && $("[data-gift-uses]", promoPanel);
    if (!box) return;
    box.innerHTML = r.error ? '<div class="notice"><p>' + esc(capital(friendly(r.error, "what it was used for didn't load"))) + "</p></div>"
      : !(r.data || []).length ? '<p class="field__hint">Not used yet.</p>'
      : '<div class="mtable-box"><table class="otable"><thead><tr><th scope="col">When</th><th scope="col">Order</th><th scope="col">Amount</th><th scope="col">Left</th></tr></thead><tbody>' + r.data.map(function (u) {
          return '<tr><td>' + esc(when(u.at, true)) + '</td><td data-label="Order">' + esc(u.order_number || "—") + '</td><td data-label="Amount">' + (u.amount < 0 ? "−" + esc(formatPrice(-u.amount)) : "+" + esc(formatPrice(u.amount)) + " (put back)") + '</td><td data-label="Left">' + esc(formatPrice(u.balance_after)) + "</td></tr>";
        }).join("") + "</tbody></table></div>";
  }
  function collectGift() {
    var f = giftEd && giftEd.form;
    if (!f) return {};
    var out = {
      expires_on: f.expires_on.value || null,
      send_on: f.send_on ? f.send_on.value || null : giftEd.original.send_on,
      recipient_name: f.recipient_name.value.trim(), recipient_email: f.recipient_email.value.trim(),
      sender_name: f.sender_name.value.trim(), message: f.message.value.trim(), note: f.note.value.trim()
    };
    if (f.amount) out.amount = promoNum(f.amount.value);
    if (f.active) out.active = f.active.checked;
    return out;
  }
  function giftDirty() { return !!giftEd && !!giftEd.form && JSON.stringify(collectGift()) !== giftEd.snapshot; }
  function refreshGiftState() {
    var el = $("[data-gift-state]", promoPanel);
    if (!giftEd || !el) return;
    var dirty = giftDirty();
    el.classList.toggle("is-dirty", dirty);
    el.textContent = dirty ? "You have unsaved changes." : giftEd.isNew ? "Not made yet." : "All changes saved.";
  }
  async function closeGift(force) {
    var ed = giftEd;
    if (!ed) return;
    if (!force && giftDirty() && !(await confirmDiscard())) return;
    giftEd = null;
    renderGifts(ed.isNew ? "[data-gift=new]" : '[data-gift-id="' + ed.id + '"] .prow__name');
    loadGifts();
  }
  async function saveGift() {
    var ed = giftEd;
    if (!ed || ed.saving) return;
    var d = collectGift(), f = ed.form, bad = [];
    $$("[aria-invalid]", f).forEach(clearFieldError);
    if (ed.isNew && !(d.amount >= 1 && d.amount <= 1000000)) bad.push([f.amount, "A whole number of rupees, up to 1,000,000."]);
    if (!ed.isNew && !d.expires_on) bad.push([f.expires_on, "Choose the last day it works."]);
    if (d.expires_on && ed.isNew && d.expires_on < lkToday()) bad.push([f.expires_on, "This day has already passed."]);
    if (d.expires_on && d.send_on && d.expires_on < d.send_on) bad.push([f.expires_on, "It would expire before it’s emailed."]);
    if (d.recipient_email && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(d.recipient_email)) bad.push([f.recipient_email, "This doesn’t look like an email address."]);
    if (bad.length) {
      bad.forEach(function (x) { setFieldError(x[0], x[1]); });
      bad[0][0].focus();
      toast("Not saved yet: please fix the " + plural(bad.length, "box", "boxes") + " marked in red.", "error");
      return;
    }
    ed.saving = true;
    var done = busyButton($("[data-gift=save]", f), "Saving…");
    var r = await giftCall("gift_card_save", { p_id: ed.id, p: d });
    ed.saving = false;
    done();
    if (giftEd !== ed) return;
    if (r.error || !r.data) {
      var hint = r.error && r.error.hint, box = hint && f[hint];
      if (box && box.id) { setFieldError(box, errText(r.error)); box.focus(); }
      toast(giftProblem(r.error || { message: "no answer" }, "not saved"), "error");
      return;
    }
    var row = clone(r.data), code = row.code;
    delete row.code;
    keepGift(row);
    giftEd = null;
    if (ed.isNew) gifts.newCode = { code: code, email: row.recipient_email, send_on: row.send_on };
    renderGifts('[data-gift-id="' + row.id + '"] .prow__name');
    if (ed.isNew) window.scrollTo(0, 0);
    toast(ed.isNew ? "Gift card of " + formatPrice(row.amount) + " made." : "Gift card saved.");
  }
  if (promoPanel) {
    promoPanel.addEventListener("click", async function (e) {
      var v = e.target.closest("[data-disc]");
      if (v) {
        if (promoEd || giftEd) return;
        discView = v.getAttribute("data-disc");
        gifts.newCode = null;
        renderPromos('[data-disc="' + discView + '"]');
        if (discView === "gifts") loadGifts(); else loadPromoUsage(true);
        return;
      }
      var b = e.target.closest("[data-gift]");
      if (!b) return;
      var act = b.getAttribute("data-gift"), ed = giftEd, r, done;
      if (act === "active" || act === "save" || act === "save-settings") return;     // "change" and "submit" handle these
      if (act === "new") { openGift(null); return; }
      if (act === "reload") { loadGifts(); return; }
      if (act === "back") { closeGift(false); return; }
      if (act === "copy") {
        try { await navigator.clipboard.writeText(b.getAttribute("data-code")); toast("Copied."); } catch (er) { toast("Couldn’t copy. Select the code and copy it.", "error"); }
        return;
      }
      if (act === "edit") {
        var row = b.closest("[data-gift-id]"), g = row && findGift(row.getAttribute("data-gift-id"));
        if (g) openGift(g);
        return;
      }
      if (!ed || ed.isNew) return;
      if (act === "code") {
        done = busyButton(b, "Getting it…");
        r = await giftCall("gift_card_code", { p_id: ed.id });
        done();
        if (giftEd !== ed) return;
        if (r.error || !r.data) { toast(giftProblem(r.error || { message: "no answer" }, "the code didn't load"), "error"); return; }
        $("[data-gift-code]", promoPanel).innerHTML = '<strong class="gift-code">' + esc(r.data) + '</strong> <button class="mini-btn" type="button" data-gift="copy" data-code="' + esc(r.data) + '">Copy</button>';
        b.hidden = true;
        $("[data-gift-code] button", promoPanel).focus();
      }
      if (act === "resend") {
        if (giftDirty()) { toast("Save your changes first, then email it.", "error"); return; }
        var ok = await confirmBox({ title: "Email the gift card now?", html: "<p>It goes to " + esc(ed.original.recipient_email) + " with the code and today’s balance.</p>", plain: "It goes to " + ed.original.recipient_email + ".", ok: "Email it", cancel: "Not now" });
        if (!ok || giftEd !== ed) return;
        done = busyButton(b, "Sending…");
        r = await giftCall("gift_card_resend", { p_id: ed.id });
        done();
        if (r.error || !r.data) { toast(giftProblem(r.error || { message: "no answer" }, "not sent"), "error"); return; }
        keepGift(r.data);
        if (giftEd === ed) openGift(r.data);
        toast("On its way to " + r.data.recipient_email + ". It can take a minute.");
      }
    });
    promoPanel.addEventListener("change", async function (e) {
      if (giftEd) { refreshGiftState(); return; }
      if (!e.target.matches("[data-gift=active]")) return;
      var box = e.target, row = box.closest("[data-gift-id]"), g = row && findGift(row.getAttribute("data-gift-id"));
      if (!g) return;
      var on = box.checked;
      box.disabled = true;
      var r = await giftCall("gift_card_active", { p_id: g.id, p_on: on });
      if (r.error || !r.data) toast(giftProblem(r.error || { message: "no answer" }, "not changed"), "error");
      else { keepGift(r.data); toast(giftHidden(g) + (on ? " is switched on." : " is switched off: it can’t be used until you switch it on again.")); }
      renderGifts('[data-gift-id="' + g.id + '"] [data-gift=active]');
    });
    promoPanel.addEventListener("input", function (e) {
      if (e.target.matches("[data-gift-q]")) { gifts.q = e.target.value; $("[data-gift-list]", promoPanel).innerHTML = giftListHtml(); return; }
      if (e.target.closest("[data-gift-form], [data-gift-settings]") && e.target.getAttribute("aria-invalid") === "true") clearFieldError(e.target);
      if (giftEd) refreshGiftState();
    });
    promoPanel.addEventListener("submit", function (e) {
      if (e.target.matches("[data-gift-settings]")) { e.preventDefault(); saveGiftSettings(e.target); }
      if (giftEd && e.target === giftEd.form) { e.preventDefault(); saveGift(); }
    });
  }

  /* ------------------------------------------------------------------
     SITE PHOTOS & HOME PAGE (06): hero slides, the category photos and
     Our story. The slides and Our story are saved in site_settings (only
     these columns, so this and Site settings never overwrite each other);
     the category photos are saved on the categories themselves.
     ------------------------------------------------------------------ */
  var homePanel = $("[data-panel=home]");
  var homeEd = null;
  var MAX_SLIDES = 6;
  /* the photo columns the old home page used: emptied on the first save, so
     their files can be deleted once nothing else uses them */
  var LEGACY_HOME_PHOTOS = ["hero_image", "plus_image", "plus_detail_image", "delivery_image", "story_detail_image", "banner_image"];

  function homeDb() { return !!data.settings && Object.prototype.hasOwnProperty.call(data.settings, "hero_slides"); }
  /* true once 08 has been run: the "NEW ARRIVAL" tile can have a photo */
  function tileDb() { return !!data.settings && Object.prototype.hasOwnProperty.call(data.settings, "new_arrival_image"); }
  /* true once 10 has been run (Our story's sentence can be changed here) */
  function statementDb() { return !!data.settings && Object.prototype.hasOwnProperty.call(data.settings, "story_statement"); }
  var STORY_MAX = 300;
  /* every home page photo saved in the settings */
  function homePhotoList(s) {
    if (!s) return [];
    var out = [];
    (Array.isArray(s.hero_slides) ? s.hero_slides : []).forEach(function (sl) { if (sl && sl.image) out.push(sl.image); });
    ["story_image", "new_arrival_image"].concat(LEGACY_HOME_PHOTOS).forEach(function (k) { if (s[k]) out.push(s[k]); });
    (Array.isArray(s.instagram_photos) ? s.instagram_photos : []).forEach(function (ph) { if (ph) out.push(ph); });
    return out;
  }
  function linkSuggestions() {
    var out = [["shop.html", "The whole shop"], ["shop/new", "New in"]];
    (data.categories || []).forEach(function (c) { out.push(["shop/" + c.slug, c.name]); });
    out.push(["size-guide.html", "Size guide"], ["#about", "Our story (on the home page)"], ["#contact", "Contact (on the home page)"]);
    return out;
  }

  /* the shapes the website cuts each home page photo to (the focus point previews) */
  var PREVIEW_HERO = [{ label: "Computer (1440 × 900)", w: 1440, h: 900 }, { label: "Phone (390 × 700)", w: 390, h: 700 }];
  var PREVIEW_STORY = [{ label: "Computer (1440 × 733)", w: 1440, h: 733 }, { label: "Phone (390 × 544)", w: 390, h: 544 }];
  var PREVIEW_TILE = [{ label: "Computer and phone (3 × 4)", w: 3, h: 4 }];
  var PREVIEW_BANNER = [{ label: "Home page, computer (1440 × 560)", w: 1440, h: 560 }, { label: "Home page, phone (390 × 320)", w: 390, h: 320 }, { label: "Top bar, computer (1440 × 44)", w: 1440, h: 44 }];
  var PREVIEW_CAT = [{ label: "Computer and phone (4 × 5)", w: 4, h: 5 }];

  function openHome() {
    if (!homePanel) return;
    if (homeEd) { homeEd.closed = true; discardUploads(homeEd); homeEd = null; }
    var head = '<div class="panel-head"><div><p class="eyebrow">Website</p><h1 class="panel-title" tabindex="-1">Site photos &amp; home page</h1></div>' +
      '<div class="panel-actions"><a class="mini-btn" href="/" target="_blank" rel="noopener">View the home page</a></div></div>';
    if (!data.settings) {
      homePanel.innerHTML = head + '<div class="notice"><p>Save the <strong>Site settings</strong> once first (WhatsApp number and so on), then come back here.</p></div>';
      return;
    }
    if (!homeDb() || !catDb()) {
      homePanel.innerHTML = head + '<div class="notice"><p>To edit the home page here, first run <strong>supabase/06_homepage.sql</strong> in Supabase → SQL Editor (see README → Categories and home page), then reload this page.</p></div>';
      return;
    }
    var s = data.settings;
    var ed = homeEd = { original: clone(s), catOriginal: clone(data.categories), uploads: new Set(), closed: false, saving: false, snapshot: "", slides: [], cats: [],
      banners: [], bannersWere: clone(data.banners || []) };
    homePanel.innerHTML = head +
      '<form class="eform" data-home-form novalidate autocomplete="off">' +
        '<datalist id="home-links">' + linkSuggestions().map(function (l) { return '<option value="' + esc(l[0]) + '">' + esc(l[1]) + "</option>"; }).join("") + "</datalist>" +
        section("h1", "Hero slides", "The full-screen photos at the top of the home page, edge to edge, with the logo and menu on top of them. They change every 7 seconds (never for visitors who turned animations off). Wide photos work best (about 2400 × 1400). Phones show a tall slice of the photo, so set each photo’s focus point (the part that must always show, such as a face) and check the two previews. Up to " + MAX_SLIDES + " slides.",
          '<ol class="ed-list" data-slides></ol>' +
          '<div><button class="btn btn--outline btn--sm" type="button" data-home-act="add-slide">' + icon("i-plus") + "Add a slide</button></div>") +
        section("h1b", "New arrival tile", "The first tile in “Just landed”, the same size as a product photo, with “NEW ARRIVAL” and a “View all” button written over it (a soft dark layer keeps them readable). A tall photo works best (about 3 × 4), with the piece in the middle. Without a photo the tile is dark and plain.",
          tileDb() ? '<div data-home-photo="tile"></div>'
            : '<div class="notice"><p>To add a photo here, first run <strong>supabase/08_new_arrival_tile.sql</strong> in Supabase → SQL Editor (see README → The home page and categories), then reload this page. Until then the tile shows without a photo.</p></div>') +
        section("h2", "Category photos", "The big photos under “Shop by category”. The home page shows the first four categories that are on the website, in the order set in Categories. A tall photo works best (about 4 × 5), with the piece in the middle; the name is written in the top-left corner.",
          '<ol class="ed-list ed-list--grid" data-home-cats></ol>' +
          '<p class="field__hint">To add, rename, reorder or hide a category, use the <strong>Categories</strong> tab.</p>') +
        section("h3", "Our story", "The full-width photo near the end of the home page, with one sentence over it that lights up word by word as visitors scroll. A wide photo works best (about 2400 × 1400); a soft dark layer keeps the writing readable.",
          '<div data-home-photo="story"></div>' +
          (statementDb()
            ? textarea("hm-statement", "story_statement", "Sentence", s.story_statement || "",
                "Shown in capitals. Put *stars* around key words, for example *curve* or *confident*: they’re shown in italics, a little bigger, with a hand-drawn line under them. One or two read best. Keep it to one or two sentences (up to " + STORY_MAX + " characters).", 4)
            : '<div class="notice"><p>To change the sentence, first run <strong>supabase/10_our_story_text.sql</strong> in Supabase → SQL Editor (see README → The home page and categories), then reload this page. Until then the home page shows: “Every body has a story. We design for every curve, so you can walk into any room feeling confident, comfortable and completely you.”</p></div>')) +
        section("h4", "Banners", "For Avurudu, Christmas, a sale or a notice. A banner shows in a <strong>thin bar at the very top of every page</strong>, as a <strong>banner on the home page</strong> (right under the hero slides), or both. Give it a start and an end and prepare it in advance: it appears and disappears by itself, and nobody can see it before its time. The bar takes turns between up to " + MAX_BARS + " messages, and visitors can close it (a closed message stays closed for them until you change its text). The home page shows one banner: the first in this list that is on.",
          data.banners
            ? '<ol class="ed-list" data-banners></ol>' +
              '<div><button class="btn btn--outline btn--sm" type="button" data-home-act="add-banner">' + icon("i-plus") + "Add a banner</button></div>"
            : '<div class="notice"><p>To use banners, first run <strong>supabase/22_banners_related.sql</strong> in Supabase → SQL Editor (see README → Banners and related products), then reload this page.</p></div>') +
        '<div class="savebar">' +
          '<p class="savebar__state" data-home-state></p>' +
          '<div class="savebar__actions">' +
            '<button class="btn btn--outline" type="button" data-home-act="cancel">Undo changes</button>' +
            '<button class="btn btn--solid" type="submit" data-home-act="save">Save home page</button>' +
          "</div>" +
        "</div>" +
      "</form>";
    ed.form = $("[data-home-form]", homePanel);
    (Array.isArray(s.hero_slides) ? s.hero_slides : []).slice(0, MAX_SLIDES).forEach(function (sl) { addSlide(sl); });
    var shown = data.categories.filter(function (c) { return c.visible; }).slice(0, 4).map(function (c) { return c.id; });
    var catList = $("[data-home-cats]", homePanel);
    data.categories.forEach(function (c) {
      var li = document.createElement("li");
      li.className = "dlv";
      var note = !c.visible ? "Hidden from the website" : shown.indexOf(c.id) >= 0 ? "On the home page" : "Not on the home page (only the first four are)";
      li.innerHTML = '<div data-cat-photo></div>';
      catList.appendChild(li);
      ed.cats.push({ id: c.id, photo: new HomePhoto({ root: $("[data-cat-photo]", li), key: "hc-" + c.id.slice(0, 8), value: c.image, folder: "site/categories", owner: ed,
        title: c.name, hint: note, maxW: 1600, shape: "portrait", onChange: refreshHomeState, previews: PREVIEW_CAT }) });
    });
    ed.story = new HomePhoto({ root: $('[data-home-photo="story"]', homePanel), key: "story", value: s.story_image, folder: "site/story", owner: ed,
      title: "Our story photo", maxW: 2400, shape: "wide", onChange: refreshHomeState, previews: PREVIEW_STORY });
    if (tileDb()) {
      ed.tile = new HomePhoto({ root: $('[data-home-photo="tile"]', homePanel), key: "tile", value: s.new_arrival_image, folder: "site/new-arrival", owner: ed,
        title: "New arrival photo", maxW: 1600, shape: "portrait", missing: "No photo yet. The website shows a plain dark tile.", onChange: refreshHomeState, previews: PREVIEW_TILE });
    }
    (data.banners || []).forEach(function (b) { addBanner(b); });
    renumberHome();
    renumberBanners();
    ed.snapshot = JSON.stringify(collectHome());
    refreshHomeState();
  }

  /* ---------- banners (22): each one a row of its own table, saved with the "Save home page" button ---------- */
  var MAX_BANNERS = 20, MAX_BARS = 3, BANNER_TEXT_MAX = 140;
  var BANNER_PLACES = [["bar", "Top bar, on every page"], ["home", "Home page, under the hero"], ["both", "Both"]];
  function addBanner(b, focus) {
    var ed = homeEd, isNew = !b, key = uuid().slice(0, 8), li = document.createElement("li");
    b = b || { id: uuid(), place: "bar", text: "", link: "", photo: {}, starts_at: null, ends_at: null, is_on: true };
    li.className = "dlv banner-row";
    li.setAttribute("data-row", key);
    var when = function (name, label, iso, hint) {
      var id = "bn-" + key + "-" + name;
      return '<div class="field"><label for="' + id + '">' + label + ' <span class="field__opt">(Sri Lanka time)</span></label>' +
        '<input id="' + id + '" name="' + name + '" type="datetime-local" value="' + esc(lkInputValue(iso)) + '" aria-describedby="' + id + "-err " + id + '-hint">' +
        '<p class="field__error" id="' + id + '-err"></p><p class="field__hint" id="' + id + '-hint">' + hint + "</p></div>";
    };
    li.innerHTML =
      '<div class="dlv__head"><h3 class="dlv__title"><span data-row-title></span> <span class="badge" data-banner-badge></span></h3>' +
        '<div class="dlv__tools">' +
          '<button class="mini-btn mini-btn--icon" type="button" data-row-act="up">' + icon("i-up") + "</button>" +
          '<button class="mini-btn mini-btn--icon" type="button" data-row-act="down">' + icon("i-down") + "</button>" +
          '<button class="mini-btn mini-btn--danger" type="button" data-row-act="remove">Remove</button>' +
        "</div></div>" +
      '<label class="switch"><input type="checkbox" name="is_on"' + (b.is_on ? " checked" : "") + '><span class="switch__text">On (shows between its start and its end)</span></label>' +
      '<p class="launch-note" data-banner-note></p>' +
      input("bn-" + key + "-text", "text", "Text", b.text, { required: true, max: BANNER_TEXT_MAX, placeholder: "e.g. Happy Avurudu! Free delivery until 14 April", hint: "Short is best: the bar on a phone fits about 60 letters on two lines." }) +
      '<div class="grid-2">' +
        '<div class="field"><label for="bn-' + key + '-place">Where it shows</label><select id="bn-' + key + '-place" name="place">' +
          BANNER_PLACES.map(function (x) { return '<option value="' + x[0] + '"' + (b.place === x[0] ? " selected" : "") + ">" + x[1] + "</option>"; }).join("") + "</select></div>" +
        input("bn-" + key + "-link", "link", "Link (optional)", b.link, { max: 300, list: "home-links", placeholder: "shop/new", hint: "Pick one from the list, or paste a web address. On the home page a banner with a link gets a “Discover” button." }) +
      "</div>" +
      '<div class="grid-2">' +
        when("starts_at", "Starts", b.starts_at, "Empty: straight away.") +
        when("ends_at", "Ends", b.ends_at, "Empty: until you switch it off.") +
      "</div>" +
      '<div data-banner-photo></div>';
    $("[data-banners]", homePanel).appendChild(li);
    var row = { key: key, id: b.id, li: li };
    row.photo = new HomePhoto({ root: $("[data-banner-photo]", li), key: "bn-" + key, value: b.photo, folder: "site/banners", owner: ed,
      title: "Photo (optional)", label: "banner photo", hint: "On the home page it fills the banner; a wide photo works best (about 2400 × 1000). In the top bar only a thin strip shows, darkened behind the words. A soft dark layer keeps the writing readable, so use a photo without words in it.",
      missing: "No photo. The banner is dark and plain.", maxW: 2400, shape: "wide", onChange: refreshHomeState, previews: PREVIEW_BANNER });
    ed.banners.push(row);
    if (focus) { renumberBanners(); $("#bn-" + key + "-text").focus(); }
  }
  function renumberBanners() {
    var ed = homeEd, list = $("[data-banners]", homePanel);
    if (!ed || !list) return;
    var n = ed.banners.length;
    ed.banners.forEach(function (r, i) {
      var title = "Banner " + (i + 1);
      $("[data-row-title]", r.li).textContent = title;
      var up = $("[data-row-act=up]", r.li), down = $("[data-row-act=down]", r.li);
      up.setAttribute("aria-label", "Move " + title.toLowerCase() + " up"); up.disabled = i === 0;
      down.setAttribute("aria-label", "Move " + title.toLowerCase() + " down"); down.disabled = i === n - 1;
      $("[data-row-act=remove]", r.li).setAttribute("aria-label", "Remove " + title.toLowerCase());
    });
    $("[data-home-act=add-banner]", homePanel).disabled = n >= MAX_BANNERS;
    if (n) list.removeAttribute("data-empty"); else list.setAttribute("data-empty", "No banners.");
  }
  /* the boxes of one banner (dates: database time, null = empty, false = not a time) */
  function readBanner(r) {
    var box = function (name) { return $('[name="' + name + '"]', r.li); };
    var time = function (name) { var el = box(name); return el.validity && el.validity.badInput ? false : isoFromLkInput(el.value); };
    return { id: r.id, place: box("place").value, text: box("text").value.replace(/\s+/g, " ").trim(), link: box("link").value.trim(), photo: r.photo.value(),
      starts_at: time("starts_at"), ends_at: time("ends_at"), is_on: box("is_on").checked };
  }
  /* under each banner: what visitors see of it, with the boxes as they are now */
  function refreshBannerNotes() {
    var ed = homeEd, now = Date.now(), bars = 0, homes = 0;
    if (!ed) return;
    ed.banners.forEach(function (r) {
      var b = readBanner(r), s = b.starts_at ? Date.parse(b.starts_at) : 0, e = b.ends_at ? Date.parse(b.ends_at) : Infinity;
      var badge = $("[data-banner-badge]", r.li), note = $("[data-banner-note]", r.li), k, name, text;
      if (b.starts_at === false || b.ends_at === false || e <= s) { k = "hidden"; name = "Check the dates"; text = e <= s ? "The end is before the start." : "Choose a day and a time, or clear the box."; }
      else if (e <= now) { k = "hidden"; name = "Ended"; text = "It ended on " + launchText(b.ends_at, true) + ". Visitors don’t see it. Change the dates to use it again."; }
      else if (!b.is_on) { k = "hidden"; name = "Off"; text = "It’s switched off, so visitors don’t see it" + (s > now ? ", also not on " + launchText(b.starts_at, true) + ". Switch it on to schedule it." : "."); }
      else if (s > now) { k = "soon"; name = "Scheduled"; text = "It appears on " + launchText(b.starts_at, true) + (b.ends_at ? " and disappears on " + launchText(b.ends_at, true) + "." : " and stays until you switch it off."); }
      else {
        k = "wait"; name = "On now";
        text = "Visitors see it now" + (b.ends_at ? ", until " + launchText(b.ends_at, true) + "." : ", until you switch it off.");
        var over = [];
        if (b.place !== "home" && ++bars > MAX_BARS) over.push("the bar already has " + MAX_BARS + " messages");
        if (b.place !== "bar" && ++homes > 1) over.push("the home page already shows a banner above this one");
        if (over.length) text += " But " + over.join(", and ") + ", so it waits there. Move it up to show it instead.";
      }
      badge.className = "badge badge--" + k; badge.textContent = name;
      note.classList.toggle("is-warning", name === "Check the dates" || (name === "Off" && s > now));
      if (note.textContent !== text) note.textContent = text;
    });
  }
  /* save the banners that were added, changed, moved or removed, one by one; returns an error or null */
  async function saveBanners(ed, list) {
    var same = function (a, b) { return (a ? Date.parse(a) : 0) === (b ? Date.parse(b) : 0); };
    for (var i = 0; i < list.length; i++) {
      var d = list[i], was = ed.bannersWere.filter(function (x) { return x.id === d.id; })[0], q;
      d.position = i + 1;
      if (was && was.place === d.place && was.text === d.text && was.link === d.link && was.is_on === d.is_on && was.position === d.position &&
        same(was.starts_at, d.starts_at) && same(was.ends_at, d.ends_at) && JSON.stringify(sortedPhoto(was.photo)) === JSON.stringify(sortedPhoto(d.photo))) continue;
      try {
        q = was ? await withSignal(sb.from("banners").update(d).eq("id", d.id).eq("updated_at", was.updated_at).select("*"))
          : await withSignal(sb.from("banners").upsert(d).select("*"));     // upsert: trying again after a lost answer doesn't add it twice
      } catch (e1) { q = { error: e1 }; }
      if (q.error || !q.data || !q.data.length) return q.error || { code: "none", message: "banner " + (i + 1) + " was changed or deleted somewhere else meanwhile. Copy its text, then reload the page" };
      ed.bannersWere = ed.bannersWere.filter(function (x) { return x.id !== d.id; }).concat(q.data[0]);
      data.banners = data.banners.filter(function (x) { return x.id !== d.id; }).concat(clone(q.data[0]));
    }
    var gone = ed.bannersWere.filter(function (x) { return !list.some(function (d) { return d.id === x.id; }); }).map(function (x) { return x.id; });
    if (gone.length) {
      var r;
      try { r = await withSignal(sb.from("banners").delete().in("id", gone).select("id")); } catch (e2) { r = { error: e2 }; }
      if (r.error) return r.error;
      var kept = function (x) { return gone.indexOf(x.id) < 0; };
      ed.bannersWere = ed.bannersWere.filter(kept);
      data.banners = data.banners.filter(kept);
    }
    data.banners.sort(function (a, b) { return a.position - b.position; });
    return null;
  }
  /* the database gives a photo's keys back in its own order */
  function sortedPhoto(ph) { ph = ph || {}; return Object.keys(ph).sort().map(function (k) { return [k, ph[k]]; }); }

  function addSlide(sl, focus) {
    var ed = homeEd, key = uuid().slice(0, 8), ol = $("[data-slides]", homePanel);
    sl = sl || {};
    var li = document.createElement("li");
    li.className = "dlv";
    li.setAttribute("data-row", key);
    li.innerHTML =
      '<div class="dlv__head"><h3 class="dlv__title" data-row-title></h3>' +
        '<div class="dlv__tools">' +
          '<button class="mini-btn mini-btn--icon" type="button" data-row-act="up">' + icon("i-up") + "</button>" +
          '<button class="mini-btn mini-btn--icon" type="button" data-row-act="down">' + icon("i-down") + "</button>" +
          '<button class="mini-btn mini-btn--danger" type="button" data-row-act="remove">Remove</button>' +
        "</div></div>" +
      '<div data-slide-photo></div>' +
      '<div class="grid-2">' +
        input("sl-" + key + "-cta", "cta", "Button text", sl.cta || "", { required: true, max: 40, placeholder: "e.g. Shop now" }) +
        input("sl-" + key + "-link", "link", "Button link", sl.link || "", { max: 300, list: "home-links", placeholder: "shop.html",
          hint: "Pick one from the list, or paste a web address. Empty: the whole shop." }) +
      "</div>" +
      '<div class="grid-2">' +
        input("sl-" + key + "-headline", "headline", "Small headline (optional)", sl.headline || "", { max: 80, placeholder: "e.g. The linen edit",
          hint: "Shown above the button in small white capitals." }) +
      "</div>";
    ol.appendChild(li);
    var row = { key: key, li: li };
    row.photo = new HomePhoto({ root: $("[data-slide-photo]", li), key: "sl-" + key, value: sl.image, folder: "site/hero", owner: ed,
      label: "slide photo", maxW: 2400, shape: "wide", onChange: refreshHomeState,
      // the old "Keep in view" (top / middle / bottom) is where the marker starts, so nothing changes until it's moved
      focusFrom: legacyFocus(sl.focus), previews: PREVIEW_HERO });
    ed.slides.push(row);
    if (focus) { renumberHome(); $("#sl-" + key + "-cta").focus(); }
  }
  /* numbers, button labels and arrows after adding, moving or removing a slide */
  function renumberHome() {
    var ed = homeEd;
    if (!ed) return;
    var n = ed.slides.length;
    ed.slides.forEach(function (r, i) {
      var title = "Slide " + (i + 1);
      $("[data-row-title]", r.li).textContent = title;
      var up = $("[data-row-act=up]", r.li), down = $("[data-row-act=down]", r.li), rm = $("[data-row-act=remove]", r.li);
      up.setAttribute("aria-label", "Move " + title.toLowerCase() + " up"); up.disabled = i === 0;
      down.setAttribute("aria-label", "Move " + title.toLowerCase() + " down"); down.disabled = i === n - 1;
      rm.setAttribute("aria-label", "Remove " + title.toLowerCase());
    });
    var as = $("[data-home-act=add-slide]", homePanel);
    if (as) as.disabled = n >= MAX_SLIDES;
    var list = $("[data-slides]", homePanel);
    if (!n) list.setAttribute("data-empty", "No slides: the home page shows one plain slide with “Shop now”.");
    else list.removeAttribute("data-empty");
  }

  function collectHome() {
    var ed = homeEd;
    if (!ed || !ed.form || !ed.story) return {};
    var val = function (li, name) { var el = $('[name="' + name + '"]', li); return el ? el.value.trim() : ""; };
    var cats = {};
    ed.cats.forEach(function (r) { cats[r.id] = r.photo.value(); });
    var out = {
      hero_slides: ed.slides.map(function (r) {
        return { image: r.photo.value(), cta: val(r.li, "cta"), link: val(r.li, "link"), headline: val(r.li, "headline") };
      }),
      story_image: ed.story.value(),
      cats: cats
    };
    if (ed.form.story_statement) out.story_statement = ed.form.story_statement.value.replace(/\s+/g, " ").trim();
    if (ed.tile) out.new_arrival_image = ed.tile.value();
    out.banners = ed.banners.map(readBanner);
    return out;
  }
  function homeBusy() {
    var ed = homeEd;
    if (!ed || !ed.story) return 0;
    var n = ed.story.busy + (ed.tile ? ed.tile.busy : 0);
    ed.slides.forEach(function (r) { n += r.photo.busy; });
    ed.cats.forEach(function (r) { n += r.photo.busy; });
    ed.banners.forEach(function (r) { n += r.photo.busy; });
    return n;
  }
  function homeDirty() {
    return !!homeEd && !!homeEd.story && (homeBusy() > 0 || JSON.stringify(collectHome()) !== homeEd.snapshot);
  }
  var homeTimer = 0;
  function refreshHomeState() {
    if (homeTimer) return;
    homeTimer = requestAnimationFrame(function () {
      homeTimer = 0;
      var el = $("[data-home-state]", homePanel);
      if (!homeEd || !el) return;
      var dirty = homeDirty();
      el.classList.toggle("is-dirty", dirty);
      el.textContent = homeBusy() ? "Photos are still uploading…" : dirty ? "You have unsaved changes." : "All changes saved.";
      refreshBannerNotes();
    });
  }
  /* after a change in the Categories tab: show it here too, unless there are unsaved changes */
  function refreshHomeIfClean() { if (homeEd && !homeDirty()) openHome(); }

  if (homePanel) {
    homePanel.addEventListener("input", function (e) {
      if (e.target.getAttribute("aria-invalid") === "true") clearFieldError(e.target);
      refreshHomeState();
    });
    homePanel.addEventListener("change", refreshHomeState);
    homePanel.addEventListener("submit", function (e) {
      if (!homeEd || e.target !== homeEd.form) return;
      e.preventDefault();
      saveHome();
    });
    homePanel.addEventListener("click", async function (e) {
      var ed = homeEd, b = e.target.closest("[data-home-act], [data-row-act]");
      if (!ed || !b) return;
      var act = b.getAttribute("data-home-act");
      if (act === "add-banner") { if (ed.banners.length < MAX_BANNERS) addBanner(null, true); refreshHomeState(); return; }
      if (act === "add-slide") { if (ed.slides.length < MAX_SLIDES) addSlide({ link: "shop.html" }, true); refreshHomeState(); return; }
      if (act === "cancel") {
        if (!homeDirty()) { toast("There are no changes to undo."); return; }
        var ok = await confirmBox({
          title: "Undo your changes?",
          html: "<p>The home page goes back to how it was last saved. Photos you uploaded since then are removed.</p>",
          plain: "The home page goes back to how it was last saved.",
          ok: "Undo changes", cancel: "Keep editing", danger: true
        });
        if (ok) { openHome(); toast("Changes undone."); }
        return;
      }
      act = b.getAttribute("data-row-act");
      if (!act) return;
      var li = b.closest("[data-row]"), key = li.getAttribute("data-row"), isBanner = !!li.closest("[data-banners]"), rows = isBanner ? ed.banners : ed.slides;
      var i = rows.findIndex(function (r) { return r.key === key; }), row = rows[i];
      if (i < 0) return;
      if (act === "remove") {
        row.photo.forget();
        rows.splice(i, 1);
        li.remove();
        renumberHome();
        renumberBanners();
        var next = rows[i] || rows[i - 1];
        if (next) $("[data-row-act=remove]", next.li).focus();
        else $(isBanner ? "[data-home-act=add-banner]" : "[data-home-act=add-slide]", homePanel).focus();
        toast((isBanner ? "Banner" : "Slide") + " removed. Save to make it final, or Undo changes to get it back.");
      } else {
        var j = act === "up" ? i - 1 : i + 1;
        if (j < 0 || j >= rows.length) return;
        rows.splice(j, 0, rows.splice(i, 1)[0]);
        li.parentNode.insertBefore(li, act === "up" ? rows[j + 1].li : rows[j - 1].li.nextSibling);
        renumberHome();
        renumberBanners();
        var same = $("[data-row-act=" + act + "]", li);
        (same.disabled ? $("[data-row-act=" + (act === "up" ? "down" : "up") + "]", li) : same).focus();
      }
      refreshHomeState();
    });
  }

  async function saveHome() {
    var ed = homeEd;
    if (!ed || ed.saving) return;
    if (homeBusy()) { toast("Wait for the photos to finish uploading, then save.", "error"); return; }
    var f = ed.form, d = collectHome(), bad = [];
    $$("[aria-invalid]", f).forEach(clearFieldError);
    d.hero_slides.forEach(function (sl, i) {
      var li = ed.slides[i].li;
      if (!sl.cta) bad.push([$('[name="cta"]', li), "Type the button text, e.g. Shop now."]);
      var why = badLink(sl.link);
      if (why) bad.push([$('[name="link"]', li), why]);
    });
    if (typeof d.story_statement === "string") {
      var st = d.story_statement, box = f.story_statement;
      if (!st.replace(/\*/g, "").trim()) bad.push([box, "Type the sentence shown over the Our story photo."]);
      else if (st.length > STORY_MAX) bad.push([box, "Make it shorter: up to " + STORY_MAX + " characters (now " + st.length + ")."]);
      else if ((st.match(/\*/g) || []).length % 2) bad.push([box, "A key word is missing a star: put one * before it and one after it, like *curve*."]);
      else if (/\*\s*\*/.test(st)) bad.push([box, "There are two stars with no word between them. Remove them, or put a word between, like *curve*."]);
    }
    d.banners.forEach(function (b, i) {
      var li = ed.banners[i].li, at = function (name) { return $('[name="' + name + '"]', li); }, why = badLink(b.link) || (/\\/.test(b.link) ? "Use / in a link, not \\." : "");
      if (!b.text) bad.push([at("text"), "Type the text of this banner."]);
      if (why) bad.push([at("link"), why]);
      ["starts_at", "ends_at"].forEach(function (k) { if (b[k] === false) bad.push([at(k), "Choose a day and a time, or clear the box."]); });
      if (b.starts_at && b.ends_at && b.ends_at <= b.starts_at) bad.push([at("ends_at"), "The end must be after the start."]);
    });
    if (bad.length) {
      bad.forEach(function (x) { setFieldError(x[0], x[1]); });
      bad[0][0].focus();
      toast("Not saved yet: please fix the " + plural(bad.length, "box", "boxes") + " marked in red.", "error");
      return;
    }
    var catImages = d.cats, bannerRows = d.banners, bannersBefore = clone(data.banners || []), bannerErr = false;
    delete d.cats;
    delete d.banners;
    d.hero_slides.forEach(function (sl) { if (!sl.link) sl.link = "shop.html"; });
    // the old home page's photo columns aren't used any more: empty them
    LEGACY_HOME_PHOTOS.forEach(function (k) {
      var v = ed.original[k];
      if (Object.prototype.hasOwnProperty.call(ed.original, k) && v && typeof v === "object" && Object.keys(v).length) d[k] = {};
    });
    ed.saving = true;
    var done = busyButton($("[data-home-act=save]", homePanel), "Saving…");
    var r, err = null, beforeCats = {};
    try {
      r = await withSignal(sb.from("site_settings").update(d).eq("id", true).eq("updated_at", ed.original.updated_at).select("*"));
      if (!r.error && (!r.data || !r.data.length)) {
        r = { error: { code: "none", message: "the settings were saved somewhere else while you were editing. Copy anything you need, then reload the page" } };
      }
    } catch (e1) { r = { error: e1 }; }
    if (!r.error) {
      data.settings = r.data[0];
      syncSettingsVersion();
      // then the category photos that changed, one by one
      for (var k = 0; k < ed.catOriginal.length && !err; k++) {
        var c0 = ed.catOriginal[k], img = catImages[c0.id];
        if (!img || JSON.stringify(img) === JSON.stringify(c0.image || {})) continue;
        var live = findCategory(c0.id), q;
        if (!live) continue;                                    // deleted in the meantime
        try { q = await withSignal(sb.from("categories").update({ image: img }).eq("id", c0.id).eq("updated_at", live.updated_at).select("*")); }
        catch (e2) { q = { error: e2 }; }
        if (q.error || !q.data || !q.data.length) { err = q.error || { code: "none", message: "“" + c0.name + "” was changed in the Categories tab meanwhile. Reload the page and set its photo again" }; break; }
        beforeCats[c0.id] = live.image;
        data.categories[data.categories.indexOf(live)] = q.data[0];
        ed.catOriginal[k] = clone(q.data[0]);
      }
      if (!err && data.banners) { err = await saveBanners(ed, bannerRows); bannerErr = !!err; }
    }
    ed.saving = false;
    done();
    if (homeEd !== ed) return;
    if (r.error) {
      toast(r.error.code === "none" ? "Not saved: " + r.error.message + "." : friendly(r.error, "not saved"), "error");
      return;
    }
    var before = ed.original;
    ed.original = clone(data.settings);
    var used = pathsInUse(), gone = [];
    var addGone = function (ph) { photoFiles(ph).forEach(function (p) { if (!used.has(p) && gone.indexOf(p) < 0) gone.push(p); }); };
    homePhotoList(before).forEach(addGone);
    Object.keys(beforeCats).forEach(function (id) { addGone(beforeCats[id]); });
    bannersBefore.forEach(function (b) { addGone(b.photo); });
    if (!err) {
      ed.uploads.forEach(function (p) { if (!used.has(p) && gone.indexOf(p) < 0) gone.push(p); });
      ed.uploads.clear();
    }
    removeFiles(gone);
    if (!catEd) renderCategories();
    if (err) {
      toast((bannerErr ? "The rest is saved, but the banners aren’t (or not all of them): " : "The slides and Our story are saved, but a category photo isn’t: ") + (err.code === "none" ? err.message : friendly(err)) + ".", "error");
      refreshHomeState();
      return;
    }
    ed.snapshot = JSON.stringify(collectHome());
    refreshHomeState();
    toast("Home page saved. Visitors see it the next time they open the website.");
  }

  /* both editors save the same settings row, each only its own columns: after
     one saves, the other one's "last saved" time moves on, so it can still save */
  function syncSettingsVersion() {
    var at = data.settings && data.settings.updated_at;
    if (!at) return;
    if (settingsEd && settingsEd.original) settingsEd.original.updated_at = at;
    if (homeEd && homeEd.original) homeEd.original.updated_at = at;
  }

  /* ------------------------------------------------------------------
     ORDERS
     Placed by customers on checkout.html (through the database function
     place_order, see supabase/04_cart_checkout_orders.sql). Here you
     confirm them, mark them paid, ship them, and keep private notes.
     Changing the progress to Confirmed takes the pieces off the stock
     counts (only for sizes you count); Cancelled, or back to Requested,
     puts them back. The database does this, not this page.
     ------------------------------------------------------------------ */
  var ORDER_STATUS = {
    requested: { label: "Requested", hint: "Saved on the website. Check it, then confirm it with the customer on WhatsApp." },
    confirmed: { label: "Confirmed", hint: "Agreed with the customer. Stock counts go down now." },
    shipped:   { label: "Shipped", hint: "Handed to the courier." },
    delivered: { label: "Delivered", hint: "The customer has it." },
    cancelled: { label: "Cancelled", hint: "Won't go ahead. Counted stock goes back." }
  };
  var ORDER_STATUS_KEYS = ["requested", "confirmed", "shipped", "delivered", "cancelled"];
  var PAY_STATUS = { unpaid: "Unpaid", paid: "Paid", refunded: "Refunded" };
  var PAY_METHOD = { whatsapp: "Agree on WhatsApp", cod: "Cash on delivery", bank: "Bank transfer", card: "Card", gift: "Gift card" };
  var ORDERS_REFRESH_MS = 60000;

  var orders = { list: [], loaded: false, loading: false, error: null, known: null, slips: null, costs: null };   // known: the order ids seen so far, to spot new ones
  // slips: { order id: [payment slips] } once 15 is run (null before, or if they didn't load)
  var selectedOrders = new Set();   // ticked in the Orders list (for "Change progress" and "Print invoices")
  var orderFilter = { q: "", status: "", pay: "" };
  var orderEd = null;          // the open order, if any
  var ordersPanel = $("[data-panel=orders]");

  function money(n) { return n == null ? "to be confirmed" : "LKR " + Number(n).toLocaleString("en-LK"); }
  function when(iso, withTime) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    var o = { day: "numeric", month: "short", year: "numeric" };
    if (withTime) { o.hour = "2-digit"; o.minute = "2-digit"; }
    return d.toLocaleString("en-GB", o);
  }
  /* true once supabase/04_cart_checkout_orders.sql has been run */
  function checkoutColumns() {
    if (orders.list.length) return Object.prototype.hasOwnProperty.call(orders.list[0], "payment_status");
    return !!data.settings && Object.prototype.hasOwnProperty.call(data.settings, "delivery_options");
  }
  function isNewOrder(o) { return o.seen_at === null; }        // undefined before 04 is run: nothing is "new"
  /* gift cards (23): an order that BUYS one has o.gift; one that was paid with one has o.gift_used */
  function dueOf(o) { return o.total == null ? null : Math.max(0, o.total - (Number(o.gift_used) || 0)); }      // left to pay after the gift card
  function itemLabel(o, it) {
    if (it.kind === "gift_card") return "Gift card" + (o.gift ? " for " + o.gift.recipient_name : "");
    return it.name + " (" + (has(it.colour) ? it.colour + ", " : "") + it.size + ")" + (it.qty > 1 ? " × " + it.qty : "");
  }
  function whatText(o) { return (o.gift ? "" : plural(orderPieces(o), "piece") + ": ") + (o.items || []).map(function (it) { return itemLabel(o, it); }).join(", "); }
  function orderPieces(o) { return (o.items || []).reduce(function (n, it) { return n + (Number(it.qty) || 1); }, 0); }
  function itemsText(o, sep, prices) {
    return (o.items || []).map(function (it) {
      if (it.kind === "gift_card") return itemLabel(o, it);
      return it.name + (has(it.code) ? " [" + it.code + "]" : "") + (has(it.colour) ? ", colour " + it.colour : "") +
        ", size " + it.size + " × " + (it.qty || 1) +
        (prices && typeof it.was_price === "number" && typeof it.price === "number" && it.was_price > it.price ? " (sale " + money(it.price) + ", was " + money(it.was_price) + ")" : "");
    }).join(sep || "; ");
  }
  function waNumberOf(phone) {
    var d = String(phone || "").replace(/\D/g, "");
    if (/^0094/.test(d)) d = d.slice(2);
    if (/^0\d{9}$/.test(d)) d = "94" + d.slice(1);
    else if (/^7\d{8}$/.test(d)) d = "94" + d;
    return d;
  }
  function waToCustomer(o) {
    var first = String(o.customer_name || "").trim().split(/\s+/)[0] || "there";
    var text = "Hello " + first + ", this is Curvana & Co about your order " + o.order_number +
      ((o.items || []).length ? " (" + itemsText(o, "; ") + ")" : "") + ". ";
    return "https://wa.me/" + waNumberOf(o.customer_phone) + "?text=" + encodeURIComponent(text);
  }
  /* Where an order is, in four steps (Overview → Order pipeline, and the Orders filter):
       awaiting  Awaiting payment: requested or confirmed, not paid yet (bank transfer, or agree on WhatsApp)
       topack    To pack: requested or confirmed, and paid (or cash on delivery: paid when it arrives)
       shipped   Shipped
       delivered Done
     Cancelled orders are in none of them. */
  var STAGES = {
    awaiting: { label: "Awaiting payment", chip: "awaiting" },
    topack: { label: "To pack", chip: "paid" },
    shipped: { label: "Shipped", chip: "shipped" },
    delivered: { label: "Done", chip: "delivered" }
  };
  function orderStage(o) {
    if (o.status === "cancelled") return "cancelled";
    if (o.status === "shipped" || o.status === "delivered") return o.status;
    if (o.gift && o.payment_status === "paid") return "delivered";      // a gift card is emailed by itself: nothing to pack
    return o.payment_status === "paid" || o.payment_method === "cod" ? "topack" : "awaiting";
  }
  function needsAction(o) { var st = orderStage(o); return st === "awaiting" || st === "topack"; }
  /* the one coloured badge that says where an order is */
  function orderState(o) {
    if (o.status === "cancelled") return { key: "cancelled", label: "Cancelled" };
    if (o.status === "delivered") return { key: "delivered", label: "Delivered" };
    if (o.status === "shipped") return { key: "shipped", label: "Shipped" };
    if (o.payment_status === "paid") return { key: "paid", label: "Paid" };
    if (o.payment_method === "cod") return { key: "awaiting", label: "Pay on delivery", cod: true };
    return { key: "awaiting", label: "Awaiting payment" };
  }
  function stateBadge(o) {
    var st = orderState(o);
    return '<span class="ochip ochip--' + st.key + '">' + esc(st.label) + "</span>";
  }
  /* beside it in the Orders list: the progress while it's still being sorted out, and Refunded */
  /* ---------- ready-made WhatsApp messages, one for each stage (Settings → WhatsApp messages, 14) ----------
     {name} = the customer's first name, {order} = the order number, {total} = the total */
  var WA_TEMPLATES = [
    ["awaiting_payment", "Awaiting payment", "Hi {name}, thank you for your Curvana & Co order {order} ({total}). We're waiting for your payment: message us if you need our bank details."],
    ["cash_on_delivery", "Pay on delivery (cash on delivery)", "Hi {name}, thank you for your Curvana & Co order {order}. We're getting it ready; please keep {total} ready to pay in cash when it arrives."],
    ["paid", "Paid", "Hi {name}, we've received your payment for Curvana & Co order {order}. Thank you! We're packing it now."],
    ["shipped", "Shipped", "Hi {name}, your Curvana & Co order {order} has been shipped!{tracking}"],
    ["delivered", "Delivered", "Hi {name}, your Curvana & Co order {order} has been delivered. We hope you love it!"],
    ["cancelled", "Cancelled", "Hi {name}, your Curvana & Co order {order} has been cancelled. Message us if you have any questions."]
  ];
  function templatesDb() { return !!data.settings && Object.prototype.hasOwnProperty.call(data.settings, "whatsapp_templates"); }
  function waTemplate(key) {
    var saved = data.settings && data.settings.whatsapp_templates;
    if (saved && typeof saved === "object" && has(saved[key])) return String(saved[key]);
    for (var i = 0; i < WA_TEMPLATES.length; i++) if (WA_TEMPLATES[i][0] === key) return WA_TEMPLATES[i][2];
    return "";
  }
  function stageTemplateKey(o) {
    var st = orderState(o);
    return st.key === "awaiting" ? (st.cod ? "cash_on_delivery" : "awaiting_payment") : st.key;
  }
  /* the courier lines for the "Shipped" message (15): "Courier: Domex", "Tracking number: …", "Track it here: https://…" */
  function trackingText(o) {
    var lines = [];
    if (has(o.courier_name)) lines.push("Courier: " + o.courier_name);
    if (has(o.tracking_number)) lines.push("Tracking number: " + o.tracking_number);
    if (has(o.tracking_url)) lines.push("Track it here: " + o.tracking_url);
    return lines.join("\n");
  }
  function waStageText(o) {
    var first = String(o.customer_name || "").trim().split(/\s+/)[0] || "there";
    var key = stageTemplateKey(o), text = waTemplate(key), tr = trackingText(o);
    var tagged = /\{tracking\}/.test(text);
    text = text
      .replace(/\{name\}/g, first)
      .replace(/\{order\}/g, o.order_number || "")
      .replace(/\{total\}/g, o.total == null ? "the total we agree" : "LKR " + Number(dueOf(o) || o.total).toLocaleString("en-LK"))
      .replace(/\{tracking\}/g, tr ? "\n\n" + tr : "");
    // a saved "Shipped" message without {tracking} still gets the courier details
    if (!tagged && tr && key === "shipped") text += "\n\n" + tr;
    return text;
  }
  function waStageLink(o) { return "https://wa.me/" + waNumberOf(o.customer_phone) + "?text=" + encodeURIComponent(waStageText(o)); }

  function statusChip(st) {
    if (st !== "requested" && st !== "confirmed") return "";
    return '<span class="ochip ochip--' + esc(st) + '">' + esc(ORDER_STATUS[st].label) + "</span>";
  }
  function payChip(ps) {
    if (ps !== "refunded") return "";
    return '<span class="ochip ochip--pay-refunded">' + esc(PAY_STATUS[ps]) + "</span>";
  }
  function findOrder(id) {
    for (var i = 0; i < orders.list.length; i++) if (orders.list[i].id === id) return orders.list[i];
    return null;
  }
  function replaceOrder(row) {
    for (var i = 0; i < orders.list.length; i++) if (orders.list[i].id === row.id) { orders.list[i] = row; return; }
    orders.list.unshift(row);
  }

  /* true once supabase/15_order_tools.sql has been run (courier, timeline and payment slips) */
  function orderToolsDb() {
    var o = orders.list[0];
    return !!o && Object.prototype.hasOwnProperty.call(o, "tracking_number");
  }
  function slipsOf(o) { return (orders.slips && orders.slips[o.id]) || []; }
  /* a slip is waiting to be checked: the customer uploaded one and the order isn't paid yet */
  function slipWaiting(o) { return slipsOf(o).length > 0 && o.payment_status === "unpaid" && o.status !== "cancelled"; }
  async function loadSlips() {
    if (!sb || !orderToolsDb()) { orders.slips = null; return; }
    var r;
    try { r = await withSignal(sb.rpc("admin_payment_slips", {})); } catch (e) { r = { error: e }; }
    if (r.error) { orders.slips = null; return; }
    var map = {};
    (r.data || []).forEach(function (sl) { (map[sl.order_id] = map[sl.order_id] || []).push(sl); });
    orders.slips = map;
  }

  function fetchOrders() {
    return withSignal(sb.from("orders").select("*").order("created_at", { ascending: false }).limit(1000));
  }
  async function loadOrders(quiet) {
    if (orders.loading || !sb) return;
    orders.loading = true;
    if (!orders.loaded && !orderEd) ordersPanel.innerHTML = '<p class="loading-block" role="status">Loading orders…</p>';
    var r;
    try { r = await fetchOrders(); } catch (e) { r = { error: e }; }
    orders.loading = false;
    if (!currentUser) return;
    if (r.error) {
      orders.error = r.error;
      if (!quiet || !orders.loaded) { if (!orderEd) renderOrderList(); }
      return;
    }
    orders.error = null;
    orders.list = r.data || [];
    orders.loaded = true;
    await Promise.all([loadSlips(), loadOrderCosts(), orders.known ? loadWaits() : null]);
    if (!currentUser) return;
    // orders that weren't there last time (and weren't added from this dashboard): "New order …"
    var arrived = orders.known ? orders.list.filter(function (o) { return !orders.known.has(o.id) && o.source !== "admin"; }) : [];
    orders.known = new Set(orders.list.map(function (o) { return o.id; }));
    if (arrived.length) newOrderAlert(arrived);
    updateNewCount();
    if (activeTab === "overview") renderOverview();
    if (!orderEd) {
      if (quiet && $("[data-orows]", ordersPanel)) renderOrderRows();
      else renderOrderList();
    }
    if (linkedOrder) openLinkedOrder();
  }
  function openLinkedOrder() {
    var num = linkedOrder;
    linkedOrder = null;
    // take it out of the address, so reloading the page doesn't open it again
    var q = new URLSearchParams(location.search);
    q.delete("order");
    history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q : "") + location.hash);
    if (orderEd) return;
    selectTab("orders", false);
    var o = orders.list.filter(function (x) { return x.order_number === num; })[0];
    if (o) { openOrder(o); return; }
    orderFilter.q = num;
    renderOrderList();
    toast("Order " + num + " wasn't found. It may be older than the newest 1,000 orders, or the link may be wrong.", "error");
  }
  /* the number beside Orders in the sidebar: orders that need you (awaiting payment, or to pack) */
  function updateNewCount() {
    var n = orders.list.filter(needsAction).length, el = $("[data-new-orders]");
    if (!el) return;
    el.hidden = !n;
    el.innerHTML = n ? n + '<span class="visually-hidden"> ' + (n === 1 ? "needs" : "need") + " action</span>" : "";
    // phones and tablets: the same number on the ☰ button, so it shows while the menu is closed
    var m = $("[data-menu-count]");
    if (m) {
      m.hidden = !n;
      m.innerHTML = n ? '<span class="visually-hidden">, </span>' + n + '<span class="visually-hidden"> ' + (n === 1 ? "order needs" : "orders need") + " action</span>" : "";
    }
  }

  function ordFiltersOn() { return has(orderFilter.q) || has(orderFilter.status) || has(orderFilter.pay); }
  function visibleOrders() {
    var q = orderFilter.q.trim().toLowerCase(), qd = q.replace(/\D/g, "");
    return orders.list.filter(function (o) {
      var f = orderFilter.status;
      if (f === "new" ? !isNewOrder(o) : f === "slip" ? !slipWaiting(o) : f === "awaiting" || f === "topack" ? orderStage(o) !== f : f && o.status !== f) return false;
      if (orderFilter.pay && o.payment_status !== orderFilter.pay) return false;
      if (!q) return true;
      var hay = [o.order_number, o.customer_name, o.customer_email, o.city, o.district, o.customer_phone, o.promo_code, itemsText(o)].join(" ").toLowerCase();
      if (hay.indexOf(q) >= 0) return true;
      // phone numbers typed any way: 0771234567, 077 123 4567, +94 77…
      if (qd.length >= 4) {
        var pd = String(o.customer_phone || "").replace(/\D/g, "");
        return pd.indexOf(qd) >= 0 || pd.indexOf(qd.replace(/^94/, "0")) >= 0 || ("94" + pd.slice(1)).indexOf(qd) >= 0;
      }
      return false;
    });
  }

  function renderOrderList(focusSel) {
    var p = ordersPanel, cols = checkoutColumns();
    p.innerHTML =
      '<div class="panel-head">' +
        '<div><p class="eyebrow">Shop</p><h1 class="panel-title" tabindex="-1" data-olist-title>Orders</h1></div>' +
        '<div class="panel-actions">' +
          '<button class="btn btn--outline" type="button" data-oact="refresh">' + icon("i-refresh") + "Refresh</button>" +
          '<button class="btn btn--outline" type="button" data-oact="csv">' + icon("i-download") + "Export CSV</button>" +
        "</div>" +
      "</div>" +
      (cols ? "" : '<div class="notice"><p>Website checkout isn’t switched on yet. Run <strong>supabase/04_cart_checkout_orders.sql</strong> in Supabase → SQL Editor (see README → Cart, checkout and orders), then reload this page. Until then, customers order on WhatsApp.</p></div>') +
      (orders.error ? '<div class="notice"><p>' + esc(capital(friendly(orders.error, "the orders didn't load"))) + '</p><p><button class="text-btn" type="button" data-oact="refresh">Try again</button></p></div>' : "") +
      '<div class="list-tools list-tools--orders">' +
        '<div class="field"><label for="o-search">Search</label><input id="o-search" type="search" placeholder="Order number, name, phone, city…" data-oq value="' + esc(orderFilter.q) + '" autocomplete="off"></div>' +
        '<div class="field"><label for="o-status">Progress</label><select id="o-status" data-ostatus>' +
          '<option value="">All orders</option>' +
          '<option value="new"' + (orderFilter.status === "new" ? " selected" : "") + ">New (not opened yet)</option>" +
          '<option value="awaiting"' + (orderFilter.status === "awaiting" ? " selected" : "") + ">Awaiting payment</option>" +
          '<option value="topack"' + (orderFilter.status === "topack" ? " selected" : "") + ">To pack (paid, or cash on delivery)</option>" +
          (orders.slips || orderFilter.status === "slip" ? '<option value="slip"' + (orderFilter.status === "slip" ? " selected" : "") + ">Payment slip to check</option>" : "") +
          ORDER_STATUS_KEYS.map(function (k) { return '<option value="' + k + '"' + (orderFilter.status === k ? " selected" : "") + ">" + ORDER_STATUS[k].label + "</option>"; }).join("") +
        "</select></div>" +
        '<div class="field"><label for="o-pay">Payment</label><select id="o-pay" data-opay>' +
          '<option value="">Paid or not</option>' +
          Object.keys(PAY_STATUS).map(function (k) { return '<option value="' + k + '"' + (orderFilter.pay === k ? " selected" : "") + ">" + PAY_STATUS[k] + "</option>"; }).join("") +
        "</select></div>" +
      "</div>" +
      '<p class="list-count" data-ocount aria-live="polite"></p>' +
      '<div class="obulk" data-obulk role="group" aria-label="Selected orders">' +
        '<label class="obulk__all"><input type="checkbox" data-osel-all><span>Select all shown</span></label>' +
        '<p class="obulk__count" data-obulk-count aria-live="polite"></p>' +
        '<div class="obulk__actions" data-obulk-actions hidden>' +
          '<div class="obulk__group">' +
            '<label class="visually-hidden" for="ob-status">Change progress to</label>' +
            '<select id="ob-status" data-obulk-status><option value="">Change progress to…</option>' +
              ORDER_STATUS_KEYS.map(function (k) { return '<option value="' + k + '">' + ORDER_STATUS[k].label + "</option>"; }).join("") +
            "</select>" +
            '<button class="btn btn--solid btn--sm" type="button" data-oact="bulk-status">Apply</button>' +
          "</div>" +
          '<div class="obulk__group">' + paperPick("ob-paper") +
            '<button class="btn btn--outline btn--sm" type="button" data-oact="bulk-print">' + icon("i-print") + "Print invoices</button>" +
          "</div>" +
          (isStaff() ? "" : '<button class="btn btn--outline btn--sm obulk__delete" type="button" data-oact="bulk-delete" aria-describedby="ob-delete-why">Delete…</button>') +
          '<button class="text-btn" type="button" data-oact="bulk-clear">Clear selection</button>' +
          (isStaff() ? "" : '<p class="obulk__why" id="ob-delete-why" data-obulk-why></p>') +
        "</div>" +
      "</div>" +
      '<ul class="olist" data-orows></ul>';
    renderOrderRows();
    if (focusSel) { var el = $(focusSel, p); if (el) el.focus(); }
  }

  function orderRowHtml(o) {
    var fresh = isNewOrder(o);
    var num = esc(o.order_number);
    return '<li class="orow' + (fresh ? " is-new" : "") + (o.status === "cancelled" ? " is-cancelled" : "") + '" data-oid="' + esc(o.id) + '">' +
      '<div class="orow__main">' +
        '<p class="orow__head"><input class="orow__check" type="checkbox" data-osel value="' + esc(o.id) + '"' + (selectedOrders.has(o.id) ? " checked" : "") + ' aria-label="Select order ' + num + '">' +
          '<button class="orow__num" type="button" data-oact="open">' + num + "</button>" +
          (fresh ? ' <span class="badge badge--new">New</span>' : "") + "</p>" +
        '<p class="orow__meta">' + esc(when(o.created_at, true)) + " · " + esc(o.customer_name) +
          (has(o.city) ? " · " + esc(o.city) + (has(o.district) && o.district !== o.city ? ", " + esc(o.district) : "") : "") + "</p>" +
        '<p class="orow__items">' + esc(whatText(o)) + "</p>" +
      "</div>" +
      '<div class="orow__side">' +
        '<p class="orow__total">' + (o.total == null ? "Total to be confirmed" : esc(money(o.total))) + "</p>" +
        (has(o.promo_code) ? '<p class="orow__pay">Code ' + esc(o.promo_code) + (o.discount ? " (−" + esc(money(o.discount)) + ")" : "") + "</p>" : "") +
        (o.gift_used && o.payment_method !== "gift" ? '<p class="orow__pay">Gift card −' + esc(money(o.gift_used)) + (dueOf(o) != null ? ", to pay " + esc(money(dueOf(o))) : "") + "</p>" : "") +
        '<p class="orow__pay">' + esc(PAY_METHOD[o.payment_method] || "") + "</p>" +
        profitLine(o) +
        '<p class="orow__chips">' + stateBadge(o) + statusChip(o.status) + payChip(o.payment_status) +
          (slipWaiting(o) ? '<span class="ochip ochip--slip">Slip to check</span>' : "") + "</p>" +
      "</div>" +
      '<div class="orow__actions">' +
        '<button class="mini-btn" type="button" data-oact="open" aria-label="Open order ' + num + '">Open</button>' +
        (waNumberOf(o.customer_phone) ? '<a class="mini-btn" href="' + esc(waToCustomer(o)) + '" target="_blank" rel="noopener" aria-label="Message ' + esc(o.customer_name) + ' on WhatsApp about ' + num + '">' + icon("i-wa") + "WhatsApp</a>" : "") +
      "</div>" +
    "</li>";
  }

  /* "Profit LKR 2,450" under an order's total (admins only; after 16) */
  function profitLine(o) {
    if (o.status === "cancelled") return "";
    var pr = orderProfit(o);
    if (!pr) return "";
    if (pr.profit == null) return '<p class="orow__profit is-unknown">' + (pr.unknownPrice ? "Profit: price to confirm" : "Profit: cost price missing") + "</p>";
    return '<p class="orow__profit' + (pr.profit < 0 ? " is-loss" : "") + '">' + (pr.estimate ? "≈ " : "") + "Profit " + esc(signedLkr(pr.profit)) + "</p>";
  }
  /* the profit on the orders shown, for the line above the list */
  function profitSummary(list) {
    if (!productToolsDb() || !data.costs) return "";
    var t = profitOn(list);
    if (!t.counted && !t.left) return "";
    return " Profit on " + (ordFiltersOn() ? "these orders" : "all orders") + ": " + (t.estimate ? "about " : "") + signedLkr(t.total) +
      (t.left ? " (" + plural(t.left, "order") + " left out: a cost price or price is missing)" : "") + ". Cancelled orders aren’t counted.";
  }

  function renderOrderRows() {
    var ul = $("[data-orows]", ordersPanel);
    if (!ul) return;
    var list = visibleOrders(), all = orders.list.length, fresh = orders.list.filter(isNewOrder).length;
    $("[data-ocount]", ordersPanel).textContent = !orders.loaded ? "" : (ordFiltersOn()
      ? plural(list.length, "order") + " found."
      : plural(all, "order") + (fresh ? ", " + fresh + " new (not opened yet)." : ".") + (all >= 1000 ? " Showing the newest 1,000." : "")) + profitSummary(list);
    ul.innerHTML = list.length
      ? list.map(orderRowHtml).join("")
      : '<li class="empty-list">' + (!orders.loaded ? "" : all ? "No orders match your search." : "No orders yet. Orders placed on the website appear here.") + "</li>";
    updateBulk();
  }

  /* ---------- several orders at once: change the progress, print the invoices ---------- */
  function updateBulk() {
    var box = $("[data-obulk]", ordersPanel);
    if (!box) return;
    var shown = visibleOrders(), ids = {};
    shown.forEach(function (o) { ids[o.id] = true; });
    // only orders you can see stay ticked (a new search or filter un-ticks the others)
    Array.from(selectedOrders).forEach(function (id) { if (!ids[id]) selectedOrders.delete(id); });
    var n = selectedOrders.size, all = $("[data-osel-all]", box);
    box.hidden = !shown.length;
    all.checked = n > 0 && n === shown.length;
    all.indeterminate = n > 0 && n < shown.length;
    $("[data-obulk-count]", box).textContent = n ? plural(n, "order") + " selected." : "Tick orders to change their progress or print their invoices together.";
    var acts = $("[data-obulk-actions]", box);
    if (!n && acts.contains(document.activeElement)) all.focus();
    acts.hidden = !n;
    // Delete: owners, cancelled orders only
    var del = $("[data-oact=bulk-delete]", box), why = $("[data-obulk-why]", box);
    if (del) {
      var notCancelled = selectedList().filter(function (o) { return o.status !== "cancelled"; });
      del.textContent = n > 1 ? "Delete " + n + " orders…" : "Delete order…";
      del.setAttribute("aria-disabled", notCancelled.length ? "true" : "false");
      why.textContent = notCancelled.length ? "Only cancelled orders can be deleted (" + notCancelled.slice(0, 5).map(function (o) { return o.order_number; }).join(", ") + (notCancelled.length > 5 ? " …" : "") + " " + (notCancelled.length === 1 ? "isn’t" : "aren’t") + ")." : "";
    }
  }
  function selectedList() {
    return orders.list.filter(function (o) { return selectedOrders.has(o.id); });
  }
  var BULK_NOTE = {
    requested: "Each customer sees “Received” again. Pieces taken off the stock counts go back.",
    confirmed: "Each customer sees “Confirmed”. Their pieces come off the stock counts (sizes you count).",
    shipped: "Each customer sees “On its way”. Pieces come off the stock counts if they hadn’t yet.",
    delivered: "Each customer sees “Delivered”.",
    cancelled: "Each customer sees “Cancelled” on their order page. Pieces taken off the stock counts go back."
  };
  async function bulkStatus(btn) {
    var sel = $("[data-obulk-status]", ordersPanel), to = sel.value;
    if (!to) { toast("Choose the progress to change them to first.", "error"); sel.focus(); return; }
    var picked = selectedList(), change = picked.filter(function (o) { return o.status !== to; });
    var label = ORDER_STATUS[to].label;
    if (!change.length) { toast("The selected orders are already " + label.toLowerCase() + ".", "error"); return; }
    var same = picked.length - change.length;
    var ok = await confirmBox({
      title: "Change " + plural(change.length, "order") + " to " + label + "?",
      html: "<p><strong>" + change.map(function (o) { return esc(o.order_number); }).join(", ") + "</strong></p>" +
        "<p>" + esc(BULK_NOTE[to]) + (orderToolsDb() ? " The change is added to each order’s timeline." : "") + "</p>" +
        (same ? "<p>" + esc(plural(same, "other order")) + " already " + (same === 1 ? "is" : "are") + " " + esc(label.toLowerCase()) + " and stay" + (same === 1 ? "s" : "") + " as " + (same === 1 ? "it is" : "they are") + ".</p>" : ""),
      plain: change.map(function (o) { return o.order_number; }).join(", "),
      ok: "Change " + plural(change.length, "order"), cancel: "Keep them as they are", danger: to === "cancelled"
    });
    if (!ok || orderEd) return;
    var done = busyButton(btn, "Changing…"), r;
    try {
      r = await withSignal(sb.from("orders").update({ status: to }).in("id", change.map(function (o) { return o.id; })).select("*"));
    } catch (e) { r = { error: e }; }
    done();
    if (r.error) {
      toast(/^(CUSTK|CUGFT)$/.test(String(r.error.code || "")) ? "Nothing was changed: " + errText(r.error) : friendly(r.error, "nothing was changed"), "error");
      return;
    }
    (r.data || []).forEach(replaceOrder);
    updateNewCount();
    selectedOrders.clear();
    sel.value = "";
    renderOrderRows();
    $("[data-osel-all]", ordersPanel).focus();
    toast("Changed " + plural((r.data || []).length, "order") + " to " + label.toLowerCase() + ".");
    if (activeTab === "overview") renderOverview();
  }

  /* ---------- delete cancelled orders (owners; test orders). supabase/19_delete_orders.sql ----------
     The database checks everything again (owner, cancelled, the typed words) in delete_cancelled_orders().
     Payment-slip files are removed here through Storage first (Supabase doesn't let SQL delete files). */
  async function deleteOrders(list, btn) {
    if (isStaff() || !list.length) return;
    var notCancelled = list.filter(function (o) { return o.status !== "cancelled"; });
    if (notCancelled.length) { toast("Only cancelled orders can be deleted.", "error"); return; }
    var n = list.length, typed = n === 1 ? list[0].order_number : "DELETE " + n + " ORDERS";
    var total = list.reduce(function (t, o) { return t + (o.total || 0); }, 0);
    var names = list.map(function (o) { return o.order_number; });
    var ok = await confirmBox({
      title: n === 1 ? "Delete order " + list[0].order_number + "?" : "Delete " + n + " cancelled orders?",
      html: (n === 1
        ? "<p><strong>" + esc(list[0].order_number) + "</strong> · " + esc(list[0].customer_name || "") + " · " + esc(money(list[0].total)) + "</p>"
        : "<p><strong>" + names.slice(0, 12).map(esc).join(", ") + (n > 12 ? " and " + (n - 12) + " more" : "") + "</strong> (" + esc(money(total)) + " together)</p>") +
        "<p><strong>This can’t be undone.</strong> " + (n === 1 ? "The order is" : "The orders are") + " deleted with " + (n === 1 ? "its" : "their") + " private notes, timeline, payment slips and costs, and " + (n === 1 ? "its" : "their") +
        " promo code use. The customer’s order link stops working. Only the line in the activity log stays. Use this for test orders; for a real order that won’t go ahead, keep it as Cancelled.</p>",
      plain: names.join(", ") + ". This can't be undone.",
      typed: typed,
      ok: n === 1 ? "Delete order" : "Delete " + n + " orders", cancel: "Keep", danger: true
    });
    if (!ok) { if (btn && document.body.contains(btn)) btn.focus(); return; }
    var ids = list.map(function (o) { return o.id; });
    var stop = busyButton(btn, "Deleting…"), r;
    var done = function () { stop(); if (btn && document.body.contains(btn)) btn.focus(); };
    try { r = await withSignal(sb.rpc("delete_cancelled_orders", { p_ids: ids, p_confirm: typed, p_dry_run: true })); } catch (e) { r = { error: e }; }
    var fail = function (err) {
      done();
      if (noSuchFunction(err)) toast("Deleting orders needs supabase/19_delete_orders.sql (see the README).", "error");
      else toast("Nothing was deleted: " + (String(err.code || "") === "CUDEL" || String(err.code || "") === "42501" ? errText(err) : friendly(err, "the orders are still there")), "error");
    };
    if (r.error) { fail(r.error); return; }
    var slips = (r.data && r.data.slips) || [];
    if (slips.length) {
      var rm;
      try { rm = await timeout(sb.storage.from("payment-slips").remove(slips), REQUEST_TIMEOUT_MS); } catch (e) { rm = { error: e }; }
      if (rm.error) { done(); toast("Nothing was deleted: the payment slips couldn’t be removed (" + errText(rm.error) + "). Try again.", "error"); return; }
    }
    try { r = await withSignal(sb.rpc("delete_cancelled_orders", { p_ids: ids, p_confirm: typed })); } catch (e) { r = { error: e }; }
    if (r.error) { fail(r.error); return; }
    var left = (r.data && r.data.slips_left) || [];
    if (left.length) { try { await timeout(sb.storage.from("payment-slips").remove(left), REQUEST_TIMEOUT_MS); } catch (e) { /* the files stay private; harmless */ } }
    done();
    var gone = {};
    ((r.data && r.data.deleted) || []).forEach(function (d) { gone[d.id] = true; });
    orders.list = orders.list.filter(function (o) { return !gone[o.id]; });
    Object.keys(gone).forEach(function (id) { selectedOrders.delete(id); if (orders.slips) delete orders.slips[id]; });
    updateNewCount();
    toast(n === 1 ? "Order " + names[0] + " deleted." : n + " orders deleted.");
    if (orderEd && gone[orderEd.id]) {
      orderEd.closed = true;
      orderEd = null;
      renderOrderList();
      var h = $("[data-olist-title]", ordersPanel) || $("h1", ordersPanel);
      if (h) { if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1"); h.focus(); }
    } else {
      renderOrderRows();
      var a = $("[data-osel-all]", ordersPanel) || $("h1", ordersPanel);
      if (a) a.focus();
    }
    if (activeTab === "overview") renderOverview();
  }

  /* ---------- invoices and packing slips (one per page; A4 or A5) ---------- */
  var PAPER_KEY = "curvana-admin-paper";
  function paper() { try { return localStorage.getItem(PAPER_KEY) === "a5" ? "a5" : "a4"; } catch (e) { return "a4"; } }
  function setPaper(v) { try { localStorage.setItem(PAPER_KEY, v === "a5" ? "a5" : "a4"); } catch (e) { /* this visit only */ } }
  function paperPick(id) {
    var p = paper();
    return '<label class="paper-pick" for="' + id + '"><span>Paper</span><select id="' + id + '" data-paper>' +
      '<option value="a4"' + (p === "a4" ? " selected" : "") + ">A4</option>" +
      '<option value="a5"' + (p === "a5" ? " selected" : "") + ">A5</option></select></label>";
  }
  document.addEventListener("change", function (e) {
    if (!e.target.matches || !e.target.matches("[data-paper]")) return;
    setPaper(e.target.value);
    $$("[data-paper]").forEach(function (s) { s.value = paper(); });
  });
  function invoiceHTML(o) {
    var s = data.settings || {};
    var addr = [o.customer_address, o.city, has(o.district) ? o.district + " district" : "", o.postal_code].filter(has);
    var pay = PAY_METHOD[o.payment_method] || o.payment_method || "";
    var payState = o.status === "cancelled" ? "Cancelled"
      : o.payment_status === "paid" ? "Paid" + (o.paid_at ? " on " + when(o.paid_at) : "")
      : o.payment_status === "refunded" ? "Refunded"
      : o.payment_method === "cod" ? "To pay the courier in cash: " + money(dueOf(o))
      : "Not paid yet";
    var contact = [has(s.whatsapp) ? "WhatsApp " + s.whatsapp : "", has(s.email) ? s.email : "", "curvanaco.lk"].filter(has).join(" · ");
    return '<article class="invoice">' +
      '<header class="invoice__head">' +
        '<img class="invoice__logo" src="/images/curvana-logo.svg" alt="Curvana &amp; Co" width="1200" height="135">' +
        '<div class="invoice__id"><p class="invoice__kind">Invoice &amp; packing slip</p>' +
          '<p class="invoice__num">Order ' + esc(o.order_number) + "</p>" +
          "<p>" + esc(when(o.created_at)) + "</p></div>" +
      "</header>" +
      '<div class="invoice__parties">' +
        '<div><h2 class="invoice__h">' + (o.gift ? "Bought by" : "Deliver to") + '</h2><p><strong>' + esc(o.customer_name) + "</strong><br>" + esc(o.customer_phone || "") + "<br>" + addr.map(esc).join("<br>") + "</p>" +
          (has(o.customer_note) ? '<p class="invoice__note">Note: ' + esc(o.customer_note) + "</p>" : "") + "</div>" +
        '<div><h2 class="invoice__h">Payment</h2><p>' + esc(pay) + "<br>" + esc(payState) + "</p>" +
          (has(o.delivery_label) ? '<h2 class="invoice__h">Delivery</h2><p>' + esc(o.delivery_label) + (has(o.courier_name) ? "<br>" + esc(o.courier_name) + (has(o.tracking_number) ? ", " + esc(o.tracking_number) : "") : "") + "</p>" : "") + "</div>" +
      "</div>" +
      '<table class="invoice__items"><thead><tr><th scope="col">Piece</th><th scope="col">Colour</th><th scope="col">Size</th><th scope="col" class="num">Qty</th><th scope="col" class="num">Price</th><th scope="col" class="num">Total</th><th scope="col" class="invoice__tick">Packed</th></tr></thead><tbody>' +
        (o.items || []).map(function (it) {
          var q = Number(it.qty) || 1;
          return "<tr><td>" + esc(it.kind === "gift_card" ? itemLabel(o, it) : it.name) + (has(it.code) ? '<span class="invoice__code">' + esc(it.code) + "</span>" : "") + "</td>" +
            "<td>" + esc(it.colour || "—") + "</td><td>" + esc(it.size || "—") + '</td><td class="num">' + q + "</td>" +
            '<td class="num">' + (it.price == null ? "On request" : esc(money(it.price))) + "</td>" +
            '<td class="num">' + (it.price == null ? "—" : esc(money(it.price * q))) + "</td>" +
            '<td class="invoice__tick"><span class="invoice__box"></span></td></tr>';
        }).join("") +
      "</tbody></table>" +
      '<dl class="invoice__totals">' +
        "<div><dt>Subtotal</dt><dd>" + esc(money(o.subtotal)) + "</dd></div>" +
        (o.discount ? "<div><dt>Discount" + (has(o.promo_code) ? " (" + esc(o.promo_code) + ")" : "") + "</dt><dd>−" + esc(money(o.discount)) + "</dd></div>" : "") +
        "<div><dt>Delivery</dt><dd>" + (o.delivery_fee === 0 ? "Free" : esc(money(o.delivery_fee))) + "</dd></div>" +
        '<div class="invoice__total"><dt>Total</dt><dd>' + esc(money(o.total)) + "</dd></div>" +
        (o.gift_used ? "<div><dt>Paid by gift card</dt><dd>−" + esc(money(o.gift_used)) + '</dd></div><div class="invoice__total"><dt>To pay</dt><dd>' + esc(money(dueOf(o))) + "</dd></div>" : "") +
      "</dl>" +
      '<p class="invoice__thanks">Thank you for shopping with Curvana &amp; Co!</p>' +
      '<p class="invoice__contact">' + esc(contact) + "</p>" +
    "</article>";
  }
  function printOrders(list) {
    if (!list.length) return;
    $$(".print-area, style[data-print-page]").forEach(function (el) { el.remove(); });
    var a5 = paper() === "a5";
    var style = document.createElement("style");
    style.setAttribute("data-print-page", "");
    style.textContent = "@page { size: " + (a5 ? "A5" : "A4") + " portrait; margin: " + (a5 ? "8mm" : "14mm") + "; }";
    var area = document.createElement("div");
    area.className = "print-area" + (a5 ? " print-area--a5" : "");
    area.innerHTML = list.map(invoiceHTML).join("");
    document.head.appendChild(style);
    document.body.appendChild(area);
    function clean() { window.removeEventListener("afterprint", clean); area.remove(); style.remove(); }
    var imgs = $$("img", area);
    Promise.all(imgs.map(function (img) {
      return img.complete ? null : new Promise(function (ok) { img.onload = img.onerror = ok; setTimeout(ok, 3000); });
    })).then(function () {
      window.addEventListener("afterprint", clean);
      window.print();
    });
  }

  /* list events */
  ordersPanel.addEventListener("input", function (e) {
    if (e.target.matches("[data-oq]")) { orderFilter.q = e.target.value; renderOrderRows(); }
  });
  ordersPanel.addEventListener("change", function (e) {
    if (e.target.matches("[data-ostatus]")) { orderFilter.status = e.target.value; renderOrderRows(); }
    if (e.target.matches("[data-opay]")) { orderFilter.pay = e.target.value; renderOrderRows(); }
    if (e.target.matches("[data-osel]")) {
      if (e.target.checked) selectedOrders.add(e.target.value); else selectedOrders.delete(e.target.value);
      updateBulk();
    }
    if (e.target.matches("[data-osel-all]")) {
      var on = e.target.checked;
      visibleOrders().forEach(function (o) { if (on) selectedOrders.add(o.id); else selectedOrders.delete(o.id); });
      $$("[data-osel]", ordersPanel).forEach(function (c) { c.checked = on; });
      updateBulk();
    }
  });
  ordersPanel.addEventListener("click", function (e) {
    var b = e.target.closest("button[data-oact]");
    if (!b || orderEd) return;
    var act = b.getAttribute("data-oact");
    if (act === "refresh") { loadOrders(false).then(function () { var r = $("[data-oact=refresh]", ordersPanel); if (r) r.focus(); }); return; }
    if (act === "csv") { exportOrdersCsv(b); return; }
    if (act === "bulk-status") { bulkStatus(b); return; }
    if (act === "bulk-print") { printOrders(selectedList()); return; }
    if (act === "bulk-clear") { selectedOrders.clear(); renderOrderRows(); $("[data-osel-all]", ordersPanel).focus(); return; }
    if (act === "bulk-delete") {
      if (b.getAttribute("aria-disabled") === "true") { toast($("[data-obulk-why]", ordersPanel).textContent, "error"); return; }
      deleteOrders(selectedList(), b);
      return;
    }
    var row = b.closest("[data-oid]"), o = row && findOrder(row.getAttribute("data-oid"));
    if (o && act === "open") openOrder(o);
  });

  /* ---------- one order ---------- */
  /* on the order page, under the total: cost of the pieces and the profit (admins only; after 16) */
  function orderProfitRows(o) {
    var pr = orderProfit(o);
    if (!pr) return "";
    return '<div class="ototals__cost"><dt>Cost of the pieces' + (pr.estimate ? " (estimate)" : "") + "</dt><dd>" + (pr.missing ? "—" : esc(money(pr.cost))) + "</dd></div>" +
      '<div class="ototals__profit' + (pr.profit != null && pr.profit < 0 ? " is-loss" : "") + '"><dt>Profit <span class="ototals__private">(only admins see this)</span></dt><dd>' +
        (pr.profit == null ? "—" : (pr.estimate ? "≈ " : "") + esc(signedLkr(pr.profit))) + "</dd></div>";
  }
  function orderProfitNote(o) {
    var pr = orderProfit(o);
    if (!pr) return "";
    var bits = [];
    if (pr.unknownPrice) bits.push("A piece is “price on request”, so the profit isn’t known yet.");
    else if (pr.missing) bits.push(plural(pr.missing, "piece has", "pieces have") + " no cost price yet. Add it on the product (Products → Edit → Cost price) to see the profit.");
    if (pr.estimate && !pr.missing) bits.push("Some pieces were ordered before their cost price was typed, so today’s cost price is used.");
    bits.push("Profit = the pieces’ prices − the promo discount − their cost price when ordered. Delivery isn’t counted.");
    return '<p class="field__hint ototals__note">' + bits.map(esc).join(" ") + "</p>";
  }

  function openOrder(o) {
    var ed = orderEd = { id: o.id, original: clone(o), note: "", noteLoaded: false, saving: false, closed: false, snapshot: "",
      events: undefined, eventsError: null, slips: undefined, slipsError: null };
    renderOrder();
    loadTimeline(ed);
    loadOrderSlips(ed);
    window.scrollTo(0, 0);
    $("[data-otitle]", ordersPanel).focus({ preventScroll: true });
    // the private note
    withSignal(sb.from("order_admin_notes").select("note").eq("order_id", o.id).maybeSingle()).then(function (r) {
      if (orderEd !== ed) return;
      var box = ed.form && ed.form.admin_note;
      if (r.error) { if (box) { box.placeholder = "The note didn't load. Reload the page to try again."; } return; }
      ed.note = (r.data && r.data.note) || "";
      ed.noteLoaded = true;
      if (box) { box.disabled = false; box.placeholder = "Only admins see this, e.g. “Asked to deliver after 5pm”"; if (!box.value) box.value = ed.note; }
      ed.snapshot = JSON.stringify(collectOrder());
      refreshOrderState();
    }, function () { /* the note box stays disabled */ });
    // opened: no longer "new"
    if (isNewOrder(o)) {
      ed.seen = withSignal(sb.from("orders").update({ seen_at: new Date().toISOString() }).eq("id", o.id).select("*")).then(function (r) {
        if (r.error || !r.data || !r.data.length) return;
        replaceOrder(r.data[0]);
        updateNewCount();
        if (orderEd === ed) ed.original = clone(r.data[0]);
      }, function () { /* stays "new"; harmless */ });
    }
  }

  function renderOrder() {
    var ed = orderEd, o = ed.original, tools = Object.prototype.hasOwnProperty.call(o, "tracking_number");
    var addr = [o.customer_address, o.city, has(o.district) ? o.district + " district" : "", o.postal_code].filter(has);
    var phone = String(o.customer_phone || "");
    ordersPanel.innerHTML =
      '<div class="editor">' +
        '<div class="editor-head">' +
          '<button class="back-btn" type="button" data-od="back">' + icon("i-arrow-l") + "All orders</button>" +
          '<div class="panel-actions">' +
            (waNumberOf(phone) ? '<a class="btn btn--solid btn--sm" href="' + esc(waToCustomer(o)) + '" target="_blank" rel="noopener">' + icon("i-wa") + "Message on WhatsApp</a>" : "") +
            (waNumberOf(phone) ? '<a class="btn btn--outline btn--sm" href="' + esc(waStageLink(o)) + '" target="_blank" rel="noopener">' + icon("i-wa") + "Send “" + esc(orderState(o).label) + "” message</a>" : "") +
            (o.public_token ? '<a class="mini-btn" href="/order.html?t=' + encodeURIComponent(o.public_token) + '" target="_blank" rel="noopener noreferrer">Customer’s page</a>' : "") +
            '<span class="print-pick">' + paperPick("od-paper") +
              '<button class="mini-btn" type="button" data-od="print">' + icon("i-print") + "Print invoice</button></span>" +
            (!isStaff() && o.status === "cancelled" ? '<button class="mini-btn mini-btn--danger" type="button" data-od="delete">Delete order</button>' : "") +
          "</div>" +
          '<h1 class="editor-title" tabindex="-1" data-otitle>Order ' + esc(o.order_number) + "</h1>" +
          '<p class="order-sub">Placed ' + esc(when(o.created_at, true)) + (o.source === "admin" ? " (added by an admin)" : " on the website") +
            (o.user_id ? " · by a signed-in customer" : " · as a guest") + "</p>" +
        "</div>" +
        '<div class="order-grid">' +
          '<div class="order-grid__info">' +
            section("o1", "Pieces", "",
              '<div class="mtable-box"><table class="otable"><thead><tr><th scope="col">Piece</th><th scope="col">Size</th><th scope="col">Qty</th><th scope="col">Price</th><th scope="col">Total</th></tr></thead><tbody>' +
                (o.items || []).map(function (it) {
                  if (it.kind === "gift_card") {
                    return "<tr><td>" + esc(itemLabel(o, it)) + '</td><td data-label="Size">—</td><td data-label="Qty">1</td><td data-label="Price">' + esc(money(it.price)) + '</td><td data-label="Total">' + esc(money(it.price)) + "</td></tr>";
                  }
                  var sub = [has(it.colour) ? "Colour: " + it.colour : "", has(it.code) ? "Code: " + it.code : ""].filter(Boolean).join(" · ");
                  var name = esc(it.name) + (sub ? '<span class="otable__sub">' + esc(sub) + "</span>" : "");
                  var href = it.slug ? "/product/" + encodeURIComponent(it.slug) + (has(it.colour_id) ? "?colour=" + encodeURIComponent(it.colour_id) : "") : "";   // an old address is sent on (worker.js)
                  return "<tr><td>" + (href ? '<a class="text-link" href="' + href + '" target="_blank" rel="noopener">' + name + "</a>" : name) + "</td>" +
                    '<td data-label="Size">' + esc(it.size) + '</td><td data-label="Qty">' + esc(it.qty) + "</td>" +
                    '<td data-label="Price">' + (it.price == null ? "On request" : esc(money(it.price)) +
                      (typeof it.was_price === "number" && it.was_price > it.price ? '<span class="otable__sub">Sale, was <s>' + esc(money(it.was_price)) + "</s></span>" : "")) + "</td>" +
                    '<td data-label="Total">' + (it.price == null ? "—" : esc(money(it.price * (it.qty || 1)))) + "</td></tr>";
                }).join("") +
              "</tbody></table></div>" +
              '<dl class="ototals">' +
                "<div><dt>Subtotal</dt><dd>" + esc(o.subtotal === undefined ? "" : money(o.subtotal)) + "</dd></div>" +
                (o.discount ? '<div class="ototals__discount"><dt>Promo code ' + esc(o.promo_code || "") + "</dt><dd>−" + esc(money(o.discount)) + "</dd></div>" : "") +
                (o.delivery_label !== undefined ? "<div><dt>Delivery" + (has(o.delivery_label) ? " (" + esc(o.delivery_label) + ")" : "") +
                  (o.promo_kind === "free_delivery" ? ", promo code " + esc(o.promo_code || "") : "") + "</dt><dd>" + (o.delivery_fee === 0 ? "Free" : esc(money(o.delivery_fee))) + "</dd></div>" : "") +
                '<div class="ototals__total"><dt>Total</dt><dd>' + esc(money(o.total)) + "</dd></div>" +
                (o.gift_used ? '<div class="ototals__discount"><dt>Gift card …' + esc(o.gift_code_end || "") + (o.gift_held ? "" : " (back on the card)") + "</dt><dd>" + (o.gift_held ? "−" : "") + esc(money(o.gift_used)) + "</dd></div>" +
                  (o.gift_held ? '<div class="ototals__total"><dt>To pay</dt><dd>' + esc(money(dueOf(o))) + "</dd></div>" : "") : "") +
                orderProfitRows(o) +
              "</dl>" +
              orderProfitNote(o) +
              (o.total == null ? '<p class="field__hint">The total isn’t known yet (a piece is “price on request”, or the delivery charge is “to be confirmed”). Agree it with the customer on WhatsApp.</p>' : "") +
              (o.payment_method ? '<p class="order-pay">Payment method: <strong>' + esc(PAY_METHOD[o.payment_method] || o.payment_method) + "</strong></p>" : "")) +
            (o.gift ? section("og", "Gift card", "", orderGiftHtml(o)) : "") +
            section("o2", o.gift ? "Buyer" : "Customer", "",
              '<dl class="odetails">' +
                "<div><dt>Name</dt><dd>" + esc(o.customer_name) + "</dd></div>" +
                "<div><dt>Mobile</dt><dd>" + '<a class="text-link" href="tel:' + esc(phone.replace(/[^\d+]/g, "")) + '">' + esc(phone) + "</a></dd></div>" +
                (has(o.customer_email) ? '<div><dt>Email</dt><dd><a class="text-link" href="mailto:' + esc(o.customer_email) + '">' + esc(o.customer_email) + "</a></dd></div>" : "") +
                (o.gift ? "" : '<div><dt>Deliver to</dt><dd class="odetails__addr">' + addr.map(esc).join("<br>") + "</dd></div>") +
                (has(o.customer_note) ? '<div><dt>Their note</dt><dd class="odetails__note">' + esc(o.customer_note) + "</dd></div>" : "") +
              "</dl>") +
            (tools && (o.payment_method === "bank" || o.payment_method === "whatsapp" || slipsOf(o).length)
              ? section("o4", "Payment slip", "", '<div data-oslips></div>') : "") +
            section("o5", "Timeline", "Every change of progress and payment, the courier details and your notes, with who did it. Only admins see this.",
              '<div data-otimeline></div>' +
              (tools
                ? '<div class="onote">' +
                    '<div class="field"><label for="od-newnote">Add a note</label>' +
                      '<textarea id="od-newnote" rows="2" maxlength="2000" data-newnote aria-describedby="od-newnote-hint"></textarea>' +
                      '<p class="field__hint" id="od-newnote-hint">Only admins see notes. Each one is kept with the date, time and your email, and can’t be changed or deleted.</p></div>' +
                    '<button class="btn btn--outline btn--sm" type="button" data-od="addnote">Add note</button>' +
                  "</div>"
                : "")) +
          "</div>" +
          '<form class="eform order-grid__manage" data-oform novalidate autocomplete="off">' +
            section("o3", "Progress &amp; payment", "",
              '<div class="field"><label for="od-status">Progress</label><select id="od-status" name="status" aria-describedby="od-status-hint">' +
                ORDER_STATUS_KEYS.map(function (k) { return '<option value="' + k + '"' + (o.status === k ? " selected" : "") + ">" + ORDER_STATUS[k].label + "</option>"; }).join("") +
              '</select><p class="field__hint" id="od-status-hint" data-status-hint>' + esc((ORDER_STATUS[o.status] || {}).hint || "") + "</p></div>" +
              (o.payment_status !== undefined
                ? '<div class="field"><label for="od-pay">Payment</label><select id="od-pay" name="payment_status">' +
                    Object.keys(PAY_STATUS).map(function (k) { return '<option value="' + k + '"' + (o.payment_status === k ? " selected" : "") + ">" + PAY_STATUS[k] + "</option>"; }).join("") +
                  "</select>" + (o.paid_at ? '<p class="field__hint">Marked paid on ' + esc(when(o.paid_at, true)) + ".</p>" : "") + "</div>"
                : "") +
              '<div class="field"><label for="od-msg">Message to the customer</label>' +
                '<textarea id="od-msg" name="customer_message" rows="3" maxlength="2000" aria-describedby="od-msg-hint">' + esc(o.customer_message || "") + "</textarea>" +
                '<p class="field__hint" id="od-msg-hint">Optional. Shown on the customer’s order page (and in My orders), e.g. “Sent with Domex, tracking 123456”.</p></div>' +
              '<div class="field"><label for="od-note">Private note</label>' +
                '<textarea id="od-note" name="admin_note" rows="3" maxlength="2000" disabled placeholder="Loading…" aria-describedby="od-note-hint"></textarea>' +
                '<p class="field__hint" id="od-note-hint">Only admins see this. Customers never do.' + (tools ? " For a dated note, use “Add a note” in the timeline." : "") + "</p></div>") +
            (tools && o.gift ? "" : tools
              ? section("o6", "Courier", "Once filled in, the customer’s order page shows these, and they’re added to the “Shipped” WhatsApp message.",
                  '<div class="field"><label for="od-courier">Courier</label>' +
                    '<input id="od-courier" name="courier_name" type="text" maxlength="60" list="od-couriers" value="' + esc(o.courier_name || "") + '" placeholder="e.g. Domex">' +
                    '<datalist id="od-couriers"><option value="Domex"><option value="Prompt Xpress"><option value="Koombiyo"><option value="Pronto"><option value="Grasshoppers"><option value="Sri Lanka Post"></datalist></div>' +
                  '<div class="field"><label for="od-track">Tracking number</label>' +
                    '<input id="od-track" name="tracking_number" type="text" maxlength="80" value="' + esc(o.tracking_number || "") + '" autocomplete="off"></div>' +
                  '<div class="field"><label for="od-track-url">Tracking link</label>' +
                    '<input id="od-track-url" name="tracking_url" type="url" maxlength="500" inputmode="url" value="' + esc(o.tracking_url || "") + '" placeholder="https://…" aria-describedby="od-track-url-hint">' +
                    '<p class="field__hint" id="od-track-url-hint">Optional. The courier’s page for this parcel, starting with https://</p></div>')
              : (o.status === "shipped" ? '<p class="field__hint">To add a courier and tracking number here, run <strong>supabase/15_order_tools.sql</strong> (see README → Orders).</p>' : "")) +
            '<div class="savebar">' +
              '<p class="savebar__state" data-ostate></p>' +
              '<div class="savebar__actions"><button class="btn btn--solid" type="submit" data-od="save">Save</button></div>' +
            "</div>" +
          "</form>" +
        "</div>" +
      "</div>";
    ed.form = $("[data-oform]", ordersPanel);
    if (ed.noteLoaded) { ed.form.admin_note.disabled = false; ed.form.admin_note.value = ed.note; ed.form.admin_note.placeholder = ""; }
    ed.snapshot = JSON.stringify(collectOrder());
    refreshOrderState();
    renderTimeline();
    renderOrderSlips();
  }

  /* an order that buys a gift card: who it's for, and what "Paid" will do */
  function orderGiftHtml(o) {
    var g = o.gift, paid = o.payment_status === "paid" && o.status !== "cancelled";
    return '<dl class="odetails">' +
        "<div><dt>For</dt><dd>" + esc(g.recipient_name) + "<br>" + esc(g.recipient_email) + "</dd></div>" +
        "<div><dt>From</dt><dd>" + esc(g.sender_name) + "</dd></div>" +
        (has(g.message) ? '<div><dt>Message</dt><dd class="odetails__note">' + esc(g.message) + "</dd></div>" : "") +
        "<div><dt>Send on</dt><dd>" + (g.send_on ? esc(dayText(g.send_on)) + ", 8:00 in the morning" : "As soon as it’s paid") + "</dd></div></dl>" +
      '<p class="field__hint">' + (paid ? "Paid: the gift card has been made. " + (isStaff() ? "" : "See it in Discounts → Gift cards.")
        : "When you mark this order <strong>Paid</strong>, the code is made and the gift card is emailed by itself, with a copy to the buyer. Check the bank account first.") + "</p>" +
      (paid && !isStaff() ? '<button class="btn btn--outline btn--sm" type="button" data-od="giftcard">Open the gift card</button>' : "");
  }

  /* ---------- the timeline (15): progress, payment, courier, notes ---------- */
  function missingTools(err) {
    var m = errText(err), c = String((err && err.code) || "");
    return c === "42P01" || c === "PGRST205" || c === "PGRST202" || /order_events|admin_payment_slips|schema cache/i.test(m);
  }
  function loadTimeline(ed) {
    withSignal(sb.from("order_events").select("*").eq("order_id", ed.id).order("created_at", { ascending: false }).limit(300)).then(function (r) {
      if (orderEd !== ed) return;
      ed.events = r.error ? null : (r.data || []);
      ed.eventsError = r.error || null;
      renderTimeline();
    }, function (e) {
      if (orderEd !== ed) return;
      ed.events = null; ed.eventsError = e; renderTimeline();
    });
  }
  function eventLine(ev) {
    var lab = function (k) { return (ORDER_STATUS[k] || {}).label || k; };
    switch (ev.kind) {
      case "placed": return { text: ev.new_value === "admin" ? "Order added in the dashboard" : "Order placed on the website", who: ev.by_email ? "by " + ev.by_email : "by the customer" };
      case "status": return { text: "Progress: " + lab(ev.old_value) + " → " + lab(ev.new_value) };
      case "payment": return { text: ev.new_value === "paid" ? "Payment confirmed: marked paid" : "Payment: " + (PAY_STATUS[ev.old_value] || ev.old_value) + " → " + (PAY_STATUS[ev.new_value] || ev.new_value), mark: ev.new_value === "paid" ? "green" : "" };
      case "courier": return { text: has(ev.new_value) ? "Courier details: " + ev.new_value : "Courier details removed" };
      case "note": return { text: ev.note || "", note: true };
      case "slip": return { text: "Payment slip uploaded", who: "by the customer", mark: "amber" };
    }
    return { text: ev.kind };
  }
  function renderTimeline() {
    var ed = orderEd, box = ed && $("[data-otimeline]", ordersPanel);
    if (!box) return;
    var o = ed.original;
    if (!Object.prototype.hasOwnProperty.call(o, "tracking_number") || (ed.eventsError && missingTools(ed.eventsError))) {
      box.innerHTML = '<div class="notice"><p>To keep a timeline of every change, run <strong>supabase/15_order_tools.sql</strong> in Supabase → SQL Editor (see README → Orders), then reload this page.</p></div>';
      return;
    }
    if (ed.events === undefined) { box.innerHTML = '<p class="field__hint" role="status">Loading the timeline…</p>'; return; }
    if (ed.events === null) { box.innerHTML = '<div class="notice"><p>' + esc(capital(friendly(ed.eventsError, "the timeline didn't load"))) + "</p></div>"; return; }
    var list = ed.events.slice();
    slipsOf(o).forEach(function (sl) { list.push({ kind: "slip", created_at: sl.uploaded_at }); });
    if (!list.some(function (ev) { return ev.kind === "placed"; })) {
      list.push({ kind: "placed", created_at: o.created_at, new_value: o.source, by_email: "" });
    }
    list.sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); });
    box.innerHTML = '<ol class="otimeline">' + list.map(function (ev) {
      var l = eventLine(ev);
      var who = l.who || (ev.by_email ? "by " + ev.by_email : "automatically");
      return '<li class="otimeline__item' + (l.note ? " otimeline__item--note" : "") + (l.mark ? " otimeline__item--" + l.mark : "") + '">' +
        '<p class="otimeline__text">' + (l.note ? '<span class="otimeline__label">Note</span>' : "") + esc(l.text) + "</p>" +
        '<p class="otimeline__meta"><time datetime="' + esc(ev.created_at) + '">' + esc(when(ev.created_at, true)) + "</time> · " + esc(who) + "</p></li>";
    }).join("") + "</ol>";
  }
  async function addNote(btn) {
    var ed = orderEd, box = $("[data-newnote]", ordersPanel), text = box ? box.value.trim() : "";
    if (!ed || !box) return;
    if (!text) { toast("Type the note first.", "error"); box.focus(); return; }
    var done = busyButton(btn, "Adding…"), r;
    try { r = await withSignal(sb.from("order_events").insert({ order_id: ed.id, kind: "note", note: text }).select("*")); } catch (e) { r = { error: e }; }
    done();
    if (orderEd !== ed) return;
    if (r.error || !r.data || !r.data.length) { toast(r.error && missingTools(r.error) ? "Run supabase/15_order_tools.sql first (see README → Orders)." : friendly(r.error, "the note wasn't added"), "error"); return; }
    box.value = "";
    ed.events = [r.data[0]].concat(ed.events || []);
    renderTimeline();
    btn.focus();
    toast("Note added to the timeline.");
  }

  /* ---------- payment slips (15): private files, opened with links that work for an hour ---------- */
  async function loadOrderSlips(ed) {
    if (!Object.prototype.hasOwnProperty.call(ed.original, "tracking_number")) return;
    var r;
    try { r = await withSignal(sb.rpc("admin_payment_slips", { p_order: ed.id })); } catch (e) { r = { error: e }; }
    if (orderEd !== ed) return;
    if (r.error) { ed.slips = null; ed.slipsError = r.error; renderOrderSlips(); return; }
    var list = r.data || [];
    if (orders.slips) { orders.slips[ed.id] = list.slice(); }
    if (list.length) {
      var u;
      try { u = await sb.storage.from("payment-slips").createSignedUrls(list.map(function (sl) { return sl.name; }), 3600); } catch (e) { u = { error: e }; }
      if (orderEd !== ed) return;
      var urls = {};
      (u.data || []).forEach(function (x) { if (x && x.signedUrl) urls[x.path] = x.signedUrl; });
      list.forEach(function (sl) { sl.url = urls[sl.name] || ""; });
    }
    ed.slips = list;
    renderOrderSlips();
    renderTimeline();
  }
  function renderOrderSlips() {
    var ed = orderEd, box = ed && $("[data-oslips]", ordersPanel);
    if (!box) return;
    var o = ed.original;
    if (!Object.prototype.hasOwnProperty.call(o, "tracking_number")) { box.innerHTML = ""; return; }
    if (ed.slips === undefined) { box.innerHTML = '<p class="field__hint" role="status">Loading…</p>'; return; }
    if (ed.slips === null) {
      box.innerHTML = '<div class="notice"><p>' + (missingTools(ed.slipsError) ? "To receive payment slips, run <strong>supabase/15_order_tools.sql</strong> (see README → Orders)." : esc(capital(friendly(ed.slipsError, "the slips didn't load")))) + "</p></div>";
      return;
    }
    var paid = o.payment_status === "paid";
    box.innerHTML = (ed.slips.length
      ? '<ul class="oslips">' + ed.slips.map(function (sl, i) {
          var pdf = /pdf/i.test(sl.mime) || /\.pdf$/i.test(sl.name);
          var label = "Payment slip " + (ed.slips.length > 1 ? (i + 1) + " " : "") + "uploaded " + when(sl.uploaded_at, true);
          return '<li class="oslip">' +
            (sl.url
              ? '<a class="oslip__thumb" href="' + esc(sl.url) + '" target="_blank" rel="noopener noreferrer">' +
                  (pdf ? '<span class="oslip__pdf" aria-hidden="true">PDF</span>' : '<img src="' + esc(sl.url) + '" alt="" loading="lazy">') +
                  '<span class="visually-hidden">Open ' + esc(label) + " (" + (pdf ? "PDF" : "photo") + ", new tab)</span></a>"
              : '<span class="oslip__thumb"><span class="oslip__pdf" aria-hidden="true">?</span></span>') +
            '<div class="oslip__info"><p>' + esc(label) + "</p>" +
              '<p class="field__hint">' + (pdf ? "PDF" : "Photo") + (sl.size ? " · " + esc(Math.max(1, Math.round(sl.size / 1024)) + " KB") : "") + "</p>" +
              (sl.url ? '<p><a class="text-link" href="' + esc(sl.url) + '" target="_blank" rel="noopener noreferrer">Open full size</a></p>' : '<p class="field__hint">This file couldn’t be opened. Reload the page to try again.</p>') +
            "</div></li>";
        }).join("") + "</ul>"
      : '<p class="field__hint">No slip yet. A customer paying by bank transfer can upload one (JPG, PNG or PDF) from their order page.</p>') +
      (ed.slips.length && !paid && o.status !== "cancelled" && o.payment_status !== undefined
        ? '<button class="btn btn--solid btn--sm" type="button" data-od="markpaid">Mark as paid</button>'
        : paid ? '<p class="field__hint">Marked paid' + (o.paid_at ? " on " + esc(when(o.paid_at, true)) : "") + ".</p>" : "");
  }

  function collectOrder() {
    var ed = orderEd, f = ed && ed.form;
    if (!f) return {};
    var out = { status: f.status.value, customer_message: f.customer_message.value.trim() };
    if (f.payment_status) out.payment_status = f.payment_status.value;
    if (f.tracking_number) {
      out.courier_name = f.courier_name.value.trim();
      out.tracking_number = f.tracking_number.value.trim();
      out.tracking_url = f.tracking_url.value.trim();
    }
    if (ed.noteLoaded) out.note = f.admin_note.value.trim();
    return out;
  }
  function orderDirty() {
    return !!(orderEd && orderEd.form && JSON.stringify(collectOrder()) !== orderEd.snapshot);
  }
  function refreshOrderState() {
    var ed = orderEd, el = ed && $("[data-ostate]", ordersPanel);
    if (!el) return;
    var dirty = orderDirty();
    el.classList.toggle("is-dirty", dirty);
    el.textContent = dirty ? "You have unsaved changes." : "All changes saved.";
    var h = $("[data-status-hint]", ordersPanel);
    if (h) h.textContent = (ORDER_STATUS[ed.form.status.value] || {}).hint || "";
  }

  ordersPanel.addEventListener("input", function () { if (orderEd) refreshOrderState(); });
  ordersPanel.addEventListener("change", function () { if (orderEd) refreshOrderState(); });
  ordersPanel.addEventListener("click", function (e) {
    var b = e.target.closest("[data-od]");
    if (!orderEd || !b) return;
    var act = b.getAttribute("data-od");
    if (act === "back") closeOrder();
    if (act === "print") printOrders([orderEd.original]);
    if (act === "delete") deleteOrders([orderEd.original], b);
    if (act === "addnote") addNote(b);
    if (act === "giftcard") { var on = orderEd.original.order_number; closeOrder(false).then(function () { if (!orderEd) showGiftOfOrder(on); }); }
    if (act === "markpaid" && orderEd.form && orderEd.form.payment_status) {
      orderEd.form.payment_status.value = "paid";
      refreshOrderState();
      saveOrder(b);
    }
  });
  ordersPanel.addEventListener("submit", function (e) {
    if (!orderEd || e.target !== orderEd.form) return;
    e.preventDefault();
    saveOrder();
  });

  async function closeOrder(force) {
    var ed = orderEd;
    if (!ed) return;
    if (!force && orderDirty() && !(await confirmDiscard())) return;
    ed.closed = true;
    orderEd = null;
    renderOrderList('[data-oid="' + ed.id + '"] .orow__num');
  }

  async function saveOrder(fromBtn) {
    var ed = orderEd;
    if (!ed || ed.saving) return;
    if (ed.seen) { await ed.seen; ed.seen = null; if (orderEd !== ed) return; }   // "opened" is saved first
    var d = collectOrder(), o = ed.original, before = JSON.parse(ed.snapshot || "{}");
    var changes = {};
    if (d.status !== o.status) changes.status = d.status;
    if (d.payment_status !== undefined && d.payment_status !== o.payment_status) changes.payment_status = d.payment_status;
    if (d.customer_message !== (o.customer_message || "")) changes.customer_message = d.customer_message;
    if (d.tracking_number !== undefined) {
      if (has(d.tracking_url) && !/^[a-z][a-z0-9+.-]*:/i.test(d.tracking_url) && /^[^\s/]+\.[^\s/]+/.test(d.tracking_url)) {
        d.tracking_url = "https://" + d.tracking_url;          // "domex.lk/track?…" → "https://domex.lk/track?…"
        ed.form.tracking_url.value = d.tracking_url;
      }
      if (has(d.tracking_url) && !/^https:\/\/[^\s<>"]+$/i.test(d.tracking_url)) {
        toast("The tracking link must be a web address starting with https://", "error");
        ed.form.tracking_url.focus();
        return;
      }
      ["courier_name", "tracking_number", "tracking_url"].forEach(function (k) { if (d[k] !== (o[k] || "")) changes[k] = d[k]; });
    }
    var noteChanged = ed.noteLoaded && d.note !== before.note;
    if (!Object.keys(changes).length && !noteChanged) { refreshOrderState(); toast("There are no changes to save."); return; }
    if (changes.status === "cancelled") {
      var ok = await confirmBox({
        title: "Cancel order " + o.order_number + "?",
        html: "<p>The customer sees “Cancelled” on their order page. Pieces taken off the stock counts go back." +
          (o.gift_held ? " " + esc(money(o.gift_used)) + " goes back on gift card …" + esc(o.gift_code_end || "") + "." : "") +
          (o.gift && o.payment_status === "paid" ? " The gift card stops working." : "") + "</p><p>You can change it back later if you need to.</p>",
        plain: "The customer sees Cancelled on their order page.",
        ok: "Cancel the order", cancel: "Keep it", danger: true
      });
      if (!ok || orderEd !== ed) return;
    }
    if (o.gift && changes.payment_status === "paid" && (changes.status || o.status) !== "cancelled") {
      var sure = await confirmBox({
        title: "Is the money in the bank?",
        html: "<p>Marking " + esc(o.order_number) + " paid makes a gift card of <strong>" + esc(money(o.total)) + "</strong> and emails it to " + esc(o.gift.recipient_name) + " (" + esc(o.gift.recipient_email) + ")" +
          (o.gift.send_on && o.gift.send_on > lkToday() ? " on " + esc(dayText(o.gift.send_on)) : " now") + ", with a copy to the buyer now.</p>",
        plain: "Marking it paid makes the gift card and emails it.",
        ok: "Yes, mark it paid", cancel: "Not yet"
      });
      if (!sure || orderEd !== ed) { if (orderEd === ed) { ed.form.payment_status.value = o.payment_status; refreshOrderState(); } return; }
    }
    ed.saving = true;
    var done = busyButton($("[data-od=save]", ordersPanel), "Saving…");
    var r = { data: [o] };
    try {
      if (Object.keys(changes).length) {
        // only save if nobody else changed it since it was opened
        r = await withSignal(sb.from("orders").update(changes).eq("id", o.id).eq("updated_at", o.updated_at).select("*"));
        if (!r.error && (!r.data || !r.data.length)) {
          r = { error: { code: "none", message: "someone else changed this order while you had it open. Go back to the list, press Refresh, and open it again" } };
        }
      }
      if (!r.error && noteChanged) {
        var n = await withSignal(sb.from("order_admin_notes").upsert({ order_id: o.id, note: d.note }, { onConflict: "order_id" }).select("note"));
        if (n.error) r = { error: n.error, partly: Object.keys(changes).length ? r.data : null };
        else ed.note = d.note;
      }
    } catch (err) { r = { error: err }; }
    ed.saving = false;
    done();
    if (orderEd !== ed) return;
    var saved = r.error ? r.partly : r.data;
    if (saved && saved[0]) { replaceOrder(saved[0]); ed.original = clone(saved[0]); updateNewCount(); }
    if (r.error) {
      var code = String(r.error.code || "");
      var text = code === "CUSTK" || code === "CUGFT" ? "Not saved: " + errText(r.error)
        : code === "none" ? "Not saved: " + r.error.message + "."
        : r.partly ? friendly(r.error, "the order was saved, but the private note wasn't")
        : friendly(r.error, "not saved");
      toast(text, "error");
      if (code === "CUSTK") ed.form.status.focus();
      return;
    }
    var keepFocus = document.activeElement && document.activeElement.id;
    renderOrder();
    if (keepFocus && document.getElementById(keepFocus)) document.getElementById(keepFocus).focus();
    else { var sv = $("[data-od=save]", ordersPanel); if (sv) sv.focus(); }
    toast(changes.status ? "Saved. Order " + o.order_number + " is now " + ORDER_STATUS[changes.status].label.toLowerCase() + "."
      : changes.payment_status === "paid" ? "Saved. Order " + o.order_number + " is marked paid." + (o.gift ? " The gift card is made." : "")
      : changes.payment_status === "refunded" && o.gift_held ? "Saved. " + money(o.gift_used) + " went back on the gift card."
      : "Saved.");
    if (Object.keys(changes).length) loadTimeline(ed);           // the database added the changes to the timeline
    if (activeTab === "overview") renderOverview();
  }

  /* ---------- CSV (the orders in the list, as filtered) ---------- */
  async function fetchAllNotes() {
    var r;
    try { r = await withSignal(sb.from("order_admin_notes").select("order_id, note")); } catch (e) { r = { error: e }; }
    var map = {};
    (r.data || []).forEach(function (n) { map[n.order_id] = n.note; });
    return { map: map, error: r.error };
  }
  function orderCsvRow(o, notes) {
    return {
      order_number: o.order_number,
      placed: o.created_at,
      progress: (ORDER_STATUS[o.status] || {}).label || o.status,
      payment: PAY_STATUS[o.payment_status] || o.payment_status || "",
      payment_method: PAY_METHOD[o.payment_method] || o.payment_method || "",
      name: o.customer_name,
      mobile: o.customer_phone,
      email: o.customer_email || "",
      address: o.customer_address,
      city: o.city || "",
      district: o.district || "",
      postal_code: o.postal_code || "",
      pieces: itemsText(o, "; ", true),
      subtotal: o.subtotal,
      promo_code: o.promo_code || "",
      discount: o.discount || 0,
      delivery: o.delivery_label || "",
      delivery_fee: o.delivery_fee,
      total: o.total,
      paid_by_gift_card: o.gift_used || 0,
      to_pay: dueOf(o),
      customer_note: o.customer_note || "",
      message_to_customer: o.customer_message || "",
      private_note: notes[o.id] || ""
    };
  }
  async function exportOrdersCsv(btn) {
    var list = visibleOrders();
    if (!list.length) { toast("There are no orders in the list to export.", "error"); return; }
    var label = btn.innerHTML;
    btn.disabled = true; btn.textContent = "Preparing…";
    var notes = await fetchAllNotes();
    btn.disabled = false; btn.innerHTML = label;
    var name = "curvana-orders-" + today() + ".csv";
    download(name, toCsv(list.map(function (o) { return orderCsvRow(o, notes.map); })), "text/csv;charset=utf-8");
    toast("Downloaded " + name + " (" + plural(list.length, "order") + ")." + (notes.error ? " The private notes couldn't be added." : " It has customers’ personal details: keep it private."));
  }

  // check for new orders every minute while the dashboard is open (also in a background browser tab,
  // so the sound can tell you; browsers may check less often there)
  setInterval(function () {
    if (currentUser && entered && data.loaded) loadOrders(true);
  }, ORDERS_REFRESH_MS);

  /* ---------- "New order CUR-0015 from Hiruni · LKR 7,290" ---------- */
  var alertBar = $("[data-order-alert]");
  function lkr(n) { return n == null ? "total to confirm" : "LKR " + Number(n).toLocaleString("en-LK"); }
  function firstName(o) { return String(o.customer_name || "").trim().split(/\s+/)[0] || "a customer"; }
  function newOrderAlert(list) {
    var o = list[0];
    alertBar.innerHTML =
      '<p class="order-alert__text">New order <strong>' + esc(o.order_number) + "</strong> from " + esc(firstName(o)) + " · " + esc(lkr(o.total)) +
        (list.length > 1 ? " (and " + esc(plural(list.length - 1, "more order")) + ")" : "") + "</p>" +
      '<button class="order-alert__open" type="button" data-alert-open="' + esc(o.id) + '">Open ' + esc(o.order_number) + "</button>" +
      '<button class="order-alert__close" type="button" data-alert-close aria-label="Close this message">' + icon("i-close") + "</button>";
    alertBar.hidden = false;
    chime();
  }
  function hideOrderAlert() { if (alertBar) { alertBar.hidden = true; alertBar.innerHTML = ""; } }
  alertBar.addEventListener("click", function (e) {
    var open = e.target.closest("[data-alert-open]");
    if (open) { var o = findOrder(open.getAttribute("data-alert-open")); hideOrderAlert(); if (o) goToOrder(o); return; }
    if (e.target.closest("[data-alert-close]")) { hideOrderAlert(); var m = $("#main"); if (m) m.focus({ preventScroll: true }); }
  });

  /* open one order from anywhere (Overview, the alert); asks first if another one has unsaved changes */
  async function goToOrder(o) {
    if (orderEd && orderEd.id !== o.id) {
      if (orderDirty() && !(await confirmDiscard())) return;
      orderEd.closed = true; orderEd = null;
    }
    selectTab("orders", false);
    if (!orderEd) openOrder(o);
    else { window.scrollTo(0, 0); $("[data-otitle]", ordersPanel).focus({ preventScroll: true }); }
  }
  /* the Orders list with one filter on (Overview → pipeline, to do, top customers) */
  async function goToOrders(filter) {
    if (orderEd) {
      if (orderDirty() && !(await confirmDiscard())) return;
      orderEd.closed = true; orderEd = null;
    }
    orderFilter.q = filter.q || ""; orderFilter.status = filter.status || ""; orderFilter.pay = "";
    selectTab("orders", false);
    renderOrderList("[data-olist-title]");
    window.scrollTo(0, 0);
  }

  /* a soft two-note chime (made in the browser: no sound file). Off with the bell button on the Overview;
     remembered on this device. Browsers only allow sound after you've clicked or typed on the page once. */
  var SOUND_KEY = "curvana-admin-sound";
  var audio = null;
  function soundOn() { try { return localStorage.getItem(SOUND_KEY) !== "off"; } catch (e) { return true; } }
  function setSound(on) { try { localStorage.setItem(SOUND_KEY, on ? "on" : "off"); } catch (e) { /* private mode: for this visit only */ } }
  function unlockAudio() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!audio) { try { audio = new AC(); } catch (e) { return; } }
    if (audio.state === "suspended") audio.resume().catch(function () {});
  }
  document.addEventListener("pointerdown", unlockAudio, { passive: true });
  document.addEventListener("keydown", unlockAudio);
  function chime() {
    if (!soundOn() || !audio || audio.state !== "running") return;
    var t = audio.currentTime;
    [[659.25, 0], [987.77, 0.16]].forEach(function (n) {
      var osc = audio.createOscillator(), gain = audio.createGain();
      osc.type = "sine";
      osc.frequency.value = n[0];
      gain.gain.setValueAtTime(0.0001, t + n[1]);
      gain.gain.exponentialRampToValueAtTime(0.12, t + n[1] + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + n[1] + 0.9);
      osc.connect(gain); gain.connect(audio.destination);
      osc.start(t + n[1]); osc.stop(t + n[1] + 1);
    });
  }

  /* ------------------------------------------------------------------
     OVERVIEW: the first page after signing in. Everything here is worked
     out in this page from what the dashboard has already loaded (orders,
     products) plus today's visits from the Visitors function, so it
     reads nothing new from the database and changes nothing in it.
     Sri Lanka dates and times throughout. Cancelled orders never count
     as sales.
     ------------------------------------------------------------------ */
  var ovPanel = $("[data-panel=overview]");
  var ov = { search: "", showTable: false, visits: undefined, visitsAt: 0, visitsLoading: false };
  var LOW_STOCK = 2;            // a colour + size with this many or fewer left is "low"
  var lkDayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo", year: "numeric", month: "2-digit", day: "2-digit" });
  function lkDate(iso) { var d = new Date(iso); return isNaN(d) ? "" : lkDayFmt.format(d); }
  /* "2026-12-23" ± days */
  function shiftDay(ymd, n) {
    var p = ymd.split("-").map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n));
    return d.toISOString().slice(0, 10);
  }
  function dayLabel(ymd, long) {
    var p = ymd.split("-").map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return d.toLocaleDateString("en-GB", long ? { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" } : { weekday: "short", day: "numeric", timeZone: "UTC" });
  }
  function compact(n) {
    n = Number(n) || 0;
    if (n >= 1000000) return (Math.round(n / 100000) / 10) + "M";
    if (n >= 10000) return (Math.round(n / 100) / 10) + "k";
    return n.toLocaleString("en-LK");
  }
  /* what an order adds to the sales. Buying a gift card adds nothing: it counts when the card is
     USED (that order's full total), or the same money would be counted twice. */
  function orderValue(o) { if (o.gift) return 0; return typeof o.total === "number" ? o.total : typeof o.subtotal === "number" ? o.subtotal : 0; }
  function liveOrders() { return orders.list.filter(function (o) { return o.status !== "cancelled"; }); }
  function salesOn(day) {
    var n = 0, c = 0;
    liveOrders().forEach(function (o) { if (lkDate(o.created_at) === day) { n += orderValue(o); c++; } });
    return { total: n, count: c };
  }
  function ago(iso) {
    var m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (!isFinite(m)) return "";
    if (m < 1) return "just now";
    if (m < 60) return m + " min ago";
    if (m < 24 * 60) return plural(Math.round(m / 60), "hour") + " ago";
    return when(iso, false);
  }
  function thumbHTML(ph) {
    var src = ph ? photoUrl(ph.small || ph.src) : "";
    return '<span class="ov-thumb">' + (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async">' : "") + "</span>";
  }

  /* colour + size options on the shop with 2 or fewer left (stock counts only: a size with no count
     isn't counted), fewest first. Each: {p, c, size, n, label} */
  function stockAlerts() {
    var out = [];
    data.products.forEach(function (p) {
      if (!p.published) return;
      var cols = Array.isArray(p.colours) && p.colours.length ? p.colours : [{ name: p.colour || "", sizes: p.sizes || [], stock: p.stock || {}, photos: p.photos || [] }];
      cols.forEach(function (c) {
        var stock = c.stock || {}, on = c.sizes || [];
        SIZES.forEach(function (size) {
          var n = stock[size];
          if (typeof n !== "number" || n > LOW_STOCK) return;
          if (on.indexOf(size) < 0) n = 0;
          out.push({ p: p, c: c, size: size, n: n,
            label: p.name + (cols.length > 1 && has(c.name) ? " · " + c.name : "") + " · " + size + (sizeOn(size) ? "" : " (hidden on shop)"),
            photo: (c.photos || [])[0] || productPhotos(p)[0] });
        });
      });
    });
    return out.sort(function (a, b) { return a.n - b.n || String(a.label).localeCompare(String(b.label)); });
  }
  function stockBadge(n) {
    return n <= 0 ? '<span class="ochip ochip--red">Sold out</span>'
      : '<span class="ochip ochip--' + (n === 1 ? "amber" : "green") + '">' + n + " left</span>";
  }
  function bestSellers() {
    var since = Date.now() - 30 * 24 * 3600 * 1000, map = {};
    liveOrders().forEach(function (o) {
      if (new Date(o.created_at).getTime() < since) return;
      (o.items || []).forEach(function (it) {
        var key = it.product_id || it.slug || it.name;
        if (!key || it.kind === "gift_card") return;
        var e = map[key] || (map[key] = { key: key, id: it.product_id, name: it.name, units: 0, sales: 0 });
        var q = Number(it.qty) || 1;
        e.units += q;
        if (typeof it.price === "number") e.sales += it.price * q;
      });
    });
    return Object.keys(map).map(function (k) {
      var e = map[k], p = e.id ? findProduct(e.id) : null;
      e.product = p; if (p) e.name = p.name;
      return e;
    }).sort(function (a, b) { return b.units - a.units || b.sales - a.sales; });
  }
  /* customers, from the orders: one per phone number (or email, or name) */
  function customers(includeCancelled) {
    var map = {};
    orders.list.forEach(function (o) {
      if (!includeCancelled && o.status === "cancelled") return;
      var key = waNumberOf(o.customer_phone) || String(o.customer_email || "").toLowerCase() || String(o.customer_name || "").toLowerCase();
      if (!key) return;
      var c = map[key] || (map[key] = { key: key, name: o.customer_name, phone: o.customer_phone, email: o.customer_email, orders: 0, spent: 0, last: o.created_at });
      c.orders++;
      c.spent += o.gift ? o.total : orderValue(o);
      if (o.created_at > c.last) { c.last = o.created_at; c.name = o.customer_name; }
    });
    return Object.keys(map).map(function (k) { return map[k]; });
  }

  /* ---------- the page ---------- */
  function renderOverviewLoading() {
    if (ovPanel.querySelector("[data-ov-root]")) return;
    ovPanel.innerHTML = '<div class="panel-head"><div><h1 class="panel-title" tabindex="-1">Overview</h1></div></div><p class="loading-block" role="status">Loading the overview…</p>';
  }
  function greeting() {
    var h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Colombo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
    return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  }
  function renderOverview() {
    if (!data.loaded) { renderOverviewLoading(); return; }
    var root = ovPanel.querySelector("[data-ov-root]");
    if (!root) {
      var hadFocus = ovPanel.contains(document.activeElement);
      ovPanel.innerHTML =
        '<div data-ov-root>' +
          '<div class="ov-hello">' +
            '<div><p class="ov-hello__date" data-ov-date></p><h1 class="ov-hello__title" tabindex="-1" data-ov-greet></h1></div>' +
            '<div class="ov-quick">' +
              (isStaff() ? "" : '<button class="btn btn--solid" type="button" data-ov-act="new-product">' + icon("i-plus") + "Add product</button>") +
              '<button class="btn btn--outline" type="button" data-ov-act="orders">View orders</button>' +
              '<a class="btn btn--outline" href="/" target="_blank" rel="noopener">View site<span class="visually-hidden"> (opens in a new tab)</span></a>' +
              '<button class="btn btn--outline ov-sound" type="button" data-ov-act="sound" aria-pressed="true" data-k="sound"></button>' +
            "</div>" +
          "</div>" +
          '<div class="ov-search" role="search">' +
            '<label class="visually-hidden" for="ov-q">Search orders, products and customers</label>' +
            '<div class="ov-search__box">' + icon("i-search") +
              '<input id="ov-q" type="search" placeholder="Search orders, products and customers: number, name, phone…" autocomplete="off" data-ov-q aria-describedby="ov-q-count" aria-controls="ov-results">' +
            "</div>" +
            '<p class="visually-hidden" id="ov-q-count" aria-live="polite" data-ov-count></p>' +
            '<div class="ov-results card" id="ov-results" data-ov-results hidden></div>' +
          "</div>" +
          '<section class="ov-stats" aria-label="Today" data-ov="stats"></section>' +
          '<div class="ov-grid">' +
            '<div class="ov-col">' +
              '<section class="card" aria-labelledby="ov-sales-t" data-ov="sales"></section>' +
              '<section class="card" aria-labelledby="ov-pipe-t" data-ov="pipe"></section>' +
              '<section class="card" aria-labelledby="ov-recent-t" data-ov="recent"></section>' +
              '<section class="card" aria-labelledby="ov-best-t" data-ov="best"></section>' +
            "</div>" +
            '<div class="ov-col">' +
              '<section class="card" aria-labelledby="ov-todo-t" data-ov="todo"></section>' +
              '<section class="card" aria-labelledby="ov-stock-t" data-ov="stock"></section>' +
              '<section class="card" aria-labelledby="ov-wait-t" data-ov="waits" hidden></section>' +
              '<section class="card" aria-labelledby="ov-cust-t" data-ov="customers"></section>' +
            "</div>" +
          "</div>" +
        "</div>";
      $("[data-ov-q]", ovPanel).value = ov.search;
      if (hadFocus) $("[data-ov-greet]", ovPanel).focus({ preventScroll: true });
    }
    // keep the keyboard where it was when the numbers are redrawn (every minute)
    var active = document.activeElement, key = active && ovPanel.contains(active) && active.getAttribute("data-k");
    $("[data-ov-date]", ovPanel).textContent = dayLabel(lkToday(), true) + " " + lkToday().slice(0, 4);
    $("[data-ov-greet]", ovPanel).textContent = greeting();
    var snd = $("[data-ov-act=sound]", ovPanel), on = soundOn();
    snd.setAttribute("aria-pressed", on ? "true" : "false");
    snd.innerHTML = icon(on ? "i-bell" : "i-bell-off") + (on ? "Sound on" : "Sound off") + '<span class="visually-hidden"> for new orders</span>';
    ovStats(); ovSales(); ovPipe(); ovRecent(); ovBest(); ovTodo(); ovStock(); ovWaits(); ovCustomers();
    ovResults();
    if (key) { var back = $('[data-k="' + key + '"]', ovPanel); if (back) back.focus({ preventScroll: true }); }
  }

  function ordersProblem() { return !orders.loaded && orders.error; }
  function ovStats() {
    var box = $("[data-ov=stats]", ovPanel), t = lkToday(), y = shiftDay(t, -1), month = t.slice(0, 7);
    var ok = orders.loaded, dash = '<span aria-label="not available">—</span>';
    var todays = ok ? liveOrders().filter(function (o) { return lkDate(o.created_at) === t; }) : [];
    var awaitingToday = todays.filter(function (o) { return orderStage(o) === "awaiting"; }).length;
    var st = salesOn(t), sy = salesOn(y);
    var monthTotal = 0;
    if (ok) liveOrders().forEach(function (o) { if (lkDate(o.created_at).slice(0, 7) === month) monthTotal += orderValue(o); });
    var change = "";
    if (ok) {
      if (!sy.total) change = st.total ? '<span class="ov-change ov-change--up">New</span> vs nothing yesterday' : "Nothing yesterday either";
      else {
        var pct = Math.round((st.total - sy.total) * 100 / sy.total);
        change = '<span class="ov-change ov-change--' + (pct > 0 ? "up" : pct < 0 ? "down" : "same") + '">' + (pct > 0 ? "+" : pct < 0 ? "−" : "") + Math.abs(pct) + "%</span> vs yesterday (" + esc(lkr(sy.total)) + ")";
      }
    }
    var v = ov.visits, alerts = data.loaded ? stockAlerts() : null;
    var soldOut = alerts ? alerts.filter(function (a) { return a.n <= 0; }).length : 0;
    box.innerHTML =
      '<div class="card ov-stat"><h2 class="ov-stat__label">New orders today</h2>' +
        '<p class="ov-stat__num">' + (ok ? todays.length : dash) + "</p>" +
        '<p class="ov-stat__sub">' + (ok ? (todays.length ? "<strong>" + awaitingToday + "</strong> " + (awaitingToday === 1 ? "awaits" : "await") + " payment" : "None yet today") : "Orders didn’t load") + "</p></div>" +
      '<div class="card ov-stat"><h2 class="ov-stat__label">Sales today</h2>' +
        '<p class="ov-stat__num">' + (ok ? "<small>LKR</small>" + esc(st.total.toLocaleString("en-LK")) : dash) + "</p>" +
        '<p class="ov-stat__sub">' + (ok ? change + "<br>This month: <strong>" + esc(lkr(monthTotal)) + "</strong>" + ovProfitText(t, month) : "Orders didn’t load") + "</p></div>" +
      (isStaff()
        ? '<div class="card ov-stat"><h2 class="ov-stat__label">To pack</h2>' +
            '<p class="ov-stat__num">' + (ok ? liveOrders().filter(function (o) { return orderStage(o) === "topack"; }).length : dash) + "</p>" +
            '<p class="ov-stat__sub">' + (ok ? "Paid or cash on delivery, not shipped yet" : "Orders didn’t load") + "</p></div>"
        : '<div class="card ov-stat"><h2 class="ov-stat__label">Visitors today</h2>' +
        '<p class="ov-stat__num">' + (typeof v === "number" ? esc(v.toLocaleString("en-GB")) : v === undefined ? "…" : dash) + "</p>" +
        '<p class="ov-stat__sub">' + (typeof v === "number"
          ? (v && ok ? "<strong>" + (Math.round(todays.length * 1000 / v) / 10) + "%</strong> became orders (" + plural(todays.length, "order") + " ÷ " + plural(v, "visit") + ")" : "Conversion shows once there are visits")
          : v === undefined ? "Loading…" : "Visitors didn’t load. See the Visitors page.") + "</p></div>") +
      '<div class="card ov-stat"><h2 class="ov-stat__label">Low stock</h2>' +
        '<p class="ov-stat__num">' + (alerts ? alerts.length : dash) + "</p>" +
        '<p class="ov-stat__sub">' + (alerts ? (alerts.length ? "Colour + size options with " + LOW_STOCK + " or fewer left" + (soldOut ? ", <strong>" + soldOut + "</strong> sold out" : "") : "Nothing is running low") : "Products didn’t load") + "</p></div>";
  }

  /* under "Sales today": the profit today and this month (after 16, once cost prices are typed) */
  function ovProfitText(t, month) {
    if (!productToolsDb() || !data.costs || !orders.loaded) return "";
    var day = profitOn(orders.list.filter(function (o) { return lkDate(o.created_at) === t; }));
    var mon = profitOn(orders.list.filter(function (o) { return lkDate(o.created_at).slice(0, 7) === month; }));
    if (!mon.counted && !mon.left) return "";
    if (!mon.counted) return '<br><span class="ov-profit">Profit shows once the pieces sold have cost prices (Products → Edit).</span>';
    var about = function (x) { return x.estimate ? "≈ " : ""; };
    return '<br><span class="ov-profit">Profit today: <strong>' + esc(about(day) + signedLkr(day.total)) + "</strong> · month: <strong>" + esc(about(mon) + signedLkr(mon.total)) + "</strong>" +
      (mon.left ? " (" + plural(mon.left, "order") + " without cost prices left out)" : "") + "</span>";
  }

  /* "Notify me when back in stock": who's waiting, most first */
  function ovWaits() {
    var box = $("[data-ov=waits]", ovPanel);
    if (!box) return;
    box.hidden = !productToolsDb() || isStaff();
    if (box.hidden) { box.innerHTML = ""; return; }
    var groups = waitGroups(null), n = groups.reduce(function (a, g) { return a + g.n; }, 0);
    box.innerHTML = '<div class="card__head"><h2 class="card__title" id="ov-wait-t">Waiting for restock</h2>' +
        (n ? '<button class="card__link" type="button" data-ov-act="waits-csv" data-k="waits-csv">Export CSV</button>' : "") + "</div>" +
      (!data.waits ? '<div class="card__body"><p class="card__empty">— The requests didn’t load. Reload the page to try again.</p></div>'
        : !groups.length ? '<div class="card__body"><p class="card__empty">No requests yet. When a size is sold out, customers can ask to be told when it’s back; they show here.</p></div>'
        : '<p class="card__body ov-wait__sum">' + plural(n, "request") + " for " + plural(groups.length, "size") + ".</p>" +
          '<ul class="ov-list">' + groups.slice(0, 6).map(function (g, i) {
            var inner = thumbHTML(g.p ? productPhotos(g.p)[0] : null) +
              '<span class="ov-row__main"><span class="ov-row__title" style="display:block">' + esc(g.label) + "</span></span>" +
              '<span class="ov-row__side"><span><strong>' + g.n + "</strong> waiting</span></span>";
            return "<li>" + (g.p ? '<button class="ov-row" type="button" data-ov-act="product" data-id="' + esc(g.p.id) + '" data-k="wait-' + i + '">' + inner + "</button>" : '<div class="ov-row">' + inner + "</div>") + "</li>";
          }).join("") + "</ul>" +
          (groups.length > 6 ? '<p class="card__body ov-wait__more">+ ' + plural(groups.length - 6, "more size") + " in the CSV.</p>" : ""));
  }

  /* sales, last 7 days: one bar a day (today in black), "Show as table" for the numbers */
  function ovSales() {
    var box = $("[data-ov=sales]", ovPanel), t = lkToday();
    var days = [];
    for (var i = 6; i >= 0; i--) { var d = shiftDay(t, -i), s = salesOn(d); days.push({ day: d, total: s.total, count: s.count, today: i === 0 }); }
    var week = days.reduce(function (n, d) { return n + d.total; }, 0);
    box.innerHTML =
      '<div class="card__head"><h2 class="card__title" id="ov-sales-t">Sales, last 7 days</h2>' +
        (orders.loaded ? '<button class="ov-table-toggle" type="button" data-ov-act="table" aria-expanded="' + ov.showTable + '" aria-controls="ov-sales-table" data-k="table">' + (ov.showTable ? "Show as chart" : "Show as table") + "</button>" : "") + "</div>" +
      '<div class="card__body">' +
        (!orders.loaded ? '<p class="card__empty">' + (ordersProblem() ? "— The orders didn’t load." : "Loading…") + "</p>"
          : ov.showTable
            ? '<table class="ov-table" id="ov-sales-table"><thead><tr><th scope="col">Day</th><th scope="col">Orders</th><th scope="col">Sales</th></tr></thead><tbody>' +
                days.map(function (d) { return '<tr' + (d.today ? ' class="is-today"' : "") + '><th scope="row">' + esc(dayLabel(d.day) + (d.today ? " (today)" : "")) + "</th><td>" + d.count + "</td><td>" + esc(lkr(d.total)) + "</td></tr>"; }).join("") +
                '<tr><th scope="row">7 days</th><td>' + days.reduce(function (n, d) { return n + d.count; }, 0) + "</td><td>" + esc(lkr(week)) + "</td></tr>" +
              "</tbody></table>"
            : '<div class="ov-chart" data-ov-chart></div><p class="ov-chart__note">' + esc(lkr(week)) + " in 7 days. Cancelled orders aren’t counted.</p>") +
      "</div>";
    if (orders.loaded && !ov.showTable) drawSalesChart(days);
  }
  function drawSalesChart(days) {
    var box = $("[data-ov-chart]", ovPanel);
    if (!box) return;
    var W = Math.max(240, Math.round(box.clientWidth || 520)), H = W < 420 ? 170 : 200;
    var T = 22, B = 26, L = 0, R = 0, ih = H - T - B, n = days.length, slot = (W - L - R) / n, bw = Math.min(44, slot * 0.6);
    var max = Math.max.apply(null, days.map(function (d) { return d.total; })) || 1;
    var bars = days.map(function (d, i) {
      var h = d.total ? Math.max(2, Math.round(d.total / max * ih)) : 0, x = L + slot * i + (slot - bw) / 2, y = T + ih - h;
      var tip = dayLabel(d.day) + (d.today ? " (today)" : "") + ": " + lkr(d.total) + ", " + plural(d.count, "order");
      return '<g><title>' + esc(tip) + "</title>" +
        '<rect class="ov-chart__hit" x="' + (L + slot * i) + '" y="0" width="' + slot + '" height="' + H + '"/>' +
        '<rect class="ov-chart__bar' + (d.today ? " ov-chart__bar--today" : "") + '" x="' + x.toFixed(1) + '" y="' + y + '" width="' + bw.toFixed(1) + '" height="' + h + '"/>' +
        (d.total ? '<text class="ov-chart__val" x="' + (x + bw / 2).toFixed(1) + '" y="' + (y - 6) + '" text-anchor="middle">' + esc(compact(d.total)) + "</text>" : "") +
        '<text class="ov-chart__tick' + (d.today ? " ov-chart__tick--today" : "") + '" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(d.today ? "Today" : dayLabel(d.day)) + "</text></g>";
    }).join("");
    var summary = "Sales, last 7 days: " + days.map(function (d) { return dayLabel(d.day) + " " + lkr(d.total); }).join(", ") + ".";
    box.innerHTML = '<svg class="ov-chart__svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(summary) + '">' +
      '<line class="ov-chart__grid" x1="0" x2="' + W + '" y1="' + (T + ih + 0.5) + '" y2="' + (T + ih + 0.5) + '"/>' + bars + "</svg>";
  }

  function ovPipe() {
    var box = $("[data-ov=pipe]", ovPanel), counts = { awaiting: 0, topack: 0, shipped: 0, delivered: 0 };
    orders.list.forEach(function (o) { var st = orderStage(o); if (counts[st] !== undefined) counts[st]++; });
    box.innerHTML = '<div class="card__head"><h2 class="card__title" id="ov-pipe-t">Order pipeline</h2><button class="card__link" type="button" data-ov-act="orders" data-k="pipe-all">All orders</button></div>' +
      '<div class="ov-pipe" style="margin-top: var(--space-3); border-top: 1px solid var(--admin-line)">' +
        Object.keys(STAGES).map(function (k) {
          return '<button class="ov-pipe__step" type="button" data-ov-act="stage" data-stage="' + k + '" data-k="stage-' + k + '">' +
            '<span class="ov-pipe__num">' + (orders.loaded ? counts[k] : "—") + "</span>" +
            '<span class="ov-pipe__label">' + esc(STAGES[k].label) + '<span class="visually-hidden">: show these orders</span></span></button>';
        }).join("") +
      "</div>";
  }

  function ovRecent() {
    var box = $("[data-ov=recent]", ovPanel), list = orders.list.slice(0, 5);
    box.innerHTML = '<div class="card__head"><h2 class="card__title" id="ov-recent-t">Recent orders</h2><button class="card__link" type="button" data-ov-act="orders" data-k="recent-all">View all</button></div>' +
      (!orders.loaded ? '<div class="card__body"><p class="card__empty">' + (ordersProblem() ? "— The orders didn’t load." : "Loading…") + "</p></div>"
        : !list.length ? '<div class="card__body"><p class="card__empty">No orders yet. Orders placed on the website appear here.</p></div>'
        : '<ul class="ov-list" style="margin-top: var(--space-2)">' + list.map(function (o) {
            var wa = waNumberOf(o.customer_phone);
            return "<li><div class=\"ov-recent\">" +
              '<button class="ov-recent__open" type="button" data-ov-act="order" data-id="' + esc(o.id) + '" data-k="recent-' + esc(o.id) + '">' +
                '<p class="ov-row__title">' + esc(o.order_number) + " <span>· " + esc(o.customer_name) + "</span></p>" +
                '<p class="ov-row__meta">' + esc(ago(o.created_at)) + " · " + esc(o.gift ? "gift card" : plural(orderPieces(o), "piece")) + "</p></button>" +
              '<div class="ov-recent__side"><span>' + esc(lkr(o.total)) + "</span>" + stateBadge(o) + "</div>" +
              (wa ? '<a class="mini-btn ov-wa" href="' + esc(waStageLink(o)) + '" target="_blank" rel="noopener" data-k="wa-' + esc(o.id) + '" aria-label="WhatsApp ' + esc(o.customer_name) + " about " + esc(o.order_number) + " (" + esc(orderState(o).label) + ' message)">' + icon("i-wa") + "WhatsApp</a>" : "<span></span>") +
            "</div></li>";
          }).join("") + "</ul>");
  }

  function ovTodo() {
    var box = $("[data-ov=todo]", ovPanel), items = [];
    var head = '<div class="card__head"><h2 class="card__title" id="ov-todo-t">To do</h2></div>';
    if (!orders.loaded && !data.loaded) { box.innerHTML = head + '<div class="card__body"><p class="card__empty">Loading…</p></div>'; return; }
    function group(list, max, one, more, mark, filter) {
      list.slice(0, max).forEach(function (o) { items.push(one(o)); });
      if (list.length > max) items.push({ text: "+ " + (list.length - max) + " " + more, mark: mark, act: filter });
    }
    var slipped = orders.list.filter(slipWaiting).reverse();
    var awaiting = orders.list.filter(function (o) { return orderStage(o) === "awaiting" && !slipWaiting(o); }).reverse();   // oldest first
    group(slipped, 3, function (o) {
      var sl = slipsOf(o)[0];
      return { text: "Slip uploaded for <strong>" + esc(o.order_number) + "</strong>: check it and mark paid", meta: esc(o.customer_name) + " · " + esc(lkr(dueOf(o))) + " · " + esc(ago(sl.uploaded_at)), mark: "green", act: 'data-ov-act="order" data-id="' + esc(o.id) + '"', k: "todo-slip-" + o.id };
    }, "more slips to check", "green", 'data-ov-act="stage" data-stage="slip"');
    var pack = orders.list.filter(function (o) { return orderStage(o) === "topack"; }).reverse();
    group(awaiting, 3, function (o) {
      return { text: "Check payment for <strong>" + esc(o.order_number) + "</strong>", meta: esc(o.customer_name) + " · " + esc(lkr(dueOf(o))) + " · " + esc(ago(o.created_at)), mark: "amber", act: 'data-ov-act="order" data-id="' + esc(o.id) + '"', k: "todo-o-" + o.id };
    }, "more payments to check", "amber", 'data-ov-act="stage" data-stage="awaiting"');
    group(pack, 3, function (o) {
      return { text: "Pack <strong>" + esc(o.order_number) + "</strong>", meta: esc(o.customer_name) + " · " + esc(plural(orderPieces(o), "piece")) + (o.payment_method === "cod" && o.payment_status !== "paid" ? " · cash on delivery" : " · paid"), mark: "", act: 'data-ov-act="order" data-id="' + esc(o.id) + '"', k: "todo-p-" + o.id };
    }, "more orders to pack", "", 'data-ov-act="stage" data-stage="topack"');
    if (data.loaded) {
      var low = stockAlerts();
      low.slice(0, 3).forEach(function (a, i) {
        items.push({ text: "Restock <strong>" + esc(a.label) + "</strong>", meta: a.n <= 0 ? "Sold out" : a.n + " left", mark: a.n <= 0 ? "red" : "amber", act: 'data-ov-act="product" data-id="' + esc(a.p.id) + '"', k: "todo-s-" + i });
      });
      if (low.length > 3) items.push({ text: "+ " + (low.length - 3) + " more sizes running low", mark: "amber", act: 'data-ov-act="products"', k: "todo-s-more" });
    }
    items.forEach(function (it, i) { if (!it.k) it.k = "todo-more-" + i; });
    box.innerHTML = head + (items.length
      ? '<ul class="ov-list" style="margin-top: var(--space-2)">' + items.map(function (it) {
          return '<li><button class="ov-row" type="button" ' + it.act + ' data-k="' + esc(it.k) + '">' +
            '<span class="ov-todo__mark' + (it.mark ? " ov-todo__mark--" + it.mark : "") + '" aria-hidden="true"></span>' +
            '<span class="ov-row__main"><span class="ov-row__title" style="display:block;font-weight:400">' + it.text + "</span>" +
              (it.meta ? '<span class="ov-row__meta" style="display:block">' + it.meta + "</span>" : "") + "</span>" +
            '<svg class="icon ov-todo__go" aria-hidden="true"><use href="#i-right"/></svg></button></li>';
        }).join("") + "</ul>"
      : '<p class="ov-done">' + (ordersProblem() ? "— The orders didn’t load, so this list may be missing things." : "All done. Nothing needs you right now.") + "</p>");
  }

  function ovStock() {
    var box = $("[data-ov=stock]", ovPanel), list = data.loaded ? stockAlerts() : [];
    box.innerHTML = '<div class="card__head"><h2 class="card__title" id="ov-stock-t">Inventory alerts</h2><button class="card__link" type="button" data-ov-act="products" data-k="stock-all">All products</button></div>' +
      (!list.length ? '<div class="card__body"><p class="card__empty">Nothing is running low. Sizes with a stock count of ' + LOW_STOCK + " or fewer show here.</p></div>"
        : '<ul class="ov-list" style="margin-top: var(--space-2)">' + list.slice(0, 5).map(function (a, i) {
            return '<li><button class="ov-row" type="button" data-ov-act="product" data-id="' + esc(a.p.id) + '" data-k="stock-' + i + '">' + thumbHTML(a.photo) +
              '<span class="ov-row__main"><span class="ov-row__title" style="display:block">' + esc(a.label) + "</span></span>" +
              '<span class="ov-row__side">' + stockBadge(a.n) + "</span></button></li>";
          }).join("") + "</ul>");
  }

  function ovBest() {
    var box = $("[data-ov=best]", ovPanel), list = orders.loaded ? bestSellers().slice(0, 5) : [];
    box.innerHTML = '<div class="card__head"><h2 class="card__title" id="ov-best-t">Best sellers, last 30 days</h2></div>' +
      (!orders.loaded ? '<div class="card__body"><p class="card__empty">' + (ordersProblem() ? "— The orders didn’t load." : "Loading…") + "</p></div>"
        : !list.length ? '<div class="card__body"><p class="card__empty">No sales in the last 30 days yet.</p></div>'
        : '<ul class="ov-list" style="margin-top: var(--space-2)">' + list.map(function (e, i) {
            var inner = '<span class="ov-row__rank">' + (i + 1) + "</span>" + thumbHTML(e.product ? productPhotos(e.product)[0] : null) +
              '<span class="ov-row__main"><span class="ov-row__title" style="display:block">' + esc(e.name) + "</span>" +
              '<span class="ov-row__meta" style="display:block">' + esc(lkr(e.sales)) + "</span></span>" +
              '<span class="ov-row__side"><span><strong>' + e.units + "</strong> sold</span></span>";
            return "<li>" + (e.product ? '<button class="ov-row" type="button" data-ov-act="product" data-id="' + esc(e.product.id) + '" data-k="best-' + i + '">' + inner + "</button>" : '<div class="ov-row">' + inner + "</div>") + "</li>";
          }).join("") + "</ul>");
  }

  function ovCustomers() {
    var box = $("[data-ov=customers]", ovPanel);
    var list = orders.loaded ? customers(false).sort(function (a, b) { return b.orders - a.orders || b.spent - a.spent; }).slice(0, 5) : [];
    box.innerHTML = '<div class="card__head"><h2 class="card__title" id="ov-cust-t">Top customers</h2></div>' +
      (!orders.loaded ? '<div class="card__body"><p class="card__empty">' + (ordersProblem() ? "— The orders didn’t load." : "Loading…") + "</p></div>"
        : !list.length ? '<div class="card__body"><p class="card__empty">Customers show here after their first order.</p></div>'
        : '<ul class="ov-list" style="margin-top: var(--space-2)">' + list.map(function (c, i) {
            return '<li><button class="ov-row" type="button" data-ov-act="customer" data-q="' + esc(c.phone || c.email || c.name) + '" data-k="cust-' + i + '">' +
              '<span class="ov-row__rank">' + (i + 1) + "</span>" +
              '<span class="ov-row__main"><span class="ov-row__title" style="display:block">' + esc(c.name) + "</span>" +
                '<span class="ov-row__meta" style="display:block">' + esc(c.phone || c.email || "") + "</span></span>" +
              '<span class="ov-row__side"><span><strong>' + c.orders + "</strong> " + (c.orders === 1 ? "order" : "orders") + "</span>" +
                '<span class="ov-row__meta">' + esc(lkr(c.spent)) + "</span></span></button></li>";
          }).join("") + "</ul>");
  }

  /* ---------- one search box: orders, products, customers ---------- */
  function ovResults() {
    var box = $("[data-ov-results]", ovPanel), count = $("[data-ov-count]", ovPanel);
    var q = ov.search.trim().toLowerCase(), qd = q.replace(/\D/g, "");
    if (!q) { box.hidden = true; box.innerHTML = ""; count.textContent = ""; return; }
    function phoneHit(phone) {
      if (qd.length < 3) return false;
      var pd = String(phone || "").replace(/\D/g, "");
      return pd.indexOf(qd) >= 0 || pd.indexOf(qd.replace(/^94/, "0")) >= 0 || ("94" + pd.slice(1)).indexOf(qd) >= 0;
    }
    var o = orders.list.filter(function (x) {
      return String(x.order_number || "").toLowerCase().indexOf(q) >= 0 || String(x.customer_name || "").toLowerCase().indexOf(q) >= 0 || phoneHit(x.customer_phone);
    });
    var p = data.products.filter(function (x) {
      return [x.name, x.product_code || "", x.category, x.slug].join(" ").toLowerCase().indexOf(q) >= 0;
    });
    var c = customers(true).filter(function (x) {
      return String(x.name || "").toLowerCase().indexOf(q) >= 0 || String(x.email || "").toLowerCase().indexOf(q) >= 0 || phoneHit(x.phone);
    });
    function grp(title, list, row) {
      if (!list.length) return "";
      return '<div class="ov-results__group"><h2 class="ov-results__title">' + title + " (" + list.length + ")</h2><ul>" + list.slice(0, 5).map(row).join("") + "</ul></div>";
    }
    var html =
      grp("Orders", o, function (x) {
        return '<li><button class="ov-result" type="button" data-ov-act="order" data-id="' + esc(x.id) + '" data-k="r-o-' + esc(x.id) + '">' +
          '<span class="ov-result__main"><strong>' + esc(x.order_number) + "</strong> · " + esc(x.customer_name) + " · " + esc(x.customer_phone || "") + "</span>" +
          '<span class="ov-result__side">' + esc(lkr(x.total)) + "</span>" + stateBadge(x) + "</button></li>";
      }) +
      grp("Products", p, function (x) {
        return '<li><button class="ov-result" type="button" data-ov-act="product" data-id="' + esc(x.id) + '" data-k="r-p-' + esc(x.id) + '">' + thumbHTML(productPhotos(x)[0]) +
          '<span class="ov-result__main"><strong>' + esc(x.name) + "</strong>" + (has(x.product_code) ? " · " + esc(x.product_code) : "") + "</span>" +
          '<span class="ov-result__side">' + esc(scheduled(x) ? "Scheduled" : x.published ? x.category : "Hidden") + "</span></button></li>";
      }) +
      grp("Customers", c, function (x) {
        return '<li><button class="ov-result" type="button" data-ov-act="customer" data-q="' + esc(x.phone || x.email || x.name) + '" data-k="r-c-' + esc(x.key) + '">' +
          '<span class="ov-result__main"><strong>' + esc(x.name) + "</strong> · " + esc(x.phone || x.email || "") + "</span>" +
          '<span class="ov-result__side">' + esc(plural(x.orders, "order")) + "</span></button></li>";
      });
    box.hidden = false;
    box.innerHTML = html || '<p class="card__body card__empty">Nothing found for “' + esc(ov.search.trim()) + "”. Try an order number (CUR-0015), a name or a phone number.</p>";
    var n = o.length + p.length + c.length;
    count.textContent = n ? plural(o.length, "order") + ", " + plural(p.length, "product") + ", " + plural(c.length, "customer") + " found." : "Nothing found.";
  }

  /* today's visits (the Visitors function; kept 10 minutes like the Visitors page) */
  async function loadOverviewVisitors(force) {
    if (!sb || ov.visitsLoading || isStaff()) return;
    if (!force && ov.visits !== undefined && Date.now() - ov.visitsAt < VIS_KEEP_MS) return;
    var have = vis.got.today;
    if (!force && have && Date.now() - have.at < VIS_KEEP_MS) { ov.visits = have.d.totals.visits; ov.visitsAt = have.at; if (activeTab === "overview") renderOverview(); return; }
    ov.visitsLoading = true;
    var got = await visFetch("today");
    ov.visitsLoading = false;
    if (!currentUser) return;
    if (got.res) { vis.got.today = { at: Date.now(), d: got.res }; ov.visits = Number(got.res.totals.visits) || 0; }
    else ov.visits = null;
    ov.visitsAt = Date.now();
    if (activeTab === "overview") renderOverview();
  }

  /* open a product from the Overview (asks first if another product has unsaved changes) */
  async function goToProduct(p) {
    selectTab("products", false);
    if (isStaff()) { if (p) openStock(p); return; }
    if (productEd) {
      if (p && productEd.id === p.id) { window.scrollTo(0, 0); var t = $("[data-ed-title]"); if (t) t.focus({ preventScroll: true }); return; }
      await closeProduct();
      if (productEd) return;          // they chose to keep editing
    }
    openProduct(p);
  }
  async function goToProducts() {
    selectTab("products", true);
  }

  ovPanel.addEventListener("input", function (e) {
    if (!e.target.matches("[data-ov-q]")) return;
    ov.search = e.target.value;
    ovResults();
  });
  ovPanel.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && e.target.matches("[data-ov-q]") && ov.search) { e.preventDefault(); e.target.value = ""; ov.search = ""; ovResults(); }
  });
  ovPanel.addEventListener("click", function (e) {
    var b = e.target.closest("[data-ov-act]");
    if (!b) return;
    var act = b.getAttribute("data-ov-act");
    if (act === "sound") { setSound(!soundOn()); unlockAudio(); renderOverview(); if (soundOn()) chime(); return; }
    if (act === "table") { ov.showTable = !ov.showTable; ovSales(); var tb = $("[data-ov-act=table]", ovPanel); if (tb) tb.focus(); return; }
    if (act === "new-product") { goToProduct(null); return; }
    if (act === "orders") { goToOrders({}); return; }
    if (act === "products") { goToProducts(); return; }
    if (act === "stage") { goToOrders({ status: b.getAttribute("data-stage") }); return; }
    if (act === "customer") { goToCustomer(b.getAttribute("data-q")); return; }
    if (act === "order") { var o = findOrder(b.getAttribute("data-id")); if (o) goToOrder(o); return; }
    if (act === "waits-csv") { downloadWaits(null); return; }
    if (act === "product") { var p = findProduct(b.getAttribute("data-id")); if (p) goToProduct(p); }
  });
  // the chart follows the card's width
  var ovResize = 0;
  window.addEventListener("resize", function () {
    clearTimeout(ovResize);
    ovResize = setTimeout(function () { if (activeTab === "overview" && data.loaded && !ov.showTable) ovSales(); }, 150);
  });

  /* ------------------------------------------------------------------
     VISITORS: Cloudflare Web Analytics (bots left out, /admin left out),
     read by the "analytics" Supabase Edge Function
     (supabase/functions/analytics). The Cloudflare token stays in that
     function's secrets: this page only sends your own sign-in.
     The function keeps each answer for 10 minutes; so does this page.
     ------------------------------------------------------------------ */
  var visPanel = $("[data-panel=visitors]");
  var VIS_KEEP_MS = 10 * 60 * 1000;
  var VIS_PERIODS = [["today", "Today"], ["7d", "Last 7 days"], ["30d", "Last 30 days"]];
  var VIS_CARDS = [
    ["referrers", "Referrers"], ["pages", "Pages"], ["devices", "Device types"],
    ["os", "Operating systems"], ["browsers", "Browsers"], ["countries", "Countries"]
  ];
  var vis = { period: "7d", metric: "visits", got: {}, loading: false, problem: null, more: {}, point: -1 };

  function visReset() { vis.got = {}; vis.problem = null; vis.more = {}; vis.point = -1; vis.refocus = null; if (visPanel) visPanel.innerHTML = ""; }

  async function loadVisitors(force) {
    if (!visPanel || !sb || vis.loading) return;
    var have = vis.got[vis.period];
    if (!force && have && Date.now() - have.at < VIS_KEEP_MS) { renderVisitors(); return; }
    vis.loading = true;
    vis.problem = null;
    if (!have) renderVisitors();
    else { var b = $("[data-vact=refresh]", visPanel); if (b) { b.setAttribute("aria-disabled", "true"); b.lastChild.textContent = "Refreshing…"; } }
    var period = vis.period;
    var got = await visFetch(period), res = got.res, problem = got.problem;
    vis.loading = false;
    if (!currentUser) return;
    if (res) vis.got[period] = { at: Date.now(), d: res };
    else vis.problem = problem;
    if (period === vis.period) renderVisitors();
  }

  /* one period from the "analytics" function: { res } or { problem } (also used by the Overview) */
  async function visFetch(period) {
    var res = null, problem = null;
    try {
      var s = await sb.auth.getSession();
      var token = s && s.data && s.data.session && s.data.session.access_token;
      if (!token) throw new Error("signed out");
      var ctl = window.AbortController ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctl) ctl.abort(); }, REQUEST_TIMEOUT_MS);
      var r = await fetch(CFG.url.replace(/\/+$/, "") + "/functions/v1/analytics?period=" + encodeURIComponent(period), {
        headers: { Authorization: "Bearer " + token, apikey: CFG.publishableKey },
        signal: ctl ? ctl.signal : undefined
      });
      clearTimeout(timer);
      var body = null;
      try { body = await r.json(); } catch (e) { /* not JSON */ }
      if (r.ok && body && body.totals) res = body;
      else if (r.status === 503 && body && body.error === "not_configured") problem = { kind: "setup", missing: body.missing || [] };
      else if (r.status === 404) problem = { kind: "deploy" };
      else if (r.status === 403 || r.status === 401) problem = { kind: "denied" };
      else if (r.status === 502 && body && body.error === "cloudflare") problem = { kind: "cloudflare", detail: body.message || "" };
      else problem = { kind: "error", detail: "HTTP " + r.status };
    } catch (e) {
      problem = { kind: "offline" };
    }
    return { res: res, problem: problem };
  }

  /* ---------- names ---------- */
  function visNum(n) { return Number(n || 0).toLocaleString("en-GB"); }
  var VIS_PAGES = {
    "/": "Home page", "/index": "Home page", "/shop": "Shop (everything)", "/shop/new": "New in",
    "/product": "Product pages", "/size-guide": "Size guide", "/privacy": "Privacy policy", "/terms": "Terms", "/returns": "Returns policy",
    "/bag": "Bag", "/checkout": "Checkout", "/order": "Order page", "/wishlist": "Wishlist",
    "/account": "My account", "/404": "Page not found"
  };
  /* "/product/verona-co-ord-set" (or the old "/product?id=…") → the product's name; "/shop/dresses" → "Dresses" */
  function visPageName(raw) {
    var path = String(raw || "/"), query = "";
    var q = path.indexOf("?");
    if (q >= 0) { query = path.slice(q + 1); path = path.slice(0, q); }
    path = path.toLowerCase().replace(/\.html$/, "").replace(/\/+$/, "") || "/";
    if (path === "/product" && query) {
      var id = new URLSearchParams(query).get("id");
      var p = id && data.products.filter(function (x) { return x.slug === id || x.id === id; })[0];
      if (p) return p.name;
      if (id) return "Product: " + id;
    }
    var pm = /^\/product\/([^\/]+)$/.exec(path);
    if (pm) {
      var key = decodeURIComponent(pm[1]);
      var pid = data.oldSlugs && data.oldSlugs[key];
      var pr = data.products.filter(function (x) { return x.slug === key || (pid && x.id === pid); })[0];
      return pr ? pr.name : "Product: " + key;
    }
    var m = /^\/shop\/([^\/]+)$/.exec(path);
    if (m && m[1] !== "new") {
      var slugName = decodeURIComponent(m[1]);
      var c = (data.categories || []).filter(function (x) { return x.slug === slugName; })[0];
      return c ? c.name : capital(slugName.replace(/-/g, " "));
    }
    return VIS_PAGES[path] || path;
  }
  var visRegion = null;
  try { visRegion = new Intl.DisplayNames(["en"], { type: "region" }); } catch (e) { /* old browser: codes */ }
  function visCountry(code) {
    code = String(code || "");
    if (/^[A-Z]{2}$/.test(code) && code !== "XX" && code !== "T1" && visRegion) {
      try { return visRegion.of(code) || code; } catch (e) { return code; }
    }
    return code === "XX" || code === "T1" ? "Unknown" : code;
  }
  function visDevice(t) { t = String(t || ""); return t === "Unknown" ? t : capital(t.toLowerCase()); }

  /* a card's rows: named, the same names added together, biggest first */
  function visRows(key, d) {
    var name = key === "pages" ? visPageName : key === "countries" ? visCountry : key === "devices" ? visDevice : function (n) { return n; };
    var by = {}, list = [];
    (d[key] || []).forEach(function (r) {
      var n = name(r.name);
      if (!by[n]) { by[n] = { name: n, visits: 0, views: 0 }; list.push(by[n]); }
      by[n].visits += Number(r.visits || 0); by[n].views += Number(r.views || 0);
    });
    var m = vis.metric, o = m === "visits" ? "views" : "visits";
    return list.filter(function (r) { return r[m] > 0; })
      .sort(function (a, b) { return b[m] - a[m] || b[o] - a[o] || a.name.localeCompare(b.name); });
  }

  /* ---------- times ---------- */
  var VIS_TZ = "Asia/Colombo";
  function visWhen(point, bucket, long) {
    if (bucket === "hour") {
      var dt = new Date(point.t);
      return dt.toLocaleTimeString("en-GB", { timeZone: VIS_TZ, hour: "numeric", hour12: true }).replace(/^0/, "12")
        .replace(/\s/g, " ") + (long ? " (Sri Lanka time)" : "");
    }
    var day = new Date(point.t + "T12:00:00Z");
    return day.toLocaleDateString("en-GB", long ? { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" } : { day: "numeric", month: "short", timeZone: "UTC" });
  }

  /* ---------- the chart (one line: visits or page views) ---------- */
  function visChart(d) {
    var box = $("[data-vchart]", visPanel);
    if (!box) return;
    var pts = d.series || [], m = vis.metric, word = m === "visits" ? "visits" : "page views";
    var cs = getComputedStyle(box), inner = box.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    var W = Math.max(240, Math.round(inner || 600)), H = W < 500 ? 180 : 230;
    var L = 44, R = 12, T = 12, B = 28, iw = W - L - R, ih = H - T - B;
    var max = 0;
    pts.forEach(function (p) { if (p[m] > max) max = p[m]; });
    // round lines on the scale: steps of 1, 2, 5, 10, 20, 50 …, about four of them
    var raw = Math.max(1, max / 4), pow = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), f = raw / pow;
    var step = Math.max(1, (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow);
    var top = Math.max(4 * step, Math.ceil(max / step) * step);
    var x = function (i) { return L + (pts.length < 2 ? iw / 2 : (i * iw) / (pts.length - 1)); };
    var y = function (v) { return T + ih - (v / top) * ih; };
    var svg = '<svg class="vis-chart__svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" aria-hidden="true" focusable="false">';
    for (var g = 0; g <= top + 0.0001; g += step) {
      var gy = Math.round(y(g)) + 0.5;
      svg += '<line class="vis-chart__grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + gy + '" y2="' + gy + '"/>' +
        '<text class="vis-chart__tick" x="' + (L - 8) + '" y="' + (gy + 4) + '" text-anchor="end">' + visNum(g) + "</text>";
    }
    // x labels: a few, never crowded
    // about one label per 64px, at a round step (every 1, 2, 3, 6 hours; 1, 2, 5, 7 days)
    var fit = Math.max(2, Math.floor(iw / 64)), steps = d.bucket === "hour" ? [1, 2, 3, 6, 12] : [1, 2, 5, 7, 10, 15];
    var every = steps.filter(function (n) { return Math.ceil(pts.length / n) <= fit; })[0] || steps[steps.length - 1];
    pts.forEach(function (p, i) {
      if (i % every !== 0) return;
      var anchor = i === 0 ? "start" : (i === pts.length - 1 ? "end" : "middle");
      svg += '<text class="vis-chart__tick" x="' + x(i) + '" y="' + (H - 8) + '" text-anchor="' + anchor + '">' + esc(visWhen(p, d.bucket)) + "</text>";
    });
    if (pts.length) {
      svg += '<path class="vis-chart__line" d="' + pts.map(function (p, i) { return (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p[m]).toFixed(1); }).join(" ") + '"/>';
      if (pts.length === 1) svg += '<circle class="vis-chart__dot" cx="' + x(0) + '" cy="' + y(pts[0][m]) + '" r="4"/>';
    }
    svg += '<line class="vis-chart__cross" data-vcross x1="0" x2="0" y1="' + T + '" y2="' + (T + ih) + '" hidden/>' +
      '<circle class="vis-chart__dot" data-vdot r="4.5" cx="0" cy="0" hidden/></svg>';
    var total = pts.reduce(function (s, p) { return s + p[m]; }, 0);
    box.innerHTML = svg + '<div class="vis-chart__tip" data-vtip hidden></div>';
    box.onpointerleave = function () { if (document.activeElement !== box) visPoint(-1); };
    box.setAttribute("aria-label", capital(word) + " " + (d.bucket === "hour" ? "by hour today" : "by day") + ": " + visNum(total) + " in all, the most " + visNum(max) +
      ". Use the left and right arrow keys to read each " + (d.bucket === "hour" ? "hour" : "day") + ", or open “Show as a table”.");
    box._vis = { pts: pts, x: x, y: y, m: m, word: word, bucket: d.bucket, W: W };
    if (vis.point >= pts.length) vis.point = -1;
    if (vis.point >= 0) visPoint(vis.point);
  }
  function visPoint(i) {
    var box = $("[data-vchart]", visPanel), c = box && box._vis;
    if (!c) return;
    var cross = $("[data-vcross]", box), dot = $("[data-vdot]", box), tip = $("[data-vtip]", box), live = $("[data-vlive]", visPanel);
    if (i < 0 || !c.pts.length) { cross.setAttribute("hidden", ""); dot.setAttribute("hidden", ""); tip.hidden = true; vis.point = -1; return; }
    i = Math.max(0, Math.min(c.pts.length - 1, i));
    vis.point = i;
    var p = c.pts[i], px = c.x(i), py = c.y(p[c.m]);
    cross.setAttribute("x1", px); cross.setAttribute("x2", px); cross.removeAttribute("hidden");
    dot.setAttribute("cx", px); dot.setAttribute("cy", py); dot.removeAttribute("hidden");
    var text = visWhen(p, c.bucket, true) + ": " + visNum(p[c.m]) + " " + (p[c.m] === 1 ? c.word.replace(/s$/, "") : c.word);
    tip.innerHTML = "<span>" + esc(visWhen(p, c.bucket, true)) + "</span><strong>" + visNum(p[c.m]) + "</strong> " + esc(c.word);
    tip.hidden = false;
    var tw = tip.offsetWidth || 140;
    tip.style.left = Math.max(0, Math.min(c.W - tw, px - tw / 2)) + "px";
    tip.style.top = Math.max(0, py - 58) + "px";
    if (live) live.textContent = text;
  }

  /* ---------- the panel ---------- */
  function visProblemHTML(p) {
    var t;
    if (p.kind === "setup") {
      t = "<p><strong>Visitors isn’t set up yet.</strong> The Cloudflare details still need to be added to Supabase" +
        (p.missing && p.missing.length ? " (missing: " + p.missing.map(function (n) { return "<code>" + esc(n) + "</code>"; }).join(", ") + ")" : "") +
        ". Follow README → Visitors, steps 1 to 4, then click Try again.</p>";
    } else if (p.kind === "deploy") {
      t = "<p><strong>Visitors isn’t switched on yet.</strong> The “analytics” Edge Function hasn’t been added to Supabase. Follow README → Visitors, then click Try again.</p>";
    } else if (p.kind === "denied") {
      t = "<p>Only admins can see the visitor numbers. Sign out and back in, then try again.</p>";
    } else if (p.kind === "cloudflare") {
      t = "<p><strong>Cloudflare didn’t answer just now,</strong> so there are no numbers to show. Try again in a few minutes. If it keeps happening, check the token and IDs in README → Visitors.</p>" +
        (p.detail ? '<p class="vis-detail">Cloudflare said: ' + esc(p.detail) + "</p>" : "");
    } else if (p.kind === "offline") {
      t = "<p><strong>The visitor numbers couldn’t be loaded.</strong> Check your internet connection. If you’ve only just set this up, check the “analytics” Edge Function is deployed (README → Visitors).</p>";
    } else {
      t = "<p>The visitor numbers couldn’t be loaded (" + esc(p.detail || "unknown problem") + "). Try again in a few minutes.</p>";
    }
    return '<div class="notice" role="status">' + t + '<p><button class="text-btn" type="button" data-vact="retry">Try again</button></p></div>';
  }

  function renderVisitors() {
    if (!visPanel) return;
    var got = vis.got[vis.period], d = got && got.d;
    var head = '<div class="panel-head"><div><p class="eyebrow">Website</p><h1 class="panel-title" tabindex="-1">Visitors</h1></div>' +
      '<div class="panel-actions"><button class="btn btn--outline" type="button" data-vact="refresh"' + (vis.loading ? ' aria-disabled="true"' : "") + ">" + icon("i-refresh") + "<span>" + (vis.loading && d ? "Refreshing…" : "Refresh") + "</span></button></div></div>";
    var periods = '<fieldset class="vis-period"><legend class="visually-hidden">Period</legend>' + VIS_PERIODS.map(function (p) {
      return '<label class="vis-period__opt"><input type="radio" name="vis-period" value="' + p[0] + '"' + (vis.period === p[0] ? " checked" : "") + "><span>" + p[1] + "</span></label>";
    }).join("") + "</fieldset>";
    var body;
    if (!d && vis.problem) body = visProblemHTML(vis.problem);
    else if (!d) body = '<p class="loading-block" role="status">Loading the visitor numbers…</p>';
    else {
      var stat = function (key, label, n) {
        return '<button class="vis-stat" type="button" data-vmetric="' + key + '" aria-pressed="' + (vis.metric === key) + '">' +
          '<span class="vis-stat__label">' + label + '</span><span class="vis-stat__num">' + visNum(n) + "</span></button>";
      };
      var tableRows = (d.series || []).map(function (p) {
        return "<tr><th scope=\"row\">" + esc(d.bucket === "hour" ? visWhen(p, d.bucket) : visWhen(p, d.bucket, true)) + "</th><td>" + visNum(p.visits) + "</td><td>" + visNum(p.views) + "</td></tr>";
      }).join("");
      var updated = new Date(d.generatedAt || Date.now()).toLocaleTimeString("en-GB", { timeZone: VIS_TZ, hour: "numeric", minute: "2-digit", hour12: true });
      body =
        (vis.problem ? visProblemHTML(vis.problem) : "") +
        '<div class="vis-stats" role="group" aria-label="Totals (click one to see it on the chart)">' + stat("visits", "Visits", d.totals.visits) + stat("views", "Page views", d.totals.views) + "</div>" +
        '<div class="vis-chart" data-vchart tabindex="0" role="group" aria-roledescription="chart"></div>' +
        '<p class="visually-hidden" aria-live="polite" data-vlive></p>' +
        '<details class="vis-table"><summary>Show as a table</summary><div class="table-scroll"><table><thead><tr><th scope="col">' + (d.bucket === "hour" ? "Hour (Sri Lanka time)" : "Day") +
          '</th><th scope="col">Visits</th><th scope="col">Page views</th></tr></thead><tbody>' + tableRows + "</tbody></table></div></details>" +
        '<div class="vis-grid">' + VIS_CARDS.map(function (c) { return visCardHTML(c[0], c[1], d); }).join("") + "</div>" +
        '<p class="field__hint vis-foot">From Cloudflare Web Analytics, without bots and without the dashboard (/admin). A <strong>visit</strong> is someone arriving from another website or typing the address; one visit can have several <strong>page views</strong>. ' +
        "Sri Lanka time. Updated " + esc(updated) + "; the numbers are refreshed at most every 10 minutes.</p>" +
        '<details class="vis-table" data-vdebug><summary>Raw counts (for checking against Cloudflare)</summary><pre class="vis-raw" tabindex="0">Loading…</pre></details>';
    }
    // keep the keyboard where it was (also across "Loading…", until the button is back)
    var want = (document.activeElement && visPanel.contains(document.activeElement) ? focusKey(document.activeElement) : null) || vis.refocus;
    visPanel.innerHTML = head + periods + body;
    if (d) visChart(d);
    var el = want && ($(want, visPanel) || (/data-vact/.test(want) && $("[data-vact]", visPanel)));
    if (el) { el.focus(); vis.refocus = null; } else vis.refocus = want || null;
  }
  function focusKey(el) {
    if (el.name === "vis-period") return 'input[name="vis-period"][value="' + el.value + '"]';
    if (el.hasAttribute("data-vmetric")) return '[data-vmetric="' + el.getAttribute("data-vmetric") + '"]';
    if (el.hasAttribute("data-vmore")) return '[data-vmore="' + el.getAttribute("data-vmore") + '"]';
    if (el.hasAttribute("data-vchart")) return "[data-vchart]";
    if (el.hasAttribute("data-vact")) return '[data-vact="' + el.getAttribute("data-vact") + '"]';
    if (el.classList.contains("panel-title")) return ".panel-title";
    return null;
  }

  function visCardHTML(key, title, d) {
    var rows = visRows(key, d), m = vis.metric;
    var open = !!vis.more[key], shown = rows.slice(0, open ? 20 : 5);
    var topN = rows.length ? rows[0][m] : 0;
    var id = "vis-" + key;
    var list = shown.length
      ? '<ol class="vis-list" id="' + id + '-list">' + shown.map(function (r, i) {
          var w = topN ? Math.max(1, Math.round((r[m] / topN) * 100)) : 0;
          return '<li class="vis-row" style="--w:' + w + '%"><span class="vis-row__rank">' + (i + 1) + '</span><span class="vis-row__name" title="' + esc(r.name) + '">' + esc(r.name) +
            '</span><span class="vis-row__num">' + visNum(r[m]) + "</span></li>";
        }).join("") + "</ol>"
      : '<p class="vis-empty">' + (m === "visits" ? "No visits" : "No page views") + " in this period yet.</p>";
    var more = rows.length > 5
      ? '<button class="text-btn vis-more" type="button" data-vmore="' + key + '" aria-expanded="' + open + '" aria-controls="' + id + '-list">' + (open ? "Show less" : "Show more") + "</button>"
      : "";
    return '<section class="vis-card" aria-labelledby="' + id + '-title"><div class="vis-card__head"><h2 class="vis-card__title" id="' + id + '-title">' + title + '</h2><span class="vis-card__unit">' + (m === "visits" ? "Visits" : "Page views") + "</span></div>" + list + more + "</section>";
  }

  /* "Raw counts": the function's ?debug=1 answer, asked for when it's opened */
  async function loadVisDebug(box) {
    var pre = $("pre", box), text;
    try {
      var s = await sb.auth.getSession();
      var r = await fetch(CFG.url.replace(/\/+$/, "") + "/functions/v1/analytics?debug=1&period=" + encodeURIComponent(vis.period), {
        headers: { Authorization: "Bearer " + s.data.session.access_token, apikey: CFG.publishableKey }
      });
      var body = await r.json();
      text = r.ok && !body.debug ? "The new version of the “analytics” function isn’t deployed yet (README → Visitors)." : JSON.stringify(body, null, 1);
    } catch (e) { text = "The raw counts couldn’t be loaded. Close this and open it again to try once more."; }
    pre.textContent = text;
  }

  if (visPanel) {
    // "toggle" doesn't bubble, so it's caught on the way down
    visPanel.addEventListener("toggle", function (e) {
      if (e.target.hasAttribute && e.target.hasAttribute("data-vdebug") && e.target.open) loadVisDebug(e.target);
    }, true);
    visPanel.addEventListener("change", function (e) {
      if (e.target.name !== "vis-period") return;
      vis.period = e.target.value; vis.problem = null; vis.point = -1;
      loadVisitors(false);
    });
    visPanel.addEventListener("click", function (e) {
      var t = e.target.closest("[data-vact], [data-vmetric], [data-vmore]");
      if (!t) return;
      if (t.hasAttribute("data-vmetric")) { vis.metric = t.getAttribute("data-vmetric"); renderVisitors(); return; }
      if (t.hasAttribute("data-vmore")) { var k = t.getAttribute("data-vmore"); vis.more[k] = !vis.more[k]; renderVisitors(); return; }
      if (vis.loading) return;
      if (document.activeElement === t) vis.refocus = '[data-vact="' + t.getAttribute("data-vact") + '"]';
      loadVisitors(true);
    });
    // the chart: pointer → nearest point; arrow keys from the keyboard
    visPanel.addEventListener("pointermove", function (e) {
      var box = e.target.closest("[data-vchart]");
      if (!box || !box._vis || !box._vis.pts.length) return;
      var c = box._vis, rect = box.getBoundingClientRect(), px = e.clientX - rect.left, best = 0, bd = Infinity;
      c.pts.forEach(function (p, i) { var dd = Math.abs(c.x(i) - px); if (dd < bd) { bd = dd; best = i; } });
      if (best !== vis.point) visPoint(best);
    });
    visPanel.addEventListener("keydown", function (e) {
      var box = e.target.closest("[data-vchart]");
      if (!box || !box._vis) return;
      var n = box._vis.pts.length, i = vis.point;
      if (e.key === "ArrowRight") i = i < 0 ? 0 : i + 1;
      else if (e.key === "ArrowLeft") i = i < 0 ? n - 1 : i - 1;
      else if (e.key === "Home") i = 0;
      else if (e.key === "End") i = n - 1;
      else if (e.key === "Escape") i = -1;
      else return;
      e.preventDefault();
      visPoint(i);
    });
    visPanel.addEventListener("focusout", function (e) { if (e.target.hasAttribute && e.target.hasAttribute("data-vchart")) visPoint(-1); });
    var visResize = null;
    window.addEventListener("resize", function () {
      clearTimeout(visResize);
      visResize = setTimeout(function () { var g = vis.got[vis.period]; if (!visPanel.hidden && g) visChart(g.d); }, 150);
    });
  }

  /* ------------------------------------------------------------------
     NEWSLETTER (09_newsletter.sql): the people who joined "the Curvana
     list" at the bottom of the shop's pages. Only admins can read it;
     the only change allowed is marking someone unsubscribed (or back).
     No emails are sent from here.
     ------------------------------------------------------------------ */
  var subsPanel = $("[data-panel=newsletter]");
  var subs = { list: [], loaded: false, loading: false, error: null, missing: false };
  var subFilter = { q: "", show: "active" };    // show: active | unsubscribed | all
  var SUBS_PAGE = 1000;

  function noSubsTable(err) {
    if (!err) return false;
    return /PGRST205|42P01/.test(String(err.code || "")) || /newsletter_subscribers.*(schema cache|does not exist)/i.test(errText(err));
  }
  /* everyone, newest first, 1,000 at a time (the database's limit per request) */
  async function fetchSubs() {
    var all = [];
    for (var from = 0; ; from += SUBS_PAGE) {
      var r = await withSignal(sb.from("newsletter_subscribers").select("id, email, source, created_at, unsubscribed")
        .order("created_at", { ascending: false }).order("id", { ascending: true }).range(from, from + SUBS_PAGE - 1));
      if (r.error) return { error: r.error };
      all = all.concat(r.data || []);
      if (!r.data || r.data.length < SUBS_PAGE) return { data: all };
    }
  }
  async function loadSubs(quiet) {
    if (subs.loading || !sb || !subsPanel) return;
    subs.loading = true;
    if (!subs.loaded) subsPanel.innerHTML = '<p class="loading-block" role="status">Loading the list…</p>';
    var r;
    try { r = await fetchSubs(); } catch (e) { r = { error: e }; }
    subs.loading = false;
    if (!currentUser) return;
    if (r.error) {
      subs.missing = noSubsTable(r.error);
      subs.error = subs.missing ? null : r.error;
      if (!quiet || !subs.loaded) renderSubs();
      return;
    }
    subs.error = null; subs.missing = false;
    subs.list = r.data || [];
    subs.loaded = true;
    if (quiet && $("[data-nrows]", subsPanel)) renderSubRows(); else renderSubs();
  }
  function activeSubs() { return subs.list.filter(function (s) { return !s.unsubscribed; }); }
  function visibleSubs() {
    var q = subFilter.q.trim().toLowerCase();
    return subs.list.filter(function (s) {
      if (subFilter.show === "active" && s.unsubscribed) return false;
      if (subFilter.show === "unsubscribed" && !s.unsubscribed) return false;
      return !q || (s.email + " " + (s.source || "")).toLowerCase().indexOf(q) >= 0;
    });
  }
  function sourceText(src) {
    src = String(src || "");
    if (!src || src === "/" || src === "/index.html") return "Home page";
    src = src.replace(/^\//, "").replace(/\.html$/, "").replace(/[-_]/g, " ");
    return src.charAt(0).toUpperCase() + src.slice(1) + " page";
  }

  function renderSubs(focusSel) {
    if (!subsPanel) return;
    var head = '<div class="panel-head"><div><p class="eyebrow">Customers</p><h1 class="panel-title" tabindex="-1">Newsletter</h1></div>' +
      (subs.missing ? "" : '<div class="panel-actions">' +
        '<button class="btn btn--outline" type="button" data-nact="refresh">' + icon("i-refresh") + "Refresh</button>" +
        '<button class="btn btn--outline" type="button" data-nact="csv">' + icon("i-download") + "Download CSV</button>" +
      "</div>") + "</div>";
    if (subs.missing) {
      subsPanel.innerHTML = head +
        '<div class="notice"><p>To collect sign-ups for the Curvana list, first run <strong>supabase/09_newsletter.sql</strong> in Supabase → SQL Editor (see README → Newsletter), then reload this page. Until then, the sign-up box on the shop says it couldn’t sign people up.</p></div>';
      return;
    }
    subsPanel.innerHTML = head +
      (subs.error ? '<div class="notice"><p>' + esc(capital(friendly(subs.error, "the list didn't load"))) + '</p><p><button class="text-btn" type="button" data-nact="refresh">Try again</button></p></div>' : "") +
      '<p class="nl-total" data-ntotal></p>' +
      '<p class="list-count">People join at the bottom of every page of the shop. No emails are sent from here: download the CSV to use with your email service. ' +
        "If someone asks to stop, switch on “Unsubscribed”, and leave them out of every email.</p>" +
      '<div class="list-tools">' +
        '<div class="field"><label for="n-search">Search</label><input id="n-search" type="search" placeholder="Email address or page…" data-nq value="' + esc(subFilter.q) + '" autocomplete="off"></div>' +
        '<div class="field"><label for="n-show">Show</label><select id="n-show" data-nshow>' +
          '<option value="active"' + (subFilter.show === "active" ? " selected" : "") + ">Subscribed</option>" +
          '<option value="unsubscribed"' + (subFilter.show === "unsubscribed" ? " selected" : "") + ">Unsubscribed</option>" +
          '<option value="all"' + (subFilter.show === "all" ? " selected" : "") + ">Everyone</option>" +
        "</select></div>" +
      "</div>" +
      '<p class="list-count" data-ncount aria-live="polite"></p>' +
      '<ul class="plist nl-list" data-nrows></ul>';
    renderSubRows();
    if (focusSel) { var el = $(focusSel, subsPanel); if (el && !el.disabled) el.focus(); }
  }
  function renderSubRows() {
    var ul = $("[data-nrows]", subsPanel);
    if (!ul) return;
    var list = visibleSubs(), active = activeSubs().length;
    $("[data-ntotal]", subsPanel).innerHTML = subs.loaded
      ? "<strong>" + active.toLocaleString("en-LK") + "</strong> " + (active === 1 ? "person is" : "people are") + " on the list" +
        (subs.list.length > active ? " <span>(" + (subs.list.length - active) + " unsubscribed)</span>" : "") + "."
      : "";
    $("[data-ncount]", subsPanel).textContent = !subs.loaded ? "" :
      (has(subFilter.q) ? plural(list.length, "address", "addresses") + " found." : plural(list.length, "address", "addresses") + " shown.");
    ul.innerHTML = list.length ? list.map(function (s) {
      var em = esc(s.email);
      return '<li class="nl-row' + (s.unsubscribed ? " is-off" : "") + '" data-nid="' + esc(s.id) + '">' +
        '<div class="nl-row__main">' +
          '<p class="nl-row__email">' + em + (s.unsubscribed ? ' <span class="badge badge--hidden">Unsubscribed</span>' : "") + "</p>" +
          '<p class="prow__meta">Joined ' + esc(when(s.created_at, true)) + " · " + esc(sourceText(s.source)) + "</p>" +
        "</div>" +
        '<label class="switch nl-row__switch"><input type="checkbox" data-nunsub' + (s.unsubscribed ? " checked" : "") +
          ' aria-label="' + em + ' is unsubscribed"><span class="switch__text">Unsubscribed</span></label>' +
      "</li>";
    }).join("") : '<li class="empty-list">' + (!subs.loaded ? "" : subs.list.length ? "No one matches your search." :
      "No one has joined yet. Sign-ups from the box at the bottom of the shop’s pages appear here.") + "</li>";
  }

  async function downloadSubs(btn) {
    var list = activeSubs();
    if (!list.length) { toast("There’s no one on the list to download yet.", "error"); return; }
    btn.disabled = true;
    var name = "curvana-newsletter-" + today() + ".csv";
    download(name, toCsv(list.map(function (s) {
      return { email: s.email, joined: String(s.created_at || "").slice(0, 10), source: s.source || "" };
    })), "text/csv;charset=utf-8");
    btn.disabled = false;
    toast("Downloaded " + name + " (" + plural(list.length, "subscribed address", "subscribed addresses") + "). It has people’s email addresses: keep it private.");
  }

  if (subsPanel) {
    subsPanel.addEventListener("click", function (e) {
      var b = e.target.closest("[data-nact]");
      if (!b) return;
      if (b.getAttribute("data-nact") === "refresh") loadSubs(false);
      else if (b.getAttribute("data-nact") === "csv") downloadSubs(b);
    });
    subsPanel.addEventListener("input", function (e) {
      if (e.target.matches("[data-nq]")) { subFilter.q = e.target.value; renderSubRows(); }
    });
    subsPanel.addEventListener("change", async function (e) {
      if (e.target.matches("[data-nshow]")) { subFilter.show = e.target.value; renderSubRows(); return; }
      if (!e.target.matches("[data-nunsub]")) return;
      var box = e.target, row = box.closest("[data-nid]"), id = row && row.getAttribute("data-nid");
      var s = subs.list.filter(function (x) { return x.id === id; })[0];
      if (!s) return;
      var off = box.checked;
      box.disabled = true;
      var r;
      try { r = await withSignal(sb.from("newsletter_subscribers").update({ unsubscribed: off }).eq("id", s.id).select("id, email, source, created_at, unsubscribed")); }
      catch (err) { r = { error: err }; }
      if (!currentUser) return;
      if (r.error || !r.data || !r.data.length) {
        box.checked = !off; box.disabled = false;
        toast(friendly(r.error || { message: "the address wasn't found" }, "not changed"), "error");
        return;
      }
      subs.list[subs.list.indexOf(s)] = r.data[0];
      renderSubRows();
      var again = $('[data-nid="' + s.id + '"] [data-nunsub]', subsPanel);
      if (again) again.focus(); else $(".panel-title", subsPanel).focus();
      toast(off ? "Marked unsubscribed: " + s.email + ". They’re left out of the CSV." : "Subscribed again: " + s.email + ".");
    });
  }

  /* ------------------------------------------------------------------
     CUSTOMERS: one line per customer, made in this page from the orders
     (and the customer accounts, if any). Orders with the same mobile
     number, email address or account are the same person. Admins only:
     orders and accounts (profiles) can only be read by admins (01), so
     nothing new is opened to anyone. Cancelled orders aren't counted.
     ------------------------------------------------------------------ */
  var custPanel = $("[data-panel=customers]");
  var cust = { profiles: null, admins: null, loaded: false, loading: false, error: null, q: "", sort: "last", open: null };
  var CUST_SORTS = [["last", "Last order (newest first)"], ["spent", "Total spent (most first)"], ["orders", "Number of orders (most first)"], ["name", "Name (A–Z)"]];

  async function loadCustomers() {
    if (!sb || cust.loading) return;
    cust.loading = true;
    if (!cust.loaded) custPanel.innerHTML = '<p class="loading-block" role="status">Loading customers…</p>';
    while (orders.loading) await new Promise(function (ok) { setTimeout(ok, 100); });   // (opened from the Overview while it loads)
    if (!orders.loaded) await loadOrders(true);
    var r;
    try {
      r = await Promise.all([
        withSignal(sb.from("profiles").select("id, full_name, phone, address, created_at").limit(5000)),
        isStaff() ? { data: [] } : withSignal(sb.from("admins").select("user_id"))      // (owners only: staff can't read it)
      ]);
    } catch (e) { r = [{ error: e }, { error: e }]; }
    cust.loading = false;
    if (!currentUser) return;
    // without accounts the list is still made from the orders
    cust.profiles = r[0].error ? null : (r[0].data || []);
    cust.admins = r[1].error ? {} : (r[1].data || []).reduce(function (m, a) { m[a.user_id] = true; return m; }, {});
    cust.error = orders.loaded ? null : (orders.error || { message: "the orders didn't load" });
    cust.loaded = true;
    if (activeTab !== "customers") return;
    var a = document.activeElement;
    renderCustomers(a && a.matches && a.matches("[data-cq], [data-csort]") ? (a.matches("[data-cq]") ? "[data-cq]" : "[data-csort]") : null);
  }

  /* everyone who ordered (or has an account): [{key, name, phone, email, …, list: their orders, newest first}] */
  function customerDirectory() {
    var parent = {};
    function find(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
    function node(x) { if (!(x in parent)) parent[x] = x; return x; }
    function join(a, b) { a = find(node(a)); b = find(node(b)); if (a !== b) parent[b] = a; }
    function keysOf(phone, email, user, name) {
      var k = [], ph = waNumberOf(phone);
      if (ph.length >= 9) k.push("p:" + ph);
      if (has(email)) k.push("e:" + String(email).trim().toLowerCase());
      if (user) k.push("u:" + user);
      if (!k.length && has(name)) k.push("n:" + String(name).trim().toLowerCase());
      return k;
    }
    orders.list.forEach(function (o) {
      var id = node("o:" + o.id);
      keysOf(o.customer_phone, o.customer_email, o.user_id, o.customer_name).forEach(function (k) { join(id, k); });
    });
    var withOrders = {};
    orders.list.forEach(function (o) { if (o.user_id) withOrders[o.user_id] = true; });
    (cust.profiles || []).forEach(function (pr) {
      if (cust.admins && cust.admins[pr.id] && !withOrders[pr.id]) return;    // the shop's own admins
      var id = node("a:" + pr.id);
      keysOf(pr.phone, null, pr.id, pr.full_name).forEach(function (k) { join(id, k); });
    });
    var groups = {};
    orders.list.forEach(function (o) { var g = find("o:" + o.id); (groups[g] = groups[g] || { list: [], profile: null }).list.push(o); });
    (cust.profiles || []).forEach(function (pr) {
      if (!("a:" + pr.id in parent)) return;
      var g = find("a:" + pr.id);
      (groups[g] = groups[g] || { list: [], profile: null }).profile = pr;
    });
    return Object.keys(groups).map(function (g) {
      var grp = groups[g], list = grp.list.slice().sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });
      var counted = list.filter(function (o) { return o.status !== "cancelled"; });
      var latest = list[0] || null, pr = grp.profile;
      var pick = function (f) { for (var i = 0; i < list.length; i++) if (has(f(list[i]))) return String(f(list[i])).trim(); return ""; };
      var c = {
        name: pick(function (o) { return o.customer_name; }) || (pr && pr.full_name) || "(no name)",
        phone: pick(function (o) { return o.customer_phone; }) || (pr && pr.phone) || "",
        email: pick(function (o) { return o.customer_email; }),
        city: latest ? [latest.city, latest.district !== latest.city ? latest.district : ""].filter(has).join(", ") : "",
        address: latest ? [latest.customer_address, latest.city, latest.district !== latest.city ? latest.district : "", latest.postal_code].filter(has) : pr && has(pr.address) ? [pr.address] : [],
        orders: counted.length, cancelled: list.length - counted.length,
        spent: counted.reduce(function (n, o) { return n + (o.gift ? o.total : orderValue(o)); }, 0),
        last: counted[0] ? counted[0].created_at : null,
        first: counted.length ? counted[counted.length - 1].created_at : null,
        account: pr ? pr.created_at || true : null,
        list: list
      };
      var ph = waNumberOf(c.phone);
      c.key = ph.length >= 9 ? "p" + ph : has(c.email) ? "e" + c.email.toLowerCase() : pr ? "a" + pr.id : "o" + (latest ? latest.id : g);
      return c;
    });
  }
  function custMatches(c, q) {
    if (!q) return true;
    var low = q.toLowerCase(), qd = q.replace(/\D/g, "");
    if ([c.name, c.email, c.city].join(" ").toLowerCase().indexOf(low) >= 0) return true;
    if (qd.length >= 3) {
      var pd = String(c.phone || "").replace(/\D/g, "");
      return pd.indexOf(qd) >= 0 || pd.indexOf(qd.replace(/^94/, "0")) >= 0 || ("94" + pd.slice(1)).indexOf(qd) >= 0;
    }
    return false;
  }
  function sortCustomers(list, by) {
    var t = function (x) { return x ? Date.parse(x) || 0 : 0; };
    return list.sort(function (a, b) {
      if (by === "spent") return b.spent - a.spent || b.orders - a.orders;
      if (by === "orders") return b.orders - a.orders || b.spent - a.spent;
      if (by === "name") return a.name.localeCompare(b.name, "en", { sensitivity: "base" });
      return t(b.last) - t(a.last) || b.spent - a.spent;
    });
  }
  function custWa(c, text) {
    var n = waNumberOf(c.phone);
    if (n.length < 9) return "";
    var first = String(c.name || "").trim().split(/\s+/)[0] || "there";
    return "https://wa.me/" + n + "?text=" + encodeURIComponent(text || "Hello " + first + ", this is Curvana & Co. ");
  }
  function shortDate(iso) { return iso ? when(iso, false) : "—"; }
  function daysAgo(iso) {
    var d = daysBetween(lkDate(iso), lkToday());
    return d <= 0 ? "Today" : d === 1 ? "Yesterday" : plural(d, "day") + " ago";
  }

  function renderCustomers(focusSel) {
    if (cust.open) { renderCustomerPage(cust.open, focusSel); return; }
    var p = custPanel;
    p.innerHTML =
      '<div class="panel-head">' +
        '<div><p class="eyebrow">Shop</p><h1 class="panel-title" tabindex="-1" data-clist-title>Customers</h1></div>' +
        '<div class="panel-actions">' +
          '<button class="btn btn--outline" type="button" data-cact="refresh">' + icon("i-refresh") + "Refresh</button>" +
          '<button class="btn btn--outline" type="button" data-cact="csv">' + icon("i-download") + "Export CSV</button>" +
        "</div>" +
      "</div>" +
      (cust.error ? '<div class="notice"><p>' + esc(capital(friendly(cust.error, "the orders didn't load"))) + '</p><p><button class="text-btn" type="button" data-cact="refresh">Try again</button></p></div>' : "") +
      (cust.profiles === null && cust.loaded ? '<div class="notice"><p>The customer accounts didn’t load, so this list is made from the orders only.</p></div>' : "") +
      '<div class="list-tools">' +
        '<div class="field"><label for="c-search">Search</label><input id="c-search" type="search" placeholder="Name, phone, email, city…" data-cq value="' + esc(cust.q) + '" autocomplete="off"></div>' +
        '<div class="field"><label for="c-sort">Sort by</label><select id="c-sort" data-csort>' +
          CUST_SORTS.map(function (s) { return '<option value="' + s[0] + '"' + (cust.sort === s[0] ? " selected" : "") + ">" + s[1] + "</option>"; }).join("") +
        "</select></div>" +
      "</div>" +
      '<p class="list-count" data-ccount aria-live="polite"></p>' +
      '<div class="ctable-box" data-crows></div>';
    renderCustomerRows();
    if (focusSel) { var el = $(focusSel, p); if (el) el.focus(); }
  }
  function renderCustomerRows() {
    var box = $("[data-crows]", custPanel);
    if (!box) return;
    var all = customerDirectory(), list = sortCustomers(all.filter(function (c) { return custMatches(c, cust.q.trim()); }), cust.sort);
    var accounts = all.filter(function (c) { return c.account; }).length;
    $("[data-ccount]", custPanel).textContent = (cust.q.trim() ? plural(list.length, "customer") + " found." :
      plural(all.length, "customer") + (accounts ? ", " + accounts + " with an account" : "") + ". Cancelled orders aren’t counted.") +
      (orders.list.length >= 1000 ? " Made from the newest 1,000 orders." : "");
    if (!list.length) {
      box.innerHTML = '<p class="empty-list">' + (all.length ? "No customers match your search." : "No customers yet. They appear here after their first order.") + "</p>";
      return;
    }
    box.innerHTML = '<table class="ctable"><caption class="visually-hidden">Customers, sorted by ' + esc(CUST_SORTS.filter(function (s) { return s[0] === cust.sort; })[0][1].toLowerCase()) + '</caption>' +
      '<thead><tr><th scope="col">Customer</th><th scope="col">Orders</th><th scope="col">Total spent</th><th scope="col">Last order</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead><tbody>' +
      list.map(function (c) {
        var wa = custWa(c), name = esc(c.name);
        return '<tr data-ckey="' + esc(c.key) + '">' +
          '<td class="ctable__who"><button class="ctable__name" type="button" data-cact="open">' + name + "</button>" +
            (c.account ? ' <span class="badge badge--hidden">Account</span>' : "") +
            '<span class="ctable__meta">' + [c.phone, c.email].filter(has).map(esc).join(" · ") + (c.city ? '<span class="ctable__city"> · ' + esc(c.city) + "</span>" : "") + "</span></td>" +
          '<td data-label="Orders">' + c.orders + (c.cancelled ? '<span class="ctable__sub">+' + c.cancelled + " cancelled</span>" : "") + "</td>" +
          '<td data-label="Total spent">' + esc(lkr(c.spent)) + "</td>" +
          '<td data-label="Last order">' + esc(shortDate(c.last)) + "</td>" +
          '<td class="ctable__actions"><button class="mini-btn" type="button" data-cact="open" aria-label="Open ' + name + '">Open</button>' +
            (wa ? '<a class="mini-btn" href="' + esc(wa) + '" target="_blank" rel="noopener" aria-label="WhatsApp ' + name + '">' + icon("i-wa") + "WhatsApp</a>" : "") + "</td>" +
        "</tr>";
      }).join("") + "</tbody></table>";
  }

  function findCustomer(key) { return customerDirectory().filter(function (c) { return c.key === key; })[0] || null; }
  function renderCustomerPage(key, focusSel) {
    var c = findCustomer(key);
    if (!c) { cust.open = null; renderCustomers("[data-clist-title]"); return; }
    var wa = custWa(c), tel = String(c.phone || "").replace(/[^\d+]/g, "");
    var avg = c.orders ? Math.round(c.spent / c.orders) : 0;
    custPanel.innerHTML =
      '<div class="editor-head">' +
        '<button class="back-btn" type="button" data-cact="back">' + icon("i-arrow-l") + "All customers</button>" +
        '<div class="panel-actions">' +
          (wa ? '<a class="btn btn--solid btn--sm" href="' + esc(wa) + '" target="_blank" rel="noopener">' + icon("i-wa") + "WhatsApp " + esc(c.name.split(/\s+/)[0]) + "</a>" : "") +
          (tel ? '<a class="mini-btn" href="tel:' + esc(tel) + '">Call</a>' : "") +
          (has(c.email) ? '<a class="mini-btn" href="mailto:' + esc(c.email) + '">Email</a>' : "") +
        "</div>" +
        '<h1 class="editor-title" tabindex="-1" data-ctitle>' + esc(c.name) + "</h1>" +
        '<p class="order-sub">' + (c.first ? "Customer since " + esc(shortDate(c.first)) : "No orders yet") +
          (c.account ? " · has an account" + (typeof c.account === "string" ? " (since " + esc(shortDate(c.account)) + ")" : "") : "") + "</p>" +
      "</div>" +
      '<section class="cstats" aria-label="Summary">' +
        '<div class="card ov-stat"><h2 class="ov-stat__label">Orders</h2><p class="ov-stat__num">' + c.orders + "</p>" +
          '<p class="ov-stat__sub">' + (c.cancelled ? plural(c.cancelled, "cancelled order") + " not counted" : "Cancelled orders aren’t counted") + "</p></div>" +
        '<div class="card ov-stat"><h2 class="ov-stat__label">Total spent</h2><p class="ov-stat__num"><small>LKR</small>' + esc(c.spent.toLocaleString("en-LK")) + "</p></div>" +
        '<div class="card ov-stat"><h2 class="ov-stat__label">Average order</h2><p class="ov-stat__num">' + (c.orders ? "<small>LKR</small>" + esc(avg.toLocaleString("en-LK")) : "—") + "</p></div>" +
        '<div class="card ov-stat"><h2 class="ov-stat__label">Last order</h2><p class="ov-stat__num ov-stat__num--text">' + esc(shortDate(c.last)) + "</p>" +
          '<p class="ov-stat__sub">' + (c.last ? esc(daysAgo(c.last)) : "") + "</p></div>" +
      "</section>" +
      section("c1", "Contact", "From their latest order" + (c.account ? " and their account" : "") + ".",
        '<dl class="odetails">' +
          "<div><dt>Mobile</dt><dd>" + (tel ? '<a class="text-link" href="tel:' + esc(tel) + '">' + esc(c.phone) + "</a>" : "—") + "</dd></div>" +
          "<div><dt>Email</dt><dd>" + (has(c.email) ? '<a class="text-link" href="mailto:' + esc(c.email) + '">' + esc(c.email) + "</a>" : "—") + "</dd></div>" +
          '<div><dt>Address</dt><dd class="odetails__addr">' + (c.address.length ? c.address.map(esc).join("<br>") : "—") + "</dd></div>" +
        "</dl>") +
      section("c2", "Their orders", c.list.length ? plural(c.list.length, "order") + ", newest first. Open one to see it in Orders." : "",
        c.list.length ? '<ul class="olist cust-orders">' + c.list.map(function (o) {
          return '<li class="orow' + (o.status === "cancelled" ? " is-cancelled" : "") + '" data-oid="' + esc(o.id) + '">' +
            '<div class="orow__main"><p class="orow__head"><button class="orow__num" type="button" data-cact="order">' + esc(o.order_number) + "</button></p>" +
              '<p class="orow__meta">' + esc(when(o.created_at, true)) + "</p>" +
              '<p class="orow__items">' + esc(whatText(o)) + "</p></div>" +
            '<div class="orow__side"><p class="orow__total">' + (o.total == null ? "Total to be confirmed" : esc(money(o.total))) + "</p>" +
              '<p class="orow__chips">' + stateBadge(o) + (o.status === "cancelled" ? '<span class="ochip">Not counted</span>' : "") + "</p></div>" +
          "</li>";
        }).join("") + "</ul>"
        : '<p class="card__empty">No orders yet: they have an account but haven’t ordered.</p>');
    window.scrollTo(0, 0);
    var el = $(focusSel || "[data-ctitle]", custPanel);
    if (el) el.focus({ preventScroll: true });
  }
  function openCustomer(key) {
    cust.open = key;
    selectTab("customers", false);
    renderCustomerPage(key);
  }
  /* from the Overview (top customers, search): the customer page */
  async function goToCustomer(q) {
    if (!cust.loaded) { selectTab("customers", false); await loadCustomers(); }
    var d = customerDirectory(), qd = waNumberOf(q), low = String(q || "").toLowerCase();
    var c = d.filter(function (x) { return qd.length >= 9 && waNumberOf(x.phone) === qd; })[0] ||
      d.filter(function (x) { return has(x.email) && x.email.toLowerCase() === low; })[0] ||
      d.filter(function (x) { return x.name.toLowerCase() === low; })[0];
    if (c) openCustomer(c.key);
    else { cust.open = null; cust.q = String(q || ""); selectTab("customers", false); renderCustomers("[data-clist-title]"); }
  }
  function downloadCustomers() {
    var list = sortCustomers(customerDirectory().filter(function (c) { return custMatches(c, cust.q.trim()); }), cust.sort);
    if (!list.length) { toast("There are no customers to export.", "error"); return; }
    var rows = list.map(function (c) {
      return { name: c.name, phone: c.phone, email: c.email, city: c.city, orders: c.orders, cancelled_orders: c.cancelled, total_spent: c.spent,
        average_order: c.orders ? Math.round(c.spent / c.orders) : "", first_order: c.first ? lkDate(c.first) : "", last_order: c.last ? lkDate(c.last) : "",
        account: c.account ? "yes" : "no" };
    });
    var name = "curvana-customers-" + today() + ".csv";
    download(name, toCsv(rows), "text/csv;charset=utf-8");
    toast("Downloaded " + name + " (" + plural(rows.length, "customer") + "). It has customers’ personal details: keep it private.");
  }
  if (custPanel) {
    custPanel.addEventListener("input", function (e) {
      if (e.target.matches("[data-cq]")) { cust.q = e.target.value; renderCustomerRows(); }
    });
    custPanel.addEventListener("change", function (e) {
      if (e.target.matches("[data-csort]")) { cust.sort = e.target.value; renderCustomerRows(); }
    });
    custPanel.addEventListener("click", function (e) {
      var b = e.target.closest("[data-cact]");
      if (!b) return;
      var act = b.getAttribute("data-cact");
      if (act === "refresh") { loadOrders(true).then(loadCustomers); return; }
      if (act === "csv") { downloadCustomers(); return; }
      if (act === "back") { var was = cust.open; cust.open = null; renderCustomers(); var row = $('[data-ckey="' + was + '"] .ctable__name', custPanel); (row || $("[data-clist-title]", custPanel)).focus(); return; }
      if (act === "open") { var tr = b.closest("[data-ckey]"); if (tr) openCustomer(tr.getAttribute("data-ckey")); return; }
      if (act === "order") { var li = b.closest("[data-oid]"), o = li && findOrder(li.getAttribute("data-oid")); if (o) goToOrder(o); }
    });
  }

  /* ------------------------------------------------------------------
     REPORTS: a period's sales, worked out in this page from its orders
     (read like the Orders page: admins only). Sri Lanka dates.
     Cancelled orders are never counted.
       Sales            what customers pay: the order totals (pieces after
                        sale prices and promo codes, plus delivery)
       Average order    sales ÷ orders
       Profit           from the cost prices (16_product_tools.sql)
     Category, best/worst sellers: the pieces' prices × how many (before
     promo codes, without delivery).
     ------------------------------------------------------------------ */
  var repPanel = $("[data-panel=reports]");
  var rep = { period: "this", from: "", to: "", res: null, loading: false, error: null, show: {}, seq: 0 };
  var REP_PERIODS = [["this", "This month"], ["last", "Last month"], ["3m", "Last 3 months"], ["custom", "Custom dates"]];
  var WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

  /* the period's first and last day (Sri Lanka), both included */
  function repRange() {
    var t = lkToday(), y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
    var first = function (yy, mm) { var d = new Date(Date.UTC(yy, mm - 1, 1)); return d.toISOString().slice(0, 10); };
    if (rep.period === "last") {
      var start = first(y, m - 1);
      return { from: start, to: shiftDay(first(y, m), -1) };
    }
    if (rep.period === "3m") return { from: first(y, m - 2), to: t };
    if (rep.period === "custom") return { from: rep.from || first(y, m), to: rep.to || t };
    return { from: first(y, m), to: t };
  }
  function daysBetween(a, b) { return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000); }
  function rangeText(r) { return dayText(r.from) + (r.to !== r.from ? " – " + dayText(r.to) : ""); }

  async function loadReport() {
    if (!sb) return;
    var r = repRange();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.from) || !/^\d{4}-\d{2}-\d{2}$/.test(r.to)) return;
    var seq = ++rep.seq;
    rep.loading = true;
    renderReport();
    var fromIso = new Date(Date.parse(r.from + "T00:00:00+05:30")).toISOString();
    var toIso = new Date(Date.parse(shiftDay(r.to, 1) + "T00:00:00+05:30")).toISOString();
    var list = [], err = null;
    try {
      // in pages of 1,000, so a long period is never cut short
      for (var start = 0; start < 50000; start += 1000) {
        var q = await withSignal(sb.from("orders").select("*").gte("created_at", fromIso).lt("created_at", toIso)
          .neq("status", "cancelled").order("created_at", { ascending: true }).range(start, start + 999));
        if (q.error) { err = q.error; break; }
        list = list.concat(q.data || []);
        if (!q.data || q.data.length < 1000) break;
      }
    } catch (e) { err = e; }
    var snaps = null;
    if (!err && productToolsDb() && data.costs) {
      snaps = {};
      var ids = list.map(function (o) { return o.id; });
      try {
        for (var i = 0; i < ids.length; i += 80) {
          var c = await withSignal(sb.from("order_costs").select("order_id, items, total_cost").in("order_id", ids.slice(i, i + 80)));
          if (c.error) { snaps = null; break; }
          (c.data || []).forEach(function (x) { snaps[x.order_id] = x; });
        }
      } catch (e) { snaps = null; }
    }
    if (seq !== rep.seq || !currentUser) return;
    rep.loading = false;
    rep.error = err;
    rep.res = err ? null : { range: r, orders: list.filter(function (o) { return o.status !== "cancelled" && !o.gift; }), snaps: snaps,
      gifts: list.filter(function (o) { return o.gift && o.status !== "cancelled" && o.payment_status === "paid"; }) };
    if (activeTab === "reports") renderReport();
  }

  /* everything the page shows, from the period's orders */
  function reportNumbers(res) {
    var os = res.orders, n = {
      sales: 0, orders: os.length, pieces: 0, discounts: 0, delivery: 0, toConfirm: 0,
      byDay: {}, byWeekday: WEEK.map(function (w) { return { label: w, sales: 0, orders: 0 }; }),
      byCat: {}, byProduct: {}, promos: {}
    };
    os.forEach(function (o) {
      var v = orderValue(o), day = lkDate(o.created_at);
      if (o.total == null) n.toConfirm++;
      n.sales += v;
      n.discounts += Number(o.discount) || 0;
      if (typeof o.delivery_fee === "number") n.delivery += o.delivery_fee;
      var dd = n.byDay[day] || (n.byDay[day] = { sales: 0, orders: 0 });
      dd.sales += v; dd.orders++;
      var wd = (new Date(day + "T00:00:00Z").getUTCDay() + 6) % 7;       // Monday first
      n.byWeekday[wd].sales += v; n.byWeekday[wd].orders++;
      (o.items || []).forEach(function (it) {
        var q = Number(it.qty) || 1, amt = typeof it.price === "number" ? it.price * q : 0;
        n.pieces += q;
        var p = it.product_id ? findProduct(it.product_id) : null, cat = (p && p.category) || "Other (deleted products)";
        var c = n.byCat[cat] || (n.byCat[cat] = { label: cat, sales: 0, pieces: 0 });
        c.sales += amt; c.pieces += q;
        var key = it.product_id || it.slug || it.name;
        var e = n.byProduct[key] || (n.byProduct[key] = { label: p ? p.name : it.name, product: p, sales: 0, pieces: 0 });
        e.sales += amt; e.pieces += q;
      });
      if (has(o.promo_code)) {
        var code = String(o.promo_code).toUpperCase(), pc = n.promos[code] || (n.promos[code] = { label: code, orders: 0, discount: 0, sales: 0, free: 0 });
        pc.orders++; pc.discount += Number(o.discount) || 0; pc.sales += v;
        if (o.promo_kind === "free_delivery") pc.free++;
      }
    });
    n.giftSold = (res.gifts || []).reduce(function (a, o) { return a + (o.total || 0); }, 0);
    n.giftCount = (res.gifts || []).length;
    n.giftUsed = os.reduce(function (a, o) { return a + (o.gift_held ? o.gift_used : 0); }, 0);
    n.avg = n.orders ? Math.round(n.sales / n.orders) : 0;
    n.profit = productToolsDb() && data.costs ? profitOn(os, res.snaps || {}) : null;
    // worst sellers: pieces on the shop now that sold least (nothing sold counts too)
    data.products.forEach(function (p) {
      if (!p.published || n.byProduct[p.id]) return;
      n.byProduct[p.id] = { label: p.name, product: p, sales: 0, pieces: 0 };
    });
    return n;
  }

  /* ---------- charts: one colour, plain HTML (no library), "Show as table" for exact numbers ---------- */
  /* horizontal bars: [{label, value, text, tip}] */
  function hbarsHTML(rows, summary) {
    var max = Math.max.apply(null, rows.map(function (r) { return r.value; }).concat([0])) || 1;
    return '<div class="rbars" role="img" aria-label="' + esc(summary) + '">' + rows.map(function (r) {
      var w = r.value > 0 ? Math.max(1.5, r.value / max * 100) : 0;
      return '<div class="rbars__row" title="' + esc(r.tip || r.label + ": " + r.text) + '">' +
        '<span class="rbars__label">' + esc(r.label) + "</span>" +
        '<span class="rbars__track"><span class="rbars__bar" style="width:' + w.toFixed(1) + '%"></span></span>' +
        '<span class="rbars__val">' + esc(r.text) + "</span></div>";
    }).join("") + "</div>";
  }
  /* columns: [{label, short, value, text, tip}]; labels thinned out when there are many */
  function columnsHTML(rows, summary) {
    var max = Math.max.apply(null, rows.map(function (r) { return r.value; }).concat([0])) || 1;
    var every = rows.length > 8 ? Math.ceil(rows.length / 6) : 1;          // about six labels, so they fit on a phone
    var top = rows.reduce(function (b, r, i) { return r.value > (rows[b] ? rows[b].value : -1) ? i : b; }, 0);
    return '<div class="rcols" role="img" aria-label="' + esc(summary) + '" style="--n:' + rows.length + '">' + rows.map(function (r, i) {
      var h = r.value > 0 ? Math.max(1.5, r.value / max * 100) : 0;
      var show = rows.length <= 12 || i === top;
      return '<div class="rcols__col" title="' + esc(r.tip || r.label + ": " + r.text) + '">' +
        '<span class="rcols__area"><span class="rcols__bar" style="height:' + h.toFixed(1) + '%">' +
          (show && r.value > 0 ? '<span class="rcols__val">' + esc(compact(r.value)) + "</span>" : "") + "</span></span>" +
        '<span class="rcols__tick">' + (i % every === 0 ? esc(r.short || r.label) : "") + "</span></div>";
    }).join("") + "</div>";
  }
  /* a card: title, note, chart or table, "Show as table" and "CSV" */
  function repCard(key, title, note, chart, cols, rows, empty) {
    var asTable = !!rep.show[key];
    var body = !rows.length ? '<p class="card__empty">' + esc(empty || "Nothing in this period.") + "</p>"
      : asTable ? '<div class="rtable-box"><table class="ov-table" id="rt-' + key + '"><thead><tr>' + cols.map(function (c) { return '<th scope="col">' + esc(c.label) + "</th>"; }).join("") + "</tr></thead><tbody>" +
          rows.map(function (r) { return "<tr>" + cols.map(function (c, i) { var v = c.show ? c.show(r) : r[c.key]; return i ? "<td>" + esc(v) + "</td>" : '<th scope="row">' + esc(v) + "</th>"; }).join("") + "</tr>"; }).join("") +
        "</tbody></table></div>"
      : chart;
    return '<section class="card rcard" aria-labelledby="rc-' + key + '" data-rcard="' + key + '">' +
      '<div class="card__head"><h2 class="card__title" id="rc-' + key + '">' + esc(title) + "</h2>" +
        (rows.length ? '<span class="rcard__tools"><button class="ov-table-toggle" type="button" data-ract="table" data-key="' + key + '" aria-expanded="' + asTable + '"' + (asTable ? ' aria-controls="rt-' + key + '"' : "") + ">" + (asTable ? "Show as chart" : "Show as table") + "</button>" +
          '<button class="ov-table-toggle" type="button" data-ract="csv" data-key="' + key + '">CSV<span class="visually-hidden"> of ' + esc(title.toLowerCase()) + "</span></button></span>" : "") + "</div>" +
      '<div class="card__body">' + body + (note && rows.length ? '<p class="ov-chart__note">' + esc(note) + "</p>" : "") + "</div></section>";
  }

  /* the rows of each part (also what its CSV holds) */
  function reportParts(res) {
    var n = reportNumbers(res), r = res.range, span = daysBetween(r.from, r.to) + 1, byWeek = span > 62, parts = {};
    var pct = function (v, of) { return of ? Math.round(v * 1000 / of) / 10 + "%" : "0%"; };
    var lk = function (v) { return lkr(v); };
    // summary
    var pr = n.profit;
    parts.summary = {
      title: "Summary", cols: [{ key: "label", label: "Measure" }, { key: "value", label: "Value" }],
      rows: [
        { label: "Sales", value: lk(n.sales), raw: n.sales },
        { label: "Orders", value: String(n.orders), raw: n.orders },
        { label: "Average order value", value: lk(n.avg), raw: n.avg },
        { label: "Pieces sold", value: String(n.pieces), raw: n.pieces },
        { label: "Discounts given (promo codes)", value: lk(n.discounts), raw: n.discounts },
        { label: "Delivery charges", value: lk(n.delivery), raw: n.delivery },
        { label: "Gift cards bought (not in sales)", value: lk(n.giftSold), raw: n.giftSold },
        { label: "Paid with gift cards (in sales)", value: lk(n.giftUsed), raw: n.giftUsed },
        { label: "Profit", value: !pr ? "—" : pr.counted ? (pr.estimate ? "≈ " : "") + signedLkr(pr.total) : "—", raw: pr && pr.counted ? pr.total : "" }
      ], n: n
    };
    // over time
    var timeRows = [];
    if (byWeek) {
      var d0 = r.from, wd0 = (new Date(d0 + "T00:00:00Z").getUTCDay() + 6) % 7, ws = shiftDay(d0, -wd0);
      for (; ws <= r.to; ws = shiftDay(ws, 7)) {
        var s = 0, c = 0;
        for (var k = 0; k < 7; k++) { var dd = n.byDay[shiftDay(ws, k)]; if (dd) { s += dd.sales; c += dd.orders; } }
        var from = ws < r.from ? r.from : ws, to = shiftDay(ws, 6) > r.to ? r.to : shiftDay(ws, 6);
        timeRows.push({ label: "Week of " + dayText(from), short: Number(from.slice(8)) + " " + MONTHS[Number(from.slice(5, 7)) - 1], value: s, sales: lk(s), orders: c, from: from, to: to });
      }
    } else {
      for (var d = r.from; d <= r.to; d = shiftDay(d, 1)) {
        var x = n.byDay[d] || { sales: 0, orders: 0 };
        timeRows.push({ label: dayLabel(d) + " " + MONTHS[Number(d.slice(5, 7)) - 1], short: String(Number(d.slice(8))), value: x.sales, sales: lk(x.sales), orders: x.orders, from: d, to: d });
      }
    }
    parts.time = { title: byWeek ? "Sales by week" : "Sales by day", rows: timeRows, timeRows: true,
      cols: [{ key: "label", label: byWeek ? "Week" : "Day" }, { key: "orders", label: "Orders" }, { key: "sales", label: "Sales" }],
      csv: function (x) { return { from: x.from, to: x.to, orders: x.orders, sales: x.value }; } };
    // categories
    var catTotal = Object.keys(n.byCat).reduce(function (a, k) { return a + n.byCat[k].sales; }, 0);
    parts.cat = { title: "Sales by category", rows: Object.keys(n.byCat).map(function (k) { var c = n.byCat[k]; return { label: c.label, value: c.sales, sales: lk(c.sales), pieces: c.pieces, share: pct(c.sales, catTotal) }; })
      .sort(function (a, b) { return b.value - a.value; }),
      cols: [{ key: "label", label: "Category" }, { key: "pieces", label: "Pieces" }, { key: "sales", label: "Sales" }, { key: "share", label: "Share" }],
      csv: function (x) { return { category: x.label, pieces: x.pieces, sales: x.value, share: x.share }; } };
    // best and worst sellers
    var prods = Object.keys(n.byProduct).map(function (k) { var e = n.byProduct[k]; return { label: e.label, value: e.pieces, pieces: e.pieces, salesNum: e.sales, sales: lk(e.sales), product: e.product }; });
    var sellerCols = [{ key: "label", label: "Piece" }, { key: "pieces", label: "Pieces sold" }, { key: "sales", label: "Sales" }];
    var sellerCsv = function (x) { return { product: x.label, product_code: x.product ? x.product.product_code || "" : "", pieces_sold: x.pieces, sales: x.salesNum }; };
    // up to 10 each, and at most half the shop, so a small shop's two lists don't show the same pieces
    var onShop = data.products.filter(function (p) { return p.published; }).length, top = Math.min(10, Math.max(3, Math.ceil(onShop / 2)));
    parts.best = { title: "Best sellers", top: top, rows: prods.filter(function (x) { return x.pieces > 0; }).sort(function (a, b) { return b.pieces - a.pieces || b.salesNum - a.salesNum; }).slice(0, top), cols: sellerCols, csv: sellerCsv };
    parts.worst = { title: "Worst sellers", top: top, rows: prods.filter(function (x) { return x.product && x.product.published; }).sort(function (a, b) { return a.pieces - b.pieces || a.salesNum - b.salesNum || a.label.localeCompare(b.label); }).slice(0, top), cols: sellerCols, csv: sellerCsv };
    // day of week
    parts.week = { title: "Sales by day of the week", rows: n.orders ? n.byWeekday.map(function (w) { return { label: w.label, short: w.label.slice(0, 3), value: w.sales, sales: lk(w.sales), orders: w.orders, avg: w.orders ? lk(Math.round(w.sales / w.orders)) : "—" }; }) : [],
      cols: [{ key: "label", label: "Day" }, { key: "orders", label: "Orders" }, { key: "sales", label: "Sales" }, { key: "avg", label: "Average order" }],
      csv: function (x) { return { day: x.label, orders: x.orders, sales: x.value }; } };
    // promo codes
    parts.promo = { title: "Promo code usage", rows: Object.keys(n.promos).map(function (k) { var c = n.promos[k]; return { label: c.label, value: c.orders, orders: c.orders, discount: c.discount || !c.free ? lk(c.discount) : "Free delivery", discountNum: c.discount, sales: lk(c.sales), salesNum: c.sales, free: c.free }; })
      .sort(function (a, b) { return b.orders - a.orders || b.discountNum - a.discountNum; }),
      cols: [{ key: "label", label: "Code" }, { key: "orders", label: "Orders" }, { key: "discount", label: "Discount given" }, { key: "sales", label: "Sales" }],
      csv: function (x) { return { code: x.label, orders: x.orders, discount_given: x.discountNum, free_delivery_orders: x.free, sales: x.salesNum }; } };
    return parts;
  }

  function renderReport() {
    if (!repPanel) return;
    var r = repRange(), head = $("[data-rep-head]", repPanel);
    if (!head) {
      repPanel.innerHTML =
        '<div class="panel-head" data-rep-head>' +
          '<div><p class="eyebrow">Shop</p><h1 class="panel-title" tabindex="-1">Reports</h1></div>' +
        "</div>" +
        '<form class="rep-period" data-rep-form novalidate>' +
          '<div class="field"><label for="r-period">Period</label><select id="r-period" data-rep-period>' +
            REP_PERIODS.map(function (x) { return '<option value="' + x[0] + '"' + (rep.period === x[0] ? " selected" : "") + ">" + x[1] + "</option>"; }).join("") + "</select></div>" +
          '<div class="field rep-period__custom" data-rep-custom' + (rep.period === "custom" ? "" : " hidden") + '><label for="r-from">From</label><input id="r-from" type="date" data-rep-from value="' + esc(r.from) + '" max="' + esc(lkToday()) + '" aria-describedby="r-dates-err"></div>' +
          '<div class="field rep-period__custom" data-rep-custom' + (rep.period === "custom" ? "" : " hidden") + '><label for="r-to">To</label><input id="r-to" type="date" data-rep-to value="' + esc(r.to) + '" max="' + esc(lkToday()) + '" aria-describedby="r-dates-err"></div>' +
          '<div class="rep-period__go" data-rep-custom' + (rep.period === "custom" ? "" : " hidden") + '><button class="btn btn--solid" type="submit">Show</button></div>' +
          '<p class="field__error rep-period__err" id="r-dates-err" data-rep-err></p>' +
        "</form>" +
        '<p class="list-count" data-rep-range aria-live="polite"></p>' +
        '<div data-rep-body></div>';
    }
    var body = $("[data-rep-body]", repPanel), rangeEl = $("[data-rep-range]", repPanel);
    if (rep.loading && !rep.res) { body.innerHTML = '<p class="loading-block" role="status">Loading the report…</p>'; rangeEl.textContent = ""; return; }
    if (rep.error) {
      body.innerHTML = '<div class="notice"><p>' + esc(capital(friendly(rep.error, "the report didn't load"))) + '</p><p><button class="text-btn" type="button" data-ract="retry">Try again</button></p></div>';
      return;
    }
    if (!rep.res) { body.innerHTML = ""; return; }
    var res = rep.res, parts = reportParts(res), n = parts.summary.n, pr = n.profit;
    rangeEl.textContent = (rep.loading ? "Updating… " : "") + rangeText(res.range) + " (Sri Lanka dates). " + plural(n.orders, "order") + ". Cancelled orders aren’t counted.";
    var active = document.activeElement, keep = active && repPanel.contains(active) && active.getAttribute("data-ract") ? '[data-ract="' + active.getAttribute("data-ract") + '"][data-key="' + active.getAttribute("data-key") + '"]' : null;
    var tile = function (label, num, sub) { return '<div class="card ov-stat"><h2 class="ov-stat__label">' + label + '</h2><p class="ov-stat__num">' + num + "</p>" + (sub ? '<p class="ov-stat__sub">' + sub + "</p>" : "") + "</div>"; };
    var money2 = function (v) { return "<small>LKR</small>" + esc(Number(v).toLocaleString("en-LK")); };
    var profitTile = !productToolsDb() ? tile("Profit", "—", "Run supabase/16_product_tools.sql to see profit (README → Product tools).")
      : !pr || (!pr.counted && !pr.left) ? tile("Profit", "—", "No orders in this period.")
      : !pr.counted ? tile("Profit", "—", "Add cost prices to the products (Products → Edit → Cost price) to see profit.")
      : tile("Profit", (pr.estimate ? "≈ " : "") + (pr.total < 0 ? "−" : "") + money2(Math.abs(pr.total)),
          (n.sales ? Math.round(pr.total * 1000 / n.sales) / 10 + "% of sales" : "") + (pr.left ? " · " + plural(pr.left, "order") + " without cost prices left out" : "") + (pr.estimate ? " · ≈ some cost prices are today’s" : ""));
    var html =
      '<section class="rep-tiles" aria-label="Summary">' +
        tile("Sales", money2(n.sales), plural(n.orders, "order") + " · " + plural(n.pieces, "piece") + (n.toConfirm ? " · " + plural(n.toConfirm, "total") + " still to confirm" : "")) +
        tile("Orders", String(n.orders), "") +
        tile("Average order", n.orders ? money2(n.avg) : "—", "Sales ÷ orders") +
        tile("Discounts given", money2(n.discounts), "Promo codes, on " + plural(Object.keys(n.promos).reduce(function (a, k) { return a + n.promos[k].orders; }, 0), "order")) +
        tile("Delivery charges", money2(n.delivery), "Paid by customers") +
        profitTile +
        (n.giftSold || n.giftUsed ? tile("Gift cards bought", money2(n.giftSold), plural(n.giftCount, "card") + ", not in sales: they count when they’re used (" + esc(lkr(n.giftUsed)) + " used in these orders)") : "") +
      "</section>" +
      '<div class="rep-summary-tools"><button class="ov-table-toggle" type="button" data-ract="csv" data-key="summary">Download the summary (CSV)</button></div>' +
      '<div class="rep-grid">' +
        repCard("time", parts.time.title, "Order totals, including delivery. Hover a bar for the exact amount, or use “Show as table”.",
          columnsHTML(parts.time.rows.map(function (x) { return { label: x.label, short: x.short, value: x.value, text: x.sales, tip: x.label + ": " + x.sales + ", " + plural(x.orders, "order") }; }), parts.time.title + ": " + parts.time.rows.filter(function (x) { return x.value; }).length + " with sales, highest " + lkr(Math.max.apply(null, parts.time.rows.map(function (x) { return x.value; }).concat([0]))) + "."),
          parts.time.cols, n.orders ? parts.time.rows : []) +
        repCard("week", parts.week.title, "Which days customers order most. Order totals, including delivery.",
          columnsHTML(parts.week.rows.map(function (x) { return { label: x.label, short: x.short, value: x.value, text: x.sales, tip: x.label + ": " + x.sales + ", " + plural(x.orders, "order") }; }), "Sales by day of the week: " + parts.week.rows.map(function (x) { return x.label + " " + x.sales; }).join(", ") + "."),
          parts.week.cols, parts.week.rows) +
        repCard("cat", parts.cat.title, "The pieces’ prices × how many, before promo codes and without delivery.",
          hbarsHTML(parts.cat.rows.map(function (x) { return { label: x.label, value: x.value, text: x.sales + " · " + x.share }; }), "Sales by category: " + parts.cat.rows.map(function (x) { return x.label + " " + x.sales; }).join(", ") + "."),
          parts.cat.cols, parts.cat.rows) +
        repCard("promo", parts.promo.title, "Orders that used each code, the discount it gave and those orders’ sales.",
          hbarsHTML(parts.promo.rows.map(function (x) { return { label: x.label, value: x.value, text: plural(x.orders, "order") + " · " + (x.discountNum ? "−" + x.discount : x.free ? "free delivery" : "no discount") }; }), "Promo code usage: " + parts.promo.rows.map(function (x) { return x.label + " " + plural(x.orders, "order"); }).join(", ") + "."),
          parts.promo.cols, parts.promo.rows, "No promo codes were used in this period.") +
        repCard("best", parts.best.title, "The " + parts.best.top + " pieces sold most (by number of pieces).",
          hbarsHTML(parts.best.rows.map(function (x) { return { label: x.label, value: x.value, text: plural(x.pieces, "piece") + " · " + x.sales }; }), "Best sellers: " + parts.best.rows.map(function (x) { return x.label + " " + x.pieces; }).join(", ") + "."),
          parts.best.cols, parts.best.rows, "Nothing was sold in this period.") +
        repCard("worst", parts.worst.title, "The " + parts.worst.top + " pieces on the shop now that sold least in this period, including any that sold none.",
          hbarsHTML(parts.worst.rows.map(function (x) { return { label: x.label, value: x.value, text: x.pieces ? plural(x.pieces, "piece") + " · " + x.sales : "None sold" }; }), "Worst sellers: " + parts.worst.rows.map(function (x) { return x.label + " " + x.pieces; }).join(", ") + "."),
          parts.worst.cols, parts.worst.rows, "There are no products on the shop.") +
      "</div>";
    body.innerHTML = html;
    if (keep) { var back = $(keep, repPanel); if (back) back.focus({ preventScroll: true }); }
  }
  function downloadReportPart(key) {
    if (!rep.res) return;
    var parts = reportParts(rep.res), part = parts[key];
    if (!part) return;
    var rows = key === "summary" ? part.rows.map(function (x) { return { measure: x.label, value: x.raw }; }) : part.rows.map(part.csv);
    if (!rows.length) { toast("There’s nothing to download in this period.", "error"); return; }
    var r = rep.res.range, name = "curvana-report-" + key + "-" + r.from + "-to-" + r.to + ".csv";
    download(name, toCsv(rows), "text/csv;charset=utf-8");
    toast("Downloaded " + name + ".");
  }
  if (repPanel) {
    repPanel.addEventListener("change", function (e) {
      if (!e.target.matches("[data-rep-period]")) return;
      rep.period = e.target.value;
      var custom = rep.period === "custom";
      $$("[data-rep-custom]", repPanel).forEach(function (x) { x.hidden = !custom; });
      if (custom) {
        var r = repRange();
        rep.from = rep.from || r.from; rep.to = rep.to || r.to;
        $("[data-rep-from]", repPanel).value = rep.from; $("[data-rep-to]", repPanel).value = rep.to;
        $("[data-rep-from]", repPanel).focus();
        return;                                            // "Show" loads it
      }
      loadReport();
    });
    repPanel.addEventListener("submit", function (e) {
      if (!e.target.matches("[data-rep-form]")) return;
      e.preventDefault();
      var f = $("[data-rep-from]", repPanel), t = $("[data-rep-to]", repPanel), err = $("[data-rep-err]", repPanel), msg = "";
      [f, t].forEach(function (x) { x.removeAttribute("aria-invalid"); });
      if (!f.value || !t.value) msg = "Choose both days.";
      else if (t.value < f.value) msg = "“To” can’t be before “From”.";
      else if (daysBetween(f.value, t.value) > 731) msg = "Choose at most two years.";
      err.textContent = msg;
      if (msg) { (f.value ? t : f).setAttribute("aria-invalid", "true"); (f.value ? t : f).focus(); return; }
      rep.from = f.value; rep.to = t.value;
      loadReport();
    });
    repPanel.addEventListener("click", function (e) {
      var b = e.target.closest("[data-ract]");
      if (!b) return;
      var act = b.getAttribute("data-ract"), key = b.getAttribute("data-key");
      if (act === "retry") { loadReport(); return; }
      if (act === "csv") { downloadReportPart(key); return; }
      if (act === "table") { rep.show[key] = !rep.show[key]; renderReport(); var again = $('[data-ract="table"][data-key="' + key + '"]', repPanel); if (again) again.focus({ preventScroll: true }); }
    });
  }

  /* ------------------------------------------------------------------
     STAFF AND OWNERS (17_team_and_activity.sql)
     Staff see Overview, Orders, Customers and Products (stock only). The
     menu hides the rest, but that's only tidiness: the database refuses
     staff everything else (RLS and the functions in 17).
     ------------------------------------------------------------------ */
  function applyAccess() {
    var staff = isStaff();
    document.body.classList.toggle("is-staff", staff);
    tabs.forEach(function (t) {
      var li = t.closest("li"), off = staff && STAFF_TABS.indexOf(t.getAttribute("data-tab")) < 0;
      if (li && t.classList.contains("sidenav__item")) li.hidden = off;
    });
    $$("[data-role-label]").forEach(function (el) { el.textContent = staff ? "Staff" : access === "owner" ? "Owner" : ""; el.hidden = !access; });
    if (staff && STAFF_TABS.indexOf(activeTab) < 0) activeTab = "overview";
  }

  /* ---------- the stock page (staff): sizes in or out, and how many ---------- */
  var stockEd = null;
  function stockDirty() {
    if (!stockEd) return false;
    return JSON.stringify(stockChanges()) !== "[]";
  }
  /* what's on the page vs the product as it was: [{colour_id, size, in_stock, count}] */
  function stockChanges() {
    if (!stockEd) return [];
    var out = [], panel = $("[data-panel=products]");
    stockEd.colours.forEach(function (c) {
      SIZES.forEach(function (s) {
        var tog = $('[data-st-colour="' + c.key + '"] [data-st-size="' + s + '"]', panel);
        var box = $('[data-st-colour="' + c.key + '"] [data-st-count="' + s + '"]', panel);
        if (!tog) return;
        var on = tog.checked, raw = box ? box.value.replace(/\s/g, "") : "";
        var cnt = raw === "" ? null : /^\d{1,4}$/.test(raw) ? Number(raw) : raw;
        if (cnt === 0) on = false;
        var was = c.sizes.indexOf(s) >= 0, wasN = typeof c.stock[s] === "number" ? c.stock[s] : null;
        if (on !== was || cnt !== wasN) out.push({ colour_id: c.id, size: s, in_stock: on, count: cnt });
      });
    });
    return out;
  }
  function openStock(p) {
    var panel = $("[data-panel=products]"), cols = productColours(p);
    stockEd = { id: p.id, name: p.name, colours: cols.map(function (c, i) { return { key: "c" + i, id: c.id || "", name: c.name || "", hex: c.hex || "", sizes: (c.sizes || []).slice(), stock: c.stock || {} }; }) };
    var counts = stockColumn();
    panel.innerHTML =
      '<div class="editor-head">' +
        '<button class="back-btn" type="button" data-st="back">' + icon("i-arrow-l") + "All products</button>" +
        '<h1 class="editor-title" tabindex="-1" data-st-title>' + esc(p.name) + "</h1>" +
        '<p class="order-sub">Stock only. A count of 0 means sold out; typing more puts the size back in stock. Leave “How many” empty to not count that size.</p>' +
      "</div>" +
      '<form class="stock-form" data-st-form novalidate>' +
        stockEd.colours.map(function (c, n) {
          return section("st" + n, (cols.length > 1 || c.name ? cdot(c.hex) + esc(c.name || "Colour") : "Sizes"), "",
            '<div class="size-toggles" role="group" aria-label="Sizes in stock' + (c.name ? " in " + esc(c.name) : "") + '" data-st-colour="' + c.key + '">' + SIZES.map(function (s) {
              var on = c.sizes.indexOf(s) >= 0, nn = typeof c.stock[s] === "number" ? String(c.stock[s]) : "";
              var id = "st-" + c.key + "-" + s;
              var toggle = '<label class="size-toggle' + (on ? "" : " is-out") + (sizeOn(s) ? "" : " is-hidden") + '">' +
                '<span><span class="size-toggle__size">' + s + '</span><span class="size-toggle__state">' + (on ? "In stock" : "Sold out") + "</span>" + hiddenTag(s) + "</span>" +
                '<span class="switch switch--bare"><input type="checkbox" data-st-size="' + s + '"' + (on ? " checked" : "") + ' aria-label="' + esc((c.name ? c.name + " " : "") + "size " + s) + ' in stock"></span></label>';
              return '<div class="size-cell">' + toggle + (counts ?
                '<div class="size-count"><label for="' + id + '">How many</label>' +
                  '<input id="' + id + '" type="text" inputmode="numeric" maxlength="4" data-st-count="' + s + '" value="' + esc(nn) + '" placeholder="Not counted" aria-describedby="' + id + '-err">' +
                  '<p class="field__error" id="' + id + '-err"></p></div>' : "") + "</div>";
            }).join("") + "</div>");
        }).join("") +
        '<div class="savebar"><p class="savebar__state" data-st-status aria-live="polite"></p>' +
          '<div class="savebar__actions"><button class="btn btn--outline" type="button" data-st="back">Cancel</button>' +
          '<button class="btn btn--solid" type="submit" data-st-save>Save stock</button></div></div>' +
      "</form>";
    window.scrollTo(0, 0);
    $("[data-st-title]", panel).focus({ preventScroll: true });
  }
  function setStockToggle(input, on) {
    input.checked = on;
    var lab = input.closest(".size-toggle");
    lab.classList.toggle("is-out", !on);
    $(".size-toggle__state", lab).textContent = on ? "In stock" : "Sold out";
  }
  async function closeStock(force) {
    if (!stockEd) return true;
    if (!force && stockDirty() && !(await confirmDiscard())) return false;
    var id = stockEd.id;
    stockEd = null;
    renderProductList('[data-id="' + id + '"] [data-act="edit"]');
    return true;
  }
  async function saveStock() {
    var ed = stockEd, panel = $("[data-panel=products]"), bad = null;
    $$("[data-st-count]", panel).forEach(function (i) {
      var v = i.value.replace(/\s/g, ""), err = $("#" + i.id + "-err");
      var wrong = v !== "" && !/^\d{1,4}$/.test(v);
      err.textContent = wrong ? "A whole number from 0 to 9999, or empty." : "";
      if (wrong) { i.setAttribute("aria-invalid", "true"); bad = bad || i; } else i.removeAttribute("aria-invalid");
    });
    if (bad) { bad.focus(); return; }
    var changes = stockChanges(), status = $("[data-st-status]", panel), btn = $("[data-st-save]", panel);
    if (!changes.length) { status.textContent = "Nothing has changed."; return; }
    btn.disabled = true; status.textContent = "Saving…";
    var r;
    try { r = await withSignal(sb.rpc("set_product_stock", { p_product: ed.id, p_changes: changes })); } catch (e) { r = { error: e }; }
    if (stockEd !== ed) return;
    btn.disabled = false;
    if (r.error) {
      status.textContent = "";
      toast(noSuchFunction(r.error) ? "Stock can’t be changed yet: the owner needs to run 17_team_and_activity.sql." : "Not saved: " + capital(friendly(r.error, "the stock didn't save")), "error");
      return;
    }
    // the product as the database has it now
    var f;
    try { f = await withSignal(sb.from("products").select("*").eq("id", ed.id).maybeSingle()); } catch (e) { f = { error: e }; }
    var i = data.products.indexOf(findProduct(ed.id));
    if (!f.error && f.data && i >= 0) data.products[i] = f.data;
    else if (i >= 0) data.products[i].colours = r.data;
    toast("Stock saved for " + ed.name + " (" + plural(changes.length, "size") + ").");
    if (stockEd === ed) await closeStock(true);
  }
  productsPanel.addEventListener("change", function (e) {
    if (!stockEd) return;
    var t = e.target;
    if (t.matches("[data-st-size]")) setStockToggle(t, t.checked);
    if (t.matches("[data-st-count]")) {
      var v = t.value.replace(/\s/g, ""), tog = $('[data-st-size="' + t.getAttribute("data-st-count") + '"]', t.closest("[data-st-colour]"));
      if (v === "0") setStockToggle(tog, false);
      else if (/^[1-9]\d{0,3}$/.test(v)) setStockToggle(tog, true);
    }
    var st = $("[data-st-status]"); if (st) st.textContent = stockDirty() ? "Not saved yet." : "";
  });
  productsPanel.addEventListener("click", function (e) {
    if (!stockEd) return;
    var b = e.target.closest("[data-st]");
    if (b && b.getAttribute("data-st") === "back") closeStock(false);
  });
  productsPanel.addEventListener("submit", function (e) {
    if (!stockEd || !e.target.matches("[data-st-form]")) return;
    e.preventDefault();
    saveStock();
  });

  /* ---------- Settings → Team (owners) ---------- */
  /* ------------------------------------------------------------------
     Settings → Sizes (owners; supabase/20_sizes.sql): the shop's sizes,
     their UK sizes, their order and which are on the shop. A size that's
     switched off disappears from the shop everywhere (product pages, quick
     view, size guide, notify me, the bag); the dashboard keeps showing it
     greyed, so stock can be prepared. A size used by a product, order, bag
     or back-in-stock request can't be deleted (the database checks too).
     ------------------------------------------------------------------ */
  var sizesPanel = $("[data-panel=sizes]");
  var sz = { rows: null, saved: null, usage: {}, loading: false, saving: false, error: null, msg: "" };
  function sizesReset() { sz = { rows: null, saved: null, usage: {}, loading: false, saving: false, error: null, msg: "" }; if (sizesPanel) sizesPanel.innerHTML = ""; }
  function sizesSnapshot(rows) { return JSON.stringify((rows || []).map(function (r) { return [r.label, r.uk, r.on_shop, r.isNew ? 1 : 0]; })); }
  function sizesDirty() { return !!sz.rows && sizesSnapshot(sz.rows) !== sizesSnapshot(sz.saved); }
  async function loadSizesPage() {
    if (!sb || isStaff() || !sizesPanel || sz.loading) return;
    if (sizesDirty()) { renderSizes(); return; }
    sz.loading = true;
    if (!sz.rows) sizesPanel.innerHTML = subHead("Sizes") + '<p class="loading-block" role="status">Loading the sizes…</p>';
    var r, u;
    try { r = await fetchSizes(); } catch (e) { r = { error: e }; }
    if (!r.error) { try { u = await withSignal(sb.rpc("size_usage")); } catch (e) { u = { error: e }; } }
    sz.loading = false;
    if (!currentUser || isStaff()) return;
    if (r.error) {
      sz.error = noSuchTable(r.error) ? "missing" : r.error;
      sz.rows = null;
    } else {
      sz.error = null;
      data.sizes = r.data || [];
      applySizes(data.sizes);
      sz.saved = data.sizes.map(function (x) { return { label: x.label, uk: x.uk || "", on_shop: !!x.on_shop }; });
      sz.rows = sz.saved.map(function (x) { return Object.assign({}, x); });
      sz.usage = {};
      ((u && !u.error && u.data) || []).forEach(function (x) { sz.usage[x.label] = x; });
    }
    renderSizes();
  }
  function usageText(label) {
    var u = sz.usage[label];
    if (!u) return "";
    var bits = [];
    if (u.products) bits.push(plural(u.products, "product"));
    if (u.orders) bits.push(plural(u.orders, "order"));
    if (u.other) bits.push(plural(u.other, "bag or request", "bags or requests"));
    return bits.join(", ");
  }
  function renderSizes(focusSel) {
    if (!sizesPanel) return;
    var intro = "The sizes customers can choose, in the order they’re shown. Switch a size <strong>off</strong> to hide it everywhere on the shop " +
      "(product pages, quick view, the size guide, “Notify me”, the bag) and stop it being ordered. In the dashboard it stays, greyed, so you can fill in its stock before switching it on.";
    if (sz.error === "missing") {
      sizesPanel.innerHTML = subHead("Sizes", intro) + '<div class="notice"><p>The sizes list appears once <code>supabase/20_sizes.sql</code> has been run (see the README: <strong>Sizes: run 20_sizes.sql</strong>). Until then the shop has L, XL, 2XL, 3XL and 4XL.</p></div>';
      return;
    }
    if (sz.error) {
      sizesPanel.innerHTML = subHead("Sizes", intro) + '<div class="notice"><p>' + esc(capital(friendly(sz.error, "the sizes didn't load"))) + '</p><p><button class="text-btn" type="button" data-sz="reload">Try again</button></p></div>';
      return;
    }
    if (!sz.rows) return;
    var rows = sz.rows, on = rows.filter(function (r) { return r.on_shop; }).map(function (r) { return r.label; });
    var range = !on.length ? "—" : on.length === 1 ? on[0] : on[0] + "–" + on[on.length - 1];
    sizesPanel.innerHTML = subHead("Sizes", intro) +
      '<form class="sz-form" data-sz-form novalidate>' +
      '<section class="card" aria-labelledby="sz-list-t"><div class="card__head"><h2 class="card__title" id="sz-list-t">Your sizes</h2>' +
        '<p class="card__meta" data-sz-range>On the shop: <strong>' + esc(on.join(", ") || "none") + "</strong> · size range " + esc(range) + "</p></div><div class=\"card__body\">" +
        '<table class="team sz-table"><caption class="visually-hidden">Sizes, in the order shown on the shop</caption>' +
          '<thead><tr><th scope="col">Order</th><th scope="col">Size</th><th scope="col">UK size</th><th scope="col">On the shop</th><th scope="col">Used by</th><th scope="col"><span class="visually-hidden">Delete</span></th></tr></thead><tbody>' +
          rows.map(function (r, i) {
            var used = usageText(r.label), id = "sz-uk-" + r.label;
            return '<tr class="sz-row' + (r.on_shop ? "" : " is-off") + '" data-sz-row="' + r.label + '">' +
              '<td class="sz-order" data-label="Order">' +
                '<button class="mini-btn mini-btn--icon" type="button" data-sz="up" data-i="' + i + '"' + (i === 0 ? " disabled" : "") + ' aria-label="Move ' + r.label + ' up">' + icon("i-up") + "</button>" +
                '<button class="mini-btn mini-btn--icon" type="button" data-sz="down" data-i="' + i + '"' + (i === rows.length - 1 ? " disabled" : "") + ' aria-label="Move ' + r.label + ' down">' + icon("i-down") + "</button></td>" +
              '<th scope="row" class="sz-label">' + r.label + (r.isNew ? ' <span class="badge badge--soon">New</span>' : "") + "</th>" +
              '<td data-label="UK size"><div class="sz-uk"><span aria-hidden="true">UK</span><input id="' + id + '" type="text" maxlength="10" data-sz-uk="' + i + '" value="' + esc(r.uk) + '" placeholder="—" aria-label="Size ' + r.label + ', UK size"></div></td>' +
              '<td data-label="On the shop"><label class="switch"><input type="checkbox" data-sz-on="' + i + '"' + (r.on_shop ? " checked" : "") + '><span class="switch__text">' + (r.on_shop ? "On" : "Hidden") + '<span class="visually-hidden"> (size ' + r.label + ")</span></span></label></td>" +
              '<td data-label="Used by" class="sz-used">' + (r.isNew ? "Not saved yet" : used ? esc(used) : "Nothing yet") + "</td>" +
              '<td class="team__act">' + (used && !r.isNew
                ? '<span class="team__note">In use: switch it off instead</span>'
                : '<button class="mini-btn mini-btn--danger" type="button" data-sz="delete" data-i="' + i + '" aria-label="Delete size ' + r.label + '">Delete</button>') + "</td>" +
            "</tr>";
          }).join("") +
        "</tbody></table>" +
      "</div></section>" +
      '<section class="card" aria-labelledby="sz-add-t"><div class="card__head"><h2 class="card__title" id="sz-add-t">Add a size</h2></div><div class="card__body">' +
        '<div class="sz-add">' +
          '<div class="field"><label for="sz-new">Size</label><input id="sz-new" type="text" maxlength="6" autocapitalize="characters" spellcheck="false" data-sz-new placeholder="e.g. 5XL" aria-describedby="sz-new-err sz-new-hint"><p class="field__error" id="sz-new-err"></p></div>' +
          '<div class="field"><label for="sz-new-uk">UK size</label><input id="sz-new-uk" type="text" maxlength="10" data-sz-new-uk placeholder="e.g. 22"></div>' +
          '<button class="btn btn--outline" type="button" data-sz="add">' + icon("i-plus") + "Add</button>" +
        "</div>" +
        '<p class="field__hint" id="sz-new-hint">Capital letters and numbers, up to 6, e.g. XS, S, M or 5XL. A new size starts hidden: fill in its stock on the products, then switch it on. It goes at the end of the list; use the arrows to move it.</p>' +
      "</div></section>" +
      '<div class="savebar"><p class="savebar__state' + (sizesDirty() ? " is-dirty" : "") + '" data-sz-state aria-live="polite">' + esc(sz.msg || (sizesDirty() ? "You have unsaved changes." : "All changes saved.")) + "</p>" +
        '<div class="savebar__actions"><button class="btn btn--outline" type="button" data-sz="undo">Undo changes</button>' +
        '<button class="btn btn--solid" type="submit" data-sz-save>Save sizes</button></div></div>' +
      "</form>";
    if (focusSel) { var el = $(focusSel, sizesPanel); if (el) el.focus(); }
  }
  function sizesState() {
    var el = $("[data-sz-state]", sizesPanel);
    if (!el) return;
    sz.msg = "";
    el.classList.toggle("is-dirty", sizesDirty());
    el.textContent = sizesDirty() ? "You have unsaved changes." : "All changes saved.";
    var on = sz.rows.filter(function (r) { return r.on_shop; }).map(function (r) { return r.label; });
    var m = $("[data-sz-range]", sizesPanel);
    if (m) m.innerHTML = "On the shop: <strong>" + esc(on.join(", ") || "none") + "</strong> · size range " + esc(!on.length ? "—" : on.length === 1 ? on[0] : on[0] + "–" + on[on.length - 1]);
  }
  if (sizesPanel) {
    sizesPanel.addEventListener("input", function (e) {
      var i = e.target.getAttribute("data-sz-uk");
      if (i !== null && sz.rows[+i]) { sz.rows[+i].uk = e.target.value; sizesState(); }
      if (e.target.matches("[data-sz-new]") && e.target.getAttribute("aria-invalid") === "true") clearFieldError(e.target);
    });
    sizesPanel.addEventListener("change", function (e) {
      var i = e.target.getAttribute("data-sz-on");
      if (i === null || !sz.rows[+i]) return;
      sz.rows[+i].on_shop = e.target.checked;
      var tr = e.target.closest("tr");
      tr.classList.toggle("is-off", !e.target.checked);
      $(".switch__text", tr).firstChild.textContent = e.target.checked ? "On" : "Hidden";
      sizesState();
    });
    sizesPanel.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && e.target.matches("[data-sz-new], [data-sz-new-uk]")) { e.preventDefault(); $("[data-sz=add]", sizesPanel).click(); }
    });
    sizesPanel.addEventListener("click", async function (e) {
      var b = e.target.closest("[data-sz]");
      if (!b || b.disabled) return;
      var act = b.getAttribute("data-sz"), i = +b.getAttribute("data-i");
      if (act === "reload") { loadSizesPage(); return; }
      if (act === "up" || act === "down") {
        var j = act === "up" ? i - 1 : i + 1;
        if (j < 0 || j >= sz.rows.length) return;
        var t = sz.rows[i]; sz.rows[i] = sz.rows[j]; sz.rows[j] = t;
        var label = t.label;
        renderSizes();
        var again = $('[data-sz-row="' + label + '"] [data-sz="' + act + '"]', sizesPanel);
        if (!again || again.disabled) again = $('[data-sz-row="' + label + '"] [data-sz="' + (act === "up" ? "down" : "up") + '"]', sizesPanel);
        if (again) again.focus();
        sizesState();
        return;
      }
      if (act === "add") {
        var inp = $("[data-sz-new]", sizesPanel), ukIn = $("[data-sz-new-uk]", sizesPanel);
        var v = inp.value.trim().toUpperCase().replace(/\s+/g, "");
        var bad = !v ? "Type the size, e.g. 5XL." : !/^[A-Z0-9]{1,6}$/.test(v) ? "Capital letters and numbers only, up to 6 (e.g. XS or 5XL)."
          : sz.rows.some(function (r) { return r.label === v; }) ? v + " is already in the list." : "";
        if (bad) { setFieldError(inp, bad); inp.focus(); return; }
        sz.rows.push({ label: v, uk: ukIn.value.trim().replace(/^uk\s*/i, ""), on_shop: false, isNew: true });
        renderSizes('[data-sz-row="' + v + '"] [data-sz-uk]');
        sizesState();
        toast(v + " added at the end (hidden). Save sizes to keep it.");
        return;
      }
      if (act === "delete") {
        var r = sz.rows[i];
        if (!r) return;
        if (r.isNew) { sz.rows.splice(i, 1); renderSizes("[data-sz-new]"); sizesState(); return; }
        var ok = await confirmBox({ title: "Delete size " + r.label + "?", html: "<p>It’s used by nothing yet, so it can go. You can add it again later.</p>",
          plain: "Delete size " + r.label + "?", ok: "Delete size", cancel: "Keep", danger: true });
        if (!ok) { b.focus(); return; }
        var stop = busyButton(b, "Deleting…"), res;
        try { res = await withSignal(sb.from("sizes").delete().eq("label", r.label).select("label")); } catch (err) { res = { error: err }; }
        stop();
        if (res.error || !res.data || !res.data.length) {
          toast(res.error && String(res.error.code) === "CUSIZ" ? errText(res.error) : "Not deleted: " + friendly(res.error || { message: "it wasn't found" }, "the size is still there"), "error");
          b.focus();
          return;
        }
        sz.rows = sz.rows.filter(function (x) { return x.label !== r.label; });
        sz.saved = sz.saved.filter(function (x) { return x.label !== r.label; });
        data.sizes = (data.sizes || []).filter(function (x) { return x.label !== r.label; });
        applySizes(data.sizes);
        renderSizes("[data-sz-new]");
        if (data.loaded && !productEd && !stockEd) renderProductList();
        if (data.loaded && (!settingsEd || !settingsEd.dirty())) openSettings();
        toast("Size " + r.label + " deleted.");
        return;
      }
      if (act === "undo") {
        if (!sizesDirty()) { toast("There are no changes to undo."); return; }
        sz.rows = sz.saved.map(function (x) { return Object.assign({}, x); });
        renderSizes();
        toast("Changes undone.");
        $("[data-sz=undo]", sizesPanel).focus();
      }
    });
    sizesPanel.addEventListener("submit", async function (e) {
      if (!e.target.matches("[data-sz-form]")) return;
      e.preventDefault();
      if (sz.saving) return;
      if (!sizesDirty()) { toast("There are no changes to save."); return; }
      var rows = sz.rows, bad = null;
      rows.forEach(function (r, i) {
        r.uk = String(r.uk || "").trim().replace(/^uk\s*/i, "");
        if (!bad && (/[<>]/.test(r.uk) || r.uk.length > 10)) bad = $('[data-sz-uk="' + i + '"]', sizesPanel);
      });
      if (bad) { setFieldError(bad, "Just the number, e.g. 14."); bad.focus(); toast("Not saved: a UK size isn’t right.", "error"); return; }
      if (!rows.some(function (r) { return r.on_shop; })) { toast("Switch on at least one size, or customers can’t choose any.", "error"); return; }
      // switching off a size that products have in stock: say what happens
      var offNow = rows.filter(function (r) { var was = sz.saved.filter(function (x) { return x.label === r.label; })[0]; return was && was.on_shop && !r.on_shop; });
      var inStock = offNow.filter(function (r) { return sz.usage[r.label] && sz.usage[r.label].products; });
      if (inStock.length) {
        var names = inStock.map(function (r) { return r.label; }).join(", ");
        var ok = await confirmBox({ title: "Hide " + names + " on the shop?",
          html: "<p>" + inStock.map(function (r) { return "<strong>" + r.label + "</strong> is on " + esc(plural(sz.usage[r.label].products, "product")); }).join("; ") +
            ". Customers won’t see " + (inStock.length > 1 ? "these sizes" : "it") + " anywhere, can’t order " + (inStock.length > 1 ? "them" : "it") +
            ", and a bag that has " + (inStock.length > 1 ? "them" : "it") + " shows it as sold out. The stock is kept for when you switch " + (inStock.length > 1 ? "them" : "it") + " on again.</p>",
          plain: names + " will be hidden on the shop.", ok: "Hide and save", cancel: "Keep editing" });
        if (!ok) return;
      }
      sz.saving = true;
      var stop = busyButton($("[data-sz-save]", sizesPanel), "Saving…"), res;
      // only what changed (re-ordering gives every row a new place)
      var send = rows.map(function (r, i) { return { label: r.label, uk: r.uk, on_shop: !!r.on_shop, position: (i + 1) * 10 }; }).filter(function (r) {
        var was = (data.sizes || []).filter(function (x) { return x.label === r.label; })[0];
        return !was || was.uk !== r.uk || !!was.on_shop !== r.on_shop || was.position !== r.position;
      });
      try { res = await withSignal(sb.from("sizes").upsert(send, { onConflict: "label" }).select("*")); } catch (err) { res = { error: err }; }
      sz.saving = false;
      stop();
      if (res.error) { toast("Not saved: " + friendly(res.error, "the sizes are as they were"), "error"); return; }
      sz.rows.forEach(function (r) { delete r.isNew; });
      sz.saved = sz.rows.map(function (x) { return Object.assign({}, x); });
      sz.msg = "";
      await loadSizesPage();
      if (data.loaded && !productEd && !stockEd) renderProductList();
      if (data.loaded && (!settingsEd || !settingsEd.dirty())) openSettings();
      toast("Sizes saved. Customers see them the next time they open the shop.");
      var h = $("h1", sizesPanel); if (h) h.focus();
    });
  }

  var teamPanel = $("[data-panel=team]");
  var team = { list: null, loading: false, error: null, msg: "" };
  function teamReset() {
    team.list = null; team.error = null; team.msg = "";
    alog.rows = []; alog.done = false; alog.error = null; alog.f = { area: "", who: "", from: "", to: "", q: "" };
    if (teamPanel) teamPanel.innerHTML = "";
    if (actPanel) actPanel.innerHTML = "";
  }
  function subHead(title, intro) {
    return '<div class="panel-head"><div><p class="eyebrow">Settings</p><h1 class="panel-title" tabindex="-1">' + title + "</h1>" +
      (intro ? '<p class="panel-intro">' + intro + "</p>" : "") + "</div></div>";
  }
  function needs17(what) {
    return '<div class="notice"><p>' + what + " appears once <code>supabase/17_team_and_activity.sql</code> has been run (see the README: <strong>Team and activity log: run 17_team_and_activity.sql</strong>).</p></div>";
  }
  async function loadTeam() {
    if (!sb || isStaff() || team.loading) return;
    if (data.teamDb === false) { renderTeam(); return; }
    team.loading = true;
    if (!team.list) teamPanel.innerHTML = subHead("Team") + '<p class="loading-block" role="status">Loading the team…</p>';
    var r;
    try { r = await withSignal(sb.rpc("team_list")); } catch (e) { r = { error: e }; }
    team.loading = false;
    if (!currentUser) return;
    if (r.error && noSuchFunction(r.error)) data.teamDb = false;
    team.error = r.error && !noSuchFunction(r.error) ? r.error : null;
    team.list = r.error ? null : (r.data || []);
    if (activeTab === "team") renderTeam();
  }
  var TEAM_ANSWERS = {
    added: function (e) { return e + " is now staff. They can sign in at this page with their own email and password."; },
    invited: function (e) { return e + " is invited. They become staff once they have a login with this email (see “How staff sign in” below)."; },
    already: function (e) { return e + " is already staff."; },
    already_invited: function (e) { return e + " is already invited."; },
    owner: function (e) { return e + " is an owner. Owners already see everything."; },
    invalid: function () { return "That doesn’t look like an email address."; },
    full: function () { return "The team is full (30 staff and invites). Remove someone first."; }
  };
  function renderTeam(focusSel) {
    if (!teamPanel) return;
    if (data.teamDb === false) { teamPanel.innerHTML = subHead("Team") + needs17("The team"); return; }
    if (!team.list && !team.error) return;
    var list = team.list || [], owners = list.filter(function (m) { return m.role === "owner"; }), staff = list.filter(function (m) { return m.role !== "owner"; });
    var row = function (m) {
      var invited = m.status === "invited";
      return "<tr>" +
        '<th scope="row" class="team__email">' + esc(m.email) + "</th>" +
        '<td data-label="Role">' + (m.role === "owner" ? "Owner" : "Staff") + (invited ? ' <span class="badge badge--hidden">Invited</span>' : "") + "</td>" +
        '<td data-label="Since">' + esc(when(m.since, false)) + "</td>" +
        '<td data-label="Last signed in">' + (m.last_sign_in ? esc(when(m.last_sign_in, true)) : invited ? "Not yet" : "—") + "</td>" +
        '<td class="team__act">' + (m.role === "owner" ? '<span class="team__note">Change owners in Supabase</span>'
          : '<button class="mini-btn mini-btn--danger" type="button" data-team="remove" data-email="' + esc(m.email) + '" aria-label="' + (invited ? "Cancel the invite for " : "Remove ") + esc(m.email) + '">' + (invited ? "Cancel invite" : "Remove") + "</button>") + "</td>" +
      "</tr>";
    };
    teamPanel.innerHTML = subHead("Team", "Owners see everything. Staff see and update <strong>orders</strong>, <strong>customers</strong> and <strong>stock</strong> only: not settings, discounts, cost prices or profit, the newsletter, visitors, reports, the team or the activity log. The database enforces this, not just the menu.") +
      (team.error ? '<div class="notice"><p>' + esc(capital(friendly(team.error, "the team didn't load"))) + '</p><p><button class="text-btn" type="button" data-team="reload">Try again</button></p></div>' : "") +
      '<section class="card team-add" aria-labelledby="team-add-t"><div class="card__head"><h2 class="card__title" id="team-add-t">Add staff</h2></div><div class="card__body">' +
        '<form class="team-add__form" data-team-form novalidate>' +
          '<div class="field"><label for="team-email">Their email address</label><input id="team-email" type="email" autocomplete="off" spellcheck="false" maxlength="320" data-team-email aria-describedby="team-msg" required></div>' +
          '<button class="btn btn--solid" type="submit" data-team-add>Add staff</button>' +
        "</form>" +
        '<p class="team-add__msg" id="team-msg" data-team-msg aria-live="polite">' + esc(team.msg) + "</p>" +
        '<details class="team-help"><summary>How staff sign in</summary>' +
          "<p>If they already have a login with this email (for example a customer account), they’re added straight away and sign in on this page.</p>" +
          "<p>If not, they’re <strong>invited</strong>. To give them a login: Supabase → <strong>Authentication → Users → Add user → Create new user</strong>, type their email and a password, tick <strong>Auto Confirm User</strong>, and send them the password (or let them use “Forgot your password?” on this page). The moment the login exists, they become staff.</p>" +
          "<p>Removing someone takes their access away at once, even if they’re signed in.</p>" +
        "</details>" +
      "</div></section>" +
      '<section class="card" aria-labelledby="team-list-t"><div class="card__head"><h2 class="card__title" id="team-list-t">Who has access</h2></div><div class="card__body">' +
        (list.length ? '<table class="team"><caption class="visually-hidden">Owners and staff</caption><thead><tr><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Since</th><th scope="col">Last signed in</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead><tbody>' +
          owners.map(row).join("") + staff.map(row).join("") + "</tbody></table>" +
          (staff.length ? "" : '<p class="card__empty">No staff yet.</p>')
          : '<p class="card__empty">' + (team.error ? "—" : "No one yet.") + "</p>") +
      "</div></section>";
    if (focusSel) { var el = $(focusSel, teamPanel); if (el) el.focus(); }
  }
  if (teamPanel) {
    teamPanel.addEventListener("submit", async function (e) {
      if (!e.target.matches("[data-team-form]")) return;
      e.preventDefault();
      var input = $("[data-team-email]", teamPanel), email = input.value.trim(), msg = $("[data-team-msg]", teamPanel), btn = $("[data-team-add]", teamPanel);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(email)) { msg.textContent = TEAM_ANSWERS.invalid(); input.setAttribute("aria-invalid", "true"); input.focus(); return; }
      input.removeAttribute("aria-invalid");
      btn.disabled = true; msg.textContent = "Adding…";
      var r;
      try { r = await withSignal(sb.rpc("add_staff", { p_email: email })); } catch (er) { r = { error: er }; }
      btn.disabled = false;
      if (r.error) { msg.textContent = "Not added: " + capital(friendly(r.error, "the team didn't change")); input.focus(); return; }
      var say = TEAM_ANSWERS[r.data] || function () { return "Done."; };
      team.msg = say(email.toLowerCase());
      if (r.data === "added" || r.data === "invited") toast(team.msg);
      await loadTeam();
      var again = $("[data-team-email]", teamPanel);
      if (again) { if (r.data !== "added" && r.data !== "invited") again.value = email; again.focus(); }
    });
    teamPanel.addEventListener("click", async function (e) {
      var b = e.target.closest("[data-team]");
      if (!b) return;
      if (b.getAttribute("data-team") === "reload") { loadTeam(); return; }
      var email = b.getAttribute("data-email"), invited = /invite/i.test(b.textContent);
      var ok = await confirmBox({
        title: invited ? "Cancel the invite for " + email + "?" : "Remove " + email + " from the staff?",
        html: "<p>" + (invited ? "They won’t become staff when their login is made." : "They lose access to the dashboard straight away, even if they’re signed in now. Their past work stays in the activity log.") + "</p>",
        plain: email, ok: invited ? "Cancel invite" : "Remove", cancel: "Keep", danger: true
      });
      if (!ok) { b.focus(); return; }
      var r;
      try { r = await withSignal(sb.rpc("remove_staff", { p_email: email })); } catch (er) { r = { error: er }; }
      if (r.error) { toast("Not removed: " + capital(friendly(r.error, "the team didn't change")), "error"); return; }
      team.msg = r.data === "removed" ? (invited ? "Invite for " + email + " cancelled." : email + " removed from the staff.") : r.data === "owner" ? email + " is an owner: change owners in Supabase." : email + " wasn’t on the team any more.";
      toast(team.msg);
      await loadTeam();
      var input = $("[data-team-email]", teamPanel); if (input) input.focus();
    });
  }

  /* ---------- Settings → Activity (owners) ---------- */
  var actPanel = $("[data-panel=activity]");
  var alog = { rows: [], done: false, loading: false, error: null, seq: 0, f: { area: "", who: "", from: "", to: "", q: "" } };
  var ACT_PAGE = 100;
  var ACT_AREAS = [["", "Everything"], ["product", "Products"], ["price", "Prices"], ["stock", "Stock"], ["cost", "Cost prices"], ["order", "Orders"],
    ["settings", "Settings"], ["discount", "Discounts"], ["category", "Categories"], ["team", "Team"]];
  var ACT_LABEL = { product: "Product", price: "Price", stock: "Stock", cost: "Cost price", order: "Order", settings: "Settings", discount: "Discount", category: "Category", team: "Team" };
  function actQuery() {
    var f = alog.f, q = sb.from("activity_log").select("id, at, actor_email, actor_role, area, action, target_id, target_label, summary").order("id", { ascending: false }).limit(ACT_PAGE);
    if (f.area) q = q.eq("area", f.area);
    if (f.who === "system") q = q.eq("actor_role", "system");
    else if (f.who) q = q.eq("actor_email", f.who);
    if (f.from) q = q.gte("at", new Date(Date.parse(f.from + "T00:00:00+05:30")).toISOString());
    if (f.to) q = q.lt("at", new Date(Date.parse(shiftDay(f.to, 1) + "T00:00:00+05:30")).toISOString());
    if (f.q.trim()) q = q.ilike("summary", "%" + f.q.trim().replace(/[%_\\]/g, "\\$&") + "%");
    return q;
  }
  async function loadActivity(fresh) {
    if (!sb || isStaff()) return;
    if (data.teamDb === false) { renderActivity(); return; }
    if (!team.list && !team.loading) loadTeam().then(function () { if (activeTab === "activity") renderActivityFilters(); });
    var seq = ++alog.seq;
    if (fresh) { alog.rows = []; alog.done = false; }
    alog.loading = true;
    renderActivity();
    var q = actQuery();
    if (!fresh && alog.rows.length) q = q.lt("id", alog.rows[alog.rows.length - 1].id);
    var r;
    try { r = await withSignal(q); } catch (e) { r = { error: e }; }
    if (seq !== alog.seq || !currentUser) return;
    alog.loading = false;
    if (r.error && noSuchTable(r.error)) { data.teamDb = false; renderActivity(); return; }
    alog.error = r.error || null;
    if (!r.error) { alog.rows = alog.rows.concat(r.data || []); alog.done = (r.data || []).length < ACT_PAGE; }
    if (activeTab === "activity") renderActivity();
  }
  function renderActivityFilters() {
    var sel = $("[data-act-who]", actPanel);
    if (!sel) return;
    var people = (team.list || []).filter(function (m) { return m.status !== "invited"; });
    sel.innerHTML = '<option value="">Everyone</option>' + people.map(function (m) {
      return '<option value="' + esc(m.email) + '"' + (alog.f.who === m.email ? " selected" : "") + ">" + esc(m.email) + " (" + (m.role === "owner" ? "owner" : "staff") + ")</option>";
    }).join("") + '<option value="system"' + (alog.f.who === "system" ? " selected" : "") + ">Automatic (the database)</option>" +
      (alog.f.who && alog.f.who !== "system" && !people.some(function (m) { return m.email === alog.f.who; }) ? '<option value="' + esc(alog.f.who) + '" selected>' + esc(alog.f.who) + "</option>" : "");
  }
  function renderActivity() {
    if (!actPanel) return;
    if (data.teamDb === false) { actPanel.innerHTML = subHead("Activity") + needs17("The activity log"); return; }
    if (!$("[data-act-list]", actPanel)) {
      var f = alog.f;
      actPanel.innerHTML = subHead("Activity", "Who did what, and when: written by the database itself, so nothing is left out. Lines can’t be changed or deleted here.") +
        '<form class="act-filters" data-act-form role="search" aria-label="Filter the activity">' +
          '<div class="field"><label for="act-area">Show</label><select id="act-area" data-act-f="area">' +
            ACT_AREAS.map(function (a) { return '<option value="' + a[0] + '"' + (f.area === a[0] ? " selected" : "") + ">" + a[1] + "</option>"; }).join("") + "</select></div>" +
          '<div class="field"><label for="act-who">Who</label><select id="act-who" data-act-f="who" data-act-who></select></div>' +
          '<div class="field"><label for="act-from">From</label><input id="act-from" type="date" data-act-f="from" value="' + esc(f.from) + '" max="' + esc(lkToday()) + '"></div>' +
          '<div class="field"><label for="act-to">To</label><input id="act-to" type="date" data-act-f="to" value="' + esc(f.to) + '" max="' + esc(lkToday()) + '"></div>' +
          '<div class="field act-filters__q"><label for="act-q">Search</label><input id="act-q" type="search" data-act-f="q" value="' + esc(f.q) + '" placeholder="Order number, product, email…" autocomplete="off"></div>' +
        "</form>" +
        '<p class="list-count" data-act-count aria-live="polite"></p>' +
        '<div class="act-box" data-act-list></div>' +
        '<div class="act-more" data-act-more></div>';
      renderActivityFilters();
    }
    var box = $("[data-act-list]", actPanel), count = $("[data-act-count]", actPanel), more = $("[data-act-more]", actPanel);
    var filtered = alog.f.area || alog.f.who || alog.f.from || alog.f.to || alog.f.q.trim();
    if (alog.error) {
      box.innerHTML = '<div class="notice"><p>' + esc(capital(friendly(alog.error, "the activity didn't load"))) + '</p><p><button class="text-btn" type="button" data-act-btn="retry">Try again</button></p></div>';
      count.textContent = ""; more.innerHTML = ""; return;
    }
    if (!alog.rows.length) {
      box.innerHTML = alog.loading ? '<p class="loading-block" role="status">Loading the activity…</p>' : '<p class="empty-list">' + (filtered ? "Nothing matches these filters." : "Nothing yet. Changes appear here as they’re made.") + "</p>";
      count.textContent = alog.loading ? "" : filtered ? "0 lines found." : "";
      more.innerHTML = ""; return;
    }
    count.textContent = (alog.done ? plural(alog.rows.length, "line") : "The newest " + alog.rows.length + " lines") + (filtered ? " found" : "") + ", newest first. Sri Lanka time.";
    var lastDay = "";
    box.innerHTML = '<ol class="act-list">' + alog.rows.map(function (x) {
      var day = lkDate(x.at), head = "";
      if (day !== lastDay) { lastDay = day; head = '<li class="act-day"><h2>' + esc(dayLabel(day, true)) + " " + esc(day.slice(0, 4)) + "</h2></li>"; }
      var who = x.actor_role === "system" ? "Automatic" : x.actor_email || "Someone";
      var role = x.actor_role === "owner" ? "Owner" : x.actor_role === "staff" ? "Staff" : x.actor_role === "customer" ? "Customer" : "";
      var openable = x.area === "order" && x.target_id ? findOrder(x.target_id) : null;
      return head + '<li class="act-row">' +
        '<p class="act-row__time">' + esc(new Date(x.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Colombo" })) + "</p>" +
        '<div class="act-row__main"><p class="act-row__what"><span class="act-tag">' + esc(ACT_LABEL[x.area] || x.area) + "</span> " + esc(x.summary) + "</p>" +
          '<p class="act-row__who">' + esc(who) + (role ? ' · <span class="act-role act-role--' + x.actor_role + '">' + role + "</span>" : "") +
          (openable ? ' · <button class="text-btn" type="button" data-act-btn="order" data-id="' + esc(x.target_id) + '">Open ' + esc(openable.order_number) + "</button>" : "") + "</p></div>" +
      "</li>";
    }).join("") + "</ol>";
    more.innerHTML = alog.done ? "" : '<button class="btn btn--outline" type="button" data-act-btn="more"' + (alog.loading ? " disabled" : "") + ">" + (alog.loading ? "Loading…" : "Show older") + "</button>";
  }
  if (actPanel) {
    var actTimer = null;
    var actFilter = function (e) {
      var k = e.target.getAttribute("data-act-f");
      if (!k) return;
      alog.f[k] = e.target.value;
      clearTimeout(actTimer);
      actTimer = setTimeout(function () { loadActivity(true); }, k === "q" ? 350 : 0);
    };
    actPanel.addEventListener("change", function (e) { if (e.target.getAttribute("data-act-f") !== "q") actFilter(e); });
    actPanel.addEventListener("input", function (e) { if (e.target.getAttribute("data-act-f") === "q") actFilter(e); });
    actPanel.addEventListener("submit", function (e) { e.preventDefault(); });
    actPanel.addEventListener("click", function (e) {
      var b = e.target.closest("[data-act-btn]");
      if (!b) return;
      var k = b.getAttribute("data-act-btn");
      if (k === "retry") loadActivity(true);
      if (k === "more") {
        var n = alog.rows.length;
        loadActivity(false).then(function () {
          var next = $$(".act-row", actPanel)[n];
          if (next) { next.setAttribute("tabindex", "-1"); next.focus(); }
        });
      }
      if (k === "order") { var o = findOrder(b.getAttribute("data-id")); if (o) goToOrder(o); }
    });
  }

  /* ---------- Settings → Notifications (owners): emails and phone notifications ---------- */
  var ntfPanel = $("[data-panel=notifications]");
  var ntf = { s: null, loading: false, error: null, noDb: false, setup: null, setupProblem: null, mine: [], msg: "", pushMsg: "", keys: null, busy: false };
  function ntfReset() {
    ntf = { s: null, loading: false, error: null, noDb: false, setup: null, setupProblem: null, mine: [], msg: "", pushMsg: "", keys: null, busy: false };
    if (ntfPanel) ntfPanel.innerHTML = "";
  }
  /* the "notify" Edge Function, with the owner's own sign-in: { status, body } or { status: 0 } offline */
  async function notifyCall(action, method) {
    try {
      var s = await sb.auth.getSession();
      var token = s && s.data && s.data.session && s.data.session.access_token;
      var ctl = window.AbortController ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctl) ctl.abort(); }, REQUEST_TIMEOUT_MS);
      var url = CFG.url.replace(/\/+$/, "") + "/functions/v1/notify";
      var r = method === "GET"
        ? await fetch(url + "?action=" + encodeURIComponent(action), { headers: { apikey: CFG.publishableKey }, signal: ctl ? ctl.signal : undefined })
        : await fetch(url, {
          method: "POST",
          headers: { Authorization: "Bearer " + (token || ""), apikey: CFG.publishableKey, "Content-Type": "application/json" },
          body: JSON.stringify({ action: action }), signal: ctl ? ctl.signal : undefined
        });
      clearTimeout(timer);
      var body = null;
      try { body = await r.json(); } catch (e) { /* not JSON */ }
      return { status: r.status, body: body || {} };
    } catch (e) {
      return { status: 0, body: {} };
    }
  }
  function pushSupport() {
    var ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    var standalone = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
    var ok = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && window.isSecureContext;
    return { ok: ok, ios: ios, standalone: standalone };
  }
  function deviceLabel() {
    var ua = navigator.userAgent;
    var what = /iPad/.test(ua) ? "iPad" : /iPhone/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android phone" : /Windows/.test(ua) ? "Windows computer" : /Mac/.test(ua) ? "Mac" : "Computer";
    var app = /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox\//.test(ua) ? "Firefox" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
    return what + (app ? " · " + app : "");
  }
  async function currentPushSub() {
    if (!pushSupport().ok) return null;
    try {
      var reg = await navigator.serviceWorker.getRegistration("/admin/");
      return reg ? await reg.pushManager.getSubscription() : null;
    } catch (e) { return null; }
  }
  async function loadNotify() {
    if (!sb || isStaff() || ntf.loading) return;
    ntf.loading = true;
    if (!ntf.s && !ntf.noDb) ntfPanel.innerHTML = subHead("Notifications") + '<p class="loading-block" role="status">Loading…</p>';
    var r, mine, setup;
    try {
      var got = await Promise.all([
        withSignal(sb.from("notify_settings").select("owner_email, daily_summary, new_order_email, new_order_push, back_in_stock_email").maybeSingle()),
        withSignal(sb.from("push_subscriptions").select("id, endpoint, label, created_at, last_used_at").eq("user_id", currentUser.id).order("created_at")),
        notifyCall("status")
      ]);
      r = got[0]; mine = got[1]; setup = got[2];
    } catch (e) { r = { error: e }; mine = { data: [] }; setup = { status: 0, body: {} }; }
    ntf.loading = false;
    if (!currentUser) return;
    var missingTable = r.error && (r.error.code === "PGRST205" || r.error.code === "42P01" || /notify_settings/.test(r.error.message || "") && /exist|find/i.test(r.error.message || ""));
    ntf.noDb = !!missingTable;
    ntf.error = r.error && !missingTable ? r.error : null;
    ntf.s = r.error ? null : (r.data || { owner_email: "", daily_summary: true, new_order_email: true, new_order_push: true, back_in_stock_email: true });
    ntf.mine = (mine && mine.data) || [];
    ntf.setup = setup.status === 200 ? setup.body : null;
    ntf.setupProblem = setup.status === 200 ? null : setup.status === 404 ? "deploy" : setup.status === 403 || setup.status === 401 ? "denied" : setup.status === 0 ? "offline" : "error";
    ntf.thisDevice = await currentPushSub();
    if (activeTab === "notifications") renderNotify();
  }
  function setupLine(ok, title, detail, optional) {
    return '<li class="ntf-setup__row"><span class="ochip ochip--' + (ok ? "green" : optional ? "plain" : "amber") + '">' + (ok ? "Ready" : optional ? "Optional" : "Not set up") + "</span>" +
      '<span class="ntf-setup__text"><strong>' + title + "</strong>" + (detail ? "<br>" + detail : "") + "</span></li>";
  }
  function secretNames(list) { return (list || []).map(function (n) { return "<code>" + esc(n) + "</code>"; }).join(", "); }
  function renderNotify(focusSel) {
    if (!ntfPanel) return;
    var head = subHead("Notifications", "Emails to you (each new order, and a summary of yesterday every morning at 8:00 Sri Lanka time), back-in-stock emails to customers, and notifications on your phone. Emails are sent through Brevo.");
    if (ntf.noDb) {
      ntfPanel.innerHTML = head + '<div class="notice"><p>Notifications appear once <code>supabase/18_notifications.sql</code> has been run (see the README: <strong>Emails and phone notifications</strong>).</p></div>';
      return;
    }
    if (ntf.error) {
      ntfPanel.innerHTML = head + '<div class="notice"><p>' + esc(capital(friendly(ntf.error, "the notification settings didn't load"))) + '</p><p><button class="text-btn" type="button" data-ntf="reload">Try again</button></p></div>';
      return;
    }
    if (!ntf.s) return;
    var s = ntf.s, st = ntf.setup, sup = pushSupport();
    var owner = currentUser && currentUser.email ? currentUser.email : "";

    // 1. is everything set up in Supabase?
    var setupHtml;
    if (ntf.setupProblem === "deploy") setupHtml = '<div class="notice"><p>The <strong>notify</strong> function isn’t in Supabase yet, so nothing is sent. See the README: <strong>Emails and phone notifications</strong>, step 4.</p></div>';
    else if (ntf.setupProblem) setupHtml = '<div class="notice"><p>Couldn’t check the setup (' + (ntf.setupProblem === "offline" ? "no connection" : ntf.setupProblem === "denied" ? "not allowed" : "the function had a problem") + '). <button class="text-btn" type="button" data-ntf="reload">Try again</button></p></div>';
    else setupHtml = '<ul class="ntf-setup">' +
      setupLine(st.email.ready, "Emails (Brevo)", st.email.ready ? "" : "Add " + secretNames(st.email.missing) + " in Supabase → Edge Functions → Secrets.") +
      setupLine(st.unsubscribe.ready, "Unsubscribe links (needed for back-in-stock emails)", st.unsubscribe.ready ? "" : "Add " + secretNames(st.unsubscribe.missing) + ".") +
      setupLine(st.push.ready, "Phone notifications", st.push.ready ? "" : "Add " + secretNames(st.push.missing) + " (the button below makes them).") +
      setupLine(st.visitors.ready, "Visitors in the morning email", st.visitors.ready ? "" : "Not set up: the email says so. To add them, use the same Cloudflare secrets as the Visitors page.", true) +
      "</ul>";

    // 2. the settings
    var sw = function (name, on, text, hint) {
      return '<div class="ntf-switch"><label class="switch"><input type="checkbox" name="' + name + '"' + (on ? " checked" : "") + (hint ? ' aria-describedby="ntf-' + name + '-hint"' : "") + '><span class="switch__text">' + text + "</span></label>" +
        (hint ? '<p class="field__hint" id="ntf-' + name + '-hint">' + hint + "</p>" : "") + "</div>";
    };
    var form = '<form class="ntf-form" data-ntf-form novalidate>' +
      '<div class="field ntf-email"><label for="ntf-email">Send my emails to</label>' +
        '<input id="ntf-email" name="owner_email" type="email" autocomplete="email" spellcheck="false" maxlength="254" value="' + esc(s.owner_email || "") + '" placeholder="' + esc(owner || "your email") + '" aria-describedby="ntf-email-hint">' +
        '<p class="field__hint" id="ntf-email-hint">Leave it empty to use every owner’s login email' + (owner ? " (yours is " + esc(owner) + ")" : "") + ". Staff never get these.</p></div>" +
      sw("daily_summary", s.daily_summary, "Morning summary at 8:00", "Yesterday’s orders and sales, visitors, orders awaiting payment and low stock.") +
      sw("new_order_email", s.new_order_email, "Email me each new order", "") +
      sw("new_order_push", s.new_order_push, "Notify my phones about each new order", "For the phones and computers that turned notifications on below.") +
      sw("back_in_stock_email", s.back_in_stock_email, "Back-in-stock emails to customers", "When a size someone asked about (“Notify me”) is in stock again, they get one email with a link to the piece. Each email has an unsubscribe link.") +
      '<div class="ntf-actions"><button class="btn btn--solid" type="submit" data-ntf-save>Save</button>' +
        '<button class="btn btn--outline" type="button" data-ntf="test-email"' + (st && !st.email.ready ? " disabled" : "") + ">Send a test email</button></div>" +
      '<p class="team-add__msg" data-ntf-msg role="status" aria-live="polite">' + esc(ntf.msg) + "</p>" +
      "</form>";

    // 3. this device
    var on = !!(ntf.thisDevice && ntf.mine.some(function (m) { return m.endpoint === ntf.thisDevice.endpoint; }));
    var perm = "Notification" in window ? Notification.permission : "default";
    var device;
    if (!sup.ok && sup.ios && !sup.standalone) {
      device = '<p class="ntf-state">On iPhone and iPad, notifications work from the Home Screen only.</p>' +
        '<ol class="ntf-steps"><li>In Safari, tap the <strong>Share</strong> button, then <strong>Add to Home Screen</strong>.</li><li>Open the dashboard from the new icon and sign in.</li><li>Come back here and tap <strong>Turn on notifications</strong>.</li></ol>' +
        '<p class="field__hint">Needs iOS 16.4 or newer.</p>';
    } else if (!sup.ok) {
      device = '<p class="ntf-state">This browser can’t show notifications. On Android use Chrome; on a computer, Chrome, Edge, Firefox or Safari.</p>';
    } else if (perm === "denied") {
      device = '<p class="ntf-state">Notifications are blocked for this site in this browser. Allow them in the browser’s site settings (the icon next to the address), then reload this page.</p>';
    } else {
      device = '<p class="ntf-state">' + (on ? '<span class="ochip ochip--green">On</span> This device gets a notification for each new order.'
        : '<span class="ochip ochip--plain">Off</span> This device doesn’t get notifications.') + "</p>" +
        '<div class="ntf-actions">' + (on
          ? '<button class="btn btn--outline" type="button" data-ntf="test-push">Send a test notification</button><button class="btn btn--outline" type="button" data-ntf="push-off">Turn off</button>'
          : '<button class="btn btn--solid" type="button" data-ntf="push-on"' + (st && !st.push.ready ? " disabled" : "") + ">Turn on notifications</button>") + "</div>";
    }
    var list = ntf.mine.length ? '<h3 class="ntf-sub">Your devices with notifications on</h3><ul class="ntf-devices">' + ntf.mine.map(function (m) {
      var here = ntf.thisDevice && m.endpoint === ntf.thisDevice.endpoint;
      return "<li><span>" + esc(m.label || "Device") + (here ? " <strong>(this one)</strong>" : "") + '<br><span class="field__hint">Since ' + esc(when(m.created_at, false)) + (m.last_used_at ? " · last notified " + esc(when(m.last_used_at, true)) : "") + "</span></span>" +
        (here ? "" : '<button class="mini-btn mini-btn--danger" type="button" data-ntf="forget" data-endpoint="' + esc(m.endpoint) + '">Remove</button>') + "</li>";
    }).join("") + "</ul>" : "";

    // 4. making the two push keys (only while they're missing)
    var keys = "";
    if (st && !st.push.ready) {
      keys = '<details class="team-help ntf-keys"' + (ntf.keys ? " open" : "") + "><summary>Make the two keys for phone notifications</summary>" +
        "<p>Phone notifications need a pair of keys, saved as Supabase secrets. This button makes a new pair <strong>in this browser</strong>: it isn’t saved or sent anywhere, so copy both into Supabase straight away (README → Emails and phone notifications, step 3).</p>" +
        (ntf.keys
          ? '<div class="field"><label for="ntf-k-pub">VAPID_PUBLIC_KEY</label><div class="ntf-copy"><input id="ntf-k-pub" readonly value="' + esc(ntf.keys.pub) + '"><button class="btn btn--outline btn--sm" type="button" data-ntf-copy="ntf-k-pub">Copy</button></div></div>' +
            '<div class="field"><label for="ntf-k-priv">VAPID_PRIVATE_KEY</label><div class="ntf-copy"><input id="ntf-k-priv" readonly value="' + esc(ntf.keys.priv) + '"><button class="btn btn--outline btn--sm" type="button" data-ntf-copy="ntf-k-priv">Copy</button></div></div>' +
            "<p>After saving both secrets in Supabase, reload this page.</p>"
          : '<p><button class="btn btn--outline" type="button" data-ntf="make-keys">Make the keys</button></p>') +
        "</details>";
    }

    ntfPanel.innerHTML = head +
      '<section class="card ntf-card" aria-labelledby="ntf-setup-t"><div class="card__head"><h2 class="card__title" id="ntf-setup-t">Setup</h2></div><div class="card__body">' + setupHtml + "</div></section>" +
      '<section class="card ntf-card" aria-labelledby="ntf-mail-t"><div class="card__head"><h2 class="card__title" id="ntf-mail-t">What’s sent</h2></div><div class="card__body">' + form + "</div></section>" +
      '<section class="card ntf-card" aria-labelledby="ntf-push-t"><div class="card__head"><h2 class="card__title" id="ntf-push-t">Notifications on this device</h2></div><div class="card__body">' + device +
        '<p class="team-add__msg" data-ntf-push-msg role="status" aria-live="polite">' + esc(ntf.pushMsg) + "</p>" + list + keys + "</div></section>";
    if (focusSel) { var el = $(focusSel, ntfPanel); if (el) el.focus(); }
  }
  function ntfSay(sel, text) { var el = $(sel, ntfPanel); if (el) el.textContent = text; }
  var NTF_SETUP_WORDS = { not_configured: "not set up yet in Supabase", nobody: "there’s no email address to send to", send_failed: "Brevo didn’t accept it", no_phones: "this device has no notifications turned on" };
  function ntfProblem(r, doing) {
    if (r.status === 0) return doing + ": no connection.";
    if (r.status === 404) return doing + ": the notify function isn’t in Supabase yet (README → Emails and phone notifications).";
    var b = r.body || {};
    var why = NTF_SETUP_WORDS[b.error] || "something went wrong";
    return doing + ": " + why + (b.missing && b.missing.length ? " (" + b.missing.join(", ") + ")" : "") + (b.message ? " (" + b.message + ")" : "") + ".";
  }
  function b64uBytes(s) {
    s = String(s).replace(/-/g, "+").replace(/_/g, "/");
    var bin = atob(s + "===".slice((s.length + 3) % 4)), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function bytesB64u(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  async function pushOn() {
    var key = await notifyCall("vapid-key", "GET");
    if (key.status !== 200 || !key.body.key) { ntf.pushMsg = ntfProblem(key, "Not turned on"); renderNotify("[data-ntf=push-on]"); return; }
    var perm = await Notification.requestPermission();
    if (perm !== "granted") { ntf.pushMsg = perm === "denied" ? "Not turned on: notifications are blocked for this site. Allow them in the browser’s site settings, then try again." : "Not turned on: the browser didn’t get a yes."; renderNotify("[data-ntf=push-on]"); return; }
    var sub;
    try {
      var reg = await navigator.serviceWorker.register("/admin/sw.js", { scope: "/admin/" });
      await navigator.serviceWorker.ready;
      sub = await reg.pushManager.getSubscription();
      var want = b64uBytes(key.body.key);
      var have = sub && sub.options && sub.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
      if (sub && have && bytesB64u(have) !== bytesB64u(want)) { await sub.unsubscribe(); sub = null; }    // made with old keys
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want });
    } catch (e) {
      ntf.pushMsg = "Not turned on: the browser said “" + (e && e.message ? e.message : "no") + "”.";
      renderNotify("[data-ntf=push-on]");
      return;
    }
    var j = sub.toJSON ? sub.toJSON() : {};
    var r;
    try { r = await withSignal(sb.rpc("push_subscribe", { p_endpoint: sub.endpoint, p_p256dh: j.keys && j.keys.p256dh, p_auth: j.keys && j.keys.auth, p_label: deviceLabel() })); } catch (e) { r = { error: e }; }
    if (r.error || r.data !== "ok") {
      ntf.pushMsg = "Not turned on: " + (r.error ? capital(friendly(r.error, "it wasn't saved")) : r.data === "full" ? "you have 20 devices already; remove one first." : "it wasn’t saved (" + r.data + ").");
      renderNotify("[data-ntf=push-on]");
      return;
    }
    ntf.pushMsg = "";
    toast("Notifications are on for this device.");
    await loadNotify();
    var t = $("[data-ntf=test-push]", ntfPanel); if (t) t.focus();
  }
  async function pushOff(endpoint) {
    var sub = await currentPushSub();
    var target = endpoint || (sub && sub.endpoint);
    if (target) { try { await withSignal(sb.rpc("push_unsubscribe", { p_endpoint: target })); } catch (e) { /* still turn it off here */ } }
    if (sub && (!endpoint || endpoint === sub.endpoint)) { try { await sub.unsubscribe(); } catch (e) { /* already gone */ } }
    ntf.pushMsg = "";
    toast(endpoint ? "That device won’t get notifications any more." : "Notifications are off for this device.");
    await loadNotify();
    var b = $("[data-ntf=push-on]", ntfPanel) || $("[data-ntf-push-msg]", ntfPanel); if (b) b.focus();
  }
  async function makeKeys() {
    try {
      var kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
      var jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
      var x = b64uBytes(jwk.x), y = b64uBytes(jwk.y), pub = new Uint8Array(65);
      pub[0] = 4; pub.set(x, 1); pub.set(y, 33);
      ntf.keys = { pub: bytesB64u(pub), priv: jwk.d };
    } catch (e) {
      ntf.keys = null;
      toast("This browser can’t make the keys. Try Chrome or Edge on a computer.", "error");
    }
    renderNotify("#ntf-k-pub");
  }
  if (ntfPanel) {
    ntfPanel.addEventListener("submit", async function (e) {
      if (!e.target.matches("[data-ntf-form]")) return;
      e.preventDefault();
      if (ntf.busy) return;
      var f = e.target, email = f.owner_email.value.trim().toLowerCase();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(email)) {
        f.owner_email.setAttribute("aria-invalid", "true");
        ntfSay("[data-ntf-msg]", "That doesn’t look like an email address.");
        f.owner_email.focus();
        return;
      }
      f.owner_email.removeAttribute("aria-invalid");
      var patch = { owner_email: email, daily_summary: f.daily_summary.checked, new_order_email: f.new_order_email.checked, new_order_push: f.new_order_push.checked, back_in_stock_email: f.back_in_stock_email.checked };
      ntf.busy = true;
      var btn = $("[data-ntf-save]", ntfPanel); btn.disabled = true;
      ntfSay("[data-ntf-msg]", "Saving…");
      var r;
      try { r = await withSignal(sb.from("notify_settings").update(patch).eq("id", true).select("owner_email, daily_summary, new_order_email, new_order_push, back_in_stock_email")); } catch (er) { r = { error: er }; }
      ntf.busy = false; btn.disabled = false;
      if (r.error || !r.data || !r.data.length) { ntfSay("[data-ntf-msg]", "Not saved: " + capital(friendly(r.error || { message: "not allowed" }, "the settings didn't change"))); return; }
      ntf.s = r.data[0];
      ntf.msg = "Saved.";
      toast("Notification settings saved.");
      renderNotify("[data-ntf-save]");
    });
    ntfPanel.addEventListener("click", async function (e) {
      var c = e.target.closest("[data-ntf-copy]");
      if (c) {
        var input = $("#" + c.getAttribute("data-ntf-copy"), ntfPanel);
        input.select();
        try { await navigator.clipboard.writeText(input.value); toast("Copied."); } catch (er) { document.execCommand && document.execCommand("copy"); toast("Copied."); }
        return;
      }
      var b = e.target.closest("[data-ntf]");
      if (!b || b.disabled) return;
      var what = b.getAttribute("data-ntf");
      if (what === "reload") { loadNotify(); return; }
      if (what === "make-keys") { makeKeys(); return; }
      b.disabled = true;
      if (what === "test-email") {
        ntfSay("[data-ntf-msg]", "Sending…");
        var r = await notifyCall("test-email");
        b.disabled = false;
        ntf.msg = r.status === 200 ? "Sent to " + (r.body.to || []).join(", ") + ". It can take a minute; check the spam folder too." : ntfProblem(r, "Not sent");
        ntfSay("[data-ntf-msg]", ntf.msg);
        if (r.status === 200) toast("Test email sent.");
        return;
      }
      if (what === "test-push") {
        ntfSay("[data-ntf-push-msg]", "Sending…");
        var p = await notifyCall("test-push");
        b.disabled = false;
        ntf.pushMsg = p.status === 200 ? "Sent. It should appear in a few seconds." : ntfProblem(p, "Not sent");
        ntfSay("[data-ntf-push-msg]", ntf.pushMsg);
        return;
      }
      if (what === "push-on") { ntfSay("[data-ntf-push-msg]", "Turning on…"); await pushOn(); return; }
      if (what === "push-off") { await pushOff(null); return; }
      if (what === "forget") { await pushOff(b.getAttribute("data-endpoint")); return; }
      b.disabled = false;
    });
  }

  /* ------------------------------------------------------------------
     BACKUP
     ------------------------------------------------------------------ */
  function csvCell(key, v) {
    if (v == null) return "";
    if (key === "sizes" && Array.isArray(v)) v = "{" + v.join(",") + "}";    // the database's own list format
    else if (typeof v === "object") v = JSON.stringify(v);
    v = String(v);
    return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function toCsv(rows) {
    if (!rows.length) return "";
    var cols = Object.keys(rows[0]);
    return "﻿" + [cols.join(",")].concat(rows.map(function (r) {
      return cols.map(function (c) { return csvCell(c, r[c]); }).join(",");
    })).join("\r\n") + "\r\n";
  }
  function download(name, text, type) {
    var blob = new Blob([text], { type: type }), url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  $$("[data-backup]").forEach(function (b) {
    b.addEventListener("click", async function () {
      var kind = b.getAttribute("data-backup"), fmt = b.getAttribute("data-format");
      var label = b.innerHTML;
      b.disabled = true; b.textContent = "Preparing…";
      var r;
      try {
        r = await (kind === "products" ? fetchProducts() : kind === "orders" ? fetchOrders() : kind === "categories" ? fetchCategories()
          : kind === "promos" ? fetchPromos() : withSignal(sb.from("site_settings").select("*")));
      }
      catch (e) { r = { error: e }; }
      var rows = r.data || [];
      if (!r.error && kind === "orders") {
        // add the private notes to each order
        var notes = await fetchAllNotes();
        if (notes.error) r = { error: notes.error };
        else rows = rows.map(function (o) { var x = clone(o); x.admin_note = notes.map[o.id] || ""; return x; });
      }
      b.disabled = false; b.innerHTML = label;
      if (r.error) {
        toast(kind === "promos" && noPromoTable(r.error) ? "There are no promo codes yet: run supabase/07_discounts.sql first (see README → Discounts)." : friendly(r.error, "the backup wasn't made"), "error");
        return;
      }
      var name = "curvana-" + kind + "-" + today() + "." + fmt;
      if (fmt === "json") download(name, JSON.stringify(rows, null, 2) + "\n", "application/json");
      else download(name, toCsv(rows), "text/csv;charset=utf-8");
      toast("Downloaded " + name + " (" + (kind === "products" ? plural(rows.length, "product") : kind === "categories" ? plural(rows.length, "category", "categories") : kind === "promos" ? plural(rows.length, "promo code") : kind === "orders" ? plural(rows.length, "order") + ". It has customers’ personal details: keep it private" : "settings") + ").");
    });
  });

  /* ------------------------------------------------------------------
     Leaving the page, shortcuts, broken photos
     ------------------------------------------------------------------ */
  function discardEditors() {
    var jobs = [];
    if (productEd) { productEd.closed = true; jobs.push(discardUploads(productEd)); productEd = null; }
    if (settingsEd) { settingsEd.closed = true; settingsEd = null; }
    if (homeEd) { homeEd.closed = true; jobs.push(discardUploads(homeEd)); homeEd = null; }
    if (catEd) { catEd.closed = true; jobs.push(discardUploads(catEd)); catEd = null; }
    promoEd = null; giftEd = null;
    if (orderEd) { orderEd.closed = true; orderEd = null; }
    return Promise.all(jobs);
  }
  window.addEventListener("beforeunload", function (e) {
    if (currentUser && isDirty()) { e.preventDefault(); e.returnValue = ""; return ""; }
  });
  document.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      if (activeTab === "products" && productEd) { e.preventDefault(); saveProduct(); }
      else if (activeTab === "settings" && settingsEd) { e.preventDefault(); saveSettings(); }
      else if (activeTab === "home" && homeEd) { e.preventDefault(); saveHome(); }
      else if (activeTab === "categories" && catEd) { e.preventDefault(); saveCategory(); }
      else if (activeTab === "discounts" && promoEd) { e.preventDefault(); savePromo(); }
      else if (activeTab === "discounts" && giftEd) { e.preventDefault(); saveGift(); }
      else if (activeTab === "orders" && orderEd) { e.preventDefault(); saveOrder(); }
    }
  });
  // a photo whose file is missing shows a plain box with a note
  document.addEventListener("error", function (e) {
    var img = e.target;
    if (!img || img.tagName !== "IMG") return;
    var box = img.parentNode;
    img.remove();
    if (box && box.classList.contains("photo-card__img")) {
      box.insertAdjacentHTML("afterbegin", '<span class="photo-card__missing">Photo file not found</span>');
    }
  }, true);

  /* ------------------------------------------------------------------
     Start
     ------------------------------------------------------------------ */
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
