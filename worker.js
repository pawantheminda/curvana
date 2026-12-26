/* =====================================================================
   Curvana & Co — the small Cloudflare Worker for the shop's clean
   addresses: the category pages and the product pages.

   Everything else on the website is served straight from the files, as
   before. wrangler.jsonc ("run_worker_first") sends only these addresses
   here first:

     /shop?category=dresses, /shop.html?category=dresses
        → 301 (moved for good) to /shop/dresses. ?new=1 → /shop/new.
          Old category names (shirts, co-ords) go to where those pieces are now.
     /shop/dresses, /shop/tops, … and /shop/new
        → the shop page (shop.html) with that category's own title, meta
          description, canonical address, heading and breadcrumb for Google
          written into the page. app.js then shows that category's pieces.
          Any category made in the dashboard works straight away: the names
          come from the "categories" table. One that doesn't exist gets the
          404 page (with a 404 status).
     /product/verona-golden-brown-co-ord-set
        → the product page (product.html) with that product's own title,
          description, photo for link previews, canonical address, and its
          Product + breadcrumb details for Google (name, photos, price in
          LKR, in stock or not) written into the page. app.js fills in the rest.
     /product?id=…, /product.html?id=… and /product/<an old address>
        → 301 to the product's address now, keeping ?colour=…. Old
          addresses come from the "product_old_slugs" table
          (supabase/13_clean_product_urls.sql), so shared links never break.
          A product that doesn't exist (or is hidden) gets the 404 page.
     /sitemap.xml
        → the pages for Google, with every category that's switched on and
          every product on the shop, read from the database. If the
          database can't be reached, the sitemap.xml file is sent instead.
     /, /size-guide, /privacy, /terms, /returns, /gift-cards (and every page above)
        → the page with the shop's size range and tagline as they are now
          (Settings → Sizes and Site settings, supabase/20_sizes.sql)
          written into its title, descriptions, link preview and text:
          "sizes L–4XL" becomes e.g. "sizes S–4XL", and the size guide's
          table lists the sizes that are on, with their UK sizes. So Google
          and WhatsApp / Facebook previews see the same words as visitors.
          Until 20 is run (or if the database can't be reached) the pages
          go out as they are in the files.

   The database is read with the same public (publishable) key as the
   website (js/supabase-config.js). Cloudflare keeps the category list and
   the sizes for 5 minutes and a product's details for 1 minute.
   ===================================================================== */

const SITE = "https://curvanaco.lk";
const SUPABASE_URL = "https://tiiwkceozoyyauiozzky.supabase.co";
const SUPABASE_KEY = "sb_publishable_4tcnmMTT3Qd0l-x9_EnD8g_txsi2zQi";   // public, the same as in js/supabase-config.js
const PHOTO_BUCKET = "product-photos";                                  // the same as photoBucket in js/supabase-config.js
const CACHE_SECONDS = 300;
const PRODUCT_CACHE_SECONDS = 60;

/* old category addresses → where those pieces are now (the same as OLD_CATEGORY_SLUGS in app.js) */
const OLD_SLUGS = { shirts: "tops", "co-ords": "co-ord-sets", coords: "co-ord-sets" };
/* the main pages, for the sitemap (the same as sitemap.xml) */
const PAGES = ["/", "/shop", "/shop/new", "/size-guide", "/gift-cards", "/terms", "/returns", "/privacy"];
/* the pages that only need the size range and tagline written in (wrangler.jsonc sends these here) */
const BRAND_PAGES = new Set(["/", "/index.html", "/size-guide", "/size-guide.html", "/privacy", "/privacy.html",
  "/terms", "/terms.html", "/returns", "/returns.html", "/gift-cards", "/gift-cards.html"]);
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/sitemap.xml") return sitemap(request, env);

    // the pages with the size range in them: the home page, size guide, privacy, terms, returns
    if (BRAND_PAGES.has(path)) return brandPage(request, env);

    // /shop and /shop.html: old category links move to the clean address
    if (path === "/shop" || path === "/shop.html" || path === "/shop/") {
      const target = cleanShopTarget(url);
      if (target) return Response.redirect(SITE_OR(url) + target, 301);
      if (path === "/shop/") return Response.redirect(SITE_OR(url) + "/shop" + url.search, 301);
      return env.ASSETS.fetch(request);
    }

    // /shop/<category>
    const m = path.match(/^\/shop\/([^/]+)\/?$/);
    if (m) return categoryPage(request, env, url, m[1], path);

    // /product?id=…, /product.html?id=… → /product/<slug>
    if (path === "/product" || path === "/product.html" || path === "/product/") return oldProductLink(request, env, url);

    // /product/<slug>
    const pm = path.match(/^\/product\/([^/]+)\/?$/);
    if (pm) return productPage(request, env, url, pm[1], path);

    return env.ASSETS.fetch(request);
  }
};

/* the address of this site as the visitor typed it (curvanaco.lk, or the
   workers.dev address or localhost while testing) */
function SITE_OR(url) { return url.origin; }   // e.g. https://curvanaco.lk

function slugify(s) {
  return String(s || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
function decodeSlug(raw) {
  try { return decodeURIComponent(raw); } catch (e) { return raw; }
}

/* the database (read only, public key); null if it can't be reached */
async function db(query, seconds) {
  try {
    const r = await fetch(SUPABASE_URL + "/rest/v1/" + query, {
      headers: { apikey: SUPABASE_KEY, accept: "application/json" },
      cf: { cacheTtl: seconds || CACHE_SECONDS, cacheEverything: true }
    });
    if (r.status === 404 || r.status === 400) return [];   // a table not made yet (e.g. before 13 is run)
    if (!r.ok) return null;
    const rows = await r.json();
    return Array.isArray(rows) ? rows : null;
  } catch (e) {
    return null;
  }
}

/* ===================== categories ===================== */

/* /shop?category=Dresses&x=1 → "/shop/dresses?x=1"; ?new=1 → "/shop/new"; else null */
function cleanShopTarget(url) {
  const q = new URLSearchParams(url.search);
  const cat = q.get("category");
  const isNew = /^(1|true|yes)$/i.test(q.get("new") || "");
  if (!cat && !isNew) return null;
  if (q.get("q") || /^(1|true|yes)$/i.test(q.get("sale") || "")) return null;   // a search or the sale wins, as on the page
  let slug = isNew ? "new" : slugify(cat);
  if (OLD_SLUGS[slug]) slug = OLD_SLUGS[slug];
  if (!slug) return "/shop";
  q.delete("category");
  q.delete("new");
  return "/shop/" + slug + withQuery(q);
}

/* the categories from the database ([{name, slug, visible}]), or null if it can't be reached */
async function categories() {
  const rows = await db("categories?select=name,slug,visible,position&order=position.asc,name.asc");
  return rows ? rows.filter((c) => c && c.name && c.slug) : null;
}

/* a category (or "new") → its title, description, heading and breadcrumb name.
   The same words as shopMeta() in app.js. */
function metaFor(cat, b) {
  if (cat === "new") {
    return {
      title: "New in: plus-size clothing — Curvana & Co",
      description: "The newest smart-casual plus-size pieces in sizes " + b.range + ", made in Sri Lanka.",
      heading: "New in",
      crumb: "New in"
    };
  }
  const name = String(cat.name).trim();
  let description = "Smart-casual plus-size " + name.toLowerCase() + " in sizes " + b.range + ", made in Sri Lanka.";
  if (description.length > 155) description = "Smart-casual plus-size clothing in sizes " + b.range + ", made in Sri Lanka.";
  return { title: "Plus-size " + name + " — Curvana & Co", description, heading: "Shop " + name, crumb: name };
}

async function categoryPage(request, env, url, rawSlug, path) {
  const clean = slugify(decodeSlug(rawSlug));
  const moved = OLD_SLUGS[clean] || clean;
  // one way of writing each address: lower case, no slash at the end
  if (moved && (moved !== rawSlug || path.endsWith("/"))) {
    return Response.redirect(SITE_OR(url) + "/shop/" + moved + url.search, 301);
  }

  let cat = null, hidden = false;
  if (moved === "new") {
    cat = "new";
  } else {
    const all = await categories();
    if (all) {
      const found = all.find((c) => c.slug === moved);
      if (!found) return notFound(env, url);
      cat = found;
      hidden = found.visible === false;
    } else {
      // the database can't be reached: still show the page; app.js fills in the name
      cat = { name: moved.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase()), slug: moved };
    }
  }

  const b = await brand();
  const meta = metaFor(cat, b);
  const canonical = SITE + "/shop/" + moved;
  return rewritePage(env, url, "/shop", {
    brand: b,
    here: "/shop/" + moved,
    title: meta.title,
    description: meta.description,
    canonical,
    heading: ["#shopTitle", meta.heading],
    noindex: hidden,
    ld: [breadcrumbs([["Home", SITE + "/"], ["Shop", SITE + "/shop"], [meta.crumb, canonical]])]
  });
}

/* ===================== products ===================== */

/* /product?id=<slug, old slug or id>&colour=olive → 301 /product/<slug>?colour=olive */
async function oldProductLink(request, env, url) {
  const q = new URLSearchParams(url.search);
  const id = (q.get("id") || "").trim();
  if (!id) return Response.redirect(SITE_OR(url) + "/shop", 301);   // nothing asked for: the shop is the closest page
  q.delete("id");
  const found = await findProduct(id);
  if (found === null) {
    // the database can't be reached: send it on (not "for good"); the page itself finds the product
    const slug = slugify(id);
    if (SLUG_RE.test(slug)) return Response.redirect(SITE_OR(url) + "/product/" + slug + withQuery(q), 302);
    return notFound(env, url);
  }
  if (!found.product) return notFound(env, url);
  return Response.redirect(SITE_OR(url) + "/product/" + found.product.slug + withQuery(q), 301);
}

async function productPage(request, env, url, rawSlug, path) {
  const asked = decodeSlug(rawSlug).trim().toLowerCase();
  // one way of writing each address: lower case, no slash at the end
  if (asked !== rawSlug || path.endsWith("/")) {
    if (!SLUG_RE.test(asked) && !UUID_RE.test(asked)) return notFound(env, url);
    return Response.redirect(SITE_OR(url) + "/product/" + asked + url.search, 301);
  }
  if (!SLUG_RE.test(asked) && !UUID_RE.test(asked)) return notFound(env, url);

  const [found, b] = await Promise.all([findProduct(asked), brand()]);
  if (found === null) {
    // the database can't be reached: show the page anyway (app.js loads the product)
    return rewritePage(env, url, "/product", { here: "/product/" + asked, brand: b });
  }
  if (!found.product) return notFound(env, url);
  const p = found.product;
  if (p.slug !== asked) {
    // an old address (or the product's id): 301 to its address now, with ?colour=…
    return Response.redirect(SITE_OR(url) + "/product/" + p.slug + url.search, 301);
  }

  const cats = await categories();
  const cat = cats && cats.find((c) => c.name === p.category);
  const catSlug = cat ? cat.slug : slugify(p.category);
  const canonical = SITE + "/product/" + p.slug;
  const info = productInfo(p, b);
  const name = String(p.name || "").replace(/\s+/g, " ").trim();
  const ld = [productLD(p, name, info, canonical), breadcrumbs(
    [["Home", SITE + "/"], ["Shop", SITE + "/shop"]]
      .concat(p.category ? [[p.category, SITE + "/shop/" + catSlug]] : [])
      .concat([[name, canonical]])
  )];
  return rewritePage(env, url, "/product", {
    brand: b,
    here: "/product/" + p.slug,
    title: name + " — Curvana & Co",
    description: info.description,
    canonical,
    ogType: "product",
    image: info.images[0] || "",
    imageAlt: name,
    ld
  });
}

/* a product by its slug, an old slug or its id: { product } (product null =
   not on the shop), or null when the database can't be reached. Hidden
   products can't be read with the public key, so they count as not found. */
async function findProduct(key) {
  key = String(key).trim().toLowerCase();
  if (UUID_RE.test(key)) {
    const rows = await db("products?select=*&id=eq." + encodeURIComponent(key) + "&limit=1", PRODUCT_CACHE_SECONDS);
    return rows === null ? null : { product: rows[0] || null };
  }
  if (!SLUG_RE.test(key)) return { product: null };
  const rows = await db("products?select=*&slug=eq." + encodeURIComponent(key) + "&limit=1", PRODUCT_CACHE_SECONDS);
  if (rows === null) return null;
  if (rows[0]) return { product: rows[0] };
  // an old address?
  const old = await db("product_old_slugs?select=product_id&old_slug=eq." + encodeURIComponent(key) + "&limit=1", PRODUCT_CACHE_SECONDS);
  if (old === null) return null;
  if (!old[0]) return { product: null };
  const now = await db("products?select=*&id=eq." + encodeURIComponent(old[0].product_id) + "&limit=1", PRODUCT_CACHE_SECONDS);
  return now === null ? null : { product: now[0] || null };
}

/* the Sri Lanka date today, e.g. "2026-12-23" */
function shopToday() {
  return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
}
/* price (the sale price during a sale), photos, stock and description, worked out like app.js */
function productInfo(p, b) {
  const has = (v) => v !== null && v !== undefined && String(v).trim() !== "";
  let price = has(p.price) ? Number(p.price) : null;
  const sale = Number(p.sale_price), today = shopToday();
  if (price !== null && has(p.sale_price) && sale >= 1 && sale < price &&
      (!has(p.sale_starts) || String(p.sale_starts).slice(0, 10) <= today) &&
      (!has(p.sale_ends) || String(p.sale_ends).slice(0, 10) >= today)) {
    price = sale;
  }
  const colours = Array.isArray(p.colours) && p.colours.length ? p.colours
    : [{ photos: p.photos || [], sizes: p.sizes || [] }];
  const images = [];
  colours.forEach((c) => (Array.isArray(c && c.photos) ? c.photos : []).forEach((ph) => {
    const u = photoUrl(ph && ph.src);
    if (u && images.indexOf(u) < 0 && images.length < 6) images.push(u);
  }));
  // in stock: some colour has a size that is on the shop (a hidden size doesn't count)
  const inStock = colours.some((c) => Array.isArray(c && c.sizes) && c.sizes.some((s) => b.labels.indexOf(s) > -1));
  let description = String(p.description || "").replace(/\s+/g, " ").trim();
  if (!description) {
    description = String(p.name || "").replace(/\s+/g, " ").trim() + " by Curvana & Co. Plus-size " +
      String(p.category || "clothing").toLowerCase() + " in sizes " + b.range + ". Islandwide delivery in Sri Lanka.";
  }
  if (description.length > 155) description = description.slice(0, 152).replace(/\s+\S*$/, "") + "…";
  return { price, images, inStock, description };
}
function photoUrl(src) {
  src = String(src == null ? "" : src).trim();
  if (!src) return "";
  if (/^https?:\/\//i.test(src)) return src;
  if (/^(\/|images\/)/.test(src)) return SITE + "/" + src.replace(/^\//, "");
  return SUPABASE_URL + "/storage/v1/object/public/" + encodeURIComponent(PHOTO_BUCKET) + "/" + src.split("/").map(encodeURIComponent).join("/");
}
function productLD(p, name, info, canonical) {
  const ld = {
    "@context": "https://schema.org",
    "@type": "Product",
    name,
    url: canonical,
    description: info.description,
    brand: { "@type": "Brand", name: "Curvana & Co" }
  };
  if (p.category) ld.category = p.category;
  if (p.product_code) ld.sku = p.product_code;
  if (info.images.length) ld.image = info.images;
  if (info.price !== null) {
    ld.offers = {
      "@type": "Offer",
      url: canonical,
      priceCurrency: "LKR",
      price: info.price,
      availability: "https://schema.org/" + (info.inStock ? "InStock" : "OutOfStock"),
      itemCondition: "https://schema.org/NewCondition",
      seller: { "@type": "Organization", name: "Curvana & Co" }
    };
  }
  return ld;
}

/* ===================== shared ===================== */

function breadcrumbs(steps) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: steps.map((s, i) => ({ "@type": "ListItem", position: i + 1, name: s[0], item: s[1] }))
  };
}
function jsonScript(obj, id) {
  return '<script type="application/ld+json" id="' + id + '">' + JSON.stringify(obj).replace(/</g, "\\u003c") + "</script>";
}
function withQuery(q) {
  const s = q.toString();
  return s ? "?" + s : "";
}
function escAttr(s) {
  return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/* a page from the files (shop.html, product.html), sent from a clean
   address one folder down, with its own title, description and details
   for Google written in. o: here, title, description, canonical,
   heading [selector, text], ogType, image, imageAlt, noindex, ld [objects] */
async function rewritePage(env, url, file, o) {
  const page = await env.ASSETS.fetch(new URL(file, url));
  if (!page.ok) return page;
  let sawCanonical = false;
  let rw = new HTMLRewriter()
    // the page lives one folder down (/shop/…, /product/…): make its relative
    // addresses (css/…, app.js, shop.html?…) start from the top of the site.
    // <base> does the same for the links the code makes later (bag.html …);
    // in-page links (#main) then name this page, so they stay on it.
    .on("head", {
      element(e) {
        e.prepend('<base href="/">', { html: true });
        e.onEndTag((end) => {
          if (o.canonical && !sawCanonical) end.before('<link rel="canonical" href="' + escAttr(o.canonical) + '">', { html: true });
          (o.ld || []).forEach((obj) => end.before(jsonScript(obj, obj["@type"] === "BreadcrumbList" ? "ld-breadcrumb" : "ld-" + obj["@type"].toLowerCase()), { html: true }));
          if (o.noindex) end.before('<meta name="robots" content="noindex">', { html: true });
        });
      }
    })
    .on("[href]", new FixAddress("href"))
    .on("[src]", new FixAddress("src"))
    .on("[srcset]", new FixAddress("srcset"))
    .on("form[action]", new FixAddress("action"))
    .on('a[href^="#"]', { element(e) { e.setAttribute("href", o.here + e.getAttribute("href")); } });
  if (o.canonical) {
    rw = rw
      .on('link[rel="canonical"]', { element(e) { sawCanonical = true; e.setAttribute("href", o.canonical); } })
      .on('meta[property="og:url"]', { element(e) { e.setAttribute("content", o.canonical); } });
  }
  if (o.title) {
    rw = rw
      .on("title", { element(e) { e.setInnerContent(o.title); } })
      .on('meta[property="og:title"]', { element(e) { e.setAttribute("content", o.title); } });
  }
  if (o.description) {
    rw = rw
      .on('meta[name="description"]', { element(e) { e.setAttribute("content", o.description); } })
      .on('meta[property="og:description"]', { element(e) { e.setAttribute("content", o.description); } });
  }
  if (o.ogType) rw = rw.on('meta[property="og:type"]', { element(e) { e.setAttribute("content", o.ogType); } });
  if (o.image) {
    rw = rw
      .on('meta[property="og:image"]', { element(e) { e.setAttribute("content", o.image); } })
      // the default picture's size doesn't fit a product photo
      .on('meta[property="og:image:width"]', { element(e) { e.remove(); } })
      .on('meta[property="og:image:height"]', { element(e) { e.remove(); } })
      .on('meta[property="og:image:alt"]', { element(e) { e.setAttribute("content", o.imageAlt || o.title || ""); } });
  }
  if (o.heading) rw = rw.on(o.heading[0], { element(e) { e.setInnerContent(o.heading[1]); } });
  if (o.brand) rw = withBrand(rw, o.brand, !o.title, !o.description);

  const out = rw.transform(page);
  const headers = new Headers(out.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  headers.delete("ETag");   // the file's; this page is different (its own title …)
  return new Response(out.body, { status: 200, headers });
}

class FixAddress {
  constructor(attr) { this.attr = attr; }
  element(e) {
    const v = e.getAttribute(this.attr);
    if (v == null) return;
    const fixed = this.attr === "srcset"
      ? v.split(",").map((part) => part.trim().replace(/^(\S+)/, (u) => absolute(u))).join(", ")
      : absolute(v);
    if (fixed !== v) e.setAttribute(this.attr, fixed);
  }
}
/* "css/base.css" → "/css/base.css", "./#about" → "/#about"; full addresses, "/…", "#…" stay */
function absolute(v) {
  if (!v || /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(v)) return v;
  return "/" + v.replace(/^\.\//, "");
}

/* ===================== the sizes, size range and tagline (20) ===================== */

const DEFAULT_SIZES = [["L", "12"], ["XL", "14"], ["2XL", "16"], ["3XL", "18"], ["4XL", "20"]];
const DEFAULT_TAGLINE = "Elegant plus-size fashion";
/* { labels, uk, range, tagline, guide, live } — the sizes that are on (in
   order) and the words from Site settings. live: false = the usual words
   (before 20 is run, or the database can't be reached): the pages are then
   sent as they are. */
async function brand() {
  const [sizes, settings] = await Promise.all([
    db("sizes?select=label,uk&order=position.asc,label.asc"),
    db("site_settings?select=*&limit=1")
  ]);
  const has = (v) => v !== null && v !== undefined && String(v).trim() !== "";
  const rows = (sizes || []).filter((r) => r && /^[A-Z0-9]{1,6}$/.test(String(r.label)));
  const live = rows.length > 0;
  const list = live ? rows.map((r) => [String(r.label), String(r.uk == null ? "" : r.uk).trim()]) : DEFAULT_SIZES;
  const s = (settings && settings[0]) || {};
  const labels = list.map((x) => x[0]);
  const uk = {};
  list.forEach((x) => { uk[x[0]] = x[1]; });
  const auto = labels.length === 1 ? labels[0] : labels[0] + "–" + labels[labels.length - 1];
  return {
    live: live || has(s.size_range_text) || (has(s.tagline) && String(s.tagline).trim() !== DEFAULT_TAGLINE),
    labels,
    uk,
    range: has(s.size_range_text) ? String(s.size_range_text).trim() : auto,
    tagline: has(s.tagline) ? String(s.tagline).trim() : DEFAULT_TAGLINE,
    guide: Array.isArray(s.size_guide) ? s.size_guide : [],
    sizesLive: live
  };
}
/* the same as brandText() in app.js: "{sizes}" and the old fixed "L–4XL" /
   "L to 4XL" → the range, "L, XL, 2XL, 3XL and 4XL" → the sizes that are
   on, "Elegant plus-size fashion" → the tagline */
function brandText(t, b) {
  const list = b.labels.length < 2 ? b.labels.join("") : b.labels.slice(0, -1).join(", ") + " and " + b.labels[b.labels.length - 1];
  return String(t == null ? "" : t)
    .replace(/\{sizes\}/gi, b.range)
    .replace(/\bL\s*(?:–|—|-|to)\s*4XL\b/g, b.range)
    .replace(/\bL, XL, 2XL, 3XL and 4XL\b/g, list)
    .replace(/Elegant plus-size fashion/g, b.tagline);
}
function escHTML(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
/* the size guide's table (size-guide.html #sizeTable): the sizes that are on, with
   their UK size and the measurements in inches (app.js redraws it, e.g. in cm) */
function sizeTableHTML(b) {
  const measure = (v) => { const t = String(v == null ? "" : v).trim(); return t ? escHTML(t) : "—"; };
  return b.labels.map((label) => {
    const g = b.guide.find((x) => x && x.size === label) || {};
    return '<tr><th scope="row">' + escHTML(label) + "</th><td>" + measure(b.uk[label]) + "</td><td>" + measure(g.bust) +
      "</td><td>" + measure(g.waist) + "</td><td>" + measure(g.hip) + "</td></tr>";
  }).join("");
}
/* the brand words into a page. title / descriptions: false when the page
   already has its own (a product's or category's) */
function withBrand(rw, b, title, descriptions) {
  if (!b.live) return rw;
  // the page's words are HTML here (e.g. "Curvana &amp; Co"): the new ones are written escaped
  const swap = (raw) => brandText(raw, { labels: b.labels, range: escHTML(b.range), tagline: escHTML(b.tagline) });
  if (title !== false) {
    let buf = "";
    rw = rw.on("title", {
      text(t) {
        buf += t.text;
        if (t.lastInTextNode) { t.replace(swap(buf), { html: true }); buf = ""; } else t.remove();
      }
    });
  }
  rw = rw.on("meta[content]", {
    element(e) {
      const name = (e.getAttribute("name") || e.getAttribute("property") || "").toLowerCase();
      if (!/^(description|og:|twitter:)/.test(name)) return;
      if (descriptions === false && /description$/.test(name)) return;
      if (title === false && /title$/.test(name)) return;
      const c = e.getAttribute("content");   // as written in the file (still "&amp;")
      const n = swap(c);
      if (n !== c) e.setAttribute("content", n);
    }
  })
    .on("[data-size-range]", { element(e) { e.setInnerContent(b.range); } })
    .on("[data-size-list]", { element(e) { e.setInnerContent(brandText("L, XL, 2XL, 3XL and 4XL", b)); } })
    .on("[data-tagline]", { element(e) { e.setInnerContent(b.tagline); } });
  if (b.sizesLive) rw = rw.on("#sizeTable", { element(e) { e.setInnerContent(sizeTableHTML(b), { html: true }); } });
  return rw;
}
/* /, /size-guide, /privacy, /terms, /returns: the file, with the brand words written in */
async function brandPage(request, env) {
  const url = new URL(request.url);
  // (without "has it changed?" headers: the words can change while the file doesn't)
  const headers0 = new Headers(request.headers);
  headers0.delete("if-none-match");
  headers0.delete("if-modified-since");
  const page = await env.ASSETS.fetch(new Request(url.toString(), { method: "GET", headers: headers0, redirect: "manual" }));
  if (!page.ok || !/text\/html/i.test(page.headers.get("content-type") || "")) return page;   // e.g. /size-guide.html → 307 /size-guide
  const b = await brand();
  if (!b.live) return page;
  const out = withBrand(new HTMLRewriter(), b).transform(page);
  const headers = new Headers(out.headers);
  headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  headers.delete("ETag");   // the file's; the words in this one can change
  return new Response(request.method === "HEAD" ? null : out.body, { status: 200, headers });
}

async function notFound(env, url) {
  const page = await env.ASSETS.fetch(new URL("/404", url));   // 404.html ("/404.html" itself would be sent on to "/404")
  return new Response(page.body, { status: 404, headers: { "content-type": "text/html; charset=utf-8", "X-Content-Type-Options": "nosniff" } });
}

/* sitemap.xml: the main pages, every category that's switched on and every product on the shop */
async function sitemap(request, env) {
  const [cats, prods] = await Promise.all([
    categories(),
    db("products?select=slug,updated_at&order=position.asc.nullslast,name.asc")
  ]);
  if (!cats || !prods) return env.ASSETS.fetch(request);
  const entries = PAGES.map((u) => ({ u }))
    .concat(cats.filter((c) => c.visible !== false).map((c) => ({ u: "/shop/" + c.slug })))
    .concat(prods.filter((p) => p && p.slug).map((p) => ({ u: "/product/" + p.slug, d: String(p.updated_at || "").slice(0, 10) })));
  const seen = new Set();
  const body = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    "<!-- Made by worker.js from the categories and products in the database. -->\n" +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    entries.filter((e) => !seen.has(e.u) && seen.add(e.u))
      .map((e) => "  <url>\n    <loc>" + SITE + e.u + "</loc>\n" + (/^\d{4}-\d\d-\d\d$/.test(e.d || "") ? "    <lastmod>" + e.d + "</lastmod>\n" : "") + "  </url>\n").join("") +
    "</urlset>\n";
  return new Response(body, {
    headers: { "content-type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" }
  });
}
