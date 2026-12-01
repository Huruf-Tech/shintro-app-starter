/**
 * orders/paid (post): told after an order is paid. Here it writes back through the Admin API: an event
 * on the order's timeline and a tag (scope write_orders). Your own Admin API writes never call your
 * hooks back.
 */
import type { TEnvelope } from "./index.ts";
import { admin } from "../api.ts";

export async function orderPaid(data: { order: { id: string; number: number } }, envelope: TEnvelope) {
  const { id, number } = data.order;
  await admin(envelope.store, "POST", `/orders/${id}/events`, {
    message: `Starter app: order #${number} is paid${envelope.test ? " (test)" : ""}.`,
  });
  await admin(envelope.store, "POST", `/orders/${id}/tags`, { add: ["starter-app"] });
}
