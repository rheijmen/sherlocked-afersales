#!/usr/bin/env bash
# Records the instruction video. Needs: node + Playwright (Chromium), ffmpeg, python3 with Pillow and numpy.
#   APP_DIR  a checkout of stream/app, built (npm install && npm run build) and started in demo mode:
#            DATA_MODE=demo DEVICE_GATE=off TIPS_ENABLED=1 PORT=3111 npm run start
#            Start it WITHOUT any Quinbook, SumUp, L1NDA or database variables in the environment.
#   OUT      where the video, the subtitles and the card stills go (not in git)
set -euo pipefail
: "${APP_DIR:?set APP_DIR to the built stream/app checkout}"; OUT="${OUT:-$PWD/out}"; mkdir -p "$OUT"
here="$(cd "$(dirname "$0")" && pwd)"
font="$OUT/PermanentMarker.ttf"
[ -f "$font" ] || curl -sL -o "$font" "$(curl -s -A curl "https://fonts.googleapis.com/css2?family=Permanent+Marker" | grep -o 'https://[^)]*' | head -1)"
# Gift card stills: the value sold in the video and "valid until" = today + 3 years, as the app shows it.
python3 "$here/giftcard.py" "$OUT" "$font" 200 "$(date +%d)" "$(date +%m)" "$(( $(date +%Y) + 3 ))"
APP_DIR="$APP_DIR" OUT="$OUT" APP_URL="${APP_URL:-http://localhost:3111}" node "$here/record.js"
# With voice-over files in docs/video/audio/<cue id>.mp3 the recorder holds each cue for the length of its file.
# Laying the audio under the picture (ffmpeg, from timeline.json) is the next step, not built yet.
echo "video: $OUT/raw.mp4   subtitles: $OUT/subtitles.srt"
