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
| Players category | Players after Vouchers: Net gespeeld / Moet nog beginnen / Ander e-mailadres, booking with current players and price, stepper capped at the room max, difference to pay, line into the normal cart, paid | Vault 4 -> 6 weekday: EUR 199 -> 219, pay EUR 20.00; email search finds the booking or says "Geen boeking van vandaag op dit adres"; Sherlock's Brain Fog: no price per player | `tests/quote.test.ts` (players), Playwright | UI done against a MOCKED `GET /api/bookings` (demo data; live answers 501). Server re-checks the difference in `/api/checkout/quote`. Booking update in Quinbook is not built: `quinbookOrderBooker` refuses players lines until the quinbook stream knows the API |
| Catalogue like the SumUp export | Demo data: 4 sweater colours (55), Premium Sweater (65), T-shirt White/Blue (29.95), Hat Blue/Black (25), Tote (10); Home: Emerald Flame, Medusa, Vandermist, Dream Journal, Mug (15), sizes XS-XXL | 32 tests passing, build OK, both Playwright runs without console errors | local runs | Demo mirrors the target catalogue |

Price column for players (orchestrator, 2026-12-08, after the quinbook stream's finding): taken from the booking's own sku (`orderItems[].skuName` Weekdays / Weekends / Holidays), never from the weekday (`weekendFromSkuName` in `src/lib/players.ts`). When the live booking route exists, Quinbook's cart calculate becomes the final price and the server quote compares against it. Players lines stay refused by the live booker until Rik OKs the quinbook stream's TEST run.

Open: host commission on players (none in the app today).

## Quinbook category names, 2026-12-08

Rik named the categories in Quinbook with an "Aftersale" prefix. Live read (`GET /v1/stock/en`, x-request-id `e4f8ce27e1f146ce9972f18ed46b89d9`): **Aftersale Vouchers** (5539, 0 items), **Aftersale Clothing** (5542, 2 items: Hat | Blue, Hat | Black), **Aftersale Shop** (5545, 0 items), **Aftersale Specials** (5548, 0 items). No Test category; no "Vrij bedrag 9%/21%" items yet. The old mixed category "Aftersale | Giftcards | Shop" (4599) still holds the size-less merch and room vouchers; the app ignores it.

The app now drops the prefix when matching (`stripAftersale` in `src/lib/catalogue/build.ts`): "Clothing" matches "Aftersale Clothing". The app's live `/api/catalogue` shows Clothing > Hat with Blue/Black at EUR 25; remaining warnings: no Test category, no free-amount items. The Hat items have stock tracking off in Quinbook, so the app shows them as always available.

## Players price from Quinbook, and "Vrij bedrag", 2026-12-08

Per Rik via the orchestrator. Logic mirrors the booking portal (SherlockedTeam/sherlocked-booking-portal: `src/lib/modify.ts`, `src/lib/room-policy.ts`, `.claude/skills/quinbook/SKILL.md`).

| Question | What was built / tried | Result | Conclusion |
|---|---|---|---|
| Players price | Server-side only (`POST /api/players/quote`, also used by the cart re-check and the sale). Live: `GET /v2/order/{id}` -> pick the room line (MULTI_ITEM on a multi-room booking without a named room) -> room policy bounds (ROOM_FULL) -> `POST /v2/order/{id}/to-cart` -> `PATCH .../items/{iCartItem} {quantity}` (cart line matched on iSku + slot, never index 0) -> `GET .../calculate` -> delta = new total - `totalPayed`, floored at 0 -> `DELETE` cart (preview). Demo: the room price table with the same bounds and floor | Unit tests for room pick, cart-line match, bounds, floor; Playwright: Architect 3 -> 4 = EUR 10, stepper stops at 6 | The live path is code only: to-cart/PATCH/DELETE are writes, so they are refused while ORDERS_ENABLED is off (the tablet then shows "Prijs niet beschikbaar"). Not run against live Quinbook. Checkout-adopt after payment is not built; players lines stay refused by the live booker until Rik OKs the TEST run |
| Room bounds | `ROOM_BOUNDS` in `src/lib/players.ts`: Architect 2-6, Vault 4-7, Alchemist 4-6; Sherlock's Brain Fog falls back to Quinbook's bounds | Tests | Same as the portal |
| Booking search | Players stays limited to today's bookings (mocked `/api/bookings`; live 501) | - | Unchanged |
| "Vrij bedrag" | Button top right in Players -> keypad in cents (00 key), VAT 9% (default) or 21%, mandatory note (3+ chars), min EUR 1.00 -> cart line "Vrij bedrag · 9% btw" with the note | Playwright: EUR 25,00 at 21% with note, in cart next to players, paid; "In winkelwagen" disabled until the note is filled; server rejects < EUR 1.00, other VAT rates and short notes | Quinbook booking: items "Vrij bedrag 9%" / "Vrij bedrag 21%" found by exact name (warning when missing live; Rik creates them), line price via `manualAdjustment` (absolute, proven on a cart) with the note as `manualAdjustmentNotice`, note + host in the order's `internalInfo`. No commission |
| iPad fit | 1024 × 768 viewport | Modal fits and scrolls inside the screen | All modals capped at the screen height |

For the OS stream (After Sales export): every sale line carries `kind` (`voucher`, `merch`, `players`, `free`); free-amount lines also carry `note` and `taxRate`. Commission only on `voucher`. Show `free` lines with their note so they can be checked.

Update (orchestrator, 2026-12-08):
- **Delta EUR 0** (same price tier, or floored): no card reader. The Players screen shows "Geen bijbetaling" with "Bevestig wijziging" -> `POST /api/players/commit`. Demo: simulated (Playwright: Architect 2 -> 3 at EUR 149 both, toast "Boeking aangepast: 2 → 3 spelers", cart stays empty). Live: behind ORDERS_ENABLED and then still refused (`commitPlayersNoPayment`) until the TEST run proves checkout-adopt; host and reason ("no extra payment (delta EUR 0)") go in internalInfo. A EUR 0 players line can never enter the cart (`players_no_payment`).
- **Delta EUR 0.01-0.99:** not rounded up to EUR 1.00. The tablet says "Bedrag te laag voor de pin, gebruik Vrij bedrag of reken bij de balie af"; the server refuses such a line (`players_below_card_minimum`). **Flag:** rare, and with card-only at the Beurs the "reken bij de balie af" route has no cash option: the host must use Vrij bedrag (EUR 1.00 minimum) or leave it.
- **Quinbook host:** the app defaults to `https://api.quinbook.com` (production, 3 servers); `api3.quinbook.com` is Quinbook's dev host on the same database (booking portal quinbook skill). api.quinbook.com is now allowed in the After-Sales-Shop cloud environment (orchestrator, 2026-12-08); checked from this session: token 200 (x-request-id `d8a4ead164884959b502c8a93e4c51ca`), `GET /v1/stock/en` 200 with 119 items (`660e5cd893564688bfa6ac359aa8ae88`), and the app's live `/api/catalogue` reads it without an override. No api3 override needed any more.

## Room order, 2026-12-08

Rik's fixed room order, used everywhere (guest and booking room pickers, Players, room prices modal, voucher terms and FAQ, demo data): The Architect, The Vault, The Alchemist, Sherlock's Brain Fog. It is the `ROOMS` list in `src/config/app.ts`; Quinbook's order is not used.

## Category rename, 2026-12-08

Rik renamed "Home" to "Shop". App category id `shop`, label Shop, mapped to Quinbook categories "Shop" / "Beurs app - Shop". Rail: Vouchers, Players, Clothing, Shop (Specials and Test only for the test account, Specials also at the Alchemist). Earlier rows below that say "Home" describe the state at the time.

## Code entry (primary) and QR scanning (extra), 2026-12-08

Reprioritised by Rik via the orchestrator: typing the code from the care card comes first; QR scanning is an extra after launch.

| Question | What was tried | Result | Conclusion |
|---|---|---|---|
| "Code invoeren" in Clothing | Playwright: button top right in Clothing -> keypad modal (digit display, 1-9, ⌫, 0, OK, Annuleren); typed 950032 | Premium Sweater M in the cart (1 × € 65,00), modal closed | Works as in the prototype's skuModal |
| Unknown code | Typed 123, OK | "Onbekende code. Controleer de kaart.", display cleared, modal stays open | As specified |
| Sold-out code | Typed 950049 (Hat Black) with a hardware keyboard + Enter | Existing report modal "Hat · Black is op" | Keyboard works too (laptop testing) |
| iSku visible | Size picker | Each size shows its iSku under the stock count | Hosts can compare with the card |
| Rail | Default build | Vouchers / Players / Clothing / Shop only | Scan moved out of the rail |
| Scan as extra | `QR_SCAN_ENABLED=true` | "Scan" button next to "Code invoeren"; same lookup and messages as typing | Off by default |
| Care card | Print view -> PDF | Bare iSku in large digits under the QR; QR payload `sherlocked:sku:<iSku>`. Printed card still scans back to Premium Sweater M | Matches the orchestrator's spec |

A typed or scanned code only sells items in categories the host can see (a TEST item code typed by a normal host reads as unknown).

## Research and spike 2026-12-08: QR scanning on iPad, care card print view

Context (orchestrator): the tablets are iPads (Safari or the home-screen PWA). Shop items are packed in cellophane with a care card: size large, the Quinbook item name (`Sweater Red with gold | M`) and a QR code with the Quinbook iSku.

### Library choice: `barcode-detector` (ponyfill on ZXing C++ WebAssembly)

| Option | Finding | Evidence | Verdict |
|---|---|---|---|
| Native `BarcodeDetector` | iOS Safari: not supported / "disabled by default" (behind the Shape Detection flag since 17); a WebKit bug says the flag stopped working after 17.6 | [caniuse BarcodeDetector](https://caniuse.com/mdn-api_barcodedetector), [WebKit bug 281848](https://bugs.webkit.org/show_bug.cgi?id=281848) | Cannot rely on it on iPads |
| `barcode-detector` 3.2.5 (MIT, published 2026-11-24) + `zxing-wasm` 3.1.8 | Same API as the web standard, ZXing C++ as WebAssembly; `prepareZXingModule({ overrides: { locateFile } })` lets us serve the `.wasm` ourselves (CSP, offline) | Context7 `/sec-ant/barcode-detector` README; npm metadata | **Chosen.** One code path on every device, small JS, decoder ~0.95 MB wasm loaded only when Scan is tapped, served from `/zxing/` and precached by the service worker |
| `html5-qrcode` 2.3.9 (Apache-2.0) | Full scanner UI, README lists iOS Safari as supported; but its own UI and DOM handling fit React less well, and the bundle is larger | Context7 `/mebjas/html5-qrcode` README "Supported platforms" | Fallback option if ZXing-WASM disappoints on a real iPad |

The decoder `.wasm` is copied from `node_modules` into `public/zxing/` by `scripts/copy-zxing-wasm.mjs` before `dev` and `build` (gitignored, so it always matches the installed version). QR codes for the print view are generated with `qrcode` 1.5.4 (MIT; Context7 `/soldair/node-qrcode`).

### Camera on iPad: what is known, what is not

- `getUserMedia` needs a secure context: HTTPS (a Vercel preview qualifies) or localhost. Over plain http on the LAN it is unavailable; the scanner says so.
- Home-screen (standalone) web apps: `getUserMedia` was broken in standalone mode and fixed in iOS 13.4 per [WebKit bug 185448](https://bugs.webkit.org/show_bug.cgi?id=185448) (community confirmation in the bug thread, not Apple release notes). A later report ([WebKit bug 215884](https://bugs.webkit.org/show_bug.cgi?id=215884)) says standalone apps lost the camera permission on every URL hash change; the app uses no hash routing.
- iOS needs `playsinline` and `muted` on the video element for inline camera video: both are set.
- **Not verified here:** WebKit itself. This environment only has Chromium; installing WebKit for Playwright is not allowed. So iPad support rests on the documentation above. **Rik's real-device test is the proof**, steps below.

### What was tested (Chromium, production build, fake camera)

| Test | Result |
|---|---|
| Scan the QR of Premium Sweater M (fake camera from a generated QR video) | Exact item added: cart "1 × · € 65,00", Clothing shown; `/zxing/zxing_reader.wasm` served by the app (200, `application/wasm`); no console errors |
| Scan a sold-out item (Hat Black) | Existing report modal "Hat · Black is op" |
| Scan an unknown iSku (123) | "Onbekend artikel (code 123) … vernieuw de catalogus, of tik het artikel aan" with Opnieuw scannen |
| Scan a foreign QR (a URL) | "Dit is geen Sherlocked-kaartje. Tik het artikel aan." |
| Print view -> PDF -> crop one card -> fake camera -> scan | Cart: "Premium Sweater · M". The printed card round-trips |
| Print view | 6 cards on one A4 page (85 × 55 mm, 10 per sheet), size large, name, QR, SHERLOCKED |
| Service worker | Shell cache now holds the decoder (offline scanning) |
| Unit tests | 36 passing (QR payload parse, iSku lookup, earlier suites) |

### What is built

- **Scan** button next to "Code invoeren" in Clothing, only when `QR_SCAN_ENABLED` is on (moved out of the rail; see the section above). Scan -> iSku lookup in the cached catalogue -> exact size into the cart; sold out -> report modal; unknown -> clear message. Tapping stays the fallback.
- **QR payload:** `sherlocked:sku:<iSku>`. The scanner also accepts a bare iSku or `sku:<n>`, so cards printed elsewhere still work. Tell the orchestrator if a bare iSku should be the printed form.
- **`/print`**: choose items and quantities ("= voorraad" fills the stock count), preview, Printen (A4, browser print). Each card shows size, name, QR and the bare iSku in large digits. Later an OS feature.

### Real-device test for Rik (on a Vercel preview, needs HTTPS)

1. Set `QR_SCAN_ENABLED=true` on the preview. Open it in Safari on the iPad, log in as Test Account, open Clothing, tap "Scan", allow the camera. Scan a card printed from `/print` through cellophane, in shop lighting.
2. Add the app to the home screen, open it from there, repeat. Close and reopen the app: is the camera permission asked again?
3. Note the iPadOS version and how long a scan takes. If it is slow or unreliable, try `html5-qrcode` next.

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
- **Screens** (`src/components/HostApp.tsx`): login by surname letter then name; left rail with Vouchers, Players, Clothing, Shop (+ Specials, Test); "Code invoeren" keypad in Clothing (QR scan behind a flag); sizes and colours as a second layer with the iSku shown, sold-out report; cart; voucher terms once per cart; stepped recipient picker; pay screen with retry banner; fail, repair and paid screens; NL/EN toggle on guest screens; FAQ chat; room prices modal; Sherlocked yellow, never green.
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

## One item in several categories (Tote bag), 2026-12-09

Rik: the Tote bag shows in Clothing and Shop; in Quinbook it is ONE item with two categoryIds (one stock, one iSku).

| Question | What was done | Result | Evidence | Conclusion |
|---|---|---|---|---|
| Is an item listed under every app category it belongs to? | `buildCatalogue` no longer skips items already placed in an earlier category; product ids now carry the category (`item:<cat>:<iStockItem>`) so they stay unique | Demo: `item:clothing:900050` and `item:shop:900050`, same itemId and iSku | `/api/catalogue` on a local build; test "item in several categories" | Done |
| Same cart line from either category? | Cart lines were already keyed by item id (`item:<itemId>`) | Tote tapped in Clothing + Shop merges to one line, qty 3, no problems | test "item in two categories" (quote.test.ts) | Done; one stock check |
| Code entry / test-item guard | `findVariant(BySku)` take an optional filter: code entry prefers the category on screen, then any allowed one; the test-host guard only blocks an item when all of its categories are Test | 50/50 tests, typecheck clean | `npx vitest run`, `tsc --noEmit` | Done |
| Demo mirrors this | Demo Tote bag has `categoryIds` Clothing + Shop | Shows in both tabs | demo.ts | Done |

## Simplified interface, 2026-12-09

Rik: "refrain from too much (small) text in the interface. Keep it simple, clear and unambiguous." Mirrors the prototype commit "simplified interface per Rik's mockup" (branch claude/charming-galileo-rdu3mk).

| Change | Where |
|---|---|
| Rail top: host name (bold) with "Uitloggen" + icon under it; no "Ingelogd" label, no logout at the bottom | `HostApp` rail, `LogoutIcon` |
| Rail bottom under a divider: "Payment" (euro icon, opens the free-amount modal) and the cart button | `HostApp` rail, `EuroIcon`, `.railend` |
| "Vrij bedrag" button removed from Players; error texts now point to "Payment" | `PlayersView`, `problemText` |
| Page titles in small caps serif | `globals.css` h1 |
| Vouchers: no subtitle; (i) button opens a modal with 4 bullets, NL/EN | `VouchersView`, `i18n.voucherInfo` |
| Removed: category subtitles, size hint, Players intro and footnote, free-amount explanation and footnote, "Quinbook mailt..." lines, done-step status lines, "Verkoop op naam van" | `HostApp` |
| Size buttons: size + "N stuks" / "1 stuk" / "op"; no iSku on the button (the iSku stays on the print card) | `ProductsView` |
| Sold-out modal: "<item> · <size> is op" + "Melden dat dit op is?" + two buttons | `SoldOutModal` |
| Errors and failure messages unchanged | |

Verified: typecheck clean, 50/50 tests, local production build, Playwright screenshots of Vouchers, info modal, sizes, sold-out modal, Payment modal and Players. Note: the location ("Beurs") no longer shows in the rail; it still shows on the login screen.

## Correction: Payment block and "Vrij bedrag" in the cart, 2026-12-09

Rik: "Payment" is not the free-amount entry. The "Payment" header plus the cart summary are one tappable block (`.paybox`) that opens the cart / checkout. "Vrij bedrag" is a button top right in the cart screen, with an empty and a filled cart. Error texts now say "Vrij bedrag in de winkelwagen". Verified with a local build and a Playwright screenshot (block opens the cart; the button opens the free-amount modal).

### Free amount: what the order code assumes vs what is proven

How the line is built today (`src/lib/quinbook/orders.ts`, behind ORDERS_ENABLED, never run live): per free line `POST /v2/order/cart/items {iSku: <"Vrij bedrag 9%|21%">, quantity: 1, manualAdjustment: <amount EUR>, manualAdjustmentNotice: <note>}`, then checkout with the note also in `internalInfo`, then `payments` for the SumUp total. The sku is found by exact item name in `/v1/stock/en`.

Proven (quinbook stream, 2026-12-08, cart calculate only, on TEST voucher iSku 238525): manualAdjustment sets the absolute line price (X=0.85 gave 0.85; X=-0.15 gave -0.15), VAT 9% computed on it.

Not proven, assumed by the code:
1. Same behaviour on a normal (non-voucher) item.
2. An amount far above the item's base price (e.g. EUR 150 on a EUR 1 item).
3. The adjusted price surviving checkout into the order and the payment total (only calculate was seen).
4. 21% VAT on the 21% item (only 9% was observed; depends on the item's tax group).
5. Two free lines with the same iSku in one cart staying two lines (Quinbook may merge them into quantity 2 and lose one adjustment). Real risk: the cart allows several free lines.
6. manualAdjustmentNotice accepting a note up to 200 characters.
7. The items need stock tracking off (or ample stock) so they never block a sale.

## One free amount per cart, 2026-12-09

Until Quinbook is proven to keep two manualAdjustment lines on the same iSku apart (point 5 above), the app allows one free line per cart (orchestrator, 2026-12-09). In the cart, a second tap on "Vrij bedrag" opens the modal prefilled with the existing line, and saving replaces it. The server quote refuses any extra free line (`free_invalid`, field `count`: "maximaal één vrij bedrag per verkoop"). Verified: unit test (51/51) and a Playwright run (EUR 2.50 then EUR 5.00 leaves one line of EUR 5.00).

## Rik's preview test with live products, 2026-12-09

Live read only: `GET /v1/stock/en` on api.quinbook.com (x-request-id 9f382736-03b8-4c93-a736-a79bdb1ac257). No Quinbook writes.

| # | What was wrong | What changed | How verified |
|---|---|---|---|
| 0 (cause of 1, 2, 4a) | The tablet kept its stored catalogue for up to 24 h and only then refetched. A tablet that had the demo catalogue (no photos, demo stock, demo codes) kept showing it after the switch to live | The stored copy is still shown at once (offline start), but a fresh catalogue is now fetched on every app start and at every login. An unknown code triggers one more refetch before "Onbekende code" | Code review of `useCatalogue`; Playwright live run |
| 1 Stock | See the field notes below. The app uses `hasStock` + `totalStock`: `hasStock false` or voucher = not tracked (no number shown); `hasStock true` = `max(0, totalStock)` units, so 0 and -1 show "op". Live: **every** item in the Aftersale categories has `hasStock true, totalStock 0` (54 items), so everything shows "op". The only `-1` (Sweater Blue - Print Gold, iSku 175209) and the items with real stock (Sweater Red - Print Black 7, Sweater Green - Print White 7) are old items in "Aftersale \| Giftcards \| Shop" (4599), which the app does not use | No logic change, pending Rik's answer | Live read, counts per field combination |
| 2 Images | Live items do have `imageMediumUrl` on cdn.quinbook.com. Cause 0 above explains a demo copy (no images). The service worker also re-fetched every image under a CSP on sw.js that allowed only exact hosts, so a CDN redirect would have failed, and it cached opaque responses blind, so one failed load could stick | sw.js: CSP `connect-src 'self' https:`; only cdn.quinbook.com photos go through the worker; cache version v3 drops the old image cache. `<img referrerPolicy="no-referrer">`, and a failed load falls back to the plain tile. Quinbook's `stockitem_empty.png` placeholder counts as no image | Playwright, live catalogue, CDN stood in by a local image (cdn.quinbook.com is blocked in this sandbox, so a real CDN load could not be tested here); with the worker on and off |
| 3 Code | Not shown | "Code 238759" small on every single-item tile; per size in the size picker | Screenshot |
| 4a | 238759 gave "onbekende code" | Cause 0 + refetch on a miss | Playwright live: 238759 resolves to "Hat Black - Embroidery Gold" |
| 4b | Up to 9 digits | Max 6 digits; a 7th key press is ignored silently | Playwright: typing 2387591 leaves 238759 |
| 4c | No paste | The code field is an input (no on-screen keyboard); paste strips spaces and non-digits, keeps 6 | Playwright: pasting " 238 759" gives 238759 |
| 4d | Went straight to the cart | Valid code shows photo, name, size, price, code, then "In winkelwagen" (or "Is op · melden" when sold out) and "Andere code" | Playwright live (hat, sold out) and demo (Tote bag, added to cart) |
| 5 | No photo or code in the size picker | Product photo top right; "Code <iSku>" on every size button | Screenshot |

Stock fields per Quinbook's public swagger (`/swagger/Public/swagger.json`, `StockItemDto`; Context7 has no Quinbook library):
- `totalStock`: "Total inventory on hand." Nothing about negative values.
- `hasStock`: "Convenience flag: true if totalStock is greater than zero." Live data contradicts this: `hasStock true` with `totalStock` 0 and -1, `hasStock false` with positive and negative counts. In practice it behaves as "stock tracking on".
- `maxOrder`: "Maximum order quantity per purchase." Live: equals `totalStock` when tracking is on (0, 7, -1) and 1000 (or a set limit) when off.
- `minStock`: low-stock threshold.
- `-1` is not documented. With tracking off, negative `totalStock` is units sold (seen on vouchers, e.g. -468).

Also seen live: the hats are named "Hat Black - Embroidery Gold" / "Hat Blue - Embroidery Gold" (no " | "), so they show as two products, not one hat with two colours.

## Demo marker, rail order, Tote bag giveaway, real photos, 2026-12-09

Root cause of Rik's preview findings (found by the orchestrator): the Vercel preview ran in DEMO mode because QUINBOOK_CLIENT_SECRET was set for Production only.

| # | Change | Verified |
|---|---|---|
| 1 | Demo mode shows a red "DEMO" block at the top of the rail; live shows nothing. `DATA_MODE=live` without Quinbook credentials is now an error: `/api/config` returns `misconfigured: true`, `/api/catalogue` returns 503 `live_misconfigured`, every server price/stock check refuses (no demo fallback), and the app shows a full-screen "Quinbook niet gekoppeld" | Local runs: demo (DEMO block), live (no block), live with the secret emptied (503 + error screen) |
| 2 | Rail order: Players, Vouchers, Clothing, Shop (`CATEGORIES`). The start screen is still Vouchers | Test + screenshot |
| 3 | Giveaway: `GIVEAWAY_ITEMS` in `src/config/app.ts` (start: "tote bag", matched on the start of the item name). Tapping such an item asks "Verkopen EUR 10,00" / "Weggeven (gratis)". The giveaway is a separate cart line (`giveaway:<itemId>`, price 0) on the same Quinbook item; sold and given-away units are checked against one stock. A cart with only giveaways (EUR 0.00) goes to "Niets te betalen" + "Bevestigen", no card reader; a mixed cart charges only the paid lines. No commission (only vouchers carry commission). The server refuses a giveaway of an item not on the list | Unit tests (quote + sale service, 59/59); Playwright demo run: Tote -> Weggeven -> cart "Gratis", EUR 0.00 -> "Niets te betalen" -> Bevestigen -> "Klaar" |
| 4 | Real photos from cdn.quinbook.com (now allowed in this environment): 9 of 9 tiles load, through the service worker (page controlled by the worker; `images-v3` cache holds 9 entries) | Playwright, live catalogue, no stubs |

Order route (behind ORDERS_ENABLED, never run live): a giveaway line is added as `POST /v2/order/cart/items {iSku, quantity, manualAdjustment: 0, manualAdjustmentNotice: "Giveaway"}`; checkout `internalInfo` carries "Giveaway <qty>x <name> (host <id>)" and `sumup=none (EUR 0.00)`; for a EUR 0.00 sale no `payments` call is made.

Unproven in Quinbook for a zero-price line (for the quinbook stream's test, together with the free-amount test):
1. `manualAdjustment: 0` may be read as "no adjustment", so the line keeps its full price (EUR 10).
2. The same iSku twice in one cart (a sold and a given-away Tote) may merge into one line (quantities added, the adjustment lost or applied to both).
3. Checkout of an order with total EUR 0.00 and no payment record: does Quinbook accept it and mark it paid/complete, or leave it open? A EUR 0 payment record may be required.
4. Whether stock is decremented for the giveaway line (assumed yes).
5. Where `manualAdjustmentNotice` "Giveaway" shows up (order view, reports), so the giveaway is recognisable.
6. As for every merch-only sale: the order needs a customer; `resolveCustomer` is not implemented yet.

## Live catalogue errors and stale demo copies, 2026-12-09

Preview (95def60, env vars on Preview): `/api/config` live, `/api/catalogue` 502 with upstream 400 ("Invalid Credentials / Inactive user"); the tablet kept showing its stored DEMO catalogue.

| # | Change | Verified |
|---|---|---|
| 1 | `useCatalogue(serverMode)`: a stored copy whose `source` differs from the server's data mode is dropped (localStorage cleared), so a live tablet never shows demo data | Playwright, persistent browser profile: demo server stores a demo copy; after switching to live (failing) the copy is gone and no DEMO marker shows |
| 2 | No usable catalogue + failed fetch shows a full-screen error with "Opnieuw": "Quinbook login geweigerd" (`stage: "auth"`, the token request failed), "Quinbook niet bereikbaar" (`stage: "stock"`, any other failure, or no connection), "Quinbook niet gekoppeld" (misconfigured). `/api/catalogue` returns `stage`; no secret or token is in any response. A valid live copy keeps working when a refresh fails (offline start) | Live with a wrong secret: 502 `stage: "auth"`, x-request-id 003dfdd0-73b7-4cd4-ac2f-3fade445e87d. Playwright with stubbed responses: live ok (copy stored), auth fails with a live copy (copy still used), no copy + stock fails (error screen) |
| 3 | `QUINBOOK_CLIENT_ID` / `QUINBOOK_CLIENT_SECRET` are trimmed when read | Live: secret with a trailing newline gave 200 |
| 4 | Token request compared with `scripts/phase0/lib.mjs`: identical format (JSON body with grant_type, client_id, client_secret, device_type, device_info; only the device_type/device_info values differ: "server" vs "script"). Not the cause | Live: the app's own `/api/catalogue` returned 200 with the sandbox credentials before the incident below |

Incident: after a few deliberate wrong-secret token requests (my error-path tests, about 3-5, plus the orchestrator's one), the sandbox's real credentials also started getting 400 "Invalid Credentials / Inactive user" (x-request-id 7c8c39f5-b49b-4128-8840-9b8f97889c4a). Either Quinbook deactivated the API user after failed logins, or the secret was changed in Quinbook meanwhile. No further token requests made. To check in the Quinbook backend: is the API user active, and was its secret regenerated?

Also seen live (before the incident): the "Vrij bedrag" items exist: `freeAmountSkus` 9% = 238996, 21% = 238993.

## Product titles on two lines, 2026-12-09

Rik: the first " - " in a product name is a line break and is not shown ("Sweater Black - Embroidery Gold" shows as "Sweater Black" / "Embroidery Gold"). Applied to product titles: tile, size picker heading, code-entry preview, giveaway question. The cart keeps one line with the dash. Split happens after the " | size/colour" part is stripped; text stays as in Quinbook (`titleLines` in `src/lib/format.ts`). Verified: unit test (60/60) and a Playwright run with a stubbed catalogue using live names (no Quinbook calls; token requests are frozen until the API user is checked).

## Hosts from L1nda, and one reader per tablet, 2026-12-09

Quinbook token requests from this sandbox are frozen (old secret); nothing below calls Quinbook. L1nda and SumUp: GET only.

### A. Hosts from L1nda

| Question | What was done | Result | Evidence | Conclusion |
|---|---|---|---|---|
| What is known about L1nda? | os.md / DECISIONS: nothing. Read rheijmen/sherlocked-hostcockpit (`docs/spike-findings.md` test 3, `docs/vendor/l1nda-public-api.yaml`) | Header `Authorization: ApiKey <key>`, env `L1NDA_API_KEY`; rooms are layers; `GET /api/metrics/layers/{pk}/employees/?from&to&include_shifts=true`, max 31 days | spike findings + spec | Reuse that route |
| Does it work from here? | GET `/api/layers/` and the metrics call per room layer | 200. Layers: Alchemist, Architect, Vault, Parlay, Reset Shifts, Sherlock's Brain Fog (+ Agenda, Beschikbaar, Onbeschikbaar, Holidays). Employee fields: id, first/middle/last name (+ role, contract, number: dropped). Today 8 unique people on room layers, 21 in the last 31 days | live GET | Works |
| Build | `src/lib/l1nda.ts` (one metrics call per host layer for today-30..today; keeps id + full name only), `src/lib/hosts.ts` (directory, 15 min cache, Test Account always first). `/api/config` returns hosts (id, name, today) and `hostsError`. All routes and the sale service check hostId against this directory (no hard-coded list in live) | Live: 22 hosts (Test + 21), ids `l1nda-<id>`, 6 marked today (Beurs layers), no other fields. Login shows today's roster as direct buttons above the letters | curl `/api/config` (counts only), Playwright login (no demo names) | Done |
| L1nda down / key missing in live | `hostsError` `l1nda_missing_key` / `l1nda_auth` / `l1nda_unreachable`; the tablet shows a full-screen error, never demo names. Last good config is kept on the device for an offline start | No key: `hostsError l1nda_missing_key`, 0 hosts | curl | Done |
| Vercel env | `L1NDA_API_KEY` (same name as the host cockpit); optional `L1NDA_BASE_URL` (default https://sherlocked.l1nda.nl) | | | Rik sets it |
| Open for Rik | Login list = everyone with a shift on a host layer in the last 31 days (`L1NDA_HOST_LAYERS`), or only today's roster? Today's roster is shown first either way | | | Decision |
| Privacy | The key can read `/api/employees` (addresses, phones, contracts) and has write endpoints; we never call them. Logs carry the host id only | | | Ask L1nda for a narrower key |

### B. One SumUp Solo per tablet

| Question | What was done | Result | Evidence | Conclusion |
|---|---|---|---|---|
| Paired readers | `GET /v0.1/me` (merchant code) + `GET /v0.1/merchants/{code}/readers` (documented; the sumup stream's `listReaders`) | 200, one reader "TEST-beurs-solo", status paired, model solo | live GET | Works |
| Build | `src/lib/readers.ts` + `GET /api/readers` (id, name, status, model; paired only; demo mode without SumUp settings: two demo readers). The tablet stores its reader in localStorage, shows "Solo: <name>" small under the host name (red "Geen pinapparaat" when none), change via tap -> "Wijzigen" -> pick | Demo run: no reader -> "Afrekenen" opens "Kies eerst een pinapparaat"; after picking, payment step opens; choice survives a reload; changing needs the extra "Wijzigen" tap | Playwright | Done |
| Payment goes to that reader | `SaleRequest.readerId` -> server checks it is a paired reader (`isPairedReader`) -> `Sale.readerId` -> `CheckoutRequest.readerId`. No reader: `reader_required`; unknown: `unknown_reader`. EUR 0.00 sales need no reader | Unit tests (61/61) | tests/sale-service.test.ts | Done; real checkout still behind ORDERS_ENABLED (off) |
| Provider | `src/lib/payment/sumup.ts` here is still the stub. stream/sumup's provider uses one global `SUMUP_READER_ID`; it must use `req.readerId` and keep the reader in its checkoutId for getResult/cancel | | | For the sumup stream / merge |
| Sandbox note | Next's server fetch reaches api.sumup.com here only with `NODE_USE_ENV_PROXY=1` (proxy quirk of this sandbox). Not needed on Vercel | | | |
| Vercel env | `SUMUP_MERCHANT_CODE` (else looked up via /v0.1/me), `SUMUP_API_KEY` | | | Rik sets them |

## Merge of stream/sumup, logo, bilingual login, 2026-12-09

| Item | What | Verified |
|---|---|---|
| Merge | `origin/stream/sumup` (up to 1532a69) merged into stream/app (merge commit 71b5980). Kept from sumup: `src/lib/sumup/*`, the real provider `src/lib/payment/sumup.ts` (req.readerId, attempt id `readerId~clientTransactionId~checkoutId`, cap `SUMUP_MAX_AMOUNT_CENTS`), test-host orders to the TEST contact, orderNumber read-back. Kept from app: UI, sale service with required `readerId` (paired-reader check), giveaway/free-amount order lines, and the app's L1nda host list (room-layer metrics, names only) instead of sumup's `/api/employees` version (that endpoint returns full staff records; same id scheme `l1nda-<id>`, so ids match). `CheckoutRequest.readerId` is required on the app side; the provider keeps its single-reader fallback | All tests of both sides: 92/92; production build OK |
| Host list switch | `HOST_LIST` in `src/config/app.ts`: "recent" (default, confirmed by Rik: "Alle hosts" = everyone with a host-layer shift in the last 31 days, today's roster first) or "today" | tests/hosts.test.ts (stubbed L1nda; also asserts `/api/employees` is never called) |
| Logo | Rik's `LogoWithText-Gold.svg` as `public/logo.svg` (login screen) and a mark-only crop `public/logo-mark.svg` (no-photo tiles). PWA icons (192, 512, maskable 512) and the Apple touch icon regenerated from the mark; service worker v4 precaches both logos | Screenshots |
| Login language | Login flow bilingual, short "EN | NL": "Who is selling? | Wie verkoopt?", "First letter of your last name | Eerste letter van je achternaam", "Back | Terug", "Refresh | Vernieuwen". After login unchanged | Playwright |

## Host list: Rik's choice, 2026-12-09

Rik: login list = recent room-layer shifts (21), not all active employees (42); the choice should become a setting in Sherlocked OS. Recorded in docs/DECISIONS.md. The app reads env `HOST_LIST` ("recent" | "today", default "recent") in `hostListMode()` (`src/lib/hosts.ts`); that function is the seam where the OS setting will be read once the os stream stores it (suggested: After Sales > Settings, "Wie mag inloggen": recente diensten / alleen rooster vandaag). Note: CLAUDE.md on main still says "all active employees", which is now outdated.

## Plan: sale log in the OS database (2026-12-09, plan only, not built)

Contract: docs/streams/os.md on stream/os ("Write contract", "Commission plan", "Answers to the app stream", commit d7209c7). OS schema read via the GitHub API (`src/lib/db/schema.ts` in SherlockedTeam/sherlocked-crm-portal): `aftersales_sales`, `aftersales_sale_lines`, `aftersales_reversals`; OS uses `postgres` (postgres.js, `prepare: false`) + Drizzle. Nothing built, no database writes; waiting for Rik.

### Mapping app -> OS

| App | OS | Agreed with the os stream |
|---|---|---|
| `Sale.id` (UUID before payment) | `sale_id` | idempotency key |
| status `paying` | `pending`, `sold_at` = creation time | (a) overwrite `sold_at` with the payment time at `paid` |
| `paid` | `paid`, `sold_at`, `payment_reference` (SumUp tx code) | |
| `booked` | `booked`, `quinbook_order_id` | giveaway-only (EUR 0.00): `pending` -> `booked` directly, `payment_channel` "none", reference null (b) |
| `failed` | `failed` | |
| `needs_repair` | stays `paid` | OS warns on stuck `paid` |
| host `l1nda-<id>` + name | `host_id`, `host_name` (snapshot) | test host: `host_id` "test-account", every line category `test` (d) |
| location | `location_id` | |
| line key | `line_id` | |
| Quinbook iStockItem | `product_id` | players: "booking:<ref>", category `players` (c) |
| name (+ size) | `product_name` | free amount: fixed "Vrij bedrag"; the note stays only on the Quinbook order (e) |
| qty, price | `quantity`, `unit_price_paid_cents` | giveaway = 0 |
| tax rate | `vat_rate_bps` | |
| (new) | `category_id` | vouchers, players, clothing, shop, specials, free_amount, test; Tote bag one fixed category (Rik decides) |
| refunds | `aftersales_reversals` | not written by the app for now (OS refund action + reconcile) |

### To build (after Rik's OK)

1. App: `host_name` snapshot on the sale, `category` on each quoted line.
2. Writer `src/lib/order/os-log.ts`: parameterised SQL with `postgres`, `prepare: false`; insert ON CONFLICT DO NOTHING; status updates never move backwards and never touch `booked`.
3. Durable in-flight state: table `aftersales_app_sessions` (sale_id pk -> aftersales_sales on delete cascade, state jsonb, updated_at), OS migration 0017, needs Rik's explicit OK (f). Store Quinbook coupon ids where possible, voucher codes only while in flight, clear state 7 days after booked/failed.
4. Only then `ORDERS_ENABLED`.

### Env and flag

`DATABASE_URL` (same value as OS, Rik sets it), `OS_SALES_LOG_ENABLED` (off by default: no connection opened, in-memory log as now). Failure policy: pending insert fails -> sale does not start; later updates retried on the next poll and flagged; payment never blocked after the card was charged.

## Sale log in the OS database: built behind the flag, 2026-12-09

Rik decided the in-flight state goes in `aftersales_app_sessions` (OS migration 0017). Built everything that needs no database; no connection to the OS database was made (table does not exist, DATABASE_URL not set).

| Item | Status | Where / evidence |
|---|---|---|
| Report category on every quoted line | Done: vouchers, players, clothing, shop, specials, free_amount, test. Tote bag: the tab it was sold from (Rik, 2026-12-10; the earlier fixed "shop" proposal is removed) | `src/config/app.ts`, `src/lib/order/quote.ts` |
| Host name snapshot, test-host flag, payment time | Done: `Sale.hostName`, `Sale.testHost`, `Sale.paidAt` | `src/lib/order/types.ts`, `service.ts` |
| OS writer | Done: pending insert (`sold_at` = creation time, channel sumup/none), lines (free amount as "Vrij bedrag", players as `booking:<ref>`, test host as `test-account` + category test), paid (payment time + SumUp code), booked (Quinbook order; giveaway-only straight from pending), failed. ON CONFLICT DO NOTHING; updates guarded by previous status, booked never touched | `src/lib/order/os-log.ts` |
| Durable state store | Done against the agreed shape (`sale_id` pk, `state` jsonb, `updated_at`); purge of finished sales after 7 days | `createSessionStore` in os-log.ts |
| Double tap | The tablet's per-checkout UUID is the sale id, so simultaneous taps collide on the OS primary key: one sale, one row, one payment (`DuplicateSaleError` -> existing sale or `duplicate_request`); the in-memory log does the same | tests |
| Flag | `OS_SALES_LOG_ENABLED` (off): the in-memory log is used and the `postgres` driver is not even loaded. On: requires `DATABASE_URL`; postgres.js with `prepare: false`, pool of 3 | `src/lib/order/runtime.ts`, `src/lib/env.ts` |
| Failure policy | Pending insert fails -> sale does not start. Later sync fails -> logged, retried on the next poll/read; never blocks a charged sale | tests |
| Tests | Fake SQL client with the OS constraints (PKs, unique line, FK sessions -> sales): mapping, full lifecycle, simultaneous double tap, concurrent polls, no downgrade after booked, insert failure, sync retry, giveaway-only path. 102/102 | `tests/os-log.test.ts` |

Still needs the real database (after Rik's OK and OS migration 0017):
1. OS migration 0017 creating `aftersales_app_sessions` (os stream) and the OS follow-up release (players/free_amount columns, giveaways, test-host filter).
2. `DATABASE_URL` on the app's Vercel project (Rik), optionally a DB user limited to the four `aftersales_*` tables.
3. One check against a real (preview/branch) Postgres: the SQL as written (casts, `returning`, `state->>'clientSaleId'` lookup, interval purge) and the FK order.
4. Then `OS_SALES_LOG_ENABLED` on, and only after that `ORDERS_ENABLED`.

Update 2026-12-09: the OS migration is 0017 (os stream draft PR 32 in SherlockedTeam/sherlocked-crm-portal, not merged). Store checked against its exact definition (`sale_id` text pk, `state` jsonb not null, `updated_at` timestamptz default now(), FK to aftersales_sales on delete cascade, so the sale row is inserted first). `hostListMode()` now reads `select json->>'hostListMode' from app_settings where key = 'aftersales'` when the OS database is on (anything but 'today' = recent; cached 1 minute), with env `HOST_LIST` as fallback. One shared OS connection in `src/lib/os-db.ts`.


## Room name: Sherlock's Brain Fog, 2026-12-09

Rik: the room is "Sherlock's Brain Fog" (never "Brain Fog" or "Holmes' Brain Fog"). Renamed in ROOMS (order unchanged: The Architect, The Vault, The Alchemist, Sherlock's Brain Fog), the NL/EN voucher info, terms and FAQ, the demo guests, comments and tests. Nothing matches on the old literal: room prices sort by ROOMS index and Quinbook's own event name is already "Sherlock's Brain Fog" (iEvent 21097), as is the L1nda layer. iPad mini check (Playwright, 1133x744 and 744x1133): no button overflows; in portrait the room tile wraps to two lines. The prototype (docs/prototype/host-app.html) is the orchestrator's and still says "Brain Fog".

## Device gate, tablet-to-Solo binding, tablets-report items (2026-12-09)

Merged `stream/tablets` (817f3e1, no conflicts). Then:

| Item | Done | How |
|---|---|---|
| Device gate | yes | `src/proxy.ts` checks every `/api/*` route except `/api/enrol`. No valid cookie: 401 `device_not_enrolled`. Gate on but misconfigured: 503. |
| Enrol | yes | `POST /api/enrol {code}`. Constant-time compare against `DEVICE_CODES`. Wrong code: 500 ms delay, 401, per-IP backoff 2^n s (max 300 s, 429 while waiting). Right code: HMAC-SHA256 signed cookie `aftersales_device` (HttpOnly, Secure on https, SameSite=Strict, 400 days). The cookie holds device name, a code fingerprint and the reader, never the code. Changing or removing a code revokes its cookies. |
| Enrol screen | yes | One field, bilingual, shown when the API answers 401. |
| Device on the sale | yes | The proxy forwards `x-aftersales-device` (incoming copies are stripped). `Sale.deviceName`, and ` device=<name>` in the Quinbook internal info. |
| Gate default | yes | On everywhere, demo included (review G1). Only `DEVICE_GATE=off` opens it, for local dev. |
| Tablet bound to Solo on the server | yes | `POST /api/device/reader` stores the reader in the signed cookie. `/api/sales` ignores the reader in the body when the gate is on. Optional fixed binding: `DEVICE_READERS`. |
| Warn when the Solo is in use by the other tablet | best effort only | In-memory registry (24 h) per server instance. 409 `reader_in_use` with a confirm screen. Not durable across Vercel instances; a durable check needs the OS database. |
| Online/battery in the reader picker | yes | SumUp `GET /readers/{id}/status` (documented; battery needs Solo firmware 3.3.39.0+). |
| Clearer refusal | yes | `reader_required`/`unknown_reader` reopen the reader picker with a plain message. |
| Tap targets, safe-area, update on resume | yes | 44 px link buttons, `viewport-fit=cover` + `env(safe-area-inset-*)`, service-worker update on `visibilitychange` (max every 10 min). |

Env names (Rik sets them himself in Vercel, never in the repo):
- `DEVICE_CODES`: `Aftersales Shop | Vault Architect:<code>,Aftersales Shop | Alchemist:<code>` (each code at least 16 characters; add `Aftersales Shop | Brain Fog:<code>` when the third tablet arrives)
- `DEVICE_GATE_SECRET`: at least 32 random characters
- optional `DEVICE_GATE`: `on` or `off`
- optional `DEVICE_READERS`: `Aftersales Shop | Vault Architect:<reader id>,Aftersales Shop | Alchemist:<reader id>`

Tests: `tests/device-gate.test.ts` (401 on every API route without a cookie, wrong code and backoff, forged/tampered/expired/other-secret cookies, revocation, header stripping, reader binding). Checked locally with Playwright (demo data, gate forced on): 401 without cookie, wrong code message, enrol, then the login screen.

Needs a real iPad: cookie survives in the Home Screen app, safe-area under the status bar, update on resume, Guided Access, the in-use warning with two tablets on the preview.

### Tablet names (Rik, 2026-12-09)

Names are "Aftersales Shop | Vault Architect", "Aftersales Shop | Alchemist", "Aftersales Shop | Brain Fog" (third tablet later). The names may contain spaces and " | "; the separator between name and code is the first ":", so a name must not contain ":". The proxy URI-encodes the name in the internal header (non-ASCII safe). The rail shows the part after the last " | " ("Vault Architect · Solo: X"). The Quinbook internal info quotes the full name: `device="Aftersales Shop | Vault Architect"`. Tests in tests/device-gate.test.ts.

### Gate review fixes (tablets stream review, docs/streams/tablets.md section 7)

| # | Fix |
|---|---|
| G1 | Gate on by default everywhere, demo included; only `DEVICE_GATE=off` opens it. A deployment without `DEVICE_CODES`/`DEVICE_GATE_SECRET` now answers 503 on every API route, also in demo. Local dev: `DEVICE_GATE=off` in `.env.local`. |
| G2 | Code compare is case-insensitive (upper-cased both sides, still constant-time). |
| G3 | Backoff key: `x-vercel-forwarded-for`, then `x-real-ip`, then the first `x-forwarded-for` (Vercel request-headers docs). |
| G4 | The code is checked first; a correct code passes during backoff. Only wrong codes get 429. |
| G5 | Failures map: entries dropped 15 min after their backoff ends, capped at 1000 keys. Moved to `src/lib/enrol-backoff.ts`. |
| G6 | `code` must be a string; anything else is a wrong code. |
| G7 | Go-live setting is `DEVICE_READERS` (fixed tablet-to-Solo binding): then the picker cannot bind the wrong Solo and no registry is needed. Without it the "in use" warning is best effort (in memory, per server instance); the text now says "misschien in gebruik" / "eerder gekozen door". |
| G9 | On a 401 the app removes the cached host list, reader and catalogue from the device. |
| G8, G10 | Accepted as is. Revoking one iPad = change its code in `DEVICE_CODES`. |

### Start-up check of DEVICE_CODES / DEVICE_READERS

Any problem closes the gate (503 on every API route) instead of silently dropping a tablet, and is logged once per server instance as `[device-gate] misconfigured ...` (Vercel runtime logs). Checked: secret length, a name with "," (entry without ":"), a name with ":" (second ":"), empty entries, codes shorter than 16, duplicate names, a code reused by two devices (case-insensitive), `DEVICE_READERS` entries without ":" or naming a device not in `DEVICE_CODES`. Messages name the entry and device, never a code or the secret. Non-ASCII names are allowed (the header is URI-encoded, eb1ddf3); tablets review G11/G12 (header encoding, machine-readable order note) are covered by eb1ddf3.

## Experiment: build target Safari 15 for the iPad mini 4 (2026-12-09)

Rik's first iPad is an iPad mini 4 (A1550): highest iPadOS 15.8.x, Safari 15.6. Next.js 16 officially supports Safari 16.4+. One separate commit adds `"browserslist": ["chrome 111", "edge 111", "firefox 111", "safari 15", "ios_saf 15"]` to package.json (findings in docs/streams/tablets.md section 8).

This is an experiment, unsupported by Next.js 16. Revert that commit if the real-device test on the mini 4 fails, or once newer iPads arrive.

| Check | Before | After |
|---|---|---|
| Syntax above Safari 15 in `.next/static/chunks` (acorn scan: class static blocks, regex `v` flag, import attributes) | 1 chunk with a class static block | none |
| Client chunks, raw bytes | 748,103 | 750,599 (+2.5 KB) |
| Build, tsc, tests | OK, 119/119 | OK, 119/119 |

Not covered by a syntax scan: runtime APIs newer than Safari 15.0 in client code. Our own client code uses none of `.at()`, `structuredClone`, `Object.hasOwn`, `findLast`, `toSorted` (`structuredClone` is used on the server only). Whether React/Next use them in the browser only shows on the device.

## OS database: read-only check before switching on the sale log (2026-12-10)

`GET /api/os-health` (behind the device gate) opens a short-lived connection with `DATABASE_URL` and runs, in one `BEGIN READ ONLY` transaction: `select 1`; per table (`aftersales_sales`, `aftersales_sale_lines`, `aftersales_app_sessions`, `app_settings`) whether it exists, which columns the writer needs are missing, and which privileges the connecting role lacks (`has_table_privilege`: sales SELECT/INSERT/UPDATE, lines SELECT/INSERT, sessions SELECT/INSERT/UPDATE/DELETE, app_settings SELECT); and the `app_settings` `aftersales` `hostListMode` value. The answer is booleans and names only, never rows. It works with `DATABASE_URL` alone, so it can run before `OS_SALES_LOG_ENABLED` is set. 200 when everything is there, 503 otherwise.

Order for the preview: (1) Rik sets `DATABASE_URL` (Preview only); (2) call `/api/os-health` from an enrolled iPad or browser; (3) only when it says `ok: true`, Rik sets `OS_SALES_LOG_ENABLED=1`. Writes still only happen on a sale, and sales need `ORDERS_ENABLED` (off).

Still untested against the real table: the INSERT/UPDATE statements and the jsonb session store (only against a fake client with the OS constraints), the conflict handling on the real unique keys, the purge of old sessions, the pooler with `prepare: false`, and connection limits on Vercel (pool max 3 per instance).

## Sale guards, TEST-VOUCHER, VAT mapping (2026-12-10)

| Change | What |
|---|---|
| G-A | `POST /api/sales` answers 503 `durable_log_required` when `ORDERS_ENABLED` is on but the OS sale log is off (`OS_SALES_LOG_ENABLED` + `DATABASE_URL`). Checked before the quote and before the Solo. The tablet shows "Afrekenen staat uit. Meld het de manager." Orders off: unchanged (`orders_disabled`, simulation). |
| G-B | Every `needs_repair` and `amount_mismatch` logs one `NEEDS_REPAIR {json}` line: saleId, hostId, device, location, totalCents, SumUp transaction code, error (emails masked, max 300 chars). No guest data, no secrets. |
| G-C | Two 404s while polling a sale: the tablet shows "Status onbekend / Kijk in SumUp of er betaald is. Niet opnieuw laten betalen." instead of polling forever. |
| TEST_SKUS | `TEST_SKUS = [238525]` (TEST-VOUCHER) in src/config/app.ts: listed in the Test category whatever its Quinbook category. Test is visible to test hosts only, and the server quote refuses test items for other hosts. The server uses the same `buildCatalogue`, so price check and order see the same item. |
| VAT | `TAX_GROUP_RATES = { 13136: 9, 14214: 21 }`: the rate as Quinbook charges it (quinbook stream, order evidence 2026-12-10): 13136 "In Person Players" 9% = vouchers and TEST-VOUCHER; 14214 "Products" 21% = all clothing and shop items. The project note said 9% for everything; the accountant has not confirmed, Rik decides separately. The live API gives taxrate 0, so the rate comes from iTaxgroup. An item with any other group is refused at sale start (quote problem `tax_unknown`, host sees "btw onbekend, nu niet te verkopen. Meld het de manager", server logs the item and sku), so a line never reaches the OS log with an unknown rate (OS `vat_rate_bps` is INTEGER NOT NULL, migration 0015). Per line: 900 (13136), 2100 (14214), the host-chosen 900/2100 for Vrij bedrag, 0 for a EUR 0.00 giveaway. `/api/os-health` also reports `vatRateNullable`. |

The cart-before-payment idea is parked for the quinbook stream.

## Voucher balance text (Rik, 2026-12-10)

A voucher keeps its remaining balance after partial use (Quinbook voucher 926D7IS1: 159.00, 149.00 redeemed, 10.00 left). All "single use / remainder expires" wording in src/lib/i18n.ts (info line, terms, FAQ "What if my booking costs less?", NL and EN) now says the voucher-template sentence: "Any remaining balance stays on the voucher until it expires. Not refundable or exchangeable for cash." (NL: "Een restbedrag blijft op de voucher staan tot de einddatum. Niet restitueerbaar en niet inwisselbaar voor contant geld."). "One voucher per booking" stays. Test: tests/voucher-text.test.ts. Not changed (not mine): docs/prototype/host-app.html still has the old wording.

## Tote bag report category (Rik via the os stream, 2026-12-10)

The Tote bag stays in Clothing and Shop. `FIXED_REPORT_CATEGORY` is removed. The cart line carries the tab it was added from (`category`), the server quote picks the product in that tab, and the OS line's `category_id` is that tab. A request without a tab (older tablet) falls back to the first match. Lines are keyed by item, so if the same tote is added from both tabs into one cart, the tab of the first add wins. Tests in tests/quote.test.ts.

## Faster start (2026-12-10)

Measured (sandbox, read-only): L1nda layers 0.89 s, each layer's metrics call 0.85-0.96 s, sequential 4 layers 3.6 s vs parallel 1.7 s; SumUp /me 0.33 s, readers 0.17 s, status 0.25 s. Quinbook not measured (token freeze). Functions run in iad1 (Vercel logs).

- Client stale-while-revalidate for `/api/config`: the stored config (host names only) is shown at once, the fresh one replaces it. When L1nda is unreachable the stored list stays; auth/config errors stay visible. Playwright: with `/api/config` delayed 4 s, the login letters were usable after 131 ms.
- L1nda metrics calls per layer now run in parallel (test: all three in flight at once).
- The device/reader check runs once per gate state, not on every config refresh.
- Held (orchestrator): function region fra1 (`vercel.json` `"regions": ["fra1"]`) until the OS database location is known; persistent server cache (Data Cache) for hosts and catalogue. Quote and sale keep using fresh data.

## Guests live, pay screen, Testbetaling (2026-12-10)

- Guests: today's bookings from Quinbook (`src/lib/quinbook/bookings.ts`, GET /v2/order for today as the host cockpit), per room, played / playing / upcoming, group size; only behind the access check (`src/lib/guest-access.ts`: gate off 503, not marked by the proxy 401; demo open). No guest data in logs. Not tested against live Quinbook (token freeze in the sandbox).
- Pay screen: drawn white Solo with gold rings growing around it, amount and buttons beside it, less text.
- Testbetaling EUR 1.00 (`src/lib/test-payment.ts`, `POST /api/test-payment`, `GET /api/test-payment/{id}`): fixed amount, no tip, no Quinbook order/voucher/stock. OS audit row (sale + one line, category `test`, vat 0) written before the Solo is touched; after success the payment is refunded once (SumUp `POST /v1.0/merchants/{merchant_code}/payments/{transaction_id}/refunds`, no body = full refund, 201; checked in the SumUp API docs via Context7), and `payment_reference` = `<transaction code>|refund:ok` or `|refund:failed:<status>`. Refund failure: state `refund_failed`, a `TEST_PAYMENT_REFUND_FAILED` log line, and an alert on the tablet to refund by hand in SumUp. One per tablet per minute. Switches: `TEST_PAYMENT_ENABLED=1` AND `ORDERS_ENABLED` AND gate on and passed AND OS log (`OS_SALES_LOG_ENABLED` + `DATABASE_URL`). Not run for real: the first run is with Rik present.

## Pickup (built behind PICKUP_ENABLED, 2026-12-10)

Rail item "Pickup" (only when `PICKUP_ENABLED`), behind the access check like the guest list. Open line = order with a booking line (`ticketpools`; upsells are always tied to a booking), not cancelled, `vendorType` not "onsite", paid (`totalPayed >= total`), not a host-app sale (OS `quinbook_order_id` or the "host-app sale=" note), `stockitems` line with an iSku of our Clothing/Shop/Specials catalogue, order date >= `PICKUP_SINCE` (unset = nothing), minus OS `aftersales_pickups`. Source: `GET /v2/order?dateField=serviceAt&dateFrom=PICKUP_SINCE&dateTo=today+14`, paged, 2 min cache. Sort: today, overdue (newest first), upcoming. No prices.

"Meegegeven": `POST /api/pickup/collect` (idempotent per collectId) re-reads the order detail, validates quantities, inserts into `aftersales_pickups` (schema of OS migration 0019, crm-portal PR 39: collect_id, quinbook_order_id, quinbook_order_item_id, sku, product_name, qty, host_id, host_name, device, collected_at, note_written; unique (quinbook_order_item_id, collect_id)); never touches stock. Without the OS table: 503 `pickup_store_missing` (the table exists in production since 2026-12-10: OS PR 39 merged, migration 0019 run; Pickup itself stays off until PICKUP_ENABLED is set). Note mirror (`PICKUP_NOTE_ENABLED`, off): re-read the note, HTML-decode, append "[Pickup <time>] 2x Sweater · M collected by <host>", PATCH `/v2/order/{id}/flags` (replaces the whole note; returned HTML-encoded; `changeLog.old` is compared with what was read and on a concurrent edit the app re-reads and writes once more; quinbook stream test 2026-12-10); failure keeps the OS record and returns note "failed". Demo data (three orders) for the screen. Not tested: live Quinbook, the online `vendorType` value, OS writes, the note PATCH.

## Live loader and faster guest list (2026-12-10)

- `src/components/LiveLoader.tsx`: full-screen lock (blocks rail and cart), a simple gold ring spinner on a darkened background (Rik: KISS; the earlier gold dial looked like a logo), one bilingual line; the darkening fades in after 300 ms; after 15 s it turns into "Duurt te lang | Taking too long" with Retry and Close. Inline SVG/CSS, stops under prefers-reduced-motion. Used for: hosts (first load without stored list), products (no stored catalogue), guests (voucher picker), bookings (Players, room/pick step), Pickup.
- Guests: server cache with stale-while-revalidate (fresh 45 s; up to 5 min served at once with a refresh via `after()`; parallel requests share one Quinbook read). Prefetch when a host logs in; the picker uses the in-memory copy when younger than 60 s and refreshes behind the scenes. Guest data only in server memory and React state, never in localStorage or the service worker.
- Measurement: `/api/guests` sends `Server-Timing` (total, source fresh/stale/load, Quinbook list time, pages, rows) and logs `guests timing {...}` (no guest data), so the Vercel logs show where the 4-5 s go after the next deploy.

### Pickup rules after Rik's answers (2026-12-10)
Online upsells and items staff added to a booking both show (order must have a booking line; desk sales without a booking never show, host-app sales never show). Unpaid orders show with "Nog betalen" and "Meegegeven" asks for a confirmation. `PICKUP_SINCE` defaults to 2027-01-10 (env overrides).

## New deploys always reach the tablet; footer with version, hard refresh, login (2026-12-10)

- Service worker: the page registers `/sw.js?v=<7-char commit sha>` (`VERCEL_GIT_COMMIT_SHA`, "dev" locally, via `NEXT_PUBLIC_BUILD_SHA` in next.config); the worker names its caches after that version, so every deploy installs a new worker (skipWaiting, clients.claim) and deletes the old caches. Before, the cache names used a hand-bumped `VERSION` ("v6"), which was not bumped in 308f6fc/b1be207. Navigations are network-first with `cache: "no-store"`; the cached shell is only used offline. When a new worker takes over the page reloads once, but not while a cart or payment is open (then it waits until idle). A resumed Home Screen app checks for a new worker every 2 minutes when it becomes visible.
- Cause of the old logo: not established with certainty. Navigations were already network-first, so a stale shell needs a failed/slow network fetch, or an old worker still controlling the page (unchanged sw.js bytes mean no update). The fix above removes both paths.
- Footer (`AppFooter`, small, bottom right) on the login and app screens: `v <sha> · <build time>`, "Refresh" (unregister workers, empty Cache Storage, drop the stored catalogue and host list, reload `/?refresh=<time>`; the reader choice stays) and "Login" (back to the host picker). Never during a payment; with a cart it asks first. It replaces the old catalogue "Refresh | Vernieuwen" link.

## Host menu (2026-12-10)

The host name in the rail is now one button ("<name>" with "Solo: <reader> · Menu ▾") that opens a menu: Solo (opens the existing reader picker; "Solo koppelen | Connect Solo" when none), Help (opens the existing questions chat), Refresh (hard refresh, same cart/payment guard), Uitloggen | Log out (same guard as before: confirm with a cart, refused during a payment), and the version line. Previously in that place: the host name, "Uitloggen" and the Solo button (with the tablet name); all three are in the menu (the tablet name shows under the Solo item). The floating "Vragen?" button stays on the Vouchers screen: it is guest-facing. The footer line is gone inside the shop (login screens only), and the 40 px bottom padding in `.main` is removed. Pickup has its own bag icon. Rail fits the iPad mini 4 height (768 px) with Pickup on (checked at 1024x768).

## Light/dark mode (was backlog; built 2026-12-10, see "Menu: language and theme per host")

Not built. Estimate 6-10 h (+~2 h for a separate gold for light). Work: a light palette for the `:root` variables (`--bg`, `--panel`, `--tile`, `--line`, `--ink`, `--mut`) with a darker gold for text on white; convert ~63 hard-coded colours in globals.css (tags, Solo art, overlays, warnings) and a few inline colours to variables; outline/shadow for the white Solo illustration; check voucher tiles and gold amounts, product photos (dark/white backgrounds), spinner, overlays and modals; a toggle in the host menu, remembered per tablet (localStorage) or following the iPad setting (`prefers-color-scheme`); contrast pass on the iPad mini 4 in both modes.

## Rail: add-to-cart flight, full-width gold cart, outlined selection (Rik, 2026-12-10)

Adding an item shows the white bar for ~0.65 s, then it flies into the cart block and shrinks (0.5 s, transform/opacity only, pointer-events none); on arrival the cart bumps and its counter updates. prefers-reduced-motion: no flight, the bar plus the counter. The cart block is full rail width and always gold filled with dark text; the selected menu item is dark with a gold outline and gold text (one filled gold block in the rail). Rail fits 768 px with Pickup on.

## Menu: language and theme per host (Rik, 2026-12-10)

Rik: "Ik wil graag in het menu de taal switch ook hebben. En wellicht toch ook de Licht/donker switch. Deze instellingen worden onthouden voor deze hosts. Ze staan op zich ook vermeld in OS/Mijn Sherlocked."

- Menu behind the host name: rows "Taal | Language" (NL / EN) and "Weergave / Theme" (Donker / Licht).
- Remembered per host id in `src/lib/host-prefs.ts` (localStorage key `aftersales.hostPrefs.v1`, per tablet). Applied on login; logout returns to NL + dark (login screens always use the house default). The NL/EN switch on the voucher and terms screens stays a per-guest switch and is not saved.
- Light theme (Rik: "pak inspiratie bij OS"): colours from Sherlocked OS light mode (paper #f6f1e8, panels #fffdf9, brass hairlines, dark gold #8f6a0c with paper text on gold, active nav = panel + gold). `:root[data-theme=light]` overrides the colour variables; hard-coded colours in globals.css became variables (`--ongold`, `--rail`, `--field`, `--chip`, `--warnbg`, `--warnink`, `--badink`, `--goldfaint`, `--glow`). Gold is darker in light mode so gold amounts stay readable on white. Status-bar colour follows the theme. Print sheet, scanner, Solo art and DEMO tag unchanged.
- Not across tablets yet: a host's choice lives on the tablet where it was made. "My Sherlocked" in OS is plan only; when OS gets a host table, the same two values move there and `host-prefs.ts` is the only seam to swap.
- Full EN host UI (Rik: "JA. Maar bij 'Vouchers' kan de host alsnog kiezen voor Nederlands (instructies > Duidelijk)"): two languages in HostApp. `uiLang` = host choice from the menu; every host-facing string goes through `L(nl, en)` (`src/lib/ui-lang.ts`, ~200 strings), amounts and dates follow it. `lang` = guest language for the voucher flow (Vouchers, terms, "Duidelijk", FAQ chat, room prices); it starts in the host's language and the in-screen NL/EN switch changes only the guest flow. Before login (Login, Enrol, Solo picker, footer) stays bilingual: no host language yet. Rail category names stay English (from config).

## Fix: code field on the blocked screen while no codes exist (2026-12-11)

Rik saw "Connect this iPad | Koppel deze iPad" with a code field on production (23:47 UTC) while DEVICE_CODES is removed. Cause: when the catalogue request was refused first (catErrorKind "device"), or on the 503 `device_gate_misconfigured`, the screen got no refusal details and `adminRoute !== false` showed the code field.

- `src/lib/gate-refusal.ts`: one reading of any gate refusal (`gateInfoFrom`) for every route, and one screen model (`enrolView`). The code field only appears when the server says `adminRoute: true`.
- Proxy: with no codes and the whitelist empty or unreadable (a cold start without a cached list), 503 now carries `reason: "list_unavailable"`, the visitor's `ip` and `adminRoute: false`. The screen shows "Geen toegang vanaf hier", the address, "the list cannot be read right now, try again in a minute" and a Try again button. The cached catalogue is kept on that 503; only a 401 wipes the device data.
- The log line for missing codes no longer says "every API route answers 503"; it now says the code route is off and access is by whitelist only.
- Tests: tests/gate-refusal.test.ts; tests/ip-allowlist.test.ts (503 on config/catalogue/guests carries ip and no code route; catalogue refusal equals config refusal). Browser check: both screens, 0 code fields.

## Pickup as shop cards with the open order amount (Rik, 2026-12-11), step 1 of 2

Rik: "Het is niet nodig om het wiel opnieuw uit te vinden. Volgens mij kunnen we de Cards op een zelfde manier laten zien. Maar dan in plaats van een prijs staat er 'Betaald' (of Paid) of een bedrag. Dat bedrag kun je dan afrekenen, net als een extra speler."

- One block per order (date + guest), with a shop card per line: photo, name on two lines, size and quantity, small code.
- The price slot shows "Betaald | Paid" (host language), or the amount still open on the WHOLE Quinbook order (`total - totalPayed`, `openCentsOf` in lib/pickup.ts, in cents, no float drift). With more than one line on the order it adds "· hele bestelling | whole order", because Quinbook cannot split the amount per item. Unknown totals show "Nog betalen". This lifts the earlier "no prices in Pickup" rule only for that open amount.
- The detail screen shows the same amount next to the date.
- Demo: 900001/900002 paid; 900003 has 25.00 open (desk booking, hat added later); 900004 has two items with 37.50 open on the order.
- Step 2 (pay the open amount on the Solo, record it in Quinbook, hand over) is being built; the sale-log format is waiting on the OS orchestrator.

## Pickup step 2: the open amount through the normal cart (Rik, 2026-12-11)

Rik, after the demo: "het ziet eruit alsof er een hele andere manier van afrekenen is bedacht. Dat is niet handig." The rule is NO separate pay flow for Pickup ("net als een extra speler").

- Tapping a Pickup card with an open amount adds ONE line to the normal cart, the same way an extra player is added: "Pickup · <guest>", the open amount of the whole order, no quantity stepper. The card then shows "In winkelwagen". The line is paid with the rest of the cart through the normal Payment block and pay screen. There is no own pay button, pay screen or confirm in Pickup.
- A paid card behaves as before: tap, then "Meegegeven". The one way out Rik approved stays small and secondary: a "Toch meegeven" text link next to the guest name, which opens the hand-over with the existing "Nog niet betaald. Toch meegeven?" question.
- Done screen after a cart with a Pickup line: "Nu meegeven" goes to Pickup, where the card shows "Betaald".
- One cart can hold shop items, vouchers, players and Pickup lines together. Booking after the single SumUp payment:
  - first the new order for the non-Pickup lines (paid with their share, as before)
  - then, per Pickup line, `POST /v2/order/{iOrder}/payments {amount: line amount, paymentHandler:"sumup", reference:<same SumUp code>}`, idempotency key `pickup-payment-<saleId>`. On 409 V2_ORDER_CHANGED it goes once to `details.successorOrder` (the money is already taken).
- Partial failure (SumUp OK, the Pickup payment post fails): the sale becomes `needs_repair` with a NEEDS_REPAIR log line, as every paid sale whose booking fails (the Players line is handled the same way). The error says what was already done, e.g. "pickup payment on order 900003 failed (new order 555 was booked)", so a person can finish it in Quinbook.
- Server checks (pre-payment `/api/checkout/quote` and `/api/sales`): the order is read fresh from Quinbook. Refused cases: `price_changed`, `pickup_paid`, `pickup_not_found` (cancelled or replaced, status 8/102), `pickup_below_card_minimum`, `pickup_pay_off`. `sanitizeLines` accepts `{type:"pickup", iOrder, priceCents}`; the demo exposed that it turned the line into item:NaN, now fixed and tested.
- Switch: PICKUP_PAY_ENABLED, default off. Production stays off until the OS orchestrator confirms the OS release with pickup rows is live (migration 0020 makes vat_rate_bps nullable; until then a pickup row would fail the insert). /api/config `pickupPay` = (ordersEnabled or demo) and PICKUP_PAY_ENABLED. With it off, an unpaid card only shows the amount.
- OS log (agreed with the OS orchestrator, Rik OK 2026-12-11): the sale row as usual, plus a line with product_id `pickup-payment:<orderId>`, product_name "Pickup payment", category_id `pickup`, qty 1, vat_rate_bps NULL. No commission (no rule), shown in OS as a separate "Pickup payments (EUR)" column, not in "Sales incl. VAT". No guest name goes to SumUp or OS. The Pickup list keeps an order visible when the sale's only link to it is its own pickup payment (`APP_SALE_ORDERS_SQL`).
- Demo: the simulated payment marks the demo order paid (`POST /api/pickup/demo-paid`, demo only, refused live), so the card turns to "Betaald".
- Known limit: a refund or adopt gives new order-item ids, so earlier hand-overs do not carry over to the successor. Rare; left for later.
- Not tested against live Quinbook: the payment post on a real pickup order, the mixed cart split, and the 409 successor path. First real test: one EUR 1 payment on a TEST order with Rik present. Not now.
- Tests: tests/pickup-pay.test.ts, tests/pickup-book.test.ts (Pickup only, mixed split, partial-failure message), tests/pickup.test.ts (demo paid). Browser (demo, switch on): card into the cart ("In winkelwagen"), mixed cart Pickup € 25,00 + Dream Journal € 12,50 = € 37,50, simulated pay, "Nu meegeven", card shows "Betaald".

## Production branch (2026-12-11)

Production follows `release/test-payment` (head d9e02fa = ffdff64 + c440ab7 + a12f180 + d9e02fa, deployed by the orchestrator, dpl_2KATRfUUzk9oE6drY5oVdvwnmK4s), not stream/app. Rik OK'd the push in this session ("Ja, push release"). Production fixes are built on that branch base and merged into stream/app, so they cherry-pick cleanly. Live on production:
- the test payment of €1 in the host menu
- the €1-cap refusal before logging
- the not-bookable guard
- customer routes R1/R2, both OFF (QUINBOOK_CUSTOMER_FROM_BOOKING, WALKIN_SALES_ENABLED and QUINBOOK_WALKIN_CUSTOMER_ID not set)
Pickup (cards, cart route, PICKUP_PAY_ENABLED) is on stream/app only.

## Log out after every sale and after 9 idle minutes (Rik, 2026-12-11)

Rik: "Ja uitloggen na elke verkoop, en 9 minuten". Commission is tied to the logged-in host.
- Before this there was no idle handling. After a sale the Done screen had a "Klaar, uitloggen" button, but the rail stayed usable, so a host could carry on selling as the same host.
- Now:
  - On the Done screen (paid, EUR 0, Pickup paid) the rail is locked; the only way on is "Klaar, uitloggen".
  - A Players change without payment and a Pickup hand-over log out at once.
  - The last confirmation stays visible as a toast on the login screen.
- Idle (`src/lib/idle.ts`, wired in HostApp):
  - Every touch (pointerdown, touchstart, keydown) stores a wall-clock timestamp. A 1 s interval, plus `visibilitychange`, `pageshow` and `focus`, compares it with now.
  - 30 s before the limit: one dialog "Uitloggen over N s" with "Ik ben er nog | I'm still here". At the limit: reset() logs out and empties the cart, back to "Wie verkoopt".
  - Never while a payment is on the Solo (step "pay") or a test payment runs; the time restarts after it.
  - Back from the background / iPad sleep: iOS freezes timers, so the first check after waking sees the real elapsed time and logs out at once, with no warning first, when the limit has passed.
- Setting: IDLE_LOGOUT_MINUTES (whole minutes 1..120, default 9) via /api/config `idleMinutes`. An OS After Sales setting is a possible later move.
- Tested: tests/idle.test.ts. Browser with Playwright's fake clock:
  - warning at 8:31 with countdown; "Ik ben er nog" dismisses it
  - logged out at 9:00
  - a 20-minute jump without timers plus visibilitychange: logged out at once, no warning
  - Done screen: rail locked
  - Pickup hand-over: logged out, toast visible
- Not tested on a real iPad: touch detection in the home-screen PWA, and the return after the iPad slept.

## Deploy rule (Rik, 2026-12-11, via the orchestrator)

One deploy owner: the orchestrator. The app stream never deploys and never changes Vercel settings or env variables. Production is built from `release/test-payment` only, and only the orchestrator pushes to it. The app stream sends single commits that cherry-pick cleanly onto its head, plus what was tested. A deploy, push-to-release or settings OK that Rik gives in this session is passed to the orchestrator verbatim, not acted on.
Sherlocked OS (SherlockedTeam/sherlocked-crm-portal) has one deploy owner too: the OS orchestrator (session_01TywKbXKTeVfFFM6sQtRb4F). Nobody else merges to its main or runs its migration or deploy workflows. A schema change the app needs in the shared database goes through an OS migration via that session, handed over by the orchestrator. Normal reads and writes from the app are unaffected.

## Security fixes round (2026-12-15, Rik: "Bouw snelle fixes")

Follow-up to docs/reviews/2026-12-15-security-e2e.md (production 2f80d2a). Built on fix/test-payment
(base = release/test-payment 2f80d2a) as single commits, merged into stream/app.

| # | Commit | What |
|---|---|---|
| 1 | b0dee69 | Rail locked on the pay step as on Done: Cancel is the only way out of a running payment. |
| 2 | 54d405e | Proxy refuses non-GET /api with 403 unless same-origin (Sec-Fetch-Site, or Origin = host where that header is missing) and Content-Type application/json. Cancel now sends JSON. |
| 3 | 2aed4c2 | Players quote/commit: known host + booking on today's list only (guardPlayers). Max 30 lines, 1 players line. Players lines refused before pricing while not bookable. |
| 4 | 3018db5 | Test Account only with TEST_HOST_ENABLED=1 in live mode (off by default); then only test items and giveaways. |
| 5 | e6df379 | Compare-and-set on aftersales_app_sessions.state (no schema change) for paid/failed/retry/cancel and a booking claim (bookingClaimAt, stale after 15 min). |
| 6 | f70c12d | Strict SUMUP_MAX_AMOUNT_CENTS, location allowlist, no ip/adminRoute in gate bodies, footer time in Europe/Amsterdam, error codes only in API responses. |

stream/app only: the test host cannot pay a pickup order; pickup collect is capped at 30 lines.

Not built in this round (orchestrator): host PIN, device codes, CSP, os-health, preview secrets.

## Players: book added players after payment (2026-12-16, PLAYERS_ENABLED, default off)

Rik (via orchestrator, 2026-12-16): "ja, bouw Players bijboeken ook". Server side only; the tablet flow already existed.

- Switch: `PLAYERS_ENABLED` (default off). Off: players lines are refused before pricing (`players_not_bookable`), as before. Needs `ORDERS_ENABLED` as well (all Quinbook writes).
- One players line per sale, nothing else that Quinbook books (a tip is fine). Otherwise refused before the Solo: `players_mixed` ("Spelers bijboeken reken je apart af").
- Before the Solo (unchanged): live quote via to-cart, PATCH, calculate, cart deleted; room max (Architect 2-6, Vault 4-7, Alchemist 4-6, Brain Fog via Quinbook) refuses; delta under EUR 1 or EUR 0 refused.
- After the SumUp payment, `commitAddPlayers` (src/lib/quinbook/players.ts):
  1. `GET /v2/order/{iOrder}`: player count must still be what the host saw (else refused, `CHANGED`); room max again.
  2. `POST /v2/order/{iOrder}/to-cart`, `PATCH /v2/order/cart/{iCart}/items/{iCartItem} {quantity: from+add}`, `GET .../calculate`: the delta (new total - totalPayed, floored at 0) must equal what was paid, else the cart is deleted and the sale goes to needs_repair (guest paid, nothing booked: refund in SumUp).
  3. `POST /v2/order/cart/{iCart}/checkout {iOrder, customer:{iCustomer}, silent:true, internalInfo:"aftersales players +k (n -> n+k) host <id> sale=<id> location=<loc> device=<name> sumup=<code>"}` -> successor iOrder. Idempotency-Key `players-checkout-<sale>-<round>`.
  4. `POST /v2/order/{successor}/payments {amount, paymentHandler:"sumup", reference:<SumUp code>}`, Idempotency-Key `payment-<sale>`.
  5. OS log: the successor id is the sale's quinbook_order_id.
- One rebuild before the checkout, only on 409 `V2_ORDER_CHANGED` (follow `details.successorOrder`, room found again by slot start) or `ERR_9999`. Never a blind retry of the same call; the sku is never changed.
- Why the cart is rebuilt after payment instead of kept from the quote: a cancelled or declined payment then leaves no cart behind (nothing to clean up), and a stale cart is never checked out. The price check in step 2 still refuses any difference from the quote.
- Every error carries order, cart, successor and SumUp code (no guest data), so NEEDS_REPAIR in the logs is enough to fix it by hand.
- Fixed on the way: live refs from today's bookings are `qb-<iOrder>-<roomIndex>-<startMinutes>`; `parseLiveRef` only understood `qb-<iOrder>-<iOrderItem>`, so the live players quote never resolved them. The room line is now found by its slot start.
- Tests: tests/players-booking.test.ts (Quinbook mocked).
- Live proof (quinbook stream, 2026-12-16): the exact call sequence on TEST order 11940904 -> successor 11940907 (cancelled afterwards); `sumup` accepted on the successor, base order cancelled:true after adoption. Line ids may come as `id`: accepted since 5b0a1e3. Not exercised live: the 409/ERR_9999 rebuild. Before switching on: Rik's OK.

## Settings Solo icon and Help without On Call (Rik, 2026-12-16)

- Settings › Solo row shows the same drawn Solo as the pay step (`src/components/SoloArt.tsx`, moved out of HostApp unchanged), with the green/orange/red/grey light on its top-right corner; dimmed when not connected. "Wijzig" / "Verbinden" / Refresh unchanged. Checked at 768x1024 and 1024x768 for all four states.
- Help: On Call removed everywhere. Removed: the "Ander probleem: bel On Call" question; the captains list and phone links; the /api/help read of OS `app_settings` key `cockpit_on_call` (and `onCall`/`onCallSet` in its response); `parseOnCall`, `OnCall`, `CAPTAIN_ROOMS`, `linkPhones`, `PhoneText`, `ROOM_NAME`, the `.helptext` CSS and their tests. "meld het bij On Call" now reads "meld het de manager". OS itself is untouched.
- Release patch: docs/patches/solo-help-release-909a6fb.patch.

## "Factuur mailen naar..." (Rik 2026-12-16, option a; INVOICE_EMAIL_ENABLED, default off)

- Cart: optional block "Factuur mailen naar…": email (required once opened), optional company, VAT id, address, postcode, city, country (2 letters, default NL with an address). No person name (not printed on the invoice). Hidden for tip-only carts. Works for clothing, Shop, Vrij bedrag, giveaway, Players and voucher carts (then the invoice also goes to this address).
- Before the Solo the server validates it (`invoice_email`, `invoice_vat`, `invoice_country`, `invoice_field`, `invoice_not_possible`, `invoice_disabled`); nothing is logged or charged on a refusal.
- After "booked" (its own step; the sale never changes because of it):
  1. only with company fields: `PATCH /v2/order/{id}/recipient {companyName, ustId, address1, zip, city, country, updateCustomerRecord:false}` (Idempotency-Key `invoice-recipient-<sale>-<retry>`), once per sale;
  2. only after that succeeded: `POST /v2/order/{id}/resend-invoice {recipient:"external", emailAddress}` (key `invoice-<sale>-<retry>-<try>`).
  409 ERR_9999 "not yet available" = still waiting: backoff 5/10/20/30 s on the paid screen's poll (`nextAttemptAt`), failed after ~65 s. Any other error: failed at once. Compare-and-set claim on `state->invoice` (30 s stale), so overlapping polls never send twice.
- Paid screen: "Factuur wordt verstuurd…" -> "Factuur verstuurd naar a***@b.nl", or "Factuur niet verstuurd." + "Opnieuw versturen" (max 3, own host only, `POST /api/sales/{id}/invoice {hostId}`), then "Meld het de manager."
- Option a: after login, a panel "Factuur nog niet verstuurd" lists this host's booked sales of the last 7 days whose invoice is pending or failed (`GET /api/invoices/open?hostId=`), with a send button. No cron. Limited by the 7-day purge of the in-flight state.
- Privacy: the full address and company/VAT/address fields live only in the in-flight state (`aftersales_app_sessions.state`), never in OS columns, and are cleared once sent; the tablet and logs only see the masked address.
- Tests: tests/invoice.test.ts (Quinbook mocked); invoice case in tests/os-log.pg.test.ts (real Postgres: CAS on state->invoice, the login-notice query, no address in OS columns). Screenshots: docs/screenshots/invoice/ (1024x768 and 768x1024: login notice, cart, paid pending, paid sent).
- Not tested live: the whole chain from the app; resend-invoice on a Players successor; any 409 ERR_9999 on resend counts as "not yet available" (text not matched; bounded by the 65 s round); the Quinbook mail for a sale paid with handler `sumup`.
- stream/app only: Pickup carts also show the field; not checked what the invoice of a pickup payment looks like. Production has no Pickup.

## Every product sale tied to a guest (Rik 2026-12-16; CART_GUEST_REQUIRED, default off)

- With the switch on, a cart with a voucher, merch, Vrij bedrag or giveaway goes to the guest picker first ("Gast kiezen"), the same picker as vouchers: Net klaar / Speelt nu / Begint straks / Ander e-mailadres (name + email, R3). No bookings in today's list: only "Ander e-mailadres", with a note. One guest per cart: a voucher in the cart goes to that guest.
- Confirm screen ("Op naam van"): "Afrekenen" (the invoice goes to the guest's email as is) and "Afrekenen + factuurgegevens" (company, VAT id, address; PATCH recipient, then resend-invoice to the guest's email). The typed "Factuur mailen naar…" field is not shown in this mode, and the server ignores a typed invoice email: it is always the guest's.
- Quinbook: the sale goes on the guest's account: R1 (the booking's customer) or R3 (find or create by email), `silent:false` as for vouchers today, so Quinbook sends its confirmation; then the invoice step sends the invoice (resend-invoice external to the same email). Chosen for consistency with the R1/R3 voucher flow; open: whether the confirmation mail already carries the invoice PDF (then the guest gets it twice; quinbook stream to check).
- R1 needs QUINBOOK_CUSTOMER_FROM_BOOKING, R3 needs VOUCHER_TO_EMAIL_ENABLED; otherwise refused before the Solo (customer_lookup_missing / voucher_needs_booked_guest, now worded "Ander e-mailadres kan nog niet").
- R2 walk-in is no longer reached for product sales (code and switch kept). Tip-only: unchanged (no order, no guest). Players: on its own booking, no guest; only "Afrekenen + factuurgegevens" in the cart, invoice to the booker's email.
- Retry, login notice and privacy of the invoice step unchanged.
- Tests: tests/cart-guest.test.ts. Screenshots: docs/screenshots/cart-guest/ (1024x768, 768x1024: cart, picker, picker with no bookings, confirm, confirm with invoice details).
- Release patch: docs/patches/cart-guest-release-2b1a3c7.patch.

## Cancel is never a decline (Rik 2026-12-16, bug on ed68ec6)

- Symptom: tapping Annuleer on the pay step showed "3 KEER GEWEIGERD".
- Cause (reproduced on ed68ec6 with intercepted responses, screenshot before-ed68ec6-cancel-1024.png): a poll already under way when the host tapped Annuleer came back with the sale `failed` (lastError `cancelled`, written by the cancel itself) and the tablet showed the failure screen. Its title was hard-coded "N keer geweigerd" whatever the reason. One cancel, not three attempts; earlier declines were not involved.
- Fix: a poll answer for a sale that is no longer current is dropped; `failed` + `cancelled` (host or SumUp) goes straight back to the cart with "Betaling afgebroken. Er is niets afgeschreven."; a card tapped just before the cancel (paid/booked) keeps polling. Failure screen: "Betaling niet gelukt" / "Er is niets afgeschreven en niets geboekt. De winkelwagen staat er nog."; "Kaart N keer geweigerd: vraag om een andere pas of telefoon." only after real declines. Buttons unchanged.
- SumUp: a Transactions `FAILED` is checked against the reader checkout; `cancelled` there is a cancel (no auto-retry). Not proven live which status a guest's X on the Solo gives there; the 2026-12-08 test only saw `FAILED` in the Transactions API. If it stays `failed`, an X on the Solo still counts as a decline (auto-retry), as before.
- Tests: tests/pay-outcome.test.ts, tests/sumup-provider.test.ts, tests/sale-service.test.ts. Screenshots: docs/screenshots/cancel/. Patch: docs/patches/cancel-release-ed68ec6.patch.

## Self-update (Rik 2026-12-16: "Ja, laat de app zelf verversen bij een nieuwe versie")

- Why: after the ed68ec6 deploy an iPad kept the old bundle (no "Gast kiezen"); the sale was refused with only "Afrekenen lukt niet". The service worker re-checks `/sw.js?v=<old sha>`, byte-identical, so no new worker took over.
- `GET /api/version` (no-store) gives the live build (`NEXT_PUBLIC_BUILD_SHA`). The tablet checks at start (3 s), on resume (visibilitychange, pageshow) and every 5 minutes (30 s throttle).
- Different build: reload at the next safe moment (setAppBusy: no cart, no payment, not on the paid screen), with the hard refresh of Settings › Refresh (service worker unregistered, Cache Storage emptied, `/?refresh=<t>` from the network). Once per live build (`localStorage aftersales:reloaded-for`). Location stays (localStorage); the logged-in host is noted in sessionStorage and logged in again (max 10 min).
- Refused sale on an outdated tablet: "Nieuwe versie beschikbaar. De app wordt ververst.", then the same refresh with the cart kept and restored on the cart screen.
- Verified in Chromium (next start, build sha faked, /api/version intercepted): idle reload with host back; no second reload; no reload while a cart is open, reload once it is emptied; refused sale -> message -> refresh -> cart restored. Screenshots: docs/screenshots/self-update/.
- Not tested on a real iPad (iPadOS 15 Home Screen PWA, iPad mini 4): visibilitychange/pageshow on resume, sessionStorage across `location.replace` in standalone mode, service worker unregister there. Old tablets only get this once they load this version (one manual refresh or a restart of the app).
- Patch: docs/patches/self-update-release-4e0891d.patch.

## Pay step waiting line; "Klaar, uitloggen" waits for the invoice (Rik 2026-12-16)

- Pay step: a small gold spinner (ring style) with "We wachten op de SumUp-lezer. Dat kan even duren." during the whole step; after SumUp reports paid "Betaling ontvangen, de app rondt hem af." under "Betaald. Even verwerken…". Hidden while "Controleer betaling" is offered.
- Paid screen with an invoice: "Klaar, uitloggen" inactive while the invoice is pending, with "Wacht even tot de factuur is verstuurd."; active again on sent or failed (server ~65 s), or after 90 s on the tablet regardless. No idle logout meanwhile. Without an invoice: active at once.
- Where the 4-5 s go: SumUp's own delay before the Transactions API shows the tapped card (not ours to change), up to 2 s poll gap (first poll 1.5 s after start, then every 2 s), and then the same poll request books Quinbook (cart, checkout, payment, order read) and, until now, also ran the invoice step (PATCH/resend-invoice) before answering. Change: the invoice step moved to the next poll, so "booked" no longer waits for it. Not changed (risk): a faster poll (more SumUp calls, rate limits unknown) or answering "paid" before booking.
- Screenshots: docs/screenshots/pay-wait/. Patch: docs/patches/paywait-invoicewait-release-8cf901a.patch.

## Solo last_activity samples (2026-12-30, read-only)

Question: how often does an idle, healthy Solo update `last_activity` in SumUp's reader status?
SumUp's docs (developer.sumup.com, get-status) describe `last_activity` only as "Timestamp of the last
activity from the device" and document no heartbeat and no rate limit number (429 + Retry-After only).

Tried: GET /v0.1/merchants/{code}/readers and .../readers/{id}/status, once a minute, 10:41Z to 11:00Z
(19 samples per Solo, GET only, no writes). No rate-limit headers were returned.

| Solo | status | battery | connection | last_activity (all samples) |
|---|---|---|---|---|
| Vault-Architect | ONLINE | 98.47 | Wi-Fi | 10:28:58Z, unchanged (silent 31+ min while healthy) |
| Alchemist | ONLINE | 1.8 | null | 08:26:29Z, unchanged (silent 2.5 h, empty) |

Conclusion: last_activity is not a heartbeat; a healthy idle Solo stays silent for at least 30 min, so
silence alone cannot mean "dead". Rule in lib/solo-light: ONLINE + silent (> 30 min) + low battery = red
(the empty Alchemist); ONLINE + silent + good battery = green (normal idle). Both Solos run firmware
3.3.44.1 (the Alchemist note of 3.3.38.0 is out of date), so both give a status.

## Solo: an old battery reading never alarms (Rik, 2026-12-30)

The app showed 2% for a Solo that was at 100%. SumUp's status is "the last known status"; there is no
call to refresh it. On 2026-12-30 SumUp kept 1.8% from 08:26 for the Alchemist while it was at 100%, and
the earlier rule (low battery + silent = red) blinked red on that iPad.

- Only a recent reading (last_activity within STALE_ACTIVITY_MS, 30 min) can make the light orange. An old
  low reading stays green without an alarm; the Solo modal shows "Laatste meting: 1.8% om 09:26" and
  "Kijk op de Solo", the Solo list "Gemeten: 09:26" and "Kijk op de Solo". Red stays for OFFLINE,
  unpaired, no Solo chosen and iPad offline. (Age text and list refresh from PR #24.)
- The open Solo list re-reads itself every 10 seconds.
- Not built: contacting the Solo through Get Reader Settings (PR #24's askReaderStatus). Read-only probe,
  2026-12-30 12:41Z: GET settings answered 200 in about 0.9 s for both Solos, but the status did not
  change (Vault-Architect last_activity stayed 10:28:58Z at +1, +6, +17 and +62 s). SumUp documents that an
  offline Solo returns its last saved settings (404 only when none are saved), so a 200 is no proof of
  life either. Off-Solo behaviour not tested (no Solo was off).

## OS reads the Solo status: GET /api/readers/status (Rik, 2026-12-30)

Server to server, for OS (messages to Marcello); shape fixed by OS PR 103. Release patch:
docs/patches/os-solo-status-release-72aaad1.patch (v2, OS field names).

- Auth: header `x-os-secret` must equal env `OS_STATUS_SECRET` (SHA-256 both, timingSafeEqual). Env not set:
  404 `{"error":"not_found"}` (endpoint off). Missing or wrong header: 401 `{"error":"unauthorized"}`.
- Proxy: exactly `GET /api/readers/status` skips the device and IP checks. `/api/readers/status/`,
  `/api/readers/status/x`, `/api/readers/STATUS`, HEAD/POST/DELETE and every other route keep the gate.
- 30 s cache per server instance; `Cache-Control: no-store` on every answer. Never calls the settings endpoint.
- Time budget (OS gives up after 8 s, no redirects): /me 2 s (only without SUMUP_MERCHANT_CODE, then
  cached), list 2.5 s, then every Solo in parallel at 3 s. One Solo timing out is its own "unknown" entry.
- Never a 200 with an empty list: no paired Solo = 502 `{"error":"no_paired_readers"}`; list unreadable =
  502 `{"error":"sumup_unreachable"}` or `{"error":"sumup_not_configured"}`.
- `light` and `reason` come from lib/solo-light (same rules as the iPads; grey is "unknown" on the wire).
  `battery_level` is rounded to a whole percent (99.83 -> 100). All values are SumUp's last known state as
  of `last_activity`. `asked_at` is when SumUp was asked (a cached answer keeps its round's time).

Example (fake values):

```json
{
  "asked_at": "2026-12-30T13:00:00.000Z",
  "cached": false,
  "readers": [
    { "id": "rdr_EXAMPLE1", "name": "Alchemist", "battery_level": 2, "connection_type": "Wi-Fi",
      "last_activity": "2026-12-30T08:26:29Z", "asked_at": "2026-12-30T13:00:00.000Z", "light": "green",
      "status": "ONLINE", "reason": "connected", "error": null, "firmware_version": "3.3.44.1" },
    { "id": "rdr_EXAMPLE2", "name": "Vault-Architect", "battery_level": 40, "connection_type": "Wi-Fi",
      "last_activity": "2026-12-30T12:10:00Z", "asked_at": "2026-12-30T13:00:00.000Z", "light": "red",
      "status": "OFFLINE", "reason": "not_connected", "error": null, "firmware_version": "3.3.44.1" },
    { "id": "rdr_EXAMPLE3", "name": "Spare", "battery_level": null, "connection_type": null,
      "last_activity": null, "asked_at": "2026-12-30T13:00:00.000Z", "light": "unknown",
      "status": null, "reason": "unknown", "error": "timeout", "firmware_version": null }
  ]
}
```

- Extras OS ignores: `status`, `reason` (connected | battery_low | not_connected | unknown), `error`
  (unknown only: no_status | not_configured | timeout | unreachable | http_<code>), `firmware_version`,
  `cached`. Per-Solo `asked_at` is null only when SumUp is not configured.

## Switch-off test, Vault-Architect (Rik, 2026-12-30)

Read-only GET status every 15 s, 16:07Z-16:20Z (log: 53 reads). Rik switched the Solo off at 17:07 and
on at 17:12 Amsterdam time (16:07Z / 16:12Z).

| Time (Z) | status | battery | last_activity |
|---|---|---|---|
| 16:07:06 | ONLINE | 100 | 14:29:00 |
| 16:07:24 (first read after switch-off) | OFFLINE | 100 | 14:29:00 |
| ... until 16:13:25 | OFFLINE | 100 | 14:29:00 (old values kept) |
| 16:13:39 | OFFLINE | 99.63 | 16:13:39 (Solo reported after boot) |
| 16:13:55 | ONLINE | 99.63 | 16:13:39 |
| ... until 16:20:10 | ONLINE | 99.63 | 16:13:39 |

Conclusion: SumUp shows OFFLINE within about 18 s of switching off, so OFFLINE is a reliable "off" signal
and the red light is right. Back on: ONLINE about 1.5-2 min after pressing the button (boot), with a
fresh last_activity and battery. While OFFLINE, SumUp keeps the last battery and last_activity.
In the app: the rail lamp blinks after two bad readings (background every 60 s, then 8 s), so at most
about 70 s after switching off; it goes out within about 8 s after SumUp says ONLINE again.
