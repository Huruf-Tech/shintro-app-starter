# Couriers: orders, stock transfers and delivery updates

A courier app (`provides: ["shipping"]`) can do three jobs:

1. **Orders:** quote rates at checkout (`shipping/rates`) and book shipments when the merchant fulfils
   (`shipping/book`).
2. **Stock transfers:** book shipments that move stock between the merchant's own locations
   (`shipping/quote-transfer`, `shipping/book-transfer`, `shipping/cancel-transfer`).
3. **Delivery updates:** report where each shipment it booked is, for orders and transfers alike.

The starter does all three: `server/hooks/shipping.ts` handles them, and the Settings screen has a
**Delivery updates (demo)** card that sends an update.

`docs/apps-llms.txt` has every hook's exact input, answer and limits.

## 1. Orders

- **`shipping/rates`** is asked at checkout, of every linked carrier at once, within checkout's 3 s
  budget. It's non-critical: a late or failing carrier is left out.
  - Answer `{ rates: [{ id, name, price, currency?, freeOver?, description?, estimate?: { minDays, maxDays } }] }`,
    or `{ rates: [] }` where you don't deliver.
  - Prices in `quote.currency`, or in the store's own currency with `currency` on the rate: Shintro
    converts it at the market's rate, as the merchant's own rates. `freeOver` makes the rate free once
    the subtotal reaches it. Any other currency leaves the rate out.
  - A failing carrier shows "Failing" with its last failure's reason in the merchant's settings.
  - Price from `quote.parcel` (weight in grams, sizes in cm) and `quote.destination`.
  - The street, city and zip are personal fields: give a `reason` when you ask for them, and set
    `listing.privacy`.
- **`shipping/book`** (slow limits, 15 s) is asked when the merchant fulfils an order shipped with your
  rate and types no tracking number.
  - Answer `{ trackingNumber, carrier, trackingUrl?, labelUrl? }`, with https links.
  - Book once per `idempotencyKey`, and use your courier's sandbox when `test` is true.
  - `shipment.codAmount` is the cash to collect on delivery, and `shipment.service` is your rate's id.
  - The shopper pays exactly `codAmount` at the door (policy §7.9). It already includes the store's
    shipping charge, which can differ from your courier's fee. If your courier adds its fee for the
    receiver to pay, send `codAmount` less your courier's actual fee as the goods amount (never less
    the store's `shippingTotal`). When `codAmount` is less than the fee, or absent, the store pays the
    fee and the courier collects `codAmount`, or nothing.
  - `shipment.options` are the shopper's choices from your options frame (below).
- **`shipping/cod-paid`** (optional group of its own, slow limits) is asked when the merchant marks
  your undelivered cash-on-delivery order paid (money taken outside Shintro), so the shopper isn't
  asked to pay twice.
  - Have your courier stop collecting the cash (or confirm there's no shipment yet), then answer
    `{ status: "updated" }`.
  - `{ status: "failed", message }`, or no valid answer, refuses Mark as paid: the merchant sees "You
    can no longer accept the payment for this order from outside!".
  - `shipment` is there once the order was fulfilled with you. Key `cod-paid:<order id>`.
  - You aren't asked when you mark it paid yourself (`POST /orders/:id/pay`).
- **`shipping/cancel`** (optional group of its own, slow limits) is Change courier: the merchant ships
  your fulfilled, undelivered order with someone else. Key `cancel:<order id>:<tracking>`.
  - `{ status: "cancelled" }`: the order opens to be fulfilled again.
  - `{ status: "requested", message? }`: your courier decides later (it has the parcel). The order
    stays locked with you until you send a delivery update `cancelled` (it opens again), `returned` or
    `delivered`. Change courier asks you again meanwhile.
  - `{ status: "failed", message }`, or no valid answer: nothing is cancelled; the merchant sees your
    message and may cancel with the courier themselves and confirm.
- **`shipping/release`** (optional group of its own, slow limits) is for a courier that makes its
  shipment when the order is placed. Before the order ships another way (another courier app, a
  tracking number the merchant typed, another app fulfilling it), you're asked to drop it.
  - Cancel your shipment, then answer `{ status: "released" }` (also when you had none, or when the
    typed `shipment.trackingNumber` is your own: keep that one).
  - `{ status: "failed", message }`, or no valid answer: the merchant sees your message and may
    confirm they cancelled it with the courier. Key `release:<order id>:<n>`.
  - You aren't asked when you fulfil it yourself.

### Options under your rate (a time slot, a pickup point)

A small page of yours shows inside your rate's card at checkout while it's selected, under a line,
like a payment app's card fields. Draw only your fields (labels, inputs, a short hint): no card,
border, background, heading or logo of your own, since checkout's card already shows your logo and
rate. The shopper's choices can change your price:

1. Declare `{ "target": "shipping.rate", "screen": "/checkout/options" }` in `embeds.checkout`, and
   ask for `quote.options` in `shipping/rates` (and `shipment.options` in `shipping/book`).
2. Switch it on per store: `PUT /checkout { "on": ["shipping.rate"] }`.
3. Your page sends `change { values }` (up to 10 keys like `slot`, string values up to 200 characters).
   Checkout saves them and asks `shipping/rates` again with `quote.options = { "<your handle>": values }`,
   so you price the rate for them. The frame never sets a price.
4. On Pay, checkout asks your page `submit`; answer `submitted { ok }` (`ok: false` with a `message`
   stops the order). The placed order keeps the choices (`shippingOptions`), shown on the merchant's
   order page and sent to `shipping/book` as `shipment.options`.

Also: say `ready` within 8 s (else the frame is removed), answer `submit` within 10 s (else the order
stops), `change {}` clears your choices, and the cart keeps one carrier's choices at a time (the last
to send `change`). Values are text only: never prices, personal data or secrets.

The starter's page is `server/screens/rate-options.ts` (Any time / Evening, evening costs 1.5×,
priced in `server/hooks/shipping.ts`). The guide's "Checkout embeds" section has the whole bridge.

## 2. Stock transfers

Merchants move stock between their locations with transfers. Your app appears in a transfer's
**Ship with** when:

- it declares the optional group `[shipping/book-transfer, shipping/cancel-transfer]`;
- the merchant linked it as a carrier;
- their plan includes "Courier bookings for stock transfers".

Merchants can also make it their default in Settings › Shipping and delivery (**Transfers ship
with**). Shintro never picks a courier by itself.

None of the transfer hooks carry personal data: both ends are the store's own locations.

### `shipping/quote-transfer` (optional group of its own): the cost before booking

- **Input:**
  - `transfer`: `{ id, number, reference?, lines: [{ productId, variantId, sku?, title, quantity }] }`;
  - `shipment`: `{ weight, length?, width?, height? }`;
  - `from` and `to`: `{ id, name, address: { address1, city, country } }`;
  - `currency`.
- **Answer:** `{ cost, currency, expiresAt, quote? }`.
  - `cost` is in minor units.
  - `expiresAt` is how long the price holds; Shintro asks again after it.
  - `quote` is your id for it, sent back on booking.
- **Failure:** no estimate is shown, and booking still works.

### `shipping/book-transfer` (slow limits): Book and ship

- **Input:** the quote's input, plus `quote?` (while it holds), `test` and `idempotencyKey`
  (`transfer:<id>:0`, the same on every try).
- **Answer:**

```json
{
  "trackingNumber": "TCS987654321",
  "carrier": "TCS",
  "reference": "bk_5521",
  "trackingUrl": "https://…",
  "labelUrl": "https://…",
  "cost": { "amount": 45000, "currency": "PKR" },
  "screen": "/bookings/bk_5521",
  "cancel": { "until": "2026-12-02T12:00:00Z" }
}
```

- **Refusal:** answer `{ "status": "failed", "message": "No service to Quetta." }` when the courier
  refuses. The transfer stays a draft, and the merchant sees your message and can try again or *Ship
  without booking*.
- **Fields:**
  - **Keep the booking in your own database.** Shintro stores only `reference` and the key details.
  - `screen` is a page of your app; **View in <app>** on the transfer opens it, in the dashboard look
    (`design.md`).
  - `cancel` means your courier allows cancelling (until `until`, when given). Leave it out when it
    doesn't: the transfer then can't be cancelled.
- **The service** (overnight, economy …) is your app's choice: offer it in your settings screen.

### `shipping/cancel-transfer` (slow limits)

- **Asked** only while your booking allows cancelling.
- **Input:** `transfer: { id, number }`, `reference`, `trackingNumber`, `test`, `idempotencyKey`.
- **Answer:** `{ "status": "cancelled" }` or `{ "status": "failed", "message": "…" }`.
  - `failed` blocks the cancel: the transfer stays in transit.

## 3. Delivery updates (orders and transfers)

`POST /appApi/api/shipments/:trackingNumber/events` (signed like every Admin API call).

```json
{ "id": "ev_88", "status": "delivered", "at": "2026-12-01T12:00:00Z", "message": "Left with the guard", "location": "Clifton, Karachi" }
```

- **Who:** only for tracking numbers your app booked on that store. For orders that's an order whose
  carrier you are, and it needs the `write_fulfillments` scope. For transfers it's one you booked
  (no extra scope).
- **`status`:** `in_transit`, `out_for_delivery`, `delivered`, `failed`, `returned`, `on_hold` (no
  email) or `cancelled` (your courier cancelled it: the order opens to be fulfilled again, no email).
- **A tracking number the order no longer has** (after Change courier or `cancelled`): refused with 404.
- **`id`:** your courier's event id. A repeat changes nothing (`{ "applied": false }`).
- **`at`:** when it happened. An older event joins the history but never moves the status back.
- **What it does:**
  - **Orders:**
    - the fulfilment's status and history, and a timeline line;
    - the post hooks `fulfillments/tracking-updated` and, on delivery, `fulfillments/delivered`;
    - the customer's **Out for delivery**, **Delivered** or **Delivery failed** email (on by default;
      the failed email includes your `message`).
  - **Transfers:** the booking's status and history, and `inventory/transfer-updated`. On
    **delivered**, what's still due is received at the destination automatically, in full.
- **Answer:** `{ "applied": true, "kind": "order" | "transfer" }`.

**Feed it** from your courier's webhooks (verify them on your server), or poll the courier's tracking
API for open shipments, every couple of hours, stopping at delivered, failed or returned. The starter's
`reportDelivery()` in `server/hooks/shipping.ts` makes the call.

## Not available yet

- **A pickup-point or time-slot picker under your rate at checkout** (`embeds.checkout` target
  `shipping.rate`): validated, not drawn yet.
