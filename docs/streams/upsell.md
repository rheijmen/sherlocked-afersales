# Stream: Upsell "Nog een ronde?" (branch stream/upsell)

Goal (Rik, 2026-12-16): after a group has played, the host can offer another round, today or on a coming day ("come back tomorrow"). For a played booking the After Sales tablet shows which following slots (same room, another Beurs room or Sherlock's Brain Fog) are still open today, with the price for that group size, and the host sells it on the spot. Plus a short host training.

Status 2026-12-16: **research and design only**. Rik picks this up around 10 January 2027. No production code, no Quinbook writes, no deploy. Everything below is read-only evidence, a clickable prototype and drafts.

**Update 2026-12-28: scope widened to route 2** ("Ga voor route 2, samen met Nog een ronde", Rik via the orchestrator): the same screen also books a later visit with 15% off. The plan for that is **section 8**; the prototype now shows both.

Contents: 0 Rik's decisions, 1 Quinbook research, 1b Staffing check (L1NDA), 2 Booking route, 3 UX proposal, 4 Host training draft, 5 Open questions, 6 January build plan, 7 What was touched, 8 Route 2 plan (2026-12-28).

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
| H5 | Do open Quinbook slots have a host? | Calendar for 30 Dec - 6 Jan against the L1NDA shifts (2026-12-29) | **66 open room slots, all 66 with a host** on that room for the whole slot. On 16 Dec, three Vault evening slots of 20 Dec were open without a host | first and last calendar read `c42ff9a592c141fab028c7e047090357`, `4e104405670b4480995e9fd93e6e93b7` | Usually equal, not always: keep both checks |
| H6 | How far ahead does the roster run? | L1NDA shifts per two weeks, 4 Jan - 28 Feb | **Every day has Architect, Vault and Alchemist shifts up to and including 28 Feb** (later not checked). Brain Fog shifts on most days until 5 Feb, none seen after | live calls 2026-12-29 (no request id) | The earlier assumption "planned one week ahead" was wrong. The host check works for "Later" too |
| H7 | Do slots carry a discount outside `priceAdjustment`? | `options` on the same 66 slots | 2 slots have template "10% + 30 mins" (`discountPerc 10`, `offset 30`): 30 Dec Vault 22:00, 1 Jan Architect 20:00. 3 slots have a `priceAdjustment` | `f5b0392d0f3b482f8c7fe46935b9308f`, `cf3a90cb5c28446f8ef42932193ec553` | Slot discounts exist in two forms; `priceAdjustment` was filled for both in the Quinbook "T8" test, so that field detects them. `offset 30` is probably the online booking cut-off in minutes: not proven |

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

## 8. Route 2 plan: one booking screen for "Nog een ronde?" and "Volgende keer", 15% off (2026-12-28)

Rik (2026-12-28, in the orchestrator session): "Ga voor route 2, samen met Nog een ronde". Route 2: the host books for the guest in the host app (room, date, slot, players), the app creates the booking in Quinbook with 15% off, and the guest pays on the Solo as with today's sales. Origin: a host asked for it as an alternative to selling a voucher. **Plan only**: no build, no live calls in this step. Quinbook facts come from docs/streams/quinbook.md on stream/quinbook (commit 464b76a, "Next room on the spot with 15% off: route options A-F") and sections 1-2 above.

### 8.1 One flow, one screen

Prototype: `docs/prototype/upsell.html` (demo data; landscape and portrait screenshots in `docs/streams/upsell-screens/`).

| Step | Screen | Taps |
|---|---|---|
| 1 | Players, today's bookings: each has "Nog een ronde?" | 1 |
| 2 | Booking screen. Top: "Op naam van Sanne" (the booker of that booking) with "Andere gast", and the player stepper (starts at the group size). Then day buttons: Vandaag, Morgen, the next 5 days, "Later" (calendar). Then one tile per room with its open slots, each with the normal price struck through and the new price. Opens on the first day with a fitting slot | 1 (pick a slot); +1 for another day |
| 3 | Guest-facing offer (English): room, day and time, players, old price struck through, new price, no percentage, "Other time" / "Book" | 1 |
| 4 | Pay on the Solo (booking already made, see 8.5) | card |
| 5 | "Geboekt: The Architect · ma 28 dec 10:00 · 5 spelers. Bevestiging naar s***@g***.com" + "Klaar, uitloggen" | 1 |

"Nog een ronde?" (today, the next free slot, same group) and "Volgende keer" (any later date) are the same screen: today is just the first day button. Four taps plus the card in the common case; five with another day; six with "Later". Big targets: day buttons 56 px high, slot buttons 60 px, room tiles 2 per row in portrait (768x1024) and 3 in landscape (1024x768). No small print: a slot that cannot be booked says so on its tile in one or two words ("Vol", "Geen host", "Niet voor 7 spelers"). Text on the host screens is one line per element; the guest screen has no host data, no other bookings and no full email.

![Booking screen, landscape](upsell-screens/2-pick.png) ![Booking screen, portrait](upsell-screens/2-pick-portrait.png)

![Guest picker](upsell-screens/2d-guest-picker.png) ![Later date](upsell-screens/2e-later-date.png)

![Guest offer, later date](upsell-screens/3-guest.png) ![Slot with its own discount](upsell-screens/3c-guest-slot-discount.png) ![Payment cancelled](upsell-screens/4b-failed.png)

### 8.2 Whose booking it is

- **Default: the booker of the booking the host started from** (R1: `iCustomer` of today's order). Quinbook mails them the normal booking confirmation (`silent:false`), so the group has the date in writing.
- **"Andere gast"** opens the same picker the cart uses (decided 2026-12-16, `CART_GUEST_REQUIRED`): Net klaar / Speelt nu / Begint straks from today's list, or "Ander e-mailadres" (R3: find by order search on the email, else created at checkout). One guest per booking.
- **Booking and merch in one payment, in principle** (Rik, 2026-12-29: "In principe in 1 betaling"). After "Book" the booking goes into the cart as a line ("The Architect · do 17 dec 10:00 · 5 spelers -15%"), the host can add merch (or a voucher) for the same guest, and one Solo payment covers everything. One guest per cart, as decided.
- **Two Quinbook orders, one Solo payment (proposed).** The booking is its own order (book first, holds the slot, carries the coupon); the merch is a second order, made after payment as the cart does today. Both get a payment record `sumup` with the same SumUp transaction code, each for its own amount (partial payments are documented). Why not one order: the 15% coupon works on the whole cart, so it would also discount the merch (no merch discount, Rik 2026-12-03), and merch is 21% VAT against 9% for the room; Quinbook cannot limit the coupon to the room line by API.
- If proof P12 (one SumUp payment split over two orders) fails, the fallback is two Solo payments in a row, still from one cart ("Eerst de boeking, dan de rest").

### 8.3 How the 15% is applied

**Chosen: a one-time coupon per booking** (option A below). Rik, 2026-12-28, in the Quinbook session: "Eenmalige coupon" (relayed by the orchestrator). **T1 result (Quinbook stream, 2026-12-28, commit f087c70 on stream/quinbook; cleaned up, no booking or mail):** a 15% coupon with `availableCount 1`, `oncePerOrder`, 24 h validity and `iValidCustomer` was accepted on a cart (The Architect, 4 players, list 159.00) and listed there, but **not applied**: `calculate` still gave 159.00, with `couponErrors [{iCoupon, error 64}]`. Error 64 is undocumented. Suspected cause: `iValidCustomer`, because a cart has no customer before checkout (unproven). A follow-up with a company-wide coupon (no `iValidCustomer`) waits for Rik's OK in the Quinbook session. **So the plan does not rely on `iValidCustomer`.**

**Follow-up (Quinbook stream's "T1b", 2026-12-28; cleaned up, details in docs/streams/quinbook.md on stream/quinbook):** the same coupon **without** `iValidCustomer` (stored by Quinbook as company-wide) on a cart for The Architect, 4 players: `calculate` 159.00 → **135.15**, `totalDiscount` 23.85 (exactly 15%), VAT 9% 11.16 on the paid amount, no `couponErrors`. The two runs differed only in `iValidCustomer`, so error 64 = the customer binding.

| Coupon fact | Status |
|---|---|
| A 15% one-time coupon on a room cart gives exactly 15% off in `calculate`, VAT on the paid amount | **Proven** (Quinbook stream, 2026-12-28) |
| Binding the coupon to a guest (`iValidCustomer`) | **Does not work** on a cart (error 64); not used |
| The discount survives checkout (order total) | **Proven** (P2) |
| Coupon is single use (`availableCount 1`) | **Proven** (P3): a second cart gets no discount (calculate 159.00, `couponErrors` error 2; coupon test says `invalid_free_count`). But adding the used coupon still returns 200 |
| Mail and invoice show the discount | Not proven (P8) |
| SumUp payment of the discounted total | Payment record proven (P2); real card on the Solo not proven (P7) |
| Coupon on a slot that has a `priceAdjustment` | Not proven (P6) |

Naming: the Quinbook stream's T1, T1b and T3 map to this plan's P1 and P2 (8.6).

How it works: the app creates `POST /v1/Coupons/discount {discountPercentage:15, availableCount:1, oncePerOrder:true, validFrom: now, validUntil: <see validity below>, alias: "BEURS-<sale id>", description: "Beurs route 2, host l1nda-<id>"}`, adds it with `POST /v2/order/cart/{id}/coupons {iCoupon}`, runs `GET calculate` (expect `coupons[].totalDiscount` = 15% of the room line and an empty `couponErrors`), then checks out. The guest's confirmation and invoice show a normal coupon discount; VAT (9%) is on the amount paid. What protects a company-wide one-time code (no guest binding):
- **Single use: proven** (P3, Quinbook "T4", 2026-12-28): `availableCount 1` works for one booking; a second cart gets no discount. Adding a spent coupon still answers 200, so the app **must check `calculate` before payment**: discount > 0, no `couponErrors`, total equal to the expected price. Otherwise it stops ("Korting lukt niet. Meld het de manager.") and takes no payment.
- **Created at the moment of booking**: the coupon exists only from "Book" until checkout, normally under a minute.
- **Validity: up to and including the play date** (Rik, 2026-12-29, in the Quinbook session, relayed: "Tot en met speeldatum"). `validUntil` = end of the play date in Amsterdam time, sent in UTC. An expired coupon is dropped like a disabled one (P14), so 30 minutes was too short.
  Known limit: a booking moved to a later date outlives its coupon, and the Players guard then blocks "add players". Moving `validUntil` with `PUT /v1/Coupons/{id}` should solve it: extending is proven (Quinbook "T6"), rescheduling a coupon booking is not (P16).

  The guards are single use (P3) and the `calculate` check. The app disables the coupon where it stops or cancels a sale itself. A booking cancelled elsewhere releases its coupon; that is an accepted risk (8.8 item 5).
- **Never shown**: the code (alias) is not on the tablet or the guest screen; only the server knows it. Quinbook's confirmation or invoice may show the coupon line, but by then it is spent.
- **Never disable a coupon after a completed sale** (correction, Quinbook stream "T5", stream/quinbook commit 6d50a5b, 2026-12-29). On a later "add players" for a booking whose coupon is disabled, `to-cart` silently drops the coupon and `calculate` returns full price with no error. Example: 3 players with 15%, 126.65 paid, +1 player: coupon enabled → 135.15, pay 8.50 (correct); coupon disabled → 159.00, would pay 32.35 (wrong). What protects instead is proven single use (`availableCount 1`, P3) plus the app's `calculate` check before the Solo.
- **Disable only on a stop before a sale**: cancel, decline, timeout, slot gone, crash sweep (8.5).
- **Optional, if follow-up tests show they work**: `validSlotStart`/`validSlotEnd` set to the chosen slot, so even a leaked code only fits that one slot. Binding to the guest (`iValidCustomer`) is unproven and not used.

The remaining risks: (1) two carts holding the same unused coupon at the same moment (not proven, P10); every coupon is created for one cart only, so this only happens if the code leaks within seconds. (2) Cancelling a paid booking later releases its coupon again (P2). That coupon could then be reused once in a new cart; the app only ever adds coupons it just created itself, so this needs a leaked code. Accepted (8.8 item 5).

Options considered:

| Option | Status |
|---|---|
| A. One-time coupon per booking | **Chosen** (Rik, 2026-12-28) |
| C. Line price (`manualAdjustment`): the app sets the room line to the final price | **Fallback only**, if A fails in a later proof. Not proven on a room line; the invoice shows a lower line price instead of a discount; a manualAdjustment removes coupons (portal note) |
| B. One standing 15% code | Rejected: can leak and be used online on any room; no per-sale trail |
| D. Slot price adjustment | Rejected: changes the slot for every buyer, online too |

**Slots with their own discount** (Rik, 2026-12-30, in the orchestrator session: "Ja, akkoord met alle drie de voorstellen, Bij een kleine slotkorting krijgt hij wel minder dan 15%"). Replaces the 2026-12-29 rule that hid them. For "Nog een ronde?" and "Volgende keer" alike:

| Slot | App |
|---|---|
| No own discount | 15% off through the one-time coupon |
| Any own discount, small or large | Sell at the price Quinbook shows online, **without** a coupon, also when that is less than 15% off |

The screen shows only the normal price and the new price, never a percentage.

Why no coupon on such a slot: Quinbook refuses it (`items[].couponErrors` error -444, price stays at the slot's own discount; Quinbook "T8", 2026-12-29: Architect 1 Jan 20:00 list 169.00, 152.10 with and without; Vault 31 Dec 10:00 list 199.00, 189.05 with and without). Detect it when listing, from `slot.priceAdjustment` on the calendar (also filled for the `options` form in that test), before any coupon is created. In that scan 3 of 826 free slots had their own discount.

**Check before the Solo.** With a coupon: `calculate` total = 85% of the list price, `totalDiscount` > 0, no `couponErrors`. Without a coupon: `calculate` total = the price shown to the guest (`totalDiscount` stays 0; the discount sits in `subtotal` and `items[].adjustedPrice`). Anything else: no payment is started.

**Room limit (app-enforced).** Quinbook cannot restrict a coupon to rooms by API (`validEvents` is read-only). The app enforces it in three places: (1) the server only lists slots of The Architect (12943), The Vault (12770), The Alchemist (14287) and Sherlock's Brain Fog (21097), from config; (2) the server builds the cart itself from the chosen slot id, never from tablet input, and refuses any other `iEvent`; (3) the coupon is created for that sale only. Time Crimes and Parlay stay outside this project, including tests (Rik, 2026-12-28, relayed): no test, mock or proof uses them. Optional extra: `validSlotStart`/`validSlotEnd` on the coupon set to the chosen slot, if a proof shows these fields work as documented.

### 8.4 What is stored for attribution, and what OS would need

The app writes, per booking sale, to its own sale log (OS database, as for other sales):

| Field | Example | Why |
|---|---|---|
| sale id, created at | `sale_…`, timestamp | Link everything |
| host id | `l1nda-123` (logged-in host) | Attribution; commission if Rik wants it |
| kind | `booking` with subtype `round_today` or `next_visit` | Count both separately |
| source order | today's `iOrder` the host started from | Which group it came from |
| new order | new `iOrder`, order number | The booking itself |
| coupon | `iCoupon`, alias `BEURS-<sale id>` | Proof of the 15%, cleanup |
| room, slot start, players | 12943, 2026-12-28 10:00, 5 | Reporting |
| list price, discount, paid | 169.00, 25.35, 143.65 | Margin and VAT check |
| SumUp transaction code, tip | `TX…`, 0.00 | Payment proof; tips flow as today |
| guest | masked email only | Privacy: full email stays in Quinbook |

In Quinbook: order `internalInfo` "Beurs route 2, sale <id>, host <name>" and the coupon `description`. Quinbook has no host field, so OS stays the source for attribution.

OS would need (not asked yet): a category `booking` in After Sales > Settings with its commission rule per subtype: `round_today` EUR 0 (Rik 2026-12-16), `next_visit` EUR 10 fixed, like a voucher (Rik 2026-12-28), the count of bookings per host next to vouchers in the overview and CSV, and a reversal when a booking made this way is cancelled or refunded later (the commission and the count go back, as for a refunded voucher). Open for OS: whether a later no-show or reschedule changes anything (proposal: only a refund counts as a reversal).

### 8.5 Failure cases

Order of the sale (book first, Rik 2026-12-16): re-check the slot → create coupon → cart + coupon → calculate → checkout (`silent:true` until paid) → Solo → payment `sumup` on the order → confirmation mail (resend, or checkout `silent:false` if P8 shows the mail only goes after payment).

With merch in the same cart (Rik 2026-12-29): at "Afrekenen" the app re-checks the slot, books the room order (coupon, calculate check, checkout), then charges **one** Solo payment for room + merch. After "paid": payment record on the room order, then the merch order (cart, checkout, payment record) as the cart does today, both with the same SumUp code. If the Solo fails, only the room order exists and is cancelled; there is no merch order yet. If the merch order fails after payment, the existing retry of the cart applies; the booking stands.

| Case | What the app does | What the guest sees |
|---|---|---|
| Slot taken between showing and "Book" | Re-check just before the cart (calendar for that slot); if gone, or if checkout fails with a slot error: disable the coupon, delete the cart, back to the booking screen with a fresh list | "Net weg. Kies een andere tijd." No payment started |
| Price changed (calculate differs from the shown price) | Show the calculated price on the guest screen and ask "Book" again | New price before paying |
| Coupon not applied (`calculate` shows no discount or a `couponErrors` entry) | Stop before the Solo; disable the coupon, delete the cart or cancel the order; log it | "Korting lukt niet. Meld het de manager." Nothing charged |
| Later: host opens Players on a booking made with a route-2 coupon | With the coupon still enabled, add players keeps the 15% (proven, Quinbook "T5"). The app stream has built a guard for live Players: it blocks when the booking's discount would be lost (release d1ae704, run against live Quinbook on a TEST order, Quinbook "T7": coupon enabled → allowed, 8.50; disabled → `DISCOUNT_LOST`, order unchanged). Players compares the new total with and without the coupon before the Solo | "Spelers toevoegen kan niet bij deze boeking. Meld het de manager." |
| Card declined | Up to 3 tries as today (same booking, same order) | "Probeer opnieuw" |
| Payment cancelled on the Solo, or host taps Annuleer, or timeout | Cancel the new order (`refundMethod: none`, no money taken), disable the coupon, check the slot is open again; log the sale as `failed` with reason | "Niet geboekt. Er is niets afgeschreven en de boeking is vervallen." |
| Tablet closes or app crashes after checkout, before payment | Server-side sweep: an unpaid route-2 order older than 15 minutes is cancelled and its coupon disabled; the login notice shows it to the host | The booking does not stay as an unpaid ghost |
| Coupon created but never used (any stop before a sale) | Disable at once; it also expires after the play date | - |
| Payment taken but Quinbook payment call fails | Same retry as today's sales (idempotent payment call); after retries: host sees "Betaald, boeking nakijken" and the sale is flagged for the manager | Booking exists; the manager fixes the payment line |

### 8.6 Steps, order, and what must be proven live first

Test names in this plan are **P1-P9** (proofs), so they do not clash with the Quinbook stream's T1/T1b/T3. Each live test needs Rik's OK in the Quinbook session; nothing runs from this stream.

| # | Proof | What it shows | Status |
|---|---|---|---|
| P1 | 15% coupon on a room cart, calculate only (Beurs room or Brain Fog, never Time Crimes or Parlay) | Coupon gives exactly 15%; VAT on paid amount | **Proven** (Quinbook "T1b", 2026-12-28: 159.00 → 135.15). Guest binding fails (error 64, Quinbook "T1"), not used |
| P2 | Checkout with the coupon and a customer, payment record `sumup` of the discounted total, then cancel | Discount survives checkout; `sumup` record completes the order; cancel frees the slot and releases the coupon | **Proven** (Quinbook "T3", 2026-12-28: total 135.15, discount 23.85, VAT 11.16; fake payment record, no card; after cancel usedCount 0, coupon still enabled) |
| P3 | A **second** order with the same coupon (`availableCount 1`) | Single use | **Proven** (Quinbook "T4", 2026-12-28): no discount on the second cart, error 2, `invalid_free_count`; adding it still returns 200 |
| P4 | Disable the coupon right after a completed order | Paid booking unchanged | Proven (Quinbook "T4"), **but withdrawn as practice**: a disabled coupon breaks a later add players (P11). The app does not disable after a sale |
| P5 | Checkout, then cancel **without** payment | Failure path of 8.5: no booking left, slot free, coupon released (then the app disables it, as a stop before a sale) | Partly covered by P2 (cancel after a payment record); the unpaid case ran on a shop item in P7 attempt 1 (order cancelled, coupon usedCount 0); freeing a room slot without payment is not run |
| P6 | 15% coupon on a slot with its own discount, both forms | Whether they stack | **Proven: refused**, no stacking (Quinbook "T8", carts only): error -444, price stays at the slot discount |
| P7 | Real card payment on the Solo with a 15% coupon: item TEST-ROUTE2 (iSku 241687, EUR 1.20, 9%), then refund. Script `scripts/upsell/p7-card-proof.mjs` | Coupon + real SumUp transaction code on one order. Not covered: a room booking paid by card | **Proven** (2026-12-30 14:57, Rik's OK and card, Solo Vault-Architect). `calculate` 1.02, discount 0.18; order 12045991; tx TAAA9DENN3K (id 0fe49b98-5810-4407-8733-ab96f22c5054), contactless, EUR 1.02, no tip; `sumup` payment record 200; order read: status 6, totalPayed 1.02, discount 0.18, tax 9. Refunded EUR 1.02 (201, REFUNDED), order cancelled (status 8, totalPayed 0), coupon 4631263 disabled, usedCount 0. Finding: a refund within about 10 s of the payment gives 409 "not refundable in its current state", a few seconds later 201: the app must retry a refund. Attempt 1 (14:52): no card seen (entry_mode `none`, tx TAAA9DEKZN6 FAILED, nothing charged); the script cancelled order 12045931 (status 99) and disabled coupon 4631245 by itself |
| P8 | Guest mail and invoice of a route-2 booking | The confirmation and invoice show the discount clearly, VAT on the paid amount | **Invoice proven, confirmation mail needs a fix** (2026-12-31 14:46-14:51 UTC, Rik's OK; order 12052147, slot discount 5%, payment record `sumup` 151.05 with reference TEST-NO-REAL-MONEY, no card; cancelled with refundMethod `onsite`, slot open again). Invoice 01905170.00038739: 159.00 struck through, 151.05, VAT 9% 12.47. **An order with `silent:true` never gets the confirmation**: `resend-confirmation` answered `success: true` twice on the paid order, and twice on the unpaid orders of the first run, and no mail came. After `PATCH /flags {silent:false}` the same resend arrived in 11 s. That PATCH itself also mails "Your Order - Update". The confirmation shows 151.05, not the normal price, and carries the invoice. Quinbook mails "Your booking was not completed" when an unpaid order is cancelled, also when silent. **Checkout with `silent:false` is no option** (2026-12-31 15:05 UTC, order 12052324, TEST-ROUTE2 EUR 1.20): "Thanks for your booking!" went out 37 s after the checkout, while the order was still unpaid, and nothing followed in the 70 s after the payment. So the app keeps the silent checkout and, after the payment, does `PATCH /flags {silent:false}` + resend: the guest gets two mails ("Your Order - Update" and the confirmation with the invoice). **One mail was not found** (2026-12-31 16:13 UTC, orders 12052672 and 12052675, TEST-ROUTE2): a silent hold (`nonbinding:true`), then payment and `PATCH /flags {nonbinding:false, silent:false}`, in both orders of those two steps, also gave two mails each. Every PATCH that lifts `silent` mails "Your Order - Update". Way out: Quinbook makes `resend-confirmation` work on a silent order. **Not covered**: a booking with our coupon |
| P9 | Crash sweep: unpaid route-2 order older than 15 minutes is cancelled and its coupon disabled | 8.5 crash case | App test only (no live call needed beyond P5) |
| P10 | Two carts holding the same unused coupon at the same moment | Whether a race can give two discounts | Not proven; low risk (one coupon per cart, created at "Book") |
| P11 | Add players later to a booking that carries a coupon (Players feature: to-cart, PATCH, checkout adopt) | Price stays correct with the coupon | **Proven with the coupon enabled** (Quinbook "T5", 2026-12-29: +1 player costs 8.50 at 15%). With the coupon disabled the discount is silently lost |
| P14 | Add players to a booking whose coupon has **expired** | Whether an expired coupon is dropped like a disabled one | **Proven: dropped** (Quinbook "T6", 2026-12-29): 3 to 4 players gives 159.00, error 16, 32.35 to pay instead of 8.50. Moving `validUntil` forward restores 135.15 |
| P15 | (dropped 2026-12-30, see 8.8 item 5) | | |
| P16 | Move a coupon booking to a later date, extend `validUntil`, then add players | Discount survives a reschedule | Not proven |
| P17 | Sell a slot with its own discount without a coupon, end to end | A normal sales path since 2026-12-30 (8.3), and the usual one for today and tomorrow | **Booking part proven** (2026-12-31 14:35 UTC, Rik's OK, the app's own code; order 12052099, The Architect, 2 Jan 09:00, slot discount 5%, test customer, no payment): list 159.00, shown 151.05, `calculate` and order total 151.05, VAT 12.47, `totalDiscount` 0, no coupon. After the cancel (status 99) the slot was open again at the same price; closed for about 30 seconds. **Not covered**: the card payment and the payment record on such an order |
| P18 | Add players to a booking sold at a slot discount; and to a coupon booking whose slot later got its own discount | Price stays right. The live Players guard compares `totalDiscount` and cannot see a slot discount | **Proven for a slot discount** (same run): 3 to 4 players, new total 161.05 = 151.05 + the list price difference 10.00, adopted as order 12052108. Quinbook alone would give 160.55 (5% off the extra 10.00 too); the list-price rule pins the line, so the guest pays 0.50 more. The app's price code ran; the checkout was the same call from the test script, without a payment record. **Not proven**: a coupon booking whose slot later got its own discount |
| P12 | One SumUp payment split over two orders (room order + merch order), same transaction code, each its own amount | One Solo payment for booking + merch | Not proven. Fallback: two Solo payments |
| P13 | 15% coupon on a mixed cart (room + merch) | Only if we ever want one order: does the coupon hit merch, and how is VAT split | Not planned; the plan avoids it with two orders |

Build order after the proofs: (1) server: slot list per day with room filter and host check (`GET /api/rounds?order=<id>&days=7`, plus `&date=` for "Later"), (2) server: booking sale (coupon, cart, calculate, checkout, payment, cancel and sweep), (3) tablet: the screens of the prototype, (4) OS log kind `booking`, (5) behind a switch (`ROUTE2_ENABLED`, default off), preview only, then Rik's OK for production.

### 8.7 Rik's decisions and what is still open

Decided (2026-12-28):
1. **Commission on a "Volgende keer" booking: EUR 10 fixed**, equal to a voucher ("Ja. 10.eur", in the orchestrator session). "Nog een ronde?" today stays without commission (2026-12-16). Whether OS makes the amount a setting is for the OS side later.
2. **Slots with their own discount** (2026-12-30, orchestrator session): sold at the online price without a coupon, also below 15% off; no percentages on screen. Replaces the rules of 2026-12-28 and 2026-12-29 (8.3).
3. **15% also on today's round** ("Nog een ronde?"), as in the mock (orchestrator session).
4. **One-time coupon per booking** ("Eenmalige coupon", Quinbook session; 8.3).
5. **Booking and merch in one payment, in principle** ("In principe in 1 betaling", 2026-12-29). Proposed as two Quinbook orders with one Solo payment (8.2, P12).
6. **No host, no slot, on every date** (2026-12-29: "als er geen host is dan kan het niet. Dus alleen wat mogelijk is via de online agenda"). The app offers a slot only if Quinbook has it open for booking **and** L1NDA has a host on that room for the whole slot. A date without a roster is not offered. See H5-H7 in section 1b.
7. **Coupon valid up to and including the play date** ("Tot en met speeldatum", 2026-12-29, Quinbook session, relayed; 8.3).
8. **Real card proof with a TEST item** of EUR 1.20 ("Testitem", 2026-12-30): a EUR 1.02 charge, refunded (P7).
9. **Quinbook is the only source for open slots** (2026-12-30): the planner closes unstaffed slots there. Until that is routine the L1NDA check stays, behind one switch.
10. **Player limits live only in Quinbook** (2026-12-30): The Alchemist gets minimum 4 there; the copies in the app and the portal go. The Quinbook stream first checks the impact, read-only.

Working assumption (not a decision): route 2 is offered **next to the voucher**, not instead of part of it.

Still open:
None. (Suggested by this stream, not decided: one real card-paid room booking with refund as a last check before go-live.)

Timing: build starts around 10 January 2027 unless Rik says earlier. Plan only until then; nothing live.

### 8.8 One source per fact: check of this plan (2026-12-30)

Rik's general rule of 2026-12-30: one single source of truth per fact, no overlapping logic, cheapest logical setup. Proposals only; items marked **Rik** change something Rik decided or how Sherlocked works.

| # | Second copy or overlap in this plan | Owner | Simpler option |
|---|---|---|---|
| 1 | The app checks the L1NDA roster on top of Quinbook's availability | Quinbook | **Decided (Rik, 2026-12-30)**: the planner closes unstaffed slots in Quinbook, which also stops online sales of slots without a host. Until that is routine the L1NDA check stays, built so it can be switched off in one place |
| 2 | Player minimum and maximum per room in app code (`ROOM_BOUNDS`) | Quinbook ticket pools (`minOrder`/`maxOrder`) | Use the pool's limits for new bookings. They differ for The Alchemist: Rik's policy is 4-6 (2026-05-10, also in the booking portal), Quinbook's pools hold 2-6 (read 2026-12-30). The others already match: Architect 2-6, Vault 4-7, Brain Fog 2-6 (no app copy). **Decided (Rik, 2026-12-30)**: set the minimum of 4 in Quinbook, then the copies in the app and the portal can go. Until then the app's policy wins. To check with the Quinbook stream first: what else the change touches (online booking, portal, bookings of 2-3 players that already exist) |
| 3 | List price, discount, room, players and masked guest stored in the sale log | The Quinbook order | Direction: store only sale id, host, order id, paid amount, SumUp code, category and slot date; read the rest from the order. First check with the OS orchestrator which columns After Sales, the commission download and My Sherlocked use; drop nothing they need, and OS must not call Quinbook per line |
| 4 | Subtype `round_today` / `next_visit` stored next to the slot date | Follows from sale date and slot date | Store one of the two, not both. Commission amounts live only in OS; the app never knows the EUR 10 |
| 5 | Periodic check that disables coupons of bookings cancelled outside the app (P15) | Quinbook order status | **Dropped** (orchestrator, 2026-12-30; Rik's own words were only "Tot en met speeldatum"). The app disables a coupon where it stops or cancels a sale itself. Accepted risk: a booking cancelled elsewhere releases a coupon whose code our screens never showed (whether the guest mail shows it: P8) |
| 6 | "At least 10 minutes from now" in the app | Quinbook's own online cut-off, if it has one (`offset`, unproven) | Use Quinbook's cut-off if readable; otherwise one config value |
| 7 | Our own rule about which discounted slots to show | Quinbook sets the slot price | **Decided (Rik, 2026-12-30)**: show every open slot at Quinbook's online price; our 15% only where the slot has no discount of its own (8.3) |
| 8 | 85% worked out in the app for the slot list | Quinbook `calculate` | Keep as a preview, from one server config value that also sets the coupon percentage; `calculate` decides what is charged |

Already right: room prices are read live from Quinbook (existing `room-prices` code, reuse it), the guest picker is shared with the cart, SumUp owns the payment and tip.

**Slot discounts hit "Nog een ronde?" for today (read-only, 2026-12-30 10:40).** The scan of "3 of 826 free slots" looked six weeks ahead and hides this. On 16 Dec, 5 of the 6 open room slots of that day carried 15%. On 30 Dec the only open slot today (Vault 22:00) carries 10% and the only one tomorrow (Vault 10:00) 5%; the 61 open slots of 1-6 Jan carry none (calendar reads `c0f4d15e76174c91a4e107697e624c08`, `3c763a0f74224b23ac24bbc0930b46b9`). The old rule (hide any own discount other than 15%) would have left the app nothing to offer today or tomorrow; Rik replaced it the same day (8.3).

### 8.9 Handover to the "Sherlocked OS" project (2026-12-31)

The project plans, merges and deploys this work since 2026-12-30 (docs/DEPLOYS.md). Where this file says "orchestrator", read: that project. Design is finished; nothing of route 2 is built or live.

- **Start from** 8.1-8.8, the mock `docs/prototype/upsell.html` and Rik's decisions in 8.7. Check `main` right before the build: player limits from Quinbook (PR 23) may have landed.
- **Refunds:** retry only on SumUp's 409 "not refundable in its current state", a few times with a growing pause. Never retry on a timeout or unknown answer: that could refund twice. `src/lib/test-payment.ts` refunds once without a retry (switched off in production on 2026-12-30).
- **Cancelled orders:** rely on the `cancelled` field, not on the status number (seen: 99 when cancelled unpaid, 8 after a payment).
- **Before go-live, each with Rik's OK:** P17, P18, P8; P12 for booking plus merch in one payment (fallback: two payments). See 8.6 for the rest.
- **To arrange:** a `booking` category in OS with EUR 10 for a later date and EUR 0 for today; which `aftersales_*` columns OS reads (8.8 item 3); the impact of a minimum of 4 for The Alchemist in Quinbook (8.8 item 2).
- **Test data left in Quinbook:** item TEST-ROUTE2 (iSku 241687, keep offline until P17, P18 and P8 are done), cancelled orders 12045931 and 12045991, disabled coupons 4631245 and 4631263. Also (2026-12-31, all cancelled, on the TEST contact): orders 12052099, 12052108, 12052147 (invoice 01905170.00038739), 12052324, 12052672 and 12052675.
