#!/bin/bash
# Lets Rex on your phone reach this machine over Tailscale. Safe to rerun.
set -eu

# The name Rex on macOS gives itself on restart, so a restart doesn't rename the
# node and break the phone's pairing. One DNS label
ts_name=$(printf %s "$(hostname -s)-rex" | tr '[:upper:]' '[:lower:]' | tr -c 'a-z0-9-' '-' | cut -c1-63 | sed 's/^-*//; s/-*$//')
# tailscale on lasts until the server restarts. On systemd hosts this makes it stick
if [ -d /run/systemd/system ]; then
  mkdir -p ~/.config/systemd/user/rex.service.d
  printf '%s\n' '[Service]' 'ExecStart=' \
    "ExecStart=%h/.local/bin/rex server run --log-format text --tailscale --tailscale-hostname $ts_name" \
    > ~/.config/systemd/user/rex.service.d/tailscale.conf
  systemctl --user daemon-reload
fi

# Rerunning also recovers from an error, such as the tailnet's HTTPS Certificates being off
rex server tailscale on --hostname "$ts_name" >/dev/null
for _ in $(seq 60); do
  s=$(rex server status | sed -n '/^tailscale:/,$p')
  case $s in
    *"https: https://"*)
      # --hostname above only names a new node, so rename an existing one
      rex server tailscale rename "$ts_name" >/dev/null
      rex server tailscale pair
      exit 0 ;;
    *error:*) echo "$s" >&2; exit 1 ;;
  esac
  url=$(sed -n 's/^ *authenticate: //p' <<<"$s")
  if [ -n "$url" ] && [ "$url" != "${opened:-}" ]; then
    echo "Sign in to Tailscale: $url"
    echo "The QR to scan with Rex on the phone shows about a minute after."
    case $OSTYPE in darwin*) open "$url" ;; esac
    opened=$url
  fi
  sleep 3
done
echo "Tailscale didn't come up in 3 minutes. Check: rex server status" >&2
exit 1
