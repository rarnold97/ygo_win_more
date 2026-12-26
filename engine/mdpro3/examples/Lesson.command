#!/bin/bash
# Resolve the package from this file, independent of the caller's working directory.
root="$(cd "$(dirname "$0")" && pwd -P)" || exit 1
lesson="${1:-$root/herald-nibiru.ygolesson}"
if [[ "$lesson" != /* ]]; then lesson="$(cd "$(dirname "$lesson")" && pwd -P)/$(basename "$lesson")"; fi
app="$root/MDPro3.app/Contents/MacOS/MDPro3"
if [[ ! -x "$app" || ! -f "$lesson" || ! -d "$root/Data" || ! -d "$root/Art" ]]; then
  printf 'Lesson launch failed. Check MDPro3.app, lesson file, Data and Art in: %s\n' "$root" >&2
  read -r -p 'Press Return to close. ' _
  exit 1
fi
exec "$app" --lesson "$lesson" --lesson-data "$root" -screen-fullscreen 0 -screen-width 1280 -screen-height 800 -logFile "$root/lesson-player.log"
