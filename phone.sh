#!/bin/bash
# Lets Rex on your phone reach this machine, or HOST, over Tailscale. Safe to rerun.
set -eu
host=${1:-}

# Rex lets in every device on your Tailscale account, so an agent on a served
# host could reach a served Mac
served() { "$@" server status | sed -n '/^tailscale:/,$p' | grep -q 'https: https://'; }
if [ -n "$host" ] && served rex; then
  echo "This Mac is served over Tailscale. Serve the Mac or agent hosts, not both." >&2
  exit 1
fi
if [ -z "$host" ] && command -v limactl >/dev/null && [ -n "$(limactl list -q 2>/dev/null)" ]; then
  echo "This Mac has Lima VMs. Serve the Mac or agent hosts, not both." >&2
  exit 1
fi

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

mac=$(hostname -s | tr '[:upper:]' '[:lower:]')
# Without HOST, use the name Rex on macOS gives itself on restart, so a restart
# doesn't rename the node and break the phone's pairing. A host's name includes
# this Mac's, since each Mac can have a lima-dev
if [ -n "$host" ]; then ts_name="$host-$mac"; else ts_name="$mac-rex"; fi
# One DNS label
ts_name=$(printf %s "$ts_name" | tr '[:upper:]' '[:lower:]' | tr -c 'a-z0-9-' '-' | cut -c1-63 | sed 's/^-*//; s/-*$//')
# tailscale on lasts until the server restarts. On systemd hosts this makes it stick
on sh -s "$ts_name" <<'EOF'
[ -d /run/systemd/system ] || exit 0
mkdir -p ~/.config/systemd/user/rex.service.d
printf '%s\n' '[Service]' 'ExecStart=' \
  "ExecStart=%h/.local/bin/rex server run --log-format text --tailscale --tailscale-hostname $1" \
  > ~/.config/systemd/user/rex.service.d/tailscale.conf
systemctl --user daemon-reload
EOF

# Rerunning also recovers from an error, such as the tailnet's HTTPS Certificates being off
on rex server tailscale on --hostname "$ts_name" >/dev/null
status() { "${rex[@]}" server status | sed -n '/^tailscale:/,$p'; }
for _ in $(seq 60); do
  s=$(status)
  case $s in
    *"https: https://"*)
      # --hostname above only names a new node, so rename an existing one
      on rex server tailscale rename "$ts_name" >/dev/null
      on_tty rex server tailscale pair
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
echo "Tailscale didn't come up in 3 minutes. Check: ${rex[*]} server status" >&2
exit 1
