# Building Shintro apps

An app extends a Shintro store: it checks or changes what happens at a step (pre hooks), hears what
happened (post hooks), does a job for the store (a provider: tax, payments, shipping …), reads and
writes the store through the Admin API, adds screens and buttons to the dashboard, and adds blocks,
embeds, pixels and checkout fields to the storefront.

There's **no SDK**. An external app is any web server, in any language: Shintro calls it over HTTPS
with signed JSON, and it calls Shintro's Admin API with signed requests. Everything below is plain
HTTP, JSON and HMAC-SHA256.

This guide is generated in part from Shintro's code (`deno task docs:apps`): the hook reference, the
sample payloads, the provider contracts, the scopes, the `app.json` reference, the app check's rules,
the pixel events and the limits all come from the code that enforces them, so they can't drift. The
same guide for AI tools is [llms.txt](llms.txt). The storefront serves both, at
`/apps/building-apps.md` and `/apps/llms.txt` (as it serves the themes guide at `/themes/llms.txt`).

**Every app follows the [app policy](app-policy.md)** (`/apps/app-policy.md`): what an app must do and
must never do (security, data and privacy, shoppers' consent, the storefront and checkout, money,
reliability, and Shintro's own internal apps). Shintro reviews apps against it before listing them and
when an update asks for more; when this guide and the policy disagree, the policy wins.

- [1. Overview](#1-overview)
- [2. The package](#2-the-package)
- [3. app.json](#3-appjson)
- [4. How hooks work](#4-how-hooks-work)
- [5. Receiving hooks](#5-receiving-hooks)
- [6. Calling the Admin API](#6-calling-the-admin-api)
- [7. Screens, embeds and the bridge](#7-screens-embeds-and-the-bridge)
- [8. The app proxy](#8-the-app-proxy)
- [9. Endpoints](#9-endpoints)
- [10. Lifecycle and privacy events](#10-lifecycle-and-privacy-events)
- [11. Payment apps](#11-payment-apps)
- [12. Carriers, the order lifecycle and confirmation apps](#12-carriers-the-order-lifecycle-and-confirmation-apps)
- [13. Checkout fields](#13-checkout-fields)
- [14. Blocks, embeds and pixels](#14-blocks-embeds-and-pixels)
- [15. App data](#15-app-data)
- [16. Test mode and Send test event](#16-test-mode-and-send-test-event)
- [17. Limits and errors](#17-limits-and-errors)
- [18. Internal apps](#18-internal-apps)
- [19. Sample apps](#19-sample-apps)
- [20. Before you submit](#20-before-you-submit)
- [Reference](#reference): [hooks](#hooks), [shared shapes](#shared-shapes), [provider contracts](#provider-contracts), [scopes](#scopes), [app.json](#appjson-reference), [app check](#app-check-rules), [pixel events](#pixel-events)

## 1. Overview

**Two runtimes, one contract.**

- **External apps** (`"url": "https://reviews.acme.com"`): your server. Shintro posts hooks to
  `<url><path>`, loads your screens from `<url><path>`, and forwards the app proxy to
  `<url>/proxy/…`. You call the Admin API at `https://shintro.com/appApi/api/…`.
- **Internal apps** (`"url": "shintro://<handle>"`): TypeScript in Shintro's own repo
  (`apps/<handle>/worker.ts`), run by Shintro in a sandboxed Deno Worker. Only Shintro's team
  writes them (the registry lists which handles may run). See [§18](#18-internal-apps).

Moving an app between the two means changing `url`; the hooks, answers and rules are the same.

**Your server moved?** Upload a version with the new `url`. Every store reaches you there at once
(hooks, screens, the proxy), even a store still on an older version because the new one asks for
more access and waits for the merchant's Update: what it sends stays what that merchant approved.

**Public and private.** A public app is uploaded by Shintro's admins (Platform › Apps) and listed in
the App Store. A private app is uploaded by one store (Apps › Private apps, with the Developer role,
the owner or Full access), is never listed, and runs only there. Private apps are external.
A private app is for your own store or for development, so it may have any name and handle, even with
"Shintro" in them; the naming rules ([app policy](app-policy.md) §1) apply once it's uploaded for the
App Store. A handle belongs to one app across Shintro and never changes, so end a development copy's
handle with `-dev`: the finished app's own handle then stays free.

**An app's life on a store.**

1. **Upload.** The zip is checked (the [app check](#app-check-rules)); an error refuses it. A new
   external app gets its **shared secret**, shown once (Rotate secret makes a new one; the old one
   keeps working for 24 hours).
2. **Install.** The merchant sees what it asks for (hooks and their fields, scopes, pixels, checkout
   fields), grouped by store, order and personal data, with your reasons. Optional fields can be
   unticked. Personal data, and scopes that move money, need the owner or Full access.
   `app/installed` is sent.
3. **Running.** Hooks, the Admin API, screens, blocks … all within what was approved.
4. **Updates.** A version that asks for nothing new moves stores at once (`app/updated`). One that
   asks for more waits for the merchant's **Update** button; the approved version keeps running.
   The merchant can switch optional scopes and fields on or off later from the app's page (Change
   what it can see); each change sends `app/updated`, whose `install.scopes` lists what the install
   holds now. "More" is a new scope, hook, required field, pixel field, checkout field, **checkout
   embed** (shoppers see it), or an **optional** field or scope that's new in this version (not in
   the one the store runs): the Update screen shows it ticked, and the merchant can untick it. An
   optional one the merchant turned off before stays off, and alone never holds an update. New
   dashboard embeds don't count: only staff see them, so they arrive with the update.
5. **Off and on.** `app/disabled` and `app/enabled`. Off: no hooks, blocks, pixels or API.
6. **Uninstall.** Only when off and holding no provider job. Its blocks, content, metafields and
   install data are deleted in Shintro; `app/uninstalled` and `privacy/store-erase` tell you to
   delete what you hold.
7. **Reset.** The owner (or Full access) can reset a free app from its page, handy when testing:
   uninstalled and installed again as new, with the same access and test mode, and off. You get
   `privacy/store-erase`, then `app/installed`. An internal app's own data for the store is wiped
   by Shintro (its collections) and its erase dropped, so it gets only `app/installed`.

## 2. The package

An app is a zip:

```
my-app.zip
├── app.json                 required: the manifest (§3)
├── blocks/<name>/           block.liquid, schema.json (+ queries), style.css, script.js (§14)
├── embeds/<name>/           the same files, for site-wide widgets (§14)
├── pixels/<name>.js         sandboxed customer-event code (§14)
├── snippets/<name>.liquid   shared Liquid
├── locales/                 <lang>.json (listing and block text), <lang>.schema.json (editor labels)
├── assets/                  flat: logo.svg (required), wordmark.svg, cover.svg, screenshots, icons, images
└── README.md, LICENSE, llms.txt …   allowed, ignored
```

- Anything else is `app/unknown-file`; unsafe paths are `app/path`. `assets/logo.svg` is required.
- **The App Store's look, by convention** (no `app.json` key): `assets/logo.svg` is the logo on every
  card, the app's page and the store's sidebar. Make it exactly 1024 × 1024 px
  (`width="1024" height="1024" viewBox="0 0 1024 1024"`) on a transparent background: the symbol
  only, without a name, touching the edges, with no margin, background or frame added
  ([the logo guide](https://shintro.com/app-logo/), with examples): Shintro decides how logos are shown (today mostly on a
  white tile, scaled to fit, as small as 20 px) and may change that style, so make sure it reads on light and dark.
  An external app has its own, customized logo: it may include the
  symbol of the company it works with as a part, never that company's logo alone, and never Shintro's.
  Shintro's internal apps may use the company's official symbol, with nothing added (app policy §1.2). A payment app may add
  `assets/wordmark.svg`, its full-width logo (symbol and name, on a transparent ground, drawn for a
  light background: it shows on a white plate in light and dark mode); the Payment icons block and
  checkout's payment cards show it, at the same height as the other marks, instead of the square logo.
  Every SVG in `assets/` must be inert (`app/unsafe-svg`): shapes, styles and embedded PNG/JPEG/GIF/WebP
  images only, with no scripts, `on…` handlers, `foreignObject`, entities, `@import` or references
  other than `#id`. `assets/cover.svg` (or `cover.webp`, `cover.png`; the first found) is the banner
  on the app's card and page, 2:1 (1600 × 800), with the art clear of the bottom-left corner where the
  logo sits; without one the App Store draws a plain one. A cover per language goes beside it,
  `assets/cover.<lang>.<ext>` (`assets/cover.ar.webp`, any of the three types): the App Store and your
  app's page show it in that language and the plain cover in every other, so keep a plain one
  (`app/cover-fallback` warns when there's only a language's). A screenshot named `<name>.<lang>.<ext>`
  (`assets/store.en.webp`) is swapped for the dashboard language's `<name>.ar.webp` when the package
  has it; list the default language's in `listing.screenshots`.
- Blocks, embeds, snippets and locales go through **the theme validator itself** (its Liquid, schema,
  locale and CSS rules, with the themes' rule ids): see the themes guide
  (`/themes/llms.txt`). App CSS is scoped for you, so the themes' prefix rule doesn't apply.
- Text is translated like a theme's: any `"t:<key>"` string in `app.json` is a key of the default
  language's `locales/<lang>.json` (the first of `languages`); other languages fall back to it.
- The sizes are in [Limits](#17-limits-and-errors).

Shintro's own apps are packed with `deno task app:pack <handle>` (zips `apps/<handle>/package/`, runs
the app check, writes `dist/apps/<handle>-<version>.zip`). For your own, zip the folder: the check
runs on upload and lists every finding with its rule, file, line and fix.

## 3. app.json

```json
{
  "handle": "reviews",
  "name": "t:app.name",
  "version": "1.0.0",
  "developer": { "name": "Acme", "email": "dev@acme.com", "website": "https://acme.com" },
  "url": "https://reviews.acme.com",
  "languages": ["en", "ar"],
  "listing": {
    "tagline": "t:listing.tagline",
    "description": "t:listing.description",
    "categories": ["reviews"],
    "markets": ["*"],
    "screenshots": ["assets/store.en.webp"],
    "support": "https://acme.com/support",
    "privacy": "https://acme.com/privacy"
  },
  "scopes": ["read_orders", "write_orders"],
  "webhooks": [
    {
      "topic": "orders/paid",
      "phase": "post",
      "path": "/hooks/orders-paid",
      "fields": [
        { "path": "order.id", "required": true },
        { "path": "order.lines.productId", "required": true },
        { "path": "order.email", "required": true, "reason": "To send the review request." },
        { "path": "order.customer.firstName", "required": false, "reason": "To greet the customer." }
      ]
    },
    { "topic": "app/installed", "phase": "post", "path": "/hooks/app" },
    { "topic": "app/updated", "phase": "post", "path": "/hooks/app" },
    { "topic": "app/disabled", "phase": "post", "path": "/hooks/app" },
    { "topic": "app/enabled", "phase": "post", "path": "/hooks/app" },
    { "topic": "app/uninstalled", "phase": "post", "path": "/hooks/app" },
    { "topic": "privacy/customer-export", "phase": "post", "path": "/hooks/privacy" },
    { "topic": "privacy/customer-erase", "phase": "post", "path": "/hooks/privacy" },
    { "topic": "privacy/store-erase", "phase": "post", "path": "/hooks/privacy" }
  ],
  "screens": [{ "path": "/reviews", "title": "t:screens.reviews", "icon": "tabler:star" }],
  "embeds": {
    "dashboard": [{ "target": "order.menu", "label": "t:actions.request", "screen": "/request" }],
    "storefront": [{ "target": "body.end", "name": "review-popup" }]
  },
  "contentTypes": [{
    "key": "review",
    "name": "t:types.review",
    "fields": [
      { "key": "rating", "label": "t:fields.rating", "type": "number", "required": true },
      { "key": "body", "label": "t:fields.body", "type": "textarea" }
    ],
    "acceptsSubmissions": true
  }],
  "blocks": ["reviews"],
  "proxy": true,
  "csp": { "connect": ["https://api.acme.com"] }
}
```

Every key is in the [app.json reference](#appjson-reference). The things that trip people up:

- **The listing is how stores find the app**, so fill it in truthfully (app policy §1.1):
  - `categories`: 1 to 3 of what it does (`payments`, `shipping`, `marketing` …).
  - `markets`: only the countries it really works in. A courier, a local payment method or a country's
    tax lists its countries (`["LY"]`, `["PK"]`); `["*"]` is for apps that work anywhere.
  - `industries`: who it's for, only when that's not every store: 1 to 5 categories of the product
    taxonomy the product form uses, one or two levels deep (`fb` Food & Beverages for a restaurant
    menu app, `aa-6` Jewelry, `hb-3` Personal Care). Leave it out for an app every store can use. The
    22 verticals: `ap` Animals & Pet Supplies, `aa` Apparel & Accessories, `ae` Arts & Entertainment,
    `bt` Baby & Toddler, `bi` Business & Industrial, `co` Cameras & Optics, `el` Electronics, `fb` Food
    & Beverages, `fr` Furniture, `ha` Hardware, `hb` Health & Beauty, `hg` Home & Garden, `lb` Luggage &
    Bags, `ma` Mature, `me` Media, `os` Office Supplies, `rc` Religious & Ceremonial, `se` Services,
    `so` Software, `sg` Sporting Goods, `tg` Toys & Games, `vp` Vehicles & Parts. Browse the ids below
    them in the product form's category picker.

- `url` is an **origin only** (`https://reviews.acme.com`, no path), on port 443.
- Each webhook names the **fields** it needs. Shintro sends only those the merchant approved; an
  unticked optional field is simply absent. A personal field needs a `reason`, and then the
  listing needs `privacy`.
- Every app lists **all 8 lifecycle and privacy events** as post webhooks, with no `fields`.
- A provider (`provides`) lists **every hook of its contract** (and whole optional groups), the
  contract's scopes and its options (payments: `currencies`). It works once the merchant links it: see
  "Linking a provider app".

### Pricing (paid apps)

`pricing` (optional; absent = free) declares what installing the app costs. Amounts are in the
minor units of the currency you name (cents for USD), at least one of:

```json
"pricing": {
  "once": { "amount": 4900, "currency": "USD" },
  "recurring": {
    "interval": "month",
    "price": { "amount": 900, "currency": "USD", "byCurrency": { "LYD": 4500 } },
    "trialDays": 14
  },
  "usage": { "cap": { "amount": 2000, "currency": "USD" }, "terms": "t:pricing.usage" }
}
```

- **The merchant approves the price** when installing (or with the Update button when a version
  changes it); without that approval the app isn't installed. A store pays in its Shintro billing
  currency: your `byCurrency` amount there, else your price converted at the day's rate (with the
  market's conversion settings), frozen until the next approval.
- **Billing** goes with the store's Shintro plan: the first period is prorated to the plan's next
  billing date, then a full period on each of its dates (monthly or yearly). A trial is once per store.
  One-time prices are charged once per store, ever. Uninstalling stops a recurring price at the
  period's end (no refund); reinstalling within the period charges nothing again.
- **Usage** goes with a monthly recurring price or none (not yearly): report it as it happens
  (`POST /billing/usage`, §6), never more than the cap the merchant approved per month; it's billed
  at each period's end.
- **Only through `pricing`:** what merchants pay for the app goes through this, billed by Shintro;
  no other charges for its use ([app policy](app-policy.md) §7.1). What the app buys for them (goods,
  freight) can be invoiced: "Invoices to stores", below.
- **Revenue share:** Shintro keeps a percentage an admin sets for your app; the rest is paid into
  your Shintro store's balance, in your currency, when each charge is paid (and taken back with a
  refund or a lost card dispute). Your store's Settings › Billing shows your earnings.
- Nothing is charged before Shintro's billing launches, nor in its testers' stores: there
  `/billing/usage` answers `{ "billed": false }` and records nothing.

### Invoices to stores

Some things can't be priced ahead: goods you order for the merchant, their freight, work done on request.
For those the app sends the store an **invoice**, and Shintro collects it from the store's balance. Never use
it for the app's own price: that's `pricing`.

- **Ask Shintro first.** An admin allows it per app, with Shintro's share of each invoice; private apps can't
  send any. In test mode it works without that, and no money moves (`test: true`).
- **Say what for, and ask for the permission**, both in app.json (the app check wants them together):
  `"invoices": { "terms": "t:invoices.terms" }` and the scope `write_app_invoices`. Shintro asks the merchant when
  they install, with your terms. It counts as moving money: the owner or Full access approves it. Put it in
  `scopes` when the app can't work without it; in `optionalScopes` it starts unticked, and they can switch it on
  or off later on the app's page. Without it, sending is a `403 scope`. An update that adds it asks again.
- **Send one** from your server:

```json
POST /billing/invoices
{ "amount": 4000, "currency": "USD", "description": "20 × Ceramic mug (PO-1004)",
  "key": "order-8812-goods", "reference": "<the purchase order's id>", "expiresInDays": 1 }
```

  `amount` is before tax, in the minor units of any currency with an exchange rate. Shintro converts it to the
  store's billing currency and adds its tax: the answer's `total` is what the merchant pays, fixed from then on.
  `reference` is your own record; a purchase order's id also shows the invoice on that order. The merchant has
  `expiresInDays` (1 to 60, else 7) to pay. The same `key` is the same invoice, so a retry is safe.
- **The merchant approves each one**, in Settings › Billing, on the purchase order, or over your screen:
  `await kit.invoice(id)` in a click handler opens Shintro's own dialog and answers the invoice's status. They can
  also let your app be paid without asking, up to a daily limit they set. Never build your own approval.
- **Paid from the balance only**, never the card. When it's short, an approved invoice waits (`waiting`) and is
  paid once they add money.

| `status` | Means |
|---|---|
| `requested` | sent, waiting for the merchant |
| `waiting` | approved, waiting for money in the balance |
| `paid` | paid, with its official `number`: do the work now |
| `declined`, `cancelled`, `expired` | refused by the merchant, taken back by you (or the app was uninstalled), not paid in time |

- **Subscribe to `billing/invoice-updated`** (post) to run your work when an invoice is paid, declined or
  expired, and act **only on `paid`**. Only your own invoices reach you. The answer to `POST /billing/invoices` may
  already say `paid`.
- An unpaid invoice has no other consequence: the app stays on. At most 20 unpaid at a time per store.
- Refusals: `403 invoices_not_declared` or `invoices_not_allowed`; `409 no_plan` (Shintro doesn't bill this
  store), `too_many_open`, `no_rate`, `key_used` (that key already has another amount), `not_open`.

### All the store's Shintro invoices

For accounting apps: everything Shintro bills the store (its plan, every app, themes), not only your invoices.
It's a separate permission, so the merchant sees the difference:

| You need | Scope | Events | Read them |
|---|---|---|---|
| your own invoices | `write_app_invoices` | `billing/invoice-updated` | `GET /billing/invoices` |
| all the store's Shintro invoices | `read_shintro_invoices` | `shintro-invoices/paid`, `shintro-invoices/credited` | `GET /shintroInvoices` |

- Ask for it only when your app keeps the merchant's books ([app policy](app-policy.md) §2.7). The owner or Full
  access approves it.
- `shintro-invoices/paid` comes once per invoice, when it's paid. `shintro-invoices/credited` is a credit note
  against one (`of`: the invoice's id): book it as money back. Amounts are in `currency`'s minor units.
- `GET /shintroInvoices` lists them for the first sync, open and void ones too; filter by `status`, `kind`,
  `purpose`, `number` or `paidAt`, and list what you read in `reads` (`shintroInvoices.*`).
- An app's invoice to the store is in both: `purpose: "app"`, with that app's handle in `app`.
- These are what the store pays Shintro. What shoppers pay the store is its orders (`read_orders`).

### Sponsored plan discounts

Your app can lower the Shintro plan of the stores that use it (for example 10% off while they ship
with your courier). Any app can have one, but Shintro sets it up only under a contract with you, or
for a paid app that shares its earnings with Shintro. Ask Shintro for it: the percentage, the plans
it covers, how many months at most, and who pays it (your Shintro store's balance, or Shintro).

- **Shintro asks you, at each renewal.** Add the pre hook `billing/sponsorship` to `hooks`. As a
  store's Shintro plan renews, Shintro asks your app whether that store qualifies, as your agreement
  with Shintro defines (for example, the merchant has signed in to your service and ships with it),
  and you answer `{ "eligible": true }` or `{ "eligible": false }` from what's true at that moment.
  Installing never qualifies a store, and uninstalling ends it.
- **No answer is no discount.** An error, a late answer (the hook's time limit) or an app that doesn't
  hold the hook: that renewal isn't discounted. Only your app is asked about your discount.
- One discount per invoice: the best of yours, other apps', a coupon or a referral (the highest
  sponsored one is asked first). The store never pays more than its plan's price.
- **Paid by you:** your part is taken from your store's balance at each renewal, in your currency.
  When it's short, that renewal isn't discounted, and you and the store are emailed.
- Answer truthfully ([app policy](app-policy.md) §7.11): never yes on install alone, and never for a
  store that stopped using your app.

## 4. How hooks work

A hook is a step in Shintro where apps are asked (**pre**) or told (**post**). Each has a topic
(`orders/paid`), a phase, an input schema and, for pre hooks, an answer schema. The whole catalogue
is in [the reference](#hooks).

- **Pre hooks** run before the step, **outside any database transaction**: Shintro waits for the
  answers (within a time budget), checks them, merges them and goes on, changes the data, or stops.
- **Post hooks** are queued in the step's own transaction and sent **after it commits**, at least
  once, in no guaranteed order. **A later event can arrive first**: a retry, or a pause while your
  address keeps failing (10 failed deliveries in a row pause your app's webhooks for 5 minutes, then
  the held ones go oldest first), can bring an order's `fulfillments/fulfilled` before its
  `orders/created`. Handle every event: never drop one because you've already seen a newer event
  for that record. Use `recordVersion` and `occurredAt` only so an older state never overwrites a
  newer one, and the delivery `id` to drop repeats.
- **Broadcast** hooks go to every app that subscribed (at most `HOOK_MAX_APPS_PER_HOOK`), all at once
  with the same input. Their answers combine by the hook's **merge rule**:
  - `any-blocks`: any block stops the step, with every message;
  - `add-together`: every app's lists are added (discounts);
  - `merge-changes`: blocks stop it; otherwise every app's operations apply together, and two apps
    changing the same thing differently is a conflict that fails the step;
  - `one-app`: one app per store has the hook (`carts/transform`).
- **Provider** hooks go to the one app the merchant chose for the job (per market, location or
  channel; payments and shipping can have several). See [provider contracts](#provider-contracts).
- **Critical.** A pre hook's failure (no answer in time, an error status, an answer that isn't
  valid) rejects the step, unless the webhook says `"critical": false` (then the step goes on
  without you). A provider's failure does what its contract says: the built-in takes over, the step
  goes on, the queue retries, or the step is refused.
- **Time.** Each call has a timeout and each step a budget shared by its hooks (checkout's hooks
  share checkout's). Hooks that wait on an outside service (payments, booking, 3PL, e-invoicing)
  get the slow limits. The numbers are in each hook's table and in [Limits](#17-limits-and-errors).
- **Batches.** Bulk steps (imports, bulk edits) send batched hooks up to 100 items per call:
  `{ "products": [ … ] }`. Answer `{ "results": [ … ] }`, one per item, in order. A single change is
  a batch of one.
- **Answers are strict.** Unknown keys are refused, and so is an answer that breaks the hook's
  business limits (a discount bigger than the cart, a tax line for a line that doesn't exist).
  Text shoppers or staff see must be plain text: no markup, no control characters.
- **Loops.** A change your app makes through the Admin API doesn't call your app's hooks back.
  Chains through other apps stop at depth 3.
- **Versions.** Every payload carries `version` (`2026-11`). A breaking change to a payload ships
  as a new version, so an installed app never breaks.

## 5. Receiving hooks

Shintro sends each hook as `POST <url><path>` (the webhook's `path`; `/` without one). HTTPS only,
port 443, to public addresses; redirects aren't followed.

**Headers:**

| Header | Value |
|---|---|
| `Content-Type` | `application/json` |
| `X-Shintro-Topic` | the topic, e.g. `orders/paid` |
| `X-Shintro-Delivery-Id` | the delivery's id (the envelope's `id`); the same on every retry |
| `X-Shintro-Api-Version` | the payload version, `2026-11` |
| `X-Shintro-Store` | the store's id (24 hex) |
| `X-Shintro-Timestamp` | when this try was signed, Unix seconds |
| `X-Shintro-Signature` | `base64(HMAC-SHA256(secret, message))`; several, comma-separated, during a secret rotation |
| `User-Agent` | `Shintro-Hooks/1.0` |

**The body** is the envelope:

```json
{
  "id": "5b0c2f8e-3d1a-4c6e-9f7b-2a8d4e6c1b3f",
  "topic": "tax/calculate",
  "phase": "pre",
  "version": "2026-11",
  "store": "674a1f2e9b1c4d0012a30001",
  "occurredAt": "2026-11-21T09:30:00.000Z",
  "test": false,
  "recordVersion": "2026-11-21T09:30:00.000Z",
  "data": { "cart": { "…": "…" } }
}
```

`data` is the hook's input, holding only the fields the merchant approved. `test` is true when the
install is in test mode or the delivery is a [Send test event](#16-test-mode-and-send-test-event).
`recordVersion` (post hooks, when there is one) is the record's `updatedAt` or counter.

### Verifying the signature

The message is `hook:` + `X-Shintro-Timestamp` + a newline + the raw body, byte for byte as received
(don't parse and re-serialise it). The key is the shared secret's text as UTF-8 (not base64-decoded).
Accept the request when **any** of the comma-separated signatures matches (compare in constant time),
and the timestamp is within 300 seconds of now. Otherwise answer 401.

<!-- generated:example-hook -->
Generated with Shintro's own signing code. With the secret
`Zq3x8V1mRk0pT6yWb2nC5dF9hJ4lS7aE0uI3oP6rT9w`, the timestamp `1763717400` and this body:

```json
{"id":"5b0c2f8e-3d1a-4c6e-9f7b-2a8d4e6c1b3f","topic":"orders/paid","phase":"post","version":"2026-11","store":"674a1f2e9b1c4d0012a30001","occurredAt":"2026-11-21T09:30:00.000Z","test":false,"recordVersion":"2026-11-21T09:30:00.000Z","data":{"order":{"id":"674a1f2e9b1c4d0012a3d001","number":1042,"total":1382000}}}
```

the message is `hook:` + the timestamp + a newline + the body, exactly as received:

```
hook:1763717400
{"id":"5b0c2f8e-3d1a-4c6e-9f7b-2a8d4e6c1b3f","topic":"orders/paid","phase":"post","version":"2026-11","store":"674a1f2e9b1c4d0012a30001","occurredAt":"2026-11-21T09:30:00.000Z","test":false,"recordVersion":"2026-11-21T09:30:00.000Z","data":{"order":{"id":"674a1f2e9b1c4d0012a3d001","number":1042,"total":1382000}}}
```

and `X-Shintro-Signature` is `wFz5SUV2QnzVh083yQTKlg4PGkTpCcU+vDIAmNCz7gA=`.
<!-- /generated:example-hook -->

Node (any framework; read the raw body before JSON parsing):

```js
import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyHook(headers, rawBody, secret) {
  const timestamp = headers["x-shintro-timestamp"] ?? "";
  if (!/^\d+$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = createHmac("sha256", secret).update(`hook:${timestamp}\n`).update(rawBody).digest();
  return String(headers["x-shintro-signature"] ?? "").split(",").some((signature) => {
    const given = Buffer.from(signature.trim(), "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
```

Deno, Bun, Cloudflare Workers (WebCrypto):

```ts
const encoder = new TextEncoder();

export async function verifyHook(req: Request, secret: string): Promise<string | null> {
  const body = await req.text();
  const timestamp = req.headers.get("X-Shintro-Timestamp") ?? "";
  if (!/^\d+$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return null;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  for (const signature of (req.headers.get("X-Shintro-Signature") ?? "").split(",")) {
    let bytes: Uint8Array;
    try {
      bytes = Uint8Array.from(atob(signature.trim()), (c) => c.charCodeAt(0));
    } catch {
      continue;
    }
    // crypto.subtle.verify compares in constant time.
    if (await crypto.subtle.verify("HMAC", key, bytes, encoder.encode(`hook:${timestamp}\n${body}`))) return body;
  }
  return null;
}
```

Python:

```python
import base64, hashlib, hmac, time

def verify_hook(headers, raw_body: bytes, secret: str) -> bool:
    timestamp = headers.get("X-Shintro-Timestamp", "")
    if not timestamp.isdigit() or abs(time.time() - int(timestamp)) > 300:
        return False
    message = b"hook:" + timestamp.encode() + b"\n" + raw_body
    expected = base64.b64encode(hmac.new(secret.encode(), message, hashlib.sha256).digest()).decode()
    return any(hmac.compare_digest(expected, s.strip()) for s in headers.get("X-Shintro-Signature", "").split(","))
```

### Replays and repeats

- Refuse a timestamp more than 300 seconds away (a captured request can't be replayed later).
- Post hooks are delivered **at least once**: a retry has the same `X-Shintro-Delivery-Id` (and body)
  with a new timestamp and signature. Remember the ids you've handled (a day is plenty) and answer
  200 to a repeat without doing the work again.
- Pre hooks are never retried: one call per step. The step itself can run again, though (the
  merchant tries again after a timeout, or a crash before Shintro saved your answer), so the hooks
  that make something outside Shintro carry an `idempotencyKey`: `payments/capture`, `payments/void`,
  `payments/refund`, `payments/charge`, `gift-cards/issue`, `gift-cards/redeem`, `shipping/book`,
  `fulfillments/request` and `e-invoices/issue`. Do the work once per key: a key you've already seen
  gets the answer you gave it (the same shipment, request or invoice), not a second one.

### Answering in time

- **Pre hooks:** answer `200` with the JSON answer, within the call's timeout and the step's
  budget (each hook's table says which). Late is a failure. Do slow work after answering (or from a
  post hook).
- **Post hooks:** answer any `2xx` quickly (the body is ignored), then do the work. A try that takes
  longer than 5 seconds, or answers anything else, is retried after 1, 2, 5, 10, 30, 60 and 120
  minutes (`HOOK_RETRY_SCHEDULE`), then dropped. Each failure's reason is kept as the install's last
  failure, shown under the app in the merchant's settings. An app failing 20 tries in an hour emails the
  merchant (once a day).
- The answer may be at most `HOOK_RESPONSE_MAX_BYTES` (256 KB).

| Your answer | Pre hook | Post hook |
|---|---|---|
| `2xx` with a valid JSON answer | used (merged) | delivered |
| `2xx` with JSON that doesn't fit the answer schema or the business limits | failure (`invalid`) | delivered |
| `2xx` that isn't JSON | failure (`invalid-json`) | delivered |
| `3xx` | failure (`refused`: redirects aren't followed) | retried |
| `4xx`, `5xx` | failure (`status`) | retried |
| too large | failure (`too-large`) | delivered (not read) |
| no answer in time | failure (`timeout`) | retried |

A failure of a critical pre hook rejects the step, so the merchant or shopper sees an error: answer
`allow` when you're unsure, not an error.

## 6. Calling the Admin API

`https://shintro.com/appApi/api/<route>`. Every request is signed with your shared secret; there's no
OAuth and no token. Never send an `Authorization` header.

| Header | Value |
|---|---|
| `X-Shintro-App` | your app's handle |
| `X-Shintro-Shop-Id` | the store's id (the hooks' `X-Shintro-Store`) |
| `X-Shintro-Timestamp` | now, Unix seconds (accepted within 300 s either way) |
| `X-Shintro-Request-Id` | fresh per request: 8 to 64 of `A-Z a-z 0-9 _ -` (a UUID works) |
| `X-Shintro-Signature` | `base64(HMAC-SHA256(secret, message))` (44 characters) |
| `Content-Type` | `application/json` for JSON bodies |

`message` is these lines joined by `\n` (only the last, the body, may contain a newline):

```
api:<METHOD>        "api:" and the method in upper case, e.g. "api:PATCH"
<path>              the URL's path exactly as sent, e.g. "/appApi/api/products/6741…"
<query>             the URL's query exactly as sent, without "?" ("" when there's none)
<app handle>
<shop id>
<request id>
<timestamp>
<body>              the exact body bytes, as UTF-8 ("" for a GET)
```

Sign with the current secret. During a rotation's grace (24 hours) the previous one still verifies.
**Sign every try afresh** with a new request id: a write's request id is spent even when the write
is refused, and a repeated one is `409 replayed`.

<!-- generated:example-api -->
Generated with Shintro's own signing code: the secret
`Zq3x8V1mRk0pT6yWb2nC5dF9hJ4lS7aE0uI3oP6rT9w`, the store `674a1f2e9b1c4d0012a30001`, the timestamp `1763717400`.

```
api:POST
/appApi/api/orders/674a1f2e9b1c4d0012a3d001/events

reviews
674a1f2e9b1c4d0012a30001
0f9c6b1e-7a2d-4e58-b3c4-9d1e2f3a4b5c
1763717400
{"message":"Review request sent."}
```

(the third line is the empty query). Its signature:

```
BpPRBSlHc/SftZeBOs2em5GHHvOrUeY/oAkD9E8gv/g=
```

```sh
curl -X POST "https://shintro.com/appApi/api/orders/674a1f2e9b1c4d0012a3d001/events" \
  -H "Content-Type: application/json" \
  -H "X-Shintro-App: reviews" \
  -H "X-Shintro-Shop-Id: 674a1f2e9b1c4d0012a30001" \
  -H "X-Shintro-Timestamp: 1763717400" \
  -H "X-Shintro-Request-Id: 0f9c6b1e-7a2d-4e58-b3c4-9d1e2f3a4b5c" \
  -H "X-Shintro-Signature: BpPRBSlHc/SftZeBOs2em5GHHvOrUeY/oAkD9E8gv/g=" \
  --data-raw '{"message":"Review request sent."}'
```

(A real call needs a fresh timestamp: this one is long past the 300-second window.)
<!-- /generated:example-api -->

Node:

```js
import { createHmac, randomUUID } from "node:crypto";

export async function shintro(secret, app, shop, method, pathAndQuery, body) {
  const url = new URL(pathAndQuery, "https://shintro.com");
  const text = body === undefined ? "" : JSON.stringify(body);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const requestId = randomUUID();
  const message = [`api:${method}`, url.pathname, url.search.slice(1), app, shop, requestId, timestamp, text].join("\n");
  const res = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Shintro-App": app,
      "X-Shintro-Shop-Id": shop,
      "X-Shintro-Timestamp": timestamp,
      "X-Shintro-Request-Id": requestId,
      "X-Shintro-Signature": createHmac("sha256", secret).update(message).digest("base64"),
    },
    body: method === "GET" ? undefined : text,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${data.error?.code}: ${data.error?.message}`);
  return data;
}

// await shintro(secret, "reviews", shop, "GET", "/appApi/api/orders?limit=10&sort[createdAt]=-1");
```

Deno and other WebCrypto runtimes:

```ts
export async function shintro(secret: string, app: string, shop: string, method: string, pathAndQuery: string, body?: unknown) {
  const url = new URL(pathAndQuery, "https://shintro.com");
  const text = body === undefined ? "" : JSON.stringify(body);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const requestId = crypto.randomUUID();
  const message = [`api:${method}`, url.pathname, url.search.slice(1), app, shop, requestId, timestamp, text].join("\n");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
  const res = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Shintro-App": app,
      "X-Shintro-Shop-Id": shop,
      "X-Shintro-Timestamp": timestamp,
      "X-Shintro-Request-Id": requestId,
      "X-Shintro-Signature": btoa(String.fromCharCode(...mac)),
    },
    body: method === "GET" ? undefined : text,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${data.error?.code}: ${data.error?.message}`);
  return data;
}
```

Python (with `requests`):

```python
import base64, hashlib, hmac, json, time, uuid
from urllib.parse import urlsplit
import requests

def shintro(secret, app, shop, method, path_and_query, body=None):
    url = urlsplit("https://shintro.com" + path_and_query)
    text = "" if body is None else json.dumps(body, separators=(",", ":"))
    timestamp, request_id = str(int(time.time())), str(uuid.uuid4())
    message = "\n".join([f"api:{method}", url.path, url.query, app, shop, request_id, timestamp, text])
    signature = base64.b64encode(hmac.new(secret.encode(), message.encode(), hashlib.sha256).digest()).decode()
    res = requests.request(method, url.geturl(), data=None if method == "GET" else text.encode(), headers={
        "Content-Type": "application/json",
        "X-Shintro-App": app,
        "X-Shintro-Shop-Id": shop,
        "X-Shintro-Timestamp": timestamp,
        "X-Shintro-Request-Id": request_id,
        "X-Shintro-Signature": signature,
    })
    data = res.json()
    if not res.ok:
        raise RuntimeError(f"{res.status_code} {data['error']['code']}: {data['error']['message']}")
    return data
```

The query you sign is the query you send, exactly (the same order and encoding). Build the URL
once and sign its own path and query, as above.

### Checks and errors

In order: the five headers' formats and the timestamp (401), the body (at most 1 MB, 5 MB for bulk
imports: 413; JSON: 400), the install (enabled on that store: 401), the signature (401), then the
rate limit (240 a minute per app and store: 429 with `Retry-After`) and, for writes, the replay
guard (409). Each route then needs its scope (403 `scope`), and a read its approved `reads` (403
`fields`, see "Permissions: scopes and fields"). Errors are always:

```json
{ "error": { "code": "scope", "message": "This needs the write_orders scope." } }
```

Codes: `unauthorized`, `invalid_json`, `invalid`, `scope`, `forbidden`, `not_found`, `conflict`,
`replayed`, `rate_limited`, `too_large`, `expired`, `invalid_channel` (a `channel` that isn't yours),
`invalid_market` (no active market has that handle), `suspended` (Shintro suspended that scope for
your app on every store, with the reason: contact Shintro), `limit` (past a limit the merchant set
for your app, such as refunds a day), `idempotency_mismatch`, `in_progress`, `fields` (no approved
`reads` of that resource, or a search, filter or sort by a field you may not read), `gone` (an export
link after the store changed what you may read: export again). A write the store's Shintro plan doesn't
allow (past its number of products, pages, collections, posts or discounts, or a feature it doesn't
have: gift cards, companies, selling plans) is a `403 forbidden` with the reason: show it to the
merchant and don't retry.

### Permissions: scopes and fields

**One permission per kind of data.** A scope (`read_orders` …) lets your app read that data through
the Admin API *and* be sent its events: `read_orders` covers `GET /orders` and `orders/*`,
`payments/*`, `refunds/*` … (the Scopes table lists each scope's events; a write scope includes its
read twin). An event your app subscribes to needs its scope in `scopes` or `optionalScopes` (the app
check refuses it otherwise). While the merchant has that scope off, or Shintro suspended it, the event
isn't sent, not even one already queued, and that's not counted as your failure. Provider contracts'
hooks (payments, tax, shipping rates …) and the lifecycle and privacy events need no scope: they're the
job the merchant linked you for, and their fields are approved per hook.

**Fields: you get what you list.** Every readable resource has a field catalogue: each field is
`store`, `order` or `personal`, like a hook's fields (the Fields table). List what you read in
`reads`:

```json
"reads": [
  { "path": "orders.*", "required": true },
  { "path": "customers.email", "required": false, "reason": "t:reasons.email" }
]
```

`resource.*` is every field of it, `resource.part.*` every field under that part
(`orders.shippingAddress.*`), `resource.field` one field. The merchant approves them like a hook's
fields (personal ones with your reason; optional ones can be unticked, now or later). Every answer
holds only the approved fields, the record's `_id` and your own `metafields`, as a MongoDB projection
would: lists, single reads, segment members, abandoned checkouts and bulk exports. Without an approved
read of a resource, reading it answers `403 fields`. Searching (`search=`), filtering and sorting work
only by fields you may read (`403 fields` otherwise), so they can't tell you anything about the rest.
An export's file is projected the same way when it runs; once the store changes what you may read,
its link answers `410 gone`.

**Never readable.** Some fields reach no app: Shintro's internals (hashes, staff ids, search
indexes), other apps' data (their metafields, checkout-field answers, cookies and timeline entries: an
order shows only yours) and the customer's timeline. A link that opens a page with personal details
is a personal field itself (`orders.statusUrl`).

**A hook's `fields` take the same wildcards** (`order.shippingAddress.*`, `*`); the app check writes
out the fields they cover.

**Retries without doubles.** The money endpoints (`POST /giftCards`, `POST /discounts`, `POST /drafts`,
`POST /orders/:id/pay`, `POST /orders/:id/items`) take an `Idempotency-Key` header (internal apps:
`ctx.api.post(path, body, { idempotencyKey })`; 8–200 of
`A-Za-z0-9_.:-`, your own, such as your tool's step id). The first request with it runs; the same key
from your app on the same store within 24 hours answers the first result again, with
`Idempotent-Replayed: true`, and makes nothing new (a gift card's code included). The same key with
another body is a `422 idempotency_mismatch`; while the first is still running, `409 in_progress`
(try again shortly). A request that failed keeps nothing, so retrying it runs it. Refunds, cancels and
draft completion keep their own `key` in the body.

**Digital products.** An order of only digital items (files, licence keys; lines with `requiresShipping: false`)
asks the shopper for a country, not a street: its `shippingAddress.address1` and `city` can be `""` and `phone`
missing, and there's nothing to book or ship. It's fulfilled as soon as it's paid. Shintro delivers the items: apps
can't read the files or codes, and setting the stock of a variant sold as unique items is refused, since its stock is
the number of items left.

**Everything you do is visible.** Each write is an entry in the store's Activity log under your app's
name (the action, the record, when; 90 days), and every call is counted in the install's access
record (what you read and changed, per day), which the merchant sees on your app's page and Shintro
reviews across stores. A scope you hold and never use is listed there as unused: ask only for what
you call. A pre hook of another app can also refuse your
write: you get a 400 with its message (or a 502 or 503 when it failed).

### Routes

| Route | Needs | Does |
|---|---|---|
| `GET /shop` | any install | the store's name, currency, languages, `timezone` (IANA, `Europe/London`: the store's day for reports; `UTC` until the merchant sets one), its public `domain` and `url` (its live primary domain, else its Shintro address), and `domains`: every address it answers on (its Shintro one first, then its verified custom domains), for your framed pages' `frame-ancestors`; `jobs`, the jobs the merchant linked your app for (`["shipping"]`, empty until they do); and `checks`, what a sales channel checks before listing the store: `password` (password protection on; never the password), `policies` (`refund`, `privacy`, `terms`, `shipping`, `contact`, `legal`: each `{ set, url }`, its page on the store), `payments` (per active market `{ market, handle, currency, ready }`: shoppers there can pay, by cash on delivery, bank transfer or a live payment app taking the market's currency; never which apps) |
| `GET /shipping` | `read_shipping` | the store's own shipping, as Settings › Shipping has it: `zones` (each `{ name, market, currency, converted, countries, rates }`; empty `countries`: every country no other zone has; `converted: true`: in the store's currency, converted at each market's rate) with `rates` `{ name, price, minWeight, maxWeight, minSubtotal, maxSubtotal, minDays, maxDays }` (minor units, grams, transit days; `null`: no limit); with no zones, `fallback` `{ name, price, freeOver }`, the one rate everywhere; `handlingDays` before an order ships (when delivery dates are on, else `null`). Courier apps' live rates are worked out at checkout and aren't listed |
| `GET /markets` | `read_markets` | the store's markets, each with `addresses`: per language, the `prefix` its pages take (`""`, `/ar`, `/en-ae`) and its home `url` |
| `GET /:resource`, `GET /:resource/:id` | read of it | `shintroInvoices` (`read_shintro_invoices`, §3), `products`, `collections`, `media` (`read_products`), `inventory`, `locations` (`read_inventory`: their names for inventory's location ids), `purchaseOrders` (`read_inventory`: `number`, `status`, `supplier { _id, name, email }`, `locationId`, `lines` with `sku`, `quantity` and `cost`, `received` by variant id, `expectedAt`, `receivedAt`), `transfers` (`read_inventory`), `orders` (with `salesChannel`: `online-store`, `buy-button`, `headless` or `draft`; `locationId` when it's about one location; `risk` when a fraud and risk app rated it; B2B `company`, `paymentTerms` and `dueAt`, with `filters[company.id]` and `filters[dueAt][$lt]` for overdue ones), `drafts` (`read_orders`; `totals { currency, lines, subtotal, discountTotal, shippingTotal, taxTotal, taxIncluded, total }` as of its last save, as its hooks have them; a completed draft's order keeps its tags), `customers`, `companies`, `discounts`, `giftCards`, `blogs` and `articles` (`read_content`; `filters[blogId]`), `pages` (`read_content`: address `path`, `title`, `seo`, `markets`; never their content, never templates; `filters[path]`) and `redirects` (`read_content`: `from`, `to`); `filters[number]=1043` (orders, drafts `D1001`, purchase orders, transfers) and `search=` on orders and drafts find one by its number; `GET /products?channel=app:<your handle>` lists only the products on your sales channel (§7); products carry their page's `url`, and `?market=<handle>` (on lists and one product) keeps those the market sells, with that market's `url` and each variant's `marketPrice` `{ price, compareAtPrice }` in its currency (`market.currency`) |
| `POST /products`, `PATCH /products/:id` | `write_products` | create and change products (the dashboard's rules and hooks) |
| `POST /collections`, `PATCH /collections/:id` | `write_products` | create and change collections |
| `GET /media`, `GET /media/:id` | `read_products` | the store's media library: each file's `url`, `name`, `alt`, `mime`, `size`, and an image's `width` and `height`; `filters[mime]=image/jpeg` (or `filters[mime][$in]=…`), `search=` by name. Files keep their own format (below) |
| `POST /media` `{ url, alt? }` | `write_products` | add a photo or video from a public `https` address to the media library: Shintro downloads it on its server, with every check of an upload (public addresses only; JPEG, PNG, GIF, WebP or AVIF up to 20 MB, MP4 or WebM up to 100 MB and 10 minutes; the plan's storage). `201 { _id, url, name, mime, size, width?, height?, alt? }`; `url` is its address on Shintro, for a product's images or a post. A refused address or file is a `400` saying why |
| `POST /inventory/adjust` `{ locationId?, changes[≤100] }` | `write_inventory` | adjust stock by difference, at `locationId` or else the store's default location (the total and that location's level move together); a change for a variant that doesn't exist is a `404` naming it, and then nothing in the call is changed |
| `PATCH /orders/:id` `{ shippingAddress?, email? }` | `write_orders` | edit an open, unfulfilled order: its address (same country only) or email; `409` otherwise |
| `POST /orders/:id/items` `{ add?, quantities?, remove?, discount?, notify? }` | `write_orders` | edit an unpaid cash on delivery order's items (not shipping or booked yet): `add` products `{ productId, variantId, quantity }` (at their price now in the order's market) or custom items `{ title, price, quantity }`, `quantities` `[{ index, quantity }]` (0 removes), `remove` `[index]`; `discount` `keep` (default) or `reapply` (the order's codes on the new items); `notify` emails the customer (default). Stock, tax and the total follow; shipping stays. `orders/edit` (pre) can block it, `orders/edited` (post) follows. Answers `{ subtotal, taxTotal, total }`; `409` when the order can't be edited |
| `POST /orders/:id/pay` `{ collected?, rest? }` | `write_order_payments` | mark an unpaid order paid (money taken outside Shintro: cash on delivery collected, a bank transfer arrived), as staff do; `400` when it's paid, cancelled or waiting for its payment app. Cash on delivery: `collected` is the cash your courier actually took (minor units of the order's currency, 0 up to the balance due; more is `400`). All of it: paid. Less: the rest is still owed (the order stays `pending` with `paidAmount`, Partially paid; later calls add up) unless `rest: "not_collected"`, which marks it paid and writes the rest off (a `not_collected` refund: no money moves, no email). Send an `Idempotency-Key` so a retry isn't counted twice. Courier apps send `collected` when their courier reports it (§12) |
| `POST /orders/:id/cancel` `{ reason?, restock?, notify?, key }` | `write_cancellations` | cancel (stock back and the customer emailed by default); a paid order gets a refund request, not its money back |
| `POST /orders/:id/refunds` `{ amount, reason?, method?, restock?, key }` | `write_refunds` | refund `amount` (minor units of the order's currency; a whole refund is `total − refundedTotal − refundPending`) back the way `method` says: `"original"` (default: back through the payment app), `"gift_card"`, `"store_credit"`, or `"manual"` (refunded outside Shintro, such as in a payment provider's portal: recorded on the order, no money moves); `restock` true or `[{ line, quantity }]`; `{ status: "done" \| "pending" }`; within the merchant's refunds-a-day limit |
| `POST /drafts`, `PATCH /drafts/:id` | `write_draft_orders` | draft orders, as the dashboard's form sends them (`POST` answers `{ _id, number }`); `company: { id, locationId }` makes it a company's: completing it unpaid places the order on the location's payment terms (or the b2b-terms app's, after its credit check), with `company`, `paymentTerms` and `dueAt` on the order; a tax-exempt location pays no tax |
| `POST /drafts/:id/invoice` `{ to?, message? }` | `write_draft_orders` | email the draft's payment link; answers `{ link }` |
| `POST /drafts/:id/complete` `{ paid, key }` | `write_draft_orders` | the draft becomes an order (`paid`: paid outside Shintro); `{ number, orderId }` |
| `POST /discounts`, `PATCH /discounts/:id` | `write_discounts` | discounts (a code or automatic), checked like the dashboard's; `active: false` turns one off. `Idempotency-Key` makes a retry safe (above) |
| `DELETE /discounts/:id` | `write_discounts` | delete a discount **your app** created (another's, or the merchant's, is a `404`); `GET /discounts` lists them all |
| `GET /checkouts?abandoned=true&marketing?&since?&idleMinutes?&limit?&offset?` | `read_checkouts` | abandoned checkouts: carts that reached checkout's contact step (an email) and weren't ordered, idle at least `idleMinutes` (default 60, 15–10080), newest first, `limit` ≤ 100; each `{ id, email, acceptsMarketing, customer?, lines [{ productId, variantId, quantity }], discountCode?, updatedAt, recoveryUrl }`. `marketing=true` keeps only shoppers who ticked "Email me with news and offers": send recovery emails only to them. Carts go after 30 days |
| `POST /orders/:id/events` `{ message }` | `write_orders` | an event on the order's timeline |
| `POST /orders/:id/note` `{ staffNote }` | `write_orders` | the staff note |
| `POST /orders/:id/tags` `{ add }` or `{ remove }` | `write_orders` | tags (≤ 10 a call) |
| `POST /orders/:id/fulfill` `{ trackingNumber?, carrier?, trackingUrl? }` | `write_fulfillments` | fulfil (the customer is emailed) |
| `POST /orders/:id/prepare` `{ undo? }` | `write_orders` | mark an open, unfulfilled order as being prepared (a warehouse picking it); `undo: true` moves it back to new. Answers `{ ok, stage }` (§12, The order lifecycle) |
| `POST /orders/:id/returns` `{ lines: [{ index, quantity, restock, location?, reason?, note? }], key }` | `write_orders` | receive items back on a fulfilled or delivered order: each line restocked (at `location`, else where it came from) or not, with a `reason` (`damaged`, `lost`, `kept`, `discarded`, `refused`, `other`) that goes into the store's loss ledger. Answers `{ ok, stage, partial }`; once per `key` |
| `POST /orders/:id/confirmation` `{ confirmed }` | `write_orders` | a confirmation app's answer: the shopper confirmed (`true`), or it's set back to unconfirmed. A shopper who says no: cancel the order (`POST /orders/:id/cancel`). Answers `{ ok, confirmation, emailed }` (§12, Order confirmation apps) |
| `POST /customers` `{ email, firstName?, lastName?, phone?, addresses?, acceptsMarketing?, note?, tags? }` | `write_customers` | add a customer (`201 { _id }`; `400` when the email is taken: find them with `filters[email]`); `addresses` (≤ 10, the first is the default: `name`, `address1`, `city`, `country` and optional `company`, `address2`, `province`, `zip`, `phone`); `acceptsMarketing: true` only when they signed up for emails in your form and confirmed it (double opt-in), never for contacts imported or added in another service or for an action another tool runs ([app policy](app-policy.md) §5.2); the record keeps where that came from (`marketingConsent: { source: "app:<handle>", at, subscribed }`) |
| `PATCH /customers/:id` | `write_customers` | change a customer (only the fields sent); `acceptsMarketing: false` when they unsubscribe in your tool. Never `true` (`403 consent`): an app can't subscribe an existing customer; they subscribe on the store, or confirm Shintro's email (next row) |
| `POST /customers/:id/marketing-confirmation` `{ language? }` | `write_customers` | double opt-in for an existing customer: Shintro emails them "Confirm your subscription" (the store's look and sender), and they're subscribed only when they confirm on Shintro's page, recorded with your app as the source (`marketingConsent: { source: "confirmation:<handle>", at, subscribed: true }`) and on their timeline. Answers `{ status: "sent" }`, or `"subscribed"` when they are already. One email per customer a day (`429`), 500 a day per app and store. You never set the consent yourself |
| `POST /customers/:id/tags`, `POST /customers/:id/note` | `write_customers` | tags, the note |
| `PATCH /customers/:id` `{ acceptsMarketing | acceptsSmsMarketing }` | `write_customers` | consent: `false` unsubscribes anyone; `true` subscribes again only a customer **your app** unsubscribed (`marketingConsent` / `smsConsent` `{ source: "app:<handle>", at, subscribed: false }`), else `403 consent`. SMS needs a phone number (`400`). Each change is recorded with its source and time, and on the customer's timeline |
| `POST /customers/:id/events` `{ type, message, at? }` | `write_customers` | an event on the customer's timeline in the dashboard (`type` yours, like `email.opened`; the last 200 kept), shown with your app's name |
| `GET /segments`, `GET /segments/:id/customers?limit&after` | `read_customers` | the store's segments, and a segment's customers matched now: by id order, `limit` ≤ 250, `after` the last id (`next` in the answer). At most 30 member reads a minute per app and store (`429`); a slow query answers `503 busy`. No join/leave events: read a segment again when you need it |
| `POST /companies` `{ name, externalId?, contacts?, mainContact?, locations, note?, tags? }` | `write_companies` | add a B2B company with at least one location (`201 { _id }`; `400` when `externalId` is taken) |
| `POST /companies/:id/locations` `{ name, shippingAddress?, billingSameAsShipping?, billingAddress?, taxId?, taxExempt?, paymentTerms?, shipToAnyAddress?, submitAsDraft? }` | `write_companies` | add a location to a company (≤ 50; `201 { id }`) |
| `POST /giftCards` `{ amount, customerEmail?, note?, expiresAt?, send? }` | `write_gift_cards` (the owner approves it) | issue a gift card in the store's currency (`amount` in minor units): `201 { _id, code, last4, currency }`, the code only this once (or again for a retry with the same `Idempotency-Key`); `send: true` emails it to `customerEmail`. At most 100 a day per app and store (`429`) |
| `POST /articles` `{ blogId, title, handle?, body?, excerpt?, author?, tags?, status?, publishedAt?, image? }`, `PATCH /articles/:id` | `write_content` | a blog post: `body` is Markdown; `handle` from the title when missing; `status: "published"` puts it on the store at once (`publishedAt` now unless given); `image: { url, alt? }` is downloaded into the store's media (as an upload is checked) |
| `PATCH /pages/:id` `{ seo: { title?, description? } }` | `write_content` | a page's search title (≤ 70) and description (≤ 320); its social image stays |
| `POST /redirects` `{ redirects: [{ from, to }] (≤ 20), note? }` | `write_content` | suggest redirects (old path → new path on the store; `to: null` removes one): `202 { proposal, status: "pending" }`, or `{ status: "unchanged" }`. Nothing changes until the merchant approves them in the store's Changes inbox, where your `note` shows as your words; then the old address answers with a permanent (301) redirect. Store paths only (`/products/old-mug`), never another site, never to itself or back; at most 10 of your suggestions wait at once (`429`) |
| `GET/POST /content/:type/entries`, `PATCH/DELETE /content/entries/:id` | your own content types | entries of your `contentTypes` |
| `PUT /metafields` `{ owner, id, key, value }` | read of the owner | your declared metafields (`null` removes) |
| `GET/PUT /install-data` | your own | up to 16 KB of JSON per install |
| `GET /billing` | your own | the price this store approved, its period, usage so far (`charged: false`: none) |
| `POST /billing/usage` `{ amount, description, key }` | your own | usage in the store's billing currency's minor units; `key` (8–80 of `A-Za-z0-9_.:-`) makes it once; 422 `cap_reached` past the approved monthly cap |
| `POST /billing/invoices` `{ amount, currency, description, key, reference?, expiresInDays? }` | `write_app_invoices` (and Shintro allows it) | send the store an invoice (§3, Invoices to stores); answers the invoice: `{ id, status, currency, subtotal, tax, total, expiresAt, … }` |
| `GET /billing/invoices?status&reference`, `GET /billing/invoices/:id` | your own | the invoices you sent this store, newest first (100 at most); one by its id or your `key` |
| `POST /billing/invoices/:id/cancel` | your own | take an unpaid invoice back (`409 not_open` once it's paid, declined or expired) |
| `POST /purchaseOrders` `{ locationId, lines: [{ variantId, quantity, cost? }], expectedAt?, note?, order? }` | `write_inventory` | a supplier app adds a purchase order to itself: placed already (`order: { reference, … }`), or a draft for the merchant to order (§12, Supplier apps) |
| `POST /purchaseOrders/:id/status` `{ status, message?, tracking?, expectedAt?, cancellable? }` | `write_inventory` | how an order placed with your supplier app is going (§12, Supplier apps) |
| `PUT /checkout` `{ on, config?, ready? }` | your own | which of your checkout embeds are on (`payment.method`, `form.header`, `shipping.rate`), and their public settings (§7). Payment apps: `ready: false` while you can't take live payments in this store (no keys yet), so checkout doesn't offer you outside test mode; `true` once you can. Each call replaces the last, so send `ready` every time; left out, you're offered |
| `POST /shipments/:trackingNumber/events` `{ id, status, at, message?, location? }` | `write_fulfillments` for orders; none for transfers | a delivery update for a shipment you booked (§12) |
| `GET /payments/sessions/:id` | `write_payments` | a payment session of yours |
| `POST /payments/sessions/:id/resolve` `{ reference?, amount?, currency? }` | `write_payments` | paid (§11) |
| `POST /payments/sessions/:id/reject` `{ message? }` | `write_payments` | declined (§11) |
| `POST /refunds/:key/resolve` `{ status, reference?, amount?, message? }` | `write_payments` | settles a pending refund (§11) |
| `POST /bulk/exports` `{ resource, filters? }` | read of it | 202 `{ id }` |
| `POST /bulk/imports?resource=products` or `inventory` (JSON Lines) | write of it | 202 `{ id }` |
| `GET /bulk/:id` | your own | `queued`, `running`, `completed` or `failed`; count, line errors, `url` |

**Product data for feeds.** Products can carry `productData` (all optional, set by the merchant in
Products › Product data, or by you with `PATCH /products/:id`): `googleCategory` (Google's id or path; empty:
use `category`), `condition` (`new`, `refurbished`, `used`), `brand` (empty: the `vendor`), `ageGroup`,
`gender`, `material`, `pattern`, `sizeSystem`, `sizeType`, `multipack`, `bundle`, `adult`,
`noIdentifiers` (the merchant says it has no GTIN or MPN: handmade, custom, vintage; Shintro's feed then
sends `identifier_exists: no` for each variant with neither, never beside one; set it only when the
merchant says so) and `customLabels` (up to 5). Each variant's `barcode` is its GTIN and `mpn` its manufacturer part number. Read
them for a feed instead of asking the merchant again in your app.

**Media files keep their format.** Shintro stores every image and video as it was uploaded (JPEG,
PNG, GIF, WebP or AVIF; MP4 or WebM) and never converts it: a `url` it gives you (a media file, a
product's or a post's image) is that file, in the format its `mime` says. The store's pages may show
images as WebP or at other sizes: that's the storefront optimising for each visitor's browser, not a
copy Shintro keeps, and its addresses (such as `/_next/image?url=…`) aren't for apps: they can change,
and they answer in whichever format the asking browser accepts. When a service takes only some
formats (some social networks' publishing accepts only JPEG), read `mime` (`GET /media?filters[mime]=image/jpeg`)
and convert the others in your own backend before you send them on. Shintro has no conversion address.

**Stock.** Every store has at least one location, and every tracked variant's stock is at one (its `levels`); stock you send without levels goes to the store's default location. Prefer `POST /inventory/adjust` (a change by difference). A `PATCH /products/:id` (or a
bulk import line) that sends `variants` should send `stockWas` too: per variant you send, the stock
you last read (`[{ "id", "quantity", "levels"? }]`). Shintro then applies only your change on top of
what's stored at the write, so an order placed in between keeps its sale. Without `stockWas`, a
variant counted by location keeps its stored stock, and one without locations takes the `quantity`
you send as it is (a sale made since you read it is lost).

**Lists** answer `{ "results": [ … ] }` and take `limit` (at most 250), `offset`, `sort[<field>]=1|-1`
and `filters[<field>]=<value>` (operators such as `filters[createdAt][$gte]=2026-11-01`), limited to
each resource's fields, and `search=<text>`: products by their title, SKUs, barcodes and words; orders
by number (`1042` or `#1042`) or email; customers by email or name; collections and companies by name;
discounts by code. One record is the record itself. Records never carry other apps' data: your own
metafields come as `metafields`. Every record has `adminUrl` (its page in the dashboard, for staff
with access), orders `statusUrl` (the order status page, a secret link like the one in the confirmation
email: personal data), `fulfillment` (tracking number and link, carrier, status and delivery events) and
`transactions`: each payment and refund as `{ kind: "payment" | "refund", method, amount, currency,
status, at, reference?, gateway? }` (gift cards, store credit, the rest paid the way the order says with
the payment app and its reference, then each refund), for accounting apps matching the bank.
`drafts` lists draft orders (`read_orders`).

**Filters per resource** (all also take `createdAt` and `updatedAt`): products `status`, `handle`,
`productType`, `vendor`, `tags`, `variants.id` (a variant's product, from a feed's or a channel's report), `variants.sku`, `variants.barcode` (`filters[variants.sku]=KRT-M`);
orders `number`, `email`, `financialStatus`, `fulfillmentStatus`, `tags`; customers `email`, `phone`,
`tags`; drafts `status`, `number`, `email`; discounts `code`, `active`, `method`; collections
`status`, `handle`, `kind`; locations `name`; companies `externalId`, `tags`; gift cards `active`,
`last4`, `customerEmail`. Any other field is a `400` naming it.

**Links for your emails.** `carts/changed` and the `checkouts/*-submitted` events carry `recoveryUrl`:
opened on any device it fills a new cart with the same lines and discount code (never the shopper's
email or address), for "Return to your cart". A signed-in shopper's cart carries `customer`, and its
`email` is theirs (until they type another at checkout); on sign-out both leave it. `carts/changed`
also comes for a new checkout email and when the customer is linked or unlinked, so write to the
cart's latest `email`. `drafts/invoice-sent` carries `invoiceUrl`, the draft's
payment link (until it's completed). Both are personal: ask for them in your hook's `fields`.

**Money actions take a `key`** (8–80 of `A-Za-z0-9_.:-`, one per action you mean to take): refunds,
cancellations and completing drafts run once per key; a retry with the same key answers the first
result (kept a day), never acting twice. One sent while the first still runs is `409 conflict`.

### Bulk operations

- **Export:** `POST /bulk/exports { "resource": "orders", "filters": { … } }` → `202 { "id" }`. Poll
  `GET /bulk/<id>` until `completed`; its `url` is a signed link to a JSON Lines file (one record a
  line, as reads give them), good for 15 minutes (each poll gives a fresh one), kept a day. Up to
  50 MB.
- **Import:** `POST /bulk/imports?resource=products` with a JSON Lines body (sign it like any body;
  up to 5 MB and 5 000 lines). A product line is a new product, or a change when it has an `id`.
  `inventory` lines are `{ "productId", "variantId", "delta", "locationId"? }`. Lines are applied in
  batches of 100 (the hooks run batched); the status lists up to 100 line errors with their line
  numbers.
- At most 2 bulk operations a minute per app and store. A job runs once: if it's interrupted it's
  failed, never applied twice.

## 7. Screens, embeds and the bridge

Your app shows its own pages inside Shintro in two ways:

- **Screens** (`screens`): pages listed under your app in the sidebar, each a full page.
- **A sales channel** (`channel`): your item under **Sales channels** in the sidebar, for an app that
  sells somewhere else (Facebook and Instagram, TikTok, a marketplace). See Sales channel apps below.
- **Embeds** (`embeds`): your pages placed inside Shintro's own pages: a card on a product page, an
  item in an order's actions menu, a bulk action on a list, and later a payment form at checkout
  or a panel in the page editor. The same field lists your site-wide storefront widgets
  (`embeds.storefront`, §14).

Both are your HTML pages, at a path under your app, shown in a sandboxed frame that Shintro draws.
An embed's `screen` is any path under your app; it doesn't have to be listed in `screens` (only
those show in the sidebar).

### Sales channel apps

A sales channel is a place a store sells: its online store, its Buy Buttons, its mobile apps and
headless storefronts (Headless), and channel apps. An app that shows the store's products somewhere
else (a catalog on Facebook and Instagram, TikTok Shop, a marketplace) declares itself a channel:

```json
"channel": { "name": "Facebook & Instagram", "screen": "/channel" }
```

- **The sidebar:** the store gets an item under Sales channels, with your `icon` (else your logo) and `name`, opening
  your `screen` (your channel's own page: connection, catalog sync, its status).
- **Products:** each product's Sales channels card gets a switch for your channel (key
  `app:<your handle>`), on by default; the products list's bulk actions turn it on or off for many.
  A product turned off has your key in `channelsOff`.
- **Read only your products:** `GET /products?channel=app:<your handle>` (with `read_products`)
  lists the products on your channel (still filter `status: active` for what's for sale). Another
  channel's key answers 400 `invalid_channel`.
- **Stay in step:** a product's switch changing is a `products/update` (post) like any edit; read the
  product again (its `channelsOff`) and add or remove it from your catalog.
- **Orders:** shoppers from your channel buy on the store (its checkout), so their orders are the
  online store's. Orders created by apps, with their channel, come later.

### Product feeds

Every store serves its products as a feed, the standard way ad networks and shopping services read a
catalog: Google Merchant Center, Meta (Facebook and Instagram catalogs), TikTok, Pinterest, Snapchat and
Microsoft all fetch it from an address on their own schedule (hourly or daily). The network pulls, so
your app never uploads a whole catalog itself, and needs no background work for it (internal apps
never get any).

**The address:** `<store url>/feeds/products.xml`, the store's `url` from `GET /shop`:

| Parameter | Value | Without it |
|---|---|---|
| `market` | a market's `handle` (`GET /markets`) | the primary market |
| `language` | one of the market's languages | the market's default language |
| `channel` | `app:<your handle>`: only the products on your channel | the online store's products |
| `page` | 2, 3 …: the next 10,000 products of a bigger catalog (past the last page: 404) | the first 10,000 |

```
https://examplestudio.com/feeds/products.xml?market=gulf&language=ar&channel=app:meta
```

An unknown market, language or channel answers 404 (never another market's prices), and so does a
theme's demo store; a password-protected or suspended store answers with its password or offline
page, like every other address on it.

**The format:** RSS 2.0 with Google's product fields (`xmlns:g="http://base.google.com/ns/1.0"`), which
every network reads. One item per variant:

| Field | From |
|---|---|
| `g:id` | the variant's id: the same as pixel events' `line.variantId` and the Admin API's, so send it as the event's product id (Meta's `content_ids`) |
| `g:item_group_id` | the product's id (products with several variants) |
| `title`, `description`, `link` | the product (and variant) in the feed's language; the link on the market's address, with `?variant=` |
| `g:image_link`, `g:additional_image_link` | the variant's image, else the product's; up to 10 more |
| `g:price`, `g:sale_price` | in the market's currency (`"19.99 AED"`), priced as the store's pages; `sale_price` when the compare-at price is higher |
| `g:availability` | `in_stock` or `out_of_stock` (out-of-stock products stay in, as networks prefer) |
| `g:brand` | `productData.brand`, else the vendor |
| `g:condition` | `productData.condition`, else `new` |
| `g:google_product_category` | `productData.googleCategory`, else the product category's |
| `g:gtin`, `g:mpn` | the variant's barcode and MPN |
| `g:color`, `g:size` | the variant's options named Color / Colour / Size (or their translations) |
| `g:age_group`, `g:gender`, `g:material`, `g:pattern`, `g:size_system`, `g:size_type`, `g:multipack`, `g:is_bundle`, `g:adult`, `g:custom_label_0` to `4` | `productData` |
| `g:product_type`, `g:shipping_weight` | the product's type; the variant's weight |

Only what shoppers can buy is in it: active products, on the asked channel, sold in the asked market.
Never drafts, unlisted products, cost prices, stock counts or private fields: a feed is public, like
the store's own pages.

**Freshness:** built at most once a minute per feed and cached; a network's next fetch sees every
change. Between fetches, a channel app may send quick changes (price, stock) to the network from
`products/update` post hooks; the feed stays the full copy.

**Using it from a channel app** (Meta, Google, TikTok):

1. Read `GET /shop` (`url`) and `GET /markets` (each market's `handle` and `languages`).
2. Register one feed per market and language the merchant sells in, on the network's catalog with a
   schedule (Meta: a product feed on the catalog with `schedule.url` and `interval: "HOURLY"`; Google:
   a scheduled fetch per feed label). Add `channel=app:<your handle>` so the merchant's channel
   switches apply.
3. When markets change (`GET /markets` on your settings screen, or the merchant asks), add or remove
   feeds. Nothing to do when products change: the network fetches again.

Merchants can copy the same addresses from Sales channels › Product feeds in the dashboard and add
them to a network themselves.

### Embeds

```json
"embeds": {
  "dashboard": [
    { "target": "product.sidebar", "screen": "/product-card" },
    { "target": "order.menu", "label": "t:actions.request", "screen": "/request" },
    { "target": "orders.bulk", "label": "t:actions.requestMany", "screen": "/request" }
  ],
  "checkout": [
    { "target": "order-status", "screen": "/survey" }
  ],
  "editor": [
    { "target": "panel", "label": "t:editor.seo", "icon": "tabler:search", "screen": "/seo" }
  ],
  "storefront": [
    { "target": "body.end", "name": "chat" }
  ]
}
```

Each entry names a **surface** (`dashboard`, `checkout`, `editor`), a **target** (where on it), and
the page to show. (`storefront` is different: its entries are your `embeds/<name>/` widgets, at
`body.start` or `body.end`, drawn on the store's own pages; see §14.) An app lists each target once. **Several apps may fill the same target**: their
embeds stack, in the order the store installed them. The install screen tells the merchant where
your app shows before they agree.

**Dashboard** (drawn today). Records: `order`, `product`, `customer`, `collection`, `draft-order`;
their lists: `orders`, `products`, `customers`, `collections`, `draft-orders`.

| Target | Where | `label` |
|---|---|---|
| `<record>.form.header` | A card at the top of the record page's main column | optional |
| `<record>.form.footer` | A card at the bottom of the main column | optional |
| `<record>.sidebar` | A card in the side column | optional |
| `<record>.menu` | An item in the page's More actions menu; opens your page in a dialog | required |
| `<list>.bulk` | An action in the list's bulk bar; opens your page in a dialog with the selected ids (up to 250) | required |

Cards are titled with your app's name and logo (Shintro draws the card; your page fills its body).
A card shows on the record's page and on its new-record page (with no id until it's saved).

**Checkout** (`payment.method`, `form.header` and `shipping.rate` are drawn today; the others are
validated, drawn in a later release):

| Target | Where | Who |
|---|---|---|
| `form.header` | The top of checkout's form (express payment buttons, notices) | any app |
| `form.footer` | The bottom of the form, above Pay | any app |
| `summary.footer` | Under the order summary | any app |
| `payment.method` | Under your own payment method, while the shopper has it selected (embedded card fields) | payment apps (`provides: payments`) |
| `shipping.rate` | Under your own courier rate, while it's selected (a pickup point, a time slot) | carrier apps (`provides: shipping`) |
| `order-status` | The order status (thank-you) page | any app |

Checkout embeds never set a price themselves (that's what hooks are for), and see only what their
target gives them. Lookalike payment buttons and the like are refused in app review.

### Checkout embeds: a carrier's options under its rate

A carrier app can show its own options under its rate while the shopper has it picked: a pickup
point, a delivery time slot, a building code. Choices can change the price, which **your
`shipping/rates` sets**, never the frame.

1. **Declare** `{ "target": "shipping.rate", "screen": "/checkout/options" }` in `embeds.checkout`,
   and ask for the `quote.options` field in your `shipping/rates` webhook (and
   `shipment.options` in `shipping/book`).
2. **Switch it on** per store with `PUT /checkout { "on": ["shipping.rate"], "config"?: { … } }`
   (public strings only). Not shown in test mode.
3. **Your page** loads inside your rate's card, under a line, while it's picked (`?sid=<install id>`:
   let only that store frame it, as for payment frames), with a transparent background. Draw only
   your fields (labels, inputs, a short hint), as a payment app's card fields: no card, border,
   background, heading or logo of your own. Checkout's card already shows your logo and rate. The bridge, as for payment frames (say `hello`
   until `init`, then use `init`'s origin both ways):

| From | Message | Meaning |
|---|---|---|
| your page | `{ type: "hello" }` | loaded; repeat every few hundred ms until `init` |
| checkout | `{ type: "init", target: "shipping.rate", rate: { id, name, price }, currency, language, dir, theme, config, values }` | `values`: the shopper's choices so far (what the rates are priced for) |
| your page | `{ type: "ready" }`, `{ type: "empty" }`, `{ type: "resize", height }` | as for payment frames (`empty`: nothing to choose here) |
| your page | `{ type: "change", values }` | the shopper's choices: up to 10 keys (`a-z 0-9 _`, starting with a letter), each a string of up to 200 characters. Checkout saves them on the cart and asks every carrier for its rates again |
| your page | `{ type: "reprice" }` | your prices are ready now (a quote that took longer than `shipping/rates` waits): checkout asks every carrier for its rates again. Up to 5 times per checkout load; answer `shipping/rates` from what you've fetched, never wait in it |
| checkout | `{ type: "rate", rate, currency }` | the rate as priced now (after a change or a reprice, or another of your rates picked), in checkout's currency |
| checkout | `{ type: "submit", id }` | the shopper pressed Pay: check your options |
| your page | `{ type: "submitted", id, ok, message? }` | `ok: false` stops the order, with your `message` (the shopper's language, up to 300) |

4. **Pricing:** `shipping/rates` gets `quote.options` as `{ "<your handle>": values }`: price your
   rates for them (another carrier's choices aren't yours to use). Answer as always.
5. **The order** keeps the choices for your rate (`shippingOptions`, shown on the order page): order
   hooks carry them as `order.shippingOptions` (ask for the field; `orders/created` lets you create the
   shipment as soon as the order is placed), the Admin API's order reads return them, and
   `shipping/book` gets them as `shipment.options`.

What else to know:

- **Timing:** say `ready` within 8 s or checkout removes your frame (your rate stays, with no
  options). `change` is sent on after 400 ms without another one, then the rates are asked again (your
  `shipping/rates` within checkout's 3 s, as always). Answer `submit` within 10 s: no answer stops the
  order with checkout's own "Choose your delivery options to continue." message.
- **One carrier's choices at a time:** the cart keeps the choices of the carrier whose frame sent them
  last. Another carrier's `change` replaces them, and an order placed with another carrier's rate
  doesn't carry them.
- **Values are text:** strings only (numbers and choices as text), checked by Shintro for size and
  shape only; check them yourself in `shipping/rates` and `shipping/book`. Never put personal data,
  prices or secrets in them (the merchant sees them on the order).
- **Clearing:** send `change` with `{}` to remove your choices (the rates are asked again without them).
- **Not shown** in test mode, nor when your app isn't linked as a carrier, nor without
  `"shipping.rate"` in your `PUT /checkout` `on` list. The frame's origin is allowed in checkout's
  `frame-src` while it's on.
- **Internal apps:** the courier kit (`courierApp`, `apps/_shared/courier.ts`) has no options frame yet.
  An internal carrier that needs one adds the embed to its `package/app.json`, serves the page in
  `src/screens.ts` and prices `quote.options` in `src/hooks.ts`, as above.

### Checkout embeds: paying on Shintro's checkout

A payment app can take the payment on checkout itself (the gateway's own card fields, wallet
buttons) instead of sending the shopper to its page. Its frame runs the gateway's script; checkout's
page never does, and neither can read the other.

1. **Declare** the pages in `embeds.checkout` (`payment.method` for the fields, `form.header` for
   wallet buttons), and ask for `embedded` in your `payments/start` webhook's fields.
2. **Switch them on** for a store with the Admin API, once the merchant has set you up (your
   settings screen): `PUT /checkout` with `{ "on": ["payment.method", "form.header"], "config":
   { "publishableKey": "pk_live_…" } }`. `on` lists targets from your `embeds.checkout` (the rest
   are off; `[]` switches them all off); `config` (up to 10 strings) goes to your frames in `init`,
   so it reaches shoppers' browsers: public values only, never secrets. Off by default; nothing
   shows in test mode (your test page stands in) or for a subscription's first order.
3. **Your page** is loaded under your method as soon as the payment step shows (hidden until it's
   picked), and atop the form for `form.header`. It isn't sandboxed (gateways put the bank's check,
   3D Secure, in a frame of their own, which fails sandboxed) and has `allow="payment"` (Apple Pay
   and Google Pay in a frame on another origin). Its address carries `?sid=<install id>`: let only
   that install's store frame it, with `Content-Security-Policy: frame-ancestors` set to the store's
   addresses (Shintro does this for internal apps: the store's `<id>.shintro.site` and
   `<name>.shintro.site` addresses and its verified domains); an external app reads them from `GET /shop` (`domains`). Make its background
   transparent.
4. **The bridge** (`postMessage`, your page ↔ `window.parent`). Say `hello` (`"*"` is fine: it
   carries nothing) until `init` comes, then use the origin `init` came from for everything, both
   ways:

| From | Message | Meaning |
|---|---|---|
| your page | `{ type: "hello" }` | loaded; say it every few hundred ms until `init` |
| checkout | `{ type: "init", amount, currency, language, dir, theme, config, billing }` | `amount` in the currency's smallest unit; `theme`: `{ dark, colours: { background, text, primary, danger }, radius }` (hex colours, px radius); `billing`: `{ name, email, phone, address: { line1, line2, city, state, postal_code, country } }`, what checkout already has (any may be missing): don't ask the shopper again |
| your page | `{ type: "ready" }` | your fields show; not said within 8 s: checkout leaves you out and pays on your page as before |
| your page | `{ type: "empty" }` | nothing to show (no wallet buttons in this browser): checkout removes your frame |
| your page | `{ type: "unavailable", reason: "amount" \| "currency" \| "error", message? }` | your gateway can't take this payment (its fields failed to load: an amount under its minimum, a currency it refuses). For `payment.method`, checkout disables your method with the reason (and your `message`, up to 200 characters, when short) and won't place an order with it; for `form.header`, your frame is removed. Never leave an empty frame |
| your page | `{ type: "resize", height }` | your content's height (0 to 2 000 px). Give your page no scrollbars (`overflow: hidden`): checkout sizes the frame to it |
| checkout | `{ type: "amount", amount }` | the total changed (a discount, a rate) |
| checkout | `{ type: "submit", id }` | the shopper pressed Pay: check your fields |
| your page | `{ type: "submitted", id, ok, message? }` | `message`: what's wrong, in the shopper's language (up to 300) |
| checkout | `{ type: "confirm", id, data, returnUrl }` | the order is placed: take the payment with `data` (what you answered `payments/start` with); `returnUrl` is the order page, for methods that come back |
| your page | `{ type: "result", id, status, message? }` | `succeeded`, `processing` (checkout goes to the order page) or `failed` (the shopper stays, can fix it and pay again on the same order) |
| your page | `{ type: "overlay", on }` | checkout lays your frame over the whole page while the bank's check may show |
| your page (`form.header`) | `{ type: "express", id }` | a wallet's sheet was approved: checkout places the order and answers `confirm` with this `id`, or `cancel` |
| checkout | `{ type: "cancel", id }` | the order wasn't placed (the form isn't finished): fail the wallet's sheet |

5. **`payments/start`** gets `embedded: true` when checkout pays in your frame: answer
   `{ "action": "embedded", "data": { "clientSecret": "…" }, "reference": "…" }` (up to 10 strings;
   they reach the shopper's browser). Answer `embedded` only when asked; without `embedded` (your
   frame didn't load, or no script), answer as always (`redirect`, `post`, …).

The result your page reports only moves the shopper on: the payment is settled as always, by your
`payments/confirm` on the order page (`?session=…`) and your gateway's webhook through the Admin API.

**Editor** (validated now, drawn in a later release): `panel` (a tab in the page editor's side
panel; `label` and `icon` required), `action` (an item in the editor's menu), `block.action` (an
item in a selected block's menu). Changes to the page go through the editor as undoable edits, and
need the `write_online_store` scope.

### The frame

`<url><path>?id_token=<jwt>&language=<code>&theme=light|dark`, in an iframe with
`sandbox="allow-scripts allow-forms allow-popups"`: no `allow-same-origin`, so your page runs as an
opaque origin, with no cookies or storage of its own and no access to the dashboard. Keep state on
your server, keyed by the token's store. Your server must allow framing by Shintro
(`Content-Security-Policy: frame-ancestors https://shintro.com`). In a card, give your page a
transparent background so it sits on the card.

### ID tokens

A standard JWT (HS256), signed with your shared secret, valid 60 seconds:

| Claim | Value |
|---|---|
| `iss` | `shintro` |
| `aud` | your handle |
| `dest` | the store's id |
| `sub` | the staff member's id |
| `sid` | the install's id |
| `full` | `true` when the staff member is the store's owner or has Full access |
| `iat`, `exp` | issued, expires (`exp − iat` = 60) |
| `jti` | a unique id |

Verify it with any JWT library: HS256 only, the shared secret as the key (its UTF-8 text), `iss`,
`aud`, and the expiry (allow a few seconds of clock skew). Then trust `dest` and `sub`. Keep sensitive
settings to `full: true` (connecting your app to an account, creating keys other tools use, turning on
money features; [app policy](app-policy.md) §3.8); an internal app reads it as `ctx.full` in its screen
API. Send it from
your page to your server in a header; never in a cookie. For a fresh one (they last a minute),
ask the bridge.

### The bridge

`window.postMessage` between your page and `window.parent`. Every message is an object with a
`type`; you may add an `id` (a string of up to 64 characters) to any message, and the reply carries
it. Send with `parent.postMessage(message, "*")` and accept messages only when
`event.source === window.parent`. Unknown types and malformed fields are ignored.

The dashboard sends:

- `{ type: "init", theme, language, dir, store: { name }, screen, context, jobs }`: when the frame loads,
  whenever the theme or language changes, and in reply to `init`. `context` is set in dialogs and
  cards: `{ page, ids, target? }` (the record's id, up to 250 selected ids, or none on a new record;
  `target` in cards). `jobs` lists the jobs the store linked your app for (`["shipping"]`; §7, "Linking
  a provider app").
- `{ type: "linked", jobs, id?, ok? }`: the jobs changed (linked or unlinked anywhere in the dashboard), or the
  answer to your `link` (then with its `id`, and `ok`: `true` when the merchant linked it, `false` when they skipped).
- `{ type: "invoice", id, invoice, status }`: the merchant closed the dialog your `invoice` opened; `status` is the
  invoice's now (`requested` when they decided nothing).
- `{ type: "token", id, token }`: a fresh ID token, in reply to `token`.
- `{ type: "save", id, context }`: a card with unsaved changes: the merchant clicked Save. Shintro
  saved its record first, so `context.ids` has its id (a new record's too). Save, then answer
  `saved` or `save-failed` with the same `id`, within 10 seconds.
- `{ type: "discard" }`: a card: the merchant discarded their changes.
- `{ type: "changed", context }`: a card: its record changed on the page (marked paid, refunded,
  cancelled, fulfilled or saved). Load what you show again.
- `{ type: "error", id, for, message, code? }`: a refused request. `code: "job"` on a `link`: the installed
  version doesn't provide that job.

Your page sends:

| Message | Does |
|---|---|
| `{ type: "init" }` | asks for `init` again |
| `{ type: "token" }` | a fresh ID token (an `error` when the app is off or the session ended) |
| `{ type: "toast", message, error? }` | a toast: plain text, cut to 200 characters (over 1 000 is ignored) |
| `{ type: "title", title }` | the screen's title (one line, cut to 80) |
| `{ type: "loading", loading }` | a spinner by the title |
| `{ type: "navigate", to: { screen: "/path" } }` | opens another of your screens (listed in `screens`) |
| `{ type: "navigate", to: { page, id } }` | opens a Shintro page: `order`, `product`, `customer`, `collection`, `draft-order` or `purchase-order`, by its 24-hex id |
| `{ type: "navigate", to: { page: "settings", section } }` | opens Settings where a job your app provides is chosen (`section`: the job, `"shipping"`) |
| `{ type: "link", job? }` | asks the merchant to link your app for a job it provides (all of them without `job`). Shintro shows its own dialog; the answer is `linked`. Send it any time from a screen (without a click it opens once, never again after a Not now); from a card or a dialog, only from a click handler. An `error` when the app doesn't provide the job, or the person can't change the store's settings |
| `{ type: "invoice", id, invoice }` | shows the merchant an invoice you sent (`invoice`: its id) in Shintro's own dialog, to pay or decline; the answer is `invoice`. Send it from a click handler. An `error` when it isn't yours, or the person can't pay the store's invoices |
| `{ type: "open", url, popup? }` | opens a page outside the dashboard: any `https` address, in a new tab (`popup: true`: a small window, for a sign-in). Send it from a click handler (an `error` otherwise). The page gets no opener and no referrer; a popup can close itself with `window.close()` (at the end of a sign-in) |
| `{ type: "close" }` | closes a dialog |
| `{ type: "resize", height }` | a dialog's or card's height, 120 to 2 000 px |
| `{ type: "dirty", dirty }` | a card has unsaved changes (`true`): the page's save bar shows; `false` when they're gone |
| `{ type: "saved", id }` | a card saved, in reply to `save` |
| `{ type: "save-failed", id, message }` | a card couldn't save: the message shows, and the save bar stays |
| `{ type: "reload" }` | a card or dialog changed the record (through the Admin API): the page fetches it again |

### Linking a provider app

An app with `provides` (payments, shipping, tax, confirmation …) does nothing until the merchant **links** it to
the job: installing it isn't enough, and many merchants don't know that. **Your app asks, Shintro does the rest:**
call `kit.link(job)` and Shintro's own dialog opens over your screen. It says what changes, lets the merchant pick
the markets, locations or channels where the job has them, and warns when it replaces another app. Only their
yes links the app: never build a dialog of your own for it, and an app can't link itself or change Settings.
Your screen may say it isn't linked yet, with a button that calls `kit.link`.
(The app's page in the dashboard also has **Link app** beside each job.)

Ask once your app is ready to work, for example when its account or keys are saved:

```js
// With the screen kit of the starter and the internal apps
const linked = await kit.link("shipping") // false: Not now, or this person can't change settings
kit.jobs.includes("shipping") // whether it's linked, once `init` has come (kit.ready)

// An alert on your screen while it isn't linked, with a button that asks
const alert = h("div", { className: "alert", role: "status" },
  h("span", {}, "Shoppers can't pick this courier at checkout yet."),
  h("button", { type: "button", className: "btn sm", onclick: () => kit.link("shipping") }, "Link"))
const show = () => { alert.hidden = kit.jobs.includes("shipping") }
kit.ready(show)
addEventListener("linked", show) // in the starter's server/static/kit.js: kit.on("linked", show)
document.querySelector("main").prepend(alert)

// Without it
parent.postMessage({ type: "link", id: "1", job: "shipping" }, "*")
```

- **The merchant decides.** They may skip it, so keep the rest of the app working. After a **Not now**, asking by
  itself answers `false` with no dialog on that device; a click on a button of yours always opens it again.
  Already linked: it answers `true` with no dialog.
- **Is it linked?** `jobs` in `init` and `linked` on a screen, `jobs` in `GET /shop` from your server. It lists a
  job once it's linked in at least one market, location or channel. No event is sent when it changes.
- A newly linked carrier or payment app comes last at checkout; the merchant drags it into place in Settings.

### A product card that saves with the page

```html
<!doctype html>
<style>body { margin: 0; background: transparent; font: 14px system-ui; }</style>
<label>Care instructions <textarea id="care" rows="3"></textarea></label>
<script>
  const token = new URLSearchParams(location.search).get("id_token")
  const send = (message) => parent.postMessage(message, "*")
  const care = document.getElementById("care")

  care.addEventListener("input", () => send({ type: "dirty", dirty: true }))

  addEventListener("message", async (event) => {
    if (event.source !== parent) return
    const message = event.data
    if (message.type === "init") {
      const [product] = message.context.ids // none on a new product
      if (product) {
        const res = await fetch(`/api/care/${product}`, { headers: { "X-Shintro-Id-Token": token } })
        care.value = (await res.json()).text ?? ""
      }
      send({ type: "resize", height: document.body.scrollHeight })
    }
    if (message.type === "save") {
      const [product] = message.context.ids
      const res = await fetch(`/api/care/${product}`, {
        method: "PUT",
        headers: { "X-Shintro-Id-Token": token, "Content-Type": "application/json" },
        body: JSON.stringify({ text: care.value }),
      })
      send(res.ok ? { type: "saved", id: message.id } : { type: "save-failed", id: message.id, message: "Couldn't save the care instructions." })
    }
    if (message.type === "discard") location.reload()
  })
</script>
```

Refresh the token through the bridge (`{ type: "token" }`) when it's older than about 40 seconds.

Internal apps' screens and embeds are served by Shintro at `/apps/<handle><path>` and call their
own **screen API** at `/apps/<handle>/api/…` with the token in `X-Shintro-Id-Token`.

### Signing in to another service (OAuth)

Your screens run in a sandbox: a page that redirects or opens a popup itself stays sandboxed, and a
provider's sign-in page can't work there. Ask the dashboard to open it instead, with `open`. A
window the dashboard opens is a normal one, with no way back to the dashboard or your screen.

1. **The screen** gets a one-time start link from your server first, then opens it on the merchant's
   click (`kit` is the screen kit of the starter and the internal apps; without it, send
   `{ type: "open", url, popup: true }` yourself):

   ```js
   let start = await kit.api("/oauth/start", { method: "POST" }) // your screen API, with the ID token
   connect.onclick = () => {
     kit.open(start.url, true) // straight from the click: a page opens only right after one
     waitForConnected()        // poll your own API (5 below)
   }
   ```

   Ask for the link before the click, not in it: some browsers allow a window only within a second
   of the click. Get a new one when it expires or after it was used.
2. **Your server** makes the start link: a random ticket, single use, valid for 5 minutes, kept with
   the store and staff member from the ID token. Never put the ID token, a secret or a store's data
   in the link.
3. **The start page** (`/oauth/start?ticket=…`, on your own address) spends the ticket, keeps a random
   `state` and a PKCE verifier with the store, then redirects to the provider's sign-in.
4. **The callback** (an exact redirect address registered with the provider, on your own address):
   check `state` once, exchange the code with the PKCE verifier and your client secret on your
   server, and keep the tokens there, encrypted, never in a browser. Show "Connected. You can close
   this window." and call `window.close()`.
5. **The screen** finds out by asking your own API every couple of seconds (for up to 5 minutes)
   whether the store is connected. The window and your screen can't talk to each other (no opener,
   and browsers keep their storage apart).

Internal apps: the start page is an endpoint on the store's own address
(`/hooks/in/<handle>/<install>/start`), the tokens are kept with `ctx.db.encrypt`, and the callback is
the **shared address** (§9 "Endpoints have two addresses"), because a provider accepts only
redirect addresses registered with it and a store's own address differs per store:

1. Register `https://<Shintro's API>/hooks/in/<handle>/callback` with the provider (any endpoint
   name; `callback` here).
2. In the start page, make a random nonce, keep it with the PKCE verifier in `ctx.db`, and send
   `state: await ctx.signState(nonce)` and `redirect_uri: new URL(req.url).origin +
   "/hooks/in/<handle>/callback"`.
3. In `endpoints.callback`, refuse it unless `ctx.shared`; read `state` and take its nonce (the
   fourth part: `v1.<store>.<expires>.<nonce>.<signature>`); find the nonce you kept for this store
   and delete it (once only); then exchange the code with the PKCE verifier and keep the tokens
   sealed.

Shintro has already checked the signature, the expiry and the store, so a forged or replayed-late
`state` never reaches you; keeping the nonce once stops a valid one being used twice, or another
person's sign-in being linked to this store.

## 8. The app proxy

With `"proxy": true`, a shopper's request to `https://<store>/apps/<handle>/<path>?<query>` reaches
your server at `<url>/proxy/<path>?<query>`, so your block scripts can call you on the store's own
origin, with the store and the signed-in customer added and signed by Shintro (cookies never reach
you).

| Header | Value |
|---|---|
| `X-Shintro-Store` | the store's id |
| `X-Shintro-Customer` | the signed-in customer's id; empty when there's none, or without `read_customers` |
| `X-Shintro-Timestamp` | Unix seconds |
| `X-Shintro-Request-Id` | a fresh UUID |
| `X-Shintro-Signature` | `base64(HMAC-SHA256(secret, message))`, comma-separated during a rotation |

Also passed on: `Content-Type`, `Accept`, `Accept-Language`. The message:

```
proxy:<METHOD>
<path>          the path you received, starting /proxy/
<query>         without "?" ("" when there's none)
<app handle>
<store id>
<customer id>   "" when none
<request id>
<timestamp>
<sha256 hex of the body>   (of the empty string when there's no body)
```

Verify it as you verify hooks (any signature matches, timestamp within 300 s, the request id not
seen before). Answer within 5 seconds, at most 1 MB; redirects aren't followed. Your answer is
served as data (`Content-Security-Policy: sandbox`, no `Set-Cookie`; only `Content-Type`,
`Content-Language`, `ETag` and `Last-Modified` come back): block scripts fetch it, it never runs as
a page. At most 60 requests a minute per app, store and shopper.

## 9. Endpoints

External apps receive their gateways' and services' webhooks at their own URLs. Internal apps have
**endpoints** instead: `https://shintro.com/hooks/in/<handle>/<install id>/<name>` (any method), routed
to the Worker's `endpoints[name]` with the install's store, so a gateway's webhook or a return page
reaches the right store. A payment app's `payments/start` input carries the base,
`endpointsUrl`. Verify the caller yourself (the gateway's signature): Shintro only routes. Up to
1 MB, 300 a minute per install. The request arrives as it was sent, without its cookies: a
service's own `Authorization` (a connector's `Bearer` token, `Basic` credentials) and `X-API-Key`
reach your endpoint, so check them against what you gave that service. Shintro's own sign-ins never
do (its tokens, a staff session, API keys, OAuth clients): Shintro drops those, so never ask anyone to
send them. Screens and the app proxy get neither header. Answers are sandboxed on Shintro's address (no cookies, storage,
forms or popups) and run no script, so a return page should redirect. A page that needs a script
(a sign-in's last page calling `window.close()`) sends its own `Content-Security-Policy` with a
`script-src` (a nonce): then both policies apply and that script runs, still sandboxed.

## 10. Lifecycle and privacy events

Every app lists all 8 as post webhooks (`app/lifecycle-missing` otherwise). They carry their whole
payload, so they take no `fields`.

| Event | When | What to do |
|---|---|---|
| `app/installed` | the store installed you | set up (indexes, defaults) |
| `app/updated` | the store moved to another version (`from`) | migrate |
| `app/disabled` | you were turned off: by the merchant, or by Shintro when the store runs more apps than its plan allows | stop work for the store |
| `app/enabled` | turned on again (by the merchant, or by Shintro once the store's apps fit its plan) | resume |
| `app/uninstalled` | uninstalled: your access is revoked, your data in Shintro deleted | stop, and delete what you hold |
| `privacy/customer-export` | the merchant exported a customer's data (the customer's page, Export data) | send the merchant what you hold about them (`customer`, `orders`) |
| `privacy/customer-erase` | the merchant erased a customer (Erase personal data): the customer is already deleted, their orders kept without their details | delete what you hold about them |
| `privacy/store-erase` | the store uninstalled you, or its deletion became final (7 days after the owner deleted it) | delete everything you hold for the store |

`app/disabled` and `app/uninstalled` reach you even though the install is off. Your obligations
under the privacy events stand whether or not you subscribed to the data in question.

**Plans limit apps.** A store's Shintro plan can limit how many apps it installs (every install
counts: public, private and test) and runs at once. Installing past the limit is refused, and the
merchant sees the upgrade dialog. A store left running more than its plan allows (after a downgrade)
gets an hour's warning; then Shintro turns every app off (`app/disabled`), the merchant turns up to
the limit back on, and Shintro turns the rest on again once they all fit (`app/enabled`). Handle
both events at any time. Developing an app? Ask Shintro to add you to its testers: their stores
install up to 10 apps (or the number Shintro sets) whatever their plan.

### Privacy policy and terms

`listing.privacy` links your privacy policy. It's required once the app asks for a personal field
or a personal scope (`app/privacy-required`). `listing.terms` links your terms of service, if the
app has its own. Both are https links, shown on the app's App Store page.

**What the privacy policy covers**, in plain words a merchant can pass on to their shoppers:

- who you are, and that you handle the store's data on the merchant's behalf;
- what you receive from Shintro (the fields and scopes you ask for) and why;
- where you send it (your servers, other services) and what you keep, for how long;
- what you do on `privacy/customer-export`, `privacy/customer-erase`, `privacy/store-erase` and
  `app/uninstalled`;
- what the optional scopes the merchant approves let the app do (refunds, discounts …);
- how to reach you about privacy.

**External apps** host both pages on their own site.

**Internal apps** keep theirs in the app's folder, and shintro.com builds the pages from it:

```
apps/<handle>/legal/
  privacy.en.md      the privacy policy; privacy.ar.md … per language (English shows meanwhile)
  terms.en.md        its terms of service (optional), the same way
```

app.json links them: `"privacy": "https://shintro.com/legal/apps/<handle>/privacy/"` and
`"terms": "https://shintro.com/legal/apps/<handle>/terms/"`. Each file is front matter, then the text:

```md
---
title: Stripe Payments by Shintro Privacy Policy
description: How the Stripe Payments by Shintro app for Shintro stores handles information.
updated: 2026-12-15
---
The intro. {company}, {email} and {privacyEmail} become Shintro's details; {privacy} and {terms}
link Shintro's own Privacy Policy and Terms of Service.

## What the app keeps {#kept}

A paragraph.

- A list item.
- Another.
```

`description` is one line, for search engines and the card on shintro.com/legal/. The text has
`## ` sections (give each an `{#id}` anchor, the same in every language), paragraphs and `- `
lists, blocks separated by a blank line. `tests/apps/legal.test.ts` checks the files and the
listing links. The pages (`/legal/apps/<handle>/privacy/`, in every language) go live with the
next homepage build (`npm run build` in public/homepage), listed on the Legal page, in the sitemap
and in llms.txt.

## 11. Payment apps

`"provides": [{ "module": "payments", "currencies": ["PKR", "USD"], "refunds"?: "partial" | "whole" |
"none", "checkoutOrigins"?: ["https://pay.gateway.example"] }]`, the `write_payments` scope, and the
pre webhooks `payments/start`, `payments/confirm`, `payments/check` and `payments/refund` (plus
`payments/capture` + `payments/void`, and `payments/vault` + `payments/charge` + `payments/revoke`,
each group whole when you support it). The merchant links you in Settings › Checkout (Payment apps); checkout lists
you only for orders in one of your `currencies`.

**Your card's name** (`"label": "Stripe"` in the same entry): what checkout calls you, the
gateway's own name, when your app's name says more ("Stripe Payments by <developer>", which the
policy asks of an app named after another company). Without it, checkout shows the app's name.

**Your card's marks** (`"methods": ["visa", "mastercard", "apple-pay"]` in the same entry, in order):
the ways to pay your checkout card shows, as Shintro's own icons (up to 4 shown, then "+N"). You pick
keys; you never bring your own images to checkout. Without `methods` the card shows your app's logo.
The keys: `visa`, `mastercard`, `amex`, `discover`, `diners`, `jcb`, `unionpay`, `maestro`, `apple-pay`, `google-pay`, `samsung-pay`, `paypal`, `venmo`, `klarna`, `afterpay`, `clearpay`, `tabby`, `tamara`, `ideal`, `bancontact`, `sofort`, `giropay`, `blik`, `przelewy24`, `twint`, `mobilepay`, `swish`, `vipps`, `interac`, `mada`, `stc-pay`, `knet`, `benefit-pay`, `meeza`, `fawry`, `easypaisa`, `sadapay`, `nayapay`, `upi`, `rupay`, `netbanking`, `paytm`, `alipay`, `wechat-pay`. A brand that's missing needs its official asset:
ask Shintro to add it.

1. **Start** (`payments/start`). Shintro has saved the order (stock taken, the cart kept) and a
   pending session. You get the `session` (`id`, `orderId`, `orderNumber`, `amount` after gift cards
   and store credit, `currency`, `test`), the `payer`, the `returnUrl` (the order page with
   `?session=<id>`) and `cancelUrl`. Answer:
   - `{ "action": "redirect", "url", "reference"? }`: send the shopper to your gateway;
   - `{ "action": "post", "url", "fields", "reference"? }`: the shopper's browser posts `fields` there
     (at most 50);
   - `{ "action": "pending", "reference"? }`: they approve it elsewhere (a wallet app);
   - `{ "action": "fail", "message" }`.

   `url` must be on your `url`'s origin or a `checkoutOrigins` entry. A failure, a timeout, a `fail`
   or another origin rejects the session and cancels the order (stock, gift cards and store credit
   go back); the shopper picks another way to pay.

   **Stores that take payment first** (Settings › Checkout, "Place the order only after the payment
   succeeds"): the order is held, not placed, until you resolve the session. Your `payments/start`
   gets the same `orderId` and `orderNumber`, but nobody (the merchant, other apps, the customer) sees
   that order, and no `orders/created` reaches anyone, until the payment succeeds. One that fails, is
   cancelled or expires leaves no order: its number is never used, and you may never hear of that
   order again. Resolve and reject exactly as you would otherwise.
2. **The shopper comes back** to `returnUrl` with whatever your gateway added. Shintro asks you
   (`payments/confirm` with those `params`: check them with your gateway, never trust them) and
   applies `paid` or `authorized` (with your gateway's payment `reference`), `failed`, or `pending`
   ("We're confirming your payment").
3. **Your gateway's notification** goes to your server. Verify it, then settle through the Admin
   API: `POST /appApi/api/payments/sessions/<id>/resolve { "reference", "amount"?, "currency"? }`
   (when sent, they must be the session's: otherwise 409 and nothing changes) or `…/reject
   { "message"? }`. Both answer `{ "returnTo" }`. Each applies once: resolving twice changes nothing;
   a payment after a decline still counts; one after the order was cancelled, or a second one, makes
   the order paid with a refund request.
4. **No answer** (the shopper closed the tab): after 60 minutes Shintro asks `payments/check`;
   `paid` resolves, `failed` lets the order go, `pending` (or no answer) asks again every 5 minutes
   for up to 24 hours.
5. **Refunds** (`payments/refund`). Shintro reserves the amount first, then calls you with `amount`,
   the session (its `reference` is your gateway's payment) and `idempotencyKey`: pass it to your
   gateway, the same key comes again on a retry. Answer `{ "status": "done", "reference", "amount" }`
   (less than asked records what you refunded), `{ "status": "failed", "message"? }` (nothing moved),
   or `{ "status": "pending", "reference" }` (your gateway is still processing it; settle it later
   with `POST /appApi/api/refunds/<idempotencyKey>/resolve { "status": "done", "reference",
   "amount"? }` or `{ "status": "failed", "message"? }`). A timeout keeps it pending; Shintro asks
   again with the same key every few minutes (and the merchant's **Retry refund** does too) for up
   to 20 hours after the first try, so honour the key for at least that long. `"refunds": "whole"` limits refunds to whole payments;
   `"none"` means refunds happen in your portal and Shintro never calls `payments/refund`.
6. **Saved methods** (subscriptions): a paid order with a subscription line asks `payments/vault`
   (the customer and the paid session: `saveMethod` was true on its start). Answer `{ "status":
   "saved", "method": { "id", "brand", "last4"?, "expiresMonth"?, "expiresYear"? } }` (keep the
   gateway's token yourself; `id` is your handle for it). Renewals call `payments/charge` with that
   `method.id`, the amount and an `idempotencyKey` per try (`done`, `pending` or `failed`; pending is
   asked with `payments/check` before the next try, so a renewal is never charged twice).
   Cancelling calls `payments/revoke`.
7. **Test mode:** a test install's sessions have `test: true`, and their orders are marked test (no
   gift cards, no e-invoice). Never charge real money for a test session, and never answer a real
   session as paid through your gateway's sandbox or test keys: decline its start (`fail`, saying
   why). A discount applied at the gateway is paying less than asked: not `paid`.
8. **Money moved in your portal.** When the merchant refunds or captures in your provider's own
   portal, keep the Shintro order in step: a refund is `POST /orders/:id/refunds` with `method:
   "manual"` (`write_refunds`: recorded, nothing moves again), and a capture of an order still
   awaiting payment is `POST /orders/:id/pay` (`write_order_payments`). Ask for those scopes in
   `optionalScopes` if the app works without them. The order's `transactions` then match the portal.

## 12. Carriers, the order lifecycle and confirmation apps

`"provides": ["shipping"]` with `shipping/rates` (and optionally `shipping/book`). Several carriers
can be linked at once.

- **Rates** (`shipping/rates`): at checkout, every linked carrier is asked at once, within checkout's
  budget, after Shintro's own rates. It's non-critical: a carrier that fails or is late is left out,
  and the merchant sees why under your app in Settings › Shipping ("Failing", with the last failure).
  Answer `{ "rates": [{ "id", "name", "description"?, "price", "currency"?, "freeOver"?, "estimate"?:
  { "minDays", "maxDays" } }] }` (ids unique; `[]` when you don't deliver there). `description`
  (up to 200 characters, the shopper's language) shows under the rate's name at checkout.
  `quote.language` is that language (`en`, `ar` …): word the rate's name and description in it.
  - **Currency:** price in `quote.currency`, or in the store's own currency (`GET /shop` `currency`, an
    internal app's `ctx.store.currency`) with `"currency"` on the rate: Shintro converts it at the
    market's rate, as it does the merchant's own rates. Any other currency leaves the rate out.
  - **`estimate`** (business days in transit): send it with every rate. Checkout adds the store's
    processing time and counts the store's working days, cut-off time and holidays. A rate without one
    shows the store's default delivery time (Settings › Shipping and delivery), if it has one.
  - **`freeOver`** (in the rate's currency): the rate is free once the subtotal reaches it. The shopper's choice is saved as the order's
  `carrier` (`app:<handle>`) and `shippingMethod` (the rate's name). The order keeps the quote's
  `parcel` (grams with the package's weight, and its centimetres): ask for `order.parcel.weight` (and
  the sizes) in your order hooks' `fields`; `GET /orders/:id` has it too.
- **Booking** (`shipping/book`): when the merchant fulfils an order shipped with your rate and types no
  tracking number. You get the order, the shipment (lines, weight and size, the cash to collect on
  delivery), `from` (the location) and `to`; answer `{ "trackingNumber", "trackingUrl"?, "labelUrl"?,
  "carrier" }` (https links). It has the slow limits. A failure fulfils the order without tracking,
  and the merchant is alerted. `test: true` means book nothing real.
  When you know when the parcel will arrive, add `"estimate": { "from": "YYYY-MM-DD", "to": "YYYY-MM-DD" }`:
  it replaces the order's delivery estimate (`order.deliveryEstimate`, `source: "courier"`), shown on the
  order's status page and in the shipping email.
- **The cash to collect** is `shipment.codAmount` in `shipping/book`, and `order.codAmount` in the
  order events (`orders/created`, `orders/edited`, `orders/payment-changed` …): the total less gift
  cards and store credit, present only while the order is cash on delivery and unpaid (absent:
  collect nothing). Ask for it as a field and never work it out from the total. A courier that books
  on `orders/created` updates (or cancels and rebooks) its shipment when `order.codAmount` changes on
  a later event.
- **The shopper pays exactly `codAmount` at the door** (policy §7.9). It already includes the store's
  shipping charge, which can differ from your courier's fee (free shipping, a flat or manual rate, a
  converted price). If your courier adds its own fee for the receiver to pay, send `codAmount` less
  your courier's actual fee for that shipment as the goods amount, never less the store's
  `shippingTotal`. When `codAmount` is less than that fee, or absent, the store pays the fee ("sender
  pays") and the courier collects `codAmount`, or nothing. Example: `codAmount` 5,000 with free
  shipping and a courier fee of 1,000: goods 4,000, the courier adds 1,000, the shopper pays 5,000.
- **A courier that takes cash only in fixed steps** (say quarters of a dinar) is the one exception: round
  by less than one step, down or up as the merchant chose in your settings (down until they choose).
  Down: report what was collected with `rest: "not_collected"`, so the order doesn't stay partly paid.
  Up: say so at checkout, in your rate's frame, before the shopper pays.
- **Book once per key:** `shipping/book` carries an `idempotencyKey` (`book:<order id>:<n>`). A
  booking Shintro didn't get the answer to (a timeout, or a crash before it was saved) is asked
  again with the same key when the merchant tries again: answer with the shipment you already booked
  under it (keep the key with your booking for at least a few days), and pass the key to your
  courier's API when it takes one (else your own reference, such as the order number). The key
  changes only for a deliberate new booking. A fulfilment app (`fulfillments/request`) gets one the
  same way (`fulfil:<order id>:<n>`, a new one only after it rejected the order), and an e-invoicing
  app (`e-invoices/issue`) gets `einvoice:<order id>:invoice` on every retry of the order's invoice:
  issue one invoice per key.
- A store can't uninstall a carrier app while an order still waits for its booking.
- **Ship with and Change courier:** the merchant can book an order with any of the store's carrier
  apps, not only the shopper's checkout choice. Another courier gets no `service` or `options` (those
  were for the checkout's courier). On a fulfilled order not yet delivered, Change courier asks the app
  that shipped it to cancel: add the optional group `[shipping/cancel]` and answer `{ "status":
  "cancelled" }`, `{ "status": "requested", "message"? }` or `{ "status": "failed", "message" }` (key
  `cancel:<order id>:<tracking>`). `requested` is for a courier that decides later (it has the
  parcel): the order stays with you, locked (the merchant can't confirm it away while your app is
  installed and on), until you report the shipment `cancelled` (the order opens again), `returned` or
  `delivered` through delivery updates; Change courier asks you again meanwhile. Without the group,
  when you fail, or with no valid answer in time, nothing is cancelled: the merchant cancels with the
  courier and confirms (Shintro never opens the order by itself); then the order opens to be fulfilled
  again (a new booking key).
- **The order ships another way before you fulfilled it:** if you make a shipment when the order is
  placed, add the optional group `[shipping/release]`. When the merchant ships it with another
  courier app, types a tracking number, or another app fulfils it, Shintro asks you (the checkout's
  courier) first: cancel your shipment and answer `{ "status": "released" }`, also when you had none
  or the typed `shipment.trackingNumber` is your own (keep that one). `{ "status": "failed",
  "message" }`, or no valid answer, stops it: the merchant sees your message and may confirm they
  cancelled it with the courier (another app fulfilling it gets a 409). Key
  `release:<order id>:<n>`. You aren't asked when you fulfil it yourself.
- **Cash on delivery marked paid:** when the merchant marks an unpaid cash-on-delivery order paid
  (money taken outside Shintro) and you have it (you booked it, else it's your checkout rate) and it
  isn't delivered, Shintro asks you first so the shopper isn't asked to pay twice: add the optional
  group `[shipping/cod-paid]`, have your courier stop collecting (or confirm there's no shipment), and
  answer `{ "status": "updated" }`. `{ "status": "failed", "message" }` (or no valid answer) refuses
  Mark as paid: the merchant sees "You can no longer accept the payment for this order from
  outside!". `shipment` is there once the order was fulfilled with you; key `cod-paid:<order id>`.
  You aren't asked when you mark it paid yourself (`POST /orders/:id/pay`).
- **Delivery updates:** `POST /appApi/api/shipments/<trackingNumber>/events { id, status, at,
  message?, location? }` for a shipment you shipped (an order you booked, or fulfilled through
  `POST /orders/:id/fulfill`, with `write_fulfillments`; or a transfer you booked). Map your courier's
  own statuses to these. `status`: `in_transit`, `out_for_delivery`,
  `delivered`, `failed`, `returned`, `on_hold` (held: a delay, an address check; no email) or
  `cancelled` (your courier cancelled it: the order opens to be fulfilled again, no email, and its
  tracking number is no longer the order's). Events for a tracking number the order no longer has
  (after Change courier or `cancelled`) are refused with 404. `id` is your courier's event id (a repeat changes nothing,
  answered `applied: false`); an event older than the newest (`at`) joins the history without
  moving the status back. Orders: the fulfilment's status and history, a timeline line,
  `fulfillments/tracking-updated` (and `fulfillments/delivered`), and the customer's Out for
  delivery, Delivered or Delivery failed email (with your `message`). Feed it from your courier's
  webhooks, or poll its tracking for open shipments.
- **Partial delivery:** a `delivered` event may say what the shopper kept, `kept: [{ index, quantity
  }]` (by line index; lines left out were kept whole). The order is delivered and flagged `partial`, and
  staff receive what came back as a return (restocked, or recorded as a loss). A courier that can't
  deliver part of an order never sends `kept`: everything is delivered. Staff can also mark any order
  delivered by hand, yours included.
- **Cash on delivery: tell Shintro how much your courier collected, when it says.** Shintro never marks
  a cash on delivery order paid by itself when it's delivered. When your courier's system reports the
  cash collected, you report it; that's optional, as many couriers don't. Add the scope `write_order_payments` and either send it with the delivery, `delivered` with
  `collected` (the answer has `paid`: true once it's paid in full), or, when your courier reports the cash
  later, `POST /orders/:id/pay { collected, rest? }` with an `Idempotency-Key`. `collected` is in minor
  units of the order's currency: the cash actually taken, never the amount expected, and `0` when the
  shopper paid nothing (they kept the parcel and promised to pay later). On a partial delivery (`kept`)
  it's what the shopper paid for what they kept.
  - All of the balance due: the order is paid.
  - Less: the rest is **still owed** by default. The order stays `pending` with `paidAmount` (Partially
    paid), its `codAmount` becomes the balance, and later collections add up until it's paid.
  - `rest: "not_collected"`: the rest is written off instead (refused items, or a debt that won't be
    paid). It's paid, and the rest recorded as not collected (no money moves, the shopper isn't emailed).
  - More than the balance is refused (`400`). A delivered event's `collected` counts once: a repeat of
    the same event isn't counted again.
  - If your courier's system doesn't report collections, send nothing: the order stays unpaid and staff
    record the cash (they're asked the amount and the rest too). Or offer the merchant a setting, off at
    install unless Shintro agreed otherwise for your app, to mark it paid when it's delivered:
    `POST /orders/:id/pay` without `collected` (paid in full) after the delivered event (app policy §7.10).
  - `collected` on any status other than `delivered`, or `rest` without `collected`, is `400`; without
    the scope it's `403` (nothing is recorded).
- **Transfers** (stock moved between the store's locations): add the optional groups
  `[shipping/book-transfer, shipping/cancel-transfer]` (and `[shipping/quote-transfer]` for cost
  estimates) and the merchant can pick you on a transfer, or as their default. `quote-transfer`
  answers `{ cost, currency, expiresAt, quote? }` (Shintro asks again after `expiresAt`).
  `book-transfer` (slow limits, key `transfer:<id>:0`) answers `{ trackingNumber, carrier,
  reference, trackingUrl?, labelUrl?, cost?, screen?, cancel?: { until? } }`, or `{ status:
  "failed", message }` (the transfer stays a draft and the merchant sees why). Keep the booking in
  your database: Shintro stores `reference` and the key details, and **View in <app>** opens
  `screen`. `cancel` says the courier allows cancelling (until `until`); without it the transfer
  can't be cancelled. `cancel-transfer` answers `cancelled`, or `failed { message }`, which blocks
  the cancel. Delivery updates work the same way, and a delivered transfer is received in full
  (`inventory/transfer-updated`). Transfer hooks carry no personal data.

### The order lifecycle

An order moves **new → preparing → fulfilled → delivered → returned**, or is **cancelled**. Preparing is
optional, and a delivered order can still be returned. The stage is worked out from the order (never
stored), and hooks carry it as `order.stage`, with `order.partial` (part was refused or came back) and
`order.returns`. Confirmation and payment are separate from the stage (below, and §11).

Every move runs a pre hook that can stop it (answer `{ "action": "block", "message" }`: staff see your
message), then a post event:

| Move | Made by | Pre (can block) | Post |
| --- | --- | --- | --- |
| Preparing, or back to new (`undo`) | staff; apps (`POST /orders/:id/prepare`) | `orders/prepare` | `orders/preparing` |
| Delivered | your delivery updates; staff | `orders/deliver` (`kept` on a partial delivery) | `orders/delivered` and `fulfillments/delivered` |
| Return received | staff; apps (`POST /orders/:id/returns`) | `returns/receive` | `orders/returned`, and `inventory/loss-recorded` for items not restocked |
| Confirmed, or set back | staff; confirmation apps (`POST /orders/:id/confirmation`) | `orders/confirm` | `orders/confirmation-changed` |

Items not restocked go into the store's **loss ledger** (Products › Losses: quantity, reason and cost),
which merchants use to count what returns cost them. The customer gets a "Preparing your order" and a
"Return received" email (each can be turned off). Older apps keep working: `fulfillments/delivered`,
`returns/requested` and `refunds/created` are unchanged.

### Order confirmation apps

Merchants who confirm orders before shipping them (common with cash on delivery) can switch on Settings ›
Order confirmation. A confirmation app asks the shopper (by WhatsApp, SMS, a call, email…) and tells
Shintro the answer.

- **Register as a provider:** `"provides": [{ "module": "confirmation", "via": ["whatsapp"] }]` (`via`:
  `email`, `sms`, `whatsapp`, `call`, `other`), with the pre webhook `orders/confirm-request` and the
  scope `write_orders` (add `write_cancellations` to cancel on a "no"). Merchants link it in Settings ›
  Apps & providers; the first in their order is the **default**, which Shintro asks for every new order.
  Staff can also ask through any linked confirmation app by hand, or confirm it themselves.
- **When Shintro asks:** only once the order is safe (never while the fraud check holds it; Mark as safe
  asks then), and only for orders that need it: orders paid online and draft orders are confirmed at
  once. With the setting off, nothing is asked.
- **`orders/confirm-request`** gives you the order. Send your message, then answer `{ "status":
  "requested" }`, or `{ "status": "unavailable", "message" }` when you can't reach the shopper (no
  phone, not on WhatsApp): staff see your message and confirm another way. Never message a shopper about
  confirming an order before Shintro asks ([app policy](app-policy.md) §5.7).
- **The answer:** when the shopper confirms, `POST /orders/:id/confirmation { "confirmed": true }`. When
  they say no, cancel it: `POST /orders/:id/cancel { "reason", "key" }`. There is no "declined" state.
- The order confirmation email waits until the order is confirmed: your answer is what sends it.

### Supplier apps

A supplier app is one merchants **buy stock through**: a wholesaler, a sourcing service, a manufacturer. Once
linked it's one of the store's suppliers in Products › Purchase orders, next to those they order from by hand.
A store can link several.

- **Register as a provider:** `"provides": [{ "module": "supplier" }]` with the pre webhook `suppliers/order` and
  the scope `write_inventory`. Optional: `suppliers/quote` (prices before ordering) and `suppliers/cancel`. The
  merchant links it in Settings › Apps & providers, or from your `kit.link("supplier")`.
- **`suppliers/quote`** sends a draft's lines, the location they go to (with its address) and the store's
  currency. Answer in that currency: `{ currency, lines: [{ variantId, cost }], shipping?, message?, quote?,
  expiresAt? }`, leaving out lines you don't sell. The costs go on the purchase order, and `quote` comes back when
  it's ordered, if nothing changed and it still holds.
- **`suppliers/order`** (slow limits) comes when the merchant presses Place order. Take it **once per
  `idempotencyKey`** and answer `{ reference, status?, message?, expectedAt?, screen?, cancel? }`. `status` is
  `awaiting_payment`, `confirmed` (default) or `processing`. `screen` is your page for the order (**View in
  <app>**). `cancel` says the merchant may still cancel (until `until`, when given); without it they can't. Can't take
  it? Answer `{ status: "failed", message }`: it stays a draft and the merchant sees why. Check `deliverTo` here if
  you deliver only to some countries.
- **Payment** is between you and the merchant. To collect through Shintro, send an invoice with the purchase
  order's id as its `reference` (§3, Invoices to stores; the scope `write_app_invoices`), answer `awaiting_payment`, and order the goods only
  when it's `paid`. Later costs, such as freight, are another invoice.
- **Progress:** `POST /purchaseOrders/:id/status` with `awaiting_payment`, `confirmed`, `processing`, `shipped`,
  `arrived` (at your warehouse near the merchant), `out_for_delivery`, `delivered`, `on_hold` or `cancelled`, and
  optionally a `message` the merchant reads, `tracking: { carrier, number, url? }`, `expectedAt` and `cancellable`.
  `cancelled` cancels the purchase order too, when nothing of it was received.
- **Receiving stays the merchant's.** They count what arrived and receive it, which adds the stock. `delivered`
  never changes stock.
- **Orders from your own screens:** when the merchant buys in your app, add the purchase order with `POST
  /purchaseOrders` and `order: { reference, … }`, so their stock and costs stay in one place. Without `order` it's a
  draft they place themselves. `409 not_linked` when the store hasn't linked you as a supplier.
- **`suppliers/cancel`** answers `{ status: "cancelled" }`, or `{ status: "failed", message }`, which blocks it.
- These hooks carry no personal data. Unlinked, your supplier stays in the store as an ordinary one.

## 13. Checkout fields

`checkoutFields` declares fields Shintro draws in checkout (your code never runs there): `text` (with
`maxLength`), `date`, `choice` (2 to 30 `options`) and `checkbox`, each optionally `required`.
Shintro checks the answers (plain text, a choice one of its options, a date `YYYY-MM-DD`, a checkbox
`"true"`), then calls every app's `checkout/validate` with that app's own values in `fields` (by
key), so you can block the order with a message. Its `cart.shippingRate` is the rate checkout chose
(`id`, `name`, `price`, and `carrier`: a carrier app's handle), so a courier app can check the
address and phone against its own rate. The order keeps them as
`checkoutFields["<handle>.<key>"]`; post hooks give each app only its own.

## 14. Blocks, embeds and pixels

- **Blocks** (`blocks/<name>/`): Liquid with a JSON schema, as a theme block, placed by the merchant
  in the editor (type `app:<handle>/<name>`). Liquid gets `block` (its settings), `app.settings`
  (your install data: never put secrets there), `queries.<name>` (a schema's `queries`, including
  your own content types as `content.<key>`) and the page's objects. `| t`, `asset_url` and
  snippets are your package's.
- **Scoped CSS:** your `style.css` is nested under `[data-app="<handle>"]`, so it styles only your
  blocks. It's refused whole for `<`, backslashes, `@import`/`@charset`/`@namespace`, unclosed
  strings or unbalanced braces; `@font-face` and `@keyframes` don't work inside it.
- **Theme tokens:** style with the store's theme variables so blocks match every theme and both
  light and dark: shadcn's (`--background`, `--foreground`, `--card`, `--border`, `--muted`,
  `--muted-foreground`, `--primary`, `--primary-foreground` …) and Shintro's design settings
  (`--huruf-card-radius`, `--huruf-button-*`, `--huruf-input-*`, `--huruf-heading-*`,
  `--huruf-star` …; the themes guide lists them). Use logical CSS (`margin-inline-start`,
  `text-align: start`) for any direction.
- **Scripts** (`script.js`): module scripts, once per page, only on pages that use the block (or
  with the embed on). Never on the account and order pages (Liquid only there) and never in checkout.
  They run on the store's origin as reviewed app code: call your server through the app proxy.
- **The store's plan:** blocks' and embeds' scripts and pixels run only when the store's Shintro plan has
  Scripts on the storefront. Without it your blocks and embeds still render their Liquid and CSS, without
  their scripts, and pixels don't load: render something useful without JavaScript.
- **Following the chosen variant** (a price-based message, an instalment plan, a size note): the
  page isn't rendered again when the shopper picks another variant. Render one element per variant with
  `data-for-product="{{ product.id }}" data-for-variant="{{ variant.id }}"`, the chosen one shown and the
  rest `hidden`; the store shows the matching one wherever your block is. From a script, listen for
  `shintro:variant` on `document`: `detail` is `{ product, variant: { id, options, available, price,
  compareAtPrice }, currency }`, prices in the shopper's currency in whole units (1760 = 1,760.00). Both
  are a stable contract (the themes guide, "The variant event").
- **Site-wide embeds** (`embeds/<name>/`, listed in `embeds.storefront` as `{ "target": "head" | "body.start"
  | "body.end", "name": "<name>", "consent"?: "analytics" | "marketing" | "functional" }`): widgets at the
  start or end of `<body>`, switched on per store in the editor's App embeds.
- **Head embeds** (`"target": "head"`): tags in the page's `<head>`, such as a search engine's
  verification tag from your install data (`<meta name="google-site-verification" content="{{
  app.settings.verification }}">`). Only its `<meta>` and `<link>` tags show (never `http-equiv`); anything
  else is left out (the app check warns), and its `script.js` loads as any embed's. They show whatever
  the store's plan, as they run nothing; never a `robots` tag or another site's `canonical` (app policy §6.5). With `consent`, the embed's
  `script.js` loads only once the shopper allows that kind (below); its markup still renders. A chat,
  help or accessibility widget uses `functional`.
- **Pixels** (`pixels/<name>.js`): customer-event code, each in its own hidden
  `<iframe sandbox="allow-scripts">` with a CSP allowing only your `csp.connect` origins. Nothing
  loads before the shopper allows it: `pixels[].consent` names the kind it needs (absent: either).
  Inside: `shintro.analytics.subscribe(<event> | "all_events", (event) => …)` and `shintro.settings`
  (install data). Events carry only the fields the merchant approved for each event (see [pixel
  events](#pixel-events)); secret links (order pages) never reach a pixel. With marketing consent,
  `shintro.browser.cookie` reaches your app's own first-party cookies on the store (below).

### Consent and attribution

Every store has one cookie banner (Settings › Customer privacy): the shopper chooses **analytics** and
**marketing** once, kept a year, changeable from "Cookie choices", and **functional** (features they use,
such as chat and help) when an installed app's embed asks for it. Functional never allows tracking:
the visitor id and attribution need analytics or marketing. Never show a banner of your own.

- **Read it** in any storefront script: `Shintro.consent.get()` → `{ analytics, marketing, functional, given }`;
  `Shintro.consent.onChange((choice) => …)` (returns a function that stops listening);
  `Shintro.consent.open()` opens the choices. When a choice is withdrawn, stop what it allowed (an ad
  network's own consent call, such as `fbq('consent', 'revoke')`).
- **The visitor id** in any storefront script: `Shintro.visitor.id`, the same id as pixels'
  `context.visitorId` and orders' `attribution.visitorId` (so your server's purchase joins the visit);
  `null` until the shopper allows analytics or marketing.
- **The event bus:** customer events are also `window` events, `shintro:event` with `detail: { name,
  data }`, so a consent embed's script hears them too (`product_clicked`, `customer_signed_up`,
  `customer_logged_in` …). `collection_viewed` and `search_submitted` carry the page's `products`
  (id, handle, first variant id and SKU, price, `position`); a click on one sends `product_clicked`
  with it and its `list`. The account events come from the first store page after the sign-in (none
  run on account pages), with the customer's id: personal, so ask for it with a reason.
- **Load outside scripts only through a consent embed:** an embed with `"consent": "marketing"` whose
  `script.js` loads the ad network's script (Meta's `fbevents.js` or TikTok's pixel, beside your
  sandboxed pixel and your server's events), or `"functional"` for a chat or help widget or a
  provider's own on-site widget (Klarna's messaging from `js.klarna.com`). List those origins in `csp.script` (scripts), `csp.connect` (calls and `wss://` sockets) and
  `csp.frame` (framed pages), `https://*.example.com` for a domain's subdomains: app review checks them,
  and the install screen shows them.
- **Who's signed in:** app scripts never run on customers' account and order pages. To know the
  signed-in customer, call your server through the app proxy (§8): with `read_customers` it gets the
  customer's id in the signed `X-Shintro-Customer` header, and reads the rest through the Admin API.
- **Each pixel event** has an `id` (the same for every pixel): send it with your server's event so the
  network counts it once (Meta's `event_id`). `checkout_completed`'s is `order-<order number>`, so your
  server's purchase event for the order uses the same one. Its `context` can carry `visitorId` (a random
  id for the browser, a year), `utm` (campaign tags) and, with marketing consent, `clickIds` (`fbclid`,
  `gclid`, `ttclid`, `msclkid` …, kept 90 days, the latest click winning); `context.url` keeps those
  from the query and nothing else.
- **Orders keep the choice**: `order.consent { analytics, marketing }` (absent: no choice was made), and
  `order.attribution` as far as it allows: `visitorId`, `landing`, `referrer`, `utm` with analytics or
  marketing; `clickIds` and apps' cookies with marketing. Send a server-side ad or tracking event (Meta's
  Conversions API) only when `order.consent.marketing` is true.
- **Your own cookies:** list the first-party cookies your scripts set in `cookies` (`["_fbp", "_fbc"]`);
  with marketing consent, checkout keeps their values as `attribution.cookies.<your handle>`, and your
  pixels' events carry them as `context.cookies` (`{ "_fbp": "fb.1…" }`, read as each event is sent; ask
  for `context.cookies` in the event's fields). Any cookie your scripts set works this way, with no setup
  per network. You only ever get your own app's.
- **Set them from your pixel** (as Shopify's web pixels can), with no storefront script of your own:

  ```js
  const fbp = await shintro.browser.cookie.get("_fbp") // "" when unset
  if (!fbp) await shintro.browser.cookie.set("_fbp", `fb.1.${Date.now()}.${Math.floor(Math.random() * 1e10)}`)
  await shintro.browser.cookie.set("_fbc", `fb.1.${Date.now()}.${fbclid}`, 90 * 86400) // max age in seconds
  ```

  `set` resolves `true`, or `false` when refused: only names you list in `cookies`, never Shintro's own
  (`shintro…`, refused in app.json too) or `__Host-` / `__Secure-`; only cookie characters (no spaces,
  quotes, commas, `;` or `\`), up to 500; 90 days by default, 400 at most; 20 sets a page. They're
  first-party on the store's address. Only with the shopper's marketing consent: without it `get` gives
  `""`, `set` refuses, and when consent is withdrawn Shintro deletes your cookies.
- **Personal data:** `attribution` and the context's `visitorId`, `clickIds` and `cookies` are personal: ask for them
  with a `reason`.
- **Checkout's steps:** pixels never run in checkout, so its steps reach you as post hooks, from the server:
  `checkouts/contact-submitted` (email and address in), `checkouts/shipping-submitted` (a delivery chosen),
  `checkouts/payment-submitted` (Pay pressed: Meta's AddPaymentInfo). Each once per cart, with the cart, the
  choice and the visit as far as it allows, and an `eventId` (`<step>-<cart id>`) for deduplication.

## 15. App data

- **Content types** (`contentTypes`): your own data types and entries (reviews, testimonials),
  read and written through `/content/<key>/entries` and queried by blocks. Made on install, deleted
  with their entries on uninstall. `acceptsSubmissions` lets a store form post entries
  (`content:create`), waiting for approval. Shintro trims what shoppers send and refuses a form
  without a field you marked `"required": true`; a field of spaces counts as empty.
- **Metafields** (`metafields`): typed fields of yours on products, customers, orders and
  collections, set with `PUT /metafields` and read by blocks; deleted on uninstall.
- **Install data:** up to 16 KB of JSON per install (`GET/PUT /install-data`); blocks and pixels see
  it as `app.settings` / `shintro.settings`. Not for secrets.
- Everything else (secrets, keys, history) lives on your server, erased on the privacy events.

## 16. Test mode and Send test event

- **Test mode** is per install: chosen when the app is installed, and switched for provider apps in
  Settings › Apps & providers. Every delivery to a test install has `test: true`; payment sessions and orders through
  it are marked test. Do nothing real for a test delivery (no charges, no bookings, no messages).
- **Send test event**, on your app's page in the store's Apps (private apps, and apps installed in
  test mode; for the owner, Full access and Developer): pick a hook your app subscribes to, and
  Shintro sends that hook's [sample payload](#hooks), projected to the fields the store approved,
  signed, over the real transport, marked `test: true`. It shows what the engines did with your
  answer: **accepted**, **blocked** (the messages), **changed** (the diff, or the provider's answer),
  **invalid** (the schema or limit it broke), **timeout** or another failure, which approved fields
  were refused, and the raw request and response (headers and bodies, the signature redacted).
  Nothing is applied or saved in the store: a pre hook is only evaluated, a post hook only sent.
  `app/uninstalled` and `privacy/store-erase` aren't offered (an app erases its own data for the
  store on them). At most 20 a minute per app and store.
- **Recent calls**, on the same page (for anyone with the apps permission): every call Shintro made
  to your app in the store over the last 7 days, newest first, with its result (answered, failed, too
  slow), how long it took and why it failed, never the data. Settings › Checkout's **Checkout log**
  shows checkout's calls to every app, and the times checkout asked none it could have, with why
  (for example, carriers aren't asked until one of the store's locations has an address, city and
  country to ship from). When Send test event works but checkout never calls you, look there first:
  checkout's limits are tighter (`HOOK_CALL_TIMEOUT_MS`, a tunnel to your machine is often slower),
  and it only calls hooks the merchant approved.

## 17. Limits and errors

<!-- generated:limits -->
Generated from the code (payload version `2026-11`). Settings marked "env" are Platform › Env keys: the admin changes them without a deploy.

| What | Default | Where |
|---|---|---|
| `HOOK_CALL_TIMEOUT_MS` | 2,000 ms | env (100 to 30,000) |
| `HOOK_SLOW_CALL_TIMEOUT_MS` | 15,000 ms | env (1,000 to 60,000) |
| `HOOK_BUDGET_SLOW_MS` | 20,000 ms | env (1,000 to 120,000) |
| `HOOK_BUDGET_CHECKOUT_MS` | 3,000 ms | env (100 to 60,000) |
| `HOOK_BUDGET_DEFAULT_MS` | 2,000 ms | env (100 to 60,000) |
| `HOOK_MAX_APPS_PER_HOOK` | 10 | env (1 to 50) |
| `HOOK_RESPONSE_MAX_BYTES` | 256 KB | env (1,024 to 5,242,880) |
| `HOOK_RETRY_SCHEDULE` | 1, 2, 5, 10, 30, 60, 120 minutes | env (1 to 20 values of 1 to 1 440) |
| A post hook's try | 5,000 ms | fixed |
| Failed tries an hour before the merchant is emailed | 20 | fixed |
| Hooks with the slow limits | `payments/start`, `payments/confirm`, `payments/check`, `payments/capture`, `payments/void`, `payments/refund`, `payments/vault`, `payments/charge`, `payments/revoke`, `shipping/book`, `shipping/cancel`, `shipping/cod-paid`, `shipping/release`, `shipping/book-transfer`, `shipping/cancel-transfer`, `fulfillments/request`, `fulfillments/cancel`, `suppliers/quote`, `suppliers/order`, `suppliers/cancel`, `e-invoices/issue` | fixed |
| Admin API: timestamp window | 300 s either way | fixed |
| Admin API: calls per app and store | 240 a minute | fixed |
| Admin API: request body | 1 MB (bulk imports 5 MB, 5,000 lines) | fixed |
| Admin API: answer | 5 MB | fixed |
| Bulk operations per app and store | 2 a minute; exports up to 50 MB | fixed |
| Install data | 16 KB of JSON | fixed |
| ID token lifetime | 60 s | fixed |
| App proxy | 5,000 ms, 1 MB each way, 60 a minute per app, store and shopper | fixed |
| Internal endpoints (`/hooks/in`) | 1 MB, 300 a minute per install | fixed |
| Internal apps: a Worker call | 10,000 ms (hooks: their own limits), answers up to 5 MB | fixed |
| Package | 5 MB and 500 files unpacked, 512 KB a code file; the zip at most 6 MB | fixed |
| A payment session before it's checked | 60 minutes, held up to 24 hours | fixed |
| Retry refund (the merchant, or Shintro every minute) | after 2 minutes, until 20 hours | fixed |
<!-- /generated:limits -->

**Hook failures** (what Send test event and the call log show): `timeout`, `refused` (a redirect, a
non-public address, no shared secret), `network`, `status` (not 2xx), `too-large`, `invalid-json`,
`invalid` (the schema or a business limit), `mismatch` (the store's approval no longer covers a
required field: approve the update), `conflict` (two apps changed the same thing).

## 18. Internal apps

Internal apps are Shintro's own: TypeScript in this repo, run in a Deno Worker per app (shared by
every store with it installed), with no file, env or process access and network only to `csp.connect`
origins (and their own database). They're stateless: what they keep is in their database, never in
memory between calls, and they run no background work ([app policy](app-policy.md) §9). Shintro's data comes only through `ctx.api`, with the same scopes,
projection and limits as the signed Admin API.

### Stateless: what to use instead

An internal app has no server, disk or process of its own: Shintro starts its Worker when a call
arrives, may run several at once on different machines, and stops it when idle. Anything kept outside
`ctx.db` is lost, or seen by only one of them. So an app ported from its own server changes these:

| On its own server | In an internal app |
|---|---|
| Deno KV, SQLite, files, a disk or volume | `ctx.db`: the app's own collections, every query already scoped to the store (`createIndex` for what it looks up) |
| Environment variables, `.env`, config files | The app's settings in `ctx.db`, entered by the merchant on its settings screen; secrets sealed with `ctx.db.encrypt` (bound to the app and store). One value for every store: the app's own variables, `ctx.env` |
| A job queue, `kv.enqueue`, workers, retries | The work in the hook itself: a post hook that throws is retried by Shintro (with backoff), so make each step safe to run twice |
| Timers, `setTimeout`, cron, delayed jobs | None. Work that waits runs when something happens (a hook), or when the merchant opens the app's screen; a long job (a catalogue sync) runs from its screen page by page |
| An in-memory cache or a counter between calls | Read it again (Shintro's calls are fast), or keep it in `ctx.db` |
| Its own HTTP server and webhook URL | `endpoints.ts`: `/hooks/in/<handle>/<install>/<name>`, verified by the app itself (§9) |
| One instance, a lock | Compare-and-set in `ctx.db` (`updateOne` with the value you read), or a unique index |

Every call finishes within its limit (10 seconds; hooks their own, shorter ones). The `APP_…`
variables and `APPS_MASTER_KEY` in step 5 below are Shintro's own server setup, read by Shintro,
never by the app.

1. **The folder:** `apps/<handle>/`, in [the app layout](#the-app-layout) below. `worker.ts` is the
   entry and only attaches the app; the app is in `src/`, which may import its own files, the shared
   kits (`apps/_payments/`, `apps/_shared/`), `@/lib/apps/worker.ts` and npm packages, never
   Shintro's server modules. `apps/<handle>/package/` is the zip's content (`app.json` with
   `"url": "shintro://<handle>"`, locales, assets, blocks).
2. **`src/app.ts`** builds the app; `worker.ts` attaches it:

   ```ts
   import type { TWorkerApp } from "@/lib/apps/worker.ts";

   export const app: TWorkerApp = {
     hooks: {
       "tax/calculate": (input, ctx) => ({ lines: [] }),        // a bare function: the pre hook
       "products/create": { pre: allowAll, post: remember },     // a topic with both phases
       "orders/paid": { post: async (input, ctx) => {} },
     },
     endpoints: { stripe: (req, ctx) => new Response("ok") },  // /hooks/in/<handle>/<install>/stripe
     screens: { "/settings": (req, ctx) => new Response(html, { headers: { "Content-Type": "text/html" } }) },
     screenApi: (req, ctx) => Response.json({}),                // /apps/<handle>/api/…, route on req.url
     proxy: (req, ctx) => new Response("…"),                     // the store's /apps/<handle>/…
     lifecycle: { "app/uninstalled": eraseStore, "privacy/customer-erase": eraseCustomer },
   };
   ```

   Handlers are typed from the catalogue: the input holds only approved fields; a pre hook's answer
   is checked as any app's; post handlers return nothing. A lifecycle topic without a handler is
   acknowledged; a hook without one fails like a failing app. HTTP handlers take a `Request`
   (without `Cookie` and `Authorization`) and return a `Response`.
3. **`ctx`:**
   - `store`: `{ id, name, currency, language }` (not on screens: they fetch through the screen API);
   - `scopes`: the permissions the store granted your app now, optional ones once ticked (read within
     10 seconds of a change), so a screen or hook can tell what's on without waiting for `app/updated`;
   - `api`: `get`, `delete (path)`, `post`, `put`, `patch (path, body, { idempotencyKey }?)`, Admin
     API paths without `/appApi/api` (`"/products?limit=10"`); resolves the JSON, throws
     `AppApiError(status, code, message)`. `idempotencyKey` is the money endpoints' `Idempotency-Key`
     (§6): send one on a gift card, discount, draft, mark paid or order items call, so a retried hook
     makes it once;
   - `db`: the app's own MongoDB, `collection(name)` with `find`, `findOne`, `countDocuments`,
     `insertOne`, `insertMany`, `updateOne`, `updateMany`, `deleteOne`, `deleteMany`, `createIndex`
     (every filter and insert carries the call's store; no `aggregate`; documents delete themselves with
     `createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })`, one date field), plus `encrypt(text)` and
     `decrypt(sealed)` (AES-GCM bound to the app and store);
   - `signal` (aborts at the call's limit) and `log.info / warn / error`;
   - `signState(nonce)`: a signed `state` naming this store, for a provider that calls back to your
     shared address (below, and "Signing in to another service (OAuth)"); `nonce` is 8 to 128 of
     `A-Z a-z 0-9 _ -`, your random part to keep and check once; it expires in 10 minutes;
   - `env`: the app's own variables (`ctx.env?.NAME`), set by Shintro's admins on its page in Platform ›
     Apps, sealed, and sent to this app only; a change applies within 10 seconds. Never log or show one.
     List each one the code reads in `app.json`, so the admin sees what to set when they upload the app
     and on its page (`app:pack` refuses an app that reads one it doesn't list):

     ```json
     "env": [
       { "name": "SERVICE_CLIENT_ID", "description": "The OAuth client's ID, from the service's developer console." },
       { "name": "SERVICE_REGION", "description": "eu or us. Without it, us.", "required": false }
     ]
     ```

     One that isn't set is absent: say on the app's screen that it isn't set up yet, never fail.
     Not for a store's keys: those are the merchant's (below);
   - hooks: `ctx.event` (the envelope without `data`); endpoints: `ctx.shared` (reached through the
     shared address); the screen API: `ctx.staff`, `ctx.full`; the proxy: `ctx.customer`.

   **Endpoints have two addresses.** The store's own, `/hooks/in/<handle>/<install>/<name>`, for
   gateway webhooks, payment returns and anything else a store's own settings point at. And the
   shared one, `/hooks/in/<handle>/<name>`, the same for every store, for a provider that accepts only
   addresses registered with it in advance (an OAuth callback). A request to the shared address must
   carry a `state` from `ctx.signState`, in its query or a posted form: Shintro checks its signature
   (your app's own key), that it hasn't expired, and that the store it names has your app installed
   and enabled, then calls the same `endpoints[name]` for that store with `ctx.shared: true`. Anything
   else (no `state`, altered, expired, another app's) is answered `400` and never reaches you.
   Webhooks keep the store's own address. An endpoint meant for one address only can check
   `ctx.shared` and refuse the other.
4. **The registry:** add `["<handle>", new URL("./<handle>/worker.ts", import.meta.url)]` to
   `INTERNAL_APPS` in `apps/registry.ts`. An upload naming an unregistered `shintro://` handle is
   refused, so a zip can never load code that isn't in the repo.
5. **Shintro's server setup** (not the app's: an app never reads Shintro's variables; Platform › Env
   or the process env): `APP_<HANDLE>_DATABASE_URL` (`-` becomes `_`; unset in
   development: the main server's `shintro-app-<handle>` database), `APP_WORKER_DB_POOL` (1 to 10,
   default 3), `APP_WORKER_IDLE_MS` (default 10 minutes), and `APPS_MASTER_KEY` (process env only:
   the apps' secrets and keys derive from it).
6. **Pack and upload:** `deno task app:pack <handle>`, then upload the zip in Platform › Apps.
7. **Outside this repo:** the app starter's `internal/` has a complete internal app to copy
   (`internal/example-crm/`, this layout), the runtime's exact types (`internal/types/worker.ts`, every
   hook's input and answer) and the screen kit, generated from this repo by `deno task
   generate:starter-worker`; tests/apps/starterWorker.test.ts fails while they're stale, and type-checks
   the example against the real runtime. A folder that checks there (`deno task check:internal`) checks here.

### Settings and credentials (internal apps)

An internal app has no files, no access to Shintro's env and no Shintro-held accounts (the one exception, a
sign-in client registered by Shintro, is in app policy §9.3: its secret goes in `ctx.env`): everything a store connects with
(an API key, an access token, an account or pixel id) is the merchant's, entered on the app's settings
screen, per store. Nothing new is needed for it; every app here does it the same way:

- **One `settings` document** in `ctx.db` (every query is already the store's). Plain values (ids, test
  or live) as fields; the secrets together, sealed: `sealed: await ctx.db.encrypt(JSON.stringify(secrets))`,
  opened with `ctx.db.decrypt`. The seal is bound to the app and the store: a copied value opens nowhere else.
- **The screen API** (`screenApi`): `GET /settings` sends the plain values and only whether each secret is
  set (or its last 4), never a secret; `PUT /settings` checks the body with zod (`strictObject`), and an
  empty secret keeps the saved one. Say which field is wrong (`{ error, field }`) so the screen shows it.
- **Test and live:** `mode: "test" | "live"`; live only once every value it needs is there. Test mode
  answers from sample data, so a merchant can try the app before connecting.
- **Erase** the document on `app/uninstalled` and `privacy/store-erase`.

```ts
// src/settings.ts
export const settingsOf = async (ctx: TContext): Promise<TSettings> =>
  (await ctx.db.collection<TSettings>("settings").findOne({}, { projection: { _id: 0, tenant: 0 } })) ??
    { mode: "test" };
export const secretsOf = async (ctx: TContext, settings: TSettings): Promise<TSecrets> =>
  settings.sealed ? JSON.parse(await ctx.db.decrypt(settings.sealed)) : {};

// src/screens.ts, PUT /settings: keep the saved secrets the merchant left empty, then seal them all.
const secrets = await secretsOf(ctx, saved);
if (input.accessToken) secrets.accessToken = input.accessToken;
await ctx.db.collection("settings").updateOne({}, {
  $set: { mode: input.mode, pixelId: input.pixelId, sealed: await ctx.db.encrypt(JSON.stringify(secrets)) },
}, { upsert: true });
```

Copy it from `apps/shintro-whatsapp/src/settings.ts` and its settings screen (`src/screens.ts`), a Meta API
app with an access token, app secret and verify token. Payment apps get all of it from the payments
kit: list the `fields` (`secret: true` for a sealed one) in `src/settings.ts`, as `apps/shintro-stripe` does.

### Long work (internal apps)

Every call (a hook, an endpoint, a screen request) has 10 seconds, and nothing runs on its own: no
timers, schedules or work after the answer. Work arrives three ways:

- **Post hooks** are queued and retried (1, 2, 5, 10, 30, 60, 120 minutes): keep a service in step with
  them (`products/create`, `products/update`, `products/delete`, up to 100 products a delivery). Throw
  when the service is busy, and the delivery comes again.
- **Endpoints** take the service's own webhooks and status callbacks.
- **Screens:** a first full sync (a whole catalogue) runs from the settings screen in pages: each screen
  API call does one page (`GET /products?limit=…`, then the service), saves where it got to in `ctx.db`,
  and the screen calls again with a progress bar until it's done; it picks up from the saved place if
  the merchant leaves and comes back.

Internal apps never get scheduled, delayed or background jobs, by design: they share Shintro's servers,
so their work only ever answers something (a hook, an endpoint, a screen). Design around that.

### The app layout

Every internal app has the same layout, with the same file for the same concern, so a new app starts
as a copy of one like it (a payment app from `apps/shintro-stripe`, a carrier from `apps/shintro-tcs`) and changes
only `src/client.ts`, `src/settings.ts`, `src/hooks.ts` and `package/`. An app leaves out the files
it doesn't need, never renames them.

```
apps/<handle>/
  worker.ts          attaches src/app.ts to the app runtime: nothing else
  README.md          what it does, the API it talks to (its docs), the file map, its tests
  src/
    app.ts           assembles the app: hooks, endpoints, screens, the screen API, lifecycle
                     (a payment app: paymentApp({...}); a carrier: courierApp({...}))
    client.ts        the gateway's or service's API: its address, auth, signatures, error mapping
    hooks.ts         the hook handlers (a payment app: start, inquire, confirm, refund; a carrier: book)
    endpoints.ts     inbound webhooks and returns (/hooks/in/<handle>/<install>/<name>)
    settings.ts      what the merchant enters and how it's kept (sealed secrets)
    screens.ts       the dashboard screens and the screen API (and checkout embed pages), built
                     with the shared screen kit (apps/_shared) so they look like the dashboard
    types.ts         the API's objects and what the app keeps
  package/           app.json, locales, assets, blocks: the zip and its App Store listing
  legal/             its privacy policy and terms, if it has them (see "Privacy policy and terms")
```

**`worker.ts` only attaches.** It's the same five lines in every app:

```ts
import { workerApp } from "@/lib/apps/worker.ts";
import { app } from "./src/app.ts";

/** Attaches the app to Shintro's app runtime. Everything it does is in src/ (see README.md). */
export default workerApp(app);
```

**A payment app's `src/app.ts`** (the payments kit, `apps/_payments/gateway.ts`, turns it into the
payments contract, the settings screen and test mode):

```ts
import { paymentApp } from "@/apps/_payments/gateway.ts";
import { webhooks } from "./endpoints.ts";
import { hooks } from "./hooks.ts";
import { settings } from "./settings.ts";

export const app = paymentApp({
  handle: "acme-pay",
  name: "Acme Pay",
  ...settings, // { sandbox, fields, ready? }
  ...hooks, // { start, inquire?, confirm?, refund?, refundsOutside? }
  webhooks, // TWebhook[]
});
```

A carrier's is `courierApp({ handle, name, prefix, ...settings, trackingUrl, ...hooks })` from the
courier kit (`apps/_shared/courier.ts`), which holds its rates, test mode, screen and data. The kits
keep the same layout inside (`apps/_payments/src/`, `apps/_shared/src/courier/`,
`apps/_shared/src/screen/`), behind one entry file each, and hold nothing specific to one app.

## 19. Sample apps

Each is a complete app in this repo (`apps/<handle>/`), packed with 0 errors and 0 warnings:

| App | Demonstrates |
|---|---|
| `sample-tax` | The smallest provider: `tax/calculate` from a rate table the merchant edits on its Settings screen (install data, the screen API, the bridge's toast and title). Development and tests only. |
| `stripe` | A payment gateway end to end: start, confirm, check and refund; the gateway's signed webhook on an endpoint resolving sessions through `ctx.api`; idempotent refunds; the vault group (saved cards for subscriptions); the settings screen with sealed keys. |
| `paypal`, `paddle`, `square`, `razorpay`, `checkout-com`, `adyen` | Other gateways: PayPal's remote webhook verification, Paddle's whole refunds (`"refunds": "whole"`), Square's order-to-session lookup, Adyen's per-item HMAC. |
| `jazzcash`, `easypaisa`, `payfast`, `plutu`, `ezonepay`, `gpay` | Wallets and hosted forms: `action: "post"` form posts, browser returns on an endpoint (303 to the order page), refunds made in the portal (`"refunds": "none"`). GPay: the app's own page (a `/checkout/` screen) running the gateway's script, fed by a sealed endpoint. |
| `tcs`, `leopards`, `postex` | Carriers: `shipping/rates` from the merchant's own rates, `shipping/book` with a courier API, test bookings and a tracking page on an endpoint. |
| `whatsapp` | A post hook (`orders/created`) sending messages once per order, a verified inbound webhook (Meta's), order events and tags through `ctx.api`, an order-page Liquid block. |
| `testimonials` | Reviews without a server: a content type with store submissions, two blocks (a query on its own content, a form with `script.js`), scoped CSS with theme tokens, a moderation screen. |

Each app's `README.md` names its API's docs and maps its files. The shared kits are worth reading too:
`apps/_shared/screen.ts` (a dashboard-like screen with the bridge, light and dark, any direction),
`apps/_payments/gateway.ts` (everything a gateway shares) and `apps/_shared/courier.ts` (everything a
carrier shares), each the entry to its `src/`.

## 20. Before you submit

Shintro reviews every listed app, and every update that asks for more, against the
[app policy](app-policy.md). These are the checks apps most often fail; go through them before you
upload.

**Security**

- [ ] Every request is verified: Shintro's (HMAC, constant-time, 300 s window), and every other
      caller's (a service's webhook signature or key). Nothing acts on an unverified request.
- [ ] Sensitive settings (connecting an account, creating keys, money features) need `full: true` in
      the ID token. (Policy §3.8)
- [ ] Links you build use the store's address from `GET /shop`, never one sent by the storefront or a
      request body. (§3.9)
- [ ] Money and value actions (refunds, cancellations, mark paid, orders, gift cards, discount codes)
      carry an idempotency key, so a retry never does them twice. (§3.10)
- [ ] An event is marked handled only after its work succeeded; failed work is retried (your own
      retries after acknowledging a post hook; an internal app throws). (§3.11)
- [ ] Secrets are encrypted, never in URLs or logs; encryption and signing use separate keys; keys you
      issue are stored as hashes, revocable and tied to one store. (§3.2, §3.12)
- [ ] Outbound URLs from input are checked against exact hostnames, over HTTPS, without following
      redirects elsewhere. (§3.4)
- [ ] Subscriptions and webhooks made with a key are matched by it and removed with it. (§3.13)

**Consent and privacy**

- [ ] No path subscribes a customer except a new one through your own form (with double opt-in) or
      one your app unsubscribed: not contacts imported or added in the connected service, not actions
      other tools run, not existing customers. You never lift an unsubscribe the person set. (§5.2)
- [ ] Phone numbers go to messaging services for marketing only with `acceptsSmsMarketing`. (§5.3)
- [ ] Every storefront embed or pixel that tracks declares `"consent"` in `app.json`; a block's
      script that tracks checks `Shintro.consent.get()` first. Nothing is sent before consent. (§5.1,
      §5.5)
- [ ] Marketing events (abandoned carts and checkouts, products viewed) only for shoppers who accepted
      marketing. (§5.6)
- [ ] Customer erase removes everything, copies and derived data included (codes given, cart
      snapshots, queued deliveries), and in the connected service; what couldn't be erased is shown to
      the merchant. (§4.4)
- [ ] Logs hold ids, never emails, phones, addresses or keys. (§4.6)

**Behaviour**

- [ ] `test: true` deliveries never reach the merchant's live automations or services. (§8.5)
- [ ] Sending to many places stays within your time limits, in batches, with the rest retried. (§8.6)
- [ ] Scopes your features don't always need (money ones especially) are in `optionalScopes`.
      (§2.2, §2.3)
- [ ] The listing has your real name, website and support email; no `example.com`, tunnel or test URLs.
      (§1.5)

**Shintro's own apps** also: stateless (no server, volume, file, local database or environment
variables, nothing kept in memory between calls), no queues, timers or delayed jobs, calls within their
limits, the standard layout and screen kit. (§9)

## Reference

### Types

<!-- generated:legend -->
Named types used in the field tables and answers (each is exactly this):

- **id**: a record id: 24 lowercase hex characters.
- **money**: an integer amount in the currency's minor units (cents; PKR 1 = 100), 0 to 10¹².
- **change**: an integer change in money or stock, −10¹² to 10¹².
- **currency**: an ISO 4217 code in capitals (`PKR`, `USD`).
- **country**: an ISO 3166-1 alpha-2 code in capitals (`PK`).
- **language**: a language code (`en`, `ar`, `pt-BR`).
- **date-time**: an ISO 8601 date and time in UTC (`2026-11-21T09:30:00Z`).
- **quantity**: an integer, 0 to 10⁹.
- **stock**: an integer stock count, −10⁹ to 10⁹ (overselling goes below 0).
- **market id**: a market's id: 1 to 40 of `a-z 0-9 -`.
- **basis points**: an integer, 1 800 = 18%.
- `string length 1–300` and the like: the length in characters; `(plain text: …)`: no markup and no control characters (shoppers and staff see it as text).
- `T[] (≤ 250 items)`: a list; a field path doesn't add a segment for it (`cart.lines.price` is every line's price).
- Data: `store` (the store's own data), `order` (order and shopping data), `personal` (who someone is or where they live: it needs a `reason` and its own consent).
<!-- /generated:legend -->

### Hooks

Every hook, with its facts, its input fields (the paths `webhooks[].fields[].path` takes, with their
data class), its answer, its business limits and a sample. Index:

<!-- generated:hook-index -->
| Topic | Phase | Kind | Merge | Budget | Batched |
|---|---|---|---|---|---|
| [`products/create`](#productscreate-pre) | pre | broadcast | merge-changes | default | 100 |
| [`products/create`](#productscreate-post) | post | broadcast |  | queue | 100 |
| [`products/update`](#productsupdate-pre) | pre | broadcast | merge-changes | default | 100 |
| [`products/update`](#productsupdate-post) | post | broadcast |  | queue | 100 |
| [`products/delete`](#productsdelete-pre) | pre | broadcast | any-blocks | default | 100 |
| [`products/delete`](#productsdelete-post) | post | broadcast |  | queue | 100 |
| [`collections/create`](#collectionscreate-pre) | pre | broadcast | any-blocks | default | 100 |
| [`collections/create`](#collectionscreate-post) | post | broadcast |  | queue | 100 |
| [`collections/update`](#collectionsupdate-pre) | pre | broadcast | any-blocks | default | 100 |
| [`collections/update`](#collectionsupdate-post) | post | broadcast |  | queue | 100 |
| [`collections/delete`](#collectionsdelete-pre) | pre | broadcast | any-blocks | default | 100 |
| [`collections/delete`](#collectionsdelete-post) | post | broadcast |  | queue | 100 |
| [`inventory/adjust`](#inventoryadjust-pre) | pre | broadcast | any-blocks | default | 100 |
| [`inventory/transfer`](#inventorytransfer-pre) | pre | broadcast | any-blocks | default |  |
| [`inventory/transfer-updated`](#inventorytransfer-updated-post) | post | broadcast |  | queue |  |
| [`inventory/receive`](#inventoryreceive-pre) | pre | broadcast | any-blocks | default |  |
| [`purchase-orders/created`](#purchase-orderscreated-post) | post | broadcast |  | queue |  |
| [`purchase-orders/received`](#purchase-ordersreceived-post) | post | broadcast |  | queue |  |
| [`suppliers/quote`](#suppliersquote-pre) | pre | provider (supplier) | one-app | slow |  |
| [`suppliers/order`](#suppliersorder-pre) | pre | provider (supplier) | one-app | slow |  |
| [`suppliers/cancel`](#supplierscancel-pre) | pre | provider (supplier) | one-app | slow |  |
| [`inventory/changed`](#inventorychanged-post) | post | broadcast |  | queue | 100 |
| [`inventory/loss-recorded`](#inventoryloss-recorded-post) | post | broadcast |  | queue |  |
| [`inventory/low`](#inventorylow-post) | post | broadcast |  | queue |  |
| [`inventory/levels`](#inventorylevels-pre) | pre | provider (stock) | one-app | default |  |
| [`carts/add-line`](#cartsadd-line-pre) | pre | broadcast | any-blocks | default |  |
| [`carts/update-line`](#cartsupdate-line-pre) | pre | broadcast | any-blocks | default |  |
| [`carts/remove-line`](#cartsremove-line-pre) | pre | broadcast | any-blocks | default |  |
| [`carts/transform`](#cartstransform-pre) | pre | broadcast | one-app | default |  |
| [`carts/changed`](#cartschanged-post) | post | broadcast |  | queue |  |
| [`discounts/create`](#discountscreate-post) | post | broadcast |  | queue | 100 |
| [`discounts/update`](#discountsupdate-post) | post | broadcast |  | queue | 100 |
| [`discounts/delete`](#discountsdelete-post) | post | broadcast |  | queue | 100 |
| [`discounts/calculate`](#discountscalculate-pre) | pre | broadcast | add-together | checkout |  |
| [`tax/calculate`](#taxcalculate-pre) | pre | provider (tax) | one-app | checkout |  |
| [`shipping/rates`](#shippingrates-pre) | pre | provider (shipping) | one-app | checkout |  |
| [`shipping/customize`](#shippingcustomize-pre) | pre | broadcast | merge-changes | checkout |  |
| [`address/check`](#addresscheck-pre) | pre | provider (address) | one-app | checkout |  |
| [`address/suggest`](#addresssuggest-pre) | pre | provider (address) | one-app | checkout |  |
| [`address/place`](#addressplace-pre) | pre | provider (address) | one-app | checkout |  |
| [`checkout/validate`](#checkoutvalidate-pre) | pre | broadcast | any-blocks | checkout |  |
| [`checkout/risk`](#checkoutrisk-pre) | pre | provider (fraud) | one-app | checkout |  |
| [`checkouts/completed`](#checkoutscompleted-post) | post | broadcast |  | queue |  |
| [`checkouts/contact-submitted`](#checkoutscontact-submitted-post) | post | broadcast |  | queue |  |
| [`checkouts/shipping-submitted`](#checkoutsshipping-submitted-post) | post | broadcast |  | queue |  |
| [`checkouts/payment-submitted`](#checkoutspayment-submitted-post) | post | broadcast |  | queue |  |
| [`payments/start`](#paymentsstart-pre) | pre | provider (payments) | one-app | slow |  |
| [`payments/confirm`](#paymentsconfirm-pre) | pre | provider (payments) | one-app | slow |  |
| [`payments/check`](#paymentscheck-pre) | pre | provider (payments) | one-app | slow |  |
| [`payments/capture`](#paymentscapture-pre) | pre | provider (payments) | one-app | slow |  |
| [`payments/void`](#paymentsvoid-pre) | pre | provider (payments) | one-app | slow |  |
| [`payments/refund`](#paymentsrefund-pre) | pre | provider (payments) | one-app | slow |  |
| [`payments/vault`](#paymentsvault-pre) | pre | provider (payments) | one-app | slow |  |
| [`payments/charge`](#paymentscharge-pre) | pre | provider (payments) | one-app | slow |  |
| [`payments/revoke`](#paymentsrevoke-pre) | pre | provider (payments) | one-app | slow |  |
| [`payments/paid`](#paymentspaid-post) | post | broadcast |  | queue |  |
| [`payments/failed`](#paymentsfailed-post) | post | broadcast |  | queue |  |
| [`payments/refunded`](#paymentsrefunded-post) | post | broadcast |  | queue |  |
| [`orders/created`](#orderscreated-post) | post | broadcast |  | queue |  |
| [`orders/risk-flagged`](#ordersrisk-flagged-post) | post | broadcast |  | queue |  |
| [`orders/paid`](#orderspaid-post) | post | broadcast |  | queue |  |
| [`orders/payment-changed`](#orderspayment-changed-post) | post | broadcast |  | queue |  |
| [`orders/cancel`](#orderscancel-pre) | pre | broadcast | any-blocks | default |  |
| [`orders/cancelled`](#orderscancelled-post) | post | broadcast |  | queue |  |
| [`orders/prepare`](#ordersprepare-pre) | pre | broadcast | any-blocks | default |  |
| [`orders/preparing`](#orderspreparing-post) | post | broadcast |  | queue |  |
| [`orders/deliver`](#ordersdeliver-pre) | pre | broadcast | any-blocks | default |  |
| [`orders/delivered`](#ordersdelivered-post) | post | broadcast |  | queue |  |
| [`returns/receive`](#returnsreceive-pre) | pre | broadcast | any-blocks | default |  |
| [`orders/returned`](#ordersreturned-post) | post | broadcast |  | queue |  |
| [`orders/confirm-request`](#ordersconfirm-request-pre) | pre | provider (confirmation) | one-app | default |  |
| [`orders/confirm`](#ordersconfirm-pre) | pre | broadcast | any-blocks | default |  |
| [`orders/confirmation-changed`](#ordersconfirmation-changed-post) | post | broadcast |  | queue |  |
| [`orders/edit`](#ordersedit-pre) | pre | broadcast | any-blocks | default |  |
| [`orders/edited`](#ordersedited-post) | post | broadcast |  | queue |  |
| [`fulfillments/request`](#fulfillmentsrequest-pre) | pre | provider (fulfilment) | one-app | slow |  |
| [`fulfillments/cancel`](#fulfillmentscancel-pre) | pre | provider (fulfilment) | one-app | slow |  |
| [`shipping/book`](#shippingbook-pre) | pre | provider (shipping) | one-app | slow |  |
| [`shipping/release`](#shippingrelease-pre) | pre | provider (shipping) | one-app | slow |  |
| [`shipping/cod-paid`](#shippingcod-paid-pre) | pre | provider (shipping) | one-app | slow |  |
| [`shipping/cancel`](#shippingcancel-pre) | pre | provider (shipping) | one-app | slow |  |
| [`shipping/quote-transfer`](#shippingquote-transfer-pre) | pre | provider (shipping) | one-app | default |  |
| [`shipping/book-transfer`](#shippingbook-transfer-pre) | pre | provider (shipping) | one-app | slow |  |
| [`shipping/cancel-transfer`](#shippingcancel-transfer-pre) | pre | provider (shipping) | one-app | slow |  |
| [`fulfillments/fulfilled`](#fulfillmentsfulfilled-post) | post | broadcast |  | queue |  |
| [`fulfillments/tracking-updated`](#fulfillmentstracking-updated-post) | post | broadcast |  | queue |  |
| [`fulfillments/delivered`](#fulfillmentsdelivered-post) | post | broadcast |  | queue |  |
| [`returns/request`](#returnsrequest-pre) | pre | broadcast | any-blocks | default |  |
| [`returns/requested`](#returnsrequested-post) | post | broadcast |  | queue |  |
| [`refunds/create`](#refundscreate-pre) | pre | broadcast | any-blocks | default |  |
| [`refunds/created`](#refundscreated-post) | post | broadcast |  | queue |  |
| [`drafts/complete`](#draftscomplete-pre) | pre | broadcast | any-blocks | default |  |
| [`drafts/invoice-sent`](#draftsinvoice-sent-post) | post | broadcast |  | queue |  |
| [`drafts/invoice-paid`](#draftsinvoice-paid-post) | post | broadcast |  | queue |  |
| [`drafts/created`](#draftscreated-post) | post | broadcast |  | queue |  |
| [`drafts/updated`](#draftsupdated-post) | post | broadcast |  | queue |  |
| [`customers/create`](#customerscreate-pre) | pre | broadcast | any-blocks | default |  |
| [`customers/create`](#customerscreate-post) | post | broadcast |  | queue |  |
| [`customers/account-enabled`](#customersaccount-enabled-post) | post | broadcast |  | queue |  |
| [`customers/update`](#customersupdate-pre) | pre | broadcast | any-blocks | default |  |
| [`customers/update`](#customersupdate-post) | post | broadcast |  | queue |  |
| [`customers/delete`](#customersdelete-pre) | pre | broadcast | any-blocks | default |  |
| [`customers/delete`](#customersdelete-post) | post | broadcast |  | queue |  |
| [`companies/create`](#companiescreate-pre) | pre | broadcast | any-blocks | default |  |
| [`companies/create`](#companiescreate-post) | post | broadcast |  | queue |  |
| [`companies/update`](#companiesupdate-pre) | pre | broadcast | any-blocks | default |  |
| [`companies/update`](#companiesupdate-post) | post | broadcast |  | queue |  |
| [`companies/terms`](#companiesterms-pre) | pre | provider (b2b-terms) | one-app | checkout |  |
| [`companies/credit-check`](#companiescredit-check-pre) | pre | provider (b2b-terms) | one-app | checkout |  |
| [`gift-cards/issue`](#gift-cardsissue-pre) | pre | provider (gift-cards) | one-app | default |  |
| [`gift-cards/check`](#gift-cardscheck-pre) | pre | provider (gift-cards) | one-app | checkout |  |
| [`gift-cards/redeem`](#gift-cardsredeem-pre) | pre | provider (gift-cards) | one-app | checkout |  |
| [`gift-cards/issued`](#gift-cardsissued-post) | post | broadcast |  | queue |  |
| [`gift-cards/redeemed`](#gift-cardsredeemed-post) | post | broadcast |  | queue |  |
| [`subscriptions/create`](#subscriptionscreate-pre) | pre | broadcast | any-blocks | default |  |
| [`subscriptions/create`](#subscriptionscreate-post) | post | broadcast |  | queue |  |
| [`subscriptions/renew`](#subscriptionsrenew-pre) | pre | broadcast | any-blocks | default |  |
| [`subscriptions/renew`](#subscriptionsrenew-post) | post | broadcast |  | queue |  |
| [`subscriptions/pause`](#subscriptionspause-pre) | pre | broadcast | any-blocks | default |  |
| [`subscriptions/pause`](#subscriptionspause-post) | post | broadcast |  | queue |  |
| [`subscriptions/cancel`](#subscriptionscancel-pre) | pre | broadcast | any-blocks | default |  |
| [`subscriptions/cancel`](#subscriptionscancel-post) | post | broadcast |  | queue |  |
| [`blogs/created`](#blogscreated-post) | post | broadcast |  | queue |  |
| [`articles/created`](#articlescreated-post) | post | broadcast |  | queue |  |
| [`exchange-rates/fetch`](#exchange-ratesfetch-pre) | pre | provider (rates) | one-app | default |  |
| [`messages/send`](#messagessend-pre) | pre | provider (messages) | one-app | default |  |
| [`messages/sent`](#messagessent-post) | post | broadcast |  | queue |  |
| [`search/query`](#searchquery-pre) | pre | provider (search) | one-app | default |  |
| [`translations/translate`](#translationstranslate-pre) | pre | provider (translation) | one-app | default |  |
| [`e-invoices/issue`](#e-invoicesissue-pre) | pre | provider (e-invoicing) | one-app | slow |  |
| [`e-invoices/issued`](#e-invoicesissued-post) | post | broadcast |  | queue |  |
| [`billing/sponsorship`](#billingsponsorship-pre) | pre | broadcast | one-app | default |  |
| [`billing/invoice-updated`](#billinginvoice-updated-post) | post | broadcast |  | queue |  |
| [`shintro-invoices/paid`](#shintro-invoicespaid-post) | post | broadcast |  | queue |  |
| [`shintro-invoices/credited`](#shintro-invoicescredited-post) | post | broadcast |  | queue |  |
| [`app/installed`](#appinstalled-post) | post | mandatory |  | queue |  |
| [`app/updated`](#appupdated-post) | post | mandatory |  | queue |  |
| [`app/disabled`](#appdisabled-post) | post | mandatory |  | queue |  |
| [`app/enabled`](#appenabled-post) | post | mandatory |  | queue |  |
| [`app/uninstalled`](#appuninstalled-post) | post | mandatory |  | queue |  |
| [`privacy/customer-export`](#privacycustomer-export-post) | post | mandatory |  | queue |  |
| [`privacy/customer-erase`](#privacycustomer-erase-post) | post | mandatory |  | queue |  |
| [`privacy/store-erase`](#privacystore-erase-post) | post | mandatory |  | queue |  |
<!-- /generated:hook-index -->

<!-- generated:hooks -->
### Products, collections and inventory

#### `products/create` (pre)

Before products are created (one or a batch, e.g. a CSV import): allow, block or change each.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `merge-changes` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | yes: up to 100 items per call, one result per item in order |
| Business limits | One result per product, in order. A `set` stays within its field's length (title 255, description 50 000, vendor and productType 255, seoTitle 70, seoDescription 320), and a title can't be blank. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `products` | list (1–100 items) |  |
| `products` | [ProductDraft](#productdraft) |  |

**Answer** (strict: unknown keys are refused):

```ts
{
  results: (
  | { action: "allow" }
  | {
    action: "block";
    message: string length 1–300 (plain text: no markup or control characters);
  }
  | {
    action: "change";
    operations: (
    | {
      op: "set";
      field: "title" | "description" | "vendor" | "productType" | "seoTitle" | "seoDescription";
      value: string length ≤ 50,000;
    }
    | { op: "set-status"; value: "active" | "draft" | "archived" }
    | { op: "add-tag" | "remove-tag"; value: string length 1–255 })[] (1–50 items);
  })[] (≤ 100 items);
}
```

<details><summary>Sample</summary>

```json
{
  "products": [
    {
      "title": "Lawn kurta",
      "handle": "lawn-kurta",
      "description": "Breathable cotton lawn, cut loose for summer.",
      "status": "active",
      "vendor": "Example Studio",
      "productType": "Kurta",
      "category": null,
      "tags": [
        "summer",
        "cotton"
      ],
      "media": [
        {
          "url": "https://cdn.example.com/lawn-kurta-sand.jpg",
          "alt": "Lawn kurta in sand"
        }
      ],
      "options": [
        {
          "name": "Size",
          "values": [
            "S",
            "M",
            "L"
          ]
        }
      ],
      "variants": [
        {
          "id": "674a1f2e9b1c4d0012a3c001",
          "options": [
            "M"
          ],
          "price": 450000,
          "compareAtPrice": 520000,
          "cost": 180000,
          "sku": "LK-M-SND",
          "barcode": "8964000123456",
          "weight": 350,
          "requiresShipping": true,
          "tracked": true,
          "quantity": 12,
          "oversell": false
        }
      ],
      "seo": {
        "title": "Lawn kurta in sand",
        "description": "A breathable cotton lawn kurta for summer."
      },
      "giftCard": false
    }
  ]
}
```

A sample answer:

```json
{
  "results": [
    {
      "action": "change",
      "operations": [
        {
          "op": "add-tag",
          "value": "new-arrival"
        },
        {
          "op": "set",
          "field": "seoTitle",
          "value": "Lawn kurta in sand | Example Studio"
        }
      ]
    }
  ]
}
```

</details>

#### `products/create` (post)

Products were created.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | yes: up to 100 items per call |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `products` | list (1–100 items) |  |
| `products` | [Product](#product) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "products": [
    {
      "id": "674a1f2e9b1c4d0012a3b001",
      "title": "Lawn kurta",
      "handle": "lawn-kurta",
      "description": "Breathable cotton lawn, cut loose for summer.",
      "status": "active",
      "vendor": "Example Studio",
      "productType": "Kurta",
      "category": null,
      "tags": [
        "summer",
        "cotton"
      ],
      "media": [
        {
          "url": "https://cdn.example.com/lawn-kurta-sand.jpg",
          "alt": "Lawn kurta in sand"
        }
      ],
      "options": [
        {
          "name": "Size",
          "values": [
            "S",
            "M",
            "L"
          ]
        }
      ],
      "variants": [
        {
          "id": "674a1f2e9b1c4d0012a3c001",
          "options": [
            "M"
          ],
          "price": 450000,
          "compareAtPrice": 520000,
          "cost": 180000,
          "sku": "LK-M-SND",
          "barcode": "8964000123456",
          "weight": 350,
          "requiresShipping": true,
          "tracked": true,
          "quantity": 12,
          "oversell": false
        }
      ],
      "seo": {
        "title": "Lawn kurta in sand",
        "description": "A breathable cotton lawn kurta for summer."
      },
      "giftCard": false,
      "createdAt": "2026-11-02T14:05:00Z",
      "updatedAt": "2026-11-21T09:30:00Z"
    }
  ]
}
```

</details>

#### `products/update` (pre)

Before products are saved: each item is the product as it will be saved.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `merge-changes` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | yes: up to 100 items per call, one result per item in order |
| Business limits | One result per product, in order. A `set` stays within its field's length (title 255, description 50 000, vendor and productType 255, seoTitle 70, seoDescription 320), and a title can't be blank. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `products` | list (1–100 items) |  |
| `products` | [Product](#product) |  |

**Answer** (strict: unknown keys are refused):

```ts
{
  results: (
  | { action: "allow" }
  | {
    action: "block";
    message: string length 1–300 (plain text: no markup or control characters);
  }
  | {
    action: "change";
    operations: (
    | {
      op: "set";
      field: "title" | "description" | "vendor" | "productType" | "seoTitle" | "seoDescription";
      value: string length ≤ 50,000;
    }
    | { op: "set-status"; value: "active" | "draft" | "archived" }
    | { op: "add-tag" | "remove-tag"; value: string length 1–255 })[] (1–50 items);
  })[] (≤ 100 items);
}
```

<details><summary>Sample</summary>

```json
{
  "products": [
    {
      "id": "674a1f2e9b1c4d0012a3b001",
      "title": "Lawn kurta",
      "handle": "lawn-kurta",
      "description": "Breathable cotton lawn, cut loose for summer.",
      "status": "active",
      "vendor": "Example Studio",
      "productType": "Kurta",
      "category": null,
      "tags": [
        "summer",
        "cotton"
      ],
      "media": [
        {
          "url": "https://cdn.example.com/lawn-kurta-sand.jpg",
          "alt": "Lawn kurta in sand"
        }
      ],
      "options": [
        {
          "name": "Size",
          "values": [
            "S",
            "M",
            "L"
          ]
        }
      ],
      "variants": [
        {
          "id": "674a1f2e9b1c4d0012a3c001",
          "options": [
            "M"
          ],
          "price": 450000,
          "compareAtPrice": 520000,
          "cost": 180000,
          "sku": "LK-M-SND",
          "barcode": "8964000123456",
          "weight": 350,
          "requiresShipping": true,
          "tracked": true,
          "quantity": 12,
          "oversell": false
        }
      ],
      "seo": {
        "title": "Lawn kurta in sand",
        "description": "A breathable cotton lawn kurta for summer."
      },
      "giftCard": false,
      "createdAt": "2026-11-02T14:05:00Z",
      "updatedAt": "2026-11-21T09:30:00Z"
    }
  ]
}
```

A sample answer:

```json
{
  "results": [
    {
      "action": "block",
      "message": "Add a size chart to this product before you publish it."
    }
  ]
}
```

</details>

#### `products/update` (post)

Products were saved.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | yes: up to 100 items per call |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `products` | list (1–100 items) |  |
| `products` | [Product](#product) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "products": [
    {
      "id": "674a1f2e9b1c4d0012a3b001",
      "title": "Lawn kurta",
      "handle": "lawn-kurta",
      "description": "Breathable cotton lawn, cut loose for summer.",
      "status": "active",
      "vendor": "Example Studio",
      "productType": "Kurta",
      "category": null,
      "tags": [
        "summer",
        "cotton"
      ],
      "media": [
        {
          "url": "https://cdn.example.com/lawn-kurta-sand.jpg",
          "alt": "Lawn kurta in sand"
        }
      ],
      "options": [
        {
          "name": "Size",
          "values": [
            "S",
            "M",
            "L"
          ]
        }
      ],
      "variants": [
        {
          "id": "674a1f2e9b1c4d0012a3c001",
          "options": [
            "M"
          ],
          "price": 450000,
          "compareAtPrice": 520000,
          "cost": 180000,
          "sku": "LK-M-SND",
          "barcode": "8964000123456",
          "weight": 350,
          "requiresShipping": true,
          "tracked": true,
          "quantity": 12,
          "oversell": false
        }
      ],
      "seo": {
        "title": "Lawn kurta in sand",
        "description": "A breathable cotton lawn kurta for summer."
      },
      "giftCard": false,
      "createdAt": "2026-11-02T14:05:00Z",
      "updatedAt": "2026-11-21T09:30:00Z"
    }
  ]
}
```

</details>

#### `products/delete` (pre)

Before products are deleted: allow or block each.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | yes: up to 100 items per call, one result per item in order |
| Business limits | One result per product, in order. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `products` | list (1–100 items) |  |
| `products.id` | id | store |
| `products.title` | string length ≤ 255 | store |
| `products.handle` | string length ≤ 100 | store |

**Answer** (strict: unknown keys are refused):

```ts
{
  results: (
  | { action: "allow" }
  | {
    action: "block";
    message: string length 1–300 (plain text: no markup or control characters);
  })[] (≤ 1,000 items);
}
```

<details><summary>Sample</summary>

```json
{
  "products": [
    {
      "id": "674a1f2e9b1c4d0012a3b001",
      "title": "Lawn kurta",
      "handle": "lawn-kurta"
    }
  ]
}
```

A sample answer:

```json
{
  "results": [
    {
      "action": "allow"
    }
  ]
}
```

</details>

#### `products/delete` (post)

Products were deleted.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | yes: up to 100 items per call |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `products` | list (1–100 items) |  |
| `products.id` | id | store |
| `products.title` | string length ≤ 255 | store |
| `products.handle` | string length ≤ 100 | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "products": [
    {
      "id": "674a1f2e9b1c4d0012a3b001",
      "title": "Lawn kurta",
      "handle": "lawn-kurta"
    }
  ]
}
```

</details>

#### `collections/create` (pre)

Before collections are created: allow or block each.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | yes: up to 100 items per call, one result per item in order |
| Business limits | One result per collection, in order. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `collections` | list (1–100 items) |  |
| `collections.title` | string length ≤ 255 | store |
| `collections.handle` | string length ≤ 100 | store |
| `collections.description` | string length ≤ 20,000 | store |
| `collections.kind` | "manual" \| "smart" | store |
| `collections.status` | "active" \| "draft" | store |
| `collections.productIds` | list of id (≤ 5,000 items) | store |

**Answer** (strict: unknown keys are refused):

```ts
{
  results: (
  | { action: "allow" }
  | {
    action: "block";
    message: string length 1–300 (plain text: no markup or control characters);
  })[] (≤ 1,000 items);
}
```

<details><summary>Sample</summary>

```json
{
  "collections": [
    {
      "title": "Summer edit",
      "handle": "summer-edit",
      "description": "Light fabrics for hot days.",
      "kind": "manual",
      "status": "active",
      "productIds": [
        "674a1f2e9b1c4d0012a3b001",
        "674a1f2e9b1c4d0012a3b002"
      ]
    }
  ]
}
```

A sample answer:

```json
{
  "results": [
    {
      "action": "allow"
    }
  ]
}
```

</details>

#### `collections/create` (post)

Collections were created.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | yes: up to 100 items per call |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `collections` | list (1–100 items) |  |
| `collections` | [Collection](#collection) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "collections": [
    {
      "id": "674a1f2e9b1c4d0012a3a301",
      "title": "Summer edit",
      "handle": "summer-edit",
      "description": "Light fabrics for hot days.",
      "kind": "manual",
      "status": "active",
      "productIds": [
        "674a1f2e9b1c4d0012a3b001",
        "674a1f2e9b1c4d0012a3b002"
      ],
      "createdAt": "2026-11-02T14:05:00Z",
      "updatedAt": "2026-11-21T09:30:00Z"
    }
  ]
}
```

</details>

#### `collections/update` (pre)

Before collections are saved: each item is the collection as it will be saved.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | yes: up to 100 items per call, one result per item in order |
| Business limits | One result per collection, in order. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `collections` | list (1–100 items) |  |
| `collections` | [Collection](#collection) |  |

**Answer** (strict: unknown keys are refused):

```ts
{
  results: (
  | { action: "allow" }
  | {
    action: "block";
    message: string length 1–300 (plain text: no markup or control characters);
  })[] (≤ 1,000 items);
}
```

<details><summary>Sample</summary>

```json
{
  "collections": [
    {
      "id": "674a1f2e9b1c4d0012a3a301",
      "title": "Summer edit",
      "handle": "summer-edit",
      "description": "Light fabrics for hot days.",
      "kind": "manual",
      "status": "active",
      "productIds": [
        "674a1f2e9b1c4d0012a3b001",
        "674a1f2e9b1c4d0012a3b002"
      ],
      "createdAt": "2026-11-02T14:05:00Z",
      "updatedAt": "2026-11-21T09:30:00Z"
    }
  ]
}
```

A sample answer:

```json
{
  "results": [
    {
      "action": "allow"
    }
  ]
}
```

</details>

#### `collections/update` (post)

Collections were saved.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | yes: up to 100 items per call |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `collections` | list (1–100 items) |  |
| `collections` | [Collection](#collection) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "collections": [
    {
      "id": "674a1f2e9b1c4d0012a3a301",
      "title": "Summer edit",
      "handle": "summer-edit",
      "description": "Light fabrics for hot days.",
      "kind": "manual",
      "status": "active",
      "productIds": [
        "674a1f2e9b1c4d0012a3b001",
        "674a1f2e9b1c4d0012a3b002"
      ],
      "createdAt": "2026-11-02T14:05:00Z",
      "updatedAt": "2026-11-21T09:30:00Z"
    }
  ]
}
```

</details>

#### `collections/delete` (pre)

Before collections are deleted: allow or block each.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | yes: up to 100 items per call, one result per item in order |
| Business limits | One result per collection, in order. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `collections` | list (1–100 items) |  |
| `collections.id` | id | store |
| `collections.title` | string length ≤ 255 | store |
| `collections.handle` | string length ≤ 100 | store |

**Answer** (strict: unknown keys are refused):

```ts
{
  results: (
  | { action: "allow" }
  | {
    action: "block";
    message: string length 1–300 (plain text: no markup or control characters);
  })[] (≤ 1,000 items);
}
```

<details><summary>Sample</summary>

```json
{
  "collections": [
    {
      "id": "674a1f2e9b1c4d0012a3a301",
      "title": "Summer edit",
      "handle": "summer-edit"
    }
  ]
}
```

A sample answer:

```json
{
  "results": [
    {
      "action": "block",
      "message": "This collection feeds the Summer campaign: end it first."
    }
  ]
}
```

</details>

#### `collections/delete` (post)

Collections were deleted.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | yes: up to 100 items per call |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `collections` | list (1–100 items) |  |
| `collections.id` | id | store |
| `collections.title` | string length ≤ 255 | store |
| `collections.handle` | string length ≤ 100 | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "collections": [
    {
      "id": "674a1f2e9b1c4d0012a3a301",
      "title": "Summer edit",
      "handle": "summer-edit"
    }
  ]
}
```

</details>

#### `inventory/adjust` (pre)

Before stock is adjusted at a location (one or a batch): allow or block each.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | yes: up to 100 items per call, one result per item in order |
| Business limits | One result per adjustment, in order. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `adjustments` | list (1–100 items) |  |
| `adjustments.productId` | id | store |
| `adjustments.variantId` | string length ≤ 64 | store |
| `adjustments.sku` (optional) | string length ≤ 100 | store |
| `adjustments.location.id` | id | store |
| `adjustments.location.name` | string length ≤ 100 | store |
| `adjustments.delta` | change | store |
| `adjustments.reason` | "correction" \| "received" \| "damaged" \| "sold" \| "returned" \| "other" | store |

**Answer** (strict: unknown keys are refused):

```ts
{
  results: (
  | { action: "allow" }
  | {
    action: "block";
    message: string length 1–300 (plain text: no markup or control characters);
  })[] (≤ 1,000 items);
}
```

<details><summary>Sample</summary>

```json
{
  "adjustments": [
    {
      "productId": "674a1f2e9b1c4d0012a3b001",
      "variantId": "674a1f2e9b1c4d0012a3c001",
      "sku": "LK-M-SND",
      "location": {
        "id": "674a1f2e9b1c4d0012a3a202",
        "name": "Korangi warehouse"
      },
      "delta": -2,
      "reason": "damaged"
    }
  ]
}
```

A sample answer:

```json
{
  "results": [
    {
      "action": "allow"
    }
  ]
}
```

</details>

#### `inventory/transfer` (pre)

Before stock moves from one location to another.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `transfer.id` | id | store |
| `transfer.from.id` | id | store |
| `transfer.from.name` | string length ≤ 100 | store |
| `transfer.to.id` | id | store |
| `transfer.to.name` | string length ≤ 100 | store |
| `transfer.lines` | list (1–500 items) |  |
| `transfer.lines.productId` | id | store |
| `transfer.lines.variantId` | string length ≤ 64 | store |
| `transfer.lines.sku` (optional) | string length ≤ 100 | store |
| `transfer.lines.quantity` | integer 1–1,000,000,000 | store |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "transfer": {
    "id": "674a1f2e9b1c4d0012a3aa01",
    "from": {
      "id": "674a1f2e9b1c4d0012a3a202",
      "name": "Korangi warehouse"
    },
    "to": {
      "id": "674a1f2e9b1c4d0012a3a201",
      "name": "Clifton shop"
    },
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "sku": "LK-M-SND",
        "quantity": 10
      }
    ]
  }
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `inventory/transfer-updated` (post)

A transfer's courier app reported where it is (in transit, delivered …); delivered transfers are received.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `transfer.id` | id | store |
| `transfer.number` | integer ≥ 0 | store |
| `transfer.status` | "draft" \| "in_transit" \| "partial" \| "received" \| "cancelled" | store |
| `transfer.from.id` | id | store |
| `transfer.from.name` | string length ≤ 100 | store |
| `transfer.to.id` | id | store |
| `transfer.to.name` | string length ≤ 100 | store |
| `booking.app` | string length ≤ 40 | store |
| `booking.trackingNumber` | string length ≤ 100 | store |
| `booking.carrier` | string length ≤ 100 | store |
| `booking.status` | "booked" \| "in_transit" \| "out_for_delivery" \| "delivered" \| "failed" \| "returned" \| "on_hold" \| "cancelled" | store |
| `event.id` | string length ≤ 100 | store |
| `event.status` | "in_transit" \| "out_for_delivery" \| "delivered" \| "failed" \| "returned" \| "on_hold" \| "cancelled" | store |
| `event.at` | date-time | store |
| `event.message` (optional) | string length ≤ 500 | store |
| `event.location` (optional) | string length ≤ 200 | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "transfer": {
    "id": "674a1f2e9b1c4d0012a3aa01",
    "number": 1004,
    "status": "received",
    "from": {
      "id": "674a1f2e9b1c4d0012a3a202",
      "name": "Korangi warehouse"
    },
    "to": {
      "id": "674a1f2e9b1c4d0012a3a201",
      "name": "Clifton shop"
    }
  },
  "booking": {
    "app": "tcs",
    "trackingNumber": "TCS987654321",
    "carrier": "TCS",
    "status": "delivered"
  },
  "event": {
    "id": "ev_88",
    "status": "delivered",
    "at": "2026-11-22T11:05:00Z",
    "location": "Clifton, Karachi"
  }
}
```

</details>

#### `inventory/receive` (pre)

Before a purchase order's stock is received at a location.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `purchaseOrder.id` | id | store |
| `purchaseOrder.number` | string length ≤ 40 | store |
| `purchaseOrder.supplier` (optional) | string length ≤ 200 | store |
| `purchaseOrder.location.id` | id | store |
| `purchaseOrder.location.name` | string length ≤ 100 | store |
| `purchaseOrder.lines` | list (1–500 items) |  |
| `purchaseOrder.lines.productId` | id | store |
| `purchaseOrder.lines.variantId` | string length ≤ 64 | store |
| `purchaseOrder.lines.sku` (optional) | string length ≤ 100 | store |
| `purchaseOrder.lines.quantity` | integer 1–1,000,000,000 | store |
| `purchaseOrder.lines.cost` (optional) | money | store |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "purchaseOrder": {
    "id": "674a1f2e9b1c4d0012a3ab01",
    "number": "PO-17",
    "supplier": "Faisalabad Mills",
    "location": {
      "id": "674a1f2e9b1c4d0012a3a202",
      "name": "Korangi warehouse"
    },
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "sku": "LK-M-SND",
        "quantity": 50,
        "cost": 180000
      }
    ]
  }
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `purchase-orders/created` (post)

A purchase order was created (a draft to a supplier).

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `purchaseOrder.id` | id | store |
| `purchaseOrder.number` | string length ≤ 40 | store |
| `purchaseOrder.status` | "draft" \| "ordered" \| "partial" \| "received" \| "cancelled" | store |
| `purchaseOrder.supplier` (optional) | object |  |
| `purchaseOrder.supplier.id` | id | store |
| `purchaseOrder.supplier.name` | string length ≤ 200 | store |
| `purchaseOrder.location.id` | id | store |
| `purchaseOrder.location.name` | string length ≤ 100 | store |
| `purchaseOrder.lines` | list (1–500 items) |  |
| `purchaseOrder.lines.productId` | id | store |
| `purchaseOrder.lines.variantId` | string length ≤ 64 | store |
| `purchaseOrder.lines.sku` (optional) | string length ≤ 100 | store |
| `purchaseOrder.lines.quantity` | integer 1–1,000,000,000 | store |
| `purchaseOrder.lines.title` | string length ≤ 300 | store |
| `purchaseOrder.lines.cost` | money | store |
| `purchaseOrder.lines.received` | integer ≥ 0 | store |
| `purchaseOrder.expectedAt` (optional) | date-time | store |
| `purchaseOrder.receivedAt` (optional) | date-time | store |
| `purchaseOrder.createdAt` | date-time | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "purchaseOrder": {
    "id": "674a1f2e9b1c4d0012a3ab01",
    "number": "PO-1007",
    "status": "ordered",
    "supplier": {
      "id": "674a1f2e9b1c4d0012a3ac01",
      "name": "Faisalabad Textiles"
    },
    "location": {
      "id": "674a1f2e9b1c4d0012a3a202",
      "name": "Korangi warehouse"
    },
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "sku": "LK-M-SND",
        "quantity": 24,
        "title": "Lawn kurta, M / Sand",
        "cost": 180000,
        "received": 0
      }
    ],
    "expectedAt": "2026-11-21T09:30:00Z",
    "createdAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `purchase-orders/received` (post)

Stock on a purchase order arrived (some or all of it): `received` is what came in this time.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `purchaseOrder.id` | id | store |
| `purchaseOrder.number` | string length ≤ 40 | store |
| `purchaseOrder.status` | "draft" \| "ordered" \| "partial" \| "received" \| "cancelled" | store |
| `purchaseOrder.supplier` (optional) | object |  |
| `purchaseOrder.supplier.id` | id | store |
| `purchaseOrder.supplier.name` | string length ≤ 200 | store |
| `purchaseOrder.location.id` | id | store |
| `purchaseOrder.location.name` | string length ≤ 100 | store |
| `purchaseOrder.lines` | list (1–500 items) |  |
| `purchaseOrder.lines.productId` | id | store |
| `purchaseOrder.lines.variantId` | string length ≤ 64 | store |
| `purchaseOrder.lines.sku` (optional) | string length ≤ 100 | store |
| `purchaseOrder.lines.quantity` | integer 1–1,000,000,000 | store |
| `purchaseOrder.lines.title` | string length ≤ 300 | store |
| `purchaseOrder.lines.cost` | money | store |
| `purchaseOrder.lines.received` | integer ≥ 0 | store |
| `purchaseOrder.expectedAt` (optional) | date-time | store |
| `purchaseOrder.receivedAt` (optional) | date-time | store |
| `purchaseOrder.createdAt` | date-time | store |
| `received` | list (1–500 items) |  |
| `received.productId` | id | store |
| `received.variantId` | string length ≤ 64 | store |
| `received.sku` (optional) | string length ≤ 100 | store |
| `received.quantity` | integer 1–1,000,000,000 | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "purchaseOrder": {
    "id": "674a1f2e9b1c4d0012a3ab01",
    "number": "PO-1007",
    "status": "received",
    "supplier": {
      "id": "674a1f2e9b1c4d0012a3ac01",
      "name": "Faisalabad Textiles"
    },
    "location": {
      "id": "674a1f2e9b1c4d0012a3a202",
      "name": "Korangi warehouse"
    },
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "sku": "LK-M-SND",
        "quantity": 24,
        "title": "Lawn kurta, M / Sand",
        "cost": 180000,
        "received": 24
      }
    ],
    "expectedAt": "2026-11-21T09:30:00Z",
    "createdAt": "2026-11-21T09:30:00Z",
    "receivedAt": "2026-11-21T09:30:00Z"
  },
  "received": [
    {
      "productId": "674a1f2e9b1c4d0012a3b001",
      "variantId": "674a1f2e9b1c4d0012a3c001",
      "sku": "LK-M-SND",
      "quantity": 24
    }
  ]
}
```

</details>

#### `suppliers/quote` (pre)

The supplier app prices a draft purchase order: each line's cost and, when it knows it, the shipping.

| | |
|---|---|
| Kind | provider: the `supplier` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means the step is refused |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `purchaseOrder.id` | id | store |
| `purchaseOrder.number` | string length ≤ 40 | store |
| `purchaseOrder.lines` | list (1–500 items) |  |
| `purchaseOrder.lines.productId` | id | store |
| `purchaseOrder.lines.variantId` | string length ≤ 64 | store |
| `purchaseOrder.lines.sku` (optional) | string length ≤ 100 | store |
| `purchaseOrder.lines.quantity` | integer 1–1,000,000,000 | store |
| `purchaseOrder.lines.title` | string length ≤ 300 | store |
| `purchaseOrder.lines.cost` | money | store |
| `purchaseOrder.expectedAt` (optional) | date-time | store |
| `purchaseOrder.note` (optional) | string length ≤ 2,000 | store |
| `deliverTo.id` | id | store |
| `deliverTo.name` | string length ≤ 100 | store |
| `deliverTo.address.address1` | string length ≤ 200 | store |
| `deliverTo.address.address2` (optional) | string length ≤ 200 | store |
| `deliverTo.address.city` | string length ≤ 120 | store |
| `deliverTo.address.province` (optional) | string length ≤ 120 | store |
| `deliverTo.address.zip` (optional) | string length ≤ 20 | store |
| `deliverTo.address.country` | country | store |
| `currency` | currency | store |
| `test` | boolean | store |

**Answer** (strict: unknown keys are refused):

```ts
| {
  currency: currency;
  lines: { variantId: string length 1–64; cost: money }[] (1–500 items);
  shipping?: money;
  message?: string length 1–300 (plain text: no markup or control characters);
  quote?: string length 1–200;
  expiresAt?: date-time;
}
| {
  status: "failed";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "purchaseOrder": {
    "id": "674a1f2e9b1c4d0012a3ab01",
    "number": "PO-1007",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "sku": "LK-M-SND",
        "quantity": 24,
        "title": "Lawn kurta, M / Sand",
        "cost": 180000
      }
    ],
    "expectedAt": "2026-11-21T09:30:00Z"
  },
  "deliverTo": {
    "id": "674a1f2e9b1c4d0012a3a201",
    "name": "Clifton shop",
    "address": {
      "address1": "Shop 3, Bukhari Commercial",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75500",
      "country": "PK"
    }
  },
  "currency": "PKR",
  "test": true
}
```

A sample answer:

```json
{
  "currency": "PKR",
  "lines": [
    {
      "variantId": "674a1f2e9b1c4d0012a3c001",
      "cost": 172000
    }
  ],
  "shipping": 350000,
  "quote": "sq_81",
  "expiresAt": "2026-11-21T18:00:00Z"
}
```

</details>

#### `suppliers/order` (pre)

A purchase order is placed with the supplier app: it takes the order and returns its own reference, or refuses it with why.

| | |
|---|---|
| Kind | provider: the `supplier` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means the step is refused |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `purchaseOrder.id` | id | store |
| `purchaseOrder.number` | string length ≤ 40 | store |
| `purchaseOrder.lines` | list (1–500 items) |  |
| `purchaseOrder.lines.productId` | id | store |
| `purchaseOrder.lines.variantId` | string length ≤ 64 | store |
| `purchaseOrder.lines.sku` (optional) | string length ≤ 100 | store |
| `purchaseOrder.lines.quantity` | integer 1–1,000,000,000 | store |
| `purchaseOrder.lines.title` | string length ≤ 300 | store |
| `purchaseOrder.lines.cost` | money | store |
| `purchaseOrder.expectedAt` (optional) | date-time | store |
| `purchaseOrder.note` (optional) | string length ≤ 2,000 | store |
| `deliverTo.id` | id | store |
| `deliverTo.name` | string length ≤ 100 | store |
| `deliverTo.address.address1` | string length ≤ 200 | store |
| `deliverTo.address.address2` (optional) | string length ≤ 200 | store |
| `deliverTo.address.city` | string length ≤ 120 | store |
| `deliverTo.address.province` (optional) | string length ≤ 120 | store |
| `deliverTo.address.zip` (optional) | string length ≤ 20 | store |
| `deliverTo.address.country` | country | store |
| `currency` | currency | store |
| `quote` (optional) | string length ≤ 200 | store |
| `test` | boolean | store |
| `idempotencyKey` | string length 16–100 | store |

**Answer** (strict: unknown keys are refused):

```ts
| {
  reference: string length 1–200;
  status?: "awaiting_payment" | "confirmed" | "processing";
  message?: string length 1–300 (plain text: no markup or control characters);
  expectedAt?: date-time;
  screen?: string /^\/(?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*(?:\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)*)?$/ length ≤ 200;
  cancel?: { until?: date-time };
}
| {
  status: "failed";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "purchaseOrder": {
    "id": "674a1f2e9b1c4d0012a3ab01",
    "number": "PO-1007",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "sku": "LK-M-SND",
        "quantity": 24,
        "title": "Lawn kurta, M / Sand",
        "cost": 180000
      }
    ],
    "expectedAt": "2026-11-21T09:30:00Z"
  },
  "deliverTo": {
    "id": "674a1f2e9b1c4d0012a3a201",
    "name": "Clifton shop",
    "address": {
      "address1": "Shop 3, Bukhari Commercial",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75500",
      "country": "PK"
    }
  },
  "currency": "PKR",
  "quote": "sq_81",
  "test": true,
  "idempotencyKey": "po:674a1f2e9b1c4d0012a3ab01:order"
}
```

A sample answer:

```json
{
  "reference": "so_5521",
  "status": "awaiting_payment",
  "message": "Pay the invoice and we buy it the same day.",
  "expectedAt": "2026-12-05T10:00:00Z",
  "screen": "/orders/so_5521",
  "cancel": {
    "until": "2026-11-21T18:00:00Z"
  }
}
```

</details>

#### `suppliers/cancel` (pre)

The supplier app is asked to cancel a purchase order (only one it said can be cancelled).

| | |
|---|---|
| Kind | provider: the `supplier` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means the step is refused |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `purchaseOrder.id` | id | store |
| `purchaseOrder.number` | string length ≤ 40 | store |
| `reference` | string length ≤ 200 | store |
| `test` | boolean | store |
| `idempotencyKey` | string length 16–100 | store |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "cancelled" }
| {
  status: "failed";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "purchaseOrder": {
    "id": "674a1f2e9b1c4d0012a3ab01",
    "number": "PO-1007"
  },
  "reference": "so_5521",
  "test": true,
  "idempotencyKey": "po:674a1f2e9b1c4d0012a3ab01:cancel"
}
```

A sample answer:

```json
{
  "status": "cancelled"
}
```

</details>

#### `inventory/changed` (post)

Stock changed (sold, adjusted, transferred, received).

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | yes: up to 100 items per call |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `levels` | list (1–100 items) |  |
| `levels.productId` | id | store |
| `levels.variantId` | string length ≤ 64 | store |
| `levels.sku` (optional) | string length ≤ 100 | store |
| `levels.location.id` | id | store |
| `levels.location.name` | string length ≤ 100 | store |
| `levels.available` | stock | store |
| `levels.delta` | change | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "levels": [
    {
      "productId": "674a1f2e9b1c4d0012a3b001",
      "variantId": "674a1f2e9b1c4d0012a3c001",
      "sku": "LK-M-SND",
      "location": {
        "id": "674a1f2e9b1c4d0012a3a202",
        "name": "Korangi warehouse"
      },
      "available": 10,
      "delta": -2
    }
  ]
}
```

</details>

#### `inventory/loss-recorded` (post)

Stock was lost (docs/orders/LIFECYCLE-PLAN.md §4): returned items not restocked (damaged, lost in transit, kept by the customer, thrown away, refused at the door, other), each with its cost when sold.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `losses` | list (1–250 items) |  |
| `losses.productId` (optional) | id | store |
| `losses.variantId` | string length ≤ 64 | store |
| `losses.title` | string length ≤ 300 | store |
| `losses.sku` (optional) | string length ≤ 100 | store |
| `losses.quantity` | integer ≥ 1 | store |
| `losses.reason` | "damaged" \| "lost" \| "kept" \| "discarded" \| "refused" \| "other" | store |
| `losses.note` (optional) | string length ≤ 300 | store |
| `losses.unitCost` (optional) | money | store |
| `losses.currency` | string length = 3 | store |
| `losses.orderId` (optional) | id | store |
| `losses.orderNumber` (optional) | integer ≥ 1 | store |
| `losses.at` | date-time | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "losses": [
    {
      "productId": "674a1f2e9b1c4d0012a3b001",
      "variantId": "674a1f2e9b1c4d0012a3c001",
      "title": "Lawn kurta, M / Sand",
      "sku": "LK-M-SND",
      "quantity": 1,
      "reason": "damaged",
      "note": "Torn strap.",
      "unitCost": 180000,
      "currency": "PKR",
      "orderId": "674a1f2e9b1c4d0012a3d001",
      "orderNumber": 1042,
      "at": "2026-11-21T09:30:00Z"
    }
  ]
}
```

</details>

#### `inventory/low` (post)

A variant's stock fell to its low-stock threshold.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `variant.productId` | id | store |
| `variant.variantId` | string length ≤ 64 | store |
| `variant.title` | string length ≤ 255 | store |
| `variant.sku` (optional) | string length ≤ 100 | store |
| `variant.available` | stock | store |
| `variant.threshold` | integer ≥ 0 | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "variant": {
    "productId": "674a1f2e9b1c4d0012a3b001",
    "variantId": "674a1f2e9b1c4d0012a3c001",
    "title": "Lawn kurta, M / Sand",
    "sku": "LK-M-SND",
    "available": 3,
    "threshold": 5
  }
}
```

</details>

#### `inventory/levels` (pre)

Stock source: the location's inventory app says how many of each variant are available.

| | |
|---|---|
| Kind | provider: the `stock` contract (one app per location) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |
| Business limits | Only the variants asked for (`variantId`s from the input). |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `location.id` | id | store |
| `location.name` | string length ≤ 100 | store |
| `variants` | list (1–250 items) |  |
| `variants.productId` | id | store |
| `variants.variantId` | string length ≤ 64 | store |
| `variants.sku` (optional) | string length ≤ 100 | store |

**Answer** (strict: unknown keys are refused):

```ts
{ levels: { variantId: string length ≤ 64; available: stock }[] (≤ 250 items) }
```

<details><summary>Sample</summary>

```json
{
  "location": {
    "id": "674a1f2e9b1c4d0012a3a202",
    "name": "Korangi warehouse"
  },
  "variants": [
    {
      "productId": "674a1f2e9b1c4d0012a3b001",
      "variantId": "674a1f2e9b1c4d0012a3c001",
      "sku": "LK-M-SND"
    }
  ]
}
```

A sample answer:

```json
{
  "levels": [
    {
      "variantId": "674a1f2e9b1c4d0012a3c001",
      "available": 42
    }
  ]
}
```

</details>

### Cart, pricing, shipping and checkout

#### `carts/add-line` (pre)

Before a line is added to a cart: allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `cart` | [Cart](#cart) |  |
| `line.productId` | id | order |
| `line.variantId` | string length ≤ 64 | order |
| `line.quantity` | integer 1–999 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "cart": {
    "id": "674a1f2e9b1c4d0012a3f001",
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "id": "674a1f2e9b1c4d0012a3c001",
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "id": "674a1f2e9b1c4d0012a3c002",
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "properties": {
          "Engraving": "A.K."
        }
      }
    ],
    "subtotal": 1150000,
    "note": "Please call before delivery.",
    "email": "ayesha@example.com",
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "discountCodes": [
      "SUMMER10"
    ],
    "shippingRate": {
      "id": "tcs:overnight",
      "name": "TCS Overnight",
      "price": 25000,
      "carrier": "tcs"
    }
  },
  "line": {
    "productId": "674a1f2e9b1c4d0012a3b001",
    "variantId": "674a1f2e9b1c4d0012a3c001",
    "quantity": 1
  }
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `carts/update-line` (pre)

Before a cart line's quantity changes: allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `cart` | [Cart](#cart) |  |
| `line.id` | string length ≤ 64 | order |
| `line.quantity` | integer 0–999 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "cart": {
    "id": "674a1f2e9b1c4d0012a3f001",
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "id": "674a1f2e9b1c4d0012a3c001",
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "id": "674a1f2e9b1c4d0012a3c002",
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "properties": {
          "Engraving": "A.K."
        }
      }
    ],
    "subtotal": 1150000,
    "note": "Please call before delivery.",
    "email": "ayesha@example.com",
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "discountCodes": [
      "SUMMER10"
    ],
    "shippingRate": {
      "id": "tcs:overnight",
      "name": "TCS Overnight",
      "price": 25000,
      "carrier": "tcs"
    }
  },
  "line": {
    "id": "674a1f2e9b1c4d0012a3c001",
    "quantity": 6
  }
}
```

A sample answer:

```json
{
  "action": "block",
  "message": "You can buy at most 4 of this item."
}
```

</details>

#### `carts/remove-line` (pre)

Before a line is removed from a cart: allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `cart` | [Cart](#cart) |  |
| `line.id` | string length ≤ 64 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "cart": {
    "id": "674a1f2e9b1c4d0012a3f001",
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "id": "674a1f2e9b1c4d0012a3c001",
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "id": "674a1f2e9b1c4d0012a3c002",
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "properties": {
          "Engraving": "A.K."
        }
      }
    ],
    "subtotal": 1150000,
    "note": "Please call before delivery.",
    "email": "ayesha@example.com",
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "discountCodes": [
      "SUMMER10"
    ],
    "shippingRate": {
      "id": "tcs:overnight",
      "name": "TCS Overnight",
      "price": 25000,
      "carrier": "tcs"
    }
  },
  "line": {
    "id": "674a1f2e9b1c4d0012a3c002"
  }
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `carts/transform` (pre)

Bundles and line edits: merge lines, expand a line into parts, or change a line's title or price. One app per store.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10; one app per store) |
| Merge | `one-app` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |
| Business limits | Only the cart's own line ids, and each line changed at most once across the operations. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `cart` | [Cart](#cart) |  |

**Answer** (strict: unknown keys are refused):

```ts
{
  operations: (
  | {
    op: "merge";
    lines: list of string length ≤ 64 (2–50 items);
    title: string length 1–255 (plain text: no markup or control characters);
    price: money;
  }
  | {
    op: "expand";
    line: string length ≤ 64;
    items: { variantId: string length ≤ 64; quantity: integer 1–999; price: money }[] (1–50 items);
  }
  | {
    op: "update";
    line: string length ≤ 64;
    title?: string length 1–255 (plain text: no markup or control characters);
    price?: money;
  })[] (≤ 100 items);
}
```

<details><summary>Sample</summary>

```json
{
  "cart": {
    "id": "674a1f2e9b1c4d0012a3f001",
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "id": "674a1f2e9b1c4d0012a3c001",
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "id": "674a1f2e9b1c4d0012a3c002",
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "properties": {
          "Engraving": "A.K."
        }
      }
    ],
    "subtotal": 1150000,
    "note": "Please call before delivery.",
    "email": "ayesha@example.com",
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "discountCodes": [
      "SUMMER10"
    ],
    "shippingRate": {
      "id": "tcs:overnight",
      "name": "TCS Overnight",
      "price": 25000,
      "carrier": "tcs"
    }
  }
}
```

A sample answer:

```json
{
  "operations": [
    {
      "op": "update",
      "line": "674a1f2e9b1c4d0012a3c002",
      "title": "Leather wallet (gift wrapped)"
    }
  ]
}
```

</details>

#### `carts/changed` (post)

A cart changed (a line added, updated or removed; a new checkout email; the signed-in customer it belongs to linked or, on sign-out, unlinked), with its recovery link for abandoned-cart emails.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `cart` | [Cart](#cart) |  |
| `recoveryUrl` (optional) | string length ≤ 500 | personal |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "cart": {
    "id": "674a1f2e9b1c4d0012a3f001",
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "id": "674a1f2e9b1c4d0012a3c001",
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "id": "674a1f2e9b1c4d0012a3c002",
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "properties": {
          "Engraving": "A.K."
        }
      }
    ],
    "subtotal": 1150000,
    "note": "Please call before delivery.",
    "email": "ayesha@example.com",
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "discountCodes": [
      "SUMMER10"
    ],
    "shippingRate": {
      "id": "tcs:overnight",
      "name": "TCS Overnight",
      "price": 25000,
      "carrier": "tcs"
    }
  },
  "recoveryUrl": "https://demo.shintro.site/cart/recover/9f2c4e1a7b3d5f6e8a0c2d4f.Xb7kQ2mN9pL4sT8wY1zR3c"
}
```

</details>

#### `discounts/create` (post)

Discounts were added (by staff, an app or a connected AI).

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | yes: up to 100 items per call |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `discounts` | list (1–100 items) |  |
| `discounts.id` | id | store |
| `discounts.method` | "code" \| "automatic" | store |
| `discounts.code` (optional) | string length ≤ 40 | store |
| `discounts.title` (optional) | string length ≤ 100 | store |
| `discounts.kind` | "percentage" \| "fixed" \| "free_shipping" \| "products" \| "bxgy" | store |
| `discounts.value` | integer ≥ 0 | store |
| `discounts.valueType` (optional) | "percentage" \| "fixed" | store |
| `discounts.minSubtotal` (optional) | money | store |
| `discounts.minQuantity` (optional) | integer | store |
| `discounts.usageLimit` (optional) | integer | store |
| `discounts.usedCount` | integer ≥ 0 | store |
| `discounts.oncePerCustomer` | boolean | store |
| `discounts.startsAt` (optional) | date-time | store |
| `discounts.endsAt` (optional) | date-time | store |
| `discounts.active` | boolean | store |
| `discounts.createdAt` (optional) | date-time | store |
| `discounts.updatedAt` (optional) | date-time | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "discounts": [
    {
      "id": "674a1f2e9b1c4d0012a3e101",
      "method": "code",
      "code": "WELCOME10",
      "kind": "percentage",
      "value": 10,
      "minSubtotal": null,
      "usageLimit": 1,
      "usedCount": 0,
      "oncePerCustomer": true,
      "startsAt": "2026-11-21T00:00:00.000Z",
      "endsAt": "2026-12-21T00:00:00.000Z",
      "active": true,
      "createdAt": "2026-11-21T09:30:00.000Z",
      "updatedAt": "2026-11-21T09:30:00.000Z"
    }
  ]
}
```

</details>

#### `discounts/update` (post)

Discounts changed (turned on or off included).

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | yes: up to 100 items per call |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `discounts` | list (1–100 items) |  |
| `discounts.id` | id | store |
| `discounts.method` | "code" \| "automatic" | store |
| `discounts.code` (optional) | string length ≤ 40 | store |
| `discounts.title` (optional) | string length ≤ 100 | store |
| `discounts.kind` | "percentage" \| "fixed" \| "free_shipping" \| "products" \| "bxgy" | store |
| `discounts.value` | integer ≥ 0 | store |
| `discounts.valueType` (optional) | "percentage" \| "fixed" | store |
| `discounts.minSubtotal` (optional) | money | store |
| `discounts.minQuantity` (optional) | integer | store |
| `discounts.usageLimit` (optional) | integer | store |
| `discounts.usedCount` | integer ≥ 0 | store |
| `discounts.oncePerCustomer` | boolean | store |
| `discounts.startsAt` (optional) | date-time | store |
| `discounts.endsAt` (optional) | date-time | store |
| `discounts.active` | boolean | store |
| `discounts.createdAt` (optional) | date-time | store |
| `discounts.updatedAt` (optional) | date-time | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "discounts": [
    {
      "id": "674a1f2e9b1c4d0012a3e101",
      "method": "code",
      "code": "WELCOME10",
      "kind": "percentage",
      "value": 10,
      "minSubtotal": null,
      "usageLimit": 1,
      "usedCount": 0,
      "oncePerCustomer": true,
      "startsAt": "2026-11-21T00:00:00.000Z",
      "endsAt": "2026-12-21T00:00:00.000Z",
      "active": false,
      "createdAt": "2026-11-21T09:30:00.000Z",
      "updatedAt": "2026-11-21T09:30:00.000Z"
    }
  ]
}
```

</details>

#### `discounts/delete` (post)

Discounts were deleted.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | yes: up to 100 items per call |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `discounts` | list (1–100 items) |  |
| `discounts.id` | id | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "discounts": [
    {
      "id": "674a1f2e9b1c4d0012a3e101"
    }
  ]
}
```

</details>

#### `discounts/calculate` (pre)

An app's discounts for a cart; they're added to Shintro's own, and Shintro's rules decide what combines.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `add-together` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 3,000 ms for the step, shared with checkout's other hooks (`HOOK_BUDGET_CHECKOUT_MS`) |
| Batched | no |
| Business limits | Goods discounts (`order` and `lines`) add up to at most the cart's subtotal. A `lines` discount names cart lines and is at most their totals; only a `lines` discount names lines. Shipping discounts add up to at most `shippingTotal`. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `cart` | [Cart](#cart) |  |
| `shippingTotal` (optional) | money | order |

**Answer** (strict: unknown keys are refused):

```ts
{
  discounts: {
    title: string length 1–60 (plain text: no markup or control characters);
    target: "order" | "lines" | "shipping";
    lines?: list of string length ≤ 64 (≤ 250 items);
    amount: money;
    combines: boolean (default true);
  }[] (≤ 20 items);
}
```

<details><summary>Sample</summary>

```json
{
  "cart": {
    "id": "674a1f2e9b1c4d0012a3f001",
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "id": "674a1f2e9b1c4d0012a3c001",
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "id": "674a1f2e9b1c4d0012a3c002",
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "properties": {
          "Engraving": "A.K."
        }
      }
    ],
    "subtotal": 1150000,
    "note": "Please call before delivery.",
    "email": "ayesha@example.com",
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "discountCodes": [
      "SUMMER10"
    ],
    "shippingRate": {
      "id": "tcs:overnight",
      "name": "TCS Overnight",
      "price": 25000,
      "carrier": "tcs"
    }
  },
  "shippingTotal": 25000
}
```

A sample answer:

```json
{
  "discounts": [
    {
      "title": "Buy 2 kurtas, save 5%",
      "target": "lines",
      "lines": [
        "674a1f2e9b1c4d0012a3c001"
      ],
      "amount": 45000,
      "combines": true
    }
  ]
}
```

</details>

#### `tax/calculate` (pre)

The market's tax app works out the tax on each line and on shipping.

| | |
|---|---|
| Kind | provider: the `tax` contract (one app per market) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 3,000 ms for the step, shared with checkout's other hooks (`HOOK_BUDGET_CHECKOUT_MS`) |
| Batched | no |
| Business limits | Only the cart's own line ids, each taxed once. When `taxIncluded`, a line's tax is at most its total, and the shipping's tax at most `shippingTotal`. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `cart` | [Cart](#cart) |  |
| `shippingTotal` | money | order |
| `taxIncluded` | boolean | store |
| `origin.address1` | string length ≤ 200 | store |
| `origin.address2` (optional) | string length ≤ 200 | store |
| `origin.city` | string length ≤ 120 | store |
| `origin.province` (optional) | string length ≤ 120 | store |
| `origin.zip` (optional) | string length ≤ 20 | store |
| `origin.country` | country | store |
| `company` (optional) | object |  |
| `company.taxId` (optional) | string length ≤ 50 | order |
| `company.taxExempt` | boolean | order |

**Answer** (strict: unknown keys are refused):

```ts
{
  lines: {
    line: string length ≤ 64;
    amount: money;
    rate?: basis points;
    title: string length 1–60 (plain text: no markup or control characters);
  }[] (≤ 250 items);
  shipping?: {
    amount: money;
    rate?: basis points;
    title: string length 1–60 (plain text: no markup or control characters);
  };
}
```

<details><summary>Sample</summary>

```json
{
  "cart": {
    "id": "674a1f2e9b1c4d0012a3f001",
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "id": "674a1f2e9b1c4d0012a3c001",
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "id": "674a1f2e9b1c4d0012a3c002",
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "properties": {
          "Engraving": "A.K."
        }
      }
    ],
    "subtotal": 1150000,
    "note": "Please call before delivery.",
    "email": "ayesha@example.com",
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "discountCodes": [
      "SUMMER10"
    ],
    "shippingRate": {
      "id": "tcs:overnight",
      "name": "TCS Overnight",
      "price": 25000,
      "carrier": "tcs"
    }
  },
  "shippingTotal": 25000,
  "taxIncluded": false,
  "origin": {
    "address1": "Plot 22, Korangi Industrial Area",
    "city": "Karachi",
    "province": "Sindh",
    "zip": "74900",
    "country": "PK"
  }
}
```

A sample answer:

```json
{
  "lines": [
    {
      "line": "674a1f2e9b1c4d0012a3c001",
      "amount": 162000,
      "rate": 1800,
      "title": "Sales tax"
    },
    {
      "line": "674a1f2e9b1c4d0012a3c002",
      "amount": 45000,
      "rate": 1800,
      "title": "Sales tax"
    }
  ],
  "shipping": {
    "amount": 4500,
    "rate": 1800,
    "title": "Sales tax"
  }
}
```

</details>

#### `shipping/rates` (pre)

A carrier quotes its rates for a cart (every enabled carrier at once, non-critical, within checkout's budget).

| | |
|---|---|
| Kind | provider: the `shipping` contract (several apps at once) |
| Merge | `one-app` |
| Critical | no: a failing carrier is left out |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 3,000 ms for the step, shared with checkout's other hooks (`HOOK_BUDGET_CHECKOUT_MS`) |
| Batched | no |
| Business limits | Each rate has its own id, and `estimate.minDays` is at most `maxDays`. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `quote.currency` | currency | order |
| `quote.lines` | list (≤ 250 items) |  |
| `quote.lines.id` | string length ≤ 64 | order |
| `quote.lines.productId` (optional) | id | order |
| `quote.lines.variantId` | string length ≤ 64 | order |
| `quote.lines.title` | string length ≤ 255 | order |
| `quote.lines.variantTitle` (optional) | string length ≤ 255 | order |
| `quote.lines.sku` (optional) | string length ≤ 100 | order |
| `quote.lines.quantity` | integer 1–999 | order |
| `quote.lines.price` | money | order |
| `quote.lines.total` | money | order |
| `quote.lines.requiresShipping` | boolean | order |
| `quote.lines.giftCard` | boolean | order |
| `quote.lines.properties` (optional) | { [string length ≤ 40]: string length ≤ 500 } | order |
| `quote.subtotal` | money | order |
| `quote.parcel.weight` | number ≥ 0 | order |
| `quote.parcel.length` (optional) | number ≥ 0 | order |
| `quote.parcel.width` (optional) | number ≥ 0 | order |
| `quote.parcel.height` (optional) | number ≥ 0 | order |
| `quote.origin.address1` | string length ≤ 200 | store |
| `quote.origin.address2` (optional) | string length ≤ 200 | store |
| `quote.origin.city` | string length ≤ 120 | store |
| `quote.origin.province` (optional) | string length ≤ 120 | store |
| `quote.origin.zip` (optional) | string length ≤ 20 | store |
| `quote.origin.country` | country | store |
| `quote.destination` | [Address](#address) |  |
| `quote.language` (optional) | language | store |
| `quote.options` (optional) | { [string length ≤ 40]: { [string /^[a-z][a-z0-9_]{0,39}$/]: string length ≤ 200 } } | order |

**Answer** (strict: unknown keys are refused):

```ts
{
  rates: {
    id: string length 1–100;
    name: string length 1–100 (plain text: no markup or control characters);
    description?: string length 1–200 (plain text: no markup or control characters);
    price: money;
    currency?: currency;
    freeOver?: money;
    estimate?: { minDays: integer 0–365; maxDays: integer 0–365 };
  }[] (≤ 20 items);
}
```

<details><summary>Sample</summary>

```json
{
  "quote": {
    "currency": "PKR",
    "lines": [
      {
        "id": "674a1f2e9b1c4d0012a3c001",
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "id": "674a1f2e9b1c4d0012a3c002",
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "properties": {
          "Engraving": "A.K."
        }
      }
    ],
    "subtotal": 1150000,
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "origin": {
      "address1": "Plot 22, Korangi Industrial Area",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "74900",
      "country": "PK"
    },
    "destination": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "language": "en"
  }
}
```

A sample answer:

```json
{
  "rates": [
    {
      "id": "overnight",
      "name": "TCS Overnight",
      "description": "Next working day in Karachi",
      "price": 25000,
      "estimate": {
        "minDays": 1,
        "maxDays": 2
      }
    },
    {
      "id": "economy",
      "name": "TCS Economy",
      "price": 15000,
      "estimate": {
        "minDays": 3,
        "maxDays": 5
      }
    }
  ]
}
```

</details>

#### `shipping/customize` (pre)

Hide, rename or reorder the shipping rates the shopper sees.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `merge-changes` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 3,000 ms for the step, shared with checkout's other hooks (`HOOK_BUDGET_CHECKOUT_MS`) |
| Batched | no |
| Business limits | Only the ids of the rates in the input. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `cart` | [Cart](#cart) |  |
| `rates` | list (≤ 100 items) |  |
| `rates.id` | string length ≤ 140 | order |
| `rates.name` | string length ≤ 100 | order |
| `rates.price` | money | order |
| `rates.carrier` (optional) | string length ≤ 40 | order |

**Answer** (strict: unknown keys are refused):

```ts
{
  operations: (
  | { op: "hide"; rate: string length ≤ 140 }
  | {
    op: "rename";
    rate: string length ≤ 140;
    name: string length 1–100 (plain text: no markup or control characters);
  }
  | { op: "move"; rate: string length ≤ 140; index: integer 0–99 })[] (≤ 100 items);
}
```

<details><summary>Sample</summary>

```json
{
  "cart": {
    "id": "674a1f2e9b1c4d0012a3f001",
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "id": "674a1f2e9b1c4d0012a3c001",
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "id": "674a1f2e9b1c4d0012a3c002",
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "properties": {
          "Engraving": "A.K."
        }
      }
    ],
    "subtotal": 1150000,
    "note": "Please call before delivery.",
    "email": "ayesha@example.com",
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "discountCodes": [
      "SUMMER10"
    ],
    "shippingRate": {
      "id": "tcs:overnight",
      "name": "TCS Overnight",
      "price": 25000,
      "carrier": "tcs"
    }
  },
  "rates": [
    {
      "id": "Standard",
      "name": "Standard",
      "price": 20000
    },
    {
      "id": "tcs:overnight",
      "name": "TCS Overnight",
      "price": 25000,
      "carrier": "tcs"
    }
  ]
}
```

A sample answer:

```json
{
  "operations": [
    {
      "op": "rename",
      "rate": "Standard",
      "name": "Standard (3 to 5 days)"
    },
    {
      "op": "move",
      "rate": "tcs:overnight",
      "index": 0
    }
  ]
}
```

</details>

#### `address/check` (pre)

The address app checks a shopper's address, and may suggest a corrected one.

| | |
|---|---|
| Kind | provider: the `address` contract (one app per store) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 3,000 ms for the step, shared with checkout's other hooks (`HOOK_BUDGET_CHECKOUT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `address` | [Address](#address) |  |
| `language` | string length ≤ 20 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "valid" }
| {
  status: "invalid";
  message: string length 1–200 (plain text: no markup or control characters);
}
| {
  status: "corrected";
  message?: string length 1–200 (plain text: no markup or control characters);
  suggestion: {
    address1: string length 1–200 (plain text: no markup or control characters);
    address2?: string length 1–200 (plain text: no markup or control characters);
    city: string length 1–120 (plain text: no markup or control characters);
    province?: string length 1–120 (plain text: no markup or control characters);
    zip?: string length 1–20 (plain text: no markup or control characters);
  };
}
```

<details><summary>Sample</summary>

```json
{
  "address": {
    "name": "Ayesha Khan",
    "address1": "House 14, Street 7, Block 5",
    "address2": "Clifton",
    "city": "Karachi",
    "province": "Sindh",
    "country": "PK",
    "phone": "+923001234567"
  },
  "language": "en"
}
```

A sample answer:

```json
{
  "status": "corrected",
  "message": "We added your postcode.",
  "suggestion": {
    "address1": "House 14, Street 7, Block 5",
    "address2": "Clifton",
    "city": "Karachi",
    "province": "Sindh",
    "zip": "75600"
  }
}
```

</details>

#### `address/suggest` (pre)

The address app suggests addresses while the shopper types one at checkout (up to 5).

| | |
|---|---|
| Kind | provider: the `address` contract (one app per store) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 3,000 ms for the step, shared with checkout's other hooks (`HOOK_BUDGET_CHECKOUT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `query` | string length 3–200 | personal |
| `country` | country | order |
| `language` | string length ≤ 20 | order |
| `session` | string length ≤ 64 | order |

**Answer** (strict: unknown keys are refused):

```ts
{
  suggestions: {
    id: string length 1–500;
    text: string length 1–200 (plain text: no markup or control characters);
    secondary?: string length 1–200 (plain text: no markup or control characters);
  }[] (≤ 5 items);
}
```

<details><summary>Sample</summary>

```json
{
  "query": "House 14, Street 7",
  "country": "PK",
  "language": "en",
  "session": "4f1c2a9e-7b3d-4e8a-9c1f-2d6b8e0a5c37"
}
```

A sample answer:

```json
{
  "suggestions": [
    {
      "id": "pk-karachi-clifton-b5-s7-h14",
      "text": "House 14, Street 7, Block 5",
      "secondary": "Clifton, Karachi, Sindh"
    }
  ]
}
```

</details>

#### `address/place` (pre)

The address app answers the full address of the suggestion the shopper picked; checkout fills the form with it.

| | |
|---|---|
| Kind | provider: the `address` contract (one app per store) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 3,000 ms for the step, shared with checkout's other hooks (`HOOK_BUDGET_CHECKOUT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `id` | string length 1–500 | personal |
| `language` | string length ≤ 20 | order |
| `session` | string length ≤ 64 | order |

**Answer** (strict: unknown keys are refused):

```ts
{
  address: {
    address1: string length 1–200 (plain text: no markup or control characters);
    address2?: string length 1–200 (plain text: no markup or control characters);
    city: string length 1–120 (plain text: no markup or control characters);
    province?: string length 1–120 (plain text: no markup or control characters);
    zip?: string length 1–20 (plain text: no markup or control characters);
    country?: country;
  };
}
```

<details><summary>Sample</summary>

```json
{
  "id": "pk-karachi-clifton-b5-s7-h14",
  "language": "en",
  "session": "4f1c2a9e-7b3d-4e8a-9c1f-2d6b8e0a5c37"
}
```

A sample answer:

```json
{
  "address": {
    "address1": "House 14, Street 7, Block 5",
    "address2": "Clifton",
    "city": "Karachi",
    "province": "Sindh",
    "zip": "75600",
    "country": "PK"
  }
}
```

</details>

#### `checkout/validate` (pre)

Before an order is placed: any app can block it, with a message the shopper sees. It gets the app's checkout fields.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 3,000 ms for the step, shared with checkout's other hooks (`HOOK_BUDGET_CHECKOUT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `cart` | [Cart](#cart) |  |
| `fields` | { [string length ≤ 40]: string length ≤ 1,000 } | order |
| `paymentMethod` | string length ≤ 60 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "cart": {
    "id": "674a1f2e9b1c4d0012a3f001",
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "id": "674a1f2e9b1c4d0012a3c001",
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "id": "674a1f2e9b1c4d0012a3c002",
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "properties": {
          "Engraving": "A.K."
        }
      }
    ],
    "subtotal": 1150000,
    "note": "Please call before delivery.",
    "email": "ayesha@example.com",
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "discountCodes": [
      "SUMMER10"
    ],
    "shippingRate": {
      "id": "tcs:overnight",
      "name": "TCS Overnight",
      "price": 25000,
      "carrier": "tcs"
    }
  },
  "fields": {
    "message": "Happy birthday, Sara!"
  },
  "paymentMethod": "cod"
}
```

A sample answer:

```json
{
  "action": "block",
  "message": "Cash on delivery isn't available for orders over Rs 10,000."
}
```

</details>

#### `checkout/risk` (pre)

The fraud and risk app rates an order as it's placed; staff see its recommendation.

| | |
|---|---|
| Kind | provider: the `fraud` contract (one app per store) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means the step goes on without it |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 3,000 ms for the step, shared with checkout's other hooks (`HOOK_BUDGET_CHECKOUT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `client.ip` | string length ≤ 45 | personal |
| `client.userAgent` (optional) | string length ≤ 500 | personal |

**Answer** (strict: unknown keys are refused):

```ts
{
  risk: "low" | "medium" | "high";
  recommendation: "accept" | "review" | "cancel";
  message?: string length 1–500 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "client": {
    "ip": "203.0.113.24",
    "userAgent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15"
  }
}
```

A sample answer:

```json
{
  "risk": "low",
  "recommendation": "accept",
  "message": "The address and phone match this customer's earlier orders."
}
```

</details>

#### `checkouts/completed` (post)

A checkout was completed and its order placed.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `checkouts/contact-submitted` (post)

Checkout's first step was filled in: the shopper's email and address (Google's begin_checkout).

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `eventId` | string length ≤ 80 | store |
| `cart` | [Cart](#cart) |  |
| `recoveryUrl` (optional) | string length ≤ 500 | personal |
| `acceptsMarketing` (optional) | boolean | order |
| `paymentMethod` (optional) | string length ≤ 60 | order |
| `consent` (optional) | object |  |
| `consent.analytics` | boolean | order |
| `consent.marketing` | boolean | order |
| `attribution` (optional) | object |  |
| `attribution.visitorId` (optional) | string length ≤ 64 | personal |
| `attribution.landing` (optional) | string length ≤ 2,000 | personal |
| `attribution.referrer` (optional) | string length ≤ 2,000 | personal |
| `attribution.clickIds` (optional) | { [string length ≤ 20]: string length ≤ 500 } | personal |
| `attribution.utm` (optional) | { [string length ≤ 20]: string length ≤ 200 } | personal |
| `attribution.cookies` (optional) | { [string length ≤ 40]: { [string length ≤ 64]: string length ≤ 500 } } | personal |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "eventId": "contact-6f2c1a9b4d7e8f0a1b2c3d4e",
  "cart": {
    "id": "674a1f2e9b1c4d0012a3f001",
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "id": "674a1f2e9b1c4d0012a3c001",
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "id": "674a1f2e9b1c4d0012a3c002",
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "properties": {
          "Engraving": "A.K."
        }
      }
    ],
    "subtotal": 1150000,
    "note": "Please call before delivery.",
    "email": "ayesha@example.com",
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "discountCodes": [
      "SUMMER10"
    ],
    "shippingRate": {
      "id": "tcs:overnight",
      "name": "TCS Overnight",
      "price": 25000,
      "carrier": "tcs"
    }
  },
  "consent": {
    "analytics": true,
    "marketing": true
  },
  "attribution": {
    "visitorId": "v_6f2c1a9b4d",
    "utm": {
      "utm_source": "facebook",
      "utm_campaign": "spring"
    },
    "clickIds": {
      "fbclid": "IwAR2xQ7"
    },
    "cookies": {
      "meta-ads": {
        "_fbp": "fb.1.1767225600000.123456789"
      }
    }
  }
}
```

</details>

#### `checkouts/shipping-submitted` (post)

A delivery choice was made at checkout (Google's add_shipping_info).

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `eventId` | string length ≤ 80 | store |
| `cart` | [Cart](#cart) |  |
| `recoveryUrl` (optional) | string length ≤ 500 | personal |
| `acceptsMarketing` (optional) | boolean | order |
| `paymentMethod` (optional) | string length ≤ 60 | order |
| `consent` (optional) | object |  |
| `consent.analytics` | boolean | order |
| `consent.marketing` | boolean | order |
| `attribution` (optional) | object |  |
| `attribution.visitorId` (optional) | string length ≤ 64 | personal |
| `attribution.landing` (optional) | string length ≤ 2,000 | personal |
| `attribution.referrer` (optional) | string length ≤ 2,000 | personal |
| `attribution.clickIds` (optional) | { [string length ≤ 20]: string length ≤ 500 } | personal |
| `attribution.utm` (optional) | { [string length ≤ 20]: string length ≤ 200 } | personal |
| `attribution.cookies` (optional) | { [string length ≤ 40]: { [string length ≤ 64]: string length ≤ 500 } } | personal |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "eventId": "shipping-6f2c1a9b4d7e8f0a1b2c3d4e",
  "cart": {
    "id": "674a1f2e9b1c4d0012a3f001",
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "id": "674a1f2e9b1c4d0012a3c001",
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "id": "674a1f2e9b1c4d0012a3c002",
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "properties": {
          "Engraving": "A.K."
        }
      }
    ],
    "subtotal": 1150000,
    "note": "Please call before delivery.",
    "email": "ayesha@example.com",
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "discountCodes": [
      "SUMMER10"
    ],
    "shippingRate": {
      "id": "tcs:overnight",
      "name": "TCS Overnight",
      "price": 25000,
      "carrier": "tcs"
    }
  },
  "consent": {
    "analytics": true,
    "marketing": true
  },
  "attribution": {
    "visitorId": "v_6f2c1a9b4d",
    "utm": {
      "utm_source": "facebook",
      "utm_campaign": "spring"
    },
    "clickIds": {
      "fbclid": "IwAR2xQ7"
    },
    "cookies": {
      "meta-ads": {
        "_fbp": "fb.1.1767225600000.123456789"
      }
    }
  }
}
```

</details>

#### `checkouts/payment-submitted` (post)

The shopper pressed Pay with a way to pay, before the order is placed (Meta's AddPaymentInfo, Google's add_payment_info).

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `eventId` | string length ≤ 80 | store |
| `cart` | [Cart](#cart) |  |
| `recoveryUrl` (optional) | string length ≤ 500 | personal |
| `acceptsMarketing` (optional) | boolean | order |
| `paymentMethod` (optional) | string length ≤ 60 | order |
| `consent` (optional) | object |  |
| `consent.analytics` | boolean | order |
| `consent.marketing` | boolean | order |
| `attribution` (optional) | object |  |
| `attribution.visitorId` (optional) | string length ≤ 64 | personal |
| `attribution.landing` (optional) | string length ≤ 2,000 | personal |
| `attribution.referrer` (optional) | string length ≤ 2,000 | personal |
| `attribution.clickIds` (optional) | { [string length ≤ 20]: string length ≤ 500 } | personal |
| `attribution.utm` (optional) | { [string length ≤ 20]: string length ≤ 200 } | personal |
| `attribution.cookies` (optional) | { [string length ≤ 40]: { [string length ≤ 64]: string length ≤ 500 } } | personal |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "eventId": "payment-6f2c1a9b4d7e8f0a1b2c3d4e",
  "cart": {
    "id": "674a1f2e9b1c4d0012a3f001",
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "id": "674a1f2e9b1c4d0012a3c001",
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "id": "674a1f2e9b1c4d0012a3c002",
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "properties": {
          "Engraving": "A.K."
        }
      }
    ],
    "subtotal": 1150000,
    "note": "Please call before delivery.",
    "email": "ayesha@example.com",
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "discountCodes": [
      "SUMMER10"
    ],
    "shippingRate": {
      "id": "tcs:overnight",
      "name": "TCS Overnight",
      "price": 25000,
      "carrier": "tcs"
    }
  },
  "paymentMethod": "cod",
  "consent": {
    "analytics": true,
    "marketing": true
  },
  "attribution": {
    "visitorId": "v_6f2c1a9b4d",
    "utm": {
      "utm_source": "facebook",
      "utm_campaign": "spring"
    },
    "clickIds": {
      "fbclid": "IwAR2xQ7"
    },
    "cookies": {
      "meta-ads": {
        "_fbp": "fb.1.1767225600000.123456789"
      }
    }
  }
}
```

</details>

### Payments, orders, fulfilment, returns, refunds and drafts

#### `payments/start` (pre)

Start paying a session: send the shopper to the gateway, or say it's pending or failed.

| | |
|---|---|
| Kind | provider: the `payments` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means the step is refused |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |
| Business limits | A form post (`action: "post"`) has at most 50 fields. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `session` | [PaymentSession](#paymentsession) |  |
| `payer` | [Payer](#payer) |  |
| `returnUrl` | string length ≤ 2,000 | order |
| `cancelUrl` | string length ≤ 2,000 | order |
| `language` | string length ≤ 20 | order |
| `endpointsUrl` (optional) | string length ≤ 2,000 | order |
| `saveMethod` (optional) | boolean | order |
| `embedded` (optional) | boolean | order |

**Answer** (strict: unknown keys are refused):

```ts
| {
  action: "embedded";
  data: { [string length 1–60]: string length ≤ 2,000 };
  reference?: string length 1–200;
}
| {
  action: "redirect";
  url: string length ≤ 2,000 (an https:// address);
  reference?: string length 1–200;
}
| {
  action: "post";
  url: string length ≤ 2,000 (an https:// address);
  fields: { [string length 1–100]: string length ≤ 4,000 };
  reference?: string length 1–200;
}
| { action: "pending"; reference?: string length 1–200 }
| {
  action: "fail";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "session": {
    "id": "674a1f2e9b1c4d0012a3a101",
    "orderId": "674a1f2e9b1c4d0012a3d001",
    "orderNumber": 1042,
    "amount": 1382000,
    "currency": "PKR",
    "test": true
  },
  "payer": {
    "email": "ayesha@example.com",
    "name": "Ayesha Khan",
    "phone": "+923001234567",
    "billingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    }
  },
  "returnUrl": "https://example-store.shintro.site/orders/9f3c2a71d4e8b6a0c5?session=674a1f2e9b1c4d0012a3a101",
  "cancelUrl": "https://example-store.shintro.site/orders/9f3c2a71d4e8b6a0c5?session=674a1f2e9b1c4d0012a3a101&cancelled=1",
  "language": "en"
}
```

A sample answer:

```json
{
  "action": "redirect",
  "url": "https://checkout.gateway.example/pay/cs_test_a1b2c3",
  "reference": "cs_test_a1b2c3"
}
```

</details>

#### `payments/confirm` (pre)

The shopper came back from the gateway: say whether the session was paid (the app checks with its gateway).

| | |
|---|---|
| Kind | provider: the `payments` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means the step is refused |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `session` | [PaymentSession](#paymentsession) |  |
| `params` | { [string length ≤ 100]: string length ≤ 2,000 } | order |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "paid"; reference: string length 1–200 }
| { status: "authorized"; reference: string length 1–200 }
| { status: "pending" }
| {
  status: "failed";
  message?: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "session": {
    "id": "674a1f2e9b1c4d0012a3a101",
    "orderId": "674a1f2e9b1c4d0012a3d001",
    "orderNumber": 1042,
    "amount": 1382000,
    "currency": "PKR",
    "test": true,
    "reference": "cs_test_a1b2c3"
  },
  "params": {
    "session": "674a1f2e9b1c4d0012a3a101",
    "status": "success"
  }
}
```

A sample answer:

```json
{
  "status": "paid",
  "reference": "pi_3QxTest4242"
}
```

</details>

#### `payments/check` (pre)

Ask whether a session was paid (the sweep, before a session expires).

| | |
|---|---|
| Kind | provider: the `payments` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means the step is refused |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `session` | [PaymentSession](#paymentsession) |  |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "paid"; reference: string length 1–200 }
| { status: "authorized"; reference: string length 1–200 }
| { status: "pending" }
| {
  status: "failed";
  message?: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "session": {
    "id": "674a1f2e9b1c4d0012a3a101",
    "orderId": "674a1f2e9b1c4d0012a3d001",
    "orderNumber": 1042,
    "amount": 1382000,
    "currency": "PKR",
    "test": true,
    "reference": "cs_test_a1b2c3"
  }
}
```

A sample answer:

```json
{
  "status": "pending"
}
```

</details>

#### `payments/capture` (pre)

Capture an authorized payment (all of it or part).

| | |
|---|---|
| Kind | provider: the `payments` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means the step is refused |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |
| Business limits | `amount` is at most the amount asked for. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `session` | [PaymentSession](#paymentsession) |  |
| `amount` | money | order |
| `idempotencyKey` | string length 16–100 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "done"; reference: string length 1–200; amount: money }
| { status: "pending"; reference: string length 1–200 }
| {
  status: "failed";
  message?: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "session": {
    "id": "674a1f2e9b1c4d0012a3a101",
    "orderId": "674a1f2e9b1c4d0012a3d001",
    "orderNumber": 1042,
    "amount": 1382000,
    "currency": "PKR",
    "test": true,
    "reference": "pi_3QxTest4242"
  },
  "amount": 1382000,
  "idempotencyKey": "674a1f2e9b1c4d0012a3a101-capture-1"
}
```

A sample answer:

```json
{
  "status": "done",
  "reference": "ch_3QxTest4242",
  "amount": 1382000
}
```

</details>

#### `payments/void` (pre)

Cancel an authorized payment that wasn't captured.

| | |
|---|---|
| Kind | provider: the `payments` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means the step is refused |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `session` | [PaymentSession](#paymentsession) |  |
| `idempotencyKey` | string length 16–100 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "done" }
| {
  status: "failed";
  message?: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "session": {
    "id": "674a1f2e9b1c4d0012a3a101",
    "orderId": "674a1f2e9b1c4d0012a3d001",
    "orderNumber": 1042,
    "amount": 1382000,
    "currency": "PKR",
    "test": true,
    "reference": "pi_3QxTest4242"
  },
  "idempotencyKey": "674a1f2e9b1c4d0012a3a101-void-1"
}
```

A sample answer:

```json
{
  "status": "done"
}
```

</details>

#### `payments/refund` (pre)

Refund money back to the payment (retried with the same idempotency key while pending).

| | |
|---|---|
| Kind | provider: the `payments` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means the step is refused |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |
| Business limits | `amount` is at most the amount asked for. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `session` | [PaymentSession](#paymentsession) |  |
| `amount` | money | order |
| `reason` (optional) | string length ≤ 500 | order |
| `idempotencyKey` | string length 16–100 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "done"; reference: string length 1–200; amount: money }
| { status: "pending"; reference: string length 1–200 }
| {
  status: "failed";
  message?: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "session": {
    "id": "674a1f2e9b1c4d0012a3a101",
    "orderId": "674a1f2e9b1c4d0012a3d001",
    "orderNumber": 1042,
    "amount": 1382000,
    "currency": "PKR",
    "test": true,
    "reference": "pi_3QxTest4242"
  },
  "amount": 250000,
  "reason": "The wallet arrived damaged.",
  "idempotencyKey": "674a1f2e9b1c4d0012a3a101-refund-1"
}
```

A sample answer:

```json
{
  "status": "done",
  "reference": "re_3QxTest4242",
  "amount": 250000
}
```

</details>

#### `payments/vault` (pre)

Save the shopper's card or other method for later charges (subscriptions); the app keeps the gateway's token.

| | |
|---|---|
| Kind | provider: the `payments` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means the step is refused |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `customer` | [CustomerRef](#customerref) |  |
| `session` (optional) | [PaymentSession](#paymentsession) |  |
| `returnUrl` | string length ≤ 2,000 | order |

**Answer** (strict: unknown keys are refused):

```ts
| {
  status: "saved";
  method: {
    id: string length 1–200;
    brand: string length 1–40 (plain text: no markup or control characters);
    last4?: string /^[0-9A-Za-z]{2,4}$/;
    expiresMonth?: integer 1–12;
    expiresYear?: integer 2,000–2,200;
  };
}
| { status: "redirect"; url: string /^https:\/\/[^\s/?#]+[^\s]*$/ length ≤ 2,000 }
| {
  status: "failed";
  message?: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "customer": {
    "id": "674a1f2e9b1c4d0012a3e001",
    "email": "ayesha@example.com",
    "firstName": "Ayesha",
    "lastName": "Khan",
    "phone": "+923001234567",
    "tags": [
      "vip"
    ],
    "ordersCount": 3,
    "acceptsMarketing": true,
    "taxExempt": false
  },
  "session": {
    "id": "674a1f2e9b1c4d0012a3a101",
    "orderId": "674a1f2e9b1c4d0012a3d001",
    "orderNumber": 1042,
    "amount": 1382000,
    "currency": "PKR",
    "test": true,
    "reference": "pi_3QxTest4242"
  },
  "returnUrl": "https://example-store.shintro.site/orders/9f3c2a71d4e8b6a0c5?session=674a1f2e9b1c4d0012a3a101"
}
```

A sample answer:

```json
{
  "status": "saved",
  "method": {
    "id": "cus_RxTest:pm_1QxTest",
    "brand": "Visa",
    "last4": "4242",
    "expiresMonth": 8,
    "expiresYear": 2029
  }
}
```

</details>

#### `payments/charge` (pre)

Charge a saved method without the shopper (a subscription renewal).

| | |
|---|---|
| Kind | provider: the `payments` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means the step is refused |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |
| Business limits | `amount` is at most the amount asked for. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `method.id` | string length 1–200 | order |
| `customer` | [CustomerRef](#customerref) |  |
| `orderId` | id | order |
| `amount` | money | order |
| `currency` | currency | order |
| `idempotencyKey` | string length 16–100 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "done"; reference: string length 1–200; amount: money }
| { status: "pending"; reference: string length 1–200 }
| {
  status: "failed";
  message?: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "method": {
    "id": "cus_RxTest:pm_1QxTest"
  },
  "customer": {
    "id": "674a1f2e9b1c4d0012a3e001",
    "email": "ayesha@example.com",
    "firstName": "Ayesha",
    "lastName": "Khan",
    "phone": "+923001234567",
    "tags": [
      "vip"
    ],
    "ordersCount": 3,
    "acceptsMarketing": true,
    "taxExempt": false
  },
  "orderId": "674a1f2e9b1c4d0012a3d001",
  "amount": 315000,
  "currency": "PKR",
  "idempotencyKey": "674a1f2e9b1c4d0012a3a501-2-1"
}
```

A sample answer:

```json
{
  "status": "done",
  "reference": "pi_3QyTest5151",
  "amount": 315000
}
```

</details>

#### `payments/revoke` (pre)

Forget a saved method at the gateway.

| | |
|---|---|
| Kind | provider: the `payments` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means the step is refused |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `method.id` | string length 1–200 | order |
| `customer` | [CustomerRef](#customerref) |  |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "done" }
| {
  status: "failed";
  message?: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "method": {
    "id": "cus_RxTest:pm_1QxTest"
  },
  "customer": {
    "id": "674a1f2e9b1c4d0012a3e001",
    "email": "ayesha@example.com",
    "firstName": "Ayesha",
    "lastName": "Khan",
    "phone": "+923001234567",
    "tags": [
      "vip"
    ],
    "ordersCount": 3,
    "acceptsMarketing": true,
    "taxExempt": false
  }
}
```

A sample answer:

```json
{
  "status": "done"
}
```

</details>

#### `payments/paid` (post)

A payment succeeded.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `session` | [PaymentSession](#paymentsession) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "paid",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "app:stripe",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "session": {
    "id": "674a1f2e9b1c4d0012a3a101",
    "orderId": "674a1f2e9b1c4d0012a3d001",
    "orderNumber": 1042,
    "amount": 1382000,
    "currency": "PKR",
    "test": true,
    "reference": "pi_3QxTest4242"
  }
}
```

</details>

#### `payments/failed` (post)

A payment failed or expired.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `session` | [PaymentSession](#paymentsession) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "app:stripe",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "session": {
    "id": "674a1f2e9b1c4d0012a3a101",
    "orderId": "674a1f2e9b1c4d0012a3d001",
    "orderNumber": 1042,
    "amount": 1382000,
    "currency": "PKR",
    "test": true
  }
}
```

</details>

#### `payments/refunded` (post)

Money went back to a payment at the gateway.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `session` | [PaymentSession](#paymentsession) |  |
| `amount` | money | order |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 250000,
    "financialStatus": "partially_refunded",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "app:stripe",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "session": {
    "id": "674a1f2e9b1c4d0012a3a101",
    "orderId": "674a1f2e9b1c4d0012a3d001",
    "orderNumber": 1042,
    "amount": 1382000,
    "currency": "PKR",
    "test": true,
    "reference": "pi_3QxTest4242"
  },
  "amount": 250000
}
```

</details>

#### `orders/created` (post)

An order was placed (checkout, a draft, or an app).

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `orders/risk-flagged` (post)

An order was rated high risk when it was placed, by the store's fraud and risk app (its `risk`) or by Shintro's own fraud analysis (Settings › Fraud and risk; its score isn't sent): hold it, or tell staff, before it ships.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "paid",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "app:stripe",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z",
    "risk": {
      "level": "high",
      "recommendation": "review",
      "message": "The card's country doesn't match the shipping address."
    }
  }
}
```

</details>

#### `orders/paid` (post)

An order became paid.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "paid",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "app:stripe",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `orders/payment-changed` (post)

An unpaid order's way to pay changed: the customer chose another (an app, cash on delivery or bank transfer) after an online payment didn't go through.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `orders/cancel` (pre)

Before an order is cancelled: allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `reason` (optional) | string length ≤ 500 | order |
| `restock` | boolean | order |
| `refund` | boolean | order |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "reason": "The customer changed their mind.",
  "restock": true,
  "refund": false
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `orders/cancelled` (post)

An order was cancelled.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "voided",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z",
    "cancelledAt": "2026-11-21T09:30:00Z",
    "cancelReason": "The customer changed their mind."
  }
}
```

</details>

#### `orders/prepare` (pre)

Before an order is marked preparing (or back to new, `undo`): allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `undo` | boolean | order |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "undo": false
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `orders/preparing` (post)

An order was marked preparing (or back to new, `undo`).

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `undo` | boolean | order |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "preparing",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "undo": false
}
```

</details>

#### `orders/deliver` (pre)

Before staff mark a fulfilled order delivered (all of it, or only the `kept` lines): allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `kept` (optional) | list (≤ 250 items) |  |
| `kept.index` | integer ≥ 0 | order |
| `kept.quantity` | integer ≥ 1 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "fulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "fulfilled",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "kept": [
    {
      "index": 0,
      "quantity": 2
    }
  ]
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `orders/delivered` (post)

An order was delivered: by its courier app, staff, at pickup, or at once (nothing to ship).

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "fulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "delivered",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `returns/receive` (pre)

Before a return is received: which lines came back, and for each whether it's restocked or why not. Allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `return.id` | id | order |
| `return.lines` | list (≤ 250 items) |  |
| `return.lines.index` | integer ≥ 0 | order |
| `return.lines.quantity` | integer ≥ 1 | order |
| `return.lines.restocked` | boolean | order |
| `return.lines.location` (optional) | id | order |
| `return.lines.reason` (optional) | "damaged" \| "lost" \| "kept" \| "discarded" \| "refused" \| "other" | order |
| `return.lines.note` (optional) | string length ≤ 300 | order |
| `return.at` | date-time | order |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "fulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "delivered",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "return": {
    "id": "6b2700000000000000000001",
    "lines": [
      {
        "index": 1,
        "quantity": 1,
        "restocked": false,
        "reason": "damaged",
        "note": "Torn strap."
      },
      {
        "index": 0,
        "quantity": 1,
        "restocked": true,
        "location": "674a1f2e9b1c4d0012a3a202"
      }
    ],
    "at": "2026-11-21T09:30:00Z"
  }
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `orders/returned` (post)

A return was received (all of the order, or part: `order.partial`).

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `return.id` | id | order |
| `return.lines` | list (≤ 250 items) |  |
| `return.lines.index` | integer ≥ 0 | order |
| `return.lines.quantity` | integer ≥ 1 | order |
| `return.lines.restocked` | boolean | order |
| `return.lines.location` (optional) | id | order |
| `return.lines.reason` (optional) | "damaged" \| "lost" \| "kept" \| "discarded" \| "refused" \| "other" | order |
| `return.lines.note` (optional) | string length ≤ 300 | order |
| `return.at` | date-time | order |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "fulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "delivered",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z",
    "partial": true,
    "returns": [
      {
        "id": "6b2700000000000000000001",
        "lines": [
          {
            "index": 1,
            "quantity": 1,
            "restocked": false,
            "reason": "damaged"
          },
          {
            "index": 0,
            "quantity": 1,
            "restocked": true
          }
        ],
        "at": "2026-11-21T09:30:00Z"
      }
    ]
  },
  "return": {
    "id": "6b2700000000000000000001",
    "lines": [
      {
        "index": 1,
        "quantity": 1,
        "restocked": false,
        "reason": "damaged",
        "note": "Torn strap."
      },
      {
        "index": 0,
        "quantity": 1,
        "restocked": true,
        "location": "674a1f2e9b1c4d0012a3a202"
      }
    ],
    "at": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `orders/confirm-request` (pre)

The store's confirmation app is asked to have the shopper confirm the order (WhatsApp, SMS, a call, email…). It answers `requested` (it will confirm or cancel the order through the Admin API) or `unavailable` (it can't reach this shopper).

| | |
|---|---|
| Kind | provider: the `confirmation` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "requested" }
| {
  status: "unavailable";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z",
    "confirmation": {
      "state": "unconfirmed"
    }
  }
}
```

A sample answer:

```json
{
  "status": "requested"
}
```

</details>

#### `orders/confirm` (pre)

Before an order's confirmation changes (confirmed, or back to unconfirmed): allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `confirmed` | boolean | order |
| `method` | string length ≤ 64 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z",
    "confirmation": {
      "state": "unconfirmed"
    }
  },
  "confirmed": true,
  "method": "app:whatsapp"
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `orders/confirmation-changed` (post)

An order's confirmation changed: confirmed (by staff, an app, or its payment), or back to unconfirmed.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z",
    "confirmation": {
      "state": "confirmed",
      "method": "app:whatsapp",
      "at": "2026-11-21T09:30:00Z"
    }
  }
}
```

</details>

#### `orders/edit` (pre)

Before an order's lines change (added, removed, quantities): allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `changes.add` | list (≤ 250 items) |  |
| `changes.add.variantId` | string length ≤ 64 | order |
| `changes.add.quantity` | integer ≥ 1 | order |
| `changes.add.price` | money | order |
| `changes.quantities` | list (≤ 250 items) |  |
| `changes.quantities.index` | integer ≥ 0 | order |
| `changes.quantities.quantity` | integer ≥ 1 | order |
| `changes.remove` | list of integer ≥ 0 (≤ 250 items) | order |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "changes": {
    "add": [
      {
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "quantity": 1,
        "price": 250000
      }
    ],
    "quantities": [
      {
        "index": 0,
        "quantity": 1
      }
    ],
    "remove": []
  }
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `orders/edited` (post)

An order's lines changed.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `fulfillments/request` (pre)

The location's fulfilment app (3PL) is asked to fulfil lines of an order.

| | |
|---|---|
| Kind | provider: the `fulfilment` contract (one app per location) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |
| Business limits | When accepted: every line asked for is on the order, with no more than its quantity. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `location` | [Location](#location) |  |
| `lines` | list (≤ 250 items) |  |
| `lines.index` | integer ≥ 0 | order |
| `lines.quantity` | integer ≥ 1 | order |
| `idempotencyKey` | string length 16–100 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "accepted"; reference: string length 1–200 }
| {
  status: "rejected";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "location": {
    "id": "674a1f2e9b1c4d0012a3a202",
    "name": "Korangi warehouse",
    "address": {
      "address1": "Plot 22, Korangi Industrial Area",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "74900",
      "country": "PK"
    }
  },
  "lines": [
    {
      "index": 0,
      "quantity": 2
    },
    {
      "index": 1,
      "quantity": 1
    }
  ],
  "idempotencyKey": "fulfil:674a1f2e9b1c4d0012a3d001:0"
}
```

A sample answer:

```json
{
  "status": "accepted",
  "reference": "3PL-88213"
}
```

</details>

#### `fulfillments/cancel` (pre)

Ask the fulfilment app to stop a fulfilment it accepted.

| | |
|---|---|
| Kind | provider: the `fulfilment` contract (one app per location) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `reference` | string length 1–200 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "cancelled" }
| {
  status: "failed";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "reference": "3PL-88213"
}
```

A sample answer:

```json
{
  "status": "cancelled"
}
```

</details>

#### `shipping/book` (pre)

The shipment's carrier books it and returns its tracking number and label.

| | |
|---|---|
| Kind | provider: the `shipping` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `shipment.lines` | list (≤ 250 items) |  |
| `shipment.lines.index` | integer ≥ 0 | order |
| `shipment.lines.quantity` | integer ≥ 1 | order |
| `shipment.weight` | number ≥ 0 | order |
| `shipment.length` (optional) | number ≥ 0 | order |
| `shipment.width` (optional) | number ≥ 0 | order |
| `shipment.height` (optional) | number ≥ 0 | order |
| `shipment.codAmount` (optional) | money | order |
| `shipment.service` (optional) | string length ≤ 100 | order |
| `shipment.options` (optional) | { [string length ≤ 40]: string length ≤ 200 } | order |
| `from` | [Location](#location) |  |
| `to` | [Address](#address) |  |
| `test` | boolean | order |
| `idempotencyKey` | string length 16–100 | order |

**Answer** (strict: unknown keys are refused):

```ts
{
  trackingNumber: string length 1–100;
  trackingUrl?: string /^https:\/\/[^\s/?#]+[^\s]*$/ length ≤ 2,000;
  labelUrl?: string /^https:\/\/[^\s/?#]+[^\s]*$/ length ≤ 2,000;
  carrier: string length 1–100 (plain text: no markup or control characters);
  estimate?: { from: string; to: string };
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "shipment": {
    "lines": [
      {
        "index": 0,
        "quantity": 2
      },
      {
        "index": 1,
        "quantity": 1
      }
    ],
    "weight": 1200,
    "length": 30,
    "width": 20,
    "height": 10,
    "codAmount": 1382000,
    "service": "overnight"
  },
  "from": {
    "id": "674a1f2e9b1c4d0012a3a202",
    "name": "Korangi warehouse",
    "address": {
      "address1": "Plot 22, Korangi Industrial Area",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "74900",
      "country": "PK"
    }
  },
  "to": {
    "name": "Ayesha Khan",
    "address1": "House 14, Street 7, Block 5",
    "address2": "Clifton",
    "city": "Karachi",
    "province": "Sindh",
    "zip": "75600",
    "country": "PK",
    "phone": "+923001234567"
  },
  "test": true,
  "idempotencyKey": "book:674a1f2e9b1c4d0012a3d001:0"
}
```

A sample answer:

```json
{
  "trackingNumber": "TCS123456789",
  "trackingUrl": "https://track.courier.example/TCS123456789",
  "labelUrl": "https://track.courier.example/labels/TCS123456789.pdf",
  "carrier": "TCS",
  "estimate": {
    "from": "2026-11-18",
    "to": "2026-11-19"
  }
}
```

</details>

#### `shipping/release` (pre)

The order's checkout courier app, before the order ships another way (another courier app, a tracking number the merchant typed, or another app fulfilling it): cancel what you prepared for it (a shipment made when it was placed). `failed` stops it until the merchant confirms they cancelled it with the courier.

| | |
|---|---|
| Kind | provider: the `shipping` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `shipment.trackingNumber` (optional) | string length ≤ 100 | order |
| `shipment.carrier` (optional) | string length ≤ 100 | order |
| `test` | boolean | order |
| `idempotencyKey` | string length 16–100 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "released" }
| {
  status: "failed";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "shipment": {
    "trackingNumber": "DHL5550001",
    "carrier": "DHL"
  },
  "test": true,
  "idempotencyKey": "release:674a1f2e9b1c4d0012a3d001:0"
}
```

A sample answer:

```json
{
  "status": "released"
}
```

</details>

#### `shipping/cod-paid` (pre)

The courier app that has a cash-on-delivery order is asked to stop collecting its cash: the merchant is marking it paid (money taken outside Shintro). Mark as paid waits for its answer and is refused unless it's `updated`.

| | |
|---|---|
| Kind | provider: the `shipping` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `shipment` (optional) | object |  |
| `shipment.trackingNumber` | string length ≤ 100 | order |
| `shipment.carrier` (optional) | string length ≤ 100 | order |
| `test` | boolean | order |
| `idempotencyKey` | string length 16–100 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "updated" }
| {
  status: "failed";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "shipment": {
    "trackingNumber": "TCS123456789",
    "carrier": "TCS"
  },
  "test": true,
  "idempotencyKey": "cod-paid:674a1f2e9b1c4d0012a3d001"
}
```

A sample answer:

```json
{
  "status": "updated"
}
```

</details>

#### `shipping/cancel` (pre)

The courier app that booked an order's shipment is asked to cancel it: the merchant is shipping it with another courier (Change courier). Without a valid answer in time nothing is cancelled: the merchant cancels with the courier and confirms (Shintro never opens the order by itself).

| | |
|---|---|
| Kind | provider: the `shipping` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `shipment.trackingNumber` | string length ≤ 100 | order |
| `shipment.carrier` (optional) | string length ≤ 100 | order |
| `test` | boolean | order |
| `idempotencyKey` | string length 16–100 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "cancelled" }
| {
  status: "requested";
  message?: string length 1–300 (plain text: no markup or control characters);
}
| {
  status: "failed";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "shipment": {
    "trackingNumber": "TCS123456789",
    "carrier": "TCS"
  },
  "test": true,
  "idempotencyKey": "cancel:674a1f2e9b1c4d0012a3d001:TCS123456789"
}
```

A sample answer:

```json
{
  "status": "cancelled"
}
```

</details>

#### `shipping/quote-transfer` (pre)

The transfer's courier app quotes what shipping it will cost, and how long the price holds.

| | |
|---|---|
| Kind | provider: the `shipping` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `transfer.id` | id | store |
| `transfer.number` | integer ≥ 0 | store |
| `transfer.reference` (optional) | string length ≤ 100 | store |
| `transfer.lines` | list (1–500 items) |  |
| `transfer.lines.productId` | id | store |
| `transfer.lines.variantId` | string length ≤ 64 | store |
| `transfer.lines.sku` (optional) | string length ≤ 100 | store |
| `transfer.lines.title` | string length ≤ 300 | store |
| `transfer.lines.quantity` | integer 1–1,000,000 | store |
| `shipment.weight` | number ≥ 0 | store |
| `shipment.length` (optional) | number ≥ 0 | store |
| `shipment.width` (optional) | number ≥ 0 | store |
| `shipment.height` (optional) | number ≥ 0 | store |
| `from` | [Location](#location) |  |
| `to` | [Location](#location) |  |
| `currency` | currency | store |

**Answer** (strict: unknown keys are refused):

```ts
{ cost: money; currency: currency; expiresAt: date-time; quote?: string length 1–200 }
```

<details><summary>Sample</summary>

```json
{
  "transfer": {
    "id": "674a1f2e9b1c4d0012a3aa01",
    "number": 1004,
    "reference": "Spring restock",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "sku": "LK-M-SND",
        "title": "Lawn kurta (M / Sand)",
        "quantity": 10
      }
    ]
  },
  "shipment": {
    "weight": 4000,
    "length": 40,
    "width": 30,
    "height": 20
  },
  "from": {
    "id": "674a1f2e9b1c4d0012a3a202",
    "name": "Korangi warehouse",
    "address": {
      "address1": "Plot 22, Korangi Industrial Area",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "74900",
      "country": "PK"
    }
  },
  "to": {
    "id": "674a1f2e9b1c4d0012a3a201",
    "name": "Clifton shop",
    "address": {
      "address1": "Shop 3, Bukhari Commercial",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75500",
      "country": "PK"
    }
  },
  "currency": "PKR"
}
```

A sample answer:

```json
{
  "cost": 45000,
  "currency": "PKR",
  "expiresAt": "2026-11-21T10:30:00Z",
  "quote": "q_7Hc2"
}
```

</details>

#### `shipping/book-transfer` (pre)

The transfer's courier app books it and returns its tracking number, label and the app's own reference.

| | |
|---|---|
| Kind | provider: the `shipping` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `transfer.id` | id | store |
| `transfer.number` | integer ≥ 0 | store |
| `transfer.reference` (optional) | string length ≤ 100 | store |
| `transfer.lines` | list (1–500 items) |  |
| `transfer.lines.productId` | id | store |
| `transfer.lines.variantId` | string length ≤ 64 | store |
| `transfer.lines.sku` (optional) | string length ≤ 100 | store |
| `transfer.lines.title` | string length ≤ 300 | store |
| `transfer.lines.quantity` | integer 1–1,000,000 | store |
| `shipment.weight` | number ≥ 0 | store |
| `shipment.length` (optional) | number ≥ 0 | store |
| `shipment.width` (optional) | number ≥ 0 | store |
| `shipment.height` (optional) | number ≥ 0 | store |
| `from` | [Location](#location) |  |
| `to` | [Location](#location) |  |
| `currency` | currency | store |
| `quote` (optional) | string length ≤ 200 | store |
| `test` | boolean | store |
| `idempotencyKey` | string length 16–100 | store |

**Answer** (strict: unknown keys are refused):

```ts
| {
  trackingNumber: string length 1–100;
  carrier: string length 1–100 (plain text: no markup or control characters);
  trackingUrl?: string /^https:\/\/[^\s/?#]+[^\s]*$/ length ≤ 2,000;
  labelUrl?: string /^https:\/\/[^\s/?#]+[^\s]*$/ length ≤ 2,000;
  cost?: { amount: money; currency: currency };
  reference: string length 1–200;
  screen?: string /^\/(?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*(?:\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)*)?$/ length ≤ 200;
  cancel?: { until?: date-time };
}
| {
  status: "failed";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "transfer": {
    "id": "674a1f2e9b1c4d0012a3aa01",
    "number": 1004,
    "reference": "Spring restock",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "sku": "LK-M-SND",
        "title": "Lawn kurta (M / Sand)",
        "quantity": 10
      }
    ]
  },
  "shipment": {
    "weight": 4000,
    "length": 40,
    "width": 30,
    "height": 20
  },
  "from": {
    "id": "674a1f2e9b1c4d0012a3a202",
    "name": "Korangi warehouse",
    "address": {
      "address1": "Plot 22, Korangi Industrial Area",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "74900",
      "country": "PK"
    }
  },
  "to": {
    "id": "674a1f2e9b1c4d0012a3a201",
    "name": "Clifton shop",
    "address": {
      "address1": "Shop 3, Bukhari Commercial",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75500",
      "country": "PK"
    }
  },
  "currency": "PKR",
  "quote": "q_7Hc2",
  "test": true,
  "idempotencyKey": "transfer:674a1f2e9b1c4d0012a3aa01:0"
}
```

A sample answer:

```json
{
  "trackingNumber": "TCS987654321",
  "carrier": "TCS",
  "trackingUrl": "https://track.courier.example/TCS987654321",
  "labelUrl": "https://track.courier.example/labels/TCS987654321.pdf",
  "cost": {
    "amount": 45000,
    "currency": "PKR"
  },
  "reference": "bk_5521",
  "screen": "/bookings/bk_5521",
  "cancel": {
    "until": "2026-11-21T18:00:00Z"
  }
}
```

</details>

#### `shipping/cancel-transfer` (pre)

The courier app is asked to cancel a transfer's booking (only one it said can be cancelled).

| | |
|---|---|
| Kind | provider: the `shipping` contract (several apps at once) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `transfer.id` | id | store |
| `transfer.number` | integer | store |
| `reference` | string length ≤ 200 | store |
| `trackingNumber` | string length ≤ 100 | store |
| `test` | boolean | store |
| `idempotencyKey` | string length 16–100 | store |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "cancelled" }
| {
  status: "failed";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "transfer": {
    "id": "674a1f2e9b1c4d0012a3aa01",
    "number": 1004
  },
  "reference": "bk_5521",
  "trackingNumber": "TCS987654321",
  "test": true,
  "idempotencyKey": "transfer:674a1f2e9b1c4d0012a3aa01:cancel"
}
```

A sample answer:

```json
{
  "status": "cancelled"
}
```

</details>

#### `fulfillments/fulfilled` (post)

Lines of an order were fulfilled.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `fulfillment` | [Fulfillment](#fulfillment) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "fulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "fulfillment": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "lines": [
      {
        "index": 0,
        "quantity": 2
      },
      {
        "index": 1,
        "quantity": 1
      }
    ],
    "carrier": "TCS",
    "trackingNumber": "TCS123456789",
    "trackingUrl": "https://track.courier.example/TCS123456789",
    "status": "in_transit",
    "location": "674a1f2e9b1c4d0012a3a202",
    "createdAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `fulfillments/tracking-updated` (post)

A fulfilment's tracking changed.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `fulfillment` | [Fulfillment](#fulfillment) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "fulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "fulfillment": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "lines": [
      {
        "index": 0,
        "quantity": 2
      },
      {
        "index": 1,
        "quantity": 1
      }
    ],
    "carrier": "TCS",
    "trackingNumber": "TCS123456789",
    "trackingUrl": "https://track.courier.example/TCS123456789",
    "status": "in_transit",
    "location": "674a1f2e9b1c4d0012a3a202",
    "createdAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `fulfillments/delivered` (post)

A fulfilment was delivered.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `fulfillment` | [Fulfillment](#fulfillment) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "pending",
    "fulfillmentStatus": "fulfilled",
    "paymentMethod": "cod",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "fulfillment": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "lines": [
      {
        "index": 0,
        "quantity": 2
      },
      {
        "index": 1,
        "quantity": 1
      }
    ],
    "carrier": "TCS",
    "trackingNumber": "TCS123456789",
    "trackingUrl": "https://track.courier.example/TCS123456789",
    "status": "delivered",
    "location": "674a1f2e9b1c4d0012a3a202",
    "createdAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `returns/request` (pre)

Before a customer's return request is accepted: allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `lines` | list (≤ 250 items) |  |
| `lines.index` | integer ≥ 0 | order |
| `lines.quantity` | integer ≥ 1 | order |
| `reason` (optional) | string length ≤ 500 | personal |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "paid",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "app:stripe",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "lines": [
    {
      "index": 1,
      "quantity": 1
    }
  ],
  "reason": "The wallet arrived damaged."
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `returns/requested` (post)

A customer asked to return lines of an order.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `lines` | list (≤ 250 items) |  |
| `lines.index` | integer ≥ 0 | order |
| `lines.quantity` | integer ≥ 1 | order |
| `reason` (optional) | string length ≤ 500 | personal |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "paid",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "app:stripe",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "lines": [
    {
      "index": 1,
      "quantity": 1
    }
  ],
  "reason": "The wallet arrived damaged."
}
```

</details>

#### `refunds/create` (pre)

Before a refund is recorded: allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `refund` | [Refund](#refund) |  |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "paid",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "app:stripe",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "refund": {
    "amount": 250000,
    "method": "original",
    "reason": "The wallet arrived damaged.",
    "restock": false,
    "lines": [
      {
        "index": 1,
        "quantity": 1
      }
    ]
  }
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `refunds/created` (post)

A refund was recorded on an order.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `refund` | [Refund](#refund) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 250000,
    "financialStatus": "partially_refunded",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "app:stripe",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "refund": {
    "amount": 250000,
    "method": "original",
    "reason": "The wallet arrived damaged.",
    "restock": false,
    "lines": [
      {
        "index": 1,
        "quantity": 1
      }
    ]
  }
}
```

</details>

#### `drafts/complete` (pre)

Before a draft order becomes an order: allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `draft` | [Draft](#draft) |  |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "draft": {
    "id": "674a1f2e9b1c4d0012a3a601",
    "number": 12,
    "status": "invoice_sent",
    "currency": "PKR",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false
      }
    ],
    "subtotal": 1150000,
    "discountTotal": 50000,
    "shippingTotal": 25000,
    "total": 1125000,
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "tags": [
      "phone-order"
    ],
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `drafts/invoice-sent` (post)

A draft order's invoice was sent, with its payment link (it works until the draft is completed).

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `draft` | [Draft](#draft) |  |
| `invoiceUrl` (optional) | string length ≤ 500 | personal |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "draft": {
    "id": "674a1f2e9b1c4d0012a3a601",
    "number": 12,
    "status": "invoice_sent",
    "currency": "PKR",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false
      }
    ],
    "subtotal": 1150000,
    "discountTotal": 50000,
    "shippingTotal": 25000,
    "total": 1125000,
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "tags": [
      "phone-order"
    ],
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "invoiceUrl": "https://demo.shintro.site/invoices/Qk3x9VbN2pL7sT4wY8zR1cF6hJ0mA5dE"
}
```

</details>

#### `drafts/invoice-paid` (post)

A draft order's invoice was paid: sent once the order's payment succeeds (a card or gateway settled, or the order marked paid for cash on delivery or a bank transfer), not when the order is placed.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `draft` | [Draft](#draft) |  |
| `order` | [Order](#order) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "draft": {
    "id": "674a1f2e9b1c4d0012a3a601",
    "number": 12,
    "status": "completed",
    "currency": "PKR",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false
      }
    ],
    "subtotal": 1150000,
    "discountTotal": 50000,
    "shippingTotal": 25000,
    "total": 1125000,
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "tags": [
      "phone-order"
    ],
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 50000,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1125000,
    "refundedTotal": 0,
    "financialStatus": "paid",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "app:stripe",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `drafts/created` (post)

A draft order was created (in the dashboard or by an app).

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `draft` | [Draft](#draft) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "draft": {
    "id": "674a1f2e9b1c4d0012a3a601",
    "number": 12,
    "status": "invoice_sent",
    "currency": "PKR",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false
      }
    ],
    "subtotal": 1150000,
    "discountTotal": 50000,
    "shippingTotal": 25000,
    "total": 1125000,
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "tags": [
      "phone-order"
    ],
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `drafts/updated` (post)

A draft order was changed (its lines, customer, address, discount, shipping or tags).

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `draft` | [Draft](#draft) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "draft": {
    "id": "674a1f2e9b1c4d0012a3a601",
    "number": 12,
    "status": "invoice_sent",
    "currency": "PKR",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false
      },
      {
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false
      }
    ],
    "subtotal": 1150000,
    "discountTotal": 50000,
    "shippingTotal": 25000,
    "total": 1125000,
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "tags": [
      "wholesale"
    ],
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

### Customers, companies, gift cards and subscriptions

#### `customers/create` (pre)

Before a customer is created: allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `customer` | [CustomerDraft](#customerdraft) |  |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "customer": {
    "email": "ayesha@example.com",
    "firstName": "Ayesha",
    "lastName": "Khan",
    "phone": "+923001234567",
    "addresses": [
      {
        "name": "Ayesha Khan",
        "address1": "House 14, Street 7, Block 5",
        "address2": "Clifton",
        "city": "Karachi",
        "province": "Sindh",
        "zip": "75600",
        "country": "PK",
        "phone": "+923001234567"
      }
    ],
    "note": "Prefers WhatsApp.",
    "acceptsMarketing": true,
    "tags": [
      "vip"
    ]
  }
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `customers/create` (post)

A customer was created.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `customer` | [Customer](#customer) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "customer": {
    "id": "674a1f2e9b1c4d0012a3e001",
    "email": "ayesha@example.com",
    "firstName": "Ayesha",
    "lastName": "Khan",
    "phone": "+923001234567",
    "addresses": [
      {
        "name": "Ayesha Khan",
        "address1": "House 14, Street 7, Block 5",
        "address2": "Clifton",
        "city": "Karachi",
        "province": "Sindh",
        "zip": "75600",
        "country": "PK",
        "phone": "+923001234567"
      }
    ],
    "note": "Prefers WhatsApp.",
    "acceptsMarketing": true,
    "tags": [
      "vip"
    ],
    "ordersCount": 3,
    "totalSpent": 3640000,
    "storeCredit": 0,
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `customers/account-enabled` (post)

A customer signed in to their account on the store for the first time.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `customer` | [Customer](#customer) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "customer": {
    "id": "674a1f2e9b1c4d0012a3e001",
    "email": "ayesha@example.com",
    "firstName": "Ayesha",
    "lastName": "Khan",
    "phone": "+923001234567",
    "addresses": [
      {
        "name": "Ayesha Khan",
        "address1": "House 14, Street 7, Block 5",
        "address2": "Clifton",
        "city": "Karachi",
        "province": "Sindh",
        "zip": "75600",
        "country": "PK",
        "phone": "+923001234567"
      }
    ],
    "note": "Prefers WhatsApp.",
    "acceptsMarketing": true,
    "tags": [
      "vip"
    ],
    "ordersCount": 3,
    "totalSpent": 3640000,
    "storeCredit": 0,
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `customers/update` (pre)

Before a customer is saved (as they will be saved): allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `customer` | [Customer](#customer) |  |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "customer": {
    "id": "674a1f2e9b1c4d0012a3e001",
    "email": "ayesha@example.com",
    "firstName": "Ayesha",
    "lastName": "Khan",
    "phone": "+923001234567",
    "addresses": [
      {
        "name": "Ayesha Khan",
        "address1": "House 14, Street 7, Block 5",
        "address2": "Clifton",
        "city": "Karachi",
        "province": "Sindh",
        "zip": "75600",
        "country": "PK",
        "phone": "+923001234567"
      }
    ],
    "note": "Prefers WhatsApp.",
    "acceptsMarketing": true,
    "tags": [
      "vip"
    ],
    "ordersCount": 3,
    "totalSpent": 3640000,
    "storeCredit": 0,
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `customers/update` (post)

A customer was saved. `changes`: the fields that changed (names only) and the tags added and removed.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `customer` | [Customer](#customer) |  |
| `changes` (optional) | object |  |
| `changes.fields` | list of string length ≤ 60 (≤ 100 items) | store |
| `changes.tags.added` | list of string length ≤ 255 (≤ 250 items) | order |
| `changes.tags.removed` | list of string length ≤ 255 (≤ 250 items) | order |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "customer": {
    "id": "674a1f2e9b1c4d0012a3e001",
    "email": "ayesha@example.com",
    "firstName": "Ayesha",
    "lastName": "Khan",
    "phone": "+923001234567",
    "addresses": [
      {
        "name": "Ayesha Khan",
        "address1": "House 14, Street 7, Block 5",
        "address2": "Clifton",
        "city": "Karachi",
        "province": "Sindh",
        "zip": "75600",
        "country": "PK",
        "phone": "+923001234567"
      }
    ],
    "note": "Prefers WhatsApp.",
    "acceptsMarketing": true,
    "tags": [
      "vip"
    ],
    "ordersCount": 3,
    "totalSpent": 3640000,
    "storeCredit": 0,
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `customers/delete` (pre)

Before a customer is deleted: allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `customer.id` | id | order |
| `customer.email` | email length ≤ 254 | personal |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "customer": {
    "id": "674a1f2e9b1c4d0012a3e001",
    "email": "ayesha@example.com"
  }
}
```

A sample answer:

```json
{
  "action": "block",
  "message": "This customer has an open warranty claim."
}
```

</details>

#### `customers/delete` (post)

A customer was deleted.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `customer.id` | id | order |
| `customer.email` | email length ≤ 254 | personal |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "customer": {
    "id": "674a1f2e9b1c4d0012a3e001",
    "email": "ayesha@example.com"
  }
}
```

</details>

#### `companies/create` (pre)

Before a company (B2B) is created: allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `company` | [CompanyDraft](#companydraft) |  |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "company": {
    "name": "Karachi Linen Co.",
    "externalId": "ERP-2231",
    "contacts": [
      "buyer@karachilinen.example"
    ],
    "mainContact": "buyer@karachilinen.example",
    "locations": [
      {
        "id": "674a1f2e9b1c4d0012a3a402",
        "name": "Head office",
        "shippingAddress": {
          "name": "Receiving desk",
          "address1": "House 14, Street 7, Block 5",
          "address2": "Clifton",
          "city": "Karachi",
          "province": "Sindh",
          "zip": "75600",
          "country": "PK",
          "phone": "+923001234567"
        },
        "billingAddress": {
          "name": "Accounts",
          "address1": "House 14, Street 7, Block 5",
          "address2": "Clifton",
          "city": "Karachi",
          "province": "Sindh",
          "zip": "75600",
          "country": "PK",
          "phone": "+923001234567"
        },
        "taxId": "1234567-8",
        "taxExempt": false,
        "paymentTerms": "net_30"
      }
    ],
    "tags": [
      "wholesale"
    ]
  }
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `companies/create` (post)

A company was created.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `company` | [Company](#company) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "company": {
    "id": "674a1f2e9b1c4d0012a3a401",
    "name": "Karachi Linen Co.",
    "externalId": "ERP-2231",
    "contacts": [
      "buyer@karachilinen.example"
    ],
    "mainContact": "buyer@karachilinen.example",
    "locations": [
      {
        "id": "674a1f2e9b1c4d0012a3a402",
        "name": "Head office",
        "shippingAddress": {
          "name": "Receiving desk",
          "address1": "House 14, Street 7, Block 5",
          "address2": "Clifton",
          "city": "Karachi",
          "province": "Sindh",
          "zip": "75600",
          "country": "PK",
          "phone": "+923001234567"
        },
        "billingAddress": {
          "name": "Accounts",
          "address1": "House 14, Street 7, Block 5",
          "address2": "Clifton",
          "city": "Karachi",
          "province": "Sindh",
          "zip": "75600",
          "country": "PK",
          "phone": "+923001234567"
        },
        "taxId": "1234567-8",
        "taxExempt": false,
        "paymentTerms": "net_30"
      }
    ],
    "tags": [
      "wholesale"
    ],
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `companies/update` (pre)

Before a company is saved: allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `company` | [Company](#company) |  |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "company": {
    "id": "674a1f2e9b1c4d0012a3a401",
    "name": "Karachi Linen Co.",
    "externalId": "ERP-2231",
    "contacts": [
      "buyer@karachilinen.example"
    ],
    "mainContact": "buyer@karachilinen.example",
    "locations": [
      {
        "id": "674a1f2e9b1c4d0012a3a402",
        "name": "Head office",
        "shippingAddress": {
          "name": "Receiving desk",
          "address1": "House 14, Street 7, Block 5",
          "address2": "Clifton",
          "city": "Karachi",
          "province": "Sindh",
          "zip": "75600",
          "country": "PK",
          "phone": "+923001234567"
        },
        "billingAddress": {
          "name": "Accounts",
          "address1": "House 14, Street 7, Block 5",
          "address2": "Clifton",
          "city": "Karachi",
          "province": "Sindh",
          "zip": "75600",
          "country": "PK",
          "phone": "+923001234567"
        },
        "taxId": "1234567-8",
        "taxExempt": false,
        "paymentTerms": "net_30"
      }
    ],
    "tags": [
      "wholesale"
    ],
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `companies/update` (post)

A company was saved.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `company` | [Company](#company) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "company": {
    "id": "674a1f2e9b1c4d0012a3a401",
    "name": "Karachi Linen Co.",
    "externalId": "ERP-2231",
    "contacts": [
      "buyer@karachilinen.example"
    ],
    "mainContact": "buyer@karachilinen.example",
    "locations": [
      {
        "id": "674a1f2e9b1c4d0012a3a402",
        "name": "Head office",
        "shippingAddress": {
          "name": "Receiving desk",
          "address1": "House 14, Street 7, Block 5",
          "address2": "Clifton",
          "city": "Karachi",
          "province": "Sindh",
          "zip": "75600",
          "country": "PK",
          "phone": "+923001234567"
        },
        "billingAddress": {
          "name": "Accounts",
          "address1": "House 14, Street 7, Block 5",
          "address2": "Clifton",
          "city": "Karachi",
          "province": "Sindh",
          "zip": "75600",
          "country": "PK",
          "phone": "+923001234567"
        },
        "taxId": "1234567-8",
        "taxExempt": false,
        "paymentTerms": "net_30"
      }
    ],
    "tags": [
      "wholesale"
    ],
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `companies/terms` (pre)

The B2B terms app sets the payment terms for a company's order.

| | |
|---|---|
| Kind | provider: the `b2b-terms` contract (one app per store) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 3,000 ms for the step, shared with checkout's other hooks (`HOOK_BUDGET_CHECKOUT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `company` | [Company](#company) |  |
| `location` | string length ≤ 24 | order |
| `amount` | money | order |
| `currency` | currency | order |

**Answer** (strict: unknown keys are refused):

```ts
{
  terms: "none" | "due_on_receipt" | "net_7" | "net_15" | "net_30" | "net_45" | "net_60" | "net_90";
  dueInDays?: integer 0–365;
}
```

<details><summary>Sample</summary>

```json
{
  "company": {
    "id": "674a1f2e9b1c4d0012a3a401",
    "name": "Karachi Linen Co.",
    "externalId": "ERP-2231",
    "contacts": [
      "buyer@karachilinen.example"
    ],
    "mainContact": "buyer@karachilinen.example",
    "locations": [
      {
        "id": "674a1f2e9b1c4d0012a3a402",
        "name": "Head office",
        "shippingAddress": {
          "name": "Receiving desk",
          "address1": "House 14, Street 7, Block 5",
          "address2": "Clifton",
          "city": "Karachi",
          "province": "Sindh",
          "zip": "75600",
          "country": "PK",
          "phone": "+923001234567"
        },
        "billingAddress": {
          "name": "Accounts",
          "address1": "House 14, Street 7, Block 5",
          "address2": "Clifton",
          "city": "Karachi",
          "province": "Sindh",
          "zip": "75600",
          "country": "PK",
          "phone": "+923001234567"
        },
        "taxId": "1234567-8",
        "taxExempt": false,
        "paymentTerms": "net_30"
      }
    ],
    "tags": [
      "wholesale"
    ],
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "location": "674a1f2e9b1c4d0012a3a402",
  "amount": 9800000,
  "currency": "PKR"
}
```

A sample answer:

```json
{
  "terms": "net_30"
}
```

</details>

#### `companies/credit-check` (pre)

The B2B terms app checks a company's credit before it buys on terms.

| | |
|---|---|
| Kind | provider: the `b2b-terms` contract (one app per store) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 3,000 ms for the step, shared with checkout's other hooks (`HOOK_BUDGET_CHECKOUT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `company` | [Company](#company) |  |
| `location` | string length ≤ 24 | order |
| `amount` | money | order |
| `currency` | currency | order |

**Answer** (strict: unknown keys are refused):

```ts
| { approved: true; remaining?: money }
| {
  approved: false;
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "company": {
    "id": "674a1f2e9b1c4d0012a3a401",
    "name": "Karachi Linen Co.",
    "externalId": "ERP-2231",
    "contacts": [
      "buyer@karachilinen.example"
    ],
    "mainContact": "buyer@karachilinen.example",
    "locations": [
      {
        "id": "674a1f2e9b1c4d0012a3a402",
        "name": "Head office",
        "shippingAddress": {
          "name": "Receiving desk",
          "address1": "House 14, Street 7, Block 5",
          "address2": "Clifton",
          "city": "Karachi",
          "province": "Sindh",
          "zip": "75600",
          "country": "PK",
          "phone": "+923001234567"
        },
        "billingAddress": {
          "name": "Accounts",
          "address1": "House 14, Street 7, Block 5",
          "address2": "Clifton",
          "city": "Karachi",
          "province": "Sindh",
          "zip": "75600",
          "country": "PK",
          "phone": "+923001234567"
        },
        "taxId": "1234567-8",
        "taxExempt": false,
        "paymentTerms": "net_30"
      }
    ],
    "tags": [
      "wholesale"
    ],
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "location": "674a1f2e9b1c4d0012a3a402",
  "amount": 9800000,
  "currency": "PKR"
}
```

A sample answer:

```json
{
  "approved": true,
  "remaining": 15200000
}
```

</details>

#### `gift-cards/issue` (pre)

The gift card app issues a card (bought in an order, or made by staff). Shintro shows its code once.

| | |
|---|---|
| Kind | provider: the `gift-cards` contract (one app per store) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |
| Business limits | A new card's `balance` is the amount issued. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `amount` | money | order |
| `currency` | currency | order |
| `order` (optional) | object |  |
| `order.id` | id | order |
| `order.number` | integer | order |
| `recipient` (optional) | object |  |
| `recipient.email` | email length ≤ 254 | personal |
| `recipient.name` (optional) | string length ≤ 100 | personal |
| `recipient.message` (optional) | string length ≤ 500 | personal |
| `expiresAt` (optional) | date-time | order |
| `idempotencyKey` | string length 16–100 | order |

**Answer** (strict: unknown keys are refused):

```ts
{
  id: string length 1–200;
  code: string /^[A-Za-z0-9-]{8,40}$/;
  last4: string /^[A-Za-z0-9]{4}$/;
  balance: money;
}
```

<details><summary>Sample</summary>

```json
{
  "amount": 500000,
  "currency": "PKR",
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042
  },
  "recipient": {
    "email": "sara@example.com",
    "name": "Sara",
    "message": "Happy birthday!"
  },
  "expiresAt": "2027-11-21T00:00:00Z",
  "idempotencyKey": "674a1f2e9b1c4d0012a3d001-giftcard-0"
}
```

A sample answer:

```json
{
  "id": "gc_8Hq2TzLm",
  "code": "GIFT-4F7K-9QX2",
  "last4": "9QX2",
  "balance": 500000
}
```

</details>

#### `gift-cards/check` (pre)

The gift card app looks up a code a shopper typed (its balance, whether it can be spent).

| | |
|---|---|
| Kind | provider: the `gift-cards` contract (one app per store) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 3,000 ms for the step, shared with checkout's other hooks (`HOOK_BUDGET_CHECKOUT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `code` | string length 4–40 | order |
| `currency` | currency | order |

**Answer** (strict: unknown keys are refused):

```ts
| {
  valid: true;
  id: string length 1–200;
  last4: string /^[A-Za-z0-9]{4}$/;
  balance: money;
  currency: currency;
  expiresAt?: date-time;
}
| {
  valid: false;
  message: string length 1–200 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "code": "GIFT-4F7K-9QX2",
  "currency": "PKR"
}
```

A sample answer:

```json
{
  "valid": true,
  "id": "gc_8Hq2TzLm",
  "last4": "9QX2",
  "balance": 500000,
  "currency": "PKR",
  "expiresAt": "2027-11-21T00:00:00Z"
}
```

</details>

#### `gift-cards/redeem` (pre)

The gift card app takes an amount off a card for an order.

| | |
|---|---|
| Kind | provider: the `gift-cards` contract (one app per store) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 3,000 ms for the step, shared with checkout's other hooks (`HOOK_BUDGET_CHECKOUT_MS`) |
| Batched | no |
| Business limits | `amount` is at most the amount asked for. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `id` | string length ≤ 200 | order |
| `amount` | money | order |
| `currency` | currency | order |
| `order.id` | id | order |
| `order.number` | integer | order |
| `idempotencyKey` | string length 16–100 | order |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "redeemed"; amount: money; balance: money }
| {
  status: "failed";
  message: string length 1–200 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "id": "gc_8Hq2TzLm",
  "amount": 500000,
  "currency": "PKR",
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042
  },
  "idempotencyKey": "674a1f2e9b1c4d0012a3d001-redeem-gc_8Hq2TzLm"
}
```

A sample answer:

```json
{
  "status": "redeemed",
  "amount": 500000,
  "balance": 0
}
```

</details>

#### `gift-cards/issued` (post)

A gift card was issued.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `giftCard` | [GiftCard](#giftcard) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "giftCard": {
    "id": "gc_8Hq2TzLm",
    "last4": "9QX2",
    "initialValue": 500000,
    "balance": 500000,
    "currency": "PKR",
    "customerEmail": "sara@example.com",
    "expiresAt": "2027-11-21T00:00:00Z"
  }
}
```

</details>

#### `gift-cards/redeemed` (post)

A gift card paid part or all of an order.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `giftCard` | [GiftCard](#giftcard) |  |
| `amount` | money | order |
| `order` | [Order](#order) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "giftCard": {
    "id": "gc_8Hq2TzLm",
    "last4": "9QX2",
    "initialValue": 500000,
    "balance": 0,
    "currency": "PKR",
    "customerEmail": "sara@example.com",
    "expiresAt": "2027-11-21T00:00:00Z"
  },
  "amount": 500000,
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "paid",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "app:stripe",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `subscriptions/create` (pre)

Before a subscription contract is created: allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `subscription` | [Subscription](#subscription) |  |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "subscription": {
    "id": "674a1f2e9b1c4d0012a3a501",
    "status": "active",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "currency": "PKR",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Coffee beans, 1 kg",
        "quantity": 1,
        "price": 350000
      }
    ],
    "interval": {
      "unit": "month",
      "count": 1
    },
    "discount": {
      "type": "percentage",
      "value": 10
    },
    "minCycles": 3,
    "cycle": 2,
    "nextBillingAt": "2026-12-21T09:30:00Z",
    "paymentApp": "stripe",
    "deliveryAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `subscriptions/create` (post)

A subscription contract was created.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `subscription` | [Subscription](#subscription) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "subscription": {
    "id": "674a1f2e9b1c4d0012a3a501",
    "status": "active",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "currency": "PKR",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Coffee beans, 1 kg",
        "quantity": 1,
        "price": 350000
      }
    ],
    "interval": {
      "unit": "month",
      "count": 1
    },
    "discount": {
      "type": "percentage",
      "value": 10
    },
    "minCycles": 3,
    "cycle": 2,
    "nextBillingAt": "2026-12-21T09:30:00Z",
    "paymentApp": "stripe",
    "deliveryAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `subscriptions/renew` (pre)

Before a subscription contract is renewed: allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `subscription` | [Subscription](#subscription) |  |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "subscription": {
    "id": "674a1f2e9b1c4d0012a3a501",
    "status": "active",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "currency": "PKR",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Coffee beans, 1 kg",
        "quantity": 1,
        "price": 350000
      }
    ],
    "interval": {
      "unit": "month",
      "count": 1
    },
    "discount": {
      "type": "percentage",
      "value": 10
    },
    "minCycles": 3,
    "cycle": 2,
    "nextBillingAt": "2026-12-21T09:30:00Z",
    "paymentApp": "stripe",
    "deliveryAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `subscriptions/renew` (post)

A subscription contract was renewed.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `subscription` | [Subscription](#subscription) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "subscription": {
    "id": "674a1f2e9b1c4d0012a3a501",
    "status": "active",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "currency": "PKR",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Coffee beans, 1 kg",
        "quantity": 1,
        "price": 350000
      }
    ],
    "interval": {
      "unit": "month",
      "count": 1
    },
    "discount": {
      "type": "percentage",
      "value": 10
    },
    "minCycles": 3,
    "cycle": 2,
    "nextBillingAt": "2026-12-21T09:30:00Z",
    "paymentApp": "stripe",
    "deliveryAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `subscriptions/pause` (pre)

Before a subscription contract is paused: allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `subscription` | [Subscription](#subscription) |  |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "subscription": {
    "id": "674a1f2e9b1c4d0012a3a501",
    "status": "active",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "currency": "PKR",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Coffee beans, 1 kg",
        "quantity": 1,
        "price": 350000
      }
    ],
    "interval": {
      "unit": "month",
      "count": 1
    },
    "discount": {
      "type": "percentage",
      "value": 10
    },
    "minCycles": 3,
    "cycle": 2,
    "nextBillingAt": "2026-12-21T09:30:00Z",
    "paymentApp": "stripe",
    "deliveryAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

A sample answer:

```json
{
  "action": "block",
  "message": "This plan can be paused after 3 deliveries."
}
```

</details>

#### `subscriptions/pause` (post)

A subscription contract was paused.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `subscription` | [Subscription](#subscription) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "subscription": {
    "id": "674a1f2e9b1c4d0012a3a501",
    "status": "paused",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "currency": "PKR",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Coffee beans, 1 kg",
        "quantity": 1,
        "price": 350000
      }
    ],
    "interval": {
      "unit": "month",
      "count": 1
    },
    "discount": {
      "type": "percentage",
      "value": 10
    },
    "minCycles": 3,
    "cycle": 2,
    "nextBillingAt": "2026-12-21T09:30:00Z",
    "paymentApp": "stripe",
    "deliveryAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `subscriptions/cancel` (pre)

Before a subscription contract is cancelled: allow or block.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10) |
| Merge | `any-blocks` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `subscription` | [Subscription](#subscription) |  |

**Answer** (strict: unknown keys are refused):

```ts
| { action: "allow" }
| {
  action: "block";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "subscription": {
    "id": "674a1f2e9b1c4d0012a3a501",
    "status": "active",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "currency": "PKR",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Coffee beans, 1 kg",
        "quantity": 1,
        "price": 350000
      }
    ],
    "interval": {
      "unit": "month",
      "count": 1
    },
    "discount": {
      "type": "percentage",
      "value": 10
    },
    "minCycles": 3,
    "cycle": 2,
    "nextBillingAt": "2026-12-21T09:30:00Z",
    "paymentApp": "stripe",
    "deliveryAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

A sample answer:

```json
{
  "action": "allow"
}
```

</details>

#### `subscriptions/cancel` (post)

A subscription contract was cancelled.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `subscription` | [Subscription](#subscription) |  |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "subscription": {
    "id": "674a1f2e9b1c4d0012a3a501",
    "status": "cancelled",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "currency": "PKR",
    "lines": [
      {
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Coffee beans, 1 kg",
        "quantity": 1,
        "price": 350000
      }
    ],
    "interval": {
      "unit": "month",
      "count": 1
    },
    "discount": {
      "type": "percentage",
      "value": 10
    },
    "minCycles": 3,
    "cycle": 2,
    "nextBillingAt": "2026-12-21T09:30:00Z",
    "paymentApp": "stripe",
    "deliveryAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "createdAt": "2026-11-02T14:05:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

### Store-level providers, lifecycle and privacy

#### `blogs/created` (post)

A blog was created.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `blog.id` | id | store |
| `blog.title` | string length ≤ 255 | store |
| `blog.handle` | string length ≤ 100 | store |
| `blog.createdAt` | date-time | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "blog": {
    "id": "674a1f2e9b1c4d0012a3ad01",
    "title": "Journal",
    "handle": "journal",
    "createdAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `articles/created` (post)

A blog post was created (a draft, or published).

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `article.id` | id | store |
| `article.blogId` | id | store |
| `article.title` | string length ≤ 255 | store |
| `article.handle` | string length ≤ 100 | store |
| `article.excerpt` | string length ≤ 2,000 | store |
| `article.author` (optional) | string length ≤ 120 | store |
| `article.tags` | list of string length ≤ 50 (≤ 50 items) | store |
| `article.status` | "draft" \| "published" | store |
| `article.publishedAt` (optional) | date-time | store |
| `article.createdAt` | date-time | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "article": {
    "id": "674a1f2e9b1c4d0012a3ae01",
    "blogId": "674a1f2e9b1c4d0012a3ad01",
    "title": "How we dye our lawn",
    "handle": "how-we-dye-our-lawn",
    "excerpt": "From the first wash to the last colour fix.",
    "author": "Ayesha",
    "tags": [
      "process"
    ],
    "status": "published",
    "publishedAt": "2026-11-21T09:30:00Z",
    "createdAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `exchange-rates/fetch` (pre)

The rates app gives today's exchange rates from the store's currency.

| | |
|---|---|
| Kind | provider: the `rates` contract (one app per store) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |
| Business limits | A rate for every currency asked for (other than `base`). |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `base` | currency | store |
| `currencies` | list of currency (1–200 items) | store |

**Answer** (strict: unknown keys are refused):

```ts
{ rates: { [currency]: number > 0, ≤ 1,000,000,000 } }
```

<details><summary>Sample</summary>

```json
{
  "base": "PKR",
  "currencies": [
    "USD",
    "AED",
    "GBP"
  ]
}
```

A sample answer:

```json
{
  "rates": {
    "USD": 0.0036,
    "AED": 0.0132,
    "GBP": 0.0028
  }
}
```

</details>

#### `messages/send` (pre)

The channel's messages app sends a store message (an order confirmation, a sign-in code …).

| | |
|---|---|
| Kind | provider: the `messages` contract (one app per channel) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `channel` | "email" \| "sms" \| "whatsapp" | order |
| `kind` | string length ≤ 60 | order |
| `language` | language | order |
| `to.email` (optional) | email length ≤ 254 | personal |
| `to.phone` (optional) | string length ≤ 30 | personal |
| `to.name` (optional) | string length ≤ 120 | personal |
| `subject` (optional) | string length ≤ 300 | personal |
| `text` | string length ≤ 20,000 | personal |
| `html` (optional) | string length ≤ 200,000 | personal |
| `orderId` (optional) | id | order |

**Answer** (strict: unknown keys are refused):

```ts
| { status: "sent" | "queued"; id?: string length ≤ 200 }
| {
  status: "failed";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "channel": "whatsapp",
  "kind": "order-confirmation",
  "language": "en",
  "to": {
    "phone": "+923001234567",
    "name": "Ayesha Khan"
  },
  "text": "Hi Ayesha, thanks for your order #1042 (Rs 13,820). Reply YES to confirm.",
  "orderId": "674a1f2e9b1c4d0012a3d001"
}
```

A sample answer:

```json
{
  "status": "sent",
  "id": "wamid.HBgMOTIzMDAxMjM0NTY3FQIAERg"
}
```

</details>

#### `messages/sent` (post)

A store message was sent.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `channel` | "email" \| "sms" \| "whatsapp" | order |
| `kind` | string length ≤ 60 | order |
| `messageId` (optional) | string length ≤ 200 | order |
| `orderId` (optional) | id | order |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "channel": "whatsapp",
  "kind": "order-confirmation",
  "messageId": "wamid.HBgMOTIzMDAxMjM0NTY3FQIAERg",
  "orderId": "674a1f2e9b1c4d0012a3d001"
}
```

</details>

#### `search/query` (pre)

The search app answers a storefront search with product ids, best first.

| | |
|---|---|
| Kind | provider: the `search` contract (one app per store) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means Shintro's built-in takes over |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |
| Business limits | At most `limit` products. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `query` | string length ≤ 500 | order |
| `language` | language | store |
| `currency` | currency | store |
| `market` (optional) | market id | store |
| `filters` (optional) | { [string length ≤ 60]: string length ≤ 200 } | order |
| `limit` | integer 1–100 | store |
| `page` | integer 1–1,000 | store |

**Answer** (strict: unknown keys are refused):

```ts
{
  products: list of id (≤ 100 items);
  total: integer ≥ 0;
  suggestions?: list of string length 1–100 (plain text: no markup or control characters) (≤ 10 items);
}
```

<details><summary>Sample</summary>

```json
{
  "query": "lawn kurta",
  "language": "en",
  "currency": "PKR",
  "market": "pk",
  "filters": {
    "color": "sand"
  },
  "limit": 24,
  "page": 1
}
```

A sample answer:

```json
{
  "products": [
    "674a1f2e9b1c4d0012a3b001"
  ],
  "total": 1,
  "suggestions": [
    "lawn kurta set"
  ]
}
```

</details>

#### `translations/translate` (pre)

The translation app translates store texts.

| | |
|---|---|
| Kind | provider: the `translation` contract (one app per store) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means the step is refused |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |
| Business limits | Only the keys asked for. |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `from` | language | store |
| `to` | language | store |
| `texts` | list (1–100 items) |  |
| `texts.key` | string length ≤ 200 | store |
| `texts.text` | string length ≤ 50,000 | store |
| `texts.format` | "plain" \| "markdown" \| "html" | store |

**Answer** (strict: unknown keys are refused):

```ts
{ texts: { key: string length ≤ 200; text: string length ≤ 100,000 }[] (≤ 100 items) }
```

<details><summary>Sample</summary>

```json
{
  "from": "en",
  "to": "ar",
  "texts": [
    {
      "key": "product.674a1f2e9b1c4d0012a3b001.title",
      "text": "Lawn kurta",
      "format": "plain"
    },
    {
      "key": "product.674a1f2e9b1c4d0012a3b001.description",
      "text": "Breathable cotton lawn, cut loose for summer.",
      "format": "markdown"
    }
  ]
}
```

A sample answer:

```json
{
  "texts": [
    {
      "key": "product.674a1f2e9b1c4d0012a3b001.title",
      "text": "كرتة من قماش اللون"
    },
    {
      "key": "product.674a1f2e9b1c4d0012a3b001.description",
      "text": "قطن لون خفيف يسمح بمرور الهواء، بقصّة واسعة للصيف."
    }
  ]
}
```

</details>

#### `e-invoices/issue` (pre)

The market's e-invoicing app issues the order's legal invoice (retried through the queue when it fails).

| | |
|---|---|
| Kind | provider: the `e-invoicing` contract (one app per market) |
| Merge | `one-app` |
| Critical | yes: a failure, a late answer or an invalid one means the queue retries it |
| Time | slow: 15,000 ms per call (`HOOK_SLOW_CALL_TIMEOUT_MS`), 20,000 ms for the step (`HOOK_BUDGET_SLOW_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `order` | [Order](#order) |  |
| `market` | market id | store |
| `seller.name` | string length ≤ 200 | store |
| `seller.taxId` (optional) | string length ≤ 50 | store |
| `idempotencyKey` | string length 16–100 | order |

**Answer** (strict: unknown keys are refused):

```ts
| {
  status: "issued";
  number: string length 1–100;
  url?: string /^https:\/\/[^\s/?#]+[^\s]*$/ length ≤ 2,000;
  qr?: string length ≤ 2,000;
}
| { status: "pending" }
| {
  status: "failed";
  message: string length 1–300 (plain text: no markup or control characters);
}
```

<details><summary>Sample</summary>

```json
{
  "order": {
    "id": "674a1f2e9b1c4d0012a3d001",
    "number": 1042,
    "currency": "PKR",
    "market": "pk",
    "language": "en",
    "lines": [
      {
        "index": 0,
        "productId": "674a1f2e9b1c4d0012a3b001",
        "variantId": "674a1f2e9b1c4d0012a3c001",
        "title": "Lawn kurta",
        "variantTitle": "M / Sand",
        "sku": "LK-M-SND",
        "quantity": 2,
        "price": 450000,
        "total": 900000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      },
      {
        "index": 1,
        "productId": "674a1f2e9b1c4d0012a3b002",
        "variantId": "674a1f2e9b1c4d0012a3c002",
        "title": "Leather wallet",
        "variantTitle": "Brown",
        "sku": "LW-BRN",
        "quantity": 1,
        "price": 250000,
        "total": 250000,
        "requiresShipping": true,
        "giftCard": false,
        "tracked": true
      }
    ],
    "subtotal": 1150000,
    "shippingTotal": 25000,
    "discountTotal": 0,
    "taxTotal": 207000,
    "taxIncluded": false,
    "dutyTotal": 0,
    "total": 1382000,
    "refundedTotal": 0,
    "financialStatus": "paid",
    "fulfillmentStatus": "unfulfilled",
    "paymentMethod": "app:stripe",
    "codAmount": 1382000,
    "shippingMethod": "TCS Overnight",
    "carrier": "app:shintro-tcs",
    "shippingOptions": {
      "slot": "evening"
    },
    "parcel": {
      "weight": 1200,
      "length": 30,
      "width": 20,
      "height": 10
    },
    "delivery": "shipping",
    "salesChannel": "online-store",
    "locationId": "674a1f2e9b1c4d0012a3a202",
    "deliveryEstimate": {
      "from": "2026-11-18",
      "to": "2026-11-20",
      "source": "courier"
    },
    "tags": [],
    "discountCodes": [],
    "email": "ayesha@example.com",
    "customer": {
      "id": "674a1f2e9b1c4d0012a3e001",
      "email": "ayesha@example.com",
      "firstName": "Ayesha",
      "lastName": "Khan",
      "phone": "+923001234567",
      "tags": [
        "vip"
      ],
      "ordersCount": 3,
      "acceptsMarketing": true,
      "taxExempt": false
    },
    "shippingAddress": {
      "name": "Ayesha Khan",
      "address1": "House 14, Street 7, Block 5",
      "address2": "Clifton",
      "city": "Karachi",
      "province": "Sindh",
      "zip": "75600",
      "country": "PK",
      "phone": "+923001234567"
    },
    "note": "Please call before delivery.",
    "checkoutFields": {
      "gift-wrap.message": "Happy birthday, Sara!"
    },
    "consent": {
      "analytics": true,
      "marketing": true
    },
    "attribution": {
      "visitorId": "v_6f2c1a9b4d",
      "landing": "https://shop.example.com/products/linen-shirt",
      "referrer": "https://www.facebook.com/",
      "clickIds": {
        "fbclid": "IwAR2xQ7"
      },
      "utm": {
        "utm_source": "facebook",
        "utm_campaign": "spring"
      },
      "cookies": {
        "meta-ads": {
          "_fbp": "fb.1.1767225600000.123456789"
        }
      }
    },
    "stage": "new",
    "createdAt": "2026-11-21T09:30:00Z",
    "updatedAt": "2026-11-21T09:30:00Z"
  },
  "market": "pk",
  "seller": {
    "name": "Example Studio",
    "taxId": "1234567-8"
  },
  "idempotencyKey": "einvoice:674a1f2e9b1c4d0012a3d001:invoice"
}
```

A sample answer:

```json
{
  "status": "issued",
  "number": "INV-2026-001042",
  "url": "https://einvoice.authority.example/INV-2026-001042",
  "qr": "INV-2026-001042|1234567-8|13820.00|2026-11-21"
}
```

</details>

#### `e-invoices/issued` (post)

An order's e-invoice was issued.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `orderId` | id | order |
| `number` | string length ≤ 100 | order |
| `url` (optional) | string length ≤ 2,000 | order |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "orderId": "674a1f2e9b1c4d0012a3d001",
  "number": "INV-2026-001042",
  "url": "https://einvoice.authority.example/INV-2026-001042"
}
```

</details>

#### `billing/sponsorship` (pre)

An app with a sponsored plan discount says whether the store qualifies, as its Shintro plan's renewal is issued. Only that app is asked; no answer, an error or a late one is no discount for that renewal.

| | |
|---|---|
| Kind | broadcast: every subscribed app answers (at most `HOOK_MAX_APPS_PER_HOOK`, 10; one app per store) |
| Merge | `one-app` |
| Critical | yes by default: a failure, a late answer or an invalid one rejects the step. The webhook's `critical: false` makes the step go on without the app instead |
| Time | 2,000 ms per call (`HOOK_CALL_TIMEOUT_MS`), 2,000 ms for the step (`HOOK_BUDGET_DEFAULT_MS`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `renewal.plan` | string length ≤ 40 | store |
| `renewal.interval` | "month" \| "year" | store |
| `renewal.startsAt` | date-time | store |

**Answer** (strict: unknown keys are refused):

```ts
{ eligible: boolean }
```

<details><summary>Sample</summary>

```json
{
  "renewal": {
    "plan": "basic",
    "interval": "month",
    "startsAt": "2026-12-22T10:00:00.000Z"
  }
}
```

A sample answer:

```json
{
  "eligible": true
}
```

</details>

#### `billing/invoice-updated` (post)

An invoice your app sent the store (`POST /billing/invoices`) was paid, declined or expired. Only your app hears about it, and only about its own.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `invoice.id` | id | store |
| `invoice.key` | string length ≤ 80 | store |
| `invoice.reference` (optional) | string length ≤ 200 | store |
| `invoice.description` | string length ≤ 200 | store |
| `invoice.status` | "paid" \| "declined" \| "expired" | store |
| `invoice.asked.amount` | money | store |
| `invoice.asked.currency` | currency | store |
| `invoice.currency` | currency | store |
| `invoice.subtotal` | money | store |
| `invoice.tax` | money | store |
| `invoice.total` | money | store |
| `invoice.number` (optional) | string length ≤ 60 | store |
| `invoice.paidAt` (optional) | date-time | store |
| `invoice.expiresAt` | date-time | store |
| `invoice.createdAt` | date-time | store |
| `invoice.test` | boolean | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "invoice": {
    "id": "66f0c1a2b3c4d5e6f7a8b9d1",
    "key": "goods-po-1042",
    "reference": "66f0c1a2b3c4d5e6f7a8b9c9",
    "description": "24 × Travel mug for PO-1042",
    "status": "paid",
    "asked": {
      "amount": 9600,
      "currency": "USD"
    },
    "currency": "PKR",
    "subtotal": 2688000,
    "tax": 0,
    "total": 2688000,
    "number": "INV-PK-2026-000042",
    "paidAt": "2026-11-21T09:30:00Z",
    "expiresAt": "2026-11-27T10:00:00.000Z",
    "createdAt": "2026-11-21T09:30:00Z",
    "test": false
  }
}
```

</details>

#### `shintro-invoices/paid` (post)

One of the store's Shintro invoices was paid: its plan, any app (an app's own invoices too) or a theme.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `invoice.id` | id | store |
| `invoice.number` | string length ≤ 60 | store |
| `invoice.kind` | "invoice" \| "creditNote" | store |
| `invoice.purpose` | "start" \| "renewal" \| "upgrade" \| "refund" \| "app" \| "theme" | store |
| `invoice.of` (optional) | id | store |
| `invoice.app` (optional) | string length ≤ 80 | store |
| `invoice.theme` (optional) | string length ≤ 80 | store |
| `invoice.lines` | list (≤ 100 items) |  |
| `invoice.lines.kind` | string length ≤ 20 | store |
| `invoice.lines.description` | string length ≤ 500 | store |
| `invoice.lines.amount` | integer | store |
| `invoice.currency` | currency | store |
| `invoice.subtotal` | money | store |
| `invoice.tax` | money | store |
| `invoice.total` | money | store |
| `invoice.taxInfo` (optional) | object |  |
| `invoice.taxInfo.name` | string length ≤ 80 | store |
| `invoice.taxInfo.rateBps` | integer | store |
| `invoice.taxInfo.inclusive` | boolean | store |
| `invoice.taxInfo.taxId` (optional) | string length ≤ 80 | store |
| `invoice.seller` (optional) | object |  |
| `invoice.seller.name` | string length ≤ 300 | store |
| `invoice.seller.taxId` (optional) | string length ≤ 80 | store |
| `invoice.buyer` (optional) | object |  |
| `invoice.buyer.name` | string length ≤ 300 | personal |
| `invoice.buyer.taxId` (optional) | string length ≤ 80 | personal |
| `invoice.paidAt` | date-time | store |
| `invoice.createdAt` | date-time | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "invoice": {
    "id": "66f0c1a2b3c4d5e6f7a8b9d2",
    "number": "INV-PK-2026-000043",
    "kind": "invoice",
    "purpose": "renewal",
    "lines": [
      {
        "kind": "plan",
        "description": "Basic plan, monthly",
        "amount": 500000
      }
    ],
    "currency": "PKR",
    "subtotal": 500000,
    "tax": 80000,
    "total": 580000,
    "taxInfo": {
      "name": "Sales tax",
      "rateBps": 1600,
      "inclusive": false
    },
    "seller": {
      "name": "Shintro"
    },
    "buyer": {
      "name": "Demo Store"
    },
    "paidAt": "2026-11-21T09:30:00Z",
    "createdAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `shintro-invoices/credited` (post)

A credit note was issued against one of the store's Shintro invoices (`of`): a refund or a correction.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `invoice.id` | id | store |
| `invoice.number` | string length ≤ 60 | store |
| `invoice.kind` | "invoice" \| "creditNote" | store |
| `invoice.purpose` | "start" \| "renewal" \| "upgrade" \| "refund" \| "app" \| "theme" | store |
| `invoice.of` (optional) | id | store |
| `invoice.app` (optional) | string length ≤ 80 | store |
| `invoice.theme` (optional) | string length ≤ 80 | store |
| `invoice.lines` | list (≤ 100 items) |  |
| `invoice.lines.kind` | string length ≤ 20 | store |
| `invoice.lines.description` | string length ≤ 500 | store |
| `invoice.lines.amount` | integer | store |
| `invoice.currency` | currency | store |
| `invoice.subtotal` | money | store |
| `invoice.tax` | money | store |
| `invoice.total` | money | store |
| `invoice.taxInfo` (optional) | object |  |
| `invoice.taxInfo.name` | string length ≤ 80 | store |
| `invoice.taxInfo.rateBps` | integer | store |
| `invoice.taxInfo.inclusive` | boolean | store |
| `invoice.taxInfo.taxId` (optional) | string length ≤ 80 | store |
| `invoice.seller` (optional) | object |  |
| `invoice.seller.name` | string length ≤ 300 | store |
| `invoice.seller.taxId` (optional) | string length ≤ 80 | store |
| `invoice.buyer` (optional) | object |  |
| `invoice.buyer.name` | string length ≤ 300 | personal |
| `invoice.buyer.taxId` (optional) | string length ≤ 80 | personal |
| `invoice.paidAt` | date-time | store |
| `invoice.createdAt` | date-time | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "invoice": {
    "id": "66f0c1a2b3c4d5e6f7a8b9d3",
    "number": "CN-PK-2026-000004",
    "kind": "creditNote",
    "purpose": "refund",
    "of": "66f0c1a2b3c4d5e6f7a8b9d2",
    "lines": [
      {
        "kind": "refund",
        "description": "Refund of INV-PK-2026-000043",
        "amount": 500000
      }
    ],
    "currency": "PKR",
    "subtotal": 500000,
    "tax": 80000,
    "total": 580000,
    "taxInfo": {
      "name": "Sales tax",
      "rateBps": 1600,
      "inclusive": false
    },
    "seller": {
      "name": "Shintro"
    },
    "buyer": {
      "name": "Demo Store"
    },
    "paidAt": "2026-11-21T09:30:00Z",
    "createdAt": "2026-11-21T09:30:00Z"
  }
}
```

</details>

#### `app/installed` (post)

The app was installed on the store.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |
| Mandatory | yes: every app lists it as a post webhook; it carries its whole payload (no `fields`) |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `install.id` | id | store |
| `install.version` | string length ≤ 40 | store |
| `install.test` | boolean | store |
| `install.scopes` | list of string length ≤ 40 (≤ 60 items) | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "install": {
    "id": "674a1f2e9b1c4d0012a3a801",
    "version": "1.2.0",
    "test": true,
    "scopes": [
      "read_orders",
      "write_orders"
    ]
  }
}
```

</details>

#### `app/updated` (post)

The store moved to another version of the app, or switched one of its optional scopes off or on.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |
| Mandatory | yes: every app lists it as a post webhook; it carries its whole payload (no `fields`) |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `install.id` | id | store |
| `install.version` | string length ≤ 40 | store |
| `install.test` | boolean | store |
| `install.scopes` | list of string length ≤ 40 (≤ 60 items) | store |
| `from` | string length ≤ 40 | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "install": {
    "id": "674a1f2e9b1c4d0012a3a801",
    "version": "1.2.0",
    "test": true,
    "scopes": [
      "read_orders",
      "write_orders"
    ]
  },
  "from": "1.1.0"
}
```

</details>

#### `app/disabled` (post)

The app was turned off: its hooks, blocks and pixels stopped. The merchant turned it off, or Shintro did because the store ran more apps than its plan allows.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |
| Mandatory | yes: every app lists it as a post webhook; it carries its whole payload (no `fields`) |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `install.id` | id | store |
| `install.version` | string length ≤ 40 | store |
| `install.test` | boolean | store |
| `install.scopes` | list of string length ≤ 40 (≤ 60 items) | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "install": {
    "id": "674a1f2e9b1c4d0012a3a801",
    "version": "1.2.0",
    "test": true,
    "scopes": [
      "read_orders",
      "write_orders"
    ]
  }
}
```

</details>

#### `app/enabled` (post)

The app was turned on again: by the merchant, or by Shintro once the store's apps fit its plan.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |
| Mandatory | yes: every app lists it as a post webhook; it carries its whole payload (no `fields`) |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `install.id` | id | store |
| `install.version` | string length ≤ 40 | store |
| `install.test` | boolean | store |
| `install.scopes` | list of string length ≤ 40 (≤ 60 items) | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "install": {
    "id": "674a1f2e9b1c4d0012a3a801",
    "version": "1.2.0",
    "test": true,
    "scopes": [
      "read_orders",
      "write_orders"
    ]
  }
}
```

</details>

#### `app/uninstalled` (post)

The app was uninstalled: its access is revoked and its data in Shintro deleted.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |
| Mandatory | yes: every app lists it as a post webhook; it carries its whole payload (no `fields`) |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `install.id` | id | store |
| `install.version` | string length ≤ 40 | store |
| `install.test` | boolean | store |
| `install.scopes` | list of string length ≤ 40 (≤ 60 items) | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "install": {
    "id": "674a1f2e9b1c4d0012a3a801",
    "version": "1.2.0",
    "test": true,
    "scopes": [
      "read_orders",
      "write_orders"
    ]
  }
}
```

</details>

#### `privacy/customer-export` (post)

A customer asked for their data: send the merchant what the app holds about them.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |
| Mandatory | yes: every app lists it as a post webhook; it carries its whole payload (no `fields`) |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `request.id` | id | order |
| `request.at` | date-time | order |
| `customer.id` | id | order |
| `customer.email` | email length ≤ 254 | personal |
| `customer.phone` (optional) | string length ≤ 30 | personal |
| `orders` | list of id (≤ 10,000 items) | order |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "request": {
    "id": "674a1f2e9b1c4d0012a3a901",
    "at": "2026-11-21T09:30:00Z"
  },
  "customer": {
    "id": "674a1f2e9b1c4d0012a3e001",
    "email": "ayesha@example.com",
    "phone": "+923001234567"
  },
  "orders": [
    "674a1f2e9b1c4d0012a3d001"
  ]
}
```

</details>

#### `privacy/customer-erase` (post)

A customer asked to be erased: delete what the app holds about them.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |
| Mandatory | yes: every app lists it as a post webhook; it carries its whole payload (no `fields`) |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `request.id` | id | order |
| `request.at` | date-time | order |
| `customer.id` | id | order |
| `customer.email` | email length ≤ 254 | personal |
| `customer.phone` (optional) | string length ≤ 30 | personal |
| `orders` | list of id (≤ 10,000 items) | order |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "request": {
    "id": "674a1f2e9b1c4d0012a3a901",
    "at": "2026-11-21T09:30:00Z"
  },
  "customer": {
    "id": "674a1f2e9b1c4d0012a3e001",
    "email": "ayesha@example.com",
    "phone": "+923001234567"
  },
  "orders": [
    "674a1f2e9b1c4d0012a3d001"
  ]
}
```

</details>

#### `privacy/store-erase` (post)

The store uninstalled the app (or closed): delete everything the app holds for it.

| | |
|---|---|
| Kind | broadcast: every subscribed app is told |
| Critical | no: it's sent after the change commits |
| Time | queued in the change's transaction, sent after it commits: 5,000 ms per try, retried after 1, 2, 5, 10, 30, 60, 120 minutes (`HOOK_RETRY_SCHEDULE`) |
| Batched | no |
| Mandatory | yes: every app lists it as a post webhook; it carries its whole payload (no `fields`) |

**Input** (the envelope's `data`):

| Field | Type | Data |
|---|---|---|
| `request.id` | id | order |
| `request.at` | date-time | order |
| `store.id` | id | store |

**Answer:** none. Any 2xx acknowledges it.

<details><summary>Sample</summary>

```json
{
  "request": {
    "id": "674a1f2e9b1c4d0012a3a901",
    "at": "2026-11-21T09:30:00Z"
  },
  "store": {
    "id": "674a1f2e9b1c4d0012a30001"
  }
}
```

</details>
<!-- /generated:hooks -->

### Shared shapes

Records many hooks share. A field inside one is asked for by its full path (`order.lines.price`,
`cart.shippingAddress.country`).

<!-- generated:shapes -->
#### Order

| Field | Type | Data |
|---|---|---|
| `id` | id | order |
| `number` | integer ≥ 1 | order |
| `currency` | currency | order |
| `market` (optional) | market id | order |
| `language` (optional) | language | order |
| `lines` | list (≤ 250 items) |  |
| `lines.index` | integer ≥ 0 | order |
| `lines.productId` (optional) | id | order |
| `lines.variantId` | string length ≤ 64 | order |
| `lines.title` | string length ≤ 255 | order |
| `lines.variantTitle` (optional) | string length ≤ 255 | order |
| `lines.sku` (optional) | string length ≤ 100 | order |
| `lines.quantity` | integer ≥ 1 | order |
| `lines.price` | money | order |
| `lines.total` | money | order |
| `lines.requiresShipping` | boolean | order |
| `lines.giftCard` | boolean | order |
| `lines.tracked` | boolean | order |
| `subtotal` | money | order |
| `shippingTotal` | money | order |
| `discountTotal` | money | order |
| `taxTotal` | money | order |
| `taxIncluded` | boolean | order |
| `dutyTotal` | money | order |
| `total` | money | order |
| `refundedTotal` | money | order |
| `paidAmount` (optional) | money | order |
| `financialStatus` | "pending" \| "paid" \| "refunded" \| "partially_refunded" \| "voided" | order |
| `fulfillmentStatus` | "unfulfilled" \| "fulfilled" | order |
| `paymentMethod` | string length ≤ 60 | order |
| `codAmount` (optional) | money | order |
| `shippingMethod` | string length ≤ 100 | order |
| `carrier` (optional) | string length ≤ 60 | order |
| `shippingOptions` (optional) | { [string length ≤ 40]: string length ≤ 200 } | order |
| `parcel` (optional) | object |  |
| `parcel.weight` | number ≥ 0 | order |
| `parcel.length` (optional) | number ≥ 0 | order |
| `parcel.width` (optional) | number ≥ 0 | order |
| `parcel.height` (optional) | number ≥ 0 | order |
| `delivery` | "shipping" \| "local" \| "pickup" | order |
| `salesChannel` (optional) | "online-store" \| "buy-button" \| "headless" \| "draft" | order |
| `locationId` (optional) | id | order |
| `company` (optional) | object |  |
| `company.id` | id | order |
| `company.name` | string length ≤ 200 | order |
| `company.locationId` | string length ≤ 24 | order |
| `company.locationName` | string length ≤ 100 | order |
| `company.taxId` (optional) | string length ≤ 50 | order |
| `paymentTerms` (optional) | "none" \| "due_on_receipt" \| "net_7" \| "net_15" \| "net_30" \| "net_45" \| "net_60" \| "net_90" | order |
| `dueAt` (optional) | date-time | order |
| `risk` (optional) | object |  |
| `risk.level` | "low" \| "medium" \| "high" | order |
| `risk.recommendation` | "accept" \| "review" \| "cancel" | order |
| `risk.message` (optional) | string length ≤ 500 | order |
| `deliveryEstimate` (optional) | object |  |
| `deliveryEstimate.from` | string | order |
| `deliveryEstimate.to` | string | order |
| `deliveryEstimate.source` (optional) | "rate" \| "courier" \| "default" \| "staff" | order |
| `tags` | list of string length ≤ 60 (≤ 50 items) | order |
| `discountCodes` | list of string length ≤ 40 (≤ 20 items) | order |
| `email` | email length ≤ 254 | personal |
| `customer` (optional) | [CustomerRef](#customerref) |  |
| `shippingAddress` (optional) | [Address](#address) |  |
| `note` (optional) | string length ≤ 2,000 | personal |
| `checkoutFields` (optional) | { [string length ≤ 81]: string length ≤ 1,000 } | order |
| `consent` (optional) | object |  |
| `consent.analytics` | boolean | order |
| `consent.marketing` | boolean | order |
| `attribution` (optional) | object |  |
| `attribution.visitorId` (optional) | string length ≤ 64 | personal |
| `attribution.landing` (optional) | string length ≤ 2,000 | personal |
| `attribution.referrer` (optional) | string length ≤ 2,000 | personal |
| `attribution.clickIds` (optional) | { [string length ≤ 20]: string length ≤ 500 } | personal |
| `attribution.utm` (optional) | { [string length ≤ 20]: string length ≤ 200 } | personal |
| `attribution.cookies` (optional) | { [string length ≤ 40]: { [string length ≤ 64]: string length ≤ 500 } } | personal |
| `cancelledAt` (optional) | date-time | order |
| `cancelReason` (optional) | string length ≤ 500 | order |
| `stage` | "new" \| "preparing" \| "fulfilled" \| "delivered" \| "returned" \| "cancelled" | order |
| `partial` (optional) | boolean | order |
| `confirmation` (optional) | object |  |
| `confirmation.state` | "unconfirmed" \| "confirmed" | order |
| `confirmation.method` (optional) | string length ≤ 64 | order |
| `confirmation.at` (optional) | date-time | order |
| `returns` (optional) | list (≤ 50 items) |  |
| `returns.id` | id | order |
| `returns.lines` | list (≤ 250 items) |  |
| `returns.lines.index` | integer ≥ 0 | order |
| `returns.lines.quantity` | integer ≥ 1 | order |
| `returns.lines.restocked` | boolean | order |
| `returns.lines.reason` (optional) | "damaged" \| "lost" \| "kept" \| "discarded" \| "refused" \| "other" | order |
| `returns.at` | date-time | order |
| `createdAt` | date-time | order |
| `updatedAt` | date-time | order |

#### Cart

| Field | Type | Data |
|---|---|---|
| `id` | id | order |
| `currency` | currency | order |
| `market` (optional) | market id | order |
| `language` (optional) | language | order |
| `lines` | list (≤ 250 items) |  |
| `lines.id` | string length ≤ 64 | order |
| `lines.productId` (optional) | id | order |
| `lines.variantId` | string length ≤ 64 | order |
| `lines.title` | string length ≤ 255 | order |
| `lines.variantTitle` (optional) | string length ≤ 255 | order |
| `lines.sku` (optional) | string length ≤ 100 | order |
| `lines.quantity` | integer 1–999 | order |
| `lines.price` | money | order |
| `lines.total` | money | order |
| `lines.requiresShipping` | boolean | order |
| `lines.giftCard` | boolean | order |
| `lines.properties` (optional) | { [string length ≤ 40]: string length ≤ 500 } | order |
| `subtotal` | money | order |
| `note` (optional) | string length ≤ 2,000 | personal |
| `email` (optional) | email length ≤ 254 | personal |
| `shippingAddress` (optional) | [Address](#address) |  |
| `customer` (optional) | [CustomerRef](#customerref) |  |
| `discountCodes` | list of string length ≤ 40 (≤ 20 items) | order |
| `shippingRate` (optional) | object |  |
| `shippingRate.id` | string length ≤ 100 | order |
| `shippingRate.name` | string length ≤ 100 | order |
| `shippingRate.price` | money | order |
| `shippingRate.carrier` (optional) | string length ≤ 40 | order |

#### Address

| Field | Type | Data |
|---|---|---|
| `name` | string length ≤ 120 | personal |
| `company` (optional) | string length ≤ 120 | personal |
| `address1` | string length ≤ 200 | personal |
| `address2` (optional) | string length ≤ 200 | personal |
| `city` | string length ≤ 120 | personal |
| `province` (optional) | string length ≤ 120 | order |
| `zip` (optional) | string length ≤ 20 | personal |
| `country` | country | order |
| `phone` (optional) | string length ≤ 30 | personal |

#### CustomerRef

| Field | Type | Data |
|---|---|---|
| `id` | id | order |
| `email` | email length ≤ 254 | personal |
| `firstName` (optional) | string length ≤ 100 | personal |
| `lastName` (optional) | string length ≤ 100 | personal |
| `phone` (optional) | string length ≤ 30 | personal |
| `tags` | list of string length ≤ 255 (≤ 250 items) | order |
| `ordersCount` | integer ≥ 0 | order |
| `acceptsMarketing` | boolean | order |
| `taxExempt` | boolean | order |

#### Product

| Field | Type | Data |
|---|---|---|
| `id` | id | store |
| `title` | string length ≤ 255 | store |
| `handle` | string length ≤ 100 | store |
| `description` | string length ≤ 50,000 | store |
| `status` | "active" \| "draft" \| "archived" | store |
| `vendor` (optional) | string length ≤ 255 | store |
| `productType` (optional) | string length ≤ 255 | store |
| `category` (optional) | string length ≤ 80 | store |
| `tags` | list of string length ≤ 255 (≤ 250 items) | store |
| `media` | list (≤ 50 items) |  |
| `media.url` | string length ≤ 2,000 | store |
| `media.alt` (optional) | string length ≤ 512 | store |
| `options` | list (≤ 3 items) |  |
| `options.name` | string length ≤ 60 | store |
| `options.values` | list of string length ≤ 100 (≤ 100 items) | store |
| `variants` | list (≤ 100 items) |  |
| `variants.id` (optional) | string length ≤ 64 | store |
| `variants.options` | list of string length ≤ 100 (≤ 3 items) | store |
| `variants.price` | money | store |
| `variants.compareAtPrice` (optional) | money | store |
| `variants.cost` (optional) | money | store |
| `variants.marketPrices` (optional) | list (≤ 50 items) |  |
| `variants.marketPrices.market` | string length ≤ 40 | store |
| `variants.marketPrices.currency` | string length = 3 | store |
| `variants.marketPrices.price` | money | store |
| `variants.marketPrices.compareAtPrice` (optional) | money | store |
| `variants.marketPrices.cost` (optional) | money | store |
| `variants.sku` (optional) | string length ≤ 100 | store |
| `variants.barcode` (optional) | string length ≤ 60 | store |
| `variants.weight` (optional) | number 0–10,000,000 | store |
| `variants.requiresShipping` | boolean | store |
| `variants.tracked` | boolean | store |
| `variants.quantity` | stock | store |
| `variants.oversell` | boolean | store |
| `seo` (optional) | object |  |
| `seo.title` (optional) | string length ≤ 70 | store |
| `seo.description` (optional) | string length ≤ 320 | store |
| `giftCard` | boolean | store |
| `markets` (optional) | list of string length ≤ 40 (≤ 50 items) | store |
| `createdAt` | date-time | store |
| `updatedAt` | date-time | store |

#### ProductDraft

| Field | Type | Data |
|---|---|---|
| `title` | string length ≤ 255 | store |
| `handle` | string length ≤ 100 | store |
| `description` | string length ≤ 50,000 | store |
| `status` | "active" \| "draft" \| "archived" | store |
| `vendor` (optional) | string length ≤ 255 | store |
| `productType` (optional) | string length ≤ 255 | store |
| `category` (optional) | string length ≤ 80 | store |
| `tags` | list of string length ≤ 255 (≤ 250 items) | store |
| `media` | list (≤ 50 items) |  |
| `media.url` | string length ≤ 2,000 | store |
| `media.alt` (optional) | string length ≤ 512 | store |
| `options` | list (≤ 3 items) |  |
| `options.name` | string length ≤ 60 | store |
| `options.values` | list of string length ≤ 100 (≤ 100 items) | store |
| `variants` | list (≤ 100 items) |  |
| `variants.id` (optional) | string length ≤ 64 | store |
| `variants.options` | list of string length ≤ 100 (≤ 3 items) | store |
| `variants.price` | money | store |
| `variants.compareAtPrice` (optional) | money | store |
| `variants.cost` (optional) | money | store |
| `variants.marketPrices` (optional) | list (≤ 50 items) |  |
| `variants.marketPrices.market` | string length ≤ 40 | store |
| `variants.marketPrices.currency` | string length = 3 | store |
| `variants.marketPrices.price` | money | store |
| `variants.marketPrices.compareAtPrice` (optional) | money | store |
| `variants.marketPrices.cost` (optional) | money | store |
| `variants.sku` (optional) | string length ≤ 100 | store |
| `variants.barcode` (optional) | string length ≤ 60 | store |
| `variants.weight` (optional) | number 0–10,000,000 | store |
| `variants.requiresShipping` | boolean | store |
| `variants.tracked` | boolean | store |
| `variants.quantity` | stock | store |
| `variants.oversell` | boolean | store |
| `seo` (optional) | object |  |
| `seo.title` (optional) | string length ≤ 70 | store |
| `seo.description` (optional) | string length ≤ 320 | store |
| `giftCard` | boolean | store |
| `markets` (optional) | list of string length ≤ 40 (≤ 50 items) | store |

#### Collection

| Field | Type | Data |
|---|---|---|
| `id` | id | store |
| `title` | string length ≤ 255 | store |
| `handle` | string length ≤ 100 | store |
| `description` | string length ≤ 20,000 | store |
| `kind` | "manual" \| "smart" | store |
| `status` | "active" \| "draft" | store |
| `productIds` | list of id (≤ 5,000 items) | store |
| `createdAt` | date-time | store |
| `updatedAt` | date-time | store |

#### Customer

| Field | Type | Data |
|---|---|---|
| `id` | id | order |
| `email` | email length ≤ 254 | personal |
| `firstName` (optional) | string length ≤ 100 | personal |
| `lastName` (optional) | string length ≤ 100 | personal |
| `phone` (optional) | string length ≤ 30 | personal |
| `addresses` | list (≤ 20 items) |  |
| `addresses` | [Address](#address) |  |
| `note` (optional) | string length ≤ 5,000 | personal |
| `acceptsMarketing` | boolean | order |
| `acceptsSmsMarketing` (optional) | boolean | order |
| `tags` | list of string length ≤ 255 (≤ 250 items) | order |
| `marketingConsent` (optional) | object |  |
| `marketingConsent.source` | string length ≤ 60 | order |
| `marketingConsent.at` | date-time | order |
| `marketingConsent.subscribed` (optional) | boolean | order |
| `smsConsent` (optional) | object |  |
| `smsConsent.source` | string length ≤ 60 | order |
| `smsConsent.at` | date-time | order |
| `smsConsent.subscribed` (optional) | boolean | order |
| `ordersCount` | integer ≥ 0 | order |
| `totalSpent` | money | order |
| `storeCredit` | money | order |
| `createdAt` | date-time | order |
| `updatedAt` | date-time | order |

#### CustomerDraft

| Field | Type | Data |
|---|---|---|
| `email` | email length ≤ 254 | personal |
| `firstName` (optional) | string length ≤ 100 | personal |
| `lastName` (optional) | string length ≤ 100 | personal |
| `phone` (optional) | string length ≤ 30 | personal |
| `addresses` | list (≤ 20 items) |  |
| `addresses` | [Address](#address) |  |
| `note` (optional) | string length ≤ 5,000 | personal |
| `acceptsMarketing` | boolean | order |
| `acceptsSmsMarketing` (optional) | boolean | order |
| `tags` | list of string length ≤ 255 (≤ 250 items) | order |

#### Company

| Field | Type | Data |
|---|---|---|
| `id` | id | order |
| `name` | string length ≤ 200 | order |
| `externalId` (optional) | string length ≤ 60 | order |
| `contacts` | list of email length ≤ 254 (≤ 100 items) | personal |
| `mainContact` (optional) | email length ≤ 254 | personal |
| `locations` | list (≤ 50 items) |  |
| `locations.id` | string length ≤ 24 | order |
| `locations.name` | string length ≤ 100 | order |
| `locations.shippingAddress` (optional) | [Address](#address) |  |
| `locations.billingAddress` (optional) | [Address](#address) |  |
| `locations.taxId` (optional) | string length ≤ 50 | order |
| `locations.taxExempt` | boolean | order |
| `locations.paymentTerms` | "none" \| "due_on_receipt" \| "net_7" \| "net_15" \| "net_30" \| "net_45" \| "net_60" \| "net_90" | order |
| `tags` | list of string length ≤ 50 (≤ 50 items) | order |
| `createdAt` | date-time | order |
| `updatedAt` | date-time | order |

#### CompanyDraft

| Field | Type | Data |
|---|---|---|
| `name` | string length ≤ 200 | order |
| `externalId` (optional) | string length ≤ 60 | order |
| `contacts` | list of email length ≤ 254 (≤ 100 items) | personal |
| `mainContact` (optional) | email length ≤ 254 | personal |
| `locations` | list (≤ 50 items) |  |
| `locations.id` | string length ≤ 24 | order |
| `locations.name` | string length ≤ 100 | order |
| `locations.shippingAddress` (optional) | [Address](#address) |  |
| `locations.billingAddress` (optional) | [Address](#address) |  |
| `locations.taxId` (optional) | string length ≤ 50 | order |
| `locations.taxExempt` | boolean | order |
| `locations.paymentTerms` | "none" \| "due_on_receipt" \| "net_7" \| "net_15" \| "net_30" \| "net_45" \| "net_60" \| "net_90" | order |
| `tags` | list of string length ≤ 50 (≤ 50 items) | order |

#### PaymentSession

| Field | Type | Data |
|---|---|---|
| `id` | id | order |
| `orderId` | id | order |
| `orderNumber` | integer ≥ 1 | order |
| `amount` | money | order |
| `currency` | currency | order |
| `test` | boolean | order |
| `reference` (optional) | string length ≤ 200 | order |

#### Payer

| Field | Type | Data |
|---|---|---|
| `email` | email length ≤ 254 | personal |
| `name` (optional) | string length ≤ 120 | personal |
| `phone` (optional) | string length ≤ 30 | personal |
| `billingAddress` (optional) | [Address](#address) |  |

#### Location

| Field | Type | Data |
|---|---|---|
| `id` | id | store |
| `name` | string length ≤ 100 | store |
| `address.address1` | string length ≤ 200 | store |
| `address.address2` (optional) | string length ≤ 200 | store |
| `address.city` | string length ≤ 120 | store |
| `address.province` (optional) | string length ≤ 120 | store |
| `address.zip` (optional) | string length ≤ 20 | store |
| `address.country` | country | store |

#### Fulfillment

| Field | Type | Data |
|---|---|---|
| `id` | id | order |
| `lines` | list (≤ 250 items) |  |
| `lines.index` | integer ≥ 0 | order |
| `lines.quantity` | integer ≥ 1 | order |
| `carrier` (optional) | string length ≤ 100 | order |
| `trackingNumber` (optional) | string length ≤ 100 | order |
| `trackingUrl` (optional) | string length ≤ 500 | order |
| `status` | "pending" \| "in_transit" \| "delivered" \| "failed" | order |
| `location` (optional) | id | order |
| `createdAt` | date-time | order |

#### Refund

| Field | Type | Data |
|---|---|---|
| `amount` | money | order |
| `method` | "original" \| "gift_card" \| "store_credit" \| "manual" \| "not_collected" | order |
| `reason` (optional) | string length ≤ 500 | order |
| `restock` | boolean | order |
| `lines` | list (≤ 250 items) |  |
| `lines.index` | integer ≥ 0 | order |
| `lines.quantity` | integer ≥ 1 | order |

#### Draft

| Field | Type | Data |
|---|---|---|
| `id` | id | order |
| `number` | integer ≥ 0 | order |
| `status` | "open" \| "invoice_sent" \| "completed" | order |
| `currency` | currency | order |
| `lines` | list (≤ 250 items) |  |
| `lines.productId` (optional) | id | order |
| `lines.variantId` | string length ≤ 64 | order |
| `lines.title` | string length ≤ 255 | order |
| `lines.variantTitle` (optional) | string length ≤ 255 | order |
| `lines.sku` (optional) | string length ≤ 100 | order |
| `lines.quantity` | integer ≥ 1 | order |
| `lines.price` | money | order |
| `lines.total` | money | order |
| `lines.requiresShipping` | boolean | order |
| `lines.giftCard` | boolean | order |
| `subtotal` | money | order |
| `discountTotal` | money | order |
| `shippingTotal` | money | order |
| `total` | money | order |
| `email` (optional) | email length ≤ 254 | personal |
| `customer` (optional) | [CustomerRef](#customerref) |  |
| `shippingAddress` (optional) | [Address](#address) |  |
| `tags` | list of string length ≤ 60 (≤ 50 items) | order |
| `createdAt` | date-time | order |
| `updatedAt` | date-time | order |

#### GiftCard

| Field | Type | Data |
|---|---|---|
| `id` | string length ≤ 200 | order |
| `last4` | string length ≤ 4 | order |
| `initialValue` | money | order |
| `balance` | money | order |
| `currency` | currency | order |
| `customerEmail` (optional) | email length ≤ 254 | personal |
| `expiresAt` (optional) | date-time | order |

#### Subscription

| Field | Type | Data |
|---|---|---|
| `id` | id | order |
| `status` | "active" \| "paused" \| "cancelled" \| "failed" | order |
| `customer` | [CustomerRef](#customerref) |  |
| `currency` | currency | order |
| `lines` | list (1–50 items) |  |
| `lines.productId` | id | order |
| `lines.variantId` | string length ≤ 64 | order |
| `lines.title` | string length ≤ 255 | order |
| `lines.quantity` | integer 1–999 | order |
| `lines.price` | money | order |
| `interval.unit` | "day" \| "week" \| "month" | order |
| `interval.count` | integer 1–365 | order |
| `discount` (optional) | object |  |
| `discount.type` | "percentage" \| "fixed" | order |
| `discount.value` | integer ≥ 0 | order |
| `minCycles` (optional) | integer 1–100 | order |
| `cycle` | integer ≥ 1 | order |
| `nextBillingAt` (optional) | date-time | order |
| `paymentApp` (optional) | string length ≤ 60 | order |
| `deliveryAddress` (optional) | [Address](#address) |  |
| `createdAt` | date-time | order |
| `updatedAt` | date-time | order |
<!-- /generated:shapes -->

### Provider contracts

<!-- generated:contracts -->
| Module | Chosen per | Several at once | Required hooks | Optional groups (all or none) | Scopes | Must state | May state | Built-in | On failure | Category |
|---|---|---|---|---|---|---|---|---|---|---|
| `tax` | market | no | `tax/calculate` | — | — | — | — | Shintro's tax setup | Shintro's built-in takes over | tax |
| `payments` | store | yes | `payments/start`, `payments/confirm`, `payments/check`, `payments/refund` | [`payments/capture`, `payments/void`], [`payments/vault`, `payments/charge`, `payments/revoke`] | `write_payments` | `currencies` | `refunds`, `checkoutOrigins` | Cash on delivery and bank transfer | the step is refused | payments |
| `shipping` | store | yes | `shipping/rates` | [`shipping/book`], [`shipping/cancel`], [`shipping/cod-paid`], [`shipping/release`], [`shipping/book-transfer`, `shipping/cancel-transfer`], [`shipping/quote-transfer`] | — | — | — | Manual rates, tracking typed in | Shintro's built-in takes over | shipping |
| `fulfilment` | location | no | `fulfillments/request`, `fulfillments/cancel` | — | `write_fulfillments` | — | — | The merchant fulfils | Shintro's built-in takes over | fulfilment |
| `stock` | location | no | `inventory/levels` | — | — | — | — | Shintro's stock | Shintro's built-in takes over | inventory |
| `e-invoicing` | market | no | `e-invoices/issue` | — | — | — | — | none | the queue retries it | invoicing |
| `fraud` | store | no | `checkout/risk` | — | — | — | — | none | the step goes on without it | fraud |
| `address` | store | no |  | [`address/check`], [`address/suggest`, `address/place`] | — | — | — | The built-in form checks, and Shintro's address suggestions on plans that include them | Shintro's built-in takes over | shipping |
| `rates` | store | no | `exchange-rates/fetch` | — | — | — | — | Shintro's rates | Shintro's built-in takes over | payments |
| `messages` | channel | no | `messages/send` | — | — | `channels` | — | Shintro's email | Shintro's built-in takes over | messaging |
| `gift-cards` | store | no | `gift-cards/issue`, `gift-cards/check`, `gift-cards/redeem` | — | — | — | — | Shintro's gift cards | Shintro's built-in takes over | gift-cards |
| `b2b-terms` | store | no | `companies/terms`, `companies/credit-check` | — | — | — | — | Shintro's payment terms | Shintro's built-in takes over | b2b |
| `search` | store | no | `search/query` | — | `read_products` | — | — | Shintro's search | Shintro's built-in takes over | store-design |
| `translation` | store | no | `translations/translate` | — | — | — | — | none | the step is refused | translation |
| `confirmation` | store | yes | `orders/confirm-request` | — | `write_orders` | `via` | — | Staff confirm orders by hand | Shintro's built-in takes over | messaging |
| `supplier` | store | yes | `suppliers/order` | [`suppliers/quote`], [`suppliers/cancel`] | `write_inventory` | — | — | The merchant orders from their suppliers themselves | the step is refused | inventory |
<!-- /generated:contracts -->

### Scopes

Permissions, one per kind of data: reading it through the Admin API and being sent its events (the
Events column; a write scope includes its read twin's). A personal scope needs `listing.privacy`; a
money scope needs the owner (or Full access) to approve it. Provider contracts' hooks and the
lifecycle and privacy events need none. Within a scope, `reads` and each hook's `fields` say which
fields (see Fields).

<!-- generated:scopes -->
| Scope | Access | What it allows | Resources | Events it's sent | Personal | Money (owner approves) |
|---|---|---|---|---|---|---|
| `read_products` | read | See products, collections and media | `products`, `collections`, `media` | `products/*`, `collections/*` |  |  |
| `write_products` | write | Add, change and delete products, collections and media | `products`, `collections`, `media` | `products/*`, `collections/*` |  |  |
| `read_inventory` | read | See stock, locations, transfers and purchase orders | `inventory`, `locations`, `transfers`, `purchaseOrders` | `inventory/*`, `purchase-orders/*` |  |  |
| `write_inventory` | write | Adjust stock, and add transfers and purchase orders | `inventory`, `transfers`, `purchaseOrders` | `inventory/*`, `purchase-orders/*` |  |  |
| `read_orders` | read | See orders, draft orders, returns and refunds | `orders`, `drafts`, `returns`, `refunds` | `payments/*`, `orders/*`, `returns/*`, `refunds/*`, `drafts/*`, `e-invoices/*` | yes |  |
| `write_orders` | write | Change orders: notes, tags, timeline events, and an unfulfilled order's address and contact | `orders`, `returns` | `payments/*`, `orders/*`, `returns/*`, `refunds/*`, `drafts/*`, `e-invoices/*` | yes |  |
| `write_cancellations` | write | Cancel orders and put their stock back | `cancellations` | — | yes |  |
| `write_refunds` | write | Refund orders | `refunds` | — | yes | yes |
| `write_draft_orders` | write | Add and change draft orders, send their invoices and complete them | `drafts` | — | yes |  |
| `write_order_payments` | write | Mark unpaid orders as paid (money taken outside Shintro) | `orderPayments` | — |  | yes |
| `read_fulfillments` | read | See fulfilments and their tracking | `fulfillments` | `fulfillments/*` | yes |  |
| `write_fulfillments` | write | Fulfil orders and update tracking | `fulfillments` | `fulfillments/*` | yes |  |
| `write_payments` | write | Resolve and reject payment sessions for your orders | `paymentSessions` | — |  | yes |
| `read_checkouts` | read | See abandoned checkouts: the email, items and recovery link | `checkouts` | `carts/*`, `checkout/*`, `checkouts/*` | yes |  |
| `read_customers` | read | See customers and segments | `customers`, `segments` | `customers/*`, `messages/*` | yes |  |
| `write_customers` | write | Add, change and delete customers, and their store credit | `customers`, `segments`, `storeCredit` | `customers/*`, `messages/*` | yes | yes |
| `read_companies` | read | See companies (B2B) and their locations | `companies` | `companies/*` | yes |  |
| `write_companies` | write | Add and change companies (B2B) | `companies` | `companies/*` | yes |  |
| `read_discounts` | read | See discounts | `discounts` | `discounts/*` |  |  |
| `write_discounts` | write | Add, change and delete discounts | `discounts` | `discounts/*` |  |  |
| `read_gift_cards` | read | See gift cards and their balances | `giftCards` | `gift-cards/*` | yes |  |
| `write_gift_cards` | write | Issue, change and disable gift cards | `giftCards` | `gift-cards/*` | yes | yes |
| `read_subscriptions` | read | See subscription plans and contracts | `sellingPlans`, `subscriptions` | `subscriptions/*` | yes |  |
| `write_subscriptions` | write | Change subscription plans and contracts | `sellingPlans`, `subscriptions` | `subscriptions/*` | yes | yes |
| `read_content` | read | See pages, blogs, menus, content types and their entries | `pages`, `blogs`, `articles`, `menus`, `contentTypes`, `contentEntries` | `blogs/*`, `articles/*` |  |  |
| `write_content` | write | Add, change and delete pages, blogs, menus and content entries | `pages`, `blogs`, `articles`, `menus`, `contentEntries` | `blogs/*`, `articles/*` |  |  |
| `read_markets` | read | See markets, languages and currencies | `markets`, `localization` | — |  |  |
| `read_shipping` | read | See shipping zones, rates and packages | `shipping` | `shipping/*` |  |  |
| `write_app_invoices` | write | Send you invoices, paid from your Shintro balance once you approve them | `appInvoices` | — |  | yes |
| `read_shintro_invoices` | read | See all your Shintro invoices: your plan, apps and themes | `shintroInvoices` | `shintro-invoices/*` | yes |  |
| `read_translations` | read | See your store's translations | `translations` | — |  |  |
| `write_translations` | write | Change your store's translations | `translations` | — |  |  |
<!-- /generated:scopes -->

### Fields

What each resource's answers can hold (`reads`, see "Permissions: scopes and fields"). Every other
field of it is `store` or `order` data; the never-readable ones reach no app.

<!-- generated:fields -->
| Resource | Scope it needs | Personal fields | Never readable |
|---|---|---|---|
| `orders` | read access to `orders` | `email`, `shippingAddress.*`, `lines.recipient.email`, `lines.recipient.name`, `lines.recipient.message`, `lines.recipient.sendAt`, `attribution.*`, `delivery.instructions`, `fulfillment.labelUrl`, `eInvoice.url`, `eInvoice.qr`, `note`, `staffNote`, `checkoutFields`, `receipt.*`, `statusUrl` | `tenant`, `tokenHash`, `riskScore.*`, `discountsCounted`, `refunds.key`, `pendingRefunds.processing`, `pendingRefunds.retryUntil`, `pendingRefunds.retryBy`, `paymentReminded`, `attempt.*`, `bookingAt`, `bookingAttempt` |
| `customers` | read access to `customers` | `email`, `firstName`, `lastName`, `phone`, `addresses.*`, `marketingConsent.*`, `smsConsent.*`, `note` | `tenant`, `events.*`, `wishlist.*` |
| `drafts` | read access to `drafts` | `email`, `shippingAddress.*`, `note` | `tenant`, `invoiceTokenHash`, `createdBy` |
| `discounts` | read access to `discounts` | `customerEmails` | `tenant`, `usedBy`, `createdBy` |
| `giftCards` | read access to `giftCards` | `customerEmail`, `note`, `history.note` | `tenant`, `codeHash`, `createdBy` |
| `segments` | read access to `customers` | — | `tenant`, `createdBy` |
| `companies` | read access to `companies` | `contacts`, `mainContact`, `locations.shippingAddress.name`, `locations.shippingAddress.company`, `locations.shippingAddress.address1`, `locations.shippingAddress.address2`, `locations.shippingAddress.city`, `locations.shippingAddress.province`, `locations.shippingAddress.zip`, `locations.shippingAddress.country`, `locations.shippingAddress.phone`, `locations.billingAddress.name`, `locations.billingAddress.company`, `locations.billingAddress.address1`, `locations.billingAddress.address2`, `locations.billingAddress.city`, `locations.billingAddress.province`, `locations.billingAddress.zip`, `locations.billingAddress.country`, `locations.billingAddress.phone`, `note` | `tenant`, `createdBy` |
| `products` | read access to `products` | — | `tenant`, `translations`, `search.*`, `createdBy` |
| `inventory` | read access to `inventory` | — | — |
| `collections` | read access to `collections` | — | `tenant`, `translations`, `createdBy` |
| `media` | read access to `media` | — | `fileId`, `tenant`, `source`, `createdBy` |
| `locations` | read access to `locations` | — | `tenant`, `createdBy` |
| `purchaseOrders` | read access to `purchaseOrders` | — | `tenant`, `quote.for`, `orderingAt`, `createdBy` |
| `transfers` | read access to `transfers` | — | `tenant`, `bookingAt`, `createdBy` |
| `blogs` | read access to `blogs` | — | `tenant`, `translations`, `createdBy` |
| `articles` | read access to `articles` | — | `tenant`, `translations`, `createdBy` |
| `pages` | read access to `pages` | — | — |
| `redirects` | read access to `pages` | — | — |
| `shintroInvoices` | read access to `shintroInvoices` | `buyer.*` | — |
| `checkouts` | read access to `checkouts` | `email` | — |
<!-- /generated:fields -->

### app.json reference

<!-- generated:manifest -->
| Key | Type | Required | What it is |
|---|---|---|---|
| `handle` | string /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/ length 2–40 | yes | The app's id: unique across Shintro, never changes. Never another company's name or trademark, nor "shintro" ([app policy](app-policy.md) §1.2, §1.6, §1.7); a private app may have any. Internal apps live in `apps/<handle>/`; one named after a service starts with `shintro-`. |
| `name` | string length 1–60 (Write a t: key as t:<letters, digits, _ . ->) | yes | The app's name (a `t:` key, or plain text). |
| `version` | string length ≤ 40 (a semver version such as 1.0.0) | yes | Semver. Every upload is a new version, higher than every version before. |
| `developer` | object | yes | Who makes it. |
| `developer.name` | string length 1–100 | yes | Your name or company's. |
| `developer.email` | email length ≤ 254 | yes | Where Shintro and merchants reach you. |
| `developer.website` | string /^https:\/\/[^\s/?#]+\S*$/ length ≤ 500 |  | Your website. |
| `url` | string length ≤ 300 | yes | `https://<origin>` (an external app: an origin only, no path; port 443) or `shintro://<handle>` (an internal app). |
| `languages` | list of language (1–30 items) | yes | The app's languages; the first is the default, and every `t:` key must be in its `locales/<lang>.json`. |
| `listing` | object | yes | The App Store page. |
| `listing.tagline` | string length 1–120 (Write a t: key as t:<letters, digits, _ . ->) | yes | One line under the name. |
| `listing.description` | string length 1–5,000 (Write a t: key as t:<letters, digits, _ . ->) | yes | The App Store description (plain text). |
| `listing.categories` | list of ("payments" \| "shipping" \| "tax" \| "fulfilment" \| "inventory" \| "marketing" \| "reviews" \| "support" \| "messaging" \| "analytics" \| "b2b" \| "gift-cards" \| "translation" \| "fraud" \| "invoicing" \| "store-design") (1–3 items) | yes | 1 to 3 App Store categories: what the app does. |
| `listing.industries` | list of string length ≤ 12 (a product taxonomy category one or two levels deep, such as aa or aa-6 (docs: Industries)) (1–5 items) |  | Who it's for, when not every store: 1 to 5 product taxonomy categories one or two levels deep (`fb` Food & Beverages, `aa-6` Jewelry; see Listing). Leave it out for an app every store can use. |
| `listing.markets` | list of ("*" \| country) (1–250 items) | yes | ISO countries the app works in, or `["*"]` for everywhere (alone). A courier, a local gateway or a country's tax names only its countries. |
| `listing.screenshots` | list of string /^assets\// length ≤ 110 (Name a file in assets/) (≤ 10 items) |  | Images in `assets/` (`assets/store.en.webp`). |
| `listing.support` | string /^(https:\/\/\|mailto:)\S+$/ length ≤ 500 | yes | An https or mailto link for help. |
| `listing.privacy` | string /^https:\/\/[^\s/?#]+\S*$/ length ≤ 500 |  | Your privacy policy (https). Required when the app asks for a personal field or a personal scope. |
| `listing.terms` | string /^https:\/\/[^\s/?#]+\S*$/ length ≤ 500 |  | Your terms of service (https), if the app has its own. |
| `provides` | list of "tax" \| "payments" \| "shipping" \| "fulfilment" \| "stock" \| "e-invoicing" \| "fraud" \| "address" \| "rates" \| "messages" \| "gift-cards" \| "b2b-terms" \| "search" \| "translation" \| "confirmation" \| "supplier" or objects (≤ 14) |  | The provider contracts it implements: a module name, or an object with the module's options. |
| `provides[].module` | "tax" \| "payments" \| "shipping" \| "fulfilment" \| "stock" \| "e-invoicing" \| "fraud" \| "address" \| "rates" \| "messages" \| "gift-cards" \| "b2b-terms" \| "search" \| "translation" \| "confirmation" \| "supplier" | yes | The contract (see Provider contracts). |
| `provides[].currencies` | list of currency (1–200 items) |  | Payments: the currencies it takes (checkout offers it only for orders in them). |
| `provides[].label` | string length 1–40 |  | Payments: the name checkout shows on its card, the gateway's own ("Stripe"), when the app's name says more ("Stripe Payments by …", see the policy's own name rule). Default: the app's name. |
| `provides[].methods` | list of ("visa" \| "mastercard" \| "amex" \| "discover" \| "diners" \| "jcb" \| "unionpay" \| "maestro" \| "apple-pay" \| "google-pay" \| "samsung-pay" \| "paypal" \| "venmo" \| "klarna" \| "afterpay" \| "clearpay" \| "tabby" \| "tamara" \| "ideal" \| "bancontact" \| "sofort" \| "giropay" \| "blik" \| "przelewy24" \| "twint" \| "mobilepay" \| "swish" \| "vipps" \| "interac" \| "mada" \| "stc-pay" \| "knet" \| "benefit-pay" \| "meeza" \| "fawry" \| "easypaisa" \| "sadapay" \| "nayapay" \| "upi" \| "rupay" \| "netbanking" \| "paytm" \| "alipay" \| "wechat-pay") (1–20 items) |  | Payments: the ways to pay its checkout card shows, as Shintro's icon keys (see Payment apps), in order. |
| `provides[].via` | list of ("email" \| "sms" \| "whatsapp" \| "call" \| "other") (1–5 items) |  | Order confirmation: how it asks the shopper (`email`, `sms`, `whatsapp`, `call`, `other`; §12). |
| `provides[].channels` | list of ("email" \| "sms" \| "whatsapp") (1–3 items) |  | Messages: the channels it sends on. |
| `provides[].refunds` | "partial" \| "whole" \| "none" |  | Payments: `partial` (default), `whole` (only whole payments) or `none` (refunds happen in the gateway's portal). |
| `provides[].checkoutOrigins` | list of string length ≤ 300 (1–10 items) |  | Payments: the https origins it sends shoppers to pay on, besides its own url's. |
| `scopes` | list of ("read_products" \| "write_products" \| "read_inventory" \| "write_inventory" \| "read_orders" \| "write_orders" \| "write_cancellations" \| "write_refunds" \| "write_draft_orders" \| "write_order_payments" \| "read_fulfillments" \| "write_fulfillments" \| "write_payments" \| "read_checkouts" \| "read_customers" \| "write_customers" \| "read_companies" \| "write_companies" \| "read_discounts" \| "write_discounts" \| "read_gift_cards" \| "write_gift_cards" \| "read_subscriptions" \| "write_subscriptions" \| "read_content" \| "write_content" \| "read_markets" \| "read_shipping" \| "write_app_invoices" \| "read_shintro_invoices" \| "read_translations" \| "write_translations") (≤ 32 items) |  | The permissions it needs (see Scopes): one per kind of data, for reading it through the Admin API and for being sent its events. Within them, `reads` and each hook's `fields` say which fields. |
| `optionalScopes` | list of ("read_products" \| "write_products" \| "read_inventory" \| "write_inventory" \| "read_orders" \| "write_orders" \| "write_cancellations" \| "write_refunds" \| "write_draft_orders" \| "write_order_payments" \| "read_fulfillments" \| "write_fulfillments" \| "write_payments" \| "read_checkouts" \| "read_customers" \| "write_customers" \| "read_companies" \| "write_companies" \| "read_discounts" \| "write_discounts" \| "read_gift_cards" \| "write_gift_cards" \| "read_subscriptions" \| "write_subscriptions" \| "read_content" \| "write_content" \| "read_markets" \| "read_shipping" \| "write_app_invoices" \| "read_shintro_invoices" \| "read_translations" \| "write_translations") (≤ 32 items) |  | Admin API scopes it works without: they start ticked at install, except those that move money (the owner ticks each one they want), and the merchant can switch them off or on later (a call needing one that's off answers `403 scope`; `app/updated` and an internal app's `ctx.scopes` list the scopes it holds). Never also in `scopes`, never a provider contract's. |
| `webhooks` | list of objects (≤ 200) |  | The hooks it subscribes to. Every app lists all 8 lifecycle and privacy events as post webhooks. |
| `webhooks[].topic` | string /^[a-z0-9-]+\/[a-z0-9-]+$/ length ≤ 80 | yes | A catalogue topic, such as `orders/paid`. |
| `webhooks[].phase` | "pre" \| "post" | yes | `pre` (Shintro waits for the answer) or `post` (told after the change). |
| `webhooks[].path` | string /^\/(?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*(?:\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)*)?$/ length ≤ 200 |  | Where under `url` Shintro posts it (required for external apps; ignored for internal ones). |
| `webhooks[].critical` | boolean |  | Pre hooks: `false` makes the step go on without the app when it fails or is late. |
| `webhooks[].fields` | list of objects (≤ 300) |  | The fields it needs, by path; Shintro sends only what the merchant approved. Lifecycle and privacy events take none. |
| `webhooks[].fields[].path` | string /^(?:\*\|[A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z][A-Za-z0-9]*)*(?:\.\*)?)$/ length ≤ 200 | yes | A field path from the hook's input, dotted (`cart.lines.price`), or a part and everything under it (`cart.lines.*`, `*` for all): the app check writes out the fields it covers. |
| `webhooks[].fields[].required` | boolean | yes | Refusing a required field aborts the install; optional ones can be unticked (and are then absent). |
| `webhooks[].fields[].reason` | string length 1–500 (Write a t: key as t:<letters, digits, _ . ->) |  | Why the app needs it, shown on the consent screen. Required for personal fields. |
| `reads` | list of objects (≤ 200) |  | The store data it reads through the Admin API (see Fields): every answer is projected to the approved ones. Each needs a scope that reads its resource. |
| `reads[].path` | string /^[a-z][A-Za-z]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*(?:\.\*)?$/ length ≤ 200 | yes | `<resource>.*`, `<resource>.<part>.*` or `<resource>.<field>` (`orders.*`, `orders.shippingAddress.*`, `orders.email`), from the resource's field catalogue. |
| `reads[].required` | boolean | yes | Refusing a required read aborts the install; optional ones can be unticked (those fields are then absent). |
| `reads[].reason` | string length 1–500 (Write a t: key as t:<letters, digits, _ . ->) |  | Why the app needs it, shown on the consent screen. Required when it covers personal fields. |
| `channel` | object |  | A sales channel app: its item under Sales channels in the sidebar, and a switch on each product (see Sales channel apps). |
| `channel.name` | string length 1–40 (Write a t: key as t:<letters, digits, _ . ->) | yes | The channel's name in the sidebar and on products (Facebook & Instagram). |
| `channel.screen` | string /^\/(?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*(?:\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)*)?$/ length ≤ 200 | yes | The page its sidebar item opens: any path under the app. |
| `channel.icon` | string /^[a-z0-9-]+:[a-z0-9-]+$/ length ≤ 80 |  | Its sidebar item's icon, `<set>:<name>` (`tabler:brand-facebook`); without one, the app's logo. |
| `screens` | list of objects (≤ 20) |  | Pages listed under the app in the sidebar (see Screens, embeds and the bridge). |
| `screens[].path` | string /^\/(?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*(?:\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)*)?$/ length ≤ 200 | yes | Under the app's url (internal: `/apps/<handle><path>`). |
| `screens[].title` | string length 1–60 (Write a t: key as t:<letters, digits, _ . ->) | yes | The sidebar's title. |
| `screens[].icon` | string /^[a-z0-9-]+:[a-z0-9-]+$/ length ≤ 80 | yes | An icon as `<set>:<name>` (`tabler:star`). |
| `embeds` | object |  | Where it shows, by surface: its pages inside Shintro (see Screens, embeds and the bridge; several apps may fill one target) and its storefront widgets. |
| `embeds.dashboard` | list of objects (≤ 25) |  | Dashboard embeds: cards on record pages, menu items, bulk actions. |
| `embeds.dashboard[].target` | string length ≤ 40 (Not a dashboard target: use <record>.form.header, .form.footer, .sidebar or .menu (order, product, customer, collection, draft-order), or <list>.bulk (orders, products …)) | yes | `<record>.form.header`, `.form.footer`, `.sidebar` or `.menu` (order, product, customer, collection, draft-order), or `<list>.bulk` (orders, products, customers, collections, draft-orders). Once each. |
| `embeds.dashboard[].label` | string length 1–60 (Write a t: key as t:<letters, digits, _ . ->) |  | The menu item's or bulk action's text (required there); cards are titled with the app's name. |
| `embeds.dashboard[].screen` | string /^\/(?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*(?:\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)*)?$/ length ≤ 200 | yes | The page it opens: any path under the app (it needn't be in `screens`). |
| `embeds.checkout` | list of objects (≤ 6) |  | Checkout embeds: `payment.method`, `form.header` and `shipping.rate` are drawn; the others are validated, drawn in a later release. |
| `embeds.checkout[].target` | string length ≤ 40 (Not a checkout target: use form.header, form.footer, summary.footer, payment.method, shipping.rate, order-status) | yes | `form.header`, `form.footer`, `summary.footer`, `payment.method` (payment apps), `shipping.rate` (carrier apps) or `order-status`. Once each. |
| `embeds.checkout[].screen` | string /^\/(?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*(?:\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)*)?$/ length ≤ 200 | yes | The page it shows: any path under the app. |
| `embeds.editor` | list of objects (≤ 3) |  | Page editor embeds (validated, not drawn yet). |
| `embeds.editor[].target` | string length ≤ 40 (Not an editor target: use panel, action, block.action) | yes | `panel`, `action` or `block.action`. Once each. |
| `embeds.editor[].label` | string length 1–60 (Write a t: key as t:<letters, digits, _ . ->) | yes | The tab's, menu item's or button's text. |
| `embeds.editor[].icon` | string /^[a-z0-9-]+:[a-z0-9-]+$/ length ≤ 80 |  | A panel's tab icon, `<set>:<name>` (required for `panel`). |
| `embeds.editor[].screen` | string /^\/(?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*(?:\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)*)?$/ length ≤ 200 | yes | The page it shows: any path under the app. |
| `embeds.storefront` | list of objects (≤ 10) |  | Site-wide storefront widgets (`embeds/<name>/`), each switched on per store in the editor's App embeds. |
| `embeds.storefront[].target` | "head" \| "body.start" \| "body.end" | yes | `head` (only its `<meta>` and `<link>` tags, in the page's `<head>`), `body.start` or `body.end` of every page. |
| `embeds.storefront[].name` | string /^[a-z0-9]+(?:-[a-z0-9]+)*$/ length ≤ 64 | yes | The `embeds/<name>/` folder. |
| `embeds.storefront[].consent` | "analytics" \| "marketing" \| "functional" |  | `analytics`, `marketing` or `functional` (a chat, help or accessibility widget): its script.js loads only once the shopper allows it (see Consent and attribution). |
| `contentTypes` | list of objects (≤ 20) |  | App-owned data types and their entries (like Shopify's metaobjects), made on install, deleted on uninstall. |
| `contentTypes[].key` | string /^[a-z][a-z0-9_]{0,29}$/ | yes | Its key, unique in the app (stored as `app_<handle>_<key>`). |
| `contentTypes[].name` | string length 1–60 (Write a t: key as t:<letters, digits, _ . ->) | yes | Its name in the dashboard. |
| `contentTypes[].fields` | list of objects (1–30) | yes | Its fields. |
| `contentTypes[].fields[].key` | string /^[a-z][a-z0-9_]{0,29}$/ | yes | The field's key. |
| `contentTypes[].fields[].label` | string length 1–60 (Write a t: key as t:<letters, digits, _ . ->) | yes | The field's label. |
| `contentTypes[].fields[].type` | "text" \| "textarea" \| "number" \| "image" \| "link" \| "toggle" \| "color" | yes | The field's type. |
| `contentTypes[].fields[].private` | boolean |  | Never shown on the store (an email from a form). |
| `contentTypes[].fields[].required` | boolean |  | A store form can't be sent without it; spaces alone don't count. |
| `contentTypes[].acceptsSubmissions` | boolean |  | Shoppers can send entries from a store form (`content:create`), waiting for approval. |
| `metafields` | list of objects (≤ 50) |  | Typed app fields on records, stored as `<record>.app.<handle>.<key>`. |
| `metafields[].owner` | "product" \| "customer" \| "order" \| "collection" | yes | The record type. |
| `metafields[].key` | string /^[a-z][a-z0-9_]{0,29}$/ | yes | Its key, unique per owner. |
| `metafields[].name` | string length 1–60 (Write a t: key as t:<letters, digits, _ . ->) | yes | Its name in the dashboard. |
| `metafields[].type` | "text" \| "textarea" \| "number" \| "image" \| "link" \| "toggle" \| "color" | yes | Its type. |
| `metafields[].private` | boolean |  | Never shown on the store. |
| `blocks` | list of string /^[a-z0-9]+(?:-[a-z0-9]+)*$/ length ≤ 64 (≤ 50 items) |  | The `blocks/` folders offered in the editor; absent: all of them. |
| `pixels` | list of objects (≤ 5) |  | Sandboxed customer-event code (`pixels/<name>.js`) and the event fields each needs. |
| `pixels[].name` | string /^[a-z0-9]+(?:-[a-z0-9]+)*$/ length ≤ 64 | yes | The file's name, without `.js`. |
| `pixels[].consent` | "analytics" \| "marketing" |  | `analytics` or `marketing`: the consent it needs (absent: either). |
| `pixels[].events` | list of objects (1–12) | yes | The customer events it subscribes to. |
| `pixels[].events[].event` | "page_viewed" \| "search_submitted" \| "product_viewed" \| "collection_viewed" \| "product_clicked" \| "cart_viewed" \| "product_added_to_cart" \| "product_removed_from_cart" \| "checkout_started" \| "customer_signed_up" \| "customer_logged_in" \| "checkout_completed" | yes | A customer event (see Pixel events). |
| `pixels[].events[].fields` | list of objects (≤ 100) |  | The event's fields it needs, as for webhooks. |
| `pixels[].events[].fields[].path` | string /^(?:\*\|[A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z][A-Za-z0-9]*)*(?:\.\*)?)$/ length ≤ 200 | yes | A field path from the event's payload. |
| `pixels[].events[].fields[].required` | boolean | yes | As for webhooks. |
| `pixels[].events[].fields[].reason` | string length 1–500 (Write a t: key as t:<letters, digits, _ . ->) |  | As for webhooks: required for personal fields. |
| `checkoutFields` | list of objects (≤ 10) |  | Fields Shintro draws in checkout (the app's code never runs there). |
| `checkoutFields[].key` | string /^[a-z][a-z0-9_]{0,29}$/ | yes | Its key; the order keeps the value as `checkoutFields["<handle>.<key>"]`. |
| `checkoutFields[].type` | "text" \| "date" \| "choice" \| "checkbox" | yes | `text`, `date`, `choice` or `checkbox`. |
| `checkoutFields[].label` | string length 1–100 (Write a t: key as t:<letters, digits, _ . ->) | yes | Its label. |
| `checkoutFields[].required` | boolean |  | Whether the shopper must answer. |
| `checkoutFields[].options` | list of objects (2–30) |  | Choice fields only: 2 to 30 options. |
| `checkoutFields[].options[].value` | string /^[A-Za-z0-9_-]+$/ length ≤ 60 | yes | The value saved. |
| `checkoutFields[].options[].label` | string length 1–100 (Write a t: key as t:<letters, digits, _ . ->) | yes | What the shopper sees. |
| `checkoutFields[].maxLength` | integer 1–1,000 |  | Text fields only: the longest answer (at most 1 000). |
| `proxy` | boolean |  | `true`: block scripts call the app through the store's `/apps/<handle>/…` (the app proxy). |
| `pricing` | object |  | What installing it costs (absent: free): any of `once`, `recurring`, `usage`. The merchant approves it; it's billed with the store's Shintro plan (§3 Pricing). |
| `pricing.once` | object |  | A one-time price, charged once per store. |
| `pricing.once.amount` | integer 1–100,000,000 | yes | In the minor units of `currency` (cents for USD). |
| `pricing.once.currency` | currency | yes | Your currency (ISO 4217). |
| `pricing.once.byCurrency` | { [currency]: integer 1–1,000,000,000 } |  | Your own amount in other currencies (`{ "LYD": 4500 }`); others are converted at the day's rate. |
| `pricing.recurring` | object |  | A monthly or yearly price, on the store's plan dates. |
| `pricing.recurring.interval` | "month" \| "year" | yes | `month` or `year`. |
| `pricing.recurring.price` | object | yes | The price per interval. |
| `pricing.recurring.price.amount` | integer 1–100,000,000 | yes | In the minor units of `currency`. |
| `pricing.recurring.price.currency` | currency | yes | Your currency (ISO 4217). |
| `pricing.recurring.price.byCurrency` | { [currency]: integer 1–1,000,000,000 } |  | Your own amount in other currencies. |
| `pricing.recurring.trialDays` | integer 0–90 |  | Free days before the first charge (0–90; once per store). |
| `pricing.usage` | object |  | Metered: reported with `POST /billing/usage`, billed at each period's end; with a monthly recurring price or none. |
| `pricing.usage.cap` | object | yes | The most a store pays for usage in a month (what the merchant approves). |
| `pricing.usage.cap.amount` | integer 1–100,000,000 | yes | In the minor units of `currency`. |
| `pricing.usage.cap.currency` | currency | yes | Your currency (ISO 4217). |
| `pricing.usage.cap.byCurrency` | { [currency]: integer 1–1,000,000,000 } |  | Your own cap in other currencies. |
| `pricing.usage.terms` | string length 1–300 (Write a t: key as t:<letters, digits, _ . ->) | yes | What's charged for, as the approval screen shows it ("$0.01 per SMS"; a `t:` key or text). |
| `invoices` | object |  | The app sends stores invoices for what it can't price ahead (§3 Invoices to stores). Shintro must allow it. |
| `invoices.terms` | string length 1–300 (Write a t: key as t:<letters, digits, _ . ->) | yes | What the invoices are for, as the app's page and the install screen show it (a `t:` key or text). |
| `csp` | object |  | Content security. |
| `csp.connect` | list of string length ≤ 300 (≤ 20 items) | yes | Origins its block scripts and pixels may call, `wss://` sockets and `https://*.example.com` subdomains too; internal apps' Workers may fetch only the exact ones. |
| `csp.script` | list of string length ≤ 300 (≤ 10 items) |  | Outside scripts its storefront scripts load (an ad network's, a chat widget's), checked in app review and shown on the install screen. `https://*.example.com` covers its subdomains. |
| `csp.frame` | list of string length ≤ 300 (≤ 10 items) |  | Pages its storefront scripts show in a frame (a chat widget's), shown on the install screen. Wildcard subdomains as in `csp.script`. |
| `cookies` | list of string /^[A-Za-z0-9_.-]{1,64}$/ (Shintro's own cookies (shintro…) and __Host- / __Secure- names aren't an app's) (≤ 10 items) |  | First-party cookies its scripts or pixels set (`_fbp`; pixels with `shintro.browser.cookie.set`), never `shintro…`, `__Host-` or `__Secure-`: with marketing consent, orders keep them as `attribution.cookies.<handle>` and its pixels' events carry them as `context.cookies`. |
| `env` | list of objects (≤ 30) |  | Internal apps only: every variable of its own the code reads (`ctx.env`), so Shintro's admins see what to set when they upload it and on its page. Names and descriptions, never a value. |
| `env[].name` | string /^[A-Z][A-Z0-9_]{0,63}$/ | yes | As the code reads it (`SERVICE_CLIENT_ID`). |
| `env[].description` | string length 1–300 | yes | For the admin: what it is, where to get it, its format. Plain English. |
| `env[].required` | boolean |  | `false` when the app works without it. |
<!-- /generated:manifest -->

### App check rules

The app's own rules. Blocks, embeds, snippets and locales also get the theme validator's rules
(`liquid/…`, `schema/…`, `locale/…`, `css/…`): see the themes guide.

<!-- generated:rules -->
| Rule | Severity | Fix |
|---|---|---|
| `app/path` | error | Use relative paths with '/' inside the app folder. |
| `app/unknown-file` | error | Move it into the folder it belongs in (blocks/, embeds/, pixels/, snippets/, locales/, assets/), or remove it. |
| `app/size` | error | Make the app smaller: at most 5 MB and 500 files in all, 512 KB a code file. |
| `app/encoding` | error | Save the file as UTF-8. |
| `app/missing-file` | error | Add the file. |
| `app/json` | error | Fix the JSON syntax. |
| `app/manifest` | error | Fix app.json as docs/hooks/PLAN.md §5.3 describes. |
| `app/internal-unknown` | error | Internal apps must be listed in the repo's apps/registry.ts; an external app's url is its https:// origin. |
| `app/shintro-name` | error | Pick a handle and name of your own: in the App Store, "Shintro" is only in Shintro's own apps (app policy §1.7). A private app may have any. |
| `app/invoices` | error | An app that sends stores invoices has invoices.terms and the write_app_invoices scope, both (docs/apps/building-apps.md, "Invoices to stores"). |
| `app/hook-scope` | error | Ask for the event's read scope (read_orders for order events …) in scopes or optionalScopes. |
| `app/read-unknown` | error | Read only catalogued fields: resource.*, resource.part.* or resource.field (docs/apps/building-apps.md, "Fields"). |
| `app/read-scope` | error | Add the scope that reads that resource (read_orders for orders …) to scopes or optionalScopes. |
| `app/t-missing` | error | Add the key to the default language's locales/<lang>.json (the first in languages). |
| `app/untranslated` | warning | Add the key to this language's locales/<lang>.json (the default language shows meanwhile). |
| `app/topic` | error | Use a hook topic and phase from the catalogue (lib/hooks/catalogue.ts). |
| `app/webhook-path` | error | Give the webhook a path under the app's url, e.g. /hooks/orders. |
| `app/field` | error | Ask only for fields the hook or event has (its field paths). |
| `app/field-reason` | error | Say why the app needs the personal field (reason): the consent screen shows it. |
| `app/privacy-required` | error | Add listing.privacy: an https link to the app's privacy policy. |
| `app/provider-undeclared` | error | Add the module to provides, or remove the provider hook. |
| `app/contract-incomplete` | error | Add every hook of the contract to webhooks (pre), and each optional group whole. |
| `app/contract-options` | error | State what the contract needs in provides, e.g. { "module": "payments", "currencies": ["USD"] }. |
| `app/contract-scope` | error | Add the scope the contract needs to scopes. |
| `app/scope-twice` | error | List each scope once: in scopes (needed) or in optionalScopes (the merchant may switch it off). |
| `app/lifecycle-missing` | error | Add a post webhook for every lifecycle and privacy event. |
| `app/lifecycle-fields` | error | Remove fields: lifecycle and privacy events always carry their whole payload. |
| `app/missing-folder` | error | Add the folder, or remove it from app.json. |
| `app/unused-file` | warning | Declare it in app.json, or remove it. |
| `app/cover-fallback` | warning | Add a plain assets/cover.webp (or .svg, .png) for the languages without their own cover. |
| `app/head-embed` | warning | A head embed shows only its <meta> and <link> tags: move the rest into a body.start or body.end embed (its script into script.js). |
| `app/missing-asset` | error | Add the image to assets/, or fix the name. |
| `app/unsafe-svg` | error | Keep SVGs to shapes, styles and embedded PNG/JPEG/GIF/WebP images: no scripts, event handlers, foreignObject, entities or outside references. |
| `app/name-clash` | error | Rename the block or the embed: each name once. |
| `app/query` | error | Write queries as code blocks do: { "<name>": { "source": "content.<key>", "limit": 10 } }. |
| `app/query-source` | error | Read the app's own content types (content.<key> from contentTypes), products, collections or pages. |
<!-- /generated:rules -->

### Pixel events

What each customer event can carry (a pixel asks for fields per event, as webhooks do). Every event
has `context`.

<!-- generated:pixels -->
#### `page_viewed`

| Field | Type | Data |
|---|---|---|
| `id` | string length ≤ 64 | store |
| `context.url` | string length ≤ 2,000 | order |
| `context.title` | string length ≤ 300 | order |
| `context.referrer` (optional) | string length ≤ 2,000 | order |
| `context.language` | string length ≤ 20 | store |
| `context.currency` | currency | store |
| `context.market` (optional) | string length ≤ 40 | store |
| `context.visitorId` (optional) | string length ≤ 64 | personal |
| `context.clickIds` (optional) | { [string length ≤ 20]: string length ≤ 500 } | personal |
| `context.utm` (optional) | { [string length ≤ 20]: string length ≤ 200 } | order |
| `context.cookies` (optional) | { [string length ≤ 64]: string length ≤ 500 } | personal |

#### `search_submitted`

| Field | Type | Data |
|---|---|---|
| `id` | string length ≤ 64 | store |
| `context.url` | string length ≤ 2,000 | order |
| `context.title` | string length ≤ 300 | order |
| `context.referrer` (optional) | string length ≤ 2,000 | order |
| `context.language` | string length ≤ 20 | store |
| `context.currency` | currency | store |
| `context.market` (optional) | string length ≤ 40 | store |
| `context.visitorId` (optional) | string length ≤ 64 | personal |
| `context.clickIds` (optional) | { [string length ≤ 20]: string length ≤ 500 } | personal |
| `context.utm` (optional) | { [string length ≤ 20]: string length ≤ 200 } | order |
| `context.cookies` (optional) | { [string length ≤ 64]: string length ≤ 500 } | personal |
| `search.query` | string length ≤ 500 | order |
| `products` (optional) | list (≤ 250 items) |  |
| `products.id` | id | store |
| `products.title` | string length ≤ 255 | store |
| `products.handle` | string length ≤ 100 | store |
| `products.variantId` (optional) | string length ≤ 64 | store |
| `products.sku` (optional) | string length ≤ 100 | store |
| `products.price` | money | store |
| `products.currency` | currency | store |
| `products.position` | integer 1–10,000 | store |

#### `product_viewed`

| Field | Type | Data |
|---|---|---|
| `id` | string length ≤ 64 | store |
| `context.url` | string length ≤ 2,000 | order |
| `context.title` | string length ≤ 300 | order |
| `context.referrer` (optional) | string length ≤ 2,000 | order |
| `context.language` | string length ≤ 20 | store |
| `context.currency` | currency | store |
| `context.market` (optional) | string length ≤ 40 | store |
| `context.visitorId` (optional) | string length ≤ 64 | personal |
| `context.clickIds` (optional) | { [string length ≤ 20]: string length ≤ 500 } | personal |
| `context.utm` (optional) | { [string length ≤ 20]: string length ≤ 200 } | order |
| `context.cookies` (optional) | { [string length ≤ 64]: string length ≤ 500 } | personal |
| `product.id` | id | store |
| `product.title` | string length ≤ 255 | store |
| `product.handle` | string length ≤ 100 | store |
| `product.vendor` (optional) | string length ≤ 255 | store |
| `product.productType` (optional) | string length ≤ 255 | store |
| `product.variantId` (optional) | string length ≤ 64 | store |
| `product.sku` (optional) | string length ≤ 100 | store |
| `product.price` | money | store |
| `product.currency` | currency | store |

#### `collection_viewed`

| Field | Type | Data |
|---|---|---|
| `id` | string length ≤ 64 | store |
| `context.url` | string length ≤ 2,000 | order |
| `context.title` | string length ≤ 300 | order |
| `context.referrer` (optional) | string length ≤ 2,000 | order |
| `context.language` | string length ≤ 20 | store |
| `context.currency` | currency | store |
| `context.market` (optional) | string length ≤ 40 | store |
| `context.visitorId` (optional) | string length ≤ 64 | personal |
| `context.clickIds` (optional) | { [string length ≤ 20]: string length ≤ 500 } | personal |
| `context.utm` (optional) | { [string length ≤ 20]: string length ≤ 200 } | order |
| `context.cookies` (optional) | { [string length ≤ 64]: string length ≤ 500 } | personal |
| `collection.id` | id | store |
| `collection.title` | string length ≤ 255 | store |
| `collection.handle` | string length ≤ 100 | store |
| `products` (optional) | list (≤ 250 items) |  |
| `products.id` | id | store |
| `products.title` | string length ≤ 255 | store |
| `products.handle` | string length ≤ 100 | store |
| `products.variantId` (optional) | string length ≤ 64 | store |
| `products.sku` (optional) | string length ≤ 100 | store |
| `products.price` | money | store |
| `products.currency` | currency | store |
| `products.position` | integer 1–10,000 | store |

#### `product_clicked`

| Field | Type | Data |
|---|---|---|
| `id` | string length ≤ 64 | store |
| `context.url` | string length ≤ 2,000 | order |
| `context.title` | string length ≤ 300 | order |
| `context.referrer` (optional) | string length ≤ 2,000 | order |
| `context.language` | string length ≤ 20 | store |
| `context.currency` | currency | store |
| `context.market` (optional) | string length ≤ 40 | store |
| `context.visitorId` (optional) | string length ≤ 64 | personal |
| `context.clickIds` (optional) | { [string length ≤ 20]: string length ≤ 500 } | personal |
| `context.utm` (optional) | { [string length ≤ 20]: string length ≤ 200 } | order |
| `context.cookies` (optional) | { [string length ≤ 64]: string length ≤ 500 } | personal |
| `product.id` | id | store |
| `product.title` | string length ≤ 255 | store |
| `product.handle` | string length ≤ 100 | store |
| `product.variantId` (optional) | string length ≤ 64 | store |
| `product.sku` (optional) | string length ≤ 100 | store |
| `product.price` | money | store |
| `product.currency` | currency | store |
| `product.position` | integer 1–10,000 | store |
| `list.kind` | "collection" \| "search" | store |
| `list.id` (optional) | id | store |
| `list.title` (optional) | string length ≤ 255 | store |

#### `cart_viewed`

| Field | Type | Data |
|---|---|---|
| `id` | string length ≤ 64 | store |
| `context.url` | string length ≤ 2,000 | order |
| `context.title` | string length ≤ 300 | order |
| `context.referrer` (optional) | string length ≤ 2,000 | order |
| `context.language` | string length ≤ 20 | store |
| `context.currency` | currency | store |
| `context.market` (optional) | string length ≤ 40 | store |
| `context.visitorId` (optional) | string length ≤ 64 | personal |
| `context.clickIds` (optional) | { [string length ≤ 20]: string length ≤ 500 } | personal |
| `context.utm` (optional) | { [string length ≤ 20]: string length ≤ 200 } | order |
| `context.cookies` (optional) | { [string length ≤ 64]: string length ≤ 500 } | personal |
| `cart.lines` | list (≤ 250 items) |  |
| `cart.lines.productId` | id | order |
| `cart.lines.variantId` | string length ≤ 64 | order |
| `cart.lines.title` | string length ≤ 255 | order |
| `cart.lines.sku` (optional) | string length ≤ 100 | order |
| `cart.lines.quantity` | integer 1–999 | order |
| `cart.lines.price` | money | order |
| `cart.lines.currency` | currency | order |
| `cart.subtotal` | money | order |
| `cart.currency` | currency | order |

#### `product_added_to_cart`

| Field | Type | Data |
|---|---|---|
| `id` | string length ≤ 64 | store |
| `context.url` | string length ≤ 2,000 | order |
| `context.title` | string length ≤ 300 | order |
| `context.referrer` (optional) | string length ≤ 2,000 | order |
| `context.language` | string length ≤ 20 | store |
| `context.currency` | currency | store |
| `context.market` (optional) | string length ≤ 40 | store |
| `context.visitorId` (optional) | string length ≤ 64 | personal |
| `context.clickIds` (optional) | { [string length ≤ 20]: string length ≤ 500 } | personal |
| `context.utm` (optional) | { [string length ≤ 20]: string length ≤ 200 } | order |
| `context.cookies` (optional) | { [string length ≤ 64]: string length ≤ 500 } | personal |
| `line.productId` | id | order |
| `line.variantId` | string length ≤ 64 | order |
| `line.title` | string length ≤ 255 | order |
| `line.sku` (optional) | string length ≤ 100 | order |
| `line.quantity` | integer 1–999 | order |
| `line.price` | money | order |
| `line.currency` | currency | order |

#### `product_removed_from_cart`

| Field | Type | Data |
|---|---|---|
| `id` | string length ≤ 64 | store |
| `context.url` | string length ≤ 2,000 | order |
| `context.title` | string length ≤ 300 | order |
| `context.referrer` (optional) | string length ≤ 2,000 | order |
| `context.language` | string length ≤ 20 | store |
| `context.currency` | currency | store |
| `context.market` (optional) | string length ≤ 40 | store |
| `context.visitorId` (optional) | string length ≤ 64 | personal |
| `context.clickIds` (optional) | { [string length ≤ 20]: string length ≤ 500 } | personal |
| `context.utm` (optional) | { [string length ≤ 20]: string length ≤ 200 } | order |
| `context.cookies` (optional) | { [string length ≤ 64]: string length ≤ 500 } | personal |
| `line.productId` | id | order |
| `line.variantId` | string length ≤ 64 | order |
| `line.title` | string length ≤ 255 | order |
| `line.sku` (optional) | string length ≤ 100 | order |
| `line.quantity` | integer 1–999 | order |
| `line.price` | money | order |
| `line.currency` | currency | order |

#### `checkout_started`

| Field | Type | Data |
|---|---|---|
| `id` | string length ≤ 64 | store |
| `context.url` | string length ≤ 2,000 | order |
| `context.title` | string length ≤ 300 | order |
| `context.referrer` (optional) | string length ≤ 2,000 | order |
| `context.language` | string length ≤ 20 | store |
| `context.currency` | currency | store |
| `context.market` (optional) | string length ≤ 40 | store |
| `context.visitorId` (optional) | string length ≤ 64 | personal |
| `context.clickIds` (optional) | { [string length ≤ 20]: string length ≤ 500 } | personal |
| `context.utm` (optional) | { [string length ≤ 20]: string length ≤ 200 } | order |
| `context.cookies` (optional) | { [string length ≤ 64]: string length ≤ 500 } | personal |
| `checkout.lines` | list (≤ 250 items) |  |
| `checkout.lines.productId` | id | order |
| `checkout.lines.variantId` | string length ≤ 64 | order |
| `checkout.lines.title` | string length ≤ 255 | order |
| `checkout.lines.sku` (optional) | string length ≤ 100 | order |
| `checkout.lines.quantity` | integer 1–999 | order |
| `checkout.lines.price` | money | order |
| `checkout.lines.currency` | currency | order |
| `checkout.subtotal` | money | order |
| `checkout.currency` | currency | order |

#### `customer_signed_up`

| Field | Type | Data |
|---|---|---|
| `id` | string length ≤ 64 | store |
| `context.url` | string length ≤ 2,000 | order |
| `context.title` | string length ≤ 300 | order |
| `context.referrer` (optional) | string length ≤ 2,000 | order |
| `context.language` | string length ≤ 20 | store |
| `context.currency` | currency | store |
| `context.market` (optional) | string length ≤ 40 | store |
| `context.visitorId` (optional) | string length ≤ 64 | personal |
| `context.clickIds` (optional) | { [string length ≤ 20]: string length ≤ 500 } | personal |
| `context.utm` (optional) | { [string length ≤ 20]: string length ≤ 200 } | order |
| `context.cookies` (optional) | { [string length ≤ 64]: string length ≤ 500 } | personal |
| `customer.id` | id | personal |

#### `customer_logged_in`

| Field | Type | Data |
|---|---|---|
| `id` | string length ≤ 64 | store |
| `context.url` | string length ≤ 2,000 | order |
| `context.title` | string length ≤ 300 | order |
| `context.referrer` (optional) | string length ≤ 2,000 | order |
| `context.language` | string length ≤ 20 | store |
| `context.currency` | currency | store |
| `context.market` (optional) | string length ≤ 40 | store |
| `context.visitorId` (optional) | string length ≤ 64 | personal |
| `context.clickIds` (optional) | { [string length ≤ 20]: string length ≤ 500 } | personal |
| `context.utm` (optional) | { [string length ≤ 20]: string length ≤ 200 } | order |
| `context.cookies` (optional) | { [string length ≤ 64]: string length ≤ 500 } | personal |
| `customer.id` | id | personal |

#### `checkout_completed`

| Field | Type | Data |
|---|---|---|
| `id` | string length ≤ 64 | store |
| `context.url` | string length ≤ 2,000 | order |
| `context.title` | string length ≤ 300 | order |
| `context.referrer` (optional) | string length ≤ 2,000 | order |
| `context.language` | string length ≤ 20 | store |
| `context.currency` | currency | store |
| `context.market` (optional) | string length ≤ 40 | store |
| `context.visitorId` (optional) | string length ≤ 64 | personal |
| `context.clickIds` (optional) | { [string length ≤ 20]: string length ≤ 500 } | personal |
| `context.utm` (optional) | { [string length ≤ 20]: string length ≤ 200 } | order |
| `context.cookies` (optional) | { [string length ≤ 64]: string length ≤ 500 } | personal |
| `order.id` | id | order |
| `order.number` | integer ≥ 1 | order |
| `order.total` | money | order |
| `order.tax` | money | order |
| `order.shipping` | money | order |
| `order.currency` | currency | order |
| `order.lines` | list (≤ 250 items) |  |
| `order.lines.productId` | id | order |
| `order.lines.variantId` | string length ≤ 64 | order |
| `order.lines.title` | string length ≤ 255 | order |
| `order.lines.sku` (optional) | string length ≤ 100 | order |
| `order.lines.quantity` | integer 1–999 | order |
| `order.lines.price` | money | order |
| `order.lines.currency` | currency | order |
| `order.discountCodes` | list of string length ≤ 40 (≤ 20 items) | order |
| `order.email` (optional) | email length ≤ 254 | personal |
| `order.phone` (optional) | string length ≤ 30 | personal |
<!-- /generated:pixels -->
