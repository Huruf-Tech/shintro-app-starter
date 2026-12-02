/**
 * Example CRM's API (a stand-in service: replace it with yours): its address, auth and signatures. The
 * Worker reaches only the origins in app.json `csp.connect`, so this one is listed there.
 */

export const CRM_ORIGIN = "https://api.example-crm.com";

export class CrmError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Sends one paid order. Throws on a failure Example CRM may recover from, so the post hook is retried. */
export async function sendOrder(
  apiKey: string,
  accountId: string,
  order: { id: string; number: number; total: number; currency: string; email?: string },
  signal: AbortSignal,
) {
  const res = await fetch(`${CRM_ORIGIN}/v1/accounts/${encodeURIComponent(accountId)}/orders`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(order),
    signal,
  });
  if (!res.ok) throw new CrmError(res.status, `Example CRM answered ${res.status}`);
}

const encoder = new TextEncoder();

/** Whether Example CRM signed this webhook body (HMAC-SHA256, hex, in `X-Crm-Signature`). Constant-time. */
export async function signedByCrm(secret: string, body: string, signature: string | null) {
  if (!signature || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "verify",
  ]);
  const bytes = new Uint8Array(signature.match(/../g)!.map((pair) => parseInt(pair, 16)));
  return crypto.subtle.verify("HMAC", key, bytes, encoder.encode(body));
}
