// A pixel: runs in a hidden sandboxed iframe on the store, only after the shopper accepts the consent
// banner, and may only call the origins in app.json csp.connect. Events carry only the fields the
// merchant approved (app.json pixels[].events[].fields). shintro.settings is the install data.
//
// Replace the address with your server's (APP_URL + /pixel), the same origin as in csp.connect.
const ENDPOINT = "https://my-tunnel.example.com/pixel";

// With the shopper's marketing consent, a pixel reads and sets its app's own first-party cookies (the names
// listed in app.json "cookies"), as an ad network's browser id: get gives "" and set gives false otherwise.
shintro.browser.cookie.get("_demo_id").then((id) => {
  if (!id) shintro.browser.cookie.set("_demo_id", `d.${Date.now()}.${Math.floor(Math.random() * 1e9)}`)
});

shintro.analytics.subscribe("all_events", (event) => {
  // no-cors + text body: no preflight from the sandbox's opaque origin.
  fetch(ENDPOINT, { method: "POST", mode: "no-cors", keepalive: true, body: JSON.stringify(event) });
});
