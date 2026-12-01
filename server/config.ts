/** The app's settings, from the environment (.env; see .env.example). */

const need = (name: string) => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Set ${name} in .env (see .env.example).`);
  return value;
};

export const config = {
  /** The handle in package/app.json. */
  handle: need("APP_HANDLE"),
  /** The shared secret Shintro gave the app: signs hooks, the proxy, ID tokens and Admin API calls. */
  secret: need("APP_SECRET"),
  /** This server's public origin, as "url" in package/app.json. */
  url: need("APP_URL").replace(/\/+$/, ""),
  shintro: (Deno.env.get("SHINTRO_URL") ?? "https://shintro.com").replace(/\/+$/, ""),
  port: Number(Deno.env.get("PORT") ?? 8000),
};
