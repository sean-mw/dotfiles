#!/bin/sh
set -eu

[ $# -eq 1 ] || { echo "usage: shot.sh PAGE.html" >&2; exit 2; }
page=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
[ -f "$page" ] || { echo "shot.sh: no such file: $1" >&2; exit 2; }
chrome=${CHROME:-"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}

# Blink's preferredColorScheme: 0 is dark, 1 is light.
for theme in light:1 dark:0; do
  for width in 1000 390; do
    png="${page%.html}-${theme%:*}-$width.png"
    "$chrome" --headless=new --disable-gpu --hide-scrollbars --window-size="$width,1800" \
      --blink-settings=preferredColorScheme="${theme#*:}" --screenshot="$png" "file://$page" >/dev/null 2>&1
    echo "$png"
  done
done
