# Open for Rik (not code)

Updated 2026-12-06 after both phase 0 streams. Detail: docs/PHASE0-SUMMARY.md and docs/streams/*.md.

## To unblock the gate (Q1)

| # | What | How |
|---|------|-----|
| R1 | Quinbook service-account credentials as environment variables `QUINBOOK_CLIENT_ID` and `QUINBOOK_CLIENT_SECRET` | Cloud environment menu in the session title bar, environment "After-Sales-Shop", Edit, Environment variables. The token endpoint takes the secret in the request body, so a network secret does not work. Applies at the next session start or resume. Never in chat or the repo. |
| R2 | Give the Quinbook API-User the permissions "Add Vouchers" (`ADD-CASHCOUPONS`) and "List Vouchers" (`LIST-CASHCOUPONS`), plus "List Activities" (`LIST-EVENTS`), "List Items" (`LIST-STOCK`), "Add Orders" / "Edit Orders" (`ADD-BOOKINGS`, `EDIT-BOOKINGS`) | Quinbook backend, user management of the API-User, or ask support@quinbook.com. Most likely cause of the earlier 403. |

## Done

- SumUp API key saved as network secret for api.sumup.com (2026-12-06). Read access proven.
- Network: api3.quinbook.com, developer.sumup.com, mcp.sumup.com allowed (2026-12-06).

## Needs your OK before we run it

| # | Test | What we need from you |
|---|------|-----------------------|
| R3 | Q2: redeem a test voucher on a test booking | OK; a room and a far-future quiet slot; one room or game the voucher must NOT work on; one merch item |
| R4 | Q3: mail route | An internal Sherlocked email address and an internal test contact in Quinbook |
| R5 | Q4: sell the voucher as a Quinbook order with SumUp payment | OK to create one live order and invoice (cancelling leaves a credit note). Does a voucher item exist in Quinbook, or may we create `TEST-VOUCHER-ITEM` in the backend? |
| R6 | S1: EUR 1 payment on a Solo via the Cloud API, refunded | OK, a date, a person with a card at the Beurs. Steps in docs/streams/sumup.md, "Physical test at the Beurs". |

## Decisions for you

- Partly used voucher: single use (rest forfeited) or keep the remaining balance?
- Pick option A, B, C or D (see docs/PHASE0-SUMMARY.md).

## To provide or check

- Model and firmware of the readers: hostdesk downstairs, The Alchemist, and the one in the POS Lite bundle. Option C needs a SumUp Solo.
- SumUp Affiliate Key: me.sumup.com > Settings > For developers > Affiliate Keys (suggested app id `nl.sherlocked.aftersales`). Set as `SUMUP_AFFILIATE_APP_ID` and `SUMUP_AFFILIATE_KEY`.
- Optional: SumUp sandbox account plus Virtual Solo, to test option C for free.
- Gunnar: does the POS Lite tablet have a browser (check 7)?
- What are the room items in the SumUp POS (The Vault EUR 209/219/229 and similar): bookings paid at the desk or gift cards? Why are custom amounts used (all at 21% VAT)?
- Process: hosts always sell under their own SumUp profile, never the owner account (about 15% of recent sales cannot be attributed).

## Security

- Rotate the SumUp account password (spoken in the recorded conversation).
- Rotate the SumUp API key after phase 0: it can read every staff member's POS PIN in clear text.

## Ask Quinbook

- Is api3.quinbook.com production? Its status says "DEV" and its swagger says "Beta - test system".
- Body of `POST /v1/event/{iEvent}/coupons` (to limit a voucher to the Beurs rooms and Brain Fog).
- Is a voucher bought via a coupon item mailed to the buyer?
- Can one voucher work across two companies (if Brain Fog is separate)?
- The new shop module (beta) and pricing.

## Ask SumUp

- Can a Cloud API checkout be recorded under an operator profile?
- Can one Solo serve the POS app and the Cloud API at the same time?
- Is the guest's receipt email available by API?
- Reader-only plan cost, and what happens to the POS Lite tablet; tip reporting.

## Others

- Accountant: VAT for the voucher (single-purpose, 9%, at sale); which system books voucher revenue (SumUp or Quinbook) so it is not counted twice; payroll for the host bonus.
- Victor: does the value voucher replace the Atlantis Protocol?
- Voucher validity (three years was mentioned), EUR 75/100 amounts, location list, balance day on 1 or 2 January.
