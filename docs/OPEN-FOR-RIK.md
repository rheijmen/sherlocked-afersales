# Open for Rik (not code)

Updated 2026-12-06 after both phase 0 streams. Detail: docs/PHASE0-SUMMARY.md and docs/streams/*.md.

## Quinbook catalogue setup (2026-12-08, from the SumUp items export)

Items, categories and stock can only be made in the Quinbook backend (no API). The app reads them daily via `GET /v1/stock/en`.

1. Categories: Vouchers, Players, Clothing, Shop (Specials and Test exist for the test account only).
2. Six voucher items, type Digital / Voucher, no image, tax "In Person Players" (9%), validity 36 months, category Vouchers. Value / price: 100/85.00, 125/106.25, 150/127.50, 200/170.00, 225/191.25, 250/212.50. Name e.g. `Beurs voucher 100`.
3. Clothing, one item per size, name `<main article> | <size>`, tax "Products" (21%), category Clothing, stock per item. The app groups on the text before ` | `.
   - Sweater Red with gold, Sweater Red with black, Sweater Green with white, Sweater Blue with gold: EUR 55, XS S M L XL XXL (24 items).
   - Premium Sweater: EUR 65, XS to XXL (6 items).
   - T-shirt White, T-shirt Blue: EUR 29.95, XS to XXL (12 items). SumUp has White and Blue, Quinbook has Black and White: which is current?
   - Hat: EUR 25, `Hat | Blue`, `Hat | Black`.
   - Tote bag: EUR 10, one item, in both categories Clothing and Shop (Rik, 2026-12-09). One Quinbook item with two categories, so one stock.
4. Shop, tax "Products" (21%) unless noted: The Emerald Flame 89, The Medusa Report 54, The Vandermist Dossier 54, Mug 15, Mary's Dream Journal 12.50 at 9% (fix item 40290 or retire it).
4b. Two items for the escape hatch "Vrij bedrag": `Vrij bedrag 9%` (tax In Person Players) and `Vrij bedrag 21%` (tax Products), price EUR 1.00, not visible online; the app sets the line price per sale and puts the note in internalInfo.
5. Hide the old size-less clothing items (visible offline and online off) once the per-size items exist.
6. Players: SumUp sells "1 extra player" EUR 10 and "7th player Vault" EUR 20 as loose items. In the app the host picks the booking and the app charges the room price difference (same numbers). Whether the API can raise the player count on a booking is open (quinbook stream).

Questions: room gift cards (SumUp "Giftcards") in the app or not? Where do out-of-stock reports go (OS, mail, Telegram)? Host commission on players: none?

## Gate (Q1): passed on 2026-12-06

Kept for the record:

| # | What | How |
|---|------|-----|
| R2 | Give the Quinbook API-User "after-sales-beurs" the permissions "Add Vouchers" (`ADD-CASHCOUPONS`) and "List Vouchers" (`LIST-CASHCOUPONS`). For later checks also "List Items" (`LIST-STOCK`) and the order permissions (`ADD-BOOKINGS`, `EDIT-BOOKINGS`, `LIST-BOOKINGS`). | Quinbook backend, user management of the API-User, or ask support@quinbook.com. **Proven cause of the 403** (2026-12-06): Quinbook answers `missingPermissions: ["ADD-CASHCOUPONS"]`. |

## Done

- Quinbook permissions `ADD-CASHCOUPONS` / `LIST-CASHCOUPONS` granted; Q1 proven; test coupon removed (2026-12-06).
- Tax group 13136 taken as the 9% group (Rik's working assumption, 2026-12-06; existing vouchers use it at 9%). Still to verify before go-live, see Ask Quinbook.
- Quinbook credentials added as env vars (2026-12-06). Login works as API-User "after-sales-beurs".
- SumUp API key saved as network secret for api.sumup.com (2026-12-06). Read access proven.
- Network: api3.quinbook.com, developer.sumup.com, mcp.sumup.com allowed (2026-12-06); api.quinbook.com added 2026-12-08.

## Needs your OK before we run it

| # | Test | What we need from you |
|---|------|-----------------------|
| R3 | Q2: redeem a test voucher on a test booking | OK; a room and a far-future quiet slot; one room or game the voucher must NOT work on; one merch item |
| R4 | Q3: mail route | An internal Sherlocked email address and an internal test contact in Quinbook |
| R5 | Q4: sell the voucher as a Quinbook order with SumUp payment | OK to create one live order and invoice (cancelling leaves a credit note). Does a voucher item exist in Quinbook, or may we create `TEST-VOUCHER-ITEM` in the backend? |
| R6 | S1: EUR 1 payment on a Solo via the Cloud API, refunded | OK, a date, a person with a card at the Beurs. Steps in docs/streams/sumup.md, "Physical test at the Beurs". Planned 2026-12-08 11:00, combined with the e2e voucher spike (`scripts/phase0/e2e-voucher-spike.mjs`: EUR 0.85 on the Solo, then a Quinbook order on Newground TEST with paymentHandler "sumup", voucher mailed, then refund and cancel). Rik's OK for the test order: 2026-12-07. |

## Voucher restriction (Rik decided 2026-12-06: no unrestricted voucher)

The public API has no field to restrict a voucher to events or SKUs: not in `POST /v1/coupons/cash`, not in `PUT /v1/coupons/{id}`, not on a voucher stock item. The only route (`POST /v1/event/{id}/coupons`) answers "internal API is forbidden for api users". Routes, best first:

1. Ask Quinbook to let API users restrict vouchers: add `validEvents` to `POST /v1/coupons/cash`, or open `POST /v1/event/{id}/coupons` to API users and document its body, or let a voucher stock item carry event restrictions that bought vouchers inherit.
2. Meanwhile test whether an employee token (Quinbook OAuth authorization_code, one dedicated employee account) may use the internal route. Needs Rik to create an OAuth client in Quinbook and log in once. Undocumented route, so only as a stopgap.
3. Fallback: set the restriction by hand in the Quinbook backend per voucher. Works only if the backend has that field (not checked), and costs a manual step per sale.

Partial restriction already exists: Quinbook's setting "Allow vouchers to be redeemed for experiences and items with a different tax rate" is No, so a 9% voucher cannot be spent on anything at another rate. Tax group 14214 "Products" is 21% and holds all merch and Atlantis Protocol (an outdoor activity; Rik confirmed 2026-12-06), so the setting already keeps 9% vouchers off merch and Atlantis. Still to check: the rate of group 13174 (Time Crimes, Parlay-1). If it is 9%, a voucher can still be spent on the Studio games. Fix in Quinbook: Mary's Dream Journal has tariff "products" (21%) but is a book, so 9% (Rik, 2026-12-06). There are two Dream Journal items: 40290 (group 14214, in the shop) and 40278 (group 13136); fix 40290 or retire it. Keep the setting on No.

Status 2026-12-07: closed. Quinbook cannot restrict vouchers; Rik accepts the tax-rate limit plus the small gap (see DECISIONS.md). Side note: Time Crimes and Parlay-1 share tax group 13174 in Quinbook, but neither is sold through Quinbook until further notice (Rik, 2026-12-07). Parlay's rate depends on the space: 9% in the Sterling Room (built for Parlay), 21% in a semi-permanent space. Set the right group per event if they return to Quinbook.

## Decisions for you

- Partly used voucher: single use (rest forfeited) or keep the remaining balance?

## To provide or check

- Sizes: merch has no sizes in Quinbook today (one item per colour; Rik confirmed 2026-12-06), and the item screen and help text show no variants or article groups. Proposed: one item per size with a naming convention (`Sweater Black - Gold Embroidery | M`) that the app groups on; existing stock (e.g. 60 black sweaters) must be counted once per size. Still to check: whether "Add item" offers a group type. Items can only be created in the backend, not by API.

- Sherlocked owns two SumUp Solos (Rik, 2026-12-06). Still needed: their firmware version (Settings > About on the Solo; 3.3.24.3+ for Cloud API checkouts, 3.3.44.0+ for the menu lock that stops hosts from changing the reader) and whether the hostdesk and Alchemist readers are these Solos.
- SumUp Affiliate Key: me.sumup.com > Settings > For developers > Affiliate Keys (suggested app id `nl.sherlocked.aftersales`). Set as `SUMUP_AFFILIATE_APP_ID` and `SUMUP_AFFILIATE_KEY`.
- Optional: SumUp sandbox account plus Virtual Solo, to test option C for free.
- What are the room items in the SumUp POS (The Vault EUR 209/219/229 and similar): bookings paid at the desk or gift cards? Why are custom amounts used (all at 21% VAT)?
- Process, until the app replaces the tablets: hosts sell under their own SumUp profile, never the owner account.

## Security

- Rotate the SumUp account password (spoken in the recorded conversation).
- Rotate the SumUp API key after phase 0: it can read every staff member's POS PIN in clear text.

## Ask Quinbook

- Answered 2026-12-07: Quinbook's SumUp payment button only records a payment (no reader link). By API use `paymentHandler: "sumup"` with the SumUp transaction code as reference.
- Confirm that tax group 13136 is 9% (Rik cannot see it in the backend).
- Answered 2026-12-08: api3.quinbook.com is Quinbook's dev host on the same database (booking portal skill, Quinbook reply 2026-08-29). Production is api.quinbook.com; scripts now default to it. All phase 0 writes went to the live database via api3.
- Answered 2026-12-07: restricting vouchers to activities is not possible (API or backoffice); feature request logged without a date.
- Is a voucher bought via a coupon item mailed to the buyer?
- Can one voucher work across two companies (if Sherlock's Brain Fog is separate)?
- The new shop module (beta) and pricing.
- The API-User has the "Items & Games" Add/Edit/Add movements permissions, yet the stock item and movement routes answer "internal API is forbidden for api users". Can these be opened to API users (create items and sizes, book stock movements)?

## Ask SumUp

- Can our two Solos stay paired to the Cloud API permanently (no POS app)? Firmware requirements?
- Is the Affiliate Key mandatory for Cloud API checkouts (docs contradict)?
- Can the guest get a SumUp receipt by email for a Cloud API payment?
- Can an API key have limited scopes (it can read staff POS PINs today)?
- Reader-only plan cost, and options for the POS Lite tablet (trade in or sell).

## Others

- Accountant: VAT for the voucher (single-purpose, 9%, at sale); which system books voucher revenue (SumUp or Quinbook) so it is not counted twice; payroll for the host bonus.
- Victor: does the value voucher replace the Atlantis Protocol?
- Voucher validity (three years was mentioned), EUR 75/100 amounts, location list, balance day on 1 or 2 January.

## Later (backlog)

- Voucher PDF design (Rik, 2026-12-06: the Quinbook example template is not good enough). Quinbook's coupon template is plain HTML/CSS with placeholders: `[PUBLIC_DESCRIPTION]`, `[DISCOUNT]`, `[CODE]`, `[QRIMAGE]`, `[REC_COMPANYNAME]`, `[REC_FIRSTNAME]`, `[REC_LASTNAME]`, `[REC_ADDRESS]`, `[REC_ZIP]`, `[REC_CITY]`, `[VALIDTHRU]`, `[CREATED_AT]`, `[DATE]`, `[ORDER_ID]`, `[ORDER_AT]` (per item: tab "Coupon template"). Build a Sherlocked-branded template in English (and Dutch?), test how Quinbook's PDF renderer handles fonts, images and layout before polishing. Check first which template the current voucher items use. Must show the credit (value), not only the price: the Q4 test mail and PDF showed price 0.85 but not the value 1.00. Also review the confirmation mail text ("Thanks for your booking!") for voucher sales.
- Clickable host-app prototype (flow only, fake data): `docs/prototype/host-app.html`, also published as a private artifact. To review with hosts: login by letter + name, voucher guest picker with masked emails, sizes as a second layer.
- Create the six voucher items in Quinbook (decided 2026-12-08): values 100/125/150/200/225/250, gross prices 85.00/106.25/127.50/170.00/191.25/212.50, Digital / Voucher, 36 months, "In Person Players". Put them in one category (e.g. "Beurs app - Vouchers") so the app can read them by category; TEST-VOUCHER in a separate "Beurs app - Test" category.
- Create the Quinbook categories Vouchers, Players, Clothing, Shop, Specials and Test, and assign the items (category assignment is not possible by API).
- Define the commission export and the link to host payments (Rik: "later we will define this better").
