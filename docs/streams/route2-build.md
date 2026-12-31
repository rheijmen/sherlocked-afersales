# Route 2 build: "Nog een ronde?" and "Volgende keer" (2026-12-31)

Built after `upsell.md` section 8 (start at 8.9). Off by default: nothing changes for hosts until `ROUTE2_ENABLED=1`.
Built against recorded shapes and a fake Quinbook. **No live booking, coupon or payment was made for this build.**

## What the host does
Menu item "Next Game?" (Rik, 2026-12-31), right under "Add players" (the name of "Players" while the switch is on).
It opens the groups that are playing or just finished, the latest first; "Another email address" takes any guest.
Then a day and a time, the offer screen for the guest, Book, and the guest pays on the Solo.

The date picker works like Reschedule in the booking portal (Rik, 2026-12-31): month chips, a strip of days with
arrows, a calendar. Differences, because of the iPad: four rooms at once, one row per room, and the usual price is
said once per room; a time with another price shows it on its tile. The logic and layout come from the portal, the
look from this app: only its own tiles, panels and buttons (Rik, 2026-12-31). 42 days ahead. The first 7 days are read at once,
a later day when it is tapped, so only days already read can be dimmed for having no time.

## How a sale runs
1. The server reads the slot, price and roster again. Gone, no host or another price: back to the screen, nothing made.
2. The booking is made in Quinbook first (one-time 15% coupon, or no coupon when the slot has its own discount).
   Quinbook's calculated total must equal the price on the screen.
3. The amount goes to the Solo. Declined or cancelled: the booking is cancelled and the slot opens again.
4. Paid: the payment is recorded on the order and the confirmation is mailed.
5. `GET /api/cron/rounds` (vercel.json, every 5 minutes, `CRON_SECRET`) finishes or cancels what a closed tablet left behind.

Quinbook is the only source for limits (Alchemist minimum 2 comes from there), prices and slots; L1nda for hosts.
Roster unreadable: no slots. The coupon is never disabled after a completed sale.

## Commission
Lines are logged as `round_today` (EUR 0) or `next_visit` (EUR 10, a rule an admin sets in OS, After Sales, Settings).
No schema change.

## Checked
| What | How |
|---|---|
| Offers, prices, booking, cancel, decline, lost answers, sweep, access | `tests/rounds.test.ts`, fake Quinbook under the real code |
| Query for unfinished rounds | `tests/os-log.pg.test.ts` on a local Postgres with the OS schema |
| Screens, portrait and landscape | demo mode in a browser |
| Refusals and end states on the screen | browser with mocked `/api/sales` answers |

## Not proven yet, each needs Rik's OK
- P17: the payment of a slot sold at its own discount. Booking, price and cancel are proven (2026-12-31, upsell.md 8.6).
- P18: a coupon booking whose slot later got its own discount. Adding players to a slot-discount booking is proven (same run).
- P8: fixed in code, tested step by step on a live order but not as one run: checkout stays silent, after the payment the app
  lifts `silent` and resends (`src/lib/quinbook/confirmation.ts`). The guest gets two mails; no way to one mail found, see upsell.md 8.6.
- "Verstuur mail opnieuw" uses the same function, because Players checks out silently too. Not tested on a players booking.
- P12: one card payment over two orders. Until then a round and products are two payments.
- P16, the cancel-and-reopen timing on a real slot, and any real iPad.

## Known gaps
- **Shared cart (fixed on this branch, 2026-12-31)**: `POST /v2/order/cart/items` without `iCart` adds to the most recent open cart of
  our API user; only when there is none it makes a new one, and no call forces a new one (`iCart` 0, null, -1 and `POST /v2/order/cart`
  tried live). Two sales in the same second could end up in one order. Now (`src/lib/quinbook/own-cart.ts`): one cart at a time over
  all tablets (lock in the OS database, no schema change), and a cart must hold only the sale's own lines, else the line is taken out
  and tried again. Seen live with two simultaneous carts without the lock: each got its own. The lock was tested on a local Postgres,
  not on the OS database. Looked back at 8 to 31 December: 16 shop orders of the app, each with one line and paid = total, so no mix.
- A coupon whose create answer got lost stays in Quinbook: one-time and with an end date.
- A crash between starting the Solo and storing the checkout id cannot be checked at SumUp (same as other sales).
- A slot that was just released can stay hidden for up to 20 seconds (calendar cache).

## Go-live
1. Proofs above. 2. OS categories live, and the EUR 10 rule set. 3. Vercel, project of this app, production:
`CRON_SECRET` (16+ random characters) and `ROUTE2_ENABLED=1`. 4. Deploy. Switching off: `ROUTE2_ENABLED=0` and redeploy;
the clean-up keeps running.
