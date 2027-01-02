# Shintro app starter

A working Shintro app that uses every kind of app integration Shintro has today. Copy it, delete what
you don't need, and build yours. It's written in TypeScript for Deno with no framework and no SDK.
Shintro talks plain HTTPS, JSON and HMAC, so you can port it to any language
(`docs/apps-guide.md` has Node and Python versions of the signing code).

**What it does, so you can see each piece working:**

| Integration | In this starter | Where |
|---|---|---|
| **Tax provider** | tax per shipping country | `server/hooks/tax.ts` |
| **Payment provider** | "Demo Pay": a pretend gateway, on its own page or as card fields inside checkout | `server/hooks/payments.ts`, `server/screens/pay.ts`, `server/screens/checkout-payment.ts` |
| **Shipping provider** | a flat rate at checkout and shipment booking | `server/hooks/shipping.ts` |
| **Stock transfers** | quotes, books and cancels transfers between the merchant's locations | `server/hooks/shipping.ts` |
| **Delivery updates** | reports in transit, delivered … for orders and transfers (a demo card on Settings) | `reportDelivery()` in `server/hooks/shipping.ts` |
| **Checkout fields + validation** | a "Gift wrap" checkbox and message, checked before the order is placed | `package/app.json` `checkoutFields`, `server/hooks/checkout.ts` |
| **Discounts** | 5% off for 3 items or more | `server/hooks/checkout.ts` |
| **Order events** | `orders/paid` adds a timeline note and a tag through the Admin API | `server/hooks/orders.ts` |
| **Lifecycle and privacy** | install, update, uninstall and erase | `server/hooks/lifecycle.ts` |
| **Dashboard screen** | a Settings page under the app in the sidebar | `server/screens/settings.ts` |
| **Dashboard card** | "Care instructions" on the product page, saved with the page (a metafield) | `server/screens/product-card.ts` |
| **Dashboard actions** | "Add a timeline note" in an order's menu and the orders list's bulk bar | `server/screens/order-note.ts` |
| **Storefront block** | a banner the merchant places in the editor; it calls the server through the app proxy | `package/blocks/banner/`, `server/proxy.ts` |
| **Storefront embed** | a site-wide announcement bar | `package/embeds/announcement/` |
| **Pixel** | product views and completed checkouts, after consent | `package/pixels/events.js` |

The package passes Shintro's app check with 0 errors and 0 warnings, and the signing code is tested
against Shintro's own examples (`deno task test`).

## Files

```
package/                  what you upload (zip it with `deno task pack`)
  app.json                the manifest: everything Shintro needs to know about the app
  blocks/<name>/          storefront blocks: block.liquid, schema.json, style.css, script.js
  embeds/<name>/          site-wide storefront widgets (same files)
  pixels/<name>.js        sandboxed analytics code
  locales/<lang>.json     store and listing text; <lang>.schema.json: editor labels
  assets/logo.svg         required (how to prepare it: https://shintro.com/app-logo/); also cover.svg, screenshots
server/                   your server: Shintro calls it, and it calls Shintro
  main.ts                 the routes
  shintro.ts              signatures: hooks, the proxy, ID tokens, Admin API (+ shintro_test.ts)
  api.ts                  the Admin API client
  store.ts                the app's own data (Deno KV), per store
  hooks/                  one file per area: tax, payments, shipping, checkout, orders, lifecycle
  screens/                dashboard screens, cards, dialogs, checkout frame, Demo Pay's page, screen API
  static/                 kit.css + kit.js (the Shintro dashboard look and bridge), fonts
docs/
  app-types.md            every kind of app Shintro supports, with its recipe, and what isn't possible yet
  design.md               the brand and the dashboard look: read before building a screen
  couriers.md             courier apps: order rates and bookings, stock transfers, delivery updates
  apps-guide.md           Shintro's full app guide (the reference)
  apps-llms.txt           the same, condensed for AI tools
  themes-llms.txt         the theme format, which blocks and embeds follow
internal/                 internal apps (Shintro's own, run inside Shintro): see internal/README.md
  example-crm/            a complete one in the standard layout, to copy
  types/worker.ts         Shintro's app runtime types (generated from Shintro: don't edit)
  shared/                 the screen kit (generated from Shintro: don't edit)
llms.txt                  start here if you build with an AI assistant
```

## Internal apps

Shintro's own apps run inside Shintro (a Deno Worker per app) instead of on your server: same manifest, same
hooks, but code instead of HTTP. Write one in `internal/` (copy `internal/example-crm/`), type-check it with
`deno task check:internal`, and hand the folder to Shintro (`apps/<handle>/`). `internal/README.md` has the
rules: the merchant's keys sealed per store, 10-second calls, no background jobs, screens on the screen kit.

## Run it

You need [Deno](https://deno.com) 2, a Shintro store where you're the owner, Full access or Developer,
and a plan that includes private apps.

1. **Expose your machine over https.** Shintro only calls public https addresses on port 443. While
   developing, use a tunnel: `cloudflared tunnel --url http://localhost:8000` or
   `ngrok http 8000`. Note its address, e.g. `https://abc.trycloudflare.com`.
2. **Name your app.** In `package/app.json`:
   - set `handle` (unique on Shintro, never changes);
   - set `developer`;
   - set `url` to the tunnel's address (origin only, no path);
   - set `listing.support` and `listing.privacy`;
   - set how stores find it: `listing.categories` (what it does), `listing.markets` (only the countries
     it works in; `["*"]` for anywhere) and, when it's for one kind of store, `listing.industries`
     (product taxonomy categories one or two levels deep, e.g. `["fb"]` for food; docs/apps-guide.md,
     "The listing is how stores find the app");
   - put the same origin in `csp.connect`.

   In `package/pixels/events.js`, set `ENDPOINT` (the tunnel's address + `/pixel`).
3. **Pack:** `deno task pack` writes `dist/<handle>-<version>.zip`.
4. **Upload:** in your store, go to Apps › Private apps › Add private app and pick the zip. The app
   check runs, and any error is listed with its file, line and fix. Shintro then shows the app's
   **shared secret** once.
5. **Configure the server:** copy `.env.example` to `.env`, then set `APP_HANDLE`, `APP_SECRET` (the
   shared secret) and `APP_URL` (the tunnel). Then run `deno task dev`.
6. **Install it in test mode.** The install screen lists what the app asks for: hooks and their fields,
   scopes, checkout fields and the pixel. In test mode, every delivery says `test: true` and Demo Pay
   only takes test payments.
7. **Try each piece:**
   - **Settings:** open the app in the sidebar. Add a tax rate (e.g. `PK`, 18%), a shipping rate in
     your store's currency, and a banner text, then Save.
   - **Providers:** in Settings › Apps & providers, pick the app for tax, shipping and payments. Demo
     Pay also shows in Settings › Checkout.
   - **Checkout:** place an order. You get the app's rate, tax and gift-wrap field, 5% off for 3 items
     or more, and Demo Pay (Pay or Decline on its page).
   - **Orders:**
     - The paid order gets a timeline note and the `starter-app` tag.
     - Its More actions menu has "Add a timeline note".
     - Fulfilling it without a tracking number books a shipment.
   - **Transfers:**
     - In Products › Transfers, make a transfer and pick the app in **Ship with**.
     - **Get estimate**, then **Book and ship**: the tracking number, label and cost come back, and
       **View in <app>** opens the app.
     - Cancel works only within the demo courier's two hours.
   - **Delivery updates:** on the app's Settings screen, send **Delivered** for an order's or a
     transfer's tracking number. The order shows it and the customer is emailed; the transfer is
     received automatically.
   - **Products:** a product page shows the "Care instructions" card. Edit it and Save with the page.
   - **Storefront:** in Online store › editor, add the "Starter banner" block to a section that takes
     app blocks, and switch on "Announcement bar" in App embeds.
   - **Send test event:** on the app's page in Apps, it sends any hook's sample payload, signed. It
     shows what Shintro made of your answer: accepted, blocked, changed, invalid (and why) or timeout.
8. **Change and repeat.** Raise `version` in `app.json` on every upload. A version that asks for
   nothing new reaches stores at once. One that asks for more (a scope, hook, required field, pixel
   field, checkout field or checkout embed) waits for the merchant's Update button. A new optional
   scope (`optionalScopes`) is only offered: the merchant turns it on when they want.

`deno task test` runs the signing tests.

## How Shintro and your app talk

| Direction | What | Security |
|---|---|---|
| Shintro → you | **Hooks**: `POST <url><path>` with a JSON envelope (`id`, `topic`, `phase`, `store`, `test`, `data`) | HMAC signature + timestamp (`verifyHook`) |
| you → Shintro | **Admin API**: `https://shintro.com/appApi/api/<route>` | HMAC signature per request (`api.ts`); no OAuth, no tokens |
| dashboard → you | **Screens and embeds**: your pages in a sandboxed iframe, `?id_token=<jwt>&language=&theme=` | the ID token (HS256, 60 s), sent to your API in `X-Shintro-Id-Token` |
| store → you | **App proxy**: `https://<store>/apps/<handle>/<path>` → `<url>/proxy/<path>` | HMAC signature with store and customer (`verifyProxy`) |
| checkout → you | **Checkout frames**: your page under your payment method or courier rate | the bridge; it only talks to the origin `init` came from |
| Shintro → shoppers | **Blocks, embeds, pixels**: your Liquid, CSS and JS from the package, run by Shintro | scoped CSS, reviewed scripts, sandboxed pixels |

The shared secret signs all of it. Keep it on your server only; rotate it in the app's page (the old
one keeps working for 24 hours, and signatures arrive comma-separated in the meantime).

## Building each kind of app

**[docs/app-types.md](docs/app-types.md) is the catalogue**: every app type Shintro supports, with what
to declare, the hooks and fields, the answers and the pitfalls. Its other sections cover exactly what
the Admin API can read and write, and what isn't possible yet. Here are the main areas in short.

The reference for every hook (input, answer, limits and a sample) is `docs/apps-guide.md` (§ Reference),
and its condensed form is `docs/apps-llms.txt` §12 and on.

### 1. Storefront blocks (the merchant places them in the editor)

A block is a folder `package/blocks/<name>/`, built like a theme block (see `docs/themes-llms.txt`):

- **`schema.json`:** the block's name and its settings, which become editor fields.
  - Labels are `t:` keys of `locales/<lang>.schema.json`; defaults are `t:` keys of
    `locales/<lang>.json`.
  - Setting types and rules are the theme's.
  - Add `"queries"` to read data: `{ "items": { "source": "content.<type key>", "sort": { … }, "limit": 10 } }`.
    Sources are your own `contentTypes`, products, collections or pages.
- **`block.liquid`:** the markup. The root element prints `{{ block.editor_attributes }}`. Objects:
  - `block.settings`;
  - `app.settings`: your install data, set with `PUT /install-data` and public (no secrets);
  - `queries.<name>`;
  - the page's objects: `product`, `collection`, `cart`, `shop`, `request`, `localization` …;
  - shopper text: `{{ block.settings.heading | editable: 'heading' }}` or `{{ 'key' | t }}`;
  - money: `| money`.
- **`style.css`:** scoped to `[data-app="<handle>"]` automatically.
  - Use the theme's variables (`docs/design.md` §4) and logical CSS.
  - No `@import`, `@font-face` or `@keyframes`.
- **`script.js`:** a module, once per page that has the block.
  - Never on account and order pages, never in checkout.
  - It calls your server through the app proxy (`fetch("/apps/<handle>/…")`, `"proxy": true`).
- **List it** in `app.json` `blocks` (or omit `blocks` to offer every folder). The type is
  `app:<handle>/<name>`. Merchants add it to any section that takes app blocks.
- **Site-wide widgets** (chat bubbles, announcement bars) are `embeds/<name>/` with the same files.
  List them in `embeds.storefront` (`body.start` or `body.end`); the merchant switches them on in
  the editor's App embeds. `head` puts an embed's `<meta>` and `<link>` tags (a search engine's
  verification tag) in the page's `<head>`, and nothing else.
- **Forms that save shopper input** (reviews, testimonials, questions):
  - declare a content type with `"acceptsSubmissions": true`;
  - post the form to `/__shintro/action` with `_action=content:create` and `_type=app_<handle>_<key>`;
  - entries wait for approval, and you list and approve them with the Admin API
    (`/content/<key>/entries`).

### 2. Checkout and other places in the shopper's journey

Your code never runs on checkout's own page. What you can do there today:

| Goal | How |
|---|---|
| Ask the shopper something (gift message, delivery date, PO number) | `checkoutFields` (`text`, `date`, `choice`, `checkbox`). Shintro draws and checks them; the order keeps `checkoutFields["<handle>.<key>"]` |
| Stop an order with a message | `checkout/validate` (pre): `{ action: "block", message }` |
| Discounts | `discounts/calculate` (pre): order, line or shipping discounts |
| Change what's in the cart (bundles, free gifts) | `carts/transform` (pre, one app per store) |
| Limit what can be added | `carts/add-line` / `update-line` / `remove-line` (pre) |
| Rename, reorder or hide shipping rates | `shipping/customize` (pre) |
| Check addresses, or suggest them as the shopper types | the `address` provider: `address/check`, and/or `address/suggest` + `address/place` |
| Fraud screening | the `fraud` provider (`checkout/risk`) |
| Card fields or wallet buttons on checkout | **checkout embeds** (payment apps): `payment.method` under your method, `form.header` for express buttons. Switched on with `PUT /checkout`; the bridge is in `server/screens/checkout-payment.ts` and the guide §7 |
| Courier options under the rate (time slot, pickup point) that change the price | **checkout embed** `shipping.rate` + `quote.options` in `shipping/rates`; example `server/screens/rate-options.ts`, docs/couriers.md |
| Sign in to another service (OAuth) from a screen | `kit.open(url, true)` from a click: the dashboard opens it outside the sandbox. Start link, `state`, PKCE and server-side tokens: the guide's "Signing in to another service (OAuth)" |
| Sell the merchant stock (a wholesaler, a sourcing service) | the `supplier` provider: `suppliers/order` (pre), plus `suppliers/quote` and `suppliers/cancel`; the guide's "Supplier apps" |
| Charge the merchant for what you can't price ahead (goods, freight) | an invoice: `invoices.terms` and the scope `write_app_invoices` in `app.json`, then `POST /billing/invoices`, paid from their Shintro balance once they approve; `billing/invoice-updated` says when; the guide's "Invoices to stores" |
| Keep the merchant's books: all they pay Shintro | the scope `read_shintro_invoices`: `shintro-invoices/paid` and `shintro-invoices/credited` (post), `GET /shintroInvoices` |
| After the order | post hooks (`checkouts/completed`, `orders/created`, `orders/paid` …) and the `checkout_completed` pixel event |

These checkout embed targets are accepted in `app.json` but **not drawn yet**: `form.footer`,
`summary.footer`, `shipping.rate` (carriers) and `order-status` (the thank-you page). Declaring them
is fine; they'll show once Shintro draws them, and they count as "asking for more" in an update.
Account and order pages render blocks' Liquid only, without `script.js`.

### 3. Dashboard: screens, cards, actions

- **Screens** (`screens[]`): full pages under your app in the sidebar.
- **Cards** on record pages (`embeds.dashboard`):
  - targets: `<record>.form.header`, `.form.footer` or `.sidebar`;
  - records: `order`, `product`, `customer`, `collection`, `draft-order`;
  - a card's edits join the page's save bar (`dirty` → `save` → `saved` / `save-failed`).
- **Menu actions:** `<record>.menu` opens your page in a dialog.
- **Bulk actions:** `<list>.bulk` (`orders`, `products` …) opens a dialog with up to 250 selected ids.
- **Your pages:**
  - They run sandboxed as an opaque origin (no cookies, no storage); keep state on your server.
  - Allow framing by Shintro (`frame-ancestors https://shintro.com`).
  - Answer CORS on your API, since their requests come from `Origin: null`.
  - Bridge messages: `toast`, `title`, `loading`, `navigate`, `close`, `resize`, `reload`.
- **Look:** build on `server/static/kit.css` + `kit.js`, so your pages look like Shintro's own.
  Read `docs/design.md`.
- **Page editor embeds** (`embeds.editor`: a side panel, menu actions) are accepted in `app.json` but
  not drawn yet.

### 4. Providers: doing a job for the store (tax, payments, shipping …)

A provider implements a **contract**:

- list the module in `provides`;
- subscribe to **every** required hook of the contract, and each optional group whole;
- add the contract's scopes and options.

The merchant picks it in **Settings › Apps & providers** (payment apps also in Settings › Checkout).
When it fails, the contract decides what happens.

| Module | Chosen per | Required hooks | On failure |
|---|---|---|---|
| `tax` | market | `tax/calculate` | Shintro's tax takes over |
| `payments` (several) | store | `payments/start`, `confirm`, `check`, `refund` (+ `capture`/`void`, + `vault`/`charge`/`revoke`) | the step is refused |
| `shipping` (several) | store | `shipping/rates` (+ `shipping/book`) | Shintro's rates take over |
| `fulfilment` (3PL) | location | `fulfillments/request`, `fulfillments/cancel` | the merchant fulfils |
| `stock` | location | `inventory/levels` | Shintro's stock |
| `e-invoicing` | market | `e-invoices/issue` | the queue retries |
| `fraud` | store | `checkout/risk` | checkout goes on |
| `address` | store | `address/check`, and/or `address/suggest` + `address/place` | the built-in form checks; Shintro's suggestions on plans with them |
| `rates` (exchange) | store | `exchange-rates/fetch` | Shintro's rates |
| `messages` (email, SMS, WhatsApp) | channel | `messages/send` | Shintro's email |
| `gift-cards` | store | `gift-cards/issue`, `check`, `redeem` | Shintro's gift cards |
| `b2b-terms` | store | `companies/terms`, `companies/credit-check` | Shintro's terms |
| `search` | store | `search/query` | Shintro's search |
| `translation` | store | `translations/translate` | the step is refused |

**Payments in short:**

1. `payments/start` → redirect or post the shopper to your gateway, or answer `embedded` for checkout's
   frame.
2. Your gateway's webhook reaches **your** server, which settles the session with
   `POST /payments/sessions/:id/resolve` or `/reject`.
3. The shopper returns → `payments/confirm`.
4. No answer → `payments/check` every 5 minutes for 24 hours.
5. Refunds go through `payments/refund`, once per `idempotencyKey`.

`provides[].currencies` decides which orders see you, and `methods` puts card-brand marks on your
checkout card. Never charge a `test: true` session.

### 5. Reacting to what happens in the store

- **Post hooks** (told after the change) for products, collections, inventory, carts, orders,
  payments, fulfilments, returns, refunds, drafts, customers, companies, gift cards and subscriptions.
  - They come **at least once and in any order**: drop repeats by the delivery `id`, and order by
    `recordVersion`.
  - Answer 2xx within 5 s, then work. Failed tries are retried after 1, 2, 5, 10, 30, 60 and 120
    minutes.
- **Pre hooks** (asked before the change) can block it or change it: `products/create`, `orders/cancel`,
  `refunds/create`, `customers/delete` … Answer within 2 s; when unsure, `allow`.
- **Fields:** each webhook lists the **fields** it needs (`cart.lines.price`; arrays add no segment).
  - Only fields the merchant approves arrive, and an unticked optional field is absent.
  - Personal fields (names, emails, addresses) need a `reason`, and then `listing.privacy`.

### 6. Your data

| Kind | For | API |
|---|---|---|
| **Install data** | ≤ 16 KB JSON per install; public (blocks and pixels read it) | `GET`/`PUT /install-data` |
| **Metafields** | typed fields of yours on products, customers, orders, collections | declare in `metafields`; `PUT /metafields`; read back on the record as `metafields` |
| **Content types** | your own records (reviews, FAQs); blocks query them | declare in `contentTypes`; `/content/<key>/entries` |
| **Your database** | secrets, API keys, history, anything private | yours; erase it on `privacy/*` and `app/uninstalled` |

### 7. Pixels (analytics)

`pixels/<name>.js` runs in a hidden sandboxed iframe, only after the shopper accepts the consent banner.
It can only call the origins in `csp.connect`.

- Subscribe with `shintro.analytics.subscribe("product_viewed" | … | "all_events", fn)`.
- Each event carries only the fields the merchant approved.
- The 9 events are in the guide (§ Pixel events).

### 8. Charging for your app

Add `pricing` to `app.json`: a one-time price, monthly or yearly (with `trialDays`), and/or usage up to
a monthly `cap`. Amounts are in your currency's minor units.

- The merchant approves the price on install, and it's billed with their Shintro plan.
- Report usage with `POST /billing/usage { amount, description, key }`, once per key.
- Your share is paid into your Shintro store's balance.

## Before you ship

- [ ] Every request from Shintro is verified: hooks, the proxy, ID tokens, and replays refused.
- [ ] Pre hooks answer within their timeout with JSON that fits the answer schema exactly (unknown
      keys are refused). Shopper text is plain text in the shopper's language.
- [ ] Post hooks answer 2xx fast, dedupe by delivery id, and survive any order.
- [ ] Every money-moving or outside-world action is once per `idempotencyKey`.
- [ ] `test: true` does nothing real.
- [ ] Lifecycle and privacy events are honoured: erase means erase.
- [ ] Fields, `reads` and scopes are the fewest you need (every event's scope included); personal fields have reasons.
- [ ] Screens look like the dashboard (`docs/design.md`), in light and dark, English and Arabic (RTL).
- [ ] Blocks follow the theme's tokens, every text is a setting or `| t`, and the CSS is logical.
- [ ] `deno task pack`, upload, 0 errors; Send test event on every hook you handle.
- [ ] Secrets only on your server: not in install data, checkout `config` or block markup.

## Limits

| What | Limit |
|---|---|
| Pre hooks | 2 s (checkout's share a 3 s budget); payments, booking, 3PL and e-invoicing get 15 s |
| Pre-hook answers | 256 KB |
| Post hooks | 5 s per try |
| Admin API | 240 calls a minute per app and store; 1 MB bodies; timestamps within 300 s |
| App proxy | 5 s, 1 MB, 60 a minute per shopper |
| ID tokens | 60 s |
| Install data | 16 KB |
| Package | 5 MB, 500 files, 512 KB per code file |

Everything else is in the guide's Limits.

## Publishing on the App Store

Private apps run only on the store that uploaded them. To list an app for every Shintro store, send
the zip to Shintro: public apps are uploaded and reviewed by Shintro's team (Platform › Apps).
