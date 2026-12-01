/**
 * The app's server: one origin (package/app.json "url") for everything Shintro calls or loads.
 *
 *   POST /hooks/<topic>            hooks (signed)                         hooks/index.ts
 *   GET  /screens/…                dashboard screens, cards and dialogs   screens/*.ts
 *   *    /api/…                    the screens' API (ID token)            screens/api.ts
 *   GET  /checkout/payment         Demo Pay's fields on checkout          screens/checkout-payment.ts
 *   POST /checkout/confirm         …and its payment
 *   GET|POST /pay/:store/:session  Demo Pay's own page (the redirect)     screens/pay.ts
 *   *    /proxy/…                  the app proxy (signed)                 proxy.ts
 *   POST /pixel                    the pixel's events                     package/pixels/events.js
 *   GET  /static/…                 kit.css, kit.js, fonts
 */
import { serveDir } from "@std/http/file-server";
import { config } from "./config.ts";
import { hooks } from "./hooks/index.ts";
import { pendingPayment, settle } from "./hooks/payments.ts";
import { proxy } from "./proxy.ts";
import { screenApi } from "./screens/api.ts";
import { settingsScreen } from "./screens/settings.ts";
import { productCard } from "./screens/product-card.ts";
import { orderNote } from "./screens/order-note.ts";
import { checkoutPayment } from "./screens/checkout-payment.ts";
import { rateOptions } from "./screens/rate-options.ts";
import { pay } from "./screens/pay.ts";

const STATIC = new URL("./static", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

Deno.serve({ port: config.port }, async (req) => {
  const { pathname: path } = new URL(req.url);
  try {
    if (path.startsWith("/hooks/") && req.method === "POST") return await hooks(req);
    if (path.startsWith("/api/")) return await screenApi(req, path);
    if (path.startsWith("/proxy/")) return await proxy(req, path);

    if (path === "/screens/settings") return settingsScreen();
    if (path === "/screens/product-card") return productCard();
    if (path === "/screens/order-note") return orderNote();
    if (path === "/checkout/payment") return checkoutPayment();
    if (path === "/checkout/options") return rateOptions();
    if (path === "/checkout/confirm" && req.method === "POST") return await confirmEmbedded(req);
    const payPath = path.match(/^\/pay\/([^/]+)\/([^/]+)$/);
    if (payPath) return await pay(req, payPath[1], payPath[2]);

    if (path === "/pixel" && req.method === "POST") {
      // Sent from the pixel's sandbox with no-cors: log it (store it, forward it to your analytics …).
      console.log("pixel", (await req.text()).slice(0, 500));
      return new Response(null, { status: 204 });
    }
    if (path.startsWith("/static/")) {
      const res = await serveDir(req, { fsRoot: STATIC, urlRoot: "static", quiet: true });
      // Screens are an opaque origin: their font requests are cross-origin.
      res.headers.set("Access-Control-Allow-Origin", "*");
      return res;
    }
    if (path === "/") return new Response(`${config.handle} is running.`);
    return new Response("Not found", { status: 404 });
  } catch (error) {
    console.error(req.method, path, error);
    return Response.json({ error: "Something went wrong." }, { status: 500 });
  }
});

/**
 * Checkout's frame took the card (screens/checkout-payment.ts). Demo only: a real gateway confirms
 * the payment with its own API, and its webhook to your server resolves the session.
 */
async function confirmEmbedded(req: Request) {
  const input = await req.json().catch(() => ({}));
  const { store, session, card } = input as { store?: string; session?: string; card?: string };
  const ID = /^[0-9a-f]{24}$/;
  if (!ID.test(store ?? "") || !ID.test(session ?? "")) return Response.json({ status: "failed" }, { status: 400 });
  const payment = await pendingPayment(store!, session!);
  if (!payment) return Response.json({ status: "failed" });
  // A decline leaves the session pending: the shopper can try another card on the same order.
  if (card !== "4242424242424242") return Response.json({ status: "failed" });
  // A payment exists only if payments/start took the session (test, or live with "live demo" on).
  await settle(store!, session!, true);
  return Response.json({ status: "succeeded" });
}
