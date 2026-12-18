/**
 * The Settings screen (app.json `screens`: listed under the app in the dashboard's sidebar).
 * A full page: header, cards, and the dashboard's save bar. Saves through this server's screen API
 * (PUT /api/settings), which also tells Shintro what blocks and checkout need (screens/api.ts).
 */
import { page } from "./page.ts";

export const settingsScreen = () =>
  page({
    copy: {
      en: {
        title: "Starter app",
        subtitle: "Everything this app does for your store, in one place.",
        tax: "Tax rates",
        taxHelp: "Used when this app is the market's tax provider (Settings › Apps & providers). A row for * covers every other country.",
        country: "Country",
        rate: "Rate (%)",
        taxTitle: "Name on the receipt",
        taxShipping: "Tax shipping too",
        add: "Add a rate",
        remove: "Remove",
        empty: "No rates yet",
        emptyHelp: "Without a rate for its country, an order has no tax from this app.",
        shipping: "Shipping rate",
        shippingHelp: "Shown at checkout when this app is linked as a carrier (Settings › Apps & providers).",
        shippingName: "Name",
        currency: "Currency",
        price: "Price",
        minDays: "Fewest days",
        maxDays: "Most days",
        storefront: "Storefront",
        storefrontHelp: "The app's block and embed show this text (Online store › editor).",
        banner: "Banner text",
        payments: "Demo Pay",
        paymentsHelp: "A pretend payment method that shows the whole payment flow. It never moves money.",
        payOnCheckout: "Take the payment on checkout (card fields under the method)",
        liveDemo: "Accept live payments too",
        liveDemoHelp: "Only on a development store: Demo Pay would mark real orders paid. Checkout fields don't show in test mode.",
        save: "Save",
        saved: "Settings saved",
        deliveries: "Delivery updates (demo)",
        deliveriesHelp: "Tell Shintro where a shipment this app booked is, as a courier's webhook would: an order's or a transfer's tracking number.",
        tracking: "Tracking number",
        status: "Status",
        in_transit: "In transit",
        out_for_delivery: "Out for delivery",
        delivered: "Delivered",
        failed: "Delivery failed",
        returned: "Returned",
        on_hold: "On hold",
        cancelled: "Cancelled by the courier",
        courierMessage: "Message (optional)",
        send: "Send update",
        sent: "Update sent",
      },
      ar: {
        title: "تطبيق البداية",
        subtitle: "كل ما يفعله هذا التطبيق لمتجرك، في مكان واحد.",
        tax: "نسب الضريبة",
        taxHelp: "تُستخدم عندما يكون هذا التطبيق مزوّد الضريبة للسوق (الإعدادات › التطبيقات والمزوّدون). صف * يشمل كل البلدان الأخرى.",
        country: "البلد",
        rate: "النسبة (%)",
        taxTitle: "الاسم في الإيصال",
        taxShipping: "احتساب الضريبة على الشحن أيضًا",
        add: "إضافة نسبة",
        remove: "إزالة",
        empty: "لا نسب بعد",
        emptyHelp: "إن لم تكن هناك نسبة لبلد الطلب، فلا ضريبة عليه من هذا التطبيق.",
        shipping: "سعر الشحن",
        shippingHelp: "يظهر عند الدفع حين يُربط هذا التطبيق كشركة شحن (الإعدادات › التطبيقات والمزوّدون).",
        shippingName: "الاسم",
        currency: "العملة",
        price: "السعر",
        minDays: "أقل عدد أيام",
        maxDays: "أكثر عدد أيام",
        storefront: "واجهة المتجر",
        storefrontHelp: "يعرض قالب التطبيق ومكوّنه المضمّن هذا النص (المتجر الإلكتروني › المحرّر).",
        banner: "نص الشريط",
        payments: "Demo Pay",
        paymentsHelp: "طريقة دفع تجريبية تعرض مسار الدفع كاملًا. لا تنقل أي أموال.",
        payOnCheckout: "تحصيل الدفع في صفحة الدفع (حقول البطاقة تحت الطريقة)",
        liveDemo: "قبول المدفوعات الحقيقية أيضًا",
        liveDemoHelp: "في متجر تطوير فقط: سيجعل Demo Pay الطلبات الحقيقية مدفوعة. حقول الدفع لا تظهر في الوضع التجريبي.",
        save: "حفظ",
        saved: "تم حفظ الإعدادات",
        deliveries: "تحديثات التوصيل (تجريبي)",
        deliveriesHelp: "أخبر Shintro بمكان شحنة حجزها هذا التطبيق، كما يفعل webhook شركة الشحن: رقم تتبع طلب أو تحويل.",
        tracking: "رقم التتبع",
        status: "الحالة",
        in_transit: "قيد النقل",
        out_for_delivery: "خرج للتوصيل",
        delivered: "تم التوصيل",
        failed: "تعذّر التوصيل",
        returned: "مُرتجع",
        on_hold: "معلّقة",
        cancelled: "ألغتها شركة الشحن",
        courierMessage: "رسالة (اختياري)",
        send: "إرسال التحديث",
        sent: "تم إرسال التحديث",
      },
    },
    body: `<main>
  <div class="head"><div class="stack"><h1 data-t="title"></h1><p data-t="subtitle"></p></div></div>

  <section class="card">
    <div class="card-header"><h2 class="card-title" data-t="tax"></h2><p class="card-description" data-t="taxHelp"></p></div>
    <ul class="list" id="rates" aria-busy="true">
      <li><div class="skeleton" style="width:100%"></div></li>
      <li><div class="skeleton" style="width:80%"></div></li>
    </ul>
    <div class="card-content">
      <div class="row"><button type="button" class="btn outline sm" id="add" data-t="add"></button></div>
      <div class="grid2">
        <div class="field"><label for="taxTitle" data-t="taxTitle"></label><input class="input" id="taxTitle" maxlength="60"></div>
      </div>
      <label class="row"><input type="checkbox" id="taxShipping"> <span data-t="taxShipping"></span></label>
    </div>
  </section>

  <section class="card">
    <div class="card-header"><h2 class="card-title" data-t="shipping"></h2><p class="card-description" data-t="shippingHelp"></p></div>
    <div class="card-content">
      <div class="grid2">
        <div class="field"><label for="shipName" data-t="shippingName"></label><input class="input" id="shipName" maxlength="100"></div>
        <div class="field"><label for="shipCurrency" data-t="currency"></label><input class="input mono" id="shipCurrency" maxlength="3" dir="ltr"></div>
        <div class="field"><label for="shipPrice" data-t="price"></label><input class="input" id="shipPrice" type="number" min="0" step="any" dir="ltr"></div>
        <div class="grid2">
          <div class="field"><label for="minDays" data-t="minDays"></label><input class="input" id="minDays" type="number" min="0" max="365" dir="ltr"></div>
          <div class="field"><label for="maxDays" data-t="maxDays"></label><input class="input" id="maxDays" type="number" min="0" max="365" dir="ltr"></div>
        </div>
      </div>
    </div>
  </section>

  <section class="card">
    <div class="card-header"><h2 class="card-title" data-t="storefront"></h2><p class="card-description" data-t="storefrontHelp"></p></div>
    <div class="card-content">
      <div class="field"><label for="banner" data-t="banner"></label><input class="input" id="banner" maxlength="200"></div>
    </div>
  </section>

  <section class="card">
    <div class="card-header"><h2 class="card-title" data-t="payments"></h2><p class="card-description" data-t="paymentsHelp"></p></div>
    <div class="card-content">
      <label class="row"><input type="checkbox" id="payOnCheckout"> <span data-t="payOnCheckout"></span></label>
      <div class="stack">
        <label class="row"><input type="checkbox" id="liveDemo"> <span data-t="liveDemo"></span></label>
        <p class="hint" data-t="liveDemoHelp"></p>
      </div>
    </div>
  </section>

  <section class="card">
    <div class="card-header"><h2 class="card-title" data-t="deliveries"></h2><p class="card-description" data-t="deliveriesHelp"></p></div>
    <div class="card-content">
      <div class="grid2">
        <div class="field"><label for="dTracking" data-t="tracking"></label><input class="input mono" id="dTracking" maxlength="100" dir="ltr"></div>
        <div class="field"><label for="dStatus" data-t="status"></label>
          <select class="select" id="dStatus">
            <option value="in_transit" data-t="in_transit"></option>
            <option value="out_for_delivery" data-t="out_for_delivery"></option>
            <option value="delivered" data-t="delivered"></option>
            <option value="failed" data-t="failed"></option>
            <option value="returned" data-t="returned"></option>
            <option value="on_hold" data-t="on_hold"></option>
            <option value="cancelled" data-t="cancelled"></option>
          </select>
        </div>
      </div>
      <div class="field"><label for="dMessage" data-t="courierMessage"></label><input class="input" id="dMessage" maxlength="500"></div>
    </div>
    <div class="card-footer"><button type="button" class="btn outline" id="dSend" data-t="send"></button></div>
  </section>

  <div class="bar"><button type="button" class="btn" id="save" data-t="save"></button></div>
</main>`,
    script: `
let settings = null;
const $ = (id) => document.getElementById(id);
const field = (label, input) => h("div", { className: "field" }, h("label", {}, kit.t(label)), input);

function rateRow(rate, index) {
  const country = h("input", { className: "input mono", value: rate.country, maxlength: 2, dir: "ltr", placeholder: "PK, AE or *",
    oninput: (e) => { rate.country = e.target.value.trim().toUpperCase(); } });
  const percent = h("input", { className: "input", type: "number", min: 0, max: 100, step: "0.01", value: rate.rate / 100, dir: "ltr",
    oninput: (e) => { rate.rate = Math.round(Number(e.target.value) * 100); } });
  return h("li", {},
    h("div", { className: "grid2", style: "flex:1" }, field("country", country), field("rate", percent)),
    h("button", { type: "button", className: "btn ghost sm", onclick: () => { settings.tax.rates.splice(index, 1); kit.dirty(); draw(); } }, kit.t("remove")));
}

function draw() {
  document.title = kit.t("title");
  kit.title(kit.t("title"));
  if (!settings) return;
  $("rates").removeAttribute("aria-busy");
  $("rates").replaceChildren(...(settings.tax.rates.length
    ? settings.tax.rates.map(rateRow)
    : [h("li", { style: "display:block" }, h("div", { className: "empty", "data-icon": "receipt" }, h("strong", {}, kit.t("empty")), h("span", {}, kit.t("emptyHelp"))))]));
}

function fill() {
  $("taxTitle").value = settings.tax.title;
  $("taxShipping").checked = settings.tax.shipping;
  $("shipName").value = settings.shipping.name;
  $("shipCurrency").value = settings.shipping.currency;
  $("shipPrice").value = settings.shipping.price / 10 ** kit.digits(settings.shipping.currency);
  $("minDays").value = settings.shipping.minDays;
  $("maxDays").value = settings.shipping.maxDays;
  $("banner").value = settings.banner;
  $("payOnCheckout").checked = settings.payOnCheckout;
  $("liveDemo").checked = settings.liveDemo;
  draw();
}

function read() {
  const currency = $("shipCurrency").value.trim().toUpperCase();
  return {
    tax: { rates: settings.tax.rates, title: $("taxTitle").value, shipping: $("taxShipping").checked },
    shipping: {
      name: $("shipName").value, currency,
      // Money is always minor units (cents) on the wire.
      price: Math.round(Number($("shipPrice").value) * 10 ** kit.digits(currency)),
      minDays: Number($("minDays").value), maxDays: Number($("maxDays").value),
    },
    banner: $("banner").value,
    payOnCheckout: $("payOnCheckout").checked,
    liveDemo: $("liveDemo").checked,
  };
}

$("add").addEventListener("click", () => { settings.tax.rates.push({ country: "", rate: 0 }); kit.dirty(); draw(); });
$("save").addEventListener("click", async () => {
  $("save").disabled = true;
  kit.loading(true);
  try {
    settings = await kit.api("/settings", { method: "PUT", body: read() });
    fill();
    kit.saved();
    kit.toast(kit.t("saved"));
  } catch (error) {
    kit.toast(error.message, true);
  } finally {
    $("save").disabled = false;
    kit.loading(false);
  }
});

// The demo card isn't settings: keep its edits out of the save bar.
for (const id of ["dTracking", "dStatus", "dMessage"]) {
  for (const type of ["input", "change"]) $(id).addEventListener(type, (event) => event.stopPropagation());
}
$("dSend").addEventListener("click", async () => {
  $("dSend").disabled = true;
  try {
    await kit.api("/deliveries", { method: "POST", body: { trackingNumber: $("dTracking").value, status: $("dStatus").value, message: $("dMessage").value } });
    kit.toast(kit.t("sent"));
  } catch (error) {
    kit.toast(error.message, true);
  } finally {
    $("dSend").disabled = false;
  }
});

kit.ready(draw);
kit.api("/settings").then((data) => { settings = data; fill(); }).catch((error) => kit.toast(error.message, true));
`,
  });
