/**
 * The `shipping` provider (a carrier). The merchant links it in Settings › Apps & providers; several carriers
 * can be linked at once.
 *
 * - shipping/rates: at checkout, every linked carrier at once, non-critical (a late or failing one is
 *   left out). `{ rates: [] }` when you don't deliver there.
 * - shipping/book: when the merchant fulfils an order shipped with your rate and types no tracking
 *   number. Book once per `idempotencyKey`: a repeat gets the booking you already made. `test`:
 *   book nothing real (use your courier's sandbox).
 */
import type { TEnvelope } from "./index.ts";
import { kv, settingsOf } from "../store.ts";

export async function rates(data: { quote: { currency: string } }, envelope: TEnvelope) {
  const { shipping } = await settingsOf(envelope.store);
  // One flat rate in one currency (a real carrier prices by weight and destination: quote.parcel, quote.destination).
  if (data.quote.currency !== shipping.currency) return { rates: [] };
  return {
    rates: [{
      id: "standard",
      name: shipping.name,
      price: shipping.price,
      estimate: { minDays: shipping.minDays, maxDays: shipping.maxDays },
    }],
  };
}

export async function book(data: { idempotencyKey: string; test: boolean }, envelope: TEnvelope) {
  const key = ["store", envelope.store, "booking", data.idempotencyKey];
  const booked = (await kv.get(key)).value;
  if (booked) return booked;
  // A real carrier calls its courier's API here (its sandbox when data.test), passing the key along.
  const answer = {
    trackingNumber: `DEMO${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    carrier: "Demo Courier",
  };
  await kv.set(key, answer, { expireIn: 14 * 24 * 60 * 60 * 1000 });
  return answer;
}
