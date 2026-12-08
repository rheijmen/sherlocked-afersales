# Stream: app (branch stream/app)

Phase 1 skeleton of the host PWA: Next.js 16 (App Router, TypeScript), meant for Vercel. Flow and look follow `docs/prototype/host-app.html`.

## Status on 2026-12-08

Builds, runs and passes tests locally. Demo mode runs the full flow end to end (simulated payment). Live mode reads the Quinbook catalogue (GET only). The order route exists but sits behind `ORDERS_ENABLED`, which is off; the SumUp provider is a stub for the sumup stream. No Vercel project is linked to this repo (checked via the Vercel API: no project for `rheijmen/sherlocked-afersales`), so no preview was made.

| Question | What was tried | Result | Evidence | Conclusion |
|---|---|---|---|---|
| Does the app build and pass tests? | `npm run typecheck`, `npm test`, `npm run build` | Typecheck clean, 28 tests passing (catalogue builder, quote, sale service, formatting, category visibility), production build OK | local runs on 2026-12-08 | Skeleton is sound |
| Does the full host flow work? | Playwright on `next start` (demo): login by letter B, Jesse Bos; EUR 150 voucher, terms in 3 steps, agree; EUR 100 voucher (no terms again); Sweater Black, size M; cart; guest picker "Net klaar" > The Vault > guest; pay; simulated decline (retry banner "Poging 2 van 3"); simulated paid | Paid screen with two codes, value and valid-until date (36 months), masked recipient, host name. No console errors | screenshots in the session scratchpad | Flow matches the prototype |
| Is price and stock re-checked before payment? | Tampered the cached price on the tablet (EUR 0.01), then checkout | Server quote flagged "prijs is nu € 85,00"; "Winkelwagen bijwerken" applied the server price | `POST /api/checkout/quote` | Day-old tablet data is safe |
| Do Test and Specials show only where they should? | Unit test + Playwright with "Test Account" | Normal host at the Beurs: Vouchers, Clothing, Home. At the Alchemist: + Specials. Test account: + Specials + Test. TEST items are refused for non-test hosts by the server | `tests/format.test.ts`, `tests/quote.test.ts` | As specified |
| Does the live catalogue read work? | `DATA_MODE=live`, `GET /api/catalogue` | HTTP 200 from Quinbook, but every app category is empty: the Quinbook categories Vouchers, Clothing, Home, Specials, Test do not exist yet. Room prices: 13 rows (All Days only) | Quinbook `GET /v1/stock/en`, x-request-ids `bc879032e1f24929a91da6e7163d4073`, `e24fe0b5c47b4f38afeade2eb51fac19` | Works; waits for Rik to create the categories and the six voucher items |
| How do items link to categories? | Read the live response | `categoryIds` is a comma-separated string (e.g. `"2771,4599"`), `iStockCategory` is always null, `categorySorts` holds `"cat:sort"` pairs. Existing categories: "Aftersale \| Giftcards \| Shop", "City Games", "General Gift Card", "The Alchemist", "The Architect", "The Vault", "Backend cancellation" | same reads | The app maps its categories to Quinbook category names in `src/config/app.ts` |
| Does a real merch read render? | Ran the builder on the live response with Clothing mapped to "Aftersale \| Giftcards \| Shop" (scratch test, not committed) | All merch with photos, prices and stock (Sweater Black 60, Blue -1 shown as sold out). Room vouchers in that category were classed as vouchers, so they would go through the terms flow, not as merch | scratch run | Mapping to a mixed category works but is messy: dedicated categories are better |
| Are secrets kept off the browser? | Grepped the client bundle (`.next/static`) for the Quinbook and SumUp values and for `api3.quinbook`/`client_credentials` | Not found; only a UI text mentions the flag name | grep on 2026-12-08 | Quinbook is called only from server routes |
| Installable and offline? | Playwright: service worker registered, reload while offline | Caches `shell-v1` (4) and `static-v1` (10); offline reload shows the login screen; catalogue comes from localStorage | Playwright run | PWA works; install prompt itself needs HTTPS (Vercel) |

## Update 2026-12-08 (orchestrator rules, prototype commit 3cfeb26)

| Question | What was tried | Result | Evidence | Conclusion |
|---|---|---|---|---|
| Sizes and colours grouped on `<main article> \| <variant>`? | Builder groups on the text before the first ` \| ` in sized categories (Clothing, Specials); sizes ordered XS..XXL, colours in Quinbook order | `Hat \| Blue` / `Hat \| Black` become one tile "1 van 2 kleuren"; sweaters "4 van 6 maten" | `tests/catalogue.test.ts`, Playwright | As specified. Room voucher names with pipes are not affected (only sized, non-voucher items) |
| Sold out still tappable, with a report? | Tap a grey size, and a sold-out single item (Mug) | Modal "Wil je melden dat de voorraad van Hat Black op is?" with Annuleren / Ja, melden, then toast "Gemeld: Hat Black is op". `POST /api/stock-reports` answers 202 and only logs on the server | Playwright, server log line `stock report` | Where the report goes (OS, mail, Telegram) is still open: route is a stub |
| Players category | Players after Vouchers: Net gespeeld / Moet nog beginnen / Ander e-mailadres, booking with current players and price, stepper capped at the room max, difference to pay, line into the normal cart, paid | Vault 4 -> 6 weekday: EUR 199 -> 219, pay EUR 20.00; email search finds the booking or says "Geen boeking van vandaag op dit adres"; Brain Fog: no price per player | `tests/quote.test.ts` (players), Playwright | UI done against a MOCKED `GET /api/bookings` (demo data; live answers 501). Server re-checks the difference in `/api/checkout/quote`. Booking update in Quinbook is not built: `quinbookOrderBooker` refuses players lines until the quinbook stream knows the API |
| Catalogue like the SumUp export | Demo data: 4 sweater colours (55), Premium Sweater (65), T-shirt White/Blue (29.95), Hat Blue/Black (25), Tote (10); Home: Emerald Flame, Medusa, Vandermist, Dream Journal, Mug (15), sizes XS-XXL | 32 tests passing, build OK, both Playwright runs without console errors | local runs | Demo mirrors the target catalogue |

Price column for players (orchestrator, 2026-12-08, after the quinbook stream's finding): taken from the booking's own sku (`orderItems[].skuName` Weekdays / Weekends / Holidays), never from the weekday (`weekendFromSkuName` in `src/lib/players.ts`). When the live booking route exists, Quinbook's cart calculate becomes the final price and the server quote compares against it. Players lines stay refused by the live booker until Rik OKs the quinbook stream's TEST run.

Open: host commission on players (none in the app today).

## What is built

- **Server routes** (the only code that talks to Quinbook; `server-only` guards the build):
  - `GET /api/catalogue`: demo data or Quinbook `GET /v1/stock/en`, grouped by app category; sizes grouped from names like `Name | M`; vouchers keep credit (`digitalValue`) and price as separate numbers; free-amount (`VARIABLE`) items are left out. 5-minute server cache.
  - `POST /api/checkout/quote`: fresh Quinbook read, then price, stock, test-item and EUR 1 minimum checks. Read-only.
  - `GET /api/guests`: masked guest buttons (demo only; live answers 501). Full emails stay on the server, the tablet sends a guest ref.
  - `GET /api/config`: hosts, default location, data mode, flag state.
  - `POST /api/sales`, `GET /api/sales/{id}`, `POST /api/sales/{id}/cancel`: the order route. Answer 503 while `ORDERS_ENABLED` is off.
- **Sale service** (`src/lib/order/service.ts`): re-check, log the sale with the host, payment on the reader with auto-retry up to 3 declines, only then the Quinbook order (cart, checkout, payment `"sumup"` with the SumUp transaction code), then read the voucher codes. Idempotent per checkout. Paid but booking failed becomes `needs_repair`, never charged twice.
- **Quinbook client** (`src/lib/quinbook/client.ts`): OAuth client_credentials as in `scripts/phase0/lib.mjs`; `quinbookWrite` refuses every write while the flag is off.
- **SumUp stub** (`src/lib/payment/sumup.ts`) implementing `PaymentProvider` (`startCheckout`, `getResult`, `cancel`), with the proven endpoints noted for the sumup stream.
- **Screens** (`src/components/HostApp.tsx`): login by surname letter then name; left rail with Vouchers, Players, Clothing, Home (+ Specials, Test); sizes and colours as a second layer, sold-out report; cart; voucher terms once per cart; stepped recipient picker; pay screen with retry banner; fail, repair and paid screens; NL/EN toggle on guest screens; FAQ chat; room prices modal; Sherlocked yellow, never green.
- **PWA**: `app/manifest.ts`, icons, `public/sw.js` (shell and static cache, product images cache-first, catalogue network-first, sales never cached). The tablet keeps the catalogue in localStorage and refreshes it daily or on tap ("vernieuwen" on the login screen).
- **Config** (`src/config/app.ts`): host list (placeholder names), locations Beurs / Alchemist, category mapping. A tablet sets its location once with `?location=alchemist`.

## Not done, handed over

| What | Who |
|---|---|
| Fill `src/lib/payment/sumup.ts` (checkout on the Solo, result by webhook or polling, terminate) and a webhook route | sumup stream |
| Guest email -> Quinbook customer (`iCustomer`): lookup or create without mailing | quinbook stream |
| Second cart line: is `{ iCart, iSku, quantity }` the right body? | quinbook stream |
| Field names of `issuedCoupons` (code, value, valid until) | quinbook stream |
| Live guest list (who just played / plays next), masked | quinbook stream, needs Rik's OK for real guest data |
| A real sales log instead of the in-memory one (lost on Vercel between instances) | os stream decides where |
| Host list from OS instead of code | os stream |

## How to run

```bash
npm install
npm test            # unit tests
npm run dev         # http://localhost:3000, demo data
```

Live catalogue (read-only) in a cloud session: `DATA_MODE=live NODE_USE_ENV_PROXY=1 npm run dev` with `QUINBOOK_CLIENT_ID`/`QUINBOOK_CLIENT_SECRET` set. See `.env.example`.

## Created or changed in Quinbook / SumUp

Nothing. Only `GET /v1/stock/en` and the auth token call.
