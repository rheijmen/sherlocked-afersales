# Open for Rik (not code)

## Needed now to unblock phase 0 (added 2026-12-06 by the orchestrator)

| # | What | Why | How |
|---|------|-----|-----|
| R1 | Quinbook service-account credentials as environment variables `QUINBOOK_CLIENT_ID` and `QUINBOOK_CLIENT_SECRET` | Q1 (the gate) and every other Quinbook check. The token endpoint takes the secret in the request body, so a header-injected network secret does not work here. | Cloud environment menu in the session title bar, environment "After-Sales-Shop", Edit, Environment variables. Add both lines. They apply the next time the session starts or resumes. Values never go in chat or in the repo. |
| R2 | SumUp API key, saved as a network secret for host `api.sumup.com` | S1-S3 read-only checks (merchant, readers, transactions, members) | SumUp dashboard (me.sumup.com) under the main account: Developers / API keys, create a secret key. Save it in the secure form the orchestrator opens (it is injected as `Authorization: Bearer` for api.sumup.com only). |
| R3 | SumUp Affiliate Key and its App ID | Needed for any Cloud API reader checkout (option C) | SumUp dashboard: Developers / Affiliate Keys. Not very secret, but still set as environment variables `SUMUP_AFFILIATE_APP_ID` and `SUMUP_AFFILIATE_KEY`, plus `SUMUP_MERCHANT_CODE`. |
| R4 | Model of both card readers (hostdesk downstairs, The Alchemist) | Cloud API works only with specific readers (S1, check 5) | Look at the back of the reader or in the SumUp app under Card readers. |
| R5 | OK plus a person at the Beurs for one EUR 1 reader test, refunded straight after | S1: proves the Cloud API end to end. Needs a physical card tap. | Pick a moment; the script is prepared by the SumUp stream. |
| R6 | OK for Quinbook writes beyond a TEST coupon: a test booking (can block a real slot), a test order with payment (creates a live invoice number), a test mail to an internal address | Q2, Q3, Q4 | Name the room and time slot, and the internal email address to use. |

## Earlier open points

- Rotate the SumUp account password (spoken in the recorded conversation).
- Reader models (hostdesk, The Alchemist). Gunnar: does the POS Lite tablet have a browser?
- Ask SumUp: profiles per person, tip reporting, reader-only plan and the tablet.
- Ask Quinbook: the new shop module (beta), pricing, whether API-created codes get mailed.
- Accountant: VAT for the voucher (single-purpose, 9%, at sale), reports, and payroll for the host bonus.
- Victor: does the value voucher replace the Atlantis Protocol?
- Voucher validity (three years was mentioned), EUR 75/100 amounts, location list, balance day on 1 or 2 January.
