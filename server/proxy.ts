/**
 * The app proxy (app.json `"proxy": true`): a shopper's request to
 * https://<store>/apps/<handle>/<path> reaches this server at /proxy/<path>, signed by Shintro with the
 * store and the signed-in customer (with read_customers; "" otherwise). Block scripts call it on the
 * store's own origin. Answer within 5 s, up to 1 MB; it's served as data (never runs as a page).
 */
import { config } from "./config.ts";
import { verifyProxy } from "./shintro.ts";
import { firstTime, settingsOf } from "./store.ts";

export async function proxy(req: Request, path: string): Promise<Response> {
  const signed = await verifyProxy(req, config.secret, config.handle);
  // A request id seen before is a replay.
  if (!signed || !(await firstTime(["proxy", signed.requestId], 10 * 60 * 1000))) {
    return new Response("Bad signature", { status: 401 });
  }
  if (path === "/proxy/hello" && req.method === "GET") {
    const { banner } = await settingsOf(signed.store);
    return Response.json({ banner, signedIn: signed.customer !== "" }, { headers: { "Cache-Control": "no-store" } });
  }
  return Response.json({ error: "Not found" }, { status: 404 });
}
