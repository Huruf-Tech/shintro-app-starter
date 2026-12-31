import { MINOR_UNITS } from "@/apps/_shared/money.ts";
import { KIT_COPY, SCRIPT } from "./script.ts";
import { CSS } from "./styles.ts";

/**
 * The screens' kit for Shintro's own internal apps (couriers, WhatsApp, Testimonials): one HTML page
 * per screen that looks exactly like the dashboard, and wired to the bridge (docs/hooks/IMPLEMENTATION.md, H9).
 *
 * **Looks:** the dashboard's own colour tokens (public/app/src/index.css, light and dark; kept equal by
 * tests/apps/screenKit.test.ts), fonts (served at /apps/_kit/, routes/shintro/apps.ts), compact sizing
 * and its shadcn components' exact styles: `.card` (Section), `.btn` (+ `outline`, `ghost`,
 * `destructive`, `sm`), `.input`/`.select`/checkbox, `.badge` (+ `success`, `warning`, `destructive`,
 * `outline`), `.seg` (Tabs), `.alert`, `.empty` (EmptyState: its icon by `data-icon`, inbox by default; `role=alert` for errors), `.skeleton` and `.bar` (the save bar).
 * Every internal app's screen (and any app of ours) builds on these, never on its own styles.
 *
 * **Bridge:**
 *
 * - the first ID token comes in the address (`?id_token=`); fresh ones through the bridge (`token`),
 *   asked for before the current one is 40 s old, and once more on a 401;
 * - `init` gives the theme, language and direction (re-sent when they change);
 * - the screen API is `/apps/<handle>/api/<path>` with the token in `X-Shintro-Id-Token`.
 *
 * Screens run sandboxed as an opaque origin. Every value from the API is written with `textContent`
 * (the `h()` helper), never as markup.
 *
 * In the page's script: `kit.t(key, vars?)`, `kit.api(path, { method, body })`, `kit.toast(text,
 * error?)`, `kit.title(text)`, `kit.loading(on)`, `kit.claims()` (the token's claims, unverified: for
 * the install's id in addresses), `kit.origin` (the API's origin), `kit.lang`, `kit.money(minor,
 * currency)`, `kit.date(iso)`, `kit.number(n)`, `h(tag, attrs, ...children)`, `kit.header({ title,
 * description?, back?, actions? })` (the page header; `back` a function or a screen's path),
 * `kit.linkStatus(el, job)` ("Linked", or "Not linked" and a Link app button, in the header; `kit.link(job)` asks
 * from your own button), `kit.pager({ page, size, total?, more?, onPage })` (a list's Previous / Next), `kit.ready(fn)`, called after every
 * `init` (redraw the strings there), and for a save bar `kit.dirty()` (an edit that isn't typing,
 * e.g. a row added) and `kit.saved()` (after loading or saving).
 */

/** Copy per language: `{ en: { key: text }, ar: { … } }`. Missing keys fall back to English. */
export type TCopy = Record<string, Record<string, string>>;

/** One screen: its copy (en, ar …), markup (static, with `data-t` keys) and script. */
export function screenPage(input: {
  copy: TCopy;
  body: string;
  script: string;
}): Response {
  const copy = JSON.stringify(
    Object.fromEntries(
      [...new Set([...Object.keys(KIT_COPY), ...Object.keys(input.copy)])].map((
        lang,
      ) => [lang, { ...KIT_COPY[lang], ...input.copy[lang] }]),
    ),
  ).replace(/</g, "\\u003c");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title></title>
<style>${CSS}</style>
</head>
<body>
${input.body}
<script>
const COPY = ${copy};
const MINOR_UNITS = ${JSON.stringify(MINOR_UNITS)};
${SCRIPT}
${input.script}
</script>
</body>
</html>`;
  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

/** The screen API's answers. */
export const json = (data: unknown, status = 200) =>
  Response.json(data, { status });

/** The screen API's route: the path after `/apps/<handle>/api`. */
export const apiPath = (req: Request) =>
  new URL(req.url).pathname.replace(/^\/apps\/[^/]+\/api/, "") || "/";
