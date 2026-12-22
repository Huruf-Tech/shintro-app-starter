# Every kind of Shintro app, and how to build it

Every app is a mix of the same building blocks. This file has three parts:

1. The building blocks.
2. A catalogue of app types, each with its recipe.
3. What the Admin API can do, and what isn't possible yet.

`docs/apps-llms.txt` has the exact reference (every hook's input fields, answer schema, limits and
samples). Look a hook up there before you write its handler: answers are checked exactly, and an
unknown key or a value over its limit is refused.

## 1. Building blocks

| Block | What it does | app.json | Starter example |
|---|---|---|---|
| **Pre hook** (broadcast) | Shintro asks every subscribed app before a step: **allow**, **block** (with a message), or **change** (some hooks) | `webhooks[{ phase: "pre" }]` | `checkout/validate`, `discounts/calculate` |
| **Provider** | The one app the merchant picked does a job: tax, payments, shipping … | `provides` + every hook of the contract | tax, Demo Pay, shipping |
| **Post hook** | Told after a change (at least once, any order) | `webhooks[{ phase: "post" }]` | `orders/paid` |
| **Admin API** | Read the store, and write what §3 lists | `scopes`, and `reads` (the fields you read) | `server/api.ts` |
| **Dashboard screen** | A full page under the app in the sidebar | `screens` | Settings |
| **Dashboard embed** | A card on a record page, a menu action, a bulk action | `embeds.dashboard` | product card, order note |
| **Checkout field** | A field Shintro draws in checkout; its value goes to `checkout/validate` and the order | `checkoutFields` | gift wrap |
| **Checkout embed** | The app's frame inside checkout (payment apps) | `embeds.checkout` | Demo Pay card fields |
| **Storefront block** | Liquid + CSS + JS the merchant places in the editor | `blocks/` + `blocks` | banner |
| **Storefront embed** | A site-wide widget at the start or end of `<body>` | `embeds/` + `embeds.storefront` | announcement |
| **App proxy** | The store's `/apps/<handle>/*` reaches your server, signed (for block scripts) | `"proxy": true` | `/proxy/hello` |
| **Pixel** | Sandboxed analytics code on shopper events, after consent | `pixels/` + `pixels` | `events.js` |
| **Content type** | The app's own records (reviews, FAQs); blocks query them; shoppers can submit | `contentTypes` | (see Reviews below) |
| **Metafield** | A typed field of the app's on products, customers, orders, collections | `metafields` | care instructions |
| **Install data** | 16 KB public JSON per install, `app.settings` in Liquid | (API) | banner text |
| **Pricing** | What installing costs; usage billing | `pricing` | (see guide §3) |

**Merge rules for broadcast pre hooks:**

- `any-blocks`: any block stops the step.
- `add-together`: discounts add up.
- `merge-changes`: operations apply together, and a conflict fails the step.
- `one-app`: one app per store.

**Providers** are linked by the merchant in **Settings › Apps & providers**. Each is linked per store,
market, location or channel, as its row in §2.1 says. When one fails, its contract decides: Shintro's
built-in takes over, the step goes on, the queue retries, or the step is refused.

## 2. Catalogue

Each recipe says what to declare, which hooks to handle, what to answer and what trips people up.
Fields are dotted paths into the hook's input (`cart.lines.total`; arrays add no segment).

- Ask only for what you use. Only approved fields arrive.
- Fields marked `[personal]` in the reference (names, emails, phones, street, city, zip, IP) need a
  `reason`, and then `listing.privacy`.

### 2.1 Providers (the merchant picks your app for a job)

#### Tax (`provides: ["tax"]`, per market)
- **Hook:** `tax/calculate` (checkout budget: 3 s shared).
- **Input:** `cart`, `shippingTotal`, `taxIncluded`, `origin`, `company?`.
- **Answer:** `{ lines: [{ line, amount, rate?, title }], shipping?: { amount, rate?, title } }`.
  - Only the cart's line ids, each once.
  - With `taxIncluded`, a line's tax is at most its total.
- **On failure:** Shintro's own tax setup takes over.
- **Example:** `server/hooks/tax.ts`.

#### Payment gateway (`provides: [{ module: "payments", currencies: [...], refunds?, label?, methods?, checkoutOrigins? }]`, several per store)
- **Scope:** `write_payments`.
- **Hooks:**
  - always all of `payments/start`, `confirm`, `check`, `refund`;
  - for authorise-then-capture, add `payments/capture` + `payments/void`;
  - for saved cards and subscriptions, add `payments/vault` + `charge` + `revoke`.
- **Start:** answer one of
  - `redirect { url }` (hosted page);
  - `post { url, fields }` (form post, ≤ 50 fields);
  - `pending` (approved in a wallet app or by bank transfer);
  - `embedded { data }` (checkout's frame; only when the input has `embedded: true`);
  - `fail { message }`.
  - `url` must be on your origin or a `checkoutOrigins` entry.
- **Settle:** your gateway's webhook reaches **your** server, which calls
  `POST /payments/sessions/:id/resolve { reference, amount?, currency? }` or `/reject`. The shopper's
  return triggers `payments/confirm`, which re-checks with the gateway and never trusts the params.
- **Refunds:**
  - Answer `done`, `failed`, or `pending` (then `POST /refunds/:idempotencyKey/resolve`).
  - `refunds: "whole"` limits refunds to the whole amount; `"none"` means refunds happen in your portal.
- **Pitfalls:**
  - `currencies` decides which orders see you.
  - `methods` are card-brand icon keys (no images of your own at checkout).
  - Never charge `test: true`.
  - Honour the `idempotencyKey` for at least 20 hours.
  - Stores may take payment before placing the order: resolve exactly the same way.
- **Example:** `server/hooks/payments.ts`; the checkout frame bridge is in
  `server/screens/checkout-payment.ts`.

#### Courier / carrier (`provides: ["shipping"]`, several per store)
- **Rates:** `shipping/rates` (non-critical, every carrier at once, checkout's 3 s budget).
  - Options under your rate (a time slot, a pickup point) that can change its price: the `shipping.rate`
    checkout embed and `quote.options` (docs/couriers.md; example `server/screens/rate-options.ts`).
  - Fields to ask for:
    - `quote.currency`, `quote.subtotal`;
    - `quote.parcel.weight` (and `length`, `width`, `height`);
    - `quote.destination.country`, `quote.destination.province`;
    - `quote.destination.city` and `quote.destination.zip`, which are personal and need a reason;
    - `quote.origin.*`.
  - Answer `{ rates: [{ id, name, description?, price, estimate?: { minDays, maxDays } }] }`, or
    `{ rates: [] }` where you don't deliver.
  - Price in `quote.currency`'s minor units.
  - Cache the courier's prices: a slow rate API makes you miss checkout.
- **Booking (optional group):** `shipping/book` (slow limits: 15 s), called when the merchant fulfils an
  order shipped with your rate and types no tracking number.
  - Fields: `order.number`, `shipment.*` (lines, weight, size, `codAmount` for cash on delivery,
    `service` = the rate id), `from.*`, `to.*` (personal), `test`, `idempotencyKey`.
  - Answer `{ trackingNumber, trackingUrl?, labelUrl?, carrier }`, with https links (the label is a
    PDF on your server or the courier's).
  - Book once per `idempotencyKey` (`book:<order>:<n>`), and use the courier's sandbox on `test`.
  - A failure fulfils the order without tracking and alerts the merchant.
- **The merchant's courier account:** a Settings screen, with the keys stored on your server.
- **Pitfalls:**
  - A store can't uninstall you while an order waits for your booking.
  - The rate's `id` comes back as `shipment.service`.
  - Shintro saves the shopper's choice as the order's `carrier: "app:<handle>"`.
- **Stock transfers (optional groups):**
  - Book shipments between the merchant's own locations with `[shipping/book-transfer,
    shipping/cancel-transfer]`, plus `[shipping/quote-transfer]` for a cost estimate with an expiry.
  - Keep the booking in your database, and give Shintro its `reference`, a `screen` and `cancel`
    (only when the courier allows cancelling).
  - No personal data. See `couriers.md` §2.
- **Delivery updates:** `POST /shipments/:trackingNumber/events` (in transit, out for delivery,
  delivered, failed, returned) for the orders (`write_fulfillments`) and transfers you booked.
  - Shintro emails customers and tells other apps.
  - A delivered transfer is received automatically.
  - See `couriers.md` §3.
- **Not possible yet:** a pickup-point or time-slot picker under your rate (`embeds.checkout`
  `shipping.rate`) is validated but not drawn. Rates should therefore not depend on a choice the
  shopper can't make.
- **Example:** `server/hooks/shipping.ts`, with all of the above (a flat rate: extend it).

#### Fulfilment / 3PL (`provides: ["fulfilment"]`, per location)
- **Scope:** `write_fulfillments`.
- **Hooks:** `fulfillments/request` (input: `order`, `location`, `lines [{ index, quantity }]`,
  `idempotencyKey`) and `fulfillments/cancel` (`order`, `reference`). Both have the slow limits.
- **Answers:**
  - request: `accepted { reference }` or `rejected { message }`;
  - cancel: `cancelled` or `failed { message }`.
- **When you ship:** call `POST /orders/:id/fulfill { trackingNumber?, carrier?, trackingUrl? }`. It
  marks an open, unfulfilled order fulfilled and emails the customer.
- **On failure:** the merchant fulfils by hand.

#### Stock source / ERP / WMS (`provides: ["stock"]`, per location)
- **Hook:** `inventory/levels`.
  - Input: `location`, `variants [{ productId, variantId, sku? }]` (≤ 250).
  - Answer: `{ levels: [{ variantId, available }] }`, only for the variants asked.
- **To push changes instead:** `POST /inventory/adjust` (by difference; `write_inventory`) or a bulk
  inventory import.
- **On failure:** Shintro's own stock.

#### E-invoicing (`provides: ["e-invoicing"]`, per market)
- **Hook:** `e-invoices/issue` (slow).
  - Input: `order`, `market`, `seller.name`, `seller.taxId?`, `idempotencyKey`
    (`einvoice:<order>:invoice`).
  - Answer: `issued { number, url?, qr? }`, `pending` or `failed { message }`.
- **Pending or failed:** the queue asks again with the same key. Issue one invoice per key.

#### Fraud (`provides: ["fraud"]`, per store)
- **Hook:** `checkout/risk`.
  - Input: `order`, `client.ip` and `client.userAgent` (personal).
  - Answer: `{ risk: low|medium|high, recommendation: accept|review|cancel, message? }`.
- Staff see the recommendation; it doesn't cancel on its own.
- **On failure:** the order goes on.

#### Addresses: checking and suggesting (`provides: ["address"]`)
One job or both: checking (`address/check`), suggesting (`address/suggest` + `address/place`, together).
- **Checking:** `address/check`.
  - Input: `address` (personal), `language`.
  - Answer: `valid`, `invalid { message }` or `corrected { suggestion, message? }`.
- **Suggesting** while the shopper types in Address at checkout. A store whose plan lacks Shintro's
  suggestions gets them from your app (its own provider and key); your app is used on every plan.
  - `address/suggest`: input `query` (3+ characters, personal), `country`, `language`, `session`.
    Answer `{ suggestions: [{ id, text, secondary? }] }`, up to 5; `[]` when nothing fits.
  - `address/place`: input `id` (one of yours), `language`, `session`. Answer `{ address: { address1,
    address2?, city, province?, zip?, country? } }`; checkout fills the form with it.
  - **Pitfalls:** it's called as the shopper types (after a pause): answer fast, cache what you can.
    `session` is one typing session (typed, then picked), for providers that bill by session.

#### Exchange rates (`provides: ["rates"]`)
- **Hook:** `exchange-rates/fetch`.
  - Input: `base`, `currencies`.
  - Answer: `{ rates: { USD: 0.0036, … } }`, a rate for every currency asked.

#### Messaging: SMS, WhatsApp, email (`provides: [{ module: "messages", channels: ["sms", "whatsapp"] }]`, per channel)
- **Hook:** `messages/send`.
  - Input: `channel`, `kind`, `language`, `to.*`, `subject?`, `text`, `html?`, `orderId?` (personal).
  - Answer: `sent`/`queued { id? }` or `failed { message }`.
- **Pitfalls:**
  - Sign-in codes go through you: answer fast.
  - Shintro writes the text: send it as given.
  - On failure, email falls back to Shintro's own; other channels aren't sent.
- To also react to what was sent, subscribe to `messages/sent` (post).

#### Gift cards (`provides: ["gift-cards"]`)
- **Hooks:**
  - `gift-cards/issue` → `{ id, code, last4, balance }` (Shintro shows the code once);
  - `gift-cards/check` → `valid: true { id, last4, balance, currency, expiresAt? }` or
    `valid: false { message }`;
  - `gift-cards/redeem` → `redeemed { amount, balance }` or `failed`.
- Issue and redeem carry an `idempotencyKey`.
- **On failure:** Shintro's own gift cards.

#### B2B payment terms (`provides: ["b2b-terms"]`)
- **Hooks:**
  - `companies/terms` → `{ terms: none|due_on_receipt|net_7…net_90, dueInDays? }`;
  - `companies/credit-check` → `approved: true { remaining? }` or `approved: false { message }`.
- **Input:** `company`, `location`, `amount`, `currency`.

#### Search (`provides: ["search"]`)
- **Scope:** `read_products`.
- **Hook:** `search/query`.
  - Input: `query`, `language`, `currency`, `market?`, `filters?`, `limit`, `page`.
  - Answer: `{ products: [ids, best first], total, suggestions? }`.
- **To keep an index:** post hooks `products/create|update|delete` and `inventory/changed`, plus a first
  sync through the Admin API (`GET /products`, or a bulk export).

#### Translation (`provides: ["translation"]`)
- **Hook:** `translations/translate`.
  - Input: `from`, `to`, `texts [{ key, text, format: plain|markdown|html }]`.
  - Answer: `{ texts: [{ key, text }] }`, only the keys asked.
  - Keep markup and placeholders intact.
- **On failure:** the step is refused (the merchant translates by hand).

### 2.2 Checkout and cart logic (broadcast pre hooks)

Use `"critical": false` unless blocking the step on your failure is truly right.

| App | Hook | Answer |
|---|---|---|
| Promotions, tiered or volume discounts, BOGO | `discounts/calculate` | `{ discounts: [{ title, target: order|lines|shipping, lines?, amount, combines }] }` (≤ 20; goods ≤ subtotal; shipping ≤ shippingTotal) |
| Bundles, free gifts, price overrides | `carts/transform` (one app per store) | `{ operations: [merge { lines, title, price } \| expand { line, items } \| update { line, title?, price? }] }` |
| Purchase limits, min/max quantity, B2B rules | `carts/add-line`, `update-line`, `remove-line` | `allow` / `block { message }` |
| Age check, PO box ban, delivery-date rules | `checkout/validate` (+ `checkoutFields`) | `allow` / `block { message }` |
| Rename, sort or hide shipping rates | `shipping/customize` | `{ operations: [hide \| rename \| move] }` |
| Questions at checkout (gift note, date, PO number) | `checkoutFields` (`text`, `date`, `choice`, `checkbox`) | the order keeps `checkoutFields["<handle>.<key>"]` |

`message` is plain text in the shopper's language (`cart.language`). Ask for only the cart fields you
use.

### 2.3 Catalogue, orders and operations

| App | How |
|---|---|
| **Product rules** (auto-tagging, SEO titles, required fields) | `products/create` / `products/update` (pre, batched ≤ 100): per product `allow`, `block`, or `change` with `set` (title, description, vendor, productType, seoTitle, seoDescription), `set-status`, `add-tag`, `remove-tag`. Answer `{ results: [...] }`, one per product, in order |
| **Guards** (prevent deletes, cancellations, refunds, edits) | `products/delete`, `collections/*`, `inventory/adjust|transfer|receive`, `orders/cancel`, `orders/edit`, `refunds/create`, `returns/request`, `drafts/complete`, `customers/*`, `companies/*`, `subscriptions/*` (pre): `allow` / `block` |
| **Catalogue sync / importer** (PIM, supplier feed) | `POST /products`, `PATCH /products/:id` (send `stockWas` with variants), `POST /collections`, or a bulk import (JSON Lines ≤ 5 000 lines); `write_products` |
| **Inventory sync** | `POST /inventory/adjust` (by difference), bulk import `inventory`, post hooks `inventory/changed` and `inventory/low`; or the `stock` provider |
| **ERP / accounting / order export** | post hooks (`orders/created`, `orders/paid`, `refunds/created`, `fulfillments/*` …) + `GET /orders` or a bulk export; write back with order events, notes and tags |
| **Fulfilment notifications, tracking** | `POST /orders/:id/fulfill`; post hooks `fulfillments/fulfilled`, `tracking-updated` and `delivered` (Shintro's own) |
| **Dashboard tools** (print, export, bulk edit) | `embeds.dashboard` `<list>.bulk` / `<record>.menu` dialogs, plus Admin API calls from your server |
| **Reports** | a `screens` page reading `GET /orders` etc. (≤ 250 a page; bulk export for more) |

### 2.4 Customers and marketing

| App | How |
|---|---|
| **Reviews, testimonials, Q&A** | a `contentTypes` entry with `acceptsSubmissions: true`; a block whose form posts to `/__shintro/action` (`_action=content:create`, `_type=app_<handle>_<key>`); a block that `queries` `content.<key>`; a moderation screen using `/content/<key>/entries` |
| **Email / SMS marketing sync** | post hooks `customers/create|update|delete`, `orders/paid`, `checkouts/completed`; respect `acceptsMarketing`; tag customers with `POST /customers/:id/tags` |
| **Loyalty / VIP tiers** | post hooks on orders + customer tags and notes; a block for the storefront; discounts through `discounts/calculate` |
| **Analytics, ads pixels** | `pixels` (9 events, approved fields only, after consent, `csp.connect` only) and post hooks for server-side conversions |
| **Sales channels: Facebook & Instagram, TikTok, marketplaces** | app.json `channel { name, screen }`: an item under Sales channels and a switch on every product (key `app:<handle>`); register the store's product feed on the network, one per market and language (`<shop url>/feeds/products.xml?market=&language=&channel=app:<handle>`; the network fetches it on a schedule), and optionally push quick price/stock changes on `products/update` (post); never upload a whole catalog yourself. Shoppers buy on the store. Guide §7 "Sales channel apps" and "Product feeds" |
| **Chat, support, pop-ups** | a storefront embed (`body.end`) + the app proxy for data; a dashboard screen for the inbox |
| **Subscriptions** | subscriptions run on Shintro's selling plans; apps take part through `subscriptions/*` (pre to block, post to react), and payment apps through `payments/vault|charge|revoke` |
| **B2B** | `companies/*` hooks and the `b2b-terms` provider |

### 2.5 Storefront features

A block is for something the store can't do with built-in blocks: your data, your service or a
widget. Blocks follow the theme's tokens (`docs/design.md` §4). Data comes from:

- `app.settings` (install data);
- `queries` on your content types, products, collections or pages;
- the page's objects (`product`, `collection`, `cart`, `customer` on account pages);
- your server through the app proxy (script.js).

Scripts never run in checkout or on account and order pages. Merchants add blocks in the editor
wherever a section accepts app blocks, and switch on site-wide embeds in App embeds.

## 3. The Admin API: exactly what it can do

`https://shintro.com/appApi/api`, signed (see `server/shintro.ts`).

**Read** (with the read scope): `GET /<resource>` and `GET /<resource>/:id` for
`products`, `collections`, `inventory`, `orders`, `drafts` (draft orders, `read_orders`), `customers`,
`companies`, `discounts`, `giftCards`.

- Lists: `limit` ≤ 250, `offset`, `sort[field]=1|-1`, `filters[field]=…`, `search=<text>` (products by
  title, SKU or barcode; orders by number or email; customers by email or name; collections, companies,
  discount codes).
- Every record has `adminUrl` (its dashboard page); orders also `statusUrl` (the order status page, a
  secret link) and `fulfillment` (tracking and delivery events).
- Also: `GET /shop`, `GET /markets` (`read_markets`), `GET /billing`, `GET /install-data`,
  `GET /content/<key>/entries`, `GET /payments/sessions/:id`, `GET /bulk/:id`.

**Write:**

| Route | Scope |
|---|---|
| `POST /products`, `PATCH /products/:id`, `POST /collections`, `PATCH /collections/:id` | `write_products` |
| `POST /inventory/adjust` | `write_inventory` |
| `POST /orders/:id/events`, `/note`, `/tags`; `PATCH /orders/:id` (an unfulfilled order's address in the same country, or email) | `write_orders` |
| `POST /orders/:id/cancel` `{ reason?, restock?, notify?, key }` | `write_cancellations` |
| `POST /orders/:id/refunds` `{ amount, reason?, method?, restock?, key }` (moves money: the owner approves) | `write_refunds` |
| `POST /drafts`, `PATCH /drafts/:id`, `POST /drafts/:id/invoice`, `POST /drafts/:id/complete` `{ paid, key }` | `write_draft_orders` |
| `POST /discounts`, `PATCH /discounts/:id` | `write_discounts` |
| `POST /orders/:id/fulfill` | `write_fulfillments` |
| `POST /shipments/:trackingNumber/events` (delivery updates for shipments you booked) | `write_fulfillments` for orders; none for transfers |
| `POST /customers/:id/tags`, `/note` | `write_customers` |
| `POST /payments/sessions/:id/resolve` / `reject`, `POST /refunds/:key/resolve` | `write_payments` |
| `PUT /metafields`, `PUT /install-data`, `PUT /checkout`, content entries | your own |
| `POST /billing/usage` | your own |
| `GET` / `PUT /billing/sponsorship` (a sponsored plan discount: the store qualifies or no longer does) | your own |
| `POST /bulk/exports`, `POST /bulk/imports?resource=products|inventory` | the resource's scope |

Some scopes in the scope table have **no route yet**:

- `write_gift_cards`, `write_subscriptions`, `write_content`, `write_translations`, `write_companies`;
- the reads of `read_shipping`, `read_content` (pages, blogs, menus), `read_translations`,
  `read_subscriptions`.

Creating customers or store credit through the API isn't possible either. Don't ask for a scope you
can't use: it makes the install screen longer, and the app's Access record shows the merchant (and
Shintro's review) every scope it holds but never uses.

- **One permission, both ways:** a scope covers reading its data and being sent its events
  (`read_orders` for `orders/*` …), so every event you subscribe to needs its scope too. Within a
  scope, `reads` lists the fields you read (`orders.*`, `orders.shippingAddress.*`, `orders.email`):
  answers hold only those (apps-guide.md, "Permissions: scopes and fields").
- **Optional scopes:** put the ones your app works without in `optionalScopes`. The merchant ticks them
  at install and can switch them off later; `app/updated` (its `install.scopes`) tells you what you hold.
- **Money actions** (refunds, cancellations, completing a draft) take a `key`: a retry with the same key
  gets the first answer and never acts twice.
- **Everything is visible:** each write is in the store's Activity log under your app's name, and Shintro
  can suspend a scope for your app on every store (`403 suspended`, with the reason).

## 4. Not possible yet

- **Checkout embed targets** `form.footer`, `summary.footer` and `order-status`: they are validated but
  not drawn. `payment.method`, `form.header` (express buttons) and `shipping.rate` (a carrier's options
  under its rate) are drawn.
- **Editor embeds** (`embeds.editor`): validated, not drawn.
- **Your own code in checkout, or on account and order pages:** never, by design. Use checkout fields,
  hooks, checkout embeds (payments) and Liquid-only blocks.
- **Registering hooks at runtime:** they're declared in `app.json`, and changing them is a new version.
- **Reading an app metafield in a block's Liquid:** not documented yet. Use install data, a content
  type or the app proxy.
- **Orders created by a channel app** (with its channel): shoppers from a channel buy on the store, so
  those orders are the online store's for now.
- **The writes in §3 that have no route.**

When a merchant needs one of these, tell them it isn't available rather than working around it.

## 5. Checklist for a new app (for an AI agent)

1. Name the job, and pick its rows in §2. List every hook, field, scope and surface it needs, and
   nothing more.
2. Look up each hook in `docs/apps-llms.txt` (§12 index, then the hook's section): its input fields,
   answer schema, business limits, time budget and what failure does.
3. Write `package/app.json`:
   - `provides` with each contract complete;
   - `webhooks` with `path: /hooks/<topic>`, minimal `fields` and reasons for personal ones;
   - the 8 lifecycle and privacy webhooks;
   - `scopes`, `screens`, `embeds`, `checkoutFields`, `blocks`, `pixels`, `proxy`, `csp`;
   - `t:` keys in `locales/<lang>.json` for every language.
4. Write the handlers in `server/hooks/`, registered in `PRE` / `POST` (`server/hooks/index.ts`).
   - Answer exactly the schema, in minor units, with plain-text messages in the shopper's language.
   - Keep `test` and `idempotencyKey` in mind.
5. Screens: build on `page()` + the kit (`docs/design.md`). Blocks: follow `docs/themes-llms.txt`.
6. Run `deno task test` and `deno task pack`, then upload: 0 errors. Run Send test event for every hook,
   then try it in a test-mode install.
