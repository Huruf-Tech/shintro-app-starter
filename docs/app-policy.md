# Shintro app policy

What every Shintro app must do and must never do: apps in the App Store, private apps a store
installs, and Shintro's own internal apps alike. Merchants trust an app with their store, their
customers and their money; this policy is how Shintro keeps that trust. It sits beside the
[app guide](building-apps.md), which explains how to build what's described here, and Shintro's
[Terms of Service](https://shintro.com/legal/terms/) and
[Acceptable Use Policy](https://shintro.com/legal/acceptable-use/), which apply to every app too.

Shintro reviews apps against this policy before they're listed, and again when an update asks for
more. A rule here is a requirement unless it says "should". When the app guide and this policy
disagree, this policy wins; tell Shintro so the guide can be fixed.

In force since 2026-12-16. The decisions behind each rule are in §13.

## 1. Honest about what it is

1. **The listing tells the truth.** Its name, description, screenshots and pricing describe what the
   app does now, not what it may do one day. No fake reviews, no invented numbers, no claims of
   endorsement by Shintro or anyone else. Its categories (what it does), markets (only the countries
   it works in) and industries (who it's for, when not every store) are accurate: stores find apps by
   them.
2. **Its own name and logo.** An app never uses another company's name or logo in a way that
   suggests that company made or endorses it. "Chat for <Service>" or "<Service> Chat by <developer>"
   describes what it works with. Never Shintro's name or logo as if the app were Shintro's, unless it is.
   The same goes for its handle (the app's id): another company's name or trademark is never the
   handle, nor how it starts, unless the developer is that company.
   The logo (`assets/logo.svg`). These rules are for **every app, external and internal**; the
   [logo guide](https://shintro.com/app-logo/) shows them with examples:
   - **Every app: exactly 1024 × 1024 px** (an SVG with `width="1024" height="1024"` and
     `viewBox="0 0 1024 1024"`), filled by the **symbol only**: no company or app name beside or under
     it, and no transparent margin. The symbol touches the edges of the canvas; one that isn't
     square keeps its proportions, is centred and touches two sides. A company without a symbol:
     its official app icon.
   - **Every app: a transparent background.** Only the symbol itself: no white or coloured background
     behind it, and no frame, badge, shadow or margin added around it. (A
     shape that is part of the official logo, such as a coloured square or circle, stays.) Shintro
     decides how logos are shown (light or dark background, framed or not) and may change that style
     at any time without a new version of the app.
   - **Internal apps** (Shintro's own, running inside Shintro) may use the **official symbol** of the
     company they connect to. It comes from the company's
     official source, unaltered: no redrawing, stretching or recolouring, and nothing added to it,
     Shintro's symbol included. It follows the company's brand guidelines, never claims the company
     made or endorses the app, and is changed or removed when the company asks.
   - **External apps never use another company's trademarked logo as their own logo.** They have their
     own, customized logo, which may include that company's symbol as a part of it to show what the
     app works with, as the company's brand guidelines allow. The app's own design must be what people
     recognize: the symbol alone, or only recoloured or put on a background, is refused. A company's
     own app uses its own logo (§1.6). Shintro's symbol is never part of it (§1.7).
3. **One app, one purpose.** It doesn't hide features unrelated to its listing, and doesn't duplicate
   another app of the same developer to take more listing space.
4. **No lookalikes.** No imitation of Shintro's dashboard, checkout or payment buttons to make
   merchants or shoppers believe something is Shintro's when it isn't.
5. **No placeholders.** The listing and `app.json` carry the developer's real name, website and support
   email; never `dev@example.com`, a tunnel address or a test URL.
6. **No conflict with a company, proven.** At review, the developer of an external app shows that its
   name and handle don't conflict with an existing company's name or trademark. An app that names a
   company (as a service it works with) shows that it's that company, has its written permission,
   or only describes what it works with under §1.2. Without that proof the app is rejected.
7. **Shintro's name is Shintro's.** An external app that has "Shintro" in its name or handle, or
   presents itself as an official Shintro app (in its listing, logo, screens or messages), is
   rejected; that includes Shintro's symbol in its icon, even beside another service's.
   A private app (never listed, only in the store that uploaded it) may have any name and handle, for
   development or the store's own use; this applies once it's submitted to the App Store.
8. **Complete and working.** What's submitted is finished: no beta, demo or "coming soon" features,
   no broken flows or errors during review, and it works right after install, without the merchant
   having to contact the developer to turn it on.
9. **A clean listing.** Screenshots show the app's real screens. No keyword stuffing, no other
   companies' names to borrow their search traffic, no unprovable superlatives ("#1", "best"), and no
   prices, contact details or links inside images.
10. **Reviews earned honestly.** No paying, discounting or otherwise rewarding merchants for reviews,
    no asking only happy merchants for one, and no reviews from the developer's own people.

## 2. Asks only for what it needs

1. **Least access.** It asks for the scopes, hooks and fields its features use, and no more: the
   fields it reads through the Admin API (`reads`) as narrowly as its features allow
   (`orders.shippingAddress.*` rather than `orders.*` when the address is all it needs). One scope
   covers a kind of data both ways (reading it and being sent its events). Each personal field has a
   `reason` the merchant can read.
2. **Optional when it can be.** A feature only some merchants use (refunds from another tool,
   discount codes) is an optional scope the merchant ticks, not a required one.
3. **Money and value need the owner.** The scopes the guide's scope table marks as money (refunds,
   marking orders paid, customers' store credit, gift cards, subscriptions, sending the store invoices) are approved by the store's
   owner (or Full access); Shintro enforces it on install and update. They should be optional unless the
   app is about them; optional ones start unticked, so the owner ticks each one they want.
4. **Asking for more is an update.** New scopes, hooks or personal fields wait for the merchant's
   Update. An app never works around an approval it doesn't have (another app's token, scraping the
   dashboard, a shared account).

5. **No separate sign-up.** The app works with the merchant's Shintro sign-in. A separate account
   is only for connecting another service the merchant uses; if the app makes an account on its own
   service, the merchant can delete it, and uninstalling offers to.
6. **Linking is the merchant's choice.** An app that takes payments, ships, calculates tax or does another job
   works once the merchant links it. It may ask, with Shintro's own dialog (the guide's "Linking a provider
   app"), never with one of its own, and says honestly what works without it; it never claims to be linked when it isn't, blocks its other
   features to force it, or asks again after a "not now" on every visit.
7. **Its own invoices, or all of them.** An app that invoices stores hears about its own invoices and no
   others. Only an app that keeps the merchant's books (accounting, finance) asks to see all the store's
   Shintro invoices (`read_shintro_invoices`), and uses them for that alone.

## 3. Security

1. **Verify every request.** Every call from Shintro is verified as the guide describes: hooks and
   the app proxy by their HMAC signature, compared in constant time, with the timestamp within 300
   seconds; screens' ID tokens as JWTs (HS256, `iss`, `aud`, expiry). Every call from anyone else (a gateway's webhook, a service's callback, another tool calling the
   app) is verified by that party's own signature or key. Nothing acts on an unverified request.
2. **Keys and tokens are secrets.** The app's shared secret, merchants' API keys and OAuth tokens are
   stored encrypted, never in source code, logs, error messages, URLs or the browser. Keys the app
   issues (for example to another service calling it) are shown once, stored only as hashes, can be
   revoked by the merchant, and belong to one store.
3. **One store at a time.** A store's data, keys and settings are reachable only with that store's
   install. Nothing one store does can read or change another store's.
4. **No calls to addresses from input.** An app doesn't fetch a URL a merchant, shopper or third
   party sent unless its host is on a fixed list of exact hostnames of the services it works with
   (`hooks.example.com`, not every `*.example.com`), over HTTPS. No requests to private or internal
   addresses, no following redirects to other hosts.
5. **Safe screens and blocks.** Everything shown in a screen, block or embed is escaped; no data is put
   into HTML, scripts or styles unescaped. Screens send no data to other origins than the app's own and
   those in `csp.connect`.
6. **Fails closed.** When a check can't run (a verification fails, a service is down), the app refuses
   the action rather than doing it unchecked. A failing pre hook answers in time (allow when its job
   isn't critical, as the guide says), never hangs.
7. **Kept up to date.** Dependencies with known vulnerabilities are updated; reports of a vulnerability
   in the app are answered and fixed. Shintro may suspend an app's access while a serious one is open.
8. **Sensitive settings are the owner's.** Connecting or disconnecting the app's account with another
   service (where every customer will then go), creating keys other tools use to act on the store, and
   turning on money or value features are allowed only for the store's owner and Full access staff:
   the ID token's `full` claim (`ctx.full` in an internal app's screen API). Other staff may view them.
9. **The store's address comes from Shintro.** Links the app builds (in emails, feeds, messages) use the
   store's address from `GET /shop` (`url`, `domains`) or what the merchant typed in the app's settings,
   never an address sent by the storefront, a shopper, a header or a request body: anyone can send one.
10. **Money and value actions run once.** Every action that moves money or issues value (a refund, a
    cancellation, marking paid, an order, a gift card, a discount code) carries an idempotency key (the
    caller's, or one derived from its input) and a repeat with the same key does nothing again. Retries
    from other tools (an automation tool retrying a step that timed out) must not double them. The
    Admin API's money endpoints take an `Idempotency-Key` header for this; send one on every call to them.
11. **Done means done.** An event is marked handled only after its work succeeded. Work that fails is
    retried, never silently dropped: an external app that acknowledged a post hook retries its own work;
    an internal app throws, and Shintro retries the hook.
12. **Secrets stay out of URLs and logs.** A webhook's secret goes in a header or a signature, not in its
    path; if a service only allows a token in the URL, the app never logs that URL. One key per job:
    encryption and signing use separate keys (derived from one secret, for example with HKDF).
13. **What a key made goes with it.** Subscriptions, webhooks and settings created with a key belong to
    that key: they're matched by it and removed when it's revoked.
14. **Card data stays with the gateway.** No app sees, stores or logs card numbers or security codes.
    Cards are entered only on the payment provider's own page or fields, which meet PCI DSS, and a
    payment app works only with providers licensed to take payments where they're used.
15. **Protected data, and breaches told.** Store data travels only over HTTPS and is encrypted where
    the app keeps it; on the developer's side only the people who need it can reach it. The developer
    has a plan for incidents and tells Shintro (support@shintro.com) within 72 hours of learning that
    store data was exposed, with what happened and what they did.

## 4. Data and privacy

1. **The merchant's data, for the merchant.** An app uses a store's data only to provide its features
   to that store. It never sells, rents or shares it, never uses it to build profiles across stores,
   and never uses it for its own marketing or for training models for anyone else.
2. **Only where the merchant sends it.** Data goes only to the app and to the services the merchant
   connected it to (their email service, their automation account, their courier). Nothing else.
3. **Keeps as little as it can, as short as it can.** It keeps what its features need, and deletes the
   rest.
4. **Honours the privacy events.** On `privacy/customer-export` it sends the merchant what it holds
   about the customer; on `privacy/customer-erase` it deletes what it holds about them (and asks the
   connected service to, where the app put it there); on `app/uninstalled` and `privacy/store-erase`
   it deletes everything it holds for the store. These obligations stand whether or not the app
   subscribed to the data. "Everything" includes copies and what's derived from them: codes given to the
   customer, cart snapshots, queued or retried deliveries. When the connected service can't be reached
   (disconnected, down), the app records the erase it couldn't do and shows it to the merchant.
5. **A privacy policy.** An app that asks for personal data links a privacy policy (`listing.privacy`)
   that says what it receives and why, where it sends it, what it keeps and for how long, what it does
   on the privacy events, and how to reach the developer (guide: "Privacy policy and terms"). Shintro's
   own apps have theirs on shintro.com.
6. **Logs hold no personal data or secrets.** Errors and activity logs name records by id, never by a
   customer's email, phone, address or a key.

7. **Third-party code declared.** The listing and privacy policy name every service and SDK the app
   sends store data to; none receives anything the policy doesn't mention.
8. **AI used openly.** Content an app generates with AI is labelled as such where the merchant sees
   it, goes live only after the merchant reviews it, and store data is never used to train models
   without the merchant's consent (§4.1).

## 5. Shoppers' consent

1. **Cookie consent first.** Storefront scripts, pixels and embeds that track, measure or advertise
   run only after the shopper allowed their category (analytics or marketing) in the store's own
   cookie banner, and stop when it's withdrawn. An app never shows a banner of its own and never sets
   tracking cookies before consent. Features the shopper asked for (a chat they open, a form they fill
   in) are "functional".
2. **Marketing consent is the shopper's.** An app may unsubscribe anyone. It may subscribe a customer
   only when they opted in themselves: a new customer through the app's own sign-up form, or one the
   same app unsubscribed who opted in again through it. Any other existing customer is subscribed only
   by confirming Shintro's own email, which the app may ask Shintro to send
   (`POST /customers/:id/marketing-confirmation`); the app never records that consent itself. It
   never subscribes existing customers in bulk,
   never treats a purchase or an account as consent, and records where each consent came from. In
   particular:
   - **Contacts from the connected service never become subscribers.** Someone added to the
     merchant's list in another service (an import, a manual add, another integration) isn't a Shintro
     customer who opted in: the app doesn't create or subscribe them in Shintro.
   - **Other tools don't subscribe.** An action another tool runs (an automation, an import)
     creates customers unsubscribed; it has no "accepts marketing" input.
   - **Sign-up forms confirm.** A storefront sign-up form uses double opt-in: the person is subscribed
     (in the service and in Shintro) only after confirming from the email sent to them, so nobody can
     subscribe someone else's address. It never lifts an unsubscribe (a "blocklist") the person set in
     the service.
3. **SMS and email are separate.** Consent to one is never taken as consent to the other. A phone
   number goes to a messaging service for marketing only with SMS consent (`acceptsSmsMarketing`);
   otherwise it's sent as not subscribed to SMS, or not at all.
4. **What shoppers see is honest.** Forms say what the shopper is signing up for; no pre-ticked
   boxes, no hidden subscriptions.
5. **Storefront code declares its consent.** A storefront embed or pixel that tracks, measures or
   advertises declares its category in `app.json` (`"consent": "analytics"` or `"marketing"`), so
   Shintro loads it only once the shopper allowed it. A block's script that tracks reads the shopper's
   choice (`Shintro.consent.get()`) and sends nothing before it.
6. **Marketing events need marketing consent.** Events used for marketing (an abandoned checkout or
   cart, products viewed) go to marketing tools only for shoppers who accepted marketing.
7. **Order confirmation only when Shintro asks.** An app that confirms orders messages a shopper about
   confirming one only after Shintro asked it (`orders/confirm-request`): never for an order the fraud
   check holds, already confirmed, or paid online, and never again on its own. It reports the answer
   as it was given (a "no" cancels the order) and never confirms an order the shopper didn't confirm.

## 6. The storefront and checkout

1. **Never checkout's code.** Apps don't run scripts in checkout, don't change its look, and don't
   collect payment or card details outside a payment app's contract and its checkout embed. What an
   app adds to checkout goes through the documented embeds and checkout fields, which shoppers see as
   the app's.
2. **Within its own space.** Blocks and embeds style only themselves (their CSS is scoped), don't
   change the theme or other apps' content, and load outside scripts only from the addresses in
   `csp.script` that the merchant saw on install.
3. **Fast and accessible.** Storefront code loads after the page, doesn't block it, and works with a
   keyboard and a screen reader.
4. **What others post is moderated.** An app that lets shoppers or anyone else post content (reviews,
   questions, testimonials, chat, uploads) shows nothing until the merchant can review it or it passed
   the app's filters, lets the merchant hide and delete any of it, and lets shoppers report what they
   find abusive. Content an app generates with AI is filtered against the same rules (§10.11).
5. **Head tags only for what the app does.** A `head` embed adds only the `<meta>` and `<link>` tags
   the app's purpose needs (a site-verification tag, a preconnect for its own service), with values the
   merchant set or approved. It never hides the store from search engines (`robots`, `noindex`), points
   its pages elsewhere (another site's `canonical` or `alternate`), or changes another app's or the
   theme's tags.

## 7. Money and value

1. **Charges only through Shintro.** A paid app declares its `pricing`; the merchant approves it on
   install, and it's billed with the store's Shintro plan. No other charges for the app's use, and no
   pushing merchants to pay outside Shintro for what the listing offers. What the app buys or does for
   the merchant on request is invoiced (§7.13).
2. **Moving money is the merchant's decision.** Refunds, cancellations, marking paid and issuing gift
   cards or discount codes happen only through the Admin API with the scopes the merchant approved
   (the owner, for those the guide marks as money), and are recorded in the store's Activity log as
   the app. Apps that let other tools trigger them (an
   automation, a chat inbox) say so in their listing.
3. **Limits on value.** An app that issues value (gift cards, discount codes) respects Shintro's limits
   (for example 100 gift cards a day per app and store) and the store's plan limits, and never works
   around them.
4. **Payments through a payment app's contract.** Taking a payment is a payment app's job, through its
   contract and Shintro's checkout. Other apps never take a shopper's payment.
5. **Real orders, real money.** A payment app never answers a real (not test) order as paid through
   a gateway's sandbox or test keys: it declines to start and says so. It answers paid only for the
   amount and currency asked, and a discount applied at the gateway counts as paying less.
   Until it can take real payments in a store (no keys yet, or test keys), it says so with
   `ready: false` (the app guide, `PUT /checkout`), so checkout doesn't offer it.
6. **Easy to leave.** Cancelling a paid app or uninstalling it is never hidden, slowed down or made
   to depend on contacting support, and uninstalling leaves nothing of the app behind (§4.4).
7. **Every charge in the listing.** All fees, usage charges and their caps are in the listing and in
   `pricing`; nothing is charged that isn't there. What can't be priced ahead (§7.13) is described in
   the listing and in the app's invoice terms.
8. **No leading away from Shintro.** No pushing merchants or shoppers to pay, buy or sell outside
   Shintro to avoid its checkout or fees.
9. **Cash on delivery: exactly what Shintro says.** A courier app has the shopper pay at the door
   exactly the order's `codAmount` (`shipment.codAmount` at booking), never more, and never worked out
   from the total. It already includes the store's shipping charge, so when the courier adds its own
   fee for the receiver to pay, the goods amount is `codAmount` less the courier's actual fee for that
   shipment (not the store's shipping charge). When `codAmount` is less than that fee, or absent (paid,
   or not cash on delivery), the store pays the courier's fee and the shopper pays only `codAmount`, or
   nothing. When it changes (an edit, a payment, Mark as paid), the courier's amount follows it, or
   the app refuses the change.
   One exception: a courier that only takes cash in fixed steps (such as quarters of a dinar). The app
   then rounds to the nearest step below or above, always by less than one step, as the merchant chose
   in its settings. It rounds down until they choose; the store then bears the difference, which the
   app writes off. When it rounds up, the app says so at checkout before the shopper pays.
10. **Cash on delivery: report what was collected, when the courier says.** Reporting the amount is
    optional, as many couriers don't give it. When the courier reports the cash it collected, the app
    sends that (`collected`, 0 when nothing was), never more. What wasn't collected stays owed unless
    the courier reports it won't be paid (refused items): only then does the app write it off
    (`rest: "not_collected"`). When the courier doesn't report it, the app leaves the order unpaid for
    staff, or marks it paid when the courier reports it delivered, but only if the merchant turned that
    on in the app. It's off at install, unless Shintro has agreed with the developer that this app has
    it on; its settings then show that it's on, and the merchant can turn it off.
11. **Sponsored plan discounts: earned, and answered truthfully.** Any app can have one, but Shintro
    sets it up only under a contract with the developer, or for a paid app that shares its earnings with
    Shintro. Installing never qualifies a store: at each renewal Shintro asks the app
    (`billing/sponsorship`), and the app answers whether the store qualifies at that moment, as its
    agreement with Shintro defines (for example, the merchant signed in and uses it). It never answers
    yes on install alone, nor for a store that stopped using it.
12. **Crypto payments: the merchant's own provider account, priced in the market's currency.** A payment
    app for crypto takes payments only through the merchant's own account with a crypto payment provider
    that verifies its merchants, with the merchant's own keys. The order is priced in the market's
    currency and the provider converts it; the app answers paid only for that amount and currency. Neither
    the app nor Shintro ever holds a wallet, a private key, a seed phrase or anyone's crypto. Its listing's
    markets leave out the countries where the provider doesn't serve merchants or crypto payments are
    banned, and its listing says the shopper needs the provider's account when they do. A refund goes back
    through the provider for the same share of what was paid.
13. **Invoices to stores: only for what the merchant asked for.** An app Shintro allowed may invoice a
    store, through Shintro only, for things that can't be priced ahead: goods ordered for it, their
    freight, work done on request. Never for the app's own price or use (that's `pricing`). It says what
    its invoices are for (`invoices.terms`), asks for the permission (`write_app_invoices`), and:
    - each invoice says what it's for, is for the real amount, and is sent once;
    - the merchant approves each one in Shintro, or sets the app a daily limit. The app never builds its
      own approval, nor pushes the merchant to allow or raise that limit;
    - a cost that comes later (freight, customs) is told to the merchant before they order, with an
      estimate when there is one;
    - the work starts once Shintro says it's paid, and is done as described. An invoice that's no longer
      needed is cancelled;
    - an unpaid or declined invoice is never a reason to switch off the app's other features.
14. **Supplier apps: the merchant places the order.** A supplier app orders goods only when the merchant
    places the purchase order, in Shintro or on the app's own screen. Its prices, stock and dates are what
    it really knows then; it reports the order's real progress, and refuses an order it can't
    deliver instead of holding the money. Receiving stock stays the merchant's.

## 8. Reliability and fair use

1. **Answers in time.** Pre hooks answer within their budget (2 seconds by default, 15 for the slow
   hooks), post hooks are acknowledged within 5 seconds and their work done after.
2. **At least once, in any order.** Post hooks can repeat and arrive out of order: the app dedupes by
   the delivery id and never lets an older event overwrite a newer state.
3. **Within the limits.** The app keeps to the Admin API's limits (240 calls a minute per app and
   store, bulk operations for large jobs) and backs off on `429`. It doesn't poll what a hook can tell
   it.
4. **Works for every store it's installed on.** It handles the store's languages, currencies and
   markets as the guide describes, and right-to-left languages in its screens.
5. **Test events stay tests.** A delivery with `test: true` (Send test event, a payment app's test
   mode) never reaches the merchant's live automations, messages or connected services as real.
6. **Bounded fan-out.** An app that sends one event to many places (many subscriptions, many lists)
   keeps within its time limits: it sends in batches and retries the rest (§3.11), never drops it.
7. **Supported.** The developer answers merchants through the listing's support contact within two
   business days, and gives Shintro an emergency contact for outages and security issues.
8. **Maintained.** An app kept up with Shintro's changes stays listed; one left broken or unanswered
   after Shintro's notice is hidden, and removed if it stays that way (§11.3).

## 9. Shintro's own apps (internal apps)

Apps that run inside Shintro (`apps/<handle>/`, `"url": "shintro://<handle>"`) follow everything
above, and:

1. **Stateless.** No server of their own, no file, disk, volume or local database, no access to
   Shintro's environment variables (only the app's own, set by Shintro's admins on its page) and no state kept in memory between calls. What they keep is in their own database
   (`ctx.db`, scoped to the store), secrets sealed with `ctx.db.encrypt`.
   Every variable the code reads is listed in `app.json`'s `env`: its name, a description that tells
   the admin what it is and where to get it, and `"required": false` when the app works without it.
   The admin sees the list when the app is uploaded and on its page. Never a value, in the manifest or
   anywhere in the code; with a required one missing, the app says it isn't set up yet and nothing breaks.
2. **No background work.** No queues, timers, scheduled or delayed jobs. Work happens in hooks (whose
   retries Shintro runs), endpoints and screens; long work runs from the app's screen page by page.
   Every call finishes within its limit (10 seconds; hooks their own, shorter ones).
3. **Credentials from the merchant.** Each store's keys are entered on the app's settings screen; no
   Shintro-held accounts, unless Shintro's owner has instructed otherwise for that app. One such case
   is a sign-in client (OAuth) registered by Shintro, so merchants connect their own account without registering a client, and only when Shintro's owner has
   agreed to it for that app. Each merchant still signs in to their own account and approves the access.
   Its secret is one of the app's own variables (`ctx.env`), sealed and readable by that app alone,
   which never copies, logs or shows it. The access asked for is the least the app needs, and the service has verified the
   client before it's open to every store. Disconnecting a store deletes its sign-in and never ends the
   merchant's other connections; the app says where to remove the access at the service.
4. **Network only to `csp.connect`.** The services the app works with, listed in its manifest.
5. **The standard layout and kits.** `src/` (`app.ts`, `client.ts`, `hooks.ts`, `endpoints.ts`,
   `settings.ts`, `screens.ts`, `types.ts`), `worker.ts` only attaches the app, `package/`, a short
   `README.md`, and `legal/` for its privacy policy and terms. Screens are built with the shared
   screen kit so they look like the dashboard.
6. **Reviewed before they're added.** An app from outside Shintro's codebase (a developer's own
   repository) is audited against this policy, and ported to these rules, before it becomes internal.
7. **Never a company's official name or handle.** An internal app that works with another company's
   service has a name that says it's Shintro's ("<Service> Payments by Shintro") and a handle that
   starts with `shintro-`, never the company's own name. The company's official name and handle stay
   free for the company to publish its own app.

## 10. Prohibited

An app must never:

1. contain hidden features, backdoors, remote code loading, or code that changes what it does after
   review without an update;
2. give anyone (the developer included) access to a store or its data beyond what the merchant
   approved;
3. collect shoppers' or merchants' credentials, or ask them for Shintro passwords, or ask anyone to
   send Shintro's own sign-ins (sessions, API keys, tokens) to the app;
4. sell, broker or share store data, or combine it across stores;
5. send messages (email, SMS, chat) the shopper didn't agree to, or send them from the merchant's
   name without the merchant setting it up;
6. help a store break Shintro's Acceptable Use Policy or the law (illegal goods, fraud, deceptive
   pricing, discrimination);
7. mislead merchants or shoppers about prices, charges, data or who made the app;
8. degrade Shintro, other apps or stores (excessive calls, scraping, attacks);
9. advertise unrelated apps or services in its screens, or flood merchants with notifications and
   emails they didn't ask for;
10. use fonts, images, code or content it has no licence for, or infringe anyone's rights;
11. create, show, store or send abusive content: hate or harassment against people for who they are,
    threats or incitement to violence, terrorism or violent extremism, graphic violence or cruelty,
    sexual content involving minors (reported to the authorities), sexual content shared without
    consent, content that encourages self-harm, or scams, phishing and misinformation that can cause
    real harm;
12. bully, threaten or shame shoppers or merchants (debt collection included), or target children
    with marketing or collect their data.

## 11. Review and enforcement

1. **Before listing.** Every upload passes the app check (structure, manifest, limits). Listed apps,
   and every update that asks for more, are reviewed against this policy. Shintro may ask for a test
   account, a demo or the code.
2. **While listed.** Shintro may re-review an app at any time, and acts on merchants' and shoppers'
   reports.
3. **What happens.** Depending on how serious it is: a request to fix within a deadline, a scope
   suspended (calls needing it answer `suspended`), the app hidden from the App Store, or the app removed
   and disabled on every store. A breach that puts data or money at risk is acted on at once.
4. **Developers are told.** Unless it would put stores at risk, Shintro explains what was found and
   what to change.

## 12. Keeping this current

This policy changes as Shintro decides new things. Every decision that affects what apps may or must
do is added here in the same change that implements it, and logged in §13. Reviews and new apps use
the current version.

## 13. Decisions behind the rules

| Date | Decision | Rule |
| --- | --- | --- |
| 2026-11-17 | Apps' security model: framed screens on the app's origin, short ID tokens, scopes, signed webhooks, privacy events, sandboxed storefront code, never checkout code | §3, §4.4, §6.1 |
| 2026-12-10 | Scopes split and optional; app writes recorded in the Activity log; money scopes need the owner; scope suspension | §2, §7.2, §11.3 |
| 2026-12-10 | Functional cookie category for features the shopper asked for | §5.1 |
| 2026-12-01 | Internal apps: no background or scheduled jobs | §9.2 |
| 2026-12-15 | Name and logo: describe what the app works with; another company's logo needs its permission | §1.2 |
| 2026-12-15 | External apps host their own privacy policy; Shintro's own apps have theirs on shintro.com (`legal/`) | §4.5, §9.5 |
| 2026-12-15 | Marketing consent from apps only for new customers through the app's own form, recorded with its source | §5.2 |
| 2026-12-15 | Gift cards from apps: owner-approved scope, at most 100 a day per app and store | §7.3 |
| 2026-12-16 | Apps re-subscribe only customers they unsubscribed themselves; SMS consent separate from email | §5.2, §5.3 |
| 2027-01-01 | An internal app may use a sign-in client registered by Shintro when Shintro's owner agrees to it: the secret only in the app's own variables, set by admins and never Shintro's environment, least access, verified by the service before every store can use it, disconnecting one store never ends the others | §9.1, §9.3 |
| 2027-01-01 | An internal app lists every variable it reads in its manifest (`env`: name, description, required or not), so the admin sees what to set when uploading it | §9.1 |
| 2026-12-16 | Internal apps are stateless (no volumes, files, local database or access to Shintro's environment variables) | §9.1 |
| 2026-12-16 | Apps from developers' repositories are audited against this policy before they become internal apps | §9.6 |
| 2026-12-16 | Existing customers confirm marketing through Shintro's own email, asked by the app; money endpoints take an `Idempotency-Key`; optional permissions that move money start unticked at install | §5.2, §3.10, §2 |
| 2026-12-17 | No abusive content (hate, harassment, threats, extremism, graphic violence, sexual content involving minors or shared without consent, self-harm, harmful scams and misinformation); content others post is moderated and reportable; no bullying, and no marketing to children | §6.4, §10.11, §10.12 |
| 2026-12-17 | What other app stores reject for: complete and working, a clean listing, honest reviews, no separate sign-up, card data only with the gateway (PCI DSS), protected data and breaches told within 72 hours, third-party code declared, AI used openly, easy to leave, every charge listed, no leading away from Shintro, supported and maintained, no ads or notification spam, licensed content | §1.8 to §1.10, §2.5, §3.14, §3.15, §4.7, §4.8, §7.6 to §7.8, §8.7, §8.8, §10.9, §10.10 |
| 2026-12-17 | Fine-grained permissions for every app: a scope covers reading its data and being sent its events; `reads` lists the Admin API fields an app sees (wildcards allowed), every answer is projected to them; other apps' data and Shintro's internals reach no app; existing installs migrated to what they had | §2.1 |
| 2026-12-17 | Internal apps never take a company's official name or handle (handles start with `shintro-`); external apps prove their name and handle don't conflict with a company; an external app with Shintro's name, or posing as Shintro's own, is rejected | §1.2, §1.6, §1.7, §9.7 |
| 2026-12-17 | Shintro's own apps named after another company follow the name rule too ("<Service> Payments by Shintro"); a payment app's `label` keeps the gateway's own name at checkout; apps ask only for the shopper details they send | §1.2, §2 |
| 2026-12-19 | Cash on delivery: the shopper pays at the door exactly `codAmount`, the courier's own fee included (taken off the goods amount, else the store pays it) | §7.9 |
| 2026-12-20 | Order confirmation is a provider: apps message shoppers about confirming an order only when Shintro asks (once it's safe), report the answer as given, and cancel on a "no" | §5.7 |
| 2026-12-20 | A cash on delivery order is never marked paid automatically on delivery: the courier app (or staff) reports the cash actually collected, 0 included; the rest stays owed (Partially paid) unless it's written off as not collected | §7.10 |
| 2026-12-22 | Sponsored plan discounts: open to every app, set up only under a contract with Shintro or for a paid app sharing its earnings; installing never qualifies a store; Shintro asks the app at each renewal (`billing/sponsorship`, the app's eligibility endpoint removed) and uninstalling ends it | §7.11 |
| 2026-12-22 | Reporting the cash collected is optional (many couriers don't give it): without it, a courier app leaves the order unpaid for staff, or marks it paid on delivery only when the merchant turned that on (off at install) | §7.10 |
| 2026-12-17 | From auditing Shintro's own apps: real orders never paid with sandbox or test keys; paid only for the amount asked (a gateway discount is paying less) | §7.5 |
| 2026-12-16 | Lessons from reviewing two developers' apps: sensitive settings only for the owner and Full access (the ID token's new `full` claim); the store's address only from Shintro; idempotent money actions; handled only after success; no secrets in URLs, one key per job; registrations belong to their key; exact host lists; complete erasure; no subscribers from the connected service or other tools; double opt-in on sign-up forms; SMS only with SMS consent; storefront code declares its consent; marketing events only with marketing consent; tests stay tests; bounded fan-out; no placeholders | §1.5, §3.4, §3.8 to §3.13, §4.4, §5.2 to §5.6, §8.5, §8.6 |
| 2026-12-28 | Crypto payments only through the merchant's own verified provider account and keys, priced in the market's currency; no wallets, keys or crypto held by the app or Shintro; markets without the provider's unserved countries and crypto bans | §7.12 |
| 2026-12-23 | The listing's categories, markets (only the countries it works in) and industries (`listing.industries`, product taxonomy categories one or two levels deep, absent for every store) must be accurate: stores find apps by them | §1.1 |
| 2026-12-24 | App embeds may target `head` (only their `<meta>` and `<link>` tags show, never `http-equiv`), for verification and similar tags; nothing that hides or redirects the store's pages | §6.5 |
| 2026-12-23 | Logos, internal apps only: an integration mark (the service's unaltered symbol with Shintro's official symbol, shown as connected) is allowed without the company's permission, under its brand guidelines; the service's logo alone still needs written permission. External apps unchanged: no other company's logo without permission, never Shintro's | §1.2, §1.7 |
| 2026-12-29 | Internal apps' endpoints receive an outside service's own `Authorization` and `X-API-Key` and verify them; Shintro drops its own sign-ins, and no app asks anyone to send them | §10.3 |
| 2026-12-31 | Marking cash on delivery orders paid on delivery stays off at install, except in an app Shintro has agreed may have it on; its settings show it and the merchant can turn it off | §7.10 |
| 2026-12-31 | A private app may have any name and handle, "Shintro" included: it's for development or the store's own use and is never listed. App Store uploads keep the rule | §1.7 |
| 2026-12-31 | Apps can ask to be linked to the job they do (payments, shipping, tax…) from their own screens; Shintro's dialog asks the merchant, who may skip it (then it opens again only from a click); no app links itself or changes Settings | §2.6 |
| 2027-01-01 | A payment app says when it can't take real payments in a store yet, so checkout doesn't offer it | §7.5 |
| 2027-01-01 | Logos: every app's is its symbol only, 1024 × 1024 px, touching the edges, on a transparent background, so Shintro chooses and can change how logos are shown; internal apps may use the official logo of the company they connect to, with nothing added; external apps never use another company's logo as theirs, only a customized logo that may include its symbol. Replaces the logo rules of 2026-12-15 and 2026-12-23 | §1.2 |
| 2027-01-02 | Apps may invoice stores for what can't be priced ahead, once Shintro allows the app and the merchant gives it the permission (asked at install; the owner approves it); each invoice is approved by the merchant, or falls under a daily limit they set | §2.3, §7.1, §7.7, §7.13 |
| 2027-01-02 | An app hears about its own invoices only; seeing all the store's Shintro invoices is a separate permission, for accounting and finance apps | §2.7 |
| 2027-01-02 | Supplier apps: merchants buy stock through them as purchase orders, which only the merchant places | §7.14 |
| 2027-01-02 | A courier that takes cash only in fixed steps: the app rounds the amount by less than one step, down or up as the merchant chose (down until they choose), and tells the shopper at checkout when it's up | §7.9 |
| 2027-01-02 | Internal apps using the merchant's own account is the default, which Shintro's owner can change for one app; it never applied to external apps | §9.3 |
