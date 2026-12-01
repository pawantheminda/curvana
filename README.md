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

1. Commit and push this folder to GitHub (including the new `admin/` and `data/` folders and the `_headers` file).
2. Log in to https://app.netlify.com and open the **curvanaco** site.
3. Go to **Site configuration → Build & deploy → Continuous deployment** and click **Link repository**. (Newer Netlify screens call "Site" **"Project"**. The steps are the same.)
4. Choose **GitHub**, allow Netlify to see your repositories if asked, and pick **pawantheminda/curvana**.
5. Fill in the build settings:
   - **Branch to deploy:** `main`
   - **Build command:** leave empty
   - **Publish directory:** `.` (a single full stop, meaning the top folder)
6. Click **Deploy**. When it finishes, open https://curvanaco.netlify.app and check the site looks right.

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

- **Pull before you edit code.** Every **Publish** in the admin panel is a commit on `main`. Run `git pull` before changing files on your computer, or your push will be rejected.
- **Previewing on your computer.** The site now loads its data from `data/*.json`, so double-clicking `index.html` no longer works: the products won't load. In VS Code, right-click `index.html` → **Open with Live Server** instead.
- **The admin panel on your computer.** Opening `/admin` through Live Server works too, and logs in against the real repository. Anything you publish there goes live.
- **The admin page is hidden from Google.** It has a `noindex` tag, and the `_headers` file adds the same rule for everything in `/admin/`.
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

### Adding a new product

1. Click **Products**, then **All products**.
2. Click **Add product**. A new empty product appears at the top of the list.
3. Fill in the boxes:
   - **Product name**: for example *The Wrap Midi*
   - **Category**: Dresses, Shirts, Tops or Co-ords
   - **Colour**: for example *Olive*. If a style comes in two colours, add it twice, once for each colour.
   - **Price (Rs.)**: numbers only, for example *4950*. Leave it empty to show "Price on request".
   - **Sizes in stock**: all sizes are ticked at first. Remove any you don't have.
   - **Show a "NEW" label**: switch it on for new arrivals.
4. **Photos:** click **Add photo**, then **Choose an image** → **Upload**, and pick the photo from your computer. Add as many photos as you like.
   - The **first** photo is the one shown on the shop page. Drag the ☰ handle to change the order.
   - In **What's in the photo?**, write a few words, for example *"The Wrap Midi in olive, back view"*. This helps blind visitors and Google.
   - Tall photos look best. Keep each one under about 400 KB (https://squoosh.app can shrink them for free).
5. Fill in **Description**, **Fabric**, **Care instructions** and **Model** if you have them. Anything left empty shows a polite "coming soon" note.
6. **Garment measurements (inches):** click **Add measurement**, type the name (for example *Bust*), then the inches for each size. Add another line for *Waist*, *Length* and so on. Measure the clothing, not the body.
7. Leave **Web link name** empty.
8. Click **Publish** at the top, then **Publish now**.
9. Wait about a minute, then refresh the website. The new product is there.

### Changing or removing a product

- **Change something** (a price, a sold-out size): open **Products → All products**, click the product to open it, make the change, then click **Publish → Publish now**.
- **A size has sold out:** open the product and remove that size from **Sizes in stock** (click the small ✕ next to it). It shows crossed out on the website. Remove every size to show "Sold out".
- **Remove a product:** click the **✕** on the right of the product's bar in the list, then **Publish → Publish now**.
- **Change the order on the shop page:** drag a product by its ☰ handle.

### Site settings

Open **Site settings → Site settings** to change:

- **WhatsApp number**: type it the usual way, for example *070 369 9555*. Every WhatsApp button on the site uses it.
- **Delivery charge**, **Delivery time**, **Exchange policy**: shown on every product page under "Delivery & payment". Leave a box empty to hide it.
- **"Our story" section**: the heading and text on the home page.
- **Big photo at the top of the home page** and **Photo in the "Our story" section**.
- **Size guide**: body measurements for each size, for example *Bust: 42–44*. Empty boxes show "—".

Always finish with **Publish → Publish now**.

### If something goes wrong

- **Changes don't show up:** wait a minute or two, then refresh. On a phone, close the browser tab and open the site again.
- **"Publish" is greyed out:** a required box is empty, usually the product name or colour. Look for the red message.
- **Made a mistake?** Fix it and publish again. Every published version is also saved on GitHub, so Pawan can bring back an older version if needed.

---

## Files

| File | What it is |
|---|---|
| `data/products.json` | All products: names, prices, sizes in stock, photos, measurements. Edited in the admin panel. |
| `data/site.json` | WhatsApp number, delivery details, "Our story" text, home page photos and the size guide. Edited in the admin panel. |
| `admin/` | The admin panel (Decap CMS). `config.yml` decides which boxes appear in it. |
| `images/` | Photos. The admin panel saves uploads here. See `images/PHOTO-NAMES.txt` |
| `index.html` | Home page |
| `product.html` | The product page. One page shows any product, using the link `product.html?id=...` |
| `styles.css`, `app.js` | Design and site code |
| `_headers` | Netlify setting that keeps the admin panel out of Google |
| `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png` | The "C" icon in the browser tab |
| `og-image.png` | Picture shown when the link is shared on WhatsApp or Instagram |

## Website address

The site address is `curvanaco.netlify.app`. It appears in `index.html`, `product.html` and `admin/config.yml`. If you ever change the site name on Netlify, replace every `curvanaco.netlify.app` in those files with the new address. If you skip this, links shared on WhatsApp or Instagram won't show the preview picture.

## Link preview picture

`og-image.png` is a plain picture with the brand name. Once you have a good campaign photo, you can replace it with your own picture. Keep the same file name and a size of 1200 × 630 pixels.
