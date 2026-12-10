# Sherlocked After-sales: Beurs Shop project plan

Copy of the Claude Doc as of 2026-12-06 (doc revision 174), with the repo name and discovery step numbers adjusted and the architecture diagram left out. Updated in the repo on 2026-12-07 with Rik's choice of option C and the phase 0 results (docs/PHASE0-SUMMARY.md, docs/streams/*.md); the Claude Doc has not been updated yet and needs the same changes.

## Summary

We give hosts one smooth way to sell a value voucher or a shop item in under a minute, close enough to today's process that hardly any training is needed, with Quinbook as the single source of truth and SumUp as the payment device. We investigate the options first and then build the one that fits best.

Today hosts barely sell: generating a gift code in Quinbook takes too many steps, the Atlantis Protocol envelope flow is too complex, and stock and revenue live in a hand-kept sheet last updated on 10 March 2026.

**Gift cards are by far the biggest earner of the shop, so the friction costs real money.**

Chosen on 2026-12-06 (option C): host taps their name, taps a product, taps the guest's email, and the amount appears on the SumUp Solo. After payment the app books the sale as a Quinbook order; Quinbook issues the voucher code and mails it. Sale, host, stock and commission are recorded without anyone typing anything twice. The Quinbook half of this was proven live on 2026-12-06; the SumUp Solo half is still to be tested.

Based on two conversations between Rik and Gunnar, Gunnar's inventory and pricing sheets, and Rik's decisions of 2 and 3 December 2026.

## Goals, conditions and scope

Four goals, three hard conditions.

**Goals**

- Hosts do after-sales in a few taps, with everything else automated.
- Guests only need a card and a product choice. No forms, no handwritten codes.
- Vouchers offer choice: several amounts plus a free amount.
- Almost no training: the sale feels like today's merch sale, and voucher sales earn the host a commission again.

**Conditions**

- One single source of truth, with every item entered once: Quinbook (products, prices, stock, orders, vouchers). SumUp's inventory is not used: it has no API.
- Simple bookkeeping and overview, including stock management.
- SumUp stays the payment device: a SumUp Solo driven by our app through the Cloud API. Card only, no cash.

**Scope per release**

| Release | In scope | Out of scope |
| --- | --- | --- |
| v1 | Host PWA, voucher and merch sales as Quinbook orders, SumUp Solo payment, Stripe fallback, voucher mail by Quinbook, host attribution, Beurs Shop page in OS with stock and reports, Telegram packing-slip intake and stock counts | Online shop and pickup (separate project), post-game mail, cash payments, the SumUp POS tablets |
| v1.5 | Post-game offer mail with host attribution and a timer, replacing the "no time now" QR idea | Physical products in that mail |

## Decisions taken

The voucher becomes a value voucher: the guest buys credit at 15% off and books online themselves. This replaces both the per-room gift card and the Atlantis Protocol envelope.

| Topic | Decision |
| --- | --- |
| Voucher model | Value voucher. Credit is deducted from the booking total; the guest pays the difference if the game costs more. Unused remainder is not refunded. Valid only for the Beurs rooms and Sherlock's Brain Fog, not for games or merch. |
| Day restrictions | None. The weekday, Friday-evening and weekend rules disappear, because the voucher is money, not a room at a tariff. |
| Stacking | Never combinable with last-minute or other discounts. |
| Host commission | EUR 10 gross bonus per voucher sold, paid through payroll. No commission on clothing, accessories or games. |
| Merch pricing | No discount. |
| Tips | Enabled on SumUp, attributed per host, paid out monthly outside the payslip. See note below. |
| Where the flow lives | Option C (2026-12-06): an own touch-first web app for hosts, Quinbook as the shop and source of truth, a SumUp Solo as card reader. The SumUp POS tablets are phased out. Creating vouchers from SumUp POS sales was dropped: SumUp sale data has no guest email. |
| Payment | Card only (debit or credit) on the SumUp Solo; no cash (2026-12-06). Stripe payment link with QR as emergency fallback only. |
| Guest email | Masked buttons for the bookers of the rooms playing now, plus a free field. |
| Source of truth | Quinbook for products, prices, stock, orders and vouchers. Items are maintained in the Quinbook backend (the API cannot create or edit them). Our own log holds only host, payment reference and tips. |
| Reporting home | Sherlocked OS, menu After Sales (Rik, 2026-12-08; was: Beurs > Beurs Shop). Commission overview per host, downloadable; Settings page with commission per category. |
| Hardware upstairs | No SumUp tablet purchase for The Alchemist until the flow is proven downstairs. Sherlocked already owns two SumUp Solos. |
| VAT groups | Quinbook tax group 13136 "In Person Players" is 9% (Beurs rooms, Sherlock's Brain Fog, vouchers). Group 14214 "Products" is 21% (merch, Atlantis Protocol). Mary's Dream Journal is a book, so 9%; its Quinbook item must be corrected. |
| Voucher restriction | Quinbook cannot restrict vouchers to activities (Quinbook, 2026-12-07). Accepted limit (2026-12-07): the setting "no vouchers on a different tax rate" keeps 9% vouchers off everything at 21% (merch, Atlantis, Studio, Time Crimes); the small 9% gap (Parlay-1, room extras) is accepted. Voucher and mail state where it is valid. |

**Voucher amounts**

| Credit | Guest pays (15% off) | Covers |
| --- | --- | --- |
| EUR 150 | EUR 127.50 | The Architect, small group |
| EUR 200 | EUR 170.00 | The Vault 4 to 6, weekday |
| EUR 230 | EUR 195.50 | The Alchemist 3 to 4 |
| EUR 250 | EUR 212.50 | The Alchemist 6, The Vault 7 |
| Free amount | 15% off | Anything else, minimum of >100 |

Four fit a touch screen and match the room prices in Gunnar's pricing sheet; the amounts are a setting, not code.

Credit and price are two separate numbers: the Quinbook voucher item holds the credit ("Voucher value", EUR 150) and the price ("Gross price", EUR 127.50). Selling the item as an order issues a voucher with both (proven on 2026-12-06 with a EUR 1.00 / 0.85 test item), so the 15% is never a discount typed at the till.

**Tips.** The Belastingdienst position of May 2025 treats tips that the till registers and the employer passes on in full as third-party wages: the employer does not withhold payroll tax, and the employee declares them in their own income tax return. Two conditions:
1. Sherlocked has no say over how tips are spent, and wages are set without counting on tips. So "tax-free" is not available, but "outside payroll" is.
2. Add one line to the host contract and have the payroll administrator confirm before go-live.

Sources: [Salaris Vanmorgen](https://www.salarisvanmorgen.nl/?p=68980), [Taxence](https://www.taxence.nl/?p=151867).

## Discovery: options to investigate

The aim is the smoothest sale with almost no training, so every option is judged first on how close it stays to today's process.

**Outcome (2026-12-06): Rik chose option C.** Comparison and evidence: docs/PHASE0-SUMMARY.md. The table below is kept for the record.

| Option | What the host does | What has to be true | Training |
| --- | --- | --- | --- |
| A. Stay in the SumUp POS | Rings up a voucher like any shop item; the guest pays as today | SumUp tells us, by API or webhook, that the voucher was paid, who sold it (for instance through a SumUp profile per host), and the guest's receipt email | Almost none |
| B. Quinbook as the till | Creates the voucher in a shortened Quinbook flow, then uses the SumUp button under Payments | Quinbook offers a quick path or a preset voucher product that cuts today's steps to a few taps | Low, Quinbook screens stay |
| C. Own host app (chosen) | Taps name, product, guest email, Charge | SumUp Cloud API on a Solo reader, plus a device to run the app | Low, one new screen |
| D. SumUp for payment, one small page for the voucher | Sells in SumUp as today, then taps one page that issues the code and mails it | The page opens from the tablet and knows who sold | Low, one extra step |

**Judged on.** Training needed (target: none); steps compared with today; host attribution, which every option needs because the EUR 10 commission depends on it; Quinbook as the single source of truth; automatic voucher mail and stock; effort and risk.

**Where stock lives.** Quinbook. It lowers stock on every sale, mails when stock drops below the minimum and hides items at zero from the TicketShop. It has one stock figure per item and no locations, and the public API can read stock but not book movements. A system without data is worthless, so it starts from a counted baseline.

**Discovery steps.**

1. Write down today's sale step by step: the Trello policy "Policies for guests, After sales", plus watching one host sell a sweater on the SumUp tablet.
2. Find out from SumUp what a POS sale exposes by API or webhook (items, seller, receipt email) and whether a sale can be tagged to a person.
3. Look at SumUp's inventory features, and whether SumUp and Quinbook can be linked for stock, or an external stock tool can connect to both.
4. Walk through Quinbook for the shortest path to a voucher today, and which presets, templates or quick-sale features exist.
5. Ask Quinbook what its new shop module (in beta) will do, so we do not build maintenance screens it is about to replace, and what changes in its pricing.
6. Run the seven feasibility checks below; they weigh differently per option.
7. First prove that a value voucher of a fixed amount can be created in Quinbook by API, because everything else depends on it (check 1; an earlier attempt through the Quinbook connector was refused with a 403, so rights may need to change). Then prove the thinnest possible sale end to end: one product from Quinbook shown as a tile, tapped, and charged on the SumUp reader. If that does not work, stop and rethink before building more.
8. Show a wireframe of the host screens to Gunnar and the host captains, who know how the shop really runs, before anything is built.
9. Compare the options in one table, try the favourite with two hosts, and decide.

## Input from the recorded conversation

The conversation confirms the direction of this plan and adds the points below. The recording is rough in places, so items marked as heard are to be confirmed.

| Said in the conversation | Meaning for the plan |
| --- | --- |
| The only condition: stupid simple, impossible to do wrong. Hosts have had many changes in the past 1.5 years and need time to get used to anything new | Success test for every option: a host who has never seen it sells a voucher without help. Keep the SumUp item-tile look that hosts find easy |
| First thing to test: fetch a product from Quinbook, tap it, charge it. If it works, build on it; if not, stop | Gate of phase 0 is that thin end-to-end proof (discovery step 7) |
| Heard: Quinbook is growing into a suite with items, invoices, quotes and an API, at a higher price; the current Quinbook stays as the lighter version; the shop module is in beta | Ask Quinbook before building our own maintenance screens (discovery step 5) |
| Quinbook statistics are weak: unbooked slots in the past were wiped to save server space, and there is no statistics module yet | Sales and stock reporting come from our own log in OS, not from Quinbook statistics |
| Items already exist in Quinbook (extra player, game journal, with colour and size) but are barely used. Entering items in both SumUp and Quinbook was stopped as too much work | Check 3 starts from these items; every item is entered once |
| SumUp stays for the reader only. The tablet is a closed system that could be traded in or sold. Paying monthly for extra SumUp features is unwanted | Open: cost of a reader-only plan and what happens to the tablet |
| Hosts have almost no time: Saturday turbo shifts run games back to back, nobody watches the shop, hosts now invite guests in after the game | A sale must take under a minute; the post-game mail (v1.5) catches guests who cannot stop |
| The guest list shows people playing now, just finished or about to play, and that window can be set | A setting for the time window around the slot |
| Gift cards and envelopes are still in stock and can be reused. The card holds a value, a valid-until date and a code | The code stays on screen so the host can write it on a card; the validity date has to be decided |
| Free amounts start at EUR 100, because the EUR 10 bonus makes little sense on small vouchers | Feeds the open question on EUR 75 and EUR 100 |
| Pickup of online orders is a separate problem: hosts get mails, Saturdays are hard, and the captains know how the Beurs really works | Out of scope; note for a separate project and ask the captains |
| Board games may leave the shop (meeting with 999 Games on 13 January) | Do not design around board games; see open questions |
| OS has no access rights per section yet, the menu should be called Beurs, and a separate host dashboard is planned | The Beurs Shop needs access rights before it shows commission and tips |
| The shop space is being redesigned: a desk with a tablet and a "Secret Shop" sign. A customer-facing tablet where the host only logs in, and walk-in booking on the same tablet, were mentioned as ideas | Device stays open; walk-in booking is not in scope unless you add it |
| Wireframe asked for, to see the flow before building | Discovery step 8 |
| Tips are already on in SumUp: at checkout the guest is asked, most decline, some do not. Gunnar wants to see where tips go and how much arrives; Rik finds being asked at every sale annoying | Ask SumUp about tip reporting, and check what the tip prompt does on a voucher sale (check 6) |
| SumUp profiles per person were long requested by Gunnar and have only just arrived; hosts have only just got used to SumUp | Check whether profiles can attribute a sale to a host (discovery step 2). That decides whether option A keeps the commission working |
| Heard: today a game can be sold with a hand-entered discount in SumUp, because only full prices exist as items. One such discount went to a guest who had not played all rooms | The plan drops merch discounts (decision of 3 December). Tell hosts, and keep prices fixed in the app so a discount cannot be typed by mistake |

## Host flow

Option C, the working hypothesis: a voucher sale is five taps and one card payment, and the host never opens Quinbook.

1. **Log in.** The host taps their name and starts selling, no PIN, from a list or preselected list, or in a maximum of two steps (first letter alphabet, then show all names?). The app locks again after each transaction, so every sale carries the right host.
2. **Pick a product.** Large tiles: the voucher amounts first, then merch by category. Sizes and colours are a second tap: Quinbook has no variants, so each size is its own item with a naming convention (`Sweater Black - Gold Embroidery | M`) that the app groups into one tile. The app shows only items in a Quinbook category (for example "Beurs app") and their live Quinbook stock, so a host cannot sell a sweater that is not there.
3. **Pick the guest (vouchers only).** The app reads from Quinbook who is playing now and shows one masked button per room, plus a free field:
   - `rik**********men@gmail.com`
   - `esm********tio@hotmail.com`
   - `car**********des@booking.com`
   - Other email address: typed by the guest
4. **Pay.** Tap "Charge". The amount appears on the SumUp Solo and the guest pays by card or phone. No cash. If SumUp is down, "SumUp not working" shows a Stripe QR the guest scans.
5. **Done.** On payment confirmation the app books the sale in Quinbook as an order with the card payment and the SumUp transaction code. Quinbook then issues the voucher code, mails the guest a confirmation with the voucher PDF, and lowers stock for merch. The app logs the sale to the host. The host sees a green confirmation with the code, in case the guest wants it written on a card.

**Fallbacks.** If the payment confirmation does not arrive within a set time, the host can tap "Paid" by hand; these sales are flagged in the report. A sale never sends a code before one of the three confirmations: SumUp, Stripe or the manual tap.

**Merch rule to build in.** Gunnar's sheet notes a free tote bag with two sweaters or home mysteries. The app adds it automatically at EUR 0 so stock stays right. Prices are fixed in the app and there is no discount field. Heard: in SumUp today a discount can be typed in by hand, which is how a game was sold at a reduced price.

**What changes for hosts.** The Trello steps under "Policies for guests, After sales" shrink to this list. The 10/15% poster can go back up in the shop with the new voucher amounts.

### Shop items: care card and code (2026-12-08)

- Sherlocked packs clothing in cellophane with a care card per item: size (large), Quinbook item name, Quinbook code (iSku) as number and QR.
- The host adds an item by tapping main article and size, or by typing the code via "Code invoeren" (top right in Clothing). Unknown code: clear message. Sold-out: the report modal.
- Care card print sheet: generated from the Quinbook item list (item + quantity), later in OS. Pack per batch (one item and size at a time) so a card never ends up in the wrong bag.
- Extra, after launch: scan the QR with the iPad camera (iOS Safari has no native barcode API, so a JS decoder library; verify on a real iPad).
- Never delete and recreate a Quinbook item: it gets a new code and the printed cards go stale.

## Architecture

One small service sits between three front ends and four outside systems; it owns the sale, Quinbook owns the data.

[Diagram in the Claude Doc: three front ends (host app, manager view in OS, stock bot) talk to one service, which talks to SumUp, Quinbook, Stripe and the mail service. Not exported to this file.]

Hosts, managers and the stock bot all talk to the same service, which starts the payment, waits for confirmation, and only then writes the order and its payment to Quinbook. Quinbook issues and mails the voucher.

**Quinbook calls (proven 2026-12-06).** `POST /v2/order/cart/items`, `GET /v2/order/cart/{id}/calculate`, `POST /v2/order/cart/{id}/checkout` (existing customer, payment handler `onsite`), `POST /v2/order/{id}/payments` (`paymentHandler: "sumup"`, reference = SumUp transaction code; Quinbook's advice, 2026-12-07, so app payments appear with staff-recorded SumUp payments; the test used `pos_card`). Quinbook's own SumUp payment button only records a payment and does not drive a reader. The voucher appears on the order a few seconds after payment. A refund creates a successor order; the app must follow `successorOrder`. Cancelling the order deletes the voucher.

**Why not inside SumUp.** The SumUp POS has no room for our own buttons, and its tablet is a closed till. SumUp's Cloud API gives us the part we need: our app pushes the amount to the reader and gets the result back.

**Why a database of our own at all.** Three things Quinbook does not hold: which host made the sale, the payment reference that proves it was paid, and tips. Kept to those, it is a log, not a second source of truth.

**Order of writes.** Log the sale first, then take payment, then book the Quinbook order and payment (Quinbook creates the voucher and mails it). A crash halfway never produces a second voucher or a code without a payment.

**Stripe fallback.** One payment link per voucher amount, shown as a QR, carrying the sale reference. Stripe money lands in a different payout than SumUp money; the report shows both.

## Stock and bookkeeping

Gunnar's sheet stops being an input and becomes an export: every number in it is produced by the system.

**Beurs Shop in OS.** A new item under the Beurs menu with three views:

- **Stock.** Per product and variant, per location (see Storage locations below). Low-stock alerts per item. Moving stock between locations is one action.
- **Sales.** Per period: units and revenue per product, cost of goods, margin, split by host and by payment channel (SumUp, Stripe, manual).
- **Hosts.** Vouchers sold, bonus due at EUR 10 each, and tips received, per host per month. This is the sheet payroll gets.

**Product maintenance.** Products, prices, VAT group, sizes and stock movements are maintained in the Quinbook backend: the public API cannot create or edit items or book stock movements ("internal API is forbidden for api users"; asked Quinbook to open it). The app picks up new items automatically. Cost of goods, which Quinbook does not hold, stays in the Beurs Shop. VAT differs per item: the Dream Journal is 9%, the rest of the merch 21%.

**Incoming stock by photo.** New delivery: someone photographs the packing slip in Telegram, same pattern as the whiteboard bot. The bot reads supplier, items and quantities, replies with what it understood, and books the stock after a tap on "Correct". Nothing is booked without that confirmation, because a misread quantity is worse than a late one.

**Storage locations.** Quinbook has no locations, so per-location stock (if needed beyond one shop) lives in our own log on top of Quinbook's total. Locations are a list kept in the Beurs Shop, not fixed in code: add, rename or switch one off without a developer. Each location holds its own stock per product and variant. Starting set: HQ, Secret Shop, and an online warehouse only if one exists. Moving stock is a transfer between two locations, booked as one out and one in, so the total never changes. Each host app is tied to one location, so a sale lowers the right shelf.

**Stock counts.** A count is done per location, in Telegram or on a count screen in the Beurs Shop, and always ends with a confirmation before anything is booked. Telegram is the main route:

1. **Start.** Send "count" to the bot and tap the location. The bot now listens.
2. **Say or send what is there.** Voice notes ("black sweater medium four, large six, tote bags twelve"), typed lines, or a photo of a shelf or box. Voice and typing are the main input; a photo count is treated as a proposal, because a pile of folded sweaters is easy to miscount.
3. **Check.** The bot matches every item to the product list and replies with a table: product, variant, system figure, counted, difference. Anything it cannot match is listed apart, never guessed. Items you did not mention stay "not counted", not zero, unless you say "everything else is zero".
4. **Reconfirm.** "Book these 5 corrections?" with Confirm and Edit. Edit takes another voice note or a typed fix for that line.
5. **Reason.** Each difference gets a reason in one tap: miscount earlier, damaged, missing, sample or gift, delivery error, other (with a short note). One tap can apply to all remaining lines.
6. **Booked.** The correction is a stock movement of type "count", with who, when, location, reason, and the figure before and after. Nothing is overwritten, so the history stays complete.

**Counts in OS.** The Stock view shows count history per location: last counted date, differences per count in units and in cost of goods, and items not counted for longer than a set number of days. A confirmed count of every location is the year-end balance for the bookkeeper.

**Rules to build in.** Only people on the count list can book a count. Counts are best done when the shop is quiet; sales made during a count are already in the system figure at the moment of confirming. A difference above a set size (a setting) is flagged in the Sales view for review. Voice accuracy with mixed Dutch and English product names is tested on ten real counts before the bot goes live.

**Balance day.** Whatever system wins, it starts from a full physical count on 1 or 2 January, entered as the opening balance. In the meantime Gunnar updates the sheet so there is a baseline. If the larger options prove too complex or impossible, the updated sheet plus a yearly count is the fallback.

**Money.** SumUp payouts and Stripe payouts land separately. The Sales view reconciles each payout against the orders behind it, so the bookkeeper matches totals instead of line items.

**For the bookkeeper to confirm.** A value voucher that can only be spent on the Beurs rooms and Sherlock's Brain Fog may count as a single-purpose voucher, taxed when sold. All of them are fixed entertainment spaces at 9%, so the rate is known at sale: VAT is due when the voucher is sold and nothing more when it is redeemed. Example: EUR 150 credit sold for EUR 127.50 carries EUR 10.53 VAT. Reports must not count VAT a second time when the voucher pays for a booking. The VAT base is what the guest paid (EUR 127.50 for EUR 150 credit), not the credit. This changes how voucher sales are booked, so it needs a yes from the accountant before go-live.

## Retail control SOP (draft)

One named owner for the stock, one door for everything that comes in, and nothing leaves without a booking. The system can change; these rules stay. They follow common practice for small shops with several locations and rotating staff, and are written from general experience, not from a specific source.

**Rules**

1. **One owner, one backup.** The stock owner (today Gunnar) has the mandate and the time to reorder, receive and book. A named backup covers absence. Everyone else sells and reports problems.
2. **One door in.** All deliveries go to one receiving point. Whoever is there signs for it and sends a photo of the packing slip to the Telegram bot the same day. Nothing goes on a shelf before it is booked.
3. **Orders only through the owner.** Anyone who wants something ordered tells the owner. Every order creates an expected delivery, so receiving can check it against what arrives.
4. **One door out.** Sales leave through the host app. Anything else (gift, sample, damage, missing) is booked by the owner with a reason, in one tap.
5. **Locations are explicit.** Stock moves between locations only as a booked transfer. Each location has a named keeper, and there are as few locations as possible.
6. **Reorder by rule, not memory.** Every variant has a minimum level. When stock drops below it, the owner gets an alert and orders.
7. **Count small and often.** Fast movers (sizes) monthly, everything on balance day at year end and whenever a location changes hands. Differences get a reason.
8. **Check three things.** Order, packing slip and shelf must match. If not, note it the same day and contact the supplier within a week.
9. **Write it down once.** This SOP lives on one page in the knowledge base, with a change log.

**Who does what**

| Task | Does it | Recorded as |
| --- | --- | --- |
| Decide what and how much to reorder | Stock owner | Expected delivery in the Beurs Shop |
| Place the order | Stock owner only | Expected delivery in the Beurs Shop |
| Receive the delivery | Whoever is at the receiving point | Packing slip photo in Telegram, same day |
| Book it into stock | Stock owner; the bot proposes, the owner confirms | Stock movement |
| Move stock between locations | Location keeper | Transfer in the app |
| Write off (damage, gift, sample) | Stock owner | Movement with a reason |
| Count | Stock owner with one helper | Count in Telegram or the Beurs Shop |
| Weekly check of alerts, open deliveries and unbooked items | Stock owner | 15 minutes, no document |
| Monthly review of differences and late deliveries | Stock owner with a manager | Beurs Shop report |

**Room to do the job.** The owner needs three things besides the title: a spending limit per order that needs no approval (to be set), a fixed weekly slot in the calendar, and the right to refuse orders that did not come through them.

## Feasibility checks before building

Seven assumptions carry this design; two of them can still change it. All are checked in phase 0, before any screen is built. Status on 2026-12-07 in the last column.

| # | Assumption | How we check | If it fails | Status |
| --- | --- | --- | --- | --- |
| 1 | Quinbook can create a value coupon by API for a fixed amount, not tied to one customer, valid on any day, and usable only on the Beurs rooms and Sherlock's Brain Fog | Create one on the live API and redeem it on a test booking | Per-room discount coupons, as today, generated by the app | **Partly.** Vouchers are created by API (bare voucher, and via an order with sale price and 9%). Restricting them to activities is not possible in Quinbook; the tax-rate limit is accepted (2026-12-07). |
| 2 | A partly used value coupon behaves in a way we can explain to guests | Redeem EUR 200 on a EUR 159 booking and see what remains | State "single use" on the voucher mail | Not run. Rik decides single use or keep the balance. |
| 3 | Quinbook items carry stock, variants and locations, readable and writable by API | Read the item endpoints with the service account; the tools we use today expose orders, carts, coupons, contacts and slots, not items | Stock lives in SumUp's inventory or in our own database; Quinbook keeps orders and coupons. This weakens "one SSOT" and needs Rik's call | **Partly.** Stock readable, lowered per sale; no variants, no locations, no write by API. Stays in Quinbook (Rik). |
| 4 | An order with a SumUp payment can be booked in Quinbook by API, matching the SumUp button in the Orders screen | Create a cart, check out, record the payment | Orders are logged in our database and exported | **Proven** (order 11889196, EUR 0.85 at 9%, voucher issued and mailed, then refunded and cancelled). |
| 5 | The card readers are SumUp Solo and can be driven from our app through the SumUp Cloud API | Check both reader models, create an Affiliate Key, push a EUR 1 checkout, receive the webhook | Host types the amount on the reader and taps "Paid" | Open. Two Solos owned; Affiliate Key set. EUR 1 test on a real Solo still to do. |
| 6 | Tips can be collected on an app-initiated SumUp payment | Test with the tip option on | Tips stay on sales made in the SumUp POS only | Documented (`tip_rates` per checkout), not tested. |
| 7 | The SumUp POS Lite tablet cannot show our PWA | Gunnar looks for a browser on the device, two minutes | If it can, no second tablet is needed downstairs | No longer relevant: the tablets are phased out under option C. |

Already proven on the live Quinbook API in August 2026, for the cross-sell design: reading who plays on a given day with name and email, and creating discount coupons with a validity window.

SumUp documents the Cloud API as starting a payment from any web-based till and returning the result by webhook; it requires a Solo reader and an Affiliate Key. Source: [SumUp Cloud API](https://developer.sumup.com/terminal-payments/cloud-api).

## Phasing and open points

Vouchers go live first, because that is where the money and the friction are; stock follows on the same foundation.

| Phase | What ships | Gate to the next phase |
| --- | --- | --- |
| 0. Discover | Today's process written down, the options compared, the seven checks run, no UI. Done except check 5 (EUR 1 on a real Solo) | Rik picked option C (2026-12-06) |
| 1. Voucher sale | Host PWA with name login, voucher tiles, masked email buttons, SumUp Solo payment, Stripe fallback, Quinbook order with voucher mail, sales log | Ten real voucher sales downstairs without manual repair |
| 2. Merch and stock | Merch tiles with variants, stock per location, Beurs Shop in OS, product maintenance, locations list, stock count screen | One month where the OS report matches a physical count |
| 3. Intake and payroll | Telegram bot for packing slips and voice or photo stock counts, host bonus and tips report | Gunnar retires the sheet |
| 4. Post-game mail (v1.5) | Offer mail after every game with host attribution and timer | Decided after phase 1 conversion numbers |

**Build setup.** Repo `rheijmen/sherlocked-afersales` (temporary home; planned to move to `SherlockedTeam/sherlocked-aftersales`): one Next.js app on Vercel, holding the host PWA, the webhooks and later the post-game mail. Our own database stays small: the host list, the sales log with payment references, and tips. Everything else is read from and written to Quinbook. The voucher mail goes out through Quinbook (proven: confirmation mail plus voucher PDF on an order created by API); Resend only for the post-game mail. To fix before go-live: the voucher PDF template (show the credit via the "Discount" variable, Sherlocked background) and the confirmation mail text, which shows only the price paid.

**Needed to start phase 0**

- [ ] Rotate the SumUp account password. It was spoken aloud in the recorded conversation and is in the transcript.
- [x] SumUp API key and Affiliate Key, created in the SumUp developer dashboard under the main account (2026-12-06).
- [ ] Model and firmware of both card readers. Sherlocked owns two Solos; firmware 3.3.24.3+ for checkouts, 3.3.44.0+ for the menu lock.
- [x] SumUp profiles tie POS sales to a host; a Cloud API sale has no operator field, so under option C attribution comes from our own log.
- [x] Access to the existing Quinbook service account for this repo (API-User "after-sales-beurs", 2026-12-06).
- [ ] Stripe test keys (needed from phase 1). A Resend key only if Quinbook cannot mail the voucher.
- [ ] Confirm the Code environment, or a new one.
- [ ] Point to where the whiteboard bot lives, so the packing-slip bot reuses it.

**Open questions**

- [ ] Voucher validity. Three years was mentioned in conversation; not decided.
- [ ] Do EUR 75 and EUR 100 vouchers join the four amounts as small gifts? The recorded conversation set EUR 100 as the minimum for the free amount, because the EUR 10 bonus makes little sense on small vouchers.
- [ ] Which device runs the PWA downstairs (a tablet replacing the SumUp tablet, or the host phone)?
- [ ] Accountant: VAT treatment of value vouchers. Payroll: tips outside the payslip.
- [x] Sherlock's Brain Fog: same Quinbook company and same 9% tax group as the Beurs rooms (proven 2026-12-06).
- [ ] Does Victor sign off on the value voucher replacing the Atlantis Protocol? The remaining protocol cards are nearly gone.
- [ ] Locations: is HQ the current storage, does the Alchemist shop stay a separate location, and does an online warehouse exist?
- [ ] Do board games stay in the shop? The meeting with 999 Games is on 13 January; at Beurs volume they may not be profitable.
- [ ] OS access rights: the Beurs Shop shows commission and tips per host, but OS currently lets everyone see everything.
- [ ] SumUp: what does a reader-only plan cost, and what happens to the tablet (trade in or sell)?
- [ ] Balance day on 1 or 2 January: who counts, and which locations?
- [ ] Retail SOP: is Gunnar the stock owner long term, who is the backup, and what order amount may the owner approve alone?
- [x] Restricting vouchers: not possible in Quinbook; tax-rate limit accepted (2026-12-07).
- [ ] Sizes: count existing merch stock once per size when the size items are created in Quinbook.
