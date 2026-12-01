/**
 * tax/calculate (pre, the `tax` provider): the tax on each cart line and on shipping, at the rate the
 * merchant set for the shipping country (Settings screen). The merchant picks this app as a market's
 * tax provider in Settings › Apps & providers. A failure or late answer: Shintro's own tax takes over.
 *
 * Answer: { lines: [{ line, amount, rate?, title }], shipping?: { amount, rate?, title } }
 * Money is in the currency's minor units (cents); rates in basis points (1800 = 18%).
 * Only the cart's own line ids, each once; when prices include tax, a line's tax is at most its total.
 */
import type { TEnvelope } from "./index.ts";
import { settingsOf } from "../store.ts";

type TLine = { id: string; total: number; giftCard: boolean };

export async function calculateTax(
  data: {
    cart: { lines: TLine[]; shippingAddress?: { country: string }; customer?: { taxExempt: boolean } };
    shippingTotal: number;
    taxIncluded: boolean;
    company?: { taxExempt: boolean };
  },
  envelope: TEnvelope,
) {
  const { tax } = await settingsOf(envelope.store);
  const country = data.cart.shippingAddress?.country;
  const rate = tax.rates.find((r) => r.country === country)?.rate ?? tax.rates.find((r) => r.country === "*")?.rate;
  if (!rate || data.cart.customer?.taxExempt || data.company?.taxExempt) return { lines: [] };

  // Prices with tax inside: the tax part of the amount. Otherwise: the rate on top.
  const taxOf = (amount: number) =>
    Math.round(data.taxIncluded ? amount * rate / (10000 + rate) : amount * rate / 10000);
  return {
    // Gift cards aren't taxed when sold (they are when spent).
    lines: data.cart.lines.filter((line) => !line.giftCard).map((line) => ({
      line: line.id,
      amount: taxOf(line.total),
      rate,
      title: tax.title,
    })),
    ...(tax.shipping && data.shippingTotal > 0
      ? { shipping: { amount: taxOf(data.shippingTotal), rate, title: tax.title } }
      : {}),
  };
}
