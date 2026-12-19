# Curvana & Co website

A simple website for Curvana & Co. It has no shopping cart. Customers pick a size and tap **Order on WhatsApp**. WhatsApp opens with their order message already written.

**Where the shop data comes from:** the products and the site settings (WhatsApp number, delivery details, "Our story", home page photos, size guide) live in a **Supabase database**. The website reads them every time someone opens a page. You change them in the **admin dashboard** at **https://curvanaco.netlify.app/admin**.

- [The admin dashboard (for the person who runs the shop)](#the-admin-dashboard)
- [Publishing the website (Netlify)](#publishing-the-website-netlify)
- [Supabase setup (for Pawan)](#supabase-setup)
- [Files](#files)

---

## The admin dashboard

*You don't need to know anything about code. It works on a computer or a phone.*

### Signing in

1. Open **https://curvanaco.netlify.app/admin**.
2. Type your email and password and click **Sign in**.
3. You'll see four tabs: **Products**, **Site settings**, **Orders** (coming soon) and **Backup**.

There's no "sign up" on this page. Pawan creates admin accounts (see [Make someone an admin](#2-make-someone-an-admin)). If you sign in with an account that isn't an admin, you'll see **"You don't have access"**.

To sign out, click **Sign out** at the top right. On a shared computer, always sign out when you've finished.

### Forgot your password?

1. On the sign-in page, click **Forgot your password?**
2. Type your email and click **Send the link**.
3. Open the email from Supabase and click the link. It works once, for 1 hour. If you can't find it, check your spam folder.
4. The dashboard opens and asks you to **choose a new password**. Type it twice and click **Save new password**. You're now signed in.

If the page says the link has expired, ask for a new one. Only a few reset emails can be sent per hour, so wait a little before trying again.

Pawan can also set a new password for you: Supabase → **Authentication → Users** → click the person → **Send password recovery**.

### Finding a product

The **Products** tab lists every product, including hidden ones, in the order customers see them. Each line shows the main photo, name, category, colour, price, a **NEW** label if it has one, and the sizes. A crossed-out size is sold out.

- **Search:** type part of a name or colour.
- **Category:** show only Dresses, Shirts, Tops or Co-ords.

### Adding a product with photos

1. Click **Add product**.
2. **1 · Basic info**
   - **Product name**, for example *The Wrap Midi*, and **Colour**, for example *Olive*. Both are required. The same style in two colours is two products (see **Duplicate** below).
   - **Category** and **Price (Rs.)**. Type numbers only, for example *4950*. Leave the price empty to show "Price on request".
   - **Description**: 1–3 sentences.
   - **On the shop**: leave this **off** while you're still adding photos and details. Customers can't see the product until you switch it on.
   - **Show a "NEW" label**: for new arrivals.
   - **Web address**: filled in for you from the name and colour, for example `wrap-midi-olive`. This becomes the product's link: `…/product.html?id=wrap-midi-olive`. Don't change it once the product is on the shop, or links people have shared will stop working.
3. **2 · Photos**: click **Choose photos** (or drag photos onto the box) and pick one or several. Photos straight from a phone are fine. Each one is made smaller before it's uploaded (at most 1600 pixels wide, JPEG), so it uploads quickly and doesn't fill up the storage.
   - The **first** photo is the **main photo** on the shop page. Use the **‹ ›** arrows to change the order.
   - In **What's in the photo?**, write a few words, for example *"The Wrap Midi in olive, back view"*. It helps blind visitors and Google.
   - **Delete** takes a photo out. The photo file is only deleted for good when you save.
4. **3 · Sizes & measurements**
   - **Sizes in stock**: one switch per size. Switch a size **off** when it sells out. It then shows crossed out on the website. All sizes off shows "Sold out".
   - **Garment measurements (inches)**: one line per measurement, for example *Bust*, with the inches for each size. Measure the clothing, not the body. **Add measurement** adds a line, **✕** removes one.
5. **4 · Fabric & care** and **5 · Model details**: fill these in if you have them. Empty boxes show a polite "coming soon" note on the website.
6. Click **Save** at the bottom. A message at the top of the screen says whether it worked.
7. When it's ready, switch **On the shop** on (here, or in the product list) and save. Customers see it the next time they open the website. There's nothing else to publish.

New products go to the end of the shop.

### Changing a product

- **Edit:** click the product's name or **Edit**, change things, then click **Save**. **Cancel** throws your changes away.
- **A size has sold out:** open the product and switch that size off under **3 · Sizes & measurements**, then save.
- **Hide or show a product:** use the **On the shop** switch in the list. It saves straight away.
- **Change the shop order:** use the **▲ ▼** arrows in the list. Each click saves straight away. (The arrows are hidden while you're searching or filtering; clear the search box and the category to see them.)
- **Duplicate:** makes a hidden copy, called "… (copy)", with the same details and copies of its photos. Handy for the same style in another colour: change the name, colour and photos, save, then switch it on.
- **Delete:** asks you to confirm, then removes the product and its uploaded photos for good. If you might sell it again, switch **On the shop** off instead.

If you try to leave a page with unsaved changes (back to the list, another website, closing the tab, signing out), the dashboard asks first.

### Site settings

The **Site settings** tab has:

- **Contact:** the WhatsApp number (type it the usual way, for example *070 369 9555*; every WhatsApp button uses it), email address and Instagram username.
- **Delivery & exchanges:** delivery time, delivery charge and exchange policy. They show on the home page and on every product page. While a box is empty, the home page shows a reminder in [square brackets], so please fill these in.
- **Our story:** the heading, the text and an optional short quote.
- **Home page photos:** the big photo at the top, the plus-size section photos, the delivery photo and the "Our story" photos. **Upload photo** / **Replace photo** uploads your own. The **Stock photo** switch marks temporary stock pictures. It switches off by itself when you upload your own.
- **Instagram photos:** up to 6.
- **Size guide:** body measurements for each size, for example *Bust: 42–44*. Empty boxes show "—".

Click **Save settings** at the bottom. **Undo changes** puts everything back to how it was last saved.

If you change the WhatsApp number, tell Pawan too: the website keeps a copy of the number in `index.html` and `product.html` for when the database can't be reached.

### Backing up

Open the **Backup** tab and click the buttons to download:

- **Products (JSON)** and **Products (CSV)**: every product, including hidden ones.
- **Settings (JSON)** and **Settings (CSV)**: the site settings.

The file names include the date, for example `curvana-products-2026-12-19.json`. Keep them somewhere safe, for example in Google Drive. Do it every month, and before deleting anything big.

- **JSON** keeps everything exactly. It's the best file for putting things back.
- **CSV** opens in Excel or Google Sheets.
- The photos themselves aren't in these files. They stay in Supabase Storage, and the files list their addresses.

To put a backup back, Pawan can import the CSV in Supabase → **Table Editor** → the table → **Insert → Import data from CSV**, or ask for help with the JSON.

### Messages you might see

- **"Saved. The changes are live on the shop."** Done.
- **"Not saved yet: please fix the boxes marked in red."** A required box is empty or has something it can't use. The red text under the box says what's wrong.
- **"Couldn't reach the database. Check your internet connection and try again."** Your changes are still on the screen. Click **Save** again when you're back online.
- **"Someone else changed this product while you were editing."** Two people edited the same thing at once. Copy anything you need, go back to the list and open it again.
- **"The database refused this. Your account may no longer be an admin."** Sign out and in again, or ask Pawan.
- **"Your sign-in has expired."** Sign out and sign in again.

### Orders

The **Orders** tab says "Coming soon". Orders placed on the website will appear there in a later update. For now, orders still come in on WhatsApp.

---

## Publishing the website (Netlify)

Netlify publishes the site from the GitHub repository `pawantheminda/curvana` (branch `main`). Every push to `main` goes live on its own, usually within a minute.

There's **no build step**. The site is plain files, published as they are (`netlify.toml`: `publish = "."`; its `command` only prints a message). Product and settings changes made in the admin dashboard **don't** need a deploy: they're in the database, and the website reads them directly.

If the site ever needs connecting to GitHub again: Netlify → the **curvanaco** site → **Site configuration → Build & deploy → Continuous deployment → Link repository** → GitHub → **pawantheminda/curvana**, branch `main`. Leave the build command empty and the publish directory as `.`.

**Previewing on your computer:** in VS Code, right-click `index.html` → **Open with Live Server**. The shop and the dashboard (`http://127.0.0.1:5500/admin/`) use the real data in Supabase, so you need an internet connection, and changes you save in the dashboard there are **live**. Double-clicking `index.html` doesn't work properly; always use Live Server.

### What you can delete in GitHub and Netlify

The old admin panel (Decap CMS) has been removed from the code. These settings belonged to it and can now be deleted:

- **GitHub:** https://github.com/settings/developers → **OAuth Apps** → **Curvana & Co admin** → **Delete application** (at the bottom of the page).
- **Netlify:** the **curvanaco** site → **Site configuration → Access & security → OAuth** (on some screens **Access control**) → under **Authentication providers**, remove **GitHub**.
- **Netlify build command:** in **Site configuration → Build & deploy → Build settings**, the **Build command** can be cleared. (`netlify.toml` overrides it anyway.)
- **GitHub collaborators:** the old panel needed everyone who edited products to be a collaborator on the repository. If someone was added only for that, you can remove them under **pawantheminda/curvana → Settings → Collaborators**. The new dashboard doesn't use GitHub at all.

---

## Supabase setup

*For Pawan.* Project: `https://tiiwkceozoyyauiozzky.supabase.co`

**Keys:** only the **publishable** key ever goes into website files (`js/supabase-config.js`). Never put the **secret / service_role** key in any file, chat or commit. It skips every security rule below. The admin dashboard doesn't need it either: everything it does is checked by the database's own rules.

### Where the website's data comes from

| On the website | Comes from |
|---|---|
| Products: shop tabs, categories, featured carousel, product pages, "You may also like" | Supabase table `products`, only rows with `published` ticked, in `position` order (1 first, empty last, then by name) |
| WhatsApp number, email, Instagram, delivery charge and time, exchange policy, "Our story", home page photos, Instagram photos, size guide | Supabase table `site_settings` (its one row) |
| Photos uploaded in the dashboard | Supabase Storage, bucket `product-photos` (`products/<product id>/…` and `site/…`) |
| The starter photos | Files in `images/` on this website, for example `/images/stock/hero-main.jpg` |

How it works:

- `js/supabase-config.js` holds the project address and the publishable key. The shop pages and the dashboard both use it.
- `index.html`, `product.html` and `admin/index.html` load **supabase-js** from jsDelivr, pinned to one version (2.120.1), with an `integrity` value so the browser refuses the file if it ever changes.
- `app.js` asks Supabase for the published products and the settings, then builds the page.
- **Product links:** a product's link is `product.html?id=<slug>`, for example `product.html?id=wrap-midi`. The slug is the **Web address** in the dashboard.
- **While loading**, the shop shows soft grey shapes where the products and photos will appear.
- **If Supabase can't be reached** (no internet, Supabase down, or no answer after 15 seconds), the shop says "Connection problem" with an **Order on WhatsApp** button and a **Try again** button. The WhatsApp button uses the number written in the page's HTML (`wa.me/94703699555`), so it works even when nothing loads. If the WhatsApp number ever changes, change it in the dashboard **and** in `index.html` and `product.html`.
- **Photo addresses** in the database can be any of three kinds:
  - `/images/wrap-midi-front.jpg`: a file on this website
  - `https://…`: a full link, used as it is
  - `products/<id>/abc.jpg` (no `/` at the start): a file in the `product-photos` storage bucket. This is what the dashboard saves.

### 1. Create the tables and the seed data

(Already done. Only needed for a new Supabase project.)

1. Open the project at https://supabase.com/dashboard → **SQL Editor** → **New query**.
2. Open `supabase/01_schema.sql` in this folder, copy all of it, paste it in and click **Run**. You should see "Success. No rows returned".
3. Do the same with `supabase/02_seed.sql`. The result at the bottom should show **products: 6** and **settings_rows: 1**.

Both files are safe to run again. They don't delete anything, and the seed never overwrites rows that already exist.

### 2. Make someone an admin

1. Supabase → **Authentication → Users → Add user → Create new user**. Type their email and a temporary password, tick **Auto Confirm User**, and click **Create user**. (Or, if they already have an account, skip this.)
2. Run this in the **SQL Editor**, with their email:

```sql
insert into public.admins (user_id)
select id from auth.users where email = 'their-email@example.com'
on conflict do nothing;
```

3. Give them the temporary password. They can change it with **Forgot your password?** on the sign-in page.

To remove an admin (they can still sign in, but see "You don't have access"):

```sql
delete from public.admins
where user_id = (select id from auth.users where email = 'their-email@example.com');
```

To see who is an admin:

```sql
select u.email from public.admins a join auth.users u on u.id = a.user_id;
```

Admins can only be added or removed here in the SQL Editor. Nobody can do it from the website, not even another admin.

### 3. Let the password reset link come back to the dashboard (once)

Supabase only sends reset links to addresses on its allowed list. Without this step, the link in the email opens the wrong page.

1. Supabase → **Authentication → URL Configuration**.
2. **Site URL:** `https://curvanaco.netlify.app`
3. **Redirect URLs** → **Add URL**, add both:
   - `https://curvanaco.netlify.app/admin/`
   - `http://127.0.0.1:5500/admin/` (for trying it with Live Server)
4. Click **Save**.

Optional: under **Authentication → Emails → Templates → Reset Password** you can change the email's wording, for example to mention Curvana & Co. Keep the `{{ .ConfirmationURL }}` link in it. Supabase's built-in email service only sends a few emails per hour. That's enough for a couple of admins. A later step (customer accounts) will need a proper email service.

### 4. Check Row Level Security is on for every table

Run this in the SQL Editor:

```sql
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
order by tablename;
```

Every row must say `rowsecurity = true`: `admins`, `order_admin_notes`, `orders`, `products`, `profiles`, `site_settings` and `wishlists`. **Advisors → Security Advisor** should show no "RLS disabled" errors.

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
| Storage `product-photos` | view photos by link | view photos by link | list, upload, replace, delete (images only, 5 MB each) |

The admin dashboard relies on these rules. It never has more power than the signed-in person: a non-admin who signs in gets "You don't have access", and even if they bypassed the page with their own code, the database would refuse every change. The dashboard also checks that each save really changed a row, and only saves a product or the settings if nobody else changed them since they were opened.

Orders: the customer's browser only sends the product, size and quantity. The database looks up the name, colour and price itself, works out the total, and gives the order a number (CUR-0001, CUR-0002 …). A customer can't change a price or a status. Nobody can delete orders from the website; cancel them instead.

Each order can have two kinds of notes:

- **Message to customer** (`customer_message` on the order): optional, for example "Ships on Monday". The customer sees it on their order. Only admins can write it.
- **Private note** (in the separate `order_admin_notes` table): for admins only, for example "Paid by bank transfer". Customers can never see it.

### Upgrading supabase-js

In `index.html`, `product.html` and `admin/index.html`, change the version number in the jsDelivr address **and** the `integrity` value. To get the new integrity value, open `https://www.srihash.org/` and paste the new address. If only the version changes, the browser blocks the file: the shop shows "Connection problem" and the dashboard "The dashboard couldn't load".

---

## Files

| File | What it is |
|---|---|
| `admin/index.html`, `admin/admin.js`, `admin/admin.css` | The admin dashboard at `/admin` (sign in, products, photos, site settings, backup) |
| `js/supabase-config.js` | Supabase project address and **publishable** key, used by the shop and the dashboard |
| `supabase/01_schema.sql`, `supabase/02_seed.sql` | The database tables, security rules and starting data (see "Supabase setup") |
| `index.html` | Home page: hero, shop by category, featured carousel, plus-size, the shop (tabs), why us, how to order, delivery, questions + size guide, our story, Instagram, final WhatsApp section |
| `product.html` | The product page. One page shows any product, using the link `product.html?id=...` |
| `app.js` | Shop code: loads the products and settings from Supabase, then builds the categories, carousel, shop tabs and product pages. Also shows the loading shapes and the "Connection problem" message |
| `css/` | Design: `tokens.css` (colours, type, spacing), `base.css`, `components.css`, `home.css`, `product.css`. The dashboard uses the same files |
| `assets/fonts/` | Questrial font and its licence (`OFL.txt`, keep it with the font) |
| `images/` | Starter photos. See `images/PHOTO-NAMES.txt` |
| `images/stock/` | Pexels stock photos used only as home page mood pictures, with `CREDITS.md` |
| `netlify.toml` | Netlify settings: no build step, publish the top folder |
| `_headers` | Netlify headers for `/admin`: keep it out of Google, don't allow it inside other websites' frames, always load the latest version |
| `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png` | The "C" icon in the browser tab |
| `og-image.png` | Picture shown when the link is shared on WhatsApp or Instagram |

**Design system.** `css/tokens.css` holds every colour, font size, space and motion value. The other stylesheets only use those tokens. The font is Century Gothic where the visitor has it, otherwise Questrial. The header and footer are the same on `index.html` and `product.html`: if you change one, change both.

## Website address

The site address is `curvanaco.netlify.app`. It appears in `index.html` and `product.html`, and in Supabase under **Authentication → URL Configuration**. If you ever change the site name on Netlify, replace every `curvanaco.netlify.app` in those places. If you skip this, links shared on WhatsApp or Instagram won't show the preview picture, and password reset links won't work.

## Link preview picture

`og-image.png` is a plain picture with the brand name. Once you have a good campaign photo, you can replace it with your own picture. Keep the same file name and a size of 1200 × 630 pixels.
