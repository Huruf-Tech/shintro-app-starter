/**
 * The courier's options under its rate at checkout (app.json `embeds.checkout`, target `shipping.rate`):
 * here a delivery time. Each choice is sent with `change`; checkout saves it on the cart and asks for the
 * rates again, and `shipping/rates` (server/hooks/shipping.ts) prices them for it. The frame never sets a
 * price. On Pay, checkout asks `submit`; answer `submitted` (ok false stops the order with your message).
 *
 * The bridge: say `hello` until `init`, then talk only to init's origin.
 *   checkout → init { target, rate: { id, name, price }, currency, language, dir, theme, config, values }
 *   page → ready | empty | resize { height } | change { values }      checkout → rate { rate, currency }
 *   page → reprice (a slow quote is ready: checkout asks for the rates again; up to 5 per checkout load)
 *   checkout → submit { id }                                          page → submitted { id, ok, message? }
 */

const COPY = {
  en: { label: "Delivery time", anytime: "Any time", evening: "Evening (6 to 9 pm)", choose: "Choose a delivery time." },
  ar: { label: "وقت التوصيل", anytime: "أي وقت", evening: "المساء (6 إلى 9 مساءً)", choose: "اختر وقت التوصيل." },
};

export const rateOptions = () =>
  new Response(
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  html, body { margin: 0; background: transparent; overflow: hidden; font: 14px/1.5 system-ui, sans-serif; color: var(--text); }
  fieldset { border: 0; margin: 0; padding: 0 0 4px; display: grid; gap: 6px; }
  legend { font-weight: 500; margin-bottom: 6px; padding: 0; }
  label { display: flex; align-items: center; gap: 8px; cursor: pointer; }
  input { accent-color: var(--primary); }
</style>
</head>
<body>
<fieldset>
  <legend id="legend"></legend>
  <label><input type="radio" name="slot" value="anytime"> <span id="anytime"></span></label>
  <label><input type="radio" name="slot" value="evening"> <span id="evening"></span></label>
</fieldset>
<script>
const COPY = ${JSON.stringify(COPY).replace(/</g, "\\u003c")};
let origin = null, lang = "en";
const t = (key) => (COPY[lang] || COPY.en)[key];
const send = (message) => parent.postMessage(message, origin || "*");
const resize = () => send({ type: "resize", height: Math.ceil(document.documentElement.scrollHeight) });
const hello = setInterval(() => parent.postMessage({ type: "hello" }, "*"), 300);

addEventListener("change", (event) => {
  // The choice goes to checkout, which re-prices the rate through shipping/rates.
  if (event.target.name === "slot") send({ type: "change", values: { slot: event.target.value } });
});

addEventListener("message", (event) => {
  if (event.source !== parent || (origin && event.origin !== origin)) return;
  const message = event.data || {};
  if (message.type === "init" && !origin) {
    clearInterval(hello);
    origin = event.origin;
    lang = String(message.language || "en").split("-")[0];
    document.documentElement.lang = lang;
    document.documentElement.dir = message.dir || "ltr";
    const colours = (message.theme || {}).colours || {};
    document.documentElement.style.setProperty("--text", colours.text || "#111");
    document.documentElement.style.setProperty("--primary", colours.primary || "#111");
    for (const key of ["legend", "anytime", "evening"]) document.getElementById(key === "legend" ? "legend" : key).textContent = t(key === "legend" ? "label" : key);
    const chosen = (message.values || {}).slot;
    if (chosen) document.querySelector('input[value="' + chosen + '"]').checked = true;
    send({ type: "ready" });
    resize();
  }
  if (message.type === "submit") {
    const ok = !!document.querySelector('input[name="slot"]:checked');
    send({ type: "submitted", id: message.id, ok, ...(ok ? {} : { message: t("choose") }) });
  }
});
</script>
</body>
</html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        // Only stores may frame it (the install's own, once the Admin API lists their domains).
        "Content-Security-Policy": "frame-ancestors https:",
        "Cache-Control": "no-store",
      },
    },
  );
