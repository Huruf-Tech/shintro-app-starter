/**
 * The screens' API (/api/…), called by kit.api() with the screen's ID token in X-Shintro-Id-Token.
 * The token's `dest` is the store: trust it, never a store id sent by the page.
 *
 * Screens run as an opaque origin (sandboxed, no allow-same-origin), so their requests here are
 * cross-origin (Origin: null): answer CORS, and never use cookies.
 */
import { config } from "../config.ts";
import { admin, ApiError } from "../api.ts";
import { verifyIdToken } from "../shintro.ts";
import { parseSettings, saveSettings, settingsOf } from "../store.ts";
import { reportDelivery } from "../hooks/shipping.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE",
  "Access-Control-Allow-Headers": "Content-Type, X-Shintro-Id-Token",
  "Access-Control-Max-Age": "600",
};
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: CORS });
const ID = /^[0-9a-f]{24}$/;

export async function screenApi(req: Request, path: string): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const claims = await verifyIdToken(req.headers.get("X-Shintro-Id-Token") ?? "", config.secret, config.handle);
  if (!claims) return json({ error: "Your session ended. Reload the page." }, 401);
  const store = claims.dest;
  const body = () => req.json().catch(() => null);

  try {
    if (path === "/api/settings" && req.method === "GET") return json(await settingsOf(store));
    if (path === "/api/settings" && req.method === "PUT") {
      const settings = parseSettings(await body());
      if (typeof settings === "string") return json({ error: settings }, 400);
      await saveSettings(store, settings);
      // Install data: blocks, embeds and pixels read it as app.settings / shintro.settings. Public: no secrets.
      await admin(store, "PUT", "/install-data", { banner: settings.banner });
      // Checkout embeds: which targets are on, and their public config (sent to the frame's init).
      // Demo Pay's card fields, and the courier's delivery-time options under its rate (shipping.rate).
      await admin(store, "PUT", "/checkout", {
        on: [...(settings.payOnCheckout ? ["payment.method"] : []), "shipping.rate"],
        config: {},
      });
      return json(settings);
    }

    const care = path.match(/^\/api\/products\/([0-9a-f]{24})\/care$/);
    if (care && req.method === "GET") {
      const product = await admin<{ metafields?: { care?: string } }>(store, "GET", `/products/${care[1]}`);
      return json({ text: product.metafields?.care ?? "" });
    }
    if (care && req.method === "PUT") {
      const text = (await body())?.text;
      if (typeof text !== "string" || text.length > 2000) return json({ error: "Up to 2,000 characters." }, 400);
      await admin(store, "PUT", "/metafields", { owner: "product", id: care[1], key: "care", value: text.trim() || null });
      return json({ text });
    }

    // Demo: send a delivery update for a shipment this app booked (a real app does this from its
    // courier's webhook or a tracking poll, not from a screen).
    if (path === "/api/deliveries" && req.method === "POST") {
      const input = await body();
      const statuses = ["in_transit", "out_for_delivery", "delivered", "failed", "returned", "on_hold", "cancelled"];
      const tracking = typeof input?.trackingNumber === "string" ? input.trackingNumber.trim() : "";
      if (!tracking || tracking.length > 100 || !statuses.includes(input?.status)) {
        return json({ error: "Give a tracking number and a status." }, 400);
      }
      const message = typeof input?.message === "string" ? input.message.trim().slice(0, 500) : "";
      return json(
        await reportDelivery(store, tracking, {
          id: crypto.randomUUID(),
          status: input.status,
          ...(message ? { message } : {}),
        }),
      );
    }

    if (path === "/api/orders/events" && req.method === "POST") {
      const input = await body();
      const ids: unknown[] = Array.isArray(input?.ids) ? input.ids : [];
      const message = typeof input?.message === "string" ? input.message.trim() : "";
      if (!ids.length || ids.length > 250 || !ids.every((id) => typeof id === "string" && ID.test(id))) {
        return json({ error: "Pick up to 250 orders." }, 400);
      }
      if (!message || message.length > 500) return json({ error: "Write a note (up to 500 characters)." }, 400);
      // ponytail: one call per order, in sequence (240 calls a minute per store); a queue for big batches.
      for (const id of ids) await admin(store, "POST", `/orders/${id}/events`, { message });
      return json({ ok: true });
    }
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status === 429 ? 429 : 502);
    console.error(req.method, path, error);
    return json({ error: "Couldn't reach Shintro. Try again." }, 502);
  }
  return json({ error: "Not found" }, 404);
}
