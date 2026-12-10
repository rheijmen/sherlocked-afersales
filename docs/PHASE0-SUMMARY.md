# Phase 0 summary (orchestrator, 2026-12-06)

Merged from `docs/streams/quinbook.md` (branch `stream/quinbook`, 7af2662) and `docs/streams/sumup.md` (branch `stream/sumup`, ff9df24). The detail and evidence (endpoints, status codes, x-request-ids, doc URLs) are in those two files.

Basis: **Proven** = seen in a live call. **Documented** = in the vendor docs or spec, not tested. **Not run** = blocked, reason given.

## State of the gate

Update 2026-12-06, after Rik added the Quinbook credentials:
- **The 403 is proven**: the API-User lacks `ADD-CASHCOUPONS` (Quinbook's own answer: `missingPermissions: ["ADD-CASHCOUPONS"]`). Discount coupons work. Not a wrong endpoint, type or company.
- **Q6 is proven**: Sherlock's Brain Fog is in the same Quinbook company as the Beurs rooms and uses the same tax group (13136).
- **api3 holds live data** (coupons created up to 2026-12-02), despite its "DEV" / "Beta" label.
- **Q1 gate passed** (after Rik granted the permissions): `TEST-VOUCHER-150` (EUR 150, not tied to a customer, any day, 9% tax group 13136) was created, read back and removed. Two catches: (1) restricting it to the Beurs rooms + Sherlock's Brain Fog is not possible via the API (internal route, 403 for API users), so the coupon is also valid on Time Crimes; (2) a bare coupon has no sale price, so Quinbook does not know it was sold at 85%. Real vouchers in Quinbook today carry a sale price, so they come from orders.

## Results in brief

| # | Question | Result | Basis |
|---|----------|--------|-------|
| Q1 | Value coupon by API | Works: EUR 150, no customer, any day, tax group 13136 (9%). No sale price on a bare coupon. | **Proven** (created and removed iCoupon 4571437) |
| Q1 | The 403 | The API-User lacks `ADD-CASHCOUPONS`; discount coupons work. | **Proven** (probe, x-request-id 7568664378f34115bf224e2b03ce459e) |
| Q1 | Only Beurs rooms + Sherlock's Brain Fog | Not via the API: event attachment is internal (403 for API users). Unrestricted coupon passes on Time Crimes too. Current real vouchers are unrestricted as well. | **Proven** (blocked) |
| Q2 | Partly used coupon | Quinbook tracks a remaining balance. Single use or keep balance is a setting (`availableCount`), i.e. Rik's choice. | Documented. Not run: needs Rik's OK |
| Q3 | Mail by Quinbook | No mail on coupon creation (proven); a PDF link is generated. Mail only via the order route or the coupon export. | Proven (no mail) / Documented (routes) |
| Q4 | Sell as order, credit 150 / price 127.50, 9% | All building blocks exist: digital coupon items with separate value and price, VARIABLE type for free amount, `pos_*` payment with SumUp reference. | Documented. Not run: needs Rik's OK |
| Q5 | Items, stock, variants, locations | Stock and variants readable. No locations, no stock write in the public API. | Documented |
| Q6 | Sherlock's Brain Fog same company | Yes: same company 1905170, same tax group 13136 as the Beurs rooms. Studio games and Atlantis Protocol are in it too, so restriction must come from event attachment. | **Proven** |
| S0 | SumUp API access | Works; one merchant account; 0 readers paired to the Cloud API. | Proven |
| S1 | Cloud API | Only SumUp Solo; pairing requires the Solo logged out of the merchant account; webhook `solo.transaction.updated`; refund endpoint; Affiliate Key treated as required. | Documented. Not run: no Solo paired, no Affiliate Key, needs a card |
| S2 | What a POS sale exposes | Item lines and the seller on every sale. **No guest receipt email.** No webhooks: poll the Sales API. | Proven |
| S3 | Sale tied to a host | POS: yes, 25/25 sales and 50/50 transactions match a member; ~15% under the owner account. Cloud API: no operator field. | Proven (POS), Not found (Cloud API) |
| S4 | SumUp inventory by API | No item or stock endpoints at all. | Proven (absent from spec) |
| S5 | Tips on app payments | `tip_rates` per checkout, can be left off for vouchers. | Documented |
| S6 | Plan cost, tablet | Not answerable from docs. | On Rik's list |

Other findings:
- api3.quinbook.com reports environment "DEV" and its swagger calls it "Beta - test system", but it holds Sherlocked's live data (6,873 discount coupons, newest created 2026-12-02). Treated as production.
- In SumUp today, 17 of 77 sale lines are "Custom amount", all at 21% VAT; one sale had a hand-typed discount.
- The SumUp API key can read every member's POS PIN in clear text. Rotate the key after phase 0.

## Options compared

| Criterion | A. Stay in SumUp POS | B. Quinbook as the till | C. Own host app on Cloud API | D. SumUp POS + one small voucher page |
|---|---|---|---|---|
| Training | None | Low to medium: Quinbook backend screens, tap count unknown (walkthrough) | Low: one new screen, but vouchers leave the POS | Low: today's sale plus one page |
| Host attribution | Proven via SumUp profile; ~15% lost to owner account | Possible if each host has an own Quinbook login; not proven | Own log by design (host taps name); SumUp itself does not record it | Proven via SumUp profile, read by the page |
| Single source of truth | Weak: Quinbook never learns of the sale | Strong: sale, voucher, VAT in Quinbook | Strong if order route (Q4) is used | Split: payment in SumUp, voucher in Quinbook, linked by sale id |
| Automatic mail | Impossible: no guest email from SumUp | Order confirmation (documented) | Quinbook order route or own mail | Quinbook order route/export, or own mail |
| Stock | SumUp inventory, closed (no API) | Quinbook, readable, no locations | Quinbook read + own log | Merch stays in SumUp, closed |
| Effort and risk | Lowest, but incomplete on its own | Low build, unknown UX | Highest: app, device, dedicated Solo, Affiliate Key, webhook | Small: one page, a Sales API poller, one Quinbook call |
| Hard blockers | Guest email | Walkthrough; Quinbook SumUp button behaviour unknown | Solo model, pairing, coexistence with POS unknown | Q1; device for the page (check 7) |

Stock is weak in every option: SumUp has no stock API and Quinbook has no locations or stock write. Stock per location most likely needs our own log (as phase 2 in the plan already assumes) or stays manual until the Quinbook shop module is known.

## Rik's choice (2026-12-06): option C

Rik chose C: an own web app with a SumUp Solo, Quinbook as the shop (orders, vouchers, VAT, mail), the SumUp POS tablets phased out. Reasons: one interface, Quinbook as the single source of truth, no dependence on SumUp POS features. Sherlocked already owns two Solos. What C still has to prove in phase 0: (1) a EUR 1 Cloud API payment on a Solo (S1, first on a Virtual Solo); (2) a Quinbook order with an offline SumUp payment (Q4); (3) voucher restriction to events (waiting on Quinbook). Stock per location will be our own log, because Quinbook has no locations and no stock write. Open: what Quinbook's own SumUp payment button does (likely an app switch to the SumUp app, not the Cloud API; the sibling repo notes a `sumup` payment handler next to `izettle` and `payleven`).

The recommendation below (D) is kept for the record.

## Recommendation (orchestrator, before Rik's choice)

Option D, provisionally, as phase 1. It is the only option whose core (host attribution, item lines, payment proof) is already proven on Sherlocked's live SumUp data, and it keeps today's sale almost unchanged. It becomes final when Q1 is proven. Prefer the Quinbook order route (Q4) over a bare coupon if it works, because it records sale price and VAT in Quinbook; the bookkeeper must then decide which system books the revenue, so it is not counted twice (SumUp and Quinbook).

Keep C as the upgrade path if D's extra step proves too slow in practice.

## SumUp OAuth app (authorization code flow) vs the API key

Rik asked whether a SumUp OAuth app is better for us. From https://developer.sumup.com/tools/authorization/oauth/ (documented, not tested):
- Scopes are narrow. Defaults: `transactions.history`, `user.profile_readonly`, `user.app-settings`. Sub-account profiles need `user.subaccounts`; payments need `payments`, which SumUp verifies by hand.
- The token is user-scoped: one SumUp user (owner, manager, or a managed user such as a host) signs in once and the app keeps a refresh token.
- Client credentials tokens cannot read transactions.

Meaning for us:
- **Security: yes, better for production.** A read-only token with `transactions.history` cannot read members' POS PINs, unlike the current API key. For option D, one manager authorizes once. Still to check: whether the Sales API (`/v1.0/.../sales`) accepts that scope.
- **Host attribution: no gain for D.** Any token already sees `user_id` per sale.
- **For C: not proven.** A host could sign in with their own SumUp user so a Cloud API payment is recorded under them, but the docs do not say a reader checkout records the token's user. Every host would need a SumUp login step, and the `payments` scope needs SumUp's approval. Our own log already gives attribution. Testable in the physical test by running one checkout with a host's token.
- Quinbook offers the same choice (authorization_code acting as an employee): orders would show the host as creator, at the cost of a Quinbook login per host.

## Next steps (all wait on Rik)

1. Quinbook credentials as env vars, plus permission `ADD-CASHCOUPONS` and `LIST-CASHCOUPONS` (and the list/booking permissions) for the API-User.
2. Then run q0, q6, q5, q1 probe, q1 create `TEST-VOUCHER-150` and clean up. This settles the gate.
3. Rik's OK and details for Q2 to Q4 and for the EUR 1 SumUp reader test.
