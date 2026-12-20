/* =====================================================================
   Curvana & Co — site code.
   You don't need to edit this file. Products, photos, prices, sizes and
   the site text live in the Supabase database (tables "products" and
   "site_settings"). The connection details are in js/supabase-config.js.

   index.html   → home page: categories, featured carousel, shop tabs,
                  size guide, delivery, story and Instagram are filled in
                  from the database.
   product.html → one page for every product (product.html?id=<slug>).
   wishlist.html → the pieces saved with the heart (see js/account.js).
   bag.html, checkout.html, order.html → the bag, checkout and order
                  confirmation (see js/cart.js).
   account.html, privacy.html → only the header, footer and contact
                  details come from here; js/account.js does the rest.

   While the data loads, the pages show grey placeholder shapes. If the
   database can't be reached, they show a short message with a WhatsApp
   button, so customers can still order.
   ===================================================================== */
(function () {
  "use strict";

  document.documentElement.classList.add("js");

  /* filled in by loadData() from the database */
  var SITE = {}, SHOP = {}, PRODUCTS = [], SIZE_GUIDE = [], SETTINGS_ROW = {};

  /* wishlist and customer accounts (js/account.js); the shop still works without it */
  var ACC = window.CurvanaAccount || null;
  /* the bag and checkout (js/cart.js) */
  var CART = window.CurvanaCart || null;
  function heart(p, variant) { return ACC && p.uuid ? ACC.heart(p.uuid, p.name, variant) : ""; }

  var CFG = window.CURVANA_SUPABASE || {};
  /* give up and show the "couldn't load" message after this long */
  var LOAD_TIMEOUT_MS = 15000;

  var ALL_SIZES = ["L", "XL", "2XL", "3XL", "4XL"];
  /* the order categories are listed in; a new category (added to the list
     in the database, see README) still shows, after these */
  var CATEGORY_ORDER = ["Dresses", "Shirts", "Tops", "Co-ords"];
  var TONES = ["var(--surface-photo-1)", "var(--surface-photo-2)", "var(--surface-photo-3)", "var(--surface-photo-4)"];
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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
  function fmtPrice(p) {
    if (!has(p)) return "Price on request";
    var n = Number(String(p).replace(/[^\d.]/g, ""));
    return isNaN(n) || n === 0 ? String(p) : "Rs. " + n.toLocaleString("en-LK");
  }
  function waLink(text) { return "https://wa.me/" + SHOP.whatsapp + "?text=" + encodeURIComponent(text); }
  /* a product's link; with a colour when the product has more than one */
  function productUrl(p, colourId) {
    return "product.html?id=" + encodeURIComponent(p.id) +
      (has(colourId) && p.colours && p.colours.length > 1 ? "&colour=" + encodeURIComponent(colourId) : "");
  }
  /* always in L → 4XL order, whatever order the sizes were ticked in.
     p.sizes = sizes in stock in ANY colour. */
  function inStock(p) { return ALL_SIZES.filter(function (s) { return (p.sizes || []).indexOf(s) > -1; }); }

  /* ---------- colours ---------- */
  /* "Ivory stripe" → "ivory-stripe": the same rule as the database (colour_slug) */
  function colourSlug(s) {
    var v = String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
    return v || "main";
  }
  /* one colour of a product by its id; "" or nothing = the first (main) colour; null if it's gone */
  function colourOf(p, id) {
    var cs = (p && p.colours) || [];
    if (!has(id)) return cs[0] || null;
    for (var i = 0; i < cs.length; i++) if (cs[i].id === id) return cs[i];
    return null;
  }
  /* the sizes in stock in one colour, L → 4XL */
  function colourSizes(c) { return ALL_SIZES.filter(function (s) { return ((c && c.sizes) || []).indexOf(s) > -1; }); }
  /* a small round colour dot (decorative: the colour's name is always written nearby) */
  function swatchDot(c, cls) {
    return '<span class="' + (cls || "swatch-dot") + (has(c.hex) ? "" : " swatch-dot--none") + '"' +
      (has(c.hex) ? ' style="--sw:' + c.hex + '"' : "") + ' aria-hidden="true"></span>';
  }
  function sizeRange(p) {
    var s = inStock(p);
    if (!s.length) return "Sold out";
    if (s.length === ALL_SIZES.length) return "Sizes L – 4XL";
    return "In stock: " + s.join(", ");
  }
  function tone(i) { return TONES[i % TONES.length]; }
  function slug(s) {
    return String(s).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }
  function listJoin(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; }

  /* A photo box. The label underneath is shown until the photo loads.
     If the photo file is missing, the image removes itself and the
     label stays visible as a tidy placeholder. */
  function photoBox(photo, label, opts) {
    opts = opts || {};
    var img = photo && has(photo.src)
      ? '<img src="' + esc(photo.src) + '" alt="' + esc(photo.alt || "") + '"' +
        (opts.eager ? ' fetchpriority="high"' : ' loading="lazy"') +
        ' decoding="async" onerror="this.remove()">'
      : "";
    var bg = opts.onAccent ? "" : ' style="background:' + (opts.bg || tone(0)) + '"';
    return '<div class="ph' + (opts.onAccent ? " ph--on-accent" : "") + (opts.cls ? " " + opts.cls : "") + '"' + bg + ">" +
      (label ? '<span class="ph-label" aria-hidden="true">' + esc(label) + "</span>" : "") +
      img + (opts.extra || "") + "</div>";
  }

  /* ---------- load the shop data from Supabase ---------- */

  /* WhatsApp number as typed in the settings ("070 369 9555", "+94 70…") → "94703699555" */
  function waIntl(n) {
    var d = String(n || "").replace(/\D/g, "");
    if (d.charAt(0) === "0") d = "94" + d.slice(1);
    else if (d.length === 9) d = "94" + d;
    return d;
  }
  /* "94703699555" → "070 369 9555" */
  function waLocal(intl) {
    var l = "0" + intl.slice(2);
    return l.slice(0, 3) + " " + l.slice(3, 6) + " " + l.slice(6);
  }
  /* "@curvana.co", "curvana.co" or a full Instagram link → "curvana.co" */
  function igHandle(v) {
    return String(v || "").trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/[/?#].*$/, "");
  }

  /* The WhatsApp number already written into the page's links (index.html,
     product.html). Used until the settings load, and if they can't load. */
  var FALLBACK_WA = (function () {
    var a = $('a.wa-general[href*="wa.me/"]');
    var m = a && a.getAttribute("href").match(/wa\.me\/(\d+)/);
    return m ? m[1] : "";
  })();

  /* Photo address. All three kinds work:
       /images/wrap-midi-front.jpg              a file on this website (today)
       https://…supabase.co/storage/v1/…        a full link, used as it is
       wrap-midi/front.jpg                      a file in the "product-photos"
                                                storage bucket (no leading /) */
  function photoUrl(src) {
    src = String(src == null ? "" : src).trim();
    if (!src) return "";
    if (/^(https?:)?\/\//i.test(src) || /^(\/|\.|images\/|data:image\/|blob:)/i.test(src)) return src;
    return String(CFG.url || "").replace(/\/+$/, "") + "/storage/v1/object/public/" +
      encodeURIComponent(CFG.photoBucket || "product-photos") + "/" +
      src.split("/").map(encodeURIComponent).join("/");
  }
  function photo(ph) {
    ph = ph || {};
    return { src: photoUrl(ph.src), alt: ph.alt || "", stock: !!ph.stock };
  }

  /* Products are all public once published, so the whole row is read, like
     the settings below: a column added later (e.g. "stock", the counts per
     size) can't break the shop before it exists. */
  var PRODUCT_COLUMNS = "*";
  /* the settings are all public, so the whole row is read: that way a
     setting added later (e.g. customer_accounts) can't break the shop
     before its column exists */
  var SETTINGS_COLUMNS = "*";

  /* database row (site_settings) → the shape the page code uses */
  function settingsFromRow(r) {
    r = r || {};
    return {
      whatsapp: r.whatsapp, email: r.email, instagram: r.instagram,
      deliveryCharge: r.delivery_charge, deliveryTime: r.delivery_time, exchangePolicy: r.exchange_policy,
      story: { heading: r.story_heading, text: r.story_text, vision: r.story_vision },
      heroImage: photo(r.hero_image),
      plusImage: photo(r.plus_image),
      plusDetailImage: photo(r.plus_detail_image),
      deliveryImage: photo(r.delivery_image),
      storyImage: photo(r.story_image),
      storyDetailImage: photo(r.story_detail_image),
      instagramPhotos: (r.instagram_photos || []).map(photo),
      sizeGuide: r.size_guide || []
    };
  }

  /* true once supabase/05_colour_variants.sql has been run (the products have a "colours" column) */
  var HAS_COLOURS = false;

  /* database row (products) → the shape the page code uses */
  function productFromRow(r) {
    var p = {
      id: r.slug,                       // product.html?id=<slug>, same links as before
      uuid: r.id,                       // permanent id: the wishlist uses this, so it survives a slug change
      name: String(r.name || ""),
      category: r.category || "",
      price: r.price,                   // null = "Price on request"
      isNew: !!r.is_new,
      description: r.description || "",
      fabric: r.fabric || "",
      care: r.care || "",
      fit: r.fit || "",
      code: r.product_code || "",
      model: { height: r.model_height || "", wearing: r.model_size || "" }
    };
    /* the colours, each with its own photos, sizes in stock and optional
       stock counts. Before 05 is run: one colour made from the old columns. */
    var raw = Array.isArray(r.colours) && r.colours.length ? r.colours
      : [{ id: colourSlug(r.colour), name: r.colour || "", hex: "", photos: r.photos || [], sizes: r.sizes || [], stock: r.stock || {} }];
    p.colours = raw.filter(function (c) { return c && has(c.id); }).map(function (c) {
      var name = String(c.name || "").trim();
      return {
        id: String(c.id),
        name: name,
        hex: /^#[0-9a-f]{6}$/i.test(String(c.hex || "")) ? String(c.hex) : "",
        sizes: (Array.isArray(c.sizes) ? c.sizes : []).filter(function (s) { return ALL_SIZES.indexOf(s) > -1; }),
        stock: c.stock && typeof c.stock === "object" ? c.stock : {},     // optional counts per size, e.g. {"L": 2}
        // a photo with no description gets the product and colour name, so it's never blank
        photos: (Array.isArray(c.photos) ? c.photos : []).filter(function (ph) { return ph && has(ph.src); }).map(function (ph, i) {
          return { src: photoUrl(ph.src), alt: has(ph.alt) ? ph.alt : p.name + (name ? " in " + name : "") + ", photo " + (i + 1) };
        })
      };
    });
    if (!p.colours.length) p.colours = [{ id: "main", name: "", hex: "", sizes: [], stock: {}, photos: [] }];
    p.colour = p.colours.map(function (c) { return c.name; }).filter(has).join(" / ");   // all the names
    p.photos = p.colours[0].photos;                                                     // the main photo for cards
    p.sizes = ALL_SIZES.filter(function (s) { return p.colours.some(function (c) { return c.sizes.indexOf(s) > -1; }); });
    // measurements are stored as one row per measurement ("Bust": L, XL, …);
    // the page shows one row per size, so turn them round here
    var rows = (r.measurements || []).filter(function (m) { return m && has(m.name); });
    p.measurements = {};
    if (rows.length) {
      ALL_SIZES.forEach(function (s) {
        p.measurements[s] = {};
        rows.forEach(function (m) { p.measurements[s][m.name] = has(m[s]) ? String(m[s]) : ""; });
      });
    }
    return p;
  }

  var abortLoad = window.AbortController ? new AbortController() : null;

  function loadData() {
    var lib = window.supabase;
    if (!lib || typeof lib.createClient !== "function") {
      return Promise.reject(new Error("supabase-js didn't load (no internet, or the CDN is blocked)."));
    }
    if (!has(CFG.url) || !has(CFG.publishableKey) || /PASTE_YOUR/i.test(CFG.publishableKey)) {
      return Promise.reject(new Error("Add the Supabase publishable key to js/supabase-config.js."));
    }
    var db = lib.createClient(CFG.url, CFG.publishableKey, {
      // the public pages don't log anyone in, so don't keep a login in the browser
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    });

    // shop order: position 1, 2, 3 … (empty last), then by name
    var products = db.from("products").select(PRODUCT_COLUMNS)
      .eq("published", true)
      .order("position", { ascending: true, nullsFirst: false })
      .order("name", { ascending: true });
    var settings = db.from("site_settings").select(SETTINGS_COLUMNS).limit(1).maybeSingle();
    if (abortLoad) {
      products = products.abortSignal(abortLoad.signal);
      settings = settings.abortSignal(abortLoad.signal);
    }

    return Promise.all([settings, products]).then(function (res) {
      if (res[0].error) throw res[0].error;
      if (res[1].error) throw res[1].error;

      SETTINGS_ROW = res[0].data || {};
      SITE = settingsFromRow(res[0].data);
      SHOP = {
        whatsapp: waIntl(SITE.whatsapp) || FALLBACK_WA,
        email: has(SITE.email) ? String(SITE.email).trim() : "",
        instagram: igHandle(SITE.instagram)
      };
      SIZE_GUIDE = SITE.sizeGuide;
      HAS_COLOURS = (res[1].data || []).some(function (r) { return r && Object.prototype.hasOwnProperty.call(r, "colours"); });
      PRODUCTS = (res[1].data || []).filter(function (r) { return r && has(r.slug) && has(r.name); }).map(productFromRow);
    });
  }

  /* ---------- loading state: grey shapes where the content will go ---------- */
  var STATUS_LOADING = '<p class="visually-hidden" role="status" data-load-status>Loading the collection…</p>';

  function skeletonCard() {
    return '<li class="product-card sk-card" aria-hidden="true">' +
      '<div class="product-card__media"><div class="ph sk"></div></div>' +
      '<div class="product-card__body"><span class="sk sk-line sk-line--name"></span><span class="sk sk-line sk-line--price"></span></div>' +
      '<span class="sk sk-line sk-line--meta"></span>' +
      "</li>";
  }
  function repeat(s, n) { return new Array(n + 1).join(s); }

  function showLoading() {
    var grid = $("#grid"), track = $("#featuredTrack"), list = $("#categoryList"), tabs = $("#shopTabs");
    if (grid) {
      grid.innerHTML = repeat(skeletonCard(), 4);
      grid.insertAdjacentHTML("beforebegin", STATUS_LOADING);
      $("#shop").setAttribute("aria-busy", "true");
    }
    if (track) track.innerHTML = repeat(skeletonCard(), 4);
    if (tabs) tabs.innerHTML = '<span class="sk sk-line sk-line--tab"></span><span class="sk sk-line sk-line--tab"></span><span class="sk sk-line sk-line--tab"></span>';
    if (list) list.innerHTML = repeat('<li aria-hidden="true"><span class="category-list__link"><span class="sk sk-line sk-line--cat"></span></span></li>', 4);
    $$("[data-photo]").forEach(function (fig) {
      fig.innerHTML = '<div class="ph sk' + (fig.hasAttribute("data-on-accent") ? " ph--on-accent" : "") + '"></div>';
    });
    $$("[data-site]").forEach(function (el) { el.innerHTML = '<span class="sk sk-line sk-line--inline"></span>'; });

    var wl = $("#wishlist");
    if (wl) {
      wl.setAttribute("aria-busy", "true");
      wl.innerHTML = '<header class="page__head"><p class="eyebrow">Saved for later</p><h1 class="page__title">My wishlist.</h1></header>' +
        '<p class="wish-empty" role="status" data-load-status>Loading your wishlist…</p>';
    }

    var shopPage = $("#bag") || $("#checkout") || $("#order");
    if (shopPage && !$("[data-co-form]", shopPage)) {
      shopPage.setAttribute("aria-busy", "true");
      shopPage.innerHTML = '<p class="wish-empty" role="status" data-load-status>Loading…</p>';
    } else if (shopPage) {
      shopPage.setAttribute("aria-busy", "true");
      shopPage.insertAdjacentHTML("afterbegin", '<p class="wish-empty" role="status" data-load-status>Loading…</p>');
    }

    var root = $("#product");
    if (root) {
      root.setAttribute("aria-busy", "true");
      root.innerHTML = STATUS_LOADING.replace("the collection", "this piece") +
        '<div class="container pdp-wrap" aria-hidden="true">' +
          '<div class="crumbs"><span class="sk sk-line sk-line--crumbs"></span></div>' +
          '<div class="pdp">' +
            '<div class="gallery"><div class="track"><div class="ph sk"></div></div></div>' +
            '<div class="info">' +
              '<span class="sk sk-line sk-line--eyebrow"></span>' +
              '<span class="sk sk-line sk-line--title"></span>' +
              '<span class="sk sk-line sk-line--meta"></span>' +
              '<span class="sk sk-line sk-line--price"></span>' +
              '<div class="sizes sk-sizes">' + repeat('<span class="size sk"></span>', 5) + "</div>" +
              '<span class="sk sk-btn"></span>' +
            "</div>" +
          "</div>" +
        "</div>";
    }
  }
  function doneLoading() {
    $$("[data-load-status]").forEach(function (el) { el.remove(); });
    $$("[aria-busy]").forEach(function (el) { el.removeAttribute("aria-busy"); });
  }

  /* ---------- couldn't reach the database: say so, and keep WhatsApp working ---------- */
  function loadFailed(err) {
    if (window.console) console.error("Curvana & Co: could not load the shop data from Supabase.",
      (err && (err.message || err.details || err.code)) || err, err);
    doneLoading();
    $$(".sk").forEach(function (el) { el.remove(); });

    var wa = "https://wa.me/" + FALLBACK_WA + "?text=";
    var retry = '<button class="btn btn--outline" type="button" data-retry>Try again</button>';
    function box(tag, title, text, waText, waLabel) {
      return '<p class="eyebrow">Connection problem</p>' +
        "<" + tag + ' class="load-error__title">' + title + "</" + tag + ">" +
        "<p>" + text + "</p>" +
        '<div class="load-error__actions">' +
          '<a class="btn btn--solid" href="' + wa + encodeURIComponent(waText) + '" target="_blank" rel="noopener">' + icon("wa") + esc(waLabel) + "</a>" +
          retry +
        "</div>";
    }

    /* home page */
    var grid = $("#grid");
    if (grid) {
      $("#shopTabs").innerHTML = "";
      grid.innerHTML = '<li class="empty-note load-error" role="alert">' +
        box("h3", "The collection didn't load.",
          "Please check your internet connection and try again. You can still order: message us on WhatsApp and we'll help you choose.",
          "Hi Curvana & Co! I'd like to see the collection and place an order.", "Order on WhatsApp") +
        "</li>";
      // categories and the carousel have nothing to show without products
      $("#categories").hidden = true;
      $("#categoryList").innerHTML = "";
      $("#featuredTrack").innerHTML = "";
      var featured = $("[data-carousel='featured']");
      if (featured) featured.closest("section").hidden = true;
      $$("[data-photo]").forEach(function (fig) {
        fig.innerHTML = photoBox(null, "", { onAccent: fig.hasAttribute("data-on-accent"), bg: "var(--surface-photo-2)" });
      });
      var ig = $("#instaGrid");
      if (ig) ig.hidden = true;
      var sizes = $("#sizeTable");
      if (sizes) sizes.innerHTML = ALL_SIZES.map(function (s) { return "<tr><td>" + s + "</td><td>—</td><td>—</td><td>—</td></tr>"; }).join("");
      initWhatsAppBar();
    }
    $$("[data-site]").forEach(function (el) { el.textContent = "Ask us on WhatsApp"; el.classList.remove("placeholder"); });

    /* product page: the link still says which piece, so put it in the message */
    var root = $("#product");
    if (root) {
      document.title = "Curvana & Co — Plus-size fashion, sizes L–4XL";
      root.innerHTML = '<div class="container pdp-empty load-error" role="alert">' +
        box("h1", "We couldn't load this piece right now.",
          "Please check your internet connection and try again. You can still order: message us on WhatsApp with the piece and your size.",
          "Hi Curvana & Co! I'd like to order this piece:\n" + location.href.split("#")[0] + "\n\nMy size is: ", "Order on WhatsApp") +
        "</div>";
    }

    /* wishlist page */
    var wl = $("#wishlist");
    if (wl) {
      wl.innerHTML = '<div class="load-error page-error" role="alert">' +
        box("h1", "Your wishlist didn't load.",
          "Please check your internet connection and try again. You can still order: message us on WhatsApp and tell us which pieces you'd like.",
          "Hi Curvana & Co! I'd like to place an order.", "Order on WhatsApp") +
        "</div>";
    }
    if (ACC) ACC.loadFailed();
    if (CART) CART.loadFailed(box);

    $$("[data-retry]").forEach(function (b) { b.addEventListener("click", function () { location.reload(); }); });
  }

  /* categories that have at least one product, in the usual order */
  function usedCategories() {
    var found = [];
    PRODUCTS.forEach(function (p) { if (has(p.category) && found.indexOf(p.category) < 0) found.push(p.category); });
    return found.sort(function (a, b) {
      var ia = CATEGORY_ORDER.indexOf(a), ib = CATEGORY_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
  }

  /* ================= SHARED (both pages) ================= */
  function initCommon() {
    /* header hairline once the page scrolls */
    var header = $("[data-header]");
    function onScroll() { if (header) header.classList.toggle("is-scrolled", window.scrollY > 8); }
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    /* mobile menu */
    var toggle = $("[data-menu-toggle]"), nav = $("[data-nav]");
    if (toggle && nav) {
      var setMenu = function (open) {
        toggle.setAttribute("aria-expanded", String(open));
        nav.classList.toggle("is-open", open);
        document.body.classList.toggle("menu-open", open);
      };
      toggle.addEventListener("click", function () { setMenu(toggle.getAttribute("aria-expanded") !== "true"); });
      nav.addEventListener("click", function (e) { if (e.target.closest("a")) setMenu(false); });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && nav.classList.contains("is-open")) { setMenu(false); toggle.focus(); }
      });
      if (window.matchMedia) {
        var mq = window.matchMedia("(min-width: 64em)");
        var close = function (m) { if (m.matches) setMenu(false); };
        if (mq.addEventListener) mq.addEventListener("change", close); else if (mq.addListener) mq.addListener(close);
      }
    }

    /* accordion (FAQ) */
    $$("[data-accordion] .accordion__trigger").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var open = btn.getAttribute("aria-expanded") === "true";
        btn.setAttribute("aria-expanded", String(!open));
        document.getElementById(btn.getAttribute("aria-controls")).hidden = open;
      });
    });

    $$("[data-year]").forEach(function (el) { el.textContent = new Date().getFullYear(); });
  }

  /* WhatsApp, email and Instagram from the site_settings table */
  function initContact() {
    if (SHOP.whatsapp) {
      $$(".wa-general").forEach(function (a) {
        a.href = waLink("Hi Curvana & Co! I'd like some help with sizing / an order.");
      });
      $$(".wa-num").forEach(function (el) { el.textContent = waLocal(SHOP.whatsapp); });
      $$(".tel-link").forEach(function (a) { a.href = "tel:+" + SHOP.whatsapp; });
    }
    if (SHOP.email) {
      $$("[data-email]").forEach(function (a) {
        a.href = "mailto:" + SHOP.email;
        var t = $("[data-email-text]", a);
        (t || a).textContent = SHOP.email;
      });
    }
    if (SHOP.instagram) {
      $$("[data-instagram]").forEach(function (a) { a.href = "https://www.instagram.com/" + encodeURIComponent(SHOP.instagram); });
      $$("[data-instagram-handle]").forEach(function (el) { el.textContent = "@" + SHOP.instagram; });
    }
    /* delivery time / charge / exchange policy: a clear placeholder when empty */
    $$("[data-site]").forEach(function (el) {
      var v = SITE[el.getAttribute("data-site")];
      if (has(v)) { el.textContent = v; el.classList.remove("placeholder"); }
      else { el.textContent = el.getAttribute("data-placeholder") || "To be confirmed"; el.classList.add("placeholder"); }
    });
  }

  /* ---------- product card (carousel, shop tabs, "you may also like") ---------- */
  function cardHTML(p) {
    var i = PRODUCTS.indexOf(p);
    var out = !inStock(p).length;
    var tags = (p.isNew && !out ? '<span class="tag">New</span>' : "") +
               (out ? '<span class="tag tag--out">Sold out</span>' : "");
    var url = productUrl(p);
    var cs = p.colours || [], multi = cs.length > 1, SHOWN = 6;
    var dots = multi
      ? '<p class="product-card__colours"><span class="visually-hidden">' + cs.length + " colours: " + esc(listJoin(cs.map(function (c) { return c.name; }))) + "</span>" +
          cs.slice(0, SHOWN).map(function (c) { return swatchDot(c); }).join("") +
          (cs.length > SHOWN ? '<span class="product-card__more" aria-hidden="true">+' + (cs.length - SHOWN) + "</span>" : "") + "</p>"
      : "";
    var colourText = multi ? cs.length + " colours" : p.colour;
    return '<li class="product-card">' +
      '<a class="product-card__media" href="' + url + '" tabindex="-1" aria-hidden="true">' +
        photoBox((p.photos || [])[0], "Photo coming soon", { bg: tone(i), extra: tags }) +
      "</a>" +
      heart(p) +
      '<div class="product-card__body">' +
        '<h3 class="product-card__name"><a href="' + url + '">' + esc(p.name) + "</a></h3>" +
        '<p class="product-card__price">' + esc(fmtPrice(p.price)) + "</p>" +
      "</div>" +
      dots +
      '<p class="product-card__meta">' + esc(colourText) + (colourText ? " · " : "") + esc(sizeRange(p)) + "</p>" +
      '<a class="product-card__order" href="' + url + '">' + (out ? "Ask about restock" : "Choose size &amp; order") +
        '<span class="visually-hidden">: ' + esc(p.name) + "</span></a>" +
      "</li>";
  }

  /* ================= HOME PAGE ================= */
  function initHome() {
    var grid = $("#grid");
    if (!grid) return;

    /* --- photos from Site settings (hero, plus-size, delivery, story) --- */
    $$("[data-photo]").forEach(function (fig) {
      fig.innerHTML = photoBox(SITE[fig.getAttribute("data-photo")], fig.getAttribute("data-label"), {
        eager: fig.hasAttribute("data-eager"),
        onAccent: fig.hasAttribute("data-on-accent"),
        bg: "var(--surface-photo-2)"
      });
    });

    var cats = usedCategories();

    /* --- 2. shop by category --- */
    var list = $("#categoryList"), preview = $("#categoryPreview");
    function firstPhoto(cat) {
      var p = PRODUCTS.filter(function (x) { return x.category === cat; })[0];
      return { photo: p && p.photos[0], i: PRODUCTS.indexOf(p) };
    }
    function showPreview(cat) {
      var f = firstPhoto(cat);
      var html = photoBox(f.photo, cat, { bg: tone(f.i) });
      if (reduceMotion || !preview.innerHTML) { preview.innerHTML = html; return; }
      preview.classList.add("is-fading");
      setTimeout(function () { preview.innerHTML = html; preview.classList.remove("is-fading"); }, 180);
    }
    if (list) {
      if (!cats.length) {
        $("#categories").hidden = true;
      } else {
        list.innerHTML = cats.map(function (c, i) {
          var n = PRODUCTS.filter(function (p) { return p.category === c; }).length;
          return '<li><a class="category-list__link" href="#shop-' + slug(c) + '" data-cat="' + esc(c) + '">' +
            '<span class="category-list__num">' + (i < 9 ? "0" : "") + (i + 1) + "</span>" +
            '<span class="category-list__name">' + esc(c) + "</span>" +
            '<span class="category-list__count">' + plural(n, "style", "styles") + "</span>" +
            icon("arrow-r") + "</a></li>";
        }).join("");
        var links = $$(".category-list__link", list);
        var current = "";
        links.forEach(function (a) {
          var activate = function () {
            if (current === a.dataset.cat) return;
            current = a.dataset.cat;
            links.forEach(function (l) { l.classList.toggle("is-active", l === a); });
            showPreview(current);
          };
          a.addEventListener("mouseenter", activate);
          a.addEventListener("focus", activate);
          a.addEventListener("click", function (e) {
            e.preventDefault();
            history.replaceState(null, "", a.getAttribute("href"));
            selectTab(slug(a.dataset.cat), true);
          });
        });
        links[0].classList.add("is-active");
        current = cats[0];
        showPreview(cats[0]);
      }
    }

    /* --- 3. featured carousel: NEW first, then shop order, up to 8 --- */
    var track = $("#featuredTrack");
    if (track) {
      var featured = PRODUCTS.filter(function (p) { return p.isNew; })
        .concat(PRODUCTS.filter(function (p) { return !p.isNew; })).slice(0, 8);
      track.innerHTML = featured.length ? featured.map(cardHTML).join("")
        : '<li class="empty-note">New pieces are coming soon. Message us on WhatsApp to hear first.</li>';
      initCarousel($("[data-carousel='featured']"));
    }

    /* --- 4. plus-size facts --- */
    var styles = $("#plusStyles");
    if (styles && cats.length) {
      styles.textContent = listJoin(cats.map(function (c, i) { return i ? c.toLowerCase() : c; }));
    }

    /* --- 5. shop tabs: All, New in, then each category --- */
    var tabsBox = $("#shopTabs");
    var tabs = [{ key: "all", label: "All", list: PRODUCTS }];
    var fresh = PRODUCTS.filter(function (p) { return p.isNew; });
    if (fresh.length) tabs.push({ key: "new", label: "New in", list: fresh });
    cats.forEach(function (c) {
      tabs.push({ key: slug(c), label: c, list: PRODUCTS.filter(function (p) { return p.category === c; }) });
    });
    tabsBox.innerHTML = tabs.map(function (t, i) {
      return '<button class="tabs__tab" role="tab" type="button" id="tab-' + t.key + '" aria-controls="shopPanel"' +
        ' aria-selected="' + (i === 0) + '"' + (i ? ' tabindex="-1"' : "") + ' data-key="' + t.key + '">' +
        esc(t.label) + "</button>";
    }).join("");
    var tabBtns = $$(".tabs__tab", tabsBox);
    var panel = $("#shopPanel");

    function selectTab(key, scroll, focus) {
      var t = tabs.filter(function (x) { return x.key === key; })[0] || tabs[0];
      tabBtns.forEach(function (b) {
        var on = b.dataset.key === t.key;
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
        if (on && focus) b.focus();
        if (on) { // keep the chosen tab in view when the tab row scrolls sideways (phones)
          var br = b.getBoundingClientRect(), lr = tabsBox.getBoundingClientRect();
          if (br.left < lr.left || br.right > lr.right) tabsBox.scrollLeft += br.left - lr.left - 24;
        }
      });
      panel.setAttribute("aria-labelledby", "tab-" + t.key);
      grid.innerHTML = t.list.length
        ? t.list.map(cardHTML).join("")
        : '<li class="empty-note">New pieces coming soon. Message us on WhatsApp to hear first.</li>';
      if (!reduceMotion) { panel.style.animation = "none"; void panel.offsetWidth; panel.style.animation = ""; }
      if (scroll) $("#shop").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
    }
    tabBtns.forEach(function (b, i) {
      b.addEventListener("click", function () { selectTab(b.dataset.key); });
      b.addEventListener("keydown", function (e) {
        var to = null;
        if (e.key === "ArrowRight") to = tabBtns[(i + 1) % tabBtns.length];
        if (e.key === "ArrowLeft") to = tabBtns[(i - 1 + tabBtns.length) % tabBtns.length];
        if (e.key === "Home") to = tabBtns[0];
        if (e.key === "End") to = tabBtns[tabBtns.length - 1];
        if (to) { e.preventDefault(); selectTab(to.dataset.key, false, true); }
      });
    });
    selectTab("all");

    /* --- size guide (inside the first FAQ answer) --- */
    var t = $("#sizeTable");
    if (t) {
      var cell = function (v) { return has(v) ? esc(v) : "—"; };
      t.innerHTML = SIZE_GUIDE.map(function (r) {
        return "<tr><td>" + esc(r.size) + "</td><td>" + cell(r.bust) + "</td><td>" + cell(r.waist) + "</td><td>" + cell(r.hip) + "</td></tr>";
      }).join("");
    }

    /* --- 10. our story --- */
    var st = SITE.story || {};
    if (has(st.heading)) $("#story-title").textContent = st.heading;
    if (has(st.text)) $("#storyText").textContent = st.text;
    var vision = $("#storyVision");
    if (vision && has(st.vision)) { $("p", vision).textContent = st.vision; vision.hidden = false; }

    /* --- 11. Instagram grid: items 1 and 4 are tall, like the design --- */
    var ig = $("#instaGrid");
    var igPhotos = (SITE.instagramPhotos || []).filter(function (p) { return p && has(p.src); }).slice(0, 6);
    if (ig) {
      if (!igPhotos.length) igPhotos = [{}, {}, {}, {}, {}, {}];
      ig.innerHTML = igPhotos.map(function (p, i) {
        return '<li class="insta-grid__item' + (i % 3 === 0 ? " insta-grid__item--tall" : "") + '">' +
          photoBox(p, has(p.src) ? "" : "Instagram photo", { bg: tone(i) }) + "</li>";
      }).join("");
    }

    initWhatsAppBar();
    initReveal();

    /* --- links from other pages: index.html#shop-dresses, #size-guide, … --- */
    function goToHash(smooth) {
      var h = decodeURIComponent(location.hash.slice(1));
      if (!h) return;
      if (h.indexOf("shop-") === 0) { selectTab(h.slice(5)); h = "shop"; }
      if (h === "size-guide") {
        var b = $("#faq-1-btn");
        b.setAttribute("aria-expanded", "true");
        $("#faq-1").hidden = false;
      }
      var target = document.getElementById(h);
      if (target) target.scrollIntoView({ behavior: smooth && !reduceMotion ? "smooth" : "auto" });
    }
    goToHash(false); // the page was taller after the data loaded, so land on the right spot again
    window.addEventListener("hashchange", function () { goToHash(true); });
  }

  /* carousel prev / next buttons */
  function initCarousel(carousel) {
    if (!carousel) return;
    var controls = $('[data-carousel-controls="' + carousel.getAttribute("data-carousel") + '"]');
    if (!controls) return;
    var prev = $("[data-carousel-prev]", controls), next = $("[data-carousel-next]", controls);
    function step() {
      var card = $("li", carousel);
      var gap = parseFloat(getComputedStyle(carousel.firstElementChild).columnGap) || 0;
      return card ? card.getBoundingClientRect().width + gap : carousel.clientWidth * 0.8;
    }
    function update() {
      var max = carousel.scrollWidth - carousel.clientWidth - 2;
      prev.disabled = carousel.scrollLeft <= 2;
      next.disabled = carousel.scrollLeft >= max;
    }
    prev.addEventListener("click", function () { carousel.scrollBy({ left: -step(), behavior: reduceMotion ? "auto" : "smooth" }); });
    next.addEventListener("click", function () { carousel.scrollBy({ left: step(), behavior: reduceMotion ? "auto" : "smooth" }); });
    carousel.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    update();
  }

  /* phones: sticky WhatsApp bar after the hero, hidden again at the final call to action */
  function initWhatsAppBar() {
    var bar = $("[data-whatsapp-bar]"), hero = $(".hero"), finalCta = $(".final-cta");
    if (!bar || !hero) return;
    function onScroll() {
      var pastHero = window.scrollY > hero.offsetTop + hero.offsetHeight - window.innerHeight / 2;
      var atEnd = finalCta && finalCta.getBoundingClientRect().top < window.innerHeight;
      var show = pastHero && !atEnd;
      bar.classList.toggle("is-visible", show);
      bar.tabIndex = show ? 0 : -1;
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  /* gentle fade-up as sections scroll into view */
  function initReveal() {
    if (reduceMotion || !("IntersectionObserver" in window)) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) { entry.target.classList.add("is-revealed"); io.unobserve(entry.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    $$(".section-title, .categories__preview, .plus__grid > *, .why__item, .step, .delivery__card, .story__img, .insta-grid__item, .final-cta__title").forEach(function (el) {
      // anything already on screen stays visible (no flash on load or when coming back to a section)
      if (el.getBoundingClientRect().top < window.innerHeight) return;
      el.setAttribute("data-reveal", "");
      io.observe(el);
    });
  }

  /* ================= PRODUCT PAGE ================= */
  function initProduct() {
    var root = $("#product");
    if (!root) return;

    var q = new URLSearchParams(location.search);
    var id = q.get("id");
    var p = PRODUCTS.filter(function (x) { return x.id === id; })[0];

    if (!p) {
      document.title = "Not found — Curvana & Co";
      root.innerHTML = '<div class="container pdp-empty">' +
        '<p class="eyebrow">Not found</p><h1>This piece isn\'t available.</h1>' +
        "<p>It may have sold out or moved. Browse the full collection instead.</p>" +
        '<a class="btn btn--solid" href="index.html#shop">Back to the collection</a></div>';
      return;
    }

    var idx = PRODUCTS.indexOf(p);
    var multi = p.colours.length > 1;
    /* the colour shown: from the link (?colour=olive), otherwise the first one */
    var cur = colourOf(p, q.get("colour")) || p.colours[0];
    var stock = colourSizes(cur);                 // sizes in stock in this colour
    var anyStock = inStock(p).length > 0;          // in stock in any colour
    var selected = stock.length === 1 ? stock[0] : "";
    var qty = 1;
    var MAX_QTY = 10;
    var canBuy = anyStock && !!CART && has(p.uuid);   // the bag needs js/cart.js; without it, WhatsApp only

    function titleText() { return p.name + (has(cur.name) ? " in " + cur.name : ""); }
    function pageLink() { return new URL(productUrl(p, cur.id), location.href).href; }

    /* page title + description for the browser tab and Google */
    document.title = titleText() + " — Curvana & Co";
    var metaDesc = $('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute("content", has(p.description)
      ? p.description
      : titleText() + " by Curvana & Co. Plus-size " + p.category.toLowerCase() + " in sizes L–4XL. Islandwide delivery in Sri Lanka. Order on WhatsApp.");

    /* gallery: the photos of the chosen colour */
    function galleryHTML() {
      var photos = cur.photos.length ? cur.photos : [{ src: "", alt: "" }];
      var slides = photos.map(function (ph, i) {
        return photoBox(ph, "Photo " + (i + 1) + " coming soon", { bg: tone(idx + i), eager: i === 0 });
      }).join("");
      var thumbs = photos.length > 1 ? '<div class="thumbs" role="group" aria-label="Choose photo">' + photos.map(function (ph, i) {
        return '<button type="button" class="thumb" data-i="' + i + '" aria-label="Show photo ' + (i + 1) + '"' + (i === 0 ? ' aria-current="true"' : "") + ">" +
          photoBox({ src: ph.src, alt: "" }, "", { bg: tone(idx + i) }) + "</button>";
      }).join("") + "</div>" : "";
      return (photos.length > 1 ? '<div class="count" aria-hidden="true"><span id="cur">1</span> / ' + photos.length + "</div>" : "") +
        '<div class="track" id="track" tabindex="0" role="region" aria-label="' + esc(titleText()) + ', photos. Swipe to see more">' + slides + "</div>" +
        thumbs;
    }

    /* measurements table */
    var mRows = p.measurements || {};
    var cols = [];
    Object.keys(mRows).forEach(function (s) {
      Object.keys(mRows[s] || {}).forEach(function (c) { if (cols.indexOf(c) < 0) cols.push(c); });
    });
    var anyMeasure = Object.keys(mRows).some(function (s) {
      return cols.some(function (c) { return has(mRows[s][c]); });
    });
    var mTable = cols.length
      ? '<div class="table-box"><table class="size-table"><thead><tr><th scope="col">Size</th>' + cols.map(function (c) { return '<th scope="col">' + esc(c) + "</th>"; }).join("") + "</tr></thead><tbody>" +
        Object.keys(mRows).map(function (s) {
          return '<tr data-size="' + esc(s) + '"><td>' + esc(s) + "</td>" + cols.map(function (c) {
            var v = mRows[s][c];
            return "<td>" + (has(v) ? esc(v) + '"' : "—") + "</td>";
          }).join("") + "</tr>";
        }).join("") + "</tbody></table></div>"
      : "";
    var mNote = anyMeasure
      ? '<p class="note">Garment measurements in inches — these are measurements of the clothing, not of the body.</p>'
      : '<p class="note missing">Garment measurements for this style are coming soon. Message us on WhatsApp and we\'ll share them.</p>';

    /* the details: only the ones filled in are shown */
    function dlRows(rows) {
      rows = rows.filter(function (r) { return has(r[1]); });
      return rows.length ? '<dl class="dl">' + rows.map(function (r) { return "<dt>" + r[0] + "</dt><dd>" + esc(r[1]) + "</dd>"; }).join("") + "</dl>" : "";
    }
    var model = p.model || {};
    var fitDl = dlRows([
      ["Fit", p.fit],
      ["Model wears", has(model.wearing) ? "Size " + model.wearing : ""],
      ["Model height", model.height]
    ]);
    var detailsDl = dlRows([
      ["Product code", p.code],
      ["Fabric", p.fabric],
      ["Wash &amp; care", p.care]
    ]);

    function acc(title, body, open) {
      return '<details class="acc"' + (open ? " open" : "") + "><summary>" + title + icon("plus") + '</summary><div class="acc-body">' + body + "</div></details>";
    }

    /* colour: round swatches (radio buttons, so arrow keys and screen readers work), or just the name */
    function colourHTML() {
      if (!multi) {
        return has(cur.name) ? '<p class="pick-label">Colour: <span class="pick-label__value">' + esc(cur.name) + "</span></p>" : "";
      }
      return '<fieldset class="swatches">' +
        '<legend class="pick-label">Colour: <span class="pick-label__value" id="colourName">' + esc(cur.name) + "</span></legend>" +
        '<div class="swatch-row">' + p.colours.map(function (c) {
          var out = !colourSizes(c).length;
          return '<label class="swatch' + (out ? " is-out" : "") + '" title="' + esc(c.name) + (out ? " (sold out)" : "") + '">' +
            '<input class="swatch__input" type="radio" name="colour" value="' + esc(c.id) + '"' + (c === cur ? " checked" : "") + ">" +
            swatchDot(c, "swatch__dot") +
            '<span class="visually-hidden">' + esc(c.name) + (out ? ", sold out" : "") + "</span>" +
          "</label>";
        }).join("") + "</div>" +
      "</fieldset>";
    }

    function sizeBtnsHTML() {
      return ALL_SIZES.map(function (s) {
        var ok = stock.indexOf(s) > -1;
        return '<button type="button" class="size" data-s="' + s + '" aria-pressed="' + (s === selected) + '"' +
          (ok ? "" : ' disabled aria-label="' + s + ', sold out' + (multi && has(cur.name) ? " in " + esc(cur.name) : "") + '"') + ">" + s + "</button>";
      }).join("");
    }
    function sizeLabel() {
      return "Size" + (stock.length ? "" : " · Sold out" + (multi && anyStock && has(cur.name) ? " in " + esc(cur.name) : ""));
    }

    root.innerHTML =
      '<div class="container pdp-wrap">' +
        '<nav class="crumbs" aria-label="Breadcrumb"><a href="index.html#shop">Shop</a><span aria-hidden="true">/</span>' +
          (has(p.category) ? '<a href="index.html#shop-' + slug(p.category) + '">' + esc(p.category) + '</a><span aria-hidden="true">/</span>' : "") +
          '<span aria-current="page">' + esc(p.name) + "</span></nav>" +
        '<div class="pdp">' +
          '<div class="gallery" id="gallery">' + galleryHTML() + "</div>" +
          '<div class="info">' +
            '<p class="eyebrow">' + esc(p.category) + (p.isNew ? " · New" : "") + "</p>" +
            '<h1 class="info__title">' + esc(p.name) + "</h1>" +
            '<p class="info__price">' + esc(fmtPrice(p.price)) + "</p>" +
            '<div class="colour-pick">' + colourHTML() + "</div>" +
            '<div class="pick"><span id="sizeLabel">' + sizeLabel() + '</span><a href="index.html#size-guide">Size guide</a></div>' +
            '<div class="sizes" id="sizes" role="group" aria-label="Choose your size">' + sizeBtnsHTML() + "</div>" +
            '<p class="stock-note" id="stockNote"></p>' +
            (canBuy
              ? '<div class="buy-row">' +
                  '<div class="qty qty--pdp" role="group" aria-label="Quantity">' +
                    '<button class="qty__btn" type="button" data-step="-1" aria-label="One fewer">−</button>' +
                    '<span class="qty__n" id="qtyN" aria-live="polite">1</span>' +
                    '<button class="qty__btn" type="button" data-step="1" aria-label="One more">+</button>' +
                  "</div>" +
                  '<button class="btn btn--solid btn--lg add-btn" id="addBtn" type="button">' + icon("bag") + "<span>Add to bag</span></button>" +
                "</div>"
              : '<a class="btn btn--solid btn--lg order-btn" id="orderBtn" href="#" target="_blank" rel="noopener">' + icon("wa") + "<span></span></a>") +
            '<p class="hint" id="hint" role="status" aria-live="polite"></p>' +
            heart(p, "button") +
            (canBuy ? '<a class="wa-link" id="orderBtn" href="#" target="_blank" rel="noopener">' + icon("wa") + "<span></span></a>" : "") +
            '<ul class="assure"><li>Cash on delivery or bank transfer</li><li>Islandwide delivery across Sri Lanka</li><li>Questions about fit? Ask us on WhatsApp</li></ul>' +
            (has(p.description) ? '<p class="desc">' + esc(p.description) + "</p>" : '<div class="desc desc--empty"></div>') +
            acc("Size &amp; fit", fitDl + mTable + mNote, true) +
            (detailsDl ? acc("Details &amp; care", detailsDl) : "") +
            acc(has(SITE.exchangePolicy) ? "Delivery, payment &amp; exchanges" : "Delivery &amp; payment",
              "<p>We deliver islandwide across Sri Lanka. Pay by cash on delivery or bank transfer.</p>" +
              (has(SITE.deliveryCharge) ? "<p><b>Delivery charge:</b> " + esc(SITE.deliveryCharge) + "</p>" : "") +
              (has(SITE.deliveryTime) ? "<p><b>Delivery time:</b> " + esc(SITE.deliveryTime) + "</p>" : "") +
              "<p>After you message us, we'll confirm availability, the delivery charge and your address before anything is sent.</p>" +
              (has(SITE.exchangePolicy) ? '<p style="white-space:pre-line"><b>Exchanges:</b> ' + esc(SITE.exchangePolicy) + "</p>" : "")) +
          "</div>" +
        "</div>" +
      "</div>" +
      relatedHTML(p) +
      '<div class="buybar" id="buybar" aria-hidden="true">' +
        '<div class="bb-text"><b>' + esc(p.name) + '</b><span id="bbPrice"></span></div>' +
        (canBuy
          ? '<button class="btn btn--solid add-btn" id="addBtn2" type="button" tabindex="-1">' + icon("bag") + "<span>Add to bag</span></button>"
          : '<a class="btn btn--solid order-btn" id="orderBtn2" href="#" target="_blank" rel="noopener" tabindex="-1">' + icon("wa") + "<span></span></a>") +
      "</div>";

    /* --- order buttons: "Add to bag" (main), "Order on WhatsApp" (small link), restock (sold out) --- */
    var orderBtns = [$("#orderBtn"), $("#orderBtn2")].filter(Boolean);
    var addBtns = [$("#addBtn"), $("#addBtn2")].filter(Boolean);
    var hint = $("#hint"), stockNote = $("#stockNote"), sizesBox = $("#sizes");

    /* the most of this colour and size one order can have (a stock count, if there is one) */
    function maxQty() {
      var n = selected && typeof cur.stock[selected] === "number" ? cur.stock[selected] : MAX_QTY;
      return Math.max(1, Math.min(MAX_QTY, n));
    }
    function renderQty() {
      var n = $("#qtyN");
      if (!n) return;
      qty = Math.max(1, Math.min(maxQty(), qty));
      n.textContent = String(qty);
      $('[data-step="-1"]', root).disabled = qty <= 1;
      $('[data-step="1"]', root).disabled = qty >= maxQty();
    }

    function message() {
      var colourBit = has(cur.name) ? " in " + cur.name : "";
      if (!anyStock) {
        return "Hi Curvana & Co! Will " + p.name + colourBit + " be back in stock? My size is: \n\n" + pageLink();
      }
      if (!stock.length) {
        return "Hi Curvana & Co! Will " + p.name + colourBit + " be back in stock? My size is: \n\n" + pageLink();
      }
      return "Hi Curvana & Co! I'd like to order:\n\n" +
        "Product: " + p.name + "\n" +
        (has(p.code) ? "Product code: " + p.code + "\n" : "") +
        (has(cur.name) ? "Colour: " + cur.name + "\n" : "") +
        "Size: " + selected + "\n" +
        (qty > 1 ? "Quantity: " + qty + "\n" : "") +
        "Price: " + (has(p.price) ? fmtPrice(p.price) + (qty > 1 ? " each" : "") : "please let me know") + "\n\n" +
        pageLink();
    }
    function setHint(html, kind) {
      hint.innerHTML = html || "";
      hint.className = "hint" + (kind ? " hint--" + kind : "");
    }
    function updateOrder() {
      var colourOut = !stock.length;
      // this colour sold out in every size: no "Add to bag"; asking on WhatsApp becomes the main button
      var buyRow = $(".buy-row", root);
      if (buyRow) buyRow.hidden = colourOut;
      orderBtns.forEach(function (b) {
        var small = b.id === "orderBtn" && canBuy;
        if (small) {
          b.classList.toggle("wa-link--main", colourOut);
          var spot = colourOut ? buyRow : $(".wish-btn", root);      // first under the sizes when it's the main button
          if (spot && spot.nextElementSibling !== b && !(colourOut && b.previousElementSibling === buyRow)) spot.parentNode.insertBefore(b, spot.nextElementSibling);
        }
        $("span", b).textContent = !anyStock ? "Ask about restock"
          : colourOut ? (small ? "Ask about " + (has(cur.name) ? cur.name : "this colour") + " on WhatsApp" : "Ask about restock")
          : small ? (selected ? "Or order size " + selected + " on WhatsApp" : "Or order on WhatsApp")
          : b.id === "orderBtn2" ? (selected ? "Order size " + selected : "Order on WhatsApp")
          : selected ? "Order size " + selected + " on WhatsApp" : "Order on WhatsApp";
        b.href = waLink(message());
      });
      $$("#product tr[data-size]").forEach(function (tr) { tr.classList.toggle("is-selected", tr.dataset.size === selected); });
      var left = selected && typeof cur.stock[selected] === "number" ? cur.stock[selected] : null;
      stockNote.textContent = left !== null && left > 0 && left <= 3
        ? "Only " + left + " left in size " + selected + (multi && has(cur.name) ? " in " + cur.name : "") + "." : "";
      var bb = $("#bbPrice");
      if (bb) bb.textContent = fmtPrice(p.price) + (multi && has(cur.name) ? " · " + cur.name : "");
      renderQty();
    }
    function needSize() {
      var box = sizesBox;
      if (!stock.length) {
        setHint("Sorry, " + (has(cur.name) ? esc(cur.name) : "this colour") + " is sold out. Please choose another colour, or ask us about a restock on WhatsApp.", "warn");
        box = $(".swatches") || sizesBox;
        box.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
        var other = $(".swatch:not(.is-out) .swatch__input", root);
        if (other) other.focus({ preventScroll: true });
        return;
      }
      setHint("Please choose your size first.", "warn");
      box.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
      box.classList.remove("nudge"); void box.offsetWidth; box.classList.add("nudge");
      var first = $("#sizes .size:not(:disabled)");
      if (first) first.focus({ preventScroll: true });
    }
    orderBtns.forEach(function (b) {
      b.addEventListener("click", function (e) {
        if (stock.length && !selected) { e.preventDefault(); needSize(); }
      });
    });
    addBtns.forEach(function (b) {
      b.addEventListener("click", function () {
        if (!stock.length || !selected) { needSize(); return; }
        var what = "size " + esc(selected) + (multi && has(cur.name) ? " in " + esc(cur.name) : "");
        var r = CART.add(p.uuid, cur.id, selected, qty);
        if (r.ok) {
          setHint("Added " + (r.added > 1 ? r.added + " × " : "") + what + " to your bag" +
            (r.capped ? " (" + r.qty + " in your bag now, " + (r.max < MAX_QTY ? "all we have" : "the most for one order") + ")" : r.qty > r.added ? " (" + r.qty + " in your bag now)" : "") +
            ' · <a href="bag.html">View bag</a>', "ok");
          CART.pulse();
          if (b.id === "addBtn2" && ACC) ACC.toast("Added to your bag.", null, { href: "bag.html", text: "View bag" });
        } else if (r.reason === "max") {
          setHint("You already have " + r.qty + " of " + what + " in your bag" +
            (r.max < MAX_QTY ? ", which is all we have" : ", the most for one order") + '. <a href="bag.html">View bag</a>', "warn");
        } else if (r.reason === "full") {
          setHint('Your bag is full (20 different pieces). Please check out first. <a href="bag.html">View bag</a>', "warn");
        } else {
          setHint("Sorry, this size isn't available in this colour.", "warn");
        }
      });
    });
    sizesBox.addEventListener("click", function (e) {
      var b = e.target.closest(".size");
      if (!b || b.disabled) return;
      selected = selected === b.dataset.s ? "" : b.dataset.s;
      $$("#sizes .size").forEach(function (x) { x.setAttribute("aria-pressed", x.dataset.s === selected); });
      setHint("");
      updateOrder();
    });
    root.addEventListener("click", function (e) {
      var b = e.target.closest("[data-step]");
      if (!b || b.disabled) return;
      qty += Number(b.getAttribute("data-step"));
      renderQty();
      updateOrder();
    });

    /* --- colour: new photos, sizes and links --- */
    function setColour(colourId) {
      var c = colourOf(p, colourId);
      if (!c || c === cur) return;
      cur = c;
      stock = colourSizes(cur);
      if (selected && stock.indexOf(selected) < 0) selected = "";
      if (!selected && stock.length === 1) selected = stock[0];
      $("#gallery").innerHTML = galleryHTML();
      bindGallery();
      var nameEl = $("#colourName");
      if (nameEl) nameEl.textContent = cur.name;
      $("#sizeLabel").innerHTML = sizeLabel();
      sizesBox.innerHTML = sizeBtnsHTML();
      $$('[data-heart="' + p.uuid + '"]', root).forEach(function (h) { h.setAttribute("data-heart-colour", cur.id); });
      setHint("");
      updateOrder();
      document.title = titleText() + " — Curvana & Co";
      try {
        var u = new URL(location.href);
        u.searchParams.set("colour", cur.id);
        history.replaceState(null, "", u.pathname + u.search + u.hash);
      } catch (err) { /* the link just doesn't change */ }
    }
    root.addEventListener("change", function (e) {
      if (e.target.matches && e.target.matches(".swatch__input")) setColour(e.target.value);
    });
    $$('[data-heart="' + p.uuid + '"]', root).forEach(function (h) { h.setAttribute("data-heart-colour", cur.id); });
    updateOrder();

    /* --- gallery: thumbnails + counter (drawn again when the colour changes) --- */
    function bindGallery() {
      var track = $("#track");
      var thumbBtns = $$(".thumb", root);
      thumbBtns.forEach(function (t) {
        t.onclick = function () { track.scrollTo({ left: track.clientWidth * Number(t.dataset.i) }); };
      });
      var count = $("#cur");
      track.addEventListener("scroll", function () {
        var i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
        if (count) count.textContent = i + 1;
        thumbBtns.forEach(function (t) { t.setAttribute("aria-current", Number(t.dataset.i) === i); });
      }, { passive: true });
      track.addEventListener("keydown", function (e) {
        if (e.key === "ArrowRight") track.scrollBy({ left: track.clientWidth });
        if (e.key === "ArrowLeft") track.scrollBy({ left: -track.clientWidth });
      });
    }
    bindGallery();

    /* --- phones: show a sticky order bar once the main button scrolls away --- */
    var bar = $("#buybar");
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (entries) {
        var e = entries[0];
        var show = !e.isIntersecting && e.boundingClientRect.top < 0;
        bar.classList.toggle("show", show);
        bar.setAttribute("aria-hidden", !show);
        ($("#addBtn2") || $("#orderBtn2")).tabIndex = show ? 0 : -1;
      }).observe($("#addBtn") || $("#orderBtn"));
    }
  }

  /* ================= WISHLIST PAGE (wishlist.html) ================= */
  function initWishlist() {
    var root = $("#wishlist");
    if (!root) return;
    var lastRemoved = -1;      // where the focus goes after removing a piece

    /* the colour saved with the heart (or the first colour) */
    function savedColour(p) {
      var id = ACC && ACC.wishlist.colourOf ? ACC.wishlist.colourOf(p.uuid) : "";
      return colourOf(p, id) || p.colours[0];
    }
    function absUrl(p, c) { return new URL(productUrl(p, c.id), location.href).href; }
    function nameWithColour(p, c) { return p.name + (has(c.name) ? " (" + c.name + ")" : ""); }
    function orderMessage(p, c) {
      if (!colourSizes(c).length) {
        return "Hi Curvana & Co! Will " + nameWithColour(p, c) + " be back in stock? My size is: \n\n" + absUrl(p, c);
      }
      return "Hi Curvana & Co! I'd like to order from my wishlist:\n\n" +
        "Product: " + p.name + "\n" +
        (has(p.code) ? "Product code: " + p.code + "\n" : "") +
        (has(c.name) ? "Colour: " + c.name + "\n" : "") +
        "Price: " + (has(p.price) ? fmtPrice(p.price) : "please let me know") + "\n" +
        "My size is: \n\n" + absUrl(p, c);
    }
    function wholeMessage(items) {
      return "Hi Curvana & Co! Here's my wishlist. I'd like to order:\n\n" +
        items.map(function (p, i) {
          var c = savedColour(p);
          return (i + 1) + ". " + nameWithColour(p, c) + ", " + (has(p.price) ? fmtPrice(p.price) : "price on request") +
            (colourSizes(c).length ? "" : ", sold out") + "\n" + absUrl(p, c);
        }).join("\n\n") +
        "\n\nMy size is: ";
    }
    function sizesHTML(c) {
      var stock = colourSizes(c);
      return '<ul class="wish-sizes" aria-label="Sizes">' + ALL_SIZES.map(function (s) {
        var ok = stock.indexOf(s) > -1;
        return "<li" + (ok ? "" : ' class="is-out"') + ">" + s + (ok ? "" : '<span class="visually-hidden">, sold out</span>') + "</li>";
      }).join("") + "</ul>";
    }
    function itemHTML(p) {
      var c = savedColour(p), url = productUrl(p, c.id), stock = colourSizes(c), out = !stock.length;
      var others = p.colours.length - 1;
      var range = !stock.length ? "Sold out" + (others && inStock(p).length ? " in this colour" : "")
        : stock.length === ALL_SIZES.length ? "Sizes L – 4XL" : "In stock: " + stock.join(", ");
      return '<li class="wish-item">' +
        '<a class="wish-item__media" href="' + url + '" tabindex="-1" aria-hidden="true">' +
          photoBox(c.photos[0] || p.photos[0], "No photo", { bg: tone(PRODUCTS.indexOf(p)) }) + "</a>" +
        '<div class="wish-item__body">' +
          '<h2 class="wish-item__name"><a href="' + url + '">' + esc(p.name) + "</a></h2>" +
          '<p class="wish-item__meta">' + (has(c.name) ? (others ? swatchDot(c) : "") + esc(c.name) : "") +
            (has(c.name) && has(p.category) ? " · " : "") + esc(p.category) +
            (others ? " · " + plural(others, "more colour", "more colours") : "") + "</p>" +
          '<p class="wish-item__price">' + esc(fmtPrice(p.price)) + "</p>" +
          '<p class="wish-item__meta">' + esc(range) + "</p>" +
          sizesHTML(c) +
          '<div class="wish-item__actions">' +
            '<a class="btn btn--solid" href="' + esc(waLink(orderMessage(p, c))) + '" target="_blank" rel="noopener">' + icon("wa") +
              (out ? "Ask about restock" : "Order on WhatsApp") + '<span class="visually-hidden">: ' + esc(nameWithColour(p, c)) + "</span></a>" +
            '<button class="link-btn" type="button" data-remove="' + esc(p.uuid) + '">Remove<span class="visually-hidden"> ' + esc(p.name) + " from your wishlist</span></button>" +
          "</div>" +
        "</div>" +
      "</li>";
    }

    function render() {
      var st = ACC ? ACC.status() : { enabled: false, signedIn: false };
      var ids = ACC ? ACC.wishlist.ids() : [];
      var byId = {};
      PRODUCTS.forEach(function (p) { if (p.uuid) byId[p.uuid] = p; });
      var items = ids.map(function (id) { return byId[id]; }).filter(Boolean);   // only pieces still on the shop
      var gone = ids.length - items.length;
      var loading = ACC && ACC.wishlist.loading();

      var note = st.signedIn
        ? "Saved to your account, so it's on every device you sign in on."
        : st.enabled
          ? 'Saved on this device. <a href="account.html?next=wishlist.html">Sign in</a> to keep it on all your devices.'
          : "Saved on this device, in this browser.";
      var html =
        '<div class="wish-head">' +
          '<header class="page__head">' +
            '<p class="eyebrow">Saved for later</p>' +
            '<h1 class="page__title" tabindex="-1">My wishlist.</h1>' +
            '<p class="page__lead">' + note + "</p>" +
          "</header>" +
          (items.length && !loading
            ? '<a class="btn btn--solid btn--lg" href="' + esc(waLink(wholeMessage(items))) + '" target="_blank" rel="noopener">' + icon("wa") + "Send my whole wishlist on WhatsApp</a>"
            : "") +
        "</div>";

      if (loading) {
        html += '<p class="wish-empty" role="status">Loading your wishlist…</p>';
      } else if (!items.length) {
        html += '<div class="wish-empty">' +
          "<p>Your wishlist is empty. Tap the heart on any piece to save it here, then order it on WhatsApp when you're ready.</p>" +
          '<a class="btn btn--solid" href="index.html#shop">Explore the collection</a></div>';
      } else {
        html += '<ul class="wish-list" aria-label="Saved pieces">' + items.map(itemHTML).join("") + "</ul>";
      }
      if (gone > 0 && !loading) {
        html += '<p class="wish-gone">' + (gone === 1 ? "1 piece you saved is" : gone + " pieces you saved are") +
          " no longer on the shop, so " + (gone === 1 ? "it isn't" : "they aren't") + " shown.</p>";
      }
      root.innerHTML = html;

      if (lastRemoved > -1) {
        var btns = $$("[data-remove]", root);
        var to = btns[Math.min(lastRemoved, btns.length - 1)] || $(".page__title", root);
        lastRemoved = -1;
        if (to) to.focus();
      }
    }

    root.addEventListener("click", function (e) {
      var b = e.target.closest("[data-remove]");
      if (!b || !ACC) return;
      lastRemoved = $$("[data-remove]", root).indexOf(b);
      ACC.wishlist.toggle(b.getAttribute("data-remove"));
    });

    if (ACC) {
      ACC.wishlist.onChange(render);
      ACC.onAuthChange(render);
    }
    render();
  }

  function relatedHTML(p) {
    var others = PRODUCTS.filter(function (x) { return x !== p; });
    others.sort(function (a, b) { return (b.category === p.category) - (a.category === p.category); });
    others = others.slice(0, 4);
    if (!others.length) return "";
    return '<section class="section section--alt related" aria-labelledby="related-title"><div class="container">' +
      '<p class="eyebrow">More to love</p><h2 class="section-title" id="related-title">You may also like.</h2>' +
      '<ul class="product-grid">' + others.map(cardHTML).join("") + "</ul></div></section>";
  }

  /* ---------- start ---------- */
  initCommon();
  showLoading();

  var finished = false;
  function fail(err) {
    if (finished) return;
    finished = true;
    clearTimeout(giveUp);
    if (abortLoad) abortLoad.abort();
    loadFailed(err);
  }
  // a very slow connection shouldn't leave the grey shapes up forever
  var giveUp = setTimeout(function () { fail(new Error("Timed out after " + LOAD_TIMEOUT_MS / 1000 + " s.")); }, LOAD_TIMEOUT_MS);

  function start() {
    if (finished) return;
    loadData().then(function () {
      if (finished) return;
      clearTimeout(giveUp);
      doneLoading();
      // before the pages are drawn, so the hearts show what's already saved
      if (ACC) ACC.start({ settings: SETTINGS_ROW, products: PRODUCTS, colours: HAS_COLOURS });
      if (CART) CART.start({
        settings: SETTINGS_ROW, products: PRODUCTS, whatsapp: SHOP.whatsapp, colours: HAS_COLOURS,
        helpers: { photoBox: photoBox, photoUrl: photoUrl, tone: tone, colourOf: colourOf, colourSizes: colourSizes, swatchDot: swatchDot, productUrl: productUrl }
      });
      initContact();
      initHome();
      initProduct();
      initWishlist();
      finished = true;
    }).catch(fail);
  }
  // supabase-js is loaded with "defer", so it's ready once the page has been read
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
