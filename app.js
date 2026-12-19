/* =====================================================================
   Curvana & Co — site code.
   You don't need to edit this file. Products, photos, prices, sizes and
   the site text live in data/products/*.json and data/site.json, and are
   edited from the admin panel at /admin.

   index.html   → home page: categories, featured carousel, shop tabs,
                  size guide, delivery, story and Instagram are filled in
                  from the data files.
   product.html → one page for every product (product.html?id=…).
   ===================================================================== */
(function () {
  "use strict";

  document.documentElement.classList.add("js");

  /* filled in by loadData() from data/site.json and data/products.json */
  var SITE = {}, SHOP = {}, PRODUCTS = [], SIZE_GUIDE = [];

  var ALL_SIZES = ["L", "XL", "2XL", "3XL", "4XL"];
  /* the order categories are listed in; a new category added in
     admin/config.yml still shows, after these */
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
  function productUrl(p) { return "product.html?id=" + encodeURIComponent(p.id); }
  /* always in L → 4XL order, whatever order the sizes were ticked in */
  function inStock(p) { return ALL_SIZES.filter(function (s) { return (p.sizes || []).indexOf(s) > -1; }); }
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

  /* ---------- load the shop data ---------- */
  function getJSON(url) {
    // "no-cache" checks for a newer copy, so edits from /admin show up straight away
    return fetch(url, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(url + " → " + r.status);
      return r.json();
    });
  }
  /* WhatsApp number as typed in /admin ("070 369 9555", "+94 70…") → "94703699555" */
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

  function loadData() {
    return Promise.all([getJSON("data/site.json"), getJSON("data/products.json")]).then(function (res) {
      SITE = res[0] || {};
      SHOP = {
        whatsapp: waIntl(SITE.whatsapp),
        email: has(SITE.email) ? String(SITE.email).trim() : "",
        instagram: igHandle(SITE.instagram)
      };
      SIZE_GUIDE = SITE.sizeGuide || [];

      var used = {};
      PRODUCTS = ((res[1] || {}).products || []).filter(function (p) { return p && has(p.name); });
      PRODUCTS.forEach(function (p) {
        p.category = p.category || "";
        p.colour = p.colour || "";
        // link name: use the one given, otherwise make one from name + colour
        var id = has(p.id) ? slug(p.id) : slug(p.name + " " + p.colour);
        var base = id, n = 2;
        while (used[id]) id = base + "-" + n++;
        used[id] = true;
        p.id = id;
        // a photo with no description gets the product name, so it's never blank
        p.photos = (p.photos || []).filter(function (ph) { return ph && has(ph.src); }).map(function (ph, i) {
          return { src: ph.src, alt: has(ph.alt) ? ph.alt : p.name + " in " + p.colour + ", photo " + (i + 1) };
        });
        // measurements are stored as one row per measurement ("Bust": L, XL, …);
        // the page shows one row per size, so turn them round here
        var rows = (p.measurements || []).filter(function (m) { return m && has(m.name); });
        if (rows.length) {
          var table = {};
          ALL_SIZES.forEach(function (s) {
            table[s] = {};
            rows.forEach(function (m) { table[s][m.name] = has(m[s]) ? String(m[s]) : ""; });
          });
          p.measurements = table;
        } else {
          p.measurements = {};
        }
      });
    });
  }

  function loadFailed(err) {
    if (window.console) console.error("Curvana & Co: could not load the shop data.", err,
      "If you opened the file by double-clicking it, open it with Live Server instead.");
    var msg = "Sorry, the collection didn't load. Please refresh the page, or message us on WhatsApp.";
    ["#grid", "#featuredTrack", "#categoryList"].forEach(function (sel) {
      var el = $(sel);
      if (el) el.innerHTML = sel === "#grid" ? '<li class="empty-note">' + msg + "</li>" : "";
    });
    var root = $("#product");
    if (root) root.innerHTML = '<div class="container pdp-empty"><p>' + msg + "</p></div>";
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

  /* WhatsApp, email and Instagram from data/site.json */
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
    return '<li class="product-card">' +
      '<a class="product-card__media" href="' + url + '" tabindex="-1" aria-hidden="true">' +
        photoBox((p.photos || [])[0], "Photo coming soon", { bg: tone(i), extra: tags }) +
      "</a>" +
      '<div class="product-card__body">' +
        '<h3 class="product-card__name"><a href="' + url + '">' + esc(p.name) + "</a></h3>" +
        '<p class="product-card__price">' + esc(fmtPrice(p.price)) + "</p>" +
      "</div>" +
      '<p class="product-card__meta">' + esc(p.colour) + (p.colour ? " · " : "") + esc(sizeRange(p)) + "</p>" +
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

    var id = new URLSearchParams(location.search).get("id");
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
    var stock = inStock(p);
    var photos = (p.photos && p.photos.length) ? p.photos : [{ src: "", alt: "" }];
    var selected = stock.length === 1 ? stock[0] : "";

    /* page title + description for the browser tab and Google */
    document.title = p.name + " in " + p.colour + " — Curvana & Co";
    var metaDesc = $('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute("content", has(p.description)
      ? p.description
      : p.name + " in " + p.colour + " by Curvana & Co. Plus-size " + p.category.toLowerCase() + " in sizes L–4XL. Islandwide delivery in Sri Lanka. Order on WhatsApp.");

    /* gallery */
    var slides = photos.map(function (ph, i) {
      return photoBox(ph, "Photo " + (i + 1) + " coming soon", { bg: tone(idx + i), eager: i === 0 });
    }).join("");
    var thumbs = photos.length > 1 ? '<div class="thumbs" role="group" aria-label="Choose photo">' + photos.map(function (ph, i) {
      return '<button type="button" class="thumb" data-i="' + i + '" aria-label="Show photo ' + (i + 1) + '"' + (i === 0 ? ' aria-current="true"' : "") + ">" +
        photoBox({ src: ph.src, alt: "" }, "", { bg: tone(idx + i) }) + "</button>";
    }).join("") + "</div>" : "";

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

    var model = p.model || {};
    var modelLine = has(model.height) && has(model.wearing)
      ? "Our model is " + esc(model.height) + " tall and wears size " + esc(model.wearing) + "."
      : has(model.wearing) ? "Our model wears size " + esc(model.wearing) + "."
      : '<span class="missing">Model height and size coming soon.</span>';

    var sizeBtns = ALL_SIZES.map(function (s) {
      var ok = stock.indexOf(s) > -1;
      return '<button type="button" class="size" data-s="' + s + '" aria-pressed="' + (s === selected) + '"' +
        (ok ? "" : ' disabled aria-label="' + s + ', sold out"') + ">" + s + "</button>";
    }).join("");

    function acc(title, body, open) {
      return '<details class="acc"' + (open ? " open" : "") + "><summary>" + title + icon("plus") + '</summary><div class="acc-body">' + body + "</div></details>";
    }

    root.innerHTML =
      '<div class="container pdp-wrap">' +
        '<nav class="crumbs" aria-label="Breadcrumb"><a href="index.html#shop">Shop</a><span aria-hidden="true">/</span>' +
          (has(p.category) ? '<a href="index.html#shop-' + slug(p.category) + '">' + esc(p.category) + '</a><span aria-hidden="true">/</span>' : "") +
          '<span aria-current="page">' + esc(p.name) + "</span></nav>" +
        '<div class="pdp">' +
          '<div class="gallery">' +
            (photos.length > 1 ? '<div class="count" aria-hidden="true"><span id="cur">1</span> / ' + photos.length + "</div>" : "") +
            '<div class="track" id="track" tabindex="0" role="region" aria-label="Product photos, swipe to see more">' + slides + "</div>" +
            thumbs +
          "</div>" +
          '<div class="info">' +
            '<p class="eyebrow">' + esc(p.category) + (p.isNew ? " · New" : "") + "</p>" +
            '<h1 class="info__title">' + esc(p.name) + "</h1>" +
            '<p class="info__colour">Colour: ' + esc(p.colour) + "</p>" +
            '<p class="info__price">' + esc(fmtPrice(p.price)) + "</p>" +
            '<div class="pick"><span>Size' + (stock.length ? "" : " · Sold out") + '</span><a href="index.html#size-guide">Size guide</a></div>' +
            '<div class="sizes" id="sizes" role="group" aria-label="Choose your size">' + sizeBtns + "</div>" +
            '<a class="btn btn--solid btn--lg order-btn" id="orderBtn" href="#" target="_blank" rel="noopener">' + icon("wa") + "<span></span></a>" +
            '<p class="hint" id="hint" role="status" aria-live="polite"></p>' +
            '<ul class="assure"><li>Cash on delivery or bank transfer</li><li>Islandwide delivery across Sri Lanka</li><li>Questions about fit? Ask us on WhatsApp</li></ul>' +
            '<p class="desc">' + (has(p.description) ? esc(p.description) : '<span class="missing">Product description coming soon.</span>') + "</p>" +
            acc("Size &amp; fit", "<p>" + modelLine + "</p>" + mTable + mNote, true) +
            acc("Fabric &amp; care", '<dl class="dl">' +
              "<dt>Fabric</dt><dd>" + (has(p.fabric) ? esc(p.fabric) : '<span class="missing">Coming soon</span>') + "</dd>" +
              "<dt>Care</dt><dd>" + (has(p.care) ? esc(p.care) : '<span class="missing">Coming soon</span>') + "</dd>" +
            "</dl>") +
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
        '<div class="bb-text"><b>' + esc(p.name) + '</b><span id="bbPrice">' + esc(fmtPrice(p.price)) + "</span></div>" +
        '<a class="btn btn--solid order-btn" id="orderBtn2" href="#" target="_blank" rel="noopener" tabindex="-1">' + icon("wa") + "<span></span></a>" +
      "</div>";

    /* --- order buttons --- */
    var orderBtns = [$("#orderBtn"), $("#orderBtn2")];
    var hint = $("#hint");

    function message() {
      if (!stock.length) {
        return "Hi Curvana & Co! Will " + p.name + " (" + p.colour + ") be back in stock? My size is: ";
      }
      return "Hi Curvana & Co! I'd like to order:\n\n" +
        "Product: " + p.name + "\n" +
        "Colour: " + p.colour + "\n" +
        "Size: " + selected + "\n" +
        "Price: " + (has(p.price) ? fmtPrice(p.price) : "please let me know") + "\n\n" +
        location.href.split("#")[0];
    }
    function updateOrder() {
      var out = !stock.length;
      $("span", orderBtns[0]).textContent = out ? "Ask about restock" : selected ? "Order size " + selected + " on WhatsApp" : "Order on WhatsApp";
      $("span", orderBtns[1]).textContent = out ? "Ask about restock" : selected ? "Order size " + selected : "Order on WhatsApp";
      orderBtns.forEach(function (b) { b.href = waLink(message()); });
      $$("#product tr[data-size]").forEach(function (tr) { tr.classList.toggle("is-selected", tr.dataset.size === selected); });
      if (selected) hint.textContent = "";
    }
    orderBtns.forEach(function (b) {
      b.addEventListener("click", function (e) {
        if (stock.length && !selected) {
          e.preventDefault();
          hint.textContent = "Please choose your size first.";
          var box = $("#sizes");
          box.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
          box.classList.remove("nudge"); void box.offsetWidth; box.classList.add("nudge");
        }
      });
    });
    $$("#sizes .size:not(:disabled)").forEach(function (b) {
      b.onclick = function () {
        selected = selected === b.dataset.s ? "" : b.dataset.s;
        $$("#sizes .size").forEach(function (x) { x.setAttribute("aria-pressed", x.dataset.s === selected); });
        updateOrder();
      };
    });
    updateOrder();

    /* --- gallery: thumbnails + counter --- */
    var track = $("#track");
    var thumbBtns = $$(".thumb", root);
    thumbBtns.forEach(function (t) {
      t.onclick = function () { track.scrollTo({ left: track.clientWidth * Number(t.dataset.i) }); };
    });
    var cur = $("#cur");
    track.addEventListener("scroll", function () {
      var i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
      if (cur) cur.textContent = i + 1;
      thumbBtns.forEach(function (t) { t.setAttribute("aria-current", Number(t.dataset.i) === i); });
    }, { passive: true });
    track.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight") track.scrollBy({ left: track.clientWidth });
      if (e.key === "ArrowLeft") track.scrollBy({ left: -track.clientWidth });
    });

    /* --- phones: show a sticky order bar once the main button scrolls away --- */
    var bar = $("#buybar");
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (entries) {
        var e = entries[0];
        var show = !e.isIntersecting && e.boundingClientRect.top < 0;
        bar.classList.toggle("show", show);
        bar.setAttribute("aria-hidden", !show);
        $("#orderBtn2").tabIndex = show ? 0 : -1;
      }).observe($("#orderBtn"));
    }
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

  initCommon();
  loadData().then(function () {
    initContact();
    initHome();
    initProduct();
  }).catch(loadFailed);
})();
