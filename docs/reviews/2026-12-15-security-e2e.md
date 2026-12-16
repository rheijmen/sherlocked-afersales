# Security review and e2e test, production 2f80d2a (2026-12-15)

Read-only review of `release/test-payment` 2f80d2a plus an outside probe of production, and a Playwright e2e run in DATA_MODE=demo at 768x1024 (no credentials, all outbound requests blocked). Nothing was changed, deployed or paid.

## Security findings (most severe first)
| Sev | Finding | Where | Fix |
|---|---|---|---|
| High (design) | No host authentication; with device codes off no device identity either. Anyone at the counter can sell under any host name (commission fraud, no audit trail). | src/lib/hosts.ts:65-69, src/app/api/sales/route.ts:35-41, src/proxy.ts:36-40 | Host PIN checked server-side; device codes back on so each iPad is named; log device + IP on writes. |
| High (conditional) | IP whitelist is the only gate. Every device behind an allowed public IP (guest wifi, staff phones) gets the full API incl. today's guest list. | src/proxy.ts:36-40, src/lib/guest-access.ts:15-17 | Guest wifi on a different public IP than the tills; require the device cookie for writes and guest data. |
| Medium | No CSRF protection: no Origin check, text/plain bodies parsed as JSON. Any web page opened on an allowed IP can POST to the API. | all POST routes, src/proxy.ts | Refuse non-GET unless same-origin and Content-Type application/json. |
| Medium | Players quote reads and touches any Quinbook order (to-cart, PATCH, DELETE) and returns paid amounts for any order number. | src/app/api/players/quote/route.ts:20-22, src/lib/quinbook/players.ts | Only accept refs from today's booking list; require a host. |
| Medium | Unbounded players lines multiply live Quinbook calls; priced before refusal. | src/lib/order/lines.ts:4-13, service.ts:110 | Cap lines; refuse players lines before pricing. |
| Medium | Test Account selectable by anyone in production; EUR 0 giveaways skip the reader; later, real sales under Test Account drop out of OS totals. | src/config/app.ts:43, src/lib/hosts.ts | Hide Test Account in production or protect it. |
| Medium | Race: overlapping polls of one sale can book Quinbook twice or lose a checkout id. | src/lib/order/service.ts:192-243, os-log.ts:174 | Atomic claim (compare-and-set) before booking/retrying. |
| Low | SUMUP_MAX_AMOUNT_CENTS fails open on a non-number (NaN = no cap). | src/lib/order/runtime.ts:72, payment/sumup.ts:63 | Strict parse, refuse on invalid. |
| Low | Client `location` not validated; ends up in OS, Quinbook internalInfo, SumUp tags. | api/sales/route.ts:30 | Allowlist beurs/alchemist. |
| Low | Any device on an allowed IP can trigger any paired Solo; in-memory rate limit. | api/test-payment, lib/test-payment.ts | Bind reader to device; rate limit in DB. |
| Low | Internal error text returned; /api/os-health lists schema and opens a DB connection per call. | api/sales:48, players/commit:49, os-health | Generic codes; restrict os-health. |
| Low | 401 response echoes the caller's IP. | src/proxy.ts | Drop ip/adminRoute from the body. |
| Low | No CSP, no Permissions-Policy; debug overlay script (`?debug=1`) shipped. | next.config.ts | Add headers; strip debug in production. |
| Low | Real secrets on preview deployments (behind Vercel SSO). | Vercel env | Preview gets test-only or no secrets. |
| Info | Full guest email and voucher codes stored in OS app_sessions; paid/needs_repair rows never purged. | os-log.ts:167-188 | Minimise, purge after resolution. |
| Info | Empty OS whitelist falls back to env ALLOWED_IPS. | ip-allowlist.ts:72-85 | Treat zero rows as empty. |

Checked and fine: gate covers all /api routes and fails closed; prices, VAT, voucher credit and totals recomputed server-side; payment outcome read from SumUp, not the client; idempotent sale ids; recipient resolved server-side and masked; parameterised SQL; no XSS sinks; no secrets in the bundle or git history; npm audit 0 vulnerabilities.

## E2E (demo mode): 103 checks, 97 passed
| Sev | Bug | Where |
|---|---|---|
| High | Host can leave a running payment via the rail, then log out; no cancel sent, polling stops. | HostApp.tsx:957, 970-975, 1058, 349 |
| Medium | Hydration error (React #418) on every load on an Amsterdam-time iPad: build time formatted without time zone. | AppFooter.tsx:8 |
| Low | No confirmation on the login screen after "Klaar, uitloggen". | HostApp.tsx:874 |
| Low | With 6 vouchers the only Done button is off screen. | HostApp.tsx:2247 |
| Low | Room prices table 27 px too wide; "Weekend" header cut off. | globals.css:128,143 |
| Low | Logo fallback image overflows tile by 22 px. | globals.css:53,210 |
| Low | Misleading error texts ("L1nda niet bereikbaar" for any config 500; "Geen verbinding" for a quote 500). | HostApp.tsx:298, 581 |

Not testable in demo: real Solo payment and refund, Quinbook order and voucher mail, OS sale log and IP whitelist, L1NDA roster, live guests, "Speelt nu", pickup, QR scanning.
