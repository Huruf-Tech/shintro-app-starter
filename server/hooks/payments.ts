/**
 * The `payments` provider: "Demo Pay", a pretend gateway that shows the whole flow without moving
 * money. The merchant links it in Settings › Apps & providers (or Settings › Checkout); checkout lists it for orders in
 * one of `provides[].currencies` (app.json).
 *
 * 1. payments/start: Shintro saved the order and a pending session. Send the shopper to pay
 *    (`redirect` to a page on your origin or a `checkoutOrigins` one, or `post` a form), or, when
 *    checkout pays in your frame (`embedded: true`), answer `embedded` with what the frame needs.
 * 2. The gateway tells your server it's paid → POST /payments/sessions/:id/resolve (or /reject).
 * 3. The shopper comes back to returnUrl → payments/confirm: check with your gateway, never trust
 *    the address's params.
 * 4. No answer after 60 minutes → payments/check every 5 minutes, up to 24 hours.
 * 5. payments/refund: once per idempotencyKey (the same key comes again on a retry).
 *
 * Demo Pay refuses live sessions unless the merchant switched "live demo" on (a development store
 * only: it would mark real orders paid). Checkout embeds don't show in test mode, so trying the
 * embedded fields needs a live install on a development store.
 */
import type { TEnvelope } from "./index.ts";
import { config } from "../config.ts";
import { admin } from "../api.ts";
import { kv, settingsOf } from "../store.ts";
import { say } from "./say.ts";

type TSession = { id: string; amount: number; currency: string; test: boolean };
export type TPayment = {
  amount: number;
  currency: string;
  status: "pending" | "paid" | "failed";
  reference: string;
  returnUrl: string;
};

const paymentKey = (store: string, session: string) => ["store", store, "payment", session];
const DAYS_3 = 3 * 24 * 60 * 60 * 1000;

export async function start(
  data: { session: TSession; returnUrl: string; language: string; embedded?: boolean },
  envelope: TEnvelope,
) {
  const { session } = data;
  if (!session.test && !(await settingsOf(envelope.store)).liveDemo) {
    return {
      action: "fail",
      message: say(data.language, { en: "Demo Pay only takes test payments.", ar: "Demo Pay يقبل المدفوعات التجريبية فقط." }),
    };
  }
  const reference = `demo_${session.id}`;
  const payment: TPayment = {
    amount: session.amount,
    currency: session.currency,
    status: "pending",
    reference,
    returnUrl: data.returnUrl,
  };
  await kv.set(paymentKey(envelope.store, session.id), payment, { expireIn: DAYS_3 });
  // Checkout's frame takes the payment (server/screens/checkout-payment.ts). Up to 10 strings, and
  // they reach the shopper's browser: a gateway's client secret, never your secret key.
  if (data.embedded) return { action: "embedded", data: { store: envelope.store, session: session.id }, reference };
  return { action: "redirect", url: `${config.url}/pay/${envelope.store}/${session.id}`, reference };
}

async function statusOf(store: string, session: string) {
  const payment = (await kv.get<TPayment>(paymentKey(store, session))).value;
  if (payment?.status === "paid") return { status: "paid", reference: payment.reference };
  if (payment?.status === "failed") return { status: "failed" };
  return { status: "pending" };
}

export const confirm = (data: { session: { id: string } }, envelope: TEnvelope) => statusOf(envelope.store, data.session.id);
export const check = confirm;

export async function refund(data: { amount: number; idempotencyKey: string }, envelope: TEnvelope) {
  const key = ["store", envelope.store, "refund", data.idempotencyKey];
  const done = (await kv.get(key)).value;
  if (done) return done;
  // A real gateway refunds here, passing idempotencyKey; "pending" + POST /refunds/:key/resolve when it's slow.
  const answer = { status: "done", reference: `demo_re_${crypto.randomUUID().slice(0, 8)}`, amount: data.amount };
  // Keep the key at least 20 hours (Shintro retries with it until then).
  await kv.set(key, answer, { expireIn: DAYS_3 });
  return answer;
}

/**
 * The gateway's side: the shopper paid or declined (on /pay, or in checkout's frame). Settles the
 * session through the Admin API (idempotent) and gives where the shopper goes next.
 */
export async function settle(store: string, session: string, paid: boolean): Promise<string | null> {
  const key = paymentKey(store, session);
  const payment = (await kv.get<TPayment>(key)).value;
  if (!payment) return null;
  if (payment.status === "pending") {
    await kv.set(key, { ...payment, status: paid ? "paid" : "failed" }, { expireIn: DAYS_3 });
  }
  try {
    const answer = await admin<{ returnTo?: string }>(
      store,
      "POST",
      `/payments/sessions/${session}/${paid ? "resolve" : "reject"}`,
      paid
        ? { reference: payment.reference, amount: payment.amount, currency: payment.currency }
        : { message: "Declined on Demo Pay." },
    );
    return answer.returnTo ?? payment.returnUrl;
  } catch (error) {
    // payments/confirm still answers from what's saved when the shopper lands on the order page.
    console.error("settle", error);
    return payment.returnUrl;
  }
}

export const pendingPayment = async (store: string, session: string) => {
  const payment = (await kv.get<TPayment>(paymentKey(store, session))).value;
  return payment?.status === "pending" ? payment : null;
};
