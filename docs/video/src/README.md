# Instruction video: sources

| File | What |
|---|---|
| `script.js` | The voice-over text, one cue per stretch of speech. Also the subtitles. |
| `../audio/<cue id>.mp3` | The voice-over, one file per cue (ElevenLabs, voice "Harriet - British Actress", model eleven_v4). |
| `shell.html` | The picture around the app: iPad mini frame, lock screen with time and date, home screen with the dock and the crossed-keys icon, the gold pointer, subtitles, timer, title and end card. |
| `record.js` | Drives the app with Playwright, captures the picture (CDP screencast into ffmpeg, 1920x1080, 30 fps) and lays the voice-over under it. |
| `giftcard.py` | Makes the gift card stills from Rik's photo; rewrites value and date to match the sale in the video. |
| `run.sh` | Runs it all. Output goes to `OUT` (not in git). |

## What is recorded
The DEMO build of the host app (`DATA_MODE=demo`, no credentials): made-up hosts and guests.
No Quinbook order, no SumUp, no L1NDA, no payment, no mail.

Rik (2026-12-16): the picture must look like the live app, not like the demo: the payment steps without the
demo's simulate buttons, and the real items with their photos. So `record.js` answers a few API calls in the
browser, which makes the client follow its live code path:

| Call | Answer in the recording | Effect on screen |
|---|---|---|
| `/api/config` | `ordersEnabled: true`, `dataMode: "live"`, Test Account removed | no DEMO tag, no simulate buttons, footer says Quinbook |
| `/api/catalogue` | the live catalogue, read once (see below), without the Test category | the real clothing and shop items, prices, stock and photos |
| `/api/checkout/quote` | accepts the cart as it is | the demo server does not know the live items |
| `/api/readers` | two paired Solos (Vault-Architect, Alchemist), online | green Solo light, "Connected" |
| `POST /api/sales`, `GET /api/sales/:id` | a fake sale: pending, then paid, then booked | "Let the guest pay by card" with only Cancel, "Paid. Processing…", then "Paid" |
| `/api/guests`, `/api/bookings` | the demo's made-up guests, answered about 3 seconds late; one group set to "playing now" | the "Fetching guests / bookings" spinner, as when Quinbook answers |

The voucher code on the Paid screen is the dummy code from the gift card photo (ABC123YM).

### The live catalogue
Read once, read-only, with Rik's OK (he asked for the real pictures): a second instance of the app with
`DATA_MODE=live ORDERS_ENABLED=false DEVICE_GATE=off` and only the Quinbook credentials, one `GET /api/catalogue`,
saved as JSON, instance stopped. Pass the file as `LIVE_CATALOGUE`. It is not in git. The photos load from
`cdn.quinbook.com` while recording. No hosts and no guests were read from live.

## Known differences from the live app
- Hosts and guests are made-up names; the footer shows "v dev" instead of a deploy version.
- Extra players: the video shows adding a player and paying for it. In stream/app 29a8355 the live app still
  refuses a paid players line (`playersBookable: false`, "Adding players in the app is not available yet").
  The video is ahead of the live app on this point, as it is for clothing and shop sales (walk-in route).
- The clothing screen still shows the "Enter code" button and the codes under the sizes; the video does not
  use them (Rik: leave the codes out).

## Voice-over
Generated on 2026-12-16 in eleven blocks (about 1,400 credits), cut into one file per cue on ElevenLabs'
word timestamps. `record.js` holds each cue for the length of its file and mixes the files at the cue starts.
To change a line: change it in `script.js`, generate that cue again, replace `audio/<cue id>.mp3`, record again.
