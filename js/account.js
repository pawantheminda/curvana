/* =====================================================================
   Curvana & Co — customer accounts and the wishlist.
   You don't need to edit this file.

   WISHLIST (always on)
     The heart on every product card and product page saves the piece.
     Signed out, or when customer accounts are switched off, the list is
     kept in this browser (localStorage). Signed in, it's kept in the
     database table "wishlists", and anything saved in the browser before
     signing in is added to the account.

   CUSTOMER ACCOUNTS (only when switched on)
     Admin dashboard → Site settings → Customer accounts. While it's off,
     the website shows no Sign in, My account or account wishlist anywhere.
     Shopping and ordering on WhatsApp never need an account.
     To try it while it's off, open any page with ?accounts=preview at the
     end of the address. Only that browser sees it, with a "Preview" bar.
     ?accounts=off ends the preview.

   SECURITY
     Only the publishable key is used (js/supabase-config.js). What a
     signed-in customer can read or change is decided by the database's
     own rules (supabase/01_schema.sql): their own profile and wishlist,
     nobody else's.

   app.js calls CurvanaAccount.start() once the products and settings have
   loaded. account.html, wishlist.html and the header use the rest.
   js/cart.js (the bag, checkout and My orders) uses client(), user() and
   profile() below.
   ===================================================================== */
(function () {
  "use strict";

  var CFG = window.CURVANA_SUPABASE || {};
  var WISHLIST_KEY = "curvana-wishlist";
  var PREVIEW_KEY = "curvana-accounts-preview";
  var AUTH_KEY = "curvana-auth";          // the same sign-in as the admin dashboard
  var REQUEST_TIMEOUT_MS = 20000;
  var MAX_WISHLIST = 100;
  var MIN_PASSWORD = 8;
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var COLOUR_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;     // a colour id, e.g. "ivory-stripe"
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  /* ---------- helpers ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function has(v) { return v !== undefined && v !== null && String(v).trim() !== ""; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function icon(name, cls) {
    return '<svg class="icon' + (cls ? " " + cls : "") + '" aria-hidden="true" focusable="false"><use href="#i-' + name + '"/></svg>';
  }
  function capital(s) { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); }
  function pageUrl(file) { return new URL(file, location.href).href; }
  /* this page's file name, e.g. "account.html". Cloudflare serves pages without
     ".html" (/account.html is sent on to /account), Live Server with it. */
  function pageFile() {
    var f = location.pathname.split("/").pop() || "index.html";
    return /\.html$/i.test(f) ? f : f + ".html";
  }

  /* localStorage can be switched off or full (private browsing, some phones). Never let that break the page. */
  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsDel(k) { try { window.localStorage.removeItem(k); } catch (e) { /* nothing to do */ } }

  /* a database request that gives up after REQUEST_TIMEOUT_MS */
  function limit(query) {
    if (query && typeof query.abortSignal === "function" && window.AbortSignal && AbortSignal.timeout) {
      return query.abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS));
    }
    return query;
  }
  function withTimeout(promise) {
    var t;
    return Promise.race([
      promise,
      new Promise(function (_, reject) {
        t = setTimeout(function () { var e = new Error("timeout"); e.name = "TimeoutError"; reject(e); }, REQUEST_TIMEOUT_MS);
      })
    ]).finally(function () { clearTimeout(t); });
  }

  /* ?accounts=preview / ?accounts=off: try customer accounts in this browser only */
  (function () {
    var q = null;
    try { q = new URLSearchParams(location.search).get("accounts"); } catch (e) { /* old browser */ }
    if (q === "preview") lsSet(PREVIEW_KEY, "1");
    if (q === "off") lsDel(PREVIEW_KEY);
  })();

  /* ---------- plain-English messages ---------- */
  function errText(err) {
    if (!err) return "";
    return String(err.message || err.error_description || err.msg || err.error || err.details || err.code || err);
  }
  function errCode(err) { return String((err && (err.code || err.error_code)) || ""); }
  function isNetwork(err) {
    var m = errText(err).toLowerCase();
    return (err && (err.name === "AbortError" || err.name === "TimeoutError")) || !navigator.onLine ||
      /failed to fetch|networkerror|load failed|network request failed|abort|timed? ?out/.test(m);
  }
  var OFFLINE = "We couldn't connect. Check your internet connection and try again.";

  function authMessage(err) {
    var m = errText(err).toLowerCase(), code = errCode(err), status = err && err.status;
    if (isNetwork(err)) return OFFLINE;
    if (code === "invalid_credentials" || /invalid login credentials/.test(m)) {
      return "That email and password don't match. Check them and try again, or reset your password.";
    }
    if (code === "email_not_confirmed" || /email not confirmed/.test(m)) {
      return "You haven't confirmed your email address yet. Click the link in the email we sent you, or send it again below.";
    }
    if (code === "user_already_exists" || code === "email_exists" || /already (been )?registered|already exists/.test(m)) {
      return "There's already an account with this email. Sign in instead, or reset your password if you've forgotten it.";
    }
    if (code === "email_address_not_authorized" || /not authorized/.test(m) && /email/.test(m)) {
      return "We can't send emails to this address yet: customer accounts are still being set up. Please try again later, or message us on WhatsApp.";
    }
    if (code === "email_address_invalid" || /email.*invalid|invalid.*email|unable to validate email/.test(m)) {
      return "That email address doesn't look right. Check it and try again.";
    }
    if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || status === 429 || /rate limit|too many/.test(m)) {
      return "Too many tries or emails in a short time. Please wait a few minutes and try again.";
    }
    if (code === "same_password" || /same.*password|different from the old/.test(m)) {
      return "Your new password must be different from your old one.";
    }
    if (code === "weak_password" || /password/.test(m) && /weak|at least|should be|characters|contain/.test(m)) {
      return "That password is too easy to guess. Use at least " + MIN_PASSWORD + " characters: a short sentence is easy to remember.";
    }
    if (code === "signup_disabled" || /signups? not allowed|signup.*disabled/.test(m)) {
      return "New accounts can't be created right now. You can still order on WhatsApp.";
    }
    if (code === "reauthentication_needed" || /reauthenticat/.test(m)) {
      return "For your security, please sign out, sign in again and then change your password.";
    }
    if (code === "session_not_found" || code === "bad_jwt" || /jwt|session.*(missing|expired|not found)|not authenticated/.test(m)) {
      return "Your sign-in has expired. Please sign in again.";
    }
    if (/redirect/.test(m)) {
      return "This page's address isn't on the website's list of allowed addresses yet. Please tell us on WhatsApp.";
    }
    return "Something went wrong (" + errText(err) + "). Please try again, or message us on WhatsApp.";
  }
  function dataMessage(err, doing) {
    if (isNetwork(err)) return doing + ": " + OFFLINE.charAt(0).toLowerCase() + OFFLINE.slice(1);
    var m = errText(err).toLowerCase();
    if (/jwt|token|session|not authenticated/.test(m) || errCode(err) === "PGRST301") return doing + ": your sign-in has expired. Please sign in again.";
    return doing + ": something went wrong (" + errText(err) + "). Please try again.";
  }

  /* ---------- short messages at the top of the screen ---------- */
  var toastBox = null;
  function toast(text, kind, link) {
    if (!toastBox) {
      toastBox = document.createElement("div");
      toastBox.className = "site-toasts";
      document.body.appendChild(toastBox);
    }
    var el = document.createElement("div");
    el.className = "site-toast" + (kind === "error" ? " site-toast--error" : "");
    el.setAttribute("role", kind === "error" ? "alert" : "status");
    var p = document.createElement("p");
    p.textContent = capital(text);
    el.appendChild(p);
    if (link) {
      var a = document.createElement("a");
      a.href = link.href;
      a.textContent = link.text;
      el.appendChild(a);
    }
    toastBox.appendChild(el);
    while (toastBox.children.length > 2) toastBox.firstChild.remove();
    setTimeout(function () { el.remove(); }, kind === "error" ? 9000 : 4500);
  }

  /* ==================================================================
     STATE
     ================================================================== */
  var sb = null;                 // the sign-in client; only made when accounts are on (or for an email link)
  var state = {
    started: false,
    switchOn: false,             // site_settings.customer_accounts
    preview: false,              // ?accounts=preview in this browser
    enabled: false,              // switchOn || preview
    authReady: false,            // we know whether someone is signed in
    user: null,
    profile: null,
    isAdmin: false,
    products: [],                // published products from app.js (each has .uuid)
    colours: false               // the wishlist table remembers a colour (supabase/05_colour_variants.sql)
  };
  var loadSeq = 0;
  var authListeners = [];
  function emitAuth() { authListeners.forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } }); }

  function firstName() {
    var full = (state.profile && state.profile.full_name) ||
      (state.user && state.user.user_metadata && state.user.user_metadata.full_name) || "";
    return String(full).trim().split(/\s+/)[0] || "";
  }

  /* ==================================================================
     WISHLIST
     ================================================================== */
  function readLocal() {
    var list;
    try { list = JSON.parse(lsGet(WISHLIST_KEY) || "[]"); } catch (e) { list = []; }
    if (!Array.isArray(list)) list = [];
    var seen = {}, out = [];
    localColours = {};
    list.forEach(function (x) {
      var id = x && typeof x === "object" ? x.id : x;
      if (typeof id !== "string" || !UUID.test(id) || seen[id]) return;
      seen[id] = true;
      out.push(id);
      if (x && typeof x === "object" && typeof x.c === "string" && COLOUR_ID.test(x.c)) localColours[id] = x.c;
    });
    return out.slice(0, MAX_WISHLIST);
  }
  /* the colour each piece was saved in (only when one was picked): product uuid → colour id */
  var localColours = {};
  var remoteColours = {};
  var local = readLocal();       // this browser's list, newest first
  var remote = null;             // the account's list once loaded (signed in only)
  var listListeners = [];
  var busy = {};
  var storageWarned = false;

  function writeLocal() {
    var list = local.slice(0, MAX_WISHLIST).map(function (id) { return localColours[id] ? { id: id, c: localColours[id] } : id; });
    if (lsSet(WISHLIST_KEY, JSON.stringify(list))) return;
    if (!storageWarned) {
      storageWarned = true;
      toast("Your browser isn't letting this website save your wishlist (private browsing?). It's kept until you close this page.", "error");
    }
  }
  function accountMode() { return state.enabled && !!state.user; }
  function ids() { return accountMode() ? (remote || []) : local; }
  function isSaved(id) { return ids().indexOf(id) > -1; }
  function savedColour(id) { return (accountMode() ? remoteColours[id] : localColours[id]) || ""; }
  function listLoading() { return accountMode() && remote === null; }

  function publishedIds() {
    var out = {};
    state.products.forEach(function (p) { if (p.uuid) out[p.uuid] = true; });
    return out;
  }
  function visibleCount() {
    if (!state.started) return ids().length;
    var pub = publishedIds();
    return ids().filter(function (id) { return pub[id]; }).length;
  }

  function changed() {
    $$("[data-heart]").forEach(function (b) { b.setAttribute("aria-pressed", String(isSaved(b.getAttribute("data-heart")))); });
    renderCount();
    listListeners.forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } });
  }

  function productName(id) {
    var p = state.products.filter(function (x) { return x.uuid === id; })[0];
    return p ? p.name : "This piece";
  }

  async function toggle(id, opts) {
    opts = opts || {};
    if (!UUID.test(String(id)) || busy[id]) return;
    var name = productName(id);
    var onWishlistPage = !!$("#wishlist");
    var link = onWishlistPage ? null : { href: "wishlist.html", text: "See my wishlist" };

    var colour = typeof opts.colour === "string" && COLOUR_ID.test(opts.colour) ? opts.colour : "";

    if (!accountMode()) {
      var add = local.indexOf(id) < 0;
      local = add ? [id].concat(local) : local.filter(function (x) { return x !== id; });
      if (add && colour) localColours[id] = colour; else delete localColours[id];
      writeLocal();
      changed();
      if (!opts.quiet) toast(add ? "Saved " + name + " to your wishlist." : "Removed " + name + " from your wishlist.", null, add ? link : null);
      return;
    }

    busy[id] = true;
    setBusy(id, true);
    var user = state.user;
    if (remote === null) await loadWishlist(user);
    if (remote === null || state.user !== user) {
      busy[id] = false; setBusy(id, false);
      if (state.user === user) toast("We couldn't reach your wishlist. Check your internet connection and try again.", "error");
      return;
    }
    var on = remote.indexOf(id) < 0, hadColour = remoteColours[id];
    remote = on ? [id].concat(remote) : remote.filter(function (x) { return x !== id; });
    if (on && colour) remoteColours[id] = colour; else delete remoteColours[id];
    changed();
    var row = { user_id: user.id, product_id: id };
    if (state.colours) row.colour_id = colour;
    var r;
    try {
      r = await limit(on
        ? sb.from("wishlists").insert(row)
        : sb.from("wishlists").delete().eq("user_id", user.id).eq("product_id", id));
    } catch (e) { r = { error: e }; }
    busy[id] = false;
    setBusy(id, false);
    if (state.user !== user || remote === null) return;
    if (r.error && !(on && errCode(r.error) === "23505")) {       // 23505: it was already saved, that's fine
      remote = on ? remote.filter(function (x) { return x !== id; }) : [id].concat(remote);
      if (on) delete remoteColours[id]; else if (hadColour) remoteColours[id] = hadColour;
      changed();
      toast(errCode(r.error) === "23503"
        ? "This piece is no longer available, so it can't be saved."
        : dataMessage(r.error, on ? "Not saved" : "Not removed"), "error");
      return;
    }
    if (!opts.quiet) toast(on ? "Saved " + name + " to your wishlist." : "Removed " + name + " from your wishlist.", null, on ? link : null);
  }
  function setBusy(id, on) {
    $$('[data-heart="' + id + '"]').forEach(function (b) { if (on) b.setAttribute("aria-busy", "true"); else b.removeAttribute("aria-busy"); });
  }

  function listQuery(user) {
    return sb.from("wishlists").select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(MAX_WISHLIST * 2);
  }
  async function loadWishlist(user) {
    var r;
    try { r = await limit(listQuery(user)); } catch (e) { r = { error: e }; }
    if (state.user !== user) return;
    if (!r.error) remote = remoteList(r.data);
  }
  function remoteList(rows) {
    remoteColours = {};
    return (rows || []).map(function (x) {
      if (typeof x.colour_id === "string" && x.colour_id) remoteColours[x.product_id] = x.colour_id;
      return x.product_id;
    });
  }

  /* after signing in: add what was saved in this browser to the account, then clear the browser's copy */
  async function mergeLocal(user, seq) {
    if (!local.length) return;
    var pub = publishedIds();
    var add = local.filter(function (id) { return pub[id] && remote.indexOf(id) < 0; });
    if (add.length) {
      var r;
      try {
        r = await limit(sb.from("wishlists").upsert(
          add.map(function (id) {
            var row = { user_id: user.id, product_id: id };
            if (state.colours) row.colour_id = localColours[id] || "";
            return row;
          }),
          { onConflict: "user_id,product_id", ignoreDuplicates: true }
        ));
      } catch (e) { r = { error: e }; }
      if (seq !== loadSeq) return;
      if (r.error) {
        toast("We couldn't add the pieces saved on this device to your account. They're still saved on this device.", "error");
        return;
      }
      remote = add.concat(remote);
      add.forEach(function (id) { if (localColours[id]) remoteColours[id] = localColours[id]; });
      toast(add.length === 1
        ? "We've added 1 piece you saved on this device to your wishlist."
        : "We've added " + add.length + " pieces you saved on this device to your wishlist.");
    }
    local = [];
    localColours = {};
    writeLocal();
  }

  /* another tab changed the browser's list */
  window.addEventListener("storage", function (e) {
    if (e.key === WISHLIST_KEY) { local = readLocal(); changed(); }
  });

  /* the heart buttons (cards, product page, wishlist page) */
  document.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("[data-heart]") : null;
    if (!b) return;
    e.preventDefault();
    // the product page's heart carries the colour being looked at
    toggle(b.getAttribute("data-heart"), { colour: b.getAttribute("data-heart-colour") || "" });
  });

  /* HTML for a heart. variant "button" = the big one on the product page */
  function heart(id, name, variant) {
    if (!UUID.test(String(id || ""))) return "";
    var pressed = String(isSaved(id));
    if (variant === "button") {
      return '<button type="button" class="btn btn--outline btn--lg wish-btn" data-heart="' + id + '" aria-pressed="' + pressed + '">' +
        icon("heart") + "Save to wishlist</button>";
    }
    return '<button type="button" class="heart" data-heart="' + id + '" aria-pressed="' + pressed + '" aria-label="Save ' + esc(name) + ' to wishlist">' +
      icon("heart") + "</button>";
  }

  /* ==================================================================
     HEADER: wishlist count, Sign in / name menu
     ================================================================== */
  function renderCount() {
    var n = visibleCount();
    $$("[data-wishlist-count]").forEach(function (el) { el.textContent = n > 99 ? "99+" : String(n); el.hidden = !n; });
    $$("[data-wishlist-link]").forEach(function (a) {
      a.setAttribute("aria-label", n ? "My wishlist, " + n + (n === 1 ? " piece" : " pieces") : "My wishlist");
    });
  }

  function signInHref() {
    // come back to this page after signing in
    // a category page (/shop/dresses) comes back through its old address, which Cloudflare sends on to it
    var cat = location.pathname.match(/^\/shop\/([a-z0-9-]+)\/?$/i);
    var here = cat ? "shop.html?" + (cat[1] === "new" ? "new=1" : "category=" + cat[1]) : pageFile() + location.search;
    if (/^account\.html/.test(here)) return "account.html";
    return "account.html" + (/^[a-z0-9-]+\.html(\?[\w=&%.-]*)?$/i.test(here) ? "?next=" + encodeURIComponent(here) : "");
  }

  function renderHeader() {
    renderCount();
    var slot = $("[data-account-slot]");
    if (!slot) return;
    if (!state.enabled || !state.authReady) { slot.hidden = true; slot.innerHTML = ""; return; }
    slot.hidden = false;
    var onAccount = pageFile() === "account.html";
    if (!state.user) {
      slot.innerHTML = '<a class="header-link header-link--signin" href="' + esc(signInHref()) + '"' + (onAccount ? ' aria-current="page"' : "") + ">" +
        icon("user") + "<span>Sign in</span></a>";
      return;
    }
    var name = firstName();
    // a short first name fits in the header; a long one (or none) shows "Account"
    var label = name && name.length <= 10 ? name : "Account";
    var open = $("[data-account-menu] [aria-expanded=true]", slot);
    slot.innerHTML =
      '<div class="account-menu" data-account-menu>' +
        '<button class="header-link" type="button" aria-expanded="false" aria-controls="account-menu-list" data-account-btn>' +
          icon("user") + '<span class="account-menu__name">' + esc(label) + "</span>" +
          '<span class="visually-hidden">: account menu</span>' + icon("chevron", "icon--chevron") +
        "</button>" +
        '<ul class="account-menu__list" id="account-menu-list" hidden>' +
          '<li><a href="wishlist.html">My wishlist</a></li>' +
          '<li><a href="account.html#orders">My orders</a></li>' +
          '<li><a href="account.html">My account</a></li>' +
          (state.isAdmin ? '<li><a href="admin/">Admin dashboard</a></li>' : "") +
          '<li class="account-menu__sep"><button type="button" data-signout>Sign out</button></li>' +
        "</ul>" +
      "</div>";
    if (open) setMenu(true, false);
  }

  function menuParts() {
    var root = $("[data-account-menu]");
    return root ? { root: root, btn: $("[data-account-btn]", root), list: $(".account-menu__list", root) } : null;
  }
  function setMenu(open, focusFirst) {
    var m = menuParts();
    if (!m) return;
    m.btn.setAttribute("aria-expanded", String(open));
    m.list.hidden = !open;
    if (open && focusFirst) { var first = $("a, button", m.list); if (first) first.focus(); }
  }
  document.addEventListener("click", function (e) {
    var m = menuParts();
    if (!m) return;
    if (e.target.closest("[data-account-btn]")) {
      setMenu(m.btn.getAttribute("aria-expanded") !== "true", false);
      return;
    }
    if (e.target.closest("[data-signout]")) { setMenu(false); signOut(); return; }
    if (!m.root.contains(e.target)) setMenu(false);
  });
  document.addEventListener("keydown", function (e) {
    var m = menuParts();
    if (!m) return;
    if (e.key === "Escape" && m.btn.getAttribute("aria-expanded") === "true") { setMenu(false); m.btn.focus(); }
    if (e.key === "ArrowDown" && document.activeElement === m.btn) { e.preventDefault(); setMenu(true, true); }
  });
  document.addEventListener("focusin", function (e) {
    var m = menuParts();
    if (m && m.btn.getAttribute("aria-expanded") === "true" && !m.root.contains(e.target)) setMenu(false);
  });

  function renderPreviewBar() {
    if (!state.preview || state.switchOn || $(".preview-bar")) return;
    var header = $("[data-header]");
    if (!header) return;
    var bar = document.createElement("div");
    bar.className = "preview-bar";
    bar.innerHTML = '<div class="container"><span><strong>Preview:</strong> customer accounts are switched off for everyone else. Only this browser shows them.</span>' +
      '<a href="' + esc(location.pathname + "?accounts=off") + '">End the preview</a></div>';
    header.insertAdjacentElement("afterend", bar);
  }

  /* ==================================================================
     SIGN IN STATE
     ================================================================== */
  var emailLink = parseEmailLink();     // read before the sign-in client tidies the address
  var recovery = emailLink.type === "recovery";

  function parseEmailLink() {
    var h = location.hash.replace(/^#/, ""), out = {};
    if (!/(^|&)(access_token|error|error_code|type)=/.test(h)) return out;
    h.split("&").forEach(function (kv) {
      var i = kv.indexOf("=");
      if (i > 0) { try { out[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, " ")); } catch (e) { /* ignore */ } }
    });
    out.any = true;
    out.failed = !!(out.error || out.error_code);
    return out;
  }
  function clearHash() {
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  }

  function createClient() {
    if (sb) return sb;
    var lib = window.supabase;
    if (!lib || typeof lib.createClient !== "function" || !has(CFG.url) || !has(CFG.publishableKey)) return null;
    sb = lib.createClient(CFG.url, CFG.publishableKey, {
      auth: {
        persistSession: true,          // stay signed in on this device
        autoRefreshToken: true,
        detectSessionInUrl: true,      // the links in "confirm your email" and "reset your password" emails
        flowType: "implicit",          // so those links work on any device, not only the one that asked for them
        storageKey: AUTH_KEY
      }
    });
    sb.auth.onAuthStateChange(function (event, session) {
      // run outside the auth library's own lock (calling it from inside can freeze)
      setTimeout(function () { onAuth(event, session); }, 0);
    });
    return sb;
  }

  function onAuth(event, session) {
    var user = session ? session.user : null;
    if (event === "INITIAL_SESSION") {
      state.authReady = true;
      setUser(user);
      page.ready();
      return;
    }
    if (event === "PASSWORD_RECOVERY") {
      recovery = true;
      setUser(user);
      page.route();
      return;
    }
    if (event === "SIGNED_IN") { setUser(user); page.signedIn(); return; }
    if (event === "SIGNED_OUT") { setUser(null); page.route(); return; }
    if ((event === "USER_UPDATED" || event === "TOKEN_REFRESHED") && user && state.user && user.id === state.user.id) state.user = user;
  }

  function setUser(user) {
    var same = state.user && user && state.user.id === user.id;
    if (same) { state.user = user; return; }
    loadSeq++;
    state.user = user;
    state.profile = null;
    state.isAdmin = false;
    remote = null;
    renderHeader();
    changed();
    emitAuth();
    if (user && state.enabled) loadAccount(user);
  }

  async function loadAccount(user) {
    var seq = loadSeq, res;
    try {
      res = await Promise.all([
        limit(sb.from("profiles").select("full_name, phone, address").eq("id", user.id).maybeSingle()),
        limit(sb.rpc("is_admin")),
        limit(listQuery(user))
      ]);
    } catch (e) { res = [{ error: e }, { error: e }, { error: e }]; }
    if (seq !== loadSeq) return;
    state.profile = res[0].data || null;
    state.isAdmin = res[1].data === true;
    if (!res[2].error) {
      remote = remoteList(res[2].data);
      await mergeLocal(user, seq);
      if (seq !== loadSeq) return;
    } else {
      toast("We couldn't load your wishlist. Check your internet connection, then reload the page.", "error");
    }
    renderHeader();
    changed();
    emitAuth();
  }

  async function signOut() {
    if (!sb) return;
    try { await withTimeout(sb.auth.signOut({ scope: "local" })); } catch (e) { /* still signed out on this device */ }
    if (state.user) setUser(null);
    page.route();
    toast("You're signed out.");
  }

  /* ==================================================================
     START (called by app.js once the products and settings have loaded)
     ================================================================== */
  function start(o) {
    o = o || {};
    if (state.started) return;
    state.started = true;
    state.products = o.products || [];
    state.colours = o.colours === true;
    state.switchOn = !!(o.settings && o.settings.customer_accounts === true);
    state.preview = lsGet(PREVIEW_KEY) === "1";
    state.enabled = state.switchOn || state.preview;
    renderPreviewBar();

    // the account page also handles email links while accounts are off,
    // e.g. a team member testing on another device, or someone resetting a password
    var needClient = state.enabled || (page.isAccount && emailLink.any);
    if (needClient && createClient()) {
      renderHeader();          // stays hidden until we know whether someone is signed in
    } else {
      state.authReady = true;
      renderHeader();
      page.ready();
    }
    changed();
  }

  function loadFailed() {
    page.failed();
  }

  /* ==================================================================
     ACCOUNT PAGE (account.html)
     ================================================================== */
  var page = {
    isAccount: !!document.querySelector("[data-account-page]"),
    ready: function () {}, route: function () {}, signedIn: function () {}, failed: function () {}
  };

  if (page.isAccount) (function () {
    var root = $("[data-account-page]");
    var view = "loading";
    var justConfirmed = !emailLink.failed && emailLink.type === "signup";
    var deleted = false;
    var signingIn = false;          // signed in with the form just now (so we can go back to "next")
    var pendingEmail = "";          // for "send the confirmation email again"
    var profileSnapshot = "";

    function show(name, focus) {
      view = name;
      $$("[data-view]", root).forEach(function (v) { v.hidden = v.getAttribute("data-view") !== name; });
      if (focus !== false) {
        var t = $('[data-view="' + name + '"] .page__title', root);
        if (t) t.focus({ preventScroll: true });
        window.scrollTo(0, 0);
      }
      document.title = ({
        signin: "Sign in", signup: "Create an account", forgot: "Reset your password", sent: "Check your email",
        newpass: "Choose a new password", account: "My account", deleted: "Account deleted", off: "My account", error: "My account"
      }[name] || "My account") + " — Curvana & Co";
    }
    function msg(form, text, ok, html) {
      var m = $("[data-msg]", form);
      if (!m) return;
      if (html) m.innerHTML = text; else m.textContent = text || "";
      m.classList.toggle("is-ok", !!ok);
      m.setAttribute("role", ok ? "status" : "alert");
    }
    function busyBtn(btn, text) {
      var old = btn.textContent;
      btn.disabled = true;
      btn.textContent = text;
      return function () { btn.disabled = false; btn.textContent = old; };
    }
    function fieldError(input, text) {
      var e = document.getElementById(input.id + "-err");
      if (text) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
      if (e) e.textContent = text || "";
    }
    function clearErrors(form) { $$("[aria-invalid]", form).forEach(function (i) { fieldError(i, ""); }); }
    function formEl(name) { return $('[data-form="' + name + '"]', root); }

    function safeNext() {
      var n = null;
      try { n = new URLSearchParams(location.search).get("next"); } catch (e) { /* ignore */ }
      return n && /^[a-z0-9-]+\.html(\?[\w=&%.-]*)?$/i.test(n) && !/^account\.html/i.test(n) ? n : null;
    }

    page.ready = function () {
      if (emailLink.any) clearHash();
      if (state.user && emailLink.any && !emailLink.failed && !recovery && !state.enabled) {
        // confirmed their email while accounts are still off
        showOff("Thank you, your email address is confirmed. Customer accounts aren't open yet. We'll let you know when they are.");
        return;
      }
      if (emailLink.failed && !state.enabled) {
        showOff("That link has expired or has already been used.");
        return;
      }
      route();
      if (emailLink.failed && view === "signin") {
        msg(formEl("signin"), "That link has expired or has already been used. If you've already confirmed your email, just sign in. If you were resetting your password, use “Forgot your password?” to get a new link.");
      }
    };
    page.failed = function () {
      $("[data-error-text]", root).textContent = "The page couldn't load. Check your internet connection and try again.";
      show("error");
    };
    page.signedIn = function () {
      if (signingIn) {
        signingIn = false;
        var next = safeNext();
        if (next) { location.href = next; return; }
      }
      // Supabase also says "signed in" just after opening an email link: the page is already showing the right thing
      if (!state.authReady) return;
      if (recovery) { if (view !== "newpass") route(); return; }
      if (!state.enabled) return;
      if (view !== "account") route();
    };
    page.route = route;

    function route() {
      if (!state.authReady) { show("loading", false); return; }
      if (deleted) { show("deleted"); return; }
      if (recovery && state.user) { showNewPass(); return; }
      if (!state.enabled) { showOff(); return; }
      if (state.user) { showAccount(); return; }
      var h = location.hash.replace(/^#/, "");
      if (view === "sent" && !h) return;
      show(h === "signup" ? "signup" : h === "forgot" ? "forgot" : "signin", view !== "loading");
    }
    window.addEventListener("hashchange", function () {
      if (state.user && view === "account" && location.hash === "#orders") { scrollToOrders(); return; }
      if (!state.user && state.enabled && !recovery && !deleted) {
        route();
        $$("[data-form]", root).forEach(function (f) { msg(f, ""); });
      }
    });

    function showOff(text) {
      var p = $("[data-off-msg]", root);
      p.textContent = text || "";
      p.hidden = !text;
      show("off");
    }
    function showNewPass() {
      var f = formEl("newpass");
      $("[data-user-email-input]", f).value = (state.user && state.user.email) || "";
      show("newpass");
    }

    /* ---------- My account ---------- */
    function showAccount() {
      var user = state.user;
      $$("[data-account-email]", root).forEach(function (el) { el.textContent = user.email || ""; });
      $$("[data-user-email-input]", root).forEach(function (el) { el.value = user.email || ""; });
      var name = firstName();
      $("[data-account-hello]", root).textContent = name ? "Hello, " + name + "." : "My account.";
      $("[data-admin-link]", root).hidden = !state.isAdmin;
      var banner = $("[data-confirmed]", root);
      banner.hidden = !justConfirmed;
      justConfirmed = false;
      fillProfile();
      if (view !== "account") show("account");
      if (location.hash === "#orders") scrollToOrders();
      else if (location.hash) clearHash();
    }
    function scrollToOrders() {
      var sec = document.getElementById("orders");
      if (!sec) return;
      sec.scrollIntoView();
      var t = $(".acct-section__title", sec);
      if (t) t.focus({ preventScroll: true });
    }
    function profileValues() {
      var f = formEl("profile");
      return JSON.stringify([f.full_name.value.trim(), f.phone.value.trim(), f.address.value.trim()]);
    }
    function fillProfile() {
      var f = formEl("profile");
      if (profileSnapshot && profileValues() !== profileSnapshot) return;   // don't overwrite typing
      var p = state.profile || {};
      var meta = (state.user && state.user.user_metadata) || {};
      f.full_name.value = p.full_name || meta.full_name || "";
      f.phone.value = p.phone || "";
      f.address.value = p.address || "";
      profileSnapshot = profileValues();
    }
    authListeners.push(function () {
      if (!state.user) {
        // signed out (here or in another tab): don't leave their details on the screen
        $$("[data-form]", root).forEach(function (f) { if (f.getAttribute("data-form") !== "signin") f.reset(); });
        profileSnapshot = "";
        return;
      }
      if (view === "account") {
        $("[data-admin-link]", root).hidden = !state.isAdmin;
        var name = firstName();
        $("[data-account-hello]", root).textContent = name ? "Hello, " + name + "." : "My account.";
        fillProfile();
      }
    });
    window.addEventListener("beforeunload", function (e) {
      if (view === "account" && profileSnapshot && profileValues() !== profileSnapshot) { e.preventDefault(); e.returnValue = ""; }
    });

    /* Show / Hide password */
    root.addEventListener("click", function (e) {
      var t = e.target.closest("[data-pw-toggle]");
      if (!t) return;
      var input = document.getElementById(t.getAttribute("aria-controls"));
      var showIt = input.type === "password";
      input.type = showIt ? "text" : "password";
      t.textContent = showIt ? "Hide" : "Show";
      t.setAttribute("aria-label", showIt ? "Hide password" : "Show password");
    });
    root.addEventListener("input", function (e) {
      if (e.target.getAttribute("aria-invalid") === "true") fieldError(e.target, "");
    });

    function noClient(form) {
      if (sb) return false;
      msg(form, "This page didn't load properly. Reload it and try again.");
      return true;
    }

    /* ---------- Sign in ---------- */
    formEl("signin").addEventListener("submit", async function (e) {
      e.preventDefault();
      var f = e.currentTarget, email = f.email.value.trim(), password = f.password.value;
      clearErrors(f); msg(f, ""); $("[data-resend]", f).hidden = true;
      if (!EMAIL.test(email)) { fieldError(f.email, "Type the email address you signed up with."); f.email.focus(); return; }
      if (!password) { fieldError(f.password, "Type your password."); f.password.focus(); return; }
      if (noClient(f)) return;
      var done = busyBtn($("button[type=submit]", f), "Signing in…");
      var r;
      signingIn = true;
      try { r = await withTimeout(sb.auth.signInWithPassword({ email: email, password: password })); }
      catch (err) { r = { error: err }; }
      done();
      if (r.error) {
        signingIn = false;
        msg(f, authMessage(r.error));
        if (errCode(r.error) === "email_not_confirmed" || /not confirmed/i.test(errText(r.error))) {
          pendingEmail = email;
          $("[data-resend]", f).hidden = false;
        } else {
          f.password.select();
        }
        return;
      }
      f.password.value = "";
      // the SIGNED_IN event shows My account (or goes back to the page in ?next=)
    });

    /* "Send the confirmation email again" (sign-in form and the "check your email" page) */
    async function resend(btn, form) {
      if (!pendingEmail || !sb) return;
      var done = busyBtn(btn, "Sending…"), r;
      try { r = await withTimeout(sb.auth.resend({ type: "signup", email: pendingEmail, options: { emailRedirectTo: pageUrl("account.html") } })); }
      catch (err) { r = { error: err }; }
      done();
      if (r.error) { msg(form, authMessage(r.error)); return; }
      msg(form, "We've sent the link again to " + pendingEmail + ". It can take a few minutes. Check your spam folder too.", true);
    }
    root.addEventListener("click", function (e) {
      var b = e.target.closest("[data-resend]");
      if (b) resend(b, b.closest("form") || $("[data-view=sent]", root));
    });

    /* ---------- Create account ---------- */
    formEl("signup").addEventListener("submit", async function (e) {
      e.preventDefault();
      var f = e.currentTarget;
      var name = f.full_name.value.trim().replace(/\s+/g, " "), email = f.email.value.trim(), password = f.password.value;
      clearErrors(f); msg(f, "");
      var bad = [];
      if (!name) bad.push([f.full_name, "Type your name."]);
      else if (name.length > 120) bad.push([f.full_name, "That's a bit long. Use at most 120 characters."]);
      if (!EMAIL.test(email)) bad.push([f.email, "Type your email address, e.g. name@gmail.com."]);
      if (password.length < MIN_PASSWORD) bad.push([f.password, "Use at least " + MIN_PASSWORD + " characters."]);
      if (bad.length) { bad.forEach(function (x) { fieldError(x[0], x[1]); }); bad[0][0].focus(); return; }
      if (noClient(f)) return;
      var done = busyBtn($("button[type=submit]", f), "Creating your account…");
      var r;
      try {
        r = await withTimeout(sb.auth.signUp({
          email: email, password: password,
          options: { data: { full_name: name }, emailRedirectTo: pageUrl("account.html") }
        }));
      } catch (err) { r = { error: err }; }
      done();
      if (r.error) {
        var code = errCode(r.error);
        msg(f, authMessage(r.error));
        if (code === "weak_password") f.password.focus();
        return;
      }
      var d = r.data || {};
      // an address that's already registered comes back with no identities (Supabase doesn't say so directly)
      if (d.user && Array.isArray(d.user.identities) && d.user.identities.length === 0) {
        msg(f, 'There\'s already an account with this email. <a href="#signin">Sign in</a> instead, or <a href="#forgot">reset your password</a> if you\'ve forgotten it.', false, true);
        return;
      }
      f.password.value = "";
      if (d.session) return;            // email confirmation is off in Supabase: signed in straight away
      pendingEmail = email;
      f.reset();
      $("[data-sent-title]", root).textContent = "Check your email.";
      $("[data-sent-text]", root).textContent = "We've sent a link to " + email + ". Click it to confirm your email address and finish creating your account. It can take a few minutes, so check your spam folder too. The link works once.";
      $("[data-view=sent] [data-resend]", root).hidden = false;
      msg($("[data-view=sent]", root), "");
      history.replaceState(null, "", location.pathname + location.search);
      show("sent");
    });

    /* ---------- Forgot password ---------- */
    formEl("forgot").addEventListener("submit", async function (e) {
      e.preventDefault();
      var f = e.currentTarget, email = f.email.value.trim();
      clearErrors(f); msg(f, "");
      if (!EMAIL.test(email)) { fieldError(f.email, "Type the email address you signed up with."); f.email.focus(); return; }
      if (noClient(f)) return;
      var done = busyBtn($("button[type=submit]", f), "Sending…"), r;
      try { r = await withTimeout(sb.auth.resetPasswordForEmail(email, { redirectTo: pageUrl("account.html") })); }
      catch (err) { r = { error: err }; }
      done();
      if (r.error) { msg(f, authMessage(r.error)); return; }
      pendingEmail = "";
      f.reset();
      $("[data-sent-title]", root).textContent = "Check your email.";
      $("[data-sent-text]", root).textContent = "If there's an account for " + email + ", we've sent it a link to choose a new password. It can take a few minutes, so check your spam folder too. The link works once, for 1 hour.";
      $("[data-view=sent] [data-resend]", root).hidden = true;
      msg($("[data-view=sent]", root), "");
      history.replaceState(null, "", location.pathname + location.search);
      show("sent");
    });

    /* ---------- New password (from the reset email) ---------- */
    formEl("newpass").addEventListener("submit", async function (e) {
      e.preventDefault();
      var f = e.currentTarget, p1 = f.password.value, p2 = f.password2.value;
      clearErrors(f); msg(f, "");
      if (p1.length < MIN_PASSWORD) { fieldError(f.password, "Use at least " + MIN_PASSWORD + " characters."); f.password.focus(); return; }
      if (p1 !== p2) { fieldError(f.password2, "The two passwords aren't the same."); f.password2.focus(); return; }
      if (noClient(f)) return;
      var done = busyBtn($("button[type=submit]", f), "Saving…"), r;
      try { r = await withTimeout(sb.auth.updateUser({ password: p1 })); } catch (err) { r = { error: err }; }
      done();
      if (r.error) { msg(f, authMessage(r.error)); return; }
      f.reset();
      recovery = false;
      if (state.enabled) {
        route();
        toast("Your new password is saved. You're signed in.");
      } else {
        showOff("Your new password is saved.");
      }
    });

    /* ---------- My account: details ---------- */
    formEl("profile").addEventListener("submit", async function (e) {
      e.preventDefault();
      var f = e.currentTarget, user = state.user;
      if (!user) return;
      var d = {
        full_name: f.full_name.value.trim().replace(/\s+/g, " "),
        phone: f.phone.value.trim(),
        address: f.address.value.trim()
      };
      clearErrors(f); msg(f, "");
      var bad = [];
      if (!d.full_name) bad.push([f.full_name, "Type your name."]);
      else if (d.full_name.length > 120) bad.push([f.full_name, "Use at most 120 characters."]);
      var digits = d.phone.replace(/\D/g, "");
      if (d.phone && (!/^[+\d\s()-]+$/.test(d.phone) || digits.length < 9 || digits.length > 15 || d.phone.length > 30)) {
        bad.push([f.phone, "Type a phone number, e.g. 077 123 4567."]);
      }
      if (d.address.length > 500) bad.push([f.address, "Use at most 500 characters."]);
      if (bad.length) { bad.forEach(function (x) { fieldError(x[0], x[1]); }); bad[0][0].focus(); return; }
      var done = busyBtn($("button[type=submit]", f), "Saving…"), r;
      try {
        r = await limit(sb.from("profiles")
          .update({ full_name: d.full_name, phone: d.phone || null, address: d.address || null })
          .eq("id", user.id)
          .select("full_name, phone, address"));
      } catch (err) { r = { error: err }; }
      done();
      if (state.user !== user) return;
      if (r.error) { msg(f, capital(dataMessage(r.error, "not saved"))); return; }
      if (!r.data || !r.data.length) {
        msg(f, "Not saved: we couldn't find your details. Please sign out and in again. If it keeps happening, message us on WhatsApp.");
        return;
      }
      state.profile = r.data[0];
      profileSnapshot = "";
      fillProfile();
      renderHeader();
      $("[data-account-hello]", root).textContent = firstName() ? "Hello, " + firstName() + "." : "My account.";
      msg(f, "Saved.", true);
    });

    /* ---------- My account: change password ---------- */
    formEl("password").addEventListener("submit", async function (e) {
      e.preventDefault();
      var f = e.currentTarget, user = state.user;
      if (!user) return;
      var cur = f.current.value, p1 = f.password.value, p2 = f.password2.value;
      clearErrors(f); msg(f, "");
      if (!cur) { fieldError(f.current, "Type your current password."); f.current.focus(); return; }
      if (p1.length < MIN_PASSWORD) { fieldError(f.password, "Use at least " + MIN_PASSWORD + " characters."); f.password.focus(); return; }
      if (p1 === cur) { fieldError(f.password, "Your new password must be different from your current one."); f.password.focus(); return; }
      if (p1 !== p2) { fieldError(f.password2, "The two new passwords aren't the same."); f.password2.focus(); return; }
      var done = busyBtn($("button[type=submit]", f), "Changing…"), r;
      try {
        // check the current password first, so someone using an unlocked phone can't change it
        r = await withTimeout(sb.auth.signInWithPassword({ email: user.email, password: cur }));
        if (r.error) {
          done();
          if (errCode(r.error) === "invalid_credentials" || /invalid login/i.test(errText(r.error))) {
            fieldError(f.current, "That isn't your current password.");
            f.current.focus();
          } else msg(f, authMessage(r.error));
          return;
        }
        r = await withTimeout(sb.auth.updateUser({ password: p1 }));
      } catch (err) { r = { error: err }; }
      done();
      if (r.error) { msg(f, authMessage(r.error)); return; }
      f.reset();
      msg(f, "Your password has been changed.", true);
    });

    /* ---------- My account: delete ---------- */
    root.addEventListener("click", function (e) {
      if (e.target.closest("[data-delete-open]")) {
        var box = $("[data-delete-box]", root);
        box.hidden = false;
        e.target.closest("[data-delete-open]").hidden = true;
        formEl("delete").password.focus();
      }
      if (e.target.closest("[data-delete-cancel]")) {
        var f = formEl("delete");
        f.reset(); clearErrors(f); msg(f, "");
        $("[data-delete-box]", root).hidden = true;
        var open = $("[data-delete-open]", root);
        open.hidden = false;
        open.focus();
      }
      if (e.target.closest("[data-signout-page]")) signOut();
    });
    formEl("delete").addEventListener("submit", async function (e) {
      e.preventDefault();
      var f = e.currentTarget, user = state.user;
      if (!user) return;
      clearErrors(f); msg(f, "");
      if (!f.password.value) { fieldError(f.password, "Type your password to confirm."); f.password.focus(); return; }
      var done = busyBtn($("button[type=submit]", f), "Deleting…"), r;
      try {
        r = await withTimeout(sb.auth.signInWithPassword({ email: user.email, password: f.password.value }));
        if (r.error) {
          done();
          if (errCode(r.error) === "invalid_credentials" || /invalid login/i.test(errText(r.error))) {
            fieldError(f.password, "That isn't your password.");
            f.password.focus();
          } else msg(f, authMessage(r.error));
          return;
        }
        r = await limit(sb.rpc("delete_my_account"));
      } catch (err) { r = { error: err }; }
      if (r.error) {
        done();
        var m = errText(r.error);
        if (errCode(r.error) === "42501" && /admin/i.test(m)) {
          msg(f, "Admin accounts can't be deleted here. Ask Pawan to remove you as an admin first.");
        } else if (errCode(r.error) === "PGRST202" || /could not find the function/i.test(m)) {
          msg(f, "Deleting accounts isn't set up on the website yet. Email hello@curvanaco.lk and we'll delete your account for you.");
        } else {
          msg(f, capital(dataMessage(r.error, "not deleted")));
        }
        return;
      }
      deleted = true;
      local = []; writeLocal();
      try { await withTimeout(sb.auth.signOut({ scope: "local" })); } catch (err) { /* the account is gone anyway */ }
      done();
      f.reset();
      if (state.user) setUser(null);
      profileSnapshot = "";
      show("deleted");
    });
  })();

  /* ==================================================================
     PUBLIC
     ================================================================== */
  window.CurvanaAccount = {
    start: start,
    loadFailed: loadFailed,
    heart: heart,
    toast: toast,
    signOut: signOut,
    /* the sign-in connection (null while customer accounts are off), the signed-in
       person (null if nobody, or accounts are off) and their saved details */
    client: function () { return sb; },
    user: function () { return accountMode() ? state.user : null; },
    profile: function () { return accountMode() ? state.profile : null; },
    onAuthChange: function (fn) { authListeners.push(fn); },
    status: function () {
      return {
        enabled: state.enabled,
        authReady: state.authReady,
        signedIn: accountMode(),
        firstName: firstName()
      };
    },
    wishlist: {
      ids: function () { return ids().slice(); },
      has: isSaved,
      colourOf: savedColour,
      toggle: toggle,
      loading: listLoading,
      onChange: function (fn) { listListeners.push(fn); }
    }
  };

  renderCount();
})();
