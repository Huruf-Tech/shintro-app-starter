/**
 * A card on the product page (app.json `embeds.dashboard`, target `product.sidebar`). Shintro draws the
 * card, titled with the app's name; this page fills its body (transparent background).
 *
 * Its edits join the page's own save bar: send `dirty` when something changes; when the merchant
 * clicks Save, Shintro saves the product first and sends `save` with its id in `context.ids` (a new
 * product's too), then waits up to 10 s for `saved` or `save-failed`. `discard`: reload.
 *
 * The value is the app's product metafield `care` (app.json `metafields`), written through the
 * Admin API (PUT /metafields) and read back from GET /products/:id (`metafields.care`).
 */
import { page } from "./page.ts";

export const productCard = () =>
  page({
    copy: {
      en: {
        care: "Care instructions",
        careHelp: "Saved with the product.",
        failed: "The care instructions couldn't be saved.",
      },
      ar: {
        care: "تعليمات العناية",
        careHelp: "تُحفظ مع المنتج.",
        failed: "تعذّر حفظ تعليمات العناية.",
      },
    },
    body: `<div style="padding:0 0 .25rem">
  <div class="field">
    <label for="care" data-t="care"></label>
    <textarea class="input" id="care" rows="3" maxlength="2000"></textarea>
    <p class="hint" data-t="careHelp"></p>
  </div>
</div>
<style>body{background:transparent}</style>`,
    script: `
const care = document.getElementById("care");
let loaded = "";
care.addEventListener("input", () => kit.send({ type: "dirty", dirty: care.value !== loaded }));

async function load() {
  const [product] = kit.context?.ids ?? []; // none on a new product
  if (!product) return;
  const data = await kit.api("/products/" + product + "/care").catch(() => ({ text: "" }));
  care.value = loaded = data.text;
}

kit.on("save", async (message) => {
  const [product] = message.context?.ids ?? [];
  try {
    await kit.api("/products/" + product + "/care", { method: "PUT", body: { text: care.value } });
    loaded = care.value;
    kit.send({ type: "saved", id: message.id });
  } catch (error) {
    kit.send({ type: "save-failed", id: message.id, message: kit.t("failed") });
  }
});
kit.on("discard", () => { care.value = loaded; kit.send({ type: "dirty", dirty: false }); });

let first = true;
kit.ready(() => { if (first && kit.context) { first = false; load(); } });
`,
  });
