import z from "zod";
import type { TContext } from "@/lib/apps/worker.ts";
import type { TSecrets, TSettings } from "./types.ts";

/**
 * What the merchant enters, per store (docs/apps-guide.md §18 "Settings and credentials"): an internal app
 * has no env and no account of Shintro's; every key is the merchant's own. Plain values are fields; the
 * secrets are sealed together with `ctx.db.encrypt`, and opened only to call Example CRM.
 */

export const settingsOf = async (ctx: TContext): Promise<TSettings> =>
  (await ctx.db.collection<TSettings>("settings").findOne({}, { projection: { _id: 0, tenant: 0 } })) ??
    { mode: "test" };

export const secretsOf = async (ctx: TContext, settings: TSettings): Promise<TSecrets> =>
  settings.sealed ? JSON.parse(await ctx.db.decrypt(settings.sealed)) as TSecrets : {};

/** Live only once every value it needs is there. */
export const isLive = (settings: TSettings, secrets: TSecrets) =>
  settings.mode === "live" && !!settings.accountId && !!secrets.apiKey && !!secrets.webhookSecret;

/** The screen's save: an empty or absent secret keeps the saved one. */
export const $settingsInput = z.strictObject({
  mode: z.enum(["test", "live"]),
  accountId: z.string().trim().regex(/^[A-Za-z0-9_-]{0,64}$/, "Use the account id from Example CRM.").optional(),
  apiKey: z.string().trim().max(200).optional(),
  webhookSecret: z.string().trim().max(200).optional(),
});

/** Saves the settings, sealing the secrets; an error message for the screen when live is missing a value. */
export async function saveSettings(ctx: TContext, input: z.output<typeof $settingsInput>) {
  const saved = await settingsOf(ctx);
  const secrets = await secretsOf(ctx, saved);
  if (input.apiKey) secrets.apiKey = input.apiKey;
  if (input.webhookSecret) secrets.webhookSecret = input.webhookSecret;
  const next: TSettings = {
    mode: input.mode,
    ...(input.accountId ?? saved.accountId ? { accountId: input.accountId ?? saved.accountId } : {}),
    ...(Object.values(secrets).some(Boolean) ? { sealed: await ctx.db.encrypt(JSON.stringify(secrets)) } : {}),
  };
  if (next.mode === "live" && !isLive(next, secrets)) return { error: "missing" as const };
  await ctx.db.collection<TSettings>("settings").updateOne({}, { $set: next }, { upsert: true });
  return { ok: true as const };
}

/** The screen sees whether each secret is set, never the secret. */
export async function publicSettings(ctx: TContext) {
  const settings = await settingsOf(ctx);
  const secrets = await secretsOf(ctx, settings);
  return {
    mode: settings.mode,
    accountId: settings.accountId ?? "",
    apiKeySet: !!secrets.apiKey,
    webhookSecretSet: !!secrets.webhookSecret,
    live: isLive(settings, secrets),
  };
}

/** `app/uninstalled` and `privacy/store-erase`: everything the app keeps for the store. */
export const eraseStore = async (_input: unknown, ctx: TContext) => {
  await Promise.all([
    ctx.db.collection("settings").deleteMany(),
    ctx.db.collection("sent").deleteMany(),
  ]);
};
