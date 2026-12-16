# Instruction video: sources

| File | What |
|---|---|
| `script.js` | The voice-over text, one cue per stretch of speech. Also the subtitles. |
| `shell.html` | The picture around the app: iPad mini frame, lock screen with time and date, home screen with the dock and the crossed-keys icon, finger, subtitles, timer, title and end card. |
| `record.js` | Drives the app with Playwright and captures the picture (CDP screencast into ffmpeg, 1920x1080, 30 fps). |
| `giftcard.py` | Makes the gift card stills from Rik's photo; rewrites value and date to match the sale in the video. |
| `run.sh` | Runs it all. Output goes to `OUT` (not in git). |

## What is recorded
The DEMO build of the host app (`DATA_MODE=demo`, no credentials): fake hosts, fake guests, the demo catalogue.
No Quinbook, no SumUp, no L1NDA, no payment, no mail.

Rik (2026-12-16): the picture must look like the live app, not like the demo, above all the payment steps.
The demo build shows a DEMO tag and "Simulate: paid / declined" and "Test payment" buttons that hosts never see.
So `record.js` answers a few API calls in the browser, which makes the client follow its live code path:

| Call | Answer in the recording | Effect on screen |
|---|---|---|
| `/api/config` | `ordersEnabled: true`, `dataMode: "live"`, Test Account removed | no DEMO tag, no simulate buttons, footer says Quinbook |
| `/api/catalogue` | `source: "live"` | catalogue accepted in "live" mode |
| `/api/readers` | two paired Solos (Vault-Architect, Alchemist), online | green Solo light, "Connected" |
| `POST /api/sales`, `GET /api/sales/:id` | a fake sale: pending, then paid, then booked | "Let the guest pay by card" with only Cancel, "Paid. Processing…", then "Paid" |

The voucher code on the Paid screen is the dummy code from the gift card photo (ABC123YM).

## Known differences from the live app
- Clothing and shop items show the crossed-keys placeholder: the demo catalogue has no product photos.
- Products, prices and stock are the demo catalogue's, guests and hosts are made-up names.
- The footer shows "v dev" instead of a deploy version.

## Voice-over
Not generated yet (needs Rik's choice of ElevenLabs voice and his OK: it spends credits).
Put one file per cue in `docs/video/audio/<cue id>.mp3`; `record.js` then holds each cue for the length of its file.
