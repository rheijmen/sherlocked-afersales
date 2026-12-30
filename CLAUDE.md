# sherlocked-aftersales

Goal: hosts at Sherlocked (Amsterdam escape rooms) sell value vouchers and shop items at the Beurs in a few taps, with almost no training, close to today's SumUp process. Host commission (EUR 10 gross per voucher) must be attributable again.

Read first: docs/PLAN.md (the plan), docs/DECISIONS.md, docs/streams/*.md.

## Who you work for
Rik Heijmen: pragmatic entrepreneur, not a coder. Talk to Rik in Dutch, short and direct, no emoji. Code, commits, repo docs and comments are in English.

## Current phase: phase 1, Build (from 2026-12-08)
Option C is chosen (see docs/DECISIONS.md): a touch-first host PWA (Next.js on Vercel), Quinbook as shop and source of truth, a SumUp Solo via the Cloud API, card only. Phase 0 evidence is in docs/streams/*.md; the clickable flow prototype is docs/prototype/host-app.html. The phase 1 streams (quinbook, sumup, app, os, tablets, voucher) are history; their results are in docs/streams. Build on preview deployments only; no production deploy, no real guest data in the UI and no live payments other than EUR 1 tests without Rik's OK.

## Rules
- The claude.ai project "Sherlocked OS" plans, tracks, merges and deploys (Rik, 2026-12-30); it replaces the old orchestrator session. Work happens in that project's threads, each on its own branch with a draft PR; stream results stay in `docs/streams/<name>.md`. Never push to main or `release/test-payment` directly. Every merge and production deploy waits for Rik's OK. Deploy rules and log: docs/DEPLOYS.md.
- The Quinbook API is LIVE production. Only create or change data that is clearly test data, with `TEST-` in the name or code. Never email real guests. Remove or disable test data afterwards and list what you created.
- SumUp: only EUR 1 test payments, refund them, and note the transaction ids.
- Secrets only from environment variables. Never commit keys, tokens or passwords, never print them, never put them in docs. `.env` files are gitignored.
- Check docs before using any API: use the Context7 tool and the SumUp documentation and tools where available. Do not assume an endpoint exists. If something is not found, say so.
- Anything irreversible, anything that costs money, anything that touches real guests or hosts: stop and ask Rik first.
- Verify before you report (Rik, 2026-12-20, general rule): never tell Rik something works, is live or is done on someone else's word or on an assumption. Establish it yourself first: run it, read the deployed code at the deployed sha, call the live endpoint, read the logs or the data. A relayed claim from another session is a lead, not a fact: check it before passing it on. If something cannot be verified from here, do not present it as done: say exactly what was checked, how, and what was not. No false positives.
- Make it easy for Rik (2026-12-20): whenever Rik has to merge, approve or click something himself, give the direct link (pull request, workflow page, settings page) and one line on what to click. Before asking, check that the action is still needed (e.g. the PR is not already merged).
- Think holistically (Rik, 2026-12-30, general rule): before building, look at the whole landscape (shop, Sherlocked OS, Quinbook, L1NDA, SumUp) and pick the most logical and cheapest setup. One single source of truth per fact, no overlapping logic, no second copy of a status or rule. First ask whether anything needs building at all.
- Report in a table: question, what was tried, result, evidence (request/response, error code), conclusion. Evidence beats opinions.
- Keep docs/DECISIONS.md current: only decisions Rik took, with date.
- Deploys have one owner (Rik, 2026-12-11): the orchestrator. Streams never deploy and never change Vercel settings; production is built from `release/test-payment` only, one deploy at a time, each with Rik's OK in the orchestrator session. Rules and log: docs/DEPLOYS.md.

## Facts you need
- Vouchers: value voucher, credit deducted from the booking, a remaining balance stays on the voucher until it expires (Rik, 2026-12-10: fine; never paid out in cash), no day restrictions, never stackable, valid only for the Beurs rooms and Sherlock's Brain Fog (not games or merch).
- Amounts (Rik, 2026-12-08): six fixed voucher items, credit 100, 125, 150, 200, 225, 250; the guest pays 85% (85.00, 106.25, 127.50, 170.00, 191.25, 212.50). No free amount (Quinbook requires a fixed value and price per item). Credit and price are two separate numbers. SumUp declines card payments under EUR 1.00.
- VAT (Rik, 2026-12-10): clothing and games 21%; only the booklet and the vouchers 9% (the vouchers because they are only valid for the Beurs rooms). The voucher is single-purpose: VAT is due at sale, on the amount paid. Redeeming it on a booking must not count VAT again in reports. Accountant still has to confirm.
- Host commission: EUR 10 gross per voucher sold, none on merch or games. Needs every sale tied to a host.
- Merch: fixed prices, no discount.
- The Quinbook service account exists. The Quinbook connector once returned 403 on creating a value ("cash") coupon; creating discount coupons by API was proven in August 2026. Find out what the 403 really is.
- A partly-used or fixed-amount coupon must behave in a way we can explain to guests.
- The sibling repo rheijmen/Sherlocked-quinbook26 shows how the Quinbook integration works today; read it for conventions.
- Hosts come from L1NDA (time registration): all active employees, rostered today first. Auth is `Authorization: ApiKey <key>` (not Bearer). Spec and facts: docs/integrations/L1NDA_Public_API.yaml and docs/integrations/l1nda.md (2026-12-09).
