/**
 * Every hook Shintro sends lands here (each webhook's `path` in app.json is /hooks/<topic>; the
 * signed envelope's topic picks the handler).
 *
 * - pre hooks: answer 200 with JSON that fits the hook's answer schema exactly, within its timeout
 *   (2 s; payments and booking 15 s). A broadcast pre hook that throws answers its safe fallback
 *   instead, so the shopper's step goes on. A provider that throws answers 500: its contract decides
 *   (tax and shipping: Shintro's built-in takes over; payments: the step is refused).
 * - post hooks: at least once, in any order. Answer 2xx at once, then work; drop repeats by the
 *   delivery id.
 */
import { config } from "../config.ts";
import { verifyHook } from "../shintro.ts";
import { firstTime } from "../store.ts";
import { calculateTax } from "./tax.ts";
import { discounts, validate } from "./checkout.ts";
import { check, confirm, refund, start } from "./payments.ts";
import { book, bookTransfer, cancelTransfer, quoteTransfer, rates } from "./shipping.ts";
import { orderPaid } from "./orders.ts";
import { lifecycle } from "./lifecycle.ts";

export type TEnvelope = {
  /** The delivery's id: the same on every retry. */
  id: string;
  topic: string;
  phase: "pre" | "post";
  version: string;
  /** The store's id (24 hex). */
  store: string;
  occurredAt: string;
  /** A test-mode install or Send test event: do nothing real. */
  test: boolean;
  recordVersion?: string;
  // deno-lint-ignore no-explicit-any
  data: any;
};
// deno-lint-ignore no-explicit-any
type THandler = (data: any, envelope: TEnvelope) => unknown;

const PRE: Record<string, { handle: THandler; fallback?: unknown }> = {
  // Providers (one app per job, chosen by the merchant).
  "tax/calculate": { handle: calculateTax },
  "shipping/rates": { handle: rates },
  "shipping/book": { handle: book },
  "shipping/quote-transfer": { handle: quoteTransfer },
  "shipping/book-transfer": { handle: bookTransfer },
  "shipping/cancel-transfer": { handle: cancelTransfer },
  "payments/start": { handle: start },
  "payments/confirm": { handle: confirm },
  "payments/check": { handle: check },
  "payments/refund": { handle: refund },
  // Broadcasts (every subscribed app): never block a shopper because of a bug of ours.
  "checkout/validate": { handle: validate, fallback: { action: "allow" } },
  "discounts/calculate": { handle: discounts, fallback: { discounts: [] } },
};

const POST: Record<string, THandler> = {
  "orders/paid": orderPaid,
  "app/installed": lifecycle,
  "app/updated": lifecycle,
  "app/disabled": lifecycle,
  "app/enabled": lifecycle,
  "app/uninstalled": lifecycle,
  "privacy/customer-export": lifecycle,
  "privacy/customer-erase": lifecycle,
  "privacy/store-erase": lifecycle,
};

const DAY = 24 * 60 * 60 * 1000;

export async function hooks(req: Request): Promise<Response> {
  const body = await verifyHook(req, config.secret);
  if (body === null) return new Response("Bad signature", { status: 401 });
  const envelope: TEnvelope = JSON.parse(body);

  if (envelope.phase === "pre") {
    const hook = PRE[envelope.topic];
    if (!hook) return Response.json({ error: `No handler for ${envelope.topic}` }, { status: 404 });
    try {
      return Response.json(await hook.handle(envelope.data, envelope));
    } catch (error) {
      console.error(`pre ${envelope.topic}`, error);
      if (hook.fallback) return Response.json(hook.fallback);
      return Response.json({ error: "failed" }, { status: 500 });
    }
  }

  const handle = POST[envelope.topic];
  // A retry of a delivery we already took: answer 200 again, do nothing.
  if (!handle || !(await firstTime(["seen", envelope.id], DAY))) return new Response(null, { status: 200 });
  // ponytail: work runs after answering, in this process; a crash loses it (Shintro won't retry a 200).
  // For work that must happen, put it on a queue here (Deno KV's enqueue, a jobs table …).
  Promise.resolve(handle(envelope.data, envelope)).catch((error) => console.error(`post ${envelope.topic}`, error));
  return new Response(null, { status: 200 });
}

