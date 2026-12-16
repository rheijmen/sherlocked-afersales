# Instruction video: After Sales Shop on the iPad mini

Draft outline for Rik's approval (2026-12-16). Owner: the `video` stream. Nothing is produced before Rik approves this outline.

## Goal
Hosts get enthusiastic about the app: how fast a sale is (under 20 seconds), and a clear picture of how it works, including features they would not find on their own.

## Format
- Length: about 2.5 to 3 minutes. Short chapters, each one idea.
- Picture: an iPad mini 4 in landscape (home button on the right), filled with real screen recordings of the app in demo mode (fake names, no guest data, no real payments). A finger (touch marker) shows every tap.
- Sound: calm voice-over only, no music. Subtitles burned in.
- Language: to decide (see open questions).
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

## Open questions for Rik
- Voice-over language: English, Dutch, or English with Dutch subtitles?
- Voice: synthetic voice (costs credits, Rik picks a voice) or Rik's own recording?
- Show clothing and shop sales: in production these are refused until the walk-in route is on; in the demo build they work. Fine to show them?
- Alchemist version: separate backgrounds (lock and home screen) for the Alchemist iPad, or one video for both?
