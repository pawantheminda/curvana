/* =====================================================================
   Curvana & Co — previews for the admin panel (/admin).

   While editing, the right-hand side of the admin panel shows the entry
   the way it will look on the website, using the site's own stylesheets
   in /css. Uses only Decap CMS's documented preview API:
   CMS.registerPreviewStyle, CMS.registerPreviewTemplate, h, createClass
   (https://decapcms.org/docs/customization/).

   The markup below mirrors app.js and index.html. If you change how a
   product card, the product page or a home page section is built there,
   change it here too.
   ===================================================================== */
(function () {
  "use strict";

  ["tokens", "base", "components", "home", "product"].forEach(function (f) {
    CMS.registerPreviewStyle("/css/" + f + ".css");
  });
  CMS.registerPreviewStyle(
    ".cc-preview{padding:var(--space-6) 0 var(--space-9)}" +
    ".cc-label{font-size:var(--font-size-2xs);letter-spacing:var(--letter-spacing-wider);text-transform:uppercase;color:var(--text-secondary);" +
      "border-bottom:1px dashed var(--color-rose);padding-bottom:var(--space-2);margin:0 0 var(--space-6)}" +
    ".cc-gap{height:var(--space-9)}" +
    ".cc-stock{position:absolute;right:var(--space-3);top:var(--space-3);z-index:2;background:var(--color-wine);color:var(--color-cream);" +
      "font-size:var(--font-size-2xs);letter-spacing:var(--letter-spacing-wide);text-transform:uppercase;padding:var(--space-1) var(--space-2)}" +
    ".cc-preview .hero{padding-top:0}" +
    ".cc-preview .hero__media{margin-right:0}" +
    ".cc-preview .info{position:static}" +
    ".cc-card{max-width:20rem}",
    { raw: true }
  );

  var ALL_SIZES = ["L", "XL", "2XL", "3XL", "4XL"];
  var TONES = ["var(--surface-photo-1)", "var(--surface-photo-2)", "var(--surface-photo-3)", "var(--surface-photo-4)"];

  /* ---------- helpers ---------- */
  function js(v) { return v && typeof v.toJS === "function" ? v.toJS() : v; }
  function has(v) { return v !== undefined && v !== null && String(v).trim() !== ""; }
  function fmtPrice(p) {
    if (!has(p)) return "Price on request";
    var n = Number(String(p).replace(/[^\d.]/g, ""));
    return isNaN(n) || n === 0 ? String(p) : "Rs. " + n.toLocaleString("en-LK");
  }
  function label(text) { return h("p", { className: "cc-label" }, text); }
  function placeholder(v, text) { return has(v) ? v : h("span", { className: "placeholder" }, text); }

  /* icons (the site uses an SVG sprite; the preview draws them inline) */
  var ICONS = {
    wa: { fill: "currentColor", d: "M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91A9.85 9.85 0 0 0 12.04 2Zm0 18.15h-.01a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.22 8.22 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24a8.2 8.2 0 0 1 8.24 8.25c0 4.54-3.7 8.23-8.24 8.23Zm4.52-6.16c-.25-.12-1.47-.72-1.69-.8-.23-.09-.39-.13-.56.12-.16.25-.64.81-.79.97-.14.17-.29.19-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.01-.38.11-.51.11-.11.25-.29.37-.43.13-.15.17-.25.25-.42.08-.17.04-.31-.02-.43-.06-.12-.56-1.34-.76-1.84-.2-.48-.41-.42-.56-.43h-.48a.92.92 0 0 0-.67.31c-.23.25-.87.85-.87 2.07 0 1.22.89 2.4 1.02 2.57.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.15-1.18-.06-.1-.23-.17-.48-.29Z" },
    arrow: { d: "M3 12h17M14 6l6 6-6 6" },
    plus: { d: "M12 4v16M4 12h16" }
  };
  function icon(name) {
    var i = ICONS[name];
    return h("svg", { className: "icon", viewBox: "0 0 24 24", "aria-hidden": "true", focusable: "false" },
      h("path", i.fill ? { d: i.d, fill: i.fill } : { d: i.d, fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "square" }));
  }

  /* getAsset turns "/images/x.jpg" into a link that also works for photos
     uploaded a moment ago and not published yet */
  function assetUrl(props, src) {
    if (!has(src)) return "";
    var a = props.getAsset(src);
    var url = a ? a.toString() : "";
    return url && url.indexOf("[object") !== 0 ? url : src;
  }

  /* same photo box as the website: the label shows until a photo is there.
     Photos marked "Stock photo" get a badge here (never on the website). */
  function photoBox(props, photo, text, opts) {
    opts = opts || {};
    photo = photo || {};
    var url = assetUrl(props, photo.src);
    return h("div", {
        key: opts.key,
        className: "ph" + (opts.onAccent ? " ph--on-accent" : ""),
        style: opts.onAccent ? null : { background: opts.bg || TONES[0] }
      },
      text ? h("span", { className: "ph-label" }, text) : null,
      url ? h("img", { src: url, alt: photo.alt || "", onError: function (e) { e.target.style.display = "none"; } }) : null,
      photo.stock ? h("span", { className: "cc-stock" }, "Stock photo") : null,
      opts.extra || null
    );
  }

  /* ================= PRODUCT ================= */
  var ProductPreview = createClass({
    render: function () {
      var props = this.props;
      var d = js(props.entry.get("data")) || {};
      var b = d.basic || {};
      var sizing = d.sizing || {};
      var fc = d.fabricCare || {};
      var model = d.model || {};
      var name = has(b.name) ? b.name : "Product name";
      var colour = b.colour || "";
      var category = b.category || "";
      var stock = ALL_SIZES.filter(function (s) { return (sizing.sizes || []).indexOf(s) > -1; });
      var out = !stock.length;
      var photos = (d.photos || []).filter(function (p) { return p && has(p.src); });
      var first = photos[0] || {};

      var stockText = out ? "Sold out" : stock.length === ALL_SIZES.length ? "Sizes L – 4XL" : "In stock: " + stock.join(", ");
      var tags = [
        b.isNew && !out ? h("span", { className: "tag", key: "n" }, "New") : null,
        out ? h("span", { className: "tag tag--out", key: "o" }, "Sold out") : null
      ];

      /* --- the card in the carousel and the shop --- */
      var card = h("ul", { className: "product-grid", style: { gridTemplateColumns: "minmax(0, 20rem)" } },
        h("li", { className: "product-card" },
          h("div", { className: "product-card__media" }, photoBox(props, first, "Photo coming soon", { extra: tags })),
          h("div", { className: "product-card__body" },
            h("h3", { className: "product-card__name" }, name),
            h("p", { className: "product-card__price" }, fmtPrice(b.price))),
          h("p", { className: "product-card__meta" }, colour + (colour ? " · " : "") + stockText),
          h("span", { className: "product-card__order" }, out ? "Ask about restock" : "Choose size & order")
        )
      );

      /* --- measurements table: one row per size, one column per measurement --- */
      var rows = (sizing.measurements || []).filter(function (m) { return m && has(m.name); });
      var anyMeasure = rows.some(function (m) { return ALL_SIZES.some(function (s) { return has(m[s]); }); });
      var table = rows.length ? h("div", { className: "table-box" },
        h("table", { className: "size-table" },
          h("thead", null, h("tr", null, h("th", null, "Size"), rows.map(function (m, i) { return h("th", { key: i }, m.name); }))),
          h("tbody", null, ALL_SIZES.map(function (s) {
            return h("tr", { key: s }, h("td", null, s), rows.map(function (m, i) {
              return h("td", { key: i }, has(m[s]) ? m[s] + '"' : "—");
            }));
          }))
        )) : null;

      var modelLine = has(model.height) && has(model.wearing)
        ? "Our model is " + model.height + " tall and wears size " + model.wearing + "."
        : has(model.wearing) ? "Our model wears size " + model.wearing + "."
        : h("span", { className: "missing" }, "Model height and size coming soon.");
      function orSoon(v) { return has(v) ? v : h("span", { className: "missing" }, "Coming soon"); }
      function acc(title, body) {
        return h("details", { className: "acc", open: true }, h("summary", null, title, icon("plus")), h("div", { className: "acc-body" }, body));
      }

      /* --- the product's own page --- */
      var slides = (photos.length ? photos : [{}]).map(function (p, i) {
        return photoBox(props, p, "Photo " + (i + 1) + " coming soon", { bg: TONES[i % TONES.length], key: i });
      });
      var page = h("div", { className: "pdp" },
        h("div", { className: "gallery", style: { margin: 0 } },
          photos.length > 1 ? h("div", { className: "count" }, "1 / " + photos.length) : null,
          h("div", { className: "track" }, slides)
        ),
        h("div", { className: "info" },
          h("p", { className: "eyebrow" }, category + (b.isNew ? " · New" : "")),
          h("h1", { className: "info__title" }, name),
          h("p", { className: "info__colour" }, "Colour: " + colour),
          h("p", { className: "info__price" }, fmtPrice(b.price)),
          h("div", { className: "pick" }, h("span", null, "Size" + (out ? " · Sold out" : "")), h("a", null, "Size guide")),
          h("div", { className: "sizes" }, ALL_SIZES.map(function (s) {
            return h("button", { key: s, type: "button", className: "size", disabled: stock.indexOf(s) < 0, "aria-pressed": "false" }, s);
          })),
          h("a", { className: "btn btn--solid btn--lg order-btn" }, icon("wa"), out ? "Ask about restock" : "Order on WhatsApp"),
          h("p", { className: "hint" }),
          h("ul", { className: "assure" },
            h("li", null, "Cash on delivery or bank transfer"),
            h("li", null, "Islandwide delivery across Sri Lanka"),
            h("li", null, "Questions about fit? Ask us on WhatsApp")),
          h("p", { className: "desc" },
            has(b.description) ? b.description : h("span", { className: "missing" }, "Product description coming soon.")),
          acc("Size & fit", [
            h("p", { key: "m" }, modelLine), h("div", { key: "t" }, table),
            anyMeasure
              ? h("p", { key: "n", className: "note" }, "Garment measurements in inches — these are measurements of the clothing, not of the body.")
              : h("p", { key: "n", className: "note missing" }, "Garment measurements for this style are coming soon. Message us on WhatsApp and we'll share them.")
          ]),
          acc("Fabric & care",
            h("dl", { className: "dl" },
              h("dt", null, "Fabric"), h("dd", null, orSoon(fc.fabric)),
              h("dt", null, "Care"), h("dd", null, orSoon(fc.care))))
        )
      );

      return h("div", { className: "cc-preview" },
        h("div", { className: "container" },
          label("Preview · card in the featured carousel and the shop"),
          card,
          h("div", { className: "cc-gap" }),
          label("Preview · the product's own page"),
          page
        )
      );
    }
  });

  /* ================= SITE SETTINGS ================= */
  var SitePreview = createClass({
    render: function () {
      var props = this.props;
      var d = js(props.entry.get("data")) || {};
      var story = d.story || {};
      var guide = d.sizeGuide || [];
      var insta = (d.instagramPhotos || []).slice(0, 6);
      var handle = String(d.instagram || "").replace(/^@/, "");
      function cell(v) { return has(v) ? v : "—"; }
      function photo(key, text, opts) { return photoBox(props, d[key], text, opts); }

      return h("div", { className: "cc-preview" },

        /* --- 1. hero (the text is fixed on the site) --- */
        h("div", { className: "container" }, label("Preview · 1 · top of the home page")),
        h("section", { className: "hero" },
          h("div", { className: "container hero__grid" },
            h("div", { className: "hero__text" },
              h("p", { className: "eyebrow" }, "New collection · Sizes L – 4XL"),
              h("h1", { className: "hero__title" }, "Made to be ", h("em", null, "present"), "."),
              h("p", { className: "hero__lead" }, "Thoughtfully designed clothing, made to celebrate every curve. Smart-casual dresses, shirts and co-ords cut for real bodies."),
              h("div", { className: "hero__actions" },
                h("a", { className: "btn btn--solid" }, "Explore the collection"),
                h("a", { className: "link-arrow" }, "Find my size", icon("arrow")))),
            h("figure", { className: "hero__media" }, photo("heroImage", "Campaign photo", { bg: TONES[1] })),
            h("ul", { className: "hero__notes" }, h("li", null, "Sizes L – 4XL"), h("li", null, "Islandwide delivery"), h("li", null, "Order on WhatsApp"))
          )
        ),

        /* --- 4. plus-size --- */
        h("div", { className: "container" }, label("Preview · 4 · plus-size section")),
        h("section", { className: "plus" },
          h("div", { className: "container plus__grid" },
            h("figure", { className: "plus__media" }, photo("plusImage", "Campaign photo", { onAccent: true })),
            h("div", { className: "plus__text" },
              h("p", { className: "eyebrow eyebrow--on-accent" }, "Sizes L – 4XL"),
              h("h2", { className: "plus__title" }, "Made for L to 4XL. Never an afterthought."),
              h("dl", { className: "plus__facts" },
                h("div", null, h("dt", null, "Sizes"), h("dd", null, "L, XL, 2XL, 3XL, 4XL")),
                h("div", null, h("dt", null, "Styles"), h("dd", null, "Built from the products")))),
            h("figure", { className: "plus__detail" }, photo("plusDetailImage", "Detail photo", { onAccent: true }))
          )
        ),

        /* --- 8. delivery --- */
        h("div", { className: "container" }, h("div", { className: "cc-gap" }), label("Preview · 8 · delivery")),
        h("section", { className: "delivery" },
          h("figure", { className: "delivery__media" }, photo("deliveryImage", "Delivery photo", { bg: TONES[1] })),
          h("div", { className: "container delivery__wrap" },
            h("div", { className: "delivery__card" },
              h("p", { className: "eyebrow" }, "Delivery"),
              h("h2", { className: "section-title" }, "Delivered anywhere in Sri Lanka."),
              h("dl", { className: "delivery__facts" },
                h("div", null, h("dt", null, "Delivery time"), h("dd", null, placeholder(d.deliveryTime, "[Delivery time, e.g. 2–4 working days]"))),
                h("div", null, h("dt", null, "Delivery charge"), h("dd", null, placeholder(d.deliveryCharge, "[Delivery charge, e.g. Rs. 400]"))),
                h("div", null, h("dt", null, "Payment"), h("dd", null, "Cash on delivery or bank transfer")))
            )
          )
        ),

        /* --- 9. FAQ: size guide + exchanges --- */
        h("div", { className: "container" },
          h("div", { className: "cc-gap" }),
          label("Preview · 9 · size guide (first question) and exchange policy"),
          h("div", { className: "accordion" },
            h("div", { className: "accordion__item" },
              h("h3", { className: "accordion__heading" }, h("span", { className: "accordion__trigger", "aria-expanded": "true" }, "What sizes do you have? Is there a size guide?", icon("plus"))),
              h("div", { className: "accordion__panel" },
                h("p", null, "Every style comes in sizes L, XL, 2XL, 3XL and 4XL. Here are the body measurements for each size, in inches:"),
                h("div", { className: "table-box" },
                  h("table", { className: "size-table" },
                    h("thead", null, h("tr", null, h("th", null, "Size"), h("th", null, "Bust"), h("th", null, "Waist"), h("th", null, "Hip"))),
                    h("tbody", null, guide.map(function (r, i) {
                      return h("tr", { key: i }, h("td", null, r.size), h("td", null, cell(r.bust)), h("td", null, cell(r.waist)), h("td", null, cell(r.hip)));
                    })))))),
            h("div", { className: "accordion__item" },
              h("h3", { className: "accordion__heading" }, h("span", { className: "accordion__trigger", "aria-expanded": "true" }, "Can I exchange if the size doesn't fit?", icon("plus"))),
              h("div", { className: "accordion__panel" },
                h("p", { style: { whiteSpace: "pre-line" } }, placeholder(d.exchangePolicy, "[Exchange policy, e.g. size exchanges within 7 days if unworn with tags]"))))
          )
        ),

        /* --- 10. our story --- */
        h("div", { className: "container" }, h("div", { className: "cc-gap" }), label("Preview · 10 · “Our story”")),
        h("section", { className: "section section--alt story", style: { paddingBlock: "var(--space-8)" } },
          h("div", { className: "container story__grid" },
            h("div", { className: "story__media" },
              h("figure", { className: "story__img story__img--main" }, photo("storyImage", "Brand photo", { bg: TONES[1] })),
              h("figure", { className: "story__img story__img--detail" }, photo("storyDetailImage", "Detail photo", { bg: TONES[2] }))),
            h("div", { className: "story__text" },
              h("p", { className: "eyebrow" }, "Our story"),
              h("h2", { className: "section-title" }, has(story.heading) ? story.heading : "Heading"),
              h("p", { className: "story__lead", style: { whiteSpace: "pre-line" } }, has(story.text) ? story.text : "Text"),
              has(story.vision) ? h("blockquote", { className: "story__vision" }, h("p", null, story.vision)) : null)
          )
        ),

        /* --- 11. Instagram --- */
        h("div", { className: "container" }, h("div", { className: "cc-gap" }), label("Preview · 11 · Instagram")),
        h("section", { className: "instagram" },
          h("div", { className: "container instagram__head" },
            h("div", null,
              h("p", { className: "eyebrow" }, "Instagram"),
              h("h2", { className: "section-title" }, "New arrivals and styling ideas, first.")),
            h("a", { className: "btn btn--outline" }, has(handle) ? "@" + handle : h("span", { className: "placeholder" }, "@[instagram username]"))),
          h("ul", { className: "insta-grid" }, (insta.length ? insta : [{}, {}, {}, {}, {}, {}]).map(function (p, i) {
            return h("li", { key: i, className: "insta-grid__item" + (i % 3 === 0 ? " insta-grid__item--tall" : "") },
              photoBox(props, p, has(p && p.src) ? "" : "Instagram photo", { bg: TONES[i % TONES.length] }));
          }))
        ),

        /* --- contact --- */
        h("div", { className: "container" },
          h("div", { className: "cc-gap" }),
          label("Preview · contact details in the footer"),
          h("p", null, "WhatsApp: ", placeholder(d.whatsapp, "[WhatsApp number]")),
          h("p", null, "Email: ", placeholder(d.email, "[email address]")),
          h("p", null, "Instagram: ", has(handle) ? "@" + handle : h("span", { className: "placeholder" }, "[Instagram username]"))
        )
      );
    }
  });

  CMS.registerPreviewTemplate("products", ProductPreview);
  CMS.registerPreviewTemplate("site", SitePreview);
})();
