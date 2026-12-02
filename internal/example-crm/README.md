# Example CRM (`example-crm`)

An example internal app for developers to copy: sends each paid order to a CRM (a stand-in service at
`api.example-crm.com`) with the merchant's own API key, and adds a line to the order's timeline when the CRM's signed
webhook says it contacted the customer. Test mode records orders without sending.

**API:** the stand-in's (replace `src/client.ts` with your service's). Shintro's: docs/apps-guide.md §18.

**Files** (the standard app layout):

```
worker.ts          attaches src/app.ts to the app runtime (nothing else)
src/app.ts         assembles it
src/client.ts      the CRM's API: send an order, check a webhook's signature
src/hooks.ts       orders/paid (post): send, or record in test mode; throw to be retried
src/endpoints.ts   the CRM's webhook (/hooks/in/example-crm/<install>/crm), signature checked
src/settings.ts    mode, account id, and the API key and webhook secret sealed per store; erase
src/screens.ts     the settings screen (screen kit) and its API
src/types.ts       what it keeps
package/           app.json, locales, assets
```

**Check:** `deno task check:internal` (here), or `deno check apps/example-crm/worker.ts` in Shintro.
