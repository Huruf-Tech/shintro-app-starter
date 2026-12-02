import type { TWorkerApp } from "@/lib/apps/worker.ts";
import { sendOrder } from "./client.ts";
import { isLive, secretsOf, settingsOf } from "./settings.ts";
import type { TSent } from "./types.ts";

/** The last orders kept for the screen. */
const KEPT = 20;

/**
 * `orders/paid` (post): sends the order to Example CRM. Post hooks are queued and retried (1, 2, 5 … 120
 * minutes), so a failure Example CRM may recover from throws, and Shintro delivers it again; nothing runs in
 * the background (docs/apps-guide.md §18 "Long work"). In test mode it's only recorded.
 */
export const hooks: TWorkerApp["hooks"] = {
  "orders/paid": {
    post: async (input, ctx) => {
      const { order } = input;
      const settings = await settingsOf(ctx);
      const secrets = await secretsOf(ctx, settings);
      const live = isLive(settings, secrets) && !ctx.event.test;
      const sent = ctx.db.collection<TSent>("sent");
      // A retried delivery after a success: nothing to do (deliveries come at least once).
      if (await sent.findOne({ orderId: order.id, status: "sent" })) return;
      if (live) {
        await sendOrder(
          secrets.apiKey!,
          settings.accountId!,
          { id: order.id, number: order.number, total: order.total, currency: order.currency, email: order.email },
          ctx.signal,
        );
      }
      await sent.updateOne(
        { orderId: order.id },
        { $set: { orderId: order.id, number: order.number, at: new Date(), status: live ? "sent" : "test" } },
        { upsert: true },
      );
      // Only the last KEPT: the screen shows them, nothing else needs them.
      const old = await sent.find({}, { sort: { at: -1 }, skip: KEPT, projection: { _id: 1 } });
      if (old.length) await sent.deleteMany({ _id: { $in: old.map((item) => item._id) } });
      ctx.log.info(`Order #${order.number} ${live ? "sent to Example CRM" : "recorded (test mode)"}`);
    },
  },
};
