#!/bin/bash
# Lets Rex on your phone reach this machine over Tailscale
set -eu

# Rex on macOS renames itself HOST-rex when it restarts. Using that name keeps the phone paired
rex server tailscale on --hostname "$(hostname -s | tr '[:upper:]' '[:lower:]')-rex" >/dev/null
opened=
while :; do
  s=$(rex server status | sed -n '/^tailscale:/,$p')
  case $s in
    *"https: https://"*) exec rex server tailscale pair ;;
    *error:*) echo "$s" >&2; exit 1 ;;
  esac
  url=$(sed -n 's/^ *authenticate: //p' <<<"$s")
  if [ -n "$url" ] && [ "$url" != "$opened" ]; then
    echo "Sign in to Tailscale: $url"
    echo "About a minute after you sign in, a QR code appears. Scan it with Rex on your phone."
    case $OSTYPE in darwin*) open "$url" ;; esac
    opened=$url
  fi
  sleep 3
done
