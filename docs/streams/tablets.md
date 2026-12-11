# Stream: tablets (branch stream/tablets)

Goal (Rik, 2026-12-09): the host PWA on two iPad minis at the Beurs, each with its own SumUp Solo. First milestone: iPad mini 1 runs the app and is linked to the one paired Solo ("TEST-beurs-solo", id ends ADGF).

Status 2026-12-09: research, a viewport check and one small CSS fix. Nothing was deployed, no payment was made, no Quinbook call was made, no Vercel or SumUp setting was changed. Started from stream/app at 26f15e3.

Sources and their limits:
- Vercel: docs via Context7 (`/websites/vercel`) and the Vercel docs search; project settings read through the Vercel connector (read-only).
- SumUp: docs via Context7 (`/llmstxt/developer_sumup_llms-full_txt`) and docs/streams/sumup.md. One read-only `GET /readers`.
- iPadOS / Safari: apple.com, webkit.org and MDN could not be opened from this session (hosts not on the network allowlist). The claims below rest on search-engine excerpts of those pages. They are marked "excerpt"; anything marked DEVICE needs a real iPad mini.

## Summary

| # | Question | Tried | Result | Evidence | Conclusion |
|---|----------|-------|--------|----------|------------|
| 1 | How do the iPads reach the app without Vercel SSO? | Vercel docs, project settings | Vercel Authentication covers everything except custom domains on this project. Password Protection is paid (Pro, USD 20 per month per project), Trusted IPs is Enterprise | `ssoProtection: { deploymentType: "all_except_custom_domains" }`; docs quotes in section 1 | One hostname of our own (`aftersalesshop.sherlocked.nl`), first on a preview branch, later on production. Needs a DNS record from Rik and our own device gate |
| 2 | What can an outsider with the URL do today? | Read every route in `src/app/api` | No route checks who is calling. Live mode exposes host names, stock, reader ids; with ORDERS_ENABLED an outsider can put an amount on a Solo | Section 2 table | Build a per-device enrolment gate before the app is reachable without SSO |
| 3 | Can Rik set up an iPad mini himself? | Runbook written, claims checked | Yes, about 15 minutes per iPad. Several iPadOS points need a real device | Section 3 | Runbook ready; DEVICE list in section 3 |
| 4 | What does the Solo need, and what if it is offline or the wrong one? | sumup.md, SumUp docs, app code | Wi-Fi, power, logged out, menu lock. Offline: sale fails after about 75 s, nothing is charged. Wrong Solo: amount shows on the other desk | Section 4 | Labels on iPad and Solo; three small app improvements proposed |
| 5 | Does the app fit an iPad mini? | Playwright, 1133x744 and 744x1133, demo mode, long room name injected | No overflow, no clipped text, no console errors. Six tap targets under 44 px, three fixed | Section 5, screenshots in `docs/streams/tablets-screens/` | Fits both orientations. Remaining items listed |

## 1. How the iPads reach the app

Facts:

| Fact | Evidence |
|------|----------|
| Project `sherlocked-aftersales`, team Sherlocked. No production deployment yet (`live: false`). Domains: `sherlocked-aftersales.vercel.app`, `sherlocked-aftersales-sherlocked.vercel.app`, `sherlocked-aftersales-git-main-sherlocked.vercel.app`. No custom domain | Vercel connector `get_project`, 2026-12-09 |
| Vercel Authentication is on with `deploymentType: "all_except_custom_domains"`. Password protection off, Trusted IPs off | Same call |
| "Vercel Authentication: Restricts access to only Vercel users with suitable access rights." All plans | vercel.com/docs/deployment-protection |
| "Password Protection ... Available on Pro for $20 per month per protected project and included on Enterprise at the team level. Not available on Hobby" | vercel.com/docs/deployment-protection |
| "Trusted IPs: Restricts access to users with the correct IP address. Available on the Enterprise plan" | vercel.com/docs/deployment-protection |
| "The default scope, Standard Protection, leaves your production domains public. Production domains include custom domains such as example.com and the .vercel.app domains assigned to production." | vercel.com/docs/deployment-protection/methods-to-protect-deployments/password-protection |
| A custom domain can be assigned to a Git branch (Settings > Domains > Edit > Preview > Git Branch). Vercel describes this for a staging environment | vercel.com/docs/domains/working-with-domains/assign-domain-to-a-git-branch, vercel.com/docs/deployments/environments |
| A preview served from a branch custom domain has no `x-robots-tag: noindex`; "Search engines can index that domain unless you protect it or add the header yourself" | vercel.com/docs/deployments/environments |
| "Protection Bypass for Automation is available on all plans": a project secret, sent as header `x-vercel-protection-bypass` or as query parameter; header `x-vercel-set-bypass-cookie: true` sets a cookie for later navigation | vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection |
| The team's plan (Hobby or Pro) | Not found: the connector does not return it. Question for Rik |

Not confirmed in the docs, to check with one `curl -I` when it exists:
- Whether the setting `all_except_custom_domains` leaves the production `*.vercel.app` domain public (Standard Protection does; this value may be the older "all except custom domains" scope).
- Whether a custom domain assigned to a preview branch is served without SSO under this setting. The setting's name and the noindex FAQ point to yes.

Options:

| Option | Needs from Rik | Cost / plan | Publicly exposed | Verdict |
|--------|----------------|-------------|------------------|---------|
| A. Own hostname on a production deployment | OK for a production deploy; one DNS record (CNAME) for the hostname; env vars in the Production environment | Free, all plans | The whole app and all `/api` routes, to anyone who knows the hostname | Good for go-live, only with the device gate (section 2) |
| B. Production deployment on `sherlocked-aftersales.vercel.app` | OK for a production deploy; maybe switch protection to Standard Protection | Free | Same as A, on a guessable name | Works, but the name is guessable and not ours to move |
| C. Own hostname assigned to a preview branch | One DNS record; choose the branch | Free | Same as A, but it stays a preview: simulated payment, flags off | Good for milestone 1. SSO behaviour to confirm with one curl |
| D. Protection Bypass for Automation secret in the tablet's URL | Enable it in the project settings | Free, all plans | Nothing public; but the secret opens every deployment of the project | Not recommended: made for tests and webhooks, one secret for everything, and the cookie route on an installed web app is unproven |
| E. Shareable link | Create a link per URL | Plan not confirmed in docs | One deployment URL | Not recommended: tied to a URL, cookie based, meant for reviewers |
| F. Vercel Password Protection | Enable and choose a password | Pro, USD 20 per month for this project | Login page only | Works, but paid, one shared password, hosts must retype it when the cookie is lost |
| G. Trusted IPs (Beurs IP only) | - | Enterprise only | - | Not available to us. An IP check in our own app is possible as an extra if the Beurs has a fixed IP |
| H. Hosts as Vercel team members | A Vercel account per host | Seat cost on Pro | Nothing | No: hosts must not need accounts |

Recommendation: one hostname of our own that never changes, `aftersalesshop.sherlocked.nl` (chosen by Rik, 2026-12-09, as relayed by the orchestrator).
1. Milestone 1: assign it to a preview branch (option C). The app stays a preview: demo or read-only live data, payment simulated, `ORDERS_ENABLED` and `OS_SALES_LOG_ENABLED` off. No production deploy needed.
2. Go-live: move the same hostname to the production deployment (option A). This needs Rik's explicit OK.

Why one fixed hostname: the tablet stores the reader choice and the enrolment per web address. If the address changes, every iPad must be set up again (section 3).

Conditions:
- The device gate of section 2 is built and on before the hostname goes live. Until then the hostname must not point at a deployment with live data.
- `SUMUP_READER_ID` stays unset.
- A production deploy needs Rik's explicit OK. The orchestrator deploys; this stream does not.
- Add `X-Robots-Tag: noindex` for the branch domain (the app already sends `robots: noindex` in its HTML metadata; the header covers the API routes too).

### Attaching the hostname `aftersalesshop.sherlocked.nl` (not done; only after the device gate is live on stream/app)

Nothing below has been done. The orchestrator does the Vercel steps; Rik (or whoever manages DNS for sherlocked.nl) does the DNS step.

| Step | Who | What | Source |
|------|-----|------|--------|
| 1 | Orchestrator | In the project `sherlocked-aftersales`: Settings > Domains, add `aftersalesshop.sherlocked.nl` (only the subdomain, not sherlocked.nl) | vercel.com/docs/domains/working-with-domains/add-a-domain |
| 2 | Orchestrator | On that domain: Edit > "Connect to an environment" > Preview > Git Branch `stream/app`. Check afterwards that it says Preview and the branch; Vercel warns that a domain otherwise goes to production | vercel.com/docs/domains/working-with-domains/assign-domain-to-a-git-branch, vercel.com/docs/deployments/environments |
| 3 | Orchestrator | Read the DNS record Vercel now shows for this domain and pass it to Rik | "The dashboard will automatically display different methods for configuring it" |
| 4 | Rik / DNS manager | Create that record at the DNS provider of sherlocked.nl. For a subdomain this is a CNAME record with name `aftersalesshop`. The target is specific to the project: "Use the project-specific target shown in Settings > Domains". It is not known until step 1 is done, so it is not written here | vercel.com/docs/domains/managing-dns-records |
| 5 | Rik / DNS manager | Only if Vercel asks for it: a TXT record at `_vercel.sherlocked.nl` with the value Vercel shows. This happens when sherlocked.nl is already in use by another Vercel account or team | vercel.com/docs/domains/working-with-domains/add-a-domain ("Verify domain access") |
| 6 | Orchestrator | Wait for the domain to show as valid in Settings > Domains (Vercel issues the certificate itself). Push or redeploy `stream/app` so a preview deployment is on the domain | vercel.com/docs/deployments/environments |
| 7 | Tablets stream | `curl -I https://aftersalesshop.sherlocked.nl/` and one `/api` route: expect the app (not the Vercel login), and 401 from the device gate on `/api/*` without a cookie | Section 1, unconfirmed points |

Things to watch:
- A CNAME cannot sit next to other records with the same name. If `aftersalesshop.sherlocked.nl` already exists in DNS, remove the old record first.
- If sherlocked.nl has CAA records, they must allow Let's Encrypt (`0 issue "letsencrypt.org"`), or Vercel cannot issue the certificate.
- The SumUp, L1nda and Quinbook variables must exist for the Preview environment (they can be set for the branch `stream/app` only). Rik sets the secrets himself.
- The iPads are set up on this exact address. Moving it later from the preview branch to production keeps the address, so the iPads keep their settings.

### Live: `aftersalesshop.sherlocked.nl` works (2026-12-10 01:37 UTC)

This replaces the "not attached" rows in the state table below and the attach procedure above; both are kept as history.

| Item | State | Source |
|------|-------|--------|
| Hostname | `https://aftersalesshop.sherlocked.nl` is live. DNS by CNAME, not misconfigured | Orchestrator (Vercel domain check) |
| Without a code | `/api/config` answers 401 `device_not_enrolled`; no Vercel login page | Orchestrator. Not re-checked from this session: its network settings do not allow this host (proxy 403) |
| Why the branch domain was refused | The Vercel project is linked to the team repository SherlockedTeam/sherlocked-aftersales, not to rheijmen/sherlocked-afersales, so the branch `stream/app` does not exist for Vercel. This is cause 1 of the analysis below | Orchestrator |
| Relinking | Not done, on purpose (Rik): it would also switch on automatic production deploys | Orchestrator |
| Route used instead | A custom environment "tablets" (type preview) with all variables copied; the hostname is attached to that environment; the orchestrator deploys `stream/app` to it through the API | Orchestrator |
| The per-deployment alias stopgap | Not needed, not used | Orchestrator |

What this means in practice:
- A push to `stream/app` does not reach the iPads. A new app version is on the iPads only after the orchestrator has deployed to the "tablets" environment. Ask the orchestrator to deploy.
- Variables live per environment. A change must be made on the "tablets" environment as well as on Preview, and it takes effect with the next deploy to "tablets".
- The hostname stays the same if it later moves to production, so the iPads keep their settings.

### State on 2026-12-10 (reported by the orchestrator, plus read-only checks)

| Item | State | Source |
|------|-------|--------|
| Device gate on the preview | Live: 401 `device_not_enrolled` without a code | Orchestrator |
| `DEVICE_CODES`, `DEVICE_GATE_SECRET` | Set by Rik | Orchestrator |
| `ORDERS_ENABLED`, `SUMUP_READER_ID`, `SUMUP_MAX_AMOUNT_CENTS` | Corrected by Rik on 2026-12-10, in this session: `ORDERS_ENABLED` is false (payment simulated), `SUMUP_READER_ID` is removed, the cap is 100 cents. An earlier report said orders were on | Rik |
| Hostname `aftersalesshop.sherlocked.nl` | Not attached. Adding it with Git branch `stream/app` was refused: "not found in the connected Git repository" | Orchestrator |
| DNS record Vercel recommends | CNAME `aftersalesshop` to `cbccfd420da46587.vercel-dns-016.com`; DNS is at one.com | Orchestrator, from Vercel. Re-read the value in Settings > Domains before creating it: it is project-specific and only final once the domain is on the project |
| Project domains | Still only the three `*.vercel.app` names; no production deployment | Vercel connector `get_project`, 2026-12-10 |
| Latest deployments | Four previews of the same commit 22e929c with `githubCommitRef: stream/app`, the last at 00:39 UTC; `stream/app` head 2685c52 was pushed at 00:40 UTC | Vercel connector `list_deployments`; git log |

Two notes on the variables (kept for when orders are switched on; both are handled for now):
- `SUMUP_READER_ID` should stay unset with more than one tablet. It is only a fallback in `src/lib/payment/sumup.ts:38` when a sale carries no reader. With the gate on, a sale without a bound reader is refused earlier (`reader_required`), so the fallback should not fire; but if it ever did, the amount would go to that one Solo whatever tablet sent it. Safer to remove it and use the tablet's own choice or `DEVICE_READERS`.
- `ORDERS_ENABLED` on means real Quinbook orders and real card payments from the preview. The cap `SUMUP_MAX_AMOUNT_CENTS` defaults to 100 (EUR 1.00) when unset. That is Rik's decision; it is noted here because this document said "payment simulated" for milestone 1.

Why "branch not found in the connected Git repository":

| Question | Tried | Result | Conclusion |
|----------|-------|--------|------------|
| Does the branch exist? | `git ls-remote` | `stream/app` exists on GitHub in rheijmen/sherlocked-afersales | Not a missing branch |
| What do the docs say about this error? | Context7 on the Vercel docs (assign a domain to a Git branch, add a domain, Git settings) | The error text is not in the docs. Not found |
| What does a branch domain need? | Vercel docs, CLI deploy page | Branch metadata on a deployment (`githubCommitRef`) "describe the deployment; they do not check out the branch or connect a Git repository". A branch domain is checked against the project's connected Git repository | The `stream/app` label on our deployments does not prove the project is connected to the repository |
| Are deployments made by a Git push? | Deployment list | Four deployments of one commit minutes apart, none for the newer head | Looks like deployments made by hand (CLI or API), not by the Git integration. An indication, not proof: the head was only minutes old |

Most likely cause, in this order; all to be checked by a person in the Vercel dashboard, nothing was changed:
1. Settings > Git shows no connected repository, or a different one than rheijmen/sherlocked-afersales. Then connect it there (docs: `vercel git connect <url>` or the Git settings page).
2. The repository is connected, but Vercel's GitHub App has no access to it. The repository is under the personal account rheijmen, the Vercel team is Sherlocked: the App must be installed on that GitHub account with access to this repository (github.com > Settings > Applications > Vercel).
3. The branch name was not accepted because of the slash. Not found in the docs; least likely.

If connecting Git is not wanted, the docs offer one other route: `vercel alias set <deployment-url> aftersalesshop.sherlocked.nl` points the hostname at one deployment. It must be repeated after every deployment, so it is a stopgap.

## 2. What protects the app once it is reachable

Today the only "login" is the host name picker. It runs in the browser; the server never checks who is calling. There is no middleware and no session. What an outsider who knows the URL can do, per route (read from the code at 26f15e3):

| Route | Demo mode | Live mode, orders off | Live mode, ORDERS_ENABLED on |
|-------|-----------|-----------------------|------------------------------|
| `GET /` and static files | See the app | See the app | See the app |
| `GET /api/config` | Placeholder names | Full names of all hosts from L1nda (about 21 people) and who works today | Same |
| `GET /api/catalogue` | Demo items | Items, prices and stock from Quinbook; each call hits Quinbook | Same |
| `GET /api/readers` | Demo readers | Reader ids, names and status of the paired Solos | Same |
| `POST /api/checkout/quote` | Demo quote | A fresh Quinbook read per call (load on Quinbook) | Same |
| `POST /api/stock-reports` | Writes a log line | Writes a log line; `hostId: "test"` is always accepted | Same |
| `GET /api/guests`, `GET /api/bookings` | Fake guests, masked | 501, no data | 501 until the booking read is built; then masked names and emails of today's guests |
| `POST /api/players/quote` | Demo price | Refused ("staat uit") | Price and amount paid of any booking by order number (`qb-<number>`) |
| `POST /api/players/commit` | Simulated | 503 | A EUR 0 change of the player count on a real booking, once the quinbook stream enables it |
| `POST /api/sales` | 503 | 503 | Put an amount on either Solo (reader ids come from `/api/readers`, host `test` or any host id from `/api/config`), up to `SUMUP_MAX_AMOUNT_CENTS`. No money moves unless someone presents a card, but it blocks the Solo (READER_BUSY) and writes sale rows. If a card is presented, a voucher is mailed to the address the outsider chose and the commission goes to the host id the outsider chose |
| `GET /api/sales/{id}`, `POST .../cancel` | 503 | 503 | Only with the sale's UUID (not guessable): status, masked email, voucher codes; cancel stops the payment |

Plainly: in demo mode an outsider sees a demo. In live mode an outsider reads staff names and stock. With orders on, an outsider can disturb the till and misattribute sales. So the gate must be on before live data, and certainly before `ORDERS_ENABLED`.

Proposal (orchestrator's go on 2026-12-09; the app stream builds it, this stream reviews and tries to break it in demo mode):

| Part | Proposal |
|------|----------|
| Enrolment code | One long random code per iPad (for example 16 characters), set by Rik as a secret env var, for example `DEVICE_CODES` = `ipad1:<code>,ipad2:<code>`. Never in the repo |
| Enrol screen | The first time the installed app opens it asks for the code. `POST /api/enrol` checks it on the server and sets a cookie: HttpOnly, Secure, SameSite=Strict, long life. The value is the device name plus a signature (HMAC with a server secret `DEVICE_GATE_SECRET`) |
| Check | One central check in front of every `/api/*` route except `/api/enrol`: no valid cookie, answer 401. The page shell may stay public (it contains no data) and shows the enrol screen on 401 |
| Revoke | Remove or change that iPad's code in the env: its cookie stops working. A lost iPad is out with one change |
| Why a cookie, not localStorage | JavaScript cannot read it, it travels with every request by itself, and a server-set cookie is not subject to Safari's script-storage rules |
| Bonus | The server now knows which iPad sent a sale: store the device name on the sale, and later bind each iPad to its Solo on the server instead of on the tablet |
| Brute force | The code is long and random; no rate limiter needed for that length. A short PIN would need one, and serverless memory is not shared, so use the long code |
| Not covered | A host choosing a colleague's name (commission). That needs a personal PIN or similar: a separate decision for Rik |
| Next.js detail | Where the central check lives in Next.js 16 (middleware / proxy file convention) must be checked in the Next.js docs at build time; not checked here |

Size: small, about half a day for the app stream including tests.

## 3. Setup runbook per iPad mini (Dutch, for Rik)

Namen van de iPads (Rik, 2026-12-09, via de orchestrator). Dezelfde naam komt in de iPad-instellingen en in `DEVICE_CODES`:

| iPad | Naam | Wanneer |
|------|------|---------|
| 1 | Aftersales Shop \| Vault Architect | Nu |
| 2 | Aftersales Shop \| Alchemist | Daarna |
| 3 | Aftersales Shop \| Brain Fog | Later |

Eerst controleren: Instellingen > Algemeen > Info > Softwareversie. Staat daar iets lager dan 16.4 en biedt Software-update niets hogers aan, stop dan: de app werkt niet op die iPad (zie sectie 8).

Dit is de handleiding per iPad. Reken op ongeveer 15 minuten per iPad. Doe iPad 1 helemaal af voordat je aan iPad 2 begint.

Nodig: de iPad, de Solo die erbij hoort, twee stickers met de naam van deze set (bijvoorbeeld "Vault Architect"; zie de namen hieronder), het webadres van de app, en straks de koppelcode van deze iPad.

A. iPad klaarzetten
1. Update de iPad: Instellingen > Algemeen > Software-update. Minimaal iPadOS 16.4 (anders start de app niet), liever 18.4 of nieuwer.
2. Geef de iPad een naam: Instellingen > Algemeen > Info > Naam. Gebruik de naam van deze iPad uit de lijst hieronder, bijvoorbeeld "Aftersales Shop | Vault Architect".
3. Verbind met de wifi van de Beurs: Instellingen > Wi-Fi. Gebruik hetzelfde netwerk als de Solo. Geen gastnetwerk met inlogpagina.
4. Zet Automatisch slot op 15 minuten of Nooit: Instellingen > Scherm en helderheid > Automatisch slot. De iPad hangt aan de lader, dus Nooit mag.
5. Zet Energiebesparingsmodus uit (Instellingen > Batterij). Die zet het automatisch slot anders vast op 2 minuten.
6. Laat de iPad altijd aan de lader.
7. Plak de sticker met de korte naam (bijvoorbeeld "Vault Architect") op de iPad.

B. App op het beginscherm zetten
8. Open Safari en ga naar `https://aftersalesshop.sherlocked.nl`.
9. Tik op de Deel-knop (vierkant met pijl omhoog) en kies "Zet op beginscherm".
10. Zie je de schakelaar "Open als webapp": laat die aan. Tik op "Voeg toe".
11. Sluit Safari. Open vanaf nu alleen het icoon "Beurs Shop" op het beginscherm.

Belangrijk: het icoon is een eigen app met eigen geheugen, los van Safari. Alles wat je hierna instelt doe je in de app van het icoon, niet in Safari. Haal je het icoon weg, dan is de instelling van deze iPad ook weg en begin je opnieuw bij stap 8.

C. App instellen (in de app van het icoon)
12. Open "Beurs Shop". Draai de iPad liggend.
13. Geen code nodig (Rik, 2026-12-10): je ziet direct het scherm "Kies eerst een pinapparaat". Zie je toch "Geen toegang vanaf hier", dan staat het adres van dit netwerk niet op de IP-lijst (sectie 9); het scherm toont welk adres je moet laten toevoegen. Dat gebeurt in Sherlocked OS, Beurs Settings: het adres toevoegen en "Aftersales Shop" aanvinken. Alleen als er nog met koppelcodes wordt gewerkt zie je "Connect this iPad | Koppel deze iPad" met één veld "Code". Typ de koppelcode van deze iPad en tik op "Koppelen". Elke iPad heeft een eigen code; bewaar hem niet op de iPad. Let op hoofdletters: de code moet exact kloppen. Bij "Onjuiste code" even wachten en opnieuw proberen; bij "Even wachten" een paar seconden wachten.
14. Je ziet "Kies eerst een pinapparaat" met de Solo's. Kies de Solo die bij deze iPad hoort.
15. Kies daarna een naam om in te loggen. Voor de test: letter A, "Test Account".
16. Wisselen kan later via "Solo: <naam>" links onder je naam. De naam op het scherm is dezelfde als op de sticker van de Solo. Staat erbij dat de Solo al in gebruik is door de andere iPad, kies dan de andere Solo.
17. Controleer: links staat nu "Solo: <naam>".

D. Testverkoop

Stand 2026-12-10 (Rik): `ORDERS_ENABLED` staat op false, `SUMUP_READER_ID` is verwijderd en `SUMUP_MAX_AMOUNT_CENTS` is 100 (maximaal EUR 1,00 per betaling). De preview draait dus in simulatie: er gaat niets naar de Solo en er komt geen bestelling in Quinbook.

Nu, in simulatie (dit is de test voor mijlpaal 1):
- Log in als "Test Account" (letter A). Kies een voucher, loop de uitleg door, tik op Payment, kies een gast en tik op "Afrekenen".
- Je ziet "Laat de gast pinnen" met de regel "Simulatie: betalen staat uit".
- Tik op "Simuleer: betaald". Je ziet een vouchercode. Tik op "Klaar, uitloggen".
- Doe daarna stap 27.

Later, als bestellen bewust wordt aangezet (`ORDERS_ENABLED` op true): dan is elke verkoop een echte Quinbook-bestelling en een echte pinbetaling. Volg dan stap 18 tot en met 27.

Regel zodra bestellen aan staat: op de preview mag alleen het artikel TEST-VOUCHER (EUR 1,00) verkocht worden, ingelogd als Test Account. Geen ander artikel, geen echte gast, geen e-mailadres van een gast.

18. Log in als "Test Account" (letter A). Alleen dit account ziet de categorie Test.
19. Tik links op Test en kies TEST-VOUCHER. Controleer dat er EUR 1,00 staat. Staat er een ander bedrag: stop en meld het (SumUp weigert bedragen onder EUR 1,00).
20. Loop de uitleg door en tik op "Akkoord". Tik linksonder op Payment en controleer: 1 artikel, totaal EUR 1,00.
21. Tik op "Gast kiezen" en kies "Ander e-mailadres". Vul je eigen e-mailadres in. De voucher wordt daarheen gemaild.
22. Tik op "Afrekenen". Kijk op de Solo van deze iPad: daar moet EUR 1,00 verschijnen. Verschijnt het op een andere Solo of nergens: tik op "Annuleer" en meld het.
23. Betaal met je eigen pas op de Solo.
24. De iPad springt vanzelf door en toont de vouchercode. Tik op "Klaar, uitloggen".
25. Noteer drie dingen en stuur ze naar de orchestrator: het Quinbook-bestelnummer (staat in de vouchermail en in Quinbook bij bestellingen), de SumUp-transactiecode (op de bon of in SumUp, begint met T), en de tijd.
26. Terugboeken doe je niet zelf in de app. De quinbook- en sumup-stream boeken de bestelling en de EUR 1,00 terug op basis van die nummers.
27. Sluit de app helemaal af (veeg omhoog, veeg de app weg) en open hem opnieuw. Log in en controleer dat er nog steeds "Solo: <naam>" staat.

Gaat er iets mis: bij "Betaling mislukt" is er niets afgeschreven. Bij een melding dat je de Solo moet controleren: niet opnieuw proberen, eerst melden.

`SUMUP_READER_ID` is verwijderd (Rik, 2026-12-10) en moet leeg blijven: elke iPad gebruikt zijn eigen keuze uit stap 16, of de vaste koppeling in `DEVICE_READERS`.

E. Hosts in de app houden (Begeleide toegang)
28. Instellingen > Toegankelijkheid > Begeleide toegang: zet aan.
29. Tik op Toegangscode-instellingen > Stel toegangscode in. Kies een code die alleen jij en de managers kennen.
30. Zet in hetzelfde scherm "Automatisch slot scherm" op de langste keuze.
31. Open "Beurs Shop". Druk drie keer snel op de bovenste knop. Tik op "Start".
32. Stoppen: drie keer op de bovenste knop, toegangscode, "Stop".

F. Dagelijks en bij problemen
33. Begin van de dag: open de app en kijk of links "Solo: <naam>" staat en of de Solo aan staat.
34. Nieuwe versie van de app: die komt er pas als de orchestrator hem naar de iPad-omgeving heeft gezet; vraag daar dus om. Daarna: stop Begeleide toegang, veeg de app weg, open hem opnieuw. Daarna Begeleide toegang weer starten. Het icoon hoef je niet opnieuw te maken.
35. iPad opnieuw opgestart: Begeleide toegang kan dan uit staan. Start hem opnieuw (stap 31).
36. Verandert het webadres van de app ooit: doe stap 8 tot en met 27 opnieuw.

What the runbook rests on:

| Claim | Status | Source |
|-------|--------|--------|
| A Home Screen web app has its own storage, separate from Safari. Adding it copies Safari's cookies but "no other kind of local storage is copied" (iOS/iPadOS 17.2+) | Verified (excerpt) | webkit.org/blog/14787/webkit-features-in-safari-17-2, bugs.webkit.org 181849 |
| So the reader choice (localStorage key `aftersales:reader:v1`) must be made inside the installed app | Follows from the code and the claim above | `src/components/HostApp.tsx:86` |
| Safari's 7-day cap on script-written storage does not apply to Home Screen web apps | Verified (excerpt) | webkit.org/blog/10218/full-third-party-cookie-blocking-and-more |
| iPadOS can still evict storage under pressure; `navigator.storage.persist()` exists in Safari 17+, granted by heuristics such as being a Home Screen web app | Partly (excerpt); DEVICE | webkit.org/blog/14403/updates-to-storage-policy |
| Share > Add to Home Screen; on iPadOS 26 an "Open as Web App" switch, on by default | Partly: the switch name comes from secondary sources. Dutch labels in the runbook are my translation; DEVICE | support.apple.com/guide/ipad (Bookmark a website), webkit.org WWDC25 post |
| Home Screen web apps keep working in the EU | Verified for iOS (excerpt); iPadOS not stated separately; DEVICE | developer.apple.com/support/dma-and-apps-in-the-eu |
| Guided Access: Settings > Accessibility > Guided Access; passcode; start with triple-click of the top button; "Display Auto-Lock" sets the lock time during a session | Verified (excerpt) | support.apple.com/guide/ipad/ipada16d1374, support.apple.com/en-us/ht202612 |
| Guided Access works with a Home Screen web app; "Never" is offered under Display Auto-Lock; it survives a restart or an empty battery | Not found in Apple docs; community reports conflict; DEVICE | - |
| Auto-Lock: Settings > Display & Brightness > Auto-Lock; Low Power Mode fixes it at 2 minutes | Partly (community); exact value list DEVICE | discussions.apple.com 255969612 |
| Rename: Settings > General > About > Name | Verified (excerpt) | support.apple.com/guide/ipad/ipad79520415 |
| The manifest's `orientation: "landscape"` is not honoured by Safari on iPadOS | Verified via MDN compat data (secondary) | caniuse.com/mdn-manifests_webapp_orientation |
| A service worker checks for an update on navigation; a resumed app does not navigate, so it can stay on an old version until relaunched | General rule verified (web.dev, MDN); iOS behaviour DEVICE | web.dev/articles/service-worker-lifecycle |
| A changed manifest (name, icon) is not picked up after install; remove and re-add the icon | Secondary only; DEVICE | bugs.webkit.org 183937 |
| Screen Wake Lock works in Home Screen web apps only from iPadOS 18.4 | Verified (excerpt). The app does not use it today | webkit.org/blog/16574/webkit-features-in-safari-18-4, bugs.webkit.org 254545 |
| Camera in Home Screen web apps works since 13.4; the permission is asked again per launch | Partly (bug comments); only matters if `QR_SCAN_ENABLED` goes on; DEVICE | bugs.webkit.org 185448, 215884 |
| iPad mini viewport 744 x 1133 points | Secondary source; the installed app may differ slightly because of the status bar; DEVICE | useyourloaf.com/blog/ipad-2021-screen-sizes |

Alternative to Guided Access: Single App Mode. It needs a supervised iPad (Apple Configurator on a Mac, which wipes the iPad, or an MDM). Whether it can lock to a Home Screen web app is not in Apple's docs, and community reports say it is unreliable. Not recommended for two iPads; Guided Access first.

Only a real iPad mini can confirm (please note the iPadOS version):
1. The app opens full screen from the icon, without Safari bars.
2. The top of the app is not hidden under the status bar (clock, battery). The app uses `statusBarStyle: "black-translucent"` and has no safe-area padding.
3. The reader choice survives closing the app, a restart of the iPad and a day of not being used.
4. Guided Access starts on the web app, and the screen stays on with the chosen Display Auto-Lock.
5. What happens to Guided Access after a restart.
6. The app picks up a new deployment after swiping it away and reopening.
7. Rotation: the app follows the iPad; lock rotation in Control Centre if wanted.
8. The exact Dutch menu names in the runbook.

## 4. The Solo side

What the Solo needs to stay usable in API mode:

| Need | Detail | Source |
|------|--------|--------|
| Logged out of the SumUp POS, paired through Connections > API > Connect | A paired Solo cannot serve the POS app at the same time | sumup.md S1b, physical test 2026-12-08 |
| Network | Wi-Fi or mobile data. "when both mobile data and Wi-Fi are available, the Solo reader will always use Wi-Fi". Use the Beurs Wi-Fi. It needs internet, not the same network as the iPad: the iPad talks to our server, our server to SumUp, SumUp to the Solo | developer.sumup.com/terminal-payments/cloud-api |
| Power | "We strongly recommend keeping the Solo terminal plugged in when using the Cloud API." Keep it on its charging base | Same page |
| Firmware | 3.3.44.0 or higher for menu lock; ours had 3.3.44.1. Reader status needs 3.3.39.0+ | sumup.md; developer.sumup.com/api/readers/get-status |
| Menu lock | A 4-digit passcode on the Solo menu, so nobody logs it in, disconnects the API or changes Wi-Fi. Not set yet (the first enable needs the passcode in the same call). Who keeps the passcode is open | sumup.md, live test 2026-12-08 |
| Staying paired | A reader stays paired until it is deleted by API or disconnected on the device | sumup.md unpairing procedure |
| Sleep behaviour on battery, and whether a sleeping Solo wakes for a checkout | Not found in the docs. Real-device check; another reason to keep it on power | - |

Paired now (read-only `GET /v0.1/merchants/{code}/readers`, HTTP 200, 2026-12-09): one reader, "TEST-beurs-solo", status paired, model solo, id ends ADGF. The second Solo is not paired yet (sumup stream).

How a host sees which Solo belongs to which iPad:
- Same name in three places: the sticker on the iPad, the sticker on the Solo, and the reader's name in SumUp, which is what the app shows ("Solo: Vault Architect").
- The current name "TEST-beurs-solo" is a test name. Rename the readers to the short tablet names ("Vault Architect", "Alchemist", "Brain Fog") before go-live. Whether a reader can be renamed by API without re-pairing: for the sumup stream to confirm; not checked here.
- The rail shows the chosen Solo on every screen, in red "Geen pinapparaat" when none is chosen.

What happens in the app:

| Situation | Behaviour today | Source |
|-----------|-----------------|--------|
| No Solo chosen on this iPad | A sale with something to pay stops with the dialog "Kies eerst een pinapparaat". The server also refuses (`reader_required`) | `HostApp.tsx:325`, `service.ts:101` |
| The chosen Solo is no longer paired | The server refuses the sale (`unknown_reader`). The host sees the general message "Afrekenen lukt niet. Probeer opnieuw.", not the reason | `service.ts:103`, `HostApp.tsx:383` |
| Solo offline (no Wi-Fi, off) | SumUp answers 422 `READER_OFFLINE`. The attempt stays queued and is re-sent on each poll; after about 75 s the sale fails. Nothing is charged. The host sees the failed-payment screen | sumup.md phase 1, section 2 |
| Solo busy (a checkout in the last 60 s) | 422 `READER_BUSY`; queued and re-sent, same as above | sumup.md |
| No result arrives (connection lost during payment) | After 180 s: terminate, one last lookup, then status unknown ("check the Solo"). Never booked or retried automatically | sumup.md phase 1, section 1 |
| Wrong Solo chosen (iPad 1 points at Solo 2) | The amount appears on the other desk's Solo. The guest here sees nothing. The host taps "Annuleer"; the cancel goes to the Solo that got the amount, because the reader id is stored with the attempt. Risk: if desk 2 is paying at that moment the request gets READER_BUSY and waits; a guest at desk 2 could in theory pay the wrong amount if it lands between two sales | `sumup.ts` attempt id, sumup.md per-tablet reader |
| Both iPads choose the same Solo | Nothing warns. Same risk as above | `ReaderModal` |
| The Home Screen icon is removed, or the web address changes | The choice is gone; the app asks again at the next sale | Section 3 |

Proposed small improvements for the app stream (not built):
1. In the reader picker, show ONLINE or OFFLINE and the battery level per Solo (`GET .../readers/{id}/status` exists and is read-only).
2. Say why a sale was refused when the reader is unknown or offline ("Pinapparaat is niet bereikbaar"), instead of the general message.
3. With the device gate of section 2: bind iPad to Solo on the server, so two iPads cannot share one Solo by mistake and the choice survives a reinstall.

## 5. iPad mini viewport check

Method: production build of stream/tablets, `DATA_MODE=demo`, payments simulated, Playwright with Chromium at 1133x744 (landscape) and 744x1133 (portrait), touch on, device scale factor 2. The room name "Brain Fog" was replaced by "Sherlock's Brain Fog" in the page scripts and API answers during the test (no source change). 23 steps per orientation: login, letter, vouchers, room prices, reader picker (none, chosen, show, change), players (rooms, booking, player count), clothing, shop, voucher terms, cart, guest picker, pay, done. Per step: horizontal scroll, elements off screen, clipped text, modal outside the screen, tap targets under 44x44, console errors.

Limit: Chromium is not Safari. Fonts, the status bar and the keyboard behave differently on the iPad. This check finds layout and size problems, not Safari-specific ones.

| Check | Result | Evidence |
|-------|--------|----------|
| Horizontal scroll, off-screen elements, clipped text, modals outside the screen | None, in both orientations, all 23 steps | Script output |
| Console and page errors | None | Script output |
| Long room name "Sherlock's Brain Fog" | Wraps onto two lines in the room tiles; fits in the voucher terms text and the guest list. Nothing clipped | `tablets-screens/portrait-10-players-rooms.png`, `landscape-10-players-rooms.png` |
| Portrait | The two-column layout (rail left) holds at 744 wide: voucher tiles 2 per row, product tiles scroll inside the main area. The single-column layout only starts under 700 px | `tablets-screens/portrait-13-clothing.png`, `portrait-17-cart.png` |
| Reader picker | Buttons 60 px high, centred, current reader marked in gold | `tablets-screens/landscape-08-reader-change.png`, `portrait-06-reader-chosen.png` |
| Pay screen | Fits; states clearly that payment is simulated | `tablets-screens/landscape-22-pay.png` |

Defects:

| # | Defect | Size measured | Action |
|---|--------|---------------|--------|
| 1 | Rail button "Solo: <name>" / "Geen pinapparaat" too small to tap | 98x17 px | Fixed: 44 px high, 13 px text |
| 2 | Rail button "Uitloggen" | 94x36 px | Fixed: 44 px high |
| 3 | "Annuleren" link in the reader picker and other dialogs | 76x23 px | Fixed: 44 px high |
| 4 | Info button "i" next to the Vouchers title | 30x30 px | Fixed: same look, tap area enlarged by 8 px on each side (not visible to the measuring script) |
| 5 | "Refresh / Vernieuwen" link on the login screen | 126x19 px | Open. Rarely used; for the app stream |
| 6 | "ander e-mailadres" link under the guest list | 109x19 px | Open. Used in a sale; for the app stream to make it a button |
| 7 | Room prices table: the "Weekend" header touches the right edge of the table | Visual | Open, cosmetic. `tablets-screens/landscape-04-roomprices.png` |
| 8 | The manifest asks for landscape, but iPadOS ignores it | - | No action needed: portrait works |
| 9 | No safe-area padding with a translucent status bar: the top of the rail may sit under the clock in the installed app | Not measurable here | DEVICE check 2 in section 3 |
| 10 | No update check when the app is resumed; no wake lock | - | Open, for the app stream: check for a new version when the app becomes visible |

The fix is one CSS block at the end of `src/app/globals.css` (5 lines). After it: the same 46 steps, no new findings. Tests 102/102, `tsc` clean.

## 6. Open vragen voor Rik

Kort, op volgorde van wat mijlpaal 1 (iPad mini 1 draait de app, gekoppeld aan de Solo) tegenhoudt.

Blokkeert mijlpaal 1:
1. Beantwoord: het webadres is `aftersalesshop.sherlocked.nl` (jouw keuze, 2026-12-09).
2. Beantwoord: het adres werkt sinds 2026-12-10; het DNS-record staat bij one.com. Oorspronkelijke vraag: wie beheert de DNS van sherlocked.nl en kan daar een record aanmaken? Zonder dat record werkt het adres niet. Welk record precies: zie "Attaching the hostname" in sectie 1. Dit hoeft pas als de toegangscontrole aan staat.
3. Akkoord dat mijlpaal 1 op een preview draait met gesimuleerd betalen, en dat productie pas later komt met jouw expliciete OK?
4. BLOKKEERT: de eerste iPad mini meldt software 10.1 (14B72). De app heeft minimaal iPadOS 16.4 nodig, en dat haalt alleen een iPad mini 5 of nieuwer. Beantwoord: het is een A1550, een iPad mini 4. Die komt tot iPadOS 15.8. Er ligt een proefversie van de app klaar die daarop zou kunnen werken; dat kan alleen op de iPad zelf worden getest (checklist in sectie 8). Advies blijft: voor de definitieve set een iPad mini 5 of nieuwer.
5. Kun je de acht controles uit sectie 3 op iPad mini 1 doen zodra het adres werkt? Die kan ik van hieruit niet bevestigen.

Nodig voor de inrichting aan de balie:
6. Beantwoord: de iPads heten "Aftersales Shop | Vault Architect", "Aftersales Shop | Alchemist" en later "Aftersales Shop | Brain Fog". Nieuw: er zijn twee Solo's en straks drie iPads. Krijgt de derde iPad een eigen Solo (aanrader), of deelt hij er een? Zie sectie 8.
7. Wie kent de code van Begeleide toegang, en wie bewaart de code van het Solo-menuslot?

Kan later:
8. Heeft de wifi van de Beurs een vast publiek IP-adres? Dan kan de app daar extra op controleren.
9. Moet een host een eigen pincode krijgen, of is je naam kiezen genoeg? Nu kan een host onder de naam van een collega verkopen (commissie).
10. Zit het Vercel-team op Hobby of Pro? Alleen ter info; het advies heeft Pro niet nodig.

In Vercel zet jij zelf (geheim, nooit in de repo of in een chat):
- `DEVICE_CODES`: per iPad een naam en een code, in de vorm `Aftersales Shop | Vault Architect:<code>,Aftersales Shop | Alchemist:<code>`. Elke code minimaal 16 tekens, willekeurig. Gebruik alleen hoofdletters en cijfers, geen komma of dubbele punt (het toetsenbord van de iPad typt hoofdletters en de code moet exact kloppen).
- `DEVICE_GATE_SECRET`: minimaal 32 willekeurige tekens. Hoef je nooit te typen of te onthouden.
- De naam vóór de dubbele punt ("Aftersales Shop | Vault Architect") is de naam die op de verkoop komt te staan; houd hem gelijk aan de sticker.
- Een iPad kwijt of weg: verander de code van die iPad in `DEVICE_CODES`; hij is dan direct afgesloten.

Besloten door de orchestrator (2026-12-09): de toegangscontrole per iPad is gebouwd door de app-stream (e59c69f) en door deze stream getest (sectie 7). Het webadres gaat niet naar live data voordat die controle aan staat.

## 7. Review of the device gate (stream/app e59c69f), 2026-12-09

Asked by the orchestrator: review and try to break the gate, demo/stub mode only. Method: read `src/proxy.ts`, `src/lib/device-gate.ts`, `src/app/api/enrol`, `src/app/api/device*`, `src/lib/device-binding.ts`; production build of stream/app at e59c69f run locally with `DATA_MODE=demo`, `DEVICE_GATE=on`, two made-up test codes and a made-up test secret; attacked with curl. `ORDERS_ENABLED` off, no SumUp, Quinbook or L1nda call. Nothing in the gate was changed. Build: "Proxy (Middleware)" present; tests 109/109.

What held:

| Attack | Tried | Result | Conclusion |
|--------|-------|--------|------------|
| Every route without a cookie | 15 routes, plus `/api`, an unknown route, OPTIONS, HEAD, PUT | 401 on all. `GET /api/enrol` 405 | Holds |
| Path tricks | `/api//config`, `/api\config`, trailing slash, `%63onfig`, `/api/enrol/../config`, `%2f..%2f`, `;/../`, `/api/enrol/config`, `%00`, `.json`, `/_next/data/...` | 401, or 308 to `/api/config` which is then 401. `/API/config` 404 | Holds; the open path matches only exactly `/api/enrol` |
| Header tricks | `x-middleware-subrequest` (three spellings), spoofed `x-aftersales-device` and `-reader`, `x-forwarded-host`, `x-rewrite-url`, `x-original-url`, `x-invoke-path`, `x-matched-path`, RSC headers | 401 on all | Holds. With a valid cookie for Beurs 1, a spoofed `x-aftersales-device: Beurs 2` is dropped: `/api/device` answers Beurs 1 |
| Forged and tampered cookies | Garbage, empty parts, a self-made payload with no, short or wrong signature, a JWT-style "alg none" value, 6000 characters, a real cookie with the device name changed, signature with one character added or removed, padded body | 401 on all | Holds |
| Leaks before enrolment | `/`, `/print`, `/manifest.webmanifest`, `/sw.js` and all of `.next/static` searched for host names, reader ids, the merchant code, guest emails, the test codes and secret, env variable names | Nothing found | Holds. The page shell is public but empty of data |
| Cookie attributes | `Set-Cookie` after a correct code | `Path=/; Max-Age=34560000; HttpOnly; SameSite=strict`. No `Secure` on plain http localhost, by design | To confirm on https: one look at the header on the preview |

Defects and weak points (for the app stream; none fixed here):

| # | Severity | Finding | Evidence | Suggested fix |
|---|----------|---------|----------|---------------|
| G1 | High before any SumUp key or `ORDERS_ENABLED` is set on a deployment | The gate is on by default only when `DATA_MODE=live`. A deployment in demo mode has no gate, but `/api/readers` talks to the real SumUp account as soon as `SUMUP_API_KEY` or `SUMUP_MERCHANT_CODE` is set, and `/api/sales` uses the real SumUp provider when `ORDERS_ENABLED` is on, whatever the data mode | `gateConfig` in `device-gate.ts:34`; `usesSumUp()` in `readers.ts`; `runtime.ts` wires `sumupProvider` unconditionally. Read from the code, not run | Default the gate to on, and require `DEVICE_GATE=off` to open it (local dev, demo). At least: on whenever `VERCEL` is set or any of the SumUp, L1nda, Quinbook or orders variables is present |
| G2 | Medium (setup) | The code field has `autoCapitalize="characters"`, so the iPad types capitals, but the comparison is case-sensitive: a code with lower-case letters is refused | `{"code":"testcode-ipad1-0000001"}` gives 401 for the code `TESTCODE-ipad1-0000001`; `HostApp.tsx` EnrolScreen | Compare case-insensitively, or document "capitals and digits only" and reject other codes at start-up |
| G3 | Low on Vercel, real elsewhere | The backoff key is the first entry of `x-forwarded-for`. Locally it is fully spoofable: 10 wrong codes with 10 different header values, no 429. On Vercel the header is overwritten ("we currently overwrite the X-Forwarded-For header and do not forward external IPs"), so it holds there | Local run; vercel.com/docs/headers/request-headers | Use `x-vercel-forwarded-for` or `ipAddress()` from `@vercel/functions` when present; keep the long code as the real protection (16 random characters cannot be guessed at any rate that matters) |
| G4 | Low | The backoff can lock out a real iPad: the Beurs shares one public IP, so wrong codes from anyone on that Wi-Fi (or one typo) block a correct code from the same address for up to 5 minutes. Requests without the header share the key "unknown" | Wrong code, then the correct code from the same key: 429 | Check the code first and let a correct code through even during backoff; a correct code is proof enough |
| G5 | Low | The failures map never shrinks: one entry per client key | `enrol/route.ts:11` | Drop expired entries, or cap the size |
| G6 | Low | `String(code)` accepts an array: `{"code":["<right code>"]}` enrols | 200 | Require `typeof code === "string"` |
| G7 | Medium (expectation) | "Force" lets the second iPad take a Solo, but the first iPad stays bound to it: both then send payments to the same Solo, and only the picker shows "in use". The registry is in memory per server instance, so on Vercel the warning can be missing altogether | Beurs 2 forced demo-solo-1; `/api/device` for Beurs 1 still says demo-solo-1 | For two fixed sets, set `DEVICE_READERS` (fixed binding): then the picker cannot go wrong and no registry is needed. Recommend this for go-live |
| G8 | Low | Cookies are not rotated or revocable one by one: the cookie from before a reader was chosen stays valid next to the new one, and a copied cookie works from any device until the code in `DEVICE_CODES` changes | Old cookie: 200, reader null | Accepted for this size; document that changing the iPad's code is the revoke button |
| G9 | Low | A revoked or lost iPad still holds the last host list and catalogue in its own storage (`aftersales:config:v1`, `aftersales:catalogue:v1`). The enrol screen hides them, but the data is on the device | Code read | Clear those keys when the API answers 401 |
| G10 | Info | With the gate on but codes or secret missing, every route answers 503 `device_gate_misconfigured`: this tells an outsider the gate is not set up | Code read | Fine as is |

Not tested, and why: a sale with the reader taken from the cookie (`ORDERS_ENABLED` must stay off); the gate on the real hostname behind Vercel (not deployed); the cookie inside the Home Screen app (needs the iPad).

Verdict: the gate itself holds against everything tried. G1 must be fixed or consciously handled before SumUp variables go onto any deployment that is reachable without SSO; G2 before Rik makes the codes; G7 is best closed with `DEVICE_READERS`.

## 8. Old iPad mini (software 10.1) and tablet names, 2026-12-09

Reported by Rik through the orchestrator: the first iPad mini shows software "10.1 (14B72)", that is iOS 10.1. The model number (Axxxx on the back) is not known yet.

### Which iPad mini can run the app

The app is Next.js 16.5.1 with React 19. Next.js 16 supports "Chrome 111+, Edge 111+, Firefox 111+, Safari 16.4+" (Next.js docs, supported browsers and the version 16 upgrade guide). Safari on an iPad comes with the system, so Safari 16.4 means iPadOS 16.4.

| Model | Model numbers (from memory, check against the back of the iPad) | Highest software | Source | Can run the app |
|-------|------|------|--------|-----------------|
| iPad mini 1 | A1432, A1454, A1455 | iOS 9.3.x. Cannot run iOS 10, so the reported iPad is not a mini 1 | Not verified in this session | No |
| iPad mini 2 | A1489, A1490, A1491 | iOS 12.5.7 (January 2023) | support.apple.com/103015 lists mini 2 and mini 3 for 12.5.7 (search excerpt); whether a later 12.5.x exists was not confirmed | No |
| iPad mini 3 | A1599, A1600 | iOS 12.5.7 | Same | No |
| iPad mini 4 | A1538, A1550 | iPadOS 15.8.x (sources differ on the last digit: 15.8.4 or 15.8.6) | everymac.com maximum-iPadOS list, Apple Community document (secondary) | Not as built. Possibly with option B below |
| iPad mini 5 (2019) | A2133, A2124, A2126, A2125 | iPadOS 26.x | "iPad mini (5th generation and later)" in the iPadOS 17 and iPadOS 26 lists (9to5mac, macrumors; Apple's user guide has the section, text not readable from here). One source says the mini 5 gets nothing after 26 | Yes |
| iPad mini 6 (2021) | A2567, A2568, A2569 | Current | Same | Yes |
| iPad mini (A17 Pro, 2024) | A2993, A2995, A2996 | Current | Same | Yes |

An iPad on 10.1 is a mini 2, 3 or 4 that was never updated. First step for Rik: Settings > General > Software Update, and read the model number. The update itself may need several steps and a lot of free space; DEVICE.

### What breaks on older Safari (checked in the build)

| Check | Tried | Result | Conclusion |
|-------|-------|--------|------------|
| JS syntax in the built client files | Searched `.next/static/chunks` of the normal build | One class static block (`static{...}`, Safari 16.4+), inside Next.js's own router code, not ours. 122 optional chains and 96 nullish operators (Safari 13.4+) | On Safari below 16.4 that file does not parse: the page stays blank. This is the hard stop today |
| Same, with a lower target | Temporary build with `"browserslist": ["safari 15", "ios_saf 15"]` in package.json, then reverted (nothing committed) | Static blocks: 0. No lookbehind regex. Build succeeds | The syntax stop goes away with one line of configuration |
| JS functions our code and the framework call | Searched the chunks | `crypto.randomUUID`, `Object.hasOwn`, `.at()` (all Safari 15.4+), `Promise.allSettled`, `replaceAll`, `matchAll`, `BigInt`, `globalThis`, `queueMicrotask`, WebAssembly (QR scan only) | Present on iPadOS 15.8. Missing on iOS 12 |
| CSS in `globals.css` | Counted features | Flex/grid `gap` 39 times (flex gap: Safari 14.1+), `aspect-ratio` (15+), `clamp()` 8 times (13.4+), `inset` (14.1+), `env()` safe areas (11.2+), CSS variables, grid. No `:has()`, no `dvh`, no nesting, no container queries | Fine on 15.8. On iOS 12 the layout falls apart (no flex gap) and cannot be polyfilled; it would need a CSS rewrite |
| Service worker | Docs | Safari 11.1+ (iOS 11.3). On iOS 10 there is none; the app registers it only when present | Not the blocker |
| Device cookie | Code | HttpOnly, Secure, SameSite=Strict (SameSite from iOS 12; older Safari ignores the attribute) | Not the blocker |
| iOS 10.1 as it is now | Known platform facts, not tested | No `fetch`, no async functions, no CSS grid (all arrived in 10.3), no service worker | Nothing works. The iPad must be updated or replaced whatever we choose |
| React 19 on Safari 15 | Not found: React states no minimum browser version | Unknown | DEVICE or a rented Safari 15 (BrowserStack) |

This session has no Safari 15 engine: Playwright ships only current WebKit. Everything about option B below is "builds and reads right", not "runs".

### Would a kiosk browser app help?

No. On iPadOS every browser and every in-app web view must use the system's WebKit (App Review Guideline 2.5.6: "Apps that browse the web must use the appropriate WebKit framework and WebKit JavaScript"). Other engines are allowed only in the EU and only from iPadOS 18 (developer.apple.com/support/alternative-browser-engines), which these old iPads cannot run; no such browser was found to exist in practice either. A kiosk app on a mini 2, 3 or 4 has the same old engine as Safari. A kiosk app is still worth a look later for locking the iPad to the app, on iPads that can run it; that is a different question.

### Options

| Option | What | Reaches | Effort | Risk |
|--------|------|---------|--------|------|
| A. Newer iPads | iPad mini 5 or newer (mini 6 or A17 Pro preferred: longer support). Refurbished is fine | Everything in this document as written | No development. Purchase by Rik; 15 minutes setup each | None technical. Costs money |
| B. Lower the build target to Safari 15 | One `browserslist` line in package.json, plus a test on a real mini 4 | iPad mini 4 on iPadOS 15.8 only. Not mini 2 or 3 | About half a day to change and test, if it just works. Unknown if React 19 or Next.js 16 use something else at run time | Outside what Next.js supports: any framework update can break it without warning, and we cannot test it here. No Wake Lock in the installed app (needs 18.4); Home Screen web app behaviour on 15 is older (cookies are not copied from Safari, which does not matter since enrolment happens inside the app). iPadOS 15 no longer gets regular security updates |
| C. Make it work on iOS 12 (mini 2 or 3) | Lower target, polyfills, rewrite the CSS without flex gap, replace framework parts | iPad mini 2 and 3 | Days to weeks, open-ended | High. Effectively a second app on an engine from 2018. Not recommended |
| D. Use other tablets Sherlocked already has | Any tablet with a current browser: an Android tablet with Chrome 111+, or a newer iPad | Same as A | Setup differs per device (the runbook is for iPad); the app itself is not iPad-specific | The viewport check was done for the mini size only |

Recommendation: A. Use iPad mini 5 or newer for all three tablets. If the first iPad turns out to be a mini 4 and Rik wants to try it before buying, B is a cheap experiment for that one device, clearly marked as unsupported, and never for the go-live set. If it is a mini 2 or 3, it cannot be used.

### Model confirmed: A1550, and the Safari 15 experiment (2026-12-09)

| Question | Tried | Result | Source | Conclusion |
|----------|-------|--------|--------|------------|
| Which model is A1550? | Search of Apple's "Identify your iPad model" | iPad mini 4 Wi-Fi + Cellular (A1538 is Wi-Fi only) | support.apple.com/HT201471 (archived copy, excerpt), everymac, iFixit | Confirmed |
| Highest software | Search of Apple's security notes | iPadOS 15.8.8; the note lists "iPad mini (4th generation)". 15.8.7 fixed WebKit flaws. So it still gets occasional security fixes, but no iPadOS 16 | support.apple.com/127114, /126632 (excerpts) | Safari level stays at 15.6. Below Next.js 16's minimum (16.4) |

Experiment, local branch `stream/tablets-safari15`, cut from stream/app at 6805047, one commit (5d8ac45): a `browserslist` key in package.json with `chrome 111, edge 111, firefox 111, safari 15, ios_saf 15`. No other change was needed. The branch is not pushed: this session may only push to `stream/tablets`; pushing a new branch needs Rik's OK. The whole change is the five-line `browserslist` key, so anyone can recreate it.

| Check on that build | Result |
|---------------------|--------|
| Build, tests, types | Build OK with the proxy; 116/116 tests; `tsc` clean |
| Syntax above Safari 15 in `.next/static/chunks` | Class static blocks: 0 (was 1). Lookbehind regex: 0. A full parser check was not possible (no parser installed); checked by search |
| Functions newer than Safari 15.6 | `startViewTransition`, the Navigation API and `OffscreenCanvas` occur, each behind a feature check (`void 0===window.navigation`, `try ... instanceof OffscreenCanvas`, React's own check). `URL.canParse` occurs once; its guard could not be read. Everything else found is 15.4 or older (`randomUUID`, `Object.hasOwn`, `.at()`, `??=`, error cause, `inert`) |
| CSS | `gap` 39, `clamp()` 8, `inset` 12, `env()` 7, `aspect-ratio` 1, `:is()` 1, `:focus-visible` 2: all in Safari 15. Nothing newer |
| Service worker `public/sw.js` | Plain async/await, Cache API, `skipWaiting`, `clients.claim`: all fine on 15. It is not compiled, so the target does not touch it |
| Device cookie | HttpOnly, Secure, SameSite=Strict, Max-Age 400 days: supported. Whether Safari 15 keeps a 400-day cookie in a Home Screen app: DEVICE |
| Walkthrough in Chromium, 1133x744 and 744x1133, 23 steps each | No errors, same result as the normal build. This shows the lower target broke nothing in a modern browser. It says nothing about Safari 15 |
| WebKit in Playwright | Not installed in this session (Chromium only), and it would be current WebKit anyway, not Safari 15 |

Update 2026-12-10: the same change is already on `stream/app` as commit c606cff (app stream). Compared: `package.json` in c606cff and in 5d8ac45 is identical, and so is the diff of each commit. Rik OK'd pushing the experiment branch, so `stream/tablets-safari15` is on GitHub at a8c8faa, but it adds nothing over `stream/app` and is redundant: Rik tests on the preview of `stream/app`. The branch can be deleted; no PR was opened for it.

Only the real iPad mini 4 can confirm:
1. The page renders at all after the update to 15.8.x (React 19 and Next.js 16 at run time on Safari 15.6).
2. Login, product tiles and the pay screen look right (fonts, tile grid, rail).
3. The enrol screen accepts the code and the iPad stays enrolled after closing the app and after a restart.
4. Add to Home Screen opens full screen; the reader choice survives a relaunch.
5. The app picks up a new version after swiping it away.
6. The top of the app is not under the status bar.
7. Speed: the mini 4 has an A8 chip from 2014; check that tapping feels acceptable.
8. Guided Access with the web app.
Not available on this iPad whatever we do: Wake Lock (so the screen stays on only through Auto-Lock or Guided Access), and any iPadOS feature newer than 15.

Checklist voor Rik (iPad mini 4, A1550):
1. Zet de iPad aan de lader en op wifi.
2. Instellingen > Algemeen > Software-update. Installeer wat er wordt aangeboden en herhaal dit tot er niets meer komt. Vanaf 10.1 kan dat in twee of drie stappen gaan en ruim een uur duren.
3. Controleer: Instellingen > Algemeen > Info > Softwareversie. Daar moet 15.8 of hoger staan (15.8.8 is de nieuwste die ik heb gevonden).
4. Open Safari en ga naar `https://aftersalesshop.sherlocked.nl`.
5. Kijk: zie je het Sherlocked-logo en het koppelscherm of het inlogscherm? Dan werkt de basis. Blijft het scherm leeg of zwart: stop, maak een foto en stuur die door. Dan werkt deze iPad niet.
6. Typ de koppelcode als erom wordt gevraagd en tik op "Koppelen".
7. Log in als "Test Account" (letter A).
8. Tik door de schermen (Vouchers, Clothing, Shop, Players) zonder af te rekenen. Kijk of alles netjes in beeld staat en of tikken vlot genoeg gaat.
9. Doe een testverkoop in simulatie volgens deel D van de handleiding in sectie 3 ("Simuleer: betaald"). Je moet een vouchercode zien.
10. Werkt dit allemaal: ga verder met de handleiding in sectie 3 vanaf stap 8 (app op het beginscherm).
11. Laat weten: de softwareversie, of het scherm goed vulde, en of het snel genoeg voelde.

### Blank screen on the iPad mini 4 (2026-12-10)

Rik: the iPad is on 15.8 and the screen stays blank on `https://aftersalesshop.sherlocked.nl`.

| Question | Tried | Result | Conclusion |
|----------|-------|--------|------------|
| Is the Safari 15 build what is deployed? | Vercel deployment list; git | Latest deployment is `stream/app` e46938d, which contains the `browserslist` commit c606cff | Yes |
| Syntax Safari 15 cannot read? | Built e46938d locally; parsed all 16 client files with acorn and checked every regex | 0 class static blocks, 0 lookbehind, no regex beyond ES2021, all files parse. A core-js polyfill file is included | Not a syntax problem in the files as built here |
| CSS that hides the page on Safari 15? | Read the built stylesheet | No `:has`, nesting, `@layer`, `dvh`, `color-mix`; only `max()`/`env()`, grid, flex gap | Not the CSS |
| Is anything visible without JavaScript? | Fetched the server HTML | The login screen (logo, "Who is selling?", letter buttons) is in the HTML itself | A truly blank screen means the HTML or stylesheet did not render at all, or JavaScript removed it afterwards |
| A missing browser function? | Chromium with about 100 post-Safari-15 functions removed (findLast, toSorted, groupBy, withResolvers, AbortSignal.timeout, Set methods, byte streams, Navigation API, requestIdleCallback, lookbehind via RegExp, and more), gate on | App starts, enrol works, login screen shows, no errors | Not reproduced. This is an imitation, not Safari 15 |

Cause not found from here. Next step: read the error on the iPad itself. Added `src/lib/debug-overlay.ts` and one line in `src/app/layout.tsx`: with `?debug=1` in the address, a white box at the bottom of the screen shows the browser version, missing features, scripts or stylesheets that failed to load, JavaScript errors, and after 3 and 10 seconds what is on the page. Without `?debug=1` it does nothing. It is plain ES5 (checked with a parser), sends nothing anywhere, and reads no secrets. Tested in Chromium: absent by default, present with `?debug=1`, reports a blocked script. To be removed when the iPad question is settled.

For Rik, after the orchestrator has deployed this: open `https://aftersalesshop.sherlocked.nl/?debug=1` in Safari on the iPad, wait 15 seconds, take a screenshot (top button + volume up) and send it.

### Vercel login on the hostname (2026-12-10, found by Rik on the iPad)

| Question | Tried | Result | Conclusion |
|----------|-------|--------|------------|
| What does the iPad show on `aftersalesshop.sherlocked.nl/?debug=1`? | Rik typed the address in Safari | After a moment: vercel.com "Welcome" and the login | Vercel Authentication covers this hostname. The earlier blank screen was most likely this redirect |
| Is the hostname on the project? | Vercel connector `list_project_domains` | `aftersalesshop.sherlocked.nl`, verified, custom environment `env_7Oc...` (tablets) | Attached correctly; the block is the protection setting, not DNS |
| Why did the earlier check pass? | - | The orchestrator saw 401 from our gate on `/api/config`; that request probably went through an authenticated Vercel tool. Not confirmed | Check protected hostnames with a plain, logged-out browser or curl |
| Does `all_except_custom_domains` exempt this hostname? | Vercel docs | "Standard Protection: Protects all deployments except production domains." A custom-environment (preview) domain is not a production domain | No. This was the unconfirmed point in section 1; it is now answered by the device |
| What makes a preview domain public? | Vercel docs | "Deployment Protection Exceptions are available on all plans ... you can specify preview domains that should be exempt from deployment protection." | Add the hostname as an exception |

Fix (a Vercel setting; Rik or the orchestrator with Rik's OK; not done by this stream):
1. Vercel > project `sherlocked-aftersales` > Settings > Deployment Protection > Deployment Protection Exceptions > Add Domain.
2. Enter `aftersalesshop.sherlocked.nl`, Continue.
3. Enter the domain again and type `unprotect my domain`, Confirm.

Effect: only this hostname becomes reachable without a Vercel login; all `*.vercel.app` preview addresses stay protected. From then on our own device gate is the only lock on this hostname, so the tablets environment must keep the gate on (`DEVICE_CODES` and `DEVICE_GATE_SECRET` set, no `DEVICE_GATE=off`). Check afterwards, logged out: `/api/config` must answer 401 `device_not_enrolled`.

### Resolved: hostname on Production, works in Safari and on the iPad mini 4 (2026-12-10)

| Question | Tried | Result | Evidence | Conclusion |
|---|---|---|---|---|
| Why did the iPad (and desktop Safari) show the Vercel login while Rik's usual browser worked? | Vercel API: project protection and domain | `ssoProtection` on, `all_except_custom_domains`; hostname on custom environment "tablets" | Rik: desktop Safari also showed Vercel; only the browser signed in to Vercel got through | Not the iPad, not Safari: Standard Protection covers every domain that is not a production domain |
| Fix without a paid add-on | Rik's OK for one production deploy; orchestrator deployed b7108b1 to production; Rik moved the hostname to Production in Vercel (Settings, Domains, Edit) | Domain `customEnvironmentId` null, production deployment READY | Vercel API 2026-12-10; Rik: "Werkt op beide" (desktop Safari and iPad mini 4, iPadOS 15.8) | The app runs on the mini 4. "Require Log In" stays on for previews. |

Still open after this: the hostname is readable by anyone who knows it until the whitelist is on (`DEVICE_GATE=off`, no list); ordering stays off and the EUR 1.00 cap stays. Not yet done on a device: a full walk through the sale flow in simulation, and the second and third iPad. The `?debug=1` overlay stays until all three iPads are set up, then it can go.

### Logo does not load on the iPad mini 4 (2026-12-10): cause not found, logo dropped from the start screen

| Question | Tried | Result | Evidence | Conclusion |
|---|---|---|---|---|
| Why is the Sherlocked logo a broken image on the mini 4 (alt text "Sherlocked" in an empty box), while it shows on desktop? | Read the SVG: 61 plain paths with an inline gold fill, nothing newer than Safari 15. Read `next.config.ts`: no CSP on it. Read `public/sw.js`: `/logo.svg` is not answered by the service worker, it goes straight to the network. | No cause in the file, the headers or the worker | Code reading only; no real Safari 15 available here | "SVG problem" and "service worker cache" are both unproven |
| Does a PNG fix it? | `public/logo.png` and `public/logo-mark.png` rendered from the SVGs, four `<img>` references switched, worker cache v4 to v5 (4a72996), deployed to Production | Rik (via the orchestrator): still not loading on the mini 4 after the deploy | Rik's report 2026-12-10 | So it is not the SVG format. My PNG fix did not fix it. |

Decision (Rik, 2026-12-10, via the orchestrator): the logo goes off the start screen altogether; there is too little height for the names plus the keyboard. The app stream removes it on `stream/app`.

Not established, and worth one device check because other files in `public/` are loaded the same way: whether the small mark on product tiles without a photo (`/logo-mark.png`) and the QR decoder (`/zxing/zxing_reader.wasm`) load on the mini 4. Two things could explain a logo that fails as SVG and as PNG: (a) the iPad was still running the previous version (the page shell and scripts are kept by the service worker until the new one takes over, so it may still have asked for `/logo.svg`), or (b) something on the device blocks these requests (a content blocker in Safari, Settings, Safari, Extensions). Check: open `/logo.png` directly on the iPad, and `?debug=1`, which lists failed loads. If a graphic must show on every device, draw it inline in the page like the Solo in the picker; an inline drawing has no separate request that can fail.

### Tablet names and DEVICE_CODES

Names (Rik, via the orchestrator): "Aftersales Shop | Vault Architect" (first), "Aftersales Shop | Alchemist" (second), "Aftersales Shop | Brain Fog" (third, later). The runbook now uses them.

| Check | Tried | Result | Conclusion |
|-------|-------|--------|------------|
| `parseDeviceCodes` with spaces and " \| " in names | Temporary unit test (not committed): three names, extra spaces around `:` and `,` | Names parsed exactly; sign and verify of the cookie work for "Aftersales Shop \| Alchemist"; the name is accepted as an HTTP header value | Works. The name may not contain `:` or `,` |
| Non-ASCII in a name | Same test, a name with a typographic apostrophe | Setting it as a header throws | Keep names plain ASCII. "Brain Fog" is fine; do not use "Sherlock’s" with a curly apostrophe. A device with such a name would get a server error on every API call instead of a clear message: worth a start-up check (app stream) |
| The name in the Quinbook order note | Code read, `quinbook/orders.ts:77` | Written as ` device=<name>` between other `key=value` pairs separated by spaces | With spaces and "\|" in the name the note is still readable by a person, but not safely machine-readable. If anything parses that note, quote the value or put it last (app stream) |
| The Alchemist tablet | Code read | "Alchemist" is the other location in the app (`APP_LOCATION`, Specials category). A tablet chooses its location once with `?location=alchemist` in the address | Add that to its setup when the second iPad is done; confirm with Rik that this tablet stands at The Alchemist |

Three tablets, two Solos (report only):
- Technically a Solo can serve more than one tablet: each sale names its reader, and a Solo takes one payment at a time (a second request within 60 seconds gets READER_BUSY and waits in our queue).
- Practically each desk needs the Solo within reach of the guest. Sharing works only if two tablets stand at the same desk; then the second host waits while the first guest pays, and both must watch whose amount is on the screen.
- The gate's "in use" warning and a fixed `DEVICE_READERS` binding assume one Solo per tablet. `DEVICE_READERS` does accept the same reader for two tablets, without a warning.
- Sherlocked owns two Solos (DECISIONS, 2026-12-06). For a third desk: a third Solo, paired by the sumup stream. If The Alchemist is a different building, its Solo needs that building's Wi-Fi.

## 9. Access by IP whitelist instead of a code per iPad (Rik, 2026-12-10): proposal

Rik's direction, in this session: do exactly what the host desk cockpit does. Whitelist the Beurs IP addresses, with an admin way in from elsewhere. Store the IP addresses in Sherlocked OS, possibly under a separate "Beurs Settings". The start screen then only needs the two Solos: pick one and go. Built on 2026-12-10 after Rik linked the OS and cockpit repositories and said to carry on; see "Built" at the end of this section. The table below is the design as proposed, with the changes noted there.

What the cockpit does, as far as it can be read: rheijmen/sherlocked-hostcockpit holds only documents, no code. `CLAUDE.md`: "Access: IP whitelist of the two fixed Beurs IPs plus an admin login from elsewhere. Do not ship an open URL." `docs/briefing.md` adds a warning: "Beurs van Berlage is a multi-tenant building, other tenants may share the addresses. Confirm before relying on it." How the cockpit's admin login is built, and where its IP list lives today, is not in that repository: not found.

Proposal:

| Part | Proposal | Why |
|------|----------|-----|
| Rule | A request passes when it comes from a whitelisted IP address, or carries a valid admin cookie. Anything else: 401 on every `/api/*` route, as now | Same shape as the cockpit: whitelist plus a way in for admins |
| Client address | `x-vercel-forwarded-for` (then `x-real-ip`), as `src/lib/enrol-backoff.ts` already does. Vercel overwrites the forwarded header, so a visitor cannot fake it | Vercel docs, request headers |
| Where the list lives | Sherlocked OS `app_settings`, a new key `beurs` with `{"allowedIps": ["..."]}`, edited under OS > Beurs Settings. One list for the cockpit and the after-sales app. The app reads it through the existing OS connection, cached for a minute | Rik's wish; `hosts.ts` already reads `app_settings` key `aftersales` the same way |
| Fallback | An env variable `ALLOWED_IPS` for when the OS database is not connected (`DATABASE_URL` is not set on every environment today). No list from either source: closed, with a clear "not set up" message | Never open by accident (review finding G1) |
| Admin way in | Keep what is built: the code screen and the signed cookie become the admin route. One admin code instead of one per iPad. Rik or a manager types it once on a device outside the Beurs | No new login system; removes `DEVICE_CODES` per tablet |
| Start screen at the Beurs | No code screen. If this tablet has no Solo yet: the Solo picker first, then the host login | What Rik asked for |
| Which tablet made a sale | Without a code per iPad the server no longer knows the tablet's name. Use the chosen Solo's name on the sale instead (the Solo is at the desk) | Keeps "which desk" in the sale log |

What changes for Rik: no `DEVICE_CODES` per iPad, no code to type at the Beurs. New: the IP addresses in OS, and one admin code.

Points to settle before relying on it:

| # | Point | Why it matters |
|---|-------|----------------|
| 1 | Are the two Beurs IP addresses Sherlocked's alone, and is the guest Wi-Fi on a different address? | Everyone behind a whitelisted address gets in without a code. If guests or other tenants share it, a guest with the address reaches the till's data |
| 2 | The Alchemist tablet: which IP address does that location have? | A third location needs its own entry in the list |
| 3 | The iPad mini 4 is a cellular model | On 4G it is outside the whitelist and shows the admin code screen. Keep it on Wi-Fi |
| 4 | If the provider changes the address | The tablets are locked out until the list is updated in OS. The "not allowed" screen should show the visitor's address and who to call (the cockpit briefing asks for the same) |
| 5 | How does the cockpit's admin login work today, and is its code somewhere this stream can read? | "Exactly the same" needs the original to copy |

Work split, if Rik confirms: os stream adds the `beurs` settings key and its screen; app stream changes `src/proxy.ts` and `src/lib/device-gate.ts` (allow by IP, keep the cookie as admin route) and the start screen; tablets stream re-tests (the same attacks as section 7, plus a request from a non-listed address) and rewrites the runbook. Until this is live the current code per iPad stays on: the hostname is public.

### State of access on 2026-12-10, 02:40 UTC

Two things Rik said the same night, in this order:
1. To the orchestrator: no enrolment codes for the iPads ("ik wil die codes niet meer"). The gate is switched off with `DEVICE_GATE=off` on the "tablets" environment (Rik sets it himself). `DEVICE_CODES` and `DEVICE_GATE_SECRET` are then unused.
2. To this stream, afterwards: do exactly what the cockpit does, an IP whitelist with an admin way in, addresses stored in OS. That is what is built below.

What `DEVICE_GATE=off` means while it is set: every `/api` route on `https://aftersalesshop.sherlocked.nl` answers anyone who knows the address. The whitelist is not consulted either, because the whole gate is off. In live mode that is the host names from L1nda, the catalogue and stock, and the names and ids of the paired Solos. So, until Rik decides about go-live: `ORDERS_ENABLED` stays off and the amount cap (`SUMUP_MAX_AMOUNT_CENTS` 100) stays on.

How the two fit together: with the whitelist, the tablets at the Beurs need no code at all. To get "no codes" and still keep outsiders out, remove `DEVICE_GATE=off`, put the Beurs addresses in `ALLOWED_IPS` (or in OS once PR 35 is live) and deploy. `DEVICE_CODES` may then stay empty: tablets on a listed address get in, anyone else sees "Geen toegang vanaf hier". A code is only needed if an admin wants in from elsewhere.

### Built (2026-12-10)

How the cockpit really does it (read from rheijmen/sherlocked-hostcockpit branch `stream/mvp` and SherlockedTeam/sherlocked-crm-portal `main`): `middleware.js` lets a request pass when its address is on the whitelist, or when it carries a signed admin cookie; otherwise it shows a blocked page with the visitor's address. The whitelist is edited in OS (BEURS > Host Cockpit > IP whitelisting, admins only) and pushed to the cockpit's own store over a signed admin API; env `ALLOWED_IPS` is the fallback. The admin route there is a one-time e-mail link (15 minutes, 12-hour cookie) that needs a mail provider and a key-value store.

What was built, and where it differs:

| Part | Cockpit | Aftersales Shop (built) |
|------|---------|-------------------------|
| Rule | Whitelisted address or admin cookie, else blocked | Same. `src/proxy.ts`: valid device cookie, else whitelisted address, else 401 with the visitor's address |
| Where the list is edited | OS, Host Cockpit tab | OS, After Sales > Settings, card "IP whitelisting (host app)", same editor and validation (draft PR 35 in the OS repository) |
| Where the list is stored | Pushed to the cockpit's Edge Config | In OS itself: `app_settings` row `aftersales`, key `ipWhitelist`. The shop reads it from the OS database, cached 30 seconds. Nothing is pushed |
| Fallback | env `ALLOWED_IPS` | Same name, same format |
| Admin route | One-time e-mail link | The code screen that already existed (a code from `DEVICE_CODES`, then a signed cookie). Different on purpose for now: the e-mail route needs a mail provider and a token store that this project does not have. Can be added later |
| Blocked page | Shows the address and the admin form | Same: "Geen toegang vanaf hier", the address, and the code field |
| Scope | Every path | `/api/*`. The page shell has no data (checked in section 7) |

Also built: the start screen opens with the Solo picker when the tablet has no Solo yet (pick one, then log in). A tablet that got in by its address keeps its Solo choice on the tablet and sends it with each sale; the server checks it against the paired Solos.

With no whitelist anywhere (no OS list, no `ALLOWED_IPS`) nothing changes: the code per tablet applies exactly as before. So this can be deployed before the addresses are known.

| Check | Result |
|-------|--------|
| Unit tests | 182 of 182 (19 new: list parsing, single addresses only, OS first then env, 30 s cache, OS down, whitelisted passes, other address 401 with its address, forged headers, admin cookie from anywhere, no whitelist = old behaviour) |
| Browser, whitelisted address | No code screen; Solo picker first; after choosing: login; rail shows "Solo: DEMO Solo 2"; after reload no picker; no cookie set. Screenshot `tablets-screens/ip-solo-first.png` |
| Browser, other address | "Geen toegang vanaf hier" with the address; wrong code refused; right code (also in lower case) gets in with the HttpOnly cookie. Screenshot `tablets-screens/ip-blocked.png` |
| Outside address on every data route | 401 on `/api/config`, `/api/catalogue`, `/api/readers`, `/api/guests`, `/api/device`, `/api/os-health` |
| Forged headers | With the platform header set to an outside address, a forged `x-forwarded-for`, `x-real-ip` and `x-aftersales-access: ip` change nothing: 401 |
| Real Postgres (throwaway local database with an `app_settings` row) | OS list is used and the env list ignored; an address removed in the database is refused after the 30 s cache; empty OS list falls back to env; database stopped: env list, one log line, no crash. IPv6 stored in capitals matches |
| OS side | `tsc` clean, 813 of 813 tests |

Not checked, needs the deployment: that Vercel really overwrites `x-vercel-forwarded-for` and `x-forwarded-for` for a visitor who sends their own (Vercel docs say it does). Test from outside the Beurs with forged headers; the answer must stay 401. Locally, without the platform header, `x-forwarded-for` is trusted, which is only acceptable on a developer machine.

To switch it on (nothing of this is done):
1. Find the public address or addresses of the Beurs network. On a Beurs computer, the blocked page of the shop shows it, and so does OS (After Sales > Settings shows "Your current address").
2. Confirm that the guest Wi-Fi does not share that address (point 1 of the table above).
3. Either merge and deploy OS PR 35 and enter the addresses in OS, or, for a quick start, set `ALLOWED_IPS` on the "tablets" environment. (Superseded 2026-12-10: see "Shared list in OS Beurs Settings" below.)
4. The OS list needs the shop to reach the OS database: `DATABASE_URL` and `OS_SALES_LOG_ENABLED` on the "tablets" environment. Without them only `ALLOWED_IPS` works. (Superseded 2026-12-10: see "Shared list in OS Beurs Settings" below.)
5. Ask the orchestrator to deploy to the "tablets" environment.
6. `DEVICE_CODES` can then be reduced to one admin code (for example `Admin:<code>`); the tablets at the Beurs no longer need one.

### Shared list in OS "Beurs Settings" (Rik, 2026-12-10): replaces the JSON key

Rik decided (via the orchestrator and the os stream): one central whitelist in OS, a table with one row per address and an assignment per app, shared by the host cockpit and the Aftersales Shop. The Beurs address is already in the cockpit's current list and must be kept (Rik: "staat al in de huidige Allowlist, dus die behouden"); it reaches the shop through the import step, nobody retypes it. OS PR 35 (JSON key `app_settings "aftersales".ipWhitelist`) was closed unmerged; the OS side is draft PR 36 (`stream/beurs-settings`, migration 0018).

What changed in the shop (code only, switched off by default, not deployed):

| Part | Before | Now |
|---|---|---|
| Source in OS | `app_settings` row "aftersales", `json.ipWhitelist` | `select w.address from beurs_ip_whitelist w join beurs_ip_whitelist_apps a on a.entry_id = w.id where w.active and a.app = 'aftersales_shop'` |
| Switch | rode on `OS_SALES_LOG_ENABLED` + `DATABASE_URL` | own switch `OS_IP_WHITELIST_ENABLED` + `DATABASE_URL` |
| Unchanged | | 30 s cache, last good OS list on a read error, then `ALLOWED_IPS`, never open on failure; admin code as the way round |

| Question | Tried | Result | Conclusion |
|---|---|---|---|
| Does the query return only the shop's active addresses? | Throwaway local Postgres 16 with the 0018 table shape and four TEST rows: both apps, cockpit only, shop but inactive, shop IPv6 | Exactly `203.0.113.10` and `2001:db8::1` | Cockpit-only and inactive rows are ignored |
| What if the shop is deployed before migration 0018? | Same query against a missing table | SQLSTATE 42P01, caught by `loadAllowlist` | Falls back to `ALLOWED_IPS`, logs once per 30 s |
| Is the switch independent of the sales log? | Unit test | `OS_SALES_LOG_ENABLED` alone leaves the read off | Whitelist can go on in Production without the sales log |
| Real OS database | Not tested | Table does not exist yet | Check after migration 0018 |

Known behaviour to remember: zero active shop rows in OS means "use `ALLOWED_IPS`", not "block everyone". Keep `ALLOWED_IPS` during rollout and empty it once the OS list is live, so OS is the only truth.

Order to switch on. Every live step needs Rik's OK:

1. Merge OS PR 36 and run migration 0018 (new empty tables and the Beurs Settings page).
2. In Beurs Settings: import the current cockpit list, check it equals the cockpit's live list.
3. Tick "Aftersales Shop" on the Beurs address row(s); add The Alchemist's address if it differs.
4. In Vercel, on the environment that serves the hostname (Production since 2026-12-10): `OS_IP_WHITELIST_ENABLED=true`, `DATABASE_URL` present, remove `DEVICE_GATE=off`.
5. Orchestrator deploys. Check from the Beurs: the Solo picker opens without a code. Check from outside (4G): "No access from here | Geen toegang vanaf hier".
6. Then empty `ALLOWED_IPS`.

## Created or changed

- Code: `src/app/globals.css`, one block of tap-target rules. No other app code.
- Docs: this file and 12 screenshots in `docs/streams/tablets-screens/`.
- SumUp: one read-only `GET /v0.1/me` and one `GET /readers`. No checkout, no setting changed.
- Quinbook: no calls. L1nda: no calls. Vercel: read-only project lookup, nothing changed.
