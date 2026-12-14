# Design: the Shintro brand and the dashboard look

Your app shows up in three places, and each has its own look:

| Where | Look | How |
|---|---|---|
| **Dashboard screens, cards and dialogs** (`screens`, `embeds.dashboard`) | Shintro's dashboard | `server/static/kit.css` + `kit.js` (this file) |
| **Checkout frames** (`embeds.checkout`) | the store's checkout | the colours, radius and dark flag in checkout's `init` message |
| **Storefront blocks, embeds** (`blocks/`, `embeds/`) | the store's theme | the theme's CSS variables (`--background`, `--primary` …, `--huruf-*`) |

Merchants should not be able to tell where Shintro ends and your app begins. Don't bring your own brand
colours, fonts or component library into the dashboard or checkout. Your brand lives in your logo
(`package/assets/logo.svg`), your App Store cover and your listing.

## 1. The Shintro brand (for reference)

- **Colours:** Citrus `#E3F631`, Dark Green `#040F10` and White. Dark Green carries text. Citrus is for
  emphasis (a highlight, the main button in dark mode), never text on white, never a wall of colour.
- **Type:**
  - **Plus Jakarta Sans:** headings, labels, buttons.
  - **Inter:** paragraphs and hints.
  - **Paper Mono:** code, keys, IDs and URLs.
  - **Google Sans Arabic:** Arabic, in every stack.
- **Calm, not loud:** quiet surfaces, colour as an accent, real content over decoration.
  - Icons are **muted**: they take the text colour or the muted colour, never a coloured tile.
  - Every text pair passes WCAG AA, in light and dark.
- **Shintro's name and logo are Shintro's.** Don't use them in your app's logo, name or screenshots in a
  way that suggests Shintro made your app.

## 2. The dashboard kit

`kit.css` is a copy of the styles Shintro's own apps use:

- the dashboard's colour tokens, in light and dark (`:root` and `:root[data-theme=dark]`);
- its fonts (served from `server/static/fonts/`, all SIL OFL);
- its compact sizing (14 px text, 32 px controls);
- its shadcn components, as plain classes.

`kit.js` connects the page to the dashboard. It sets the theme, language and direction from the
dashboard's `init`. It keeps the ID token fresh and gives you the helpers below.

### Page skeleton

`server/screens/page.ts` builds this for you:

```html
<main>                                   <!-- 48rem wide; <main class="wide"> for 64rem -->
  <div class="head"><div class="stack"><h1 data-t="title"></h1><p data-t="subtitle"></p></div></div>
  <section class="card">
    <div class="card-header"><h2 class="card-title" data-t="…"></h2><p class="card-description" data-t="…"></p></div>
    <div class="card-content"> … fields … </div>
    <div class="card-footer"> … buttons … </div>
  </section>
  <div class="bar"><button class="btn" data-t="save"></button></div>   <!-- the save bar (optional) -->
</main>
```

### Components

| Class | Dashboard component | Notes |
|---|---|---|
| `.card` (`.card.inset`) | Section card | `.card-header`, `.card-title`, `.card-description`, `.card-content`, `.card-footer` |
| `.btn` | Button (primary) | `.outline`, `.ghost`, `.destructive`; `.sm` for 28 px. One primary button per card |
| `.input`, `.select`, `textarea.input` | Input, Select, Textarea | in a `.field` with its `<label>`; `aria-invalid="true"` for errors |
| `input[type=checkbox]` | Checkbox | styled as is |
| `.badge` | Badge | `.success`, `.warning`, `.destructive`, `.outline` |
| `.seg` | Tabs / segmented control | `<div class="seg"><button aria-pressed="true">` |
| `.alert` (`.alert.warning`) | Alert | |
| `.list > li` | List rows | inside a card, edge to edge |
| `.empty` | Empty state | `<div class="empty" data-icon="star|message|truck|package|receipt"><strong>…</strong><span>…</span></div>`; `role="alert"` for errors |
| `.skeleton` | Skeleton | while loading: never a blank card or a spinner alone |
| `.bar` | The save bar | "Unsaved changes · Discard · Save" at the top, like every dashboard page |
| `.grid2`, `.row`, `.stack` | Layout | two columns from 40rem, a wrapping row, a column |
| `.muted`, `.small`, `.mono`, `.hint` (`.hint.bad`) | Text | `.mono` is Paper Mono, for IDs, keys and URLs |

### Tokens

Use the variables, never raw colours:

- **Surfaces:** `--background`, `--card`, `--popover`, `--muted`.
- **Text:** `--foreground`, `--card-foreground`, `--muted-foreground`.
- **Brand:** `--primary` / `--primary-foreground`, `--highlight` (Citrus) / `--highlight-foreground`.
- **States:** `--destructive`, `--success`, `--warning`.
- **Lines:** `--border`, `--input`, `--ring`.
- **Fonts:** `--font-sans`, `--font-body`, `--font-mono`.
- **Radius:** `--radius` (12 px). Cards use `calc(var(--radius) * 1.8)`.

`data-theme="dark"` on `<html>` switches every token. `kit.js` sets it from the dashboard.

### Rules the dashboard follows (follow them too)

- **Every string in both languages, any direction.**
  - Put text in `COPY` (`en`, `ar` …) and mark elements `data-t="key"`.
  - Use logical CSS (`margin-inline-start`, `text-align: start`). `kit.js` sets `dir`; never assume LTR.
- **Money is minor units** (cents) on the wire. Show it with `kit.money(minor, currency)` and dates
  with `kit.date(iso)`.
- **States:**
  - Loading shows skeletons.
  - An empty list shows an `.empty` with a sentence on what to do.
  - Errors show a toast (`kit.toast(message, true)`) or `aria-invalid` on the field.
- **Save like the dashboard:**
  - **Full screens:** edits show the save bar, Save calls your API, then `kit.saved()` and a toast.
  - **Cards:** send `dirty` and answer the page's `save` (see `server/screens/product-card.ts`).
- **Page header and lists like the dashboard's:** `kit.header({ title, description, back, actions })`
  draws the title row (a back button when `back` is a function or one of your screen paths; actions
  at the end), and `kit.pager({ page, size, total, onPage })` puts "1–20 of 135" with Previous / Next
  under a list (without a total, pass `more` for whether there's a next page).
- **Write text with `h()` or `textContent`, never `innerHTML`.** Values from your API are data.
- **Cards and dialogs:** a transparent background and no page padding. Shintro draws the card and its
  title, and `kit.js` sends `resize` for you.

## 3. Checkout frames

Checkout is the store's, not the dashboard's. Its `init` gives:

- `theme.colours`: `background`, `text`, `primary`, `danger`;
- `theme.radius`;
- `theme.dark`.

Style your fields with those and a transparent background. See `server/screens/checkout-payment.ts`.
No lookalike buttons or brand imitations: app review refuses them.

## 4. Storefront blocks

Blocks follow the store's theme, in light and dark, in any language:

- **Colours:** the theme's scheme variables (`--background`, `--foreground`, `--card`, `--border`,
  `--muted-foreground`, `--primary`, `--primary-foreground`, `--destructive`).
- **Design settings:** with your own fallback (`var(--huruf-card-radius, var(--radius))`,
  `--huruf-heading-font`, `--huruf-button-*`, `--huruf-input-*`, `--huruf-star`).
- **Scope:** your `style.css` is scoped to `[data-app="<handle>"]` for you. Give each block's root its
  own class (`.sa-banner`).
- **Text:** every shopper-facing text is a setting with a `t:` default, printed with `| editable`. Other
  strings go through `| t`.
- **Layout:** logical CSS only. Real `<button>`s and `<a href>`s, visible focus, `alt` on images.

`docs/themes-llms.txt` has the full theme format: Liquid objects and filters, schema settings, the
`--huruf-*` tokens and the validator's rules.
