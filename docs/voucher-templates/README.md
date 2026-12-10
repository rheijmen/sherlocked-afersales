# Voucher-templates voor Quinbook

Twee bestanden om in Quinbook te plakken, voor de zes Beurs-vouchers (waarde 100/125/150/200/225/250).

| Bestand | Wat | Waar in Quinbook |
|---|---|---|
| `coupon-a4-print.html` | Voucher-PDF, wit met goud. **Gekozen (Rik, 2026-12-09).** | Item > tab "Coupon template" |
| `voucher-confirmation-email.html` | Bevestigingsmail bij een voucheraankoop | Nieuwe, aparte mailtemplate, gekoppeld aan de voucherverkopen |

Beide bestanden bevatten de placeholders (`[CODE]`, `*|FIRSTNAME|*` enzovoort). Quinbook vult die zelf in; plak ze dus precies zoals ze zijn.

## A. Voucher-PDF plakken

Begin met het item TEST-VOUCHER, pas daarna de zes echte items.

1. Open in Quinbook het item en ga naar de tab "Coupon template".
2. Kies de HTML-template (niet de standaardtemplate met achtergrondplaatje).
3. Open `coupon-a4-print.html`, selecteer alles, kopieer en plak het over de bestaande inhoud.
4. **Zet de variabele "Discount" aan.** Zonder dat vinkje blijft het vak "Voucher value" leeg. Dit moet per item.
5. Zet ook aan, als Quinbook ze als vinkje toont: Code, Valid thru, Order number, Creation date.
6. Sla op en maak een test-PDF (voorbeeldknop, of een testverkoop van TEST-VOUCHER).
7. Loop de controlelijst hieronder na. Klopt alles, herhaal stap 1 t/m 5 voor de zes voucher-items.

### Controlelijst test-PDF

- Staat de waarde in het vak, en hoe ziet die eruit (met of zonder euroteken)? Staat er geen euroteken, laat het weten: dan zet ik het er vast voor.
- Past alles op 1 pagina A4?
- Is het logo zichtbaar? Zo niet: verwijder in de HTML het stuk tussen `LOGO START` en `LOGO END`. De tekstregel "Sherlocked Escape Rooms" blijft dan staan.
- Zijn de gouden kaders er?
- Hoe ziet de datum bij "Valid Until" eruit?
- Staat onderaan een ordernummer en een uitgiftedatum?

Stuur me de test-PDF, dan werk ik de laatste dingen bij.

## B. Bevestigingsmail plakken

Deze mail gaat alleen over vouchers. Maak er een aparte template voor; laat de bestaande boekingsbevestiging ongemoeid.

1. Maak in Quinbook een nieuwe mailtemplate voor de voucherbevestiging.
2. Schakel naar de HTML- of broncode-weergave van de editor.
3. Open `voucher-confirmation-email.html`, selecteer alles, kopieer en plak.
4. Sla op en koppel de template eerst aan TEST-VOUCHER.
5. Doe een testverkoop van TEST-VOUCHER naar een intern mailadres.
6. Controleer: naam, ordernummer, de ordertabel, de knop "Book your room" en of de voucher-PDF meekomt.
7. Klopt alles, koppel de template dan aan de zes voucher-items.

### De waarde in de mail

Quinbook heeft voor zover aantoonbaar geen merge tag voor de voucherwaarde. Daarom staat in de mail een vaste tabel "You paid / Your voucher value" met alle zes de bedragen, plus de zin dat de exacte waarde op de voucher staat.

De items hoeven hiervoor niet hernoemd te worden.

Kun je de template per item koppelen in plaats van aan alle vouchers tegelijk? Dan kan ik zes mails maken met de exacte waarde erin, en vervalt de tabel.

## Wat nog open staat

Let op: de tekst "Single use: any unused value expires" is pas definitief na de inwisseltest. Quinbook staat de vouchers nu technisch toe tot 100 keer gebruikt te worden.

Zie `docs/streams/voucher.md` voor de open vragen en de aannames die alleen een echte Quinbook-test kan bevestigen.

## Iets aanpassen

De voucher komt uit `src/coupon.src.html`. Pas die aan en draai `node scripts/voucher-templates/build.mjs`; dat maakt `coupon-a4-print.html` opnieuw. De mail pas je direct aan in `voucher-confirmation-email.html`.
