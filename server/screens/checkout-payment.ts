/**
 * Demo Pay's card fields on Shintro's checkout (app.json `embeds.checkout`, target `payment.method`):
 * shown under the method while the shopper has it selected. Switched on per store with the Admin API
 * (PUT /checkout, from the Settings screen). Not sandboxed (gateways need 3-D Secure frames) and not
 * shown in test mode.
 *
 * The bridge (postMessage with window.parent):
 *   page → hello (until init)      checkout → init { amount, currency, language, dir, theme, config, billing }
 *   page → ready | empty | unavailable { reason, message? }      page → resize { height }
 *   checkout → amount { amount }   checkout → submit { id }      page → submitted { id, ok, message? }
 *   checkout → confirm { id, data, returnUrl }  (data = what payments/start answered with `embedded`)
 *   page → result { id, status: "succeeded" | "processing" | "failed", message? }
 * After init, talk only to the origin init came from.
 *
 * Demo cards: 4242 4242 4242 4242 pays; 4000 0000 0000 0002 is declined.
 */

const COPY = {
  en: {
    card: "Card number",
    hint: "Demo Pay: 4242 4242 4242 4242 pays, 4000 0000 0000 0002 is declined.",
    invalid: "Enter a card number.",
    declined: "The card was declined. Try another card.",
  },
  ar: {
    card: "رقم البطاقة",
    hint: "Demo Pay: البطاقة 4242 4242 4242 4242 تنجح، و4000 0000 0000 0002 تُرفض.",
    invalid: "أدخل رقم البطاقة.",
    declined: "رُفضت البطاقة. جرّب بطاقة أخرى.",
  },
};

export const checkoutPayment = () =>
  new Response(
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  html, body { margin: 0; background: transparent; overflow: hidden; font: 14px/1.5 system-ui, sans-serif; }
  label { display: block; margin-block-end: .375rem; font-weight: 500; color: var(--text); }
  input { box-sizing: border-box; width: 100%; height: 2.75rem; padding: 0 .75rem; border: 1px solid color-mix(in srgb, var(--text) 20%, transparent);
    border-radius: var(--radius); background: var(--background); color: var(--text); font: inherit; letter-spacing: .04em; }
  input:focus { outline: 2px solid var(--primary); outline-offset: 1px; }
  input[aria-invalid=true] { border-color: var(--danger); }
  p { margin: .375rem 0 0; font-size: 12px; color: color-mix(in srgb, var(--text) 65%, transparent); }
  #error { color: var(--danger); }
</style>
</head>
<body>
<label for="card" id="cardLabel"></label>
<input id="card" inputmode="numeric" autocomplete="cc-number" dir="ltr" placeholder="4242 4242 4242 4242">
<p id="hint"></p>
<p id="error" role="alert" hidden></p>
<script>
const COPY = ${JSON.stringify(COPY).replace(/</g, "\\u003c")};
let origin = null, lang = "en";
const t = (key) => (COPY[lang] || COPY.en)[key];
const send = (message) => parent.postMessage(message, origin || "*");
const card = document.getElementById("card"), error = document.getElementById("error");
const digits = () => card.value.replace(/\\D/g, "");
const resize = () => send({ type: "resize", height: Math.ceil(document.documentElement.scrollHeight) });

// Say hello until checkout answers with init.
const hello = setInterval(() => parent.postMessage({ type: "hello" }, "*"), 300);

addEventListener("message", async (event) => {
  if (event.source !== parent || (origin && event.origin !== origin)) return;
  const message = event.data || {};
  if (message.type === "init" && !origin) {
    clearInterval(hello);
    origin = event.origin;
    lang = String(message.language || "en").split("-")[0];
    document.documentElement.lang = lang;
    document.documentElement.dir = message.dir || "ltr";
    const theme = message.theme || {}, colours = theme.colours || {};
    const root = document.documentElement.style;
    root.setProperty("--background", colours.background || "#fff");
    root.setProperty("--text", colours.text || "#111");
    root.setProperty("--primary", colours.primary || "#111");
    root.setProperty("--danger", colours.danger || "#b42318");
    root.setProperty("--radius", (theme.radius ?? 8) + "px");
    document.getElementById("cardLabel").textContent = t("card");
    document.getElementById("hint").textContent = t("hint");
    send({ type: "ready" });
    resize();
  }
  if (message.type === "submit") {
    const ok = digits().length >= 12;
    card.setAttribute("aria-invalid", String(!ok));
    send({ type: "submitted", id: message.id, ok, ...(ok ? {} : { message: t("invalid") }) });
  }
  if (message.type === "confirm") {
    // The order is placed: take the payment. A real gateway confirms with its own script here
    // (message.data carries its client secret); the gateway's webhook then resolves the session.
    error.hidden = true;
    const res = await fetch("/checkout/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...message.data, card: digits() }),
    }).catch(() => null);
    const answer = res && res.ok ? await res.json() : { status: "failed" };
    if (answer.status !== "succeeded") { error.textContent = t("declined"); error.hidden = false; resize(); }
    send({ type: "result", id: message.id, status: answer.status, ...(answer.status === "failed" ? { message: t("declined") } : {}) });
  }
});
</script>
</body>
</html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        // Only stores may frame it. The guide: allow the install's store addresses
        // (?sid=<install id>); until the Admin API lists a store's domains, "https:" is the fallback.
        "Content-Security-Policy": "frame-ancestors https:",
        "Cache-Control": "no-store",
      },
    },
  );
