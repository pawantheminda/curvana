# Curvana & Co website

A simple website for Curvana & Co. It has no shopping cart. Customers pick a size and tap **Order on WhatsApp**. WhatsApp opens with their order message already written.

## Files

| File | What it is | Edit it? |
|---|---|---|
| `products.js` | Products, prices, sizes in stock, photos, measurements and the size guide | **Yes, this is the only file you normally change** |
| `images/` | Your photos. See `images/PHOTO-NAMES.txt` for the exact file names | Add photos here |
| `index.html` | Home page | Only for page text and the website address (see below) |
| `product.html` | The product page. One page shows any product, using the link `product.html?id=...` | Only for the website address |
| `styles.css`, `app.js` | Design and site code | No |
| `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png` | The "C" icon in the browser tab | No |
| `og-image.png` | Picture shown when the link is shared on WhatsApp or Instagram | Optional (see below) |

## Common jobs

**Change a price.** In `products.js`, find the product and type the number: `price: 4950,` (no "Rs." and no commas). If you leave `price: ""`, the site shows "Price on request".

**A size has sold out.** Remove it from that product's `sizes` list. For example, `["L", "XL", "3XL", "4XL"]` means 2XL is sold out. It will appear crossed out. If all sizes are sold out, use `sizes: []`. The product will then show "Sold out" and a "Ask about restock" button.

**Add a product.** Copy a whole product block in `products.js`, from `{` to `},`. Give it a new `id` with no spaces, such as `"satin-shirt-black"`. Change the details and add its photos to `images/`.

**Same style in 2 colours.** Make two products, one for each colour, for example `"wrap-midi-olive"` and `"wrap-midi-black"`.

**Check your changes.** Double-click `index.html` to open it in your browser. If the products disappear, a comma or quote mark is probably missing in `products.js`.

## Putting it online (Netlify, free)

1. Go to https://app.netlify.com/drop.
2. Drag this whole folder onto the page.
3. In **Site configuration → Change site name**, choose a name, for example `curvana`.
4. The site address is `curvanaco.netlify.app`, and it is already filled in `index.html` and `product.html`. If you ever change the site name, replace every `curvanaco.netlify.app` in those two files with the new address and upload again. If you skip this, links shared on WhatsApp or Instagram won't show the preview picture.
5. To update the site later, drag the folder onto Netlify again. You can also connect the GitHub repository, and then every change you push goes live on its own.

## Link preview picture

`og-image.png` is a plain picture with the brand name. Once you have a good campaign photo, you can replace it with your own picture. Keep the same file name and a size of 1200 × 630 pixels.
