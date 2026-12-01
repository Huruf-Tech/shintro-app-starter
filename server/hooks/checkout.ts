/**
 * Checkout's broadcast hooks: every app that subscribes is asked, within checkout's shared 3 s budget.
 *
 * - checkout/validate: allow, or block the order with a message the shopper sees (plain text). It gets
 *   this app's own checkout fields (app.json `checkoutFields`, drawn by Shintro) in `fields`, by key.
 * - discounts/calculate: this app's discounts for the cart; Shintro adds them to its own and its rules
 *   decide what combines. Goods discounts add up to at most the subtotal.
 */
import { say } from "./say.ts";

type TCart = { language?: string; subtotal: number; lines: { quantity: number; total: number; giftCard: boolean }[] };

export function validate(data: { cart: TCart; fields: Record<string, string> }) {
  const fields = data.fields ?? {};
  // A checkbox's value is "true" when ticked.
  if (fields.gift_wrap === "true" && !fields.gift_message?.trim()) {
    return {
      action: "block",
      message: say(data.cart.language, {
        en: "Add a gift message, or untick Gift wrap.",
        ar: "أضف رسالة الهدية، أو ألغِ اختيار تغليف الهدية.",
      }),
    };
  }
  return { action: "allow" };
}

/** 5% off the goods when the cart has 3 items or more (gift cards don't count). */
export function discounts(data: { cart: TCart }) {
  const goods = data.cart.lines.filter((line) => !line.giftCard);
  const count = goods.reduce((sum, line) => sum + line.quantity, 0);
  const amount = Math.floor(goods.reduce((sum, line) => sum + line.total, 0) * 5 / 100);
  if (count < 3 || amount <= 0) return { discounts: [] };
  return {
    discounts: [{
      title: say(data.cart.language, { en: "3 or more: 5% off", ar: "٣ قطع أو أكثر: خصم ٥٪" }),
      target: "order",
      amount,
      combines: true,
    }],
  };
}
