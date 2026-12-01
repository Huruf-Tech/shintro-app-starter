import { config } from "./config.ts";
import { apiRequest } from "./shintro.ts";

/** An Admin API error: `{ error: { code, message } }` (codes in the guide, §6). */
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly retryAfter?: number) {
    super(message);
  }
}

/**
 * Calls Shintro's Admin API for a store, signed: `admin(store, "GET", "/orders?limit=10")`.
 * Each call is signed afresh with a new request id (a write's id is spent even when refused).
 * 240 calls a minute per app and store: a 429 says when to try again (`retryAfter`, seconds).
 */
export async function admin<T = Record<string, unknown>>(
  store: string,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  pathAndQuery: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(
    await apiRequest({
      base: config.shintro,
      secret: config.secret,
      handle: config.handle,
      shop: store,
      method,
      pathAndQuery,
      body,
    }),
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data.error?.code ?? "unknown",
      data.error?.message ?? res.statusText,
      Number(res.headers.get("Retry-After")) || undefined,
    );
  }
  return data as T;
}
