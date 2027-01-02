import type { TCopy } from "./page.ts";

/** The screens' script: the bridge to the dashboard, `kit` and `h()` (see page.ts). */
export const SCRIPT = `
const Q = new URLSearchParams(location.search);
const TOKEN_AGE_MS = 40000;
let token = Q.get("id_token") || "", tokenAt = Date.now(), seq = 0;
const asked = new Map(), readies = [];
const BASE = location.pathname.split("/").slice(0, 3).join("/");
const h = (tag, attrs, ...children) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "className") node.className = value;
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat()) if (child !== null && child !== undefined && child !== false) node.append(child instanceof Node ? child : String(child));
  return node;
};
// A Tabler icon from its paths (currentColor, 2px stroke), as the dashboard draws them.
const svgIcon = (paths) => {
  const NS = "http://www.w3.org/2000/svg", icon = document.createElementNS(NS, "svg");
  for (const [key, value] of Object.entries({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) icon.setAttribute(key, value);
  for (const d of paths) { const path = document.createElementNS(NS, "path"); path.setAttribute("d", d); icon.append(path); }
  return icon;
};
const ask = (message) => new Promise((resolve) => {
  const id = "k" + (++seq);
  asked.set(id, resolve);
  parent.postMessage({ ...message, id }, "*");
  setTimeout(() => { if (asked.has(id)) { asked.delete(id); resolve(null); } }, 5000);
});
// The merchant takes as long as they like: no time limit, unlike \`ask\`.
const askLink = (job) => new Promise((resolve) => {
  const id = "k" + (++seq);
  asked.set(id, resolve);
  parent.postMessage({ type: "link", id, ...(job ? { job } : {}) }, "*");
});
// The same for an invoice: the merchant pays, refuses or closes Shintro's own dialog.
const askInvoice = (invoice) => new Promise((resolve) => {
  const id = "k" + (++seq);
  asked.set(id, resolve);
  parent.postMessage({ type: "invoice", id, invoice }, "*");
});
const kit = {
  lang: (Q.get("language") || "en").split("-")[0],
  origin: new URL(location.href).origin,
  t(key, vars) {
    const text = (COPY[kit.lang] || {})[key] ?? COPY.en[key] ?? key;
    return vars ? text.replace(/\\{(\\w+)\\}/g, (_, name) => String(vars[name] ?? "")) : text;
  },
  async token(force) {
    if (!force && token && Date.now() - tokenAt < TOKEN_AGE_MS) return token;
    const answer = await ask({ type: "token" });
    if (answer && answer.type === "token" && answer.token) { token = answer.token; tokenAt = Date.now(); }
    return token;
  },
  claims() {
    try { return JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); } catch { return {}; }
  },
  async api(path, options = {}) {
    const send = async (force) => fetch(BASE + "/api" + path, {
      method: options.method || "GET",
      headers: { "X-Shintro-Id-Token": await kit.token(force), ...(options.body ? { "Content-Type": "application/json" } : {}) },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    let res = await send(false);
    if (res.status === 401) res = await send(true);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || data.message || kit.t("error")), { status: res.status, data });
    return data;
  },
  toast: (message, error) => parent.postMessage({ type: "toast", message: String(message), ...(error ? { error: true } : {}) }, "*"),
  title: (title) => parent.postMessage({ type: "title", title }, "*"),
  loading: (loading) => parent.postMessage({ type: "loading", loading }, "*"),
  // Opens a page outside the dashboard (an OAuth sign-in, your own site): call it in a click handler.
  open: (url, popup) => parent.postMessage({ type: "open", url: String(url), ...(popup ? { popup: true } : {}) }, "*"),
  // The jobs the store linked the app for ("shipping"…): kept current; a "linked" event on window says when.
  jobs: [],
  // Asks the merchant to link the app for a job it provides ("shipping"), in Shintro's own dialog; only their yes
  // links it. True once linked; false when they said Not now, or can't change settings. Call it any time: without a
  // click it opens once (never again after a Not now), from your own button always.
  link: (job) => askLink(job).then((answer) => answer.type === "linked" && answer.ok === true),
  // Shows the merchant an invoice your app sent (POST /billing/invoices) in Shintro's own dialog, to pay or decline.
  // Its status afterwards ("requested" when they only closed it), or null when it can't be shown. In a click handler.
  invoice: (id) => askInvoice(String(id)).then((answer) => answer.type === "invoice" ? answer.status : null),
  // In \`el\` (a \`.row\`, hidden until the dashboard has said): "Linked", or "Not linked" and a Link app
  // button, for a job the app provides. Kept current by itself: call it once.
  linkStatus(el, job) {
    const draw = () => {
      el.hidden = !started;
      const linked = kit.jobs.includes(job);
      el.replaceChildren(h("span", { className: "badge " + (linked ? "success" : "warning") }, kit.t(linked ? "kit.linked" : "kit.notLinked")));
      if (!linked) el.append(h("button", { type: "button", className: "btn sm", onclick: async () => {
        const answer = await askLink(job);
        // "job": the installed version doesn't provide it (an older one); else this person may not link.
        if (answer.type === "error") kit.toast(kit.t(answer.code === "job" ? "kit.linkUpdate" : "kit.cantLink"), true);
      } }, kit.t("kit.link")));
    };
    kit.ready(draw);
    addEventListener("linked", draw);
  },
  // ISO 4217's digits (money.ts), never the browser's: Chrome says PKR has 0.
  digits: (currency) => MINOR_UNITS[String(currency).toUpperCase()] ?? 2,
  money(minor, currency) {
    const digits = kit.digits(currency);
    try {
      return new Intl.NumberFormat(kit.lang, { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(minor / 10 ** digits);
    } catch { return String(minor / 10 ** digits) + " " + currency; }
  },
  date: (iso) => { try { return new Date(iso).toLocaleString(kit.lang, { dateStyle: "medium", timeStyle: "short" }); } catch { return iso; } },
  ready(fn) { readies.push(fn); },
  number: (value) => { try { return new Intl.NumberFormat(kit.lang).format(value); } catch { return String(value); } },
  // The page's header, as the dashboard's: an optional back button (a function, or one of your
  // screens' paths), the title (also the dashboard's), a description and actions at the end.
  header({ title, description, back, actions = [] }) {
    kit.title(title);
    const go = typeof back === "function" ? back : () => parent.postMessage({ type: "navigate", to: { screen: String(back) } }, "*");
    return h("header", { className: "head" },
      h("div", { className: "head-main" },
        back ? h("button", { type: "button", className: "btn ghost icon back", "aria-label": kit.t("kit.back"), onclick: go }, svgIcon(["M15 6l-6 6l6 6"])) : null,
        h("div", { className: "stack" }, h("h1", {}, title), description ? h("p", {}, description) : null)),
      actions.length ? h("div", { className: "row" }, ...actions) : null);
  },
  // A list's pager, as the dashboard's: "1–20 of 135" (or "Page 2" without a total) and Previous /
  // Next. \`page\` counts from 1; without \`total\`, \`more\` says whether there's a next page.
  pager({ page, size, total, more, onPage }) {
    const last = total === undefined ? (more ? page + 1 : page) : Math.max(1, Math.ceil(total / size));
    const label = total === undefined
      ? kit.t("kit.page", { page: kit.number(page) })
      : kit.t("kit.range", { from: kit.number(total ? (page - 1) * size + 1 : 0), to: kit.number(Math.min(total, page * size)), total: kit.number(total) });
    return h("nav", { className: "pager", "aria-label": kit.t("kit.pages") },
      h("span", { className: "muted small" }, label),
      h("div", { className: "row" },
        h("button", { type: "button", className: "btn outline sm", disabled: page <= 1, onclick: () => onPage(page - 1) }, kit.t("kit.previous")),
        h("button", { type: "button", className: "btn outline sm", disabled: page >= last, onclick: () => onPage(page + 1) }, kit.t("kit.next"))));
  },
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
addEventListener("message", (event) => {
  if (event.source !== parent) return;
  const data = event.data || {};
  if (Array.isArray(data.jobs)) { kit.jobs = data.jobs; if (data.type === "linked" && !data.id) dispatchEvent(new Event("linked")); }
  if (data.id && asked.has(data.id)) { asked.get(data.id)(data); asked.delete(data.id); return; }
  if (data.type === "init") { started = true; apply(data.theme, data.language, data.dir); }
});
// The save bar, as the dashboard's: a \`<div class="bar">\` holding the Save button becomes "Unsaved
// changes · Discard · Save" at the top, shown once something in <main> is edited (or \`kit.dirty()\`),
// hidden again by \`kit.saved()\`. Discard reloads the saved values.
const bar = document.querySelector(".bar");
kit.dirty = (on = true) => { if (bar) bar.hidden = !on; };
kit.saved = () => kit.dirty(false);
if (bar) {
  const save = bar.querySelector(".btn");
  if (save) save.classList.add("sm");
  const icon = svgIcon(["M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0", "M12 8v4", "M12 16h.01"]);
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-labelledby", "kitBarLabel");
  bar.replaceChildren(h("div", {}, icon, h("span", { id: "kitBarLabel", className: "bar-label", "data-t": "kit.unsaved" }),
    h("button", { type: "button", className: "btn ghost sm", "data-t": "kit.discard", onclick: () => location.reload() }), save));
  bar.hidden = true;
  const edited = (event) => { if (event.target instanceof Element && event.target.closest("main")) kit.dirty(); };
  addEventListener("input", edited);
  addEventListener("change", edited);
}
addEventListener("DOMContentLoaded", () => {
  apply(Q.get("theme"), Q.get("language"));
  // Ask for the theme and language too: a reloaded screen (Discard) gets no \`init\` of its own.
  ask({ type: "init" }).then((data) => { if (data && data.type === "init") { started = true; apply(data.theme, data.language, data.dir); } });
  // Outside the dashboard (or before init): draw once anyway.
  setTimeout(() => { if (!started) for (const fn of readies) fn(); }, 0);
});
`;

/** The kit's own strings (the save bar, the header and the pager), as the dashboard words them. */
export const KIT_COPY: TCopy = {
  en: {
    "kit.unsaved": "Unsaved changes",
    "kit.discard": "Discard",
    "kit.back": "Back",
    "kit.pages": "Pages",
    "kit.range": "{from}–{to} of {total}",
    "kit.page": "Page {page}",
    "kit.previous": "Previous",
    "kit.next": "Next",
    "kit.linked": "Linked",
    "kit.notLinked": "Not linked",
    "kit.link": "Link app",
    "kit.cantLink": "Ask someone who can change the store's settings to link it.",
    "kit.linkUpdate": "This version of the app can't be linked. Update the app first.",
  },
  ar: {
    "kit.unsaved": "تغييرات غير محفوظة",
    "kit.discard": "تجاهل",
    "kit.back": "رجوع",
    "kit.pages": "الصفحات",
    "kit.range": "{from}–{to} من {total}",
    "kit.page": "صفحة {page}",
    "kit.previous": "السابق",
    "kit.next": "التالي",
    "kit.linked": "مرتبط",
    "kit.notLinked": "غير مرتبط",
    "kit.link": "ربط التطبيق",
    "kit.cantLink": "اطلب ربطه من شخص يمكنه تغيير إعدادات المتجر.",
    "kit.linkUpdate": "لا يمكن ربط هذا الإصدار من التطبيق. حدّث التطبيق أولًا.",
  },
};
