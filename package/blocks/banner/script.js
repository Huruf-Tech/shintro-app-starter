// Runs once per page that has the block (never on account and order pages, never in checkout), on
// the store's origin. It calls the app's server through the app proxy: /apps/<handle>/hello reaches
// <url>/proxy/hello, signed by Shintro with the store and the signed-in customer.
for (const banner of document.querySelectorAll("[data-sa-banner]")) {
  const handle = banner.closest("[data-app]")?.dataset.app;
  const live = banner.querySelector("[data-sa-live]");
  if (!handle || !live) continue;
  fetch(`/apps/${handle}/hello`, { headers: { Accept: "application/json" } })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data?.signedIn) return;
      live.textContent = banner.dataset.signedIn;
      live.hidden = false;
    })
    .catch(() => {});
}
