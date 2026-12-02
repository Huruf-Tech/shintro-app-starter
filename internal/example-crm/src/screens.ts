import type { TWorkerApp } from "@/lib/apps/worker.ts";
import { apiPath, json, screenPage } from "@/apps/_shared/screen.ts";
import { $settingsInput, publicSettings, saveSettings } from "./settings.ts";
import type { TSent } from "./types.ts";

/**
 * The settings screen's API (`/apps/example-crm/api/…`, with the staff member's ID token): `GET` and
 * `PUT /settings`, and `GET /sent` (the last orders sent). Secrets go in, never out.
 */
export const screenApi: TWorkerApp["screenApi"] = async (req, ctx) => {
  const path = apiPath(req);
  if (path === "/settings" && req.method === "GET") return json(await publicSettings(ctx));
  if (path === "/settings" && req.method === "PUT") {
    const parsed = $settingsInput.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      // Which field, so the screen says what's wrong under it.
      return json({ error: issue?.message ?? "invalid", field: issue?.path[0] }, 400);
    }
    const saved = await saveSettings(ctx, parsed.data);
    return "error" in saved ? json(saved, 400) : json(await publicSettings(ctx));
  }
  if (path === "/sent" && req.method === "GET") {
    const sent = await ctx.db.collection<TSent>("sent").find({}, {
      sort: { at: -1 },
      limit: 20,
      projection: { _id: 0, tenant: 0 },
    });
    return json({ results: sent });
  }
  return json({ error: "Not found." }, 404);
};

/**
 * The settings screen, on the screen kit (it looks like the dashboard: never styles of its own). Every value
 * from the API is written with `h()` (text only).
 */
export const settingsScreen = () =>
  screenPage({
    copy: {
      en: {
        title: "Example CRM",
        subtitle: "Sends each paid order to Example CRM. Test mode records them here without sending.",
        mode: "Mode",
        test: "Test",
        live: "Live",
        account: "Connection",
        accountId: "Account id",
        apiKey: "API key",
        webhookSecret: "Webhook signing secret",
        secretSet: "Saved. Leave empty to keep it.",
        webhook: "Webhook address",
        webhookHint: "Paste it into Example CRM › Settings › Webhooks.",
        copy: "Copy",
        copied: "Copied",
        save: "Save",
        saved: "Settings saved",
        missing: "Live mode needs the account id, the API key and the webhook secret.",
        sent: "Last orders",
        empty: "No orders yet",
        emptyHelp: "Paid orders show here as they're sent.",
        statusSent: "Sent",
        statusTest: "Test",
        statusFailed: "Failed",
        error: "Something went wrong. Try again.",
      },
      ar: {
        title: "Example CRM",
        subtitle: "يرسل كل طلب مدفوع إلى Example CRM. وضع الاختبار يسجّلها هنا دون إرسال.",
        mode: "الوضع",
        test: "اختبار",
        live: "مباشر",
        account: "الاتصال",
        accountId: "معرّف الحساب",
        apiKey: "مفتاح API",
        webhookSecret: "سر توقيع Webhook",
        secretSet: "محفوظ. اتركه فارغًا للإبقاء عليه.",
        webhook: "عنوان Webhook",
        webhookHint: "الصقه في Example CRM › الإعدادات › Webhooks.",
        copy: "نسخ",
        copied: "تم النسخ",
        save: "حفظ",
        saved: "تم حفظ الإعدادات",
        missing: "الوضع المباشر يحتاج معرّف الحساب ومفتاح API وسر Webhook.",
        sent: "آخر الطلبات",
        empty: "لا طلبات بعد",
        emptyHelp: "تظهر الطلبات المدفوعة هنا عند إرسالها.",
        statusSent: "مُرسل",
        statusTest: "اختبار",
        statusFailed: "فشل",
        error: "حدث خطأ ما. حاول مرة أخرى.",
      },
    },
    body: `<main>
  <div class="head"><div class="stack"><h1 data-t="title"></h1><p data-t="subtitle"></p></div></div>
  <section class="card">
    <div class="card-header"><h2 class="card-title" data-t="mode"></h2></div>
    <div class="card-content"><div class="seg" role="group" id="mode"><button type="button" data-mode="test" data-t="test"></button><button type="button" data-mode="live" data-t="live"></button></div></div>
  </section>
  <section class="card">
    <div class="card-header"><h2 class="card-title" data-t="account"></h2></div>
    <div class="card-content stack">
      <div class="field"><label for="accountId" data-t="accountId"></label><input class="input" id="accountId" autocomplete="off" maxlength="64" dir="ltr"></div>
      <div class="field"><label for="apiKey" data-t="apiKey"></label><input class="input" id="apiKey" type="password" autocomplete="off" maxlength="200"><p class="hint" id="apiKeySet" data-t="secretSet" hidden></p></div>
      <div class="field"><label for="webhookSecret" data-t="webhookSecret"></label><input class="input" id="webhookSecret" type="password" autocomplete="off" maxlength="200"><p class="hint" id="webhookSecretSet" data-t="secretSet" hidden></p></div>
      <div class="field"><label for="webhook" data-t="webhook"></label><div class="copy"><input class="input" id="webhook" readonly dir="ltr"><button type="button" class="btn outline" id="copyWebhook" data-t="copy"></button></div><p class="hint" data-t="webhookHint"></p></div>
    </div>
    <div class="card-footer"><button type="button" class="btn" id="save" data-t="save"></button></div>
  </section>
  <section class="card">
    <div class="card-header"><h2 class="card-title" data-t="sent"></h2></div>
    <ul class="list" id="sent" aria-busy="true"><li><div class="skeleton" style="width:100%"></div></li></ul>
  </section>
</main>`,
    script: `
const $ = (id) => document.getElementById(id);
const TONE = { sent: "success", test: "outline", failed: "destructive" };
let state = null;
let mode = "test";
let sent = null;
function draw() {
  document.title = kit.t("title");
  kit.title(kit.t("title"));
  document.querySelectorAll("#mode button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
  if (state) {
    $("apiKeySet").hidden = !state.apiKeySet;
    $("webhookSecretSet").hidden = !state.webhookSecretSet;
  }
  if (!sent) return;
  $("sent").removeAttribute("aria-busy");
  $("sent").replaceChildren(...(sent.length
    ? sent.map((row) => h("li", {},
        h("span", {}, "#" + row.number),
        h("span", { className: "muted" }, kit.date(row.at)),
        h("span", { className: "badge " + (TONE[row.status] || "outline") }, kit.t("status" + row.status[0].toUpperCase() + row.status.slice(1)))))
    : [h("li", { style: "display:block" }, h("div", { className: "empty" }, h("strong", {}, kit.t("empty")), h("span", {}, kit.t("emptyHelp"))))]));
}
async function load() {
  try {
    const [settings, last] = await Promise.all([kit.api("/settings"), kit.api("/sent")]);
    state = settings;
    mode = settings.mode;
    sent = last.results;
    $("accountId").value = settings.accountId;
    $("apiKey").value = "";
    $("webhookSecret").value = "";
    draw();
    kit.saved();
  } catch { kit.toast(kit.t("error"), true); }
}
// The endpoint's address: this install's id comes in the ID token's claims (sid).
const sid = kit.claims().sid;
$("webhook").value = sid ? kit.origin + "/hooks/in/example-crm/" + sid + "/crm" : "";
$("copyWebhook").addEventListener("click", async () => {
  $("webhook").select();
  try { await navigator.clipboard.writeText($("webhook").value); } catch { document.execCommand("copy"); }
  kit.toast(kit.t("copied"));
});
document.querySelectorAll("#mode button").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.mode; draw(); kit.dirty(); }));
$("save").addEventListener("click", async () => {
  const body = { mode, accountId: $("accountId").value.trim() };
  for (const key of ["apiKey", "webhookSecret"]) { const value = $(key).value.trim(); if (value) body[key] = value; }
  $("save").disabled = true; kit.loading(true);
  try { await kit.api("/settings", { method: "PUT", body }); kit.toast(kit.t("saved")); await load(); }
  catch (error) { kit.toast(error.data && error.data.error === "missing" ? kit.t("missing") : (error.data && error.data.error) || kit.t("error"), true); }
  finally { $("save").disabled = false; kit.loading(false); }
});
kit.ready(draw);
load();
`,
  });
