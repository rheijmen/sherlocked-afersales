# Stream: os (After Sales in Sherlocked OS)

Phase 1, started 2026-12-08. Branch `stream/os`.

Scope (Rik, 2026-12-08, see DECISIONS.md): host commission lives in Sherlocked OS under the menu **After Sales**: an overview per host that can be downloaded and is later wired into host payments; **After Sales > Settings** holds the commission per category as a fixed amount or a percentage. Today only Vouchers earn commission: EUR 10 per voucher; Clothing, Home and Specials earn nothing.

Sherlocked OS is the repository `SherlockedTeam/sherlocked-crm-portal` (Rik, 2026-12-08: "the CRM is OS"). So far everything lives in this repo: this design and a framework-agnostic TypeScript module (`packages/commission`) that can move into OS unchanged. Nothing has been written to the OS repo yet; see "Fit with Sherlocked OS" below.

## Status

| Question | What was tried | Result | Evidence | Conclusion |
|---|---|---|---|---|
| Where does After Sales go in OS? | Rik named the repo; cloned `SherlockedTeam/sherlocked-crm-portal` read-only at `b4440e5` (v1.14.0) and read its stack, menu and access model | Next.js 16 on Vercel, Postgres via Drizzle, vitest. Per-module rights already exist (None / View / Change, admins always all). Menu groups BEURS / GUESTS / AGENTS; "Host Cockpit" (BEURS) and "Get paid agent" (AGENTS) are admin-only placeholders | `src/lib/access-model.ts`, `src/components/portal-nav.tsx`, `src/lib/db/schema.ts`, `package.json` | The module fits as is. Integration plan below; building in the OS repo waits for Rik's go. |
| Can the commission rules be expressed as category + amount/percent + valid-from? | Built `packages/commission` with unit tests on fake data | Yes. EUR 10 per voucher for all six voucher amounts, 0 for Clothing/Shop/Specials, rule changes only affect sales from their valid-from day | `npm test`: 34 tests, 34 pass; `tsc --noEmit` clean | Model works; see below. |
| Do refunds and cancellations reverse commission correctly? | Tests for full, partial, over-refund, unknown sale, percent rounding | Full reversal nets to exactly 0, also for partial refunds with percent rounding; bad reversals are skipped with a warning | `test/report.test.ts` | Works in the module. How reversals reach the log is open (see "Refunds"). |
| Does the download open in Excel and is it safe? | CSV writer with RFC 4180 and Dutch Excel presets, formula-injection guard | Comma/dot or semicolon/comma + BOM; cells starting with `= + - @` are neutralized | `test/export.test.ts` | CSV done. XLSX is a thin adapter in the host project once the stack is known. |
| Quinbook / SumUp calls | None made | n/a | n/a | Not needed for this stream; fake data only. No test data created anywhere. |

## Beurs Settings live (2026-12-10)

With Rik's OK ("Merge migreer deploy", 2026-12-10): PR #36 squash-merged (e5a253f); "Database migratie (handmatig)" run 48563413533 succeeded (0018); "Vercel Deploy (handmatig)" run 48563694802 succeeded. Tables are empty; the cockpit still uses its own tab and live list. Next steps, each with Rik's OK: Import on /beurs-settings, check the comparison, add the shop tablet addresses, Switch.

## Beurs Settings built (2026-12-10)

Rik: "Bouw Beurs Settings" (2026-12-10). PR #35 closed unmerged. Draft PR SherlockedTeam/sherlocked-crm-portal#36 (branch `stream/beurs-settings`) implements the plan below: migration 0018 (`beurs_ip_whitelist`, `beurs_ip_whitelist_apps`), page `/beurs-settings` (admins only), cockpit import (unchanged copy), side-by-side check, switch only when identical (`app_settings` key `beurs`, `cockpitSource`), push on save after the switch, old tab read-only. Checks: tsc clean, vitest 828/828, `next build` passes. Not merged, not migrated, not deployed; the cockpit's live list is untouched.

Shop query for the host app: `SELECT w.address FROM beurs_ip_whitelist w JOIN beurs_ip_whitelist_apps a ON a.entry_id = w.id WHERE w.active AND a.app = 'aftersales_shop'` (30 s cache, keep last good list on error, never fail open).

## Plan: Beurs Settings with one central IP whitelist (2026-12-10, plan only)

Rik (2026-12-10, via the orchestrator): IP whitelisting moves out of the Host Cockpit tab into one shared OS page "Beurs Settings", stored as a table (one row per address) with an assignment to the app(s) it applies to (Host Cockpit, Aftersales Shop, later more). Nothing built, migrated or deployed; the cockpit's live list is not touched.

**How it works today** (read in `sherlocked-crm-portal` main 67297be): the cockpit is a separate app. OS edits its list on the tab Host Cockpit > IP whitelisting and **pushes** it with `PUT /settings` (optimistic version check); the cockpit stores it in its own Vercel Edge Config (fallback env `ALLOWED_IPS`) and never reads from OS (`docs/host-cockpit-admin.md`, A.6). The cockpit itself refuses an empty whitelist (422). Draft PR #35 (not merged) adds a second, separate list for the host app in `app_settings` row `aftersales`, key `ipWhitelist`.

**Design**
- Menu: BEURS > **Beurs Settings** (`/beurs-settings`), first item after After Sales. Admins only, for viewing and editing (same rule as the cockpit whitelist today). Other Beurs-wide settings can move there later.
- Tables (migration 0018, additive):
  - `beurs_ip_whitelist`: `id` serial PK, `address` text unique (normalised IPv4/IPv6), `label` text, `note` text, `active` boolean default true, `created_at/by`, `updated_at/by`.
  - `beurs_ip_whitelist_apps`: `entry_id` FK -> `beurs_ip_whitelist` on delete cascade, `app` text (`host_cockpit` | `aftersales_shop`, list in code, extendable), unique (`entry_id`, `app`).
- Page: one table with address, label, note, active, and a checkbox per app. Same validation as the cockpit editor (valid address, no duplicates), the warning when you remove or deactivate your own current address, and a block when an app would end up with zero active addresses. Audit `beurs.whitelist.update` with added / removed / changed rows.
- "Which addresses are mine":
  - **Aftersales Shop** (reads the OS database already): `SELECT w.address FROM beurs_ip_whitelist w JOIN beurs_ip_whitelist_apps a ON a.entry_id = w.id WHERE w.active AND a.app = 'aftersales_shop'`. Cache 30 s. On a database error keep the last good list; with no list at all, fall back to the app's own emergency list / pairing code (as PR #35 describes). Never fail open.
  - **Host Cockpit** (no change in the cockpit): on every save in Beurs Settings, OS computes the active `host_cockpit` addresses and pushes them with the existing `PUT /settings` (version check, retry once on conflict). The cockpit keeps enforcing from its Edge Config, so there is never a moment without a list. If the push fails, the page shows it and the table marks the cockpit as "not in sync"; a "Push again" button retries.

**Steps**

| # | Step | What changes | Risk | Rik approves |
|---|---|---|---|---|
| 1 | Close PR #35 unmerged; fold its host-app reading into this plan | Nothing live (PR #35 was never merged or deployed) | None | Closing PR #35 |
| 2 | Build on a new branch with a draft PR: tables (0018), Beurs Settings page, cockpit push from the table, shop query | Code only | None until merged | - |
| 3 | Merge, run migration 0018, deploy | New empty tables and page; cockpit tab and cockpit list unchanged | Low: additive tables; nothing reads them yet | Merge, migration, deploy (as before) |
| 4 | Import: button "Import current cockpit list" reads the cockpit's live list (`GET /settings`, read only) and inserts each address as a row assigned to `host_cockpit` | Rows in the OS table; the cockpit list itself is not changed | None for the cockpit (read only) | Running the import |
| 5 | Check: the page shows the table's cockpit addresses next to the cockpit's live list; they must be identical | Nothing | Catches import mistakes before any push | Confirm the two lists match |
| 6 | Add the shop's tablet addresses as rows assigned to `aftersales_shop` (and tick `aftersales_shop` on cockpit rows where the same Beurs address applies) | Shop starts reading its list from the table | Shop could lock out a tablet if an address is wrong; pairing-code fallback stays | Which addresses get which app |
| 7 | Switch the cockpit over: the old tab becomes read-only with a link to Beurs Settings; the first save in Beurs Settings pushes the (identical) list | Cockpit edits now come only from Beurs Settings | Lockout if a wrong list is pushed: mitigated by step 5, own-address warning, the cockpit's own refusal of an empty list, version check | The switch |
| 8 | Remove the old tab editor and any `app_settings.aftersales.ipWhitelist` fallback | Code cleanup | None | Merge + deploy |

Import rule (Rik, 2026-12-10): the Beurs address is already in the cockpit's live allowlist and must be kept. Step 4 copies every live cockpit entry unchanged (address and label exactly as stored; nothing dropped, merged or retyped). Step 5 proves it: the page lists the live cockpit entries and the table's `host_cockpit` rows side by side, with a count and a per-address match, and step 7 stays blocked until every live entry has an identical active row. Nobody asks Rik for the address again.

Who may edit: admins only (OS role admin), as the cockpit whitelist today. Not tied to `AFTERSALES_EMAILS`, because the list also guards the cockpit.

## Tote bag in the report (Rik, 2026-12-10)

Rik: the Tote bag stays in both Clothing and Shop, "that is fine". So there is no fixed report category: the host app logs the category of the tab the host sold it from (`clothing` or `shop`), and OS counts it there. No change in OS needed; it reports whatever `category_id` the line carries. Replaces the earlier proposal "always one fixed category (Shop)".

## Follow-up release live (2026-12-10)

With Rik's OK (2026-12-10, "Merge migreer deploy"): PR SherlockedTeam/sherlocked-crm-portal#32 squash-merged to `main` (14d073e, after merging main incl. #33 Brain Fog naming); "Database migratie (handmatig)" run 48442159550 succeeded (0017 `aftersales_app_sessions`); "Vercel Deploy (handmatig)" run 48442364062 succeeded. Still open for Rik: Tote bag report category (proposal Shop, app-side) and giveaways separate (built as yes).

## Follow-up release prepared (2026-12-09)

Rik decided (2026-12-09, orchestrator session): in-flight sale state as a table in the OS database. Draft PR: SherlockedTeam/sherlocked-crm-portal#32, branch `stream/os-followup`. Not merged, not migrated, not deployed.

| Item | Done in PR #32 |
|---|---|
| Migration 0017 `aftersales_app_sessions` | New table only. 0016 (`notice_rules`, Host Cockpit) already ran on production on 2026-12-09, so the migration workflow will apply 0017 only |
| Giveaways | EUR 0.00 lines: no commission, separate "Given away" column (screen and CSV), flag `giveaway`; switch `SHOW_GIVEAWAYS_SEPARATELY` (open for Rik, proposal yes) |
| Categories | Players, Vouchers, Clothing, Shop, Specials, Free amount (rail order); Players and Free amount without commission |
| Test accounts | Hosts whose id starts with `test` left out, with their refunds |
| `payment_channel` `none` | Allowed, never flagged as manual payment |
| Who can log in | Settings radio "Recent shifts" (default) / "Today's roster only", stored in `app_settings` key `aftersales`, `json.hostListMode` |
| Tote bag category | Open for Rik (proposal Shop); the host app logs one fixed category, nothing in OS depends on it |

Table definition for the app stream (from `drizzle/0017_aftersales_app_sessions.sql`):

```sql
CREATE TABLE "aftersales_app_sessions" (
  "sale_id" text PRIMARY KEY NOT NULL,          -- = aftersales_sales.sale_id, insert the sale row first
  "state" jsonb NOT NULL,                        -- in-flight state; clear within 7 days after booked/failed
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "aftersales_app_sessions" ADD CONSTRAINT "aftersales_app_sessions_sale_id_aftersales_sales_sale_id_fk"
  FOREIGN KEY ("sale_id") REFERENCES "public"."aftersales_sales"("sale_id") ON DELETE cascade;
CREATE INDEX "aftersales_app_sessions_updated" ON "aftersales_app_sessions" USING btree ("updated_at");
```

Steps that need Rik's OK, in this order: (1) merge PR #32 to `main`; (2) run "Database migratie (handmatig)" (applies 0017); (3) run "Vercel Deploy (handmatig)" with `migrated` ticked.

Checks: OS `tsc` clean, vitest 810/811 (the `ladder.test.ts` failure is also on `main`), `next build` passes; `packages/commission` here 37/37 and in sync with the OS copy. Not tested against a database or in a browser.

## Commission plan for the orchestrator (2026-12-09)

Answer to the orchestrator's request of 2026-12-09 (relayed by the quinbook stream). Most of this is already live in OS since 2026-12-08 with Rik's OK (see "Live in OS"); the rows marked **gap** need a small follow-up release, which waits for Rik's OK.

| Question | Answer | Evidence | Status |
|---|---|---|---|
| Where does the commission record come from? | The **app sale log**, written by the host app server straight into the OS database (`aftersales_sales`, `aftersales_sale_lines`, `aftersales_reversals`). Quinbook `internalInfo` (`host:<id>`) is only the audit trail to reconcile against: Quinbook cannot filter orders on `internalInfo`. Only sales with status `booked` (SumUp confirmed and Quinbook order + payment written) count. | Write contract in "Built in OS"; quinbook.md "Voucher wiring checklist" item 3 says the same | Live (tables and screens); the app does not write yet |
| Host identity | `host_id` = L1nda id `l1nda-<id>`, `host_name` = L1nda name at the time of sale (snapshot). The Test Account must use category `test` or a `host_id` starting with `test-`, so it never shows in reports. | Orchestrator message 2026-12-09; `host_id`/`host_name` are free text in the schema | Fits as is; **gap**: the report does not yet hide a test host by `host_id`, only the `test` category |
| Which roles see it | OS admins whose email is in `AFTERSALES_EMAILS`: Victor, Marcello, Rik, Ella (Rik, 2026-12-08). Not set = nobody. Pages, CSV route and the Settings action all check this on the server. Menu item under BEURS only for them. | Vercel env set 2026-12-08; `src/lib/aftersales-model.ts` in OS | Live |
| What OS shows | Counts per host per category and sales incl. VAT, **no commission euros** (Rik, 2026-12-08: never pay data in OS). Payroll multiplies voucher units by the rule (EUR 10, in After Sales > Settings). | Decision 2026-12-08 | Live |
| CSV "per host" columns | Period from; Period to; Host ID; Host; Vouchers (units); Clothing (units); Shop (units); Specials (units); Sales incl. VAT (EUR); Manual payments. Last row TOTAL. Dutch Excel format (semicolon, comma decimals). | `summaryTable(..., { includeCommission: false })` | Live |
| CSV "all lines" columns | Date; Time (UTC); Type (sale / refund / cancellation); Host ID; Host; Location; Category; Product; Quantity; Paid incl. VAT (EUR); Payment channel; Payment reference (SumUp code); Quinbook order; Sale ID; Flags (manual_payment). | `detailTable(..., { includeCommission: false })` | Live |
| No commission on giveaways and free amounts | The voucher rule is per voucher unit, so a EUR 0.00 voucher line would still count as a voucher. Tote bag giveaways are merch (0 anyway) but would inflate Shop/Clothing units. | Decision 2026-12-09 (Tote bag giveaway EUR 0.00) | **Gap**: count lines with price 0 in a separate "Given away" column and give them no commission; the app logs a giveaway as a normal line with `unit_price_paid_cents = 0` |
| New categories in the app | The rail now has **Players** (extra players on a booking) and a **free amount** ("Vrij bedrag" with note) next to Vouchers, Clothing, Shop. OS knows only vouchers, clothing, shop, specials, test: other categories are counted in the sales total but get no column. | Decisions 2026-12-09 (rail) | **Gap**: add `players` and `free_amount` columns, both without commission |

### Added 2026-12-09: host login list setting (plan only)

Rik decided (2026-12-09, app session) that the host login list is "recent room-layer shifts" and wants the choice as a setting in OS.

| Part | Plan |
|---|---|
| Screen | After Sales > Settings, block "Wie mag inloggen" with two options: "Recente diensten" (default) and "Alleen rooster vandaag". Same access as the rest of After Sales; change written to the audit log (`aftersales.settings`). |
| Storage | The existing OS table `app_settings` (columns `key` text primary key, `json` jsonb, `updated_at`), row `key = 'aftersales'`, `json = {"hostListMode": "recent" | "today"}`. No row = `recent`. **No migration needed**: the table and its columns already exist and are used for other settings (e.g. `user_access:*`). |
| Host app | `hostListMode()` in `src/lib/hosts.ts` (stream/app) reads `SELECT json->>'hostListMode' FROM app_settings WHERE key = 'aftersales'` over the shared `DATABASE_URL`; anything other than `today` means `recent`; if the read fails, fall back to env `HOST_LIST`, then `recent`. Read only, cache for a minute. |

This goes into the same follow-up release (gap rows above plus this setting). Still no migration. Waits for Rik's OK.

### Answers to the app stream (2026-12-09, plan only)

| # | Question | Answer | Migration? |
|---|---|---|---|
| a | `sold_at` is NOT NULL but the row is inserted as `pending` | Write the creation time at `pending` and overwrite it with the payment confirmation time at `paid`. Reports only use `sold_at` of `booked` sales, so the interim value is harmless. | No |
| b | `payment_channel` for a EUR 0.00 giveaway-only sale | `none` with `payment_reference` null is fine (column is text). Status goes `pending` -> `booked` once the Quinbook order exists, without `paid`. OS code change only: add `none` to the `PaymentChannel` type and never flag it as a manual payment. | No |
| c | `product_id` for players lines | `booking:<ref>` is fine (text), category `players`. | No |
| d | Test host | `host_id = "test-account"` and every line in category `test`: agreed. The follow-up release also hides any `host_id` starting with `test` as a safety net. | No |
| e | Free-amount note (host free text, may hold a guest name) | Keep it out of OS. `product_name` = fixed "Vrij bedrag"; the note stays only on the Quinbook order. OS holds no guest data (rule since phase 0). | No |
| f | Durable store for in-flight sale state | Agree with the app stream: one extra table in the OS database, owned by OS migrations, e.g. `aftersales_app_sessions (sale_id text primary key references aftersales_sales on delete cascade, state jsonb not null, updated_at timestamptz not null default now())`. See below. | **Yes: one new migration (0017, additive, new table only; 0016 is Host Cockpit notice_rules, already on production)** |
| - | `needs_repair` (paid, Quinbook failed) | Confirmed: stays `paid`, earns nothing, and shows in the "Needs attention" warning on After Sales until it is `booked` or `failed`. The warning is not limited to the selected period, so nothing gets lost. | No |

**Consequence for the follow-up release:** with (f) it is no longer migration-free. It needs migration 0017: a new table only, no change to existing tables or data, run with the "Database migratie (handmatig)" workflow before the deploy, as on 2026-12-08. Rik must OK this explicitly. Without (f) the rest stays migration-free.

**(f) details**
- Why the OS database: same connection the app already uses for the sale log, transactions across sale and state, no extra service to pay for or secure. A separate store (e.g. Vercel KV/Upstash) is the alternative if Rik wants the app's working data apart from OS.
- Access rights: v1 as decided on 2026-12-08, the app uses the OS `DATABASE_URL`. Recommended later: a separate Postgres role for the app (created by Rik in the Neon console, password only in Vercel env, never in the repo) with SELECT/INSERT/UPDATE on the five `aftersales_*` tables only, and the setting read through a view `aftersales_settings` (key `aftersales` only) instead of the whole `app_settings` table, which also holds the OS user rights. Role grants and the view would be a further migration; Rik decides if and when.
- Voucher codes: they are worth money. Store Quinbook coupon ids where possible, codes only while the sale is in flight; remove `state` (or the row) 7 days after the sale reaches `booked` or `failed`. Quinbook stays the source for codes. Cleanup by a small job (the app, or the existing OS cron sweep).

### What the os stream needs from the app stream

1. Write the log exactly as in "Write contract for the host app": insert `pending` before payment, `paid` on SumUp success, `booked` after the Quinbook payment, reversals as new rows only. Idempotent on `sale_id` / `reversal_id`; never run migrations.
2. `host_id` = `l1nda-<id>`, `host_name` = L1nda name; the Test Account as `test-...` and its lines in category `test`.
3. One line per Quinbook sku with `category_id` from this fixed list: `vouchers`, `players`, `clothing`, `shop`, `specials`, `free_amount`, `test`. The Tote bag logs the category of the tab it was sold from (Rik, 2026-12-10).
4. Giveaways as a line with `unit_price_paid_cents = 0`; free amount as one line in `free_amount` with the note in `product_name`.
5. The same `DATABASE_URL` as OS (Vercel env of the app project; Rik sets it, or the orchestrator with Rik's OK). The app needs insert/update rights only on the four `aftersales_*` tables if a separate database user is wanted.

### What Rik must decide

1. Fixed category for the Tote bag in the report: Clothing or Shop?
2. Should giveaways show as a separate "Given away" count per host (recommended), or not at all?
3. Payout period and refunds after payout (still open from 2026-12-08): calendar month, minus in the next month?
4. OK for the follow-up release in OS (the three **gap** rows: test host filter, giveaways, Players and free amount columns, plus the "Wie mag inloggen" setting). With the app's in-flight table (answer f) the release needs **one additive migration (0017)**. Same route as on 2026-12-08: draft PR, merge, migration workflow (only if 0017 is in), deploy via the workflow.
5. Is "Get paid agent" in OS where host payouts will go later?

## Live in OS (2026-12-08)

With Rik's OK: PR SherlockedTeam/sherlocked-crm-portal#28 squash-merged to `main` (b1bbfed); workflow "Database migratie (handmatig)" run 48125511418 succeeded (migration 0015 plus starting rules); workflow "Vercel Deploy (handmatig)" run 48125784866 succeeded. `AFTERSALES_EMAILS` is set in Vercel (production + preview). Not checked from here: the live page (crm.sherlocked.nl is blocked for this session) and whether Victor, Marcello and Ella are OS admins.

## Built in OS (2026-12-08)

Rik's decisions (DECISIONS.md, 2026-12-08): After Sales under BEURS; first version admin-only and limited to four people; never pay data in OS (counts per host, no commission amounts); build in the OS repo on a branch with a draft PR; the host app writes the sale log directly into the OS database.

Draft PR: SherlockedTeam/sherlocked-crm-portal#28, branch `stream/os`.

| Part | Where in OS | Notes |
|---|---|---|
| Tables | `src/lib/db/schema.ts`, `drizzle/0015_aftersales.sql` | 4 new tables, no existing table changes. No commission amounts stored (no snapshot column); the rules with valid-from keep history deterministic. |
| Access | `src/lib/aftersales-model.ts` (`mayUseAfterSales`), `src/lib/aftersales.ts` | Admin AND email in env `AFTERSALES_EMAILS`. Not set = nobody. Menu item, pages, export and server action all check it. |
| Overview | `/after-sales` | Units per category and sales incl. VAT per host, period and host filter, all lines, warnings. No euros of commission. |
| Settings | `/after-sales/settings` | Rule per category (amount or percent, valid from, note), no backdating, full history, audit `aftersales.rule`. |
| Download | `/after-sales/export?kind=summary|detail` | CSV in Dutch Excel format via `includeCommission: false`, audit `aftersales.export`. |
| Module | `src/lib/commission/` | Copy of `packages/commission` (imports without `.ts`, tests on vitest). Keep both in sync until this repo's copy is retired. |

Checks: OS `tsc` clean; vitest 694/695 (the one failure, `ladder.test.ts`, also fails on `main` without this change); `next build` passes. Not run against a database or in a browser.

Before go-live (Rik): run the migration on production; `AFTERSALES_EMAILS` is set in Vercel (production + preview, 2026-12-08, the four must be OS admins); enter the starting rules (Vouchers EUR 10.00; Clothing, Shop, Specials 0).

### Write contract for the host app

The host app server writes with the same `DATABASE_URL`:
1. Before payment: insert `aftersales_sales` (status `pending`, `sale_id` = new UUID) and its `aftersales_sale_lines`.
2. On SumUp success: update status `paid`, `sold_at`, `payment_reference`.
3. After the Quinbook order and payment: update status `booked`, `quinbook_order_id`, `updated_at`. On failure: `failed`.
4. Refund or cancellation: insert `aftersales_reversals`; never update or delete a booked sale.
Writes must be idempotent on `sale_id` / `reversal_id`. The host app does not run migrations.

## Data model

Money is integer euro cents. Instants are UTC ISO strings. Calendar days (`validFrom`, report periods) are `YYYY-MM-DD` in Europe/Amsterdam, so a sale at 00:30 on 1 February counts in February. Types: `packages/commission/src/types.ts`.

### Sale log entry (`Sale` + `SaleLine`)

One entry per checkout in the host app, written by the server, never by the browser.

| Field | Meaning |
|---|---|
| `saleId` | UUID generated before payment starts; idempotency key for the whole flow |
| `status` | `pending` (logged, payment not confirmed), `paid` (SumUp confirmed, Quinbook not yet booked), `booked` (Quinbook order + payment written), `failed` |
| `hostId`, `hostName` | Who sold it. Name is a snapshot, so a renamed host keeps old rows readable |
| `locationId` | Shop the app is tied to (e.g. Secret Shop) |
| `soldAt` | Instant the payment was confirmed. Decides the period and the rule |
| `quinbookOrderId` | Quinbook order id |
| `paymentReference` | SumUp transaction code (Stripe id or empty for the manual fallback) |
| `paymentChannel` | `sumup`, `stripe`, `manual` (host tapped "Paid"; flagged in reports) |
| `lines[]` | `lineId`, `productId` (Quinbook item), `productName` (snapshot), `categoryId`, `quantity`, `unitPricePaidCents` (incl. VAT), `vatRateBps` (900 = 9%), optional `commission` snapshot |

### Reversal (`Reversal`)

Refunds and cancellations are separate, append-only rows; a sale is never edited after `booked`.

`reversalId`, `saleId`, `lineId`, `quantity`, `reversedAt`, `reason` (`refund` | `cancellation`), optional Quinbook successor order id and SumUp refund reference.

### Commission rule (`CommissionRule`)

Append-only, effective-dated. A change is a new row; "no commission" is a rule with value 0.

| Field | Meaning |
|---|---|
| `ruleId` | Unique id |
| `categoryId` | `vouchers`, `clothing`, `shop`, `specials` (and `test`, always excluded from reports) |
| `type` | `amount` (cents per unit) or `percent` (basis points of the line price, 500 = 5%) |
| `value` | Whole number, >= 0 |
| `basis` | Percent only: `gross` (incl. VAT, default) or `net` (excl. VAT) |
| `validFrom` | First Amsterdam day it applies |
| `createdAt`, `createdBy`, `note` | Change history |

Rule in force for a sale line: the rule of its category with the latest `validFrom` on or before the sale day; on the same `validFrom`, the latest `createdAt` wins (a same-day correction). No rule = no commission.

Starting rule set (proposed, to be entered in Settings at go-live):

| Category | Type | Value | Valid from |
|---|---|---|---|
| Vouchers | amount | 1000 (EUR 10.00 per voucher) | go-live date |
| Clothing | amount | 0 | go-live date |
| Shop | amount | 0 | 2026-12-01 (seeded by migration 0015) |
| Specials | amount | 0 | go-live date |

### Proposed tables (Drizzle, in the OS Postgres database)

`aftersales_hosts` (id, name, active), `aftersales_locations` (id, name, active), `aftersales_sales`, `aftersales_sale_lines`, `aftersales_reversals`, `aftersales_commission_rules` as above, plus later `aftersales_payout_batches` (period, exported_at, exported_by, file hash) to lock a period once payroll has it. One new Drizzle migration (`drizzle/0015_...`). Rule changes and downloads also go to the existing `audit_log` via `writeAudit`.

## How sales flow in

```
host app (browser)            app server (Vercel)                   SumUp / Quinbook
------------------            -------------------                   ----------------
tap host, product, email  ->  insert sale  status=pending  (saleId)
                              start Solo checkout              ->   SumUp Cloud API
                              webhook / poll: SUCCESSFUL       <-   SumUp
                              update sale  status=paid, soldAt, paymentReference
                              cart -> checkout -> payment      ->   Quinbook (proven in phase 0)
                              update sale  status=booked, quinbookOrderId,
                                           freeze commission per line
green confirmation        <-
```

- The log is written server-side only, after a confirmed SumUp payment and a booked Quinbook order. The `pending` row exists so a crash can be recovered without a second voucher (PLAN.md "Order of writes"); it never earns commission.
- Only `booked` sales count. A sale stuck in `paid` (money taken, Quinbook not booked) shows as a warning in the Commission screen until repaired.
- At the `booked` transition the server computes each line's commission with the rules in force and stores it as `commission { ruleId, amountCents }`. Reports use that snapshot, so a later edit in Settings, even a backdated one, cannot silently change what was already earned. Without a snapshot the module recomputes from the rules, which gives the same result as long as nobody backdates.
- Manual "Paid" sales earn commission but are flagged and counted per host, so a manager can check them before payout.

### Refunds and cancellations

Quinbook: a refund creates a successor order; cancelling an order deletes the voucher (PLAN.md, phase 0). SumUp: a refund is a separate transaction on the original one.

Each refund or cancellation becomes a `Reversal` row for the units involved. Commission is reversed per line, in proportion to the units, computed cumulatively so a full reversal always nets to exactly 0. By default the reversal counts in the period in which it happened (`reversalPeriod: 'reversal_date'`), so a month already sent to payroll is not reopened and the minus is settled in the next payout. `'sale_date'` is available if Rik prefers it.

Open: refunds may be done outside the app (Quinbook backend or SumUp dashboard). Then the app does not see them. Proposal: refunds go through an OS action that does SumUp refund + Quinbook refund + reversal row in one go, plus a daily reconciliation job that checks recent booked sales for a Quinbook `successorOrder`/cancelled status and a refunded SumUp transaction, and writes missing reversals. Fields to read are to be confirmed with the quinbook and sumup streams before building.

## Commission calculation

Implemented in `packages/commission/src/rules.ts` and `report.ts`.

- **amount**: `value x quantity` (EUR 10 x 2 vouchers = EUR 20).
- **percent**: `value / 10000 x unit price x quantity`, on the price incl. VAT (`gross`) or excl. VAT (`net`), rounded to whole cents per line, half away from zero.
- **reversal**: `-(line commission x reversed units / sold units)`, cumulative per line.
- **excluded**: category `test` by default; statuses other than `booked`.
- **warnings, never silent**: duplicate sale ids, paid-but-not-booked sales, reversals for unknown or unbooked sales, refunding more than was sold.

The amount is the gross bonus (before wage tax), as decided on 2026-12-03. The report does not compute net pay; payroll does.

## Screens

### After Sales > Commission

- Filters: period (default: last full calendar month; presets this month, last month, custom from/to) and host (all or one).
- Table, one row per host: host, vouchers sold (net units), other categories (net units), sales incl. VAT, commission (gross), manual payments. Total row at the bottom.
- Click a host: detail list of sale lines and reversals with date/time, product, quantity, amount, commission, payment reference, Quinbook order (link to Quinbook backend), flags.
- Warning banner when the report has warnings (e.g. a sale paid but not booked).
- Downloads: **Summary (per host)** and **Detail (per line)** as CSV (Dutch Excel preset: semicolon, comma decimals, BOM) and XLSX. Same columns as the screen. File name e.g. `commission_2027-01-01_2027-01-31.csv`.
- Later: "Mark as sent to payroll" locks the period (`payout_batches`); reversals after that land in the next period automatically.

### After Sales > Settings

- One row per category with the rule in force today: type (Fixed amount / Percentage), value, valid from, last changed by.
- "Change" opens a form: type, value (EUR for amount, % for percent; stored as cents / basis points), basis for percent (incl./excl. VAT), valid from (default tomorrow), note. Validation (`validateRule`): valid date, whole non-negative value, max 100%, known category, and **no start date in the past** unless a manager explicitly backdates with a reason (backdating changes commission on sales already made; snapshots protect booked sales anyway).
- Change history per category (`ruleHistory`): every version with valid from, value, who and when. Nothing is ever deleted.
- Future-dated rules are shown as "scheduled".

## Access rights

Correction to PLAN.md ("OS currently lets everyone see everything"): since 2026-11-04 OS has a rights matrix per user and per module, with levels None / View / Change; admins always have everything; new users start at None; admin-only pages (Log, Portal activity, Host Cockpit, Brain HQ, Get paid agent) sit outside the matrix (`src/lib/access-model.ts`, `src/lib/access.ts`). Commission per host is pay data, so:

- Add one module `after_sales` to the matrix: **View** = After Sales > Commission and its downloads; **Change** = After Sales > Settings. Mark Change as risky (it changes pay). Existing members get None by default for this module, not the legacy "members view everything", so nobody sees pay data until an admin grants it. That needs an explicit exception in `legacyAccess`, because users without a stored matrix currently fall back to View on every module.
- Check on the server for the page and the download route (`can(email, "after_sales", "view")`), not only by hiding the menu item.
- Alternative for the first release: admin-only, like Host Cockpit, and add the matrix module later.
- Hosts never see other hosts' figures. A host seeing their own count (planned Host Cockpit) is a separate decision.
- Log rule changes and downloads with `writeAudit`.

## Fit with Sherlocked OS

What fits as is:

- `packages/commission` is pure TypeScript without dependencies; it drops into `src/lib/commission/` in OS. Tests move from `node:test` to vitest with only the imports changed.
- Tables as a Drizzle migration in the OS database (see above). `date-fns-tz` is already in OS, but the module does not need it.
- XLSX download: OS has no spreadsheet library yet; adding one (exceljs or SheetJS) is a small dependency decision. CSV works without it.

Proposed menu placement: a new group **AFTER SALES** with "Commission" and "Settings", matching the decision of 2026-12-08. Alternative: two items under BEURS next to Host Cockpit. The "Get paid agent" placeholder may be the later link to host payments; to confirm.

How sales reach OS: the host app is a separate Next.js app on Vercel. Two options:
1. The host app writes the sale log directly into the OS Postgres database (shared `DATABASE_URL`, same Drizzle schema). Simple, but two apps write the same tables.
2. The host app keeps its own small database and OS reads it through a server-to-server API. Cleaner separation, more work.
Recommendation: option 1 for v1, with the `aftersales_*` tables owned by OS (OS runs the migrations) and the host app only inserting and updating sales and reversals.

OS repo rules to respect when building there: deploy only through the GitHub Actions workflow from `main`, never with the local Vercel CLI; no em or en dashes in UI texts; read the Next.js 16 docs in `node_modules/next/dist/docs/` before writing code (see its CLAUDE.md/AGENTS.md).

## Module: `packages/commission`

Zero dependencies, pure functions, no I/O.

| File | What |
|---|---|
| `src/types.ts` | Sale, SaleLine, Reversal, CommissionRule |
| `src/dates.ts` | Amsterdam calendar day of an instant, periods, `monthPeriod` |
| `src/rules.ts` | `ruleFor`, `commissionFor`, `currentRules`, `ruleHistory`, `validateRule` |
| `src/report.ts` | `buildEntries`, `buildCommissionReport` (totals per host, filters, warnings) |
| `src/export.ts` | `summaryTable`, `detailTable` (format-neutral), `toCsv` with `CSV_STANDARD` and `CSV_EXCEL_NL` presets |

Tests: `cd packages/commission && npm install && npm test` (Node >= 22.6, built-in test runner with type stripping). 34 tests: voucher amounts, zero categories, valid-from boundaries, same-day corrections, percent gross/net, Amsterdam midnight and DST, period and host filters, status handling, test category, snapshots, full/partial/over refunds, reversal period, manual flags, renamed hosts, duplicates, CSV quoting, Dutch Excel, formula injection.

XLSX is deliberately not in the module: it needs a library choice (exceljs or SheetJS) that depends on the OS stack. The adapter is about 20 lines over `summaryTable`/`detailTable`.

## Open questions for Rik

1. ~~**Building in OS.**~~ Answered 2026-12-08: yes, on a branch with a draft PR; the host app writes directly into the OS database. Repo and stack are now known (`sherlocked-crm-portal`). May the os stream start building there, on its own branch with a draft PR (tables, the two screens, CSV download)? And: may the host app write the sale log directly into the OS database (recommended for v1), or should it go through an API?
2. **Payout period.** Calendar month? What is the payroll cut-off date? A refund after the month has gone to payroll: deduct it from the next payout (default) or ignore it?
3. **Gross vs net.** The export shows the gross bonus (EUR 10 per voucher) and payroll withholds tax. Correct? If a percentage rule is ever used, should it be on the price incl. or excl. VAT?
4. ~~**Who may see what.**~~ Answered 2026-12-08: admin-only, four named people; no pay data in OS. Add an `after_sales` module to the OS rights matrix (View = Commission, Change = Settings, default None for everyone), or keep it admin-only for the first release? May a host see their own count later in the Host Cockpit?
9. ~~**Menu.**~~ Answered 2026-12-08: under BEURS. Still open: is "Get paid agent" where host payments go? A new AFTER SALES group in the OS menu, or two items under BEURS? And is the "Get paid agent" placeholder where host payments will go?
5. **Manual "Paid" sales.** Commission straight away (flagged), or held until a manager has checked them?
6. **Refunds.** Who refunds, and where: only via OS/app, or also directly in Quinbook or SumUp? This decides whether we need the reconciliation job.
7. **Payroll format.** Is a CSV/XLSX per host enough, or does the payroll administrator need an import format for their software?
8. **Tips.** PLAN.md puts tips per host in the same monthly sheet. Add them to this report once tip data exists (sumup stream), or keep them separate?

## Beurs Settings tabs (2026-12-10, draft PR #37)

Beurs Settings is a top-level menu entry with tabs IP whitelisting, Shifts, Lead times, Integrations (Rik, option a: visible to admins and anyone with View on Shifts or Lead Times; IP and Integrations admin-only). Shifts and the lead-time settings moved in; old URLs redirect. Host Cockpit keeps Overview + Settings. Tab style replaces the fold-out Settings on /lead-times and /price-ladder. Integrations tab runs a live read-only check per connection (5 s timeout, streamed, no secrets shown).

| Check | Result |
|---|---|
| tsc | pass |
| vitest | 94 files, 835 tests pass |
| next build | pass |
| Browser / real DB / real services | not tested |

Status: LIVE. Rik OK'd merge and deploy in this session (2026-12-10). PR #37 squash-merged as c0a1767 (on top of #38); deploy run 48581403395 success, no migration. Not verified in a browser: os.sherlocked.nl is blocked from this container (proxy 403). Cockpit whitelist switch remains a separate step.

## Pickup table and cockpit note per room (2026-12-10, live)

| Item | Result | Evidence |
|---|---|---|
| Pickup table (OS PR #39) | Live. `aftersales_pickups` (text ids, qty CHECK > 0, unique (quinbook_order_item_id, collect_id)) plus optional `aftersales_pickup_orders`. Schema matches app stream cefb667. | squash 8363705; migration run 48643972011; deploy run 48644175418 (then 2de47a8 by another session, contains it) |
| Cockpit note per room (hostcockpit PR #8) | Live. Each room card shows only its own team-captain phone clause; full note behind "All notes". | squash 4eadc35 on stream/mvp; 113/113 tests; production dpl_EY8cw8SyD4J44GStL87J6E2gPua3 |
| Not verified | Live cockpit in a browser (IP whitelist), live pickup write from the app | - |

## Plan: commission month close and "My Sherlocked" for hosts (Rik, 2026-12-10)

Status: PLAN ONLY (Rik, 2026-12-10: "Hou het bij een plan"). Nothing is built. Execution moves later to a separate OS chat with its own orchestrator and streams (commission, hosts, roster/handbook); not started. Merge, migration and deploy per step only with Rik's OK.

### Decisions (Rik, 2026-12-10)
- Login basis is L1nda: a host is whoever L1nda lists as an employee. OS signs them in with its existing e-mail link, sent to the e-mail L1nda holds.
- Commission in euros is visible to admins only. Hosts see counts: total realised sales, number of vouchers (= number of commissions), merch.
- Links to L1nda (roster, shift swap, leave) instead of rebuilding those flows.
- Milestones are in (e.g. 100 hosted games, first 10 vouchers), next to a years-at-Sherlocked badge.
- Phases 1, 2, 3 now; phase 4 (reviews) later.

### Facts checked
| Question | Answer | Evidence |
|---|---|---|
| Does L1nda give an e-mail per employee? | Yes, `email` on `/api/employees/` and `/api/employee/{id}/` | hostcockpit `docs/vendor/l1nda-public-api.yaml` lines 1827, 860 |
| Does L1nda give a start date? | Yes, per contract: `start` (contract start date) | same spec, `/api/contract/{id}/`, line 490 |
| How does the host app identify hosts? | `l1nda-<employee id>` | stream/app `src/lib/hosts.ts:45` |
| Open shift requests by API? | No | hostcockpit `docs/spike-findings.md` test 3 |
| Caveat | `/api/employees/` returns the full staff record (home address, private phone, birth data) and the key can write. OS keeps only id, name, e-mail, first contract start, active flag, and drops the rest before storing. | spike-findings test 3 |

### Phase 1: commission month close (OS, admin)
- New append-only table `aftersales_commission_statements`: one row per host per month with units per category, given-away units, the rule ids that applied, commission cents, closed_at, closed_by. Never updated; a late refund lands in the month it happens (as the report already does).
- After Sales > "Close month" button for admins (AFTERSALES_EMAILS). Closing freezes the month; a closed month is read from the table, not recalculated.
- CSV export of a closed month for payroll. Euros only in admin views.
- Tests: closing is idempotent, a rule change after closing does not change a closed month, reversals after closing count in the next open month.

### Phase 2: hosts as OS users, "My Sherlocked" (OS, host view)
- Daily L1nda sync into `os_hosts` (l1nda_id, first name, display name, e-mail, first contract start, active). Admin can see sync status in Beurs Settings > Integrations.
- Login: OS e-mail link for any active `os_hosts` e-mail; new OS role `host` with access only to "My Sherlocked". Existing staff accounts unchanged.
- My Sherlocked shows, own data only:
  - My sales: total realised sales, vouchers this month / last months / all time, merch (counts, no euros).
  - Badge: years at Sherlocked (from first contract start).
  - Milestones: first 10 vouchers, 50, 100 vouchers; 100, 250, 500 hosted games (hosted games from L1nda shifts, to verify per room); computed, shown with date reached.
  - Contacts: confidential adviser (vertrouwenspersoon), management, team lead: name, phone (tap to call), mail. Managed by admins in Settings.
  - Links: Nmbrs (salary, annual statements; whether stable deep links exist is to be checked), L1nda (roster, swap, leave).
- Team leads see their team's counts (existing os_teams / os_team_managers). No ranking with names.

### Phase 3: roster, handbook, notices (OS, host view)
- My roster: upcoming shifts from L1nda (the cockpit's layer-metrics source).
- Handbook and house rules per room with "read" acknowledgement (reuses notice rules acceptance).
- Notices from management, same source as the cockpit notices.

### Phase 4 (later): three best reviews
- Start manual: a manager picks three reviews per week in OS. Automated Google reading to be verified first.

### Open
- Close-month right (Rik, 2026-12-11): Marcello, Victor, Gunnar, probably Ella. Gunnar is not on AFTERSALES_EMAILS: add him or make a separate close-month right. Rik himself not named.
- L1nda e-mail reliability: unknown (Rik). Proposed: read-only count of active employees with missing, duplicate or non-personal e-mail (counts only) before building login; fallback is an admin-confirmed login e-mail per host.
- Execution: handed over to the new session "Sherlocked OS Orchestrator" (session_01TywKbXKTeVfFFM6sQtRb4F) on 2026-12-10.
- Hosted games per host: Rik (2026-12-11) "We tellen alle gehoste games": every game hosted counts. Proposed reading: every played slot in a room during the host's rostered shift on that room (L1nda shift x Quinbook slot); to confirm cancelled/no-show slots and two-room shifts. Earlier note: derive from L1nda shifts (one shift = one or more games per room?) or from Quinbook slots per shift. To verify in phase 2.
- Nmbrs deep links for annual statements: to verify.

## Handover status from the OS orchestrator (2026-12-11)
Reported by session "Sherlocked OS Orchestrator" (session_01TywKbXKTeVfFFM6sQtRb4F); OS work continues there.
| Item | Status | Evidence (as reported) |
|---|---|---|
| Month close | Live. Closers = admins on AFTERSALES_EMAILS (Rik, Victor, Marcello, Ella); Gunnar pending with Rik | OS PR #41, 7b7ec09, migration 0020, deploy run 48680689886 |
| Host login (L1nda) | Merged and migrated, deploy running. Nightly sync; Beurs Settings > Integrations shows counts of active hosts, missing and duplicate e-mails. Hosts with a missing/duplicate e-mail cannot log in. | OS PR #42, ba2c781, migration 0021 |
| Hosted games | Rik (2026-12-11, via OS orchestrator): one L1nda shift = one hosted game. Replaces the slot-based reading proposed above. | stream B2 building |
- Update 2026-12-11 (OS orchestrator): Rik: "Per gespeeld slot, dat is een 'game'": hosted game = played booking slot during the host's L1nda shift on that room (supersedes "one shift = one game"); OS PR #43 reworks the count. Gunnar not added to After Sales for now; closers stay Rik, Victor, Marcello, Ella.
- Update 2026-12-11 (OS orchestrator): all live on production.
  | Phase | PR / commit | Migration | Deploy run |
  |---|---|---|---|
  | A month close | OS #41, 7b7ec09 | 0020 | 48680689886 |
  | B1 host login + L1nda sync | OS #42, ba2c781 | 0021 | 48681843470 |
  | B2 My Sherlocked (counts, years badge, milestones with hosted games per played slot, contacts, Nmbrs/L1nda links, NL/EN) | OS #43, 056c1e2 | 0022 | 48683761965 |
  Host login works after the first nightly sync (03:17 UTC). Not verified in a browser. Next: stream C (roster, handbook, notices) waits for Rik's go in the OS orchestrator session.
- Decision 2026-12-16 (Rik): commission and tips are stored in OS and shown to admins. Already in place per OS main: `aftersales_sales.tip_cents` (written by the host app, OS reads only; 15 Dec 2026) and `tips_cents` frozen at month close (15 Dec 2026). OS orchestrator checked OS main fb86fc1 by code reading (2026-12-16): After Sales shows Tips per host next to Commission (#59) and per month incl. frozen closed months (#60); CSV has "Tips (EUR)" after commission; page and export require admin on AFTERSALES_EMAILS. No host-facing view of commission or tips. Not checked in a browser or against production data.
