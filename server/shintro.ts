/**
 * Shintro's signatures, with WebCrypto only (works in Deno, Bun, Node 20+, Cloudflare Workers).
 * Pure functions: the secret is passed in, so tests run without .env.
 *
 * - hooks:   base64(HMAC-SHA256(secret, "hook:" + timestamp + "\n" + raw body))
 * - proxy:   base64(HMAC-SHA256(secret, ["proxy:" + METHOD, path, query, handle, store, customer,
 *            request id, timestamp, sha256 hex of the body].join("\n")))
 * - API:     base64(HMAC-SHA256(secret, ["api:" + METHOD, path, query, handle, shop id, request id,
 *            timestamp, body].join("\n")))
 * - ID token: a JWT, HS256, key = the secret's UTF-8 text, 60 s.
 *
 * Several signatures (comma-separated) arrive during a secret rotation: any may match.
 */

const enc = new TextEncoder();
const keys = new Map<string, Promise<CryptoKey>>();

function key(secret: string) {
  let found = keys.get(secret);
  if (!found) {
    found = crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
      "sign",
      "verify",
    ]);
    keys.set(secret, found);
  }
  return found;
}

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const fromBase64Url = (text: string) =>
  fromBase64(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** base64(HMAC-SHA256(secret, message)). */
export async function sign(secret: string, message: string) {
  return toBase64(new Uint8Array(await crypto.subtle.sign("HMAC", await key(secret), enc.encode(message))));
}

/** True when any of the comma-separated signatures is the message's (compared in constant time). */
async function anyMatches(secret: string, header: string | null, message: string) {
  for (const part of (header ?? "").split(",")) {
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = fromBase64(part.trim());
    } catch {
      continue;
    }
    if (bytes.length && await crypto.subtle.verify("HMAC", await key(secret), bytes, enc.encode(message))) return true;
  }
  return false;
}

/** A Unix-seconds timestamp within 300 s of now (an old, captured request can't be replayed). */
export const fresh = (timestamp: string, now = Date.now()) =>
  /^\d+$/.test(timestamp) && Math.abs(now / 1000 - Number(timestamp)) <= 300;

export const hookMessage = (timestamp: string, body: string) => `hook:${timestamp}\n${body}`;

/** A hook's raw body when its signature and timestamp are good, else null (answer 401). */
export async function verifyHook(req: Request, secret: string): Promise<string | null> {
  const body = await req.text();
  const timestamp = req.headers.get("X-Shintro-Timestamp") ?? "";
  if (!fresh(timestamp)) return null;
  return await anyMatches(secret, req.headers.get("X-Shintro-Signature"), hookMessage(timestamp, body)) ? body : null;
}

export type TProxyRequest = { store: string; customer: string; requestId: string; body: Uint8Array<ArrayBuffer> };

/** An app proxy request (`/proxy/…`) when Shintro signed it, else null. Check the request id is new yourself. */
export async function verifyProxy(req: Request, secret: string, handle: string): Promise<TProxyRequest | null> {
  const url = new URL(req.url);
  const body = new Uint8Array(await req.arrayBuffer());
  const header = (name: string) => req.headers.get(name) ?? "";
  const timestamp = header("X-Shintro-Timestamp");
  const store = header("X-Shintro-Store");
  const customer = header("X-Shintro-Customer");
  const requestId = header("X-Shintro-Request-Id");
  if (!fresh(timestamp) || !/^[0-9a-f]{24}$/.test(store) || !requestId) return null;
  const message = [
    `proxy:${req.method}`,
    url.pathname,
    url.search.slice(1),
    handle,
    store,
    customer,
    requestId,
    timestamp,
    hex(await crypto.subtle.digest("SHA-256", body)),
  ].join("\n");
  return await anyMatches(secret, header("X-Shintro-Signature"), message) ? { store, customer, requestId, body } : null;
}

export type TIdToken = { iss: "shintro"; aud: string; dest: string; sub: string; sid: string; exp: number; jti: string };

/** The claims of a screen's ID token when it's valid for this app, else null. `dest` is the store's id. */
export async function verifyIdToken(token: string, secret: string, handle: string): Promise<TIdToken | null> {
  try {
    const [header, payload, signature] = token.split(".");
    if (!signature) return null;
    const decode = (part: string) => JSON.parse(new TextDecoder().decode(fromBase64Url(part)));
    if (decode(header).alg !== "HS256") return null;
    const ok = await crypto.subtle.verify(
      "HMAC",
      await key(secret),
      fromBase64Url(signature),
      enc.encode(`${header}.${payload}`),
    );
    if (!ok) return null;
    const claims = decode(payload);
    const now = Date.now() / 1000;
    // A few seconds of clock skew.
    if (claims.iss !== "shintro" || claims.aud !== handle || typeof claims.exp !== "number" || claims.exp < now - 5) {
      return null;
    }
    return /^[0-9a-f]{24}$/.test(claims.dest) ? claims : null;
  } catch {
    return null;
  }
}

/** The text an Admin API request signs (see apiRequest). */
export const apiMessage = (parts: {
  method: string;
  path: string;
  query: string;
  handle: string;
  shop: string;
  requestId: string;
  timestamp: string;
  body: string;
}) =>
  [
    `api:${parts.method}`,
    parts.path,
    parts.query,
    parts.handle,
    parts.shop,
    parts.requestId,
    parts.timestamp,
    parts.body,
  ].join("\n");

/** A signed Admin API request: `pathAndQuery` after /appApi/api, e.g. "/orders?limit=10". */
export async function apiRequest(input: {
  base: string;
  secret: string;
  handle: string;
  shop: string;
  method: string;
  pathAndQuery: string;
  body?: unknown;
}) {
  // Sign the URL's own path and query, exactly as it's sent.
  const url = new URL("/appApi/api" + input.pathAndQuery, input.base);
  const body = input.body === undefined ? "" : JSON.stringify(input.body);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const requestId = crypto.randomUUID();
  const signature = await sign(
    input.secret,
    apiMessage({
      method: input.method,
      path: url.pathname,
      query: url.search.slice(1),
      handle: input.handle,
      shop: input.shop,
      requestId,
      timestamp,
      body,
    }),
  );
  return new Request(url, {
    method: input.method,
    headers: {
      "Content-Type": "application/json",
      "X-Shintro-App": input.handle,
      "X-Shintro-Shop-Id": input.shop,
      "X-Shintro-Timestamp": timestamp,
      "X-Shintro-Request-Id": requestId,
      "X-Shintro-Signature": signature,
    },
    body: input.method === "GET" ? undefined : body,
  });
}
