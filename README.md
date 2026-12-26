# Curvana & Co website

A simple website for Curvana & Co. Customers choose a size and tap **Add to bag**, then check out **without an account**: name, mobile number, delivery address, delivery option and how they'd like to pay. The order is saved with a number (CUR-0001 …), and WhatsApp opens with the order message already written, so you confirm it together there. Customers can still tap **Or order on WhatsApp** on any piece instead. See [Cart, checkout and orders](#cart-checkout-and-orders).

**Where the shop data comes from:** the products, the categories and the site settings (WhatsApp number, delivery details, home page photos and "Our story", size guide) live in a **Supabase database**. The website reads them every time someone opens a page. You change them in the **admin dashboard** at **https://curvanaco.lk/admin**.

The website's address is **https://curvanaco.lk**, hosted on **Cloudflare**. The email address is **hello@curvanaco.lk** (it arrives in curvana.co@gmail.com).

Customers can save pieces to a **wishlist** with the heart on each piece. **Customer accounts** (sign in, My account, a wishlist on every device) are built but switched **off** until the website can send emails to customers. Shopping and ordering on WhatsApp never need an account.

- [The admin dashboard (for the person who runs the shop)](#the-admin-dashboard)
- [The home page and categories](#the-home-page-and-categories)
- [Cart, checkout and orders](#cart-checkout-and-orders)
- [Sales and promo codes](#sales-and-promo-codes)
- [Gift cards](#gift-cards)
- [Customer accounts and wishlists](#customer-accounts-and-wishlists)
- [Emails and phone notifications: setting it up](#emails-and-phone-notifications-setting-it-up)
- [Publishing the website (Cloudflare)](#publishing-the-website-cloudflare)
- [Moving from Netlify to Cloudflare (once)](#moving-from-netlify-to-cloudflare-once)
- [Supabase setup (for Pawan)](#supabase-setup)
- [Files](#files)

---

## The admin dashboard

*You don't need to know anything about code. It works on a computer or a phone.*

### Signing in

1. Open **https://curvanaco.lk/admin**.
2. Type your email and password and click **Sign in**.
3. The **Overview** page opens first (see [Overview](#overview)).

**Moving around.** On a computer, a black menu on the left lists every page: **Overview**, **Orders** (with a small number: the orders that need you, see below), **Customers**, **Reports**, **Products**, **Categories**, **Discounts**, **Visitors**, **Newsletter**, **Site photos & home page**, **Settings** and **Backup**. At the bottom are **View site** (opens the shop in a new tab), your email with **Owner** or **Staff** under it, and **Sign out**. On a phone or tablet, tap **☰** at the top left to slide the menu in. The ☰ shows the same number. Tap a page, **✕**, the dim area beside the menu, or press **Esc**, to close it. Tables (orders, sizes, measurements) turn into stacked cards on phones, so nothing needs scrolling sideways.

**Keyboard:** Tab moves through everything and shows a clear outline on what's selected. Opening a page with Enter puts you on its heading. While the phone menu is open, the keyboard stays inside it, and Esc closes it and takes you back to ☰.

**Money** shows as **LKR** everywhere in the dashboard (for example LKR 7,290). Price boxes also accept "Rs." or "LKR" typed in front of the number.

The dashboard and the shop share one sign-in. Once you're signed in to either, the other knows you too: on the shop, the menu under your name has an **Admin dashboard** link (while customer accounts are switched on). Signing out of one signs you out of both. (After this update, admins need to sign in once more.)

There's no "sign up" on this page. There are two kinds of dashboard user:

- **Owners** see and change everything. Pawan makes someone an owner in Supabase (see [Make someone an owner (admin)](#2-make-someone-an-owner-admin)).
- **Staff** (after `17_team_and_activity.sql`) see and update **orders**, **customers** and **stock** only. Their menu has just **Overview**, **Orders**, **Customers** and **Products**, and on Products they can only change sizes and stock counts. They can't see Settings, Discounts, cost prices or profit, the Newsletter, Visitors, Reports, Backup, the team or the activity log. This isn't only the menu: the database itself refuses staff everything else, even if someone tries with their own code. Owners add and remove staff in **Settings → Team** (see [Team](#team-owners-and-staff)).

If you sign in with an account that's neither, you'll see **"You don't have access"**.

To sign out, click **Sign out** at the bottom of the menu. On a shared computer, always sign out when you've finished.

### Forgot your password?

1. On the sign-in page, click **Forgot your password?**
2. Type your email and click **Send the link**.
3. Open the email from Supabase and click the link. It works once, for 1 hour. If you can't find it, check your spam folder.
4. The dashboard opens and asks you to **choose a new password**. Type it twice and click **Save new password**. You're now signed in.

If the page says the link has expired, ask for a new one. Only a few reset emails can be sent per hour, so wait a little before trying again.

Pawan can also set a new password for you: Supabase → **Authentication → Users** → click the person → **Send password recovery**.

### Overview

The first page after signing in: the shop today, at a glance. All days and times are **Sri Lanka time**. Anything that can't load shows **—** instead of a number.

- **Greeting and date** ("Good morning", "Wednesday 23 December 2026").
- **Quick buttons:** **Add product**, **View orders**, **View site**, and **Sound on / Sound off** for the new-order chime (see below).
- **One search box** for everything: type an order number (CUR-0015), a customer's name, a phone number (typed any way: 0771234567, 077 123 4567, +94…) or a product name. Results come grouped into **Orders**, **Products** and **Customers**. Click one to open it (a customer opens their page in [Customers](#customers)). Esc clears the box.
- **Four numbers:**
  - **New orders today**, and how many of them still await payment.
  - **Sales today** in LKR, with the change against yesterday (for example −15% vs yesterday) and the total for this month. Cancelled orders never count as sales. After `16_product_tools.sql`, also the **profit today and this month** (see [Cost price and profit](#cost-price-and-profit)). Orders with a piece that has no cost price are left out, and the line says how many.
  - **Visitors today** (from the [Visitors](#visitors) page), and how many visits became orders (today's orders ÷ today's visits). It shows — until Visitors is set up.
  - **Low stock:** how many colour + size options have **2 or fewer** left (and how many are sold out). Only sizes whose stock you count are included (see [Stock counts](#stock-counts)), plus sizes switched off as sold out.
- **Sales, last 7 days:** one bar per day, today in black, with the amount on top. **Show as table** lists the days with the number of orders and the sales.
- **Order pipeline:** how many orders are at each step. Click one to open Orders showing just those.
  - **Awaiting payment:** not paid yet (bank transfer or "agree on WhatsApp"), not shipped, not cancelled.
  - **To pack:** paid, or **cash on delivery** (they pay the courier, so you can pack it straight away), and not shipped yet.
  - **Shipped**, and **Done** (delivered).
- **Recent orders:** the last 5, with a coloured label (Awaiting payment = soft amber, Pay on delivery = soft amber, Paid = soft green, Shipped = stone, Delivered = dark, Cancelled = soft red) and a **WhatsApp** button. It opens a chat with the customer with a message ready for that step, for example *"Hi Hiruni, your Curvana & Co order CUR-0015 is on its way!"*. You can still change the message before sending. Change the wording in **Settings → WhatsApp messages**.
- **To do:** made by itself from the orders and stock: payment slips customers uploaded (after 15), payments to check, orders to pack, and sizes to restock (sold out first). Each line opens the right order or product.
- **Waiting for restock** (after 16): the sizes customers asked about with **Notify me**, most-wanted first, for example *"The Arden Dress · 3XL — 2 waiting"*. Click one to open the product; **Export CSV** downloads the whole list (see [Notify me when back in stock](#notify-me-when-back-in-stock)).
- **Inventory alerts:** the 5 sizes with the fewest left, with a photo and a label: **Sold out** (soft red), **1 left** (soft amber), **2 left** (soft green). Click one to open the product.
- **Best sellers:** the pieces sold most in the last 30 days (by number of pieces, cancelled orders left out).
- **Top customers:** the customers with the most orders (by WhatsApp number, or email or name if there's no number). Click one to open their page in [Customers](#customers).

**New orders while the dashboard is open.** Every minute the dashboard checks for new orders. When one arrives, a black bar appears at the top: **"New order CUR-0015 from Hiruni · LKR 7,290"**. Click **Open CUR-0015** to see it, or **✕** to close the bar. A soft two-note chime plays and the number on **Orders** goes up. **Sound off** (on the Overview) silences the chime. The choice is remembered on that computer or phone only. Browsers only allow sounds after you've clicked or pressed a key on the page once, so if you open the dashboard and don't touch it, the bar still shows but the chime may not play. Orders you add yourself in the dashboard don't trigger it.

### Customers

**Customers** (in the menu, under Orders) lists everyone who has ordered, and everyone with a customer account even before their first order. The list is made in the dashboard from the orders and the accounts, so there's nothing to set up and nothing to keep up to date. Only admins can see it: orders and accounts can only be read by admins (the same rules as before, nothing new is opened to anyone).

- **One line per person.** Orders with the same mobile number (typed any way: 0771234567, 077 123 4567, +94…), the same email or the same account count as one customer. Each line shows the name, mobile, email, city, an **Account** label if they have one, the **number of orders**, the **total spent** and the **last order date**.
- **Cancelled orders are never counted** in the orders or the total spent. The line says "+1 cancelled" so you know.
- **Search** by name, phone (any way it's typed), email or city. **Sort by** last order (newest first), total spent, number of orders, or name A–Z.
- **Open** shows the customer's page: the number of orders, total spent, average order and last order; their mobile (tap to call), email and address from their latest order; a **WhatsApp** button that opens a chat starting *"Hello Hiruni, this is Curvana & Co."*; and **all their orders**, newest first. Cancelled ones are shown faded and marked "Not counted". Click an order number to open it in Orders. **All customers** goes back to the list.
- **Export CSV** downloads the list as it is shown (search and sort included): name, phone, email, city, orders, cancelled orders, total spent, average order, first and last order dates, and whether they have an account. It has customers' personal details: keep it private.
- It uses the newest 1,000 orders (the same as the Orders page); the line above the list says so if you ever have more.

### Reports

**Reports** (in the menu, under Customers) shows how the shop did over a period. Choose the **Period**: **This month**, **Last month**, **Last 3 months** (this month and the two before it), or **Custom dates** (pick **From** and **To**, both days included, then **Show**). All dates are Sri Lanka dates. **Cancelled orders are never counted.**

At the top:

- **Sales:** what customers paid, the order totals (after sale prices and promo codes, including delivery). If some orders still have their total "to be confirmed", their pieces are counted for now and the line says how many.
- **Orders**, and the **average order** (sales ÷ orders).
- **Discounts given:** the promo code discounts, and how many orders used a code.
- **Delivery charges** customers paid.
- **Profit**, from the cost prices (after `16_product_tools.sql`, see [Cost price and profit](#cost-price-and-profit)), with the % of sales. Orders with a piece that has no cost price are left out, and the line says how many.
- **Gift cards bought** (after `23_gift_cards.sql`): shown on its own, **not** in the sales. A gift card counts as a sale when it's used, or the same money would be counted twice.
- **Download the summary (CSV)** saves these numbers.

Then the charts, each with **Show as table** (the exact numbers; **Show as chart** goes back) and **CSV** (downloads that part). Point at a bar to see its exact amount.

- **Sales by day** (or **by week** for periods longer than about two months).
- **Sales by day of the week:** which days customers order most.
- **Sales by category:** pieces and sales for each category, and its share. These use the pieces' prices × how many (before promo codes, without delivery), so they add up to a little more than the sales at the top.
- **Promo code usage:** each code, how many orders used it, the discount it gave (or "free delivery") and those orders' sales.
- **Best sellers** and **Worst sellers:** the pieces sold most, and the pieces on the shop now that sold least (including any that sold none). Each list shows up to 10, and never more than half the shop, so a small shop's two lists don't show the same pieces.

The CSV files are named with the part and the dates, for example `curvana-report-cat-2026-12-01-to-2026-12-23.csv`, and open in Excel or Google Sheets. They have no customer details.

### Finding a product

The **Products** tab lists every product, including hidden ones, in the order customers see them. Each line shows the main photo, name, category, its colours (with their swatches), price, product code, a **NEW** label if it has one, and the sizes. A crossed-out size is sold out in every colour. After `16_product_tools.sql` a line can also show:

- **Scheduled · Sat 7 pm**: a launch time is set (see [Scheduling a launch](#scheduling-a-launch)). Customers can't see it yet.
- **3 waiting for restock**: customers asked to be told when a sold-out size is back.
- **Cost LKR 2,500 · Profit LKR 4,390 each · 63.7% margin** (only admins see this), or *No cost price yet*. During a sale, the profit uses the sale price. A loss shows in red.

- **Search:** type part of a name, colour or product code.
- **Category:** show only Dresses, Shirts, Tops or Co-ords.

### Adding a product with photos

1. Click **Add product**.
2. **1 · Basic info**
   - **Product name**, for example *The Wrap Midi*. Required.
   - **Category** and **Price (LKR)**. Type numbers only, for example *4950*. Leave the price empty to show "Price on request". All colours of a product have the same price.
   - **Description**: 1–3 sentences. If it's empty, the product page leaves it out.
   - **On the shop**: leave this **off** while you're still adding photos and details. Customers can't see the product until you switch it on.
   - **Show a "NEW" label**: for new arrivals.
   - **Web address**: filled in for you from the name while you type it (small letters, words joined with `-`, "The" at the start and "(copy)" left out), for example *The Verona Golden Brown Co-ord Set* → `verona-golden-brown-co-ord-set`. The line under it shows the link: **curvanaco.lk/product/verona-golden-brown-co-ord-set**. If another product has (or had) the same address, `-2`, `-3` … is added. You can change it; once you've typed in it yourself, it stops following the name. Changing it later is fine: the old address keeps working and sends people on to the new one (after `13_clean_product_urls.sql` is run). An address another product used before can't be used again, so links to that product never open the wrong piece. **Duplicate** gives the copy a clean address from the name too (no `-copy`), and it follows the name until you change one or the other.
3. **2 · Colours, photos & sizes**: one box per colour. A new product starts with one.
   - **Colour name**, for example *Olive*. Required, and each colour of a product needs a different name.
   - **Swatch**: the colour customers tap. It's filled in from the name for common colours (black, ivory, olive, wine, navy …). To match the fabric exactly, click the coloured square and pick, or type a code like `#6B6B3A`. Empty shows a plain ring.
   - **Photos**: click **Choose photos** (or drag photos onto the box) and pick one or several (up to 20 per colour). Photos straight from a phone are fine. Each one is made smaller before it's uploaded: at most 2000 pixels on the long side, as WebP at quality 0.88 (JPEG in Safari, which can't make WebP), usually 100–300 KB and kept under about 400 KB. An 800-pixel-wide copy is uploaded with it for the product cards, so high-DPI screens (125 %, 150 %, phones) get a photo close to the size they show and cards stay crisp; the product page uses the big one. Upload the **original** photo from the camera or the photographer, not one saved from the website or WhatsApp, which has already lost detail. Photos uploaded before December 2026 have no card copy (cards use the big one); to give them one, upload the original again and delete the old one. The **first** photo is the **main photo**; use the **‹ ›** arrows to change the order. In **What's in the photo?**, write a few words, for example *"The Wrap Midi in olive, back view"*: it helps blind visitors and Google. **Delete** takes a photo out; the file is only deleted for good when you save.
   - **Sizes**: one switch per size, for this colour. Switch a size **off** when it sells out in this colour. It then shows crossed out when customers pick this colour. All sizes off shows this colour as sold out. **How many** counts stock (see [Stock counts](#stock-counts)).
   - **Add another colour** adds a box (up to 12). The **first colour is the main one**: its first photo is shown on the shop page. Use **▲ ▼** on a box to change the order, and **Remove** to take a colour out (it's only final when you save; **Cancel** puts it back).
4. **3 · Measurements**: one line per measurement, for example *Bust*, with the inches for each size. Measure the clothing, not the body. They're the same for every colour. **Add measurement** adds a line, **✕** removes one.
5. **4 · Details & care**: **Product code** (your own reference, for example *CV-1042*: shown on the product page as the last line of the spec list, in the bag and in orders), **Fit** (pick a suggestion like *Relaxed fit* or type your own), **Occasion** (for example *Smart casual / Work wear*; appears after `12_product_details.sql` is run), **Fabric** and **Wash & care**. Occasion, fabric, fit, wash & care, the model details and the product code are the spec list under the buttons on the product page and in the quick view. **5 · Model details**: the model's height and the size they wear. All optional: empty ones are left off the website.
6. Click **Save** at the bottom. A message at the top of the screen says whether it worked.
7. When it's ready, switch **On the shop** on (here, or in the product list) and save. Customers see it the next time they open the website. There's nothing else to publish.

New products go to the end of the shop.

### Changing a product

- **Edit:** click the product's name or **Edit**, change things, then click **Save**. **Cancel** throws your changes away.
- **A size has sold out:** open the product and, in the colour's box under **2 · Colours, photos & sizes**, switch that size off, then save.
- **A new colour of an existing style:** open the product, click **Add another colour**, fill in its name, photos and sizes, and save. Customers then pick the colour on the same product page.
- **Renaming a colour** is fine: bags, wishlists and links that point to it keep working.
- **Put a piece on sale:** under **1 · Basic info → Sale**, type the **Sale price** (lower than the price). Optionally choose a **First day** and **Last day** (Sri Lanka dates, both days included); leave them empty to start now and run until you remove it. The line under the boxes says what customers will see, for example "On sale now: LKR 5,890 instead of LKR 6,890 (−15%)". To end a sale, clear the sale price and save. The product list shows **Sale −15%**, **Sale from 10 Jan 2027** or **Sale ended**. (Appears after 07 is run, see [Sales and promo codes](#sales-and-promo-codes).)
- **Hide or show a product:** use the **On the shop** switch in the list. It saves straight away.
- **Change the shop order:** hold the **⋮⋮ handle** beside a product and drag it up or down (with a mouse, or a finger on a phone or tablet). Let go and the new order saves straight away; press **Esc** while dragging to put it back. With the keyboard, use the **▲ ▼** arrows instead; each click saves straight away. (The handle and arrows are hidden while you're searching or filtering; clear the search box and the category to see them.) This order is **Featured** on the shop: the order customers see first, before they pick another **Sort** (Newest, Price low to high, Price high to low). **Categories** has the same handle and arrows.
- **Duplicate:** makes a hidden copy, called "… (copy)", with the same details, sale price, colours and copies of all their photos. The copy starts with an empty product code and no stock counts. Handy for a similar style. (For the same style in another colour, use **Add another colour** instead.)
- **Delete:** asks you to confirm, then removes the product and its uploaded photos for good. If you might sell it again, switch **On the shop** off instead.

### Related products ("You may also like")

*Picking them needs `22_banners_related.sql` (see [Banners and related products: run 22_banners_related.sql](#banners-and-related-products-run-22_banners_relatedsql)).*

Every product page, and the bag, shows up to 4 other pieces under **You may also like**. You don't have to do anything: the website picks the same category first, then the closest price, then other categories by closest price. Hidden, scheduled and sold-out pieces are never shown, and under the bag neither is anything already in the bag.

To choose them yourself, open a product → **6 · Related products** → pick a piece in the list → **Add**, and **Save**. Your picks come first, in your order (use the arrows). You can pick up to 8: the first 4 that are on the shop and in stock show, and the others are spares. If you pick fewer than 4, the website fills the rest. In a bag with several pieces, the first pick of each comes first, then the second of each.

### Scheduling a launch

*Needs `16_product_tools.sql` (see [Product tools: run 16_product_tools.sql](#product-tools-run-16_product_toolssql)).*

1. Open the product. Under **1 · Basic info**, switch **On the shop** on.
2. In **Publish at**, choose the day and time, in **Sri Lanka time**.
3. Save. The line under the box says, for example, *"Scheduled: it appears on the shop on Saturday 26 December 2026 at 7 pm."*

Until then the piece is hidden everywhere, as if it were switched off: the shop, search, the home page, the sitemap Google reads, and its own link (people get "This piece isn't available"). It can't be ordered. At that time it appears by itself; you don't need to be online. (Pages the website keeps for speed catch up within a few minutes.) To launch it straight away, click **No launch time** and save. If **On the shop** is off, the launch time does nothing, and the editor warns you.

### Cost price and profit

*Needs `16_product_tools.sql`.* Under **1 · Basic info**, type the **Cost price (LKR)**: what one piece costs you. The line beside it shows the profit on each piece and the margin (profit ÷ selling price), for example *"Profit LKR 4,390 on each piece · 63.7% margin"*. Leave it empty if you don't know it.

**Only admins can see cost prices.** They're kept in their own private table, never in the product details the website reads, so visitors and customers can't see them, even with technical tricks.

When an order is placed, the database **remembers each piece's cost price at that moment**, so changing a cost price later never changes the profit on old orders. Profit shows:

- **On each order** (Orders → open one), under the total: *Cost of the pieces* and *Profit (only admins see this)*. Profit = the pieces' prices − the promo discount − their cost price when ordered. Delivery isn't counted (it pays the courier).
- **In the order list:** under each order's total, and above the list for all the orders shown (or the ones you searched for or filtered).
- **On the Overview:** today and this month, in **Sales today**.

Orders placed before a piece had a cost price use today's cost price, marked **≈** (an estimate). If a piece has no cost price at all, that order shows "cost price missing" and is left out of the totals. Cancelled orders never count. **Duplicate** copies the cost price too.

### Notify me when back in stock

*Needs `16_product_tools.sql`.* When a size is sold out in the colour a customer is looking at, a small **"Size sold out? Notify me when it's back"** link appears under the sizes on the product page and in the quick view. It opens a little form: the size (only the sold-out ones), their email, and **Notify me**. They see *"Thank you! We'll email you when size 3XL is back."*

It has the same protection as the newsletter: the address must look real, a hidden box catches robots, and there's a limit of 5 tries per internet connection in 10 minutes (300 in total). Each person is kept once per product, colour and size.

**Only admins can see the list.** You'll find it:

- on the product: **"2 people are waiting for 3XL (Black)"** at the top of **2 · Colours, photos & sizes**, with **Export CSV** for that product;
- on the **Overview**, in **Waiting for restock**, with **Export CSV** for everything.

The CSV has the date asked, product, product code, colour, size, email, the date emailed, and the product's link. It holds customers' email addresses, so keep it private.

**The back-in-stock email (after `18_notifications.sql` and the email setup, see [Emails and phone notifications](#emails-and-phone-notifications-setting-it-up)).** When a size someone is waiting for is in stock again, the website emails them **by itself**:

- It happens as soon as the product is saved with that size in stock (switched on, or a count above 0), from the product page or a staff member's **Stock** page. For a scheduled launch, within the hour after it goes live. If an email fails, it's tried again within the hour.
- Everyone waiting for that product, colour and size gets **one** email (two sizes of the same piece = one email): the photo, the price and a **See it on the shop** button that opens the piece in that colour.
- Each person is then marked as emailed, so the "people waiting" counts go down, and the CSV shows when they were emailed. Nobody is emailed twice for the same request. If they ask again later, they're on the list again.
- Every email has an **Unsubscribe** link at the bottom (and the "Unsubscribe" button email apps like Gmail show at the top). See [Unsubscribe](#unsubscribe-customers).

Until the email setup is done, nothing is sent, and you can email or message the people on the list yourself.

If you try to leave a page with unsaved changes (back to the list, another website, closing the tab, signing out), the dashboard asks first.

### Site settings

The **Site settings** tab has:

- **Customer accounts:** the on/off switch for Sign in and My account on the website. Leave it off for now: see [Customer accounts and wishlists](#customer-accounts-and-wishlists). The dashboard asks you to confirm before it's turned on or off.
- **Contact:** the WhatsApp number (type it the usual way, for example *070 369 9555*; every WhatsApp button uses it), email address (**hello@curvanaco.lk**) and Instagram username. The email typed here replaces the one written in the pages, so keep it as hello@curvanaco.lk. **Business address** *(after 21)*: shown in the footer of every page and on the Terms and Returns pages, under the registered name CURVANA AND CO. Empty: no address is shown.
- **Delivery & exchanges:** delivery time, delivery charge and exchange policy. They show under **Delivery & exchanges** on the size guide page (the footer's **Delivery** link) on every product page, and in the quick view (**Choose options** on the shop). The exchange policy is also on the **Returns** page (`returns.html`), so you only change it here; the refund rules around it are written in that file.
  The **Exchange policy** keeps the way you type it:
  - Press Enter once for a new line, or leave an empty line for a new paragraph.
  - A line starting with a number and a full stop (`1. EXCHANGE ELIGIBILITY`) becomes a small heading in capitals, with space above it.
  - A line starting with `- ` (a dash and a space) becomes a bullet point.
  - `**48 hours**` (two stars on each side) makes those words **bold**.
  - A line with only `---` draws a thin line across.

  Anything else shows exactly as typed, as plain text.
- **Checkout:** the delivery options customers choose from at checkout, the ways to pay, and your bank details. See [Checkout settings](#checkout-settings).
- **Colour note:** the small note under every product's details, starting with "Please note: colours may look slightly different from the photos because of lighting and screen settings." The same on every product; empty it to hide it. (Appears after 11 is run; until then every product shows that sentence.)
- **Product page ticks:** up to three short lines with a thin ✓, under the colour note on every product page. They start as "Islandwide delivery across Sri Lanka" and "Easy ordering and quick replies on WhatsApp". Empty a box to leave that line out; all empty hides them. (Appears after 12 is run; until then every product shows those two lines.)
- **Shop wording** *(after 20)*:
  - **Tagline:** the short line about the shop, "Elegant plus-size fashion" to start with. It's in the home page's title and link preview, and at the top of every email. Empty: the standard line.
  - **Size range text:** how the website writes the size range, in the footer ("Sizes S–4XL"), the home page headline, page titles and descriptions, link previews, the size guide, Google's details and emails. Leave it empty and it's written by itself from the first and last size that are on in **Settings → Sizes** (now **L–4XL**; it becomes **S–4XL** if you switch S on). Type your own only to override it, e.g. "S to 4XL". In **Our story** and hero headlines, write `{sizes}` where the range should go; a "L–4XL" already written there is also replaced by itself.
- **Koko instalments:** off at first. When it's on, every product card shows "or 3 × LKR … with Koko" under the price (the price divided by 3). Only switch it on once Koko is set up for the shop. (Appears after 06 is run.)
- **WhatsApp messages:** the ready-made messages behind the **WhatsApp** buttons on the Overview's recent orders, and the **Send "…" message** button on each order. There's one for each step: **Awaiting payment**, **Pay on delivery (cash on delivery)**, **Paid**, **Shipped**, **Delivered** and **Cancelled**. In the text, `{name}` becomes the customer's first name, `{order}` the order number (CUR-0015), `{total}` the total (LKR 7,290) and `{tracking}` the courier lines (see [Orders](#orders); the Shipped message gets them even without `{tracking}`). Empty a box to go back to the standard wording. At most 600 characters each. These words are stored with the other site settings, which the website can read, so never put private details in them. (Appears after `14_whatsapp_templates.sql` is run: see [WhatsApp messages: run 14_whatsapp_templates.sql](#whatsapp-messages-run-14_whatsapp_templatessql). Until then the standard wording is used.)
- **Size guide:** the table on the size guide page. One row for each size in **Settings → Sizes**; sizes that are off are marked **Hidden on shop** and never show on the website. (After 20, the UK size is set in **Settings → Sizes** and shows here greyed; before 20, it's typed here.)
  - **UK size:** just the number, for example *14*; the website adds "UK". It starts as L = 12, XL = 14, 2XL = 16, 3XL = 18, 4XL = 20 (these show on the website until you save something else). The UK size also shows on the size buttons of every product page and quick view: "XL (UK 14)" where all five buttons fit on one line, or "XL" with a small "UK 14" under it where they don't (phones, and the narrow column next to the photos). Empty it and save to show just "XL" (and "—" in the table).
  - **Bust, waist and hip:** body measurements **in inches**, a number or a range, for example *42–44* (typing *42-44* or *42 to 44* is fine; it's saved as 42–44). Empty boxes show "—".

  Visitors can switch the table between **Inches** and **cm** with the buttons above it. The cm are worked out from the inches (× 2.54, rounded to a whole cm), so you only type inches; their choice is remembered on their device. On phones the five columns always fit the screen (no sideways scrolling). No SQL file is needed for this: the size guide was already saved in `site_settings.size_guide`, and the UK size is one more value in it.

Click **Save settings** at the bottom. **Undo changes** puts everything back to how it was last saved.

The home page photos and "Our story" are in their own tab now: see [Site photos & home page](#site-photos--home-page).

### Sizes

*After `20_sizes.sql`. Owners only.* **Settings → Sizes** is the shop's size range. It starts with **L, XL, 2XL, 3XL, 4XL** switched **on** (UK 12–20, taken from your size guide) and **XS, S, M** switched **off** (UK sizes empty), ready for later. For each size:

- **Order:** the **▲ ▼** arrows move it up or down. Size buttons, the size guide, the product editor and stock pages all follow this order.
- **UK size:** just the number, e.g. *8*; the website adds "UK". Shown on the size buttons and in the size guide.
- **On the shop:** the switch. A size that's **off (Hidden)** never appears anywhere on the website: not on product pages, quick view, the sticky Add to bag bar, "Notify me", the size guide, search results, the bag (a bag that has it says it's sold out) or Google's details, and it **can't be ordered**: the database refuses it, even if someone tries without the website. In the dashboard it stays, hatched and marked **Hidden on shop**, so you (or staff) can fill in its stock on the products before switching it on.
- **Used by:** how many products and orders use it.

**To add a bigger or smaller size** (e.g. 5XL): type it under **Add a size** (capital letters and numbers, up to 6) with its UK size, **Add**, then **Save sizes**. It starts hidden and goes at the end of the list. Fill in its stock on each product, then switch it on and save. Switch at least one size on: the page won't save otherwise. Hiding a size that products have asks you first.

**Deleting:** only a size nothing uses (no product, order, bag or "Notify me" request) has a **Delete** button. A size in use says **In use: switch it off instead**, and the database refuses to delete or rename it, even from Supabase's SQL Editor, so old orders always keep their size.

When the sizes change, the size range text (footer, titles, link previews, emails) follows by itself, unless you typed your own in **Site settings → Shop wording**. Customers see the change the next time they open a page (page titles and link previews within 5 minutes). Every change is in the **Activity** log (Settings: size added, switched on or off, UK size changed, deleted). The shop has no size filter today; the size buttons, the size guide and "Notify me" are where sizes show.

### Notifications (emails and your phone)

*After `18_notifications.sql` and the email setup ([Emails and phone notifications: setting it up](#emails-and-phone-notifications-setting-it-up)). Owners only: staff never see this page or get these.* **Settings → Notifications** has three boxes.

**Setup** shows what's ready in Supabase: **Emails (Brevo)**, **Unsubscribe links**, **Phone notifications**, and (optional) **Visitors in the morning email**. Anything not ready names the secret that's missing (names only, never the values).

**What's sent:**

- **Send my emails to:** leave it empty to use every owner's login email, or type one address (for example hello@curvanaco.lk).
- **Morning summary at 8:00** (Sri Lanka time): an email about **yesterday** (midnight to midnight): how many orders and their total (cancelled ones left out, and counted separately), visitors (from Cloudflare, if set up), orders **awaiting payment** (not paid, not cash on delivery, not shipped or cancelled, with how many days they've waited), and **low stock** (sizes with 2 or fewer left, and sold-out counted sizes). Each order is listed with its time. If it fails at 8:00 (for example Brevo is down), it's tried again every hour until noon.
- **Email me each new order:** the moment an order is saved (on the website, or added by hand): the order number, total, pieces, customer's name, phone, email, address, payment method and note, with **Open CUR-0015 in the dashboard**.
- **Notify my phones about each new order:** a notification on every phone or computer where you turned them on (below): *"New order CUR-0015 · LKR 7,290 · Nimali · 2 pieces"*. Tap it to open that order.
- **Back-in-stock emails to customers:** see [Notify me when back in stock](#notify-me-when-back-in-stock).

Click **Save**. **Send a test email** sends one to the address above straight away (check the spam folder the first time, and mark it "Not spam").

**Notifications on this device:** **Turn on notifications**, then allow them when the browser asks. Do this on each phone or computer you want them on, signed in to the dashboard.

- **Android:** in Chrome. That's all.
- **iPhone or iPad** (iOS 16.4 or newer): notifications work only from the Home Screen. In Safari open `curvanaco.lk/admin`, tap **Share → Add to Home Screen**, open the dashboard from the new **Curvana admin** icon, sign in, then **Settings → Notifications → Turn on notifications**.
- **Computers:** Chrome, Edge, Firefox or Safari (the browser must be open, or running in the background, to show them).

Then **Send a test notification**. **Turn off** stops them on that device. The list shows every device of yours with notifications on, with **Remove** for the ones you no longer use (a phone that was reset or uninstalled the browser is removed by itself).

If the browser says notifications are blocked, allow them for curvanaco.lk in the browser's site settings (the icon next to the address), then reload.

### Unsubscribe (customers)

Every email to a customer ends with *"You're getting this because you asked Curvana & Co to email you at … Unsubscribe from all our emails."* The link opens `curvanaco.lk/unsubscribe`, which asks *"Stop all emails from Curvana & Co to …?"* with an **Unsubscribe** button (nothing happens until they press it, so email apps that check links can't unsubscribe anyone by accident). Email apps' own **Unsubscribe** button (Gmail, Outlook, Apple Mail) works in one tap too.

When someone unsubscribes, their address goes on a private "don't email" list: no back-in-stock emails, their waiting requests are removed, and the newsletter list marks them **unsubscribed**. If they ask for a back-in-stock email again later, that counts as saying yes again. Each link has a code that only the website can make, so nobody can unsubscribe someone else by changing the address in the link. Emails to you (new orders, the morning summary) aren't customer emails and don't have this link; switch those off in **Settings → Notifications**.

### Team (owners and staff)

*After `17_team_and_activity.sql`. Owners only.* **Settings** has tabs at the top: **Site settings**, **Notifications** (after 18), **Team** and **Activity**. **Team** lists everyone with access: their email, **Owner** or **Staff**, since when, and when they last signed in.

**Add staff:** type their email and click **Add staff**.

- If they already have a login with that email (for example a customer account), they're **staff straight away** and sign in at `curvanaco.lk/admin` with their own email and password.
- If not, they're **invited** (the list says *Invited*). Give them a login: Supabase → **Authentication → Users → Add user → Create new user**, type their email and a password, tick **Auto Confirm User**, then send them the password (or let them use **Forgot your password?** on the sign-in page). As soon as the login exists with a confirmed email, they become staff. (An invite only turns into staff once the email is confirmed, so nobody can claim it with an email they don't own. Keep Supabase's "Confirm email" setting on.)
- Up to 30 staff and invites.

**Remove** (or **Cancel invite**) asks you to confirm, then takes their access away at once, even if they're signed in at that moment. Their past changes stay in the activity log.

What staff can do:

| | Staff |
|---|---|
| **Overview** | Yes, without visitors, profit and the restock list. Instead of Visitors today it shows **To pack** (paid or cash on delivery, not shipped yet) |
| **Orders** | Everything: see, change progress and payment, courier details, add an order by hand, private notes, timeline notes, open payment slips (not delete them), invoices, WhatsApp. No profit or cost lines |
| **Customers** | Yes (the list, each customer's page, CSV) |
| **Products** | The list, and a **Stock** page per product: each size's In stock / Sold out switch and **How many**. Nothing else (no names, prices, photos, adding, deleting, ordering or hiding) |
| Reports, Categories, Discounts, Visitors, Newsletter, Site photos & home page, Settings, Backup | No |

Owners are still added and removed only in Supabase's SQL Editor ([Make someone an owner (admin)](#2-make-someone-an-owner-admin)), never from the website.

### Activity log

*After `17_team_and_activity.sql`. Owners only.* **Settings → Activity** shows who did what and when, newest first, grouped by day (Sri Lanka time). The database writes these lines itself whenever something changes, so nothing can be skipped, whoever does it and however:

- **Products:** added, edited (which details, and the old name if it changed), deleted, put on or taken off the shop, moved in the shop order.
- **Prices:** price, sale price and sale dates, for example *"Price of “The Arden Dress”: LKR 6,890 → LKR 7,290"*.
- **Stock:** each size that changed, for example *"Black XL: 3 left → 2 left"*. Stock that comes off by itself when an order is confirmed says *(automatic, from an order)*.
- **Cost prices**, **Orders** (progress, payment, courier and other details, orders added by hand, and deleted test orders with their number, total and customer; not orders customers place), **Settings** (which ones, and sizes: added, switched on or off, UK size changed, deleted), **Discounts** (promo codes added, changed, switched on or off, deleted; gift cards made, changed, switched on or off, balance changes, and each look at a full code), **Categories**, and **Team** (staff added, invited, removed, joined; owners added or removed).

Each line shows the time, a label (Product, Price, Stock, Order …), what changed, and who: their email and **Owner** or **Staff**, or **Automatic** for changes the database made by itself or that were made in Supabase's SQL Editor. Order lines have **Open CUR-0015** to jump to the order.

**Filters:** **Show** (one kind), **Who** (a person, or Automatic), **From** and **To** dates, and **Search** (an order number, product name, email …). It shows the newest 100 lines; **Show older** adds 100 more.

Nobody can change a line, and nobody can delete one from the dashboard or the website, not even an owner. (Only Supabase's SQL Editor can delete lines, for example to remove a person's email on request.)

### Categories

The **Categories** tab lists the categories: **Dresses, Tops, Co-ord sets, Pants, Skirts** to start with. They're used by the home page ("Shop by category"), the shop filters, the menu, the footer and the product form.

- **Add category:** type the name and click **Save category**. It gets its own web address by itself, made from the name (for example `curvanaco.lk/shop/co-ord-sets`), with its own page title and description for Google. It's also added to the list of pages for Google (`/sitemap.xml`) within about 5 minutes. **Nothing else to do**, and no deploy needed. The address never changes, even if you rename the category later.
- **Rename:** click **Edit** and change the name. Every product in it moves with it.
- **Order:** the up and down arrows. The home page shows the **first four** categories that are on the website.
- **On the website:** untick it to hide a category everywhere without deleting it. A hidden category is also left out of the sitemap, and its page tells Google not to list it.
- **Photo:** the big photo under "Shop by category". A tall photo works best (about 4 × 5).
- **Delete:** only possible while no product is in it. Move its products to another category first (open each product → **Category**).

### Discounts (promo codes)

The **Discounts** tab lists your promo codes, newest first. (Before 07 is run it says to run it.) Each line shows what the code takes off, its rules, how many orders used it (cancelled orders are counted separately and don't use up the limit), and whether it's **Working now**, **Switched off**, **Starts …**, **Expired …** or **Fully used**.

- **Add promo code:**
  - **Code:** what customers type, 3–30 letters or numbers (a dash or _ is fine, no spaces), for example WELCOME10. Customers can type it in small or capital letters; it's saved in capitals.
  - **Discount:** **Percent off** (1–100), **Amount off (LKR)**, or **Free delivery**. Percent and amount come off the pieces' total (after sale prices, before delivery), never more than that total.
  - **Minimum order (LKR):** optional. The pieces' total before delivery must be at least this.
  - **First day / Last day:** optional, Sri Lanka dates, both days included.
  - **Usage limit:** optional, how many orders can use it in total.
  - **Once per mobile number:** each mobile number can use it once.
  - **Switched on:** customers can use it. **Private note:** only admins see it, for example "Instagram giveaway".
- **The switch** in the list turns a code on or off straight away.
- **Edit** and **Delete** (it asks first). Orders that used a deleted code keep the code and discount. To stop a code for now, switch it off instead.
- Customers can never see the list of codes: only admins can.

### Discounts → Gift cards

*After `23_gift_cards.sql`. Owners only.* At the top of **Discounts**, choose **Gift cards**.

- **The list** shows each card with only the end of its code (`CURV-••••-MM4X`), what's left on it, who bought it and for whom, its last day, whether it was emailed, and its state: **Working now**, **Expired**, **Fully used**, **Switched off** or **Stopped: order not paid**. The line above says how much money is still to be spent on all cards. **Search** by name, email, order number or the last 4 letters.
- **When someone buys one,** their order is in **Orders** like any other, "Gift card for Nimali". Check the bank account, then set **Payment** to **Paid**: the code is made and the emails go by themselves. There's nothing to pack.
- **The switch** stops a card straight away, and starts it again.
- **Open** a card to see each order that used it, change its **last day**, the recipient or the message, **Show the full code** (each look is in the activity log) or **Email it again**.
- **Make a gift card** makes one by hand, for a giveaway or to say sorry. The full code is shown once, right after saving. With an email address it's also emailed.
- **Selling gift cards** (at the bottom): the on/off switch for the page and its links, and the smallest and largest amount. Cards already sold keep working when it's off.

You can't type a balance: it changes only when an order uses the card or is cancelled. To give someone more, make another card.

### Site photos & home page

The **Site photos & home page** tab has everything on the home page that isn't a product:

- **Hero slides** (up to 6): the full-screen photos at the top, edge to edge, with the logo and menu on top of them. Each has a photo, the button text (for example *Shop dresses*), where the button goes (for example `shop/dresses`, or pick one from the list), an optional headline, and a **focus point** (see below). **Add a slide**, the arrows to reorder, and **Remove**. Wide photos work best (about 2400 × 1400). A slide without a photo shows a dark plain background until you add one. They change every 7 seconds with a slow crossfade, stop while someone points at them, and never move by themselves for visitors who turned animations off.
- **New arrival tile:** the first tile in *Just landed*, the same size as a product photo, with **NEW ARRIVAL** and a **View all** button written over it. Upload a photo and say what's in it, the same way as the other photos. A tall photo works best (about 3 × 4, the piece in the middle); a soft dark layer keeps the writing readable. Without a photo the tile is a plain dark colour, like an empty hero slide. (Needs `08_new_arrival_tile.sql`: until it's run, this part says so and has no upload button.)
- **Category photos:** the same photos as in the Categories tab, all in one place.
- **Our story:** the full-width photo (wide, about 2400 × 1400) and the **Sentence** over it, which lights up word by word as visitors scroll. Put `*stars*` around key words, for example `*curve*` or `*confident*`: they're shown in italics, a little bigger, with a hand-drawn line under them (one or two read best). Up to 300 characters. A star without its pair, or two stars with nothing between them, isn't saved: the box says what to fix. (Needs `10_our_story_text.sql`: until it's run, this part says so and the home page shows the sentence below.)
- **Banners:** messages for a season, a sale or a notice that appear and disappear by themselves. See [Banners](#banners).

**Focus point** (hero slides, the New arrival tile, category photos, the Our story photo and banner photos). The website always fills the space with the photo, so some of it is cut off: the sides on phones, the top and bottom on wide screens. Under each photo, the whole photo is shown with a small round marker: click or drag on the photo (or drag with a finger on a phone or tablet) to put the marker on the part that must always show, such as a face. With the keyboard, Tab to the marker and use the arrow keys (Shift + arrow moves it further). Next to it, previews show the photo cut the way the website cuts it, and they change as the marker moves: **Computer** and **Phone** for the hero slides (1440 × 900 and 390 × 700) and Our story (1440 × 733 and 390 × 544), and one preview for the New arrival tile (3 × 4) and the category photos (4 × 5), which have the same shape everywhere. Save to put it on the website. The marker starts in the middle for a new photo. The category photos have the same marker in the Categories tab (it's one photo). The photo file itself never changes: the focus point is kept with the photo (`fx` and `fy`, 0–100) and the website shows it with `object-position`. Slides saved before the focus point came in keep their old **Keep in view** setting (Top, Middle, Bottom become 50% 0%, 50% 50%, 50% 100%) until the marker is moved. No database change is needed.

Photos are made smaller before they're uploaded (two sizes: one for computers and one for phones). When you replace or remove a photo, the old file is deleted from storage after you save. Until a photo is uploaded, the home page shows a soft beige box in its place, never a stock photo.

Click **Save home page** at the bottom. **Undo changes** puts everything back.

If you change the WhatsApp number or the email address, tell Pawan too: the website keeps a copy of them in each page's HTML (`index.html`, `product.html`, `wishlist.html`, `bag.html`, `checkout.html`, `order.html`, `account.html`, `privacy.html`, `terms.html`, `returns.html`, `404.html`) for when the database can't be reached.

### Banners

*After `22_banners_related.sql`. Owners only.* **Site photos & home page → Banners** (the last section). Prepare Avurudu, Christmas or a sale weeks ahead: each banner shows only between its start and its end.

1. Click **Add a banner** and type the **Text** (up to 140 characters; on a phone the bar fits about 60 on two lines).
2. **Where it shows:** the **top bar** (a thin black bar at the very top of every page), the **home page** (a wide banner right under the hero slides), or **both**.
3. Optional: a **Link** (pick a page from the list or paste a web address; on the home page the banner then gets a **Discover** button) and a **Photo** with its focus point. In the top bar only a thin, darkened strip of the photo shows, so a photo is mostly useful on the home page.
4. **Starts** and **Ends**, in **Sri Lanka time**. Empty start: straight away. Empty end: until you switch it off.
5. Leave **On** switched on, and click **Save home page**.

The label beside each banner says how it stands: **Scheduled**, **On now**, **Ended** or **Off**, with a sentence saying when visitors see it.

- The bar takes turns between up to **3** messages, one every 6 seconds. It waits while someone points at it or uses it with the keyboard. For visitors with "reduce motion" on it doesn't move by itself; the small arrows show the other messages.
- Visitors can close the bar with the **X**. The messages they closed stay closed on that device; a new banner, or a changed text, shows again.
- The home page shows **one** banner: the first in the list that is on. Use the arrows to change the order.
- An ended banner stays in the list, so next year you only change the dates. **Remove** deletes it (with its photo) after you save.
- Changes are in the **Activity log** under Settings. Banners aren't part of the **Backup** files.

### Newsletter

The **Newsletter** tab lists the people who joined **the Curvana list** at the bottom of the shop's pages. (Needs `09_newsletter.sql`: until it's run, the tab says so.)

- **The number at the top** is how many people are on the list now (people marked unsubscribed don't count).
- **Search** by email address or page, and choose **Show**: *Subscribed* (the default), *Unsubscribed* or *Everyone*. Each row shows the address, when they joined and the page they joined on.
- **Unsubscribed:** if someone replies to an email or writes to hello@curvanaco.lk asking to stop, switch it on for them. They're left out of the CSV from then on. Switch it off again if it was a mistake. If they sign up again themselves, they're back on the list. Addresses can't be deleted or changed from the dashboard; to delete one completely (if someone asks), ask Pawan to do it in Supabase.
- **Download CSV:** everyone who's subscribed now (email, date joined, page), to import into an email service. Keep it private.
- **Nothing sends emails yet.** The website only collects addresses.

### Visitors

The **Visitors** tab shows how many people visit the website, from **Cloudflare Web Analytics**, so you don't have to sign in to Cloudflare. (It needs a one-time setup: see [Visitors: setting it up](#visitors-setting-it-up). Until then, the tab says what's missing.)

- **Today / Last 7 days / Last 30 days** at the top.
- **Visits** and **Page views**, the two big numbers. A *visit* is someone arriving from another website (Instagram, Google …) or typing the address; one visit can have several *page views*. Click a number to show it on the chart and in the cards below.
- **The chart:** by hour for Today, by day otherwise. Point at it (or click it and use the arrow keys) to read each hour or day. **Show as a table** lists them all.
- **The cards:** the top 5 **Referrers** (where visitors came from: Instagram, Facebook, Google, WhatsApp, Direct = typed the address or used a bookmark, or another website's name), **Pages** (products by name, categories like "Dresses"), **Device types**, **Operating systems**, **Browsers** and **Countries**. The grey bar behind each row shows how it compares with the top one. **Show more** shows the top 20.
- Bots are left out, and so is this dashboard (/admin) and links from our own site. Times are Sri Lanka time.
- The numbers are refreshed **at most every 10 minutes** (to stay within Cloudflare's limits), so **Refresh** right after a visit may show the same numbers. Cloudflare's figures are close estimates, not exact counts.
- **The chart always adds up to the totals:** each hour (or day) is counted on its own, from its exact start to its end in Sri Lanka time, and the totals are those counts added together.
- **Raw counts (for checking against Cloudflare)**, at the bottom: the counts for each hour or day exactly as Cloudflare gave them (times in UTC), with and without bots and /admin, and for each web address. `sampleInterval` 1 means every page view was counted; 10 means Cloudflare counted 1 in 10 and multiplied. Cloudflare's own dashboard counts /admin too, and may show times in another time zone, so compare it with `withAdmin`.

### Backing up

Open the **Backup** tab and click the buttons to download:

- **Products (JSON)** and **Products (CSV)**: every product, including hidden ones, with all its colours (in the CSV, the `colours` column holds them as JSON text: each colour's name, swatch, photos, sizes and counts).
- **Orders (JSON)** and **Orders (CSV)**: every order (the newest 1,000), with your private notes. These files have customers' names, phone numbers and addresses: keep them private.
- **Settings (JSON)** and **Settings (CSV)**: the site settings, including the hero slides.
- **Categories (JSON)** and **Categories (CSV)**: the categories, their order and photos.
- **Promo codes (JSON)** and **Promo codes (CSV)**: every promo code with its rules and switch (after 07 is run). Sale prices are in the products files.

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
- **"Not saved: Not enough stock: …"** (Orders) You're confirming an order, but the stock count for one of its sizes is lower than the order needs (usually: two people ordered the last piece). Correct the count in **Products** if it's wrong, or clear it to stop counting that size, or tell the customer it has sold out and cancel the order.
- **"Not saved: there's already a code …"** (Discounts) Codes aren't case-sensitive, so welcome10 and WELCOME10 are the same code. Choose another.
- **"Someone else changed this order while you had it open."** Go back to the list, press **Refresh**, and open it again.

### Orders

The **Orders** page lists every order placed on the website, newest first. Orders you haven't opened yet are **New**: they have a dark line and a "New" label. The number beside **Orders** in the menu counts the orders that **need you**: awaiting payment or to pack (the first two steps of the [Overview](#overview) pipeline). The dashboard checks for new orders every minute while it's open, and you can press **Refresh** any time. Each order has a coloured label for where it is (Awaiting payment, Pay on delivery, Paid, Shipped, Delivered, Cancelled), plus small outlined labels for Requested / Confirmed and Refunded.

- **Search** by order number, name, phone number (typed any way), city, district, email, piece or promo code. **Progress** and **Payment** narrow the list down, for example "New (not opened yet)" or "Unpaid".
- **Open** an order to see the pieces (with "Sale, was LKR …" for pieces bought on sale), totals (with the promo code and its discount), delivery option, how they want to pay, and the customer's name, mobile, email, address and note. The list shows the code under the total.
- **Message on WhatsApp** opens a chat with the customer, starting "Hello Nimali, this is Curvana & Co about your order CUR-0007 …". **Customer's page** opens the page the customer sees.
- **Progress:** Requested → Confirmed → Shipped → Delivered, or Cancelled. Customers see it (as "Received", "Confirmed", "On its way", "Delivered", "Cancelled") on their order page and in My orders. Cancelling asks you first.
- **Payment:** Unpaid, Paid or Refunded. The date it was marked paid is kept.
- **Message to the customer:** optional, shown on their order page, for example "Sent with Domex, tracking 123456".
- **Private note:** only admins ever see it.
- Click **Save**.
- **Export CSV** downloads the orders in the list (as searched and filtered) for Excel or Google Sheets, with your private notes and the `promo_code` and `discount` columns.

**Invoices and packing slips.** On an order, choose **Paper** (A4 or A5) and click **Print invoice**. The page shows the logo, order number and date, the customer's name, mobile and delivery address, every piece with its colour, size, quantity and prices, the discount, delivery and total, the payment method (and whether it's paid), a **Packed** tick box for each piece, and "Thank you for shopping with Curvana & Co!" with your WhatsApp number and email. Nothing from the dashboard is printed. To print several at once, tick them in the list (see below) and click **Print invoices**: each order gets its own page. The paper size you choose is remembered on that computer. In the print window, choose your printer, or **Save as PDF** to send it on WhatsApp.

**Several orders at once.** Each order in the list has a tick box, and **Select all shown** ticks every order in the list as it's searched and filtered. With orders ticked, you can:
- **Change progress to…** → choose (for example Shipped) → **Apply**. A box lists the order numbers and what customers will see, and asks you to confirm. Stock counts change just as they would one by one. If any one of them can't change (for example not enough stock), none of them change, and the message says why.
- **Print invoices** (one page each).
- **Clear selection.**

Changing the search or filters un-ticks orders that are no longer shown, so you only ever change what you can see.

*The tools below need `supabase/15_order_tools.sql` to be run once (see [Order tools: run 15_order_tools.sql](#order-tools-run-15_order_toolssql)). Until then, the order page says so where they would be.*

**Courier tracking.** On an order, under **Courier**: the courier's name (Domex, Prompt Xpress, Koombiyo… or type another), the **tracking number**, and an optional **tracking link** (the courier's page for the parcel, starting with `https://`; if you paste one without `https://`, it's added for you). Click **Save**. Once filled in:
- the customer's order page shows **Your parcel** with the courier, the tracking number and a **Track your parcel** button (and My orders shows them too);
- the **"Shipped"** WhatsApp message gets the courier lines at the end: *"Courier: Domex · Tracking number: DX123456 · Track it here: https://…"*. In **Settings → WhatsApp messages** you can place them yourself with `{tracking}`; if you leave it out, they're added at the end of the Shipped message anyway.

**Timeline.** Each order has a **Timeline**, newest first: when it was placed, every change of progress (for example "Requested → Confirmed"), every payment change ("Payment confirmed: marked paid"), the courier details, payment slips the customer uploaded, and your notes. Each line has the date, time and who did it (your email, "the customer", or "automatically"). The database writes the progress, payment and courier lines itself when you save, including changes made with **Several orders at once**, so they can't be skipped. Under it, **Add a note** keeps a dated note (for example "Called her, she'll pay tomorrow"). Only admins can read the timeline, and nobody (not even admins) can change or delete a line. The **Private note** box is still there for one note you keep editing; the timeline is for a history.

**Payment slips.** A customer paying by bank transfer (or "agree on WhatsApp") sees **Upload payment slip** on their order page while the order is unpaid. They can choose a photo or PDF of the slip (JPG, PNG or PDF, at most 5 MB, at most 5 per order). The page then says "Payment slip received". Then:
- the order shows **Slip to check** in the Orders list, and **Progress → Payment slip to check** lists them all;
- the **Overview → To do** list shows "Slip uploaded for CUR-0012: check it and mark paid";
- on the order, **Payment slip** shows the slip (click it, or **Open full size**, to see it in a new tab; the link works for an hour, so reload the page if it has expired). When the money is in your account, click **Mark as paid**. That saves the order as Paid (with anything else you changed on it), and it's added to the timeline.

Slips are kept **private**: in a storage folder only admins can open. Customers can only add a slip to their own order (they need the private link to their order page, the same as seeing the order at all), can't see or replace other slips, and can't even list them. After an order is paid, cancelled or 90 days old, no more slips can be added to it.

**A normal order:** it arrives as **Requested** and the customer sends you the WhatsApp message. Check the pieces, agree the delivery charge and total if they say "to be confirmed", then set **Confirmed**. Mark **Paid** when the money is in (bank transfer: when they've sent the slip; cash on delivery: when the courier pays you). Set **Shipped** when it goes out, and **Delivered** when it arrives.

**Stock counts** (only if you count stock, see [Stock counts](#stock-counts)): setting an order to **Confirmed** (or straight to Shipped or Delivered) takes its pieces off the counts. **Cancelled**, or back to **Requested**, puts them back.

**Deleting test orders** *(owners only, after `supabase/19_delete_orders.sql`, see [Deleting test orders: run 19_delete_orders.sql](#deleting-test-orders-run-19_delete_orderssql))*. For orders you placed yourself to try the shop. A real order that won't go ahead should stay as **Cancelled**, so its history is kept.
1. Set the order to **Cancelled** and **Save**. Only cancelled orders can be deleted.
2. On the order, click **Delete order** (next to **Print invoice**; it only shows on cancelled orders).
3. A box shows the order and warns that **this can't be undone**. Type the order number (for example `CUR-0003`; small or capital letters both work) and **Delete order** comes on. **Keep** (or Esc) closes it and nothing happens.

It deletes the order and everything linked to it: its pieces, cost prices, private notes, timeline, payment slip files and their records, and its promo code use (the code's "used" count goes down). If its pieces were still taken off the stock counts, they go back. The customer's order link stops working. One line stays in **Settings → Activity**: the order number, total, customer, who deleted it and when.

**Several at once:** tick the cancelled orders in the list → **Delete 3 orders…** → type `DELETE 3 ORDERS` (with the number you ticked). If any ticked order isn't cancelled, the button stays greyed out and says which one.

**Staff** never see these buttons, and the database refuses them (and customers and visitors) even if they try another way: only `delete_cancelled_orders()` can delete an order, and it checks that the person is an owner, every order is cancelled and the right words were typed. If anything is wrong, nothing is deleted.

---

## Colours, quantity and product details

*What customers see.*

- **Product page:** round swatches under the price, with "Colour: Olive" above them. Tapping a colour shows its photos and its sizes (sizes sold out in that colour are crossed out and can't be picked), and the address changes to `…&colour=olive`, so a shared link opens on that colour. A colour sold out in every size is crossed through but can still be opened, to ask about a restock. With only one colour there are no swatches, just "Colour: Black". The swatches work with the keyboard (Tab, then the arrow keys) and screen readers say each colour's name.
- **Quantity:** a **− 1 +** control next to **Add to bag** (1–10, or fewer when a stock count is lower). Quantities can still be changed in the bag.
- **The right-hand column, from the top:** the name, price, colour, sizes, quantity with **Add to bag**, then **Buy now** (adds the piece and goes straight to checkout), **Save to wishlist** and "Or order on WhatsApp". Under them:
  - **The spec list:** OCCASION, FABRIC, FIT and WASH & CARE, then an **ABOUT THE MODEL** block (the label on its own line, then "HEIGHT – 5'5"" and "WEARS 2XL (UK 16)", with the UK size from the size guide when it's filled in, followed by a small underlined "Size guide" link), then PRODUCT CODE. Only lines that are filled in show. Every line is styled like the "COLOUR: BLACK" line above the sizes, which uses the same style: the label in Manrope 600 capitals, 12 px, letter-spacing 0.08em, black; the value after it on the same line in Manrope 400 capitals, 12 px, letter-spacing 0.06em, dark grey (#3A3732, `--color-ink-soft` in `css/tokens.css`). About 11 px between lines.
  - **The colour note:** a small muted note with an "i" in front: "Please note: colours may look slightly different from the photos because of lighting and screen settings." Change it or empty it (to hide it) in **Site settings → Colour note**, after `supabase/11_colour_note.sql` has been run (see [The colour note](#the-colour-note-run-11_colour_notesql)).
  - **Low stock:** a small clock and "Only 2 left in stock. Order soon." ("Only 1 left …" for one) when the chosen colour and size has 1–5 left. It needs a stock count in the dashboard (see [Stock counts](#stock-counts)); it changes as soon as the size or colour changes, and hides above 5 or when nothing is chosen.
  - **The ✓ lines:** up to three short lines with a thin tick, in small muted letters. They start as "Islandwide delivery across Sri Lanka" and "Easy ordering and quick replies on WhatsApp"; change them in **Site settings → Product page ticks** after `12_product_details.sql` has been run (see [Product page details](#product-page-details-run-12_product_detailssql)).
  - **Size & measurements** (open), **Details & care** (the description; open, and left out when there's no description) and **Delivery**, which open and close.
- **The quick view** shows the spec list, the colour note and the low stock line under its buttons, in the same order and the same styles.
- **The measurements table** always fits the column and never scrolls sideways. The headings are small muted capitals (Manrope 500, 11 px; 10 px on phones narrower than 360 px), whatever case they were typed in, so "Top bust" shows as TOP BUST; the numbers are Manrope 13 px in black. The columns take the width their headings need, so each heading word stays whole; on a narrow phone a measurement like 40 1/2" can go onto two lines. With more than five measurements the columns share the width equally instead, and on a narrow phone a long heading can then break inside a word. A measurement typed with its own " (for example *40"*) isn't shown with two.
- **Typography in the right-hand column:** the colour note and the ✓ lines are Manrope 13 px in the muted grey (#5A5650), in normal case; "OR ORDER ON WHATSAPP" uses the same small capitals as the "SIZE GUIDE" link; the section headings (SIZE & MEASUREMENTS, DETAILS & CARE, DELIVERY …) are Cormorant Garamond capitals, 18–20 px. In the add-to-bag bar the name is Manrope 500 capitals, 12 px, and the price Manrope 13 px. The quick view uses the same styles.
- **The add-to-bag bar:** once the main **Add to bag** button has scrolled up out of view, a slim bar slides up at the bottom of the screen. On tablets and computers it has a small photo, the name, the price, a size dropdown (with UK sizes; sizes sold out in the chosen colour can't be picked), the quantity and a square black **Add to bag**. On phones it's just the price and **Add to bag**. It's the same form as the main one: choosing a size or quantity in one changes the other, and the same stock limits and bag rules apply. With no size chosen, **Add to bag** on a phone scrolls back up to the size buttons, which give a little shake; on a computer it highlights the size dropdown. It goes away when the main button is back in view, when the footer comes into view (so it never covers the footer), and while the colour shown is sold out. Visitors who turned animations off see it appear without sliding. (The site has no floating WhatsApp chat button, so there's nothing for it to cover there.)
- **Product cards** (home page, shop, "You may also like"): small square swatches in each piece's real colours under the price.
- **Bag, checkout, order page, My orders, WhatsApp messages, the dashboard's Orders and its CSV** all show the colour with the size, and the product code when there is one. The heart remembers the colour that was showing, and the wishlist opens the piece on that colour.

### Switching it on: run 05_colour_variants.sql

*For Pawan, once, after 04.* Supabase → **SQL Editor** → **New query** → paste all of `supabase/05_colour_variants.sql` → **Run**. The check at the bottom should show **one row, every column `true`**: `every_product_has_colours`, `old_colour_text_in_step`, `detail_columns_added`, `bag_remembers_colour`, `wishlist_remembers_colour`, `place_order_checks_colour`, `guests_can_order`, `visitors_cant_change_products`, `row_security_on`. It's safe to run again. Then reload the dashboard.

To check it again later, run just the last `select` of the file.

- Every existing product becomes **one colour**, made from its colour, photos, sizes and stock counts. Nothing changes on the shop until you add a second colour.
- Bags, wishlists and orders made before keep working: they count as the product's first colour.
- **If you ever run `04_cart_checkout_orders.sql` again, run `05_colour_variants.sql` straight after it** (and then `07_discounts.sql`). 04 would otherwise put back its older order functions, which don't know about colours.
- Before 05 is run, the website and dashboard keep working as before (one colour per product, no product code or fit).

*How the colour is kept safe.* The website only sends which piece, colour, size and quantity. `place_order` checks on the server that the colour exists, that the size is in stock in that colour (and that its stock count, if there is one, is enough), and takes the price from the database. Stock counts are per colour and size: confirming an order takes pieces off that colour's count.

---

## The home page and categories

*What customers see, from the top.* The design is `design-reference/homepage-final.html` (only for reference: it's never published).

- **Header (every page):** the menu and search on the left, the logo in the middle (`images/curvana-logo.svg`, with `curvana-logo.png` as a fallback; it links home), and account, wishlist and bag on the right. The icons sit on the **page edge**, the same line as the home page and shop content below them: 40 px from the screen's edge on computers, 24 px on tablets, 16 px on phones (to the icon itself). It's one setting, `--gutter-home` in `css/tokens.css`, used by the header and **every page**: the home page (Just landed, the section headings, the contact box), the shop, the product page, bag, checkout, account, wishlist, size guide, privacy, order and 404 pages (their `.container`) and the footer with its newsletter. On screens wider than 1800 px the header and the content stop growing and stay centred (`--container-home`). The hero, the category tiles and Our story still run the full width of the screen. Long text keeps a comfortable reading width while starting on the same edge: the privacy policy and page introductions at most 38rem wide (about 608 px, `--container-text`), the size guide's table and notes at most 52rem (832 px). The logo is always exactly in the middle; on phones both sides keep the same width, so on the narrowest phones the logo gets a little smaller rather than moving off-centre. The menu opens a drawer from the left (it slides in over 0.35 s; no sliding for visitors who turned animations off): square and off-white (#F7F4EF) over the dimmed page. At the top are the logo and a square X, with a thin line under them. Then come the main links, HOME, SHOP, ABOUT, CONTACT and SIZE GUIDE, in small black Manrope caps with thin lines between them; the page that's open is underlined. Right under SHOP, a small CATEGORIES label is followed by the categories as a plain list, each with the small black square; pointing at one with a mouse or tabbing to it turns it black and underlines it. At the bottom is the square black **Order on WhatsApp** button, with hello@curvanaco.lk and @curvana.co under it in small lower-case letters. Tab stays inside the open menu (it goes round from the last link back to the X), Escape or a click on the dimmed page closes it, and the keyboard focus goes back to the menu button.
- **Header on the home page:** it sits on top of the hero photo, with no background: the white logo (`images/curvana-logo-white.svg`) and white icons, over a soft dark band at the top so they read on light and dark photos. As soon as the hero's writing, button, arrows or dots would slide under it while scrolling (or the search box opens), it turns into the normal off-white header with the black logo, so the logo never sits on top of the hero's writing. Every other page has the normal header.
- **Hero slider:** full-screen photos, edge to edge with no rounded corners (the height of the screen, at least 560 px; about 85% of the screen on phones). A small square white **Shop now** button (black Manrope caps, 11 px with 12 × 28 px padding; 10.5 px with 11 × 24 px on phones) in the middle near the bottom, small arrows (not on phones: swipe left or right), and dots. The photos change every 7 seconds with a slow crossfade (about 1.2 s), except for visitors who turned animations off (see [Site photos & home page](#site-photos--home-page)). The photo on screen zooms in very slowly (to 6% bigger over the slide's 7 seconds), starting again with each slide, and a new slide's headline and button fade up gently about 0.3 s after it appears. The first slide when the page opens is simply there.
- **Announcement bar (every page, only while a banner is on):** black, 44 px high (52 px when the text needs two lines), above the header. It scrolls away with the page and the header stays. Set in [Banners](#banners).
- **Seasonal banner (only while one is on):** right under the hero, a full-width photo with a soft dark layer, one line of big Cormorant text and a square white **DISCOVER** button; without a photo, a lower dark block.
- **Just landed:** one row that scrolls sideways. First the **New arrival tile** (its photo is set in [Site photos & home page](#site-photos--home-page)) with **View all**, which opens the shop's *New in* list (`shop.html?new=1`). Then up to 12 of the newest pieces, newest first; pieces sold out in every colour are left out. About 4 pieces show on a computer, 2½ on a tablet and 1½ on a phone, so it's clear there's more. On computers and tablets a round white arrow on the right of the photos moves the row along, and a left arrow appears once it has moved; phones swipe instead. Keyboard users can Tab to the arrows, or to the row and use the arrow keys.
- **Recently viewed:** the same sideways row with the last 8 products the visitor opened, newest first, under Just landed (only from 2 pieces), and on product pages under "You may also like" (without the piece on that page). **Clear** empties it. The list is kept only in the visitor's own browser (`curvana-viewed`), never sent to us; hidden, sold-out and deleted pieces are left out.
- **Product cards** (Just landed, the shop and the wishlist): square photos with no rounded corners (an empty beige box when there's no photo), small square black **NEW**, **SALE** and **SOLD OUT** labels at the top left, and a plain outline heart at the top right. Under the photo: the name in capitals, "LKR 6,890" (on sale: the old price crossed out, the new price and "−20%"), the Koko line only when it's switched on, and square colour swatches. All prices on the website are written "LKR …".
- **Pointing at a card with a mouse** (computers only): the photo fades over 0.4 s to the piece's **second photo** (in the same colour), and a square white **CHOOSE OPTIONS** button slides up across the bottom of the photo; it opens the **quick view** (below) on the same page. The button also shows when the card is reached with the keyboard (Tab). A piece with one photo keeps its photo and just shows the button. The second photo is only downloaded the first time someone points at the card, so pages stay fast. On phones and touch screens nothing changes: tapping the card opens the piece. The wishlist rows swap to the second photo the same way; instead of the button on the photo, each wishlist row has its own **CHOOSE OPTIONS** button (on every device) next to **Order on WhatsApp**, which opens the quick view in the saved colour. Pieces sold out in every colour don't get one. So the **second photo** of each colour should be a good one: a back or side view works well.
- **Quick view** (the CHOOSE OPTIONS popup on the home page's Just landed row, the shop page, the wishlist, "Recently viewed" and "You may also like" on product pages and under the bag): a square, off-white panel over a dimmed page. Left: the photos, large, working exactly like the product page (round arrow cursor on a computer, swipe and dots on phones). Right: the name in capitals, the price (with the sale price when on sale), the Koko line only when Koko is switched on, the colour swatches with the chosen colour ("COLOUR: BLACK"), the sizes (sold-out ones crossed out and not clickable), the quantity (with the same stock limits as the product page), **ADD TO BAG** (outlined), **BUY NOW** (black: puts the piece in the bag and goes straight to checkout), the small "Or order on WhatsApp" link, and **VIEW FULL DETAILS** (the product page, in the chosen colour). Picking a colour changes the photos and sizes, as on the product page. Adding to the bag shows the same message as the product page and updates the bag count. Close it with the X, the Esc key or a click on the dimmed page; the keyboard stays inside it while it's open and goes back to the button afterwards, and the page behind doesn't scroll. On phones it's a full-height sheet that slides up from the bottom: the photo on top, the options under it, scrolling inside. It uses the same code as the product page for the bag, sizes and stock (`buyer()` in `app.js`), so a change to those rules applies to both.
- **Product page photos:** one large photo at a time, filling the space, sliding sideways to the next one. On a computer, the mouse turns into a round white circle with an arrow over the photo: on the right half it points right and a click shows the next photo, on the left half it points left and goes back (after the last photo it goes round to the first). Phones swipe, with small dots under the photo. The thumbnails stay underneath, and picking a colour shows that colour's photos. Keyboard: the left and right arrow keys on the photo, or Tab to the **Previous photo** / **Next photo** buttons, which appear when they're focused. Visitors who turned animations off see the photo change without sliding.
- **Shop by category:** the first four categories as big photos, 2 × 2 (one column on phones). Each name sits on a small square off-white chip (#F7F4EF, 9 px text, 4 × 6 px padding, a 4 px black square 5 px from the name) in the photo's top-left corner, so it reads the same on dark and light photos. Pointing at a tile or tabbing to it underlines the name.
- **Our story:** a full-width photo with a soft dark layer, the small **■ OUR STORY** label, one sentence in big Cormorant capitals (28 px on phones up to 44 px, centred, at most 720 px wide), and the **Shop the collection** button. The sentence starts as *"Every body has a story. We design for every curve, so you can walk into any room feeling confident, comfortable and completely you."* (change it in Site photos & home page). Key words (*curve*, *confident*) are in italics, not capitals, 1.2× bigger.
  - **As you scroll:** every word starts faint (white at 22%) and turns fully white one by one, in step with the scrolling: the first word when the sentence comes up from the bottom of the screen, the last when its middle is 40% from the top. Scrolling back up fades them again. When a key word lights up, a thin hand-drawn line draws itself under it (0.7 s). The button fades in after the last word (and always shows when reached with the keyboard). Fast scrolling, jumping or flinging past always ends in the right state, because the words follow the scroll position, not a timer. Only the words' opacity and the lines' drawing change.
  - **Light on the phone:** one scroll handler, run at most once per frame and only while the section is on screen; it also moves the photo slightly slower than the page on tablets and computers (not on phones).
  - **Everyone can read it:** with "reduce motion" turned on, or without JavaScript, every word is white, the lines are drawn and the button shows. Screen readers hear the sentence once, as normal text (the word-by-word copy is hidden from them).
  - The code is `renderStatement` and `initStoryMotion` in `app.js`, the styles under "4. Our story" in `css/home.css`.
- **Scroll animations (home page and shop page):** section headings, product cards, category tiles, the New arrival tile, the Our story label and the contact block fade in and rise a little (24 px, about 0.9 s, a soft ease-out) the first time they scroll into view; cards and tiles in a row come in one after another, 90 ms apart, and the last one never waits more than 0.5 s. Only things below the screen when the page opens are hidden, so the page never opens empty, and scrolling fast (or jumping to the end) still shows everything. Product and category photos fade in (0.6 s) over the beige box once they've loaded; photos the browser already has show at once. With a mouse, category tiles, the New arrival tile and product cards zoom their photo very slightly (3%, over 1.2 s) while pointed at. Only fading and moving are animated (never sizes or positions), so nothing on the page jumps. Without JavaScript everything is simply there, and visitors who turned animations off on their phone or computer ("reduce motion") get no movement or zoom at all. The code is `initMotion`, `initHero` and `initStoryMotion` in `app.js`, with the timings in `css/tokens.css` (`--duration-reveal`, `--duration-photo`, `--duration-zoom`, `--duration-hero-fade`, `--ease-reveal`).
- **Get in touch:** a square box (#EFEBE4) on the page edges like the other sections, with the small **■ GET IN TOUCH** label, the heading **"Your next favourite piece is one message away."** (the shared section heading size), the line "Questions about sizing, fit or your order? Just message us." and three square icon buttons (48 px, thin black border): **WhatsApp** (opens the chat, with the number from Site settings), **Email** (hello@curvanaco.lk, or the address in Site settings) and **Instagram** (the account in Site settings, @curvana.co, in a new tab). With a mouse they turn black with an off-white icon; each shows its name in a small tooltip on hover or keyboard focus, and has a keyboard focus ring. Screen readers hear "Chat on WhatsApp", "Email us" and "Curvana & Co on Instagram". The icons are drawn in `index.html` (no icon library). The box fades in as it scrolls into view, like the other sections.
- **Footer (every page):** one off-white (#EFEBE4) area inside the usual page edges. From 960 px wide it has two halves with a thin line (#D8D3CA) between them: **JOIN THE CURVANA LIST** (the newsletter sign-up, centred) on the left, and three centred columns on the right: **Shop** (the categories), **Help** (Size guide, Delivery, Returns, Terms, Privacy) and **Contact** (WhatsApp with its number, email, Instagram, then the registered business name and address). The column headings are Cormorant caps in black (15–16 px); the links are small muted Manrope caps (11–12 px) with airy lines, and turn black with a thin underline when pointed at with a mouse or reached with Tab. The email address and @curvana.co stay lower case. On narrower screens the newsletter comes first, then the link columns, with no line between them. On phones Shop and Help sit side by side with Contact below, so the email address fits. Under a thin line is the bottom bar: the small logo (it links home) on the left and "© 2026 Curvana & Co · Sizes L – 4XL · Made in Sri Lanka" on the right, in small muted capitals. The year updates itself. On phones the two are stacked and centred. The footer is written into each page; in `404.html` every link starts with "/". Its styles are under "Newsletter" and "Footer" in `css/components.css`. The homepage GET IN TOUCH block is separate and sits above it.

Other pages: `shop.html` (every piece, with category filters and search) and `size-guide.html` (the size chart, and delivery & exchanges).

*Square corners everywhere.* The public pages have no rounded boxes or pill-shaped buttons:

- the search box and its **SEARCH** button (the same black button as the rest of the site);
- the shop's category buttons (**ALL**, **NEW IN**, **DRESSES** …): small capitals in a thin black frame, and the chosen one is black with off-white letters;
- the account menu and the quantity boxes.

Only small things stay round: the header icons' hover circle, the wishlist heart, the photo arrows and dots, the bag count, and the radio buttons at checkout. The admin dashboard keeps its own look.

**Look.** Off-white page (#F7F4EF), soft beige cards, near-black text and buttons (#141414). Every colour and size is in `css/tokens.css`.

**Fonts.** Two free Google Fonts, kept on this website in `fonts/` (no requests to Google, so nothing in `_headers` had to change):

- **Cormorant Garamond** (500, 600): every section heading on the home page, page titles (shop, size guide, account, bag, checkout, privacy …), the checkout steps, category names, the hero headline, "NEW ARRIVAL" and the Our story sentence. It's never used under about 18 px, where it gets hard to read.
- **Manrope**: 400 for body text, product descriptions, prices, forms and the footer; 500 for navigation (header, menu, footer links); 600 for every button. Product names on the cards and the product page are Manrope too.

The four home page section headings (JUST LANDED, SHOP BY CATEGORY, OUR STORY, the contact box) share one size, `--font-size-h-section` (20 px on phones up to 26 px on wide screens), with 0.05em letter spacing. Headings and short labels stay in capitals. To change the fonts later, change `--font-heading` and `--font-body` in `css/tokens.css` (and the `@font-face` rules at its top). Until a font has loaded, the text shows in Georgia or Arial (`font-display: swap`). The dashboard keeps Helvetica Neue (set in `admin/admin.css`).

### Switching it on: run 06_homepage.sql

*For Pawan, once, after 05.* Supabase → **SQL Editor** → **New query** → paste all of `supabase/06_homepage.sql` → **Run**. The check at the bottom should show **one row, every yes/no column `true`** (`categories` lists the names in order). It's safe to run again.

- Creates the `categories` table (Dresses, Tops, Co-ord sets, Pants, Skirts) and links every product's category to it, so a category with products can't be deleted and a rename moves its products too.
- **Moves products from the old categories:** Shirts → **Tops**, Co-ords → **Co-ord sets**. The column `moved_on_this_run` lists what it moved (empty on a second run).
- Adds the hero slides (three to start: *Shop now*, *Shop dresses*, *Shop co-ords*, without photos) and the Koko switch (off).
- Removes the old Pexels stock photos from the settings.
- Everyone can read categories; only admins can change them.

Before 06 is run, the website still works: the categories come from the products, the hero shows one "Shop now" slide, and the dashboard's Categories tab says to run 06.

### The New arrival photo: run 08_new_arrival_tile.sql

*For Pawan, once, after 07.* Supabase → **SQL Editor** → **New query** → paste all of `supabase/08_new_arrival_tile.sql` → **Run**. The check at the bottom should show **one row, every column `true`**: `new_arrival_column_added`, `visitors_can_see_the_photo`, `visitors_cant_change_it`, `row_security_on`. It only adds one empty column to the settings, so it's safe to run again. Then reload the dashboard: **Site photos & home page** gets an upload button for the tile.

Before 08 is run, the website still works: the tile shows with its plain dark background.


### The Our story sentence: run 10_our_story_text.sql

*For Pawan, once, after 01 (any time after 06 is fine).* Supabase → **SQL Editor** → **New query** → paste all of `supabase/10_our_story_text.sql` → **Run**. The check at the bottom should show **one row, every column `true`**: `story_text_column_added`, `visitors_can_see_it`, `visitors_cant_change_it`, `row_security_on`, `text_filled_in`. It adds one column, `story_statement`, starting with the sentence above (key words marked with stars). It's safe to run again: it never changes text you've saved. Then reload the dashboard: **Site photos & home page → Our story** gets a **Sentence** box. Until it's run, the home page shows the same sentence (written into `index.html`). It's 10 because 09 is the newsletter. The old `story_heading` and `story_text` columns aren't shown any more; they're left in the database untouched.

### The colour note: run 11_colour_note.sql

*For Pawan, once, after 01 (any time after 10 is fine).* Supabase → **SQL Editor** → **New query** → paste all of `supabase/11_colour_note.sql` → **Run**. The check at the bottom should show **one row, every column `true`**: `colour_note_column_added`, `visitors_can_see_it`, `visitors_cant_change_it`, `row_security_on`, `length_limit_on`. It adds one column, `colour_note` (at most 300 characters), starting with "Please note: colours may look slightly different from the photos because of lighting and screen settings." It's safe to run again: it never changes a note you've saved or emptied. Then reload the dashboard: **Site settings** gets a **Colour note** box. Until it's run, every product shows the same sentence (written into `app.js`). The size guide's UK sizes didn't need a SQL file: they're saved in the `size_guide` column that was already there.

### Product page details: run 12_product_details.sql

*For Pawan, once, after 01 (any time after 11 is fine).* Supabase → **SQL Editor** → **New query** → paste all of `supabase/12_product_details.sql` → **Run**. The check at the bottom should show **one row, every column `true`**: `occasion_column_added`, `visitors_can_see_occasion`, `visitors_cant_change_occasion`, `tick_lines_column_added`, `visitors_can_see_tick_lines`, `visitors_cant_change_tick_lines`, `row_security_on`, `limits_on`. It adds two columns: `occasion` on each product (empty at first, at most 80 characters) and `tick_lines` in the site settings (a list of up to three lines, starting with "Islandwide delivery across Sri Lanka" and "Easy ordering and quick replies on WhatsApp"). It's safe to run again: it never changes an occasion or ✓ lines you've saved or emptied. Then reload the dashboard: the product form gets an **Occasion** box in **4 · Details & care**, and **Site settings** gets **Product page ticks**. Until it's run, products show no Occasion line and the two ✓ lines above (written into `app.js`).

### Clean product addresses: run 13_clean_product_urls.sql

Every product has its own clean address: **curvanaco.lk/product/verona-golden-brown-co-ord-set**. `worker.js` serves it with the product's own title, description (its description, or a short sentence made from the name), its first photo for WhatsApp and Instagram link previews, its canonical address, and details for Google: **Product** (name, photos, price in LKR, the sale price during a sale, in stock or not, product code) and the breadcrumb (Home › Shop › Co-ord sets › the product). Products on the shop are listed in `/sitemap.xml` by themselves; hidden ones aren't, and their address shows the 404 page.

**Old links keep working for ever.** `/product?id=…`, `product.html?id=…` and any address a product had before are sent on with a 301 ("moved for good") to its address now, keeping the colour (`?colour=…`). So links already shared on Instagram or WhatsApp, and the links in past orders, still open the right piece.

*For Pawan, once, after 01 (any time after 12 is fine).* Supabase → **SQL Editor** → **New query** → paste all of `supabase/13_clean_product_urls.sql` → **Run**. It shows a list of every product with its new address and its old one(s), then the check: **one row, every column `true`**: `old_slugs_table_ready`, `row_security_on`, `visitors_can_follow_old_links`, `only_the_trigger_writes`, `old_slugs_remembered`, `clean_slug_works`, `no_copy_addresses`, `old_and_new_never_clash`. It:

- makes the **old addresses** list (`product_old_slugs`: old address → product). Anyone can read the old addresses of products on the shop; nobody can change the list from the website.
- remembers an old address **by itself** whenever a product's web address changes in the dashboard.
- gives **every product a clean address from its name, once** (for example `burnt-terracotta-co-ordset-copy` → `verona-golden-brown-co-ord-set`, `statement-dress` → `arden-dress-cud001`), and remembers the old ones. Running the file again never changes addresses after that.

Until it's run, products keep their current addresses (`/product/statement-dress`), which work; only addresses changed in the dashboard before then don't send people on. Nothing to deploy for it: the website reads the database directly.

### Order tools: run 15_order_tools.sql

*For Pawan, once, after 01, 04 and 07 (any time after 14 is fine).* Supabase → **SQL Editor** → **New query** → paste all of `supabase/15_order_tools.sql` → **Run**. The check at the bottom should show **one row, every column `true`**: `courier_columns_added`, `admins_can_set_courier`, `visitors_cant_set_courier`, `timeline_table_ready`, `timeline_row_security_on`, `visitors_cant_see_timeline`, `only_admins_read_timeline`, `only_admins_add_notes`, `nobody_edits_timeline`, `changes_recorded`, `slips_bucket_private`, `slips_jpg_png_pdf_5mb`, `customers_upload_to_own_order_only`, `customers_cant_list_or_read_slips`, `admins_can_view_slips`, `slip_check_turns_strangers_away`, `visitors_cant_list_slips`, `order_page_shows_tracking_not_phone`. It's safe to run again: it never deletes orders, notes, timeline lines or slips. It:

- adds **courier name, tracking number and tracking link** to each order (only admins can change them; the link must start with `https://`);
- makes the **order timeline** (`order_events`): the database itself writes a line whenever an order is placed or its progress, payment or courier details change, with who did it. Admins can read it and add notes; nobody can change or delete a line. Customers can't see it;
- makes the **private storage folder** `payment-slips` (JPG, PNG or PDF, 5 MB each) with its rules: a customer can only add a slip to their own order, using the private code from their order link (the same rule as seeing the order page), while it's unpaid, not cash on delivery, not cancelled and under 90 days old, at most 5 per order. Only admins can list, open or delete slips. Nobody can replace one;
- updates the customer's order page (`get_order_receipt`) to also show the courier details and whether a slip was received (never the slip itself, and still never the phone number, email or street address).

Until it's run, the dashboard prints invoices and changes several orders at once as usual, and says "run 15" where the courier, timeline and slips would be. Customers don't see an upload button.

### Product tools: run 16_product_tools.sql

*For Pawan, once, after 01, 05, 07, 09 and 13 (any time after 15 is fine).* Supabase → **SQL Editor** → **New query** → paste all of `supabase/16_product_tools.sql` → **Run**. The check at the bottom should show **one row, every column `true`**: `publish_at_ready`, `shop_hides_scheduled`, `old_links_hide_scheduled`, `orders_refuse_scheduled`, `products_have_no_cost`, `row_security_on`, `visitors_cant_read_costs_or_requests`, `only_admins_read_them`, `costs_and_requests_cant_be_made_up`, `orders_keep_their_costs`, `each_request_once`, `visitors_can_ask`, `runs_safely`, `rejects_bad_emails`. It's safe to run again: it never deletes products, cost prices, order costs or requests. It:

- adds **Publish at** (`publish_at`) to products, and changes the rule for reading products: visitors see a product only when it's on the shop **and** its launch time has come (admins always see all). Old addresses of a scheduled product stay hidden too, and the checkout refuses a piece that isn't launched yet;
- makes `product_costs` (one cost price per product) and `order_costs` (each order's cost prices at the time it was placed, written by the database itself). **Admins only**: visitors and customers can't read them, and the products table never holds a cost;
- makes `stock_alerts` (the Notify me requests, admins only) and `request_stock_alert()`, the only way in from the website, with the newsletter's checks and limits (`stock_alert_attempts`, kept 1 day as scrambled codes).

Until it's run, everything works as before: the editor says "run 16" where **Publish at** and **Cost price** would be, and the shop doesn't show **Notify me**. Dragging to change the order and the shop's **Sort** work without it.

### Team and activity log: run 17_team_and_activity.sql

*For Pawan, once, after 01–16.* Supabase → **SQL Editor** → **New query** → paste all of `supabase/17_team_and_activity.sql` → **Run**. The check at the bottom should show **one row, every column `true`**: `team_tables_ready`, `row_security_on`, `team_functions_ready`, `only_functions_change_team`, `visitors_cant_change_team`, `staff_reach_orders`, `staff_reach_customers`, `owner_only_data_stays_owner_only`, `order_functions_allow_staff`, `nobody_writes_activity_log`, `activity_lines_cant_change`, `activity_recorded`, `invites_join_when_confirmed`. It's safe to run again: it never deletes staff, invites or log lines. **If you ever run 04, 05, 15 or 16 again, run 17 again afterwards** (it updates three of their functions so staff can add orders by hand and see payment slips). It:

- makes `staff` and `staff_invites` (owners can read them; nobody can write to them except through the functions below) and `is_staff()`, `is_team()` (owner or staff) and `my_role()` (the dashboard asks this after you sign in);
- lets **staff** read and update orders, add orders by hand, read and write private notes and timeline notes, read card payments and payment slips (not delete slips), read customer accounts, and see every product (hidden ones too). Everything else keeps its owner-only rule;
- adds `set_product_stock()`, the only way staff change stock: just each size's in-stock switch and count, nothing else on the product;
- adds `add_staff()`, `remove_staff()` and `team_list()` (owners only; they check this themselves), and a trigger that turns an invite into staff when an account with that email is created and confirmed;
- makes `activity_log` (owners read it; nobody can add, change or delete a line through the website) and the triggers that write it on products, cost prices, orders, site settings, promo codes, categories, staff, invites and owners.

Until it's run, everything works as before: only owners (admins) can sign in, and **Settings → Team** and **Activity** say "run 17".

### Emails and phone notifications: run 18_notifications.sql

*For Pawan, once, after 01–17.* Part of [Emails and phone notifications: setting it up](#emails-and-phone-notifications-setting-it-up) (step 5). The check at the bottom should show **one row, every column `true`**: `notify_tables_ready`, `row_security_on`, `settings_row_ready`, `settings_owner_only`, `phones_owner_only`, `private_lists_private`, `website_cant_send`, `new_orders_notify`, `restocks_notify`, `asking_again_resubscribes`, `stock_rule_right`, `pg_net_on`, `schedule_on`. Safe to run again: it keeps your settings, phones and the unsubscribe list. It:

- makes `notify_settings` (one row: where your emails go and the switches; owners only), `push_subscriptions` (your phones; each owner sees only their own, saved only through `push_subscribe()` and `push_unsubscribe()`), `notify_sent` (what was sent, so nothing goes twice) and `email_suppressions` (people who unsubscribed). Nobody can read the last two from the website;
- adds the helpers only the `notify` function can call (`notify_owner_contacts()`, `notify_ready_alerts()`, `email_unsubscribe()`), and a trigger that takes someone off the "don't email" list when they ask for a back-in-stock email again;
- adds two triggers that call the `notify` function in the background (with **pg_net**): when an order is saved, and when a product is saved with a size someone is waiting for back in stock. If the call fails, the order or the save still goes through, and the hourly check catches it;
- adds two **pg_cron** jobs: `curvana-daily-summary` at 02:30 UTC (8:00 am in Sri Lanka) and `curvana-notify-check` every hour at 7 minutes past;
- writes a line in the activity log when the notification settings change.

If `pg_net_on` or `schedule_on` is `false`, switch on the extension (**Database → Extensions → pg_net** / **pg_cron**) and run 18 again.

### Deleting test orders: run 19_delete_orders.sql

*For Pawan, once, after 01–18 (it needs 15 and 17).* Supabase → **SQL Editor** → **New query** → paste all of `supabase/19_delete_orders.sql` → **Run**. The check at the bottom should show **one row, every column `true`**: `delete_function_ready`, `visitors_cant_call_it`, `owners_and_cancelled_only`, `refuses_when_not_signed_in`, `no_other_way_to_delete`, `linked_rows_go_too`, `notes_timeline_payments_costs_linked`, `deletions_logged`. Safe to run again: it deletes nothing by itself. It:

- adds `delete_cancelled_orders()`, the only way to delete an order (owners only; 1 to 50 cancelled orders at a time, with the typed order number or `DELETE 3 ORDERS`). It puts back stock that wasn't already back, writes the activity log line, removes the order's private notes, timeline, card payment records, cost prices, notification marks and payment slip records, then the order;
- keeps the rule that nobody (not even an owner) can delete an order from the website any other way.

The slip **files** are removed by the dashboard just before (Supabase doesn't let the database delete stored files), and only owners can do that. Until 19 is run, **Delete order** says "run 19" and nothing is deleted.

### Sizes: run 20_sizes.sql

*For Pawan, once, after 01–19 (it needs 04, 05, 16 and 17).* Supabase → **SQL Editor** → **New query** → paste all of `supabase/20_sizes.sql` → **Run**. The check at the bottom should show **one row, every column `true`**: `sizes_ready`, `every_used_size_listed`, `visitors_read_only_sizes_on`, `owners_change_sizes`, `sizes_in_use_kept_and_logged`, `no_fixed_sizes_left`, `unknown_sizes_refused`, `hidden_sizes_cant_be_ordered`, `products_kept`, `range_and_tagline_ready`. It:

- adds the `sizes` list (L–4XL on, XS/S/M off, UK sizes from your size guide). Visitors can read only the sizes that are on; only owners can change it;
- makes the database use the list everywhere it had L, XL, 2XL, 3XL, 4XL written in: placing an order (only sizes that are **on and in stock** can be ordered), stock counts, "Notify me", the bag, and the product checks. A size that's not in the list at all is refused;
- stops a size in use being deleted or renamed, and writes size changes to the activity log;
- adds **Tagline** and **Size range text** to the site settings.

Existing products, stock and orders are kept exactly as they are. Safe to run again: it never changes the sizes you've set, and never brings back a size you deleted. **If you ever run 04, 05, 07, 15, 16 or 17 again, run 20 again after it**, because those put the old fixed size list back into the database. Until 20 is run, the shop and dashboard keep working with L–4XL, and **Settings → Sizes** says "run 20".

### Business address: run 21_business_address.sql

*For Pawan, once, after 01 (any time after 20 is fine).* Supabase → **SQL Editor** → **New query** → paste all of `supabase/21_business_address.sql` → **Run**. The check at the bottom should show **one row, every column `true`**: `address_column_added`, `visitors_can_see_it`, `visitors_cant_change_it`, `row_security_on`, `length_limit_on`. It adds one setting, `business_address` (empty at first, at most 300 characters). Then reload the dashboard and fill in **Site settings → Contact → Business address**. Safe to run again: it never changes an address you've saved.

### Banners and related products: run 22_banners_related.sql

*For Pawan, once, after 01–21.* Supabase → **SQL Editor** → **New query** → paste all of `supabase/22_banners_related.sql` → **Run**. The check at the bottom should show **one row, every column `true`** (9 columns, from `banners_table_ready` to `related_products_limit_on`). It's safe to run again: it never changes a banner or a product.

- Adds the `banners` table. Visitors can read a banner **only while it's switched on and between its start and end**, checked by the database's own clock, so nobody can look up a banner before its time. Only owners see them all, and add, change or delete them.
- Adds `related_ids` to `products` (up to 8 other products).
- Before 22 is run everything works as before: no banners, the website chooses the related products by itself, and the dashboard says to run 22.

### Gift cards: run 23_gift_cards.sql

*For Pawan, once, after 01–22.*

1. Supabase → **SQL Editor** → **New query** → paste all of `supabase/23_gift_cards.sql` → **Run**. The check at the bottom should show **one row, every column `true`**.
2. Supabase → **Edge Functions** → **notify** → replace the code with `supabase/functions/notify/index.ts` → **Deploy**, with **Verify JWT** off as before. Without this step codes are made but not emailed. There are no new secrets.
3. Publish the website and reload the dashboard.

Gift cards are on sale straight after step 1, from LKR 1,000 to 50,000. Change that in **Discounts → Gift cards**. Buying one needs **Bank transfer** to be switched on.

Safe to run again: it never changes a card, a balance or your settings. **If you ever run 04, 05, 07 or 20 again, run 20 and then 23 after it.** (05 and 07 may then stop with "more than one row returned by a subquery": that's expected, 20 and 23 put it right.) Until 23 is run, the shop works as before, with no gift cards.

### WhatsApp messages: run 14_whatsapp_templates.sql

*For Pawan, once, after 01 (any time after 13 is fine).* Supabase → **SQL Editor** → **New query** → paste all of `supabase/14_whatsapp_templates.sql` → **Run**. The check at the bottom should show **one row, every column `true`**: `templates_column_added`, `same_read_rule_as_other_settings`, `visitors_cant_change_it`, `row_security_on`, `size_limit_on`. It adds one column to the site settings, `whatsapp_templates` (empty at first, at most 6,000 characters). Like the other settings, anyone can read it and only admins can change it. It's safe to run again: it never changes messages you've saved. Then reload the dashboard: **Settings** gets **WhatsApp messages**. Until it's run, the WhatsApp buttons use the standard wording and Settings says to run this file.

---

## Cart, checkout and orders

*How it works for customers.* They choose a colour, a size and how many, and tap **Add to bag** ("Added to your bag · View bag"). The bag icon in the header shows how many pieces are in it. In the bag they change quantities (up to 10 of a piece in one colour and size), remove pieces, and see the subtotal. Pieces that have sold out or been taken off the shop are marked, and checkout waits until they're removed. **Checkout** asks for their name, a Sri Lankan mobile number, an optional email, their address, city, district and optional postal code and notes, then a delivery option and a way to pay. **Place order via WhatsApp** saves the order and opens the order page: the order number, a big **Send order on WhatsApp** button (the message is written: number, pieces with their colours and sizes, totals, delivery, payment, name and city), and what happens next. With bank transfer, the page shows your bank details and asks them to use the order number as the reference. The message has a link to each piece's page under its line (`https://curvanaco.lk/product/<address>?colour=…`). It starts with the order number: type it in the **Orders** search box in the dashboard to find the order. (The message has no admin link, because customers see the message too. `…/admin/?order=CUR-0007` still opens an order directly if you type it.)

Customers don't need an account. Signed-in customers (when customer accounts are on) get their name, phone, email and address filled in, their bag is kept on every device, and they see their orders and progress in **My account → My orders**. Guests get a private link to their order page instead (it stops working after 90 days, and never shows their phone number, email or street address).

The bag is kept in the browser (and, when signed in, in the account). Nothing is charged on the website.

**Before 04 is run** (see below), everything works except placing the order: the checkout page says ordering on the website opens soon, with a **Send my bag on WhatsApp** button.

### Switching it on: run 04_cart_checkout_orders.sql

*For Pawan, once.* Supabase → **SQL Editor** → **New query** → paste all of `supabase/04_cart_checkout_orders.sql` → **Run**. The check at the bottom should show **one row, every column `true`**: `place_order_ready`, `guests_can_order`, `guests_cant_read_orders`, `no_direct_customer_orders`, `delivery_options_set`, `ip_secret_private`. It's safe to run again. Then, in the dashboard, set up [Checkout settings](#checkout-settings) (the starting delivery option is "Islandwide delivery", charge to be confirmed).

It adds: the checkout settings, stock counts, the extra order details (city, district, postal code, delivery, payment method and status, the private link code), the bag for signed-in customers (`cart_items`), a table ready for card payments later (`order_payments`), the anti-spam counter (`order_attempts`), and the `place_order` and `get_order_receipt` functions.

### Checkout settings

Dashboard → **Site settings** → **Checkout**:

- **Delivery options** (up to 10). Each has a **name** customers see (for example "Colombo & suburbs"), an optional **short note** ("1–2 working days"), a **charge** in rupees (leave it empty to agree it on WhatsApp: the order then says "to be confirmed"; type 0 for free), an optional **Free over** amount (orders of at least that much get free delivery), and **Where**: tick districts to offer it only there, or none for everywhere. Use the arrows to change the order. Customers only see the options for the district they choose.
- **Ways to pay:** Cash on delivery, Bank transfer, Agree on WhatsApp. At least one must be on.
- **Bank details:** shown only to customers who chose bank transfer, on their order page. If it's empty, the page says you'll send them on WhatsApp.

The product pages, the bag, the size guide's delivery section and checkout name only the ways to pay that are on here. (Cash on delivery is off, so it isn't mentioned anywhere.)

### Stock counts

Optional. In **Products → Edit → Colours, photos & sizes**, each size of each colour has a **How many** box:

- **Empty** (the starting point): that size isn't counted. Switch it on or off by hand, as before.
- **A number:** how many you have. When you set an order to **Confirmed**, its pieces come off the count; when a count reaches **0**, the size switches off by itself (crossed out on the website). Cancelling puts them back and switches the size on again. Typing 0 in the box switches the size off; typing more switches it back on.
- The product list shows the count next to each counted size (for products with one colour), and product pages and the quick view say "Only 2 left in stock. Order soon." when 5 or fewer are left in the chosen colour and size.

**Why counts go down at Confirmed, not when the order is placed:** many orders change or don't go ahead after the WhatsApp chat, and holding pieces for orders that never happen would show "sold out" when they aren't. The catch: two customers can order the last piece at the same time. The website checks the count when each order is placed, so it only happens within those minutes; when you confirm the second one, the dashboard refuses with "Not enough stock" and you can tell the customer. For a small shop this is the simplest thing that works reliably. Holding stock when an order is placed (reservations that run out) can be added later if it becomes a problem.

### How orders are kept safe

- **The browser never decides a price.** It sends only which pieces, sizes and quantities, the customer's details, and the chosen delivery option and way to pay. The database function `place_order` (security definer) checks each piece is on the shop, the size is sold and in stock, and the quantity is 1–10. It then takes the names, colours and prices from the `products` table (the sale price while a sale is on, by the database's own date), checks the promo code if there is one and works out its discount, works out the subtotal, the delivery charge (from your Checkout settings, including "free over" and districts) and the total, and saves the order. Pieces with "Price on request" make the total "to be confirmed".
- **Guests can only order through that function.** Nobody can add, change or read orders directly from the website, and the function returns only that order's own summary. The order page link uses a long random code (not the order number), and `get_order_receipt` never returns a phone number, email or street address.
- **No double orders:** each checkout attempt has its own code. If the connection drops and the customer taps again, they get the same order back, not a second one.
- **Spam protection:**
  - A hidden box that people never see but simple robots fill in (a "honeypot"): those orders are refused.
  - Limits: 3 orders per mobile number per hour and 8 per day; 15 per internet connection per hour; 40 for the whole shop in 10 minutes. Customers who hit a limit are offered WhatsApp instead.
  - The internet (IP) address is never stored: only a scrambled code mixed with a random secret that only the database knows, deleted after 2 days.
- **Cloudflare Turnstile** (a "are you human?" check): not needed yet. The limits above stop casual abuse, every order is checked by a person on WhatsApp before anything is sent, and Turnstile adds a step that can confuse customers in Instagram's and Facebook's in-app browsers. If fake orders ever become a nuisance, add it: it needs a free Cloudflare account and a small Supabase **Edge Function** that checks the Turnstile answer with Cloudflare's secret key before calling `place_order` (the secret key must never be in the website's files).
- **Card payments later (PayHere):** orders already have `payment_method` (which can be `card`), `payment_status` (unpaid / paid / refunded), `paid_at`, `currency` and a separate `order_payments` table for the payment company's records. Adding PayHere means: a "Pay by card" choice, a Supabase Edge Function that creates the payment with PayHere's merchant secret (kept in Supabase secrets, never in website files), and a second Edge Function for PayHere's "notify" message that checks its signature, adds a row to `order_payments` and marks the order paid. Customers' browsers are never trusted to say an order is paid.

---

## Sales and promo codes

*What customers see.*

- **Sale prices:** while a piece's sale is on, its card shows a small **SALE** label on the photo and the price as ~~LKR 6,890~~ LKR 5,890 **−15%**. The product page, the wishlist, the bag, checkout, the order page and the WhatsApp messages show the same (the order message says "LKR 5,890 (sale, was LKR 6,890, −15%)"). The Koko line uses the sale price. Before the first day and after the last day, the normal price shows and there's no SALE label.
- **Sale filter:** the shop has a **Sale** filter (`shop.html?sale=1`) whenever something is on sale. If someone opens that link when nothing is, it says so and points them to WhatsApp.
- **Promo code at checkout:** a **5 Promo code (optional)** box. **Apply** (or Enter) checks the code and shows, for example, "**WELCOME10** applied: 10% off (−LKR 1,102)" with a **Remove** link, and a "Promo code WELCOME10 −LKR 1,102" line in the totals, all before the order is placed. A free-delivery code makes delivery **Free**, with "promo code …" under it. A wrong code gets a clear message: "We don't recognise that code…", "This code expired on …", "This code starts on …", "This code needs an order of at least LKR …", "Sorry, this code has been fully used", "This code has already been used with this mobile number". If the bag changes so the code no longer fits (for example the total drops below the minimum), it's removed with a message. A code typed but not applied is applied first, so the customer always sees the total before ordering.
- **The order page and the WhatsApp message** show the code and the discount ("Promo code WELCOME10: −LKR 1,102").
- A code can't be used while the bag has a piece with "price on request" (except a free-delivery code with no minimum), because the discount can't be worked out.

### Switching it on: run 07_discounts.sql

*For Pawan, once, after 06.* Supabase → **SQL Editor** → **New query** → paste all of `supabase/07_discounts.sql` → **Run**. The check at the bottom should show **one row, every yes/no column `true`** (`sri_lanka_today` shows today's date in Sri Lanka): `sale_columns_added`, `promo_codes_ready`, `order_discount_columns_added`, `row_security_on`, `visitors_cant_read_codes`, `only_admins_see_codes`, `attempts_private`, `code_rules_private`, `guests_can_check_a_code`, `one_place_order`, `place_order_prices_sales_and_codes`, `guests_can_order`, `order_page_shows_discount`, `guests_cant_read_orders`. It's safe to run again: it never deletes products, codes or orders. Then reload the dashboard.

- **If you ever run `04_cart_checkout_orders.sql` or `05_colour_variants.sql` again, run `07_discounts.sql` straight after** (after 04, run 05 then 07). They would otherwise put back an older `place_order` that knows nothing about sales or codes.
- Before 07 is run, the website and dashboard work as before: no sale boxes, no Discounts list, no promo code box at checkout.

### How discounts are kept safe

- **The database decides every price and discount.** Checkout sends only the code the customer typed. `place_order` uses the sale price only if the sale is on by the database's own Sri Lanka date, checks the code again (switched on, dates, minimum, usage limit, once per mobile number), works out the discount itself and saves it with the order. Changing prices or discounts in the browser does nothing. If the code stopped working between **Apply** and **Place order** (for example the last use was just taken), the order isn't placed and the customer sees why.
- **Visitors can't read the codes.** The `promo_codes` table is admin-only. The checkout's **Apply** button asks `check_promo` "is this one code good for my bag?", which answers yes with the discount, or no with a message, and never lists codes.
- **Guessing is limited:** after 10 wrong codes from one internet connection in 10 minutes, it stops answering for a while ("Too many codes tried. Please wait 10 minutes…"). As with orders, only a scrambled code of the internet address is kept, and deleted after a day.
- **Usage limits count orders that aren't cancelled.** Cancelling an order gives its use back.

---

## Gift cards

**Buying one.** On `/gift-cards` the customer chooses LKR 2,500, 5,000, 10,000 or their own amount, and types who it's for, their email, who it's from, a short message and, if they like, a day to send it. It goes through the normal checkout: bank transfer, no delivery charge. A gift card is an order of its own, so clothes in the bag stay there for later, and promo codes and other gift cards can't pay for it.

**The emails.** When the order is marked **Paid**, the database makes the code. The buyer gets a copy straight away. The recipient gets the gift card straight away too, or from 8 am on the chosen day (within the hour). If an email fails, it's tried again every hour. Someone who unsubscribed from all our emails isn't emailed: the dashboard says so, and you can give them the code another way.

**Using one.** At checkout, the **Gift card** box takes the code. It pays for as much as it can, delivery included, and the rest is paid as usual. What's left stays on the card for the next order. It works together with a promo code (the promo code comes off first). An order the card pays completely is **Paid** at once.

**Giving money back.** Cancelling or refunding an order puts what it used back on the card. Opening it again takes it off again, and is refused if the money is no longer there. If the order that **bought** a card is cancelled, refunded or set back to unpaid, the card stops working; marked Paid again, the same card works again.

**The last day** is 1 year after the card is sent, and can be changed for each card. The rules for customers are in `terms.html` (section Gift cards).

**Sales.** A gift card counts as a sale when it's used, not when it's bought, in the Overview, Reports and the 8 am summary. In an order, **Total** is the full price and **To pay** is what's left after the card.

### How gift cards are kept safe

- **Codes are hard to guess:** 8 random letters and numbers, about 850 billion possible codes. After 10 wrong codes from one internet connection in 10 minutes it stops answering for a while. Trying codes at **Apply** and at **Place order** count together.
- **Nobody can list codes.** Visitors can only ask about one code (`check_gift_card`). Even the dashboard gets just the last 4 letters, and the full code only through **Show the full code**, for owners, which is written in the activity log.
- **The balance changes only inside the database.** `place_order` checks the card and takes the money while it saves the order, and holds the card meanwhile, so two orders can't spend the same money. Whatever the browser sends about balances or prices is ignored, and not even an owner can write a balance through the website.
- Every change of a balance is a line in `gift_card_uses`, with the order.

---

## Newsletter ("Join the Curvana list")

Every page has a sign-up box in the footer (its left half on computers, at the top on tablets and phones): **JOIN THE CURVANA LIST**, an email box and a **Subscribe** button (stacked on phones), and "No spam. Unsubscribe any time." with a link to the privacy policy's [email list section](privacy.html#newsletter). It only **collects** addresses: no emails are sent by the website.

What the visitor sees after **Subscribe**: "Thank you! You're on the list." (also when the address was already on the list, so the form never reveals who's on it), a note to type a valid email address, a "try again in a few minutes" note if there are too many sign-ups, or a general "couldn't sign you up" note (also what shows before 09 is run). The messages are read out by screen readers, and the button is switched off while sending. A hidden box that people never see catches simple bots: if it's filled in, the page says "Thank you" and sends nothing. Without JavaScript only the note and link show.

### Switching it on: run 09_newsletter.sql

*For Pawan, once, after 01.* Supabase → **SQL Editor** → **New query** → paste all of `supabase/09_newsletter.sql` → **Run**. The check at the bottom should show **one row, every column `true`**: `list_ready`, `each_email_once`, `emails_kept_lower_case`, `row_security_on`, `visitors_cant_touch_the_list`, `admins_change_only_the_switch`, `only_admins_read_the_list`, `limits_private`, `visitors_can_sign_up`, `sign_up_runs_safely`, `rejects_bad_emails`. It's safe to run again: it never deletes anyone from the list. Then reload the dashboard: the **Newsletter** tab shows the list.

### How the list is kept safe

- **Visitors can't read, change or delete the list.** The only way in from the website is `subscribe_newsletter(email, page)`, which checks the address, keeps it in small letters without spaces (each address only once), and answers with one word only: `ok`, `invalid` or `busy`. It says `ok` whether the address is new, back on the list or already on it, so nobody can use it to find out who's on the list.
- **Limits:** at most 5 tries from one internet connection in 10 minutes, and 300 sign-ups in total in 10 minutes ("busy"). Only a scrambled code of the internet address is kept, and deleted after a day.
- **Admins** can read the list and switch "unsubscribed" on or off, nothing else: no adding, changing addresses or deleting from the website.

---

## Visitors: setting it up

The dashboard's **Visitors** tab asks a small Supabase **Edge Function** called `analytics` (`supabase/functions/analytics/index.ts`). That function asks Cloudflare, with a read-only Cloudflare key that's kept **only in Supabase's secrets**: never in the website's files, the repository or the browser. It answers **only signed-in admins** (it checks `is_admin()` with your own sign-in); anyone else gets "403 forbidden". It keeps each answer for 10 minutes.

**The three secrets** (names only; the values go in Supabase, nowhere else):

| Secret name | What it is |
|---|---|
| `CF_API_TOKEN` | A Cloudflare API token that can only **read analytics** |
| `CF_ACCOUNT_ID` | Your Cloudflare account ID (32 letters and numbers) |
| `CF_SITE_TAG` | The Web Analytics "site tag" of curvanaco.lk (32 letters and numbers) |

*For Pawan, once.* About 15 minutes. You need to be signed in to both Cloudflare and Supabase.

**Step 1: make the Cloudflare API token** (a key that can only read the visitor numbers)

1. Go to https://dash.cloudflare.com and sign in.
2. Click the **person icon** at the top right → **My Profile** → **API Tokens** (on the left).
3. Click **Create Token**. Scroll down to **Create Custom Token** and click **Get started**.
4. **Token name:** `Curvana dashboard visitors (read only)`.
5. **Permissions:** choose **Account** in the first box, **Account Analytics** in the second, **Read** in the third. Add nothing else.
6. **Account Resources:** **Include** → your account (the one with curvanaco.lk).
7. Leave the rest as it is. Click **Continue to summary** → **Create Token**.
8. Cloudflare shows the token **once**. Click **Copy** and keep the page open until step 3 (or paste it somewhere private for a few minutes). Don't send it by WhatsApp or email.

**Step 2: find the account ID and the site tag**

- **Account ID:** in the Cloudflare dashboard, click your account. The address in the browser bar is `https://dash.cloudflare.com/` followed by **32 letters and numbers**: that's the account ID. (It's also on the right of **Workers & Pages**, under **Account details → Account ID**, with a copy button.)
- **Site tag:** in the Cloudflare dashboard, go to **Analytics & Logs → Web Analytics** (it may be called **Web Analytics** on the left). Click **curvanaco.lk** to open its numbers. The address in the browser bar now contains `siteTag~in=` followed by **32 letters and numbers**: that's the site tag. Copy just those 32 characters (not the `&` or anything after it).

**Step 3: add the three secrets to Supabase**

1. Go to https://supabase.com/dashboard → the Curvana project.
2. On the left: **Edge Functions** → **Secrets** (in some versions: **Project Settings → Edge Functions**).
3. Add each one (name on the left, value on the right) and click **Save**:
   - `CF_API_TOKEN` = the token from step 1
   - `CF_ACCOUNT_ID` = the account ID
   - `CF_SITE_TAG` = the site tag
   Type the names exactly like that (capitals and underscores). No spaces or quotes around the values.

**Step 4: add the Edge Function**

1. Still in Supabase: **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. **Function name:** `analytics` (exactly that, small letters).
3. Delete the example code in the editor, then paste **everything** from `supabase/functions/analytics/index.ts` (open it in VS Code, Ctrl+A, Ctrl+C).
4. Click **Deploy function**.
5. Open the function's **Details** (or **Settings**) and switch **Verify JWT** (also called "Enforce JWT verification") **off**, then **Save**. That's safe: the function checks for itself that the caller is a signed-in admin, and refuses everyone else.

*(With the Supabase command line instead: `supabase functions deploy analytics --no-verify-jwt --project-ref tiiwkceozoyyauiozzky`, and the secrets with `supabase secrets set CF_API_TOKEN=… CF_ACCOUNT_ID=… CF_SITE_TAG=…`.)*

**Step 5: check it:** open the dashboard → **Visitors**. You should see the numbers within a few seconds. If not, the tab says what's wrong:

- *"Visitors isn't switched on yet"*: the function isn't there, or isn't called exactly `analytics` (step 4).
- *"Visitors isn't set up yet (missing: …)"*: that secret is missing or mistyped (step 3). The account ID and site tag must be 32 letters and numbers.
- *"Cloudflare didn't answer"*, with Cloudflare's own words underneath: try again in a few minutes. If it says something about authentication or permissions, make the token again (step 1) and replace `CF_API_TOKEN`. If it says "No account found", check `CF_ACCOUNT_ID`.
- *"The visitor numbers couldn't be loaded"*: check the internet connection, then that the function is deployed (step 4) with **Verify JWT** off.

**Changing the code later:** the function doesn't publish with the website (Cloudflare doesn't touch it, and `supabase/` isn't published). After changing `supabase/functions/analytics/index.ts`, paste it into the function's editor in Supabase again and **Deploy** (keep **Verify JWT** off).

**If the token ever leaks:** Cloudflare → **My Profile → API Tokens** → **⋯ → Delete** next to it, then make a new one (step 1) and replace `CF_API_TOKEN`. It can only read visitor numbers, so it can't change anything on the website or in Cloudflare.

---

## Emails and phone notifications: setting it up

What it does: [Notifications (emails and your phone)](#notifications-emails-and-your-phone), [Notify me when back in stock](#notify-me-when-back-in-stock) and [Unsubscribe](#unsubscribe-customers).

How it works: emails are sent through **Brevo** by a Supabase **Edge Function** called `notify` (`supabase/functions/notify/index.ts`). The database calls it the moment an order is saved or a size is back in stock, and a clock in the database (**pg_cron**) calls it at 8:00 every morning and once an hour to catch anything missed. Phone notifications are standard **web push** (no app needed). The function uses Brevo's **API** (the "SMTP" password isn't used here: Edge Functions can't send through SMTP).

**The secrets** (names only; the values go **only** in Supabase → Edge Functions → Secrets, never in the website's files, the repository or the browser):

| Secret name | What it is | Needed for |
|---|---|---|
| `BREVO_API_KEY` | Brevo API key (starts `xkeysib-`) | every email |
| `MAIL_FROM` | The sender address, verified in Brevo, for example `hello@curvanaco.lk` | every email |
| `MAIL_FROM_NAME` | *Optional.* The sender's name. Without it: `Curvana & Co` | |
| `MAIL_REPLY_TO` | *Optional.* Where replies go. Without it: `MAIL_FROM` | |
| `UNSUBSCRIBE_SECRET` | Any long random text (step 3). Signs the unsubscribe links | back-in-stock emails (none are sent without it) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | The two keys for phone notifications (step 3) | phone notifications |
| `VAPID_SUBJECT` | *Optional.* `mailto:` and your email, for example `mailto:hello@curvanaco.lk`. Without it: `mailto:` + `MAIL_FROM` | |
| `CF_API_TOKEN`, `CF_ACCOUNT_ID`, `CF_SITE_TAG` | *Optional.* The same three as [Visitors](#visitors-setting-it-up): visitors in the morning email | |

(`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are given to every function by Supabase: don't add them.)

*For Pawan, once.* About 30 minutes, most of it waiting for Brevo to check the domain.

**Step 1: Brevo account and sender**

1. Go to https://www.brevo.com and sign up (the **Free** plan sends 300 emails a day, plenty for this). Use the shop's email.
2. Brevo asks a few questions about the business and may ask to confirm a phone number. Fill them in.
3. **Add the domain** (so emails come from @curvanaco.lk and don't land in spam): Brevo → your name at the top right → **Senders, Domains & Dedicated IPs** → **Domains** → **Add a domain** → `curvanaco.lk`. Brevo shows a few **DNS records** (a "brevo-code" TXT, two **DKIM** CNAMEs, and a **DMARC** TXT).
4. Add them in **Cloudflare** (curvanaco.lk's DNS is there): https://dash.cloudflare.com → **curvanaco.lk** → **DNS → Records** → **Add record**, once per line Brevo shows, with the same **Type**, **Name** and **Content**. For the CNAMEs, set **Proxy status** to **DNS only** (grey cloud). If a DMARC record (`_dmarc`) already exists, leave it. *(Brevo may offer "Authenticate with Cloudflare" to do this for you: that's fine too.)*
5. Back in Brevo, click **Authenticate this email domain** (or **Verify**). It can take a few minutes up to a few hours. When it says **Authenticated**, go on.
6. **Senders** tab → **Add a sender** → name `Curvana & Co`, email `hello@curvanaco.lk` → **Save**. (If Brevo asks you to confirm it, open the email it sends to hello@curvanaco.lk, which arrives in curvana.co@gmail.com.)

**Step 2: the Brevo API key**

1. Brevo → your name at the top right → **SMTP & API** → **API Keys** tab → **Generate a new API key**.
2. Name: `Curvana website`. Click **Generate**.
3. Brevo shows the key (`xkeysib-…`) **once**. Copy it and keep the page open until step 4. Don't send it by WhatsApp or email.
4. Brevo blocks API keys used from an unknown internet address, and Supabase's servers don't have one fixed address. Brevo → your name at the top right → **Security** → **Authorised IPs** → **Deactivate blocking** (of unknown IP addresses). If you skip this, **Send a test email** says *Brevo didn't accept it (… unrecognised IP address …)*.

**Step 3: the unsubscribe secret and the phone keys**

- **`UNSUBSCRIBE_SECRET`:** Supabase → **SQL Editor** → **New query** → paste `select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');` → **Run**. Copy the 64 letters and numbers it shows (they aren't saved anywhere). That's the value. *(Change it later only if it leaks: unsubscribe links in emails already sent then stop working.)*
- **`VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`:** easiest after step 4 and 5, in the dashboard: **Settings → Notifications → Make the two keys for phone notifications → Make the keys**. Your browser makes a new pair on the spot; it isn't saved or sent anywhere, so copy both into Supabase straight away (step 4), then reload the page. *(Or on a computer with Node.js: `npx web-push generate-vapid-keys`.)* If you ever change them, every phone has to **Turn on notifications** again.

**Step 4: add the secrets to Supabase**

1. https://supabase.com/dashboard → the Curvana project → **Edge Functions** → **Secrets** (in some versions: **Project Settings → Edge Functions**).
2. Add each one (name on the left, value on the right), then **Save**: `BREVO_API_KEY`, `MAIL_FROM` (`hello@curvanaco.lk`), `UNSUBSCRIBE_SECRET`, and later `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. Optional: `MAIL_FROM_NAME`, `MAIL_REPLY_TO`, `VAPID_SUBJECT`. (The three `CF_…` ones are already there if Visitors works.) Names exactly like that; no spaces or quotes around the values.

**Step 5: the `notify` function**

1. Supabase → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. **Function name:** `notify` (exactly that, small letters).
3. Delete the example code, paste **everything** from `supabase/functions/notify/index.ts` (VS Code: Ctrl+A, Ctrl+C), then **Deploy function**.
4. Open the function's **Details** (or **Settings**), switch **Verify JWT** ("Enforce JWT verification") **off** and **Save**. The database calls it without a sign-in. That's safe: without a sign-in it can only send what's due (each order's email once, each back-in-stock email once, one morning email a day, an unsubscribe with a valid code). The test buttons check for a signed-in owner themselves.

*(With the Supabase command line instead: `supabase functions deploy notify --no-verify-jwt --project-ref tiiwkceozoyyauiozzky`, and `supabase secrets set BREVO_API_KEY=… MAIL_FROM=… UNSUBSCRIBE_SECRET=…`.)*

**Step 6: switch on the database's clock and messenger, and run 18**

1. Supabase → **Database** → **Extensions**. Search **pg_net** and switch it on (keep the suggested schema). Search **pg_cron** and switch it on.
2. **SQL Editor** → **New query** → paste all of `supabase/18_notifications.sql` → **Run**. The last result should be one row, every column `true` (see [Emails and phone notifications: run 18_notifications.sql](#emails-and-phone-notifications-run-18_notificationssql)).

**Step 7: check it**

1. Dashboard → **Settings → Notifications**: under **Setup**, **Emails** and **Unsubscribe links** say **Ready**. If one says **Not set up**, add the secret it names (step 4). *"The notify function isn't in Supabase yet"*: step 5 (the name must be exactly `notify`).
2. Type the address for your emails (or leave it empty), **Save**, then **Send a test email**. It should arrive within a minute. The first time, check the spam folder and mark it **Not spam**.
3. Make the phone keys (step 3), add them (step 4), reload, and **Turn on notifications** on your phone. **Send a test notification**.
4. The clock: in the **SQL Editor**, `select jobname, schedule, active from cron.job;` shows `curvana-daily-summary` (`30 2 * * *`) and `curvana-notify-check` (`7 * * * *`). After 8:00 the next morning, `select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;` shows whether they ran (`succeeded`).
5. To see what the function did (sent, failed, and why): **Edge Functions → notify → Logs** (or **Invocations**). Brevo's own list of sent emails is in Brevo → **Transactional → Logs**.

**Changing things later**

- **The time of the morning email:** run in the SQL Editor `select cron.schedule('curvana-daily-summary', '30 2 * * *', $$select public.notify_post('{"action": "daily-summary"}'::jsonb)$$);` with another time **in UTC** (Sri Lanka minus 5:30): `30 1 * * *` is 7:00 am, `30 3 * * *` is 9:00 am. The function sends it only from 7:55 am, so don't choose earlier than that.
- **Pausing everything:** switch the emails off in **Settings → Notifications**. To stop the clock itself: `select cron.unschedule('curvana-daily-summary'); select cron.unschedule('curvana-notify-check');` (running 18 again brings them back).
- **The function's code:** like `analytics`, it doesn't publish with the website. After changing `supabase/functions/notify/index.ts`, paste it into the function's editor in Supabase again and **Deploy**.
- **If the Brevo key leaks:** Brevo → **SMTP & API → API Keys** → delete it, make a new one (step 2) and replace `BREVO_API_KEY`.
- **Another Supabase project:** the function's address is written in `18_notifications.sql` (`notify_function_url()`): change it there and run 18 again.

**Limits:** Brevo's free plan sends 300 emails a day. The function sends at most 100 back-in-stock emails per check; any more go at the next hourly check. An order older than 3 days is never announced (so a late catch-up can't send old orders).

**Sign-in emails (optional, separate):** the same Brevo account can also send Supabase's own sign-in emails (confirm email, reset password), which [customer accounts](#customer-accounts-and-wishlists) need. Brevo → **SMTP & API → SMTP** shows the server (`smtp-relay.brevo.com`, port 587), the login and an SMTP key; type them into Supabase → **Authentication → Emails → SMTP Settings** (sender `hello@curvanaco.lk`). They're stored in Supabase's settings, not in the website. This isn't needed for the emails above.

---

## Customer accounts and wishlists

### What customers see

**Always (accounts on or off):**

- A **heart** on every product card and product page. Tapping it saves the piece to the customer's **wishlist**. The heart at the top right of every page opens **My wishlist** (`wishlist.html`) and shows how many pieces are saved.
- **My wishlist** lists each piece with its photo, price and sizes in stock, a **Remove** button and **Order on WhatsApp**. **Send my whole wishlist on WhatsApp** writes one message with every piece and its link. Pieces you hide or delete in the dashboard disappear from wishlists on their own.
- While accounts are off, or the customer isn't signed in, the wishlist is kept **in their own browser** on that device. Nothing is sent to the database.
- A **Privacy policy** page (`privacy.html`), linked in the footer of every page and on the Create account form.

**Only when Customer accounts is switched on:**

- **Sign in** at the top right of every page. Customers can create an account (name, email, password), sign in, reset a forgotten password and sign out.
- When signed in, their first name appears at the top right, with a menu: **My wishlist**, **My account**, **Sign out** (and **Admin dashboard** for admins).
- The wishlist is saved **to their account**, so they see it on any device. Pieces they saved in the browser before signing in are added to their account.
- **My account** (`account.html`): change their name, phone number and delivery address, change their password, or **delete their account**. Deleting removes their sign-in, details and wishlist straight away. Orders placed on the website (from step 6) are kept for the shop's records, with the name, phone and address they were sent to, but they're no longer linked to an account.

While accounts are off, `account.html` says "Accounts are coming soon" and the header shows only the wishlist heart.

### Before you turn customer accounts on

**1. Run the database update (once).** Supabase → **SQL Editor** → **New query** → paste all of `supabase/03_customer_accounts.sql` → **Run**. The result should show `customer_accounts = false` and `can_delete = true`. This adds the on/off switch and the "delete my account" function. Until then, the switch doesn't appear in the dashboard, and accounts stay off.

**2. Set up custom SMTP, so emails reach customers.** Supabase's built-in email service only sends to members of your Supabase team (that's why only pawantheminda@gmail.com and curvana.co@gmail.com work today), and only a few emails an hour. Customers need emails to confirm their address and to reset their password.

1. Pick an email sending service. Brevo, Resend and Postmark all work with Supabase and have free or cheap plans for a small shop. (Gmail's own SMTP is not a good idea: low limits, and messages often land in spam.)
2. In that service, add and verify the sending address **hello@curvanaco.lk**. The service gives you a few DNS records (usually DKIM, and an SPF line): add them in Cloudflare → **curvanaco.lk → DNS → Records**. There can only be **one** SPF record (a TXT starting `v=spf1`): Email Routing already has one, so add the service's part into that same line instead of making a second one, and don't change or delete the MX records. Copy the SMTP **host**, **port**, **username** and **password** it gives you.
3. Supabase → **Authentication → Emails → SMTP Settings** → turn on **Enable custom SMTP** → fill in the sender email, the sender name (**Curvana & Co**) and the SMTP details → **Save**.
4. Supabase → **Authentication → Rate Limits**: with custom SMTP you can raise **emails per hour** (for example to 30 or more).
5. **Authentication → Emails → Templates**: paste in our own emails from `supabase/email-templates/` (Confirm signup, Magic link, Reset password, Change email address, Invite user), in the same style as the shop's other emails. For each one, copy its subject from `subjects.txt` and the whole of its `.html` file into the message box, then **Save**. Leave everything in `{{ }}` exactly as it is.

**3. Check the sign-in settings.** Supabase → **Authentication → Sign In / Providers → Email**:

- **Confirm email:** on (it is now). New customers must click the link in their email before they can sign in.
- **Minimum password length:** set it to **8**, the same as the website's forms.
- **Allow new users to sign up:** on.

**4. Allow the account page's address for email links.** Supabase → **Authentication → URL Configuration → Redirect URLs** → **Add URL**, add both:

- `https://curvanaco.lk/account.html`
- `http://127.0.0.1:5500/account.html` (for Live Server)

(Keep the two `/admin/` addresses from before.) Without these, the links in "confirm your email" and "reset your password" emails open the home page instead, and the customer has to sign in by hand.

**5. Keep the policies up to date.** `privacy.html`, `terms.html` and `returns.html` are filled in. If something in them changes (the courier, how long you keep records, refund times …), change the text there and the "Last updated" date. They promise that orders and payment slips are deleted after 6 years, and chats and emails after 2: nothing does this by itself, so it has to be done by hand. A lawyer hasn't checked them yet.

**6. Turn it on.** Admin dashboard → **Site settings** → **Customer accounts** → switch it on → **Save settings** → confirm. Customers see **Sign in** the next time they open a page. To turn it off again, do the same. Existing accounts and wishlists are kept.

### Testing with the team's two emails (before custom SMTP)

You can try everything now, without turning accounts on for customers, using **preview mode**:

1. Open the website with `?accounts=preview` at the end of the address, for example `https://curvanaco.lk/?accounts=preview` (or `http://127.0.0.1:5500/index.html?accounts=preview` with Live Server). A **Preview** bar appears under the header, and **Sign in** appears. Only this browser sees it. It stays on in this browser until you click **End the preview** (or open any page with `?accounts=off`).
2. Click **Sign in → Create an account**. Use **only pawantheminda@gmail.com or curvana.co@gmail.com**: Supabase can't send emails to anyone else until custom SMTP is set up, and the form says "We can't send emails to this address yet".
3. Open the "Confirm your email address" email and click the link **in the same browser** (where preview is on). My account opens with "Your email address is confirmed". If you open it on another device, the email is still confirmed: you'll see "Customer accounts aren't open yet", and you can sign in on the first browser.
4. Try the hearts, My wishlist, My account (save a phone number and address), Change password, Sign out, and **Forgot your password?**.
5. When you're done, delete the test account: My account → **Delete my account**. (The admin's own account can't be deleted from the website; that's on purpose.)

The built-in email service only sends **2 emails an hour** for the whole project. If you see "Too many tries or emails in a short time", wait an hour.

Note: curvana.co@gmail.com is (probably) the admin account. Signing it up again shows "There's already an account with this email", which is right. Sign in with it instead.

### What's protected, and how

The website only uses the **publishable** key. What a signed-in customer can see or change is decided by the database's own rules (Row Level Security, see [the rules table](#what-the-rules-are)), not by the website:

- a customer can read and change **only their own** name, phone and address, and nothing else on their profile (not their id);
- a customer can read, add and remove **only their own** wishlist pieces;
- a customer can't read anyone else's profile or wishlist, can't see who the admins are, and can't change products or settings;
- **Delete my account** runs a small database function (`delete_my_account`) that only ever deletes the account of the person who is signed in. It asks for their password first.

These were tested against the real database with a test account: every attempt to read or change someone else's data was refused.

The on/off switch only hides the Sign in and My account features. While it's off, someone could still create an account by calling Supabase directly. That's harmless: they get an empty account that can only see itself, and without custom SMTP they can't even confirm it. To block that completely, turn off **Allow new users to sign up** (Authentication → Sign In / Providers), but turn it back on for testing and when you launch.

---

## Publishing the website (Cloudflare)

**Cloudflare** publishes the site at **https://curvanaco.lk** from the GitHub repository `pawantheminda/curvana` (branch `main`), with **Workers Builds**. Every push to `main` goes live on its own, usually within a minute or two. You can watch it in Cloudflare → **Workers & Pages → curvana → Deployments**.

There's **no build step**. The site is plain files, published as they are (Cloudflare's "Workers Static Assets"):

- `wrangler.jsonc`: the settings. The Worker is called `curvana` (the same name as in the dashboard), and it publishes the top folder of the repository.
- `.assetsignore`: files that are **not** published: `supabase/`, `README.md` and every other `.md` file, `.claude/`, `scripts/`, `netlify.toml`, `wrangler.jsonc`, `images/PHOTO-NAMES.txt`, `.git`. **Everything else in the folder is public.** If you add a private file or folder, add it to `.assetsignore` first.
- `_headers`: security headers, and "don't list in Google" for `/admin`, account, wishlist, bag, checkout and order pages.
- `404.html`: what visitors see (with the code 404) at an address that doesn't exist.
- `worker.js`: a small piece of code that runs only for `/shop…` and `/product…` addresses, `/sitemap.xml`, and the home page, `/size-guide`, `/privacy`, `/terms` and `/returns` (to write in the size range and tagline) (see **Category pages** below and [Clean product addresses](#clean-product-addresses-run-13_clean_product_urlssql)). Everything else is served straight from the files.
- `robots.txt` and `sitemap.xml`: for search engines. The sitemap lists the public pages with clean addresses: the home page, `/shop`, `/shop/new`, every category that's on the website (`/shop/dresses` …), `/size-guide`, `/terms`, `/returns` and `/privacy`. `worker.js` makes it from the categories in the database; the `sitemap.xml` file is only a spare, used if the database can't be reached. The admin dashboard, the customer pages (account, wishlist, bag, checkout, order) and the 404 page are left out. `worker.js` also lists every product on the shop (`/product/<address>`, with the date it last changed). Each product page names its own address (canonical `https://curvanaco.lk/product/<address>`); a product that doesn't exist gets the 404 page. `robots.txt` lets search engines visit everything except `/admin`, and points to the sitemap.

**Category pages.** Every category has its own page: `/shop/dresses`, `/shop/tops`, `/shop/co-ord-sets`, `/shop/pants`, `/shop/skirts`, and `/shop/new` for New in. This helps Google show the categories as links under curvanaco.lk in its results ("sitelinks"; Google decides whether to show them, usually after some weeks). Each page has:

- its own title (*Plus-size Dresses — Curvana & Co*), a one-sentence description (*Smart-casual plus-size dresses in sizes L–4XL, made in Sri Lanka.*; the size range follows **Settings → Sizes**), its own canonical address and the heading *Shop Dresses*;
- a **breadcrumb** for Google (Home › Shop › Dresses). Product pages have one too (Home › Shop › Dresses › The Arden Dress), and the home page tells Google who we are (name, logo, website, Instagram).

They're all the same page (`shop.html`): `worker.js` writes the category's title, description and breadcrumb into it before sending it, reading the category names from the database (kept for 5 minutes). A category that doesn't exist gets the 404 page.

**Old links keep working:** `/shop?category=dresses`, `shop.html?category=dresses` and `?new=1` are sent on (301, "moved for good") to `/shop/dresses` and `/shop/new`. So are the old names (`shirts` → `/shop/tops`, `co-ords` → `/shop/co-ord-sets`), capital letters (`/shop/Dresses`) and a `/` at the end. Hero slide buttons saved with the old addresses still work; you can change them to `shop/dresses` when you next edit them. Search (`shop.html?q=…`) and Sale (`?sale=1`) stay as they are.

**Addresses without `.html`:** Cloudflare serves `privacy.html` at `/privacy`, `size-guide.html` at `/size-guide`, and so on. Links with `.html` (in the pages, in WhatsApp messages, shared before) keep working: Cloudflare sends them on to the address without `.html`. Product pages are at `/product/<address>`; the old `product.html?id=…` links are sent on to them by `worker.js`. `/admin` goes to `/admin/`.

Product and settings changes made in the admin dashboard **don't** need a deploy: they're in the database, and the website reads them directly.

**If a deploy fails:** Cloudflare → **Workers & Pages → curvana → Deployments** → click the failed build to see why. The site keeps showing the last version that worked. In **Settings → Build**, the build command should be empty and the deploy command `npx wrangler deploy`.

**Previewing on your computer:** in VS Code, right-click `index.html` → **Open with Live Server**. The shop and the dashboard (`http://127.0.0.1:5500/admin/`) use the real data in Supabase, so you need an internet connection, and changes you save in the dashboard there are **live**. Double-clicking `index.html` doesn't work properly; always use Live Server. Live Server can't show the category pages (`/shop/dresses`) or the product pages (`/product/…`), because they need `worker.js`: use `npx wrangler dev` (below) to click through the shop. (`product.html?id=<address>` still opens a product on Live Server.)

To see it exactly as Cloudflare serves it (addresses without `.html`, the category and product pages, the sitemap, the 404 page, the headers), run `npx wrangler dev` in this folder (needs Node.js) and open http://localhost:8787. It also uses the real data.

### Moving from Netlify to Cloudflare (once)

*For Pawan.* The site used to be on Netlify at `curvanaco.netlify.app`. Do these in order. The Netlify site keeps working the whole time, until step 6.

**1. Connect the repository to Cloudflare**

1. Push this version to GitHub (`main`). Netlify publishes it too; that's fine.
2. Go to https://dash.cloudflare.com → **Workers & Pages** (in the left menu, under **Compute**) → **Create application**.
3. Choose **Import a repository** (or **Continue with GitHub**). If asked, allow the **Cloudflare Workers and Pages** GitHub app to see the repository **pawantheminda/curvana** (only that one is enough).
4. Pick **pawantheminda/curvana** and fill in:
   - **Project name:** `curvana` (it must be the same as `name` in `wrangler.jsonc`)
   - **Build command:** leave empty
   - **Deploy command:** `npx wrangler deploy`
   - **Path / root directory:** leave as `/`
   - Production branch: `main`
5. Click **Create and deploy** (or **Deploy**). After a minute or two you get an address like `https://curvana.<your-name>.workers.dev`. Open it and check the shop, a product page and `/admin/` look right.

**2. Point curvanaco.lk and www.curvanaco.lk at it**

1. First, in **curvanaco.lk → DNS → Records**: if there are **A**, **AAAA** or **CNAME** records named `curvanaco.lk` (`@`) or `www` (for example pointing to Netlify or a "parking" page), delete **only those**. **Don't touch the MX or TXT records**: they're the email (hello@curvanaco.lk).
2. **Workers & Pages → curvana → Settings → Domains & Routes → Add → Custom domain** → type `curvanaco.lk` → **Add domain**. Cloudflare makes the DNS record and the certificate itself.
3. Do the same again with `www.curvanaco.lk`.
4. Wait a few minutes until both say **Active**, then open https://curvanaco.lk.

**3. Send www.curvanaco.lk to curvanaco.lk**

1. **curvanaco.lk → Rules → Overview → Create rule → Redirect Rule** (or pick the template **Redirect from WWW to root**).
2. Rule name: `www to curvanaco.lk`.
3. **If incoming requests match:** Custom filter expression → **Field** `Hostname`, **Operator** `equals`, **Value** `www.curvanaco.lk`.
4. **Then:** Type **Dynamic**, Expression `concat("https://curvanaco.lk", http.request.uri.path)`, Status code **301**, tick **Preserve query string**.
5. **Deploy**. Test: https://www.curvanaco.lk/privacy should end on https://curvanaco.lk/privacy.

**4. Security (SSL)**

1. **curvanaco.lk → SSL/TLS → Overview** → **Configure** → **Full (strict)** → Save.
2. **SSL/TLS → Edge Certificates:** switch on **Always Use HTTPS** and **Automatic HTTPS Rewrites**. Set **Minimum TLS Version** to **TLS 1.2**.
3. Leave **HSTS** off for now. It can be switched on later, once everything has worked for a few weeks (it's hard to undo).

**5. Supabase sign-in links**

Supabase → **Authentication → URL Configuration**:

1. **Site URL:** `https://curvanaco.lk` → **Save**.
2. **Redirect URLs** → **Add URL**, add:
   - `https://curvanaco.lk/admin/`
   - `https://curvanaco.lk/account.html`
3. Keep `http://127.0.0.1:5500/admin/` and `http://127.0.0.1:5500/account.html` (Live Server).
4. Keep the two `curvanaco.netlify.app` addresses until step 6 is done, then delete them.

Then try **Forgot your password?** on https://curvanaco.lk/admin: the link in the email must open the dashboard on curvanaco.lk.

**6. Send old Netlify links to curvanaco.lk**

Only when https://curvanaco.lk works:

1. In `netlify.toml`, at the bottom, remove the `# ` at the start of the 5 lines from `# [[redirects]]` to `#   force = true`. Commit and push.
2. Test: https://curvanaco.netlify.app/product.html?id=wrap-midi must end on the same product on curvanaco.lk. Links already shared on WhatsApp keep working this way.
3. Then stop Netlify building every push: Netlify → the **curvanaco** site → **Site configuration → Build & deploy → Continuous deployment → Build settings → Configure → Stop builds**. The redirect stays live.
4. **Don't delete the Netlify site.** If it's deleted, someone else could take the name `curvanaco.netlify.app` and old links would open their site.

**7. Afterwards**

- Admin dashboard → **Site settings → Contact → Email**: `hello@curvanaco.lk` → **Save settings** (the pages show this setting).
- Optional: once curvanaco.lk works, switch off the `….workers.dev` address so the shop isn't in two places: **Workers & Pages → curvana → Settings → Domains & Routes** → **workers.dev** → **Disable** (same for **Preview URLs**).
- Optional: Google Search Console → add `curvanaco.lk` (as a **Domain** property; it can check it through Cloudflare) → **Sitemaps** → `https://curvanaco.lk/sitemap.xml`.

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
| Products: Just landed, the shop, product pages, "You may also like" | Supabase table `products`, only rows with `published` ticked, in `position` order (1 first, empty last, then by name) |
| WhatsApp number, email, Instagram, delivery charge and time, exchange policy, hero slides, the New arrival tile photo, "Our story", Koko switch, size guide | Supabase table `site_settings` (its one row) |
| Categories: names, order, shown or hidden, photos | Supabase table `categories` (after 06) |
| The announcement bar and the home page banner | Supabase table `banners` (after 22), only the ones that are on now |
| "Recently viewed" | The visitor's own browser (never sent to us) |
| Photos uploaded in the dashboard | Supabase Storage, bucket `product-photos` (`products/<product id>/…`, `site/hero/…`, `site/new-arrival/…`, `site/story/…`, `site/categories/…`, `site/banners/…`) |
| The logo | `images/curvana-logo.svg` (and `curvana-logo.png`) on this website, made from `design-reference/curvana-logo-original.tif` |

How it works:

- `js/supabase-config.js` holds the project address and the publishable key. The shop pages and the dashboard both use it.
- `index.html`, `product.html` and `admin/index.html` load **supabase-js** from jsDelivr, pinned to one version (2.120.1), with an `integrity` value so the browser refuses the file if it ever changes.
- `app.js` asks Supabase for the published products and the settings, then builds the page.
- **Product links:** a product's link is `/product/<slug>`, for example `/product/verona-co-ord-set`. The slug is the **Web address** in the dashboard. Old links (`product.html?id=…`, earlier addresses) are sent on by `worker.js`; the product page also finds the product itself from an old address or its id if it's opened without the worker.
- **While loading**, the shop shows soft grey shapes where the products and photos will appear.
- **If Supabase can't be reached** (no internet, Supabase down, or no answer after 15 seconds), the shop says "Connection problem" with an **Order on WhatsApp** button and a **Try again** button. The WhatsApp button uses the number written in the page's HTML (`wa.me/94703699555`), so it works even when nothing loads. If the WhatsApp number ever changes, change it in the dashboard **and** in every `.html` page (search for `94703699555`).
- **Photo addresses** in the database can be any of three kinds:
  - `/images/wrap-midi-front.jpg`: a file on this website
  - `https://…`: a full link, used as it is
  - `products/<id>/abc.jpg` (no `/` at the start): a file in the `product-photos` storage bucket. This is what the dashboard saves.

### 1. Create the tables and the seed data

(Already done. Only needed for a new Supabase project.)

1. Open the project at https://supabase.com/dashboard → **SQL Editor** → **New query**.
2. Open `supabase/01_schema.sql` in this folder, copy all of it, paste it in and click **Run**. You should see "Success. No rows returned".
3. Do the same with `supabase/02_seed.sql`. The result at the bottom should show **products: 6** and **settings_rows: 1**.

4. Then `supabase/03_customer_accounts.sql` (customer accounts: the on/off switch and "delete my account").
5. Then `supabase/04_cart_checkout_orders.sql` (cart, checkout and orders). Its check at the bottom should be all `true`.
6. Then `supabase/05_colour_variants.sql` (colours, product code and fit). Its check at the bottom should be all `true`. If 04 is ever run again, run 05 again after it.
7. Then `supabase/06_homepage.sql` (categories, hero slides, Koko). Its check at the bottom should be all `true`.
8. Then `supabase/07_discounts.sql` (sale prices and promo codes). Its check at the bottom should be all `true`. If 04 or 05 is ever run again, run 07 again after it.
9. Then `supabase/08_new_arrival_tile.sql` (the photo of the New arrival tile). Its check at the bottom should be all `true`.
10. Then `supabase/09_newsletter.sql` (the "Join the Curvana list" sign-ups). Its check at the bottom should be all `true`.
11. Then `supabase/10_our_story_text.sql` (the Our story sentence, editable in the dashboard). Its check at the bottom should be all `true`.
12. Then `supabase/11_colour_note.sql` (the colour note under every product's details, editable in the dashboard). Its check at the bottom should be all `true`.
13. Then `supabase/12_product_details.sql` (each product's Occasion, and the product page's ✓ lines, editable in the dashboard). Its check at the bottom should be all `true`.
14. Then `supabase/13_clean_product_urls.sql` (clean product addresses, and old ones that keep working). Its check at the bottom should be all `true`.
15. Then `supabase/14_whatsapp_templates.sql` (the WhatsApp message wording, editable in Settings). Its check at the bottom should be all `true`.
16. Then `supabase/15_order_tools.sql` (courier tracking, the order timeline and payment slips). Its check at the bottom should be all `true`.
17. Then `supabase/16_product_tools.sql` (launch times, cost prices and profit, "Notify me when back in stock"). Its check at the bottom should be all `true`.
18. Then `supabase/17_team_and_activity.sql` (staff accounts and the activity log). Its check at the bottom should be all `true`.
19. Then `supabase/18_notifications.sql`, as part of [Emails and phone notifications: setting it up](#emails-and-phone-notifications-setting-it-up). Its check at the bottom should be all `true`.
20. Then `supabase/19_delete_orders.sql` (owners can delete cancelled test orders). Its check at the bottom should be all `true`.
21. Then `supabase/20_sizes.sql` (the size range in **Settings → Sizes**, the tagline and size range text). Its check at the bottom should be all `true`.
22. Then `supabase/21_business_address.sql` (the business address in the footer). Its check at the bottom should be all `true`.
23. Then `supabase/22_banners_related.sql` (banners, and the related products you pick). Its check at the bottom should be all `true`.
24. Then `supabase/23_gift_cards.sql` (gift cards), and deploy the `notify` function again. Its check at the bottom should be all `true`. If 04, 05, 07 or 20 is ever run again, run 20 and then 23 after it.

All these files are safe to run again. They don't delete anything, and the seed never overwrites rows that already exist.

### 2. Make someone an owner (admin)

This is for **owners** (full access). For **staff**, use **Settings → Team** in the dashboard instead (after 17): see [Team](#team-owners-and-staff).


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

Owners (admins) can only be added or removed here in the SQL Editor. Nobody can do it from the website, not even another owner. (Staff are different: owners add and remove them in Settings → Team.)

### 3. Let email links come back to the website (once)

Supabase only sends people back to addresses on its allowed list. Without this step, the link in a reset or confirmation email opens the wrong page.

1. Supabase → **Authentication → URL Configuration**.
2. **Site URL:** `https://curvanaco.lk`
3. **Redirect URLs** → **Add URL**, add all four:
   - `https://curvanaco.lk/admin/`
   - `http://127.0.0.1:5500/admin/` (for trying it with Live Server)
   - `https://curvanaco.lk/account.html` (customer accounts)
   - `http://127.0.0.1:5500/account.html`
4. Click **Save**.

The email's wording: `supabase/email-templates/reset-password.html` (see [Before you turn customer accounts on](#before-you-turn-customer-accounts-on), step 2). Supabase's built-in email service only sends a few emails per hour, and only to your Supabase team. That's enough for a couple of admins. Customer accounts need a proper email service: see [Before you turn customer accounts on](#before-you-turn-customer-accounts-on).

### 4. Check Row Level Security is on for every table

Run this in the SQL Editor:

```sql
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
order by tablename;
```

Every row must say `rowsecurity = true`: `admins`, `cart_items`, `order_admin_notes`, `order_events` (after 15), `order_costs`, `product_costs`, `stock_alerts` and `stock_alert_attempts` (after 16), `staff`, `staff_invites` and `activity_log` (after 17), `notify_settings`, `notify_sent`, `push_subscriptions` and `email_suppressions` (after 18), `order_attempt_secret`, `order_attempts`, `newsletter_attempts`, `newsletter_secret`, `newsletter_subscribers`, `order_payments`, `orders`, `products`, `profiles`, `site_settings` and `wishlists`. **Advisors → Security Advisor** should show no "RLS disabled" errors.

### What the rules are

| Table | Visitors | Logged-in customer | Staff (after 17) | Owner (admin) |
|---|---|---|---|---|
| `products` | read published (after 16: and launched: a future **Publish at** hides it) | the same | read everything (hidden and scheduled too); change only sizes and stock counts, through `set_product_stock()` | read, add, edit, delete everything |
| `product_costs` (cost prices, after 16) | none | none | none | read, add, edit, delete |
| `order_costs` (each order's cost prices, after 16) | none | none, not even on their own orders | none | read. Written only by the database when an order is placed or its pieces change |
| `stock_alerts` ("Notify me" requests, after 16) | none (ask only through `request_stock_alert()`; never read) | the same | none | read; mark as emailed; delete |
| `stock_alert_attempts` (request limits, after 16) | none | none | none | none (only `request_stock_alert()` uses it) |
| `sizes` (after 20) | read the sizes that are on | the same | read all (also hidden ones) | read, add, change, delete (a size in use can't be deleted or renamed, by anyone) |
| `banners` (after 22) | read only the ones that are on and between their start and end | the same | the same | read all, add, change, delete |
| `site_settings` | read (including the `customer_accounts` switch and the checkout settings) | read | read | read, edit |
| `profiles` | none | read and edit own name, phone and address; delete own account (`delete_my_account()`, which deletes the profile and wishlist too) | read all | read all |
| `wishlists` | none | read, add and remove own | none (their own only) | none (their own only, like customers) |
| `orders` | none directly; place one only through `place_order()`, see its summary through `get_order_receipt()` with the private link | the same, plus read own (My orders) | the same as owners | read all; update progress, payment, the message to customer, details and "seen"; create; delete **cancelled** orders only through `delete_cancelled_orders()` (after 19), never directly |
| `cart_items` (bag) | none (the bag stays in the browser) | read, add, change and remove own (up to 30 lines) | none (their own only) | none (their own only) |
| `order_payments` | none | none | read | read (only the payment company's Edge Function will write here, later) |
| `order_attempts`, `order_attempt_secret` (anti-spam) | none | none | none | none (only `place_order()` uses them) |
| `order_admin_notes` (private notes) | none | none, not even on their own orders | read, add, edit, delete | read, add, edit, delete |
| `order_events` (the order timeline, after 15) | none | none, not even on their own orders | read; add notes | read; add notes. Nobody changes or deletes a line (they only go with the whole order when an owner deletes a cancelled order, after 19); progress, payment and courier lines are written by the database |
| `admins` | none | none | none | read |
| `promo_codes` | none (check one code through `check_promo()`; never list them) | the same | none | read, add, edit, delete |
| `promo_attempts` (wrong-code counter) | none | none | none | none (only `check_promo()` uses it) |
| `gift_cards` (after 23) | none (check one code through `check_gift_card()`, buy through `place_gift_order()`; never list them) | the same | none | read, without the full codes. Changed only through `gift_card_save()`, `gift_card_active()` and `gift_card_resend()`; one full code through `gift_card_code()`. Balances change only when orders do |
| `gift_card_uses` (after 23) | none | none | none | read. Written only by the database |
| `gift_attempts` (wrong-code counter, after 23) | none | none | none | none (only `check_gift_card()` and `place_order()` use it) |
| `newsletter_subscribers` | none (sign up only through `subscribe_newsletter()`) | the same | none | read; switch "unsubscribed" on or off. Nobody adds, changes addresses or deletes from the website |
| `newsletter_attempts`, `newsletter_secret` (sign-up limits) | none | none | none | none (only `subscribe_newsletter()` uses them) |
| `staff`, `staff_invites` (after 17) | none | none | none | read. Changed only through `add_staff()` and `remove_staff()` (owners) |
| `activity_log` (after 17) | none | none | none | read. Written only by the database; nobody changes or deletes a line from the website |
| `notify_settings` (after 18) | none | none | none | read; change the email address and the switches. Nobody adds or deletes the row |
| `push_subscriptions` (phones, after 18) | none | none | none | read their own; add or remove their own only through `push_subscribe()` and `push_unsubscribe()` |
| `notify_sent`, `email_suppressions` (after 18) | none | none | none | none (only the `notify` function uses them; unsubscribing goes through its checked link) |
| Storage `product-photos` | view photos by link | view photos by link | view photos by link | list, upload, replace, delete (images only, 5 MB each) |
| Storage `payment-slips` (PRIVATE, after 15) | add a slip to their own order only (needs the order's private link; unpaid, not cash on delivery, not cancelled, at most 5; JPG, PNG or PDF, 5 MB each). Never list, open, replace or delete | the same | list, open. Not delete | list, open (with links that work for an hour), delete. Nobody replaces a slip |

The admin dashboard relies on these rules. It never has more power than the signed-in person: someone who is neither an owner nor staff gets "You don't have access", staff see only their four pages, and even if anyone bypassed the page with their own code, the database would refuse everything their role doesn't allow. The dashboard also checks that each save really changed a row, and only saves a product or the settings if nobody else changed them since they were opened.

Orders: see [How orders are kept safe](#how-orders-are-kept-safe). A customer can't change a price or a status. Nobody can delete orders from the website; cancel them instead. The one exception (after 19): an owner can delete **cancelled** orders through `delete_cancelled_orders()`, with the order number typed to confirm (see [Deleting test orders](#orders)). Staff, customers and visitors can't.

Each order can have two kinds of notes:

- **Message to customer** (`customer_message` on the order): optional, for example "Ships on Monday". The customer sees it on their order. Only admins can write it.
- **Private note** (in the separate `order_admin_notes` table): for admins only, for example "Paid by bank transfer". Customers can never see it.

### Upgrading supabase-js

In `index.html`, `product.html`, `wishlist.html`, `account.html`, `privacy.html` and `admin/index.html`, change the version number in the jsDelivr address **and** the `integrity` value. To get the new integrity value, open `https://www.srihash.org/` and paste the new address. If only the version changes, the browser blocks the file: the shop shows "Connection problem" and the dashboard "The dashboard couldn't load".

---

## Files

| File | What it is |
|---|---|
| `admin/index.html`, `admin/admin.js`, `admin/admin.css` | The admin dashboard at `/admin` (sign in, the Overview page with the new-order alert, orders with invoices, courier tracking, timeline and payment slips, customers, reports, notifications, the team and activity log, products and stock counts, sale prices, photos, categories, promo codes, site photos & home page, site settings and checkout settings, the sizes list, orders, newsletter, visitors, backup) |
| `supabase/email-templates/` | The emails Supabase sends about accounts (confirm, reset password …), to paste into Supabase, with their subjects in `subjects.txt` |
| `supabase/functions/notify/index.ts` | The Supabase Edge Function that sends the emails (through Brevo's API) and phone notifications: each new order, the 8:00 am summary, back-in-stock emails, gift cards, the unsubscribe link, and the dashboard's test buttons. Its secrets: `BREVO_API_KEY`, `MAIL_FROM`, `UNSUBSCRIBE_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (optional: `MAIL_FROM_NAME`, `MAIL_REPLY_TO`, `VAPID_SUBJECT`, `CF_…`) (see "Emails and phone notifications: setting it up") |
| `admin/sw.js`, `admin/manifest.webmanifest` | The dashboard's notification helper (shows a new-order notification, and opens the order when it's tapped; nothing else, no offline copy) and the "Add to Home Screen" details (needed for notifications on iPhone) |
| `unsubscribe.html`, `js/unsubscribe.js` | The unsubscribe page (`/unsubscribe`), the link at the bottom of every email to a customer |
| `supabase/functions/analytics/index.ts` | The Supabase Edge Function behind the dashboard's **Visitors** tab: asks Cloudflare Web Analytics for the numbers, only for admins, kept 10 minutes. Its secrets: `CF_API_TOKEN`, `CF_ACCOUNT_ID`, `CF_SITE_TAG` (see "Visitors: setting it up") |
| `bag.html` | The bag |
| `gift-cards.html` | The page to buy a gift card (`/gift-cards`) |
| `checkout.html` | Checkout (no account needed), for the bag and for gift cards |
| `order.html` | The order page customers get after ordering: `order.html?t=<private code>` |
| `js/cart.js` | The bag (browser or account), the header bag count, and everything on `bag.html`, `checkout.html`, `order.html` and My orders |
| `wishlist.html` | My wishlist |
| `account.html` | Sign in, create an account, reset password and My account (only when customer accounts are on) |
| `privacy.html` | Privacy policy |
| `terms.html`, `returns.html` | Terms & Conditions, and the Refund & Return Policy (its exchange policy comes from **Site settings**). |
| `js/account.js` | The wishlist (browser or account), Sign in and the name menu in the header, and everything on `account.html` |
| `js/supabase-config.js` | Supabase project address and **publishable** key, used by the shop and the dashboard |
| `supabase/01_schema.sql`, `supabase/02_seed.sql`, `supabase/03_customer_accounts.sql`, `supabase/04_cart_checkout_orders.sql`, `supabase/05_colour_variants.sql`, `supabase/06_homepage.sql`, `supabase/07_discounts.sql`, `supabase/08_new_arrival_tile.sql`, `supabase/09_newsletter.sql`, `supabase/10_our_story_text.sql`, `supabase/11_colour_note.sql`, `supabase/12_product_details.sql`, `supabase/13_clean_product_urls.sql`, `supabase/14_whatsapp_templates.sql`, `supabase/15_order_tools.sql`, `supabase/16_product_tools.sql`, `supabase/17_team_and_activity.sql`, `supabase/18_notifications.sql`, `supabase/19_delete_orders.sql`, `supabase/20_sizes.sql`, `supabase/21_business_address.sql`, `supabase/22_banners_related.sql`, `supabase/23_gift_cards.sql` | The database tables, security rules and starting data, then the customer accounts switch and "delete my account", the cart, checkout and orders, the colours, the categories and home page, sale prices and promo codes, the New arrival tile photo, the newsletter list, the Our story sentence, the colour note, the product Occasion and ✓ lines, the clean product addresses with their old ones, the dashboard's WhatsApp message wording, the order tools: courier tracking, the order timeline and private payment slips, the product tools: launch times, private cost prices and profit, and "Notify me when back in stock", staff accounts with the activity log, the emails and phone notifications, deleting cancelled test orders, and the sizes list with the tagline and size range text, and the business address (see "Supabase setup") |
| `index.html` | Home page: hero slider, seasonal banner, Just landed, Recently viewed, shop by category, our story, the WhatsApp and email section |
| `shop.html` | Every piece, with category filters and search. Also the category pages `/shop/dresses` and `/shop/new` (through `worker.js`); `shop.html?sale=1` and `shop.html?q=…` for Sale and search |
| `worker.js` | Cloudflare code for the category pages (`/shop/dresses`) and product pages (`/product/<address>`): their title, description and details for Google; sending old links (`?category=`, `product.html?id=`, old addresses) on to them; making `/sitemap.xml` from the categories and products; and writing the size range and tagline (from **Settings → Sizes** and **Shop wording**) into the home page, size guide and privacy page titles, link previews and the size guide table. Not published as a file (see `.assetsignore`) |
| `size-guide.html` | The size chart, and delivery & exchanges |
| `product.html` | The product page. One page shows any product, at `/product/<address>` (through `worker.js`) |
| `app.js` | Shop code: loads the products and settings from Supabase, then builds the home page, the shop, the menu and footer categories and the product pages. Also shows the loading shapes and the "Connection problem" message |
| `css/` | Design: `tokens.css` (colours, type, spacing), `base.css`, `components.css`, `home.css`, `buy.css` (photos, colours, sizes, quantity and Add to bag: the product page and the quick view), `product.css`, `pages.css` (account, wishlist, privacy), `shop.css` (bag, checkout, order page, My orders). The dashboard uses the same files |
| `design-reference/` | The approved home page design and the original logo file. For reference only: never published (see `.assetsignore`). The original logo file and other big artwork files (`.tif`, `.psd`, `.ai` and similar) are also kept out of git (see `.gitignore`), so keep your own copy of them |
| `fonts/` | `cormorant-garamond.woff2` and `manrope.woff2`: the two fonts, cut down to the weights used (Cormorant 500–600, Manrope 400–600) and to Latin letters, about 60 KB together. Their licences (SIL Open Font License: free to use on a website) are the `OFL-*.txt` files next to them |
| `images/` | The logo: `curvana-logo.svg` (used on every page), `curvana-logo.png` (1200 px wide, used if the SVG can't load) and `curvana-logo-white.svg` (the home page header, on top of the hero photo). See `images/PHOTO-NAMES.txt` |
| `wrangler.jsonc` | Cloudflare settings: publish the top folder, addresses without `.html`, show `404.html` for unknown addresses, and run `worker.js` first for `/shop…`, `/product…`, `/sitemap.xml`, the home page, `/size-guide`, `/privacy`, `/terms` and `/returns` |
| `.assetsignore` | Files Cloudflare must **not** publish (database files, notes, settings). Everything else is public |
| `404.html` | "Page not found". Every link in it starts with `/`, because it can appear at any address |
| `robots.txt`, `sitemap.xml` | For search engines (`sitemap.xml` is the spare; the live one is made by `worker.js`) |
| `netlify.toml` | Netlify settings, only for the old address `curvanaco.netlify.app`: no build step, and (once switched on) the redirect to curvanaco.lk |
| `_headers` | Headers (Cloudflare, and Netlify until the move): keep `/admin`, `account.html`, `wishlist.html`, `bag.html`, `checkout.html`, `order.html` and `unsubscribe.html` out of Google; don't allow `/admin`, `account.html`, `checkout.html`, `order.html` or `unsubscribe.html` inside other websites' frames; never send the order page's or the unsubscribe page's private link on to other websites |
| `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png` | The "C&" icon in the browser tab and on phone home screens: black letters (#141414) on a white square, so it shows on dark and light tabs, made from the logo's own letters. The two PNGs are drawn from `favicon.svg` |
| `og-image.png` | Picture shown when the link is shared on WhatsApp or Instagram |

**Design system.** `css/tokens.css` holds every colour, font size, space and motion value. The other stylesheets only use those tokens. The fonts are Cormorant Garamond (headings) and Manrope (everything else), served from `fonts/` (see **Fonts** above); the dashboard uses Helvetica Neue. There is no wine colour any more: near-black (#141414) on off-white (#F7F4EF). The header, menu drawer and footer are the same on every page: if you change one, change them all.

## Website address

The site address is `https://curvanaco.lk` (`www.curvanaco.lk` is sent on to it, and so is the old `curvanaco.netlify.app` once [step 6](#moving-from-netlify-to-cloudflare-once) is done). It appears in `js/supabase-config.js` (`siteUrl`: the product and admin links in WhatsApp order messages use it), in `worker.js` (`SITE`), in `index.html` (also the Google details at the top), `shop.html`, `size-guide.html` (link preview and canonical), `product.html` (link preview; its canonical comes from `siteUrl`), `privacy.html`, `terms.html` and `returns.html` (canonical; the last two also link preview), `robots.txt` and `sitemap.xml`, in Cloudflare (**Custom domains**, the www **Redirect Rule**), and in Supabase under **Authentication → URL Configuration**. If it ever changes, change it in all those places. If you skip this, links shared on WhatsApp or Instagram won't show the preview picture, and password reset links won't work.

The email address is `hello@curvanaco.lk`. Cloudflare **Email Routing** passes its emails on to curvana.co@gmail.com (curvanaco.lk → **Email → Email Routing**). Its MX and TXT records in Cloudflare DNS must stay as they are. It's written in the footer of every page, `index.html` (contact section), `privacy.html` and `js/account.js`, and in the dashboard's **Site settings → Contact**.

## Link preview picture

`og-image.png` is a plain picture with the brand name. Once you have a good campaign photo, you can replace it with your own picture. Keep the same file name and a size of 1200 × 630 pixels.
