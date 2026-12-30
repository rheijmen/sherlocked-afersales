# Stream: Quinbook (branch stream/quinbook)

Gate of the whole phase: step Q1. If Q1 cannot be made to work, stop, report to the orchestrator and wait for Rik.

| # | Question | How to check |
|---|----------|--------------|
| Q1 | Can a value coupon of a fixed amount (EUR 150) be created by API, not tied to one customer, valid on any day, usable only on the Beurs rooms and Sherlock's Brain Fog? What exactly was the earlier 403: wrong rights, wrong endpoint, wrong coupon type? | Create `TEST-VOUCHER-150` on the live API with the service account. Record the full request/response and any error. |
| Q2 | Does it behave: redeem EUR 150 or 200 on a booking of a different amount (for example 200 on 159) and see what remains. Does it work on other rooms, merch or items (it must not)? | Test booking with the coupon on a room it should work for and one it must not. |
| Q3 | Does Quinbook mail the code to the guest when the coupon is created by API? If not, is there another mail route (order confirmation, template, resend tools)? | Test with an internal email address only. |
| Q4 | Can the voucher be sold as an order with credit 150 and price 127.50? Cart, checkout, record payment (SumUp). With 9% VAT on the amount paid. | Create cart, checkout, record payment on a test order. |
| Q5 | Do Quinbook items carry stock, variants and locations, readable and writable by API? | Read the item endpoints. Note what the current connector tools do not expose. |
| Q6 | Is Sherlock's Brain Fog in the same Quinbook company as the Beurs rooms, so one coupon works for both? | Check companies and products. |

Output: fill the table here with result and evidence, list every test object you created and how you removed it, and end with a conclusion per option A to D from Quinbook's point of view.

---

## Status on 2026-12-06

**No authenticated call has been made.** `QUINBOOK_CLIENT_ID` and `QUINBOOK_CLIENT_SECRET` were not in the environment (checked with a presence test, values never printed). Every row below is therefore desk research from Quinbook's own documentation, plus unauthenticated calls that create nothing. Rows that need the service account say **Not run: credentials missing**. The scripts for every question are ready (see "Scripts").

Labels used below:
- **Documented**: stated in the public swagger (`/swagger/Public/swagger.json`, 84 paths), the docs portal pages (`/v1/doc/endpoint/page:*`) or the per-endpoint permission metadata (`GET /v1/doc/structure`, `requiredPermissions`).
- **Proven (unauthenticated)**: a live call to api3.quinbook.com without a token, status and x-request-id recorded.
- **Proven (authenticated)**: none yet.

Sources: public swagger (downloaded by the orchestrator), `https://api3.quinbook.com/docs` (SPA; content served from `GET /v1/doc/structure` and `GET /v1/doc/endpoint/page:{Introduction|Authentification|ErrorCodes|Changelog|graphql}/docs`). Context7 has no Quinbook library (searched "QuinBook API": no match), so it could not be used. The internal swagger (`/swagger/Internal/swagger.json`) needs Basic auth (401, `www-authenticate: Basic realm="Swagger Internal"`, x-request-id `96cc78d4a2524d4ebc5feee03e49b7ea`); not available to us.

### Environment oddity (tell Rik, ask Quinbook)
- `GET /v1/api/status` reports `configuration.environment: "DEV"`, `push_identifier: "WOIZZER-DEV"`, api_version `1.02.20261204.360`.
- The public swagger's only server entry says: `https://api3.quinbook.com` — "Beta - test system, do not use for live integrations".
- Yet the sibling repo's live orders, the portal at booking.sherlocked.nl and the August 2026 cross-sell proof all use api3 with real guest data. Per CLAUDE.md we treat api3 as **LIVE production**. Ask Quinbook which host is production and whether api3 really is a beta system.

---

## Live run 2026-12-06 (orchestrator, after Rik added the credentials)

Credentials present as env vars. Read-only calls plus one permission probe that cannot create data (POST without a body). **No test objects were created.** Raw logs in `scripts/phase0/out/` (gitignored).

| # | Question | What was tried | Result | Evidence | Conclusion |
|---|----------|----------------|--------|----------|------------|
| Q0 | Who are we? | `q0-auth-and-whoami.mjs` | Token works (expires in 1800 s, no refresh token). Identity: API-User "after-sales-beurs" (i_customer 7346047) in company 1905170 "Sherlocked International B.V.", the only company it can reach. Permission bitmask `perm` = 15584 in the first group, all other groups 0. | `POST /v1/auth/token` 200; `GET /v1/me?compact=true` 200, x-request-id `a4f7f6f56757424f8e10d7be91e3d3ca` | Client credentials work. Rights are minimal. |
| Q0 | Which list endpoints may it read? | Read-only probes | `GET /v1/coupons/discount` 200. 403 on `GET /v1/coupons/cash` (LIST-CASHCOUPONS), `GET /v1/stock/en`, `GET /v2/order`, `GET /v1/sales/invoices`, `GET /v1/slots/calendar/{date}`, `GET /v1/event/{id}/coupons`. `GET /v1/event` 200. | x-request-ids: cash `faa34a3bfef24c88889a2f89bcc83ffe`, discount `ff2eea542be146e2bf43a9452df48495`, stock `1d57eeb501a84b9a8c1bdd8e7b036e63`, order `0248393ac62044729f67f2ac41344fe4`, invoices `b0bc8bb3eaa34649a2a9614f5859f814` | The API-User can do discount coupons and read events, nothing more. |
| Q1b | What was the earlier 403? | `q1-create-cash-coupon.mjs --probe`: `POST /v1/coupons/cash` and `POST /v1/coupons/discount` without a body | **Proven: missing permission `ADD-CASHCOUPONS`.** Cash: 403 `{"code":"AUTH_INSUFFICIENT_PERMISSIONS","details":{"requiredPermissions":"ADD-CASHCOUPONS","missingPermissions":["ADD-CASHCOUPONS"]}}`, server Kestrel. Discount (control): 400 `ERR_1004 missing_body`, i.e. permission fine, nothing created. | cash x-request-id `7568664378f34115bf224e2b03ce459e`; discount `7c0df564e8284314823bdfd1b2e9f8a6`; list cash 403 `1c8f5d74c8a64176b2198de98c64b678` (missing `LIST-CASHCOUPONS`) | Not a wrong endpoint, coupon type or company. Fix: grant the API-User "Add Vouchers" (`ADD-CASHCOUPONS`) and "List Vouchers" (`LIST-CASHCOUPONS`). Q1 create waits for that. |
| Q1a | Create `TEST-VOUCHER-150` | Not attempted in the first run | Blocked by the missing permission above. Rik granted it the same evening; see "Q1 live run" below. | | |
| Q6 | Sherlock's Brain Fog in the same company? | `q6-companies-products.mjs` | **Proven: yes.** "Sherlock's Brain Fog" (iEvent 21097, own location) is in company 1905170 with The Vault (12770), The Architect (12943) and The Alchemist (14287), all at location "Beurs van Berlage". Other active events in the same company: Atlantis Protocol (18273), Time Crimes (21010), Parlay-1 (21022). | `GET /v1/event?onlyactive=true` 200, x-request-id `722d7bcc7b5d4600b4eea26959ca6b31` | One coupon can in principle cover the Beurs rooms and Sherlock's Brain Fog. Studio games (Time Crimes, Parlay-1) and Atlantis Protocol are in the same company, so the restriction to the Beurs rooms + Sherlock's Brain Fog must come from event attachment (Q1d), not from the company. |
| Q6 | Tax group for the voucher | Same call | All current ticket pools of the Beurs rooms and Sherlock's Brain Fog use tax group **13136**. Studio games use 13174, Atlantis Protocol 14214. The public listing shows `taxRate` 0 and `price` 0 for every pool, so the rate behind 13136 is not visible. | same | 13136 is very likely the 9% group (rooms and Sherlock's Brain Fog are all 9%); confirm in the Quinbook backend. Use it as `--taxgroup` for Q1. |

| Env | Is api3 really production despite "DEV" / "Beta - test system"? | Read the newest discount coupons (dates and counts only, no codes or customer data) | **Real, current data.** The company holds 6,873 discount coupons. The newest was created 2026-12-02 (four days before this check), others on 2026-12-01, 11-27, 11-24, 11-08, most tied to a customer. One coupon created 2026-10-23 was used 4 times for EUR 35.85 in total. Coupon ids are around 4.5 million, i.e. a shared multi-tenant database. Orders and the calendar could not be read (403), so the last booking date is not checked. | `GET /v1/coupons/discount?length=50&sortby=created_at&sortdir=desc` 200, x-request-id `56b2081fa7ac42058ead28aa298e8742` | api3 holds Sherlocked's live data, so it is production in practice; the "DEV" / "Beta" labels look like a configuration label, not a separate test system. Keep treating it as LIVE. Still worth one question to Quinbook. |

### Q1 live run (2026-12-06, after Rik granted `ADD-CASHCOUPONS` and `LIST-CASHCOUPONS`)

| # | Question | What was tried | Result | Evidence | Conclusion |
|---|----------|----------------|--------|----------|------------|
| Q1 | Permission now OK? | `q1 --probe` | `POST /v1/coupons/cash` without body: 400 `ERR_1004 missing_body` (was 403). `GET /v1/coupons/cash`: 200, 2,522 cash coupons in the company. | probe x-request-id `e36cc17d075b409997dba9142270c4d3`; list `61833e190c9f4d1280d0192726117b06` | Permission fixed. |
| Q1 | Which tax group do real vouchers use? | Same list (5 newest, no codes printed) | All five use `iTaxGroup` 13136 with `soldTaxRate` 9. They carry a sale price: e.g. credit 202.75 sold for 199, credit 159 sold for 159. `availableCount` 100, `validEvents` empty (not restricted to rooms). | same | 13136 is the 9% group (proven). Real vouchers today come from sales (orders), not bare API coupons, and are not restricted to rooms either. |
| Q1a | Create a EUR 150 value coupon by API | `q1 --execute --taxgroup 13136`: `discountAmount` 150, `availableCount` 1, `oncePerOrder` true, valid 30 days, no customer, no day/slot fields | **Proven: works.** HTTP 200, `iCoupon` 4571437, `type` cash, `iCustomer` null, `iValidCustomer` = the company (1905170), all slot fields null, `iTaxGroup` 13136, `soldPrice` null, `publicUrl` for a PDF, `fileStatus` pending. Read back by id (200), found by code (200), used count 0. | create x-request-id `a90160402da749e2993cbfb9e2bb8c3f`; by id `2a30617893bc4677a79bb3e8e5e4391c`; find `05d91cf75e1f4d388c70294225b7f00c` | **Gate passed**: a value voucher of a fixed amount, not tied to a customer, valid any day, can be created by API. A bare coupon has no sale price (`soldPrice` null), so Quinbook does not know it was sold at 85%. |
| Q1d | Restrict to the Beurs rooms + Sherlock's Brain Fog | `POST /v1/event/{id}/coupons {iCoupon}` for 12770, 12943, 14287, 21097 | **Not possible via the API.** 403 `"Forbidden : Access to internal API is forbidden for api users"` on all four (and on GET). | x-request-ids `a0cb9c332fd24cc7bd5495283d23da30`, `f9f78905684a4c71b40ca47429799552`, `cbd6cae04a1746679a1ced027b4aa1f7`, `af2e6cfb993d4e4aa0a4a513c0d11f74` | The event-coupon route is internal. Options: Quinbook opens it (or adds `validEvents` to the create DTO), restriction set by hand in the backend, or accept an unrestricted voucher (as all current vouchers are). Rik's call. |
| Q1d | Does the unrestricted coupon pass on other games? | Coupon tester `GET /v1/coupons/{id}/test?sku=` | Valid on The Vault weekdays (213768), The Alchemist weekdays (214746) **and Time Crimes (220810, Studio)**. | tester 200 x3 | As expected for an unrestricted coupon. Caveat: the tester's documented reason keys have no event check, so this does not prove how a restricted coupon would behave. |
| Q3 | Mail on creation? | Observed after create | No mail field, no customer, nothing sent. A PDF is generated asynchronously (`fileStatus` pending, `publicUrl` set). | create response | Confirms desk research: a bare API coupon is not mailed by Quinbook. |
| Cleanup | Remove the test coupon | `q1-cleanup --execute` | Disable 200, delete 200, then `GET /v1/coupons/4571437` 404 and find-by-code 404 `ERR_3009 "Coupon has been deleted"`. | disable `cf8dbe21d17b447883c7d3e4102712c8`; delete `28b29a38fed4442eb622a4df594642eb`; find `fc322b3e4ad0438dbf5c058b0c9ff88f` | Removed. |

**Test objects created in Quinbook (all removed):** cash coupon `TEST-VOUCHER-150`, iCoupon 4571437, created 2026-12-06 21:55, disabled and deleted the same minute. Never used. Event attachment failed, so nothing to detach.

### Campaigns, coupons and vouchers (2026-12-06, after Rik's backend screenshots)

Quinbook's backend menu "Promotions" has three things: Campaigns, Coupon overview, Voucher overview.

| Thing | What it is | API | Restriction to events |
|---|---|---|---|
| Voucher (Voucher overview) | Value voucher, `type: cash`. Holds credit, tracks use, sale price and VAT at sale. | `/v1/coupons/cash` (public). Create proven. | Not settable by API. 0 of the 100 newest real vouchers have a campaign or `validEvents`. |
| Coupon (Coupon overview) | Discount coupon, `type: discount`, % or amount. | `/v1/coupons/discount` (public), list with `campaignid` filter. | Only through a campaign. |
| Campaign | Container with rules: applies to events and products, weekdays, participants, payment methods, single use. Holds a pool of coupons ("Add coupons"). | `/v1/campaign*` exists (changelog 2026), but **403 "internal API is forbidden for api users"** for list, detail and coupons. | **Yes, and coupons inherit it**: a coupon of campaign 17157 ("10 % Aftersales | Alchemist codes") reads `validEvents: [The Alchemist]` and two SKUs. |

Evidence: `GET /v1/coupons/discount?campaignid=17157` 200 (total 250, x-request-id `20b364e6c4394008bafe87ab5e7d322e`), detail of one coupon shows the inherited restriction; `GET /v1/campaign`, `/v1/campaign/17157`, `/v1/campaign/17157/coupons` 403 (x-request-ids `01afd6b566364cd6a271126b41065ed1`, `d24c87ade7b44c558ccde2883394e0aa`, `68c8df92681c4c0eb6a76d52b213f47b`).

Possible route without Quinbook changes ("pool route", untested): Rik creates a campaign in the backend restricted to the Beurs rooms + Sherlock's Brain Fog with a pool of single-use coupons. Our page reads unused codes with `GET /v1/coupons/discount?campaignid=...`, sets the amount and a marker with `PUT /v1/coupons/{id}` (`discountAmount`, `description`), and mails the code. Open: whether a campaign allows a fixed EUR amount, whether the PUT is allowed and keeps the restriction, and the accounting effect: a discount coupon lowers the booking price (no remaining balance, no sale price in Quinbook), unlike a value voucher. Needs a `TEST-` campaign from Rik and the accountant's view.

### Quinbook setting: vouchers and a different tax rate (2026-12-06, Rik's screenshot)

Quinbook backend setting "Allow vouchers to be redeemed for experiences and items with a different tax rate" is **No** (the default). Quinbook's note: by default it blocks redeeming a voucher on experiences and items with a different tax rate than the voucher.

Meaning, with our voucher in tax group 13136 (9%):
- Anything at another rate cannot be paid with the voucher. Merch at 21% is blocked by this alone.
- Anything at 9% outside the Beurs rooms and Sherlock's Brain Fog is **not** blocked by it: the Dream Journal (9%), and the Studio games (group 13174) and Atlantis Protocol (group 14214) if their rate is also 9%.
- The rate behind a tax group is not visible through the API: `GET /v1/event/{id}` returns `taxRate: 0` for every ticket pool (x-request-ids `2936e3be700a4fba835f947b06d3e897` Vault, `39fd60892ded4f0b8cda803d6e3835e7` Time Crimes). Rik must look up the rate of groups 13174 and 14214 in the backend.
- Update 2026-12-06 (Rik, backend): the Quinbook item "Mary's Dream Journal" has tax tariff "products" at 21%. That is wrong: it is a book and must be 9% (Rik's decision, see DECISIONS.md); SumUp already sells it at 9%. Once fixed, a 9% voucher can be spent on it, which Rik accepts. (Earlier notes here read "Mary's" as Parlay and then as merch; both were misheard and are withdrawn.) Still unknown: the rate of group 13174 (Time Crimes, Parlay-1) and group 14214 (Atlantis Protocol).
- VAT: with this setting on No, a voucher can only be spent at its own rate, which is what a single-purpose voucher needs (VAT known at sale). Keep it on No.
- The coupon tester (`/v1/coupons/{id}/test`) said "valid" on Time Crimes, but its documented checks include no tax-rate check, so it does not settle this. A cart price check (`GET /v2/order/cart/{id}/calculate`, `couponErrors`) would; it needs the order permissions.

Permissions to grant the API-User "after-sales-beurs" for the rest of phase 0: `ADD-CASHCOUPONS`, `LIST-CASHCOUPONS` (Q1); `LIST-STOCK` (Q5); `ADD-BOOKINGS`, `EDIT-BOOKINGS`, `LIST-BOOKINGS` (Q2, Q4, only with Rik's OK).

## Results

| # | Question | What was tried | Result | Evidence | Conclusion |
|---|----------|----------------|--------|----------|------------|
| Q0 | Can we authenticate, as whom, in which company? | Token request with real credentials | **Not run: credentials missing.** Token endpoint itself works: dummy credentials `TEST-invalid-client` were rejected. | `POST /v1/auth/token` (JSON body, client_credentials) -> HTTP 400 `{"isSuccess":false,"statusCode":400,"data":null,"errors":["Invalid Credentials / Inactive user"]}`, x-request-id `3ddaa109c74e4ddcbb027bcb8141403d`. Note: not the OAuth `{error, error_description}` shape the ErrorCodes page documents. | Script `q0` will print token claims, `/v1/me` companies and permissions, and probe list endpoints once credentials exist. |
| Q1a | Can a EUR 150 value coupon be created by API? | Desk research | **Documented: yes.** `POST /v1/coupons/cash` (added 2026-07-09 per changelog). Body `CreateCashCouponRequest`: `discountAmount` (value, > 0), `iTaxgroup` or `iTax`, `description`, `alias` (main code is auto-generated, alias is an optional second code), `validFrom` (default yesterday), `validUntil` (default +3 years), `availableCount` (default 100), `oncePerOrder` (default false), `taxFree`, `iCustomer`, `iValidCustomer`, `validSlotDays/Start/End`. Response `CouponDto` (`iCoupon`, `code`, `availableAmount`, `validEvents`, `validStockKeepingUnits`, ...). No mail/send flag. **Live creation: Not run: credentials missing.** | swagger `POST /v1/coupons/cash`; `GET /v1/doc/structure` -> `requiredPermissions: ADD-CASHCOUPONS` (only that one). Unauthenticated `GET /v1/coupons/cash` -> 401, x-request-id `0ea1765965a44c7c877f6fc5a8351d59` (route exists). | Feasible on paper. Must set `iTaxgroup`: `GET /v1/coupons/find/{code}` documents error `409 COUPON_MISSING_TAXGROUP` for a cash coupon without tax group, so a coupon without one cannot be redeemed. The 9% tax group id is read from the rooms' ticket pools (`q6`). |
| Q1b | What was the earlier 403? | Desk research on permissions per endpoint | **Most likely: the API-User lacks `ADD-CASHCOUPONS`.** Discount coupons (`POST /v1/coupons/discount`, `POST /v1/coupons`) accept `ADD-CASHCOUPONS` **OR** `MANAGE-CAMPAIGNS`; cash coupons (`POST /v1/coupons/cash`) accept **only** `ADD-CASHCOUPONS`. An API-User with only `MANAGE-CAMPAIGNS` produces exactly what we saw: discount coupons work (proven Aug 2026), cash coupons are refused. The ErrorCodes page: "403 Forbidden: token valid but the caller lacks the required permission. Check the permissions of the API-User." **Not proven: credentials missing.** | `GET /v1/doc/structure` (x-request-id `3a06034fc3f54d44beff6b27ceea5939`): `POST /v1/Coupons/cash` -> `ADD-CASHCOUPONS`; `POST /v1/Coupons/discount` and `POST /v1/Coupons` -> `ADD-CASHCOUPONS OR MANAGE-CAMPAIGNS`. ErrorCodes page. | Ranked causes and the request that separates them: see "The 403" below. Likely fix: Quinbook admin (or support@quinbook.com) gives the API-User "Add Vouchers" (`ADD-CASHCOUPONS`) and "List Vouchers" (`LIST-CASHCOUPONS`). |
| Q1c | Not tied to one customer, valid any day? | Desk research | **Documented: yes.** Leave `iCustomer` and `iValidCustomer` empty ("company-wide when omitted"); leave `validSlotDays/Start/End` empty ("null = no restriction"). | swagger `CreateCashCouponRequest` field descriptions. | OK on paper. These fields cannot be changed after creation (`PUT /v1/coupons/{id}` docs), so get them right at create time. |
| Q1d | Usable only on the Beurs rooms and Sherlock's Brain Fog? | Desk research + unauthenticated route probes | **Partly documented, not proven.** The coupon model has `validEvents` and `validStockKeepingUnits` ("empty = all allowed"), but the cash-coupon create and update DTOs have **no** field for them. The changelog (2026-07-07) lists `GET/POST /v1/event/{iEvent}/coupons` and `DELETE /v1/event/{iEvent}/coupons/{iCoupon}` ("attach a coupon" to an event); these are **not** in the public swagger, body shape unknown. Live probe shows the route exists. | Unauthenticated: `GET /v1/event/1/coupons` -> 401 (x-request-id `dc523c670d73402f823bcf983206c504`), control `GET /v1/event/1/zzzz` -> 404 (`b9b10f862a76422bb1904dec0ca70967`), `GET /v1/event/1/coupons/2` -> 405 (`9cb861b4dd3c43d9905ade885115a849`, i.e. a DELETE route exists there). | Restriction to rooms is likely possible by attaching the coupon to each room event after creation (`q1 --attach-events`, experimental body `{iCoupon}`). Whether that also blocks merch/games is only answered by Q2. Ask Quinbook for the body of `POST /v1/event/{iEvent}/coupons`. |
| Q2 | Behaviour when redeemed; partly used; other rooms/merch | Desk research; script prepared | **Not run: needs Rik's OK** (a cart with a slot can hold a real slot; checkout creates a live booking). Documented: `availableAmount` = "remaining redeemable amount for value-coupons" (`-1` = not tracked, derive `discountAmount - usedAmount`); `availableCount` decreases per use (`-1` = unlimited); `oncePerOrder` blocks stacking the same coupon in one order. Coupon tester `GET /v1/coupons/{id}/test?sku=&slotstart=` is read-only, but its documented reason keys (`invalid_stocktype`, `invalid_thru`, slot keys, ...) contain no event/SKU-restriction key. Cart price preview without order: `GET /v2/order/cart/{id}/calculate` (`totalDiscount`, `couponErrors` per item). | swagger `CouponDto`, `GET /v1/coupons/{id}/test`, `CartCalculateItemDto.couponErrors`. | Quinbook tracks a remaining balance, so "EUR 200 on a EUR 159 booking" will either leave EUR 41 (if `availableCount` > 1) or forfeit it (count 1). That is a choice for Rik, not a Quinbook limit. Room/merch restriction still unproven. |
| Q3 | Does Quinbook mail an API-created code? | Desk research; script prepared | **Documented: no mail on creation** (no send/mail field on `POST /v1/coupons/cash`, nothing in docs). Other routes, all **Not run** (need Rik's OK and an internal address): (R1) sell the voucher as an order and let the order confirmation carry it, resend with `POST /v2/order/{iOrder}/resend-confirmation`; a stock item with `generateDocument=true` creates the voucher PDF on purchase. (R2) `POST /v1/coupons/export` with `exportType:"cashcoupon"` and `exportRecipient` other than `me`: "each coupon is mailed individually to its assigned contact"; dangerous with a loose filter (could mail real customers). (R3) `POST /v1/coupons/{id}/file` queues the voucher PDF; `CouponDto.publicUrl` is a signed PDF link we could mail ourselves. | swagger `POST /v1/coupons/cash`, `POST /v1/coupons/export` (`ExportCouponsRequest.exportRecipient`), `POST /v1/coupons/{id}/file`, `StockItemDto.generateDocument`, `POST /v2/order/{iorder}/resend-confirmation`. | A bare API coupon is not mailed by Quinbook. Quinbook mail is realistic only via R1 (order route, Q4) or R2 (export, coupon tied to the guest as contact). R3 needs our own mail (Resend). |
| Q4 | Sell the voucher as an order: credit 150, price 127.50, 9% VAT, SumUp payment | Desk research; script prepared | **Not run: needs Rik's OK** (live order + invoice). Documented building blocks all exist: stock items of `type: DIGITAL`, `digitalType: COUPON` ("vouchers bought via this item"), with **separate** `digitalValue` (credit) and `price` (paid), `taxrate`/`iTaxgroup` per item, `VARIABLE` type with `digitalMin/Max/Steps/FreeInput` for a free amount. Sold vouchers carry `soldPrice`, `soldPriceNet`, `soldTaxRate` ("value 160, sold for 140 -> 140"); manually created vouchers have these null. Order shows `issuedCoupons`. Payment: `POST /v2/order/{iOrder}/payments` with offline handler `pos_*` (e.g. `pos_card`) and `reference` (SumUp transaction code). Cart flow: `POST /v2/order/cart/items` -> `GET .../calculate` -> `POST .../checkout` (`silent`, `paymentHandler`, `internalInfo`, `Idempotency-Key` header). | swagger `StockItemDto`, `StockItemDigitalType` enum `[COUPON, ESPOTO, TABGAME, GAME, GENERIC, VARIABLE]`, SKU source enum includes `Coupons`, `CouponDto.soldPrice*`, `OrderV2ResponseDto.issuedCoupons`, `RecordPaymentRequestDto`, `CheckoutRequestDto`. | The order route is the one that matches "credit and price are two numbers" and "VAT at sale on the amount paid": Quinbook records what was paid. Open: whether a voucher item exists today (`q5` lists DIGITAL items), whether the free amount at 85% works, and how Quinbook books VAT at redemption (`usedSoldPriceNet` is documented as "the value that counts as revenue at redemption", so the accountant must check the reports). |
| Q5 | Items: stock, variants, locations; readable/writable by API? | Desk research + unauthenticated route probes | **Documented:** read via `GET /v1/stock/{language}` (`items` + `categories`). Stock: `totalStock`, `minStock`, `hasStock`. Variants: article groups (`iStockItemGroup`, `groupName`, `groupLabel`), each variant its own item with own price and stock. **Locations: no field.** **Write: no stock-write endpoint in the public swagger.** Changelog mentions more stock routes not in the public swagger: `GET /v1/stock/items/{id}`, `GET /v1/stock/movements`, `GET /v1/stock/skus`, categories create/sort, CSV export. **Live read: Not run: credentials missing.** | swagger `GET /v1/stock/{language}`, `StockItemDto`. Unauthenticated `GET /v1/stock/skus` -> 401 (`614661684a604f589cf531da43136a1c`), control `/v1/stock/skus/zzzz/zzzz` -> 404 (`bb38f80aff344ac8a8c8d82180e5b777`). | Stock and variants are readable; stock goes down through orders (`itemsCount`, movements), but there is no documented API to set stock or create items, and no locations. Item maintenance stays in the Quinbook backend. |
| Q6 | Sherlock's Brain Fog in the same company as the Beurs rooms? | Desk research; script prepared | **Not run: credentials missing.** Documented: coupons are company-scoped ("coupons from other companies are masked as COUPON_NOT_FOUND"). Tokens carry one active company (`company_id`); `GET /v1/me?compact=true` returns the active company plus a switchable list; `switch_company` grant (with refresh_token + company_id) switches. Events: `GET /v1/event` (filters `ieventlocation`, `onlyactive`), each with `locationName` and ticket pools (`iSku`, `taxRate`, `iTaxGroup`). | swagger `GET /v1/coupons/find/{code}`, `POST /v1/auth/token` (switch_company), `GET /v1/me` (`compact`), `GET /v1/event/{ievent}`. Unauthenticated `GET /v1/event` -> 401. | If Sherlock's Brain Fog sits in another company, one coupon cannot cover both. `q6` lists all events of the active company and the companies the API-User can switch to. |

### The 403 on creating a cash coupon

What Quinbook's docs say:
- `POST /v1/coupons/cash` requires `ADD-CASHCOUPONS` ("Add Vouchers"). `POST /v1/coupons/discount` and `POST /v1/coupons` accept `ADD-CASHCOUPONS` or `MANAGE-CAMPAIGNS` ("Manage Campaigns and Coupons"). Listing cash coupons needs `LIST-CASHCOUPONS`.
- ErrorCodes page: 403 = valid token, missing permission. The per-endpoint error tables for coupons say 401 `UNAUTHORIZED` for a missing permission instead, so the docs disagree on 401 vs 403. The probe below settles it.
- `POST /v1/coupons/cash` only exists since 2026-07-09. `POST /v1/coupons` (legacy) creates a coupon "with discount amount or percentage" and cannot create a cash voucher.

| Possible cause | How likely | Request that tells it apart (script) |
|---|---|---|
| API-User has `MANAGE-CAMPAIGNS` but not `ADD-CASHCOUPONS` | High: the only cause that fits "discount works, cash 403" exactly | `GET /v1/me` permissions (q0); `GET /v1/coupons/cash?length=1` (needs `LIST-CASHCOUPONS`, q0); `POST /v1/coupons/cash` **without a body** (q1 `--probe`): authorization runs before model binding, so 403/401 = no permission, 400 = permission fine. Creates nothing. |
| The connector acted as an employee (OAuth `authorization_code`) whose role lacks the permission, not as the API-User | Medium, unknown how the connector authenticated | JWT claims and `/v1/me` identity (q0): API-User vs named employee. |
| Wrong endpoint or wrong coupon type | Low for a 403: a missing route gives 404/405, the legacy `POST /v1/coupons` makes discount coupons | Path in the connector's log. If the attempt predates 2026-07-09, the cash endpoint did not exist yet. |
| Wrong company (token for another company) | Low: would create the coupon in the wrong company, not 403 | `company_id` in the token vs Sherlocked's `iCompany` in `/v1/me` (q0). |
| A module/feature not enabled for the company | Unknown: nothing about modules is documented | Only if `/v1/me` shows `ADD-CASHCOUPONS` and the probe still gets 403: send the x-request-id to support@quinbook.com. |
| 403 came from a proxy, not Quinbook | Possible in agent sandboxes | A Quinbook response has `server: Kestrel` and an `x-request-id`; a proxy refusal has neither. q1 logs both. |

### Test objects created

Desk research run: none. Live run 2026-12-06: one cash coupon `TEST-VOUCHER-150` (iCoupon 4571437), removed; see "Q1 live run". No cart, order, contact or mail was created. The desk research run made only unauthenticated GETs and one token request with dummy credentials (`TEST-invalid-client`), which was rejected.

### Blocked, and exactly what is needed from Rik

1. **Credentials**: put `QUINBOOK_CLIENT_ID` and `QUINBOOK_CLIENT_SECRET` of the existing service account in the environment's secrets (not in chat, not in a file in the repo).
2. **Permissions of the API-User** (Quinbook backend, or ask support@quinbook.com): "Add Vouchers" (`ADD-CASHCOUPONS`) and "List Vouchers" (`LIST-CASHCOUPONS`) for Q1; "List Activities" (`LIST-EVENTS`) and "List Items" (`LIST-STOCK`) for Q5/Q6; "Add Orders" / "Edit Orders" (`ADD-BOOKINGS`, `EDIT-BOOKINGS`) for Q2/Q4. Run q0 first: it shows what is already there.
3. **Q2 (OK needed)**: yes to a test booking; which room and a far-future quiet slot it may use; one room or game the voucher must NOT work on; one merch item. Plus: single-use voucher (rest forfeited) or keep the remaining balance (`availableCount`)?
4. **Q3 (OK needed)**: an internal Sherlocked email address, and an internal test contact in Quinbook. Never a guest.
5. **Q4 (OK needed)**: yes to one live order plus invoice (afterwards cancelled, which leaves a credit note), paired with the SumUp stream's EUR 1 test payment. And: does a voucher item (digital, type coupon, value 150, price 127.50, 9%) exist in Quinbook, or may one be created as `TEST-VOUCHER-ITEM` in the backend? The public API has no endpoint to create items.
6. **Ask Quinbook**: is api3 production (status says DEV, swagger says beta)? Body of `POST /v1/event/{iEvent}/coupons`? Does a voucher bought via a coupon item get mailed to the buyer? Can one voucher work across two companies (if Sherlock's Brain Fog is separate)?

### Conclusion per option, from Quinbook's point of view

All of this is documented, not proven, until credentials arrive.

- **A. Stay in the SumUp POS.** Quinbook cannot see a SumUp POS sale, so somebody still has to create the code in Quinbook by hand (today's pain) or a bridge has to listen to SumUp and call Quinbook, which is option D. Quinbook adds nothing to A by itself.
- **B. Quinbook as the till.** Quinbook has the pieces on paper: voucher items with separate value and price, VAT per item, POS visibility (`visibleOffline`), offline `pos_*` payments, voucher PDF on purchase, order confirmation mail. Orders record a creator (`iCreatedBy`, `createdBy`, `seller` on the v1 `OrderDto`; absent from the v2 order DTOs), so if each host logs in as their own Quinbook employee the order may show who sold it; to be confirmed in the walkthrough. Unknown: how many taps the backend needs (discovery step 4, a walkthrough, not an API question) and whether the voucher item exists.
- **C. Own host app on the SumUp Cloud API.** Needs either Q1 (bare cash coupon, plus our own mail and our own sales/VAT record) or Q4 (order with a voucher item: sale, VAT, payment and probably mail stay in Quinbook). Every endpoint exists in the docs; blocked on credentials and the `ADD-CASHCOUPONS` / booking permissions. Host attribution has to come from our own log or the order's `internalInfo`: with client_credentials every API order is created by the API-User (an OAuth App acting per employee would carry the host, but needs every host to log in).
- **D. SumUp payment plus one small page that issues the voucher.** Same Quinbook calls as C with less UI. The thinnest version is `POST /v1/coupons/cash` with `iTaxgroup` (and event attachment). The order route (Q4) is better for bookkeeping, because a bare coupon is a "manual" voucher in Quinbook: no sale price, no VAT at sale, valued at face value in the voucher inventory.

Quinbook-side gate: Q1 (create, after the permission is granted) and Q6 (same company). If both hold, C and D are open; B depends on the walkthrough.

### Scripts (`scripts/phase0/`, throwaway, plain Node >= 20, no dependencies)

Run from the repo root: `node --env-file=.env scripts/phase0/<script>.mjs`. In a cloud session add `NODE_USE_ENV_PROXY=1` (Node's fetch ignores `HTTPS_PROXY` otherwise). Logs with status and x-request-id go to `scripts/phase0/out/` (gitignored). Tokens are masked, never printed; writes need `--execute`.

| Script | Writes? | Status |
|--------|---------|--------|
| `q0-auth-and-whoami.mjs` | no | ready, safe |
| `q6-companies-products.mjs` | no | ready, safe |
| `q5-read-items-stock.mjs` | no | ready, safe |
| `q1-create-cash-coupon.mjs` | default read-only; `--probe` posts without a body (cannot create); `--execute --taxgroup <id>` creates one `TEST-VOUCHER-150` (EUR 150, count 1, expires in 30 days) and reads it back | ready, safe with TEST naming |
| `q1-cleanup.mjs` | `--execute`: detach events, disable, soft-delete; refuses coupons not named `TEST-` | ready |
| `q2-redeem-on-booking.mjs` | carts, optional booking | **NOT TO RUN without Rik's OK** (`--riks-ok --execute`) |
| `q3-mail-route.mjs` | PDF, export mail, resend | **NOT TO RUN without Rik's OK** |
| `q4-sell-voucher-order.mjs` | live order, invoice, payment | **NOT TO RUN without Rik's OK** |

Run order once credentials exist: q0, q6 (gives the 9% `iTaxGroup` and room event ids), q5, q1, q1 `--probe`, q1 `--execute --taxgroup <id> --attach-events <rooms> --test-skus <room sku>,<merch sku>`, q1-cleanup `--execute`. Then stop and report; Q2 to Q4 wait for Rik.

## Q5 live run: items, merch and stock (orchestrator, 2026-12-06)

Read-only. `GET /v1/stock/en` (x-request-ids `914fcdfc07144f298bb63242c74ef60a`, `5db25280a9de43da9edc868af8e3f496`): HTTP 200, 117 items (none deleted), 7 categories. Script `scripts/phase0/q5-read-items-stock.mjs`, output `scripts/phase0/out/q5-stock.json` (gitignored).

| Question | Result | Evidence | Conclusion |
|---|---|---|---|
| What is in Quinbook | 101 coupon items (vouchers and gift cards, incl. many "15%" room/player-count items at 85% of their value), 2 free-amount gift cards (`VARIABLE`), 14 generic items (fees, packages, Studio extras), 12 merch items | item list | Voucher items with separate value and price already exist; the 85% pattern is in use today |
| Merch structure | Flat: one item per colour/print (5 sweaters, 2 T-shirts, tote bag, 3 boxed games, Dream Journal). **No sizes anywhere.** Article-group fields (`iStockItemGroup`, `groupName`, `groupLabel`, `groupSort`) exist but are empty on all 117 items | `iStockItemGroup: null` on every item | Variants are supported by the data model but not used. Sizes are not tracked at all today |
| Merch stock | Sweater Black 60, Green 7, Red/Black 7, Blue -1, Red/Gold 0; T-shirt Black 31, White 15; tote 50; Emerald Flame 30, Medusa Report 32, Vandermist Dossier 27. `hasStock: true`, `minStock: 1` | `totalStock` | Plausible numbers, one store-wide count per item, no locations |
| Stock on vouchers | Negative numbers (e.g. Alchemist presale 2nd batch -468) | `totalStock` | Quinbook decrements stock on every sale even when no stock is kept; negative = units sold. Ignore stock for vouchers |
| Merch tax group | All merch items use tax group **14214**, as does the Atlantis Protocol event. `taxrate` is 0 on every item (the rate is not exposed) | `iTaxgroup` | 14214 is most likely the "products" 21% group Rik saw on the Dream Journal. If so, the setting "vouchers not on a different tax rate" already blocks merch with a 9% voucher, and Atlantis Protocol is at 21% (to confirm) |
| Dream Journal | Two items: 40290 (tax group 14214, in the shop categories, POS and web) and 40278 (tax group 13136, same name and price) | items 40278, 40290 | Fix item 40290 to 9% or retire it and keep 40278; Rik to choose in the backend |
| Images | Every merch item has small/medium/full image URLs | `imageMediumUrl` | A web app can show product photos straight from Quinbook |
| Create or change items by API | Not possible: the public spec has only `GET /v1/stock/{language}`. Category management and single-item routes from the changelog answer 403 for the API user (`/v1/stock/skus`, `/v1/stock/movements`, `/v1/stock/items/{id}`) | swagger, probes | Items, sizes and stock are maintained in the Quinbook backend; the app only reads them |

Consequence for option C: the app reads the item list from Quinbook and shows whatever is there, so a new item or size added in the backend appears in the app without a code change. For sizes, either use Quinbook article groups (one main product with S/M/L/XL sub-items, each its own stock), or a naming convention (`Sweater Black - Gold Embroidery | M`) that the app groups on. Article groups are cleaner if the backend lets staff create them; to be checked in the backend.

Update 2026-12-06: the API-User has all "Items & Games" permissions (List, Add, Edit, Delete, Add movements; Rik's screenshot). Re-probed: `/v1/stock/skus`, `/v1/stock/movements`, `/v1/stock/items/{id}` and `/v1/stock/items/{id}/movements` still answer 403 with `"Access to internal API is forbidden for api users"` (x-request-ids `1762a31c9ccf463d9ca9af813fe95f66`, `2282069d19634f629800e5b4e9cd6e4a`, `e4e25da71aee435b8121a8c9e84b0f01`, `9fcf78ab80724bc8ba8100a6ecf408c7`). So the permission is not what blocks; the routes are internal (same wall as the voucher event restriction). The public spec has no route to create or edit items or post stock movements, so "Add" currently only matters for staff in the backend. `GET /v1/stock/export` works (200, `b0fa3f7343cf425dbdc0bf14b52259dd`). Ask Quinbook to open item create/edit and stock movements to API users.

Update 2026-12-06 (Rik, backend screenshot of "Sweater Black - Gold Embroidery - Front", SKU 178227): tax group **14214 is named "Products"** (Rik saw "Products" at 21% earlier). The item edit screen has no article-group/variant field: fields are type (fixed after creation), name, tax group, gross price, min/max order quantity, default customer, track stock, minimum stock ("minimum stock required for sale when inventory tracking is on"), requires shipping, visible online/offline. Still to check: whether "Add item" offers a group type. If not, sizes go in as one item per size with a naming convention the app groups on.

## Quinbook help text on items, stock and vouchers (pasted by Rik, 2026-12-06)

Documented (Quinbook help), not tested. What it settles for option C:

| Topic | Help text says | Meaning for us |
|---|---|---|
| Variants | Item fields: name, gross price, tax group, availability. No variants or article groups mentioned | Sizes: one item per size with a naming convention the app groups on (`Name \| M`) |
| Categories | Items > Categories; sorting carries to the TicketShop; TicketShop settings choose which categories a shop shows ("a shop just for Vouchers and another for Merchandise") | A separate "Beurs" shop is a settings change, no build. Also the app's filter: show only items in that category |
| Stock | With stock management on, stock is updated with every sale. Fill stock via "Stock movements" (backend). Below minimum: email. Stock 0: item disappears from the TicketShop | Selling through a Quinbook order keeps stock right without our own count. Restocking stays a backend task (no API) |
| Voucher VAT | Voucher with a tax group: VAT at sale; at redemption the voucher is deducted from the net total and VAT is only calculated on the remainder. Tax-free voucher: no VAT at sale, VAT at redemption. Vouchers are always taxed; campaign coupons never (discount only) | Matches the single-purpose treatment we need (VAT at sale, not again at redemption): use a voucher item with tax group 13136. Campaign coupons are not suited for a sold value voucher. Accountant to confirm |
| Sell a voucher in the backend | New booking, add the voucher item, customer info, "On-site payment", then "Pay now" with a payment method. With prepayment the PDF is delivered automatically once paid | This is the flow Q4 must reproduce by API (cart, checkout, `POST /v2/order/{id}/payments`). To test: is the PDF also mailed after an on-site payment |
| Manual voucher | Promotions > Voucher overview; no revenue in Quinbook | Only for goodwill/raffles, not for sales at the Beurs |
| CSV import | Settings > Other > Coupon import, type Voucher or Campaign coupons, with tax group | Not needed now; a fallback for bulk vouchers |

## Orders read (orchestrator, 2026-12-06, read-only, `LIST-BOOKINGS`)

| Question | Result | Evidence |
|---|---|---|
| VAT on Beurs rooms and Sherlock's Brain Fog orders | 9% on every line | `GET /v2/order?ievent=12770` / `21097` and `GET /v2/order/{id}`, x-request-ids `7960a840983b4f4c94a460c4bb3f4db9`, `f81534b9ec7b402fb83a4e90c8c8f23b` |
| VAT on Atlantis Protocol | 21% (orders Nov 2025) | `GET /v2/order?ievent=18273`, `d726eb3c128941f6ae61a49a935f4953` |
| Studio (group 13174) and merch in Quinbook orders | None found: no Time Crimes, Parlay-1, Studio extras or merch lines in the latest 6,000 orders (2025-11-17 to 2026-12-06). The `isku` filter returns 0 even for the sweater with 7 historic orders | list scan, `dbd38f491e8b4018b909125dfb4c6f83` |

Conclusion: merch is sold through SumUp today, not through Quinbook orders, so a merch sale as a Quinbook order is new and must be proven in the POC (stock decrement included). The rate of group 13174 stays unknown; parked at Rik's request.

Update 2026-12-06: at Rik's request tried to set up the POC in Quinbook by API. `POST /v1/stock/categories` with `{"name":"TEST-Beurs app"}` answered 403 "Access to internal API is forbidden for api users" (x-request-id `dba710ee25d54177833cdf83fb2dc902`); nothing was created. The public spec has no route to create items or change TicketShop settings. These three POC steps (category, TEST-VOUCHER item, second shop) must be done in the backend.

Update 2026-12-06 (Rik, backend screenshots): the voucher item "€100 Voucher" (SKU 74813) is Type Digital, Digital type Voucher, with separate "Voucher value" and "Gross price" fields, "Validity (months)" (60), an "Expires at the end of the year" switch, optional "Valid from" / "Redeemable for dates from", and tax group **"In Person Players"** (the 9% group the vouchers use, 13136). So an item "credit 150, price 127.50" is a backend setting, no workaround. The separate "Create voucher" dialog (Promotions > Voucher overview) issues a manual voucher without a sale (no revenue); not what the app should use. A test contact "Newground TEST (Rik Heijmen)" exists.

## Q4 live run: voucher sold as a Quinbook order (orchestrator, 2026-12-06, Rik's OK)

Item `TEST-VOUCHER` (Rik created it in the backend): SKU 238525, stock item 51271, DIGITAL / COUPON, value 1.00, price 0.85, tax group 13136 ("In Person Players"), offline only, validity 36 months. Customer: Rik's test contact 6736797 ("Newground TEST"). No real money moved: the card payment was recorded with reference `TEST-PHASE0-NO-SUMUP`.

| Step | Call | Result | Evidence |
|---|---|---|---|
| Add to cart | `POST /v2/order/cart/items {iSku:238525, quantity:1}` | 200, cart 24145 | `1a870d88f7864b06a9385aa41d40ff8f` |
| Calculate | `GET /v2/order/cart/24145/calculate` | total 0.85, taxRate 9, tax 0.07 | `00fd0e7d129d45a0b9f7b4173a9b84e6` |
| Checkout | `POST /v2/order/cart/24145/checkout {customer:{iCustomer}, paymentHandler:"onsite", internalInfo, silent:false}` | 200, order 11889196 (number 01905170.00027522) | `296e80d59e8b49e5898c7cbafcd791f4` |
| Record payment | `POST /v2/order/11889196/payments {amount:0.85, paymentHandler:"pos_card", reference}` | 200, payment 16274197 SUCCESS, order completed | `1445575c3df74f348dd2948a89d9573e` |
| Read order | `GET /v2/order/11889196` | statuses CREATED > BUNDLED > PAYPENDING > PAYCOMPLETED > COMPLETED; net 0.78, tax 0.07 | `57cd4454c74a42d997c2e00b76c07d08`, `68f0dea4fd8d4ef7b93d4b0810a2caea` |
| Voucher issued | `issuedCoupons` on the order (appears a few seconds after payment) | iCoupon 4571449, value 1.00, valid 3 years, linked to order item and customer | same |
| Sale price and VAT on the voucher | `GET /v1/coupons/cash` | `discountAmount` 1.00, `soldPrice` 0.85, `soldPriceNet` 0.78, `soldTaxRate` 9, tax group 13136 | `c60c11c3fc3242c8a379d956e8f2fd77` |

Conclusion: **proven.** The order route sells a voucher with credit and price as two numbers, VAT 9% on the amount paid, the voucher issued automatically and tied to order and customer, and the card payment recorded with an external reference (where the SumUp transaction code goes). This is the core of option C on the Quinbook side.

Still open: whether the confirmation mail with the voucher reached the test contact (Rik checks); whether a `pos_sumup`-style handler exists (we used `pos_card`); cleanup (cancel order 11889196 with refund, check the voucher is disabled; leaves a credit note).

Update 2026-12-06 (Rik): the confirmation mail arrived at the test contact. **Mail route proven** for a voucher sold by API with `silent:false`: generic booking confirmation ("Thanks for your booking!", order number 11889196) listing Voucher TEST-VOUCHER, quantity 1, price 0.85, code; plus a voucher PDF with code, dates (sold, valid until), item name and QR code. Problem: **the value (EUR 1.00) appears nowhere**, only the price paid. For an 85% voucher the guest would see "Price 127.50" and not the 150 credit. Fix candidates (backend, not checked): enable the "Discount" variable in the item's Coupon template (Default template: background image plus positioned variables, as on the "€100 Voucher" item), and adjust the confirmation mail text under Settings > Templates.

Q4 cleanup (2026-12-06, Rik's OK):
- `POST /v2/order/11889196/payments/16274197/refund` 200 (`7d619fb1d53f40b58300ec578fd5622f`): Quinbook does not change the order in place but creates a successor order **11889202** (old one marked CHANGED/cancelled) holding the payment +0.85 and the refund -0.85, net paid 0. Lesson for the app: after a refund, follow the successor order.
- `POST /v2/order/11889196/cancel` then answers 409 `V2_ORDER_CHANGED` with `successorOrder` (`005a68a9b71d49b1b87f73d18dbaefa9`).
- `POST /v2/order/11889202/cancel {reason}` 200, refundMethod none (`a32862feafa7494486b78b60c3e809e8`); statuses end in CHANGED > CANCELD.
- Voucher 4571449: gone from the cash list; coupon tester answers `invalid_deleted` (`b4a41d733cf74db3a04989f521fb5558`). Cancelling the order removes the voucher.
- Left in place on purpose: item `TEST-VOUCHER` (SKU 238525, backend, offline only) for later tests; delete in the backend when phase 0 ends. Bookkeeping keeps orders 11889196/11889202 with invoice and credit note.

Update 2026-12-06: merch sale as a Quinbook order with automatic stock decrement is not tested separately. Rik confirms from practice that Quinbook lowers stock on every sale (also in the help text; the sweater item shows 7 sold). The API route is the same as the proven voucher order (Q4), so a separate TEST-MERCH run is skipped.

## Quinbook's answer on voucher restriction (Leon, Quinbook team, received 2026-12-07)

- Restricting a voucher to specific activities is **not possible**, neither by API nor in the backoffice. `POST /v1/coupons/cash` has no field for it and restrictions cannot be added afterwards.
- `POST /v1/event/{id}/coupons` is internal (403 expected) and meant for discount codes, not vouchers.
- No activity-level setting refuses vouchers.
- Rik's request to add `validEvents` to `POST /v1/coupons/cash` is passed to their team; no date.

What still limits a voucher today: the setting "vouchers not on a different tax rate" (No) keeps 9% vouchers off everything at 21% (merch, Atlantis Protocol). Remaining gap: anything else at 9%. Known: the Studio games (Time Crimes, Parlay-1, tax group 13174, rate unknown), room extras in group 13136 (admin fee, extra player, celebration package; arguably fine), other voucher items in 13136, and Mary's Dream Journal once fixed to 9% (Rik accepts).

Fallback route if the gap is not acceptable: sell a plain item (not a voucher) for the price at 9%, then create a fixed-amount discount code in a dedicated campaign restricted to the Beurs rooms and Sherlock's Brain Fog (`POST /v1/coupons/discount?campaignid=`; coupons inherit the campaign's events, proven). Costs: Rik creates the campaign in the backend (campaign create is internal); the code is not in Quinbook's voucher inventory; Quinbook does not mail it automatically (own mail or the coupon PDF route); accountant must confirm the VAT (VAT at sale on the item, later VAT on the discounted booking).

## Quinbook's answer on the SumUp payment option (Leon, Quinbook team, received 2026-12-07)

- The SumUp tile under Add payment **only records** a payment (method SumUp, amount, reference typed by staff). Nothing is sent to a reader and the SumUp transaction number is not taken over automatically.
- The card terminal tile is "Other POS". Both are bookkeeping labels; the account has SumUp and Other POS switched on.
- API: `POST /v2/order/{id}/payments` with `paymentHandler: "sumup"` and the SumUp transaction code in `reference`. Partial amounts work; refunds via the refund endpoint. A refund moves the booking to a new order id, returned in the refund response (matches our Q4 cleanup).
- Accepted handlers on that endpoint: `cash`, `transfer`, `sumup`, `izettle`, `payleven` and `pos_*`. `onsite` is **not** accepted (`V2_PAYMENT_HANDLER_NOT_ALLOWED`). Our `pos_card` works but has no label or filter in the backoffice; use `sumup` so app payments show up with the ones staff record.

Consequence for option C: Quinbook does not start the payment on the Solo, so the Cloud API part stays ours (as planned). After a successful Solo payment the app books the order and records the payment with `paymentHandler: "sumup"` and the SumUp transaction code as `reference`.

## manualAdjustment on a voucher cart line (2026-12-08, cart only)

| Question | What was tried | Result | Evidence | Conclusion |
|---|---|---|---|---|
| Can the app set the price of a voucher line (85%)? | `POST /v2/order/cart/items {iSku:238525, quantity:1, manualAdjustment:X, manualAdjustmentNotice:"TEST-85pct"}` then `GET calculate`, carts deleted afterwards. X = -0.15 and X = 0.85 | X=-0.15: line total -0.15 (negative). X=0.85: line total 0.85, VAT 9% = 0.07 on 0.85 | x-request-ids 3c03b47e26a64d829b2c6519c3d669a8, 53d6137b6d1543ce8fd6cb2a51385fb9; out/manual-adjustment-cart-test.jsonl | `manualAdjustment` is the new absolute line price, not a delta. VAT follows the adjusted price. The voucher value still comes from the item (`digitalValue`). |
| Is there a free-amount voucher item to test the value side? | Scanned all 102 items in `/v1/stock/en` for `digitalFreeInput`/`digitalMin` | None set on any item | tool output | Variable value not testable yet: needs a TEST free-input voucher item created by Rik in the backend. |

## Phase 1: room prices, guests per slot, catalogue sync (Quinbook stream, 2026-12-08, read-only)

Only GET calls; no carts, orders, coupons or other data created. Endpoints checked first in Quinbook's own API description (`GET /v1/doc/structure`, generated 2026-12-08T12:40Z, 94 endpoints). Script: `scripts/phase1/q-rooms-guests-catalogue.mjs` (reuses `scripts/phase0/lib.mjs`; prints field names and counts only). Raw logs in `scripts/phase0/out/p1-*.jsonl` (gitignored). No personal data in this section.

### 1. Room prices

| Question | What was tried | Result | Evidence | Conclusion |
|---|---|---|---|---|
| Does the event read give room prices? | `GET /v1/event/{iEvent}` for 12770, 12943, 14287, 21097 | Ticket pools listed (name, `iSku`, `minOrder`/`maxOrder`), but `price` 0 and `prices`/`quantityPrices`/`priceMatrix` null on every pool | x-request-ids `9ded90cf817c4a1782d6eb6b72b38db4`, `ed09be3d2635443c86cd14fbdebef265`, `fafed565c1ab440a95a48725ce135e65`, `91682ab5d31a4483a2ff7a3524c2134e` | The event read is not enough |
| Can we read the real price per room and player count? | `GET /v1/Event/{iEvent}/ticketpools/{iTicketpool}/prices` (documented, perm `LIST-EVENTS`) for the current pools | **Yes.** One price row per player count, `type: "total"` (price for the whole booking), with `minOrder = maxOrder = players`, `validFrom`/`validThru`, `disabledAt` null for live rows. Same rows also in `prices` of `GET /v1/Event/{iEvent}/ticketpools/{iTicketpool}` | see table below | Real booking prices are readable by API; no stand-in needed |
| Weekday vs weekend? | Pool names, plus `GET /v1/Slots/event/{iEvent}/{date}` for Tue 2026-12-08, Sat 2026-12-12, Fri 2026-12-25 | Each room has two live pools: "Weekdays" and "Weekends / Holidays". Each slot carries `iTicketPool`: Tue and Fri 25 Dec use the Weekdays pool, Sat uses the weekend pool | slots x-request-ids `8bb5c3b955ee4396b8b8f19344fa7b91` (Vault Tue), `385c30208a4b42b4ade97f7d25b380ca` (Vault Sat), `44f3bc1134d34b89a300faa592cae1db` (Vault 25 Dec) | Take the price from the slot's `iTicketPool`, never from the weekday in code. Note: 25 December is on the **Weekdays** tariff for Vault and Architect (Alchemist is blocked that day), so "Holidays" is not applied automatically; check in the backend if that is intended |
| Sherlock's Brain Fog | Same calls on event 21097 | One pool "Launch discount" (sku 221980), no weekday/weekend split. Slot-based (`type: SLOTS`, 6 seats); no slots today (Tuesday), 5 on 2026-12-09 | prices `b6dbb908b142422bb781e42d06402404`, slots `669b5f2898f2431f92f69105f347cace` | Readable like the rooms; one tariff for all days |
| Old pools | Same | Many pools named `OLD - ...` are still `deleted: false`, `visibleOnline: true` | event reads above | The app should only use the pool a slot points to (or filter out `OLD`) |

Current prices (EUR per booking, from the prices endpoint on 2026-12-08):

| Room (event) | Pool (sku) | 2p | 3p | 4p | 5p | 6p | 7p |
|---|---|---|---|---|---|---|---|
| The Vault (12770) | Weekdays 67143 (213768) | - | - | 199 | 209 | 219 | 239 |
| The Vault | Weekends / Holidays 67146 (213771) | - | - | 209 | 219 | 229 | 249 |
| The Architect (12943) | Weekdays 67371 (214764) | 149 | 149 | 159 | 169 | 179 | - |
| The Architect | Weekends / Holidays 67374 (214767) | 159 | 159 | 169 | 179 | 189 | - |
| The Alchemist (14287) | Weekdays 67365 (214746) | 219 | 219 | 229 | 239 | 249 | - |
| The Alchemist | Weekends / Holidays 67368 (214749) | 239 | 239 | 239 | 249 | 259 | - |
| Sherlock's Brain Fog (21097) | Launch discount 69901 (221980) | 90 | 120 | 140 | 150 | 165 | - |

x-request-ids (prices): Vault `38ed2cb6521947818e74b4877d7d3d9b` / `031a6e9b1971441d9792c9427ae89eba`, Architect `19fc1c51e58845aea97fc3f53660207d` / `150b35c3f001487190b615d72b37bd07`, Alchemist `e4b8d0168c1642cda81c2b752209a366` / `713b7832f5b44721925ef579bfbaf894`, Sherlock's Brain Fog `b6dbb908b142422bb781e42d06402404`.

Stand-in (room voucher items in `GET /v1/stock/en`), documented for completeness: items named `<Room> | N players | All Days` (value = price = the **weekend** price, e.g. Vault 4p 209, Architect 2p 159, Alchemist 3p 239) and `15% <Room> | N players | Weekdays` (value = the **weekday** price, price = 85%). They match the pool prices today, but they are a copy that can drift, there are many duplicates and older `<BR>... special price` variants, and **Sherlock's Brain Fog has none** (only "Sherlock's Brain Fog Presale Deal", value 150, price 100). Not needed now that the pool prices are readable.

Caveats: (1) the slot can carry its own price adjustment (`POST /v1/Slots/priceadjustment` exists); none seen on the slots read, but the price a guest actually paid is in the order (`items[].unitPrice`, `totalPrice`, `discount`), which can differ from the list price (vouchers, fees: e.g. a 7p Vault order of 242.75 against a list price of 239). (2) `taxRate` is 0 on every pool in the API (known, see Q6).

### 2. Guests per slot

Window: slots overlapping -90..+60 min around 2026-12-08 13:46 Europe/Amsterdam.

| Question | What was tried | Result | Evidence | Conclusion |
|---|---|---|---|---|
| Which slots ran or will run per room? | `GET /v1/Slots/event/{iEvent}/{yyyy-MM-dd}` (perm `LIST-BOOKINGS`) | Vault 12:00-13:00 booked, 14:00-15:00 booked; Architect 12:00 and 14:00 open (`type: mask`, not booked); Alchemist 12:00-13:30 booked, 14:00-15:30 booked; Sherlock's Brain Fog no slots today. `type` = `booking` (booked), `mask` (open recurring slot), `block`, `additional` | x-request-ids `6d0631cfb3b543e7a89553d5fbac9898`, `e18ad1a4128141e18a59b4e8f0fd6fd6`, `45cfa7ea2a86476e85a8d5ae8221972e`, `26bbc1623c7445c59534d3eeba35ff31` | Per-room slot list for "now" is readable. `start`/`end` are local Amsterdam wall-clock without zone; `startUtc`/`endUtc` (documented as UTC) came back **null**, so the app must apply Europe/Amsterdam itself |
| Does the slot read carry the booking? | Same response | No: on booked slots `iOrder`, `iCustomer`, `order`, `bookCount` are null | same | Need a second call for the order |
| Company calendar | `GET /v1/Slots/calendar/{dd-MM-yyyy}?timezone=Europe/Amsterdam` | 48 slots, 6 events. Booked slots carry `order` with `iOrder`/`iCustomer` and `customer` with name fields, but **no email** (fields: `id`, `iCustomer`, `firstName`, `lastName`, `language`, `orderCount`, `companyName`, `internalInfo`). Sherlock's Brain Fog is absent on days without slots | `280998df2abf4f5891c6cbb0ba7b40e7` | One call gives every room's slots plus the order id for "now". Good for the host's slot picker |
| Order behind each slot | `GET /v2/order?iEvent={id}&dateField=serviceAt&dateFrom=today&dateTo=today` (documented filter) | One order per booked slot, `serviceAt` = slot start. List items already include `customer` with `emailAddress` (14 of 14 orders today) and `orderItems` (`iSku`, `skuName`, `quantity`, `unitPrice`, `totalPrice`, `iEvent`, `eventName`). One order can cover two rooms at the same time (Vault + Alchemist 16:00) | x-request-ids `dfcbd83715c3490696fef25f71746a13` (Vault), `3f62cc29cf0f473ba8c4de2616fd17c9` (Architect), `4d88208620d442d1848fbb5719272409` (Alchemist), `a2c13572a8c54e9dba08214256d5a234` (Sherlock's Brain Fog, 0 today; 31 in the next 30 days, `080e81aaef30419a95bbd4efccf9a4d5`) | Join slot to order on `items[].iEventSlot` (present on order items) or on `serviceAt` + `iEvent` |
| Contact data: booker only, or players too? | `GET /v2/order/{iOrder}` for the 4 booked slots in the window and 6 others today | **Booker only.** `customer` fields: `iCustomer`, `emailAddress`, `firstName`, `lastName`, `phone1`, `country`, `language` (sometimes `gender`, `companyName`, address). `tickets`: one per player (7, 7, 4, 4 in the window) but each has only `iTicket`; **no `attendees`** on any ticket (documented `AttendeeDto` has name/email fields, but it is empty). Order item `attributes` keys: `language`, `i_eventslot`, `i_upselling`, `digital_value` (no player data) | window: `ba6c57ffe30e4cf19622f7c438eabb64`, `f2cfa4499d35456f86039f8bb5e67786`, `9c43bff012454139b5e04807d93cd7ac`, `7e6733903d7f498ab1e0e332121e108f`; others e.g. `a5bd8a5b1a1e4551af8066f0a916ff59`, `ef23d598b8834bd1b1902adc31324254` | The app can prefill the **booker's** email for a slot. Other players are not in Quinbook; the host types their email when the buyer is not the booker |

Privacy note for the app: these reads return full booker name, email and phone. Show the host at most the booker's first name and a masked email (e.g. `j***@g***.com`) to pick from, keep the full address server-side, and never log it.

### 3. Catalogue sync

| Question | What was tried | Result | Evidence | Conclusion |
|---|---|---|---|---|
| What does one `GET /v1/stock/en` give? | Read (perm `LIST-STOCK OR ADD-BOOKINGS OR EDIT-BOOKINGS`) | HTTP 200, 118 items, 11 categories in one response. Per item: `iSku`, `iStockItem`, `name`, `type`/`digitalType`, `price` (gross), `digitalValue` (voucher credit), `totalStock`, `minStock`, `hasStock`, `visibleOnline`, `visibleOffline`, `imageSmallUrl`/`imageMediumUrl`/`imageFullUrl` (all 118 filled), `iTaxgroup`, `sort`, `categoryIds` + `categorySorts`, `deletedAt`, `minOrder`/`maxOrder`. Per category: `iStockCategory`, `name`, `sort`, `visibleOnline`/`visibleOffline`, image URLs | `a918f94ec7ea4e7f943c82ea7d8615b4`, `b94806430bd747c9bf860a0280840d56` | Enough for a daily (or on-open) sync: categories, price, credit, stock, images, visibility in one call |
| What it does not give | Same | `taxrate` 0 on all items (rate behind `iTaxgroup` not exposed); `iStockCategory`, `categoryName`, `orderCount`, `itemsCount` empty on every item; category `StockItems` null; no article groups (`iStockItemGroup` empty); no change timestamp (only `createdAt`) | same | Use `categoryIds`, not `iStockCategory`. Sync = full replace, no delta. Map `iTaxgroup` to a rate in config (13136 = 9%, 14214 = 21%) |
| Are Rik's new categories there? | Same read | Four new categories created today 12:43-12:44: **Aftersale Vouchers** (5539), **Aftersale Clothing** (5542), **Aftersale Home** (5545), **Aftersale Specials** (5548), all visible online and offline, **0 items each**. **No "Test" category** yet | `b94806430bd747c9bf860a0280840d56` | Names differ from the brief ("Aftersale " prefix); the app should key on the ids, not the names |
| Is `categoryIds` filled once items are assigned? | Count items per category via `categoryIds` | Yes for existing categories: 45 items carry `categoryIds` (e.g. `"2771,4599"`; "Aftersale \| Giftcards \| Shop" 26 items, "General Gift Card" 19, room categories 3-5). An item can sit in several categories | same | Mechanism proven on existing categories. For the new ones: re-run section 3 of the script after Rik assigns items; expected to fill the same way, not yet observed |
| Visibility | Same | `visibleOffline` true on 109 items, `visibleOnline` on 70 | same | App filter: in one of the Aftersale category ids, `visibleOffline` true, `deletedAt` null |
| `TEST-VOUCHER` | Same | sku 238525 now reads value 1.00, **price 1.00** (was 0.85 on 2026-12-06), no category | same | Rik changed it in the backend, or the earlier read differed; check before using it in a test |

### Open questions for Rik (phase 1 Quinbook)

1. 25 December reads the Weekdays tariff for The Vault and The Architect. Intended, or should holidays use "Weekends / Holidays"?
2. Sherlock's Brain Fog has one tariff ("Launch discount") and no voucher items per player count. Fine for the app (it reads pool prices), but the name suggests a temporary price: is a regular tariff coming?
3. Players other than the booker are not in Quinbook (no attendees). OK that the host types the email when the buyer is not the booker?
4. Assign items to the four Aftersale categories (and create "Test" if still wanted) so the `categoryIds` check can be closed. Keep "Aftersale | Giftcards | Shop" (4599) or retire it?
5. `TEST-VOUCHER` now reads price 1.00 instead of 0.85; did you change it?

## Add players to an existing booking (Quinbook stream, 2026-12-08, docs + one cart test)

Question from the orchestrator: the host picks today's booking, the app charges the price difference for N+k players, and after the SumUp payment the booking shows N+k players with the payment attached. Checked in Quinbook's API description (`GET /v1/doc/structure`) first. Only reads plus one cart that was deleted; no order touched, no mail sent.

| # | Question | What was tried | Result | Evidence | Conclusion |
|---|---|---|---|---|---|
| 1 | List today's bookings with room, start, players, booker email | `GET /v2/order?iEvent={id}&dateField=serviceAt&dateFrom=today&dateTo=today` (see phase 1 section 2); docs: `search` param = "customer name, order number, invoice index, email", min 2 chars | **Works.** List items carry `serviceAt` (slot start), `customer.emailAddress`, `orderItems[]` with `iSku`, `skuName` (Weekdays / Weekends / Holidays), `quantity` (= players), `eventName`, `totalPrice`. `GET /v2/order/{id}` adds `items[].iEventSlot`, `slotStart`/`slotEnd`, `payments`. One order can hold two rooms | x-request-ids `dfcbd83715c3490696fef25f71746a13`, `4d88208620d442d1848fbb5719272409`, `a5bd8a5b1a1e4551af8066f0a916ff59` | "Just played / starting soon" = filter on `serviceAt` around now (Europe/Amsterdam); "search by email" = `search=` on the same endpoint (documented, not yet run with an email) |
| 2a | Can an API user change the player count? | Docs | **Documented route:** `POST /v2/order/{iOrder}/to-cart` (perm `EDIT-BOOKINGS`) copies the order into a new cart with `iOrderSource`; `PATCH /v2/order/cart/{id}/items/{itemId} {quantity}` (perm `ADD-BOOKINGS`); `POST /v2/order/cart/{id}/checkout {iOrder, silent}` "updates (adopts) this existing order": unchanged items = patch in place, changed items = **a new order is created and the old one adopted** (receipts, tasks, pictures, survey carried over) | doc structure 2026-12-08 | The API user has both permissions (Q4 used them). Expect a **new order id** after the change, like the refund successor in Q4 |
| 2b | Does Quinbook recalculate the price itself? | Cart only: `POST /v2/order/cart/items {iSku:214764 (Architect Weekdays), quantity:4, iEvent:12943, iEventSlot:22661701, slotStart:"2027-02-16T10:00:00", slotEnd:"2027-02-16T11:00:00"}`, `GET calculate`, `PATCH .../items/44011 {quantity:6}`, `GET calculate`, then `DELETE` cart 24364 | **Yes.** 4 players: `totalPrice` 159 (VAT 9%, 13.13). 6 players: `totalPrice` 179 (14.78). Matches the pool price table (4p 159, 6p 179), so the difference is 20.00 without the app doing price logic | add `6c97d702d9ab4180941d9cefde368b06`, calc 4p `10b69575fd674d28805eba2a6665c982`, patch `39a9f5fbd8a14758b97a95923dfd202b`, calc 6p `576bdf7358694d9ba442cc5094e62317`, delete `e8cb6a3f67e74a8ab2e936c0af7c3d5a`, read-back 404 `ERR_3003` `b9cf995cad5e4b049c9438e3c3502d15` | The app should not compute the difference from the price table itself: let Quinbook calculate the new total and charge `new total - totalPayed` |
| 2c | Not yet proven | - | `to-cart` on a real order and `checkout` with `iOrder` were **not run**: they change a live booking and can reissue the invoice. Unknown: whether old payments move to the new order (so `totalPayed` is right), whether `silent:true` suppresses the change mail, whether the slot stays held during the edit, behaviour when N+k exceeds the pool `maxOrder` (Architect/Alchemist 6, Vault 7) | - | Needs one TEST run with Rik's OK (plan below) |
| 3 | Attach the SumUp payment to the existing order | Docs + Quinbook's answer (2026-12-07) | `POST /v2/order/{iOrder}/payments {amount, paymentHandler:"sumup", reference:<SumUp transaction code>}` on the **new** order id from checkout. Partial amounts are allowed. Proven in Q4 for a new order (with `pos_card`) | Q4 `1445575c3df74f348dd2948a89d9573e` | Works the same way for the difference, once the order is updated |
| 4 | Where does the per-player price for a slot come from? | Phase 1 section 1 | Slot (`GET /v1/Slots/event/{id}/{date}`) gives `iTicketPool`; `GET /v1/Event/{iEvent}/ticketpools/{iTicketpool}/prices` gives one `total` price per player count. The order item's `iSku` is the pool's SKU, so the booking itself tells which column (Weekdays or Weekends / Holidays) applies. Easiest: the cart `calculate` above | see phase 1 | No need for the "All Days" voucher items |
| 5 | Fallback item | `GET /v1/stock/en`; same cart test | **"Extra Player fee"** exists: sku 129265, EUR 45.00 per unit, tax group 13136 (9%), offline orderable, standalone. Cart: 2 x 45 = 90, VAT 9% | add `087128a0590349f6b619a05ff74e7e75`, calc `ebc6533b4dcb4619bcac5eb30c574c41` | Fallback works as a separate order (cart + checkout + payment, like Q4) with `internalInfo: "add-players to order <iOrder>"`. Caveats: EUR 45 per player is **not** the pool difference (Architect 4p to 6p is +20 in total, Vault +10 per player), and the booking itself still shows N players |

Test objects: cart 24364 (items 44011, 44014), created and deleted 2026-12-08 ~13:57; never checked out. Nothing left behind.

Proposed TEST run (needs Rik's OK, writes a live order): book `Architect Weekdays` 4 players on a far-future slot for test contact 6736797 with `silent:true` and `internalInfo:"TEST-ADD-PLAYERS"`; record a EUR 1 `sumup`-style payment reference `TEST-...` (no real money); `to-cart`, `PATCH quantity 6`, `checkout {iOrder, silent:true}`; read the new order (players, `totalPayed`, payments carried over, invoice, mail); record the difference as a payment; then cancel with refund and confirm the slot is free again.

Open for Rik: (a) OK for that TEST run? (b) price rule for added players: pool difference (Quinbook calculates, e.g. +20) or the flat "Extra Player fee" of EUR 45 per player?

### Add-players TEST run: stopped before any write (2026-12-08 ~15:10)

The orchestrator relayed Rik's OK for a TEST run on The Alchemist, 2027-01-20 10:00, Weekdays. Pre-check (read-only) found the slot **already booked**: the guard "stop if the slot holds a real booking" applies, so nothing was created.

| Check | Result | Evidence |
|---|---|---|
| Slots Alchemist 2027-01-20 | 10:00-11:30 `type: booking`; 12:00 to 22:00 open (`mask`) | `0eeffc2bdd5e49ef917eed152ae0a01d` |
| Orders on that date (all statuses) | One order, 11895826, serviceAt 10:00, status 4 (PAYPENDING), not cancelled | `6a9448434eda42c0bacf17e6fa4c6b73` |
| Is it a test order? | No sign of it: customer is **not** the test contact 6736797, `vendorType: onsite`, created 2026-12-08 14:08:50, no `internalInfo`, Weekdays x2 players, total 219, nothing paid | `b7cd015bb0024ed7938065c2bee5b9a6` |
| Prices (pool 67365) | 4p 229, 5p 239 (difference 10), unchanged | `e61ddd5094864cdfb08178c8b3da8882` |

Not touched: order 11895826. Next step needs a decision: run the same test on a free slot the same day (e.g. 12:00-13:30, `mask`), or confirm that 11895826 is someone's test booking. Rik's direct OK in this session is also still needed before any write.

### What the booking portal already proves (read-only review, 2026-12-08)

Source: `SherlockedTeam/sherlocked-booking-portal` at commit `846b58d` (read-only): `.claude/skills/quinbook/SKILL.md`, `src/lib/modify.ts`, `src/lib/topup-payment.ts`, `src/lib/room-policy.ts`, `docs/test-orders.md`, `docs/quinbook-mail-behaviour.md`.

| Topic | Portal evidence | Meaning for us |
|---|---|---|
| Add-player flow | Live in production: `to-cart` -> `PATCH {quantity}` -> `calculate` -> delta = `total - totalPayed` -> checkout-adopt `{iOrder, customer}` | Same route as our docs reading; no need to re-prove the flow itself |
| Successor after adopt | Original order is cancelled, a successor `iOrder` is created; writes on the original return 409 `V2_ORDER_CHANGED` with `details.successorOrder` (wrapper `mutateOrder` follows it) | App must follow the successor id, as seen in our Q4 refund |
| Payment after adopt | Successor stays PAYPENDING with Amount Due = the top-up. Portal records it with `POST /v2/order/{successor}/payments {amount, paymentHandler:"transfer", reference}`; proven on test order 11404177 (status 4 -> 6, Amount Due 0) | Payment carry-over is proven: old payments stay, only the delta is due |
| Price | Quinbook recalculates; Rik 2026-12-08: the extra-player price is whatever Quinbook calculates | Matches our cart test (159 -> 179) |
| Known issues | (1) Custom-price/admin-discount orders give **negative** totals on recalculation: floor "to pay" at 0. (2) Cross-tariff `iSku` PATCH (weekday <-> weekend) is silently ignored. (3) `ERR_9999` catch-all: rebuild the cart, do not retry | Copy these guards into the host app |
| Room policy (Rik 2026-05-10) | Architect 2-6, Vault 4-7, Alchemist 4-6 | Block "add player" above the max in the app |
| Mail | Add-player checkout triggers a Quinbook order-update mail (German). Successor created via the API inherits `silent` from the original | Use `silent:true` if the guest should not get it; still to confirm for our flow |
| **Host** | Quinbook support (2026-08-21): **production is `api.quinbook.com`**; `api3.quinbook.com` is their dev host (same database, offline during deployments, can carry breaking changes) | **Our scripts default to `api3`** (`scripts/phase0/lib.mjs`, unless `QUINBOOK_BASE_URL` is set). The app must use `api.quinbook.com`; future test runs too |

Not proven by the portal, so the only things left for our TEST run:
1. `paymentHandler: "sumup"` accepted on a successor order after adopt (portal uses `transfer`; Quinbook's Leon said `sumup` is accepted; the endpoint docs list `onsite, transfer, pos_*`).
2. Mail behaviour with `silent:true` on both the create and the adopt checkout (no mail at all to the test contact).

Reduced TEST plan (still needs Rik's direct OK in this session): free slot Alchemist 2027-01-20 12:00 (not the 10:00 slot, which holds order 11895826), test contact 6736797, `internalInfo "TEST-PLAYERS"`, `silent:true`; 4 players, record 229 with `transfer` reference `TEST-...`; `to-cart`, `PATCH quantity 5`, checkout-adopt `silent:true`; record the 10.00 delta on the successor with `sumup` reference `TEST-...`; read status and Amount Due; refund both payments, cancel the successor, confirm the slot is free; Rik checks his inbox for mail. Run against `api.quinbook.com`.

### Add-players TEST run on Rik's order 11895826 (2026-12-08 ~16:49, Rik's direct OK "A", host api.quinbook.com)

Rik chose option A in this session: use his own booking 11895826 (Alchemist 2027-01-20 10:00, 2 players, 219, unpaid, customer 2868085 = r\*\*\*@g\*\*\*.com, `silent:false`). No real money moved.

| Step | Call | Result | Evidence (x-request-id) |
|---|---|---|---|
| 0 | `GET /v2/order/11895826` on **api.quinbook.com** | 200; our credentials work on the production host | `6f49d80cdefe47bab11be6cdc83a5d3a` |
| 1 | `POST /v2/order/11895826/to-cart` | 200, cart 24379, item 44029 (sku 214746, qty 2) | `fcef3b79c02b4257817593600493fa77` |
| 2 | `PATCH /v2/order/cart/24379/items/44029 {quantity:4}` | 200 | `2d34ad7efcad4516abb6fbde75417a60` |
| 3 | `GET /v2/order/cart/24379/calculate` | total **229** (VAT 18.91) = pool price for 4p; Quinbook did the math | `982c270d46d94a1cbe8321444113da7b` |
| 4 | `POST /v2/order/cart/24379/checkout {iOrder:11895826, customer:{iCustomer}, silent:true, internalInfo:"TEST-PLAYERS ..."}` | 200, **successor 11896420**, total 229 | `778abf94be814f10ae91539b1dc13413` |
| 5 | Read successor and source | 11896420: status 4 PAYPENDING, 4 players, 229, `silent:true`. 11895826: status 102, last status CHANGED (replaced) | `99f7999d33bc4da7920d0523b7028455`, `d2e5d65a2f9449bc89f519e18f2ed3e6` |
| 6 | `POST /v2/order/11896420/payments {amount:10, paymentHandler:"sumup", reference:"TEST-PLAYERS no real money"}` | **200, accepted**: payment 16284025, handler `sumup`, SUCCESS, totalPayed 10, completed false | `7616843c747d45fbadd45000205982ca` |
| 7 | `POST /v2/order/11896420/payments/16284025/refund` | 200, **new successor 11896426**: +10 and -10 (REFUNDED), totalPayed 0 | `b53e9297fe4e4ea4841b36ec6adf425b` |
| 8 | Orders on 2027-01-20 (all statuses) | Only 11896426 is active (status 4, 229, paid 0); 11895826 and 11896420 are replaced | `341fe1d35de7411496b4a542f99c8799` |

Conclusions:
- **`paymentHandler:"sumup"` works on a successor order** after checkout-adopt. Use it for the add-player top-up, with the SumUp transaction code in `reference`.
- Quinbook calculates the new price itself (2p 219 -> 4p 229, +10).
- Every change makes a new order id (adopt: 11895826 -> 11896420; refund: 11896420 -> 11896426). The app must always follow the newest id.
- Mail: `silent:true` was sent on the checkout and is set on the successor. Whether any mail went out is for Rik to check in his inbox (r\*\*\*@g\*\*\*.com) for 2026-12-08 ~16:49.

State left behind: booking now **11896426**, Alchemist 2027-01-20 10:00, **4 players**, total 229, unpaid, `silent:true`, `internalInfo` TEST-PLAYERS. Cart 24379 was consumed by the checkout. Not reverted to 2 players or cancelled: Rik decides.

### Cleanup of the add-players test (2026-12-09, Rik's direct OK in this session)

| Step | Call | Result | Evidence (x-request-id) |
|---|---|---|---|
| Pre-check | `GET /v2/order/11896426` | status 4, 4 players, 229, paid 0, customer 2868085, `internalInfo` TEST-PLAYERS, slot 2027-01-20 10:00: matches the test | `5a4162df4733405c86ea98f648441e16` |
| Cancel | `POST /v2/order/11896426/cancel {reason:"TEST-PLAYERS cleanup"}` | 200, `success:true`, `refundMethod:"none"`, no fee, no coupon | `b581addffcd041fda7db65f438332a33` |
| Read back | `GET /v2/order/11896426` | status 99, last status CANCELD | `a28d249337f54bc8bda9e63e2c6c325b` |
| Slot | `GET /v1/Slots/event/14287/2027-01-20` | 10:00 is `mask` again (open) | `d8d51db1faa24f7899dd3a468c292cc6` |
| Active orders that day | `GET /v2/order?iEvent=14287&dateField=serviceAt` | none | `d710a7c6b64e497fa13154dd9580b852` |

All ids from the add-players test: source 11895826 (Rik's booking, replaced), successor 11896420 (replaced after refund), successor 11896426 (cancelled), cart 24379 (consumed), payment 16284025 (+10 sumup) and refund 16284040 (-10). Nothing active is left. Open: whether any Quinbook mail reached Rik for the 2026-12-08 ~16:49 change or this cancel.

## Voucher wiring checklist (2026-12-09)

Rik's answers in this session (2026-12-09), for the orchestrator to record in docs/DECISIONS.md:
- Validity: **36 months** (Rik: already set up in Quinbook). Not checked by API yet: token requests are frozen since the 400 on 2026-12-09 ~20:55 UTC.
- Expires at the end of the year: **no**.
- Sold **only by hosts** at the Beurs: items visible offline/POS, not online.
- Host name may go into the order's `internalInfo`, but that is not the commission system. **Host commission must be available in Sherlocked OS**, only for certain roles/permissions, **with a CSV download**.

### Quinbook backend (Rik)

| # | Task | Detail |
|---|---|---|
| 1 | Six voucher items | Type Digital, digital type Voucher. Value / gross price: 100/85.00, 125/106.25, 150/127.50, 200/170.00, 225/191.25, 250/212.50. Tax group "In Person Players" (13136, 9%). Validity 36 months, "expires at end of year" off. Short name, e.g. "Beurs Voucher €150" |
| 2 | Visibility | Offline/POS on, online off |
| 3 | Category | Aftersale Vouchers (5539); the app shows exactly this category |
| 4 | Voucher PDF | Enable the "Discount" variable in the coupon template of these items (the Q4 PDF showed only the price paid, not the credit) |
| 5 | Confirmation mail | Mention the credit in the template text (Settings > Templates) |
| 6 | Cleanup later | Delete `TEST-VOUCHER` (sku 238525) when testing is done |
| 7 | Unblock API user | Check that API user "after-sales-beurs" is active and whether the secret was regenerated (400 "Invalid Credentials / Inactive user" since 2026-12-09) |

### App (proven Quinbook calls, host api.quinbook.com)

1. Catalogue: `GET /v1/stock/en`, items with `categoryIds` containing 5539, `visibleOffline`, `deletedAt` null; use `digitalValue` (credit), `price`, `imageMediumUrl`.
2. Sale: `POST /v2/order/cart/items {iSku, quantity:1}` -> `GET calculate` -> checkout `{customer:{emailAddress,...}, paymentHandler:"onsite", internalInfo:"host:<id> ...", silent:false}` -> after the SumUp Solo payment `POST /v2/order/{id}/payments {amount, paymentHandler:"sumup", reference:<SumUp transaction code>}` -> read `issuedCoupons`. Quinbook mails code + PDF.
3. Commission: the app writes one sale record per voucher (host, Quinbook order id, voucher code id, SumUp transaction code, amount, time) to Sherlocked OS, where role-based reporting and CSV export live (os stream). `internalInfo` on the order is the audit trail to reconcile against Quinbook; Quinbook cannot filter orders on `internalInfo`, so it is not the reporting source.

### Still to verify once the API user works
- The six new items appear in `GET /v1/stock/en` with category 5539, value/price as above, validity 36 months.
- One EUR 1 end-to-end test (SumUp Solo -> Quinbook order -> voucher mail with the credit visible), then refund and cancel.

### Voucher items check (2026-12-09 ~21:45 UTC, after Rik rotated the secret; api.quinbook.com)

`GET /v1/stock/en`: 200, x-request-id `18cc97aaa10542938a34ca0e53dcdee3`, 176 items. Login with the new secret works from this sandbox.

| sku | Name | Type | Value | Price | Validity (`digitalExpire`) | End of year | Tax group | Offline | Online | Category |
|---|---|---|---|---|---|---|---|---|---|---|
| 238828 | Beurs voucher 100 | DIGITAL/COUPON | 100 | 85.00 | 36 | off | 13136 | yes | no | 5539 |
| 238831 | Beurs voucher 125 | DIGITAL/COUPON | 125 | 106.25 | 36 | off | 13136 | yes | no | 5539 |
| 238834 | Beurs voucher 150 | DIGITAL/COUPON | 150 | 127.50 | 36 | off | 13136 | yes | no | 5539 |
| 238837 | Beurs voucher 200 | DIGITAL/COUPON | 200 | 170.00 | 36 | off | 13136 | yes | no | 5539 |
| 238840 | Beurs voucher 225 | DIGITAL/COUPON | 225 | 191.25 | 36 | off | 13136 | yes | no | 5539 |
| 238843 | Beurs voucher 250 | DIGITAL/COUPON | 250 | 212.50 | 36 | off | 13136 | yes | no | 5539 |

Conclusion: all six match Rik's decisions (2026-12-08 amounts, 2026-12-09 validity/visibility). `digitalExpire` is documented as "days", but the "€100 Voucher" (60 months in the backend) reads 60 and TEST-VOUCHER (36 months) reads 36, so the value is in **months**. Checklist items 1-3 and 7 are done; still open: voucher PDF shows the credit (4), mail text (5), EUR 1 end-to-end test, delete TEST-VOUCHER.

### Naming check: "Sherlock's Brain Fog" (2026-12-09, read-only)

Rik (via orchestrator, 2026-12-09): the room is called **Sherlock's Brain Fog** everywhere. This doc now uses that name.

| What | Result | Evidence (x-request-id) |
|---|---|---|
| Six Beurs voucher items (238828-238843) | Names "Beurs voucher NNN"; no meta title, meta description or metadata; no mention of Brain Fog at all | `089d3ab1ef504534a680939fa30f2ae9` |
| Whole catalogue | Only "Sherlock's Brain Fog Presale Deal" (225421) mentions it, with the correct name | same |
| Event 21097 | name "Sherlock's Brain Fog" (correct); shortname **"HOLMS"** (internal code, may show in backend lists or exports) | `f7217a3c1e0845a59844be665f1f22cf` |
| Mail / coupon templates | Not readable by API (no endpoint in the public spec); Rik checks in the backend | - |

### TEST-VOUCHER template test sale: blocked by permissions (2026-12-10, Rik's direct OK)

| Step | Call | Result | Evidence (x-request-id) |
|---|---|---|---|
| Pre-check | `GET /v1/stock/en` | TEST-VOUCHER sku 238525: value 1.00, price 1.00, validity 36, 13136, offline only, `generateDocument: false` | `a4fd1d327015463492a8d6402e1b6dba` |
| Add to cart | `POST /v2/order/cart/items {iSku:238525, quantity:1}` | **403 `AUTH_INSUFFICIENT_PERMISSIONS`, missing `ADD-BOOKINGS`**. Nothing created | `1ce38271c63b42a1b1618e9829d332a0` |
| Token | `GET /v1/me?compact=true` | 200, company 1905170; the token's `perm` claim is a bitmask, so the exact set is not readable here | `40d8eff7a6c74e5aab607852b78b6a86` |

On 2026-12-06/08 the same flow worked (Q4, add-players test), so the API user behind the secret rotated on 2026-12-09 has lost "Add Orders" (and probably "Edit Orders" / "Cancellation"), or the new secret belongs to a different API user. Rik to check in the backend: API user "after-sales-beurs" needs Add Orders (`ADD-BOOKINGS`), Edit Orders (`EDIT-BOOKINGS`), List Orders (`LIST-BOOKINGS`), Cancellation (`8-BOOKINGS`), List Items (`LIST-STOCK`). Also: TEST-VOUCHER has `generateDocument: false`; if the PDF should be attached, switch on document generation for the item.

### TEST-VOUCHER template test sale (2026-12-10 ~01:02 UTC, Rik's direct OK; permissions restored by Rik)

Same route as the host app: cart -> calculate -> checkout (`paymentHandler:"onsite"`, `silent:false`) -> record payment `sumup`. No real money: reference `TEST-NO-REAL-MONEY`. Customer: test contact 6736797 (Newground TEST).

| Step | Call | Result | Evidence (x-request-id) |
|---|---|---|---|
| Add to cart | `POST /v2/order/cart/items {iSku:238525, quantity:1}` | 200, cart 24484 (permissions are back) | `a54c2daf4bce4de5840089747429c662` |
| Calculate | `GET /v2/order/cart/24484/calculate` | total 1.00, VAT 0.08 (9%) | `6f63aea6812045958aefa0a8fe5422b2` |
| Checkout | `POST /v2/order/cart/24484/checkout {customer:{iCustomer:6736797}, paymentHandler:"onsite", internalInfo:"TEST-VOUCHER template test ...", silent:false}` | 200, **order 11903446**, order number **01905170.00027568** | `75146ddfaa0d4af3a4e1913792b3696a` |
| Payment | `POST /v2/order/11903446/payments {amount:1, paymentHandler:"sumup", reference:"TEST-NO-REAL-MONEY"}` | 200, payment 16293901 SUCCESS, completed | `d8b382d62bfe46928915a1464249b4e2` |
| Read order | `GET /v2/order/11903446` | status 9 COMPLETED (CREATED > BUNDLED > PAYPENDING > PAYCOMPLETED > COMPLETED); 1 line TEST-VOUCHER, 1.00, VAT 9%; `silent:false` | `edc6ec3168e44af98da3f801d1c58553` |
| Issued coupon | `issuedCoupons` + `GET /v1/Coupons/4580644` | **iCoupon 4580644**, type cash, value 1.00, tax group 13136, code format **8 characters: one digit + 7 capital letters** (e.g. `9AAAAAAA`), valid from 2026-12-09 01:02:40 (one day back), **valid until 2029-12-10 01:02:40 (+36 months)**, `fileStatus: pending`, `publicUrl` present (PDF link) | `20638e1977214c458cb6fcaa4d830452` |

Findings that matter:
- **The voucher is not single-use**: `availableCount: 100`, `oncePerOrder: false`, `availableAmount: -1` ("not tracked"). The real vouchers sold today show the same `availableCount 100` (Q1 list, 2026-12-06). So the guest text "single use, unused value expires" may not match how Quinbook actually behaves. A redemption test (partly used, then used again) is needed before the PDF text is final.
- `GET /v1/Coupons/{id}` shows `soldPrice`/`soldTaxRate` null, while the cash-coupon list showed them filled for the Q4 voucher; check via `GET /v1/coupons/cash` if needed.
- Mail with `silent:false` should have gone to the test contact (Newground). PDF attachment: TEST-VOUCHER has `generateDocument:false`; Rik to check whether the PDF came with the mail.

Created and left in place (not redeemed, refunded or cancelled; Rik decides): cart 24484 (consumed), order 11903446 (01905170.00027568), payment 16293901 (1.00 sumup, no real money), coupon 4580644.

### VAT and voucher-balance decisions (Rik, 2026-12-10, via orchestrator)

- VAT: clothing, games, mug and Home Mysteries Bundle at 21% (tax group 14214 "Products"); only Mary's Dream Journal and the vouchers at 9% (13136 "In Person Players"). Current state (read-only, `f4cded1f29d84c82bedbd97538f239e5`): all clothing, games (238981, 238984, 238987), mug 238990 and bundle 239050 are on 14214, vouchers on 13136. Mary's Dream Journal is not in the catalogue any more (both earlier skus 173547 and 173562 are gone, `ecb6dc456a4c4a17b6a4b839a260b41e`); if it should be sold, Rik recreates it on 13136.
- Voucher balance: a voucher keeps its remaining balance (Rik's screenshot of an existing voucher: value 159.00, redeemed 149.00, remaining 10.00). This matches `availableCount 100` / `oncePerOrder false`. The redemption test is not needed. Guest text must not say "single use" or "unused value expires"; say the remaining balance stays on the code until it expires.

### Test data still open

| What | Id | State | Waiting for |
|---|---|---|---|
| Order (TEST-VOUCHER template test) | 11903446 / 01905170.00027568 | COMPLETED, 1.00 recorded as `sumup` "TEST-NO-REAL-MONEY" (payment 16293901) | Rik: keep or refund + cancel |
| Coupon from that order | 4580644 | active, value 1.00, valid until 2029-12-10 | Rik |
| Item TEST-VOUCHER | sku 238525 | offline only, no category | Rik: delete when testing ends |

### Mary's Dream Journal re-check (2026-12-10 ~01:15 UTC, read-only, `GET /v1/stock/en` on api.quinbook.com)

| Field | Value |
|---|---|
| sku | 239188 |
| Name (exact) | Mary's Dream Journal |
| Items with this name | 1 (search on dream/journal/mary over 177 items) |
| price | 15.00 |
| iTaxgroup | **13174, not 13136** |
| categoryIds | 5545 (Shop) |
| visibleOffline / visibleOnline | true / false |
| hasStock / totalStock | true / 0 |
| digitalType | GENERIC |

Conclusion: the tax group does not match Rik's decision (booklet at 9% = group 13136). Group 13174 also holds Time Crimes, TC Off-site, ROOM10, Assisted Booking (Admin fee) and four BotB bar/cocktail items. The API exposes no tax-group endpoint and `taxrate` is always 0 in the catalogue, so the rate of 13174 cannot be read; Rik must set the item to 13136 in the backend. Second point: stock is tracked (`hasStock` true) with `totalStock` 0, so the tablet may be unable to sell it until stock is added or tracking is switched off (not tested). Nothing was changed.

### Mary's Dream Journal re-check 2 (2026-12-10 ~01:21 UTC, read-only, `GET /v1/stock/en`)

After Rik reported the item "on 9%" with stock booked in: sku 239188, price 15.00, categoryIds 5545, visibleOffline true, hasStock true, **totalStock 4** (was 0), **iTaxgroup still 13174** (not 13136). Stock is fixed; the tax group is unchanged. If Rik changed the rate of group 13174 itself to 9% instead of moving the item to 13136, that change also hits Time Crimes, TC Off-site, ROOM10, Assisted Booking (Admin fee) and the four BotB bar items in that group. The API cannot show group rates, so this needs a look in the backend. Nothing was changed.

### Mary's Dream Journal re-check 3 (2026-12-10 ~01:22 UTC, read-only, `GET /v1/stock/en`)

sku 239188: **iTaxgroup 13136** (fixed), price 15.00, categoryIds 5545, visibleOffline true, totalStock 4. The eight other items in group 13174 (Time Crimes 126499, TC Off-site 232567, ROOM10 232570, Assisted Booking (Admin fee) 234022, BotB 233020/233026/233032/233035) are all still on 13174, with the same prices as before. Their assignment is unchanged. Whether the rate of group 13174 itself was edited cannot be seen through the API. Nothing was changed.

### TEST-VOUCHER cleanup attempt (2026-12-10 ~01:30 UTC, Rik's direct OK in this session: "Annuleer en blokkeer")

| Step | Call | Result | Evidence |
|---|---|---|---|
| Pre-check | `GET /v2/order/11903446` | 200: status 9, total 1.00, paid 1.00 (ref TEST-NO-REAL-MONEY), customer 6736797, 1x sku 238525, issued coupon 4580644 | req 2329eeeeba45414291ab7eb8d603e8e4 |
| Disable coupon | `POST /v1/Coupons/cash/4580644/disable {disabled:true, disabledReason:"TEST-VOUCHER cleanup"}` | **403 AUTH_INSUFFICIENT_PERMISSIONS, missing ADD-CASHCOUPONS** | req cd88a04fd7a34c57b1e3b0539b06ce2c |
| Cancel order | `POST /v2/order/11903446/cancel {refundMethod:"onsite", reason:"TEST-VOUCHER cleanup", reference:"TEST-NO-REAL-MONEY"}` | **403 AUTH_INSUFFICIENT_PERMISSIONS, missing 8-BOOKINGS** | req 916bcd062bfe4876843b47a8d081c24b |
| Post-check | `GET /v2/order/11903446`, `GET /v1/Coupons/4580644` | order still status 9, paid 1.00; coupon disabledAt null, usedCount 0 | req b2b55201583a4e8baf76d1984d65d37c, a059f329ab374a47a94e80a1084e83ff |

Conclusion: nothing changed; the API user lacks ADD-CASHCOUPONS and 8-BOOKINGS. The cancel of 11896426 on 2026-12-09 worked, so 8-BOOKINGS was dropped when the permissions were reset. ADD-CASHCOUPONS is also the permission the docs list for `POST /v1/Coupons/cash`, which very likely explains the old 403 on creating a value coupon. Rik must add both permissions to the API user in the backend (or disable the coupon and cancel the order there by hand); I retry on his word. Test data still open: order 11903446, coupon 4580644, item TEST-VOUCHER 238525.

Retry after Rik said the permissions were restored (2026-12-10 ~01:45 UTC, fresh token): still 403. Disable: missing ADD-CASHCOUPONS (req 5ffbbd1ecdbb4cd1ab44851e61b39bc2). Cancel: missing 8-BOOKINGS (req f80afd9de4b34b3cb59f16b34653df28). Order 11903446 is unchanged (status 9) and coupon 4580644 is still active. The second TEST-VOUCHER sale (silent:false) was not started, following the agreed order: clean up first.

Retry 2026-12-10 ~09:15 UTC (after "Rechten staan weer aan", relayed): still 403. Disable: missing ADD-CASHCOUPONS (req c939087b184f400b9c9af19eda62ab98). Cancel: missing 8-BOOKINGS (req cea7c204fb334efa9ee8d7f3a8c9de94). The token's permission claim (`perm`) is identical to the one at 01:45 UTC, so the API user's rights did not change on the server side. The change was probably saved on a different user or role. Order 11903446 and coupon 4580644 are unchanged. The second test sale was not started.

### TEST-VOUCHER cleanup done + test sale 2 (2026-12-10 ~09:23 UTC, Rik's direct OK "Rechten terug, ga door"; Rik ticked "Cancellation (Orders)" and "Add Vouchers" on API user aftersales-beurs)

The token `perm` claim changed (`...;16;1;12807;17;0;` became `...;16;15;12815;31;0;`) after Rik ticked both boxes. Before that, the previous retries had seen an unchanged claim.

| Step | Call | Result | Evidence |
|---|---|---|---|
| Disable coupon 4580644 | `POST /v1/Coupons/cash/4580644/disable {disabled:true, disabledReason:"TEST-VOUCHER cleanup"}` | 200 `{success:true, disabled:true}` | req 6253dae1ce864a0f8ab364feb3784c0f |
| Cancel order 11903446 | `POST /v2/order/11903446/cancel {refundMethod:"onsite", reason:"TEST-VOUCHER cleanup", reference:"TEST-NO-REAL-MONEY"}` | 200 success, refundMethod onsite | req 8530a59331a9418080bb43bfed0e4d1c |
| Post-check | `GET /v2/order/11903446`, `GET /v1/Coupons/4580644` | order status 8, statuses end REFUNDED/COMPLETED, payments +1.00 and -1.00, totalPayed 0; coupon now 404 ERR_3005 (not findable) | req 01c917a226cf4329b765f6da8586eab2, d8bfc7f760514dc5845c220d4a7b779b |
| Test sale 2 | cart 24502 → calculate (1.00, VAT 0.08) → checkout `{iCustomer:6736797, paymentHandler:onsite, silent:false}` → sumup payment ref TEST-NO-REAL-MONEY | order **11904022 / 01905170.00027571**, status 9, payment 16294723 SUCCESS, item tax rate 9 | req 4616b345dde64b2d8aecd64606341bbe, f8c406bee93049c1a4e22f11d89170f5 |
| Issued coupon | read-back | coupon **4580830**, cash, value 1.00, code 8 chars shape AA9AA99A (letters and digits mixed, unlike the first code), valid until 2029-12-10, availableCount 100, iTaxGroup 13136, fileStatus pending, public URL present | req 42aae8b76e124790ad48526572e30fea, 80b00c1a87204bdbb0b18f007f70734b |

Mail: the API returns no mail status. `silent:false` was set, so Quinbook should have sent the confirmation mail and the coupon PDF to the test contact (customer 6736797). Rik checks his inbox and forwards both to the voucher stream. Note: the first sale (11903446) was also `silent:false`, so a mail went out then too, with the old templates.

Test data still open: order 11904022 + coupon 4580830 (to cancel and disable once Rik has the mail), item TEST-VOUCHER 238525 (stays unless Rik says otherwise). Cleaned up: order 11903446 (cancelled), coupon 4580644 (disabled).

## Pickup feature research (2026-12-10, read-only, api.quinbook.com)

| # | Question | Tried | Result | Evidence | Conclusion |
|---|---|---|---|---|---|
| P1 | How does a shop item appear on an order? Any examples? | Scanned the 3000 newest orders (`GET /v2/order?dateFrom=2026-06-01&limit=100&offset=..`, 30 pages) for lines with `type` other than `ticketpools`; read 2 example orders | Shop items are order lines `type:"stockitems"` with `iSku`, `skuName`, `quantity`, `iOrderItem`; `slotStart`/`iEvent`/`iEventSlot` null. The link to the booking is only that they sit **in the same order** as the `ticketpools` line (which has `slotStart`, `iEvent`, `iEventSlot`). No upsell flag on v2 order lines (docs mention `isUpselling` / PriceAdjustment type `upselling` on other DTOs, and slots have `hasUpselling`). Real examples: order 11265214 (booking 18-08 + 1 T-shirt) and 11223241 (booking 08-08 + 2 sweaters, 2 T-shirts, 1 Vandermist Dossier). Both `vendorType:"onsite"` (added by staff, not an online shop) and both carry a staff note in `internalInfo`. In 3000 orders: 142 stockitems lines, mostly gift cards, room vouchers and fees; merch only in those 2 orders | scan req f40678bd9ef0403482e7844f17e15107; orders 9e834f2b88694f468059332403eab12d, 9889ee9a35ee42219e4b6502c94960ca | Shape is clear and usable. No online upsell sales yet, which matches Rik's statement |
| P2 | Can open orders with stock items be listed/filtered? Any delivered/collected state? | Docs of `GET /v2/order` filters; sanity test of `iSku` filter | Filters: `dateFrom/dateTo` + `dateField=serviceAt`, `iEvent`, `status`, `search`, `paymentHandler`, `iSku`, `nonbinding`. **`iSku` filter returned nothing for sku 238525 although order 11904022 holds it** (so it does not work for stockitems). Statuses: 0-12 (CREATED ... COMPLETED, REFUNDED, BILL...). **No delivered / fulfilled / collected state on order or line.** The docs mention fulfillment "Shipment records (v1/shipment)" but no such endpoint is in the API | iSku test req f642b20fadd84a5f8d8352c6610e75d5 | Pickup list = `GET /v2/order?dateField=serviceAt&dateFrom=..&dateTo=..` (per day, optionally per `iEvent`), then filter lines `type=="stockitems"` in the app. The "collected" state must live in our own store (Sherlocked OS), optionally mirrored as a line in `internalInfo` |
| P3 | When is stock lowered: at sale or handover? | Earlier catalogue reads; TEST-VOUCHER stock over the two test sales | Stock goes down **at sale**: voucher items have negative stock (units sold, e.g. Alchemist presale -468); TEST-VOUCHER went from 2 to 1 after sale 1 (-1), cancel of sale 1 (+1) and sale 2 (-1). The API has **no stock-write endpoint** (only `GET /v1/Stock/{language}`) | p1-stock.json (2026-12-09) vs catalogue read 2026-12-10 | "Collected" must **not** change stock (that would count twice), and it cannot through the API anyway. Exact stock moments for `hasStock:true` merch are not proven with a test; would need a TEST- stock item and Rik's OK |
| P4 | Internal note: field, read/write, replace or append, permission? | Docs of `PATCH /v2/order/{iOrder}/flags` (`OrderFlagsPatchDto`) | Field `internalInfo` (string), read on `GET /v2/order/{id}`, written via `PATCH /v2/order/{iOrder}/flags {internalInfo}`. Merge-patch per field: a non-null value **replaces the whole note** (no append). HTML-encoded server-side (`'` comes back as `&#39;`). Permission **EDIT-BOOKINGS**; the API user has it (payments and to-cart with the same permission worked). Staff already use this field for notes (both example orders) | doc structure `PATCH /v2/order/{iOrder}/flags` | The app must read the current note, HTML-decode it, append a line (e.g. `[Pickup 2026-12-10 14:32] 2x Sweater collected by <host>`) and write the whole text back, accepting a small race risk. Not tested with a write: needs a TEST- order and Rik's OK (order 11904022 would do) |
| P5 | Today's bookings per room with booker, time, group size | Phase 1 section 2 (2026-12-08) | `GET /v2/order?iEvent={room}&dateField=serviceAt&dateFrom=today&dateTo=today`: `serviceAt`, `customer` (first/last name, email), `orderItems[].quantity` (= players), `eventName`. Detail adds `iEventSlot`, `slotStart`. Permission **LIST-BOOKINGS** (the API user has it). Sherlocked-quinbook26 was not read in this session | req dfcbd83715c3490696fef25f71746a13 and others in Phase 1 section 2 | Usable as is. Show the first name and a masked email only |

Writes that would settle the open points (only with Rik's OK): (a) PATCH `internalInfo` on TEST order 11904022 twice, to confirm replace vs append and the encoding; (b) sell one unit of a TEST stock item with `hasStock:true` and read stock before and after.

### Cleanup of TEST-VOUCHER test sale 2 (2026-12-10, Rik's direct OK "Mail binnen, ruim op")

| Step | Result | Evidence |
|---|---|---|
| Disable coupon 4580830 | 200 `{success:true, disabled:true}` | req 1a5b85dc21e3419595d9c1e6fb772d2d |
| Cancel order 11904022 (refundMethod onsite, ref TEST-NO-REAL-MONEY) | 200 success; post-check status 8, totalPayed 0; coupon now 404 | req 4f7a0e6a8a2148388616b00e538e01c1, 8c117e6142d14550b5a055182aa1b63b, 7feb3117350d4b89977b50a97e9c52a2 |

Test data still open: item TEST-VOUCHER sku 238525 only (stays unless Rik says otherwise). Cancelled orders 11896426, 11903446, 11904022 stay visible in Quinbook as cancelled. Carts expire by themselves.

### Internal note test, attempt 1 (2026-12-10, Rik's direct OK "Test de notitie")

`PATCH /v2/order/11904022/flags` (cancelled TEST order) with `internalInfo` and with `silent` only: every call **409 V2_ORDER_CANCELLED** (req 191d57de83154dc09679bc9062240741, 8fae7c43221c480e9f9fc24a4fc1d5f3, ef80cfc74965455b96187a389d8a0f62, 64baab45bf9b4192882a1625baaf5254). Note unchanged. Finding: **notes cannot be written on a cancelled order** (fine for Pickup: only active orders matter). There is no active TEST order now, so the replace-vs-append test needs a new silent TEST-VOUCHER sale (EUR 1 fake payment, no mail), cancelled afterwards.

### Rik's Pickup test order 11906599 (2026-12-10 ~16:13 UTC, read-only, for the app stream)

| # | Question | Result | Evidence |
|---|---|---|---|
| 1 | vendorType | `onsite`, paymentHandler `transfer`. The order was made by Rik (in the backend, apparently), so it does not show which value a real online shop sale would get. That stays unknown until an online test order exists | detail req f78a206fc7ad4bc8a586fe2168fd2574 |
| 2 | Lines | 1 line: `type:"stockitems"`, iSku 238753, skuName "Hat \| Blue", quantity 1, iOrderItem 14431204, slotStart/iEvent/iEventSlot null, unitPrice 25. No ticket line, so this is a shop-only order, not tied to a booking | same |
| 3 | status / cancelled / serviceAt / customer | status 4 (PAYPENDING), cancelled false, completed false, totalPayed 0, customer 6736797 (Rik's test contact). `serviceAt` is **null in the detail** but **2026-12-10T16:09:32 (= createdAt) in the list row**: for a shop-only order the list falls back to the creation time. Customer (firstName, lastName, emailAddress, phone1, address, shipment) **is in the list row**, so no detail call is needed for name or email. List row lines (`orderItems`) carry iOrderItem, iSku, skuName, type, quantity, unitPrice, iEvent, eventName | list `dateField=serviceAt&dateFrom=2026-12-10&dateTo=2026-12-10&search=11906599` req 13fd6f6830d64291bd591b31a9b02468 |
| 4 | Upsell markers | None, in neither the detail nor the list (no `isUpselling`, no priceAdjustments, `i_upselling` absent on the stock line) | same |
| 5 | internalInfo | Detail: empty. List row: field **absent** (the list never returns internalInfo, so a detail call is needed to read the note) | same |

Rik, 2026-12-10: real Pickup orders are **always online orders that were already paid online**; no other route exists. Consequences: (1) test order 11906599 (backend, transfer, PAYPENDING) is not representative for status, payment handler or vendorType; (2) a real Pickup order will be paid (expected status 9 COMPLETED with an online payment handler) and the list cannot tell "to collect" from "collected", so the collected state must live in our own store; (3) the expected `vendorType` for an online sale is not yet seen through the API: that needs one real or test online order (shop not live yet).

### Internal note test on Rik's test order 11906599 (2026-12-10 ~16:30 UTC, Rik's direct OK "doe alles wat je nodig vind op de test order")

| Step | Call | Result | Evidence |
|---|---|---|---|
| Pre | `GET /v2/order/11906599` | internalInfo "" (customer 6736797, status 4) | req 6b15d6d7b8b1436b93b1bf958f637d91 |
| Write A | `PATCH /v2/order/11906599/flags {internalInfo:"TEST-PICKUP A: Tom's note & <b>x</b>"}` | 200, `changeLog:[{type:internalInfo, old:"", update:...}]`; read back **HTML-encoded**: `Tom&#39;s note &amp; &lt;b&gt;x&lt;/b&gt;` | req 7e6b37a7d3124d5295874dc5861a0f70, 3231122464454a89925c7491e6c0d446 |
| Write B | same, `"TEST-PICKUP B"` | 200; read back exactly "TEST-PICKUP B": **A is gone, so the write replaces** | req 7779c3586d884fb2bea31d5c8fdb46d5, 7d1cfe75fcb9487281f4c09da88a1783 |
| Append by read-modify-write | old + `\n[Pickup 2026-12-10 17:30] 1x Hat \| Blue collected by TEST-host` | 200; newline kept, both lines present | req f75a31e1bdd54847a0fc617b5a79204c, 0c83325394644a7b89f1deedf040d7ba |
| Double-encoding check | write "TEST A & B", read back `&amp;`, write that raw + "\nline2" | read back `TEST A &amp;amp; B\nline2`: **writing back without decoding corrupts the note** | req d9e154ead74f42a189021c8bb5292fee, bdd54b72c9c34398910a404b7a355335, 7a543e4ac7a74bcda580ae2c3e276e14 |
| Restore | `internalInfo:""` | note empty again (verified) | req eda12c15ad8047e58812bf513757ad6a |

Conclusion for the app: `PATCH flags` **replaces** the note. To add a Pickup line without losing staff notes: GET the order, **HTML-decode** `internalInfo` (`&amp; &lt; &gt; &quot; &#39;`), append a line, PATCH the whole text. The response `changeLog.old` shows the value it overwrote, which can be used to detect a concurrent edit (compare with what was read). Needs EDIT-BOOKINGS (present). Cancelled orders refuse it (409). The order itself was not otherwise changed (status 4, no mail flag touched). Side note: "Hat | Blue" (sku 238753, category 5542) has hasStock true, totalStock 14; whether this unpaid order already lowered that stock is not known (no earlier reading).

### Upsell example search (2026-12-10, read-only)

Rik, 2026-12-10: Pickup orders will come from **Quinbook's own upsell in the booking flow**, and every such order is tied to a booking date and time. Search: `GET /v1/Slots/calendar/{dd-MM-yyyy}` for each day from 2026-10-11 to 2027-02-08 (121 days, 4960 slots), checking `hasUpselling` (documented: true when the booking's order has an OrderItem with PriceAdjustment type `upselling`). Result: **0 slots with hasUpselling true** (first req ebe6eeeed1dd40ceba919da5fbc85312, log p1-upsell-search.jsonl). The two earlier merch-plus-booking orders (11265214, 11223241) were added by staff at the desk, not through the upsell flow. Conclusion: no real upsell order exists yet, so the exact markers (PriceAdjustment `upselling` on the line, `hasUpselling` on the slot, `vendorType` for online) are documented but not yet seen. Expected shape: one order holding a `ticketpools` line (slotStart = booking time) plus `stockitems` lines, paid online. The Pickup list can then use `GET /v2/order?dateField=serviceAt&dateFrom=..&dateTo=..` per day, and the slot calendar's `hasUpselling` flag can point to which bookings carry an upsell. To confirm the markers: one upsell booking through the real booking flow (Rik, when the upsell is configured), then a read.

### Removing item TEST-VOUCHER (2026-12-10, Rik: "Verwijder TEST-VOUCHER ook maar")

The API has no write or delete endpoint for stock items: the only stock route is `GET /v1/Stock/{language}`, and the DELETE routes cover only coupons, hooks, slots and carts (doc structure, checked 2026-12-10). The API cannot remove the item; Rik deletes or deactivates sku 238525 in the Quinbook backend. After that, a catalogue read can confirm it is gone.

## Special link research (2026-12-15, read-only, api.quinbook.com, API build 1.02.20261214.243)

Plan: docs/plans/special-link.md (orchestrator branch). Docs source: `GET /v1/doc/structure?language=en` (94 endpoints, saved in the scratchpad). No writes.

| # | Question | What was tried | Result | Evidence | Conclusion |
|---|---|---|---|---|---|
| 1 | Can a hidden item ("not visible online") be sold online, for one guest, at a fixed price, through a Quinbook checkout, payment link or API cart? | Docs of `POST /v2/order/cart/items`, `POST /v2/order/cart/{id}/checkout`, `GET /v2/order/cart`; searched the docs for payUrl/paymentUrl/paymentLink/checkoutUrl/orderLink/shopUrl/deeplink; catalogue read; our own TEST-VOUCHER sales | **Through the API: yes, proven.** The six Beurs voucher items and TEST-VOUCHER are `visibleOnline:false, visibleOffline:true`; our API cart, checkout and payment sold TEST-VOUCHER at its fixed price (orders 11903446, 11904022). **A Quinbook-hosted payment link or guest checkout URL: none in the docs.** No endpoint or field returns a payment URL. `CheckoutResponseDto` has only iOrder, iCustomer, iInvoice, ticketIds, total. Carts belong to the authenticated (API) user, not to a guest. `POST /v2/order/{id}/payments` accepts **offline handlers only** (onsite, transfer, pos_*), so an online payment cannot be recorded as stripe/payrexx through the API. The only "hidden until code" feature is `accessCode` on **ticket pools** (rooms), described as handled client-side by the shop UI. The docs do not describe it for stock items | catalogue req in p1-speciallink-reads.jsonl; checkout/payment docs; sale request ids in the TEST-VOUCHER sections above | Quinbook cannot give the guest a pay page for a hidden item. Working pattern (already used in production by the booking portal, `src/lib/topup-payment.ts`): **our own page and our own online payment** (Stripe Checkout there; for us Stripe or a SumUp online checkout, sumup stream to confirm), then API cart, checkout and `POST payments` with handler `transfer` and the PSP reference. The price comes from the item, so a hidden 85% item works; no price override is needed |
| 2 | Can the link or cart expire, or be limited to one use? | Docs of cart and checkout DTOs; `GET /v2/order/cart` | Carts have `expiresAt` (seen about 3 days earlier), but **no request field sets it**. `GET /v2/order/cart` lists only the API user's own open carts (now empty). Checkout has `nonbinding` + `nonbindingExpire` (a reservation that expires), but no link. `Idempotency-Key` on checkout (24 h replay) prevents double orders from retries. **The docs say nothing on single-use or expiring guest links** | carts req 0cfc2a6748de45af9fb38b67c1710ec3 | Expiry (about 2 h) and single use must live in **our** link token (Sherlocked OS: issued_at, expires_at, used_at, host). Quinbook only sees the final cart and checkout, made server-side after payment |
| 3 | Is there a "paid" event to log the sale with the host? | `GET /v1/Hooks/triggers`, `GET /v1/Hooks`; docs of Hooks; order and payment fields | Hooks exist (`POST /v1/Hooks` with trigger e.g. `order_payed` and action `webhook_post`; booking-portal notes list order_created, order_payed, order_completed, order_canceld), but every Hooks call needs **ADMIN or 64-SETTINGS: 403 for our API user** (still today). Pollable: `GET /v2/order/{id}` gives status, totalPayed, completed, payments; `GET /v2/order` filters on status and dates | hooks req cc620146c357448f920d926fb402c7a1, bcc9c1358a7d4213a9786b5fba82d754 | With our own payment page, the paid event is **our own PSP webhook**, which is where we write the host attribution, then create the Quinbook order. No Quinbook hook is needed. If a Quinbook hook is wanted anyway: Rik grants 64-SETTINGS (or sets the hook up in the backend) |
| 4 | Can Quinbook mail the guest a custom link or custom text? | Docs of `resend-confirmation`, `resend-invoice`, checkout, flags | Checkout with `silent:false` sends the standard order confirmation (the template Rik edits) with the coupon PDF. `POST /v2/order/{id}/resend-confirmation` takes **no body** (no custom text). `resend-invoice` can override the recipient only. `invoiceInfo` is printed on the invoice (free text), `customerInfo` and `internalInfo` are not shown to the guest. **No endpoint sends a free mail or a mail with a custom link**; the docs are silent on per-order mail text | doc structure | The special link itself must be sent by us (Resend, SMS or QR at the desk). After payment, Quinbook can send the normal confirmation and voucher PDF (`silent:false`) |

Overall: Quinbook works as the order and voucher backend (API cart and checkout of the hidden 85% item, payment booked as `transfer` with the PSP reference). The guest-facing link, the 2 h expiry, single use, the online payment and the host attribution all belong to our side. Same pattern as the booking-portal top-up. Open: which PSP (Stripe or SumUp online checkout, sumup stream), and whether a `transfer`-booked payment is acceptable for the books (accountant).

### Special link, addendum (2026-12-15, after Rik's answers: vouchers only, 2 h, several vouchers per checkout, only guests with a booking today, mail from our own system, checkout preferably through a Quinbook shop)

| # | Question | Result | Evidence | Conclusion |
|---|---|---|---|---|
| 1b | Checkout through the **Quinbook shop** (guest-facing web shop) for hidden items? | The API docs only cover the REST API, not the web shop front end. Items with `visibleOnline:false` (all Beurs vouchers) are by definition not listed in the online shop. The only documented "hidden until code" is `accessCode` on **ticket pools**, handled client-side by the shop. Nothing comparable is documented for stock items, and no shop deep link with a preselected item is documented | doc structure, catalogue read (p1-speciallink-reads.jsonl) | Through the Quinbook shop it can only work if the 85% vouchers become `visibleOnline:true`. Then anyone in the shop can buy them, without a 2 h or host restriction. **Docs are silent** on hiding stock items behind a code or link; to know for sure, Rik can ask Quinbook support. The API route (our page + our payment) is the only proven way to keep them hidden |
| 1c | Several vouchers in one checkout | Proven shape: one cart takes several `POST /v2/order/cart/items` lines (or one line with quantity > 1); checkout issues one coupon per unit (`issuedCoupons`). Our tests used 1 unit only | sale request ids above | Supported; multi-unit issuance not yet tested live |
| 5 | Can a checkout carry our reference (host id or token) that comes back on the order? | Checkout accepts `internalInfo` (string), `customerInfo` (JSON string) and `invoiceInfo`; `POST /v2/order/{id}/payments` accepts `reference` | **Proven:** our checkout `internalInfo` "TEST-VOUCHER template test 2 (Rik OK 2026-12-10)" came back on `GET /v2/order/11904022`, and the payment `reference` "TEST-NO-REAL-MONEY" came back in `payments[]` | **Yes, through the API.** Recommended: put the link token and host id in the payment `reference` (e.g. `SL <token> host <id> <PSP id>`) and in `internalInfo`. Note: `internalInfo` is only in the order detail, not in the list rows, and staff can overwrite it. `invoiceInfo` would print on the invoice, so do not use it. Through the Quinbook **web shop** the docs show no way to pass a reference (silent) |

Rik, 2026-12-15: "API-route is prima". The special link uses the API route (our page + our online payment, then API cart, checkout and payment with the host and token reference), not the Quinbook web shop. Open: PSP choice (sumup stream), accountant OK on payments booked as `transfer`.

## Variable voucher research (2026-12-15, read-only; Rik's decision per orchestrator: credit = rack rate, min EUR 100, whole euros; guest pays 85%; 9% / tax group 13136; commission applies)

Context7 has no Quinbook library ("No libraries found"); the source is Quinbook's own `GET /v1/doc/structure` (build 1.02.20261214.243) plus live reads.

| # | Question | What was tried | Result | Evidence | Conclusion |
|---|---|---|---|---|---|
| 1 | Which cart field sets the value of a free-input voucher, and does the order or coupon carry it? | Docs of `POST /v2/order/cart/items` and `StockItemDto`; catalogue read; two real online orders of the existing variable gift card | `StockItemDto` has `digitalType` (`VARIABLE` for variable value), `digitalMin`, `digitalMax`, `digitalSteps`, `digitalFreeInput` ("customer may enter a free-form value within min/max"). The cart item has no dedicated value field; the docs list `attributes` as "Optional JSON attributes (language, nopicture, **digital_value**, etc.)". **Live proof from real sales of "Gift Card Custom Amount" (sku 167076, VARIABLE, min 25, max 500, steps 1, tax group 13136):** order 11865193 line attributes `{"digital_value":30.0}`, unit price 30, VAT 9%, issued coupon 4563889 `amount` 30; order 11860846 `digital_value` 159.0, unit price 159, coupon 4558888 `amount` 159. Both `vendorType:"online"`, payment `stripe_ideal` / `stripe_card` | stock req c4ceb5d36e004332bc930a217fbe50f0; orders 97f99a526efc4e3580d107a89ce77a0d, 1dcc635ef6fd42f8bdefaf78c2dedfb9, ff93deb7845943e5bea4e62d0d6577b8, c6fa21ec61ca4c28999dd20f91a52881 | The value travels as `attributes.digital_value` on the cart line and comes out as the coupon `amount`. For a VARIABLE item the line price defaults to the value (price 0 + value); our 85% price is set with `manualAdjustment` (proven 2026-12-08 as an absolute line price). **Not yet proven via the API:** that an API cart honours `attributes:{"digital_value":209}` (the shop front end did it in the examples), and that `manualAdjustment` does not change the coupon value. Test plan below |
| 2 | Can a free-input item be created by API? | Docs: all stock routes | Only `GET /v1/Stock/{language}` exists; no POST/PUT/DELETE for stock items | doc structure | **Backend only.** Rik creates the TEST item |
| 3 | Test plan | see below | | | |
| 4 | Fallback B: item "Vrij bedrag 9%" (sku 238996) + `POST /v1/coupons/cash` | Catalogue read; earlier sections (Q1, Q4, 2026-12-08) | 238996: GENERIC, price 1.00, tax group 13136, offline only, no category, `generateDocument:false`. Cash coupon creation by API proven earlier (permission ADD-CASHCOUPONS, now granted); a bare cash coupon has **no sale price or VAT at sale** in Quinbook ("manual" voucher, valued at face value in the voucher inventory), so the 85% revenue sits only on the 238996 line | stock req c4ceb5d36e004332bc930a217fbe50f0; sections Q1/Q4 above | Works, but costs: (a) two objects (order line + loose coupon) that we must tie together ourselves; (b) no Quinbook voucher mail or PDF from the order (we send it, `publicUrl` PDF link); (c) voucher reports in Quinbook do not show the sale price or VAT on the coupon; (d) quantity times 1.00 or `manualAdjustment` for the price; (e) more API calls, so more ways to fail halfway. Route A is clearly better if test 1 passes |

### Test plan for route A (only after Rik has created the TEST item; nothing runs without his direct OK)

What Rik sets on the TEST item in the backend (copy the existing "Gift Card Custom Amount" 167076 as a model):
- Name starting with `TEST-`, e.g. `TEST-VARIABLE-VOUCHER`
- Type: voucher (digital), **variable value** (`digitalType` VARIABLE), **free input on** (`digitalFreeInput` true), **min 100**, **max e.g. 1000**, **steps 1** (whole euros)
- Price 0 (the value decides it, we override it with manualAdjustment), **tax group 13136 (9%)**
- **Visible online: off**, visible offline: on, no category (or a hidden one), no stock tracking
- Validity 36 months, like the Beurs vouchers; `generateDocument` on if the voucher PDF should be tested too

Steps (`api.quinbook.com`, every request id logged):
1. Read: `GET /v1/stock/en`, confirm the TEST item fields (VARIABLE, min 100, steps 1, 13136, visibleOnline false).
2. Cart only (no order, no mail; needs Rik's OK as a live write, cart deleted afterwards): `POST /v2/order/cart/items {iSku:<TEST>, quantity:1, attributes:"{\"digital_value\":209}", manualAdjustment:177.65, manualAdjustmentNotice:"TEST-85pct"}` → `GET /v2/order/cart/{id}/calculate` → expect line total 177.65, VAT 9% of 177.65 (14.67), and `digital_value` 209 in the line attributes → `DELETE /v2/order/cart/{id}`. Negative checks, each on its own cart: value 99 (below min, expect a rejection), value 209.5 (not whole, expect a rejection or rounding), no `digital_value` (see what happens).
3. Only with Rik's separate OK: one EUR 1 order: value 100 would cost 85.00, so for a EUR 1 test use `digital_value` 100 with `manualAdjustment` 1.00, checkout `silent:true` to customer 6736797, payment `transfer` with ref `TEST-NO-REAL-MONEY` → read the order and the issued coupon: expect `amount` 100 (not 1.00), sale price 1.00, VAT on 1.00. Then disable the coupon and cancel the order (as done for 11904022).
Pass criteria: coupon value = `digital_value`, paid price = `manualAdjustment`, VAT on the paid price, value below the minimum refused.

### Variable voucher cart test (2026-12-15 ~13:03 UTC; Rik named item id 39129 = sku 167076 "Gift Card Custom Amount" as the test item; carts only, all deleted, recheck 404; no order, no mail)

Item: iStockItem 39129, sku 167076, VARIABLE, min 25, max 500, steps 1, price 0, tax group 13136, visibleOnline **true**, 60 months validity (stock req 6f696d7dbe5c439d954469f58547c982).

| Case | Cart line | Calculate | Evidence | Meaning |
|---|---|---|---|---|
| A | `attributes {"digital_value":209}`, manualAdjustment 177.65 | unitPrice 209, **adjustedPrice 177.65, taxRate 9, taxAmount 14.67, total 177.65** | add 810ac020472b427c999feb5f72085498, calc b582ea87ba964704b5206d567c71200e (first run da220ea2.../f8351702...) | **Route A works in the cart:** value 209 is kept on the line, the guest pays 177.65, VAT 9% on the paid amount |
| B | value 209, no manualAdjustment | total 209 | 715bc392ce7a430a88bd9c2c441777e6, 40596a5210554210809c06fe8f3067be | Without manualAdjustment the guest pays the full value |
| C | value 24 (below min 25) | **line silently dropped: items [], total 0**; the add call itself returned 200 | e3a884de98b848cc95f3e784c0eb9ea1, c8035582e47e432e866fc8c6763aabd1 | No error: the app must check min itself and must check that calculate still holds the line |
| D | value 209.5 (steps 1) | accepted, total 178.08 | 374b2206cf9348b09667fd95711e70f4, ad967e6d493d49fba933a7cf7a359140 | Steps are **not** enforced: the app must round to whole euros |
| E | value 600 (above max 500) | line silently dropped, total 0 | 23a31f36ff2d4656b93a0b17a4ab85b7, eb105a58c7fe4b1eb199462de0ffedd2 | As C |
| F | no value, manualAdjustment 1 | unitPrice 0, total 1 | d1a102a98f0d420dbde7694ebddbfb76, c4bcc803213b40b28b178ece0fbee665 | Dangerous: guest would pay for a 0-value line. The app must always send digital_value |

Not yet proven: that checkout issues a coupon with `amount` = digital_value when manualAdjustment is set (expected, as in the real web-shop orders). Next step, needs Rik's OK: one order on this item with digital_value 100 and manualAdjustment 1.00, `silent:true`, customer 6736797, payment `transfer` ref TEST-NO-REAL-MONEY, internalInfo `TEST-variable-voucher`; read the coupon; then disable the coupon and cancel the order. Note for production: the real item is visible online with min 25 and 60 months; the desk item needs min 100 and Rik's validity, so a separate hidden item (or changed settings) will be needed.

### Variable voucher order test (2026-12-15 ~13:05 UTC, Rik's direct OK "ja"; sku 167076; cleaned up)

| Step | Result | Evidence |
|---|---|---|
| Cart + calculate | value 100, manualAdjustment 1.00 → unitPrice 100, adjustedPrice 1.00, VAT 0.08, total 1.00 | 5020ee57be7c4a669dad97b1d767a65b, 34a408da07074c349ce8dc433d6ee666 |
| Checkout (`silent:true`, customer 6736797, internalInfo TEST-variable-voucher) | order **11936017 / 01905170.00027675** | 25d32be48d024843a63e19e7ca297eb8 |
| Payment `transfer` 1.00, ref TEST-NO-REAL-MONEY | totalPayed 1, completed | b65a91f7d47f4fed9aadd59396a5e8be |
| Order read | status 9, total 1.00, **totalTax 0.08**, line unitPrice 100, totalPrice 1, taxRate 9, attributes `digital_value 100.0, manual_adjustment 1.00` | 872002adddbd4b9db63ea491fb6ac7d8 |
| Issued coupon | **4590325, amount 100**, valid until 2031-12-15 (60 months, item setting) | same |
| Coupon in cash list | discountAmount 100, iTaxGroup 13136, soldTaxRate 9, **soldPrice 100, soldPriceNet 92** | b80f77ce84bc4a889578fa861065a279 |
| Cleanup | coupon disabled (200), order cancelled (200), post status 8, totalPayed 0 | 2ce4a9abb5654568b8a91c2035373226, 7e238fa5bf994c27b8d90aec5e629e01, 96bd7c40599341b9a38ba9dd49992988 |

Conclusion: **route A works end to end.** The coupon value comes from `digital_value` (100) and the guest pays the `manualAdjustment` price (1.00), with order VAT on the paid amount (0.08). **One catch for bookkeeping:** the coupon records `soldPrice` 100 (the face value), not the 1.00 actually paid, whereas the fixed-price Beurs voucher route earlier recorded soldPrice 0.85 for a 1.00 value. So with manualAdjustment, Quinbook's voucher inventory and redemption reports value the coupon at full face value. Order and invoice revenue are correct (1.00, VAT 0.08). Whether this matters (VAT on redemption, voucher liability report) is for the accountant. Possible fix: ask Quinbook to take the adjusted line price into soldPrice, or accept it and report sales from orders, not from the coupon list. Test data left: none (order 11936017 cancelled, coupon 4590325 disabled; carts deleted).

## Customers: walk-in contact (R2) and voucher to another email (R3) (2026-12-15, research read-only so far)

| # | Question | What was tried | Result | Evidence | Conclusion |
|---|---|---|---|---|---|
| C1 | Is there an endpoint to create a customer or contact? | All 94 documented endpoints (`GET /v1/doc/structure`, build 1.02.20261214.243) | **No.** The only contact route is `GET /v1/Contact/search`. A customer is created **by checkout**: `CheckoutCustomerDto.iCustomer` is "Existing customer ID (null to create new)", with emailAddress, firstName, lastName, companyName, phone, address, country, language. Checkout returns `iCustomer` | doc structure | Creating "Beurs walk-in" means one checkout, i.e. one order. Plan: cart with 1x "Vrij bedrag 9%" (sku 238996, EUR 1.00, issues no coupon), checkout with the new customer data and `silent:true`, no payment, then cancel the order. The customer stays |
| C2 | Find a customer by email | `GET /v1/Contact/search?emailAddress=..&limit=5` and `?name=..`, `?search=..` | **200 for our API user** (LIST-CONTACTS present). Fields returned: iCustomer, firstName, lastName, companyName, emailAddress, phone1/2, address1, city, zip, country, gender, ustId, language. No "Beurs walk-in" exists yet | req 92068eac74424727ab46d8370af03c24, 5c205583272b4d22ba444c5a71e8f6d7, 082f397deb094f57bd0cd248e715dcb9 | Usable for R3. The docs call `emailAddress` a "filter", not an exact match: the app must compare the returned email case-insensitively and exactly, and take the lowest or newest iCustomer when several match |
| C3 | Duplicate handling | Docs | The search description says to look up the customer "before checking out a cart, so the order is attached to the known contact **instead of creating a duplicate**". So checkout with `iCustomer:null` very likely creates a new contact even when the email exists. **Not tested** | doc structure | R3 must always search first, then checkout with `iCustomer` if found, else with customer data |
| C4 | Newsletter / marketing opt-in on the new contact | Docs of CheckoutCustomerDto and contact search | **No newsletter or opt-in field** in the checkout customer DTO or the search result. The booking-portal notes mention `newsletter_seller` in webhook payloads, so Quinbook has such a flag, but the API does not show or set it | doc structure | Cannot be set or verified via the API. With `silent:true` Quinbook sends no order mail. Whether Quinbook marketing could pick the contact up is unknown: use an address that cannot reach a guest, and Rik checks the contact in the backend once |

### Walk-in contact options and customer lookup (2026-12-15, read-only; Rik: "onderzoek eerst wat de beste mogelijkheid is")

| # | Question | What was tried | Result | Evidence | Conclusion |
|---|---|---|---|---|---|
| W1 | Does a house, desk or walk-in contact already exist? | `GET /v1/Contact/search?search=` sherlocked, kassa, balie, walk, beurs, desk, anonym, anoniem, pos, gast, guest, house, intern | All 200 with 0 results | req eb0cdb7571b6419eb453835bf6139491 … c30cf597a4414f9386fca0eae8057957 | See W2: this search is not reliable |
| W2 | Does contact search work at all for our API user? | Same endpoint for the **known** test contact 6736797: by name, company, `search`, exact `emailAddress`, and with no filter | **Always 200 with an empty list**, also with no filter at all | req 3a1896d60a0f4b158c61276bcbc3121b, 1fc7e5c88a8d4c25b599ab26b5ced6c8, 856cea29065846ca8e5d5ded042feddf, dfd93214136541b2a4eb637844b23d99, 6bfcd31298e04e9a87b1557612575114 | `GET /v1/Contact/search` **returns nothing for our API user** (probably the CRM module or a permission subset; the docs say "LIST-CONTACTS or EDIT-CONTACTS (CRM module)"). Not usable for R3 as it stands |
| W3 | Can a customer be found by email another way? | `GET /v2/order?search=<email>` (documented: search covers customer name, order number, email) | **Works:** 9 orders found for the test contact's email, all with iCustomer 6736797; 8 rows with an exact email match | req 7c16f1b8cb3d4b318cb6f68ac67a9a7b | R3 lookup: order search by email, keep rows whose `customer.emailAddress` matches exactly (case-insensitive), take that `iCustomer`. Customers who never ordered cannot be found this way and are created by checkout |
| W4 | How are desk-only sales booked today? | Scanned the 1,000 newest orders since 2026-09-01 for orders without a booking line | No shared walk-in contact. Each such order sits on its own real customer (cancellation fees, online gift cards), apart from our own tests on 6736797 | req in p1-walkin-research.jsonl | Nothing to reuse; a dedicated contact must be created |

**Options for the walk-in contact**
1. **Recommended: a dedicated contact "Beurs walk-in" on a Sherlocked-owned mailbox** (for example a `kassa@` or `beurs@` alias that lands with Sherlocked). It is created by one checkout (1x Vrij bedrag 9%, `silent:true`, no payment), and the order is cancelled right after. If Quinbook ever mails it (resend, invoice, marketing), the mail reaches Sherlocked, never a guest.
2. Same, but with **no email address**. Then Quinbook cannot mail at all, but the docs do not say whether checkout accepts a customer without an email (it might be refused or turned into an anonymous customer). Testing it costs one more order.
3. Re-use Rik's test contact 6736797: **not recommended**, because it mixes test and real sales in the reports.
Rik picks the address. Nothing has been created.

### R3 live proof: voucher to another email (2026-12-15 ~18:45 UTC; Rik approved the test address, his Gmail with a +sherlocked-test suffix)

| Step | Call | Result | Evidence |
|---|---|---|---|
| Lookup before | `GET /v2/order?search=<email>&dateFrom=2020-01-01&dateTo=2027-12-31` + exact email filter in code | 0 rows: not a customer yet | req 88b16512c6474bdb81d0a481fe645461 |
| Cart | `POST /v2/order/cart/items {iSku:238525 (TEST-VOUCHER), quantity:1}` | cart 25135 | req 8fdfc409e841402aac52e47636b3b393 |
| Checkout = create customer | `POST /v2/order/cart/25135/checkout {customer:{firstName:"TEST-R3", lastName:"Voucher", emailAddress:<email>, language:"en"}, paymentHandler:"onsite", internalInfo:"TEST-R3 …", silent:false}` | 200 `{iOrder:11938021, iCustomer:7373968, total:1}`: **new customer created by the checkout** | req 017ad991cf054b31b6c580a117c98490 |
| Payment | `POST /v2/order/11938021/payments {amount:1, paymentHandler:"transfer", reference:"TEST-NO-REAL-MONEY"}` | totalPayed 1, completed | req bc2fce2ddc1e40abb7558f757e3a3f3f |
| Read | `GET /v2/order/11938021` | order 01905170.00027682, status 9, silent false, iCustomer 7373968, customer TEST-R3 Voucher, language en; coupon **4594114** amount 1 | req 6eb4907c68ce4cffa0fe6710944ec91d |
| Lookup after | same search | 1 exact row, iCustomer 7373968 | req eb162ff60bbd42aba707e0032e97cb40 |

Open: (a) Rik confirms the confirmation mail with the voucher PDF arrived at the +test address; (b) the duplicate check (a second checkout with `iCustomer:null` and the same email: does Quinbook reuse 7373968 or create a new contact?) needs one more order and Rik's OK; (c) cleanup: cancel 11938021 and disable 4594114 after (a). Customer 7373968 stays (there is no delete endpoint).

R3 follow-up (2026-12-15, Rik: "Mail binnen, ruim op"): **the confirmation mail with the voucher PDF arrived at the +test address**, so R3 is proven end to end. Cleanup: coupon 4594114 disabled (req f6b1a465d5d04bdcb2bdd7a36cb81f53), order 11938021 cancelled (req 3404a1c9fe9e4eb9ae5c7f78a73971ed; post status 8, totalPayed 0). Test data left: customer 7373968 "TEST-R3 Voucher" (no delete endpoint; Rik can remove or anonymise it in the backend), item TEST-VOUCHER 238525. Still open: the duplicate check (second checkout with the same new email) and the walk-in mailbox.

## Walk-in contact verified (2026-12-16, Rik's direct OK in this session)

Rik created the contact by hand (beurs@sherlocked.nl, CRM id 7375849). Proof that the CRM id is the checkout `iCustomer`: cart 1x Vrij bedrag 9% (238996) → `POST checkout {customer:{iCustomer:7375849}, silent:true}` → order **11940895** (01905170.00027692), response `iCustomer 7375849`. The order shows customer "Beurs walk-in", email b***@sherlocked.nl, silent true. Cancelled without payment (refundMethod none, status 99). Request ids: add 9f0f0cfe3b2147f8a21344f7ae76aac9, checkout 968446b97566429fac9d61f5684946a8, read 4e6c984e54ba44feae6b971b30d31b05, cancel c13c93114a8e49b7a941004eabb54e14, post 61139ed4d134492984d18c3dc0293ce4. **Conclusion: QUINBOOK_WALKIN_CUSTOMER_ID=7375849 is correct.**

## Players live proof: add a player exactly as the app does (2026-12-16, Rik's direct OK "Ja, test Players")

Test booking on Rik's test contact 6736797, The Architect, Wed 2027-02-10 10:00 (slot def 22661704, Weekdays pool 67371, sku 214764), silent, internalInfo TEST-PLAYERS, fake payments only.

| Step | Call | Result | Request id |
|---|---|---|---|
| A1–A4 base booking | cart 3 players → calculate 149 → checkout silent → payment transfer 149 ref TEST-NO-REAL-MONEY | order **11940904**, paid 149, status 6 | 0cc9e529…, a3c69e02…, b5da2fc7d90e4c9fb20aa934e4c4e4a1, a693bd06… |
| B1 | `GET /v2/order/11940904` | line sku 214764 at slotStart 2027-02-10T10:00:00, qty 3 (= quoted "from"), totalPayed 149, iCustomer 6736797 | 5e1eb7fda51f47bca3c87f9e1e40f2e5 |
| B2 | `POST /v2/order/11940904/to-cart` (empty JSON body) | cart 25186, item 45325, sku 214764, qty 3, same slotStart | bce32cfd293a4e77927821a1932c6988 |
| B3 | `PATCH /v2/order/cart/25186/items/45325 {quantity:4}` | qty 4, sku unchanged | 6b1e4459b833461480efe453bcd3e866 |
| B4 | `GET .../calculate` | total 159; delta = 159 − 149 = **10** (3p 149 → 4p 159, Architect weekday) | 99c4d2cc51854e03bd6a26c13c168ae5 |
| B5 | `POST .../checkout {iOrder:11940904, customer:{iCustomer:6736797}, silent:true, internalInfo:"TEST-PLAYERS aftersales players +1 …"}` with `Idempotency-Key` | successor **11940907**, total 159 | ffeda3b68872460a910096fd79a1a229 |
| B6 | `POST /v2/order/11940907/payments {amount:10, paymentHandler:"sumup", reference:"TEST-PLAYERS-NO-REAL-MONEY"}` | totalPayed 159, completed; payments 149 + 10 (the base payment carried over) | 60d0bd3e29814d69be5d48118834718c |
| B7 | `GET /v2/order/11940907` | status 6, silent true, qty 4, total 159, totalPayed 159 | fdd5f2f1657d4b5280beafe7d067a5a7 |
| B8 | `GET /v2/order/11940904` | base order now cancelled:true (adopted by the successor) | 1ae2827b54ac41e1bde092e14267f581 |
| Cleanup | `POST /v2/order/11940907/cancel {refundMethod:"onsite", reason:"TEST-PLAYERS cleanup"}` | status 8, totalPayed 0, cancelled; slot 10:00 back to `mask` (free) | 1912284fd92a4cfda85f7948d0a365b9, 69b1dcb8ba2d436d86c8203b60b46d22, f42a02e110c6492aab2328feed7cedfb |

Conclusion: the app's Players sequence works as specified. The `sumup` handler is accepted on `POST payments`, the successor carries the earlier payment, and the base order is closed by the adoption. Not exercised: the 409 V2_ORDER_CHANGED / ERR_9999 retry path and an Idempotency-Key replay. No mail was sent (silent). Test data left: none beyond cancelled orders 11940895, 11940904, 11940907.

Tooling: `scripts/phase0/lib.mjs` `api()` now accepts `opts.headers` (used for `Idempotency-Key`).

## Invoice to someone other than the booker (2026-12-16, read-only)

| # | Question | What was tried | Result | Evidence | Conclusion |
|---|---|---|---|---|---|
| I1 | Does the `silent:false` confirmation mail include the invoice? | Earlier live mails (2026-12-06 order 11889196; 2026-12-10 and 2026-12-15 test sales), docs | The mail Rik received is the generic booking confirmation ("Thanks for your booking!", order number, item lines with the paid price, voucher code) plus the **voucher PDF**. No invoice PDF was reported as an attachment, and the docs do not say the confirmation carries the invoice. Quinbook does create an invoice per order: our cancelled test orders left an invoice and a credit note in the books | quinbook.md "Update 2026-12-06", R3 follow-up | Not proven either way whether an invoice PDF is attached; on the evidence so far, **only the confirmation and the voucher PDF**. Settle it in the live test below |
| I2 | Can an order's invoice be sent to a chosen address afterwards? | Docs `POST /v2/order/{iOrder}/resend-invoice` | **Yes, documented:** body `{recipient:"external", emailAddress:"…"}` sends the invoice to any address (`"customer"` is the default, `"me"` is the API user). Permission **EDIT-BOOKINGS** (our API user has it). `POST /v2/order/{iOrder}/resend-confirmation` takes no body and goes to the customer only | doc structure `ResendInvoiceV2RequestDto` | This is the route: book the sale (walk-in), then resend the invoice to the buyer's email |
| I3 | Invoice list and PDF download | `GET /v1/Sales/invoices?limit=1`; docs | List: **403, missing 32-SETTINGS ("Accounting", company settings)**. Download `GET /v1/Sales/invoice/{company.index}/download` needs **8192-BOOKINGS ("Open order")**. Order reads show `invoiceInfo` but no invoice number; the docs list `iInvoice`/`iInvoiceIndex`/`invoiceNumber` on other DTOs only. The checkout response's `iInvoice` was null in every test | req 64ace0c714ef4bad901af9a939b387a1 | Not needed for sending (I2 suffices). Needed only if the app should show or download the PDF itself: then Rik grants 32-SETTINGS and/or 8192-BOOKINGS |
| I4 | Company name, address, VAT number on the invoice | Docs `CheckoutCustomerDto`, `PATCH /v2/order/{iOrder}/recipient` | Checkout customer accepts companyName, **ustId** (VAT id), address1/2, zip, city, country, leitwegId. `PATCH /v2/order/{iOrder}/recipient` changes those **on the order only** (merge-patch), with `updateCustomerRecord` (default off) to also change the base contact, and "**triggers an invoice re-creation**" for binding orders. `invoiceInfo` (free text) is printed on the invoice | doc structure | For a walk-in sale: keep the order on contact 7375849, PATCH the recipient fields on that order with the buyer's name, company, VAT id and email (`updateCustomerRecord:false`, so the walk-in contact itself is not overwritten), then `resend-invoice` to `external` with the buyer's email. Untested |

**Proposed live test (needs Rik's OK; TEST data, Rik's own address):** one order on the walk-in contact 7375849 with 1x Vrij bedrag 9% (EUR 1), `silent:true`, payment `transfer` ref TEST-NO-REAL-MONEY; `PATCH /v2/order/{id}/recipient {companyName:"TEST-Invoice BV", ustId:"NL000000000B01", firstName:"TEST", lastName:"Invoice", address1:"Teststraat 1", zip:"1000AA", city:"Amsterdam", country:"NL", updateCustomerRecord:false}`; read the order (recipient changed, walk-in contact unchanged); `POST /v2/order/{id}/resend-invoice {recipient:"external", emailAddress:<Rik's Gmail +invoice-test>}`; Rik checks the PDF (company, address, VAT id, 9% VAT line); then cancel the order (this leaves a credit note).

### Invoice live test (2026-12-16 ~16:18 UTC, Rik's direct OK "Doe de factuurtest")

| Step | Call | Result | Request id |
|---|---|---|---|
| Order on walk-in | cart 1x Vrij bedrag 9% → checkout `{customer:{iCustomer:7375849}, silent:true, internalInfo:"TEST-INVOICE …"}` → payment transfer 1.00 TEST-NO-REAL-MONEY | order **11942902**, status 6, silent, paid 1.00 | ce85b735c6624edea41c57651ac902da, 674fa714e91e4f2c9335d6551860185d |
| PATCH recipient | `PATCH /v2/order/11942902/recipient {firstName:"TEST", lastName:"Invoice", companyName:"TEST-Invoice BV", ustId:"NL000000000B01", address1, zip, city:"Amsterdam", country:"NL", updateCustomerRecord:false}` | 200, `changeCount 7`, changeLog old→new per field (Beurs→TEST, walk-in→Invoice, company/ustId/address set). Read back: order recipient changed, **same iOrder, same iCustomer 7375849, no successor order** | 4ffe937a07fb4e5fb16c82edcb5f7eff, 0066eb8a06c647e5870ba435ee660173, list 7d35f255f9f74fd69785b393e51cdb1a |
| Resend invoice at once | `POST /v2/order/11942902/resend-invoice {recipient:"external", emailAddress:<Rik's Gmail +invoice-test>}` | **409 ERR_9999 "Invoice document is not yet available"**, iInvoice 23599582 | 3e28359cd351488c905d3b498eac7dca |
| Resend after ~15 s | same | **200 `{success:true, iInvoice:23599594}`**: a **new invoice id**, so the PATCH re-created the invoice and the PDF is generated asynchronously | 233f134bb19143a5a0c948427a53576d |

Answers for the app: (1) yes, the invoice is re-created after the PATCH (new iInvoice), but **not immediately**: right after the PATCH, resend returns 409 ERR_9999 "Invoice document is not yet available"; retry after about 15 s (with backoff, a few tries). (2) Neither PATCH recipient nor resend-invoice creates a successor order. (3) resend-invoice works on a `silent:true` order. (4) Players successor: not tested (it would need another booking). Mail content (sender, subject, language, PDF with company, VAT id and 9% line): Rik checks his inbox. Open: whether `updateCustomerRecord:false` really kept the walk-in base contact unchanged (the order shows the patched recipient; the API cannot read the base contact; Rik checks contact 7375849 in the backend). Cleanup after Rik's check: cancel 11942902 (leaves a credit note).

Invoice test follow-up (2026-12-16, Rik: "Klopt, ruim op"): the invoice mail and PDF are correct (company, address, VAT id, 9% VAT), and the walk-in contact 7375849 is unchanged in the backend, so `updateCustomerRecord:false` works. Cleanup: order 11942902 cancelled (req 21b1fbd935bb4c9aaae7c74bc70e263c; post status 8, totalPayed 0; this leaves an invoice and a credit note). Test data left: customer 7373968 "TEST-R3 Voucher" and item TEST-VOUCHER 238525 (backend only).

Invoice PDF as received (Rik, 2026-12-16; file "Receipt_23599594.pdf", sent to his Gmail +invoice-test): title "Invoice", English, Sherlocked logo. Buyer block: **TEST-Invoice BV / Teststraat 1 / Amsterdam 1000AA** (company name and address; **the person's name and the country are not printed**). Seller: Sherlocked International B.V., Damrak 341, Amsterdam, with CoC and VAT NL857334414B02 in the footer. Invoice no. 01905170.00038368, date 16.12.2026, order no. 11942902, date of service 16.12.2026. Line "1 Vrij bedrag 9%, 9,00%, 1,00 €". Subtotal net 0,92 €, 9% VAT 0,08 €, total 1,00 €, "Paid with Payment by transfer 1,00 €", still open 0,00 €. **Buyer VAT id printed as "Ust-Id: NL000000000B01"** (the German label, not "VAT"). Points for Rik: the "Ust-Id" label and the payment wording ("Payment by transfer"; a SumUp payment booked with handler `sumup` will show its own label) are template or settings matters in the Quinbook backend.

Test data removed by Rik in the backend (2026-12-16): customer 7373968 "TEST-R3 Voucher" and item TEST-VOUCHER 238525. **No test data of this stream is left in Quinbook**, apart from cancelled orders with their invoices and credit notes.

### Where "Paid with Payment by transfer" comes from (2026-12-16, read-only)

| Checked | Evidence | Finding |
|---|---|---|
| Which handler the invoice test used | Order 11942902: payment recorded by **this stream** with `paymentHandler:"transfer"` (test script), not `sumup` | The PDF Rik received ("Paid with Payment by transfer") was produced by **our test's `transfer` handler**, so it is not proof that `sumup` prints as "transfer" |
| Handlers on real and test orders | `GET /v2/order/{id}` payments (req 8e0b5aed999647d8ab17c8546a7e661f, c9ecd48d0aab4549911b84ba2682e32b, d17569de1aed48fd8f6f953483e43cc5, 41cc975a7e104d7998e515551d753e3b) | 11943883 (Rik's own sale via the app): `handler:"sumup"`, 10.00, SUCCESS. 11889196 (2026-12-06 test): `handler:"pos_card"` accepted. 11940907: `transfer` + `sumup`. Online orders: `stripe_ideal` / `stripe_card` |
| Docs | `POST /v2/order/{iOrder}/payments`: "Only offline payment handlers are allowed: onsite, transfer, pos_*"; field example "onsite, transfer, pos_card, pos_cash, etc." | Accepted handler values: `onsite`, `transfer`, `pos_card`, `pos_cash`, and (proven) `sumup`. The API docs do not say where the printed label comes from; it is most likely the name of the payment method as configured in the Quinbook backend (the docs show `paymentMethod`/`paymentHandler` fields but no label) |

Conclusion: the app's `sumup` handler is right in substance. What the invoice prints for `sumup` is **not yet seen**. Cheapest check without writes: Rik opens the invoice of his own order 11943883 (paid with `sumup`) in the backend and reads the payment line. If it prints badly, either (a) Rik renames that payment method in the Quinbook backend (payment methods settings; the exact menu path is not in the API docs), or (b) the app sends `pos_card` (documented and accepted on 2026-12-06; its label is also unseen on an invoice).

Follow-up (2026-12-16, Rik): Rik shared the document for order 11943883. It is the **credit note** 01905170.00038374 (for invoice 01905170.00038373), with Tote bag Black - Print Gold at -10.00 and 21% VAT. A credit note has **no payment line**, so the label printed for `sumup` is still unseen (it would be on the original invoice 00038373). The cancellation mail is generic ("We have cancelled your order… refund to the payment method you paid with"). Rik: "It's fine". The payment wording is accepted as is, and no change is needed in the app or the backend.

### Next room on the spot with 15% off: route options A-F (2026-12-28, read-only; orchestrator task, Rik's OK there for read-only only)

No writes: only docs (build 1.02.20261216.179), the sibling repos (rheijmen/sherlocked-quinbook26 at 2da7430, sherlockedteam/sherlocked-booking-portal) and GET calls. Status key: **proven** = we saw it in a live response; **documented** = in Quinbook's API docs or sibling code, not run by us; **not found** = nothing in docs or code.

| Q | Question | What was tried | Result | Evidence | Status / conclusion |
|---|---|---|---|---|---|
| A | Coupon code in a URL for the public booking page or widget | Searched the API docs for widget, couponCode in URLs, voucherCode, discountCode, deep link; searched both sibling repos for shop URLs and widget/embed code | The API docs only cover the REST API. Nothing about the public booking page, the widget or a URL parameter that fills in a code. Only hint: `CouponDto.id` is "opaque hashed ID (MD5) for use in public URLs", purpose not explained. Sibling repos only call `api.quinbook.com` and the seller backend | doc structure; grep of both repos | **Not found.** Only Quinbook support or a test on sherlocked.nl itself can answer. Not needed if we take route B |
| B | Apply a discount coupon via API, then pay with SumUp | Docs of `POST /v2/order/cart/{id}/coupons` and `GET /v2/order/cart/{id}/calculate`; booking-portal script `scripts/spike-chain-no-fee-coupon.ts` | Body `AddCartCouponRequestDto {iCoupon}` (the numeric id, not the code; code to id via `GET /v1/Coupons/find/{code}`). Permission ADD-BOOKINGS (we have it). Calculate returns `coupons[] {iCoupon,totalDiscount,taxFree}` and `couponErrors[] {iCoupon,error}`. The booking portal adds a 10% coupon (iCoupon 4495627) to a room cart exactly this way, then checkout + payment `transfer`. Payment with handler `sumup` after a normal checkout is proven by us (orders 11903446, 11940907) | docs; portal script lines 41-46 | **Documented + used in sibling code; not run by us.** No sign that SumUp differs from transfer here (payment amount = order total after discount), but unproven. Needs live test T1 |
| C | Discount coupon options | Docs of `POST /v1/Coupons/discount` (CreateDiscountCouponRequest), `PUT /v1/Coupons/{id}`, `CouponDto`; GET `/v1/Coupons/discount` (20 rows) | Settable at creation: `discountPercentage` (15) or `discountAmount`; `availableCount` (1 = single use); `oncePerOrder` (default true for %); `validFrom`/`validUntil`; `validSlotStart`/`validSlotEnd`/`validSlotDays` (slot must fall in a window); `iValidCustomer` (only that guest); `alias` (our own code); `description`; tax group. **Not settable by API: room/event restriction.** `validEvents` and `validStockKeepingUnits` now exist, but only in the response DTO ("Empty = all events"); not in create or update. PUT cannot change `availableCount`, `oncePerOrder`, slot or customer restrictions after creation. `provisionCustomer`/`provisionPerc` (commission fields) are read-only too. Live list: 20 discount coupons, 0 with validEvents/SKUs, 0 with provision, 11 at 15% (e.g. 4558777: availableCount 1, oncePerOrder true) | docs; GET discount req `11fed1aae51a40d48f91c51568de0996` | **Documented; list read proven.** A one-off 15% coupon per sale (availableCount 1, short validity, optional iValidCustomer) is possible. Room restriction must come from our app, or Rik sets `validEvents` in the backend on a coupon (backend option not verified). Host attribution: put the host in `description`/`alias` and keep our own iCoupon/iOrder-to-host record; Quinbook has no host field we can set |
| D | Stacking with dynamic or lead-time pricing | GET `/v1/Slots/calendar/{date}` for 28 and 29 Dec (all rooms), ticket pool prices for Architect; docs of `POST /v1/Slots/priceadjustment` | **0 of 90 slots** have a `priceAdjustment`. Architect prices are flat per group size (type `total`, valid until 2075): 2p 149, 3p 149, 4p 159, 5p 169, 6p 179. Docs for priceadjustment have no description (fields discountPerc, discountAmount, filter, slots). Known risks from the portal: (1) May 2026, coupon `G4UMETK8` auto-attached to every new checkout ("ticket #2"; current state unknown); (2) `manualAdjustment` on a line removes the coupon discount (portal note, 6 Dec 2026, order 11884861) | calendar reqs `e5fb9a2ccbc545088743e14bcdaf322d`, `f6fd55550f6b4a3f90e99233f45db4b2`; prices `7c5bb4a26e2946558ff82fbbecbb4b41`; portal `STATUS-2026-05-10.md`, `partial-refund-chain.ts` | **Proven: no dynamic or lead-time pricing active on these days.** How a % coupon combines with a priceAdjustment, and whether the auto-attach coupon still exists, is **not proven**. T1 shows both (calculate lists all coupons that attach) |
| E | GET free slots per room per day with the price for N players | GET `/v1/Slots/event/12943/2026-12-29`, `/v1/Slots/calendar/{date}`, `/v1/Event/12943/ticketpools/67371/prices` | Per slot: `isAvailable`, `freeSeats`, `maxOrder`, `bookCount`, `iTicketPool`, `priceAdjustment`, `start`/`end`. `/v1/Slots/calendar/{date}` returns all rooms in one call. Price for N = the active ticket pool price row with `minOrder = maxOrder = N`. 28 and 29 Dec: Vault, Alchemist, Architect **0 slots available** (Time Crimes, Parlay-1/2 all available). `onlyfree=true` returned 0 slots for Architect on 29 Dec, consistent with fully booked | slots `37ef11b93edd4a7ca80b830dbba5ea86` | **Proven (read).** Two GETs per room per day (slots + prices; prices can be cached). The price is the list price before coupon; the exact payable amount only comes from cart calculate |
| F | Route 3: redeem a just-bought value voucher on a new order; remainder or shortfall | Docs (cart coupons endpoint takes any `iCoupon`, cash too); earlier evidence in this file | Same endpoint as B. Remaining balance stays on the code (Rik's screenshot: value 159, redeemed 149, remaining 10; our sold vouchers have availableCount 100, oncePerOrder false). Shortfall: the cart total after the coupon is what the guest pays (payment `sumup`). Backend setting "different tax rate" = No, so a 9% voucher only works on 9% items (all rooms are 9%). VAT: a voucher with a tax group is deducted from the net total, VAT only on the remainder | sections "Quinbook setting: vouchers and a different tax rate", "Voucher VAT", TEST-VOUCHER sales above | **Documented; not run by us.** Needs live test T2 |

Live tests needed (none run; each needs Rik's OK in this session):
- **T1 (B + D):** create one coupon `TEST-NEXTROOM-15` (15%, availableCount 1, valid 1 day); cart on a free far-future slot of a Beurs room or Sherlock's Brain Fog (Rik 2026-12-28: Time Crimes and Parlay are outside this project; Beurs rooms are full this week); add the coupon; calculate (read `coupons`, `couponErrors`, any auto-attached coupon); then delete the cart. No checkout, so no booking and no mail. Clean-up: disable the coupon.
- **T2 (F):** same cart pattern with a TEST value voucher (EUR 1, sku 238525 is gone, so a new TEST- cash coupon of EUR 10) on a 149 room cart; calculate only; delete the cart; disable the coupon. Optional extension with checkout + EUR 1 SumUp test payment only on Rik's explicit OK.

Rik, 2026-12-28: Time Crimes and Parlay stay out of this project, also for tests. Is a coupon needed at all? DECISIONS.md (2026-12-28) fixes route 2 (host books, guest pays on the Solo) but not how the 15% is applied. stream/upsell section 8.3 recommends a one-time coupon per booking (option A) and keeps `manualAdjustment` on the room line (option C) as a coupon-free fallback. Neither is proven on a room line. Coupon-free test T0: cart on a far-future Beurs slot, `manualAdjustment` = 85% of the line, calculate, delete the cart (no coupon, no booking, no mail).

Rik, 2026-12-28 (in this session): the 15% for route 2 is applied with a **one-time coupon per booking** ("Eenmalige coupon"), option A of stream/upsell 8.3, not with a line price. Proof still open: T1 (coupon create + add to cart + calculate on a far-future Beurs slot, no checkout), waiting for Rik's OK.

### T1: one-time 15% coupon on a room cart (2026-12-28 ~18:01 UTC, Rik's direct OK "Doe test T1"; cleaned up)

Slot: The Architect, Wed 10 Feb 2027 10:00 (iEventSlot 22661704, sku 214764, no priceAdjustment), 4 players. No checkout, no booking, no mail.

| Step | Call | Result | Request id |
|---|---|---|---|
| Open carts before | `GET /v2/order/cart` | 0 open carts (script stops if any exist, so app carts are never touched) | 7cceb5ce0e5e479e805b680692002c0a |
| Create coupon | `POST /v1/Coupons/discount` {15%, availableCount 1, oncePerOrder true, valid now to +24 h, iValidCustomer 6736797 (Rik's test contact), alias TEST-NEXTROOM-15} | 200, **iCoupon 4627333**, code shape 8 chars, perc 15, availableCount 1, oncePerOrder true, iValidCustomer 6736797 | 7b1066974b554a78ac93e06a982459c8 |
| Add room to cart | `POST /v2/order/cart/items` | 200, cart 26275, no coupon auto-attached | c9c694fd68b9452a9f2dfef11903755e |
| Calculate without coupon | `GET /calculate` | total **159.00** (4p), totalDiscount 0, coupons null, VAT 9% | 058e1d87a72e4d729524a2fb2768323d |
| Add coupon | `POST /v2/order/cart/26275/coupons {iCoupon}` | 200, coupon listed on the cart | 747ad32017194ae7a7ae5461e396ed2e |
| Calculate with coupon | `GET /calculate` | total **still 159.00**, coupon totalDiscount 0, line `couponErrors: [{iCoupon 4627333, error 64}]` | a602d2b45c9a452a927fcdc79d2ac384 |
| Delete cart | `DELETE /v2/order/cart/26275` | 200; open carts after: 0 | 0934b5ef3de24fd5ad9548e41bec4b6a, ab988b05c95542a1b75af104ccf4262e |
| Disable coupon | `POST /v1/Coupons/4627333/disable {disabled:true}` | 200; read-back disabledAt set, usedCount 0, orderCount 0 | 5827908424524e2b8ff1406cd14bca15, ffd8be426aad40909c329849df000a90 |

Proven: a 15% one-time coupon can be created by API and attached to a room cart; no other coupon auto-attaches (the May 2026 auto-attach issue did not show). **Not proven: the 15% being applied.** Quinbook refused it with coupon error **64**, which is not documented. Most likely cause: `iValidCustomer` (the cart has no customer until checkout, so a customer-bound coupon cannot match yet). Not verified. Next test T1b: the same with a coupon **without** iValidCustomer (company-wide, still 1 use, 24 h); if that applies 15%, error 64 = customer binding, and the app drops iValidCustomer (single use, short validity and the app-built cart still protect it). Needs Rik's OK. Left over: coupon 4627333 (disabled), nothing else.

### T1b: the same with a company-wide coupon (2026-12-28 ~18:05 UTC, Rik's direct OK "Doe test T1b"; cleaned up)

Same slot (Architect, 10 Feb 2027 10:00, 4p) and script as T1, only `iValidCustomer` left out.

| Step | Result | Request id |
|---|---|---|
| Open carts before | 0 | 9f1c9fb1abaa4b3d8ad1c04ece381f7d |
| Create coupon | 200, **iCoupon 4627336**, 15%, availableCount 1, oncePerOrder true, valid 24 h, `iValidCustomer` filled in by Quinbook as **1905170 (the company)** = company-wide, alias TEST-NEXTROOM-15B | eaeeee1c098a4a3e8995f68fd703dce7 |
| Add room to cart | 200, cart 26278, no coupon auto-attached | 215948a1bdc5452ebff4cfd80912c42d |
| Calculate without coupon | total 159.00, discount 0 | 7b922119f3eb4bbbac462300a4fdaba5 |
| Add coupon | 200, listed on the cart | db64d2507ff84fec8f076d753fd8cb64 |
| Calculate with coupon | **total 135.15, totalDiscount 23.85 (exactly 15% of 159.00)**, coupon totalDiscount 23.85, taxFree false, line VAT 9% = **11.16** (on the paid 135.15), no couponErrors | 2785d7cbf62b427183d906f6c151d048 |
| Delete cart | 200; open carts after 0 | 04878770c7c446838f367cc901f7c413, 91b1d95a6188433f93328e19254f756d |
| Disable coupon | 200; read-back disabledAt set, usedCount 0 | 9971705345474a8d8fa5d59afdab06fc, e5c4dd54893d4eb986c33d83dfc0430c |

Proven: a one-time company-wide 15% coupon applies on a room cart; Quinbook computes 15% off the list price and VAT on the paid amount. Together with T1 this shows **error 64 = the customer binding** (`iValidCustomer` set to a guest while the cart has no customer yet); the only difference between the runs was that field. So the app must **not** set `iValidCustomer`. Protection stays: availableCount 1, oncePerOrder, short validity, the app builds the cart itself, and the code is never shown to the guest.

Still not proven (needs a checkout, so a real booking): that the discount survives checkout with the customer on the order, and a SumUp payment of the discounted total. Also not tested: a slot that already has a `priceAdjustment` (stacking). Left over from T1/T1b: coupons 4627333 and 4627336, both disabled and unused; nothing else.

### T3: real test booking with the 15% coupon, through checkout (2026-12-28 ~19:17 UTC, Rik's direct OK "Doe de echte testboeking met afrekenen"; cleaned up)

The Architect, 10 Feb 2027 10:00 (iEventSlot 22661704), 4 players, Rik's test contact 6736797, `silent: true`. Payment is a **fake `sumup` record** (reference TEST-NEXTROOM-NO-REAL-MONEY); no card, no Solo, no real money.

| Step | Result | Request id |
|---|---|---|
| Create coupon (company-wide, availableCount 1, oncePerOrder, 24 h) | iCoupon 4627369 | b08f7f1994fa4adb97e86a10fd492a3c |
| Cart 26281 + coupon, calculate | 135.15, discount 23.85, VAT 11.16 | cfef6bf9764c4aea86b7d260400eb46a |
| Checkout (customer 6736797, paymentHandler onsite) | order **12031675** (01905170.00027901), total 135.15 | f57135a59b7d4193a7d1679cd5549773 |
| Order read-back, unpaid | status 4, total 135.15, net 123.99, VAT 11.16, discount 23.85, coupon listed; line total 159 with discount 23.85 | aae53944b32a45dea5fd7911728f5474 |
| `POST payments` 135.15, handler `sumup` | totalPayed 135.15, completed true, status 6 | a8a7d788b80e4457b30a6870cda6870f, 8eeb1d0cd9cc497ab4131927d1332e20 |
| Coupon after sale | **usedCount 4** (one per player), orderCount 1, usedAmount 23.85, **availableCount still 1** | 25e0483477f24f9e87423cfe237f65eb |
| Slot while booked | isAvailable false | 9e9a36937774435785a057ed797d393c |
| Cancel (refundMethod onsite) | status 8, cancelled, totalPayed 0 | 9c5c4b49e7bb4a0e83c9afc76c06e64b, 050c3334335541fc849c74194df8d1d9 |
| Coupon after cancel | **released**: usedCount 0, orderCount 0, still enabled | fcce8294ae1f4ae1b035f098380485c6 |
| Disable coupon; slot and carts after | disabledAt set; slot free again; 0 open carts | 4f49e36e1b5e4518ba212bb0095807ab, 9c83c3fd0a6745849f00904530cc9b55, 7454b0eb119a4be9b82365bc51b84372 |

Proven: the discount survives checkout with a customer on the order, and a `sumup` payment of the discounted total completes it. Cancelling frees the slot and gives the coupon back.

Not proven:
- **That the coupon is really single-use.** availableCount stayed 1 after the sale and usedCount counts players, so earlier wording here ("1 use", "single use") is an assumption from the docs. No second order was tried. Cancelling also makes the coupon usable again until it expires. (Superseded: T4 proves single use; T5 shows the coupon must NOT be disabled after the sale.)
- A real card payment of the discounted amount on the Solo; the confirmation mail and invoice layout with the discount (the run was silent); a slot with its own `priceAdjustment`.

Left over: cancelled order 12031675 and disabled coupons 4627333, 4627336, 4627369.

### T4: is the one-time coupon refused the second time? (2026-12-29 ~14:36 UTC, Rik's direct OK "Yesss"; cleaned up)

Same set-up as T3 (Architect, 10 Feb 2027, 4 players, contact 6736797, silent, fake `sumup` payment). Second attempt on a cart for 12:00; no second checkout.

| Step | Result | Request id |
|---|---|---|
| Create coupon (availableCount 1) | iCoupon 4627777 | b6b2de73e25f464cb139efdf0b056d5a |
| Booking 1 (10:00) with coupon, paid | order **12037606**, 135.15 paid | 3f3a1747cb4148acbc61f2aa90174a40, 472bc78311434aeab77a3b74931bb554 |
| Coupon after sale | usedCount 4, orderCount 1, availableCount 1 | c729b8d8a11e486f842d4f4bbb13be5b |
| `GET /v1/Coupons/{id}/test` | **valid false, reason `invalid_free_count`, freeCount -3** | 8c5a50afb7954f22956b469396999902 |
| Add the used coupon to cart 26326 (12:00) | **200, accepted without an error** | 3f7fe121e95b407ab153f916e7488a55 |
| Calculate cart 26326 | **159.00, discount 0, line couponErrors error 2** | e965abc18dd5487791a971be3a109bc5 |
| Disable coupon while booking 1 stands | booking 1 unchanged: status 6, 135.15 paid, discount 23.85 | 8c52a923cbae4501882f184515c88f9c, 484fda52c8e0496e8a53191a5d22ab49 |
| Clean-up | cart deleted, order cancelled, coupon disabled, both slots free, 0 open carts | 867234038f694b24b0484518b581a393, cb50cc34cadb4e1cb10ca001f83d1d3b, 57e7c597719f412489685e73bdf0334a, e08976f67c50421dbc689fae6aed313b |

Proven: a coupon with availableCount 1 works for one booking (a group of 4 counts as 4 uses but is allowed in one go); a second cart gets no discount. This settles the "single-use not proven" point of T3. Coupon error 2 = no uses left (the tester names it `invalid_free_count`; the number itself is undocumented). `availableCount` is the original limit, not the remaining count; use the tester's `freeCount`/`valid`.

For the app:
1. `POST cart/{id}/coupons` returns 200 even for a used coupon. **Always check `calculate`** (discount > 0 and no couponErrors) before taking payment; otherwise the guest silently gets the full price.
2. ~~Disable the coupon after the sale.~~ **Withdrawn, see T5:** the booking itself stays intact, but adding a player later then loses the whole discount.

Not tested: checkout of a second order with a used coupon (calculate already refuses it); two carts holding the same unused coupon at the same moment; adding players later to a booking made with a coupon (the booking portal reports wrong prices there, see quinbook-discount-bleed-bugreport.md).

Left over: cancelled order 12037606 and disabled coupon 4627777.

### T5: adding a player to a booking made with the 15% coupon (2026-12-29 ~15:52 UTC, Rik's direct OK "Test spelers bijboeken"; cleaned up)

Architect, 10 Feb 2027 10:00, contact 6736797, silent, fake `sumup` payments. Coupon 4627846. Base order **12038470**: 3 players, 149.00 - 22.35 = 126.65 paid. Then the app's Players sequence: to-cart, PATCH quantity 4, calculate.

| Variant | to-cart | Calculate for 4 players | Guest pays extra | Request ids (to-cart, calculate) |
|---|---|---|---|---|
| Coupon still **enabled** | coupon carried over | 135.15 (discount 23.85, no errors) | **8.50** (10.00 less 15%): correct | 63bede9323ad4dffab24451f1d555dff, f71b7bd19ca34c4c8cd7c1b9eb5b9267 |
| Coupon **disabled** after the sale | **coupon dropped, no error** | 159.00, discount 0 | **32.35**: wrong, the guest pays back the original discount | d2409e2a344f453d886728e28ef862f8, ab1005b1646947068eb8b7a5c6d658d2 |
| Re-enabled, then full run | coupon carried over | 135.15 | 8.50 | ca9e8e0db54e4ca08cea3c35ed592458, a4b134c0f0114f1e9fe59240fc78d93e |

Full run with the enabled coupon: checkout with iOrder -> successor **12038473**, total 135.15, VAT 11.16, payments 126.65 + 8.50, status 6; base order closed (ec909c6338184ae18f80a87e6cccb14f, b13f94cb799147d7924b8cd65d4c6264). Clean-up: successor cancelled, coupon disabled, slot free, 0 open carts (06cb6df7b05d4d66bc8fa6c4f6a1d075, 25867f3f99934fc5ae736422d66e2fcd, b52e3247299642eda03515128d9f3a01).

Conclusions:
- Adding players works with the right price as long as the coupon stays enabled. The already used single-use coupon is accepted again for its own order.
- **Do not disable the coupon after the sale.** This withdraws the advice given in T4. Disable it only when the sale fails or the booking is cancelled.
- The app should not trust the delta blindly: if the order had `totalDiscount` > 0 and the new calculation has 0, stop and do not charge.

Not tested, and it decides the design: **an expired coupon.** The upsell plan gives the coupon 30 minutes. If expiry behaves like disabling, every later Players sale on such a booking overcharges, so validity would have to run until the game. Also not tested: the same effect on ordinary online bookings whose coupon has since expired or been disabled; the app uses the same Players sequence there (src/lib/quinbook/players.ts on release/test-payment; read, not run).

Left over: cancelled orders 12038470 and 12038473, disabled coupon 4627846.

### Open test list for the 15% coupon (2026-12-29; nothing here runs without Rik's direct OK)

| Test | Question | Status |
|---|---|---|
| T6 expired coupon | Does adding a player keep the discount when the booking's coupon has expired? | **Done 2026-12-29: no, the discount is lost.** See T6 below |
| T7 Players guard | Does the release code block add-players when the booking's discount is lost? | **Done 2026-12-29: yes, release code d1ae704 against live Quinbook.** See T7 below; the deployed app and tablet screen were not exercised |
| T8 no stacking | What does calculate return for the coupon on a slot that has its own discount? | **Done 2026-12-29: no stacking, Quinbook refuses the coupon.** See T8 below |

Correction to answer D (2026-12-28): "no dynamic or lead-time pricing active" was based on `priceAdjustment` only. Slot `options` were not checked, so that conclusion covers only one of the two forms.

### T6: adding a player when the booking's coupon has expired (2026-12-29 20:22 UTC, Rik's direct OK "Test verlopen coupon"; cleaned up)

Architect, 10 Feb 2027 10:00, contact 6736797, silent, fake `sumup` payment. Coupon 4627963, base order **12041320**: 3 players, 126.65 paid. Expiry was set by moving `validUntil` with `PUT /v1/Coupons/{id}`, not by waiting.

| Step | Result | Request id |
|---|---|---|
| Coupon with `validUntil` = now + 30 minutes (UTC, `Z`) | applies at once: 126.65, so no timezone problem for a 30-minute coupon sent in UTC | dea5f3904d0f4e57adb003df2f063b23, b6fd6aec861e47f3bc488e006eb74e3a |
| Expired 2 hours ago, to-cart, 4 players, calculate | coupon stays on the cart but is refused: **159.00, totalDiscount 0, items[].couponErrors error 16**. Guest would pay **32.35** instead of 8.50 | 7f7900623eca4ba99e51a8e394f18816, 2ef70a212a904d32b6b67a98597a7cf5 |
| `validUntil` moved to +24 h, same steps | **135.15, discount 23.85**: correct again (8.50) | bce1a80071704d38abf3b6efaa749cb7, cc3e1356d63c41138f4dbc35881acf0e |
| Clean-up | order cancelled, coupon disabled, slot free, 0 open carts | a032fc9b5d004c60be8db36301e9479a, 1f3fa78abd104006a0c0e46d59dcd12a, 37b7e6d153b14912bdda77bc59b6556e |

Conclusions:
- An expired coupon loses the whole discount when players are added, like a disabled one. Coupon error 16 = expired (number undocumented; it appeared and went away with `validUntil` only).
- **30 minutes validity is too short** for the upsell coupon: it must stay valid as long as the booking can still be changed. Rik decides how long. Extending an expired coupon by `PUT` repairs it.
- Ordinary online bookings with an expired code are hit too, if they behave like our test order (not checked on a real one). The Players guard should then block them, so hosts cannot add players there. How many bookings that is, is unknown.
- The coupon tester is no use here: for a used coupon it says `invalid_free_count` whether or not it has expired. Only calculate on the to-cart cart tells.

Not tested: moving a coupon booking to another date (the same loss is likely, unproven); checkout with an expired coupon. Left over: cancelled order 12041320, disabled coupon 4627963.

### T7: the Players discount guard, release code against live Quinbook (2026-12-29 20:34 UTC, Rik's direct OK "Test Players beveiliging"; cleaned up)

`calculateAddPlayers` from `src/lib/quinbook/players.ts`, checked out at **d1ae704** (origin/release/test-payment), run unchanged from this environment with ORDERS_ENABLED on for the local test process only. Test order **12041377**: Architect, 10 Feb 2027 10:00, 3 players, 126.65 (fake payment), contact 6736797, silent, coupon 4627966. No add-on checkout, no SumUp, no tablet, no production app.

| Run | Release code did | Result | Request ids (to-cart, calculate, delete) |
|---|---|---|---|
| Coupon enabled, add 1 | GET order, to-cart, PATCH, calculate, DELETE cart | allowed: new total 135.15, **deltaCents 850** | 97c5d086ec9f4fec839f3763fb410c7f, a942ba887b464a57a21c254a3906fd6c, 96bc0b0a43fd4913a92067c8a48e5663 |
| Coupon disabled, add 1 | same five calls | **PlayersError DISCOUNT_LOST** with the host message; 0 open carts, order total, payments and players unchanged | 229cad0226064ab5a0bbb4388c55888d, d7ad69df1dc8442faaeb1be5cbddfd48, 796cfccd3e9d43069a2a8f41f1997f8c |
| Clean-up | - | order cancelled, coupon disabled, slot free, 0 open carts | 982a16aa9277430788f0aeb047af93ff, ca4747503d5f41998ed5d79be62f1043 |

Order status went from 6 to 9 during the run. That is Quinbook's own COMPLETED step a few seconds after payment; it also happened on orders without any to-cart (12031675, 12037606).

**Side finding: the server-side maximum of players does not work on this order.** The result had `max: null`. The release code looks up the room by `eventName` or `name` on the order line, but `GET /v2/order/{id}` returns neither (only `iEvent` 12943 and `skuName` "Weekdays"; req 5119c97d4a594676b857b73edca76eb8), so `ROOM_FULL` cannot fire. The tablet does apply the maximum itself from the room name (HostApp.tsx, read, not run). Fix: map `iEvent` to the room. Not tested: whether Quinbook refuses too many players itself.

Not proven: the deployed instance, how the message looks on the tablet, an expired coupon through the release code (T6 shows the same drop to 0), and a real online booking with a discount code. Left over: cancelled order 12041377, disabled coupon 4627966.

Rik, 2026-12-29 (in this session): the "Volgende keer" coupon is valid **"Tot en met speeldatum"** (up to and including the play date). Replaces the 30 minutes in the upsell plan. For the build: `validUntil` = end of the play date in Amsterdam time, sent in UTC (`Z`); do not disable the coupon after the sale; disable it when the sale fails or the booking is cancelled. Known limit: if the booking moves to a later date, the coupon expires before the new date and adding players is then blocked, unless `validUntil` is moved along with `PUT /v1/Coupons/{id}` (extending is proven in T6; rescheduling a coupon booking is not tested).

### T8: the 15% coupon on a slot that already has a discount (2026-12-29 ~20:39 UTC, Rik's direct OK "Test dubbele korting"; cleaned up)

Read-only scan first: 826 free slots of the four rooms from 30 Dec to 12 Feb, **3 with their own discount** (2 through `options`, template "10% + 30 mins"; 1 through `priceAdjustment` only). For the `options` form, Quinbook also fills `priceAdjustment` (type `options_simulation`), so reading `priceAdjustment.discountPerc` covered both forms here. Then carts only, 4 players, one coupon (4627978), no checkout; each slot was held for under 1 second.

| Slot | List price | Own discount | Calculate without coupon | Calculate with 15% coupon | Request ids (without, with) |
|---|---|---|---|---|---|
| Architect, 1 Jan 20:00 | 169.00 | 10% (`options`) | 152.10 | **152.10**, coupon refused: items[].couponErrors error **-444** | ceccebda9d514676938453cb7e977c44, a1b1a0142d4f44f9917eb46a7ebc1693 |
| Vault, 31 Dec 10:00 | 199.00 | 5% (`priceAdjustment`) | 189.05 | **189.05**, coupon refused: error **-444** | 82e26eb8042c443585e41c6e83a1b501, b1754bb5de324dfcb1a3e81c712706ad |

Clean-up: both carts deleted, coupon disabled and never used, both slots free, 0 open carts (e2d2c0e5776d499fa710b23e2e1a5209, 41e10c5539294c7aa60e6cf16b4b42d8, a7a0b9cf5bb34e00ad7c6ee553fa7f45).

Proven: discounts do not stack. The slot's own discount wins, **even when it is lower than 15%**; the guest does not get the better of the two. A slot discount is not in `totalDiscount` (0) but in `subtotal` and `items[].adjustedPrice`. Adding the coupon still returns 200.

For the app:
- On a slot with its own discount, 15% cannot be promised. Rik decides: sell at the slot's own price, or hide such slots, or top up to 15% another way (`manualAdjustment` on a room line, untested).
- The check "coupon applied" (totalDiscount > 0, no couponErrors) correctly fails here; treat error -444 as "slot has its own discount", not as a failure.

Not tested, inferred risk: a slot that gets its own discount **after** it was booked with a coupon. If -444 then also hits the add-players cart, the Players guard blocks. Also untested: adding players to a booking made at a slot discount; the guard cannot see that discount in `totalDiscount`. Left over: disabled coupon 4627978.

Rik, 2026-12-29 (in this session), on slots with their own discount: "Ik denk dat we niet de lastminute slots moeten aanbieden. Het verward", and on the exception: "Ja, 15% blijft zichtbaar". Rule for the upsell screen:

| Slot | Show? | How the 15% is given |
|---|---|---|
| No own discount | yes | one-time coupon |
| Own discount of exactly 15% | yes | no coupon (Quinbook refuses it with -444); the slot price is already 15% off |
| Any other own discount (5%, 10%, a fixed amount or price) | no | - |

Detect with `priceAdjustment` on the calendar slot (`discountPerc`, `discountAmount`, `price`), which was also filled for the `options` form in T8. Before payment, always check that calculate returns 85% of the list price; if not, stop. That also catches a slot whose discount changed in between. The coupon-free path on an exact 15% slot is not tested end to end.

### Player limits per room: only in Quinbook, Alchemist minimum 4 (2026-12-30, read-only; task from the orchestrator)

Relayed by the orchestrator: Rik wants the limits to live only in Quinbook, with The Alchemist at minimum 4 instead of 2. GET calls, docs and code only; nothing changed.

| # | Question | Result | Evidence | Status |
|---|---|---|---|---|
| 1 | Where do min and max sit, and what are they? | On the **ticket pool** (`ticketPool.minOrder` / `maxOrder`, one pool for weekdays and one for weekends), plus **one price row per player count**. The slot has a separate capacity (`eventCapacity`, `maxOrder`). Architect **2-6**, Vault **4-7**, Alchemist **2-6**, Brain Fog **2-6**: the upsell stream's values are right. Price rows cover exactly the same range | calendar 10 and 13 Feb 2027; prices: Architect 67371/67374, Vault 67143/67146, Alchemist 67365 (`9b3e3ee9a91a4be2ae62a597663a035c`) and 67368 (`ec7bfc8717374d2c9bf919b9619dd35f`), Brain Fog 69901. Brain Fog's weekend pool was not returned on 13 Feb | Proven (read) |
| 2a | Online booking at minimum 4 | Groups of 2 and 3 **can book The Alchemist online today**, at the price rows 2p and 3p (219 weekdays, 239 weekends). With minimum 4 the shop should stop offering that | price rows; 31 online bookings in row 3 | Today: proven. After the change: not verified |
| 2b | Booking portal | Adding or removing players already uses 4-6 from `room-policy.ts`, so no change there once the override goes. **Rescheduling and changing room read Quinbook's `minOrder`**: a group of 2 or 3 can move its Alchemist booking today, and would then be refused ("That room needs at least 4 players") | portal origin/HEAD 93864d0: `reschedule/actions.ts` 315, 581-586, 764; `room-change.ts` 81; `modify/actions.ts` 195, 530 | Read in code, not run |
| 2c | Price lookup | Unchanged if only the pool minimum changes and the 2p and 3p price rows **stay**. Removing those rows could leave existing small bookings without a price | `room-prices.ts`, portal calculate flow | Reasoned, not tested |
| 3 | Future Alchemist bookings with 2 or 3 players | **31 of 153** booked Alchemist slots from 30 Dec 2026 (13 with 2 players, 18 with 3): **all booked online and paid**, 24 of them made in December. List value about EUR 7,100 before discounts. First one: tonight 22:00 | calendar scan of 365 days, all 153 orders read (counts only) | Proven (read) |
| 3b | Would those break? | Playing is not affected by anything we found. Reschedule in the portal would be refused (2b). Adding a player from 2 to 3 still passes the portal and the shop, which only check the maximum; whether Quinbook then refuses a total below 4 is unknown | code as above | Partly read, partly unknown |
| 4 | Does Quinbook enforce min and max itself? | **Docs say nothing** (no rule or error code on cart items, calculate or checkout). A code comment in the portal says Quinbook refuses to price above the maximum; no response is saved with it. None of our own runs went outside the limits | docs build 1.02.20261216.179; portal `modify/page.tsx` | **Unknown, needs a live test (T9)** |
| 5 | Clicks in the backend | Not available through the API and not documented: the public API has no write call for ticket pools. It must be the minimum on both Alchemist pools ("Weekdays" and "Weekends / Holidays"). I have not seen that screen, so I give no click path; a screenshot from Rik settles it | docs (only GET on ticket pools) | Not found |

T9, proposed, waits for Rik's direct OK (carts only, no booking, deleted at once), on 10 Feb 2027: Architect with 1 and with 7 players, Vault with 3 players; for each: add to cart, calculate, delete. Refusal of the add or of calculate = Quinbook enforces the limit. Checkout is not covered. What happens to an **existing** 2-player booking after the change can only be tested with a TEST Alchemist booking made before the change and a to-cart after it.

Until T9 is done, do not remove `ROOM_BOUNDS` or `room-policy.ts`: if Quinbook does not enforce the limits, the code must keep reading `ticketPool.minOrder/maxOrder` and check them itself. An exemption for existing small bookings in the portal's reschedule is needed if Rik goes ahead.

Relayed by the orchestrator, 2026-12-30: slots with their own discount are sold at Quinbook's own price without a coupon; only slots without one get the 15% coupon. **Replaces the rule of 2026-12-29** (hide unless exactly 15%).

Follow-up on the T7 side finding (2026-12-30): the server-side maximum now resolves the room from `iEvent` (commit fa3e51e). Deployed on 2026-12-29 according to the orchestrator; not run against a live order and not checked by this stream. T9 is on hold: the orchestrator and this stream both advise keeping The Alchemist at minimum 2; Rik has not decided yet.

Rik, 2026-12-30 (in this session): **"Houd minimaal 2"** for The Alchemist. Quinbook stays as it is (2-6) and is the only source for player limits. Shop and booking portal drop their own minimum of 4 and read `ticketPool.minOrder/maxOrder`, checking it themselves (whether Quinbook enforces it is unknown). Rik was told that guests can then lower an Alchemist booking to 3 or 2 players in the portal. T9 is cancelled.
