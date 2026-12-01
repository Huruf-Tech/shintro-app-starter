/**
 * A dialog from the order page's More actions menu (target `order.menu`) and from the orders list's
 * bulk bar (target `orders.bulk`, up to 250 selected ids). `init.context.ids` holds the order(s).
 * Adds an event to each order's timeline through the Admin API, then asks the page to reload and
 * closes the dialog.
 */
import { page } from "./page.ts";

export const orderNote = () =>
  page({
    copy: {
      en: {
        title: "Add a timeline note",
        count: "{count} orders selected",
        message: "Note",
        placeholder: "Called the customer about delivery.",
        cancel: "Cancel",
        add: "Add note",
        added: "Note added",
      },
      ar: {
        title: "إضافة ملاحظة إلى السجل",
        count: "{count} طلبات محددة",
        message: "الملاحظة",
        placeholder: "تم الاتصال بالعميل بشأن التوصيل.",
        cancel: "إلغاء",
        add: "إضافة الملاحظة",
        added: "تمت إضافة الملاحظة",
      },
    },
    body: `<main style="max-width:none;padding:1rem">
  <p class="muted" id="count" hidden></p>
  <div class="field">
    <label for="message" data-t="message"></label>
    <textarea class="input" id="message" rows="3" maxlength="500" data-t-placeholder="placeholder"></textarea>
  </div>
  <div class="row" style="justify-content:flex-end">
    <button type="button" class="btn outline" id="cancel" data-t="cancel"></button>
    <button type="button" class="btn" id="add" data-t="add"></button>
  </div>
</main>`,
    script: `
const $ = (id) => document.getElementById(id);
kit.ready(() => {
  kit.title(kit.t("title"));
  const ids = kit.context?.ids ?? [];
  $("count").hidden = ids.length < 2;
  $("count").textContent = kit.t("count", { count: ids.length });
});
$("cancel").addEventListener("click", () => kit.send({ type: "close" }));
$("add").addEventListener("click", async () => {
  const message = $("message").value.trim();
  if (!message) return $("message").setAttribute("aria-invalid", "true");
  $("add").disabled = true;
  try {
    await kit.api("/orders/events", { method: "POST", body: { ids: kit.context?.ids ?? [], message } });
    kit.toast(kit.t("added"));
    kit.send({ type: "reload" });
    kit.send({ type: "close" });
  } catch (error) {
    kit.toast(error.message, true);
    $("add").disabled = false;
  }
});
`,
  });
