# Curvana & Co website

A simple website for Curvana & Co. It has no shopping cart. Customers pick a size and tap **Order on WhatsApp**. WhatsApp opens with their order message already written.

Products, photos and the site text are edited in the **admin panel** at **https://curvanaco.netlify.app/admin**, so nobody needs to touch code.

- [Part A — One-time setup (for Pawan)](#part-a--one-time-setup-for-pawan)
- [Part B — How to use the admin panel (for the person running the shop)](#part-b--how-to-use-the-admin-panel)
- [Files](#files)

---

## Part A — One-time setup (for Pawan)

The admin panel saves every change to the GitHub repository `pawantheminda/curvana` (branch `main`), and Netlify publishes the site from there. Login uses Netlify's built-in GitHub login (OAuth). Git Gateway and Netlify Identity are **not** used.

Do these steps once, in this order.

### A1. Make Netlify publish the site from GitHub

The admin panel saves to GitHub, so Netlify has to build the site from GitHub. If you still upload by dragging the folder onto Netlify, changes made in the admin panel will never appear.

1. Commit and push this folder to GitHub, including `admin/`, `assets/`, `css/`, `images/stock/`, `data/products/`, `scripts/`, `netlify.toml` and `_headers`. Don't commit `data/products.json` (see "Good to know" below).
2. Log in to https://app.netlify.com and open the **curvanaco** site.
3. Go to **Site configuration → Build & deploy → Continuous deployment** and click **Link repository**. (Newer Netlify screens call "Site" **"Project"**. The steps are the same.)
4. Choose **GitHub**, allow Netlify to see your repositories if asked, and pick **pawantheminda/curvana**.
5. Build settings: set **Branch to deploy** to `main`. You can leave the other boxes as they are. `netlify.toml` in this folder tells Netlify to run `node scripts/build-products.js` and to publish the top folder.
6. Click **Deploy**. When it finishes, open https://curvanaco.netlify.app and check the site looks right. In the deploy log you should see `data/products.json: 6 products`.

From now on, every push to `main`, and every **Publish** in the admin panel, goes live on its own, usually within a minute.

### A2. Create a GitHub OAuth app

This lets people log in to the admin panel with their GitHub account.

1. Go to https://github.com/settings/developers (GitHub → your photo → **Settings** → **Developer settings**).
2. Click **OAuth Apps → New OAuth App**.
3. Fill in:
   - **Application name:** `Curvana & Co admin`
   - **Homepage URL:** `https://curvanaco.netlify.app`
   - **Authorization callback URL:** `https://api.netlify.com/auth/done`

     Copy this exactly. It must be the Netlify address, not your site's address.
4. Click **Register application**.
5. Copy the **Client ID** somewhere safe for a minute.
6. Click **Generate a new client secret** and copy the secret too. GitHub shows it only once. Don't paste it into any file in this project, chat or email. It goes only into Netlify (next step).

### A3. Add the GitHub login to Netlify

1. In Netlify, open the **curvanaco** site.
2. Go to **Site configuration → Access & security → OAuth**. (On some screens it is called **Access control**.)
3. Under **Authentication providers**, click **Install provider**.
4. Choose **GitHub**, paste the **Client ID** and **Client secret** from step A2, and click **Install**.

### A4. Give your sister access

Only people who can write to the GitHub repository can log in to the admin panel.

1. Your sister creates a free account at https://github.com/signup (if she doesn't have one) and tells you her username.
2. On GitHub, open **pawantheminda/curvana → Settings → Collaborators → Add people**, type her username and send the invitation.
3. She opens the invitation email from GitHub and clicks **Accept invitation**.

Note: a collaborator can change any file in the repository, not only the shop data. That's fine for family, but don't add people you don't trust.

### A5. Test it

1. Open https://curvanaco.netlify.app/admin (allow a minute after the deploy finishes).
2. Click **Login with GitHub**, then **Authorize** in the window that opens.
3. You should see **Products** and **Site settings** on the left.
4. Make a tiny change, for example the delivery time, and click **Publish → Publish now**. After about a minute, check that it appears on a product page under **Delivery & payment**. Then change it back.

If login fails, check the callback URL in A2 first. It must be exactly `https://api.netlify.com/auth/done`.

### Good to know (for Pawan)

- **How products are stored.** Each product is its own file in `data/products/`. The file name is the product's web link, for example `data/products/wrap-midi.json` → `product.html?id=wrap-midi`. `scripts/build-products.js` combines them into `data/products.json`, which is what the website loads. Netlify runs the script on every deploy. `data/products.json` is made by the script, so it's in `.gitignore`. It was committed before this change, so stop tracking it once with `git rm --cached data/products.json` and commit that.
- **Pull before you edit code.** Every **Publish** in the admin panel is a commit on `main`. Run `git pull` before changing files on your computer, or your push will be rejected.
- **Previewing on your computer.**
  1. Run `node scripts/build-products.js` in this folder (Node.js, no packages needed). Run it again after products change, or use `node scripts/build-products.js --watch` to rebuild automatically.
  2. In VS Code, right-click `index.html` → **Open with Live Server**.

  Double-clicking `index.html` doesn't work, because the browser won't load the data files that way.
- **Trying the admin panel on your computer without touching GitHub.** Run `npx decap-server` in this folder (keep it running), then open `http://127.0.0.1:5500/admin/` with Live Server and click **Login**. Changes are saved to the files on your computer instead of GitHub. Run the build script afterwards to see them on the site. Without `decap-server`, the admin panel on your computer logs in to the real GitHub repository, and anything you publish goes live. (This uses Decap's `local_backend` setting, which only applies on `localhost` / `127.0.0.1`, never on the live site.)
- **The admin page is hidden from Google.** It has a `noindex` tag, and the `_headers` file adds the same rule for everything in `/admin/`.
- **Admin panel look.** `admin/logo.svg` is the logo on the login screen and top bar. `admin/preview.js` draws the live previews with the site's own stylesheets in `css/`. It copies how `app.js` and `index.html` build the product card, product page and home page sections, so if you change those, change `preview.js` to match. Photos marked "Stock photo" get a wine "STOCK PHOTO" badge in the preview only, never on the website.
- **Design system.** `css/tokens.css` holds every colour, font size, space and motion value (copied from the design reference). `base.css`, `components.css`, `home.css` and `product.css` only use those tokens. The font is Century Gothic where the visitor has it, otherwise Questrial, which is included in `assets/fonts/` with its OFL licence (`OFL.txt`, keep it with the font).
- **Header and footer.** They're the same on `index.html` and `product.html`. If you change one, change both. On the product page, links point to `index.html#…`.
- **Stock photos.** `images/stock/` holds the Pexels photos used as home page mood pictures (hero, delivery, "Our story", Instagram). Credits are in `images/stock/CREDITS.md`. Each one is marked `"stock": true` in `data/site.json`. They must never be used as product photos.
- **Decap CMS version.** `admin/index.html` loads Decap CMS version 3.17.3. To upgrade, change the version number in that file and test the admin panel.

---

## Part B — How to use the admin panel

*For the person who runs the shop. You don't need to know anything about code.*

### Logging in

1. On a computer, open **https://curvanaco.netlify.app/admin**. Phones work too, but a computer is easier.
2. Click **Login with GitHub**.
3. Sign in with your GitHub username and password. The first time, GitHub asks you to **Authorize**. Click the green button.
4. You'll see two sections on the left:
   - **Products**: all the clothes in the shop
   - **Site settings**: WhatsApp number, delivery details, the "Our story" text, the home page photos and the size guide

### Finding a product

Click **Products**. Each line shows the name, colour and price, for example *The Wrap Midi · Olive · Price on request*.

- **Filter by** (top right of the list): show only Dresses, Shirts, Tops, Co-ords, or products marked NEW. Click it again to show everything.
- **Sort by**: *Shop page order* (the order customers see), *Name* or *Price*.

### Adding a new product

1. Click **Products**, then **+ Product**.
2. The page has five sections. The right-hand side shows a **live preview**: how the product will look on the shop page and on its own page, updating as you type.
3. **1 · Basic info**
   - **Product name**: for example *The Wrap Midi*
   - **Category**: Dresses, Shirts, Tops or Co-ords
   - **Colour**: for example *Olive*. If a style comes in two colours, add it twice, once for each colour.
   - **Price (Rs.)**: numbers only, for example *4950*. Leave it empty to show "Price on request".
   - **Show a "NEW" label**: switch it on for new arrivals.
   - **Description**: 1–3 sentences about the piece.
   - **Position on shop page**: *1* puts it first. Leave it empty to put it at the end.
4. **2 · Photos**: click **Add photo**, then **Choose an image** → **Upload**, and pick the photo from your computer. Add as many photos as you like.
   - The **first** photo is the one shown on the shop page. Drag the ☰ handle to change the order.
   - In **What's in the photo?**, write a few words, for example *"The Wrap Midi in olive, back view"*. This helps blind visitors and Google.
   - Tall photos look best. Keep each one under about 400 KB (https://squoosh.app can shrink them for free).
5. **3 · Sizes & measurements**
   - **Sizes in stock**: all sizes are there at first. Remove any you don't have.
   - **Garment measurements (inches)**: click **Add measurement**, type the name (for example *Bust*), then the inches for each size. Add another line for *Waist*, *Length* and so on. Measure the clothing, not the body.
6. **4 · Fabric & care** and **5 · Model details**: fill in if you have them. Anything left empty shows a polite "coming soon" note on the site.
7. Click **Publish** at the top, then **Publish now**.
8. Wait a minute or two, then refresh the website. The new product is there.

### Changing or removing a product

- **Change something** (a price, a sold-out size): open **Products**, click the product, make the change, then click **Publish → Publish now**.
- **A size has sold out:** open the product and, under **3 · Sizes & measurements**, remove that size from **Sizes in stock** (click the small ✕ next to it). It shows crossed out on the website. Remove every size to show "Sold out".
- **Remove a product:** open it and click **Delete entry** at the top, then confirm.
- **Change the order on the shop page:** change **Position on shop page** under **1 · Basic info** (1 = first).

### Site settings

Open **Site settings → Site settings**. The right-hand side previews the home page sections these settings change. You can change:

- **WhatsApp number**: type it the usual way, for example *070 369 9555*. Every WhatsApp button on the site uses it.
- **Email address** and **Instagram username**: shown in the footer, the Instagram section and the last section of the home page.
- **Delivery charge**, **Delivery time**, **Exchange policy**: shown on the home page (delivery section and questions) and on every product page under "Delivery & payment". While a box is empty, the home page shows a placeholder in [square brackets], so please fill these in.
- **Home page photos**: the big photo at the top, the plus-size section photos, the delivery photo, the "Our story" photos and up to 6 Instagram photos. Photos marked **Stock photo** are temporary stock pictures. When you upload your own, switch **Stock photo** off.
- **"Our story" text**: the heading, the text and an optional short quote.
- **Size guide**: body measurements for each size, for example *Bust: 42–44*. Empty boxes show "—". It appears in the first question on the home page, and every product page's "Size guide" link goes there.

The home page's categories, featured carousel and shop tabs are built from the products automatically. A category only appears once it has at least one product. The carousel shows products marked NEW first, then the rest in shop order (up to 8).

Always finish with **Publish → Publish now**.

### If something goes wrong

- **Changes don't show up:** wait a minute or two, then refresh. On a phone, close the browser tab and open the site again.
- **"Publish" is greyed out:** a required box is empty, usually the product name or colour. Look for the red message.
- **Made a mistake?** Fix it and publish again. Every published version is also saved on GitHub, so Pawan can bring back an older version if needed.

---

## Supabase setup

*The website doesn't use Supabase yet. This only prepares the database (step 2 of the move).*

Project: `https://tiiwkceozoyyauiozzky.supabase.co`

**Keys:** only the **publishable** (anon) key ever goes into website files. Never put the **secret / service_role** key in any file, chat or commit. It skips every security rule below.

### 1. Create the tables and the seed data

1. Open the project at https://supabase.com/dashboard → **SQL Editor** → **New query**.
2. Open `supabase/01_schema.sql` in this folder, copy all of it, paste it in and click **Run**. You should see "Success. No rows returned".
3. Do the same with `supabase/02_seed.sql`. The result at the bottom should show **products: 6** and **settings_rows: 1**.

Both files are safe to run again. They don't delete anything, and the seed never overwrites rows that already exist.

### 2. Make someone an admin

The person signs up on the site first (or you add them under **Authentication → Users → Add user**). Then run this in the SQL Editor, with their email:

```sql
insert into public.admins (user_id)
select id from auth.users where email = 'their-email@example.com'
on conflict do nothing;
```

To remove an admin:

```sql
delete from public.admins
where user_id = (select id from auth.users where email = 'their-email@example.com');
```

To see who is an admin:

```sql
select u.email from public.admins a join auth.users u on u.id = a.user_id;
```

Admins can only be added or removed here in the SQL Editor. Nobody can do it from the website, not even another admin.

### 3. Check Row Level Security is on for every table

Run this in the SQL Editor:

```sql
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
order by tablename;
```

Every row must say `rowsecurity = true`: `admins`, `order_admin_notes`, `orders`, `products`, `profiles`, `site_settings` and `wishlists`. You can also see it in **Table Editor**: a table without RLS shows a red **"RLS disabled"** label. **Advisors → Security Advisor** should show no "RLS disabled" errors.

### What the rules are

| Table | Visitors | Logged-in customer | Admin |
|---|---|---|---|
| `products` | read published | read published | read, add, edit, delete everything |
| `site_settings` | read | read | read, edit |
| `profiles` | none | read and edit own name, phone and address | read all |
| `wishlists` | none | read, add and remove own | none (their own only, like customers) |
| `orders` | none | create own (status "requested"), read own, including the message to customer | read and update all (including the message to customer), create |
| `order_admin_notes` (private notes) | none | none, not even on their own orders | read, add, edit, delete |
| `admins` | none | none | read |
| Storage `product-photos` | view photos by link | view photos by link | upload, replace, delete |

Orders: the customer's browser only sends the product, size and quantity. The database looks up the name, colour and price itself, works out the total, and gives the order a number (CUR-0001, CUR-0002 …). A customer can't change a price or a status. Nobody can delete orders from the website; cancel them instead.

Each order can have two kinds of notes:

- **Message to customer** (`customer_message` on the order): optional, for example "Ships on Monday". The customer sees it on their order. Only admins can write it.
- **Private note** (in the separate `order_admin_notes` table): for admins only, for example "Paid by bank transfer". Customers can never see it. It's in its own table because the security rules work per row: anyone allowed to see an order would also see every column on it.

---

## Files

| File | What it is |
|---|---|
| `data/products/*.json` | One file per product: name, price, sizes in stock, photos, measurements. Edited in the admin panel. |
| `data/products.json` | All products in one file, made by `scripts/build-products.js`. Don't edit it, and don't commit it. |
| `data/site.json` | WhatsApp, email, Instagram, delivery details, "Our story" text, home page photos and the size guide. Edited in the admin panel. |
| `admin/` | The admin panel (Decap CMS). `config.yml` decides which boxes appear, `preview.js` draws the live previews, `logo.svg` is the logo. |
| `scripts/build-products.js`, `netlify.toml` | The small build step Netlify runs on every deploy |
| `images/` | Photos. The admin panel saves uploads here. See `images/PHOTO-NAMES.txt` |
| `images/stock/` | Pexels stock photos used only as home page mood pictures, with `CREDITS.md` |
| `index.html` | Home page: hero, shop by category, featured carousel, plus-size, the shop (tabs), why us, how to order, delivery, questions + size guide, our story, Instagram, final WhatsApp section |
| `product.html` | The product page. One page shows any product, using the link `product.html?id=...` |
| `css/` | Design: `tokens.css` (colours, type, spacing), `base.css`, `components.css`, `home.css`, `product.css` |
| `assets/fonts/` | Questrial font and its licence (`OFL.txt`) |
| `app.js` | Site code: builds the categories, carousel, shop tabs and product pages from the data files |
| `_headers` | Netlify setting that keeps the admin panel out of Google |
| `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png` | The "C" icon in the browser tab |
| `og-image.png` | Picture shown when the link is shared on WhatsApp or Instagram |

## Website address

The site address is `curvanaco.netlify.app`. It appears in `index.html`, `product.html` and `admin/config.yml`. If you ever change the site name on Netlify, replace every `curvanaco.netlify.app` in those files with the new address. If you skip this, links shared on WhatsApp or Instagram won't show the preview picture.

## Link preview picture

`og-image.png` is a plain picture with the brand name. Once you have a good campaign photo, you can replace it with your own picture. Keep the same file name and a size of 1200 × 630 pixels.
