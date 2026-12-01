// The signing examples from Shintro's app guide (docs/apps-guide.md §5 and §6), made with Shintro's own code.
// deno task test
import { apiMessage, hookMessage, sign, verifyHook, verifyIdToken } from "./shintro.ts";

const SECRET = "Zq3x8V1mRk0pT6yWb2nC5dF9hJ4lS7aE0uI3oP6rT9w";
const assert = (ok: boolean, what: string) => {
  if (!ok) throw new Error(what);
};

Deno.test("hook signature matches the guide's example", async () => {
  const body =
    '{"id":"5b0c2f8e-3d1a-4c6e-9f7b-2a8d4e6c1b3f","topic":"orders/paid","phase":"post","version":"2026-11","store":"674a1f2e9b1c4d0012a30001","occurredAt":"2026-11-21T09:30:00.000Z","test":false,"recordVersion":"2026-11-21T09:30:00.000Z","data":{"order":{"id":"674a1f2e9b1c4d0012a3d001","number":1042,"total":1382000}}}';
  assert(
    await sign(SECRET, hookMessage("1763717400", body)) === "wFz5SUV2QnzVh083yQTKlg4PGkTpCcU+vDIAmNCz7gA=",
    "hook signature",
  );
});

Deno.test("Admin API signature matches the guide's example", async () => {
  const message = apiMessage({
    method: "POST",
    path: "/appApi/api/orders/674a1f2e9b1c4d0012a3d001/events",
    query: "",
    handle: "reviews",
    shop: "674a1f2e9b1c4d0012a30001",
    requestId: "0f9c6b1e-7a2d-4e58-b3c4-9d1e2f3a4b5c",
    timestamp: "1763717400",
    body: '{"message":"Review request sent."}',
  });
  assert(await sign(SECRET, message) === "BpPRBSlHc/SftZeBOs2em5GHHvOrUeY/oAkD9E8gv/g=", "api signature");
});

Deno.test("verifyHook: fresh and signed passes; tampered, stale or rotated", async () => {
  const body = '{"topic":"orders/paid"}';
  const now = String(Math.floor(Date.now() / 1000));
  const request = (signature: string, timestamp = now, text = body) =>
    new Request("https://app.example/hooks/x", {
      method: "POST",
      body: text,
      headers: { "X-Shintro-Timestamp": timestamp, "X-Shintro-Signature": signature },
    });
  const good = await sign(SECRET, hookMessage(now, body));
  assert(await verifyHook(request(good), SECRET) === body, "good");
  assert(await verifyHook(request(good, now, body + " "), SECRET) === null, "tampered body");
  assert(await verifyHook(request(`bm90LWl0, ${good}`), SECRET) !== null, "rotation: any signature");
  const old = String(Number(now) - 301);
  assert(await verifyHook(request(await sign(SECRET, hookMessage(old, body)), old), SECRET) === null, "stale");
});

Deno.test("verifyIdToken checks alg, signature, iss, aud and exp", async () => {
  const b64url = (value: unknown) =>
    btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const make = async (claims: Record<string, unknown>, alg = "HS256") => {
    const head = `${b64url({ alg, typ: "JWT" })}.${b64url(claims)}`;
    const mac = (await sign(SECRET, head)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return `${head}.${mac}`;
  };
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: "shintro", aud: "starter-app", dest: "674a1f2e9b1c4d0012a30001", sub: "x", exp: now + 60 };
  assert((await verifyIdToken(await make(claims), SECRET, "starter-app"))?.dest === claims.dest, "good");
  assert(await verifyIdToken(await make(claims), SECRET, "other-app") === null, "aud");
  assert(await verifyIdToken(await make({ ...claims, exp: now - 60 }), SECRET, "starter-app") === null, "expired");
  assert(await verifyIdToken(await make(claims, "none"), SECRET, "starter-app") === null, "alg");
  assert(await verifyIdToken(await make(claims), "wrong", "starter-app") === null, "secret");
});
