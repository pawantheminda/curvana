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
  var SIZES = ["L", "XL", "2XL", "3XL", "4XL"];
  /* must match the list in the database (products.category check) */
  var CATEGORIES = ["Dresses", "Shirts", "Tops", "Co-ords"];
  /* photos are made smaller in the browser before uploading */
  var PHOTO_MAX_WIDTH = 1600;
  var PHOTO_QUALITY = 0.8;
  var PHOTO_MAX_BYTES = 5 * 1024 * 1024;   // the storage bucket's limit
  var MAX_INSTAGRAM = 6;
  /* Sri Lanka's 25 districts (the same list as js/cart.js and the database) */
  var DISTRICTS = ["Ampara", "Anuradhapura", "Badulla", "Batticaloa", "Colombo", "Galle", "Gampaha", "Hambantota",
    "Jaffna", "Kalutara", "Kandy", "Kegalle", "Kilinochchi", "Kurunegala", "Mannar", "Matale", "Matara",
    "Monaragala", "Mullaitivu", "Nuwara Eliya", "Polonnaruwa", "Puttalam", "Ratnapura", "Trincomalee", "Vavuniya"];
  var MAX_DELIVERY_OPTIONS = 10;
  var REQUEST_TIMEOUT_MS = 30000;
  var UPLOAD_TIMEOUT_MS = 90000;

  /* the home page photos in site_settings, in page order */
  var HOME_PHOTOS = [
    { key: "hero_image", title: "Big photo at the top", hint: "The first thing people see. Tall photos work best (about 1200 × 1600). Phones show the middle, so keep the model near the centre." },
    { key: "plus_image", title: "Plus-size section: main photo", hint: "Tall photo. Shown on the wine-coloured section." },
    { key: "plus_detail_image", title: "Plus-size section: small photo", hint: "A close-up that overlaps the main photo." },
    { key: "delivery_image", title: "Delivery section", hint: "A wide photo works best, for example a parcel being packed." },
    { key: "story_image", title: "Our story: main photo", hint: "Tall photo next to the “Our story” text." },
    { key: "story_detail_image", title: "Our story: small photo", hint: "A close-up that overlaps the main photo." }
  ];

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
  function randomName() {
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8) + ".jpg";
  }
  function formatPrice(p) {
    return p == null ? "Price on request" : "Rs. " + Number(p).toLocaleString("en-LK");
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : (many || one + "s")); }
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
  function confirmBox(o) {
    if (!dlg.showModal) {
      return Promise.resolve(window.confirm(o.title + "\n\n" + (o.plain || "")));
    }
    $("#confirm-title").textContent = o.title;
    $("#confirm-text").innerHTML = o.html || "";
    var ok = $("[data-confirm-ok]", dlg), cancel = $("[data-confirm-cancel]", dlg);
    ok.textContent = o.ok || "OK";
    ok.className = "btn " + (o.danger ? "btn--danger" : "btn--solid");
    cancel.textContent = o.cancel || "Cancel";
    dlg.returnValue = "cancel";
    return new Promise(function (resolve) {
      dlg.addEventListener("close", function done() {
        dlg.removeEventListener("close", done);
        resolve(dlg.returnValue === "ok");
      });
      dlg.showModal();
      cancel.focus();   // the safe choice is the default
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
    var signedIn = name === "dash" || name === "denied" || name === "offline";
    $("[data-user]").hidden = !(signedIn && currentUser);
    var title = $('[data-view="' + name + '"] [tabindex="-1"]');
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
    try { r = await withSignal(sb.rpc("is_admin")); } catch (e) { r = { error: e }; }
    if (currentUser !== user) return;            // signed out meanwhile
    if (r.error) {
      var m = errText(r.error).toLowerCase();
      if (/jwt|token|session|auth/.test(m) || String(r.error.code) === "PGRST301") {
        await sb.auth.signOut({ scope: "local" });
        return;
      }
      showOffline(capital(friendly(r.error)));
      return;
    }
    if (r.data !== true) { showView("denied"); return; }
    showView("dash");
    selectTab(activeTab, false);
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
    discardEditors();
    data.products = []; data.settings = null; data.loaded = false;
    orders.list = []; orders.loaded = false; orders.error = null;
    updateNewCount();
    $("[data-panel=products]").innerHTML = "";
    $("[data-panel=settings]").innerHTML = "";
    $("[data-panel=orders]").innerHTML = "";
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
     Dashboard tabs
     ------------------------------------------------------------------ */
  /* /admin/?order=CUR-0007 (the link at the end of a WhatsApp order message):
     after signing in, the dashboard opens that order */
  var linkedOrder = (function () {
    var m = /^CUR-\d{4,9}$/.exec(String(new URLSearchParams(location.search).get("order") || "").trim().toUpperCase());
    return m ? m[0] : null;
  })();
  var activeTab = linkedOrder ? "orders" : "products";
  var tabs = $$("[data-tab]");
  function selectTab(name, focus) {
    activeTab = name;
    tabs.forEach(function (t) {
      var on = t.getAttribute("data-tab") === name;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
      if (on && focus) t.focus();
    });
    $$("[data-panel]").forEach(function (p) { p.hidden = p.getAttribute("data-panel") !== name; });
  }
  tabs.forEach(function (t, i) {
    t.addEventListener("click", function () {
      selectTab(t.getAttribute("data-tab"), false);
      if (t.getAttribute("data-tab") === "orders" && data.loaded && !orderEd) loadOrders(orders.loaded);
    });
    t.addEventListener("keydown", function (e) {
      var d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (e.key === "Home") d = -i; else if (e.key === "End") d = tabs.length - 1 - i;
      if (!d) return;
      e.preventDefault();
      selectTab(tabs[(i + d + tabs.length) % tabs.length].getAttribute("data-tab"), true);
    });
  });

  /* ------------------------------------------------------------------
     Data
     ------------------------------------------------------------------ */
  var data = { products: [], settings: null, loaded: false };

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

  async function loadDashboard() {
    var pp = $("[data-panel=products]"), sp = $("[data-panel=settings]");
    if (!data.loaded) {
      pp.innerHTML = '<p class="loading-block" role="status">Loading products…</p>';
      sp.innerHTML = '<p class="loading-block" role="status">Loading settings…</p>';
    }
    var res;
    try { res = await Promise.all([fetchProducts(), fetchSettings()]); }
    catch (e) { res = [{ error: e }, { error: e }]; }
    if (!currentUser) return;
    var err = res[0].error || res[1].error;
    if (err) {
      var t = capital(friendly(err, "the shop data didn't load"));
      var retry = '<div class="notice"><p>' + esc(t) + '</p><p><button class="text-btn" type="button" data-reload>Try again</button></p></div>';
      pp.innerHTML = retry; sp.innerHTML = retry;
      $$("[data-reload]").forEach(function (b) { b.addEventListener("click", loadDashboard); });
      return;
    }
    data.products = res[0].data || [];
    data.settings = res[1].data || null;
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
    sortProducts();
    if (!productEd) renderProductList();
    if (!settingsEd || !settingsEd.dirty()) openSettings();
    loadOrders(orders.loaded);
  }

  /* ------------------------------------------------------------------
     Colours (supabase/05_colour_variants.sql): each product has one or
     more colours, each with its own photos, sizes and stock counts.
     ------------------------------------------------------------------ */
  var MAX_COLOURS = 12;
  var MAX_COLOUR_PHOTOS = 20;
  /* true once 05 has been run (products have a "colours" column) */
  function colourDb() { return data.colourDb === true; }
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
    list.forEach(function (ph) { var p = ph && storagePath(ph.src); if (p) seen.add(p); });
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
    function add(ph) { var p = ph && storagePath(ph.src); if (p) used.add(p); }
    data.products.forEach(function (p) {
      if (p.id !== skip.productId) productPhotos(p).forEach(add);
    });
    if (!skip.settings && data.settings) {
      HOME_PHOTOS.forEach(function (h) { add(data.settings[h.key]); });
      (data.settings.instagram_photos || []).forEach(add);
    }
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
  async function shrinkPhoto(file) {
    var im;
    try { im = await decodeImage(file); }
    catch (e) {
      var heic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
      var err = new Error(heic
        ? "this browser can't open iPhone HEIC photos. Upload it from the iPhone itself, or save it as a JPEG first"
        : "this file couldn't be opened as a photo");
      err.plain = true;
      throw err;
    }
    var scale = Math.min(1, PHOTO_MAX_WIDTH / im.w);
    var w = Math.max(1, Math.round(im.w * scale)), h = Math.max(1, Math.round(im.h * scale));
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";              // see-through PNGs get a white background
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(im.src, 0, 0, w, h);
    im.done();
    var blob = await new Promise(function (resolve) { c.toBlob(resolve, "image/jpeg", PHOTO_QUALITY); });
    if (!blob) { var e2 = new Error("the photo couldn't be made smaller (it may be too large for this device)"); e2.plain = true; throw e2; }
    if (blob.size > PHOTO_MAX_BYTES) { var e3 = new Error("even after shrinking, the photo is over 5 MB"); e3.plain = true; throw e3; }
    return { blob: blob, width: w, height: h };
  }
  async function uploadPhoto(blob, folder) {
    var path = folder + "/" + randomName();
    var r;
    try {
      r = await timeout(sb.storage.from(BUCKET).upload(path, blob, {
        contentType: "image/jpeg", cacheControl: "31536000", upsert: false
      }), UPLOAD_TIMEOUT_MS, "upload timed out");
    } catch (e) { r = { error: e }; }
    if (r.error) throw r.error;
    return path;
  }
  function looksLikePhoto(file) {
    return /^image\//.test(file.type) || /\.(jpe?g|png|webp|avif|gif|hei[cf])$/i.test(file.name);
  }

  /* A list of photos with "move", "delete", alt text and (optionally) a
     stock-photo switch. Used for product photos and Instagram photos. */
  function PhotoList(o) {
    // o: { root, items, folder(), owner (editor: uploads Set, closed flag), max, stock, main, altPlaceholder, onChange }
    var self = this;
    this.o = o;
    this.items = o.items.map(function (ph) {
      var it = { key: uuid(), src: ph.src || "", alt: ph.alt || "" };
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
      if (stock) ph.stock = !!it.stock;
      return ph;
    });
  };
  PhotoList.prototype.render = function (focusSel) {
    var o = this.o, n = this.items.length, list = this;
    var cards = this.items.map(function (it, i) {
      var url = it.preview || photoUrl(it.src);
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
          '<span class="field__hint">You can pick several at once. They’re made smaller before uploading (at most ' + PHOTO_MAX_WIDTH + " pixels wide, JPEG), so phone photos are fine.</span>" +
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
      var owner = this.o.owner, p = storagePath(it.src);
      // uploaded just now and never saved: delete the file straight away
      if (p && owner.uploads.has(p)) { owner.uploads.delete(p); removeFiles([p], true); }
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
        var small = await shrinkPhoto(job.file);
        it.busy = "Uploading…";
        this.render();
        var path = await uploadPhoto(small.blob, o.folder());
        if (o.owner.closed) { removeFiles([path], true); continue; }   // editor closed meanwhile
        o.owner.uploads.add(path);
        it.src = path;
        it.preview = URL.createObjectURL(small.blob);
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

  /* one photo with upload / replace / remove (home page photos) */
  function SinglePhoto(o) {
    // o: { root, value {src,alt,stock}, folder, owner, title, hint, onChange }
    var self = this;
    this.o = o;
    this.v = { src: (o.value && o.value.src) || "", alt: (o.value && o.value.alt) || "", stock: !!(o.value && o.value.stock) };
    this.busy = 0;
    o.root.addEventListener("click", function (e) {
      if (e.target.closest("[data-sp=remove]")) {
        var p = storagePath(self.v.src);
        if (p && o.owner.uploads.has(p)) { o.owner.uploads.delete(p); removeFiles([p], true); }
        self.v.src = ""; self.v.stock = false; self.preview = null;
        self.render("[data-sp-file]");
      }
    });
    o.root.addEventListener("input", function (e) {
      if (e.target.matches("[data-sp-alt]")) { self.v.alt = e.target.value; o.onChange && o.onChange(); }
    });
    o.root.addEventListener("change", function (e) {
      if (e.target.matches("[data-sp-stock]")) { self.v.stock = e.target.checked; self.render("[data-sp-stock]"); }
      if (e.target.matches("[data-sp-file]") && e.target.files[0]) self.upload(e.target.files[0]);
    });
    this.render();
  }
  SinglePhoto.prototype.value = function () { return { src: this.v.src, alt: this.v.alt.trim(), stock: !!this.v.stock }; };
  SinglePhoto.prototype.render = function (focusSel) {
    var o = this.o, v = this.v, url = this.preview || photoUrl(v.src), id = "sp-" + o.key;
    o.root.innerHTML =
      '<div class="photo-card__img"' + (this.busy ? ' data-busy="' + esc(this.busyText) + '"' : "") + ">" +
        (url ? '<img src="' + esc(url) + '" alt="" loading="lazy" decoding="async">' : '<span class="photo-card__missing">No photo. The site shows a plain box.</span>') +
        (v.stock && url ? '<span class="badge badge--stock">Stock</span>' : "") +
      "</div>" +
      '<div class="single-photo__body">' +
        '<h3 class="single-photo__title">' + esc(o.title) + "</h3>" +
        '<p class="field__hint">' + esc(o.hint) + "</p>" +
        '<div class="single-photo__tools">' +
          '<label class="mini-btn">' + (v.src ? "Replace photo" : "Upload photo") +
            '<input class="file-input" type="file" accept="image/*" data-sp-file' + (this.busy ? " disabled" : "") + "></label>" +
          (v.src ? '<button class="mini-btn mini-btn--danger" type="button" data-sp="remove"' + (this.busy ? " disabled" : "") + ">Remove</button>" : "") +
        "</div>" +
        '<div class="field"><label for="' + id + '-alt">What’s in the photo?</label>' +
          '<input id="' + id + '-alt" type="text" maxlength="200" data-sp-alt value="' + esc(v.alt) + '" placeholder="e.g. Woman in a wine dress against a beige wall"></div>' +
        '<label class="switch"><input type="checkbox" data-sp-stock' + (v.stock ? " checked" : "") + '><span class="switch__text">Stock photo (a temporary picture, not ours)</span></label>' +
      "</div>";
    if (focusSel) { var el = $(focusSel, o.root); if (el) el.focus(); }
    o.onChange && o.onChange();
  };
  SinglePhoto.prototype.upload = async function (file) {
    var o = this.o;
    if (!looksLikePhoto(file)) { toast("“" + file.name + "” isn't a photo.", "error"); return; }
    this.busy = 1; this.busyText = "Shrinking…"; this.render();
    try {
      var small = await shrinkPhoto(file);
      this.busyText = "Uploading…"; this.render();
      var path = await uploadPhoto(small.blob, o.folder);
      if (o.owner.closed) { removeFiles([path], true); return; }
      var old = storagePath(this.v.src);
      if (old && o.owner.uploads.has(old)) { o.owner.uploads.delete(old); removeFiles([old], true); }
      o.owner.uploads.add(path);
      this.v.src = path;
      this.v.stock = false;          // your own photo
      this.preview = URL.createObjectURL(small.blob);
      toast("Photo uploaded. Remember to save.");
    } catch (err) {
      toast("“" + file.name + "” wasn't added: " + (err.plain ? err.message : friendly(err)) + ".", "error");
    } finally {
      this.busy = 0;
      if (!o.owner.closed) this.render("[data-sp-file]");
    }
  };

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
        '<div class="panel-actions"><button class="btn btn--solid" type="button" data-act="new">' + icon("i-plus") + "Add product</button></div>" +
      "</div>" +
      '<div class="list-tools">' +
        '<div class="field"><label for="p-search">Search</label><input id="p-search" type="search" placeholder="Name, colour, code…" data-list-q value="' + esc(listFilter.q) + '" autocomplete="off"></div>' +
        '<div class="field"><label for="p-cat">Category</label><select id="p-cat" data-list-cat>' +
          '<option value="">All categories</option>' +
          CATEGORIES.map(function (c) { return '<option' + (listFilter.cat === c ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("") +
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
    var all = productPhotos(p);
    var first = all[0] ? photoUrl(all[0].src) : "";
    var inStock = p.sizes || [];            // in stock in any colour
    var cols = Array.isArray(p.colours) ? p.colours : [];
    var counts = cols.length > 1 ? {} : (cols[0] ? cols[0].stock : p.stock) || {};   // counts only shown for one colour
    var colourText = cols.length > 1
      ? '<span class="prow__colours">' + cols.map(function (c) { return cdot(c.hex) + esc(c.name); }).join(", ") + "</span>"
      : has(p.colour) ? (cols[0] ? cdot(cols[0].hex) : "") + esc(p.colour) : "";
    var chips = SIZES.map(function (s) {
      var on = inStock.indexOf(s) >= 0, n = typeof counts[s] === "number" ? counts[s] : null;
      return '<span class="size-chip' + (on ? "" : " size-chip--out") + '">' + s + (on ? "" : '<span class="visually-hidden"> sold out</span>') +
        (n !== null && on ? '<span class="size-chip__n" title="' + n + ' left">' + n + '<span class="visually-hidden"> left</span></span>' : "") + "</span>";
    }).join("") + (inStock.length ? "" : '<span class="size-chip size-chip--soldout">Sold out</span>');
    var name = esc(p.name);
    return '<li class="prow' + (p.published ? "" : " is-hidden-product") + '" data-id="' + esc(p.id) + '">' +
      '<div class="prow__order">' + (canMove ?
        '<button class="mini-btn mini-btn--icon" type="button" data-act="up" aria-label="Move ' + name + ' up"' + (i === 0 || listBusy ? " disabled" : "") + ">" + icon("i-up") + "</button>" +
        '<button class="mini-btn mini-btn--icon" type="button" data-act="down" aria-label="Move ' + name + ' down"' + (i === total - 1 || listBusy ? " disabled" : "") + ">" + icon("i-down") + "</button>" : "") +
      "</div>" +
      '<div class="prow__thumb">' + (first ? '<img src="' + esc(first) + '" alt="" loading="lazy" decoding="async">' : "") + "</div>" +
      '<div class="prow__main">' +
        '<button class="prow__name" type="button" data-act="edit">' + name + "</button>" +
        '<p class="prow__meta">' + esc(p.category) + (colourText ? " · " + colourText : "") + " · " + esc(formatPrice(p.price)) +
          (has(p.product_code) ? " · " + esc(p.product_code) : "") +
          (p.is_new ? ' <span class="badge badge--new">New</span>' : "") +
          (p.published ? "" : ' <span class="badge badge--hidden">Hidden</span>') + "</p>" +
        '<p class="prow__sizes"><span class="visually-hidden">Sizes in stock: </span>' + chips + "</p>" +
      "</div>" +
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
    var list = visibleProducts(), canMove = !filtersOn() && list.length > 1;
    var live = data.products.filter(function (p) { return p.published; }).length;
    $("[data-list-count]", panel).textContent = filtersOn()
      ? plural(list.length, "product") + " found. Clear the search and category to change the order."
      : plural(data.products.length, "product") + ", " + live + " on the shop. Use the arrows to change the shop order.";
    ul.innerHTML = list.length
      ? list.map(function (p, i) { return rowHtml(p, i, list.length, canMove); }).join("")
      : '<li class="empty-list">' + (data.products.length ? "No products match your search." : "No products yet. Click “Add product” to add the first one.") + "</li>";
    if (focusSel) { var el = $(focusSel, panel); if (el && !el.disabled) el.focus(); }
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
    if (!b || productEd) return;
    var act = b.getAttribute("data-act");
    if (act === "new") { openProduct(null); return; }
    var row = b.closest("[data-id]"), p = row && findProduct(row.getAttribute("data-id"));
    if (!p) return;
    if (act === "edit") openProduct(p);
    else if (act === "up" || act === "down") move(p, act === "up" ? -1 : 1);
    else if (act === "duplicate") duplicateProduct(p);
    else if (act === "delete") deleteProduct(p);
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
    toast(on ? "“" + p.name + "” is now on the shop." : "“" + p.name + "” is now hidden from the shop.");
  }

  async function move(p, dir) {
    if (listBusy || filtersOn()) return;
    var list = data.products.slice(), i = list.indexOf(p), j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    list.splice(j, 0, list.splice(i, 1)[0]);
    // number them 1, 2, 3 … and save only the ones that changed
    var changes = [];
    list.forEach(function (x, k) { if (x.position !== k + 1) changes.push({ p: x, position: k + 1, old: x.position }); });
    changes.forEach(function (c) { c.p.position = c.position; });
    data.products = list;
    listBusy = true;
    var focus = '[data-id="' + p.id + '"] [data-act="' + (dir < 0 ? "up" : "down") + '"]';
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
      toast("Shop order saved: “" + p.name + "” moved " + (dir < 0 ? "up." : "down."));
    }
    if (!productEd) {
      renderRows(focus);
      var still = $(focus);
      if (!still) { var other = $('[data-id="' + p.id + '"] [data-act="' + (dir < 0 ? "down" : "up") + '"]'); if (other) other.focus(); }
    }
  }

  function nextPosition() {
    var max = 0;
    data.products.forEach(function (p) { if (p.position != null && p.position > max) max = p.position; });
    return max + 1;
  }
  function uniqueSlug(base, exceptId) {
    base = (base || "product").slice(0, 70).replace(/-+$/, "");
    var taken = {};
    data.products.forEach(function (p) { if (p.id !== exceptId) taken[p.slug] = true; });
    if (!taken[base]) return base;
    for (var n = 2; ; n++) if (!taken[base + "-" + n]) return base + "-" + n;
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
        if (!done[from]) {                       // the same file in two places is copied once
          var to = "products/" + id + "/" + randomName();
          var c = await timeout(sb.storage.from(BUCKET).copy(from, to), REQUEST_TIMEOUT_MS);
          if (c.error) throw c.error;
          copied.push(to);
          done[from] = to;
        }
        out.push({ src: done[from], alt: ph.alt || "" });
      }
      return out;
    }
    try {
      var row = {
        id: id,
        slug: uniqueSlug(p.slug + "-copy"),
        name: (p.name + " (copy)").slice(0, 120),
        category: p.category, price: p.price,
        description: p.description, fabric: p.fabric, care: p.care,
        model_height: p.model_height, model_size: p.model_size,
        measurements: p.measurements, is_new: p.is_new,
        position: nextPosition(),
        published: false
      };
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
    var ok = await confirmBox({
      title: "Delete “" + p.name + "”?",
      html: "<p>It disappears from the shop straight away. Links people have shared will show “This piece isn't available.”</p>" +
        (own.length ? "<p>Its " + plural(own.length, "uploaded photo") + " will be deleted too.</p>" : "") +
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
      id: uuid(), slug: "", name: "", category: "Dresses", colour: "", price: null,
      sizes: SIZES.slice(), description: "", fabric: "", care: "",
      model_height: "", model_size: "",
      measurements: ["Bust", "Waist", "Hip", "Length"].map(function (n) {
        var m = { name: n }; SIZES.forEach(function (s) { m[s] = ""; }); return m;
      }),
      is_new: false, photos: [], published: false, fit: "", product_code: ""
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
    var isNew = !p;
    var src = isNew ? blankProduct() : clone(p);
    var panel = $("[data-panel=products]");
    var ed = productEd = {
      isNew: isNew, id: src.id, original: isNew ? null : clone(p),
      measurements: clone(src.measurements || []), colours: [],
      slugTouched: !isNew, uploads: new Set(), closed: false, saving: false, snapshot: ""
    };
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
                CATEGORIES.map(function (c) { return "<option" + (src.category === c ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("") +
              "</select></div>" +
              input("pe-price", "price", "Price (Rs.)", src.price == null ? "" : String(src.price), { inputmode: "numeric", max: 9, placeholder: "e.g. 4950", hint: "Numbers only. Leave empty to show “Price on request”." }) +
            "</div>" +
            textarea("pe-description", "description", "Description", src.description, "1–3 sentences about the piece.", 4) +
            '<div class="field"><span class="field__label">On the website</span>' +
              '<label class="switch"><input type="checkbox" name="published"' + (src.published ? " checked" : "") + '><span class="switch__text">On the shop (customers can see it)</span></label>' +
              '<p class="field__hint">Leave it off while you’re still adding photos and details.</p>' +
              '<label class="switch"><input type="checkbox" name="is_new"' + (src.is_new ? " checked" : "") + '><span class="switch__text">Show a “NEW” label</span></label>' +
            "</div>" +
            input("pe-slug", "slug", "Web address", src.slug, { required: true, max: 80, prefix: "product.html?id=", placeholder: "wrap-midi",
              hint: "Made from the name. Lowercase letters, numbers and dashes. <span data-slug-warn></span>" })
          ) +
          section(2, multiOk ? "2 · Colours, photos &amp; sizes" : "2 · Colour, photos &amp; sizes",
            (multiOk ? "Each colour has its own photos and sizes. The first colour is the main one, shown on the shop page. " : "") +
              "Tall photos look best; the first photo is the main one. Switch a size off when it sells out: it shows crossed out on the website." +
              (stockColumn() ? " To count stock, type how many you have of a size: confirmed orders take pieces off, and at 0 the size switches off by itself. Leave it empty to not count." : ""),
            '<div class="ccards" data-ed-colours></div>' +
            (multiOk ? '<div class="ccards__add"><button class="btn btn--outline btn--sm" type="button" data-ed="cadd">' + icon("i-plus") + "Add another colour</button>" +
              '<p class="field__hint" data-cadd-hint></p></div>' : "")) +
          section(3, "3 · Measurements", "",
            '<div class="field"><span class="field__label">Garment measurements (inches)</span>' +
              '<p class="field__hint">Measure the clothing, not the body. Leave a box empty if you don’t know it yet.</p></div>' +
            '<div data-ed-measure></div>' +
            '<div><button class="btn btn--outline btn--sm" type="button" data-ed="madd">' + icon("i-plus") + "Add measurement</button></div>") +
          section(4, "4 · Details &amp; care", "Shown on the product page under “Details &amp; care” and “Size &amp; fit”. Empty boxes are left off the website.",
            (multiOk ? '<div class="grid-2">' +
              input("pe-code", "product_code", "Product code", src.product_code || "", { max: 40, placeholder: "e.g. CV-1042", hint: "Your own reference. It’s shown on the product page and in orders." }) +
              input("pe-fit", "fit", "Fit", src.fit || "", { max: 60, list: "pe-fit-list", placeholder: "e.g. Relaxed fit", hint: "Pick a suggestion or type your own." }) +
              '<datalist id="pe-fit-list">' + FIT_OPTIONS.map(function (o) { return '<option value="' + esc(o) + '">'; }).join("") + "</datalist>" +
            "</div>" : "") +
            textarea("pe-fabric", "fabric", "Fabric", src.fabric, "e.g. 100% linen, lightweight and breathable", 3) +
            textarea("pe-care", "care", "Wash &amp; care", src.care, "e.g. Machine wash cold, hang to dry", 3)) +
          section(5, "5 · Model details", "Helps customers choose a size, e.g. “Model is 5′5″ and wears XL”.",
            '<div class="grid-2">' +
              input("pe-model-height", "model_height", "Model height", src.model_height, { max: 20, placeholder: "e.g. 5'5\"" }) +
              '<div class="field"><label for="pe-model-size">Size the model wears</label><select id="pe-model-size" name="model_size">' +
                '<option value="">(not set)</option>' +
                SIZES.map(function (s) { return "<option" + (src.model_size === s ? " selected" : "") + ">" + s + "</option>"; }).join("") +
              "</select></div>" +
            "</div>") +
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
      ? [{ id: "", name: "", hex: "", photos: [], sizes: SIZES.slice(), stock: {} }]
      : productColours(src);
    if (!multiOk) startColours = startColours.slice(0, 1);
    startColours.forEach(function (c) { addColourCard(c, !isNew && has(c.id)); });
    renderColourTools();
    renderMeasurements();
    ed.snapshot = JSON.stringify(collectProduct());
    refreshEditorHead();
    refreshEditorState();
    window.scrollTo(0, 0);
    $("[data-ed-title]", panel).focus({ preventScroll: true });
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
      var toggle = '<label class="size-toggle' + (on ? "" : " is-out") + '">' +
        '<span><span class="size-toggle__size">' + s + '</span><span class="size-toggle__state">' + (on ? "In stock" : "Sold out") + "</span></span>" +
        '<span class="switch switch--bare"><input type="checkbox" data-size="' + s + '"' + (on ? " checked" : "") + ' aria-label="Size ' + s + ' in stock"></span>' +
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
      SIZES.map(function (s) { return '<th scope="col">' + s + "</th>"; }).join("") +
      '<th scope="col"><span class="visually-hidden">Remove</span></th></tr></thead><tbody>' +
      ed.measurements.map(function (m, i) {
        var label = has(m.name) ? m.name : "Row " + (i + 1);
        return '<tr data-mrow="' + i + '"><td><input class="mtable__name" type="text" maxlength="40" data-mname value="' + esc(m.name) + '" placeholder="e.g. Bust" aria-label="Measurement name, row ' + (i + 1) + '"></td>' +
          SIZES.map(function (s) {
            return '<td><input type="text" inputmode="decimal" maxlength="12" data-msize="' + s + '" value="' + esc(m[s] == null ? "" : m[s]) + '" aria-label="' + esc(label) + ", size " + s + ', inches"></td>';
          }).join("") +
          '<td><button class="mini-btn mini-btn--icon mini-btn--danger" type="button" data-ed="mremove" data-i="' + i + '" aria-label="Remove ' + esc(label) + '">' + icon("i-close") + "</button></td></tr>";
      }).join("") + "</tbody></table></div>";
    if (focusSel) { var el = $(focusSel, box); if (el) el.focus(); }
  }

  function collectProduct() {
    var ed = productEd, f = ed.form;
    readMeasurements();
    var price = f.price.value.replace(/[\s,]/g, "").replace(/^rs\.?/i, "");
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
    return photosBusy(productEd) > 0 || JSON.stringify(collectProduct()) !== productEd.snapshot;
  }
  function isDirty() {
    return productDirty() || !!(settingsEd && settingsEd.dirty()) || orderDirty();
  }

  function refreshEditorHead() {
    var ed = productEd, panel = $("[data-panel=products]");
    var saved = ed.original;
    $("[data-ed-title]", panel).textContent = ed.isNew ? "New product" : saved.name;
    var a = $("[data-ed-actions]", panel);
    var html = ed.isNew ? "" :
      (saved.published ? '<a class="mini-btn" href="/product.html?id=' + encodeURIComponent(saved.slug) + '" target="_blank" rel="noopener">View on shop</a>' : "") +
      '<button class="mini-btn" type="button" data-ed="duplicate">Duplicate</button>' +
      '<button class="mini-btn mini-btn--danger" type="button" data-ed="delete">Delete</button>';
    if (a.innerHTML !== html) a.innerHTML = html;    // redraw only when it changes (keeps keyboard focus)
    var warn = $("[data-slug-warn]", panel);
    if (warn) {
      var changed = saved && saved.published && ed.form.slug.value.trim() !== saved.slug;
      warn.textContent = changed ? "Careful: links people already shared to this product will stop working." : "";
    }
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
        ed.original.published ? "All changes saved. This product is on the shop." : "All changes saved. Hidden from the shop.";
      refreshEditorHead();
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
    if ((n === "name" || (c && e.target.matches("[data-c-name]"))) && !ed.slugTouched) {
      // one colour: "wrap-midi-olive"; several: just "wrap-midi"
      var first = ed.colours.length === 1 ? $("[data-c-name]", ed.colours[0].el).value : "";
      ed.form.slug.value = slugify(ed.form.name.value + (has(first) ? "-" + first : ""));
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
    if (act === "cadd") {
      if (ed.colours.length >= MAX_COLOURS) return;
      var nc = addColourCard({ id: "", name: "", hex: "", photos: [], sizes: SIZES.slice(), stock: {} }, false);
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
    if (!d.slug) bad.push([f.slug, "Type a web address, e.g. wrap-midi."]);
    else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(d.slug)) bad.push([f.slug, "Use only lowercase letters, numbers and single dashes, e.g. wrap-midi-olive."]);
    else if (data.products.some(function (p) { return p.slug === d.slug && p.id !== ed.id; })) bad.push([f.slug, "Another product already uses this web address. Change it a little, e.g. add the colour."]);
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
    ed.snapshot = JSON.stringify(collectProduct());
    refreshEditorState();
    toast(row.published ? "Saved. The changes are live on the shop." : "Saved. It's hidden from the shop until you switch “On the shop” on.");
  }

  /* ------------------------------------------------------------------
     SITE SETTINGS
     ------------------------------------------------------------------ */
  var settingsEd = null;
  var settingsPanel = $("[data-panel=settings]");

  function openSettings() {
    var s = data.settings || {};
    if (settingsEd) { settingsEd.closed = true; discardUploads(settingsEd); }
    var ed = settingsEd = { original: data.settings ? clone(data.settings) : null, uploads: new Set(), closed: false, saving: false, snapshot: "" };
    ed.dirty = function () {
      if (settingsEd !== ed) return false;
      return busyPhotos() > 0 || JSON.stringify(collectSettings()) !== ed.snapshot;
    };
    var guide = SIZES.map(function (size) {
      var row = (s.size_guide || []).filter(function (g) { return g && g.size === size; })[0] || {};
      return { size: size, bust: row.bust || "", waist: row.waist || "", hip: row.hip || "" };
    });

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
          "</div>") +
        section("s2", "Delivery &amp; exchanges", "Shown on the home page and on every product page. While a box is empty, the home page shows a reminder in [square brackets].",
          '<div class="grid-2">' +
            input("st-dtime", "delivery_time", "Delivery time", s.delivery_time || "", { max: 120, placeholder: "e.g. 2–4 working days" }) +
            input("st-dcharge", "delivery_charge", "Delivery charge", s.delivery_charge || "", { max: 120, placeholder: "e.g. Rs. 400" }) +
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
        section("s3", "Our story", "The “Our story” section near the end of the home page.",
          input("st-sheading", "story_heading", "Heading", s.story_heading || "", { max: 120, placeholder: "Designed for every curve." }) +
          textarea("st-stext", "story_text", "Text", s.story_text || "", "", 6) +
          input("st-svision", "story_vision", "Short quote (optional)", s.story_vision || "", { max: 300 })) +
        section("s4", "Home page photos", "Upload your own photos to replace the stock ones. They’re made smaller before uploading.",
          HOME_PHOTOS.map(function (h) { return '<div class="single-photo" data-home-photo="' + h.key + '"></div>'; }).join("")) +
        section("s5", "Instagram photos", "Up to " + MAX_INSTAGRAM + " square photos in the Instagram section. The first one shows first.",
          '<div data-insta></div>') +
        section("s6", "Size guide", "Body measurements in inches for each size, e.g. Bust: 42–44. Empty boxes show “—”. Every product page’s “Size guide” link goes here.",
          '<div class="mtable-box"><table class="mtable"><thead><tr><th scope="col">Size</th><th scope="col">Bust</th><th scope="col">Waist</th><th scope="col">Hip</th></tr></thead><tbody>' +
            guide.map(function (g) {
              return '<tr data-guide="' + g.size + '"><td class="mtable__size">' + g.size + "</td>" +
                ["bust", "waist", "hip"].map(function (k) {
                  return '<td><input type="text" maxlength="20" data-g="' + k + '" value="' + esc(g[k]) + '" aria-label="Size ' + g.size + ", " + k + ' (inches)" placeholder="e.g. 42–44"></td>';
                }).join("") + "</tr>";
            }).join("") +
          "</tbody></table></div>") +
        '<div class="savebar">' +
          '<p class="savebar__state" data-set-state></p>' +
          '<div class="savebar__actions">' +
            '<button class="btn btn--outline" type="button" data-set="cancel">Undo changes</button>' +
            '<button class="btn btn--solid" type="submit" data-set="save">Save settings</button>' +
          "</div>" +
        "</div>" +
      "</form>";

    ed.form = $("[data-set-form]", settingsPanel);
    ed.home = {};
    HOME_PHOTOS.forEach(function (h) {
      ed.home[h.key] = new SinglePhoto({
        root: $('[data-home-photo="' + h.key + '"]', settingsPanel), key: h.key,
        value: s[h.key], folder: "site/" + h.key.replace(/_/g, "-"), owner: ed,
        title: h.title, hint: h.hint, onChange: refreshSettingsState
      });
    });
    ed.insta = new PhotoList({
      root: $("[data-insta]", settingsPanel), items: s.instagram_photos || [],
      folder: function () { return "site/instagram"; }, owner: ed, max: MAX_INSTAGRAM, stock: true,
      altPlaceholder: "e.g. Woman in a wine velvet dress", onChange: refreshSettingsState
    });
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
          field("fee", "Charge", { max: 6, numeric: true, prefix: "Rs.", placeholder: "Empty: agree on WhatsApp" }) +
          field("free_over", "Free over (optional)", { max: 7, numeric: true, prefix: "Rs.", placeholder: "e.g. 15000" }) +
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
      function num(v) { v = String(v).replace(/[\s,]/g, "").replace(/^rs\.?/i, ""); return v === "" ? null : /^\d+$/.test(v) ? Number(v) : v; }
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

  function busyPhotos() {
    var ed = settingsEd;
    if (!ed || !ed.home) return 0;
    var n = ed.insta ? ed.insta.busy : 0;
    Object.keys(ed.home).forEach(function (k) { n += ed.home[k].busy; });
    return n;
  }

  function collectSettings() {
    var ed = settingsEd, f = ed.form;
    if (!f || !ed.home || !ed.insta) return {};
    var out = {
      whatsapp: f.whatsapp.value.trim(),
      email: f.email.value.trim(),
      instagram: f.instagram.value.trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/[/?#].*$/, ""),
      delivery_time: f.delivery_time.value.trim(),
      delivery_charge: f.delivery_charge.value.trim(),
      exchange_policy: f.exchange_policy.value.trim(),
      story_heading: f.story_heading.value.trim(),
      story_text: f.story_text.value.trim(),
      story_vision: f.story_vision.value.trim(),
      instagram_photos: ed.insta.value(),
      size_guide: $$("[data-guide]", f).map(function (tr) {
        var g = { size: tr.getAttribute("data-guide") };
        $$("[data-g]", tr).forEach(function (i) { g[i.getAttribute("data-g")] = i.value.trim(); });
        return g;
      })
    };
    HOME_PHOTOS.forEach(function (h) { out[h.key] = ed.home[h.key].value(); });
    if (f.customer_accounts) out.customer_accounts = f.customer_accounts.checked;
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
      if (!ed || !el || !ed.insta) return;
      var dirty = ed.dirty();
      el.classList.toggle("is-dirty", dirty);
      el.textContent = busyPhotos() ? "Photos are still uploading…" : dirty ? "You have unsaved changes." : ed.original ? "All changes saved." : "Not saved yet.";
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
      html: "<p>The settings go back to how they were last saved. Photos you uploaded since then are removed.</p>",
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
    if (busyPhotos()) { toast("Wait for the photos to finish uploading, then save.", "error"); return; }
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
    var before = ed.original;
    data.settings = r.data[0];
    // replaced or removed photos: delete their files (unless used elsewhere)
    var used = pathsInUse(), gone = [];
    if (before) {
      HOME_PHOTOS.forEach(function (h) { var p = storagePath(before[h.key] && before[h.key].src); if (p && !used.has(p)) gone.push(p); });
      (before.instagram_photos || []).forEach(function (ph) { var p = storagePath(ph.src); if (p && !used.has(p)) gone.push(p); });
    }
    ed.uploads.forEach(function (p) { if (!used.has(p)) gone.push(p); });
    ed.uploads.clear();
    removeFiles(gone);
    ed.original = clone(data.settings);
    ed.snapshot = JSON.stringify(collectSettings());
    // show the tidied values (e.g. Instagram without the @)
    f.instagram.value = d.instagram;
    refreshSettingsState();
    toast("Settings saved. Customers see them the next time they open the shop.");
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
  var PAY_METHOD = { whatsapp: "Agree on WhatsApp", cod: "Cash on delivery", bank: "Bank transfer", card: "Card" };
  var ORDERS_REFRESH_MS = 60000;

  var orders = { list: [], loaded: false, loading: false, error: null };
  var orderFilter = { q: "", status: "", pay: "" };
  var orderEd = null;          // the open order, if any
  var ordersPanel = $("[data-panel=orders]");

  function money(n) { return n == null ? "to be confirmed" : "Rs. " + Number(n).toLocaleString("en-LK"); }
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
  function orderPieces(o) { return (o.items || []).reduce(function (n, it) { return n + (Number(it.qty) || 1); }, 0); }
  function itemsText(o, sep) {
    return (o.items || []).map(function (it) {
      return it.name + (has(it.code) ? " [" + it.code + "]" : "") + (has(it.colour) ? ", colour " + it.colour : "") +
        ", size " + it.size + " × " + (it.qty || 1);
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
  function statusChip(st) {
    return '<span class="ochip ochip--' + esc(st) + '">' + esc((ORDER_STATUS[st] || {}).label || st) + "</span>";
  }
  function payChip(ps) {
    if (!ps) return "";
    return '<span class="ochip ochip--pay-' + esc(ps) + '">' + esc(PAY_STATUS[ps] || ps) + "</span>";
  }
  function findOrder(id) {
    for (var i = 0; i < orders.list.length; i++) if (orders.list[i].id === id) return orders.list[i];
    return null;
  }
  function replaceOrder(row) {
    for (var i = 0; i < orders.list.length; i++) if (orders.list[i].id === row.id) { orders.list[i] = row; return; }
    orders.list.unshift(row);
  }

  function fetchOrders() {
    return withSignal(sb.from("orders").select("*").order("created_at", { ascending: false }).limit(1000));
  }
  async function loadOrders(quiet) {
    if (orders.loading || !sb) return;
    orders.loading = true;
    var before = orders.loaded ? orders.list.filter(isNewOrder).length : -1;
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
    var now = orders.list.filter(isNewOrder).length;
    updateNewCount();
    if (quiet && before >= 0 && now > before) toast(plural(now - before, "new order") + " just came in. See the Orders tab.");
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
  function updateNewCount() {
    var n = orders.list.filter(isNewOrder).length, el = $("[data-new-orders]");
    if (!el) return;
    el.hidden = !n;
    el.innerHTML = n ? n + '<span class="visually-hidden"> new</span>' : "";
  }

  function ordFiltersOn() { return has(orderFilter.q) || has(orderFilter.status) || has(orderFilter.pay); }
  function visibleOrders() {
    var q = orderFilter.q.trim().toLowerCase(), qd = q.replace(/\D/g, "");
    return orders.list.filter(function (o) {
      if (orderFilter.status === "new" ? !isNewOrder(o) : orderFilter.status && o.status !== orderFilter.status) return false;
      if (orderFilter.pay && o.payment_status !== orderFilter.pay) return false;
      if (!q) return true;
      var hay = [o.order_number, o.customer_name, o.customer_email, o.city, o.district, o.customer_phone, itemsText(o)].join(" ").toLowerCase();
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
          ORDER_STATUS_KEYS.map(function (k) { return '<option value="' + k + '"' + (orderFilter.status === k ? " selected" : "") + ">" + ORDER_STATUS[k].label + "</option>"; }).join("") +
        "</select></div>" +
        '<div class="field"><label for="o-pay">Payment</label><select id="o-pay" data-opay>' +
          '<option value="">Paid or not</option>' +
          Object.keys(PAY_STATUS).map(function (k) { return '<option value="' + k + '"' + (orderFilter.pay === k ? " selected" : "") + ">" + PAY_STATUS[k] + "</option>"; }).join("") +
        "</select></div>" +
      "</div>" +
      '<p class="list-count" data-ocount aria-live="polite"></p>' +
      '<ul class="olist" data-orows></ul>';
    renderOrderRows();
    if (focusSel) { var el = $(focusSel, p); if (el) el.focus(); }
  }

  function orderRowHtml(o) {
    var fresh = isNewOrder(o);
    var num = esc(o.order_number);
    return '<li class="orow' + (fresh ? " is-new" : "") + (o.status === "cancelled" ? " is-cancelled" : "") + '" data-oid="' + esc(o.id) + '">' +
      '<div class="orow__main">' +
        '<p class="orow__head"><button class="orow__num" type="button" data-oact="open">' + num + "</button>" +
          (fresh ? ' <span class="badge badge--new">New</span>' : "") + "</p>" +
        '<p class="orow__meta">' + esc(when(o.created_at, true)) + " · " + esc(o.customer_name) +
          (has(o.city) ? " · " + esc(o.city) + (has(o.district) && o.district !== o.city ? ", " + esc(o.district) : "") : "") + "</p>" +
        '<p class="orow__items">' + esc(plural(orderPieces(o), "piece")) + ": " + esc((o.items || []).map(function (it) { return it.name + " (" + (has(it.colour) ? it.colour + ", " : "") + it.size + ")" + (it.qty > 1 ? " × " + it.qty : ""); }).join(", ")) + "</p>" +
      "</div>" +
      '<div class="orow__side">' +
        '<p class="orow__total">' + (o.total == null ? "Total to be confirmed" : esc(money(o.total))) + "</p>" +
        '<p class="orow__pay">' + esc(PAY_METHOD[o.payment_method] || "") + "</p>" +
        '<p class="orow__chips">' + statusChip(o.status) + payChip(o.payment_status) + "</p>" +
      "</div>" +
      '<div class="orow__actions">' +
        '<button class="mini-btn" type="button" data-oact="open" aria-label="Open order ' + num + '">Open</button>' +
        (waNumberOf(o.customer_phone) ? '<a class="mini-btn" href="' + esc(waToCustomer(o)) + '" target="_blank" rel="noopener" aria-label="Message ' + esc(o.customer_name) + ' on WhatsApp about ' + num + '">' + icon("i-wa") + "WhatsApp</a>" : "") +
      "</div>" +
    "</li>";
  }

  function renderOrderRows() {
    var ul = $("[data-orows]", ordersPanel);
    if (!ul) return;
    var list = visibleOrders(), all = orders.list.length, fresh = orders.list.filter(isNewOrder).length;
    $("[data-ocount]", ordersPanel).textContent = !orders.loaded ? "" : ordFiltersOn()
      ? plural(list.length, "order") + " found."
      : plural(all, "order") + (fresh ? ", " + fresh + " new (not opened yet)." : ".") + (all >= 1000 ? " Showing the newest 1,000." : "");
    ul.innerHTML = list.length
      ? list.map(orderRowHtml).join("")
      : '<li class="empty-list">' + (!orders.loaded ? "" : all ? "No orders match your search." : "No orders yet. Orders placed on the website appear here.") + "</li>";
  }

  /* list events */
  ordersPanel.addEventListener("input", function (e) {
    if (e.target.matches("[data-oq]")) { orderFilter.q = e.target.value; renderOrderRows(); }
  });
  ordersPanel.addEventListener("change", function (e) {
    if (e.target.matches("[data-ostatus]")) { orderFilter.status = e.target.value; renderOrderRows(); }
    if (e.target.matches("[data-opay]")) { orderFilter.pay = e.target.value; renderOrderRows(); }
  });
  ordersPanel.addEventListener("click", function (e) {
    var b = e.target.closest("button[data-oact]");
    if (!b || orderEd) return;
    var act = b.getAttribute("data-oact");
    if (act === "refresh") { loadOrders(false).then(function () { var r = $("[data-oact=refresh]", ordersPanel); if (r) r.focus(); }); return; }
    if (act === "csv") { exportOrdersCsv(b); return; }
    var row = b.closest("[data-oid]"), o = row && findOrder(row.getAttribute("data-oid"));
    if (o && act === "open") openOrder(o);
  });

  /* ---------- one order ---------- */
  function openOrder(o) {
    var ed = orderEd = { id: o.id, original: clone(o), note: "", noteLoaded: false, saving: false, closed: false, snapshot: "" };
    renderOrder();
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
    var ed = orderEd, o = ed.original;
    var addr = [o.customer_address, o.city, has(o.district) ? o.district + " district" : "", o.postal_code].filter(has);
    var phone = String(o.customer_phone || "");
    ordersPanel.innerHTML =
      '<div class="editor">' +
        '<div class="editor-head">' +
          '<button class="back-btn" type="button" data-od="back">' + icon("i-arrow-l") + "All orders</button>" +
          '<div class="panel-actions">' +
            (waNumberOf(phone) ? '<a class="btn btn--solid btn--sm" href="' + esc(waToCustomer(o)) + '" target="_blank" rel="noopener">' + icon("i-wa") + "Message on WhatsApp</a>" : "") +
            (o.public_token ? '<a class="mini-btn" href="/order.html?t=' + encodeURIComponent(o.public_token) + '" target="_blank" rel="noopener noreferrer">Customer’s page</a>' : "") +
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
                  var sub = [has(it.colour) ? "Colour: " + it.colour : "", has(it.code) ? "Code: " + it.code : ""].filter(Boolean).join(" · ");
                  var name = esc(it.name) + (sub ? '<span class="otable__sub">' + esc(sub) + "</span>" : "");
                  var href = it.slug ? "/product.html?id=" + encodeURIComponent(it.slug) + (has(it.colour_id) ? "&colour=" + encodeURIComponent(it.colour_id) : "") : "";
                  return "<tr><td>" + (href ? '<a class="text-link" href="' + href + '" target="_blank" rel="noopener">' + name + "</a>" : name) + "</td>" +
                    "<td>" + esc(it.size) + "</td><td>" + esc(it.qty) + "</td>" +
                    "<td>" + (it.price == null ? "On request" : esc(money(it.price))) + "</td>" +
                    "<td>" + (it.price == null ? "—" : esc(money(it.price * (it.qty || 1)))) + "</td></tr>";
                }).join("") +
              "</tbody></table></div>" +
              '<dl class="ototals">' +
                "<div><dt>Subtotal</dt><dd>" + esc(o.subtotal === undefined ? "" : money(o.subtotal)) + "</dd></div>" +
                (o.delivery_label !== undefined ? "<div><dt>Delivery" + (has(o.delivery_label) ? " (" + esc(o.delivery_label) + ")" : "") + "</dt><dd>" + (o.delivery_fee === 0 ? "Free" : esc(money(o.delivery_fee))) + "</dd></div>" : "") +
                '<div class="ototals__total"><dt>Total</dt><dd>' + esc(money(o.total)) + "</dd></div>" +
              "</dl>" +
              (o.total == null ? '<p class="field__hint">The total isn’t known yet (a piece is “price on request”, or the delivery charge is “to be confirmed”). Agree it with the customer on WhatsApp.</p>' : "") +
              (o.payment_method ? '<p class="order-pay">Payment method: <strong>' + esc(PAY_METHOD[o.payment_method] || o.payment_method) + "</strong></p>" : "")) +
            section("o2", "Customer", "",
              '<dl class="odetails">' +
                "<div><dt>Name</dt><dd>" + esc(o.customer_name) + "</dd></div>" +
                "<div><dt>Mobile</dt><dd>" + '<a class="text-link" href="tel:' + esc(phone.replace(/[^\d+]/g, "")) + '">' + esc(phone) + "</a></dd></div>" +
                (has(o.customer_email) ? '<div><dt>Email</dt><dd><a class="text-link" href="mailto:' + esc(o.customer_email) + '">' + esc(o.customer_email) + "</a></dd></div>" : "") +
                '<div><dt>Deliver to</dt><dd class="odetails__addr">' + addr.map(esc).join("<br>") + "</dd></div>" +
                (has(o.customer_note) ? '<div><dt>Their note</dt><dd class="odetails__note">' + esc(o.customer_note) + "</dd></div>" : "") +
              "</dl>") +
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
                '<p class="field__hint" id="od-note-hint">Only admins see this. Customers never do.</p></div>') +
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
  }

  function collectOrder() {
    var ed = orderEd, f = ed && ed.form;
    if (!f) return {};
    var out = { status: f.status.value, customer_message: f.customer_message.value.trim() };
    if (f.payment_status) out.payment_status = f.payment_status.value;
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
    if (b.getAttribute("data-od") === "back") closeOrder();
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

  async function saveOrder() {
    var ed = orderEd;
    if (!ed || ed.saving) return;
    if (ed.seen) { await ed.seen; ed.seen = null; if (orderEd !== ed) return; }   // "opened" is saved first
    var d = collectOrder(), o = ed.original, before = JSON.parse(ed.snapshot || "{}");
    var changes = {};
    if (d.status !== o.status) changes.status = d.status;
    if (d.payment_status !== undefined && d.payment_status !== o.payment_status) changes.payment_status = d.payment_status;
    if (d.customer_message !== (o.customer_message || "")) changes.customer_message = d.customer_message;
    var noteChanged = ed.noteLoaded && d.note !== before.note;
    if (!Object.keys(changes).length && !noteChanged) { toast("There are no changes to save."); return; }
    if (changes.status === "cancelled") {
      var ok = await confirmBox({
        title: "Cancel order " + o.order_number + "?",
        html: "<p>The customer sees “Cancelled” on their order page. Pieces taken off the stock counts go back.</p><p>You can change it back later if you need to.</p>",
        plain: "The customer sees Cancelled on their order page.",
        ok: "Cancel the order", cancel: "Keep it", danger: true
      });
      if (!ok || orderEd !== ed) return;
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
      var text = code === "CUSTK" ? "Not saved: " + errText(r.error)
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
    toast(changes.status ? "Saved. Order " + o.order_number + " is now " + ORDER_STATUS[changes.status].label.toLowerCase() + "." : "Saved.");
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
      pieces: itemsText(o),
      subtotal: o.subtotal,
      delivery: o.delivery_label || "",
      delivery_fee: o.delivery_fee,
      total: o.total,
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

  // check for new orders every minute while the dashboard is open
  setInterval(function () {
    if (currentUser && entered && data.loaded && !orderEd && document.visibilityState === "visible") loadOrders(true);
  }, ORDERS_REFRESH_MS);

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
      try { r = await (kind === "products" ? fetchProducts() : kind === "orders" ? fetchOrders() : withSignal(sb.from("site_settings").select("*"))); }
      catch (e) { r = { error: e }; }
      var rows = r.data || [];
      if (!r.error && kind === "orders") {
        // add the private notes to each order
        var notes = await fetchAllNotes();
        if (notes.error) r = { error: notes.error };
        else rows = rows.map(function (o) { var x = clone(o); x.admin_note = notes.map[o.id] || ""; return x; });
      }
      b.disabled = false; b.innerHTML = label;
      if (r.error) { toast(friendly(r.error, "the backup wasn't made"), "error"); return; }
      var name = "curvana-" + kind + "-" + today() + "." + fmt;
      if (fmt === "json") download(name, JSON.stringify(rows, null, 2) + "\n", "application/json");
      else download(name, toCsv(rows), "text/csv;charset=utf-8");
      toast("Downloaded " + name + " (" + (kind === "products" ? plural(rows.length, "product") : kind === "orders" ? plural(rows.length, "order") + ". It has customers’ personal details: keep it private" : "settings") + ").");
    });
  });

  /* ------------------------------------------------------------------
     Leaving the page, shortcuts, broken photos
     ------------------------------------------------------------------ */
  function discardEditors() {
    var jobs = [];
    if (productEd) { productEd.closed = true; jobs.push(discardUploads(productEd)); productEd = null; }
    if (settingsEd) { settingsEd.closed = true; jobs.push(discardUploads(settingsEd)); settingsEd = null; }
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
