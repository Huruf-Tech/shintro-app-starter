import type { TWorkerApp } from "@/lib/apps/worker.ts";
import { signedByCrm } from "./client.ts";
import { secretsOf, settingsOf } from "./settings.ts";

/**
 * Example CRM's webhooks, at `https://shintro.com/hooks/in/example-crm/<install id>/crm` (the merchant pastes
 * it into Example CRM; the settings screen shows it). Shintro only routes: the app checks Example CRM's
 * signature itself, with the merchant's sealed webhook secret. A "contacted" event adds a line to the order's
 * timeline through the Admin API (`write_orders`).
 */
export const endpoints: TWorkerApp["endpoints"] = {
  crm: async (req, ctx) => {
    if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
    const body = await req.text();
    const secrets = await secretsOf(ctx, await settingsOf(ctx));
    if (
      !secrets.webhookSecret || !(await signedByCrm(secrets.webhookSecret, body, req.headers.get("X-Crm-Signature")))
    ) {
      return new Response("Unauthorized", { status: 401 });
    }
    let event: { type?: unknown; orderId?: unknown; agent?: unknown };
    try {
      event = JSON.parse(body);
    } catch {
      return new Response("Bad request", { status: 400 });
    }
    if (event.type === "contacted" && typeof event.orderId === "string" && /^[a-f0-9]{24}$/.test(event.orderId)) {
      const agent = typeof event.agent === "string" ? event.agent.slice(0, 60) : "someone";
      await ctx.api.post(`/orders/${event.orderId}/events`, {
        message: `Example CRM: ${agent} contacted the customer.`,
      });
    }
    return new Response("ok");
  },
};
