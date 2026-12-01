import { config } from "../config.ts";

/** Copy per language: `{ en: { key: text }, ar: { … } }`. Missing keys fall back to English. */
export type TCopy = Record<string, Record<string, string>>;

/**
 * One HTML page in the dashboard's look (static/kit.css) wired to the bridge (static/kit.js).
 * `body` is static markup with `data-t` keys; `script` draws the data (with h(), never innerHTML).
 *
 * Headers: only Shintro may frame a dashboard screen (`frame-ancestors`). Checkout frames pass
 * their own (`frameAncestors`), since they sit on the store's domain.
 */
export function page(input: { copy: TCopy; body: string; script: string; frameAncestors?: string }) {
  const copy = JSON.stringify(input.copy).replace(/</g, "\\u003c");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title></title>
<link rel="stylesheet" href="/static/kit.css">
</head>
<body>
${input.body}
<script>const COPY = ${copy};</script>
<script src="/static/kit.js"></script>
<script>
${input.script}
</script>
</body>
</html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `frame-ancestors ${input.frameAncestors ?? config.shintro}`,
      "Cache-Control": "no-store",
    },
  });
}
