# Decisions (taken by Rik)

- 2026-12-02/03: Value voucher replaces the per-room gift card and the Atlantis Protocol envelope. Credit amounts 150/200/230/250 plus free amount from 100. Guest pays 85%. No day restrictions. Never stackable.
- 2026-12-03: Host bonus EUR 10 gross per voucher, paid through payroll. No commission on merch. No merch discount.
- 2026-12-04: Pickup of online orders is out of scope for this project.
- 2026-12-04: Discover first. Goal is the smoothest sale needing almost no training, close to today's process. Quinbook is the preferred single source of truth, but stock may live in SumUp inventory or an own database. Balance day on 1 or 2 January 2027 for opening stock.
- 2026-12-06: Mail preferably goes out through Quinbook (not Resend), if Quinbook can mail a code created by API.
- 2026-12-06: Vouchers valid only for the Beurs rooms and Brain Fog, not for games or merch. All at 9% VAT, so single-purpose voucher, VAT at sale on the amount paid (to be confirmed by the accountant).
- 2026-12-06: Creating a value code in Quinbook by API is the first test; everything depends on it.
- 2026-12-06: Working assumption: Quinbook tax group 13136 is the 9% group, used for vouchers. Rik cannot check it in the backend; evidence: all existing cash vouchers use 13136 with `soldTaxRate` 9. Verify with Quinbook or the accountant before go-live.
- 2026-12-06: No unrestricted voucher. A value voucher must only be redeemable on the Beurs rooms (The Vault, The Architect, The Alchemist) and Brain Fog, not on Studio games (Time Crimes, Parlay-1), Atlantis Protocol, games or merch. How to enforce it is open (see OPEN-FOR-RIK.md).
- 2026-12-06: Option C chosen: an own touch-first web app for hosts, with Quinbook as the shop and source of truth (vouchers and merch sold as Quinbook orders) and a SumUp Solo as the card reader. The SumUp POS tablets are to be phased out; extra SumUp POS features (profiles, inventory, POS reports) are not used. Host attribution, commission and tips come from the app's own log. Sherlocked already owns two SumUp Solo readers. Open: voucher restriction (waiting on Quinbook) and how Quinbook's own SumUp payment button works.
- 2026-12-06: Mary's Dream Journal is 9% VAT (it is a book). SumUp sells it at 9% (correct); the Quinbook item has tax tariff "products" at 21%, which is wrong and must be changed to 9%. Rik does not mind that a voucher can be spent on the Dream Journal.
- 2026-12-06: Quinbook tax group 14214 ("Products") is 21%. It holds all merch and Atlantis Protocol (an outdoor activity, 21%). With the setting "vouchers not on a different tax rate" on No, a 9% voucher cannot be spent on merch or Atlantis Protocol.
- 2026-12-06: Card only at the Beurs (debit or credit via the SumUp Solo). No cash payments in the host app.
- 2026-12-06: Option C confirmed after the Q4 test. Creating Quinbook vouchers from SumUp POS (tablet) sales is not pursued: SumUp sale data has no guest email, so the voucher could not be tied to or mailed to the guest.
