/**
 * The app's own data, in Deno KV (a file locally; managed on Deno Deploy). Everything a store owns
 * sits under ["store", <store id>, …], so privacy/store-erase deletes it with one prefix.
 *
 * Swap for your database (Postgres, MongoDB …) when you outgrow it: only this file knows.
 */

export const kv = await Deno.openKv(Deno.env.get("KV_PATH") || undefined);

/** True the first time a key is seen within `ms` (dedupes post-hook deliveries and proxy request ids). */
export async function firstTime(key: Deno.KvKey, ms: number) {
  const result = await kv.atomic().check({ key, versionstamp: null }).set(key, true, { expireIn: ms }).commit();
  return result.ok;
}

/** What the merchant sets on the app's Settings screen. */
export type TSettings = {
  /** tax/calculate: a rate per shipping country, in basis points (1800 = 18%); "*" for every other. */
  tax: { rates: { country: string; rate: number }[]; title: string; shipping: boolean };
  /** shipping/rates: one flat rate, in one currency's minor units. */
  shipping: { name: string; currency: string; price: number; minDays: number; maxDays: number };
  /** Shown by the storefront block and embed: sent to Shintro as install data (`app.settings` in Liquid). */
  banner: string;
  /** Checkout embeds: Demo Pay's fields under its method at checkout (PUT /checkout). */
  payOnCheckout: boolean;
  /** Demo Pay takes live (non-test) sessions: only on a development store. */
  liveDemo: boolean;
};

export const DEFAULTS: TSettings = {
  tax: { rates: [], title: "VAT", shipping: true },
  shipping: { name: "Standard", currency: "USD", price: 500, minDays: 2, maxDays: 5 },
  banner: "Free returns within 30 days",
  payOnCheckout: false,
  liveDemo: false,
};

export async function settingsOf(store: string): Promise<TSettings> {
  const saved = (await kv.get<Partial<TSettings>>(["store", store, "settings"])).value;
  return { ...DEFAULTS, ...saved };
}

export const saveSettings = (store: string, settings: TSettings) => kv.set(["store", store, "settings"], settings);

/** Checks a Settings screen's PUT: the settings, or what's wrong. */
export function parseSettings(input: unknown): TSettings | string {
  const s = input as TSettings;
  const int = (n: unknown, min: number, max: number) => Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
  const text = (t: unknown, max: number) => typeof t === "string" && t.trim().length > 0 && t.length <= max;
  if (!s || typeof s !== "object" || !s.tax || !s.shipping) return "Send the whole settings object.";
  if (!Array.isArray(s.tax.rates) || s.tax.rates.length > 250) return "Up to 250 tax rates.";
  for (const rate of s.tax.rates) {
    if (!/^([A-Z]{2}|\*)$/.test(rate?.country)) return "A country is two capital letters (PK, AE), or *.";
    if (!int(rate.rate, 0, 10000)) return "A rate is between 0% and 100%.";
  }
  if (new Set(s.tax.rates.map((rate) => rate.country)).size !== s.tax.rates.length) return "Each country once.";
  if (!text(s.tax.title, 60) || typeof s.tax.shipping !== "boolean") return "Name the tax (up to 60 characters).";
  const ship = s.shipping;
  if (!text(ship.name, 100) || !/^[A-Z]{3}$/.test(ship.currency) || !int(ship.price, 0, 1e12)) {
    return "Give the shipping rate a name, a currency (USD) and a price.";
  }
  if (!int(ship.minDays, 0, 365) || !int(ship.maxDays, ship.minDays, 365)) return "Delivery days: the fewest first.";
  if (typeof s.banner !== "string" || s.banner.length > 200) return "The banner is up to 200 characters.";
  if (typeof s.payOnCheckout !== "boolean" || typeof s.liveDemo !== "boolean") return "Send the switches as true or false.";
  return {
    tax: { rates: s.tax.rates.map(({ country, rate }) => ({ country, rate })), title: s.tax.title.trim(), shipping: s.tax.shipping },
    shipping: { name: ship.name.trim(), currency: ship.currency, price: ship.price, minDays: ship.minDays, maxDays: ship.maxDays },
    banner: s.banner.trim(),
    payOnCheckout: s.payOnCheckout,
    liveDemo: s.liveDemo,
  };
}

/** Deletes everything held for a store (app/uninstalled, privacy/store-erase). */
export async function eraseStore(store: string) {
  for await (const entry of kv.list({ prefix: ["store", store] })) await kv.delete(entry.key);
}
