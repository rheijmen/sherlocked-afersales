# Plan: "Special link", the desk voucher price online for 2 hours (Rik, 2026-12-15)

Status: PLAN ONLY. Nothing built. Rik's choices of 2026-12-15 are at the bottom; waiting for the Quinbook research. Quinbook research requested (see "Research").

## Why
Some guests have too little time at the desk to buy a voucher. The host can send them a personal link. Through it, the guest buys online at the desk price within a short window, and the sale still counts for that host's commission.

## Flow
1. **Host taps "Send link"** in the host app. The guest's e-mail comes from today's Quinbook booking, so nobody types it. The host never types an address (Rik, 2026-12-15).
2. **The server creates a token** holding: e-mail, host id, Quinbook order id, issued_at, expires_at (issued_at + 2 h), and a random nonce. The token is signed with HMAC-SHA256 using a server-only secret (env var, never in the repo or the browser). Changing any character makes the token invalid.
3. **The token is stored server-side** (nonce, hashes of e-mail and order, host, expires_at, used_at) in a new table. This makes it single-use and revocable, and gives an audit trail.
4. **A mail goes to the guest** with the link. The default sender is our system (Resend is already connected in OS). Quinbook as sender is an open question.
5. **The guest opens the link.** The server checks the signature, the expiry and that the token is unused. Then comes the handshake: the guest types their e-mail, and it must match the address in the token, compared on a normalised hash. A forwarded link therefore does nothing for someone else.
6. **The guest pays online** (see "Payment"). The sale goes into the existing sale log with the host id from the token, so commission counts as it does at the desk. After one purchase the token is used up.

## Where the page lives
On the host app's own domain (for example aftersalesshop.sherlocked.nl/special/<token>), in Sherlocked styling, with a link from the website. The Webflow website cannot check a signed token safely, because it has no server that holds the secret.

## Payment (to research)
| Option | Pro | Unknown |
|---|---|---|
| A. Quinbook online checkout for the hidden voucher items | Quinbook stays the source of vouchers; the voucher mail and PDF come from Quinbook as today | Can Quinbook create a checkout, payment link or cart for a guest by API, at a fixed item price, and tell us when it is paid? |
| B. Our own page with online card payment (SumUp online or Stripe), then the voucher is created in Quinbook as at the desk | Full control over the window and the text | Which provider fits; SumUp online checkout or Stripe has to be verified in their docs. The sale log already has payment channel "stripe". |

## Safety and rules
- Real guests: test with test addresses only (`TEST-`) until Rik gives his OK.
- Spam: links only for guests with a booking today. One active link per booking. A rate limit per host.
- No guest data beyond what is needed: store the e-mail as a hash; the address itself is used only to send the mail.
- VAT and commission: as for desk sales (9%; EUR 10 per voucher for the host).

## Research (requested 2026-12-15)
Quinbook, read docs and API only, TEST- data only:
1. Can a hidden item ("not visible online") be sold online through a Quinbook checkout or payment link created by API for one guest?
2. Can the link or cart expire, or be limited to one use?
3. Does Quinbook give a paid event (webhook or pollable status), so we can log the sale with the host?
4. Can Quinbook itself send the guest a mail with a custom link?

## Decided (Rik, 2026-12-15)
- Products: only vouchers (the six fixed items, desk price).
- Validity: 2 hours after sending.
- Sender: our own system (not Quinbook).
- Payment: preferably through a Quinbook shop/checkout (option A); option B only if Quinbook cannot. Superseded the same day, see "Payment route chosen".
- Use: several vouchers in one go (one checkout per link; the link is used up after that checkout).
- Recipients: only guests with a booking today; the e-mail comes from that Quinbook booking, the host does not type one.

No open questions for Rik. Waiting for the Quinbook research.

## Payment route chosen (Rik, 2026-12-15, in the quinbook stream session, relayed by the orchestrator)
Rik: "API-route is prima".
- Not the Quinbook web shop, and no support question to Quinbook.
- The guest pays on our own page with our online payment. The server then books it through the Quinbook API: cart, then checkout, then payment, with a host/token reference on the order. This is the same API path the host app uses at the desk.
- SumUp online check (sumup stream, docs/streams/sumup.md on stream/sumup, 83b10bf):
  - supports card, Apple Pay, Google Pay and iDEAL;
  - a checkout carries `valid_until` (fits the 2-hour window) and `checkout_reference` (the token);
  - the webhook is unsigned, so the server always verifies the payment status through the SumUp API before booking in Quinbook.
- Still open:
  - the accountant's OK on booking these payments in Quinbook as "transfer".
- Nothing built.

## Provider chosen (Rik, 2026-12-15)
SumUp online ("dat zit gekoppeld aan beurs verkopen"). Rik: "akkoord" on the plan. Remaining: the accountant's OK on booking these payments as "transfer" in Quinbook. Build only when the orchestrator schedules it, with Rik's go.
