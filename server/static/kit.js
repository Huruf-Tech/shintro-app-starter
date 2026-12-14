/*
 * Shintro dashboard kit: the bridge between an app's screen and the dashboard, plus small helpers.
 * Load it at the end of <body>, after a script that defines `const COPY = { en: {…}, ar: {…} }`.
 * The screens in server/screens/ show how it's used; docs/design.md lists everything.
 *
 * Screens run in a sandboxed frame (an opaque origin: no cookies, no storage). The first ID token
 * comes in the address (?id_token=); kit.api() sends it to this server as X-Shintro-Id-Token and asks
 * the dashboard for a fresh one before it's 40 s old (they last 60 s).
 *
 *   kit.t(key, vars?)          a string of COPY in the dashboard's language ("{name}" placeholders)
 *   kit.api(path, { method, body })   this server's screen API (/api + path), JSON both ways
 *   kit.toast(text, error?)    kit.title(text)    kit.loading(on)
 *   kit.open(url, popup?)      a page outside the dashboard (OAuth sign-in), from a click handler
 *   kit.money(minor, currency) kit.date(iso)      kit.lang    kit.context ({ page, ids, target? } in cards and dialogs)
 *   kit.ready(fn)              called after every init (theme or language change): redraw strings there
 *   kit.on(type, fn)           other dashboard messages ("save", "discard" and "changed" in cards)
 *   kit.send(message)          any bridge message ({ type: "close" }, { type: "navigate", to } …)
 *   kit.dirty() / kit.saved()  a full screen's save bar (<div class="bar"> holding the Save button)
 *   h(tag, attrs, ...children) builds elements; text is always text, never markup
 */
const Q = new URLSearchParams(location.search);
const TOKEN_AGE_MS = 40000;
// ISO 4217 minor units that aren't 2 (never Intl's: some browsers say PKR has 0).
const MINOR_UNITS = { BIF: 0, CLP: 0, DJF: 0, GNF: 0, ISK: 0, JPY: 0, KMF: 0, KRW: 0, PYG: 0, RWF: 0, UGX: 0, UYI: 0, VND: 0, VUV: 0, XAF: 0, XOF: 0, XPF: 0, BHD: 3, IQD: 3, JOD: 3, KWD: 3, LYD: 3, OMR: 3, TND: 3, CLF: 4, UYW: 4 };
const KIT_COPY = {
  en: { "kit.unsaved": "Unsaved changes", "kit.discard": "Discard", "kit.error": "Something went wrong. Try again." },
  ar: { "kit.unsaved": "تغييرات غير محفوظة", "kit.discard": "تجاهل", "kit.error": "حدث خطأ ما. حاول مرة أخرى." },
};
for (const lang of Object.keys(KIT_COPY)) COPY[lang] = { ...KIT_COPY[lang], ...COPY[lang] };

let token = Q.get("id_token") || "", tokenAt = Date.now(), seq = 0;
const asked = new Map(), readies = [], listeners = new Map();
const h = (tag, attrs, ...children) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "className") node.className = value;
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat()) {
    if (child !== null && child !== undefined && child !== false) node.append(child instanceof Node ? child : String(child));
  }
  return node;
};
const ask = (message) => new Promise((resolve) => {
  const id = "k" + (++seq);
  asked.set(id, resolve);
  parent.postMessage({ ...message, id }, "*");
  setTimeout(() => { if (asked.has(id)) { asked.delete(id); resolve(null); } }, 5000);
});
const kit = {
  lang: (Q.get("language") || "en").split("-")[0],
  context: null,
  t(key, vars) {
    const text = (COPY[kit.lang] || {})[key] ?? COPY.en[key] ?? key;
    return vars ? text.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? "")) : text;
  },
  async token(force) {
    if (!force && token && Date.now() - tokenAt < TOKEN_AGE_MS) return token;
    const answer = await ask({ type: "token" });
    if (answer && answer.type === "token" && answer.token) { token = answer.token; tokenAt = Date.now(); }
    return token;
  },
  async api(path, options = {}) {
    const send = async (force) => fetch("/api" + path, {
      method: options.method || "GET",
      headers: { "X-Shintro-Id-Token": await kit.token(force), ...(options.body ? { "Content-Type": "application/json" } : {}) },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    let res = await send(false);
    if (res.status === 401) res = await send(true);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || kit.t("kit.error")), { status: res.status, data });
    return data;
  },
  send: (message) => parent.postMessage(message, "*"),
  toast: (message, error) => kit.send({ type: "toast", message: String(message), ...(error ? { error: true } : {}) }),
  title: (title) => kit.send({ type: "title", title }),
  loading: (loading) => kit.send({ type: "loading", loading }),
  // Opens a page outside the dashboard (an OAuth sign-in, your own site): call it in a click handler.
  open: (url, popup) => kit.send({ type: "open", url: String(url), ...(popup ? { popup: true } : {}) }),
  digits: (currency) => MINOR_UNITS[String(currency).toUpperCase()] ?? 2,
  money(minor, currency) {
    const digits = kit.digits(currency);
    try {
      return new Intl.NumberFormat(kit.lang, { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(minor / 10 ** digits);
    } catch { return String(minor / 10 ** digits) + " " + currency; }
  },
  date: (iso) => { try { return new Date(iso).toLocaleString(kit.lang, { dateStyle: "medium", timeStyle: "short" }); } catch { return iso; } },
  ready(fn) { readies.push(fn); },
  on(type, fn) { listeners.set(type, fn); },
};
const apply = (theme, language, dir) => {
  if (theme) document.documentElement.dataset.theme = theme === "dark" ? "dark" : "light";
  if (language) kit.lang = String(language).split("-")[0];
  document.documentElement.lang = kit.lang;
  document.documentElement.dir = dir || (["ar", "ur", "fa", "he"].includes(kit.lang) ? "rtl" : "ltr");
  document.querySelectorAll("[data-t]").forEach((node) => { node.textContent = kit.t(node.dataset.t); });
  document.querySelectorAll("[data-t-placeholder]").forEach((node) => { node.placeholder = kit.t(node.dataset.tPlaceholder); });
  for (const fn of readies) fn();
};
let started = false;
const init = (data) => {
  started = true;
  kit.context = data.context || null;
  apply(data.theme, data.language, data.dir);
};
addEventListener("message", (event) => {
  if (event.source !== parent) return;
  const data = event.data || {};
  if (data.id && asked.has(data.id)) { asked.get(data.id)(data); asked.delete(data.id); return; }
  if (data.type === "init") init(data);
  else if (listeners.has(data.type)) listeners.get(data.type)(data);
});
// Cards and dialogs: tell the dashboard the content's height (120 to 2 000 px) whenever it changes.
new ResizeObserver(() => {
  if (kit.context) kit.send({ type: "resize", height: Math.ceil(document.documentElement.scrollHeight) });
}).observe(document.documentElement);
// A full screen's save bar, as the dashboard's: a `<div class="bar">` holding the Save button becomes
// "Unsaved changes · Discard · Save" at the top once something in <main> is edited (or kit.dirty()),
// hidden by kit.saved(). Discard reloads the saved values. (Cards use the page's own save bar: see
// screens/product-card.ts.)
const bar = document.querySelector(".bar");
kit.dirty = (on = true) => { if (bar) bar.hidden = !on; };
kit.saved = () => kit.dirty(false);
if (bar) {
  const save = bar.querySelector(".btn");
  if (save) save.classList.add("sm");
  const NS = "http://www.w3.org/2000/svg", icon = document.createElementNS(NS, "svg");
  for (const [key, value] of Object.entries({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) icon.setAttribute(key, value);
  for (const d of ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0", "M12 8v4", "M12 16h.01"]) { const path = document.createElementNS(NS, "path"); path.setAttribute("d", d); icon.append(path); }
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-labelledby", "kitBarLabel");
  bar.replaceChildren(h("div", {}, icon, h("span", { id: "kitBarLabel", className: "bar-label", "data-t": "kit.unsaved" }),
    h("button", { type: "button", className: "btn ghost sm", "data-t": "kit.discard", onclick: () => location.reload() }), save));
  bar.hidden = true;
  const edited = (event) => { if (event.target instanceof Element && event.target.closest("main")) kit.dirty(); };
  addEventListener("input", edited);
  addEventListener("change", edited);
}
const boot = () => {
  apply(Q.get("theme"), Q.get("language"));
  // A reloaded screen (Discard) gets no init of its own: ask for it.
  ask({ type: "init" }).then((data) => { if (data && data.type === "init") init(data); });
  // Outside the dashboard (or before init): draw once anyway.
  setTimeout(() => { if (!started) for (const fn of readies) fn(); }, 0);
};
if (document.readyState === "loading") addEventListener("DOMContentLoaded", boot);
else boot();
