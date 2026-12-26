/* =====================================================================
   Curvana & Co — site code.
   You don't need to edit this file. Products, photos, prices, sizes and
   the site text live in the Supabase database (tables "products" and
   "site_settings"). The connection details are in js/supabase-config.js.

   every page   → the header (menu drawer, search), the footer, and the
                  category links in both, from the "categories" table.
   index.html   → home page: hero slides, "Just landed", the category
                  photos and Our story are filled in from the database.
   shop.html    → every piece (/shop), by category (/shop/dresses), new
                  (/shop/new), on sale (shop?sale=1) or a search (shop?q=linen).
                  The category addresses are served by worker.js (Cloudflare),
                  which also sends old ones (shop.html?category=dresses) on.
   size-guide.html → the size table, delivery, payment and exchanges,
                  from the settings.
   product.html → one page for every product, at its own address
                  (/product/verona-co-ord-set). worker.js serves it with the
                  product's title and details for Google, and sends old links
                  (product.html?id=…, old addresses) on.
   wishlist.html → the pieces saved with the heart (see js/account.js).
   bag.html, checkout.html, order.html → the bag, checkout and order
                  confirmation (see js/cart.js).
   account.html, privacy.html, terms.html → only the header, footer and
                  contact details come from here; js/account.js does the rest.
   returns.html → the same, and the exchange policy from the settings.

   While the data loads, the pages show grey placeholder shapes. If the
   database can't be reached, they show a short message with a WhatsApp
   button, so customers can still order.
   ===================================================================== */
(function () {
  "use strict";

  document.documentElement.classList.add("js");

  /* filled in by loadData() from the database */
  var SITE = {}, SHOP = {}, PRODUCTS = [], SIZE_GUIDE = [], SETTINGS_ROW = {}, CATEGORIES = [];

  /* wishlist and customer accounts (js/account.js); the shop still works without it */
  var ACC = window.CurvanaAccount || null;
  /* the bag and checkout (js/cart.js) */
  var CART = window.CurvanaCart || null;
  function heart(p, variant) { return ACC && p.uuid ? ACC.heart(p.uuid, p.name, variant) : ""; }

  var CFG = window.CURVANA_SUPABASE || {};
  /* give up and show the "couldn't load" message after this long */
  var LOAD_TIMEOUT_MS = 15000;

  /* The sizes on the shop, in order. From the "sizes" table once
     supabase/20_sizes.sql is run (visitors only ever get the sizes that are
     switched on, so a hidden size never shows anywhere); these until then.
     loadData() fills the same array in place, so every list below follows. */
  var ALL_SIZES = ["L", "XL", "2XL", "3XL", "4XL"];
  var FIXED_RANGE = /\bL\s*(?:–|—|-|to)\s*4XL\b/g;     // the words the pages were written with
  /* label → UK size from the sizes list (20); null before 20 is run */
  var SIZE_UK = null;
  /* "L–4XL": the first and last size that are on, or Site settings → Size range text (20) */
  var SIZE_RANGE = "L–4XL";
  var TAGLINE = "Elegant plus-size fashion";
  function rangeOf(list) { return !list.length ? "" : list.length === 1 ? list[0] : list[0] + "–" + list[list.length - 1]; }
  /* the shop's own words, with the sizes and tagline as they are now:
     "{sizes}" (Our story, hero headlines …) and the old fixed "L–4XL" /
     "L to 4XL" become the range, "L, XL, 2XL, 3XL and 4XL" the sizes that
     are on, and "Elegant plus-size fashion" the tagline */
  function brandText(t) {
    return String(t == null ? "" : t)
      .replace(/\{sizes\}/gi, SIZE_RANGE)
      .replace(FIXED_RANGE, SIZE_RANGE)
      .replace(/\bL, XL, 2XL, 3XL and 4XL\b/g, listJoin(ALL_SIZES))
      .replace(/Elegant plus-size fashion/g, TAGLINE);
  }
  /* The UK size for each size until one is saved in the dashboard (Site
     settings → Size guide). A size guide row with no "uk" at all uses these;
     a UK size emptied and saved in the dashboard stays empty ("—"). */
  var UK_DEFAULTS = { L: "12", XL: "14", "2XL": "16", "3XL": "18", "4XL": "20" };

  /* site_settings.size_guide ([{"size":"L","uk":"12","bust":"42–44",…}, …])
     → one row per size, always in the order L … 4XL */
  function sizeGuideFrom(list) {
    list = Array.isArray(list) ? list : [];
    var text = function (v) { return v == null ? "" : String(v).trim(); };
    return ALL_SIZES.map(function (size) {
      var r = list.filter(function (g) { return g && typeof g === "object" && g.size === size; })[0] || {};
      var uk = SIZE_UK ? text(SIZE_UK[size]) : Object.prototype.hasOwnProperty.call(r, "uk") ? text(r.uk) : (UK_DEFAULTS[size] || "");
      return { size: size, uk: uk.replace(/^uk\s*/i, ""), bust: text(r.bust), waist: text(r.waist), hip: text(r.hip) };
    });
  }
  /* "14" for size XL, or "" when no UK size is filled in */
  function ukSize(size) {
    var row = (SIZE_GUIDE.length ? SIZE_GUIDE : sizeGuideFrom(null)).filter(function (r) { return r.size === size; })[0];
    return row ? row.uk : "";
  }
  /* the note under every product's details, until one is saved in the
     dashboard (Site settings → Colour note, supabase/11_colour_note.sql) */
  var COLOUR_NOTE_DEFAULT = "Please note: colours may look slightly different from the photos because of lighting and screen settings.";
  /* that note, with a small "i" in a circle in front; "" when it's switched off */
  /* an accordion (product page and quick view: css/buy.css) */
  function acc(title, body, open) {
    return '<details class="acc"' + (open ? " open" : "") + "><summary>" + title + icon("plus") + '</summary><div class="acc-body">' + body + "</div></details>";
  }
  /* "Pay by bank transfer.": only the ways that are on (Site settings → Checkout) */
  function payWords() {
    var on = SITE.paymentMethods || ["bank"];
    var ways = [["cod", "cash on delivery"], ["bank", "bank transfer"]].filter(function (w) { return on.indexOf(w[0]) > -1; }).map(function (w) { return w[1]; });
    return ways.length ? "Pay by " + ways.join(" or ") + "." : "We agree payment with you on WhatsApp.";
  }
  /* "Delivery, payment & exchanges" (product page and quick view), from Site settings */
  function deliveryAcc() {
    return acc(has(SITE.exchangePolicy) ? "Delivery, payment &amp; exchanges" : "Delivery &amp; payment",
      "<p>We deliver islandwide across Sri Lanka. " + payWords() + "</p>" +
      (has(SITE.deliveryCharge) ? "<p><b>Delivery charge:</b> " + esc(SITE.deliveryCharge) + "</p>" : "") +
      (has(SITE.deliveryTime) ? "<p><b>Delivery time:</b> " + esc(SITE.deliveryTime) + "</p>" : "") +
      "<p>After you message us, we'll confirm availability, the delivery charge and your address before anything is sent.</p>" +
      (has(SITE.exchangePolicy) ? '<p class="policy__title"><b>Exchanges</b></p>' + policyHTML(SITE.exchangePolicy) : ""));
  }
  function colourNoteHTML() {
    if (!has(SITE.colourNote)) return "";
    return '<p class="colour-note">' +
      '<svg class="colour-note__icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.75" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M8 7v4.25" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><circle cx="8" cy="4.9" r="0.8" fill="currentColor"/></svg>' +
      "<span>" + esc(SITE.colourNote) + "</span></p>";
  }
  /* the ✓ lines on the product page, until they're saved in the dashboard
     (Site settings → Product page ticks, supabase/12_product_details.sql) */
  var TICK_LINES_DEFAULT = ["Islandwide delivery across Sri Lanka", "Easy ordering and quick replies on WhatsApp"];
  function tickLinesHTML() {
    // a line that offers cash on delivery while it's switched off (Site settings → Checkout) shows the ways that are on
    var codOn = (SITE.paymentMethods || []).indexOf("cod") > -1;
    var lines = (SITE.tickLines || []).map(function (t) { return !codOn && /cash on delivery|\bCOD\b/i.test(t) ? payWords().replace(/\.$/, "") : t; });
    if (!lines.length) return "";
    var tick = '<svg class="ticks__icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3 8.4l3.1 3.1L13 4.6" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return '<ul class="ticks">' + lines.map(function (t) { return "<li>" + tick + "<span>" + esc(t) + "</span></li>"; }).join("") + "</ul>";
  }
  /* The spec list under the buttons (product page and quick view), in the
     same style as the "COLOUR: BLACK" line above the sizes (.pick-label):
       OCCASION: … / FABRIC: … / FIT: … / WASH & CARE: …
       ABOUT THE MODEL
       HEIGHT – 5'5"
       WEARS 2XL (UK 16)  Size guide
       PRODUCT CODE: …
     Only what's filled in. "" when there's nothing. */
  function specLine(label, value) {
    return '<p class="pick-label spec__line">' + label + ': <span class="pick-label__value">' + esc(String(value).trim()) + "</span></p>";
  }
  function specListHTML(p) {
    var out = [["Occasion", p.occasion], ["Fabric", p.fabric], ["Fit", p.fit], ["Wash &amp; care", p.care]]
      .filter(function (r) { return has(r[1]); })
      .map(function (r) { return specLine(r[0], r[1]); });
    var model = modelHTML(p);
    if (model) out.push(model);
    if (has(p.code)) out.push(specLine("Product code", p.code));
    return out.length ? '<div class="spec">' + out.join("") + "</div>" : "";
  }
  /* "ABOUT THE MODEL", then "HEIGHT – 5'5"" and "WEARS 2XL (UK 16)" (with the
     UK size when one is filled in) and a small "Size guide" link */
  function modelHTML(p) {
    var m = p.model || {};
    var height = String(m.height || "").trim();
    var size = String(m.wearing || "").trim().replace(/^size\s+/i, "");
    var known = ALL_SIZES.filter(function (s) { return s.toLowerCase() === size.toLowerCase(); })[0];
    // a size that's switched off on the shop (Settings → Sizes) isn't named anywhere
    if (SIZE_UK && !known && /^[a-z0-9]{1,6}$/i.test(size)) size = "";
    if (!has(height) && !has(size)) return "";
    var uk = known ? ukSize(known) : "";
    var link = ' <a class="spec__link" href="' + page("size-guide.html") + '">Size guide</a>';
    var lines = [];
    if (has(height)) lines.push('<span class="pick-label__value spec__model-line">Height – ' + esc(height) + "</span>");
    if (has(size)) lines.push('<span class="pick-label__value spec__model-line">Wears ' + esc(known || size) + (has(uk) ? " (UK " + esc(uk) + ")" : "") + "</span>");
    lines[lines.length - 1] = lines[lines.length - 1].replace(/<\/span>$/, link + "</span>");   // on the same line, after the size
    return '<div class="spec__model"><p class="pick-label spec__line">About the model</p><p class="spec__model-lines">' + lines.join("") + "</p></div>";
  }

  /* a measurement as typed in the dashboard (inches: "42", "42-44", "42.5–44"),
     shown in inches or in cm (each number × 2.54, rounded to a whole cm).
     Ranges get a proper dash. Words are kept as they are. */
  function measureText(v, cm) {
    v = String(v || "").trim().replace(/(\d)\s*(?:-|–|—|to)\s*(?=\d)/gi, "$1–");
    return cm ? v.replace(/\d+(?:[.,]\d+)?/g, function (n) { return String(Math.round(parseFloat(n.replace(",", ".")) * 2.54)); }) : v;
  }
  /* Categories come from the "categories" table (dashboard → Categories).
     Until supabase/06_homepage.sql has made it, they're worked out from the
     products, in this order. */
  var DEFAULT_CATEGORY_ORDER = ["Dresses", "Tops", "Co-ord sets", "Pants", "Skirts", "Shirts", "Co-ords"];
  /* old links (index.html#shop-shirts, shop.html?category=co-ords) → where those pieces are now */
  var OLD_CATEGORY_SLUGS = { shirts: "tops", "co-ords": "co-ord-sets", coords: "co-ord-sets" };
  var TONES = ["var(--surface-photo-1)", "var(--surface-photo-2)", "var(--surface-photo-3)", "var(--surface-photo-4)"];
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  /* "" on normal pages, "/" on the 404 page (which can be shown at any address) */
  var ROOT = (function () {
    var l = document.querySelector('link[rel="stylesheet"][href*="tokens.css"]');
    return l ? l.getAttribute("href").replace(/css\/tokens\.css.*$/, "") : "";
  })();
  function page(file) { return ROOT + file; }
  var PAY_LABELS = { cod: "Cash on delivery", bank: "Bank transfer", whatsapp: "Agree on WhatsApp" };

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
    return isNaN(n) || n === 0 ? String(p) : "LKR " + n.toLocaleString("en-LK");
  }
  /* ---------- sale prices (07_discounts.sql) ----------
     A sale is on from its first day to its last day (both included), by
     the date in Sri Lanka. The database decides again when an order is
     placed, so this is only what the page shows. */
  function shopToday() {
    try { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" }).format(new Date()); }   // "2026-12-21"
    catch (e) { return new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10); }
  }
  function saleOn(r) {
    var price = Number(r.price), sale = Number(r.sale_price);
    if (!has(r.price) || !has(r.sale_price) || !(sale >= 1) || !(sale < price)) return false;
    var today = shopToday();
    return (!has(r.sale_starts) || String(r.sale_starts).slice(0, 10) <= today) &&
      (!has(r.sale_ends) || String(r.sale_ends).slice(0, 10) >= today);
  }
  /* "−20%": how much less the sale price is, rounded */
  function pctOff(was, now) { return Math.max(1, Math.round((was - now) / was * 100)); }
  /* the price of a piece: on sale, the old price crossed out, the sale price and "−20%".
     Screen readers hear "Sale price LKR 5,512, was LKR 6,890 (20% off)". */
  function priceHTML(p, cls) {
    if (!p.wasPrice) return '<p class="' + cls + '">' + esc(fmtPrice(p.price)) + "</p>";
    return '<p class="' + cls + ' price--sale">' +
      '<span class="visually-hidden">Sale price ' + esc(fmtPrice(p.price)) + ", was " + esc(fmtPrice(p.wasPrice)) + " (" + p.salePct + "% off)</span>" +
      '<span aria-hidden="true"><del class="price__was">' + esc(fmtPrice(p.wasPrice)) + '</del> <span class="price__now">' + esc(fmtPrice(p.price)) + "</span>" +
      ' <span class="price__pct">−' + p.salePct + "%</span></span></p>";
  }
  /* the same, in words for WhatsApp messages */
  function priceText(p) {
    if (!has(p.price)) return "";
    return fmtPrice(p.price) + (p.wasPrice ? " (sale, was " + fmtPrice(p.wasPrice) + ", −" + p.salePct + "%)" : "");
  }
  function waLink(text) { return "https://wa.me/" + SHOP.whatsapp + "?text=" + encodeURIComponent(text); }
  /* a product's link, /product/<slug> (worker.js); with ?colour=… when the product has more than one */
  function productUrl(p, colourId) {
    return page("product/" + encodeURIComponent(p.id)) +
      (has(colourId) && p.colours && p.colours.length > 1 ? "?colour=" + encodeURIComponent(colourId) : "");
  }
  /* the product this page is for: /product/<slug>, or the old product.html?id=<slug> */
  function productKey() {
    var m = location.pathname.match(/\/product\/([^\/]+)\/?$/);
    if (m) { try { return decodeURIComponent(m[1]).toLowerCase(); } catch (e) { return m[1].toLowerCase(); } }
    return (new URLSearchParams(location.search).get("id") || "").trim().toLowerCase();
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
    if (s.length === ALL_SIZES.length) return "Sizes " + SIZE_RANGE;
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
    return { src: photoUrl(ph.src), small: photoUrl(ph.small), w: ph.w, sw: ph.sw, alt: ph.alt || "", stock: !!ph.stock };
  }
  /* A home page photo, or null. Stock pictures are never shown: until your
     own photo is uploaded, the page shows a soft tinted shape instead. */
  function ownPhoto(ph) {
    if (!ph || typeof ph !== "object" || !has(ph.src) || ph.stock || /^\/?images\/stock\//.test(String(ph.src))) return null;
    var out = photo(ph);
    // its focus point (dashboard → Site photos & home page): the part that stays in view when it's cut to fit
    if (isPct(ph.fx) && isPct(ph.fy)) { out.fx = ph.fx; out.fy = ph.fy; }
    return out;
  }
  function isPct(n) { return typeof n === "number" && isFinite(n) && n >= 0 && n <= 100; }
  /* a link typed in the dashboard: only web addresses and pages on this site */
  function safeLink(v, fallback) {
    v = String(v == null ? "" : v).trim();
    if (!v) return fallback || "";
    if (/^https?:\/\//i.test(v) || /^(mailto:|tel:)/i.test(v)) return v;
    if (/^[a-z][a-z0-9+.-]*:/i.test(v) || /^\/\//.test(v)) return fallback || "";   // javascript:, data:, //other.site …
    return /^[\/#?]/.test(v) ? v : ROOT + v;      // "shop.html?…" works on the 404 page too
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
      businessAddress: r.business_address,      // (21); undefined before 21 is run
      deliveryCharge: r.delivery_charge, deliveryTime: r.delivery_time, exchangePolicy: r.exchange_policy,
      /* Our story's sentence, key words between *stars* (10); undefined before 10 is run */
      storyStatement: r.story_statement,
      storyImage: ownPhoto(r.story_image),
      /* the "NEW ARRIVAL" tile at the start of Just landed (08); none: a dark plain tile */
      newArrivalImage: ownPhoto(r.new_arrival_image),
      /* the hero slides; before 06 is run there are none, and the page shows one plain slide */
      heroSlides: (Array.isArray(r.hero_slides) ? r.hero_slides : []).filter(function (s) { return s && typeof s === "object"; }).map(function (s) {
        var image = ownPhoto(s.image);
        // slides saved before the focus point picker: "Keep in view" top / middle / bottom
        if (image && image.fx == null && (s.focus === "top" || s.focus === "bottom")) { image.fx = 50; image.fy = s.focus === "top" ? 0 : 100; }
        return { image: image, cta: String(s.cta || "").trim(), link: safeLink(s.link, page("shop.html")), headline: String(s.headline || "").trim() };
      }).filter(function (s) { return has(s.cta) || s.image; }),
      /* "or 3 × LKR … with Koko" on the product cards: Site settings → Koko instalments (06) */
      koko: r.koko_enabled === true,
      deliveryOptions: Array.isArray(r.delivery_options) ? r.delivery_options : null,
      paymentMethods: Array.isArray(r.payment_methods) ? r.payment_methods : null,
      /* the note under every product's details (11): before 11 is run there's no
         column and the usual text shows; emptied in the dashboard, it's hidden */
      colourNote: Object.prototype.hasOwnProperty.call(r, "colour_note") ? String(r.colour_note == null ? "" : r.colour_note).trim() : COLOUR_NOTE_DEFAULT,
      /* the ✓ lines on the product page (12): up to 3; TICK_LINES_DEFAULT before 12 is run */
      tickLines: (Object.prototype.hasOwnProperty.call(r, "tick_lines") ? (Array.isArray(r.tick_lines) ? r.tick_lines : []) : TICK_LINES_DEFAULT)
        .map(function (t) { return String(t == null ? "" : t).trim(); }).filter(Boolean).slice(0, 3),
      /* the size guide, one row per size with its UK size (UK_DEFAULTS until saved) */
      sizeGuide: sizeGuideFrom(r.size_guide)
    };
  }

  /* true once supabase/05_colour_variants.sql has been run (the products have a "colours" column) */
  var HAS_COLOURS = false;
  /* true once supabase/07_discounts.sql has been run (sale prices and promo codes) */
  var HAS_DISCOUNTS = false;
  /* true once supabase/16_product_tools.sql has been run ("Notify me when back in stock") */
  var HAS_RESTOCK = false;

  /* database row (products) → the shape the page code uses */
  function productFromRow(r) {
    var p = {
      id: r.slug,                       // its address: /product/<slug>
      uuid: r.id,                       // permanent id: the wishlist uses this, so it survives a slug change
      name: String(r.name || ""),
      category: r.category || "",
      createdAt: r.created_at || "",    // "Just landed" shows the newest first
      position: r.position == null ? Infinity : r.position,
      price: r.price,                   // null = "Price on request"; during a sale, the sale price
      wasPrice: null,                   // during a sale: the normal price
      salePct: 0,
      isNew: !!r.is_new,
      description: r.description || "",
      fabric: r.fabric || "",
      care: r.care || "",
      fit: r.fit || "",
      occasion: r.occasion || "",       // e.g. "Smart casual / Work wear" (12); none before 12 is run
      code: r.product_code || "",
      model: { height: r.model_height || "", wearing: r.model_size || "" },
      // the pieces picked in the dashboard for "You may also like" (22); none before 22 is run
      related: Array.isArray(r.related_ids) ? r.related_ids.map(String) : []
    };
    // on sale today: everything (cards, Koko, bag, checkout) uses the sale price
    if (saleOn(r)) {
      p.wasPrice = Number(r.price);
      p.price = Number(r.sale_price);
      p.salePct = pctOff(p.wasPrice, p.price);
    }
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
          return { src: photoUrl(ph.src), small: photoUrl(ph.small), w: ph.w || null, sw: ph.sw || null,
            alt: has(ph.alt) ? ph.alt : p.name + (name ? " in " + name : "") + ", photo " + (i + 1) };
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
    var cats = db.from("categories").select("name, slug, position, visible, image")
      .order("position", { ascending: true }).order("name", { ascending: true });
    // the sizes that are on the shop (20); before 20 is run there's no table: the usual five
    var sizes = db.from("sizes").select("label, uk, position").order("position", { ascending: true }).order("label", { ascending: true });
    if (abortLoad) {
      products = products.abortSignal(abortLoad.signal);
      settings = settings.abortSignal(abortLoad.signal);
      cats = cats.abortSignal(abortLoad.signal);
      sizes = sizes.abortSignal(abortLoad.signal);
    }
    sizes = sizes.then(function (r) { return r; }, function (e) { return { error: e }; });
    // before 06_homepage.sql is run there's no categories table: that's fine
    cats = cats.then(function (r) { return r; }, function (e) { return { error: e }; });

    return Promise.all([settings, products, cats, sizes]).then(function (res) {
      if (res[0].error) throw res[0].error;
      if (res[1].error) throw res[1].error;
      var catRows = res[2].error ? null : res[2].data;
      if (res[2].error && !/PGRST205|42P01|schema cache|does not exist/i.test(String(res[2].error.code || "") + " " + String(res[2].error.message || ""))) {
        throw res[2].error;   // a real connection problem, not a missing table
      }

      var missing = function (e) { return /PGRST205|42P01|schema cache|does not exist/i.test(String(e.code || "") + " " + String(e.message || "")); };
      if (res[3].error && !missing(res[3].error)) throw res[3].error;
      if (!res[3].error && Array.isArray(res[3].data)) {
        var on = res[3].data.filter(function (r) { return r && /^[A-Z0-9]{1,6}$/.test(String(r.label)); });
        ALL_SIZES.length = 0;
        SIZE_UK = {};
        on.forEach(function (r) { ALL_SIZES.push(String(r.label)); SIZE_UK[r.label] = String(r.uk == null ? "" : r.uk).trim(); });
      }
      var row0 = res[0].data || {};
      SIZE_RANGE = has(row0.size_range_text) ? String(row0.size_range_text).trim() : (rangeOf(ALL_SIZES) || SIZE_RANGE);
      if (has(row0.tagline)) TAGLINE = String(row0.tagline).trim();

      SETTINGS_ROW = res[0].data || {};
      SITE = settingsFromRow(res[0].data);
      SHOP = {
        whatsapp: waIntl(SITE.whatsapp) || FALLBACK_WA,
        email: has(SITE.email) ? String(SITE.email).trim() : "",
        instagram: igHandle(SITE.instagram)
      };
      SIZE_GUIDE = SITE.sizeGuide;
      HAS_COLOURS = (res[1].data || []).some(function (r) { return r && Object.prototype.hasOwnProperty.call(r, "colours"); });
      HAS_DISCOUNTS = (res[1].data || []).some(function (r) { return r && Object.prototype.hasOwnProperty.call(r, "sale_price"); });
      HAS_RESTOCK = (res[1].data || []).some(function (r) { return r && Object.prototype.hasOwnProperty.call(r, "publish_at"); });
      PRODUCTS = (res[1].data || []).filter(function (r) { return r && has(r.slug) && has(r.name); }).map(productFromRow);
      CATEGORIES = categoriesFrom(catRows);
    });
  }

  /* the page's own words with the sizes and tagline as they are now (worker.js
     writes the same into the pages it sends, for link previews and Google):
     [data-size-range] → "S–4XL", [data-tagline] → the tagline, and the
     title and descriptions */
  function applyBrand() {
    $$("[data-size-range]").forEach(function (el) { el.textContent = SIZE_RANGE; });
    $$("[data-size-list]").forEach(function (el) { el.textContent = listJoin(ALL_SIZES); });
    $$("[data-tagline]").forEach(function (el) { el.textContent = TAGLINE; });
    document.title = brandText(document.title);
    $$('meta[name="description"], meta[property^="og:"], meta[name^="twitter:"]').forEach(function (m) {
      var c = m.getAttribute("content"), n = c && brandText(c);
      if (c && n !== c) m.setAttribute("content", n);
    });
  }

  /* the categories: from the table (in its order), or, before 06 is run,
     the ones the products use */
  function categoriesFrom(rows) {
    if (Array.isArray(rows)) {
      return rows.filter(function (r) { return r && has(r.name) && has(r.slug); }).map(function (r) {
        return { name: String(r.name), slug: String(r.slug), visible: r.visible !== false, image: ownPhoto(r.image) };
      });
    }
    var found = [];
    PRODUCTS.forEach(function (p) { if (has(p.category) && found.indexOf(p.category) < 0) found.push(p.category); });
    found.sort(function (a, b) {
      var ia = DEFAULT_CATEGORY_ORDER.indexOf(a), ib = DEFAULT_CATEGORY_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
    });
    return found.map(function (n) { return { name: n, slug: slug(n), visible: true, image: null }; });
  }
  function visibleCategories() { return CATEGORIES.filter(function (c) { return c.visible; }); }
  function categoryByName(name) {
    for (var i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i].name === name) return CATEGORIES[i];
    return null;
  }
  function categoryBySlug(s) {
    s = String(s || "").toLowerCase();
    var find = function (x) { for (var i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i].slug === x) return CATEGORIES[i]; return null; };
    return find(s) || (OLD_CATEGORY_SLUGS[s] ? find(OLD_CATEGORY_SLUGS[s]) : null);
  }
  /* a category's own page: /shop/dresses (served by worker.js on Cloudflare) */
  function categoryUrl(name) {
    var c = categoryByName(name);
    return categoryPage(c ? c.slug : slug(name));
  }
  function categoryPage(categorySlug) { return page("shop/" + encodeURIComponent(categorySlug)); }
  var NEW_IN_URL = "shop/new";

  /* ---------- for Google: titles, descriptions and breadcrumbs ---------- */
  var SITE_URL = String(CFG.siteUrl || "https://curvanaco.lk").replace(/\/+$/, "");
  function shopDescription() { return "Shop Curvana & Co: smart-casual dresses, tops, co-ord sets, pants and skirts in sizes " + SIZE_RANGE + ". Islandwide delivery in Sri Lanka."; }
  function setHead(sel, attr, value, make) {
    var el = document.head.querySelector(sel);
    if (!el && make) { el = make(); document.head.appendChild(el); }
    if (el) el.setAttribute(attr, value);
  }
  function setCanonical(url) {
    setHead('link[rel="canonical"]', "href", url, function () { var l = document.createElement("link"); l.rel = "canonical"; return l; });
    setHead('meta[property="og:url"]', "content", url);
  }
  function setDescription(text) {
    setHead('meta[name="description"]', "content", text);
    setHead('meta[property="og:description"]', "content", text);
  }
  /* the BreadcrumbList Google reads (Home › Shop › Dresses …); [[name, url], …], or null to take it away */
  function setBreadcrumb(steps) {
    var el = document.getElementById("ld-breadcrumb");
    if (!steps) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement("script"); el.type = "application/ld+json"; el.id = "ld-breadcrumb"; document.head.appendChild(el); }
    el.textContent = JSON.stringify({
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: steps.map(function (s, i) { return { "@type": "ListItem", position: i + 1, name: s[0], item: s[1] }; })
    }).replace(/</g, "\\u003c");
  }
  /* the shop page's title, description, canonical address and breadcrumb.
     The same words as metaFor() in worker.js, which writes them into the
     page before it's sent (so Google sees them without running this). */
  function shopMeta(st) {
    var title, desc = shopDescription(), canon = SITE_URL + "/shop", crumb = null;
    if (st.q) title = "Search: " + st.q + " — Curvana & Co";
    else if (st.sale) title = "Sale — Curvana & Co";
    else if (st.isNew) {
      title = "New in: plus-size clothing — Curvana & Co";
      desc = "The newest smart-casual plus-size pieces in sizes " + SIZE_RANGE + ", made in Sri Lanka.";
      canon = SITE_URL + "/shop/new"; crumb = "New in";
    } else if (st.cat) {
      title = "Plus-size " + st.cat.name + " — Curvana & Co";
      desc = "Smart-casual plus-size " + st.cat.name.toLowerCase() + " in sizes " + SIZE_RANGE + ", made in Sri Lanka.";
      if (desc.length > 155) desc = "Smart-casual plus-size clothing in sizes " + SIZE_RANGE + ", made in Sri Lanka.";
      canon = SITE_URL + "/shop/" + encodeURIComponent(st.cat.slug); crumb = st.cat.name;
    } else title = "Shop — Curvana & Co";
    document.title = title;
    setHead('meta[property="og:title"]', "content", title);
    setDescription(desc);
    setCanonical(canon);
    setBreadcrumb(crumb ? [["Home", SITE_URL + "/"], ["Shop", SITE_URL + "/shop"], [crumb, canon]] : null);
  }

  /* ---------- loading state: grey shapes where the content will go ---------- */
  var STATUS_LOADING = '<p class="visually-hidden" role="status" data-load-status>Loading the collection…</p>';

  function skeletonCard() {
    return '<li class="product-card sk-card" aria-hidden="true">' +
      '<div class="product-card__media sk"></div>' +
      '<div class="product-card__body"><span class="sk sk-line sk-line--name"></span><span class="sk sk-line sk-line--price"></span></div>' +
      "</li>";
  }
  function repeat(s, n) { return new Array(n + 1).join(s); }

  function showLoading() {
    /* shop page */
    var grid = $("#grid"), filters = $("#shopFilters");
    if (grid) {
      grid.innerHTML = repeat(skeletonCard(), 4);
      grid.insertAdjacentHTML("beforebegin", STATUS_LOADING);
      $("#shop").setAttribute("aria-busy", "true");
    }
    if (filters) filters.innerHTML = repeat('<li aria-hidden="true"><span class="sk sk-line sk-line--tab"></span></li>', 4);

    /* home page: the tinted shapes are already in the page; "Just landed" gets card shapes */
    var landed = $("#landedTrack");
    if (landed) {
      document.body.classList.add("is-loading");
      landed.innerHTML = repeat(skeletonCard(), 6);
      landed.insertAdjacentHTML("beforebegin", STATUS_LOADING.replace("the collection", "the newest pieces"));
      $("#new").setAttribute("aria-busy", "true");
    }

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

    var errorBox = '<li class="empty-note load-error" role="alert">' +
      box("h3", "The collection didn't load.",
        "Please check your internet connection and try again. You can still order: message us on WhatsApp and we'll help you choose.",
        "Hi Curvana & Co! I'd like to see the collection and place an order.", "Order on WhatsApp") +
      "</li>";

    /* shop page */
    var grid = $("#grid");
    if (grid) {
      $("#shopFilters").innerHTML = "";
      grid.innerHTML = errorBox;
    }

    /* home page: the hero, categories and photos keep their tinted blocks and
       links; "Just landed" says what happened */
    var landed = $("#landedTrack");
    if (landed) {
      document.body.classList.remove("is-loading");
      landed.innerHTML = errorBox;
      $$("[data-landed-prev], [data-landed-next]").forEach(function (b) { b.hidden = true; });
    }

    /* product page: the link still says which piece, so put it in the message */
    var root = $("#product");
    if (root) {
      document.title = brandText(document.title);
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

  /* ================= EVERY PAGE: header, menu drawer, search, footer ================= */
  function initCommon() {
    /* --- the menu drawer (a <dialog>: the browser keeps the focus inside it, and Escape closes it) --- */
    var drawer = $("[data-drawer]"), opener = $("[data-drawer-open]");
    if (drawer && opener && typeof drawer.showModal === "function") {
      var openDrawer = function () {
        closeSearch(false);
        drawer.showModal();
        opener.setAttribute("aria-expanded", "true");
        $("[data-drawer-close]", drawer).focus();
      };
      opener.addEventListener("click", openDrawer);
      $("[data-drawer-close]", drawer).addEventListener("click", function () { drawer.close(); });
      drawer.addEventListener("close", function () {
        opener.setAttribute("aria-expanded", "false");
        if (!drawer.dataset.leaving) opener.focus();
        delete drawer.dataset.leaving;
      });
      drawer.addEventListener("click", function (e) {
        // a click on the dimmed page beside the drawer closes it
        if (e.target === drawer) { drawer.close(); return; }
        // a link to a part of this page (#about): close first, so the page can scroll there
        var a = e.target.closest("a[href]");
        if (a && a.hash && a.pathname === location.pathname) { drawer.dataset.leaving = "1"; drawer.close(); }
      });
      // Tab past the last link goes back to the X (and Shift+Tab from the X to the last link),
      // so the keyboard never leaves the open menu
      drawer.addEventListener("keydown", function (e) {
        if (e.key !== "Tab") return;
        var stops = $$("a[href], button:not([disabled])", drawer).filter(function (el) { return el.getClientRects().length; });
        if (!stops.length) return;
        var first = stops[0], last = stops[stops.length - 1];
        if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      });
    } else if (opener) {
      // a very old browser without <dialog>: the menu button opens the shop
      opener.addEventListener("click", function () { location.href = page("shop.html"); });
    }
    markCurrentLinks();

    /* --- search: a box under the header; it opens the shop with the results --- */
    var toggle = $("[data-search-toggle]"), form = $("[data-search]");
    function closeSearch(focusBack) {
      if (!form || form.hidden) return;
      form.hidden = true;
      toggle.setAttribute("aria-expanded", "false");
      if (focusBack) toggle.focus();
    }
    if (toggle && form) {
      toggle.addEventListener("click", function () {
        if (!form.hidden) { closeSearch(true); return; }
        form.hidden = false;
        toggle.setAttribute("aria-expanded", "true");
        var q = new URLSearchParams(location.search).get("q");
        var input = $("input", form);
        if (q && !input.value) input.value = q;
        input.focus();
      });
      form.addEventListener("keydown", function (e) { if (e.key === "Escape") closeSearch(true); });
      form.addEventListener("submit", function (e) {
        var input = $("input", form);
        if (!input.value.trim()) { e.preventDefault(); input.focus(); }
      });
    }
    initHeroHeader();

    $$("[data-year]").forEach(function (el) { el.textContent = new Date().getFullYear(); });
  }

  /* aria-current="page" on the menu and footer links to the page that's open */
  function markCurrentLinks() {
    function norm(a) { return a.pathname.replace(/\/index(\.html)?$/, "/").replace(/\.html$/, "") + a.search; }
    var here = norm(location);
    $$("[data-drawer] a[href], .site-footer a[href]").forEach(function (a) {
      if (a.hash || a.target) return;
      if (norm(a) === here) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
  }

  /* the category links in the menu drawer and the footer's Shop column */
  function renderCategoryLinks() {
    var cats = visibleCategories();
    if (!cats.length) return;
    $$("[data-category-links]").forEach(function (ul) {
      var footer = ul.getAttribute("data-category-links") === "footer";
      ul.innerHTML = (footer ? '<li><a href="' + page(NEW_IN_URL) + '">New in</a></li>' : "") +
        cats.map(function (c) {
          return '<li><a href="' + categoryPage(c.slug) + '">' + esc(c.name) + "</a></li>";
        }).join("");
    });
    markCurrentLinks();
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
      // links that are only an icon (the contact block): the address changes, the icon stays
      $$("[data-email-link]").forEach(function (a) { a.href = "mailto:" + SHOP.email; });
    }
    if (SHOP.instagram) {
      $$("[data-instagram]").forEach(function (a) { a.href = instagramUrl(); });
      $$("[data-instagram-handle]").forEach(function (el) { el.textContent = "@" + SHOP.instagram; });
    }
    // the business address (footer, terms, returns): hidden while it's empty
    if (has(SITE.businessAddress)) {
      $$("[data-business-address]").forEach(function (el) { el.textContent = String(SITE.businessAddress).trim(); el.hidden = false; });
      $$("[data-business-row]").forEach(function (el) { el.hidden = false; });
    }
    // the "Gift cards" links in the menu and footer: only while they're on sale (23)
    $$("[data-gift-link]").forEach(function (el) { el.hidden = !(SETTINGS_ROW && SETTINGS_ROW.gift_cards_on === true); });
    renderCategoryLinks();
  }
  function instagramUrl() { return "https://www.instagram.com/" + encodeURIComponent(SHOP.instagram || "curvana.co") + "/"; }

  /* ---------- product card (home page, shop, "you may also like") ----------
     Photo, the name in capitals, "LKR" price, the optional Koko line (Site
     settings → Koko instalments) and the colours as small squares. The
     name's link covers the whole card; the heart sits above it. */
  function swatchSq(c) {
    return '<span class="swatch-sq' + (has(c.hex) ? "" : " swatch-sq--none") + '"' +
      (has(c.hex) ? ' style="--sw:' + c.hex + '"' : "") + (has(c.name) ? ' title="' + esc(c.name) + '"' : "") + ' aria-hidden="true"></span>';
  }
  /* "or 3 × LKR 1,650.00 with Koko": the price split in three, to the cent */
  function kokoHTML(price) {
    if (!SITE.koko || !has(price)) return "";
    var n = Number(String(price).replace(/[^\d.]/g, ""));
    if (!n || isNaN(n)) return "";
    var part = (Math.round(n / 3 * 100) / 100).toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return '<p class="product-card__koko">or 3 × <b>LKR ' + part + "</b> with Koko</p>";
  }
  /* A product photo uploaded since the card copies were added has two
     files: the full photo (up to 2000 px on the long side) and an 800-px-wide
     copy. srcset lets each screen take the smallest one that is still sharp
     (on a 2× or 1.5× screen a card needs about 450–650 px); older photos
     have only the full file and use it. */
  var CARD_SIZES = "(max-width: 47.99em) 50vw, (max-width: 63.99em) 33vw, 25vw";
  var RAIL_SIZES = "(max-width: 47.99em) 60vw, (max-width: 63.99em) 38vw, 25vw";      // cards in a sideways row
  function cardSrcset(ph, sizes) {
    if (!has(ph.small) || ph.small === ph.src || !ph.sw) return "";
    return ' srcset="' + esc(ph.small) + " " + ph.sw + "w, " + esc(ph.src) + " " + (ph.w || 1600) + 'w" sizes="' + esc(sizes || CARD_SIZES) + '"';
  }
  /* The second photo of a card (or wishlist row), shown when a mouse points at
     it. It has no src until then (data-src), so it costs nothing on phones or
     until someone actually hovers: see initPhotoSwap. */
  function swapImg(ph2, sizes) {
    if (!ph2 || !has(ph2.src)) return "";
    var set = cardSrcset(ph2, sizes).replace(" srcset=", " data-srcset=").replace(" sizes=", " data-sizes=");
    return '<img class="swap-photo" data-src="' + esc(ph2.src) + '"' + set + ' alt="" decoding="async" aria-hidden="true">';
  }
  function cardHTML(p, o) {
    o = o && typeof o === "object" && !Array.isArray(o) ? o : {};     // also used as list.map(cardHTML)
    var out = !inStock(p).length, isNew = p.isNew && !out, sale = !!p.wasPrice && !out;
    var url = productUrl(p), cs = (p.colours || []).filter(function (c) { return has(c.name) || has(c.hex); }), SHOWN = 6;
    var ph = (p.photos || [])[0];
    var names = cs.map(function (c) { return c.name; }).filter(has);
    var colours = cs.length
      ? '<p class="product-card__colours">' +
          (names.length ? '<span class="visually-hidden">' + (cs.length > 1 ? cs.length + " colours: " : "Colour: ") + esc(listJoin(names)) + "</span>" : "") +
          cs.slice(0, SHOWN).map(swatchSq).join("") +
          (cs.length > SHOWN ? '<span class="product-card__more" aria-hidden="true">+' + (cs.length - SHOWN) + "</span>" : "") + "</p>"
      : "";
    var ph2 = ph && has(ph.src) ? (p.photos || [])[1] : null;
    return '<li class="product-card"' + (ph2 && has(ph2.src) ? " data-swap" : "") + ">" +
      '<div class="product-card__media">' +
        (ph && has(ph.src) ? '<img src="' + esc(ph.src) + '"' + cardSrcset(ph, o.sizes) + ' alt="" loading="lazy" decoding="async" onerror="this.remove()">' : "") +
        swapImg(ph2, o.sizes) +
        // opens the quick view (colour, size, Add to bag) on the same page: shown when a mouse points at the card or the keyboard reaches it
        '<button class="product-card__choose" type="button" data-quick="' + esc(p.id) + '">Choose options<span class="visually-hidden">: ' + esc(p.name) + "</span></button>" +
        (sale || isNew || out ? '<span class="product-card__tags" aria-hidden="true">' +
          (sale ? '<span class="product-card__tag product-card__tag--sale">Sale</span>' : "") +
          (isNew ? '<span class="product-card__tag">New</span>' : "") +
          (out ? '<span class="product-card__tag product-card__tag--out">Sold out</span>' : "") +
        "</span>" : "") +
      "</div>" +
      heart(p) +
      '<div class="product-card__body">' +
        '<h3 class="product-card__name"><a href="' + url + '">' + (sale ? '<span class="visually-hidden">Sale: </span>' : "") +
          (isNew ? '<span class="visually-hidden">New: </span>' : "") + esc(p.name) +
          (out ? '<span class="visually-hidden"> (sold out)</span>' : "") + "</a></h3>" +
        priceHTML(p, "product-card__price") +
        kokoHTML(p.price) +
        colours +
      "</div>" +
    "</li>";
  }

  /* ---------- a photo uploaded in the dashboard: a small and a large size, lazy unless it's at the top ---------- */
  function imgTag(ph, o) {
    o = o || {};
    if (!ph || !has(ph.src)) return "";
    var both = has(ph.small) && ph.small !== ph.src;
    return '<img src="' + esc(ph.src) + '"' +
      (both ? ' srcset="' + esc(ph.small) + " " + (ph.sw || 800) + "w, " + esc(ph.src) + " " + (ph.w || 1600) + 'w" sizes="' + esc(o.sizes || "100vw") + '"' : "") +
      ' alt="' + esc(o.alt != null ? o.alt : ph.alt || "") + '"' +
      // the focus point set in the dashboard: that part of the photo stays in view however it's cut
      (isPct(ph.fx) && isPct(ph.fy) ? ' style="object-position:' + ph.fx + "% " + ph.fy + '%"' : "") +
      (o.eager ? ' fetchpriority="high"' : ' loading="lazy"') + ' decoding="async" onerror="this.remove()">';
  }
  function newestFirst(a, b) {
    var t = String(b.createdAt).localeCompare(String(a.createdAt));     // the database's dates sort as text
    return t || (a.position === b.position ? 0 : a.position < b.position ? -1 : 1);
  }

  /* ---------- product cards: the second photo on hover (mouse only) ----------
     The first time a mouse points at a card (or the card's link gets keyboard
     focus), its second photo starts loading; once loaded it fades in over the
     first while the mouse is there (CSS: .swap-photo.is-ready). Phones and
     touch screens never load it. */
  function initPhotoSwap() {
    var mouse = window.matchMedia && matchMedia("(hover: hover) and (pointer: fine)");
    function load(box) {
      var img = box && box.querySelector(".swap-photo:not([src])");
      if (!img || !mouse || !mouse.matches) return;
      img.onload = function () { img.classList.add("is-ready"); };
      img.onerror = function () { img.remove(); };
      if (img.dataset.srcset) { img.sizes = img.dataset.sizes || ""; img.srcset = img.dataset.srcset; }
      img.src = img.dataset.src;
    }
    document.addEventListener("pointerover", function (e) {
      if (e.pointerType === "mouse") load(e.target.closest && e.target.closest("[data-swap]"));
    }, { passive: true });
    document.addEventListener("focusin", function (e) { load(e.target.closest && e.target.closest("[data-swap]")); });
  }
  initPhotoSwap();

  /* ---------- scroll motion (home page and shop page) ----------
     Section headings, product cards, category tiles, the New arrival tile,
     Our story's text and the contact block fade in and rise 24px the first
     time they scroll into view (CSS: .rv → .rv-in), a row of them one after
     another (90ms apart, never more than 0.5s for the last). Only things that
     start below the screen are hidden, so the page never opens empty. Product
     and category photos that still have to load fade in once they're in
     (.img-fade); photos already in the browser's cache just show.
     No scroll listeners: one IntersectionObserver, and a MutationObserver
     that prepares cards as the page draws them (before they're painted).
     Nothing of this happens without JavaScript or with reduced motion. */
  var MOTION = !reduceMotion && "IntersectionObserver" in window && "MutationObserver" in window;
  if (MOTION) document.documentElement.classList.add("motion");
  function initMotion() {
    var main = $("main");
    if (!MOTION || !main || !($("#hero") || $(".shop-page"))) return;
    var REVEAL = ".home-head, .product-card, .landed-tile, .cat-grid > li, .story .reveal, .contact__box";
    var IMG = ".product-card__media > img:not(.swap-photo), .cat-tile__img img, .landed-tile__media img";
    var STEP = 90, MAX_WAIT = 500;
    // the huge top margin counts everything above the screen as seen, so fast
    // scrolling (or jumping to the end) never leaves anything invisible behind
    var io = new IntersectionObserver(seen, { rootMargin: "100000px 0px -4% 0px", threshold: 0.05 });

    function show(el, delay) {
      if (!el.classList.contains("rv") || el.classList.contains("rv-in")) return;
      if (delay) el.style.transitionDelay = delay + "ms";
      el.classList.add("rv-in");
      var timer = setTimeout(done, delay + 1300);
      function done() {
        clearTimeout(timer);
        el.removeEventListener("transitionend", end);
        el.classList.remove("rv", "rv-in");          // back to its own styles (and no will-change)
        el.style.transitionDelay = "";
      }
      function end(e) { if (e.target === el && e.propertyName === "opacity") done(); }
      el.addEventListener("transitionend", end);
    }
    function seen(entries) {
      var groups = [];
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        io.unobserve(e.target);
        // a sideways row (Just landed) comes in as one: all its waiting cards, in order
        var items = e.target.classList.contains("landed__viewport") ? $$(".rv", e.target) : [e.target];
        items.forEach(function (el) {
          var g = groups.filter(function (x) { return x.parent === el.parentNode; })[0];
          if (!g) groups.push(g = { parent: el.parentNode, items: [] });
          g.items.push(el);
        });
      });
      groups.forEach(function (g) {
        var pos = g.items.map(function (el) { var r = el.getBoundingClientRect(); return { el: el, top: Math.round(r.top), left: r.left }; });
        pos.sort(function (a, b) { return a.top - b.top || a.left - b.left; });
        var step = pos.length > 1 ? Math.min(STEP, MAX_WAIT / (pos.length - 1)) : 0;
        pos.forEach(function (x, i) { show(x.el, Math.round(i * step)); });
      });
    }
    // hide (and watch) only what starts below the screen; read every position first, then write
    function prepare(list) {
      var plan = list.map(function (el) {
        var row = el.parentNode && el.parentNode.classList && el.parentNode.classList.contains("landed__track") ? el.closest(".landed__viewport") : null;
        var r = (row || el).getBoundingClientRect();
        return { el: el, row: row, wait: r.top >= innerHeight && (r.width > 0 || r.height > 0) };
      });
      plan.forEach(function (x) {
        if (!x.wait) return;
        x.el.classList.add("rv");
        io.observe(x.row || x.el);
      });
    }
    function prepImg(img) {
      if (img.complete && img.naturalWidth) return;      // already loaded (or cached): just show it
      img.classList.add("img-fade");
      img.addEventListener("load", function () { img.classList.add("is-loaded"); }, { once: true });
    }
    function scan(nodes) {
      var els = [], imgs = [];
      nodes.forEach(function (n) {
        if (n.nodeType !== 1) return;
        if (n.matches(REVEAL)) els.push(n);
        els.push.apply(els, $$(REVEAL, n));
        if (n.matches(IMG)) imgs.push(n);
        imgs.push.apply(imgs, $$(IMG, n));
      });
      els = els.filter(function (el) { if (el.__rv) return false; el.__rv = true; return true; });
      imgs.forEach(function (im) { if (!im.__fade) { im.__fade = true; prepImg(im); } });
      if (els.length) prepare(els);
    }
    scan([main]);
    new MutationObserver(function (muts) {
      var added = [];
      muts.forEach(function (m) { for (var i = 0; i < m.addedNodes.length; i++) added.push(m.addedNodes[i]); });
      if (added.length) scan(added);
    }).observe(main, { childList: true, subtree: true });
  }

  /* ================= HOME PAGE ================= */

  /* links to the old home page sections still work: index.html#shop-dresses → the shop,
     #size-guide → the size guide, #delivery → delivery on the size guide page */
  function redirectOldHomeLinks() {
    if (!$("#hero")) return false;
    var h = "";
    try { h = decodeURIComponent(location.hash.slice(1)); } catch (e) { return false; }
    if (h === "shop" || h.indexOf("shop-") === 0) {
      location.replace(h.length > 5 ? categoryPage(OLD_CATEGORY_SLUGS[h.slice(5)] || h.slice(5)) : page("shop.html"));
      return true;
    }
    if (h === "size-guide") { location.replace(page("size-guide.html")); return true; }
    if (h === "delivery" || h === "faq") { location.replace(page("size-guide.html") + "#delivery"); return true; }
    return false;
  }

  function initHome() {
    if (!$("#hero")) return;
    document.body.classList.remove("is-loading");
    initHero();
    initLanded();
    showRecent($("#new"), 2);
    // back from a product page with the browser's Back button: the row is brought up to date
    window.addEventListener("pageshow", function (e) { if (e.persisted) showRecent($("#new"), 2); });
    homeReady = true;
    drawBanners();
    initHomeCategories();
    homePhoto("story", SITE.storyImage, "100vw");
    initStory();
    // the page grew while the data loaded: land on #about, #contact … again
    var target = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
    if (target) target.scrollIntoView({ behavior: "auto" });
  }

  /* --- the home page header, on top of the hero photo (css/home.css) ---
     White logo and icons with a soft dark band (.is-over) while the hero is
     behind the header; the normal header once the page scrolls past it, or
     while the search box is open. */
  function initHeroHeader() {
    var header = $(".site-header--hero"), hero = $("#hero");
    if (!header || !hero) return;
    var form = $("[data-search]", header), queued = false;
    // the header stays see-through only while every button, headline and arrow
    // of the hero is still clear below it: the logo never sits on hero text
    var GAP = 16;
    function update() {
      queued = false;
      // its lower edge on the screen (the announcement bar may be above it)
      var limit = Math.max(header.offsetHeight, header.getBoundingClientRect().bottom) + GAP, top = hero.getBoundingClientRect().bottom;
      $$(".hero__content, .hero__arrow, .hero__controls", hero).forEach(function (el) {
        if (!el.offsetWidth) return;                       // hidden (the arrows on phones)
        top = Math.min(top, el.getBoundingClientRect().top);
      });
      var over = top > limit && !(form && !form.hidden);
      header.classList.toggle("is-over", over);
    }
    function soon() { if (!queued) { queued = true; requestAnimationFrame(update); } }
    window.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("resize", soon);
    if (form && "MutationObserver" in window) new MutationObserver(soon).observe(form, { attributes: true, attributeFilter: ["hidden"] });
    // under the announcement bar the header still floats over the hero: css/home.css needs its height
    if ("ResizeObserver" in window) new ResizeObserver(function () {
      document.documentElement.style.setProperty("--hero-header-height", header.offsetHeight + "px");
      soon();
    }).observe(header);
    update();
  }

  /* --- 1. hero slider: arrows, dots, swipe; slow auto-play that stops on hover, focus or "pause" --- */
  function initHero() {
    var sec = $("#hero"), track = $("#heroTrack"), frame = $(".hero__frame", sec);
    var slides = SITE.heroSlides && SITE.heroSlides.length ? SITE.heroSlides
      : [{ image: null, cta: "Shop now", link: page("shop.html"), headline: "" }];
    var n = slides.length;
    track.innerHTML = slides.map(function (s, i) {
      var alt = s.image ? s.image.alt : "";
      return '<div class="hero__slide" id="hero-slide-' + i + '" role="group" aria-roledescription="slide" aria-label="' + (i + 1) + " of " + n + '">' +
        '<div class="shape"' + (has(alt) ? "" : ' aria-hidden="true"') + ">" +
          imgTag(s.image, { eager: i === 0, sizes: "100vw" }) + "</div>" +
        (has(s.cta) || has(s.headline)
          ? '<div class="hero__content">' +
              (has(s.headline) ? '<p class="hero__headline">' + esc(brandText(s.headline)) + "</p>" : "") +
              (has(s.cta) ? '<a class="pill-btn hero__cta" href="' + esc(s.link) + '">' + esc(s.cta) + "</a>" : "") +
            "</div>"
          : "") +
      "</div>";
    }).join("");
    // the photo on screen zooms very slowly (CSS: .is-active); one slide just zooms once and stays
    if (n < 2) { var only = $(".hero__slide", track); if (only) only.classList.add("is-active"); return; }

    var auto = !reduceMotion;          // no auto-play for visitors who asked for less motion
    var DELAY = 7000;
    frame.insertAdjacentHTML("beforeend",
      '<button class="hero__arrow hero__arrow--prev" type="button" aria-controls="heroTrack" data-hero="prev">' + icon("chev-l") + '<span class="visually-hidden">Previous slide</span></button>' +
      '<button class="hero__arrow hero__arrow--next" type="button" aria-controls="heroTrack" data-hero="next">' + icon("chev-r") + '<span class="visually-hidden">Next slide</span></button>' +
      '<div class="hero__controls">' +
        '<div class="hero__dots" role="group" aria-label="Choose a slide">' +
          slides.map(function (s, i) {
            return '<button class="hero__dot" type="button" aria-controls="hero-slide-' + i + '" data-hero-dot="' + i + '">' +
              '<span class="visually-hidden">Slide ' + (i + 1) + (has(s.cta) ? ": " + esc(s.cta) : "") + "</span></button>";
          }).join("") +
        "</div>" +
        (auto ? '<button class="hero__pause" type="button" aria-pressed="false" data-hero="pause">' +
          '<svg class="icon icon--pause" aria-hidden="true" focusable="false"><use href="#i-pause"/></svg>' +
          '<svg class="icon icon--play" aria-hidden="true" focusable="false"><use href="#i-play"/></svg>' +
          '<span class="visually-hidden">Pause the slideshow</span></button>' : "") +
      "</div>");

    var slideEls = $$(".hero__slide", track), dots = $$("[data-hero-dot]", sec), pauseBtn = $("[data-hero=pause]", sec);
    var cur = -1, timer = 0, hover = false, focused = false, paused = false, leaveTimer = 0;
    var FADE = reduceMotion ? 0 : 1200;        // the crossfade (CSS: --duration-hero-fade)
    // the slides lie on top of each other and crossfade (CSS: .hero__track.is-fade)
    track.classList.add("is-fade");
    track.style.setProperty("--hero-zoom-time", (DELAY + FADE) + "ms");

    function setCurrent(i, first) {
      if (i === cur) return;
      var old = slideEls[cur];
      cur = i;
      clearTimeout(leaveTimer);
      slideEls.forEach(function (el, k) {
        // only the slide on screen can be reached with Tab or read out
        if (k === i) { el.removeAttribute("inert"); el.removeAttribute("aria-hidden"); }
        else { el.setAttribute("inert", ""); el.setAttribute("aria-hidden", "true"); }
        // the old slide fades out under the new one, its photo holding still
        el.classList.toggle("is-leaving", el === old);
        el.classList.remove("is-active", "is-entering");
      });
      var now = slideEls[i];
      if (!first) void now.offsetWidth;         // so the photo's slow zoom starts again from the beginning (the first slide is simply there)
      now.classList.add("is-active");
      if (!first) now.classList.add("is-entering");    // headline and button fade up (not on the first slide when the page opens)
      if (old) leaveTimer = setTimeout(function () { old.classList.remove("is-leaving"); }, FADE + 50);
      dots.forEach(function (d, k) { if (k === i) d.setAttribute("aria-current", "true"); else d.removeAttribute("aria-current"); });
    }
    function goTo(i, byVisitor) {
      setCurrent((i + n) % n);
      if (byVisitor) restart();
    }
    function restart() {
      clearInterval(timer);
      timer = 0;
      var rotating = auto && !paused;
      track.setAttribute("aria-live", rotating ? "off" : "polite");
      if (rotating) timer = setInterval(function () {
        if (!hover && !focused && !document.hidden) goTo(cur + 1);
      }, DELAY);
    }

    sec.addEventListener("click", function (e) {
      var b = e.target.closest("[data-hero], [data-hero-dot]");
      if (!b) return;
      var act = b.getAttribute("data-hero");
      if (act === "prev") goTo(cur - 1, true);
      else if (act === "next") goTo(cur + 1, true);
      else if (act === "pause") {
        paused = !paused;
        b.setAttribute("aria-pressed", String(paused));
        restart();
      } else goTo(Number(b.getAttribute("data-hero-dot")), true);
    });
    // the arrow keys move between slides while the focus is on a dot or an arrow
    sec.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (!e.target.closest(".hero__controls, .hero__arrow")) return;
      e.preventDefault();
      goTo(cur + (e.key === "ArrowRight" ? 1 : -1), true);
      if (e.target.hasAttribute("data-hero-dot")) dots[cur].focus();
    });
    // swiping on a phone (left: next, right: back); up-and-down still scrolls the page (CSS: touch-action)
    var sx = 0, sy = 0, swiping = false;
    track.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse") return;
      swiping = true; sx = e.clientX; sy = e.clientY;
    }, { passive: true });
    track.addEventListener("pointerup", function (e) {
      if (!swiping) return;
      swiping = false;
      var dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) goTo(cur + (dx < 0 ? 1 : -1), true);
    }, { passive: true });
    track.addEventListener("pointercancel", function () { swiping = false; }, { passive: true });
    // a sideways swipe on a trackpad: one slide per gesture
    var wheelLock = 0;
    track.addEventListener("wheel", function (e) {
      if (Math.abs(e.deltaX) < 25 || Math.abs(e.deltaX) < Math.abs(e.deltaY) || Date.now() < wheelLock) return;
      wheelLock = Date.now() + 900;
      goTo(cur + (e.deltaX > 0 ? 1 : -1), true);
    }, { passive: true });
    sec.addEventListener("mouseenter", function () { hover = true; });
    sec.addEventListener("mouseleave", function () { hover = false; });
    sec.addEventListener("focusin", function () { focused = true; });
    sec.addEventListener("focusout", function (e) { if (!sec.contains(e.relatedTarget)) focused = false; });

    setCurrent(0, true);
    restart();
    if (pauseBtn && !auto) pauseBtn.hidden = true;
  }

  /* --- 2. just landed: a "NEW ARRIVAL" photo tile, then the newest pieces that are in stock.
     Swipe on phones; round arrows over the photos elsewhere (only "next" until
     the row has moved). --- */
  function initLanded() {
    var track = $("#landedTrack"), vp = $("#landedViewport");
    if (!track || !vp) return;
    var list = PRODUCTS.filter(function (p) { return inStock(p).length > 0; }).sort(newestFirst).slice(0, 12);
    var ph = SITE.newArrivalImage, newUrl = page(NEW_IN_URL);
    var tile = '<li class="landed-tile' + (ph ? "" : " landed-tile--plain") + '">' +
      '<div class="landed-tile__media"' + (ph && has(ph.alt) ? ' role="img" aria-label="' + esc(ph.alt) + '"' : ' aria-hidden="true"') + ">" +
        imgTag(ph, { alt: "", sizes: RAIL_SIZES }) + "</div>" +
      '<div class="landed-tile__content">' +
        '<p class="landed-tile__title">New arrival</p>' +
        '<a class="landed-tile__btn" href="' + newUrl + '">View all<span class="visually-hidden"> new pieces</span></a>' +
      "</div>" +
    "</li>";
    track.innerHTML = tile + (list.length ? list.map(function (p) { return cardHTML(p, { sizes: RAIL_SIZES }); }).join("")
      : '<li class="landed__empty">New pieces are coming soon. <a class="wa-general" href="' + esc(waLink("Hi Curvana & Co! Please tell me when new pieces arrive.")) + '" target="_blank" rel="noopener">Message us on WhatsApp</a> to hear first.</li>');
    bindRail(vp);
  }

  /* a sideways row of cards (Just landed, Recently viewed): the round arrows on
     computers and tablets; phones just swipe */
  function bindRail(vp) {
    var track = $(".landed__track", vp), rail = vp.parentNode;
    var prev = $("[data-landed-prev]", rail), next = $("[data-landed-next]", rail);
    if (!prev || !next) return;
    function step() {
      var card = $(".landed__track > li", track);
      if (!card) return vp.clientWidth;
      var w = card.getBoundingClientRect().width + (parseFloat(getComputedStyle(track).columnGap) || 0);
      return w * Math.max(1, Math.floor((vp.clientWidth + 1) / w));     // a whole screen of cards
    }
    function update() {
      // the arrows sit halfway down the photos
      var media = $(".landed-tile__media", track) || $(".product-card__media", track);
      if (media) rail.style.setProperty("--landed-photo-mid", Math.round(media.offsetHeight / 2) + "px");
      var atStart = vp.scrollLeft <= 2, atEnd = vp.scrollLeft >= vp.scrollWidth - vp.clientWidth - 2;
      // an arrow that disappears while it has the keyboard focus hands it to the other one
      if (atStart && document.activeElement === prev && !atEnd) next.focus();
      if (atEnd && document.activeElement === next && !atStart) prev.focus();
      prev.hidden = atStart;
      next.hidden = atEnd;
    }
    prev.addEventListener("click", function () { vp.scrollBy({ left: -step(), behavior: reduceMotion ? "auto" : "smooth" }); });
    next.addEventListener("click", function () { vp.scrollBy({ left: step(), behavior: reduceMotion ? "auto" : "smooth" }); });
    vp.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", function () { if (vp.isConnected) update(); });
    $$("img", track).forEach(function (im) { im.addEventListener("load", update); });
    update();
  }

  /* ================= RECENTLY VIEWED =================
     The last 8 products opened on this device, newest first: only their ids,
     in this browser (localStorage "curvana-viewed"), never sent to us. Shown as
     a row on the home page (from 2 pieces) and on product pages. Pieces that
     are hidden, sold out or deleted by now are left out. If the browser
     doesn't allow storage, there's simply no row. */
  var VIEWED_KEY = "curvana-viewed", VIEWED_MAX = 8;
  function viewedIds() {
    try {
      var a = JSON.parse(localStorage.getItem(VIEWED_KEY) || "[]");
      return Array.isArray(a) ? a.filter(function (x) { return typeof x === "string"; }).slice(0, VIEWED_MAX) : [];
    } catch (e) { return []; }
  }
  function rememberViewed(p) {
    if (!p.uuid) return;
    var ids = [p.uuid].concat(viewedIds().filter(function (x) { return x !== p.uuid; })).slice(0, VIEWED_MAX);
    try { localStorage.setItem(VIEWED_KEY, JSON.stringify(ids)); } catch (e) { /* private window or full: nothing is remembered */ }
  }
  /* put the row right after "after"; "current" is the product this page is about */
  function showRecent(after, min, current) {
    var old = $("#recent");
    if (old) old.remove();
    if (!after) return;
    var list = viewedIds().map(function (id) { return PRODUCTS.filter(function (p) { return p.uuid === id; })[0]; })
      .filter(function (p) { return p && p !== current && inStock(p).length > 0; });
    if (list.length < min) return;
    after.insertAdjacentHTML("afterend",
      '<section class="home-wrap landed recent" id="recent" aria-labelledby="recent-title">' +
        '<div class="home-head"><h2 class="home-title" id="recent-title">Recently viewed</h2>' +
          '<button class="view-all" type="button" data-recent-clear>Clear<span class="visually-hidden"> recently viewed pieces</span></button></div>' +
        '<div class="landed__rail">' +
          '<button class="landed__arrow landed__arrow--prev" type="button" aria-controls="recentViewport" data-landed-prev hidden>' + icon("chev-l") + '<span class="visually-hidden">Earlier pieces</span></button>' +
          '<button class="landed__arrow landed__arrow--next" type="button" aria-controls="recentViewport" data-landed-next hidden>' + icon("chev-r") + '<span class="visually-hidden">More pieces</span></button>' +
          '<div class="landed__viewport" id="recentViewport" role="region" aria-labelledby="recent-title" tabindex="0"><ul class="landed__track">' +
            list.map(function (p) { return cardHTML(p, { sizes: RAIL_SIZES }); }).join("") +
          "</ul></div>" +
        "</div>" +
      "</section>");
    var sec = $("#recent");
    bindRail($(".landed__viewport", sec));
    $("[data-recent-clear]", sec).addEventListener("click", function () {
      try { localStorage.removeItem(VIEWED_KEY); } catch (e) { /* nothing saved */ }
      sec.remove();
      var back = $("h1, h2", after) || $("main h1");      // the keyboard goes on from the section above
      if (back) { back.setAttribute("tabindex", "-1"); back.focus({ preventScroll: true }); }
      if (ACC) ACC.toast("Recently viewed cleared.");
    });
  }

  /* --- 3. shop by category: the first four categories shown on the website, as a 2 × 2 grid --- */
  function initHomeCategories() {
    var grid = $("#catGrid");
    if (!grid) return;
    var cats = visibleCategories().slice(0, 4);
    if (!cats.length) { grid.closest("section").hidden = true; return; }
    grid.innerHTML = cats.map(function (c, i) {
      return '<li><a class="cat-tile" href="' + categoryPage(c.slug) + '">' +
        // the name is written on the photo, so the photo itself needs no description
        '<span class="cat-tile__img shape shape--' + (i % 3 === 0 ? 2 : 3) + '" aria-hidden="true">' +
          imgTag(c.image, { alt: "", sizes: "(min-width: 48em) 50vw, 100vw" }) + "</span>" +
        '<span class="cat-tile__name"><span class="square-mark" aria-hidden="true"></span><span class="cat-tile__text">' + esc(c.name) + "</span></span>" +
      "</a></li>";
    }).join("");
  }

  /* --- 4. our story: the photo (a dark tint until one is uploaded), heading and text --- */
  function homePhoto(key, ph, sizes) {
    var box = $('[data-home-photo="' + key + '"]');
    if (!box) return;
    box.innerHTML = imgTag(ph, { sizes: sizes });
    if (ph && has(ph.alt)) { box.setAttribute("role", "img"); box.setAttribute("aria-label", ph.alt); $("img", box) && $("img", box).setAttribute("alt", ""); }
    else box.setAttribute("aria-hidden", "true");
  }
  function initStory() {
    // the sentence saved in the dashboard (10); before 10 is run, the one written in index.html stays
    if (typeof SITE.storyStatement === "string" && has(SITE.storyStatement.replace(/\*/g, "").trim())) renderStatement(SITE.storyStatement);
  }

  /* Our story's sentence: "Every body has a story. We design for every *curve*, …".
     Words between *stars* are key words: italic, a little bigger, with a
     hand-drawn line under them. It's written twice: once as a plain sentence
     for screen readers (read normally, not word by word), once as separate
     words for the eye (hidden from screen readers), which light up as you
     scroll (initStoryMotion). */
  var STORY_CURVE = '<svg class="story__curve" viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
    '<path d="M2 7.5C14 3.5 27 10 41 6.5S67 2.5 80 6.2 93 9.2 98 5.2" pathLength="1"/></svg>';
  var storyRefresh = null;      // set by initStoryMotion: re-measure after the words change
  function renderStatement(text) {
    var p = $("#storyText");
    if (!p) return;
    text = brandText(String(text || "")).replace(/\s+/g, " ").trim();
    // "*curve*" → a key word; an unpaired * is just dropped
    var parts = text.split("*"), plain = "", tokens = [];
    if (parts.length % 2 === 0) parts = [text.replace(/\*/g, "")];
    parts.forEach(function (part, i) {
      plain += part;
      if (!part) return;
      if (i % 2) { tokens.push({ key: true, html: '<em class="story__key">' + esc(part.trim()) + STORY_CURVE + "</em>" }); return; }
      part.split(/(\s+)/).forEach(function (w) { if (w) tokens.push(/^\s+$/.test(w) ? { space: true } : { html: esc(w) }); });
    });
    // one unit per word, with any punctuation touching it ("*curve*," lights up as one)
    var words = "", unit = null;
    function close() { if (unit) words += '<span class="sw"' + (unit.key ? " data-key" : "") + ">" + unit.html + "</span>"; unit = null; }
    tokens.forEach(function (t) {
      if (t.space) { close(); words += " "; return; }
      if (!unit) unit = { html: "", key: false };
      unit.html += t.html;
      if (t.key) unit.key = true;
    });
    close();
    p.setAttribute("data-statement", text);
    p.innerHTML = '<span class="visually-hidden">' + esc(plain.replace(/\s+/g, " ").trim()) + '</span><span class="story__words" aria-hidden="true">' + words + "</span>";
    if (storyRefresh) storyRefresh();
  }

  /* One scroll handler for Our story, once per frame and only while the
     section is on screen:
     - the words light up one by one (faint white → white) as the sentence
       moves up the screen, all lit when its middle is 40% from the top;
       scrolling back fades them again. Only opacity changes. A key word's
       line draws itself (0.7s, CSS) when the word lights up; the button
       fades in after the last word.
     - on tablets and computers the photo moves a little slower than the page
       (a gentle parallax); not on phones.
     With reduced motion nothing moves: every word is lit, the lines drawn,
     the button shown (that's also how it looks without JavaScript). */
  var STORY_FAINT = 0.22;
  function initStoryMotion() {
    var sec = $("[data-story]");
    if (!sec) return;
    var p = $("#storyText", sec);
    if (p && !$(".story__words", p)) renderStatement(p.getAttribute("data-statement") || p.textContent);
    if (!MOTION) return;
    var media = $(".story__media", sec), ticking = false, visible = false, units = [], keys = [];
    var wide = window.matchMedia("(min-width: 48em)");
    sec.classList.add("is-scrub");
    function collect() {
      units = p ? $$(".sw", p) : [];
      keys = units.map(function (u) { return u.hasAttribute("data-key"); });
      units.forEach(function (u) { u.style.opacity = STORY_FAINT; });
    }
    function place() {
      ticking = false;
      var vh = window.innerHeight || 1;
      if (wide.matches) {
        var r = sec.getBoundingClientRect();
        // -1 as it enters at the bottom → 1 as it leaves at the top
        var t = Math.max(-1, Math.min(1, ((r.top + r.height / 2) - vh / 2) / ((vh + r.height) / 2)));
        media.style.transform = "translate3d(0," + (t * -5).toFixed(2) + "%,0)";
      }
      if (!p || !units.length) return;
      // 0 when the sentence's middle is near the bottom of the screen (90%), 1 when it's 40% from the top
      var b = p.getBoundingClientRect(), mid = b.top + b.height / 2;
      var prog = Math.max(0, Math.min(1, (vh * 0.9 - mid) / (vh * 0.5)));
      var lit = prog * units.length;
      for (var i = 0; i < units.length; i++) {
        var a = Math.max(0, Math.min(1, lit - i));
        var o = String(Math.round((STORY_FAINT + (1 - STORY_FAINT) * a) * 1000) / 1000);
        if (units[i].style.opacity !== o) units[i].style.opacity = o;
        if (keys[i]) units[i].classList.toggle("is-lit", a >= 1);
      }
      sec.classList.toggle("is-done", prog >= 1);
    }
    function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(place); } }
    function listen() {
      var parallax = visible && wide.matches;
      var how = visible ? "addEventListener" : "removeEventListener";
      sec.classList.toggle("is-parallax", wide.matches);
      media.style.willChange = parallax ? "transform" : "";
      if (!wide.matches) media.style.transform = "";
      window[how]("scroll", onScroll, { passive: true });
      window[how]("resize", onScroll);
      if (visible) place();
    }
    storyRefresh = function () { collect(); place(); };
    collect();
    if (wide.addEventListener) wide.addEventListener("change", listen);
    new IntersectionObserver(function (entries) {
      var now = entries[entries.length - 1].isIntersecting;
      if (now === visible) return;
      visible = now;
      if (!visible) place();         // once more as it leaves, so a fast scroll past leaves it right
      listen();
    }).observe(sec);
    // the sentence's size changes when the fonts arrive
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { place(); });
    place();
    listen();
  }

  /* ---------- delivery, payment and exchanges (size guide page): from Site settings ---------- */
  function money(n) { return "LKR " + Number(n).toLocaleString("en-LK"); }
  /* The exchanges policy (Site settings) with its formatting, as typed in the dashboard:
       a blank line        → a new paragraph (a line break alone stays a line break)
       "1. ELIGIBILITY"    → a small heading in capitals, with space above
       "- Item is unworn"  → a bullet list
       "---"               → a thin line
       **48 hours**        → bold
     Everything else is shown as plain text (never as HTML). */
  function policyHTML(text) {
    var out = [], para = [], list = [];
    function inline(s) { return esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>"); }
    function flush() {
      if (para.length) out.push("<p>" + para.map(inline).join("<br>") + "</p>");
      if (list.length) out.push("<ul>" + list.map(function (l) { return "<li>" + inline(l) + "</li>"; }).join("") + "</ul>");
      para = []; list = [];
    }
    String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n").forEach(function (raw) {
      var line = raw.trim(), m;
      if (!line) { flush(); return; }
      if (/^-{3,}$/.test(line)) { flush(); out.push("<hr>"); return; }
      if ((m = /^\d{1,2}\.\s+(\S.*)$/.exec(line))) { flush(); out.push('<p class="policy__h">' + inline(line) + "</p>"); return; }
      if ((m = /^[-•]\s+(\S.*)$/.exec(line))) { if (para.length) flush(); list.push(m[1]); return; }
      if (list.length) flush();
      para.push(line);
    });
    flush();
    return '<div class="policy">' + out.join("") + "</div>";
  }
  function deliveryChargeText() {
    if (has(SITE.deliveryCharge)) return SITE.deliveryCharge;
    var opts = (SITE.deliveryOptions || []).filter(function (o) { return o && typeof o === "object"; });
    var fees = opts.map(function (o) { return o.fee; }).filter(function (f) { return typeof f === "number"; });
    if (!fees.length) return "We confirm it on WhatsApp";
    var min = Math.min.apply(null, fees);
    var same = fees.length === opts.length && fees.every(function (f) { return f === min; });
    var text = same ? (min === 0 ? "Free" : money(min)) : (min === 0 ? "Free in some areas" : "From " + money(min));
    var free = opts.map(function (o) { return o.free_over; }).filter(function (f) { return typeof f === "number"; });
    if (min !== 0 && free.length === opts.length && free.every(function (f) { return f === free[0]; })) text += " · free over " + money(free[0]);
    return text;
  }
  function initDelivery() {
    if (!$("[data-delivery]")) return;
    var set = function (k, v) { var el = $('[data-delivery="' + k + '"]'); if (el) el.textContent = v; };
    set("time", has(SITE.deliveryTime) ? SITE.deliveryTime : "We confirm it on WhatsApp");
    set("charge", deliveryChargeText());
    var pay = (SITE.paymentMethods || ["bank"]).map(function (k) { return PAY_LABELS[k]; }).filter(Boolean);
    set("payment", pay.length ? pay.join(" · ") : "We agree it on WhatsApp");
    var ex = $('[data-delivery="exchange"]');
    if (ex && has(SITE.exchangePolicy)) ex.innerHTML = policyHTML(SITE.exchangePolicy);
  }

  /* ================= SHOP PAGE (shop.html) ================= */
  function initShop() {
    var grid = $("#grid"), root = $("#shop");
    if (!grid || !root || !$("#shopFilters")) return;
    var filtersBox = $("#shopFilters"), countEl = $("#shopCount"), title = $("#shopTitle"), lead = $("#shopLead"), eyebrow = $("#shopEyebrow");
    var form = $("[data-shop-search]"), input = $("#shop-q");
    var fresh = PRODUCTS.filter(function (p) { return p.isNew; });
    var onSale = PRODUCTS.filter(function (p) { return p.wasPrice; });
    var LEAD = lead.textContent;

    /* what to show: from the address. /shop/dresses and /shop/new (worker.js),
       or the old ?category=dresses and ?new=1 (Cloudflare sends those on to
       the new addresses; they still work wherever the worker doesn't run) */
    function readState() {
      var q = new URLSearchParams(location.search);
      var m = location.pathname.match(/\/shop\/([^\/]+)\/?$/), fromPath = "";
      if (m) { try { fromPath = decodeURIComponent(m[1]).toLowerCase(); } catch (e) { fromPath = m[1]; } }
      var asked = fromPath && fromPath !== "new" ? fromPath : q.get("category");
      return { cat: asked ? categoryBySlug(asked) : null, asked: asked, isNew: fromPath === "new" || /^(1|true|yes)$/i.test(q.get("new") || ""),
        sale: /^(1|true|yes)$/i.test(q.get("sale") || ""), q: (q.get("q") || "").trim().slice(0, 80) };
    }
    function href(st) {
      var u = page("shop.html");
      if (st.q) return u + "?q=" + encodeURIComponent(st.q);
      if (st.sale) return u + "?sale=1";
      if (st.isNew) return page(NEW_IN_URL);
      if (st.cat) return categoryPage(st.cat.slug);
      return u;
    }
    function norm(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""); }
    function matches(p, words) {
      var text = norm([p.name, p.category, p.colour, p.code, p.description, p.fabric, p.fit].join(" "));
      return words.every(function (w) { return text.indexOf(w) >= 0; });
    }
    function ask(text) { return '<a class="wa-general" href="' + esc(waLink(text)) + '" target="_blank" rel="noopener">message us on WhatsApp</a>'; }

    function render(st, focusSel) {
      var list, heading, empty, note = "";
      if (st.q) {
        var words = norm(st.q).split(/\s+/).filter(Boolean);
        list = PRODUCTS.filter(function (p) { return matches(p, words); });
        heading = "Results for “" + esc(st.q) + "”";
        empty = "Nothing matches “" + esc(st.q) + "”. Try another word, or " + ask("Hi Curvana & Co! I'm looking for: " + st.q) + " and we'll help you find it.";
      } else if (st.sale) {
        list = onSale;
        heading = "Sale";
        empty = "Nothing is on sale right now: " + ask("Hi Curvana & Co! Please tell me when you have a sale.") + " to hear about the next one.";
      } else if (st.isNew) {
        list = fresh.length ? fresh : PRODUCTS.slice().sort(newestFirst);
        heading = "New in";
        empty = "New pieces are coming soon: " + ask("Hi Curvana & Co! Please tell me when new pieces arrive.") + " to hear first.";
      } else if (st.cat) {
        list = PRODUCTS.filter(function (p) { return p.category === st.cat.name; });
        heading = "Shop " + esc(st.cat.name);
        empty = "No " + esc(st.cat.name.toLowerCase()) + " on the shop yet. New pieces are coming soon: " + ask("Hi Curvana & Co! Please tell me when new " + st.cat.name.toLowerCase() + " arrive.") + " to hear first.";
      } else {
        list = PRODUCTS;
        heading = "Shop the collection";
        empty = "New pieces are coming soon: " + ask("Hi Curvana & Co! Please tell me when new pieces arrive.") + " to hear first.";
        if (st.asked) note = "That category isn't on the shop any more, so here's everything. ";
      }
      title.innerHTML = heading;
      eyebrow.textContent = st.q ? "Search" : "The collection";
      lead.textContent = LEAD;
      shopMeta(st);

      var items = [{ label: "All", st: {} }];
      if (onSale.length || st.sale) items.push({ label: "Sale", st: { sale: true } });
      if (fresh.length) items.push({ label: "New in", st: { isNew: true } });
      visibleCategories().forEach(function (c) { items.push({ label: c.name, st: { cat: c } }); });
      if (st.cat && !st.cat.visible) items.push({ label: st.cat.name, st: { cat: st.cat } });   // a hidden one, opened from an old link
      filtersBox.innerHTML = items.map(function (it) {
        var on = !st.q && (it.st.sale ? st.sale : it.st.isNew ? st.isNew && !st.sale : it.st.cat ? st.cat === it.st.cat && !st.isNew && !st.sale : !st.isNew && !st.cat && !st.sale);
        return '<li><a href="' + href(it.st) + '"' + (on ? ' aria-current="page"' : "") + ">" + esc(it.label) + "</a></li>";
      }).join("");

      // Sort: "Featured" is the order set in the dashboard (Products: drag or the arrows)
      if (sortBy) list = sortList(list, sortBy);
      if (sortBox) sortBox.parentNode.hidden = list.length < 2;
      countEl.innerHTML = note + (list.length ? plural(list.length, "piece", "pieces") : "") +
        (st.q ? ' · <a href="' + page("shop.html") + '">Show everything</a>' : "");
      grid.innerHTML = list.length ? list.map(cardHTML).join("") : '<li class="empty-note">' + empty + "</li>";
      if (input) input.value = st.q;
      var headerInput = $("#site-search-q");
      if (headerInput) headerInput.value = st.q;
      if (focusSel) { var el = $(focusSel); if (el) el.focus(); }
    }

    var sortBox = $("[data-shop-sort]"), sortBy = "";
    function sortList(list, by) {
      var price = function (p) { return typeof p.price === "number" ? p.price : null; };
      return list.slice().sort(function (a, b) {
        if (by === "new") return newestFirst(a, b);
        var pa = price(a), pb = price(b);
        if (pa === pb) return 0;
        if (pa === null) return 1;            // "Price on request" last
        if (pb === null) return -1;
        return by === "low" ? pa - pb : pb - pa;
      });
    }
    if (sortBox) sortBox.addEventListener("change", function () { sortBy = sortBox.value; render(readState()); });

    function go(st, focusSel) { goTo(href(st), focusSel); }
    function goTo(link, focusSel) {
      // /shop → /shop/dresses changes folder: the page's own links (bag.html,
      // product.html?…) only stay right after a full load (worker.js fixes them)
      var to = new URL(link, document.baseURI);
      var folder = function (path) { return path.replace(/[^\/]*$/, ""); };
      if (folder(to.pathname) !== folder(location.pathname)) { location.assign(to.href); return; }
      history.pushState(null, "", to.pathname + to.search + to.hash);
      render(readState(), focusSel);
      markCurrentLinks();
    }
    filtersBox.addEventListener("click", function (e) {
      var a = e.target.closest("a[href]");
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      e.preventDefault();
      goTo(a.getAttribute("href"), '#shopFilters a[href="' + a.getAttribute("href") + '"]');
    });
    function searchFrom(f) {
      f.addEventListener("submit", function (e) {
        e.preventDefault();
        var q = $("input", f).value.trim();
        if (!q) { $("input", f).focus(); return; }
        go({ q: q }, "#shopCount");
        if (f.matches("[data-search]")) { f.hidden = true; $("[data-search-toggle]").setAttribute("aria-expanded", "false"); }
        title.focus();
      });
    }
    if (form) searchFrom(form);
    var headerForm = $("[data-search]");
    if (headerForm) searchFrom(headerForm);
    window.addEventListener("popstate", function () { render(readState()); markCurrentLinks(); });
    render(readState());
  }

  /* ================= SIZE GUIDE (size-guide.html) ================= */
  /* The table and the "Inches / cm" switch. Measurements are saved in
     inches; cm are worked out here. The switch is wired up straight away
     (with the starting UK sizes), so it works even if the database can't be
     reached; drawSizeTable() runs again once the saved size guide is in.
     The choice is remembered on this device. */
  var SIZE_UNIT_KEY = "curvana-size-unit";
  var sizeUnit = "in";
  try { if (localStorage.getItem(SIZE_UNIT_KEY) === "cm") sizeUnit = "cm"; } catch (e) { /* private mode */ }

  function drawSizeTable() {
    var t = $("#sizeTable");
    if (!t) return;
    var cm = sizeUnit === "cm";
    var cell = function (v, isMeasure) {
      var s = isMeasure ? measureText(v, cm) : v;
      return has(s) ? esc(s) : "—";
    };
    t.innerHTML = (SIZE_GUIDE.length ? SIZE_GUIDE : sizeGuideFrom(null)).map(function (r) {
      return '<tr><th scope="row">' + esc(r.size) + "</th><td>" + cell(r.uk) + "</td><td>" + cell(r.bust, true) + "</td><td>" + cell(r.waist, true) + "</td><td>" + cell(r.hip, true) + "</td></tr>";
    }).join("");
    var cap = $("#sizeCaption");
    if (cap) cap.textContent = "UK size and body measurements for each size, in " + (cm ? "centimetres" : "inches");
    $$("[data-unit]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-unit") === sizeUnit)); });
  }

  function initSizeTable() {
    if (!$("#sizeTable")) return;
    $$("[data-unit]").forEach(function (b) {
      b.addEventListener("click", function () {
        sizeUnit = b.getAttribute("data-unit") === "cm" ? "cm" : "in";
        try { localStorage.setItem(SIZE_UNIT_KEY, sizeUnit); } catch (e) { /* private mode */ }
        drawSizeTable();
      });
    });
    drawSizeTable();
  }

  function initSizeGuide() {
    initDelivery();
    drawSizeTable();
  }

  /* ================= BUYING A PIECE: photos, colour, size, quantity, Add to bag =================
     One set of rules for the product page and the quick view, so the bag,
     the stock limits and the messages are the same in both. buyer() makes
     the HTML pieces; bind(box) wires them up inside that box. The quick view
     uses the id prefix "qv-", so its ids never clash with the product page's. */
  var MAX_QTY = 10;
  var fineMouse = window.matchMedia ? matchMedia("(hover: hover) and (pointer: fine)") : { matches: false };
  var cursorHiders = [];     // every open gallery's "hide the round cursor"
  function hideCursors() { cursorHiders.forEach(function (f) { f(); }); }
  window.addEventListener("scroll", hideCursors, { passive: true });
  window.addEventListener("blur", hideCursors);
  document.addEventListener("visibilitychange", hideCursors);

  function buyer(p, o) {
    o = o || {};
    var idp = o.idp || "";                       // id prefix
    var box = null;                              // the element bind() wired up
    var idx = PRODUCTS.indexOf(p);
    var multi = p.colours.length > 1;
    var cur = colourOf(p, o.colour) || p.colours[0];
    var stock = colourSizes(cur);                 // sizes in stock in this colour
    var anyStock = inStock(p).length > 0;          // in stock in any colour
    var selected = stock.length === 1 ? stock[0] : "";
    var qty = 1;
    var canBuy = anyStock && !!CART && has(p.uuid);   // the bag needs js/cart.js; without it, WhatsApp only
    var hideCursor = function () {};
    var cursorHider = function () { hideCursor(); };
    cursorHiders.push(cursorHider);

    function el(id) { return box && box.querySelector("#" + idp + id); }
    function titleText() { return p.name + (has(cur.name) ? " in " + cur.name : ""); }
    function pageLink() { return new URL(productUrl(p, cur.id), location.href).href; }

    /* gallery: the photos of the chosen colour */
    function galleryHTML() {
      var photos = cur.photos.length ? cur.photos : [{ src: "", alt: "" }];
      var slides = photos.map(function (ph, i) {
        return photoBox(ph, "Photo " + (i + 1) + " coming soon", { bg: tone(idx + i), eager: i === 0 && !idp });
      }).join("");
      var thumbs = photos.length > 1 ? '<div class="thumbs" role="group" aria-label="Choose photo">' + photos.map(function (ph, i) {
        return '<button type="button" class="thumb" data-i="' + i + '" aria-label="Show photo ' + (i + 1) + '"' + (i === 0 ? ' aria-current="true"' : "") + ">" +
          photoBox({ src: ph.small || ph.src, alt: "" }, "", { bg: tone(idx + i) }) + "</button>";
      }).join("") + "</div>" : "";
      var many = photos.length > 1;
      return '<div class="gal-stage">' + (many ? '<div class="count" aria-hidden="true"><span id="' + idp + 'cur">1</span> / ' + photos.length + "</div>" : "") +
        '<div class="track" id="' + idp + 'track" tabindex="0" role="region" aria-label="' + esc(titleText()) + (many ? ", " + photos.length + " photos. Use the arrow keys or swipe to see more" : ", photo") + '">' + slides + "</div>" +
        (many
          // previous / next: for keyboards and screen readers (they appear when focused); a mouse uses the round cursor, phones swipe
          ? '<button class="gal-btn gal-btn--prev" type="button" data-gal="prev">' + icon("chev-l") + '<span class="visually-hidden">Previous photo</span></button>' +
            '<button class="gal-btn gal-btn--next" type="button" data-gal="next">' + icon("chev-r") + '<span class="visually-hidden">Next photo</span></button>' +
            '<span class="gal-cursor" aria-hidden="true">' + icon("arrow-r") + "</span></div>" +
            '<div class="gal-dots" aria-hidden="true">' + photos.map(function (ph, i) { return '<span class="gal-dot' + (i === 0 ? " is-on" : "") + '"></span>'; }).join("") + "</div>"
          : "</div>") +
        thumbs;
    }

    /* colour: round swatches (radio buttons, so arrow keys and screen readers work), or just the name */
    function colourHTML() {
      if (!multi) {
        return has(cur.name) ? '<p class="pick-label">Colour: <span class="pick-label__value">' + esc(cur.name) + "</span></p>" : "";
      }
      return '<fieldset class="swatches">' +
        '<legend class="pick-label">Colour: <span class="pick-label__value" id="' + idp + 'colourName">' + esc(cur.name) + "</span></legend>" +
        '<div class="swatch-row">' + p.colours.map(function (c) {
          var out = !colourSizes(c).length;
          return '<label class="swatch' + (out ? " is-out" : "") + '" title="' + esc(c.name) + (out ? " (sold out)" : "") + '">' +
            '<input class="swatch__input" type="radio" name="' + idp + 'colour" value="' + esc(c.id) + '"' + (c === cur ? " checked" : "") + ">" +
            swatchDot(c, "swatch__dot") +
            '<span class="visually-hidden">' + esc(c.name) + (out ? ", sold out" : "") + "</span>" +
          "</label>";
        }).join("") + "</div>" +
      "</fieldset>";
    }

    /* "XL (UK 14)" when a UK size is filled in (Site settings → Size guide).
       Where the buttons are narrow, css/buy.css puts "UK 14" on a small
       second line and hides the brackets. */
    function sizeBtnsHTML() {
      var anyUk = ALL_SIZES.some(function (s) { return has(ukSize(s)); });
      return ALL_SIZES.map(function (s) {
        var ok = stock.indexOf(s) > -1;
        var uk = ukSize(s);
        var name = s + (has(uk) ? " (UK " + uk + ")" : "");
        return '<button type="button" class="size' + (anyUk ? " size--uk" : "") + '" data-s="' + s + '" aria-pressed="' + (s === selected) + '"' +
          (ok ? "" : ' disabled aria-label="' + esc(name) + ', sold out' + (multi && has(cur.name) ? " in " + esc(cur.name) : "") + '"') + ">" +
          '<span class="size__name">' + s + "</span>" +
          (has(uk) ? '<span class="size__uk"><span class="size__paren"> (</span>UK ' + esc(uk) + '<span class="size__paren">)</span></span>' : "") +
        "</button>";
      }).join("");
    }
    function sizeLabel() {
      return "Size" + (stock.length ? "" : " · Sold out" + (multi && anyStock && has(cur.name) ? " in " + esc(cur.name) : ""));
    }
    /* "Size", the size guide link and the size buttons */
    function sizesHTML() {
      return '<div class="pick"><span id="' + idp + 'sizeLabel">' + sizeLabel() + '</span><a href="' + page("size-guide.html") + '">Size guide</a></div>' +
        '<div class="sizes" id="' + idp + 'sizes" role="group" aria-label="Choose your size">' + sizeBtnsHTML() + "</div>" +
        '<div class="notify" id="' + idp + 'notify">' + notifyHTML() + "</div>";
    }
    /* "Notify me when it's back": for the sizes sold out in this colour. The email
       goes to request_stock_alert (supabase/16_product_tools.sql) with the
       publishable key: only the shop's admins can read the list. */
    function notifyHTML() {
      if (!HAS_RESTOCK || !has(p.uuid)) return "";
      var out = ALL_SIZES.filter(function (s) { return stock.indexOf(s) < 0; });
      if (!out.length) return "";
      var colourBit = multi && has(cur.name) ? " in " + cur.name : "";
      return '<p class="notify__ask"><button type="button" class="notify__link" data-notify-open aria-expanded="false" aria-controls="' + idp + 'notifyForm">' +
          (stock.length ? (out.length === 1 ? out[0] + " sold out? Notify me when it’s back" : "Size sold out? Notify me when it’s back") : "Notify me when it’s back") + "</button></p>" +
        '<form class="notify__form" id="' + idp + 'notifyForm" hidden novalidate aria-label="Notify me when it’s back' + esc(colourBit) + '">' +
          '<p class="notify__intro">We’ll email you once when your size' + esc(colourBit) + " is back. We only use your email for this.</p>" +
          '<div class="notify__row">' +
            '<div class="notify__field"><label for="' + idp + 'notifySize">Size</label>' +
              '<select id="' + idp + 'notifySize" name="size">' + out.map(function (s) {
                var uk = ukSize(s);
                return '<option value="' + s + '">' + s + (has(uk) ? " (UK " + esc(uk) + ")" : "") + "</option>";
              }).join("") + "</select></div>" +
            '<div class="notify__field notify__field--email"><label for="' + idp + 'notifyEmail">Email</label>' +
              '<input id="' + idp + 'notifyEmail" name="email" type="email" inputmode="email" autocomplete="email" maxlength="254" placeholder="name@example.com" aria-describedby="' + idp + 'notifyMsg"></div>' +
            '<button class="btn btn--outline notify__btn" type="submit">Notify me</button>' +
          "</div>" +
          '<div class="newsletter__trap" aria-hidden="true"><label for="' + idp + 'notifyCompany">Company</label><input id="' + idp + 'notifyCompany" name="company" type="text" tabindex="-1" autocomplete="off"></div>' +
          '<p class="notify__msg" id="' + idp + 'notifyMsg" role="status" aria-live="polite"></p>' +
        "</form>";
    }
    var NOTIFY_MSG = {
      invalid: "Please type a valid email address, like name@example.com.",
      busy: "Lots of requests just now. Please try again in a few minutes.",
      error: "Sorry, that didn’t work just now. Please try again later, or ask us about a restock on WhatsApp."
    };
    var notifySending = false;
    function sendNotify(form) {
      if (notifySending) return;
      var input = form.elements.email, size = form.elements.size.value, trap = form.elements.company;
      var msg = el("notifyMsg"), btn = $(".notify__btn", form);
      var email = String(input.value || "").trim().toLowerCase();
      function say(kind, text) {
        msg.textContent = text || NOTIFY_MSG[kind] || NOTIFY_MSG.error;
        msg.className = "notify__msg" + (kind === "ok" ? " is-ok" : " is-error");
        if (kind === "invalid") input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
      }
      var okText = "Thank you! We’ll email you when size " + size + (multi && has(cur.name) ? " in " + cur.name : "") + " is back.";
      if (!NEWSLETTER_EMAIL.test(email) || email.length > 254) { say("invalid"); input.focus(); return; }
      // a bot filled in the hidden box: act as if it worked, send nothing
      if (trap && trap.value) { say("ok", okText); input.value = ""; return; }
      if (!has(CFG.url) || !has(CFG.publishableKey) || /PASTE_YOUR/i.test(CFG.publishableKey) || !window.fetch) { say("error"); return; }
      notifySending = true;
      var refocus = document.activeElement === btn;
      btn.disabled = true;
      form.setAttribute("aria-busy", "true");
      var ctrl = window.AbortController ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 15000);
      fetch(String(CFG.url).replace(/\/+$/, "") + "/rest/v1/rpc/request_stock_alert", {
        method: "POST",
        headers: { apikey: CFG.publishableKey, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ p_product: p.uuid, p_colour: cur.id || "", p_size: size, p_email: email }),
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      }).then(function (answer) {
        if (answer === "ok") { say("ok", okText); input.value = ""; }
        else say(answer === "invalid" || answer === "busy" ? answer : "error");
      }).catch(function (err) {
        if (window.console) console.warn("Notify me failed:", err && err.message);
        say("error");
      }).then(function () {
        clearTimeout(timer);
        notifySending = false;
        btn.disabled = false;
        form.removeAttribute("aria-busy");
        if (refocus && (!document.activeElement || document.activeElement === document.body)) btn.focus({ preventScroll: true });
      });
    }
    /* "Only 2 left in stock. Order soon." with a small clock: shown when the
       chosen colour and size has 1–5 left (a stock count from the dashboard);
       updateOrder() fills it in. Each page puts it where it wants it. */
    var LOW_STOCK = 5;
    function lowStockHTML() {
      return '<p class="low-stock" id="' + idp + 'lowStock" role="status" hidden>' +
        '<svg class="low-stock__icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.75" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M8 4.5V8l2.4 1.6" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        "<span></span></p>";
    }
    /* how many of the chosen colour and size are left, or null (no size chosen, or no count) */
    function leftInStock() {
      return selected && typeof cur.stock[selected] === "number" ? cur.stock[selected] : null;
    }
    function qtyHTML() {
      return '<div class="qty qty--pdp" role="group" aria-label="Quantity">' +
        '<button class="qty__btn" type="button" data-step="-1" aria-label="One fewer">−</button>' +
        '<span class="qty__n" id="' + idp + 'qtyN" aria-live="polite">1</span>' +
        '<button class="qty__btn" type="button" data-step="1" aria-label="One more">+</button>' +
      "</div>";
    }
    function hintHTML() { return '<p class="hint" id="' + idp + 'hint" role="status" aria-live="polite"></p>'; }

    /* the most of this colour and size one order can have (a stock count, if there is one) */
    function maxQty() {
      var n = selected && typeof cur.stock[selected] === "number" ? cur.stock[selected] : MAX_QTY;
      return Math.max(1, Math.min(MAX_QTY, n));
    }
    function renderQty() {
      var n = el("qtyN");
      if (!n) return;
      qty = Math.max(1, Math.min(maxQty(), qty));
      n.textContent = String(qty);
      $('[data-step="-1"]', box).disabled = qty <= 1;
      $('[data-step="1"]', box).disabled = qty >= maxQty();
    }

    function message() {
      var colourBit = has(cur.name) ? " in " + cur.name : "";
      if (!anyStock || !stock.length) {
        return "Hi Curvana & Co! Will " + p.name + colourBit + " be back in stock? My size is: \n\n" + pageLink();
      }
      return "Hi Curvana & Co! I'd like to order:\n\n" +
        "Product: " + p.name + "\n" +
        (has(p.code) ? "Product code: " + p.code + "\n" : "") +
        (has(cur.name) ? "Colour: " + cur.name + "\n" : "") +
        "Size: " + selected + "\n" +
        (qty > 1 ? "Quantity: " + qty + "\n" : "") +
        "Price: " + (has(p.price) ? priceText(p) + (qty > 1 ? " each" : "") : "please let me know") + "\n\n" +
        pageLink();
    }
    function setHint(html, kind) {
      var hint = el("hint");
      if (!hint) return;
      hint.innerHTML = html || "";
      hint.className = "hint" + (kind ? " hint--" + kind : "");
    }
    /* WhatsApp links: data-order="main" (no bag: the big button), "small" (the link under Add to bag), "bar" (phones' sticky bar) */
    function updateOrder() {
      var colourOut = !stock.length;
      // this colour sold out in every size: no "Add to bag"; asking on WhatsApp becomes the main button
      var buyRow = $(".buy-row", box);
      if (buyRow) buyRow.hidden = colourOut;
      var buyNow = $("[data-buy-now]", box);
      if (buyNow) buyNow.hidden = colourOut;
      $$("[data-order]", box).forEach(function (b) {
        var kind = b.getAttribute("data-order"), small = kind === "small";
        if (small) {
          b.classList.toggle("wa-link--main", colourOut);
          var spot = colourOut ? buyRow : ($(".wish-btn", box) || el("hint"));      // first under the sizes when it's the main button
          if (spot && spot.nextElementSibling !== b && !(colourOut && b.previousElementSibling === buyRow)) spot.parentNode.insertBefore(b, spot.nextElementSibling);
        }
        $("span", b).textContent = !anyStock ? "Ask about restock"
          : colourOut ? (small ? "Ask about " + (has(cur.name) ? cur.name : "this colour") + " on WhatsApp" : "Ask about restock")
          : small ? (selected ? "Or order size " + selected + " on WhatsApp" : "Or order on WhatsApp")
          : kind === "bar" ? (selected ? "Order size " + selected : "Order on WhatsApp")
          : selected ? "Order size " + selected + " on WhatsApp" : "Order on WhatsApp";
        b.href = waLink(message());
      });
      var left = leftInStock();
      var low = el("lowStock");
      if (low) {
        var isLow = left !== null && left > 0 && left <= LOW_STOCK;
        var lowText = isLow ? "Only " + left + " left in stock. Order soon." : "";
        if ($("span", low).textContent !== lowText) $("span", low).textContent = lowText;   // the screen reader hears it once
        low.hidden = !isLow;
      }
      renderQty();
      if (o.onUpdate) o.onUpdate(api);
    }
    function needSize() {
      var sizesBox = el("sizes"), target = sizesBox;
      var scroll = { behavior: reduceMotion ? "auto" : "smooth", block: "center" };
      if (!stock.length) {
        setHint("Sorry, " + (has(cur.name) ? esc(cur.name) : "this colour") + " is sold out. Please choose another colour, or ask us about a restock on WhatsApp.", "warn");
        target = $(".swatches", box) || sizesBox;
        target.scrollIntoView(scroll);
        var other = $(".swatch:not(.is-out) .swatch__input", box);
        if (other) other.focus({ preventScroll: true });
        return;
      }
      setHint("Please choose your size first.", "warn");
      target.scrollIntoView(scroll);
      target.classList.remove("nudge"); void target.offsetWidth; target.classList.add("nudge");
      var first = $(".size:not(:disabled)", sizesBox);
      if (first) first.focus({ preventScroll: true });
    }
    /* Add to bag; returns true when the piece is in the bag (just added, or already there) */
    function add(toast) {
      if (!stock.length || !selected) { needSize(); return false; }
      var what = "size " + esc(selected) + (multi && has(cur.name) ? " in " + esc(cur.name) : "");
      var r = CART.add(p.uuid, cur.id, selected, qty);
      var bag = '<a href="' + page("bag.html") + '">View bag</a>';
      if (r.ok) {
        setHint("Added " + (r.added > 1 ? r.added + " × " : "") + what + " to your bag" +
          (r.capped ? " (" + r.qty + " in your bag now, " + (r.max < MAX_QTY ? "all we have" : "the most for one order") + ")" : r.qty > r.added ? " (" + r.qty + " in your bag now)" : "") +
          " · " + bag, "ok");
        CART.pulse();
        if (toast && ACC) ACC.toast("Added to your bag.", null, { href: page("bag.html"), text: "View bag" });
        return true;
      }
      // from the sticky bar (toast): the message under the main button is off the screen, so it's a toast too
      var warn = function (text, withBag) {
        setHint(esc(text) + (withBag ? " " + bag : ""), "warn");
        if (toast && ACC) ACC.toast(text, null, withBag ? { href: page("bag.html"), text: "View bag" } : null);
      };
      if (r.reason === "max") {
        warn("You already have " + r.qty + " of size " + selected + (multi && has(cur.name) ? " in " + cur.name : "") + " in your bag" +
          (r.max < MAX_QTY ? ", which is all we have" : ", the most for one order") + ".", true);
        return true;
      }
      if (r.reason === "full") warn("Your bag is full (20 different pieces). Please check out first.", true);
      else warn("Sorry, this size isn't available in this colour.", false);
      return false;
    }

    /* --- colour: new photos, sizes and links --- */
    function setColour(colourId) {
      var c = colourOf(p, colourId);
      if (!c || c === cur) return;
      cur = c;
      stock = colourSizes(cur);
      if (selected && stock.indexOf(selected) < 0) selected = "";
      if (!selected && stock.length === 1) selected = stock[0];
      hideCursor();
      el("gallery").innerHTML = galleryHTML();
      bindGallery();
      var nameEl = el("colourName");
      if (nameEl) nameEl.textContent = cur.name;
      el("sizeLabel").innerHTML = sizeLabel();
      el("sizes").innerHTML = sizeBtnsHTML();
      if (el("notify")) el("notify").innerHTML = notifyHTML();
      setHint("");
      updateOrder();
      if (o.onColour) o.onColour(api);
    }

    /* --- gallery (drawn again when the colour changes) ---
       One photo at a time, sliding sideways (just switching for visitors who
       turned animations off). Phones swipe and see dots; a mouse gets a round
       white cursor with an arrow: left half goes back, right half goes on,
       wrapping round at the ends. Keyboard: arrow keys on the photo, or the
       previous/next buttons, which appear when focused. Thumbnails as before. */
    function bindGallery() {
      var gal = el("gallery"), track = el("track"), n = track.children.length;
      var thumbBtns = $$(".thumb", gal), dots = $$(".gal-dot", gal), count = el("cur"), cursor = $(".gal-cursor", gal);
      function at() { return Math.round(track.scrollLeft / Math.max(1, track.clientWidth)); }
      function go(i) {
        if (n < 2) return;
        i = (i % n + n) % n;
        track.scrollTo({ left: track.clientWidth * i, behavior: reduceMotion ? "auto" : "smooth" });
      }
      function mark() {
        var i = at();
        if (count) count.textContent = i + 1;
        thumbBtns.forEach(function (t) { t.setAttribute("aria-current", Number(t.dataset.i) === i); });
        dots.forEach(function (d, k) { d.classList.toggle("is-on", k === i); });
      }
      thumbBtns.forEach(function (t) { t.onclick = function () { go(Number(t.dataset.i)); }; });
      track.addEventListener("scroll", mark, { passive: true });
      track.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        go(at() + (e.key === "ArrowRight" ? 1 : -1));
      });
      $$("[data-gal]", gal).forEach(function (b) {
        b.onclick = function () { go(at() + (b.getAttribute("data-gal") === "next" ? 1 : -1)); };
      });
      if (!cursor) { hideCursor = function () {}; return; }
      // the round cursor: follows a mouse over the photo, never shown for touch or pens
      var side = 1, mouseIn = false;
      hideCursor = function () { mouseIn = false; gal.classList.remove("has-cursor"); };
      track.addEventListener("pointermove", function (e) {
        if (e.pointerType !== "mouse" || !fineMouse.matches) { hideCursor(); return; }
        var g = cursor.parentNode.getBoundingClientRect(), t = track.getBoundingClientRect();
        side = e.clientX < t.left + t.width / 2 ? -1 : 1;
        cursor.style.transform = "translate(" + (e.clientX - g.left) + "px, " + (e.clientY - g.top) + "px)";
        cursor.classList.toggle("is-back", side < 0);
        mouseIn = true;
        gal.classList.add("has-cursor");
      });
      track.addEventListener("pointerleave", hideCursor);
      track.addEventListener("pointercancel", hideCursor);
      track.addEventListener("click", function () { if (mouseIn && fineMouse.matches) go(at() + side); });
    }

    /* wire up everything inside "el": the gallery (id idp+"gallery"), sizes, quantity, buttons */
    function bind(container) {
      box = container;
      el("sizes").addEventListener("click", function (e) {
        var b = e.target.closest(".size");
        if (!b || b.disabled) return;
        selected = selected === b.dataset.s ? "" : b.dataset.s;
        $$(".size", el("sizes")).forEach(function (x) { x.setAttribute("aria-pressed", x.dataset.s === selected); });
        setHint("");
        updateOrder();
      });
      box.addEventListener("click", function (e) {
        var step = e.target.closest("[data-step]");
        if (step && !step.disabled) { qty += Number(step.getAttribute("data-step")); renderQty(); updateOrder(); return; }
        var addB = e.target.closest("[data-add]");
        if (addB) { add(addB.getAttribute("data-add") === "toast"); return; }
        if (e.target.closest("[data-buy-now]")) { if (add(false)) location.href = page("checkout.html"); return; }
        var order = e.target.closest("[data-order]");
        if (order && stock.length && !selected) { e.preventDefault(); needSize(); return; }
        var ask = e.target.closest("[data-notify-open]");
        if (ask) {
          var form = el("notifyForm"), open = form.hidden;
          form.hidden = !open;
          ask.setAttribute("aria-expanded", String(open));
          if (open) form.elements.email.focus();
        }
      });
      box.addEventListener("submit", function (e) {
        if (!e.target.matches || !e.target.matches(".notify__form")) return;
        e.preventDefault();
        sendNotify(e.target);
      });
      box.addEventListener("input", function (e) {
        if (e.target.name === "email" && e.target.closest(".notify__form") && e.target.getAttribute("aria-invalid")) {
          e.target.removeAttribute("aria-invalid");
          var m = el("notifyMsg"); if (m) m.textContent = "";
        }
      });
      box.addEventListener("change", function (e) {
        if (e.target.matches && e.target.matches(".swatch__input")) setColour(e.target.value);
      });
      updateOrder();
      bindGallery();
    }
    function destroy() {
      hideCursor();
      cursorHiders = cursorHiders.filter(function (f) { return f !== cursorHider; });
    }

    /* for the product page's sticky bar: the same choices as the main form */
    function setSize(s) {
      s = stock.indexOf(s) > -1 ? s : "";
      if (s === selected) return;
      selected = s;
      $$(".size", el("sizes")).forEach(function (x) { x.setAttribute("aria-pressed", x.dataset.s === selected); });
      setHint("");
      updateOrder();
    }
    function setQty(n) { qty = n; renderQty(); updateOrder(); }

    var api = {
      p: p, idx: idx, multi: multi, anyStock: anyStock, canBuy: canBuy,
      cur: function () { return cur; },
      selected: function () { return selected; },
      stock: function () { return stock; },
      qty: function () { return qty; },
      maxQty: maxQty, setSize: setSize, setQty: setQty, add: add, needSize: needSize,
      titleText: titleText, galleryHTML: galleryHTML, colourHTML: colourHTML, sizesHTML: sizesHTML,
      qtyHTML: qtyHTML, hintHTML: hintHTML, lowStockHTML: lowStockHTML, setHint: setHint, bind: bind, destroy: destroy
    };
    return api;
  }

  /* ================= PRODUCT PAGE (/product/<slug>) ================= */
  /* not found by its address: maybe an old one (13_clean_product_urls.sql)
     or the product's id. Cloudflare (worker.js) normally sends those on
     before the page loads; this covers the rest (e.g. Live Server). */
  function findMovedProduct(key, done) {
    var byId = PRODUCTS.filter(function (x) { return x.uuid === key; })[0];
    if (byId || !key || !/^[a-z0-9-]+$/.test(key) || !window.fetch) { done(byId || null); return; }
    fetch(String(CFG.url).replace(/\/+$/, "") + "/rest/v1/product_old_slugs?select=product_id&limit=1&old_slug=eq." + encodeURIComponent(key),
      { headers: { apikey: CFG.publishableKey } })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        var id = rows && rows[0] && rows[0].product_id;
        done(PRODUCTS.filter(function (x) { return id && x.uuid === id; })[0] || null);
      }, function () { done(null); });
  }

  function initProduct() {
    var root = $("#product");
    if (!root) return;

    var q = new URLSearchParams(location.search);
    var id = productKey();
    var p = PRODUCTS.filter(function (x) { return x.id === id; })[0];

    if (!p) {
      findMovedProduct(id, function (moved) {
        if (!moved) return;
        var colour = q.get("colour");
        location.replace(new URL(productUrl(moved, has(colour) ? colour : null), document.baseURI).href);
      });
      document.title = "Not found — Curvana & Co";
      // a missing product: keep this address out of search results
      var robots = document.createElement("meta");
      robots.name = "robots"; robots.content = "noindex";
      document.head.appendChild(robots);
      root.innerHTML = '<div class="container pdp-empty">' +
        '<p class="eyebrow">Not found</p><h1>This piece isn\'t available.</h1>' +
        "<p>It may have sold out or moved. Browse the full collection instead.</p>" +
        '<a class="btn btn--solid" href="' + page("shop.html") + '">Back to the collection</a></div>';
      return;
    }

    rememberViewed(p);

    /* the colour shown: from the link (?colour=olive), otherwise the first one */
    var b = buyer(p, {
      colour: q.get("colour"),
      onUpdate: function (api) {
        var selected = api.selected();
        $$("#product tr[data-size]").forEach(function (tr) { tr.classList.toggle("is-selected", tr.dataset.size === selected); });
        syncBar(api);
      },
      onColour: function (api) {
        var cur = api.cur();
        barPhoto(cur);
        $$('[data-heart="' + p.uuid + '"]', root).forEach(function (h) { h.setAttribute("data-heart-colour", cur.id); });
        document.title = api.titleText() + " — Curvana & Co";
        try {
          var u = new URL(location.href);
          u.searchParams.set("colour", cur.id);
          history.replaceState(null, "", u.pathname + u.search + u.hash);
        } catch (err) { /* the link just doesn't change */ }
      }
    });
    var canBuy = b.canBuy;

    /* page title + description for the browser tab and Google */
    document.title = b.titleText() + " — Curvana & Co";
    // canonical address: the product itself, without the colour choice (?colour=…)
    var site = (CFG && CFG.siteUrl) || location.origin;
    var canon = $('link[rel="canonical"]');
    if (!canon) { canon = document.createElement("link"); canon.rel = "canonical"; document.head.appendChild(canon); }
    canon.href = site + "/product/" + encodeURIComponent(p.id);
    setHead('meta[property="og:url"]', "content", canon.href);
    // breadcrumb for Google: Home › Shop › Dresses › this piece
    var pc = categoryByName(p.category);
    setBreadcrumb([["Home", SITE_URL + "/"], ["Shop", SITE_URL + "/shop"]]
      .concat(p.category ? [[p.category, SITE_URL + "/shop/" + encodeURIComponent(pc ? pc.slug : slug(p.category))]] : [])
      .concat([[p.name, canon.href]]));
    var metaDesc = $('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute("content", has(p.description)
      ? p.description
      : b.titleText() + " by Curvana & Co. Plus-size " + p.category.toLowerCase() + " in sizes " + SIZE_RANGE + ". Islandwide delivery in Sri Lanka. Order on WhatsApp.");

    /* measurements table */
    var mRows = p.measurements || {};
    var cols = [];
    Object.keys(mRows).forEach(function (s) {
      Object.keys(mRows[s] || {}).forEach(function (c) { if (cols.indexOf(c) < 0) cols.push(c); });
    });
    var anyMeasure = Object.keys(mRows).some(function (s) {
      return cols.some(function (c) { return has(mRows[s][c]); });
    });
    // fits the column, never scrolls sideways (css/product.css → .size-table--fit);
    // inches get one " (not two, when it was typed in the dashboard already)
    var inch = function (v) { v = String(v).trim(); return /["″”]$/.test(v) ? v.replace(/["″”]+$/, '"') : v + '"'; };
    var mTable = cols.length
      ? '<div class="table-box table-box--fit"><table class="size-table size-table--fit' + (cols.length > 5 ? " size-table--many" : "") + '"><thead><tr><th scope="col">Size</th>' + cols.map(function (c) { return '<th scope="col">' + esc(c) + "</th>"; }).join("") + "</tr></thead><tbody>" +
        Object.keys(mRows).map(function (s) {
          return '<tr data-size="' + esc(s) + '"><td>' + esc(s) + "</td>" + cols.map(function (c) {
            var v = mRows[s][c];
            return "<td>" + (has(v) ? esc(inch(v)) : "—") + "</td>";
          }).join("") + "</tr>";
        }).join("") + "</tbody></table></div>"
      : "";
    var mNote = anyMeasure
      ? '<p class="note">Garment measurements in inches — these are measurements of the clothing, not of the body.</p>'
      : '<p class="note missing">Garment measurements for this style are coming soon. Message us on WhatsApp and we\'ll share them.</p>';

    /* "Details & care": the description (occasion, fabric, fit, wash & care,
       the model and the product code are the spec list under the buttons) */
    var detailsBody = has(p.description) ? '<p class="desc">' + esc(p.description) + "</p>" : "";


    root.innerHTML =
      '<div class="container pdp-wrap">' +
        '<nav class="crumbs" aria-label="Breadcrumb"><a href="' + page("shop.html") + '">Shop</a><span aria-hidden="true">/</span>' +
          (has(p.category) ? '<a href="' + esc(categoryUrl(p.category)) + '">' + esc(p.category) + '</a><span aria-hidden="true">/</span>' : "") +
          '<span aria-current="page">' + esc(p.name) + "</span></nav>" +
        '<div class="pdp">' +
          '<div class="gallery" id="gallery">' + b.galleryHTML() + "</div>" +
          '<div class="info">' +
            '<p class="eyebrow">' + esc(p.category) + (p.wasPrice ? " · Sale" : "") + (p.isNew ? " · New" : "") + "</p>" +
            '<h1 class="info__title">' + esc(p.name) + "</h1>" +
            priceHTML(p, "info__price") +
            '<div class="colour-pick">' + b.colourHTML() + "</div>" +
            b.sizesHTML() +
            (canBuy
              ? '<div class="buy-row">' + b.qtyHTML() +
                  '<button class="btn btn--solid btn--lg add-btn" id="addBtn" type="button" data-add>' + icon("bag") + "<span>Add to bag</span></button>" +
                "</div>" +
                '<button class="btn btn--outline btn--lg pdp-buy-now" type="button" data-buy-now>Buy now</button>'
              : '<a class="btn btn--solid btn--lg order-btn" id="orderBtn" data-order="main" href="#" target="_blank" rel="noopener">' + icon("wa") + "<span></span></a>") +
            b.hintHTML() +
            heart(p, "button") +
            (canBuy ? '<a class="wa-link" data-order="small" href="#" target="_blank" rel="noopener">' + icon("wa") + "<span></span></a>" : "") +
            // the details list, model line, colour note, "Only 2 left" and the ✓ lines, then the sections
            '<div class="pdp-facts">' +
              specListHTML(p) +
              colourNoteHTML() +
              b.lowStockHTML() +
              tickLinesHTML() +
            "</div>" +
            acc("Size &amp; measurements", mTable + mNote, true) +
            (detailsBody ? acc("Details &amp; care", detailsBody, has(p.description)) : "") +
            deliveryAcc() +
          "</div>" +
        "</div>" +
      "</div>" +
      relatedHTML(p) +
      /* the sticky bar: computers get the photo, name, price, size, quantity and
         Add to bag; phones just the price and Add to bag (css/product.css) */
      '<div class="buybar" id="buybar" aria-hidden="true" inert>' +
        '<div class="buybar__in">' +
          '<span class="bb-photo" id="bbPhoto" aria-hidden="true"></span>' +
          '<div class="bb-text"><b>' + esc(p.name) + '</b><span id="bbPrice"></span></div>' +
          (canBuy
            ? '<label class="visually-hidden" for="bbSize">Size</label><select class="bb-size" id="bbSize"></select>' +
              '<div class="qty bb-qty" role="group" aria-label="Quantity">' +
                '<button class="qty__btn" type="button" data-bb-step="-1" aria-label="One fewer">−</button>' +
                '<span class="qty__n" id="bbQty">1</span>' +
                '<button class="qty__btn" type="button" data-bb-step="1" aria-label="One more">+</button>' +
              "</div>" +
              '<button class="btn btn--solid bb-add" id="addBtn2" type="button" data-bb-add>Add to bag</button>'
            : '<a class="btn btn--solid order-btn" id="orderBtn2" data-order="bar" href="#" target="_blank" rel="noopener">' + icon("wa") + "<span></span></a>") +
        "</div>" +
      "</div>";

    $$('[data-heart="' + p.uuid + '"]', root).forEach(function (h) { h.setAttribute("data-heart-colour", b.cur().id); });
    var bar = $("#buybar");
    barPhoto(b.cur());
    b.bind(root);
    showRecent($(".related", root) || root.firstElementChild, 1, p);

    /* --- the sticky bar: the same choices as the main form, both ways --- */
    function barPhoto(c) {
      var box = $("#bbPhoto"), ph = c && c.photos[0];
      if (box) box.innerHTML = ph ? '<img src="' + esc(ph.small || ph.src) + '" alt="" width="40" height="50" decoding="async">' : "";
    }
    var barColour = null;
    function syncBar(api) {
      var price = $("#bbPrice"), cur = api.cur();
      if (price) price.textContent = fmtPrice(p.price) + (p.wasPrice ? " (−" + p.salePct + "%)" : "") + (api.multi && has(cur.name) ? " · " + cur.name : "");
      var sel = $("#bbSize");
      if (!sel) return;
      if (barColour !== cur.id) {           // a new colour: its sizes in stock
        barColour = cur.id;
        var inStockNow = api.stock();
        sel.innerHTML = '<option value="">Size</option>' + ALL_SIZES.map(function (s) {
          var ok = inStockNow.indexOf(s) > -1, uk = ukSize(s);
          return '<option value="' + s + '"' + (ok ? "" : " disabled") + ">" + s + (has(uk) ? " (UK " + esc(uk) + ")" : "") + (ok ? "" : " – sold out") + "</option>";
        }).join("");
      }
      sel.value = api.selected();
      if (api.selected()) sel.classList.remove("is-needed");
      $("#bbQty").textContent = String(api.qty());
      $('[data-bb-step="-1"]', bar).disabled = api.qty() <= 1;
      $('[data-bb-step="1"]', bar).disabled = api.qty() >= api.maxQty();
      showBar();
    }
    if (canBuy) {
      $("#bbSize").addEventListener("change", function (e) { b.setSize(e.target.value); });
      bar.addEventListener("click", function (e) {
        var step = e.target.closest("[data-bb-step]");
        if (step && !step.disabled) { b.setQty(b.qty() + Number(step.getAttribute("data-bb-step"))); return; }
        if (!e.target.closest("[data-bb-add]")) return;
        if (!b.selected()) {
          var sel = $("#bbSize");
          if (sel.offsetParent) {             // computers: the size box is right here
            sel.classList.remove("is-needed"); void sel.offsetWidth; sel.classList.add("is-needed");
            sel.focus();
            if (ACC) ACC.toast("Please choose your size first.");
          } else {
            b.needSize();                     // phones: up to the size buttons, which give a little shake
          }
          return;
        }
        b.add(true);
      });
    }

    /* shown once the main Add to bag button has scrolled up out of view; hidden
       again when it comes back, when the footer comes into view (so the bar
       never covers it), and while this colour is sold out */
    var mainBtn = $("#addBtn") || $("#orderBtn");
    var pastMain = false, footerIn = false;
    function showBar() {
      if (!bar) return;
      var show = pastMain && !footerIn && (!canBuy || b.stock().length > 0);
      bar.classList.toggle("show", show);
      bar.setAttribute("aria-hidden", String(!show));
      bar.inert = !show;
    }
    if ("IntersectionObserver" in window && mainBtn) {
      new IntersectionObserver(function (entries) {
        var e = entries[0];
        pastMain = !e.isIntersecting && e.boundingClientRect.bottom < 0;
        showBar();
      }).observe(mainBtn);
      var footer = $(".site-footer");
      if (footer) new IntersectionObserver(function (entries) { footerIn = entries[0].isIntersecting; showBar(); }).observe(footer);
    }
  }

  /* ================= QUICK VIEW (the "Choose options" buttons) =================
     A popup with the photos and everything needed to buy, on the same page.
     Any button with data-quick="<product web address>" (and optionally
     data-quick-colour) opens it: the product cards and the wishlist rows.
     It's a <dialog>: Esc closes it, focus stays inside while it's open and
     goes back to the button afterwards; the page behind doesn't scroll. */
  var quick = null;          // { dlg, body, buyer, opener }
  function quickDialog() {
    if (quick) return quick;
    var dlg = document.createElement("dialog");
    dlg.className = "qv";
    dlg.setAttribute("aria-labelledby", "qv-title");
    dlg.innerHTML = '<button class="qv__close" type="button" data-qv-close>' + icon("close") + '<span class="visually-hidden">Close</span></button>' +
      '<div class="qv__panel"><div class="qv__body"></div></div>';
    document.body.appendChild(dlg);
    quick = { dlg: dlg, body: $(".qv__body", dlg), buyer: null, opener: null };
    // the dim background is the <dialog> itself: close on a click that started and ended there (not a text selection dragged out)
    var downOnBackdrop = false;
    dlg.addEventListener("pointerdown", function (e) { downOnBackdrop = e.target === dlg; });
    dlg.addEventListener("click", function (e) {
      if ((e.target === dlg && downOnBackdrop) || e.target.closest("[data-qv-close]")) dlg.close();      // the dim background, or X
      downOnBackdrop = false;
    });
    dlg.addEventListener("close", function () {
      if (dlg.open) return;
      document.documentElement.classList.remove("qv-open");
      if (quick.buyer) quick.buyer.destroy();
      quick.buyer = null;
      quick.body.innerHTML = "";
      var back = quick.opener && document.contains(quick.opener) ? quick.opener : $("main h1, h1");
      if (back) { if (!back.hasAttribute("tabindex") && !/^(A|BUTTON|INPUT)$/.test(back.tagName)) back.setAttribute("tabindex", "-1"); back.focus({ preventScroll: true }); }
    });
    return quick;
  }
  function openQuick(p, colourId, opener) {
    var qv = quickDialog();
    if (qv.dlg.open) return;
    var b = buyer(p, {
      idp: "qv-",
      colour: colourId,
      onColour: function (api) { var more = $(".qv__more", qv.body); if (more) more.href = productUrl(p, api.cur().id); }
    });
    qv.buyer = b;
    qv.opener = opener || null;
    var url = productUrl(p, b.cur().id);
    qv.body.innerHTML =
      '<div class="qv__gallery gallery" id="qv-gallery">' + b.galleryHTML() + "</div>" +
      '<div class="qv__info">' +
        '<h2 class="qv__title" id="qv-title">' + esc(p.name) + "</h2>" +
        priceHTML(p, "qv__price") +
        kokoHTML(p.price) +
        '<div class="colour-pick">' + b.colourHTML() + "</div>" +
        b.sizesHTML() +
        (b.canBuy
          ? '<div class="buy-row">' + b.qtyHTML() +
              '<button class="btn btn--outline btn--lg add-btn" type="button" data-add>Add to bag</button>' +
            "</div>" +
            '<button class="btn btn--solid btn--lg qv__buy" type="button" data-buy-now>Buy now</button>' +
            b.hintHTML() +
            '<a class="wa-link" data-order="small" href="#" target="_blank" rel="noopener">' + icon("wa") + "<span></span></a>"
          : '<a class="btn btn--solid btn--lg order-btn" data-order="main" href="#" target="_blank" rel="noopener">' + icon("wa") + "<span></span></a>" + b.hintHTML()) +
        // the spec list (occasion … about the model … product code), the colour note and "Only 2 left", as on the product page
        specListHTML(p) +
        colourNoteHTML() +
        b.lowStockHTML() +
        deliveryAcc() +
        '<a class="qv__more" href="' + url + '">View full details</a>' +
      "</div>";
    document.documentElement.classList.add("qv-open");
    qv.dlg.showModal();
    $(".qv__panel", qv.dlg).scrollTop = 0;
    b.bind(qv.body);
    var title = $("#qv-title", qv.body);
    title.setAttribute("tabindex", "-1");
    title.focus({ preventScroll: true });       // the name is read first; Tab goes on to the photos and options
  }
  function initQuickView() {
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-quick]");
      if (!b) return;
      var p = PRODUCTS.filter(function (x) { return x.id === b.getAttribute("data-quick"); })[0];
      if (!p) return;                       // not loaded: the button's own link (if any) still works
      e.preventDefault();
      openQuick(p, b.getAttribute("data-quick-colour"), b);
    });
  }
  initQuickView();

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
        "Price: " + (has(p.price) ? priceText(p) : "please let me know") + "\n" +
        "My size is: \n\n" + absUrl(p, c);
    }
    function wholeMessage(items) {
      return "Hi Curvana & Co! Here's my wishlist. I'd like to order:\n\n" +
        items.map(function (p, i) {
          var c = savedColour(p);
          return (i + 1) + ". " + nameWithColour(p, c) + ", " + (has(p.price) ? priceText(p) : "price on request") +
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
    function wishPhoto(ph) { return ph && has(ph.small) ? { src: ph.small, alt: ph.alt } : ph; }
    /* the second photo of the saved colour, if there is one */
    function wishPhoto2(c) { var a = c.photos[0], b2 = c.photos[1]; return a && has(a.src) && b2 && has(b2.src) ? wishPhoto(b2) : null; }
    function itemHTML(p) {
      var c = savedColour(p), url = productUrl(p, c.id), stock = colourSizes(c), out = !stock.length;
      var others = p.colours.length - 1;
      var range = !stock.length ? "Sold out" + (others && inStock(p).length ? " in this colour" : "")
        : stock.length === ALL_SIZES.length ? "Sizes " + SIZE_RANGE : "In stock: " + stock.join(", ");
      return '<li class="wish-item">' +
        '<a class="wish-item__media" href="' + url + '" tabindex="-1" aria-hidden="true"' + (wishPhoto2(c) ? " data-swap" : "") + ">" +
          photoBox(wishPhoto(c.photos[0] || p.photos[0]), "No photo", { bg: tone(PRODUCTS.indexOf(p)), extra: swapImg(wishPhoto2(c), "9rem") }) + "</a>" +
        '<div class="wish-item__body">' +
          '<h2 class="wish-item__name"><a href="' + url + '">' + esc(p.name) + "</a></h2>" +
          '<p class="wish-item__meta">' + (has(c.name) ? (others ? swatchDot(c) : "") + esc(c.name) : "") +
            (has(c.name) && has(p.category) ? " · " : "") + esc(p.category) +
            (others ? " · " + plural(others, "more colour", "more colours") : "") + "</p>" +
          priceHTML(p, "wish-item__price") +
          '<p class="wish-item__meta">' + esc(range) + "</p>" +
          sizesHTML(c) +
          '<div class="wish-item__actions">' +
            (!inStock(p).length ? "" : '<button class="btn btn--outline" type="button" data-quick="' + esc(p.id) + '" data-quick-colour="' + esc(c.id) + '">Choose options<span class="visually-hidden">: ' + esc(nameWithColour(p, c)) + "</span></button>") +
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
          '<a class="btn btn--solid" href="' + page("shop.html") + '">Explore the collection</a></div>';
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

  /* ---------- "You may also like" (product pages, and under the bag) ----------
     Up to 4 other pieces for the pieces in "to" (one product, or everything in
     the bag). First the ones picked in the dashboard (product → Related
     products), then the same category, closest price first, then the rest,
     closest price first. Never a sold-out piece, or one of "to" itself
     (hidden ones aren't in PRODUCTS at all). */
  var RELATED_MAX = 4;
  function relatedTo(to) {
    var ok = function (x) { return x && to.indexOf(x) < 0 && inStock(x).length > 0; };
    var out = [], most = Math.max.apply(null, [0].concat(to.map(function (p) { return p.related.length; })));
    // several pieces in the bag: the first pick of each, then the second of each …
    for (var i = 0; i < most; i++) {
      to.forEach(function (p) {
        var x = PRODUCTS.filter(function (y) { return y.uuid === p.related[i]; })[0];
        if (ok(x) && out.indexOf(x) < 0) out.push(x);
      });
    }
    var rest = PRODUCTS.filter(function (x) { return ok(x) && out.indexOf(x) < 0; }).map(function (x, n) {
      var same = to.filter(function (p) { return p.category === x.category; });
      var gaps = (same.length ? same : to).map(function (p) { return has(p.price) && has(x.price) ? Math.abs(p.price - x.price) : Infinity; });
      return { p: x, same: same.length ? 0 : 1, gap: Math.min.apply(null, gaps), n: n };
    });
    rest.sort(function (a, b) { return a.same - b.same || (a.gap === b.gap ? a.n - b.n : a.gap < b.gap ? -1 : 1); });
    return out.concat(rest.map(function (r) { return r.p; })).slice(0, RELATED_MAX);
  }
  function relatedSection(list) {
    if (!list.length) return "";
    return '<section class="section section--alt related" aria-labelledby="related-title"><div class="container">' +
      '<p class="eyebrow">More to love</p><h2 class="section-title" id="related-title">You may also like.</h2>' +
      '<ul class="product-grid">' + list.map(function (p) { return cardHTML(p); }).join("") + "</ul></div></section>";
  }
  function relatedHTML(p) { return relatedSection(relatedTo([p])); }
  /* under the bag: again whenever the pieces in it change (not for a new quantity) */
  function initBagRelated() {
    var box = $("#bagRelated"), shown = null;
    if (!box || !CART) return;
    function draw() {
      var ids = CART.lines().map(function (l) { return l.id; });
      var mine = PRODUCTS.filter(function (p) { return ids.indexOf(p.uuid) > -1; });
      var list = mine.length ? relatedTo(mine) : [];
      var key = list.map(function (p) { return p.uuid; }).join();
      if (key === shown) return;
      shown = key;
      box.innerHTML = relatedSection(list);
    }
    CART.onChange(draw);
    draw();
  }

  /* ================= SEASONAL BANNERS =================
     Dashboard → Site photos & home page → Banners (supabase/22_banners_related.sql).
     Two places: the thin bar at the very top of every page (up to 3 messages
     that take turns) and a banner on the home page, under the hero (the first one).
     The database only gives out banners that are on and within their dates, by
     its own clock, so the page just shows what it gets. It asks again when a
     banner's end comes and when someone returns to the page after a while.
     Works on its own: if it fails (or before 22 is run) the page simply has
     no banners. */
  var BAR_MAX = 3, BAR_TURN_MS = 6000, BANNER_AGAIN_MS = 5 * 60000;
  var CLOSED_KEY = "curvana-closed-bars", BANNER_CACHE = "curvana-banners";
  var banners = [], bannersAt = 0, bannersBusy = false, bannerTimer = 0, homeReady = false, barShown = null, barTurn = 0;

  function bannerLink(v) {
    v = safeLink(v);
    // "#about" is a part of the home page, from whatever page the bar is on
    return v.charAt(0) === "#" ? (ROOT || "./") + v : v;
  }
  function bannersFrom(rows) {
    return (Array.isArray(rows) ? rows : []).filter(function (r) { return r && has(r.id) && has(r.text); }).map(function (r) {
      return { id: String(r.id), place: r.place, text: String(r.text).trim(), link: bannerLink(r.link), photo: ownPhoto(r.photo), ends: Date.parse(r.ends_at || "") };
    });
  }
  /* what a closed bar is remembered by: the message, so a changed text shows again */
  function barKey(b) {
    var h = 0, s = b.text;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return b.id + ":" + (h >>> 0).toString(36);
  }
  var closedNow = [];            // for this page, if the browser doesn't allow storage
  function closedBars() {
    var a = [];
    try { a = JSON.parse(localStorage.getItem(CLOSED_KEY) || "[]"); } catch (e) { /* none */ }
    return (Array.isArray(a) ? a : []).concat(closedNow);
  }
  function closeBars(list) {
    var keys = list.map(barKey);
    var all = keys.concat(closedBars().filter(function (k) { return keys.indexOf(k) < 0; })).slice(0, 30);
    closedNow = keys.concat(closedNow);
    try { localStorage.setItem(CLOSED_KEY, JSON.stringify(all)); } catch (e) { /* closed on this page only */ }
  }

  function loadBanners() {
    if (bannersBusy || !window.fetch || !has(CFG.url) || !has(CFG.publishableKey)) return;
    bannersBusy = true;
    fetch(String(CFG.url).replace(/\/+$/, "") + "/rest/v1/banners?select=id,place,text,link,photo,ends_at&order=position.asc,created_at.asc", {
      headers: { apikey: CFG.publishableKey, Accept: "application/json" }, cache: "no-store"
    }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);      // 404: 22 isn't run yet
      return res.json();
    }).then(function (rows) {
      // the next page of this visit shows the bar straight away, without a jump
      try { sessionStorage.setItem(BANNER_CACHE, JSON.stringify(rows)); } catch (e) { /* not needed */ }
      banners = bannersFrom(rows);
      drawBanners();
    }).catch(function () { /* no banners, or keep the ones shown */ }).then(function () {
      bannersBusy = false;
      bannersAt = Date.now();
      // ask again just after the next one ends
      clearTimeout(bannerTimer);
      var next = Math.min.apply(null, banners.map(function (b) { return b.ends > Date.now() ? b.ends : Infinity; }));
      if (next - Date.now() < 24 * 3600000) bannerTimer = setTimeout(loadBanners, next - Date.now() + 1500);
    });
  }
  function initBanners() {
    var before = null;
    try { before = JSON.parse(sessionStorage.getItem(BANNER_CACHE) || "null"); } catch (e) { /* none */ }
    banners = bannersFrom(before).filter(function (b) { return !(b.ends <= Date.now()); });
    drawBanners();
    loadBanners();
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && Date.now() - bannersAt > BANNER_AGAIN_MS) loadBanners();
    });
  }
  function drawBanners() { drawBar(); if (homeReady) drawHomeBanner(); }

  /* --- the bar --- */
  function barIcon(d) { return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="' + d + '" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>'; }
  function drawBar() {
    var closed = closedBars();
    var list = banners.filter(function (b) { return b.place === "bar" || b.place === "both"; }).slice(0, BAR_MAX)
      .filter(function (b) { return closed.indexOf(barKey(b)) < 0; });
    var key = JSON.stringify(list), old = $("#announce"), n = list.length;
    if (key === barShown) return;                // nothing changed: leave it as it is
    barShown = key;
    clearInterval(barTurn);
    if (old) old.remove();
    document.documentElement.classList.toggle("has-announce", n > 0);
    if (!n) { window.dispatchEvent(new Event("resize")); return; }
    var bar = document.createElement("section");
    bar.className = "announce on-dark" + (n > 1 ? " announce--many" : "");
    bar.id = "announce";
    bar.setAttribute("aria-label", "Announcements");
    bar.innerHTML =
      (n > 1 ? '<button class="announce__btn" type="button" data-bar="-1">' + barIcon("M15 6l-6 6 6 6") + '<span class="visually-hidden">Previous message</span></button>' : "") +
      '<div class="announce__list">' + list.map(function (b) {
        var text = '<span class="announce__text">' + esc(b.text) + "</span>";
        return '<div class="announce__item">' +
          (b.photo ? '<span class="announce__photo" aria-hidden="true">' + imgTag(b.photo, { alt: "", sizes: "100vw" }) + "</span>" : "") +
          (b.link ? '<a href="' + esc(b.link) + '">' + text + "</a>" : text) + "</div>";
      }).join("") + "</div>" +
      (n > 1 ? '<button class="announce__btn" type="button" data-bar="1">' + barIcon("M9 6l6 6-6 6") + '<span class="visually-hidden">Next message</span></button>' : "") +
      '<button class="announce__btn announce__close" type="button" data-bar-close>' + barIcon("M6 6l12 12M18 6L6 18") + '<span class="visually-hidden">Close announcements</span></button>';
    var items = $$(".announce__item", bar), at = 0;
    function show(i) {
      at = (i + n) % n;
      // the others are hidden from the keyboard and screen readers too (CSS: visibility)
      items.forEach(function (el, k) { el.classList.toggle("is-on", k === at); });
    }
    show(0);
    var header = $("[data-header]");
    if (header) header.parentNode.insertBefore(bar, header); else document.body.insertBefore(bar, document.body.firstChild);
    bar.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      if (b.hasAttribute("data-bar")) { clearInterval(barTurn); show(at + Number(b.getAttribute("data-bar"))); return; }   // moved by hand: no more turning by itself
      closeBars(list);
      drawBar();
      var next = $("[data-header] a, [data-header] button");
      if (next) next.focus({ preventScroll: true });
    });
    // they take turns, except with reduced motion, or while someone points at the bar or uses it with the keyboard
    if (n > 1 && !reduceMotion) barTurn = setInterval(function () {
      if (!document.hidden && !bar.matches(":hover") && !bar.contains(document.activeElement)) show(at + 1);
    }, BAR_TURN_MS);
    // the hero is the height of the screen less the bar (css/home.css)
    var measure = function () { document.documentElement.style.setProperty("--announce-height", bar.offsetHeight + "px"); };
    measure();
    if ("ResizeObserver" in window) new ResizeObserver(measure).observe(bar);
    window.dispatchEvent(new Event("resize"));     // the header over the hero looks again where it is
  }

  /* --- the home page banner: the first one, right under the hero --- */
  var homeShown = null;
  function drawHomeBanner() {
    var hero = $("#hero"), b = banners.filter(function (x) { return x.place === "home" || x.place === "both"; })[0];
    if (!hero) return;
    var key = JSON.stringify(b || null), old = $("#season");
    if (key === homeShown) return;
    homeShown = key;
    if (old) old.remove();
    if (!b) return;
    var inner = '<span class="season__photo">' + imgTag(b.photo, { sizes: "100vw" }) + "</span>" +
      '<span class="season__content"><span class="season__text" role="heading" aria-level="2" id="season-title">' + esc(b.text) + "</span>" +
        (b.link ? '<span class="season__btn" aria-hidden="true">Discover</span>' : "") + "</span>";
    hero.insertAdjacentHTML("afterend", '<section class="season on-photo' + (b.photo ? "" : " season--plain") + '" id="season" aria-labelledby="season-title">' +
      (b.link ? '<a class="season__in" href="' + esc(b.link) + '">' + inner + "</a>" : '<div class="season__in">' + inner + "</div>") + "</section>");
  }

  /* ---------- newsletter: "Join the Curvana list" above the footer ----------
     Sends the address to subscribe_newsletter (supabase/09_newsletter.sql) with the
     publishable key. The database answers ok / invalid / busy ("ok" also when the
     address was already on the list, so the form never reveals who's on it); no
     emails are sent. Works on its own, even if the shop's data didn't load. */
  var NEWSLETTER_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/;
  var NEWSLETTER_MSG = {
    ok: "Thank you! You're on the list.",
    invalid: "Please type a valid email address, like name@example.com.",
    busy: "Lots of sign-ups just now. Please try again in a few minutes.",
    error: "Sorry, we couldn't sign you up just now. Please try again later."
  };
  function initNewsletter() {
    $$("[data-newsletter]").forEach(function (form) {
      var input = form.querySelector('input[type="email"]');
      var trap = form.querySelector('[name="company"]');
      var btn = form.querySelector('button[type="submit"]');
      var msg = document.getElementById(input.getAttribute("aria-describedby"));
      var sending = false;

      function say(kind) {
        msg.textContent = NEWSLETTER_MSG[kind] || NEWSLETTER_MSG.error;
        msg.classList.toggle("is-ok", kind === "ok");
        msg.classList.toggle("is-error", kind !== "ok");
        if (kind === "invalid") input.setAttribute("aria-invalid", "true");
        else input.removeAttribute("aria-invalid");
      }
      var refocus = false;
      function busy(on) {
        sending = on;
        // disabling the button drops keyboard focus: give it back afterwards
        if (on) refocus = document.activeElement === btn;
        btn.disabled = on;
        if (!on && refocus && (!document.activeElement || document.activeElement === document.body)) btn.focus({ preventScroll: true });
        if (on) form.setAttribute("aria-busy", "true"); else form.removeAttribute("aria-busy");
      }
      input.addEventListener("input", function () {
        if (input.getAttribute("aria-invalid")) { input.removeAttribute("aria-invalid"); msg.textContent = ""; }
      });

      form.addEventListener("submit", function (e) {
        e.preventDefault();
        if (sending) return;
        var email = String(input.value || "").trim().toLowerCase();
        msg.textContent = "";
        if (!NEWSLETTER_EMAIL.test(email) || email.length > 254) { say("invalid"); input.focus(); return; }
        // a bot filled in the hidden box: act as if it worked, send nothing
        if (trap && trap.value) { say("ok"); input.value = ""; return; }
        if (!has(CFG.url) || !has(CFG.publishableKey) || /PASTE_YOUR/i.test(CFG.publishableKey) || !window.fetch) {
          say("error"); return;
        }
        busy(true);
        var ctrl = window.AbortController ? new AbortController() : null;
        var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 15000);
        fetch(String(CFG.url).replace(/\/+$/, "") + "/rest/v1/rpc/subscribe_newsletter", {
          method: "POST",
          headers: {
            apikey: CFG.publishableKey,
            "Content-Type": "application/json",
            Accept: "application/json"
          },
          body: JSON.stringify({ p_email: email, p_source: location.pathname || "/" }),
          signal: ctrl ? ctrl.signal : undefined
        }).then(function (res) {
          if (!res.ok) throw new Error("HTTP " + res.status);
          return res.json();
        }).then(function (answer) {
          if (answer === "already") answer = "ok";      // an older 09: the same message either way
          var kind = Object.prototype.hasOwnProperty.call(NEWSLETTER_MSG, answer) ? answer : "error";
          say(kind);
          if (kind === "ok") input.value = "";
        }).catch(function (err) {
          if (window.console) console.warn("Newsletter sign-up failed:", err && err.message);
          say("error");
        }).then(function () {
          clearTimeout(timer);
          busy(false);
        });
      });
    });
  }

  /* ---------- start ---------- */
  if (redirectOldHomeLinks()) return;
  initCommon();
  initBanners();
  initNewsletter();
  initMotion();
  initStoryMotion();
  initSizeTable();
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
      applyBrand();
      // before the pages are drawn, so the hearts show what's already saved
      if (ACC) ACC.start({ settings: SETTINGS_ROW, products: PRODUCTS, colours: HAS_COLOURS });
      if (CART) CART.start({
        settings: SETTINGS_ROW, products: PRODUCTS, whatsapp: SHOP.whatsapp, colours: HAS_COLOURS, discounts: HAS_DISCOUNTS,
        helpers: { photoBox: photoBox, photoUrl: photoUrl, tone: tone, colourOf: colourOf, colourSizes: colourSizes, swatchDot: swatchDot, productUrl: productUrl }
      });
      initContact();
      initHome();
      initShop();
      initSizeGuide();
      initProduct();
      initWishlist();
      initBagRelated();
      finished = true;
    }).catch(fail);
  }
  // supabase-js is loaded with "defer", so it's ready once the page has been read
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
