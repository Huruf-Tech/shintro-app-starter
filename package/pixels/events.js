// A pixel: runs in a hidden sandboxed iframe on the store, only after the shopper accepts the consent
// banner, and may only call the origins in app.json csp.connect. Events carry only the fields the
// merchant approved (app.json pixels[].events[].fields). shintro.settings is the install data.
//
// Replace the address with your server's (APP_URL + /pixel), the same origin as in csp.connect.
const ENDPOINT = "https://my-tunnel.example.com/pixel";

shintro.analytics.subscribe("all_events", (event) => {
  // no-cors + text body: no preflight from the sandbox's opaque origin.
  fetch(ENDPOINT, { method: "POST", mode: "no-cors", keepalive: true, body: JSON.stringify(event) });
});
