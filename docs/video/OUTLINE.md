# Instruction video: After Sales Shop on the iPad mini

Outline approved by Rik on 2026-12-16. Owner: the `video` stream.

## Goal
Hosts get enthusiastic about the app: how fast a sale is (under 20 seconds), and a clear picture of how it works, including features they would not find on their own.

## Format
- Length: about 2.5 to 3 minutes. Short chapters, each one idea.
- Picture: an iPad mini 4 in landscape (home button on the right), filled with real screen recordings of the app in demo mode (fake names, no guest data, no real payments). A finger (touch marker) shows every tap.
- Sound: calm voice-over only, no music. Subtitles burned in.
- Language: English only (Rik, 2026-12-16): English voice-over, the app recorded in English, English subtitles.
- Style: the app's own black and gold look; short on-screen captions (3 to 5 words) per step.

## Chapters

| # | Time | What you see | Voice-over (gist) |
|---|------|--------------|-------------------|
| 0 | 0:00-0:08 | Cold open: a full voucher sale at speed, timer in the corner stops at about 0:18 | "One sale, under twenty seconds. Here is how." |
| 1 | 0:08-0:25 | Lock screen (asset: lockscreen-vault-architect.jpg). Finger presses the home button on the right. Home screen (homescreen-vault-architect.jpg), arrow to the dock, finger taps the crossed-keys icon | Why the iPad stands here: guests leave the room happy, this is the moment to offer a voucher or merch. Press home, tap the crossed keys. |
| 2 | 0:25-0:42 | "Wie verkoopt": letter buttons for surnames, tap a letter, tap your name | Log in on your own name: the sale and the commission are yours. Find yourself by the first letter of your surname. |
| 3 | 0:42-0:52 | Turn the iPad towards the guest | The screen is made to share. The guest may see everything you see: let the screen do part of the selling. |
| 4 | 0:52-1:35 | Vouchers: four cards, "Meest gekozen" on 200, guest pays 85%, coverage line under each card. Tap 200, cart, "Gast kiezen", pick a guest from today's bookings (or type another email), pay on the Solo, done | Start with the voucher: it is the best example. The guest gets credit for a next visit and pays 15% less. The line under each card tells what it covers. Pick the guest from today's list; Quinbook mails the voucher. Every voucher earns you EUR 10 commission. |
| 5 | 1:35-2:00 | Quick cuts: Clothing (size buttons, code entry top right), Shop, Players (+1 player on a booking), Fooi, Vrij bedrag | Everything else is just as quick: tap, size, pay. |
| 6 | 2:00-2:15 | Solo: status light (green/orange/red), payment appears on the Solo, guest taps the card | The Solo next to you takes the card. Green light means ready. |
| 7 | 2:15-2:45 | Settings under your name: language (NL/EN), view (light/dark), location, Solo, Help (problems, who to call), Refresh, Log out | Under your name: language, light or dark, and Help when something is wrong, including who is on call. Done? Log out. The app also logs you out after every sale and after 9 minutes. |
| 8 | 2:45-2:55 | End card with the crossed keys | "Questions? Open Help in the app." |

## Features to show that people will not find on their own
- Surname letter buttons at login.
- Settings under the host name: language, light/dark, Help, Log out.
- Code entry for clothing (top right).
- The coverage line and "Meest gekozen" on the voucher cards.
- The screen is meant to be shared with the guest.

## Production approach (for the stream)
1. Screen recordings with Playwright of the demo build at 1024x768 (iPad mini 4 landscape), one clip per chapter, scripted taps.
2. Composite with ffmpeg: iPad mini 4 frame, touch marker, captions, the two backgrounds for chapter 1.
3. Voice-over: text-to-speech (needs a tool and a voice Rik approves) or Rik records it himself.
4. Deliverables: MP4 1920x1080, a vertical 1080x1920 cut is optional, subtitle file, script.

## Refinements by the video stream (2026-12-16, to confirm with Rik)
- Chapter 0, the timer: recorded in one real-time take, not sped up. The demo build simulates the Solo, so the timer runs from the first tap to "payment sent to the Solo"; the guest's card tap is not counted. The voice-over says it that way.
- Chapter 1: the home screen background already carries the hint "Press Crossed Keys to open", so no extra arrow; only the finger and a short highlight on the dock icon.
- Chapter 4 ends on "Klaar, uitloggen": after every sale the app goes back to "Wie verkoopt", so the next sale and commission land on the right host. Chapter 7 then only repeats it in one sentence.
- Chapter 4 shows the guest picked from today's list; "another email address" is named in one sentence, not demonstrated.
- Not shown: the first-use question "Waar staat deze iPad?", Solo pairing, test payment, Pickup. These are set-up or admin tasks, not daily host work.
- Names on screen: only the demo build's fake hosts and guests.
- Voice-over tooling: an ElevenLabs connector is available in this session for a synthetic voice; it spends credits, so nothing is generated before Rik's OK.

## Rik's answers (2026-12-16)
- Language: English only ("Alleen Engels").
- Voice: ElevenLabs, the voice Rik used before for the Voys host desk ("ik heb voor Voys in de hostdesk een goede stem gebruikt"). Which voice that is, is still to be named by Rik; it could not be identified from the account by search. Credits left on the account on 2026-12-16: about 88,700 characters; the script is roughly 3,000.
- Clothing and shop sales: show them ("Ja, laten zien").
- Alchemist: one video for both iPads ("Een video voor beide"), with the Vault & Architect backgrounds.

## Addition by Rik (2026-12-16): the paper gift card
- After the voucher is sold the app shows the voucher code. The host can, optionally, write it on the paper Gift Card: the code, the voucher value (the credit, e.g. 150, not the amount paid) and the "valid until" date. Rik: "nadat de voucher is verkocht zie je het nummer staan, die schrijf je optioneel op de kaart".
- In the video: at the end of chapter 4, after the payment, hold on the screen with the code, then a still of the card (assets/giftcard-front.jpg, assets/giftcard-inside.jpg; Rik's photos with the dummy code ABC123YM) with the three fields highlighted. Voice-over gist: "The guest gets the voucher by email. Want to hand over something nice? Write the code, the value and the date on a gift card." Then "Klaar, uitloggen".
- To check while recording: that the demo build shows the code and the valid-until date on the done screen.

## Approved by Rik (2026-12-16: "Go!")
The outline is approved, with one instruction for the iPad mock-up:
- Blend in the default iOS screen items: time and date on the lock screen; on the home screen the dock at the bottom centre with the crossed-keys app icon. The rest of the screen stays empty (only the background).
- The app opens full screen (no browser bars).

## First cut v1 (2026-12-16, no voice)
3 min 25 s, 1920x1080, English subtitles burned in, no audio. Sources in `docs/video/src` (see its README), script in `VOICEOVER.md`, subtitles in `subtitles-v1.srt`. The MP4 (13 MB) is sent to Rik as a file, not in git.

What changed against the chapter table above, after walking through the real app:
- Rik (2026-12-16, during the build): the picture must look like the live app, not the demo, above all the payment steps. The recording shows the live pay screens ("Let the guest pay by card" with only Cancel, "Paid. Processing…", "Paid"); the demo's DEMO tag and simulate/test buttons are not in the picture. How: `src/README.md`.
- Cold open: a sweater sale, not a voucher sale. The "under 20 seconds" belongs to the quick sales; the take is real time, 10.8 s from the first tap to "Paid" (the card tap on the Solo is simulated at about 4 s).
- The voucher has more steps than the table says: tap a card, three short points for the guest ("Got it" three times), "Agreed, I'll take the discount", cart, "Choose guest", "Just finished", the room, the guest, "Checkout". The video shows them all.
- The Paid screen shows the voucher code, the value and the valid-until date; the gift card still shows the same three (value and date on Rik's photo rewritten to match: 200 and today + 3 years).
- The Solo light is shown in Settings (green, "Connected"), not on a screen of its own.
- "Vrij bedrag" (Free amount) is not shown; Players is shown as one screen, without adding a player.
- Clothing and shop items show the crossed-keys placeholder: the demo catalogue has no product photos.

## Second cut v2 (2026-12-16, with voice)
3 min 54 s, 1920x1080, English voice-over and burned-in subtitles. The MP4 (17.5 MB) is sent to Rik as a file, not in git. Script: `VOICEOVER.md`; subtitles: `subtitles-v2.srt`; audio per cue: `audio/`.

Rik's feedback on v1 (2026-12-16) and what was done:
- "Ik mis nog wel de plaatjes en de echtheid" / use the pictures from his screenshots: the real clothing and shop items with their photos, from the live catalogue read once, read-only (how: `src/README.md`).
- No finger ("ongelooflijk lelijk"); an abstract gold glowing circle instead, translucent while it moves, smaller and solid when it presses, with a ripple.
- One title screen at the start: "Sales should be easy. We tried to make that happen."
- Do not show entering a product code (the SKUs): removed from the script and the picture.
- Show Extra players, including paying the right price at once: new chapter 6 (find the group, +1 player, the price difference, cart, Checkout, Solo).
- Fetching guests and rooms from Quinbook takes a few seconds: said in the voice-over and shown with the app's own spinner, in the voucher chapter and in Extra players.
- Voice: ElevenLabs "Harriet - British Actress" (aAsWcN5jdLdiYG7Hq0YL), about 1,400 credits used.

To know: in stream/app 29a8355 the live app still refuses a paid players line ("Adding players in the app is not available yet"), and clothing and shop sales wait for the walk-in route. The video shows both as working.

## Third cut v3 (2026-12-16)
4 min 21 s, recorded from the app at efd63d5 (release/test-payment: the new Settings with the Solo drawing and status light; Help without On Call). The MP4 (19.7 MB) is sent to Rik as a file. Script: `VOICEOVER.md`; subtitles: `subtitles-v3.srt`.

Rik's feedback on v2 and what was done:
- New voice-over lines, Rik's wording with the English tidied: the opening of chapter 1 ("Your guests are finished ... share the Sherlocked shop ... right there to pick up"), "registered in your name ... commission on all voucher sales", the voucher page ("four different credit values ... one euro for eighty-five cents"), a new cue on the line under each card ("the exact price of a room can differ ... a little extra at checkout"), the gift card ("something physical to take home ... put it in an envelope"), "Shop. Games, books and other items.", Help ("Short answers for when something goes wrong, or if you have any other questions"; no On Call).
- "View room prices" is highlighted and opened during the line-under-the-card cue.
- Always "the Solo, the SumUp card reader": in the voucher, quick sales, extra players and Solo cues.
- The Solo chapter: "Green means it's ready. If it lights up red, first reconnect the Solo, just by tapping the correct one", shown as Settings > Change > Change | Wijzigen > tap the Solo.
- Twelve cues generated again (about 730 credits).

Not done, to decide by Rik: "The guest receives the invoice via email" for the quick sales. In the app (efd63d5, `src/lib/quinbook/orders.ts`) clothing, shop and free-amount sales are booked on the "Beurs walk-in" contact with `silent: true`: nobody gets mail. Only a voucher sale mails the guest. The line is left out so the video does not promise a mail that is not sent.

## Still open
- Rik's feedback on the third cut.
- The invoice-by-email line (see above).
- A new photo of a gift card filled in with 200 and the matching date would replace the digitally rewritten one.
- The name of the ElevenLabs voice, and Rik's OK before any speech is generated. The first cut has subtitles and no voice.
