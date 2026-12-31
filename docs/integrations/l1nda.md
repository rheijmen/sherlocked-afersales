# L1NDA (time registration and roster) integration

Saved 2026-12-09. L1NDA is Sherlocked's time-registration and planning system and the source of truth for who works at Sherlocked (Rik, 2026-12-08). The host app reads its host list from here.

## Facts (proven live on 2026-12-09 unless marked otherwise)

| Topic | Fact | Evidence |
|---|---|---|
| Spec | `docs/integrations/L1NDA_Public_API.yaml`: OpenAPI 3.0.3 "L1NDA Public API" 1.0.0, uploaded by Rik on 2026-12-09. Not publicly online; the copy on the server (`/public_api/schema/`) needs the key. | file in repo |
| Host | `https://sherlocked.l1nda.nl` (client domain). `l1nda.nl` itself is only the marketing site (301 to l1nda.com). | live calls |
| Auth | Header `Authorization: ApiKey <key>`. **Not** `Bearer`: Bearer gives 401 `{"detail":"Token is invalid"}`, any other header form redirects (302) to `/accounts/login/`. | spec `components.securitySchemes.ApiKeyAuth`; live 401/302 vs 200 |
| Key storage | Network secret for host `sherlocked.l1nda.nl` with prefix `ApiKey` in the After-Sales-Shop cloud environment (proxy injects it). On Vercel it is an env var (Rik); the app reads `L1NDA_API_KEY` and sends `ApiKey <key>`. Never log it. The old env var in the cloud environment was sent as Bearer, which is why it failed. | session 2026-12-09 |
| Network | The cloud environment must allow `sherlocked.l1nda.nl` (added 2026-12-09); before that the proxy answered 403. | proxy 403, then 200 |
| Affiliates | `GET /api/affiliates/` -> one affiliate: id 1 "Sherlocked". | 200 |
| Employees | `GET /api/employees/?status=active` -> 42 active employees. Fields include `id`, `full_name`, `first_name`, `last_name`, `call_name` (all 42 have one), `email`, `function` {id,name}, `teams` [{pk,name}], `status`, plus personal data (DOB, address, phones): only use id and name. Optional `select=user_data,teams,active_contract,all_contracts`, `affiliate_ids`. | 200 |
| Functions | Medewerker 34, Contract eigenaar 5, Manager 2, Planner 1. | live counts |
| Teams | Architect 32, Vault 32, Reset Shifts 27, Alchemist 23, Parlay 7, Sherlock's Brain Fog 2 (people are in several teams). | live counts |
| Roster | `GET /api/metrics/affiliates/1/employees/?from=YYYY-MM-DD&to=YYYY-MM-DD&include_shifts=true` -> `data.employees[]` with `employee` {id, first_name, last_name, ...} and `shifts[]` {date, datetime_from, datetime_to, layer {id,name e.g. "Vault"}, shift_type, confirmed, planned, ...}. 2026-12-09: 8 employees with shifts. | 200 |
| Other endpoints (spec, not used) | clockings (POST), contracts, functions, layers, teams, shift_types, revenues, metrics per layer/team/revenue group. | spec |

## How the app uses it

- Host list as built (release fa3e51e, src/lib/l1nda.ts) = everyone with a shift on a host layer in the last 30 days, today's roster first. It does not read the employee status. Checked 2026-12-30 (GET, counts only): 22 people in the list, 0 of them inactive in L1NDA. L1NDA is the source of truth for who is a host; the shop keeps no status of its own.
- Host id stored on sales: `l1nda-<employee id>` (stable; names can change).
- The "Test Account" host stays, for TEST sales.
- Without a key (demo, local dev) the app falls back to the placeholder list in `src/config/app.ts`.

## Lessons

- Ask for the OpenAPI file first: the auth scheme (`ApiKey`, not `Bearer`) was the only blocker, and it is not guessable from the 401 text.
- The 401 "Token is invalid" means the header form was recognised (Bearer) but the scheme is wrong for L1NDA's keys; a 302 to the login page means the header was not recognised at all.
