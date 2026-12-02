/** The store's settings: one document in the app's own `settings` collection. */
export type TSettings = {
  mode: "test" | "live";
  /** Example CRM's account id: plain, shown back on the screen. */
  accountId?: string;
  /** The secrets below, sealed together with `ctx.db.encrypt` (bound to this app and store). */
  sealed?: string;
};

/** What `sealed` holds: never sent back to a screen, never logged. */
export type TSecrets = {
  /** Example CRM's API key, for our calls to it. */
  apiKey?: string;
  /** The secret Example CRM signs its webhooks with. */
  webhookSecret?: string;
};

/** An order sent to Example CRM, kept to show on the screen (the last 20). */
export type TSent = {
  orderId: string;
  number: number;
  at: Date;
  /** "test": not sent (test mode); else Example CRM's answer. */
  status: "test" | "sent" | "failed";
};
