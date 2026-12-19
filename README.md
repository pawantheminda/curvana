# Curvana & Co website

A simple website for Curvana & Co. It has no shopping cart. Customers pick a size and tap **Order on WhatsApp**. WhatsApp opens with their order message already written.

**Where the shop data comes from:** the products and the site settings (WhatsApp number, delivery details, "Our story", home page photos, size guide) are read from the **Supabase database** every time someone opens the site. See [Supabase setup](#supabase-setup).

> **The old admin panel at `/admin` no longer changes the live site.** It still saves to the files in `data/`, but the website doesn't read those files any more. Until the new admin dashboard is ready (a later step), change products and settings in Supabase's **Table Editor**: see [Changing products and settings for now](#changing-products-and-settings-for-now). Parts A and B below describe the old admin panel and are kept only until it is removed.

- [Supabase setup](#supabase-setup) (how the site gets its data now)
- [Part A — One-time setup of the old admin panel (for Pawan)](#part-a--one-time-setup-for-pawan)
- [Part B — How to use the old admin panel](#part-b--how-to-use-the-admin-panel)
- [Files](#files)

---

## Part A — One-time setup (for Pawan)

> **Old setup.** This part is for the old Decap admin panel, which no longer changes the live site (see the top of this file). Netlify still publishes the site from GitHub as described in A1, and that part still matters. Steps A2–A5 are only needed if you still want to use the old panel.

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

- **How products are stored (old).** The website now reads products from the Supabase `products` table. The files below are left over from the old admin panel and are no longer read by the site: each product was its own file in `data/products/`, and `scripts/build-products.js` combined them into `data/products.json`. Netlify still runs that script on every deploy (`netlify.toml`); it's harmless, and can go when the old files are removed.
- **Pull before you edit code.** Every **Publish** in the old admin panel is a commit on `main`. Run `git pull` before changing files on your computer, or your push will be rejected.
- **Previewing on your computer.** In VS Code, right-click `index.html` → **Open with Live Server**. The page loads the real data from Supabase, so you need an internet connection. No build step is needed any more. Double-clicking `index.html` doesn't work properly; always use Live Server.
- **Trying the old admin panel on your computer without touching GitHub.** Run `npx decap-server` in this folder (keep it running), then open `http://127.0.0.1:5500/admin/` with Live Server and click **Login**. Changes are saved to the files on your computer instead of GitHub. They won't show on the website, which reads Supabase now.
- **The admin page is hidden from Google.** It has a `noindex` tag, and the `_headers` file adds the same rule for everything in `/admin/`.
- **Old admin panel look.** `admin/logo.svg` is the logo on the login screen and top bar. `admin/preview.js` draws the live previews with the site's own stylesheets in `css/`. It copies how `app.js` and `index.html` build the product card, product page and home page sections, so if you change those, change `preview.js` to match. Photos marked "Stock photo" get a wine "STOCK PHOTO" badge in the preview only, never on the website.
- **Design system.** `css/tokens.css` holds every colour, font size, space and motion value (copied from the design reference). `base.css`, `components.css`, `home.css` and `product.css` only use those tokens. The font is Century Gothic where the visitor has it, otherwise Questrial, which is included in `assets/fonts/` with its OFL licence (`OFL.txt`, keep it with the font).
- **Header and footer.** They're the same on `index.html` and `product.html`. If you change one, change both. On the product page, links point to `index.html#…`.
- **Stock photos.** `images/stock/` holds the Pexels photos used as home page mood pictures (hero, delivery, "Our story", Instagram). Credits are in `images/stock/CREDITS.md`. Each one is marked `"stock": true` in the photo columns of the Supabase `site_settings` table. They must never be used as product photos.
- **Decap CMS version.** `admin/index.html` loads Decap CMS version 3.17.3. To upgrade, change the version number in that file and test the admin panel.

---

## Part B — How to use the admin panel

> **This panel no longer changes the live website.** Anything you publish here is saved, but customers won't see it. Until the new dashboard is ready, ask Pawan to make changes, or follow [Changing products and settings for now](#changing-products-and-settings-for-now).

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

*The public website reads its products and settings from Supabase (step 3 of the move). The database was set up in step 2.*

Project: `https://tiiwkceozoyyauiozzky.supabase.co`

**Keys:** only the **publishable** (anon) key ever goes into website files. Never put the **secret / service_role** key in any file, chat or commit. It skips every security rule below.

### Where the website's data comes from

| On the website | Comes from |
|---|---|
| Products: shop tabs, categories, featured carousel, product pages, "You may also like" | Supabase table `products`, only rows with `published` ticked, in `position` order (1 first, empty last, then by name) |
| WhatsApp number, email, Instagram, delivery charge and time, exchange policy, "Our story", home page photos, Instagram photos, size guide | Supabase table `site_settings` (its one row) |
| Product photos and home page photos | Still the files in `images/` on this website, for now. The database stores their paths, for example `/images/wrap-midi-front.jpg` |

How it works:

- `js/supabase-config.js` holds the project address and the publishable key.
- `index.html` and `product.html` load **supabase-js** from jsDelivr, pinned to one version (2.120.1), with an `integrity` value so the browser refuses the file if it ever changes.
- `app.js` asks Supabase for the published products and the settings, then builds the page exactly as before.
- **Product links didn't change.** A product's link is still `product.html?id=<slug>`, for example `product.html?id=wrap-midi`, so links people shared before still work. Don't change a product's `slug` once it's live, or its old links will show "This piece isn't available."
- **While loading**, the page shows soft grey shapes where the products and photos will appear.
- **If Supabase can't be reached** (no internet, Supabase down, or no answer after 15 seconds), the page says "Connection problem" with an **Order on WhatsApp** button and a **Try again** button. The WhatsApp button uses the number written in the page's HTML (`wa.me/94703699555`), so it works even when nothing loads. On a product page, the message includes the product's link. If the WhatsApp number ever changes, change it in the `site_settings` table **and** in `index.html` and `product.html`.
- **Photos** can be any of three kinds, so moving them into Supabase Storage later needs no code change:
  - `/images/wrap-midi-front.jpg`: a file on this website (what's used today)
  - `https://tiiwkceozoyyauiozzky.supabase.co/storage/v1/object/public/product-photos/…`: a full link, used as it is
  - `wrap-midi/front.jpg` (no `/` at the start): a file in the `product-photos` storage bucket

### Connect the website (once)

1. In Supabase, open **Project Settings → API Keys** and copy the **Publishable key** (it starts with `sb_publishable_`). Don't copy the secret key.
2. Open `js/supabase-config.js` and paste it in place of `PASTE_YOUR_PUBLISHABLE_KEY_HERE`.
3. Open `index.html` with Live Server. You should see the 6 products. If you see "Connection problem" instead, press F12 → **Console**: the red line says why, for example "Add the Supabase publishable key to js/supabase-config.js."

### Changing products and settings for now

Until the new admin dashboard is built, make changes in Supabase. Changes show on the website the next time a page is opened. No publish step or deploy is needed.

1. Open https://supabase.com/dashboard → the project → **Table Editor**.
2. **Products:** open the `products` table and double-click a cell to change it. For example:
   - **Price:** whole rupees, for example `4950`. Empty (NULL) shows "Price on request".
   - **Sold-out size:** edit `sizes` and remove it, for example `{L,XL,2XL}`. Empty `{}` shows "Sold out".
   - **Hide a product:** untick `published`. Tick it again to bring it back.
   - **Order on the shop page:** `position` (1 = first).
   - **New product:** **Insert → Insert row**. Fill in at least `slug` (lowercase-with-dashes, this becomes its link), `name`, `category` and `colour`, then tick `published`.
3. **Settings:** open the `site_settings` table and edit its one row.

### Upgrading supabase-js

In both `index.html` and `product.html`, change the version number in the jsDelivr address **and** the `integrity` value. To get the new integrity value, open `https://www.srihash.org/` and paste the new address. If only the version changes, the browser blocks the file and the site shows "Connection problem".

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

### What can be removed later

The public pages no longer use any of these. They're kept for now so nothing is lost before the new dashboard exists. Remove them together once the new dashboard works and the data in Supabase has been checked:

- `admin/` (the whole old Decap admin panel)
- `data/products/*.json`, `data/site.json` and `data/products.json` (the old data files; Supabase has the same data from `supabase/02_seed.sql`)
- `scripts/build-products.js`
- `netlify.toml`: remove the `command = …` build line (keep `publish = "."`), otherwise the deploy fails once the script is gone
- `_headers`: the `/admin/*` rule
- `.gitignore`: the `data/products.json` line
- On GitHub: the "Curvana & Co admin" OAuth app (step A2), and on Netlify the GitHub provider under **Access & security → OAuth** (step A3)
- README: Part A (except A1), Part B, and the `admin/config.yml` mention under "Website address"

Keep `images/` until the photos have moved into Supabase Storage (a later step); the database still points at those files.

---

## Files

| File | What it is |
|---|---|
| `js/supabase-config.js` | Supabase project address and **publishable** key. The website reads all its data with these. |
| `supabase/01_schema.sql`, `supabase/02_seed.sql` | The database tables, security rules and starting data (see "Supabase setup") |
| `data/products/*.json`, `data/site.json`, `data/products.json` | **No longer used by the website.** The old data files from the old admin panel. Will be removed. |
| `admin/` | **No longer changes the website.** The old admin panel (Decap CMS). Will be removed. |
| `scripts/build-products.js`, `netlify.toml` | The old build step. Netlify still runs it, but the website doesn't need its output any more |
| `images/` | Photos. The database points at these for now. See `images/PHOTO-NAMES.txt` |
| `images/stock/` | Pexels stock photos used only as home page mood pictures, with `CREDITS.md` |
| `index.html` | Home page: hero, shop by category, featured carousel, plus-size, the shop (tabs), why us, how to order, delivery, questions + size guide, our story, Instagram, final WhatsApp section |
| `product.html` | The product page. One page shows any product, using the link `product.html?id=...` |
| `css/` | Design: `tokens.css` (colours, type, spacing), `base.css`, `components.css`, `home.css`, `product.css` |
| `assets/fonts/` | Questrial font and its licence (`OFL.txt`) |
| `app.js` | Site code: loads the products and settings from Supabase, then builds the categories, carousel, shop tabs and product pages. Also shows the loading shapes and the "Connection problem" message |
| `_headers` | Netlify setting that keeps the old admin panel out of Google |
| `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png` | The "C" icon in the browser tab |
| `og-image.png` | Picture shown when the link is shared on WhatsApp or Instagram |

## Website address

The site address is `curvanaco.netlify.app`. It appears in `index.html`, `product.html` and `admin/config.yml`. If you ever change the site name on Netlify, replace every `curvanaco.netlify.app` in those files with the new address. If you skip this, links shared on WhatsApp or Instagram won't show the preview picture.

## Link preview picture

`og-image.png` is a plain picture with the brand name. Once you have a good campaign photo, you can replace it with your own picture. Keep the same file name and a size of 1200 × 630 pixels.
