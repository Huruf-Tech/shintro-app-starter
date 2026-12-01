/**
 * The 8 lifecycle and privacy events every app subscribes to (post, no `fields`: they carry their
 * whole payload). `app/disabled` and `app/uninstalled` arrive even though the install is off.
 */
import type { TEnvelope } from "./index.ts";
import { eraseStore } from "../store.ts";

export async function lifecycle(_data: unknown, envelope: TEnvelope) {
  switch (envelope.topic) {
    case "app/installed": // set up: defaults are read lazily here (store.ts settingsOf)
    case "app/updated": // data.from: the version the store moved from; migrate here
    case "app/disabled": // stop work for the store (Shintro already stopped hooks, blocks and pixels)
    case "app/enabled": // resume
      console.log(`${envelope.topic} ${envelope.store}`);
      return;
    case "app/uninstalled":
    case "privacy/store-erase":
      // Delete everything held for the store.
      await eraseStore(envelope.store);
      return;
    case "privacy/customer-export":
    case "privacy/customer-erase":
      // data.customer { id, email, phone? } and data.orders: send the merchant what you hold about
      // them, or delete it. This app keeps nothing per customer, so there's nothing to do.
      return;
  }
}
