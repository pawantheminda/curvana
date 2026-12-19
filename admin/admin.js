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
    $("[data-panel=products]").innerHTML = "";
    $("[data-panel=settings]").innerHTML = "";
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
  var activeTab = "products";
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
    t.addEventListener("click", function () { selectTab(t.getAttribute("data-tab"), false); });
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
    data.loaded = true;
    sortProducts();
    if (!productEd) renderProductList();
    if (!settingsEd || !settingsEd.dirty()) openSettings();
  }

  /* every storage photo used by the shop, except the ones in "skip" */
  function pathsInUse(skip) {
    skip = skip || {};
    var used = new Set();
    function add(ph) { var p = ph && storagePath(ph.src); if (p) used.add(p); }
    data.products.forEach(function (p) {
      if (p.id !== skip.productId) (p.photos || []).forEach(add);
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
        '<div class="field"><label for="p-search">Search</label><input id="p-search" type="search" placeholder="Name, colour…" data-list-q value="' + esc(listFilter.q) + '" autocomplete="off"></div>' +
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
      return [p.name, p.colour, p.slug, p.category].join(" ").toLowerCase().indexOf(q) >= 0;
    });
  }

  function rowHtml(p, i, total, canMove) {
    var first = p.photos && p.photos[0] ? photoUrl(p.photos[0].src) : "";
    var inStock = p.sizes || [];
    var chips = SIZES.map(function (s) {
      var on = inStock.indexOf(s) >= 0;
      return '<span class="size-chip' + (on ? "" : " size-chip--out") + '">' + s + (on ? "" : '<span class="visually-hidden"> sold out</span>') + "</span>";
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
        '<p class="prow__meta">' + esc(p.category) + (has(p.colour) ? " · " + esc(p.colour) : "") + " · " + esc(formatPrice(p.price)) +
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
    var id = uuid(), copied = [], photos = [];
    try {
      // copy the photo files too, so deleting one product never breaks the other
      for (var i = 0; i < (p.photos || []).length; i++) {
        var ph = p.photos[i], from = storagePath(ph.src);
        if (!from) { photos.push({ src: ph.src, alt: ph.alt || "" }); continue; }
        var to = "products/" + id + "/" + randomName();
        var c = await timeout(sb.storage.from(BUCKET).copy(from, to), REQUEST_TIMEOUT_MS);
        if (c.error) throw c.error;
        copied.push(to);
        photos.push({ src: to, alt: ph.alt || "" });
      }
      var row = {
        id: id,
        slug: uniqueSlug(p.slug + "-copy"),
        name: (p.name + " (copy)").slice(0, 120),
        category: p.category, colour: p.colour, price: p.price, sizes: p.sizes,
        description: p.description, fabric: p.fabric, care: p.care,
        model_height: p.model_height, model_size: p.model_size,
        measurements: p.measurements, is_new: p.is_new,
        position: nextPosition(), photos: photos,
        published: false
      };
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
    var own = (p.photos || []).map(function (ph) { return storagePath(ph.src); })
      .filter(function (x) { return x && !inUse.has(x); });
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
      is_new: false, photos: [], published: false
    };
  }

  function input(id, name, label, value, extra) {
    extra = extra || {};
    return '<div class="field">' +
      '<label for="' + id + '">' + label + (extra.required ? ' <span class="field__req" aria-hidden="true">*</span>' : "") + "</label>" +
      (extra.prefix ? '<div class="prefix-input"><span class="prefix-input__prefix">' + extra.prefix + "</span>" : "") +
      '<input id="' + id + '" name="' + name + '" type="' + (extra.type || "text") + '" value="' + esc(value) + '"' +
        (extra.required ? " required" : "") + (extra.max ? ' maxlength="' + extra.max + '"' : "") +
        (extra.inputmode ? ' inputmode="' + extra.inputmode + '"' : "") +
        (extra.placeholder ? ' placeholder="' + esc(extra.placeholder) + '"' : "") +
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
      sizes: (src.sizes || []).slice(), measurements: clone(src.measurements || []),
      slugTouched: !isNew, uploads: new Set(), closed: false, saving: false, snapshot: ""
    };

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
              input("pe-colour", "colour", "Colour", src.colour, { required: true, max: 60, placeholder: "e.g. Olive", hint: "Same style in two colours? Add it twice (Duplicate makes this quick)." }) +
            "</div>" +
            '<div class="grid-2">' +
              input("pe-price", "price", "Price (Rs.)", src.price == null ? "" : String(src.price), { inputmode: "numeric", max: 9, placeholder: "e.g. 4950", hint: "Numbers only. Leave empty to show “Price on request”." }) +
              "<div></div>" +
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
          section(2, "2 · Photos", "The first photo is the main one, shown on the shop page. Tall photos look best.",
            '<div data-ed-photos></div>') +
          section(3, "3 · Sizes &amp; measurements", "Switch a size off when it sells out. It shows crossed out on the website. All sizes off shows “Sold out”.",
            '<div class="size-toggles" role="group" aria-label="Sizes in stock" data-ed-sizes></div>' +
            '<div class="field"><span class="field__label">Garment measurements (inches)</span>' +
              '<p class="field__hint">Measure the clothing, not the body. Leave a box empty if you don’t know it yet.</p></div>' +
            '<div data-ed-measure></div>' +
            '<div><button class="btn btn--outline btn--sm" type="button" data-ed="madd">' + icon("i-plus") + "Add measurement</button></div>") +
          section(4, "4 · Fabric &amp; care", "Empty boxes show a polite “coming soon” note on the website.",
            textarea("pe-fabric", "fabric", "Fabric", src.fabric, "e.g. 100% linen, lightweight and breathable", 3) +
            textarea("pe-care", "care", "Care", src.care, "e.g. Machine wash cold, hang to dry", 3)) +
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
    ed.photos = new PhotoList({
      root: $("[data-ed-photos]", panel),
      items: src.photos || [],
      folder: function () { return "products/" + ed.id; },
      owner: ed, main: true,
      altPlaceholder: "e.g. " + (src.name || "The Wrap Midi") + " in " + (src.colour || "olive").toLowerCase() + ", back view",
      onChange: function () { refreshEditorState(); }
    });
    renderSizes();
    renderMeasurements();
    ed.snapshot = JSON.stringify(collectProduct());
    refreshEditorHead();
    refreshEditorState();
    window.scrollTo(0, 0);
    $("[data-ed-title]", panel).focus({ preventScroll: true });
  }

  function renderSizes() {
    var ed = productEd, box = $("[data-ed-sizes]");
    box.innerHTML = SIZES.map(function (s) {
      var on = ed.sizes.indexOf(s) >= 0;
      return '<label class="size-toggle' + (on ? "" : " is-out") + '">' +
        '<span><span class="size-toggle__size">' + s + '</span><span class="size-toggle__state">' + (on ? "In stock" : "Sold out") + "</span></span>" +
        '<span class="switch switch--bare"><input type="checkbox" data-size="' + s + '"' + (on ? " checked" : "") + ' aria-label="Size ' + s + ' in stock"></span>' +
      "</label>";
    }).join("");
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
    return {
      name: f.name.value.trim(),
      category: f.category.value,
      colour: f.colour.value.trim(),
      price: price === "" ? null : (/^\d+$/.test(price) ? Number(price) : f.price.value.trim()),
      description: f.description.value.trim(),
      published: f.published.checked,
      is_new: f.is_new.checked,
      slug: f.slug.value.trim(),
      photos: ed.photos.value(),
      sizes: SIZES.filter(function (s) { return ed.sizes.indexOf(s) >= 0; }),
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
  }

  function productDirty() {
    if (!productEd) return false;
    return productEd.photos.busy > 0 || JSON.stringify(collectProduct()) !== productEd.snapshot;
  }
  function isDirty() {
    return productDirty() || !!(settingsEd && settingsEd.dirty());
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
      el.textContent = ed.photos.busy ? "Photos are still uploading…" :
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
    var n = e.target.name;
    if (n === "slug") ed.slugTouched = true;
    if ((n === "name" || n === "colour") && !ed.slugTouched) {
      ed.form.slug.value = slugify(ed.form.name.value + (has(ed.form.colour.value) ? "-" + ed.form.colour.value : ""));
    }
    if (e.target.getAttribute("aria-invalid") === "true") clearFieldError(e.target);
    refreshEditorState();
  });
  productsPanel.addEventListener("change", function (e) {
    var ed = productEd;
    if (!ed || !ed.form) return;
    var s = e.target.getAttribute("data-size");
    if (s) {
      if (e.target.checked) { if (ed.sizes.indexOf(s) < 0) ed.sizes.push(s); }
      else ed.sizes = ed.sizes.filter(function (x) { return x !== s; });
      var lab = e.target.closest(".size-toggle");
      lab.classList.toggle("is-out", !e.target.checked);
      $(".size-toggle__state", lab).textContent = e.target.checked ? "In stock" : "Sold out";
    }
    refreshEditorState();
  });
  productsPanel.addEventListener("click", async function (e) {
    var ed = productEd;
    var b = e.target.closest("[data-ed]");
    if (!ed || !b) return;
    var act = b.getAttribute("data-ed");
    if (act === "back" || act === "cancel") { closeProduct(); return; }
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
    (ed.original && ed.original.photos || []).forEach(function (ph) { var p = storagePath(ph.src); if (p) keep.add(p); });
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
    if (!d.colour) bad.push([f.colour, "Type the colour, e.g. Olive."]);
    if (d.price !== null && typeof d.price !== "number") bad.push([f.price, "Numbers only, e.g. 4950. Leave it empty for “Price on request”."]);
    if (!d.slug) bad.push([f.slug, "Type a web address, e.g. wrap-midi."]);
    else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(d.slug)) bad.push([f.slug, "Use only lowercase letters, numbers and single dashes, e.g. wrap-midi-olive."]);
    else if (data.products.some(function (p) { return p.slug === d.slug && p.id !== ed.id; })) bad.push([f.slug, "Another product already uses this web address. Change it a little, e.g. add the colour."]);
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
    if (ed.photos.busy) { toast("Wait for the photos to finish uploading, then save.", "error"); return; }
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
    var gone = [];
    (before && before.photos || []).forEach(function (ph) { var p = storagePath(ph.src); if (p && !nowUsed.has(p)) gone.push(p); });
    ed.uploads.forEach(function (p) { if (!nowUsed.has(p)) gone.push(p); });
    ed.uploads.clear();
    removeFiles(gone);
    ed.original = clone(row);
    ed.isNew = false;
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
            input("st-email", "email", "Email address", s.email || "", { type: "email", max: 120, inputmode: "email", placeholder: "curvana.co@gmail.com" }) +
            input("st-instagram", "instagram", "Instagram username", s.instagram || "", { max: 60, placeholder: "curvana.co", hint: "Without the @." }) +
          "</div>") +
        section("s2", "Delivery &amp; exchanges", "Shown on the home page and on every product page. While a box is empty, the home page shows a reminder in [square brackets].",
          '<div class="grid-2">' +
            input("st-dtime", "delivery_time", "Delivery time", s.delivery_time || "", { max: 120, placeholder: "e.g. 2–4 working days" }) +
            input("st-dcharge", "delivery_charge", "Delivery charge", s.delivery_charge || "", { max: 120, placeholder: "e.g. Rs. 400" }) +
          "</div>" +
          textarea("st-exchange", "exchange_policy", "Exchange policy", s.exchange_policy || "", "e.g. Size exchanges within 7 days if unworn, with tags.", 4)) +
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
    ed.snapshot = JSON.stringify(collectSettings());
    refreshSettingsState();
  }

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
      try { r = await (kind === "products" ? fetchProducts() : withSignal(sb.from("site_settings").select("*"))); }
      catch (e) { r = { error: e }; }
      b.disabled = false; b.innerHTML = label;
      if (r.error) { toast(friendly(r.error, "the backup wasn't made"), "error"); return; }
      var rows = r.data || [];
      var name = "curvana-" + kind + "-" + today() + "." + fmt;
      if (fmt === "json") download(name, JSON.stringify(rows, null, 2) + "\n", "application/json");
      else download(name, toCsv(rows), "text/csv;charset=utf-8");
      toast("Downloaded " + name + " (" + (kind === "products" ? plural(rows.length, "product") : "settings") + ").");
    });
  });

  /* ------------------------------------------------------------------
     Leaving the page, shortcuts, broken photos
     ------------------------------------------------------------------ */
  function discardEditors() {
    var jobs = [];
    if (productEd) { productEd.closed = true; jobs.push(discardUploads(productEd)); productEd = null; }
    if (settingsEd) { settingsEd.closed = true; jobs.push(discardUploads(settingsEd)); settingsEd = null; }
    return Promise.all(jobs);
  }
  window.addEventListener("beforeunload", function (e) {
    if (currentUser && isDirty()) { e.preventDefault(); e.returnValue = ""; return ""; }
  });
  document.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      if (activeTab === "products" && productEd) { e.preventDefault(); saveProduct(); }
      else if (activeTab === "settings" && settingsEd) { e.preventDefault(); saveSettings(); }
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
