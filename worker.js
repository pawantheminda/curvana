/* =====================================================================
   Curvana & Co — the small Cloudflare Worker for the shop's category pages.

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
     /sitemap.xml
        → the pages for Google, with every category that's switched on in the
          dashboard, read from the database. If the database can't be
          reached, the sitemap.xml file in this folder is sent instead.

   The database is read with the same public (publishable) key as the
   website (js/supabase-config.js); Cloudflare keeps the answer for 5
   minutes, so a new or renamed category shows up within 5 minutes.
   ===================================================================== */

const SITE = "https://curvanaco.lk";
const SUPABASE_URL = "https://tiiwkceozoyyauiozzky.supabase.co";
const SUPABASE_KEY = "sb_publishable_4tcnmMTT3Qd0l-x9_EnD8g_txsi2zQi";   // public, the same as in js/supabase-config.js
const CACHE_SECONDS = 300;

/* old category addresses → where those pieces are now (the same as OLD_CATEGORY_SLUGS in app.js) */
const OLD_SLUGS = { shirts: "tops", "co-ords": "co-ord-sets", coords: "co-ord-sets" };
/* the main pages, for the sitemap (the same as sitemap.xml) */
const PAGES = ["/", "/shop", "/shop/new", "/size-guide", "/privacy"];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/sitemap.xml") return sitemap(request, env);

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
  const rest = q.toString();
  return "/shop/" + slug + (rest ? "?" + rest : "");
}

/* the categories from the database ([{name, slug, visible}]), or null if it can't be reached */
async function categories() {
  try {
    const r = await fetch(SUPABASE_URL + "/rest/v1/categories?select=name,slug,visible,position&order=position.asc,name.asc", {
      headers: { apikey: SUPABASE_KEY, accept: "application/json" },
      cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true }
    });
    if (!r.ok) return null;
    const rows = await r.json();
    return Array.isArray(rows) ? rows.filter((c) => c && c.name && c.slug) : null;
  } catch (e) {
    return null;
  }
}

/* a category (or "new") → its title, description, heading and breadcrumb name.
   The same words as shopMeta() in app.js. */
function metaFor(cat) {
  if (cat === "new") {
    return {
      title: "New in: plus-size clothing — Curvana & Co",
      description: "The newest smart-casual plus-size pieces in sizes L–4XL, made in Sri Lanka.",
      heading: "New in",
      crumb: "New in"
    };
  }
  const name = String(cat.name).trim();
  let description = "Smart-casual plus-size " + name.toLowerCase() + " in sizes L–4XL, made in Sri Lanka.";
  if (description.length > 155) description = "Smart-casual plus-size clothing in sizes L–4XL, made in Sri Lanka.";
  return { title: "Plus-size " + name + " — Curvana & Co", description, heading: "Shop " + name, crumb: name };
}

async function categoryPage(request, env, url, rawSlug, path) {
  let slug;
  try { slug = decodeURIComponent(rawSlug); } catch (e) { slug = rawSlug; }
  const clean = slugify(slug);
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

  const shop = await env.ASSETS.fetch(new URL("/shop", url));
  if (!shop.ok) return shop;
  const meta = metaFor(cat);
  const canonical = SITE + "/shop/" + moved;
  const crumbs = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE + "/" },
      { "@type": "ListItem", position: 2, name: "Shop", item: SITE + "/shop" },
      { "@type": "ListItem", position: 3, name: meta.crumb, item: canonical }
    ]
  }).replace(/</g, "\\u003c");

  const here = "/shop/" + moved;
  const out = new HTMLRewriter()
    // the page lives one folder down (/shop/…): make its relative addresses
    // (css/…, app.js, shop.html?…) start from the top of the site. <base>
    // does the same for the links the code makes later (product.html?id=…,
    // bag.html …); in-page links (#main) then name this page, so they stay on it.
    .on("head", { element(e) { e.prepend('<base href="/">', { html: true }); } })
    .on("[href]", new FixAddress("href"))
    .on('a[href^="#"]', { element(e) { e.setAttribute("href", here + e.getAttribute("href")); } })
    .on("[src]", new FixAddress("src"))
    .on("[srcset]", new FixAddress("srcset"))
    .on("form[action]", new FixAddress("action"))
    .on("title", { element(e) { e.setInnerContent(meta.title); } })
    .on('meta[name="description"]', { element(e) { e.setAttribute("content", meta.description); } })
    .on('meta[property="og:title"]', { element(e) { e.setAttribute("content", meta.title); } })
    .on('meta[property="og:description"]', { element(e) { e.setAttribute("content", meta.description); } })
    .on('meta[property="og:url"]', { element(e) { e.setAttribute("content", canonical); } })
    .on('link[rel="canonical"]', { element(e) { e.setAttribute("href", canonical); } })
    .on("#shopTitle", { element(e) { e.setInnerContent(meta.heading); } })
    .on("head", {
      element(e) {
        e.append('<script type="application/ld+json" id="ld-breadcrumb">' + crumbs + "</script>", { html: true });
        if (hidden) e.append('<meta name="robots" content="noindex">', { html: true });
      }
    })
    .transform(shop);

  const headers = new Headers(out.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  headers.delete("ETag");   // shop.html's; this page is different (its own title …)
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

async function notFound(env, url) {
  const page = await env.ASSETS.fetch(new URL("/404", url));   // 404.html ("/404.html" itself would be sent on to "/404")
  return new Response(page.body, { status: 404, headers: { "content-type": "text/html; charset=utf-8", "X-Content-Type-Options": "nosniff" } });
}

/* sitemap.xml: the main pages and every category that's switched on */
async function sitemap(request, env) {
  const all = await categories();
  if (!all) return env.ASSETS.fetch(request);
  const urls = PAGES.concat(all.filter((c) => c.visible !== false).map((c) => "/shop/" + c.slug));
  const seen = new Set();
  const body = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    "<!-- Made by worker.js from the categories in the database. -->\n" +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.filter((u) => !seen.has(u) && seen.add(u)).map((u) => "  <url>\n    <loc>" + SITE + (u === "/" ? "/" : u) + "</loc>\n  </url>\n").join("") +
    "</urlset>\n";
  return new Response(body, {
    headers: { "content-type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" }
  });
}
