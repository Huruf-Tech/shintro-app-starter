# Planned: courier bookings for transfers and delivery updates

> **Not live yet.** This is Shintro's agreed plan (2026-12-01), published so courier app developers
> can design for it now. Names and shapes may still change before release.
>
> - **Don't declare these hooks in `app.json` yet.** The app check refuses unknown topics
>   (`app/topic`), so the upload would fail.
> - Build your courier app on today's contract (`shipping/rates` + `shipping/book`, see
>   `app-types.md` §2.1), and keep your code ready for the parts below.
> - When they ship, `docs/apps-llms.txt` and `docs/apps-guide.md` get their exact schemas.

## What's coming

1. **Transfers ship with a courier.**
   - When a merchant moves stock between their locations, they can pick your app (or set it as
     their default in Settings › Shipping and delivery).
   - Shipping the transfer books your courier, and the tracking number, label and cost land on the
     transfer.
2. **Delivery updates.** Your app reports a shipment's status (in transit, out for delivery,
   delivered, failed, returned) for the orders and transfers it booked:
   - Shintro shows the status;
   - Shintro emails customers ("Out for delivery", "Delivered", "Delivery failed");
   - Shintro tells other apps;
   - a delivered transfer is received automatically.
3. **Cancelling.** A booked transfer can be cancelled only when your courier allows it, and through
   your app.

## The planned contract

The `shipping` contract gets two new optional groups:

- **`[shipping/book-transfer, shipping/cancel-transfer]`:** only apps with this group appear in the
  transfer's *Ship with* list.
- **`[shipping/quote-transfer]`:** optional cost estimates.

None of the transfer hooks carry personal data: both ends are the store's own locations.

### `shipping/quote-transfer` (pre, optional): the cost before booking

- **Input:**
  - `transfer`: `id`, `lines [{ productId, variantId, sku?, title, quantity }]`;
  - `shipment`: `weight`, `length?`, `width?`, `height?`;
  - `from` and `to`: Locations with addresses;
  - `currency`.
- **Answer:** `{ cost, currency, expiresAt, quote? }`.
  - `cost` is in minor units.
  - `expiresAt` is how long the price holds (its TTL); Shintro asks again after it.
  - `quote` is your id for the quote, sent back on booking.
- **Failure:** no estimate is shown; booking still works.

### `shipping/book-transfer` (pre, slow limits: 15 s)

- **Input:** the quote's input, plus `transfer.number`, `transfer.reference?`, `quote?`, `test` and
  `idempotencyKey` (`transfer:<id>:<attempt>`: book once per key).
- **Answer:**

```json
{
  "trackingNumber": "TCS123456789",
  "carrier": "TCS",
  "trackingUrl": "https://…",
  "labelUrl": "https://…",
  "cost": { "amount": 45000, "currency": "PKR" },
  "reference": "your-booking-id",
  "screen": "/bookings/your-booking-id",
  "cancel": { "until": "2026-12-02T12:00:00Z" }
}
```

- **Fields:**
  - `trackingUrl`, `labelUrl`, `cost`, `screen` and `cancel` are optional.
  - `reference` is required: **keep the full booking in your own database.** Shintro stores only this
    reference and the key details.
  - `screen` is a page of your app; **View in <app>** on the transfer opens it, in the dashboard look
    (`design.md`).
  - `cancel` means your courier allows cancelling (until `until`, when given). Leave it out if the
    courier doesn't allow cancelling.
- **The service** (overnight, economy …) is your app's choice: offer it in your app's settings
  screen. Shintro shows no service picker.
- **Failure:** the transfer stays a draft and the merchant sees your message.

### `shipping/cancel-transfer` (pre, slow limits)

- **Asked** only when your booking allowed cancelling (`cancel`, and `until` not passed).
- **Input:** `transfer.id`, `reference`, `trackingNumber`, `test`, `idempotencyKey`.
- **Answer:** `{ "status": "cancelled" }` or `{ "status": "failed", "message": "…" }`.
  - A refusal or a failure **blocks** the cancel: the transfer stays in transit.

### Delivery updates: `POST /appApi/api/shipments/:trackingNumber/events` (planned Admin API route)

- **Who:** only for tracking numbers your app booked on that store (orders through `shipping/book`,
  transfers through `shipping/book-transfer`).
- **Body:** `{ id, status, at, message?, location? }`.
  - `status`: `in_transit | out_for_delivery | delivered | failed | returned`.
  - `id`: your courier's event id. Repeats change nothing.
  - `at`: when it happened. Older events never overwrite newer ones.
  - `location`: free text, e.g. "Lahore hub".
- **Effects:**
  - On orders, the fulfilment status, the timeline, customer emails, and the `fulfillments/tracking-updated`
    and `fulfillments/delivered` post hooks.
  - On transfers, the status, and an automatic receipt on `delivered`.
- **How to feed it:**
  - from your courier's webhooks (verify them; your server, your URL); or
  - by polling the courier's tracking API for open shipments (every couple of hours, stopping at
    delivered, failed or returned).

## Prepare now

- **Keep a bookings table in your own database:** your id, the store, the order or transfer, the
  courier's consignment number, its status and its events. Your Settings screen can list them.
- **Put the courier's API calls (book, cancel, track) behind one module,** so the transfer hooks
  reuse what `shipping/book` uses today.
- **Store the merchant's courier account and their preferred service** in your settings (on your
  server, never in install data).
- **Record whether and until when each consignment can be cancelled,** if the courier's API says so.
