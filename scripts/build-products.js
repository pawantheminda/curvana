/* =====================================================================
   Combines the product files into one file for the website.

     data/products/*.json   one file per product (edited in /admin)
        ↓
     data/products.json     what app.js loads (made by this script —
                            don't edit it by hand, it gets overwritten)

   Netlify runs this on every deploy (see netlify.toml).
   On your computer, run it before using Live Server:

     node scripts/build-products.js            build once
     node scripts/build-products.js --watch    rebuild whenever a product file changes

   Plain Node.js, no packages needed.
   ===================================================================== */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "data", "products");
const OUT = path.join(ROOT, "data", "products.json");

/* Each product file is grouped into the sections shown in /admin.
   The website wants one flat object per product, so flatten it here. */
function flatten(raw, id) {
  const basic = raw.basic || {};
  const sizing = raw.sizing || {};
  const fabricCare = raw.fabricCare || {};
  const model = raw.model || {};
  const price = basic.price;
  return {
    id: id, // the file name is the product's web link: product.html?id=<file name>
    name: basic.name || "",
    category: basic.category || "",
    colour: basic.colour || "",
    price: price === null || price === undefined ? "" : price,
    sizes: sizing.sizes || [],
    isNew: !!basic.isNew,
    photos: raw.photos || [],
    description: basic.description || "",
    fabric: fabricCare.fabric || "",
    care: fabricCare.care || "",
    model: { height: model.height || "", wearing: model.wearing || "" },
    measurements: sizing.measurements || [],
    order: basic.order
  };
}

function build() {
  const files = fs.readdirSync(SRC).filter((f) => f.toLowerCase().endsWith(".json")).sort();
  const products = [];
  files.forEach((f) => {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(SRC, f), "utf8"));
      const p = flatten(raw, f.replace(/\.json$/i, ""));
      if (p.name.trim()) products.push(p);
    } catch (err) {
      // one broken file shouldn't take the whole shop down
      console.warn("Skipped " + f + ": " + err.message);
    }
  });

  // "Position on shop page" first (empty = after the numbered ones), then by name
  const pos = (p) => (typeof p.order === "number" && isFinite(p.order) ? p.order : Infinity);
  products.sort((a, b) => pos(a) - pos(b) || a.name.localeCompare(b.name));
  products.forEach((p) => delete p.order);

  const json = JSON.stringify({ products: products }, null, 2) + "\n";
  const old = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
  if (json !== old) fs.writeFileSync(OUT, json);
  console.log("data/products.json: " + products.length + " products" + (json === old ? " (no change)" : ""));
}

build();

if (process.argv.includes("--watch")) {
  let timer = null;
  console.log("Watching data/products/ for changes. Press Ctrl+C to stop.");
  fs.watch(SRC, () => {
    clearTimeout(timer);
    timer = setTimeout(build, 200); // editors often save in several steps
  });
}
