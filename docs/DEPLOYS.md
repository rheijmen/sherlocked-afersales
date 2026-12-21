# Deploys

One deploy owner (Rik, 2026-12-11): the orchestrator session. Nobody else deploys the host app or changes its Vercel settings.

## Rules
- Only the orchestrator deploys `sherlocked-aftersales` on Vercel (production and previews) and changes its environment variables. Streams never deploy and never touch Vercel settings; they send a commit sha and what they tested.
- Every production deploy needs Rik's OK in the orchestrator session. An OK given in another session is passed on as a request; the orchestrator confirms it with Rik before acting.
- Production is built from the branch `release/test-payment` only. Fixes for production are single commits that cherry-pick cleanly onto its head. `stream/app` carries work that is not on production yet (Pickup). Only the orchestrator pushes to the release branch.
- One deploy at a time: a new one starts only when the previous one is READY and checked. Requests that arrive meanwhile wait in order.
- Before each deploy: fetch the release head, check the diff holds only what Rik approved, run typecheck and tests. After: confirm READY and the hostname alias, then tell Rik and the streams the new head.
- Sherlocked OS (SherlockedTeam/sherlocked-crm-portal) has its own single deploy owner (Rik, 2026-12-11): the OS orchestrator session. Nobody else merges to its main or runs its migration or deploy workflows. Work for OS goes on a branch with a draft PR, handed to the OS orchestrator with: PR number, head sha, migration file or none, Rik's OK quoted if given, and before/after steps. Any schema change to the shared database goes through an OS migration via the OS orchestrator. An OS migration or deploy the shop depends on is announced to the orchestrator first; the shop is deployed after it, never at the same time.
- Each deploy gets a line in the log below.

## Log (production, newest first)
| Date (UTC) | Commit | What | Deployment |
|---|---|---|---|
| 2026-12-14 20:32 | 2f80d2a | Room prices from Quinbook's ticket pool price matrix (cherry-pick of e986817); weekdays and Brain Fog filled | READY, dpl_EgzQwTMSDHU7QfNtYXE14qU7bg5d |
| 2026-12-11 16:49 | 20db987 | Players: "Speelt nu" until the next booked group in the room, cap 90 min after the game | READY, dpl_Cgqp4kASWoM6fovGaGx6PabbKqby |
| 2026-12-11 14:03 | df7bfa1 | Refresh link on the blocked screen | dpl_6piBgFF7QgpqQKhLTFYZfZ8rVEsV |
| 2026-12-11 13:19 | 9a150db | Logout after every sale, idle reset after 9 minutes | dpl_8vqsLp65C6gnk8jFU3hWRV2JxhQE |
| 2026-12-11 00:15 | d9e02fa | Same code, route 1 switched on (QUINBOOK_CUSTOMER_FROM_BOOKING) | dpl_F3pfxXtHttwLWSD9BJfVo8BuxjxC |
| 2026-12-11 00:02 | d9e02fa | Test payment in the menu, refusal before the Solo, routes 1 and 2 built (off) | dpl_2KATRfUUzk9oE6drY5oVdvwnmK4s |
| 2026-12-10 23:46 | ffdff64 | Same code, ordering and test payment switched on | dpl_EHY8kLwkmi7ZthJLU3yKN2xzL3Lj |
| 2026-12-15 03:12 | 010e87b | Quick security fixes (cherry-picks of b0dee69, 54d405e, 2aed4c2, 3018db5, e6df379, f70c12d): payment rail lock, CSRF check, Players guards, Test Account behind TEST_HOST_ENABLED, atomic claim, small hardening | READY, dpl_9vzMvy6FdK1ExtZKJjFVA1ioAtw5; rollback target 2f80d2a |
| 2026-12-15 03:22 | 010e87b | Redeploy after Rik set TEST_HOST_ENABLED for Production (Test Account back) | READY, dpl_BTevjAiw12pHk3jjhmdkRGgjL6UE |
| 2026-12-15 03:31 | 2f80d2a | ROLLBACK: Rik's EUR 1 test on 010e87b stayed on "laat de gast pinnen" after the Solo approved (suspected compare-and-set miss). release/test-payment still points at 010e87b; production runs 2f80d2a until the fix | READY, dpl_7XTriasmjcQKMji2JsacJaenk7CZ |
| 2026-12-15 03:53 | 8dabfb6 | Quick security fixes (6) + root cause of the stuck sale (state stored as jsonb object, CAS-miss logging) + Solo status check, offline/busy messages, terminate, pay screen follows SumUp | READY, dpl_3w6rCVbfJyt4bKT53rKdbV3o77AA; rollback target 2f80d2a |
| 2026-12-15 13:15 | c04f9c6 | Size picker: code on one line, stock line white and larger (cherry-pick of b7c9078 on 8dabfb6); tsc clean, vitest 306 pass | READY, dpl_HAPV9jjqfC88uNoiHeuwADrLE2Sp, aftersalesshop.sherlocked.nl |
| 2026-12-15 13:45 | 6491354 | Menu: Settings button, Sluiten/Uitloggen bar, Solo status light (dbf8d1b cherry-picked on c04f9c6, PickupPrice dropped in the conflict; equals 41c4900); tsc clean, vitest 310 pass | READY, dpl_7Kjwm9eSuFeme1ySmzb1Qj7adkts, aftersalesshop.sherlocked.nl |
| 2026-12-15 13:36 | 8cc1255 | Host Help: problem answers, live commission (aftersales_commission_rules) and On Call (app_settings cockpit_on_call), read-only (cherry-picks of 732e17b + 6badee5); tsc clean, vitest 319 pass. /api/help answers 401 ip_not_allowed from outside the whitelist, as intended | READY, dpl_99aPuSkiQH9DPLsLzbHq1zVdK5zC, aftersalesshop.sherlocked.nl |
| 2026-12-15 13:42 | 8ebac31 | Vouchers: four cards with coverage line and 'Meest gekozen' on 200 (cherry-pick of 20972a5); tsc clean, vitest 320 pass | READY, dpl_ESZM4hDvLTrBAz51SiqebqudAGFx, aftersalesshop.sherlocked.nl |
| 2026-12-15 14:02 | 8ebac31 | GO-LIVE: redeploy after env change: TEST_PAYMENT_ENABLED=0, TEST_HOST_ENABLED=0, SUMUP_MAX_AMOUNT_CENTS production 999999999 (no practical maximum; previews keep EUR 1) | READY, dpl_HV2sQ9Ct2e2MX9BJfKjEJ5XvvZr7, aftersalesshop.sherlocked.nl |
| 2026-12-15 | f9a5836 | Tips: Fooi rail entry, tip line in cart, one Solo payment; TIPS_ENABLED=1 on production (OS column tip_cents live, migration 0025); tsc clean, vitest 335 passed | READY, dpl_3S6cQPKVn5TeDZD6UamEzQNRHkTL, aftersalesshop.sherlocked.nl |
| 2026-12-15 | 606b2f3 | Help commission (vouchers only), Solo management (pair/unpair in Settings > Solo), location per iPad (Alchemist host list), sticky errors, R3 voucher to another email; VOUCHER_TO_EMAIL_ENABLED=1 on production; tsc clean, vitest 360 passed | READY, dpl_9ZY5qgpdDK8VY7e8s8wwhWNzp4Gd, aftersalesshop.sherlocked.nl |
| 2026-12-16 | 522e608 | First-use location picker and Help question on location (cherry-pick of 29a8355); tsc clean, vitest 360 passed | READY, dpl_E6kSCd3JwPNberoXtXTP3AmbRY9p, aftersalesshop.sherlocked.nl |
| 2026-12-16 11:45 | 522e608 | Redeploy with WALKIN_SALES_ENABLED=1 and QUINBOOK_WALKIN_CUSTOMER_ID=7375849 (route 2 walk-in on) | READY, dpl_DDMQ6gPXe35keqYjY8tgX6Bcaf4Z, alias aftersalesshop.sherlocked.nl |
| 2026-12-16 11:51 | 909a6fb | Players (3 commits from docs/patches/players-release-522e608.patch on 522e608) with PLAYERS_ENABLED=1; tsc clean, vitest 377 passed + 5 skipped | READY, dpl_FzUmdhKY2cL9ao6tTYUu6tTXYBLi, alias aftersalesshop.sherlocked.nl |
| 2026-12-16 14:20 | efd63d5 | Settings Solo row with the pay-step Solo drawing; Help without On Call (patch solo-help-release-909a6fb); tsc clean, vitest 373 passed + 5 skipped | READY, dpl_36mVsouQcHxPE9ooYADGKDmoL29P, alias aftersalesshop.sherlocked.nl |
| 2026-12-16 16:50 | 2b1a3c7 | Factuur mailen naar... + TEST_SKUS cleanup (patch invoice-release-efd63d5) with INVOICE_EMAIL_ENABLED=1; tsc clean, vitest 389 passed + 6 skipped | READY, dpl_rfYHhfKndx6FQa372dZcWJMeHyyq, alias aftersalesshop.sherlocked.nl |
| 2026-12-16 17:52 | ed68ec6 | Guest required for every sale (patch cart-guest-release-2b1a3c7) with CART_GUEST_REQUIRED=1; tsc clean, vitest 397 passed + 6 skipped | READY, dpl_6GQFuJs2GPMMoVrPMCBRcWBcVvfg, alias aftersalesshop.sherlocked.nl |
| 2026-12-16 18:00 | 4e0891d | Cancel is never a decline; general 'Betaling niet gelukt' screen (patch cancel-release-ed68ec6); tsc clean, vitest 401 passed + 6 skipped | READY, dpl_ED55Bdsh8jwf4kxn5RwsE28FfTrq, alias aftersalesshop.sherlocked.nl |
| 2026-12-16 18:30 | 8cf901a | Self-update: tablet refreshes itself on a new version (patch self-update-release-4e0891d); tsc clean, vitest 407 passed + 6 skipped | READY, dpl_3mTZskNjYc6MRRp4vVfiUY6xAc1k, alias aftersalesshop.sherlocked.nl |
| 2026-12-16 | bac1920 | Pay step waiting line; 'Klaar, uitloggen' waits for the invoice; invoice step off the booking request (patch paywait-invoicewait-release-8cf901a); tsc clean, vitest 407 passed | READY, dpl_CuC72MsqNqneXAjVyMFGncw5uXy9, alias aftersalesshop.sherlocked.nl | Rik: "1. Ja" |
| 2026-12-16 | 325df97 | Logging only: signals of every SumUp FAILED (patch sumup-failed-log-release-bac1920, stream sha ef9c37c); TEST_PAYMENT_ENABLED=1 temporarily for the X-on-Solo proof; tsc clean, vitest 408 passed | dpl_9TXwGLshnGM2XEDx9sY5yEneQhvh | Rik: "Deploy meetversie" |
| 2026-12-16 | 325df97 | Redeploy with TEST_PAYMENT_ENABLED=0 (test payment off again; proof dropped) | dpl_7KviqwKQCUBasC8WyeqajD5mCMS7 | Rik: "laat maar - is niet belangrijk" |
| 2026-12-20 | 494312d | Blocked screen shows the caller's own IP again (patch gate-ip-release-325df97, stream sha 29dd1d1); tsc clean, vitest 408 passed. Verified live: GET /api/config from a non-listed address returns 401 with reason ip_not_allowed and an ip field (public address) | READY, dpl_AMmfvqrMeNYBi275Nsg7xg9BYP83, alias aftersalesshop.sherlocked.nl | Rik: "Deploy IP-adres" |
| 2026-12-21 | 9dbf560 | Login alphabet on first name and surname, one large hint line (patch login-letters-release-494312d, stream sha 41cf4f7); tsc clean, vitest 410 passed. Verified live: page served by this deployment, footer v 9dbf560, hint "First letter of your name / Eerste letter van je naam". Not checked on a real iPad | dpl_AiPiXaSaWG5i9yk8ivmm3ebAjGUD | Rik: "Deploy alfabet" |
