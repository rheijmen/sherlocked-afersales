# Stream: Upsell "Nog een ronde?" (branch stream/upsell)

Goal (Rik, 2026-12-16): after a group has played, the host can offer another round, today or on a coming day ("come back tomorrow"). For a played booking the After Sales tablet shows which following slots (same room, another Beurs room or Sherlock's Brain Fog) are still open today, with the price for that group size, and the host sells it on the spot. Plus a short host training.

Status 2026-12-16: **research and design only**. Rik picks this up around 10 January 2027. No production code, no Quinbook writes, no deploy. Everything below is read-only evidence, a clickable prototype and drafts.

Contents: 0 Rik's decisions, 1 Quinbook research, 1b Staffing check (L1NDA), 2 Booking route, 3 UX proposal, 4 Host training draft, 5 Open questions, 6 January build plan, 7 What was touched.

## 0. Rik's decisions (2026-12-16)

- **No commission on a new round.** Only vouchers earn commission (EUR 10).
- **Book first, then pay** (option B in section 2): checkout holds the slot, then the Solo; the app cancels the booking when the payment fails.
- **Only offer a round when there are enough hosts**: a slot is offered only when a host is rostered in L1NDA for that room for the whole slot (section 1b).
- **Not only today: "come back tomorrow" happens more often than "play again now".** The offer covers today and the **coming week** (today + 6 days), so the host can also book the group's next visit on the spot.

## 1. Quinbook: reading open slots and prices

Host `api.quinbook.com` (production). GET calls only, via `scripts/upsell/u1-open-slots.mjs` (reuses `scripts/phase0/lib.mjs`) and two throwaway shape/summary scripts. Output printed counts, times, slot types and prices only; no names, emails or order data. Raw logs in `scripts/phase0/out/u1-open-slots.jsonl` (gitignored, response bodies omitted).

| # | Question | What was tried | Result | Evidence (x-request-id) | Conclusion |
|---|---|---|---|---|---|
| U1 | Does `GET /v1/slots/calendar/{date}` still give 403? | `GET /v1/Slots/calendar/16-12-2026?timezone=Europe/Amsterdam` and `.../19-12-2026` | **HTTP 200** both days. The 403 was on 2026-12-06 (phase 0, `api3`, before Rik widened the API user's rights). It already worked on 2026-12-08 (quinbook.md phase 1, `280998df2abf4f5891c6cbb0ba7b40e7`) | `d2c009aa50dd48b18c3a2f41c62a5823` (16 Dec), `bea89e68d961453b8c794795875a58af` (19 Dec), `ff0f7e72e6c14379b36c94fc2d7002fc` | No extra permission needed today. One call gives every room's slots for a day |
| U1b | Which permission does the calendar need? | `GET /v1/doc/structure` to read it from Quinbook's own API description | **403** "Forbidden : Access to internal API is forbidden for api users". The quinbook stream read this description earlier (2026-12-08, 2026-12-15), so access to it changed since | `115cbbe304ef4a3e9cb59ae60843ae1a`, `24661cbbba354906af3025543cfa5842` | **Not found today.** Earlier doc reads give `LIST-BOOKINGS` for `GET /v1/Slots/event/{iEvent}/{date}`; the calendar's own permission was not recorded. Our API user has what it needs (U1). Tell the quinbook stream that the doc structure route is now closed to API users |
| U2 | What does a calendar slot carry? | Field names of the 16 Dec response | Per slot: `iEventSlot`/`id`, `iEvent`, `type`, `start`, `end` (local, no zone), `iTicketPool`, `isAvailable`, `freeSeats`, `maxOrderTotal`, `takenSeatsTotal`, `eventCapacity`, `bookExclusive`, `priceAdjustment`, `isHoliday`, `isHistory`, `hasUpselling`, plus `order`/`customer` (not needed here). `startUtc`/`endUtc` null (known) | `ff0f7e72e6c14379b36c94fc2d7002fc` | Everything the tablet needs for "open, fits N players, which price pool" is in one read |
| U3 | How do you tell an open slot? | Compared `type` with `isAvailable`/`freeSeats` on both days | `mask` = open recurring slot: `isAvailable true`, `freeSeats` = capacity (Vault 7, others 6), `takenSeatsTotal 0`. `booking` = booked: `isAvailable false`, `freeSeats 0` even with 2 of 6 taken (rooms are exclusive). `block` = closed: `isAvailable false`, `iTicketPool null` | same as U1 | Rule: **open = `type == "mask"` and `isAvailable == true`**, starting after now + a margin. Never offer `booking` or `block` |
| U4 | What was open? (sample) | Same reads | Wed 16 Dec: Vault 10:00, 12:00, 22:00 open; Architect 22:00; Alchemist 10:00, 22:00; Sherlock's Brain Fog has no slots that day (event absent). Sat 19 Dec: Vault 09:00, 22:30, 23:55; Architect 09:00, 10:30, 12:00, 22:30, 23:55; Alchemist none; Brain Fog all booked or blocked from 18:00 | same as U1 | Real chances exist mostly late evening and on quiet weekdays. Expect "nothing fits" often; the button must then stay grey |
| U4b | Open slots on the coming days | Same calendar call for 17, 18 and 20 Dec (23:55 slots left out) | Thu 17: Vault 10:00, 12:00\*, 20:00\*, 22:00; Architect 10:00, 12:00, 14:00\*; Alchemist 22:00\*; Brain Fog 10:00, 12:00\*. Fri 18: Architect 10:00\*; Alchemist 14:00\*. Sun 20: Vault 09:00, 19:30, 21:00, 22:30; Architect 09:00, 21:00, 22:30; Alchemist 10:00, 22:00 (\* = 15% slot discount, so the discount is not only same-day) | `79721ad36b164233bedbcd5ee9024533`, `0f2a88a4a5554053bf5d279b98d6ddb8`, `6712191c84574d7892fac0c96ac409d2` | Over a week there is much more to offer than today alone. One calendar call per day; read the window once when the screen opens |
| U5 | Strange slots | Same reads | Sat 19 Dec: Vault `mask` **23:55-23:58** and Architect `mask` **23:55-00:55**, both `isAvailable true` | `bea89e68d961453b8c794795875a58af` | Look like technical or placeholder slots. Filter out (question 7) |
| U6 | Price per room and group size | `GET /v1/Event/{iEvent}/ticketpools/{iTicketPool}/prices` for today's pools | 200. Weekdays: Vault 4p 199, 5p 209, 6p 219, 7p 239; Architect 2-3p 149, 4p 159, 5p 169, 6p 179; Alchemist 2-3p 219, 4p 229, 5p 239, 6p 249; Brain Fog 2p 90, 3p 120, 4p 140, 5p 150, 6p 165. Same as quinbook.md 2026-12-08 | `43064d369df5422eacbd80532d30e172`, `7205df018e6e44dab9ab48dfef04a6cb`, `1a67fd3a8e3847ee8a5784dc550b0037`, `c399792055ae444fb286c1ad0750e9ce` | Price comes from the slot's own `iTicketPool` (Weekdays or Weekends / Holidays), never from the weekday in code |
| U7 | Slot discounts | `priceAdjustment` on today's open slots | 5 of today's open room slots carry `{discountPerc: 15, filter: {"min_order":1}}` (Alchemist 10:00, Vault 12:00, the three 22:00 slots). None on Saturday's slots | `00bd0b1d35bf43269d26f8a7ce9b8cc5` | Looks like a same-day last-minute discount set in Quinbook. Show it ("-15%"). **Not proven** that the cart `calculate` applies it: that needs a cart (a write), so it waits for January |
| U8 | Is the per-event route needed? | `GET /v1/Slots/event/{iEvent}/{date}` | 200, but the body is `{event, ...}` with the event object first; the calendar already covers all rooms | `ab84fe304f8f4e1caff2c5543b6ae3d0` | Use the calendar. One call per refresh |

Not found / not checked: a Quinbook "hold slot" or reservation call for an API user (none seen in the earlier doc reads; the quinbook stream noted "whether the slot stays held during the edit" as unknown). Whether a cart line on a slot blocks it for online buyers is unproven.

## 1b. Staffing check: is there a host for that slot? (L1NDA, 2026-12-16, read-only)

Rik: only offer a new round when there are enough hosts. L1NDA (the roster, `docs/integrations/l1nda.md`) has shifts per room: the shift `layer` is the room. GET calls only via the proxy; output printed room, times and counts, no names.

| # | Question | What was tried | Result | Evidence | Conclusion |
|---|---|---|---|---|---|
| H1 | Does the roster say which room a host runs, and when? | `GET /api/metrics/affiliates/1/employees/?from=2026-12-16&to=2026-12-16&include_shifts=true` | HTTP 200. 6 employees with shifts. Each shift has `layer.name` (= room), `datetime_from`, `datetime_to`, `planned`, `confirmed`. Today: Alchemist, Architect and Vault each have 09:15-18:00 and 17:30-00:00 | live call (L1NDA returns no request id) | Yes: per room, per time. The check can be automatic |
| H2 | A busier day | Same for 2026-12-19 (Saturday) | Alchemist 09:15-18:00, 17:30-02:00; Architect 08:15-16:45, 16:15-01:45; Vault 08:15-16:45, 16:15-01:45; plus 2 "Reset Shifts" and 1 "Holidays" entry. **No "Sherlock's Brain Fog" shift**, while Quinbook has 4 Brain Fog bookings that day (10:00-17:15) | live call | Brain Fog is staffed some other way (by a Reset or room host?). The rule cannot simply be "a Brain Fog shift exists" (question 1) |
| H3 | Which layers exist? | `GET /api/layers/` | Agenda, Beschikbaar, Onbeschikbaar, Holidays, Alchemist, Architect, Vault, Parlay, Reset Shifts, Sherlock's Brain Fog | live call | Room layers have the room names; map them in config (Quinbook event id -> L1NDA layer name) |
| H4 | Is the roster there for the coming days? | Same shifts call for 17-23 Dec | Shifts are planned for every day. Examples: **Sun 20 Dec the Vault has only 08:15-16:45**, so its open 19:30, 21:00 and 22:30 slots have no host and must not be offered. Thu 17 Dec Brain Fog has open slots but no Brain Fog shift; Fri 18 Dec does have Brain Fog shifts (12:00-19:30, 19:30-23:00). Mon 21 Dec Architect and Vault only 13:15-22:00 | live call | The host check works for future days too and really filters. The roster can still change after the booking (question 2) |

**Proposed rule:** show an open slot only when an L1NDA shift on that room's layer runs from at least 10 minutes before the slot start until the slot end (covering the reset as well). Shifts in "Holidays", "Onbeschikbaar" or "Beschikbaar" never count. If L1NDA cannot be reached, show no slots ("Rooster niet bereikbaar") rather than offering a slot with no host. On the sample days every room slot was covered, so in practice the check mainly blocks rooms with no host that evening, and Brain Fog until question 1 is answered.

Not checked: whether one host can run two rooms at once (then a room shift is not needed per room), and whether the "Reset Shifts" host must also be there (question 2).

## 2. Booking the new round

A new round is a **new booking on a different slot**, so a **new order**, not a change of the played one. The Players adopt flow (`to-cart` on the old order, `checkout {iOrder}`) changes an existing booking and creates a successor order; using it to add a second room would reissue the paid booking's invoice for no gain. Not recommended.

The new-booking sequence is already proven live on TEST data (quinbook.md, "Players live proof", steps A1-A4, 2026-12-16, order 11940904, cancelled):

1. `POST /v2/order/cart/items {iSku: <pool sku>, quantity: N, iEvent, iEventSlot, slotStart, slotEnd}`. The pool sku comes from the slot's `iTicketPool` (event read: Architect 67371 -> 214764, Vault 67143 -> 213768, Alchemist 67365 -> 214746, Brain Fog 69901 -> 221980; weekend pools differ).
2. `GET /v2/order/cart/{id}/calculate` -> the price the guest pays. This is the number on the guest screen at the moment of "Book" (the list price before that is a preview).
3. `POST /v2/order/cart/{id}/checkout {customer: {iCustomer}, silent, internalInfo: "Upsell from order <iOrder>, host <name>"}`.
4. Card on the SumUp Solo (card only, at least EUR 1.00; every room price is far above that).
5. `POST /v2/order/{newOrder}/payments {amount, paymentHandler: "sumup", reference: <SumUp transaction code>}`.

**Customer.** Default: **R1, the booker of the played booking** (`iCustomer` from the source order; switched on by Rik 2026-12-11 for vouchers). Quinbook then mails the booker a normal booking confirmation if `silent:false`. R3 (another email, order search first) stays available when someone else in the group pays. Not the walk-in contact (7375849): a booking on it would send confirmations and reminders to beurs@.

A booking on another day is an ordinary booking: the booker gets Quinbook's normal confirmation and reminders, which matters more than for a round starting in 20 minutes (question 6).

**Order of steps: B, book first (Rik, 2026-12-16).** The two options considered:

| | A. Pay first, then book (like the voucher sale) | B. Book first, then pay (**chosen**) |
|---|---|---|
| Flow | Solo -> checkout -> payment | checkout (order exists, slot taken) -> Solo -> payment |
| Risk | An online guest books the slot between Solo and checkout: the guest has paid for nothing, host must refund on the Solo | Card declined or guest walks away: the app cancels the order (`refundMethod none`), slot is free again |
| Guest sees | Possible "sorry, just gone" after paying | "Just gone" before paying, at worst |

B leaves an unpaid booking for the minute the Solo takes; Quinbook shows it as open/unpaid until step 5. The app must cancel it on every failure path (decline, timeout, host logs out). Needs one TEST run in January.

**Re-check before "Book".** Read the calendar again for that one slot (U3 rule) right before step 1. If it is no longer open: "Net weg" and back to the list.

**Sale log and commission.** A new sale-line kind in the OS log, e.g. `round` (next to `voucher`, `merch`, `players`, `free`), with the source order and the new order id, so OS can count upsold rounds per host. **No commission on a new round** (Rik, 2026-12-16); the OS rule for `round` is EUR 0, like merch. The line is still logged per host so OS can count upsold rounds.

**VAT.** Room bookings are on the 9% pool, as any online booking. No new VAT question.

**Vouchers.** A guest could pay the new round with a voucher bought minutes ago. That is redeeming a code on a booking, which the app does not do today. Out of scope for v1 (question 9).

## 3. UX proposal

Prototype: `docs/prototype/upsell.html` (open in a browser; demo data, same style tokens as `host-app.html`). Screenshots at iPad size (1024 x 768) in `docs/streams/upsell-screens/`. I compared against the prototype and docs/streams/app.md, not against the running app on stream/app.

**Entry: from Players, not a new rail tab.** Each of today's bookings in Players gets a button "Nog een ronde?". It is gold when at least one open slot with a host fits that group size today or in the coming days, grey ("Geen plek deze week") when not. The rail stays Players, Vouchers, Clothing, Shop (Rik's order of 2026-12-09). A separate tab would duplicate the booking picker Players already has.

![Players with "Nog een ronde?"](upsell-screens/1-players.png)

**Host screen: pick a day and a slot.** Booking summary with a player stepper (starts at the booked group size; room bounds from `ROOM_BOUNDS`). Below it a row of day buttons: Vandaag, Morgen, then the next days ("vr 18", "za 19", ...); a day with nothing that fits is greyed out, and the screen opens on the first day that has something. Then one tile per room in the decided room order (Architect, Vault, Alchemist, Brain Fog), listing that day's open slots that have a host rostered (section 1b): time (today also "over 1u25"), price for this group size on that day (weekday or weekend pool), "-15%" when the slot carries a discount. A room that does not fit the group size, has nothing left, or has no host for its open slots is dimmed with one short reason ("Niet voor 7 spelers", "Vol", "Geen host").

![Today](upsell-screens/2-pick.png)

![Sunday: Vault evening slots hidden, no host](upsell-screens/2b-pick-other-day.png)

**Guest screen: the offer.** Tapping a slot turns the tablet into a clean offer the group can read: "One more round?" for today, "Come back for another one?" for another day; room, day and time ("Today 17:30 · in 1h 25m", "Tomorrow 12:00", "Sat 19 Dec 10:30"), players stepper, one big price (struck-through list price when discounted), "Other time" and "Book". English, because many guests are international (question 10). No host name, no other bookings, no email on this screen.

![Guest-facing offer](upsell-screens/3-guest.png)

**Pay and done.** "Book" runs steps 1-3 (option B), then the Solo screen the app already has, then "Geboekt: The Architect 17:30, 5 spelers. Bevestiging naar s***@g***.com" and "Klaar, uitloggen" (log out after every sale, Rik 2026-12-11).

![Pay](upsell-screens/4-pay.png) ![Done](upsell-screens/5-done.png)

Taps for a sale: Players -> "Nog een ronde?" -> (day) -> slot -> "Book" -> card -> "Klaar, uitloggen". Five or six taps, no typing.

## 4. Host training draft (one page)

*English text for hosts; Dutch notes in italics for Rik.*

**One more round: when and how to offer it**

**Why.** A group that just escaped is at its happiest. Many would play again today if someone asked. You only ask once, you never push.

**When (timing).**
1. **During the debrief, right after the result and the photo.** That is the high point. *(NL: direct na de uitslag en de foto, niet bij de deur.)*
2. Check the tablet first: open Players, tap "Nog een ronde?" on their booking. If the button is grey, there is nothing to offer; skip it. *(NL: grijze knop = niet aanbieden.)*
3. Never while a group is still playing, and never to a group that is in a hurry or upset.

**What to say.**
- Opener (pick one, say it like you mean it):
  - "You got out in 52 minutes, that's a strong team. Fancy another one today? The Architect is free at 17:30."
  - "You didn't make it this time... want a rematch in another room? There's a slot at 17:30."
- Turn the tablet to them on the offer screen. Let them see the room, the time and the price. Stay quiet for a moment.
- Price per person if they hesitate: "For five of you that's about 34 euros each."
- Honest urgency only: "That's the last free slot today." Only say it when the screen shows it.
- Brain Fog: "It's a different kind of game, 75 minutes, starts in 55 minutes: enough time for a drink first."
- If "not today": look at the coming days on the screen. "How about tomorrow, or Saturday? The Architect is free at 10:30, I can book it now." Booking a next visit on the spot is the most likely sale. *(NL: "kom morgen terug" komt vaker voor dan "nu nog een"; Rik 2026-12-16.)*
- If they can't pick a date: offer the voucher. "Then take a voucher for next time: you pay 85% of the value." *(NL: dit is de brug naar de voucherverkoop, en daar zit wel commissie op.)*
- Ask the person who booked; they usually decide and pay.

**What not to do.**
- Don't ask twice. One "no" is a no.
- Don't give your own discount. The price on the screen is the price.
- Don't promise a slot before you tap "Book": someone online can take it.
- Don't show the tablet while other bookings or emails are on screen; use the offer screen.

**On the tablet.** Players -> "Nog een ronde?" -> tap the time -> turn the tablet -> guest says yes -> "Book" -> card on the Solo -> "Klaar, uitloggen". The booker gets the confirmation by email.

*(NL voor Rik: 10 minuten in de bestaande hostbriefing, met een rollenspel van 2 minuten per host. Meten: aantal "Nog een ronde?"-taps tegen verkochte rondes per host in OS.)*

## 5. Open questions for Rik

Answered on 2026-12-16: commission (none), order of steps (book first), staffing (only with a host), how far ahead (one week). See section 0.

1. **Brain Fog staffing**: on 19 Dec Brain Fog has bookings but no "Sherlock's Brain Fog" shift in L1NDA. Who runs Brain Fog, and how do we see in the roster that a Brain Fog slot has a host?
2. **What is "enough hosts"**: is one shift on that room enough, or must there also be a reset/floor host (the "Reset Shifts" layer)? Can one host run two rooms at the same time?
3. ~~How far ahead~~ **Decided (Rik, 2026-12-16): one week ahead** (today + 6 days). Today only from 10 minutes from now.
4. **Which bookings get the button**: only "Net klaar", or also "Speelt nu" (so the host can prepare)? And still offered to a group that played an hour ago?
5. **Price**: always the Quinbook price for the slot (including the 15% slot discount when present), or a fixed "second round" discount? (A fixed discount needs a Quinbook price adjustment or code; not researched.)
6. **Confirmation mail**: Quinbook's normal booking confirmation to the booker (`silent:false`), or none (`silent:true`) because they are standing there?
7. **Strange slots**: the 23:55 slots on Vault and Architect (19 Dec) are open in Quinbook. Real, or placeholders we should always filter out?
8. **Brain Fog as a next round**: offer it like the rooms, also to groups of 2-3?
9. **Paying with a voucher**: out of scope for v1 (guest pays by card). OK?
10. **Language of the guest screen**: English only (like the voucher texts), or follow the host's NL/EN switch?
11. **Training**: who gives it, and is it part of the existing host briefing?
12. **Roster changes after booking**: a future slot is offered because a host is rostered now. If the roster changes later, who notices that a booked game has no host (a check in OS, or the planner as today)?

## 6. January build plan (from about 10 January 2027)

1. Rik answers the open questions above (commission, order of steps and staffing are decided).
2. Quinbook TEST run, with Rik's OK: one far-future open slot, Rik's test contact 6736797, `internalInfo: TEST-UPSELL`. Prove: cart on a slot with a `priceAdjustment` (does `calculate` apply the 15%?), checkout first, a EUR 1 SumUp test or fake `transfer` payment, then cancel and check the slot is open again.
3. App (stream/app): `GET /api/rounds?order=<id>&days=7` (server-side calendar read per day, U3 rule, L1NDA host check per slot, prices from pools, no personal data to the tablet), the "Nog een ronde?" button in Players, the two screens, checkout-first booking with cancel on every failure path, sale-line kind `round`.
4. OS: count `round` lines per host; commission rule EUR 0 (no commission).
5. Training page into the host briefing.

## 7. What was touched

- Quinbook: GET calls only (request ids above). **Nothing created, changed or deleted.** No carts.
- L1NDA: GET calls only (shifts for 16 and 19 Dec, layers); nothing changed.
- SumUp, Vercel: not touched.
- Repo: `docs/streams/upsell.md`, `docs/streams/upsell-screens/*.png`, `docs/prototype/upsell.html`, `scripts/upsell/u1-open-slots.mjs` (read-only probe).
