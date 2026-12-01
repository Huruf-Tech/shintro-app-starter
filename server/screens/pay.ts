/**
 * Demo Pay's own payment page: where payments/start's `redirect` sends the shopper (a real gateway's
 * hosted page stands here). Pay or Decline settles the session through the Admin API, then sends the
 * shopper back to the order page, where Shintro asks payments/confirm.
 */
import { pendingPayment, settle } from "../hooks/payments.ts";
import { page } from "./page.ts";

const ID = /^[0-9a-f]{24}$/;

export async function pay(req: Request, store: string, session: string): Promise<Response> {
  if (!ID.test(store) || !ID.test(session)) return new Response("Not found", { status: 404 });
  if (req.method === "POST") {
    const form = await req.formData();
    const to = await settle(store, session, form.get("action") === "pay");
    return to ? Response.redirect(to, 303) : new Response("Not found", { status: 404 });
  }
  const payment = await pendingPayment(store, session);
  if (!payment) return new Response("This payment is closed.", { status: 410 });
  return page({
    // A top-level page, not framed by anyone.
    frameAncestors: "'none'",
    copy: {
      en: { title: "Demo Pay", lead: "A pretend gateway: no money moves.", pay: "Pay", decline: "Decline" },
      ar: { title: "Demo Pay", lead: "بوابة دفع تجريبية: لا تنتقل أي أموال.", pay: "ادفع", decline: "رفض" },
    },
    body: `<main style="max-width:26rem;padding-top:4rem">
  <form class="card" method="post">
    <div class="card-header"><h1 data-t="title"></h1><p class="card-description" data-t="lead"></p></div>
    <div class="card-content"><p style="font-size:1.75rem;font-weight:700" id="amount"></p></div>
    <div class="card-footer">
      <button class="btn outline" name="action" value="decline" data-t="decline"></button>
      <button class="btn" name="action" value="pay" data-t="pay"></button>
    </div>
  </form>
</main>`,
    script: `kit.lang = navigator.language.split("-")[0];
kit.ready(() => { document.getElementById("amount").textContent = kit.money(${payment.amount}, ${JSON.stringify(payment.currency)}); });`,
  });
}
