# sherlocked-aftersales

Goal: hosts at Sherlocked (Amsterdam escape rooms) sell value vouchers and shop items at the Beurs in a few taps, with almost no training, close to today's SumUp process. Host commission (EUR 10 gross per voucher) must be attributable again.

Read first: docs/PLAN.md (the plan), docs/DECISIONS.md, docs/streams/*.md.

## Who you work for
Rik Heijmen: pragmatic entrepreneur, not a coder. Talk to Rik in Dutch, short and direct, no emoji. Code, commits, repo docs and comments are in English.

## Current phase: phase 0, Discover
No UI. The aim is evidence to choose between options A (stay in the SumUp POS), B (Quinbook as the till), C (own host app on the SumUp Cloud API) and D (SumUp for payment plus one small page that issues the voucher). Do not build screens, a database or a deployment in this phase, except throwaway proof scripts.

## Rules
- One orchestrator session plans, tracks and merges. Streams work in their own branch (`stream/quinbook`, `stream/sumup`) and write their results in `docs/streams/<name>.md`. Orchestrator merges; streams never push to main.
- The Quinbook API is LIVE production. Only create or change data that is clearly test data, with `TEST-` in the name or code. Never email real guests. Remove or disable test data afterwards and list what you created.
- SumUp: only EUR 1 test payments, refund them, and note the transaction ids.
- Secrets only from environment variables. Never commit keys, tokens or passwords, never print them, never put them in docs. `.env` files are gitignored.
- Check docs before using any API: use the Context7 tool and the SumUp documentation and tools where available. Do not assume an endpoint exists. If something is not found, say so.
- Anything irreversible, anything that costs money, anything that touches real guests or hosts: stop and ask Rik first.
- Report in a table: question, what was tried, result, evidence (request/response, error code), conclusion. Evidence beats opinions.
- Keep docs/DECISIONS.md current: only decisions Rik took, with date.

## Facts you need
- Vouchers: value voucher, credit deducted from the booking, remainder not refunded, no day restrictions, never stackable, valid only for the Beurs rooms and Brain Fog (not games or merch).
- Amounts: credit 150, 200, 230, 250, or a free amount of at least 100. The guest pays 85% of the credit (127.50, 170.00, 195.50, 212.50). Credit and price are two separate numbers.
- VAT: all these products are 9%. The voucher is single-purpose: VAT is due at sale, on the amount paid. Redeeming it on a booking must not count VAT again in reports. Accountant still has to confirm.
- Host commission: EUR 10 gross per voucher sold, none on merch or games. Needs every sale tied to a host.
- Merch: fixed prices, no discount.
- The Quinbook service account exists. The Quinbook connector once returned 403 on creating a value ("cash") coupon; creating discount coupons by API was proven in August 2026. Find out what the 403 really is.
- A partly-used or fixed-amount coupon must behave in a way we can explain to guests.
- The sibling repo rheijmen/Sherlocked-quinbook26 shows how the Quinbook integration works today; read it for conventions.
