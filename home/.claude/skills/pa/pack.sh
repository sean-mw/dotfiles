#!/bin/sh
# The Claude app can't read ~, so the uploaded copy carries its settings.
set -eu
out=${1:-"$HOME/Downloads/pa.zip"}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/pa"
cp "$(dirname "$0")/SKILL.md" "$tmp/pa/"
cp "$HOME/.pa.local.md" "$tmp/pa/settings.md"
rm -f "$out"
(cd "$tmp" && zip -qr - pa) >"$out"
echo "$out"
