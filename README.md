# NI9NE Platform

Arabic (RTL) Discord store platform. Two versions come from the same code:

| Version | What it is | Where it runs | Needs a server |
|---|---|---|---|
| **Demo** | Everything works in the browser. Discord login is simulated, orders are saved in the browser, the admin panel works against local data. | Any static host (Render Static Site, Netlify, GitHub Pages) or just open `public/index.html`. | No |
| **Live** | Real Discord OAuth2 login, real profile and avatar, orders stored on the server, admin access decided by a Discord role. | Render Web Service (`server.js`). | Yes (Node 18+) |

The browser detects the mode at startup: if `/api/me` returns JSON, the site runs in **live** mode; otherwise it runs in **demo** mode.

## Project structure

```
ni9ne-platform/
├── server.js              Express server: Discord OAuth2, role check, orders API, static files
├── package.json           Dependencies and scripts (npm start)
├── render.yaml            Render Blueprint (the live web service and its env vars)
├── .env.example           Template for local environment variables
├── data/                  Created at runtime; holds orders.json (never commit real data)
└── public/                Everything the browser loads (used by BOTH versions)
    ├── index.html         Home: hero, features, single bot showcase, store
    ├── status.html        Status page: overall uptime ring, service bars, incident log
    ├── terms.html         Terms & conditions (sticky table of contents)
    ├── privacy.html       Privacy policy (sticky table of contents)
    ├── admin.html         Admin panel: order stats, filters, status updates (role-gated)
    └── assets/
        ├── css/style.css  Design system: glass buttons, header, cards, drawer, modal, pages
        └── js/common.js   Shared client: mode detection, header/footer, cart, orders, toasts
```

### What each server file does

- **`server.js`**
  - `GET /api/health`: used by Render to check the service is alive.
  - `GET /api/products`: the product list. Prices are defined here, so the client can never change them.
  - `GET /auth/discord` and `GET /auth/callback`: the OAuth2 login. The `state` value prevents CSRF.
  - `POST /auth/logout`: clears the cookie session.
  - `GET /api/me`: returns the logged-in user and whether they are an admin (checked live against Discord).
  - `POST /api/orders`: validates each item and quantity, prices the order on the server, and saves it.
  - `GET /api/orders/mine`: the current user's orders only.
  - `GET /api/admin/orders` and `PATCH /api/admin/orders/:id`: admin only. Every request re-checks the role.
- **`common.js`**
  - `api`: one interface for both modes (`createOrder`, `myOrders`, `allOrders`, `updateOrder`).
  - `cart`: add, change quantity, remove, total. Saved in `localStorage`.
  - Header and footer are rendered here, so every page stays in sync.
  - One global click handler handles every `data-action` button.

## Discord setup (needed for the live version)

1. Go to <https://discord.com/developers/applications> and create an application.
2. **OAuth2 → General**: copy the **Client ID** and **Client Secret**.
3. **OAuth2 → Redirects**: add
   `https://YOUR-SERVICE.onrender.com/auth/callback`
   (for local testing, also add `http://localhost:3000/auth/callback`).
4. **Bot → Reset Token**: copy the **Bot Token**.
5. **OAuth2 → URL Generator**: select the `bot` scope, then invite the bot to your server. The bot needs no special permissions, only to be in the server.
6. In Discord, enable Developer Mode (User Settings → Advanced). Then:
   - Right-click your server → **Copy Server ID** → this is `DISCORD_GUILD_ID`.
   - Right-click the admin role → **Copy Role ID** → this is `DISCORD_ADMIN_ROLE_ID`.
7. Give that role to any member who should see the admin panel. Anyone without the role is denied by the server, not just hidden by the UI.

## Environment variables

| Name | Meaning |
|---|---|
| `SESSION_SECRET` | Long random string that signs session cookies. Render can generate it. |
| `DISCORD_CLIENT_ID` | Application Client ID |
| `DISCORD_CLIENT_SECRET` | Application Client Secret (keep it secret) |
| `DISCORD_REDIRECT_URI` | Must match one of the redirects exactly, e.g. `https://ni9ne-live.onrender.com/auth/callback` |
| `DISCORD_BOT_TOKEN` | Bot token, used to read member roles |
| `DISCORD_GUILD_ID` | Your server ID |
| `DISCORD_ADMIN_ROLE_ID` | The role that grants admin access |

## Run locally

```bash
npm install
cp .env.example .env        # fill in the values (or export them in your shell)
npm start                   # http://localhost:3000
```

Without the env vars the site still starts, but login and admin will not work. The demo mode works without any setup.

## Deploy on Render

### A. Live version (real login, orders, admin)

1. Push this folder to a GitHub repository.
2. In Render: **New → Blueprint**, select the repository. Render reads `render.yaml`.
3. In the service's **Environment** tab, fill in the variables marked `sync: false`. Copy the `DISCORD_REDIRECT_URI` from your real Render URL.
4. Add that same callback URL to the Discord application's Redirects.
5. Open the service URL, click **ربط ديسكورد**, approve, and you are logged in with your real avatar and name.
6. If your account has the admin role, the **لوحة الإدارة** button appears in the profile menu.

### B. Demo version (no login, runs in the browser)

1. In Render: **New → Static Site**, select the same repository.
2. **Root Directory**: leave empty. **Publish Directory**: `public`. **Build Command**: leave empty.
3. Open the URL. The site shows a "نسخة تجريبية" tag. Login is simulated, carts and orders are saved in that browser, and the admin page is open so you can try it.

Use the demo to check the layout and flow. Use the live version to test real Discord login and real order storage.

## Production notes and limitations

- **Order storage.** Orders are saved to `data/orders.json`. On Render's free plan the disk is temporary: orders are lost on redeploy or restart. For production, move storage to a managed database such as Render PostgreSQL. `server.js` only touches storage in `readOrders()` and `writeOrders()`, so the change is local.
- **Sessions** use signed cookies, so no server memory is needed and restarts do not log users out.
- **Admin roles** are cached for 5 minutes. A removed role can therefore still work for up to 5 minutes.
- **Payment** is not automated. Orders start as "قيد المراجعة" and the admin marks them as paid and delivered by hand. Connect a payment provider later through a webhook that sets `status: 'paid'`.
- **Products** are defined in two places: `server.js` (the source of truth for prices) and `common.js` (used in demo mode). Keep them the same. Later, move the list to a shared JSON file.
- **Secrets.** Never commit `.env`, and rotate the bot token if it is ever exposed.
- Discord OAuth only requests the `identify` scope. The server never receives or stores the user's access token.

---

## v6: what changed

- **Add to cart** opens the cart drawer straight away. "متابعة للدفع" goes to `checkout.html`.
- **Coupons** are checked by the server (`POST /api/coupons/check`) and recalculated on every order. Discounts are rounded to the nearest riyal.
- **Checkout** shows the active payment methods, bank details with a copy button, and a QR code for quick transfer (generated by `api.qrserver.com`, so the browser needs internet). Payer name and receipt image are **required**. Receipts are resized in the browser to about 380 KB before upload.
- **Admin panel** (`admin.html`) has three tabs:
  - **Orders:** receipts, payer names, and status changes.
  - **Prices and features:** edit name, description, price, unit, duration and features (one per line). Products cannot be deleted or added.
  - **Payment methods:** add, edit, enable/disable and delete. At least one method must stay active. IBANs are validated and normalised.
- Settings are stored in `data/settings.json` (live) or in the browser (demo).

## Running locally

```bash
npm install
cp .env.example .env     # fill in the Discord values
npm start                # http://localhost:3000
```

The demo runs without a server: open `public/index.html` from a local web server, or host the `public` folder as a static site.

## Deploying on Render (live)

1. Create a GitHub repository and push this folder (not `node_modules`).
2. Render → **New → Blueprint** → choose the repository. Render reads `render.yaml`.
3. In the service's **Environment** tab, fill in: `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_REDIRECT_URI` (e.g. `https://YOUR-SERVICE.onrender.com/auth/callback`), `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID`, `DISCORD_ADMIN_ROLE_ID`.
4. In the Discord developer portal, add the same callback URL under OAuth2 → Redirects.
5. Deploy, open the service URL, click "ربط ديسكورد", and check that the admin panel appears for members with the admin role.

**Important:** on Render's free plan the disk is temporary. Orders and settings are lost on redeploy or restart. For real use, attach a persistent disk (paid plan) and set `DATA_DIR` to its mount path, or move the data to a database.

## Tests

`tests/` is not included in the zip. The tests used during v6 covered:
- Front end (jsdom): add to cart, coupons, checkout validation, order creation, admin price and payment changes, and the home page reading the new settings (23 checks).
- Server (simulated Discord): login, admin role check, buyer blocked from admin, order validation, server-side pricing, settings validation, status changes, and persistence (33 checks).
