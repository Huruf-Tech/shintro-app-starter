/**
 * The `shipping` provider (a carrier). The merchant links it in Settings › Apps & providers; several carriers
 * can be linked at once.
 *
 * Orders:
 * - shipping/rates: at checkout, every linked carrier at once, non-critical (a late or failing one is
 *   left out). `{ rates: [] }` when you don't deliver there.
 * - shipping/book: when the merchant fulfils an order shipped with your rate and types no tracking
 *   number. Book once per `idempotencyKey`: a repeat gets the booking you already made. `test`:
 *   book nothing real (use your courier's sandbox).
 *
 * Stock transfers between the store's locations (the optional groups in app.json):
 * - shipping/quote-transfer: what it will cost, and until when that price holds.
 * - shipping/book-transfer: book it (once per key); keep the booking here and give Shintro its
 *   `reference`, a `screen` for View in <app>, and `cancel` when the courier allows cancelling.
 * - shipping/cancel-transfer: only asked while `cancel` allows it; `failed` blocks the cancel.
 *
 * Delivery updates (orders and transfers): reportDelivery() below → POST /shipments/:tracking/events.
 */
import type { TEnvelope } from "./index.ts";
import { admin } from "../api.ts";
import { kv, settingsOf } from "../store.ts";
import { config } from "../config.ts";

const DAYS_14 = 14 * 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const trackingNumber = () => `DEMO${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

export async function rates(
  data: { quote: { currency: string; options?: Record<string, Record<string, string>> } },
  envelope: TEnvelope,
) {
  const { shipping } = await settingsOf(envelope.store);
  // One flat rate in one currency (a real carrier prices by weight and destination: quote.parcel, quote.destination).
  if (data.quote.currency !== shipping.currency) return { rates: [] };
  // The shopper's choices in this app's frame under its rate (server/screens/rate-options.ts): an evening
  // slot costs half as much again. Only our own handle's choices are ours to use.
  const evening = data.quote.options?.[config.handle]?.slot === "evening";
  return {
    rates: [{
      id: "standard",
      name: shipping.name,
      price: evening ? Math.round(shipping.price * 1.5) : shipping.price,
      estimate: { minDays: shipping.minDays, maxDays: shipping.maxDays },
    }],
  };
}

export async function book(data: { idempotencyKey: string; test: boolean }, envelope: TEnvelope) {
  const key = ["store", envelope.store, "booking", data.idempotencyKey];
  const booked = (await kv.get(key)).value;
  if (booked) return booked;
  // A real carrier calls its courier's API here (its sandbox when data.test), passing the key along.
  const answer = { trackingNumber: trackingNumber(), carrier: "Demo Courier" };
  await kv.set(key, answer, { expireIn: DAYS_14 });
  return answer;
}

/** The demo courier's price for a transfer: the flat rate per started 5 kg. */
async function transferCost(store: string, weight: number) {
  const { shipping } = await settingsOf(store);
  return { amount: shipping.price * Math.max(1, Math.ceil(weight / 5000)), currency: shipping.currency };
}

export async function quoteTransfer(data: { shipment: { weight: number } }, envelope: TEnvelope) {
  const cost = await transferCost(envelope.store, data.shipment.weight);
  return {
    cost: cost.amount,
    currency: cost.currency,
    // How long the price holds; Shintro asks again after it.
    expiresAt: new Date(Date.now() + HOUR).toISOString(),
  };
}

type TTransferBooking = { reference: string; trackingNumber: string; cancelUntil: string; cancelled?: boolean };

export async function bookTransfer(
  data: { transfer: { id: string }; shipment: { weight: number }; idempotencyKey: string; test: boolean },
  envelope: TEnvelope,
) {
  const key = ["store", envelope.store, "transferBooking", data.idempotencyKey];
  let booking = (await kv.get<TTransferBooking>(key)).value;
  if (!booking) {
    // A real courier books a consignment from `from` to `to` here (its sandbox when data.test).
    // A refusal: return { status: "failed", message: "No service to Quetta." } (the merchant sees it).
    booking = {
      reference: `bk_${crypto.randomUUID().slice(0, 8)}`,
      trackingNumber: trackingNumber(),
      cancelUntil: new Date(Date.now() + 2 * HOUR).toISOString(),
    };
    await kv.set(key, booking, { expireIn: DAYS_14 });
    await kv.set(["store", envelope.store, "transferRef", booking.reference], data.idempotencyKey, { expireIn: DAYS_14 });
  }
  return {
    trackingNumber: booking.trackingNumber,
    carrier: "Demo Courier",
    // The booking's record lives here; Shintro keeps this reference and the key details.
    reference: booking.reference,
    cost: await transferCost(envelope.store, data.shipment.weight),
    // View in <app> on the transfer opens this screen of the app.
    screen: "/screens/settings",
    // The demo courier lets go of a booking for two hours.
    cancel: { until: booking.cancelUntil },
  };
}

export async function cancelTransfer(data: { reference: string }, envelope: TEnvelope) {
  const bookingKey = (await kv.get<string>(["store", envelope.store, "transferRef", data.reference])).value;
  const key = bookingKey ? ["store", envelope.store, "transferBooking", bookingKey] : null;
  const booking = key ? (await kv.get<TTransferBooking>(key)).value : null;
  if (!booking || Date.parse(booking.cancelUntil) < Date.now()) {
    return { status: "failed", message: "The courier has already collected it." };
  }
  await kv.set(key!, { ...booking, cancelled: true }, { expireIn: DAYS_14 });
  return { status: "cancelled" };
}

/**
 * Tells Shintro where a shipment this app booked is (an order's or a transfer's). Call it from your
 * courier's webhook, or from a job that polls the courier's tracking. `id` must be the courier's
 * own event id, so a repeat changes nothing.
 */
export function reportDelivery(
  store: string,
  tracking: string,
  event: {
    id: string;
    status:
      | "in_transit"
      | "out_for_delivery"
      | "delivered"
      | "failed"
      | "returned"
      | "on_hold"
      | "cancelled";
    at?: Date;
    message?: string;
    location?: string;
  },
) {
  return admin<{ applied: boolean; kind: "order" | "transfer" }>(
    store,
    "POST",
    `/shipments/${encodeURIComponent(tracking)}/events`,
    { ...event, at: (event.at ?? new Date()).toISOString() },
  );
}
