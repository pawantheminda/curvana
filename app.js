/* =====================================================================
   Curvana & Co — site code.
   You don't need to edit this file. Products, photos, prices, sizes and
   the site text live in data/products.json and data/site.json, and are
   edited from the admin panel at /admin.
   ===================================================================== */
(function () {
  "use strict";

  /* filled in by loadData() from data/site.json and data/products.json */
  var SITE = {}, SHOP = {}, PRODUCTS = [], SIZE_GUIDE = [];

  var ALL_SIZES = ["L", "XL", "2XL", "3XL", "4XL"];
  var CATEGORIES = ["All", "Dresses", "Shirts", "Tops", "Co-ords"];
  var TONES = ["#D9CBB8", "#CFC6B0", "#E2D5C3", "#C9B8A3"];

  /* ---------- helpers ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function has(v) { return v !== undefined && v !== null && String(v).trim() !== ""; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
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
    return '<div class="ph ' + (opts.cls || "") + '" style="background:' + (opts.bg || "var(--stone)") + '"' +
      (opts.attrs || "") + ">" +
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
  function slug(s) {
    return String(s).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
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

  function loadData() {
    return Promise.all([getJSON("data/site.json"), getJSON("data/products.json")]).then(function (res) {
      SITE = res[0] || {};
      SHOP = {
        whatsapp: waIntl(SITE.whatsapp),
        heroImage: SITE.heroImage || {},
        storyImage: SITE.storyImage || {}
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
    var grid = $("#grid"), root = $("#product");
    if (grid) grid.innerHTML = '<div class="empty">' + msg + "</div>";
    if (root) root.innerHTML = '<div class="wrap" style="padding-top:72px;text-align:center"><p>' + msg + "</p></div>";
  }

  /* ---------- shared: menu and year (straight away), WhatsApp (after loading) ---------- */
  function initWhatsApp() {
    if (!SHOP.whatsapp) return;
    $$(".wa-general").forEach(function (a) {
      a.href = waLink("Hi Curvana & Co! I'd like some help with sizing / an order.");
    });
    $$(".wa-num").forEach(function (el) { el.textContent = waLocal(SHOP.whatsapp); });
  }

  function initCommon() {
    var btn = $("#menuBtn"), nav = $("#nav");
    if (btn && nav) {
      btn.onclick = function () {
        var open = nav.classList.toggle("open");
        btn.setAttribute("aria-expanded", open);
      };
      $$("a", nav).forEach(function (a) {
        a.addEventListener("click", function () { nav.classList.remove("open"); btn.setAttribute("aria-expanded", false); });
      });
    }
    var yr = $("#yr");
    if (yr) yr.textContent = new Date().getFullYear();
  }

  /* ---------- product card (home page + "you may also like") ---------- */
  function cardHTML(p) {
    var i = PRODUCTS.indexOf(p);
    var out = !inStock(p).length;
    var tags = (p.isNew && !out ? '<span class="tag">NEW</span>' : "") +
               (out ? '<span class="tag out">SOLD OUT</span>' : "");
    return '<article class="card"><a class="card-link" href="' + productUrl(p) + '">' +
      photoBox((p.photos || [])[0], "Photo coming soon", { bg: tone(i), extra: tags }) +
      "<h3>" + esc(p.name) + "</h3>" +
      '<div class="meta">' + esc(p.category) + " · " + esc(p.colour) + "</div>" +
      '<div class="price">' + esc(fmtPrice(p.price)) + "</div>" +
      '<div class="stock">' + esc(sizeRange(p)) + "</div>" +
      '<span class="more">View &amp; order</span>' +
      "</a></article>";
  }

  /* ================= HOME PAGE ================= */
  function initHome() {
    var grid = $("#grid");
    if (!grid) return;
    var activeCat = "All";

    var hero = $("#heroPh");
    if (hero) hero.outerHTML = photoBox(SHOP.heroImage, "Campaign photo", { eager: true });
    var story = $("#storyPh");
    if (story) story.outerHTML = photoBox(SHOP.storyImage, "Brand photo", { bg: "#6E4C36" });
    var st = SITE.story || {};
    if (has(st.heading) && $("#storyHeading")) $("#storyHeading").textContent = st.heading;
    if (has(st.text) && $("#storyText")) $("#storyText").textContent = st.text;

    function renderFilters() {
      var box = $("#filters");
      box.innerHTML = CATEGORIES.map(function (c) {
        return '<button class="chip" type="button" aria-pressed="' + (c === activeCat) + '" data-cat="' + c + '">' + c + "</button>";
      }).join("");
      $$(".chip", box).forEach(function (b) {
        b.onclick = function () { activeCat = b.dataset.cat; renderFilters(); renderGrid(); };
      });
    }
    function renderGrid() {
      var list = PRODUCTS.filter(function (p) { return activeCat === "All" || p.category === activeCat; });
      grid.innerHTML = list.length
        ? list.map(cardHTML).join("")
        : '<div class="empty">New ' + esc(activeCat.toLowerCase()) + " coming soon. Message us on WhatsApp to hear first.</div>";
    }
    function renderSizeGuide() {
      var t = $("#sizeTable");
      if (!t) return;
      function cell(v) { return has(v) ? esc(v) : "—"; }
      t.innerHTML = SIZE_GUIDE.map(function (r) {
        return "<tr><td><b>" + esc(r.size) + "</b></td><td>" + cell(r.bust) + "</td><td>" + cell(r.waist) + "</td><td>" + cell(r.hip) + "</td></tr>";
      }).join("");
    }
    renderFilters(); renderGrid(); renderSizeGuide();
  }

  /* ================= PRODUCT PAGE ================= */
  function initProduct() {
    var root = $("#product");
    if (!root) return;
    document.body.classList.add("pdp-page");

    var id = new URLSearchParams(location.search).get("id");
    var p = PRODUCTS.filter(function (x) { return x.id === id; })[0];

    if (!p) {
      document.title = "Not found — Curvana & Co";
      root.innerHTML = '<div class="wrap" style="padding-top:72px;text-align:center">' +
        '<div class="eyebrow">Not found</div><h1 style="font-size:36px;margin:14px 0 18px">This piece isn\'t available.</h1>' +
        '<p style="color:var(--ink-soft);margin:0 0 28px">It may have sold out or moved. Browse the full collection instead.</p>' +
        '<a class="btn btn-dark" href="index.html#shop">Back to the collection</a></div>';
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
      ? '<div class="table-box"><table><thead><tr><th>Size</th>' + cols.map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") + "</tr></thead><tbody>" +
        Object.keys(mRows).map(function (s) {
          return '<tr data-size="' + esc(s) + '"><td><b>' + esc(s) + "</b></td>" + cols.map(function (c) {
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

    root.innerHTML =
      '<div class="wrap">' +
        '<nav class="crumbs" aria-label="Breadcrumb"><a href="index.html#shop">Shop</a><span aria-hidden="true">/</span>' +
          '<span>' + esc(p.category) + '</span></nav>' +
        '<div class="pdp">' +
          '<div class="gallery">' +
            (photos.length > 1 ? '<div class="count" aria-hidden="true"><span id="cur">1</span> / ' + photos.length + "</div>" : "") +
            '<div class="track" id="track" tabindex="0" aria-label="Product photos, swipe to see more">' + slides + "</div>" +
            thumbs +
          "</div>" +
          '<div class="info">' +
            '<div class="eyebrow">' + esc(p.category) + (p.isNew ? " · New" : "") + "</div>" +
            "<h1>" + esc(p.name) + "</h1>" +
            '<p class="colour">Colour: ' + esc(p.colour) + "</p>" +
            '<div class="price">' + esc(fmtPrice(p.price)) + "</div>" +
            '<div class="pick"><span>Size' + (stock.length ? "" : " · Sold out") + '</span><a href="index.html#size-guide">Size guide</a></div>' +
            '<div class="sizes" id="sizes" role="group" aria-label="Choose your size">' + sizeBtns + "</div>" +
            '<a class="btn btn-wa order-btn" id="orderBtn" href="#" target="_blank" rel="noopener"></a>' +
            '<p class="hint" id="hint" role="status" aria-live="polite"></p>' +
            '<ul class="assure"><li>Cash on delivery or bank transfer</li><li>Islandwide delivery across Sri Lanka</li><li>Questions about fit? Ask us on WhatsApp</li></ul>' +
            '<p class="desc">' + (has(p.description) ? esc(p.description) : '<span class="missing">Product description coming soon.</span>') + "</p>" +
            '<details class="acc" open><summary>Size &amp; fit</summary><div class="acc-body">' +
              "<p>" + modelLine + "</p>" + mTable + mNote +
            "</div></details>" +
            '<details class="acc"><summary>Fabric &amp; care</summary><div class="acc-body"><dl class="dl">' +
              "<dt>Fabric</dt><dd>" + (has(p.fabric) ? esc(p.fabric) : '<span class="missing">Coming soon</span>') + "</dd>" +
              "<dt>Care</dt><dd>" + (has(p.care) ? esc(p.care) : '<span class="missing">Coming soon</span>') + "</dd>" +
            "</dl></div></details>" +
            '<details class="acc"><summary>' + (has(SITE.exchangePolicy) ? "Delivery, payment &amp; exchanges" : "Delivery &amp; payment") + '</summary><div class="acc-body">' +
              "<p>We deliver islandwide across Sri Lanka. Pay by cash on delivery or bank transfer.</p>" +
              (has(SITE.deliveryCharge) ? "<p><b>Delivery charge:</b> " + esc(SITE.deliveryCharge) + "</p>" : "") +
              (has(SITE.deliveryTime) ? "<p><b>Delivery time:</b> " + esc(SITE.deliveryTime) + "</p>" : "") +
              "<p>After you message us, we'll confirm availability, the delivery charge and your address before anything is sent.</p>" +
              (has(SITE.exchangePolicy) ? '<p style="white-space:pre-line"><b>Exchanges:</b> ' + esc(SITE.exchangePolicy) + "</p>" : "") +
            "</div></details>" +
          "</div>" +
        "</div>" +
      "</div>" +
      relatedHTML(p) +
      '<div class="buybar" id="buybar" aria-hidden="true">' +
        '<div class="bb-text"><b>' + esc(p.name) + '</b><span id="bbPrice">' + esc(fmtPrice(p.price)) + "</span></div>" +
        '<a class="btn btn-wa order-btn" id="orderBtn2" href="#" target="_blank" rel="noopener" tabindex="-1"></a>' +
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
      orderBtns[0].textContent = out ? "Ask about restock" : selected ? "Order size " + selected + " on WhatsApp" : "Order on WhatsApp";
      orderBtns[1].textContent = out ? "Ask about restock" : selected ? "Order size " + selected : "Order on WhatsApp";
      orderBtns.forEach(function (b) { b.href = waLink(message()); });
      $$("#product tr[data-size]").forEach(function (tr) { tr.classList.toggle("sel", tr.dataset.size === selected); });
      if (selected) hint.textContent = "";
    }
    orderBtns.forEach(function (b) {
      b.addEventListener("click", function (e) {
        if (stock.length && !selected) {
          e.preventDefault();
          hint.textContent = "Please choose your size first.";
          var box = $("#sizes");
          box.scrollIntoView({ behavior: "smooth", block: "center" });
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
    return '<section class="related"><div class="wrap"><h2>You may also like</h2><div class="grid">' +
      others.map(cardHTML).join("") + "</div></div></section>";
  }

  initCommon();
  loadData().then(function () {
    initWhatsApp();
    initHome();
    initProduct();
  }).catch(loadFailed);
})();
