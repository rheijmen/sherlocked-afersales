# Voucher-templates voor Quinbook

Drie bestanden om in Quinbook te plakken, voor de zes Beurs-vouchers (waarde 100/125/150/200/225/250).

| Bestand | Wat | Waar in Quinbook |
|---|---|---|
| `coupon-a4-print.html` | Voucher-PDF, wit met goud (aanbevolen) | Item > tab "Coupon template" |
| `coupon-a4-dark.html` | Voucher-PDF, zwart met goud (zoals de gedrukte kaart) | Item > tab "Coupon template" |
| `voucher-confirmation-email.html` | Bevestigingsmail bij een voucheraankoop | Settings > Templates |

Voorbeelden met verzonnen gegevens staan in `preview/` (PNG en PDF).

## Advies: gebruik de witte variant

De zwarte variant kost thuis een volle pagina zwarte inkt en drukt vaak streperig af. Erger: als de PDF-motor van Quinbook achtergrondkleuren weglaat, wordt het witte tekst op wit papier. De witte variant kan dat niet overkomen. Layout en teksten zijn gelijk.

## A. Voucher-PDF plakken

Begin met het item TEST-VOUCHER, pas daarna de zes echte items.

1. Open in Quinbook het item en ga naar de tab "Coupon template".
2. Kies de HTML-template (niet de standaardtemplate met achtergrondplaatje).
3. Open `coupon-a4-print.html`, selecteer alles, kopieer en plak het over de bestaande inhoud.
4. **Zet de variabele "Discount" aan.** Zonder dat vinkje blijft het vak "Voucher value" leeg. Dit moet per item.
5. Zet ook aan, als Quinbook ze als vinkje toont: Code, QR image, Valid thru, Order ID, Order at.
6. Sla op en maak een test-PDF (voorbeeldknop, of een testverkoop van TEST-VOUCHER).
7. Loop de controlelijst hieronder na. Klopt alles, herhaal stap 1 t/m 5 voor de zes voucher-items.

### Controlelijst test-PDF

- Staat de waarde in het vak, en hoe ziet die eruit (met of zonder euroteken)? Staat er geen euroteken, laat het weten: dan zet ik het er vast voor.
- Past alles op 1 pagina A4?
- Is het logo zichtbaar? Zo niet: verwijder in de HTML het stuk tussen `LOGO START` en `LOGO END`. De tekstregel "Sherlocked Escape Rooms" blijft dan staan.
- Zijn de gouden kaders er?
- Scan de QR-code met je telefoon. Werkt dat, en wat staat erin?
- Hoe ziet de datum bij "Valid Until" eruit?
- Staat onderaan een ordernummer en een aankoopdatum?

Stuur me de test-PDF, dan werk ik de laatste dingen bij.

## B. Bevestigingsmail plakken

Let op: check eerst of Quinbook een aparte mailtemplate voor voucher- of itemverkopen heeft. Deze mail gaat alleen over vouchers. Overschrijf er niet de algemene boekingsbevestiging mee, anders krijgen gasten met een kamerboeking een vouchermail.

1. Ga naar Settings > Templates en open de template die bij een voucheraankoop wordt verstuurd.
2. Bewaar de huidige inhoud eerst ergens (kopieer naar een tekstbestand).
3. Schakel naar de HTML- of broncode-weergave van de editor.
4. Open `voucher-confirmation-email.html`, selecteer alles, kopieer en plak.
5. Sla op en doe een testverkoop van TEST-VOUCHER naar een intern mailadres.
6. Controleer: naam, ordernummer, de ordertabel, de knop "Book your room" en of de voucher-PDF meekomt.

### De waarde in de mail

Quinbook heeft voor zover aantoonbaar geen merge tag voor de voucherwaarde. Daarom staat in de mail een vaste tabel "You paid / Your voucher value" met alle zes de bedragen, plus de zin dat de exacte waarde op de voucher staat.

Mooier: zet de waarde in de itemnaam, bijvoorbeeld "Sherlocked voucher - value EUR 150". Die naam komt vanzelf in de ordertabel van de mail. Daarna kan de vaste tabel weg: verwijder het stuk tussen `VALUE TABLE START` en `VALUE TABLE END`. Stem de naamswijziging eerst af, want de host-app leest de itemnamen.

## Wat nog open staat

Zie `docs/streams/voucher.md` voor de open vragen en de aannames die alleen een echte Quinbook-test kan bevestigen.

## Iets aanpassen

De twee voucherbestanden komen uit een bron: `src/coupon.src.html`. Pas die aan en draai `node scripts/voucher-templates/build.mjs`. Dat maakt beide varianten en alle previews opnieuw.
