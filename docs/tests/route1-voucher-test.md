# Test: route 1, voucher for a booked guest (2026-12-12, with Rik)

Goal: prove on production that a voucher sold to a guest picked from today's bookings is booked in Quinbook on that booking's own customer, that Quinbook mails that booker the confirmation and voucher PDF, and that the sale lands correctly in OS. One real payment, refunded afterwards.

Approved by Rik: route 1 on (2026-12-11, "Route 1 akkoord, zet hem aan"); test preparation (2026-12-11, "Bereid test voor, ga ik morgen doen"). Raising the cap during the test needs Rik's OK on the day.

## Before (orchestrator + Rik)

| # | Who | What | Check |
|---|---|---|---|
| 1 | Orchestrator | Production runs release/test-payment with `QUINBOOK_CUSTOMER_FROM_BOOKING=1`; `WALKIN_SALES_ENABLED` unset | `/api/config` loads; Vercel env list |
| 2 | Rik | Make a booking for **today** in Quinbook on his own name and own email (a room at the Beurs, a slot later today, as booking 11895826 before). Put `TEST-ROUTE1` in the internal note. | The booking shows in the app under Players / the voucher guest list for today |
| 3 | Rik | Note the order id of that booking | For the report |
| 4 | Orchestrator, with Rik's OK on the day | Raise `SUMUP_MAX_AMOUNT_CENTS` on Production to `10000` (EUR 100) for the test window only, redeploy | A €85 cart is no longer refused with "boven de testlimiet" |
| 5 | Rik | A **non-test** host is on today's list (L1nda) and has a paired Solo on the iPad | Login works; menu shows "Solo: ..." |

## The test (on the iPad, as a normal host, not Test Account)

| # | Step | Expected |
|---|---|---|
| 1 | Vouchers → €100 credit (pay €85.00) → terms → "Duidelijk" → agree | Voucher in the cart |
| 2 | Checkout → pick Rik's booking from today's list (not "ander e-mailadres") | Recipient shows Rik's masked email |
| 3 | Pay €85.00 on the Solo with a real card | "Betaald", voucher code on screen |
| 4 | Quinbook backend: open the NEW order (host-app order, internal info `host-app sale=... sumup=...`) | Customer = Rik's own customer (same as his booking), 1x voucher €85.00, payment `sumup` with the SumUp transaction code, status paid |
| 5 | Rik's mailbox | Quinbook confirmation + voucher PDF; credit €100 visible (template from the voucher stream) |
| 6 | OS → After Sales | One sale, status booked, host = the host who sold it, category vouchers, €85.00, commission €10 gross |
| 7 | App on another iPad (optional) | Nothing else changed |

Negative checks (no payment needed, cap stays):
- Same host, voucher with "ander e-mailadres" → refused before the Solo: "Voucher naar een ander e-mailadres kan nog niet. Kies de gast uit de lijst."
- Same host, a shop item (route 2 off) → refused before the Solo: "Afrekenen kan nog niet voor deze host ...".

## After (cleanup, same day)

| # | Who | What |
|---|---|---|
| 1 | Rik | SumUp: refund the €85.00 transaction; note the transaction id |
| 2 | Rik | Quinbook: cancel / refund the voucher order (the voucher must not stay valid). Note: a refund in Quinbook moves the order to a successor id |
| 3 | Rik | Quinbook: cancel the TEST-ROUTE1 booking |
| 4 | Orchestrator | Set `SUMUP_MAX_AMOUNT_CENTS` back to `100`, redeploy; check a €85 cart is refused again |
| 5 | OS | The refund shows as a reversal only if it was done through the app's refund path; a refund done by hand in SumUp/Quinbook leaves the OS sale as booked. Note the sale id so OS can mark it (test) |

## Report (fill in)

| Question | Result | Evidence |
|---|---|---|
| Booking order id (Rik) | | |
| Voucher order id + order number | | |
| Customer on the voucher order = booking customer? | | Quinbook backend |
| SumUp transaction code / id | | |
| Mail + PDF received, credit visible? | | screenshot |
| OS sale id, status, host, commission | | OS After Sales |
| Refund SumUp done | | transaction id |
| Quinbook voucher order cancelled/refunded | | successor order id |
| Cap back to EUR 1 | | deployment id |

## If something goes wrong

- Payment OK but the app shows "Betaald, maar niet geboekt" (needs_repair): the Vercel log has a `NEEDS_REPAIR` line with sale id and SumUp code. Do not retry the sale; refund in SumUp and send the log line to the app stream.
- Refused "voucher_needs_booked_guest" although the booking was picked: Quinbook gave no iCustomer for that booking in the order list. Send the time and booking id; nothing was charged.
