# Internal apps

Internal apps are Shintro's own: TypeScript that runs inside Shintro, in a Deno Worker per app, instead of on a server
of yours. This folder lets you write and type-check one here exactly as it will run there.

```
internal/
  example-crm/       a complete internal app in the standard layout: copy it to start yours
  types/worker.ts    Shintro's app runtime types (the app, ctx, every hook's exact input and answer)
  shared/            the screen kit: screens that look like Shintro's dashboard (apps/_shared/ in Shintro)
```

`types/` and `shared/` are generated from Shintro's own code, and Shintro's tests fail when they fall behind; don't edit
them. In this repo the import map points `@/lib/apps/worker.ts` and `@/apps/_shared/` at them; in Shintro the same
imports reach the real runtime, so a folder that type-checks here type-checks there.

## Start one

1. Copy `example-crm/` to `internal/<your-handle>/` and rename the handle in `package/app.json` (`handle`,
   `url: "shintro://<handle>"`), the locales and the webhook address in `src/screens.ts`.
2. Keep the layout and the file names (docs/apps-guide.md §18, "The app layout"); leave out the files you don't need,
   never rename them:

   ```
   worker.ts         attaches src/app.ts to the runtime: nothing else
   README.md         what it does, the service it talks to (its docs), the file map, its tests
   src/app.ts        assembles the app: hooks, endpoints, screens, the screen API, lifecycle
   src/client.ts     the outside service's API: its address, auth, signatures, errors
   src/hooks.ts      the hook handlers
   src/endpoints.ts  the service's webhooks (/hooks/in/<handle>/<install>/<name>); a sign-in
                     callback uses the shared /hooks/in/<handle>/<name> with ctx.signState
   src/settings.ts   what the merchant enters and how it's kept (secrets sealed per store)
   src/screens.ts    the dashboard screens (on the screen kit) and the screen API
   src/types.ts      the service's objects and what the app keeps
   package/          app.json, locales, assets: the zip and its App Store listing
   ```

3. Type-check: `deno task check:internal`.

## What an internal app can and can't do

- **`ctx`**: `store`, `api` (the Admin API, as the app, with its scopes), `db` (its own MongoDB, already scoped to the
  store, plus `encrypt` / `decrypt`), `signal`, `log`; `event` in hooks, `staff` in the screen API, `customer` in the
  proxy.
- **Credentials are the merchant's**, entered on the settings screen and sealed with `ctx.db.encrypt`
  (`src/settings.ts`). There's no access to Shintro's env, no file access and no account of Shintro's.
- **Its own variables** (`ctx.env?.NAME`, one value for every store) are set by Shintro's admins on its page in
  Platform › Apps. List every one the code reads in `app.json`'s `env` (`name`, `description`, `required`), so they
  see what to set when they upload it.
- **Network**: only the origins in app.json `csp.connect`.
- **Every call has 10 seconds** and nothing runs on its own: never background, scheduled or delayed jobs. Keep a service
  in step with post hooks (queued and retried: throw to retry), endpoints and screens.
- **Screens use the screen kit only** (`@/apps/_shared/screen.ts`), so they look like the dashboard.

## Hand it to Shintro

Send the folder (a pull request to Shintro's repo, `apps/<handle>/`). Shintro registers it in `apps/registry.ts`, packs
it with `deno task app:pack <handle>` (the same check as an upload) and publishes it from Platform › Apps.
