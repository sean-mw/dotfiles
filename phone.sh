#!/bin/bash
# Lets Rex on your phone reach this machine, or HOST, over Tailscale. Safe to rerun.
set -eu
host=${1:-}

if [ -n "$host" ]; then
  rex=(rex -S "$host")
  # shellcheck disable=SC2029
  on() { ssh "$host" "$@"; }
  on_tty() { ssh -t "$host" "$@"; }
else
  rex=(rex)
  on() { "$@"; }
  on_tty() { "$@"; }
fi

ts_name=$(hostname -s | tr '[:upper:]' '[:lower:]')${host:+-$host}
# tailscale on lasts until the server restarts. On systemd hosts this makes it stick
on sh -s "$ts_name" <<'EOF'
[ -d /run/systemd/system ] || exit 0
mkdir -p ~/.config/systemd/user/rex.service.d
printf '%s\n' '[Service]' 'ExecStart=' \
  "ExecStart=%h/.local/bin/rex server run --tailscale --tailscale-hostname $1" \
  > ~/.config/systemd/user/rex.service.d/tailscale.conf
systemctl --user daemon-reload
EOF

# Also re-enables it after an error, such as the tailnet's HTTPS Certificates being off
on rex server tailscale on >/dev/null
status() { "${rex[@]}" server status | sed -n '/^tailscale:/,$p'; }
for _ in $(seq 60); do
  s=$(status)
  case $s in
    *"https: https://"*) on_tty rex server tailscale pair; exit 0 ;;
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
echo "Tailscale didn't come up in 3 minutes. Check: ${rex[*]} server status" >&2
exit 1
